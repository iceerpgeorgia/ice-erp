import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, isAuthError } from '@/lib/auth-guard';
import { LIST_ADMIN_ROLES, createMailingList, listMailingLists, listSelectableUsers } from '@/lib/mailing-lists';

export const dynamic = 'force-dynamic';

const isAdmin = (user: any) => LIST_ADMIN_ROLES.includes(String(user?.role));

// GET: lists with members. Any signed-in user may read the lists (the Payments Report send dialog);
// admins also get `users`, the authorized users that can be added as members.
export async function GET() {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  try {
    const lists = await listMailingLists();
    if (!isAdmin(auth.user)) {
      return NextResponse.json({
        data: lists.filter((l) => l.isActive).map((l) => ({ uuid: l.uuid, name: l.name, description: l.description, memberCount: l.members.length })),
      });
    }
    return NextResponse.json({ data: lists, users: await listSelectableUsers() });
  } catch (err: any) {
    console.error('[mailing-lists] GET error', err);
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}

// POST { name, description? }: admins create a list.
export async function POST(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  if (!isAdmin(auth.user)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const name = String(body?.name ?? '').trim().slice(0, 100);
  if (!name) return NextResponse.json({ error: 'name is required' }, { status: 400 });
  const description = typeof body?.description === 'string' && body.description.trim() ? body.description.trim().slice(0, 500) : null;
  try {
    const uuid = await createMailingList({ name, description }, auth.user.email ?? null);
    return NextResponse.json({ uuid }, { status: 201 });
  } catch (err: any) {
    // Unique name: Postgres 23505 ("Key (name)=(…) already exists").
    if (/23505|already exists|mailing_lists_name_key/.test(String(err?.message))) {
      return NextResponse.json({ error: 'A list with this name already exists' }, { status: 409 });
    }
    console.error('[mailing-lists] POST error', err);
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}
