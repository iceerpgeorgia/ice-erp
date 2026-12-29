/** The cash ledger table. It has the columns the reports read from the raw bank tables. */
export const CASH_TABLE = 'cash_transactions';

/**
 * Added to a cash transaction's id to make the synthetic id shared with bank transactions. One value
 * for both numbering schemes in use (fixed offsets, and bank account id × 10 billion); it must stay
 * below the batch offset 2,000,000,000,000.
 */
export const CASH_OFFSET = 1900000000000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The FROM item of a transaction table. The bank tables of other insiders are already left out by
 * getSourceTables; cash of all insiders is in one table, so it is narrowed to them here.
 */
export function transactionSource(table: string, insiderUuids?: string[]): string {
  const insiders = (insiderUuids ?? []).filter((u) => UUID_RE.test(u));
  if (table !== CASH_TABLE || insiders.length === 0) return `"${table}"`;
  return `(SELECT * FROM "${CASH_TABLE}" WHERE insider_uuid = ANY(ARRAY[${insiders
    .map((u) => `'${u}'::uuid`)
    .join(', ')}])) cash_of_insiders`;
}

/** SQL for the "account" of a row: the employee for cash, else `bankSql`. `alias` needs source_table and id. */
export function accountLabelSql(alias: string, bankSql: string, prefix = ''): string {
  return `CASE WHEN ${alias}.source_table = '${CASH_TABLE}' THEN (
    SELECT '${prefix}' || e.name FROM ${CASH_TABLE} ct
      JOIN counteragents e ON e.counteragent_uuid = ct.employee_uuid
     WHERE ct.id = ${alias}.id) ELSE ${bankSql} END`;
}
