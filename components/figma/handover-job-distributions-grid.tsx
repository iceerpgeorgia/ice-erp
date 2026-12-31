'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef, forwardRef, useImperativeHandle } from 'react';
import { applyToSet, useShiftSelect } from '@/lib/use-shift-select';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { Checkbox } from './ui/checkbox';
import { Label } from './ui/label';
import {
  RefreshCw,
  Loader2,
  Settings,
  Search,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import { JobDistributionGrid, type JobDistributionRow } from './job-distribution-grid';
import { ColumnFilterPopover } from './shared/column-filter-popover';
import { ClearFiltersButton } from './shared/clear-filters-button';
import type { ColumnFilter, FilterState } from './shared/table-filters';
import type { ColumnFormat } from './shared/table-filters';

import {
  buildPaymentLookupMaps,
  resolvePaymentInfo,
  type PaymentLookupEntry,
} from '@/lib/handovers-job-distributions';
import { ColumnName, T, useT, lt, plS } from '@/lib/i18n/client';
import { appAlert, appConfirm } from '@/components/app-dialogs';
import { TransactionEditButton } from '@/components/transaction-edit-button';
import { BatchButton } from '@/components/batch-button';
import type { EmailDistribution } from '@/lib/handovers/email-template';

// ── Types ─────────────────────────────────────────────────────────────────────

type BankTxColKey =
  | 'actions'
  | 'date'
  | 'account'
  | 'caAccount'
  | 'amount'
  | 'nominalAmount'
  | 'financialCode'
  | 'nomIso'
  | 'paymentId'
  | 'batchId'
  | 'description'
  | 'id1'
  | 'id2';

type BankTxColumnConfig = {
  key: BankTxColKey;
  label: string;
  width: number;
  visible: boolean;
  sortable: boolean;
  filterable: boolean;
  format?: ColumnFormat;
};

type BankTransactionRow = {
  id: number;
  transaction_date: string | null;
  counteragent_uuid?: string | null;
  financial_code_uuid?: string | null;
  account_number: string | null;
  counteragent_account_number: string | null;
  account_currency_amount: string | number | null;
  nominal_amount: string | number | null;
  financial_code: string | null;
  nominal_currency_code: string | null;
  payment_id: string | null;
  batch_id: string | null;
  description: string | null;
  dockey: string | null;
  entriesid: string | null;
  project_uuid: string | null;
  is_balance_record?: boolean | null;
  raw_record_uuid?: string | null;
  batch_partition_uuid?: string | null;
  bank_account_uuid?: string | null;
  account_currency_uuid?: string | null;
  account_currency_code?: string | null;
  correction_date?: string | null;
};

type PaymentMapEntry = PaymentLookupEntry;

type Props = {
  projectUuid: string;
  onDistributionsSaved?: () => void | Promise<void>;
};

export type HandoverJobDistributionsGridHandle = {
  getExportData: () => {
    rows: Record<string, any>[];
    columns: ExportColumn[];
    sheetName: string;
  } | null;
  /** Every transaction of the project with its lifts, whatever is filtered; null while loading or after a failed load. */
  getEmailDistributions: () => EmailDistribution[] | null;
  refreshData: () => Promise<void>;
};

type ExportColumn = {
  key: string;
  label: string;
  visible?: boolean;
  format?: string;
};

// ── Column definitions ────────────────────────────────────────────────────────

// Edit transaction and the job distribution button with its count
const ACTIONS_WIDTH = 150;

const defaultBankTxColumns: BankTxColumnConfig[] = [
  { key: 'actions', label: 'Actions', width: ACTIONS_WIDTH, visible: true, sortable: false, filterable: false },
  { key: 'date', label: 'Date', width: 110, visible: true, sortable: true, filterable: false, format: 'date' },
  { key: 'account', label: 'Account', width: 150, visible: true, sortable: true, filterable: true },
  { key: 'caAccount', label: 'CA Account', width: 150, visible: true, sortable: true, filterable: true },
  { key: 'amount', label: 'Amount', width: 120, visible: true, sortable: true, filterable: false, format: 'currency' },
  { key: 'nominalAmount', label: 'Nominal Amount', width: 140, visible: true, sortable: true, filterable: false, format: 'currency' },
  { key: 'financialCode', label: 'Financial Code', width: 160, visible: true, sortable: true, filterable: true },
  { key: 'nomIso', label: 'Nom ISO', width: 90, visible: true, sortable: true, filterable: true },
  { key: 'paymentId', label: 'Payment ID', width: 150, visible: true, sortable: true, filterable: false },
  { key: 'batchId', label: 'Batch ID', width: 120, visible: true, sortable: true, filterable: false },
  { key: 'description', label: 'Description', width: 300, visible: true, sortable: true, filterable: false },
  { key: 'id1', label: 'ID1', width: 100, visible: true, sortable: true, filterable: false },
  { key: 'id2', label: 'ID2', width: 100, visible: true, sortable: true, filterable: false },
];

const JOB_DIST_STORAGE_KEY = 'handovers-job-distributions-columns';
const JOB_DIST_STORAGE_VERSION = '3';

// ── Helpers ───────────────────────────────────────────────────────────────────

function normalizeColumns(saved: unknown): BankTxColumnConfig[] {
  const base = defaultBankTxColumns.map(col => ({ ...col }));

  if (!Array.isArray(saved)) return base;

  const savedMap = new Map(saved.map((col: any) => [col?.key, col]));
  const savedOrder = saved
    .map((col: any) => (typeof col?.key === 'string' ? col.key : null))
    .filter((key): key is BankTxColKey => key !== null);

  const normalized = base
    .map(def => {
      const candidate = savedMap.get(def.key);
      return {
        ...def,
        ...(candidate && typeof candidate === 'object' ? candidate : {}),
        label: candidate?.label || def.label || 'Actions',
        width: Number.isFinite(Number(candidate?.width)) ? Number(candidate.width) : def.width,
        visible: candidate?.visible !== false,
      };
    })
    .sort((a, b) => {
      const aIndex = savedOrder.indexOf(a.key);
      const bIndex = savedOrder.indexOf(b.key);
      const aRank = aIndex === -1 ? Number.MAX_SAFE_INTEGER : aIndex;
      const bRank = bIndex === -1 ? Number.MAX_SAFE_INTEGER : bIndex;
      return aRank - bRank;
    });

  const actionsIndex = normalized.findIndex(col => col.key === 'actions');
  if (actionsIndex === -1) {
    normalized.unshift({ ...defaultBankTxColumns[0], visible: true, width: ACTIONS_WIDTH });
  } else if (actionsIndex !== 0) {
    const [actionsCol] = normalized.splice(actionsIndex, 1);
    normalized.unshift({ ...actionsCol, visible: true, width: ACTIONS_WIDTH });
  } else {
    normalized[0] = { ...normalized[0], visible: true, width: ACTIONS_WIDTH };
  }

  return normalized;
}

function fmtVal(value: any, format?: ColumnFormat, key?: string): string {
  if (value === null || value === undefined) return '-';
  if (format === 'date') {
    if (!value) return '-';
    const d = new Date(value);
    return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
  }
  if (format === 'currency' || format === 'number') {
    const num = Number(value);
    const display = Math.abs(num);
    return display.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return String(value);
}

const formatDate = (dateString: string | null | undefined): string => {
  if (!dateString) return '';
  if (typeof dateString === 'string' && /^\d{4}-\d{2}-\d{2}/.test(dateString)) {
    const [year, month, day] = dateString.split('T')[0].split('-');
    return `${day}.${month}.${year}`;
  }
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return String(dateString);
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  return `${day}.${month}.${year}`;
};


const exportKeyMap: Record<BankTxColKey, string> = {
  actions: 'actions',
  date: 'date',
  account: 'account',
  caAccount: 'caAccount',
  amount: 'amount',
  nominalAmount: 'nominalAmount',
  financialCode: 'financialCode',
  nomIso: 'nomIso',
  paymentId: 'paymentId',
  batchId: 'batchId',
  description: 'description',
  id1: 'id1',
  id2: 'id2',
};

// What the distribution window sends to auto-distribute for one bank transaction row
// (the same amount, currency and rate the briefcase dialog uses). Null: the row cannot be distributed.
function autoDistributeParams(
  row: BankTransactionRow,
  paymentMap: Map<string, PaymentMapEntry>,
  paymentIdMap: Map<string, PaymentMapEntry[]>,
  projectUuid: string,
) {
  const paymentInfo = resolvePaymentInfo(row, paymentMap, paymentIdMap);
  const paymentUuid = paymentInfo?.paymentUuid ?? null;
  if (!paymentUuid || !row.payment_id) return null;
  const nominalAmount = Number(row.nominal_amount ?? 0);
  const accountAmount = Number(row.account_currency_amount ?? 0);
  const hasNominal = Number.isFinite(nominalAmount) && nominalAmount !== 0;
  const paymentAmount = hasNominal ? nominalAmount : (Number.isFinite(accountAmount) ? accountAmount : 0);
  const rawRate = hasNominal && Number.isFinite(accountAmount) ? accountAmount / nominalAmount : 1;
  const accountCurrencyRate = Number.isFinite(rawRate) && rawRate !== 0 ? rawRate : 1;
  return {
    payment_uuid: paymentUuid,
    batch_partition_uuid: row.batch_partition_uuid ?? null,
    raw_record_uuid: row.raw_record_uuid ?? null,
    project_uuid: projectUuid,
    payment_amount: paymentAmount,
    payment_currency_code: row.nominal_currency_code || paymentInfo?.currencyCode || 'GEL',
    account_currency_rate: accountCurrencyRate,
  };
}

function buildDistributionExportRows(
  rows: BankTransactionRow[],
  paymentMap: Map<string, PaymentMapEntry>,
  paymentIdMap: Map<string, PaymentMapEntry[]>,
  distributionMap: Map<string, JobDistributionRow[]>,
) {
  const exportRows: Record<string, any>[] = [];

  rows.forEach((row) => {
    const paymentInfo = resolvePaymentInfo(row, paymentMap, paymentIdMap);
    const paymentUuid = paymentInfo?.paymentUuid ?? null;
    const distributionKey = paymentUuid
      ? (row.batch_partition_uuid
        ? `${paymentUuid}:batch:${row.batch_partition_uuid}`
        : row.raw_record_uuid
        ? `${paymentUuid}:raw:${row.raw_record_uuid}`
        : paymentUuid)
      : null;
    const distributions = distributionKey ? (distributionMap.get(distributionKey) ?? []) : [];

    if (distributions.length === 0) {
      exportRows.push({
        jobUuid: null,
        date: row.transaction_date ?? '',
        account: row.account_number ?? '',
        caAccount: row.counteragent_account_number ?? '',
        amount: row.account_currency_amount ?? '',
        nominalAmount: row.nominal_amount ?? '',
        financialCode: row.financial_code ?? '',
        nomIso: row.nominal_currency_code ?? '',
        paymentId: row.payment_id ?? '',
        batchId: row.batch_id ?? '',
        description: row.description ?? '',
        id1: row.dockey ?? '',
        id2: row.entriesid ?? '',
        jobName: '',
        factoryNo: '',
        sellingPrice: '',
        allocationPercent: '',
        distributedAmount: '',
        distributedAmountAccountCurr: '',
      });
      return;
    }

    distributions.forEach((dist) => {
      // Use actual database amounts directly to ensure exact reconciliation
      // Do NOT recalculate from percentage - this reintroduces rounding errors
      const distributedAmount = Number(dist.amount ?? 0);
      const distributedAmountAccountCurr = Number(dist.amountAccountCurr ?? 0);

      exportRows.push({
        date: row.transaction_date ?? '',
        account: row.account_number ?? '',
        caAccount: row.counteragent_account_number ?? '',
        amount: row.account_currency_amount ?? '',
        nominalAmount: row.nominal_amount ?? '',
        financialCode: row.financial_code ?? '',
        nomIso: row.nominal_currency_code ?? '',
        paymentId: row.payment_id ?? '',
        batchId: row.batch_id ?? '',
        description: row.description ?? '',
        id1: row.dockey ?? '',
        id2: row.entriesid ?? '',
        jobUuid: dist.jobUuid,
        jobName: dist.jobName ?? '',
        factoryNo: dist.factoryNo ?? '',
        sellingPrice: dist.sellingPrice ?? '',
        allocationPercent: dist.percentage ?? '',
        distributedAmount,
        distributedAmountAccountCurr,
      });
    });
  });

  return exportRows;
}

export const HandoverJobDistributionsGrid = forwardRef<HandoverJobDistributionsGridHandle, Props>(function HandoverJobDistributionsGrid({ projectUuid, onDistributionsSaved }, ref) {
  const t = useT();
  // ── Data ──────────────────────────────────────────────────────────────────
  const [transactions, setTransactions] = useState<BankTransactionRow[]>([]);
  const [paymentMap, setPaymentMap] = useState<Map<string, PaymentMapEntry>>(new Map());
  const [paymentIdMap, setPaymentIdMap] = useState<Map<string, PaymentMapEntry[]>>(new Map());
  const [distributionMap, setDistributionMap] = useState<Map<string, JobDistributionRow[]>>(new Map());
  const [loading, setLoading] = useState(false);
  // False after a failed load, when the tables may be missing payments
  const [dataComplete, setDataComplete] = useState(false);

  // ── Column config ─────────────────────────────────────────────────────────
  const [columns, setColumns] = useState<BankTxColumnConfig[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem(JOB_DIST_STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            return normalizeColumns(parsed);
          }
        }
      } catch {}
    }
    return normalizeColumns(null);
  });

  // ── Search & filters ──────────────────────────────────────────────────────
  const [searchTerm, setSearchTerm] = useState('');
  const [filters, setFilters] = useState<FilterState>(new Map());

  const handleFilterChange = (columnKey: string, filter: ColumnFilter | null) => {
    setFilters(prev => {
      const next = new Map(prev);
      if (filter === null) {
        next.delete(columnKey);
      } else {
        next.set(columnKey, filter);
      }
      return next;
    });
  };

  const clearFilters = () => {
    setFilters(new Map());
  };

  const activeFilterCount = filters.size;

  // ── Sorting ───────────────────────────────────────────────────────────────
  const [sortColumn, setSortColumn] = useState<BankTxColKey | null>(null);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  // ── Resize ────────────────────────────────────────────────────────────────
  const [isResizing, setIsResizing] = useState<{
    column: BankTxColKey;
    startX: number;
    startWidth: number;
  } | null>(null);

  // ── Drag reorder ─────────────────────────────────────────────────────────
  const [draggedColumn, setDraggedColumn] = useState<BankTxColKey | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<BankTxColKey | null>(null);

  // quiet = keep the rows on screen and swap in the new figures when they arrive
  const latestFetchRef = useRef(0);
  const fetchData = useCallback(async (quiet = false) => {
    const fetchId = ++latestFetchRef.current;
    const superseded = () => fetchId !== latestFetchRef.current;
    if (!projectUuid) {
      setTransactions([]);
      setPaymentMap(new Map());
      setDistributionMap(new Map());
      return;
    }

    if (!quiet) setLoading(true);
    try {
      const [txRes, paymentsRes, distRes] = await Promise.all([
        fetch(`/api/bank-transactions?project_uuid=${encodeURIComponent(projectUuid)}&limit=5000`),
        fetch(`/api/payments-report?projectUuid=${encodeURIComponent(projectUuid)}`),
        fetch(`/api/payments-jobs?project_uuid=${encodeURIComponent(projectUuid)}`),
      ]);

      if (quiet && (!txRes.ok || !paymentsRes.ok || !distRes.ok)) return;
      const txPayload = txRes.ok ? await txRes.json() : null;
      const paymentsData: any[] = paymentsRes.ok ? await paymentsRes.json() : [];
      const distData: any[] = distRes.ok ? await distRes.json() : [];
      if (superseded()) return;
      setDataComplete(txRes.ok && paymentsRes.ok && distRes.ok);
      const txRows = Array.isArray(txPayload)
        ? txPayload
        : Array.isArray(txPayload?.data)
          ? txPayload.data
          : [];

      const incomePaymentIds = new Set<string>();
      let nextPaymentMap = new Map<string, PaymentMapEntry>();
      let nextPaymentIdMap = new Map<string, PaymentMapEntry[]>();
      if (paymentsRes.ok) {
        const incomePayments = paymentsData.filter((payment: any) => payment.financialCodeIsIncome);
        console.log('[Job Dist] Income payments count:', incomePayments.length);
        console.log('[Job Dist] Income payment IDs:', incomePayments.map((p: any) => p.paymentId));

        const lookupData = buildPaymentLookupMaps(incomePayments);
        nextPaymentMap = lookupData.paymentMap;
        nextPaymentIdMap = lookupData.paymentIdMap;

        incomePayments.forEach((payment: any) => {
          if (payment.paymentId) {
            incomePaymentIds.add(payment.paymentId);
          }
        });
      }
      setPaymentMap(nextPaymentMap);
      setPaymentIdMap(nextPaymentIdMap);

      console.log('[Job Dist] Fetched transactions:', txRows.length, 'for project:', projectUuid);
      console.log('[Job Dist] Sample tx rows:', txRows.slice(0, 3).map((r: any) => ({
        id: r.synthetic_id,
        project_uuid: r.project_uuid,
        batch_project_uuid: r.batch_project_uuid,
        payment_id: r.payment_id,
        is_balance_record: r.is_balance_record,
      })));

      const filteredRows = txRows.filter((row: any) => {
        // Use COALESCE like the API does: batch_project_uuid takes precedence over project_uuid
        const effectiveProjectUuid = row.batch_project_uuid || row.project_uuid;
        const projMatch = effectiveProjectUuid === projectUuid;
        const notBalance = !row.is_balance_record;
        const hasPaymentId = !!row.payment_id;
        const inIncomeSet = incomePaymentIds.has(row.payment_id);
        if (!projMatch) {
          console.log('[Job Dist] Filtered OUT - project mismatch:', { 
            projectUuid, 
            effectiveProjectUuid, 
            batch_project_uuid: row.batch_project_uuid,
            project_uuid: row.project_uuid 
          });
        }
        if (!inIncomeSet && row.payment_id) {
          console.log('[Job Dist] Filtered OUT - payment_id not in income set:', row.payment_id);
        }
        return projMatch && notBalance && hasPaymentId && inIncomeSet;
      });
      console.log('[Job Dist] After filtering:', filteredRows.length, 'transactions');
      setTransactions(filteredRows);

      const nextDistributionMap = new Map<string, JobDistributionRow[]>();
      if (distRes.ok) {
        console.log('[Job Dist] Loaded distributions:', distData.length);
        distData.forEach((dist: any) => {
          if (!dist.payment_uuid) return;
          
          // Create composite key: payment_uuid or payment_uuid:batch_partition_uuid or payment_uuid:raw_record_uuid
          const key = dist.batch_partition_uuid
            ? `${dist.payment_uuid}:batch:${dist.batch_partition_uuid}`
            : dist.raw_record_uuid
            ? `${dist.payment_uuid}:raw:${dist.raw_record_uuid}`
            : dist.payment_uuid;
          
          const row: JobDistributionRow = {
            jobUuid: dist.job_uuid,
            jobName: dist.job_name,
            factoryNo: dist.factory_no,
            sellingPrice: dist.selling_price != null ? Number(dist.selling_price) : null,
            percentage: dist.allocation_percent != null ? Number(dist.allocation_percent) : '',
            amount: dist.amount != null ? Number(dist.amount) : '',
            amountAccountCurr: dist.amount_account_curr != null ? Number(dist.amount_account_curr) : '',
          };
          const current = nextDistributionMap.get(key) || [];
          current.push(row);
          nextDistributionMap.set(key, current);
          console.log('[Job Dist] Distribution for payment_uuid:', {
            payment_uuid: dist.payment_uuid,
            batch_partition_uuid: dist.batch_partition_uuid,
            raw_record_uuid: dist.raw_record_uuid,
            payment_id: dist.payment_id,
            job_name: dist.job_name,
            amount: dist.amount,
            key,
          });
        });
      }
      console.log('[Job Dist] Distribution map keys:', Array.from(nextDistributionMap.keys()));
      setDistributionMap(nextDistributionMap);
    } catch (error) {
      console.error('Failed to fetch bank transactions:', error);
      if (!quiet && !superseded()) {
        setDataComplete(false);
        setTransactions([]);
        setPaymentMap(new Map());
        setDistributionMap(new Map());
      }
    } finally {
      if (!superseded()) setLoading(false);
    }
  }, [projectUuid]);

  // After a save the page refreshes all three tables, this one included
  const dataChanged = async () => {
    if (onDistributionsSaved) await onDistributionsSaved();
    else await fetchData(true);
  };

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // ── Batch distribution of the ticked transactions ─────────────────────────
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);

  useEffect(() => {
    setSelectedIds(new Set());
  }, [projectUuid]);

  const shiftSelect = useShiftSelect<string>();
  const toggleSelected = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBatchDistribute = async () => {
    // only ticked rows still shown (filters and search may hide some)
    const rows = sortedData.filter((row) => selectedIds.has(String(row.id)));
    const jobs = rows
      .map((row) => ({ row, params: autoDistributeParams(row, paymentMap, paymentIdMap, projectUuid) }))
      .filter((x): x is { row: BankTransactionRow; params: NonNullable<ReturnType<typeof autoDistributeParams>> } => x.params != null);
    if (jobs.length === 0) return;
    const ok = await appConfirm(
      lt('Distribute {v0} selected payment{v1} across the project\'s jobs by selling price? Each payment is split like All (Weighted) in the distribution window, and replaces what was distributed for it before.', {
        v0: jobs.length,
        v1: jobs.length !== 1 ? plS() : '',
      }),
    );
    if (!ok) return;

    const failures: string[] = [];
    let done = 0;
    setBatchProgress({ done: 0, total: jobs.length });
    for (const { row, params } of jobs) {
      try {
        const res = await fetch('/api/payments-jobs/auto-distribute', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(params),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
        done += 1;
      } catch (error: any) {
        failures.push(`${row.transaction_date ?? ''} ${row.payment_id ?? ''}: ${error?.message || String(error)}`);
      }
      setBatchProgress((prev) => (prev ? { ...prev, done: prev.done + 1 } : prev));
    }
    setBatchProgress(null);
    setSelectedIds(new Set());
    await dataChanged();
    await appAlert(
      failures.length === 0
        ? lt('Distributed {v0} payment{v1}.', { v0: done, v1: done !== 1 ? plS() : '' })
        : lt('Distributed {v0} of {v1}. Not distributed:', { v0: done, v1: jobs.length }) + '\n' + failures.join('\n'),
    );
  };

  // Remove the job distributions of every ticked transaction (only that transaction's; emitted ones are refused).
  const handleBatchRemove = async () => {
    const rows = sortedData.filter((row) => selectedIds.has(String(row.id)));
    const targets = rows
      .map((row) => ({ row, params: autoDistributeParams(row, paymentMap, paymentIdMap, projectUuid) }))
      .filter((x) => x.params != null && (x.params.batch_partition_uuid || x.params.raw_record_uuid))
      .map(({ row, params }) => {
        const key = params!.batch_partition_uuid
          ? `${params!.payment_uuid}:batch:${params!.batch_partition_uuid}`
          : `${params!.payment_uuid}:raw:${params!.raw_record_uuid}`;
        return { row, params: params!, count: (distributionMap.get(key) ?? []).length };
      })
      .filter((x) => x.count > 0);
    if (targets.length === 0) {
      await appAlert(lt('None of the selected payments is distributed to jobs.'));
      return;
    }
    const ok = await appConfirm(
      lt('Remove the job distributions of {v0} selected payment{v1}? The payments stay; only how they are split across the jobs is deleted.', {
        v0: targets.length,
        v1: targets.length !== 1 ? plS() : '',
      }),
    );
    if (!ok) return;

    const failures: string[] = [];
    let done = 0;
    setBatchProgress({ done: 0, total: targets.length });
    for (const { row, params } of targets) {
      try {
        const query = new URLSearchParams({ payment_uuid: params.payment_uuid });
        if (params.batch_partition_uuid) query.set('batch_partition_uuid', params.batch_partition_uuid);
        else query.set('raw_record_uuid', params.raw_record_uuid!);
        const res = await fetch(`/api/payments-jobs?${query.toString()}`, { method: 'DELETE' });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
        done += 1;
      } catch (error: any) {
        failures.push(`${row.transaction_date ?? ''} ${row.payment_id ?? ''}: ${error?.message || String(error)}`);
      }
      setBatchProgress((prev) => (prev ? { ...prev, done: prev.done + 1 } : prev));
    }
    setBatchProgress(null);
    setSelectedIds(new Set());
    await dataChanged();
    await appAlert(
      failures.length === 0
        ? lt('Removed the distributions of {v0} payment{v1}.', { v0: done, v1: done !== 1 ? plS() : '' })
        : lt('Removed {v0} of {v1}. Not removed:', { v0: done, v1: targets.length }) + '\n' + failures.join('\n'),
    );
  };

  // ── Persist columns to localStorage ───────────────────────────────────────
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const normalizedColumns = normalizeColumns(columns);
      localStorage.setItem(JOB_DIST_STORAGE_KEY, JSON.stringify(normalizedColumns));
      localStorage.setItem(`${JOB_DIST_STORAGE_KEY}-v`, JOB_DIST_STORAGE_VERSION);
    }
  }, [columns]);

  // ── Resize mouse handlers ─────────────────────────────────────────────────
  useEffect(() => {
    if (!isResizing) return;

    const handleMouseMove = (e: MouseEvent) => {
      const delta = e.clientX - isResizing.startX;
      const newWidth = Math.max(50, isResizing.startWidth + delta);
      setColumns(cols =>
        cols.map(c => (c.key === isResizing.column ? { ...c, width: newWidth } : c))
      );
    };

    const handleMouseUp = () => setIsResizing(null);

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizing]);

  // ── Column helpers ────────────────────────────────────────────────────────
  const visibleColumns = useMemo(() => columns.filter(c => c.visible), [columns]);

  const toggleColVisibility = (key: BankTxColKey) =>
    setColumns(cols => cols.map(c => (c.key === key ? { ...c, visible: !c.visible } : c)));

  // ── Drag handlers ─────────────────────────────────────────────────────────
  const handleDragStart = (e: React.DragEvent, key: BankTxColKey) => {
    setDraggedColumn(key);
    e.dataTransfer.effectAllowed = 'move';
  };
  const handleDragOver = (e: React.DragEvent, key: BankTxColKey) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (draggedColumn && draggedColumn !== key) setDragOverColumn(key);
  };
  const handleDragLeave = () => setDragOverColumn(null);
  const handleDrop = (e: React.DragEvent, targetKey: BankTxColKey) => {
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

  // ── Sorting ───────────────────────────────────────────────────────────────
  const handleSort = (key: BankTxColKey) => {
    if (sortColumn === key) {
      setSortDirection(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortColumn(key);
      setSortDirection('asc');
    }
  };

  // ── Get column values for filtering ───────────────────────────────────────
  const getColumnValues = (key: BankTxColKey): string[] => {
    const valueSet = new Set<string>();
    transactions.forEach(row => {
      const val = getRowValue(row, key);
      if (val !== null && val !== undefined && val !== '') {
        valueSet.add(String(val));
      }
    });
    return Array.from(valueSet).sort();
  };

  // ── Get row value by column key ───────────────────────────────────────────
  const getRowValue = (row: BankTransactionRow, key: BankTxColKey): any => {
    switch (key) {
      case 'actions': return null;
      case 'date': return row.transaction_date;
      case 'account': return row.account_number;
      case 'caAccount': return row.counteragent_account_number;
      case 'amount': return row.account_currency_amount;
      case 'nominalAmount': return row.nominal_amount;
      case 'financialCode': return row.financial_code;
      case 'nomIso': return row.nominal_currency_code;
      case 'paymentId': return row.payment_id;
      case 'batchId': return row.batch_id;
      case 'description': return row.description;
      case 'id1': return row.dockey;
      case 'id2': return row.entriesid;
      default: return null;
    }
  };

  // ── Search filtering ──────────────────────────────────────────────────────
  const searchFilteredData = useMemo(() => {
    if (!searchTerm.trim()) return transactions;
    const lower = searchTerm.toLowerCase();
    return transactions.filter(row =>
      Object.values(row).some(val =>
        val != null && String(val).toLowerCase().includes(lower)
      )
    );
  }, [transactions, searchTerm]);

  // ── Column filtering ──────────────────────────────────────────────────────
  const filteredData = useMemo(() => {
    if (filters.size === 0) return searchFilteredData;
    return searchFilteredData.filter(row =>
      Array.from(filters.entries()).every(([col, filter]) => {
        const value = getRowValue(row, col as BankTxColKey);
        if (filter.mode === 'facet') {
          return filter.values.has(String(value));
        }
        // Advanced filters (range, etc.) could be added here
        return true;
      })
    );
  }, [searchFilteredData, filters]);

  // ── Sorting ───────────────────────────────────────────────────────────────
  const sortedData = useMemo(() => {
    if (!sortColumn) return filteredData;
    const sorted = [...filteredData];
    sorted.sort((a, b) => {
      const aVal = getRowValue(a, sortColumn);
      const bVal = getRowValue(b, sortColumn);
      if (aVal === null || aVal === undefined) return 1;
      if (bVal === null || bVal === undefined) return -1;

      let comparison = 0;
      if (typeof aVal === 'number' && typeof bVal === 'number') {
        comparison = aVal - bVal;
      } else {
        comparison = String(aVal).localeCompare(String(bVal));
      }
      return sortDirection === 'asc' ? comparison : -comparison;
    });
    return sorted;
  }, [filteredData, sortColumn, sortDirection]);

  // rows shown that can be distributed (they resolve to an income payment)
  const selectableIds = useMemo(
    () =>
      sortedData
        .filter((row) => autoDistributeParams(row, paymentMap, paymentIdMap, projectUuid) != null)
        .map((row) => String(row.id)),
    [sortedData, paymentMap, paymentIdMap, projectUuid],
  );
  const selectedShownCount = selectableIds.filter((id) => selectedIds.has(id)).length;

  const totals = useMemo(() => {
    return {
      amount: sortedData.reduce((sum, row) => sum + Number(row.account_currency_amount ?? 0), 0),
      nominalAmount: sortedData.reduce((sum, row) => sum + Number(row.nominal_amount ?? 0), 0),
    };
  }, [sortedData]);

  // ── Export handle (exposed to parent via forwardRef) ──────────────────────
  useImperativeHandle(ref, () => ({
    getExportData: () => {
      if (!sortedData.length) return null;

      const exportColumns = visibleColumns
        .filter(column => column.key !== 'actions')
        .map(column => ({
          key: exportKeyMap[column.key],
          label: column.label,
          visible: true,
          format: column.format,
        }));

      const exportRows = buildDistributionExportRows(sortedData, paymentMap, paymentIdMap, distributionMap);

      return {
        rows: exportRows,
        columns: [
          ...exportColumns,
          { key: 'jobName', label: 'Job Name', visible: true },
          { key: 'factoryNo', label: 'Factory No', visible: true },
          { key: 'sellingPrice', label: 'Selling Price', visible: true, format: 'currency' },
          { key: 'allocationPercent', label: 'Allocation %', visible: true, format: 'percent' },
          { key: 'distributedAmount', label: 'Distributed Amount', visible: true, format: 'currency' },
          { key: 'distributedAmountAccountCurr', label: 'Distributed Amount (Account Curr)', visible: true, format: 'currency' },
        ],
        sheetName: 'Job Distributions',
      };
    },
    getEmailDistributions: () => {
      if (loading || !dataComplete) return null;
      return buildDistributionExportRows(transactions, paymentMap, paymentIdMap, distributionMap).map((r) => ({
        id1: String(r.id1 ?? ''),
        id2: String(r.id2 ?? ''),
        date: r.date || null,
        jobUuid: r.jobUuid ?? null,
        amount: Number(r.distributedAmount || 0),
        amountGel: Number(r.distributedAmountAccountCurr || 0),
      }));
    },
    refreshData: async () => {
      await fetchData(true);
    },
  }), [dataComplete, distributionMap, fetchData, loading, paymentIdMap, paymentMap, sortedData, transactions, visibleColumns]);

  // Export functionality moved to parent HandoversTable for global XLSX export
  // This component now exposes data via props callback if needed

  if (!projectUuid) {
    return (
      <div className="rounded-lg border bg-white p-8 text-center text-muted-foreground">
        <T k="handovers.selectProjectDistributions" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex items-center gap-3 flex-wrap">
        <h3 className="text-lg font-semibold mr-auto"><T k="handovers.jobDistributions" /></h3>

        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder={t('handovers.searchTransactions')}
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
                    id={`jdcol-${col.key}`}
                    checked={col.visible}
                    onCheckedChange={() => toggleColVisibility(col.key)}
                  />
                  <Label htmlFor={`jdcol-${col.key}`} className="text-sm cursor-pointer">
                    <ColumnName label={col.label} />
                  </Label>
                </div>
              ))}
            </div>
          </PopoverContent>
        </Popover>



        <Button
          size="sm"
          onClick={handleBatchDistribute}
          disabled={selectedShownCount === 0 || batchProgress != null || loading}
          title={lt('Split each ticked payment across the jobs by selling price, like All (Weighted)')}
        >
          {batchProgress ? (
            <>
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              {lt('Distributing {v0} / {v1}…', { v0: batchProgress.done, v1: batchProgress.total })}
            </>
          ) : (
            lt('Distribute selected ({v0})', { v0: selectedShownCount })
          )}
        </Button>

        <Button
          size="sm"
          variant="outline"
          onClick={handleBatchRemove}
          disabled={selectedShownCount === 0 || batchProgress != null || loading}
          title={lt('Delete the job distributions of each ticked payment (emitted ones cannot be deleted)')}
        >
          {lt('Remove distributions ({v0})', { v0: selectedShownCount })}
        </Button>

        <Button
          variant="outline"
          size="sm"
          onClick={() => fetchData()}
          disabled={loading}
          title={lt('Refresh transactions')}
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
        </Button>

        <span className="text-sm text-muted-foreground">
          {loading
            ? lt('Loading…')
            : lt('{v0} transaction{v1}', { v0: sortedData.length, v1: sortedData.length !== 1 ? plS() : '' })}
        </span>
      </div>

      {/* Table */}
      {loading ? (
        <div className="flex justify-center items-center h-32">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : sortedData.length === 0 ? (
        <div className="rounded-lg border bg-white p-6 text-center text-muted-foreground">
          {lt('No matching bank transactions for this project.')}
        </div>
      ) : (
        <div className="rounded-lg border bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table style={{ tableLayout: 'fixed', width: '100%' }} className="border-collapse">
              <thead className="sticky top-0 z-10 bg-white">
                <tr className="border-b-2 border-gray-200">
                  <th className="px-3 py-3 sticky top-0 z-10 bg-gray-50" style={{ width: 44, minWidth: 44, maxWidth: 44 }}>
                    <Checkbox
                      aria-label={lt('Select all transactions shown')}
                      checked={selectableIds.length > 0 && selectableIds.every((id) => selectedIds.has(id))}
                      disabled={selectableIds.length === 0 || batchProgress != null}
                      onCheckedChange={(checked) => {
                        setSelectedIds(checked ? new Set(selectableIds) : new Set());
                      }}
                    />
                  </th>
                  {visibleColumns.map(column => (
                    <th
                      key={column.key}
                      className={`font-semibold cursor-move overflow-hidden text-left px-4 py-3 text-sm sticky top-0 z-10 bg-gray-50 ${
                        draggedColumn === column.key ? 'opacity-50' : ''
                      } ${dragOverColumn === column.key ? 'border-l-4 border-blue-500' : ''}`}
                      style={{ width: column.width, minWidth: column.width, maxWidth: column.width, position: 'relative' }}
                      draggable={!isResizing}
                      onDragStart={e => handleDragStart(e, column.key)}
                      onDragOver={e => handleDragOver(e, column.key)}
                      onDragLeave={handleDragLeave}
                      onDrop={e => handleDrop(e, column.key)}
                      onDragEnd={handleDragEnd}
                    >
                      <div className="flex items-center gap-2 pr-4 overflow-hidden">
                        <span className="truncate font-medium">{column.label || defaultBankTxColumns.find(c => c.key === column.key)?.label || lt('Actions')}</span>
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
                  ))}
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-200">
                {sortedData.map((row, idx) => {
                const paymentInfo = resolvePaymentInfo(row, paymentMap, paymentIdMap);
                const paymentUuid = paymentInfo?.paymentUuid ?? null;
                
                // Build composite key matching the distribution map key format
                const distributionKey = paymentUuid
                  ? (row.batch_partition_uuid
                    ? `${paymentUuid}:batch:${row.batch_partition_uuid}`
                    : row.raw_record_uuid
                    ? `${paymentUuid}:raw:${row.raw_record_uuid}`
                    : paymentUuid)
                  : null;
                
                const distributionValue = distributionKey ? (distributionMap.get(distributionKey) ?? []) : [];

                if (idx < 5) { // Only log first 5 rows to avoid spam
                  console.log('[Job Dist] Row payment lookup:', {
                    rowId: row.id,
                    payment_id: row.payment_id,
                    batch_partition_uuid: row.batch_partition_uuid,
                    raw_record_uuid: row.raw_record_uuid,
                    financial_code: row.financial_code,
                    resolved_payment_uuid: paymentUuid,
                    distribution_key: distributionKey,
                    has_distributions: distributionValue.length > 0,
                    distribution_count: distributionValue.length,
                  });
                }

                const nominalAmount = Number(row.nominal_amount ?? 0);
                const accountAmount = Number(row.account_currency_amount ?? 0);
                const hasNominal = Number.isFinite(nominalAmount) && nominalAmount !== 0;
                const paymentAmount = hasNominal
                  ? nominalAmount
                  : (Number.isFinite(accountAmount) ? accountAmount : 0);
                const rawRate = hasNominal && Number.isFinite(accountAmount)
                  ? accountAmount / nominalAmount
                  : 1;
                const accountCurrencyRate = Number.isFinite(rawRate) && rawRate !== 0 ? rawRate : 1;
                const paymentCurrencyCode = row.nominal_currency_code || paymentInfo?.currencyCode || 'GEL';
                const paymentFinancialCodeUuid = row.financial_code_uuid || paymentInfo?.financialCodeUuid || null;

                return (
                  <tr key={row.id} className={selectedIds.has(String(row.id)) ? 'bg-blue-50' : 'hover:bg-gray-50'}>
                    <td className="px-3 py-2" style={{ width: 44 }}>
                      {paymentUuid && row.payment_id ? (
                        <Checkbox
                          aria-label={lt('Select transaction')}
                          checked={selectedIds.has(String(row.id))}
                          {...shiftSelect(String(row.id), () => selectableIds, selectedIds.has(String(row.id)), applyToSet(setSelectedIds))}
                          disabled={batchProgress != null}
                          onCheckedChange={() => toggleSelected(String(row.id))}
                        />
                      ) : null}
                    </td>
                    {visibleColumns.map(column => {
                      const value = getRowValue(row, column.key);
                      const formatted = fmtVal(value, column.format, column.key);

                      if (column.key === 'actions') {
                        return (
                          <td key={column.key} className="px-4 py-2 text-sm" style={{ width: column.width }}>
                            <div className="flex items-center gap-1">
                            {row.raw_record_uuid ? (
                              <TransactionEditButton
                                rawRecordUuid={row.raw_record_uuid}
                                batchPartitionUuid={row.batch_partition_uuid}
                                disabled={batchProgress != null}
                                onChanged={() => void dataChanged()}
                              />
                            ) : null}
                            {paymentUuid && row.payment_id ? (
                              <JobDistributionGrid
                                paymentUuid={paymentUuid}
                                batchPartitionUuid={row.batch_partition_uuid}
                                rawRecordUuid={row.raw_record_uuid}
                                paymentId={row.payment_id}
                                paymentAmount={paymentAmount}
                                paymentCurrencyCode={paymentCurrencyCode}
                                accountCurrencyRate={accountCurrencyRate}
                                projectUuid={projectUuid}
                                financialCodeUuid={paymentFinancialCodeUuid}
                                value={distributionValue}
                                onChange={(saved) => {
                                  // Saved: show it at once, the refresh of the tables follows
                                  if (!distributionKey) return;
                                  setDistributionMap((prev) =>
                                    new Map(prev).set(distributionKey, saved.filter((r) => Number(r.amount) > 0)),
                                  );
                                }}
                                onSave={() => void dataChanged()}
                              />
                            ) : null}
                            </div>
                          </td>
                        );
                      }

                      if (column.key === 'paymentId') {
                        return (
                          <td key={column.key} className="px-4 py-2 text-sm" style={{ width: column.width }}>
                            {row.payment_id || ''}
                          </td>
                        );
                      }

                      // Batch ID: a pencil to edit the split, or Split into batches
                      if (column.key === 'batchId') {
                        const canSplit =
                          Boolean(row.batch_id) === Boolean(row.batch_partition_uuid) &&
                          row.raw_record_uuid && row.bank_account_uuid && row.dockey && row.entriesid;
                        return (
                          <td key={column.key} className="px-4 py-2 text-sm" style={{ width: column.width }}>
                            <div className="flex items-center gap-1">
                              {canSplit ? (
                                <BatchButton
                                  batchId={row.batch_id}
                                  current={{
                                    paymentId: row.payment_id,
                                    amount: accountAmount,
                                    nominalAmount: hasNominal ? nominalAmount : null,
                                  }}
                                  distributed={distributionValue.length > 0}
                                  rawRecordUuid={row.raw_record_uuid!}
                                  rawRecordId1={row.dockey ?? ''}
                                  rawRecordId2={row.entriesid ?? ''}
                                  bankAccountUuid={row.bank_account_uuid!}
                                  counteragentUuid={row.counteragent_uuid}
                                  accountCurrencyUuid={row.account_currency_uuid}
                                  accountCurrencyCode={row.account_currency_code}
                                  rateDate={row.correction_date || row.transaction_date}
                                  description={row.description}
                                  disabled={batchProgress != null}
                                  onSaved={() => void dataChanged()}
                                />
                              ) : null}
                              <span>{formatted}</span>
                            </div>
                          </td>
                        );
                      }

                      // Number columns: right-aligned
                      if (column.key === 'amount' || column.key === 'nominalAmount') {
                        return (
                          <td key={column.key} className="px-4 py-2 text-sm text-right" style={{ width: column.width }}>
                            {formatted}
                          </td>
                        );
                      }

                      // Description: truncate
                      if (column.key === 'description') {
                        return (
                          <td key={column.key} className="px-4 py-2 text-sm truncate" style={{ width: column.width }} title={String(value || '')}>
                            {formatted}
                          </td>
                        );
                      }

                      // Default: left-aligned
                      return (
                        <td key={column.key} className="px-4 py-2 text-sm" style={{ width: column.width }}>
                          {formatted}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
              </tbody>
              <tfoot className="bg-gray-50 font-semibold text-sm">
                <tr className="border-t border-gray-200">
                  {visibleColumns.map((column, index) => {
                    if (index === 0) {
                      return (
                        <td key="totals-label" className="px-4 py-3 text-sm font-semibold" style={{ width: column.width }}>
                          {lt('Total')}
                        </td>
                      );
                    }

                    if (column.key === 'amount') {
                      return (
                        <td key="totals-amount" className="px-4 py-3 text-sm text-right tabular-nums" style={{ width: column.width }}>
                          {fmtVal(totals.amount, column.format, column.key)}
                        </td>
                      );
                    }

                    if (column.key === 'nominalAmount') {
                      return (
                        <td key="totals-nominal" className="px-4 py-3 text-sm text-right tabular-nums" style={{ width: column.width }}>
                          {fmtVal(totals.nominalAmount, column.format, column.key)}
                        </td>
                      );
                    }

                    return (
                      <td key={`totals-${column.key}`} className="px-4 py-3 text-sm" style={{ width: column.width }} />
                    );
                  })}
                </tr>
              </tfoot>
            </table>
        </div>
      </div>
    )}
    </div>
  );
});

HandoverJobDistributionsGrid.displayName = 'HandoverJobDistributionsGrid';
