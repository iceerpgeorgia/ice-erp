'use client';

import { ProjectJobs } from '@/components/projects/project-jobs';

export default function ProjectJobsPage({ params }: { params: { projectUuid: string } }) {
  return <ProjectJobs projectUuid={params.projectUuid} />;
}
