import { prisma } from '@/lib/prisma';
import { getSourceTables } from '@/lib/source-tables';
import { undistributedPayments, type UndistributedPayment } from './late-payments';

/** Income of a project (bank and cash, split transactions by part) that is not distributed to its lifts yet. */
export async function loadUndistributedPayments(projectUuid: string): Promise<UndistributedPayment[]> {
  const payments = await prisma.$queryRawUnsafe<Array<{ payment_id: string; distributed: number }>>(
    `SELECT p.payment_id,
            (SELECT COALESCE(sum(j.amount), 0) FROM payments_jobs j WHERE j.payment_uuid::text = p.record_uuid::text)::float8 AS distributed
       FROM payments p JOIN financial_codes f ON f.uuid = p.financial_code_uuid
      WHERE p.project_uuid = $1::uuid AND p.is_active = true AND f.is_income = true`,
    projectUuid
  );
  const tables = await getSourceTables();
  if (payments.length === 0 || tables.length === 0) return [];
  const ids = payments.map((p) => p.payment_id);
  const raw = tables
    .map((t) => `SELECT uuid::text AS uuid, payment_id, COALESCE(correction_date::text, transaction_date::text) AS d, nominal_amount FROM "${t}"`)
    .join(' UNION ALL ');
  const rows = await prisma.$queryRawUnsafe<Array<{ payment_id: string; d: string | null; amount: number; distributed: number }>>(
    `WITH raw AS (${raw}),
     parts AS (
       SELECT r.uuid, NULL::text AS part, r.payment_id, r.d, r.nominal_amount AS amount FROM raw r
        WHERE r.payment_id = ANY($1::text[])
          AND NOT EXISTS (SELECT 1 FROM bank_transaction_batches b WHERE b.raw_record_uuid::text = r.uuid)
       UNION ALL
       SELECT r.uuid, b.uuid::text, x.payment_id, r.d, COALESCE(NULLIF(b.nominal_amount, 0), b.partition_amount) * sign(r.nominal_amount)
         FROM bank_transaction_batches b
         LEFT JOIN payments p ON p.record_uuid::text = b.payment_uuid::text
         CROSS JOIN LATERAL (SELECT COALESCE(p.payment_id, b.payment_id) AS payment_id) x
         JOIN raw r ON r.uuid = b.raw_record_uuid::text
        WHERE x.payment_id = ANY($1::text[])
     )
     SELECT x.payment_id, left(x.d, 10) AS d, x.amount::float8 AS amount,
            (SELECT COALESCE(sum(j.amount), 0) FROM payments_jobs j
              WHERE CASE WHEN x.part IS NULL THEN j.raw_record_uuid::text = x.uuid ELSE j.batch_partition_uuid::text = x.part END)::float8 AS distributed
       FROM parts x`,
    ids
  );
  return undistributedPayments(
    rows.map((r) => ({ paymentId: r.payment_id, date: r.d, amount: r.amount, distributed: r.distributed })),
    new Map(payments.map((p) => [p.payment_id, p.distributed]))
  );
}
