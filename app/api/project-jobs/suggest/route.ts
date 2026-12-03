import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, isAuthError } from '@/lib/auth-guard';
import { documentKind, MAX_DOCUMENT_BYTES, parseProjectDocument } from '@/lib/project-jobs/parse-document';
import { listBrands } from '@/lib/project-jobs/store';

export const maxDuration = 120;

/**
 * POST multipart { file } — reads a quotation, offer, invoice or specification and returns the jobs it
 * suggests. Nothing is saved here; the person confirms the suggestions and POSTs them to /api/project-jobs.
 */
export async function POST(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'Choose a document to read' }, { status: 400 });
  if (file.size === 0) return NextResponse.json({ error: 'The file is empty' }, { status: 400 });
  if (file.size > MAX_DOCUMENT_BYTES) return NextResponse.json({ error: 'The file is larger than 15 MB' }, { status: 413 });
  if (!documentKind(file.name)) {
    return NextResponse.json({ error: 'Use a PDF, an image (PNG, JPG, WEBP), a Word (.docx), an Excel file or a CSV file' }, { status: 415 });
  }
  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const result = await parseProjectDocument(buffer, file.name, await listBrands());
    return NextResponse.json(result);
  } catch (error) {
    console.error('POST /api/project-jobs/suggest error:', error);
    const message = error instanceof Error ? error.message : 'The document could not be read';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
