import { prisma } from '@/lib/prisma';
import { logAudit } from '@/lib/audit';
import { rawBankTables } from '@/lib/bank-transactions/unbind-payment-ids';

export type BundlePayment = {
  id: bigint;
  payment_id: string | null;
  is_active: boolean;
  /** Has a ledger entry with an accrual or order other than 0. */
  has_value: boolean;
};

/**
 * Which bundle payments to switch on or off: one with a value is active, one without is not.
 * A payment without a value that already has money stays (or becomes) active, so the money never
 * disappears from the Payments Report.
 */
export function planBundleActivity(payments: BundlePayment[], idsWithMoney: Set<string>) {
  const activate: BundlePayment[] = [];
  const deactivate: BundlePayment[] = [];
  for (const p of payments) {
    const shown = p.has_value || idsWithMoney.has(String(p.payment_id || '').trim().toLowerCase());
    if (shown && !p.is_active) activate.push(p);
    if (!shown && p.is_active) deactivate.push(p);
  }
  return { activate, deactivate };
}

/** Payment IDs (lower case) that have a bank or cash transaction, a part of a split or an adjustment. */
async function paymentIdsWithMoney(ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const sources = (await rawBankTables()).map(
    (table) => `SELECT lower(btrim(payment_id)) AS id FROM "${table}" WHERE lower(btrim(payment_id)) = ANY($1::text[])`
  );
  sources.push(
    `SELECT lower(btrim(payment_id)) FROM bank_transaction_batches WHERE lower(btrim(payment_id)) = ANY($1::text[])`,
    `SELECT lower(btrim(p.payment_id)) FROM bank_transaction_batches b JOIN payments p ON p.record_uuid = b.payment_uuid
      WHERE lower(btrim(p.payment_id)) = ANY($1::text[])`,
    `SELECT lower(btrim(payment_id)) FROM payment_adjustments
      WHERE is_deleted IS NOT TRUE AND lower(btrim(payment_id)) = ANY($1::text[])`
  );
  const rows = await prisma.$queryRawUnsafe<Array<{ id: string }>>(sources.join(' UNION '), ids);
  return new Set(rows.map((r) => r.id));
}

/** Bring is_active of the bundle payments of one project (or of all projects) in line with their value. */
export async function syncBundlePaymentActivity(
  projectUuid?: string | null
): Promise<{ activated: number; deactivated: number }> {
  const payments = await prisma.$queryRawUnsafe<BundlePayment[]>(
    `SELECT p.id, p.payment_id, p.is_active,
            EXISTS (SELECT 1 FROM payments_ledger l
                     WHERE l.payment_id = p.payment_id AND l.is_deleted IS NOT TRUE
                       AND (COALESCE(l.accrual, 0) <> 0 OR COALESCE(l."order", 0) <> 0)) AS has_value
       FROM payments p
      WHERE p.is_bundle_payment = true AND ($1::uuid IS NULL OR p.project_uuid = $1::uuid)`,
    projectUuid ?? null
  );
  const withoutValue = payments
    .filter((p) => !p.has_value)
    .map((p) => String(p.payment_id || '').trim().toLowerCase())
    .filter(Boolean);
  const { activate, deactivate } = planBundleActivity(payments, await paymentIdsWithMoney(withoutValue));

  for (const [list, isActive] of [[activate, true], [deactivate, false]] as const) {
    if (list.length === 0) continue;
    await prisma.$executeRawUnsafe(
      `UPDATE payments SET is_active = $1, updated_at = NOW() WHERE id = ANY($2::bigint[])`,
      isActive,
      list.map((p) => p.id)
    );
    await logAudit({
      table: 'payments',
      recordId: list[0].id,
      action: isActive ? 'activate' : 'deactivate',
      changes: {
        source: isActive ? 'Bundle payment has a value or money' : 'Bundle payment without a value',
        project_uuid: projectUuid ?? null,
        payment_ids: list.map((p) => p.payment_id),
      },
    });
  }
  return { activated: activate.length, deactivated: deactivate.length };
}
