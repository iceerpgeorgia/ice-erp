import { coverDebitNominal, undistributedPayments } from './late-payments';

const lift = (jobUuid: string, certDate: string | null, debitNominal: number) => ({ jobUuid, certDate, debitNominal });
const pay = (date: string, amount: number) => ({ paymentId: 'p', date, amount });

describe('coverDebitNominal', () => {
  it('covers the whole debt, split by what each lift owes, to the cent', () => {
    const c = coverDebitNominal([lift('a', '2026-10-01', 3333.33), lift('b', '2026-10-01', 3333.33), lift('c', '2026-10-01', 3333.34)], [pay('2026-10-20', 10000)]);
    expect([c.get('a'), c.get('b'), c.get('c')]).toEqual([3333.33, 3333.33, 3333.34]);
  });
  it('splits a part payment without losing a cent', () => {
    const c = coverDebitNominal([lift('a', '2026-10-01', 100), lift('b', '2026-10-01', 100), lift('c', '2026-10-01', 100)], [pay('2026-10-20', 100)]);
    expect(Array.from(c.values()).reduce((s, n) => s + n, 0)).toBeCloseTo(100, 6);
  });
  it('never covers more than is owed; a paid lift without a certificate does not matter', () => {
    const c = coverDebitNominal([lift('a', '2026-10-01', 100), lift('b', null, 0), lift('d', '2026-10-01', -5)], [pay('2026-10-01', 400)]);
    expect(Array.from(c)).toEqual([['a', 100]]);
  });
  it('does not guess when a lift not handed over by that date still owes money', () => {
    expect(coverDebitNominal([lift('a', '2026-10-01', 100), lift('b', null, 500)], [pay('2026-10-20', 100)]).size).toBe(0);
    expect(coverDebitNominal([lift('a', '2026-10-01', 100), lift('c', '2026-11-01', 500)], [pay('2026-10-20', 100)]).size).toBe(0);
  });
  it('ignores payments before the certificate', () => {
    expect(coverDebitNominal([lift('a', '2026-10-01', 100)], [pay('2026-09-30', 100)]).size).toBe(0);
  });
});

describe('undistributedPayments', () => {
  const t = (date: string, amount: number, distributed = 0) => ({ paymentId: 'p', date, amount, distributed });
  it('returns what is not distributed yet', () => {
    expect(undistributedPayments([t('2026-01-01', 100, 100), t('2026-10-20', 50)], new Map([['p', 100]]))).toEqual([pay('2026-10-20', 50)]);
  });
  it('counts a refund and old distributions not tied to a transaction', () => {
    expect(undistributedPayments([t('2026-08-07', 15000), t('2026-08-07', -15000)], new Map())).toEqual([]);
    expect(undistributedPayments([t('2026-08-07', 100)], new Map([['p', 100]]))).toEqual([]);
  });
});
