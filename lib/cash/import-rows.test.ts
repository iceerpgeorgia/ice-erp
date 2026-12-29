import { CASH_COLUMNS as C, parseCashAmount, parseCashDate, parseCashRows, type CashLookups } from './import-rows';
import { convertCash } from './convert';

const lookups: CashLookups = {
  employees: [
    { uuid: 'e1', name: 'გიორგი ბერიძე', taxId: '01000000001' },
    { uuid: 'e2', name: 'ნინო კაპანაძე', taxId: '01000000002' },
    { uuid: 'e3', name: 'ნინო კაპანაძე', taxId: '01000000003' },
  ],
  companies: [{ uuid: 'i1', name: 'ICE' }],
  currencies: [{ uuid: 'gel', code: 'GEL' }, { uuid: 'usd', code: 'USD' }],
  counteragents: [{ uuid: 'c1', name: 'შპს ტესტი', taxId: '0123456789' }],
};
const base = { [C.date]: '05.12.2026', [C.employee]: 'გიორგი  ბერიძე', [C.company]: 'ice', [C.amount]: '-150,5', [C.currency]: 'usd' };

describe('cash Excel rows', () => {
  it('reads dates written in every accepted way and refuses impossible ones', () => {
    expect(parseCashDate('5.12.2026')).toBe('2026-12-05');
    expect(parseCashDate('2026-12-05')).toBe('2026-12-05');
    expect(parseCashDate(46361)).toBe('2026-12-05');
    expect(parseCashDate('31.02.2026')).toBeNull();
    expect(parseCashDate('')).toBeNull();
  });
  it('reads amounts and refuses zero, text and more than 2 decimals', () => {
    expect(parseCashAmount('1 000,55')).toBe('1000.55');
    expect(parseCashAmount('1,000.55')).toBe('1000.55');
    expect(parseCashAmount('1.000,55')).toBe('1000.55');
    expect(parseCashAmount(-20.1)).toBe('-20.1');
    expect(parseCashAmount('0')).toBeNull();
    expect(parseCashAmount('1.005')).toBeNull();
    expect(parseCashAmount('ten')).toBeNull();
  });
  it('turns a row into a cash transaction, matching tax IDs without their leading zeros', () => {
    const [r] = parseCashRows([{ ...base, [C.counteragent]: 123456789, [C.payment]: 'abc' }], lookups);
    expect(r.errors).toEqual([]);
    expect(r.label.startsWith('05.12.2026')).toBe(true);
    expect(r.input).toMatchObject({ date: '2026-12-05', employeeUuid: 'e1', insiderUuid: 'i1', amount: '-150.5', currencyUuid: 'usd', counteragentUuid: 'c1', paymentId: 'abc' });
  });
  it('asks for the tax ID when two employees have the same name', () => {
    expect(parseCashRows([{ ...base, [C.employee]: 'ნინო კაპანაძე' }], lookups)[0].errors[0]).toMatch(/Several employees/);
    expect(parseCashRows([{ ...base, [C.employee]: '1000000003' }], lookups)[0].input?.employeeUuid).toBe('e3');
  });
  it('skips empty rows and keeps the Excel row numbers', () => {
    const rows = parseCashRows([{}, { ...base, [C.company]: 'X' }], lookups);
    expect(rows).toHaveLength(1);
    expect(rows[0].row).toBe(3);
    expect(rows[0].input).toBeNull();
  });
});

describe('convertCash', () => {
  const rates = { usd_rate: '2.7', eur_rate: '3.24' };
  it('converts in each direction and never returns an unconverted amount', () => {
    expect(convertCash('-270', 'GEL', 'USD', rates)).toEqual({ rate: '2.7', nominal: '-100' });
    expect(convertCash('100', 'USD', 'GEL', rates)).toEqual({ rate: '2.7', nominal: '270' });
    expect(convertCash('100', 'EUR', 'USD', rates)).toEqual({ rate: '1.2', nominal: '120' });
    expect(convertCash('5.5', 'GEL', 'GEL', null)).toEqual({ rate: '1', nominal: '5.5' });
    expect(convertCash('5', 'GEL', 'USD', {})).toBeNull();
  });
});
