import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, isAuthError } from '@/lib/auth-guard';
import { EMAIL_TYPES, LIST_ADMIN_ROLES, getEmailTypeAssignments, isEmailType, isUuid, setEmailTypeList } from '@/lib/mailing-lists';

export const dynamic = 'force-dynamic';

// GET: each automatic email and the list it goes to. PUT { type, listUuid | null }: change it. Admins only.
export async function GET() {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  if (!LIST_ADMIN_ROLES.includes(String((auth.user as any).role))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const assignments = await getEmailTypeAssignments();
  return NextResponse.json({ data: EMAIL_TYPES.map((t) => ({ ...t, listUuid: assignments[t.type] ?? null })) });
}

export async function PUT(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  if (!LIST_ADMIN_ROLES.includes(String((auth.user as any).role))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const type = String(body?.type ?? '');
  const listUuid = body?.listUuid ?? null;
  if (!isEmailType(type)) return NextResponse.json({ error: 'Unknown email type' }, { status: 400 });
  if (listUuid !== null && !isUuid(listUuid)) return NextResponse.json({ error: 'Invalid list' }, { status: 400 });
  await setEmailTypeList(type, listUuid, auth.user.email ?? null);
  return NextResponse.json({ ok: true });
}
