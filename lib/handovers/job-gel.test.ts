import { computeHandoverGel } from './job-gel';

const d = (amount: number, amountGel: number, paymentDate: string | null) => ({ amount, amountGel, paymentDate });

describe('computeHandoverGel', () => {
  it('values a handed-over lift as at the handover date', () => {
    const gel = computeHandoverGel({
      sellingPrice: 10000,
      certDate: '2026-06-09 00:00:00',
      rate: 2.7,
      distributions: [d(4000, 10800, '2026-05-01'), d(6000, 15600, '2026-07-17')],
    });
    // only the May payment is before the handover; the rest is at the handover rate
    expect(gel.paidGel).toBe(10800);
    expect(gel.debitGel).toBe(16200); // (10000 - 4000) × 2.7
    expect(gel.totalGel).toBe(27000);
    expect(gel.paidNominal).toBe(10000);
    expect(gel.debitNominal).toBe(0);
    expect(gel.paidOnOrAfterHandoverNominal).toBe(6000);
  });

  it('treats a payment on the handover day as not paid before it', () => {
    const gel = computeHandoverGel({
      sellingPrice: 1000,
      certDate: '2026-06-09',
      rate: 3,
      distributions: [d(1000, 2500, '2026-06-09')],
    });
    expect(gel.paidGel).toBe(0);
    expect(gel.debitGel).toBe(3000);
    expect(gel.totalGel).toBe(3000);
  });

  it('counts every payment for a lift without a handover', () => {
    const gel = computeHandoverGel({
      sellingPrice: 1000,
      certDate: null,
      rate: null,
      distributions: [d(400, 1000, '2026-06-09'), d(100, 270, null)],
    });
    expect(gel.paidGel).toBe(1270);
    expect(gel.debitGel).toBeNull();
    expect(gel.totalGel).toBeNull();
    expect(gel.paidPercent).toBe(50);
  });

  it('leaves the GEL debit empty until the rate is known, and keeps payments of unknown date', () => {
    const gel = computeHandoverGel({
      sellingPrice: 1000,
      certDate: '09.06.2026',
      rate: undefined,
      distributions: [d(500, 1300, null)],
    });
    expect(gel.paidGel).toBe(1300);
    expect(gel.debitGel).toBeNull();
  });
});
