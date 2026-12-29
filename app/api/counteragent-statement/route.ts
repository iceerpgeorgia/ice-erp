import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma, withRetry } from '@/lib/prisma';
import { resolveInsiderSelection } from '@/lib/insider-selection';
import { getSourceTables } from '@/lib/source-tables';
import { accountLabelSql, CASH_OFFSET, CASH_TABLE, transactionSource } from '@/lib/cash/constants';

export const revalidate = 0;

const computeAccountAmountFromNominal = (
  nominalAmount: number,
  exchangeRate: number,
  accountCode: string,
  nominalCode: string
): number => {
  if (!exchangeRate || !Number.isFinite(exchangeRate) || exchangeRate === 0) {
    return nominalAmount;
  }

  if (accountCode === nominalCode) {
    return nominalAmount;
  }

  if (accountCode === 'GEL' && nominalCode !== 'GEL') {
    return nominalAmount * exchangeRate;
  }

  if (nominalCode === 'GEL' && accountCode !== 'GEL') {
    return nominalAmount / exchangeRate;
  }

  return nominalAmount * exchangeRate;
};

const BATCH_OFFSET = 2000000000000;

export async function GET(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { selectedUuids: insiderUuids } = await resolveInsiderSelection(request);

    // Load only the raw tables that belong to the selected insiders.
    // This is the primary insider isolation: transactions from other insiders'
    // bank accounts are simply never included in the query.
    const sourceTableNames = await getSourceTables(insiderUuids.length > 0 ? insiderUuids : undefined);

    // Build offsets map from bank_accounts so synthetic IDs remain stable.
    const bankAccountRows = await withRetry(() => prisma.$queryRawUnsafe<{ raw_table_name: string; id: number }[]>(
      `SELECT raw_table_name, id FROM bank_accounts WHERE raw_table_name IS NOT NULL AND raw_table_name <> '' ORDER BY id`
    ));
    const offsetMap = new Map<string, number>();
    bankAccountRows.forEach((row) => {
      // Use a large-enough spacing so IDs don't collide across tables
      offsetMap.set(row.raw_table_name, Number(row.id) * 10000000000);
    });

    offsetMap.set(CASH_TABLE, CASH_OFFSET);
    const SOURCE_TABLES = sourceTableNames.map((name) => ({
      name,
      offset: offsetMap.get(name) ?? 0,
    }));

    const { searchParams } = new URL(request.url);
    const counteragentUuid = searchParams.get('counteragentUuid');

    if (!counteragentUuid) {
      return NextResponse.json({ error: 'Counteragent UUID is required' }, { status: 400 });
    }

    const counteragentRows = await withRetry(() => prisma.$queryRawUnsafe<
      Array<{ counteragent_uuid: string; counteragent_name: string | null; counteragent_id: string | null }>
    >(
      `SELECT counteragent_uuid, counteragent as counteragent_name, identification_number as counteragent_id
       FROM counteragents
       WHERE counteragent_uuid = $1::uuid
       LIMIT 1`,
      counteragentUuid
    ));

    const counteragent = counteragentRows[0] ?? null;

    const paymentRows = await withRetry(() => prisma.$queryRawUnsafe<Array<{
      payment_id: string;
      project_index: string | null;
      project_name: string | null;
      financial_code_validation: string | null;
      financial_code: string | null;
      job_name: string | null;
      income_tax: boolean | null;
      currency_code: string | null;
    }>>(
      `SELECT
         p.payment_id,
         proj.project_index,
         proj.project_name,
         fc.validation as financial_code_validation,
         fc.code as financial_code,
         j.job_name,
         p.income_tax,
         curr.code as currency_code
       FROM payments p
       LEFT JOIN projects proj ON p.project_uuid = proj.project_uuid
       LEFT JOIN financial_codes fc ON p.financial_code_uuid = fc.uuid
       LEFT JOIN jobs j ON p.job_uuid = j.job_uuid
       LEFT JOIN currencies curr ON p.currency_uuid = curr.uuid
       WHERE p.counteragent_uuid = $1::uuid AND p.is_active = true`,
      counteragentUuid
    ));

    const salaryRows = await withRetry(() => prisma.$queryRawUnsafe<Array<{
      payment_id: string;
      financial_code_validation: string | null;
      financial_code: string | null;
      currency_code: string | null;
    }>>(
      `SELECT
         sa.payment_id,
         fc.validation as financial_code_validation,
         fc.code as financial_code,
         curr.code as currency_code
       FROM salary_accruals sa
       LEFT JOIN financial_codes fc ON sa.financial_code_uuid = fc.uuid
       LEFT JOIN currencies curr ON sa.nominal_currency_uuid = curr.uuid
       WHERE sa.counteragent_uuid = $1::uuid`,
      counteragentUuid
    ));

    const normalizePaymentKey = (value: string) => {
      const trimmed = value.trim();
      const base = trimmed.includes(':') ? trimmed.split(':')[0] : trimmed;
      return base.toLowerCase();
    };

    type PaymentInfo = {
      project: string | null;
      financialCode: string | null;
      job: string | null;
      incomeTax: boolean | null;
      currency: string | null;
    };

    const paymentInfoMap = new Map<string, PaymentInfo>();
    const paymentIdSet = new Set<string>();

    const upsertPaymentInfo = (
      key: string,
      next: Partial<PaymentInfo>
    ) => {
      const prev = paymentInfoMap.get(key) || {
        project: null,
        financialCode: null,
        job: null,
        incomeTax: null,
        currency: null,
      };

      paymentInfoMap.set(key, {
        project: next.project ?? prev.project,
        financialCode: next.financialCode ?? prev.financialCode,
        job: next.job ?? prev.job,
        incomeTax: next.incomeTax ?? prev.incomeTax,
        currency: next.currency ?? prev.currency,
      });
    };

    for (const row of salaryRows) {
      if (!row.payment_id) continue;
      const key = normalizePaymentKey(row.payment_id);
      paymentIdSet.add(row.payment_id);
      upsertPaymentInfo(key, {
        financialCode: row.financial_code_validation || row.financial_code || null,
        currency: row.currency_code || null,
      });
    }

    for (const row of paymentRows) {
      if (!row.payment_id) continue;
      const key = normalizePaymentKey(row.payment_id);
      paymentIdSet.add(row.payment_id);
      upsertPaymentInfo(key, {
        project: row.project_index || row.project_name || null,
        financialCode: row.financial_code_validation || row.financial_code || null,
        job: row.job_name || null,
        incomeTax: row.income_tax ?? null,
        currency: row.currency_code || null,
      });
    }

    const paymentIds = Array.from(paymentIdSet.values());

      const rawBankUnionQuery = SOURCE_TABLES.length
        ? SOURCE_TABLES.map((table) => (
            `SELECT
               id,
               uuid,
               raw_record_uuid,
               payment_id,
               dockey,
               entriesid,
               account_currency_amount,
               nominal_amount,
               exchange_rate,
               transaction_date,
               counteragent_account_number,
               description,
               created_at,
               (SELECT ba.uuid FROM bank_accounts ba WHERE ba.raw_table_name = '${table.name}' LIMIT 1)::uuid as bank_account_uuid,
               account_currency_uuid,
               nominal_currency_uuid,
               counteragent_uuid,
               '${table.name}' as source_table,
               ${table.offset}::bigint as source_offset
             FROM ${transactionSource(table.name, insiderUuids)}`
          )).join(' UNION ALL ')
        : `SELECT
             NULL::bigint as id,
             NULL::uuid as uuid,
             NULL::uuid as raw_record_uuid,
             NULL::text as payment_id,
             NULL::text as dockey,
             NULL::text as entriesid,
             NULL::numeric as account_currency_amount,
             NULL::numeric as nominal_amount,
             NULL::numeric as exchange_rate,
             NULL::date as transaction_date,
             NULL::text as counteragent_account_number,
             NULL::text as description,
             NULL::timestamptz as created_at,
             NULL::uuid as bank_account_uuid,
             NULL::uuid as account_currency_uuid,
             NULL::uuid as nominal_currency_uuid,
             NULL::uuid as counteragent_uuid,
             NULL::text as source_table,
             NULL::bigint as source_offset
           WHERE false`;

    const ledgerEntries = paymentIds.length
        ? await withRetry(() => prisma.$queryRawUnsafe<any[]>(
          `SELECT
             id,
             payment_id,
             effective_date,
             accrual,
             "order",
             confirmed,
             comment,
             user_email,
             created_at
           FROM payments_ledger
           WHERE payment_id = ANY($1::text[])
             AND (is_deleted = false OR is_deleted IS NULL)
           ORDER BY effective_date DESC`,
          paymentIds
        ))
      : [];

    const bankTransactions = await withRetry(() => prisma.$queryRawUnsafe<any[]>(
      `SELECT
        result.synthetic_id,
        result.source_id,
        result.source_table,
        result.id,
         result.uuid,
         result.payment_id,
         result.dockey,
         result.entriesid,
         result.batch_partition_id,
         result.batch_payment_id_raw,
         result.raw_payment_id,
         result.account_currency_amount,
         result.nominal_amount,
         result.exchange_rate,
         result.transaction_date,
         result.counteragent_account_number,
         result.description,
         result.created_at,
         result.bank_account_number,
         result.account_currency_code,
         result.nominal_currency_code
       FROM (
         SELECT
           (cba.id + cba.source_offset)::bigint as synthetic_id,
           cba.id as source_id,
           cba.source_table,
           cba.id,
           cba.uuid,
           CASE WHEN cba.payment_id ILIKE 'BTC_%' THEN NULL ELSE cba.payment_id END as payment_id,
           cba.dockey,
           cba.entriesid,
           NULL::bigint as batch_partition_id,
           NULL::text as batch_payment_id_raw,
           cba.payment_id::text as raw_payment_id,
           cba.account_currency_amount,
           cba.nominal_amount,
           cba.exchange_rate,
           cba.transaction_date,
           cba.counteragent_account_number,
           cba.description,
           cba.created_at,
           ${accountLabelSql('cba', 'ba.account_number', 'Cash: ')} as bank_account_number,
           curr.code as account_currency_code,
           nominal_curr.code as nominal_currency_code
         FROM (
           ${rawBankUnionQuery}
         ) cba
         LEFT JOIN bank_accounts ba ON cba.bank_account_uuid = ba.uuid
         LEFT JOIN currencies curr ON cba.account_currency_uuid = curr.uuid
         LEFT JOIN currencies nominal_curr ON cba.nominal_currency_uuid = nominal_curr.uuid
         WHERE NOT EXISTS (
           SELECT 1 FROM bank_transaction_batches btb
           WHERE btb.raw_record_uuid::text = cba.raw_record_uuid::text
         )
           AND cba.counteragent_uuid = $1::uuid

         UNION ALL

         SELECT
           (btb.id + ${BATCH_OFFSET} + cba.source_offset)::bigint as synthetic_id,
           cba.id as source_id,
           cba.source_table,
           cba.id,
           cba.uuid,
           COALESCE(
             CASE WHEN btb.payment_id ILIKE 'BTC_%' THEN NULL ELSE btb.payment_id END,
             p.payment_id
           ) as payment_id,
           cba.dockey,
           cba.entriesid,
           btb.id as batch_partition_id,
           btb.payment_id as batch_payment_id_raw,
           cba.payment_id::text as raw_payment_id,
           (btb.partition_amount * CASE WHEN cba.account_currency_amount < 0 THEN -1 ELSE 1 END) as account_currency_amount,
           (COALESCE(NULLIF(btb.nominal_amount, 0), btb.partition_amount) * CASE WHEN cba.account_currency_amount < 0 THEN -1 ELSE 1 END) as nominal_amount,
           cba.exchange_rate,
           cba.transaction_date,
           cba.counteragent_account_number,
           cba.description,
           cba.created_at,
           ${accountLabelSql('cba', 'ba.account_number', 'Cash: ')} as bank_account_number,
           curr.code as account_currency_code,
           nominal_curr.code as nominal_currency_code
         FROM (
           ${rawBankUnionQuery}
         ) cba
         JOIN bank_transaction_batches btb
           ON btb.raw_record_uuid::text = cba.raw_record_uuid::text
         LEFT JOIN payments p
           ON (
             btb.payment_uuid IS NOT NULL AND p.record_uuid = btb.payment_uuid
           ) OR (
             btb.payment_uuid IS NULL AND btb.payment_id IS NOT NULL AND p.payment_id = btb.payment_id
           )
         LEFT JOIN bank_accounts ba ON cba.bank_account_uuid = ba.uuid
         LEFT JOIN currencies curr ON cba.account_currency_uuid = curr.uuid
         LEFT JOIN currencies nominal_curr ON COALESCE(btb.nominal_currency_uuid, cba.nominal_currency_uuid) = nominal_curr.uuid
         WHERE btb.counteragent_uuid = $1::uuid
       ) result
       ORDER BY result.transaction_date DESC`,
      counteragentUuid
    ));

    console.log(`[counteragent-statement] uuid=${counteragentUuid} paymentIds=${paymentIds.length} ledger=${ledgerEntries.length} bank=${bankTransactions.length}`);

    // Get payment adjustments for all payment IDs
    const adjustments = paymentIds.length
      ? await withRetry(() => prisma.$queryRawUnsafe<any[]>(
          `SELECT id, payment_id, effective_date, amount, face_currency_code, face_amount, manual_rate, nominal_amount, comment, user_email, created_at
           FROM payment_adjustments
           WHERE payment_id = ANY($1::text[])
             AND (is_deleted = false OR is_deleted IS NULL)
           ORDER BY effective_date DESC`,
          paymentIds
        ))
      : [];

    return NextResponse.json({
      counteragent,
      paymentIds,
      ledgerEntries: ledgerEntries.map((entry) => {
        const info = entry.payment_id ? paymentInfoMap.get(normalizePaymentKey(entry.payment_id)) : null;
        return {
        id: Number(entry.id),
        paymentId: entry.payment_id,
        effectiveDate: entry.effective_date,
        accrual: entry.accrual ? parseFloat(entry.accrual) : 0,
        order: entry.order ? parseFloat(entry.order) : 0,
        confirmed: Boolean(entry.confirmed),
        comment: entry.comment,
        userEmail: entry.user_email,
        createdAt: entry.created_at,
          project: info?.project || null,
          financialCode: info?.financialCode || null,
          job: info?.job || null,
          incomeTax: info?.incomeTax ?? null,
          currency: info?.currency || null,
        };
      }),
      bankTransactions: bankTransactions.map((tx) => {
        const info = tx.payment_id ? paymentInfoMap.get(normalizePaymentKey(tx.payment_id)) : null;
        const accountCurrencyAmount = tx.account_currency_amount ? parseFloat(tx.account_currency_amount) : 0;
        const nominalAmount = tx.nominal_amount ? parseFloat(tx.nominal_amount) : 0;
        const exchangeRate = tx.exchange_rate ? parseFloat(tx.exchange_rate) : 0;
        const accountCurrencyCode = tx.account_currency_code || null;
        const nominalCurrencyCode = tx.nominal_currency_code || null;

        let displayAccountAmount = accountCurrencyAmount;
        if (
          accountCurrencyCode &&
          nominalCurrencyCode &&
          accountCurrencyCode !== nominalCurrencyCode &&
          exchangeRate &&
          nominalAmount !== 0 &&
          accountCurrencyAmount === nominalAmount
        ) {
          displayAccountAmount = computeAccountAmountFromNominal(
            nominalAmount,
            exchangeRate,
            accountCurrencyCode,
            nominalCurrencyCode
          );
        }

        return {
        id: Number(tx.synthetic_id ?? tx.id),
        sourceId: Number(tx.source_id ?? tx.id),
        sourceTable: tx.source_table ?? null,
        batchPartitionId: tx.batch_partition_id == null ? null : Number(tx.batch_partition_id),
        uuid: tx.uuid,
        paymentId: tx.payment_id,
        id1: tx.dockey || null,
        id2: tx.entriesid || null,
        batchId: tx.raw_payment_id && /^BTC_/i.test(tx.raw_payment_id)
          ? tx.raw_payment_id
          : (tx.batch_payment_id_raw && /^BTC_/i.test(tx.batch_payment_id_raw)
            ? tx.batch_payment_id_raw
            : (tx.payment_id && /^BTC_/i.test(tx.payment_id) ? tx.payment_id : null)),
        accountCurrencyAmount: displayAccountAmount,
        nominalAmount,
        date: tx.transaction_date,
        counteragentAccountNumber: tx.counteragent_account_number,
        description: tx.description,
        createdAt: tx.created_at,
        accountLabel: [tx.bank_account_number, tx.account_currency_code].filter(Boolean).join(tx.source_table === CASH_TABLE ? ' ' : '') || '-',
          project: info?.project || null,
          financialCode: info?.financialCode || null,
          job: info?.job || null,
          incomeTax: info?.incomeTax ?? null,
          currency: tx.payment_id
            ? (nominalCurrencyCode || accountCurrencyCode || null)
            : (accountCurrencyCode || null),
        };
      }),
      adjustments: adjustments.map((adj) => {
        const info = adj.payment_id ? paymentInfoMap.get(normalizePaymentKey(adj.payment_id)) : null;
        return {
          id: Number(adj.id),
          paymentId: adj.payment_id,
          effectiveDate: adj.effective_date,
          amount: adj.amount ? parseFloat(adj.amount) : 0,
          faceCurrencyCode: adj.face_currency_code || null,
          faceAmount: adj.face_amount ? parseFloat(adj.face_amount) : null,
          manualRate: adj.manual_rate ? parseFloat(adj.manual_rate) : null,
          nominalAmount: adj.nominal_amount ? parseFloat(adj.nominal_amount) : (adj.amount ? parseFloat(adj.amount) : 0),
          comment: adj.comment,
          userEmail: adj.user_email,
          createdAt: adj.created_at,
          project: info?.project || null,
          financialCode: info?.financialCode || null,
          job: info?.job || null,
          incomeTax: info?.incomeTax ?? null,
          currency: info?.currency || null,
        };
      }),
    });
  } catch (error: any) {
    console.error('Error fetching counteragent statement:', error);
    return NextResponse.json(
      { error: error.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
