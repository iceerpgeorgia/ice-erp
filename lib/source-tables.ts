import { prisma } from '@/lib/prisma';
import { CASH_TABLE } from '@/lib/cash/constants';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Defense-in-depth: enforce that any raw bank statement table name is a plain
 * SQL identifier (letters, digits, underscores) before we ever interpolate it
 * into a `$queryRawUnsafe` SQL string. Even though `bank_accounts.raw_table_name`
 * is populated by trusted admin flows, validating here ensures a corrupted row
 * cannot become a SQL injection vector downstream.
 */
const RAW_TABLE_NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

/**
 * Returns the list of all deconsolidated raw bank table names configured
 * in the bank_accounts table. This replaces hardcoded SOURCE_TABLES / DECONSOLIDATED_TABLES
 * constants so that adding a new bank account automatically includes it in all queries.
 *
 * An account whose table does not exist yet is left out (and logged): one missing table would
 * otherwise fail the UNION of every report that reads all accounts.
 *
 * The cash ledger (cash_transactions) is always the last one: cash counts wherever bank transactions
 * do. It holds the cash of all insiders, so a caller that passes insiderUuids must read each table
 * through transactionSource() (lib/cash/constants.ts).
 *
 * @param insiderUuids  Optional list of insider UUIDs to restrict to specific insiders' accounts.
 */
export async function getSourceTables(insiderUuids?: string[]): Promise<string[]> {
  const clean = (insiderUuids ?? []).filter((u) => UUID_RE.test(u));
  const insiderFilter = clean.length > 0
    ? `AND insider_uuid = ANY(ARRAY[${clean.map((u) => `'${u}'::uuid`).join(', ')}]::uuid[])`
    : '';
  const rows = await prisma.$queryRawUnsafe<{ raw_table_name: string; table_exists: boolean }[]>(
    `SELECT raw_table_name, to_regclass(quote_ident(raw_table_name)) IS NOT NULL AS table_exists, id FROM bank_accounts WHERE raw_table_name IS NOT NULL AND raw_table_name <> '' AND is_active = true ${insiderFilter}
     UNION ALL SELECT '${CASH_TABLE}', to_regclass('public.${CASH_TABLE}') IS NOT NULL, NULL
     ORDER BY id NULLS LAST`
  );
  return rows
    .filter((r) => {
      if (r.table_exists) return true;
      console.error(`[source-tables] Bank table does not exist, left out: ${JSON.stringify(r.raw_table_name)}`);
      return false;
    })
    .map((r) => r.raw_table_name)
    .filter((name) => {
      if (RAW_TABLE_NAME_RE.test(name)) return true;
      console.error(`[source-tables] Rejected unsafe raw_table_name: ${JSON.stringify(name)}`);
      return false;
    });
}
