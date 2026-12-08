'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ClipboardList, Loader2, Plus, Save, Trash2 } from 'lucide-react';
import { computePnl, type PnlResult } from '@/lib/forecasts/engine';
import type { ForecastDoc, ForecastGroup, ForecastLine, GroupSpec } from '@/lib/forecasts/store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { ProjectJobs } from '@/components/projects/project-jobs';
import { ProjectDocuments } from '@/components/projects/project-documents';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { describeLine, LinesEditor, money, NumberCell, ShareTotal, treeOrder, whole, type FinancialCodeOption } from './shared';
import { lt, ltx, plS } from '@/lib/i18n/client';

type Project = {
  projectUuid: string;
  projectName: string;
  projectIndex: string | null;
  value: number | null;
  currency: string | null;
  insiderName: string | null;
  counteragentName: string | null;
};

type Draft = Pick<ForecastDoc, 'settings' | 'lines' | 'groups'>;

const SPEC_FIELDS: Array<{ key: keyof GroupSpec; label: string; kind: 'text' | 'number' | 'bool' }> = [
  { key: 'model', label: 'Model / series', kind: 'text' },
  { key: 'capacity_kg', label: 'Capacity (kg)', kind: 'number' },
  { key: 'speed_ms', label: 'Speed (m/s)', kind: 'number' },
  { key: 'stops', label: 'Stops', kind: 'number' },
  { key: 'doors', label: 'Doors', kind: 'number' },
  { key: 'is_ff', label: 'Firefighter lift', kind: 'bool' },
  { key: 'shaft_width_mm', label: 'Shaft width AH (mm)', kind: 'number' },
  { key: 'shaft_depth_mm', label: 'Shaft depth BH (mm)', kind: 'number' },
  { key: 'travel_mm', label: 'Travel TR (mm)', kind: 'number' },
  { key: 'overhead_mm', label: 'Overhead OH (mm)', kind: 'number' },
  { key: 'pit_mm', label: 'Pit PD (mm)', kind: 'number' },
  { key: 'car_width_mm', label: 'Car width AA (mm)', kind: 'number' },
  { key: 'car_depth_mm', label: 'Car depth BB (mm)', kind: 'number' },
  { key: 'car_height_mm', label: 'Car height HL (mm)', kind: 'number' },
  { key: 'door_width_mm', label: 'Door width JJ (mm)', kind: 'number' },
  { key: 'door_height_mm', label: 'Door height HH (mm)', kind: 'number' },
  { key: 'door_type', label: 'Door type', kind: 'text' },
  { key: 'manufacturing_standard', label: 'Manufacturing standard', kind: 'text' },
];

const newGroup = (n: number): ForecastGroup => ({
  key: `new-${Date.now()}-${n}`,
  name: `Group ${n}`,
  sortOrder: n * 10,
  quantity: 1,
  floors: 0,
  containers: 0,
  values: {},
  spec: {},
  jobNames: [],
});

export function ForecastEditor({ projectUuid }: { projectUuid: string }) {
  const [project, setProject] = useState<Project | null>(null);
  const [financialCodes, setFinancialCodes] = useState<FinancialCodeOption[]>([]);
  const [saved, setSaved] = useState<ForecastDoc | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [specGroup, setSpecGroup] = useState<string | null>(null);
  const [tab, setTab] = useState<'pnl' | 'matrix' | 'jobs' | 'attachments'>('pnl');
  const [templates, setTemplates] = useState<Array<{ uuid: string; name: string; lineCount: number }>>([]);
  const [templatePick, setTemplatePick] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/forecasts/${projectUuid}`);
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error || 'Failed to load the forecast');
      setProject(body.project);
      setFinancialCodes(body.financialCodes || []);
      setSaved(body.forecast);
      setDraft(body.forecast ? { settings: body.forecast.settings, lines: body.forecast.lines, groups: body.forecast.groups } : null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load the forecast');
    } finally {
      setLoading(false);
    }
  }, [projectUuid]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    fetch('/api/forecasts/templates')
      .then(async (r) => { const b = await r.json(); if (r.ok) { setTemplates(b.data); if (b.data.length === 1) setTemplatePick(b.data[0].uuid); } })
      .catch(() => setTemplates([]));
  }, []);

  const dirty = useMemo(
    () => !!draft && !!saved && JSON.stringify(draft) !== JSON.stringify({ settings: saved.settings, lines: saved.lines, groups: saved.groups }),
    [draft, saved]
  );
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const { result, calcError } = useMemo((): { result: PnlResult | null; calcError: string | null } => {
    if (!draft) return { result: null, calcError: null };
    try {
      return { result: computePnl(draft.lines, draft.groups, draft.settings), calcError: null };
    } catch (e) {
      return { result: null, calcError: e instanceof Error ? e.message : String(e) };
    }
  }, [draft]);

  const create = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/forecasts/${projectUuid}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ templateUuid: templatePick }) });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error || 'Failed to create the forecast');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to create the forecast');
    } finally {
      setSaving(false);
    }
  };

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/forecasts/${projectUuid}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error || 'Failed to save the forecast');
      setSaved(body.forecast);
      setDraft({ settings: body.forecast.settings, lines: body.forecast.lines, groups: body.forecast.groups });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save the forecast');
    } finally {
      setSaving(false);
    }
  };

  const setGroups = (fn: (groups: ForecastGroup[]) => ForecastGroup[]) => setDraft((d) => (d ? { ...d, groups: fn(d.groups) } : d));
  const updateGroup = (key: string, patch: Partial<ForecastGroup>) => setGroups((gs) => gs.map((g) => (g.key === key ? { ...g, ...patch } : g)));
  const setOverride = (key: string, lineKey: string, v: number | null) =>
    setGroups((gs) => gs.map((g) => (g.key === key ? { ...g, values: { ...g.values, [lineKey]: v } } : g)));

  const cur = project?.currency || '';
  const groupResult = (key: string) => result?.groups.find((g) => g.key === key);
  // markup rows: their % is set here, the rows they mark up are chosen in the template
  const markupRows = (draft?.lines || []).filter((l) => l.rule === 'markup');

  if (loading) return <div className="flex items-center gap-2 py-12 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{' '}{lt('Loading forecast…')}</div>;
  if (!project) return <div className="rounded border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{error || lt('Project not found')}</div>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/forecasts" className="mb-1 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="h-3.5 w-3.5" />{' '}{lt('Forecasts')}</Link>
          <h1 className="text-2xl font-semibold">{project.projectName}</h1>
          <p className="text-sm text-muted-foreground">
            {[project.counteragentName, project.insiderName, project.currency, project.value !== null ? `project value ${money(project.value)}` : null].filter(Boolean).join(' · ')}
          </p>
        </div>
        {draft && (
          <div className="flex items-center gap-2">
            {saved?.templateName && <span className="text-xs text-muted-foreground">{lt('Template:')}{' '}{saved.templateName}</span>}
            {saved?.updatedAt && !dirty && <span className="text-xs text-muted-foreground">{lt('Saved')}{' '}{new Date(saved.updatedAt).toLocaleString()}{saved.updatedBy ? ` by ${saved.updatedBy}` : ''}</span>}
            {dirty && <span className="text-xs text-amber-700">{lt('Unsaved changes')}</span>}
            <Button onClick={() => void save()} disabled={saving || !dirty || !!calcError}>
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}{' '}{lt('Save')}
            </Button>
          </div>
        )}
      </div>

      {error && <div className="rounded border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}

      {!draft ? (
        <div className="rounded-md border p-8 text-center">
          <p className="mb-3 text-sm text-muted-foreground">{lt('This project has no forecast yet. Choose the template it starts from.')}</p>
          <div className="mx-auto mb-3 flex max-w-md flex-col items-stretch gap-2">
            <select className="h-10 rounded-md border bg-background px-3 text-sm" value={templatePick} onChange={(e) => setTemplatePick(e.target.value)}>
              <option value="">{templates.length ? lt('Choose a template…') : lt('No templates yet')}</option>
              {templates.map((t) => <option key={t.uuid} value={t.uuid}>{t.name}{t.lineCount ? lt(' ({v0} rows)', { v0: t.lineCount }) : ''}</option>)}
            </select>
            <Button onClick={() => void create()} disabled={saving || !templatePick}><Plus className="mr-2 h-4 w-4" />{' '}{lt('Create forecast')}</Button>
          </div>
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <Stat label={`Total price incl. VAT${cur ? ` (${cur})` : ''}`} value={money(result?.totalPrice)} strong />
            <Stat label="Cost without VAT" value={money(result?.totalCost)} />
            <Stat label="Profit" value={money(result?.totalProfit)} />
            <Stat label="Margin" value={result ? `${result.marginPct.toFixed(2)}%` : '—'} />
            <Stat label="Units" value={whole(result?.totalQuantity)} />
          </div>
          <div className="flex flex-wrap items-center gap-4 rounded-md border px-3 py-2 text-xs">
            <label className="flex items-center gap-1.5">
              <span className="text-muted-foreground">VAT</span>
              <NumberCell value={draft.settings.vatPct} onChange={(v) => setDraft({ ...draft, settings: { ...draft.settings, vatPct: v ?? 0 } })} className="w-20" />
              <span>%</span>
            </label>
            <label className="flex items-center gap-1.5">
              <span className="text-muted-foreground">{lt('Unit price rounded up to')}</span>
              <NumberCell value={draft.settings.roundTo} onChange={(v) => setDraft({ ...draft, settings: { ...draft.settings, roundTo: v ?? 0 } })} className="w-20" />
            </label>
          </div>

          {calcError && <div className="rounded border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{calcError}</div>}

          <div className="flex gap-1 border-b">
            {(['pnl', 'matrix', 'jobs', 'attachments'] as const).map((t) => (
              <button key={t} type="button" onClick={() => setTab(t)} className={`-mb-px border-b-2 px-3 py-2 text-sm ${tab === t ? 'border-primary font-medium' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
                {t === 'pnl' ? lt('P&L by lift group') : t === 'jobs' ? lt('Jobs') : t === 'attachments' ? lt('Attachments') : lt('Financial-code matrix ({v0})', { v0: draft.lines.length })}
              </button>
            ))}
          </div>

          {tab === 'jobs' ? (
            <ProjectJobs projectUuid={projectUuid} embedded />
          ) : tab === 'attachments' ? (
            <ProjectDocuments projectUuid={projectUuid} />
          ) : tab === 'matrix' ? (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">The lines of this forecast and how each is calculated. Changing them here affects this project only; the default for new forecasts is the <Link className="underline" href="/forecasts/template">{lt('forecast template')}</Link>.</p>
              <LinesEditor lines={draft.lines} onChange={(lines) => setDraft({ ...draft, lines })} financialCodes={financialCodes} />
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs text-muted-foreground">One column per lift group (identical lifts with one factory price). A value typed in a cell replaces the line&apos;s default for that group; empty uses the default.</p>
                <Button variant="outline" size="sm" onClick={() => setGroups((gs) => [...gs, newGroup(gs.length + 1)])}><Plus className="mr-1 h-3.5 w-3.5" />{' '}{lt('Add lift group')}</Button>
              </div>
              {draft.groups.length === 0 ? (
                <div className="rounded-md border p-8 text-center text-sm text-muted-foreground">No lift groups yet. Add one to start the P&amp;L.</div>
              ) : (
                <div className="max-h-[70vh] overflow-auto rounded-md border">
                  <table className="text-xs">
                    <thead className="sticky top-0 z-20 bg-background">
                      <tr className="border-b">
                        <th className="sticky left-0 z-30 min-w-[260px] bg-background px-2 py-2 text-left">{lt('Lift group')}</th>
                        {draft.groups.map((g) => (
                          <th key={g.key} className="min-w-[150px] border-l px-2 py-1 align-top font-normal">
                            <div className="flex items-center gap-1">
                              <Input className="h-7 text-xs font-medium" value={g.name} onChange={(e) => updateGroup(g.key, { name: e.target.value })} />
                              <button type="button" className="p-1 text-muted-foreground hover:text-destructive" aria-label={lt('Delete group')}
                                onClick={() => { if (confirm(lt('Delete the lift group "{v0}"?', { v0: g.name }))) setGroups((gs) => gs.filter((x) => x.key !== g.key)); }}>
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </th>
                        ))}
                        <th className="min-w-[130px] border-l bg-muted/40 px-2 py-2 text-right">{lt('Total')}</th>
                      </tr>
                      {([['quantity', 'Quantity'], ['floors', 'Floors'], ['containers', 'Containers per unit']] as const).map(([k, label]) => (
                        <tr key={k} className="border-b bg-muted/20">
                          <td className="sticky left-0 z-10 bg-muted/20 px-2 py-1 text-muted-foreground backdrop-blur">{ltx(label)}</td>
                          {draft.groups.map((g) => (
                            <td key={g.key} className="border-l px-2 py-1 text-right">
                              <NumberCell value={g[k]} onChange={(v) => updateGroup(g.key, { [k]: v ?? 0 } as Partial<ForecastGroup>)} className="ml-auto w-24" />
                            </td>
                          ))}
                          <td className="border-l bg-muted/40 px-2 py-1 text-right tabular-nums">{k === 'quantity' ? whole(result?.totalQuantity) : ''}</td>
                        </tr>
                      ))}
                      <tr className="border-b bg-muted/20">
                        <td className="sticky left-0 z-10 bg-muted/20 px-2 py-1 text-muted-foreground backdrop-blur">Specification &amp; jobs</td>
                        {draft.groups.map((g) => (
                          <td key={g.key} className="border-l px-2 py-1 text-right">
                            <Button variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={() => setSpecGroup(g.key)}>
                              <ClipboardList className="mr-1 h-3.5 w-3.5" /> {g.spec.model || lt('Spec')} · {g.jobNames.length}{' '}{lt('job')}{g.jobNames.length === 1 ? '' : plS()}
                            </Button>
                          </td>
                        ))}
                        <td className="border-l bg-muted/40" />
                      </tr>
                    </thead>
                    <tbody>
                      {treeOrder(draft.lines).map(({ line: l, depth }) => {
                        const fc = financialCodes.find((f) => f.uuid === l.financialCodeUuid);
                        const isParent = l.rule !== 'unit_price' && draft.lines.some((x) => x.parentKey === l.key && x.rule !== 'subtotal');
                        // calculated rows: subtotals, codes that sum the codes under them, bundle unit price
                        const parentLine = l.parentKey ? draft.lines.find((x) => x.key === l.parentKey) : null;
                        const bundleChild = parentLine?.rule === 'unit_price';
                        // a markup row's % and rows are set on its label; its amount is calculated per group
                        const isSub = l.rule === 'subtotal' || l.rule === 'markup' || isParent || l.rule === 'unit_price' || l.rule === 'share';
                        return (
                          <tr key={l.key} className={`border-b ${isSub ? 'bg-muted/30 font-medium' : ''}`}>
                            <td className={`sticky left-0 z-10 px-2 py-1 ${isSub ? 'bg-muted/30' : 'bg-background'}`}>
                              <div style={{ paddingLeft: depth * 14 }} className="flex items-center justify-between gap-2">
                                <div>
                                  <div>{ltx(l.label)}</div>
                                  <div className="text-[10px] text-muted-foreground">{fc ? `${fc.code} · ` : ''}{describeLine(l, draft.lines)}</div>
                                  {l.rule !== 'markup' && markupRows.filter((m) => (m.baseKeys || []).includes(l.key)).length > 0 && (
                                    <div className="text-[10px] text-amber-700">{lt('marked up by')}{' '}{markupRows.filter((m) => (m.baseKeys || []).includes(l.key)).map((m) => m.label).join(', ')}</div>
                                  )}
                                </div>
                                {bundleChild && (
                                  <div className="flex shrink-0 items-center gap-1 font-normal">
                                    <select className="h-7 rounded-md border bg-background px-1 text-[11px]" value={l.rule === 'share' ? 'share' : 'amount'}
                                      onChange={(e) => setDraft({ ...draft, lines: draft.lines.map((x) => (x.key === l.key ? { ...x, rule: e.target.value as 'share' | 'amount' } : x)) })}>
                                      <option value="share">%</option>
                                      <option value="amount">{lt('manual')}</option>
                                    </select>
                                    {l.rule === 'share' && (
                                      <>
                                        <NumberCell value={l.value} onChange={(v) => setDraft({ ...draft, lines: draft.lines.map((x) => (x.key === l.key ? { ...x, value: v ?? 0 } : x)) })} className="w-16" />
                                        <span>%</span>
                                      </>
                                    )}
                                  </div>
                                )}
                                {l.rule === 'unit_price' && <ShareTotal lines={draft.lines} bundleKey={l.key} />}
                                {l.rule === 'markup' && (
                                  <div className="flex shrink-0 items-start gap-1 font-normal">
                                    <NumberCell value={l.value} onChange={(v) => setDraft({ ...draft, lines: draft.lines.map((x) => (x.key === l.key ? { ...x, value: v ?? 0 } : x)) })} className="w-16" />
                                    <span className="pt-1.5">%</span>
                                    <div className="w-60 pt-1 text-[11px] text-muted-foreground">
                                      {lt('Marks up:')}{' '}{(l.baseKeys || []).map((k) => draft.lines.find((x) => x.key === k)?.label || k).join(', ') || lt('no rows (chosen in the template)')}
                                    </div>
                                  </div>
                                )}
                              </div>
                            </td>
                            {draft.groups.map((g) => {
                              const amount = groupResult(g.key)?.amounts[l.key];
                              return (
                                <td key={g.key} className="border-l px-2 py-1 text-right tabular-nums">
                                  {l.rule === 'unit_price' ? (() => {
                                    const kids = draft.lines.filter((x) => x.parentKey === l.key);
                                    const allocated = kids.reduce((s, x) => s + (groupResult(g.key)?.amounts[x.key] || 0), 0);
                                    const off = kids.length > 0 && Math.abs(allocated - (amount || 0)) > 0.005;
                                    return (
                                      <div className="flex flex-col items-end">
                                        <span>{money(amount)}</span>
                                        {off && <span className="text-[10px] font-normal text-amber-700" title={lt('The bundle payments of this group do not add up to its unit price')}>{lt('payments')}{' '}{money(allocated)}</span>}
                                      </div>
                                    );
                                  })() : isSub ? money(amount) : (
                                    <div className="flex flex-col items-end gap-0.5">
                                      <span className="inline-flex items-center gap-1"><NumberCell value={g.values[l.key] ?? null} placeholder={String(+l.value.toFixed(6))} onChange={(v) => setOverride(g.key, l.key, v)} className="w-24" />{(l.rule === 'percent' || l.rule === 'percent_costs' || l.rule === 'percent_sales') && <span className="text-[10px] text-muted-foreground">%</span>}</span>
                                      {l.rule !== 'amount' && <span className="text-[10px] text-muted-foreground">= {money(amount)}</span>}
                                    </div>
                                  )}
                                </td>
                              );
                            })}
                            <td className="border-l bg-muted/40 px-2 py-1 text-right tabular-nums">{money(result?.lineTotals[l.key])}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot className="font-medium">
                      {([
                        ['Cost per unit (without VAT)', (k: string) => groupResult(k)?.costPerUnit, result?.totalCost],
                        ['Markup (markup rows)', (k: string) => groupResult(k)?.markupPerUnit, result?.totalMarkup],
                        [`Unit price incl. VAT ${draft.settings.vatPct}%`, (k: string) => groupResult(k)?.pricePerUnit, null],
                        ['Group total incl. VAT', (k: string) => groupResult(k)?.totalPrice, result?.totalPrice],
                        ['Group profit', (k: string) => groupResult(k)?.totalProfit, result?.totalProfit],
                      ] as const).map(([label, get, total]) => (
                        <tr key={label} className="border-b bg-muted/40">
                          <td className="sticky left-0 z-10 bg-muted px-2 py-1.5">{ltx(label)}</td>
                          {draft.groups.map((g) => <td key={g.key} className="border-l px-2 py-1.5 text-right tabular-nums">{money(get(g.key))}</td>)}
                          <td className="border-l bg-muted px-2 py-1.5 text-right tabular-nums">{total === null ? '' : money(total)}</td>
                        </tr>
                      ))}
                    </tfoot>
                  </table>
                </div>
              )}
            </div>
          )}

          <SpecDialog
            group={draft.groups.find((g) => g.key === specGroup) || null}
            onClose={() => setSpecGroup(null)}
            onChange={(patch) => specGroup && updateGroup(specGroup, patch)}
          />
        </>
      )}
    </div>
  );
}

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="rounded-md border p-3">
      <div className="mb-1 text-[11px] uppercase text-muted-foreground">{ltx(label)}</div>
      <div className={`tabular-nums ${strong ? 'text-lg font-semibold' : 'text-base font-medium'}`}>{value}</div>
    </div>
  );
}

function SpecDialog({ group, onClose, onChange }: { group: ForecastGroup | null; onClose: () => void; onChange: (patch: Partial<ForecastGroup>) => void }) {
  const [names, setNames] = useState('');
  useEffect(() => { setNames(group ? group.jobNames.join('\n') : ''); }, [group?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!group) return null;
  const setSpec = (key: keyof GroupSpec, v: unknown) => onChange({ spec: { ...group.spec, [key]: v } });
  const nameList = names.split('\n').map((s) => s.trim()).filter(Boolean);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{group.name}{lt(': specification and jobs')}</DialogTitle>
          <DialogDescription>{lt('The lift specification of this group and the names of its jobs. Registering the jobs on the project comes in the next step of the Forecasts module.')}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-3">
          {SPEC_FIELDS.map((f) => (
            <label key={f.key} className="text-xs">
              <span className="mb-1 block text-muted-foreground">{ltx(f.label)}</span>
              {f.kind === 'bool' ? (
                <Checkbox checked={!!group.spec[f.key]} onCheckedChange={(v) => setSpec(f.key, !!v)} />
              ) : f.kind === 'number' ? (
                <NumberCell value={(group.spec[f.key] as number | null | undefined) ?? null} onChange={(v) => setSpec(f.key, v)} className="w-full" />
              ) : (
                <Input className="h-7 text-xs" value={(group.spec[f.key] as string | null | undefined) ?? ''} onChange={(e) => setSpec(f.key, e.target.value || null)} />
              )}
            </label>
          ))}
        </div>
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium">{lt('Job names (one per line) ·')}{' '}{nameList.length}{' '}{lt('of')}{' '}{group.quantity}</span>
            <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => {
              const base = group.name.replace(/\s+/g, ' ').trim();
              const generated = Array.from({ length: group.quantity }, (_, i) => `${base} #${i + 1}`);
              setNames(generated.join('\n'));
              onChange({ jobNames: generated });
            }}>{lt('Fill from quantity')}</Button>
          </div>
          <Textarea rows={5} className="font-mono text-xs" value={names} onChange={(e) => { setNames(e.target.value); onChange({ jobNames: e.target.value.split('\n').map((s) => s.trim()).filter(Boolean) }); }} />
          {nameList.length !== group.quantity && <p className="text-xs text-amber-700">{lt('The group has')}{' '}{group.quantity}{' '}{lt('lift')}{group.quantity === 1 ? '' : plS()}{' '}{lt('but')}{' '}{nameList.length}{' '}{lt('job name')}{nameList.length === 1 ? '' : plS()}.</p>}
        </div>
        <div className="flex justify-end"><Button onClick={onClose}>{lt('Done')}</Button></div>
      </DialogContent>
    </Dialog>
  );
}
