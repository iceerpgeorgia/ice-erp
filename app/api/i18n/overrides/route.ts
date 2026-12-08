import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, isAuthError } from '@/lib/auth-guard';
import { DICTIONARY, isLocale, isMessageKey } from '@/lib/i18n/dictionary';
import { getOverrides, I18N_ADMIN_ROLES, setOverride } from '@/lib/i18n/server';

export const dynamic = 'force-dynamic';

// GET: every text with its built-in Georgian / English and any admin correction (Glossary page).
export async function GET() {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  const overrides = await getOverrides();
  const rows = Object.entries(DICTIONARY).map(([key, e]) => ({
    key,
    term: Boolean((e as { term?: boolean }).term),
    ka: e.ka,
    en: e.en,
    kaOverride: overrides[key]?.ka ?? null,
    enOverride: overrides[key]?.en ?? null,
  }));
  const role = (auth.user as { role?: string }).role ?? '';
  return NextResponse.json({ rows, canEdit: I18N_ADMIN_ROLES.includes(role) });
}

// PUT { key, locale, text } — text null or equal to the built-in text removes the correction. Admins only.
export async function PUT(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  const role = (auth.user as { role?: string }).role ?? '';
  if (!I18N_ADMIN_ROLES.includes(role)) return NextResponse.json({ error: 'Admins only' }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const { key, locale } = body ?? {};
  if (typeof key !== 'string' || !isMessageKey(key)) return NextResponse.json({ error: 'Unknown key' }, { status: 400 });
  if (!isLocale(locale)) return NextResponse.json({ error: 'locale must be ka or en' }, { status: 400 });
  const raw = typeof body.text === 'string' ? body.text.trim() : null;
  const text = raw && raw !== DICTIONARY[key][locale] ? raw.slice(0, 2000) : null;
  await setOverride(key, locale, text, (auth.user as { email?: string }).email ?? null);
  return NextResponse.json({ key, locale, text });
}
