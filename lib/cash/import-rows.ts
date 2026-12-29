// The rows of the cash Excel file, turned into cash transactions (or the reasons they cannot be).

/** Column headers of the file; the upload finds the columns by these names. */
export const CASH_COLUMNS = {
  date: 'Date',
  employee: 'Employee',
  company: 'Company',
  amount: 'Amount',
  currency: 'Currency',
  counteragent: 'Counteragent Tax ID',
  payment: 'Payment ID',
  description: 'Description',
  comment: 'Comment',
} as const;

export type CashInput = {
  date: string;
  employeeUuid: string;
  insiderUuid: string;
  amount: string;
  currencyUuid: string;
  counteragentUuid: string | null;
  paymentId: string | null;
  description: string | null;
  comment: string | null;
};

export type CashPerson = { uuid: string; name: string; taxId: string | null };
export type CashLookups = {
  employees: CashPerson[];
  companies: Array<{ uuid: string; name: string }>;
  currencies: Array<{ uuid: string; code: string }>;
  counteragents: CashPerson[];
};

const text = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
const same = (v: unknown) => text(v).toLowerCase();
/** Tax IDs lose their leading zeros in Excel, so they are compared without them. */
const taxKey = (v: unknown) => text(v).replace(/\s/g, '').replace(/^0+/, '').toLowerCase();

const isRealDate = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
};

/** yyyy-mm-dd from dd.mm.yyyy, dd/mm/yyyy, yyyy-mm-dd or an Excel date number; null when it is no date. */
export function parseCashDate(value: unknown): string | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 1 || value > 80000) return null;
    return new Date(Math.round((Math.floor(value) - 25569) * 86400000)).toISOString().slice(0, 10);
  }
  const s = text(value);
  const dmy = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(s);
  const iso = dmy ? `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}` : s;
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) && isRealDate(iso) ? iso : null;
}

/** An amount with at most 2 decimals, as a plain decimal text ("-1000.55"); null when it is not one, or is 0. */
export function parseCashAmount(value: unknown): string | null {
  let s = typeof value === 'number' ? String(Math.round(value * 1e6) / 1e6) : text(value).replace(/[\s']/g, '').replace(/−/g, '-');
  if (s.includes(',') && s.includes('.')) {
    // The separator that comes last is the decimal one.
    s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else {
    s = s.replace(',', '.');
  }
  if (!/^[+-]?\d+(\.\d{1,2})?$/.test(s)) return null;
  const n = s.replace(/^\+/, '');
  return Number(n) === 0 ? null : n;
}

const findPerson = (people: CashPerson[], typed: unknown): CashPerson[] => {
  const key = taxKey(typed);
  const byTax = key ? people.filter((p) => p.taxId && taxKey(p.taxId) === key) : [];
  return byTax.length > 0 ? byTax : people.filter((p) => same(p.name) === same(typed));
};

export type ParsedCashRow = { row: number; input: CashInput | null; errors: string[]; label: string };

export function parseCashRows(rows: Array<Record<string, unknown>>, lookups: CashLookups): ParsedCashRow[] {
  const out: ParsedCashRow[] = [];
  rows.forEach((r, index) => {
    const cell = (key: keyof typeof CASH_COLUMNS) => r[CASH_COLUMNS[key]];
    if (Object.keys(CASH_COLUMNS).every((k) => !text(cell(k as keyof typeof CASH_COLUMNS)))) return; // empty row
    const errors: string[] = [];
    const date = parseCashDate(cell('date'));
    if (!date) errors.push(`"${text(cell('date'))}" is not a date (write it like 31.12.2026)`);
    const amount = parseCashAmount(cell('amount'));
    if (!amount) errors.push(`"${text(cell('amount'))}" is not an amount (a number other than 0, at most 2 decimals)`);

    const employees = findPerson(lookups.employees, cell('employee'));
    if (employees.length !== 1) {
      errors.push(
        employees.length === 0
          ? `Employee "${text(cell('employee'))}" not found (use the name or tax ID on the Lists sheet)`
          : `Several employees are called "${text(cell('employee'))}": write the tax ID`
      );
    }
    const company = lookups.companies.find((c) => same(c.name) === same(cell('company')));
    if (!company) errors.push(`Company "${text(cell('company'))}" not found (use a name on the Lists sheet)`);
    const code = text(cell('currency')).toUpperCase() || 'GEL';
    const currency = lookups.currencies.find((c) => c.code === code);
    if (!currency) errors.push(`Currency "${code}" not found`);

    let counteragentUuid: string | null = null;
    if (text(cell('counteragent'))) {
      const key = taxKey(cell('counteragent'));
      const found = lookups.counteragents.filter((p) => p.taxId && taxKey(p.taxId) === key);
      if (found.length === 1) counteragentUuid = found[0].uuid;
      else {
        errors.push(
          found.length === 0
            ? `No counteragent with tax ID ${text(cell('counteragent'))}`
            : `Several counteragents have tax ID ${text(cell('counteragent'))}`
        );
      }
    }
    out.push({
      row: index + 2, // Excel row number (row 1 is the header)
      label: [date ? date.split('-').reverse().join('.') : text(cell('date')), text(cell('employee')), text(cell('amount')), code].filter(Boolean).join(' · '),
      errors,
      input:
        errors.length > 0
          ? null
          : {
              date: date!,
              employeeUuid: employees[0].uuid,
              insiderUuid: company!.uuid,
              amount: amount!,
              currencyUuid: currency!.uuid,
              counteragentUuid,
              paymentId: text(cell('payment')) || null,
              description: text(cell('description')) || null,
              comment: text(cell('comment')) || null,
            },
    });
  });
  return out;
}
