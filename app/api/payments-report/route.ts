import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma, withRetry } from '@/lib/prisma';
import { getSourceTables } from '@/lib/source-tables';
// insider-selection import removed \u2014 payments report is now a global report

export const revalidate = 0;
export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
  'Pragma': 'no-cache',
  'Expires': '0',
} as const;

export async function GET(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get query parameters
    const { searchParams } = new URL(request.url);
    const maxDate = searchParams.get('maxDate');
    const projectUuidParam = searchParams.get('projectUuid');
    // Validate UUID format to prevent SQL injection (used in queryRawUnsafe)
    const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const safeProjectUuid = projectUuidParam && UUID_REGEX.test(projectUuidParam) ? projectUuidParam : null;

    const counteragentUuidParam = searchParams.get('counteragentUuid');
    const counteragentFilter = counteragentUuidParam && UUID_REGEX.test(counteragentUuidParam)
      ? `AND p.counteragent_uuid = '${counteragentUuidParam}'::uuid`
      : '';

    // Load ALL source tables regardless of insider selection — the payments report is a
    // global cross-entity report. Filtering by the user's current insider cookie caused
    // colleagues with a narrowed insider selection to see incomplete sums.
    let sourceTables: string[] = [];
    try {
      sourceTables = await getSourceTables();
    } catch (sourceTableError) {
      console.error('[payments-report] Failed to load source tables, falling back to ledger-only mode:', sourceTableError);
    }

    // No insider-based WHERE filter on payment rows — every active user should see all payments.
    const insiderWhereClause = '';

    const ledgerDateFilter = maxDate ? `WHERE pl.effective_date::date <= '${maxDate}'::date` : '';
    const bankDateFilter = maxDate ? `AND transaction_date::date <= '${maxDate}'::date` : '';

    const rawUnionQuery = sourceTables.length
      ? sourceTables.map((table) => (
        `SELECT raw_record_uuid::text AS raw_record_uuid, counteragent_uuid::uuid AS counteragent_uuid, payment_id::text AS payment_id FROM "${table}"`
      )).join(' UNION ALL ')
      : 'SELECT NULL::text AS raw_record_uuid, NULL::uuid AS counteragent_uuid, NULL::text AS payment_id WHERE false';

    const rawUnionBankQuery = sourceTables.length
      ? sourceTables.map((table) => (
        `SELECT raw_record_uuid::text AS raw_record_uuid, payment_id::text AS payment_id, nominal_amount::numeric AS nominal_amount, transaction_date::date AS transaction_date, account_currency_amount::numeric AS account_currency_amount, counteragent_uuid::text AS counteragent_uuid FROM "${table}"`
      )).join(' UNION ALL ')
      : 'SELECT NULL::text AS raw_record_uuid, NULL::text AS payment_id, NULL::numeric AS nominal_amount, NULL::date AS transaction_date, NULL::numeric AS account_currency_amount, NULL::text AS counteragent_uuid WHERE false';

    // Query to get payments with aggregated ledger data and actual payments from bank accounts
    // Use subqueries to prevent Cartesian product when payment has multiple ledger entries AND bank transactions
    const query = `
      WITH raw_union AS (
        ${rawUnionQuery}
      ),
      raw_union_bank AS (
        ${rawUnionBankQuery}
      ),
      jobs_per_project AS (
        SELECT
          jp.project_uuid,
          COUNT(DISTINCT jp.job_uuid) as job_count
        FROM job_projects jp
        INNER JOIN jobs j ON jp.job_uuid = j.job_uuid AND j.is_active = true
        GROUP BY jp.project_uuid
      ),
      unbound_counteragent AS (
        SELECT
          counteragent_uuid,
          COUNT(*) as unbound_count
        FROM raw_union ru
        WHERE ru.counteragent_uuid IS NOT NULL
          AND (ru.payment_id IS NULL OR ru.payment_id = '')
          AND NOT EXISTS (
            SELECT 1 FROM bank_transaction_batches btb
            WHERE btb.raw_record_uuid::text = ru.raw_record_uuid::text
          )
        GROUP BY counteragent_uuid
      ),
      adj_agg AS (
        SELECT
          payment_id,
          SUM(COALESCE(nominal_amount, amount)) as total_adjustment
        FROM payment_adjustments
        WHERE (is_deleted = false OR is_deleted IS NULL)
        GROUP BY payment_id
      )
      SELECT 
        p.id as payment_row_id,
        p.payment_id,
        p.record_uuid as payment_uuid,
        to_jsonb(p)->>'label' as label,
        p.project_uuid,
        p.counteragent_uuid,
        ca.id as counteragent_row_id,
        p.financial_code_uuid,
        p.job_uuid,
        p.income_tax,
        p.currency_uuid,
        p.is_active,
        to_jsonb(p)->>'is_recurring' as is_recurring,
        p.is_project_derived,
        p.is_bundle_payment,
        p.payment_bundle_uuid,
        proj.project_index,
        proj.project_name,
        proj.address as project_address,
        COALESCE(proj.insider_uuid, p.insider_uuid)::text as insider_uuid,
        COALESCE(ins.insider_name, ins.name) as insider_name,
        ca.counteragent as counteragent_formatted,
        ca.name as counteragent_name,
        ca.identification_number as counteragent_id,
        ca.iban as counteragent_iban,
        ca.phone as counteragent_phone,
        et.name_ka as counteragent_entity_name,
        et.is_natural_person as counteragent_is_natural_person,
        fc.validation as financial_code_validation,
        fc.code as financial_code,
        fc.description as financial_code_description,
        fc.is_income as financial_code_is_income,
        fc.parent_uuid as financial_code_parent_uuid,
        pfc.validation as parent_financial_code_validation,
        pfc.code as parent_financial_code,
        j.job_name,
        j.weight as job_weight,
        j.floors,
        curr.code as currency_code,
        COALESCE(jpp.job_count, 0) as job_count,
        COALESCE(uc.unbound_count, 0) as unbound_count,
        COALESCE(ledger_agg.total_accrual, 0) as total_accrual,
        COALESCE(ledger_agg.total_order, 0) as total_order,
        COALESCE(ledger_agg.ledger_users, '') as ledger_users,
        COALESCE(ledger_agg.confirmed, false) as confirmed,
        ledger_agg.latest_ledger_created_at,
        COALESCE(bank_agg.total_payment, 0) + COALESCE(adj_agg.total_adjustment, 0) as total_payment,
        COALESCE(adj_agg.total_adjustment, 0) as total_adjustment,
        COALESCE(GREATEST(ledger_agg.latest_ledger_date, bank_agg.latest_bank_date), ledger_agg.latest_ledger_date, bank_agg.latest_bank_date) as latest_date
      FROM payments p
      LEFT JOIN projects proj ON p.project_uuid = proj.project_uuid
      LEFT JOIN counteragents ins ON ins.counteragent_uuid = COALESCE(proj.insider_uuid, p.insider_uuid)
      LEFT JOIN counteragents ca ON p.counteragent_uuid = ca.counteragent_uuid
      LEFT JOIN financial_codes fc ON p.financial_code_uuid = fc.uuid
      LEFT JOIN financial_codes pfc ON fc.parent_uuid = pfc.uuid
      LEFT JOIN jobs j ON p.job_uuid = j.job_uuid
      LEFT JOIN jobs_per_project jpp ON p.project_uuid = jpp.project_uuid
      LEFT JOIN currencies curr ON p.currency_uuid = curr.uuid
      LEFT JOIN entity_types et ON ca.entity_type_uuid = et.entity_type_uuid
      LEFT JOIN unbound_counteragent uc ON p.counteragent_uuid = uc.counteragent_uuid
      LEFT JOIN adj_agg ON p.payment_id = adj_agg.payment_id
      LEFT JOIN (
        SELECT 
          payment_id,
          SUM(accrual) as total_accrual,
          SUM("order") as total_order,
          STRING_AGG(
            DISTINCT COALESCE(NULLIF(u.email, ''), pl.user_email),
            ', '
            ORDER BY COALESCE(NULLIF(u.email, ''), pl.user_email)
          ) as ledger_users,
          BOOL_AND(COALESCE(confirmed, false)) as confirmed,
          MAX(effective_date) as latest_ledger_date,
          MAX(created_at) as latest_ledger_created_at
        FROM payments_ledger pl
        LEFT JOIN "User" u ON u.email = pl.user_email
        ${ledgerDateFilter ? `${ledgerDateFilter} AND` : 'WHERE'} (pl.is_deleted = false OR pl.is_deleted IS NULL)
        GROUP BY payment_id
      ) ledger_agg ON p.payment_id = ledger_agg.payment_id
      LEFT JOIN (
        SELECT 
          payment_id,
          SUM(nominal_amount) as total_payment,
          MAX(transaction_date::date) as latest_bank_date
        FROM (
          SELECT
            cba.payment_id,
            cba.nominal_amount,
            cba.transaction_date
          FROM raw_union_bank cba
          WHERE NOT EXISTS (
            SELECT 1 FROM bank_transaction_batches btb
            WHERE btb.raw_record_uuid::text = cba.raw_record_uuid::text
          )
          AND cba.payment_id NOT ILIKE 'BTC_%'

          UNION ALL

          SELECT
            COALESCE(
              CASE WHEN btb.payment_id ILIKE 'BTC_%' THEN NULL ELSE btb.payment_id END,
              p.payment_id
            ) as payment_id,
            (COALESCE(NULLIF(btb.nominal_amount, 0), btb.partition_amount) * CASE WHEN cba.account_currency_amount < 0 THEN -1 ELSE 1 END) as nominal_amount,
            cba.transaction_date
          FROM raw_union_bank cba
          JOIN bank_transaction_batches btb
            ON btb.raw_record_uuid::text = cba.raw_record_uuid::text
          LEFT JOIN payments p
            ON (
              btb.payment_uuid IS NOT NULL AND p.record_uuid = btb.payment_uuid
            ) OR (
              btb.payment_uuid IS NULL AND btb.payment_id IS NOT NULL AND p.payment_id = btb.payment_id
            )
        ) combined
        WHERE payment_id IS NOT NULL AND payment_id <> ''
        ${bankDateFilter}
        GROUP BY payment_id
      ) bank_agg ON p.payment_id = bank_agg.payment_id
      WHERE p.is_active = true
      ${insiderWhereClause}
      ${safeProjectUuid ? `AND p.project_uuid = '${safeProjectUuid}'::uuid` : ''} ${counteragentFilter}
      ORDER BY p.payment_id DESC
    `;

    let reportData: any[] = [];
    try {
      reportData = await withRetry(() => prisma.$queryRawUnsafe(query)) as any[];
    } catch (primaryQueryError) {
      console.error('[payments-report] Primary report query failed, using ledger-only fallback:', primaryQueryError);

      const fallbackQuery = `
        SELECT
          p.id as payment_row_id,
          p.payment_id,
          p.record_uuid as payment_uuid,
          to_jsonb(p)->>'label' as label,
          p.project_uuid,
          p.counteragent_uuid,
          ca.id as counteragent_row_id,
          p.financial_code_uuid,
          p.job_uuid,
          p.income_tax,
          p.currency_uuid,
          p.is_active,
          to_jsonb(p)->>'is_recurring' as is_recurring,
          p.is_project_derived,
          p.is_bundle_payment,
          p.payment_bundle_uuid,
          proj.project_index,
          proj.project_name,
          proj.address as project_address,
          COALESCE(proj.insider_uuid, p.insider_uuid)::text as insider_uuid,
          COALESCE(ins.insider_name, ins.name) as insider_name,
          ca.counteragent as counteragent_formatted,
          ca.name as counteragent_name,
          ca.identification_number as counteragent_id,
          ca.iban as counteragent_iban,
          ca.phone as counteragent_phone,
          et.name_ka as counteragent_entity_name,
          et.is_natural_person as counteragent_is_natural_person,
          fc.validation as financial_code_validation,
          fc.code as financial_code,
          fc.description as financial_code_description,
          fc.is_income as financial_code_is_income,
          fc.parent_uuid as financial_code_parent_uuid,
          pfc.validation as parent_financial_code_validation,
          pfc.code as parent_financial_code,
          j.job_name,
          j.weight as job_weight,
          j.floors,
          curr.code as currency_code,
          0::bigint as job_count,
          0::bigint as unbound_count,
          COALESCE(ledger_agg.total_accrual, 0) as total_accrual,
          COALESCE(ledger_agg.total_order, 0) as total_order,
          COALESCE(ledger_agg.ledger_users, '') as ledger_users,
          COALESCE(ledger_agg.confirmed, false) as confirmed,
          ledger_agg.latest_ledger_created_at,
          0::numeric as total_payment,
          0::numeric as total_adjustment,
          ledger_agg.latest_ledger_date as latest_date
        FROM payments p
        LEFT JOIN projects proj ON p.project_uuid = proj.project_uuid
        LEFT JOIN counteragents ins ON ins.counteragent_uuid = COALESCE(proj.insider_uuid, p.insider_uuid)
        LEFT JOIN counteragents ca ON p.counteragent_uuid = ca.counteragent_uuid
        LEFT JOIN financial_codes fc ON p.financial_code_uuid = fc.uuid
        LEFT JOIN financial_codes pfc ON fc.parent_uuid = pfc.uuid
        LEFT JOIN jobs j ON p.job_uuid = j.job_uuid
        LEFT JOIN currencies curr ON p.currency_uuid = curr.uuid
        LEFT JOIN entity_types et ON ca.entity_type_uuid = et.entity_type_uuid
        LEFT JOIN (
          SELECT
            payment_id,
            SUM(accrual) as total_accrual,
            SUM("order") as total_order,
            STRING_AGG(
              DISTINCT COALESCE(NULLIF(u.email, ''), pl.user_email),
              ', '
              ORDER BY COALESCE(NULLIF(u.email, ''), pl.user_email)
            ) as ledger_users,
            BOOL_AND(COALESCE(confirmed, false)) as confirmed,
            MAX(effective_date) as latest_ledger_date,
            MAX(created_at) as latest_ledger_created_at
          FROM payments_ledger pl
          LEFT JOIN "User" u ON u.email = pl.user_email
          ${ledgerDateFilter ? `${ledgerDateFilter} AND` : 'WHERE'} (pl.is_deleted = false OR pl.is_deleted IS NULL)
          GROUP BY payment_id
        ) ledger_agg ON p.payment_id = ledger_agg.payment_id
        WHERE p.is_active = true
        ${safeProjectUuid ? `AND p.project_uuid = '${safeProjectUuid}'::uuid` : ''} ${counteragentFilter}
        ORDER BY p.payment_id DESC
      `;

      reportData = await withRetry(() => prisma.$queryRawUnsafe(fallbackQuery)) as any[];
    }

    const formattedData = (reportData as any[]).map(row => ({
      paymentId: row.payment_id,
      paymentUuid: row.payment_uuid,
      paymentRowId: row.payment_row_id ? Number(row.payment_row_id) : null,
      label: row.label ?? null,
      counteragentUuid: row.counteragent_uuid,
      counteragentRowId: row.counteragent_row_id ? Number(row.counteragent_row_id) : null,
      projectUuid: row.project_uuid,
      financialCodeUuid: row.financial_code_uuid,
      jobUuid: row.job_uuid,
      currencyUuid: row.currency_uuid,
      currencyCode: row.currency_code,
      isActive: row.is_active,
      isProjectDerived: row.is_project_derived ?? false,
      isBundlePayment: row.is_bundle_payment ?? false,
      paymentBundleUuid: row.payment_bundle_uuid ?? null,
      counteragent: row.counteragent_formatted || row.counteragent_name,
      counteragentName: row.counteragent_name ?? null,
      counteragentId: row.counteragent_id,
      counteragentIban: row.counteragent_iban,
      counteragentPhone: row.counteragent_phone ?? null,
      counteragentEntityName: row.counteragent_entity_name ?? null,
      counteragentIsNaturalPerson: row.counteragent_is_natural_person ?? false,
      project: row.project_index,
      projectName: row.project_name,
      projectAddress: row.project_address ?? null,
      insiderUuid: row.insider_uuid ?? null,
      insiderName: row.insider_name ?? null,
      job: row.job_name,
      jobCount: row.job_count ? Number(row.job_count) : 0,
      jobWeight: row.job_weight !== null && row.job_weight !== undefined ? Number(row.job_weight) : null,
      floors: row.floors ? Number(row.floors) : 0,
      financialCode: row.financial_code_validation || row.financial_code,
      financialCodeDescription: row.financial_code_description,
      financialCodeIsIncome: row.financial_code_is_income ?? false,
      parentFinancialCodeUuid: row.financial_code_parent_uuid ?? null,
      parentFinancialCode: row.parent_financial_code_validation || row.parent_financial_code || null,
      incomeTax: row.income_tax || false,
      isRecurring: row.is_recurring === true || row.is_recurring === 'true',
      currency: row.currency_code,
      accrual: row.total_accrual ? parseFloat(row.total_accrual) : 0,
      order: row.total_order ? parseFloat(row.total_order) : 0,
      payment: row.total_payment ? parseFloat(row.total_payment) : 0,
      users: row.ledger_users || '',
      confirmed: Boolean(row.confirmed),
      unboundCount: row.unbound_count ? Number(row.unbound_count) : 0,
      hasUnboundCounteragentTransactions: Boolean(row.unbound_count && Number(row.unbound_count) > 0),
      latestDate: row.latest_date || null,
      latestLedgerCreatedAt: row.latest_ledger_created_at || null,
      // Calculated fields
      accrualPerFloor: row.floors && row.total_accrual 
        ? parseFloat((parseFloat(row.total_accrual) / Number(row.floors)).toFixed(2))
        : 0,
      paidPercent: row.total_accrual && parseFloat(row.total_accrual) !== 0
        ? parseFloat(((Math.abs(parseFloat(row.total_payment || 0)) / parseFloat(row.total_accrual)) * 100).toFixed(2))
        : 0,
      due: parseFloat((parseFloat(row.total_order || 0) - Math.abs(parseFloat(row.total_payment || 0))).toFixed(2)),
      balance: parseFloat((parseFloat(row.total_accrual || 0) - Math.abs(parseFloat(row.total_payment || 0))).toFixed(2)),
    }));

    return NextResponse.json(formattedData, { headers: NO_STORE_HEADERS });
  } catch (error: any) {
    console.error('Error fetching payments report:', error);
    return NextResponse.json(
      { error: error.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
