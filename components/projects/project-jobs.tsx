'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Plus, Unlink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ProjectAttachments } from '@/components/figma/project-attachments';
import type { BrandOption, JobDraft } from '@/lib/project-jobs/job-draft';
import type { ProjectJobRow, ProjectHeader } from '@/lib/project-jobs/store';
import { BrandSelect } from './brand-select';
import { ProjectDocumentQueue } from './project-document-queue';
import { lt } from '@/lib/i18n/client';

const numText = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v));
const numOrNull = (s: string): number | null => {
  if (s.trim() === '') return null;
  const n = Number(s.replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};
const fmt = (v: number | null) => (v === null ? '—' : v.toLocaleString('en-US', { maximumFractionDigits: 2 }));

const EMPTY_DRAFT: JobDraft = {
  job_name: '', factory_no: null, model: null, floors: null, stops: null, doors: null, speed_ms: null,
  travel_mm: null, shaft_width_mm: null, shaft_depth_mm: null, car_width_mm: null, car_depth_mm: null,
  car_height_mm: null, door_width_mm: null, door_height_mm: null, door_type: null, manufacturing_standard: null,
  selling_price: null, factory_cost: null, brand_uuid: null,
};

export function ProjectJobs({ projectUuid, embedded = false }: { projectUuid: string; embedded?: boolean }) {
  const [project, setProject] = useState<ProjectHeader | null>(null);
  const [jobs, setJobs] = useState<ProjectJobRow[]>([]);
  const [brands, setBrands] = useState<BrandOption[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // add a job by hand
  const [addOpen, setAddOpen] = useState(false);
  const [draft, setDraft] = useState<JobDraft>(EMPTY_DRAFT);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/project-jobs?projectUuid=${encodeURIComponent(projectUuid)}`, { cache: 'no-store' });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to load');
      setProject(body.project);
      setJobs(body.jobs);
      setBrands(body.brands || []);
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Failed to load');
    }
  }, [projectUuid]);

  useEffect(() => {
    load();
  }, [load]);

  const addJobs = async (drafts: JobDraft[]) => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch('/api/project-jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectUuid, jobs: drafts }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to add the jobs');
      setMessage(`${body.created} job(s) added to the project.`);
      await load();
      return true;
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Failed to add the jobs');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const detach = async (job: ProjectJobRow) => {
    if (!confirm(lt('Remove "{v0}" from this project? The job itself stays in the Jobs list.', { v0: job.jobName }))) return;
    setMessage(null);
    const res = await fetch(`/api/project-jobs?projectUuid=${encodeURIComponent(projectUuid)}&jobUuid=${encodeURIComponent(job.jobUuid)}`, { method: 'DELETE' });
    const body = await res.json();
    if (!res.ok) {
      setMessage(body.error || 'Failed to remove the job');
      return;
    }
    await load();
  };

  const insiderMissing = project !== null && !project.insiderUuid;

  return (
    <div className={embedded ? 'space-y-6' : 'mx-auto max-w-6xl space-y-6 p-4'}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          {!embedded && (
            <Link href="/dictionaries/projects" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
              <ArrowLeft className="h-3 w-3" />{' '}{lt('Projects')}
            </Link>
          )}
          <h1 className="text-xl font-semibold">{lt('Jobs of')}{' '}{project?.projectName ?? 'project'}</h1>
          <p className="text-xs text-muted-foreground">Lifts (jobs) attached to this project. A job takes the project&apos;s insider.</p>
        </div>
        <ProjectAttachments projectUuid={projectUuid} projectName={project?.projectName} />
      </div>

      {loadError && <div className="rounded border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{loadError}</div>}
      {insiderMissing && (
        <div className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">Set the project&apos;s insider on the Projects page before adding jobs.</div>
      )}
      {message && <div className="rounded border bg-muted/40 p-3 text-sm">{message}</div>}

      <section className="space-y-3 rounded-md border p-4">
        <div className="flex items-center justify-between">
          <h2 className="font-medium">{lt('Attached jobs (')}{jobs.length})</h2>
          <Button size="sm" onClick={() => { setDraft(EMPTY_DRAFT); setAddOpen(true); }} disabled={insiderMissing || busy}>
            <Plus className="mr-1 h-3.5 w-3.5" />{' '}{lt('Add job')}
          </Button>
        </div>
        {jobs.length === 0 ? (
          <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">{lt('No jobs yet. Add one, or drop a quotation below.')}</div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{lt('Job')}</TableHead>
                  <TableHead>{lt('Factory no.')}</TableHead>
                  <TableHead>{lt('Brand')}</TableHead>
                  <TableHead>{lt('Model')}</TableHead>
                  <TableHead className="text-right">{lt('Floors')}</TableHead>
                  <TableHead className="text-right">{lt('Stops')}</TableHead>
                  <TableHead className="text-right">{lt('Speed m/s')}</TableHead>
                  <TableHead className="text-right">{lt('Factory cost')}</TableHead>
                  <TableHead className="text-right">{lt('Selling price')}</TableHead>
                  <TableHead>{lt('State')}</TableHead>
                  <TableHead className="w-12"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {jobs.map((job) => (
                  <TableRow key={job.jobUuid}>
                    <TableCell className="font-medium">{job.jobName}</TableCell>
                    <TableCell>{job.factoryNo ?? '—'}</TableCell>
                    <TableCell>{job.brandName ?? '—'}</TableCell>
                    <TableCell>{job.model ?? '—'}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt(job.floors)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt(job.stops)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt(job.speedMs)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt(job.factoryCost)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt(job.sellingPrice)}</TableCell>
                    <TableCell>{job.serviceState ?? '—'}{!job.isActive && ' (inactive)'}</TableCell>
                    <TableCell>
                      <Button size="sm" variant="outline" className="h-7 w-7 p-0" title={job.distributionCount ? lt('Has payment distributions (remove them on Handovers first)') : lt('Remove from project')} onClick={() => detach(job)} disabled={busy}>
                        <Unlink className="h-3 w-3" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      <section className="space-y-3 rounded-md border p-4">
        <ProjectDocumentQueue
          projectUuid={projectUuid}
          brands={brands}
          insiderMissing={insiderMissing}
          onJobsAdded={load}
          busy={busy}
          setBusy={setBusy}
          setMessage={setMessage}
        />
      </section>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{lt('Add a job')}</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <label className="col-span-2 space-y-1">
              <span className="text-xs text-muted-foreground">{lt('Job name')}</span>
              <Input value={draft.job_name} onChange={(e) => setDraft({ ...draft, job_name: e.target.value })} placeholder="L1" />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted-foreground">{lt('Factory no.')}</span>
              <Input value={draft.factory_no ?? ''} onChange={(e) => setDraft({ ...draft, factory_no: e.target.value || null })} />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted-foreground">{lt('Brand')}</span>
              <BrandSelect className="h-9 w-full text-sm" brands={brands} value={draft.brand_uuid} onChange={(brand_uuid) => setDraft({ ...draft, brand_uuid })} />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted-foreground">{lt('Model')}</span>
              <Input value={draft.model ?? ''} onChange={(e) => setDraft({ ...draft, model: e.target.value || null })} />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted-foreground">{lt('Floors')}</span>
              <Input value={numText(draft.floors)} onChange={(e) => setDraft({ ...draft, floors: numOrNull(e.target.value) })} />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted-foreground">{lt('Stops')}</span>
              <Input value={numText(draft.stops)} onChange={(e) => setDraft({ ...draft, stops: numOrNull(e.target.value) })} />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted-foreground">{lt('Speed m/s')}</span>
              <Input value={numText(draft.speed_ms)} onChange={(e) => setDraft({ ...draft, speed_ms: numOrNull(e.target.value) })} />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted-foreground">{lt('Selling price (one lift)')}</span>
              <Input value={numText(draft.selling_price)} onChange={(e) => setDraft({ ...draft, selling_price: numOrNull(e.target.value) })} />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted-foreground">{lt('Factory cost (one lift)')}</span>
              <Input value={numText(draft.factory_cost)} onChange={(e) => setDraft({ ...draft, factory_cost: numOrNull(e.target.value) })} />
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)} disabled={busy}>{lt('Cancel')}</Button>
            <Button
              disabled={busy || !draft.job_name.trim()}
              onClick={async () => {
                if (await addJobs([draft])) setAddOpen(false);
              }}
            >
              {lt('Add job')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
