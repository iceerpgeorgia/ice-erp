import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth, isAuthError } from '@/lib/auth-guard';
import { findOnJob, findOnProject, type AttachedFile } from '@/lib/handovers/existing-certificate';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const FILE_COLUMNS = `a.uuid::text AS "attachmentUuid", a.file_name AS "fileName", a.file_size_bytes AS "fileSizeBytes",
  a.document_type_uuid::text AS "documentTypeUuid", a.document_no AS "documentNo"`;

/**
 * POST /api/jobs/attachments/reuse
 * Called by certificate auto-attach before uploading a file. Answers:
 * - exists: the lift already has this certificate, nothing to do
 * - linked: the project had the same file with no lift; it was linked to the lift
 * - none:   upload it
 */
export async function POST(request: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  try {
    const { jobUuid, projectUuid, documentTypeUuid, documentNo, fileName, fileSizeBytes } = await request.json();
    if (![jobUuid, projectUuid, documentTypeUuid].every((v) => UUID_REGEX.test(String(v ?? ''))) || !fileName) {
      return NextResponse.json(
        { error: 'jobUuid, projectUuid, documentTypeUuid and fileName are required' },
        { status: 400 },
      );
    }
    const file = { fileName: String(fileName), fileSizeBytes: Number(fileSizeBytes), documentTypeUuid, documentNo };
    const userId = (auth as any)?.user?.id ?? null;

    const result = await prisma.$transaction(async (tx) => {
      // One request per lift at a time, so two runs cannot both link the same file.
      await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext($1))`, `job-certificate:${jobUuid}`);

      const onJob = await tx.$queryRawUnsafe<AttachedFile[]>(
        `SELECT ${FILE_COLUMNS} FROM attachment_links l JOIN attachments a ON a.uuid = l.attachment_uuid
          WHERE l.owner_table = 'jobs' AND l.owner_uuid = $1::uuid AND a.is_active = true`,
        jobUuid,
      );
      if (findOnJob(onJob, file)) return 'exists';

      const onProject = await tx.$queryRawUnsafe<AttachedFile[]>(
        `SELECT ${FILE_COLUMNS} FROM attachment_links l JOIN attachments a ON a.uuid = l.attachment_uuid
          WHERE l.owner_table = 'projects' AND l.owner_uuid = $1::uuid AND a.is_active = true
            AND NOT EXISTS (SELECT 1 FROM attachment_links j WHERE j.attachment_uuid = a.uuid AND j.owner_table = 'jobs')
          ORDER BY a.created_at DESC`,
        projectUuid,
      );
      const copy = findOnProject(onProject, file);
      if (!copy) return 'none';

      await tx.$executeRawUnsafe(
        `INSERT INTO attachment_links (uuid, attachment_uuid, owner_table, owner_uuid, owner_field, is_primary, created_by_user_id, created_at, updated_at)
         VALUES (gen_random_uuid(), $1::uuid, 'jobs', $2::uuid, NULL, false, $3, NOW(), NOW())`,
        copy.attachmentUuid,
        jobUuid,
        userId,
      );
      return 'linked';
    });

    return NextResponse.json({ result });
  } catch (error: any) {
    console.error('Error checking existing job attachment:', error);
    return NextResponse.json({ error: error?.message || 'Failed to check existing attachments' }, { status: 500 });
  }
}
