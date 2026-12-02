import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, isAuthError } from '@/lib/auth-guard';
import { LIST_ADMIN_ROLES } from '@/lib/mailing-lists';
import { deleteTemplate, loadTemplate, saveTemplate, validateLines, withIncomeFlags, type ForecastLine } from '@/lib/forecasts/store';

export const dynamic = 'force-dynamic';

const isUuid = (v: string) => /^[0-9a-f-]{36}$/i.test(v);
const isAdmin = (user: unknown) => LIST_ADMIN_ROLES.includes(String((user as any)?.role));

// GET: a template with its rows.
export async function GET(_req: NextRequest, { params }: { params: { uuid: string } }) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  if (!isUuid(params.uuid)) return NextResponse.json({ error: 'Invalid template' }, { status: 400 });
  try {
    const t = await loadTemplate(params.uuid);
    if (!t) return NextResponse.json({ error: 'Template not found' }, { status: 404 });
    return NextResponse.json({ ...t, canEdit: isAdmin(auth.user) });
  } catch (err: any) {
    console.error('[forecasts/templates/uuid] GET error', err);
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}

// PUT (admins): { name?, lines } renames and/or replaces the rows. Values and factors are not stored.
export async function PUT(req: NextRequest, { params }: { params: { uuid: string } }) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  if (!isAdmin(auth.user)) return NextResponse.json({ error: 'Only admins can change templates' }, { status: 403 });
  if (!isUuid(params.uuid)) return NextResponse.json({ error: 'Invalid template' }, { status: 400 });
  const body = await req.json().catch(() => ({}));
  const name = body?.name === undefined ? null : String(body.name).trim();
  if (name !== null && !name) return NextResponse.json({ error: 'Give the template a name' }, { status: 400 });
  const lines: ForecastLine[] = await withIncomeFlags(Array.isArray(body?.lines) ? body.lines : []);
  const problem = validateLines(lines);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  try {
    await saveTemplate(params.uuid, lines, name, (auth.user as any)?.email ?? null);
    return NextResponse.json(await loadTemplate(params.uuid));
  } catch (err: any) {
    console.error('[forecasts/templates/uuid] PUT error', err);
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}

// DELETE (admins): hides the template; forecasts made from it keep their rows and its name.
export async function DELETE(_req: NextRequest, { params }: { params: { uuid: string } }) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  if (!isAdmin(auth.user)) return NextResponse.json({ error: 'Only admins can delete templates' }, { status: 403 });
  if (!isUuid(params.uuid)) return NextResponse.json({ error: 'Invalid template' }, { status: 400 });
  try {
    await deleteTemplate(params.uuid);
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    console.error('[forecasts/templates/uuid] DELETE error', err);
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}
