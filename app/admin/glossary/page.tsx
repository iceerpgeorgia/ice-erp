'use client';

// Glossary (admin): every text of the app in Georgian and English. Admins correct a translation in
// place; the correction is stored in i18n_overrides and shows for everyone at once. Bilingual app, 2026-12-03.

import { useEffect, useMemo, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { useT, lt } from '@/lib/i18n/client';
import { appAlert } from '@/components/app-dialogs';

type Row = { key: string; term: boolean; ka: string; en: string; kaOverride: string | null; enOverride: string | null };

function Cell({ row, locale, canEdit, onSaved }: { row: Row; locale: 'ka' | 'en'; canEdit: boolean; onSaved: (text: string | null) => void }) {
  const t = useT();
  const builtIn = row[locale];
  const override = locale === 'ka' ? row.kaOverride : row.enOverride;
  const [value, setValue] = useState(override ?? builtIn);
  const [saving, setSaving] = useState(false);
  useEffect(() => setValue(override ?? builtIn), [override, builtIn]);

  const save = async (text: string | null) => {
    setSaving(true);
    try {
      const res = await fetch('/api/i18n/overrides', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: row.key, locale, text }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error || 'Failed to save');
      onSaved(body.text ?? null);
    } catch (err) {
      await appAlert(err instanceof Error ? err.message : String(err), { title: t('common.error') });
    } finally {
      setSaving(false);
    }
  };

  if (!canEdit) return <span className={override ? 'font-medium' : ''}>{override ?? builtIn}</span>;
  const dirty = value.trim() !== (override ?? builtIn);
  return (
    <div className="space-y-1">
      <Input
        value={value}
        lang={locale}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && dirty) void save(value);
        }}
        className={`h-8 text-sm ${override ? 'border-amber-400' : ''}`}
      />
      <div className="flex items-center gap-2 text-xs">
        {dirty && (
          <Button size="sm" className="h-6 px-2 text-xs" disabled={saving} onClick={() => void save(value)}>
            {saving ? t('common.saving') : t('common.save')}
          </Button>
        )}
        {override && (
          <>
            <span className="text-amber-700">{t('glossary.changed')}</span>
            <button type="button" className="text-blue-600 hover:underline" disabled={saving} onClick={() => void save(null)}>
              {t('glossary.reset')}
            </button>
            <span className="truncate text-muted-foreground" title={builtIn}>
              ({builtIn})
            </span>
          </>
        )}
      </div>
    </div>
  );
}

export default function GlossaryPage() {
  const t = useT();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [search, setSearch] = useState('');
  const [onlyTerms, setOnlyTerms] = useState(false);

  useEffect(() => {
    fetch('/api/i18n/overrides')
      .then((r) => r.json())
      .then((body) => {
        setRows(body.rows ?? []);
        setCanEdit(Boolean(body.canEdit));
      })
      .catch(() => setRows([]));
  }, []);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (rows ?? [])
      .filter((r) => !onlyTerms || r.term)
      .filter((r) => !q || [r.key, r.ka, r.en, r.kaOverride ?? '', r.enOverride ?? ''].some((v) => v.toLowerCase().includes(q)))
      .sort((a, b) => Number(b.term) - Number(a.term));
  }, [rows, search, onlyTerms]);

  const update = (key: string, locale: 'ka' | 'en', text: string | null) =>
    setRows((prev) => (prev ?? []).map((r) => (r.key === key ? { ...r, [locale === 'ka' ? 'kaOverride' : 'enOverride']: text } : r)));

  return (
    <div className="space-y-4 p-4">
      <div>
        <h1 className="text-lg font-semibold">{t('glossary.title')}</h1>
        <p className="text-sm text-muted-foreground">{t('glossary.intro')}</p>
        {!canEdit && rows && <p className="mt-1 text-sm text-amber-700">{t('glossary.adminsOnly')}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <Input className="h-8 w-72" placeholder={t('common.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={onlyTerms} onCheckedChange={(v) => setOnlyTerms(Boolean(v))} />
          {t('glossary.onlyTerms')}
        </label>
        <span className="text-xs text-muted-foreground">{rows ? `${shown.length} / ${rows.length}` : t('common.loading')}</span>
      </div>
      <div className="overflow-auto rounded border">
        <table className="w-full table-fixed text-sm">
          <colgroup>
            <col className="w-[24%]" />
            <col className="w-[38%]" />
            <col className="w-[38%]" />
          </colgroup>
          <thead className="bg-muted/50 text-left text-xs uppercase text-muted-foreground">
            <tr>
              <th className="px-3 py-2">{t('glossary.key')}</th>
              <th className="px-3 py-2">{t('glossary.georgian')}</th>
              <th className="px-3 py-2">{t('glossary.english')}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.key} className="border-t align-top">
                <td className="break-all px-3 py-2 font-mono text-xs text-muted-foreground">
                  {r.key}
                  {r.term && <span className="ml-1 rounded bg-blue-100 px-1 text-[10px] text-blue-800">{lt('term')}</span>}
                </td>
                <td className="px-3 py-2">
                  <Cell row={r} locale="ka" canEdit={canEdit} onSaved={(text) => update(r.key, 'ka', text)} />
                </td>
                <td className="px-3 py-2">
                  <Cell row={r} locale="en" canEdit={canEdit} onSaved={(text) => update(r.key, 'en', text)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
