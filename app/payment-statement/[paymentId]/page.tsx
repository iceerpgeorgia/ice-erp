'use client';
/* eslint-disable react-hooks/exhaustive-deps */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { applyToSet, useShiftSelect } from '@/lib/use-shift-select';
import dynamic from 'next/dynamic';
import { useParams } from 'next/navigation';
import { Edit2, Plus, X, Eye, Info, Copy, Trash2 } from 'lucide-react';
import { ColumnFilterPopover } from '@/components/figma/shared/column-filter-popover';
import { ClearFiltersButton } from '@/components/figma/shared/clear-filters-button';
import type { FilterState, ColumnFilter, ColumnFormat } from '@/components/figma/shared/table-filters';
import { matchesFilter, buildFacetBaseData, buildUniqueValuesCache } from '@/components/figma/shared/table-filters';
import { Button } from '@/components/ui/button';
import { Combobox } from '@/components/ui/combobox';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { normalizeToIsoDate, toDisplayDate, toDateSortTimestamp } from '@/lib/date-normalization';
import * as XLSX from 'xlsx';
import { ColumnName, T, lt } from '@/lib/i18n/client';

// Lazy-load the heavy (~150 KB) bank transactions table; only fetched when this page mounts.
const BankTransactionsTable = dynamic(
  () => import('@/components/figma/bank-transactions-table').then((m) => m.BankTransactionsTable),
  {
    ssr: false,
    loading: () => (
      <div className="flex items-center justify-center p-12">
        <p className="text-muted-foreground">{lt('Loading transactions...')}</p>
      </div>
    ),
  },
);

const formatDate = (date: string | Date): string => {
  return toDisplayDate(date);
};

const toIsoDateFromDisplay = (value: string): string => {
  return normalizeToIsoDate(value) ?? '';
};

const toValidDate = (val: any): Date | null => {
  if (!val) return null;
  if (val instanceof Date) return val;
  const d = new Date(val);
  return isNaN(d.getTime()) ? null : d;
};

const toISO = (d: Date | null): string => {
  return d ? d.toISOString() : '';
};

type TransactionRow = {
  id: string;
  ledgerId?: number; // Add ledger ID for editing
  bankUuid?: string;
  batchPartitionId?: number | null;
  bankId?: number;
  adjustmentId?: number;
  type: 'ledger' | 'bank' | 'adjustment';
  date: string;
  accrual: number;
  payment: number;
  order: number;
  ppc: number;
  paidPercent: number;
  due: number;
  balance: number;
  confirmed?: boolean | null;
  comment: string;
  user: string;
  caAccount: string;
  account: string;
  createdAt: string;
  id1?: string | null;
  id2?: string | null;
  batchId?: string | null;
};

type ColumnConfig = {
  key: keyof TransactionRow;
  label: string;
  visible: boolean;
  filterable?: boolean;
  sortable?: boolean;
  width: number;
  align?: 'left' | 'right';
  format?: ColumnFormat;
};

const defaultColumns: ColumnConfig[] = [
  { key: 'date', label: 'Date', visible: true, filterable: true, sortable: true, width: 120, align: 'left', format: 'date' },
  { key: 'accrual', label: 'Accrual', visible: true, filterable: true, sortable: true, width: 120, align: 'right', format: 'currency' },
  { key: 'payment', label: 'Payment', visible: true, filterable: true, sortable: true, width: 120, align: 'right', format: 'currency' },
  { key: 'order', label: 'Order', visible: true, filterable: true, sortable: true, width: 120, align: 'right', format: 'currency' },
  { key: 'confirmed', label: 'Confirmed', visible: true, filterable: true, sortable: true, width: 120, align: 'left', format: 'boolean' },
  { key: 'ppc', label: 'PPC', visible: true, filterable: true, sortable: true, width: 120, align: 'right', format: 'currency' },
  { key: 'paidPercent', label: 'Paid %', visible: true, filterable: true, sortable: true, width: 100, align: 'right', format: 'percent' },
  { key: 'due', label: 'Due', visible: true, filterable: true, sortable: true, width: 120, align: 'right', format: 'currency' },
  { key: 'balance', label: 'Balance', visible: true, filterable: true, sortable: true, width: 120, align: 'right', format: 'currency' },
  { key: 'comment', label: 'Comment', visible: true, filterable: true, sortable: true, width: 300, align: 'left', format: 'text' },
  { key: 'user', label: 'User', visible: true, filterable: true, sortable: true, width: 180, align: 'left' },
  { key: 'caAccount', label: 'CA Account', visible: true, filterable: true, sortable: true, width: 180, align: 'left' },
  { key: 'account', label: 'Account', visible: true, filterable: true, sortable: true, width: 200, align: 'left' },
  { key: 'batchId', label: 'Batch ID', visible: false, filterable: true, sortable: true, width: 160, align: 'left' },
  { key: 'id1', label: 'ID1', visible: false, filterable: true, sortable: true, width: 140, align: 'left' },
  { key: 'id2', label: 'ID2', visible: false, filterable: true, sortable: true, width: 140, align: 'left' },
  { key: 'createdAt', label: 'Created At', visible: true, filterable: true, sortable: true, width: 180, align: 'left', format: 'date' },
];

type AddLedgerRow = { key: string; date: string; accrual: string; order: string; comment: string };

let addLedgerRowSeq = 0;
const newAddLedgerRowKey = () => `row-${Date.now()}-${addLedgerRowSeq++}`;
const newAddLedgerRow = (): AddLedgerRow => ({ key: newAddLedgerRowKey(), date: '', accrual: '', order: '', comment: '' });

// Auto date: the last day of the month after the given dd.mm.yyyy date (today when empty or invalid),
// e.g. 15.01.2026 -> 28.02.2026, 30.11.2026 -> 31.12.2026.
const lastDayOfNextMonth = (date: string): string => {
  const m = date.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  let month: number;
  let year: number;
  if (m) {
    month = Number(m[2]);
    year = Number(m[3]);
  } else {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tbilisi', month: '2-digit', year: 'numeric' })
      .formatToParts(new Date());
    month = Number(parts.find((part) => part.type === 'month')?.value);
    year = Number(parts.find((part) => part.type === 'year')?.value);
  }
  // Day 0 of the month after next = last day of next month (months are 0-based in Date.UTC).
  const last = new Date(Date.UTC(year, month + 1, 0));
  const dd = String(last.getUTCDate()).padStart(2, '0');
  const mm = String(last.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}.${mm}.${last.getUTCFullYear()}`;
};

// Auto description of a ledger entry: month and year of its date, e.g. 03.11.2026 -> "11_2026".
// An empty date is saved as today, so it describes today's month.
const autoLedgerDescription = (date: string): string => {
  const m = date.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (m) return `${m[2]}_${m[3]}`;
  if (date.trim()) return '';
  const today = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tbilisi', month: '2-digit', year: 'numeric' })
    .formatToParts(new Date());
  const month = today.find((part) => part.type === 'month')?.value || '';
  const year = today.find((part) => part.type === 'year')?.value || '';
  return `${month}_${year}`;
};

export default function PaymentStatementPage() {
  const BANK_AUDIT_TABLE = "GE78BG0000000893486000_BOG_GEL";
  const params = useParams();
  const paymentId = params.paymentId as string;
  const [statementData, setStatementData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [columns, setColumns] = useState<ColumnConfig[]>(defaultColumns);
  const [isResizing, setIsResizing] = useState<{ column: keyof TransactionRow; startX: number; startWidth: number; element: HTMLElement } | null>(null);
  const [draggedColumn, setDraggedColumn] = useState<keyof TransactionRow | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<keyof TransactionRow | null>(null);
  const [isInitialized, setIsInitialized] = useState(false);
  const [filters, setFilters] = useState<FilterState>(new Map());
  const [sortColumn, setSortColumn] = useState<keyof TransactionRow | null>(null);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  // Edit dialog state
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<{
    id: number;
    paymentId: string;
    date: string;
    accrual: number;
    order: number;
    comment: string;
  } | null>(null);
  const [newPaymentId, setNewPaymentId] = useState('');
  const [newDate, setNewDate] = useState('');
  const [newAccrual, setNewAccrual] = useState('');
  const [newOrder, setNewOrder] = useState('');
  const [newComment, setNewComment] = useState('');
  const [allPayments, setAllPayments] = useState<Array<{ 
    paymentId: string; 
    counteragent: string; 
    project: string; 
    job: string;
    financialCode: string;
    currency: string;
    incomeTax: boolean;
  }>>([]);
  const [paymentSearch, setPaymentSearch] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [paymentDetails, setPaymentDetails] = useState<{
    counteragent: string;
    project: string;
    job: string;
    financialCode: string;
    currency: string;
    incomeTax: boolean;
  } | null>(null);
  const [isBankRecordDialogOpen, setIsBankRecordDialogOpen] = useState(false);
  const [viewingBankRecord, setViewingBankRecord] = useState<any>(null);
  const [loadingBankRecord, setLoadingBankRecord] = useState(false);
  const [isBankLockUpdating, setIsBankLockUpdating] = useState(false);
  const [isLedgerRecordDialogOpen, setIsLedgerRecordDialogOpen] = useState(false);
  const [viewingLedgerRecord, setViewingLedgerRecord] = useState<any>(null);
  const [loadingLedgerRecord, setLoadingLedgerRecord] = useState(false);
  const [isAuditDialogOpen, setIsAuditDialogOpen] = useState(false);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [auditTitle, setAuditTitle] = useState('');
  const [isBankEditDialogOpen, setIsBankEditDialogOpen] = useState(false);
  const [bankEditData, setBankEditData] = useState<any[]>([]);
  const [bankEditId, setBankEditId] = useState<number | null>(null);
  const [bankEditLoading, setBankEditLoading] = useState(false);
  const [pageTitleSet, setPageTitleSet] = useState(false);

  // Add Ledger dialog state (locked to current payment)
  const [isAddLedgerDialogOpen, setIsAddLedgerDialogOpen] = useState(false);
  // Several entries can be added at once; each row is one ledger entry.
  const [addRows, setAddRows] = useState<AddLedgerRow[]>(() => [newAddLedgerRow()]);
  // Auto description: each entry's comment is the month and year of its date (MM_YYYY).
  const [addAutoDescription, setAddAutoDescription] = useState(false);
  // Auto date: a copied entry is dated the last day of the month after the previous entry's date.
  const [addAutoDate, setAddAutoDate] = useState(false);
  const [isAddingLedger, setIsAddingLedger] = useState(false);
  const [selectedAccrualIds, setSelectedAccrualIds] = useState<Set<string>>(new Set());
  const [selectedOrderIds, setSelectedOrderIds] = useState<Set<string>>(new Set());
  const [isAoSubmitting, setIsAoSubmitting] = useState(false);

  // Adjustment dialog state (shared for add & edit)
  const [isAdjustmentDialogOpen, setIsAdjustmentDialogOpen] = useState(false);
  const [editingAdjustmentId, setEditingAdjustmentId] = useState<number | null>(null);
  const [adjEffectiveDate, setAdjEffectiveDate] = useState('');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjComment, setAdjComment] = useState('');
  const [adjFaceCurrency, setAdjFaceCurrency] = useState('');
  const [adjFaceAmount, setAdjFaceAmount] = useState('');
  const [adjManualRate, setAdjManualRate] = useState('');
  const [isSavingAdjustment, setIsSavingAdjustment] = useState(false);
  const [adjNominalPreview, setAdjNominalPreview] = useState<{ nominalAmount: number; nominalCurrency: string; rate: number; rateSource?: string } | null>(null);

  // Live preview of nominal amount when face currency inputs change
  useEffect(() => {
    if (!isAdjustmentDialogOpen) return;
    const pid = statementData?.payment?.paymentId;
    if (!pid || !adjFaceCurrency || !adjFaceAmount || parseFloat(adjFaceAmount) === 0) {
      setAdjNominalPreview(null);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({
          paymentId: pid,
          faceCurrency: adjFaceCurrency,
          faceAmount: adjFaceAmount,
          date: adjEffectiveDate || new Date().toISOString().split('T')[0],
        });
        if (adjManualRate && parseFloat(adjManualRate) !== 0) {
          params.set('manualRate', adjManualRate);
        }
        const res = await fetch(`/api/adjustments/preview-nominal?${params}`, { signal: controller.signal });
        if (res.ok) {
          setAdjNominalPreview(await res.json());
        } else {
          setAdjNominalPreview(null);
        }
      } catch {
        if (!controller.signal.aborted) setAdjNominalPreview(null);
      }
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [isAdjustmentDialogOpen, adjFaceCurrency, adjFaceAmount, adjManualRate, adjEffectiveDate, statementData?.payment?.paymentId]);

  useEffect(() => {
    if (pageTitleSet || !statementData?.payment) return;
    const counteragent = statementData.payment.counteragent || '';
    const jobName = statementData.payment.job || '';
    const title = jobName ? `${jobName} | ${counteragent}` : counteragent;
    if (title) {
      document.title = title;
      setPageTitleSet(true);
    }
  }, [pageTitleSet, statementData]);

  // BroadcastChannel for cross-tab updates
  const [broadcastChannel] = useState(() => {
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      return new BroadcastChannel('payments-ledger-updates');
    }
    return null;
  });

  // Load saved column configuration from localStorage on mount
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const savedColumns = localStorage.getItem('paymentStatementColumns');
      if (savedColumns) {
        try {
          const parsed = JSON.parse(savedColumns);
          
          // Validate saved columns structure
          const validSavedColumns = parsed.filter((col: any) => 
            col.key && col.label && typeof col.width === 'number' && typeof col.visible === 'boolean'
          );
          
          // Merge saved columns with defaults to handle new columns
          const updatedSavedColumns = validSavedColumns.map((savedCol: any) => {
            const defaultCol = defaultColumns.find(col => col.key === savedCol.key);
            return defaultCol ? { ...defaultCol, ...savedCol } : savedCol;
          });
          
          // Find new columns that don't exist in saved columns
          const savedKeys = new Set(validSavedColumns.map((col: any) => col.key));
          const newColumns = defaultColumns.filter(col => !savedKeys.has(col.key));
          
          setColumns([...updatedSavedColumns, ...newColumns]);
        } catch (e) {
          console.error('Failed to parse saved columns:', e);
          setColumns(defaultColumns);
        }
      }
    }
    setIsInitialized(true);
  }, []);

  // Save column configuration to localStorage whenever it changes
  useEffect(() => {
    if (isInitialized && typeof window !== 'undefined') {
      localStorage.setItem('paymentStatementColumns', JSON.stringify(columns));
    }
  }, [columns, isInitialized]);

  useEffect(() => {
    const fetchStatement = async () => {
      try {
        setLoading(true);
        const response = await fetch(`/api/payment-statement?paymentId=${paymentId}`);
        if (!response.ok) throw new Error('Failed to fetch statement');
        const result = await response.json();
        setStatementData(result);
      } catch (err: any) {
        setError(err.message || 'Failed to load statement');
      } finally {
        setLoading(false);
      }
    };

    if (paymentId) {
      fetchStatement();
    }
  }, [paymentId]);

  useEffect(() => {
    setSelectedAccrualIds(new Set());
    setSelectedOrderIds(new Set());
  }, [paymentId]);

  // Fetch all payments for the payment ID dropdown
  useEffect(() => {
    const fetchPayments = async () => {
      try {
        const response = await fetch('/api/payments?limit=5000');
        if (!response.ok) throw new Error('Failed to fetch payments');
        const data = await response.json();
        setAllPayments(data.map((p: any) => ({
          paymentId: p.paymentId,
          counteragent: p.counteragentName || 'N/A',
          project: p.projectIndex || 'N/A',
          job: p.jobName || 'N/A',
          financialCode: p.financialCode || 'N/A',
          currency: p.currencyCode || 'N/A',
          incomeTax: p.incomeTax || false
        })));
      } catch (error) {
        console.error('Error fetching payments:', error);
      }
    };
    fetchPayments();
  }, []);

  // Column resize handlers
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (isResizing) {
        const deltaX = e.clientX - isResizing.startX;
        const newWidth = Math.max(50, isResizing.startWidth + deltaX);
        
        isResizing.element.style.width = `${newWidth}px`;
        isResizing.element.style.minWidth = `${newWidth}px`;
        isResizing.element.style.maxWidth = `${newWidth}px`;
      }
    };

    const handleMouseUp = () => {
      if (isResizing) {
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

      return () => {
        document.removeEventListener('mousemove', handleMouseMove);
        document.removeEventListener('mouseup', handleMouseUp);
      };
    }
  }, [isResizing]);

  const handleResizeStart = (e: React.MouseEvent, column: keyof TransactionRow) => {
    e.preventDefault();
    e.stopPropagation();
    const th = (e.target as HTMLElement).parentElement as HTMLElement;
    setIsResizing({
      column,
      startX: e.clientX,
      startWidth: th.offsetWidth,
      element: th
    });
  };

  const handleDragStart = (e: React.DragEvent, columnKey: keyof TransactionRow) => {
    setDraggedColumn(columnKey);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent, columnKey: keyof TransactionRow) => {
    e.preventDefault();
    if (draggedColumn && draggedColumn !== columnKey) {
      setDragOverColumn(columnKey);
    }
  };

  const handleDrop = (e: React.DragEvent, targetKey: keyof TransactionRow) => {
    e.preventDefault();
    if (draggedColumn && draggedColumn !== targetKey) {
      const draggedIndex = columns.findIndex(col => col.key === draggedColumn);
      const targetIndex = columns.findIndex(col => col.key === targetKey);
      
      const newColumns = [...columns];
      const [removed] = newColumns.splice(draggedIndex, 1);
      newColumns.splice(targetIndex, 0, removed);
      
      setColumns(newColumns);
    }
    setDraggedColumn(null);
    setDragOverColumn(null);
  };

  const handleToggleColumn = (columnKey: keyof TransactionRow) => {
    setColumns((prev) =>
      prev.map((col) =>
        col.key === columnKey ? { ...col, visible: !col.visible } : col
      )
    );
  };

  const mergedTransactions: TransactionRow[] = statementData ? [
    ...statementData.ledgerEntries.map((entry: any) => ({
      id: `ledger-${entry.id}`,
      ledgerId: entry.id, // Store ledger ID for editing
      type: 'ledger' as const,
      date: formatDate(entry.effectiveDate),
      dateSort: toDateSortTimestamp(entry.effectiveDate),
      accrual: entry.accrual,
      payment: 0,
      order: entry.order,
      confirmed: entry.confirmed ?? false,
      ppc: 0,
      paidPercent: 0,
      due: 0,
      balance: 0,
      comment: entry.comment || '-',
      user: entry.userEmail,
      caAccount: '-',
      account: '-',
      createdAt: formatDate(entry.createdAt),
      id1: null,
      id2: null,
      batchId: null,
    })),
    ...statementData.bankTransactions.map((tx: any) => {
      const nominalAmount = Number(tx.nominalAmount ?? 0);
      const accountAmount = Number(tx.accountCurrencyAmount ?? 0);
      const amountMagnitude = Math.abs(
        Number.isFinite(nominalAmount) && nominalAmount !== 0
          ? nominalAmount
          : accountAmount
      );
      const signedPayment = accountAmount < 0
        ? -amountMagnitude
        : accountAmount > 0
          ? amountMagnitude
          : (Number.isFinite(nominalAmount) ? nominalAmount : 0);
      return {
      id: `bank-${tx.id}`,
      bankUuid: tx.uuid,
      batchPartitionId: tx.batchPartitionId ?? null,
      bankId: tx.id,
      type: 'bank' as const,
      date: formatDate(tx.date),
      dateSort: toDateSortTimestamp(tx.date),
      accrual: 0,
      // Keep bank transaction sign in Payment column (outgoing: negative, incoming: positive).
      payment: signedPayment,
      order: 0,
        confirmed: null,
      ppc: Number.isFinite(accountAmount) ? accountAmount : 0,
      paidPercent: 0,
      due: 0,
      balance: 0,
      comment: tx.description || '-',
      user: '-',
      caAccount: tx.counteragentAccountNumber || '-',
      account: tx.accountLabel || '-',
      createdAt: formatDate(tx.createdAt),
      id1: tx.id1 || null,
      id2: tx.id2 || null,
      batchId: tx.batchId || null,
    }}),
    ...(statementData.adjustments || []).map((adj: any) => ({
      id: `adj-${adj.id}`,
      adjustmentId: adj.id,
      type: 'adjustment' as const,
      date: formatDate(adj.effectiveDate),
      dateSort: toDateSortTimestamp(adj.effectiveDate),
      accrual: 0,
      payment: adj.nominalAmount ?? adj.amount,
      order: 0,
      confirmed: null,
      ppc: adj.faceAmount ?? adj.nominalAmount ?? adj.amount,
      paidPercent: 0,
      due: 0,
      balance: 0,
      comment: (adj.faceCurrencyCode && adj.faceAmount ? `[${adj.faceCurrencyCode} ${adj.faceAmount}] ` : '') + (adj.comment || '-'),
      user: adj.userEmail || '-',
      caAccount: '-',
      account: '-',
      createdAt: formatDate(adj.createdAt),
      id1: null,
      id2: null,
      batchId: null,
    })),
  ].sort((a, b) => a.dateSort - b.dateSort) : []; // Sort by date ascending for cumulative calculation

  // Calculate cumulative values for each row (from oldest to newest).
  // Payments are netted first, so a refund cancels a payment (fixed 2026-12-09: each payment of an
  // expense code was taken by size, so a returned +200 counted as another 200 paid). Then, as in the
  // Payments Report: income codes count the net as it is, expense codes (outgoing, negative) by size.
  // Keep in step with lib/payment-statement-export.ts.
  const isIncome = statementData?.payment?.isIncome ?? false;

  if (mergedTransactions.length > 0) {
    let cumulativeAccrual = 0;
    let netPayment = 0;
    let cumulativeOrder = 0;

    mergedTransactions.forEach(row => {
      cumulativeAccrual += row.accrual;
      netPayment += row.payment;
      const cumulativePaid = isIncome ? netPayment : Math.abs(netPayment);
      cumulativeOrder += row.order;

      row.paidPercent = cumulativeAccrual !== 0 
        ? parseFloat(((cumulativePaid / cumulativeAccrual) * 100).toFixed(2))
        : 0;

      row.due = parseFloat((cumulativeOrder - cumulativePaid).toFixed(2));

      row.balance = parseFloat((cumulativeAccrual - cumulativePaid).toFixed(2));
    });

    // Now reverse to show newest first in the table
    mergedTransactions.reverse();
  }

  // --- Shared filter engine ---
  const renderFilterValue = useCallback((value: any) => {
    if (value === null || value === undefined || value === '-') return '';
    if (typeof value === 'boolean') return value ? 'Yes' : 'No';
    return String(value);
  }, []);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const getFacetBaseData = useMemo(() => {
    return buildFacetBaseData(mergedTransactions, '', filters, (row: any, key: string) => row[key]);
  }, [mergedTransactions, filters]);

  const columnValues = useMemo(() => {
    const filterableKeys = columns.filter(c => c.filterable).map(c => c.key as string);
    return buildUniqueValuesCache(filterableKeys, getFacetBaseData, (row: any, key: string) => row[key]);
  }, [columns, getFacetBaseData]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const filteredTransactions = useMemo(() => {
    let filtered = [...mergedTransactions];

    // Apply column filters
    filters.forEach((filter, columnKey) => {
      filtered = filtered.filter((row) => {
        const value = (row as any)[columnKey];
        return matchesFilter(value, filter);
      });
    });

    // Apply sort
    if (sortColumn) {
      filtered.sort((a, b) => {
        const aVal = a[sortColumn];
        const bVal = b[sortColumn];
        if (typeof aVal === 'number' && typeof bVal === 'number') {
          return sortDirection === 'asc' ? aVal - bVal : bVal - aVal;
        }
        const aStr = String(aVal ?? '').toLowerCase();
        const bStr = String(bVal ?? '').toLowerCase();
        return sortDirection === 'asc' ? aStr.localeCompare(bStr) : bStr.localeCompare(aStr);
      });
    }

    return filtered;
  }, [mergedTransactions, filters, sortColumn, sortDirection]);

  const handleFilterChange = useCallback((columnKey: keyof TransactionRow, selectedValues: Set<any>) => {
    setFilters((prev) => {
      const updated = new Map(prev);
      if (selectedValues.size === 0) {
        updated.delete(columnKey as string);
      } else {
        updated.set(columnKey as string, { mode: 'facet', values: selectedValues });
      }
      return updated;
    });
  }, []);

  const handleAdvancedFilterChange = useCallback((columnKey: keyof TransactionRow, filter: ColumnFilter | null) => {
    setFilters((prev) => {
      const updated = new Map(prev);
      if (!filter) {
        updated.delete(columnKey as string);
      } else {
        updated.set(columnKey as string, filter);
      }
      return updated;
    });
  }, []);

  const resetAddLedgerForm = () => {
    setAddRows([newAddLedgerRow()]);
    setAddAutoDescription(false);
    setAddAutoDate(false);
    setIsAddingLedger(false);
  };

  const updateAddRow = (key: string, patch: Partial<AddLedgerRow>) => {
    setAddRows((prev) => prev.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  };

  // + adds an empty entry at the end; copy puts a copy of the entry right after it.
  const addEmptyAddRow = () => setAddRows((prev) => [...prev, newAddLedgerRow()]);
  const copyAddRow = (key: string) => {
    setAddRows((prev) => {
      const index = prev.findIndex((row) => row.key === key);
      if (index < 0) return prev;
      const copy = { ...prev[index], key: newAddLedgerRowKey() };
      if (addAutoDate) copy.date = lastDayOfNextMonth(prev[index].date);
      return [...prev.slice(0, index + 1), copy, ...prev.slice(index + 1)];
    });
  };
  const removeAddRow = (key: string) => {
    setAddRows((prev) => (prev.length > 1 ? prev.filter((row) => row.key !== key) : prev));
  };

  const shiftSelectAccrual = useShiftSelect<string>();
  const shiftSelectOrder = useShiftSelect<string>();
  const toggleAccrualSelect = (rowId: string, checked: boolean) => {
    setSelectedAccrualIds((prev) => {
      const next = new Set(prev);
      if (checked) {
        next.add(rowId);
      } else {
        next.delete(rowId);
      }
      return next;
    });
  };

  const toggleOrderSelect = (rowId: string, checked: boolean) => {
    setSelectedOrderIds((prev) => {
      const next = new Set(prev);
      if (checked) {
        next.add(rowId);
      } else {
        next.delete(rowId);
      }
      return next;
    });
  };

  const handleOpenAddLedger = () => {
    resetAddLedgerForm();
    setIsAddLedgerDialogOpen(true);
  };

  const handleCloseAddLedger = () => {
    setIsAddLedgerDialogOpen(false);
    resetAddLedgerForm();
  };

  const handleSaveAddLedger = async () => {
    if (!statementData?.payment?.paymentId) {
      alert(lt('Payment ID is missing'));
      return;
    }
    const paymentId = statementData.payment.paymentId;

    // Check every entry before saving any.
    const prepared: Array<{ row: AddLedgerRow; isoDate?: string; accrual: number | null; order: number | null; comment?: string }> = [];
    for (let i = 0; i < addRows.length; i++) {
      const row = addRows[i];
      const accrualValue = row.accrual ? parseFloat(row.accrual) : null;
      const orderValue = row.order ? parseFloat(row.order) : null;
      if ((!accrualValue || accrualValue === 0) && (!orderValue || orderValue === 0)) {
        alert(lt('Entry {v0}: either Accrual or Order must be provided and cannot be zero', { v0: i + 1 }));
        return;
      }
      let isoDate: string | undefined;
      if (row.date) {
        const m = row.date.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
        if (!m) {
          alert(lt('Entry {v0}: the date must be dd.mm.yyyy', { v0: i + 1 }));
          return;
        }
        isoDate = `${m[3]}-${m[2]}-${m[1]}`;
      }
      const comment = addAutoDescription ? autoLedgerDescription(row.date) : row.comment.trim();
      prepared.push({ row, isoDate, accrual: accrualValue, order: orderValue, comment: comment || undefined });
    }

    setIsAddingLedger(true);
    const newEntries: any[] = [];
    const savedKeys = new Set<string>();
    let failure: string | null = null;
    // One request per entry, in order; stops at the first failure and keeps the unsaved entries open.
    for (let i = 0; i < prepared.length; i++) {
      const item = prepared[i];
      try {
        const response = await fetch('/api/payments-ledger', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            paymentId,
            effectiveDate: item.isoDate,
            accrual: item.accrual,
            order: item.order,
            comment: item.comment,
          }),
        });
        if (!response.ok) {
          const error = await response.json().catch(() => ({}));
          throw new Error(error.error || 'Failed to create ledger entry');
        }
        const result = await response.json();
        const created = Array.isArray(result) ? result[0] : result;
        if (created) {
          newEntries.push({
            id: Number(created.id),
            effectiveDate: created.effective_date || created.effectiveDate,
            accrual: created.accrual ? Number(created.accrual) : 0,
            order: created.order ? Number(created.order) : 0,
            confirmed: created.confirmed ?? false,
            comment: created.comment,
            userEmail: created.user_email || created.userEmail,
            createdAt: created.created_at || created.createdAt,
          });
        }
        savedKeys.add(item.row.key);
      } catch (error: any) {
        console.error('Error adding ledger entry:', error);
        failure = lt('Entry {v0} was not saved: {v1}', { v0: i + 1, v1: error?.message || lt('Failed to add ledger entry') });
        break;
      }
    }

    if (newEntries.length > 0) {
      setStatementData((prev: any) =>
        prev ? { ...prev, ledgerEntries: [...(prev.ledgerEntries || []), ...newEntries] } : prev
      );
      if (broadcastChannel) {
        broadcastChannel.postMessage({
          type: 'ledger-updated',
          paymentId,
          ledgerId: newEntries[newEntries.length - 1].id,
          timestamp: Date.now(),
        });
      }
    }

    if (failure) {
      setAddRows((prev) => prev.filter((row) => !savedKeys.has(row.key)));
      setIsAddingLedger(false);
      alert(
        newEntries.length > 0
          ? lt('{v0} entries were saved. {v1}', { v0: newEntries.length, v1: failure })
          : failure
      );
      return;
    }

    handleCloseAddLedger();
  };

  // Adjustment handlers
  const resetAdjustmentForm = () => {
    setEditingAdjustmentId(null);
    setAdjEffectiveDate('');
    setAdjAmount('');
    setAdjComment('');
    setAdjFaceCurrency('');
    setAdjFaceAmount('');
    setAdjManualRate('');
    setIsSavingAdjustment(false);
    setAdjNominalPreview(null);
  };

  const handleOpenAddAdjustment = () => {
    resetAdjustmentForm();
    setIsAdjustmentDialogOpen(true);
  };

  const handleOpenEditAdjustment = (adjustmentId: number) => {
    const adj = (statementData?.adjustments || []).find((a: any) => a.id === adjustmentId);
    if (!adj) return;
    resetAdjustmentForm();
    setEditingAdjustmentId(adj.id);
    // Format date as dd.mm.yyyy
    const d = adj.effectiveDate ? new Date(adj.effectiveDate) : null;
    if (d && !isNaN(d.getTime())) {
      const day = String(d.getDate()).padStart(2, '0');
      const month = String(d.getMonth() + 1).padStart(2, '0');
      setAdjEffectiveDate(`${day}.${month}.${d.getFullYear()}`);
    } else {
      setAdjEffectiveDate('');
    }
    setAdjAmount(adj.amount ? String(adj.amount) : '');
    setAdjComment(adj.comment || '');
    setAdjFaceCurrency(adj.faceCurrencyCode || '');
    setAdjFaceAmount(adj.faceAmount ? String(adj.faceAmount) : '');
    setAdjManualRate(adj.manualRate ? String(adj.manualRate) : '');
    setIsAdjustmentDialogOpen(true);
  };

  const handleCloseAdjustmentDialog = () => {
    setIsAdjustmentDialogOpen(false);
    resetAdjustmentForm();
  };

  const handleSaveAdjustment = async () => {
    if (!statementData?.payment?.paymentId) {
      alert(lt('Payment ID is missing'));
      return;
    }

    const useFaceCurrency = adjFaceCurrency && adjFaceAmount && parseFloat(adjFaceAmount) !== 0;

    if (!useFaceCurrency) {
      const amountValue = adjAmount ? parseFloat(adjAmount) : null;
      if (!amountValue || amountValue === 0) {
        alert(lt('Amount is required and cannot be zero (or provide face currency + face amount)'));
        return;
      }
    }

    setIsSavingAdjustment(true);
    try {
      const isEdit = editingAdjustmentId !== null;
      const payload: any = isEdit
        ? { id: editingAdjustmentId }
        : { paymentId: statementData.payment.paymentId };

      if (adjEffectiveDate) {
        const m = adjEffectiveDate.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
        payload.effectiveDate = m ? `${m[3]}-${m[2]}-${m[1]}` : adjEffectiveDate;
      }
      payload.comment = adjComment || undefined;

      if (useFaceCurrency) {
        payload.faceCurrencyCode = adjFaceCurrency;
        payload.faceAmount = parseFloat(adjFaceAmount);
        if (adjManualRate && parseFloat(adjManualRate) !== 0) {
          payload.manualRate = parseFloat(adjManualRate);
        } else {
          payload.manualRate = null;
        }
      } else {
        payload.amount = parseFloat(adjAmount);
        payload.faceCurrencyCode = null;
        payload.faceAmount = null;
        payload.manualRate = null;
      }

      const response = await fetch('/api/adjustments', {
        method: isEdit ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || `Failed to ${isEdit ? 'update' : 'create'} adjustment`);
      }

      const result = await response.json();
      const saved = Array.isArray(result) ? result[0] : result;

      if (saved && statementData) {
        const adjObj = {
          id: Number(saved.id),
          effectiveDate: saved.effective_date || saved.effectiveDate,
          amount: saved.amount ? Number(saved.amount) : 0,
          faceCurrencyCode: saved.face_currency_code || saved.faceCurrencyCode || null,
          faceAmount: saved.face_amount ? Number(saved.face_amount) : (saved.faceAmount ? Number(saved.faceAmount) : null),
          manualRate: saved.manual_rate ? Number(saved.manual_rate) : (saved.manualRate ? Number(saved.manualRate) : null),
          nominalAmount: saved.nominal_amount ? Number(saved.nominal_amount) : (saved.nominalAmount ? Number(saved.nominalAmount) : (saved.amount ? Number(saved.amount) : 0)),
          comment: saved.comment,
          userEmail: saved.user_email || saved.userEmail,
          createdAt: saved.created_at || saved.createdAt,
        };

        if (isEdit) {
          setStatementData({
            ...statementData,
            adjustments: (statementData.adjustments || []).map((a: any) =>
              a.id === editingAdjustmentId ? adjObj : a
            ),
          });
        } else {
          setStatementData({
            ...statementData,
            adjustments: [...(statementData.adjustments || []), adjObj],
          });
        }
      }

      handleCloseAdjustmentDialog();
    } catch (error: any) {
      console.error('Error saving adjustment:', error);
      alert(error.message || lt('Failed to save adjustment'));
    } finally {
      setIsSavingAdjustment(false);
    }
  };

  const handleDeleteAdjustment = async (adjustmentId: number) => {
    if (!confirm(lt('Delete this adjustment?'))) return;
    try {
      const response = await fetch(`/api/adjustments?id=${adjustmentId}`, { method: 'DELETE' });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to delete adjustment');
      }
      if (statementData) {
        setStatementData({
          ...statementData,
          adjustments: (statementData.adjustments || []).filter((a: any) => a.id !== adjustmentId),
        });
      }
    } catch (error: any) {
      console.error('Error deleting adjustment:', error);
      alert(error.message || lt('Failed to delete adjustment'));
    }
  };

  const handleAddAccrualOrderFromPayments = async () => {
    if (!statementData?.payment?.paymentId) {
      alert(lt('Payment ID is missing'));
      return;
    }

    const selectedRows = mergedTransactions.filter((row) =>
      row.type === 'bank' && (selectedAccrualIds.has(row.id) || selectedOrderIds.has(row.id))
    );

    if (selectedRows.length === 0) {
      alert(lt('Select at least one payment row for accrual/order'));
      return;
    }

    setIsAoSubmitting(true);
    try {
      const entries: Array<{
        paymentId: string;
        effectiveDate?: string;
        accrual: number | null;
        order: number | null;
      }> = [];

      for (const row of selectedRows) {
        const accrual = selectedAccrualIds.has(row.id) ? Math.abs(row.payment) : null;
        const order = selectedOrderIds.has(row.id) ? Math.abs(row.payment) : null;
        if (!accrual && !order) continue;
        entries.push({
          paymentId: statementData.payment.paymentId,
          effectiveDate: toIsoDateFromDisplay(row.date) || undefined,
          accrual,
          order,
        });
      }

      if (entries.length === 0) {
        alert(lt('No valid A/O rows selected'));
        return;
      }

      const response = await fetch('/api/payments-ledger/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entries }),
      });

      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(result.error || 'Failed to add accrual/order entries');
      }

      const refreshed = await fetch(`/api/payment-statement?paymentId=${statementData.payment.paymentId}`);
      if (refreshed.ok) {
        const refreshedData = await refreshed.json();
        setStatementData(refreshedData);
      }

      if (broadcastChannel) {
        broadcastChannel.postMessage({
          type: 'ledger-updated',
          paymentId: statementData.payment.paymentId,
          timestamp: Date.now(),
        });
      }

      setSelectedAccrualIds(new Set());
      setSelectedOrderIds(new Set());
    } catch (error: any) {
      console.error('Error adding accrual/order entries:', error);
      alert(error.message || lt('Failed to add accrual/order entries'));
    } finally {
      setIsAoSubmitting(false);
    }
  };

  const handleEditEntry = (row: TransactionRow) => {
    if (row.type === 'ledger' && row.ledgerId) {
      setEditingEntry({
        id: row.ledgerId,
        paymentId: statementData.payment.paymentId,
        date: row.date,
        accrual: row.accrual,
        order: row.order,
        comment: row.comment === '-' ? '' : row.comment
      });
      setNewPaymentId(statementData.payment.paymentId);
      setNewDate(row.date); // keep as dd.mm.yyyy
      setNewAccrual(row.accrual.toString());
      setNewOrder(row.order.toString());
      setNewComment(row.comment === '-' ? '' : row.comment);
      setPaymentSearch('');
      
      // Fetch current payment details
      const payment = allPayments.find(p => p.paymentId === statementData.payment.paymentId);
      if (payment) {
        setPaymentDetails({
          counteragent: payment.counteragent,
          project: payment.project,
          job: payment.job,
          financialCode: payment.financialCode,
          currency: payment.currency,
          incomeTax: payment.incomeTax
        });
      }
      
      setIsEditDialogOpen(true);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingEntry || !newPaymentId) return;

    // Validate date format before saving
    if (!newDate) {
      alert(lt('Effective Date is required'));
      return;
    }
    const dateMatch = newDate.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
    if (!dateMatch) {
      alert(lt('Effective Date must be in dd.mm.yyyy format'));
      return;
    }

    // Close confirmation and start saving
    setShowConfirmation(false);
    setIsSaving(true);
    try {
      const isoDate = `${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}`;
      const response = await fetch(`/api/payments-ledger/${editingEntry.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentId: newPaymentId,
          effectiveDate: isoDate,
          accrual: parseFloat(newAccrual) || 0,
          order: parseFloat(newOrder) || 0,
          comment: newComment || null
        })
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to update entry');
      }

      console.log('[Payment Statement] Update successful, updating local state...');
      console.log('[Payment Statement] statementData structure:', statementData ? Object.keys(statementData) : 'null');

      // Update the statement data locally without full page reload
      if (statementData && statementData.ledgerEntries) {
        console.log('[Payment Statement] Updating ledgerEntries, entry ID:', editingEntry.id);
        
        const updatedLedgerEntries = statementData.ledgerEntries.map((entry: any) => {
          if (entry.id === editingEntry.id) {
            console.log('[Payment Statement] Found matching entry, updating...');
            // Update the changed entry
            return {
              ...entry,
              effectiveDate: isoDate,
              accrual: parseFloat(newAccrual) || 0,
              order: parseFloat(newOrder) || 0,
              comment: newComment || null
            };
          }
          return entry;
        });

        console.log('[Payment Statement] Updated ledger entries count:', updatedLedgerEntries.length);

        // Update state with new data
        setStatementData({
          ...statementData,
          ledgerEntries: updatedLedgerEntries
        });

        console.log('[Payment Statement] State updated, broadcasting to other tabs...');

        // Broadcast the update to other tabs/windows
        if (broadcastChannel) {
          const message = {
            type: 'ledger-updated',
            paymentId: newPaymentId,
            ledgerId: editingEntry.id,
            timestamp: Date.now()
          };
          console.log('[Payment Statement] Broadcasting message:', message);
          broadcastChannel.postMessage(message);
        } else {
          console.log('[Payment Statement] BroadcastChannel not available');
        }
      } else {
        console.warn('[Payment Statement] Cannot update: statementData or ledgerEntries missing');
        console.log('[Payment Statement] statementData:', statementData);
      }

      // Close dialog
      setIsEditDialogOpen(false);
      setEditingEntry(null);
    } catch (error: any) {
      console.error('Error updating ledger entry:', error);
      alert(error.message || lt('Failed to update entry'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteEntry = async () => {
    if (!editingEntry) return;
    if (!confirm(lt('Delete this ledger entry? This will hide it from reports and statements.'))) {
      return;
    }
    setIsDeleting(true);
    try {
      const response = await fetch(`/api/payments-ledger?id=${editingEntry.id}`, {
        method: 'DELETE'
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to delete entry');
      }

      if (statementData && statementData.ledgerEntries) {
        const updatedLedgerEntries = statementData.ledgerEntries.filter((entry: any) => entry.id !== editingEntry.id);
        setStatementData({
          ...statementData,
          ledgerEntries: updatedLedgerEntries
        });

        if (broadcastChannel) {
          broadcastChannel.postMessage({
            type: 'ledger-deleted',
            paymentId: statementData.payment.paymentId,
            ledgerId: editingEntry.id,
            timestamp: Date.now(),
          });
        }
      }

      setIsEditDialogOpen(false);
      setEditingEntry(null);
    } catch (error: any) {
      console.error('Error deleting ledger entry:', error);
      alert(error.message || lt('Failed to delete ledger entry'));
    } finally {
      setIsDeleting(false);
    }
  };

  const handleCancelEdit = () => {
    setIsEditDialogOpen(false);
    setEditingEntry(null);
    setNewPaymentId('');
    setNewDate('');
    setNewAccrual('');
    setNewOrder('');
    setNewComment('');
    setPaymentSearch('');
    setPaymentDetails(null);
    setShowConfirmation(false);
  };

  const viewLedgerRecord = async (ledgerId: number) => {
    setLoadingLedgerRecord(true);
    setViewingLedgerRecord(null);
    setIsLedgerRecordDialogOpen(true);
    try {
      const response = await fetch(`/api/payments-ledger/${ledgerId}`);
      if (!response.ok) {
        const text = await response.text();
        throw new Error(text || 'Failed to fetch ledger record');
      }
      const result = await response.json();
      setViewingLedgerRecord(result);
    } catch (error: any) {
      alert(error?.message || lt('Failed to fetch ledger record'));
      setIsLedgerRecordDialogOpen(false);
    } finally {
      setLoadingLedgerRecord(false);
    }
  };

  const viewAuditLog = async (table: string, recordId: number, title: string) => {
    setIsAuditDialogOpen(true);
    setLoadingAudit(true);
    setAuditTitle(title);
    try {
      const response = await fetch(`/api/audit?table=${encodeURIComponent(table)}&recordId=${recordId}`);
      if (response.ok) {
        const logs = await response.json();
        setAuditLogs(Array.isArray(logs) ? logs : []);
      } else {
        setAuditLogs([]);
      }
    } catch (error) {
      console.error('Error fetching audit logs:', error);
      setAuditLogs([]);
    } finally {
      setLoadingAudit(false);
    }
  };

  const viewBankAuditLog = async (recordId: number) => {
    setIsAuditDialogOpen(true);
    setLoadingAudit(true);
    setAuditTitle('Bank Transaction Audit Log');
    try {
      const response = await fetch(
        `/api/audit?table=${encodeURIComponent(BANK_AUDIT_TABLE)}&recordId=${recordId}`
      );
      const logs = response.ok ? await response.json() : [];
      setAuditLogs(Array.isArray(logs) ? logs : []);
    } catch (error) {
      console.error('Error fetching bank audit logs:', error);
      setAuditLogs([]);
    } finally {
      setLoadingAudit(false);
    }
  };

  const openBankEditDialog = async (bankUuid?: string | null, partId?: number | null) => {
    if (!bankUuid) return;
    setIsBankEditDialogOpen(true);
    setBankEditLoading(true);
    setBankEditId(null);
    setBankEditData([]);
    try {
      const response = await fetch(`/api/bank-transactions?recordUuid=${encodeURIComponent(bankUuid)}`);
      if (!response.ok) {
        const text = await response.text();
        throw new Error(text || 'Failed to fetch bank transaction');
      }
      const result = await response.json();
      const records = Array.isArray(result) ? result : Array.isArray(result?.data) ? result.data : [];
      const mapped = records.map((row: any) => ({
        id: row.id,
        uuid: row.uuid,
        accountUuid: row.bank_account_uuid || row.accountUuid || '',
        accountCurrencyUuid: row.account_currency_uuid || row.accountCurrencyUuid || '',
        accountCurrencyCode: row.account_currency_code || row.accountCurrencyCode || null,
        accountCurrencyAmount: row.account_currency_amount || row.accountCurrencyAmount || null,
        paymentUuid: row.payment_uuid || row.paymentUuid || null,
        counteragentUuid: row.counteragent_uuid || row.counteragentUuid || null,
        projectUuid: row.project_uuid || row.projectUuid || null,
        financialCodeUuid: row.financial_code_uuid || row.financialCodeUuid || null,
        nominalCurrencyUuid: row.nominal_currency_uuid || row.nominalCurrencyUuid || null,
        nominalAmount: row.nominal_amount || row.nominalAmount || null,
        date: row.transaction_date || row.date || '',
        correctionDate: row.correction_date || row.correctionDate || null,
        exchangeRate: row.exchange_rate || row.exchangeRate || null,
        nominalExchangeRate: row.nominal_exchange_rate || row.nominalExchangeRate || null,
        usdGelRate: row.usd_gel_rate ?? row.usdGelRate ?? null,
        id1: row.id1 || row.dockey || null,
        id2: row.id2 || row.entriesid || null,
        batchId: row.batch_id || row.batchId || null,
        recordUuid: row.raw_record_uuid || row.recordUuid || '',
        counteragentAccountNumber: row.counteragent_account_number ? String(row.counteragent_account_number) : null,
        description: row.description || null,
        processingCase: row.processing_case || row.processingCase || null,
        appliedRuleId: row.applied_rule_id || row.appliedRuleId || null,
        parsingLock: row.parsing_lock ?? row.parsingLock ?? false,
        createdAt: toISO(toValidDate(row.created_at || row.createdAt)),
        updatedAt: toISO(toValidDate(row.updated_at || row.updatedAt)),
        isBalanceRecord: row.is_balance_record || row.isBalanceRecord || false,
        accountNumber: row.account_number || row.accountNumber || null,
        bankName: row.bank_name || row.bankName || null,
        counteragentName: row.counteragent_name || row.counteragentName || null,
        projectIndex: row.project_index || row.projectIndex || null,
        financialCode: row.financial_code || row.financialCode || null,
        paymentId: row.payment_id || row.paymentId || null,
        nominalCurrencyCode: row.nominal_currency_code || row.nominalCurrencyCode || null,
      }));
      setBankEditData(mapped);
      if (mapped.length > 0) {
        // Every part of a split has the same bank transaction: open the part that was clicked
        const index = partId == null ? 0 : records.findIndex((row: any) => Number(row.batch_partition_id) === partId);
        if (index < 0) {
          throw new Error(lt('This split was changed meanwhile. Reload the page.'));
        }
        setBankEditId(Number(mapped[index].id));
      }
    } catch (error: any) {
      alert(error?.message || lt('Failed to fetch bank transaction'));
      setIsBankEditDialogOpen(false);
    } finally {
      setBankEditLoading(false);
    }
  };

  const viewBankRecord = async (uuid: string) => {
    setLoadingBankRecord(true);
    setViewingBankRecord(null);
    setIsBankRecordDialogOpen(true);
    try {
      const response = await fetch(`/api/bank-transactions/raw-record/${uuid}`);
      if (!response.ok) {
        const text = await response.text();
        throw new Error(text || 'Failed to fetch bank record');
      }
      const result = await response.json();
      setViewingBankRecord(result);
    } catch (error: any) {
      alert(error?.message || lt('Failed to fetch bank record'));
      setIsBankRecordDialogOpen(false);
    } finally {
      setLoadingBankRecord(false);
    }
  };

  const updateBankRecordParsingLock = async (checked: boolean) => {
    if (!viewingBankRecord?.id) return;
    setIsBankLockUpdating(true);
    try {
      const response = await fetch(`/api/bank-transactions/parsing-lock/${viewingBankRecord.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ parsing_lock: checked }),
      });
      if (!response.ok) {
        const text = await response.text();
        throw new Error(text || 'Failed to update parsing lock');
      }
      setViewingBankRecord((prev: any) => ({
        ...prev,
        parsing_lock: checked,
      }));
    } catch (error: any) {
      alert(error?.message || lt('Failed to update parsing lock'));
    } finally {
      setIsBankLockUpdating(false);
    }
  };

  const filteredPayments = allPayments.filter(p => {
    if (!paymentSearch) return true;
    const searchLower = paymentSearch.toLowerCase();
    return (
      p.paymentId.toLowerCase().includes(searchLower) ||
      p.counteragent.toLowerCase().includes(searchLower) ||
      p.project.toLowerCase().includes(searchLower)
    );
  });


  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-lg">{lt('Loading statement...')}</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-red-600">{error}</div>
      </div>
    );
  }

  if (!statementData) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-gray-500">{lt('No data available')}</div>
      </div>
    );
  }

  const handleExportXlsx = () => {
    const fmtNum = (v: number | null | undefined) => (v == null ? '' : Number(Number(v).toFixed(2)));
    const toExcelDateSerial = (value: unknown): number | string => {
      if (!value) return '';
      const { normalizeToIsoDate } = require('@/lib/date-normalization');
      const dateValue = typeof value === 'string' ? value.trim() : value;
      
      if (typeof dateValue === 'string') {
        const isoDate = normalizeToIsoDate(dateValue);
        if (!isoDate) return dateValue;
        const utcMillis = Date.parse(`${isoDate}T00:00:00Z`);
        if (Number.isNaN(utcMillis)) return dateValue;
        return (utcMillis - Date.UTC(1899, 11, 30)) / 86400000;
      }
      
      if (dateValue instanceof Date) {
        if (Number.isNaN(dateValue.getTime())) return '';
        const isoStr = dateValue.toISOString().split('T')[0];
        const utcMillis = Date.parse(`${isoStr}T00:00:00Z`);
        if (Number.isNaN(utcMillis)) return '';
        return (utcMillis - Date.UTC(1899, 11, 30)) / 86400000;
      }
      
      return String(dateValue);
    };
    const rows: any[] = filteredTransactions.map(row => ({
      'Date': toExcelDateSerial(row.date),
      'Type': row.type,
      'Accrual': fmtNum(row.accrual),
      'Payment': fmtNum(row.payment),
      'Order': fmtNum(row.order),
      'PPC': fmtNum(row.ppc),
      'Paid %': fmtNum(row.paidPercent),
      'Due': fmtNum(row.due),
      'Balance': fmtNum(row.balance),
      'Confirmed': row.confirmed == null ? '' : row.confirmed ? 'Yes' : 'No',
      'Comment': row.comment ?? '',
      'User': row.user ?? '',
      'CA Account': row.caAccount ?? '',
      'Account': row.account ?? '',
      'Batch ID': row.batchId ?? '',
      'ID1': row.id1 ?? '',
      'ID2': row.id2 ?? '',
      'Created At': toExcelDateSerial(row.createdAt),
    } as any));
    const ws = XLSX.utils.json_to_sheet(rows);
    
    // Apply date formatting to Date and Created At columns
    const dateColumns = [0, 17]; // Column A (Date) and Column R (Created At)
    Object.keys(ws).forEach(key => {
      if (key.startsWith('!')) return; // Skip meta keys
      const cell = ws[key];
      if (!cell) return;
      
      const col = XLSX.utils.decode_col(key.match(/[A-Z]+/)?.[0] || 'A');
      if (dateColumns.includes(col) && typeof cell.v === 'number') {
        cell.t = 'n'; // Ensure numeric type
        cell.z = 'dd.mm.yyyy'; // Apply date format
      }
    });
    
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Statement');
    const payId = statementData.payment.paymentId ?? 'export';
    const dateStr = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `payment_statement_${payId}_${dateStr}.xlsx`);
  };

  return (
    <div className="min-h-screen bg-white">
      <div className="w-full">
        <div className="space-y-6">
          {/* Header */}
          <div className="border-b pb-4 flex items-start justify-between">
            <div>
              <h1 className="text-2xl font-bold">{lt('Payment Statement')}</h1>
              <p className="text-gray-600 mt-1">{lt('Payment ID:')}{' '}{statementData.payment.paymentId}</p>
            </div>
            <Button variant="outline" size="sm" onClick={handleExportXlsx}>
              <T k="toolbar.exportXlsx" />
            </Button>
          </div>

          {/* Payment Info */}
          <div className="bg-gray-50 p-4 rounded-lg">
            <h3 className="font-semibold mb-3 text-lg">{lt('Payment Information')}</h3>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4 text-sm">
              <div>
                <span className="text-gray-600 block">{lt('Payment ID')}</span>
                <span className="font-medium">{statementData.payment.paymentId}</span>
              </div>
              <div>
                <span className="text-gray-600 block">{lt('Project')}</span>
                <span className="font-medium">{statementData.payment.project || '-'}</span>
              </div>
              <div>
                <span className="text-gray-600 block">{lt('Counteragent')}</span>
                <span className="font-medium">{statementData.payment.counteragent || '-'}</span>
              </div>
              <div>
                <span className="text-gray-600 block">{lt('Counteragent ID')}</span>
                <span className="font-medium">{statementData.payment.counteragentId || '-'}</span>
              </div>
              <div>
                <span className="text-gray-600 block">{lt('Financial Code')}</span>
                <span className="font-medium">{statementData.payment.financialCode || '-'}</span>
              </div>
              <div>
                <span className="text-gray-600 block">{lt('Job')}</span>
                <span className="font-medium">{statementData.payment.job || '-'}</span>
              </div>
              <div>
                <span className="text-gray-600 block">{lt('Floors')}</span>
                <span className="font-medium">{statementData.payment.floors}</span>
              </div>
              <div>
                <span className="text-gray-600 block">{lt('Currency')}</span>
                <span className="font-medium">{statementData.payment.currency || '-'}</span>
              </div>
              <div>
                <span className="text-gray-600 block">{lt('Income Tax')}</span>
                <span className="font-medium">{statementData.payment.incomeTax ? lt('✓ Yes') : lt('✗ No')}</span>
              </div>
            </div>
          </div>

          {/* Merged Payment Transactions */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-semibold text-lg">
                {lt('Payment Transactions')} 
                <span className="ml-2 text-sm font-normal text-gray-600">
                  ({filteredTransactions.length}{filters.size > 0 ? ` of ${mergedTransactions.length}` : ''} {filteredTransactions.length === 1 ? 'entry' : 'entries'})
                </span>
              </h3>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleOpenAddLedger}
                  className="flex items-center gap-2 px-3 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 transition-colors"
                  title={lt('Add ledger entry')}
                >
                  <Plus className="h-4 w-4" />
                  {lt('Add Ledger')}
                </button>
                <button
                  onClick={handleOpenAddAdjustment}
                  className="flex items-center gap-2 px-3 py-2 bg-purple-600 text-white rounded hover:bg-purple-700 transition-colors"
                  title={lt('Add adjustment')}
                >
                  <Plus className="h-4 w-4" />
                  {lt('Add Adjustment')}
                </button>
                <button
                  onClick={handleAddAccrualOrderFromPayments}
                  className="flex items-center gap-2 px-3 py-2 bg-emerald-600 text-white rounded hover:bg-emerald-700 transition-colors"
                  disabled={isAoSubmitting}
                  title={lt('Add accrual/order from selected payment rows')}
                >
                  <Plus className="h-4 w-4" />
                  {isAoSubmitting ? lt('Adding...') : '+A&O'}
                </button>
              </div>
            </div>
            <div className="flex items-center justify-between mb-3">
              <div />
              <div className="flex items-center gap-2">
                <ClearFiltersButton
                  activeCount={filters.size}
                  onClear={() => setFilters(new Map())}
                />
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" size="sm">
                      <T k="toolbar.columns" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-56">
                    <div className="space-y-2">
                      <h4 className="font-medium text-sm">{lt('Toggle Columns')}</h4>
                      {columns.map((col) => (
                        <div key={col.key} className="flex items-center space-x-2">
                          <Checkbox
                            id={`payment-statement-column-${col.key}`}
                            checked={col.visible}
                            onCheckedChange={() => handleToggleColumn(col.key)}
                          />
                          <label
                            htmlFor={`payment-statement-column-${col.key}`}
                            className="text-sm cursor-pointer"
                          >
                            <ColumnName label={col.label} />
                          </label>
                        </div>
                      ))}
                    </div>
                  </PopoverContent>
                </Popover>
              </div>
            </div>
            {filteredTransactions.length > 0 ? (
              <div className="border rounded-lg overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm" style={{ tableLayout: 'fixed' }}>
                    <thead className="bg-gray-100">
                      <tr>
                        {(() => {
                          const eligibleIds = filteredTransactions
                            .filter((row) => row.type === 'bank' && row.payment !== 0)
                            .map((row) => row.id);
                          const allAccrualSelected =
                            eligibleIds.length > 0 && eligibleIds.every((id) => selectedAccrualIds.has(id));
                          const allOrderSelected =
                            eligibleIds.length > 0 && eligibleIds.every((id) => selectedOrderIds.has(id));
                          return (
                            <>
                              <th
                                className="px-2 py-3 font-semibold text-center bg-red-100 text-red-700"
                                style={{ width: '70px' }}
                                title={lt('Accrual selector')}
                              >
                                <div className="flex items-center justify-center gap-2">
                                  A
                                  <Checkbox
                                    checked={allAccrualSelected}
                                    disabled={isAoSubmitting || eligibleIds.length === 0}
                                    onCheckedChange={(checked) => {
                                      setSelectedAccrualIds(
                                        checked ? new Set(eligibleIds) : new Set()
                                      );
                                    }}
                                  />
                                </div>
                              </th>
                              <th
                                className="px-2 py-3 font-semibold text-center bg-yellow-100 text-yellow-800"
                                style={{ width: '70px' }}
                                title={lt('Order selector')}
                              >
                                <div className="flex items-center justify-center gap-2">
                                  O
                                  <Checkbox
                                    checked={allOrderSelected}
                                    disabled={isAoSubmitting || eligibleIds.length === 0}
                                    onCheckedChange={(checked) => {
                                      setSelectedOrderIds(
                                        checked ? new Set(eligibleIds) : new Set()
                                      );
                                    }}
                                  />
                                </div>
                              </th>
                            </>
                          );
                        })()}
                        {columns.filter(col => col.visible).map((column) => (
                          <th
                            key={column.key}
                            draggable
                            onDragStart={(e) => handleDragStart(e, column.key)}
                            onDragOver={(e) => handleDragOver(e, column.key)}
                            onDrop={(e) => handleDrop(e, column.key)}
                            className={`px-4 py-3 font-semibold relative cursor-move select-none ${
                              column.align === 'right' ? 'text-right' : 'text-left'
                            } ${dragOverColumn === column.key ? 'bg-blue-100' : ''}`}
                            style={{
                              width: `${column.width}px`,
                              minWidth: `${column.width}px`,
                              maxWidth: `${column.width}px`,
                            }}
                          >
                            <div className="flex items-center gap-1">
                              <span className={column.align === 'right' ? 'ml-auto' : ''}><ColumnName label={column.label} /></span>
                              {column.filterable && (
                                <ColumnFilterPopover
                                  columnKey={column.key as string}
                                  columnLabel={column.label}
                                  values={columnValues.get(column.key as string) || []}
                                  activeFilter={filters.get(column.key as string)}
                                  onAdvancedFilterChange={(filter) => handleAdvancedFilterChange(column.key, filter)}
                                  onFilterChange={(values) => handleFilterChange(column.key, values)}
                                  onSort={(direction) => {
                                    setSortColumn(column.key);
                                    setSortDirection(direction);
                                  }}
                                  columnFormat={column.format}
                                  renderValue={renderFilterValue}
                                />
                              )}
                              <div
                                className="absolute right-0 top-0 bottom-0 w-1 cursor-col-resize hover:bg-blue-500 z-10"
                                onMouseDown={(e) => handleResizeStart(e, column.key)}
                                onClick={(e) => e.stopPropagation()}
                              />
                            </div>
                          </th>
                        ))}
                        <th className="px-4 py-3 font-semibold text-left" style={{ width: '70px' }}>
                          {lt('View')}
                        </th>
                        <th className="px-4 py-3 font-semibold text-left" style={{ width: '70px' }}>
                          {lt('Logs')}
                        </th>
                        <th className="px-4 py-3 font-semibold text-left" style={{ width: '90px' }}>
                          <ColumnName label="Actions" />
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredTransactions.map((row, index) => (
                        <tr key={row.id} className={index % 2 === 0 ? 'bg-white' : 'bg-gray-50'}>
                          {(() => {
                            const canSelect = row.type === 'bank' && row.payment !== 0;
                            return (
                              <>
                                <td
                                  className="px-2 py-3 text-center bg-red-100"
                                  style={{ width: '70px' }}
                                >
                                  {canSelect ? (
                                    <Checkbox
                                      checked={selectedAccrualIds.has(row.id)}
                                      {...shiftSelectAccrual(row.id, () => filteredTransactions.filter((r) => r.type === 'bank' && r.payment !== 0).map((r) => r.id), selectedAccrualIds.has(row.id), applyToSet(setSelectedAccrualIds))}
                                      disabled={isAoSubmitting}
                                      onCheckedChange={(checked) => toggleAccrualSelect(row.id, Boolean(checked))}
                                    />
                                  ) : (
                                    <span className="text-gray-300">-</span>
                                  )}
                                </td>
                                <td
                                  className="px-2 py-3 text-center bg-yellow-100"
                                  style={{ width: '70px' }}
                                >
                                  {canSelect ? (
                                    <Checkbox
                                      checked={selectedOrderIds.has(row.id)}
                                      {...shiftSelectOrder(row.id, () => filteredTransactions.filter((r) => r.type === 'bank' && r.payment !== 0).map((r) => r.id), selectedOrderIds.has(row.id), applyToSet(setSelectedOrderIds))}
                                      disabled={isAoSubmitting}
                                      onCheckedChange={(checked) => toggleOrderSelect(row.id, Boolean(checked))}
                                    />
                                  ) : (
                                    <span className="text-gray-300">-</span>
                                  )}
                                </td>
                              </>
                            );
                          })()}
                          {columns.filter(col => col.visible).map((column) => {
                            let displayValue: any = row[column.key];

                            if (column.key === 'confirmed') {
                              displayValue =
                                displayValue === null || displayValue === undefined
                                  ? ''
                                  : displayValue
                                    ? 'Yes'
                                    : 'No';
                            }

                            // Format numeric values
                            if (column.align === 'right' && typeof displayValue === 'number') {
                              // Show blank for 0.00 in accrual, order, payment, and ppc columns
                              if ((column.key === 'accrual' || column.key === 'order' || column.key === 'payment' || column.key === 'ppc') && displayValue === 0) {
                                displayValue = '';
                              } else if (column.key === 'paidPercent') {
                                displayValue = `${displayValue.toFixed(2)}%`;
                              } else {
                                displayValue = displayValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                              }
                            }
                            
                            return (
                              <td
                                key={column.key}
                                className={`px-4 py-3 ${
                                  column.align === 'right' ? 'text-right font-mono' : 'text-left'
                                }`}
                                style={{
                                  width: `${column.width}px`,
                                  minWidth: `${column.width}px`,
                                  maxWidth: `${column.width}px`,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {displayValue}
                              </td>
                            );
                          })}
                          <td className="px-4 py-3" style={{ width: '70px' }}>
                            {row.type === 'ledger' && row.ledgerId && (
                              <button
                                onClick={() => viewLedgerRecord(row.ledgerId as number)}
                                className="p-1 hover:bg-gray-200 rounded"
                                title={lt('View ledger record')}
                              >
                                <Eye className="h-4 w-4 text-gray-700" />
                              </button>
                            )}
                            {row.type === 'bank' && row.bankUuid && (
                              <button
                                onClick={() => viewBankRecord(row.bankUuid as string)}
                                className="p-1 hover:bg-gray-200 rounded"
                                title={lt('View bank transaction')}
                              >
                                <Eye className="h-4 w-4 text-gray-700" />
                              </button>
                            )}
                          </td>
                          <td className="px-4 py-3" style={{ width: '70px' }}>
                            {row.type === 'ledger' && row.ledgerId && (
                              <button
                                onClick={() => viewAuditLog('payments_ledger', row.ledgerId as number, 'Ledger Audit Log')}
                                className="p-1 hover:bg-gray-200 rounded"
                                title={lt('View ledger audit log')}
                              >
                                <Info className="h-4 w-4 text-gray-700" />
                              </button>
                            )}
                            {row.type === 'bank' && row.bankId && (
                              <button
                                onClick={() => viewBankAuditLog(row.bankId as number)}
                                className="p-1 hover:bg-gray-200 rounded"
                                title={lt('View bank audit log')}
                              >
                                <Info className="h-4 w-4 text-gray-700" />
                              </button>
                            )}
                            {row.type === 'adjustment' && row.adjustmentId && (
                              <button
                                onClick={() => viewAuditLog('payment_adjustments', row.adjustmentId as number, 'Adjustment Audit Log')}
                                className="p-1 hover:bg-gray-200 rounded"
                                title={lt('View adjustment audit log')}
                              >
                                <Info className="h-4 w-4 text-gray-700" />
                              </button>
                            )}
                          </td>
                          <td className="px-4 py-3" style={{ width: '90px' }}>
                            {row.type === 'ledger' && row.ledgerId && (
                              <button
                                onClick={() => handleEditEntry(row)}
                                className="p-1 hover:bg-gray-200 rounded"
                                title={lt('Edit entry')}
                              >
                                <Edit2 className="h-4 w-4 text-blue-600" />
                              </button>
                            )}
                            {row.type === 'bank' && row.bankUuid && (
                              <button
                                onClick={() => openBankEditDialog(row.bankUuid as string, row.batchPartitionId)}
                                className="p-1 hover:bg-gray-200 rounded"
                                title={lt('Edit bank transaction')}
                              >
                                <Edit2 className="h-4 w-4 text-blue-600" />
                              </button>
                            )}
                            {row.type === 'adjustment' && row.adjustmentId && (
                              <button
                                onClick={() => handleOpenEditAdjustment(row.adjustmentId as number)}
                                className="p-1 hover:bg-gray-200 rounded"
                                title={lt('Edit adjustment')}
                              >
                                <Edit2 className="h-4 w-4 text-blue-600" />
                              </button>
                            )}
                            {row.type === 'adjustment' && row.adjustmentId && (
                              <button
                                onClick={() => handleDeleteAdjustment(row.adjustmentId as number)}
                                className="p-1 hover:bg-gray-200 rounded"
                                title={lt('Delete adjustment')}
                              >
                                <X className="h-4 w-4 text-red-600" />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                      
                      {/* Totals Row */}
                      <tr className="bg-blue-50 font-bold border-t-2 border-blue-300">
                        <td className="px-2 py-3 bg-red-100" style={{ width: '70px' }}></td>
                        <td className="px-2 py-3 bg-yellow-100" style={{ width: '70px' }}></td>
                        {columns.filter(col => col.visible).map((column) => {
                          let totalValue: string | number = '';
                          
                          if (column.key === 'date') {
                            totalValue = 'TOTAL';
                          } else if (column.key === 'accrual') {
                            const total = filteredTransactions.reduce((sum, row) => sum + row.accrual, 0);
                            totalValue = total.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                          } else if (column.key === 'order') {
                            const total = filteredTransactions.reduce((sum, row) => sum + row.order, 0);
                            totalValue = total.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                          } else if (column.key === 'payment') {
                            const total = filteredTransactions.reduce((sum, row) => sum + row.payment, 0);
                            totalValue = total.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                          } else if (column.key === 'ppc') {
                            const total = filteredTransactions.reduce((sum, row) => sum + row.ppc, 0);
                            totalValue = total.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                          }
                          
                          return (
                            <td
                              key={column.key}
                              className={`px-4 py-3 ${
                                column.align === 'right' ? 'text-right font-mono' : 'text-left'
                              }`}
                              style={{
                                width: `${column.width}px`,
                                minWidth: `${column.width}px`,
                                maxWidth: `${column.width}px`,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {totalValue}
                            </td>
                          );
                        })}
                        <td className="px-4 py-3" style={{ width: '70px' }}></td>
                        <td className="px-4 py-3" style={{ width: '70px' }}></td>
                        <td className="px-4 py-3" style={{ width: '90px' }}></td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="text-center py-8 text-gray-500 border rounded-lg">{lt('No transactions found')}</div>
            )}
          </div>

          {/* Print Button */}
          <div className="flex justify-end pt-4 border-t">
            <button
              onClick={() => window.print()}
              className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 transition-colors"
            >
              {lt('Print Statement')}
            </button>
          </div>
        </div>
      </div>

      {/* Add Ledger Dialog: one or more entries */}
      {isAddLedgerDialogOpen && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg shadow-xl max-w-5xl w-full mx-4 max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 z-10 bg-white border-b px-6 py-4 flex items-center justify-between">
              <h2 className="text-xl font-bold">{lt('Add Ledger')}</h2>
              <button
                onClick={handleCloseAddLedger}
                className="p-1 hover:bg-gray-100 rounded"
                disabled={isAddingLedger}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="space-y-2">
                  <label className="block text-sm font-medium text-gray-700">
                    {lt('Payment ID (Locked)')}
                  </label>
                  <input
                    value={statementData?.payment?.paymentId || ''}
                    disabled
                    className="w-64 px-3 py-2 border border-gray-300 rounded-md bg-gray-100"
                  />
                </div>
                <div className="flex flex-col gap-2">
                <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                  <Checkbox
                    checked={addAutoDate}
                    onCheckedChange={(value) => setAddAutoDate(Boolean(value))}
                    disabled={isAddingLedger}
                  />
                  {lt('Auto date when copying (last day of the next month)')}
                </label>
                <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                  <Checkbox
                    checked={addAutoDescription}
                    onCheckedChange={(value) => setAddAutoDescription(Boolean(value))}
                    disabled={isAddingLedger}
                  />
                  {lt('Auto description (month_year of the date)')}
                </label>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-gray-600 border-b">
                      <th className="py-2 pr-2 w-8">#</th>
                      <th className="py-2 pr-2">{lt('Effective Date')}</th>
                      <th className="py-2 pr-2">{lt('Accrual Amount')}</th>
                      <th className="py-2 pr-2">{lt('Order Amount')}</th>
                      <th className="py-2 pr-2">{lt('Comment')}</th>
                      <th className="py-2 w-20" />
                    </tr>
                  </thead>
                  <tbody>
                    {addRows.map((row, index) => (
                      <tr key={row.key} className="border-b last:border-b-0 align-top">
                        <td className="py-2 pr-2 pt-4 text-gray-500">{index + 1}</td>
                        <td className="py-2 pr-2">
                          <div className="flex gap-1">
                            <input
                              type="text"
                              value={row.date}
                              onChange={(e) => {
                                let v = e.target.value.replace(/[^\d.]/g, '');
                                if (v.length === 2 && !v.includes('.')) v += '.';
                                else if (v.length === 5 && v.split('.').length === 2) v += '.';
                                if (v.length <= 10) updateAddRow(row.key, { date: v });
                              }}
                              placeholder="dd.mm.yyyy"
                              maxLength={10}
                              className="w-28 px-2 py-2 border border-gray-300 rounded-md"
                              disabled={isAddingLedger}
                            />
                            <input
                              type="date"
                              value={(() => {
                                const match = row.date.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
                                return match ? `${match[3]}-${match[2]}-${match[1]}` : '';
                              })()}
                              onChange={(e) => {
                                if (e.target.value) {
                                  const [y, m, d] = e.target.value.split('-');
                                  updateAddRow(row.key, { date: `${d}.${m}.${y}` });
                                }
                              }}
                              className="border border-gray-300 rounded-md px-2 cursor-pointer w-10 flex-shrink-0 text-transparent"
                              title={lt('Pick date from calendar')}
                              disabled={isAddingLedger}
                            />
                          </div>
                        </td>
                        <td className="py-2 pr-2">
                          <input
                            type="number"
                            value={row.accrual}
                            onChange={(e) => updateAddRow(row.key, { accrual: e.target.value })}
                            placeholder="0.00"
                            step="0.01"
                            className="w-32 px-2 py-2 border border-gray-300 rounded-md"
                            disabled={isAddingLedger}
                          />
                        </td>
                        <td className="py-2 pr-2">
                          <input
                            type="number"
                            value={row.order}
                            onChange={(e) => updateAddRow(row.key, { order: e.target.value })}
                            placeholder="0.00"
                            step="0.01"
                            className="w-32 px-2 py-2 border border-gray-300 rounded-md"
                            disabled={isAddingLedger}
                          />
                        </td>
                        <td className="py-2 pr-2">
                          <input
                            type="text"
                            value={addAutoDescription ? autoLedgerDescription(row.date) : row.comment}
                            onChange={(e) => updateAddRow(row.key, { comment: e.target.value })}
                            placeholder={lt('Enter comment...')}
                            readOnly={addAutoDescription}
                            className={`w-full min-w-[10rem] px-2 py-2 border border-gray-300 rounded-md ${addAutoDescription ? 'bg-gray-100 text-gray-600' : ''}`}
                            disabled={isAddingLedger}
                          />
                        </td>
                        <td className="py-2">
                          <div className="flex items-center gap-1 pt-1">
                            <button
                              type="button"
                              onClick={() => copyAddRow(row.key)}
                              className="p-1.5 rounded hover:bg-gray-100 text-gray-600"
                              title={lt('Copy this entry to the next row')}
                              disabled={isAddingLedger}
                            >
                              <Copy className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeAddRow(row.key)}
                              className="p-1.5 rounded hover:bg-gray-100 text-gray-600 disabled:opacity-30"
                              title={lt('Remove this entry')}
                              disabled={isAddingLedger || addRows.length === 1}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <button
                type="button"
                onClick={addEmptyAddRow}
                className="flex items-center gap-1 px-3 py-1.5 text-sm border border-dashed border-gray-400 rounded text-gray-700 hover:bg-gray-50"
                disabled={isAddingLedger}
                title={lt('Add another entry')}
              >
                <Plus className="h-4 w-4" />
                {lt('Add entry')}
              </button>

              <p className="text-xs text-gray-500">
                {lt('An empty date means today. Each entry needs an accrual or an order.')}
                {addAutoDate ? ` ${lt('With Auto date, a copy is dated the last day of the month after the copied entry.')}` : ''}
              </p>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  onClick={handleCloseAddLedger}
                  className="px-4 py-2 border border-gray-300 rounded hover:bg-gray-50"
                  disabled={isAddingLedger}
                >
                  {lt('Cancel')}
                </button>
                <button
                  onClick={handleSaveAddLedger}
                  className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700"
                  disabled={isAddingLedger}
                >
                  {isAddingLedger
                    ? lt('Saving...')
                    : addRows.length === 1
                      ? lt('Add Entry')
                      : lt('Add {v0} entries', { v0: addRows.length })}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add/Edit Adjustment Dialog */}
      {isAdjustmentDialogOpen && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg shadow-xl max-w-2xl w-full mx-4 max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-white border-b px-6 py-4 flex items-center justify-between">
              <h2 className="text-xl font-bold">{editingAdjustmentId ? lt('Edit Adjustment') : lt('Add Adjustment')}</h2>
              <button
                onClick={handleCloseAdjustmentDialog}
                className="p-1 hover:bg-gray-100 rounded"
                disabled={isSavingAdjustment}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="space-y-2">
                <label className="block text-sm font-medium text-gray-700">
                  {lt('Payment ID (Locked)')}
                </label>
                <input
                  value={statementData?.payment?.paymentId || ''}
                  disabled
                  className="w-full px-3 py-2 border border-gray-300 rounded-md bg-gray-100"
                />
              </div>

              <div className="space-y-2">
                <label className="block text-sm font-medium text-gray-700">
                  {lt('Effective Date')}
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={adjEffectiveDate}
                    onChange={(e) => {
                      let v = e.target.value.replace(/[^\d.]/g, '');
                      if (v.length === 2 && !v.includes('.')) v += '.';
                      else if (v.length === 5 && v.split('.').length === 2) v += '.';
                      if (v.length <= 10) setAdjEffectiveDate(v);
                    }}
                    placeholder="dd.mm.yyyy"
                    maxLength={10}
                    className="flex-1 px-3 py-2 border border-gray-300 rounded-md"
                  />
                  <input
                    type="date"
                    value={(() => {
                      if (!adjEffectiveDate) return '';
                      const match = adjEffectiveDate.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
                      return match ? `${match[3]}-${match[2]}-${match[1]}` : '';
                    })()}
                    onChange={(e) => { if (e.target.value) { const [y, m, d] = e.target.value.split('-'); setAdjEffectiveDate(`${d}.${m}.${y}`); } }}
                    className="border border-gray-300 rounded-md px-2 cursor-pointer w-12 flex-shrink-0"
                    title={lt('Pick date from calendar')}
                  />
                </div>
              </div>

              {/* Face Currency Section */}
              <div className="border border-gray-200 rounded-md p-4 space-y-3 bg-gray-50">
                <p className="text-sm font-medium text-gray-700">{lt('Face Currency (optional — auto-converts to nominal)')}</p>
                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <label className="block text-xs text-gray-500">{lt('Currency')}</label>
                    <select
                      value={adjFaceCurrency}
                      onChange={(e) => setAdjFaceCurrency(e.target.value)}
                      className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm"
                    >
                      <option value="">{lt('— none —')}</option>
                      {['GEL','USD','EUR','GBP','CNY','TRY','AED','KZT','RUB'].map(c => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs text-gray-500">{lt('Face Amount')}</label>
                    <input
                      type="number"
                      value={adjFaceAmount}
                      onChange={(e) => setAdjFaceAmount(e.target.value)}
                      placeholder="0.00"
                      step="0.01"
                      className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs text-gray-500">{lt('Manual Rate (opt.)')}</label>
                    <input
                      type="number"
                      value={adjManualRate}
                      onChange={(e) => setAdjManualRate(e.target.value)}
                      placeholder="auto"
                      step="0.000001"
                      className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm"
                    />
                  </div>
                </div>
              </div>

              {/* Nominal amount preview */}
              {adjNominalPreview && (
                <div className="rounded-md border border-purple-200 bg-purple-50 px-4 py-2 flex items-center justify-between">
                  <div className="text-sm text-purple-800">
                    <span className="font-medium">{lt('Nominal Amount:')}</span>{' '}
                    <span className="font-bold text-lg">{adjNominalPreview.nominalAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>{' '}
                    <span className="font-medium">{adjNominalPreview.nominalCurrency}</span>
                  </div>
                  <div className="text-xs text-purple-600">
                    {lt('Rate:')}{' '}{adjNominalPreview.rate} ({adjNominalPreview.rateSource === 'manual' ? 'manual' : 'NBG'})
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <label className="block text-sm font-medium text-gray-700">
                  {lt('Amount (nominal — used if no face currency)')}
                </label>
                <input
                  type="number"
                  value={adjAmount}
                  onChange={(e) => setAdjAmount(e.target.value)}
                  placeholder="0.00"
                  step="0.01"
                  className="w-full px-3 py-2 border border-gray-300 rounded-md"
                  disabled={!!(adjFaceCurrency && adjFaceAmount)}
                />
              </div>

              <div className="space-y-2">
                <label className="block text-sm font-medium text-gray-700">
                  {lt('Comment')}
                </label>
                <textarea
                  value={adjComment}
                  onChange={(e) => setAdjComment(e.target.value)}
                  placeholder={lt('Enter comment...')}
                  rows={3}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-purple-500"
                />
              </div>

              <div className="flex justify-end gap-3 pt-4">
                <button
                  onClick={handleCloseAdjustmentDialog}
                  className="px-4 py-2 border border-gray-300 rounded hover:bg-gray-50"
                  disabled={isSavingAdjustment}
                >
                  {lt('Cancel')}
                </button>
                <button
                  onClick={handleSaveAdjustment}
                  className="px-4 py-2 bg-purple-600 text-white rounded hover:bg-purple-700"
                  disabled={isSavingAdjustment}
                >
                  {isSavingAdjustment ? lt('Saving...') : (editingAdjustmentId ? lt('Save Changes') : lt('Add Adjustment'))}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit Dialog */}
      {isEditDialogOpen && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg shadow-xl max-w-4xl w-full mx-4 max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-white border-b px-6 py-4 flex items-center justify-between">
              <h2 className="text-xl font-bold">{lt('Edit Ledger Entry')}</h2>
              <button
                onClick={handleCancelEdit}
                className="p-1 hover:bg-gray-100 rounded"
                disabled={isSaving}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              {/* Payment ID Selection with Combobox */}
              <div className="space-y-2">
                <Label>{lt('Payment ID')}{' '}<span className="text-red-500">*</span></Label>
                <Combobox
                  value={newPaymentId}
                  onValueChange={(value) => {
                    setNewPaymentId(value);
                    // Fetch and set payment details when payment changes
                    const payment = allPayments.find(p => p.paymentId === value);
                    if (payment) {
                      setPaymentDetails({
                        counteragent: payment.counteragent,
                        project: payment.project,
                        job: payment.job,
                        financialCode: payment.financialCode,
                        currency: payment.currency,
                        incomeTax: payment.incomeTax
                      });
                    }
                  }}
                  filter={(value, search) => {
                    if (!search) return 1;
                    try {
                      const regex = new RegExp(search, 'i');
                      return regex.test(value) ? 1 : 0;
                    } catch {
                      return value.toLowerCase().includes(search.toLowerCase()) ? 1 : 0;
                    }
                  }}
                  options={allPayments.map(p => {
                    const parts = [p.paymentId];
                    if (p.counteragent) parts.push(p.counteragent);
                    if (p.project) parts.push(p.project);
                    if (p.job) parts.push(p.job);
                    if (p.financialCode) parts.push(p.financialCode);
                    if (p.currency) parts.push(p.currency);
                    
                    const fullLabel = parts.join(' | ');
                    const searchKeywords = [
                      p.paymentId,
                      p.counteragent || '',
                      p.project || '',
                      p.job || '',
                      p.financialCode || '',
                      p.currency || ''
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

              {/* Payment Details Display */}
              {paymentDetails && (
                <div className="bg-gray-50 rounded-lg p-4 space-y-3 border border-gray-200">
                  <h3 className="text-sm font-semibold text-gray-700">{lt('Payment Details')}</h3>
                  
                  <div className="grid grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs text-gray-600">{lt('Payment ID')}</Label>
                      <div className="flex h-9 w-full rounded-md border-2 border-gray-300 bg-gray-100 px-3 py-1 text-sm items-center">
                        <span className="font-bold" style={{ color: '#000' }}>{newPaymentId}</span>
                      </div>
                    </div>
                    
                    <div className="space-y-1">
                      <Label className="text-xs text-gray-600">{lt('Currency')}</Label>
                      <div className="flex h-9 w-full rounded-md border-2 border-gray-300 bg-gray-100 px-3 py-1 text-sm items-center">
                        <span className="font-bold" style={{ color: '#000' }}>{paymentDetails.currency}</span>
                      </div>
                    </div>
                    
                    <div className="space-y-1">
                      <Label className="text-xs text-gray-600">{lt('Income Tax')}</Label>
                      <div className="flex items-center h-9 px-3 border-2 border-gray-300 rounded-md bg-gray-100">
                        <Checkbox checked={paymentDetails.incomeTax} disabled />
                        <span className="ml-2 text-sm font-bold" style={{ color: '#000' }}>{paymentDetails.incomeTax ? lt('Yes') : lt('No')}</span>
                      </div>
                    </div>
                  </div>
                  
                  <div className="space-y-1">
                    <Label className="text-xs text-gray-600">{lt('Counteragent')}</Label>
                    <div className="flex h-9 w-full rounded-md border-2 border-gray-300 bg-gray-100 px-3 py-1 text-sm items-center">
                      <span className="font-bold" style={{ color: '#000' }}>{paymentDetails.counteragent}</span>
                    </div>
                  </div>
                  
                  <div className="space-y-1">
                    <Label className="text-xs text-gray-600">{lt('Project')}</Label>
                    <div className="flex h-9 w-full rounded-md border-2 border-gray-300 bg-gray-100 px-3 py-1 text-sm items-center">
                      <span className="font-bold" style={{ color: '#000' }}>{paymentDetails.project}</span>
                    </div>
                  </div>
                  
                  <div className="space-y-1">
                    <Label className="text-xs text-gray-600">{lt('Job')}</Label>
                    <div className="flex h-9 w-full rounded-md border-2 border-gray-300 bg-gray-100 px-3 py-1 text-sm items-center">
                      <span className="font-bold" style={{ color: '#000' }}>{paymentDetails.job}</span>
                    </div>
                  </div>
                  
                  <div className="space-y-1">
                    <Label className="text-xs text-gray-600">{lt('Financial Code')}</Label>
                    <div className="flex h-9 w-full rounded-md border-2 border-gray-300 bg-gray-100 px-3 py-1 text-sm items-center">
                      <span className="font-bold" style={{ color: '#000' }}>{paymentDetails.financialCode}</span>
                    </div>
                  </div>
                </div>
              )}

              {/* Date Field */}
              <div className="space-y-2">
                <label className="block text-sm font-medium text-gray-700">
                  {lt('Effective Date')}{' '}<span className="text-red-500">*</span>
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newDate}
                    onChange={(e) => {
                      let v = e.target.value.replace(/[^\d.]/g, '');
                      if (v.length === 2 && !v.includes('.')) v += '.';
                      else if (v.length === 5 && v.split('.').length === 2) v += '.';
                      if (v.length <= 10) setNewDate(v);
                    }}
                    placeholder="dd.mm.yyyy"
                    maxLength={10}
                    className="flex-1 px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <input
                    type="date"
                    value={(() => {
                      if (!newDate) return '';
                      const match = newDate.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
                      return match ? `${match[3]}-${match[2]}-${match[1]}` : '';
                    })()}
                    onChange={(e) => { if (e.target.value) { const [y, m, d] = e.target.value.split('-'); setNewDate(`${d}.${m}.${y}`); } }}
                    className="border border-gray-300 rounded-md px-2 cursor-pointer w-12 flex-shrink-0"
                    title={lt('Pick date from calendar')}
                  />
                </div>
              </div>

              {/* Comment Field */}
              <div className="space-y-2">
                <label className="block text-sm font-medium text-gray-700">
                  {lt('Comment')}
                </label>
                <textarea
                  value={newComment}
                  onChange={(e) => setNewComment(e.target.value)}
                  placeholder={lt('Enter comment...')}
                  rows={3}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {/* Accrual and Order Fields */}
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="block text-sm font-medium text-gray-700">
                    {lt('Accrual Amount')}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={newAccrual}
                    onChange={(e) => setNewAccrual(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="space-y-2">
                  <label className="block text-sm font-medium text-gray-700">
                    {lt('Order Amount')}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={newOrder}
                    onChange={(e) => setNewOrder(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              {/* Current Entry Info */}
              <div className="bg-gray-50 rounded-lg p-4 space-y-2">
                <h3 className="text-sm font-semibold text-gray-700">{lt('Current Entry')}</h3>
                <div className="text-sm text-gray-600">
                  <div>{lt('Original Payment ID:')}{' '}<span className="font-medium">{editingEntry?.paymentId}</span></div>
                  <div>{lt('Original Date:')}{' '}<span className="font-medium">{editingEntry?.date}</span></div>
                  <div>{lt('Original Accrual:')}{' '}<span className="font-medium">{editingEntry?.accrual.toFixed(2)}</span></div>
                  <div>{lt('Original Order:')}{' '}<span className="font-medium">{editingEntry?.order.toFixed(2)}</span></div>
                  <div>{lt('Original Comment:')}{' '}<span className="font-medium">{editingEntry?.comment || lt('(none)')}</span></div>
                </div>
              </div>
            </div>

            <div className="sticky bottom-0 bg-gray-50 border-t px-6 py-4 flex justify-end gap-3">
              <button
                onClick={handleDeleteEntry}
                disabled={isSaving || isDeleting}
                className="px-4 py-2 border border-red-300 text-red-700 rounded-md hover:bg-red-50 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isDeleting ? lt('Deleting...') : lt('Delete')}
              </button>
              <button
                onClick={handleCancelEdit}
                disabled={isSaving || isDeleting}
                className="px-4 py-2 border border-gray-300 rounded-md hover:bg-gray-100 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {lt('Cancel')}
              </button>
              <button
                onClick={() => setShowConfirmation(true)}
                disabled={isSaving || isDeleting || !newPaymentId}
                className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSaving ? lt('Saving...') : lt('Save Changes')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Dialog */}
      {showConfirmation && (
        <div className="fixed inset-0 bg-black bg-opacity-70 flex items-center justify-center z-[60]">
          <div className="bg-white rounded-lg shadow-2xl max-w-2xl w-full mx-4">
            <div className="bg-gradient-to-r from-amber-500 to-orange-500 px-6 py-4 rounded-t-lg">
              <h2 className="text-xl font-bold text-white flex items-center gap-2">
                <span className="text-2xl">⚠️</span>
                {lt('Confirm Changes')}
              </h2>
            </div>
            
            <div className="p-6">
              <p className="text-gray-700 mb-4 font-medium">{lt('You are about to update the following fields:')}</p>
              
              <div className="bg-amber-50 border-2 border-amber-400 rounded-lg p-4 space-y-3">
                {newPaymentId !== editingEntry?.paymentId && (
                  <div className="flex items-center gap-2 bg-white rounded p-3 border border-amber-200">
                    <span className="font-semibold text-gray-700 min-w-[120px]">{lt('Payment ID:')}</span>
                    <span className="text-red-600 line-through">{editingEntry?.paymentId}</span>
                    <span className="text-gray-400 text-xl">→</span>
                    <span className="text-green-600 font-bold">{newPaymentId}</span>
                  </div>
                )}
                {normalizeToIsoDate(newDate) !== normalizeToIsoDate(editingEntry?.date) && (
                  <div className="flex items-center gap-2 bg-white rounded p-3 border border-amber-200">
                    <span className="font-semibold text-gray-700 min-w-[120px]">{lt('Date:')}</span>
                    <span className="text-red-600 line-through">{editingEntry?.date}</span>
                    <span className="text-gray-400 text-xl">→</span>
                    <span className="text-green-600 font-bold">{newDate}</span>
                  </div>
                )}
                {parseFloat(newAccrual) !== editingEntry?.accrual && (
                  <div className="flex items-center gap-2 bg-white rounded p-3 border border-amber-200">
                    <span className="font-semibold text-gray-700 min-w-[120px]">{lt('Accrual:')}</span>
                    <span className="text-red-600 line-through">{editingEntry?.accrual.toFixed(2)}</span>
                    <span className="text-gray-400 text-xl">→</span>
                    <span className="text-green-600 font-bold">{parseFloat(newAccrual || '0').toFixed(2)}</span>
                  </div>
                )}
                {parseFloat(newOrder) !== editingEntry?.order && (
                  <div className="flex items-center gap-2 bg-white rounded p-3 border border-amber-200">
                    <span className="font-semibold text-gray-700 min-w-[120px]">{lt('Order:')}</span>
                    <span className="text-red-600 line-through">{editingEntry?.order.toFixed(2)}</span>
                    <span className="text-gray-400 text-xl">→</span>
                    <span className="text-green-600 font-bold">{parseFloat(newOrder || '0').toFixed(2)}</span>
                  </div>
                )}
                {newComment !== editingEntry?.comment && (
                  <div className="flex items-start gap-2 bg-white rounded p-3 border border-amber-200">
                    <span className="font-semibold text-gray-700 min-w-[120px]">{lt('Comment:')}</span>
                    <div className="flex-1 space-y-1">
                      <div className="text-red-600 line-through">{editingEntry?.comment || lt('(none)')}</div>
                      <span className="text-gray-400 text-xl">↓</span>
                      <div className="text-green-600 font-bold">{newComment || lt('(none)')}</div>
                    </div>
                  </div>
                )}
              </div>
              
              <p className="text-sm text-gray-600 mt-4 italic">
                {lt('These changes will be saved immediately and cannot be undone.')}
              </p>
            </div>
            
            <div className="bg-gray-50 border-t px-6 py-4 flex justify-end gap-3">
              <button
                onClick={() => setShowConfirmation(false)}
                className="px-4 py-2 border border-gray-300 rounded-md hover:bg-gray-100"
              >
                {lt('Cancel')}
              </button>
              <button
                onClick={handleSaveEdit}
                className="px-4 py-2 bg-orange-600 text-white rounded-md hover:bg-orange-700 font-semibold"
              >
                Confirm & Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bank Transaction Record Dialog */}
      {isBankRecordDialogOpen && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[60]">
          <div className="bg-white rounded-lg shadow-xl max-w-4xl w-full mx-4 max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-white border-b px-6 py-4 flex items-center justify-between">
              <h2 className="text-xl font-bold">{lt('Bank Transaction Record')}</h2>
              <button
                onClick={() => setIsBankRecordDialogOpen(false)}
                className="p-1 hover:bg-gray-100 rounded"
                disabled={loadingBankRecord}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              {loadingBankRecord ? (
                <div className="flex items-center justify-center py-8">
                  <span className="text-gray-600">{lt('Loading...')}</span>
                </div>
              ) : viewingBankRecord ? (
                <div className="space-y-4">
                  {'id' in viewingBankRecord && (
                    <div className="flex items-center gap-2">
                      <Checkbox
                        checked={Boolean(viewingBankRecord.parsing_lock)}
                        onCheckedChange={(checked) => updateBankRecordParsingLock(Boolean(checked))}
                        disabled={isBankLockUpdating}
                      />
                      <Label className="text-sm">{lt('Parsing lock (skip during backparse)')}</Label>
                    </div>
                  )}
                  <div className="grid grid-cols-1 gap-2 max-h-[60vh] overflow-y-auto border rounded p-4">
                    {Object.entries(viewingBankRecord).map(([key, value]) => (
                      <div key={key} className="grid grid-cols-2 gap-4 py-2 border-b">
                        <div className="font-medium text-sm text-gray-700">
                          {key}
                        </div>
                        <div className="text-sm break-all">
                          {value !== null && value !== undefined ? String(value) : '-'}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="text-center py-8 text-gray-500">{lt('No data available')}</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Ledger Record Dialog */}
      {isLedgerRecordDialogOpen && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[60]">
          <div className="bg-white rounded-lg shadow-xl max-w-4xl w-full mx-4 max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-white border-b px-6 py-4 flex items-center justify-between">
              <h2 className="text-xl font-bold">{lt('Ledger Record')}</h2>
              <button
                onClick={() => setIsLedgerRecordDialogOpen(false)}
                className="p-1 hover:bg-gray-100 rounded"
                disabled={loadingLedgerRecord}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              {loadingLedgerRecord ? (
                <div className="flex items-center justify-center py-8">
                  <span className="text-gray-600">{lt('Loading...')}</span>
                </div>
              ) : viewingLedgerRecord ? (
                <div className="grid grid-cols-1 gap-2 max-h-[60vh] overflow-y-auto border rounded p-4">
                  {Object.entries(viewingLedgerRecord).map(([key, value]) => (
                    <div key={key} className="grid grid-cols-2 gap-4 py-2 border-b">
                      <div className="font-medium text-sm text-gray-700">
                        {key}
                      </div>
                      <div className="text-sm break-all">
                        {value !== null && value !== undefined ? String(value) : '-'}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-center py-8 text-gray-500">{lt('No data available')}</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Audit Log Dialog */}
      {isAuditDialogOpen && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[60]">
          <div className="bg-white rounded-lg shadow-xl max-w-4xl w-full mx-4 max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-white border-b px-6 py-4 flex items-center justify-between">
              <h2 className="text-xl font-bold">{auditTitle || lt('Audit Log')}</h2>
              <button
                onClick={() => setIsAuditDialogOpen(false)}
                className="p-1 hover:bg-gray-100 rounded"
                disabled={loadingAudit}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              {loadingAudit ? (
                <div className="flex items-center justify-center py-8">
                  <span className="text-gray-600">{lt('Loading...')}</span>
                </div>
              ) : auditLogs.length === 0 ? (
                <div className="text-center py-8 text-gray-500">{lt('No audit logs found')}</div>
              ) : (
                <div className="space-y-3">
                  {auditLogs.map((log) => (
                    <div key={log.id} className="border rounded-lg p-4 bg-gray-50">
                      <div className="flex flex-wrap gap-4 text-sm text-gray-700">
                        <div><span className="font-semibold">{lt('Action:')}</span> {log.action}</div>
                        <div><span className="font-semibold">{lt('User:')}</span> {log.userEmail || '-'}</div>
                        <div><span className="font-semibold">{lt('At:')}</span> {new Date(log.createdAt).toLocaleString()}</div>
                      </div>
                      {log.changes && (
                        <pre className="mt-3 text-xs bg-white border rounded p-3 overflow-x-auto">
{JSON.stringify(log.changes, null, 2)}
                        </pre>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {isBankEditDialogOpen && (
        <div className="relative z-[70]">
          {bankEditLoading ? (
            <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center">
              <div className="bg-white rounded-lg shadow-xl px-6 py-4">
                <span className="text-gray-600">{lt('Loading...')}</span>
              </div>
            </div>
          ) : (
            <BankTransactionsTable
              data={bankEditData}
              renderMode="dialog-only"
              autoEditId={bankEditId ?? undefined}
              onDialogClose={() => setIsBankEditDialogOpen(false)}
            />
          )}
        </div>
      )}
    </div>
  );
}
