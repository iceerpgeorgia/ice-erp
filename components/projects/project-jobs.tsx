'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, FileUp, Plus, Sparkles, Unlink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ProjectAttachments } from '@/components/figma/project-attachments';
import type { JobDraft } from '@/lib/project-jobs/job-draft';
import { uploadProjectDocument } from './upload-project-document';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { ProjectJobRow, ProjectHeader } from '@/lib/project-jobs/store';

type Suggestion = JobDraft & { selected: boolean };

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
  selling_price: null,
};

export function ProjectJobs({ projectUuid, embedded = false }: { projectUuid: string; embedded?: boolean }) {
  const [project, setProject] = useState<ProjectHeader | null>(null);
  const [jobs, setJobs] = useState<ProjectJobRow[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // add a job by hand
  const [addOpen, setAddOpen] = useState(false);
  const [draft, setDraft] = useState<JobDraft>(EMPTY_DRAFT);

  // document suggestions
  const [file, setFile] = useState<File | null>(null);
  const [notes, setNotes] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [documentTypes, setDocumentTypes] = useState<Array<{ uuid: string; name: string }>>([]);
  const [docTypeUuid, setDocTypeUuid] = useState('');
  const [docDate, setDocDate] = useState('');
  // true once the current file is saved to the project, so a retry adds only the jobs
  const [docSaved, setDocSaved] = useState(false);

  useEffect(() => {
    setDocDate(new Date().toISOString().slice(0, 10));
    fetch('/api/document-types', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { documentTypes: [] }))
      .then((b) => setDocumentTypes(b.documentTypes || []))
      .catch(() => setDocumentTypes([]));
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/project-jobs?projectUuid=${encodeURIComponent(projectUuid)}`, { cache: 'no-store' });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to load');
      setProject(body.project);
      setJobs(body.jobs);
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
    if (!confirm(`Remove "${job.jobName}" from this project? The job itself stays in the Jobs list.`)) return;
    setMessage(null);
    const res = await fetch(`/api/project-jobs?projectUuid=${encodeURIComponent(projectUuid)}&jobUuid=${encodeURIComponent(job.jobUuid)}`, { method: 'DELETE' });
    const body = await res.json();
    if (!res.ok) {
      setMessage(body.error || 'Failed to remove the job');
      return;
    }
    await load();
  };

  /** Reads the file with AI and suggests jobs. Nothing is saved here; saving happens when the person agrees. */
  const readDocument = async () => {
    if (!file) return;
    setBusy(true);
    setMessage(null);
    setSuggestions([]);
    setNotes(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch('/api/project-jobs/suggest', { method: 'POST', body: form });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'The document could not be read');
      setNotes(body.notes || null);
      setSuggestions(body.jobs.map((j: JobDraft) => ({ ...j, selected: true })));
      if (body.jobs.length === 0) setMessage('No lifts were found in this document.');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'The document could not be read');
    } finally {
      setBusy(false);
    }
  };

  /** Saves the document to the project without reading it (no AI cost). */
  const uploadOnly = async () => {
    if (!file || !docTypeUuid || !docDate) return;
    setBusy(true);
    setMessage(null);
    try {
      await uploadProjectDocument({ projectUuid, file, documentTypeUuid: docTypeUuid, documentDate: docDate });
      setMessage(`"${file.name}" saved to the project's documents.`);
      setFile(null);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'The file could not be saved');
    } finally {
      setBusy(false);
    }
  };

  const updateSuggestion = (index: number, patch: Partial<Suggestion>) =>
    setSuggestions((list) => list.map((s, i) => (i === index ? { ...s, ...patch } : s)));

  /** The person agreed: the document is saved to the project, then the ticked jobs are created and attached. */
  const attachSelected = async () => {
    const chosen = suggestions.filter((s) => s.selected).map(({ selected: _selected, ...rest }) => rest);
    if (chosen.length === 0 || !file || !docTypeUuid || !docDate) return;
    setBusy(true);
    setMessage(null);
    if (!docSaved) {
      try {
        await uploadProjectDocument({ projectUuid, file, documentTypeUuid: docTypeUuid, documentDate: docDate });
        setDocSaved(true);
      } catch (e) {
        setBusy(false);
        setMessage(e instanceof Error ? e.message : 'The document could not be saved; no jobs were added');
        return;
      }
    }
    setBusy(false);
    if (await addJobs(chosen)) {
      setSuggestions([]);
      setNotes(null);
      setFile(null);
      setDocSaved(false);
      setMessage(`Document saved and ${chosen.length} job(s) added.`);
    }
  };

  const insiderMissing = project !== null && !project.insiderUuid;
  const selectedCount = suggestions.filter((s) => s.selected).length;

  return (
    <div className={embedded ? "space-y-6" : "mx-auto max-w-6xl space-y-6 p-4"}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          {!embedded && (
            <Link href="/dictionaries/projects" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
              <ArrowLeft className="h-3 w-3" /> Projects
            </Link>
          )}
          <h1 className="text-xl font-semibold">Jobs of {project?.projectName ?? 'project'}</h1>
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
          <h2 className="font-medium">Attached jobs ({jobs.length})</h2>
          <Button size="sm" onClick={() => { setDraft(EMPTY_DRAFT); setAddOpen(true); }} disabled={insiderMissing || busy}>
            <Plus className="mr-1 h-3.5 w-3.5" /> Add job
          </Button>
        </div>
        {jobs.length === 0 ? (
          <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">No jobs yet. Add one, or read a quotation below.</div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Job</TableHead>
                  <TableHead>Factory no.</TableHead>
                  <TableHead>Model</TableHead>
                  <TableHead className="text-right">Floors</TableHead>
                  <TableHead className="text-right">Stops</TableHead>
                  <TableHead className="text-right">Speed m/s</TableHead>
                  <TableHead className="text-right">Selling price</TableHead>
                  <TableHead>State</TableHead>
                  <TableHead className="w-12"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {jobs.map((job) => (
                  <TableRow key={job.jobUuid}>
                    <TableCell className="font-medium">{job.jobName}</TableCell>
                    <TableCell>{job.factoryNo ?? '—'}</TableCell>
                    <TableCell>{job.model ?? '—'}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt(job.floors)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt(job.stops)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt(job.speedMs)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt(job.sellingPrice)}</TableCell>
                    <TableCell>{job.serviceState ?? '—'}{!job.isActive && ' (inactive)'}</TableCell>
                    <TableCell>
                      <Button size="sm" variant="outline" className="h-7 w-7 p-0" title={job.distributionCount ? 'Has payment distributions (remove them on Handovers first)' : 'Remove from project'} onClick={() => detach(job)} disabled={busy}>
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
        <div>
          <h2 className="flex items-center gap-2 font-medium"><Sparkles className="h-4 w-4" /> Suggest jobs from a document</h2>
          <p className="text-xs text-muted-foreground">
            Upload a quotation, offer, invoice or specification (PDF, image, Excel or CSV, up to 15 MB). The AI reads the file and suggests the lifts it describes. You check them, then agree: the document is saved to the project's documents and the ticked jobs are attached. Nothing is saved before you agree.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="space-y-1">
            <span className="block text-xs text-muted-foreground">Document type</span>
            <Select value={docTypeUuid} onValueChange={setDocTypeUuid}>
              <SelectTrigger className="h-8 w-56 text-xs"><SelectValue placeholder="Choose type…" /></SelectTrigger>
              <SelectContent>
                {documentTypes.map((t) => <SelectItem key={t.uuid} value={t.uuid}>{t.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </label>
          <label className="space-y-1">
            <span className="block text-xs text-muted-foreground">Document date</span>
            <Input type="date" className="h-8 w-40 text-xs" value={docDate} onChange={(e) => setDocDate(e.target.value)} />
          </label>
          <input
            type="file"
            accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx,.xls,.csv"
            onChange={(e) => { setFile(e.target.files?.[0] ?? null); setSuggestions([]); setNotes(null); setDocSaved(false); }}
            className="text-sm"
          />
          <Button size="sm" variant="outline" onClick={uploadOnly} disabled={!file || !docTypeUuid || !docDate || busy}>
            Upload only (no AI)
          </Button>
          <Button size="sm" variant="outline" onClick={readDocument} disabled={!file || busy || insiderMissing}>
            <FileUp className="mr-1 h-3.5 w-3.5" /> {busy ? 'Reading…' : 'Read with AI'}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">The document type and date above are used when you agree. Saved documents appear on the Attachments tab of the project's forecast.</p>

        {notes && <div className="rounded bg-muted/40 p-3 text-xs">{notes}</div>}

        {suggestions.length > 0 && (
          <div className="space-y-3">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10"></TableHead>
                    <TableHead>Job</TableHead>
                    <TableHead>Factory no.</TableHead>
                    <TableHead>Model</TableHead>
                    <TableHead>Floors</TableHead>
                    <TableHead>Stops</TableHead>
                    <TableHead>Speed m/s</TableHead>
                    <TableHead>Travel mm</TableHead>
                    <TableHead>Selling price (one lift)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {suggestions.map((s, i) => (
                    <TableRow key={i} className={s.selected ? '' : 'opacity-50'}>
                      <TableCell>
                        <Checkbox checked={s.selected} onCheckedChange={(v) => updateSuggestion(i, { selected: v === true })} />
                      </TableCell>
                      <TableCell><Input className="h-7 w-28 text-xs" value={s.job_name} onChange={(e) => updateSuggestion(i, { job_name: e.target.value })} /></TableCell>
                      <TableCell><Input className="h-7 w-28 text-xs" value={s.factory_no ?? ''} onChange={(e) => updateSuggestion(i, { factory_no: e.target.value || null })} /></TableCell>
                      <TableCell><Input className="h-7 w-32 text-xs" value={s.model ?? ''} onChange={(e) => updateSuggestion(i, { model: e.target.value || null })} /></TableCell>
                      <TableCell><Input className="h-7 w-16 text-xs" value={numText(s.floors)} onChange={(e) => updateSuggestion(i, { floors: numOrNull(e.target.value) })} /></TableCell>
                      <TableCell><Input className="h-7 w-16 text-xs" value={numText(s.stops)} onChange={(e) => updateSuggestion(i, { stops: numOrNull(e.target.value) })} /></TableCell>
                      <TableCell><Input className="h-7 w-20 text-xs" value={numText(s.speed_ms)} onChange={(e) => updateSuggestion(i, { speed_ms: numOrNull(e.target.value) })} /></TableCell>
                      <TableCell><Input className="h-7 w-24 text-xs" value={numText(s.travel_mm)} onChange={(e) => updateSuggestion(i, { travel_mm: numOrNull(e.target.value) })} /></TableCell>
                      <TableCell><Input className="h-7 w-28 text-xs" value={numText(s.selling_price)} onChange={(e) => updateSuggestion(i, { selling_price: numOrNull(e.target.value) })} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">Other specification values (shaft, car, doors, standard) are kept from the document and saved with each job.</p>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={() => setSuggestions([])} disabled={busy}>Discard</Button>
                <Button size="sm" onClick={attachSelected} disabled={busy || selectedCount === 0 || insiderMissing || !docTypeUuid || !docDate || !file}>
                  Save document and attach {selectedCount} job{selectedCount === 1 ? '' : 's'}
                </Button>
              </div>
            </div>
          </div>
        )}
      </section>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Add a job</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <label className="col-span-2 space-y-1">
              <span className="text-xs text-muted-foreground">Job name</span>
              <Input value={draft.job_name} onChange={(e) => setDraft({ ...draft, job_name: e.target.value })} placeholder="L1" />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted-foreground">Factory no.</span>
              <Input value={draft.factory_no ?? ''} onChange={(e) => setDraft({ ...draft, factory_no: e.target.value || null })} />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted-foreground">Model</span>
              <Input value={draft.model ?? ''} onChange={(e) => setDraft({ ...draft, model: e.target.value || null })} />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted-foreground">Floors</span>
              <Input value={numText(draft.floors)} onChange={(e) => setDraft({ ...draft, floors: numOrNull(e.target.value) })} />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted-foreground">Stops</span>
              <Input value={numText(draft.stops)} onChange={(e) => setDraft({ ...draft, stops: numOrNull(e.target.value) })} />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted-foreground">Speed m/s</span>
              <Input value={numText(draft.speed_ms)} onChange={(e) => setDraft({ ...draft, speed_ms: numOrNull(e.target.value) })} />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted-foreground">Selling price (one lift)</span>
              <Input value={numText(draft.selling_price)} onChange={(e) => setDraft({ ...draft, selling_price: numOrNull(e.target.value) })} />
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)} disabled={busy}>Cancel</Button>
            <Button
              disabled={busy || !draft.job_name.trim()}
              onClick={async () => {
                if (await addJobs([draft])) setAddOpen(false);
              }}
            >
              Add job
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
