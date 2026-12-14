import { prisma, withRetry } from '@/lib/prisma';
import { JOB_DRAFT_COLUMNS, type BrandOption, type JobDraft } from './job-draft';

// Jobs attached to a project (job_projects). Jobs take the insider of their project (AGENTS.md:
// Jobs Insider Derivation Rule), so a new job gets the project's insider.

export type ProjectJobRow = {
  jobUuid: string;
  jobName: string;
  factoryNo: string | null;
  model: string | null;
  brandUuid: string | null;
  brandName: string | null;
  floors: number | null;
  stops: number | null;
  doors: number | null;
  speedMs: number | null;
  sellingPrice: number | null;
  factoryCost: number | null;
  serviceState: string | null;
  isActive: boolean;
  /** Distributions of this job's payments to this project (detaching is blocked while any exist). */
  distributionCount: number;
};

export type ProjectHeader = { projectUuid: string; projectName: string; insiderUuid: string | null };

const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null);

export async function loadProjectHeader(projectUuid: string): Promise<ProjectHeader | null> {
  const [row] = await withRetry(() =>
    prisma.$queryRawUnsafe<any[]>(
      `SELECT project_uuid::text AS project_uuid, project_name, insider_uuid::text AS insider_uuid FROM projects WHERE project_uuid = $1::uuid`,
      projectUuid
    )
  );
  if (!row) return null;
  return { projectUuid: row.project_uuid, projectName: row.project_name, insiderUuid: row.insider_uuid ?? null };
}

export async function listProjectJobs(projectUuid: string): Promise<ProjectJobRow[]> {
  const rows = await withRetry(() =>
    prisma.$queryRawUnsafe<any[]>(
      `SELECT j.job_uuid::text AS job_uuid, j.job_name, j.factory_no, j.model, j.brand_uuid::text AS brand_uuid, b.name AS brand_name, j.floors, j.stops, j.doors,
              j.speed_ms::float8 AS speed_ms, j.selling_price::float8 AS selling_price, j.factory_cost::float8 AS factory_cost,
              j.service_state::text AS service_state, j.is_active,
              (SELECT count(*) FROM payments_jobs pj WHERE pj.job_uuid = j.job_uuid AND pj.project_uuid = jp.project_uuid) AS distribution_count
         FROM job_projects jp
         JOIN jobs j ON j.job_uuid = jp.job_uuid
         LEFT JOIN brands b ON b.uuid = j.brand_uuid
        WHERE jp.project_uuid = $1::uuid
        ORDER BY j.job_name, j.id`,
      projectUuid
    )
  );
  return rows.map((r) => ({
    jobUuid: r.job_uuid,
    jobName: r.job_name,
    factoryNo: r.factory_no ?? null,
    model: r.model ?? null,
    brandUuid: r.brand_uuid ?? null,
    brandName: r.brand_name ?? null,
    floors: num(r.floors),
    stops: num(r.stops),
    doors: num(r.doors),
    speedMs: num(r.speed_ms),
    sellingPrice: num(r.selling_price),
    factoryCost: num(r.factory_cost),
    serviceState: r.service_state ?? null,
    isActive: !!r.is_active,
    distributionCount: Number(r.distribution_count ?? 0),
  }));
}

/** Active brands, by name (the Brands list), for choosing a job's brand. */
export async function listBrands(): Promise<BrandOption[]> {
  const rows = await withRetry(() =>
    prisma.$queryRawUnsafe<Array<{ uuid: string; name: string }>>(
      `SELECT uuid::text AS uuid, name FROM brands WHERE is_active = true ORDER BY lower(name)`
    )
  );
  return rows.filter((r) => r.name?.trim());
}

/** Creates jobs under the project's insider and attaches each to the project. Returns the new job UUIDs. */
export async function createAndAttachJobs(projectUuid: string, drafts: JobDraft[]): Promise<string[]> {
  return prisma.$transaction(async (tx) => {
    const [project] = await tx.$queryRawUnsafe<Array<{ insider_uuid: string | null }>>(
      `SELECT insider_uuid::text AS insider_uuid FROM projects WHERE project_uuid = $1::uuid`,
      projectUuid
    );
    if (!project) throw new Error('Project not found');
    if (!project.insider_uuid) throw new Error('Project insider must be set before adding jobs.');

    const brandUuids = [...new Set(drafts.map((d) => d.brand_uuid).filter((u): u is string => !!u))];
    if (brandUuids.length) {
      const found = await tx.$queryRawUnsafe<Array<{ uuid: string }>>(
        `SELECT uuid::text AS uuid FROM brands WHERE uuid = ANY($1::uuid[])`,
        brandUuids
      );
      if (found.length !== brandUuids.length) throw new Error('Brand not found; choose it again from the list.');
    }

    const uuids: string[] = [];
    for (const draft of drafts) {
      const columns = ['job_name', 'insider_uuid', 'is_ff', 'is_active', 'service_state'];
      const values: unknown[] = [draft.job_name.trim(), project.insider_uuid, false, true, 'Active'];
      for (const c of JOB_DRAFT_COLUMNS) {
        const raw = draft[c.key as keyof JobDraft];
        let value: unknown = null;
        if (c.text) value = typeof raw === 'string' && raw.trim() ? raw.trim() : null;
        else if (typeof raw === 'number' && Number.isFinite(raw)) value = c.integer ? Math.round(raw) : raw;
        columns.push(c.key);
        values.push(value);
      }
      columns.push('brand_uuid');
      values.push(draft.brand_uuid || null);
      const placeholders = values.map((_, i) => (i === 1 || i === values.length - 1 ? `$${i + 1}::uuid` : `$${i + 1}`));
      const [job] = await tx.$queryRawUnsafe<Array<{ job_uuid: string }>>(
        `INSERT INTO jobs (${columns.join(', ')}) VALUES (${placeholders.join(', ')}) RETURNING job_uuid::text AS job_uuid`,
        ...values
      );
      await tx.$executeRawUnsafe(
        `INSERT INTO job_projects (job_uuid, project_uuid) VALUES ($1::uuid, $2::uuid) ON CONFLICT DO NOTHING`,
        job.job_uuid,
        projectUuid
      );
      uuids.push(job.job_uuid);
    }
    return uuids;
  });
}

/** Removes the job from the project. Refused while the job has payment distributions to this project, or its handover was emitted. */
export async function detachJob(projectUuid: string, jobUuid: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const [used] = await withRetry(() =>
    prisma.$queryRawUnsafe<Array<{ n: bigint }>>(
      `SELECT count(*) AS n FROM payments_jobs WHERE job_uuid = $1::uuid AND project_uuid = $2::uuid`,
      jobUuid,
      projectUuid
    )
  );
  if (Number(used?.n ?? 0) > 0) {
    return { ok: false, error: 'This job already has payment distributions in this project. Remove them on the Handovers page first.' };
  }
  const [emitted] = await withRetry(() =>
    prisma.$queryRawUnsafe<Array<{ n: bigint }>>(
      `SELECT count(*) AS n FROM handover_emission_jobs WHERE job_uuid = $1::uuid AND project_uuid = $2::uuid`,
      jobUuid,
      projectUuid
    )
  );
  if (Number(emitted?.n ?? 0) > 0) {
    return { ok: false, error: 'The handover of this job was already emitted in this project, so it cannot be detached.' };
  }
  await withRetry(() =>
    prisma.$executeRawUnsafe(`DELETE FROM job_projects WHERE job_uuid = $1::uuid AND project_uuid = $2::uuid`, jobUuid, projectUuid)
  );
  return { ok: true };
}
