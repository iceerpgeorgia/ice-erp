// Accuracy test for a proposed step 6 of waybill item inventory matching ("same kind"): when steps 1-5
// find nothing, offer the inventory of the same kind of product (any size, brand or model), with the
// goods line's own unit only. Read-only: nothing is written to the database.
//
// 1. label: every active inventory gets a kind (short English noun phrase), cached in a JSON file.
// 2. eval:  each test line gets up to 3 kinds chosen from the inventories' kinds; the candidates are the
//    inventories of those kinds with the line's dimension; Claude picks the closest one.
// Test sets: "user" = the 51 lines matched by hand on 2026-12-11 (lines whose chosen inventory has another
// unit are skipped: units are never mixed), "manual" = lines people bound by hand in the app.
// Run: node --env-file=.env.local node_modules/tsx/dist/cli.mjs scripts/eval-kind-match.ts <cacheDir> [label|eval]
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod/v4';
import fs from 'fs';
import path from 'path';
import { prisma } from '@/lib/prisma';
import { loadLlmCandidates } from '@/lib/waybills/llm-inventory-match';
import { KIND_LABEL_SYSTEM, KIND_PICK_SYSTEM, kindClassifySystem } from '@/lib/waybills/llm-kind-match';

const MODEL = 'claude-haiku-5-5';
const LABEL_BATCH = 150;
const KIND_BATCH = 20;
const MAX_CANDIDATES = 40;
const PARALLEL = 4;
const MIN_CONFIDENCE = 0.6;



type Inv = { uuid: string; name: string; group: string | null; dimension_uuid: string | null; internal_number: string | null };

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: limit }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}

async function label(client: Anthropic, cacheFile: string) {
  const inventories = await prisma.$queryRawUnsafe<Inv[]>(
    `SELECT v.uuid::text uuid, v.name, g.name "group", v.dimension_uuid::text dimension_uuid, v.internal_number
       FROM inventories v LEFT JOIN inventory_groups g ON g.uuid = v.inventory_group_uuid WHERE v.is_active`
  );
  const cache: Record<string, string> = fs.existsSync(cacheFile) ? JSON.parse(fs.readFileSync(cacheFile, 'utf8')) : {};
  const todo = inventories.filter((v) => !cache[v.uuid]);
  const batches: Inv[][] = [];
  for (let i = 0; i < todo.length; i += LABEL_BATCH) batches.push(todo.slice(i, i + LABEL_BATCH));
  console.log(`label: ${inventories.length} inventories, ${todo.length} to label in ${batches.length} calls`);
  const Schema = z.object({ kinds: z.array(z.object({ n: z.number().int(), kind: z.string() })) });
  let done = 0;
  await mapLimit(batches, PARALLEL, async (batch) => {
    const lines = batch.map((v, i) => `${i + 1}. ${v.name}${v.group ? ` [group: ${v.group}]` : ''}`).join('\n');
    const res = await client.messages.parse({
      model: MODEL, max_tokens: 8000,
      system: KIND_LABEL_SYSTEM,
      output_config: { effort: 'low', format: zodOutputFormat(Schema) },
      messages: [{ role: 'user', content: lines }],
    });
    for (const k of res.parsed_output?.kinds ?? []) {
      const v = batch[k.n - 1];
      if (v && k.kind) cache[v.uuid] = k.kind.trim().toLowerCase();
    }
    done += 1;
    if (done % 10 === 0) { fs.writeFileSync(cacheFile, JSON.stringify(cache)); console.log(`  ${done}/${batches.length}`); }
  });
  fs.writeFileSync(cacheFile, JSON.stringify(cache));
  const kinds = new Set(Object.values(cache));
  console.log(`labelled ${Object.keys(cache).length}, distinct kinds ${kinds.size}`);
}

// The 51 lines matched by hand: [inventory internal number, waybill no, goods code].
const USER_LINES: Array<[string, string, string]> = [
  ['5463','949902253','21046'],['5340','949902217','M-3258'],['2029','949650699','9139'],['5220','949589008','00018'],
  ['7396','949588829','6933528786290'],['2160','948775150','495/5'],['6906','947972704','20428'],['6586','947492445','M-3972'],
  ['5034','947397260','G_-00001231'],['3538','947397260','21139'],['7112','946672771','103-542'],['1540','946593348','M-3342'],
  ['1540','946593348','M-2991'],['3914','946593348','19874'],['5464','946570311','6933528787044'],['9792','946453968','NV01817179'],
  ['1185','946453968','NV00029217'],['1185','946453968','NV00029216'],['7396','946385639','17437'],['7000','946302934','16-22'],
  ['1680','945777525','M-3420'],['6678','945777476','17711'],['7519','945638968','625/3'],['5034','945638968','453/3'],
  ['4020','945638968','20/1'],['3469','945638968','454/3/2'],['9871','945520071','20209'],['7459','945189399','002808025'],
  ['7166','945189399','009100AA'],['4422','945080408','04'],['4863','943352641','17890'],['5950','943052938','116024'],
  ['6206','943052938','931913'],['7309','943052938','03815'],['7342','942988136','M-1739'],['1581','942765916','3485'],
  ['3600','942730528','01346'],['8621','942730528','00588'],['7038','942729321','48450 White'],['5045','942469642','6933528776574'],
  ['6817','942469237','717-40'],['6867','942239171','000000003738'],['514','942239171','000000000640'],['5480','942223858','20183'],
  ['6675','942223858','19653'],['6204','942163697','10682'],['5622','942161047','19446'],['5414','941885268','6933528775713'],
  ['7438','941885268','717-41'],['1285','941884893','6971643183013'],['1285','939277715','6975055752027'],
];

type Line = { set: string; id: bigint; insider_uuid: string; goods_name: string; goods_code: string | null; unit: string | null;
  dimension_uuid: string | null; supplier: string | null; gold: string };

async function loadLines(): Promise<{ lines: Line[]; skippedUnit: number }> {
  const lines: Line[] = [];
  let skippedUnit = 0;
  for (const [num, wb, code] of USER_LINES) {
    const r = await prisma.$queryRawUnsafe<Array<Omit<Line, 'set'> & { gold_dim: string | null }>>(
      `SELECT i.id, i.insider_uuid::text insider_uuid, i.goods_name, i.goods_code, i.unit, i.dimension_uuid::text dimension_uuid,
              i.seller_name supplier, v.uuid::text gold, v.dimension_uuid::text gold_dim
         FROM rs_waybills_in_items i
         JOIN inventories v ON v.insider_uuid = i.insider_uuid AND ltrim(v.internal_number, '0') = $3
        WHERE ltrim(i.waybill_no, '0') = $1 AND i.goods_code = $2 LIMIT 1`, wb, code, num);
    if (!r[0]) continue;
    if (r[0].gold_dim !== r[0].dimension_uuid) { skippedUnit++; continue; }
    lines.push({ set: 'user', ...r[0] });
  }
  const manual = await prisma.$queryRawUnsafe<Array<Omit<Line, 'set'>>>(
    `SELECT i.id, i.insider_uuid::text insider_uuid, i.goods_name, i.goods_code, i.unit, i.dimension_uuid::text dimension_uuid,
            i.seller_name supplier, i.inventory_uuid::text gold
       FROM rs_waybills_in_items i
      WHERE i.inventory_match_status = 'manual' AND i.inventory_uuid IS NOT NULL AND i.dimension_uuid IS NOT NULL AND i.goods_name IS NOT NULL
      ORDER BY md5(i.id::text)`);
  for (const m of manual) lines.push({ set: 'manual', ...m });
  return { lines, skippedUnit };
}

async function evaluate(client: Anthropic, cacheFile: string, outFile: string) {
  const kindsByUuid: Record<string, string> = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
  const inventories = await prisma.$queryRawUnsafe<Inv[]>(
    `SELECT v.uuid::text uuid, v.name, g.name "group", v.dimension_uuid::text dimension_uuid, v.internal_number
       FROM inventories v LEFT JOIN inventory_groups g ON g.uuid = v.inventory_group_uuid WHERE v.is_active`);
  const invByUuid = new Map(inventories.map((v) => [v.uuid, v]));
  const kindCounts = new Map<string, number>();
  for (const k of Object.values(kindsByUuid)) kindCounts.set(k, (kindCounts.get(k) ?? 0) + 1);
  const vocabulary = [...kindCounts.keys()].sort();

  const { lines, skippedUnit } = await loadLines();
  console.log(`eval: ${lines.filter((l) => l.set === 'user').length} user lines (${skippedUnit} skipped: other unit), ${lines.filter((l) => l.set === 'manual').length} manual lines, ${vocabulary.length} kinds`);

  // Step A: kinds of each line, chosen from the vocabulary (cached system prompt).
  const KindSchema = z.object({ lines: z.array(z.object({ n: z.number().int(), kinds: z.array(z.string()) })) });
  const lineKinds: string[][] = lines.map(() => []);
  const batches: number[][] = [];
  for (let i = 0; i < lines.length; i += KIND_BATCH) batches.push(lines.slice(i, i + KIND_BATCH).map((_, j) => i + j));
  await mapLimit(batches, PARALLEL, async (batch) => {
    const res = await client.messages.parse({
      model: MODEL, max_tokens: 4000,
      system: [{ type: 'text', text: kindClassifySystem(vocabulary), cache_control: { type: 'ephemeral' } }],
      output_config: { effort: 'low', format: zodOutputFormat(KindSchema) },
      messages: [{ role: 'user', content: batch.map((idx, j) => `${j + 1}. ${lines[idx].goods_name}`).join('\n') }],
    });
    for (const l of res.parsed_output?.lines ?? []) {
      const idx = batch[l.n - 1];
      if (idx !== undefined) lineKinds[idx] = l.kinds.map((k) => k.trim().toLowerCase()).filter((k) => kindCounts.has(k)).slice(0, 3);
    }
  });

  // Step B: candidates of those kinds with the line's dimension, most similar names first; then the pick.
  const PickSchema = z.object({ pick: z.number().int(), confidence: z.number(), reason: z.string() });
  const results = await mapLimit(lines, PARALLEL, async (line, idx) => {
    const kinds = new Set(lineKinds[idx]);
    const pool = inventories.filter((v) => v.dimension_uuid === line.dimension_uuid && kinds.has(kindsByUuid[v.uuid]));
    let candidates: Array<{ uuid: string; label: string }> = [];
    if (pool.length > 0) {
      const ranked = await prisma.$queryRawUnsafe<Array<{ uuid: string }>>(
        `SELECT v.uuid::text uuid FROM inventories v WHERE v.uuid = ANY($1::uuid[])
          ORDER BY similarity(waybill_norm_name(v.name), waybill_norm_name($2)) DESC LIMIT ${MAX_CANDIDATES}`,
        pool.map((v) => v.uuid), line.goods_name);
      candidates = ranked.map((r) => { const v = invByUuid.get(r.uuid)!; return { uuid: v.uuid, label: `${v.internal_number ?? ''} | ${v.group ?? ''} | ${v.name}` }; });
    }
    const goldInPool = pool.some((v) => v.uuid === line.gold);
    const goldInCandidates = candidates.some((c) => c.uuid === line.gold);
    // For comparison: is the person's inventory in the shortlist steps 4-5 use today?
    let goldInOldShortlist = false;
    if (line.set === 'user') {
      const old = await loadLlmCandidates({ id: line.id, insiderUuid: line.insider_uuid, goodsName: line.goods_name, goodsCode: line.goods_code,
        unit: line.unit, dimensionUuid: line.dimension_uuid, supplier: line.supplier }, line.id, true);
      goldInOldShortlist = old.some((c) => c.inventoryUuid === line.gold);
    }
    let pick: string | null = null, confidence = 0, reason = 'no candidates';
    if (candidates.length > 0) {
      const res = await client.messages.parse({
        model: MODEL, max_tokens: 1500,
        system: KIND_PICK_SYSTEM,
        output_config: { effort: 'low', format: zodOutputFormat(PickSchema) },
        messages: [{ role: 'user', content: `Goods line: ${line.goods_name}${line.unit ? `\nUnit: ${line.unit}` : ''}${line.supplier ? `\nSupplier: ${line.supplier}` : ''}\n\nCandidates:\n${candidates.map((c, i) => `${i + 1}. ${c.label}`).join('\n')}` }],
      });
      const out = res.parsed_output;
      if (out && out.pick >= 1 && out.pick <= candidates.length) { pick = candidates[out.pick - 1].uuid; confidence = out.confidence; reason = out.reason; }
      else reason = out?.reason ?? 'no answer';
    }
    const v = invByUuid.get(line.gold);
    return { set: line.set, id: String(line.id), goods: line.goods_name, kinds: lineKinds[idx], goldKind: kindsByUuid[line.gold] ?? null,
      gold: v ? `${v.internal_number} ${v.name}` : line.gold, pick: pick ? `${invByUuid.get(pick)?.internal_number} ${invByUuid.get(pick)?.name}` : null,
      correct: pick === line.gold, confidence, poolSize: pool.length, candidates: candidates.length, goldInPool, goldInCandidates, goldInOldShortlist, reason };
  });
  fs.writeFileSync(outFile, JSON.stringify(results, null, 1));

  for (const set of ['user', 'manual']) {
    const r = results.filter((x) => x.set === set);
    const offered = r.filter((x) => x.pick && x.confidence >= MIN_CONFIDENCE);
    const right = offered.filter((x) => x.correct);
    console.log(`\n[${set}] lines ${r.length}`);
    console.log(`  person's inventory in kind pool ${r.filter((x) => x.goldInPool).length}, in the ${MAX_CANDIDATES} candidates ${r.filter((x) => x.goldInCandidates).length}` +
      (set === 'user' ? `, in today's step 4-5 shortlist ${r.filter((x) => x.goldInOldShortlist).length}` : ''));
    console.log(`  suggestions at confidence >= ${MIN_CONFIDENCE}: ${offered.length}, of them the person's choice ${right.length}` +
      (offered.length ? ` (${Math.round((100 * right.length) / offered.length)}%)` : ''));
    console.log(`  any pick: ${r.filter((x) => x.pick).length}, correct ${r.filter((x) => x.correct).length}`);
  }
}

async function main() {
  const dir = process.argv[2];
  const mode = process.argv[3] ?? 'all';
  if (!dir) throw new Error('cache directory required');
  fs.mkdirSync(dir, { recursive: true });
  const client = new Anthropic();
  const cacheFile = path.join(dir, 'inventory-kinds.json');
  if (mode === 'label' || mode === 'all') await label(client, cacheFile);
  if (mode === 'eval' || mode === 'all') await evaluate(client, cacheFile, path.join(dir, 'kind-eval-results.json'));
  await prisma.$disconnect();
}

main().catch(async (error) => { console.error(error); await prisma.$disconnect(); process.exit(1); });
