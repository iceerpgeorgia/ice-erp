import { prisma } from '@/lib/prisma';
import { getSourceTables } from '@/lib/source-tables';
import { CASH_OFFSET, CASH_TABLE } from './constants';
import { convertCash, type RateRow } from './convert';
import type { CashInput, CashLookups } from './import-rows';

type Db = Pick<typeof prisma, '$queryRawUnsafe' | '$executeRawUnsafe'>;

const BATCH_OFFSET = 2000000000000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v);

/** A refusal the user should read; `status` is the HTTP status. */
export class CashError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

const SPLIT = 'This cash transaction is split into a batch: remove the batch first.';
const DISTRIBUTED = 'This cash transaction is distributed to jobs: remove its job distributions first (Handovers).';

/** Database refusals (triggers, unique link) as messages for the user; anything else unchanged. */
function readable(error: unknown): unknown {
  const text = String((error as Error)?.message ?? error);
  if (text.includes('cash_transaction_split')) return new CashError(SPLIT, 409);
  if (text.includes('cash_transaction_distributed')) return new CashError(DISTRIBUTED, 409);
  if (text.includes('source_bank_uuid')) return new CashError('This bank transaction is already linked to a cash entry.', 409);
  return error;
}

const todayTbilisi = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Tbilisi' });

type PaymentRow = {
  payment_id: string;
  currency_uuid: string | null;
  counteragent_uuid: string | null;
  project_uuid: string | null;
  financial_code_uuid: string | null;
  insider_uuid: string | null;
};

/** Payments and salary accruals by payment ID (salary payment IDs live only in salary_accruals). */
async function loadPayments(ids: string[], db: Db): Promise<Map<string, PaymentRow>> {
  if (ids.length === 0) return new Map();
  const rows = await db.$queryRawUnsafe<PaymentRow[]>(
    `SELECT p.payment_id, p.currency_uuid::text, p.counteragent_uuid::text, p.project_uuid::text,
            p.financial_code_uuid::text, COALESCE(pr.insider_uuid, p.insider_uuid)::text AS insider_uuid
       FROM payments p LEFT JOIN projects pr ON pr.project_uuid = p.project_uuid
      WHERE p.payment_id = ANY($1::text[]) AND p.is_active = true
     UNION ALL
     SELECT * FROM (
       SELECT DISTINCT ON (sa.payment_id) sa.payment_id, sa.nominal_currency_uuid::text, sa.counteragent_uuid::text,
              NULL::text, sa.financial_code_uuid::text, sa.insider_uuid::text
         FROM salary_accruals sa
        WHERE sa.payment_id = ANY($1::text[]) AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.payment_id = sa.payment_id)
        ORDER BY sa.payment_id, sa.salary_month DESC) s`,
    ids
  );
  return new Map(rows.map((r) => [r.payment_id, r]));
}

/** For each date, the NBG rates in force: its own row, else the latest earlier one. */
async function loadRates(dates: string[], db: Db): Promise<Map<string, RateRow>> {
  if (dates.length === 0) return new Map();
  const rows = await db.$queryRawUnsafe<Array<RateRow & { req: string }>>(
    `SELECT d.req, r.* FROM unnest($1::text[]) AS d(req)
       JOIN LATERAL (SELECT * FROM nbg_exchange_rates n WHERE n.date <= d.req::date ORDER BY n.date DESC LIMIT 1) r ON true`,
    dates
  );
  return new Map(rows.map((r) => [r.req, r]));
}

type Prepared = Record<string, string | null>;
export type PrepareResult = { ok: true; value: Prepared } | { ok: false; error: string };

/** Checks cash transactions and fills what follows from their payment and the NBG rate. Saves nothing. */
export async function prepareCash(inputs: CashInput[], db: Db = prisma): Promise<PrepareResult[]> {
  const unique = (values: Array<string | null>) => Array.from(new Set(values.filter((v): v is string => Boolean(v))));
  const payments = await loadPayments(unique(inputs.map((i) => i.paymentId)), db);
  const people = await db.$queryRawUnsafe<Array<{ uuid: string; employee: boolean; insider: boolean }>>(
    `SELECT counteragent_uuid::text AS uuid, (COALESCE(is_emploee, false) OR COALESCE(was_emploee, false)) AS employee,
            COALESCE(insider, false) AS insider
       FROM counteragents WHERE counteragent_uuid::text = ANY($1::text[])`,
    unique(inputs.flatMap((i) => [i.employeeUuid, i.insiderUuid, i.counteragentUuid]))
  );
  const person = new Map(people.map((p) => [p.uuid, p]));
  const currencies = await db.$queryRawUnsafe<Array<{ uuid: string; code: string }>>(`SELECT uuid::text, code FROM currencies`);
  const codeOf = new Map(currencies.map((c) => [c.uuid, c.code]));
  const rates = await loadRates(unique(inputs.map((i) => i.date)), db);
  const today = todayTbilisi();

  return inputs.map((i): PrepareResult => {
    const fail = (error: string): PrepareResult => ({ ok: false, error });
    if (i.date > today) return fail('The date is in the future');
    if (!person.get(i.employeeUuid)?.employee) return fail('The person is not an employee (Counteragents → employee)');
    if (!person.get(i.insiderUuid)?.insider) return fail('The company is not one of our companies');
    if (i.counteragentUuid && !person.has(i.counteragentUuid)) return fail('Counteragent not found');
    const accountCode = codeOf.get(i.currencyUuid);
    if (!accountCode) return fail('Currency not found');

    const payment = i.paymentId ? payments.get(i.paymentId) : null;
    if (i.paymentId && !payment) return fail(`Payment not found: ${i.paymentId}`);
    if (payment && !payment.currency_uuid) return fail(`Payment ${i.paymentId} has no currency`);
    if (payment && i.counteragentUuid && payment.counteragent_uuid !== i.counteragentUuid) {
      return fail(`Payment ${i.paymentId} belongs to another counteragent`);
    }
    if (payment?.insider_uuid && payment.insider_uuid !== i.insiderUuid) {
      return fail(`Payment ${i.paymentId} belongs to another company`);
    }
    const nominalUuid = payment?.currency_uuid ?? i.currencyUuid;
    const nominalCode = codeOf.get(nominalUuid) ?? '';
    const converted = convertCash(i.amount, accountCode, nominalCode, rates.get(i.date));
    if (!converted) return fail(`No NBG ${accountCode}/${nominalCode} rate for ${i.date}: update the NBG rates and try again`);
    return {
      ok: true,
      value: {
        employee_uuid: i.employeeUuid,
        insider_uuid: i.insiderUuid,
        transaction_date: i.date,
        description: i.description,
        comment: i.comment,
        counteragent_uuid: payment?.counteragent_uuid ?? i.counteragentUuid,
        project_uuid: payment?.project_uuid ?? null,
        financial_code_uuid: payment?.financial_code_uuid ?? null,
        account_currency_uuid: i.currencyUuid,
        account_currency_amount: i.amount,
        nominal_currency_uuid: nominalUuid,
        nominal_amount: converted.nominal,
        exchange_rate: converted.rate,
        payment_id: payment?.payment_id ?? null,
      },
    };
  });
}

const COLUMN_TYPES: Record<string, string> = {
  employee_uuid: 'uuid', insider_uuid: 'uuid', transaction_date: 'text', description: 'text', comment: 'text',
  counteragent_uuid: 'uuid', project_uuid: 'uuid', financial_code_uuid: 'uuid', account_currency_uuid: 'uuid',
  account_currency_amount: 'numeric', nominal_currency_uuid: 'uuid', nominal_amount: 'numeric', exchange_rate: 'numeric',
  payment_id: 'text', source_bank_table: 'text', source_bank_uuid: 'uuid',
};

/** Saves prepared rows in one statement (all or none) and returns their ids in the ledger. */
export async function insertCash(rows: Prepared[], createdBy: string, db: Db = prisma): Promise<Array<{ id: number; uuid: string }>> {
  if (rows.length === 0) return [];
  const names = Object.keys(COLUMN_TYPES);
  try {
    const saved = await db.$queryRawUnsafe<Array<{ id: bigint; uuid: string }>>(
      `INSERT INTO ${CASH_TABLE} (${names.join(', ')}, created_by)
       SELECT ${names.join(', ')}, $2 FROM jsonb_to_recordset($1::jsonb) AS x(${names.map((n) => `${n} ${COLUMN_TYPES[n]}`).join(', ')})
       RETURNING id, uuid::text`,
      JSON.stringify(rows),
      createdBy
    );
    return saved.map((r) => ({ id: Number(r.id), uuid: r.uuid }));
  } catch (error) {
    throw readable(error);
  }
}

export async function createCash(input: CashInput, createdBy: string, db: Db = prisma) {
  const [result] = await prepareCash([input], db);
  if (!result.ok) throw new CashError(result.error);
  return (await insertCash([result.value], createdBy, db))[0];
}

type CashRow = {
  id: bigint; uuid: string; employee_uuid: string; insider_uuid: string; transaction_date: string; correction_date: string | null;
  description: string | null; comment: string | null; counteragent_uuid: string | null; account_currency_uuid: string;
  account_currency_amount: string; nominal_currency_uuid: string; payment_id: string | null; source_bank_uuid: string | null;
  split: boolean; distributed: boolean;
};

export async function getCash(id: number, db: Db = prisma): Promise<CashRow> {
  const rows = await db.$queryRawUnsafe<CashRow[]>(
    `SELECT c.id, c.uuid::text, c.employee_uuid::text, c.insider_uuid::text, c.transaction_date, c.correction_date::text,
            c.description, c.comment, c.counteragent_uuid::text, c.account_currency_uuid::text,
            c.account_currency_amount::text, c.nominal_currency_uuid::text, c.payment_id, c.source_bank_uuid::text,
            EXISTS (SELECT 1 FROM bank_transaction_batches b WHERE b.raw_record_uuid::text = c.uuid::text) AS split,
            EXISTS (SELECT 1 FROM payments_jobs j WHERE j.raw_record_uuid = c.uuid) AS distributed
       FROM ${CASH_TABLE} c WHERE c.id = $1::bigint`,
    id
  );
  if (!rows[0]) throw new CashError('Cash transaction not found', 404);
  return rows[0];
}

export type CashEdit = Partial<Omit<CashInput, 'paymentId'>>;

/**
 * Changes the cash side of a transaction (date, employee, company, amount, currency, counteragent,
 * texts). Its payment is changed with the same edit window as a bank transaction's.
 */
export async function updateCash(id: number, edit: CashEdit, db: Db = prisma): Promise<{ before: CashRow; changed: Prepared }> {
  const before = await getCash(id, db);
  const next = {
    date: edit.date ?? before.transaction_date,
    employeeUuid: edit.employeeUuid ?? before.employee_uuid,
    insiderUuid: edit.insiderUuid ?? before.insider_uuid,
    amount: edit.amount ?? before.account_currency_amount,
    currencyUuid: edit.currencyUuid ?? before.account_currency_uuid,
    counteragentUuid: edit.counteragentUuid === undefined ? before.counteragent_uuid : edit.counteragentUuid,
    description: edit.description === undefined ? before.description : edit.description,
    comment: edit.comment === undefined ? before.comment : edit.comment,
  };
  const moneyChanged =
    next.date !== before.transaction_date ||
    next.insiderUuid !== before.insider_uuid ||
    next.currencyUuid !== before.account_currency_uuid ||
    Number(next.amount) !== Number(before.account_currency_amount) ||
    next.counteragentUuid !== before.counteragent_uuid;
  if (moneyChanged) {
    if (before.split) throw new CashError(SPLIT, 409);
    if (before.distributed) throw new CashError(DISTRIBUTED, 409);
    if (before.source_bank_uuid) {
      throw new CashError('This entry mirrors a bank transaction: only the employee and the texts can be changed. Delete it to unlink the bank transaction.', 409);
    }
  }

  // A split keeps its parts' payments; its own payment_id is only the batch marker.
  const paymentId = before.split ? null : before.payment_id;
  const [checked] = await prepareCash([{ ...next, paymentId }], db);
  if (!checked.ok) throw new CashError(checked.error);
  const changed: Prepared = {
    employee_uuid: next.employeeUuid,
    description: next.description,
    comment: next.comment,
  };
  if (moneyChanged) {
    const correction = before.correction_date && before.correction_date.slice(0, 10) !== next.date ? before.correction_date.slice(0, 10) : null;
    const codes = await db.$queryRawUnsafe<Array<{ uuid: string; code: string }>>(`SELECT uuid::text, code FROM currencies`);
    const codeOf = (uuid: string) => codes.find((c) => c.uuid === uuid)?.code ?? '';
    // Without a payment the nominal currency follows the cash currency, unless a person chose another one.
    const nominalUuid =
      paymentId || before.nominal_currency_uuid !== before.account_currency_uuid ? before.nominal_currency_uuid : next.currencyUuid;
    const rateDate = correction ?? next.date;
    const converted = convertCash(next.amount, codeOf(next.currencyUuid), codeOf(nominalUuid), (await loadRates([rateDate], db)).get(rateDate));
    if (!converted) throw new CashError(`No NBG rate for ${rateDate}: update the NBG rates and try again`);
    Object.assign(changed, {
      transaction_date: next.date,
      correction_date: correction,
      insider_uuid: next.insiderUuid,
      counteragent_uuid: next.counteragentUuid,
      account_currency_uuid: next.currencyUuid,
      account_currency_amount: next.amount,
      nominal_currency_uuid: nominalUuid,
      nominal_amount: converted.nominal,
      exchange_rate: converted.rate,
    });
  }
  const names = Object.keys(changed);
  const typeOf = (n: string) => (n === 'correction_date' ? 'date' : COLUMN_TYPES[n]);
  try {
    await db.$executeRawUnsafe(
      `UPDATE ${CASH_TABLE} SET ${names.map((n, i) => `${n} = $${i + 2}::text::${typeOf(n)}`).join(', ')}, updated_at = now() WHERE id = $1::bigint`,
      id,
      ...names.map((n) => changed[n])
    );
  } catch (error) {
    throw readable(error);
  }
  return { before, changed };
}

export async function deleteCash(id: number, db: Db = prisma): Promise<CashRow> {
  const before = await getCash(id, db);
  if (before.split) throw new CashError(SPLIT, 409);
  if (before.distributed) throw new CashError(DISTRIBUTED, 409);
  try {
    await db.$executeRawUnsafe(`DELETE FROM ${CASH_TABLE} WHERE id = $1::bigint`, id);
  } catch (error) {
    throw readable(error);
  }
  return before;
}

/** Every bank transaction a person marked as an employee's cash, with the cash entry that mirrors it. */
export async function listBankLinks(db: Db = prisma) {
  const rows = await db.$queryRawUnsafe<Array<{ id: bigint; bank_uuid: string; employee: string }>>(
    `SELECT c.id, c.source_bank_uuid::text AS bank_uuid, e.name AS employee
       FROM ${CASH_TABLE} c JOIN counteragents e ON e.counteragent_uuid = c.employee_uuid
      WHERE c.source_bank_uuid IS NOT NULL`
  );
  return rows.map((r) => ({ ...r, id: Number(r.id) }));
}

/**
 * Marks a bank transaction as cash given to an employee (money out of the bank) or handed back by
 * one (money in): adds the opposite amount to the employee's cash. The entry is never bound to a
 * payment, so the money is counted once, on the bank side.
 */
export async function linkBankTransaction(sourceTable: string, bankUuid: string, employeeUuid: string, createdBy: string, db: Db = prisma) {
  const tables = (await getSourceTables()).filter((t) => t !== CASH_TABLE);
  if (!tables.includes(sourceTable)) throw new CashError('Not a bank transaction', 400);
  const rows = await db.$queryRawUnsafe<Array<{ date: string; amount: string; currency: string; description: string | null; conversion: string | null; insider: string | null; split: boolean }>>(
    `SELECT left(t.transaction_date, 10) AS date, t.account_currency_amount::text AS amount, t.account_currency_uuid::text AS currency,
            t.description, to_jsonb(t)->>'conversion_id' AS conversion,
            (SELECT ba.insider_uuid::text FROM bank_accounts ba WHERE ba.raw_table_name = $2 LIMIT 1) AS insider,
            EXISTS (SELECT 1 FROM bank_transaction_batches b WHERE b.raw_record_uuid::text = t.raw_record_uuid::text) AS split
       FROM "${sourceTable}" t WHERE t.uuid = $1::uuid`,
    bankUuid,
    sourceTable
  );
  const bank = rows[0];
  if (!bank) throw new CashError('Bank transaction not found', 404);
  if (bank.split) throw new CashError('This bank transaction is split into a batch, so it cannot be linked to cash as a whole.', 409);
  if (bank.conversion) throw new CashError('This bank transaction is a currency conversion, not cash.', 409);
  if (!bank.insider) throw new CashError('The bank account has no company: set it on Bank Accounts.', 409);
  const [checked] = await prepareCash(
    [{
      date: bank.date, employeeUuid, insiderUuid: bank.insider, currencyUuid: bank.currency, counteragentUuid: null, paymentId: null,
      amount: bank.amount.startsWith('-') ? bank.amount.slice(1) : `-${bank.amount}`,
      description: bank.description, comment: null,
    }],
    db
  );
  if (!checked.ok) throw new CashError(checked.error);
  return (await insertCash([{ ...checked.value, source_bank_table: sourceTable, source_bank_uuid: bankUuid }], createdBy, db))[0];
}

/** Which of these rows are already in the ledger (same employee, company, date, amount, currency and description). */
export async function findExistingCash(rows: Prepared[], db: Db = prisma): Promise<Set<number>> {
  if (rows.length === 0) return new Set();
  const found = await db.$queryRawUnsafe<Array<{ n: number }>>(
    `SELECT x.n FROM jsonb_to_recordset($1::jsonb) AS x(n int, employee_uuid uuid, insider_uuid uuid, transaction_date text,
            account_currency_amount numeric, account_currency_uuid uuid, description text)
      WHERE EXISTS (SELECT 1 FROM ${CASH_TABLE} c
        WHERE c.employee_uuid = x.employee_uuid AND c.insider_uuid = x.insider_uuid AND c.transaction_date = x.transaction_date
          AND c.account_currency_amount = x.account_currency_amount AND c.account_currency_uuid = x.account_currency_uuid
          AND COALESCE(c.description, '') = COALESCE(x.description, ''))`,
    JSON.stringify(rows.map((r, n) => ({ n, ...r })))
  );
  return new Set(found.map((f) => f.n));
}

/** Rows for the Cash Transactions page, shaped like /api/bank-transactions; a split shows one row per part. */
export async function listCash(filter: { insiderUuids: string[]; from?: string | null; to?: string | null }, db: Db = prisma) {
  const rows = await db.$queryRawUnsafe<any[]>(
    `SELECT c.*, c.id AS source_id, '${CASH_TABLE}' AS source_table,
            b.id AS part_id, b.uuid::text AS batch_partition_uuid, b.batch_id,
            CASE WHEN b.id IS NULL THEN c.account_currency_amount ELSE b.partition_amount * sign(c.account_currency_amount) END::float8 AS amount,
            CASE WHEN b.id IS NULL THEN c.nominal_amount
                 ELSE COALESCE(NULLIF(b.nominal_amount, 0), b.partition_amount) * sign(c.account_currency_amount) END::float8 AS nominal,
            CASE WHEN b.id IS NULL THEN c.payment_id
                 ELSE COALESCE(CASE WHEN b.payment_id ILIKE 'BTC_%' THEN NULL ELSE b.payment_id END, bp.payment_id) END AS shown_payment_id,
            ca.counteragent_uuid::text AS shown_counteragent_uuid, ca.counteragent AS counteragent_name,
            p.project_uuid::text AS shown_project_uuid, p.project_index,
            fc.uuid::text AS shown_code_uuid, fc.validation AS financial_code,
            cn.uuid::text AS shown_nominal_uuid, cn.code AS nominal_currency_code, cc.code AS account_currency_code,
            e.name AS employee_name, COALESCE(i.insider_name, i.name) AS insider_name,
            (SELECT n.usd_rate FROM nbg_exchange_rates n WHERE n.date <= COALESCE(c.correction_date, c.transaction_date::date) ORDER BY n.date DESC LIMIT 1)::float8 AS usd_gel_rate
       FROM ${CASH_TABLE} c
       LEFT JOIN bank_transaction_batches b ON b.raw_record_uuid::text = c.uuid::text
       LEFT JOIN payments bp ON bp.record_uuid::text = b.payment_uuid::text
       JOIN counteragents e ON e.counteragent_uuid = c.employee_uuid
       JOIN counteragents i ON i.counteragent_uuid = c.insider_uuid
       LEFT JOIN counteragents ca ON ca.counteragent_uuid = COALESCE(b.counteragent_uuid, bp.counteragent_uuid, c.counteragent_uuid)
       LEFT JOIN projects p ON p.project_uuid = COALESCE(b.project_uuid, bp.project_uuid, c.project_uuid)
       LEFT JOIN financial_codes fc ON fc.uuid = COALESCE(b.financial_code_uuid, bp.financial_code_uuid, c.financial_code_uuid)
       LEFT JOIN currencies cn ON cn.uuid = COALESCE(b.nominal_currency_uuid, bp.currency_uuid, c.nominal_currency_uuid)
       JOIN currencies cc ON cc.uuid = c.account_currency_uuid
      WHERE c.insider_uuid::text = ANY($1::text[])
        AND ($2::text IS NULL OR c.transaction_date >= $2) AND ($3::text IS NULL OR c.transaction_date <= $3)
      ORDER BY c.transaction_date DESC, c.id DESC, b.partition_sequence`,
    filter.insiderUuids,
    filter.from ?? null,
    filter.to ?? null
  );
  return rows.map((r) => ({
    id: r.part_id === null ? Number(r.id) + CASH_OFFSET : Number(r.part_id) + BATCH_OFFSET + CASH_OFFSET,
    source_table: CASH_TABLE,
    source_id: Number(r.source_id),
    uuid: r.uuid,
    raw_record_uuid: r.raw_record_uuid,
    bank_account_uuid: r.bank_account_uuid,
    dockey: r.dockey,
    entriesid: r.entriesid,
    transaction_date: r.transaction_date,
    correction_date: r.correction_date,
    exchange_rate: r.exchange_rate === null ? null : Number(r.exchange_rate),
    usd_gel_rate: r.usd_gel_rate,
    description: r.description,
    comment: r.comment,
    counteragent_uuid: r.shown_counteragent_uuid,
    counteragent_name: r.counteragent_name,
    project_uuid: r.shown_project_uuid,
    project_index: r.project_index,
    financial_code_uuid: r.shown_code_uuid,
    financial_code: r.financial_code,
    account_currency_uuid: r.account_currency_uuid,
    account_currency_code: r.account_currency_code,
    account_currency_amount: r.amount,
    nominal_currency_uuid: r.shown_nominal_uuid,
    nominal_currency_code: r.nominal_currency_code,
    nominal_amount: r.nominal,
    payment_id: r.shown_payment_id,
    batch_id: r.batch_id,
    batch_partition_id: r.part_id === null ? null : Number(r.part_id),
    batch_partition_uuid: r.batch_partition_uuid,
    is_batch: r.part_id !== null,
    parsing_lock: true,
    created_at: r.created_at,
    updated_at: r.updated_at,
    account_number: r.employee_name,
    bank_name: r.insider_name,
    employee_uuid: r.employee_uuid,
    insider_uuid: r.insider_uuid,
    is_bank_linked: Boolean(r.source_bank_uuid),
  }));
}

/** What every employee received, spent and still holds, per company and currency (all dates). */
export async function listCashBalances(insiderUuids: string[], db: Db = prisma) {
  return db.$queryRawUnsafe<Array<{ employee_uuid: string; employee: string; insider: string; currency: string; received: number; spent: number; balance: number }>>(
    `SELECT c.employee_uuid::text, e.name AS employee, COALESCE(i.insider_name, i.name) AS insider, cc.code AS currency,
            COALESCE(sum(c.account_currency_amount) FILTER (WHERE c.account_currency_amount > 0), 0)::float8 AS received,
            COALESCE(-sum(c.account_currency_amount) FILTER (WHERE c.account_currency_amount < 0), 0)::float8 AS spent,
            sum(c.account_currency_amount)::float8 AS balance
       FROM ${CASH_TABLE} c
       JOIN counteragents e ON e.counteragent_uuid = c.employee_uuid
       JOIN counteragents i ON i.counteragent_uuid = c.insider_uuid
       JOIN currencies cc ON cc.uuid = c.account_currency_uuid
      WHERE c.insider_uuid::text = ANY($1::text[])
      GROUP BY 1, 2, 3, 4 ORDER BY 2, 3, 4`,
    insiderUuids
  );
}

/** Employees, companies, currencies and counteragents for the form and the Excel file. */
export async function loadCashLookups(db: Db = prisma): Promise<CashLookups> {
  const people = await db.$queryRawUnsafe<Array<{ uuid: string; name: string; tax_id: string | null; employee: boolean }>>(
    `SELECT counteragent_uuid::text AS uuid, name, NULLIF(btrim(identification_number), '') AS tax_id,
            (COALESCE(is_emploee, false) OR COALESCE(was_emploee, false)) AS employee
       FROM counteragents WHERE name IS NOT NULL AND (is_active = true OR is_emploee OR was_emploee) ORDER BY name`
  );
  const companies = await db.$queryRawUnsafe<Array<{ uuid: string; name: string }>>(
    `SELECT counteragent_uuid::text AS uuid, COALESCE(insider_name, name) AS name FROM counteragents WHERE insider = true ORDER BY id`
  );
  const currencies = await db.$queryRawUnsafe<Array<{ uuid: string; code: string }>>(
    `SELECT uuid::text, code FROM currencies WHERE is_active = true ORDER BY (code <> 'GEL'), code`
  );
  const toPerson = (p: (typeof people)[number]) => ({ uuid: p.uuid, name: p.name, taxId: p.tax_id });
  return { employees: people.filter((p) => p.employee).map(toPerson), counteragents: people.map(toPerson), companies, currencies };
}
