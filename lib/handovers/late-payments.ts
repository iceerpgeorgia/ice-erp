// Income received after a handover and not distributed to the lifts yet. It covers the lifts' Debit
// Nominal on the Handovers page; the GEL columns are valued as at the handover and never use it.

import { toDateKey } from './job-gel';

/** One income transaction (or batch part) in the payment's currency. */
export type IncomeTransaction = { paymentId: string; date: string | null; amount: number; distributed: number };
export type UndistributedPayment = { paymentId: string; date: string; amount: number };

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * What is left to distribute of each transaction. A payment never has more left than it received in
 * total minus everything distributed of it (refunds, and old distributions not tied to one
 * transaction, count here); the newest transactions keep what is left.
 */
export function undistributedPayments(
  transactions: IncomeTransaction[],
  distributedByPayment: Map<string, number>
): UndistributedPayment[] {
  const byPayment = new Map<string, IncomeTransaction[]>();
  for (const t of transactions) byPayment.set(t.paymentId, [...(byPayment.get(t.paymentId) ?? []), t]);
  const out: UndistributedPayment[] = [];
  for (const [paymentId, list] of Array.from(byPayment)) {
    let left = list.reduce((s, t) => s + t.amount, 0) - (distributedByPayment.get(paymentId) ?? 0);
    const newestFirst = [...list].sort((a, b) => (toDateKey(b.date) ?? '').localeCompare(toDateKey(a.date) ?? ''));
    for (const t of newestFirst) {
      const date = toDateKey(t.date);
      const amount = round2(Math.min(t.amount - t.distributed, left));
      if (!date || amount < 0.05) continue; // a cent or two is rounding of a distributed payment
      left -= amount;
      out.push({ paymentId, date, amount });
    }
  }
  return out;
}

/**
 * How much of each lift's Debit Nominal the undistributed payments cover: in proportion to what the
 * lifts still owe, never more than they owe. A payment counts only when every lift that still owes
 * was handed over on or before its date; otherwise it may be for a lift not handed over yet, and a
 * person has to distribute it.
 */
export function coverDebitNominal(
  lifts: Array<{ jobUuid: string; certDate: string | null | undefined; debitNominal: number }>,
  payments: UndistributedPayment[]
): Map<string, number> {
  const covered = new Map<string, number>();
  const owed = new Map(lifts.map((l) => [l.jobUuid, l.debitNominal]));
  for (const payment of [...payments].sort((a, b) => a.date.localeCompare(b.date))) {
    const open = lifts.filter((l) => (owed.get(l.jobUuid) ?? 0) > 0);
    const allHandedOver = open.every((l) => {
      const cert = toDateKey(l.certDate ?? null);
      return cert !== null && cert <= payment.date;
    });
    if (!allHandedOver) continue;
    const total = round2(open.reduce((s, l) => s + owed.get(l.jobUuid)!, 0));
    let toCover = Math.min(payment.amount, total);
    let base = total;
    for (const lift of open) {
      const debt = owed.get(lift.jobUuid)!;
      // The share is taken of what is left, so the parts add up to the payment to the cent.
      const part = base > 0 ? Math.min(debt, round2((toCover * debt) / base)) : 0;
      toCover = round2(toCover - part);
      base = round2(base - debt);
      owed.set(lift.jobUuid, round2(debt - part));
      covered.set(lift.jobUuid, round2((covered.get(lift.jobUuid) ?? 0) + part));
    }
  }
  return covered;
}
