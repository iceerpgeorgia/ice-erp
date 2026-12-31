'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef, forwardRef, useImperativeHandle } from 'react';
import { applyToSet, useShiftSelect } from '@/lib/use-shift-select';
import {
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Search,
  Settings,
  Edit2,
  Eye,
  Plus,
  FileText,
  User,
  Copy,
  RefreshCw,
} from 'lucide-react';
import { Input } from './ui/input';
import { Button } from './ui/button';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { Checkbox } from './ui/checkbox';
import { Label } from './ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Combobox } from '@/components/ui/combobox';
import { PaymentAttachments } from './payment-attachments';
import { ColumnFilterPopover } from './shared/column-filter-popover';
import { ClearFiltersButton } from './shared/clear-filters-button';
import { useTableFilters } from './shared/use-table-filters';
import type { ColumnFormat } from './shared/table-filters';
import { BundleDistributionGrid, type BundleDistributionRow } from './bundle-distribution-grid';
import { LayoutGrid } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';
import { ColumnName, T, useT, lt, plS } from '@/lib/i18n/client';
import { savePaymentRequest } from '@/components/payment-phone-prompt';

// ── Types ─────────────────────────────────────────────────────────────────────

type IncomeColKey =
  | 'paymentId'
  | 'financialCode'
  | 'accrual'
  | 'order'
  | 'payment'
  | 'paidPercent'
  | 'due'
  | 'latestDate';

type IncomeColumnConfig = {
  key: IncomeColKey;
  label: string;
  width: number;
  visible: boolean;
  sortable: boolean;
  filterable: boolean;
  format?: ColumnFormat;
};

type IncomePaymentRow = {
  paymentId: string;
  paymentUuid: string | null;
  paymentRowId: number | null;
  financialCode: string;
  financialCodeUuid: string | null;
  parentFinancialCode: string | null;
  accrual: number;
  order: number;
  payment: number;
  paidPercent: number;
  due: number;
  latestDate: string | null;
  counteragentUuid: string | null;
  currencyUuid: string | null;
  currencyCode: string | null;
  projectUuid: string | null;
  jobUuid: string | null;
  counteragentName: string | null;
  incomeTax: boolean;
  isRecurring: boolean;
  isActive: boolean;
  label: string | null;
  confirmed: boolean;
  hasUnboundCounteragentTransactions?: boolean;
  isBundleAggregate?: boolean;
};

// ── Export handle type ────────────────────────────────────────────────────────

type ExportColumn = {
  key: string;
  label: string;
  visible: boolean;
  format?: ColumnFormat;
};

export type HandoverPaymentsGridHandle = {
  getExportData: () => {
    rows: Record<string, any>[];
    columns: ExportColumn[];
    sheetName: string;
  } | null;
  refreshData: () => Promise<void>;
};

type HandoverPaymentsGridProps = {
  projectUuid: string;
  onDataChanged?: () => void;
};

// ── Column definitions ────────────────────────────────────────────────────────

const defaultIncomeColumns: IncomeColumnConfig[] = [
  { key: 'paymentId', label: 'Payment ID', width: 150, visible: true, sortable: true, filterable: false },
  { key: 'financialCode', label: 'Financial Code', width: 200, visible: true, sortable: true, filterable: true },
  { key: 'accrual', label: 'Accrual', width: 120, visible: true, sortable: true, filterable: false, format: 'currency' },
  { key: 'order', label: 'Order', width: 120, visible: true, sortable: true, filterable: false, format: 'currency' },
  { key: 'payment', label: 'Payment', width: 120, visible: true, sortable: true, filterable: false, format: 'currency' },
  { key: 'paidPercent', label: 'Paid %', width: 100, visible: true, sortable: true, filterable: false, format: 'percent' },
  { key: 'due', label: 'Due', width: 120, visible: true, sortable: true, filterable: false, format: 'currency' },
  { key: 'latestDate', label: 'Latest Date', width: 130, visible: true, sortable: true, filterable: false, format: 'date' },
];

const INCOME_STORAGE_KEY = 'handovers-income-payments-columns';
const INCOME_STORAGE_VERSION = '3';

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmtVal(value: any, format?: ColumnFormat, key?: string): string {
  if (value === null || value === undefined) return '-';
  if (format === 'date') {
    if (!value) return '-';
    const d = new Date(value);
    return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
  }
  if (format === 'percent') return `${Number(value).toFixed(2)}%`;
  if (format === 'currency' || format === 'number') {
    const num = Number(value);
    const display = Math.abs(num);
    return display.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return String(value);
}

// ── Component ─────────────────────────────────────────────────────────────────

export const HandoverPaymentsGrid = forwardRef<HandoverPaymentsGridHandle, HandoverPaymentsGridProps>(
  ({ projectUuid, onDataChanged }, ref) => {
    const t = useT();
    // ── Data ──────────────────────────────────────────────────────────────────
    const [incomeRows, setIncomeRows] = useState<IncomePaymentRow[]>([]);
    const [loading, setLoading] = useState(false);
  const [attachmentCounts, setAttachmentCounts] = useState<Record<string, number>>({});
  const [projectFileCounts, setProjectFileCounts] = useState<Record<string, number>>({});

  // ── Column config ─────────────────────────────────────────────────────────
  const [columns, setColumns] = useState<IncomeColumnConfig[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem(INCOME_STORAGE_KEY);
        const version = localStorage.getItem(`${INCOME_STORAGE_KEY}-v`);
        if (saved && version === INCOME_STORAGE_VERSION) return JSON.parse(saved);
      } catch {}
    }
    return defaultIncomeColumns;
  });

  // ── Resize ────────────────────────────────────────────────────────────────
  const [isResizing, setIsResizing] = useState<{
    column: IncomeColKey;
    startX: number;
    startWidth: number;
  } | null>(null);

  // ── Drag reorder ─────────────────────────────────────────────────────────
  const [draggedColumn, setDraggedColumn] = useState<IncomeColKey | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<IncomeColKey | null>(null);

  // ── Row selection ─────────────────────────────────────────────────────────
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const shiftSelect = useShiftSelect<string>();
  const toggleRow = (id: string) =>
    setSelectedIds(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleAll = () =>
    setSelectedIds(prev => prev.size === paginatedData.length && paginatedData.every(r => prev.has(r.paymentId))
      ? new Set() : new Set(paginatedData.map(r => r.paymentId)));

  // ── Edit payment dialog ───────────────────────────────────────────────────
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editRowId, setEditRowId] = useState<number | null>(null);
  const [editPaymentId, setEditPaymentId] = useState('');
  const [editLabel, setEditLabel] = useState('');
  const [editCounteragentUuid, setEditCounteragentUuid] = useState('');
  const [editFinancialCodeUuid, setEditFinancialCodeUuid] = useState('');
  const [editCurrencyUuid, setEditCurrencyUuid] = useState('');
  const [editProjectUuid, setEditProjectUuid] = useState('');
  const [editJobUuid, setEditJobUuid] = useState('');
  const [editIncomeTax, setEditIncomeTax] = useState(false);
  const [editIsRecurring, setEditIsRecurring] = useState(false);
  const [editIsActive, setEditIsActive] = useState(true);
  const [editError, setEditError] = useState<string | null>(null);
  const [editSaving, setEditSaving] = useState(false);

  // ── Add ledger dialog ─────────────────────────────────────────────────────
  const [isAddLedgerOpen, setIsAddLedgerOpen] = useState(false);
  const [addLedgerPaymentId, setAddLedgerPaymentId] = useState('');
  const [addLedgerDate, setAddLedgerDate] = useState('');
  const [addLedgerAccrual, setAddLedgerAccrual] = useState('');
  const [addLedgerOrder, setAddLedgerOrder] = useState('');
  const [addLedgerComment, setAddLedgerComment] = useState('');
  const [addLedgerSubmitting, setAddLedgerSubmitting] = useState(false);
  const [addLedgerError, setAddLedgerError] = useState<string | null>(null);

  // ── Bundle Distribution dialog state ────────────────────────────────────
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

  // ── Base info dialog ──────────────────────────────────────────────────────
  const [isBaseInfoOpen, setIsBaseInfoOpen] = useState(false);
  const [baseInfoLoading, setBaseInfoLoading] = useState(false);
  const [baseInfoError, setBaseInfoError] = useState<string | null>(null);
  const [baseInfo, setBaseInfo] = useState<any>(null);

  // -- Confirmation dialogs --------------------------------------------------
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [isDeconfirmOpen, setIsDeconfirmOpen] = useState(false);
  const [isDeconfirming, setIsDeconfirming] = useState(false);
  const [deconfirmError, setDeconfirmError] = useState<string | null>(null);

  // ── Dictionaries (lazy loaded) ────────────────────────────────────────────
  const [counteragents, setCounteragents] = useState<any[]>([]);
  const [financialCodes, setFinancialCodes] = useState<any[]>([]);
  const [currencies, setCurrencies] = useState<any[]>([]);
  const [allProjects, setAllProjects] = useState<any[]>([]);
  const [editJobs, setEditJobs] = useState<any[]>([]);

  // ── Persist column config ─────────────────────────────────────────────────
  useEffect(() => {
    localStorage.setItem(INCOME_STORAGE_KEY, JSON.stringify(columns));
    localStorage.setItem(`${INCOME_STORAGE_KEY}-v`, INCOME_STORAGE_VERSION);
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

  // ── Fetch income payments ─────────────────────────────────────────────────
  // quiet = keep the rows on screen and swap in the new figures when they arrive
  const latestFetchRef = useRef(0);
  const fetchIncomePayments = useCallback(async (uuid: string, quiet = false) => {
    const fetchId = ++latestFetchRef.current;
    const superseded = () => fetchId !== latestFetchRef.current;
    if (!uuid) {
      setIncomeRows([]);
      setAttachmentCounts({});
      return;
    }
    if (!quiet) setLoading(true);
    try {
      const res = await fetch(`/api/payments-report?projectUuid=${encodeURIComponent(uuid)}`);
      if (superseded()) return;
      if (!res.ok) { if (!quiet) setIncomeRows([]); return; }
      const data: any[] = await res.json();
      if (superseded()) return;
      const incomeOnly = data.filter(r => r.financialCodeIsIncome);
      setIncomeRows(
        incomeOnly.map(r => ({
          paymentId: r.paymentId,
          paymentUuid: r.paymentUuid || null,
          paymentRowId: r.paymentRowId,
          financialCode: r.financialCode || '',
          financialCodeUuid: r.financialCodeUuid || null,
          parentFinancialCode: r.parentFinancialCode || null,
          accrual: r.accrual,
          order: r.order,
          payment: r.payment,
          paidPercent: r.paidPercent,
          due: r.due,
          latestDate: r.latestDate,
          counteragentUuid: r.counteragentUuid || null,
          currencyUuid: r.currencyUuid || null,
          currencyCode: r.currencyCode || null,
          projectUuid: r.projectUuid || null,
          jobUuid: r.jobUuid || null,
          counteragentName: r.counteragentName || r.counteragent || null,
          incomeTax: Boolean(r.incomeTax),
          isRecurring: Boolean(r.isRecurring),
          isActive: r.isActive ?? true,
          label: r.label || null,
          confirmed: Boolean(r.confirmed),
          hasUnboundCounteragentTransactions: Boolean(r.hasUnboundCounteragentTransactions),
        })),
      );
      if (incomeOnly.length > 0) {
        const ids = incomeOnly.map((r: any) => r.paymentId).filter(Boolean);
        const countRes = await fetch('/api/payments/attachments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ paymentIds: ids, countsOnly: true }),
        });
        if (countRes.ok) {
          const { counts, projectCounts } = await countRes.json();
          if (superseded()) return;
          setAttachmentCounts(counts || {});
          setProjectFileCounts(projectCounts || {});
        }
      } else {
        setAttachmentCounts({});
      }
    } catch (e) {
      console.error('Failed to fetch income payments:', e);
      if (!quiet && !superseded()) setIncomeRows([]);
    } finally {
      if (!superseded()) setLoading(false);
    }
  }, []);

  // After a save the page refreshes all three tables, this one included
  const dataChanged = () => {
    if (onDataChanged) onDataChanged();
    else void fetchIncomePayments(projectUuid, true);
  };

  useEffect(() => {
    fetchIncomePayments(projectUuid);
  }, [projectUuid, fetchIncomePayments]);

  // ── Lazy dictionary loaders ───────────────────────────────────────────────
  const fetchDictionaries = useCallback(async () => {
    if (financialCodes.length > 0 && currencies.length > 0) return;
    const [fcRes, currRes] = await Promise.all([
      fetch('/api/financial-codes?leafOnly=true'),
      fetch('/api/currencies'),
    ]);
    if (fcRes.ok) setFinancialCodes(await fcRes.json());
    if (currRes.ok) {
      const d = await currRes.json();
      setCurrencies(Array.isArray(d) ? d : (d.data ?? []));
    }
  }, [financialCodes.length, currencies.length]);

  const fetchCounterAgents = useCallback(async () => {
    if (counteragents.length > 0) return;
    const res = await fetch('/api/counteragents');
    if (res.ok) setCounteragents(await res.json());
  }, [counteragents.length]);

  const fetchAllProjects = useCallback(async () => {
    if (allProjects.length > 0) return;
    const res = await fetch('/api/projects-v2');
    if (res.ok) {
      const d = await res.json();
      setAllProjects(Array.isArray(d) ? d : (d.data ?? []));
    }
  }, [allProjects.length]);

  // ── Fetch jobs when editProjectUuid changes ───────────────────────────────
  useEffect(() => {
    if (!editProjectUuid) { setEditJobs([]); return; }
    fetch(`/api/jobs?projectUuid=${editProjectUuid}`)
      .then(r => (r.ok ? r.json() : []))
      .then(d => setEditJobs(Array.isArray(d) ? d : []))
      .catch(() => setEditJobs([]));
  }, [editProjectUuid]);

  // ── Column helpers ────────────────────────────────────────────────────────
  const visibleColumns = useMemo(() => columns.filter(c => c.visible), [columns]);

  // ── Export handle (exposed to parent via forwardRef) ──────────────────────
  useImperativeHandle(ref, () => ({
    getExportData: () => {
      if (!incomeRows.length) return null;

      const exportColumns = visibleColumns.map(column => ({
        key: column.key,
        label: column.label,
        visible: true,
        format: column.format,
      }));

      const exportRows = incomeRows.map(row => ({
        paymentId: row.paymentId || '',
        financialCode: row.financialCode || '',
        accrual: row.accrual ?? 0,
        order: row.order ?? 0,
        payment: row.payment ?? 0,
        paidPercent: row.paidPercent ?? 0,
        due: row.due ?? 0,
        latestDate: row.latestDate ? row.latestDate.split('T')[0] : '',
      }));

      return {
        rows: exportRows,
        columns: exportColumns,
        sheetName: 'Income Payments',
      };
    },
    refreshData: async () => {
      await fetchIncomePayments(projectUuid, true);
    },
  }), [fetchIncomePayments, incomeRows, projectUuid, visibleColumns]);

  const toggleColVisibility = (key: IncomeColKey) =>
    setColumns(cols => cols.map(c => (c.key === key ? { ...c, visible: !c.visible } : c)));

  // ── Drag handlers ─────────────────────────────────────────────────────────
  const handleDragStart = (e: React.DragEvent, key: IncomeColKey) => {
    setDraggedColumn(key);
    e.dataTransfer.effectAllowed = 'move';
  };
  const handleDragOver = (e: React.DragEvent, key: IncomeColKey) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (draggedColumn && draggedColumn !== key) setDragOverColumn(key);
  };
  const handleDragLeave = () => setDragOverColumn(null);
  const handleDrop = (e: React.DragEvent, targetKey: IncomeColKey) => {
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

  // ── Bundle aggregates ─────────────────────────────────────────────────────
  const dataWithBundleAggregates = useMemo(() => {
    // Find payments that have a parent FC
    const bundleRows = incomeRows.filter(r => r.parentFinancialCode);
    if (bundleRows.length === 0) return incomeRows;

    // Group by counteragent + project + parent FC + currency
    const groups = new Map<string, IncomePaymentRow[]>();
    for (const row of bundleRows) {
      const key = `${row.counteragentUuid || 'null'}|${row.projectUuid || 'null'}|${row.parentFinancialCode}|${row.currencyUuid || 'null'}`;
      const arr = groups.get(key);
      if (arr) arr.push(row); else groups.set(key, [row]);
    }

    // Build aggregate rows
    const aggregates: IncomePaymentRow[] = [];
    for (const [, children] of groups) {
      if (children.length < 2) continue; // only aggregate when there are multiple children
      const first = children[0];
      const totalAccrual = children.reduce((s, r) => s + r.accrual, 0);
      const totalOrder = children.reduce((s, r) => s + r.order, 0);
      const totalPayment = children.reduce((s, r) => s + r.payment, 0);
      aggregates.push({
        ...first,
        paymentId: '',
        isBundleAggregate: true,
        financialCode: first.parentFinancialCode || first.financialCode,
        parentFinancialCode: null,
        label: null,
        accrual: parseFloat(totalAccrual.toFixed(2)),
        order: parseFloat(totalOrder.toFixed(2)),
        payment: parseFloat(totalPayment.toFixed(2)),
        confirmed: children.every(r => r.confirmed),
        paidPercent: totalAccrual !== 0 ? parseFloat(((Math.abs(totalPayment) / totalAccrual) * 100).toFixed(2)) : 0,
        due: parseFloat((totalOrder - Math.abs(totalPayment)).toFixed(2)),
        latestDate: children.reduce((max, r) => !max ? r.latestDate : (!r.latestDate ? max : r.latestDate > max ? r.latestDate : max), null as string | null),
      });
    }

    // Merge aggregates with original data
    return [...aggregates, ...incomeRows];
  }, [incomeRows]);

  // ── Table filters ─────────────────────────────────────────────────────────
  const {
    filters,
    searchTerm,
    sortColumn,
    sortDirection,
    currentPage,
    pageSize,
    sortedData,
    paginatedData,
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
  } = useTableFilters<IncomePaymentRow, IncomeColKey>({
    data: dataWithBundleAggregates,
    columns,
    defaultSortColumn: 'financialCode',
    defaultSortDirection: 'asc',
    filtersStorageKey: 'handovers-income-payments:filters',
  });

  const handleOpenBundleDistribution = async (projectUuid: string, financialCodeUuid: string) => {
    setBundleDistributionLoading(true);
    setIsBundleDistributionOpen(true);
    
    try {
      // Fetch project data
      const projectRes = await fetch(`/api/projects?uuid=${projectUuid}`);
      const projects = await projectRes.json();
      const project = Array.isArray(projects) ? projects[0] : projects;

      if (!project) throw new Error('Project not found');

      // Fetch bundle distribution data
      const distributionRes = await fetch(`/api/financial-codes/bundle-children?parentUuid=${financialCodeUuid}`);
      const distribution = await distributionRes.json();

      const aggregateRow = dataWithBundleAggregates.find(
        r => r.isBundleAggregate && r.projectUuid === projectUuid && r.financialCodeUuid === financialCodeUuid
      );

      setBundleDistributionProject({
        projectId: project.id,
        projectUuid: project.project_uuid,
        projectName: project.project_name,
        financialCodeUuid: financialCodeUuid,
        value: aggregateRow?.accrual || 0,
      });

      setBundleDistributionData(distribution.map((d: any) => ({
        ...d,
        value: project.bundle_distribution?.find((bd: any) => bd.financialCodeUuid === d.uuid)?.value || 0,
      })));

    } catch (error) {
      console.error("Failed to load bundle distribution data:", error);
      setBundleDistributionProject(null);
      setBundleDistributionData([]);
    } finally {
      setBundleDistributionLoading(false);
    }
  };

  // ── Action handlers ───────────────────────────────────────────────────────
  const openEditDialog = (row: IncomePaymentRow) => {
    setEditRowId(row.paymentRowId);
    setEditPaymentId(row.paymentId);
    setEditLabel(row.label || '');
    setEditCounteragentUuid(row.counteragentUuid || '');
    setEditFinancialCodeUuid(row.financialCodeUuid || '');
    setEditCurrencyUuid(row.currencyUuid || '');
    setEditProjectUuid(row.projectUuid || '');
    setEditJobUuid(row.jobUuid || '');
    setEditIncomeTax(row.incomeTax);
    setEditIsRecurring(row.isRecurring);
    setEditIsActive(row.isActive);
    setEditError(null);
    setIsEditOpen(true);
    fetchDictionaries();
    fetchCounterAgents();
    fetchAllProjects();
  };

  const handleSaveEdit = async () => {
    if (!editRowId) { setEditError('Missing payment record id.'); return; }
    if (!editCounteragentUuid || !editFinancialCodeUuid || !editCurrencyUuid) {
      setEditError('Counteragent, financial code, and currency are required.');
      return;
    }
    setEditSaving(true);
    setEditError(null);
    try {
      const res = await savePaymentRequest(`/api/payments?id=${editRowId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectUuid: editProjectUuid || null,
          counteragentUuid: editCounteragentUuid,
          financialCodeUuid: editFinancialCodeUuid,
          jobUuid: editJobUuid || null,
          incomeTax: editIncomeTax,
          currencyUuid: editCurrencyUuid,
          paymentId: editPaymentId || null,
          label: editLabel || null,
          isActive: editIsActive,
          isRecurring: editIsRecurring,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        if (res.status === 409 && err?.code === 'PAYMENT_HAS_LEDGER_ACTIVITY') {
          alert(err.error || lt('This payment cannot be set inactive because it has accrual/order entries in Payments Ledger.'));
        }
        setEditError(err.error || 'Failed to update payment.');
        return;
      }
      setIsEditOpen(false);
      dataChanged();
    } catch {
      setEditError('Failed to update payment.');
    } finally {
      setEditSaving(false);
    }
  };

  const openAddLedger = (pmtId: string) => {
    setAddLedgerPaymentId(pmtId);
    setAddLedgerDate('');
    setAddLedgerAccrual('');
    setAddLedgerOrder('');
    setAddLedgerComment('');
    setAddLedgerError(null);
    setIsAddLedgerOpen(true);
  };

  const handleAddLedger = async () => {
    const accrual = addLedgerAccrual ? parseFloat(addLedgerAccrual) : null;
    const order = addLedgerOrder ? parseFloat(addLedgerOrder) : null;
    if ((!accrual || accrual === 0) && (!order || order === 0)) {
      setAddLedgerError('Either Accrual or Order must be provided and non-zero.');
      return;
    }
    setAddLedgerSubmitting(true);
    setAddLedgerError(null);
    try {
      const res = await fetch('/api/payments-ledger', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentId: addLedgerPaymentId,
          effectiveDate: addLedgerDate || undefined,
          accrual: accrual ?? undefined,
          order: order ?? undefined,
          comment: addLedgerComment || undefined,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setAddLedgerError(err.error || 'Failed to create ledger entry.');
        return;
      }
      setIsAddLedgerOpen(false);
      dataChanged();
    } catch {
      setAddLedgerError('Failed to create ledger entry.');
    } finally {
      setAddLedgerSubmitting(false);
    }
  };

  const openBaseInfo = async (pmtId: string) => {
    setIsBaseInfoOpen(true);
    setBaseInfoLoading(true);
    setBaseInfoError(null);
    setBaseInfo(null);
    try {
      const res = await fetch(`/api/payment-statement?paymentId=${encodeURIComponent(pmtId)}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to load');
      }
      const result = await res.json();
      setBaseInfo(result?.payment || null);
    } catch (e: any) {
      setBaseInfoError(e.message || 'Failed to load payment info');
    } finally {
      setBaseInfoLoading(false);
    }
  };

  const handleConfirm = async () => {
    if (selectedIds.size === 0) return;
    setIsConfirming(true);
    setConfirmError(null);
    try {
      const res = await fetch('/api/payments-ledger/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paymentIds: Array.from(selectedIds) }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to confirm payments');
      }
      dataChanged();
      setIsConfirmOpen(false);
      setSelectedIds(new Set());
    } catch (e: any) {
      setConfirmError(e.message);
    } finally {
      setIsConfirming(false);
    }
  };

  const handleDeconfirm = async () => {
    if (selectedIds.size === 0) return;
    setIsDeconfirming(true);
    setDeconfirmError(null);
    try {
      const res = await fetch('/api/payments-ledger/deconfirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paymentIds: Array.from(selectedIds) }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to de-confirm payments');
      }
      dataChanged();
      setIsDeconfirmOpen(false);
      setSelectedIds(new Set());
    } catch (e: any) {
      setDeconfirmError(e.message);
    } finally {
      setIsDeconfirming(false);
    }
  };

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="space-y-3">
      {/* Section header */}
      <div>
        <h2 className="text-lg font-semibold"><T k="handovers.incomePayments" /></h2>
        <p className="text-sm text-muted-foreground">
          <T k="handovers.incomePaymentsIntro" />
        </p>
      </div>

      {/* Toolbar */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder={t('handovers.searchPayments')}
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
                    id={`icol-${col.key}`}
                    checked={col.visible}
                    onCheckedChange={() => toggleColVisibility(col.key)}
                  />
                  <Label htmlFor={`icol-${col.key}`} className="text-sm cursor-pointer">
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
          onClick={() => fetchIncomePayments(projectUuid)}
          disabled={loading}
          title={lt('Refresh payments')}
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
        </Button>

        {selectedIds.size > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm">
                {lt('Bulk Actions (')}{selectedIds.size})
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onClick={() => setIsConfirmOpen(true)}>
                {lt('Confirm')}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setIsDeconfirmOpen(true)}>
                {lt('De-confirm')}
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  const records = paginatedData.filter(r => selectedIds.has(r.paymentId));
                  const payload = records.map(r => ({ paymentId: r.paymentId, amount: Math.abs(r.due) }));
                  navigator.clipboard.writeText(JSON.stringify(payload)).catch(() => {});
                }}
              >
                {lt('Copy for Batch')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}

        <span className="text-sm text-muted-foreground ml-auto">
          {loading
            ? lt('Loading…')
            : lt('{v0} payment{v1}', { v0: sortedData.length, v1: sortedData.length !== 1 ? plS() : '' })}
        </span>
      </div>

      {/* Table */}
      <div className="rounded-lg border bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table style={{ tableLayout: 'fixed', width: '100%' }} className="border-collapse">
            <thead className="sticky top-0 z-10 bg-white">
              <tr className="border-b-2 border-gray-200">
                <th className="sticky top-0 z-10 bg-white px-3 py-3 w-9 min-w-[36px]" style={{ width: 36, minWidth: 36 }}>
                  <input
                    type="checkbox"
                    className="cursor-pointer"
                    checked={paginatedData.length > 0 && paginatedData.every(r => selectedIds.has(r.paymentId))}
                    onChange={toggleAll}
                  />
                </th>
                {visibleColumns.map(column => {
                  let bgColor = '';
                  if (column.key === 'accrual') bgColor = '#ffebee';
                  if (column.key === 'payment') bgColor = '#e8f5e9';
                  if (column.key === 'order') bgColor = '#fff9e6';
                  return (
                    <th
                      key={column.key}
                      className={`font-semibold cursor-move overflow-hidden text-left px-4 py-3 text-sm sticky top-0 z-10 ${
                        draggedColumn === column.key ? 'opacity-50' : ''
                      } ${dragOverColumn === column.key ? 'border-l-4 border-blue-500' : ''}`}
                      style={{ width: column.width, minWidth: column.width, maxWidth: column.width, backgroundColor: bgColor || '#fff' }}
                      draggable={!isResizing}
                      onDragStart={e => handleDragStart(e, column.key)}
                      onDragOver={e => handleDragOver(e, column.key)}
                      onDragLeave={handleDragLeave}
                      onDrop={e => handleDrop(e, column.key)}
                      onDragEnd={handleDragEnd}
                    >
                      <div className="flex items-center gap-2 pr-4 overflow-hidden">
                        <span className="truncate font-medium"><ColumnName label={column.label} /></span>
                        {column.sortable && (
                          <button
                            onClick={() => handleSort(column.key)}
                            className="hover:bg-gray-100 rounded p-0.5 shrink-0"
                          >
                            {sortColumn === column.key ? (
                              sortDirection === 'asc' ? (
                                <ArrowUp className="h-3 w-3" />
                              ) : (
                                <ArrowDown className="h-3 w-3" />
                              )
                            ) : (
                              <ArrowUpDown className="h-3 w-3 text-gray-400" />
                            )}
                          </button>
                        )}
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
                            onAdvancedFilterChange={f => handleFilterChange(column.key, f)}
                            onFilterChange={vals =>
                              handleFilterChange(
                                column.key,
                                vals.size > 0 ? { mode: 'facet', values: vals } : null,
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
                        className="absolute top-0 right-0 bottom-0 w-5 cursor-col-resize hover:bg-blue-500/20 z-50"
                        style={{ marginRight: '-10px' }}
                        draggable={false}
                        onMouseDown={e => {
                          e.preventDefault();
                          e.stopPropagation();
                          setIsResizing({ column: column.key, startX: e.clientX, startWidth: column.width });
                        }}
                        onClick={e => e.stopPropagation()}
                      >
                        <div className="absolute right-2 top-0 bottom-0 w-1 bg-gray-300 hover:bg-blue-500 transition-colors" />
                      </div>
                    </th>
                  );
                })}
                <th
                  className="sticky top-0 z-10 bg-white px-4 py-3 text-left text-sm font-semibold border-b-2 border-gray-200"
                  style={{ width: 190, minWidth: 190 }}
                >
                  <ColumnName label="Actions" />
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={visibleColumns.length + 2} className="text-center py-8 px-4 text-gray-500">
                    {lt('Loading…')}
                  </td>
                </tr>
              ) : paginatedData.length === 0 ? (
                <tr>
                  <td colSpan={visibleColumns.length + 2} className="text-center py-8 px-4 text-gray-500">
                    {sortedData.length === 0 && !searchTerm && activeFilterCount === 0
                      ? lt('No income payments for this project.')
                      : lt('No payments match the current filters.')}
                  </td>
                </tr>
              ) : (
                paginatedData.map((row, idx) => {
                  const isSelected = selectedIds.has(row.paymentId);
                  const isBundleAgg = Boolean(row.isBundleAggregate);
                  const isConditionalFormattingEligible = row.isActive !== false;
                  const isConfirmedPaid = Boolean(isConditionalFormattingEligible && row.confirmed && row.due === 0);
                  const isConfirmedDue = Boolean(isConditionalFormattingEligible && row.confirmed && row.due > 0);

                  return (
                    <tr
                      key={`${row.paymentId}-${row.financialCode}-${idx}`}
                      className={`border-b border-gray-200 hover:bg-gray-50 ${
                        isSelected
                          ? 'bg-blue-50'
                          : isBundleAgg
                          ? 'italic bg-blue-50/40'
                          : isConfirmedPaid
                          ? 'bg-gray-100'
                          : isConfirmedDue
                          ? 'bg-[#e8f5e9]'
                          : row.isActive === false
                          ? 'bg-gray-100 text-gray-400'
                          : ''
                      }`}
                    >
                      <td className="px-3 py-2" style={{ width: 36, minWidth: 36 }}>
                        {!isBundleAgg && (
                          <Checkbox
                            checked={isSelected}
                            {...shiftSelect(row.paymentId, () => paginatedData.map((r) => r.paymentId), isSelected, applyToSet(setSelectedIds))}
                            onCheckedChange={() => toggleRow(row.paymentId)}
                          />
                        )}
                      </td>
                      {visibleColumns.map(col => {
                        let bgColor = '';
                        if (col.key === 'accrual') bgColor = '#ffebee';
                        if (col.key === 'payment') bgColor = '#e8f5e9';
                        if (col.key === 'order') bgColor = '#fff9e6';
                        const isNumeric = col.key === 'paidPercent' || col.key === 'due';
                        const isLegacyFormat = col.key === 'accrual' || col.key === 'order' || col.key === 'payment';
                        return (
                          <td
                            key={col.key}
                            className={`overflow-hidden px-4 py-2 text-sm ${isNumeric && !isLegacyFormat ? 'text-right tabular-nums' : ''}`}
                            style={{
                              width: col.width,
                              minWidth: col.width,
                              maxWidth: col.width,
                              backgroundColor: bgColor || undefined,
                            }}
                          >
                            {col.key === 'paymentId' ? (
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="truncate">{row.paymentId}</span>
                                {!isBundleAgg && row.paymentId && (
                                <button
                                  type="button"
                                  className="text-gray-500 hover:text-gray-800 hover:bg-gray-100 rounded p-1 shrink-0"
                                  title={lt('Copy payment ID')}
                                  onClick={async () => {
                                    try { await navigator.clipboard.writeText(row.paymentId); } catch {}
                                  }}
                                >
                                  <Copy className="h-3.5 w-3.5" />
                                </button>
                                )}
                              </div>
                            ) : col.key === 'financialCode' ? (
                              <span className="truncate">{row.financialCode || '-'}</span>
                            ) : (
                              <span className="truncate block">
                                {fmtVal((row as any)[col.key], col.format, col.key)}
                              </span>
                            )}
                          </td>
                        );
                      })}
                      <td className="px-4 py-2 text-sm" style={{ width: 190, minWidth: 190 }}>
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
                        <div className="flex items-center gap-1">
                          <PaymentAttachments
                            paymentId={row.paymentId}
                            initialCount={attachmentCounts[row.paymentId] ?? 0}
                            initialProjectCount={projectFileCounts[row.paymentId] ?? 0}
                            onChanged={dataChanged}
                          />
                          <button
                            onClick={() => openBaseInfo(row.paymentId)}
                            className="inline-block text-gray-600 hover:text-gray-800 hover:bg-gray-50 p-1 rounded transition-colors"
                            title={lt('View payment info')}
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => openEditDialog(row)}
                            className="inline-block text-gray-600 hover:text-gray-800 hover:bg-gray-50 p-1 rounded transition-colors"
                            title={lt('Edit payment')}
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => openAddLedger(row.paymentId)}
                            className="inline-block text-green-600 hover:text-green-800 hover:bg-green-50 p-1 rounded transition-colors"
                            title={lt('Add ledger entry')}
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
                            onClick={e => { if (!row.counteragentUuid) e.preventDefault(); }}
                          >
                            <User className="w-4 h-4" />
                          </a>
                        </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">
            {(currentPage - 1) * pageSize + 1}–
            {Math.min(currentPage * pageSize, sortedData.length)}{' '}{lt('of')}{' '}{sortedData.length}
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

      {/* ── Dialogs ───────────────────────────────────────────────────────── */}

      <Dialog open={isConfirmOpen} onOpenChange={setIsConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{lt('Confirm Payments')}</DialogTitle>
            <DialogDescription>
              {lt('Are you sure you want to confirm')}{' '}{selectedIds.size}{' '}{lt('selected payment(s)? This action cannot be undone easily.')}
            </DialogDescription>
          </DialogHeader>
          {confirmError && <p className="text-red-500 text-sm">{confirmError}</p>}
          <div className="flex justify-end gap-2 pt-4">
            <Button variant="outline" onClick={() => setIsConfirmOpen(false)} disabled={isConfirming}>
              {lt('Cancel')}
            </Button>
            <Button onClick={handleConfirm} disabled={isConfirming}>
              {isConfirming ? lt('Confirming…') : lt('Confirm')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={isDeconfirmOpen} onOpenChange={setIsDeconfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{lt('De-confirm Payments')}</DialogTitle>
            <DialogDescription>
              {lt('Are you sure you want to de-confirm')}{' '}{selectedIds.size}{' '}{lt('selected payment(s)?')}
            </DialogDescription>
          </DialogHeader>
          {deconfirmError && <p className="text-red-500 text-sm">{deconfirmError}</p>}
          <div className="flex justify-end gap-2 pt-4">
            <Button variant="outline" onClick={() => setIsDeconfirmOpen(false)} disabled={isDeconfirming}>
              {lt('Cancel')}
            </Button>
            <Button onClick={handleDeconfirm} disabled={isDeconfirming} variant="destructive">
              {isDeconfirming ? lt('De-confirming…') : lt('De-confirm')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={isEditOpen} onOpenChange={setIsEditOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{lt('Edit Payment')}</DialogTitle>
            <DialogDescription>{lt('Update payment fields and save changes.')}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-4 text-sm">
            <div className="col-span-2">
              <Label>{lt('Payment ID')}</Label>
              <Input
                value={editPaymentId}
                onChange={e => setEditPaymentId(e.target.value)}
                placeholder={lt('Payment ID')}
              />
            </div>
            <div className="col-span-2">
              <Label>{lt('Label')}</Label>
              <Input
                value={editLabel}
                onChange={e => setEditLabel(e.target.value)}
                placeholder={lt('Payment label')}
              />
            </div>
            <div>
              <Label>
                {lt('Counteragent')}{' '}<span className="text-red-500">*</span>
              </Label>
              <Combobox
                value={editCounteragentUuid}
                onValueChange={setEditCounteragentUuid}
                options={counteragents.map((ca: any) => ({
                  value: ca.counteragent_uuid || ca.counteragentUuid || '',
                  label: `${ca.counteragent || ca.name || ''}${
                    ca.identification_number || ca.identificationNumber
                      ? ` (ს.კ. ${ca.identification_number || ca.identificationNumber})`
                      : ''
                  }`,
                }))}
                placeholder={lt('Select counteragent...')}
                searchPlaceholder={lt('Search counteragents...')}
              />
            </div>
            <div>
              <Label>
                {lt('Financial Code')}{' '}<span className="text-red-500">*</span>
              </Label>
              <Combobox
                value={editFinancialCodeUuid}
                onValueChange={setEditFinancialCodeUuid}
                options={financialCodes.map((fc: any) => ({
                  value: fc.uuid,
                  label: fc.validation || fc.code,
                }))}
                placeholder={lt('Select financial code...')}
                searchPlaceholder={lt('Search financial codes...')}
              />
            </div>
            <div>
              <Label>
                {lt('Currency')}{' '}<span className="text-red-500">*</span>
              </Label>
              <Combobox
                value={editCurrencyUuid}
                onValueChange={setEditCurrencyUuid}
                options={currencies.map((c: any) => ({ value: c.uuid, label: c.code }))}
                placeholder={lt('Select currency...')}
                searchPlaceholder={lt('Search currencies...')}
              />
            </div>
            <div>
              <Label>{lt('Project (Optional)')}</Label>
              <Combobox
                value={editProjectUuid}
                onValueChange={setEditProjectUuid}
                options={allProjects.map((p: any) => ({
                  value: p.projectUuid || p.project_uuid || '',
                  label:
                    p.projectIndex || p.project_index || p.projectName || p.project_name || '',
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
                options={editJobs.map((job: any) => ({
                  value: job.jobUuid,
                  label: job.jobDisplay || job.jobName || '',
                }))}
                placeholder={editProjectUuid ? lt('Select job...') : lt('Select project first')}
                searchPlaceholder={lt('Search jobs...')}
                disabled={!editProjectUuid}
              />
            </div>
            <div className="col-span-2 flex items-center gap-4">
              <div className="flex items-center gap-2">
                <Checkbox
                  checked={editIncomeTax}
                  onCheckedChange={v => setEditIncomeTax(Boolean(v))}
                  id="inc-edit-income-tax"
                />
                <Label htmlFor="inc-edit-income-tax">{lt('Income Tax')}</Label>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox
                  checked={editIsRecurring}
                  onCheckedChange={v => setEditIsRecurring(Boolean(v))}
                  id="inc-edit-recurring"
                />
                <Label htmlFor="inc-edit-recurring">{lt('Recurring')}</Label>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox
                  checked={editIsActive}
                  onCheckedChange={v => setEditIsActive(Boolean(v))}
                  id="inc-edit-active"
                />
                <Label htmlFor="inc-edit-active">{lt('Active')}</Label>
              </div>
            </div>
          </div>
          {editError && <div className="text-sm text-red-600">{editError}</div>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setIsEditOpen(false)} disabled={editSaving}>
              {lt('Cancel')}
            </Button>
            <Button onClick={handleSaveEdit} disabled={editSaving}>
              {editSaving ? lt('Saving...') : lt('Save Changes')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={isAddLedgerOpen}
        onOpenChange={open => {
          setIsAddLedgerOpen(open);
          if (!open) setAddLedgerError(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{lt('Add Ledger Entry')}</DialogTitle>
            <DialogDescription>
              {lt('Add accrual/order entry for payment')}{' '}
              <span className="font-mono">{addLedgerPaymentId}</span>.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>{lt('Date (dd.mm.yyyy)')}</Label>
              <Input
                value={addLedgerDate}
                onChange={e => setAddLedgerDate(e.target.value)}
                placeholder="e.g. 07.01.2026"
              />
            </div>
            <div>
              <Label>{lt('Accrual')}</Label>
              <Input
                type="number"
                value={addLedgerAccrual}
                onChange={e => setAddLedgerAccrual(e.target.value)}
                placeholder="0"
              />
            </div>
            <div>
              <Label>{lt('Order')}</Label>
              <Input
                type="number"
                value={addLedgerOrder}
                onChange={e => setAddLedgerOrder(e.target.value)}
                placeholder="0"
              />
            </div>
            <div>
              <Label>{lt('Comment (Optional)')}</Label>
              <Input
                value={addLedgerComment}
                onChange={e => setAddLedgerComment(e.target.value)}
                placeholder={lt('Comment...')}
              />
            </div>
          </div>
          {addLedgerError && <div className="text-sm text-red-600">{addLedgerError}</div>}
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => setIsAddLedgerOpen(false)}
              disabled={addLedgerSubmitting}
            >
              {lt('Cancel')}
            </Button>
            <Button onClick={handleAddLedger} disabled={addLedgerSubmitting}>
              {addLedgerSubmitting ? lt('Saving...') : lt('Add Entry')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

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
                <span className="text-gray-500 block">{lt('Project')}</span>
                <span className="font-medium">{baseInfo.project || '-'}</span>
              </div>
              <div>
                <span className="text-gray-500 block">{lt('Counteragent')}</span>
                <span className="font-medium">{baseInfo.counteragent || '-'}</span>
              </div>
              <div>
                <span className="text-gray-500 block">{lt('Financial Code')}</span>
                <span className="font-medium">{baseInfo.financialCode || '-'}</span>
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
            <div className="py-6 text-gray-500">{lt('No data found.')}</div>
          )}
          <div className="flex justify-end">
            <Button variant="outline" onClick={() => setIsBaseInfoOpen(false)}>
              {lt('Close')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
  }
);

HandoverPaymentsGrid.displayName = 'HandoverPaymentsGrid';
