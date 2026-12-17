import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma, withRetry } from '@/lib/prisma';
import { getJobLiftCertInfo } from '@/lib/attachments';
import { v4 as uuid } from 'uuid';

function toDateKey(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  if (typeof value === 'string') {
    const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
    if (match) return match[1];
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().split('T')[0];
}

/** Emission refused: some lifts are paid more than their selling price. */
class OverpaidError extends Error {
  constructor(readonly jobs: Array<{ job_name: string | null; selling_price: string; paid: string }>) {
    super('overpaid');
  }
  response() {
    const list = this.jobs.map((j) => {
      const price = Number(j.selling_price);
      const paid = Number(j.paid);
      return `${j.job_name ?? '?'}: paid ${paid.toFixed(2)} of ${price.toFixed(2)} (${((paid / price) * 100).toFixed(6)}%)`;
    });
    return NextResponse.json(
      {
        error: `Cannot emit: ${list.length} lift(s) are paid more than their selling price (Paid % over 100). Correct their job distributions first. ${list.join('; ')}`,
        overpaid_jobs: this.jobs,
      },
      { status: 409 },
    );
  }
}

function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

/**
 * GET /api/handovers/emit?projectUuid=
 * The lifts of the project whose handover was emitted: { jobs: [{ job_uuid, emission_date }] }.
 */
export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const projectUuid = req.nextUrl.searchParams.get('projectUuid') ?? '';
  if (!isUuid(projectUuid)) {
    return NextResponse.json({ error: 'projectUuid is required' }, { status: 400 });
  }
  try {
    const jobs = await withRetry(() =>
      prisma.$queryRawUnsafe<Array<{ job_uuid: string; emission_date: Date }>>(
        `SELECT job_uuid::text AS job_uuid, max(created_at) AS emission_date
         FROM handover_emission_jobs WHERE project_uuid = $1::uuid GROUP BY job_uuid`,
        projectUuid,
      ),
    );
    return NextResponse.json({ jobs });
  } catch (error) {
    console.error('[Handovers Emit] GET', error);
    return NextResponse.json({ error: 'Failed to load emitted jobs' }, { status: 500 });
  }
}

/**
 * POST /api/handovers/emit
 * Emit (finalize) the handover of a project's certified lifts and lock their non-emitted distributions.
 *
 * - A lift needs a certificate date. It does not need payments: a lift without distributions is emitted
 *   once; a lift with distributions can be emitted again whenever it has new, non-emitted ones.
 * - Each call creates one handover_emissions record, with one handover_emission_jobs row per lift.
 * - All emissions remain in the audit trail permanently.
 *
 * Request body: { projectUuid: string, certDate?: string, certDates?: string[], jobUuids?: string[] }
 * Response: { success: true, emission: {...}, emitted_jobs: number, emitted_count: number, records: [...] }
 */
export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const { projectUuid, certDate, certDates, jobUuids } = body;

    if (!projectUuid) {
      return NextResponse.json(
        { error: 'projectUuid is required' },
        { status: 400 }
      );
    }

    const requestedDates = Array.from(
      new Set(
        [
          ...(Array.isArray(certDates) ? certDates : []),
          ...(typeof certDate === 'string' && certDate ? [certDate] : []),
        ]
          .map((value) => (typeof value === 'string' ? value.trim() : ''))
          .filter(Boolean),
      ),
    );

    const requestedJobUuids = Array.from(
      new Set(
        (Array.isArray(jobUuids) ? jobUuids : [])
          .map((value) => (typeof value === 'string' ? value.trim() : ''))
          .filter(Boolean),
      ),
    );

    if (requestedDates.some((value) => !isIsoDate(value))) {
      return NextResponse.json(
        { error: 'certDates must use YYYY-MM-DD format' },
        { status: 400 },
      );
    }

    if (requestedJobUuids.some((value) => !isUuid(value))) {
      return NextResponse.json(
        { error: 'jobUuids must be valid UUID strings' },
        { status: 400 },
      );
    }

    if (!isUuid(projectUuid)) {
      return NextResponse.json({ error: 'projectUuid must be a valid UUID' }, { status: 400 });
    }

    // Only lifts of this project, and only those with a certificate (on one of the chosen dates).
    const boundJobs = await prisma.$queryRawUnsafe<Array<{ job_uuid: string }>>(
      `SELECT job_uuid::text AS job_uuid FROM job_projects WHERE project_uuid = $1::uuid`,
      projectUuid,
    );
    const requestedJobs = new Set(requestedJobUuids.map((value) => value.toLowerCase()));
    const candidateJobUuids = boundJobs
      .map((row) => row.job_uuid)
      .filter((jobUuid) => requestedJobs.size === 0 || requestedJobs.has(jobUuid));
    const liftInfo = await getJobLiftCertInfo(candidateJobUuids);
    const certDateByJob = new Map<string, string>();
    for (const jobUuid of candidateJobUuids) {
      const dateKey = toDateKey(liftInfo[jobUuid]?.date ?? null);
      if (dateKey && (requestedDates.length === 0 || requestedDates.includes(dateKey))) {
        certDateByJob.set(jobUuid, dateKey);
      }
    }
    if (certDateByJob.size === 0) {
      return NextResponse.json({ error: 'No selected job has a certificate on the selected date(s)' }, { status: 400 });
    }

    const userEmail = session.user.email;
    const emissionUuid = uuid();
    const emissionDate = new Date();

    const outcome = await prisma.$transaction(
      async (tx) => {
        // Two people emitting the same project wait for each other, so nothing is emitted twice.
        await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext($1))`, `handover-emit:${projectUuid}`);

        const certifiedJobUuids = Array.from(certDateByJob.keys());
        const records = await tx.payments_jobs.findMany({
          where: { project_uuid: projectUuid, emission_uuid: null, job_uuid: { in: certifiedJobUuids } },
        });
        const alreadyEmitted = new Set(
          [
            ...(await tx.handover_emission_jobs.findMany({
              where: { project_uuid: projectUuid, job_uuid: { in: certifiedJobUuids } },
              select: { job_uuid: true },
            })),
            ...(await tx.payments_jobs.findMany({
              where: { project_uuid: projectUuid, emission_uuid: { not: null }, job_uuid: { in: certifiedJobUuids } },
              select: { job_uuid: true },
            })),
          ].map((row) => row.job_uuid),
        );
        const withNewDistributions = new Set(records.map((row) => row.job_uuid));
        const emittedJobUuids = certifiedJobUuids.filter(
          (jobUuid) => withNewDistributions.has(jobUuid) || !alreadyEmitted.has(jobUuid),
        );
        if (emittedJobUuids.length === 0) return null;

        // A lift paid more than its selling price (Paid % > 100) cannot be handed over: fix its distributions first.
        const overpaid = await tx.$queryRawUnsafe<Array<{ job_name: string | null; selling_price: string; paid: string }>>(
          `SELECT j.job_name, j.selling_price::text AS selling_price, sum(pj.amount)::text AS paid
             FROM jobs j JOIN payments_jobs pj ON pj.job_uuid = j.job_uuid AND pj.project_uuid = $1::uuid
            WHERE j.job_uuid = ANY($2::uuid[]) AND j.selling_price > 0
            GROUP BY j.job_uuid, j.job_name, j.selling_price
           HAVING sum(pj.amount) > j.selling_price + 0.005
            ORDER BY j.job_name`,
          projectUuid,
          emittedJobUuids,
        );
        if (overpaid.length > 0) throw new OverpaidError(overpaid);

        const emission = await tx.handover_emissions.create({
          data: {
            uuid: emissionUuid,
            created_by: userEmail,
            description:
              requestedDates.length > 0
                ? `Handover emission for project ${projectUuid} (cert dates: ${requestedDates.join(', ')})`
                : `Handover emission for project ${projectUuid}`,
          },
        });
        await tx.handover_emission_jobs.createMany({
          data: emittedJobUuids.map((jobUuid) => ({
            emission_uuid: emissionUuid,
            job_uuid: jobUuid,
            project_uuid: projectUuid,
            cert_date: new Date(`${certDateByJob.get(jobUuid)}T00:00:00.000Z`),
            created_at: emissionDate,
          })),
        });
        const updated = await tx.payments_jobs.updateMany({
          where: { uuid: { in: records.map((row) => row.uuid) }, emission_uuid: null },
          data: { emission_uuid: emissionUuid, emission_date: emissionDate, updated_by: userEmail },
        });
        return { emission, emittedJobUuids, records, count: updated.count };
      },
      { timeout: 30000, maxWait: 10000 },
    ).catch((error) => {
      if (error instanceof OverpaidError) return error;
      throw error;
    });

    if (outcome instanceof OverpaidError) return outcome.response();
    if (!outcome) {
      return NextResponse.json({ error: 'The handover of the selected job(s) was already emitted' }, { status: 409 });
    }

    const { emission } = outcome;
    return NextResponse.json(
      {
        success: true,
        emission: {
          uuid: emission.uuid,
          created_at: emission.created_at,
          created_by: emission.created_by,
        },
        cert_dates: requestedDates,
        selected_job_count: requestedJobUuids.length,
        emitted_jobs: outcome.emittedJobUuids.length,
        emitted_count: outcome.count,
        records: outcome.records.map(r => ({
          uuid: r.uuid,
          payment_uuid: r.payment_uuid,
          job_uuid: r.job_uuid,
          project_uuid: r.project_uuid,
          amount: r.amount,
          allocation_type: r.allocation_type,
        })),
      },
      { status: 200 }
    );
  } catch (error) {
    console.error('[Handovers Emit]', error);
    return NextResponse.json(
      { error: 'Failed to emit handover' },
      { status: 500 }
    );
  }
}
