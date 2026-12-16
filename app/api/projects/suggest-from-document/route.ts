import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, isAuthError } from '@/lib/auth-guard';
import { documentKind, MAX_DOCUMENT_BYTES } from '@/lib/project-jobs/parse-document';
import { suggestProjectFromDocument } from '@/lib/projects/document-suggest';

export const maxDuration = 120;

/**
 * POST multipart { file } — reads an invoice, contract or offer with Claude Haiku and returns the fields
 * it suggests for a new project (Add Project → Fill from document). Nothing is saved here.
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
    return NextResponse.json(await suggestProjectFromDocument(buffer, file.name));
  } catch (error) {
    console.error('POST /api/projects/suggest-from-document error:', error);
    const message = error instanceof Error ? error.message : 'The document could not be read';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
