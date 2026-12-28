import { prisma } from '@/lib/prisma';

export type BindablePayment = {
  currency_uuid: string | null;
  counteragent_uuid: string | null;
  project_uuid: string | null;
  financial_code_uuid: string | null;
  source: 'payments' | 'salary_accruals';
};

type Db = Pick<typeof prisma, 'payments' | 'salary_accruals'>;

/**
 * What a bank transaction can be bound to: a payment, or a salary accrual (salary payment IDs,
 * e.g. NP_…_PRL122026, live only in salary_accruals). Null when the ID is neither.
 */
export async function findBindablePayment(
  paymentId: string,
  db: Db = prisma
): Promise<BindablePayment | null> {
  const payment = await db.payments.findUnique({
    where: { payment_id: paymentId },
    select: {
      currency_uuid: true,
      counteragent_uuid: true,
      project_uuid: true,
      financial_code_uuid: true,
    },
  });
  if (payment) return { ...payment, source: 'payments' };

  const accrual = await db.salary_accruals.findFirst({
    where: { payment_id: paymentId },
    select: {
      nominal_currency_uuid: true,
      counteragent_uuid: true,
      financial_code_uuid: true,
    },
    orderBy: { salary_month: 'desc' },
  });
  if (!accrual) return null;
  return {
    currency_uuid: accrual.nominal_currency_uuid,
    counteragent_uuid: accrual.counteragent_uuid,
    project_uuid: null, // salaries have no project
    financial_code_uuid: accrual.financial_code_uuid,
    source: 'salary_accruals',
  };
}
