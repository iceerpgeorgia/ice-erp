'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { applyToSet, useShiftSelect } from '@/lib/use-shift-select';
import * as XLSX from 'xlsx';
import { useParams } from 'next/navigation';
import { Edit2, Eye, Filter, Plus, Search, Settings, Trash2, X } from 'lucide-react';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Checkbox } from '../../../components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '../../../components/ui/popover';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../../components/ui/dialog';
import { BankTransactionsTable } from '../../../components/figma/bank-transactions-table';
import type { BankTransaction } from '../../../components/figma/bank-transactions-table';
import { AddProjectDialog } from '../../../components/figma/add-project-dialog';
import { WaybillDetailDialog } from '../../../components/figma/waybill-detail-dialog';
import { Combobox } from '../../../components/ui/combobox';
import { Label } from '../../../components/ui/label';
import { ColumnFilterPopover } from '../../../components/figma/shared/column-filter-popover';
import { ClearFiltersButton } from '../../../components/figma/shared/clear-filters-button';
import type { FilterState, ColumnFilter, ColumnFormat } from '../../../components/figma/shared/table-filters';
import { matchesFilter, buildFacetBaseData, buildUniqueValuesCache } from '../../../components/figma/shared/table-filters';
import { normalizeToIsoDate, toDateInputValue, toDateSortTimestamp, toDisplayDate } from '../../../lib/date-normalization';
import { ColumnName, T, lt } from '@/lib/i18n/client';
import { savePaymentRequest } from '@/components/payment-phone-prompt';

const formatDate = (date: string | Date): string => {
  return toDisplayDate(date);
};

const toValidDate = (val: any): Date | null => {
  if (!val) return null;
  if (val instanceof Date) return val;
  const d = new Date(val);
  return isNaN(d.getTime()) ? null : d;
};

const toISO = (d: Date | null): string => (d ? d.toISOString() : '');

const toInputDate = (val: any): string => {
  return toDateInputValue(val);
};

type StatementRow = {
  id: string;
  type: 'ledger' | 'bank' | 'adjustment';
  paymentId: string | null;
  date: string;
  dateSort: number;
  ledgerId?: number;
  bankId?: number;
  batchPartitionId?: number | null;
  bankSourceId?: number;
  bankUuid?: string;
  adjustmentId?: number;
  effectiveDateRaw?: string | null;
  project: string | null;
  financialCode: string | null;
  job: string | null;
  incomeTax: boolean | null;
  currency: string | null;
  confirmed?: boolean | null;
  accrual: number;
  order: number;
  payment: number;
  ppc: number;
  account: string;
  bankAccount: string;
  comment: string;
  id1?: string | null;
  id2?: string | null;
  batchId?: string | null;
};

type ColumnKey = keyof StatementRow;

type ColumnConfig = {
  key: ColumnKey;
  label: string;
  visible: boolean;
  sortable: boolean;
  filterable: boolean;
  width: number;
  align?: 'left' | 'right';
  format?: ColumnFormat;
};

const defaultColumns: ColumnConfig[] = [
  { key: 'date', label: 'Date', visible: true, sortable: true, filterable: true, width: 120, align: 'left', format: 'date' },
  { key: 'type', label: 'Type', visible: true, sortable: true, filterable: true, width: 100, align: 'left' },
  { key: 'paymentId', label: 'Payment ID', visible: true, sortable: true, filterable: true, width: 160, align: 'left' },
  { key: 'project', label: 'Project', visible: true, sortable: true, filterable: true, width: 200, align: 'left' },
  { key: 'financialCode', label: 'Fin. Code', visible: true, sortable: true, filterable: true, width: 180, align: 'left' },
  { key: 'job', label: 'Job', visible: true, sortable: true, filterable: true, width: 160, align: 'left' },
  { key: 'incomeTax', label: 'Income Tax', visible: true, sortable: true, filterable: true, width: 120, align: 'left', format: 'boolean' },
  { key: 'currency', label: 'Currency', visible: true, sortable: true, filterable: true, width: 110, align: 'left' },
  { key: 'accrual', label: 'Accrual', visible: true, sortable: true, filterable: true, width: 120, align: 'right', format: 'currency' },
  { key: 'order', label: 'Order', visible: true, sortable: true, filterable: true, width: 120, align: 'right', format: 'currency' },
  { key: 'payment', label: 'Payment', visible: true, sortable: true, filterable: true, width: 120, align: 'right', format: 'currency' },
  { key: 'confirmed', label: 'Confirmed', visible: true, sortable: true, filterable: true, width: 120, align: 'left', format: 'boolean' },
  { key: 'ppc', label: 'PPC', visible: true, sortable: true, filterable: true, width: 120, align: 'right', format: 'currency' },
  { key: 'batchId', label: 'Batch ID', visible: false, sortable: true, filterable: true, width: 160, align: 'left' },
  { key: 'id1', label: 'ID1', visible: false, sortable: true, filterable: true, width: 140, align: 'left' },
  { key: 'id2', label: 'ID2', visible: false, sortable: true, filterable: true, width: 140, align: 'left' },
  { key: 'account', label: 'CA Account', visible: true, sortable: true, filterable: true, width: 220, align: 'left' },
  { key: 'bankAccount', label: 'Account', visible: true, sortable: true, filterable: true, width: 260, align: 'left' },
  { key: 'comment', label: 'Comment', visible: true, sortable: true, filterable: true, width: 320, align: 'left', format: 'text' },
];

export default function CounteragentStatementPage() {
  const params = useParams();
  const counteragentUuid = params.counteragentUuid as string;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statement, setStatement] = useState<any>(null);
  const [columns, setColumns] = useState<ColumnConfig[]>(defaultColumns);
  const [filters, setFilters] = useState<FilterState>(new Map());
  const [sortColumn, setSortColumn] = useState<ColumnKey>('date');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [isResizing, setIsResizing] = useState<{ column: ColumnKey; startX: number; startWidth: number; element: HTMLElement } | null>(null);
  const [isInitialized, setIsInitialized] = useState(false);
  const [isLedgerEditOpen, setIsLedgerEditOpen] = useState(false);
  const [isLedgerSaving, setIsLedgerSaving] = useState(false);
  const [isLedgerDeleting, setIsLedgerDeleting] = useState(false);
  const [editingLedgerId, setEditingLedgerId] = useState<number | null>(null);
  const [editPaymentId, setEditPaymentId] = useState('');
  const [editEffectiveDate, setEditEffectiveDate] = useState('');
  const [editAccrual, setEditAccrual] = useState('');
  const [editOrder, setEditOrder] = useState('');
  const [editComment, setEditComment] = useState('');
  const [isBankEditDialogOpen, setIsBankEditDialogOpen] = useState(false);
  const [bankEditData, setBankEditData] = useState<any[]>([]);
  const [bankEditId, setBankEditId] = useState<number | null>(null);
  const [bankEditLoading, setBankEditLoading] = useState(false);
  const [isLedgerViewOpen, setIsLedgerViewOpen] = useState(false);
  const [isBankViewOpen, setIsBankViewOpen] = useState(false);
  const [loadingLedgerView, setLoadingLedgerView] = useState(false);
  const [loadingBankView, setLoadingBankView] = useState(false);
  const [ledgerViewRecord, setLedgerViewRecord] = useState<any | null>(null);
  const [bankViewRecord, setBankViewRecord] = useState<any | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [addLedgerStep, setAddLedgerStep] = useState<'payment' | 'ledger'>('payment');
  const [isCreatingPayment, setIsCreatingPayment] = useState(false);
  const [preSelectedPaymentId, setPreSelectedPaymentId] = useState<string | null>(null);
  const [paymentsReloadKey, setPaymentsReloadKey] = useState(0);
  const [selectedPaymentDetails, setSelectedPaymentDetails] = useState<{
    paymentId: string;
    counteragent: string;
    project: string;
    job: string;
    financialCode: string;
    incomeTax: boolean;
    currency: string;
  } | null>(null);
  const [projects, setProjects] = useState<Array<{ projectUuid?: string; project_uuid?: string; projectIndex?: string; project_index?: string; projectName?: string; project_name?: string }>>([]);
  const [counteragents, setCounteragents] = useState<Array<{ counteragent_uuid?: string; counteragentUuid?: string; counteragent?: string; name?: string; identification_number?: string; identificationNumber?: string }>>([]);
  const [financialCodes, setFinancialCodes] = useState<Array<{ uuid: string; validation: string; code: string }>>([]);
  const [currencies, setCurrencies] = useState<Array<{ uuid: string; code: string; name: string }>>([]);
  const [jobs, setJobs] = useState<Array<{ jobUuid: string; jobName: string; jobDisplay?: string }>>([]);
  const [selectedCounteragentUuid, setSelectedCounteragentUuid] = useState('');
  const [selectedProjectUuid, setSelectedProjectUuid] = useState('');
  const [selectedFinancialCodeUuid, setSelectedFinancialCodeUuid] = useState('');
  const [selectedJobUuid, setSelectedJobUuid] = useState('');
  const [selectedCurrencyUuid, setSelectedCurrencyUuid] = useState('');
  const [selectedIncomeTax, setSelectedIncomeTax] = useState(false);
  const [payments, setPayments] = useState<Array<{ 
    paymentId: string; 
    counteragentUuid?: string | null;
    counteragentName?: string;
    projectIndex?: string;
    projectName?: string;
    jobName?: string;
    financialCode?: string;
    incomeTax?: boolean;
    currencyCode?: string;
    isProjection?: boolean;
  }>>([]);
  const [selectedPaymentId, setSelectedPaymentId] = useState('');
  const [effectiveDate, setEffectiveDate] = useState('');
  const [accrual, setAccrual] = useState('');
  const [order, setOrder] = useState('');
  const [comment, setComment] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectedBankIds, setSelectedBankIds] = useState<Set<number>>(new Set());
  const [isBulkEditOpen, setIsBulkEditOpen] = useState(false);
  const [bulkPaymentId, setBulkPaymentId] = useState('');
  const [isBulkSaving, setIsBulkSaving] = useState(false);
  const [waybillDialogRsId, setWaybillDialogRsId] = useState<string | null>(null);

  const normalizePaymentKey = useCallback((value: string) => {
    const trimmed = value.trim();
    const base = trimmed.includes(':') ? trimmed.split(':')[0] : trimmed;
    return base.toLowerCase();
  }, []);

  const paymentInfoMap = useMemo(() => {
    const map = new Map<
      string,
      {
        project: string | null;
        financialCode: string | null;
        job: string | null;
        incomeTax: boolean | null;
        currency: string | null;
      }
    >();

    for (const payment of payments) {
      if (!payment.paymentId) continue;
      const key = normalizePaymentKey(payment.paymentId);
      if (!key) continue;
      const existing = map.get(key) || {
        project: null,
        financialCode: null,
        job: null,
        incomeTax: null,
        currency: null,
      };
      map.set(key, {
        project: existing.project ?? payment.projectIndex ?? payment.projectName ?? null,
        financialCode: existing.financialCode ?? payment.financialCode ?? null,
        job: existing.job ?? payment.jobName ?? null,
        incomeTax: existing.incomeTax ?? payment.incomeTax ?? null,
        currency: existing.currency ?? payment.currencyCode ?? null,
      });
    }

    return map;
  }, [payments, normalizePaymentKey]);

  const getPaymentInfo = useCallback(
    (paymentId: string | null) => {
      if (!paymentId) {
        return {
          project: null,
          financialCode: null,
          job: null,
          incomeTax: null,
          currency: null,
        };
      }

      const key = normalizePaymentKey(paymentId);
      const payment = paymentInfoMap.get(key);
      if (!payment) {
        return {
          project: null,
          financialCode: null,
          job: null,
          incomeTax: null,
          currency: null,
        };
      }

      return {
        project: payment.project,
        financialCode: payment.financialCode,
        job: payment.job,
        incomeTax: payment.incomeTax,
        currency: payment.currency,
      };
    },
    [normalizePaymentKey, paymentInfoMap]
  );

  const handleBankTransactionUpdated = useCallback(
    (transaction: BankTransaction) => {
      const resolvedPaymentId = transaction.paymentIdRaw !== undefined
        ? transaction.paymentIdRaw
        : (transaction.paymentId || null);
      setBankEditData((prev) =>
        prev.map((row) =>
          row.id === transaction.id
            ? {
                ...row,
                paymentId: resolvedPaymentId,
                projectUuid: transaction.projectUuid || null,
                financialCodeUuid: transaction.financialCodeUuid || null,
                nominalCurrencyUuid: transaction.nominalCurrencyUuid || null,
                accountCurrencyUuid: transaction.accountCurrencyUuid || row.accountCurrencyUuid,
                accountCurrencyCode: transaction.accountCurrencyCode || row.accountCurrencyCode,
                accountCurrencyAmount: transaction.accountCurrencyAmount ?? row.accountCurrencyAmount,
                nominalAmount: transaction.nominalAmount ?? row.nominalAmount,
                correctionDate: transaction.correctionDate || null,
                parsingLock: transaction.parsingLock ?? row.parsingLock,
                projectIndex: transaction.projectIndex || row.projectIndex,
                financialCode: transaction.financialCode || row.financialCode,
                nominalCurrencyCode: transaction.nominalCurrencyCode || row.nominalCurrencyCode,
                accountNumber: transaction.accountNumber || row.accountNumber,
                bankName: transaction.bankName || row.bankName,
                description: transaction.description ?? row.description,
                updatedAt: transaction.updatedAt || row.updatedAt,
              }
            : row
        )
      );

      setStatement((prev: any) => {
        if (!prev) return prev;
        const info = getPaymentInfo(resolvedPaymentId);
        const nextBankTransactions = (prev.bankTransactions || []).map((tx: any) => {
          if (Number(tx.id) !== transaction.id) return tx;
          const accountLabel =
            `${transaction.accountNumber || ''} ${transaction.accountCurrencyCode || ''}`.trim() ||
            tx.accountLabel ||
            '-';
          const project = transaction.projectIndex || info.project || tx.project || null;
          const financialCode = transaction.financialCode || info.financialCode || tx.financialCode || null;
          const job = info.job || tx.job || null;
          const incomeTax = info.incomeTax ?? tx.incomeTax ?? null;
          const currency = resolvedPaymentId
            ? (transaction.nominalCurrencyCode || tx.nominalCurrencyCode || transaction.accountCurrencyCode || tx.accountCurrencyCode || null)
            : (transaction.accountCurrencyCode || tx.accountCurrencyCode || null);
          return {
            ...tx,
            paymentId: resolvedPaymentId,
            accountCurrencyAmount:
              transaction.accountCurrencyAmount != null
                ? Number(transaction.accountCurrencyAmount)
                : tx.accountCurrencyAmount,
            nominalAmount:
              transaction.nominalAmount != null
                ? Number(transaction.nominalAmount)
                : tx.nominalAmount,
            date: transaction.date || tx.date,
            description: transaction.description ?? tx.description,
            counteragentAccountNumber:
              transaction.counteragentAccountNumber ?? tx.counteragentAccountNumber,
            accountLabel,
            batchId: transaction.batchId ?? tx.batchId ?? null,
            project,
            financialCode,
            job,
            incomeTax,
            currency,
          };
        });
        const nextPaymentIds = resolvedPaymentId
          ? prev.paymentIds?.includes(resolvedPaymentId)
            ? prev.paymentIds
            : [...(prev.paymentIds || []), resolvedPaymentId]
          : prev.paymentIds;
        return {
          ...prev,
          bankTransactions: nextBankTransactions,
          paymentIds: nextPaymentIds,
        };
      });
    },
    [getPaymentInfo]
  );

  const handleBankDialogClose = useCallback(async (changed: boolean) => {
    setIsBankEditDialogOpen(false);
    if (!changed) return;
    // Silently refresh the statement so the edited row reflects the latest data
    try {
      const response = await fetch(
        `/api/counteragent-statement?counteragentUuid=${encodeURIComponent(counteragentUuid)}`
      );
      if (response.ok) {
        const result = await response.json();
        setStatement(result);
      }
    } catch {
      // silent — optimistic update from handleBankTransactionUpdated is still visible
    }
  }, [counteragentUuid]);

  useEffect(() => {
    const saved = localStorage.getItem('counteragentStatementColumns');
    if (saved) {
      try {
        const savedColumns = JSON.parse(saved) as ColumnConfig[];
        const defaultColumnsMap = new Map(defaultColumns.map((col) => [col.key, col]));
        const validSavedColumns = savedColumns.filter((savedCol) => defaultColumnsMap.has(savedCol.key));
        const updatedSavedColumns = validSavedColumns.map((savedCol) => {
          const defaultCol = defaultColumnsMap.get(savedCol.key);
          if (!defaultCol) return savedCol;
          return {
            ...defaultCol,
            visible: savedCol.visible,
            width: savedCol.width,
          };
        });
        const savedKeys = new Set(validSavedColumns.map((col) => col.key));
        const newColumns = defaultColumns.filter((col) => !savedKeys.has(col.key));
        if (updatedSavedColumns.length > 0) {
          setColumns([...updatedSavedColumns, ...newColumns]);
        }
      } catch {
        // ignore
      }
    }
    setIsInitialized(true);
  }, []);

  useEffect(() => {
    if (isInitialized) {
      localStorage.setItem('counteragentStatementColumns', JSON.stringify(columns));
    }
  }, [columns, isInitialized]);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (isResizing) {
        const deltaX = e.clientX - isResizing.startX;
        const newWidth = Math.max(20, isResizing.startWidth + deltaX);
        isResizing.element.style.width = `${newWidth}px`;
        isResizing.element.style.minWidth = `${newWidth}px`;
        isResizing.element.style.maxWidth = `${newWidth}px`;
      }
    };

    const handleMouseUp = () => {
      if (isResizing) {
        const finalWidth = parseInt(isResizing.element.style.width);
        setColumns((prev) =>
          prev.map((col) =>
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

  useEffect(() => {
    const fetchDictionaries = async () => {
      try {
        const projectsRes = await fetch('/api/projects-v2', { cache: 'no-store' });

        if (projectsRes.ok) {
          const projectsData = await projectsRes.json();
          const list = Array.isArray(projectsData)
            ? projectsData
            : Array.isArray(projectsData?.data)
              ? projectsData.data
              : [];
          setProjects(list);
        } else {
          const errorPayload = await projectsRes.json().catch(() => ({}));
          console.error('Failed to fetch projects:', projectsRes.status, errorPayload);
          setProjects([]);
        }

        const counteragentsRes = await fetch('/api/counteragents');
        if (counteragentsRes.ok) {
          const counteragentsData = await counteragentsRes.json();
          setCounteragents(Array.isArray(counteragentsData) ? counteragentsData : []);
        }

        const financialCodesRes = await fetch('/api/financial-codes?leafOnly=true');
        if (financialCodesRes.ok) {
          const financialCodesData = await financialCodesRes.json();
          setFinancialCodes(Array.isArray(financialCodesData) ? financialCodesData : []);
        }

        const currenciesRes = await fetch('/api/currencies');
        if (currenciesRes.ok) {
          const currenciesData = await currenciesRes.json();
          const list = Array.isArray(currenciesData)
            ? currenciesData
            : Array.isArray(currenciesData?.data)
              ? currenciesData.data
              : [];
          setCurrencies(list);
        }
      } catch (error) {
        console.error('Error fetching dictionaries:', error);
      }
    };

    fetchDictionaries();
  }, []);

  useEffect(() => {
    const fetchPayments = async () => {
      try {
        const response = await fetch('/api/payment-id-options?includeSalary=true&projectionMonths=36');
        if (!response.ok) throw new Error('Failed to fetch payments');
        const data = await response.json();
        if (!Array.isArray(data)) {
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
          isProjection: p.source === 'salary_projection',
        })));
      } catch (error) {
        console.error('Error fetching payments:', error);
      }
    };

    fetchPayments();
  }, [paymentsReloadKey]);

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

  const fetchStatement = useCallback(async () => {
    try {
      setLoading(true);
      const response = await fetch(
        `/api/counteragent-statement?counteragentUuid=${encodeURIComponent(counteragentUuid)}`
      );
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to load counteragent statement');
      }
      const result = await response.json();
      console.log('[counteragent-statement] received:', {
        paymentIds: result.paymentIds?.length ?? 0,
        ledger: result.ledgerEntries?.length ?? 0,
        bank: result.bankTransactions?.length ?? 0,
      });
      setStatement(result);
      setError(null);
    } catch (err: any) {
      console.error('[counteragent-statement] fetchStatement error:', err);
      setError(err.message || 'Failed to load counteragent statement');
    } finally {
      setLoading(false);
    }
  }, [counteragentUuid]);

  useEffect(() => {
    if (counteragentUuid) {
      fetchStatement();
    }
  }, [counteragentUuid, fetchStatement]);

  const rows: StatementRow[] = useMemo(() => {
    if (!statement) return [];
    try {
    return [
      ...(statement.ledgerEntries || []).map((entry: any) => {
        const info = getPaymentInfo(entry.paymentId || null);
        return {
          id: `ledger-${entry.id}`,
          type: 'ledger' as const,
          paymentId: entry.paymentId,
          date: formatDate(entry.effectiveDate),
          dateSort: toDateSortTimestamp(entry.effectiveDate),
          ledgerId: entry.id,
          effectiveDateRaw: entry.effectiveDate,
          project: entry.project ?? info.project ?? null,
          financialCode: entry.financialCode ?? info.financialCode ?? null,
          job: entry.job ?? info.job ?? null,
          incomeTax: entry.incomeTax ?? info.incomeTax ?? null,
          currency: entry.currency ?? info.currency ?? null,
          accrual: entry.accrual,
          order: entry.order,
          payment: 0,
          confirmed: entry.confirmed ?? false,
          ppc: 0,
          account: '-',
          bankAccount: '-',
          comment: entry.comment || '-',
          id1: null,
          id2: null,
          batchId: null,
        };
      }),
      ...(statement.bankTransactions || []).map((tx: any) => {
        const info = getPaymentInfo(tx.paymentId || null);
        return {
          id: `bank-${tx.id}`,
          type: 'bank' as const,
          paymentId: tx.paymentId || null,
          date: formatDate(tx.date),
          dateSort: toDateSortTimestamp(tx.date),
          bankId: tx.id,
          bankSourceId: tx.sourceId ?? tx.id,
          bankUuid: tx.uuid,
          batchPartitionId: tx.batchPartitionId ?? null,
          project: tx.project ?? info.project ?? null,
          financialCode: tx.financialCode ?? info.financialCode ?? null,
          job: tx.job ?? info.job ?? null,
          incomeTax: tx.incomeTax ?? info.incomeTax ?? null,
          currency: tx.currency ?? info.currency ?? null,
          accrual: 0,
          order: 0,
          payment: tx.nominalAmount,
          confirmed: null,
          ppc: tx.accountCurrencyAmount,
          account: tx.counteragentAccountNumber || '-',
          bankAccount: tx.accountLabel || '-',
          comment: tx.description || '-',
          id1: tx.id1 || null,
          id2: tx.id2 || null,
          batchId: tx.batchId || null,
        };
      }),
      ...(statement.adjustments || []).map((adj: any) => {
        const info = getPaymentInfo(adj.paymentId || null);
        return {
          id: `adj-${adj.id}`,
          type: 'adjustment' as const,
          paymentId: adj.paymentId || null,
          date: formatDate(adj.effectiveDate),
          dateSort: toDateSortTimestamp(adj.effectiveDate),
          adjustmentId: adj.id,
          project: adj.project ?? info.project ?? null,
          financialCode: adj.financialCode ?? info.financialCode ?? null,
          job: adj.job ?? info.job ?? null,
          incomeTax: adj.incomeTax ?? info.incomeTax ?? null,
          currency: adj.currency ?? info.currency ?? null,
          accrual: 0,
          order: 0,
          payment: adj.nominalAmount ?? adj.amount,
          confirmed: null,
          ppc: adj.faceAmount ?? adj.nominalAmount ?? adj.amount,
          account: '-',
          bankAccount: '-',
          comment: (adj.faceCurrencyCode && adj.faceAmount ? `[${adj.faceCurrencyCode} ${adj.faceAmount}] ` : '') + (adj.comment || '-'),
          id1: null,
          id2: null,
          batchId: null,
        };
      }),
    ].sort((a, b) => a.dateSort - b.dateSort);
    } catch (e: any) {
      console.error('[counteragent-statement] rows memo error:', e);
      return [];
    }
  }, [getPaymentInfo, statement]);

  const getFacetBaseData = useMemo(() => {
    return buildFacetBaseData(rows, '', filters, (row: any, key: string) => row[key]);
  }, [rows, filters]);

  const columnValues = useMemo(() => {
    const filterableKeys = columns.filter(c => c.filterable).map(c => c.key as string);
    return buildUniqueValuesCache(filterableKeys, getFacetBaseData, (row: any, key: string) => row[key]);
  }, [columns, getFacetBaseData]);

  const filteredRows = useMemo(() => {
    let filtered = [...rows];
    filters.forEach((filter, columnKey) => {
      filtered = filtered.filter((row) => {
        const value = (row as any)[columnKey];
        return matchesFilter(value, filter);
      });
    });

    const sortValue = (row: StatementRow) => {
      if (sortColumn === 'date') return row.dateSort;
      const value = (row as any)[sortColumn];
      if (typeof value === 'number') return value;
      if (typeof value === 'boolean') return value ? 1 : 0;
      return String(value ?? '').toLowerCase();
    };

    filtered.sort((a, b) => {
      const aVal = sortValue(a);
      const bVal = sortValue(b);
      if (aVal < bVal) return sortDirection === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortDirection === 'asc' ? 1 : -1;
      return 0;
    });

    return filtered;
  }, [rows, filters, sortColumn, sortDirection]);

  const allBankIds = useMemo(() => {
    if (!statement?.bankTransactions) return [] as number[];
    return (statement.bankTransactions as any[])
      .map((tx) => Number(tx.id))
      .filter((id) => Number.isFinite(id));
  }, [statement]);

  const selectableBankIds = useMemo(() => {
    if (!statement?.bankTransactions) return [] as number[];
    return (statement.bankTransactions as any[])
      .filter((tx) => !tx.batchId)
      .map((tx) => Number(tx.id))
      .filter((id) => Number.isFinite(id));
  }, [statement]);

  const visibleBankIds = useMemo(() => {
    return filteredRows
      .filter((row) => row.type === 'bank' && row.bankId && !row.batchId)
      .map((row) => Number(row.bankId))
      .filter((id) => Number.isFinite(id));
  }, [filteredRows]);

  useEffect(() => {
    if (!selectedBankIds.size) return;
    setSelectedBankIds((prev) => {
      const allowed = new Set(selectableBankIds);
      const next = new Set(Array.from(prev).filter((id) => allowed.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [selectableBankIds, selectedBankIds.size]);

  const filteredTotals = useMemo(() => {
    return filteredRows.reduce(
      (acc, row) => {
        acc.accrual += Number(row.accrual || 0);
        acc.order += Number(row.order || 0);
        acc.payment += Number(row.payment || 0);
        acc.ppc += Number(row.ppc || 0);
        return acc;
      },
      { accrual: 0, order: 0, payment: 0, ppc: 0 }
    );
  }, [filteredRows]);

  const checkedTotals = useMemo(() => {
    if (!selectedBankIds.size) {
      return { accrual: 0, order: 0, payment: 0, ppc: 0 };
    }
    return filteredRows.reduce(
      (acc, row) => {
        if (row.type !== 'bank' || !row.bankId) return acc;
        if (!selectedBankIds.has(Number(row.bankId))) return acc;
        acc.accrual += Number(row.accrual || 0);
        acc.order += Number(row.order || 0);
        acc.payment += Number(row.payment || 0);
        acc.ppc += Number(row.ppc || 0);
        return acc;
      },
      { accrual: 0, order: 0, payment: 0, ppc: 0 }
    );
  }, [filteredRows, selectedBankIds]);

  const visibleSelectedCount = useMemo(() => {
    if (!selectedBankIds.size || !visibleBankIds.length) return 0;
    return visibleBankIds.filter((id) => selectedBankIds.has(id)).length;
  }, [visibleBankIds, selectedBankIds]);

  const allVisibleSelected = visibleBankIds.length > 0 && visibleSelectedCount === visibleBankIds.length;
  const someVisibleSelected = visibleSelectedCount > 0 && !allVisibleSelected;

  const handleExportXlsx = () => {
    if (!filteredRows.length) return;
    
    const { normalizeToIsoDate } = require('@/lib/date-normalization');
    const toExcelDateSerial = (value: unknown): number | string => {
      if (!value) return '';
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
    
    const visibleColumns = columns.filter((col) => col.visible);
    const rows: any[] = filteredRows.map((row) => {
      const record: Record<string, any> = {};
      visibleColumns.forEach((col) => {
        let value: any = row[col.key];
        if (col.key === 'incomeTax') {
          value = value === null || value === undefined ? '' : value ? 'Yes' : 'No';
        }
        if (col.key === 'confirmed') {
          value = value === null || value === undefined ? '' : value ? 'Yes' : 'No';
        }
        if (col.key === 'accrual' || col.key === 'order' || col.key === 'payment' || col.key === 'ppc') {
          if (value === 0 || value === null || value === undefined) {
            value = '';
          } else {
            value = Number(value).toFixed(2);
          }
        }
        // Convert date fields to serial numbers instead of display strings
        if (col.key === 'date') {
          value = toExcelDateSerial(row.effectiveDateRaw || value);
        }
        (record as any)[col.label] = value ?? '';
      });
      return record as any;
    });

    const worksheet = XLSX.utils.json_to_sheet(rows);
    
    // Apply date formatting to date column (typically column A)
    const dateColIndex = visibleColumns.findIndex(col => col.key === 'date');
    if (dateColIndex >= 0) {
      Object.keys(worksheet).forEach(key => {
        if (key.startsWith('!')) return;
        const cell = worksheet[key];
        if (!cell) return;
        
        const col = XLSX.utils.decode_col(key.match(/[A-Z]+/)?.[0] || 'A');
        if (col === dateColIndex && typeof cell.v === 'number') {
          cell.t = 'n';
          cell.z = 'dd.mm.yyyy';
        }
      });
    }
    
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Counteragent Statement');
    const fileName = `counteragent-statement-${counteragentUuid}-${new Date().toISOString().slice(0, 10)}.xlsx`;
    XLSX.writeFile(workbook, fileName);
  };

  const handleToggleColumn = (key: ColumnKey) => {
    setColumns((prev) =>
      prev.map((col) => (col.key === key ? { ...col, visible: !col.visible } : col))
    );
  };

  const handleFilterChange = (columnKey: ColumnKey, selectedValues: Set<any>) => {
    setFilters((prev) => {
      const updated = new Map(prev);
      if (selectedValues.size === 0) {
        updated.delete(columnKey);
      } else {
        updated.set(columnKey, { mode: 'facet', values: selectedValues });
      }
      return updated;
    });
  };

  const handleAdvancedFilterChange = (columnKey: ColumnKey, filter: ColumnFilter | null) => {
    setFilters((prev) => {
      const updated = new Map(prev);
      if (!filter) {
        updated.delete(columnKey);
      } else {
        updated.set(columnKey, filter);
      }
      return updated;
    });
  };

  const handleResizeStart = (e: React.MouseEvent, columnKey: ColumnKey) => {
    e.preventDefault();
    const element = (e.currentTarget as HTMLElement).parentElement as HTMLElement;
    setIsResizing({
      column: columnKey,
      startX: e.clientX,
      startWidth: element.offsetWidth,
      element,
    });
  };

  const renderFilterValue = (value: any) => {
    if (value === null || value === undefined || value === '-') return '';
    if (typeof value === 'boolean') return value ? 'Yes' : 'No';
    return String(value);
  };

  const handleAddEntry = async () => {
    if (isSubmitting) return;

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

      const created = await response.json();
      const createdEntry = Array.isArray(created) ? created[0] : null;

      if (createdEntry) {
        const info = getPaymentInfo(createdEntry.payment_id || createdEntry.paymentId || selectedPaymentId);
        setStatement((prev: any) => {
          if (!prev) return prev;
          const nextEntries = [
            ...((prev.ledgerEntries as any[]) || []),
            {
              id: Number(createdEntry.id),
              paymentId: createdEntry.payment_id || createdEntry.paymentId || selectedPaymentId,
              effectiveDate: createdEntry.effective_date || createdEntry.effectiveDate || effectiveDate,
              accrual: createdEntry.accrual ? Number(createdEntry.accrual) : accrualValue || 0,
              order: createdEntry.order ? Number(createdEntry.order) : orderValue || 0,
              confirmed: createdEntry.confirmed ?? false,
              comment: createdEntry.comment ?? comment ?? null,
              userEmail: createdEntry.user_email || createdEntry.userEmail || null,
              createdAt: createdEntry.created_at || createdEntry.createdAt || null,
              project: info.project,
              financialCode: info.financialCode,
              job: info.job,
              incomeTax: info.incomeTax,
              currency: info.currency,
            },
          ];
          const nextPaymentIds = prev.paymentIds?.includes(selectedPaymentId)
            ? prev.paymentIds
            : [...(prev.paymentIds || []), selectedPaymentId];
          return {
            ...prev,
            paymentIds: nextPaymentIds,
            ledgerEntries: nextEntries,
          };
        });
      }

      setIsDialogOpen(false);
      resetForm();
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
    setSelectedProjectUuid('');
    setSelectedFinancialCodeUuid('');
    setSelectedJobUuid('');
    setSelectedCurrencyUuid('');
    setSelectedIncomeTax(false);
    setIsCreatingPayment(false);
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
        }),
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

      const counteragent = counteragents.find(
        (ca) => (ca.counteragent_uuid || ca.counteragentUuid) === selectedCounteragentUuid
      );
      const project = projects.find((p) => p.projectUuid === selectedProjectUuid);
      const job = jobs.find((j) => j.jobUuid === selectedJobUuid);
      const financialCode = financialCodes.find((fc) => fc.uuid === selectedFinancialCodeUuid);
      const currency = currencies.find((c) => c.uuid === selectedCurrencyUuid);

      setPreSelectedPaymentId(newPaymentId);
      setSelectedPaymentId(newPaymentId);
      setSelectedPaymentDetails({
        paymentId: newPaymentId,
        counteragent: counteragent?.name || 'N/A',
        project: project?.projectIndex || project?.projectName || 'N/A',
        job: job?.jobDisplay || job?.jobName || 'N/A',
        financialCode: financialCode?.validation || financialCode?.code || 'N/A',
        incomeTax: selectedIncomeTax,
        currency: currency?.code || 'N/A',
      });

      setAddLedgerStep('ledger');
    } catch (error: any) {
      console.error('Error creating payment:', error);
      alert(error.message || lt('Failed to create payment'));
    } finally {
      setIsCreatingPayment(false);
    }
  };

  const handleSkipToLedger = () => {
    setAddLedgerStep('ledger');
  };

  const counteragentPayments = useMemo(() => {
    if (!counteragentUuid) return [];
    return payments.filter((payment) => payment.counteragentUuid === counteragentUuid);
  }, [payments, counteragentUuid]);

  const bulkPaymentOptions = useMemo(() => {
    const noPaymentOption = {
      value: '__none__',
      label: '-- No Payment (Clear) --',
      displayLabel: '-- No Payment (Clear) --',
      keywords: 'no payment clear none'
    };
    // Projected future salary months have no accrual yet, so nothing can be bound to them.
    const bindablePayments = counteragentPayments.filter((p) => !p.isProjection);
    return [noPaymentOption, ...bindablePayments.map((p) => {
      const parts = [p.paymentId];
      if (p.projectName) parts.push(p.projectName);
      if (p.jobName) parts.push(p.jobName);
      if (p.financialCode) parts.push(p.financialCode);
      if (p.currencyCode) parts.push(p.currencyCode);
      const fullLabel = parts.join(' | ');
      const searchKeywords = [
        p.paymentId,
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
    })];
  }, [counteragentPayments]);

  const shiftSelectBank = useShiftSelect<number>();
  const toggleSelectBank = (bankId: number, checked: boolean) => {
    setSelectedBankIds((prev) => {
      const next = new Set(prev);
      if (checked) {
        next.add(bankId);
      } else {
        next.delete(bankId);
      }
      return next;
    });
  };

  const toggleSelectAllVisible = (checked: boolean) => {
    setSelectedBankIds((prev) => {
      const next = new Set(prev);
      visibleBankIds.forEach((id) => {
        if (checked) {
          next.add(id);
        } else {
          next.delete(id);
        }
      });
      return next;
    });
  };

  const handleBulkBind = async () => {
    if (!bulkPaymentId) {
      alert(lt('Please select a payment'));
      return;
    }

    const isClearing = bulkPaymentId === '__none__';
    const effectivePaymentId = isClearing ? '' : bulkPaymentId;

    const targetIds = Array.from(selectedBankIds);
    if (!targetIds.length) return;

    setIsBulkSaving(true);
    const info = isClearing ? null : getPaymentInfo(bulkPaymentId);
    try {
      const response = await fetch('/api/bank-transactions/bulk-bind', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: targetIds, payment_uuid: effectivePaymentId }),
      });

      if (!response.ok) {
        const errBody = await response.json().catch(() => ({}));
        throw new Error(lt(errBody.error || 'Failed to update transactions'));
      }

      const result = await response.json();
      const successIds = targetIds;

      setStatement((prev: any) => {
        if (!prev) return prev;
        const nextBankTransactions = (prev.bankTransactions || []).map((tx: any) => {
          if (!successIds.includes(Number(tx.id))) return tx;
          if (isClearing) {
            return {
              ...tx,
              paymentId: null,
              project: null,
              financialCode: null,
              job: null,
              incomeTax: null,
              currency: null,
            };
          }
          return {
            ...tx,
            paymentId: bulkPaymentId,
            project: info?.project,
            financialCode: info?.financialCode,
            job: info?.job,
            incomeTax: info?.incomeTax,
            currency: info?.currency,
          };
        });
        const nextPaymentIds = prev.paymentIds?.includes(bulkPaymentId)
          ? prev.paymentIds
          : [...(prev.paymentIds || []), bulkPaymentId];
        return {
          ...prev,
          bankTransactions: nextBankTransactions,
          paymentIds: nextPaymentIds,
        };
      });

      if (result.batchSkipped?.length) {
        alert(lt('Updated {v0} transactions. {v1} batch partitions were skipped.', { v0: result.updatedCount, v1: result.batchSkipped.length }));
      }

      setSelectedBankIds(new Set());
      setIsBulkEditOpen(false);
      setBulkPaymentId('');
    } catch (error: any) {
      alert(error.message || lt('Failed to update selected transactions'));
    } finally {
      setIsBulkSaving(false);
    }
  };

  const handleDialogOpenChange = (open: boolean) => {
    setIsDialogOpen(open);
    if (!open) {
      resetForm();
    } else {
      setAddLedgerStep('payment');
      setSelectedCounteragentUuid(counteragentUuid || '');
      // reload payments: one may have been bound to a project or job since the page loaded
      setPaymentsReloadKey((k) => k + 1);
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
      if (statement) {
        setStatement({
          ...statement,
          adjustments: (statement.adjustments || []).filter((a: any) => a.id !== adjustmentId),
        });
      }
    } catch (error: any) {
      console.error('Error deleting adjustment:', error);
      alert(error.message || lt('Failed to delete adjustment'));
    }
  };

  const deleteLedgerEntry = async () => {
    if (!editingLedgerId) return;
    if (!confirm(lt('Delete this ledger entry? This cannot be undone.'))) return;
    setIsLedgerDeleting(true);
    try {
      const response = await fetch(`/api/payments-ledger/${editingLedgerId}`, { method: 'DELETE' });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to delete ledger entry');
      }
      setStatement((prev: any) => {
        if (!prev) return prev;
        return {
          ...prev,
          ledgerEntries: ((prev.ledgerEntries as any[]) || []).filter(
            (entry) => Number(entry.id) !== editingLedgerId
          ),
        };
      });
      setIsLedgerEditOpen(false);
      setEditingLedgerId(null);
    } catch (err: any) {
      alert(err.message || lt('Failed to delete ledger entry'));
    } finally {
      setIsLedgerDeleting(false);
    }
  };

  const openLedgerEditDialog = (row: StatementRow) => {
    if (!row.ledgerId) return;
    setEditingLedgerId(row.ledgerId);
    setEditPaymentId(row.paymentId || '');
    const fallbackDate = row.effectiveDateRaw ?? (row.dateSort ? new Date(row.dateSort) : null);
    const isoDate = toInputDate(fallbackDate);
    setEditEffectiveDate(isoDate ? (() => { const [y,m,d] = isoDate.split('-'); return `${d}.${m}.${y}`; })() : '');
    setEditAccrual(row.accrual ? String(row.accrual) : '');
    setEditOrder(row.order ? String(row.order) : '');
    setEditComment(row.comment || '');
    setIsLedgerEditOpen(true);
  };

  const saveLedgerEdit = async () => {
    if (!editingLedgerId) return;
    setIsLedgerSaving(true);
    try {
      const response = await fetch(`/api/payments-ledger/${editingLedgerId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentId: editPaymentId,
          effectiveDate: (() => {
            if (!editEffectiveDate) return editEffectiveDate;
            const normalized = normalizeToIsoDate(editEffectiveDate);
            return normalized ?? editEffectiveDate;
          })(),
          accrual: editAccrual ? Number(editAccrual) : 0,
        }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to update ledger entry');
      }

      const resolvedPaymentId = editPaymentId || null;
      const info = getPaymentInfo(resolvedPaymentId);
      setStatement((prev: any) => {
        if (!prev) return prev;
        const nextEntries = ((prev.ledgerEntries as any[]) || []).map((entry) => {
          if (Number(entry.id) !== editingLedgerId) return entry;
          return {
            ...entry,
            paymentId: resolvedPaymentId,
            effectiveDate: normalizeToIsoDate(editEffectiveDate) ?? editEffectiveDate,
            accrual: editAccrual ? Number(editAccrual) : 0,
            order: editOrder ? Number(editOrder) : 0,
            comment: editComment || null,
            project: info.project ?? entry.project ?? null,
            financialCode: info.financialCode ?? entry.financialCode ?? null,
            job: info.job ?? entry.job ?? null,
            incomeTax: info.incomeTax ?? entry.incomeTax ?? null,
            currency: info.currency ?? entry.currency ?? null,
          };
        });
        const nextPaymentIds = resolvedPaymentId
          ? prev.paymentIds?.includes(resolvedPaymentId)
            ? prev.paymentIds
            : [...(prev.paymentIds || []), resolvedPaymentId]
          : prev.paymentIds;
        return {
          ...prev,
          paymentIds: nextPaymentIds,
          ledgerEntries: nextEntries,
        };
      });

      setIsLedgerEditOpen(false);
      setEditingLedgerId(null);
    } catch (err: any) {
      alert(err.message || lt('Failed to update ledger entry'));
    } finally {
      setIsLedgerSaving(false);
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
        id: Number(row.id),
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
    } catch (err: any) {
      alert(err.message || lt('Failed to fetch bank transaction'));
      setIsBankEditDialogOpen(false);
    } finally {
      setBankEditLoading(false);
    }
  };

  const viewLedgerRecord = async (ledgerId?: number) => {
    if (!ledgerId) return;
    setLoadingLedgerView(true);
    setLedgerViewRecord(null);
    setIsLedgerViewOpen(true);
    try {
      const response = await fetch(`/api/payments-ledger/${ledgerId}`);
      if (!response.ok) {
        const text = await response.text();
        throw new Error(text || 'Failed to fetch ledger record');
      }
      const result = await response.json();
      setLedgerViewRecord(result);
    } catch (err: any) {
      alert(err.message || lt('Failed to fetch ledger record'));
      setIsLedgerViewOpen(false);
    } finally {
      setLoadingLedgerView(false);
    }
  };

  const viewBankRecord = async (bankUuid?: string) => {
    if (!bankUuid) return;
    setLoadingBankView(true);
    setBankViewRecord(null);
    setIsBankViewOpen(true);
    try {
      const response = await fetch(`/api/bank-transactions/raw-record/${bankUuid}`);
      if (!response.ok) {
        const text = await response.text();
        throw new Error(text || 'Failed to fetch bank record');
      }
      const result = await response.json();
      setBankViewRecord(result);
    } catch (err: any) {
      alert(err.message || lt('Failed to fetch bank record'));
      setIsBankViewOpen(false);
    } finally {
      setLoadingBankView(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-lg">{lt('Loading counteragent statement...')}</div>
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

  if (!statement) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-gray-500">{lt('No data available')}</div>
      </div>
    );
  }

  const counteragentName = statement.counteragent?.counteragent_name || '-';
  const debugCounts = {
    paymentIds: statement.paymentIds?.length ?? 0,
    ledger: statement.ledgerEntries?.length ?? 0,
    bank: statement.bankTransactions?.length ?? 0,
    rows: rows.length,
    filteredRows: filteredRows.length,
  };

  return (
    <div className="min-h-screen bg-white">
      <div className="w-full space-y-6">
        <div className="border-b pb-4 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold">{lt('Counteragent Statement')}</h1>
            <p className="text-gray-600 mt-1">{counteragentName}</p>
            <p className="text-xs text-orange-600 mt-1">
              Debug: uuid={counteragentUuid?.substring(0,8)}… | API: {debugCounts.paymentIds}{' '}{lt('paymentIds,')}{' '}{debugCounts.ledger}{' '}{lt('ledger,')}{' '}{debugCounts.bank}{' '}{lt('bank →')}{' '}{debugCounts.rows}{' '}{lt('rows,')}{' '}{debugCounts.filteredRows}{' '}{lt('filtered')}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <AddProjectDialog
              fixedCounteragentUuid={counteragentUuid}
              fixedCounteragentName={counteragentName}
              onSuccess={fetchStatement}
            />
            {selectedBankIds.size > 0 ? (
              <Dialog open={isBulkEditOpen} onOpenChange={(open) => {
                setIsBulkEditOpen(open);
                if (!open) {
                  setBulkPaymentId('');
                  setIsBulkSaving(false);
                }
              }}>
                <DialogTrigger asChild>
                  <Button variant="default">
                    {lt('Bulk Edit (')}{selectedBankIds.size})
                  </Button>
                </DialogTrigger>
                <DialogContent className="sm:max-w-lg">
                  <DialogHeader>
                    <DialogTitle>{lt('Bulk Bind Bank Transactions')}</DialogTitle>
                    <DialogDescription>
                      {lt('Bind selected bank transactions to a payment ID for this counteragent.')}
                    </DialogDescription>
                  </DialogHeader>
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <Label>{lt('Payment')}</Label>
                      <Combobox
                        value={bulkPaymentId}
                        onValueChange={setBulkPaymentId}
                        options={bulkPaymentOptions}
                        placeholder={lt('Select payment...')}
                        searchPlaceholder={lt('Search by payment ID, project, job...')}
                        filter={(value, search) => {
                          if (!search) return 1;
                          try {
                            const regex = new RegExp(search, 'i');
                            return regex.test(value) ? 1 : 0;
                          } catch {
                            return value.toLowerCase().includes(search.toLowerCase()) ? 1 : 0;
                          }
                        }}
                      />
                    </div>
                  </div>
                  <DialogFooter>
                    <Button
                      onClick={handleBulkBind}
                      disabled={isBulkSaving || !bulkPaymentId}
                    >
                      {isBulkSaving ? lt('Saving...') : bulkPaymentId === '__none__' ? lt('Clear Payment from {v0} Transactions', { v0: selectedBankIds.size }) : lt('Bind {v0} Transactions', { v0: selectedBankIds.size })}
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            ) : null}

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
                        <div className="space-y-2">
                          <Label>{lt('Payment')}</Label>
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
                              if (!search) return 1;
                              try {
                                const regex = new RegExp(search, 'i');
                                return regex.test(value) ? 1 : 0;
                              } catch {
                                return value.toLowerCase().includes(search.toLowerCase()) ? 1 : 0;
                              }
                            }}
                            options={payments.map(p => {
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
                              let value = e.target.value.replace(/[^\d.]/g, '');
                              if (value.length === 2 && !value.includes('.')) {
                                value = value + '.';
                              } else if (value.length === 5 && value.split('.').length === 2) {
                                value = value + '.';
                              }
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
                            value={(() => {
                              if (!effectiveDate) return '';
                              const match = effectiveDate.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
                              return match ? `${match[3]}-${match[2]}-${match[1]}` : '';
                            })()}
                            onChange={(e) => {
                              if (e.target.value) {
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

                      <Button 
                        onClick={handleAddEntry} 
                        className="w-full"
                        disabled={isSubmitting}
                      >
                        {isSubmitting ? lt('Creating...') : lt('Create Entry')}
                      </Button>
                    </>
                  )}
                </div>
              </DialogContent>
            </Dialog>

            <Button variant="outline" size="sm" onClick={handleExportXlsx} disabled={!filteredRows.length}>
              <T k="toolbar.exportXlsx" />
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
                  {columns.map((col) => (
                    <div key={col.key} className="flex items-center space-x-2">
                      <Checkbox
                        id={`column-${col.key}`}
                        checked={col.visible}
                        onCheckedChange={() => handleToggleColumn(col.key)}
                      />
                      <label htmlFor={`column-${col.key}`} className="text-sm cursor-pointer">
                        <ColumnName label={col.label} />
                      </label>
                    </div>
                  ))}
                </div>
              </PopoverContent>
            </Popover>

            <ClearFiltersButton
              activeCount={filters.size}
              onClear={() => setFilters(new Map())}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 rounded-lg border bg-white px-4 py-2 text-sm text-gray-700">
          <span className="font-semibold">{lt('Subtotal (filtered)')}</span>
          <div className="flex items-center gap-2">
            <span className="text-gray-500">{lt('Accrual:')}</span>
            <span className="font-semibold text-gray-900">
              {filteredTotals.accrual.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-gray-500">{lt('Order:')}</span>
            <span className="font-semibold text-gray-900">
              {filteredTotals.order.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-gray-500">{lt('Payment (signed):')}</span>
            <span className="font-semibold text-gray-900">
              {filteredTotals.payment.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-gray-500">{lt('PPC (signed):')}</span>
            <span className="font-semibold text-gray-900">
              {filteredTotals.ppc.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 rounded-lg border bg-white px-4 py-2 text-sm text-gray-700">
          <span className="font-semibold">{lt('Subtotal (checked)')}</span>
          <div className="flex items-center gap-2">
            <span className="text-gray-500">{lt('Accrual:')}</span>
            <span className="font-semibold text-gray-900">
              {checkedTotals.accrual.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-gray-500">{lt('Order:')}</span>
            <span className="font-semibold text-gray-900">
              {checkedTotals.order.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-gray-500">{lt('Payment (signed):')}</span>
            <span className="font-semibold text-gray-900">
              {checkedTotals.payment.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-gray-500">{lt('PPC (signed):')}</span>
            <span className="font-semibold text-gray-900">
              {checkedTotals.ppc.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
        </div>

        <div className="border rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-gray-50 sticky top-0 z-10">
                <tr>
                  <th className="px-2 py-3 font-semibold text-left sticky top-0 z-10 bg-gray-50" style={{ width: 48 }}>
                    <Checkbox
                      checked={allVisibleSelected ? true : someVisibleSelected ? 'indeterminate' : false}
                      onCheckedChange={(checked) => toggleSelectAllVisible(Boolean(checked))}
                      disabled={!visibleBankIds.length}
                    />
                  </th>
                  {columns.filter((col) => col.visible).map((col) => (
                    <th
                      key={col.key}
                      className={`px-4 py-3 font-semibold ${col.align === 'right' ? 'text-right' : 'text-left'} group sticky top-0 z-10 bg-gray-50`}
                      style={{ width: col.width, minWidth: col.width, maxWidth: col.width }}
                    >
                      <div className="flex items-center gap-1">
                        <span><ColumnName label={col.label} /></span>
                        {col.filterable ? (
                          <ColumnFilterPopover
                            columnKey={col.key as string}
                            columnLabel={col.label}
                            values={columnValues.get(col.key as string) || []}
                            activeFilter={filters.get(col.key as string)}
                            onAdvancedFilterChange={(filter) => handleAdvancedFilterChange(col.key, filter)}
                            onFilterChange={(values) => handleFilterChange(col.key, values)}
                            onSort={(direction) => {
                              setSortColumn(col.key);
                              setSortDirection(direction);
                            }}
                            columnFormat={col.format}
                            renderValue={renderFilterValue}
                          />
                        ) : null}
                      </div>
                      <div
                        className="absolute right-0 top-0 h-full w-1 cursor-col-resize opacity-0 group-hover:opacity-100"
                        onMouseDown={(e) => handleResizeStart(e, col.key)}
                      />
                    </th>
                  ))}
                  <th className="px-4 py-3 font-semibold text-left sticky top-0 z-10 bg-gray-50" style={{ width: 70 }}>
                    {lt('View')}
                  </th>
                  <th className="px-4 py-3 font-semibold text-left sticky top-0 z-10 bg-gray-50" style={{ width: 70 }}>
                    {lt('Edit')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={columns.filter((col) => col.visible).length + 3} className="text-center py-6 text-gray-500">
                      {lt('No data found')}
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((row) => (
                    <tr key={row.id} className="border-b">
                      <td className="px-2 py-2 text-sm">
                        {row.type === 'bank' && row.bankId ? (
                          <Checkbox
                            checked={selectedBankIds.has(Number(row.bankId))}
                            {...shiftSelectBank(
                              Number(row.bankId),
                              () => filteredRows.filter((r) => r.type === 'bank' && r.bankId && !r.batchId).map((r) => Number(r.bankId)),
                              selectedBankIds.has(Number(row.bankId)),
                              applyToSet(setSelectedBankIds),
                            )}
                            onCheckedChange={(checked) => toggleSelectBank(Number(row.bankId), Boolean(checked))}
                            disabled={Boolean(row.batchId)}
                          />
                        ) : (
                          <span className="text-gray-300">-</span>
                        )}
                      </td>
                      {columns.filter((col) => col.visible).map((col) => {
                        const value = row[col.key];
                        const displayValue = (() => {
                          if (col.key === 'incomeTax' || col.key === 'confirmed') {
                            return value === null || value === undefined ? '' : value ? 'Yes' : 'No';
                          }
                          if (col.key === 'accrual' || col.key === 'order' || col.key === 'payment' || col.key === 'ppc') {
                            if (value === 0 || value === null || value === undefined) return '';
                            return typeof value === 'number'
                              ? value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                              : '';
                          }
                          return value ?? '';
                        })();

                        return (
                          <td
                            key={col.key}
                            className={`px-4 py-2 text-sm ${col.align === 'right' ? 'text-right' : 'text-left'}`}
                            style={{ width: col.width, minWidth: col.width, maxWidth: col.width }}
                          >
                            {col.key === 'paymentId' && typeof value === 'string' && value.startsWith('WB-') ? (
                              <button
                                type="button"
                                className="text-[#2e7d7d] hover:underline font-medium"
                                title={lt('Open waybill details')}
                                onClick={() => setWaybillDialogRsId(value.replace('WB-', ''))}
                              >
                                {displayValue}
                              </button>
                            ) : (
                              displayValue
                            )}
                          </td>
                        );
                      })}
                      <td className="px-4 py-2 text-sm">
                        {row.type === 'ledger' && row.ledgerId ? (
                          <button
                            onClick={() => viewLedgerRecord(row.ledgerId)}
                            className="p-1 hover:bg-gray-200 rounded"
                            title={lt('View ledger record')}
                          >
                            <Eye className="h-4 w-4 text-gray-700" />
                          </button>
                        ) : null}
                        {row.type === 'bank' && row.bankUuid ? (
                          <button
                            onClick={() => viewBankRecord(row.bankUuid)}
                            className="p-1 hover:bg-gray-200 rounded"
                            title={lt('View bank transaction')}
                          >
                            <Eye className="h-4 w-4 text-gray-700" />
                          </button>
                        ) : null}
                      </td>
                      <td className="px-4 py-2 text-sm">
                        {row.type === 'ledger' && row.ledgerId ? (
                          <button
                            onClick={() => openLedgerEditDialog(row)}
                            className="p-1 hover:bg-gray-200 rounded"
                            title={lt('Edit ledger entry')}
                          >
                            <Edit2 className="h-4 w-4 text-blue-600" />
                          </button>
                        ) : null}
                        {row.type === 'bank' && row.bankUuid ? (
                          <button
                            onClick={() => openBankEditDialog(row.bankUuid, row.batchPartitionId)}
                            className="p-1 hover:bg-gray-200 rounded"
                            title={lt('Edit bank transaction')}
                          >
                            <Edit2 className="h-4 w-4 text-blue-600" />
                          </button>
                        ) : null}
                        {row.type === 'adjustment' && row.adjustmentId ? (
                          <button
                            onClick={() => handleDeleteAdjustment(row.adjustmentId as number)}
                            className="p-1 hover:bg-gray-200 rounded"
                            title={lt('Delete adjustment')}
                          >
                            <X className="h-4 w-4 text-red-600" />
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <Dialog open={isLedgerEditOpen} onOpenChange={setIsLedgerEditOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{lt('Edit Ledger Entry')}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="text-sm font-medium">{lt('Payment ID')}</label>
              <Input
                value={editPaymentId}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEditPaymentId(e.target.value)}
                className="mt-1"
              />
            </div>
            <div>
              <label className="text-sm font-medium">{lt('Effective Date')}</label>
              <div className="flex gap-2 mt-1">
                <Input
                  type="text"
                  value={editEffectiveDate}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                    let v = e.target.value.replace(/[^\d.]/g, '');
                    if (v.length === 2 && !v.includes('.')) v += '.';
                    else if (v.length === 5 && v.split('.').length === 2) v += '.';
                    if (v.length <= 10) setEditEffectiveDate(v);
                  }}
                  placeholder="dd.mm.yyyy"
                  maxLength={10}
                  className="flex-1"
                />
                <input
                  type="date"
                  value={(() => {
                    if (!editEffectiveDate) return '';
                    const match = editEffectiveDate.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
                    return match ? `${match[3]}-${match[2]}-${match[1]}` : '';
                  })()}
                  onChange={(e) => { if (e.target.value) { const [y, m, d] = e.target.value.split('-'); setEditEffectiveDate(`${d}.${m}.${y}`); } }}
                  className="border border-input rounded-md px-2 cursor-pointer w-12 flex-shrink-0"
                  title={lt('Pick date from calendar')}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-sm font-medium">{lt('Accrual')}</label>
                <Input
                  value={editAccrual}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEditAccrual(e.target.value)}
                  className="mt-1"
                />
              </div>
              <div>
                <label className="text-sm font-medium">{lt('Order')}</label>
                <Input
                  value={editOrder}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEditOrder(e.target.value)}
                  className="mt-1"
                />
              </div>
            </div>
            <div>
              <label className="text-sm font-medium">{lt('Comment')}</label>
              <Input
                value={editComment}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEditComment(e.target.value)}
                className="mt-1"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="destructive"
              onClick={deleteLedgerEntry}
              disabled={isLedgerSaving || isLedgerDeleting}
              className="mr-auto"
            >
              {isLedgerDeleting ? lt('Deleting...') : <><Trash2 className="h-4 w-4 mr-1" />{lt('Delete')}</>}
            </Button>
            <Button
              variant="outline"
              onClick={() => setIsLedgerEditOpen(false)}
              disabled={isLedgerSaving || isLedgerDeleting}
            >
              {lt('Cancel')}
            </Button>
            <Button
              onClick={saveLedgerEdit}
              disabled={isLedgerSaving || isLedgerDeleting}
              className="bg-blue-600 hover:bg-blue-700"
            >
              {isLedgerSaving ? lt('Saving...') : lt('Save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isLedgerViewOpen} onOpenChange={setIsLedgerViewOpen}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{lt('Ledger Base Record')}</DialogTitle>
          </DialogHeader>
          {loadingLedgerView ? (
            <div className="py-6 text-center text-gray-600">{lt('Loading...')}</div>
          ) : ledgerViewRecord ? (
            <div className="grid grid-cols-1 gap-2 max-h-[60vh] overflow-y-auto border rounded p-4">
              {Object.entries(ledgerViewRecord).map(([key, value]) => (
                <div key={key} className="grid grid-cols-2 gap-4 py-2 border-b">
                  <div className="font-medium text-sm text-gray-700">{key}</div>
                  <div className="text-sm break-all">
                    {value !== null && value !== undefined ? String(value) : '-'}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-6 text-center text-gray-500">{lt('No data available')}</div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={isBankViewOpen} onOpenChange={setIsBankViewOpen}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{lt('Bank Base Record')}</DialogTitle>
          </DialogHeader>
          {loadingBankView ? (
            <div className="py-6 text-center text-gray-600">{lt('Loading...')}</div>
          ) : bankViewRecord ? (
            <div className="grid grid-cols-1 gap-2 max-h-[60vh] overflow-y-auto border rounded p-4">
              {Object.entries(bankViewRecord).map(([key, value]) => (
                <div key={key} className="grid grid-cols-2 gap-4 py-2 border-b">
                  <div className="font-medium text-sm text-gray-700">{key}</div>
                  <div className="text-sm break-all">
                    {value !== null && value !== undefined ? String(value) : '-'}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-6 text-center text-gray-500">{lt('No data available')}</div>
          )}
        </DialogContent>
      </Dialog>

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
              onDialogClose={handleBankDialogClose}
              onTransactionUpdated={handleBankTransactionUpdated}
            />
          )}
        </div>
      )}
      <WaybillDetailDialog rsId={waybillDialogRsId} onClose={() => setWaybillDialogRsId(null)} />
    </div>
  );
}


