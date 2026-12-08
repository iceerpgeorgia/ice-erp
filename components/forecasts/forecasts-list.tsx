'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronDown, Loader2, Plus, Settings2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Combobox } from '@/components/ui/combobox';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { AddProjectDialog } from '@/components/figma/add-project-dialog';
import { CounteragentEditDialog } from '@/components/figma/counteragent-edit-dialog';
import { money, whole } from './shared';
import { T, lt } from '@/lib/i18n/client';

type Row = {
  projectUuid: string;
  projectName: string;
  projectIndex: string | null;
  currency: string | null;
  insiderName: string | null;
  templateName: string | null;
  groups: number;
  units: number;
  totalPrice: number;
  totalCost: number;
  totalProfit: number;
  marginPct: number;
  updatedAt: string;
  updatedBy: string | null;
};
type Project = { project_uuid: string; project_index?: string; project_name?: string };
type TemplateOption = { uuid: string; name: string; lineCount: number };

export function ForecastsList() {
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [templates, setTemplates] = useState<TemplateOption[]>([]);
  const [pick, setPick] = useState('');
  const [templatePick, setTemplatePick] = useState('');
  const [creating, setCreating] = useState(false);
  const [addProjectOpen, setAddProjectOpen] = useState(false);
  const [counteragentOpen, setCounteragentOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadRows = useCallback(() =>
    fetch('/api/forecasts')
      .then(async (r) => { const b = await r.json(); if (!r.ok) throw new Error(b?.error || 'Failed to load'); setRows(b.data); })
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load')), []);

  const loadProjects = useCallback(() =>
    fetch('/api/projects-v2').then((r) => (r.ok ? r.json() : [])).then((d) => setProjects(Array.isArray(d) ? d : [])).catch(() => setProjects([])), []);

  useEffect(() => {
    void loadRows();
    void loadProjects();
    fetch('/api/forecasts/templates')
      .then(async (r) => { const b = await r.json(); if (r.ok) { setTemplates(b.data); if (b.data.length === 1) setTemplatePick(b.data[0].uuid); } })
      .catch(() => setTemplates([]));
  }, [loadRows, loadProjects]);

  const options = useMemo(() => {
    const has = new Set((rows || []).map((r) => r.projectUuid));
    return projects
      .filter((p) => !has.has(p.project_uuid))
      .map((p) => ({ value: p.project_uuid, label: p.project_index || p.project_name || p.project_uuid }));
  }, [projects, rows]);

  const startForecast = async () => {
    if (!pick || !templatePick) return;
    setCreating(true);
    setError(null);
    try {
      const r = await fetch(`/api/forecasts/${pick}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ templateUuid: templatePick }) });
      const b = await r.json();
      if (!r.ok) throw new Error(b?.error || 'Failed to create the forecast');
      router.push(`/forecasts/${pick}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to create the forecast');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline">
              <Plus className="mr-2 h-4 w-4" />
              <T k="toolbar.add" />
              <ChevronDown className="ml-2 h-4 w-4 opacity-60" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-48">
            <DropdownMenuItem onClick={() => setAddProjectOpen(true)}>{lt('Project…')}</DropdownMenuItem>
            <DropdownMenuItem onClick={() => setCounteragentOpen(true)}>{lt('Counteragent…')}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <AddProjectDialog open={addProjectOpen} onOpenChange={setAddProjectOpen} onSuccess={() => void loadProjects()} />
        <CounteragentEditDialog open={counteragentOpen} counteragentUuid={null} onOpenChange={setCounteragentOpen} onSaved={() => void loadProjects()} />
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <div className="w-[420px] max-w-full">
          <div className="mb-1 text-[11px] uppercase text-muted-foreground">{lt('Project')}</div>
          <Combobox options={options} value={pick} onValueChange={setPick} placeholder={lt('Choose a project…')} searchPlaceholder={lt('Search projects…')} />
        </div>
        <div className="w-[300px] max-w-full">
          <div className="mb-1 text-[11px] uppercase text-muted-foreground">{lt('Template')}</div>
          <select className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={templatePick} onChange={(e) => setTemplatePick(e.target.value)}>
            <option value="">{templates.length ? lt('Choose a template…') : lt('No templates yet')}</option>
            {templates.map((t) => <option key={t.uuid} value={t.uuid}>{t.name}{t.lineCount ? lt(' ({v0} rows)', { v0: t.lineCount }) : ''}</option>)}
          </select>
        </div>
        <Button disabled={!pick || !templatePick || creating} onClick={() => void startForecast()}>
          {creating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}{' '}{lt('New forecast')}
        </Button>
        <Link href="/forecasts/template" className="ml-auto inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><Settings2 className="h-4 w-4" />{' '}{lt('Templates')}</Link>
      </div>

      {error && <div className="rounded border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}
      {!rows ? (
        <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{' '}{lt('Loading…')}</div>
      ) : rows.length === 0 ? (
        <div className="rounded-md border p-8 text-center text-sm text-muted-foreground">{lt('No forecasts yet. Choose a project and a template above to start one.')}</div>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-3 py-2">{lt('Project')}</th>
                <th className="px-3 py-2">{lt('Company')}</th>
                <th className="px-3 py-2">{lt('Template')}</th>
                <th className="px-3 py-2 text-right">{lt('Groups')}</th>
                <th className="px-3 py-2 text-right">{lt('Units')}</th>
                <th className="px-3 py-2 text-right">{lt('Total incl. VAT')}</th>
                <th className="px-3 py-2 text-right">{lt('Cost')}</th>
                <th className="px-3 py-2 text-right">{lt('Profit')}</th>
                <th className="px-3 py-2 text-right">{lt('Margin')}</th>
                <th className="px-3 py-2">{lt('Updated')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.projectUuid} className="cursor-pointer border-t hover:bg-muted/40" onClick={() => router.push(`/forecasts/${r.projectUuid}`)}>
                  <td className="px-3 py-2 font-medium">{r.projectName}</td>
                  <td className="px-3 py-2">{r.insiderName || '—'}</td>
                  <td className="px-3 py-2 text-muted-foreground">{r.templateName || '—'}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{whole(r.groups)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{whole(r.units)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{money(r.totalPrice)} {r.currency}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{money(r.totalCost)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{money(r.totalProfit)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.marginPct.toFixed(2)}%</td>
                  <td className="px-3 py-2 text-xs text-muted-foreground">{new Date(r.updatedAt).toLocaleDateString()}{r.updatedBy ? ` · ${r.updatedBy}` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
