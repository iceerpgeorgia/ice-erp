import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { 
  Search, 
  Plus, 
  Edit2, 
  Check, 
  X, 
  Filter, 
  ArrowUpDown, 
  ArrowUp, 
  ArrowDown,
  Settings,
  Eye,
  EyeOff,
  Info,
  Download,
} from 'lucide-react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Badge } from './ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from './ui/dialog';
import { Label } from './ui/label';
import { Switch } from './ui/switch';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { Checkbox } from './ui/checkbox';
import { ColumnFilterPopover } from './shared/column-filter-popover';
import { ClearFiltersButton } from './shared/clear-filters-button';
import { useTableFilters } from './shared/use-table-filters';
import { dropSavedFilterOnce } from './shared/table-filters';
import type { ColumnFormat } from './shared/table-filters';
import { exportRowsToXlsx } from '@/lib/export-xlsx';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import { Combobox } from '@/components/ui/combobox';
import { CounteragentFormDialog } from './CounteragentFormDialog';
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from './ui/table';
import { ColumnName, T, lt, ltx } from '@/lib/i18n/client';

// FEATURE FLAG: Set to true to use new form, false to use old form
const USE_NEW_FORM = true;



export type Counteragent = {
  id: number;
  createdAt: string;
  updatedAt: string;
  ts: string;
  counteragentUuid: string;
  name: string;
  identificationNumber: string | null;
  birthOrIncorporationDate: string | null;
  entityType: string | null;
  sex: string | null;
  pensionScheme: boolean | null;
  country: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  zipCode: string | null;
  iban: string | null;
  swift: string | null;
  director: string | null;
  directorId: string | null;
  email: string | null;
  phone: string | null;
  orisId: string | null;
  defaultCostFcUuid: string | null;
  defaultCostFc: string | null;
  counteragent: string | null;
  countryUuid: string | null;
  entityTypeUuid: string | null;
  internalNumber: string | null;
  isActive: boolean;
  isEmploye: boolean | null;
  wasEmploye: boolean | null;
  insider: boolean;
  insiderUuid: string | null;
  insiderName: string | null;
};

type ColumnKey = keyof Counteragent;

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
  { key: 'ts', label: 'Timestamp', width: 140, visible: false, sortable: true, filterable: true, format: 'datetime', responsive: 'lg' },
  { key: 'counteragentUuid', label: 'UUID', width: 200, visible: false, sortable: true, filterable: true, responsive: 'xl' },
  { key: 'name', label: 'Name', width: 200, visible: true, sortable: true, filterable: true },
  { key: 'identificationNumber', label: 'ID Number', width: 150, visible: true, sortable: true, filterable: true },
  { key: 'birthOrIncorporationDate', label: 'Birth/Inc Date', width: 140, visible: true, sortable: true, filterable: true, format: 'date' },
  { key: 'entityType', label: 'Entity Type', width: 130, visible: true, sortable: true, filterable: true },
  { key: 'sex', label: 'Sex', width: 80, visible: false, sortable: true, filterable: true },
  { key: 'pensionScheme', label: 'Pension', width: 100, visible: false, sortable: true, filterable: true },
  { key: 'country', label: 'Country', width: 100, visible: true, sortable: true, filterable: true },
  { key: 'addressLine1', label: 'Address 1', width: 180, visible: true, sortable: true, filterable: true },
  { key: 'addressLine2', label: 'Address 2', width: 180, visible: false, sortable: true, filterable: true },
  { key: 'zipCode', label: 'Zip', width: 90, visible: false, sortable: true, filterable: true },
  { key: 'iban', label: 'IBAN', width: 150, visible: false, sortable: true, filterable: true },
  { key: 'swift', label: 'SWIFT', width: 120, visible: false, sortable: true, filterable: true },
  { key: 'director', label: 'Director', width: 150, visible: false, sortable: true, filterable: true },
  { key: 'directorId', label: 'Director ID', width: 120, visible: false, sortable: true, filterable: true },
  { key: 'email', label: 'Email', width: 180, visible: true, sortable: true, filterable: true },
  { key: 'phone', label: 'Phone', width: 130, visible: true, sortable: true, filterable: true },
  { key: 'orisId', label: 'ORIS ID', width: 120, visible: false, sortable: true, filterable: true },
  { key: 'defaultCostFc', label: 'Default Cost Code', width: 220, visible: true, sortable: true, filterable: true },
  { key: 'counteragent', label: 'Counteragent', width: 150, visible: false, sortable: true, filterable: true },
  { key: 'countryUuid', label: 'Country UUID', width: 200, visible: false, sortable: true, filterable: true },
  { key: 'entityTypeUuid', label: 'Entity Type UUID', width: 200, visible: false, sortable: true, filterable: true },
  { key: 'internalNumber', label: 'Internal #', width: 120, visible: true, sortable: true, filterable: true },
  { key: 'isActive', label: 'Status', width: 100, visible: true, sortable: true, filterable: true },
  { key: 'isEmploye', label: 'Is Employee', width: 120, visible: true, sortable: true, filterable: true },
  { key: 'wasEmploye', label: 'Was Employee', width: 130, visible: false, sortable: true, filterable: true },
  { key: 'insider', label: 'Is Insider', width: 110, visible: true, sortable: true, filterable: true },
  { key: 'insiderName', label: 'Insider', width: 180, visible: true, sortable: true, filterable: true },
  { key: 'insiderUuid', label: 'Insider UUID', width: 200, visible: false, sortable: true, filterable: true }
];

const COLUMNS_STORAGE_KEY = 'counteragents-table-columns-v2';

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

// Helper function to map API response to Counteragent with proper defaults
const mapCounteragentData = (row: any): Counteragent => ({
  id: row.id || row.ID,
  createdAt: row.created_at || row.createdAt || '',
  updatedAt: row.updated_at || row.updatedAt || '',
  ts: row.ts || row.TS || '',
  counteragentUuid: row.counteragent_uuid || row.counteragentUuid || '',
  name: row.name || row.NAME || '',
  identificationNumber: row.identification_number || row.identificationNumber || null,
  birthOrIncorporationDate: row.birth_or_incorporation_date || row.birthOrIncorporationDate || null,
  entityType: row.entity_type || row.entityType || null,
  sex: row.sex || row.SEX || null,
  pensionScheme: row.pension_scheme || row.pensionScheme || null,
  country: row.country || row.COUNTRY || null,
  addressLine1: row.address_line_1 || row.addressLine1 || null,
  addressLine2: row.address_line_2 || row.addressLine2 || null,
  zipCode: row.zip_code || row.zipCode || null,
  iban: row.iban || row.IBAN || null,
  swift: row.swift || row.SWIFT || null,
  director: row.director || row.DIRECTOR || null,
  directorId: row.director_id || row.directorId || null,
  email: row.email || row.EMAIL || null,
  phone: row.phone || row.PHONE || null,
  orisId: row.oris_id || row.orisId || null,
  defaultCostFcUuid: row.default_cost_fc_uuid || row.defaultCostFcUuid || null,
  defaultCostFc: row.default_cost_fc || row.defaultCostFc || null,
  counteragent: row.counteragent || row.COUNTERAGENT || null,
  countryUuid: row.country_uuid || row.countryUuid || null,
  entityTypeUuid: row.entity_type_uuid || row.entityTypeUuid || null,
  internalNumber: row.internal_number || row.internalNumber || null,
  isActive: row.is_active ?? row.isActive ?? true,
  isEmploye: row.is_emploee ?? row.isEmploye ?? null,
  wasEmploye: row.was_emploee ?? row.wasEmploye ?? null,
  insider: row.insider ?? false,
  insiderName: row.insider_name || row.insiderName || null,
  insiderUuid: row.insider_uuid ?? row.insiderUuid ?? null,
});

const getApiErrorMessage = async (response: Response, fallback: string): Promise<string> => {
  try {
    const text = await response.text();
    if (!text) return fallback;
    try {
      const parsed = JSON.parse(text);
      if (parsed?.error && typeof parsed.error === 'string') return parsed.error;
    } catch {
      // Non-JSON response.
    }
    return text;
  } catch {
    return fallback;
  }
};

// Normalization helpers to handle snake_case API responses
const normalizeEntityType = (et: any) => ({
  entityTypeUuid: et.entity_type_uuid || et.entity_type_uuid,
  entityType: et.name_ka || et.name_ka || et.entityType,
  id: et.id,
  isNaturalPerson: et.is_natural_person ?? et.isNaturalPerson ?? false,
  isIdExempt: et.is_id_exempt ?? et.isIdExempt ?? false,
});

const normalizeCountry = (c: any) => ({
  countryUuid: c.country_uuid || c.countryUuid,
  country: c.country,
  id: c.id
});

export function CounteragentsTable({ data, initialSearch }: { data?: Counteragent[]; initialSearch?: string }) {
  const [entityTypes, setEntityTypes] = useState<Counteragent[]>(data ?? []);
  // Dropdown data - API returns snake_case field names
  const [entityTypesList, setEntityTypesList] = useState<Array<{id: number, name_ka: string, entity_type_uuid: string, is_natural_person?: boolean, is_id_exempt?: boolean}>>([]);
  const [countriesList, setCountriesList] = useState<Array<{id: number, country: string, country_uuid: string}>>([]);
  // Default Cost Code options: cost codes (is_income = false) without child codes.
  const [costCodesList, setCostCodesList] = useState<Array<{ uuid: string; code: string; name: string }>>([]);
  const [insidersList, setInsidersList] = useState<Array<{ counteragent_uuid: string; counteragent?: string | null; name?: string | null }>>([]);
  
  // Horizontal scroll synchronization between the table and a sticky bottom scroller
  const scrollRef = useRef<HTMLDivElement>(null);
  const bottomScrollRef = useRef<HTMLDivElement>(null);
  const [needsBottomScroller, setNeedsBottomScroller] = useState(false);
  const [scrollContentWidth, setScrollContentWidth] = useState(0);
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isAuditDialogOpen, setIsAuditDialogOpen] = useState(false);
  const [editingEntityType, setEditingEntityType] = useState<Counteragent | null>(null);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const filtersStorageKey = 'counteragents-table:column-filters';
  // Insiders are shown by their short name since 2026-12-29.
  useState(() => dropSavedFilterOnce(filtersStorageKey, 'insiderName', `${filtersStorageKey}:insider-short-names`));
  const [isExporting, setIsExporting] = useState(false);
  
  // Initialize columns from localStorage or use defaults
  const [columns, setColumns] = useState<ColumnConfig[]>(() => {
    if (typeof window !== 'undefined') {
      const savedColumns = localStorage.getItem(COLUMNS_STORAGE_KEY);
      if (savedColumns) {
        try {
          const parsed = JSON.parse(savedColumns) as ColumnConfig[];
          const byKey = new Map(parsed.map((col) => [col.key, col]));
          return defaultColumns.map((col) => byKey.get(col.key) ?? col);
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
  
  // Form state with validation
  const [formData, setFormData] = useState({
    name: '',
    identificationNumber: '',
    birthOrIncorporationDate: '',
    entityType: '',
    entityTypeUuid: '', // Track UUID for conditional logic
    sex: '',
    pensionScheme: '',
    country: '',
    countryUuid: '', // Track UUID for auto-fill
    addressLine1: '',
    addressLine2: '',
    zipCode: '',
    iban: '',
    swift: '',
    director: '',
    directorId: '',
    email: '',
    phone: '',
    orisId: '',
    defaultCostFcUuid: '',
    isActive: true,
    isEmploye: false,
    wasEmploye: false,
    insider: false,
    insiderUuid: '',
  });

  const selectedEntityType = entityTypesList.find(et => et.entity_type_uuid === formData.entityTypeUuid);
  const isNaturalPerson = !!selectedEntityType?.is_natural_person;
  const isIdExempt = !!selectedEntityType?.is_id_exempt;

  useEffect(() => {
    if (!isNaturalPerson && (formData.sex || formData.pensionScheme)) {
      setFormData(prev => ({
        ...prev,
        sex: '',
        pensionScheme: '',
      }));
    }
  }, [isNaturalPerson, formData.sex, formData.pensionScheme]);
  
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  
  const pageSizeOptions = [50, 100, 200, 500, 1000];

  const {
    filters: columnFilters,
    searchTerm,
    sortColumn: sortField,
    sortDirection,
    currentPage,
    pageSize,
    sortedData: sortedCounterAgents,
    paginatedData: paginatedCounterAgents,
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
  } = useTableFilters<Counteragent, ColumnKey>({
    data: entityTypes,
    columns,
    defaultSortColumn: 'createdAt',
    defaultSortDirection: 'desc',
    filtersStorageKey,
    pageSize: 100,
  });

  // Set initial search from prop
  useEffect(() => {
    if (initialSearch) setSearchTerm(initialSearch);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Respond to external data updates
  useEffect(() => {
    if (data) setEntityTypes(data);
  }, [data]);

  // Fetch entity types and countries for dropdowns
  useEffect(() => {
    const fetchDropdownData = async () => {
      try {
        // Fetch entity types
        const entityTypesRes = await fetch('/api/entity-types');
        if (entityTypesRes.ok) {
          const entityTypesData = await entityTypesRes.json();
          setEntityTypesList(entityTypesData);
        }
        
        const costCodesRes = await fetch('/api/financial-codes?isIncome=false&leafOnly=true');
        if (costCodesRes.ok) {
          const costCodesData = await costCodesRes.json();
          setCostCodesList(Array.isArray(costCodesData) ? costCodesData.filter((c: any) => c.uuid) : []);
        }

        // Fetch countries
        const countriesRes = await fetch('/api/countries');
        if (countriesRes.ok) {
          const countriesData = await countriesRes.json();
          setCountriesList(countriesData);
        }

        const insidersRes = await fetch('/api/counteragents');
        if (insidersRes.ok) {
          const insidersData = await insidersRes.json();
          const insiderOptions = (Array.isArray(insidersData) ? insidersData : []).filter(
            (counteragent: any) => counteragent.insider === true
          );
          setInsidersList(insiderOptions);
        }

      } catch (error) {
        console.error('Failed to fetch dropdown data:', error);
      }
    };
    
    fetchDropdownData();
  }, []);

  // Measure scroll content width and whether a horizontal scrollbar is needed
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const measure = () => {
      const sw = el.scrollWidth;
      const cw = el.clientWidth;
      const needs = sw > cw + 1;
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
  }, [entityTypes, columns]);

  // Sync scroll positions between main table scroller and bottom scroller
  useEffect(() => {
    // Small delay to ensure refs are attached after portal renders
    const timer = setTimeout(() => {
      const top = scrollRef.current;
      const bottom = bottomScrollRef.current;

      if (!top || !bottom) return;

      let isSyncing = false;
      const syncFromTop = () => {
        if (isSyncing) return;
        isSyncing = true;
        bottom.scrollLeft = top.scrollLeft;
        isSyncing = false;
      };
      const syncFromBottom = () => {
        if (isSyncing) return;
        isSyncing = true;
        top.scrollLeft = bottom.scrollLeft;
        isSyncing = false;
      };
      
      top.addEventListener('scroll', syncFromTop, { passive: true });
      bottom.addEventListener('scroll', syncFromBottom, { passive: true });
      
      // Initialize positions to match
      bottom.scrollLeft = top.scrollLeft;
      
      return () => {
        top.removeEventListener('scroll', syncFromTop);
        bottom.removeEventListener('scroll', syncFromBottom);
      };
    }, 100);
    
    return () => clearTimeout(timer);
  }, [scrollContentWidth]);

  // Save column settings to localStorage
  useEffect(() => {
    localStorage.setItem(COLUMNS_STORAGE_KEY, JSON.stringify(columns));
  }, [columns]);

  // Mouse events for column resizing
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizing) return;
      
      const diff = e.clientX - isResizing.startX;
      const newWidth = Math.max(60, isResizing.startWidth + diff);

      setColumns(cols => cols.map(col => 
        col.key === isResizing.column 
          ? { ...col, width: newWidth }
          : col
      ));
    };

    const handleMouseUp = () => {
      setIsResizing(null);
    };

    if (isResizing) {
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

  // Form validation with conditional logic based on entity_type_uuid
  const validateForm = async () => {
    const errors: Record<string, string> = {};
    const entityTypeUuid = formData.entityTypeUuid;
    const selectedEntityType = entityTypesList.find(et => et.entity_type_uuid === entityTypeUuid);
    const isNaturalPerson = !!selectedEntityType?.is_natural_person;
    const isExempt = !!selectedEntityType?.is_id_exempt;
    
    // 1. Name - always mandatory
    if (!formData.name.trim()) {
      errors.name = 'Name is required';
    }
    
    // 2. Entity Type - always mandatory
    if (!formData.entityType.trim()) {
      errors.entityType = 'Entity Type is required';
    }
    
    // 3. Country - always mandatory
    if (!formData.country.trim()) {
      errors.country = 'Country is required';
    }
    
    // 4. Identification Number - conditional mandatory and validation
    if (!isExempt && !formData.identificationNumber?.trim()) {
      errors.identificationNumber = 'ID Number is required';
    } else if (formData.identificationNumber?.trim()) {
      // Validation based on entity type
      if (isNaturalPerson) {
        // 11 digits for natural persons
        if (!/^\d{11}$/.test(formData.identificationNumber)) {
          errors.identificationNumber = 'ID Number must be exactly 11 digits';
        }
      } else if (!isExempt) {
        // 9 digits for legal entities
        if (!/^\d{9}$/.test(formData.identificationNumber)) {
          errors.identificationNumber = 'ID Number must be exactly 9 digits';
        }
      }
      
      // Check for duplicates (except for exempt types)
      if (!isExempt && formData.identificationNumber?.trim()) {
        try {
          const response = await fetch('/api/counteragents');
          if (response.ok) {
            const allCounteragents = await response.json();
            const duplicate = allCounteragents.find((c: any) => 
              c.identification_number === formData.identificationNumber &&
              c.id !== editingEntityType?.id
            );
            if (duplicate) {
              errors.identificationNumber = 'This ID Number already exists';
            }
          }
        } catch (error) {
          console.error('Error checking duplicate ID:', error);
        }
      }
    }
    
    // 5. Birth or Incorporation Date - OPTIONAL (no longer mandatory)
    // Removed mandatory validation per user request
    
    // 6. Sex and Pension Scheme - conditional mandatory for natural persons
    if (isNaturalPerson) {
      if (!formData.sex) {
        errors.sex = 'Sex is required for natural persons';
      } else if (!['Male', 'Female'].includes(formData.sex)) {
        errors.sex = 'Sex must be Male or Female';
      }
      if (!formData.pensionScheme) {
        errors.pensionScheme = 'Pension Scheme is required for natural persons';
      }
    }
    
    // 8. Email validation (optional but if provided should be valid)
    if (formData.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
      errors.email = 'Invalid email format';
    }
    
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  // Auto-calculation helpers
  const calculateInternalNumber = (id: number): string => {
    // Format: "ICE" + REPT(0, 6-len(id)) + id
    // Example: id=5 -> "ICE000005", id=3285 -> "ICE003285"
    const idStr = id.toString();
    const zeros = '0'.repeat(Math.max(0, 6 - idStr.length));
    return `ICE${zeros}${idStr}`;
  };

  const calculateCounteragent = (name: string, idNumber: string, internalNumber: string, entityTypeName: string): string => {
    // Format: name & "(ს.კ. " & if(identification_number<>"", identification_number, internal_number) & " - " & entity_type_name_ka
    const displayId = idNumber || internalNumber;
    return `${name}(ს.კ. ${displayId} - ${entityTypeName})`;
  };

  // Handler for entity type dropdown change
  const handleEntityTypeChange = (entityTypeUuid: string) => {
    // Combobox now passes entityTypeUuid directly as the value
    const selectedEntityType = entityTypesList.find(et => et.entity_type_uuid === entityTypeUuid);
    const isNaturalPerson = !!selectedEntityType?.is_natural_person;
    const shouldClearSex = !isNaturalPerson;
    const shouldClearPension = !isNaturalPerson;
    
    setFormData({
      ...formData,
      entityType: selectedEntityType?.name_ka || '',
      entityTypeUuid: entityTypeUuid,
      sex: shouldClearSex ? '' : formData.sex,
      pensionScheme: shouldClearPension ? '' : formData.pensionScheme,
    });
    
    // Clear related errors
    if (formErrors.entityType) {
      setFormErrors({...formErrors, entityType: ''});
    }
  };

  // Handler for country dropdown change
  const handleCountryChange = (countryUuid: string) => {
    // Combobox now passes countryUuid directly as the value
    const selectedCountry = countriesList.find(
      c => (c as any).country_uuid === countryUuid || (c as any).countryUuid === countryUuid
    );
    
    setFormData({
      ...formData,
      country: selectedCountry?.country || '',
      countryUuid: countryUuid,
    });
    
    // Clear error
    if (formErrors.country) {
      setFormErrors({...formErrors, country: ''});
    }
  };

  const handleExportXlsx = () => {
    if (sortedCounterAgents.length === 0) return;
    setIsExporting(true);
    try {
      const fileName = `counteragents_${new Date().toISOString().slice(0, 10)}.xlsx`;
      exportRowsToXlsx({
        rows: sortedCounterAgents,
        columns,
        fileName,
        sheetName: 'Counteragents',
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

  const handleSave = async () => {
    if (!(await validateForm())) return;
    
    if (editingEntityType) {
      // Update existing via API
      try {
        const response = await fetch(`/api/counteragents?id=${editingEntityType.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: formData.name,
            identification_number: formData.identificationNumber || null,
            birth_or_incorporation_date: (() => { if (!formData.birthOrIncorporationDate) return null; const bm = formData.birthOrIncorporationDate.match(/^(\d{2})\.(\d{2})\.(\d{4})$/); return bm ? `${bm[3]}-${bm[2]}-${bm[1]}` : formData.birthOrIncorporationDate; })(),
            sex: formData.sex || null,
            pension_scheme: formData.pensionScheme === 'true' ? true : formData.pensionScheme === 'false' ? false : null,
            // Don't send country/entity_type - let trigger populate from UUIDs
            address_line_1: formData.addressLine1 || null,
            address_line_2: formData.addressLine2 || null,
            zip_code: formData.zipCode || null,
            iban: formData.iban || null,
            swift: formData.swift || null,
            director: formData.director || null,
            director_id: formData.directorId || null,
            email: formData.email || null,
            phone: formData.phone || null,
            oris_id: formData.orisId || null,
            default_cost_fc_uuid: formData.defaultCostFcUuid || null,
            country_uuid: formData.countryUuid || undefined,
            entity_type_uuid: formData.entityTypeUuid || undefined,
            is_active: formData.isActive,
            is_emploee: formData.isEmploye || false,
            was_emploee: formData.wasEmploye || false,
            insider: formData.insider || false,
            insider_uuid: formData.insider ? (formData.insiderUuid || null) : null
          })
        });
        
        if (!response.ok) {
          const error = await response.json();
          console.error('[Edit] API error:', error);
          
          // Handle specific error cases
          if (response.status === 409) {
            // Duplicate identification number
            setFormErrors({
              ...formErrors,
              identificationNumber: error.error || 'This identification number already exists'
            });
            return;
          }
          
          alert(lt('Failed to update: {v0}', { v0: error.error || 'Unknown error' }));
          return;
        }
        
        const updated = await response.json();
        const transformedUpdate: Counteragent = mapCounteragentData(updated);
        
        // Update local state with transformed response
        setEntityTypes(entityTypes.map(counteragent =>
          counteragent.id === editingEntityType.id ? transformedUpdate : counteragent
        ));
        
        setIsEditDialogOpen(false);
        setEditingEntityType(null);
      } catch (error) {
        console.error('[Edit] Network error:', error);
        alert(lt('Failed to update counteragent. Please try again.'));
        return;
      }
    } else {
      // Add new via API
      try {
        const response = await fetch('/api/counteragents', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: formData.name,
            identification_number: formData.identificationNumber || null,
            birth_or_incorporation_date: (() => { if (!formData.birthOrIncorporationDate) return null; const bm = formData.birthOrIncorporationDate.match(/^(\d{2})\.(\d{2})\.(\d{4})$/); return bm ? `${bm[3]}-${bm[2]}-${bm[1]}` : formData.birthOrIncorporationDate; })(),
            sex: formData.sex || null,
            pension_scheme: formData.pensionScheme === 'true' ? true : formData.pensionScheme === 'false' ? false : null,
            // Don't send country/entity_type - let trigger populate from UUIDs
            address_line_1: formData.addressLine1 || null,
            address_line_2: formData.addressLine2 || null,
            zip_code: formData.zipCode || null,
            iban: formData.iban || null,
            swift: formData.swift || null,
            director: formData.director || null,
            director_id: formData.directorId || null,
            email: formData.email || null,
            phone: formData.phone || null,
            oris_id: formData.orisId || null,
            default_cost_fc_uuid: formData.defaultCostFcUuid || null,
            country_uuid: formData.countryUuid || undefined,
            entity_type_uuid: formData.entityTypeUuid || undefined,
            is_active: formData.isActive,
            is_emploee: formData.isEmploye || false,
            was_emploee: formData.wasEmploye || false,
            insider: formData.insider || false,
            insider_uuid: formData.insider ? (formData.insiderUuid || null) : null
          })
        });
        
        if (!response.ok) {
          const error = await response.json();
          console.error('[Add] API error:', error);
          
          // Handle specific error cases
          if (response.status === 409) {
            // Duplicate identification number
            setFormErrors({
              ...formErrors,
              identificationNumber: error.error || 'This identification number already exists'
            });
            return;
          }
          
          alert(lt('Failed to add: {v0}', { v0: error.error || 'Unknown error' }));
          return;
        }
        
        const created = await response.json();
        
        // Fetch fresh data from API to get all fields properly formatted
        const refreshResponse = await fetch('/api/counteragents');
        const refreshedData = await refreshResponse.json();
        const mappedData = refreshedData.map(mapCounteragentData);
        setEntityTypes(mappedData);
        
        setIsAddDialogOpen(false);
      } catch (error) {
        console.error('[Add] Network error:', error);
        alert(lt('Failed to add counteragent. Please try again.'));
        return;
      }
    }
    
    resetForm();
  };

  const resetForm = () => {
    setFormData({
      name: '',
      identificationNumber: '',
      birthOrIncorporationDate: '',
      entityType: '',
      entityTypeUuid: '',
      sex: '',
      pensionScheme: '',
      country: '',
      countryUuid: '',
      addressLine1: '',
      addressLine2: '',
      zipCode: '',
      iban: '',
      swift: '',
      director: '',
      directorId: '',
      email: '',
      phone: '',
      orisId: '',
      defaultCostFcUuid: '',
      isActive: true,
      isEmploye: false,
      wasEmploye: false,
      insider: false,
      insiderUuid: '',
    });
    setFormErrors({});
  };

  const startEdit = (counteragent: Counteragent) => {
    setEditingEntityType(counteragent);
    // Format date to DD.MM.YYYY for display
    const formatDateForInput = (dateStr: string | null) => {
      if (!dateStr) return '';
      try {
        const date = new Date(dateStr);
        if (isNaN(date.getTime())) return '';
        const d = String(date.getDate()).padStart(2, '0');
        const m = String(date.getMonth() + 1).padStart(2, '0');
        return `${d}.${m}.${date.getFullYear()}`;
      } catch {
        return '';
      }
    };
    setFormData({
      name: counteragent.name,
      identificationNumber: counteragent.identificationNumber || '',
      birthOrIncorporationDate: formatDateForInput(counteragent.birthOrIncorporationDate),
      entityType: counteragent.entityType || '',
      entityTypeUuid: counteragent.entityTypeUuid || '',
      sex: counteragent.sex || '',
      pensionScheme: counteragent.pensionScheme === true ? 'true' : counteragent.pensionScheme === false ? 'false' : '',
      country: counteragent.country || '',
      countryUuid: counteragent.countryUuid || '',
      addressLine1: counteragent.addressLine1 || '',
      addressLine2: counteragent.addressLine2 || '',
      zipCode: counteragent.zipCode || '',
      iban: counteragent.iban || '',
      swift: counteragent.swift || '',
      director: counteragent.director || '',
      directorId: counteragent.directorId || '',
      email: counteragent.email || '',
      phone: counteragent.phone || '',
      orisId: counteragent.orisId || '',
      defaultCostFcUuid: counteragent.defaultCostFcUuid || '',
      isActive: counteragent.isActive ?? true,
      isEmploye: counteragent.isEmploye ?? false,
      wasEmploye: counteragent.wasEmploye ?? false,
      insider: counteragent.insider ?? false,
      insiderUuid: counteragent.insiderUuid || '',
    });
    setFormErrors({});
    setIsEditDialogOpen(true);
  };

  const cancelEdit = () => {
    setEditingEntityType(null);
    setIsEditDialogOpen(false);
    resetForm();
  };

  const deleteEntityType = (id: number) => {
    setEntityTypes(entityTypes.filter(c => c.id !== id));
  };

  const viewAuditLog = async (counteragent: Counteragent) => {
    setEditingEntityType(counteragent);
    setIsAuditDialogOpen(true);
    setLoadingAudit(true);
    
    try {
      const response = await fetch(`/api/audit?table=counteragents&recordId=${counteragent.id}`);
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
  
  // Calculate total table width based on column widths + Actions column (96px)
  const tableWidth = useMemo(() => {
    const columnsWidth = visibleColumns.reduce((sum, col) => sum + col.width, 0);
    return columnsWidth + 96; // 96px for Actions column (w-24)
  }, [visibleColumns]);

  return (
    <div className="p-6 space-y-6 bg-background">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-medium text-foreground">{lt('Counteragents')}</h1>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleExportXlsx}
            disabled={isExporting || sortedCounterAgents.length === 0}
          >
            <Download className="h-4 w-4 mr-2" />
            {isExporting ? lt('Exporting...') : lt('Export XLSX')}
          </Button>
          <ColumnSettings />
          
          {/* NEW FORM IMPLEMENTATION - Toggle with USE_NEW_FORM flag */}
          {USE_NEW_FORM ? (
            <>
              {/* New Form Dialog */}
              <Button onClick={() => { resetForm(); setIsAddDialogOpen(true); }}>
                <Plus className="h-4 w-4 mr-2" />
                {lt('Add Counteragent')}
              </Button>
              
              <CounteragentFormDialog
                isOpen={isAddDialogOpen}
                onClose={() => setIsAddDialogOpen(false)}
                onSave={async (payload) => {
                  const response = await fetch('/api/counteragents', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                  });
                  
                  if (!response.ok) {
                    throw new Error(await getApiErrorMessage(response, 'Failed to create counteragent'));
                  }
                  
                  const refreshResponse = await fetch('/api/counteragents');
                  const refreshedData = await refreshResponse.json();
                  const mappedData = refreshedData.map(mapCounteragentData);
                  setEntityTypes(mappedData);
                }}
                editData={null}
                entityTypes={entityTypesList.map(normalizeEntityType)}
                countries={countriesList.map(normalizeCountry)}
                insiders={insidersList.map((i) => ({
                  counteragentUuid: i.counteragent_uuid,
                  label: i.counteragent || i.name || i.counteragent_uuid,
                }))}
              />
              
              <CounteragentFormDialog
                isOpen={isEditDialogOpen}
                onClose={() => { setIsEditDialogOpen(false); setEditingEntityType(null); }}
                onSave={async (payload) => {
                  const response = await fetch(`/api/counteragents?id=${editingEntityType?.id}`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                  });
                  
                  if (!response.ok) {
                    throw new Error(await getApiErrorMessage(response, 'Failed to update counteragent'));
                  }
                  
                  const updated = await response.json();
                  const transformedUpdate: Counteragent = mapCounteragentData(updated);
                  
                  setEntityTypes(entityTypes.map(counteragent =>
                    counteragent.id === editingEntityType?.id ? transformedUpdate : counteragent
                  ));
                }}
                editData={editingEntityType}
                entityTypes={entityTypesList.map(normalizeEntityType)}
                countries={countriesList.map(normalizeCountry)}
                insiders={insidersList.map((i) => ({
                  counteragentUuid: i.counteragent_uuid,
                  label: i.counteragent || i.name || i.counteragent_uuid,
                }))}
              />
            </>
          ) : (
            <>
          {/* OLD FORM IMPLEMENTATION - Will be used when USE_NEW_FORM = false */}
          <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
            <DialogTrigger asChild>
              <Button onClick={resetForm}>
                <Plus className="h-4 w-4 mr-2" />
                {lt('Add Counteragent')}
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>{lt('Add New Counteragent')}</DialogTitle>
                <DialogDescription>
                  {lt('Enter the details for the new counteragent. Fields marked with * are required.')}
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-4 py-4">
                {/* Name - always mandatory */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="add-name" className="text-right">{lt('Name *')}</Label>
                  <div className="col-span-3">
                    <Input
                      id="add-name"
                      value={formData.name}
                      onChange={(e) => {
                        setFormData({...formData, name: e.target.value});
                        if (formErrors.name) setFormErrors({...formErrors, name: ''});
                      }}
                      className={formErrors.name ? 'border-red-500' : ''}
                    />
                    {formErrors.name && <p className="text-xs text-red-500 mt-1">{formErrors.name}</p>}
                  </div>
                </div>

                {/* Entity Type - dropdown, always mandatory */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="add-entityType" className="text-right">{lt('Entity Type *')}</Label>
                  <div className="col-span-3">
                    <Select value={formData.entityTypeUuid} onValueChange={handleEntityTypeChange}>
                      <SelectTrigger className={formErrors.entityType ? 'border-red-500' : ''}>
                        <SelectValue placeholder={lt('Select entity type')} />
                      </SelectTrigger>
                      <SelectContent>
                        {entityTypesList.map(et => (
                          <SelectItem key={et.id} value={et.entity_type_uuid}>{et.name_ka}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {formErrors.entityType && <p className="text-xs text-red-500 mt-1">{formErrors.entityType}</p>}
                  </div>
                </div>

                {/* ID Number - conditional mandatory */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="add-idNumber" className="text-right">
                    {lt('ID Number')}{' '}{!isIdExempt ? '*' : ''}
                  </Label>
                  <div className="col-span-3">
                    <Input
                      id="add-idNumber"
                      value={formData.identificationNumber}
                      onChange={(e) => {
                        setFormData({...formData, identificationNumber: e.target.value});
                        if (formErrors.identificationNumber) setFormErrors({...formErrors, identificationNumber: ''});
                      }}
                      className={formErrors.identificationNumber ? 'border-red-500' : ''}
                    />
                    {formErrors.identificationNumber && <p className="text-xs text-red-500 mt-1">{formErrors.identificationNumber}</p>}
                  </div>
                </div>

                {/* Birth or Incorporation Date - conditional mandatory */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="add-birthDate" className="text-right">
                    {lt('Birth/Inc Date')}
                  </Label>
                  <div className="col-span-3">
                    <div className="flex gap-2">
                      <Input
                        id="add-birthDate"
                        type="text"
                        value={formData.birthOrIncorporationDate}
                        onChange={(e) => {
                          let v = e.target.value.replace(/[^\d.]/g, '');
                          if (v.length === 2 && !v.includes('.')) v += '.';
                          else if (v.length === 5 && v.split('.').length === 2) v += '.';
                          if (v.length <= 10) { setFormData({...formData, birthOrIncorporationDate: v}); if (formErrors.birthOrIncorporationDate) setFormErrors({...formErrors, birthOrIncorporationDate: ''}); }
                        }}
                        placeholder="dd.mm.yyyy"
                        maxLength={10}
                        className={formErrors.birthOrIncorporationDate ? 'border-red-500 flex-1' : 'flex-1'}
                      />
                      <input
                        type="date"
                        onChange={(e) => { if (e.target.value) { const [y, m, d] = e.target.value.split('-'); setFormData({...formData, birthOrIncorporationDate: `${d}.${m}.${y}`}); if (formErrors.birthOrIncorporationDate) setFormErrors({...formErrors, birthOrIncorporationDate: ''}); } }}
                        className="border border-input rounded-md px-2 cursor-pointer w-12 flex-shrink-0"
                        title={lt('Pick date from calendar')}
                      />
                    </div>
                    {formErrors.birthOrIncorporationDate && <p className="text-xs text-red-500 mt-1">{formErrors.birthOrIncorporationDate}</p>}
                  </div>
                </div>

                {/* Sex - conditional mandatory for natural persons */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="add-sex" className="text-right">
                    {lt('Sex')}{' '}{isNaturalPerson ? '*' : ''}
                  </Label>
                  <div className="col-span-3">
                    <Select 
                      value={formData.sex || ''} 
                      onValueChange={(value) => {
                        setFormData({...formData, sex: value});
                        if (formErrors.sex) setFormErrors({...formErrors, sex: ''});
                      }}
                      disabled={!isNaturalPerson}
                    >
                      <SelectTrigger className={formErrors.sex ? 'border-red-500' : ''}>
                        <SelectValue placeholder={lt('Select sex')} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Male">{lt('Male')}</SelectItem>
                        <SelectItem value="Female">{lt('Female')}</SelectItem>
                      </SelectContent>
                    </Select>
                    {formErrors.sex && <p className="text-xs text-red-500 mt-1">{formErrors.sex}</p>}
                  </div>
                </div>

                {/* Pension Scheme - conditional mandatory for employees */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="add-pension" className="text-right">
                    {lt('Pension Scheme')}{' '}{isNaturalPerson ? '*' : ''}
                  </Label>
                  <div className="col-span-3">
                    <Select 
                      value={formData.pensionScheme || ''} 
                      onValueChange={(value) => {
                        setFormData({...formData, pensionScheme: value});
                        if (formErrors.pensionScheme) setFormErrors({...formErrors, pensionScheme: ''});
                      }}
                      disabled={!isNaturalPerson}
                    >
                      <SelectTrigger className={formErrors.pensionScheme ? 'border-red-500' : ''}>
                        <SelectValue placeholder={lt('Select pension scheme')} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="true">{lt('True')}</SelectItem>
                        <SelectItem value="false">{lt('False')}</SelectItem>
                      </SelectContent>
                    </Select>
                    {formErrors.pensionScheme && <p className="text-xs text-red-500 mt-1">{formErrors.pensionScheme}</p>}
                  </div>
                </div>

                {/* Country - dropdown, always mandatory */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="add-country" className="text-right">{lt('Country *')}</Label>
                  <div className="col-span-3">
                    <Combobox
                      options={countriesList.map(c => ({
                        value: (c as any).country_uuid || (c as any).countryUuid,
                        label: c.country,
                        keywords: c.country
                      }))}
                      value={formData.countryUuid}
                      onValueChange={handleCountryChange}
                      placeholder={lt('Select country')}
                      searchPlaceholder={lt('Search countries...')}
                      emptyText={lt('No country found.')}
                      triggerClassName={formErrors.country ? 'border-red-500' : ''}
                    />
                    {formErrors.country && <p className="text-xs text-red-500 mt-1">{formErrors.country}</p>}
                  </div>
                </div>

                {/* Address Line 1 */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="add-addr1" className="text-right">{lt('Address Line 1')}</Label>
                  <div className="col-span-3">
                    <Input
                      id="add-addr1"
                      value={formData.addressLine1}
                      onChange={(e) => setFormData({...formData, addressLine1: e.target.value})}
                    />
                  </div>
                </div>

                {/* Address Line 2 */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="add-addr2" className="text-right">{lt('Address Line 2')}</Label>
                  <div className="col-span-3">
                    <Input
                      id="add-addr2"
                      value={formData.addressLine2}
                      onChange={(e) => setFormData({...formData, addressLine2: e.target.value})}
                    />
                  </div>
                </div>

                {/* ZIP Code */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="add-zip" className="text-right">{lt('ZIP Code')}</Label>
                  <div className="col-span-3">
                    <Input
                      id="add-zip"
                      value={formData.zipCode}
                      onChange={(e) => setFormData({...formData, zipCode: e.target.value})}
                    />
                  </div>
                </div>

                {/* IBAN */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="add-iban" className="text-right">IBAN</Label>
                  <div className="col-span-3">
                    <Input
                      id="add-iban"
                      value={formData.iban}
                      onChange={(e) => setFormData({...formData, iban: e.target.value})}
                    />
                  </div>
                </div>

                {/* SWIFT */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="add-swift" className="text-right">SWIFT</Label>
                  <div className="col-span-3">
                    <Input
                      id="add-swift"
                      value={formData.swift}
                      onChange={(e) => setFormData({...formData, swift: e.target.value})}
                    />
                  </div>
                </div>

                {/* Director */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="add-director" className="text-right">{lt('Director')}</Label>
                  <div className="col-span-3">
                    <Input
                      id="add-director"
                      value={formData.director}
                      onChange={(e) => setFormData({...formData, director: e.target.value})}
                    />
                  </div>
                </div>

                {/* Director ID */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="add-directorId" className="text-right">{lt('Director ID')}</Label>
                  <div className="col-span-3">
                    <Input
                      id="add-directorId"
                      value={formData.directorId}
                      onChange={(e) => setFormData({...formData, directorId: e.target.value})}
                    />
                  </div>
                </div>

                {/* Email */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="add-email" className="text-right">{lt('Email')}</Label>
                  <div className="col-span-3">
                    <Input
                      id="add-email"
                      type="email"
                      value={formData.email}
                      onChange={(e) => {
                        setFormData({...formData, email: e.target.value});
                        if (formErrors.email) setFormErrors({...formErrors, email: ''});
                      }}
                      className={formErrors.email ? 'border-red-500' : ''}
                    />
                    {formErrors.email && <p className="text-xs text-red-500 mt-1">{formErrors.email}</p>}
                  </div>
                </div>

                {/* Phone */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="add-phone" className="text-right">{lt('Phone')}</Label>
                  <div className="col-span-3">
                    <Input
                      id="add-phone"
                      value={formData.phone}
                      onChange={(e) => setFormData({...formData, phone: e.target.value})}
                    />
                  </div>
                </div>

                {/* ORIS ID */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="add-oris" className="text-right">ORIS ID</Label>
                  <div className="col-span-3">
                    <Input
                      id="add-oris"
                      value={formData.orisId}
                      onChange={(e) => setFormData({...formData, orisId: e.target.value})}
                    />
                  </div>
                </div>

                {/* Default Cost Code: waybills from this counteragent get it as their financial code */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="add-default-cost-fc" className="text-right">{lt('Default Cost Code')}</Label>
                  <div className="col-span-3">
                    <Combobox
                      options={[
                        { value: '', label: '— None —', keywords: 'none' },
                        ...costCodesList.map((c) => ({ value: c.uuid, label: `${c.code} ${c.name}`, keywords: `${c.code} ${c.name}` })),
                      ]}
                      value={formData.defaultCostFcUuid}
                      onValueChange={(value) => setFormData({...formData, defaultCostFcUuid: value})}
                      placeholder={lt('Select cost code')}
                    />
                  </div>
                </div>

                {/* Status */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="add-isActive" className="text-right">{lt('Status')}</Label>
                  <div className="col-span-3">
                    <div className="flex items-center space-x-2">
                      <Switch
                        id="add-isActive"
                        checked={formData.isActive}
                        onCheckedChange={(checked) => setFormData({...formData, isActive: checked})}
                      />
                      <span className="text-sm text-muted-foreground">
                        {formData.isActive ? lt('Active') : lt('Inactive')}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Is Employee */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="add-isEmploye" className="text-right">{lt('Is Employee')}</Label>
                  <div className="col-span-3">
                    <div className="flex items-center space-x-2">
                      <Switch
                        id="add-isEmploye"
                        checked={formData.isEmploye || false}
                        onCheckedChange={(checked) => setFormData({...formData, isEmploye: checked})}
                      />
                      <span className="text-sm text-muted-foreground">
                        {formData.isEmploye ? lt('Yes') : lt('No')}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Was Employee */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="add-wasEmploye" className="text-right">{lt('Was Employee')}</Label>
                  <div className="col-span-3">
                    <div className="flex items-center space-x-2">
                      <Switch
                        id="add-wasEmploye"
                        checked={formData.wasEmploye || false}
                        onCheckedChange={(checked) => setFormData({...formData, wasEmploye: checked})}
                      />
                      <span className="text-sm text-muted-foreground">
                        {formData.wasEmploye ? lt('Yes') : lt('No')}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
              <div className="flex justify-end space-x-2">
                <Button variant="outline" onClick={() => setIsAddDialogOpen(false)}>{lt('Cancel')}</Button>
                <Button onClick={handleSave}>{lt('Save Counteragent')}</Button>
              </div>
            </DialogContent>
          </Dialog>

          {/* Edit Dialog */}
          <Dialog open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen}>
            <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>{lt('Edit Counteragent')}</DialogTitle>
                <DialogDescription>
                  {lt('Update the details for')}{' '}{editingEntityType?.name}{lt('. Fields marked with * are required.')}
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-4 py-4">
                {/* Name - always mandatory */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="edit-name" className="text-right">{lt('Name *')}</Label>
                  <div className="col-span-3">
                    <Input
                      id="edit-name"
                      value={formData.name}
                      onChange={(e) => {
                        setFormData({...formData, name: e.target.value});
                        if (formErrors.name) setFormErrors({...formErrors, name: ''});
                      }}
                      className={formErrors.name ? 'border-red-500' : ''}
                    />
                    {formErrors.name && <p className="text-xs text-red-500 mt-1">{formErrors.name}</p>}
                  </div>
                </div>

                {/* Entity Type - dropdown, always mandatory */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="edit-entityType" className="text-right">{lt('Entity Type *')}</Label>
                  <div className="col-span-3">
                    <Select value={formData.entityTypeUuid} onValueChange={handleEntityTypeChange}>
                      <SelectTrigger className={formErrors.entityType ? 'border-red-500' : ''}>
                        <SelectValue placeholder={lt('Select entity type')} />
                      </SelectTrigger>
                      <SelectContent>
                        {entityTypesList.map(et => (
                          <SelectItem key={et.id} value={et.entity_type_uuid}>{et.name_ka}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {formErrors.entityType && <p className="text-xs text-red-500 mt-1">{formErrors.entityType}</p>}
                  </div>
                </div>

                {/* ID Number - conditional mandatory */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="edit-idNumber" className="text-right">
                    {lt('ID Number')}{' '}{!isIdExempt ? '*' : ''}
                  </Label>
                  <div className="col-span-3">
                    <Input
                      id="edit-idNumber"
                      value={formData.identificationNumber}
                      onChange={(e) => {
                        setFormData({...formData, identificationNumber: e.target.value});
                        if (formErrors.identificationNumber) setFormErrors({...formErrors, identificationNumber: ''});
                      }}
                      className={formErrors.identificationNumber ? 'border-red-500' : ''}
                    />
                    {formErrors.identificationNumber && <p className="text-xs text-red-500 mt-1">{formErrors.identificationNumber}</p>}
                  </div>
                </div>

                {/* Birth or Incorporation Date - conditional mandatory */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="edit-birthDate" className="text-right">
                    {lt('Birth/Inc Date')}
                  </Label>
                  <div className="col-span-3">
                    <div className="flex gap-2">
                      <Input
                        id="edit-birthDate"
                        type="text"
                        value={formData.birthOrIncorporationDate}
                        onChange={(e) => {
                          let v = e.target.value.replace(/[^\d.]/g, '');
                          if (v.length === 2 && !v.includes('.')) v += '.';
                          else if (v.length === 5 && v.split('.').length === 2) v += '.';
                          if (v.length <= 10) { setFormData({...formData, birthOrIncorporationDate: v}); if (formErrors.birthOrIncorporationDate) setFormErrors({...formErrors, birthOrIncorporationDate: ''}); }
                        }}
                        placeholder="dd.mm.yyyy"
                        maxLength={10}
                        className={formErrors.birthOrIncorporationDate ? 'border-red-500 flex-1' : 'flex-1'}
                      />
                      <input
                        type="date"
                        onChange={(e) => { if (e.target.value) { const [y, m, d] = e.target.value.split('-'); setFormData({...formData, birthOrIncorporationDate: `${d}.${m}.${y}`}); if (formErrors.birthOrIncorporationDate) setFormErrors({...formErrors, birthOrIncorporationDate: ''}); } }}
                        className="border border-input rounded-md px-2 cursor-pointer w-12 flex-shrink-0"
                        title={lt('Pick date from calendar')}
                      />
                    </div>
                    {formErrors.birthOrIncorporationDate && <p className="text-xs text-red-500 mt-1">{formErrors.birthOrIncorporationDate}</p>}
                  </div>
                </div>

                {/* Sex - conditional mandatory for natural persons */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="edit-sex" className="text-right">
                    {lt('Sex')}{' '}{isNaturalPerson ? '*' : ''}
                  </Label>
                  <div className="col-span-3">
                    <Select 
                      value={formData.sex || ''} 
                      onValueChange={(value) => {
                        setFormData({...formData, sex: value});
                        if (formErrors.sex) setFormErrors({...formErrors, sex: ''});
                      }}
                      disabled={!isNaturalPerson}
                    >
                      <SelectTrigger className={formErrors.sex ? 'border-red-500' : ''}>
                        <SelectValue placeholder={lt('Select sex')} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Male">{lt('Male')}</SelectItem>
                        <SelectItem value="Female">{lt('Female')}</SelectItem>
                      </SelectContent>
                    </Select>
                    {formErrors.sex && <p className="text-xs text-red-500 mt-1">{formErrors.sex}</p>}
                  </div>
                </div>

                {/* Pension Scheme - conditional mandatory for employees */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="edit-pension" className="text-right">
                    {lt('Pension Scheme')}{' '}{isNaturalPerson ? '*' : ''}
                  </Label>
                  <div className="col-span-3">
                    <Select 
                      value={formData.pensionScheme || ''} 
                      onValueChange={(value) => {
                        setFormData({...formData, pensionScheme: value});
                        if (formErrors.pensionScheme) setFormErrors({...formErrors, pensionScheme: ''});
                      }}
                      disabled={!isNaturalPerson}
                    >
                      <SelectTrigger className={formErrors.pensionScheme ? 'border-red-500' : ''}>
                        <SelectValue placeholder={lt('Select pension scheme')} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="true">{lt('True')}</SelectItem>
                        <SelectItem value="false">{lt('False')}</SelectItem>
                      </SelectContent>
                    </Select>
                    {formErrors.pensionScheme && <p className="text-xs text-red-500 mt-1">{formErrors.pensionScheme}</p>}
                  </div>
                </div>

                {/* Country - dropdown, always mandatory */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="edit-country" className="text-right">{lt('Country *')}</Label>
                  <div className="col-span-3">
                    <Combobox
                      options={countriesList.map(c => ({
                        value: (c as any).country_uuid || (c as any).countryUuid,
                        label: c.country,
                        keywords: c.country
                      }))}
                      value={formData.countryUuid}
                      onValueChange={handleCountryChange}
                      placeholder={lt('Select country')}
                      searchPlaceholder={lt('Search countries...')}
                      emptyText={lt('No country found.')}
                      triggerClassName={formErrors.country ? 'border-red-500' : ''}
                    />
                    {formErrors.country && <p className="text-xs text-red-500 mt-1">{formErrors.country}</p>}
                  </div>
                </div>

                {/* Address Line 1 */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="edit-addr1" className="text-right">{lt('Address Line 1')}</Label>
                  <div className="col-span-3">
                    <Input
                      id="edit-addr1"
                      value={formData.addressLine1}
                      onChange={(e) => setFormData({...formData, addressLine1: e.target.value})}
                    />
                  </div>
                </div>

                {/* Address Line 2 */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="edit-addr2" className="text-right">{lt('Address Line 2')}</Label>
                  <div className="col-span-3">
                    <Input
                      id="edit-addr2"
                      value={formData.addressLine2}
                      onChange={(e) => setFormData({...formData, addressLine2: e.target.value})}
                    />
                  </div>
                </div>

                {/* ZIP Code */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="edit-zip" className="text-right">{lt('ZIP Code')}</Label>
                  <div className="col-span-3">
                    <Input
                      id="edit-zip"
                      value={formData.zipCode}
                      onChange={(e) => setFormData({...formData, zipCode: e.target.value})}
                    />
                  </div>
                </div>

                {/* IBAN */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="edit-iban" className="text-right">IBAN</Label>
                  <div className="col-span-3">
                    <Input
                      id="edit-iban"
                      value={formData.iban}
                      onChange={(e) => setFormData({...formData, iban: e.target.value})}
                    />
                  </div>
                </div>

                {/* SWIFT */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="edit-swift" className="text-right">SWIFT</Label>
                  <div className="col-span-3">
                    <Input
                      id="edit-swift"
                      value={formData.swift}
                      onChange={(e) => setFormData({...formData, swift: e.target.value})}
                    />
                  </div>
                </div>

                {/* Director */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="edit-director" className="text-right">{lt('Director')}</Label>
                  <div className="col-span-3">
                    <Input
                      id="edit-director"
                      value={formData.director}
                      onChange={(e) => setFormData({...formData, director: e.target.value})}
                    />
                  </div>
                </div>

                {/* Director ID */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="edit-directorId" className="text-right">{lt('Director ID')}</Label>
                  <div className="col-span-3">
                    <Input
                      id="edit-directorId"
                      value={formData.directorId}
                      onChange={(e) => setFormData({...formData, directorId: e.target.value})}
                    />
                  </div>
                </div>

                {/* Email */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="edit-email" className="text-right">{lt('Email')}</Label>
                  <div className="col-span-3">
                    <Input
                      id="edit-email"
                      type="email"
                      value={formData.email}
                      onChange={(e) => {
                        setFormData({...formData, email: e.target.value});
                        if (formErrors.email) setFormErrors({...formErrors, email: ''});
                      }}
                      className={formErrors.email ? 'border-red-500' : ''}
                    />
                    {formErrors.email && <p className="text-xs text-red-500 mt-1">{formErrors.email}</p>}
                  </div>
                </div>

                {/* Phone */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="edit-phone" className="text-right">{lt('Phone')}</Label>
                  <div className="col-span-3">
                    <Input
                      id="edit-phone"
                      value={formData.phone}
                      onChange={(e) => setFormData({...formData, phone: e.target.value})}
                    />
                  </div>
                </div>

                {/* ORIS ID */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="edit-oris" className="text-right">ORIS ID</Label>
                  <div className="col-span-3">
                    <Input
                      id="edit-oris"
                      value={formData.orisId}
                      onChange={(e) => setFormData({...formData, orisId: e.target.value})}
                    />
                  </div>
                </div>

                {/* Default Cost Code: waybills from this counteragent get it as their financial code */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="edit-default-cost-fc" className="text-right">{lt('Default Cost Code')}</Label>
                  <div className="col-span-3">
                    <Combobox
                      options={[
                        { value: '', label: '— None —', keywords: 'none' },
                        ...costCodesList.map((c) => ({ value: c.uuid, label: `${c.code} ${c.name}`, keywords: `${c.code} ${c.name}` })),
                      ]}
                      value={formData.defaultCostFcUuid}
                      onValueChange={(value) => setFormData({...formData, defaultCostFcUuid: value})}
                      placeholder={lt('Select cost code')}
                    />
                  </div>
                </div>

                {/* Status */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="edit-isActive" className="text-right">{lt('Status')}</Label>
                  <div className="col-span-3">
                    <div className="flex items-center space-x-2">
                      <Switch
                        id="edit-isActive"
                        checked={formData.isActive}
                        onCheckedChange={(checked) => setFormData({...formData, isActive: checked})}
                      />
                      <span className="text-sm text-muted-foreground">
                        {formData.isActive ? lt('Active') : lt('Inactive')}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Is Employee */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="edit-isEmploye" className="text-right">{lt('Is Employee')}</Label>
                  <div className="col-span-3">
                    <div className="flex items-center space-x-2">
                      <Switch
                        id="edit-isEmploye"
                        checked={formData.isEmploye || false}
                        onCheckedChange={(checked) => setFormData({...formData, isEmploye: checked})}
                      />
                      <span className="text-sm text-muted-foreground">
                        {formData.isEmploye ? lt('Yes') : lt('No')}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Was Employee */}
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="edit-wasEmploye" className="text-right">{lt('Was Employee')}</Label>
                  <div className="col-span-3">
                    <div className="flex items-center space-x-2">
                      <Switch
                        id="edit-wasEmploye"
                        checked={formData.wasEmploye || false}
                        onCheckedChange={(checked) => setFormData({...formData, wasEmploye: checked})}
                      />
                      <span className="text-sm text-muted-foreground">
                        {formData.wasEmploye ? lt('Yes') : lt('No')}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
              <div className="flex justify-end space-x-2">
                <Button variant="outline" onClick={cancelEdit}>{lt('Cancel')}</Button>
                <Button onClick={handleSave}>{lt('Update Counteragent')}</Button>
              </div>
            </DialogContent>
          </Dialog>
          </>
          )}
          {/* END OF OLD/NEW FORM TOGGLE */}

          {/* Audit History Dialog */}
          <Dialog open={isAuditDialogOpen} onOpenChange={setIsAuditDialogOpen}>
            <DialogContent className="max-w-3xl max-h-[80vh] overflow-hidden flex flex-col">
              <DialogHeader>
                <DialogTitle>{lt('Audit History')}</DialogTitle>
                <DialogDescription>
                  {lt('Change history for')}{' '}{editingEntityType?.name} (ID: {editingEntityType?.id})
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
                                {(field === 'country_uuid' || field === 'country_uuid_label') ? (
                                  <>
                                    <span className="text-red-600 line-through">
                                      {(() => {
                                        if (field === 'country_uuid') {
                                          const label = countriesList.find(c => c.country_uuid === change.from)?.country;
                                          return label || (change.from === null || change.from === undefined ? 'N/A' : String(change.from));
                                        } else {
                                          // country_uuid_label
                                          const label = countriesList.find(c => c.country === change.from)?.country;
                                          return label || (change.from === null || change.from === undefined ? 'N/A' : String(change.from));
                                        }
                                      })()}
                                    </span>
                                    {' → '}
                                    <span className="text-green-600">
                                      {(() => {
                                        if (field === 'country_uuid') {
                                          const label = countriesList.find(c => c.country_uuid === change.to)?.country;
                                          return label || (change.to === null || change.to === undefined ? 'N/A' : String(change.to));
                                        } else {
                                          // country_uuid_label
                                          const label = countriesList.find(c => c.country === change.to)?.country;
                                          return label || (change.to === null || change.to === undefined ? 'N/A' : String(change.to));
                                        }
                                      })()}
                                    </span>
                                  </>
                                ) : (
                                  <>
                                    <span className="text-red-600 line-through">{String(change.from || 'null')}</span>
                                    {' → '}
                                    <span className="text-green-600">{String(change.to || 'null')}</span>
                                  </>
                                )}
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
            {lt('Showing')}{' '}{((currentPage - 1) * pageSize) + 1}-{Math.min(currentPage * pageSize, sortedCounterAgents.length)}{' '}{lt('of')}{' '}{sortedCounterAgents.length}{' '}{lt('records')}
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
                <TableHead className="w-24 bg-white"><ColumnName label="Actions" /></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginatedCounterAgents.map((counteragent) => (
                <TableRow key={counteragent.id} className="hover:bg-muted/50 transition-colors">
                  {visibleColumns.map((column) => (
                    <TableCell
                      key={column.key}
                      className={`${getResponsiveClass(column.responsive)} relative bg-white`}
                      style={{ width: column.width }}
                    >
                      <div className="py-1 overflow-hidden text-ellipsis whitespace-nowrap">
                        {column.key === 'isActive' ? (
                          <Badge variant={counteragent.isActive ? "success" : "error"} className="text-xs">
                            {counteragent.isActive ? lt('Active') : lt('Inactive')}
                          </Badge>
                        ) : column.key === 'id' ? (
                          <span className="text-sm">{counteragent.id}</span>
                        ) : column.key === 'createdAt' ? (
                          <span className="text-sm">{counteragent.createdAt}</span>
                        ) : column.key === 'updatedAt' ? (
                          <span className="text-sm">{counteragent.updatedAt}</span>
                        ) : column.key === 'ts' ? (
                          <span className="text-sm">{counteragent.ts}</span>
                        ) : column.key === 'counteragentUuid' ? (
                          <span className="text-sm">{counteragent.counteragentUuid}</span>
                        ) : column.key === 'name' ? (
                          <span className="text-sm">{counteragent.name}</span>
                        ) : column.key === 'identificationNumber' ? (
                          <span className="text-sm">{counteragent.identificationNumber || '-'}</span>
                        ) : column.key === 'birthOrIncorporationDate' ? (
                          <span className="text-sm">{counteragent.birthOrIncorporationDate || '-'}</span>
                        ) : column.key === 'entityType' ? (
                          <span className="text-sm">{counteragent.entityType || '-'}</span>
                        ) : column.key === 'sex' ? (
                          <span className="text-sm">{counteragent.sex || '-'}</span>
                        ) : column.key === 'pensionScheme' ? (
                          <span className="text-sm">{counteragent.pensionScheme || '-'}</span>
                        ) : column.key === 'country' ? (
                          <span className="text-sm">{counteragent.country || '-'}</span>
                        ) : column.key === 'addressLine1' ? (
                          <span className="text-sm">{counteragent.addressLine1 || '-'}</span>
                        ) : column.key === 'addressLine2' ? (
                          <span className="text-sm">{counteragent.addressLine2 || '-'}</span>
                        ) : column.key === 'zipCode' ? (
                          <span className="text-sm">{counteragent.zipCode || '-'}</span>
                        ) : column.key === 'iban' ? (
                          <span className="text-sm">{counteragent.iban || '-'}</span>
                        ) : column.key === 'swift' ? (
                          <span className="text-sm">{counteragent.swift || '-'}</span>
                        ) : column.key === 'director' ? (
                          <span className="text-sm">{counteragent.director || '-'}</span>
                        ) : column.key === 'directorId' ? (
                          <span className="text-sm">{counteragent.directorId || '-'}</span>
                        ) : column.key === 'email' ? (
                          <span className="text-sm">{counteragent.email || '-'}</span>
                        ) : column.key === 'phone' ? (
                          <span className="text-sm">{counteragent.phone || '-'}</span>
                        ) : column.key === 'orisId' ? (
                          <span className="text-sm">{counteragent.orisId || '-'}</span>
                        ) : column.key === 'defaultCostFc' ? (
                          <span className="text-sm">{counteragent.defaultCostFc || '-'}</span>
                        ) : column.key === 'counteragent' ? (
                          <span className="text-sm">{counteragent.counteragent || '-'}</span>
                        ) : column.key === 'countryUuid' ? (
                          <span className="text-sm">{counteragent.countryUuid || '-'}</span>
                        ) : column.key === 'entityTypeUuid' ? (
                          <span className="text-sm">{counteragent.entityTypeUuid || '-'}</span>
                        ) : column.key === 'internalNumber' ? (
                          <span className="text-sm">{counteragent.internalNumber || '-'}</span>
                        ) : column.key === 'isEmploye' ? (
                          <Badge variant={counteragent.isEmploye ? "default" : "secondary"} className="text-xs">
                            {counteragent.isEmploye ? lt('Yes') : lt('No')}
                          </Badge>
                        ) : column.key === 'wasEmploye' ? (
                          <Badge variant={counteragent.wasEmploye ? "default" : "secondary"} className="text-xs">
                            {counteragent.wasEmploye ? lt('Yes') : lt('No')}
                          </Badge>
                        ) : column.key === 'insider' ? (
                          <Badge variant={counteragent.insider ? "default" : "secondary"} className="text-xs">
                            {counteragent.insider ? lt('Yes') : lt('No')}
                          </Badge>
                        ) : column.key === 'insiderName' ? (
                          <span className="text-sm">{counteragent.insiderName || '-'}</span>
                        ) : column.key === 'insiderUuid' ? (
                          <span className="text-sm">{counteragent.insiderUuid || '-'}</span>
                        ) : (
                          <span className="text-sm">-</span>
                        )}
                      </div>
                    </TableCell>
                  ))}
                  <TableCell className="w-24">
                    <div className="flex items-center space-x-1">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => startEdit(counteragent)}
                        className="h-7 w-7 p-0"
                        title={lt('Edit counteragent')}
                      >
                        <Edit2 className="h-3 w-3" />
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => viewAuditLog(counteragent)}
                        className="h-7 w-7 p-0"
                        title={lt('View audit history')}
                      >
                        <Info className="h-3 w-3" />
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
      {sortedCounterAgents.length === 0 && (
        <div className="text-center py-12">
          <div className="text-muted-foreground">
            {searchTerm || columnFilters.size > 0 ? (
              <>
                <p className="text-lg font-medium mb-2">{lt('No entityTypes found')}</p>
                <p className="text-sm">{lt('Try adjusting your search or filters')}</p>
              </>
            ) : (
              <>
                <p className="text-lg font-medium mb-2">{lt('No entityTypes added yet')}</p>
                <p className="text-sm">{lt('Get started by adding your first counteragent')}</p>
              </>
            )}
          </div>
        </div>
      )}

      {/* Active filters indicator */}
      <div className="flex items-center space-x-2 text-sm">
        {columnFilters.size > 0 && (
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
export default CounteragentsTable;
