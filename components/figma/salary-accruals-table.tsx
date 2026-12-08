'use client';
/* eslint-disable react-hooks/exhaustive-deps */

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { 
  Plus, 
  Pencil, 
  Trash2, 
  Save, 
  X,
  FileText,
  Search,
  Settings,
  ChevronLeft,
  ChevronRight,
  User,
  Filter,
  ArrowUpRight,
  Copy,
  BarChart3
} from 'lucide-react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from './ui/dialog';
import { Label } from './ui/label';
import { Combobox } from '../ui/combobox';
import { Badge } from './ui/badge';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { Checkbox } from './ui/checkbox';
import * as XLSX from 'xlsx';
import { ColumnFilterPopover } from './shared/column-filter-popover';
import { ClearFiltersButton } from './shared/clear-filters-button';
import { RequiredInsiderBadge } from './shared/required-insider-badge';
import type { ColumnFormat } from './shared/table-filters';
import { useTableFilters } from './shared/use-table-filters';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';
import { ColumnName, T, lt, ltx } from '@/lib/i18n/client';

type SalaryAccrual = {
  id: string;
  uuid: string;
  insider_uuid?: string | null;
  counteragent_uuid: string;
  counteragent_name: string;
  identification_number?: string | null;
  entity_type?: string | null;
  department?: string | null;
  job_title?: string | null;
  sex?: string | null;
  pension_scheme?: boolean | null;
  financial_code_uuid: string;
  financial_code: string;
  nominal_currency_uuid: string;
  currency_code: string;
  counteragent_iban?: string | null;
  payment_id: string;
  salary_month: string;
  net_sum: string;
  surplus_insurance: string | null;
  deducted_insurance: string | null;
  deducted_fitness: string | null;
  deducted_fine: string | null;
  confirmed?: boolean;
  hasUnboundCounteragentTransactions?: boolean;
  projected?: boolean;
  created_at: string;
  updated_at: string;
  paid?: number; // Calculated from bank transactions
  month_balance?: number; // computed month balance
  cumulative_accrual?: number;
  cumulative_payment?: number;
  cumulative_balance?: number;
  insiderName?: string | null;
};

type ColumnKey = keyof SalaryAccrual;

function formatEmployee(
  name: string | null | undefined,
  inn: string | null | undefined,
  entityType: string | null | undefined,
): string {
  if (!name) return '-';
  if (inn && entityType) return `${name} (ს.კ. ${inn}) - ${entityType}`;
  return name;
}

type ColumnConfig = {
  key: ColumnKey;
  label: string;
  visible: boolean;
  sortable: boolean;
  filterable: boolean;
  format?: ColumnFormat;
  width: number;
};

type Employee = {
  value: string;
  label: string;
};

type FinancialCode = {
  value: string;
  label: string;
};

type Currency = {
  value: string;
  label: string;
};

type SelfGeSummary = {
  month: string;
  self_ge_employee_count: number;
  salary_employee_count: number;
  missing_counteragents_count: number;
  not_employee_counteragents_count: number;
  missing_in_salary_count: number;
  missing_in_self_ge_count: number;
  net_differences_count: number;
  total_self_ge_net_sum: number;
  total_salary_net_sum_for_self_ge_ids: number;
  total_net_difference: number;
};

type SelfGeCounteragentRow = {
  personal_id: string;
  employee_name: string;
  counteragent_uuid?: string | null;
  counteragent_name?: string | null;
  self_ge_net_sum: number;
  iban?: string | null;
};

type SelfGeMissingSalaryRow = {
  personal_id: string;
  employee_name: string;
  counteragent_uuid: string | null;
  counteragent_name: string | null;
  self_ge_net_sum: number;
  salary_net_sum: number;
  net_difference: number;
  iban?: string | null;
};

type SelfGeMissingInFileRow = {
  accrual_id: string;
  personal_id: string;
  counteragent_uuid: string;
  counteragent_name: string | null;
  salary_net_sum: number;
};

type SelfGeNetDiffRow = {
  personal_id: string;
  employee_name: string;
  counteragent_uuid: string | null;
  counteragent_name: string | null;
  self_ge_net_sum: number;
  salary_net_sum: number;
  net_difference: number;
};

type SelfGeCompareResult = {
  summary: SelfGeSummary;
  missing_counteragents: SelfGeCounteragentRow[];
  not_employee_counteragents: SelfGeCounteragentRow[];
  missing_in_salary: SelfGeMissingSalaryRow[];
  missing_in_self_ge: SelfGeMissingInFileRow[];
  net_differences: SelfGeNetDiffRow[];
};

const defaultColumns: ColumnConfig[] = [
  { key: 'counteragent_name', label: 'Employee', visible: true, sortable: true, filterable: true, width: 200 },
  { key: 'insiderName', label: 'Insider', visible: true, sortable: false, filterable: true, width: 180 },
  { key: 'department', label: 'Department', visible: true, sortable: true, filterable: true, width: 140 },
  { key: 'job_title', label: 'Job Title', visible: true, sortable: true, filterable: true, width: 160 },
  { key: 'sex', label: 'Sex', visible: true, sortable: true, filterable: true, width: 90 },
  { key: 'pension_scheme', label: 'Pension Scheme', visible: true, sortable: true, filterable: true, width: 140 },
  { key: 'payment_id', label: 'Payment ID', visible: true, sortable: true, filterable: true, width: 200 },
  { key: 'confirmed', label: 'Confirmed', visible: true, sortable: true, filterable: true, format: 'boolean', width: 120 },
  { key: 'financial_code', label: 'Financial Code', visible: true, sortable: true, filterable: true, width: 200 },
  { key: 'salary_month', label: 'Month', visible: true, sortable: true, filterable: true, format: 'date', width: 120 },
  { key: 'net_sum', label: 'Net Sum', visible: true, sortable: true, filterable: true, format: 'currency', width: 130 },
  { key: 'paid', label: 'Paid', visible: true, sortable: true, filterable: true, format: 'currency', width: 130 },
  { key: 'month_balance', label: 'Month Balance', visible: true, sortable: true, filterable: true, format: 'currency', width: 150 },
  { key: 'cumulative_accrual', label: 'Cumulative Accrual', visible: true, sortable: true, filterable: true, format: 'currency', width: 170 },
  { key: 'cumulative_payment', label: 'Cumulative Payment', visible: true, sortable: true, filterable: true, format: 'currency', width: 170 },
  { key: 'cumulative_balance', label: 'Cumulative Balance', visible: true, sortable: true, filterable: true, format: 'currency', width: 170 },
  { key: 'currency_code', label: 'Currency', visible: true, sortable: true, filterable: true, width: 100 },
  { key: 'surplus_insurance', label: 'Surplus Insurance', visible: true, sortable: true, filterable: true, format: 'currency', width: 150 },
  { key: 'deducted_insurance', label: 'Ded. Insurance', visible: true, sortable: true, filterable: true, format: 'currency', width: 150 },
  { key: 'deducted_fitness', label: 'Ded. Fitness', visible: true, sortable: true, filterable: true, format: 'currency', width: 130 },
  { key: 'deducted_fine', label: 'Ded. Fine', visible: true, sortable: true, filterable: true, format: 'currency', width: 130 },
];

export function SalaryAccrualsTable() {
  const [data, setData] = useState<SalaryAccrual[]>([]);
  const [loading, setLoading] = useState(true);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  
  // Table state
  const [columns, setColumns] = useState<ColumnConfig[]>(defaultColumns);
  const [isResizing, setIsResizing] = useState<{ column: ColumnKey; startX: number; startWidth: number; element: HTMLElement } | null>(null);
  const [draggedColumn, setDraggedColumn] = useState<ColumnKey | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<ColumnKey | null>(null);
  const [isInitialized, setIsInitialized] = useState(false);

  const {
    filters, searchTerm, sortColumn, sortDirection, currentPage, pageSize,
    sortedData: hookSortedData,
    getColumnValues: rawGetColumnValues, setSearchTerm, handleSort, setSortColumn, setSortDirection,
    setCurrentPage, setPageSize, handleFilterChange, clearFilters, activeFilterCount,
  } = useTableFilters<SalaryAccrual, ColumnKey>({
    data,
    columns,
    defaultSortColumn: 'salary_month',
    defaultSortDirection: 'desc',
    filtersStorageKey: 'salaryAccrualsFiltersV1',
  });

  // Conditions filter state
  const allConditions = [
    'ALL',
    'Confirmed & Balance>0',
  ] as const;
  const sanitizeConditions = useCallback((values: string[]) => {
    const allowed = values.filter((value) => allConditions.includes(value as (typeof allConditions)[number]));
    if (allowed.length === 0) {
      return new Set(allConditions);
    }
    return new Set(allowed);
  }, [allConditions]);
  const [selectedConditions, setSelectedConditions] = useState<Set<string>>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('salaryAccrualsConditions');
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            return sanitizeConditions(parsed);
          }
          return new Set(allConditions);
        } catch {
          return new Set(allConditions);
        }
      }
    }
    return new Set(allConditions);
  });
  const [projectedMonths, setProjectedMonths] = useState(0);
  const [latestBaseMonthLabel, setLatestBaseMonthLabel] = useState<string | null>(null);
  const [latestBaseMonthDate, setLatestBaseMonthDate] = useState<Date | null>(null);
  const [latestBaseRecords, setLatestBaseRecords] = useState<SalaryAccrual[]>([]);
  const [isCopyingLatest, setIsCopyingLatest] = useState(false);
  const [isUploadDialogOpen, setIsUploadDialogOpen] = useState(false);
  const [uploadMonth, setUploadMonth] = useState('');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadInsiderUuid, setUploadInsiderUuid] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [isSalaryUploadDialogOpen, setIsSalaryUploadDialogOpen] = useState(false);
  const [salaryUploadMonth, setSalaryUploadMonth] = useState('');
  const [salaryUploadFile, setSalaryUploadFile] = useState<File | null>(null);
  const [isSalaryUploading, setIsSalaryUploading] = useState(false);
  const [isSelfGeDialogOpen, setIsSelfGeDialogOpen] = useState(false);
  const [selfGeMonth, setSelfGeMonth] = useState('');
  const [selfGeFile, setSelfGeFile] = useState<File | null>(null);
  const [isSelfGeUploading, setIsSelfGeUploading] = useState(false);
  const [isSelfGeSummaryOpen, setIsSelfGeSummaryOpen] = useState(false);
  const [selfGeSummary, setSelfGeSummary] = useState<SelfGeCompareResult | null>(null);
  const [isSelfGeApplying, setIsSelfGeApplying] = useState(false);
  const [selfGePendingIban, setSelfGePendingIban] = useState<{ counteragent_uuid: string; iban: string; personal_id: string } | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [isDeconfirmOpen, setIsDeconfirmOpen] = useState(false);
  const [isDeconfirming, setIsDeconfirming] = useState(false);
  const [deconfirmError, setDeconfirmError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [uploadSummary, setUploadSummary] = useState<any | null>(null);
  const [isSummaryOpen, setIsSummaryOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isAssignInsiderOpen, setIsAssignInsiderOpen] = useState(false);
  const [isAssigningInsider, setIsAssigningInsider] = useState(false);
  const [assignInsiderError, setAssignInsiderError] = useState<string | null>(null);
  const [bulkInsiderUuid, setBulkInsiderUuid] = useState('');
  const [isCopyDialogOpen, setIsCopyDialogOpen] = useState(false);
  const [copySourceAccrual, setCopySourceAccrual] = useState<SalaryAccrual | null>(null);
  const [copySelectedMonths, setCopySelectedMonths] = useState<Set<string>>(new Set());
  const [isCopying, setIsCopying] = useState(false);

  // Form states
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [financialCodes, setFinancialCodes] = useState<FinancialCode[]>([]);
  const [currencies, setCurrencies] = useState<Currency[]>([]);
  
  const [selectedEmployee, setSelectedEmployee] = useState('');
  const [selectedFinancialCode, setSelectedFinancialCode] = useState('');
  const [selectedCurrency, setSelectedCurrency] = useState('');
  const [selectedInsiderUuid, setSelectedInsiderUuid] = useState('');
  const [salaryMonth, setSalaryMonth] = useState('');
  const [netSum, setNetSum] = useState('');
  const [surplusInsurance, setSurplusInsurance] = useState('');
  const [deductedInsurance, setDeductedInsurance] = useState('');
  const [deductedFitness, setDeductedFitness] = useState('');
  const [deductedFine, setDeductedFine] = useState('');
  const [insidersList, setInsidersList] = useState<Array<{ value: string; label: string }>>([]);
  const [selectedInsiderUuids, setSelectedInsiderUuids] = useState<string[]>([]);

  const isInsiderFixed = insidersList.length === 1;
  const fixedInsider = useMemo(() => {
    if (!isInsiderFixed) return null;
    return insidersList[0] ?? null;
  }, [isInsiderFixed, insidersList]);
  const insiderNameByUuid = useMemo(() => {
    const map = new Map<string, string>();
    insidersList.forEach((insider) => {
      if (!insider.value) return;
      map.set(insider.value, insider.label);
    });
    return map;
  }, [insidersList]);



  // Load saved column configuration after hydration
  useEffect(() => {
    const saved = localStorage.getItem('salaryAccrualsColumns');
    const savedProjectedMonths = localStorage.getItem('salaryAccrualsProjectedMonths');
    if (saved) {
      try {
        const savedColumns = JSON.parse(saved) as ColumnConfig[];
        const defaultColumnsMap = new Map(defaultColumns.map(col => [col.key, col]));
        const validSavedColumns = savedColumns.filter(savedCol => defaultColumnsMap.has(savedCol.key));
        
        const updatedSavedColumns = validSavedColumns.map(savedCol => {
          const defaultCol = defaultColumnsMap.get(savedCol.key);
          if (defaultCol) {
            const isInsiderColumn = savedCol.key === 'insiderName';
            return {
              ...defaultCol,
              visible: isInsiderColumn ? true : savedCol.visible,
              width: savedCol.width
            };
          }
          return savedCol;
        });
        
        const savedKeys = new Set(validSavedColumns.map(col => col.key));
        const newColumns = defaultColumns.filter(col => !savedKeys.has(col.key));
        
        setColumns([...updatedSavedColumns, ...newColumns]);
      } catch (e) {
        console.error('Failed to parse saved columns:', e);
        setColumns(defaultColumns);
      }
    }

    if (savedProjectedMonths) {
      const parsed = parseInt(savedProjectedMonths, 10);
      if (!Number.isNaN(parsed) && parsed >= 0) {
        setProjectedMonths(parsed);
      }
    }

    // Override filters from URL query parameters (e.g. ?counteragentUuid=UUID)
    const urlParams = new URLSearchParams(window.location.search);
    const counteragentUuidParam = urlParams.get('counteragentUuid');
    if (counteragentUuidParam) {
      handleFilterChange('counteragent_uuid' as ColumnKey, { mode: 'facet', values: new Set([counteragentUuidParam]) });
    }

    setIsInitialized(true);
  }, []);

  // Fetch data after initialization
  useEffect(() => {
    if (isInitialized) {
      fetchEmployees();
      fetchFinancialCodes();
      fetchCurrencies();
      fetchInsiderSelection();
    }
  }, [isInitialized]);

  useEffect(() => {
    if (!isInsiderFixed || !fixedInsider?.value) return;
    setSelectedInsiderUuid(fixedInsider.value);
    setBulkInsiderUuid(fixedInsider.value);
    setUploadInsiderUuid(fixedInsider.value);
  }, [isInsiderFixed, fixedInsider?.value]);

  useEffect(() => {
    if (isInitialized) {
      fetchData();
    }
  }, [isInitialized, projectedMonths]);

  // Save column configuration to localStorage
  useEffect(() => {
    if (isInitialized && typeof window !== 'undefined') {
      localStorage.setItem('salaryAccrualsColumns', JSON.stringify(columns));
    }
  }, [columns, isInitialized]);

  useEffect(() => {
    if (isInitialized && typeof window !== 'undefined') {
      localStorage.setItem('salaryAccrualsProjectedMonths', String(projectedMonths));
    }
  }, [projectedMonths, isInitialized]);

  // Save conditions filter to localStorage
  useEffect(() => {
    if (isInitialized && typeof window !== 'undefined') {
      localStorage.setItem('salaryAccrualsConditions', JSON.stringify(Array.from(selectedConditions)));
    }
  }, [selectedConditions, isInitialized]);

  const parseSalaryMonth = (value: string): Date | null => {
    if (!value) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return new Date(`${value}T00:00:00`);
    }
    if (/^\d{4}-\d{2}$/.test(value)) {
      return new Date(`${value}-01T00:00:00`);
    }
    if (/^\d{2}\/\d{4}$/.test(value)) {
      const [mm, yyyy] = value.split('/');
      return new Date(`${yyyy}-${mm}-01T00:00:00`);
    }
    if (/^\d{2}\.\d{4}$/.test(value)) {
      const [mm, yyyy] = value.split('.');
      return new Date(`${yyyy}-${mm}-01T00:00:00`);
    }
    const dotMatch = value.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
    if (dotMatch) {
      const [_, dd, mm, yyyy] = dotMatch;
      return new Date(`${yyyy}-${mm}-${dd}T00:00:00`);
    }
    const monthNameMatch = value.match(/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{4})$/i);
    if (monthNameMatch) {
      const monthMap = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 } as const;
      const mm = monthMap[monthNameMatch[1].toLowerCase() as keyof typeof monthMap];
      const yyyy = monthNameMatch[2];
      return new Date(`${yyyy}-${String(mm).padStart(2, '0')}-01T00:00:00`);
    }
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
    return null;
  };

  const formatSalaryMonth = (date: Date) => {
    const yyyy = date.getFullYear();
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    return `${yyyy}-${mm}-01`;
  };

  const updatePaymentIdForMonth = (paymentId: string, date: Date) => {
    const yyyy = date.getFullYear();
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    if (/_PRL\d{2}\d{4}$/i.test(paymentId)) {
      return paymentId.replace(/_PRL\d{2}\d{4}$/i, `_PRL${mm}${yyyy}`);
    }
    if (paymentId.length >= 20) {
      return `${paymentId}_PRL${mm}${yyyy}`;
    }
    return paymentId;
  };

  const handleCopyLatestMonth = async () => {
    console.log('[CopyLatest] latestBaseMonthDate:', latestBaseMonthDate, 'latestBaseRecords.length:', latestBaseRecords.length);
    if (!latestBaseMonthDate || latestBaseRecords.length === 0) {
      console.warn('[CopyLatest] Aborted: latestBaseMonthDate or latestBaseRecords empty');
      return;
    }

    const nextDate = new Date(latestBaseMonthDate.getFullYear(), latestBaseMonthDate.getMonth() + 1, 1);
    const baseMonth = formatSalaryMonth(latestBaseMonthDate);
    const targetMonth = formatSalaryMonth(nextDate);
    const nextLabel = nextDate.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
    const currentLabel = latestBaseMonthDate.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
    console.log('[CopyLatest] base_month:', baseMonth, 'target_month:', targetMonth);

    const confirmed = window.confirm(lt('Do you want to copy {v0} to {v1}?', { v0: currentLabel, v1: nextLabel }));
    if (!confirmed) return;

    setIsCopyingLatest(true);
    try {
      const payload = {
        action: 'copy-latest',
        base_month: baseMonth,
        target_month: targetMonth,
        created_by: 'user',
      };
      console.log('[CopyLatest] POST payload:', payload);
      const response = await fetch('/api/salary-accruals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const result = await response.json();
      console.log('[CopyLatest] Response status:', response.status, 'result:', result);
      if (!response.ok) {
        throw new Error(result.error || 'Failed to copy salary accruals');
      }
      // Refetch all data so new records get full computed columns (paid, balance, etc.)
      await fetchData({ showLoading: false });
    } catch (error: any) {
      console.error('[CopyLatest] Error:', error);
      alert(error.message || lt('Failed to copy salary accruals'));
    } finally {
      setIsCopyingLatest(false);
    }
  };

  const handleUploadTbcInsurance = async (action: 'preview' | 'apply') => {
    if (!uploadMonth || !uploadFile || !uploadInsiderUuid) {
      alert(lt('Please select insider, month, and choose an XLSX file.'));
      return;
    }

    setIsUploading(true);
    try {
      const formData = new FormData();
      formData.append('month', uploadMonth);
      formData.append('action', action);
      formData.append('file', uploadFile);
      formData.append('insider_uuid', uploadInsiderUuid);

      const response = await fetch('/api/salary-accruals/upload-tbc-insurance', {
        method: 'POST',
        body: formData,
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'Failed to upload insurance data');
      }

      setUploadSummary(normalizeUploadSummaryInsurance(result));
      setIsSummaryOpen(true);
      if (action === 'apply') {
        const updates = Array.isArray(result.updated_details) ? result.updated_details : [];
        if (updates.length > 0) {
          const updateMap = new Map<string, any>(
            updates.map((item: any) => [item.counteragent_uuid, item])
          );
          const targetMonth = uploadMonth;
          setData((prev) =>
            applyComputedColumns(prev.map((row) => {
              const rowDate = parseSalaryMonth(row.salary_month);
              const matchesMonth =
                rowDate &&
                rowDate.getFullYear() === Number(targetMonth.split('-')[0]) &&
                rowDate.getMonth() + 1 === Number(targetMonth.split('-')[1]);
              if (!matchesMonth) return row;
              const update = updateMap.get(row.counteragent_uuid) as any;
              if (!update) return row;
              const normalizedInsurance = normalizeInsurancePair(
                String(update.surplus_insurance ?? row.surplus_insurance ?? '0'),
                String(update.deducted_insurance ?? row.deducted_insurance ?? '0'),
              );
              const updatedRow = {
                ...row,
                surplus_insurance: normalizedInsurance.surplus_insurance,
                deducted_insurance: normalizedInsurance.deducted_insurance,
              } as SalaryAccrual;
              return updatedRow;
            }))
          );
        }
        setIsUploadDialogOpen(false);
        setUploadFile(null);
      }
    } catch (error: any) {
      alert(error.message || lt('Failed to upload insurance data'));
    } finally {
      setIsUploading(false);
    }
  };

  const handleApplyTbcInsurance = async () => {
    await handleUploadTbcInsurance('apply');
  };

  const handleSalaryPeriodUpload = async () => {
    if (!salaryUploadMonth || !salaryUploadFile || !uploadInsiderUuid) {
      alert(lt('Please select insider, period, and choose an XLSX file.'));
      return;
    }

    setIsSalaryUploading(true);
    try {
      const formData = new FormData();
      formData.append('month', salaryUploadMonth);
      formData.append('file', salaryUploadFile);
      formData.append('insider_uuid', uploadInsiderUuid);
      formData.append('updated_by', 'user');

      const response = await fetch('/api/salary-accruals/upload-period', {
        method: 'POST',
        body: formData,
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'Failed to upload salary accrual XLSX');
      }

      const errorCount = Array.isArray(result.errors) ? result.errors.length : 0;
      alert(
        lt('Upload completed for {v0}. Inserted: {v1}, Updated: {v2}, Errors: {v3}', { v0: result.month, v1: result.inserted, v2: result.updated, v3: errorCount })
      );

      setIsSalaryUploadDialogOpen(false);
      setSalaryUploadFile(null);
      await fetchData({ showLoading: false });
    } catch (error: any) {
      alert(error.message || lt('Failed to upload salary accrual XLSX'));
    } finally {
      setIsSalaryUploading(false);
    }
  };

  const handleSelfGePreview = async () => {
    if (!selfGeMonth || !selfGeFile || !uploadInsiderUuid) {
      alert(lt('Please select insider, period, and choose a Self.ge XLS/XLSX file.'));
      return;
    }

    setIsSelfGeUploading(true);
    try {
      const formData = new FormData();
      formData.append('month', selfGeMonth);
      formData.append('action', 'preview');
      formData.append('file', selfGeFile);
      formData.append('insider_uuid', uploadInsiderUuid);

      const response = await fetch('/api/salary-accruals/upload-self-ge', {
        method: 'POST',
        body: formData,
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'Failed to compare Self.ge data');
      }

      setSelfGeSummary(result as SelfGeCompareResult);
      setIsSelfGeSummaryOpen(true);
    } catch (error: any) {
      alert(error.message || lt('Failed to compare Self.ge data'));
    } finally {
      setIsSelfGeUploading(false);
    }
  };

  const handleCreateMissingCounteragents = async () => {
    if (!selfGeSummary || !Array.isArray(selfGeSummary.missing_counteragents) || selfGeSummary.missing_counteragents.length === 0) {
      return;
    }

    setIsSelfGeApplying(true);
    try {
      const response = await fetch('/api/salary-accruals/upload-self-ge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create-counteragents',
          rows: selfGeSummary.missing_counteragents,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'Failed to create missing counteragents');
      }

      alert(lt('Created: {v0}, Skipped: {v1}', { v0: result.created || 0, v1: result.skipped || 0 }));
      // Move all missing counteragents → missing_in_salary locally
      setSelfGeSummary((prev) => {
        if (!prev) return prev;
        const movedRows: SelfGeMissingSalaryRow[] = prev.missing_counteragents.map((item) => ({
          personal_id: item.personal_id,
          employee_name: item.employee_name,
          counteragent_uuid: null,
          counteragent_name: item.employee_name || null,
          self_ge_net_sum: item.self_ge_net_sum,
          salary_net_sum: 0,
          net_difference: item.self_ge_net_sum,
          iban: item.iban || null,
        }));
        return {
          ...prev,
          missing_counteragents: [],
          missing_in_salary: [...prev.missing_in_salary, ...movedRows],
          summary: {
            ...prev.summary,
            missing_counteragents_count: 0,
            missing_in_salary_count: prev.summary.missing_in_salary_count + movedRows.length,
          },
        };
      });
      await fetchEmployees();
    } catch (error: any) {
      alert(error.message || lt('Failed to create missing counteragents'));
    } finally {
      setIsSelfGeApplying(false);
    }
  };

  const handleMarkSelfGeAsEmployees = async () => {
    if (!selfGeSummary || !Array.isArray(selfGeSummary.not_employee_counteragents) || selfGeSummary.not_employee_counteragents.length === 0) {
      return;
    }

    const personalIds = selfGeSummary.not_employee_counteragents.map((item) => item.personal_id).filter(Boolean);
    if (personalIds.length === 0) return;

    setIsSelfGeApplying(true);
    try {
      const response = await fetch('/api/salary-accruals/upload-self-ge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'mark-employees', personal_ids: personalIds }),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'Failed to mark counteragents as employees');
      }

      alert(lt('Updated employee flags: {v0}', { v0: result.updated || 0 }));
      await fetchEmployees();
      await handleSelfGePreview();
    } catch (error: any) {
      alert(error.message || lt('Failed to mark counteragents as employees'));
    } finally {
      setIsSelfGeApplying(false);
    }
  };

  const handleRemoveMissingInSelfGeAccrual = async (accrualId: string) => {
    if (!accrualId) return;
    if (!confirm(lt('Remove this salary accrual row?'))) return;

    setIsSelfGeApplying(true);
    try {
      const response = await fetch(`/api/salary-accruals?id=${accrualId}`, {
        method: 'DELETE',
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to remove salary accrual row');
      }

      setData((prev) => applyComputedColumns(prev.filter((row) => row.id !== accrualId)));
      setSelfGeSummary((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          missing_in_self_ge: prev.missing_in_self_ge.filter((row) => row.accrual_id !== accrualId),
          summary: {
            ...prev.summary,
            missing_in_self_ge_count: Math.max(0, prev.summary.missing_in_self_ge_count - 1),
          },
        };
      });
    } catch (error: any) {
      alert(error.message || lt('Failed to remove salary accrual row'));
    } finally {
      setIsSelfGeApplying(false);
    }
  };

  const handleDownloadSalaryTemplate = () => {
    window.open('/api/salary-accruals/upload-period', '_blank', 'noopener,noreferrer');
  };

  const handleCreateSingleCounteragent = async (item: SelfGeCounteragentRow) => {
    setIsSelfGeApplying(true);
    try {
      const response = await fetch('/api/salary-accruals/upload-self-ge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create-single-counteragent',
          personal_id: item.personal_id,
          employee_name: item.employee_name,
          iban: item.iban || null,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 409) {
          alert(lt('Counteragent already exists'));
        } else {
          throw new Error(result.error || 'Failed to create counteragent');
        }
      }

      // Move row from missing_counteragents → missing_in_salary locally
      const newCounteragentUuid = result.counteragent_uuid || null;
      setSelfGeSummary((prev) => {
        if (!prev) return prev;
        const remaining = prev.missing_counteragents.filter(
          (r) => r.personal_id !== item.personal_id,
        );
        const newMissingSalaryRow: SelfGeMissingSalaryRow = {
          personal_id: item.personal_id,
          employee_name: item.employee_name,
          counteragent_uuid: newCounteragentUuid,
          counteragent_name: item.employee_name || null,
          self_ge_net_sum: item.self_ge_net_sum,
          salary_net_sum: 0,
          net_difference: item.self_ge_net_sum,
          iban: item.iban || null,
        };
        return {
          ...prev,
          missing_counteragents: remaining,
          missing_in_salary: [...prev.missing_in_salary, newMissingSalaryRow],
          summary: {
            ...prev.summary,
            missing_counteragents_count: remaining.length,
            missing_in_salary_count: prev.summary.missing_in_salary_count + 1,
          },
        };
      });
      await fetchEmployees();
    } catch (error: any) {
      alert(error.message || lt('Failed to create counteragent'));
    } finally {
      setIsSelfGeApplying(false);
    }
  };

  const handleAddToSalary = (item: SelfGeMissingSalaryRow) => {
    if (!item.counteragent_uuid) {
      alert(lt('Counteragent not found. Please add the counteragent first.'));
      return;
    }
    if (!selfGeSummary) return;

    // Compute last day of the self.ge month (month is YYYY-MM format)
    const [year, month] = selfGeSummary.summary.month.split('-').map(Number);
    const salaryMonthStr = `${year}-${String(month).padStart(2, '0')}-01`;

    // Determine currency from counteragent's existing salary accruals, fallback to GEL
    const existingAccrual = data.find((a) => a.counteragent_uuid === item.counteragent_uuid);
    const currencyUuid = existingAccrual?.nominal_currency_uuid
      || currencies.find((c) => c.label === 'GEL')?.value;

    // Store IBAN and personal_id for post-save update
    if (item.counteragent_uuid) {
      setSelfGePendingIban({
        counteragent_uuid: item.counteragent_uuid,
        iban: item.iban || '',
        personal_id: item.personal_id,
      });
    } else {
      setSelfGePendingIban(null);
    }

    // Open the Add Accrual dialog pre-filled
    resetForm();
    setSelectedEmployee(item.counteragent_uuid);
    setSalaryMonth(salaryMonthStr);
    setNetSum(String(item.self_ge_net_sum));
    if (currencyUuid) setSelectedCurrency(currencyUuid);
    setIsDialogOpen(true);
  };

  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleToggleSelectAll = (ids: string[]) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const allSelected = ids.length > 0 && ids.every((id) => next.has(id));
      if (allSelected) {
        ids.forEach((id) => next.delete(id));
      } else {
        ids.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const sanitizeRecipientName = (name: string) => {
    return name
      .replace(/\s*\(\s*ს\.კ\.[^)]*\)\s*/g, ' ')
      .replace(/\s*-\s*ფიზ\.\s*პირი\s*/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
  };

  const handleDownloadBankXlsx = async () => {
    const selectedRecords = data.filter((row) => selectedIds.has(row.id));
    if (selectedRecords.length === 0) {
      alert(lt('No records selected'));
      return;
    }

    const hasUnconfirmed = selectedRecords.some((row) => !Boolean(row.confirmed));
    if (hasUnconfirmed) {
      alert(lt('Bank XLSX export is allowed only for confirmed payments. Please confirm all selected records first.'));
      return;
    }

    try {
      const headers = [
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

      const parseSalaryMonthDate = (salaryMonth: string): string => {
        // salary_month is in format "YYYY-MM-DD" or similar
        // Extract just the date part and use it
        const date = new Date(salaryMonth);
        if (isNaN(date.getTime())) {
          // Fallback to today if invalid
          const formatter = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Tbilisi',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
          });
          return formatter.format(new Date());
        }
        return date.toISOString().split('T')[0];
      };

      const fetchExchangeRate = async (currency: string, date: string) => {
        const response = await fetch(`/api/exchange-rates?date=${date}`);
        if (!response.ok) {
          throw new Error('Failed to fetch exchange rates');
        }
        const data = await response.json();
        const rateRow = Array.isArray(data) ? data[0] : null;
        // API returns lowercase field names (usd, eur, etc.)
        const currencyLower = currency.toLowerCase();
        const rate = rateRow?.rates?.[currencyLower] || rateRow?.[currencyLower];
        if (!rate) {
          throw new Error(`Exchange rate not available for ${currency} on ${date}`);
        }
        return Number(rate);
      };

      const calculateExportAmount = async (record: SalaryAccrual) => {
        const amount = Number(computeBalance(record) || 0);
        const currency = (record.currency_code || 'GEL').toUpperCase();
        if (currency === 'GEL') return Math.round(amount * 100) / 100;

        // Use salary month date for exchange rate, not today's date
        const rateDate = parseSalaryMonthDate(record.salary_month);
        const rate = await fetchExchangeRate(currency, rateDate);
        const converted = amount / (1 / rate);
        return Math.round(converted * 100) / 100;
      };

      const rows = await Promise.all(selectedRecords.map(async (record) => [
        'GE78BG0000000893486000',
        '',
        '',
        record.counteragent_iban || '',
        sanitizeRecipientName(record.counteragent_name || ''),
        record.identification_number || '',
        'ხელფასი',
        await calculateExportAmount(record),
        '',
        '',
        record.payment_id || '',
      ]));

      const worksheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'Sheet1');
      XLSX.writeFile(workbook, 'Bank XLSX.xlsx');
    } catch (error: any) {
      console.error('Failed to generate Bank XLSX:', error);
      alert(error.message || lt('Failed to generate Bank XLSX'));
    }
  };

  const handleExportXlsx = () => {
    try {
      setIsExporting(true);

      const exportColumns = columns.filter((col) => col.visible);
      const headers = exportColumns.map((col) => col.label);

      const toExportValue = (row: SalaryAccrual, column: ColumnConfig) => {
        const rawValue = getRowValue(row, column.key);

        if (rawValue === null || rawValue === undefined) return '';

        if (column.key === 'pension_scheme') {
          return rawValue ? 'Yes' : 'No';
        }

        if (column.format === 'date') {
          const parsedDate = parseSalaryMonth(String(rawValue));
          if (!parsedDate) return String(rawValue);
          const year = parsedDate.getFullYear();
          const month = String(parsedDate.getMonth() + 1).padStart(2, '0');
          return `${year}-${month}`;
        }

        if (column.format === 'currency') {
          const numValue = typeof rawValue === 'number' ? rawValue : parseFloat(String(rawValue));
          if (Number.isNaN(numValue)) return '';
          return Math.round(numValue * 100) / 100;
        }

        return String(rawValue);
      };

      const rows = sortedAccruals.map((row) =>
        exportColumns.map((column) => toExportValue(row, column))
      );

      const worksheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'Salary Accruals');

      const dateStamp = new Date().toISOString().slice(0, 10);
      XLSX.writeFile(workbook, `salary-accruals-${dateStamp}.xlsx`, { bookType: 'xlsx' });
    } catch (error) {
      console.error('Failed to export salary accruals XLSX:', error);
      alert(lt('Failed to export XLSX'));
    } finally {
      setIsExporting(false);
    }
  };

  // Column resize handlers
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

  const normalizeInsurancePair = (
    surplusInsurance: string | null | undefined,
    deductedInsurance: string | null | undefined,
  ) => {
    return {
      surplus_insurance: surplusInsurance ?? null,
      deducted_insurance: deductedInsurance ?? null,
    };
  };

  const getNormalizedInsuranceAmounts = (row: Pick<SalaryAccrual, 'surplus_insurance' | 'deducted_insurance'>) => {
    const surplusNumeric = parseFloat(row.surplus_insurance || '0') || 0;
    const deductedNumeric = parseFloat(row.deducted_insurance || '0') || 0;
    return { surplus: surplusNumeric, deducted: deductedNumeric };
  };

  const normalizeAccrualInsurance = (accrual: SalaryAccrual): SalaryAccrual => {
    const normalized = normalizeInsurancePair(accrual.surplus_insurance, accrual.deducted_insurance);
    const salaryMonth = parseSalaryMonth(accrual.salary_month);
    return {
      ...accrual,
      salary_month: salaryMonth ? formatSalaryMonth(salaryMonth) : accrual.salary_month,
      surplus_insurance: normalized.surplus_insurance,
      deducted_insurance: normalized.deducted_insurance,
    };
  };

  const normalizeUploadSummaryInsurance = (summary: any) => {
    if (!summary || typeof summary !== 'object') return summary;
    const normalizeItem = (item: any) => {
      if (!item || typeof item !== 'object') return item;
      const normalized = normalizeInsurancePair(
        item.surplus_insurance != null ? String(item.surplus_insurance) : null,
        item.deducted_insurance != null ? String(item.deducted_insurance) : null,
      );
      return {
        ...item,
        surplus_insurance:
          normalized.surplus_insurance === null ? item.surplus_insurance : Number(normalized.surplus_insurance),
        deducted_insurance:
          normalized.deducted_insurance === null ? item.deducted_insurance : Number(normalized.deducted_insurance),
      };
    };

    return {
      ...summary,
      updated_details: Array.isArray(summary.updated_details)
        ? summary.updated_details.map(normalizeItem)
        : summary.updated_details,
      negative_results: Array.isArray(summary.negative_results)
        ? summary.negative_results.map(normalizeItem)
        : summary.negative_results,
    };
  };

  const computeAccrualValue = (row: SalaryAccrual) => {
    const netSum = parseFloat(row.net_sum || '0');
    const { deducted: deductedInsurance } = getNormalizedInsuranceAmounts(row);
    const deductedFitness = parseFloat(row.deducted_fitness || '0') || 0;
    const deductedFine = parseFloat(row.deducted_fine || '0') || 0;
    const pensionMultiplier = row.pension_scheme ? 0.98 : 1;
    return netSum * pensionMultiplier - deductedInsurance - deductedFitness - deductedFine;
  };

  const getPaidValue = (row: SalaryAccrual) => {
    return typeof row.paid === 'number' ? row.paid : parseFloat((row.paid as any) || '0') || 0;
  };

  const computeBalance = (row: SalaryAccrual) => {
    return computeAccrualValue(row) - getPaidValue(row);
  };

  const applyComputedColumns = (rows: SalaryAccrual[]) => {
    const normalizedRows = rows.map((row) => normalizeAccrualInsurance(row));
    const sortedForCumulative = [...normalizedRows].sort((a, b) => {
      const aDate = parseSalaryMonth(a.salary_month)?.getTime() || 0;
      const bDate = parseSalaryMonth(b.salary_month)?.getTime() || 0;
      if (aDate !== bDate) return aDate - bDate;
      const aCreated = new Date(a.created_at || 0).getTime();
      const bCreated = new Date(b.created_at || 0).getTime();
      if (aCreated !== bCreated) return aCreated - bCreated;
      return String(a.id).localeCompare(String(b.id));
    });

    const cumulativeByRowId = new Map<string, { cumulativeAccrual: number; cumulativePayment: number; cumulativeBalance: number; monthBalance: number }>();
    const runningTotals = new Map<string, { accrual: number; payment: number }>();

    sortedForCumulative.forEach((row) => {
      // Scope cumulative running totals per insider so the same counteragent
      // under different insiders is tracked separately.
      const groupKey = `${row.insider_uuid || ''}|${row.counteragent_uuid || ''}|${row.nominal_currency_uuid || ''}`;
      const accrualValue = computeAccrualValue(row);
      const paidValue = getPaidValue(row);
      const previous = runningTotals.get(groupKey) || { accrual: 0, payment: 0 };
      const cumulativeAccrual = previous.accrual + accrualValue;
      const cumulativePayment = previous.payment + paidValue;
      const cumulativeBalance = cumulativeAccrual - cumulativePayment;
      const monthBalance = accrualValue - paidValue;

      runningTotals.set(groupKey, { accrual: cumulativeAccrual, payment: cumulativePayment });
      cumulativeByRowId.set(String(row.id), {
        cumulativeAccrual,
        cumulativePayment,
        cumulativeBalance,
        monthBalance,
      });
    });

    return normalizedRows.map((row) => {
      const computed = cumulativeByRowId.get(String(row.id));
      if (!computed) return row;
      return {
        ...row,
        month_balance: computed.monthBalance,
        cumulative_accrual: computed.cumulativeAccrual,
        cumulative_payment: computed.cumulativePayment,
        cumulative_balance: computed.cumulativeBalance,
      };
    });
  };

  const getRowValue = (row: SalaryAccrual, columnKey: ColumnKey) => {
    if (columnKey === 'month_balance') return row.month_balance ?? computeBalance(row);
    if (columnKey === 'cumulative_accrual') return row.cumulative_accrual ?? 0;
    if (columnKey === 'cumulative_payment') return row.cumulative_payment ?? 0;
    if (columnKey === 'cumulative_balance') return row.cumulative_balance ?? 0;
    if (columnKey === 'insiderName') {
      const insiderUuid = String(row.insider_uuid || '').trim();
      return insiderNameByUuid.get(insiderUuid) || row.insiderName || insiderUuid || '-';
    }
    return row[columnKey];
  };

  const fetchData = async (options: { showLoading?: boolean } = {}) => {
    const { showLoading = true } = options;
    if (showLoading) {
      setLoading(true);
    }
    try {
      // Fetch salary accruals
      const response = await fetch('/api/salary-accruals');
      if (!response.ok) throw new Error('Failed to fetch data');
      const salaryData = await response.json();
      if (!Array.isArray(salaryData)) {
        console.warn('[Salary Accruals] Expected array, received:', salaryData);
        setData([]);
        return;
      }
      

      let projectedData: SalaryAccrual[] = salaryData;
      if (projectedMonths > 0 && salaryData.length > 0) {
        const parsedDates: { item: SalaryAccrual; date: Date }[] = salaryData
          .filter((item: SalaryAccrual) => !(item as any).projected)
          .map((item: SalaryAccrual) => ({ item, date: parseSalaryMonth(item.salary_month) }))
          .filter((entry: { item: SalaryAccrual; date: Date | null }): entry is { item: SalaryAccrual; date: Date } => Boolean(entry.date));

        if (parsedDates.length > 0) {
          const latestDate = parsedDates.reduce((max: Date, cur: { item: SalaryAccrual; date: Date }) => (cur.date > max ? cur.date : max), parsedDates[0].date);
          const latestMonthKey = `${latestDate.getFullYear()}-${latestDate.getMonth()}`;
          const latestRecords = parsedDates
            .filter((entry: { item: SalaryAccrual; date: Date }) => `${entry.date.getFullYear()}-${entry.date.getMonth()}` === latestMonthKey)
            .map((entry: { item: SalaryAccrual; date: Date }) => entry.item);

          setLatestBaseMonthDate(latestDate);
          setLatestBaseRecords(latestRecords);
          setLatestBaseMonthLabel(
            latestDate.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })
          );

          const futureRecords: SalaryAccrual[] = [];
          for (let i = 1; i <= projectedMonths; i++) {
            const futureDate = new Date(latestDate.getFullYear(), latestDate.getMonth() + i, 1);
            const futureMonth = formatSalaryMonth(futureDate);
            latestRecords.forEach((record: SalaryAccrual, idx: number) => {
              const basePaymentId = record.payment_id || '';
              const projectedPaymentId = basePaymentId ? updatePaymentIdForMonth(basePaymentId, futureDate) : basePaymentId;
              futureRecords.push({
                ...record,
                id: `projected-${record.id}-${i}-${idx}`,
                uuid: `projected-${record.uuid}-${i}-${idx}`,
                salary_month: futureMonth,
                payment_id: projectedPaymentId,
                surplus_insurance: null,
                deducted_insurance: null,
                deducted_fitness: null,
                deducted_fine: null,
              });
            });
          }

          projectedData = [...salaryData, ...futureRecords];
        }
      }

      if (salaryData.length > 0 && latestBaseMonthDate === null) {
        const parsedDates = salaryData
          .filter((item: SalaryAccrual) => !(item as any).projected)
          .map((item: SalaryAccrual) => ({ item, date: parseSalaryMonth(item.salary_month) }))
          .filter((entry: { item: SalaryAccrual; date: Date | null }): entry is { item: SalaryAccrual; date: Date } => Boolean(entry.date));
        if (parsedDates.length > 0) {
          const latestDate = parsedDates.reduce((max: Date, cur: { item: SalaryAccrual; date: Date }) => (cur.date > max ? cur.date : max), parsedDates[0].date);
          const latestMonthKey = `${latestDate.getFullYear()}-${latestDate.getMonth()}`;
          const latestRecords = parsedDates
            .filter((entry: { item: SalaryAccrual; date: Date }) => `${entry.date.getFullYear()}-${entry.date.getMonth()}` === latestMonthKey)
            .map((entry: { item: SalaryAccrual; date: Date }) => entry.item);
          setLatestBaseMonthDate(latestDate);
          setLatestBaseRecords(latestRecords);
          setLatestBaseMonthLabel(
            latestDate.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })
          );
        }
      }

      // Calculate paid and computed columns for each salary accrual
      // Server already provides `paid` per row; use it directly
      const enrichedData = projectedData.map((accrual: SalaryAccrual) => {
        const normalizedAccrual = normalizeAccrualInsurance(accrual);
        const paid = typeof accrual.paid === 'number' ? accrual.paid : 0;

        return {
          ...normalizedAccrual,
          paid,
        };
      });
      
      setData(applyComputedColumns(enrichedData));
    } catch (error) {
      console.error('Error fetching salary accruals:', error);
    } finally {
      if (showLoading) {
        setLoading(false);
      }
    }
  };

  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    try {
      await fetchData({ showLoading: false });
    } finally {
      setTimeout(() => setIsRefreshing(false), 500);
    }
  };

  const fetchEmployees = async () => {
    try {
      const response = await fetch('/api/counteragents?is_emploee=true');
      if (!response.ok) throw new Error('Failed to fetch employees');
      const result = await response.json();
      setEmployees(
        result.map((emp: any) => ({
          value: emp.counteragent_uuid,
          label: emp.counteragent || emp.name,
        }))
      );
    } catch (error) {
      console.error('Error fetching employees:', error);
    }
  };

  const fetchFinancialCodes = async () => {
    try {
      const response = await fetch('/api/financial-codes?isIncome=false&leafOnly=true');
      if (!response.ok) throw new Error('Failed to fetch financial codes');
      const result = await response.json();
      setFinancialCodes(
        result.map((fc: any) => ({
          value: fc.uuid,
          label: fc.validation || fc.name,
        }))
      );
    } catch (error) {
      console.error('Error fetching financial codes:', error);
    }
  };

  const fetchCurrencies = async () => {
    try {
      const response = await fetch('/api/currencies');
      if (!response.ok) throw new Error('Failed to fetch currencies');
      const result = await response.json();
      setCurrencies(
        result.data.map((cur: any) => ({
          value: cur.uuid,
          label: cur.currencyCode,
        }))
      );
    } catch (error) {
      console.error('Error fetching currencies:', error);
    }
  };

  const fetchInsiderSelection = async () => {
    try {
      const response = await fetch('/api/insider-selection', { cache: 'no-store' });
      if (!response.ok) throw new Error('Failed to fetch insider selection');
      const data = await response.json();

      const selectedUuids = Array.isArray(data?.selectedUuids) ? data.selectedUuids : [];
      const selectedInsiders = Array.isArray(data?.selectedInsiders) ? data.selectedInsiders : [];
      const options = Array.isArray(data?.options) ? data.options : [];
      const availableInsidersRaw = options.length > 0 ? options : selectedInsiders;
      const availableInsiders = availableInsidersRaw.map((option: any) => ({
        value: option.insiderUuid,
        label: option.insiderName,
      }));

      setSelectedInsiderUuids(selectedUuids);
      setInsidersList(availableInsiders);

      if (selectedUuids.length === 1) {
        setSelectedInsiderUuid(selectedUuids[0]);
      } else if (selectedUuids.length > 1) {
        setSelectedInsiderUuid((prev) => prev || selectedUuids[0]);
      } else if (availableInsiders.length > 0) {
        setSelectedInsiderUuid((prev) => prev || availableInsiders[0].value);
      }

      if (selectedUuids.length > 0) {
        setBulkInsiderUuid((prev) => prev || selectedUuids[0]);
      } else if (availableInsiders.length > 0) {
        setBulkInsiderUuid((prev) => prev || availableInsiders[0].value);
      }

      if (selectedUuids.length > 0) {
        setUploadInsiderUuid((prev) => prev || selectedUuids[0]);
      } else if (availableInsiders.length > 0) {
        setUploadInsiderUuid((prev) => prev || availableInsiders[0].value);
      }
    } catch (error) {
      console.error('Error fetching insider selection:', error);
    }
  };

  const resetForm = () => {
    setSelectedEmployee('');
    setSelectedFinancialCode('');
    setSelectedCurrency('');
    setSelectedInsiderUuid(fixedInsider?.value || insidersList[0]?.value || '');
    setSalaryMonth('');
    setNetSum('');
    setSurplusInsurance('');
    setDeductedInsurance('');
    setDeductedFitness('');
    setDeductedFine('');
    setEditingId(null);
  };

  const handleOpenDialog = (accrual?: SalaryAccrual) => {
    if (accrual) {
      setEditingId(accrual.id);
      setSelectedEmployee(accrual.counteragent_uuid);
      setSelectedFinancialCode(accrual.financial_code_uuid);
      setSelectedCurrency(accrual.nominal_currency_uuid);
      setSelectedInsiderUuid(
        isInsiderFixed
          ? (fixedInsider?.value || '')
          : (accrual.insider_uuid || fixedInsider?.value || insidersList[0]?.value || '')
      );
      setSalaryMonth(accrual.salary_month.split('T')[0]);
      setNetSum(accrual.net_sum);
      setSurplusInsurance(accrual.surplus_insurance || '');
      setDeductedInsurance(accrual.deducted_insurance || '');
      setDeductedFitness(accrual.deducted_fitness || '');
      setDeductedFine(accrual.deducted_fine || '');
    } else {
      resetForm();
    }
    setIsDialogOpen(true);
  };

  const handleSave = async () => {
    if (!selectedEmployee || !selectedFinancialCode || !selectedCurrency || !salaryMonth || !netSum) {
      alert(lt('Please fill in all required fields'));
      return;
    }

    const normalizedInsurance = normalizeInsurancePair(surplusInsurance || null, deductedInsurance || null);

    const payload = {
      counteragent_uuid: selectedEmployee,
      financial_code_uuid: selectedFinancialCode,
      nominal_currency_uuid: selectedCurrency,
      insider_uuid: selectedInsiderUuid || null,
      insiderUuid: selectedInsiderUuid || null,
      salary_month: salaryMonth,
      net_sum: netSum,
      surplus_insurance: normalizedInsurance.surplus_insurance,
      deducted_insurance: normalizedInsurance.deducted_insurance,
      deducted_fitness: deductedFitness || null,
      deducted_fine: deductedFine || null,
      created_by: 'user',
      updated_by: 'user',
    };

    try {
      const url = '/api/salary-accruals';
      const method = editingId ? 'PUT' : 'POST';
      const body = editingId ? { ...payload, id: editingId } : payload;

      const response = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'Failed to save');
      }

      const existing = data.find((row) => row.id === editingId);
      const employeeLabel = employees.find((emp) => emp.value === selectedEmployee)?.label;
      const financialLabel = financialCodes.find((code) => code.value === selectedFinancialCode)?.label;
      const currencyLabel = currencies.find((cur) => cur.value === selectedCurrency)?.label;

      const updatedRow: SalaryAccrual = {
        ...(existing || ({} as SalaryAccrual)),
        ...result,
        id: result.id?.toString?.() || editingId || result.id,
        counteragent_uuid: selectedEmployee,
        insider_uuid: result.insider_uuid || selectedInsiderUuid || existing?.insider_uuid || null,
        insiderName:
          insiderNameByUuid.get(result.insider_uuid || selectedInsiderUuid || '')
          || existing?.insiderName
          || null,
        financial_code_uuid: selectedFinancialCode,
        nominal_currency_uuid: selectedCurrency,
        counteragent_name: employeeLabel || existing?.counteragent_name || 'Unknown',
        identification_number: existing?.identification_number || result.identification_number || null,
        financial_code: financialLabel || existing?.financial_code || 'Unknown',
        currency_code: currencyLabel || existing?.currency_code || 'Unknown',
        sex: existing?.sex ?? null,
        pension_scheme: existing?.pension_scheme ?? null,
        salary_month: result.salary_month || salaryMonth,
        net_sum: result.net_sum?.toString?.() || netSum,
        surplus_insurance: result.surplus_insurance ?? (surplusInsurance ? surplusInsurance : null),
        deducted_insurance: result.deducted_insurance ?? (deductedInsurance ? deductedInsurance : null),
        deducted_fitness: result.deducted_fitness ?? (deductedFitness ? deductedFitness : null),
        deducted_fine: result.deducted_fine ?? (deductedFine ? deductedFine : null),
        payment_id: result.payment_id || existing?.payment_id || '',
        created_at: result.created_at || existing?.created_at || new Date().toISOString(),
        updated_at: result.updated_at || new Date().toISOString(),
        paid: existing?.paid || 0,
        month_balance: 0,
      };

      const normalizedUpdatedRow = normalizeAccrualInsurance(updatedRow);

      setData((prev) => {
        if (editingId) {
          return applyComputedColumns(prev.map((row) => (row.id === editingId ? normalizedUpdatedRow : row)));
        }
        return applyComputedColumns([normalizedUpdatedRow, ...prev]);
      });

      setIsDialogOpen(false);
      resetForm();

      // If opened from self.ge context, update IBAN, remove from missing list, and refresh preview
      if (selfGePendingIban) {
        // Remove the added item from missing_in_salary locally
        setSelfGeSummary((prev) => {
          if (!prev) return prev;
          const updatedMissing = prev.missing_in_salary.filter(
            (row) => row.personal_id !== selfGePendingIban.personal_id
          );
          return {
            ...prev,
            missing_in_salary: updatedMissing,
            summary: {
              ...prev.summary,
              missing_in_salary_count: updatedMissing.length,
            },
          };
        });

        // Update counteragent IBAN if provided
        if (selfGePendingIban.iban) {
          try {
            await fetch('/api/counteragents', {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                counteragent_uuid: selfGePendingIban.counteragent_uuid,
                counteragent_iban: selfGePendingIban.iban,
              }),
            });
          } catch (_) {
            // Non-critical
          }
        }
        setSelfGePendingIban(null);
        if (selfGeFile && selfGeMonth) {
          await handleSelfGePreview();
        }
      }
    } catch (error: any) {
      console.error('Error saving salary accrual:', error);
      alert(error.message || lt('Failed to save salary accrual'));
    }
  };

  const handleAssignInsiderToSelected = async () => {
    if (selectedIds.size === 0) return;
    const persistedIds = Array.from(selectedIds).filter((id) => /^\d+$/.test(String(id)));
    if (persistedIds.length === 0) {
      setAssignInsiderError('Select at least one saved (non-projected) accrual row.');
      return;
    }
    const targetInsiderUuid = String(bulkInsiderUuid || '').trim();
    if (!targetInsiderUuid) {
      setAssignInsiderError('Please select an insider.');
      return;
    }

    setIsAssigningInsider(true);
    setAssignInsiderError(null);
    try {
      const response = await fetch('/api/salary-accruals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'assign-insider',
          ids: persistedIds,
          insider_uuid: targetInsiderUuid,
          insiderUuid: targetInsiderUuid,
          updated_by: 'user',
        }),
      });

      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload.error || 'Failed to assign insider.');
      }

      setIsAssignInsiderOpen(false);
      setSelectedIds(new Set());
      await fetchData({ showLoading: false });
    } catch (error: any) {
      console.error('Error assigning insider:', error);
      setAssignInsiderError(error.message || 'Failed to assign insider.');
    } finally {
      setIsAssigningInsider(false);
    }
  };

  const handleOpenCopyDialog = (accrual: SalaryAccrual) => {
    setCopySourceAccrual(accrual);
    setCopySelectedMonths(new Set());
    setIsCopyDialogOpen(true);
  };

  const getCopyMonthOptions = useMemo(() => {
    if (!copySourceAccrual) return [];
    // Gather all months already in the table
    const existingMonths = new Set<string>();
    for (const row of data) {
      const d = parseSalaryMonth(row.salary_month);
      if (d) {
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        existingMonths.add(key);
      }
    }

    // Find min/max months
    let minDate: Date | null = null;
    let maxDate: Date | null = null;
    for (const row of data) {
      const d = parseSalaryMonth(row.salary_month);
      if (d) {
        if (!minDate || d < minDate) minDate = d;
        if (!maxDate || d > maxDate) maxDate = d;
      }
    }

    if (!minDate || !maxDate) return [];

    // -36 months from min, +36 months from max
    const rangeStart = new Date(minDate.getFullYear(), minDate.getMonth() - 36, 1);
    const rangeEnd = new Date(maxDate.getFullYear(), maxDate.getMonth() + 36, 1);

    const months: { key: string; label: string; exists: boolean }[] = [];
    const cursor = new Date(rangeStart);
    while (cursor <= rangeEnd) {
      const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`;
      const label = cursor.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
      months.push({ key, label, exists: existingMonths.has(key) });
      cursor.setMonth(cursor.getMonth() + 1);
    }

    return months;
  }, [copySourceAccrual, data]);

  const handleCopyAccrual = async () => {
    if (!copySourceAccrual || copySelectedMonths.size === 0) return;

    setIsCopying(true);
    try {
      const response = await fetch('/api/salary-accruals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'copy-accrual',
          source_id: copySourceAccrual.id,
          target_months: Array.from(copySelectedMonths).sort(),
          created_by: 'user',
        }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to copy salary accrual');
      }

      const result = await response.json();
      if (Array.isArray(result.records)) {
        setData((prev) => applyComputedColumns([...(result.records as SalaryAccrual[]), ...prev]));
      }
      setIsCopyDialogOpen(false);
      setCopySourceAccrual(null);
      setCopySelectedMonths(new Set());
    } catch (error: any) {
      alert(error.message || lt('Failed to copy salary accrual'));
    } finally {
      setIsCopying(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm(lt('Are you sure you want to delete this accrual?'))) return;

    try {
      const response = await fetch(`/api/salary-accruals?id=${id}`, {
        method: 'DELETE',
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to delete');
      }

      setData((prev) => applyComputedColumns(prev.filter((row) => row.id !== id)));
    } catch (error: any) {
      console.error('Error deleting salary accrual:', error);
      alert(error.message || lt('Failed to delete salary accrual'));
    }
  };

  const handleToggleColumn = (columnKey: string) => {
    if (columnKey === 'insiderName') return;
    setColumns(prev => 
      prev.map(col => 
        col.key === columnKey ? { ...col, visible: !col.visible } : col
      )
    );
  };

  const getColumnValues = useCallback((key: ColumnKey) => {
    const raw = rawGetColumnValues(key);
    if (key !== 'salary_month') return raw;
    // Deduplicate by YYYY-MM so months with different day values don't appear multiple times
    const seen = new Map<string, any>();
    for (const v of raw) {
      const d = parseSalaryMonth(String(v));
      const normalized = d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01T00:00:00.000Z` : String(v);
      if (!seen.has(normalized)) seen.set(normalized, v);
    }
    return Array.from(seen.values());
  }, [rawGetColumnValues, parseSalaryMonth]);

  const applyConditionsFilter = useCallback((rows: SalaryAccrual[]) => {
    if (selectedConditions.size === 0 || selectedConditions.has('ALL')) return rows;

    return rows.filter(row => {
      for (const condition of selectedConditions) {
        let matches = false;

        switch (condition) {
          case 'Confirmed & Balance>0': {
            const rawBalance = Number(getRowValue(row, 'cumulative_balance')) || 0;
            // Use threshold matching display rounding: values < 0.01 display as 0.00
            matches = Boolean(row.confirmed) && rawBalance >= 0.01;
            break;
          }
        }

        if (matches) return true;
      }
      return false;
    });
  }, [selectedConditions]);

  // Derive condition-filtered + paginated data from hook output
  const sortedAccruals = useMemo(() => applyConditionsFilter(hookSortedData), [hookSortedData, applyConditionsFilter]);
  const paginatedAccruals = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return sortedAccruals.slice(start, start + pageSize);
  }, [sortedAccruals, currentPage, pageSize]);
  const totalPages = Math.max(1, Math.ceil(sortedAccruals.length / pageSize));

  const formatMonthLabel = (value: any) => {
    const date = parseSalaryMonth(String(value));
    if (date) {
      return date.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
    }
    return String(value);
  };

  const formatValue = (value: any, format?: ColumnFormat) => {
    if (value === null || value === undefined) return '-';

    if (format === 'boolean') {
      return value ? 'Yes' : 'No';
    }
    
    if (format === 'date') {
      if (!value) return '-';
      const date = new Date(value);
      return date.toLocaleDateString('en-GB', { year: 'numeric', month: 'short' });
    }
    
    if (format === 'currency') {
      const numValue = typeof value === 'number' ? value : parseFloat(value as string);
      if (isNaN(numValue)) return '-';
      return numValue.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
    }
    
    return String(value);
  };

  const visibleColumns = columns.filter(col => col.visible);
  const filteredIds = sortedAccruals.map((row) => row.id);
  const allFilteredSelected = filteredIds.length > 0 && filteredIds.every((id) => selectedIds.has(id));
  const selectedRecords = useMemo(
    () => sortedAccruals.filter((row) => selectedIds.has(row.id)),
    [sortedAccruals, selectedIds]
  );

  const hasUnconfirmedSelected = useMemo(
    () => data.some((row) => selectedIds.has(row.id) && !Boolean(row.confirmed)),
    [data, selectedIds]
  );

  const selectedPaymentIds = useMemo(
    () => Array.from(new Set(selectedRecords.map((row) => row.payment_id).filter(Boolean))),
    [selectedRecords]
  );

  const selectedMaxMonthDate = useMemo(() => {
    if (selectedRecords.length === 0) return null;
    const maxSalaryDate = selectedRecords.reduce<Date | null>((maxDate, row) => {
      const parsed = parseSalaryMonth(String(row.salary_month));
      if (!parsed) return maxDate;
      if (!maxDate || parsed.getTime() > maxDate.getTime()) return parsed;
      return maxDate;
    }, null);
    if (!maxSalaryDate) return null;
    const endOfMonth = new Date(maxSalaryDate.getFullYear(), maxSalaryDate.getMonth() + 1, 0);
    const year = endOfMonth.getFullYear();
    const month = String(endOfMonth.getMonth() + 1).padStart(2, '0');
    const day = String(endOfMonth.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }, [selectedRecords]);

  const handleConfirmSelected = async () => {
    if (selectedPaymentIds.length === 0) return;
    setIsConfirming(true);
    setConfirmError(null);
    try {
      const response = await fetch('/api/payments-ledger/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentIds: selectedPaymentIds,
          maxDate: selectedMaxMonthDate,
        }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error || 'Failed to confirm ledger entries.');
      }
      setIsConfirmOpen(false);
      setSelectedIds(new Set());
      await fetchData();
    } catch (error: any) {
      console.error('Error confirming ledger entries:', error);
      setConfirmError(error.message || 'Failed to confirm ledger entries.');
    } finally {
      setIsConfirming(false);
    }
  };

  const handleDeconfirmSelected = async () => {
    if (selectedPaymentIds.length === 0) return;
    setIsDeconfirming(true);
    setDeconfirmError(null);
    try {
      const response = await fetch('/api/payments-ledger/deconfirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentIds: selectedPaymentIds,
          maxDate: selectedMaxMonthDate,
        }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error || 'Failed to deconfirm ledger entries.');
      }
      setIsDeconfirmOpen(false);
      setSelectedIds(new Set());
      await fetchData();
    } catch (error: any) {
      console.error('Error deconfirming ledger entries:', error);
      setDeconfirmError(error.message || 'Failed to deconfirm ledger entries.');
    } finally {
      setIsDeconfirming(false);
    }
  };

  // Calculate totals
  const totals = useMemo(() => {
    return sortedAccruals.reduce((acc, row) => {
      const { surplus, deducted } = getNormalizedInsuranceAmounts(row);
      return {
        net_sum: acc.net_sum + (parseFloat(row.net_sum) || 0),
        paid: acc.paid + (row.paid || 0),
        month_balance: acc.month_balance + computeBalance(row),
        surplus_insurance: acc.surplus_insurance + surplus,
        deducted_insurance: acc.deducted_insurance + deducted,
        total_insurance: acc.total_insurance + surplus + deducted,
        deducted_fitness: acc.deducted_fitness + (parseFloat(row.deducted_fitness || '0') || 0),
        deducted_fine: acc.deducted_fine + (parseFloat(row.deducted_fine || '0') || 0),
      };
    }, {
      net_sum: 0,
      paid: 0,
      month_balance: 0,
      surplus_insurance: 0, 
      deducted_insurance: 0,
      total_insurance: 0,
      deducted_fitness: 0, 
      deducted_fine: 0 
    });
  }, [sortedAccruals]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-96">
        <div className="text-lg">{lt('Loading salary accruals...')}</div>
      </div>
    );
  }

  return (
    <>
    <div className="h-screen flex flex-col bg-gray-50">
      {/* Header */}
      <div className="sticky top-0 z-20 flex-shrink-0 bg-white border-b border-gray-200 px-4 py-3 shadow-sm">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h1 className="text-lg font-semibold">{lt('Salary Accruals')}</h1>
            <RequiredInsiderBadge />
            <Badge variant="secondary">
              {sortedAccruals.length}{' '}{lt('records')}
            </Badge>
            <Badge variant="outline">
              {lt('Total:')}{' '}{data.length}
            </Badge>
            {latestBaseMonthLabel && (
              <div className="flex items-center gap-2 rounded-md border border-gray-200 bg-white px-3 py-1 text-sm">
                <span className="text-gray-600">{lt('Latest:')}</span>
                <span className="font-medium text-gray-900">{latestBaseMonthLabel}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 px-2"
                  onClick={handleCopyLatestMonth}
                  disabled={isCopyingLatest}
                >
                  +
                </Button>
              </div>
            )}
            {totalPages > 1 && (
              <span className="text-sm text-gray-500">
                {lt('Page')}{' '}{currentPage}{' '}{lt('of')}{' '}{totalPages}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-2 rounded-md border border-gray-200 bg-white px-3 py-1">
              <Label htmlFor="projectedMonths" className="text-xs text-gray-600">
                {lt('Projected Months')}
              </Label>
              <Input
                id="projectedMonths"
                type="number"
                min={0}
                step={1}
                value={projectedMonths}
                onChange={(e) => {
                  const nextValue = Math.max(0, parseInt(e.target.value || '0', 10));
                  setProjectedMonths(Number.isNaN(nextValue) ? 0 : nextValue);
                }}
                className="h-7 w-20 text-sm"
              />
            </div>
            {selectedIds.size > 0 && insidersList.length > 1 && (
              <Dialog
                open={isAssignInsiderOpen}
                onOpenChange={(open) => {
                  setIsAssignInsiderOpen(open);
                  if (!open) {
                    setAssignInsiderError(null);
                    return;
                  }

                  const selectedRows = sortedAccruals.filter((row) => selectedIds.has(row.id));
                  const uniqueInsiders = Array.from(
                    new Set(selectedRows.map((row) => String(row.insider_uuid || '').trim()).filter(Boolean))
                  );
                  if (uniqueInsiders.length === 1) {
                    setBulkInsiderUuid(uniqueInsiders[0]);
                  } else {
                    setBulkInsiderUuid((prev) => prev || selectedInsiderUuid || selectedInsiderUuids[0] || insidersList[0]?.value || '');
                  }
                }}
              >
                <DialogTrigger asChild>
                  <Button variant="outline">{lt('Assign Insider (')}{selectedIds.size})</Button>
                </DialogTrigger>
                <DialogContent className="max-w-lg">
                  <DialogHeader>
                    <DialogTitle>{lt('Assign Insider To Selected Accruals')}</DialogTitle>
                  </DialogHeader>
                  <div className="space-y-4">
                    <div className="text-sm text-gray-600">{lt('Selected rows:')}{' '}{selectedIds.size}</div>
                    <div className="grid gap-2">
                      <Label htmlFor="bulk-insider">{lt('Target insider')}</Label>
                      <Combobox
                        options={insidersList}
                        value={bulkInsiderUuid}
                        onValueChange={setBulkInsiderUuid}
                        placeholder={lt('Select insider...')}
                        searchPlaceholder={lt('Search insiders...')}
                      />
                    </div>
                    {assignInsiderError && <div className="text-sm text-red-600">{assignInsiderError}</div>}
                    <div className="flex gap-3 pt-1">
                      <Button onClick={handleAssignInsiderToSelected} disabled={isAssigningInsider} className="flex-1">
                        {isAssigningInsider ? lt('Assigning...') : lt('Assign')}
                      </Button>
                      <Button variant="outline" onClick={() => setIsAssignInsiderOpen(false)} className="flex-1">
                        {lt('Cancel')}
                      </Button>
                    </div>
                  </div>
                </DialogContent>
              </Dialog>
            )}
            {selectedIds.size > 0 && (
              <Button variant="outline" onClick={handleDownloadBankXlsx} disabled={hasUnconfirmedSelected}>
                {lt('Bank XLSX')}
              </Button>
            )}
            {selectedIds.size > 0 && (
              <Button
                variant="outline"
                onClick={() => {
                  const payload = selectedRecords.map((row) => ({
                    paymentId: row.payment_id,
                    amount: Math.abs(Number(row.month_balance ?? row.net_sum ?? 0)),
                  }));
                  navigator.clipboard.writeText(JSON.stringify(payload));
                }}
              >
                <Copy className="mr-2 h-4 w-4" />
                {lt('Copy for Batch (')}{selectedIds.size})
              </Button>
            )}
            {selectedIds.size > 0 && (
              <Dialog
                open={isConfirmOpen}
                onOpenChange={(open) => {
                  setIsConfirmOpen(open);
                  if (!open) setConfirmError(null);
                }}
              >
                <DialogTrigger asChild>
                  <Button>{lt('Confirm')}</Button>
                </DialogTrigger>
                <DialogContent className="max-w-3xl">
                  <DialogHeader>
                    <DialogTitle>{lt('Confirm selected salary accruals')}</DialogTitle>
                  </DialogHeader>
                  <div className="space-y-3">
                    <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                      {selectedMaxMonthDate
                        ? `Only ledger entries with effective date <= ${selectedMaxMonthDate} will be confirmed.`
                        : lt('No date cutoff is applied. All ledger entries for selected payment IDs will be confirmed.')}
                    </div>
                    <div className="max-h-64 overflow-y-auto rounded-md border">
                      <table className="w-full text-sm">
                        <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                          <tr>
                            <th className="px-3 py-2 text-left">{lt('Payment ID')}</th>
                            <th className="px-3 py-2 text-left">{lt('Employee')}</th>
                            <th className="px-3 py-2 text-left">{lt('Month')}</th>
                            <th className="px-3 py-2 text-right">{lt('Balance')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedRecords.map((row) => (
                            <tr key={row.id} className="border-t">
                              <td className="px-3 py-2">{row.payment_id}</td>
                              <td className="px-3 py-2">{formatEmployee(row.counteragent_name, row.identification_number, row.entity_type)}</td>
                              <td className="px-3 py-2">{formatMonthLabel(row.salary_month)}</td>
                              <td className="px-3 py-2 text-right">{formatValue(getRowValue(row, 'month_balance'), 'currency')}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {confirmError && <div className="text-sm text-red-600">{confirmError}</div>}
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
            {selectedIds.size > 0 && (
              <Dialog
                open={isDeconfirmOpen}
                onOpenChange={(open) => {
                  setIsDeconfirmOpen(open);
                  if (!open) setDeconfirmError(null);
                }}
              >
                <DialogTrigger asChild>
                  <Button variant="outline">{lt('Deconfirm')}</Button>
                </DialogTrigger>
                <DialogContent className="max-w-3xl">
                  <DialogHeader>
                    <DialogTitle>{lt('Deconfirm selected salary accruals')}</DialogTitle>
                  </DialogHeader>
                  <div className="space-y-3">
                    <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                      {selectedMaxMonthDate
                        ? `Only ledger entries with effective date <= ${selectedMaxMonthDate} will be deconfirmed.`
                        : lt('No date cutoff is applied. All ledger entries for selected payment IDs will be deconfirmed.')}
                    </div>
                    <div className="max-h-64 overflow-y-auto rounded-md border">
                      <table className="w-full text-sm">
                        <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                          <tr>
                            <th className="px-3 py-2 text-left">{lt('Payment ID')}</th>
                            <th className="px-3 py-2 text-left">{lt('Employee')}</th>
                            <th className="px-3 py-2 text-left">{lt('Month')}</th>
                            <th className="px-3 py-2 text-right">{lt('Balance')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedRecords.map((row) => (
                            <tr key={row.id} className="border-t">
                              <td className="px-3 py-2">{row.payment_id}</td>
                              <td className="px-3 py-2">{formatEmployee(row.counteragent_name, row.identification_number, row.entity_type)}</td>
                              <td className="px-3 py-2">{formatMonthLabel(row.salary_month)}</td>
                              <td className="px-3 py-2 text-right">{formatValue(getRowValue(row, 'month_balance'), 'currency')}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {deconfirmError && <div className="text-sm text-red-600">{deconfirmError}</div>}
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
            <Button variant="outline" onClick={handleExportXlsx} disabled={isExporting}>
              {isExporting ? lt('Exporting...') : lt('Export XLSX')}
            </Button>
            <Button variant="outline" onClick={handleDownloadSalaryTemplate}>
              {lt('Salary Template')}
            </Button>
            <Button variant="outline" onClick={() => setIsSalaryUploadDialogOpen(true)}>
              {lt('Upload Salary XLSX')}
            </Button>
            <Button variant="outline" onClick={() => setIsSelfGeDialogOpen(true)}>
              {lt('Upload Self.ge')}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline">
                  {lt('Upload XLSX')}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => setIsSalaryUploadDialogOpen(true)}>
                  {lt('Salary Accruals (Period)')}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleDownloadSalaryTemplate}>
                  {lt('Download Salary Template')}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setIsUploadDialogOpen(true)}>
                  {lt('TBC Insurance')}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setIsSelfGeDialogOpen(true)}>
                  {lt('Self.ge Compare')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Dialog open={isSalaryUploadDialogOpen} onOpenChange={setIsSalaryUploadDialogOpen}>
              <DialogContent className="max-w-lg">
                <DialogHeader>
                  <DialogTitle>{lt('Upload Salary Accruals by Period')}</DialogTitle>
                </DialogHeader>
                <div className="grid gap-4 py-2">
                  <div className="grid gap-2">
                    <Label htmlFor="salaryUploadInsider">{lt('Insider')}</Label>
                    <Combobox
                      options={insidersList}
                      value={uploadInsiderUuid}
                      onValueChange={setUploadInsiderUuid}
                      placeholder={lt('Select insider...')}
                      searchPlaceholder={lt('Search insiders...')}
                      disabled={isInsiderFixed}
                      triggerClassName={isInsiderFixed ? 'bg-muted text-muted-foreground cursor-not-allowed' : ''}
                    />
                    {isInsiderFixed && fixedInsider?.label && (
                      <p className="text-xs text-muted-foreground">{lt('Fixed by homepage selection:')}{' '}{ltx(fixedInsider.label)}</p>
                    )}
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="salaryPeriodMonth">{lt('Period')}</Label>
                    <Input
                      id="salaryPeriodMonth"
                      type="month"
                      value={salaryUploadMonth}
                      onChange={(e) => setSalaryUploadMonth(e.target.value)}
                    />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="salaryPeriodFile">{lt('XLSX File')}</Label>
                    <Input
                      id="salaryPeriodFile"
                      type="file"
                      accept=".xlsx"
                      onChange={(e) => setSalaryUploadFile(e.target.files?.[0] || null)}
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <Button variant="outline" onClick={handleDownloadSalaryTemplate}>
                      {lt('Download Template')}
                    </Button>
                    <div className="flex items-center gap-2">
                      <Button variant="outline" onClick={() => setIsSalaryUploadDialogOpen(false)}>
                        {lt('Cancel')}
                      </Button>
                      <Button onClick={handleSalaryPeriodUpload} disabled={isSalaryUploading}>
                        {isSalaryUploading ? lt('Uploading...') : lt('Upload')}
                      </Button>
                    </div>
                  </div>
                </div>
              </DialogContent>
            </Dialog>
            <Dialog open={isSelfGeDialogOpen} onOpenChange={setIsSelfGeDialogOpen}>
              <DialogContent className="max-w-lg">
                <DialogHeader>
                  <DialogTitle>{lt('Upload Self.ge Salary File')}</DialogTitle>
                </DialogHeader>
                <div className="grid gap-4 py-2">
                  <div className="grid gap-2">
                    <Label htmlFor="selfGeUploadInsider">{lt('Insider')}</Label>
                    <Combobox
                      options={insidersList}
                      value={uploadInsiderUuid}
                      onValueChange={setUploadInsiderUuid}
                      placeholder={lt('Select insider...')}
                      searchPlaceholder={lt('Search insiders...')}
                      disabled={isInsiderFixed}
                      triggerClassName={isInsiderFixed ? 'bg-muted text-muted-foreground cursor-not-allowed' : ''}
                    />
                    {isInsiderFixed && fixedInsider?.label && (
                      <p className="text-xs text-muted-foreground">{lt('Fixed by homepage selection:')}{' '}{ltx(fixedInsider.label)}</p>
                    )}
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="selfGeMonth">{lt('Period')}</Label>
                    <Input
                      id="selfGeMonth"
                      type="month"
                      value={selfGeMonth}
                      onChange={(e) => setSelfGeMonth(e.target.value)}
                    />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="selfGeFile">{lt('Self.ge File')}</Label>
                    <Input
                      id="selfGeFile"
                      type="file"
                      accept=".xls,.xlsx"
                      onChange={(e) => setSelfGeFile(e.target.files?.[0] || null)}
                    />
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <Button variant="outline" onClick={() => setIsSelfGeDialogOpen(false)}>
                      {lt('Cancel')}
                    </Button>
                    <Button onClick={handleSelfGePreview} disabled={isSelfGeUploading}>
                      {isSelfGeUploading ? lt('Comparing...') : lt('Compare')}
                    </Button>
                  </div>
                </div>
              </DialogContent>
            </Dialog>
            <Dialog open={isSelfGeSummaryOpen} onOpenChange={setIsSelfGeSummaryOpen}>
              <DialogContent className="max-w-6xl max-h-[85vh] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle>{lt('Self.ge vs Salary Accruals Comparison')}</DialogTitle>
                </DialogHeader>
                {selfGeSummary ? (
                  <div className="space-y-4 text-sm">
                    <div className="grid gap-1">
                      <div><span className="text-gray-600">{lt('Month:')}</span> {selfGeSummary.summary.month}</div>
                      <div><span className="text-gray-600">{lt('Self.ge employees:')}</span> {selfGeSummary.summary.self_ge_employee_count}</div>
                      <div><span className="text-gray-600">{lt('Salary employees:')}</span> {selfGeSummary.summary.salary_employee_count}</div>
                      <div><span className="text-gray-600">{lt('Missing counteragents:')}</span> {selfGeSummary.summary.missing_counteragents_count}</div>
                      <div><span className="text-gray-600">{lt('Counteragents not marked employee:')}</span> {selfGeSummary.summary.not_employee_counteragents_count}</div>
                      <div><span className="text-gray-600">{lt('Missing in salary table:')}</span> {selfGeSummary.summary.missing_in_salary_count}</div>
                      <div><span className="text-gray-600">{lt('Missing in Self.ge:')}</span> {selfGeSummary.summary.missing_in_self_ge_count}</div>
                      <div><span className="text-gray-600">{lt('Net differences:')}</span> {selfGeSummary.summary.net_differences_count}</div>
                      <div><span className="text-gray-600">{lt('Self.ge net total:')}</span> {formatValue(selfGeSummary.summary.total_self_ge_net_sum, 'currency')}</div>
                      <div><span className="text-gray-600">{lt('Salary net total (for Self.ge IDs):')}</span> {formatValue(selfGeSummary.summary.total_salary_net_sum_for_self_ge_ids, 'currency')}</div>
                      <div><span className="text-gray-600">{lt('Total net difference:')}</span> {formatValue(selfGeSummary.summary.total_net_difference, 'currency')}</div>
                    </div>

                    {selfGeSummary.missing_counteragents.length > 0 && (
                      <div>
                        <div className="mb-2 flex items-center justify-between">
                          <div className="font-medium text-amber-700">{lt('Missing Counteragents (not in counteragents table)')}</div>
                          <Button onClick={handleCreateMissingCounteragents} disabled={isSelfGeApplying} variant="outline" size="sm">
                            {isSelfGeApplying ? lt('Applying...') : lt('Add All')}
                          </Button>
                        </div>
                        <div className="rounded-md border border-amber-200">
                          <div className="grid grid-cols-[1fr_1fr_1fr_1fr_auto] gap-2 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
                            <div>{lt('Employee')}</div>
                            <div>{lt('Personal ID')}</div>
                            <div>IBAN</div>
                            <div>{lt('Self.ge Net')}</div>
                            <div>{lt('Action')}</div>
                          </div>
                          <div className="max-h-48 overflow-y-auto">
                            {selfGeSummary.missing_counteragents.map((item) => (
                              <div key={`missing-counteragent-${item.personal_id}`} className="grid grid-cols-[1fr_1fr_1fr_1fr_auto] gap-2 border-t border-amber-100 px-3 py-2 text-xs items-center">
                                <div className="font-medium">{item.employee_name || '-'}</div>
                                <div>{item.personal_id}</div>
                                <div className="truncate" title={item.iban || ''}>{item.iban || '-'}</div>
                                <div>{formatValue(item.self_ge_net_sum, 'currency')}</div>
                                <div>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => handleCreateSingleCounteragent(item)}
                                    disabled={isSelfGeApplying}
                                  >
                                    <T k="toolbar.add" />
                                  </Button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}

                    {selfGeSummary.not_employee_counteragents.length > 0 && (
                      <div>
                        <div className="mb-2 flex items-center justify-between">
                          <div className="font-medium text-orange-700">{lt('Counteragents Found But Not Employee')}</div>
                          <Button onClick={handleMarkSelfGeAsEmployees} disabled={isSelfGeApplying} variant="outline">
                            {isSelfGeApplying ? lt('Applying...') : lt('Mark as Employee')}
                          </Button>
                        </div>
                        <div className="rounded-md border border-orange-200">
                          <div className="grid grid-cols-4 gap-2 bg-orange-50 px-3 py-2 text-xs font-semibold text-orange-800">
                            <div>{lt('Employee')}</div>
                            <div>{lt('Counteragent')}</div>
                            <div>{lt('Personal ID')}</div>
                            <div>{lt('Self.ge Net')}</div>
                          </div>
                          <div className="max-h-48 overflow-y-auto">
                            {selfGeSummary.not_employee_counteragents.map((item) => (
                              <div key={`not-employee-${item.personal_id}`} className="grid grid-cols-4 gap-2 border-t border-orange-100 px-3 py-2 text-xs">
                                <div className="font-medium">{item.employee_name || '-'}</div>
                                <div>{item.counteragent_name || '-'}</div>
                                <div>{item.personal_id}</div>
                                <div>{formatValue(item.self_ge_net_sum, 'currency')}</div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}

                    {selfGeSummary.missing_in_salary.length > 0 && (
                      <div>
                        <div className="mb-2 font-medium text-blue-700">{lt('Missing In Salary Accruals')}</div>
                        <div className="rounded-md border border-blue-200">
                          <div className="grid grid-cols-[1fr_1fr_1fr_1fr_1fr_auto] gap-2 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-800">
                            <div>{lt('Employee')}</div>
                            <div>{lt('Counteragent')}</div>
                            <div>{lt('Personal ID')}</div>
                            <div>IBAN</div>
                            <div>{lt('Self.ge Net')}</div>
                            <div>{lt('Action')}</div>
                          </div>
                          <div className="max-h-56 overflow-y-auto">
                            {selfGeSummary.missing_in_salary.map((item) => (
                              <div key={`missing-salary-${item.personal_id}`} className="grid grid-cols-[1fr_1fr_1fr_1fr_1fr_auto] gap-2 border-t border-blue-100 px-3 py-2 text-xs items-center">
                                <div className="font-medium">{item.employee_name || '-'}</div>
                                <div>{item.counteragent_name || '-'}</div>
                                <div>{item.personal_id}</div>
                                <div className="truncate" title={item.iban || ''}>{item.iban || '-'}</div>
                                <div>{formatValue(item.self_ge_net_sum, 'currency')}</div>
                                <div>
                                  {item.counteragent_uuid ? (
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      onClick={() => handleAddToSalary(item)}
                                      disabled={isSelfGeApplying}
                                    >
                                      {lt('Add to Salary')}
                                    </Button>
                                  ) : (
                                    <span className="text-xs text-gray-400">{lt('No counteragent')}</span>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}

                    {selfGeSummary.net_differences.length > 0 && (
                      <div>
                        <div className="mb-2 font-medium text-red-700">{lt('Net Sum Differences')}</div>
                        <div className="rounded-md border border-red-200">
                          <div className="grid grid-cols-6 gap-2 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
                            <div>{lt('Employee')}</div>
                            <div>{lt('Counteragent')}</div>
                            <div>{lt('Personal ID')}</div>
                            <div>{lt('Self.ge Net')}</div>
                            <div>{lt('Salary Net')}</div>
                            <div>{lt('Difference')}</div>
                          </div>
                          <div className="max-h-56 overflow-y-auto">
                            {selfGeSummary.net_differences.map((item) => (
                              <div key={`net-diff-${item.personal_id}`} className="grid grid-cols-6 gap-2 border-t border-red-100 px-3 py-2 text-xs">
                                <div className="font-medium">{item.employee_name || '-'}</div>
                                <div>{item.counteragent_name || '-'}</div>
                                <div>{item.personal_id}</div>
                                <div>{formatValue(item.self_ge_net_sum, 'currency')}</div>
                                <div>{formatValue(item.salary_net_sum, 'currency')}</div>
                                <div className={Math.abs(item.net_difference) > 0.009 ? 'font-semibold text-red-700' : ''}>
                                  {formatValue(item.net_difference, 'currency')}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}

                    {selfGeSummary.missing_in_self_ge.length > 0 && (
                      <div>
                        <div className="mb-2 font-medium text-purple-700">{lt('In Salary Accruals But Missing In Self.ge')}</div>
                        <div className="rounded-md border border-purple-200">
                          <div className="grid grid-cols-6 gap-2 bg-purple-50 px-3 py-2 text-xs font-semibold text-purple-800">
                            <div>{lt('Counteragent')}</div>
                            <div>{lt('Personal ID')}</div>
                            <div>{lt('Salary Net')}</div>
                            <div>{lt('Accrual ID')}</div>
                            <div className="col-span-2">{lt('Action')}</div>
                          </div>
                          <div className="max-h-56 overflow-y-auto">
                            {selfGeSummary.missing_in_self_ge.map((item) => (
                              <div key={`missing-file-${item.accrual_id}`} className="grid grid-cols-6 gap-2 border-t border-purple-100 px-3 py-2 text-xs items-center">
                                <div className="font-medium">{item.counteragent_name || '-'}</div>
                                <div>{item.personal_id || '-'}</div>
                                <div>{formatValue(item.salary_net_sum, 'currency')}</div>
                                <div>{item.accrual_id}</div>
                                <div className="col-span-2">
                                  <Button
                                    variant="destructive"
                                    size="sm"
                                    onClick={() => handleRemoveMissingInSelfGeAccrual(item.accrual_id)}
                                    disabled={isSelfGeApplying}
                                  >
                                    {lt('Remove from Salary Table')}
                                  </Button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="flex justify-end gap-2">
                      <Button variant="outline" onClick={() => setIsSelfGeSummaryOpen(false)}>
                        {lt('Close')}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="text-sm text-gray-600">{lt('No comparison data available.')}</div>
                )}
              </DialogContent>
            </Dialog>
            <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
              <DialogTrigger asChild>
                <Button onClick={() => handleOpenDialog()}>
                  <Plus className="h-4 w-4 mr-2" />
                  {lt('Add Accrual')}
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle>{editingId ? lt('Edit') : lt('Add')}{' '}{lt('Salary Accrual')}</DialogTitle>
                </DialogHeader>
                <div className="grid gap-4 py-4">
                  <div className="grid gap-2">
                    <Label htmlFor="insider">{lt('Insider *')}</Label>
                    <Combobox
                      options={insidersList}
                      value={selectedInsiderUuid}
                      onValueChange={setSelectedInsiderUuid}
                      placeholder={lt('Select insider...')}
                      searchPlaceholder={lt('Search insiders...')}
                      disabled={isInsiderFixed}
                      triggerClassName={isInsiderFixed ? 'bg-muted text-muted-foreground cursor-not-allowed' : ''}
                    />
                    {isInsiderFixed && fixedInsider?.label && (
                      <p className="text-xs text-muted-foreground">{lt('Fixed by homepage selection:')}{' '}{ltx(fixedInsider.label)}</p>
                    )}
                  </div>

                  <div className="grid gap-2">
                    <Label htmlFor="employee">{lt('Employee *')}</Label>
                    <Combobox
                      options={employees}
                      value={selectedEmployee}
                      onValueChange={setSelectedEmployee}
                      placeholder={lt('Select employee...')}
                      searchPlaceholder={lt('Search employees...')}
                    />
                  </div>

                  <div className="grid gap-2">
                    <Label htmlFor="financialCode">{lt('Financial Code *')}</Label>
                    <Combobox
                      options={financialCodes}
                      value={selectedFinancialCode}
                      onValueChange={setSelectedFinancialCode}
                      placeholder={lt('Select financial code...')}
                      searchPlaceholder={lt('Search financial codes...')}
                    />
                  </div>

                  <div className="grid gap-2">
                    <Label htmlFor="currency">{lt('Currency *')}</Label>
                    <Combobox
                      options={currencies}
                      value={selectedCurrency}
                      onValueChange={setSelectedCurrency}
                      placeholder={lt('Select currency...')}
                      searchPlaceholder={lt('Search currencies...')}
                    />
                  </div>

                  <div className="grid gap-2">
                    <Label htmlFor="salaryMonth">{lt('Salary Month *')}</Label>
                    <Input
                      id="salaryMonth"
                      type="date"
                      value={salaryMonth}
                      onChange={(e) => setSalaryMonth(e.target.value)}
                    />
                  </div>

                  <div className="grid gap-2">
                    <Label htmlFor="netSum">{lt('Net Sum *')}</Label>
                    <Input
                      id="netSum"
                      type="number"
                      step="0.01"
                      value={netSum}
                      onChange={(e) => setNetSum(e.target.value)}
                      placeholder="0.00"
                    />
                  </div>

                  <div className="grid gap-2">
                    <Label htmlFor="surplusInsurance">{lt('Surplus Insurance')}</Label>
                    <Input
                      id="surplusInsurance"
                      type="number"
                      step="0.01"
                      value={surplusInsurance}
                      onChange={(e) => setSurplusInsurance(e.target.value)}
                      placeholder="0.00"
                    />
                  </div>

                  <div className="grid gap-2">
                    <Label htmlFor="deductedInsurance">{lt('Deducted Insurance')}</Label>
                    <Input
                      id="deductedInsurance"
                      type="number"
                      step="0.01"
                      value={deductedInsurance}
                      onChange={(e) => setDeductedInsurance(e.target.value)}
                      placeholder="0.00"
                    />
                  </div>

                  <div className="grid gap-2">
                    <Label htmlFor="deductedFitness">{lt('Deducted Fitness')}</Label>
                    <Input
                      id="deductedFitness"
                      type="number"
                      step="0.01"
                      value={deductedFitness}
                      onChange={(e) => setDeductedFitness(e.target.value)}
                      placeholder="0.00"
                    />
                  </div>

                  <div className="grid gap-2">
                    <Label htmlFor="deductedFine">{lt('Deducted Fine')}</Label>
                    <Input
                      id="deductedFine"
                      type="number"
                      step="0.01"
                      value={deductedFine}
                      onChange={(e) => setDeductedFine(e.target.value)}
                      placeholder="0.00"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2">
                  <Button variant="outline" onClick={() => setIsDialogOpen(false)}>
                    <X className="h-4 w-4 mr-2" />
                    {lt('Cancel')}
                  </Button>
                  <Button onClick={handleSave}>
                    <Save className="h-4 w-4 mr-2" />
                    {lt('Save')}
                  </Button>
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
                  <Filter className="w-4 h-4" />
                  {lt('Conditions')}
                  {!selectedConditions.has('ALL') && (
                    <Badge variant="secondary" className="ml-1 h-4 px-1 text-xs">
                      {selectedConditions.size}
                    </Badge>
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-72 max-h-[500px] overflow-y-auto">
                <div className="space-y-3">
                  <h4 className="font-medium text-sm">{lt('Filter by Conditions')}</h4>
                  
                  <div className="space-y-2">
                    {allConditions.map(condition => (
                      <div key={condition} className="flex items-center space-x-2">
                        <Checkbox
                          id={`sa-condition-${condition}`}
                          checked={selectedConditions.has(condition)}
                          onCheckedChange={(checked) => {
                            setSelectedConditions(prev => {
                              const next = new Set(prev);
                              if (checked) {
                                next.add(condition);
                                if (condition === 'ALL') {
                                  allConditions.forEach(c => next.add(c));
                                }
                              } else {
                                next.delete(condition);
                                if (condition !== 'ALL') {
                                  next.delete('ALL');
                                } else {
                                  next.clear();
                                }
                              }
                              return next;
                            });
                            setCurrentPage(1);
                          }}
                        />
                        <label 
                          htmlFor={`sa-condition-${condition}`} 
                          className="text-sm cursor-pointer flex-1"
                        >
                          {condition}
                        </label>
                      </div>
                    ))}
                  </div>
                </div>
              </PopoverContent>
            </Popover>

            <ClearFiltersButton
              activeCount={activeFilterCount + (searchTerm.trim() ? 1 : 0)}
              onClear={() => {
                clearFilters();
                setSearchTerm('');
              }}
            />

            {/* Pagination Controls */}
            {sortedAccruals.length > 0 && (
              <>
                <div className="flex items-center gap-2 border-l pl-2">
                  <span className="text-sm text-gray-600">{lt('Rows per page:')}</span>
                  <select
                    value={pageSize}
                    onChange={(e) => {
                      setPageSize(Number(e.target.value));
                      setCurrentPage(1);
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
                    {((currentPage - 1) * pageSize) + 1}-{Math.min(currentPage * pageSize, sortedAccruals.length)}{' '}{lt('of')}{' '}{sortedAccruals.length}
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
                        disabled={col.key === 'insiderName'}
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

      {/* Totals Bar */}
      <div className="sticky top-[60px] z-20 flex-shrink-0 bg-blue-50 border-b border-blue-200 px-4 py-2 border-t border-t-gray-200">
        <div className="flex items-center gap-6 text-sm flex-wrap">
          <div>
            <span className="text-gray-600">{lt('Total Net Sum:')}</span>
            <span className="ml-2 font-semibold text-blue-900">
            <Dialog open={isUploadDialogOpen} onOpenChange={setIsUploadDialogOpen}>
              <DialogContent className="max-w-lg">
                <DialogHeader>
                  <DialogTitle>{lt('Upload TBC Insurance')}</DialogTitle>
                </DialogHeader>
                <div className="grid gap-4 py-2">
                  <div className="grid gap-2">
                    <Label htmlFor="tbcUploadInsider">{lt('Insider')}</Label>
                    <Combobox
                      options={insidersList}
                      value={uploadInsiderUuid}
                      onValueChange={setUploadInsiderUuid}
                      placeholder={lt('Select insider...')}
                      searchPlaceholder={lt('Search insiders...')}
                      disabled={isInsiderFixed}
                      triggerClassName={isInsiderFixed ? 'bg-muted text-muted-foreground cursor-not-allowed' : ''}
                    />
                    {isInsiderFixed && fixedInsider?.label && (
                      <p className="text-xs text-muted-foreground">{lt('Fixed by homepage selection:')}{' '}{ltx(fixedInsider.label)}</p>
                    )}
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="tbcMonth">{lt('Month')}</Label>
                    <Input
                      id="tbcMonth"
                      type="month"
                      value={uploadMonth}
                      onChange={(e) => setUploadMonth(e.target.value)}
                    />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="tbcFile">{lt('XLSX File')}</Label>
                    <Input
                      id="tbcFile"
                      type="file"
                      accept=".xlsx"
                      onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                    />
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <Button variant="outline" onClick={() => setIsUploadDialogOpen(false)}>
                      {lt('Cancel')}
                    </Button>
                    <Button onClick={() => handleUploadTbcInsurance('preview')} disabled={isUploading}>
                      {isUploading ? lt('Uploading...') : lt('Preview')}
                    </Button>
                  </div>
                </div>
              </DialogContent>
            </Dialog>
              {formatValue(totals.net_sum, 'currency')}
            </span>
          </div>
          <div>
            <span className="text-gray-600">{lt('Total Paid:')}</span>
            <span className="ml-2 font-semibold text-green-900">
            <Dialog open={isSummaryOpen} onOpenChange={setIsSummaryOpen}>
              <DialogContent className="max-w-5xl max-h-[80vh] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle>{lt('Insurance Upload Confirmation')}</DialogTitle>
                </DialogHeader>
                {uploadSummary ? (
                  <div className="space-y-4 text-sm">
                    <div className="grid gap-1">
                      <div><span className="text-gray-600">{lt('Month:')}</span> {uploadSummary.month}</div>
                      <div><span className="text-gray-600">Rows in file (თანამშრომელი):</span> {uploadSummary.total_rows}</div>
                      {uploadSummary.skipped_non_employee > 0 && (
                        <div><span className="text-gray-600">{lt('Skipped non-employee rows:')}</span> {uploadSummary.skipped_non_employee}</div>
                      )}
                      <div><span className="text-gray-600">{lt('Matched employees:')}</span> {uploadSummary.matched_employees}</div>
                      <div><span className="text-gray-600">{lt('Updated records:')}</span> {uploadSummary.updated_records}</div>
                      <div><span className="text-gray-600">{lt('Missing employees:')}</span> {uploadSummary.missing_employees?.length || 0}</div>
                      <div><span className="text-gray-600">{lt('Negative deductions:')}</span> {uploadSummary.negative_results?.length || 0}</div>
                      <div><span className="text-gray-600">{lt('Total insurance cost (file):')}</span> {formatValue(uploadSummary.summary_totals?.file_total_insurance_cost || 0, 'currency')}</div>
                      <div><span className="text-gray-600">{lt('Matched cost total:')}</span> {formatValue(uploadSummary.summary_totals?.matched_total_insurance_cost || 0, 'currency')}</div>
                      <div><span className="text-gray-600">{lt('Matched surplus total:')}</span> {formatValue(uploadSummary.summary_totals?.matched_total_surplus_insurance || 0, 'currency')}</div>
                      <div><span className="text-gray-600">{lt('Matched deductable total:')}</span> {formatValue(uploadSummary.summary_totals?.matched_total_deducted_insurance || 0, 'currency')}</div>
                    </div>
                    <div>
                      <div className="font-medium mb-2">{lt('Employees')}</div>
                      <div className="rounded-md border border-gray-200">
                        <div className="grid grid-cols-6 gap-2 bg-gray-50 px-3 py-2 text-xs font-semibold text-gray-600">
                          <div>{lt('Employee')}</div>
                          <div>ID</div>
                          <div>{lt('Surplus')}</div>
                          <div>{lt('Deductable')}</div>
                          <div>{lt('Total')}</div>
                          <div>{lt('Schedule')}</div>
                        </div>
                        <div className="max-h-[300px] overflow-y-auto">
                          {(uploadSummary.updated_details || []).map((item: any, idx: number) => (
                            <div key={`${item.counteragent_uuid}-${idx}`} className="grid grid-cols-6 gap-2 border-t border-gray-100 px-3 py-2 text-xs">
                              <div className="font-medium">{item.counteragent_name || lt('Unknown')}</div>
                              <div>{item.personal_id}</div>
                              <div>{item.surplus_insurance}</div>
                              <div className={item.deducted_insurance < 0 ? 'text-red-600 font-semibold' : ''}>
                                {item.deducted_insurance}
                              </div>
                              <div>{item.total_insurance}</div>
                              <div>{item.graph_amount}</div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                    {uploadSummary.negative_results?.length > 0 && (
                      <div>
                        <div className="font-medium mb-2 text-red-600">{lt('Negative Deductions')}</div>
                        <div className="rounded-md border border-red-200">
                          <div className="grid grid-cols-6 gap-2 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                            <div>{lt('Employee')}</div>
                            <div>ID</div>
                            <div>{lt('Surplus')}</div>
                            <div>{lt('Deductable')}</div>
                            <div>{lt('Total')}</div>
                            <div>{lt('Schedule')}</div>
                          </div>
                          <div className="max-h-[200px] overflow-y-auto">
                            {uploadSummary.negative_results.map((item: any, idx: number) => (
                              <div key={`neg-${item.counteragent_uuid}-${idx}`} className="grid grid-cols-6 gap-2 border-t border-red-100 px-3 py-2 text-xs">
                                <div className="font-medium">{item.counteragent_name || lt('Unknown')}</div>
                                <div>{item.personal_id}</div>
                                <div>{item.surplus_insurance}</div>
                                <div className="text-red-600 font-semibold">{item.deducted_insurance}</div>
                                <div>{item.total_insurance}</div>
                                <div>{item.graph_amount}</div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                    {uploadSummary.missing_employees?.length > 0 && (
                      <div>
                        <div className="font-medium mb-2">{lt('Missing IDs')}</div>
                        <div className="rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-xs">
                          {uploadSummary.missing_employees.join(', ')}
                        </div>
                      </div>
                    )}
                    {uploadSummary.no_accrual_employees?.length > 0 && (
                      <div>
                        <div className="font-medium mb-2 text-orange-600">{lt('Employees without salary accrual for this month')}</div>
                        <div className="rounded-md border border-orange-200">
                          <div className="grid grid-cols-3 gap-2 bg-orange-50 px-3 py-2 text-xs font-semibold text-orange-700">
                            <div>{lt('Employee')}</div>
                            <div>ID</div>
                            <div>{lt('Insurance Cost')}</div>
                          </div>
                          <div className="max-h-[200px] overflow-y-auto">
                            {uploadSummary.no_accrual_employees.map((item: any, idx: number) => (
                              <div key={`noacc-${item.personal_id}-${idx}`} className="grid grid-cols-3 gap-2 border-t border-orange-100 px-3 py-2 text-xs">
                                <div className="font-medium">{item.counteragent_name || lt('Unknown')}</div>
                                <div>{item.personal_id}</div>
                                <div>{item.graph_amount}</div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                    <div className="flex justify-end gap-2">
                      <Button variant="outline" onClick={() => setIsSummaryOpen(false)}>
                        {lt('Cancel')}
                      </Button>
                      <Button onClick={handleApplyTbcInsurance} disabled={isUploading}>
                        {isUploading ? lt('Applying...') : lt('Confirm Apply')}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="text-sm text-gray-600">{lt('No summary data available.')}</div>
                )}
              </DialogContent>
            </Dialog>
              {formatValue(totals.paid, 'currency')}
            </span>
          </div>
          <div>
            <span className="text-gray-600">{lt('Total Balance:')}</span>
            <span className={`ml-2 font-semibold ${totals.month_balance < 0 ? 'text-red-900' : 'text-blue-900'}`}>
              {formatValue(totals.month_balance, 'currency')}
            </span>
          </div>
          <div>
            <span className="text-gray-600">{lt('Surplus Ins.:')}</span>
            <span className="ml-2 font-semibold text-blue-900">
              {formatValue(totals.surplus_insurance, 'currency')}
            </span>
          </div>
          <div>
            <span className="text-gray-600">{lt('Ded Ins.:')}</span>
            <span className="ml-2 font-semibold text-blue-900">
              {formatValue(totals.deducted_insurance, 'currency')}
            </span>
          </div>
          <div>
            <span className="text-gray-600">{lt('Total Ins.:')}</span>
            <span className="ml-2 font-semibold text-blue-900">
              {formatValue(totals.total_insurance, 'currency')}
            </span>
          </div>
          <div>
            <span className="text-gray-600">{lt('Total Ded. Fitness:')}</span>
            <span className="ml-2 font-semibold text-blue-900">
              {formatValue(totals.deducted_fitness, 'currency')}
            </span>
          </div>
          <div>
            <span className="text-gray-600">{lt('Total Ded. Fine:')}</span>
            <span className="ml-2 font-semibold text-blue-900">
              {formatValue(totals.deducted_fine, 'currency')}
            </span>
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="flex-1 p-4 overflow-hidden">
        <div className="h-full overflow-auto rounded-lg border bg-white">
          <table style={{ tableLayout: 'fixed', width: '100%' }} className="border-collapse">
            <thead className="sticky top-0 z-10 bg-white">
              <tr className="border-b-2 border-gray-200">
                <th
                  className="sticky top-0 bg-white px-2 py-3 text-center text-sm font-semibold border-b-2 border-gray-200"
                  style={{ width: 60, minWidth: 60, maxWidth: 60 }}
                >
                  <div className="flex items-center justify-center">
                    <Checkbox
                      checked={allFilteredSelected}
                      onCheckedChange={() => handleToggleSelectAll(filteredIds)}
                    />
                  </div>
                </th>
                {visibleColumns.map(col => (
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
                      backgroundColor: '#fff'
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
                          values={getColumnValues(col.key)}
                          activeFilters={filters.get(col.key)?.mode === 'facet' ? (filters.get(col.key) as any).values : new Set()}
                          activeFilter={filters.get(col.key)}
                          columnFormat={col.format as ColumnFormat | undefined}
                          onFilterChange={(values) => handleFilterChange(col.key, values.size > 0 ? { mode: 'facet', values } : null)}
                          onAdvancedFilterChange={(filter) => handleFilterChange(col.key, filter)}
                          onSort={(direction) => {
                            setSortColumn(col.key);
                            setSortDirection(direction);
                          }}
                          renderValue={(value) =>
                            col.key === 'salary_month'
                              ? formatMonthLabel(value)
                              : formatValue(value, col.format)
                          }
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
                ))}
                <th 
                  className="sticky top-0 bg-white px-4 py-3 text-center text-sm font-semibold border-b-2 border-gray-200"
                  style={{ width: 180, minWidth: 180, maxWidth: 180 }}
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
              ) : sortedAccruals.length === 0 ? (
                <tr>
                  <td colSpan={visibleColumns.length + 2} className="text-center py-8 px-4 text-gray-500">
                    {lt('No records found')}
                  </td>
                </tr>
              ) : (
                paginatedAccruals.map((accrual, idx) => {
                  const monthBalance = getRowValue(accrual, 'month_balance') as number | undefined;
                  const mb = Math.round((typeof monthBalance === 'number' ? monthBalance : computeBalance(accrual)) * 100) / 100 || 0;
                  const cumulBal = Math.round((typeof accrual.cumulative_balance === 'number' ? accrual.cumulative_balance : 0) * 100) / 100 || 0;
                  const isConfirmed = Boolean(accrual.confirmed);
                  const isProjected = Boolean(accrual.projected) || String(accrual.id).startsWith('projected-');

                  // Row background: projected → amber, confirmed + month_balance sign
                  let rowBg = '';
                  if (isProjected) rowBg = '#fef3c7'; // amber-100
                  else if (isConfirmed && mb < 0) rowBg = '#ffebee'; // slight red
                  else if (isConfirmed && mb > 0) rowBg = '#e8f5e9'; // slight green
                  else if (isConfirmed && mb === 0) rowBg = '#f3f4f6'; // slight gray

                  // Counteragent bold red when cumulative_balance < 0
                  const isNegativeCumulBalance = cumulBal < 0;

                  return (
                  <tr
                    key={`${accrual.id}-${idx}`}
                    className={`border-b border-gray-200 hover:bg-gray-50 ${isProjected ? 'italic' : ''}`}
                    style={rowBg ? { backgroundColor: rowBg } : undefined}
                  >
                    <td className="px-2 py-2 text-sm" style={{ width: 60, minWidth: 60, maxWidth: 60 }}>
                      <div className="flex items-center justify-center">
                        <Checkbox
                          checked={selectedIds.has(accrual.id)}
                          onCheckedChange={() => handleToggleSelect(accrual.id)}
                        />
                      </div>
                    </td>
                    {visibleColumns.map(col => (
                      <td 
                        key={col.key}
                        className="overflow-hidden px-4 py-2 text-sm"
                        style={{ 
                          width: col.width, 
                          minWidth: col.width, 
                          maxWidth: col.width
                        }}
                      >
                        {col.key === 'pension_scheme' ? (
                          <div className="flex items-center justify-center">
                            <Checkbox checked={Boolean(accrual.pension_scheme)} disabled />
                          </div>
                        ) : col.format === 'boolean' ? (
                          <div className="truncate">{formatValue(accrual[col.key], 'boolean')}</div>
                        ) : col.key === 'month_balance' ? (
                          <div className="truncate">
                            {formatValue(getRowValue(accrual, 'month_balance'), col.format)}
                          </div>
                        ) : col.key === 'cumulative_accrual' || col.key === 'cumulative_payment' || col.key === 'cumulative_balance' ? (
                          <div className="truncate">
                            {formatValue(getRowValue(accrual, col.key), col.format)}
                          </div>
                        ) : col.key === 'counteragent_name' ? (
                          <div className="flex items-center gap-2 min-w-0">
                            <span className={`truncate ${isNegativeCumulBalance ? 'font-bold text-red-600' : ''}`}>
                              {formatEmployee(accrual.counteragent_name, accrual.identification_number, accrual.entity_type)}
                            </span>
                            <a
                              href={accrual.counteragent_uuid ? `/counteragent-statement/${accrual.counteragent_uuid}` : '#'}
                              target={accrual.counteragent_uuid ? '_blank' : undefined}
                              rel={accrual.counteragent_uuid ? 'noopener noreferrer' : undefined}
                              className={`inline-flex items-center justify-center rounded p-1 transition-colors flex-shrink-0 ${
                                accrual.counteragent_uuid
                                  ? 'text-gray-500 hover:text-gray-800 hover:bg-gray-100'
                                  : 'text-gray-300 cursor-not-allowed'
                              }`}
                              title={lt('Open counteragent statement')}
                              aria-disabled={!accrual.counteragent_uuid}
                              onClick={(event) => {
                                if (!accrual.counteragent_uuid) {
                                  event.preventDefault();
                                }
                              }}
                            >
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            </a>
                            <a
                              href={accrual.counteragent_uuid ? `/dictionaries/salary-accruals?counteragentUuid=${encodeURIComponent(accrual.counteragent_uuid)}` : '#'}
                              target={accrual.counteragent_uuid ? '_blank' : undefined}
                              rel={accrual.counteragent_uuid ? 'noopener noreferrer' : undefined}
                              className={`inline-flex items-center justify-center rounded p-1 transition-colors flex-shrink-0 ${
                                accrual.counteragent_uuid
                                  ? 'text-gray-500 hover:text-gray-800 hover:bg-gray-100'
                                  : 'text-gray-300 cursor-not-allowed'
                              }`}
                              title={lt('Filter salary accruals by this counteragent')}
                              aria-disabled={!accrual.counteragent_uuid}
                              onClick={(event) => {
                                if (!accrual.counteragent_uuid) {
                                  event.preventDefault();
                                }
                              }}
                            >
                              <Filter className="h-3.5 w-3.5" />
                            </a>
                          </div>
                        ) : col.key === 'insiderName' ? (
                          <div className="truncate">{String(getRowValue(accrual, 'insiderName') || '-')}</div>
                        ) : (
                          <div className="truncate">
                            {formatValue(accrual[col.key], col.format)}
                          </div>
                        )}
                      </td>
                    ))}
                    <td className="px-4 py-2 text-sm" style={{ width: 180, minWidth: 180, maxWidth: 180 }}>
                      <div className="flex items-center justify-center gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleOpenDialog(accrual)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        {accrual.payment_id && !accrual.projected ? (
                          <button
                            type="button"
                            onClick={(event) => {
                              event.preventDefault();
                              const url = `/payment-statement/${encodeURIComponent(accrual.payment_id)}`;
                              window.open(url, '_blank', 'noopener,noreferrer');
                            }}
                            className="inline-flex items-center justify-center rounded p-1 text-blue-600 hover:bg-blue-50 hover:text-blue-800"
                            title={lt('View statement (opens in new tab)')}
                          >
                            <FileText className="h-4 w-4" />
                          </button>
                        ) : null}
                        <a
                          href={accrual.counteragent_uuid ? `/counteragent-statement/${accrual.counteragent_uuid}` : '#'}
                          target={accrual.counteragent_uuid ? '_blank' : undefined}
                          rel={accrual.counteragent_uuid ? 'noopener noreferrer' : undefined}
                          className={`inline-flex items-center justify-center rounded p-1 transition-colors ${
                            accrual.counteragent_uuid
                              ? accrual.hasUnboundCounteragentTransactions
                                ? 'text-red-600 hover:text-red-800 hover:bg-red-50'
                                : 'text-blue-600 hover:bg-blue-50 hover:text-blue-800'
                              : 'text-gray-400'
                          }`}
                          aria-disabled={!accrual.counteragent_uuid}
                          title={
                            accrual.hasUnboundCounteragentTransactions
                              ? lt('Counteragent has transactions without payment ID')
                              : lt('View counteragent statement (opens in new tab)')
                          }
                          onClick={(event) => {
                            if (!accrual.counteragent_uuid) {
                              event.preventDefault();
                            }
                          }}
                        >
                          <User className="h-4 w-4" />
                        </a>
                        <button
                          type="button"
                          onClick={() => {
                            if (accrual.counteragent_uuid) {
                              window.open(`/salary-report/${accrual.counteragent_uuid}`, '_blank', 'noopener,noreferrer');
                            }
                          }}
                          className={`inline-flex items-center justify-center rounded p-1 transition-colors ${
                            accrual.counteragent_uuid
                              ? 'text-purple-600 hover:bg-purple-50 hover:text-purple-800'
                              : 'text-gray-400 cursor-default'
                          }`}
                          title={lt('Salary report (opens in new tab)')}
                          disabled={!accrual.counteragent_uuid}
                        >
                          <BarChart3 className="h-4 w-4" />
                        </button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleOpenCopyDialog(accrual)}
                          title={lt('Copy to other months')}
                        >
                          <Copy className="h-4 w-4 text-green-600" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleDelete(accrual.id)}
                        >
                          <Trash2 className="h-4 w-4 text-red-600" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                );})
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>

    {/* Copy Accrual Dialog */}
    <Dialog open={isCopyDialogOpen} onOpenChange={(open) => { setIsCopyDialogOpen(open); if (!open) { setCopySourceAccrual(null); setCopySelectedMonths(new Set()); } }}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{lt('Copy Salary Accrual')}</DialogTitle>
        </DialogHeader>
        {copySourceAccrual && (
          <div className="space-y-4">
            <div className="rounded-md border border-gray-200 bg-gray-50 p-3 text-sm space-y-1">
              <div><span className="text-gray-500">{lt('Employee:')}</span> <span className="font-medium">{copySourceAccrual.counteragent_name}</span></div>
              <div><span className="text-gray-500">{lt('Financial Code:')}</span> <span className="font-medium">{copySourceAccrual.financial_code}</span></div>
              <div><span className="text-gray-500">{lt('Net Sum:')}</span> <span className="font-medium">{Number(copySourceAccrual.net_sum).toLocaleString('en-US', { minimumFractionDigits: 2 })}</span></div>
              <div><span className="text-gray-500">{lt('Source Month:')}</span> <span className="font-medium">{(() => { const d = parseSalaryMonth(copySourceAccrual.salary_month); return d ? d.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) : copySourceAccrual.salary_month; })()}</span></div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <Label className="text-sm font-medium">{lt('Select target months')}</Label>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-6 px-2 text-xs"
                    onClick={() => {
                      const nonExisting = getCopyMonthOptions.filter(m => !m.exists).map(m => m.key);
                      setCopySelectedMonths(new Set(nonExisting));
                    }}
                  >
                    {lt('Select all new')}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-6 px-2 text-xs"
                    onClick={() => setCopySelectedMonths(new Set())}
                  >
                    {lt('Clear')}
                  </Button>
                </div>
              </div>
              <div className="max-h-[400px] overflow-y-auto rounded-md border p-2 space-y-1">
                {getCopyMonthOptions.map((month) => (
                  <div key={month.key} className="flex items-center space-x-2">
                    <Checkbox
                      id={`copy-month-${month.key}`}
                      checked={copySelectedMonths.has(month.key)}
                      disabled={month.exists}
                      onCheckedChange={(checked) => {
                        setCopySelectedMonths(prev => {
                          const next = new Set(prev);
                          if (checked) next.add(month.key);
                          else next.delete(month.key);
                          return next;
                        });
                      }}
                    />
                    <label
                      htmlFor={`copy-month-${month.key}`}
                      className={`text-sm cursor-pointer select-none ${month.exists ? 'text-gray-400 line-through' : ''}`}
                    >
                      {ltx(month.label)}
                      {month.exists && <span className="ml-1 text-xs text-gray-400">{lt('(exists)')}</span>}
                    </label>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setIsCopyDialogOpen(false)}>
                {lt('Cancel')}
              </Button>
              <Button
                onClick={handleCopyAccrual}
                disabled={copySelectedMonths.size === 0 || isCopying}
              >
                {isCopying ? lt('Copying...') : lt('Copy to {v0} month(s)', { v0: copySelectedMonths.size })}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>

    </>
  );
}

