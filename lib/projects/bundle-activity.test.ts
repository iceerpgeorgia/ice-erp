jest.mock('@/lib/prisma', () => ({ prisma: {} }));
jest.mock('@/lib/audit', () => ({ logAudit: jest.fn() }));
jest.mock('@/lib/bank-transactions/unbind-payment-ids', () => ({ rawBankTables: jest.fn() }));

import { planBundleActivity, type BundlePayment } from './bundle-activity';

const payment = (payment_id: string, is_active: boolean, has_value: boolean): BundlePayment => ({
  id: BigInt(1),
  payment_id,
  is_active,
  has_value,
});
const plan = (p: BundlePayment, money: string[] = []) => {
  const { activate, deactivate } = planBundleActivity([p], new Set(money));
  return activate.length ? 'activate' : deactivate.length ? 'deactivate' : 'leave';
};

describe('planBundleActivity', () => {
  it('switches off a payment without a value', () => {
    expect(plan(payment('a', true, false))).toBe('deactivate');
    expect(plan(payment('a', false, false))).toBe('leave');
  });

  it('switches a payment on when it gets a value', () => {
    expect(plan(payment('a', false, true))).toBe('activate');
    expect(plan(payment('a', true, true))).toBe('leave');
  });

  it('never hides a payment that has money', () => {
    expect(plan(payment('AB_1', true, false), ['ab_1'])).toBe('leave');
    expect(plan(payment('AB_1', false, false), ['ab_1'])).toBe('activate');
  });
});
