'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Paperclip, Trash2, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { lt } from '@/lib/i18n/client';

type Attachment = {
  linkUuid: string;
  attachmentUuid: string;
  fileName: string;
  mimeType: string | null;
  fileSizeBytes: number | null;
  storageBucket: string | null;
  storagePath: string;
  documentTypeUuid: string | null;
  documentDate: string | null;
  documentNo: string | null;
  documentValue: number | null;
  documentCurrencyUuid: string | null;
  isPrimary: boolean;
  metadata: any;
  createdAt: string;
  updatedAt: string;
};

type DocumentType = {
  uuid: string;
  name: string;
  requireDate?: boolean;
  requireValue?: boolean;
  requireCurrency?: boolean;
  requireDocumentNo?: boolean;
  requireProject?: boolean;
};
type Currency = { uuid: string; code: string; name: string };
type ProjectJob = { jobUuid: string; jobName: string; factoryNo: string | null };

type ParsedCertificateFields = {
  certificateNo: string | null;
  reportNo: string | null;
  liftNo: string | null;
  inspectionDate: string | null;
  issueDate: string | null;
  validUntil: string | null;
};

type AutoAttachResult = {
  fileName: string;
  status: 'attached' | 'skipped' | 'error';
  reason?: string;
  jobName?: string;
  liftNo?: string;
  documentNo?: string;
  documentDate?: string;
};

const LIFT_CERT_DOC_TYPE_UUID = '77e8c811-3b1c-409d-a1e4-7cc40e1b0132';

function normalizeLiftIdentifier(value: string | null | undefined): string {
  if (!value) return '';
  return String(value).toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function parseDateToIso(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = String(value).match(/(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
  if (!match) return null;
  const day = match[1].padStart(2, '0');
  const month = match[2].padStart(2, '0');
  const year = match[3];
  return `${year}-${month}-${day}`;
}

function parseCertificateFields(rawText: string): ParsedCertificateFields {
  const text = String(rawText || '').replace(/\u00a0/g, ' ');

  const certNoMatch = text.match(/ინსპექტირების\s*სერტიფიკატი\s*№?\s*([A-Z0-9-]{3,})/i);
  const reportNoMatch = text.match(/ინსპექტირების\s*ანგარიში\s*№?\s*([A-Z0-9-]{3,})/i);

  const liftCandidates = Array.from(
    text.matchAll(/(?:ლიფტი|LIFT)\s*(?:N[Oo]|NO|№|#)?\s*[-–—:]*\s*([A-Z0-9-]{4,})/gi),
  )
    .map((match) => match[1]?.toUpperCase())
    .filter((value): value is string => Boolean(value));

  // Prefer serial-like candidates that include digits (e.g. D022360E) over brand words.
  const liftNo =
    liftCandidates.find((candidate) => /\d/.test(candidate)) ??
    liftCandidates[0] ??
    null;

  const inspectionDateMatch = text.match(/ინსპექტირების\s*თარიღი\s*[:\-]?\s*(\d{1,2}[./-]\d{1,2}[./-]\d{4})/i);
  const issueDateMatch = text.match(/სერტ\.?\s*გაცემის\s*თარიღი\s*[:\-]?\s*(\d{1,2}[./-]\d{1,2}[./-]\d{4})/i);
  const validUntilMatch = text.match(/მოქმედებაშია\s*(\d{1,2}[./-]\d{1,2}[./-]\d{4})/i);

  return {
    certificateNo: certNoMatch?.[1] ?? null,
    reportNo: reportNoMatch?.[1] ?? null,
    liftNo,
    inspectionDate: parseDateToIso(inspectionDateMatch?.[1]),
    issueDate: parseDateToIso(issueDateMatch?.[1]),
    validUntil: parseDateToIso(validUntilMatch?.[1]),
  };
}

function findMatchingJobsByLiftNo(liftNo: string | null, jobs: ProjectJob[]): ProjectJob[] {
  const liftKey = normalizeLiftIdentifier(liftNo);
  if (!liftKey) return [];

  const exact = jobs.filter((job) => normalizeLiftIdentifier(job.factoryNo) === liftKey);
  if (exact.length > 0) return exact;

  // Fallback for minor OCR noise around separators.
  return jobs.filter((job) => {
    const factoryKey = normalizeLiftIdentifier(job.factoryNo);
    if (!factoryKey || factoryKey.length < 4) return false;
    return factoryKey.includes(liftKey) || liftKey.includes(factoryKey);
  });
}

export type ProjectAttachmentsProps = {
  projectUuid: string;
  projectName?: string | null;
  /** Defer fetching the count until the badge scrolls into view (default true). */
  lazyLoad?: boolean;
  /** Open the dialog automatically on mount (used by the create-project flow). */
  initiallyOpen?: boolean;
  /** Callback when the dialog open state changes. */
  onOpenChange?: (open: boolean) => void;
  /** Callback whenever the count changes. */
  onAttachmentsChange?: (count: number) => void;
  /** If true, render only an icon trigger (no count chip). */
  iconOnly?: boolean;
  /** Optional initial count (e.g. from a bulk-counts fetch) to skip the per-row API call. */
  initialCount?: number | null;
  /** Optional className for the trigger button wrapper. */
  className?: string;
  /** Optional title for the trigger button. */
  triggerTitle?: string;
  /** When true, render only the dialog (no trigger button). Pair with `initiallyOpen` and `onOpenChange` for controlled use. */
  hideTrigger?: boolean;
  /** When true, hide the upload form / "Add" button so users cannot create new project attachments from this surface. */
  disableUpload?: boolean;
};

export function ProjectAttachments({
  projectUuid,
  projectName,
  lazyLoad = true,
  initiallyOpen = false,
  onOpenChange,
  onAttachmentsChange,
  iconOnly = false,
  initialCount = null,
  className,
  triggerTitle,
  hideTrigger = false,
  disableUpload = false,
}: ProjectAttachmentsProps) {
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [count, setCount] = useState<number>(initialCount ?? 0);
  const [documentTypes, setDocumentTypes] = useState<DocumentType[]>([]);
  const [currencies, setCurrencies] = useState<Currency[]>([]);
  const [projectJobs, setProjectJobs] = useState<ProjectJob[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [autoAttachRunning, setAutoAttachRunning] = useState(false);
  const [isDialogOpen, setIsDialogOpen] = useState(initiallyOpen);
  const [showUploadForm, setShowUploadForm] = useState(false);
  const [showAutoAttachForm, setShowAutoAttachForm] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [autoAttachFiles, setAutoAttachFiles] = useState<File[]>([]);
  const [autoAttachDocumentTypeUuid, setAutoAttachDocumentTypeUuid] = useState<string>('');
  const [autoAttachResults, setAutoAttachResults] = useState<AutoAttachResult[]>([]);
  const [selectedDocumentType, setSelectedDocumentType] = useState<string>('');
  const [documentDate, setDocumentDate] = useState<string>('');
  const [documentNo, setDocumentNo] = useState<string>('');
  const [documentValue, setDocumentValue] = useState<string>('');
  const [documentCurrency, setDocumentCurrency] = useState<string>('');
  const [dialogMounted, setDialogMounted] = useState(initiallyOpen);
  const [isMounted, setIsMounted] = useState(false);
  const [editingAttachment, setEditingAttachment] = useState<Attachment | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const hasFetchedRef = useRef(false);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  // Sync initialCount changes (when bulk-counts arrive)
  useEffect(() => {
    if (initialCount !== null && initialCount !== undefined) {
      setCount(initialCount);
      hasFetchedRef.current = true;
    }
  }, [initialCount]);

  // Lazy-load count via IntersectionObserver
  useEffect(() => {
    if (!lazyLoad) return;
    if (initialCount !== null && initialCount !== undefined) return;
    hasFetchedRef.current = false;
    const el = containerRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && !hasFetchedRef.current) {
          hasFetchedRef.current = true;
          loadAttachmentCount();
          observer.disconnect();
        }
      },
      { rootMargin: '200px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectUuid, lazyLoad, initialCount]);

  const loadAttachmentCount = async () => {
    if (!projectUuid) return;
    try {
      const response = await fetch(
        `/api/projects/attachments?projectUuid=${encodeURIComponent(projectUuid)}`,
        { cache: 'no-store' },
      );
      if (!response.ok) return;
      const data = await response.json();
      const list = data.attachments || [];
      setAttachments(list);
      setCount(list.length);
      onAttachmentsChange?.(list.length);
    } catch (error) {
      console.error('Error loading project attachment count:', error);
    }
  };

  const loadAttachments = async () => {
    if (!projectUuid) return;
    setLoading(true);
    try {
      const response = await fetch(
        `/api/projects/attachments?projectUuid=${encodeURIComponent(projectUuid)}`,
        { cache: 'no-store' },
      );
      if (!response.ok) throw new Error('Failed to load attachments');
      const data = await response.json();
      setAttachments(data.attachments || []);
      setCount((data.attachments || []).length);
      onAttachmentsChange?.((data.attachments || []).length);
    } catch (error) {
      console.error('Error loading project attachments:', error);
      setAttachments([]);
    } finally {
      setLoading(false);
    }
  };

  const loadDocumentTypes = async () => {
    try {
      const response = await fetch('/api/document-types');
      if (!response.ok) throw new Error('Failed to load document types');
      const result = await response.json();
      setDocumentTypes(result.documentTypes || []);
    } catch {
      setDocumentTypes([]);
    }
  };

  const loadCurrencies = async () => {
    try {
      const response = await fetch('/api/currencies');
      if (!response.ok) throw new Error('Failed to load currencies');
      const result = await response.json();
      setCurrencies(result.data || result.currencies || []);
    } catch {
      setCurrencies([]);
    }
  };

  const loadProjectJobs = async () => {
    if (!projectUuid) {
      setProjectJobs([]);
      return;
    }
    try {
      const response = await fetch(`/api/jobs?projectUuid=${encodeURIComponent(projectUuid)}`, {
        credentials: 'include',
        cache: 'no-store',
      });
      if (!response.ok) {
        setProjectJobs([]);
        return;
      }
      const data = await response.json();
      const jobs = Array.isArray(data)
        ? data.map((row: any) => ({
            jobUuid: String(row.jobUuid || row.job_uuid || ''),
            jobName: String(row.jobName || row.job_name || ''),
            factoryNo: row.factoryNo ? String(row.factoryNo) : row.factory_no ? String(row.factory_no) : null,
          }))
        : [];
      setProjectJobs(jobs.filter((j: ProjectJob) => Boolean(j.jobUuid)));
    } catch (error) {
      console.error('Error loading project jobs for auto-attach:', error);
      setProjectJobs([]);
    }
  };

  const openDialog = () => {
    setDialogMounted(true);
    setIsDialogOpen(true);
    onOpenChange?.(true);
  };
  const closeDialog = (open: boolean) => {
    setIsDialogOpen(open);
    onOpenChange?.(open);
  };

  useEffect(() => {
    if (isDialogOpen && dialogMounted) {
      loadAttachments();
      loadDocumentTypes();
      loadCurrencies();
      loadProjectJobs();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDialogOpen, dialogMounted]);

  // Honor initiallyOpen prop changes (e.g. when create-project triggers)
  useEffect(() => {
    if (initiallyOpen && !isDialogOpen) {
      openDialog();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initiallyOpen]);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) setSelectedFile(e.target.files[0]);
  };

  const handleAutoAttachFilesSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    setAutoAttachFiles(files);
    setAutoAttachResults([]);
  };

  const runOcrForFile = async (file: File): Promise<string> => {
    const formData = new FormData();
    formData.append('file', file);
    const response = await fetch('/api/payments/attachments/ocr', {
      method: 'POST',
      credentials: 'include',
      body: formData,
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err?.error || 'OCR failed');
    }
    const payload = await response.json();
    return String(payload?.rawText || '');
  };

  const uploadJobAttachmentWithMetadata = async (params: {
    file: File;
    jobUuid: string;
    documentTypeUuid: string;
    documentDate?: string | null;
    documentNo?: string | null;
    metadata: Record<string, any>;
  }) => {
    const uploadUrlResponse = await fetch('/api/jobs/attachments/upload', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jobUuid: params.jobUuid,
        fileName: params.file.name,
        documentTypeUuid: params.documentTypeUuid,
        documentDate: params.documentDate || undefined,
        documentNo: params.documentNo || undefined,
        linkedProjectUuid: projectUuid,
      }),
    });

    if (!uploadUrlResponse.ok) {
      const err = await uploadUrlResponse.json().catch(() => ({}));
      throw new Error(err?.error || 'Failed to get signed upload URL');
    }
    const uploadData = await uploadUrlResponse.json();

    const putResponse = await fetch(uploadData.signedUrl, {
      method: 'PUT',
      body: params.file,
      headers: { 'Content-Type': params.file.type || 'application/octet-stream' },
    });

    if (!putResponse.ok) {
      throw new Error('Failed to upload file to storage');
    }

    const confirmResponse = await fetch('/api/jobs/attachments/confirm', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jobUuid: params.jobUuid,
        storagePath: uploadData.path,
        storageBucket: uploadData.bucket,
        fileName: params.file.name,
        mimeType: params.file.type,
        fileSizeBytes: params.file.size,
        documentTypeUuid: params.documentTypeUuid,
        documentDate: params.documentDate || undefined,
        documentNo: params.documentNo || undefined,
        metadata: params.metadata,
        linkedProjectUuid: projectUuid,
      }),
    });

    if (!confirmResponse.ok) {
      const err = await confirmResponse.json().catch(() => ({}));
      throw new Error(err?.error || 'Failed to confirm attachment');
    }
  };

  const handleAutoAttachCertificates = async () => {
    if (!projectUuid) return;
    if (autoAttachFiles.length === 0) {
      alert(lt('Please select one or more certificate files.'));
      return;
    }

    const documentTypeUuid = autoAttachDocumentTypeUuid || LIFT_CERT_DOC_TYPE_UUID;
    setAutoAttachRunning(true);
    setAutoAttachResults([]);

    const results: AutoAttachResult[] = [];
    try {
      for (const file of autoAttachFiles) {
        try {
          const rawText = await runOcrForFile(file);
          const parsed = parseCertificateFields(rawText);
          const matches = findMatchingJobsByLiftNo(parsed.liftNo, projectJobs);

          if (!parsed.liftNo) {
            results.push({
              fileName: file.name,
              status: 'skipped',
              reason: 'Lift number was not detected',
            });
            continue;
          }

          if (matches.length === 0) {
            results.push({
              fileName: file.name,
              status: 'skipped',
              reason: `No job matched lift number ${parsed.liftNo}`,
              liftNo: parsed.liftNo,
              documentNo: parsed.certificateNo || undefined,
              documentDate: parsed.issueDate || parsed.inspectionDate || undefined,
            });
            continue;
          }

          if (matches.length > 1) {
            results.push({
              fileName: file.name,
              status: 'skipped',
              reason: `Multiple jobs matched lift number ${parsed.liftNo}`,
              liftNo: parsed.liftNo,
              documentNo: parsed.certificateNo || undefined,
              documentDate: parsed.issueDate || parsed.inspectionDate || undefined,
            });
            continue;
          }

          const targetJob = matches[0];
          await uploadJobAttachmentWithMetadata({
            file,
            jobUuid: targetJob.jobUuid,
            documentTypeUuid,
            documentDate: parsed.issueDate || parsed.inspectionDate || null,
            documentNo: parsed.certificateNo || undefined,
            metadata: {
              source: 'handovers_project_auto_attach',
              projectUuid,
              parsedLiftNo: parsed.liftNo,
              parsedCertificateNo: parsed.certificateNo,
              parsedInspectionReportNo: parsed.reportNo,
              parsedInspectionDate: parsed.inspectionDate,
              parsedIssueDate: parsed.issueDate,
              parsedValidUntil: parsed.validUntil,
            },
          });

          results.push({
            fileName: file.name,
            status: 'attached',
            jobName: targetJob.jobName,
            liftNo: parsed.liftNo,
            documentNo: parsed.certificateNo || undefined,
            documentDate: parsed.issueDate || parsed.inspectionDate || undefined,
          });
        } catch (error: any) {
          results.push({
            fileName: file.name,
            status: 'error',
            reason: error?.message || 'Unexpected error while processing file',
          });
        }
      }
    } finally {
      setAutoAttachRunning(false);
      setAutoAttachResults(results);
      await loadAttachments();
      const successCount = results.filter((r) => r.status === 'attached').length;
      const skippedCount = results.filter((r) => r.status === 'skipped').length;
      const errorCount = results.filter((r) => r.status === 'error').length;
      alert(lt('Auto-attach finished. Attached: {v0}, Skipped: {v1}, Errors: {v2}.', { v0: successCount, v1: skippedCount, v2: errorCount }));
    }
  };

  const handleUpload = async () => {
    if (!selectedFile || !projectUuid) return;
    if (!selectedDocumentType) { alert(lt('Please select a document type')); return; }

    const activeDocType = documentTypes.find(d => d.uuid === selectedDocumentType);
    if (activeDocType?.requireDate && !documentDate) { alert(lt('Document Date is required for this document type')); return; }
    if (activeDocType?.requireValue && !documentValue) { alert(lt('Value is required for this document type')); return; }
    if (activeDocType?.requireCurrency && !documentCurrency) { alert(lt('Currency is required for this document type')); return; }
    if (activeDocType?.requireDocumentNo && !documentNo) { alert(lt('Document Number is required for this document type')); return; }

    setUploading(true);
    try {
      const uploadUrlResponse = await fetch('/api/projects/attachments/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectUuid,
          fileName: selectedFile.name,
          documentTypeUuid: selectedDocumentType,
          documentDate: (() => { if (!documentDate) return undefined; const m = documentDate.match(/^(\d{2})\.(\d{2})\.(\d{4})$/); return m ? `${m[3]}-${m[2]}-${m[1]}` : documentDate; })(),
          documentNo: documentNo || undefined,
          documentValue: documentValue ? parseFloat(documentValue) : undefined,
          documentCurrencyUuid: documentCurrency || undefined,
        }),
      });
      if (!uploadUrlResponse.ok) {
        const errorData = await uploadUrlResponse.json().catch(() => ({}));
        throw new Error(errorData.error || 'Failed to get upload URL.');
      }
      const uploadData = await uploadUrlResponse.json();

      const uploadResponse = await fetch(uploadData.signedUrl, {
        method: 'PUT',
        body: selectedFile,
        headers: { 'Content-Type': selectedFile.type || 'application/octet-stream' },
      });
      if (!uploadResponse.ok) throw new Error('Failed to upload file');

      const confirmResponse = await fetch('/api/projects/attachments/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectUuid,
          storagePath: uploadData.path,
          storageBucket: uploadData.bucket,
          fileName: selectedFile.name,
          mimeType: selectedFile.type,
          fileSizeBytes: selectedFile.size,
          documentTypeUuid: selectedDocumentType,
          documentDate: (() => { if (!documentDate) return undefined; const m = documentDate.match(/^(\d{2})\.(\d{2})\.(\d{4})$/); return m ? `${m[3]}-${m[2]}-${m[1]}` : documentDate; })(),
          documentNo: documentNo || undefined,
          documentValue: documentValue ? parseFloat(documentValue) : undefined,
          documentCurrencyUuid: documentCurrency || undefined,
        }),
      });
      if (!confirmResponse.ok) throw new Error('Failed to confirm upload');

      await loadAttachments();
      setSelectedFile(null);
      setSelectedDocumentType('');
      setDocumentDate('');
      setDocumentNo('');
      setDocumentValue('');
      setDocumentCurrency('');
      setShowUploadForm(false);
    } catch (error: any) {
      console.error('Error uploading project attachment:', error);
      alert(error?.message || lt('Failed to upload attachment'));
    } finally {
      setUploading(false);
    }
  };

  const handleView = (attachment: Attachment) => {
    // A stable app address that signs a fresh storage link on every load, so reloading or
    // restoring the tab later never hits an expired link.
    window.open(`/api/attachments/${encodeURIComponent(attachment.attachmentUuid)}/open`, '_blank', 'noopener');
  };

  const handleDownload = async (attachment: Attachment) => {
    try {
      const response = await fetch(
        `/api/payments/attachments/download?bucket=${encodeURIComponent(attachment.storageBucket || '')}&path=${encodeURIComponent(attachment.storagePath)}`,
      );
      if (!response.ok) throw new Error('Failed to get download URL');
      const { signedUrl } = await response.json();
      const a = document.createElement('a');
      a.href = signedUrl;
      a.download = attachment.fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (error) {
      console.error('Error downloading attachment:', error);
      alert(lt('Failed to download attachment'));
    }
  };

  const handleDelete = async (attachment: Attachment) => {
    if (!confirm(lt('Delete this attachment?'))) return;
    try {
      const response = await fetch(
        `/api/projects/attachments/delete?linkUuid=${encodeURIComponent(attachment.linkUuid)}&storageBucket=${encodeURIComponent(attachment.storageBucket || '')}&storagePath=${encodeURIComponent(attachment.storagePath)}`,
        { method: 'DELETE' },
      );
      if (!response.ok) throw new Error('Failed to delete attachment');
      await loadAttachments();
    } catch (error) {
      console.error('Error deleting attachment:', error);
      alert(lt('Failed to delete attachment'));
    }
  };

  const handleEdit = (attachment: Attachment) => {
    setEditingAttachment(attachment);
    setSelectedDocumentType(attachment.documentTypeUuid || '');
    setDocumentDate(attachment.documentDate ? (() => { const dt = new Date(attachment.documentDate); const dd = String(dt.getDate()).padStart(2,'0'); const mm = String(dt.getMonth()+1).padStart(2,'0'); return `${dd}.${mm}.${dt.getFullYear()}`; })() : '');
    setDocumentNo(attachment.documentNo || '');
    setDocumentValue(attachment.documentValue?.toString() || '');
    setDocumentCurrency(attachment.documentCurrencyUuid || '');
    setShowUploadForm(true);
  };

  const handleCancelEdit = () => {
    setEditingAttachment(null);
    setSelectedFile(null);
    setSelectedDocumentType('');
    setDocumentDate('');
    setDocumentNo('');
    setDocumentValue('');
    setDocumentCurrency('');
    setShowUploadForm(false);
  };

  const handleUpdateAttachment = async () => {
    if (!editingAttachment) return;
    if (!selectedDocumentType) { alert(lt('Please select a document type')); return; }
    const activeDocType = documentTypes.find(d => d.uuid === selectedDocumentType);
    if (activeDocType?.requireDate && !documentDate) { alert(lt('Document Date is required for this document type')); return; }
    if (activeDocType?.requireValue && !documentValue) { alert(lt('Value is required for this document type')); return; }
    if (activeDocType?.requireCurrency && !documentCurrency) { alert(lt('Currency is required for this document type')); return; }
    if (activeDocType?.requireDocumentNo && !documentNo) { alert(lt('Document Number is required for this document type')); return; }
    setUploading(true);
    try {
      // Reuse generic payments update endpoint (only updates attachments table by uuid)
      const response = await fetch('/api/payments/attachments/update', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          attachmentUuid: editingAttachment.attachmentUuid,
          documentTypeUuid: selectedDocumentType,
          documentDate: (() => { if (!documentDate) return null; const m = documentDate.match(/^(\d{2})\.(\d{2})\.(\d{4})$/); return m ? `${m[3]}-${m[2]}-${m[1]}` : documentDate; })() || null,
          documentNo: documentNo || null,
          documentValue: documentValue ? parseFloat(documentValue) : null,
          documentCurrencyUuid: documentCurrency || null,
        }),
      });
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || 'Failed to update attachment');
      }
      await loadAttachments();
      handleCancelEdit();
    } catch (error) {
      console.error('Error updating attachment:', error);
      alert(lt('Failed to update attachment: {v0}', { v0: error }));
    } finally {
      setUploading(false);
    }
  };

  const getDocumentTypeName = (uuid: string | null): string => {
    if (!uuid) return 'Unknown';
    return documentTypes.find((t) => t.uuid === uuid)?.name || 'Unknown';
  };
  const getCurrencyCode = (uuid: string | null): string => {
    if (!uuid) return '';
    return currencies.find((c) => c.uuid === uuid)?.code || '';
  };
  const formatDate = (dateString: string | null): string => {
    if (!dateString) return 'No date';
    try {
      return new Date(dateString).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });
    } catch { return dateString; }
  };
  const formatFileSize = (bytes: number | null) => {
    if (!bytes) return 'Unknown size';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  if (!isMounted) return null;

  return (
    <div ref={containerRef} className={`flex items-center gap-2 ${className || ''}`}>
      {!hideTrigger && (
        <Button
          variant="outline"
          size="sm"
          className="flex items-center gap-1"
          onClick={openDialog}
          title={triggerTitle || lt('Project attachments')}
        >
          {count > 0 && <span className="text-xs font-medium">{count}</span>}
          <Paperclip className="h-4 w-4" />
        </Button>
      )}

      {dialogMounted && (
        <Dialog open={isDialogOpen} onOpenChange={closeDialog}>
          <DialogContent className="!w-[95vw] !max-w-[95vw] max-h-[80vh] overflow-hidden">
            <DialogHeader>
              <DialogTitle>{lt('Attachments for project')}{' '}{projectName ? `"${projectName}"` : projectUuid}</DialogTitle>
              <DialogDescription>{lt('View and manage documents related to this project.')}</DialogDescription>
            </DialogHeader>

            <div className="space-y-4 overflow-x-auto overflow-y-auto max-h-[calc(80vh-120px)]">
              {loading ? (
                <div className="text-sm text-muted-foreground py-8 text-center">{lt('Loading...')}</div>
              ) : attachments.length === 0 ? (
                <div className="text-sm text-muted-foreground py-8 text-center">
                  No attachments yet. Click &quot;Add Attachment&quot; to upload a document.
                </div>
              ) : (
                <div className="space-y-2 min-w-[900px]">
                  <div className="grid grid-cols-[130px_150px_150px_180px_80px_1fr] gap-3 px-3 py-2 text-xs font-medium text-muted-foreground border-b">
                    <div>{lt('Date')}</div>
                    <div>{lt('Document Type')}</div>
                    <div>{lt('Document No')}</div>
                    <div>{lt('Value')}</div>
                    <div>{lt('Currency')}</div>
                    <div className="text-right">{lt('Actions')}</div>
                  </div>
                  {attachments.map((attachment) => (
                    <div
                      key={attachment.linkUuid}
                      className="grid grid-cols-[130px_150px_150px_180px_80px_1fr] gap-3 items-center p-3 border rounded-lg hover:bg-accent/50 transition-colors"
                    >
                      <div className="text-sm">{formatDate(attachment.documentDate)}</div>
                      <div className="text-sm font-medium">{getDocumentTypeName(attachment.documentTypeUuid)}</div>
                      <div className="text-sm text-muted-foreground">{attachment.documentNo || '—'}</div>
                      <div className="text-sm text-muted-foreground">
                        {attachment.documentValue != null ? attachment.documentValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'}
                      </div>
                      <div className="text-sm text-muted-foreground">{getCurrencyCode(attachment.documentCurrencyUuid) || '—'}</div>
                      <div className="flex items-center justify-end gap-3">
                        <button onClick={() => handleView(attachment)} className="text-sm text-primary hover:underline font-medium">{lt('View')}</button>
                        <button onClick={() => handleDownload(attachment)} className="text-sm text-primary hover:underline font-medium">{lt('Download')}</button>
                        <button onClick={() => handleEdit(attachment)} className="text-sm text-primary hover:underline font-medium">{lt('Edit')}</button>
                        <Button variant="ghost" size="sm" onClick={() => handleDelete(attachment)} title={lt('Delete')} className="text-destructive hover:text-destructive h-8 w-8 p-0">
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {!showUploadForm && !disableUpload && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  <Button onClick={() => setShowUploadForm(true)} variant="outline" className="w-full">
                    <Plus className="h-4 w-4 mr-2" />
                    {lt('Add Attachment')}
                  </Button>
                  <Button
                    onClick={() => setShowAutoAttachForm((prev) => !prev)}
                    variant="outline"
                    className="w-full"
                  >
                    <Plus className="h-4 w-4 mr-2" />
                    {showAutoAttachForm ? lt('Hide Auto-Attach') : lt('Auto-Attach Certificates')}
                  </Button>
                </div>
              )}

              {showAutoAttachForm && !disableUpload && (
                <div className="border rounded-lg p-4 space-y-4 bg-blue-50/40">
                  <div className="space-y-1">
                    <Label className="text-sm font-medium">{lt('Bulk Certificate Auto-Attach')}</Label>
                    <p className="text-xs text-muted-foreground">
                      {lt('Upload certificate PDFs/images. The app OCR-parses each file, extracts lift number, matches it to project jobs by Factory No, then attaches to the matched job with prefilled fields.')}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="space-y-2">
                      <Label htmlFor="auto-cert-files" className="text-sm">{lt('Certificate Files')}</Label>
                      <Input
                        id="auto-cert-files"
                        type="file"
                        multiple
                        accept=".pdf,.png,.jpg,.jpeg,.webp,.tif,.tiff"
                        onChange={handleAutoAttachFilesSelect}
                        disabled={autoAttachRunning}
                      />
                      <div className="text-xs text-muted-foreground">
                        {lt('Selected files:')}{' '}{autoAttachFiles.length}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="auto-doc-type" className="text-sm">{lt('Document Type')}</Label>
                      <Select
                        value={autoAttachDocumentTypeUuid}
                        onValueChange={setAutoAttachDocumentTypeUuid}
                        disabled={autoAttachRunning}
                      >
                        <SelectTrigger id="auto-doc-type"><SelectValue placeholder={lt('Default: Lift certificate')} /></SelectTrigger>
                        <SelectContent>
                          {documentTypes.map((type) => (
                            <SelectItem key={type.uuid} value={type.uuid}>{type.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <div className="text-xs text-muted-foreground">
                        {lt('If empty, default lift certificate type is used.')}
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <Button
                      onClick={handleAutoAttachCertificates}
                      disabled={autoAttachRunning || autoAttachFiles.length === 0}
                    >
                      {autoAttachRunning ? lt('Processing...') : lt('Run Auto-Attach')}
                    </Button>
                  </div>

                  {autoAttachResults.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-sm font-medium">{lt('Results')}</div>
                      <div className="max-h-56 overflow-auto border rounded-md bg-white">
                        <table className="w-full text-xs">
                          <thead className="bg-muted/40 sticky top-0">
                            <tr>
                              <th className="text-left p-2">{lt('File')}</th>
                              <th className="text-left p-2">{lt('Status')}</th>
                              <th className="text-left p-2">{lt('Job')}</th>
                              <th className="text-left p-2">{lt('Lift No')}</th>
                              <th className="text-left p-2">{lt('Doc No')}</th>
                              <th className="text-left p-2">{lt('Date')}</th>
                              <th className="text-left p-2">{lt('Reason')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {autoAttachResults.map((row, idx) => (
                              <tr key={`${row.fileName}-${idx}`} className="border-t">
                                <td className="p-2">{row.fileName}</td>
                                <td className="p-2">{row.status}</td>
                                <td className="p-2">{row.jobName || '—'}</td>
                                <td className="p-2">{row.liftNo || '—'}</td>
                                <td className="p-2">{row.documentNo || '—'}</td>
                                <td className="p-2">{row.documentDate || '—'}</td>
                                <td className="p-2">{row.reason || '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {showUploadForm && (
                <div className="border rounded-lg p-4 space-y-4 bg-accent/20">
                  <div className="flex items-center justify-between">
                    <Label className="text-sm font-medium">{editingAttachment ? lt('Edit Attachment') : lt('New Attachment')}</Label>
                    <Button variant="ghost" size="sm" onClick={handleCancelEdit} className="h-6 w-6 p-0">
                      <X className="h-4 w-4" />
                    </Button>
                  </div>

                  <div className="space-y-3">
                    {!editingAttachment && (
                      <div className="space-y-2">
                        <Label htmlFor="proj-file-upload" className="text-sm">{lt('File')}{' '}<span className="text-destructive">*</span></Label>
                        <Input id="proj-file-upload" type="file" onChange={handleFileSelect} disabled={uploading} />
                        {selectedFile && (
                          <div className="text-xs text-muted-foreground">{selectedFile.name} ({formatFileSize(selectedFile.size)})</div>
                        )}
                      </div>
                    )}
                    {editingAttachment && (
                      <div className="space-y-2">
                        <Label className="text-sm">{lt('File')}</Label>
                        <div className="text-sm text-muted-foreground p-2 border rounded bg-muted/30">{editingAttachment.fileName}</div>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-2">
                        <Label htmlFor="proj-document-type" className="text-sm">{lt('Document Type')}{' '}<span className="text-destructive">*</span></Label>
                        <Select value={selectedDocumentType} onValueChange={setSelectedDocumentType} disabled={uploading}>
                          <SelectTrigger id="proj-document-type"><SelectValue placeholder={lt('Select type')} /></SelectTrigger>
                          <SelectContent>
                            {documentTypes.map((type) => (
                              <SelectItem key={type.uuid} value={type.uuid}>{type.name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="proj-document-date" className="text-sm">{lt('Document Date')}{documentTypes.find(d => d.uuid === selectedDocumentType)?.requireDate && <span className="text-destructive"> *</span>}</Label>
                        <div className="flex gap-2">
                          <Input id="proj-document-date" type="text" value={documentDate} onChange={(e) => { let v = e.target.value.replace(/[^\d.]/g, ''); if (v.length === 2 && !v.includes('.')) v += '.'; else if (v.length === 5 && v.split('.').length === 2) v += '.'; if (v.length <= 10) setDocumentDate(v); }} placeholder="dd.mm.yyyy" maxLength={10} disabled={uploading} className="flex-1" />
                          <input type="date" onChange={(e) => { if (e.target.value) { const [y, m, d] = e.target.value.split('-'); setDocumentDate(`${d}.${m}.${y}`); } }} disabled={uploading} className="border border-input rounded-md px-2 cursor-pointer w-12 flex-shrink-0" title={lt('Pick date from calendar')} />
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="proj-document-no" className="text-sm">{lt('Document Number')}{documentTypes.find(d => d.uuid === selectedDocumentType)?.requireDocumentNo && <span className="text-destructive"> *</span>}</Label>
                      <Input id="proj-document-no" type="text" placeholder={lt('e.g., CTR-2026-001')} value={documentNo} onChange={(e) => setDocumentNo(e.target.value)} disabled={uploading} />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-2">
                        <Label htmlFor="proj-document-value" className="text-sm">{lt('Value')}{documentTypes.find(d => d.uuid === selectedDocumentType)?.requireValue && <span className="text-destructive"> *</span>}</Label>
                        <Input id="proj-document-value" type="number" step="0.01" placeholder="0.00" value={documentValue} onChange={(e) => setDocumentValue(e.target.value)} disabled={uploading} />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="proj-document-currency" className="text-sm">{lt('Currency')}{documentTypes.find(d => d.uuid === selectedDocumentType)?.requireCurrency && <span className="text-destructive"> *</span>}</Label>
                        <Select value={documentCurrency} onValueChange={setDocumentCurrency} disabled={uploading}>
                          <SelectTrigger id="proj-document-currency"><SelectValue placeholder={lt('Select currency')} /></SelectTrigger>
                          <SelectContent>
                            {currencies.map((c) => (
                              <SelectItem key={c.uuid} value={c.uuid}>{c.code} — {c.name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    <div className="flex justify-end gap-2 pt-2">
                      <Button variant="outline" onClick={handleCancelEdit} disabled={uploading}>{lt('Cancel')}</Button>
                      {editingAttachment ? (
                        <Button onClick={handleUpdateAttachment} disabled={uploading}>{uploading ? lt('Saving...') : lt('Save Changes')}</Button>
                      ) : (
                        <Button onClick={handleUpload} disabled={uploading || !selectedFile}>{uploading ? lt('Uploading...') : lt('Upload')}</Button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

export default ProjectAttachments;
