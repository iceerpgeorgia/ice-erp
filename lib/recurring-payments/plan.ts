// Which carry-over ledger entries the recurring-payments job creates (pure, tested in plan.test.ts).
//
// Rules (decided 2026-12-08):
// - The amount is the accrual and order total of the most recent month that has entries, if that
//   month is at most SOURCE_LOOKBACK_MONTHS before the current month. Older ones are treated as
//   stopped and get nothing until someone adds an entry by hand.
// - Every month after that one up to the current month that has no entry gets one (missed runs and
//   entries added after the 1st no longer stop a payment for good, as they did before).
// - A month that has any non-deleted entry is never touched.

export const SOURCE_LOOKBACK_MONTHS = 4;

/** 'YYYY-MM' */
export type Month = string;

export type MonthTotals = { accrual: number; order: number };

export type PlannedEntry = {
  paymentId: string;
  month: Month;
  /** Last day of the month, 'YYYY-MM-DD'. */
  effectiveDate: string;
  accrual: number;
  order: number;
  sourceMonth: Month;
};

export const monthOf = (date: Date): Month =>
  `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;

export function addMonths(month: Month, n: number): Month {
  const [y, m] = month.split('-').map(Number);
  return monthOf(new Date(Date.UTC(y, m - 1 + n, 1)));
}

export function lastDayOf(month: Month): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/**
 * months: the payment's non-deleted ledger totals by month (months with entries only).
 * Returns the entries to create, oldest first.
 */
export function planRecurringEntries(
  paymentId: string,
  months: Map<Month, MonthTotals>,
  currentMonth: Month
): { entries: PlannedEntry[]; reason?: string } {
  if (months.has(currentMonth)) return { entries: [], reason: 'current month has an entry' };

  const earliest = addMonths(currentMonth, -SOURCE_LOOKBACK_MONTHS);
  let source: Month | null = null;
  for (let m = addMonths(currentMonth, -1); m >= earliest; m = addMonths(m, -1)) {
    const totals = months.get(m);
    if (totals && (totals.accrual !== 0 || totals.order !== 0)) {
      source = m;
      break;
    }
  }
  if (!source) {
    return { entries: [], reason: `no entry since ${earliest} (treated as stopped)` };
  }

  const { accrual, order } = months.get(source)!;
  const entries: PlannedEntry[] = [];
  for (let m = addMonths(source, 1); m <= currentMonth; m = addMonths(m, 1)) {
    if (months.has(m)) continue;
    entries.push({ paymentId, month: m, effectiveDate: lastDayOf(m), accrual, order, sourceMonth: source });
  }
  return { entries };
}
