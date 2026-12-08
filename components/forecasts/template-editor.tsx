'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Loader2, Plus, Save, Trash2 } from 'lucide-react';
import type { ForecastLine } from '@/lib/forecasts/store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { LinesEditor, type FinancialCodeOption } from './shared';
import { lt } from '@/lib/i18n/client';

type TemplateRow = { uuid: string; name: string; lineCount: number };

export function TemplateEditor() {
  const [templates, setTemplates] = useState<TemplateRow[] | null>(null);
  const [codes, setCodes] = useState<FinancialCodeOption[]>([]);
  const [canEdit, setCanEdit] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [lines, setLines] = useState<ForecastLine[] | null>(null);
  const [saved, setSaved] = useState<string>('');
  const [newName, setNewName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadList = async () => {
    const r = await fetch('/api/forecasts/templates');
    const b = await r.json();
    if (!r.ok) throw new Error(b?.error || 'Failed to load templates');
    setTemplates(b.data);
    setCodes(b.financialCodes || []);
    setCanEdit(!!b.canEdit);
    return b.data as TemplateRow[];
  };

  const openTemplate = async (uuid: string) => {
    setError(null);
    setNotice(null);
    const r = await fetch(`/api/forecasts/templates/${uuid}`);
    const b = await r.json();
    if (!r.ok) throw new Error(b?.error || 'Failed to load the template');
    setSelected(uuid);
    setName(b.name);
    setLines(b.lines);
    setSaved(JSON.stringify({ name: b.name, lines: b.lines }));
    setCanEdit(!!b.canEdit || canEdit);
  };

  useEffect(() => {
    loadList()
      .then((list) => (list.length ? openTemplate(list[0].uuid) : null))
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load templates'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const dirty = useMemo(() => lines !== null && JSON.stringify({ name, lines }) !== saved, [name, lines, saved]);

  const save = async () => {
    if (!selected || !lines) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const r = await fetch(`/api/forecasts/templates/${selected}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, lines }),
      });
      const b = await r.json();
      if (!r.ok) throw new Error(b?.error || 'Failed to save');
      setLines(b.lines);
      setName(b.name);
      setSaved(JSON.stringify({ name: b.name, lines: b.lines }));
      await loadList();
      setNotice('Saved. New forecasts can be made from this template; forecasts already made keep their own copy.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save');
    } finally {
      setBusy(false);
    }
  };

  const createTemplate = async () => {
    const n = (newName || '').trim();
    if (!n) return;
    setBusy(true);
    setError(null);
    try {
      const r = await fetch('/api/forecasts/templates', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: n }) });
      const b = await r.json();
      if (!r.ok) throw new Error(b?.error || 'Failed to add the template');
      setNewName(null);
      await loadList();
      await openTemplate(b.uuid);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to add the template');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!selected || !confirm(lt('Delete the template "{v0}"? Forecasts made from it keep their rows.', { v0: name }))) return;
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`/api/forecasts/templates/${selected}`, { method: 'DELETE' });
      const b = await r.json();
      if (!r.ok) throw new Error(b?.error || 'Failed to delete the template');
      setSelected(null);
      setLines(null);
      const list = await loadList();
      if (list.length) await openTemplate(list[0].uuid);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to delete the template');
    } finally {
      setBusy(false);
    }
  };

  if (!templates) {
    return error
      ? <div className="rounded border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{error}</div>
      : <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{' '}{lt('Loading templates…')}</div>;
  }

  return (
    <div className="space-y-3">
      <Link href="/forecasts" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="h-3.5 w-3.5" />{' '}{lt('Forecasts')}</Link>
      {error && <div className="rounded border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}
      {notice && <div className="rounded border border-green-300 bg-green-50 p-3 text-sm text-green-800">{notice}</div>}
      {!canEdit && <p className="text-xs text-muted-foreground">{lt('Only admins can change templates.')}</p>}

      <div className="grid gap-4 lg:grid-cols-[240px_1fr]">
        <aside className="space-y-2">
          <div className="text-[11px] uppercase text-muted-foreground">{lt('Templates')}</div>
          {templates.length === 0 && <p className="text-xs text-muted-foreground">{lt('No templates yet.')}</p>}
          <ul className="space-y-1">
            {templates.map((t) => (
              <li key={t.uuid}>
                <button type="button" onClick={() => void openTemplate(t.uuid)}
                  className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted ${selected === t.uuid ? 'bg-muted font-medium' : ''}`}>
                  <span className="truncate">{t.name}</span>
                  <span className="ml-2 shrink-0 text-[11px] text-muted-foreground">{t.lineCount}</span>
                </button>
              </li>
            ))}
          </ul>
          {canEdit && (newName === null ? (
            <Button variant="outline" size="sm" className="w-full" onClick={() => setNewName('')}><Plus className="mr-1 h-3.5 w-3.5" />{' '}{lt('New template')}</Button>
          ) : (
            <div className="space-y-1">
              <Input autoFocus className="h-8 text-sm" placeholder={lt('Template name')} value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void createTemplate(); if (e.key === 'Escape') setNewName(null); }} />
              <div className="flex gap-1">
                <Button size="sm" className="flex-1" disabled={busy || !newName.trim()} onClick={() => void createTemplate()}>{lt('Add')}</Button>
                <Button size="sm" variant="outline" onClick={() => setNewName(null)}>{lt('Cancel')}</Button>
              </div>
            </div>
          ))}
        </aside>

        <section className="min-w-0 space-y-3">
          {!selected || lines === null ? (
            <div className="rounded-md border p-8 text-center text-sm text-muted-foreground">{lt('Choose a template, or add one.')}</div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <div className="min-w-[260px] flex-1">
                  <div className="mb-1 text-[11px] uppercase text-muted-foreground">{lt('Name')}</div>
                  <Input className="h-9 font-medium" value={name} disabled={!canEdit} onChange={(e) => setName(e.target.value)} />
                </div>
                <div className="ml-auto flex items-center gap-2 pt-5">
                  {dirty && <span className="text-xs text-amber-700">{lt('Unsaved changes')}</span>}
                  {canEdit && (
                    <>
                      <Button variant="outline" size="sm" onClick={() => void remove()} disabled={busy}><Trash2 className="mr-1 h-3.5 w-3.5" />{' '}{lt('Delete')}</Button>
                      <Button onClick={() => void save()} disabled={busy || !dirty || !name.trim()}>
                        {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}{' '}{lt('Save')}
                      </Button>
                    </>
                  )}
                </div>
              </div>
              <LinesEditor lines={lines} onChange={setLines} financialCodes={codes} readOnly={!canEdit} mode="template" />
            </>
          )}
        </section>
      </div>
    </div>
  );
}
