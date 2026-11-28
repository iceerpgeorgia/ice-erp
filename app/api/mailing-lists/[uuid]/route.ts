import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, isAuthError } from '@/lib/auth-guard';
import { LIST_ADMIN_ROLES, deleteMailingList, isUuid, updateMailingList } from '@/lib/mailing-lists';

export const dynamic = 'force-dynamic';

const guard = async () => {
  const auth = await requireAuth();
  if (isAuthError(auth)) return { error: auth };
  if (!LIST_ADMIN_ROLES.includes(String((auth.user as any).role))) {
    return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
  }
  return { auth };
};

// PATCH { name?, description?, isActive?, memberIds? }: admins edit a list; memberIds replaces the members.
export async function PATCH(req: NextRequest, { params }: { params: { uuid: string } }) {
  const { auth, error } = await guard();
  if (error) return error;
  if (!isUuid(params.uuid)) return NextResponse.json({ error: 'Invalid list' }, { status: 400 });
  const body = await req.json().catch(() => ({}));
  const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 100) : undefined;
  if (name === '') return NextResponse.json({ error: 'name cannot be empty' }, { status: 400 });
  try {
    const ok = await updateMailingList(
      params.uuid,
      {
        name,
        description: body?.description === undefined ? undefined : body.description ? String(body.description).trim().slice(0, 500) : null,
        isActive: typeof body?.isActive === 'boolean' ? body.isActive : undefined,
        memberIds: Array.isArray(body?.memberIds) ? body.memberIds.map(String) : undefined,
      },
      auth!.user.email ?? null
    );
    if (!ok) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    // Unique name: Postgres 23505 ("Key (name)=(…) already exists").
    if (/23505|already exists|mailing_lists_name_key/.test(String(err?.message))) {
      return NextResponse.json({ error: 'A list with this name already exists' }, { status: 409 });
    }
    console.error('[mailing-lists] PATCH error', err);
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}

// DELETE: admins delete a list (automatic emails using it then go to nobody until another list is chosen).
export async function DELETE(_req: NextRequest, { params }: { params: { uuid: string } }) {
  const { error } = await guard();
  if (error) return error;
  if (!isUuid(params.uuid)) return NextResponse.json({ error: 'Invalid list' }, { status: 400 });
  const ok = await deleteMailingList(params.uuid);
  return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'Not found' }, { status: 404 });
}
