'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ALL_TEXTS, DEFAULT_LOCALE, DICTIONARY, isLocale, isTextKey, LOCALE_COOKIE, type Locale, type MessageKey } from './dictionary';

type Overrides = Record<string, Partial<Record<Locale, string>>>;
type Vars = Record<string, string | number>;

type I18nContextValue = {
  locale: Locale;
  setLocale: (locale: Locale) => Promise<void>;
  t: (key: MessageKey, vars?: Vars) => string;
  /** For keys built at runtime (e.g. `nav.${route}`): the fallback when the key is not in the dictionary. */
  tx: (key: string, fallback: string, vars?: Vars) => string;
};

const fill = (text: string, vars?: Vars) =>
  vars ? text.replace(/\{(\w+)\}/g, (m, name) => (name in vars ? String(vars[name]) : m)) : text;

function translate(key: string, locale: Locale, overrides: Overrides): string | null {
  const own = overrides[key]?.[locale];
  if (own) return own;
  if (isTextKey(key)) return ALL_TEXTS[key][locale];
  return null;
}

// Used outside React (e.g. by the shared dialogs) and before the provider mounts.
let current: { locale: Locale; overrides: Overrides } = { locale: DEFAULT_LOCALE, overrides: {} };
/**
 * An English UI text in the user's language (lib/i18n/ui-texts.ts); usable anywhere in client code,
 * also outside components (messages, callbacks). `{name}` placeholders are filled from `vars`.
 * Switching the language reloads the page, so these texts follow it.
 */
export function lt(en: string, vars?: Record<string, unknown>): string {
  return fill(translate(`ui.${en}`, current.locale, current.overrides) ?? en, vars as Vars | undefined);
}

/**
 * For labels kept in data (option lists, menus, tabs: `{opt.label}`): a string is translated like
 * lt(), falling back to the grid column names (col.*); anything else (a number, an element) is
 * returned as it is. The data itself stays English, since labels are often lookup keys too.
 */
export function ltx<V>(value: V): V | string {
  if (typeof value !== 'string' || !value) return value;
  return (
    translate(`ui.${value}`, current.locale, current.overrides) ??
    translate(`col.${value}`, current.locale, current.overrides) ??
    value
  );
}

/** The English plural "s" (`{n} job{n !== 1 ? plS() : ''}`): empty in Georgian, where a noun after a number stays singular. */
export function plS(): string {
  return current.locale === 'en' ? 's' : '';
}

export function tStatic(key: MessageKey, vars?: Vars): string {
  return fill(translate(key, current.locale, current.overrides) ?? key, vars);
}

const I18nContext = createContext<I18nContextValue>({
  locale: DEFAULT_LOCALE,
  setLocale: async () => {},
  t: (key, vars) => fill(DICTIONARY[key][DEFAULT_LOCALE], vars),
  tx: (key, fallback, vars) => fill(translate(key, DEFAULT_LOCALE, {}) ?? fallback, vars),
});

export function I18nProvider({ initialLocale, children }: { initialLocale: Locale; children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale);
  const [overrides, setOverrides] = useState<Overrides>({});
  // Set during render (not only in an effect) so lt() in the children of this render, on the server
  // and in the browser, already uses this language.
  current = { locale, overrides };

  // The user's saved language (database) wins over the cookie the page was rendered with.
  useEffect(() => {
    let cancelled = false;
    fetch('/api/i18n')
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => {
        if (cancelled || !body) return;
        if (isLocale(body.locale)) setLocaleState(body.locale);
        if (body.overrides && typeof body.overrides === 'object') setOverrides(body.overrides);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    current = { locale, overrides };
    document.documentElement.lang = locale;
  }, [locale, overrides]);

  const setLocale = useCallback(async (next: Locale) => {
    setLocaleState(next);
    // Also set here: the next page load paints in this language even if the request below fails.
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    await fetch('/api/i18n', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ locale: next }),
    }).catch(() => {});
    // Texts printed with lt() are read once per render of their component: reload so all follow.
    window.location.reload();
  }, []);

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale,
      t: (key, vars) => fill(translate(key, locale, overrides) ?? key, vars),
      tx: (key, fallback, vars) => fill(translate(key, locale, overrides) ?? fallback, vars),
    }),
    [locale, overrides, setLocale]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export const useI18n = () => useContext(I18nContext);
export const useT = () => useContext(I18nContext).t;

/**
 * Grid column names: `colLabel(col.label)` gives the name in the user's language
 * (lib/i18n/columns.ts, keyed by the English name; unknown names stay as they are).
 */
export function useColumnLabel() {
  const { tx } = useContext(I18nContext);
  return useCallback((label: string) => tx(`col.${label}`, label), [tx]);
}

/** A grid column name in the user's language (for JSX: `<ColumnName label={col.label} />`). */
export function ColumnName({ label }: { label: string }) {
  return <>{useColumnLabel()(label)}</>;
}

/** A dictionary text in the user's language, for places without a hook (`<T k="toolbar.columns" />`). */
export function T({ k, vars }: { k: MessageKey; vars?: Vars }) {
  return <>{useT()(k, vars)}</>;
}

/** An English UI text (ui-texts.ts) for server components, which cannot call lt(): <LT en="Save" />. */
export function LT({ en }: { en: string }) {
  useI18n(); // re-render with the provider's language
  return <>{lt(en)}</>;
}
