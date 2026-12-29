import { buildEmailData, buildEmailTemplate, type EmailDistribution, type EmailJob } from './email-template';

const job = (jobUuid: string, jobName: string, certDocNo: string | null, over: Partial<EmailJob> = {}): EmailJob => ({
  jobUuid, jobName, certDocNo, factoryNo: 'F1', brandName: 'OTIS', floors: 20, sellingPrice: 1000, paidNominal: 951, paidGel: 2500,
  paidPercent: 95.1, debitNominal: 49, totalGel: 2700, certDate: '2026-12-29T00:00:00.000Z', ...over,
});
const dist = (id1: string, id2: string, date: string, jobUuid: string | null, amount: number): EmailDistribution => ({
  id1, id2, date, jobUuid, amount, amountGel: amount * 2,
});

const input = {
  contractDate: '2023-08-11',
  currency: 'USD',
  jobs: [job('b', 'L0010', '2-26'), job('a', 'L0002', '1-26'), job('c', 'L0003', null)],
  distributions: [
    dist('111', '1', '2024-01-05', 'a', 100),
    dist('111', '1', '2024-01-05', 'a', 50.5),
    dist('111', '1', '2024-01-05', 'c', 7),
    dist('222', '2', '2025-02-06', 'b', 30),
    dist('CASH', '1', '2025-03-01', 'a', 1),
    dist('CASH', '2', '2025-04-01', 'b', 2),
    dist('333', '3', '2025-05-01', null, 0),
  ],
};

describe('handover email', () => {
  it('takes only certified lifts, by name', () => {
    expect(buildEmailData(input).jobs.map((j) => j.jobName)).toEqual(['L0002', 'L0010']);
  });
  it('adds the parts of one transaction together and keeps cash transactions apart', () => {
    expect(buildEmailData(input).payments.map((p) => [p.label, p.amount, p.gel])).toEqual([
      ['333', 0, 0], ['ნაღდი', 2, 4], ['ნაღდი', 1, 2], ['222', 30, 60], ['111', 157.5, 315],
    ]);
  });
  it('writes text and four tables with totals', () => {
    const { html, text } = buildEmailTemplate(input);
    expect(html.match(/<table/g)).toHaveLength(4);
    expect(text).toContain('11.08.2023 გაფორმებული');
    expect(text).toContain('L0002\tF1\tOTIS\t20\t1,000.00\t951.00\t2,500.00\t95%\t49.00\t2,700.00\t29.12.2026\t1-26');
    expect(text).toContain('ჯამი\t\t381.00\t190.50');
    // Lift without a certificate is left out of the split, its 7.00 too
    expect(text).toContain('ჯამი\t-\t2.00\t1.00\t30.00\t150.50\t183.50');
  });
  it('escapes names', () => {
    const { html } = buildEmailTemplate({ ...input, jobs: [job('a', 'L<1>&', '1')] });
    expect(html).toContain('L&lt;1&gt;&amp;');
  });
});
