import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { DEFAULT_LOCALE, isLocale } from '@/lib/i18n/dictionary';
import { getOverrides, getUserLocale, LOCALE_COOKIE, setUserLocale } from '@/lib/i18n/server';

export const dynamic = 'force-dynamic';

const cookieOptions = { path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' as const };

// GET: the signed-in user's language (Georgian by default) and the admins' text corrections.
export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string } | undefined)?.id ?? null;
  const cookieLocale = req.cookies.get(LOCALE_COOKIE)?.value;
  const locale = userId ? await getUserLocale(userId) : isLocale(cookieLocale) ? cookieLocale : DEFAULT_LOCALE;
  const res = NextResponse.json({ locale, overrides: await getOverrides() });
  res.cookies.set(LOCALE_COOKIE, locale, cookieOptions);
  return res;
}

// PATCH { locale: 'ka' | 'en' }: switch language; saved on the user (all devices) and in a cookie.
export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const locale = body?.locale;
  if (!isLocale(locale)) return NextResponse.json({ error: 'locale must be ka or en' }, { status: 400 });
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string } | undefined)?.id ?? null;
  if (userId) {
    try {
      await setUserLocale(userId, locale);
    } catch (err: any) {
      return NextResponse.json({ error: err?.message || 'Failed to save the language' }, { status: 500 });
    }
  }
  const res = NextResponse.json({ locale });
  res.cookies.set(LOCALE_COOKIE, locale, cookieOptions);
  return res;
}
