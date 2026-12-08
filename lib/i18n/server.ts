import { prisma } from '@/lib/prisma';
import { DEFAULT_LOCALE, isLocale, type Locale } from './dictionary';

export { LOCALE_COOKIE } from './dictionary';
export const I18N_ADMIN_ROLES = ['admin', 'system_admin'];

/** A user's saved language (Georgian when not set or unknown). */
export async function getUserLocale(userId: string | null | undefined): Promise<Locale> {
  if (!userId) return DEFAULT_LOCALE;
  try {
    const rows = await prisma.$queryRawUnsafe<Array<{ locale: string | null }>>(
      `SELECT locale FROM "User" WHERE id = $1`,
      userId
    );
    const value = rows[0]?.locale;
    return isLocale(value) ? value : DEFAULT_LOCALE;
  } catch {
    // Column missing before the migration is applied: default language.
    return DEFAULT_LOCALE;
  }
}

export async function setUserLocale(userId: string, locale: Locale): Promise<void> {
  await prisma.$executeRawUnsafe(`UPDATE "User" SET locale = $2 WHERE id = $1`, userId, locale);
}

export type Overrides = Record<string, Partial<Record<Locale, string>>>;

/** Admins' corrections from the Glossary page, by key and language. */
export async function getOverrides(): Promise<Overrides> {
  try {
    const rows = await prisma.$queryRawUnsafe<Array<{ key: string; locale: string; text: string }>>(
      `SELECT key, locale, text FROM i18n_overrides`
    );
    const out: Overrides = {};
    for (const r of rows) {
      if (!isLocale(r.locale)) continue;
      (out[r.key] ||= {})[r.locale] = r.text;
    }
    return out;
  } catch {
    return {};
  }
}

export async function setOverride(key: string, locale: Locale, text: string | null, by: string | null) {
  if (text === null) {
    await prisma.$executeRawUnsafe(`DELETE FROM i18n_overrides WHERE key = $1 AND locale = $2`, key, locale);
    return;
  }
  await prisma.$executeRawUnsafe(
    `INSERT INTO i18n_overrides (key, locale, text, updated_by, updated_at) VALUES ($1, $2, $3, $4, now())
     ON CONFLICT (key, locale) DO UPDATE SET text = EXCLUDED.text, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    key,
    locale,
    text,
    by
  );
}
