/**
 * @jest-environment node
 */
// Running Paid %, Due and Balance of a payment statement: payments are netted first, so a refund
// cancels a payment (payment f9c8f2_c3_11ddb2 showed Due -400 instead of 0 before 2026-12-09).
import { buildStatementRows } from './payment-statement-export';

const ledger = (date: string, amount: number) => ({ effectiveDate: date, accrual: amount, order: amount, createdAt: date });
const bank = (date: string, amount: number) => ({ date, nominalAmount: amount, accountCurrencyAmount: amount, createdAt: date });

describe('buildStatementRows running totals', () => {
  it('lets a refund on an expense payment cancel a payment', () => {
    const rows = buildStatementRows({
      payment: { isIncome: false },
      ledgerEntries: [ledger('2025-12-10', 200), ledger('2026-03-28', 39), ledger('2026-08-06', 300), ledger('2026-09-11', 150)],
      bankTransactions: [
        bank('2025-12-10', -200),
        bank('2026-02-18', 200), // the supplier returned money paid by mistake
        bank('2026-02-18', -200),
        bank('2026-03-28', -39),
        bank('2026-08-06', -300),
        bank('2026-09-11', -150),
      ],
    }).reverse(); // oldest first

    const refund = rows.find((r) => r.type === 'bank' && r.payment === 200)!;
    expect(refund.due).toBe(200);
    expect(refund.paidPercent).toBe(0);
    const last = rows[rows.length - 1];
    expect(last).toMatchObject({ due: 0, balance: 0, paidPercent: 100 });
  });

  it('counts income payments as they are', () => {
    const rows = buildStatementRows({
      payment: { isIncome: true },
      ledgerEntries: [ledger('2026-01-01', 1000)],
      bankTransactions: [bank('2026-01-05', 600), bank('2026-01-06', -100)],
    });
    expect(rows[0]).toMatchObject({ due: 500, balance: 500, paidPercent: 50 });
  });
});
