/**
 * The payments with something due (as in the Payments Report), of one counteragent or, without one, of all.
 * The set also holds '' (never a payment ID), so a loaded set is never empty: the lists show every
 * payment while the set is empty, i.e. until it is loaded, and nothing when no payment is due.
 */
export async function fetchDuePaymentIds(counteragentUuid?: string | null): Promise<Set<string>> {
  const query = counteragentUuid ? `?counteragentUuid=${encodeURIComponent(counteragentUuid)}` : '';
  const response = await fetch(`/api/payments-report${query}`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const rows: Array<{ paymentId?: string | null; due?: number }> = await response.json();
  return new Set(['', ...rows.filter((row) => (row.due ?? 0) > 0 && row.paymentId).map((row) => row.paymentId as string)]);
}
