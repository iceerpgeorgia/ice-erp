'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, FileSearch, Loader2, X } from 'lucide-react';
import { Button } from '@/components/figma/ui/button';
import { Input } from '@/components/figma/ui/input';
import { lt } from '@/lib/i18n/client';
import type { ProjectDocumentSuggestion } from '@/lib/projects/document-suggest';
import { uploadProjectDocument } from './upload-project-document';

// Add Project → "Fill from document": the person uploads an invoice, contract or offer, Claude Haiku
// reads it (POST /api/projects/suggest-from-document) and the form is filled with what it found.
// Nothing is saved until the person saves the project; the document is then always saved to it as a
// project attachment (its type and date are checked before the project is created).

const ACCEPT = '.pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx,.xls,.csv';

export type PendingProjectDocument = {
  file: File;
  documentTypeUuid: string;
  /** yyyy-mm-dd */
  documentDate: string;
};

/** Checked before the project is created: the document needs a type and a date to be attached. */
export function pendingProjectDocumentProblem(pending: PendingProjectDocument | null): string | null {
  if (!pending) return null;
  if (!pending.documentTypeUuid || !pending.documentDate) {
    return lt('Choose the document type and date under Fill from document: the document is saved to the project.');
  }
  return null;
}

/** Saves the read document to the newly created project as a project attachment (one retry). */
export async function savePendingProjectDocument(projectUuid: string | null | undefined, pending: PendingProjectDocument | null): Promise<string | null> {
  if (!pending) return null;
  if (!projectUuid) return lt('The project was saved, but the document was not: {v0}', { v0: lt('the new project was not returned') });
  const problem = pendingProjectDocumentProblem(pending);
  if (problem) return problem;
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await uploadProjectDocument({ projectUuid, file: pending.file, documentTypeUuid: pending.documentTypeUuid, documentDate: pending.documentDate });
      return null;
    } catch (error) {
      lastError = error;
    }
  }
  return lt('The project was saved, but the document was not: {v0}', { v0: lastError instanceof Error ? lastError.message : String(lastError) });
}

type Props = {
  /** Called with the suggestion; the parent fills its form fields. */
  onSuggestion: (suggestion: ProjectDocumentSuggestion) => void;
  pending: PendingProjectDocument | null;
  onPendingChange: (pending: PendingProjectDocument | null) => void;
  /** Shown under the summary when the parent could not apply something (e.g. a fixed insider). */
  warnings?: string[];
};

export function ProjectFromDocument({ onSuggestion, pending, onPendingChange, warnings = [] }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProjectDocumentSuggestion | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [documentTypes, setDocumentTypes] = useState<Array<{ uuid: string; name: string }>>([]);
  // The read takes seconds; the form (and its option lists) may change meanwhile, so the answer is
  // applied with the parent's latest handler, not the one from the moment of the upload.
  const onSuggestionRef = useRef(onSuggestion);
  onSuggestionRef.current = onSuggestion;

  useEffect(() => {
    fetch('/api/document-types', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { documentTypes: [] }))
      .then((b) => setDocumentTypes(b.documentTypes || []))
      .catch(() => setDocumentTypes([]));
  }, []);

  // A new dialog session starts empty.
  useEffect(() => {
    if (!pending) {
      setResult(null);
      setError(null);
    }
  }, [pending]);

  const read = async (file: File) => {
    setReading(true);
    setError(null);
    setResult(null);
    try {
      const body = new FormData();
      body.append('file', file);
      const res = await fetch('/api/projects/suggest-from-document', { method: 'POST', body });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || lt('The document could not be read'));
      const suggestion = data as ProjectDocumentSuggestion;
      setResult(suggestion);
      onPendingChange({
        file,
        documentTypeUuid: suggestion.document.documentTypeUuid || '',
        documentDate: suggestion.document.date || new Date().toISOString().slice(0, 10),
      });
      onSuggestionRef.current(suggestion);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      onPendingChange(null);
    } finally {
      setReading(false);
    }
  };

  const clear = () => {
    setResult(null);
    setError(null);
    onPendingChange(null);
    if (inputRef.current) inputRef.current.value = '';
  };

  const money = (v: number | null, code: string | null) =>
    v == null ? '—' : `${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${code ? ` ${code}` : ''}`;
  const fmtDate = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '—');

  return (
    <div
      className={`rounded-md border border-dashed p-3 text-sm transition-colors ${dragOver ? 'border-primary bg-primary/10' : 'border-input bg-muted/30'}`}
      onDragOver={(e) => {
        if (!Array.from(e.dataTransfer.types).includes('Files')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = reading ? 'none' : 'copy';
        if (!dragOver) setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false);
      }}
      onDrop={(e) => {
        if (!Array.from(e.dataTransfer.types).includes('Files')) return;
        e.preventDefault();
        setDragOver(false);
        if (reading) return;
        const files = Array.from(e.dataTransfer.files);
        if (files.length === 0) return;
        if (files.length > 1) {
          setError(lt('Drop one document at a time.'));
          return;
        }
        const file = files[0];
        const ext = file.name.includes('.') ? `.${file.name.split('.').pop()!.toLowerCase()}` : '';
        if (!ACCEPT.split(',').includes(ext)) {
          setError(lt('This file type cannot be read. Use PDF, an image (PNG, JPG, WEBP), Word (.docx), Excel or CSV.'));
          return;
        }
        if (inputRef.current) inputRef.current.value = '';
        void read(file);
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void read(file);
          }}
        />
        <Button type="button" variant="outline" size="sm" disabled={reading} onClick={() => inputRef.current?.click()}>
          {reading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <FileSearch className="h-4 w-4 mr-2" />}
          {reading ? lt('Reading the document…') : lt('Fill from document (AI)')}
        </Button>
        {pending && !reading && (
          <span className="flex min-w-0 items-center gap-1 text-muted-foreground">
            <span className="truncate max-w-[260px]" title={pending.file.name}>{pending.file.name}</span>
            <button type="button" className="rounded p-0.5 hover:bg-muted" onClick={clear} aria-label={lt('Remove the document')}>
              <X className="h-3.5 w-3.5" />
            </button>
          </span>
        )}
        {!pending && !reading && (
          <span className="text-xs text-muted-foreground">{dragOver ? lt('Drop the document here') : lt('Invoice, contract or offer (PDF, image, Word, Excel): choose it or drag it here. The fields are filled for you to check.')}</span>
        )}
      </div>

      {error && <p className="mt-2 text-xs text-red-600">{error}</p>}

      {result && (
        <div className="mt-3 space-y-2">
          <dl className="grid grid-cols-[max-content_1fr] gap-x-3 gap-y-1 text-xs">
            <dt className="text-muted-foreground">{lt('Document')}</dt>
            <dd>{[result.document.kind, result.document.number, fmtDate(result.document.date)].filter((x) => x && x !== '—').join(' · ')}</dd>
            <dt className="text-muted-foreground">{lt('Counteragent')}</dt>
            <dd>
              {result.customer?.label ? (
                result.customer.label
              ) : (
                <span className="text-amber-700">
                  {result.customer?.name || result.customer?.taxId
                    ? lt('Not in Counteragents: {v0}', {
                        v0: [result.customer?.name, result.customer?.taxId ? `(${result.customer.taxId})` : ''].filter(Boolean).join(' '),
                      })
                    : lt('Not found in the document')}
                </span>
              )}
            </dd>
            <dt className="text-muted-foreground">{lt('Insider')}</dt>
            <dd>{result.insider?.label || <span className="text-amber-700">{lt('Not found in the document')}</span>}</dd>
            <dt className="text-muted-foreground">{lt('Value')}</dt>
            <dd>{money(result.fields.value, result.document.currency)}</dd>
            <dt className="text-muted-foreground">{lt('Financial Code')}</dt>
            <dd>{result.financialCodeLabel || '—'}</dd>
            {result.notes && (
              <>
                <dt className="text-muted-foreground">{lt('Notes')}</dt>
                <dd>{result.notes}</dd>
              </>
            )}
          </dl>

          {result.possibleDuplicates.length > 0 && (
            <div className="flex gap-2 rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
              <AlertTriangle className="h-4 w-4 flex-shrink-0" />
              <div>
                <p>{lt('This customer already has a project with the same value. Check it is not the same project:')}</p>
                <ul className="mt-1 list-disc pl-4">
                  {result.possibleDuplicates.map((p) => (
                    <li key={p.projectUuid}>{p.projectIndex}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {warnings.length > 0 && (
            <ul className="list-disc pl-4 text-xs text-amber-700">
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}

          {pending && (
            <div className="flex flex-wrap items-center gap-2 border-t pt-2 text-xs">
              <span>{lt('Saved to the project as')}</span>
              <select
                className={`h-8 rounded-md border bg-background px-2 ${pending.documentTypeUuid ? 'border-input' : 'border-red-500'}`}
                value={pending.documentTypeUuid}
                onChange={(e) => onPendingChange({ ...pending, documentTypeUuid: e.target.value })}
                aria-label={lt('Document type')}
              >
                <option value="">{lt('Document type…')}</option>
                {documentTypes.map((d) => (
                  <option key={d.uuid} value={d.uuid}>{d.name}</option>
                ))}
              </select>
              <Input
                type="date"
                className={`h-8 w-[150px] ${pending.documentDate ? '' : 'border-red-500'}`}
                value={pending.documentDate}
                onChange={(e) => onPendingChange({ ...pending, documentDate: e.target.value })}
                aria-label={lt('Document date')}
              />
            </div>
          )}
          <p className="text-xs text-muted-foreground">{lt('Read by {v0}. Check every field before saving.', { v0: result.model })}</p>
        </div>
      )}
    </div>
  );
}
