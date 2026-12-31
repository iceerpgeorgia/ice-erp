'use client';

import { useEffect, useState } from 'react';
import { useShiftSelect } from '@/lib/use-shift-select';
import { FileUp, Sparkles, Upload, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { BrandOption, JobDraft } from '@/lib/project-jobs/job-draft';
import { BrandSelect } from './brand-select';
import { uploadProjectDocument } from './upload-project-document';
import { lt, plS } from '@/lib/i18n/client';

// Drop several documents at once, then upload them only (no AI), or read them with AI and agree per
// file. Nothing is saved to the project until the person uploads or agrees.

type Suggestion = JobDraft & { selected: boolean };

type Totals = { lifts: number; factoryCost: number; sellingPrice: number; noFactoryCost: number; noSellingPrice: number };

const emptyTotals = (): Totals => ({ lifts: 0, factoryCost: 0, sellingPrice: 0, noFactoryCost: 0, noSellingPrice: 0 });

function addLift(t: Totals, s: Suggestion) {
  t.lifts += 1;
  if (s.factory_cost == null) t.noFactoryCost += 1;
  else t.factoryCost += s.factory_cost;
  if (s.selling_price == null) t.noSellingPrice += 1;
  else t.sellingPrice += s.selling_price;
}

/** Lift count and sums of the ticked suggestions, in all and per brand and model. */
function suggestionTotals(suggestions: Suggestion[], brands: BrandOption[]) {
  const all = emptyTotals();
  const byModel = new Map<string, Totals>();
  for (const s of suggestions) {
    if (!s.selected) continue;
    addLift(all, s);
    const brand = brands.find((b) => b.uuid === s.brand_uuid)?.name ?? 'No brand';
    const key = `${brand} · ${s.model?.trim() || 'No model'}`;
    if (!byModel.has(key)) byModel.set(key, emptyTotals());
    addLift(byModel.get(key)!, s);
  }
  return { all, byModel: [...byModel.entries()] };
}

const money = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });

/** A sum, with how many ticked lifts have no value in it. */
function SumText({ sum, missing, lifts }: { sum: number; missing: number; lifts: number }) {
  if (missing === lifts) return <span className="text-muted-foreground">—</span>;
  return (
    <span>
      {money(sum)}
      {missing > 0 && <span className="ml-1 text-amber-700">({missing}{' '}{lt('without)')}</span>}
    </span>
  );
}

type QueuedFile = {
  id: string;
  file: File;
  status: 'ready' | 'reading' | 'read' | 'saving' | 'saved' | 'error';
  error: string | null;
  notes: string | null;
  suggestions: Suggestion[];
  /** true once the file is in the project's documents, so a retry adds only the jobs */
  docSaved: boolean;
};

const ACCEPTED = ['pdf', 'png', 'jpg', 'jpeg', 'webp', 'docx', 'xlsx', 'xls', 'csv'];
const MAX_BYTES = 15 * 1024 * 1024;

const numText = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v));
const numOrNull = (s: string): number | null => {
  if (s.trim() === '') return null;
  const n = Number(s.replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};

const newId = () => Math.random().toString(36).slice(2);

export function ProjectDocumentQueue({
  projectUuid,
  brands,
  insiderMissing,
  onJobsAdded,
  busy,
  setBusy,
  setMessage,
}: {
  projectUuid: string;
  brands: BrandOption[];
  insiderMissing: boolean;
  onJobsAdded: () => Promise<void>;
  busy: boolean;
  setBusy: (b: boolean) => void;
  setMessage: (m: string | null) => void;
}) {
  const [queue, setQueue] = useState<QueuedFile[]>([]);
  const [dragging, setDragging] = useState(false);
  const [documentTypes, setDocumentTypes] = useState<Array<{ uuid: string; name: string }>>([]);
  const [docTypeUuid, setDocTypeUuid] = useState('');
  const [docDate, setDocDate] = useState('');

  useEffect(() => {
    setDocDate(new Date().toISOString().slice(0, 10));
    fetch('/api/document-types', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { documentTypes: [] }))
      .then((b) => setDocumentTypes(b.documentTypes || []))
      .catch(() => setDocumentTypes([]));
  }, []);

  const update = (id: string, patch: Partial<QueuedFile>) =>
    setQueue((list) => list.map((q) => (q.id === id ? { ...q, ...patch } : q)));

  const addFiles = (list: FileList | File[]) => {
    const rejected: string[] = [];
    const accepted: QueuedFile[] = [];
    for (const file of Array.from(list)) {
      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      if (!ACCEPTED.includes(ext)) rejected.push(`${file.name} (type not supported)`);
      else if (file.size === 0) rejected.push(`${file.name} (empty)`);
      else if (file.size > MAX_BYTES) rejected.push(`${file.name} (larger than 15 MB)`);
      else accepted.push({ id: newId(), file, status: 'ready', error: null, notes: null, suggestions: [], docSaved: false });
    }
    if (accepted.length) setQueue((q) => [...q, ...accepted]);
    setMessage(rejected.length ? `Not added: ${rejected.join(', ')}` : null);
  };

  const remove = (id: string) => setQueue((list) => list.filter((q) => q.id !== id));

  const needsType = () => {
    if (!docTypeUuid || !docDate) {
      setMessage('Choose the document type and date first.');
      return true;
    }
    return false;
  };

  /** Saves one file to the project's documents (no AI). */
  const uploadOne = async (q: QueuedFile): Promise<boolean> => {
    if (needsType()) return false;
    update(q.id, { status: 'saving', error: null });
    try {
      await uploadProjectDocument({ projectUuid, file: q.file, documentTypeUuid: docTypeUuid, documentDate: docDate });
      update(q.id, { status: 'saved', docSaved: true });
      return true;
    } catch (e) {
      update(q.id, { status: 'error', error: e instanceof Error ? e.message : 'The file could not be saved' });
      return false;
    }
  };

  /** Reads one file with AI. Nothing is saved here. */
  const readOne = async (q: QueuedFile): Promise<void> => {
    update(q.id, { status: 'reading', error: null, suggestions: [], notes: null });
    try {
      const form = new FormData();
      form.append('file', q.file);
      const res = await fetch('/api/project-jobs/suggest', { method: 'POST', body: form });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'The document could not be read');
      update(q.id, {
        status: 'read',
        notes: body.notes || null,
        suggestions: body.jobs.map((j: JobDraft) => ({ ...j, selected: true })),
        error: body.jobs.length === 0 ? 'No lifts were found in this document.' : null,
      });
    } catch (e) {
      update(q.id, { status: 'error', error: e instanceof Error ? e.message : 'The document could not be read' });
    }
  };

  const uploadAll = async () => {
    if (needsType()) return;
    setBusy(true);
    setMessage(null);
    for (const q of queue.filter((x) => !x.docSaved)) await uploadOne(q);
    setBusy(false);
  };

  const readAll = async () => {
    setBusy(true);
    setMessage(null);
    for (const q of queue.filter((x) => x.status === 'ready' || x.status === 'error')) await readOne(q);
    setBusy(false);
  };

  /** The person agreed for this file: save the document (if not saved yet), then add the ticked jobs. */
  const agree = async (q: QueuedFile) => {
    const chosen = q.suggestions.filter((s) => s.selected).map(({ selected: _selected, ...rest }) => rest);
    if (chosen.length === 0 || needsType()) return;
    setBusy(true);
    setMessage(null);
    if (!q.docSaved) {
      const saved = await uploadOne(q);
      if (!saved) {
        setBusy(false);
        return;
      }
    }
    try {
      const res = await fetch('/api/project-jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectUuid, jobs: chosen }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to add the jobs');
      setQueue((list) => list.filter((x) => x.id !== q.id));
      setMessage(`${q.file.name}: document saved and ${body.created} job(s) added.`);
      await onJobsAdded();
    } catch (e) {
      update(q.id, { status: 'error', error: `Document saved, but the jobs were not added: ${e instanceof Error ? e.message : 'unknown error'}` });
    } finally {
      setBusy(false);
    }
  };

  const shiftSelect = useShiftSelect<string>();
  const updateSuggestion = (id: string, index: number, patch: Partial<Suggestion>) =>
    setQueue((list) =>
      list.map((q) =>
        q.id === id ? { ...q, suggestions: q.suggestions.map((s, i) => (i === index ? { ...s, ...patch } : s)) } : q
      )
    );

  const readyCount = queue.filter((x) => x.status === 'ready' || x.status === 'error').length;
  const unsavedCount = queue.filter((x) => !x.docSaved).length;

  return (
    <div className="space-y-3">
      <div>
        <h2 className="flex items-center gap-2 font-medium"><Sparkles className="h-4 w-4" />{' '}{lt('Documents of this project')}</h2>
        <p className="text-xs text-muted-foreground">
          {lt('Drop quotations, offers, invoices or specifications here (PDF, image, Word, Excel or CSV, up to 15 MB each). Upload them only, or read them with AI: the AI suggests the lifts in each file, and you agree per file. Nothing is saved before you upload or agree.')}
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1">
          <span className="block text-xs text-muted-foreground">{lt('Document type')}</span>
          <Select value={docTypeUuid} onValueChange={setDocTypeUuid}>
            <SelectTrigger className="h-8 w-56 text-xs"><SelectValue placeholder={lt('Choose type…')} /></SelectTrigger>
            <SelectContent>
              {documentTypes.map((t) => <SelectItem key={t.uuid} value={t.uuid}>{t.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </label>
        <label className="space-y-1">
          <span className="block text-xs text-muted-foreground">{lt('Document date')}</span>
          <Input type="date" className="h-8 w-40 text-xs" value={docDate} onChange={(e) => setDocDate(e.target.value)} />
        </label>
      </div>

      <label
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); addFiles(e.dataTransfer.files); }}
        className={`flex cursor-pointer flex-col items-center justify-center gap-1 rounded-md border-2 border-dashed p-6 text-center text-sm transition-colors ${dragging ? 'border-primary bg-primary/5' : 'border-muted-foreground/30 hover:bg-muted/40'}`}
      >
        <Upload className="h-5 w-5 text-muted-foreground" />
        <span>{lt('Drop files here, or click to choose several')}</span>
        <input
          type="file"
          multiple
          accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx,.xls,.csv"
          className="hidden"
          onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ''; }}
        />
      </label>

      {queue.length > 0 && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">{queue.length}{' '}{lt('file(s) ·')}{' '}{unsavedCount}{' '}{lt('not yet saved')}</span>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={uploadAll} disabled={busy || unsavedCount === 0 || !docTypeUuid}>
                <FileUp className="mr-1 h-3.5 w-3.5" />{' '}{lt('Upload all (no AI)')}
              </Button>
              <Button size="sm" variant="outline" onClick={readAll} disabled={busy || readyCount === 0 || insiderMissing}>
                <Sparkles className="mr-1 h-3.5 w-3.5" />{' '}{lt('Read all with AI')}
              </Button>
            </div>
          </div>

          <ul className="divide-y rounded-md border">
            {queue.map((q) => (
              <li key={q.id} className="space-y-3 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <div className="min-w-0">
                    <div className="truncate font-medium">{q.file.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {(q.file.size / 1024).toFixed(0)} KB ·{' '}
                      {q.status === 'ready' && 'ready'}
                      {q.status === 'reading' && 'reading with AI…'}
                      {q.status === 'read' && 'read: check the jobs below'}
                      {q.status === 'saving' && 'saving…'}
                      {q.status === 'saved' && 'saved to the project documents'}
                      {q.status === 'error' && 'needs attention'}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    {!q.docSaved && (
                      <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => uploadOne(q)} disabled={busy || !docTypeUuid}>
                        {lt('Upload only')}
                      </Button>
                    )}
                    {(q.status === 'ready' || q.status === 'error') && (
                      <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => readOne(q)} disabled={busy || insiderMissing}>
                        {lt('Read with AI')}
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={() => remove(q.id)} disabled={busy} aria-label={lt('Remove from list')}>
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>

                {q.error && <div className="rounded bg-amber-50 p-2 text-xs text-amber-800">{q.error}</div>}
                {q.notes && <div className="rounded bg-muted/40 p-2 text-xs">{q.notes}</div>}

                {q.suggestions.length > 0 && (
                  <div className="space-y-2">
                    <label className="flex items-center gap-2 text-xs text-muted-foreground">
                      {lt('Brand for all ticked lifts')}
                      <BrandSelect
                        className="h-7 w-40"
                        brands={brands}
                        value={(() => {
                          const ticked = q.suggestions.filter((s) => s.selected);
                          const first = ticked[0]?.brand_uuid ?? null;
                          return ticked.every((s) => s.brand_uuid === first) ? first : null;
                        })()}
                        onChange={(brand_uuid) =>
                          update(q.id, { suggestions: q.suggestions.map((s) => (s.selected ? { ...s, brand_uuid } : s)) })
                        }
                      />
                    </label>
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="w-10"></TableHead>
                            <TableHead>{lt('Job')}</TableHead>
                            <TableHead>{lt('Factory no.')}</TableHead>
                            <TableHead>{lt('Brand')}</TableHead>
                            <TableHead>{lt('Model')}</TableHead>
                            <TableHead>{lt('Floors')}</TableHead>
                            <TableHead>{lt('Stops')}</TableHead>
                            <TableHead>{lt('Speed m/s')}</TableHead>
                            <TableHead>{lt('Travel mm')}</TableHead>
                            <TableHead>{lt('Factory cost (one lift)')}</TableHead>
                            <TableHead>{lt('Selling price (one lift)')}</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {q.suggestions.map((s, i) => (
                            <TableRow key={i} className={s.selected ? '' : 'opacity-50'}>
                              <TableCell>
                                <Checkbox
                                  checked={s.selected}
                                  {...shiftSelect(`${q.id}|${i}`, () => q.suggestions.map((_, n) => `${q.id}|${n}`), Boolean(s.selected), (ids, selected) =>
                                    ids.forEach((key) => updateSuggestion(q.id, Number(key.split('|').pop()), { selected })))}
                                  onCheckedChange={(v) => updateSuggestion(q.id, i, { selected: v === true })}
                                />
                              </TableCell>
                              <TableCell><Input className="h-7 w-28 text-xs" value={s.job_name} onChange={(e) => updateSuggestion(q.id, i, { job_name: e.target.value })} /></TableCell>
                              <TableCell><Input className="h-7 w-28 text-xs" value={s.factory_no ?? ''} onChange={(e) => updateSuggestion(q.id, i, { factory_no: e.target.value || null })} /></TableCell>
                              <TableCell><BrandSelect className="h-7 w-28" brands={brands} value={s.brand_uuid} onChange={(brand_uuid) => updateSuggestion(q.id, i, { brand_uuid })} /></TableCell>
                              <TableCell><Input className="h-7 w-32 text-xs" value={s.model ?? ''} onChange={(e) => updateSuggestion(q.id, i, { model: e.target.value || null })} /></TableCell>
                              <TableCell><Input className="h-7 w-16 text-xs" value={numText(s.floors)} onChange={(e) => updateSuggestion(q.id, i, { floors: numOrNull(e.target.value) })} /></TableCell>
                              <TableCell><Input className="h-7 w-16 text-xs" value={numText(s.stops)} onChange={(e) => updateSuggestion(q.id, i, { stops: numOrNull(e.target.value) })} /></TableCell>
                              <TableCell><Input className="h-7 w-20 text-xs" value={numText(s.speed_ms)} onChange={(e) => updateSuggestion(q.id, i, { speed_ms: numOrNull(e.target.value) })} /></TableCell>
                              <TableCell><Input className="h-7 w-24 text-xs" value={numText(s.travel_mm)} onChange={(e) => updateSuggestion(q.id, i, { travel_mm: numOrNull(e.target.value) })} /></TableCell>
                              <TableCell><Input className="h-7 w-28 text-xs" value={numText(s.factory_cost)} onChange={(e) => updateSuggestion(q.id, i, { factory_cost: numOrNull(e.target.value) })} /></TableCell>
                              <TableCell><Input className="h-7 w-28 text-xs" value={numText(s.selling_price)} onChange={(e) => updateSuggestion(q.id, i, { selling_price: numOrNull(e.target.value) })} /></TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                        {(() => {
                          const { all } = suggestionTotals(q.suggestions, brands);
                          return (
                            <TableFooter>
                              <TableRow className="text-xs font-semibold">
                                <TableCell colSpan={9}>
                                  {lt('Total:')}{' '}{all.lifts}{' '}{lt('of')}{' '}{q.suggestions.length}{' '}{lt('lift')}{q.suggestions.length === 1 ? '' : plS()}{' '}{lt('ticked')}
                                </TableCell>
                                <TableCell><SumText sum={all.factoryCost} missing={all.noFactoryCost} lifts={all.lifts} /></TableCell>
                                <TableCell><SumText sum={all.sellingPrice} missing={all.noSellingPrice} lifts={all.lifts} /></TableCell>
                              </TableRow>
                            </TableFooter>
                          );
                        })()}
                      </Table>
                    </div>
                    {(() => {
                      const { all, byModel } = suggestionTotals(q.suggestions, brands);
                      if (all.lifts === 0) return null;
                      return (
                        <div className="max-w-xl rounded border">
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead className="h-8 text-xs">{lt('Brand · model (ticked lifts)')}</TableHead>
                                <TableHead className="h-8 text-right text-xs">{lt('Lifts')}</TableHead>
                                <TableHead className="h-8 text-right text-xs">{lt('Factory cost total')}</TableHead>
                                <TableHead className="h-8 text-right text-xs">{lt('Selling price total')}</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {byModel.map(([model, t]) => (
                                <TableRow key={model} className="text-xs">
                                  <TableCell className="py-1.5">{model}</TableCell>
                                  <TableCell className="py-1.5 text-right">{t.lifts}</TableCell>
                                  <TableCell className="py-1.5 text-right"><SumText sum={t.factoryCost} missing={t.noFactoryCost} lifts={t.lifts} /></TableCell>
                                  <TableCell className="py-1.5 text-right"><SumText sum={t.sellingPrice} missing={t.noSellingPrice} lifts={t.lifts} /></TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                            <TableFooter>
                              <TableRow className="text-xs font-semibold">
                                <TableCell className="py-1.5">{lt('Total')}</TableCell>
                                <TableCell className="py-1.5 text-right">{all.lifts}</TableCell>
                                <TableCell className="py-1.5 text-right"><SumText sum={all.factoryCost} missing={all.noFactoryCost} lifts={all.lifts} /></TableCell>
                                <TableCell className="py-1.5 text-right"><SumText sum={all.sellingPrice} missing={all.noSellingPrice} lifts={all.lifts} /></TableCell>
                              </TableRow>
                            </TableFooter>
                          </Table>
                        </div>
                      );
                    })()}
                    <div className="flex items-center justify-between">
                      <p className="text-xs text-muted-foreground">{lt('Other specification values (shaft, car, doors, standard) are kept from the document and saved with each job.')}</p>
                      <div className="flex gap-2">
                        <Button variant="outline" size="sm" onClick={() => update(q.id, { suggestions: [] })} disabled={busy}>{lt('Discard')}</Button>
                        <Button
                          size="sm"
                          onClick={() => agree(q)}
                          disabled={busy || q.suggestions.every((s) => !s.selected) || insiderMissing || !docTypeUuid || !docDate}
                        >
                          {lt('Save document and attach')}{' '}{q.suggestions.filter((s) => s.selected).length}{' '}{lt('job')}{q.suggestions.filter((s) => s.selected).length === 1 ? '' : plS()}
                        </Button>
                      </div>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
