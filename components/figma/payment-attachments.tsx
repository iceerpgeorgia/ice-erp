'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Paperclip, Upload, Trash2, Download, Eye, Plus, X, ScanSearch, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { lt, ltx, plS } from '@/lib/i18n/client';

type Attachment = {
  linkUuid: string;
  attachmentUuid: string;
  ownerTable: string;
  ownerUuid: string;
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

type Currency = {
  uuid: string;
  code: string;
  name: string;
};

type Project = {
  project_uuid: string;
  name: string;
};

type PaymentAttachmentsProps = {
  paymentId: string;
  initialCount?: number | null;
  /** Number of its project's files, when the page has it already. */
  initialProjectCount?: number | null;
  onAttachmentsChange?: (count: number) => void;
  /** Called after a file (or a ledger entry made from it) is added, changed or deleted. */
  onChanged?: () => void;
  /** When true, render only the dialog (no trigger button). Pair with `initiallyOpen` and `onOpenChange` for controlled use. */
  hideTrigger?: boolean;
  /** Open the dialog as soon as the component mounts. */
  initiallyOpen?: boolean;
  /** Notified whenever the dialog open state changes. */
  onOpenChange?: (open: boolean) => void;
};

/** The payment's own files; its project's files are counted apart (shown as +N). */
const countOwnAttachments = (items?: Attachment[]) =>
  (items ?? []).filter((item) => item.ownerTable === 'payments').length;
const countProjectAttachments = (items?: Attachment[]) =>
  (items ?? []).filter((item) => item.ownerTable === 'projects').length;

export function PaymentAttachments({
  paymentId,
  initialCount = null,
  initialProjectCount = null,
  onAttachmentsChange,
  onChanged,
  hideTrigger = false,
  initiallyOpen = false,
  onOpenChange,
}: PaymentAttachmentsProps) {
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [count, setCount] = useState<number>(initialCount ?? 0);
  const [projectCount, setProjectCount] = useState<number>(initialProjectCount ?? 0);
  const [documentTypes, setDocumentTypes] = useState<DocumentType[]>([]);
  const [currencies, setCurrencies] = useState<Currency[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [isDialogOpen, setIsDialogOpen] = useState(initiallyOpen);
  const [showUploadForm, setShowUploadForm] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedDocumentType, setSelectedDocumentType] = useState<string>('');
  const [documentDate, setDocumentDate] = useState<string>('');
  const [documentNo, setDocumentNo] = useState<string>('');
  const [documentValue, setDocumentValue] = useState<string>('');
  const [documentCurrency, setDocumentCurrency] = useState<string>('');
  const [selectedProject, setSelectedProject] = useState<string>('');
  const [attachTarget, setAttachTarget] = useState<'payment' | 'project'>('payment');
  const [dialogMounted, setDialogMounted] = useState(initiallyOpen);
  const [isMounted, setIsMounted] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [editingAttachment, setEditingAttachment] = useState<Attachment | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [ocrFilled, setOcrFilled] = useState(false);
  // Payment metadata (currency, counteragent INN, project) fetched on dialog open
  const [paymentCurrencyCode, setPaymentCurrencyCode] = useState<string | null>(null);
  const [counteragentInn, setCounterAgentInn] = useState<string | null>(null);
  const [paymentProjectUuid, setPaymentProjectUuid] = useState<string | null>(null);
  const [paymentProjectName, setPaymentProjectName] = useState<string | null>(null);
  // INN mismatch from OCR: null=unchecked, false=ok/unknown, true=mismatch
  const [innMismatch, setInnMismatch] = useState<boolean | null>(null);
  const [extractedInn, setExtractedInn] = useState<string | null>(null);
  // Ledger entry dialog state (shown after successful upload when documentValue > 0)
  const [ledgerDialogOpen, setLedgerDialogOpen] = useState(false);
  const [pendingLedgerAccrual, setPendingLedgerAccrual] = useState<number | null>(null);
  const [pendingLedgerDate, setPendingLedgerDate] = useState<string>('');
  const [pendingLedgerComment, setPendingLedgerComment] = useState<string>('');
  const [ledgerOrderInput, setLedgerOrderInput] = useState<string>('');
  const [creatingLedger, setCreatingLedger] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const hasFetchedRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  useEffect(() => {
    if (initialCount !== null && initialCount !== undefined) {
      setCount(initialCount);
      hasFetchedRef.current = true;
    }
  }, [initialCount]);

  useEffect(() => {
    if (initialProjectCount !== null && initialProjectCount !== undefined) setProjectCount(initialProjectCount);
  }, [initialProjectCount]);

  // Lazy-load attachment count when the component scrolls into view
  useEffect(() => {
    hasFetchedRef.current = false;
    if (initialCount !== null && initialCount !== undefined) return;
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
      { rootMargin: '200px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [paymentId, initialCount]);

  const loadAttachmentCount = async () => {
    if (!paymentId) return;
    
    try {
      const response = await fetch(`/api/payments/attachments?paymentId=${encodeURIComponent(paymentId)}`, { cache: 'no-store' });
      if (!response.ok) return;
      
      const data = await response.json();
      const nextCount = countOwnAttachments(data.attachments);
      setAttachments(data.attachments || []);
      setCount(nextCount);
      setProjectCount(countProjectAttachments(data.attachments));
      onAttachmentsChange?.(nextCount);
    } catch (error) {
      console.error('Error loading attachment count:', error);
    }
  };

  const loadAttachments = async () => {
    if (!paymentId) return;
    
    setLoading(true);
    try {
      const response = await fetch(`/api/payments/attachments?paymentId=${encodeURIComponent(paymentId)}`, { cache: 'no-store' });
      if (!response.ok) throw new Error('Failed to load attachments');
      
      const data = await response.json();
      setAttachments(data.attachments || []);
      setCount(countOwnAttachments(data.attachments));
      setProjectCount(countProjectAttachments(data.attachments));
      onAttachmentsChange?.(countOwnAttachments(data.attachments));
    } catch (error) {
      console.error('Error loading attachments:', error);
      setAttachments([]);
      setCount(0);
    } finally {
      setLoading(false);
    }
  };

  const loadDocumentTypes = async () => {
    try {
      const response = await fetch('/api/document-types');
      if (!response.ok) throw new Error('Failed to load document types');
      
      const result = await response.json();
      console.log('[Attachments] Document types loaded:', result);
      setDocumentTypes(result.documentTypes || []);
    } catch (error) {
      console.error('Error loading document types:', error);
      setDocumentTypes([]);
    }
  };

  const loadCurrencies = async () => {
    try {
      const response = await fetch('/api/currencies');
      if (!response.ok) throw new Error('Failed to load currencies');
      
      const result = await response.json();
      console.log('[Attachments] Currencies loaded:', result);
      // API returns { data: [...] }
      const currenciesData = result.data || result.currencies || [];
      setCurrencies(currenciesData);
    } catch (error) {
      console.error('Error loading currencies:', error);
      setCurrencies([]);
    }
  };

  const loadProjects = async () => {
    try {
      const response = await fetch('/api/projects');
      if (!response.ok) return;
      const data = await response.json();
      setProjects(Array.isArray(data) ? data : []);
    } catch {
      setProjects([]);
    }
  };

  const handleOpenDialog = () => {
    setDialogMounted(true);
    setIsDialogOpen(true);
  };

  // Auto-set currency to payment's currency once both are loaded
  useEffect(() => {
    if (paymentCurrencyCode && currencies.length > 0 && !documentCurrency) {
      const match = currencies.find((c) => c.code === paymentCurrencyCode);
      if (match) setDocumentCurrency(match.uuid);
    }
  }, [paymentCurrencyCode, currencies]);

  const loadPaymentMeta = async () => {
    try {
      const res = await fetch(`/api/payments/meta?paymentId=${encodeURIComponent(paymentId)}`);
      if (!res.ok) return;
      const data = await res.json();
      setPaymentCurrencyCode(data.currencyCode ?? null);
      setCounterAgentInn(data.counteragentInn ?? null);
      if (data.projectUuid) {
        setPaymentProjectUuid(data.projectUuid);
        setPaymentProjectName(data.projectName ?? null);
        setSelectedProject(data.projectUuid);
      }
    } catch {
      // non-critical
    }
  };

  useEffect(() => {
    if (isDialogOpen && dialogMounted) {
      loadAttachments();
      loadDocumentTypes();
      loadCurrencies();
      loadProjects();
      loadPaymentMeta();
    }
  }, [isDialogOpen, dialogMounted]);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setSelectedFile(e.target.files[0]);
      setOcrFilled(false);
      setInnMismatch(null);
      setExtractedInn(null);
    }
  };

  const handleDropZoneDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (!uploading) setIsDraggingFile(true);
  };

  const handleDropZoneDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const nextTarget = e.relatedTarget as Node | null;
    if (nextTarget && e.currentTarget.contains(nextTarget)) return;
    setIsDraggingFile(false);
  };

  const handleDropZoneDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFile(false);
    if (uploading) return;
    const droppedFile = e.dataTransfer.files?.[0];
    if (droppedFile) {
      setSelectedFile(droppedFile);
      setOcrFilled(false);
      setInnMismatch(null);
      setExtractedInn(null);
    }
  };

  const handleScanDocument = async () => {
    if (!selectedFile) return;
    setIsScanning(true);
    setOcrFilled(false);
    setInnMismatch(null);
    setExtractedInn(null);
    try {
      const form = new FormData();
      form.append('file', selectedFile);
      // Pass payment context so OCR uses payment currency and checks issuer INN
      if (paymentCurrencyCode) form.append('paymentCurrencyCode', paymentCurrencyCode);
      if (counteragentInn) form.append('counteragentInn', counteragentInn);
      const response = await fetch('/api/payments/attachments/ocr', {
        method: 'POST',
        body: form,
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'OCR failed');
      }
      let anyFilled = false;
      if (result.date) { setDocumentDate(result.date); anyFilled = true; }
      if (result.invoiceNo) { setDocumentNo(result.invoiceNo); anyFilled = true; }
      if (result.amount != null) { setDocumentValue(String(result.amount)); anyFilled = true; }
      // Currency: always use payment's currency (result.currency already reflects this)
      if (result.currency) {
        const match = currencies.find((c) => c.code === result.currency);
        if (match) { setDocumentCurrency(match.uuid); anyFilled = true; }
      }
      // INN verification
      if (result.extractedInn) {
        setExtractedInn(result.extractedInn);
        setInnMismatch(result.innMatch === false ? true : false);
      }
      if (anyFilled) {
        setOcrFilled(true);
      } else {
        alert(lt('No invoice fields could be extracted. Please fill in the fields manually.'));
      }
    } catch (error: any) {
      console.error('OCR error:', error);
      alert(error?.message || lt('Document scan failed. Please fill in the fields manually.'));
    } finally {
      setIsScanning(false);
    }
  };

  const handleCreateLedger = async (orderAmount: number | null) => {
    if (!pendingLedgerAccrual) { setLedgerDialogOpen(false); return; }
    setCreatingLedger(true);
    try {
      const res = await fetch('/api/payments-ledger', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentId,
          effectiveDate: pendingLedgerDate,
          accrual: pendingLedgerAccrual,
          order: orderAmount,
          comment: pendingLedgerComment || 'Auto-created from attachment upload',
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        alert(err.error || lt('Failed to create ledger entry'));
      } else {
        onChanged?.();
      }
    } catch (e: any) {
      alert(e?.message || lt('Failed to create ledger entry'));
    } finally {
      setCreatingLedger(false);
      setLedgerDialogOpen(false);
      setPendingLedgerAccrual(null);
    }
  };

  const handleUpload = async () => {
    if (!selectedFile || !paymentId) return;

    // Validate required fields
    if (!selectedDocumentType) {
      alert(lt('Please select a document type'));
      return;
    }

    const activeDocType = documentTypes.find(d => d.uuid === selectedDocumentType);
    if (activeDocType?.requireDate && !documentDate) { alert(lt('Document Date is required for this document type')); return; }
    if (activeDocType?.requireValue && !documentValue) { alert(lt('Value is required for this document type')); return; }
    if (activeDocType?.requireCurrency && !documentCurrency) { alert(lt('Currency is required for this document type')); return; }
    if (activeDocType?.requireDocumentNo && !documentNo) { alert(lt('Document Number is required for this document type')); return; }
    if ((attachTarget === 'project' || activeDocType?.requireProject) && !selectedProject) { alert(lt('Project is required')); return; }

    setUploading(true);
    try {
      const normalizedDocumentDate = (() => {
        if (!documentDate) return undefined;
        const m = documentDate.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
        return m ? `${m[3]}-${m[2]}-${m[1]}` : documentDate;
      })();
      const targetProjectUuid = selectedProject || paymentProjectUuid || undefined;
      const uploadBasePayload = {
        fileName: selectedFile.name,
        documentTypeUuid: selectedDocumentType,
        documentDate: normalizedDocumentDate,
        documentNo: documentNo || undefined,
      };

      const isProjectTarget = attachTarget === 'project';

      // Step 1: Get signed upload URL
      const uploadUrlResponse = await fetch(
        isProjectTarget ? '/api/projects/attachments/upload' : '/api/payments/attachments/upload',
        {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(isProjectTarget ? { projectUuid: targetProjectUuid } : { paymentId }),
          ...uploadBasePayload,
        }),
      });

      const uploadData = await uploadUrlResponse.json();
      if (!uploadUrlResponse.ok) {
        throw new Error(uploadData?.error || 'Failed to create upload URL');
      }

      // Step 2: Upload file to Supabase Storage
      const uploadResponse = await fetch(uploadData.signedUrl, {
        method: 'PUT',
        body: selectedFile,
        headers: {
          'Content-Type': selectedFile.type || 'application/octet-stream',
        },
      });

      if (!uploadResponse.ok) {
        throw new Error('Failed to upload file');
      }

      // Step 3: Confirm upload and create database records
      const confirmResponse = await fetch(
        isProjectTarget ? '/api/projects/attachments/confirm' : '/api/payments/attachments/confirm',
        {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(isProjectTarget
            ? { projectUuid: targetProjectUuid }
            : { paymentId }),
          storagePath: uploadData.path,
          storageBucket: uploadData.bucket,
          fileName: selectedFile.name,
          mimeType: selectedFile.type,
          fileSizeBytes: selectedFile.size,
          documentTypeUuid: selectedDocumentType,
          documentDate: normalizedDocumentDate,
          documentNo: documentNo || undefined,
          ...(isProjectTarget ? {} : { linkedProjectUuid: targetProjectUuid }),
        }),
      });

      if (!confirmResponse.ok) {
        const err = await confirmResponse.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to confirm upload');
      }

      // Success - reload attachments and reset form
      await loadAttachments();
      onChanged?.();
      const uploadedValue = documentValue ? parseFloat(documentValue) : 0;
      const uploadedDate = documentDate || new Date().toISOString().split('T')[0];
      setSelectedFile(null);
      setSelectedDocumentType('');
      setDocumentDate('');
      setDocumentNo('');
      setDocumentValue('');
      setDocumentCurrency('');
      setSelectedProject(paymentProjectUuid ?? '');
      setAttachTarget('payment');
      setShowUploadForm(false);
      setOcrFilled(false);
      setInnMismatch(null);
      setExtractedInn(null);
      // If the attachment has a value, offer to create a ledger entry
      if (!isProjectTarget && uploadedValue > 0) {
        const docTypeName = documentTypes.find(d => d.uuid === selectedDocumentType)?.name || '';
        const docNo = documentNo.trim();
        const comment = [docTypeName, docNo].filter(Boolean).join(' ');
        setPendingLedgerAccrual(uploadedValue);
        setPendingLedgerDate(uploadedDate);
        setPendingLedgerComment(comment);
        setLedgerOrderInput(String(uploadedValue));
        setLedgerDialogOpen(true);
      }
    } catch (error: any) {
      console.error('Error uploading attachment:', error);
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
        `/api/payments/attachments/download?bucket=${encodeURIComponent(attachment.storageBucket || '')}&path=${encodeURIComponent(attachment.storagePath)}`
      );

      if (!response.ok) {
        throw new Error('Failed to get download URL');
      }

      const { signedUrl } = await response.json();
      
      // Create temporary anchor to trigger download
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

  const getDocumentTypeName = (uuid: string | null): string => {
    if (!uuid) return 'Unknown';
    const type = documentTypes.find(t => t.uuid === uuid);
    return type?.name || 'Unknown';
  };

  const getCurrencyCode = (uuid: string | null): string => {
    if (!uuid) return '';
    const currency = currencies.find(c => c.uuid === uuid);
    return currency?.code || '';
  };

  const formatValue = (value: number | null, currencyUuid: string | null): string => {
    if (value == null) return '—'; // Checks both null and undefined
    if (!currencyUuid) return value.toString();
    const currencyCode = getCurrencyCode(currencyUuid);
    return currencyCode ? `${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currencyCode}` : value.toString();
  };

  const formatDate = (dateString: string | null): string => {
    if (!dateString) return 'No date';
    try {
      return new Date(dateString).toLocaleDateString('en-GB', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric'
      });
    } catch {
      return dateString;
    }
  };

  const handleDelete = async (attachment: Attachment) => {
    if (!confirm(lt('Delete this attachment?'))) return;

    try {
      const response = await fetch(
        `/api/payments/attachments/delete?linkUuid=${encodeURIComponent(attachment.linkUuid)}&storageBucket=${encodeURIComponent(attachment.storageBucket || '')}&storagePath=${encodeURIComponent(attachment.storagePath)}`,
        { method: 'DELETE' }
      );

      if (!response.ok) {
        throw new Error('Failed to delete attachment');
      }

      await loadAttachments();
      onChanged?.();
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
    setSelectedProject(paymentProjectUuid ?? '');
    setAttachTarget('payment');
    setShowUploadForm(false);
    setOcrFilled(false);
    setInnMismatch(null);
    setExtractedInn(null);
  };

  const handleUpdateAttachment = async () => {
    if (!editingAttachment) return;

    if (!selectedDocumentType) {
      alert(lt('Please select a document type'));
      return;
    }

    const activeDocType = documentTypes.find(d => d.uuid === selectedDocumentType);
    if (activeDocType?.requireDate && !documentDate) { alert(lt('Document Date is required for this document type')); return; }
    if (activeDocType?.requireValue && !documentValue) { alert(lt('Value is required for this document type')); return; }
    if (activeDocType?.requireCurrency && !documentCurrency) { alert(lt('Currency is required for this document type')); return; }
    if (activeDocType?.requireDocumentNo && !documentNo) { alert(lt('Document Number is required for this document type')); return; }

    setUploading(true);
    try {
      const response = await fetch('/api/payments/attachments/update', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          attachmentUuid: editingAttachment.attachmentUuid,
          documentTypeUuid: selectedDocumentType,
          documentDate: (() => { if (!documentDate) return null; const m = documentDate.match(/^(\d{2})\.(\d{2})\.(\d{4})$/); return m ? `${m[3]}-${m[2]}-${m[1]}` : documentDate; })(),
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
      onChanged?.();
      handleCancelEdit();
    } catch (error) {
      console.error('Error updating attachment:', error);
      alert(lt('Failed to update attachment: {v0}', { v0: error }));
    } finally {
      setUploading(false);
    }
  };

  const formatFileSize = (bytes: number | null) => {
    if (!bytes) return 'Unknown size';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const paymentLinkedAttachments = attachments.filter((attachment) => attachment.ownerTable === 'payments');
  const projectLinkedAttachments = attachments.filter((attachment) => attachment.ownerTable === 'projects');

  const renderAttachmentSection = (
    title: string,
    items: Attachment[],
    emptyMessage: string,
    canDelete: boolean,
  ) => (
    <div className="space-y-2">
      <div className="flex items-center justify-between px-1">
        <div className="text-sm font-medium">{ltx(title)}</div>
        <div className="text-xs text-muted-foreground">{items.length}</div>
      </div>
      {items.length === 0 ? (
        <div className="text-sm text-muted-foreground px-3 py-4 border rounded-lg bg-background">
          {ltx(emptyMessage)}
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
          {items.map((attachment) => (
            <div
              key={attachment.linkUuid}
              className="grid grid-cols-[130px_150px_150px_180px_80px_1fr] gap-3 items-center p-3 border rounded-lg hover:bg-accent/50 transition-colors"
            >
              <div className="text-sm">
                {formatDate(attachment.documentDate)}
              </div>
              <div className="text-sm font-medium">
                {getDocumentTypeName(attachment.documentTypeUuid)}
              </div>
              <div className="text-sm text-muted-foreground">
                {attachment.documentNo || '—'}
              </div>
              <div className="text-sm text-muted-foreground">
                {attachment.documentValue != null ? attachment.documentValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'}
              </div>
              <div className="text-sm text-muted-foreground">
                {getCurrencyCode(attachment.documentCurrencyUuid) || '—'}
              </div>
              <div className="flex items-center justify-end gap-3">
                <button
                  onClick={() => handleView(attachment)}
                  className="text-sm text-primary hover:underline font-medium"
                >
                  {lt('View')}
                </button>
                <button
                  onClick={() => handleDownload(attachment)}
                  className="text-sm text-primary hover:underline font-medium"
                >
                  {lt('Download')}
                </button>
                <button
                  onClick={() => handleEdit(attachment)}
                  className="text-sm text-primary hover:underline font-medium"
                >
                  {lt('Edit')}
                </button>
                {canDelete && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleDelete(attachment)}
                    title={lt('Delete')}
                    className="text-destructive hover:text-destructive h-8 w-8 p-0"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  if (!isMounted) {
    return null; // Prevent hydration mismatch
  }

  const openWithTarget = (target: 'payment' | 'project') => {
    setAttachTarget(target);
    setSelectedProject(paymentProjectUuid ?? '');
    setShowUploadForm(true);
    setDialogMounted(true);
    setIsDialogOpen(true);
  };

  return (
    <div ref={containerRef} className="flex items-center gap-2">
      {!hideTrigger && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              className="inline-flex items-center gap-1 rounded p-1 text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-800 focus:outline-none"
              title={projectCount > 0 ? lt('Files of this payment: {v0}. Files of its project: {v1}.', { v0: count, v1: projectCount }) : count > 0 ? lt('{v0} attachment{v1}', { v0: count, v1: count !== 1 ? plS() : '' }) : lt('No attachments')}
            >
              <Paperclip className="h-4 w-4 shrink-0" />
              <span
                className={`min-w-[1rem] text-center text-xs font-semibold tabular-nums leading-none ${count > 0 ? 'text-blue-600' : 'text-gray-400'}`}
              >
                {count}
              </span>
              {projectCount > 0 && (
                <span className="text-xs font-semibold tabular-nums leading-none text-emerald-700">+{projectCount}</span>
              )}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={handleOpenDialog}>{lt('View attachments')}</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => openWithTarget('payment')}>{lt('Attach to Payment')}</DropdownMenuItem>
            <DropdownMenuItem onClick={() => openWithTarget('project')}>{lt('Attach to Project')}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {dialogMounted && (
        <Dialog open={isDialogOpen} onOpenChange={(open) => { setIsDialogOpen(open); onOpenChange?.(open); }}>
        <DialogContent className="!w-[95vw] !max-w-[95vw] max-h-[80vh] overflow-hidden">
          <DialogHeader>
            <DialogTitle>{lt('Attachments for')}{' '}{paymentId}</DialogTitle>
            <DialogDescription>
              {lt('View and manage documents linked directly to this payment and to its project')}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 overflow-x-auto overflow-y-auto max-h-[calc(80vh-120px)]">{/* Attachments List */}
            {loading ? (
              <div className="text-sm text-muted-foreground py-8 text-center">{lt('Loading...')}</div>
            ) : attachments.length === 0 ? (
              <div className="text-sm text-muted-foreground py-8 text-center">
                {lt('No attachments yet. Click "Add Attachment" to upload a document.')}
              </div>
            ) : (
              <div className="space-y-4 min-w-[900px]">
                {renderAttachmentSection('Payment Attachments', paymentLinkedAttachments, 'No attachments are linked directly to this payment.', true)}
                {/* A project's file belongs to all its payments: it is deleted in the project's window. */}
                {renderAttachmentSection('Project Attachments', projectLinkedAttachments, 'No attachments are linked through this payment\'s project.', false)}
              </div>
            )}

            {/* Add Attachment Button */}
            {!showUploadForm && (
              <Button
                onClick={() => setShowUploadForm(true)}
                variant="outline"
                className="w-full"
              >
                <Plus className="h-4 w-4 mr-2" />
                {lt('Add Attachment')}
              </Button>
            )}

            {/* Upload/Edit Form (shown when Add Attachment or Edit is clicked) */}
            {showUploadForm && (
              <div className="border rounded-lg p-4 space-y-4 bg-accent/20">
                <div className="flex items-center justify-between">
                  <Label className="text-sm font-medium">
                    {editingAttachment ? lt('Edit Attachment') : lt('New Attachment')}
                  </Label>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={handleCancelEdit}
                    className="h-6 w-6 p-0"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>

                <div className="space-y-3">
                  {/* File Upload (only show when adding new) */}
                  {!editingAttachment && (
                    <div className="space-y-2">
                      <Label htmlFor="file-upload" className="text-sm">
                        {lt('File')}{' '}<span className="text-destructive">*</span>
                      </Label>
                      <div
                        className={`rounded-lg border border-dashed p-6 text-center transition-colors ${isDraggingFile ? 'border-primary bg-primary/5' : 'border-border bg-background'} ${uploading ? 'opacity-60' : 'cursor-pointer hover:border-primary/60 hover:bg-accent/30'}`}
                        onClick={() => !uploading && fileInputRef.current?.click()}
                        onDragOver={handleDropZoneDragOver}
                        onDragLeave={handleDropZoneDragLeave}
                        onDrop={handleDropZoneDrop}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if ((e.key === 'Enter' || e.key === ' ') && !uploading) {
                            e.preventDefault();
                            fileInputRef.current?.click();
                          }
                        }}
                      >
                        <Upload className="h-5 w-5 mx-auto mb-2 text-muted-foreground" />
                        <div className="text-sm font-medium">
                          {lt('Drag and drop a file here, or click to choose from a folder')}
                        </div>
                        <div className="text-xs text-muted-foreground mt-1">
                          {lt('One file per attachment')}
                        </div>
                        <Input
                          ref={fileInputRef}
                          id="file-upload"
                          type="file"
                          onChange={handleFileSelect}
                          disabled={uploading}
                          className="hidden"
                        />
                      </div>
                      {selectedFile && (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="text-xs text-muted-foreground truncate">
                              {selectedFile.name} ({formatFileSize(selectedFile.size)})
                            </div>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={handleScanDocument}
                              disabled={isScanning || uploading}
                              className="shrink-0 h-7 text-xs gap-1"
                            >
                              {isScanning ? (
                                <>
                                  <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" />
                                  {lt('Scanning...')}
                                </>
                              ) : (
                                <>
                                  <ScanSearch className="h-3 w-3" />
                                  {lt('Scan')}
                                </>
                              )}
                            </Button>
                          </div>
                          {ocrFilled && (
                            <div className="flex items-center gap-1 text-xs text-green-600">
                              <CheckCircle2 className="h-3 w-3" />
                              {lt('Fields auto-filled from document — review and adjust if needed')}
                            </div>
                          )}
                          {innMismatch && extractedInn && (
                            <div className="flex items-center gap-1 text-xs text-amber-600 font-medium">
                              {lt('⚠️ Issuer ID (')}{extractedInn}{lt(') does not match counteragent ID (')}{counteragentInn ?? '—'}{lt('). Please verify.')}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Show current file name when editing */}
                  {editingAttachment && (
                    <div className="space-y-2">
                      <Label className="text-sm">{lt('File')}</Label>
                      <div className="text-sm text-muted-foreground p-2 border rounded bg-muted/30">
                        {editingAttachment.fileName}
                      </div>
                    </div>
                  )}

                  {/* Document Type and Date */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-2">
                      <Label htmlFor="document-type" className="text-sm">
                        {lt('Document Type')}{' '}<span className="text-destructive">*</span>
                      </Label>
                      <Select 
                        value={selectedDocumentType} 
                        onValueChange={setSelectedDocumentType}
                        disabled={uploading}
                      >
                        <SelectTrigger id="document-type">
                          <SelectValue placeholder={lt('Select type')} />
                        </SelectTrigger>
                        <SelectContent>
                          {documentTypes.map((type) => (
                            <SelectItem key={type.uuid} value={type.uuid}>
                              {type.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    
                    <div className="space-y-2">
                      <Label htmlFor="document-date" className="text-sm">
                        {lt('Document Date')}{documentTypes.find(d => d.uuid === selectedDocumentType)?.requireDate && <span className="text-destructive"> *</span>}
                      </Label>
                      <div className="flex gap-2">
                        <Input
                          id="document-date"
                          type="text"
                          value={documentDate}
                          onChange={(e) => {
                            let v = e.target.value.replace(/[^\d.]/g, '');
                            if (v.length === 2 && !v.includes('.')) v += '.';
                            else if (v.length === 5 && v.split('.').length === 2) v += '.';
                            if (v.length <= 10) setDocumentDate(v);
                          }}
                          placeholder="dd.mm.yyyy"
                          maxLength={10}
                          disabled={uploading}
                          className="flex-1"
                        />
                        <input
                          type="date"
                          onChange={(e) => { if (e.target.value) { const [y, m, d] = e.target.value.split('-'); setDocumentDate(`${d}.${m}.${y}`); } }}
                          disabled={uploading}
                          className="border border-input rounded-md px-2 cursor-pointer w-12 flex-shrink-0"
                          title={lt('Pick date from calendar')}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Attach to: Payment or Project */}
                  {!editingAttachment && (
                    <div className="space-y-2">
                      <Label className="text-sm">{lt('Attach to')}</Label>
                      <Select
                        value={attachTarget}
                        onValueChange={(v) => {
                          setAttachTarget(v as 'payment' | 'project');
                          // Only clear the project if it wasn't locked from the payment
                          if (!paymentProjectUuid) setSelectedProject('');
                        }}
                        disabled={uploading}
                      >
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="payment">{lt('Payment')}</SelectItem>
                          <SelectItem value="project">{lt('Project')}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  {/* Project — always shown when payment has a project (locked), or when attaching to project / doc type requires it */}
                  {!editingAttachment && (paymentProjectUuid || attachTarget === 'project' || documentTypes.find(d => d.uuid === selectedDocumentType)?.requireProject) && (
                    <div className="space-y-2">
                      <Label htmlFor="document-project" className="text-sm">
                        {lt('Project')}{' '}{(attachTarget === 'project' || documentTypes.find(d => d.uuid === selectedDocumentType)?.requireProject) && <span className="text-destructive">*</span>}
                      </Label>
                      {paymentProjectUuid ? (
                        /* Read-only: project is locked from payment */
                        <div className="flex items-center h-9 rounded-md border border-input bg-muted px-3 text-sm text-muted-foreground cursor-not-allowed select-none">
                          {paymentProjectName ?? paymentProjectUuid}
                        </div>
                      ) : (
                        <Select value={selectedProject} onValueChange={setSelectedProject} disabled={uploading}>
                          <SelectTrigger id="document-project"><SelectValue placeholder={lt('Select project')} /></SelectTrigger>
                          <SelectContent>
                            {projects.map((p) => (
                              <SelectItem key={p.project_uuid} value={p.project_uuid}>{p.name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    </div>
                  )}
                  
                  {/* Document Number */}
                  <div className="space-y-2">
                    <Label htmlFor="document-no" className="text-sm">{lt('Document Number')}{documentTypes.find(d => d.uuid === selectedDocumentType)?.requireDocumentNo && <span className="text-destructive"> *</span>}</Label>
                    <Input
                      id="document-no"
                      type="text"
                      placeholder={lt('e.g., INV-2024-001')}
                      value={documentNo}
                      onChange={(e) => setDocumentNo(e.target.value)}
                      disabled={uploading}
                    />
                  </div>

                  {/* Value and Currency */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-2">
                      <Label htmlFor="document-value" className="text-sm">{lt('Value')}{documentTypes.find(d => d.uuid === selectedDocumentType)?.requireValue && <span className="text-destructive"> *</span>}</Label>
                      <Input
                        id="document-value"
                        type="number"
                        step="0.01"
                        placeholder="0.00"
                        value={documentValue}
                        onChange={(e) => setDocumentValue(e.target.value)}
                        disabled={uploading}
                      />
                    </div>
                    
                    <div className="space-y-2">
                      <Label htmlFor="document-currency" className="text-sm">
                        {lt('Currency')}{documentTypes.find(d => d.uuid === selectedDocumentType)?.requireCurrency && <span className="text-destructive"> *</span>}
                        {paymentCurrencyCode && <span className="ml-1 text-xs text-muted-foreground">{lt('(payment:')}{' '}{paymentCurrencyCode})</span>}
                      </Label>
                      <Select 
                        value={documentCurrency} 
                        onValueChange={setDocumentCurrency}
                        disabled={uploading || !!paymentCurrencyCode}
                      >
                        <SelectTrigger id="document-currency">
                          <SelectValue placeholder={lt('Select currency')} />
                        </SelectTrigger>
                        <SelectContent>
                          {currencies.map((currency) => (
                            <SelectItem key={currency.uuid} value={currency.uuid}>
                              {currency.code} - {currency.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {/* Upload/Update Button */}
                  <Button
                    onClick={editingAttachment ? handleUpdateAttachment : handleUpload}
                    disabled={
                      editingAttachment 
                        ? (!selectedDocumentType || uploading)
                        : (!selectedFile || !selectedDocumentType || uploading)
                    }
                    className="w-full"
                  >
                    <Upload className="h-4 w-4 mr-2" />
                    {uploading 
                      ? (editingAttachment ? lt('Updating...') : lt('Uploading...')) 
                      : (editingAttachment ? lt('Update Attachment') : lt('Upload Attachment'))
                    }
                  </Button>
                </div>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
      )}

      {/* Ledger entry dialog — shown after successful attachment upload with a value */}
      {ledgerDialogOpen && pendingLedgerAccrual != null && (
        <Dialog open={ledgerDialogOpen} onOpenChange={(open) => { if (!open && !creatingLedger) setLedgerDialogOpen(false); }}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>{lt('Create Ledger Entry')}</DialogTitle>
              <DialogDescription>
                {lt('Attachment uploaded with value')}{' '}<strong>{pendingLedgerAccrual.toLocaleString()} {paymentCurrencyCode || ''}</strong>{lt('. A ledger entry will be created with this accrual. Specify the order amount.')}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 pt-2">
              <div className="space-y-2">
                <Label htmlFor="ledger-order">{lt('Order Amount')}</Label>
                <Input
                  id="ledger-order"
                  type="number"
                  step="0.01"
                  value={ledgerOrderInput}
                  onChange={(e) => setLedgerOrderInput(e.target.value)}
                  disabled={creatingLedger}
                  placeholder={String(pendingLedgerAccrual)}
                />
              </div>
              <div className="flex gap-2 justify-end">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setLedgerDialogOpen(false)}
                  disabled={creatingLedger}
                >
                  {lt('Skip')}
                </Button>
                <Button
                  size="sm"
                  onClick={() => handleCreateLedger(ledgerOrderInput ? parseFloat(ledgerOrderInput) : pendingLedgerAccrual)}
                  disabled={creatingLedger}
                >
                  {creatingLedger ? lt('Creating...') : lt('Create Entry')}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
