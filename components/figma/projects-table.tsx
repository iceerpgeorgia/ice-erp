"use client";

import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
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
  Info,
  Download,
  User,
  Trash2,
  Briefcase,
} from 'lucide-react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Badge } from './ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from './ui/dialog';
import { Label } from './ui/label';
import { Switch } from './ui/switch';
import { Checkbox } from './ui/checkbox';
import { exportRowsToXlsx } from '@/lib/export-xlsx';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import { Combobox } from '@/components/ui/combobox';
import { MultiCombobox } from '@/components/ui/multi-combobox';
import { BundleDistributionGrid, type BundleDistributionRow } from './bundle-distribution-grid';
import { ProjectAttachments } from './project-attachments';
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
  TableRow 
} from './ui/table';
import { ColumnName, T, lt, ltx } from '@/lib/i18n/client';
import type { ProjectDocumentSuggestion } from '@/lib/projects/document-suggest';
import {
  ProjectFromDocument,
  pendingProjectDocumentProblem,
  savePendingProjectDocument,
  type PendingProjectDocument,
} from '@/components/projects/project-from-document';



export type Project = {
  id: number;
  createdAt: string;
  updatedAt: string;
  projectUuid: string;
  projectName: string;
  date: string;
  value: string | number;
  totalPayments: string | number | null;
  balance: string | number | null;
  oris1630: string | null;
  counteragentUuid: string;
  financialCodeUuid: string;
  currencyUuid: string;
  stateUuid: string;
  counteragent: string | null;
  financialCode: string | null;
  currency: string | null;
  state: string | null;
  contractNo: string | null;
  address: string | null;
  department: string | null;
  serviceState: string | null;
  isInsider: boolean;
  insiderUuid?: string | null;
  projectIndex: string | null;
  employees?: Array<{
    employeeUuid: string;
    employeeName: string;
  }>;
  insiderName?: string | null;
};

type ColumnKey = keyof Project;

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
  { key: 'createdAt', label: 'Created', width: 140, visible: false, sortable: true, filterable: true, format: 'date', responsive: 'xl' },
  { key: 'updatedAt', label: 'Updated', width: 140, visible: false, sortable: true, filterable: true, format: 'date', responsive: 'xl' },
  { key: 'projectUuid', label: 'UUID', width: 200, visible: false, sortable: true, filterable: true, responsive: 'xl' },
  { key: 'projectName', label: 'Project Name', width: 200, visible: true, sortable: true, filterable: true },
  { key: 'date', label: 'Date', width: 120, visible: true, sortable: true, filterable: true, format: 'date' },
  { key: 'value', label: 'Value', width: 120, visible: true, sortable: true, filterable: true, format: 'number' },
  { key: 'totalPayments', label: 'Total Payments', width: 140, visible: true, sortable: true, filterable: true, format: 'number' },
  { key: 'balance', label: 'Balance', width: 140, visible: true, sortable: true, filterable: true, format: 'number' },
  { key: 'oris1630', label: 'ORIS 1630', width: 120, visible: true, sortable: true, filterable: true },
  { key: 'counteragent', label: 'Counteragent', width: 200, visible: true, sortable: true, filterable: true },
  { key: 'insiderName', label: 'Insider Name', width: 180, visible: true, sortable: false, filterable: true },
  { key: 'financialCode', label: 'Financial Code', width: 150, visible: true, sortable: true, filterable: true },
  { key: 'currency', label: 'Currency', width: 100, visible: true, sortable: true, filterable: true },
  { key: 'state', label: 'State', width: 120, visible: true, sortable: true, filterable: true },
  { key: 'contractNo', label: 'Contract No', width: 150, visible: true, sortable: true, filterable: true },
  { key: 'address', label: 'Address', width: 220, visible: true, sortable: true, filterable: true },
  { key: 'department', label: 'Department', width: 140, visible: true, sortable: true, filterable: true },
  { key: 'serviceState', label: 'Service State', width: 140, visible: true, sortable: true, filterable: true },
  { key: 'projectIndex', label: 'Project Index', width: 250, visible: false, sortable: true, filterable: true, responsive: 'xl' },
  { key: 'counteragentUuid', label: 'Counteragent UUID', width: 200, visible: false, sortable: true, filterable: true, responsive: 'xl' },
  { key: 'financialCodeUuid', label: 'Financial Code UUID', width: 200, visible: false, sortable: true, filterable: true, responsive: 'xl' },
  { key: 'currencyUuid', label: 'Currency UUID', width: 200, visible: false, sortable: true, filterable: true, responsive: 'xl' },
  { key: 'stateUuid', label: 'State UUID', width: 200, visible: false, sortable: true, filterable: true, responsive: 'xl' },
  { key: 'employees', label: 'Employees', width: 200, visible: true, sortable: true, filterable: true, responsive: 'lg' }
];

const COLUMNS_STORAGE_KEY = 'projects-table-columns-v2';

function formatDateDisplay(value: unknown): string {
  if (value === null || value === undefined) return '';

  const raw = String(value).trim();
  if (!raw) return '';

  const dmy = raw.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (dmy) return `${dmy[1]}.${dmy[2]}.${dmy[3]}`;

  const ymd = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymd) return `${ymd[3]}.${ymd[2]}.${ymd[1]}`;

  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;

  const day = String(parsed.getUTCDate()).padStart(2, '0');
  const month = String(parsed.getUTCMonth() + 1).padStart(2, '0');
  const year = parsed.getUTCFullYear();
  return `${day}.${month}.${year}`;
}

function formatDateForInputValue(value: unknown): string {
  if (value === null || value === undefined) return '';

  const raw = String(value).trim();
  if (!raw) return '';

  const dmy = raw.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;

  const ymd = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymd) return `${ymd[1]}-${ymd[2]}-${ymd[3]}`;

  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return '';
  const year = parsed.getUTCFullYear();
  const month = String(parsed.getUTCMonth() + 1).padStart(2, '0');
  const day = String(parsed.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// Helper function to get responsive classes
const getResponsiveClass = (responsive?: string) => {
  switch (responsive) {
    case 'sm': return 'hidden sm:table-cell';
    case 'md': return 'hidden md:table-cell';
    case 'lg': return 'hidden lg:table-cell';
    case 'xl': return 'hidden xl:table-cell';
    default: return '';
  }
};

// Helper function to map API response to Project with proper defaults
const mapProjectData = (row: any): Project => ({
  id: row.id || row.ID,
  createdAt: row.created_at || row.createdAt || '',
  updatedAt: row.updated_at || row.updatedAt || '',
  projectUuid: row.project_uuid || row.projectUuid || '',
  projectName: row.project_name || row.projectName || '',
  date: row.date || row.DATE || '',
  value: row.value || row.VALUE || 0,
  totalPayments: row.total_payments ?? row.totalPayments ?? null,
  balance: row.balance ?? row.BALANCE ?? null,
  oris1630: row.oris_1630 || row.oris1630 || null,
  counteragentUuid: row.counteragent_uuid || row.counteragentUuid || '',
  financialCodeUuid: row.financial_code_uuid || row.financialCodeUuid || '',
  currencyUuid: row.currency_uuid || row.currencyUuid || '',
  stateUuid: row.state_uuid || row.stateUuid || '',
  counteragent: row.counteragent || row.COUNTERAGENT || null,
  isInsider: Boolean(row.is_insider ?? row.isInsider ?? row.insider ?? false),
  insiderUuid: row.insider_uuid || row.insiderUuid || null,
  financialCode: row.financial_code || row.financialCode || null,
  currency: row.currency || row.CURRENCY || null,
  state: row.state || row.STATE || null,
  contractNo: row.contract_no || row.contractNo || null,
  address: row.address || row.ADDRESS || null,
  department: row.department || row.DEPARTMENT || null,
  serviceState: row.service_state || row.serviceState || null,
  projectIndex: row.project_index || row.projectIndex || null,
  employees: row.employees || [],
  insiderName:
    (() => {
      const v = row.insider_name ?? row.insiderName ?? null;
      if (v === '-' || v === '') return null;
      return v;
    })(),
});

const SERVICE_STATE_OPTIONS = ['Active', 'Conversion', 'Others', 'Free', 'Recovery'];
const DEPARTMENT_OPTIONS = ['Batumi', 'Tbilisi'];

export function ProjectsTable({ data }: { data?: Project[] }) {
  const [projects, setProjects] = useState<Project[]>(data ?? []);
  // Dropdown data
  const [counteragentsList, setCounteragentsList] = useState<Array<{id: number, name: string, counteragentUuid: string}>>([]);
  const [financialCodesList, setFinancialCodesList] = useState<Array<{id: number, validation: string, uuid: string}>>([]);
  const [currenciesList, setCurrenciesList] = useState<Array<{id: number, code: string, uuid: string}>>([]);
  const [statesList, setStatesList] = useState<Array<{id: number, name: string, uuid: string}>>([]);
  const [employeesList, setEmployeesList] = useState<Array<{id: number, name: string, counteragentUuid: string}>>([]);
  const [insidersList, setInsidersList] = useState<Array<{ insiderUuid: string; insiderName: string }>>([]);
  const [selectedInsiderUuids, setSelectedInsiderUuids] = useState<string[]>([]);
  
  // Horizontal scroll synchronization between the table and a sticky bottom scroller
  const scrollRef = useRef<HTMLDivElement>(null);
  const bottomScrollRef = useRef<HTMLDivElement>(null);
  const [needsBottomScroller, setNeedsBottomScroller] = useState(false);
  const [scrollContentWidth, setScrollContentWidth] = useState(0);
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isAuditDialogOpen, setIsAuditDialogOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isConfirmedWarningOpen, setIsConfirmedWarningOpen] = useState(false);
  const [isBundleCleanupWarningOpen, setIsBundleCleanupWarningOpen] = useState(false);
  const [bundleCleanupData, setBundleCleanupData] = useState<{
    affectedPayments: Array<{ paymentId: string; financialCode: string }>;
    ledgerCount: number;
    bankCount: number;
  } | null>(null);
  
  // Initialize columns from localStorage or use defaults
  const [columns, setColumns] = useState<ColumnConfig[]>(() => {
    if (typeof window !== 'undefined') {
      const savedColumns = localStorage.getItem(COLUMNS_STORAGE_KEY);
      if (savedColumns) {
        try {
          const parsed = JSON.parse(savedColumns) as ColumnConfig[];
          const defaultsByKey = new Map(defaultColumns.map((col) => [col.key, col]));
          const validSaved = parsed.filter((savedCol) => defaultsByKey.has(savedCol.key));

          // Keep user preferences (visible/width) but always take latest column metadata
          // (e.g. filterable/sortable/labels) from defaults.
          const updatedSaved = validSaved.map((savedCol) => {
            const defaultCol = defaultsByKey.get(savedCol.key)!;
            return {
              ...defaultCol,
              visible: savedCol.visible,
              width: savedCol.width,
            };
          });

          const savedKeys = new Set(validSaved.map((col) => col.key));
          const newColumns = defaultColumns.filter((col) => !savedKeys.has(col.key));
          return [...updatedSaved, ...newColumns];
        } catch (error) {
          console.warn('Failed to parse saved column settings:', error);
        }
      }
    }
    return defaultColumns;
  });
  
  const [isResizing, setIsResizing] = useState<{ column: ColumnKey; startX: number; startWidth: number } | null>(null);
  const [draggedColumn, setDraggedColumn] = useState<ColumnKey | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<ColumnKey | null>(null);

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

  // For the Edit dialog: ensure the editing project's insider is in the options list
  // (so the Combobox displays it even if the counteragent is no longer marked insider=true).
  const editInsiderOptions = useMemo(() => {
    if (!editingProject?.insiderUuid) return insiderOptions;
    const exists = insiderOptions.some(opt => opt.value === editingProject.insiderUuid);
    if (exists) return insiderOptions;
    const label = editingProject.insiderName || editingProject.insiderUuid;
    return [
      { value: editingProject.insiderUuid, label, keywords: label },
      ...insiderOptions,
    ];
  }, [editingProject?.insiderUuid, editingProject?.insiderName, insiderOptions]);

  const selectedInsiderNames = useMemo(() => {
    if (insidersList.length === 0) return [] as string[];
    const selected = new Set(selectedInsiderUuids.map((uuid) => uuid.toLowerCase()));
    const source = selected.size > 0
      ? insidersList.filter((item) => selected.has(item.insiderUuid.toLowerCase()))
      : insidersList;
    return source.map((item) => item.insiderName).filter(Boolean);
  }, [insidersList, selectedInsiderUuids]);

  // Apply URL param filters on mount
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const projectUuid = params.get('projectUuid');
    const projectName = params.get('projectName');
    const projectIndex = params.get('projectIndex');

    let filterKey: ColumnKey | null = null;
    let filterValue: string | null = null;

    if (projectUuid) {
      filterKey = 'projectUuid';
      filterValue = projectUuid;
    } else if (projectIndex) {
      filterKey = 'projectIndex';
      filterValue = projectIndex;
    } else if (projectName) {
      filterKey = 'projectName';
      filterValue = projectName;
    }

    if (filterKey && filterValue) {
      handleFilterChange(filterKey, { mode: 'facet', values: new Set([filterValue]) });
      setColumns((prev) =>
        prev.map((col) =>
          col.key === filterKey && !col.visible
            ? { ...col, visible: true }
            : col
        )
      );
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  
  // Form state with validation
  const [formData, setFormData] = useState({
    projectName: '',
    date: '',
    value: '',
    oris1630: '',
    address: '',
    department: '',
    serviceState: '',
    insiderUuid: '',
    counteragentUuid: '',
    financialCodeUuid: '',
    currencyUuid: '',
    stateUuid: '',
    employees: [] as string[],
    bundleDistribution: [] as BundleDistributionRow[]
  });
  
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [isBundleFC, setIsBundleFC] = useState(false);
  const [pendingDoc, setPendingDoc] = useState<PendingProjectDocument | null>(null);
  const [docWarnings, setDocWarnings] = useState<string[]>([]);
  
  const filtersStorageKey = 'projects-table:column-filters';
  const pageSizeOptions = [50, 100, 200, 500, 1000];

  const {
    filters: columnFilters,
    searchTerm,
    sortColumn: sortField,
    sortDirection,
    currentPage,
    pageSize,
    sortedData: sortedProjects,
    paginatedData: paginatedProjects,
    totalPages,
    getColumnValues: getUniqueValues,
    setSearchTerm,
    handleSort,
    setSortColumn: setSortField,
    setSortDirection,
    setCurrentPage,
    setPageSize,
    handleFilterChange,
    clearFilters,
    activeFilterCount,
  } = useTableFilters<Project, ColumnKey>({
    data: projects,
    columns,
    defaultSortColumn: 'createdAt',
    defaultSortDirection: 'desc',
    filtersStorageKey,
    pageSize: 100,
    getRowValue: (row: Project, key: string) => {
      if (key === 'employees') {
        return (row.employees || []).map((e: any) => e.employeeName).join(', ');
      }
      if (key === 'date') {
        const raw = String((row as any).date || '').trim();
        const dmy = raw.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
        if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
        return raw;
      }
      return (row as any)[key];
    },
  });

  const totalRecords = sortedProjects.length;

  // Respond to external data updates
  useEffect(() => {
    if (data) setProjects(data);
  }, [data]);

// Fetch dropdown data
  const fetchDropdownData = useCallback(async () => {
    try {
        console.log('[ProjectsTable] Fetching dropdown data...');
        
        // Fetch counteragents
        const counteragentsRes = await fetch('/api/counteragents');
        if (counteragentsRes.ok) {
          const counteragentsData = await counteragentsRes.json();
          console.log('[ProjectsTable] Counteragents loaded:', counteragentsData.length);
          setCounteragentsList(counteragentsData.map((c: any) => ({
            id: c.id,
            name: c.counteragent || c.name,
            counteragentUuid: c.counteragent_uuid || c.counteragentUuid
          })));
        } else {
          console.error('[ProjectsTable] Failed to load counteragents:', counteragentsRes.status);
        }
        
        // Fetch financial codes (filtered by is_income=true and applies_to_pl=true)
        const financialCodesRes = await fetch('/api/financial-codes');
        if (financialCodesRes.ok) {
          const financialCodesData = await financialCodesRes.json();
          const filteredCodes = financialCodesData.filter((fc: any) => {
            const isIncome = fc.isIncome ?? fc.is_income;
            const appliesToPL = fc.appliesToPL ?? fc.applies_to_pl;
            return isIncome === true && appliesToPL === true;
          });
          console.log('[ProjectsTable] Financial codes loaded:', filteredCodes.length, 'of', financialCodesData.length);
          setFinancialCodesList(filteredCodes.map((fc: any) => ({
            id: fc.id,
            validation: fc.validation || fc.code || fc.name,
            uuid: fc.uuid || fc.financial_code_uuid
          })));
        } else {
          console.error('[ProjectsTable] Failed to load financial codes:', financialCodesRes.status);
        }
        
        // Fetch currencies (limited to USD, GEL, EUR)
        const currenciesRes = await fetch('/api/currencies');
        if (currenciesRes.ok) {
          const currenciesResponse = await currenciesRes.json();
          // Handle both { data: [...] } and [...] response formats
          const currenciesData = Array.isArray(currenciesResponse) ? currenciesResponse : currenciesResponse.data;
          const allowedCurrencies = ['USD', 'GEL', 'EUR'];
          const filteredCurrencies = allowedCurrencies
            .map(code => currenciesData.find((c: any) => c.code === code))
            .filter(Boolean);
          console.log('[ProjectsTable] Currencies loaded:', filteredCurrencies.length);
          setCurrenciesList(filteredCurrencies.map((c: any) => ({
            id: c.id,
            code: c.code,
            uuid: c.uuid || c.currency_uuid
          })));
        } else {
          console.error('[ProjectsTable] Failed to load currencies:', currenciesRes.status);
        }
        
        // Fetch states
        const statesRes = await fetch('/api/project-states');
        if (statesRes.ok) {
          const statesData = await statesRes.json();
          console.log('[ProjectsTable] States loaded:', statesData.length);
          setStatesList(statesData.map((s: any) => ({
            id: s.id,
            name: s.name,
            uuid: s.uuid || s.state_uuid
          })));
        } else {
          console.error('[ProjectsTable] Failed to load states:', statesRes.status);
        }
        
        // Fetch employees (counteragents with is_emploee=true)
        const employeesRes = await fetch('/api/counteragents?is_emploee=true');
        if (employeesRes.ok) {
          const employeesData = await employeesRes.json();
          console.log('[ProjectsTable] Employees loaded:', employeesData.length);
          setEmployeesList(employeesData.map((e: any) => ({
            id: e.id,
            name: e.counteragent || e.name,
            counteragentUuid: e.counteragent_uuid || e.counteragentUuid
          })));
        } else {
          console.error('[ProjectsTable] Failed to load employees:', employeesRes.status);
        }

        // Fetch insider options for explicit project assignment
        const insiderSelectionRes = await fetch('/api/insider-selection');
        if (insiderSelectionRes.ok) {
          const insiderSelectionData = await insiderSelectionRes.json();
          const options = Array.isArray(insiderSelectionData?.options) ? insiderSelectionData.options : [];
          const selectedUuids = Array.isArray(insiderSelectionData?.selectedUuids)
            ? insiderSelectionData.selectedUuids
            : [];
          // Always use ALL insiders for the form dropdown, regardless of filter selection
          const allInsiders = options.map((option: any) => ({
            insiderUuid: option.insiderUuid,
            insiderName: option.insiderName,
          }));
          setInsidersList(allInsiders);
          setSelectedInsiderUuids(selectedUuids);

          // If homepage has exactly one selected insider, keep it fixed in forms.
          if (selectedUuids.length === 1) {
            setFormData((prev) => ({ ...prev, insiderUuid: selectedUuids[0] }));
          } else if (selectedUuids.length > 1) {
            setFormData((prev) => ({ ...prev, insiderUuid: prev.insiderUuid || selectedUuids[0] }));
          } else if (allInsiders.length > 0) {
            setFormData((prev) => ({ ...prev, insiderUuid: prev.insiderUuid || allInsiders[0].insiderUuid }));
          }
        } else {
          console.error('[ProjectsTable] Failed to load insider selection:', insiderSelectionRes.status);
        }
      } catch (error) {
        console.error('Failed to fetch dropdown data:', error);
      }
  }, []);

  useEffect(() => {
    fetchDropdownData();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Refresh dropdowns whenever the Add or Edit dialog opens so newly-created
  // records (counteragents, financial codes, etc.) are always visible.
  useEffect(() => {
    if (isAddDialogOpen) fetchDropdownData();
  }, [isAddDialogOpen, fetchDropdownData]);

  useEffect(() => {
    if (isEditDialogOpen) fetchDropdownData();
  }, [isEditDialogOpen, fetchDropdownData]);

  // Measure scroll content width and whether a horizontal scrollbar is needed
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const measure = () => {
      const sw = el.scrollWidth;
      const cw = el.clientWidth;
      const needs = sw > cw + 1;
      console.log('[ScrollDebug] scrollWidth:', sw, 'clientWidth:', cw, 'needsScroller:', needs);
      setScrollContentWidth(sw);
      setNeedsBottomScroller(needs);
    };

    // initial + a couple of reflows to catch late layout/font loads
    measure();
    const raf1 = requestAnimationFrame(measure);
    const raf2 = requestAnimationFrame(measure);
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    window.addEventListener('load', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('load', measure);
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, [projects, columns]);

  // Sync scroll positions between main table scroller and bottom scroller
  useEffect(() => {
    // Small delay to ensure refs are attached after portal renders
    const timer = setTimeout(() => {
      const top = scrollRef.current;
      const bottom = bottomScrollRef.current;
      
      console.log('[Sync] Refs:', { top: !!top, bottom: !!bottom });
      
      if (!top || !bottom) return;

      let isSyncing = false;
      const syncFromTop = () => {
        if (isSyncing) return;
        isSyncing = true;
        bottom.scrollLeft = top.scrollLeft;
        console.log('[Sync] Top->Bottom:', top.scrollLeft);
        isSyncing = false;
      };
      const syncFromBottom = () => {
        if (isSyncing) return;
        isSyncing = true;
        top.scrollLeft = bottom.scrollLeft;
        console.log('[Sync] Bottom->Top:', bottom.scrollLeft);
        isSyncing = false;
      };
      
      top.addEventListener('scroll', syncFromTop, { passive: true });
      bottom.addEventListener('scroll', syncFromBottom, { passive: true });
      
      // Initialize positions to match
      bottom.scrollLeft = top.scrollLeft;
      console.log('[Sync] Initialized, listeners attached');
      
      return () => {
        top.removeEventListener('scroll', syncFromTop);
        bottom.removeEventListener('scroll', syncFromBottom);
        console.log('[Sync] Listeners removed');
      };
    }, 100);
    
    return () => clearTimeout(timer);
  }, [scrollContentWidth]);

  // Save column settings to localStorage
  useEffect(() => {
    localStorage.setItem(COLUMNS_STORAGE_KEY, JSON.stringify(columns));
  }, [columns]);

  useEffect(() => {
    if (!isInsiderFixed || !fixedInsider?.insiderUuid) return;
    setFormData((prev) =>
      prev.insiderUuid === fixedInsider.insiderUuid
        ? prev
        : { ...prev, insiderUuid: fixedInsider.insiderUuid }
    );
  }, [isInsiderFixed, fixedInsider?.insiderUuid]);

  // Bundle FC detection
  useEffect(() => {
    if (!formData.financialCodeUuid) {
      setIsBundleFC(false);
      return;
    }
    fetch(`/api/financial-codes/${formData.financialCodeUuid}`)
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`Failed to fetch financial code (${res.status})`);
        }
        return res.json();
      })
      .then((data) => {
        const isBundle = Boolean(data?.is_bundle ?? data?.isBundle ?? false);
        setIsBundleFC(isBundle);
        if (!isBundle) {
          setFormData((prev) => ({ ...prev, bundleDistribution: [] }));
        }
      })
      .catch((err) => {
        console.error('Error checking bundle status:', err);
        setIsBundleFC(false);
      });
  }, [formData.financialCodeUuid]);

  // Mouse events for column resizing
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizing) return;
      
      const diff = e.clientX - isResizing.startX;
      const newWidth = Math.max(60, isResizing.startWidth + diff);
      
      console.log('[Resize] Moving:', { diff, newWidth, column: isResizing.column });
      
      setColumns(cols => cols.map(col => 
        col.key === isResizing.column 
          ? { ...col, width: newWidth }
          : col
      ));
    };

    const handleMouseUp = () => {
      console.log('[Resize] Mouse up, stopping resize');
      setIsResizing(null);
    };

    if (isResizing) {
      console.log('[Resize] Started resizing:', isResizing);
      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
    } else {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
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

    const draggedIndex = columns.findIndex(col => col.key === draggedColumn);
    const targetIndex = columns.findIndex(col => col.key === targetColumnKey);

    if (draggedIndex === -1 || targetIndex === -1) return;

    const newColumns = [...columns];
    const [removed] = newColumns.splice(draggedIndex, 1);
    newColumns.splice(targetIndex, 0, removed);

    setColumns(newColumns);
    setDraggedColumn(null);
    setDragOverColumn(null);
  };

  const handleDragEnd = () => {
    setDraggedColumn(null);
    setDragOverColumn(null);
  };

  // Form validation
  const validateForm = async () => {
    const errors: Record<string, string> = {};
    
    // Project Name - mandatory, alphanumeric
    if (!formData.projectName.trim()) {
      errors.projectName = 'Project name is required';
    } else if (!/^[a-zA-Z0-9\s]+$/.test(formData.projectName)) {
      errors.projectName = 'Project name must contain only English letters and numbers';
    }
    
    // Date - mandatory, valid date
    if (!formData.date) {
      errors.date = 'Date is required';
    } else if (isNaN(new Date(formData.date).getTime())) {
      errors.date = 'Valid date is required';
    }
    
    // Value - mandatory, must be > 0
    if (!formData.value) {
      errors.value = 'Value is required';
    } else if (parseFloat(formData.value) <= 0) {
      errors.value = 'Value must be greater than 0';
    }
    
    // Counteragent - mandatory
    if (!formData.counteragentUuid) {
      errors.counteragentUuid = 'Counteragent is required';
    }
    
    // Financial Code - mandatory
    if (!formData.financialCodeUuid) {
      errors.financialCodeUuid = 'Financial code is required';
    }
    
    // Currency - mandatory
    if (!formData.currencyUuid) {
      errors.currencyUuid = 'Currency is required';
    }
    
    // State - mandatory
    if (!formData.stateUuid) {
      errors.stateUuid = 'State is required';
    }

    if (!formData.insiderUuid) {
      errors.insiderUuid = 'Insider is required';
    }
    
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  

  

  const handleExportXlsx = () => {
    if (sortedProjects.length === 0) return;
    setIsExporting(true);
    try {
      const fileName = `projects_${new Date().toISOString().slice(0, 10)}.xlsx`;
      exportRowsToXlsx({
        rows: sortedProjects,
        columns,
        fileName,
        sheetName: 'Projects',
      });
    } finally {
      setIsExporting(false);
    }
  };

  const getSortIcon = (field: ColumnKey) => {
    if (sortField !== field) return <ArrowUpDown className="h-3 w-3 opacity-50" />;
    return sortDirection === 'asc' 
      ? <ArrowUp className="h-3 w-3" />
      : <ArrowDown className="h-3 w-3" />;
  };

  const handleSave = async (deconfirmBeforeScale = false, confirmBundleCleanup = false) => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      if (!(await validateForm())) return;

      // If editing and value changed, check for confirmed ledger entries before warning
      if (editingProject && !deconfirmBeforeScale) {
        const newValue = parseFloat(formData.value);
        const oldValue = parseFloat(String(editingProject.value));
        if (!isNaN(newValue) && !isNaN(oldValue) && Math.abs(newValue - oldValue) > 0.001) {
          try {
            const checkRes = await fetch(`/api/projects/confirmed-check?projectUuid=${editingProject.projectUuid}`);
            const checkData = await checkRes.json();
            if (checkData.hasConfirmed) {
              setIsSaving(false);
              setIsConfirmedWarningOpen(true);
              return;
            }
            // No confirmed entries — proceed directly without dialog
          } catch {
            // If check fails, show the dialog to be safe
            setIsSaving(false);
            setIsConfirmedWarningOpen(true);
            return;
          }
        }
      }
      
      if (editingProject) {
        // Update existing project via API
        const response = await fetch(`/api/projects?id=${editingProject.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            project_name: formData.projectName,
            date: formData.date,
            value: parseFloat(formData.value),
            oris_1630: formData.oris1630 || null,
            address: formData.address || null,
            department: formData.department || null,
            service_state: formData.serviceState || null,
            insider_uuid: formData.insiderUuid || null,
            insiderUuid: formData.insiderUuid || null,
            counteragent_uuid: formData.counteragentUuid,
            financial_code_uuid: formData.financialCodeUuid,
            currency_uuid: formData.currencyUuid,
            state_uuid: formData.stateUuid,
            employees: formData.employees,
            bundleDistribution: formData.bundleDistribution,
            deconfirmBeforeScale: deconfirmBeforeScale || undefined,
            confirmBundleCleanup: confirmBundleCleanup || undefined,
          })
        });
        
        if (!response.ok) {
          const errorData = await response.json();
          if (response.status === 409 && errorData.bundleCleanupRequired) {
            setBundleCleanupData({
              affectedPayments: errorData.affectedPayments || [],
              ledgerCount: errorData.ledgerCount || 0,
              bankCount: errorData.bankCount || 0,
            });
            setIsBundleCleanupWarningOpen(true);
            return;
          }
          console.error('[Edit] API error:', errorData);
          alert(lt('Failed to update: {v0}', { v0: errorData.error || 'Unknown error' }));
          return;
        }
        
        // Refresh data
        const refreshResponse = await fetch('/api/projects');
        const refreshedData = await refreshResponse.json();
        const mappedData = refreshedData.map(mapProjectData);
        setProjects(mappedData);
        
        setIsEditDialogOpen(false);
        setEditingProject(null);
      } else {
        const docProblem = pendingProjectDocumentProblem(pendingDoc);
        if (docProblem) {
          alert(docProblem);
          return;
        }
        // Add new project via API
        const response = await fetch('/api/projects', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectName: formData.projectName,
            date: formData.date,
            value: parseFloat(formData.value),
            oris1630: formData.oris1630 || null,
            address: formData.address || null,
            department: formData.department || null,
            serviceState: formData.serviceState || null,
            counteragentUuid: formData.counteragentUuid,
            financialCodeUuid: formData.financialCodeUuid,
            currencyUuid: formData.currencyUuid,
            stateUuid: formData.stateUuid,
            insider_uuid: formData.insiderUuid || null,
            insiderUuid: formData.insiderUuid || null,
            employees: formData.employees,
            bundleDistribution: formData.bundleDistribution
          })
        });
        
        if (!response.ok) {
          const error = await response.json();
          console.error('[Add] API error:', error);
          alert(lt('Failed to add: {v0}', { v0: error.error || 'Unknown error' }));
          return;
        }

        const created = await response.json().catch(() => ({}));
        const docError = await savePendingProjectDocument(created?.project_uuid, pendingDoc);
        if (docError) alert(docError);
        
        // Refresh data
        const refreshResponse = await fetch('/api/projects');
        const refreshedData = await refreshResponse.json();
        const mappedData = refreshedData.map(mapProjectData);
        setProjects(mappedData);
        
        setIsAddDialogOpen(false);
      }
      
      resetForm();
    } catch (error) {
      console.error('[Project Save] Network error:', error);
      alert(lt('Failed to save project. Please try again.'));
      return;
    } finally {
      setIsSaving(false);
    }
  };

  const resetForm = () => {
    setFormData({
      projectName: '',
      date: '',
      value: '',
      oris1630: '',
      address: '',
      department: '',
      serviceState: '',
      insiderUuid: fixedInsider?.insiderUuid || insidersList[0]?.insiderUuid || '',
      counteragentUuid: '',
      financialCodeUuid: '',
      currencyUuid: '',
      stateUuid: '',
      employees: [],
      bundleDistribution: []
    });
    setFormErrors({});
    setIsBundleFC(false);
    setPendingDoc(null);
    setDocWarnings([]);
  };

  // Add Project → Fill from document: every value the document gave replaces the field; what cannot be
  // applied is listed under the summary.
  const applyDocumentSuggestion = (s: ProjectDocumentSuggestion) => {
    const warnings: string[] = [];
    const f = s.fields;
    const next = { ...formData };
    if (f.projectName) next.projectName = f.projectName;
    if (f.date) next.date = f.date;
    if (f.value != null) next.value = String(f.value);
    if (f.currencyUuid) {
      if (currenciesList.some((c) => c.uuid === f.currencyUuid)) next.currencyUuid = f.currencyUuid;
      else warnings.push(lt('The currency {v0} cannot be chosen for a project.', { v0: s.document.currency || '' }));
    }
    if (f.financialCodeUuid) next.financialCodeUuid = f.financialCodeUuid;
    if (f.address) next.address = f.address;
    if (f.counteragentUuid) next.counteragentUuid = f.counteragentUuid;
    if (f.insiderUuid && f.insiderUuid !== next.insiderUuid) {
      if (isInsiderFixed) warnings.push(lt('The document is from {v0}, but the insider is fixed by Insider View.', { v0: s.insider?.label || '' }));
      else if (insidersList.some((i) => i.insiderUuid === f.insiderUuid)) next.insiderUuid = f.insiderUuid;
      else warnings.push(lt('The document is from {v0}, which is not ticked in Insider View.', { v0: s.insider?.label || '' }));
    }
    setFormData(next);
    setFormErrors({});
    setDocWarnings(warnings);
  };

  // ?edit=<projectUuid> (the pencil in the Payments Report's Project column) opens that project's
  // edit form once the projects are loaded, then removes the parameter.
  const editParamHandledRef = useRef(false);
  useEffect(() => {
    if (editParamHandledRef.current || typeof window === 'undefined' || projects.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    const editUuid = params.get('edit');
    if (!editUuid) {
      editParamHandledRef.current = true;
      return;
    }
    const project = projects.find((p) => p.projectUuid === editUuid);
    if (!project) return;
    editParamHandledRef.current = true;
    params.delete('edit');
    const rest = params.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${rest ? `?${rest}` : ''}`);
    startEdit(project);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projects]);

  const startEdit = (project: Project) => {
    setEditingProject(project);
    setFormData({
      projectName: project.projectName || '',
      date: formatDateForInputValue(project.date),
      value: String(project.value || ''),
      oris1630: project.oris1630 || '',
      address: project.address || '',
      department: project.department || '',
      serviceState: project.serviceState || '',
      insiderUuid: project.insiderUuid || '',
      counteragentUuid: project.counteragentUuid || '',
      financialCodeUuid: project.financialCodeUuid || '',
      currencyUuid: project.currencyUuid || '',
      stateUuid: project.stateUuid || '',
      employees: (project.employees || []).map(e => e.employeeUuid),
      bundleDistribution: []
    });
    setFormErrors({});
    setIsEditDialogOpen(true);
    if (project.projectUuid) {
      console.log('[projects-table] Fetching bundle distribution for', project.projectUuid);
      fetch(`/api/projects/bundle-distribution?projectUuid=${project.projectUuid}`)
        .then(res => res.json())
        .then(data => {
          console.log('[projects-table] Received bundle distribution data:', data);
          if (data && Array.isArray(data)) {
            console.log('[projects-table] Setting bundle distribution:', data.length, 'rows');
            setFormData(prev => ({ ...prev, bundleDistribution: data }));
          } else {
            console.warn('[projects-table] Invalid bundle distribution data received:', data);
          }
        })
        .catch(err => console.error('[projects-table] Error loading bundle distribution:', err));
    }
  };

  const cancelEdit = () => {
    setEditingProject(null);
    setIsEditDialogOpen(false);
    resetForm();
  };

  const deleteProject = async (project: Project) => {
    if (!confirm(lt('Are you sure you want to delete project "{v0}"?\n\nThis action cannot be undone.', { v0: project.projectName }))) {
      return;
    }

    try {
      const response = await fetch(`/api/projects/${project.id}`, {
        method: 'DELETE',
      });

      if (!response.ok) {
        const error = await response.json();
        if (error.reasons) {
          alert(lt('Cannot delete project:\n\n{v0}\n\nPlease remove these attachments before deleting the project.', { v0: error.reasons.join('\n') }));
        } else {
          alert(error.error || lt('Failed to delete project'));
        }
        return;
      }

      // Remove from local state
      setProjects(projects.filter(p => p.id !== project.id));
      
      alert(lt('Project deleted successfully'));
    } catch (error: any) {
      console.error('[Delete] Error:', error);
      alert(error?.message || lt('Failed to delete project'));
    }
  };

  const viewAuditLog = async (project: Project) => {
    setEditingProject(project);
    setIsAuditDialogOpen(true);
    setLoadingAudit(true);
    
    try {
      const response = await fetch(`/api/audit?table=Projects&recordId=${project.id}`);
      if (response.ok) {
        const logs = await response.json();
        setAuditLogs(logs);
      } else {
        console.error('Failed to fetch audit logs');
        setAuditLogs([]);
      }
    } catch (error) {
      console.error('Error fetching audit logs:', error);
      setAuditLogs([]);
    } finally {
      setLoadingAudit(false);
    }
  };

  // Column settings dialog
  const ColumnSettings = () => (
    <Dialog open={isSettingsOpen} onOpenChange={setIsSettingsOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Settings className="h-4 w-4 mr-2" />
          <T k="toolbar.columns" />
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{lt('Column Settings')}</DialogTitle>
          <DialogDescription>
            {lt('Configure which columns to show and their visibility.')}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {columns.map(column => (
            <div key={column.key} className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <Checkbox
                  id={`col-${column.key}`}
                  checked={column.visible}
                  onCheckedChange={(checked) => {
                    setColumns(cols => cols.map(col =>
                      col.key === column.key
                        ? { ...col, visible: checked as boolean }
                        : col
                    ));
                  }}
                />
                <Label htmlFor={`col-${column.key}`} className="text-sm">
                  <ColumnName label={column.label} />
                </Label>
              </div>
              {column.visible ? (
                <Eye className="h-4 w-4 text-green-600" />
              ) : (
                <EyeOff className="h-4 w-4 text-gray-400" />
              )}
            </div>
          ))}
        </div>
        <div className="flex justify-end space-x-2">
          <Button
            variant="outline"
            onClick={() => {
              setColumns(defaultColumns);
              setIsSettingsOpen(false);
            }}
          >
            {lt('Reset')}
          </Button>
          <Button onClick={() => setIsSettingsOpen(false)}>
            {lt('Done')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );

  // Visible columns only
  const visibleColumns = columns.filter(col => col.visible);
  
  // Calculate total table width based on column widths + Actions column (160px)
  const tableWidth = useMemo(() => {
    const columnsWidth = visibleColumns.reduce((sum, col) => sum + col.width, 0);
    return columnsWidth + 160; // 160px for Actions column (w-40 = 5 buttons)
  }, [visibleColumns]);

  return (
    <div className="p-6 space-y-6 bg-background">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-medium text-foreground">{lt('Projects')}</h1>
          {selectedInsiderNames.length > 0 && (
            <Badge variant="outline" className="mt-2">
              {selectedInsiderNames.length === 1 ? lt('Insider') : lt('Insiders')}: {selectedInsiderNames.join(', ')}
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleExportXlsx}
            disabled={isExporting || sortedProjects.length === 0}
          >
            <Download className="h-4 w-4 mr-2" />
            {isExporting ? lt('Exporting...') : lt('Export XLSX')}
          </Button>
          <ColumnSettings />
          <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
            <DialogTrigger asChild>
              <Button onClick={resetForm}>
                <Plus className="h-4 w-4 mr-2" />
                {lt('Add Project')}
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>{lt('Add New Project')}</DialogTitle>
                <DialogDescription>
                  {lt('Enter the details for the new project. Fields marked with * are required.')}
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-4 py-4">
                <ProjectFromDocument onSuggestion={applyDocumentSuggestion} pending={pendingDoc} onPendingChange={setPendingDoc} warnings={docWarnings} />

                {/* Insider - mandatory */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="add-insider" className="text-right">{lt('Insider *')}</Label>
                  <div className="col-span-3">
                    <Combobox
                      options={insiderOptions}
                      value={formData.insiderUuid}
                      onValueChange={(value: string) => {
                        setFormData({ ...formData, insiderUuid: value });
                        if (formErrors.insiderUuid) setFormErrors({ ...formErrors, insiderUuid: '' });
                      }}
                      disabled={isInsiderFixed}
                      placeholder={lt('Select insider')}
                      searchPlaceholder={lt('Search insiders...')}
                      emptyText={lt('No insider found.')}
                      triggerClassName={[
                        formErrors.insiderUuid ? 'border-red-500' : '',
                        isInsiderFixed ? 'bg-muted text-muted-foreground cursor-not-allowed' : '',
                      ].filter(Boolean).join(' ')}
                    />
                    {isInsiderFixed && fixedInsider?.insiderName && (
                      <p className="text-xs text-muted-foreground mt-1">{lt('Fixed by homepage selection:')}{' '}{fixedInsider.insiderName}</p>
                    )}
                    {formErrors.insiderUuid && <p className="text-xs text-red-500 mt-1">{formErrors.insiderUuid}</p>}
                  </div>
                </div>

                {/* Project Name - mandatory */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="add-projectName" className="text-right">{lt('Project Name *')}</Label>
                  <div className="col-span-3">
                    <Input
                      id="add-projectName"
                      value={formData.projectName}
                      onChange={(e) => {
                        setFormData({...formData, projectName: e.target.value});
                        if (formErrors.projectName) setFormErrors({...formErrors, projectName: ''});
                      }}
                      className={formErrors.projectName ? 'border-red-500' : ''}
                      placeholder={lt('Only English letters and numbers')}
                    />
                    {formErrors.projectName && <p className="text-xs text-red-500 mt-1">{formErrors.projectName}</p>}
                  </div>
                </div>

                {/* Date - mandatory */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="add-date" className="text-right">{lt('Date *')}</Label>
                  <div className="col-span-3">
                    <Input
                      id="add-date"
                      type="date"
                      value={formData.date}
                      onChange={(e) => {
                        setFormData({...formData, date: e.target.value});
                        if (formErrors.date) setFormErrors({...formErrors, date: ''});
                      }}
                      className={formErrors.date ? 'border-red-500' : ''}
                    />
                    {formErrors.date && <p className="text-xs text-red-500 mt-1">{formErrors.date}</p>}
                  </div>
                </div>

                {/* Value - mandatory */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="add-value" className="text-right">{lt('Value *')}</Label>
                  <div className="col-span-3">
                    <Input
                      id="add-value"
                      type="number"
                      step="0.01"
                      value={formData.value}
                      onChange={(e) => {
                        setFormData({...formData, value: e.target.value});
                        if (formErrors.value) setFormErrors({...formErrors, value: ''});
                      }}
                      className={formErrors.value ? 'border-red-500' : ''}
                      placeholder={lt('Must be greater than 0')}
                    />
                    {formErrors.value && <p className="text-xs text-red-500 mt-1">{formErrors.value}</p>}
                  </div>
                </div>

                {/* ORIS 1630 - optional */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="add-oris1630" className="text-right">ORIS 1630</Label>
                  <div className="col-span-3">
                    <Input
                      id="add-oris1630"
                      value={formData.oris1630}
                      onChange={(e) => setFormData({...formData, oris1630: e.target.value})}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="add-address" className="text-right">{lt('Address')}</Label>
                  <div className="col-span-3">
                    <Input
                      id="add-address"
                      value={formData.address}
                      onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                      placeholder={lt('Project address')}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="add-department" className="text-right">{lt('Department')}</Label>
                  <div className="col-span-3">
                    <Select
                      value={formData.department || undefined}
                      onValueChange={(value) => setFormData({ ...formData, department: value })}
                    >
                      <SelectTrigger id="add-department">
                        <SelectValue placeholder={lt('Select department')} />
                      </SelectTrigger>
                      <SelectContent>
                        {DEPARTMENT_OPTIONS.map((option) => (
                          <SelectItem key={option} value={option}>{option}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="add-serviceState" className="text-right">{lt('Service State')}</Label>
                  <div className="col-span-3">
                    <Select
                      value={formData.serviceState || undefined}
                      onValueChange={(value) => setFormData({ ...formData, serviceState: value })}
                    >
                      <SelectTrigger id="add-serviceState">
                        <SelectValue placeholder={lt('Select service state')} />
                      </SelectTrigger>
                      <SelectContent>
                        {SERVICE_STATE_OPTIONS.map((option) => (
                          <SelectItem key={option} value={option}>{option}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {/* Counteragent - mandatory */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="add-counteragent" className="text-right">{lt('Counteragent *')}</Label>
                  <div className="col-span-3">
                    <Combobox
                      options={counteragentsList.map(c => ({ value: c.counteragentUuid, label: c.name, keywords: c.name }))}
                      value={formData.counteragentUuid}
                      onValueChange={(value: string) => {
                        setFormData({...formData, counteragentUuid: value});
                        if (formErrors.counteragentUuid) setFormErrors({...formErrors, counteragentUuid: ''});
                      }}
                      placeholder={lt('Select counteragent')}
                      searchPlaceholder={lt('Search counteragents...')}
                      emptyText={lt('No counteragent found.')}
                      triggerClassName={formErrors.counteragentUuid ? 'border-red-500' : ''}
                    />
                    {formErrors.counteragentUuid && <p className="text-xs text-red-500 mt-1">{formErrors.counteragentUuid}</p>}
                  </div>
                </div>

                {/* Financial Code - mandatory */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="add-financialCode" className="text-right">{lt('Financial Code *')}</Label>
                  <div className="col-span-3">
                    <Combobox
                      options={financialCodesList.map(fc => ({ value: fc.uuid, label: fc.validation, keywords: fc.validation }))}
                      value={formData.financialCodeUuid}
                      onValueChange={(value: string) => {
                        setFormData({...formData, financialCodeUuid: value});
                        if (formErrors.financialCodeUuid) setFormErrors({...formErrors, financialCodeUuid: ''});
                      }}
                      placeholder={lt('Select financial code')}
                      searchPlaceholder={lt('Search financial codes...')}
                      emptyText={lt('No financial code found.')}
                      triggerClassName={formErrors.financialCodeUuid ? 'border-red-500' : ''}
                    />
                    {formErrors.financialCodeUuid && <p className="text-xs text-red-500 mt-1">{formErrors.financialCodeUuid}</p>}
                  </div>
                </div>

                {/* Currency - mandatory */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="add-currency" className="text-right">{lt('Currency *')}</Label>
                  <div className="col-span-3">
                    <Combobox
                      options={currenciesList.map(c => ({ value: c.uuid, label: c.code, keywords: c.code }))}
                      value={formData.currencyUuid}
                      onValueChange={(value: string) => {
                        setFormData({...formData, currencyUuid: value});
                        if (formErrors.currencyUuid) setFormErrors({...formErrors, currencyUuid: ''});
                      }}
                      placeholder={lt('Select currency')}
                      searchPlaceholder={lt('Search currencies...')}
                      emptyText={lt('No currency found.')}
                      triggerClassName={formErrors.currencyUuid ? 'border-red-500' : ''}
                    />
                    {formErrors.currencyUuid && <p className="text-xs text-red-500 mt-1">{formErrors.currencyUuid}</p>}
                  </div>
                </div>

                {/* State - mandatory */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="add-state" className="text-right">{lt('State *')}</Label>
                  <div className="col-span-3">
                    <Combobox
                      options={statesList.map(s => ({ value: s.uuid, label: s.name, keywords: s.name }))}
                      value={formData.stateUuid}
                      onValueChange={(value: string) => {
                        setFormData({...formData, stateUuid: value});
                        if (formErrors.stateUuid) setFormErrors({...formErrors, stateUuid: ''});
                      }}
                      placeholder={lt('Select state')}
                      searchPlaceholder={lt('Search states...')}
                      emptyText={lt('No state found.')}
                      triggerClassName={formErrors.stateUuid ? 'border-red-500' : ''}
                    />
                    {formErrors.stateUuid && <p className="text-xs text-red-500 mt-1">{formErrors.stateUuid}</p>}
                  </div>
                </div>

                {/* Employees - optional, multi-select */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label className="text-right">{lt('Employees')}</Label>
                  <div className="col-span-3">
                    <MultiCombobox
                      options={employeesList.map(e => ({
                        value: e.counteragentUuid,
                        label: e.name,
                        keywords: e.name
                      }))}
                      value={formData.employees}
                      onValueChange={(values) => setFormData({ ...formData, employees: values })}
                      placeholder={lt('Select employees...')}
                      searchPlaceholder={lt('Search employees...')}
                      emptyText={lt('No employee found.')}
                    />
                  </div>
                </div>

                {/* Bundle Distribution */}
                {isBundleFC && (
                  <div className="grid grid-cols-4 items-center gap-4">
                    <Label className="text-right">{lt('Distribution')}</Label>
                    <div className="col-span-3">
                      <BundleDistributionGrid
                        bundleFinancialCodeUuid={formData.financialCodeUuid}
                        projectValue={parseFloat(formData.value || '0') || 0}
                        value={formData.bundleDistribution}
                        onChange={(distribution) => setFormData(prev => ({ ...prev, bundleDistribution: distribution }))}
                        disabled={isSaving}
                      />
                    </div>
                  </div>
                )}
              </div>
              <div className="flex justify-end space-x-2">
                <Button variant="outline" onClick={() => setIsAddDialogOpen(false)} disabled={isSaving}>{lt('Cancel')}</Button>
                <Button onClick={() => handleSave()} disabled={isSaving}>{isSaving ? lt('Saving...') : lt('Save Project')}</Button>
              </div>
            </DialogContent>
          </Dialog>

          {/* Edit Dialog */}
          <Dialog open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen}>
            <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>{lt('Edit Project')}</DialogTitle>
                <DialogDescription>
                  {lt('Update the details for')}{' '}{editingProject?.projectName}{lt('. Fields marked with * are required.')}
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-4 py-4">
                {/* Insider - mandatory */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="edit-insider" className="text-right">{lt('Insider *')}</Label>
                  <div className="col-span-3">
                    <Combobox
                      options={editInsiderOptions}
                      value={formData.insiderUuid}
                      onValueChange={(value: string) => {
                        setFormData({ ...formData, insiderUuid: value });
                        if (formErrors.insiderUuid) setFormErrors({ ...formErrors, insiderUuid: '' });
                      }}
                      disabled={isInsiderFixed}
                      placeholder={lt('Select insider')}
                      searchPlaceholder={lt('Search insiders...')}
                      emptyText={lt('No insider found.')}
                      triggerClassName={[
                        formErrors.insiderUuid ? 'border-red-500' : '',
                        isInsiderFixed ? 'bg-muted text-muted-foreground cursor-not-allowed' : '',
                      ].filter(Boolean).join(' ')}
                    />
                    {isInsiderFixed && fixedInsider?.insiderName && (
                      <p className="text-xs text-muted-foreground mt-1">{lt('Fixed by homepage selection:')}{' '}{fixedInsider.insiderName}</p>
                    )}
                    {formErrors.insiderUuid && <p className="text-xs text-red-500 mt-1">{formErrors.insiderUuid}</p>}
                  </div>
                </div>

                {/* Project Name - mandatory */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="edit-projectName" className="text-right">{lt('Project Name *')}</Label>
                  <div className="col-span-3">
                    <Input
                      id="edit-projectName"
                      value={formData.projectName}
                      onChange={(e) => {
                        setFormData({...formData, projectName: e.target.value});
                        if (formErrors.projectName) setFormErrors({...formErrors, projectName: ''});
                      }}
                      className={formErrors.projectName ? 'border-red-500' : ''}
                      placeholder={lt('Only English letters and numbers')}
                    />
                    {formErrors.projectName && <p className="text-xs text-red-500 mt-1">{formErrors.projectName}</p>}
                  </div>
                </div>

                {/* Date - mandatory */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="edit-date" className="text-right">{lt('Date *')}</Label>
                  <div className="col-span-3">
                    <Input
                      id="edit-date"
                      type="date"
                      value={formData.date}
                      onChange={(e) => {
                        setFormData({...formData, date: e.target.value});
                        if (formErrors.date) setFormErrors({...formErrors, date: ''});
                      }}
                      className={formErrors.date ? 'border-red-500' : ''}
                    />
                    {formErrors.date && <p className="text-xs text-red-500 mt-1">{formErrors.date}</p>}
                  </div>
                </div>

                {/* Value - mandatory */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="edit-value" className="text-right">{lt('Value *')}</Label>
                  <div className="col-span-3">
                    <Input
                      id="edit-value"
                      type="number"
                      step="0.01"
                      value={formData.value}
                      onChange={(e) => {
                        setFormData({...formData, value: e.target.value});
                        if (formErrors.value) setFormErrors({...formErrors, value: ''});
                      }}
                      className={formErrors.value ? 'border-red-500' : ''}
                      placeholder={lt('Must be greater than 0')}
                    />
                    {formErrors.value && <p className="text-xs text-red-500 mt-1">{formErrors.value}</p>}
                  </div>
                </div>

                {/* ORIS 1630 - optional */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="edit-oris1630" className="text-right">ORIS 1630</Label>
                  <div className="col-span-3">
                    <Input
                      id="edit-oris1630"
                      value={formData.oris1630}
                      onChange={(e) => setFormData({...formData, oris1630: e.target.value})}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="edit-address" className="text-right">{lt('Address')}</Label>
                  <div className="col-span-3">
                    <Input
                      id="edit-address"
                      value={formData.address}
                      onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                      placeholder={lt('Project address')}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="edit-department" className="text-right">{lt('Department')}</Label>
                  <div className="col-span-3">
                    <Select
                      value={formData.department || undefined}
                      onValueChange={(value) => setFormData({ ...formData, department: value })}
                    >
                      <SelectTrigger id="edit-department">
                        <SelectValue placeholder={lt('Select department')} />
                      </SelectTrigger>
                      <SelectContent>
                        {DEPARTMENT_OPTIONS.map((option) => (
                          <SelectItem key={option} value={option}>{option}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="edit-serviceState" className="text-right">{lt('Service State')}</Label>
                  <div className="col-span-3">
                    <Select
                      value={formData.serviceState || undefined}
                      onValueChange={(value) => setFormData({ ...formData, serviceState: value })}
                    >
                      <SelectTrigger id="edit-serviceState">
                        <SelectValue placeholder={lt('Select service state')} />
                      </SelectTrigger>
                      <SelectContent>
                        {SERVICE_STATE_OPTIONS.map((option) => (
                          <SelectItem key={option} value={option}>{option}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {/* Counteragent - mandatory */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="edit-counteragent" className="text-right">{lt('Counteragent *')}</Label>
                  <div className="col-span-3">
                    <Combobox
                      options={counteragentsList.map(c => ({ value: c.counteragentUuid, label: c.name, keywords: c.name }))}
                      value={formData.counteragentUuid}
                      onValueChange={(value: string) => {
                        setFormData({...formData, counteragentUuid: value});
                        if (formErrors.counteragentUuid) setFormErrors({...formErrors, counteragentUuid: ''});
                      }}
                      placeholder={lt('Select counteragent')}
                      searchPlaceholder={lt('Search counteragents...')}
                      emptyText={lt('No counteragent found.')}
                      triggerClassName={formErrors.counteragentUuid ? 'border-red-500' : ''}
                    />
                    {formErrors.counteragentUuid && <p className="text-xs text-red-500 mt-1">{formErrors.counteragentUuid}</p>}
                  </div>
                </div>

                {/* Financial Code - mandatory */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="edit-financialCode" className="text-right">{lt('Financial Code *')}</Label>
                  <div className="col-span-3">
                    <Combobox
                      options={financialCodesList.map(fc => ({ value: fc.uuid, label: fc.validation, keywords: fc.validation }))}
                      value={formData.financialCodeUuid}
                      onValueChange={(value: string) => {
                        setFormData({...formData, financialCodeUuid: value});
                        if (formErrors.financialCodeUuid) setFormErrors({...formErrors, financialCodeUuid: ''});
                      }}
                      placeholder={lt('Select financial code')}
                      searchPlaceholder={lt('Search financial codes...')}
                      emptyText={lt('No financial code found.')}
                      triggerClassName={formErrors.financialCodeUuid ? 'border-red-500' : ''}
                    />
                    {formErrors.financialCodeUuid && <p className="text-xs text-red-500 mt-1">{formErrors.financialCodeUuid}</p>}
                  </div>
                </div>

                {/* Currency - mandatory */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="edit-currency" className="text-right">{lt('Currency *')}</Label>
                  <div className="col-span-3">
                    <Combobox
                      options={currenciesList.map(c => ({ value: c.uuid, label: c.code, keywords: c.code }))}
                      value={formData.currencyUuid}
                      onValueChange={(value: string) => {
                        setFormData({...formData, currencyUuid: value});
                        if (formErrors.currencyUuid) setFormErrors({...formErrors, currencyUuid: ''});
                      }}
                      placeholder={lt('Select currency')}
                      searchPlaceholder={lt('Search currencies...')}
                      emptyText={lt('No currency found.')}
                      triggerClassName={formErrors.currencyUuid ? 'border-red-500' : ''}
                    />
                    {formErrors.currencyUuid && <p className="text-xs text-red-500 mt-1">{formErrors.currencyUuid}</p>}
                  </div>
                </div>

                {/* State - mandatory */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="edit-state" className="text-right">{lt('State *')}</Label>
                  <div className="col-span-3">
                    <Combobox
                      options={statesList.map(s => ({ value: s.uuid, label: s.name, keywords: s.name }))}
                      value={formData.stateUuid}
                      onValueChange={(value: string) => {
                        setFormData({...formData, stateUuid: value});
                        if (formErrors.stateUuid) setFormErrors({...formErrors, stateUuid: ''});
                      }}
                      placeholder={lt('Select state')}
                      searchPlaceholder={lt('Search states...')}
                      emptyText={lt('No state found.')}
                      triggerClassName={formErrors.stateUuid ? 'border-red-500' : ''}
                    />
                    {formErrors.stateUuid && <p className="text-xs text-red-500 mt-1">{formErrors.stateUuid}</p>}
                  </div>
                </div>

                {/* Employees - optional, multi-select */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label className="text-right">{lt('Employees')}</Label>
                  <div className="col-span-3">
                    <MultiCombobox
                      options={employeesList.map(e => ({
                        value: e.counteragentUuid,
                        label: e.name,
                        keywords: e.name
                      }))}
                      value={formData.employees}
                      onValueChange={(values) => setFormData({ ...formData, employees: values })}
                      placeholder={lt('Select employees...')}
                      searchPlaceholder={lt('Search employees...')}
                      emptyText={lt('No employee found.')}
                    />
                  </div>
                </div>


                {/* Bundle Distribution */}
                {isBundleFC && (
                  <div className="grid grid-cols-4 items-center gap-4">
                    <Label className="text-right">{lt('Distribution')}</Label>
                    <div className="col-span-3">
                      <BundleDistributionGrid
                        bundleFinancialCodeUuid={formData.financialCodeUuid}
                        projectValue={parseFloat(formData.value || '0') || 0}
                        value={formData.bundleDistribution}
                        onChange={(distribution) => setFormData(prev => ({ ...prev, bundleDistribution: distribution }))}
                        disabled={isSaving}
                      />
                    </div>
                  </div>
                )}
              </div>
              <div className="flex justify-end space-x-2">
                <Button variant="outline" onClick={cancelEdit} disabled={isSaving}>{lt('Cancel')}</Button>
                <Button onClick={() => handleSave()} disabled={isSaving}>{isSaving ? lt('Saving...') : lt('Update Project')}</Button>
              </div>
            </DialogContent>
          </Dialog>

          {/* Bundle Cleanup Warning Dialog */}
          <Dialog open={isBundleCleanupWarningOpen} onOpenChange={setIsBundleCleanupWarningOpen}>
            <DialogContent className="max-w-md">
              <DialogHeader>
                <DialogTitle>{lt('Switch from Bundle to Non-Bundle FC')}</DialogTitle>
                <DialogDescription>
                  {lt('Changing to a non-bundle financial code will remove the child bundle payments for this project.')}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3 py-2 text-sm text-muted-foreground">
                {bundleCleanupData && bundleCleanupData.affectedPayments.length > 0 && (
                  <div>
                    <p className="font-medium text-foreground mb-1">{lt('Affected bundle payments (')}{bundleCleanupData.affectedPayments.length}):</p>
                    <ul className="list-disc ml-4 space-y-0.5 text-xs">
                      {bundleCleanupData.affectedPayments.map((p, i) => (
                        <li key={i}>
                          <span className="font-mono">{p.paymentId || lt('(no ID)')}</span>
                          {p.financialCode ? <span className="text-muted-foreground"> — {p.financialCode}</span> : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {bundleCleanupData && (
                  <p>
                    {lt('This will')}{' '}<strong>{lt('deactivate')}</strong> {bundleCleanupData.affectedPayments.length}{' '}{lt('bundle payment(s),')}
                    <strong>{' '}{lt('delete')}</strong> {bundleCleanupData.ledgerCount}{' '}{lt('ledger')}{' '}{bundleCleanupData.ledgerCount === 1 ? 'entry' : 'entries'}{lt(', and')}{' '}<strong>{lt('unbind')}</strong> {bundleCleanupData.bankCount}{' '}{lt('bank')}{' '}{bundleCleanupData.bankCount === 1 ? 'transaction' : 'transactions'}.
                  </p>
                )}
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" onClick={() => setIsBundleCleanupWarningOpen(false)}>{lt('Cancel')}</Button>
                <Button variant="destructive" onClick={() => { setIsBundleCleanupWarningOpen(false); handleSave(false, true); }}>
                  Confirm &amp; Save
                </Button>
              </div>
            </DialogContent>
          </Dialog>

          {/* Confirmed Entries Warning Dialog */}
          <Dialog open={isConfirmedWarningOpen} onOpenChange={setIsConfirmedWarningOpen}>
            <DialogContent className="max-w-md">
              <DialogHeader>
                <DialogTitle>{lt('Confirmed Ledger Entries')}</DialogTitle>
                <DialogDescription>
                  {lt('You are changing the project value. Some bundle payment ledger entries may be confirmed and will be skipped during proportional scaling.')}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3 py-2 text-sm text-muted-foreground">
                <p>{lt('You are changing the project value. Scaling only applies to auto-generated ledger entries (main project payment and bundle child payments). Choose how to proceed:')}</p>
                <ul className="list-disc ml-4 space-y-1">
                  <li><strong>Deconfirm &amp; Scale All</strong>{' '}{lt('— deconfirm confirmed auto-generated ledger entries first, then scale all of them proportionally.')}</li>
                  <li><strong>{lt('Scale Unconfirmed Only')}</strong>{' '}{lt('— keep all confirmed entries as-is and only scale unconfirmed ones.')}</li>
                </ul>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" onClick={() => setIsConfirmedWarningOpen(false)}>{lt('Cancel')}</Button>
                <Button variant="outline" onClick={() => { setIsConfirmedWarningOpen(false); handleSave(false); }}>
                  {lt('Scale Unconfirmed Only')}
                </Button>
                <Button onClick={() => { setIsConfirmedWarningOpen(false); handleSave(true); }}>
                  Deconfirm &amp; Scale All
                </Button>
              </div>
            </DialogContent>
          </Dialog>

          {/* Audit History Dialog */}
          <Dialog open={isAuditDialogOpen} onOpenChange={setIsAuditDialogOpen}>
            <DialogContent className="max-w-3xl max-h-[80vh] overflow-hidden flex flex-col">
              <DialogHeader>
                <DialogTitle>{lt('Audit History')}</DialogTitle>
                <DialogDescription>
                  {lt('Change history for')}{' '}{editingProject?.projectName} (ID: {editingProject?.id})
                </DialogDescription>
              </DialogHeader>
              <div className="flex-1 overflow-y-auto">
                {loadingAudit ? (
                  <div className="flex items-center justify-center py-8">
                    <div className="text-sm text-muted-foreground">{lt('Loading audit logs...')}</div>
                  </div>
                ) : auditLogs.length === 0 ? (
                  <div className="flex items-center justify-center py-8">
                    <div className="text-sm text-muted-foreground">{lt('No audit history found')}</div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {auditLogs.map((log) => (
                      <div key={log.id} className="border rounded-lg p-4 space-y-2">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center space-x-2">
                            <Badge variant={
                              log.action === 'create' ? 'default' :
                              log.action === 'update' ? 'secondary' :
                              log.action === 'delete' ? 'destructive' :
                              log.action === 'activate' ? 'success' :
                              'error'
                            }>
                              {log.action.toUpperCase()}
                            </Badge>
                            <span className="text-sm font-medium">{log.userEmail || lt('Unknown user')}</span>
                          </div>
                          <span className="text-xs text-muted-foreground">
                            {new Date(log.createdAt).toLocaleString()}
                          </span>
                        </div>
                        {log.changes && Object.keys(log.changes).length > 0 && (
                          <div className="space-y-1 pl-4 border-l-2 border-muted">
                            {Object.entries(log.changes).map(([field, change]: [string, any]) => (
                              <div key={field} className="text-sm">
                                <span className="font-medium text-foreground">{field}:</span>{' '}
                                <span className="text-red-600 line-through">{String(change.from || 'null')}</span>
                                    {' → '}
                                    <span className="text-green-600">{String(change.to || 'null')}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex justify-end pt-4 border-t">
                <Button onClick={() => setIsAuditDialogOpen(false)}>{lt('Close')}</Button>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {/* Search and Stats */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center space-x-2 max-w-sm">
          <Search className="h-4 w-4 text-muted-foreground" />
          <Input
            placeholder={lt('Search across all fields...')}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="flex-1"
          />
        </div>
        <div className="flex items-center gap-4">
          <div className="text-sm text-muted-foreground">
            {lt('Showing')}{' '}{((currentPage - 1) * pageSize) + 1}-{Math.min(currentPage * pageSize, totalRecords)}{' '}{lt('of')}{' '}{totalRecords}{' '}{lt('records')}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">{lt('Rows per page:')}</span>
            <select
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value))}
              className="border border-input rounded px-2 py-1 text-sm bg-background"
            >
              {pageSizeOptions.map(size => (
                <option key={size} value={size}>{size}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Pagination Controls */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between">
          <div className="text-sm text-muted-foreground">
            {lt('Page')}{' '}{currentPage}{' '}{lt('of')}{' '}{totalPages}
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCurrentPage(1)}
              disabled={currentPage === 1}
            >
              {lt('First')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
              disabled={currentPage === 1}
            >
              {lt('Previous')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCurrentPage(Math.min(totalPages, currentPage + 1))}
              disabled={currentPage === totalPages}
            >
              {lt('Next')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCurrentPage(totalPages)}
              disabled={currentPage === totalPages}
            >
              {lt('Last')}
            </Button>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="border border-border rounded-lg bg-card shadow-sm overflow-hidden sticky-scrollbar-container">
        <div className="overflow-x-auto sticky-scrollbar" ref={scrollRef}>
          <Table style={{ tableLayout: 'fixed', width: `${tableWidth}px` }}>
            <TableHeader className="sticky top-0 z-10">
              <TableRow className="bg-muted/30 hover:bg-muted/30">
                {visibleColumns.map((column) => (
                  <TableHead
                    key={column.key}
                    draggable={!isResizing}
                    onDragStart={(e) => handleDragStart(e, column.key)}
                    onDragOver={(e) => handleDragOver(e, column.key)}
                    onDragLeave={handleDragLeave}
                    onDrop={(e) => handleDrop(e, column.key)}
                    onDragEnd={handleDragEnd}
                    className={`${getResponsiveClass(column.responsive)} relative group bg-white transition-all ${
                      draggedColumn === column.key ? 'opacity-50' : ''
                    } ${
                      dragOverColumn === column.key ? 'border-l-4 border-l-blue-500' : ''
                    }`}
                    style={{ 
                      width: column.width,
                      cursor: isResizing ? 'col-resize' : 'grab'
                    }}
                  >
                    <div className="flex items-center justify-between min-h-[40px]">
                      <div className="flex items-center space-x-2">
                        {column.sortable ? (
                          <button
                            onClick={() => handleSort(column.key)}
                            className="flex items-center space-x-1 font-medium hover:text-primary transition-colors"
                          >
                            <span><ColumnName label={column.label} /></span>
                            {getSortIcon(column.key)}
                          </button>
                        ) : (
                          <span className="font-medium"><ColumnName label={column.label} /></span>
                        )}
                        {column.filterable && (
                          <ColumnFilterPopover
                            columnKey={column.key}
                            columnLabel={column.label}
                            values={getUniqueValues(column.key)}
                            activeFilters={columnFilters.get(column.key)?.mode === 'facet' ? (columnFilters.get(column.key) as any).values : new Set()}
                            activeFilter={columnFilters.get(column.key)}
                            columnFormat={column.format as ColumnFormat | undefined}
                            onAdvancedFilterChange={(filter) => handleFilterChange(column.key, filter)}
                            onFilterChange={(values) => {
                              handleFilterChange(column.key, values.size > 0 ? { mode: 'facet', values } : null);
                            }}
                            onSort={(direction) => {
                              setSortField(column.key);
                              setSortDirection(direction);
                            }}
                          />
                        )}
                      </div>
                      
                      {/* Resize handle - centered on column border */}
                      <div
                        className="absolute top-0 bottom-0 w-4 cursor-col-resize hover:bg-blue-400/30 active:bg-blue-500/50 transition-colors"
                        style={{ 
                          right: '-8px',
                          zIndex: 30 
                        }}
                        draggable={false}
                        onMouseDown={(e) => {
                          console.log('[Resize] MouseDown on column:', column.key, 'startX:', e.clientX, 'startWidth:', column.width);
                          e.preventDefault();
                          e.stopPropagation();
                          setIsResizing({
                            column: column.key,
                            startX: e.clientX,
                            startWidth: column.width
                          });
                        }}
                        onClick={(e) => {
                          // Prevent click from bubbling to sort
                          e.stopPropagation();
                        }}
                        title={lt('Drag to resize column')}
                      >
                        {/* Visual indicator line at center */}
                        <div className="absolute left-1/2 -translate-x-1/2 top-0 bottom-0 w-[2px] bg-gray-300 hover:bg-blue-500 transition-colors" />
                      </div>
                    </div>
                  </TableHead>
                ))}
                <TableHead className="w-40 bg-white"><ColumnName label="Actions" /></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginatedProjects.map((project) => (
                <TableRow key={project.id} className="hover:bg-muted/50 transition-colors">
                  {visibleColumns.map((column) => (
                    <TableCell
                      key={column.key}
                      className={`${getResponsiveClass(column.responsive)} relative bg-white`}
                      style={{ width: column.width }}
                    >
                      <div className="py-1 overflow-hidden text-ellipsis whitespace-nowrap">
                        {column.key === 'id' ? (
                          <span className="text-sm">{project.id}</span>
                        ) : column.key === 'createdAt' ? (
                          <span className="text-sm">{formatDateDisplay(project.createdAt)}</span>
                        ) : column.key === 'updatedAt' ? (
                          <span className="text-sm">{formatDateDisplay(project.updatedAt)}</span>
                        ) : column.key === 'projectUuid' ? (
                          <span className="text-sm">{project.projectUuid}</span>
                        ) : column.key === 'projectName' ? (
                          <span className="text-sm font-medium">{project.projectName}</span>
                        ) : column.key === 'date' ? (
                          <span className="text-sm">{formatDateDisplay(project.date)}</span>
                        ) : column.key === 'value' ? (
                          <span className="text-sm">{Number(project.value).toLocaleString()}</span>
                        ) : column.key === 'totalPayments' ? (
                          <span className="text-sm">
                            {project.totalPayments !== null && project.totalPayments !== undefined
                              ? Number(project.totalPayments).toLocaleString()
                              : '-'}
                          </span>
                        ) : column.key === 'balance' ? (
                          <span className="text-sm">
                            {project.balance !== null && project.balance !== undefined
                              ? Number(project.balance).toLocaleString()
                              : '-'}
                          </span>
                        ) : column.key === 'oris1630' ? (
                          <span className="text-sm">{project.oris1630 || '-'}</span>
                        ) : column.key === 'counteragent' ? (
                          <span className="text-sm">{project.counteragent || '-'}</span>
                        ) : column.key === 'insiderName' ? (
                          <span className="text-sm">{project.insiderName || ''}</span>
                        ) : column.key === 'financialCode' ? (
                          <span className="text-sm">{project.financialCode || '-'}</span>
                        ) : column.key === 'currency' ? (
                          <span className="text-sm">{project.currency || '-'}</span>
                        ) : column.key === 'state' ? (
                          <span className="text-sm">{project.state || '-'}</span>
                        ) : column.key === 'contractNo' ? (
                          <span className="text-sm">{project.contractNo || '-'}</span>
                        ) : column.key === 'projectIndex' ? (
                          <span className="text-sm">{project.projectIndex || '-'}</span>
                        ) : column.key === 'counteragentUuid' ? (
                          <span className="text-sm">{project.counteragentUuid}</span>
                        ) : column.key === 'financialCodeUuid' ? (
                          <span className="text-sm">{project.financialCodeUuid}</span>
                        ) : column.key === 'currencyUuid' ? (
                          <span className="text-sm">{project.currencyUuid}</span>
                        ) : column.key === 'stateUuid' ? (
                          <span className="text-sm">{project.stateUuid}</span>
                        ) : column.key === 'employees' ? (
                          <span className="text-sm">
                            {project.employees && project.employees.length > 0 
                              ? project.employees.map(e => e.employeeName).join(', ')
                              : '-'}
                          </span>
                        ) : (
                          <span className="text-sm">-</span>
                        )}
                      </div>
                    </TableCell>
                  ))}
                  <TableCell className="w-40">
                    <div className="flex items-center space-x-1">
                      <ProjectAttachments
                        projectUuid={project.projectUuid}
                        projectName={project.projectName}
                        className="!gap-0"
                        triggerTitle="Project attachments"
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          if (!project.counteragentUuid) return;
                          window.open(`/counteragent-statement/${project.counteragentUuid}`, '_blank', 'noopener,noreferrer');
                        }}
                        className="h-7 w-7 p-0"
                        title={project.counteragentUuid ? lt('Open counteragent statement') : lt('Counteragent statement unavailable')}
                        disabled={!project.counteragentUuid}
                      >
                        <User className="h-4 w-4" />
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => window.open(`/dictionaries/projects/${project.projectUuid}/jobs`, '_blank', 'noopener,noreferrer')}
                        className="h-7 w-7 p-0"
                        title={lt('Jobs of this project')}
                      >
                        <Briefcase className="h-3 w-3" />
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => startEdit(project)}
                        className="h-7 w-7 p-0"
                        title={lt('Edit project')}
                      >
                        <Edit2 className="h-3 w-3" />
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => viewAuditLog(project)}
                        className="h-7 w-7 p-0"
                        title={lt('View audit history')}
                      >
                        <Info className="h-3 w-3" />
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => deleteProject(project)}
                        className="h-7 w-7 p-0 hover:bg-red-50 hover:border-red-300"
                        title={lt('Delete project')}
                      >
                        <Trash2 className="h-3 w-3 text-red-600" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>

      {/* Empty state */}
      {sortedProjects.length === 0 && (
        <div className="text-center py-12">
          <div className="text-muted-foreground">
            {searchTerm || activeFilterCount > 0 ? (
              <>
                <p className="text-lg font-medium mb-2">{lt('No projects found')}</p>
                <p className="text-sm">{lt('Try adjusting your search or filters')}</p>
              </>
            ) : (
              <>
                <p className="text-lg font-medium mb-2">{lt('No projects added yet')}</p>
                <p className="text-sm">{lt('Get started by adding your first project')}</p>
              </>
            )}
          </div>
        </div>
      )}

      {/* Active filters indicator */}
      <div className="flex items-center space-x-2 text-sm">
        {activeFilterCount > 0 && (
          <>
            <span className="text-muted-foreground">{lt('Active filters:')}</span>
            {Array.from(columnFilters.entries()).map(([column, filter]) => (
                <Badge key={column} variant="secondary" className="text-xs">
                  {ltx(columns.find(c => c.key === column)?.label)}: {filter.mode === 'facet' ? filter.values.size : 1}
                </Badge>
            ))}
          </>
        )}
        <ClearFiltersButton
          activeCount={activeFilterCount + (searchTerm.trim() ? 1 : 0)}
          label="Clear All"
          onClear={() => {
            clearFilters();
            setSearchTerm('');
          }}
          className="h-6 px-2 text-xs"
        />
      </div>
    </div>
  );
}
export default ProjectsTable;


