import { Decimal } from '@prisma/client/runtime/library';

export type RateRow = Record<string, unknown>;

/**
 * Cash amount in the payment's currency at the NBG rate row given, the same way as for bank
 * transactions: GEL → X divides by rate(X), X → GEL multiplies by rate(X), X → Y multiplies by
 * rate(X) ÷ rate(Y). Null when a rate is missing (never an unconverted amount).
 */
export function convertCash(
  amount: string | number,
  accountCode: string,
  nominalCode: string,
  rates: RateRow | null | undefined
): { rate: string; nominal: string } | null {
  const value = new Decimal(amount);
  if (accountCode === nominalCode) return { rate: '1', nominal: value.toString() };
  const rateOf = (code: string) => {
    const raw = rates?.[`${code.toLowerCase()}_rate`];
    const n = raw === null || raw === undefined ? null : new Decimal(String(raw));
    return n && n.gt(0) ? n : null;
  };
  const money = (d: Decimal) => d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toString();
  if (accountCode === 'GEL') {
    const rate = rateOf(nominalCode);
    return rate && { rate: rate.toString(), nominal: money(value.div(rate)) };
  }
  const accountRate = rateOf(accountCode);
  if (nominalCode === 'GEL') {
    return accountRate && { rate: accountRate.toString(), nominal: money(value.mul(accountRate)) };
  }
  const nominalRate = rateOf(nominalCode);
  if (!accountRate || !nominalRate) return null;
  const cross = accountRate.div(nominalRate);
  return { rate: cross.toString(), nominal: money(value.mul(cross)) };
}
