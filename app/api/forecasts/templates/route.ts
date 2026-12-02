import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, isAuthError } from '@/lib/auth-guard';
import { LIST_ADMIN_ROLES } from '@/lib/mailing-lists';
import { createTemplate, listTemplates } from '@/lib/forecasts/store';
import { loadFinancialCodeOptions } from '@/lib/forecasts/options';

export const dynamic = 'force-dynamic';

// GET: the named templates a forecast can be made from, the financial codes for the matrix, and
// whether this user may change templates. POST (admins): a new, blank template with a name.
export async function GET() {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  try {
    return NextResponse.json({
      data: await listTemplates(),
      financialCodes: await loadFinancialCodeOptions(),
      canEdit: LIST_ADMIN_ROLES.includes(String((auth.user as any)?.role)),
    });
  } catch (err: any) {
    console.error('[forecasts/templates] GET error', err);
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  if (!LIST_ADMIN_ROLES.includes(String((auth.user as any)?.role))) {
    return NextResponse.json({ error: 'Only admins can add templates' }, { status: 403 });
  }
  const body = await req.json().catch(() => ({}));
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  if (!name) return NextResponse.json({ error: 'Give the template a name' }, { status: 400 });
  try {
    const uuid = await createTemplate(name, (auth.user as any)?.email ?? null);
    return NextResponse.json({ uuid }, { status: 201 });
  } catch (err: any) {
    console.error('[forecasts/templates] POST error', err);
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}
