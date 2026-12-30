// Editing a split (batch) in place. The parts keep their uuid, because the job distributions
// (payments_jobs.batch_partition_uuid) point at them: deleting and re-creating the parts was refused
// by the database as soon as one part was distributed to lifts.

export type StoredPart = {
  uuid: string;
  partitionAmount: number;
  nominalAmount: number | null;
  nominalCurrencyUuid: string | null;
  paymentUuid: string | null;
  distributions: number;
  emitted: number;
};
export type EditedPart = {
  uuid?: string | null;
  partitionAmount: number;
  nominalAmount: number | null;
  nominalCurrencyUuid: string | null;
  paymentUuid: string | null;
};
/** The payment a part moves to; only what decides whether distributions may follow. */
export type TargetPayment = { projectUuid: string | null; isIncome: boolean };

export type BatchEditRefusal =
  | 'stale' // the split was changed by someone else since the window was opened
  | 'distributed_removed'
  | 'distributed_amount'
  | 'distributed_payment'
  | 'emitted'
  | 'transaction_distributed'; // a new split of a transaction whose distributions belong to the whole of it

export class BatchEditError extends Error {
  constructor(readonly code: BatchEditRefusal, readonly part: number | null) {
    super(BATCH_EDIT_MESSAGES[code].replace('{v0}', String(part ?? '')));
  }
}

/** Shown by the split window through lt(); {v0} is the part number. */
export const BATCH_EDIT_MESSAGES: Record<BatchEditRefusal, string> = {
  stale: 'This split was changed meanwhile. Close the window, open it again and repeat the change.',
  distributed_removed:
    'Part {v0} is distributed to jobs and cannot be removed. Remove its job distributions on Handovers first.',
  distributed_amount:
    'Part {v0} is distributed to jobs, so its amount and currency cannot be changed. Remove its job distributions on Handovers first.',
  distributed_payment:
    'Part {v0} is distributed to jobs and can only be moved to another income payment of the same project. Remove its job distributions on Handovers first.',
  emitted: 'Part {v0} belongs to an emitted handover, so its payment and amount cannot be changed.',
  transaction_distributed:
    'This transaction is distributed to jobs, so it cannot be split. Remove its job distributions on Handovers first, then split it and distribute the parts.',
};

// Choosing a payment converts the nominal amount again, which can differ from the stored one by cents.
const NOMINAL_DRIFT = 0.05;
const same = (a: number, b: number) => Math.abs(a - b) < 0.005;

export type BatchEditPlan = {
  /** One entry per edited part, in order: the stored part it updates, or null for a new part. */
  parts: Array<{ storedUuid: string | null; nominalAmount: number | null; moveDistributions: boolean }>;
  removed: string[];
};

/**
 * Finds the stored part of every edited part sent without its uuid (a page opened before the uuid was
 * sent, or a list rebuilt from payment IDs): first the same payment and amount, then the same amount,
 * the part at the same place first. What is left is a new part.
 */
export function matchParts(stored: StoredPart[], edited: EditedPart[]): EditedPart[] {
  const out = edited.map((e) => ({ ...e, uuid: e.uuid || null }));
  const used = new Set(out.map((e) => e.uuid).filter(Boolean));
  const claim = (fits: (s: StoredPart, e: EditedPart) => boolean) =>
    out.forEach((e, i) => {
      if (e.uuid) return;
      const free = (s: StoredPart | undefined) =>
        Boolean(s && !used.has(s.uuid) && same(s.partitionAmount, e.partitionAmount) && fits(s, e));
      const found = free(stored[i]) ? stored[i] : stored.find(free);
      if (!found) return;
      e.uuid = found.uuid;
      used.add(found.uuid);
    });
  claim((s, e) => (s.paymentUuid ?? null) === (e.paymentUuid ?? null));
  claim(() => true);
  return out;
}

/** Decides what happens to each part; throws BatchEditError when job distributions would break. */
export function planBatchEdit(
  stored: StoredPart[],
  edited: EditedPart[],
  projectOfDistributions: Map<string, string>,
  payments: Map<string, TargetPayment>
): BatchEditPlan {
  const byUuid = new Map(stored.map((s) => [s.uuid, s]));
  const used = new Set<string>();
  const parts = matchParts(stored, edited).map((e, i) => {
    if (!e.uuid) return { storedUuid: null, nominalAmount: e.nominalAmount, moveDistributions: false };
    const s = byUuid.get(e.uuid);
    if (!s || used.has(e.uuid)) throw new BatchEditError('stale', null);
    used.add(e.uuid);
    if (s.distributions === 0) return { storedUuid: s.uuid, nominalAmount: e.nominalAmount, moveDistributions: false };

    const refuse = (code: BatchEditRefusal) => new BatchEditError(s.emitted > 0 ? 'emitted' : code, i + 1);
    const nominalKept =
      s.nominalAmount === null || e.nominalAmount === null
        ? s.nominalAmount === e.nominalAmount
        : Math.abs(s.nominalAmount - e.nominalAmount) <= NOMINAL_DRIFT + 1e-9;
    const paymentChanged = (e.paymentUuid ?? null) !== (s.paymentUuid ?? null);
    if (paymentChanged) {
      const target = e.paymentUuid ? payments.get(e.paymentUuid) : undefined;
      if (!target || !target.isIncome || target.projectUuid !== projectOfDistributions.get(s.uuid)) {
        throw refuse('distributed_payment');
      }
    }
    if (
      !same(s.partitionAmount, e.partitionAmount) ||
      !nominalKept ||
      (s.nominalCurrencyUuid ?? null) !== (e.nominalCurrencyUuid ?? null)
    ) {
      throw refuse('distributed_amount');
    }
    if (paymentChanged && s.emitted > 0) throw refuse('emitted');
    return { storedUuid: s.uuid, nominalAmount: s.nominalAmount, moveDistributions: paymentChanged };
  });

  const removed = stored.filter((s) => !used.has(s.uuid));
  const blocked = removed.find((s) => s.distributions > 0);
  if (blocked) {
    throw new BatchEditError(blocked.emitted > 0 ? 'emitted' : 'distributed_removed', stored.indexOf(blocked) + 1);
  }
  return { parts, removed: removed.map((s) => s.uuid) };
}

export type BatchDeleteRefusal = 'batch_distributed' | 'batch_emitted';

/** Shown through lt(); {v0} = part numbers, {v1} = the projects of the distributions. */
export const BATCH_DELETE_MESSAGES: Record<BatchDeleteRefusal, string> = {
  batch_distributed:
    'This split cannot be removed: part {v0} is distributed to jobs ({v1}). Remove these job distributions on Handovers first, then remove the split.',
  batch_emitted:
    'This split cannot be removed: part {v0} belongs to an emitted handover ({v1}).',
};

/** Why parts of a split cannot be deleted, or null when none of them is distributed to jobs. */
export function batchDeleteRefusal(
  parts: Array<{ part: number; distributions: number; emitted: number; projects: string | null }>
): { code: BatchDeleteRefusal; parts: string; projects: string; error: string } | null {
  const emitted = parts.filter((p) => p.emitted > 0);
  const blocked = emitted.length > 0 ? emitted : parts.filter((p) => p.distributions > 0);
  if (blocked.length === 0) return null;
  const code: BatchDeleteRefusal = emitted.length > 0 ? 'batch_emitted' : 'batch_distributed';
  const numbers = blocked.map((p) => p.part).join(', ');
  const projects = [...new Set(blocked.flatMap((p) => (p.projects ? p.projects.split('; ') : [])))].join(', ') || '-';
  return {
    code,
    parts: numbers,
    projects,
    error: BATCH_DELETE_MESSAGES[code].replace('{v0}', numbers).replace('{v1}', projects),
  };
}
