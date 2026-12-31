'use client';
/* eslint-disable react-hooks/exhaustive-deps */

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { applyToSet, useShiftSelect } from '@/lib/use-shift-select';

const MAX_DIRECT_UPLOAD_BYTES = 4 * 1024 * 1024;

const formatBytes = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const parseApiResponse = async (response: Response): Promise<{
  data: Record<string, any> | null;
  text: string;
  contentType: string;
}> => {
  const contentType = response.headers.get('content-type') || '';
  const text = await response.text();

  if (!text) {
    return { data: null, text: '', contentType };
  }

  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object') {
      return { data: parsed as Record<string, any>, text, contentType };
    }
  } catch {
    // Non-JSON response bodies happen on gateway/proxy failures.
  }

  return { data: null, text, contentType };
};
import { 
  Search, 
  Filter, 
  ArrowUpDown, 
  ArrowUp, 
  ArrowDown,
  ArrowUpRight,
  Settings,
  Eye,
  EyeOff,
  Copy,
  Edit2,
  X,
  ChevronLeft,
  ChevronRight,
  FileText,
  Plus,
  Upload,
  User,
  Link2,
  LayoutGrid,
  Mail,
  ChevronDown,
  FileSpreadsheet,
  Download,
  ListChecks,
  Landmark,
  Undo2
} from 'lucide-react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Badge } from './ui/badge';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { Checkbox } from './ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from './ui/dialog';
import { Label } from './ui/label';
import { Combobox } from '../ui/combobox';
import { ColumnFilterPopover } from './shared/column-filter-popover';
import { ClearFiltersButton } from './shared/clear-filters-button';
import type { ColumnFilter, ColumnFormat } from './shared/table-filters';
import { useTableFilters } from './shared/use-table-filters';
import { dropSavedFilterOnce } from './shared/table-filters';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';
import * as XLSX from 'xlsx-js-style';
import { AddProjectDialog } from './add-project-dialog';
import { AddJobDialog } from './add-job-dialog';
import { MissingPhonesDialog, type MissingPhoneItem } from './missing-phones-dialog';
import { PaymentAttachments } from './payment-attachments';
import { BundleDistributionGrid, type BundleDistributionRow } from './bundle-distribution-grid';
import { WaybillDetailDialog } from './waybill-detail-dialog';
import { SendPaymentReportDialog } from './send-payment-report-dialog';
import { CounteragentEditDialog } from './counteragent-edit-dialog';
import { ColumnName, T, lt, plS } from '@/lib/i18n/client';
import { savePaymentRequest } from '@/components/payment-phone-prompt';


type PaymentReport = {
  paymentId: string;
  paymentRowId?: number | null;
  counteragentRowId?: number | null;
  label?: string | null;
  projectUuid?: string | null;
  counteragentUuid?: string | null;
  financialCodeUuid?: string | null;
  jobUuid?: string | null;
  currencyUuid?: string | null;
  isActive?: boolean;
  isProjectDerived?: boolean;
  isBundlePayment?: boolean;
  isRecurring?: boolean;
  isBundleAggregate?: boolean;
  isCounteragentBundleAggregate?: boolean;
  paymentBundleUuid?: string | null;
  counteragent: string;
  counteragentName?: string | null;
  counteragentId?: string | null;
  counteragentIban?: string | null;
  counteragentEntityName?: string | null;
  counteragentIsNaturalPerson?: boolean;
  counteragentPhone?: string | null;
  project: string;
  projectName?: string | null;
  projectAddress?: string | null;
  insiderUuid?: string | null;
  insiderName?: string | null;
  job: string;
  jobCount: number;
  jobWeight?: number | null;
  floors: number;
  financialCode: string;
  financialCodeDescription?: string | null;
  financialCodeIsIncome?: boolean;
  parentFinancialCodeUuid?: string | null;
  parentFinancialCode?: string | null;
  incomeTax: boolean;
  currency: string;
  accrual: number;
  order: number;
  payment: number;
  users: string;
  confirmed: boolean;
  accrualPerFloor: number;
  paidPercent: number;
  due: number;
  balance: number;
  unboundCount?: number;
  hasUnboundCounteragentTransactions?: boolean;
  latestDate: string | null;
  latestLedgerCreatedAt?: string | null;
};

type ColumnKey = keyof PaymentReport;

type ColumnConfig = {
  key: ColumnKey;
  label: string;
  visible: boolean;
  sortable: boolean;
  filterable: boolean;
  format?: 'currency' | 'number' | 'boolean' | 'date' | 'percent';
  width: number;
};

type LedgerUploadRow = {
  rowNumber: number;
  paymentId: string;
  effectiveDate: string;
  accrual: number | null;
  order: number | null;
  comment: string | null;
  errors: string[];
};

const defaultColumns: ColumnConfig[] = [
  { key: 'counteragent', label: 'Counteragent', visible: true, sortable: true, filterable: true, width: 280 },
  { key: 'paymentId', label: 'Payment ID', visible: true, sortable: true, filterable: true, width: 150 },
  { key: 'users', label: 'Users', visible: true, sortable: true, filterable: true, width: 220 },
  { key: 'label', label: 'Label', visible: true, sortable: true, filterable: true, width: 200 },
  { key: 'currency', label: 'Currency', visible: true, sortable: true, filterable: true, width: 100 },
  { key: 'financialCode', label: 'Financial Code', visible: true, sortable: true, filterable: true, width: 200 },
  { key: 'incomeTax', label: 'Income Tax', visible: true, sortable: true, filterable: true, format: 'boolean', width: 100 },
  { key: 'project', label: 'Project', visible: true, sortable: true, filterable: true, width: 200 },
  { key: 'insiderName', label: 'Insider', visible: true, sortable: true, filterable: true, width: 160 },
  { key: 'projectAddress', label: 'Project Address', visible: false, sortable: true, filterable: true, width: 220 },
  { key: 'job', label: 'Job', visible: true, sortable: true, filterable: true, width: 150 },
  { key: 'jobCount', label: 'Job Count', visible: true, sortable: true, filterable: true, format: 'number', width: 110 },
  { key: 'jobWeight', label: 'Job Weight', visible: false, sortable: true, filterable: true, format: 'number', width: 120 },
  { key: 'floors', label: 'Floors', visible: true, sortable: true, filterable: true, format: 'number', width: 100 },
  { key: 'accrual', label: 'Accrual', visible: true, sortable: true, filterable: true, format: 'currency', width: 120 },
  { key: 'order', label: 'Order', visible: true, sortable: true, filterable: true, format: 'currency', width: 120 },
  { key: 'payment', label: 'Payment', visible: true, sortable: true, filterable: true, format: 'currency', width: 120 },
  { key: 'confirmed', label: 'Confirmed', visible: true, sortable: true, filterable: true, format: 'boolean', width: 110 },
  { key: 'paidPercent', label: 'Paid %', visible: true, sortable: true, filterable: true, format: 'percent', width: 100 },
  { key: 'due', label: 'Due', visible: true, sortable: true, filterable: true, format: 'currency', width: 120 },
  { key: 'accrualPerFloor', label: 'Accrual/Floor', visible: true, sortable: true, filterable: true, format: 'currency', width: 120 },
  { key: 'balance', label: 'Balance', visible: true, sortable: true, filterable: true, format: 'currency', width: 120 },
  { key: 'isProjectDerived', label: 'Auto', visible: true, sortable: true, filterable: true, format: 'boolean', width: 90 },
  { key: 'isBundlePayment', label: 'Bundle', visible: true, sortable: true, filterable: true, format: 'boolean', width: 90 },
  { key: 'isRecurring', label: 'Recurring', visible: true, sortable: true, filterable: true, format: 'boolean', width: 100 },
  { key: 'latestDate', label: 'Latest Date', visible: true, sortable: true, filterable: true, format: 'date', width: 120 },
];

export function PaymentsReportTable({ preFilterPaymentIds, preFilterIsIncome }: { preFilterPaymentIds?: string | null; preFilterIsIncome?: boolean }) {
  const filtersStorageKey = 'paymentsReportFiltersV2';
  // Insiders are shown by their short name since 2026-12-29.
  useState(() => dropSavedFilterOnce(filtersStorageKey, 'insiderName', `${filtersStorageKey}:insider-short-names`));
  const [data, setData] = useState<PaymentReport[]>([]);
  const [attachmentCounts, setAttachmentCounts] = useState<Record<string, number>>({});
  const [projectFileCounts, setProjectFileCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [insiderUuids, setInsiderUuids] = useState<string[]>([]);
  const [columns, setColumns] = useState<ColumnConfig[]>(defaultColumns);
  const [isResizing, setIsResizing] = useState<{ column: ColumnKey; startX: number; startWidth: number; element: HTMLElement } | null>(null);
  const [draggedColumn, setDraggedColumn] = useState<ColumnKey | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<ColumnKey | null>(null);
  const [isInitialized, setIsInitialized] = useState(false);
  const [insidersLoaded, setInsidersLoaded] = useState(false);
  const [dateFilterMode, setDateFilterMode] = useState<'none' | 'today' | 'custom'>('none');
  const [customDate, setCustomDate] = useState<string>('');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [selectedPaymentIds, setSelectedPaymentIds] = useState<Set<string>>(new Set());
  const shiftSelect = useShiftSelect<string>();
  // "Send report" to mailing lists for the selected payments (logged; see lib/payment-report-send.ts).
  const [sendReportOpen, setSendReportOpen] = useState(false);
  // Natural-person counteragents without a phone, asked for before a bank file is made (AI chat request №9).
  const [missingPhones, setMissingPhones] = useState<{ items: MissingPhoneItem[]; resolve: (ok: boolean) => void } | null>(null);
  // "+ Add" menu (new project / counteragent) and the pencil in the Counteragent column.
  const [addProjectOpen, setAddProjectOpen] = useState(false);
  const [addJobOpen, setAddJobOpen] = useState(false);
  const [counteragentDialog, setCounteragentDialog] = useState<{ open: boolean; uuid: string | null }>({ open: false, uuid: null });
  // Totals by currency panel: shown or hidden, remembered in this browser.
  const SHOW_TOTALS_KEY = 'payments-report-show-totals';
  const [showTotals, setShowTotals] = useState(true);
  useEffect(() => {
    try {
      const saved = localStorage.getItem(SHOW_TOTALS_KEY);
      if (saved !== null) setShowTotals(saved === '1');
    } catch {
      // storage unavailable: keep the default
    }
  }, []);
  const toggleTotals = () => {
    setShowTotals((current) => {
      const next = !current;
      try {
        localStorage.setItem(SHOW_TOTALS_KEY, next ? '1' : '0');
      } catch {
        // storage unavailable: the choice lasts until reload
      }
      return next;
    });
  };
  // Opened from a sent report's email link (?sentReport=N): its payments are filtered and selected.
  const [sentReportView, setSentReportView] = useState<{ id: number; count: number; maxDate: string | null } | null>(null);
  const [isBaseInfoOpen, setIsBaseInfoOpen] = useState(false);
  const [baseInfoLoading, setBaseInfoLoading] = useState(false);
  const [baseInfoError, setBaseInfoError] = useState<string | null>(null);
  const [baseInfo, setBaseInfo] = useState<any | null>(null);
  const [waybillDialogRsId, setWaybillDialogRsId] = useState<string | null>(null);
  const [isBankExporting, setIsBankExporting] = useState(false);
  const [isAOOpen, setIsAOOpen] = useState(false);
  const [aoEffectiveDate, setAoEffectiveDate] = useState('');
  const [aoAccrual, setAoAccrual] = useState('');
  const [aoOrder, setAoOrder] = useState('');
  const [aoComment, setAoComment] = useState('');
  const [isAOSubmitting, setIsAOSubmitting] = useState(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [isDeconfirmOpen, setIsDeconfirmOpen] = useState(false);
  const [isDeconfirming, setIsDeconfirming] = useState(false);
  const [deconfirmError, setDeconfirmError] = useState<string | null>(null);
  const ledgerUploadInputRef = useRef<HTMLInputElement>(null);
  const xmlUploadInputRef = useRef<HTMLInputElement>(null);
  const [isLedgerUploadOpen, setIsLedgerUploadOpen] = useState(false);
  const [ledgerUploadFileName, setLedgerUploadFileName] = useState('');
  const [ledgerUploadError, setLedgerUploadError] = useState<string | null>(null);
  const [ledgerPreviewRows, setLedgerPreviewRows] = useState<LedgerUploadRow[]>([]);
  const [isLedgerUploading, setIsLedgerUploading] = useState(false);
  const [isLedgerApplying, setIsLedgerApplying] = useState(false);
  const [uploadLogOpen, setUploadLogOpen] = useState(false);
  const [uploadLogTitle, setUploadLogTitle] = useState('');
  const [uploadLogText, setUploadLogText] = useState('');
  const [isXmlUploading, setIsXmlUploading] = useState(false);
  const [isBundleDialogOpen, setIsBundleDialogOpen] = useState(false);
  const [bundleLabel, setBundleLabel] = useState('');
  const [isBundleCreating, setIsBundleCreating] = useState(false);
  const [bundleError, setBundleError] = useState<string | null>(null);
  
  // Bundle Distribution dialog state
  const [isBundleDistributionOpen, setIsBundleDistributionOpen] = useState(false);
  const [bundleDistributionData, setBundleDistributionData] = useState<BundleDistributionRow[]>([]);
  const [bundleDistributionProject, setBundleDistributionProject] = useState<{
    projectId: number;
    projectUuid: string;
    projectName: string;
    financialCodeUuid: string;
    value: number;
  } | null>(null);
  const [bundleDistributionLoading, setBundleDistributionLoading] = useState(false);
  const [bundleDistributionSaving, setBundleDistributionSaving] = useState(false);

  // XML upload handler
  const handleXmlFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;

    setIsXmlUploading(true);
    let logWindow: Window | null = null;
    let logBuffer = '';
    let useDialogFallback = false;

    const writeLog = (message: string) => {
      logBuffer += `${message}\n`;
      if (logWindow) {
        logWindow.document.body.innerHTML = `
          <h2 class="info">Processing...</h2>
          <pre>${logBuffer.replace(/</g, '&lt;')}</pre>
        `;
      } else if (useDialogFallback) {
        setUploadLogText(logBuffer);
      }
    };

    try {
      // Open log window immediately to avoid popup blockers
      logWindow = window.open('', 'Processing Logs', 'width=800,height=600');
      if (logWindow) {
        logWindow.document.write(`
          <html>
            <head>
              <title>Processing Logs</title>
              <style>
                body { font-family: monospace; padding: 20px; background: #1e1e1e; color: #d4d4d4; }
                pre { white-space: pre-wrap; word-wrap: break-word; }
                h2 { color: #4ec9b0; }
                .info { color: #9cdcfe; }
                .success { color: #4ec9b0; }
                .error { color: #f48771; }
              </style>
            </head>
            <body>
              <h2 class="info">Preparing upload...</h2>
              <pre>Initializing...</pre>
            </body>
          </html>
        `);
        logWindow.document.close();
      } else {
        useDialogFallback = true;
        setUploadLogOpen(true);
        setUploadLogTitle('Preparing upload...');
        setUploadLogText('Popup blocked. Showing logs here...');
      }

      writeLog(`Uploading ${files.length} file(s) directly to import API...`);

      const selectedFiles = Array.from(files);
      const oversizedFiles = selectedFiles.filter(file => file.size > MAX_DIRECT_UPLOAD_BYTES);

      if (oversizedFiles.length > 0) {
        const fileNames = oversizedFiles.map(file => file.name).join(', ');
        const maxSizeLabel = formatBytes(MAX_DIRECT_UPLOAD_BYTES);
        const sizeError = `File too large for direct upload (${maxSizeLabel} limit): ${fileNames}. Use smaller files or split the XML export.`;
        writeLog(`✗ ${sizeError}`);
        throw new Error(sizeError);
      }

      const formData = new FormData();
      selectedFiles.forEach((file) => {
        writeLog(`↑ Attaching ${file.name} (${file.size.toLocaleString()} bytes)`);
        formData.append('file', file, file.name);
      });

      const response = await fetch('/api/bank-transactions/upload', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
        },
        body: formData,
      });

      const { data: result, text: rawTextResponse, contentType } = await parseApiResponse(response);

      if (response.ok) {
        const successMessage = result?.message || 'Import completed';
        const successLogs =
          typeof result?.logs === 'string'
            ? result.logs
            : result?.logs
              ? JSON.stringify(result.logs, null, 2)
              : logBuffer || 'No logs available';

        if (logWindow) {
          logWindow.document.write(`
            <html>
              <head>
                <title>Processing Logs</title>
                <style>
                  body { font-family: monospace; padding: 20px; background: #1e1e1e; color: #d4d4d4; }
                  pre { white-space: pre-wrap; word-wrap: break-word; }
                  h2 { color: #4ec9b0; }
                  .success { color: #4ec9b0; }
                  .error { color: #f48771; }
                </style>
              </head>
              <body>
                <h2 class="success">${successMessage}</h2>
                <pre>${successLogs}</pre>
                <p><button onclick="window.close(); opener.location.reload();">Close and Reload Page</button></p>
              </body>
            </html>
          `);
          logWindow.document.close();
        } else if (useDialogFallback) {
          setUploadLogTitle(successMessage || 'Upload complete');
          setUploadLogText(successLogs);
        } else {
          alert(lt('Success! {v0}\n\nPage will reload.', { v0: successMessage }));
          window.location.reload();
        }
      } else {
        const statusLine = `HTTP ${response.status} ${response.statusText}`.trim();
        const errorMessage = result?.error || 'Upload request failed';
        let details =
          result?.details ||
          (rawTextResponse
            ? rawTextResponse.slice(0, 500)
            : `Unexpected empty response (content-type: ${contentType || 'unknown'})`);

        if (/request entity too large|payload too large|\b413\b/i.test(details)) {
          details = `${details}\nThe upload request exceeded server limits. Split the XML into smaller files.`;
        }

        writeLog(`✗ Import API error: ${errorMessage}`);
        writeLog(`↳ ${statusLine}`);
        if (details) {
          writeLog(`↳ ${details}`);
        }

        if (useDialogFallback) {
          setUploadLogTitle('Upload failed');
        } else {
          alert(lt('Error: {v0}\n{v1}{v2}', { v0: errorMessage, v1: statusLine, v2: details ? `\n\n${details}` : '' }));
        }
      }
    } catch (error: any) {
      writeLog(`✗ Upload failed: ${error.message}`);
      if (useDialogFallback) {
        setUploadLogTitle('Upload failed');
      } else {
        alert(lt('Upload failed: {v0}', { v0: error.message }));
      }
    } finally {
      setIsXmlUploading(false);
      if (xmlUploadInputRef.current) {
        xmlUploadInputRef.current.value = '';
      }
    }
  };
  
  const counteragentsWithNegativeBalance = useMemo(() => {
    const flagged = new Set<string>();
    data.forEach((row) => {
      if (row.isActive === false) return;
      if (row.counteragent && (row.due < 0 || row.balance < 0)) {
        flagged.add(row.counteragent);
      }
    });
    return flagged;
  }, [data]);

  const buildJobMatchKey = useCallback((row: PaymentReport) => {
    return [row.project || '', row.job || '', row.financialCode || ''].join('|');
  }, []);

  const jobDuplicateKeys = useMemo(() => {
    const counts = new Map<string, number>();
    data.forEach((row) => {
      if (row.isActive === false) return;
      const key = buildJobMatchKey(row);
      counts.set(key, (counts.get(key) || 0) + 1);
    });

    const duplicates = new Set<string>();
    counts.forEach((count, key) => {
      if (count > 1) duplicates.add(key);
    });

    return duplicates;
  }, [data, buildJobMatchKey]);


  // BroadcastChannel for cross-tab updates.
  // IMPORTANT: Must be initialised in useEffect (not useState) so the channel is
  // only opened AFTER hydration. Opening it in useState causes React #418/#422
  // because a broadcast message from another tab can trigger a state update while
  // React is still diffing server vs. client HTML.
  const [broadcastChannel, setBroadcastChannel] = useState<BroadcastChannel | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      const channel = new BroadcastChannel('payments-ledger-updates');
      setBroadcastChannel(channel);
      return () => {
        channel.close();
      };
    }
  }, []);

  // Conditions filter state — single-select "view"
  const allConditions = [
    'ALL',
    'Confirmed',
    'Confirmed & Due>0',
    'Unconfirmed & Due>0',
    'Accrual>0',
    'Accrual<0',
    'Accrual=0',
    'Order>0',
    'Order<0',
    'Order=0',
    'Paid>0',
    'Paid<0',
    'Paid=0',
    'Due>0',
    'Due<0',
    'Due=0',
    'Balance>0',
    'Balance<0',
    'Balance=0',
    'Current Due>0',
    'Current Due<0',
    'Current Due=0'
  ];
  const [selectedCondition, setSelectedCondition] = useState<string>('ALL');

  // Add Entry form states
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [addLedgerStep, setAddLedgerStep] = useState<'payment' | 'ledger'>('payment');
  const [isCreatingPayment, setIsCreatingPayment] = useState(false);
  const [preSelectedPaymentId, setPreSelectedPaymentId] = useState<string | null>(null);
  const [selectedPaymentDetails, setSelectedPaymentDetails] = useState<{
    paymentId: string;
    counteragent: string;
    project: string;
    job: string;
    financialCode: string;
    incomeTax: boolean;
    currency: string;
  } | null>(null);
  const [projects, setProjects] = useState<Array<{ projectUuid?: string; project_uuid?: string; projectIndex?: string; project_index?: string; projectName?: string; project_name?: string; insiderName?: string; insider_name?: string }>>([]);
  const [counteragents, setCounteragents] = useState<Array<{ counteragent_uuid?: string; counteragentUuid?: string; counteragent?: string; name?: string; identification_number?: string; identificationNumber?: string }>>([]);
  const [financialCodes, setFinancialCodes] = useState<Array<{ uuid: string; validation: string; code: string }>>([]);
  const [currencies, setCurrencies] = useState<Array<{ uuid: string; code: string; name: string }>>([]);
  const [jobs, setJobs] = useState<Array<{ jobUuid: string; jobName: string; jobDisplay?: string }>>([]);
  const [selectedCounteragentUuid, setSelectedCounteragentUuid] = useState('');
  const [skipCounteragentFilter, setSkipCounteragentFilter] = useState<{ uuid: string; name: string } | null>(null);
  const [selectedProjectUuid, setSelectedProjectUuid] = useState('');
  const [selectedFinancialCodeUuid, setSelectedFinancialCodeUuid] = useState('');
  const [selectedJobUuid, setSelectedJobUuid] = useState('');
  const [selectedCurrencyUuid, setSelectedCurrencyUuid] = useState('');
  const [selectedIncomeTax, setSelectedIncomeTax] = useState(false);
  const [selectedLabel, setSelectedLabel] = useState('');
  const [payments, setPayments] = useState<Array<{ 
    paymentId: string; 
    counteragentUuid?: string | null;
    counteragentName?: string | null;
    projectIndex?: string | null;
    projectName?: string | null;
    jobName?: string | null;
    financialCode?: string | null;
    incomeTax?: boolean | null;
    currencyCode?: string | null;
  }>>([]);
  const [selectedPaymentId, setSelectedPaymentId] = useState('');
  const [effectiveDate, setEffectiveDate] = useState('');
  const [accrual, setAccrual] = useState('');
  const [order, setOrder] = useState('');
  const [comment, setComment] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Edit payment dialog state
  const [isEditPaymentOpen, setIsEditPaymentOpen] = useState(false);
  const [editPaymentRowId, setEditPaymentRowId] = useState<number | null>(null);
  const [editPaymentId, setEditPaymentId] = useState('');
  const [editLabel, setEditLabel] = useState('');
  const [editCounteragentUuid, setEditCounteragentUuid] = useState('');
  const [editFinancialCodeUuid, setEditFinancialCodeUuid] = useState('');
  const [editCurrencyUuid, setEditCurrencyUuid] = useState('');
  const [editProjectUuid, setEditProjectUuid] = useState('');
  const [editJobUuid, setEditJobUuid] = useState('');
  const [editInsiderUuid, setEditInsiderUuid] = useState('');
  const [insiderOptions, setInsiderOptions] = useState<Array<{ insiderUuid: string; insiderName: string }>>([]);
  const [editIncomeTax, setEditIncomeTax] = useState(false);
  const [editIsRecurring, setEditIsRecurring] = useState(false);
  const [editIsActive, setEditIsActive] = useState(true);
  const [editJobs, setEditJobs] = useState<Array<{ jobUuid: string; jobName: string; jobDisplay?: string }>>([]);
  const [editPaymentError, setEditPaymentError] = useState<string | null>(null);
  const [isEditPaymentSaving, setIsEditPaymentSaving] = useState(false);

  // Resolve payment details when payments load (handles async fetch in openDialogForPayment)
  useEffect(() => {
    if (preSelectedPaymentId && payments.length > 0 && !selectedPaymentDetails) {
      const payment = payments.find(p => p.paymentId === preSelectedPaymentId);
      if (payment) {
        setSelectedPaymentDetails({
          paymentId: payment.paymentId,
          counteragent: payment.counteragentName || 'N/A',
          project: payment.projectIndex || 'N/A',
          job: payment.jobName || 'N/A',
          financialCode: payment.financialCode || 'N/A',
          incomeTax: payment.incomeTax || false,
          currency: payment.currencyCode || 'N/A'
        });
      }
    }
  }, [preSelectedPaymentId, payments, selectedPaymentDetails]);

  // Load saved column configuration and date filter after hydration
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    const versionKey = 'paymentsReportColumnsVersion';
    const currentVersion = '4';
    const savedVersion = localStorage.getItem(versionKey);
    const shouldLoadSavedColumns = savedVersion === currentVersion;
    if (!shouldLoadSavedColumns) {
      localStorage.setItem('paymentsReportColumns', JSON.stringify(defaultColumns));
      localStorage.setItem(versionKey, currentVersion);
      setColumns(defaultColumns);
    }

    const saved = shouldLoadSavedColumns ? localStorage.getItem('paymentsReportColumns') : null;
    if (saved) {
      try {
        const savedColumns = JSON.parse(saved) as ColumnConfig[];
        
        // Create a map of default columns for easy lookup
        const defaultColumnsMap = new Map(defaultColumns.map(col => [col.key, col]));
        
        // Filter out any columns that don't exist in defaultColumns (e.g., removed counteragentId)
        const validSavedColumns = savedColumns.filter(savedCol => defaultColumnsMap.has(savedCol.key));
        
        // Update saved columns with latest defaults (format, filterable, etc.) while preserving user preferences (visible, width)
        const updatedSavedColumns = validSavedColumns.map(savedCol => {
          const defaultCol = defaultColumnsMap.get(savedCol.key);
          if (defaultCol) {
            // Preserve user preferences but update structure from defaults
            return {
              ...defaultCol,
              visible: savedCol.visible,
              width: savedCol.width
            };
          }
          return savedCol;
        });
        
        // Find completely new columns that don't exist in saved columns
        const savedKeys = new Set(validSavedColumns.map(col => col.key));
        const newColumns = defaultColumns.filter(col => !savedKeys.has(col.key));
        
        // Combine updated saved columns with new columns
        setColumns([...updatedSavedColumns, ...newColumns]);
      } catch (e) {
        console.error('Failed to parse saved columns:', e);
        setColumns(defaultColumns);
      }
    }
    
    // Load saved date filter settings
    const savedDateFilter = localStorage.getItem('paymentsReportDateFilter');
    if (savedDateFilter) {
      try {
        const { mode, date } = JSON.parse(savedDateFilter);
        const isValidDateString = typeof date === 'string' && (/^\d{4}-\d{2}-\d{2}$/.test(date) || /^\d{2}\.\d{2}\.\d{4}$/.test(date));

        if (mode === 'today') {
          setDateFilterMode('today');
        } else if (mode === 'custom' && isValidDateString) {
          setDateFilterMode('custom');
          if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
            const [y, m, d] = date.split('-');
            setCustomDate(`${d}.${m}.${y}`);
          } else {
            setCustomDate(date);
          }
        } else {
          setDateFilterMode('none');
          setCustomDate('');
        }
      } catch (e) {
        console.error('Failed to parse saved date filter:', e);
        setDateFilterMode('none');
        setCustomDate('');
      }
    }

    setIsInitialized(true);
  }, []);

  // Fetch insider selection on mount — gate data fetch until this completes
  useEffect(() => {
    fetch('/api/insider-selection')
      .then((res) => res.ok ? res.json() : null)
      .then((data) => {
        if (data?.selectedUuids && Array.isArray(data.selectedUuids)) {
          setInsiderUuids(data.selectedUuids);
        }
      })
      .catch(() => {})
      .finally(() => setInsidersLoaded(true));
  }, []);

  // Fetch data after initialization AND insider selection loaded (avoids double-fetch)
  useEffect(() => {
    if (isInitialized && insidersLoaded) {
      fetchData();
    }
  }, [isInitialized, insidersLoaded, dateFilterMode, customDate, insiderUuids]);

  // Lazy loader for counteragents — called when the payment form opens
  const fetchCounterAgents = useCallback(async () => {
    try {
      const res = await fetch('/api/counteragents');
      if (res.ok) {
        const data = await res.json();
        setCounteragents(Array.isArray(data) ? data : []);
      } else {
        console.error('Error fetching counteragents:', await res.text());
      }
    } catch (error) {
      console.error('Error fetching counteragents:', error);
    }
  }, []);

  // Lazy loader for projects — called when the ledger form opens
  const fetchProjects = useCallback(async () => {
    try {
      const res = await fetch('/api/projects-v2');
      if (res.ok) {
        const data = await res.json();
        const list = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : [];
        setProjects(list);
      } else {
        console.error('Error fetching projects:', await res.text());
      }
    } catch (error) {
      console.error('Error fetching projects:', error);
    }
  }, []);

  // Lazy loader for dictionaries (financial codes + currencies) — called when dialog opens
  const fetchDictionaries = useCallback(async () => {
    try {
      const [financialCodesRes, currenciesRes] = await Promise.all([
        fetch('/api/financial-codes?leafOnly=true'),
        fetch('/api/currencies')
      ]);

      if (financialCodesRes.ok) {
        const financialCodesData = await financialCodesRes.json();
        setFinancialCodes(Array.isArray(financialCodesData) ? financialCodesData : []);
      } else {
        console.error('Error fetching financial codes:', await financialCodesRes.text());
      }
      if (currenciesRes.ok) {
        const currenciesData = await currenciesRes.json();
        const list = Array.isArray(currenciesData)
          ? currenciesData
          : Array.isArray(currenciesData?.data)
            ? currenciesData.data
            : [];
        setCurrencies(list);
      } else {
        console.error('Error fetching currencies:', await currenciesRes.text());
      }
    } catch (error) {
      console.error('Error fetching dictionaries:', error);
    }
  }, []);

  useEffect(() => {
    const fetchProjectJobs = async () => {
      setSelectedJobUuid('');
      if (!selectedProjectUuid) {
        setJobs([]);
        return;
      }

      try {
        const response = await fetch(`/api/jobs?projectUuid=${selectedProjectUuid}`);
        if (!response.ok) throw new Error('Failed to fetch project jobs');
        const data = await response.json();
        setJobs(Array.isArray(data) ? data : []);
      } catch (error) {
        console.error('Error fetching project jobs:', error);
        setJobs([]);
      }
    };

    fetchProjectJobs();
  }, [selectedProjectUuid]);

  useEffect(() => {
    const fetchEditJobs = async () => {
      if (!editProjectUuid) {
        setEditJobs([]);
        setEditJobUuid('');
        return;
      }

      try {
        const response = await fetch(`/api/jobs?projectUuid=${editProjectUuid}`);
        if (!response.ok) throw new Error('Failed to fetch project jobs');
        const data = await response.json();
        setEditJobs(Array.isArray(data) ? data : []);
      } catch (error) {
        console.error('Error fetching edit project jobs:', error);
        setEditJobs([]);
      }
    };

    fetchEditJobs();
  }, [editProjectUuid]);

  // Manual refresh handler
  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    try {
      await fetchData({ silent: true });
      await fetchPayments();
    } finally {
      setTimeout(() => setIsRefreshing(false), 500); // Keep spinning for visual feedback
    }
  };

  // Save column configuration to localStorage whenever it changes (but not on initial load)
  useEffect(() => {
    if (isInitialized && typeof window !== 'undefined') {
      localStorage.setItem('paymentsReportColumns', JSON.stringify(columns));
    }
  }, [columns, isInitialized]);

  // Save date filter settings to localStorage whenever they change
  useEffect(() => {
    if (isInitialized && typeof window !== 'undefined') {
      localStorage.setItem('paymentsReportDateFilter', JSON.stringify({
        mode: dateFilterMode,
        date: customDate
      }));
    }
  }, [dateFilterMode, customDate, isInitialized]);

  // Save active condition (view) to localStorage
  useEffect(() => {
    if (isInitialized && typeof window !== 'undefined') {
      localStorage.setItem('paymentsReportConditions', selectedCondition);
    }
  }, [selectedCondition, isInitialized]);

  // Column resize handlers - optimized to avoid re-renders during drag
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (isResizing) {
        const deltaX = e.clientX - isResizing.startX;
        const newWidth = Math.max(20, isResizing.startWidth + deltaX); // Minimum 20px to keep resize handle visible
        
        // Update DOM directly without triggering re-render
        isResizing.element.style.width = `${newWidth}px`;
        isResizing.element.style.minWidth = `${newWidth}px`;
        isResizing.element.style.maxWidth = `${newWidth}px`;
      }
    };

    const handleMouseUp = () => {
      if (isResizing) {
        // Only update state once when resize is complete
        const finalWidth = parseInt(isResizing.element.style.width);
        setColumns(prev =>
          prev.map(col =>
            col.key === isResizing.column ? { ...col, width: finalWidth } : col
          )
        );
        
        setIsResizing(null);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
      }
    };

    if (isResizing) {
      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
    }

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizing]);

  // Column drag handlers for reordering
  const handleDragStart = (e: React.DragEvent<HTMLTableCellElement>, key: ColumnKey) => {
    setDraggedColumn(key);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent<HTMLTableCellElement>, key: ColumnKey) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (draggedColumn && draggedColumn !== key) {
      setDragOverColumn(key);
    }
  };

  const handleDragLeave = () => {
    setDragOverColumn(null);
  };

  const handleDrop = (e: React.DragEvent<HTMLTableCellElement>, targetKey: ColumnKey) => {
    e.preventDefault();
    if (!draggedColumn || draggedColumn === targetKey) return;

    setColumns(prev => {
      const draggedIndex = prev.findIndex(col => col.key === draggedColumn);
      const targetIndex = prev.findIndex(col => col.key === targetKey);
      const newConfig = [...prev];
      const [draggedItem] = newConfig.splice(draggedIndex, 1);
      newConfig.splice(targetIndex, 0, draggedItem);
      return newConfig;
    });

    setDraggedColumn(null);
    setDragOverColumn(null);
  };

  const handleDragEnd = () => {
    setDraggedColumn(null);
    setDragOverColumn(null);
  };

  const fetchPayments = async () => {
    try {
      const response = await fetch('/api/payment-id-options?includeSalary=true&projectionMonths=36');
      if (!response.ok) throw new Error('Failed to fetch payments');
      const data = await response.json();
      if (!Array.isArray(data)) {
        console.warn('[Payments Report] Expected payments array, received:', data);
        setPayments([]);
        return;
      }
      setPayments(data.map((p: any) => ({
        paymentId: p.paymentId || p.payment_id,
        counteragentUuid: p.counteragentUuid || p.counteragent_uuid || null,
        counteragentName: p.counteragentName || p.counteragent_name || null,
        projectIndex: p.projectIndex || p.project_index || null,
        projectName: p.projectName || p.project_name || null,
        jobName: p.jobName || p.job_name || null,
        financialCode: p.financialCode || p.financialCodeValidation || p.financial_code || null,
        incomeTax: p.incomeTax ?? null,
        currencyCode: p.currencyCode || p.currency_code || null,
      })));
    } catch (error) {
      console.error('Error fetching payments:', error);
    }
  };

  const handleAddEntry = async () => {
    if (isSubmitting) return; // Prevent double submission
    
    if (!selectedPaymentId) {
      alert(lt('Please select a payment'));
      return;
    }

    const accrualValue = accrual ? parseFloat(accrual) : null;
    const orderValue = order ? parseFloat(order) : null;

    if ((!accrualValue || accrualValue === 0) && (!orderValue || orderValue === 0)) {
      alert(lt('Either Accrual or Order must be provided and cannot be zero'));
      return;
    }

    // Convert dd.mm.yyyy to ISO format (yyyy-mm-dd) if provided
    let isoDate: string | undefined = undefined;
    if (effectiveDate) {
      const datePattern = /^(\d{2})\.(\d{2})\.(\d{4})$/;
      const match = effectiveDate.match(datePattern);
      if (match) {
        const [, day, month, year] = match;
        isoDate = `${year}-${month}-${day}`;
      } else {
        alert(lt('Please enter date in dd.mm.yyyy format (e.g., 07.01.2026)'));
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const response = await fetch('/api/payments-ledger', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentId: selectedPaymentId,
          effectiveDate: isoDate,
          accrual: accrualValue,
          order: orderValue,
          comment: comment || undefined,
        }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to create ledger entry');
      }

      setIsDialogOpen(false);
      resetForm();
      fetchData({ silent: true }); // Refresh the report data to show updated values
    } catch (error: any) {
      console.error('Error adding ledger entry:', error);
      alert(error.message || lt('Failed to add ledger entry'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const resetForm = () => {
    setSelectedPaymentId('');
    setPreSelectedPaymentId(null);
    setSelectedPaymentDetails(null);
    setEffectiveDate('');
    setAccrual('');
    setOrder('');
    setComment('');
    setIsSubmitting(false);
    setAddLedgerStep('payment');
    setSelectedCounteragentUuid('');
    setSkipCounteragentFilter(null);
    setSelectedProjectUuid('');
    setSelectedFinancialCodeUuid('');
    setSelectedJobUuid('');
    setSelectedCurrencyUuid('');
    setSelectedIncomeTax(false);
    setSelectedLabel('');
    setIsCreatingPayment(false);
  };

  const resetAOForm = () => {
    setAoEffectiveDate('');
    setAoAccrual('');
    setAoOrder('');
    setAoComment('');
    setIsAOSubmitting(false);
  };

  const handleAOOpenChange = (open: boolean) => {
    setIsAOOpen(open);
    if (!open) {
      resetAOForm();
    }
  };

  const handleAddAccrualOrderBulk = async () => {
    if (isAOSubmitting) return;
    if (selectedPaymentIds.size === 0) {
      alert(lt('Select at least one payment'));
      return;
    }

    const accrualValue = aoAccrual ? parseFloat(aoAccrual) : null;
    const orderValue = aoOrder ? parseFloat(aoOrder) : null;

    if ((!accrualValue || accrualValue === 0) && (!orderValue || orderValue === 0)) {
      alert(lt('Either Accrual or Order must be provided and cannot be zero'));
      return;
    }

    let isoDate: string | undefined = undefined;
    if (aoEffectiveDate) {
      const datePattern = /^(\d{2})\.(\d{2})\.(\d{4})$/;
      const match = aoEffectiveDate.match(datePattern);
      if (match) {
        const [, day, month, year] = match;
        isoDate = `${year}-${month}-${day}`;
      } else {
        alert(lt('Please enter date in dd.mm.yyyy format (e.g., 07.01.2026)'));
        return;
      }
    }

    setIsAOSubmitting(true);
    try {
      const entries = Array.from(selectedPaymentIds).map((paymentId) => ({
        paymentId,
        effectiveDate: isoDate,
        accrual: accrualValue,
        order: orderValue,
        comment: aoComment || undefined,
      }));

      const response = await fetch('/api/payments-ledger/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entries }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to create bulk ledger entries');
      }

      setIsAOOpen(false);
      resetAOForm();
      setSelectedPaymentIds(new Set());
      fetchData({ silent: true });
    } catch (error: any) {
      console.error('Error adding bulk accrual/order:', error);
      alert(error.message || lt('Failed to add accruals/orders'));
    } finally {
      setIsAOSubmitting(false);
    }
  };

  const handleCreatePayment = async () => {
    if (!selectedCounteragentUuid || !selectedFinancialCodeUuid || !selectedCurrencyUuid) {
      alert(lt('Please fill Counteragent, Financial Code, and Currency'));
      return;
    }

    setIsCreatingPayment(true);
    try {
      const response = await savePaymentRequest('/api/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          counteragentUuid: selectedCounteragentUuid,
          projectUuid: selectedProjectUuid || null,
          financialCodeUuid: selectedFinancialCodeUuid,
          jobUuid: selectedJobUuid || null,
          incomeTax: selectedIncomeTax,
          currencyUuid: selectedCurrencyUuid,
          label: selectedLabel || null
        })
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to create payment');
      }

      const result = await response.json();
      const newPaymentId = result?.data?.payment_id || result?.data?.paymentId;

      if (!newPaymentId) {
        throw new Error('Payment ID not returned from server');
      }

      const counteragent = counteragents.find(ca => (ca.counteragent_uuid || ca.counteragentUuid) === selectedCounteragentUuid);
      const project = projects.find(p => p.projectUuid === selectedProjectUuid);
      const job = jobs.find(j => j.jobUuid === selectedJobUuid);
      const financialCode = financialCodes.find(fc => fc.uuid === selectedFinancialCodeUuid);
      const currency = currencies.find(c => c.uuid === selectedCurrencyUuid);

      setPreSelectedPaymentId(newPaymentId);
      setSelectedPaymentId(newPaymentId);
      setSelectedPaymentDetails({
        paymentId: newPaymentId,
        counteragent: counteragent?.name || 'N/A',
        project: project?.projectIndex || project?.projectName || 'N/A',
        job: job?.jobDisplay || job?.jobName || 'N/A',
        financialCode: financialCode?.validation || financialCode?.code || 'N/A',
        incomeTax: selectedIncomeTax,
        currency: currency?.code || 'N/A'
      });

      await fetchPayments();
      setAddLedgerStep('ledger');
    } catch (error: any) {
      console.error('Error creating payment:', error);
      alert(error.message || lt('Failed to create payment'));
    } finally {
      setIsCreatingPayment(false);
    }
  };

  const handleSkipToLedger = () => {
    if (selectedCounteragentUuid) {
      const ca = counteragents.find(c => (c.counteragent_uuid || c.counteragentUuid) === selectedCounteragentUuid);
      setSkipCounteragentFilter({
        uuid: selectedCounteragentUuid,
        name: ca?.counteragent || ca?.name || selectedCounteragentUuid,
      });
    } else {
      setSkipCounteragentFilter(null);
    }
    setAddLedgerStep('ledger');
  };

  const openDialogForPayment = async (paymentId: string) => {
    // Always reload the payment list: the payment's project or job may have been bound
    // (Edit payment) since it was loaded, and the dialog shows them from this list.
    setSelectedPaymentDetails(null);
    setPreSelectedPaymentId(null);
    await fetchPayments();
    setAddLedgerStep('ledger');
    // Lazy-load projects (needed for optional dropdown in payment form if user navigates back)
    fetchProjects();
    setIsDialogOpen(true);
    // Defer lookup to next render when state is settled
    setPreSelectedPaymentId(paymentId);
    setSelectedPaymentId(paymentId);
  };

  const openEditPaymentDialog = (row: PaymentReport) => {
    setEditPaymentRowId(row.paymentRowId ?? null);
    setEditPaymentId(row.paymentId || '');
    setEditLabel(row.label || '');
    setEditCounteragentUuid(row.counteragentUuid || '');
    setEditFinancialCodeUuid(row.financialCodeUuid || '');
    setEditCurrencyUuid(row.currencyUuid || '');
    setEditProjectUuid(row.projectUuid || '');
    setEditJobUuid(row.jobUuid || '');
    setEditInsiderUuid(row.insiderUuid || '');
    setEditIncomeTax(Boolean(row.incomeTax));
    setEditIsRecurring(Boolean(row.isRecurring));
    setEditIsActive(row.isActive ?? true);
    setEditPaymentError(null);
    setIsEditPaymentOpen(true);
    // Lazy-load dictionaries for the dropdowns
    fetchDictionaries();
    fetchCounterAgents();
    fetchProjects();
    if (insiderOptions.length === 0) {
      fetch('/api/insider-selection')
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (Array.isArray(data?.options)) setInsiderOptions(data.options);
        })
        .catch(() => {});
    }
  };

  // A payment with a project takes the project's insider (shown read-only in Edit Payment).
  const editProjectInsiderName = useMemo(() => {
    if (!editProjectUuid) return '';
    const project = projects.find((p) => (p.projectUuid || p.project_uuid) === editProjectUuid);
    return (project?.insiderName || project?.insider_name || '') as string;
  }, [editProjectUuid, projects]);

  const handleSavePaymentEdit = async () => {
    if (!editPaymentRowId) {
      setEditPaymentError('Missing payment record id.');
      return;
    }

    if (!editCounteragentUuid || !editFinancialCodeUuid || !editCurrencyUuid) {
      setEditPaymentError('Counteragent, financial code, and currency are required.');
      return;
    }

    setIsEditPaymentSaving(true);
    setEditPaymentError(null);
    try {
      const response = await savePaymentRequest(`/api/payments?id=${editPaymentRowId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectUuid: editProjectUuid || null,
          counteragentUuid: editCounteragentUuid,
          financialCodeUuid: editFinancialCodeUuid,
          jobUuid: editJobUuid || null,
          // Only a payment without a project sets its own insider; with a project it is the project's.
          insiderUuid: editProjectUuid ? undefined : editInsiderUuid || undefined,
          incomeTax: editIncomeTax,
          currencyUuid: editCurrencyUuid,
          paymentId: editPaymentId || null,
          label: editLabel || null,
          isActive: editIsActive,
          isRecurring: editIsRecurring,
        }),
      });

      if (!response.ok) {
        const errorPayload = await response.json().catch(() => ({}));
        if (response.status === 409 && errorPayload?.code === 'PAYMENT_HAS_LEDGER_ACTIVITY') {
          alert(errorPayload.error || lt('This payment cannot be set inactive because it has accrual/order entries in Payments Ledger.'));
        }
        setEditPaymentError(errorPayload.error || 'Failed to update payment.');
        return;
      }

      setIsEditPaymentOpen(false);
      await fetchData({ silent: true });
      await fetchPayments();
    } catch (error) {
      console.error('Error updating payment:', error);
      setEditPaymentError('Failed to update payment.');
    } finally {
      setIsEditPaymentSaving(false);
    }
  };

  const handleDialogOpenChange = (open: boolean) => {
    setIsDialogOpen(open);
    if (!open) {
      resetForm();
    } else {
      setAddLedgerStep('payment');
      // Lazy-load all dialog dependencies
      fetchCounterAgents();
      fetchProjects();
      fetchDictionaries();
      fetchPayments();
    }
  };

  const getLocalTodayIso = useCallback(() => {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }, []);

  const getMaxDateFilter = useCallback(() => {
    if (dateFilterMode === 'today') {
      return getLocalTodayIso();
    }
    if (dateFilterMode === 'custom' && customDate) {
      const m = customDate.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
      if (m) return `${m[3]}-${m[2]}-${m[1]}`;
      if (/^\d{4}-\d{2}-\d{2}$/.test(customDate)) return customDate;
      return null;
    }
    return null;
  }, [dateFilterMode, customDate, getLocalTodayIso]);

  const fetchData = useCallback(async (options?: { silent?: boolean }) => {
    const isSilentRefresh = options?.silent === true;
    try {
      if (!isSilentRefresh) {
        setLoading(true);
      }
      
      // Build query params for date filter
      const params = new URLSearchParams();
      if (dateFilterMode === 'today') {
        const today = getLocalTodayIso();
        params.set('maxDate', today);
        console.log('[Payments Report] Filtering by today:', today);
      } else if (dateFilterMode === 'custom' && customDate) {
        const mc = customDate.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
        const isoCustom = mc ? `${mc[3]}-${mc[2]}-${mc[1]}` : (/^\d{4}-\d{2}-\d{2}$/.test(customDate) ? customDate : null);
        if (isoCustom) {
          params.set('maxDate', isoCustom);
          console.log('[Payments Report] Filtering by custom date:', isoCustom);
        } else {
          console.warn('[Payments Report] Ignoring invalid custom date filter:', customDate);
        }
      } else {
        console.log('[Payments Report] No date filter applied');
      }

      if (insiderUuids.length > 0) {
        params.set('insiderUuids', insiderUuids.join(','));
      }
      
      const url = `/api/payments-report${params.toString() ? '?' + params.toString() : ''}`;
      console.log('[Payments Report] Fetching from:', url);
      const response = await fetch(url);
      if (!response.ok) throw new Error('Failed to fetch report data');
      const result = await response.json();
      if (!Array.isArray(result)) {
        console.warn('[Payments Report] Expected array response, received:', result);
        setData([]);
      } else {
        console.log('[Payments Report] Received', result.length, 'records');
        setData(result);
      }
    } catch (error) {
      console.error('Error fetching report:', error);
    } finally {
      if (!isSilentRefresh) {
        setLoading(false);
      }
    }
  }, [dateFilterMode, customDate, getLocalTodayIso, insiderUuids]);

  useEffect(() => {
    const paymentIds = Array.from(new Set(data.map((row) => row.paymentId).filter(Boolean)));
    if (paymentIds.length === 0) {
      setAttachmentCounts({});
      return;
    }

    let cancelled = false;

    const fetchAttachmentCounts = async () => {
      try {
        const response = await fetch(
          `/api/payments/attachments`,
          {
            method: 'POST',
            cache: 'no-store',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ paymentIds, countsOnly: true }),
          },
        );
        if (!response.ok) throw new Error('Failed to fetch payment attachment counts');
        const result = await response.json();
        if (!cancelled) {
          // Merge new counts into existing state so stale counts stay visible
          // during re-fetches (prevents flash to 0 on filter/data change)
          setAttachmentCounts((prev) => ({ ...prev, ...(result.counts || {}) }));
          setProjectFileCounts((prev) => ({ ...prev, ...(result.projectCounts || {}) }));
        }
      } catch (error) {
        console.error('Error fetching payment attachment counts:', error);
        // Do not reset counts on error — keep last known values
      }
    };

    void fetchAttachmentCounts();

    return () => {
      cancelled = true;
    };
  }, [data]);

  // Listen for ledger updates from other tabs
  useEffect(() => {
    if (broadcastChannel) {
      const handleMessage = (event: MessageEvent) => {
        if (event.data.type === 'ledger-updated') {
          console.log('[Payments Report] Ledger updated in another tab, refreshing data...');
          // Refresh the report to show updated values
          fetchData({ silent: true });
        }
      };

      broadcastChannel.addEventListener('message', handleMessage);

      return () => {
        broadcastChannel.removeEventListener('message', handleMessage);
      };
    }
  }, [broadcastChannel, fetchData]);

  // broadcastChannel is closed by the effect that creates it (no separate cleanup needed).

  const handleToggleColumn = (columnKey: string) => {
    setColumns(prev => 
      prev.map(col => 
        col.key === columnKey ? { ...col, visible: !col.visible } : col
      )
    );
  };

  const splitUserEmails = (value: unknown) => {
    if (value === null || value === undefined) return [];
    return String(value)
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  };

  const normalizeUserEmail = (value: string) => value.trim().toLowerCase();

  // Pre-filter data by active condition (view) before passing to hook
  const conditionsFilteredData = useMemo(() => {
    if (!selectedCondition || selectedCondition === 'ALL') return data;
    return data.filter(row => {
      switch (selectedCondition) {
        case 'Accrual>0': return row.accrual > 0;
        case 'Accrual<0': return row.accrual < 0;
        case 'Accrual=0': return row.accrual === 0;
        case 'Order>0': return row.order > 0;
        case 'Order<0': return row.order < 0;
        case 'Order=0': return row.order === 0;
        case 'Paid>0': return row.payment > 0;
        case 'Paid<0': return row.payment < 0;
        case 'Paid=0': return row.payment === 0;
        case 'Due>0': return row.due > 0;
        case 'Due<0': return row.due < 0;
        case 'Due=0': return row.due === 0;
        case 'Balance>0': return row.balance > 0;
        case 'Balance<0': return row.balance < 0;
        case 'Balance=0': return row.balance === 0;
        case 'Current Due>0': return row.due > 0;
        case 'Current Due<0': return row.due < 0;
        case 'Current Due=0': return row.due === 0;
        case 'Confirmed': return Boolean(row.confirmed);
        case 'Confirmed & Due>0': return Boolean(row.confirmed) && row.due > 0;
        case 'Unconfirmed & Due>0': return !row.confirmed && row.due > 0;
        default: return true;
      }
    });
  }, [data, selectedCondition]);

  // Inject aggregated parent rows for bundle payments
  const dataWithBundleAggregates = useMemo(() => {
    // Find bundle payments that have a parent FC
    const bundleRows = conditionsFilteredData.filter(r => r.isBundlePayment && r.parentFinancialCode);
    if (bundleRows.length === 0) return conditionsFilteredData;

    // Group by counteragent + project + parent FC + currency
    const groups = new Map<string, PaymentReport[]>();
    for (const row of bundleRows) {
      const key = `${row.counteragentUuid}|${row.projectUuid}|${row.parentFinancialCodeUuid}|${row.currencyUuid}`;
      const arr = groups.get(key);
      if (arr) arr.push(row); else groups.set(key, [row]);
    }

    // Build aggregate rows
    const aggregates: PaymentReport[] = [];
    for (const [, children] of groups) {
      if (children.length < 2) continue; // only aggregate when there are multiple children
      const first = children[0];
      const totalAccrual = children.reduce((s, r) => s + r.accrual, 0);
      const totalOrder = children.reduce((s, r) => s + r.order, 0);
      const totalPayment = children.reduce((s, r) => s + r.payment, 0);
      const totalFloors = children.reduce((s, r) => s + r.floors, 0);
      aggregates.push({
        ...first,
        paymentId: '',
        isBundleAggregate: true,
        isBundlePayment: false,
        isProjectDerived: false,
        financialCode: first.parentFinancialCode || first.financialCode,
        financialCodeUuid: first.parentFinancialCodeUuid || first.financialCodeUuid,
        job: '',
        jobUuid: null,
        jobCount: 0,
        jobWeight: null,
        label: null,
        users: '',
        accrual: parseFloat(totalAccrual.toFixed(2)),
        order: parseFloat(totalOrder.toFixed(2)),
        payment: parseFloat(totalPayment.toFixed(2)),
        confirmed: children.every(r => r.confirmed),
        accrualPerFloor: totalFloors > 0 ? parseFloat((totalAccrual / totalFloors).toFixed(2)) : 0,
        paidPercent: totalAccrual !== 0 ? parseFloat(((Math.abs(totalPayment) / totalAccrual) * 100).toFixed(2)) : 0,
        due: parseFloat((totalOrder - Math.abs(totalPayment)).toFixed(2)),
        balance: parseFloat((totalAccrual - Math.abs(totalPayment)).toFixed(2)),
        latestDate: children.reduce((max, r) => !max ? r.latestDate : (!r.latestDate ? max : r.latestDate > max ? r.latestDate : max), null as string | null),
      });
    }

    // --- Counteragent bundle aggregates ---
    // Group payments that share the same payment_bundle_uuid
    const caBundleRows = conditionsFilteredData.filter(r => r.paymentBundleUuid);
    const caBundleGroups = new Map<string, PaymentReport[]>();
    for (const row of caBundleRows) {
      const key = row.paymentBundleUuid!;
      const arr = caBundleGroups.get(key);
      if (arr) arr.push(row); else caBundleGroups.set(key, [row]);
    }

    const caAggregates: PaymentReport[] = [];
    for (const [bundleUuid, children] of caBundleGroups) {
      if (children.length < 2) continue;
      const first = children[0];
      const totalAccrual = children.reduce((s, r) => s + r.accrual, 0);
      const totalOrder = children.reduce((s, r) => s + r.order, 0);
      const totalPayment = children.reduce((s, r) => s + r.payment, 0);
      const totalFloors = children.reduce((s, r) => s + r.floors, 0);
      caAggregates.push({
        ...first,
        paymentId: '',
        isBundleAggregate: true,
        isCounteragentBundleAggregate: true,
        isBundlePayment: false,
        isProjectDerived: false,
        paymentBundleUuid: bundleUuid,
        counteragent: `Bundle (${children.length})`,
        counteragentUuid: null,
        counteragentId: null,
        counteragentIban: null,
        job: '',
        jobUuid: null,
        jobCount: 0,
        jobWeight: null,
        label: null,
        users: '',
        accrual: parseFloat(totalAccrual.toFixed(2)),
        order: parseFloat(totalOrder.toFixed(2)),
        payment: parseFloat(totalPayment.toFixed(2)),
        confirmed: children.every(r => r.confirmed),
        accrualPerFloor: totalFloors > 0 ? parseFloat((totalAccrual / totalFloors).toFixed(2)) : 0,
        paidPercent: totalAccrual !== 0 ? parseFloat(((Math.abs(totalPayment) / totalAccrual) * 100).toFixed(2)) : 0,
        due: parseFloat((totalOrder - Math.abs(totalPayment)).toFixed(2)),
        balance: parseFloat((totalAccrual - Math.abs(totalPayment)).toFixed(2)),
        latestDate: children.reduce((max, r) => !max ? r.latestDate : (!r.latestDate ? max : r.latestDate > max ? r.latestDate : max), null as string | null),
      });
    }

    return [...aggregates, ...caAggregates, ...conditionsFilteredData];
  }, [conditionsFilteredData]);

  const {
    searchTerm,
    setSearchTerm,
    sortColumn,
    sortDirection,
    setSortColumn,
    setSortDirection,
    filters,
    handleFilterChange,
    handleSort,
    filteredData,
    sortedData,
    paginatedData,
    currentPage,
    setCurrentPage,
    pageSize,
    setPageSize,
    totalPages,
    activeFilterCount,
    clearFilters,
    getColumnValues,
  } = useTableFilters<PaymentReport, ColumnKey>({
    data: dataWithBundleAggregates,
    columns: columns as any[],
    defaultSortColumn: 'latestDate' as ColumnKey,
    defaultSortDirection: 'desc',
    filtersStorageKey,
  });

  // Override filters from URL query parameters on initial mount
  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const counteragentUuidParam = urlParams.get('counteragentUuid');
    const projectUuidParam = urlParams.get('projectUuid');
    const jobUuidParam = urlParams.get('jobUuid');
    const financialCodeUuidParam = urlParams.get('financialCodeUuid');
    const hasUrlQuickFilter = Boolean(counteragentUuidParam || projectUuidParam || jobUuidParam || financialCodeUuidParam);

    // Handle pre-filter props from Services Report cost filter
    const hasPropFilter = Boolean(preFilterPaymentIds || preFilterIsIncome !== undefined);

    if (hasUrlQuickFilter || hasPropFilter) {
      clearFilters();
      setSearchTerm('');
      
      if (counteragentUuidParam) {
        handleFilterChange('counteragentUuid' as ColumnKey, { mode: 'facet', values: new Set([counteragentUuidParam]) });
      }
      if (projectUuidParam) {
        handleFilterChange('projectUuid' as ColumnKey, { mode: 'facet', values: new Set([projectUuidParam]) });
      }
      if (jobUuidParam) {
        handleFilterChange('jobUuid' as ColumnKey, { mode: 'facet', values: new Set([jobUuidParam]) });
      }
      if (financialCodeUuidParam) {
        handleFilterChange('financialCodeUuid' as ColumnKey, { mode: 'facet', values: new Set([financialCodeUuidParam]) });
      }
      
      // Apply pre-filters from props (cost payment ID filtering)
      if (preFilterPaymentIds) {
        const paymentIds = preFilterPaymentIds.split(',').map(id => id.trim()).filter(id => id.length > 0);
        if (paymentIds.length > 0) {
          handleFilterChange('paymentId' as ColumnKey, { mode: 'facet', values: new Set(paymentIds) });
        }
      }
      if (preFilterIsIncome !== undefined) {
        handleFilterChange('financialCodeIsIncome' as ColumnKey, { mode: 'facet', values: new Set([preFilterIsIncome.toString()]) });
      }
      
      // Remove query params from URL so they don't re-apply on next mount
      if (hasUrlQuickFilter) {
        window.history.replaceState({}, '', window.location.pathname);
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preFilterPaymentIds, preFilterIsIncome]);

  // Email link of a sent payments report (?sentReport=N): show exactly its payments, selected, with
  // the date limit the report was sent with, so they can be worked on further.
  useEffect(() => {
    const reportParam = new URLSearchParams(window.location.search).get('sentReport');
    if (!reportParam) return;
    window.history.replaceState({}, '', window.location.pathname);
    void (async () => {
      try {
        const res = await fetch(`/api/payments-report/sends?id=${encodeURIComponent(reportParam)}`);
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body?.error || 'Could not open the report');
        const send = body.data as { id: number; paymentIds: string[]; maxDate: string | null };
        clearFilters();
        setSearchTerm('');
        handleFilterChange('paymentId' as ColumnKey, { mode: 'facet', values: new Set(send.paymentIds) });
        setSelectedPaymentIds(new Set(send.paymentIds));
        if (send.maxDate) {
          const [y, m, d] = send.maxDate.split('-');
          setDateFilterMode('custom');
          setCustomDate(`${d}.${m}.${y}`);
        }
        setSentReportView({ id: send.id, count: send.paymentIds.length, maxDate: send.maxDate });
      } catch (error) {
        alert(error instanceof Error ? error.message : lt('Could not open the report'));
      }
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Wrap getColumnValues to split user emails for the 'users' facet
  const getUniqueValues = useCallback((columnKey: ColumnKey): any[] => {
    if (columnKey === 'users') {
      const rawValues = getColumnValues(columnKey);
      const emails = new Set<string>();
      rawValues.forEach((val) => {
        splitUserEmails(val).forEach((email: string) => {
          emails.add(normalizeUserEmail(email));
        });
      });
      return Array.from(emails).sort();
    }
    return getColumnValues(columnKey);
  }, [getColumnValues]);

  const formatValue = (
    value: any,
    format?: 'currency' | 'number' | 'boolean' | 'date' | 'percent',
    columnKey?: ColumnKey
  ) => {
    if (value === null || value === undefined) return '-';
    
    if (format === 'boolean') {
      return (
        <Checkbox
          checked={value}
          disabled
          className="cursor-default"
        />
      );
    }
    
    if (format === 'date') {
      if (!value) return '-';
      const date = new Date(value);
      const day = String(date.getDate()).padStart(2, '0');
      const month = String(date.getMonth() + 1).padStart(2, '0');
      const year = date.getFullYear();
      return `${day}.${month}.${year}`;
    }
    
    if (format === 'percent') {
      return `${Number(value).toFixed(2)}%`;
    }
    
    if (format === 'currency' || format === 'number') {
      const numericValue = Number(value);
      const shouldKeepSign = columnKey === 'due' || columnKey === 'balance';
      const displayValue = shouldKeepSign ? numericValue : Math.abs(numericValue);
      return displayValue.toLocaleString('en-US', {
        minimumFractionDigits: format === 'currency' ? 2 : 0,
        maximumFractionDigits: 2,
      });
    }
    
    return String(value);
  };

  const handleCopyPaymentId = async (paymentId: string) => {
    if (!paymentId) return;
    try {
      await navigator.clipboard.writeText(paymentId);
    } catch (error) {
      console.error('Failed to copy payment ID:', error);
    }
  };

  const sanitizeRecipientName = (name: string) => {
    return name
      .replace(/\s*\(\s*ს\.კ\.[^)]*\)\s*/g, ' ')
      .replace(/\s*-\s*ფიზ\.\s*პირი\s*/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
  };

  const buildCounteragentExportName = (record: PaymentReport) => {
    return record.counteragentName || record.counteragent || '';
  };

  const buildPaymentDescription = (template: string | null | undefined, row: PaymentReport) => {
    const variables = {
      project: row.projectName || row.project || '',
      job_no: row.job || '',
      job_name: row.job || '',
      job: row.job || ''
    } as const;

    if (!template) return '';
    const raw = template.trim();
    if (!raw) return '';

    const parts = raw.split('+').map((part) => part.trim()).filter(Boolean);
    const renderPart = (part: string) => {
      let value = part;
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      return value
        .replace(/@project/gi, variables.project)
        .replace(/@job_no/gi, variables.job_no)
        .replace(/@job_name/gi, variables.job_name)
        .replace(/@jobno/gi, variables.job_no)
        .replace(/@job/gi, variables.job);
    };

    if (parts.length === 0) return '';
    if (parts.length === 1) return renderPart(parts[0]);
    return parts.map(renderPart).join('');
  };

  const handleToggleSelect = (paymentId: string) => {
    setSelectedPaymentIds((prev) => {
      const next = new Set(prev);
      if (next.has(paymentId)) {
        next.delete(paymentId);
      } else {
        next.add(paymentId);
      }
      return next;
    });
  };

  const handleToggleSelectAll = (paymentIds: string[]) => {
    setSelectedPaymentIds((prev) => {
      const next = new Set(prev);
      const allSelected = paymentIds.length > 0 && paymentIds.every((id) => next.has(id));
      if (allSelected) {
        paymentIds.forEach((id) => next.delete(id));
      } else {
        paymentIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const fetchExchangeRate = async (currency: string, date: string) => {
    if (currency.toUpperCase() === 'GEL') return 1;

    const rateResponse = await fetch(`/api/exchange-rates?date=${date}&currency=${currency}`);
    if (rateResponse.ok) {
      const rateData = await rateResponse.json();
      if (rateData?.rate) return Number(rateData.rate);
    }

    const updateResponse = await fetch('/api/exchange-rates/update', { method: 'POST' });
    if (!updateResponse.ok) {
      throw new Error('Failed to update exchange rates');
    }

    const retryResponse = await fetch(`/api/exchange-rates?date=${date}&currency=${currency}`);
    if (!retryResponse.ok) {
      throw new Error('Failed to fetch exchange rate after update');
    }
    const retryData = await retryResponse.json();
    if (!retryData?.rate) {
      throw new Error('Exchange rate not available');
    }
    return Number(retryData.rate);
  };

  const getTbilisiToday = () => {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Tbilisi',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return formatter.format(new Date());
  };

  // Bank files convert other currencies at today's NBG rate. When today's rate is not stored, the
  // lookup falls back to the latest earlier date; ask NBG for it first (sync), and if it is still
  // missing, say which date and rate will be used and let the user stop (decided 2026-12-01).
  const confirmExportRates = async (records: PaymentReport[]) => {
    const today = getTbilisiToday();
    const currencies = Array.from(
      new Set(records.map((r) => (r.currency || 'GEL').toUpperCase()).filter((c) => c !== 'GEL'))
    );
    if (currencies.length === 0) return true;
    const lookup = async () =>
      Promise.all(
        currencies.map(async (currency) => {
          const res = await fetch(`/api/exchange-rates?date=${today}&currency=${currency}`);
          const body = res.ok ? await res.json().catch(() => null) : null;
          return { currency, date: (body?.date as string | undefined) ?? null, rate: body?.rate ?? null };
        })
      );
    let found = await lookup();
    if (found.some((f) => f.date !== today)) {
      await fetch('/api/exchange-rates/update', { method: 'POST' }).catch(() => null);
      found = await lookup();
    }
    const stale = found.filter((f) => f.date !== today);
    if (stale.length === 0) return true;
    const fmt = (d: string | null) => (d ? d.split('-').reverse().join('.') : 'none');
    return window.confirm(
      lt('Today\'s ({v0}) NBG rate is not available yet for:\n', { v0: fmt(today) }) +
        stale.map((s) => `- ${s.currency}: the latest is from ${fmt(s.date)}${s.rate ? ` (${s.rate})` : ''}`).join('\n') +
        lt('\n\nContinue and convert with {v0}?', { v0: stale.length === 1 ? 'that rate' : 'those rates' })
    );
  };

  const calculateExportAmount = async (row: PaymentReport) => {
    const due = Number(row.due || 0);
    const currency = (row.currency || 'GEL').toUpperCase();
    if (currency === 'GEL') return Math.round(due * 100) / 100;

    const rateDate = getTbilisiToday();
    const rate = await fetchExchangeRate(currency, rateDate);
    const converted = due / (1 / rate);
    return Math.round(converted * 100) / 100;
  };

  const getBankExportEligibility = (rows: PaymentReport[]) => {
    const eligible: PaymentReport[] = [];
    const ineligible: PaymentReport[] = [];
    rows.forEach((row) => {
      const due = Number(row.due || 0);
      if (row.confirmed && due > 0) {
        eligible.push(row);
      } else {
        ineligible.push(row);
      }
    });
    return { eligible, ineligible };
  };

  const confirmBankExport = (ineligible: PaymentReport[]) => {
    if (ineligible.length === 0) return true;
    const maxDetails = 20;
    const detailLines = ineligible.slice(0, maxDetails).map((row) =>
      `- ${row.paymentId} | confirmed: ${row.confirmed ? 'Yes' : 'No'} | due: ${row.due}`
    );
    const moreCount = ineligible.length - detailLines.length;
    const detailSuffix = moreCount > 0 ? `\n...and ${moreCount} more` : '';
    const message =
      `Some selected payments are not eligible for bank export (must be Confirmed and Due > 0).\n\n` +
      `${detailLines.join('\n')}${detailSuffix}\n\n` +
      `Proceed with exporting only eligible payments?`;
    return confirm(message);
  };

  const splitIbans = (value: string | null | undefined) => {
    if (!value) return [] as string[];
    return value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  };

  const saveCounteragentIban = async (record: PaymentReport, iban: string) => {
    if (!record.counteragentRowId) {
      throw new Error(`Cannot save IBAN for ${record.paymentId}: counteragent row id is missing.`);
    }

    const response = await fetch(`/api/counteragents?id=${record.counteragentRowId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ iban }),
    });

    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw new Error(result?.error || `Failed to save IBAN for ${record.paymentId}`);
    }
  };

  const resolveInsiderSenderAccountForExport = async (
    records: PaymentReport[],
    bankHint: string
  ): Promise<Map<string, string>> => {
    const result = new Map<string, string>();

    const uniqueInsiderUuids = [
      ...new Set(records.map((r) => r.insiderUuid).filter((u): u is string => !!u)),
    ];

    if (uniqueInsiderUuids.length === 0) {
      return result;
    }

    const res = await fetch(`/api/insider-bank-accounts?insiderUuids=${uniqueInsiderUuids.join(',')}`);
    if (!res.ok) {
      throw new Error('Failed to fetch insider bank accounts');
    }

    const accounts: {
      insiderUuid: string;
      accountNumber: string;
      bankName: string | null;
      currencyCode: string | null;
      parsingSchemeName: string | null;
    }[] = await res.json();

    const byInsider = new Map<string, typeof accounts>();
    for (const acc of accounts) {
      if (!byInsider.has(acc.insiderUuid)) byInsider.set(acc.insiderUuid, []);
      byInsider.get(acc.insiderUuid)!.push(acc);
    }

    for (const insiderUuid of uniqueInsiderUuids) {
      const insiderAccounts = byInsider.get(insiderUuid) || [];
      const insiderName =
        records.find((r) => r.insiderUuid === insiderUuid)?.insiderName || insiderUuid;

      if (insiderAccounts.length === 0) {
        const entered = prompt(
          lt('Insider "{v0}" has no active bank account.\nEnter sender account number/IBAN for export:', { v0: insiderName })
        );
        if (!entered || !entered.trim()) {
          throw new Error(`Sender account is required for insider "${insiderName}". Export cancelled.`);
        }
        result.set(insiderUuid, entered.trim());
        continue;
      }

      const bankFiltered = insiderAccounts.filter((a) => {
        const name = (a.bankName || '').toUpperCase();
        const scheme = (a.parsingSchemeName || '').toUpperCase();
        return (
          name.includes(bankHint.toUpperCase()) || scheme.includes(bankHint.toUpperCase())
        );
      });

      const candidates = bankFiltered.length > 0 ? bankFiltered : insiderAccounts;

      if (candidates.length === 1) {
        result.set(insiderUuid, candidates[0].accountNumber);
      } else {
        const options = candidates
          .map(
            (a, i) =>
              `${i + 1}. ${a.accountNumber} (${a.bankName || 'Unknown'} ${a.currencyCode || ''})`
          )
          .join('\n');
        const choice = prompt(
          lt('Insider "{v0}" has multiple {v1} accounts.\nSelect account number:\n\n{v2}', { v0: insiderName, v1: bankHint, v2: options })
        );
        if (!choice) {
          throw new Error(
            `Account selection is required for insider "${insiderName}". Export cancelled.`
          );
        }
        const idx = Number(choice);
        if (!Number.isInteger(idx) || idx < 1 || idx > candidates.length) {
          throw new Error(
            `Invalid account selection for insider "${insiderName}". Export cancelled.`
          );
        }
        result.set(insiderUuid, candidates[idx - 1].accountNumber);
      }
    }

    return result;
  };

  const resolveIbansForExport = async (records: PaymentReport[]) => {
    const resolvedByPaymentId = new Map<string, string>();
    const resolvedByCounteragent = new Map<string, string>();

    for (const record of records) {
      const counteragentKey = record.counteragentUuid || `payment:${record.paymentId}`;

      if (resolvedByCounteragent.has(counteragentKey)) {
        resolvedByPaymentId.set(record.paymentId, resolvedByCounteragent.get(counteragentKey) || '');
        continue;
      }

      const existingIbans = splitIbans(record.counteragentIban);
      let selectedIban = '';

      if (existingIbans.length === 0) {
        const entered = prompt(
          lt('Counteragent "{v0}" has no IBAN.\n', { v0: record.counteragent }) +
          lt('Enter IBAN for payment {v0}:', { v0: record.paymentId })
        );

        if (!entered || !entered.trim()) {
          throw new Error(`IBAN is required for ${record.paymentId}. Export cancelled.`);
        }

        selectedIban = entered.trim();
        await saveCounteragentIban(record, selectedIban);
      } else if (existingIbans.length === 1) {
        selectedIban = existingIbans[0];
      } else {
        const options = existingIbans
          .map((iban, index) => `${index + 1}. ${iban}`)
          .join('\n');
        const choice = prompt(
          lt('Counteragent "{v0}" has multiple IBANs.\n', { v0: record.counteragent }) +
          lt('Select IBAN number for payment {v0}:\n\n{v1}', { v0: record.paymentId, v1: options })
        );

        if (!choice) {
          throw new Error(`IBAN selection is required for ${record.paymentId}. Export cancelled.`);
        }

        const selectedIndex = Number(choice);
        if (!Number.isInteger(selectedIndex) || selectedIndex < 1 || selectedIndex > existingIbans.length) {
          throw new Error(`Invalid IBAN selection for ${record.paymentId}. Export cancelled.`);
        }

        selectedIban = existingIbans[selectedIndex - 1];
      }

      resolvedByCounteragent.set(counteragentKey, selectedIban);
      resolvedByPaymentId.set(record.paymentId, selectedIban);
    }

    return resolvedByPaymentId;
  };

  const BOG_EXPORT_HEADERS = [
    'გამგზავნის ანგარიშის ნომერი',
    'დოკუმენტის ნომერი',
    'მიმღები ბანკის კოდი(არასავალდებულო)',
    'მიმღების ანგარიშის ნომერი',
    'მიმღების დასახელება',
    'მიმღების საიდენტიფიკაციო კოდი',
    'დანიშნულება',
    'თანხა',
    'ხელფასი',
    'გადარიცხვის მეთოდი',
    'დამატებითი ინფორმაცია',
  ];

  // Before a bank file (payment order): a counteragent that is a natural person, individual or
  // small entrepreneur must have a phone number. Asks for the missing ones and saves them on the
  // counteragents; resolves false when the user cancels (then no file is made).
  const ensurePhonesForExport = (records: PaymentReport[]): Promise<boolean> => {
    const byCounteragent = new Map<number, MissingPhoneItem>();
    for (const record of records) {
      if (!record.counteragentIsNaturalPerson || !record.counteragentRowId) continue;
      if (String(record.counteragentPhone ?? '').trim()) continue;
      if (!byCounteragent.has(record.counteragentRowId)) {
        byCounteragent.set(record.counteragentRowId, {
          counteragentRowId: record.counteragentRowId,
          name: record.counteragentName || record.counteragent,
          entityName: record.counteragentEntityName ?? null,
        });
      }
    }
    if (byCounteragent.size === 0) return Promise.resolve(true);
    return new Promise((resolve) => setMissingPhones({ items: Array.from(byCounteragent.values()), resolve }));
  };

  const finishMissingPhones = (saved: Map<number, string> | null) => {
    const pending = missingPhones;
    setMissingPhones(null);
    if (!pending) return;
    if (saved && saved.size > 0) {
      const patch = (row: PaymentReport) =>
        row.counteragentRowId && saved.has(row.counteragentRowId) ? { ...row, counteragentPhone: saved.get(row.counteragentRowId)! } : row;
      setData((prev) => prev.map(patch));
    }
    pending.resolve(Boolean(saved));
  };

  // BOG export rows for the given payments, grouped by insider. Asks (prompt) for a missing IBAN, the
  // IBAN when there are several, and the sender account when an insider has several BOG accounts;
  // throws when the user cancels. Used by "Export BOG format" and by the bank file emailed after
  // confirming a sent report (one file per insider).
  const buildBogRowsByInsider = async (records: PaymentReport[]) => {
    const [resolvedIbans, insiderSenderAccounts] = await Promise.all([
      resolveIbansForExport(records),
      resolveInsiderSenderAccountForExport(records, 'BOG'),
    ]);
    const groups = new Map<string, { insiderUuid: string | null; insiderName: string; rows: Array<Array<string | number>> }>();
    for (const record of records) {
      const description = buildPaymentDescription(record.financialCodeDescription, record);
      const amount = await calculateExportAmount(record);
      const senderAccount = record.insiderUuid ? (insiderSenderAccounts.get(record.insiderUuid) || '') : '';
      const key = record.insiderUuid || 'none';
      if (!groups.has(key)) {
        groups.set(key, { insiderUuid: record.insiderUuid || null, insiderName: record.insiderName || 'No insider', rows: [] });
      }
      groups.get(key)!.rows.push([
        senderAccount,
        '',
        '',
        resolvedIbans.get(record.paymentId) || '',
        sanitizeRecipientName(buildCounteragentExportName(record)),
        record.counteragentId || '',
        description || 'გადახდა',
        amount,
        '',
        '',
        record.paymentId || '',
      ]);
    }
    return Array.from(groups.values());
  };

  const handleDownloadBankXlsx = async () => {
    const selectedRecords = sortedData.filter((row) => selectedPaymentIds.has(row.paymentId));
    if (selectedRecords.length === 0) {
      alert(lt('No records selected'));
      return;
    }

    const { eligible, ineligible } = getBankExportEligibility(selectedRecords);
    if (eligible.length === 0) {
      alert('No eligible records to export (requires Confirmed and Due > 0).');
      return;
    }
    if (!confirmBankExport(ineligible)) {
      return;
    }
    if (!(await confirmExportRates(eligible))) {
      return;
    }
    if (!(await ensurePhonesForExport(eligible))) {
      return;
    }

    setIsBankExporting(true);
    try {
      const groups = await buildBogRowsByInsider(eligible);
      const worksheet = XLSX.utils.aoa_to_sheet([BOG_EXPORT_HEADERS, ...groups.flatMap((g) => g.rows)]);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'Sheet1');
      XLSX.writeFile(workbook, 'Bank_of_Georgia.xlsx');
    } catch (error: any) {
      console.error('Failed to generate bank XLSX:', error);
      alert(error.message || lt('Failed to generate bank XLSX'));
    } finally {
      setIsBankExporting(false);
    }
  };

  // After payments of a sent report are confirmed (page opened from the report's email link): ask
  // the same IBAN / sender account questions as "Export BOG format" for the newly confirmed payments
  // with Due > 0 and email one BOG file per insider to the "Bank export after confirmation" list.
  const sendBankFilesAfterConfirm = async (reportId: number, newlyConfirmed: PaymentReport[]) => {
    const payable = newlyConfirmed.filter((row) => Number(row.due || 0) > 0);
    if (payable.length === 0) return;
    const insiders = new Set(payable.map((row) => row.insiderUuid || 'none')).size;
    const ok = window.confirm(
      `${payable.length} newly confirmed payment${payable.length === 1 ? '' : plS()} of report №${reportId} have Due > 0.\n\n` +
      lt('Send the BOG bank file{v0} to the "Bank export after confirmation" mailing list?', { v0: insiders > 1 ? `s (${insiders} insiders, one file each)` : '' })
    );
    if (!ok) return;
    if (!(await confirmExportRates(payable))) return;
    if (!(await ensurePhonesForExport(payable))) return;
    setIsBankExporting(true);
    try {
      const files = await buildBogRowsByInsider(payable);
      const res = await fetch('/api/payments-report/bank-export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reportId, files }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error || 'Failed to send the bank file');
      const sent = (body.recipients || []).filter((r: any) => r.status === 'sent').length;
      const fileLines = (body.files || []).map((f: any) => `- ${f.insiderName}: ${f.payments} payments (${f.fileName})`).join('\n');
      alert(
        (body.status === 'failed'
          ? lt('The bank file could not be emailed to anyone (logged).')
          : lt('Bank file{v0} sent to {v1} of {v2} recipients.', { v0: (body.files || []).length > 1 ? plS() : '', v1: sent, v2: (body.recipients || []).length })) +
        `\n\n${fileLines}`
      );
    } catch (error: any) {
      alert(lt('The payments are confirmed, but the bank file was not sent: {v0}\nYou can export it with Bank XLSX → Export BOG format.', { v0: error?.message || error }));
    } finally {
      setIsBankExporting(false);
    }
  };

  const ledgerTemplateHeaders = ['Payment ID', 'Date', 'Accrual', 'Order', 'Comment'];

  const handleDownloadLedgerTemplate = () => {
    const worksheet = XLSX.utils.aoa_to_sheet([ledgerTemplateHeaders]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Ledger Upload');
    XLSX.writeFile(workbook, 'PaymentsLedgerTemplate.xlsx');
  };

  const excelSerialToIso = (value: number) => {
    const epoch = Date.UTC(1899, 11, 30);
    const ms = Math.round(value * 86400000);
    return new Date(epoch + ms).toISOString().split('T')[0];
  };

  const parseLedgerDate = (value: unknown) => {
    if (value === null || value === undefined || value === '') {
      return { date: '', error: 'Date is required' };
    }

    if (value instanceof Date && !Number.isNaN(value.getTime())) {
      const y = value.getFullYear();
      const m = String(value.getMonth() + 1).padStart(2, '0');
      const d = String(value.getDate()).padStart(2, '0');
      return { date: `${y}-${m}-${d}` };
    }

    if (typeof value === 'number' && Number.isFinite(value)) {
      return { date: excelSerialToIso(value) };
    }

    const raw = String(value).trim();
    if (!raw) {
      return { date: '', error: 'Date is required' };
    }

    if (/^\d+(\.\d+)?$/.test(raw)) {
      const numeric = Number(raw);
      if (Number.isFinite(numeric)) {
        return { date: excelSerialToIso(numeric) };
      }
    }

    const ddmmyyyyPattern = /^(\d{2})\.(\d{2})\.(\d{4})$/;
    const ddMatch = raw.match(ddmmyyyyPattern);
    if (ddMatch) {
      const [, day, month, year] = ddMatch;
      return { date: `${year}-${month}-${day}` };
    }

    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      return { date: raw };
    }

    const mmddyyyyPattern = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
    const mdMatch = raw.match(mmddyyyyPattern);
    if (mdMatch) {
      const [, month, day, year] = mdMatch;
      return { date: `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}` };
    }

    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) {
      const y = parsed.getFullYear();
      const m = String(parsed.getMonth() + 1).padStart(2, '0');
      const d = String(parsed.getDate()).padStart(2, '0');
      return { date: `${y}-${m}-${d}` };
    }

    return { date: '', error: `Invalid date: ${raw}` };
  };

  const parseLedgerNumber = (value: unknown, label: string) => {
    if (value === null || value === undefined || value === '') {
      return { value: null };
    }

    const raw = typeof value === 'string' ? value.replace(/,/g, '').trim() : value;
    const numeric = Number(raw);
    if (Number.isNaN(numeric)) {
      return { value: null, error: `Invalid ${label}` };
    }
    return { value: numeric };
  };

  const handleLedgerUploadSelect = async (file: File) => {
    setIsLedgerUploading(true);
    setLedgerUploadError(null);
    setLedgerPreviewRows([]);
    setLedgerUploadFileName(file.name);

    try {
      const arrayBuffer = await file.arrayBuffer();
      // Do NOT use cellDates:true — xlsx-js-style's Date conversion has a
      // floating-point precision bug that produces dates ~11 s before local
      // midnight (e.g. 23:59:49 local), causing getDate() to return the
      // previous day.  With cellDates:false (default), date cells come back
      // as numeric Excel serials which excelSerialToIso converts correctly.
      const workbook = XLSX.read(arrayBuffer, { type: 'array', cellDates: false });
      const sheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[sheetName];
      const rows = XLSX.utils.sheet_to_json(worksheet, { header: 1, raw: true, defval: '' }) as any[][];

      if (!rows || rows.length === 0) {
        setLedgerUploadError('The file appears to be empty.');
        return;
      }

      const headerRow = rows[0].map((cell) => String(cell).trim());
      const headerMap = new Map(headerRow.map((header, index) => [header.toLowerCase(), index]));
      const requiredHeaders = ['payment id', 'date', 'accrual', 'order'];
      const missingHeaders = requiredHeaders.filter((header) => !headerMap.has(header));

      if (missingHeaders.length > 0) {
        setLedgerUploadError(`Missing required headers: ${missingHeaders.join(', ')}`);
        return;
      }

      const previewRows: LedgerUploadRow[] = [];

      rows.slice(1).forEach((row, idx) => {
        const rowNumber = idx + 2;
        const trimmedRow = row.map((cell) => (cell === null || cell === undefined ? '' : cell));
        const hasData = trimmedRow.some((cell) => String(cell).trim() !== '');
        if (!hasData) return;

        const paymentId = String(trimmedRow[headerMap.get('payment id') ?? -1] ?? '').trim();
        const dateCell = trimmedRow[headerMap.get('date') ?? -1];
        const accrualCell = trimmedRow[headerMap.get('accrual') ?? -1];
        const orderCell = trimmedRow[headerMap.get('order') ?? -1];
        const commentCell = headerMap.has('comment')
          ? trimmedRow[headerMap.get('comment') ?? -1]
          : '';

        const errors: string[] = [];
        if (!paymentId) {
          errors.push('Payment ID is required');
        }

        const parsedDate = parseLedgerDate(dateCell);
        if (parsedDate.error) {
          errors.push(parsedDate.error);
        }

        const parsedAccrual = parseLedgerNumber(accrualCell, 'accrual');
        if (parsedAccrual.error) {
          errors.push(parsedAccrual.error);
        }

        const parsedOrder = parseLedgerNumber(orderCell, 'order');
        if (parsedOrder.error) {
          errors.push(parsedOrder.error);
        }

        const accrualValue = parsedAccrual.value ?? 0;
        const orderValue = parsedOrder.value ?? 0;
        if (accrualValue === 0 && orderValue === 0) {
          errors.push('Accrual or Order must be provided');
        }

        previewRows.push({
          rowNumber,
          paymentId,
          effectiveDate: parsedDate.date,
          accrual: parsedAccrual.value,
          order: parsedOrder.value,
          comment: commentCell ? String(commentCell).trim() : null,
          errors,
        });
      });

      if (previewRows.length === 0) {
        setLedgerUploadError('No data rows found in the file.');
        return;
      }

      setLedgerPreviewRows(previewRows);
      setIsLedgerUploadOpen(true);
    } catch (error: any) {
      setLedgerUploadError(error?.message || 'Failed to read the file.');
    } finally {
      setIsLedgerUploading(false);
      if (ledgerUploadInputRef.current) {
        ledgerUploadInputRef.current.value = '';
      }
    }
  };

  const handleApplyLedgerUpload = async () => {
    if (ledgerPreviewRows.length === 0) return;

    const hasErrors = ledgerPreviewRows.some((row) => row.errors.length > 0);
    if (hasErrors) return;

    setIsLedgerApplying(true);
    let logWindow: Window | null = null;
    let logBuffer = '';
    let useDialogFallback = false;

    const writeLog = (message: string) => {
      logBuffer += `${message}\n`;
      if (logWindow) {
        logWindow.document.body.innerHTML = `
          <h2 class="info">Processing...</h2>
          <pre>${logBuffer.replace(/</g, '&lt;')}</pre>
        `;
      } else if (useDialogFallback) {
        setUploadLogText(logBuffer);
      }
    };

    try {
      logWindow = window.open('', 'Ledger Upload Logs', 'width=900,height=700');
      if (logWindow) {
        logWindow.document.write(`
          <html>
            <head>
              <title>Ledger Upload Logs</title>
              <style>
                body { font-family: monospace; padding: 20px; background: #1e1e1e; color: #d4d4d4; }
                pre { white-space: pre-wrap; word-wrap: break-word; }
                h2 { color: #4ec9b0; }
                .info { color: #9cdcfe; }
                .success { color: #4ec9b0; }
                .error { color: #f48771; }
              </style>
            </head>
            <body>
              <h2 class="info">Preparing ledger upload...</h2>
              <pre>Initializing...</pre>
            </body>
          </html>
        `);
        logWindow.document.close();
      } else {
        useDialogFallback = true;
        setUploadLogOpen(true);
        setUploadLogTitle('Preparing upload...');
        setUploadLogText('Popup blocked. Showing logs here...');
      }

      writeLog(`Uploading ${ledgerPreviewRows.length} ledger row(s) from ${ledgerUploadFileName || 'selected file'}`);

      const entries = ledgerPreviewRows.map((row) => ({
        paymentId: row.paymentId,
        effectiveDate: row.effectiveDate,
        accrual: row.accrual ?? 0,
        order: row.order ?? 0,
        comment: row.comment,
      }));

      const paymentIdPreview = Array.from(new Set(entries.map((entry) => entry.paymentId))).slice(0, 20);
      writeLog(`Distinct payment IDs: ${paymentIdPreview.length}${entries.length > 20 ? ' (showing first 20)' : ''}`);
      paymentIdPreview.forEach((paymentId) => writeLog(`→ ${paymentId}`));

      const response = await fetch('/api/payments-ledger/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entries }),
      });

      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        writeLog(`✗ Upload failed: ${result?.error || 'Failed to upload ledger entries'}`);
        if (result?.logs) {
          writeLog('');
          writeLog('Server logs:');
          writeLog(String(result.logs));
        }
        throw new Error(result?.error || 'Failed to upload ledger entries');
      }

      if (result?.logs) {
        writeLog('');
        writeLog('Server logs:');
        writeLog(String(result.logs));
      }
      writeLog(`✓ Upload complete. Inserted rows: ${result?.inserted ?? entries.length}`);

      if (logWindow) {
        logWindow.document.write(`
          <html>
            <head>
              <title>Ledger Upload Logs</title>
              <style>
                body { font-family: monospace; padding: 20px; background: #1e1e1e; color: #d4d4d4; }
                pre { white-space: pre-wrap; word-wrap: break-word; }
                h2 { color: #4ec9b0; }
                .success { color: #4ec9b0; }
                .error { color: #f48771; }
              </style>
            </head>
            <body>
              <h2 class="success">${(result?.message || 'Ledger upload completed').replace(/</g, '&lt;')}</h2>
              <pre>${(result?.logs || logBuffer || 'No logs available').replace(/</g, '&lt;')}</pre>
              <p><button onclick="window.close(); if (window.opener) window.opener.location.reload();">Close and Reload Page</button></p>
            </body>
          </html>
        `);
        logWindow.document.close();
      } else if (useDialogFallback) {
        setUploadLogTitle(result?.message || 'Upload complete');
        setUploadLogText(result?.logs || logBuffer || 'No logs available');
      }

      setIsLedgerUploadOpen(false);
      setLedgerPreviewRows([]);
      setLedgerUploadFileName('');
      broadcastChannel?.postMessage({ type: 'ledger-updated' });
      await fetchData({ silent: true });
    } catch (error: any) {
      setLedgerUploadError(error.message || 'Failed to upload ledger entries');
      if (useDialogFallback) {
        setUploadLogTitle('Upload failed');
      }
    } finally {
      setIsLedgerApplying(false);
    }
  };

  const handleDownloadTbcBankXlsx = async () => {
    const selectedRecords = sortedData.filter((row) => selectedPaymentIds.has(row.paymentId));
    if (selectedRecords.length === 0) {
      alert(lt('No records selected'));
      return;
    }

    const { eligible, ineligible } = getBankExportEligibility(selectedRecords);
    if (eligible.length === 0) {
      alert('No eligible records to export (requires Confirmed and Due > 0).');
      return;
    }
    if (!confirmBankExport(ineligible)) {
      return;
    }
    if (!(await confirmExportRates(eligible))) {
      return;
    }
    if (!(await ensurePhonesForExport(eligible))) {
      return;
    }

    setIsBankExporting(true);

    const headers = [
      'Account Number',
      "Employee's Name",
      'Amount',
      'Description',
      'Additional Description',
      "Beneficiary's Tax Code",
    ];

    try {
      const resolvedIbans = await resolveIbansForExport(eligible);

      const rows = await Promise.all(
        eligible.map(async (record) => {
          const description = buildPaymentDescription(record.financialCodeDescription, record);
          const amount = await calculateExportAmount(record);
          const paymentId = record.paymentId ? record.paymentId.replace(/_/g, ' ').toUpperCase() : '';
          return [
            resolvedIbans.get(record.paymentId) || '',
            sanitizeRecipientName(buildCounteragentExportName(record)),
            amount,
            description || 'Payment',
            paymentId,
            record.counteragentId || '',
          ];
        })
      );

      const worksheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'Sheet1');
      XLSX.writeFile(workbook, 'TBC_BANK.xlsx');
    } catch (error: any) {
      console.error('Failed to generate TBC bank XLSX:', error);
      alert(error.message || lt('Failed to generate bank XLSX'));
    } finally {
      setIsBankExporting(false);
    }
  };

  const handleOpenBaseInfo = async (paymentId: string) => {
    setIsBaseInfoOpen(true);
    setBaseInfoLoading(true);
    setBaseInfoError(null);
    setBaseInfo(null);
    try {
      const response = await fetch(`/api/payment-statement?paymentId=${encodeURIComponent(paymentId)}`);
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.error || 'Failed to load payment info');
      }
      const result = await response.json();
      setBaseInfo(result?.payment || null);
    } catch (error: any) {
      setBaseInfoError(error.message || 'Failed to load payment info');
    } finally {
      setBaseInfoLoading(false);
    }
  };

  const handleCreateBundle = async () => {
    setIsBundleCreating(true);
    setBundleError(null);
    try {
      const paymentIds = Array.from(selectedPaymentIds);
      const response = await fetch('/api/payment-bundles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: bundleLabel || null, paymentIds }),
      });
      const result = await response.json();
      if (!response.ok) {
        setBundleError(result.error || 'Failed to create bundle');
        return;
      }
      setIsBundleDialogOpen(false);
      setBundleLabel('');
      setSelectedPaymentIds(new Set());
      fetchData();
    } catch (err: any) {
      setBundleError(err.message || 'Failed to create bundle');
    } finally {
      setIsBundleCreating(false);
    }
  };

  const handleOpenBundleDistribution = async (projectUuid: string, financialCodeUuid: string) => {
    setBundleDistributionLoading(true);
    setIsBundleDistributionOpen(true);
    
    try {
      // Fetch project data
      const projectRes = await fetch(`/api/projects?uuid=${projectUuid}`);
      const projects = await projectRes.json();
      if (!projectRes.ok || !projects?.[0]) {
        console.error('Failed to load project');
        setBundleDistributionLoading(false);
        return;
      }
      
      const project = projects[0];
      setBundleDistributionProject({
        projectId: Number(project.id),
        projectUuid: project.project_uuid,
        projectName: project.project_name,
        financialCodeUuid: project.financial_code_uuid,
        value: parseFloat(project.value) || 0
      });
      
      // Fetch bundle distribution data
      const distRes = await fetch(`/api/projects/bundle-distribution?projectUuid=${projectUuid}`);
      const distData = await distRes.json();
      if (distRes.ok && Array.isArray(distData)) {
        setBundleDistributionData(distData);
      }
    } catch (err) {
      console.error('Error loading bundle distribution:', err);
    } finally {
      setBundleDistributionLoading(false);
    }
  };

  const handleExportXlsx = () => {
    const fmtNum = (v: any) => (v == null ? '' : Number(Number(v).toFixed(2)));
    const fmtDate = (v: any) => {
      if (!v) return '';
      const d = new Date(v);
      if (isNaN(d.getTime())) return String(v);
      return `${String(d.getDate()).padStart(2,'0')}.${String(d.getMonth()+1).padStart(2,'0')}.${d.getFullYear()}`;
    };

    const headers = [
      'Payment ID', 'Label', 'Counteragent', 'Counteragent ID',
      'Project', 'Project Name', 'Project Address', 'Job',
      'Job Count', 'Job Weight', 'Floors', 'Financial Code',
      'FC Description', 'Is Income (FC)', 'Income Tax', 'Currency',
      'Accrual', 'Order', 'Payment', 'Paid %', 'Due', 'Balance',
      'Accrual/Floor', 'Confirmed', 'Auto (Project Derived)', 'Users', 'Latest Date',
    ];

    const colBg: Record<number, string> = {
      16: 'FFEBEE', // Accrual - light red
      17: 'FFF9E6', // Order - light yellow
      18: 'E8F5E9', // Payment - light green
    };

    const rows = sortedData.map((row) => [
      row.paymentId ?? '',
      row.label ?? '',
      row.counteragent ?? '',
      row.counteragentId ?? '',
      row.project ?? '',
      row.projectName ?? '',
      row.projectAddress ?? '',
      row.job ?? '',
      row.jobCount ?? 0,
      row.jobWeight ?? '',
      row.floors ?? 0,
      row.financialCode ?? '',
      row.financialCodeDescription ?? '',
      row.financialCodeIsIncome ? 'Yes' : 'No',
      row.incomeTax ? 'Yes' : 'No',
      row.currency ?? '',
      fmtNum(row.accrual),
      fmtNum(row.order),
      fmtNum(row.payment),
      row.accrual ? fmtNum((row.payment / row.accrual) * 100) : 0,
      fmtNum(row.due),
      fmtNum(row.balance),
      fmtNum(row.accrualPerFloor),
      row.confirmed ? 'Yes' : 'No',
      row.isProjectDerived ? 'Yes' : 'No',
      row.users ?? '',
      fmtDate(row.latestDate),
    ]);

    const worksheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);

    // Style header row
    for (let c = 0; c < headers.length; c++) {
      const addr = XLSX.utils.encode_cell({ r: 0, c });
      if (!worksheet[addr]) continue;
      const bg = colBg[c] || 'E0E0E0';
      worksheet[addr].s = {
        font: { bold: true, sz: 10 },
        fill: { fgColor: { rgb: bg } },
        alignment: { horizontal: 'center' },
      };
    }

    // Style data rows with conditional formatting
    for (let r = 0; r < sortedData.length; r++) {
      const row = sortedData[r];
      const isEligible = row.isActive !== false;
      const isConfirmedPaid = Boolean(isEligible && row.confirmed && row.due === 0);
      const isConfirmedDue = Boolean(isEligible && row.confirmed && row.due > 0);
      const isFlagged = isEligible && counteragentsWithNegativeBalance.has(row.counteragent);
      const isJobConflict = isEligible && jobDuplicateKeys.has(buildJobMatchKey(row));

      let rowFill: any = undefined;
      if (isConfirmedPaid) rowFill = { fgColor: { rgb: 'F3F4F6' } }; // gray
      else if (isConfirmedDue) rowFill = { fgColor: { rgb: 'E8F5E9' } }; // green

      for (let c = 0; c < headers.length; c++) {
        const addr = XLSX.utils.encode_cell({ r: r + 1, c });
        if (!worksheet[addr]) continue;
        const cellStyle: any = {};

        // Row fill
        if (rowFill) cellStyle.fill = rowFill;
        // Column-specific fill (override row fill for accrual/order/payment columns)
        if (colBg[c]) cellStyle.fill = { fgColor: { rgb: colBg[c] } };

        // Red bold for flagged counteragent or job conflict
        if ((c === 2 && isFlagged) || (c === 7 && isJobConflict)) {
          cellStyle.font = { bold: true, color: { rgb: 'DC2626' } };
        }

        if (Object.keys(cellStyle).length > 0) {
          worksheet[addr].s = { ...(worksheet[addr].s || {}), ...cellStyle };
        }
      }
    }

    // Column widths
    worksheet['!cols'] = [
      { wch: 22 }, { wch: 20 }, { wch: 30 }, { wch: 15 },
      { wch: 12 }, { wch: 30 }, { wch: 30 }, { wch: 20 },
      { wch: 10 }, { wch: 12 }, { wch: 8 }, { wch: 20 },
      { wch: 30 }, { wch: 14 }, { wch: 12 }, { wch: 10 },
      { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 10 },
      { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 12 },
      { wch: 18 }, { wch: 30 }, { wch: 12 },
    ];

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Payments Report');
    XLSX.writeFile(workbook, `payments_report_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const visibleColumns = columns.filter(col => col.visible);

  const resetAllFilters = () => {
    clearFilters();
    setSearchTerm('');
  };
  const filteredPaymentIds = sortedData.map((row) => row.paymentId);
  const allFilteredSelected =
    filteredPaymentIds.length > 0 && filteredPaymentIds.every((id) => selectedPaymentIds.has(id));

  const selectedRecords = useMemo(
    () => sortedData.filter((row) => selectedPaymentIds.has(row.paymentId)),
    [sortedData, selectedPaymentIds]
  );

  const handleConfirmSelected = async () => {
    if (selectedPaymentIds.size === 0) return;

    setIsConfirming(true);
    setConfirmError(null);
    const recordsBeingConfirmed = sortedData.filter((row) => selectedPaymentIds.has(row.paymentId));
    const reportForBankFile = sentReportView?.id ?? null;

    try {
      const maxDate = getMaxDateFilter();
      const response = await fetch('/api/payments-ledger/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentIds: Array.from(selectedPaymentIds),
          maxDate,
        }),
      });

      if (!response.ok) {
        const errorPayload = await response.json().catch(() => ({}));
        throw new Error(errorPayload.error || 'Failed to confirm ledger entries.');
      }
      const confirmPayload = await response.json().catch(() => ({}));

      setIsConfirmOpen(false);
      setSelectedPaymentIds(new Set());
      broadcastChannel?.postMessage({ type: 'ledger-updated' });
      await fetchData({ silent: true });

      if (reportForBankFile) {
        const newlyConfirmed = new Set<string>(Array.isArray(confirmPayload?.confirmedPaymentIds) ? confirmPayload.confirmedPaymentIds : []);
        void sendBankFilesAfterConfirm(
          reportForBankFile,
          recordsBeingConfirmed.filter((row) => newlyConfirmed.has(row.paymentId))
        );
      }
    } catch (error: any) {
      console.error('Error confirming ledger entries:', error);
      setConfirmError(error.message || 'Failed to confirm ledger entries.');
    } finally {
      setIsConfirming(false);
    }
  };

  const handleDeconfirmSelected = async () => {
    if (selectedPaymentIds.size === 0) return;

    setIsDeconfirming(true);
    setDeconfirmError(null);

    try {
      const maxDate = getMaxDateFilter();
      const response = await fetch('/api/payments-ledger/deconfirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentIds: Array.from(selectedPaymentIds),
          maxDate,
        }),
      });

      if (!response.ok) {
        const errorPayload = await response.json().catch(() => ({}));
        throw new Error(errorPayload.error || 'Failed to deconfirm ledger entries.');
      }

      setIsDeconfirmOpen(false);
      setSelectedPaymentIds(new Set());
      broadcastChannel?.postMessage({ type: 'ledger-updated' });
      await fetchData({ silent: true });
    } catch (error: any) {
      console.error('Error deconfirming ledger entries:', error);
      setDeconfirmError(error.message || 'Failed to deconfirm ledger entries.');
    } finally {
      setIsDeconfirming(false);
    }
  };

  // Calculate totals per currency
  const totalsByCurrency = useMemo(() => {
    type TotalsEntry = {
      accrual: number;
      order: number;
      payment: number;
      due: number;
      balance: number;
      floors: number;
      incomeAccrual: number;
      incomeOrder: number;
      incomePayment: number;
      incomeDue: number;
      expenseAccrual: number;
      expenseOrder: number;
      expensePayment: number;
      expenseDue: number;
    };
    const totalsMap = new Map<string, TotalsEntry>();

    sortedData.forEach((row) => {
      const currency = row.currency || 'N/A';
      const current = totalsMap.get(currency) || {
        accrual: 0, order: 0, payment: 0, due: 0, balance: 0, floors: 0,
        incomeAccrual: 0, incomeOrder: 0, incomePayment: 0, incomeDue: 0,
        expenseAccrual: 0, expenseOrder: 0, expensePayment: 0, expenseDue: 0,
      };
      const isIncome = row.financialCodeIsIncome === true;
      totalsMap.set(currency, {
        accrual: current.accrual + (isIncome ? row.accrual : -row.accrual),
        order: current.order + (isIncome ? row.order : -row.order),
        payment: current.payment + (isIncome ? row.payment : -row.payment),
        due: current.due + (isIncome ? row.due : -row.due),
        balance: current.balance + (isIncome ? row.balance : -row.balance),
        floors: current.floors + row.floors,
        incomeAccrual: current.incomeAccrual + (isIncome ? row.accrual : 0),
        incomeOrder: current.incomeOrder + (isIncome ? row.order : 0),
        incomePayment: current.incomePayment + (isIncome ? row.payment : 0),
        incomeDue: current.incomeDue + (isIncome ? row.due : 0),
        expenseAccrual: current.expenseAccrual + (!isIncome ? row.accrual : 0),
        expenseOrder: current.expenseOrder + (!isIncome ? row.order : 0),
        expensePayment: current.expensePayment + (!isIncome ? row.payment : 0),
        expenseDue: current.expenseDue + (!isIncome ? row.due : 0),
      });
    });

    return Array.from(totalsMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([currency, sums]) => ({
        currency,
        ...sums,
        paidPercent: sums.accrual !== 0 ? (sums.payment / sums.accrual) * 100 : 0,
      }));
  }, [sortedData]);

  const confirmMaxDate = getMaxDateFilter();

  return (
    // min-w-0: the page must never grow wider than the space next to the menu; only the table box
    // scrolls sideways (a wider page slid under the fixed menu and hid the header buttons).
    <div className="h-screen min-w-0 flex flex-col bg-gray-50">
      {/* Header */}
      <div className="sticky top-0 z-20 flex-shrink-0 bg-white border-b border-gray-200 px-4 py-3 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="flex shrink-0 items-center gap-3 pt-1.5">
            <h1 className="text-lg font-semibold">{lt('Payments Report')}</h1>
            <Badge variant="secondary">
              {sortedData.length}{' '}{lt('records')}
            </Badge>
            {totalPages > 1 && (
              <span className="text-sm text-gray-500">
                {lt('Page')}{' '}{currentPage}{' '}{lt('of')}{' '}{totalPages}
              </span>
            )}
          </div>
          <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2">
            {/* Import / Export: the four file actions in one menu (was four buttons). */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" disabled={isXmlUploading || isLedgerUploading}>
                  <FileSpreadsheet className="mr-2 h-4 w-4" />
                  {isXmlUploading ? lt('Processing XML...') : isLedgerUploading ? lt('Reading ledger...') : lt('Import / Export')}
                  <ChevronDown className="ml-2 h-4 w-4 opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuLabel>{lt('Export')}</DropdownMenuLabel>
                <DropdownMenuItem onClick={handleExportXlsx}>
                  <Download className="mr-2 h-4 w-4" />{' '}{lt('Export table to XLSX')}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleDownloadLedgerTemplate}>
                  <Download className="mr-2 h-4 w-4" />{' '}{lt('Download ledger template')}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>{lt('Import')}</DropdownMenuLabel>
                <DropdownMenuItem onClick={() => ledgerUploadInputRef.current?.click()} disabled={isLedgerUploading}>
                  <Upload className="mr-2 h-4 w-4" />{' '}{lt('Upload ledger XLSX')}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => xmlUploadInputRef.current?.click()} disabled={isXmlUploading}>
                  <Upload className="mr-2 h-4 w-4" />{' '}{lt('Upload bank XML')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <input
              ref={ledgerUploadInputRef}
              type="file"
              accept=".xlsx"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                handleLedgerUploadSelect(file);
              }}
            />
            <input
              ref={xmlUploadInputRef}
              type="file"
              accept=".xml"
              multiple
              onChange={handleXmlFileUpload}
              className="hidden"
            />
            {/* Actions on the selected payments in one menu; Confirm stays a separate button. */}
            {selectedPaymentIds.size > 0 && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" disabled={isBankExporting}>
                    <ListChecks className="mr-2 h-4 w-4" />
                    {isBankExporting ? lt('Preparing...') : lt('Selected ({v0})', { v0: selectedPaymentIds.size })}
                    <ChevronDown className="ml-2 h-4 w-4 opacity-60" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64">
                  <DropdownMenuItem onClick={() => setSendReportOpen(true)}>
                    <Mail className="mr-2 h-4 w-4" />{' '}{lt('Send report…')}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel>{lt('Bank file')}</DropdownMenuLabel>
                  <DropdownMenuItem onClick={handleDownloadBankXlsx} disabled={isBankExporting}>
                    <Landmark className="mr-2 h-4 w-4" />{' '}{lt('Export BOG format')}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={handleDownloadTbcBankXlsx} disabled={isBankExporting}>
                    <Landmark className="mr-2 h-4 w-4" />{' '}{lt('Export TBC format')}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => {
                      const records = sortedData.filter((row) => selectedPaymentIds.has(row.paymentId));
                      const payload = records.map((r) => ({ paymentId: r.paymentId, amount: Math.abs(r.due) }));
                      navigator.clipboard.writeText(JSON.stringify(payload));
                    }}
                  >
                    <Copy className="mr-2 h-4 w-4" />{' '}{lt('Copy for batch')}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    disabled={selectedPaymentIds.size < 2}
                    onClick={() => {
                      setBundleError(null);
                      setBundleLabel('');
                      setIsBundleDialogOpen(true);
                    }}
                  >
                    <Link2 className="mr-2 h-4 w-4" />{' '}{lt('Create bundle')}{selectedPaymentIds.size < 2 ? lt(' (select 2+)') : ''}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setIsDeconfirmOpen(true)}>
                    <Undo2 className="mr-2 h-4 w-4" />{' '}{lt('Deconfirm…')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <SendPaymentReportDialog
              open={sendReportOpen}
              onOpenChange={setSendReportOpen}
              paymentIds={Array.from(selectedPaymentIds)}
              maxDate={getMaxDateFilter()}
              onSent={(sentIds) => {
                // AI chat request №10: untick the payments that went into the report; others stay ticked.
                const sent = new Set(sentIds);
                setSelectedPaymentIds((prev) => new Set(Array.from(prev).filter((id) => !sent.has(id))));
              }}
            />
            <MissingPhonesDialog items={missingPhones?.items ?? null} onDone={finishMissingPhones} />
            {selectedPaymentIds.size > 0 && (
              <Dialog open={isConfirmOpen} onOpenChange={(open) => {
                setIsConfirmOpen(open);
                if (!open) {
                  setConfirmError(null);
                }
              }}>
                <DialogTrigger asChild>
                  <Button variant="default">
                    {lt('Confirm (')}{selectedPaymentIds.size})
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-w-3xl min-w-0 overflow-hidden">
                  <DialogHeader>
                    <DialogTitle>{lt('Confirm selected payments')}</DialogTitle>
                    <DialogDescription>
                      {lt('You are about to confirm ledger entries for')}{' '}{selectedPaymentIds.size}{' '}{lt('payment')}{selectedPaymentIds.size === 1 ? '' : plS()}.
                    </DialogDescription>
                  </DialogHeader>
                  <div className="space-y-3">
                    <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                      {confirmMaxDate
                        ? `Only ledger entries with effective date <= ${confirmMaxDate} will be confirmed.`
                        : lt('No date filter is applied. All ledger entries for the selected payments will be confirmed.')}
                    </div>
                    <div className="max-h-64 min-w-0 overflow-auto rounded-md border">
                      <table className="w-full table-fixed text-sm">
                        <colgroup>
                          <col className="w-[22%]" />
                          <col className="w-[28%]" />
                          <col className="w-[24%]" />
                          <col className="w-[13%]" />
                          <col className="w-[13%]" />
                        </colgroup>
                        <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                          <tr>
                            <th className="px-3 py-2 text-left">{lt('Payment ID')}</th>
                            <th className="px-3 py-2 text-left">{lt('Counteragent')}</th>
                            <th className="px-3 py-2 text-left">{lt('Project')}</th>
                            <th className="px-3 py-2 text-right">{lt('Due')}</th>
                            <th className="px-3 py-2 text-right">{lt('Latest Date')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedRecords.map((row) => (
                            <tr key={row.paymentId} className="border-t align-top">
                              <td className="break-all px-3 py-2">{row.paymentId}</td>
                              <td className="break-words px-3 py-2">{row.counteragent || '-'}</td>
                              <td className="break-words px-3 py-2">{row.projectName || row.project || '-'}</td>
                              <td className="whitespace-nowrap px-3 py-2 text-right">
                                {formatValue(row.due, 'currency', 'due')}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2 text-right">
                                {formatValue(row.latestDate, 'date', 'latestDate')}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {confirmError && (
                      <div className="text-sm text-red-600">{confirmError}</div>
                    )}
                    <div className="flex gap-3 pt-2">
                      <Button onClick={handleConfirmSelected} disabled={isConfirming} className="flex-1">
                        {isConfirming ? lt('Confirming...') : lt('Confirm')}
                      </Button>
                      <Button variant="outline" onClick={() => setIsConfirmOpen(false)} className="flex-1">
                        {lt('Cancel')}
                      </Button>
                    </div>
                  </div>
                </DialogContent>
              </Dialog>
            )}
            {selectedPaymentIds.size > 0 && (
              <Dialog open={isDeconfirmOpen} onOpenChange={(open) => {
                setIsDeconfirmOpen(open);
                if (!open) {
                  setDeconfirmError(null);
                }
              }}>
                <DialogContent className="max-w-3xl min-w-0 overflow-hidden">
                  <DialogHeader>
                    <DialogTitle>{lt('Deconfirm selected payments')}</DialogTitle>
                    <DialogDescription>
                      {lt('You are about to deconfirm ledger entries for')}{' '}{selectedPaymentIds.size}{' '}{lt('payment')}{selectedPaymentIds.size === 1 ? '' : plS()}.
                    </DialogDescription>
                  </DialogHeader>
                  <div className="space-y-3">
                    <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                      {confirmMaxDate
                        ? `Only ledger entries with effective date <= ${confirmMaxDate} will be deconfirmed.`
                        : lt('No date filter is applied. All ledger entries for the selected payments will be deconfirmed.')}
                    </div>
                    <div className="max-h-64 min-w-0 overflow-auto rounded-md border">
                      <table className="w-full table-fixed text-sm">
                        <colgroup>
                          <col className="w-[22%]" />
                          <col className="w-[28%]" />
                          <col className="w-[24%]" />
                          <col className="w-[13%]" />
                          <col className="w-[13%]" />
                        </colgroup>
                        <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                          <tr>
                            <th className="px-3 py-2 text-left">{lt('Payment ID')}</th>
                            <th className="px-3 py-2 text-left">{lt('Counteragent')}</th>
                            <th className="px-3 py-2 text-left">{lt('Project')}</th>
                            <th className="px-3 py-2 text-right">{lt('Due')}</th>
                            <th className="px-3 py-2 text-right">{lt('Latest Date')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedRecords.map((row) => (
                            <tr key={row.paymentId} className="border-t align-top">
                              <td className="break-all px-3 py-2">{row.paymentId}</td>
                              <td className="break-words px-3 py-2">{row.counteragent || '-'}</td>
                              <td className="break-words px-3 py-2">{row.projectName || row.project || '-'}</td>
                              <td className="whitespace-nowrap px-3 py-2 text-right">
                                {formatValue(row.due, 'currency', 'due')}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2 text-right">
                                {formatValue(row.latestDate, 'date', 'latestDate')}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {deconfirmError && (
                      <div className="text-sm text-red-600">{deconfirmError}</div>
                    )}
                    <div className="flex gap-3 pt-2">
                      <Button onClick={handleDeconfirmSelected} disabled={isDeconfirming} className="flex-1" variant="destructive">
                        {isDeconfirming ? lt('Deconfirming...') : lt('Deconfirm')}
                      </Button>
                      <Button variant="outline" onClick={() => setIsDeconfirmOpen(false)} className="flex-1">
                        {lt('Cancel')}
                      </Button>
                    </div>
                  </div>
                </DialogContent>
              </Dialog>
            )}
            {/* + Add: new project, counteragent or job */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline">
                  <Plus className="mr-2 h-4 w-4" />
                  <T k="toolbar.add" />
                  <ChevronDown className="ml-2 h-4 w-4 opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem onClick={() => setAddProjectOpen(true)}>{lt('Project…')}</DropdownMenuItem>
                <DropdownMenuItem onClick={() => setCounteragentDialog({ open: true, uuid: null })}>{lt('Counteragent…')}</DropdownMenuItem>
                <DropdownMenuItem onClick={() => setAddJobOpen(true)}>{lt('Job…')}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <AddProjectDialog open={addProjectOpen} onOpenChange={setAddProjectOpen} onSuccess={() => fetchData()} />
            <AddJobDialog open={addJobOpen} onOpenChange={setAddJobOpen} onSuccess={() => fetchData({ silent: true })} />
            <CounteragentEditDialog
              open={counteragentDialog.open}
              counteragentUuid={counteragentDialog.uuid}
              onOpenChange={(open) => setCounteragentDialog((current) => ({ ...current, open }))}
              onSaved={() => fetchData({ silent: true })}
            />
            {/* Add Entry Button */}
            <Dialog open={isDialogOpen} onOpenChange={handleDialogOpenChange}>
              <DialogTrigger asChild>
                <Button variant="default">
                  <Plus className="mr-2 h-4 w-4" />
                  {lt('Add Ledger')}
                </Button>
              </DialogTrigger>
              <DialogContent className="w-[80%] max-w-6xl">
                <DialogHeader>
                  <DialogTitle>
                    {addLedgerStep === 'payment' ? lt('Add Payment') : lt('Add Ledger Entry')}
                  </DialogTitle>
                  <DialogDescription>
                    {addLedgerStep === 'payment'
                      ? lt('Create a payment first, or skip to add a ledger entry to an existing payment.')
                      : lt('Add a new entry to the payments ledger.')}
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-4">
                  {addLedgerStep === 'payment' ? (
                    <>
                      <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">
                        {lt('Create a payment first, or skip to add a ledger entry to an existing payment.')}
                      </div>

                      <div className="space-y-2">
                        <Label>{lt('Counteragent')}{' '}<span className="text-red-500">*</span></Label>
                        <Combobox
                          value={selectedCounteragentUuid}
                          onValueChange={setSelectedCounteragentUuid}
                          options={counteragents
                            .map(ca => {
                              const value = ca.counteragent_uuid || ca.counteragentUuid || '';
                              const labelBase = ca.counteragent || '';
                              if (!value || !labelBase) return null;
                              return {
                                value,
                                label: labelBase
                              };
                            })
                            .filter((opt): opt is { value: string; label: string } => Boolean(opt))}
                          placeholder={lt('Select counteragent...')}
                          searchPlaceholder={lt('Search counteragents...')}
                        />
                      </div>

                      <div className="space-y-2">
                        <Label className={!selectedCounteragentUuid ? 'text-muted-foreground' : ''}>
                          {lt('Financial Code')}{' '}<span className="text-red-500">*</span>
                        </Label>
                        <Combobox
                          value={selectedFinancialCodeUuid}
                          onValueChange={setSelectedFinancialCodeUuid}
                          options={financialCodes.map(fc => ({
                            value: fc.uuid,
                            label: fc.validation
                          }))}
                          placeholder={lt('Select financial code...')}
                          searchPlaceholder={lt('Search financial codes...')}
                          disabled={!selectedCounteragentUuid}
                        />
                      </div>

                      <div className="space-y-2">
                        <Label className={!selectedFinancialCodeUuid ? 'text-muted-foreground' : ''}>
                          {lt('Currency')}{' '}<span className="text-red-500">*</span>
                        </Label>
                        <Combobox
                          value={selectedCurrencyUuid}
                          onValueChange={setSelectedCurrencyUuid}
                          options={currencies.map(c => ({
                            value: c.uuid,
                            label: c.code
                          }))}
                          placeholder={lt('Select currency...')}
                          searchPlaceholder={lt('Search currencies...')}
                          disabled={!selectedFinancialCodeUuid}
                        />
                      </div>

                      <div className="flex items-center gap-2">
                        <Checkbox
                          checked={selectedIncomeTax}
                          onCheckedChange={(checked) => setSelectedIncomeTax(checked as boolean)}
                        />
                        <Label>{lt('Income Tax')}</Label>
                      </div>

                      <div className="space-y-2">
                        <Label className={!selectedCurrencyUuid ? 'text-muted-foreground' : ''}>{lt('Project (Optional)')}</Label>
                        <Combobox
                          value={selectedProjectUuid}
                          onValueChange={setSelectedProjectUuid}
                          options={projects
                            .map(p => {
                              const value = p.projectUuid || p.project_uuid || '';
                              const label = p.projectIndex || p.project_index || p.projectName || p.project_name || '';
                              if (!value || !label) return null;
                              return { value, label };
                            })
                            .filter((opt): opt is { value: string; label: string } => Boolean(opt))}
                          placeholder={lt('Select project...')}
                          searchPlaceholder={lt('Search projects...')}
                          disabled={!selectedCurrencyUuid}
                        />
                      </div>

                      <div className="space-y-2">
                        <Label className={!selectedProjectUuid ? 'text-muted-foreground' : ''}>{lt('Job (Optional)')}</Label>
                        <Combobox
                          value={selectedJobUuid}
                          onValueChange={setSelectedJobUuid}
                          options={jobs.map(job => ({
                            value: job.jobUuid,
                            label: job.jobDisplay || job.jobName
                          }))}
                          placeholder={lt('Select job...')}
                          searchPlaceholder={lt('Search jobs...')}
                          disabled={!selectedProjectUuid}
                        />
                      </div>

                      <div className="space-y-2">
                        <Label>{lt('Label (Optional)')}</Label>
                        <Input
                          value={selectedLabel}
                          onChange={(e) => setSelectedLabel(e.target.value)}
                          placeholder={lt('Payment label')}
                        />
                      </div>

                      <div className="flex gap-3 pt-2">
                        <Button
                          onClick={handleCreatePayment}
                          className="flex-1"
                          disabled={isCreatingPayment || !selectedCounteragentUuid || !selectedFinancialCodeUuid || !selectedCurrencyUuid}
                        >
                          {isCreatingPayment ? lt('Creating...') : lt('Create Payment & Continue')}
                        </Button>
                        <Button
                          variant="outline"
                          className="flex-1"
                          onClick={handleSkipToLedger}
                        >
                          {lt('Skip - Use Existing Payment')}
                        </Button>
                      </div>
                    </>
                  ) : (
                    <>
                      {preSelectedPaymentId && selectedPaymentDetails ? (
                        // Show payment details as read-only form fields
                        <div className="space-y-4">
                          <div className="bg-gray-50 rounded-lg p-4 space-y-3 border border-gray-200">
                            <h3 className="text-sm font-semibold text-gray-700 mb-3">{lt('Payment Details')}</h3>
                            
                            <div className="grid grid-cols-3 gap-3">
                              <div className="space-y-1">
                                <Label className="text-xs text-gray-600">{lt('Payment ID')}</Label>
                                <div className="flex h-9 w-full rounded-md border-2 border-gray-300 bg-gray-100 px-3 py-1 text-sm items-center">
                                  <span className="font-bold" style={{ color: '#000' }}>{selectedPaymentDetails.paymentId}</span>
                                </div>
                              </div>
                              
                              <div className="space-y-1">
                                <Label className="text-xs text-gray-600">{lt('Currency')}</Label>
                                <div className="flex h-9 w-full rounded-md border-2 border-gray-300 bg-gray-100 px-3 py-1 text-sm items-center">
                                  <span className="font-bold" style={{ color: '#000' }}>{selectedPaymentDetails.currency}</span>
                                </div>
                              </div>
                              
                              <div className="space-y-1">
                                <Label className="text-xs text-gray-600">{lt('Income Tax')}</Label>
                                <div className="flex items-center h-9 px-3 border-2 border-gray-300 rounded-md bg-gray-100">
                                  <Checkbox checked={selectedPaymentDetails.incomeTax} disabled />
                                  <span className="ml-2 text-sm font-bold" style={{ color: '#000' }}>{selectedPaymentDetails.incomeTax ? lt('Yes') : lt('No')}</span>
                                </div>
                              </div>
                            </div>
                            
                            <div className="space-y-1">
                              <Label className="text-xs text-gray-600">{lt('Counteragent')}</Label>
                              <div className="flex h-9 w-full rounded-md border-2 border-gray-300 bg-gray-100 px-3 py-1 text-sm items-center">
                                <span className="font-bold" style={{ color: '#000' }}>{selectedPaymentDetails.counteragent}</span>
                              </div>
                            </div>
                            
                            <div className="space-y-1">
                              <Label className="text-xs text-gray-600">{lt('Project')}</Label>
                              <div className="flex h-9 w-full rounded-md border-2 border-gray-300 bg-gray-100 px-3 py-1 text-sm items-center">
                                <span className="font-bold" style={{ color: '#000' }}>{selectedPaymentDetails.project}</span>
                              </div>
                            </div>
                            
                            <div className="space-y-1">
                              <Label className="text-xs text-gray-600">{lt('Job')}</Label>
                              <div className="flex h-9 w-full rounded-md border-2 border-gray-300 bg-gray-100 px-3 py-1 text-sm items-center">
                                <span className="font-bold" style={{ color: '#000' }}>{selectedPaymentDetails.job}</span>
                              </div>
                            </div>
                            
                            <div className="space-y-1">
                              <Label className="text-xs text-gray-600">{lt('Financial Code')}</Label>
                              <div className="flex h-9 w-full rounded-md border-2 border-gray-300 bg-gray-100 px-3 py-1 text-sm items-center">
                                <span className="font-bold" style={{ color: '#000' }}>{selectedPaymentDetails.financialCode}</span>
                              </div>
                            </div>
                          </div>
                        </div>
                      ) : (
                        // Show payment selection dropdown
                        <div className="space-y-2">
                          <Label>{lt('Payment')}</Label>
                          {skipCounteragentFilter && (
                            <div className="flex items-center gap-2 rounded-md bg-blue-50 border border-blue-200 px-3 py-1.5 text-sm text-blue-800">
                              <span className="flex-1">{lt('Showing payments for:')}{' '}<strong>{skipCounteragentFilter.name}</strong></span>
                              <button
                                type="button"
                                className="text-blue-500 hover:text-blue-700 font-bold leading-none"
                                onClick={() => setSkipCounteragentFilter(null)}
                              >
                                ×
                              </button>
                            </div>
                          )}
                          <Combobox
                            value={selectedPaymentId}
                            onValueChange={(value) => {
                              setSelectedPaymentId(value);
                              const payment = payments.find(p => p.paymentId === value);
                              if (payment) {
                                setSelectedPaymentDetails({
                                  paymentId: payment.paymentId,
                                  counteragent: payment.counteragentName || 'N/A',
                                  project: payment.projectIndex || 'N/A',
                                  job: payment.jobName || 'N/A',
                                  financialCode: payment.financialCode || 'N/A',
                                  incomeTax: payment.incomeTax || false,
                                  currency: payment.currencyCode || 'N/A'
                                });
                              }
                            }}
                            filter={(value, search) => {
                              // Custom regex-based filter
                              if (!search) return 1;
                              try {
                                const regex = new RegExp(search, 'i');
                                return regex.test(value) ? 1 : 0;
                              } catch {
                                // If invalid regex, fall back to case-insensitive includes
                                return value.toLowerCase().includes(search.toLowerCase()) ? 1 : 0;
                              }
                            }}
                            options={payments.filter(p => !skipCounteragentFilter || p.counteragentUuid === skipCounteragentFilter.uuid).map(p => {
                              // Build label: PaymentID | Counteragent | ProjectName | [JobName |] FinancialCode | Currency
                              const parts = [p.paymentId];
                              if (p.counteragentName) parts.push(p.counteragentName);
                              if (p.projectName) parts.push(p.projectName);
                              if (p.jobName) parts.push(p.jobName);
                              if (p.financialCode) parts.push(p.financialCode);
                              if (p.currencyCode) parts.push(p.currencyCode);
                              
                              const fullLabel = parts.join(' | ');
                              
                              const searchKeywords = [
                                p.paymentId,
                                p.counteragentName || '',
                                p.projectName || '',
                                p.jobName || '',
                                p.financialCode || '',
                                p.currencyCode || ''
                              ].filter(Boolean).join(' ');
                              
                              return {
                                value: p.paymentId,
                                label: fullLabel,
                                displayLabel: fullLabel,
                                keywords: searchKeywords
                              };
                            })}
                            placeholder={lt('Select payment...')}
                            searchPlaceholder={lt('Search by payment ID, project, job...')}
                          />
                        </div>
                      )}

                  <div className="space-y-2">
                    <Label>{lt('Effective Date')}</Label>
                    <div className="relative flex gap-2">
                      <Input
                        type="text"
                        value={effectiveDate}
                        onChange={(e) => {
                          // Allow only numbers and dots
                          let value = e.target.value.replace(/[^\d.]/g, '');
                          
                          // Auto-add dots after day and month
                          if (value.length === 2 && !value.includes('.')) {
                            value = value + '.';
                          } else if (value.length === 5 && value.split('.').length === 2) {
                            value = value + '.';
                          }
                          
                          // Limit to dd.mm.yyyy format (10 chars)
                          if (value.length <= 10) {
                            setEffectiveDate(value);
                          }
                        }}
                        placeholder="dd.mm.yyyy"
                        maxLength={10}
                        className="border-2 border-gray-400 flex-1"
                      />
                      <input
                        type="date"
                        onChange={(e) => {
                          if (e.target.value) {
                            // Convert yyyy-mm-dd to dd.mm.yyyy
                            const [year, month, day] = e.target.value.split('-');
                            setEffectiveDate(`${day}.${month}.${year}`);
                          }
                        }}
                        className="border-2 border-gray-400 rounded-md px-3 cursor-pointer w-12 flex-shrink-0"
                        title={lt('Pick date from calendar')}
                      />
                    </div>
                    <p className="text-xs text-gray-500">{lt('Optional. Defaults to today if not set. Format: dd.mm.yyyy (e.g., 07.01.2026)')}</p>
                  </div>

                  <div className="space-y-2">
                    <Label>{lt('Amount')}{' '}<span className="text-red-500">*</span></Label>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <Label className="text-xs text-gray-600 mb-1 block">{lt('Accrual')}</Label>
                        <Input
                          type="number"
                          step="0.01"
                          value={accrual}
                          onChange={(e) => setAccrual(e.target.value)}
                          placeholder="0.00"
                          className="border-[3px] border-gray-400 focus-visible:border-blue-500"
                        />
                      </div>
                      <div>
                        <Label className="text-xs text-gray-600 mb-1 block">{lt('Order')}</Label>
                        <Input
                          type="number"
                          step="0.01"
                          value={order}
                          onChange={(e) => setOrder(e.target.value)}
                          placeholder="0.00"
                          className="border-[3px] border-gray-400 focus-visible:border-blue-500"
                        />
                      </div>
                    </div>
                    <p className="text-xs text-gray-500">{lt('Enter at least one amount (Accrual or Order).')}</p>
                  </div>

                  <Button 
                    onClick={handleAddEntry} 
                    className="w-full"
                    disabled={isSubmitting}
                  >
                    {isSubmitting ? lt('Creating...') : lt('Create Entry')}
                  </Button>

                  <div className="space-y-2">
                    <Label>{lt('Comment')}</Label>
                    <textarea
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      placeholder={lt('Optional notes or description')}
                      className="flex min-h-[240px] w-full rounded-md border-[3px] border-gray-400 bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:border-blue-500 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                      rows={10}
                    />
                  </div>
                </>
                  )}
                </div>
              </DialogContent>
            </Dialog>

            <div className="relative">
              <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder={lt('Search...')}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-8 w-64"
              />
            </div>
            
            <ClearFiltersButton
              activeCount={activeFilterCount + (searchTerm.length > 0 ? 1 : 0)}
              onClear={() => {
                resetAllFilters();
                setSentReportView(null);
              }}
            />

            {sentReportView && (
              <span
                className="inline-flex items-center gap-2 rounded-md border border-blue-200 bg-blue-50 px-2 py-1 text-sm text-blue-900"
                title={lt('Opened from a sent report\'s email: only its payments are shown and selected')}
              >
                {lt('Report №')}{sentReportView.id}: {sentReportView.count}{' '}{lt('payments')}
                {sentReportView.maxDate ? lt(' (as of {v0})', { v0: sentReportView.maxDate.split('-').reverse().join('.') }) : ''}
                <button
                  type="button"
                  aria-label={lt('Show all payments')}
                  className="rounded p-0.5 hover:bg-blue-100"
                  onClick={() => {
                    resetAllFilters();
                    setSelectedPaymentIds(new Set());
                    setSentReportView(null);
                  }}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </span>
            )}

            {/* Pagination Controls */}
            {sortedData.length > 0 && (
              <>
                <div className="flex items-center gap-2 border-l pl-2">
                  <span className="text-sm text-gray-600">{lt('Rows per page:')}</span>
                  <select
                    value={pageSize}
                    onChange={(e) => {
                      setPageSize(Number(e.target.value));
                    }}
                    className="border rounded px-2 py-1 text-sm"
                  >
                    <option value={50}>50</option>
                    <option value={100}>100</option>
                    <option value={250}>250</option>
                    <option value={500}>500</option>
                  </select>
                </div>

                <div className="flex items-center gap-2 border-l pl-2">
                  <span className="text-sm text-gray-600">
                    {((currentPage - 1) * pageSize) + 1}-{Math.min(currentPage * pageSize, sortedData.length)}{' '}{lt('of')}{' '}{sortedData.length}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
                    disabled={currentPage === 1}
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setCurrentPage(Math.min(totalPages, currentPage + 1))}
                    disabled={currentPage === totalPages}
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </>
            )}

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant={selectedCondition !== 'ALL' ? 'default' : 'outline'}
                  size="sm"
                  className="gap-2"
                >
                  <LayoutGrid className="w-4 h-4" />
                  {selectedCondition === 'ALL' ? lt('View') : selectedCondition}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="max-h-[400px] overflow-y-auto">
                {allConditions.map(condition => (
                  <DropdownMenuItem
                    key={condition}
                    onClick={() => setSelectedCondition(condition)}
                    className={selectedCondition === condition ? 'font-medium bg-accent' : ''}
                  >
                    {condition}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm" className="gap-2">
                  <Filter className="w-4 h-4" />
                  {lt('Date Filter')}
                  {dateFilterMode !== 'none' && (
                    <Badge variant="secondary" className="ml-1 h-4 px-1 text-xs">
                      {dateFilterMode === 'today' ? lt('Today') : lt('Custom')}
                    </Badge>
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-64">
                <div className="space-y-3">
                  <h4 className="font-medium text-sm">{lt('Filter by Latest Date')}</h4>
                  
                  <div className="space-y-2">
                    <div className="flex items-center space-x-2">
                      <input
                        type="radio"
                        id="date-none"
                        name="dateFilter"
                        checked={dateFilterMode === 'none'}
                        onChange={() => setDateFilterMode('none')}
                        className="cursor-pointer"
                      />
                      <label htmlFor="date-none" className="text-sm cursor-pointer flex-1">
                        {lt('None (All records)')}
                      </label>
                    </div>

                    <div className="flex items-center space-x-2">
                      <input
                        type="radio"
                        id="date-today"
                        name="dateFilter"
                        checked={dateFilterMode === 'today'}
                        onChange={() => setDateFilterMode('today')}
                        className="cursor-pointer"
                      />
                      <label htmlFor="date-today" className="text-sm cursor-pointer flex-1">
                        {lt('Today')}
                      </label>
                    </div>

                    <div className="flex items-center space-x-2">
                      <input
                        type="radio"
                        id="date-custom"
                        name="dateFilter"
                        checked={dateFilterMode === 'custom'}
                        onChange={() => setDateFilterMode('custom')}
                        className="cursor-pointer"
                      />
                      <label htmlFor="date-custom" className="text-sm cursor-pointer flex-1">
                        {lt('Custom Date')}
                      </label>
                    </div>

                    {dateFilterMode === 'custom' && (
                      <div className="ml-6">
                        <div className="flex gap-2">
                          <Input
                            type="text"
                            value={customDate}
                            onChange={(e) => {
                              let v = e.target.value.replace(/[^\d.]/g, '');
                              if (v.length === 2 && !v.includes('.')) v += '.';
                              else if (v.length === 5 && v.split('.').length === 2) v += '.';
                              if (v.length <= 10) setCustomDate(v);
                            }}
                            placeholder="dd.mm.yyyy"
                            maxLength={10}
                            className="w-full text-sm flex-1"
                          />
                          <input
                            type="date"
                            onChange={(e) => { if (e.target.value) { const [y, m, d] = e.target.value.split('-'); setCustomDate(`${d}.${m}.${y}`); } }}
                            className="border border-input rounded-md px-2 cursor-pointer w-12 flex-shrink-0"
                            title={lt('Pick date from calendar')}
                          />
                        </div>
                        <p className="text-xs text-muted-foreground mt-1">
                          {lt('Show records with latest date ≤ selected date')}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              </PopoverContent>
            </Popover>

            <Button 
              variant="outline" 
              size="sm" 
              className="gap-2"
              onClick={handleManualRefresh}
              disabled={isRefreshing}
              title={lt('Refresh data')}
            >
              <span className={isRefreshing ? "animate-spin" : ""}>🔄</span>
              {isRefreshing ? lt('Refreshing...') : lt('Refresh')}
            </Button>

            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm" className="gap-2">
                  <Settings className="w-4 h-4" />
                  <T k="toolbar.columns" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-56">
                <div className="space-y-2">
                  <h4 className="font-medium text-sm">{lt('Toggle Columns')}</h4>
                  {columns.map(col => (
                    <div key={col.key} className="flex items-center space-x-2">
                      <Checkbox
                        id={col.key}
                        checked={col.visible}
                        onCheckedChange={() => handleToggleColumn(col.key)}
                      />
                      <label htmlFor={col.key} className="text-sm cursor-pointer">
                        <ColumnName label={col.label} />
                      </label>
                    </div>
                  ))}
                </div>
              </PopoverContent>
            </Popover>
          </div>
        </div>
      </div>

      <Dialog open={isLedgerUploadOpen} onOpenChange={setIsLedgerUploadOpen}>
        <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{lt('Ledger Upload Preview')}</DialogTitle>
            <DialogDescription>
              {lt('Review')}{' '}{ledgerPreviewRows.length}{' '}{lt('row(s) from')}{' '}{ledgerUploadFileName || lt('the file')}{' '}{lt('before importing.')}
            </DialogDescription>
          </DialogHeader>
          {ledgerUploadError && (
            <div className="text-sm text-red-600">{ledgerUploadError}</div>
          )}
          <div className="text-sm text-muted-foreground">
            {lt('Rows with errors must be fixed before upload.')}
          </div>
          <div className="border rounded-md overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-gray-50">
                <tr className="text-left">
                  <th className="p-2 w-14">{lt('Row')}</th>
                  <th className="p-2">{lt('Payment ID')}</th>
                  <th className="p-2">{lt('Effective Date')}</th>
                  <th className="p-2">{lt('Accrual')}</th>
                  <th className="p-2">{lt('Order')}</th>
                  <th className="p-2">{lt('Comment')}</th>
                  <th className="p-2">{lt('Status')}</th>
                </tr>
              </thead>
              <tbody>
                {ledgerPreviewRows.map((row) => (
                  <tr key={`${row.rowNumber}-${row.paymentId}`} className="border-t">
                    <td className="p-2">{row.rowNumber}</td>
                    <td className="p-2 font-mono">{row.paymentId || '-'}</td>
                    <td className="p-2">{row.effectiveDate || '-'}</td>
                    <td className="p-2">{row.accrual ?? '-'}</td>
                    <td className="p-2">{row.order ?? '-'}</td>
                    <td className="p-2 max-w-[280px] truncate" title={row.comment || ''}>
                      {row.comment || '-'}
                    </td>
                    <td className="p-2">
                      {row.errors.length > 0 ? (
                        <span className="text-xs text-red-600">
                          {row.errors.join(' | ')}
                        </span>
                      ) : (
                        <span className="text-xs text-green-700">{lt('Ready')}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setIsLedgerUploadOpen(false)} disabled={isLedgerApplying}>
              {lt('Close')}
            </Button>
            <Button
              onClick={handleApplyLedgerUpload}
              disabled={isLedgerApplying || ledgerPreviewRows.some((row) => row.errors.length > 0)}
            >
              {isLedgerApplying ? lt('Uploading...') : lt('Confirm Upload')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={uploadLogOpen} onOpenChange={setUploadLogOpen}>
        <DialogContent className="max-w-3xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{uploadLogTitle || lt('Upload Logs')}</DialogTitle>
            <DialogDescription>{lt('Detailed upload and import output.')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="rounded-md border bg-black text-green-200 p-3 text-xs overflow-auto whitespace-pre-wrap">
              {uploadLogText || lt('No logs available.')}
            </div>
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => setUploadLogOpen(false)}
              >
                {lt('Close')}
              </Button>
              <Button
                onClick={() => window.location.reload()}
                disabled={!uploadLogTitle || uploadLogTitle === 'Preparing upload...'}
              >
                {lt('Close and Reload')}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Create Counteragent Bundle Dialog */}
      <Dialog open={isBundleDialogOpen} onOpenChange={setIsBundleDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{lt('Create Counteragent Bundle')}</DialogTitle>
            <DialogDescription>
              {lt('Group')}{' '}{selectedPaymentIds.size}{' '}{lt('selected payments into a counteragent bundle. All members must share the same project, financial code, job, income tax, and currency.')}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="text-sm font-medium">{lt('Bundle Label (optional)')}</label>
              <Input
                value={bundleLabel}
                onChange={(e) => setBundleLabel(e.target.value)}
                placeholder={lt('e.g. Plumbing contractors')}
                className="mt-1"
              />
            </div>
            <div className="rounded-md border p-3 bg-gray-50 text-sm max-h-48 overflow-y-auto">
              <div className="font-medium mb-2">{lt('Selected Payments (')}{selectedPaymentIds.size}):</div>
              {sortedData
                .filter((row) => selectedPaymentIds.has(row.paymentId))
                .map((row) => (
                  <div key={row.paymentId} className="flex items-center justify-between py-1 border-b border-gray-100 last:border-0">
                    <span className="font-mono text-xs">{row.paymentId}</span>
                    <span className="text-gray-600 truncate ml-2">{row.counteragent}</span>
                  </div>
                ))}
            </div>
            {bundleError && (
              <div className="text-sm text-red-600 bg-red-50 p-2 rounded">{bundleError}</div>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setIsBundleDialogOpen(false)} disabled={isBundleCreating}>
                {lt('Cancel')}
              </Button>
              <Button onClick={handleCreateBundle} disabled={isBundleCreating || selectedPaymentIds.size < 2}>
                {isBundleCreating ? lt('Creating...') : lt('Create Bundle')}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Totals Bar (can be hidden; the choice is saved in the browser) */}
      <div className="sticky top-[60px] z-20 flex-shrink-0 bg-blue-50 border-b border-blue-200 px-4 py-2 border-t border-t-gray-200">
        <button
          type="button"
          onClick={toggleTotals}
          aria-expanded={showTotals}
          className="mb-1 flex items-center gap-1 text-xs font-medium text-blue-800 hover:text-blue-950"
        >
          {showTotals ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          {lt('Totals by currency (')}{totalsByCurrency.length})
          {!showTotals && <span className="ml-1 font-normal text-blue-700/70">{lt('hidden, click to show')}</span>}
        </button>
        <div className={`${showTotals ? 'flex' : 'hidden'} flex-wrap items-center gap-4 text-sm`}>
          {totalsByCurrency.length === 0 ? (
            <div className="text-gray-600">{lt('No totals available')}</div>
          ) : (
            totalsByCurrency.map((totals) => (
              <div key={totals.currency} className="rounded-md border border-blue-100 bg-white px-3 py-2">
                <div className="text-xs font-semibold text-blue-700 mb-1">{totals.currency}</div>
                <div className="flex gap-3">
                  {/* Income */}
                  <div className="flex-1 min-w-[110px]">
                    <div className="text-[10px] font-semibold text-green-700 uppercase tracking-wide mb-0.5">{lt('Income')}</div>
                    <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs">
                      <div className="text-gray-500">{lt('Accrual:')}</div>
                      <div className="font-semibold text-green-800">{formatValue(totals.incomeAccrual, 'currency', 'accrual')}</div>
                      <div className="text-gray-500">{lt('Order:')}</div>
                      <div className="font-semibold text-green-800">{formatValue(totals.incomeOrder, 'currency', 'order')}</div>
                      <div className="text-gray-500">{lt('Payment:')}</div>
                      <div className="font-semibold text-green-800">{formatValue(totals.incomePayment, 'currency', 'payment')}</div>
                      <div className="text-gray-500">{lt('Due:')}</div>
                      <div className="font-semibold text-green-800">{formatValue(totals.incomeDue, 'currency', 'due')}</div>
                    </div>
                  </div>
                  {/* Divider */}
                  <div className="w-px bg-gray-200 self-stretch" />
                  {/* Expense */}
                  <div className="flex-1 min-w-[110px]">
                    <div className="text-[10px] font-semibold text-red-700 uppercase tracking-wide mb-0.5">{lt('Expense')}</div>
                    <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs">
                      <div className="text-gray-500">{lt('Accrual:')}</div>
                      <div className="font-semibold text-red-800">{formatValue(totals.expenseAccrual, 'currency', 'accrual')}</div>
                      <div className="text-gray-500">{lt('Order:')}</div>
                      <div className="font-semibold text-red-800">{formatValue(totals.expenseOrder, 'currency', 'order')}</div>
                      <div className="text-gray-500">{lt('Payment:')}</div>
                      <div className="font-semibold text-red-800">{formatValue(totals.expensePayment, 'currency', 'payment')}</div>
                      <div className="text-gray-500">{lt('Due:')}</div>
                      <div className="font-semibold text-red-800">{formatValue(totals.expenseDue, 'currency', 'due')}</div>
                    </div>
                  </div>
                  {/* Divider */}
                  <div className="w-px bg-gray-200 self-stretch" />
                  {/* Total */}
                  <div className="flex-1 min-w-[110px]">
                    <div className="text-[10px] font-semibold text-blue-700 uppercase tracking-wide mb-0.5">{lt('Total')}</div>
                    <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs">
                      <div className="text-gray-500">{lt('Accrual:')}</div>
                      <div className="font-semibold text-blue-900">{formatValue(totals.accrual, 'currency', 'accrual')}</div>
                      <div className="text-gray-500">{lt('Order:')}</div>
                      <div className="font-semibold text-blue-900">{formatValue(totals.order, 'currency', 'order')}</div>
                      <div className="text-gray-500">{lt('Payment:')}</div>
                      <div className="font-semibold text-blue-900">{formatValue(totals.payment, 'currency', 'payment')}</div>
                      <div className="text-gray-500">{lt('Due:')}</div>
                      <div className="font-semibold text-blue-900">{formatValue(totals.due, 'currency', 'due')}</div>
                      <div className="text-gray-500">{lt('Balance:')}</div>
                      <div className="font-semibold text-blue-900">{formatValue(totals.balance, 'currency', 'balance')}</div>
                    </div>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Table */}
      <div className="flex-1 p-4 overflow-hidden">
        <div className="h-full overflow-auto rounded-lg border bg-white">
          <table style={{ tableLayout: 'fixed', width: '100%' }} className="border-collapse">
            <thead className="sticky top-0 z-10 bg-white">
              <tr className="border-b-2 border-gray-200">
                <th
                  className="sticky top-0 left-0 z-20 bg-white px-2 py-3 text-center text-sm font-semibold border-b-2 border-gray-200"
                  style={{ width: 60, minWidth: 60, maxWidth: 60 }}
                >
                  <div className="flex items-center justify-center">
                    <Checkbox
                      checked={allFilteredSelected}
                      onCheckedChange={() => handleToggleSelectAll(filteredPaymentIds)}
                    />
                  </div>
                </th>
                {visibleColumns.map(col => {
                  // Column background colors
                  let bgColor = '';
                  if (col.key === 'accrual') bgColor = '#ffebee'; // Light red
                  if (col.key === 'payment') bgColor = '#e8f5e9'; // Light green
                  if (col.key === 'order') bgColor = '#fff9e6'; // Light yellow
                  
                  return (
                    <th 
                      key={col.key} 
                      className={`font-semibold cursor-move overflow-hidden text-left px-4 py-3 text-sm sticky top-0 z-10 ${
                        draggedColumn === col.key ? 'opacity-50' : ''
                      } ${
                        dragOverColumn === col.key ? 'border-l-4 border-blue-500' : ''
                      }`}
                      style={{ 
                        width: col.width, 
                        minWidth: col.width, 
                        maxWidth: col.width,
                        backgroundColor: bgColor || '#fff'
                      }}
                    draggable={!isResizing}
                    onDragStart={(e) => handleDragStart(e, col.key)}
                    onDragOver={(e) => handleDragOver(e, col.key)}
                    onDragLeave={handleDragLeave}
                    onDrop={(e) => handleDrop(e, col.key)}
                    onDragEnd={handleDragEnd}
                  >
                    <div className="flex items-center gap-2 pr-4 overflow-hidden">
                      <span className="truncate font-medium"><ColumnName label={col.label} /></span>
                      {col.filterable && (
                        <ColumnFilterPopover
                          columnKey={col.key}
                          columnLabel={col.label}
                          values={getUniqueValues(col.key)}
                          activeFilter={filters.get(col.key)}
                          activeFilters={filters.get(col.key)?.mode === 'facet' ? (filters.get(col.key) as any).values : new Set()}
                          columnFormat={col.format as ColumnFormat | undefined}
                          onFilterChange={(values) => handleFilterChange(col.key, values.size > 0 ? { mode: 'facet', values } : null)}
                          onAdvancedFilterChange={(filter) => handleFilterChange(col.key, filter)}
                          onSort={(direction) => {
                            setSortColumn(col.key);
                            setSortDirection(direction);
                          }}
                        />
                      )}
                    </div>
                    
                    {/* Resize handle */}
                    <div 
                      className="absolute top-0 right-0 bottom-0 w-5 cursor-col-resize hover:bg-blue-500/20 active:bg-blue-600/40 z-50"
                      style={{ marginRight: '-10px' }}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        const thElement = e.currentTarget.parentElement as HTMLElement;
                        setIsResizing({
                          column: col.key,
                          startX: e.clientX,
                          startWidth: col.width,
                          element: thElement
                        });
                      }}
                      title={lt('Drag to resize')}
                    >
                      <div className="absolute right-2 top-0 bottom-0 w-1 bg-gray-300 hover:bg-blue-500 transition-colors" />
                    </div>
                  </th>
                  );
                })}
                <th 
                  className="sticky top-0 bg-white px-4 py-3 text-left text-sm font-semibold border-b-2 border-gray-200"
                  style={{ width: 190, minWidth: 190, maxWidth: 190 }}
                >
                  <ColumnName label="Actions" />
                </th>
              </tr>
            </thead>
            <tbody>
            {loading ? (
              <tr>
                <td colSpan={visibleColumns.length + 2} className="text-center py-8 px-4">
                  {lt('Loading...')}
                </td>
              </tr>
            ) : sortedData.length === 0 ? (
              <tr>
                <td colSpan={visibleColumns.length + 2} className="text-center py-8 px-4 text-gray-500">
                  {lt('No records found')}
                </td>
              </tr>
            ) : (
              paginatedData.map((row, idx) => {
                const isConditionalFormattingEligible = row.isActive !== false;
                const isConfirmedDue = Boolean(isConditionalFormattingEligible && row.confirmed && row.due > 0);
                const isConfirmedPaid = Boolean(isConditionalFormattingEligible && row.confirmed && row.due === 0);
                const isBundleAgg = Boolean(row.isBundleAggregate);
                const isCaBundleAgg = Boolean(row.isCounteragentBundleAggregate);

                return (
                <tr
                  key={`${row.paymentId || 'agg'}-${row.financialCodeUuid}-${row.paymentBundleUuid || ''}-${idx}`}
                  className={`group border-b border-gray-200 hover:bg-gray-50 ${
                    isCaBundleAgg ? 'italic bg-violet-50/40' : isBundleAgg ? 'italic bg-blue-50/40' : isConfirmedPaid ? 'bg-gray-100' : isConfirmedDue ? 'bg-[#e8f5e9]' : ''
                  }`}
                >
                  <td
                    className={`sticky left-0 z-10 px-2 py-2 text-sm ${
                      isCaBundleAgg
                        ? 'bg-violet-50/40 group-hover:bg-violet-50'
                        : isBundleAgg
                        ? 'bg-blue-50/40 group-hover:bg-blue-50'
                        : isConfirmedPaid
                        ? 'bg-gray-100 group-hover:bg-gray-200'
                        : isConfirmedDue
                          ? 'bg-[#e8f5e9] group-hover:bg-[#dff1e1]'
                          : 'bg-white group-hover:bg-gray-50'
                    }`}
                    style={{ width: 60, minWidth: 60, maxWidth: 60 }}
                  >
                    {!isBundleAgg && (
                    <div className="flex items-center justify-center">
                      <Checkbox
                        checked={selectedPaymentIds.has(row.paymentId)}
                        {...shiftSelect(row.paymentId, () => paginatedData.filter((r) => !r.isBundleAggregate).map((r) => r.paymentId), selectedPaymentIds.has(row.paymentId), applyToSet(setSelectedPaymentIds))}
                        onCheckedChange={() => handleToggleSelect(row.paymentId)}
                      />
                    </div>
                    )}
                  </td>
                  {visibleColumns.map(col => {
                    // Column background colors
                    let bgColor = '';
                    if (col.key === 'accrual') bgColor = '#ffebee'; // Light red
                    if (col.key === 'payment') bgColor = '#e8f5e9'; // Light green
                    if (col.key === 'order') bgColor = '#fff9e6'; // Light yellow
                    const isFlaggedCounteragent =
                      isConditionalFormattingEligible &&
                      col.key === 'counteragent' &&
                      counteragentsWithNegativeBalance.has(row.counteragent);
                    const isJobConflict =
                      isConditionalFormattingEligible &&
                      col.key === 'job' &&
                      jobDuplicateKeys.has(buildJobMatchKey(row));
                    
                    return (
                      <td 
                        key={col.key}
                        className="overflow-hidden px-4 py-2 text-sm"
                        style={{ 
                          width: col.width, 
                          minWidth: col.width, 
                          maxWidth: col.width,
                          backgroundColor: bgColor || (isConfirmedPaid ? '#f3f4f6' : isConfirmedDue ? '#e8f5e9' : undefined)
                        }}
                      >
                      {col.format === 'boolean' ? (
                        <div className="flex items-center">
                          {formatValue(row[col.key], col.format, col.key)}
                        </div>
                      ) : col.key === 'paymentId' ? (
                        <div className="flex items-center gap-2 min-w-0">
                          {row.paymentId?.startsWith('WB-') ? (
                            <button
                              type="button"
                              className="truncate text-[#2e7d7d] hover:underline font-medium text-left"
                              title={lt('Open waybill details')}
                              onClick={() => setWaybillDialogRsId(row.paymentId.replace('WB-', ''))}
                            >
                              {formatValue(row[col.key], col.format, col.key)}
                            </button>
                          ) : (
                            <span className="truncate">
                              {formatValue(row[col.key], col.format, col.key)}
                            </span>
                          )}
                          <button
                            type="button"
                            className="text-gray-500 hover:text-gray-800 hover:bg-gray-100 rounded p-1"
                            title={lt('Copy payment ID')}
                            onClick={() => handleCopyPaymentId(row.paymentId)}
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : col.key === 'project' ? (
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="truncate">
                            {formatValue(row[col.key], col.format, col.key)}
                          </span>
                          {row.projectUuid && (
                            <a
                              href={`/dictionaries/projects?edit=${encodeURIComponent(row.projectUuid)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex flex-shrink-0 items-center justify-center rounded p-1 text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-800"
                              title={lt('Edit project (opens its edit form on the Projects page)')}
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                            </a>
                          )}
                          <a
                            href={row.projectUuid ? `/admin/projects?projectUuid=${encodeURIComponent(row.projectUuid)}` : '#'}
                            target={row.projectUuid ? '_blank' : undefined}
                            rel={row.projectUuid ? 'noopener noreferrer' : undefined}
                            className={`inline-flex items-center justify-center rounded p-1 transition-colors ${
                              row.projectUuid
                                ? 'text-gray-500 hover:text-gray-800 hover:bg-gray-100'
                                : 'text-gray-300 cursor-not-allowed'
                            }`}
                            title={lt('Open project in Projects table')}
                            aria-disabled={!row.projectUuid}
                            onClick={(event) => {
                              if (!row.projectUuid) {
                                event.preventDefault();
                              }
                            }}
                          >
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </a>
                          <a
                            href={row.projectUuid ? `/dictionaries/payments-report?projectUuid=${encodeURIComponent(row.projectUuid)}` : '#'}
                            target={row.projectUuid ? '_blank' : undefined}
                            rel={row.projectUuid ? 'noopener noreferrer' : undefined}
                            className={`inline-flex items-center justify-center rounded p-1 transition-colors flex-shrink-0 ${
                              row.projectUuid
                                ? 'text-gray-500 hover:text-gray-800 hover:bg-gray-100'
                                : 'text-gray-300 cursor-not-allowed'
                            }`}
                            title={lt('Filter payments report by this project')}
                            aria-disabled={!row.projectUuid}
                            onClick={(event) => {
                              if (!row.projectUuid) {
                                event.preventDefault();
                              }
                            }}
                          >
                            <Filter className="h-3.5 w-3.5" />
                          </a>
                        </div>
                      ) : col.key === 'counteragent' ? (
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`truncate ${isFlaggedCounteragent ? 'font-bold text-red-600' : ''}`}>
                            {formatValue(row[col.key], col.format, col.key)}
                          </span>
                          {row.counteragentUuid && (
                            <button
                              type="button"
                              className="inline-flex flex-shrink-0 items-center justify-center rounded p-1 text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-800"
                              title={lt('Edit counteragent')}
                              onClick={() => setCounteragentDialog({ open: true, uuid: row.counteragentUuid ?? null })}
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <a
                            href={row.counteragent ? `/dictionaries/counteragents?search=${encodeURIComponent(row.counteragent)}` : '#'}
                            target={row.counteragent ? '_blank' : undefined}
                            rel={row.counteragent ? 'noopener noreferrer' : undefined}
                            className={`inline-flex items-center justify-center rounded p-1 transition-colors flex-shrink-0 ${
                              row.counteragent
                                ? 'text-gray-500 hover:text-gray-800 hover:bg-gray-100'
                                : 'text-gray-300 cursor-not-allowed'
                            }`}
                            title={lt('Open counteragent in Counteragents table')}
                            aria-disabled={!row.counteragent}
                            onClick={(event) => {
                              if (!row.counteragent) {
                                event.preventDefault();
                              }
                            }}
                          >
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </a>
                          <a
                            href={row.counteragentUuid ? `/dictionaries/payments-report?counteragentUuid=${encodeURIComponent(row.counteragentUuid)}` : '#'}
                            target={row.counteragentUuid ? '_blank' : undefined}
                            rel={row.counteragentUuid ? 'noopener noreferrer' : undefined}
                            className={`inline-flex items-center justify-center rounded p-1 transition-colors flex-shrink-0 ${
                              row.counteragentUuid
                                ? 'text-gray-500 hover:text-gray-800 hover:bg-gray-100'
                                : 'text-gray-300 cursor-not-allowed'
                            }`}
                            title={lt('Filter payments report by this counteragent')}
                            aria-disabled={!row.counteragentUuid}
                            onClick={(event) => {
                              if (!row.counteragentUuid) {
                                event.preventDefault();
                              }
                            }}
                          >
                            <Filter className="h-3.5 w-3.5" />
                          </a>
                        </div>
                      ) : col.key === 'job' ? (
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`truncate ${isJobConflict ? 'font-bold text-red-600' : ''}`}>
                            {formatValue(row[col.key], col.format, col.key)}
                          </span>
                          <a
                            href={row.jobUuid ? `/dictionaries/jobs?jobUuid=${encodeURIComponent(row.jobUuid)}` : '#'}
                            target={row.jobUuid ? '_blank' : undefined}
                            rel={row.jobUuid ? 'noopener noreferrer' : undefined}
                            className={`inline-flex items-center justify-center rounded p-1 transition-colors flex-shrink-0 ${
                              row.jobUuid
                                ? 'text-gray-500 hover:text-gray-800 hover:bg-gray-100'
                                : 'text-gray-300 cursor-not-allowed'
                            }`}
                            title={lt('Open job in Jobs table')}
                            aria-disabled={!row.jobUuid}
                            onClick={(event) => {
                              if (!row.jobUuid) {
                                event.preventDefault();
                              }
                            }}
                          >
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </a>
                          <a
                            href={row.jobUuid ? `/dictionaries/payments-report?jobUuid=${encodeURIComponent(row.jobUuid)}` : '#'}
                            target={row.jobUuid ? '_blank' : undefined}
                            rel={row.jobUuid ? 'noopener noreferrer' : undefined}
                            className={`inline-flex items-center justify-center rounded p-1 transition-colors flex-shrink-0 ${
                              row.jobUuid
                                ? 'text-gray-500 hover:text-gray-800 hover:bg-gray-100'
                                : 'text-gray-300 cursor-not-allowed'
                            }`}
                            title={lt('Filter payments report by this job')}
                            aria-disabled={!row.jobUuid}
                            onClick={(event) => {
                              if (!row.jobUuid) {
                                event.preventDefault();
                              }
                            }}
                          >
                            <Filter className="h-3.5 w-3.5" />
                          </a>
                        </div>
                      ) : (
                        <div
                          className={`truncate ${
                            isFlaggedCounteragent || isJobConflict
                              ? 'font-bold text-red-600'
                              : ''
                          }`}
                        >
                          {formatValue(row[col.key], col.format, col.key)}
                        </div>
                      )}
                    </td>
                    );
                  })}
                  <td className="px-4 py-2 text-sm" style={{ width: 190, minWidth: 190, maxWidth: 190 }}>
                    <div className="flex items-center justify-end gap-1">
                      {isBundleAgg && row.projectUuid && row.financialCodeUuid && (
                        <button
                          onClick={() => handleOpenBundleDistribution(row.projectUuid!, row.financialCodeUuid!)}
                          className="inline-block text-purple-600 hover:text-purple-800 hover:bg-purple-50 p-1 rounded transition-colors"
                          title={lt('Bundle distribution')}
                        >
                          <LayoutGrid className="w-4 h-4" />
                        </button>
                      )}
                      {!isBundleAgg && (
                      <>
                      <PaymentAttachments paymentId={row.paymentId} initialCount={attachmentCounts[row.paymentId] ?? 0} initialProjectCount={projectFileCounts[row.paymentId] ?? 0} />
                      <button
                        onClick={() => handleOpenBaseInfo(row.paymentId)}
                        className="inline-block text-gray-600 hover:text-gray-800 hover:bg-gray-50 p-1 rounded transition-colors"
                        title={lt('View payment info')}
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => openEditPaymentDialog(row)}
                        className="inline-block text-gray-600 hover:text-gray-800 hover:bg-gray-50 p-1 rounded transition-colors"
                        title={lt('Edit payment')}
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => openDialogForPayment(row.paymentId)}
                        className="inline-block text-green-600 hover:text-green-800 hover:bg-green-50 p-1 rounded transition-colors"
                        title={lt('Add ledger entry for this payment')}
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                      <a
                        href={`/payment-statement/${row.paymentId}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-block text-blue-600 hover:text-blue-800 hover:bg-blue-50 p-1 rounded transition-colors"
                        title={lt('View statement (opens in new tab)')}
                      >
                        <FileText className="w-4 h-4" />
                      </a>
                      </>
                      )}
                      <a
                        href={row.counteragentUuid ? `/counteragent-statement/${row.counteragentUuid}` : '#'}
                        target={row.counteragentUuid ? '_blank' : undefined}
                        rel={row.counteragentUuid ? 'noopener noreferrer' : undefined}
                        className={`inline-block p-1 rounded transition-colors ${
                          row.counteragentUuid
                            ? row.hasUnboundCounteragentTransactions
                              ? 'text-red-600 hover:text-red-800 hover:bg-red-50'
                              : 'text-blue-600 hover:text-blue-800 hover:bg-blue-50'
                            : 'text-gray-400'
                        }`}
                        aria-disabled={!row.counteragentUuid}
                        title={
                          row.hasUnboundCounteragentTransactions
                            ? lt('Counteragent has transactions without payment ID')
                            : lt('View counteragent statement (opens in new tab)')
                        }
                        onClick={(event) => {
                          if (!row.counteragentUuid) {
                            event.preventDefault();
                          }
                        }}
                      >
                        <User className="w-4 h-4" />
                      </a>
                    </div>
                  </td>
                </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
    <Dialog open={isBaseInfoOpen} onOpenChange={setIsBaseInfoOpen}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{lt('Payment Base Info')}</DialogTitle>
          <DialogDescription>{lt('Base record details for the selected payment.')}</DialogDescription>
        </DialogHeader>
        {baseInfoLoading ? (
          <div className="py-6">{lt('Loading...')}</div>
        ) : baseInfoError ? (
          <div className="py-6 text-red-600">{baseInfoError}</div>
        ) : baseInfo ? (
          <div className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <span className="text-gray-500 block">{lt('Payment ID')}</span>
              <span className="font-medium">{baseInfo.paymentId || '-'}</span>
            </div>
            <div>
              <span className="text-gray-500 block">{lt('Record UUID')}</span>
              <span className="font-medium">{baseInfo.recordUuid || '-'}</span>
            </div>
            <div>
              <span className="text-gray-500 block">{lt('Project')}</span>
              <span className="font-medium">{baseInfo.project || '-'}</span>
            </div>
            <div>
              <span className="text-gray-500 block">{lt('Counteragent')}</span>
              <span className="font-medium">{baseInfo.counteragent || '-'}</span>
            </div>
            <div>
              <span className="text-gray-500 block">{lt('Counteragent ID')}</span>
              <span className="font-medium">{baseInfo.counteragentId || '-'}</span>
            </div>
            <div>
              <span className="text-gray-500 block">{lt('Financial Code')}</span>
              <span className="font-medium">{baseInfo.financialCode || '-'}</span>
            </div>
            <div>
              <span className="text-gray-500 block">{lt('Job')}</span>
              <span className="font-medium">{baseInfo.job || '-'}</span>
            </div>
            <div>
              <span className="text-gray-500 block">{lt('Floors')}</span>
              <span className="font-medium">{baseInfo.floors ?? '-'}</span>
            </div>
            <div>
              <span className="text-gray-500 block">{lt('Currency')}</span>
              <span className="font-medium">{baseInfo.currency || '-'}</span>
            </div>
            <div>
              <span className="text-gray-500 block">{lt('Income Tax')}</span>
              <span className="font-medium">{baseInfo.incomeTax ? lt('Yes') : lt('No')}</span>
            </div>
            <div>
              <span className="text-gray-500 block">{lt('Created At')}</span>
              <span className="font-medium">{baseInfo.createdAt || '-'}</span>
            </div>
            <div>
              <span className="text-gray-500 block">{lt('Updated At')}</span>
              <span className="font-medium">{baseInfo.updatedAt || '-'}</span>
            </div>
          </div>
        ) : (
          <div className="py-6 text-gray-500">{lt('No data available')}</div>
        )}
      </DialogContent>
    </Dialog>

    <Dialog open={isEditPaymentOpen} onOpenChange={setIsEditPaymentOpen}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{lt('Edit Payment')}</DialogTitle>
          <DialogDescription>{lt('Update payment fields and save changes.')}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-4 text-sm">
          <div className="col-span-2">
            <Label htmlFor="edit-payment-id">{lt('Payment ID')}</Label>
            <Input
              id="edit-payment-id"
              value={editPaymentId}
              onChange={(e) => setEditPaymentId(e.target.value)}
              placeholder={lt('Payment ID')}
            />
          </div>
          <div className="col-span-2">
            <Label htmlFor="edit-payment-label">{lt('Label')}</Label>
            <Input
              id="edit-payment-label"
              value={editLabel}
              onChange={(e) => setEditLabel(e.target.value)}
              placeholder={lt('Payment label')}
            />
          </div>
          <div>
            <Label>{lt('Counteragent')}{' '}<span className="text-red-500">*</span></Label>
            <Combobox
              value={editCounteragentUuid}
              onValueChange={setEditCounteragentUuid}
              options={counteragents.map((ca) => ({
                value: ca.counteragent_uuid || ca.counteragentUuid || '',
                label: `${ca.counteragent || ca.name || ''}${ca.identification_number || ca.identificationNumber ? ` (ს.კ. ${ca.identification_number || ca.identificationNumber})` : ''}`,
              }))}
              placeholder={lt('Select counteragent...')}
              searchPlaceholder={lt('Search counteragents...')}
            />
          </div>
          <div>
            <Label>{lt('Financial Code')}{' '}<span className="text-red-500">*</span></Label>
            <Combobox
              value={editFinancialCodeUuid}
              onValueChange={setEditFinancialCodeUuid}
              options={financialCodes.map((fc) => ({
                value: fc.uuid,
                label: fc.validation || fc.code,
              }))}
              placeholder={lt('Select financial code...')}
              searchPlaceholder={lt('Search financial codes...')}
            />
          </div>
          <div>
            <Label>{lt('Currency')}{' '}<span className="text-red-500">*</span></Label>
            <Combobox
              value={editCurrencyUuid}
              onValueChange={setEditCurrencyUuid}
              options={currencies.map((c) => ({
                value: c.uuid,
                label: c.code,
              }))}
              placeholder={lt('Select currency...')}
              searchPlaceholder={lt('Search currencies...')}
            />
          </div>
          <div>
            <Label>{lt('Project (Optional)')}</Label>
            <Combobox
              value={editProjectUuid}
              onValueChange={setEditProjectUuid}
              options={projects.map((p) => ({
                value: p.projectUuid || p.project_uuid || '',
                label: p.projectIndex || p.project_index || p.projectName || p.project_name || '',
              }))}
              placeholder={lt('Select project...')}
              searchPlaceholder={lt('Search projects...')}
            />
          </div>
          <div>
            <Label>{lt('Job (Optional)')}</Label>
            <Combobox
              value={editJobUuid}
              onValueChange={setEditJobUuid}
              options={editJobs.map((job) => ({
                value: job.jobUuid,
                label: job.jobDisplay || job.jobName || '',
              }))}
              placeholder={editProjectUuid ? lt('Select job...') : lt('Select project first')}
              searchPlaceholder={lt('Search jobs...')}
              disabled={!editProjectUuid}
            />
          </div>
          <div className="col-span-2">
            <Label>{lt('Insider')}</Label>
            {editProjectUuid ? (
              <>
                <Input
                  value={
                    editProjectInsiderName ||
                    insiderOptions.find((o) => o.insiderUuid === editInsiderUuid)?.insiderName ||
                    ''
                  }
                  disabled
                />
                <div className="mt-1 text-xs text-muted-foreground">
                  {lt("The payment has a project, so it takes the project's insider. Change it on the Projects page.")}
                </div>
              </>
            ) : (
              <Combobox
                value={editInsiderUuid}
                onValueChange={setEditInsiderUuid}
                options={insiderOptions.map((o) => ({ value: o.insiderUuid, label: o.insiderName }))}
                placeholder={lt('Select insider...')}
                searchPlaceholder={lt('Search insiders...')}
              />
            )}
          </div>
          <div className="col-span-2 flex items-center gap-4">
            <div className="flex items-center gap-2">
              <Checkbox
                checked={editIncomeTax}
                onCheckedChange={(value) => setEditIncomeTax(Boolean(value))}
                id="edit-income-tax"
              />
              <Label htmlFor="edit-income-tax">{lt('Income Tax')}</Label>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox
                checked={editIsRecurring}
                onCheckedChange={(value) => setEditIsRecurring(Boolean(value))}
                id="edit-is-recurring"
              />
              <Label htmlFor="edit-is-recurring">{lt('Recurring')}</Label>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox
                checked={editIsActive}
                onCheckedChange={(value) => setEditIsActive(Boolean(value))}
                id="edit-is-active"
              />
              <Label htmlFor="edit-is-active">{lt('Active')}</Label>
            </div>
          </div>
        </div>
        {editPaymentError && (
          <div className="text-sm text-red-600">{editPaymentError}</div>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setIsEditPaymentOpen(false)} disabled={isEditPaymentSaving}>
            {lt('Cancel')}
          </Button>
          <Button onClick={handleSavePaymentEdit} disabled={isEditPaymentSaving}>
            {isEditPaymentSaving ? lt('Saving...') : lt('Save Changes')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>

    {/* Bundle Distribution Dialog */}
    <Dialog open={isBundleDistributionOpen} onOpenChange={setIsBundleDistributionOpen}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>{lt('Bundle Distribution')}</DialogTitle>
          <DialogDescription>
            {bundleDistributionProject
              ? lt('Distribute value across child financial codes for project: {v0}', { v0: bundleDistributionProject.projectName })
              : lt('Loading...')}
          </DialogDescription>
        </DialogHeader>
        {bundleDistributionLoading ? (
          <div className="text-center py-8 text-gray-500">{lt('Loading bundle distribution data...')}</div>
        ) : bundleDistributionProject ? (
          <BundleDistributionGrid
            value={bundleDistributionData}
            onChange={setBundleDistributionData}
            bundleFinancialCodeUuid={bundleDistributionProject.financialCodeUuid}
            projectValue={bundleDistributionProject.value}
          />
        ) : (
          <div className="text-center py-8 text-red-600">{lt('Failed to load project data')}</div>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setIsBundleDistributionOpen(false)}>
            {lt('Close')}
          </Button>
          {bundleDistributionProject && (
            <Button
              onClick={async () => {
                setBundleDistributionSaving(true);
                try {
                  const res = await fetch(`/api/projects?id=${bundleDistributionProject.projectId}`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ bundleDistribution: bundleDistributionData })
                  });
                  if (!res.ok) {
                    const err = await res.json();
                    alert(lt('Failed to save: {v0}', { v0: err.error || 'Unknown error' }));
                  } else {
                    setIsBundleDistributionOpen(false);
                    fetchData({ silent: true });
                  }
                } catch (e) {
                  alert(lt('Failed to save distribution'));
                } finally {
                  setBundleDistributionSaving(false);
                }
              }}
              disabled={bundleDistributionSaving}
            >
              {bundleDistributionSaving ? lt('Saving...') : lt('Save')}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>

    <WaybillDetailDialog rsId={waybillDialogRsId} onClose={() => setWaybillDialogRsId(null)} />
    </div>
  );
}


