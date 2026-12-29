import { prisma } from '@/lib/prisma';

const RAW_TABLE_NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Date of the bank transaction behind each job distribution (payments_jobs row):
 * the correction date when set, otherwise the transaction date, as YYYY-MM-DD.
 * A batch partition takes the date of its raw transaction. Keyed by distribution uuid.
 */
export async function loadDistributionPaymentDates(
  rows: Array<{ uuid: string; raw_record_uuid: string | null; batch_partition_uuid: string | null }>,
): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  if (rows.length === 0) return out;

  const partitionUuids = Array.from(
    new Set(rows.map((r) => r.batch_partition_uuid).filter((u): u is string => Boolean(u && UUID_RE.test(u)))),
  );
  const rawByPartition = new Map<string, string>();
  if (partitionUuids.length > 0) {
    const parts = await prisma.bank_transaction_batches.findMany({
      where: { uuid: { in: partitionUuids } },
      select: { uuid: true, raw_record_uuid: true },
    });
    parts.forEach((p) => rawByPartition.set(p.uuid, p.raw_record_uuid));
  }

  const rawFor = (r: (typeof rows)[number]) =>
    (r.batch_partition_uuid ? rawByPartition.get(r.batch_partition_uuid) : null) ?? r.raw_record_uuid ?? null;

  const rawUuids = Array.from(
    new Set(rows.map(rawFor).filter((u): u is string => Boolean(u && UUID_RE.test(u)))),
  );
  const dateByRaw = new Map<string, string | null>();
  if (rawUuids.length > 0) {
    const tables = (
      await prisma.$queryRawUnsafe<Array<{ t: string }>>(
        `SELECT DISTINCT raw_table_name AS t FROM bank_accounts WHERE raw_table_name IS NOT NULL AND raw_table_name <> ''
         UNION SELECT 'cash_transactions'`,
      )
    )
      .map((r) => r.t)
      .filter((t) => RAW_TABLE_NAME_RE.test(t));
    const existing = (
      await prisma.$queryRawUnsafe<Array<{ t: string }>>(
        `SELECT table_name AS t FROM information_schema.tables WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
        tables,
      )
    ).map((r) => r.t);
    if (existing.length > 0) {
      const union = existing
        .map(
          (t) =>
            `SELECT uuid::text AS u, COALESCE(correction_date::text, transaction_date::text) AS d FROM "${t}" WHERE uuid = ANY($1::uuid[])`,
        )
        .join(' UNION ALL ');
      const found = await prisma.$queryRawUnsafe<Array<{ u: string; d: string | null }>>(union, rawUuids);
      found.forEach((f) => dateByRaw.set(f.u, f.d ? String(f.d).slice(0, 10) : null));
    }
  }

  rows.forEach((r) => {
    const raw = rawFor(r);
    out.set(r.uuid, raw ? (dateByRaw.get(raw) ?? null) : null);
  });
  return out;
}
