'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { applyToSet, useShiftSelect } from '@/lib/use-shift-select';
import { computeHandoverGel, toGelDistribution, type HandoverGelDistribution } from '@/lib/handovers/job-gel';
import { coverDebitNominal, type UndistributedPayment } from '@/lib/handovers/late-payments';
import {
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Search,
  Edit2,
  Settings,
  RefreshCw,
  Download,
  Mail,
  Check,
} from 'lucide-react';
import { Input } from './ui/input';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Combobox } from '@/components/ui/combobox';
import { JobAttachments } from './job-attachments';
import { ProjectAttachments } from './project-attachments';
import { JobForm } from './jobs-table';
import type { Job, Brand } from './jobs-table';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { Checkbox } from './ui/checkbox';
import { Label } from './ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { RadioGroup, RadioGroupItem } from './ui/radio-group';
import { ColumnFilterPopover } from './shared/column-filter-popover';
import { ClearFiltersButton } from './shared/clear-filters-button';
import { useTableFilters } from './shared/use-table-filters';
import type { ColumnFormat } from './shared/table-filters';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from './ui/table';
import { HandoverPaymentsGrid, type HandoverPaymentsGridHandle } from './handover-payments-grid';
import { HandoverJobDistributionsGrid, type HandoverJobDistributionsGridHandle } from './handover-job-distributions-grid';
import { ErrorBoundary } from './error-boundary';
import { exportMultiSheetsToXlsx, exportRowsToXlsx } from '@/lib/export-xlsx';
import { toGenitiveCase } from '@/lib/georgian-genitive';
import { ColumnName, useT, T, lt, plS } from '@/lib/i18n/client';
import type { ActFieldKey } from '@/lib/handovers/act-fields';
import { buildEmailTemplate } from '@/lib/handovers/email-template';
import { appAlert } from '@/components/app-dialogs';

type ColumnKey = keyof HandoverJob;

type HandoverJob = Job & {
  paidNominal: number;
  paidPercent: number | null;
  paidGel: number;
  debitNominal: number;
  /** Part of the debt paid after the handover and not distributed yet; already taken off debitNominal. */
  lateCovered?: number;
  debitGel: number | null;
  totalGel: number | null;
  hasEmittedDistributions: boolean;
  hasNonEmittedDistributions: boolean;
};

/** Takes income received after the handover, but not distributed yet, off Debit Nominal. The GEL columns stay. */
function withLatePayments(jobs: HandoverJob[], payments: UndistributedPayment[]): HandoverJob[] {
  const covered = coverDebitNominal(
    jobs.map((j) => ({ jobUuid: j.jobUuid, certDate: j.liftCertDate, debitNominal: j.debitNominal })),
    payments,
  );
  return jobs.map((j) => {
    const lateCovered = covered.get(j.jobUuid) ?? 0;
    return { ...j, lateCovered, debitNominal: Number((j.debitNominal - lateCovered).toFixed(2)) };
  });
}

async function readUndistributed(res: Response): Promise<UndistributedPayment[]> {
  if (res.ok) return (await res.json()).payments ?? [];
  console.error('[Handovers] Undistributed payments not loaded:', res.status);
  return [];
}

type HandoverProject = {
  projectUuid: string;
  projectIndex: string;
  projectName: string;
  currencyCode: string | null;
};

type ProjectEmissionStatus = {
  projectUuid: string;
  certDatesWithoutEmission: string[];
  missingEmissionCount: number;
  hasMissingEmissions: boolean;
};

type ColumnConfig = {
  key: ColumnKey;
  label: string;
  width: number;
  visible: boolean;
  sortable: boolean;
  filterable: boolean;
  format?: ColumnFormat;
};

const defaultColumns: ColumnConfig[] = [
  { key: 'jobName', label: 'Job Name', width: 180, visible: true, sortable: true, filterable: true },
  { key: 'factoryNo', label: 'Factory No', width: 140, visible: true, sortable: true, filterable: true },
  { key: 'brandName', label: 'Brand', width: 130, visible: true, sortable: true, filterable: true },
  { key: 'floors', label: 'Floors', width: 90, visible: true, sortable: true, filterable: true },
  { key: 'weight', label: 'Weight (kg)', width: 110, visible: true, sortable: true, filterable: true },
  { key: 'sellingPrice', label: 'Selling Price', width: 140, visible: true, sortable: true, filterable: true, format: 'number' },
  { key: 'paidNominal', label: 'Paid Nominal', width: 140, visible: true, sortable: true, filterable: true, format: 'number' },
  { key: 'paidPercent', label: 'Paid %', width: 110, visible: true, sortable: true, filterable: true, format: 'percent' },
  { key: 'paidGel', label: 'Paid GEL', width: 140, visible: true, sortable: true, filterable: true, format: 'number' },
  { key: 'debitNominal', label: 'Debit Nominal', width: 140, visible: true, sortable: true, filterable: true, format: 'number' },
  { key: 'debitGel', label: 'Debit GEL', width: 140, visible: true, sortable: true, filterable: true, format: 'number' },
  { key: 'totalGel', label: 'Total GEL', width: 140, visible: true, sortable: true, filterable: true, format: 'number' },
  { key: 'isFf', label: 'FF', width: 80, visible: true, sortable: true, filterable: true },
  { key: 'liftCertDate', label: 'Cert. Date', width: 130, visible: true, sortable: true, filterable: true, format: 'date' },
  { key: 'liftCertDocNo', label: 'Doc. No', width: 150, visible: true, sortable: true, filterable: true },
];

const STORAGE_KEY = 'handovers-table-columns';
const STORAGE_VERSION = '5';

type Project = HandoverProject;
type InsiderOption = { value: string; label: string; keywords?: string };

type FormData = {
  projectUuid: string;
  projectUuids: string[];
  jobName: string;
  factoryNo: string;
  floors: string | number;
  weight: string | number;
  sellingPrice: string | number;
  isFf: boolean;
  brandUuid: string;
  insiderUuid: string;
};

type PrintDownloadFormat = 'pdf' | 'docx';

type PrintDateOption = {
  value: string;
  jobCount: number;
  nominal: number;
  gel: number;
  gelCount: number;
};

function toDateKey(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = String(value).match(/^(\d{4}-\d{2}-\d{2})/);
  return match?.[1] ?? null;
}

export function HandoversTable() {
  // ── Project / Job state ──────────────────────────────────────────────────
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectUuid, setSelectedProjectUuid] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('handovers-last-project') ?? '';
    }
    return '';
  });
  const [jobs, setJobs] = useState<HandoverJob[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [insidersList, setInsidersList] = useState<{ insiderUuid: string; insiderName: string }[]>([]);
  const [selectedInsiderUuids, setSelectedInsiderUuids] = useState<string[]>([]);
  const [projectEmissionStatusMap, setProjectEmissionStatusMap] = useState<Map<string, ProjectEmissionStatus>>(new Map());
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [loadingJobs, setLoadingJobs] = useState(false);
  const [ratesLoading, setRatesLoading] = useState(false);
  const [emittingHandover, setEmittingHandover] = useState(false);
  const [downloadingDocAttachments, setDownloadingDocAttachments] = useState(false);
  const [isPrintExportDialogOpen, setIsPrintExportDialogOpen] = useState(false);
  const [selectedPrintCertDate, setSelectedPrintCertDate] = useState<string>('');
  const [selectedPrintCertDates, setSelectedPrintCertDates] = useState<Set<string>>(new Set());
  const [selectedJobUuids, setSelectedJobUuids] = useState<Set<string>>(new Set());
  const shiftSelectJob = useShiftSelect<string>();
  const [downloadingPrintableFormat, setDownloadingPrintableFormat] = useState<PrintDownloadFormat | null>(null);
  // Blank act fields reported by the print form; the dialog asks for them before downloading.
  const [actFieldsPrompt, setActFieldsPrompt] = useState<{
    format: PrintDownloadFormat;
    missingFields: ActFieldKey[];
    customerName: string | null;
    insiderName: string | null;
  } | null>(null);
  const [actFieldValues, setActFieldValues] = useState<Record<string, string>>({});
  const [savingActFields, setSavingActFields] = useState(false);
  const [actFieldsError, setActFieldsError] = useState<string | null>(null);
  const t = useT();
  
  // ── Export data cache ────────────────────────────────────────────────────
  const [exportCache, setExportCache] = useState<{
    projectUuid: string | null;
    projectData: any | null;
    jobsData: any[] | null;
    paymentsData: any[] | null;
    distributionsData: any[] | null;
    rateCache: Map<string, number | null>;
    timestamp: number;
  }>({
    projectUuid: null,
    projectData: null,
    jobsData: null,
    paymentsData: null,
    distributionsData: null,
    rateCache: new Map(),
    timestamp: 0,
  });

  // ── Attachment state ──────────────────────────────────────────────────────
  const [attachmentCounts, setAttachmentCounts] = useState<Record<string, number>>({});
  // ── Edit dialog ──────────────────────────────────────────────────────────
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [editingJob, setEditingJob] = useState<Job | null>(null);
  const [formData, setFormData] = useState<FormData>({
    projectUuid: '',
    projectUuids: [],
    jobName: '',
    factoryNo: '',
    floors: '',
    weight: '',
    sellingPrice: '',
    isFf: false,
    brandUuid: '',
    insiderUuid: '',
  });

  // ── Column config ─────────────────────────────────────────────────────────
  const [columns, setColumns] = useState<ColumnConfig[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem(STORAGE_KEY);
        const version = localStorage.getItem(`${STORAGE_KEY}-v`);
        if (saved && version === STORAGE_VERSION) {
          // keep the user's widths, order and visibility; filterable / format come from the defaults
          const parsed = JSON.parse(saved) as ColumnConfig[];
          return parsed.map((col) => {
            const def = defaultColumns.find((d) => d.key === col.key);
            return def ? { ...col, filterable: def.filterable, sortable: def.sortable, format: def.format } : col;
          });
        }
      } catch {}
    }
    return defaultColumns;
  });

  // ── Resize ────────────────────────────────────────────────────────────────
  const [isResizing, setIsResizing] = useState<{
    column: ColumnKey;
    startX: number;
    startWidth: number;
  } | null>(null);

  // ── Drag reorder ─────────────────────────────────────────────────────────
  const [draggedColumn, setDraggedColumn] = useState<ColumnKey | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<ColumnKey | null>(null);

  // ── Derived ───────────────────────────────────────────────────────────────
  const isInsiderFixed = selectedInsiderUuids.length === 1;
  const fixedInsider = useMemo(
    () =>
      isInsiderFixed
        ? (insidersList.find(i => i.insiderUuid === selectedInsiderUuids[0]) ?? null)
        : null,
    [isInsiderFixed, insidersList, selectedInsiderUuids],
  );
  const insiderOptions: InsiderOption[] = useMemo(
    () => insidersList.map(i => ({ value: i.insiderUuid, label: i.insiderName, keywords: i.insiderName })),
    [insidersList],
  );
  const visibleColumns = useMemo(() => columns.filter(c => c.visible), [columns]);

  const selectedProject = useMemo(
    () => projects.find(p => p.projectUuid === selectedProjectUuid) ?? null,
    [projects, selectedProjectUuid],
  );

  // Paid more than the selling price (Paid % over 100): cannot be handed over until its distributions are corrected.
  const isJobOverpaid = useCallback((job: HandoverJob) => {
    const price = Number(job.sellingPrice || 0);
    return price > 0 && Number(job.paidNominal || 0) > price + 0.005;
  }, []);

  const isJobEmitSelectable = useCallback((job: HandoverJob) => {
    // A certified lift can be emitted without payments; an emitted one again only with new distributions.
    return (
      Boolean(toDateKey(job.liftCertDate ?? null)) &&
      (job.hasNonEmittedDistributions || !job.hasEmittedDistributions) &&
      !isJobOverpaid(job)
    );
  }, [isJobOverpaid]);

  // ── Computed: Is all data fully loaded? ──────────────────────────────────
  const isTableFullyLoaded = useMemo(() => {
    // Must have: projects loaded, project selected, jobs loaded, rates loaded
    // Note: sortedJobs not available here yet, so checked separately in button disabled state
    return !loadingProjects && !loadingJobs && !ratesLoading && selectedProjectUuid !== '';
  }, [loadingProjects, loadingJobs, ratesLoading, selectedProjectUuid]);

  const formatMoney = (value: number) => Math.abs(value).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  const formatDateLabel = (dateKey: string) => {
    const [year, month, day] = dateKey.split('-');
    if (!year || !month || !day) return dateKey;
    return `${day}.${month}.${year}`;
  };

  const rateCacheRef = useRef<Map<string, number | null>>(new Map());

  // ── Grid refs for global export ────────────────────────────────────────────
  const paymentsGridRef = useRef<HandoverPaymentsGridHandle | null>(null);
  const distributionsGridRef = useRef<HandoverJobDistributionsGridHandle | null>(null);

  // ── Retry logic for exchange rate fetches ──────────────────────────────────
  const fetchWithRetry = useCallback(
    async (url: string, maxRetries = 3): Promise<Response | null> => {
      let lastError: Error | null = null;

      for (let attempt = 0; attempt < maxRetries; attempt++) {
        try {
          const res = await fetch(url, { credentials: 'include' });

          // Retry on 5xx errors; success on 2xx/3xx
          if (res.ok || (res.status >= 400 && res.status < 500)) {
            return res;
          }

          // 5xx error - log and retry
          if (res.status >= 500) {
            console.warn(
              `[Handovers Rate] Attempt ${attempt + 1}/${maxRetries} failed with ${res.status}, retrying...`
            );
            // Exponential backoff: 200ms, 500ms, 1000ms
            await new Promise((resolve) => setTimeout(resolve, 200 * Math.pow(1.5, attempt)));
            continue;
          }

          return res;
        } catch (error) {
          lastError = error as Error;
          console.warn(
            `[Handovers Rate] Attempt ${attempt + 1}/${maxRetries} network error, retrying...`,
            lastError.message
          );
          // Exponential backoff on network errors too
          await new Promise((resolve) => setTimeout(resolve, 200 * Math.pow(1.5, attempt)));
        }
      }

      // All retries exhausted
      if (lastError) {
        console.error(`[Handovers Rate] All ${maxRetries} retries failed:`, lastError);
      }
      return null;
    },
    []
  );

  const lookupNbgRate = useCallback(
    async (date: string | null, currencyCode: string | null) => {
      const normalizedCurrency = currencyCode ? currencyCode.toUpperCase() : null;
      if (!date || !normalizedCurrency) return null;
      if (normalizedCurrency === 'GEL') return 1;

      // Extract just the date part (YYYY-MM-DD) from ISO date strings like "2026-05-27T00:00:00.000Z"
      const dateOnly = date.split('T')[0];

      const cacheKey = `${dateOnly}|${normalizedCurrency}`;
      if (rateCacheRef.current.has(cacheKey)) {
        return rateCacheRef.current.get(cacheKey) ?? null;
      }

      try {
        const res = await fetchWithRetry(
          `/api/exchange-rates?date=${encodeURIComponent(dateOnly)}&currency=${encodeURIComponent(normalizedCurrency)}`
        );

        if (!res) {
          console.error(`[Handovers] Exchange rate fetch failed after retries: ${dateOnly} ${normalizedCurrency}`);
          rateCacheRef.current.set(cacheKey, null);
          return null;
        }

        if (!res.ok) {
          console.error(`[Handovers] Exchange rate response not ok: ${res.status} ${res.statusText}`);
          rateCacheRef.current.set(cacheKey, null);
          return null;
        }

        const data = await res.json().catch(() => null);
        const rate = Number(data?.rate);
        const normalizedRate = Number.isFinite(rate) && rate > 0 ? rate : null;
        rateCacheRef.current.set(cacheKey, normalizedRate);
        console.log(`[Handovers] Rate ${dateOnly} ${normalizedCurrency}: ${normalizedRate}`);
        return normalizedRate;
      } catch (e) {
        console.error(`[Handovers] Failed to fetch rate for ${dateOnly} ${normalizedCurrency}:`, e);
        rateCacheRef.current.set(cacheKey, null);
        return null;
      }
    },
    [fetchWithRetry]
  );

  // ── useTableFilters ───────────────────────────────────────────────────────
  const {
    filters,
    searchTerm,
    sortColumn,
    sortDirection,
    currentPage,
    pageSize,
    sortedData: sortedJobs,
    paginatedData: paginatedJobs,
    totalPages,
    getColumnValues,
    setSearchTerm,
    handleSort,
    setSortColumn,
    setSortDirection,
    setCurrentPage,
    handleFilterChange,
    clearFilters,
    activeFilterCount,
  } = useTableFilters<HandoverJob, ColumnKey>({
    data: jobs,
    columns,
    defaultSortColumn: 'jobName',
    defaultSortDirection: 'asc',
    filtersStorageKey: 'handovers-table:filters',
  });

  // ── Persist column config ─────────────────────────────────────────────────
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(columns));
    localStorage.setItem(`${STORAGE_KEY}-v`, STORAGE_VERSION);
  }, [columns]);

  // ── Resize mouse events ───────────────────────────────────────────────────
  useEffect(() => {
    if (!isResizing) {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      return;
    }
    const onMove = (e: MouseEvent) => {
      const diff = e.clientX - isResizing.startX;
      const newWidth = Math.max(60, isResizing.startWidth + diff);
      setColumns(cols =>
        cols.map(c => (c.key === isResizing.column ? { ...c, width: newWidth } : c)),
      );
    };
    const onUp = () => setIsResizing(null);
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    return () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    };
  }, [isResizing]);

  // Which projects have certificates not emitted yet (marks in the project list)
  const loadEmissionStatus = async () => {
    try {
      const res = await fetch('/api/handovers/projects-emission-status', { credentials: 'include' });
      if (!res.ok) {
        console.error('[Handovers] emission status not ok:', { status: res.status });
        return;
      }
      const payload = await res.json();
      const list: ProjectEmissionStatus[] = Array.isArray(payload?.projectStatuses) ? payload.projectStatuses : [];
      const map = new Map<string, ProjectEmissionStatus>();
      list.forEach((item) => {
        if (!item?.projectUuid) return;
        map.set(String(item.projectUuid), {
          projectUuid: String(item.projectUuid),
          certDatesWithoutEmission: Array.isArray(item.certDatesWithoutEmission)
            ? item.certDatesWithoutEmission.map((d: any) => String(d))
            : [],
          missingEmissionCount: Number(item.missingEmissionCount || 0),
          hasMissingEmissions: Boolean(item.hasMissingEmissions),
        });
      });
      setProjectEmissionStatusMap(map);
    } catch (error) {
      console.error('[Handovers] Failed to load emission status:', error);
    }
  };

  // ── Initial data fetch ────────────────────────────────────────────────────
  useEffect(() => {
    (async () => {
      try {
        const [projRes, brandRes, insiderRes] = await Promise.all([
          fetch('/api/projects-v2', { credentials: 'include' }),
          fetch('/api/brands', { credentials: 'include' }),
          fetch('/api/insider-selection', { cache: 'no-store', credentials: 'include' }),
          loadEmissionStatus(),
        ]);
        
        if (projRes.ok) {
          const data = await projRes.json();

          // Safely extract projects, with fallback if not an array
          const projectsArray = Array.isArray(data) ? data : (Array.isArray(data?.data) ? data.data : []);

          setProjects(
            projectsArray.map((p: any) => {
              return {
                projectUuid: p.project_uuid,
                projectIndex: p.project_index,
                projectName: p.project_name,
                currencyCode: p.currency ?? null,
              };
            }),
          );
        } else {
          console.error('[Handovers] projRes not ok:', { status: projRes.status });
          const text = await projRes.text();
          console.error('[Handovers] Response body:', text.substring(0, 500));
          setProjects([]); // Set empty array on error
        }
        
        if (brandRes.ok) setBrands(await brandRes.json());
        else console.error('[Handovers] brandRes not ok:', { status: brandRes.status });
        
        if (insiderRes.ok) {
          const data = await insiderRes.json();
          const selectedUuids: string[] = Array.isArray(data?.selectedUuids) ? data.selectedUuids : [];
          const options: any[] = Array.isArray(data?.options) ? data.options : [];
          const selectedInsiders: any[] = Array.isArray(data?.selectedInsiders) ? data.selectedInsiders : [];
          const list = (selectedInsiders.length > 0 ? selectedInsiders : options).map((i: any) => ({
            insiderUuid: i.insiderUuid,
            insiderName: i.insiderName,
          }));
          setSelectedInsiderUuids(selectedUuids);
          setInsidersList(list);
        } else {
          console.error('[Handovers] insiderRes not ok:', { status: insiderRes.status });
        }
      } catch (e) {
        console.error('Failed to fetch initial data:', e);
        console.error('[Handovers] Error details:', { message: e instanceof Error ? e.message : String(e) });
      } finally {
        setLoadingProjects(false);
      }
    })();
  }, []);

  // ── Jobs fetch ────────────────────────────────────────────────────────────
  // quiet = keep the rows on screen and swap in the new figures when they arrive
  const latestJobsFetchRef = useRef(0);
  const fetchJobs = async (projectUuid: string, projectCurrencyCode: string | null, quiet = false) => {
    const fetchId = ++latestJobsFetchRef.current;
    const superseded = () => fetchId !== latestJobsFetchRef.current;
    if (!projectUuid) {
      setJobs([]);
      setAttachmentCounts({});
      return;
    }
    if (!quiet) setLoadingJobs(true);
    try {
      const res = await fetch(`/api/jobs?projectUuid=${encodeURIComponent(projectUuid)}`, { credentials: 'include' });
      if (res.ok) {
        const data: any[] = await res.json();
        const jobUuids = data.map((j: any) => j.jobUuid).filter(Boolean);

        // Bulk-fetch lift cert info, attachment counts, distributions, and income payments in parallel
        const [countRes, liftRes, paymentsRes, distRes, emittedRes, lateRes] = await Promise.all([
          jobUuids.length > 0
            ? fetch(`/api/jobs/attachments?countsOnly=1&jobUuids=${encodeURIComponent(jobUuids.join(','))}`, { credentials: 'include' })
            : Promise.resolve(null),
          jobUuids.length > 0
            ? fetch(`/api/jobs/attachments?liftCertInfo=1&jobUuids=${encodeURIComponent(jobUuids.join(','))}`, { credentials: 'include' })
            : Promise.resolve(null),
          fetch(`/api/payments-report?projectUuid=${encodeURIComponent(projectUuid)}`, { credentials: 'include' }),
          fetch(`/api/payments-jobs?project_uuid=${encodeURIComponent(projectUuid)}`, { credentials: 'include' }),
          fetch(`/api/handovers/emit?projectUuid=${encodeURIComponent(projectUuid)}`, { credentials: 'include' }),
          fetch(`/api/handovers/undistributed?projectUuid=${encodeURIComponent(projectUuid)}`, { credentials: 'include' }),
        ]);
        // A failed part would show wrong figures: keep what is on screen
        if (quiet && [countRes, liftRes, paymentsRes, distRes, emittedRes, lateRes].some((part) => part && !part.ok)) return;
        const undistributed = await readUndistributed(lateRes);

        const countsMap: Record<string, number> = countRes?.ok ? (await countRes.json()).counts ?? {} : {};
        const liftCertMap: Record<string, { date: string | null; docNo: string | null }> = liftRes?.ok ? (await liftRes.json()).info ?? {} : {};
        console.log(`[Handovers] Lift cert info fetched:`, { liftCertOk: liftRes?.ok, mapSize: Object.keys(liftCertMap).length });

        let paymentsData: any[] = [];
        const incomePaymentIds = new Set<string>();
        if (paymentsRes.ok) {
          paymentsData = await paymentsRes.json();
          (Array.isArray(paymentsData) ? paymentsData : []).forEach((payment: any) => {
            if (payment?.financialCodeIsIncome && payment?.paymentId) {
              incomePaymentIds.add(String(payment.paymentId));
            }
          });
        }

        // Calculate Paid Nominal and Paid GEL: directly sum income distributions by job
        const distsByJob = new Map<string, HandoverGelDistribution[]>();
        const emissionStatusByJob = new Map<string, { hasEmitted: boolean; hasNonEmitted: boolean }>();

        // Lifts emitted before, also those without payments
        if (emittedRes.ok) {
          ((await emittedRes.json()).jobs ?? []).forEach((row: any) => {
            emissionStatusByJob.set(String(row.job_uuid), { hasEmitted: true, hasNonEmitted: false });
          });
        }

        let distributionsData: any[] = [];
        
        if (distRes.ok) {
          const distData = await distRes.json();
          distributionsData = Array.isArray(distData) ? distData : [];
          if (Array.isArray(distData)) {
            distData.forEach((dist: any) => {
              if (dist?.job_uuid) {
                const jobKey = String(dist.job_uuid);
                const current = emissionStatusByJob.get(jobKey) ?? {
                  hasEmitted: false,
                  hasNonEmitted: false,
                };
                if (dist?.emission_uuid) {
                  current.hasEmitted = true;
                } else {
                  current.hasNonEmitted = true;
                }
                emissionStatusByJob.set(jobKey, current);
              }

              // Only include distributions for income payments
              if (!dist?.payment_id || !incomePaymentIds.has(String(dist.payment_id))) return;
              if (!dist?.job_uuid) return;

              const jobKey = String(dist.job_uuid);
              const list = distsByJob.get(jobKey) ?? [];
              list.push(toGelDistribution(dist));
              distsByJob.set(jobKey, list);
            });
          }
        }

        const uniqueCertDates = Array.from(
          new Set(
            data
              .map((job: any) => liftCertMap[job.jobUuid]?.date ?? null)
              .filter((date: string | null): date is string => Boolean(date)),
          ),
        );

        if (superseded()) return;
        const rateByDate = new Map<string, number | null>();
        if (uniqueCertDates.length > 0) {
          if (!quiet) setRatesLoading(true);
          console.log(`[Handovers] Looking up rates for ${uniqueCertDates.length} unique cert dates, currency: ${projectCurrencyCode}`);
          await Promise.all(uniqueCertDates.map(async (date) => {
            const rate = await lookupNbgRate(date, projectCurrencyCode);
            rateByDate.set(date, rate);
            console.log(`[Handovers] Rate for ${date} (${projectCurrencyCode}): ${rate}`);
          }));
          if (superseded()) return;
          setRatesLoading(false);
        }

        setAttachmentCounts(countsMap);
        
        // ── Cache export data when jobs loaded ──────────────────────────────
        setExportCache({
          projectUuid,
          projectData: {
            projectName: projects.find(p => p.projectUuid === projectUuid)?.projectName ?? null,
            currencyCode: projectCurrencyCode,
            liftCertMap,
          },
          jobsData: data,
          paymentsData,
          distributionsData,
          rateCache: new Map(rateCacheRef.current),
          timestamp: Date.now(),
        });
        
        setJobs(
          withLatePayments(data.map((job, idx) => ({
            id: Number(job.id ?? 0),
            jobUuid: String(job.jobUuid ?? ''),
            jobName: String(job.jobName ?? ''),
            factoryNo: job.factoryNo ?? null,
            floors: job.floors ?? null,
            weight: job.weight ?? null,
            sellingPrice: job.sellingPrice != null ? Number(job.sellingPrice) : null,
            serviceState: job.serviceState ?? 'Active',
            isFf: Boolean(job.isFf),
            brandUuid: job.brandUuid ?? null,
            brandName: String(job.brandName ?? ''),
            jobIndex: String(job.jobDisplay ?? ''),
            projectUuid,
            projectIndex: '',
            projectName: '',
            bindingCount: 1,
            isActive: true,
            createdAt: '',
            updatedAt: '',
            insiderName: job.insiderName ?? null,
            certificateDate: null,
            liftCertDate: liftCertMap[job.jobUuid]?.date ?? null,
            liftCertDocNo: liftCertMap[job.jobUuid]?.docNo ?? null,
            ...(() => {
              const certDate = liftCertMap[job.jobUuid]?.date ?? null;
              const gel = computeHandoverGel({
                sellingPrice: job.sellingPrice != null ? Number(job.sellingPrice) : null,
                certDate,
                rate: certDate ? rateByDate.get(certDate) : null,
                distributions: distsByJob.get(String(job.jobUuid)) ?? [],
              });
              return {
                paidNominal: gel.paidNominal,
                paidPercent: gel.paidPercent,
                paidGel: gel.paidGel,
                debitNominal: gel.debitNominal,
                debitGel: gel.debitGel,
                totalGel: gel.totalGel,
              };
            })(),
            hasEmittedDistributions: emissionStatusByJob.get(String(job.jobUuid))?.hasEmitted ?? false,
            hasNonEmittedDistributions: emissionStatusByJob.get(String(job.jobUuid))?.hasNonEmitted ?? false,
            _rowKey: String(job.jobUuid ?? idx),
          })), undistributed),
        );
      } else if (!quiet && !superseded()) {
        setJobs([]);
        setAttachmentCounts({});
      }
    } catch (e) {
      console.error('Failed to fetch jobs:', e);
    } finally {
      if (!superseded()) {
        setLoadingJobs(false);
        setRatesLoading(false);
      }
    }
  };

  useEffect(() => {
    fetchJobs(selectedProjectUuid, selectedProject?.currencyCode ?? null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedProjectUuid, selectedProject?.currencyCode]);

  // After any change on the page: jobs, payments, distributions and the project list's
  // PENDING EMIT marks are read again in the background, without clearing the tables.
  const currentProjectRef = useRef<{ uuid: string; currencyCode: string | null }>({ uuid: '', currencyCode: null });
  currentProjectRef.current = { uuid: selectedProjectUuid, currencyCode: selectedProject?.currencyCode ?? null };
  const refreshAllTables = async () => {
    const { uuid, currencyCode } = currentProjectRef.current;
    if (!uuid) return;
    await Promise.all([
      fetchJobs(uuid, currencyCode, true),
      paymentsGridRef.current?.refreshData?.(),
      distributionsGridRef.current?.refreshData?.(),
      loadEmissionStatus(),
    ]);
  };

  useEffect(() => {
    // Reset selections when changing project or reloading jobs list
    setSelectedJobUuids(new Set());
  }, [selectedProjectUuid, jobs.length]);

  const projectOptions = useMemo(
    () => {
      const sortedProjects = [...projects].sort((a, b) => {
        const aMissing = projectEmissionStatusMap.get(a.projectUuid)?.hasMissingEmissions ? 1 : 0;
        const bMissing = projectEmissionStatusMap.get(b.projectUuid)?.hasMissingEmissions ? 1 : 0;
        if (aMissing !== bMissing) return bMissing - aMissing;
        return `${a.projectIndex} ${a.projectName}`.localeCompare(`${b.projectIndex} ${b.projectName}`);
      });

      return sortedProjects.map((p) => {
        const status = projectEmissionStatusMap.get(p.projectUuid);
        const hasMissing = Boolean(status?.hasMissingEmissions);
        const count = Number(status?.missingEmissionCount || 0);
        const baseLabel = `${p.projectIndex} — ${p.projectName}`;
        const warningLabel = hasMissing ? ` [${count} cert date${count === 1 ? '' : plS()} pending emit]` : '';

        return {
          value: p.projectUuid,
          label: baseLabel,
          displayLabel: `${hasMissing ? 'PENDING EMIT ' : ''}${baseLabel}${warningLabel}`,
          keywords: `${p.projectIndex} ${p.projectName} ${hasMissing ? 'pending emit missing emission cert date handover' : ''}`,
          itemClassName: hasMissing
            ? 'bg-red-50 text-red-900 hover:bg-red-100 data-[selected=true]:bg-red-100 data-[selected=true]:text-red-950'
            : undefined,
        };
      });
    },
    [projectEmissionStatusMap, projects],
  );

  // ── Column helpers ────────────────────────────────────────────────────────
  const toggleColumnVisibility = (key: ColumnKey) =>
    setColumns(cols => cols.map(c => (c.key === key ? { ...c, visible: !c.visible } : c)));

  // ── Drag handlers ─────────────────────────────────────────────────────────
  const handleDragStart = (e: React.DragEvent, key: ColumnKey) => {
    setDraggedColumn(key);
    e.dataTransfer.effectAllowed = 'move';
  };
  const handleDragOver = (e: React.DragEvent, key: ColumnKey) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (draggedColumn && draggedColumn !== key) setDragOverColumn(key);
  };
  const handleDragLeave = () => setDragOverColumn(null);
  const handleDrop = (e: React.DragEvent, targetKey: ColumnKey) => {
    e.preventDefault();
    if (!draggedColumn || draggedColumn === targetKey) {
      setDraggedColumn(null);
      setDragOverColumn(null);
      return;
    }
    const from = columns.findIndex(c => c.key === draggedColumn);
    const to = columns.findIndex(c => c.key === targetKey);
    if (from === -1 || to === -1) return;
    const next = [...columns];
    const [removed] = next.splice(from, 1);
    next.splice(to, 0, removed);
    setColumns(next);
    setDraggedColumn(null);
    setDragOverColumn(null);
  };
  const handleDragEnd = () => {
    setDraggedColumn(null);
    setDragOverColumn(null);
  };

  // ── Edit dialog ───────────────────────────────────────────────────────────
  const openEditDialog = (job: Job) => {
    setEditingJob(job);
    setFormData({
      projectUuid: selectedProjectUuid,
      projectUuids: [selectedProjectUuid],
      jobName: job.jobName,
      factoryNo: job.factoryNo ?? '',
      floors: job.floors ?? '',
      weight: job.weight ?? '',
      sellingPrice: job.sellingPrice ?? '',
      isFf: job.isFf,
      brandUuid: job.brandUuid ?? '',
      insiderUuid: isInsiderFixed ? (fixedInsider?.insiderUuid ?? '') : '',
    });
    setIsEditDialogOpen(true);
  };

  const handleEdit = async () => {
    if (!editingJob) return;
    try {
      const res = await fetch('/api/jobs', { credentials: 'include',
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingJob.id,
          projectUuids:
            formData.projectUuids.length > 0 ? formData.projectUuids : [selectedProjectUuid],
          jobName: formData.jobName,
          factoryNo: String(formData.factoryNo).trim() || null,
          floors: formData.floors === '' ? null : Number(formData.floors),
          weight: formData.weight === '' ? null : Number(formData.weight),
          sellingPrice: formData.sellingPrice === '' ? null : Number(formData.sellingPrice),
          isFf: formData.isFf,
          brandUuid: formData.brandUuid || null,
          insiderUuid: formData.insiderUuid || null,
        }),
      });
      if (res.ok) {
        setIsEditDialogOpen(false);
        setEditingJob(null);
        void refreshAllTables();
      }
    } catch (e) {
      console.error('Failed to update job:', e);
    }
  };

  // ── Cell renderer ─────────────────────────────────────────────────────────
  const renderCell = (job: HandoverJob, col: ColumnConfig) => {
    switch (col.key) {
      case 'liftCertDate':
        if (!job.liftCertDate) return <span className="text-muted-foreground text-sm">—</span>;
        const d = new Date(job.liftCertDate);
        const formatted = `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
        return <span className="text-sm">{formatted}</span>;
      case 'paidNominal':
        return <span>{formatMoney(job.paidNominal)}</span>;
      case 'paidPercent':
        return job.paidPercent == null
          ? <span className="text-muted-foreground text-sm">—</span>
          : <span className={isJobOverpaid(job) ? 'text-red-600 font-medium' : undefined}>{job.paidPercent.toFixed(6)}%</span>;
      case 'paidGel':
        return <span>{formatMoney(job.paidGel)}</span>;
      case 'debitNominal':
        return job.lateCovered ? (
          <span
            className="underline decoration-dotted underline-offset-2"
            title={lt('Includes {v0} received after the certificate date and not distributed to the lifts yet', { v0: formatMoney(job.lateCovered) })}
          >
            {formatMoney(job.debitNominal)}
          </span>
        ) : (
          <span>{formatMoney(job.debitNominal)}</span>
        );
      case 'debitGel':
        if (!job.liftCertDate || job.debitGel == null) {
          return <span className="text-muted-foreground text-sm">—</span>;
        }
        return <span>{formatMoney(job.debitGel)}</span>;
      case 'totalGel':
        if (!job.liftCertDate || job.totalGel == null) {
          return <span className="text-muted-foreground text-sm">—</span>;
        }
        return <span>{formatMoney(job.totalGel)}</span>;
      case 'liftCertDocNo':
        return job.liftCertDocNo ? (
          <span className="text-sm font-mono">{job.liftCertDocNo}</span>
        ) : (
          <span className="text-muted-foreground text-sm">—</span>
        );
      case 'isFf':
        return (
          <Badge variant={job.isFf ? 'default' : 'secondary'}>
            {job.isFf ? 'FF' : 'NOT FF'}
          </Badge>
        );
      case 'floors':
        return <span>{job.floors == null ? '—' : lt('{v0} Floors', { v0: job.floors })}</span>;
      case 'weight':
        return <span>{job.weight == null ? '—' : `${job.weight} kg`}</span>;
      case 'sellingPrice':
        return (
          <span>{job.sellingPrice == null ? '—' : formatMoney(job.sellingPrice)}</span>
        );
      case 'factoryNo':
        return <span className="font-mono text-sm">{job.factoryNo ?? '—'}</span>;
      default:
        return <span className="text-sm">{String((job as any)[col.key] ?? '—')}</span>;
    }
  };

  // ── Global XLSX Export ─────────────────────────────────────────────────────
  const handleGlobalExport = useCallback(async () => {
    // Export 3 sheets: Jobs, Income Payments, Job Distributions (NO Placeholders for now)
    const sheets: any[] = [];

    console.log('[Export] === Starting Global Export ===');
    console.log('[Export] paymentsGridRef.current:', !!paymentsGridRef.current);
    console.log('[Export] distributionsGridRef.current:', !!distributionsGridRef.current);

    // Sheet 1: Jobs Table
    const jobsSheetRows = sortedJobs.map(job => ({
      jobName: job.jobName || '',
      factoryNo: job.factoryNo || '',
      brandName: job.brandName || '',
      floors: job.floors ?? '',
      weight: job.weight ?? '',
      sellingPrice: job.sellingPrice ?? 0,
      paidNominal: job.paidNominal ?? 0,
      paidPercent: job.paidPercent ?? 0,
      paidGel: job.paidGel ?? 0,
      debitNominal: job.debitNominal ?? 0,
      debitGel: job.debitGel ?? 0,
      totalGel: job.totalGel ?? 0,
      isFf: job.isFf ? 'FF' : 'NOT FF',
      liftCertDate: job.liftCertDate ? job.liftCertDate.split('T')[0] : '',
      liftCertDocNo: job.liftCertDocNo || '',
    }));

    sheets.push({
      name: 'Jobs',
      rows: jobsSheetRows,
      columns: [
        { key: 'jobName', label: 'Job Name', visible: true },
        { key: 'factoryNo', label: 'Factory No', visible: true },
        { key: 'brandName', label: 'Brand Name', visible: true },
        { key: 'floors', label: 'Floors', visible: true },
        { key: 'weight', label: 'Weight (kg)', visible: true },
        { key: 'sellingPrice', label: 'Selling Price', visible: true, format: 'currency' },
        { key: 'paidNominal', label: 'Paid Nominal', visible: true, format: 'currency' },
        { key: 'paidPercent', label: 'Paid %', visible: true, format: 'percent', decimals: 6 },
        { key: 'paidGel', label: 'Paid GEL', visible: true, format: 'currency' },
        { key: 'debitNominal', label: 'Debit Nominal', visible: true, format: 'currency' },
        { key: 'debitGel', label: 'Debit GEL', visible: true, format: 'currency' },
        { key: 'totalGel', label: 'Total GEL', visible: true, format: 'currency' },
        { key: 'isFf', label: 'Type', visible: true },
        { key: 'liftCertDate', label: 'Lift Cert Date', visible: true, format: 'date' },
        { key: 'liftCertDocNo', label: 'Lift Cert Doc No', visible: true },
      ],
    });

    console.log('[Export] Sheet 0 (Jobs):', sheets[0].name, sheets[0].rows.length, 'rows');

    // Sheet 2: Income Payments
    const paymentsData = paymentsGridRef.current?.getExportData?.();
    console.log('[Export] paymentsData from ref:', {
      exists: !!paymentsData,
      sheetName: paymentsData?.sheetName,
      rowCount: paymentsData?.rows?.length,
      colCount: paymentsData?.columns?.length,
      firstColKeys: paymentsData?.columns?.slice(0, 3).map((c: any) => c.key),
    });

    if (paymentsData && Array.isArray(paymentsData.rows) && paymentsData.rows.length > 0) {
      sheets.push({
        name: 'Income Payments',
        rows: paymentsData.rows,
        columns: paymentsData.columns,
      });
      console.log('[Export] Sheet 1 (Income Payments) added:', sheets[1].name);
    } else {
      console.warn('[Export] paymentsData missing, empty, or invalid');
    }

    // Sheet 3: Job Distributions
    const distributionsData = distributionsGridRef.current?.getExportData?.();
    console.log('[Export] distributionsData from ref:', {
      exists: !!distributionsData,
      sheetName: distributionsData?.sheetName,
      rowCount: distributionsData?.rows?.length,
      colCount: distributionsData?.columns?.length,
      firstColKeys: distributionsData?.columns?.slice(0, 3).map((c: any) => c.key),
    });

    if (distributionsData && Array.isArray(distributionsData.rows) && distributionsData.rows.length > 0) {
      sheets.push({
        name: 'Job Distributions',
        rows: distributionsData.rows,
        columns: distributionsData.columns,
      });
      console.log('[Export] Sheet 2 (Job Distributions) added:', sheets[2].name);
    } else {
      console.warn('[Export] distributionsData missing, empty, or invalid');
    }

    // Add Placeholders sheet with placeholder names in column A and values from database in column B
    const placeholderNames = [
      'Project_Department',
      'Handover_Date',
      'Project_Counteragent_Entity_Type',
      'Project_Counteragent_Name',
      'Project_Counteragent_Director_Genitive',
      'Project_Counteragent_Director',
      'Project_Counteragent_Address_Line_1',
      'Project_Counteragent_Address_Line_2',
      'Project_Counteragent_ID',
      'Project_Address',
      'Project_Insider_Entity_Type',
      'Project_Insider_Name',
      'Project_Insider_ID',
      'Project_Insider_Address_Line1',
      'Project_Insider_Address_Line2',
      'Project_Insider_Director_Genitive',
      'Project_Insider_Director_Normative',
      'Contract_Date',
      'Project_Currency',
    ];

    let placeholderValues: (string | null | undefined)[] = placeholderNames.map(() => '');

    // Fetch placeholder values from database if project is selected
    if (selectedProjectUuid) {
      try {
        // Fetch project data (now includes counteragent and insider fields from API JOIN)
        const projectRes = await fetch(`/api/projects?uuid=${encodeURIComponent(selectedProjectUuid)}`, {
          credentials: 'include',
        });
        
        console.log('[Placeholders] Project fetch status:', projectRes.status);
        
        if (projectRes.ok) {
          const projects = await projectRes.json();
          const project = Array.isArray(projects) ? projects[0] : projects;

          console.log('[Placeholders] Project data received:', {
            has_project: !!project,
            department: project?.department,
            address: project?.address,
            date: project?.date,
            counteragent_name: project?.name,
            insider_name: project?.insider_name_field,
          });

          if (project) {
            // Map values from project response
            // API now returns counteragent and insider fields from LEFT JOINs
            placeholderValues = [
              project.department || '',
              project.date ? new Date(project.date).toISOString().split('T')[0] : '',
              project.entity_type || '', // Counteragent entity_type from JOIN
              project.name || '', // Counteragent name from JOIN
              toGenitiveCase(project.director) || '', // Counteragent director from JOIN (genitive form)
              project.director || '', // Counteragent director from JOIN (normative)
              project.address_line_1 || '', // Counteragent address from JOIN
              project.address_line_2 || '', // Counteragent address from JOIN
              project.identification_number || '', // Counteragent ID from JOIN
              project.address || '', // Direct project field
              project.insider_entity_type || '', // Insider entity_type from JOIN
              project.insider_name_field || '', // Insider name from JOIN
              project.insider_identification_number || '', // Insider ID from JOIN
              project.insider_address_line_1 || '', // Insider address from JOIN
              project.insider_address_line_2 || '', // Insider address from JOIN
              toGenitiveCase(project.insider_director) || '', // Insider director from JOIN (genitive)
              project.insider_director || '', // Insider director from JOIN (normative)
              project.date ? new Date(project.date).toISOString().split('T')[0] : '', // Contract date
              project.currency || '', // Currency code from JOIN
            ];

            console.log('[Placeholders] Values mapped:', placeholderValues.slice(0, 5));
          }
        } else {
          console.warn('[Placeholders] Project API returned status:', projectRes.status);
        }
      } catch (error) {
        console.error('[Placeholders] Error fetching project data:', error);
      }
    }

    sheets.push({
      name: 'Placeholders',
      rows: placeholderNames.map((name, idx) => ({
        placeholder_name: name,
        placeholder_value: placeholderValues[idx] || '',
        _format_placeholder_value: (idx === 1 || idx === 17) ? 'date' : undefined, // Handover_Date (idx 1) and Contract_Date (idx 17)
      })),
      columns: [
        { key: 'placeholder_name', label: 'Placeholder Name', visible: true },
        { key: 'placeholder_value', label: 'Value', visible: true },
      ],
    });
    sheets.push({
      name: 'Handover',
      rows: [],
      columns: [],
    });

    // Export to XLSX (5 sheets: Jobs, Income Payments, Job Distributions, Placeholders, Handover)
    console.log('[Export] Final sheet count:', sheets.length);
    console.log('[Export] Sheet names:', sheets.map(s => s.name));
    
    if (sheets.length > 0) {
      const today = new Date().toISOString().split('T')[0];
      const projectName = selectedProject?.projectIndex || 'Handovers';
      const fileName = `handovers-${projectName}-${today}.xlsx`;
      console.log('[Export] Exporting XLSX with fileName:', fileName);
      exportMultiSheetsToXlsx({ sheets, fileName });
    } else {
      console.error('[Export] No sheets available for export!');
    }
  }, [sortedJobs, selectedProject, selectedProjectUuid]);

  // ── Email template (copied as formatted text and tables, to paste into Outlook) ──
  const [copyingEmail, setCopyingEmail] = useState<'idle' | 'busy' | 'copied'>('idle');
  const handleCopyEmailTemplate = useCallback(async () => {
    if (!selectedProjectUuid) return;
    // All lifts of the project, not only the rows shown: a filtered table must not send a part of the picture
    if (!jobs.some((j) => String(j.liftCertDocNo ?? '').trim())) {
      void appAlert(lt('No lift of this project has a certificate number yet, so there is nothing to put in the email.'));
      return;
    }
    const distributions = distributionsGridRef.current?.getEmailDistributions() ?? null;
    const rateMissing = jobs.some((j) => String(j.liftCertDocNo ?? '').trim() && j.sellingPrice != null && j.totalGel == null);
    if (!distributions || rateMissing) {
      void appAlert(lt('The payments or exchange rates are not loaded yet. Try again in a moment, or refresh the page.'));
      return;
    }
    setCopyingEmail('busy');
    try {
      const res = await fetch(`/api/projects?uuid=${encodeURIComponent(selectedProjectUuid)}`, { credentials: 'include' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const payload = await res.json();
      const project = Array.isArray(payload) ? payload[0] : payload;
      const { html, text } = buildEmailTemplate({
        contractDate: project?.date ? new Date(project.date).toISOString().split('T')[0] : null,
        currency: project?.currency || selectedProject?.currencyCode || '',
        distributions,
        jobs: jobs.map((j) => ({
          jobUuid: j.jobUuid,
          jobName: j.jobName || '',
          factoryNo: j.factoryNo || null,
          brandName: j.brandName || null,
          floors: j.floors ?? null,
          sellingPrice: Number(j.sellingPrice ?? 0),
          paidNominal: j.paidNominal ?? 0,
          paidGel: j.paidGel ?? 0,
          paidPercent: j.paidPercent ?? 0,
          debitNominal: j.debitNominal ?? 0,
          totalGel: j.totalGel ?? 0,
          certDate: j.liftCertDate ?? null,
          certDocNo: j.liftCertDocNo || null,
        })),
      });
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([text], { type: 'text/plain' }),
        }),
      ]);
      setCopyingEmail('copied');
      setTimeout(() => setCopyingEmail('idle'), 2500);
    } catch (error) {
      setCopyingEmail('idle');
      void appAlert(lt('The email was not copied: {v0}', { v0: error instanceof Error ? error.message : String(error) }));
    }
  }, [jobs, selectedProject, selectedProjectUuid]);

  // ── Full Template Export ───────────────────────────────────────────────────
  const handleTemplateExport = useCallback(async () => {
    if (!selectedProjectUuid || !selectedProject) {
      console.error('[Template Export] No project selected');
      return;
    }

    try {
      console.log('[Template Export] Starting template export for project:', selectedProjectUuid);
      
      const today = new Date().toISOString().split('T')[0];
      const projectName = selectedProject?.projectIndex || 'Handovers';
      const fileName = `handover-template-${projectName}-${today}.xlsx`;
      
      // Call the template export API
      const response = await fetch('/api/export/handover-template', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ projectUuid: selectedProjectUuid, fileName }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        console.error('[Template Export] API error:', errorData);
        alert(lt('Export failed: {v0}', { v0: errorData.error || 'Unknown error' }));
        return;
      }

      // Download the file
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      
      console.log('[Template Export] Downloaded:', fileName);
    } catch (error) {
      console.error('[Template Export] Error:', error);
      alert(lt('Export failed: ') + (error instanceof Error ? error.message : lt('Unknown error')));
    }
  }, [selectedProjectUuid, selectedProject]);

  // ── Single-table exports ───────────────────────────────────────────────────
  const handleExportJobsTable = useCallback(() => {
    if (sortedJobs.length === 0) return;

    const rows = sortedJobs.map(job => ({
      jobName: job.jobName || '',
      factoryNo: job.factoryNo || '',
      brandName: job.brandName || '',
      floors: job.floors ?? '',
      weight: job.weight ?? '',
      sellingPrice: job.sellingPrice ?? 0,
      paidNominal: job.paidNominal ?? 0,
      paidPercent: job.paidPercent ?? 0,
      paidGel: job.paidGel ?? 0,
      debitNominal: job.debitNominal ?? 0,
      debitGel: job.debitGel ?? 0,
      totalGel: job.totalGel ?? 0,
      isFf: job.isFf ? 'FF' : 'NOT FF',
      liftCertDate: job.liftCertDate ? job.liftCertDate.split('T')[0] : '',
      liftCertDocNo: job.liftCertDocNo || '',
    }));

    const today = new Date().toISOString().split('T')[0];
    const projectName = selectedProject?.projectIndex || 'Handovers';
    const fileName = `handovers-${projectName}-jobs-${today}.xlsx`;

    exportRowsToXlsx({
      rows,
      fileName,
      sheetName: 'Jobs',
      columns: [
        { key: 'jobName', label: 'Job Name', visible: true },
        { key: 'factoryNo', label: 'Factory No', visible: true },
        { key: 'brandName', label: 'Brand Name', visible: true },
        { key: 'floors', label: 'Floors', visible: true, format: 'number' },
        { key: 'weight', label: 'Weight (kg)', visible: true, format: 'number' },
        { key: 'sellingPrice', label: 'Selling Price', visible: true, format: 'currency' },
        { key: 'paidNominal', label: 'Paid Nominal', visible: true, format: 'currency' },
        { key: 'paidPercent', label: 'Paid %', visible: true, format: 'percent', decimals: 6 },
        { key: 'paidGel', label: 'Paid GEL', visible: true, format: 'currency' },
        { key: 'debitNominal', label: 'Debit Nominal', visible: true, format: 'currency' },
        { key: 'debitGel', label: 'Debit GEL', visible: true, format: 'currency' },
        { key: 'totalGel', label: 'Total GEL', visible: true, format: 'currency' },
        { key: 'isFf', label: 'Type', visible: true },
        { key: 'liftCertDate', label: 'Lift Cert Date', visible: true, format: 'date' },
        { key: 'liftCertDocNo', label: 'Lift Cert Doc No', visible: true },
      ],
    });
  }, [selectedProject, sortedJobs]);

  const handleExportIncomePaymentsTable = useCallback(() => {
    const payload = paymentsGridRef.current?.getExportData?.();
    if (!payload || !Array.isArray(payload.rows) || payload.rows.length === 0) return;

    const today = new Date().toISOString().split('T')[0];
    const projectName = selectedProject?.projectIndex || 'Handovers';
    const fileName = `handovers-${projectName}-income-payments-${today}.xlsx`;

    exportRowsToXlsx({
      rows: payload.rows,
      columns: payload.columns,
      fileName,
      sheetName: payload.sheetName || 'Income Payments',
    });
  }, [selectedProject]);

  const handleExportJobDistributionsTable = useCallback(() => {
    const payload = distributionsGridRef.current?.getExportData?.();
    if (!payload || !Array.isArray(payload.rows) || payload.rows.length === 0) return;

    const today = new Date().toISOString().split('T')[0];
    const projectName = selectedProject?.projectIndex || 'Handovers';
    const fileName = `handovers-${projectName}-job-distributions-${today}.xlsx`;

    exportRowsToXlsx({
      rows: payload.rows,
      columns: payload.columns,
      fileName,
      sheetName: payload.sheetName || 'Job Distributions',
    });
  }, [selectedProject]);

  const handleDownloadDocAttachmentsZip = useCallback(async () => {
    if (!selectedProjectUuid || downloadingDocAttachments) return;

    setDownloadingDocAttachments(true);
    try {
      const response = await fetch('/api/export/handover-job-doc-attachments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ projectUuid: selectedProjectUuid }),
      });

      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        alert(lt('Attachment archive download failed: {v0}', { v0: err?.error || response.statusText }));
        return;
      }

      const disposition = response.headers.get('content-disposition') || '';
      const match = disposition.match(/filename="([^"]+)"/i);
      const fileName = match?.[1] || `handover-doc-attachments-${new Date().toISOString().split('T')[0]}.zip`;

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = fileName;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error('[Handovers] Failed to download Doc. No attachments ZIP:', error);
      alert(lt('Attachment archive download failed. Please try again.'));
    } finally {
      setDownloadingDocAttachments(false);
    }
  }, [downloadingDocAttachments, selectedProjectUuid]);

  const handleEmitHandover = useCallback(async () => {
    if (!selectedProjectUuid || emittingHandover) return;

    const selectedJobs = sortedJobs.filter((job) => selectedJobUuids.has(job.jobUuid));
    const overpaidSelected = selectedJobs.filter((job) => isJobOverpaid(job));
    if (overpaidSelected.length > 0) {
      alert(
        lt('Cannot emit: these lifts are paid more than their selling price (Paid % over 100). Correct their job distributions first: {v0}', {
          v0: overpaidSelected.map((job) => `${job.jobName} (${(job.paidPercent ?? 0).toFixed(6)}%)`).join(', '),
        }),
      );
      return;
    }
    if (selectedJobs.length === 0) {
      alert(lt('Select at least one job row using the checkbox column before emitting handover.'));
      return;
    }

    const selectedDates = Array.from(
      new Set(
        selectedJobs
          .map((job) => toDateKey(job.liftCertDate ?? null))
          .filter((date): date is string => Boolean(date)),
      ),
    ).sort((a, b) => a.localeCompare(b));

    if (selectedDates.length === 0) {
      alert(lt('Selected job(s) have no Cert. Date. Please select rows with non-empty Cert. Date.'));
      return;
    }

    const selectedJobUuidsArray = selectedJobs.map((job) => job.jobUuid);

    const confirmed = window.confirm(
      selectedDates.length > 1
        ? lt('Emit handover for {v0} selected jobs across {v1} cert dates? This will lock non-emitted distributions for those selected jobs/dates.', { v0: selectedJobs.length, v1: selectedDates.length })
        : lt('Emit handover for {v0} selected jobs on cert date {v1}? This will lock non-emitted distributions for those selected jobs/dates.', { v0: selectedJobs.length, v1: selectedDates[0] }),
    );
    if (!confirmed) return;

    setEmittingHandover(true);
    try {
      const response = await fetch('/api/handovers/emit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          projectUuid: selectedProjectUuid,
          jobUuids: selectedJobUuidsArray,
          certDates: selectedDates,
          certDate: selectedDates[0],
        }),
      });

      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        alert(lt('Emit failed: {v0}', { v0: payload?.error || response.statusText }));
        return;
      }

      const emittedCount = Number(payload?.emitted_count ?? 0);
      alert(
        selectedDates.length > 1
          ? lt('Handover emitted successfully for {v0} jobs across {v1} dates. Locked distributions: {v2}.', { v0: selectedJobs.length, v1: selectedDates.length, v2: emittedCount })
          : lt('Handover emitted successfully for {v0} jobs on {v1}. Locked distributions: {v2}.', { v0: selectedJobs.length, v1: selectedDates[0], v2: emittedCount }),
      );

      setSelectedJobUuids(new Set());
      void refreshAllTables();
    } catch (error) {
      console.error('[Handovers] Failed to emit handover:', error);
      alert(lt('Emit failed. Please try again.'));
    } finally {
      setEmittingHandover(false);
    }
  }, [
    emittingHandover,
    refreshAllTables,
    isJobOverpaid,
    selectedJobUuids,
    selectedProjectUuid,
    sortedJobs,
  ]);

  const printDateOptions = useMemo<PrintDateOption[]>(() => {
    const byDate = new Map<string, PrintDateOption>();
    sortedJobs.forEach((job) => {
      if (!job.liftCertDate) return;
      const dateKey = String(job.liftCertDate).split('T')[0];
      if (!dateKey) return;

      const current = byDate.get(dateKey) || {
        value: dateKey,
        jobCount: 0,
        nominal: 0,
        gel: 0,
        gelCount: 0,
      };

      current.jobCount += 1;
      current.nominal += Number(job.sellingPrice || 0);
      if (job.totalGel != null) {
        current.gel += Number(job.totalGel);
        current.gelCount += 1;
      }

      byDate.set(dateKey, current);
    });

    return Array.from(byDate.values()).sort((a, b) => a.value.localeCompare(b.value));
  }, [sortedJobs]);

  useEffect(() => {
    if (!isPrintExportDialogOpen) return;
    if (selectedPrintCertDate) return;
    if (printDateOptions.length === 0) return;
    const first = printDateOptions[0].value;
    setSelectedPrintCertDate(first);
    setSelectedPrintCertDates(new Set([first]));
  }, [isPrintExportDialogOpen, printDateOptions, selectedPrintCertDate]);

  const handleOpenPrintExportDialog = useCallback(() => {
    if (!selectedProjectUuid) return;
    if (printDateOptions.length === 0) {
      alert(lt('No certificate dates found in current jobs list.'));
      return;
    }
    const first = printDateOptions[0].value;
    setSelectedPrintCertDate((prev) => prev || first);
    setSelectedPrintCertDates((prev) => (prev.size > 0 ? prev : new Set([first])));
    setIsPrintExportDialogOpen(true);
  }, [printDateOptions, selectedProjectUuid]);

  const togglePrintDate = useCallback((date: string, checked: boolean) => {
    setSelectedPrintCertDates((prev) => {
      const next = new Set(prev);
      if (checked) {
        next.add(date);
      } else {
        next.delete(date);
      }
      return next;
    });
  }, []);

  const handleDownloadPrintableForm = useCallback(async (format: PrintDownloadFormat) => {
    const selectedDates = Array.from(selectedPrintCertDates).sort((a, b) => a.localeCompare(b));
    if (!selectedProjectUuid || selectedDates.length === 0 || downloadingPrintableFormat) return;

    setDownloadingPrintableFormat(format);
    try {
      const response = await fetch('/api/export/handover-print-form', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          projectUuid: selectedProjectUuid,
          certDate: selectedDates[0],
          certDates: selectedDates,
          zip: selectedDates.length > 1,
          format,
        }),
      });

      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        if (response.status === 409 && err?.code === 'ACT_FIELDS_MISSING' && Array.isArray(err.missingFields)) {
          setActFieldValues({});
          setActFieldsError(null);
          setActFieldsPrompt({
            format,
            missingFields: err.missingFields,
            customerName: err.customerName ?? null,
            insiderName: err.insiderName ?? null,
          });
          return;
        }
        alert(lt('Printable form download failed: {v0}', { v0: err?.error || response.statusText }));
        return;
      }

      const disposition = response.headers.get('content-disposition') || '';
      const utfMatch = disposition.match(/filename\*=UTF-8''([^;]+)/i);
      const plainMatch = disposition.match(/filename="?([^";]+)"?/i);
      const fallbackName = selectedDates.length > 1
        ? `handover-print-${new Date().toISOString().split('T')[0]}-${format}.zip`
        : `handover-print-${selectedDates[0]}.${format}`;
      const fileName = utfMatch?.[1]
        ? decodeURIComponent(utfMatch[1])
        : (plainMatch?.[1] || fallbackName);

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = fileName;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);

      setIsPrintExportDialogOpen(false);
    } catch (error) {
      console.error('[Handovers] Failed to download printable form:', error);
      alert(lt('Printable form download failed. Please try again.'));
    } finally {
      setDownloadingPrintableFormat(null);
    }
  }, [downloadingPrintableFormat, selectedPrintCertDates, selectedProjectUuid]);

  const handleSaveActFields = useCallback(async () => {
    if (!actFieldsPrompt || !selectedProjectUuid) return;
    const values: Record<string, string> = {};
    for (const key of actFieldsPrompt.missingFields) {
      const value = (actFieldValues[key] || '').trim();
      if (!value) {
        setActFieldsError(t('handoverAct.fillAll'));
        return;
      }
      values[key] = value;
    }
    setSavingActFields(true);
    setActFieldsError(null);
    try {
      const response = await fetch('/api/handovers/act-fields', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ projectUuid: selectedProjectUuid, values }),
      });
      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        setActFieldsError(err?.error || response.statusText);
        return;
      }
      const format = actFieldsPrompt.format;
      setActFieldsPrompt(null);
      await handleDownloadPrintableForm(format);
    } catch (error) {
      setActFieldsError(String((error as Error)?.message || error));
    } finally {
      setSavingActFields(false);
    }
  }, [actFieldValues, actFieldsPrompt, handleDownloadPrintableForm, selectedProjectUuid, t]);

  const handleOpenPrintPreview = useCallback(() => {
    if (!selectedProjectUuid) return;
    const printUrl = `/handovers/print?projectUuid=${encodeURIComponent(selectedProjectUuid)}`;
    window.open(printUrl, '_blank', 'noopener,noreferrer');
  }, [selectedProjectUuid]);

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="w-full p-6 space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold">{t('nav./handovers')}</h1>
        <p className="text-sm text-muted-foreground mt-1">
          {t('handovers.intro')}
        </p>
      </div>

      {/* Project selector */}
      <div className="space-y-1">
        <label className="text-sm font-medium">{t('handovers.project')}</label>
        <div className="flex items-center gap-3">
          <div className="max-w-xl flex-1">
            <Combobox
              options={projectOptions}
              value={selectedProjectUuid}
              onValueChange={(uuid) => {
                setSelectedProjectUuid(uuid);
                if (typeof window !== 'undefined') {
                  if (uuid) localStorage.setItem('handovers-last-project', uuid);
                  else localStorage.removeItem('handovers-last-project');
                }
              }}
              placeholder={loadingProjects ? t('handovers.loadingProjects') : t('handovers.selectProject')}
              searchPlaceholder={lt('Search projects…')}
              emptyText={lt('No project found.')}
            />
          </div>
          {selectedProjectUuid && (
            <ProjectAttachments
              projectUuid={selectedProjectUuid}
              projectName={projects.find(p => p.projectUuid === selectedProjectUuid)?.projectName ?? null}
              lazyLoad={false}
              onChanged={() => void refreshAllTables()}
            />
          )}
        </div>
      </div>

      {/* Jobs grid — only shown when a project is selected */}
      {selectedProjectUuid && (
        <div className="space-y-3">
          {/* Toolbar */}
          <div className="flex items-center gap-3 flex-wrap">
            <div className="relative flex-1 min-w-[200px] max-w-xs">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder={t('handovers.searchJobs')}
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                className="pl-10"
              />
            </div>

            <ClearFiltersButton
              activeCount={activeFilterCount + (searchTerm.trim() ? 1 : 0)}
              onClear={() => {
                clearFilters();
                setSearchTerm('');
              }}
            />

            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm">
                  <Settings className="h-4 w-4 mr-2" />
                  <T k="toolbar.columns" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-52">
                <div className="space-y-2">
                  <h4 className="font-medium text-sm">{lt('Toggle Columns')}</h4>
                  {columns.map(col => (
                    <div key={col.key} className="flex items-center space-x-2">
                      <Checkbox
                        id={`hcol-${col.key}`}
                        checked={col.visible}
                        onCheckedChange={() => toggleColumnVisibility(col.key)}
                      />
                      <Label htmlFor={`hcol-${col.key}`} className="text-sm cursor-pointer">
                        <ColumnName label={col.label} />
                      </Label>
                    </div>
                  ))}
                </div>
              </PopoverContent>
            </Popover>

            <Button
              variant="outline"
              size="sm"
              onClick={() => fetchJobs(selectedProjectUuid, selectedProject?.currencyCode ?? null)}
              disabled={loadingJobs}
              title={lt('Refresh jobs')}
            >
              <RefreshCw className={`h-4 w-4 ${loadingJobs ? 'animate-spin' : ''}`} />
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={handleEmitHandover}
              disabled={!selectedProjectUuid || selectedJobUuids.size === 0 || emittingHandover}
              title={
                !selectedProjectUuid
                  ? t('handovers.selectProjectFirst')
                  : selectedJobUuids.size === 0
                  ? lt('Select job checkbox(es) first')
                  : lt('Lock non-emitted distributions for selected jobs/cert dates')
              }
            >
              {emittingHandover ? t('handovers.emitting') : t('handovers.emit')}
            </Button>

            <span className="text-sm text-muted-foreground">
              {t('handovers.selectedJobs', { n: selectedJobUuids.size })}
            </span>

            {/* Export All - Multi-sheet XLSX */}
            <Button
              variant="default"
              size="sm"
              onClick={handleGlobalExport}
              title={!isTableFullyLoaded || sortedJobs.length === 0 ? lt('Loading all tables including rates...') : lt('Export all 3 grids (Jobs, Income Payments, Distributions) to separate sheets in one XLSX file')}
              disabled={!isTableFullyLoaded || sortedJobs.length === 0}
              className="font-semibold"
            >
              <Download className="h-4 w-4 mr-2" />
              {t('handovers.exportAll')}
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={handleCopyEmailTemplate}
              title={lt('Copy the email for the customer (text and tables) and paste it into Outlook')}
              disabled={!isTableFullyLoaded || jobs.length === 0 || copyingEmail === 'busy'}
            >
              {copyingEmail === 'copied' ? <Check className="h-4 w-4 mr-2" /> : <Mail className="h-4 w-4 mr-2" />}
              {copyingEmail === 'copied' ? lt('Copied') : lt('Copy email template')}
            </Button>

            {/* Individual exports */}
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  title={lt('Export individual grids')}
                >
                  <Download className="h-4 w-4 mr-2" />
                  {t('handovers.moreExports')}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-56 p-3">
                <div className="space-y-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={handleTemplateExport}
                    title={lt('Export using Handover template with formulas and formatting (Handover sheet + Placeholders + Jobs + Income Payments + Job Distributions)')}
                    disabled={!selectedProjectUuid || sortedJobs.length === 0}
                    className="w-full justify-start"
                  >
                    <Download className="h-4 w-4 mr-2" />
                    {t('handovers.fullTemplate')}
                  </Button>

                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={handleOpenPrintExportDialog}
                    title={lt('Choose certificate date and download printable form in DOCX or PDF')}
                    disabled={!selectedProjectUuid}
                    className="w-full justify-start"
                  >
                    <Download className="h-4 w-4 mr-2" />
                    {t('handovers.printableForm')}
                  </Button>

                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={handleOpenPrintPreview}
                    title={lt('Open app-side print preview')}
                    disabled={!selectedProjectUuid}
                    className="w-full justify-start"
                  >
                    <Download className="h-4 w-4 mr-2" />
                    {t('handovers.printPreview')}
                  </Button>

                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={handleDownloadDocAttachmentsZip}
                    title={lt('Download all attachments referenced by Jobs Doc. No in one ZIP')}
                    disabled={!selectedProjectUuid || sortedJobs.length === 0 || downloadingDocAttachments}
                    className="w-full justify-start"
                  >
                    <Download className={`h-4 w-4 mr-2 ${downloadingDocAttachments ? 'animate-pulse' : ''}`} />
                    {downloadingDocAttachments ? t('handovers.docZipPreparing') : t('handovers.docZip')}
                  </Button>

                  <div className="h-px bg-gray-200" />

                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={handleExportJobsTable}
                    title={lt('Export Jobs table to XLSX')}
                    disabled={sortedJobs.length === 0}
                    className="w-full justify-start"
                  >
                    <Download className="h-4 w-4 mr-2" />
                    {t('handovers.jobsTable')}
                  </Button>

                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={handleExportIncomePaymentsTable}
                    title={lt('Export Income Payments table to XLSX')}
                    disabled={!selectedProjectUuid}
                    className="w-full justify-start"
                  >
                    <Download className="h-4 w-4 mr-2" />
                    {t('handovers.incomePayments')}
                  </Button>

                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={handleExportJobDistributionsTable}
                    title={lt('Export Job Distributions table to XLSX')}
                    disabled={!selectedProjectUuid}
                    className="w-full justify-start"
                  >
                    <Download className="h-4 w-4 mr-2" />
                    {t('handovers.jobDistributions')}
                  </Button>
                </div>
              </PopoverContent>
            </Popover>

            <span className="text-sm text-muted-foreground ml-auto">
              {loadingJobs
                ? lt('Loading…')
                : lt('{v0} job{v1}', { v0: sortedJobs.length, v1: sortedJobs.length !== 1 ? plS() : '' })}
            </span>
          </div>

          {/* Table */}
          <div className="rounded-lg border bg-white overflow-hidden">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="bg-muted/50 w-10">
                      <Checkbox
                        checked={Boolean(
                          paginatedJobs.filter((job) => isJobEmitSelectable(job)).length > 0 &&
                          paginatedJobs
                            .filter((job) => isJobEmitSelectable(job))
                            .every((job) => selectedJobUuids.has(job.jobUuid)),
                        )}
                        onCheckedChange={(checked) => {
                          setSelectedJobUuids((prev) => {
                            const next = new Set(prev);
                            const eligibleJobs = paginatedJobs.filter((job) => isJobEmitSelectable(job));
                            if (checked === true) {
                              eligibleJobs.forEach((job) => next.add(job.jobUuid));
                            } else {
                              eligibleJobs.forEach((job) => next.delete(job.jobUuid));
                            }
                            return next;
                          });
                        }}
                        aria-label={lt('Select all emittable jobs on this page')}
                      />
                    </TableHead>
                    {visibleColumns.map(column => (
                      <TableHead
                        key={column.key}
                        draggable={!isResizing}
                        onDragStart={e => handleDragStart(e, column.key)}
                        onDragOver={e => handleDragOver(e, column.key)}
                        onDragLeave={handleDragLeave}
                        onDrop={e => handleDrop(e, column.key)}
                        onDragEnd={handleDragEnd}
                        className={[
                          'bg-muted/50 relative group select-none',
                          draggedColumn === column.key ? 'opacity-50' : '',
                          dragOverColumn === column.key ? 'border-l-4 border-l-blue-500' : '',
                        ].join(' ')}
                        style={{ width: column.width, minWidth: column.width }}
                      >
                        <div className={[
                          'flex items-center gap-1 pr-3',
                          column.key === 'floors' ||
                          column.key === 'weight' ||
                          column.key === 'sellingPrice' ||
                          column.key === 'paidNominal' ||
                          column.key === 'paidPercent' ||
                          column.key === 'paidGel' ||
                          column.key === 'debitNominal' ||
                          column.key === 'debitGel' ||
                          column.key === 'totalGel'
                            ? 'justify-end'
                            : 'justify-between',
                        ].join(' ')}>
                          <div className="flex items-center gap-1">
                            <span className="text-xs font-medium"><ColumnName label={column.label} /></span>
                            {column.sortable && (
                              <button
                                onClick={() => handleSort(column.key)}
                                className="hover:bg-accent rounded p-0.5 shrink-0"
                              >
                                {sortColumn === column.key ? (
                                  sortDirection === 'asc' ? (
                                    <ArrowUp className="h-3 w-3" />
                                  ) : (
                                    <ArrowDown className="h-3 w-3" />
                                  )
                                ) : (
                                  <ArrowUpDown className="h-3 w-3 text-muted-foreground" />
                                )}
                              </button>
                            )}
                          </div>
                          {column.filterable && (
                            <ColumnFilterPopover
                              columnKey={column.key}
                              columnLabel={column.label}
                              values={getColumnValues(column.key)}
                              activeFilters={
                                filters.get(column.key)?.mode === 'facet'
                                  ? (filters.get(column.key) as any).values
                                  : new Set<string>()
                              }
                              activeFilter={filters.get(column.key)}
                              columnFormat={column.format as ColumnFormat | undefined}
                              onAdvancedFilterChange={filter =>
                                handleFilterChange(column.key, filter)
                              }
                              onFilterChange={values =>
                                handleFilterChange(
                                  column.key,
                                  values.size > 0 ? { mode: 'facet', values } : null,
                                )
                              }
                              onSort={dir => {
                                setSortColumn(column.key);
                                setSortDirection(dir);
                              }}
                            />
                          )}
                        </div>
                        {/* Resize handle */}
                        <div
                          className="absolute top-0 bottom-0 z-30 w-3 cursor-col-resize"
                          style={{ right: '-6px' }}
                          draggable={false}
                          onMouseDown={e => {
                            e.preventDefault();
                            e.stopPropagation();
                            setIsResizing({
                              column: column.key,
                              startX: e.clientX,
                              startWidth: column.width,
                            });
                          }}
                          onClick={e => e.stopPropagation()}
                        />
                      </TableHead>
                    ))}
                    <TableHead className="bg-muted/50 w-24 shrink-0"><ColumnName label="Actions" /></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loadingJobs ? (
                    <TableRow>
                      <TableCell
                        colSpan={visibleColumns.length + 2}
                        className="text-center py-8 text-muted-foreground"
                      >
                        {lt('Loading jobs…')}
                      </TableCell>
                    </TableRow>
                  ) : paginatedJobs.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={visibleColumns.length + 2}
                        className="text-center py-8 text-muted-foreground"
                      >
                        {sortedJobs.length === 0 && !searchTerm && activeFilterCount === 0
                          ? lt('No jobs found for this project.')
                          : lt('No jobs match the current filters.')}
                      </TableCell>
                    </TableRow>
                  ) : (
                    <>
                      {paginatedJobs.map(job => (
                        <TableRow
                          key={job._rowKey}
                          className={(() => {
                            const certDateKey = toDateKey(job.liftCertDate ?? null);
                            if (!certDateKey) return '';
                            if (job.hasNonEmittedDistributions || !job.hasEmittedDistributions) return 'bg-red-50/70';
                            return 'bg-green-50/70';
                          })()}
                        >
                          <TableCell
                            className="w-10"
                            title={
                              isJobOverpaid(job)
                                ? lt('Paid more than the selling price (Paid % over 100): correct its job distributions before emitting')
                                : undefined
                            }
                          >
                            <Checkbox
                              checked={selectedJobUuids.has(job.jobUuid)}
                              {...shiftSelectJob(job.jobUuid, () => paginatedJobs.filter(isJobEmitSelectable).map((j) => j.jobUuid), selectedJobUuids.has(job.jobUuid), applyToSet(setSelectedJobUuids))}
                              disabled={!isJobEmitSelectable(job)}
                              onCheckedChange={(checked) => {
                                setSelectedJobUuids((prev) => {
                                  const next = new Set(prev);
                                  if (checked === true) next.add(job.jobUuid);
                                  else next.delete(job.jobUuid);
                                  return next;
                                });
                              }}
                              aria-label={lt('Select job {v0}', { v0: job.jobName })}
                            />
                          </TableCell>
                          {visibleColumns.map(col => (
                            <TableCell
                              key={col.key}
                              style={{ width: col.width, maxWidth: col.width }}
                              className={[
                                col.key === 'floors' ||
                                col.key === 'weight' ||
                                col.key === 'sellingPrice' ||
                                col.key === 'paidNominal' ||
                                col.key === 'paidPercent' ||
                                col.key === 'paidGel' ||
                                col.key === 'debitNominal' ||
                                col.key === 'debitGel' ||
                                col.key === 'totalGel'
                                  ? 'text-right tabular-nums'
                                  : '',
                              ].join(' ')}
                            >
                              {renderCell(job, col)}
                            </TableCell>
                          ))}
                          <TableCell className="w-24">
                            <div className="flex items-center gap-1">
                              <JobAttachments
                                jobUuid={job.jobUuid}
                                jobName={job.jobName}
                                triggerTitle="Attachments"
                                initialCount={attachmentCounts[job.jobUuid] ?? null}
                                onChanged={() => void refreshAllTables()}
                              />
                              <Button
                                variant="ghost"
                                size="sm"
                                title={lt('Edit job')}
                                onClick={() => openEditDialog(job)}
                                disabled={!job.id}
                              >
                                <Edit2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                      {(() => {
                        const totalFloors = sortedJobs.reduce((s, j) => s + (j.floors ?? 0), 0);
                        const totalPrice = sortedJobs.reduce((s, j) => s + (j.sellingPrice ?? 0), 0);
                        const totalPaidNominal = sortedJobs.reduce((s, j) => s + (j.paidNominal ?? 0), 0);
                        const totalPaidPercent = totalPrice !== 0 ? (totalPaidNominal / totalPrice) * 100 : null;
                        const totalPaidGel = sortedJobs.reduce((s, j) => s + (j.paidGel ?? 0), 0);
                        const totalDebitNominal = sortedJobs.reduce((s, j) => s + (j.debitNominal ?? 0), 0);
                        const totalDebitGel = sortedJobs.reduce((s, j) => s + (j.debitGel ?? 0), 0);
                        const totalGel = sortedJobs.reduce((s, j) => s + (j.totalGel ?? 0), 0);
                        const hasFloors = visibleColumns.some(c => c.key === 'floors');
                        const hasPrice = visibleColumns.some(c => c.key === 'sellingPrice');
                        const hasPaidNominal = visibleColumns.some(c => c.key === 'paidNominal');
                        const hasPaidPercent = visibleColumns.some(c => c.key === 'paidPercent');
                        const hasPaidGel = visibleColumns.some(c => c.key === 'paidGel');
                        const hasDebitNominal = visibleColumns.some(c => c.key === 'debitNominal');
                        const hasDebitGel = visibleColumns.some(c => c.key === 'debitGel');
                        const hasTotalGel = visibleColumns.some(c => c.key === 'totalGel');
                        if (!hasFloors && !hasPrice && !hasPaidNominal && !hasPaidPercent && !hasPaidGel && !hasDebitNominal && !hasDebitGel && !hasTotalGel) return null;
                        return (
                          <TableRow className="bg-muted/40 font-semibold border-t-2">
                            <TableCell className="w-10" />
                            {visibleColumns.map(col => (
                              <TableCell
                                key={col.key}
                                style={{ width: col.width, maxWidth: col.width }}
                                className={[
                                  'text-xs',
                                  col.key === 'floors' ||
                                  col.key === 'weight' ||
                                  col.key === 'sellingPrice' ||
                                  col.key === 'paidNominal' ||
                                  col.key === 'paidPercent' ||
                                  col.key === 'paidGel' ||
                                  col.key === 'debitNominal' ||
                                  col.key === 'debitGel' ||
                                  col.key === 'totalGel'
                                    ? 'text-right tabular-nums'
                                    : '',
                                ].join(' ')}
                              >
                                {col.key === 'jobName' ? (
                                  <span className="text-muted-foreground">
                                    {lt('Total (')}{sortedJobs.length})
                                  </span>
                                ) : col.key === 'floors' ? (
                                  <span>{totalFloors.toLocaleString()}</span>
                                ) : col.key === 'sellingPrice' ? (
                                  <span>{totalPrice.toLocaleString()}</span>
                                ) : col.key === 'paidNominal' ? (
                                  <span>{formatMoney(totalPaidNominal)}</span>
                                ) : col.key === 'paidPercent' ? (
                                  <span>{totalPaidPercent == null ? '—' : `${totalPaidPercent.toFixed(6)}%`}</span>
                                ) : col.key === 'paidGel' ? (
                                  <span>{formatMoney(totalPaidGel)}</span>
                                ) : col.key === 'debitNominal' ? (
                                  <span>{formatMoney(totalDebitNominal)}</span>
                                ) : col.key === 'debitGel' ? (
                                  <span>{formatMoney(totalDebitGel)}</span>
                                ) : col.key === 'totalGel' ? (
                                  <span>{formatMoney(totalGel)}</span>
                                ) : null}
                              </TableCell>
                            ))}
                            <TableCell className="w-24" />
                          </TableRow>
                        );
                      })()}
                    </>
                  )}
                </TableBody>
              </Table>
            </div>
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">
                {(currentPage - 1) * pageSize + 1}–
                {Math.min(currentPage * pageSize, sortedJobs.length)}{' '}{lt('of')}{' '}{sortedJobs.length}
              </span>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
                  disabled={currentPage === 1}
                >
                  {lt('Previous')}
                </Button>
                <span className="flex items-center px-2">
                  {lt('Page')}{' '}{currentPage}{' '}{lt('of')}{' '}{totalPages}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage(Math.min(totalPages, currentPage + 1))}
                  disabled={currentPage === totalPages}
                >
                  {lt('Next')}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Income Payments Grid */}
      {selectedProjectUuid && (
        <ErrorBoundary fallback={(error, retry) => (
          <div className="rounded-lg border border-red-200 bg-red-50 p-6">
            <h3 className="text-lg font-semibold text-red-900 mb-2">{lt('Failed to load income payments')}</h3>
            <p className="text-sm text-red-800 mb-4 font-mono break-all">{error.message}</p>
            <button
              onClick={retry}
              className="px-3 py-2 bg-red-600 text-white text-sm rounded hover:bg-red-700"
            >
              {lt('Retry')}
            </button>
          </div>
        )}>
          <HandoverPaymentsGrid
            ref={paymentsGridRef}
            projectUuid={selectedProjectUuid}
            onDataChanged={() => void refreshAllTables()}
          />
        </ErrorBoundary>
      )}

      {/* Job Distributions Grid */}
      {selectedProjectUuid && (
        <div className="mt-6">
          <ErrorBoundary fallback={(error, retry) => (
            <div className="rounded-lg border border-red-200 bg-red-50 p-6">
              <h3 className="text-lg font-semibold text-red-900 mb-2">{lt('Failed to load job distributions')}</h3>
              <p className="text-sm text-red-800 mb-4 font-mono break-all">{error.message}</p>
              <button
                onClick={retry}
                className="px-3 py-2 bg-red-600 text-white text-sm rounded hover:bg-red-700"
              >
                {lt('Retry')}
              </button>
            </div>
          )}>
            <HandoverJobDistributionsGrid
              ref={distributionsGridRef}
              projectUuid={selectedProjectUuid}
              onDistributionsSaved={refreshAllTables}
            />
          </ErrorBoundary>
        </div>
      )}

      {/* Edit Job Dialog */}
      <Dialog
        open={isPrintExportDialogOpen}
        onOpenChange={(open) => {
          setIsPrintExportDialogOpen(open);
          if (!open) {
            setDownloadingPrintableFormat(null);
            setSelectedPrintCertDates(new Set());
            setActFieldsPrompt(null);
          }
        }}
      >
        <DialogContent className="max-w-xl">
          {actFieldsPrompt ? (
            <>
              <DialogHeader>
                <DialogTitle>{t('handoverAct.missingTitle')}</DialogTitle>
                <DialogDescription>{t('handoverAct.missingIntro')}</DialogDescription>
              </DialogHeader>
              <div className="max-h-[420px] space-y-4 overflow-y-auto pr-1">
                {(['project', 'customer', 'insider'] as const).map((owner) => {
                  const keys = actFieldsPrompt.missingFields.filter((k) => k.startsWith(`${owner}.`));
                  if (keys.length === 0) return null;
                  const groupLabel =
                    owner === 'project'
                      ? t('handoverAct.groupProject')
                      : owner === 'customer'
                        ? t('handoverAct.groupCustomer')
                        : t('handoverAct.groupInsider');
                  const ownerName = owner === 'customer' ? actFieldsPrompt.customerName : owner === 'insider' ? actFieldsPrompt.insiderName : null;
                  return (
                    <div key={owner} className="space-y-2 rounded-md border p-3">
                      <div className="text-sm font-medium">
                        {groupLabel}
                        {ownerName ? <span className="font-normal text-muted-foreground"> — {ownerName}</span> : null}
                      </div>
                      {keys.map((key) => {
                        const column = key.split('.')[1];
                        return (
                          <div key={key} className="space-y-1">
                            <Label htmlFor={`act-field-${key}`}>{t(`handoverAct.field.${column}` as any)}</Label>
                            <Input
                              id={`act-field-${key}`}
                              value={actFieldValues[key] || ''}
                              onChange={(e) => setActFieldValues((prev) => ({ ...prev, [key]: e.target.value }))}
                              disabled={savingActFields}
                            />
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
              {actFieldsError ? <p className="text-sm text-destructive">{actFieldsError}</p> : null}
              <DialogFooter>
                <Button type="button" variant="outline" disabled={savingActFields} onClick={() => setActFieldsPrompt(null)}>
                  {t('common.cancel')}
                </Button>
                <Button type="button" disabled={savingActFields || !!downloadingPrintableFormat} onClick={handleSaveActFields}>
                  {savingActFields || downloadingPrintableFormat ? t('common.saving') : t('handoverAct.saveAndDownload')}
                </Button>
              </DialogFooter>
            </>
          ) : (
          <>
          <DialogHeader>
            <DialogTitle>{lt('Download Printable Form')}</DialogTitle>
            <DialogDescription>
              {lt('Select one or multiple Cert. Dates. Multiple selected dates are bundled into a ZIP file.')}
            </DialogDescription>
          </DialogHeader>

          {printDateOptions.length === 0 ? (
            <p className="text-sm text-muted-foreground">{lt('No certificate dates available for this project.')}</p>
          ) : (
            <div className="max-h-[300px] overflow-y-auto pr-1">
              <div className="mb-3 flex items-center justify-between rounded-md border p-2 text-xs">
                <span className="text-muted-foreground">{lt('Selected dates:')}{' '}{selectedPrintCertDates.size}</span>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setSelectedPrintCertDates(new Set(printDateOptions.map((option) => option.value)))}
                    disabled={!!downloadingPrintableFormat}
                  >
                    {lt('Select All')}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setSelectedPrintCertDates(new Set())}
                    disabled={!!downloadingPrintableFormat}
                  >
                    {lt('Clear')}
                  </Button>
                </div>
              </div>

              <RadioGroup value={selectedPrintCertDate} onValueChange={setSelectedPrintCertDate}>
                {printDateOptions.map((option) => (
                  <label
                    key={option.value}
                    htmlFor={`print-date-${option.value}`}
                    className="flex cursor-pointer items-start gap-3 rounded-md border p-3"
                  >
                    <Checkbox
                      checked={selectedPrintCertDates.has(option.value)}
                      onCheckedChange={(checked) => togglePrintDate(option.value, checked === true)}
                    />
                    <RadioGroupItem
                      id={`print-date-${option.value}`}
                      value={option.value}
                      className="mt-1"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!selectedPrintCertDates.has(option.value)) {
                          setSelectedPrintCertDates((prev) => new Set([...prev, option.value]));
                        }
                      }}
                    />
                    <div className="space-y-1">
                      <div className="text-sm font-medium">{formatDateLabel(option.value)}</div>
                      <div className="text-xs text-muted-foreground">
                        {option.jobCount}{' '}{lt('jobs • Nominal')}{' '}{formatMoney(option.nominal)} • GEL {option.gelCount > 0 ? formatMoney(option.gel) : '-'}
                      </div>
                    </div>
                  </label>
                ))}
              </RadioGroup>
            </div>
          )}

          <DialogFooter className="sm:justify-between">
            <p className="text-xs text-muted-foreground">{lt('No browser print header/footer marks are added to these downloads.')}</p>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={selectedPrintCertDates.size === 0 || !!downloadingPrintableFormat}
                onClick={() => handleDownloadPrintableForm('docx')}
              >
                {downloadingPrintableFormat === 'docx'
                  ? lt('Preparing DOCX...')
                  : selectedPrintCertDates.size > 1
                    ? lt('Download DOCX ZIP')
                    : lt('Download DOCX')}
              </Button>
              <Button
                type="button"
                disabled={selectedPrintCertDates.size === 0 || !!downloadingPrintableFormat}
                onClick={() => handleDownloadPrintableForm('pdf')}
              >
                {downloadingPrintableFormat === 'pdf'
                  ? lt('Preparing PDF...')
                  : selectedPrintCertDates.size > 1
                    ? lt('Download PDF ZIP')
                    : lt('Download PDF')}
              </Button>
            </div>
          </DialogFooter>
          </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={isEditDialogOpen}
        onOpenChange={open => {
          setIsEditDialogOpen(open);
          if (!open) setEditingJob(null);
        }}
      >
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{lt('Edit Job')}</DialogTitle>
            <DialogDescription>
              {lt('Update job information for')}{' '}{editingJob?.jobName}
            </DialogDescription>
          </DialogHeader>
          <JobForm
            formData={formData}
            setFormData={setFormData}
            projects={projects}
            brands={brands}
            insiderOptions={insiderOptions}
            isInsiderFixed={isInsiderFixed}
            fixedInsiderName={fixedInsider?.insiderName ?? null}
            onSubmit={handleEdit}
            onCancel={() => {
              setIsEditDialogOpen(false);
              setEditingJob(null);
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
