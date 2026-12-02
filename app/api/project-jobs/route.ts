import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, isAuthError } from '@/lib/auth-guard';
import { JobDraftSchema } from '@/lib/project-jobs/job-draft';
import { createAndAttachJobs, detachJob, listProjectJobs, loadProjectHeader } from '@/lib/project-jobs/store';
import { z } from 'zod/v4';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CreateBodySchema = z.object({
  projectUuid: z.string(),
  jobs: z.array(JobDraftSchema).min(1).max(200),
});

/** GET ?projectUuid= — the project and the jobs attached to it. */
export async function GET(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  const projectUuid = new URL(req.url).searchParams.get('projectUuid') || '';
  if (!UUID.test(projectUuid)) return NextResponse.json({ error: 'Invalid projectUuid' }, { status: 400 });
  try {
    const project = await loadProjectHeader(projectUuid);
    if (!project) return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    const jobs = await listProjectJobs(projectUuid);
    return NextResponse.json({ project, jobs });
  } catch (error) {
    console.error('GET /api/project-jobs error:', error);
    return NextResponse.json({ error: 'Failed to load the project jobs' }, { status: 500 });
  }
}

/** POST { projectUuid, jobs[] } — creates the jobs under the project's insider and attaches them. */
export async function POST(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  const parsed = CreateBodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success || !UUID.test(parsed.data.projectUuid)) {
    return NextResponse.json({ error: 'projectUuid and at least one job (with a name) are required' }, { status: 400 });
  }
  const { projectUuid, jobs } = parsed.data;
  if (jobs.some((j) => !j.job_name.trim())) {
    return NextResponse.json({ error: 'Every job needs a name' }, { status: 400 });
  }
  try {
    const jobUuids = await createAndAttachJobs(projectUuid, jobs);
    return NextResponse.json({ created: jobUuids.length, jobUuids });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to add the jobs';
    const status = /must be set|not found/i.test(message) ? 409 : 500;
    if (status === 500) console.error('POST /api/project-jobs error:', error);
    return NextResponse.json({ error: message }, { status });
  }
}

/** DELETE ?projectUuid=&jobUuid= — detaches the job from the project (the job itself stays). */
export async function DELETE(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  const { searchParams } = new URL(req.url);
  const projectUuid = searchParams.get('projectUuid') || '';
  const jobUuid = searchParams.get('jobUuid') || '';
  if (!UUID.test(projectUuid) || !UUID.test(jobUuid)) {
    return NextResponse.json({ error: 'projectUuid and jobUuid are required' }, { status: 400 });
  }
  try {
    const result = await detachJob(projectUuid, jobUuid);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 409 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('DELETE /api/project-jobs error:', error);
    return NextResponse.json({ error: 'Failed to detach the job' }, { status: 500 });
  }
}
