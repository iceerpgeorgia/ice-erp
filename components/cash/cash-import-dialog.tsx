'use client';

import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { lt } from '@/lib/i18n/client';
import { errorOf } from './use-cash-lookups';

type Line = { row: number; label: string; reason?: string };
type Preview = { ready: Line[]; duplicates: Line[]; errors: Line[] };

function Lines({ title, lines, tone }: { title: string; lines: Line[]; tone: string }) {
  if (lines.length === 0) return null;
  return (
    <div className="space-y-1">
      <p className={`text-sm font-medium ${tone}`}>
        {title}: {lines.length}
      </p>
      <ul className="max-h-40 overflow-y-auto rounded border p-2 text-xs">
        {lines.map((l) => (
          <li key={l.row} className="py-0.5">
            {lt('Row {v0}', { v0: l.row })} · {l.label}
            {l.reason && <span className="text-red-700"> — {l.reason}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Many cash transactions from the Excel template: checked first, saved only on request. */
export function CashImportDialog({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: (count: number) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [includeExisting, setIncludeExisting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setFile(null);
    setPreview(null);
    setIncludeExisting(false);
    setError(null);
    onClose();
  };

  const send = async (chosen: File, dryRun: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('file', chosen);
      form.append('dryRun', String(dryRun));
      form.append('includeExisting', String(includeExisting));
      const res = await fetch('/api/cash-transactions/import', { method: 'POST', body: form });
      if (!res.ok) {
        setError(await errorOf(res, lt('The file could not be uploaded')));
        return;
      }
      const data = await res.json();
      if (dryRun) setPreview(data);
      else {
        close();
        onSaved(data.saved);
      }
    } catch {
      setError(lt('The file could not be uploaded'));
    } finally {
      setBusy(false);
    }
  };

  const count = preview ? preview.ready.length - (includeExisting ? 0 : preview.duplicates.length) : 0;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !busy && close()}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{lt('Upload cash transactions')}</DialogTitle>
          <DialogDescription>{lt('Fill the Excel template, then upload it. The rows are checked before anything is saved.')}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" asChild>
            <a href="/api/cash-transactions/import" download>
              {lt('Download template')}
            </a>
          </Button>
          <input
            ref={input}
            type="file"
            accept=".xlsx"
            className="hidden"
            onChange={(e) => {
              const chosen = e.target.files?.[0];
              e.target.value = '';
              if (!chosen) return;
              setFile(chosen);
              setPreview(null);
              void send(chosen, true);
            }}
          />
          <Button onClick={() => input.current?.click()} disabled={busy}>
            {lt('Choose file')}
          </Button>
          {file && <span className="truncate text-sm text-muted-foreground">{file.name}</span>}
        </div>
        {busy && <p className="text-sm text-muted-foreground">{lt('Checking...')}</p>}
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {lt(error)}
          </p>
        )}
        {preview && (
          <div className="space-y-3">
            <Lines title={lt('Rows that cannot be saved')} lines={preview.errors} tone="text-red-700" />
            <Lines title={lt('Already in the ledger')} lines={preview.duplicates} tone="text-amber-700" />
            {preview.duplicates.length > 0 && (
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={includeExisting} onCheckedChange={(v) => setIncludeExisting(Boolean(v))} />
                {lt('Save these again too')}
              </label>
            )}
            <p className="text-sm font-medium">{lt('Ready to save: {v0}', { v0: count })}</p>
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={close} disabled={busy}>
            {lt('Cancel')}
          </Button>
          <Button onClick={() => file && void send(file, false)} disabled={busy || !file || count === 0}>
            {lt('Save')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
