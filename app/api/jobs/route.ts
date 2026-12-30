import { NextRequest, NextResponse } from 'next/server';
import { prisma, withRetry } from '@/lib/prisma';
import { resolveInsiderSelection, sqlUuidInList } from '@/lib/insider-selection';
import { requireAuth, isAuthError } from '@/lib/auth-guard';

async function resolveSingleInsiderFromProjects(projectUuids: string[]): Promise<{ insiderUuid: string } | { error: string; status: number }> {
  const coverage = await prisma.$queryRawUnsafe<Array<{ project_count: bigint }>>(
    `SELECT COUNT(*)::bigint AS project_count
     FROM projects
     WHERE project_uuid = ANY($1::uuid[])`,
    projectUuids
  );

  if (Number(coverage[0]?.project_count ?? 0) !== projectUuids.length) {
    return { error: 'One or more projects were not found', status: 400 };
  }

  const rows = await prisma.$queryRawUnsafe<Array<{ insider_uuid: string | null }>>(
    `SELECT DISTINCT insider_uuid::text AS insider_uuid
     FROM projects
     WHERE project_uuid = ANY($1::uuid[])`,
    projectUuids
  );

  const insiders = Array.from(new Set(rows.map((r) => (r.insider_uuid || '').trim()).filter(Boolean)));
  if (insiders.length !== 1) {
    return {
      error: 'Selected projects must belong to exactly one insider. A job insider is derived strictly from project insider.',
      status: 409,
    };
  }

  return { insiderUuid: insiders[0] };
}

// GET all jobs with project info from job_projects junction table
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const projectUuid = searchParams.get('projectUuid') || searchParams.get('project_uuid');

    // If projectUuid provided, return jobs linked to that project via job_projects.
    // Insider filter is intentionally NOT applied here — the project itself is the
    // scoping context, and the Add-Ledger dropdown must show every job that has
    // been bound to the selected project regardless of which insider(s) are
    // currently active in the user's cookie selection.
    if (projectUuid) {
      console.log('[GET /api/jobs] Fetching jobs for project:', projectUuid);
      await prisma.$executeRawUnsafe(
        `UPDATE jobs j
         SET insider_uuid = p.insider_uuid,
             updated_at = CURRENT_TIMESTAMP
         FROM job_projects jp
         INNER JOIN projects p ON p.project_uuid = jp.project_uuid
         WHERE jp.project_uuid = $1::uuid
           AND jp.job_uuid = j.job_uuid
           AND j.insider_uuid IS DISTINCT FROM p.insider_uuid
           AND NOT EXISTS (
             SELECT 1
             FROM job_projects jp_other
             INNER JOIN projects p_other ON p_other.project_uuid = jp_other.project_uuid
             WHERE jp_other.job_uuid = j.job_uuid
               AND COALESCE(p_other.insider_uuid::text, '') <> COALESCE(p.insider_uuid::text, '')
           )`,
        projectUuid
      );

      const jobs = await withRetry(() => prisma.$queryRawUnsafe(`
        SELECT 
          j.id,
          j.job_uuid,
          j.job_name,
          j.floors,
          j.weight,
          j.is_ff,
          j.factory_no,
          j.selling_price,
          j.service_state,
          j.brand_uuid,
          p.insider_uuid as project_insider_uuid,
          COALESCE(insider_ca.insider_name, insider_ca.counteragent, insider_ca.name, p.insider_uuid::text) as project_insider_name,
          b.name as brand_name,
          CONCAT(
            j.job_name,
            ' | ',
            COALESCE(b.name, 'No Brand'),
            ' | ',
            j.floors,
            ' | ',
            j.weight,
            CASE WHEN j.is_ff THEN ' | FF' ELSE '' END
          ) as job_display
        FROM jobs j
        INNER JOIN job_projects jp ON jp.job_uuid = j.job_uuid
        LEFT JOIN brands b ON j.brand_uuid = b.uuid
        LEFT JOIN projects p ON jp.project_uuid = p.project_uuid
        LEFT JOIN counteragents insider_ca ON p.insider_uuid = insider_ca.counteragent_uuid
        WHERE jp.project_uuid = $1::uuid
          AND j.is_active = true
        ORDER BY j.job_name ASC
      `, projectUuid));

      const serialized = (jobs as any[]).map((job: any) => ({
        id: Number(job.id),
        jobUuid: job.job_uuid,
        jobName: job.job_name,
        floors: job.floors,
        weight: job.weight,
        isFf: job.is_ff,
        factoryNo: job.factory_no,
        sellingPrice: job.selling_price !== null && job.selling_price !== undefined ? Number(job.selling_price) : null,
        serviceState: job.service_state || 'Active',
        brandUuid: job.brand_uuid,
        brandName: job.brand_name,
        jobDisplay: job.job_display,
        insiderUuid: job.project_insider_uuid || null,
        insiderName: job.project_insider_name || null,
      }));

      return NextResponse.json(serialized);
    }

    const selection = await resolveInsiderSelection(req);
    const insider = selection.primaryInsider;
    const insiderUuidListSql = sqlUuidInList(selection.selectedUuids);

    // Self-heal: if a job is bound only to projects of one insider, force jobs.insider_uuid to that insider.
    await prisma.$executeRawUnsafe(`
      UPDATE jobs j
      SET insider_uuid = src.insider_uuid,
          updated_at = CURRENT_TIMESTAMP
      FROM (
        SELECT jp.job_uuid, MIN(p.insider_uuid::text)::uuid as insider_uuid
        FROM job_projects jp
        INNER JOIN projects p ON p.project_uuid = jp.project_uuid
        GROUP BY jp.job_uuid
        HAVING COUNT(DISTINCT p.insider_uuid) = 1
      ) src
      WHERE src.job_uuid = j.job_uuid
        AND j.insider_uuid IS DISTINCT FROM src.insider_uuid
    `);

    // Full listing: one row per job-project binding
    const jobs = await withRetry(() => prisma.$queryRawUnsafe(`
      SELECT 
        j.id,
        j.job_uuid,
        j.job_name,
        j.floors,
        j.weight,
        j.is_ff,
        j.factory_no,
        j.selling_price,
        j.service_state,
        j.brand_uuid,
        j.is_active,
        j.created_at,
        j.updated_at,
        j.insider_uuid as job_insider_uuid,
        b.name as brand_name,
        jp.project_uuid as bound_project_uuid,
        p.insider_uuid as bound_project_insider_uuid,
        COALESCE(insider_ca.insider_name, insider_ca.counteragent, insider_ca.name, p.insider_uuid::text) as bound_project_insider_name,
        p.project_index as bound_project_index,
        p.project_name as bound_project_name,
        -- Computed job_index using this row's project
        CONCAT(
          COALESCE(p.project_name, '-'),
          ' | ',
          j.job_name,
          ' | ',
          COALESCE(b.name, '-'),
          ' | ',
          COALESCE(j.floors::text, '-'),
          ' Floors',
          ' | ',
          COALESCE(j.weight::text, '-'),
          ' kg',
          ' | ',
          CASE WHEN j.is_ff THEN 'FF' ELSE 'NOT FF' END
        ) as job_index,
        -- Total number of project bindings for this job
        (SELECT count(*) FROM job_projects jp2 WHERE jp2.job_uuid = j.job_uuid) as binding_count
      FROM jobs j
      INNER JOIN job_projects jp ON jp.job_uuid = j.job_uuid
      LEFT JOIN projects p ON jp.project_uuid = p.project_uuid
      LEFT JOIN brands b ON j.brand_uuid = b.uuid
      LEFT JOIN counteragents insider_ca ON p.insider_uuid = insider_ca.counteragent_uuid
      WHERE p.insider_uuid IN (${insiderUuidListSql})
        AND j.is_active = true
      ORDER BY j.created_at DESC, p.project_index ASC
    `));

    const serialized = (jobs as any[]).map((job: any, idx: number) => ({
      id: Number(job.id),
      jobUuid: job.job_uuid,
      jobName: job.job_name,
      floors: job.floors,
      weight: job.weight,
      isFf: job.is_ff,
      factoryNo: job.factory_no,
      sellingPrice: job.selling_price !== null && job.selling_price !== undefined ? Number(job.selling_price) : null,
      serviceState: job.service_state || 'Active',
      brandUuid: job.brand_uuid,
      brandName: job.brand_name,
      jobIndex: job.job_index,
      projectUuid: job.bound_project_uuid,
      projectIndex: job.bound_project_index || '-',
      projectName: job.bound_project_name || '-',
      bindingCount: Number(job.binding_count),
      is_active: job.is_active,
      createdAt: job.created_at,
      updatedAt: job.updated_at,
      insider_uuid: job.bound_project_insider_uuid ?? job.job_insider_uuid ?? insider?.insiderUuid ?? null,
      insider_name: job.bound_project_insider_name ?? insider?.insiderName ?? null,
      _rowKey: `${job.job_uuid}_${job.bound_project_uuid || idx}`,
    }));

    return NextResponse.json(serialized);
  } catch (error: any) {
    console.error('GET /api/jobs error:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to fetch jobs' },
      { status: 500 }
    );
  }
}

// POST - Create a single job row + link to projects via job_projects
export async function POST(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  try {
    const body = await req.json();
    const { projectUuid, projectUuids, jobName, floors, weight, isFf, brandUuid, factoryNo, factory_no, sellingPrice, serviceState } = body;

    const normalizedFactoryNo = String(factoryNo ?? factory_no ?? '').trim() || null;
    const normalizedSellingPrice = sellingPrice !== undefined && sellingPrice !== null && sellingPrice !== '' ? Number(sellingPrice) : null;

    const targetProjectUuids: string[] = Array.isArray(projectUuids)
      ? projectUuids.filter((item) => typeof item === 'string' && item.trim().length > 0)
      : (projectUuid ? [projectUuid] : []);

    if (targetProjectUuids.length === 0 || !jobName || isFf === undefined) {
      return NextResponse.json(
        { error: 'Missing required fields' },
        { status: 400 }
      );
    }

    const insiderResolution = await resolveSingleInsiderFromProjects(targetProjectUuids);
    if ('error' in insiderResolution) {
      return NextResponse.json({ error: insiderResolution.error }, { status: insiderResolution.status });
    }
    const effectiveInsiderUuid = insiderResolution.insiderUuid;

    // Check if job with same name already exists for this insider+brand+project
    // Job names (L0001, L0002...) are per-project, so we must also check
    // that an existing job is already bound to one of the target projects
    const existing = await prisma.$queryRawUnsafe(`
      SELECT j.id, j.job_uuid
      FROM jobs j
      INNER JOIN job_projects jp ON jp.job_uuid = j.job_uuid
      WHERE lower(j.job_name) = lower($1)
        AND j.insider_uuid = $2::uuid
        AND COALESCE(j.brand_uuid::text, '') = COALESCE($3::text, '')
        AND j.is_active = true
        AND jp.project_uuid = ANY($4::uuid[])
      LIMIT 1
    `, jobName, effectiveInsiderUuid, brandUuid || '', targetProjectUuids) as any[];

    let jobId: number;
    let jobUuidValue: string;

    if (existing.length > 0) {
      // Job already exists for this project - just add any extra project bindings
      jobId = Number(existing[0].id);
      jobUuidValue = existing[0].job_uuid;
    } else {
      // Create single job row (no project_uuid on jobs table)
      const result = await prisma.$queryRaw`
        INSERT INTO jobs (job_name, floors, weight, is_ff, factory_no, selling_price, service_state, brand_uuid, insider_uuid)
        VALUES (${jobName}, ${floors ?? null}, ${weight ?? null}, ${isFf}, ${normalizedFactoryNo}, ${normalizedSellingPrice}, ${serviceState || 'Active'}, ${brandUuid}::uuid, ${effectiveInsiderUuid}::uuid)
        RETURNING id, job_uuid
      ` as any[];

      const row = result[0];
      jobId = Number(row.id);
      jobUuidValue = row.job_uuid;
    }

    // Insert project links into job_projects
    let linkedCount = 0;
    for (const projUuid of targetProjectUuids) {
      await prisma.$executeRawUnsafe(
        `INSERT INTO job_projects (job_uuid, project_uuid) VALUES ($1::uuid, $2::uuid) ON CONFLICT (job_uuid, project_uuid) DO NOTHING`,
        jobUuidValue, projUuid
      );
      linkedCount++;
    }

    return NextResponse.json({
      created: [{ id: jobId, job_uuid: jobUuidValue }],
      linkedProjects: linkedCount,
      createdCount: existing.length > 0 ? 0 : 1,
    });
  } catch (error: any) {
    console.error('POST /api/jobs error:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to create job' },
      { status: 500 }
    );
  }
}

// PUT - Update job parameters + sync job_projects bindings
export async function PUT(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  try {
    const body = await req.json();
    const { id, projectUuid, projectUuids, jobName, floors, weight, isFf, brandUuid, factoryNo, factory_no, sellingPrice, serviceState, jobUuids, bulkUpdate } = body;

    // Handle bulk service state update
    if (bulkUpdate && Array.isArray(jobUuids) && jobUuids.length > 0) {
      await prisma.$executeRawUnsafe(`
        UPDATE jobs
        SET 
          service_state = $1,
          updated_at = CURRENT_TIMESTAMP
        WHERE job_uuid = ANY($2::uuid[])
      `, serviceState || 'Active', jobUuids);
      return NextResponse.json({ success: true });
    }

    // Handle single job update
    const normalizedFactoryNo = String(factoryNo ?? factory_no ?? '').trim() || null;
    const normalizedSellingPrice = sellingPrice !== undefined && sellingPrice !== null && sellingPrice !== '' ? Number(sellingPrice) : null;

    const targetProjectUuids: string[] = Array.isArray(projectUuids)
      ? projectUuids.filter((item) => typeof item === 'string' && item.trim().length > 0)
      : (projectUuid ? [projectUuid] : []);

    if (!id) {
      return NextResponse.json(
        { error: 'Job ID is required' },
        { status: 400 }
      );
    }

    if (targetProjectUuids.length === 0) {
      return NextResponse.json(
        { error: 'At least one project is required' },
        { status: 400 }
      );
    }

    const insiderResolution = await resolveSingleInsiderFromProjects(targetProjectUuids);
    if ('error' in insiderResolution) {
      return NextResponse.json({ error: insiderResolution.error }, { status: insiderResolution.status });
    }
    const effectiveInsiderUuid = insiderResolution.insiderUuid;

    // Get the current job's UUID
    const currentJob = await prisma.$queryRaw`
      SELECT job_uuid FROM jobs WHERE id = ${id} LIMIT 1
    ` as any[];
    if (currentJob.length === 0) {
      return NextResponse.json({ error: 'Job not found' }, { status: 404 });
    }
    const jobUuidValue = currentJob[0].job_uuid;

    // A job whose handover was emitted in a project stays attached to it. Checked before anything is saved.
    const emittedElsewhere = await prisma.handover_emission_jobs.count({
      where: { job_uuid: jobUuidValue, project_uuid: { notIn: targetProjectUuids } },
    });
    if (emittedElsewhere > 0) {
      return NextResponse.json(
        { error: 'The handover of this job was already emitted in a project you are removing, so it cannot be detached from it.' },
        { status: 409 }
      );
    }

    // Update job parameters (no project_uuid on jobs table)
    await prisma.$queryRaw`
      UPDATE jobs
      SET 
        job_name = ${jobName},
        floors = ${floors ?? null},
        weight = ${weight ?? null},
        is_ff = ${isFf},
        factory_no = ${normalizedFactoryNo},
        selling_price = ${normalizedSellingPrice},
        service_state = ${serviceState || 'Active'},
        brand_uuid = ${brandUuid}::uuid,
        insider_uuid = ${effectiveInsiderUuid}::uuid,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ${id}
    `;

    // Sync job_projects: only remove bindings not in the new set, add new ones
    // This avoids deleting bindings that have active payments
    const currentBindings = await prisma.$queryRawUnsafe(
      `SELECT project_uuid::text FROM job_projects WHERE job_uuid = $1::uuid`,
      jobUuidValue
    ) as any[];
    const currentSet = new Set(currentBindings.map((b: any) => b.project_uuid));
    const targetSet = new Set(targetProjectUuids);

    // Remove bindings no longer in the target set
    for (const cur of currentSet) {
      if (!targetSet.has(cur)) {
        await prisma.$executeRawUnsafe(
          `DELETE FROM job_projects WHERE job_uuid = $1::uuid AND project_uuid = $2::uuid`,
          jobUuidValue, cur
        );
      }
    }
    // Add new bindings
    for (const projUuid of targetProjectUuids) {
      if (!currentSet.has(projUuid)) {
        await prisma.$executeRawUnsafe(
          `INSERT INTO job_projects (job_uuid, project_uuid) VALUES ($1::uuid, $2::uuid) ON CONFLICT (job_uuid, project_uuid) DO NOTHING`,
          jobUuidValue, projUuid
        );
      }
    }

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('PUT /api/jobs error:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to update job' },
      { status: 500 }
    );
  }
}

// DELETE - Soft delete job + clean up job_projects
export async function DELETE(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json(
        { error: 'Job ID is required' },
        { status: 400 }
      );
    }

    // Get job_uuid before deactivating
    const job = await prisma.$queryRaw`
      SELECT job_uuid FROM jobs WHERE id = ${id} LIMIT 1
    ` as any[];

    if (job.length === 0) {
      return NextResponse.json({ error: 'Job not found' }, { status: 404 });
    }

    // Check if any active payments reference this job
    const linkedPayments = await prisma.$queryRawUnsafe(
      `SELECT count(*) as cnt FROM payments WHERE job_uuid = $1::uuid AND is_active = true`,
      job[0].job_uuid
    ) as any[];
    if (Number(linkedPayments[0].cnt) > 0) {
      return NextResponse.json(
        { error: `Cannot delete this job — it has ${Number(linkedPayments[0].cnt)} active payment(s) linked to it. Remove or reassign the payments first.` },
        { status: 409 }
      );
    }

    const emitted = await prisma.handover_emission_jobs.count({ where: { job_uuid: job[0].job_uuid } });
    if (emitted > 0) {
      return NextResponse.json(
        { error: 'The handover of this job was already emitted, so the job cannot be deleted.' },
        { status: 409 }
      );
    }

    await prisma.$queryRaw`
      UPDATE jobs
      SET is_active = false, updated_at = CURRENT_TIMESTAMP
      WHERE id = ${id}
    `;

    // Clean up job_projects entries
    if (job.length > 0) {
      await prisma.$executeRawUnsafe(
        `DELETE FROM job_projects WHERE job_uuid = $1::uuid`,
        job[0].job_uuid
      );
    }

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('DELETE /api/jobs error:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to delete job' },
      { status: 500 }
    );
  }
}

// PATCH - Bulk add projects to multiple jobs
export async function PATCH(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  try {
    const body = await req.json();
    const { jobUuids, projectUuids } = body;

    if (!Array.isArray(jobUuids) || jobUuids.length === 0) {
      return NextResponse.json({ error: 'jobUuids array is required' }, { status: 400 });
    }
    if (!Array.isArray(projectUuids) || projectUuids.length === 0) {
      return NextResponse.json({ error: 'projectUuids array is required' }, { status: 400 });
    }

    const projectInsiderResolution = await resolveSingleInsiderFromProjects(projectUuids);
    if ('error' in projectInsiderResolution) {
      return NextResponse.json({ error: projectInsiderResolution.error }, { status: projectInsiderResolution.status });
    }
    const projectInsiderUuid = projectInsiderResolution.insiderUuid;

    for (const jobUuid of jobUuids) {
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
        return NextResponse.json(
          { error: `Job ${jobUuid} is already bound to project(s) of another insider. Unify project insiders first.` },
          { status: 409 }
        );
      }
    }

    let inserted = 0;
    for (const jobUuid of jobUuids) {
      for (const projUuid of projectUuids) {
        const result = await prisma.$executeRawUnsafe(
          `INSERT INTO job_projects (job_uuid, project_uuid) VALUES ($1::uuid, $2::uuid) ON CONFLICT (job_uuid, project_uuid) DO NOTHING`,
          jobUuid, projUuid
        );
        inserted += result;
      }
      await prisma.$executeRawUnsafe(
        `UPDATE jobs SET insider_uuid = $1::uuid, updated_at = CURRENT_TIMESTAMP WHERE job_uuid = $2::uuid`,
        projectInsiderUuid,
        jobUuid
      );
    }

    return NextResponse.json({ success: true, inserted, total: jobUuids.length * projectUuids.length });
  } catch (error: any) {
    console.error('PATCH /api/jobs error:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to bulk bind projects' },
      { status: 500 }
    );
  }
}
