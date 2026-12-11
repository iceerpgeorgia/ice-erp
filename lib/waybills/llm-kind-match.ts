import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod/v4';
import { prisma, withRetry } from '@/lib/prisma';

// Step 6 of waybill item inventory matching ("same kind", decided 2026-12-11). Items that steps 1-5 left
// at 'none' get the inventory of the same kind of product: any size, brand or model, but always the
// item's own unit (units are never mixed). Suggest only (method 'kind'); a person confirms it.
//
// Every active inventory carries a kind (inventories.kind, a short English noun phrase) labelled by Claude.
// A goods line gets 1-3 kinds chosen from its company's kinds; the candidates are the inventories of those
// kinds with the line's dimension, most similar names first, and Claude picks the closest.
// Measured 2026-12-11 (scripts/eval-kind-match.ts): on 43 lines matched by hand, a person's inventory was
// among the candidates 29 times; the suggestion was exactly the person's inventory only 2 times of 26,
// but most picks were a sensible place to book the line (duplicate inventories explain much of the gap).
// On 189 manual bindings, 56 of 146 suggestions were the person's inventory.
export const KIND_MODEL = 'claude-haiku-5-5';
export const KIND_MIN_CONFIDENCE = 0.6;
const LABEL_BATCH = 150;
const KIND_BATCH = 20;
const MAX_CANDIDATES = 40;
const PARALLEL_REQUESTS = 4;

export const KIND_RULES = `A kind is a short English noun phrase, singular and lowercase, naming what the item IS, the way a storekeeper would group stock: "drill bit", "sanding disc", "cutting disc", "screw", "nail", "bolt", "nut", "washer", "elbow fitting", "coupling", "pipe", "corrugated conduit", "wrench", "socket", "cable", "relay", "glove", "marker", "sealant", "paint", "rope", "cable tie".
Leave out sizes, brands, models, article codes, materials, colours, standards and packaging. Use the broadest common name: a wood screw, a self-tapping screw and a dowel screw are all "screw"; a cobalt drill bit and an SDS drill bit are "drill bit"; a press-fit coupling and a PPR coupling are "coupling".`;

export const KIND_LABEL_SYSTEM = `You label a company's inventory items (names in Georgian, Russian or English) with their kind.
${KIND_RULES}
Answer one kind for every numbered item.`;

export function kindClassifySystem(vocabulary: string[]): string {
  return `You classify goods lines from Georgian supplier waybills by kind of product.
${KIND_RULES}
For each numbered line answer 1 to 3 kinds, copied exactly from this list (best first). Answer an empty list when none fits.

Kinds:
${vocabulary.join('\n')}`;
}

export const KIND_PICK_SYSTEM = `You match a goods line from a Georgian supplier waybill to a company's inventory list. The candidates are inventories of the same kind of product with the same unit. People here keep one inventory for a kind of item and often book other sizes, brands and models to it.
Pick the candidate a storekeeper would book this line to:
- First the same item in the same size (formatting may differ: 16MM = 16მმ, 2'' = 2", 80X80X2,5 = 080x080x2.5).
- Otherwise the same item in the nearest size or variant.
- Otherwise the closest kind of item: the same use and type matter more than brand, model or material.
Answer 0 when no candidate is a sensible place to book it. Confidence is 0 to 1.`;

const LabelSchema = z.object({ kinds: z.array(z.object({ n: z.number().int(), kind: z.string() })) });
const ClassifySchema = z.object({ lines: z.array(z.object({ n: z.number().int(), kinds: z.array(z.string()) })) });
const PickSchema = z.object({ pick: z.number().int(), confidence: z.number(), reason: z.string() });

const normaliseKind = (kind: string) => kind.trim().toLowerCase().replace(/\s+/g, ' ');

function isFatal(error: unknown) {
  return error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError;
}

/** Labels active inventories that have no kind yet (new ones, or all on the first run). */
export async function labelInventoryKinds(
  client: Anthropic,
  options: { maxBatches?: number; deadline?: number } = {}
): Promise<{ labelled: number; errors: number; stoppedEarly: string | null }> {
  const maxBatches = options.maxBatches ?? 8;
  const out = { labelled: 0, errors: 0, stoppedEarly: null as string | null };
  const todo = await withRetry(() =>
    prisma.$queryRawUnsafe<Array<{ uuid: string; name: string; group_name: string | null }>>(
      `SELECT v.uuid::text AS uuid, v.name, g.name AS group_name
         FROM inventories v LEFT JOIN inventory_groups g ON g.uuid = v.inventory_group_uuid
        WHERE v.is_active AND v.kind IS NULL
        ORDER BY v.created_at DESC
        LIMIT $1`,
      maxBatches * LABEL_BATCH
    )
  );
  for (let start = 0; start < todo.length; start += LABEL_BATCH) {
    if (options.deadline && Date.now() > options.deadline) break;
    const batch = todo.slice(start, start + LABEL_BATCH);
    try {
      const response = await client.messages.parse({
        model: KIND_MODEL,
        max_tokens: 8000,
        system: KIND_LABEL_SYSTEM,
        output_config: { effort: 'low', format: zodOutputFormat(LabelSchema) },
        messages: [
          { role: 'user', content: batch.map((v, i) => `${i + 1}. ${v.name}${v.group_name ? ` [group: ${v.group_name}]` : ''}`).join('\n') },
        ],
      });
      const uuids: string[] = [];
      const kinds: string[] = [];
      for (const answer of response.parsed_output?.kinds ?? []) {
        const inventory = batch[answer.n - 1];
        const kind = normaliseKind(answer.kind ?? '');
        if (inventory && kind) {
          uuids.push(inventory.uuid);
          kinds.push(kind);
        }
      }
      if (uuids.length > 0) {
        await withRetry(() =>
          prisma.$executeRawUnsafe(
            `UPDATE inventories v SET kind = x.kind
               FROM unnest($1::uuid[], $2::text[]) AS x(uuid, kind)
              WHERE v.uuid = x.uuid AND v.kind IS NULL`,
            uuids,
            kinds
          )
        );
      }
      out.labelled += uuids.length;
    } catch (error: any) {
      if (isFatal(error)) {
        out.stoppedEarly = `Claude API rejected the credentials: ${error.message}`;
        return out;
      }
      out.errors += 1;
      console.error('[llm-kind-match] labelling failed', error);
    }
  }
  return out;
}

type QueueItem = {
  id: bigint;
  insider_uuid: string;
  goods_name: string;
  unit: string | null;
  dimension_uuid: string;
  supplier: string | null;
};

export type KindCandidate = { inventoryUuid: string; label: string };

/** Up to 3 kinds per goods line, from the company's own kinds. */
export async function classifyLineKinds(client: Anthropic, goodsNames: string[], vocabulary: string[]): Promise<string[][]> {
  const known = new Set(vocabulary);
  const result: string[][] = goodsNames.map(() => []);
  if (goodsNames.length === 0 || vocabulary.length === 0) return result;
  const response = await client.messages.parse({
    model: KIND_MODEL,
    max_tokens: 4000,
    system: [{ type: 'text', text: kindClassifySystem(vocabulary), cache_control: { type: 'ephemeral' } }],
    output_config: { effort: 'low', format: zodOutputFormat(ClassifySchema) },
    messages: [{ role: 'user', content: goodsNames.map((name, i) => `${i + 1}. ${name}`).join('\n') }],
  });
  for (const line of response.parsed_output?.lines ?? []) {
    if (line.n >= 1 && line.n <= goodsNames.length) {
      result[line.n - 1] = line.kinds.map(normaliseKind).filter((k) => known.has(k)).slice(0, 3);
    }
  }
  return result;
}

/** Inventories of the given kinds with the item's dimension, most similar names first. */
export async function loadKindCandidates(
  insiderUuid: string,
  dimensionUuid: string,
  goodsName: string,
  kinds: string[]
): Promise<KindCandidate[]> {
  if (kinds.length === 0) return [];
  const rows = await withRetry(() =>
    prisma.$queryRawUnsafe<Array<{ uuid: string; name: string; internal_number: string | null; group_name: string | null }>>(
      `SELECT v.uuid::text AS uuid, v.name, v.internal_number, g.name AS group_name
         FROM inventories v LEFT JOIN inventory_groups g ON g.uuid = v.inventory_group_uuid
        WHERE v.insider_uuid = $1::uuid AND v.is_active AND v.dimension_uuid = $2::uuid AND v.kind = ANY($3::text[])
        ORDER BY similarity(waybill_norm_name(v.name), waybill_norm_name($4)) DESC
        LIMIT ${MAX_CANDIDATES}`,
      insiderUuid,
      dimensionUuid,
      kinds,
      goodsName
    )
  );
  return rows.map((r) => ({ inventoryUuid: r.uuid, label: `${r.internal_number ?? ''} | ${r.group_name ?? ''} | ${r.name}` }));
}

export async function pickByKind(
  client: Anthropic,
  item: { goodsName: string; unit: string | null; supplier: string | null },
  candidates: KindCandidate[]
): Promise<{ inventoryUuid: string | null; confidence: number; reason: string }> {
  if (candidates.length === 0) return { inventoryUuid: null, confidence: 0, reason: 'No candidates' };
  const response = await client.messages.parse({
    model: KIND_MODEL,
    max_tokens: 1500,
    system: KIND_PICK_SYSTEM,
    output_config: { effort: 'low', format: zodOutputFormat(PickSchema) },
    messages: [
      {
        role: 'user',
        content: `Goods line: ${item.goodsName}${item.unit ? `\nUnit: ${item.unit}` : ''}${item.supplier ? `\nSupplier: ${item.supplier}` : ''}\n\nCandidates:\n${candidates
          .map((c, i) => `${i + 1}. ${c.label}`)
          .join('\n')}`,
      },
    ],
  });
  if (response.stop_reason === 'refusal') return { inventoryUuid: null, confidence: 0, reason: 'Model declined' };
  const parsed = response.parsed_output;
  if (!parsed || parsed.pick < 1 || parsed.pick > candidates.length) {
    return { inventoryUuid: null, confidence: 0, reason: parsed?.reason ?? 'No answer' };
  }
  return {
    inventoryUuid: candidates[parsed.pick - 1].inventoryUuid,
    confidence: Math.min(Math.max(Number(parsed.confidence) || 0, 0), 1),
    reason: parsed.reason,
  };
}

export type KindMatchRunResult = {
  labelled: number;
  processed: number;
  suggested: number;
  noMatch: number;
  errors: number;
  stoppedEarly: string | null;
};

/**
 * Labels new inventories, then runs step 6 on items steps 4-5 have already looked at without a
 * suggestion (status 'none', unbound), newest first. dryRun returns the picks without writing them.
 */
export async function runKindMatch(
  options: {
    limit?: number;
    deadline?: number;
    dryRun?: boolean;
    // One-off backfill: step 6 only, on unbound items without a suggestion (status 'none' or 'legacy')
    // whose waybill was activated on or after this Tbilisi date (YYYY-MM-DD); steps 4-5 need not have run.
    activatedFrom?: string;
    skipLabelling?: boolean;
    // Model calls at a time (default 4).
    parallel?: number;
  } = {}
): Promise<KindMatchRunResult & { picks?: Array<{ id: string; goodsName: string; kinds: string[]; pick: string | null; confidence: number }> }> {
  const limit = Math.min(Math.max(options.limit ?? 60, 1), 5000);
  const backfill = Boolean(options.activatedFrom);
  const parallel = Math.min(Math.max(options.parallel ?? PARALLEL_REQUESTS, 1), 10);
  if (options.activatedFrom && !/^\d{4}-\d{2}-\d{2}$/.test(options.activatedFrom)) throw new Error('activatedFrom must be YYYY-MM-DD');
  const result: KindMatchRunResult & { picks?: Array<{ id: string; goodsName: string; kinds: string[]; pick: string | null; confidence: number }> } = {
    labelled: 0, processed: 0, suggested: 0, noMatch: 0, errors: 0, stoppedEarly: null,
  };
  if (options.dryRun) result.picks = [];
  if (!process.env.ANTHROPIC_API_KEY) {
    result.stoppedEarly = 'ANTHROPIC_API_KEY is not set';
    return result;
  }
  const client = new Anthropic();
  const timeLeft = () => !options.deadline || Date.now() < options.deadline;

  if (!options.dryRun && !options.skipLabelling) {
    const labelling = await labelInventoryKinds(client, { deadline: options.deadline });
    result.labelled = labelling.labelled;
    result.errors += labelling.errors;
    if (labelling.stoppedEarly) {
      result.stoppedEarly = labelling.stoppedEarly;
      return result;
    }
  }

  const queue = await withRetry(() =>
    prisma.$queryRawUnsafe<QueueItem[]>(
      `SELECT i.id, i.insider_uuid::text AS insider_uuid, i.goods_name, i.unit, i.dimension_uuid::text AS dimension_uuid,
              w.counteragent_name AS supplier
         FROM rs_waybills_in_items i
         LEFT JOIN rs_waybills_in_api w ON w.rs_id = i.rs_id
        WHERE i.inventory_uuid IS NULL
          AND i.goods_name IS NOT NULL
          AND i.dimension_uuid IS NOT NULL
          AND ${
            backfill
              ? `i.inventory_match_status IN ('none', 'legacy') AND i.suggested_inventory_uuid IS NULL
                 AND i.inventory_kind_checked_at IS NULL
                 AND w.activation_time >= ($2::date::timestamp AT TIME ZONE 'Asia/Tbilisi')`
              : `i.inventory_match_status = 'none'
                 AND i.inventory_llm_checked_at IS NOT NULL
                 AND (i.inventory_kind_checked_at IS NULL OR i.inventory_kind_checked_at < i.inventory_llm_checked_at)`
          }
        ORDER BY i.id DESC
        LIMIT $1`,
      limit,
      ...(backfill ? [options.activatedFrom] : [])
    )
  );

  const vocabularies = new Map<string, string[]>();
  const vocabularyOf = async (insiderUuid: string) => {
    if (!vocabularies.has(insiderUuid)) {
      const rows = await withRetry(() =>
        prisma.$queryRawUnsafe<Array<{ kind: string }>>(
          `SELECT DISTINCT kind FROM inventories WHERE insider_uuid = $1::uuid AND is_active AND kind IS NOT NULL ORDER BY kind`,
          insiderUuid
        )
      );
      vocabularies.set(insiderUuid, rows.map((r) => r.kind));
    }
    return vocabularies.get(insiderUuid)!;
  };

  const markChecked = (id: bigint) =>
    withRetry(() => prisma.$executeRawUnsafe(`UPDATE rs_waybills_in_items SET inventory_kind_checked_at = now() WHERE id = $1`, id));

  for (let start = 0; start < queue.length && timeLeft(); start += KIND_BATCH) {
    const batch = queue.slice(start, start + KIND_BATCH);
    // One classification call per company within the batch.
    const kindsById = new Map<bigint, string[]>();
    const byInsider = new Map<string, QueueItem[]>();
    for (const item of batch) byInsider.set(item.insider_uuid, [...(byInsider.get(item.insider_uuid) ?? []), item]);
    try {
      for (const [insiderUuid, items] of byInsider) {
        const kinds = await classifyLineKinds(client, items.map((i) => i.goods_name), await vocabularyOf(insiderUuid));
        items.forEach((item, k) => kindsById.set(item.id, kinds[k]));
      }
    } catch (error: any) {
      if (isFatal(error)) {
        result.stoppedEarly = `Claude API rejected the credentials: ${error.message}`;
        return result;
      }
      // Rate limit or server error: leave the batch queued for the next run.
      result.errors += 1;
      console.error('[llm-kind-match] classification failed', error);
      continue;
    }

    for (let c = 0; c < batch.length && timeLeft(); c += parallel) {
      const chunk = batch.slice(c, c + parallel);
      const withCandidates: Array<{ item: QueueItem; kinds: string[]; candidates: KindCandidate[] }> = [];
      for (const item of chunk) {
        const kinds = kindsById.get(item.id) ?? [];
        withCandidates.push({ item, kinds, candidates: await loadKindCandidates(item.insider_uuid, item.dimension_uuid, item.goods_name, kinds) });
      }
      const picks = await Promise.allSettled(
        withCandidates.map(({ item, candidates }) =>
          pickByKind(client, { goodsName: item.goods_name, unit: item.unit, supplier: item.supplier }, candidates)
        )
      );
      for (let k = 0; k < picks.length; k += 1) {
        const outcome = picks[k];
        const { item, kinds, candidates } = withCandidates[k];
        if (outcome.status === 'rejected') {
          if (isFatal(outcome.reason)) {
            result.stoppedEarly = `Claude API rejected the credentials: ${outcome.reason.message}`;
            return result;
          }
          result.errors += 1;
          console.error('[llm-kind-match] model call failed', { id: String(item.id), error: outcome.reason });
          continue;
        }
        const pick = outcome.value;
        result.processed += 1;
        const accepted = pick.inventoryUuid && pick.confidence >= KIND_MIN_CONFIDENCE ? pick.inventoryUuid : null;
        if (result.picks) {
          result.picks.push({
            id: String(item.id),
            goodsName: item.goods_name,
            kinds,
            pick: accepted ? candidates.find((x) => x.inventoryUuid === accepted)?.label ?? accepted : null,
            confidence: pick.confidence,
          });
          if (accepted) result.suggested += 1;
          else result.noMatch += 1;
          continue;
        }
        if (accepted) {
          await withRetry(() =>
            prisma.$executeRawUnsafe(
              `UPDATE rs_waybills_in_items
                  SET suggested_inventory_uuid = $2::uuid,
                      inventory_match_method = 'kind',
                      inventory_match_score = $3,
                      inventory_match_status = 'suggested',
                      inventory_kind_checked_at = now()
                WHERE id = $1 AND inventory_match_status IN ('none', 'legacy') AND inventory_uuid IS NULL`,
              item.id,
              accepted,
              Math.round(pick.confidence * 10000) / 10000
            )
          );
          result.suggested += 1;
        } else {
          await markChecked(item.id);
          result.noMatch += 1;
        }
      }
    }
  }
  return result;
}
