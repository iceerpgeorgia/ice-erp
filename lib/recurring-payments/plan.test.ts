import { addMonths, lastDayOf, planRecurringEntries, type MonthTotals } from './plan';

const months = (entries: Record<string, number>) =>
  new Map<string, MonthTotals>(Object.entries(entries).map(([m, v]) => [m, { accrual: v, order: v }]));

describe('recurring payments plan', () => {
  it('copies last month into the current month', () => {
    const { entries } = planRecurringEntries('p', months({ '2026-11': 500 }), '2026-12');
    expect(entries).toEqual([
      { paymentId: 'p', month: '2026-12', effectiveDate: '2026-12-31', accrual: 500, order: 500, sourceMonth: '2026-11' },
    ]);
  });

  it('fills the months a missed run left empty (2dbeaa: last entry August)', () => {
    const { entries } = planRecurringEntries('p', months({ '2026-07': 300, '2026-08': 300 }), '2026-12');
    expect(entries.map((e) => [e.month, e.effectiveDate, e.accrual])).toEqual([
      ['2026-09', '2026-09-30', 300],
      ['2026-10', '2026-10-31', 300],
      ['2026-11', '2026-11-30', 300],
      ['2026-12', '2026-12-31', 300],
    ]);
  });

  it('never touches a month that has an entry, and copies the latest month', () => {
    const { entries } = planRecurringEntries('p', months({ '2026-08': 650, '2026-10': 800 }), '2026-12');
    expect(entries.map((e) => [e.month, e.accrual, e.sourceMonth])).toEqual([
      ['2026-11', 800, '2026-10'],
      ['2026-12', 800, '2026-10'],
    ]);
  });

  it('does nothing when the current month already has an entry', () => {
    expect(planRecurringEntries('p', months({ '2026-11': 1, '2026-12': 1 }), '2026-12')).toEqual({
      entries: [],
      reason: 'current month has an entry',
    });
  });

  it('treats a payment with no entry in the last 4 months as stopped (256097: last entry April)', () => {
    const { entries, reason } = planRecurringEntries('p', months({ '2026-04': 650 }), '2026-12');
    expect(entries).toEqual([]);
    expect(reason).toBe('no entry since 2026-08 (treated as stopped)');
  });

  it('skips months whose entries add up to zero when choosing the amount', () => {
    const { entries } = planRecurringEntries('p', months({ '2026-10': 400, '2026-11': 0 }), '2026-12');
    expect(entries.map((e) => [e.month, e.accrual, e.sourceMonth])).toEqual([['2026-12', 400, '2026-10']]);
  });

  it('handles the year boundary', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2027-01', -1)).toBe('2026-12');
    expect(lastDayOf('2028-02')).toBe('2028-02-29');
    const { entries } = planRecurringEntries('p', months({ '2026-12': 100 }), '2027-01');
    expect(entries.map((e) => e.effectiveDate)).toEqual(['2027-01-31']);
  });
});
