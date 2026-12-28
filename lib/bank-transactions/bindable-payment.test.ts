jest.mock('@/lib/prisma', () => ({ prisma: {} }));
import { findBindablePayment } from './bindable-payment';

const db = (payment: unknown, accrual: unknown) =>
  ({
    payments: { findUnique: jest.fn().mockResolvedValue(payment) },
    salary_accruals: { findFirst: jest.fn().mockResolvedValue(accrual) },
  }) as any;

describe('findBindablePayment', () => {
  it('returns an ordinary payment without looking at salaries', async () => {
    const d = db({ currency_uuid: 'c', counteragent_uuid: 'a', project_uuid: 'p', financial_code_uuid: 'f' }, null);
    expect(await findBindablePayment('x', d)).toEqual({
      currency_uuid: 'c', counteragent_uuid: 'a', project_uuid: 'p', financial_code_uuid: 'f', source: 'payments',
    });
    expect(d.salary_accruals.findFirst).not.toHaveBeenCalled();
  });

  it('finds a salary accrual by its payment ID', async () => {
    const d = db(null, { nominal_currency_uuid: 'gel', counteragent_uuid: 'a', financial_code_uuid: 'f' });
    expect(await findBindablePayment('NP_73e075_NJ_4532f8_PRL122026', d)).toEqual({
      currency_uuid: 'gel', counteragent_uuid: 'a', project_uuid: null, financial_code_uuid: 'f', source: 'salary_accruals',
    });
  });

  it('returns null for an ID that is neither', async () => {
    expect(await findBindablePayment('nope', db(null, null))).toBeNull();
  });
});
