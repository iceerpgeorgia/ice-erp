import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { logAudit } from '@/lib/audit';
import { reparseByPaymentId } from '@/lib/bank-import/reparse';
import { syncBundlePaymentActivity } from '@/lib/projects/bundle-activity';
import { requireAuth, isAuthError } from '@/lib/auth-guard';
import { getInsiderOptions, resolveInsiderSelection } from '@/lib/insider-selection';

// PUT update project
export async function PUT(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  try {
    const id = parseInt(params.id);
    const body = await req.json();
    const {
      projectName,
      date,
      value,
      oris1630,
      counteragentUuid,
      financialCodeUuid,
      currencyUuid,
      stateUuid,
      insiderUuid,
      insider_uuid,
      employees // Array of employee UUIDs
    } = body;
    const selection = await resolveInsiderSelection(req);
    const requestedInsiderUuid = String(insiderUuid ?? insider_uuid ?? '').trim() || null;
    const insiderOptions = await getInsiderOptions();
    const insiderOptionSet = new Set(insiderOptions.map((option) => option.insiderUuid.toLowerCase()));
    if (requestedInsiderUuid && !insiderOptionSet.has(requestedInsiderUuid.toLowerCase())) {
      return NextResponse.json(
        { error: 'Selected insider is invalid' },
        { status: 400 }
      );
    }

    // Validation
    if (projectName && !/^[a-zA-Z0-9\s]+$/.test(projectName)) {
      return NextResponse.json(
        { error: 'Project name must contain only English letters and numbers' },
        { status: 400 }
      );
    }

    if (value && parseFloat(value) <= 0) {
      return NextResponse.json(
        { error: 'Value must be greater than 0' },
        { status: 400 }
      );
    }

    const currentProjectRows = await prisma.$queryRawUnsafe<Array<{ project_uuid: string; insider_uuid: string | null }>>(
      `SELECT project_uuid, insider_uuid::text FROM projects WHERE id = $1 LIMIT 1`,
      id
    );
    if (!currentProjectRows.length) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }
    const currentProject = currentProjectRows[0];
    const targetInsiderUuid = requestedInsiderUuid || currentProject.insider_uuid || selection.primaryInsider?.insiderUuid || null;
    if (!targetInsiderUuid) {
      return NextResponse.json({ error: 'No insider configured' }, { status: 400 });
    }

    const crossInsiderJobs = await prisma.$queryRawUnsafe<Array<{ job_uuid: string }>>(
      `SELECT DISTINCT jp.job_uuid::text AS job_uuid
       FROM job_projects jp
       INNER JOIN job_projects jp2 ON jp2.job_uuid = jp.job_uuid
       INNER JOIN projects p2 ON p2.project_uuid = jp2.project_uuid
       WHERE jp.project_uuid = $1::uuid
         AND jp2.project_uuid <> $1::uuid
         AND COALESCE(p2.insider_uuid::text, '') <> COALESCE($2::text, '')
       LIMIT 25`,
      currentProject.project_uuid,
      targetInsiderUuid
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

    // Update project
    await prisma.$queryRaw`
      UPDATE projects
      SET
        project_name = ${projectName},
        date = ${new Date(date)}::date,
        value = ${parseFloat(value)}::decimal,
        oris_1630 = ${oris1630 || null},
        counteragent_uuid = ${counteragentUuid}::uuid,
        financial_code_uuid = ${financialCodeUuid}::uuid,
        currency_uuid = ${currencyUuid}::uuid,
        state_uuid = ${stateUuid}::uuid,
        insider_uuid = ${targetInsiderUuid}::uuid,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ${id}
    `;

    await prisma.$executeRawUnsafe(
      `UPDATE jobs j
       SET insider_uuid = $2::uuid,
           updated_at = CURRENT_TIMESTAMP
       FROM job_projects jp
       WHERE jp.project_uuid = $1::uuid
         AND jp.job_uuid = j.job_uuid`,
      currentProject.project_uuid,
      targetInsiderUuid
    );

    // Update employees: delete all and re-insert
    if (employees && Array.isArray(employees)) {
      // Delete existing
      await prisma.$queryRaw`
        DELETE FROM project_employees WHERE project_id = ${id}
      `;

      // Insert new
      for (const employeeUuid of employees) {
        const employeeData: any = await prisma.$queryRaw`
          SELECT name FROM counteragents WHERE counteragent_uuid = ${employeeUuid}::uuid
        `;
        const employeeName = employeeData[0]?.name || null;

        await prisma.$queryRaw`
          INSERT INTO project_employees (project_id, employee_uuid, employee_name)
          VALUES (${id}, ${employeeUuid}::uuid, ${employeeName})
        `;
      }
    }

    // Get updated project
    const updated: any = await prisma.$queryRaw`
      SELECT * FROM projects WHERE id = ${id}
    `;

    await logAudit({
      table: 'projects',
      recordId: id,
      action: 'update',
    });

    // Sync project-derived payment with updated project fields
    const proj = updated[0];
    try {
      // Check if the financial code has automated_payment_id enabled
      const fcRows = await prisma.$queryRawUnsafe<Array<{ automated_payment_id: boolean; is_bundle: boolean }>>(
        `SELECT automated_payment_id, is_bundle FROM financial_codes WHERE uuid = $1::uuid LIMIT 1`,
        proj.financial_code_uuid
      );
      const autoPaymentEnabled = fcRows.length > 0 && fcRows[0].automated_payment_id === true;
      const isBundleFC = fcRows.length > 0 && fcRows[0].is_bundle === true;

      const derivedPayments = await prisma.$queryRawUnsafe<Array<{ id: bigint; payment_id: string; counteragent_uuid: string; financial_code_uuid: string; currency_uuid: string }>>(
        `SELECT id, payment_id, counteragent_uuid, financial_code_uuid, currency_uuid
         FROM payments
         WHERE project_uuid = $1::uuid AND is_project_derived = true AND financial_code_uuid = $2::uuid
         LIMIT 1`,
        proj.project_uuid,
        proj.financial_code_uuid
      );

      if (derivedPayments.length > 0 && autoPaymentEnabled) {
        const dp = derivedPayments[0];
        const changed =
          dp.counteragent_uuid !== proj.counteragent_uuid ||
          dp.financial_code_uuid !== proj.financial_code_uuid ||
          dp.currency_uuid !== proj.currency_uuid;

        if (changed) {
          await prisma.$queryRawUnsafe(
            `UPDATE payments
             SET counteragent_uuid = $1::uuid,
                 financial_code_uuid = $2::uuid,
                 currency_uuid = $3::uuid,
                 updated_at = NOW()
             WHERE id = $4`,
            proj.counteragent_uuid,
            proj.financial_code_uuid,
            proj.currency_uuid,
            dp.id
          );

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
            currency_uuid, payment_id, record_uuid, is_project_derived, updated_at
          ) VALUES ($1::uuid, $2::uuid, $3::uuid, NULL, false, $4::uuid, '', '', true, NOW())`,
          proj.project_uuid,
          proj.counteragent_uuid,
          proj.financial_code_uuid,
          proj.currency_uuid
        );
      }

      // Bundle payments
      if (isBundleFC) {
        const childFCs = await prisma.$queryRawUnsafe<Array<{ uuid: string }>>(
          `SELECT uuid FROM financial_codes WHERE parent_uuid = $1::uuid AND is_active = true`,
          proj.financial_code_uuid
        );
        for (const childFC of childFCs) {
          // Match ANY existing payment for (project, child FC), not just is_bundle_payment=true,
          // so payments created before the bundle flag are reused (and re-flagged) instead of duplicated.
          const existingBundle = await prisma.$queryRawUnsafe<Array<{ id: bigint; counteragent_uuid: string; currency_uuid: string; is_bundle_payment: boolean }>>(
            `SELECT id, counteragent_uuid::text, currency_uuid::text, COALESCE(is_bundle_payment, false) AS is_bundle_payment
             FROM payments
             WHERE project_uuid = $1::uuid AND financial_code_uuid = $2::uuid
             ORDER BY is_bundle_payment DESC NULLS LAST, updated_at DESC NULLS LAST
             LIMIT 1`,
            proj.project_uuid, childFC.uuid
          );
          if (existingBundle.length > 0) {
            const bp = existingBundle[0];
            const needsContactUpdate = bp.counteragent_uuid !== proj.counteragent_uuid || bp.currency_uuid !== proj.currency_uuid;
            if (needsContactUpdate || !bp.is_bundle_payment) {
              await prisma.$queryRawUnsafe(
                `UPDATE payments SET counteragent_uuid = $1::uuid, currency_uuid = $2::uuid, is_bundle_payment = true, updated_at = NOW() WHERE id = $3`,
                proj.counteragent_uuid, proj.currency_uuid, bp.id
              );
            }
          } else {
            try {
              await prisma.$queryRawUnsafe(`INSERT INTO payments (project_uuid, counteragent_uuid, financial_code_uuid, job_uuid, income_tax, currency_uuid, payment_id, record_uuid, is_project_derived, is_bundle_payment, updated_at) VALUES ($1::uuid, $2::uuid, $3::uuid, NULL, false, $4::uuid, '', '', false, true, NOW())`, proj.project_uuid, proj.counteragent_uuid, childFC.uuid, proj.currency_uuid);
            } catch (bundleErr: any) { console.warn('Bundle sync skipped (PUT):', bundleErr?.message); }
          }
        }
      } else {
        await prisma.$queryRawUnsafe(`UPDATE payments SET is_active = false, updated_at = NOW() WHERE project_uuid = $1::uuid AND is_project_derived = true AND financial_code_uuid != $2::uuid`, proj.project_uuid, proj.financial_code_uuid);
      }
    } catch (syncError: any) {
      console.warn('Project-derived payment sync error (PUT):', syncError?.message);
    }

    // Bundle payments without a value are inactive; one that got a value becomes active
    try {
      await syncBundlePaymentActivity(proj.project_uuid);
    } catch (activityError: any) {
      console.error('Bundle payment activity sync failed:', activityError?.message);
    }

    return NextResponse.json(updated[0]);
  } catch (error: any) {
    console.error(`PUT /projects/${params.id} error:`, error);
    return NextResponse.json(
      { error: error?.message || 'Failed to update project' },
      { status: 500 }
    );
  }
}

// DELETE project
export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const id = parseInt(params.id);

    // Get project_uuid before deletion
    const projectRows = await prisma.$queryRawUnsafe<Array<{ project_uuid: string }>>(
      `SELECT project_uuid FROM projects WHERE id = $1 LIMIT 1`,
      id
    );

    if (!projectRows.length) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }

    const projectUuid = projectRows[0].project_uuid;

    // Check if any payment linked to this project has ledger entries, adjustments, or bank transactions
    const attachedChecks = await prisma.$queryRawUnsafe<Array<{ block_reason: string }>>(
      `SELECT block_reason FROM (
        SELECT 'Payment has ledger entries' AS block_reason
        FROM payments p
        JOIN payments_ledger pl ON pl.payment_id = p.payment_id
        WHERE p.project_uuid = $1::uuid
          AND p.is_active = true
          AND (pl.is_deleted = false OR pl.is_deleted IS NULL)
          AND (COALESCE(pl.accrual, 0) <> 0 OR COALESCE(pl."order", 0) <> 0)
        LIMIT 1
      ) t1

      UNION ALL

      SELECT block_reason FROM (
        SELECT 'Payment has adjustments' AS block_reason
        FROM payments p
        JOIN payment_adjustments pa ON pa.payment_id = p.payment_id
        WHERE p.project_uuid = $1::uuid
          AND p.is_active = true
          AND (pa.is_deleted = false OR pa.is_deleted IS NULL)
        LIMIT 1
      ) t2

      UNION ALL

      SELECT block_reason FROM (
        SELECT 'Payment has bank transactions' AS block_reason
        FROM payments p
        WHERE p.project_uuid = $1::uuid
          AND p.is_active = true
          AND (
            EXISTS (
              SELECT 1 FROM "GE78BG0000000893486000_BOG_GEL" r
              WHERE r.payment_id = p.payment_id
            )
            OR EXISTS (
              SELECT 1 FROM "GE65TB7856036050100002_TBC_GEL" r
              WHERE r.payment_id = p.payment_id
            )
            OR EXISTS (
              SELECT 1 FROM cash_transactions r
              WHERE r.payment_id = p.payment_id
            )
            OR EXISTS (
              SELECT 1 FROM bank_transaction_batches btb
              WHERE btb.payment_id = p.payment_id
            )
          )
        LIMIT 1
      ) t3`,
      projectUuid
    );

    if (attachedChecks.length > 0) {
      const reasons = attachedChecks.map((r) => r.block_reason);
      return NextResponse.json(
        {
          error: 'Cannot delete project: it has attached transactions that must be removed first.',
          reasons,
        },
        { status: 409 }
      );
    }

    const emittedJobs = await prisma.handover_emission_jobs.count({ where: { project_uuid: projectUuid } });
    if (emittedJobs > 0) {
      return NextResponse.json(
        { error: 'Cannot delete project: its handover was already emitted.' },
        { status: 409 }
      );
    }

    await prisma.$queryRaw`
      DELETE FROM projects WHERE id = ${id}
    `;

    // Deactivate project-derived payment
    try {
      await prisma.$queryRawUnsafe(
        `UPDATE payments SET is_active = false, updated_at = NOW()
         WHERE project_uuid = $1::uuid AND is_project_derived = true`,
        projectUuid
      );
    } catch (e: any) {
      console.warn('Failed to deactivate project-derived payment:', e?.message);
    }

    await logAudit({
      table: 'projects',
      recordId: id,
      action: 'delete',
    });

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error(`DELETE /projects/${params.id} error:`, error);
    return NextResponse.json(
      { error: error?.message || 'Failed to delete project' },
      { status: 500 }
    );
  }
}
