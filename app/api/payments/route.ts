import { NextResponse, NextRequest } from 'next/server';
import { prisma, withRetry } from '@/lib/prisma';
import { reparseByPaymentId } from '@/lib/bank-import/reparse';
import { getInsiderOptions, resolveInsiderSelection, sqlUuidInList } from '@/lib/insider-selection';
import { sendPaymentNotifications } from '@/lib/payment-notifications';
import { findMissingPhone } from '@/lib/payments/phone-required';

export const revalidate = 0;

async function enforceJobInsiderFromProject(jobUuid: string, projectUuid: string) {
  const projectRows = await prisma.$queryRawUnsafe<Array<{ insider_uuid: string | null }>>(
    `SELECT insider_uuid::text AS insider_uuid FROM projects WHERE project_uuid = $1::uuid LIMIT 1`,
    projectUuid
  );
  const projectInsiderUuid = (projectRows[0]?.insider_uuid || '').trim();
  if (!projectInsiderUuid) {
    throw new Error('Project insider is not set');
  }

  const existingInsiderRows = await prisma.$queryRawUnsafe<Array<{ insider_uuid: string | null }>>(
    `SELECT DISTINCT p.insider_uuid::text AS insider_uuid
     FROM job_projects jp
     INNER JOIN projects p ON p.project_uuid = jp.project_uuid
     WHERE jp.job_uuid = $1::uuid`,
    jobUuid
  );
  const existingInsiders = Array.from(
    new Set(existingInsiderRows.map((row) => (row.insider_uuid || '').trim()).filter(Boolean))
  );
  if (existingInsiders.some((insider) => insider.toLowerCase() !== projectInsiderUuid.toLowerCase())) {
    throw new Error('Job is already bound to project(s) of another insider');
  }

  await prisma.$executeRawUnsafe(
    `INSERT INTO job_projects (job_uuid, project_uuid) VALUES ($1::uuid, $2::uuid) ON CONFLICT (job_uuid, project_uuid) DO NOTHING`,
    jobUuid,
    projectUuid
  );
  await prisma.$executeRawUnsafe(
    `UPDATE jobs SET insider_uuid = $1::uuid, updated_at = CURRENT_TIMESTAMP WHERE job_uuid = $2::uuid`,
    projectInsiderUuid,
    jobUuid
  );
}

export async function GET(request: NextRequest) {
  try {
    const selection = await resolveInsiderSelection(request);
    const insiderUuidListSql = sqlUuidInList(selection.selectedUuids);
    const { searchParams } = new URL(request.url);
    const limit = searchParams.get('limit');
    const sort = searchParams.get('sort');
    const paymentIdsFilter = searchParams.get('paymentIds');

    const parsedLimit = Number.parseInt(limit ?? '', 10);
    const limitClause = Number.isFinite(parsedLimit) && parsedLimit > 0 ? `LIMIT ${parsedLimit}` : '';
    const orderClause = sort === 'desc' ? 'DESC' : 'ASC';

    let paymentIdsClause = '';
    if (paymentIdsFilter) {
      const ids = paymentIdsFilter.split(',').map((s) => s.trim()).filter(Boolean);
      if (ids.length > 0) {
        const escaped = ids.map((id) => `'${id.replace(/'/g, "''")}'`).join(',');
        paymentIdsClause = `AND p.payment_id IN (${escaped})`;
      }
    }
    
    const payments = await withRetry(() => prisma.$queryRawUnsafe(`
      SELECT 
        p.id,
        p.project_uuid,
        p.counteragent_uuid,
        p.financial_code_uuid,
        p.job_uuid,
        p.income_tax,
        p.currency_uuid,
        p.accrual_source,
        to_jsonb(p)->>'label' as label,
        p.payment_id,
        p.record_uuid,
        p.insider_uuid,
        p.is_active,
        p.is_project_derived,
        to_jsonb(p)->>'is_recurring' as is_recurring,
        p.created_at,
        p.updated_at,
        proj.project_index,
        proj.project_name,
        c.counteragent as counteragent_name,
        fc.validation as financial_code_validation,
        fc.validation as financial_code,
        j.job_name,
        j.job_uuid as job_identifier,
        curr.code as currency_code,
        COALESCE(ins.insider_name, ins.name) as insider_name
      FROM payments p
      LEFT JOIN projects proj ON p.project_uuid = proj.project_uuid
      LEFT JOIN counteragents c ON p.counteragent_uuid = c.counteragent_uuid
      LEFT JOIN financial_codes fc ON p.financial_code_uuid = fc.uuid
      LEFT JOIN jobs j ON p.job_uuid = j.job_uuid
      LEFT JOIN currencies curr ON p.currency_uuid = curr.uuid
      LEFT JOIN counteragents ins ON ins.counteragent_uuid = COALESCE(proj.insider_uuid, p.insider_uuid)
      WHERE p.insider_uuid IN (${insiderUuidListSql})
      ${paymentIdsClause}
      ORDER BY p.created_at ${orderClause}
      ${limitClause}
    `)) as any[];

    const formattedPayments = payments.map((payment) => ({
      id: Number(payment.id),
      project_uuid: payment.project_uuid,
      counteragent_uuid: payment.counteragent_uuid,
      financial_code_uuid: payment.financial_code_uuid,
      jobUuid: payment.job_uuid,
      incomeTax: payment.income_tax,
      currencyUuid: payment.currency_uuid,
      accrualSource: payment.accrual_source,
      label: payment.label ?? null,
      paymentId: payment.payment_id,
      recordUuid: payment.record_uuid,
      insider_uuid: payment.insider_uuid,
      is_active: payment.is_active,
      isProjectDerived: payment.is_project_derived ?? false,
      isRecurring: payment.is_recurring === true || payment.is_recurring === 'true',
      createdAt: payment.created_at,
      updatedAt: payment.updated_at,
      projectIndex: payment.project_index,
      projectName: payment.project_name,
      counteragentName: payment.counteragent_name,
      financialCodeValidation: payment.financial_code_validation,
      financialCode: payment.financial_code,
      jobName: payment.job_name,
      jobIdentifier: payment.job_identifier,
      currencyCode: payment.currency_code,
      insiderName: payment.insider_name ?? null,
    }));

    return NextResponse.json(formattedPayments);
  } catch (error) {
    console.error('Error fetching payments:', error);
    return NextResponse.json(
      { error: 'Failed to fetch payments' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const selection = await resolveInsiderSelection(request);
    const body = await request.json();
    const { projectUuid, counteragentUuid, financialCodeUuid, jobUuid, incomeTax, currencyUuid, paymentId, accrualSource, label, insiderUuid, insider_uuid, isRecurring } = body;

    const requestedInsiderUuid = String(insiderUuid ?? insider_uuid ?? '').trim() || null;
    const insiderOptions = await getInsiderOptions();
    const insiderOptionSet = new Set(insiderOptions.map((option) => option.insiderUuid.toLowerCase()));
    if (requestedInsiderUuid && !insiderOptionSet.has(requestedInsiderUuid.toLowerCase())) {
      return NextResponse.json({ error: 'Invalid insider selection' }, { status: 400 });
    }
    const effectiveInsiderUuid = requestedInsiderUuid || selection.primaryInsider?.insiderUuid || null;
    if (!effectiveInsiderUuid) {
      return NextResponse.json({ error: 'No insider configured' }, { status: 400 });
    }

    const paymentIdPattern = /^[0-9a-f]{6}_[0-9a-f]{2}_[0-9a-f]{6}$/i;

    // Validation - only counteragent, financial code, currency, and incomeTax are required
    if (!counteragentUuid || !financialCodeUuid || incomeTax === undefined || !currencyUuid) {
      return NextResponse.json(
        { error: 'Missing required fields: counteragentUuid, financialCodeUuid, incomeTax, and currencyUuid are required' },
        { status: 400 }
      );
    }

    // Validate payment_id format when provided
    if (paymentId && !paymentIdPattern.test(paymentId)) {
      return NextResponse.json(
        { error: 'Invalid payment_id format. Expected 6_2_6 hex format.' },
        { status: 400 }
      );
    }

    // Prevent duplicates by payment_id when provided
    if (paymentId) {
      const existingByPaymentId = await prisma.$queryRawUnsafe<Array<{ payment_id: string }>>(
        `SELECT payment_id FROM payments WHERE payment_id = $1 LIMIT 1`,
        paymentId
      );
      if (existingByPaymentId.length > 0) {
        return NextResponse.json(
          { error: 'Payment with this payment_id already exists', paymentId },
          { status: 409 }
        );
      }
    }

    // Prevent duplicates by composite fields (handles nulls)
    const existingByComposite = await prisma.$queryRawUnsafe<Array<{ payment_id: string }>>(
      `SELECT payment_id
       FROM payments
       WHERE counteragent_uuid = $1::uuid
         AND financial_code_uuid = $2::uuid
         AND currency_uuid = $3::uuid
         AND income_tax = $4::boolean
         AND project_uuid IS NOT DISTINCT FROM $5::uuid
         AND job_uuid IS NOT DISTINCT FROM $6::uuid
         AND is_active = true
       LIMIT 1`,
      counteragentUuid,
      financialCodeUuid,
      currencyUuid,
      incomeTax,
      projectUuid || null,
      jobUuid || null
    );

    if (existingByComposite.length > 0) {
      return NextResponse.json(
        {
          error: 'Payment with the same counteragent, financial code, currency, income tax, project, and job already exists',
          paymentId: existingByComposite[0].payment_id,
        },
        { status: 409 }
      );
    }

    // A cost payment to a natural person is not registered before the phone number is collected.
    const missingPhone = await findMissingPhone(counteragentUuid, financialCodeUuid);
    if (missingPhone) return NextResponse.json(missingPhone, { status: 409 });

    const insertPayment = async (includeLabel: boolean) => {
      if (includeLabel) {
        return prisma.$queryRaw`
          INSERT INTO payments (
            project_uuid,
            counteragent_uuid,
            financial_code_uuid,
            job_uuid,
            income_tax,
            currency_uuid,
            accrual_source,
            label,
            payment_id,
            record_uuid,
            insider_uuid,
            is_recurring,
            updated_at
          ) VALUES (
            ${projectUuid || null}::uuid,
            ${counteragentUuid}::uuid,
            ${financialCodeUuid}::uuid,
            ${jobUuid || null}::uuid,
            ${incomeTax}::boolean,
            ${currencyUuid}::uuid,
            ${accrualSource || null},
            ${label || null},
            ${paymentId || ''},
            '',
            ${effectiveInsiderUuid}::uuid,
            ${Boolean(isRecurring)}::boolean,
            NOW()
          )
          RETURNING *
        `;
      }

      return prisma.$queryRaw`
        INSERT INTO payments (
          project_uuid,
          counteragent_uuid,
          financial_code_uuid,
          job_uuid,
          income_tax,
          currency_uuid,
          accrual_source,
          payment_id,
          record_uuid,
          insider_uuid,
          is_recurring,
          updated_at
        ) VALUES (
          ${projectUuid || null}::uuid,
          ${counteragentUuid}::uuid,
          ${financialCodeUuid}::uuid,
          ${jobUuid || null}::uuid,
          ${incomeTax}::boolean,
          ${currencyUuid}::uuid,
          ${accrualSource || null},
          ${paymentId || ''},
          '',
          ${effectiveInsiderUuid}::uuid,
          ${Boolean(isRecurring)}::boolean,
          NOW()
        )
        RETURNING *
      `;
    };

    let result;
    try {
      result = await insertPayment(label !== undefined);
    } catch (error: any) {
      const message = String(error?.message || '').toLowerCase();
      if (message.includes('label') && message.includes('column')) {
        result = await insertPayment(false);
      } else {
        throw error;
      }
    }

    // Serialize BigInt values for JSON response
    const payment = Array.isArray(result) ? result[0] : result;
    const serializedPayment = {
      ...payment,
      id: Number((payment as any).id),
    };

    // Auto-bind job_projects if both job_uuid and project_uuid provided.
    // Insider is derived strictly from project insider.
    if (jobUuid && projectUuid) {
      try {
        await enforceJobInsiderFromProject(jobUuid, projectUuid);
      } catch (bindError: any) {
        return NextResponse.json(
          { error: `Job/project insider conflict: ${bindError?.message || 'Unable to bind job to project'}` },
          { status: 409 }
        );
      }
    }

    // Send payment notifications asynchronously (don't await to not block response)
    const paymentIdForNotification = (payment as any).payment_id;
    if (paymentIdForNotification) {
      // Send notifications asynchronously
      sendPaymentNotifications({
        paymentId: paymentIdForNotification,
        label: (payment as any).label,
      }).then(notificationResult => {
        if (!notificationResult.success) {
          console.error('[Payment Notifications] Notification completed with errors:', notificationResult.errors);
        }
      }).catch(err => {
        console.error('[Payment Notifications] Error sending notifications:', err);
      });
    }

    return NextResponse.json({ success: true, data: serializedPayment });
  } catch (error: any) {
    console.error('Error creating payment:', error);
    return NextResponse.json(
      { error: error.message || 'Failed to create payment' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    const body = await request.json();
    const {
      projectUuid,
      counteragentUuid,
      financialCodeUuid,
      jobUuid,
      incomeTax,
      currencyUuid,
      paymentId,
      accrualSource,
      label,
      isActive,
      insiderUuid,
      insider_uuid,
      isRecurring,
    } = body;

    const requestedInsiderUuid = String(insiderUuid ?? insider_uuid ?? '').trim() || null;
    const insiderOptions = await getInsiderOptions();
    const insiderOptionSet = new Set(insiderOptions.map((option) => option.insiderUuid.toLowerCase()));
    if (requestedInsiderUuid && !insiderOptionSet.has(requestedInsiderUuid.toLowerCase())) {
      return NextResponse.json({ error: 'Invalid insider selection' }, { status: 400 });
    }
    // The insider changes only when one is sent (before 2026-12-08 every edit that left it out
    // reset it to the editor's primary insider). A payment with a project takes the project's
    // insider instead (resolved below, once the next project is known).
    let normalizedInsiderUuid: string | undefined = requestedInsiderUuid || undefined;

    if (!id) {
      return NextResponse.json(
        { error: 'Payment ID is required' },
        { status: 400 }
      );
    }

    const existingRows = await prisma.$queryRawUnsafe<any[]>(
      `SELECT * FROM payments WHERE id = $1 LIMIT 1`,
      BigInt(id)
    );

    if (!existingRows || existingRows.length === 0) {
      return NextResponse.json(
        { error: 'Payment not found' },
        { status: 404 }
      );
    }

    const existing = existingRows[0];

    // Block editing of project-derived payments — they are managed via the project
    if (existing.is_project_derived) {
      return NextResponse.json(
        { error: 'This payment is project-derived and cannot be edited from the payments module. Update the associated project instead.' },
        { status: 403 }
      );
    }

    if (
      projectUuid === undefined &&
      counteragentUuid === undefined &&
      financialCodeUuid === undefined &&
      jobUuid === undefined &&
      incomeTax === undefined &&
      currencyUuid === undefined &&
      paymentId === undefined &&
      accrualSource === undefined &&
      label === undefined &&
      isActive === undefined &&
      insiderUuid === undefined &&
      insider_uuid === undefined &&
      isRecurring === undefined
    ) {
      return NextResponse.json(
        { error: 'At least one field to update is required' },
        { status: 400 }
      );
    }

    const normalizedProjectUuid = projectUuid === '' ? null : projectUuid;
    const normalizedJobUuid = jobUuid === '' ? null : jobUuid;
    const normalizedPaymentId = paymentId === '' ? null : paymentId;
    const normalizedAccrualSource = accrualSource === '' ? null : accrualSource;
    const normalizedLabel = label === '' ? null : label;

    const nextIsActive = isActive === undefined ? existing.is_active : Boolean(isActive);

    if (existing.is_active && !nextIsActive) {
      const paymentIdsToCheck = new Set<string>();
      if (existing.payment_id) paymentIdsToCheck.add(String(existing.payment_id));
      if (normalizedPaymentId) paymentIdsToCheck.add(String(normalizedPaymentId));

      for (const paymentIdToCheck of paymentIdsToCheck) {
        const ledgerActivityRows = await prisma.$queryRawUnsafe<Array<{ has_activity: boolean }>>(
          `SELECT EXISTS (
             SELECT 1
             FROM payments_ledger pl
             WHERE pl.payment_id = $1
               AND (pl.is_deleted = false OR pl.is_deleted IS NULL)
               AND (
                 COALESCE(pl.accrual, 0) <> 0
                 OR COALESCE(pl."order", 0) <> 0
               )
           ) as has_activity`,
          paymentIdToCheck
        );

        if (ledgerActivityRows[0]?.has_activity) {
          return NextResponse.json(
            {
              error: 'This payment cannot be set inactive because it has accrual/order entries in Payments Ledger.',
              code: 'PAYMENT_HAS_LEDGER_ACTIVITY',
              paymentId: paymentIdToCheck,
            },
            { status: 409 }
          );
        }
      }
    }

    const nextCounteragentUuid = counteragentUuid ?? existing.counteragent_uuid;
    const nextFinancialCodeUuid = financialCodeUuid ?? existing.financial_code_uuid;
    const nextCurrencyUuid = currencyUuid ?? existing.currency_uuid;
    const nextIncomeTax = incomeTax ?? existing.income_tax;
    const nextProjectUuid = normalizedProjectUuid !== undefined ? normalizedProjectUuid : existing.project_uuid;
    const nextJobUuid = normalizedJobUuid !== undefined ? normalizedJobUuid : existing.job_uuid;

    // Project insider is authoritative: a payment bound to a project with an insider always
    // carries that insider; the insider sent is used only for payments without one.
    if (nextProjectUuid) {
      const projectInsiderRows = await prisma.$queryRawUnsafe<Array<{ insider_uuid: string | null }>>(
        `SELECT insider_uuid::text AS insider_uuid FROM projects WHERE project_uuid = $1::uuid LIMIT 1`,
        nextProjectUuid
      );
      const projectInsiderUuid = (projectInsiderRows[0]?.insider_uuid || '').trim();
      if (projectInsiderUuid) normalizedInsiderUuid = projectInsiderUuid;
    }

    if (!nextCounteragentUuid || !nextFinancialCodeUuid || !nextCurrencyUuid || typeof nextIncomeTax !== 'boolean') {
      return NextResponse.json(
        { error: 'Missing required fields: counteragentUuid, financialCodeUuid, currencyUuid, incomeTax' },
        { status: 400 }
      );
    }

    if (normalizedPaymentId !== undefined && normalizedPaymentId !== existing.payment_id) {
      if (normalizedPaymentId) {
        const existingByPaymentId = await prisma.$queryRawUnsafe<Array<{ payment_id: string }>>(
          `SELECT payment_id FROM payments WHERE payment_id = $1 AND id <> $2 LIMIT 1`,
          normalizedPaymentId,
          BigInt(id)
        );
        if (existingByPaymentId.length > 0) {
          return NextResponse.json(
            { error: 'Payment with this payment_id already exists', paymentId: normalizedPaymentId },
            { status: 409 }
          );
        }
      }
    }

    const existingByComposite = await prisma.$queryRawUnsafe<Array<{ payment_id: string }>>(
      `SELECT payment_id
       FROM payments
       WHERE counteragent_uuid = $1::uuid
         AND financial_code_uuid = $2::uuid
         AND currency_uuid = $3::uuid
         AND income_tax = $4::boolean
         AND project_uuid IS NOT DISTINCT FROM $5::uuid
         AND job_uuid IS NOT DISTINCT FROM $6::uuid
         AND is_active = true
         AND id <> $7
       LIMIT 1`,
      nextCounteragentUuid,
      nextFinancialCodeUuid,
      nextCurrencyUuid,
      nextIncomeTax,
      nextProjectUuid,
      nextJobUuid,
      BigInt(id)
    );

    if (existingByComposite.length > 0) {
      return NextResponse.json(
        {
          error: 'Payment with the same counteragent, financial code, currency, income tax, project, and job already exists',
          paymentId: existingByComposite[0].payment_id,
        },
        { status: 409 }
      );
    }

    // Moving a payment to another counteragent or code needs the phone like registering it does;
    // other edits of older payments (label, active…) stay possible without it.
    if (nextCounteragentUuid !== existing.counteragent_uuid || nextFinancialCodeUuid !== existing.financial_code_uuid) {
      const missingPhone = await findMissingPhone(nextCounteragentUuid, nextFinancialCodeUuid);
      if (missingPhone) return NextResponse.json(missingPhone, { status: 409 });
    }

    const buildUpdate = (includeLabel: boolean) => {
      const updates: string[] = [];
      const values: any[] = [];
      let paramIndex = 1;

      const pushUpdate = (column: string, value: any, cast = '') => {
        updates.push(`${column} = $${paramIndex++}${cast}`);
        values.push(value);
      };

      if (normalizedProjectUuid !== undefined && normalizedProjectUuid !== existing.project_uuid) {
        pushUpdate('project_uuid', normalizedProjectUuid, '::uuid');
      }
      if (counteragentUuid !== undefined && counteragentUuid !== existing.counteragent_uuid) {
        pushUpdate('counteragent_uuid', counteragentUuid, '::uuid');
      }
      if (financialCodeUuid !== undefined && financialCodeUuid !== existing.financial_code_uuid) {
        pushUpdate('financial_code_uuid', financialCodeUuid, '::uuid');
      }
      if (normalizedJobUuid !== undefined && normalizedJobUuid !== existing.job_uuid) {
        pushUpdate('job_uuid', normalizedJobUuid, '::uuid');
      }
      if (incomeTax !== undefined && incomeTax !== existing.income_tax) {
        pushUpdate('income_tax', incomeTax, '::boolean');
      }
      if (currencyUuid !== undefined && currencyUuid !== existing.currency_uuid) {
        pushUpdate('currency_uuid', currencyUuid, '::uuid');
      }
      if (
        normalizedInsiderUuid !== undefined &&
        normalizedInsiderUuid.toLowerCase() !== String(existing.insider_uuid || '').toLowerCase()
      ) {
        pushUpdate('insider_uuid', normalizedInsiderUuid, '::uuid');
      }
      if (normalizedPaymentId !== undefined && normalizedPaymentId !== existing.payment_id) {
        pushUpdate('payment_id', normalizedPaymentId);
      }
      if (normalizedAccrualSource !== undefined && normalizedAccrualSource !== existing.accrual_source) {
        pushUpdate('accrual_source', normalizedAccrualSource);
      }
      if (includeLabel && normalizedLabel !== undefined && normalizedLabel !== existing.label) {
        pushUpdate('label', normalizedLabel);
      }
      if (isActive !== undefined && isActive !== existing.is_active) {
        pushUpdate('is_active', isActive, '::boolean');
      }
      if (isRecurring !== undefined && Boolean(isRecurring) !== Boolean(existing.is_recurring)) {
        pushUpdate('is_recurring', Boolean(isRecurring), '::boolean');
      }

      return { updates, values, paramIndex };
    };
    let updatePayload = buildUpdate(true);

    if (updatePayload.updates.length === 0) {
      return NextResponse.json({ success: true, message: 'No changes to apply' });
    }

    updatePayload.updates.push('updated_at = NOW()');
    updatePayload.values.push(BigInt(id));

    try {
      await prisma.$executeRawUnsafe(
        `UPDATE payments SET ${updatePayload.updates.join(', ')} WHERE id = $${updatePayload.paramIndex}`,
        ...updatePayload.values
      );
    } catch (error: any) {
      const message = String(error?.message || '').toLowerCase();
      if (message.includes('label') && message.includes('column')) {
        updatePayload = buildUpdate(false);
        if (updatePayload.updates.length === 0) {
          return NextResponse.json({ success: true, message: 'No changes to apply' });
        }
        updatePayload.updates.push('updated_at = NOW()');
        updatePayload.values.push(BigInt(id));
        await prisma.$executeRawUnsafe(
          `UPDATE payments SET ${updatePayload.updates.join(', ')} WHERE id = $${updatePayload.paramIndex}`,
          ...updatePayload.values
        );
      } else {
        throw error;
      }
    }

    // Auto-bind job_projects if both job_uuid and project_uuid are set.
    // Insider is derived strictly from project insider.
    if (nextJobUuid && nextProjectUuid) {
      try {
        await enforceJobInsiderFromProject(nextJobUuid, nextProjectUuid);
      } catch (bindError: any) {
        return NextResponse.json(
          { error: `Job/project insider conflict: ${bindError?.message || 'Unable to bind job to project'}` },
          { status: 409 }
        );
      }
    }

    // Only reparse bank transactions when fields that affect matching actually changed:
    // payment_id, counteragent, financial code, currency, or project.
    const bindingFieldChanged =
      (normalizedPaymentId !== undefined && normalizedPaymentId !== existing.payment_id) ||
      (counteragentUuid !== undefined && counteragentUuid !== existing.counteragent_uuid) ||
      (financialCodeUuid !== undefined && financialCodeUuid !== existing.financial_code_uuid) ||
      (currencyUuid !== undefined && currencyUuid !== existing.currency_uuid) ||
      (normalizedProjectUuid !== undefined && normalizedProjectUuid !== existing.project_uuid);

    if (bindingFieldChanged) {
      const paymentIdToReparse = normalizedPaymentId ?? existing.payment_id;
      if (paymentIdToReparse) {
        await reparseByPaymentId(paymentIdToReparse);
      }
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error updating payment:', error);
    return NextResponse.json(
      { error: 'Failed to update payment' },
      { status: 500 }
    );
  }
}

