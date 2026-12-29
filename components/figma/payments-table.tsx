'use client';
/* eslint-disable react-hooks/exhaustive-deps */

import React, { useState, useMemo, useEffect, useRef } from 'react';
import { 
  Search, 
  Plus, 
  Edit2, 
  Check, 
  X, 
  ArrowUpDown, 
  ArrowUp, 
  ArrowDown,
  Settings,
  Eye,
  EyeOff,
  ChevronLeft,
  ChevronRight,
  Download,
} from 'lucide-react';
  import { ColumnFilterPopover } from './shared/column-filter-popover';
  import { ClearFiltersButton } from './shared/clear-filters-button';
import { useTableFilters } from './shared/use-table-filters';
import type { ColumnFormat } from './shared/table-filters';
import { RequiredInsiderBadge } from './shared/required-insider-badge';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Badge } from './ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from './ui/dialog';
import { Label } from './ui/label';
import { Switch } from './ui/switch';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { Checkbox } from './ui/checkbox';
import { Combobox } from '@/components/ui/combobox';
import { exportRowsToXlsx } from '@/lib/export-xlsx';
import { PaymentAttachments } from './payment-attachments';
import { ColumnName, T, lt, plS } from '@/lib/i18n/client';
import { savePaymentRequest } from '@/components/payment-phone-prompt';

export type Payment = {
  id: number;
  projectUuid: string;
  counteragentUuid: string;
  financialCodeUuid: string;
  jobUuid: string;
  incomeTax: boolean;
  currencyUuid: string;
  accrualSource: string | null;
  label?: string | null;
  paymentId: string;
  recordUuid: string;
  isActive: boolean;
  isProjectDerived?: boolean;
  isRecurring?: boolean;
  createdAt: string;
  updatedAt: string;
  projectIndex: string | null;
  counteragentName: string | null;
  financialCodeValidation: string | null;
  jobName: string | null;
  jobIdentifier: string | null;
  currencyCode: string | null;
  insiderUuid?: string | null;
  insiderName?: string | null;
};

type ColumnKey = keyof Payment;

type ColumnConfig = {
  key: ColumnKey;
  label: string;
  width: number;
  visible: boolean;
  sortable: boolean;
  filterable: boolean;
  format?: ColumnFormat;
  responsive?: 'sm' | 'md' | 'lg' | 'xl';
};

const defaultColumns: ColumnConfig[] = [
  { key: 'id', label: 'ID', width: 80, visible: false, sortable: true, filterable: true },
  { key: 'paymentId', label: 'Payment ID', width: 300, visible: true, sortable: true, filterable: true },
  { key: 'label', label: 'Label', width: 220, visible: true, sortable: true, filterable: true },
  { key: 'recordUuid', label: 'Record UUID', width: 150, visible: true, sortable: true, filterable: true },
  { key: 'projectIndex', label: 'Project', width: 400, visible: true, sortable: true, filterable: true },
  { key: 'counteragentName', label: 'Counteragent', width: 250, visible: true, sortable: true, filterable: true },
  { key: 'insiderName', label: 'Insider', width: 180, visible: true, sortable: false, filterable: false },
  { key: 'financialCodeValidation', label: 'Financial Code', width: 200, visible: true, sortable: true, filterable: true },
  { key: 'jobName', label: 'Job', width: 200, visible: true, sortable: true, filterable: true },
  { key: 'incomeTax', label: 'Income Tax', width: 100, visible: true, sortable: true, filterable: true },
  { key: 'currencyCode', label: 'Currency', width: 100, visible: true, sortable: true, filterable: true },
  { key: 'projectUuid', label: 'Project UUID', width: 200, visible: false, sortable: true, filterable: true, responsive: 'xl' },
  { key: 'counteragentUuid', label: 'Counteragent UUID', width: 200, visible: false, sortable: true, filterable: true, responsive: 'xl' },
  { key: 'financialCodeUuid', label: 'Financial Code UUID', width: 200, visible: false, sortable: true, filterable: true, responsive: 'xl' },
  { key: 'jobUuid', label: 'Job UUID', width: 200, visible: false, sortable: true, filterable: true, responsive: 'xl' },
  { key: 'currencyUuid', label: 'Currency UUID', width: 200, visible: false, sortable: true, filterable: true, responsive: 'xl' },
  { key: 'jobIdentifier', label: 'Job Identifier', width: 200, visible: false, sortable: true, filterable: true },
  { key: 'isActive', label: 'Status', width: 100, visible: true, sortable: true, filterable: true },
  { key: 'isProjectDerived', label: 'Auto', width: 90, visible: true, sortable: true, filterable: true },
  { key: 'isRecurring', label: 'Recurring', width: 100, visible: true, sortable: true, filterable: true },
  { key: 'createdAt', label: 'Created', width: 140, visible: false, sortable: true, filterable: true, format: 'date' },
  { key: 'updatedAt', label: 'Updated', width: 140, visible: false, sortable: true, filterable: true, format: 'date' },
];

export function PaymentsTable() {
  const [payments, setPayments] = useState<Payment[]>([]);
  const [attachmentCounts, setAttachmentCounts] = useState<Record<string, number>>({});
  const [projectFileCounts, setProjectFileCounts] = useState<Record<string, number>>({});
  const [projects, setProjects] = useState<Array<{ projectUuid: string; projectIndex: string; projectName: string }>>([]);
  const [counteragents, setCounteragents] = useState<Array<{ counteragentUuid: string; name: string; identificationNumber: string; entityType: string }>>([]);
  const [financialCodes, setFinancialCodes] = useState<Array<{ uuid: string; validation: string; code: string }>>([]);
  const [jobs, setJobs] = useState<Array<{ jobUuid: string; jobIndex: string; jobName: string }>>([]);
  const [filteredJobs, setFilteredJobs] = useState<Array<{ jobUuid: string; jobIndex: string; jobName: string; jobDisplay?: string }>>([]);
  const [currencies, setCurrencies] = useState<Array<{ uuid: string; code: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [columnConfig, setColumnConfig] = useState<ColumnConfig[]>(defaultColumns);
  const [isInitialized, setIsInitialized] = useState(false);
  const pageSizeOptions = [50, 100, 200, 500, 1000];

  const {
    filters,
    searchTerm,
    setSearchTerm,
    sortColumn,
    sortDirection,
    setSortColumn,
    setSortDirection,
    currentPage,
    setCurrentPage,
    pageSize,
    setPageSize,
    sortedData,
    paginatedData,
    totalPages,
    getColumnValues,
    handleSort,
    handleFilterChange,
    clearFilters,
    activeFilterCount,
  } = useTableFilters<Payment, ColumnKey>({
    data: payments,
    columns: columnConfig,
    defaultSortColumn: 'createdAt',
    defaultSortDirection: 'desc',
    pageSize: 100,
  });
  
  // Column dragging and resizing states
  const [isResizing, setIsResizing] = useState<{ column: ColumnKey; startX: number; startWidth: number; element: HTMLElement } | null>(null);
  const [draggedColumn, setDraggedColumn] = useState<ColumnKey | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<ColumnKey | null>(null);

  // Form states
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [selectedProjectUuid, setSelectedProjectUuid] = useState('');
  const [selectedCounteragentUuid, setSelectedCounteragentUuid] = useState('');
  const [selectedFinancialCodeUuid, setSelectedFinancialCodeUuid] = useState('');
  const [selectedJobUuid, setSelectedJobUuid] = useState('');
  const [selectedIncomeTax, setSelectedIncomeTax] = useState(false);
  const [selectedIsRecurring, setSelectedIsRecurring] = useState(false);
  const [selectedCurrencyUuid, setSelectedCurrencyUuid] = useState('');
  const [selectedLabel, setSelectedLabel] = useState('');
  const [selectedInsiderUuid, setSelectedInsiderUuid] = useState('');

  // Edit dialog state
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editingPayment, setEditingPayment] = useState<Payment | null>(null);
  const [editCounteragentUuid, setEditCounteragentUuid] = useState('');
  const [editFinancialCodeUuid, setEditFinancialCodeUuid] = useState('');
  const [editCurrencyUuid, setEditCurrencyUuid] = useState('');
  const [editProjectUuid, setEditProjectUuid] = useState('');
  const [editJobUuid, setEditJobUuid] = useState('');
  const [editIncomeTax, setEditIncomeTax] = useState(false);
  const [editIsRecurring, setEditIsRecurring] = useState(false);
  const [editPaymentId, setEditPaymentId] = useState('');
  const [editAccrualSource, setEditAccrualSource] = useState('');
  const [editIsActive, setEditIsActive] = useState(true);
  const [editLabel, setEditLabel] = useState('');
  const [editInsiderUuid, setEditInsiderUuid] = useState('');
  const [editFilteredJobs, setEditFilteredJobs] = useState<Array<{ jobUuid: string; jobIndex: string; jobName: string; jobDisplay?: string }>>([]);
  const [insidersList, setInsidersList] = useState<Array<{ insiderUuid: string; insiderName: string }>>([]);
  const [selectedInsiderUuids, setSelectedInsiderUuids] = useState<string[]>([]);

  const isInsiderFixed = selectedInsiderUuids.length === 1;

  const fixedInsider = useMemo(() => {
    if (!isInsiderFixed) return null;
    const fixedUuid = selectedInsiderUuids[0];
    return insidersList.find((insider) => insider.insiderUuid === fixedUuid) ?? null;
  }, [isInsiderFixed, insidersList, selectedInsiderUuids]);

  const insiderOptions = useMemo(
    () => insidersList.map((i) => ({ value: i.insiderUuid, label: i.insiderName, keywords: i.insiderName })),
    [insidersList]
  );

  // Payment options state (for matching existing payments)
  const [paymentOptions, setPaymentOptions] = useState<Array<{ paymentId: string; projectUuid: string; jobUuid: string; financialCodeUuid: string; currencyUuid: string; projectName: string; jobName: string; jobDisplay: string; currencyCode: string; financialCodeValidation: string }>>([]);
  const [selectedPaymentId, setSelectedPaymentId] = useState('');
  const [paymentDisplayValues, setPaymentDisplayValues] = useState<{
    projectLabel: string;
    jobLabel: string;
    financialCodeLabel: string;
    currencyLabel: string;
  }>({ projectLabel: '', jobLabel: '', financialCodeLabel: '', currencyLabel: '' });

  // Duplicate checking state
  const [duplicateCount, setDuplicateCount] = useState(0);
  const [checkingDuplicates, setCheckingDuplicates] = useState(false);
  const [duplicatePaymentIds, setDuplicatePaymentIds] = useState<string[]>([]);

  // Load saved column configuration after hydration
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    const versionKey = 'paymentsTableColumnsVersion';
    const currentVersion = '4';
    const savedVersion = localStorage.getItem(versionKey);
    if (savedVersion !== currentVersion) {
      localStorage.setItem('paymentsTableColumns', JSON.stringify(defaultColumns));
      localStorage.setItem(versionKey, currentVersion);
      setColumnConfig(defaultColumns);
      setIsInitialized(true);
      return;
    }

    const saved = localStorage.getItem('paymentsTableColumns');
    if (saved) {
      try {
        const savedColumns = JSON.parse(saved) as ColumnConfig[];
        const defaultColumnsMap = new Map(defaultColumns.map(col => [col.key, col]));
        const validSavedColumns = savedColumns.filter(savedCol => defaultColumnsMap.has(savedCol.key));
        const updatedSavedColumns = validSavedColumns.map(savedCol => {
          const defaultCol = defaultColumnsMap.get(savedCol.key);
          if (defaultCol) {
            return { ...defaultCol, visible: savedCol.visible, width: savedCol.width };
          }
          return savedCol;
        });
        const savedKeys = new Set(validSavedColumns.map(col => col.key));
        const newColumns = defaultColumns.filter(col => !savedKeys.has(col.key));
        setColumnConfig([...updatedSavedColumns, ...newColumns]);
      } catch (e) {
        console.error('Failed to parse saved columns:', e);
        setColumnConfig(defaultColumns);
      }
    }
    setIsInitialized(true);
  }, []);

  // Save column configuration to localStorage whenever it changes
  useEffect(() => {
    if (isInitialized && typeof window !== 'undefined') {
      localStorage.setItem('paymentsTableColumns', JSON.stringify(columnConfig));
    }
  }, [columnConfig, isInitialized]);

  useEffect(() => {
    const loadInitialData = async () => {
      await fetchPayments();
      await fetchInsiderSelection();

      // Stage secondary dictionaries to reduce mount-time connection spikes.
      await fetchProjects();
      await fetchCounteragents();
      await fetchFinancialCodes();
      await fetchJobs();
      await fetchCurrencies();
    };

    void loadInitialData();
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const paymentIdParam = params.get('paymentId');
    if (paymentIdParam && paymentIdParam.trim()) {
      setSearchTerm(paymentIdParam.trim());
    }
  }, []);

  useEffect(() => {
    if (!isInsiderFixed || !fixedInsider?.insiderUuid) return;
    setSelectedInsiderUuid(fixedInsider.insiderUuid);
    setEditInsiderUuid(fixedInsider.insiderUuid);
  }, [isInsiderFixed, fixedInsider?.insiderUuid]);

  // Fetch jobs when project changes
  useEffect(() => {
    const fetchProjectJobs = async () => {
      if (selectedProjectUuid) {
        try {
          const response = await fetch(`/api/jobs?projectUuid=${selectedProjectUuid}`);
          if (!response.ok) throw new Error('Failed to fetch project jobs');
          const data = await response.json();
          setFilteredJobs(data);
        } catch (error) {
          console.error('Error fetching project jobs:', error);
          setFilteredJobs([]);
        }
      } else {
        setFilteredJobs([]);
        setSelectedJobUuid('');
      }
    };
    fetchProjectJobs();
  }, [selectedProjectUuid]);

  useEffect(() => {
    const fetchEditProjectJobs = async () => {
      if (editProjectUuid) {
        try {
          const response = await fetch(`/api/jobs?projectUuid=${editProjectUuid}`);
          if (!response.ok) throw new Error('Failed to fetch project jobs');
          const data = await response.json();
          setEditFilteredJobs(data);
        } catch (error) {
          console.error('Error fetching edit project jobs:', error);
          setEditFilteredJobs([]);
        }
      } else {
        setEditFilteredJobs([]);
        setEditJobUuid('');
      }
    };
    fetchEditProjectJobs();
  }, [editProjectUuid]);

  // Fetch payment options when counteragent changes
  // Fetch all payment options for the selected counteragent
  useEffect(() => {
    if (selectedCounteragentUuid) {
      fetchPaymentOptions(selectedCounteragentUuid);
    } else {
      setPaymentOptions([]);
      setSelectedPaymentId('');
    }
  }, [selectedCounteragentUuid]);

  // Filter payment options based on ALL selected fields
  const filteredPaymentOptions = useMemo(() => {
    if (!selectedCounteragentUuid) return [];
    
    return paymentOptions.filter(opt => {
      // Filter by project if selected
      if (selectedProjectUuid && opt.projectUuid !== selectedProjectUuid) return false;
      
      // Filter by financial code if selected
      if (selectedFinancialCodeUuid && opt.financialCodeUuid !== selectedFinancialCodeUuid) return false;
      
      // Filter by job if selected (handle null case)
      if (selectedJobUuid) {
        if (opt.jobUuid !== selectedJobUuid) return false;
      }
      
      // Filter by currency if selected
      if (selectedCurrencyUuid && opt.currencyUuid !== selectedCurrencyUuid) return false;
      
      return true;
    });
  }, [paymentOptions, selectedProjectUuid, selectedCounteragentUuid, selectedFinancialCodeUuid, selectedJobUuid, selectedCurrencyUuid]);

  // Check for duplicate payments when relevant fields change
  // Mandatory fields: counteragent, financial code, currency
  // Optional fields: project, job, income tax
  useEffect(() => {
    const checkDuplicates = async () => {
      // Only check if we have ALL mandatory fields and no payment ID is selected
      if (!selectedCounteragentUuid || !selectedFinancialCodeUuid || !selectedCurrencyUuid || selectedPaymentId) {
        setDuplicateCount(0);
        setDuplicatePaymentIds([]);
        return;
      }

      setCheckingDuplicates(true);
      try {
        const response = await fetch('/api/payments/check-duplicates', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectUuid: selectedProjectUuid || null,
            counteragentUuid: selectedCounteragentUuid,
            financialCodeUuid: selectedFinancialCodeUuid,
            jobUuid: selectedJobUuid || null,
            currencyUuid: selectedCurrencyUuid,
            incomeTax: selectedIncomeTax,
          }),
        });

        if (response.ok) {
          const data = await response.json();
          setDuplicateCount(data.count);
          setDuplicatePaymentIds(data.matches.map((m: any) => m.paymentId));
        }
      } catch (error) {
        console.error('Error checking duplicates:', error);
      } finally {
        setCheckingDuplicates(false);
      }
    };

    checkDuplicates();
  }, [selectedProjectUuid, selectedCounteragentUuid, selectedFinancialCodeUuid, selectedJobUuid, selectedCurrencyUuid, selectedIncomeTax, selectedPaymentId]);

  const normalizePayment = (payment: any): Payment => ({
    id: Number(payment.id),
    projectUuid: payment.project_uuid || payment.projectUuid || '',
    counteragentUuid: payment.counteragent_uuid || payment.counteragentUuid || '',
    financialCodeUuid: payment.financial_code_uuid || payment.financialCodeUuid || '',
    jobUuid: payment.job_uuid || payment.jobUuid || '',
    incomeTax: Boolean(payment.incomeTax ?? payment.income_tax ?? false),
    currencyUuid: payment.currency_uuid || payment.currencyUuid || '',
    accrualSource: payment.accrualSource ?? payment.accrual_source ?? null,
    label: payment.label ?? null,
    paymentId: payment.paymentId || payment.payment_id || '',
    recordUuid: payment.recordUuid || payment.record_uuid || '',
    isActive: Boolean(payment.isActive ?? payment.is_active ?? true),
    isProjectDerived: Boolean(payment.isProjectDerived ?? payment.is_project_derived ?? false),
    isRecurring: Boolean(payment.isRecurring ?? payment.is_recurring ?? false),
    createdAt: payment.createdAt || payment.created_at || null,
    updatedAt: payment.updatedAt || payment.updated_at || null,
    projectIndex: payment.projectIndex || payment.project_index || null,
    counteragentName: payment.counteragentName || payment.counteragent_name || null,
    financialCodeValidation: payment.financialCodeValidation || payment.financial_code_validation || null,
    jobName: payment.jobName || payment.job_name || null,
    jobIdentifier: payment.jobIdentifier || payment.job_identifier || null,
    currencyCode: payment.currencyCode || payment.currency_code || null,
    insiderUuid: payment.insider_uuid || payment.insiderUuid || null,
    insiderName: payment.insiderName || payment.insider_name || null,
  });

  const fetchInsiderSelection = async () => {
    try {
      const response = await fetch('/api/insider-selection', { cache: 'no-store' });
      if (!response.ok) throw new Error('Failed to fetch insider selection');
      const data = await response.json();

      const selectedUuids = Array.isArray(data?.selectedUuids) ? data.selectedUuids : [];
      const selectedInsiders = Array.isArray(data?.selectedInsiders) ? data.selectedInsiders : [];
      const options = Array.isArray(data?.options) ? data.options : [];
      const availableInsidersRaw = selectedInsiders.length > 0 ? selectedInsiders : options;
      const availableInsiders = availableInsidersRaw.map((option: any) => ({
        insiderUuid: option.insiderUuid,
        insiderName: option.insiderName,
      }));

      setSelectedInsiderUuids(selectedUuids);
      setInsidersList(availableInsiders);

      if (selectedUuids.length === 1) {
        setSelectedInsiderUuid(selectedUuids[0]);
        setEditInsiderUuid(selectedUuids[0]);
      } else if (selectedUuids.length > 1) {
        setSelectedInsiderUuid((prev) => prev || selectedUuids[0]);
        setEditInsiderUuid((prev) => prev || selectedUuids[0]);
      } else if (availableInsiders.length > 0) {
        setSelectedInsiderUuid((prev) => prev || availableInsiders[0].insiderUuid);
        setEditInsiderUuid((prev) => prev || availableInsiders[0].insiderUuid);
      }
    } catch (error) {
      console.error('Error fetching insider selection:', error);
    }
  };

  const fetchPayments = async () => {
    try {
      setLoading(true);
      const response = await fetch('/api/payments');
      if (!response.ok) throw new Error('Failed to fetch payments');
      const data = await response.json();
      const normalized: Payment[] = Array.isArray(data)
        ? data.map(normalizePayment)
        : [];
      setPayments(normalized);
    } catch (error) {
      console.error('Error fetching payments:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const paymentIds = Array.from(new Set(payments.map((payment) => payment.paymentId).filter(Boolean)));
    if (paymentIds.length === 0) {
      setAttachmentCounts({});
      return;
    }

    let cancelled = false;

    const fetchCounts = async () => {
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
          // Merge new counts so stale values stay visible during re-fetches
          setAttachmentCounts((prev) => ({ ...prev, ...(result.counts || {}) }));
          setProjectFileCounts((prev) => ({ ...prev, ...(result.projectCounts || {}) }));
        }
      } catch (error) {
        console.error('Error fetching payment attachment counts:', error);
        // Do not reset counts on error — keep last known values
      }
    };

    void fetchCounts();

    return () => {
      cancelled = true;
    };
  }, [payments]);

  const fetchProjects = async () => {
    try {
      const response = await fetch('/api/projects');
      if (!response.ok) throw new Error('Failed to fetch projects');
      const data = await response.json();
      // Map the API response to our format
      const formattedProjects = data.map((p: any) => ({
        projectUuid: p.project_uuid,
        projectIndex: p.project_index,
        projectName: p.project_name
      }));
      setProjects(formattedProjects);
    } catch (error) {
      console.error('Error fetching projects:', error);
    }
  };

  const fetchCounteragents = async () => {
    try {
      const response = await fetch('/api/counteragents');
      if (!response.ok) throw new Error('Failed to fetch counteragents');
      const data = await response.json();
      // Map to include full display format
      const formattedCounteragents = data.map((ca: any) => ({
        counteragentUuid: ca.counteragent_uuid,
        name: ca.name,
        identificationNumber: ca.identification_number || '',
        entityType: ca.entity_type || ''
      }));
      setCounteragents(formattedCounteragents);
    } catch (error) {
      console.error('Error fetching counteragents:', error);
    }
  };

  const fetchFinancialCodes = async () => {
    try {
      const response = await fetch('/api/financial-codes?leafOnly=true');
      if (!response.ok) throw new Error('Failed to fetch financial codes');
      const data = await response.json();
      // Map to include both validation and code
      const formattedCodes = data.map((fc: any) => ({
        uuid: fc.uuid,
        validation: fc.validation || fc.name,
        code: fc.code
      }));
      setFinancialCodes(formattedCodes);
    } catch (error) {
      console.error('Error fetching financial codes:', error);
    }
  };

  const fetchJobs = async () => {
    try {
      const response = await fetch('/api/jobs');
      if (!response.ok) throw new Error('Failed to fetch jobs');
      const data = await response.json();
      // Map to our format
      const formattedJobs = data.map((job: any) => ({
        jobUuid: job.jobUuid,
        jobIndex: job.jobIndex,
        jobName: job.jobName
      }));
      setJobs(formattedJobs);
    } catch (error) {
      console.error('Error fetching jobs:', error);
    }
  };

  const fetchCurrencies = async () => {
    try {
      const response = await fetch('/api/currencies');
      if (!response.ok) throw new Error('Failed to fetch currencies');
      const result = await response.json();
      // API returns { data: [...] }, not direct array
      const currenciesArray = result.data || result;
      if (!Array.isArray(currenciesArray)) {
        throw new Error('Invalid currencies data format');
      }
      const currencyData = currenciesArray.map((c: any) => ({ 
        uuid: c.uuid, 
        code: c.code, 
        name: c.name 
      }));
      console.log(`✅ Loaded ${currencyData.length} currencies:`, currencyData);
      setCurrencies(currencyData);
    } catch (error) {
      console.error('❌ Failed to fetch currencies:', error);
      setCurrencies([]);
    }
  };

  const fetchPaymentOptions = async (counteragentUuid: string) => {
    if (!counteragentUuid) {
      setPaymentOptions([]);
      return;
    }

    try {
      const response = await fetch(`/api/payments/${counteragentUuid}/payment-options`);
      if (!response.ok) {
        console.error('Failed to fetch payment options');
        setPaymentOptions([]);
        return;
      }
      const data = await response.json();
      setPaymentOptions(data.payments || []);
    } catch (error) {
      console.error('Error fetching payment options:', error);
      setPaymentOptions([]);
    }
  };

  // Handle payment ID selection in add dialog
  const handlePaymentIdChange = (paymentId: string) => {
    setSelectedPaymentId(paymentId);
    
    if (paymentId) {
      const selectedPayment = paymentOptions.find(p => p.paymentId === paymentId);
      if (selectedPayment) {
        setSelectedProjectUuid(selectedPayment.projectUuid || '');
        setSelectedJobUuid(selectedPayment.jobUuid || '');
        setSelectedFinancialCodeUuid(selectedPayment.financialCodeUuid || '');
        setSelectedCurrencyUuid(selectedPayment.currencyUuid || '');
        
        setPaymentDisplayValues({
          projectLabel: selectedPayment.projectName || '',
          jobLabel: selectedPayment.jobDisplay || selectedPayment.jobName || '',
          financialCodeLabel: selectedPayment.financialCodeValidation || '',
          currencyLabel: selectedPayment.currencyCode || '',
        });
      }
    } else {
      // Clear display values when payment is cleared
      setPaymentDisplayValues({
        projectLabel: '',
        jobLabel: '',
        financialCodeLabel: '',
        currencyLabel: '',
      });
    }
  };

  // Custom filter function for exact regex matching in dropdowns
  const regexFilter = (value: string, search: string) => {
    if (!search) return 1;
    try {
      const regex = new RegExp(search, 'i');
      return regex.test(value) ? 1 : 0;
    } catch {
      // If regex is invalid, fall back to exact substring match
      return value.toLowerCase().includes(search.toLowerCase()) ? 1 : 0;
    }
  };

  const handleAddPayment = async () => {
    // Validate mandatory fields only - with specific error messages
    const missingFields: string[] = [];
    if (!selectedCounteragentUuid) missingFields.push('Counteragent');
    if (!selectedFinancialCodeUuid) missingFields.push('Financial Code');
    if (!selectedCurrencyUuid) missingFields.push('Currency');
    
    if (missingFields.length > 0) {
      alert(lt('Missing required fields: {v0}\n\nDebug info:\n- Counteragent UUID: {v1}\n- Financial Code UUID: {v2}\n- Currency UUID: {v3}', { v0: missingFields.join(', '), v1: selectedCounteragentUuid || 'MISSING', v2: selectedFinancialCodeUuid || 'MISSING', v3: selectedCurrencyUuid || 'MISSING' }));
      return;
    }

    // Prevent creating duplicate if matches exist and no payment ID selected
    if (duplicateCount > 0 && !selectedPaymentId) {
      alert(lt('Cannot create duplicate payment. {v0} matching payment(s) already exist with these exact parameters. Please select one of the existing payments from the Payment ID dropdown.', { v0: duplicateCount }));
      return;
    }

    try {
      const response = await savePaymentRequest('/api/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          insiderUuid: selectedInsiderUuid || null,
          insider_uuid: selectedInsiderUuid || null,
          projectUuid: selectedProjectUuid,
          counteragentUuid: selectedCounteragentUuid,
          financialCodeUuid: selectedFinancialCodeUuid,
          jobUuid: selectedJobUuid || null,
          incomeTax: selectedIncomeTax,
          currencyUuid: selectedCurrencyUuid,
          paymentId: selectedPaymentId || undefined,
          label: selectedLabel || null,
          isRecurring: selectedIsRecurring,
        }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to create payment');
      }

      const result = await response.json();
      const newPayment = result.data;

      // Create properly typed Payment object with enriched data
      const enrichedPayment: Payment = {
        id: Number(newPayment.id),
        projectUuid: newPayment.project_uuid || '',
        counteragentUuid: newPayment.counteragent_uuid,
        financialCodeUuid: newPayment.financial_code_uuid,
        jobUuid: newPayment.job_uuid || '',
        incomeTax: newPayment.income_tax,
        currencyUuid: newPayment.currency_uuid,
        accrualSource: newPayment.accrual_source ?? null,
        label: newPayment.label ?? null,
        paymentId: newPayment.payment_id || '',
        recordUuid: newPayment.record_uuid || '',
        isActive: newPayment.is_active !== false,
        createdAt: newPayment.created_at || new Date().toISOString(),
        updatedAt: newPayment.updated_at || new Date().toISOString(),
        // Add related labels from current selections
        projectIndex: projects.find(p => p.projectUuid === newPayment.project_uuid)?.projectIndex || null,
        counteragentName: counteragents.find(c => c.counteragentUuid === newPayment.counteragent_uuid)?.name || null,
        financialCodeValidation: financialCodes.find(fc => fc.uuid === newPayment.financial_code_uuid)?.validation || null,
        jobName: jobs.find(j => j.jobUuid === newPayment.job_uuid)?.jobName || null,
        jobIdentifier: newPayment.job_uuid || null,
        currencyCode: currencies.find(c => c.uuid === newPayment.currency_uuid)?.code || null,
        insiderUuid: newPayment.insider_uuid || null,
      };

      // Insert new payment at the top of the list
      setPayments(prev => [enrichedPayment, ...prev]);

      setIsDialogOpen(false);
      resetForm();
    } catch (error: any) {
      console.error('Error adding payment:', error);
      alert(error.message || lt('Failed to add payment'));
    }
  };

  const handleOpenEditDialog = async (payment: Payment) => {
    setEditingPayment(payment);
    setEditCounteragentUuid(payment.counteragentUuid || '');
    setEditFinancialCodeUuid(payment.financialCodeUuid || '');
    setEditCurrencyUuid(payment.currencyUuid || '');
    setEditProjectUuid(payment.projectUuid || '');
    setEditJobUuid(payment.jobUuid || '');
    setEditIncomeTax(Boolean(payment.incomeTax));
    setEditIsRecurring(Boolean(payment.isRecurring));
    setEditPaymentId(payment.paymentId || '');
    setEditLabel(payment.label || '');
    setEditAccrualSource(payment.accrualSource || '');
    setEditInsiderUuid(
      isInsiderFixed
        ? (fixedInsider?.insiderUuid || '')
        : (payment.insiderUuid || fixedInsider?.insiderUuid || insidersList[0]?.insiderUuid || '')
    );
    setEditIsActive(Boolean(payment.isActive));
    
    fetchCounteragents();
    fetchFinancialCodes();
    fetchCurrencies();
    fetchProjects();
    setEditDialogOpen(true);
  };

  const handleSavePaymentEdit = async () => {
    if (!editingPayment) return;

    const missingFields: string[] = [];
    if (!editCounteragentUuid) missingFields.push('Counteragent');
    if (!editFinancialCodeUuid) missingFields.push('Financial Code');
    if (!editCurrencyUuid) missingFields.push('Currency');

    if (missingFields.length > 0) {
      alert(lt('Missing required fields: {v0}', { v0: missingFields.join(', ') }));
      return;
    }

    try {
      const duplicateResponse = await fetch('/api/payments/check-duplicates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          insiderUuid: editInsiderUuid || null,
          insider_uuid: editInsiderUuid || null,
          projectUuid: editProjectUuid || null,
          counteragentUuid: editCounteragentUuid,
          financialCodeUuid: editFinancialCodeUuid,
          jobUuid: editJobUuid || null,
          currencyUuid: editCurrencyUuid,
          incomeTax: editIncomeTax,
          excludeId: editingPayment.id,
        }),
      });

      if (!duplicateResponse.ok) {
        throw new Error('Failed to check duplicates');
      }

      const duplicateData = await duplicateResponse.json();
      if (duplicateData?.count > 0) {
        const existingIds = (duplicateData.matches || []).map((m: any) => m.payment_id || m.paymentId).filter(Boolean);
        alert(
          lt('Duplicate payment exists with the same fields.\n\nExisting Payment ID(s): {v0}', { v0: existingIds.join(', ') || 'Unknown' })
        );
        return;
      }

      const response = await savePaymentRequest(`/api/payments?id=${editingPayment.id}`, {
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
          accrualSource: editAccrualSource || null,
          label: editLabel || null,
          isActive: editIsActive,
          isRecurring: editIsRecurring,
        }),
      });

      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        if (response.status === 409 && error?.code === 'PAYMENT_HAS_LEDGER_ACTIVITY') {
          alert(error?.error || lt('This payment cannot be set inactive because it has accrual/order entries in Payments Ledger.'));
          return;
        }
        throw new Error(error?.error || 'Failed to update payment');
      }
      await fetchPayments();
      setEditDialogOpen(false);
    } catch (error) {
      console.error('Error updating payment:', error);
      alert(error instanceof Error ? error.message : lt('Failed to update payment'));
    }
  };

  const resetForm = () => {
    setSelectedProjectUuid('');
    setSelectedCounteragentUuid('');
    setSelectedFinancialCodeUuid('');
    setSelectedJobUuid('');
    setSelectedIncomeTax(false);
    setSelectedIsRecurring(false);
    setSelectedCurrencyUuid('');
    setSelectedLabel('');
    setSelectedInsiderUuid(fixedInsider?.insiderUuid || insidersList[0]?.insiderUuid || '');
    setSelectedPaymentId('');
    setPaymentOptions([]);
    setPaymentDisplayValues({ projectLabel: '', jobLabel: '', financialCodeLabel: '', currencyLabel: '' });
    setDuplicateCount(0);
    setDuplicatePaymentIds([]);
  };

  // Mouse events for column resizing
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizing) return;
      
      const deltaX = e.clientX - isResizing.startX;
      const newWidth = Math.max(60, isResizing.startWidth + deltaX);
      
      // Update DOM directly without triggering re-render
      isResizing.element.style.width = `${newWidth}px`;
      isResizing.element.style.minWidth = `${newWidth}px`;
      isResizing.element.style.maxWidth = `${newWidth}px`;
    };

    const handleMouseUp = () => {
      if (!isResizing) return;
      
      const finalWidth = parseInt(isResizing.element.style.width);
      setColumnConfig(prev =>
        prev.map(col =>
          col.key === isResizing.column ? { ...col, width: finalWidth } : col
        )
      );
      
      setIsResizing(null);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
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

  // Column reordering handlers
  const handleDragStart = (e: React.DragEvent, columnKey: ColumnKey) => {
    setDraggedColumn(columnKey);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent, columnKey: ColumnKey) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (draggedColumn && draggedColumn !== columnKey) {
      setDragOverColumn(columnKey);
    }
  };

  const handleDragLeave = () => {
    setDragOverColumn(null);
  };

  const handleDrop = (e: React.DragEvent, targetColumnKey: ColumnKey) => {
    e.preventDefault();
    
    if (!draggedColumn || draggedColumn === targetColumnKey) {
      setDraggedColumn(null);
      setDragOverColumn(null);
      return;
    }

    const draggedIndex = columnConfig.findIndex(col => col.key === draggedColumn);
    const targetIndex = columnConfig.findIndex(col => col.key === targetColumnKey);

    if (draggedIndex === -1 || targetIndex === -1) return;

    const newColumns = [...columnConfig];
    const [removed] = newColumns.splice(draggedIndex, 1);
    newColumns.splice(targetIndex, 0, removed);

    setColumnConfig(newColumns);
    setDraggedColumn(null);
    setDragOverColumn(null);
  };

  const handleDragEnd = () => {
    setDraggedColumn(null);
    setDragOverColumn(null);
  };

  const handleToggleColumn = (columnKey: string) => {
    setColumnConfig(prev => 
      prev.map(col => 
        col.key === columnKey ? { ...col, visible: !col.visible } : col
      )
    );
  };

  const visibleColumns = columnConfig.filter(col => col.visible);

  const handleExportXlsx = async () => {
    setIsExporting(true);
    try {
      if (sortedData.length === 0) return;
      const fileName = `payments_${new Date().toISOString().slice(0, 10)}.xlsx`;
      exportRowsToXlsx({
        rows: sortedData,
        columns: columnConfig,
        fileName,
        sheetName: 'Payments',
      });
    } catch (error) {
      console.error('Error exporting payments:', error);
    } finally {
      setIsExporting(false);
    }
  };

  if (loading) {
    return <div className="p-8 text-center">{lt('Loading payments...')}</div>;
  }

  return (
    <div className="h-screen flex flex-col bg-gray-50">
      {/* Header */}
      <div className="sticky top-0 z-20 flex-shrink-0 bg-white border-b border-gray-200 px-4 py-3 shadow-sm">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h1 className="text-lg font-semibold">{lt('Payments')}</h1>
            <RequiredInsiderBadge />
            <Badge variant="secondary">
              {sortedData.length}{' '}{lt('records')}
            </Badge>
            {totalPages > 1 && (
              <span className="text-sm text-gray-500">
                {lt('Page')}{' '}{currentPage}{' '}{lt('of')}{' '}{totalPages}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleExportXlsx}
              disabled={isExporting || sortedData.length === 0}
              className="flex items-center gap-2"
            >
              <Download className="h-4 w-4" />
              {isExporting ? lt('Exporting...') : lt('Export XLSX')}
            </Button>
            <Dialog open={isDialogOpen} onOpenChange={(open) => {
              setIsDialogOpen(open);
              if (open) {
                resetForm();
                fetchCounteragents();
                fetchFinancialCodes();
                fetchCurrencies();
                fetchProjects();
              }
            }}>
              <DialogTrigger asChild>
                <Button className="flex items-center gap-2">
                  <Plus className="h-4 w-4" />
                  {lt('Add Payment')}
                </Button>
              </DialogTrigger>
          <DialogContent className="max-w-4xl">
            <DialogHeader>
              <DialogTitle>{lt('Add New Payment')}</DialogTitle>
              <DialogDescription>
                {lt('Fill fields in order to create a payment record')}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label>{lt('Insider')}{' '}<span className="text-red-500">*</span></Label>
                <Combobox
                  value={selectedInsiderUuid}
                  onValueChange={setSelectedInsiderUuid}
                  options={insiderOptions}
                  placeholder={lt('Select insider...')}
                  searchPlaceholder={lt('Search insiders...')}
                  disabled={isInsiderFixed}
                  triggerClassName={isInsiderFixed ? 'bg-muted text-muted-foreground cursor-not-allowed' : ''}
                />
                {isInsiderFixed && fixedInsider?.insiderName && (
                  <p className="text-xs text-muted-foreground">{lt('Fixed by homepage selection:')}{' '}{fixedInsider.insiderName}</p>
                )}
              </div>

              {/* 1. Counteragent - Always active */}
              <div className="space-y-2">
                <Label>{lt('Counteragent')}{' '}<span className="text-red-500">*</span></Label>
                <Combobox
                  value={selectedCounteragentUuid}
                  onValueChange={setSelectedCounteragentUuid}
                  options={counteragents.map(ca => ({
                    value: ca.counteragentUuid,
                    label: `${ca.name}${ca.identificationNumber ? ` (ს.კ. ${ca.identificationNumber})` : ''}${ca.entityType ? ` - ${ca.entityType}` : ''}`
                  }))}
                  placeholder={lt('Select counteragent...')}
                  searchPlaceholder={lt('Search counteragents...')}
                  filter={regexFilter}
                />
              </div>

              {/* 2. Financial Code - Active after counteragent */}
              <div className="space-y-2">
                <Label className={!selectedCounteragentUuid ? 'text-muted-foreground' : ''}>
                  {lt('Financial Code')}{' '}<span className="text-red-500">*</span>
                </Label>
                {selectedCounteragentUuid ? (
                  <Combobox
                    value={selectedFinancialCodeUuid}
                    onValueChange={setSelectedFinancialCodeUuid}
                    options={financialCodes.map(fc => ({
                      value: fc.uuid,
                      label: fc.validation
                    }))}
                    placeholder={lt('Select financial code...')}
                    searchPlaceholder={lt('Search financial codes...')}
                    filter={regexFilter}
                  />
                ) : (
                  <Input value="" placeholder={lt('Select counteragent first')} disabled className="bg-muted" />
                )}
              </div>

              {/* 3. Currency - Active after financial code */}
              <div className="space-y-2">
                <Label className={!selectedFinancialCodeUuid ? 'text-muted-foreground' : ''}>
                  {lt('Currency')}{' '}<span className="text-red-500">*</span>
                  {!selectedFinancialCodeUuid && <span className="ml-2 text-xs font-normal text-amber-600">{lt('(Select financial code first)')}</span>}
                </Label>
                {selectedFinancialCodeUuid ? (
                  <Combobox
                    value={selectedCurrencyUuid}
                    onValueChange={setSelectedCurrencyUuid}
                    options={currencies.map(c => ({
                      value: c.uuid,
                      label: c.code
                    }))}
                    placeholder={currencies.length === 0 ? lt('Loading currencies...') : lt('Select currency...')}
                    searchPlaceholder={lt('Search currencies...')}
                    disabled={currencies.length === 0}
                    filter={regexFilter}
                  />
                ) : (
                  <Input value="" placeholder={lt('⚠️ Select financial code first')} disabled className="bg-muted" />
                )}
              </div>

              {/* 4. Income Tax - Active after currency (always visible as toggle) */}
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Switch 
                    checked={selectedIncomeTax} 
                    onCheckedChange={setSelectedIncomeTax}
                    id="income-tax-switch"
                    disabled={!selectedCurrencyUuid}
                  />
                  <Label 
                    htmlFor="income-tax-switch" 
                    className={`cursor-pointer ${!selectedCurrencyUuid ? 'text-muted-foreground' : ''}`}
                  >
                    {lt('Income Tax')}
                  </Label>
                </div>
              </div>

              {/* 4b. Recurring - Auto-create monthly ledger entry on the last day of each month */}
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Switch
                    checked={selectedIsRecurring}
                    onCheckedChange={setSelectedIsRecurring}
                    id="is-recurring-switch"
                    disabled={!selectedCurrencyUuid}
                  />
                  <Label
                    htmlFor="is-recurring-switch"
                    className={`cursor-pointer ${!selectedCurrencyUuid ? 'text-muted-foreground' : ''}`}
                    title={lt('On the last day of each month, auto-create a payments_ledger entry equal to the previous month\'s accrual+order total. Skipped if a recurring entry for the current month already exists.')}
                  >
                    {lt('Recurring (auto monthly ledger)')}
                  </Label>
                </div>
              </div>

              {/* 5. Project - Active after currency (optional) */}
              <div className="space-y-2">
                <Label className={!selectedCurrencyUuid ? 'text-muted-foreground' : ''}>
                  {lt('Project (Optional)')}
                </Label>
                {selectedCurrencyUuid ? (
                  <Combobox
                    value={selectedProjectUuid}
                    onValueChange={setSelectedProjectUuid}
                    options={projects.map(p => ({
                      value: p.projectUuid,
                      label: p.projectIndex || p.projectName
                    }))}
                    placeholder={lt('Select project...')}
                    searchPlaceholder={lt('Search projects...')}
                    filter={regexFilter}
                  />
                ) : (
                  <Input value="" placeholder={lt('Select currency first')} disabled className="bg-muted" />
                )}
              </div>

              {/* 6. Job - Active after project (optional) */}
              <div className="space-y-2">
                <Label className={!selectedProjectUuid ? 'text-muted-foreground' : ''}>
                  {lt('Job (Optional)')}
                </Label>
                {selectedProjectUuid ? (
                  <Combobox
                    value={selectedJobUuid}
                    onValueChange={setSelectedJobUuid}
                    options={filteredJobs.map(job => ({
                      value: job.jobUuid,
                      label: job.jobDisplay || job.jobIndex || job.jobName
                    }))}
                    placeholder={lt('Select job...')}
                    searchPlaceholder={lt('Search jobs...')}
                    filter={regexFilter}
                  />
                ) : (
                  <Input value="" placeholder={lt('Select project first')} disabled className="bg-muted" />
                )}
              </div>

              <div className="space-y-2">
                <Label>{lt('Label (Optional)')}</Label>
                <Input
                  value={selectedLabel}
                  onChange={(e) => setSelectedLabel(e.target.value)}
                  placeholder={lt('Payment label')}
                />
              </div>

              {/* Payment ID Information - Only show if no exact duplicates */}
              {selectedCounteragentUuid && duplicateCount === 0 && filteredPaymentOptions.length > 0 && (
                <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 space-y-2">
                  <div className="flex items-start gap-2">
                    <svg className="h-5 w-5 text-blue-600 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <div className="flex-1">
                      <h4 className="font-semibold text-blue-800 text-sm">{lt('Similar Payments Found')}</h4>
                      <p className="text-xs text-blue-700 mt-1">
                        <strong>{filteredPaymentOptions.length}</strong>{' '}{lt('existing payment')}{filteredPaymentOptions.length !== 1 ? plS() : ''}{' '}{lt('match some of your selections')}
                      </p>
                      <div className="mt-2">
                        <Label className="text-xs text-blue-800">{lt('You can link to an existing payment:')}</Label>
                        <Combobox
                          value={selectedPaymentId}
                          onValueChange={handlePaymentIdChange}
                          options={filteredPaymentOptions.map(opt => ({
                            value: opt.paymentId,
                            label: `${opt.paymentId} - ${opt.projectName || 'No Project'} | ${opt.jobDisplay || opt.jobName || 'No Job'} | ${opt.financialCodeValidation} | ${opt.currencyCode}`
                          }))}
                          placeholder={lt('Link to existing payment...')}
                          searchPlaceholder={lt('Search payment IDs...')}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Duplicate warning - show when exact duplicate exists */}
              {duplicateCount > 0 && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 space-y-2">
                  <div className="flex items-start gap-2">
                    <svg className="h-5 w-5 text-red-600 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                    </svg>
                    <div className="flex-1">
                      <h4 className="font-semibold text-red-800 text-sm">{lt('Cannot Create - Duplicate Exists')}</h4>
                      <p className="text-xs text-red-700 mt-1">
                        {lt('This exact combination already exists in the database.')}
                      </p>
                      {duplicatePaymentIds.length > 0 && (
                        <p className="text-xs text-red-600 mt-1 font-medium">
                          {lt('Existing Payment ID(s):')}{' '}{duplicatePaymentIds.join(', ')}
                        </p>
                      )}
                      <p className="text-xs text-red-700 mt-2">
                        {lt('Please change your field selections to create a different payment record.')}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              <Button 
                onClick={handleAddPayment} 
                className="w-full"
                disabled={duplicateCount > 0}
              >
                {duplicateCount > 0 
                  ? lt('Cannot Create - Duplicate Exists') 
                  : selectedPaymentId 
                    ? lt('Link to Existing Payment') 
                    : lt('Create Payment')
                }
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
            
            <ClearFiltersButton
              activeCount={activeFilterCount + (searchTerm.trim() ? 1 : 0)}
              onClear={() => {
                clearFilters();
                setSearchTerm('');
              }}
            />

            {/* Pagination Controls */}
            {sortedData.length > 0 && (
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
                    {pageSizeOptions.map(size => (
                      <option key={size} value={size}>{size}</option>
                    ))}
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
                  {columnConfig.map(col => (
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

      {/* Table */}
      <div className="flex-1 p-4 overflow-hidden">
        <div className="h-full overflow-auto rounded-lg border bg-white">
          <table style={{ tableLayout: 'fixed', width: '100%' }} className="border-collapse">
            <thead className="sticky top-0 z-10 bg-white">
              <tr className="border-b-2 border-gray-200">
                {visibleColumns.map(col => (
                  <th 
                    key={col.key} 
                    className={`font-semibold relative cursor-move overflow-hidden text-left px-4 py-3 text-sm ${
                      draggedColumn === col.key ? 'opacity-50' : ''
                    } ${
                      dragOverColumn === col.key ? 'border-l-4 border-blue-500' : ''
                    }`}
                    style={{ 
                      width: col.width, 
                      minWidth: col.width, 
                      maxWidth: col.width
                    }}
                    draggable={!isResizing}
                    onDragStart={(e) => handleDragStart(e, col.key)}
                    onDragOver={(e) => handleDragOver(e, col.key)}
                    onDragLeave={handleDragLeave}
                    onDrop={(e) => handleDrop(e, col.key)}
                    onDragEnd={handleDragEnd}
                  >
                    <div className="flex items-center gap-2 pr-4 overflow-hidden">
                      {col.sortable ? (
                        <button
                          onClick={() => handleSort(col.key)}
                          className="flex items-center gap-1 hover:text-gray-900 truncate"
                        >
                          <span className="truncate font-medium"><ColumnName label={col.label} /></span>
                          {sortColumn === col.key && (
                            sortDirection === 'asc' ? <ArrowUp className="h-3 w-3 flex-shrink-0" /> : <ArrowDown className="h-3 w-3 flex-shrink-0" />
                          )}
                        </button>
                      ) : (
                        <span className="truncate font-medium"><ColumnName label={col.label} /></span>
                      )}
                      {col.filterable && (
                        <ColumnFilterPopover
                          columnKey={col.key}
                          columnLabel={col.label}
                          values={getColumnValues(col.key)}
                          activeFilters={filters.get(col.key)?.mode === 'facet' ? (filters.get(col.key) as any).values : new Set()}
                          activeFilter={filters.get(col.key)}
                          onAdvancedFilterChange={(filter) => handleFilterChange(col.key, filter)}
                          onFilterChange={(values) => handleFilterChange(col.key, values.size > 0 ? { mode: 'facet', values } : null)}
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
                ))}
                <th 
                  className="sticky top-0 bg-white px-4 py-3 text-left text-sm font-semibold border-b-2 border-gray-200"
                  style={{ width: 150, minWidth: 150, maxWidth: 150 }}
                >
                  <ColumnName label="Actions" />
                </th>
              </tr>
            </thead>
            <tbody>
              {sortedData.length === 0 ? (
                <tr>
                  <td colSpan={visibleColumns.length + 1} className="text-center py-8 px-4 text-gray-500">
                    {lt('No records found')}
                  </td>
                </tr>
              ) : (
                paginatedData.map((payment, idx) => (
                  <tr key={`${payment.id}-${idx}`} className="border-b border-gray-200 hover:bg-gray-50">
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
                        <div className="truncate">
                          {col.key === 'isActive' ? (
                            <Badge variant={payment.isActive ? 'default' : 'secondary'}>
                              {payment.isActive ? lt('Active') : lt('Inactive')}
                            </Badge>
                          ) : col.key === 'isProjectDerived' ? (
                            payment.isProjectDerived ? (
                              <Badge variant="outline" className="text-blue-600 border-blue-300">{lt('Project')}</Badge>
                            ) : (
                              <span className="text-muted-foreground text-xs">{lt('Manual')}</span>
                            )
                          ) : col.key === 'incomeTax' ? (
                            <span className="text-muted-foreground">
                              {payment.incomeTax ? lt('Yes') : lt('No')}
                            </span>
                          ) : col.key === 'isRecurring' ? (
                            payment.isRecurring ? (
                              <Badge variant="outline" className="text-green-700 border-green-300">{lt('Recurring')}</Badge>
                            ) : (
                              <span className="text-muted-foreground text-xs">{lt('No')}</span>
                            )
                          ) : col.key === 'insiderName' ? (
                            (payment.insiderName || insidersList.find((i) => i.insiderUuid === payment.insiderUuid)?.insiderName || '-')
                          ) : (
                            String(payment[col.key] || '')
                          )}
                        </div>
                      </td>
                    ))}
                    <td className="px-4 py-2 text-sm" style={{ width: 150, minWidth: 150, maxWidth: 150 }}>
                      <div className="flex items-center gap-1">
                        <PaymentAttachments paymentId={payment.paymentId} initialCount={attachmentCounts[payment.paymentId] ?? 0} initialProjectCount={projectFileCounts[payment.paymentId] ?? 0} />
                        {payment.isProjectDerived ? (
                          <span className="text-xs text-muted-foreground" title={lt('Project-derived — edit via project')}>
                            {lt('Auto')}
                          </span>
                        ) : (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleOpenEditDialog(payment)}
                          >
                            <Edit2 className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Payment Dialog */}
      <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{lt('Edit Payment')}</DialogTitle>
            <DialogDescription>
              {lt('Update payment fields and save changes')}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {editingPayment && (
              <>
                <div className="space-y-2">
                  <Label>{lt('Insider')}{' '}<span className="text-red-500">*</span></Label>
                  <Combobox
                    value={editInsiderUuid}
                    onValueChange={setEditInsiderUuid}
                    options={insiderOptions}
                    placeholder={lt('Select insider...')}
                    searchPlaceholder={lt('Search insiders...')}
                    disabled={isInsiderFixed}
                    triggerClassName={isInsiderFixed ? 'bg-muted text-muted-foreground cursor-not-allowed' : ''}
                  />
                  {isInsiderFixed && fixedInsider?.insiderName && (
                    <p className="text-xs text-muted-foreground">{lt('Fixed by homepage selection:')}{' '}{fixedInsider.insiderName}</p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label>{lt('Counteragent')}{' '}<span className="text-red-500">*</span></Label>
                  <Combobox
                    value={editCounteragentUuid}
                    onValueChange={setEditCounteragentUuid}
                    options={counteragents.map(ca => ({
                      value: ca.counteragentUuid,
                      label: `${ca.name}${ca.identificationNumber ? ` (ს.კ. ${ca.identificationNumber})` : ''}${ca.entityType ? ` - ${ca.entityType}` : ''}`
                    }))}
                    placeholder={lt('Select counteragent...')}
                    searchPlaceholder={lt('Search counteragents...')}
                    filter={regexFilter}
                  />
                </div>

                <div className="space-y-2">
                  <Label>{lt('Financial Code')}{' '}<span className="text-red-500">*</span></Label>
                  <Combobox
                    value={editFinancialCodeUuid}
                    onValueChange={setEditFinancialCodeUuid}
                    options={financialCodes.map(fc => ({
                      value: fc.uuid,
                      label: fc.validation
                    }))}
                    placeholder={lt('Select financial code...')}
                    searchPlaceholder={lt('Search financial codes...')}
                    filter={regexFilter}
                  />
                </div>

                <div className="space-y-2">
                  <Label>{lt('Currency')}{' '}<span className="text-red-500">*</span></Label>
                  <Combobox
                    value={editCurrencyUuid}
                    onValueChange={setEditCurrencyUuid}
                    options={currencies.map(c => ({
                      value: c.uuid,
                      label: c.code
                    }))}
                    placeholder={currencies.length === 0 ? lt('Loading currencies...') : lt('Select currency...')}
                    searchPlaceholder={lt('Search currencies...')}
                    disabled={currencies.length === 0}
                    filter={regexFilter}
                  />
                </div>

                <div className="flex items-center space-x-2">
                  <Switch 
                    checked={editIncomeTax} 
                    onCheckedChange={setEditIncomeTax}
                    id="edit-income-tax"
                  />
                  <Label htmlFor="edit-income-tax" className="cursor-pointer font-semibold">
                    {lt('Income Tax')}
                  </Label>
                </div>

                <div className="flex items-center space-x-2">
                  <Switch
                    checked={editIsRecurring}
                    onCheckedChange={setEditIsRecurring}
                    id="edit-is-recurring"
                  />
                  <Label
                    htmlFor="edit-is-recurring"
                    className="cursor-pointer font-semibold"
                    title={lt('On the last day of each month, auto-create a payments_ledger entry equal to the previous month\'s accrual+order total. Skipped if a recurring entry for the current month already exists.')}
                  >
                    {lt('Recurring (auto monthly ledger)')}
                  </Label>
                </div>

                <div className="space-y-2">
                  <Label>{lt('Project (Optional)')}</Label>
                  <Combobox
                    value={editProjectUuid}
                    onValueChange={setEditProjectUuid}
                    options={projects.map(p => ({
                      value: p.projectUuid,
                      label: p.projectIndex || p.projectName
                    }))}
                    placeholder={lt('Select project...')}
                    searchPlaceholder={lt('Search projects...')}
                    filter={regexFilter}
                  />
                </div>

                <div className="space-y-2">
                  <Label>{lt('Job (Optional)')}</Label>
                  <Combobox
                    value={editJobUuid}
                    onValueChange={setEditJobUuid}
                    options={editFilteredJobs.map(job => ({
                      value: job.jobUuid,
                      label: job.jobDisplay || job.jobIndex || job.jobName
                    }))}
                    placeholder={editProjectUuid ? lt('Select job...') : lt('Select project first')}
                    searchPlaceholder={lt('Search jobs...')}
                    filter={regexFilter}
                    disabled={!editProjectUuid}
                  />
                </div>

                <div className="space-y-2">
                  <Label>{lt('Payment ID')}</Label>
                  <Input
                    value={editPaymentId}
                    onChange={(e) => setEditPaymentId(e.target.value)}
                    placeholder={lt('Payment ID')}
                  />
                </div>

                <div className="space-y-2">
                  <Label>{lt('Label (Optional)')}</Label>
                  <Input
                    value={editLabel}
                    onChange={(e) => setEditLabel(e.target.value)}
                    placeholder={lt('Payment label')}
                  />
                </div>

                <div className="space-y-2">
                  <Label>{lt('Accrual Source (Optional)')}</Label>
                  <Input
                    value={editAccrualSource}
                    onChange={(e) => setEditAccrualSource(e.target.value)}
                    placeholder={lt('Accrual source')}
                  />
                </div>

                <div className="flex items-center space-x-2">
                  <Switch 
                    checked={editIsActive} 
                    onCheckedChange={setEditIsActive}
                    id="edit-is-active"
                  />
                  <Label htmlFor="edit-is-active" className="cursor-pointer font-semibold">
                    {lt('Active')}
                  </Label>
                </div>
                <div className="flex gap-2 pt-4">
                  <Button 
                    onClick={handleSavePaymentEdit}
                    className="flex-1"
                  >
                    {lt('Save Changes')}
                  </Button>
                  <Button 
                    variant="outline" 
                    onClick={() => setEditDialogOpen(false)}
                    className="flex-1"
                  >
                    {lt('Cancel')}
                  </Button>
                </div>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
