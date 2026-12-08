'use client';

import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ProjectAttachments } from '@/components/figma/project-attachments';
import { lt } from '@/lib/i18n/client';

type Document = {
  linkUuid: string;
  attachmentUuid: string | null;
  fileName: string | null;
  documentTypeUuid: string | null;
  documentDate: string | null;
  documentNo: string | null;
  fileSizeBytes: number | null;
  createdAt: string | null;
};

/** The project's saved documents (quotations, invoices, certificates…), with upload through the same dialog as the Projects page. */
export function ProjectDocuments({ projectUuid }: { projectUuid: string }) {
  const [documents, setDocuments] = useState<Document[]>([]);
  const [typeNames, setTypeNames] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const [docsRes, typesRes] = await Promise.all([
        fetch(`/api/projects/attachments?projectUuid=${encodeURIComponent(projectUuid)}`, { cache: 'no-store' }),
        fetch('/api/document-types', { cache: 'no-store' }),
      ]);
      const docs = await docsRes.json();
      if (!docsRes.ok) throw new Error(docs.error || 'Failed to load documents');
      setDocuments(docs.attachments || []);
      const types = typesRes.ok ? await typesRes.json() : { documentTypes: [] };
      setTypeNames(Object.fromEntries((types.documentTypes || []).map((t: { uuid: string; name: string }) => [t.uuid, t.name])));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load documents');
    }
  }, [projectUuid]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted-foreground">{lt('Saved to the project when uploaded: quotations, offers, invoices and other documents.')}</p>
        <Button size="sm" onClick={() => setUploadOpen(true)}>
          <Upload className="mr-1 h-3.5 w-3.5" />{' '}{lt('Upload document')}
        </Button>
      </div>

      {error && <div className="rounded border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}

      {documents.length === 0 ? (
        <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">{lt('No documents yet.')}</div>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{lt('File')}</TableHead>
                <TableHead>{lt('Type')}</TableHead>
                <TableHead>{lt('Document date')}</TableHead>
                <TableHead>{lt('Number')}</TableHead>
                <TableHead className="text-right">{lt('Size')}</TableHead>
                <TableHead className="w-12"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {documents.map((d) => (
                <TableRow key={d.linkUuid}>
                  <TableCell className="font-medium">{d.fileName ?? '—'}</TableCell>
                  <TableCell>{d.documentTypeUuid ? typeNames[d.documentTypeUuid] ?? lt('Unknown') : '—'}</TableCell>
                  <TableCell>{d.documentDate ? String(d.documentDate).slice(0, 10) : '—'}</TableCell>
                  <TableCell>{d.documentNo ?? '—'}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {d.fileSizeBytes ? `${(d.fileSizeBytes / 1024).toFixed(0)} KB` : '—'}
                  </TableCell>
                  <TableCell>
                    {d.attachmentUuid && (
                      <a
                        href={`/api/attachments/${d.attachmentUuid}/open`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-7 w-7 items-center justify-center rounded border hover:bg-muted"
                        title={lt('Open document')}
                      >
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {uploadOpen && (
        <ProjectAttachments
          projectUuid={projectUuid}
          hideTrigger
          initiallyOpen
          onOpenChange={(open) => {
            if (!open) {
              setUploadOpen(false);
              load();
            }
          }}
        />
      )}
    </div>
  );
}
