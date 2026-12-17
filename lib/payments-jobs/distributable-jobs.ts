import { prisma } from '@/lib/prisma';

// The jobs a project's income payments are distributed across: active jobs with a selling price that
// are bound to the project in job_projects, the same jobs the Handovers jobs table shows. The old
// jobs.project_uuid column is not read: it is empty on every job attached on the Project Jobs page, and
// detaching a job removes only its job_projects row.
export async function loadDistributableJobs(projectUuid: string) {
  const bound = await prisma.job_projects.findMany({
    where: { project_uuid: projectUuid },
    select: { job_uuid: true },
  });
  if (bound.length === 0) return [];

  return prisma.jobs.findMany({
    where: {
      job_uuid: { in: bound.map((b) => b.job_uuid) },
      is_active: true,
      selling_price: { not: null, gt: 0 },
    },
    select: { job_uuid: true, job_name: true, selling_price: true },
    orderBy: { job_name: 'asc' },
  });
}
