import { NextRequest, NextResponse } from 'next/server';
import { prisma, withRetry } from '@/lib/prisma';
import { logAudit } from '@/lib/audit';
import { getInsiderOptions, resolveInsiderSelection, sqlUuidInList } from '@/lib/insider-selection';
import { requireAuth, isAuthError } from '@/lib/auth-guard';
import { reparseByPaymentId } from '@/lib/bank-import/reparse';
import { syncBundlePaymentActivity } from '@/lib/projects/bundle-activity';
import { countTransactionsByPaymentIds, unbindTransactionsFromPaymentIds } from '@/lib/bank-transactions/unbind-payment-ids';

const SOURCE_TABLES = [
  "GE78BG0000000893486000_BOG_GEL",
  "GE65TB7856036050100002_TBC_GEL",
  "cash_transactions",
];

const UNION_SQL = SOURCE_TABLES.map((table) => (
  `SELECT
     raw_record_uuid::text as raw_record_uuid,
     payment_id::text as payment_id,
     nominal_amount::numeric as nominal_amount,
     account_currency_amount::numeric as account_currency_amount
   FROM "${table}"`
)).join(' UNION ALL ');


// Disable caching for this route
export const dynamic = 'force-dynamic';
export const revalidate = 0;

// GET all projects or filter by query params
// Updated: 2025-12-19 22:00 - Fixed project_employees join using project_uuid
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const projectUuid = searchParams.get('uuid');
    const selection = await resolveInsiderSelection(req);
    const insiderUuidListSql = sqlUuidInList(selection.selectedUuids);

    if (projectUuid) {
      const project = await withRetry(() => prisma.$queryRawUnsafe(
        `SELECT 
          p.*,
          ca.name,
          ca.entity_type,
          ca.director,
          ca.address_line_1,
          ca.address_line_2,
          ca.identification_number,
          insider_ca.name as insider_name_field,
          insider_ca.entity_type as insider_entity_type,
          insider_ca.director as insider_director,
          insider_ca.address_line_1 as insider_address_line_1,
          insider_ca.address_line_2 as insider_address_line_2,
          insider_ca.identification_number as insider_identification_number,
          cur.code as currency,
          COALESCE(insider_ca.insider, false) as is_insider,
          COALESCE(insider_ca.insider_name, insider_ca.counteragent, insider_ca.name, p.insider_uuid::text) as insider_name,
          p.insider_uuid as effective_insider_uuid,
          COALESCE(pp.total_payment, 0) as total_payments,
          (p.value - COALESCE(pp.total_payment, 0)) as balance
        FROM projects p
        LEFT JOIN counteragents ca ON p.counteragent_uuid = ca.counteragent_uuid
        LEFT JOIN counteragents insider_ca ON p.insider_uuid = insider_ca.counteragent_uuid
        LEFT JOIN currencies cur ON p.currency_uuid = cur.uuid
        LEFT JOIN (
          SELECT
            p.project_uuid,
            p.counteragent_uuid,
            SUM(ABS(COALESCE(bank_agg.total_payment, 0))) as total_payment
          FROM payments p
          LEFT JOIN (
            SELECT
              payment_id,
              SUM(nominal_amount) as total_payment
            FROM (
              SELECT
                cba.payment_id,
                cba.nominal_amount,
                cba.raw_record_uuid,
                cba.account_currency_amount
              FROM (
                ${UNION_SQL}
              ) cba
              WHERE NOT EXISTS (
                SELECT 1 FROM bank_transaction_batches btb
                WHERE btb.raw_record_uuid::text = cba.raw_record_uuid::text
              )

              UNION ALL

              SELECT
                btb.payment_id,
                (COALESCE(NULLIF(btb.nominal_amount, 0), btb.partition_amount) * CASE WHEN cba.account_currency_amount < 0 THEN -1 ELSE 1 END) as nominal_amount,
                cba.raw_record_uuid,
                cba.account_currency_amount
              FROM (
                ${UNION_SQL}
              ) cba
              JOIN bank_transaction_batches btb
                ON btb.raw_record_uuid::text = cba.raw_record_uuid::text

              UNION ALL

              SELECT
                pa.payment_id,
                COALESCE(pa.nominal_amount, pa.amount) as nominal_amount,
                NULL::text as raw_record_uuid,
                NULL::numeric as account_currency_amount
              FROM payment_adjustments pa
              WHERE (pa.is_deleted = false OR pa.is_deleted IS NULL)
            ) combined
            WHERE payment_id IS NOT NULL
            GROUP BY payment_id
          ) bank_agg ON p.payment_id = bank_agg.payment_id
          WHERE p.is_active = true
          GROUP BY p.project_uuid, p.counteragent_uuid
        ) pp ON p.project_uuid = pp.project_uuid AND p.counteragent_uuid = pp.counteragent_uuid
        WHERE p.project_uuid = $1::uuid
          AND p.insider_uuid IN (${insiderUuidListSql})
        `,
        projectUuid
      ));
      const serialized = (project as any[]).map((p: any) => ({
        ...p,
        id: Number(p.id),
        insider_uuid: p.insider_uuid ?? p.effective_insider_uuid ?? null,
        is_insider: p.is_insider ?? false,
        insider_name: p.insider_name ?? null,
      }));
      return NextResponse.json(serialized, {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          'Pragma': 'no-cache',
          'Expires': '0',
        },
      });
    }

    // Names only, for dropdowns: without the balances, which read every bank transaction
    if (searchParams.get('dropdown') === 'true') {
      const options = await withRetry(() => prisma.$queryRawUnsafe(`
        SELECT p.project_uuid, p.project_index, p.project_name
        FROM projects p
        WHERE p.insider_uuid IN (${insiderUuidListSql})
        ORDER BY p.created_at DESC
      `));
      return NextResponse.json(options, { headers: { 'Cache-Control': 'no-store' } });
    }

    // Query uses project_uuid (not project_id) to join with project_employees table
    const projects = await withRetry(() => prisma.$queryRawUnsafe(`
      SELECT 
        p.*,
        ca.name,
        ca.entity_type,
        ca.director,
        ca.address_line_1,
        ca.address_line_2,
        ca.identification_number,
        insider_ca.name as insider_name_field,
        insider_ca.entity_type as insider_entity_type,
        insider_ca.director as insider_director,
        insider_ca.address_line_1 as insider_address_line_1,
        insider_ca.address_line_2 as insider_address_line_2,
        insider_ca.identification_number as insider_identification_number,
        cur.code as currency,
        MAX(COALESCE(insider_ca.insider, false)::int)::boolean as is_insider,
        MAX(COALESCE(insider_ca.insider_name, insider_ca.counteragent, insider_ca.name, p.insider_uuid::text)) as insider_name,
        MAX(p.insider_uuid::text) as effective_insider_uuid,
        ARRAY_AGG(
          JSON_BUILD_OBJECT(
            'employeeUuid', pe.employee_uuid,
            'employeeName', c.name
          )
        ) FILTER (WHERE pe.employee_uuid IS NOT NULL) as employees
        ,COALESCE(MAX(pp.total_payment), 0) as total_payments
        ,(p.value - COALESCE(MAX(pp.total_payment), 0)) as balance
      FROM projects p
      LEFT JOIN counteragents ca ON p.counteragent_uuid = ca.counteragent_uuid
      LEFT JOIN counteragents insider_ca ON p.insider_uuid = insider_ca.counteragent_uuid
      LEFT JOIN currencies cur ON p.currency_uuid = cur.uuid
      LEFT JOIN project_employees pe ON p.project_uuid = pe.project_uuid
      LEFT JOIN counteragents c ON pe.employee_uuid = c.counteragent_uuid
      LEFT JOIN (
        SELECT
          p.project_uuid,
          p.counteragent_uuid,
          SUM(ABS(COALESCE(bank_agg.total_payment, 0))) as total_payment
        FROM payments p
        LEFT JOIN (
          SELECT
            payment_id,
            SUM(nominal_amount) as total_payment
          FROM (
            SELECT
              cba.payment_id,
              cba.nominal_amount,
              cba.raw_record_uuid,
              cba.account_currency_amount
            FROM (
              ${UNION_SQL}
            ) cba
            WHERE NOT EXISTS (
              SELECT 1 FROM bank_transaction_batches btb
              WHERE btb.raw_record_uuid::text = cba.raw_record_uuid::text
            )

            UNION ALL

            SELECT
              btb.payment_id,
              (COALESCE(NULLIF(btb.nominal_amount, 0), btb.partition_amount) * CASE WHEN cba.account_currency_amount < 0 THEN -1 ELSE 1 END) as nominal_amount,
              cba.raw_record_uuid,
              cba.account_currency_amount
            FROM (
              ${UNION_SQL}
            ) cba
            JOIN bank_transaction_batches btb
              ON btb.raw_record_uuid::text = cba.raw_record_uuid::text

            UNION ALL

            SELECT
              pa.payment_id,
              COALESCE(pa.nominal_amount, pa.amount) as nominal_amount,
              NULL::text as raw_record_uuid,
              NULL::numeric as account_currency_amount
            FROM payment_adjustments pa
            WHERE (pa.is_deleted = false OR pa.is_deleted IS NULL)
          ) combined
          WHERE payment_id IS NOT NULL
          GROUP BY payment_id
        ) bank_agg ON p.payment_id = bank_agg.payment_id
        WHERE p.is_active = true
        GROUP BY p.project_uuid, p.counteragent_uuid
      ) pp ON p.project_uuid = pp.project_uuid AND p.counteragent_uuid = pp.counteragent_uuid
      WHERE p.insider_uuid IN (${insiderUuidListSql})
      GROUP BY p.id, p.created_at, p.updated_at, p.ts, p.project_uuid, p.counteragent_uuid, p.project_name, p.financial_code_uuid, p.date, p.value, p.currency_uuid, p.state_uuid, p.oris_1630, p.contract_no, p.project_index, p.financial_code, p.currency, p.state, p.counteragent, p.department, p.service_state, p.insider_uuid, p.address, ca.name, ca.entity_type, ca.director, ca.address_line_1, ca.address_line_2, ca.identification_number, insider_ca.name, insider_ca.entity_type, insider_ca.director, insider_ca.address_line_1, insider_ca.address_line_2, insider_ca.identification_number, insider_ca.insider, insider_ca.insider_name, insider_ca.counteragent, cur.code, pp.total_payment
      ORDER BY p.created_at DESC
    `));

    // Convert BigInt to Number for JSON serialization
    const serialized = (projects as any[]).map((project: any) => ({
      ...project,
      id: Number(project.id),
      insider_uuid: project.insider_uuid ?? project.effective_insider_uuid ?? null,
      is_insider: project.is_insider ?? false,
      insider_name: project.insider_name ?? null,
    }));

    return NextResponse.json(serialized, {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0',
      },
    });
  } catch (error: any) {
    console.error('GET /projects error:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to fetch projects' },
      { status: 500 }
    );
  }
}

// POST create new project
export async function POST(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  try {
    const body = await req.json();
    const {
      projectName,
      date,
      value,
      oris1630,
      address,
      department,
      serviceState,
      counteragentUuid,
      financialCodeUuid,
      currencyUuid,
      stateUuid,
      insiderUuid,
      employees, // Array of employee UUIDs
      bundleDistribution
    } = body;
    const selection = await resolveInsiderSelection(req);
    const insiderOptions = await getInsiderOptions();
    const insiderOptionSet = new Set(insiderOptions.map((option) => option.insiderUuid.toLowerCase()));

    const requestedInsiderUuid = insiderUuid ? String(insiderUuid).trim() : null;
    if (requestedInsiderUuid && !insiderOptionSet.has(requestedInsiderUuid.toLowerCase())) {
      return NextResponse.json(
        { error: 'Selected insider is invalid' },
        { status: 400 }
      );
    }

    const effectiveInsiderUuid = requestedInsiderUuid || selection.primaryInsider?.insiderUuid || null;

    if (!effectiveInsiderUuid) {
      return NextResponse.json(
        { error: 'Insider is required' },
        { status: 400 }
      );
    }

    // Validation
    if (!projectName || !/^[a-zA-Z0-9\s]+$/.test(projectName)) {
      return NextResponse.json(
        { error: 'Project name must contain only English letters and numbers' },
        { status: 400 }
      );
    }

    if (!date || isNaN(new Date(date).getTime())) {
      return NextResponse.json(
        { error: 'Valid date is required' },
        { status: 400 }
      );
    }

    if (!value || parseFloat(value) <= 0) {
      return NextResponse.json(
        { error: 'Value must be greater than 0' },
        { status: 400 }
      );
    }

    if (!counteragentUuid || !financialCodeUuid || !currencyUuid || !stateUuid) {
      return NextResponse.json(
        { error: 'All required UUIDs must be provided' },
        { status: 400 }
      );
    }

    // Insert project (triggers will handle lookups and computed fields)
    const result = await prisma.$queryRaw`
      INSERT INTO projects (
        project_name,
        date,
        value,
        oris_1630,
        address,
        department,
        service_state,
        counteragent_uuid,
        financial_code_uuid,
        currency_uuid,
        state_uuid,
        insider_uuid
      ) VALUES (
        ${projectName},
        ${new Date(date)}::date,
        ${parseFloat(value)}::decimal,
        ${oris1630 || null},
        ${address || null},
        ${department || null},
        ${serviceState || null},
        ${counteragentUuid}::uuid,
        ${financialCodeUuid}::uuid,
        ${currencyUuid}::uuid,
        ${stateUuid}::uuid,
        ${effectiveInsiderUuid}::uuid
      )
      RETURNING *
    `;

    const project: any = Array.isArray(result) ? result[0] : result;

    // Insert employees if provided
    if (employees && Array.isArray(employees) && employees.length > 0) {
      for (const employeeUuid of employees) {
        await prisma.$queryRaw`
          INSERT INTO project_employees (project_uuid, employee_uuid)
          VALUES (${project.project_uuid}::uuid, ${employeeUuid}::uuid)
        `;
      }
    }

    // Auto-create project-derived payment only if financial code has automated_payment_id=true
    try {
      const fcRows = await prisma.$queryRawUnsafe<Array<{ automated_payment_id: boolean; is_bundle: boolean }>>(
        `SELECT automated_payment_id, is_bundle FROM financial_codes WHERE uuid = $1::uuid LIMIT 1`,
        financialCodeUuid
      );
      const autoPaymentEnabled = fcRows.length > 0 && fcRows[0].automated_payment_id === true;
      const isBundleFC = fcRows.length > 0 && fcRows[0].is_bundle === true;

      // Only create parent payment if NOT a bundle FC
      // Bundle child payments will be created on-demand via bundleDistribution
      if (autoPaymentEnabled && !isBundleFC) {
        await prisma.$queryRaw`
          INSERT INTO payments (
            project_uuid,
            counteragent_uuid,
            financial_code_uuid,
            job_uuid,
            income_tax,
            currency_uuid,
            payment_id,
            record_uuid,
            insider_uuid,
            is_project_derived,
            updated_at
          ) VALUES (
            ${project.project_uuid}::uuid,
            ${counteragentUuid}::uuid,
            ${financialCodeUuid}::uuid,
            NULL,
            false,
          ${currencyUuid}::uuid,
          '',
          '',
          ${effectiveInsiderUuid}::uuid,
          true,
          NOW()
        )
      `;
      }

      // Bundle child payments are NOT auto-created
      // They are created on-demand when user enters distribution data
    } catch (paymentError: any) {
      // Log but don't fail project creation if payment already exists (composite unique conflict)
      console.warn('Auto-create project-derived payment skipped:', paymentError?.message);
    }

    // Handle bundle distribution - create or update payment IDs for bundle child payments (POST)
    if (bundleDistribution && Array.isArray(bundleDistribution) && bundleDistribution.length > 0) {
      for (const distRow of bundleDistribution) {
        if (!distRow.financialCodeUuid) continue;
        
        // Skip rows with no amount/percentage (not distributed)
        const distributedAmount = distRow.amount && parseFloat(distRow.amount) > 0 ? parseFloat(distRow.amount) : 0;
        const hasDistribution = distributedAmount > 0 || (distRow.percentage && parseFloat(distRow.percentage) > 0);
        if (!hasDistribution) continue;

        // Find existing payment for this child FC. We match ANY payment with the
        // same (project, FC) — not just is_bundle_payment=true rows — so that
        // payments created before the bundle flag was set are reused instead
        // of duplicated. Prefer is_bundle_payment=true when both exist.
        const bundlePayments = await prisma.$queryRawUnsafe<Array<{ id: bigint; payment_id: string; is_bundle_payment: boolean }>>(
          `SELECT id, payment_id, COALESCE(is_bundle_payment, false) AS is_bundle_payment
           FROM payments
           WHERE project_uuid = $1::uuid 
             AND financial_code_uuid = $2::uuid
           ORDER BY is_bundle_payment DESC NULLS LAST, updated_at DESC NULLS LAST
           LIMIT 1`,
          project.project_uuid,
          distRow.financialCodeUuid
        );

        let paymentIdToUse = '';
        let oldPaymentId = '';

        if (bundlePayments.length > 0) {
          // Payment exists - update it (and ensure it's flagged as a bundle payment)
          const newPaymentId = distRow.paymentId || '';
          oldPaymentId = bundlePayments[0].payment_id || '';
          paymentIdToUse = oldPaymentId;
          
          if (newPaymentId && oldPaymentId !== newPaymentId) {
            await prisma.$queryRawUnsafe(
              `UPDATE payments 
               SET payment_id = $1, 
                   record_uuid = $2,
                   is_bundle_payment = true,
                   updated_at = NOW() 
               WHERE id = $3`,
              newPaymentId,
              newPaymentId,
              bundlePayments[0].id
            );
            paymentIdToUse = newPaymentId;

            // Reparse bank transactions if payment_id was set
            await reparseByPaymentId(newPaymentId);
          } else if (!bundlePayments[0].is_bundle_payment) {
            // Existing payment found but not marked as bundle child — flag it now
            await prisma.$queryRawUnsafe(
              `UPDATE payments SET is_bundle_payment = true, updated_at = NOW() WHERE id = $1`,
              bundlePayments[0].id
            );
          }
        } else {
          // Payment doesn't exist - create it
          try {
            // Generate a UUID if no paymentId provided so the ledger can link to it
            const newPaymentId = distRow.paymentId || crypto.randomUUID();
            paymentIdToUse = newPaymentId;
            oldPaymentId = '';
            await prisma.$queryRawUnsafe(
              `INSERT INTO payments (
                project_uuid, counteragent_uuid, financial_code_uuid, job_uuid, income_tax,
                currency_uuid, payment_id, record_uuid, insider_uuid, is_project_derived, is_bundle_payment, updated_at
              ) VALUES ($1::uuid, $2::uuid, $3::uuid, NULL, false, $4::uuid, $5, $6, $7::uuid, false, true, NOW())`,
              project.project_uuid, counteragentUuid, distRow.financialCodeUuid, currencyUuid, 
              newPaymentId, newPaymentId, effectiveInsiderUuid
            );

            // Reparse if payment_id was set
            if (newPaymentId) {
              await reparseByPaymentId(newPaymentId);
            }
          } catch (createErr: any) {
            console.warn('Bundle child payment creation skipped:', createErr?.message);
          }
        }

        // Upsert payments_ledger: find existing auto-managed entry, update in place; insert if none
        if (distributedAmount > 0 && paymentIdToUse) {
          try {
            // Parse date from dd.mm.yyyy format, use current local date if empty or invalid.
            // IMPORTANT: build a calendar-only YYYY-MM-DD string and cast to ::date in SQL so
            // we never round-trip through UTC (which previously shifted dates by -1 in UTC+).
            const dateParts = (distRow.distributionDate || '').split('.');
            let effectiveDate: string;
            if (dateParts.length === 3) {
              const [day, month, year] = dateParts;
              const y = String(parseInt(year)).padStart(4, '0');
              const m = String(parseInt(month)).padStart(2, '0');
              const d = String(parseInt(day)).padStart(2, '0');
              effectiveDate = `${y}-${m}-${d}`;
            } else {
              const today = new Date();
              const y = today.getFullYear();
              const m = String(today.getMonth() + 1).padStart(2, '0');
              const d = String(today.getDate()).padStart(2, '0');
              effectiveDate = `${y}-${m}-${d}`;
            }

            const comment = `Bundle distribution: ${distRow.financialCodeName}`;

            // Find all auto-managed ledger entries for this payment (NULL or Bundle distribution comment)
            // Search both new and old payment_id to handle payment_id changes
            const existingLedger = await prisma.$queryRawUnsafe<Array<{ id: bigint }>>(
              `SELECT id FROM payments_ledger
               WHERE (comment IS NULL OR comment LIKE 'Bundle distribution:%')
                 AND (payment_id = $1 OR ($2 <> '' AND payment_id = $2))
               ORDER BY id ASC`,
              paymentIdToUse,
              oldPaymentId
            );

            if (existingLedger.length > 0) {
              // Update the oldest matching row in place
              const keepId = existingLedger[0].id;
              await prisma.$queryRawUnsafe(
                `UPDATE payments_ledger
                 SET payment_id = $1, effective_date = $2::date, accrual = $3, "order" = $3,
                     comment = $4, insider_uuid = $5::uuid, user_email = $6, updated_at = NOW()
                 WHERE id = $7`,
                paymentIdToUse, effectiveDate, distributedAmount, comment,
                effectiveInsiderUuid, auth.user?.email || 'system', keepId
              );
              // Delete any extra duplicate rows
              if (existingLedger.length > 1) {
                const extraIds = existingLedger.slice(1).map(r => r.id.toString()).join(',');
                await prisma.$queryRawUnsafe(
                  `DELETE FROM payments_ledger WHERE id IN (${extraIds})`
                );
              }
            } else {
              await prisma.$queryRawUnsafe(
                `INSERT INTO payments_ledger (
                  payment_id, effective_date, accrual, "order", user_email, comment, insider_uuid
                ) VALUES ($1, $2::date, $3, $3, $4, $5, $6::uuid)`,
                paymentIdToUse,
                effectiveDate,
                distributedAmount,
                auth.user?.email || 'system',
                comment,
                effectiveInsiderUuid
              );
            }
          } catch (ledgerErr: any) {
            console.warn('Bundle ledger upsert skipped:', ledgerErr?.message);
          }
        }
      }
    }

    await logAudit({
      table: 'projects',
      recordId: Number(project.id),
      action: 'create',
    });

    // Bundle payments without a value are inactive; one that got a value becomes active
    try {
      await syncBundlePaymentActivity(project.project_uuid);
    } catch (activityError: any) {
      console.error('Bundle payment activity sync failed:', activityError?.message);
    }

    // Serialize BigInt values for JSON response
    const serializedProject = {
      ...project,
      id: Number(project.id),
    };

    return NextResponse.json(serializedProject, { status: 201 });
  } catch (error: any) {
    console.error('POST /projects error:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to create project' },
      { status: 500 }
    );
  }
}

// PATCH update existing project
export async function PATCH(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json(
        { error: 'Project ID is required' },
        { status: 400 }
      );
    }

    const body = await req.json();
    const {
      project_name,
      date,
      value,
      oris_1630,
      address,
      department,
      service_state,
      counteragent_uuid,
      financial_code_uuid,
      currency_uuid,
      state_uuid,
      insider_uuid,
      employees,
      bundleDistribution,
      deconfirmBeforeScale,
      confirmBundleCleanup,
    } = body;
    const selection = await resolveInsiderSelection(req);
    const insiderOptions = await getInsiderOptions();
    const insiderOptionSet = new Set(insiderOptions.map((option) => option.insiderUuid.toLowerCase()));

    const requestedInsiderUuid = insider_uuid ? String(insider_uuid).trim() : null;
    if (requestedInsiderUuid && !insiderOptionSet.has(requestedInsiderUuid.toLowerCase())) {
      // Allow keeping the existing project insider_uuid even if the counteragent is no
      // longer flagged insider=true (the option may have been removed). Only reject if
      // the user is changing to a UUID that is neither the existing one nor in the options.
      const existingInsiderRows = await prisma.$queryRawUnsafe<Array<{ insider_uuid: string | null }>>(
        `SELECT insider_uuid::text FROM projects WHERE id = $1 LIMIT 1`,
        parseInt(id)
      );
      const existingInsiderUuid = existingInsiderRows[0]?.insider_uuid || null;
      if (!existingInsiderUuid || existingInsiderUuid.toLowerCase() !== requestedInsiderUuid.toLowerCase()) {
        return NextResponse.json(
          { error: 'Selected insider is invalid' },
          { status: 400 }
        );
      }
    }

    const effectiveInsiderUuid = requestedInsiderUuid || selection.primaryInsider?.insiderUuid || null;

    // Validation
    if (project_name && !/^[a-zA-Z0-9\s]+$/.test(project_name)) {
      return NextResponse.json(
        { error: 'Project name must contain only English letters and numbers' },
        { status: 400 }
      );
    }

    if (date && isNaN(new Date(date).getTime())) {
      return NextResponse.json(
        { error: 'Valid date is required' },
        { status: 400 }
      );
    }

    if (value && parseFloat(value) <= 0) {
      return NextResponse.json(
        { error: 'Value must be greater than 0' },
        { status: 400 }
      );
    }

    // Fetch current project value before update so we can scale ledger entries proportionally
    const currentProjectRows = await prisma.$queryRawUnsafe<Array<{ project_uuid: string; value: any; financial_code_uuid: string | null; insider_uuid: string | null }>>(
      `SELECT project_uuid, value, financial_code_uuid::text, insider_uuid::text FROM projects WHERE id = $1 LIMIT 1`,
      parseInt(id)
    );
    const oldProjectValue = currentProjectRows.length > 0 ? parseFloat(currentProjectRows[0].value) : null;
    const oldProjectUuid = currentProjectRows.length > 0 ? currentProjectRows[0].project_uuid : null;
    const oldProjectFcUuid = currentProjectRows.length > 0 ? currentProjectRows[0].financial_code_uuid : null;
    const currentProjectInsiderUuid = currentProjectRows.length > 0 ? currentProjectRows[0].insider_uuid : null;
    const targetProjectInsiderUuid = effectiveInsiderUuid || currentProjectInsiderUuid;

    if (oldProjectUuid && targetProjectInsiderUuid) {
      const crossInsiderJobs = await prisma.$queryRawUnsafe<Array<{ job_uuid: string }>>(
        `SELECT DISTINCT jp.job_uuid::text AS job_uuid
         FROM job_projects jp
         INNER JOIN job_projects jp2 ON jp2.job_uuid = jp.job_uuid
         INNER JOIN projects p2 ON p2.project_uuid = jp2.project_uuid
         WHERE jp.project_uuid = $1::uuid
           AND jp2.project_uuid <> $1::uuid
           AND COALESCE(p2.insider_uuid::text, '') <> COALESCE($2::text, '')
         LIMIT 25`,
        oldProjectUuid,
        targetProjectInsiderUuid
      );
      if (crossInsiderJobs.length > 0) {
        return NextResponse.json(
          {
            error: 'Cannot set project insider: linked jobs are also bound to projects with different insiders.',
            conflictingJobs: crossInsiderJobs.map((row) => row.job_uuid),
          },
          { status: 409 }
        );
      }
    }

    // Bundle cleanup check: if FC is changing from a bundle FC to a non-bundle FC,
    // find active is_bundle_payment=true rows. Without confirmation return 409 with impact.
    let oldBundlePaymentsToCleanup: Array<{ id: bigint; payment_id: string; fc_code: string }> = [];
    const isChangingFC = financial_code_uuid && oldProjectFcUuid &&
      financial_code_uuid.toLowerCase() !== oldProjectFcUuid.toLowerCase();
    if (isChangingFC && oldProjectUuid) {
      const oldFcData = await prisma.$queryRawUnsafe<Array<{ is_bundle: boolean }>>(
        `SELECT is_bundle FROM financial_codes WHERE uuid = $1::uuid LIMIT 1`,
        oldProjectFcUuid
      );
      const oldFcWasBundle = oldFcData.length > 0 && oldFcData[0].is_bundle === true;
      if (oldFcWasBundle) {
        const newFcData = await prisma.$queryRawUnsafe<Array<{ is_bundle: boolean }>>(
          `SELECT is_bundle FROM financial_codes WHERE uuid = $1::uuid LIMIT 1`,
          financial_code_uuid
        );
        const newFcIsBundle = newFcData.length > 0 && newFcData[0].is_bundle === true;
        if (!newFcIsBundle) {
          const bundlePayments = await prisma.$queryRawUnsafe<Array<{ id: bigint; payment_id: string; fc_code: string }>>(
            `SELECT p.id, p.payment_id, COALESCE(fc.code, '') AS fc_code
             FROM payments p
             LEFT JOIN financial_codes fc ON fc.uuid = p.financial_code_uuid
             WHERE p.project_uuid = $1::uuid AND p.is_bundle_payment = true AND p.is_active = true`,
            oldProjectUuid
          );
          if (bundlePayments.length > 0) {
            if (!confirmBundleCleanup) {
              const paymentIds = bundlePayments.map((p: any) => p.payment_id).filter(Boolean) as string[];
              let ledgerCount = 0;
              let bankCount = 0;
              if (paymentIds.length > 0) {
                const placeholders = paymentIds.map((_: any, i: number) => `$${i + 1}`).join(',');
                const lc = await prisma.$queryRawUnsafe<Array<{ cnt: bigint }>>(
                  `SELECT COUNT(*) AS cnt FROM payments_ledger WHERE payment_id IN (${placeholders})`,
                  ...paymentIds
                );
                ledgerCount = Number(lc[0]?.cnt ?? 0);
                bankCount = await countTransactionsByPaymentIds(paymentIds);
              }
              return NextResponse.json({
                bundleCleanupRequired: true,
                affectedPayments: bundlePayments.map((p: any) => ({
                  paymentId: p.payment_id || '(no ID)',
                  financialCode: p.fc_code || '',
                })),
                ledgerCount,
                bankCount,
              }, { status: 409 });
            }
            oldBundlePaymentsToCleanup = bundlePayments;
          }
        }
      }
    }

    // Update project
    const result = await prisma.$queryRaw`
      UPDATE projects 
      SET 
        project_name = COALESCE(${project_name}, project_name),
        date = COALESCE(${date ? new Date(date) : null}::date, date),
        value = COALESCE(${value ? parseFloat(value) : null}::decimal, value),
        oris_1630 = COALESCE(${oris_1630}, oris_1630),
        address = COALESCE(${address}, address),
        department = COALESCE(${department}, department),
        service_state = COALESCE(${service_state}, service_state),
        counteragent_uuid = COALESCE(${counteragent_uuid}::uuid, counteragent_uuid),
        financial_code_uuid = COALESCE(${financial_code_uuid}::uuid, financial_code_uuid),
        currency_uuid = COALESCE(${currency_uuid}::uuid, currency_uuid),
        state_uuid = COALESCE(${state_uuid}::uuid, state_uuid),
        insider_uuid = COALESCE(${effectiveInsiderUuid}::uuid, insider_uuid),
        updated_at = NOW()
      WHERE id = ${parseInt(id)}
      RETURNING *
    `;

    const project: any = Array.isArray(result) ? result[0] : result;

    await prisma.$executeRawUnsafe(
      `UPDATE jobs j
       SET insider_uuid = $2::uuid,
           updated_at = NOW()
       FROM job_projects jp
       WHERE jp.project_uuid = $1::uuid
         AND jp.job_uuid = j.job_uuid`,
      project.project_uuid,
      project.insider_uuid
    );

    // If value changed, proportionally scale auto-managed payment ledger entries for this project.
    // Primary selector: payments flagged is_project_derived / is_bundle_payment.
    // Legacy fallback (to preserve older behavior): include the project FC payment and bundle-child FC payments
    // when they look auto-managed (no job, not waybill-derived, not income tax), even if the flags were never set.
    if (value && oldProjectValue && oldProjectValue > 0 && oldProjectUuid) {
      const newProjectValue = parseFloat(value);
      if (Math.abs(newProjectValue - oldProjectValue) > 0.001) {
        const scaleFactor = newProjectValue / oldProjectValue;

        // If requested, deconfirm auto-managed ledger entries first so the scale UPDATE can reach them
        if (deconfirmBeforeScale) {
          await prisma.$transaction([
            prisma.$executeRaw`SELECT set_config('app.allow_deconfirm', 'true', true)`,
            prisma.$executeRawUnsafe(
              `UPDATE payments_ledger pl
               SET confirmed = false
               WHERE pl.payment_id IN (
                 SELECT p.payment_id
                 FROM payments p
                 WHERE p.project_uuid = $1::uuid
                   AND p.is_active = true
                   AND (
                     p.is_project_derived = true
                     OR p.is_bundle_payment = true
                     OR (
                       p.waybill_derived = false
                       AND p.job_uuid IS NULL
                       AND p.income_tax = false
                       AND (
                         p.financial_code_uuid = $2::uuid
                         OR EXISTS (
                           SELECT 1
                           FROM financial_codes fc
                           WHERE fc.parent_uuid = $2::uuid
                             AND fc.is_active = true
                             AND fc.uuid = p.financial_code_uuid
                         )
                       )
                     )
                   )
               )
               AND (pl.is_deleted = false OR pl.is_deleted IS NULL)`,
              oldProjectUuid,
              oldProjectFcUuid
            ),
          ]);
        }

        await prisma.$queryRawUnsafe(
          `UPDATE payments_ledger pl
           SET accrual = ROUND(pl.accrual * $1::numeric, 2),
               "order" = ROUND(pl."order" * $1::numeric, 2),
               updated_at = NOW()
           WHERE pl.payment_id IN (
             SELECT p.payment_id
             FROM payments p
             WHERE p.project_uuid = $2::uuid
               AND p.is_active = true
               AND (
                 p.is_project_derived = true
                 OR p.is_bundle_payment = true
                 OR (
                   p.waybill_derived = false
                   AND p.job_uuid IS NULL
                   AND p.income_tax = false
                   AND (
                     p.financial_code_uuid = $3::uuid
                     OR EXISTS (
                       SELECT 1
                       FROM financial_codes fc
                       WHERE fc.parent_uuid = $3::uuid
                         AND fc.is_active = true
                         AND fc.uuid = p.financial_code_uuid
                     )
                   )
                 )
               )
           )
           AND (pl.is_deleted = false OR pl.is_deleted IS NULL)
           AND (pl.confirmed IS NULL OR pl.confirmed = false)`,
          scaleFactor,
          oldProjectUuid,
          oldProjectFcUuid
        );
      }
    }

    // Update employees if provided
    if (employees && Array.isArray(employees)) {
      // Get project_uuid from id
      const projectData: any = await prisma.$queryRaw`
        SELECT project_uuid FROM projects WHERE id = ${parseInt(id)}
      `;
      const projectUuid = projectData[0]?.project_uuid;

      // Delete existing employees
      await prisma.$queryRaw`
        DELETE FROM project_employees WHERE project_uuid = ${projectUuid}::uuid
      `;

      // Insert new employees
      for (const employeeUuid of employees) {
        await prisma.$queryRaw`
          INSERT INTO project_employees (project_uuid, employee_uuid)
          VALUES (${projectUuid}::uuid, ${employeeUuid}::uuid)
        `;
      }
    }

    // Handle bundle distribution - create or update payment IDs for bundle child payments (PATCH)
    if (bundleDistribution && Array.isArray(bundleDistribution) && bundleDistribution.length > 0) {
      for (const distRow of bundleDistribution) {
        if (!distRow.financialCodeUuid) continue;
        
        // Skip rows with no amount/percentage (not distributed)
        const distributedAmount = distRow.amount && parseFloat(distRow.amount) > 0 ? parseFloat(distRow.amount) : 0;
        const hasDistribution = distributedAmount > 0 || (distRow.percentage && parseFloat(distRow.percentage) > 0);
        if (!hasDistribution) continue;

        // Find existing payment for this child FC. We match ANY payment with the
        // same (project, FC) — not just is_bundle_payment=true rows — so that
        // payments created before the bundle flag was set are reused instead
        // of duplicated. Prefer is_bundle_payment=true when both exist.
        const bundlePayments = await prisma.$queryRawUnsafe<Array<{ id: bigint; payment_id: string; is_bundle_payment: boolean }>>(
          `SELECT id, payment_id, COALESCE(is_bundle_payment, false) AS is_bundle_payment
           FROM payments
           WHERE project_uuid = $1::uuid 
             AND financial_code_uuid = $2::uuid
           ORDER BY is_bundle_payment DESC NULLS LAST, updated_at DESC NULLS LAST
           LIMIT 1`,
          project.project_uuid,
          distRow.financialCodeUuid
        );

        let paymentIdToUse = '';

        if (bundlePayments.length > 0) {
          // Payment exists - update it (and ensure it's flagged as a bundle payment)
          const bundlePayment = bundlePayments[0];
          const newPaymentId = distRow.paymentId || '';
          const oldPaymentId = bundlePayment.payment_id || '';
          paymentIdToUse = oldPaymentId;

          // Only update if payment_id changed
          if (oldPaymentId !== newPaymentId) {
            await prisma.$queryRawUnsafe(
              `UPDATE payments 
               SET payment_id = $1, 
                   record_uuid = $2,
                   is_bundle_payment = true,
                   updated_at = NOW() 
               WHERE id = $3`,
              newPaymentId,
              newPaymentId,
              bundlePayment.id
            );
            paymentIdToUse = newPaymentId || oldPaymentId;

            // Reparse bank transactions if payment_id was added or changed
            if (newPaymentId) {
              await reparseByPaymentId(newPaymentId);
            }
          } else if (!bundlePayment.is_bundle_payment) {
            // Existing payment found but not marked as bundle child — flag it now
            await prisma.$queryRawUnsafe(
              `UPDATE payments SET is_bundle_payment = true, updated_at = NOW() WHERE id = $1`,
              bundlePayment.id
            );
          }

          // Create/update payments_ledger entry
          if (distributedAmount > 0 && paymentIdToUse) {
            try {
              // Parse date from dd.mm.yyyy. Use a calendar-only YYYY-MM-DD string and cast to ::date
              // so we never round-trip through UTC (avoids -1 day shift in UTC+ zones).
              const dateParts = (distRow.distributionDate || '').split('.');
              let effectiveDate: string;
              if (dateParts.length === 3) {
                const [day, month, year] = dateParts;
                const y = String(parseInt(year)).padStart(4, '0');
                const m = String(parseInt(month)).padStart(2, '0');
                const d = String(parseInt(day)).padStart(2, '0');
                effectiveDate = `${y}-${m}-${d}`;
              } else {
                const today = new Date();
                const y = today.getFullYear();
                const m = String(today.getMonth() + 1).padStart(2, '0');
                const d = String(today.getDate()).padStart(2, '0');
                effectiveDate = `${y}-${m}-${d}`;
              }

              // Get insider_uuid from project
              const projectInsider = await prisma.$queryRawUnsafe<Array<{ insider_uuid: string | null }>>(
                `SELECT insider_uuid FROM projects WHERE project_uuid = $1::uuid LIMIT 1`,
                project.project_uuid
              );
              const insiderUuid = projectInsider[0]?.insider_uuid || null;

              const comment = `Bundle distribution: ${distRow.financialCodeName}`;

              // Find existing auto-managed bundle ledger entries (match on NULL comment OR Bundle distribution prefix)
              const existingLedger = await prisma.$queryRawUnsafe<Array<{ id: bigint }>>(
                `SELECT id FROM payments_ledger
                 WHERE (comment IS NULL OR comment LIKE 'Bundle distribution:%')
                   AND (payment_id = $1 OR ($2 <> '' AND payment_id = $2))
                 ORDER BY id ASC`,
                paymentIdToUse,
                oldPaymentId
              );

              if (existingLedger.length > 0) {
                const keepId = existingLedger[0].id;
                await prisma.$queryRawUnsafe(
                  `UPDATE payments_ledger
                   SET payment_id = $1, effective_date = $2::date, accrual = $3, "order" = $3,
                       comment = $4, insider_uuid = $5::uuid, user_email = $6, updated_at = NOW()
                   WHERE id = $7`,
                  paymentIdToUse, effectiveDate, distributedAmount, comment,
                  insiderUuid, auth.user?.email || 'system', keepId
                );
                if (existingLedger.length > 1) {
                  const extraIds = existingLedger.slice(1).map(r => r.id.toString()).join(',');
                  await prisma.$queryRawUnsafe(
                    `DELETE FROM payments_ledger WHERE id IN (${extraIds})`
                  );
                }
              } else {
                await prisma.$queryRawUnsafe(
                  `INSERT INTO payments_ledger (
                    payment_id, effective_date, accrual, "order", user_email, comment, insider_uuid
                  ) VALUES ($1, $2::date, $3, $3, $4, $5, $6::uuid)`,
                  paymentIdToUse,
                  effectiveDate,
                  distributedAmount,
                  auth.user?.email || 'system',
                  comment,
                  insiderUuid
                );
              }
            } catch (ledgerErr: any) {
              console.warn('Bundle ledger upsert skipped:', ledgerErr?.message);
            }
          }
        } else {
          // Payment doesn't exist - create it
          try {
            const newPaymentId = distRow.paymentId || '';
            paymentIdToUse = newPaymentId;
            // Need to get counteragent and currency from the project
            const projectData = await prisma.$queryRawUnsafe<Array<{ counteragent_uuid: string; currency_uuid: string; insider_uuid: string | null }>>(
              `SELECT counteragent_uuid, currency_uuid, insider_uuid FROM projects WHERE project_uuid = $1::uuid LIMIT 1`,
              project.project_uuid
            );
            if (projectData.length === 0) continue;
            
            const { counteragent_uuid, currency_uuid, insider_uuid } = projectData[0];
            
            await prisma.$queryRawUnsafe(
              `INSERT INTO payments (
                project_uuid, counteragent_uuid, financial_code_uuid, job_uuid, income_tax,
                currency_uuid, payment_id, record_uuid, insider_uuid, is_project_derived, is_bundle_payment, updated_at
              ) VALUES ($1::uuid, $2::uuid, $3::uuid, NULL, false, $4::uuid, $5, $6, $7::uuid, false, true, NOW())`,
              project.project_uuid, counteragent_uuid, distRow.financialCodeUuid, currency_uuid, 
              newPaymentId, newPaymentId, insider_uuid
            );

            // Reparse if payment_id was set
            if (newPaymentId) {
              await reparseByPaymentId(newPaymentId);
            }

            // Create ledger entry for the newly created payment
            if (distributedAmount > 0 && newPaymentId) {
              try {
                // Calendar-only date string; cast ::date in SQL to avoid UTC drift.
                const dateParts = (distRow.distributionDate || '').split('.');
                let effectiveDate: string;
                if (dateParts.length === 3) {
                  const [day, month, year] = dateParts;
                  const y = String(parseInt(year)).padStart(4, '0');
                  const m = String(parseInt(month)).padStart(2, '0');
                  const d = String(parseInt(day)).padStart(2, '0');
                  effectiveDate = `${y}-${m}-${d}`;
                } else {
                  const today = new Date();
                  const y = today.getFullYear();
                  const m = String(today.getMonth() + 1).padStart(2, '0');
                  const d = String(today.getDate()).padStart(2, '0');
                  effectiveDate = `${y}-${m}-${d}`;
                }
                const comment = `Bundle distribution: ${distRow.financialCodeName}`;
                const existingLedger = await prisma.$queryRawUnsafe<Array<{ id: bigint }>>(
                  `SELECT id FROM payments_ledger
                   WHERE payment_id = $1
                     AND (comment IS NULL OR comment LIKE 'Bundle distribution:%')
                   ORDER BY id ASC`,
                  newPaymentId
                );
                if (existingLedger.length > 0) {
                  const keepId = existingLedger[0].id;
                  await prisma.$queryRawUnsafe(
                    `UPDATE payments_ledger
                     SET effective_date = $1::date, accrual = $2, "order" = $2,
                         comment = $3, insider_uuid = $4::uuid, user_email = $5, updated_at = NOW()
                     WHERE id = $6`,
                    effectiveDate, distributedAmount, comment, insider_uuid,
                    auth.user?.email || 'system', keepId
                  );
                  if (existingLedger.length > 1) {
                    const extraIds = existingLedger.slice(1).map(r => r.id.toString()).join(',');
                    await prisma.$queryRawUnsafe(
                      `DELETE FROM payments_ledger WHERE id IN (${extraIds})`
                    );
                  }
                } else {
                  await prisma.$queryRawUnsafe(
                    `INSERT INTO payments_ledger (
                      payment_id, effective_date, accrual, "order", user_email, comment, insider_uuid
                    ) VALUES ($1, $2::date, $3, $3, $4, $5, $6::uuid)`,
                    newPaymentId,
                    effectiveDate,
                    distributedAmount,
                    auth.user?.email || 'system',
                    comment,
                    insider_uuid
                  );
                }
              } catch (ledgerErr: any) {
                console.warn('Bundle ledger insert (new payment) skipped:', ledgerErr?.message);
              }
            }
          } catch (createErr: any) {
            console.warn('Bundle child payment creation skipped:', createErr?.message);
          }
        }
      }
    }

    await logAudit({
      table: 'projects',
      recordId: parseInt(id),
      action: 'update',
    });

    // Sync project-derived payment with updated project fields
    try {
      // Check if the financial code has automated_payment_id enabled
      const fcRows = await prisma.$queryRawUnsafe<Array<{ automated_payment_id: boolean; is_bundle: boolean }>>(
        `SELECT automated_payment_id, is_bundle FROM financial_codes WHERE uuid = $1::uuid LIMIT 1`,
        project.financial_code_uuid
      );
      const autoPaymentEnabled = fcRows.length > 0 && fcRows[0].automated_payment_id === true;
      const isBundleFC = fcRows.length > 0 && fcRows[0].is_bundle === true;

      const derivedPayments = await prisma.$queryRawUnsafe<Array<{ id: bigint; payment_id: string; counteragent_uuid: string; financial_code_uuid: string; currency_uuid: string; insider_uuid: string | null }>>(
        `SELECT id, payment_id, counteragent_uuid, financial_code_uuid, currency_uuid, insider_uuid
         FROM payments
         WHERE project_uuid = $1::uuid AND is_project_derived = true AND financial_code_uuid = $2::uuid
         LIMIT 1`,
        project.project_uuid,
        project.financial_code_uuid
      );

      if (derivedPayments.length > 0 && autoPaymentEnabled) {
        // Sync existing derived payment
        const dp = derivedPayments[0];
        const newCa = project.counteragent_uuid;
        const newFc = project.financial_code_uuid;
        const newCur = project.currency_uuid;
        const newInsider = project.insider_uuid;
        const changed =
          dp.counteragent_uuid !== newCa ||
          dp.financial_code_uuid !== newFc ||
          dp.currency_uuid !== newCur ||
          dp.insider_uuid !== newInsider;

        if (changed) {
          await prisma.$queryRawUnsafe(
            `UPDATE payments
             SET counteragent_uuid = $1::uuid,
                 financial_code_uuid = $2::uuid,
                 currency_uuid = $3::uuid,
                 insider_uuid = $4::uuid,
                 updated_at = NOW()
             WHERE id = $5`,
            newCa,
            newFc,
            newCur,
            newInsider,
            dp.id
          );

          // Reparse bank transactions attached to this payment
          if (dp.payment_id) {
            await reparseByPaymentId(dp.payment_id);
          }
        }
      } else if (derivedPayments.length > 0 && !autoPaymentEnabled) {
        // Financial code no longer has auto-payment flag — deactivate derived payment
        await prisma.$queryRawUnsafe(
          `UPDATE payments SET is_active = false, updated_at = NOW() WHERE id = $1`,
          derivedPayments[0].id
        );
      } else if (derivedPayments.length === 0 && autoPaymentEnabled) {
        // No derived payment yet but FC now has auto-payment — create one
        await prisma.$queryRawUnsafe(
          `INSERT INTO payments (
            project_uuid, counteragent_uuid, financial_code_uuid, job_uuid, income_tax,
            currency_uuid, payment_id, record_uuid, insider_uuid, is_project_derived, updated_at
          ) VALUES ($1::uuid, $2::uuid, $3::uuid, NULL, false, $4::uuid, '', '', $5::uuid, true, NOW())`,
          project.project_uuid,
          project.counteragent_uuid,
          project.financial_code_uuid,
          project.currency_uuid,
          project.insider_uuid
        );
      }

      // Bundle payments: one per active child FC of the project's FC
      if (isBundleFC) {
        const childFCs = await prisma.$queryRawUnsafe<Array<{ uuid: string }>>(
          `SELECT uuid FROM financial_codes WHERE parent_uuid = $1::uuid AND is_active = true`,
          project.financial_code_uuid
        );
        for (const childFC of childFCs) {
          const existingBundle = await prisma.$queryRawUnsafe<Array<{ id: bigint; counteragent_uuid: string; currency_uuid: string; insider_uuid: string | null }>>(
            `SELECT id, counteragent_uuid, currency_uuid, insider_uuid
             FROM payments
             WHERE project_uuid = $1::uuid AND is_bundle_payment = true AND financial_code_uuid = $2::uuid
             LIMIT 1`,
            project.project_uuid, childFC.uuid
          );
          if (existingBundle.length > 0) {
            const bp = existingBundle[0];
            const changed = bp.counteragent_uuid !== project.counteragent_uuid || bp.currency_uuid !== project.currency_uuid || bp.insider_uuid !== project.insider_uuid;
            if (changed) {
              await prisma.$queryRawUnsafe(
                `UPDATE payments SET counteragent_uuid = $1::uuid, currency_uuid = $2::uuid, insider_uuid = $3::uuid, updated_at = NOW() WHERE id = $4`,
                project.counteragent_uuid, project.currency_uuid, project.insider_uuid, bp.id
              );
            }
          } else {
            try {
              await prisma.$queryRawUnsafe(
                `INSERT INTO payments (project_uuid, counteragent_uuid, financial_code_uuid, job_uuid, income_tax, currency_uuid, payment_id, record_uuid, insider_uuid, is_project_derived, is_bundle_payment, updated_at) VALUES ($1::uuid, $2::uuid, $3::uuid, NULL, false, $4::uuid, '', '', $5::uuid, false, true, NOW())`,
                project.project_uuid, project.counteragent_uuid, childFC.uuid, project.currency_uuid, project.insider_uuid
              );
            } catch (bundleErr: any) { console.warn('Bundle sync skipped:', bundleErr?.message); }
          }
        }
      } else {
        await prisma.$queryRawUnsafe(
          `UPDATE payments SET is_active = false, updated_at = NOW() WHERE project_uuid = $1::uuid AND is_project_derived = true AND financial_code_uuid != $2::uuid`,
          project.project_uuid, project.financial_code_uuid
        );
      }
    } catch (syncError: any) {
      console.warn('Project-derived payment sync error:', syncError?.message);
    }

    // Bundle cleanup: deactivate old bundle payments, delete their ledger entries,
    // and unbind the bank transactions bound to them (raw bank tables), so no transaction keeps
    // pointing at a deactivated payment.
    if (oldBundlePaymentsToCleanup.length > 0) {
      try {
        const paymentIds = oldBundlePaymentsToCleanup
          .map((p: any) => String(p.payment_id || '')).filter((s: string) => s.trim() !== '');
        if (paymentIds.length > 0) {
          await prisma.$queryRawUnsafe(
            `DELETE FROM payments_ledger WHERE payment_id = ANY($1::text[])`,
            paymentIds
          );
          await unbindTransactionsFromPaymentIds(
            paymentIds,
            `Bundle payments of project ${project.project_uuid} deactivated (financial code is no longer a bundle)`
          );
        }
        for (const bp of oldBundlePaymentsToCleanup) {
          await prisma.$queryRawUnsafe(
            `UPDATE payments SET is_active = false, updated_at = NOW() WHERE id = $1`,
            bp.id
          );
        }
      } catch (cleanupErr: any) {
        console.warn('Bundle cleanup error:', cleanupErr?.message);
      }
    }

    // Bundle payments without a value are inactive; one that got a value becomes active
    try {
      await syncBundlePaymentActivity(project.project_uuid);
    } catch (activityError: any) {
      console.error('Bundle payment activity sync failed:', activityError?.message);
    }

    // Serialize BigInt values for JSON response
    const serializedProject = {
      ...project,
      id: Number(project.id),
    };

    return NextResponse.json(serializedProject);
  } catch (error: any) {
    console.error('PATCH /projects error:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to update project' },
      { status: 500 }
    );
  }
}
