'use client';
/* eslint-disable react-hooks/exhaustive-deps */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { applyToSet, useShiftSelect } from '@/lib/use-shift-select';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from './ui/dialog';
import { Label } from './ui/label';
import { Combobox } from '@/components/ui/combobox';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { Checkbox } from './ui/checkbox';
import { Search, Eye, Edit2, Settings, ArrowUp, ArrowDown, ChevronLeft, ChevronRight, Check, FileText, X, Plus } from 'lucide-react';
import { openWaybillPdf } from '@/lib/waybills/open-waybill-pdf';
import { ColumnFilterPopover } from './shared/column-filter-popover';
import { MATCH_METHOD_STEP, MATCH_STEP_NAMES, matchLabel } from '@/lib/waybills/match-label';
import { InventoryCellPicker, type InventoryOption } from './inventory-cell-picker';
import { ClearFiltersButton } from './shared/clear-filters-button';
import { BLANK_FACET_TOKEN } from './shared/table-filters';
import type { ColumnFilter, ColumnFormat } from './shared/table-filters';
import * as XLSX from 'xlsx';
import { ColumnName, T, lt } from '@/lib/i18n/client';

const NONE_OPTION_VALUE = '__none__';
const NON_BLANK_FILTER_TOKEN = '__NON_BLANK__';

type WaybillItem = {
  id: number;
  uuid?: string | null;
  rs_id?: string | null;
  waybill_no?: string | null;
  goods_code?: string | null;
  goods_name?: string | null;
  unit?: string | null;
  dimension_uuid?: string | null;
  dimension_name?: string | null;
  quantity?: string | null;
  unit_price?: string | null;
  total_price?: string | null;
  taxation?: string | null;
  inventory_uuid?: string | null;
  inventory_name?: string | null;
  // 'OK' / 'Mismatch' when bound (inventory dimension vs item unit), '' when unbound.
  suggested_inventory_uuid?: string | null;
  suggested_inventory_name?: string | null;
  // Pending items with the same goods name and suggestion (this row included).
  suggestion_group_count?: number;
  inventory_match_method?: string | null;
  inventory_match?: string;
  inventory_match_score?: number | null;
  inventory_match_status?: string | null;
  inventory_matched_at?: string | null;
  project_uuid?: string | null;
  financial_code_uuid?: string | null;
  corresponding_account?: string | null;
  import_batch_id?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  insider_uuid?: string | null;
  insider_name?: string | null;
  // Waybill header columns (appendable)
  waybill_state?: string | null;
  waybill_condition?: string | null;
  waybill_category?: string | null;
  waybill_type?: string | null;
  waybill_counteragent_uuid?: string | null;
  waybill_counteragent_name?: string | null;
  waybill_counteragent_inn?: string | null;
  waybill_vat?: boolean | null;
  waybill_sum?: string | null;
  waybill_driver?: string | null;
  waybill_vehicle?: string | null;
  waybill_activation_time?: string | null;
  waybill_activation_date?: string | null;
  waybill_transportation_sum?: string | null;
  waybill_transportation_cost?: string | null;
  waybill_shipping_address?: string | null;
  waybill_departure_address?: string | null;
  waybill_check?: boolean | null;
  waybill_transportation_beginning_time?: string | null;
  waybill_submission_time?: string | null;
  waybill_cancellation_time?: string | null;
  waybill_note?: string | null;
  waybill_period?: string | null;
  waybill_project_uuid?: string | null;
  waybill_financial_code_uuid?: string | null;
  waybill_corresponding_account?: string | null;
};

type ColumnKey = keyof WaybillItem;

type ColumnConfig = {
  key: ColumnKey;
  label: string;
  visible: boolean;
  sortable: boolean;
  filterable: boolean;
  format?: ColumnFormat;
  width: number;
};

const defaultColumns: ColumnConfig[] = [
  { key: 'waybill_no', label: 'Waybill', visible: true, sortable: true, filterable: true, width: 140 },
  { key: 'goods_code', label: 'Goods Code', visible: true, sortable: true, filterable: true, width: 140 },
  { key: 'goods_name', label: 'Goods Name', visible: true, sortable: true, filterable: true, width: 260 },
  { key: 'unit', label: 'Unit', visible: true, sortable: true, filterable: true, width: 100 },
  { key: 'quantity', label: 'Quantity', visible: true, sortable: true, filterable: true, format: 'number', width: 120 },
  { key: 'unit_price', label: 'Unit Price', visible: true, sortable: true, filterable: true, format: 'number', width: 120 },
  { key: 'total_price', label: 'Total Price', visible: true, sortable: true, filterable: true, format: 'number', width: 120 },
  { key: 'inventory_name', label: 'Inventory', visible: true, sortable: true, filterable: true, width: 260 },
  // Inventory suggestion from the insert trigger; a person confirms it (suggest only).
  { key: 'suggested_inventory_name', label: 'Suggested Inventory', visible: true, sortable: false, filterable: true, width: 260 },
  // Step and status in one, e.g. "6 (suggested)" (lib/waybills/match-label.ts); replaces Match Status + Match Method.
  { key: 'inventory_match', label: 'Match', visible: true, sortable: false, filterable: true, width: 130 },
  { key: 'taxation', label: 'Taxation', visible: true, sortable: true, filterable: true, width: 120 },
  { key: 'project_uuid', label: 'Project', visible: true, sortable: true, filterable: true, width: 200 },
  { key: 'financial_code_uuid', label: 'Financial Code', visible: true, sortable: true, filterable: true, width: 220 },
  { key: 'corresponding_account', label: 'Corresponding Account', visible: true, sortable: true, filterable: true, width: 180 },
  // Waybill header columns (hidden by default)
  { key: 'waybill_state', label: 'Waybill Status', visible: false, sortable: true, filterable: true, width: 120 },
  { key: 'waybill_condition', label: 'Condition', visible: false, sortable: true, filterable: true, width: 140 },
  { key: 'waybill_category', label: 'Category', visible: false, sortable: true, filterable: true, width: 140 },
  { key: 'waybill_type', label: 'Type', visible: false, sortable: true, filterable: true, width: 140 },
  { key: 'waybill_counteragent_name', label: 'Organization', visible: false, sortable: true, filterable: true, width: 240 },
  { key: 'waybill_counteragent_inn', label: 'INN', visible: false, sortable: true, filterable: true, width: 140 },
  { key: 'waybill_vat', label: 'VAT', visible: false, sortable: true, filterable: true, format: 'boolean', width: 80 },
  { key: 'waybill_sum', label: 'Waybill Amount', visible: false, sortable: true, filterable: true, format: 'number', width: 120 },
  { key: 'waybill_driver', label: 'Driver', visible: false, sortable: true, filterable: true, width: 200 },
  { key: 'waybill_vehicle', label: 'Vehicle', visible: false, sortable: true, filterable: true, width: 160 },
  { key: 'waybill_transportation_sum', label: 'Transport Amount', visible: false, sortable: true, filterable: true, format: 'number', width: 140 },
  { key: 'waybill_activation_time', label: 'Activation Time', visible: false, sortable: true, filterable: true, format: 'datetime', width: 190 },
  { key: 'waybill_activation_date', label: 'Activation Date', visible: true, sortable: true, filterable: true, width: 130 },
  { key: 'waybill_departure_address', label: 'Departure Place', visible: false, sortable: true, filterable: true, width: 260 },
  { key: 'waybill_shipping_address', label: 'Delivery Address', visible: false, sortable: true, filterable: true, width: 260 },
  // The rest of the Waybills page columns (hidden by default)
  { key: 'waybill_check', label: 'Waybill Check', visible: false, sortable: false, filterable: true, format: 'boolean', width: 110 },
  { key: 'waybill_transportation_beginning_time', label: 'Transport Start', visible: false, sortable: true, filterable: true, format: 'datetime', width: 190 },
  { key: 'waybill_submission_time', label: 'Submission Date', visible: false, sortable: true, filterable: true, format: 'datetime', width: 190 },
  { key: 'waybill_cancellation_time', label: 'Cancellation Date', visible: false, sortable: true, filterable: true, format: 'datetime', width: 190 },
  { key: 'waybill_note', label: 'Note', visible: false, sortable: true, filterable: true, width: 260 },
  { key: 'waybill_period', label: 'Period', visible: false, sortable: true, filterable: true, format: 'period', width: 120 },
  { key: 'rs_id', label: 'RS ID', visible: false, sortable: true, filterable: true, width: 140 },
  { key: 'waybill_transportation_cost', label: 'Transport Cost', visible: false, sortable: true, filterable: true, format: 'number', width: 140 },
  { key: 'waybill_project_uuid', label: 'Waybill Project', visible: false, sortable: true, filterable: true, width: 200 },
  { key: 'waybill_financial_code_uuid', label: 'Waybill Financial Code', visible: false, sortable: true, filterable: true, width: 220 },
  { key: 'waybill_corresponding_account', label: 'Waybill Corresponding Account', visible: false, sortable: true, filterable: true, width: 200 },
];

// dd.mm.yyyy day labels, newest first.
const sortDayLabels = (values: any[]) => {
  const toTime = (value: any) => {
    const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(String(value ?? '').trim());
    return match ? Date.UTC(Number(match[3]), Number(match[2]) - 1, Number(match[1])) : 0;
  };
  return [...values].sort((a, b) => toTime(b) - toTime(a));
};

// Date columns: filter labels show dd.mm.yyyy and are searched in the browser on that label.
const isDateColumn = (format?: ColumnConfig['format']) => format === 'date' || format === 'datetime';
// Newest first by the real timestamp; sorting the dd.mm.yyyy labels as text would be wrong.
const sortDateRawValues = (values: any[]) =>
  [...values].sort((a, b) => {
    const ta = a ? new Date(a).getTime() : 0;
    const tb = b ? new Date(b).getTime() : 0;
    return (Number.isNaN(tb) ? 0 : tb) - (Number.isNaN(ta) ? 0 : ta);
  });

// Tooltip of the Match column: the step's name, e.g. "6. Same kind — suggested"
const matchTooltip = (row: { inventory_match_method?: string | null; inventory_match_status?: string | null }) => {
  const step = row.inventory_match_method ? MATCH_METHOD_STEP[row.inventory_match_method] : undefined;
  const status = row.inventory_match_status ?? '';
  if (!step) return status;
  return `${step}. ${lt(MATCH_STEP_NAMES[step])}${status ? ` — ${status}` : ''}`;
};

const formatCell = (value: any, format?: ColumnConfig['format']) => {
  if (value === null || value === undefined || value === '') return '';
  if (format === 'boolean') return value ? 'Yes' : 'No';
  if (format === 'datetime') {
    const date = typeof value === 'string' || value instanceof Date ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime())) return '-';
    const dd = String(date.getDate()).padStart(2, '0');
    const MM = String(date.getMonth() + 1).padStart(2, '0');
    const yyyy = date.getFullYear();
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    const ss = String(date.getSeconds()).padStart(2, '0');
    return `${dd}.${MM}.${yyyy} ${hh}:${mm}:${ss}`;
  }
  if (format === 'date') {
    const date = typeof value === 'string' || value instanceof Date ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime())) return String(value);
    const dd = String(date.getDate()).padStart(2, '0');
    const MM = String(date.getMonth() + 1).padStart(2, '0');
    const yyyy = date.getFullYear();
    return `${dd}.${MM}.${yyyy}`;
  }
  if (format === 'period') {
    const match = String(value).match(/^(\d{4})-(\d{2})$/);
    if (match) {
      const d = new Date(Number(match[1]), Number(match[2]) - 1, 1);
      return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
    }
    return String(value);
  }
  if (format === 'number') {
    const num = Number(value);
    return num.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  }
  return String(value);
};

// Filter lists can exceed the URL length limit (HTTP 431); long reads are sent as a POST body.
const MAX_QUERY_URL_LENGTH = 1500;
function fetchWaybillItemsQuery(params: URLSearchParams) {
  const query = params.toString();
  if (query.length <= MAX_QUERY_URL_LENGTH) return fetch(`/api/waybill-items?${query}`);
  return fetch('/api/waybill-items/query', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(Object.fromEntries(params.entries())),
  });
}

export function WaybillItemsTable() {
  const filtersStorageKey = 'waybillItemsFiltersV1';
  const [data, setData] = useState<WaybillItem[]>([]);
  const [total, setTotal] = useState(0);
  const [facetValues, setFacetValues] = useState<Map<ColumnKey, any[]>>(new Map());
  const facetRequestsRef = useRef(new Map<string, Promise<void>>());
  const facetSignatureRef = useRef(new Map<ColumnKey, string>());
  const latestFacetRequestRef = useRef(new Map<ColumnKey, string>());
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [periodFrom, setPeriodFrom] = useState('');
  const [periodTo, setPeriodTo] = useState('');
  const [selected, setSelected] = useState<WaybillItem | null>(null);
  const [editing, setEditing] = useState<WaybillItem | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [isBulkEditOpen, setIsBulkEditOpen] = useState(false);
  const [bulkProjectUuid, setBulkProjectUuid] = useState('');
  const [bulkFinancialCodeUuid, setBulkFinancialCodeUuid] = useState('');
  const [isBulkSaving, setIsBulkSaving] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [projects, setProjects] = useState<any[]>([]);
  const [financialCodes, setFinancialCodes] = useState<any[]>([]);
  const [columns, setColumns] = useState<ColumnConfig[]>(defaultColumns);
  const [columnFilters, setColumnFilters] = useState<{ id: string; value: any[] }[]>([]);
  const [advancedFilters, setAdvancedFilters] = useState<Map<ColumnKey, ColumnFilter>>(new Map());
  const [sorting, setSorting] = useState<{ id: ColumnKey; desc: boolean }>({ id: 'waybill_no', desc: false });
  const [isResizing, setIsResizing] = useState<{
    column: ColumnKey;
    startX: number;
    startWidth: number;
    element: HTMLElement;
  } | null>(null);
  const [draggedColumn, setDraggedColumn] = useState<ColumnKey | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<ColumnKey | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(200);
  const [isInitialized, setIsInitialized] = useState(false);
  const [filtersInitialized, setFiltersInitialized] = useState(false);

  // Logging utility for filter events
  const logFilter = useCallback((action: string, data?: any) => {
    const timestamp = new Date().toISOString();
    const logEntry = { timestamp, action, data, component: 'WaybillItemsTable' };
    console.log(`[WAYBILL_ITEMS_FILTER] ${action}:`, logEntry);
  }, []);

  const resizeRafRef = useRef<number | null>(null);
  const resizePendingRef = useRef<{ element: HTMLElement; width: number } | null>(null);

  const filtersMap = useMemo(
    () =>
      new Map<ColumnKey, Set<any>>(
        columnFilters
          .filter((filter) => 'id' in filter && 'value' in filter && typeof filter.id === 'string' && Array.isArray(filter.value))
          .map((filter) => [(filter as { id: ColumnKey; value: any[] }).id, new Set((filter as { id: any; value: any[] }).value)])
      ),
    [columnFilters]
  );

  const sortColumn = sorting.id || 'waybill_no';
  const sortDirection: 'asc' | 'desc' = sorting.desc ? 'desc' : 'asc';

  useEffect(() => {
    const versionKey = 'waybillItemsColumnsVersion';
    const currentVersion = '1';
    const savedVersion = localStorage.getItem(versionKey);
    const shouldLoadSavedColumns = savedVersion === currentVersion;
    if (!shouldLoadSavedColumns) {
      localStorage.setItem('waybillItemsColumns', JSON.stringify(defaultColumns));
      localStorage.setItem(versionKey, currentVersion);
      setColumns(defaultColumns);
    }

    const saved = shouldLoadSavedColumns ? localStorage.getItem('waybillItemsColumns') : null;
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
        // Columns added since the layout was saved go right after their neighbour in the defaults.
        const merged = [...updatedSavedColumns];
        defaultColumns.forEach((col, index) => {
          if (merged.some((existing) => existing.key === col.key)) return;
          const previousKey = index > 0 ? defaultColumns[index - 1].key : null;
          const previousIndex = previousKey ? merged.findIndex((existing) => existing.key === previousKey) : -1;
          merged.splice(previousIndex + 1, 0, col);
        });
        setColumns(merged);
      } catch (error) {
        console.error('Failed to parse saved columns:', error);
        setColumns(defaultColumns);
      }
    }

    setIsInitialized(true);
  }, []);

  useEffect(() => {
    // First, try to read from URL parameters (for direct filter links)
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const urlAdvancedFilters = params.get('advancedFilters');
      
      if (urlAdvancedFilters) {
        try {
          const parsed = JSON.parse(urlAdvancedFilters);
          const restoredAdvanced = new Map<ColumnKey, ColumnFilter>();
          if (Array.isArray(parsed)) {
            for (const [key, raw] of parsed as Array<[string, any]>) {
              if (raw?.mode === 'text' && raw.operator) {
                restoredAdvanced.set(key as ColumnKey, { mode: 'text', operator: raw.operator, value: raw.value });
              }
            }
          }
          if (restoredAdvanced.size > 0) {
            setAdvancedFilters(restoredAdvanced);
            setFiltersInitialized(true);
            return;
          }
        } catch (error) {
          console.error('Failed to parse URL advanced filters:', error);
        }
      }
    }
    
    // Fall back to localStorage if no URL filters
    const savedFilters = localStorage.getItem(filtersStorageKey);
    if (savedFilters) {
      try {
        const parsed = JSON.parse(savedFilters);
        if (typeof parsed.search === 'string') {
          setSearch(parsed.search);
        }
        if (typeof parsed.appliedSearch === 'string') {
          setAppliedSearch(parsed.appliedSearch);
        }
        if (typeof parsed.periodFrom === 'string') {
          setPeriodFrom(parsed.periodFrom);
        }
        if (typeof parsed.periodTo === 'string') {
          setPeriodTo(parsed.periodTo);
        }
        if (parsed.sortColumn && (parsed.sortDirection === 'asc' || parsed.sortDirection === 'desc')) {
          setSorting({ id: parsed.sortColumn as ColumnKey, desc: parsed.sortDirection === 'desc' });
        }
        if (typeof parsed.pageSize === 'number') setPageSize(parsed.pageSize);
        if (Array.isArray(parsed.filters)) {
          const restored: { id: string; value: any[] }[] = [];
          for (const item of parsed.filters as unknown[]) {
            if (
              Array.isArray(item) &&
              item.length === 2 &&
              typeof item[0] === 'string' &&
              Array.isArray(item[1])
            ) {
              // filters of removed columns (e.g. the old Match Status / Match Method) are dropped
              if (defaultColumns.some((col) => col.key === item[0])) restored.push({ id: item[0], value: item[1] });
            }
          }
          setColumnFilters(restored);
        }
        if (parsed.advancedFilters && typeof parsed.advancedFilters === 'object') {
          const restoredAdvanced = new Map<ColumnKey, ColumnFilter>();
          for (const [key, raw] of Object.entries(parsed.advancedFilters as Record<string, any>)) {
            if (raw?.mode === 'text' && raw.operator) {
              restoredAdvanced.set(key as ColumnKey, { mode: 'text', operator: raw.operator, value: raw.value });
            }
          }
          if (restoredAdvanced.size > 0) setAdvancedFilters(restoredAdvanced);
        }
      } catch (error) {
        console.error('Failed to parse saved filters:', error);
      }
    }
    setFiltersInitialized(true);
  }, [filtersStorageKey]);

  useEffect(() => {
    if (!filtersInitialized) return;
    const serialized = {
      search,
      appliedSearch,
      periodFrom,
      periodTo,
      sortColumn,
      sortDirection,
      pageSize,
      filters: columnFilters
        .filter((filter) => typeof filter.id === 'string' && Array.isArray(filter.value))
        .map((filter) => [filter.id, filter.value]),
      advancedFilters: advancedFilters.size > 0
        ? Object.fromEntries(Array.from(advancedFilters.entries()))
        : undefined,
    };
    localStorage.setItem(filtersStorageKey, JSON.stringify(serialized));
  }, [
    filtersInitialized,
    search,
    appliedSearch,
    periodFrom,
    periodTo,
    sortColumn,
    sortDirection,
    pageSize,
    columnFilters,
    advancedFilters,
    filtersStorageKey,
  ]);

  useEffect(() => {
    if (isInitialized && typeof window !== 'undefined') {
      localStorage.setItem('waybillItemsColumns', JSON.stringify(columns));
    }
  }, [columns, isInitialized]);

  const buildQueryParams = useCallback((options: {
    page?: number;
    pageSize?: number;
    includeFacets: boolean;
    includePagination?: boolean;
  }) => {
    const normalizeFilterValue = (value: any) => {
      if (value === BLANK_FACET_TOKEN) return '';
      return value === null || value === undefined ? '' : value;
    };

    const serializedFilters = columnFilters.reduce<Array<[string, any[]]>>((acc: Array<[string, any[]]>, filter: { id: string; value: any[] }) => {
      if (typeof filter.id !== 'string' || !Array.isArray(filter.value)) return acc;
      const key = filter.id as ColumnKey;
      const selectedValues = filter.value.map(normalizeFilterValue);
      if (selectedValues.length === 0) return acc;

      acc.push([key, selectedValues]);
      return acc;
    }, []);

    const params = new URLSearchParams();
    if (appliedSearch.trim()) params.set('search', appliedSearch.trim());
    if (periodFrom) params.set('periodFrom', periodFrom);
    if (periodTo) params.set('periodTo', periodTo);
    if (options.includePagination !== false) {
      const resolvedPage = options.page ?? currentPage;
      const resolvedSize = options.pageSize ?? pageSize;
      const offset = Math.max(resolvedPage - 1, 0) * resolvedSize;
      params.set('limit', String(resolvedSize));
      params.set('offset', String(offset));
    }
    params.set('includeFacets', options.includeFacets ? 'true' : 'false');
    if (sortColumn) params.set('sortColumn', sortColumn);
    if (sortDirection) params.set('sortDirection', sortDirection);
    if (serializedFilters.length > 0) {
      params.set('filters', JSON.stringify(serializedFilters));
    }
    if (advancedFilters.size > 0) {
      const advancedArr: Array<[string, any]> = [];
      advancedFilters.forEach((filter, key) => {
        advancedArr.push([key, filter]);
      });
      params.set('advancedFilters', JSON.stringify(advancedArr));
    }
    return params;
  }, [appliedSearch, periodFrom, periodTo, currentPage, pageSize, sortColumn, sortDirection, columnFilters, advancedFilters]);

  const fetchOptions = async () => {
    try {
      const [projectsRes, codesRes] = await Promise.all([
        fetch('/api/projects'),
        fetch('/api/financial-codes')
      ]);
      const [projectsData, codesData] = await Promise.all([
        projectsRes.json(),
        codesRes.json()
      ]);
      setProjects(Array.isArray(projectsData) ? projectsData : projectsData.data || []);
      setFinancialCodes(Array.isArray(codesData) ? codesData : codesData.data || []);
    } catch (err) {
      console.error('Failed to load options', err);
    }
  };

  useEffect(() => {
    fetchOptions();
  }, []);

  // Bumped after a change (confirm, decline, bind, bulk edit): reload the page rows, total and filter values.
  const [reloadToken, setReloadToken] = useState(0);
  const silentReloadRef = useRef(false);

  // Load the active server page; filtering and totals remain database-wide.
  useEffect(() => {
    if (!filtersInitialized) return;

    const fetchItemsPage = async () => {
      const silent = silentReloadRef.current;
      silentReloadRef.current = false;
      if (!silent) setLoading(true);
      try {
        const params = buildQueryParams({ includeFacets: false });
        params.set('skipCount', 'true');
        const res = await fetchWaybillItemsQuery(new URLSearchParams(params.toString()));
        const body = await res.json();
        if (!res.ok) throw new Error(body?.error || 'Failed to load waybill items');
        setData(Array.isArray(body.data) ? body.data : []);
        setLoading(false);

        const countParams = buildQueryParams({ includeFacets: false, page: 1, pageSize: 1 });
        countParams.set('countOnly', 'true');
        void fetchWaybillItemsQuery(new URLSearchParams(countParams.toString()))
          .then(async (countRes) => {
            const countBody = await countRes.json();
            if (!countRes.ok) throw new Error(countBody?.error || 'Failed to count waybill items');
            setTotal(Number(countBody.total || 0));
          })
          .catch((error) => console.error('Failed to update waybill item total:', error));
      } catch (err) {
        logFilter('FETCH_ALL_ITEMS_ERROR', { error: err instanceof Error ? err.message : String(err) });
        console.error('Failed to load waybill items', err);
        alert(lt('Failed to load waybill items'));
      } finally {
        setLoading(false);
      }
    };

    void fetchItemsPage();
  }, [filtersInitialized, currentPage, pageSize, appliedSearch, periodFrom, periodTo, sortColumn, sortDirection, columnFilters, advancedFilters, buildQueryParams, reloadToken]);

  useEffect(() => {
    const applyPendingResize = () => {
      const pending = resizePendingRef.current;
      if (pending) {
        pending.element.style.width = `${pending.width}px`;
        pending.element.style.minWidth = `${pending.width}px`;
        pending.element.style.maxWidth = `${pending.width}px`;
      }
      resizeRafRef.current = null;
    };

    const handleMouseMove = (event: MouseEvent) => {
      if (!isResizing) return;
      const delta = event.clientX - isResizing.startX;
      const nextWidth = Math.max(20, isResizing.startWidth + delta);
      resizePendingRef.current = { element: isResizing.element, width: nextWidth };
      if (resizeRafRef.current === null) {
        resizeRafRef.current = window.requestAnimationFrame(applyPendingResize);
      }
    };

    const handleMouseUp = () => {
      if (!isResizing) return;
      if (resizeRafRef.current !== null) {
        window.cancelAnimationFrame(resizeRafRef.current);
        resizeRafRef.current = null;
      }
      const pendingWidth = resizePendingRef.current?.width;
      const finalWidth = pendingWidth ?? parseInt(isResizing.element.style.width, 10);
      resizePendingRef.current = null;
      setColumns((prev) =>
        prev.map((col) => (col.key === isResizing.column ? { ...col, width: finalWidth } : col))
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
      if (resizeRafRef.current !== null) {
        window.cancelAnimationFrame(resizeRafRef.current);
        resizeRafRef.current = null;
      }
      resizePendingRef.current = null;
    };
  }, [isResizing]);

  const handleDragStart = (event: React.DragEvent<HTMLTableCellElement>, key: ColumnKey) => {
    setDraggedColumn(key);
    event.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (event: React.DragEvent<HTMLTableCellElement>, key: ColumnKey) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (draggedColumn && draggedColumn !== key) {
      setDragOverColumn(key);
    }
  };

  const handleDragLeave = () => {
    setDragOverColumn(null);
  };

  const handleDrop = (event: React.DragEvent<HTMLTableCellElement>, targetKey: ColumnKey) => {
    event.preventDefault();
    if (!draggedColumn || draggedColumn === targetKey) return;

    setColumns((prev) => {
      const fromIndex = prev.findIndex((col) => col.key === draggedColumn);
      const toIndex = prev.findIndex((col) => col.key === targetKey);
      if (fromIndex === -1 || toIndex === -1) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });

    setDraggedColumn(null);
    setDragOverColumn(null);
  };

  const handleDragEnd = () => {
    setDraggedColumn(null);
    setDragOverColumn(null);
  };

  const handleSaveEdit = async () => {
    if (!editing) return;
    try {
      // Splits the waybill at item level; the account follows the financial code (set by the database).
      const res = await fetch('/api/waybill-items/bindings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ids: [editing.id],
          project_uuid: editing.project_uuid || null,
          financial_code_uuid: editing.financial_code_uuid || null,
        })
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error || 'Update failed');
      setEditing(null);
      refreshAfterChange();
    } catch (err: any) {
      console.error('Update error', err);
      alert(err?.message || lt('Update failed'));
    }
  };

  const projectOptions = useMemo(() => projects.map((p: any) => ({
    value: p.project_uuid,
    label: p.project_name || p.project_index || p.projectIndex || p.project_uuid,
    keywords: `${p.project_name || p.project_index || p.projectIndex || ''}`.trim()
  })), [projects]);

  const projectOptionsWithNone = useMemo(() => ([
    { value: NONE_OPTION_VALUE, label: 'No project', keywords: 'none no clear' },
    ...projectOptions,
  ]), [projectOptions]);

  const financialCodeOptions = useMemo(() => financialCodes.map((c: any) => ({
    value: c.uuid,
    label: c.validation || c.code || c.uuid,
    keywords: `${c.validation || ''} ${c.code || ''}`.trim()
  })), [financialCodes]);

  const financialCodeOptionsWithNone = useMemo(() => ([
    { value: NONE_OPTION_VALUE, label: 'No financial code', keywords: 'none no clear' },
    ...financialCodeOptions,
  ]), [financialCodeOptions]);

  const projectLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    projects.forEach((project: any) => {
      if (!project?.project_uuid) return;
      const label = project.project_name || project.project_index || project.projectIndex || project.project_uuid;
      map.set(project.project_uuid, label);
    });
    return map;
  }, [projects]);

  const financialCodeLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    financialCodes.forEach((code: any) => {
      if (!code?.uuid) return;
      const label = code.validation || code.code || code.uuid;
      map.set(code.uuid, label);
    });
    return map;
  }, [financialCodes]);

  const getCellValue = useCallback((row: WaybillItem, columnKey: ColumnKey) => {
    if (columnKey === 'project_uuid' || columnKey === 'waybill_project_uuid') {
      const projectUuid = row[columnKey];
      if (!projectUuid) return '';
      const project = projects.find(p => p.project_uuid === projectUuid);
      if (!project) return projectLabelMap.get(projectUuid) || projectUuid || '';
      const projectName = project.project_name || '';
      const projectIndex = project.project_index || '';
      const currency = project.currency || '';
      const parts = [projectName, projectIndex, currency].filter(p => p);
      return parts.join(' | ');
    }
    if (columnKey === 'financial_code_uuid' || columnKey === 'waybill_financial_code_uuid') {
      const codeUuid = row[columnKey];
      return financialCodeLabelMap.get(codeUuid || '') || codeUuid || '';
    }
    if (columnKey === 'inventory_match') return matchLabel(row.inventory_match_method, row.inventory_match_status);
    return (row as any)[columnKey];
  }, [financialCodeLabelMap, projectLabelMap, projects]);

  const visibleColumns = useMemo(() => columns.filter((col) => col.visible), [columns]);

  const getUniqueValues = useCallback((columnKey: ColumnKey): any[] => {
    if (facetValues.has(columnKey)) {
      return facetValues.get(columnKey) || [];
    }
    const values = new Set<any>();
    data.forEach((row) => {
      const value = (row as any)[columnKey];
      values.add(value === null || value === undefined ? '' : value);
    });
    return Array.from(values).sort();
  }, [data, facetValues]);

  // Each column's options are keyed by the exact request (search, period, filters, sort).
  // A list is reused only while that request is unchanged, so options never go stale.
  const loadFacetValues = useCallback(async (columnKey: ColumnKey, search = '') => {
    const params = buildQueryParams({ includeFacets: true, page: 1, pageSize: 1 });
    params.set('facetField', columnKey);
    params.set('facetLimit', '50000');
    params.set('facetOnly', 'true');
    if (search.trim()) params.set('facetSearch', search.trim());
    const signature = params.toString();

    if (facetSignatureRef.current.get(columnKey) === signature) return;
    const pending = facetRequestsRef.current.get(signature);
    if (pending) return pending;
    latestFacetRequestRef.current.set(columnKey, signature);

    const request = (async () => {
      try {
        const res = await fetchWaybillItemsQuery(new URLSearchParams(signature));
        const body = await res.json();
        if (!res.ok) throw new Error(body?.error || 'Failed to load filter values');
        // Ignore responses superseded by a newer request for the same column.
        if (latestFacetRequestRef.current.get(columnKey) !== signature) return;
        const values = Array.isArray(body.facets?.[columnKey]) ? body.facets[columnKey] : [];
        facetSignatureRef.current.set(columnKey, signature);
        setFacetValues((current) => new Map(current).set(columnKey, values));
      } catch (error) {
        console.error('Failed to load waybill item facet values:', error);
      } finally {
        facetRequestsRef.current.delete(signature);
      }
    })();
    facetRequestsRef.current.set(signature, request);
    return request;
  }, [buildQueryParams]);

  const filteredData = useMemo(() => data, [data]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const paginatedData = useMemo(() => data, [data]);

  const tableContainerRef = useRef<HTMLDivElement>(null);
  const rowVirtualizer = useVirtualizer({
    count: paginatedData.length,
    getScrollElement: () => tableContainerRef.current,
    estimateSize: () => 44,
    overscan: 8,
  });
  const virtualRows = rowVirtualizer.getVirtualItems();
  const totalSize = rowVirtualizer.getTotalSize();

  const renderFilterValue = useCallback((columnKey: ColumnKey, value: any) => {
    if (value === null || value === undefined || value === '') return '(Blank)';
    if (columnKey === 'project_uuid' || columnKey === 'waybill_project_uuid') {
      const project = projects.find(p => p.project_uuid === String(value));
      if (project) {
        const parts = [project.project_name, project.project_index].filter(p => p);
        return parts.join(' | ');
      }
      return projectLabelMap.get(String(value)) || String(value);
    }
    if (columnKey === 'financial_code_uuid' || columnKey === 'waybill_financial_code_uuid') {
      return financialCodeLabelMap.get(String(value)) || String(value);
    }
    if (columnKey === 'waybill_vat' || columnKey === 'waybill_check') {
      return value ? 'Yes' : 'No';
    }
    const columnFormat = columns.find((col) => col.key === columnKey)?.format;
    if (isDateColumn(columnFormat)) return formatCell(value, columnFormat);
    return String(value);
  }, [columns, financialCodeLabelMap, projectLabelMap, projects]);

  const runSearch = () => {
    const nextSearch = search.trim();
    logFilter('SEARCH_SUBMITTED', { searchTerm: nextSearch, previousPage: currentPage });
    setAppliedSearch(nextSearch);
    if (currentPage !== 1) {
      setCurrentPage(1);
    }
  };

  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    try {
      setCurrentPage(1);
      await new Promise(resolve => setTimeout(resolve, 500));
    } finally {
      setIsRefreshing(false);
    }
  };

  const visibleIds = useMemo(
    () => paginatedData.map((row) => row.id).filter((id) => Number.isFinite(id)),
    [paginatedData]
  );
  const visibleSelectedCount = useMemo(
    () => visibleIds.filter((id) => selectedIds.has(id)).length,
    [visibleIds, selectedIds]
  );
  const allVisibleSelected = visibleIds.length > 0 && visibleSelectedCount === visibleIds.length;
  const someVisibleSelected = visibleSelectedCount > 0 && !allVisibleSelected;

  const toggleSelectAllVisible = (checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) {
        visibleIds.forEach((id) => next.add(id));
      } else {
        visibleIds.forEach((id) => next.delete(id));
      }
      return next;
    });
  };

  const shiftSelect = useShiftSelect<number>();
  const toggleSelectRow = useCallback((id: number, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  }, []);

  // After a change: clear the selection, drop cached filter values (they may have changed) and reload
  // the page quietly, so rows that no longer match the filters leave the table.
  const refreshAfterChange = useCallback(() => {
    setSelectedIds(new Set());
    facetSignatureRef.current.clear();
    setFacetValues(new Map());
    silentReloadRef.current = true;
    setReloadToken((token) => token + 1);
  }, []);

  // Confirm binds items to their suggested inventory; decline drops the suggestion (status 'declined').
  // Either acts on every identical pending suggestion; the server only changes rows still 'suggested'.
  const [confirmingIds, setConfirmingIds] = useState<Set<number>>(new Set());
  const resolveSuggestions = useCallback(async (action: 'confirm' | 'decline', ids: number[]) => {
    if (ids.length === 0) return;
    setConfirmingIds((current) => new Set([...current, ...ids]));
    try {
      const res = await fetch(`/api/waybill-items/${action}-suggestion`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error || `Failed to ${action} suggestions`);
      const doneIds = new Set<number>(Array.isArray(body[`${action}ed`]) ? body[`${action}ed`] : []);
      setData((rows) => rows.map((row) => {
        if (!doneIds.has(row.id)) return row;
        // Either way the Suggested Inventory cell is left blank.
        const cleared = { ...row, suggested_inventory_uuid: null, suggested_inventory_name: '', suggestion_group_count: 0 };
        return action === 'confirm'
          ? {
              ...cleared,
              inventory_uuid: row.suggested_inventory_uuid ?? row.inventory_uuid,
              inventory_name: row.suggested_inventory_name || row.inventory_name,
              inventory_match_status: 'confirmed',
            }
          : { ...cleared, inventory_match_status: 'declined' };
      }));
      const verb = action === 'confirm' ? 'confirmed' : 'declined';
      const notes: string[] = [];
      const identical = action === 'confirm' ? body.identicalConfirmed : body.identicalDeclined;
      if (identical > 0) notes.push(`${identical} identical items ${verb} with them`);
      if (body.skipped > 0) notes.push(`${body.skipped} skipped (no longer waiting for confirmation)`);
      if (notes.length > 0) {
        alert(lt('{v0} items {v1}: {v2}.', { v0: doneIds.size, v1: verb, v2: notes.join('; ') }));
      }
      refreshAfterChange();
    } catch (error) {
      console.error(`Failed to ${action} inventory suggestions:`, error);
      alert(error instanceof Error ? error.message : lt('Failed to {v0} suggestions', { v0: action }));
    } finally {
      setConfirmingIds((current) => {
        const next = new Set(current);
        ids.forEach((id) => next.delete(id));
        return next;
      });
    }
  }, [refreshAfterChange]);

  const selectedSuggestedRows = useMemo(
    () => paginatedData.filter((row) => selectedIds.has(row.id) && row.inventory_match_status === 'suggested'),
    [paginatedData, selectedIds]
  );
  const selectedSuggestedIds = useMemo(() => selectedSuggestedRows.map((row) => row.id), [selectedSuggestedRows]);

  // Confirming or declining a row does the same to every identical pending suggestion, so show the
  // full count first. Declining always asks, since the item then gets no other suggestion.
  const resolveRows = useCallback((action: 'confirm' | 'decline', rowsToResolve: WaybillItem[]) => {
    const groups = new Map<string, number>();
    rowsToResolve.forEach((row) => {
      const key = `${row.suggested_inventory_uuid}|${String(row.goods_name ?? '').trim().replace(/\s+/g, ' ').toLowerCase()}`;
      groups.set(key, Math.max(groups.get(key) ?? 0, row.suggestion_group_count ?? 1));
    });
    const totalItems = Array.from(groups.values()).reduce((sum, count) => sum + Math.max(count, 1), 0);
    const verb = action === 'confirm' ? 'Confirm' : 'Decline';
    if (totalItems > rowsToResolve.length) {
      const message = rowsToResolve.length === 1
        ? `${totalItems} items have the goods name "${rowsToResolve[0].goods_name}" with the same suggestion:\n${rowsToResolve[0].suggested_inventory_name}\n\n${verb} all ${totalItems}?`
        : `${verb} these ${rowsToResolve.length} selected suggestions? With their identical items this affects ${totalItems} items in total.`;
      if (!window.confirm(message)) return;
    } else if (action === 'decline') {
      const message = rowsToResolve.length === 1
        ? `Decline the suggestion for "${rowsToResolve[0].goods_name}"?\n${rowsToResolve[0].suggested_inventory_name}\n\nThe item gets no other suggestion; pick its inventory in the Inventory column.`
        : `Decline these ${rowsToResolve.length} suggestions? The items get no other suggestion; pick their inventory in the Inventory column.`;
      if (!window.confirm(message)) return;
    }
    void resolveSuggestions(action, rowsToResolve.map((row) => row.id));
  }, [resolveSuggestions]);
  const confirmRows = useCallback((rows: WaybillItem[]) => resolveRows('confirm', rows), [resolveRows]);
  const declineRows = useCallback((rows: WaybillItem[]) => resolveRows('decline', rows), [resolveRows]);

  // Inventory picker options: loaded once in the background when the page opens, grouped by
  // dimension so each row only offers inventories with its own unit.
  const [inventoryOptionsByDimension, setInventoryOptionsByDimension] = useState<Map<string, InventoryOption[]> | null>(null);
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch('/api/waybill-items/inventory-options');
        const body = await res.json();
        if (!res.ok) throw new Error(body?.error || 'Failed to load inventories');
        const byDimension = new Map<string, InventoryOption[]>();
        for (const [uuid, label, dimensionUuid] of body.data as Array<[string, string, string | null]>) {
          if (!dimensionUuid) continue;
          const list = byDimension.get(dimensionUuid) ?? [];
          list.push({ uuid, label, search: label.toLowerCase() });
          byDimension.set(dimensionUuid, list);
        }
        if (!cancelled) setInventoryOptionsByDimension(byDimension);
      } catch (error) {
        console.error('Failed to load inventory options:', error);
        if (!cancelled) setInventoryOptionsByDimension(new Map());
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const inventoryLabelByUuid = useMemo(() => {
    const labels = new Map<string, string>();
    inventoryOptionsByDimension?.forEach((list) => list.forEach((option) => labels.set(option.uuid, option.label)));
    return labels;
  }, [inventoryOptionsByDimension]);

  // Picking an inventory for one row also fills every unbound item with the same goods name and
  // unit; the server counts them first (dryRun) so the user can confirm.
  const [bindingIds, setBindingIds] = useState<Set<number>>(new Set());
  const pickInventory = useCallback(async (row: WaybillItem, inventoryUuid: string | null, knownLabel?: string) => {
    const post = async (dryRun: boolean) => {
      const res = await fetch('/api/waybill-items/bind-inventory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: row.id, inventory_uuid: inventoryUuid, dryRun }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error || 'Failed to bind inventory');
      return body;
    };
    setBindingIds((current) => new Set(current).add(row.id));
    try {
      if (inventoryUuid) {
        const { groupCount } = await post(true);
        if (groupCount > 0) {
          const message = `${groupCount} more unbound item${groupCount === 1 ? ' has' : 's have'} the goods name "${row.goods_name}" and unit "${row.unit ?? ''}".\n\nBind all ${groupCount + 1} items to:\n${knownLabel ?? inventoryLabelByUuid.get(inventoryUuid) ?? inventoryUuid}?`;
          if (!window.confirm(message)) return;
        }
      }
      const body = await post(false);
      const updated = new Set<number>(Array.isArray(body.updated) ? body.updated : []);
      const label = inventoryUuid ? knownLabel ?? inventoryLabelByUuid.get(inventoryUuid) ?? '' : '';
      setData((rows) => rows.map((item) => {
        if (!updated.has(item.id)) return item;
        if (!inventoryUuid) {
          return {
            ...item,
            inventory_uuid: null,
            inventory_name: '',
            inventory_match_status: item.suggested_inventory_uuid ? 'suggested' : 'none',
          };
        }
        return {
          ...item,
          inventory_uuid: inventoryUuid,
          inventory_name: label,
          inventory_match_status: item.suggested_inventory_uuid === inventoryUuid ? 'confirmed' : 'manual',
          suggestion_group_count: 0,
        };
      }));
      refreshAfterChange();
    } catch (error) {
      console.error('Failed to bind inventory:', error);
      alert(error instanceof Error ? error.message : lt('Failed to bind inventory'));
    } finally {
      setBindingIds((current) => {
        const next = new Set(current);
        next.delete(row.id);
        return next;
      });
    }
  }, [inventoryLabelByUuid, refreshAfterChange]);

  // New inventory from a waybill item (+ button): name and group are filled from the item, the
  // internal number is the next on-balance number; after saving, the item is bound to it.
  type NewInventoryInfo = {
    name: string;
    unit: string | null;
    dimension_uuid: string;
    dimension: string | null;
    groups: Array<{ uuid: string; name: string }>;
    default_group_uuid: string | null;
    next_internal_number: string;
    existing: { uuid: string; internal_number: string | null; name: string; group_name: string | null } | null;
  };
  const [newInventoryRow, setNewInventoryRow] = useState<WaybillItem | null>(null);
  const [newInventoryInfo, setNewInventoryInfo] = useState<NewInventoryInfo | null>(null);
  const [newInventoryName, setNewInventoryName] = useState('');
  const [newInventoryGroup, setNewInventoryGroup] = useState('');
  const [newInventoryError, setNewInventoryError] = useState<string | null>(null);
  const [newInventorySaving, setNewInventorySaving] = useState(false);
  // CAPEX button: the same dialog, the inventory is saved with is_capex = true.
  const [newInventoryCapex, setNewInventoryCapex] = useState(false);

  const openNewInventory = useCallback(async (row: WaybillItem, capex = false) => {
    setNewInventoryCapex(capex);
    setNewInventoryRow(row);
    setNewInventoryInfo(null);
    setNewInventoryError(null);
    setNewInventoryName(row.goods_name ?? '');
    setNewInventoryGroup('');
    try {
      const res = await fetch(`/api/waybill-items/create-inventory?id=${row.id}`);
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error || 'Failed to prepare the new inventory');
      setNewInventoryInfo(body);
      setNewInventoryName(body.name || row.goods_name || '');
      setNewInventoryGroup(body.default_group_uuid ?? '');
    } catch (error) {
      setNewInventoryError(error instanceof Error ? error.message : 'Failed to prepare the new inventory');
    }
  }, []);

  const closeNewInventory = useCallback(() => {
    setNewInventoryRow(null);
    setNewInventoryInfo(null);
    setNewInventoryError(null);
  }, []);

  const addInventoryOption = useCallback((uuid: string, label: string, dimensionUuid: string) => {
    setInventoryOptionsByDimension((current) => {
      const next = new Map(current ?? []);
      const list = [...(next.get(dimensionUuid) ?? []), { uuid, label, search: label.toLowerCase() }];
      list.sort((a, b) => a.label.localeCompare(b.label));
      next.set(dimensionUuid, list);
      return next;
    });
  }, []);

  const saveNewInventory = useCallback(async () => {
    if (!newInventoryRow || !newInventoryInfo) return;
    setNewInventorySaving(true);
    setNewInventoryError(null);
    try {
      const res = await fetch('/api/waybill-items/create-inventory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: newInventoryRow.id, name: newInventoryName, inventory_group_uuid: newInventoryGroup, is_capex: newInventoryCapex }),
      });
      const body = await res.json();
      if (!res.ok) {
        if (body?.existing) setNewInventoryInfo((info) => (info ? { ...info, existing: body.existing } : info));
        throw new Error(body?.error || 'Failed to create the inventory');
      }
      addInventoryOption(body.uuid, body.label, body.dimension_uuid);
      const row = newInventoryRow;
      closeNewInventory();
      await pickInventory(row, body.uuid, body.label);
    } catch (error) {
      setNewInventoryError(error instanceof Error ? error.message : 'Failed to create the inventory');
    } finally {
      setNewInventorySaving(false);
    }
  }, [addInventoryOption, closeNewInventory, newInventoryCapex, newInventoryGroup, newInventoryInfo, newInventoryName, newInventoryRow, pickInventory]);

  const bindExistingInventory = useCallback(async () => {
    const existing = newInventoryInfo?.existing;
    const row = newInventoryRow;
    if (!existing || !row) return;
    closeNewInventory();
    await pickInventory(row, existing.uuid);
  }, [closeNewInventory, newInventoryInfo, newInventoryRow, pickInventory]);

  const renderedRows = useMemo(() => {
    if (paginatedData.length === 0) {
      return (
        <tr style={{ display: 'table', width: '100%', tableLayout: 'fixed' }}>
          <td className="px-3 py-6 text-center text-muted-foreground" colSpan={visibleColumns.length + 2}>
            {loading ? lt('Loading...') : lt('No items found')}
          </td>
        </tr>
      );
    }

    return virtualRows.map((virtualRow) => {
      const row = paginatedData[virtualRow.index];
      if (!row) return null;
      return (
        <tr
          key={row.id}
          data-index={virtualRow.index}
          ref={rowVirtualizer.measureElement}
          className="border-t"
          style={{
            position: 'absolute',
            top: 0,
            transform: `translateY(${virtualRow.start}px)`,
            display: 'table',
            width: '100%',
            tableLayout: 'fixed',
          }}
        >
          <td className="px-3 py-2" style={{ width: 48, minWidth: 48, maxWidth: 48 }}>
            <Checkbox
              checked={selectedIds.has(row.id)}
              {...shiftSelect(row.id, () => visibleIds, selectedIds.has(row.id), applyToSet(setSelectedIds))}
              onCheckedChange={(checked) => toggleSelectRow(row.id, Boolean(checked))}
            />
          </td>
          {visibleColumns.map((col) => (
            <td
              key={col.key}
              className="overflow-hidden px-3 py-2"
              style={{ width: col.width, minWidth: col.width, maxWidth: col.width }}
            >
              {col.key === 'inventory_name' ? (
                <InventoryCellPicker
                  valueUuid={row.inventory_uuid}
                  valueLabel={row.inventory_name}
                  options={
                    !inventoryOptionsByDimension
                      ? null
                      : row.dimension_uuid
                        ? inventoryOptionsByDimension.get(row.dimension_uuid) ?? []
                        : []
                  }
                  disabledReason={
                    row.dimension_uuid
                      ? null
                      : `Unit "${row.unit ?? ''}" is not mapped to a dimension. Map it in Unit Text → Dimension Mapping first.`
                  }
                  busy={bindingIds.has(row.id)}
                  onSelect={(inventoryUuid) => void pickInventory(row, inventoryUuid)}
                />
              ) : col.key === 'waybill_no' ? (
                // The waybill's PDF from RS.ge, opened in a new tab as on the Waybills page.
                <div className="flex items-center gap-1">
                  <div className="min-w-0 flex-1 truncate" title={row.waybill_no ?? ''}>
                    {row.waybill_no ?? ''}
                  </div>
                  {row.rs_id && (
                    <button
                      type="button"
                      title={lt('Open waybill PDF in a new tab')}
                      className="flex-shrink-0 text-red-500 transition-colors hover:text-red-700"
                      onClick={() => openWaybillPdf(row.rs_id!)}
                    >
                      <FileText className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ) : col.key === 'suggested_inventory_name' && (row.suggested_inventory_name || (!row.inventory_uuid && row.dimension_uuid)) ? (
                <div className="flex items-center gap-2">
                  {row.inventory_match_method === 'expanded' && (
                    // Step 5: same kind of item in the closest size or variant, not the exact product.
                    <span
                      className="shrink-0 rounded border border-amber-300 bg-amber-50 px-1 text-xs text-amber-800"
                      title={lt('Closest size or variant (step 5), not the exact product. Check before confirming.')}
                    >
                      ≈
                    </span>
                  )}
                  {row.inventory_match_method === 'kind' && (
                    // Step 6: same kind of item, any size, brand or model (same unit).
                    <span
                      className="shrink-0 rounded border border-violet-300 bg-violet-50 px-1 text-xs text-violet-800"
                      title={lt('Same kind of item (step 6): may be another size, brand or model. Check before confirming.')}
                    >
                      ~
                    </span>
                  )}
                  {row.suggested_inventory_name ? (
                    <div
                      className="min-w-0 flex-1 truncate"
                      title={`${row.suggested_inventory_name} (${row.inventory_match_method ?? ''}${
                        row.inventory_match_method === 'fuzzy' && row.inventory_match_score !== null && row.inventory_match_score !== undefined
                          ? ` ${Math.round(row.inventory_match_score * 100)}%`
                          : ''
                      })`}
                    >
                      {row.suggested_inventory_name}
                    </div>
                  ) : (
                    <div className="min-w-0 flex-1" />
                  )}
                  {row.inventory_match_status === 'suggested' && (row.suggestion_group_count ?? 0) > 1 && (
                    <span
                      className="shrink-0 rounded border px-1 text-xs text-muted-foreground"
                      title={`${row.suggestion_group_count} items with this goods name have the same suggestion; confirming one confirms all`}
                    >
                      ×{row.suggestion_group_count}
                    </span>
                  )}
                  {row.inventory_match_status === 'suggested' && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-6 shrink-0 px-2"
                      title={
                        (row.suggestion_group_count ?? 0) > 1
                          ? lt('Bind all {v0} identical items to the suggested inventory', { v0: row.suggestion_group_count })
                          : lt('Bind this item to the suggested inventory')
                      }
                      disabled={confirmingIds.has(row.id)}
                      onClick={() => confirmRows([row])}
                    >
                      <Check className="h-3 w-3" />
                    </Button>
                  )}
                  {row.inventory_match_status === 'suggested' && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-6 shrink-0 px-2 text-red-600 hover:text-red-700"
                      title={
                        (row.suggestion_group_count ?? 0) > 1
                          ? lt('Decline this suggestion for all {v0} identical items', { v0: row.suggestion_group_count })
                          : lt('Decline this suggestion')
                      }
                      disabled={confirmingIds.has(row.id)}
                      onClick={() => declineRows([row])}
                    >
                      <X className="h-3 w-3" />
                    </Button>
                  )}
                  {!row.inventory_uuid && row.dimension_uuid && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-6 shrink-0 px-2 text-blue-600 hover:text-blue-700"
                      title={lt('Create a new inventory from this item and bind it')}
                      disabled={bindingIds.has(row.id)}
                      onClick={() => void openNewInventory(row)}
                    >
                      <Plus className="h-3 w-3" />
                    </Button>
                  )}
                  {!row.inventory_uuid && row.dimension_uuid && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-6 shrink-0 px-1.5 text-[10px] font-semibold text-purple-700 hover:text-purple-800"
                      title={lt('Create a new CAPEX inventory from this item and bind it')}
                      disabled={bindingIds.has(row.id)}
                      onClick={() => void openNewInventory(row, true)}
                    >
                      CAPEX
                    </Button>
                  )}
                </div>
              ) : (
                <div
                  className="truncate"
                  title={String(col.key === 'inventory_match' ? matchTooltip(row) : formatCell(getCellValue(row, col.key), col.format))}
                >
                  {formatCell(getCellValue(row, col.key), col.format)}
                </div>
              )}
            </td>
          ))}
          <td className="px-3 py-2" style={{ width: 96, minWidth: 96, maxWidth: 96 }}>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => setSelected(row)}>
                <Eye className="h-4 w-4" />
              </Button>
              <Button variant="outline" size="sm" onClick={() => setEditing(row)}>
                <Edit2 className="h-4 w-4" />
              </Button>
            </div>
          </td>
        </tr>
      );
    });
  }, [paginatedData, loading, selectedIds, setEditing, setSelected, shiftSelect, visibleIds, toggleSelectRow, visibleColumns, getCellValue, virtualRows, rowVirtualizer, confirmingIds, confirmRows, declineRows, openNewInventory, inventoryOptionsByDimension, bindingIds, pickInventory]);

  const resetBulkEdit = () => {
    setBulkProjectUuid('');
    setBulkFinancialCodeUuid('');
    setIsBulkSaving(false);
  };

  const handleBulkEditSave = async () => {
    if (!selectedIds.size) return;
    if (!bulkProjectUuid && !bulkFinancialCodeUuid) {
      alert(lt('Select at least one field to update'));
      return;
    }
    setIsBulkSaving(true);
    try {
      const payload: Record<string, any> = {
        ids: Array.from(selectedIds),
      };

      if (bulkProjectUuid !== '') {
        payload.project_uuid = bulkProjectUuid === NONE_OPTION_VALUE ? null : bulkProjectUuid;
      }

      if (bulkFinancialCodeUuid !== '') {
        payload.financial_code_uuid =
          bulkFinancialCodeUuid === NONE_OPTION_VALUE ? null : bulkFinancialCodeUuid;
      }

      const response = await fetch('/api/waybill-items/bindings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(body?.error || 'Bulk update failed');
      }
      setData((prev) =>
        prev.map((row) => {
          if (!selectedIds.has(row.id)) return row;
          return {
            ...row,
            project_uuid: bulkProjectUuid !== ''
              ? (bulkProjectUuid === NONE_OPTION_VALUE ? null : bulkProjectUuid)
              : row.project_uuid || null,
            financial_code_uuid: bulkFinancialCodeUuid !== ''
              ? (bulkFinancialCodeUuid === NONE_OPTION_VALUE ? null : bulkFinancialCodeUuid)
              : row.financial_code_uuid || null,
          };
        })
      );
      refreshAfterChange();
      setIsBulkEditOpen(false);
      resetBulkEdit();
    } catch (err: any) {
      console.error('Bulk update error', err);
      alert(err?.message || lt('Bulk update failed'));
    } finally {
      setIsBulkSaving(false);
    }
  };

  const handleClearFilters = () => {
    logFilter('CLEAR_FILTERS_START', { 
      columnFiltersCount: columnFilters.length,
      advancedFiltersCount: advancedFilters.size,
      hasSearch: !!appliedSearch,
      periodFrom,
      periodTo,
    });
    setColumnFilters([]);
    setAdvancedFilters(new Map());
    setSearch('');
    setAppliedSearch('');
    setPeriodFrom('');
    setPeriodTo('');
    setCurrentPage(1);
    logFilter('CLEAR_FILTERS_COMPLETE', { timestamp: new Date().toISOString() });
  };

  const handleExportXlsx = async () => {
    if (total === 0) {
      alert(lt('No data to export'));
      return;
    }
    try {
      setIsExporting(true);
      const params = new URLSearchParams();
      if (appliedSearch.trim()) params.set('search', appliedSearch.trim());
      if (periodFrom) params.set('periodFrom', periodFrom);
      if (periodTo) params.set('periodTo', periodTo);
      if (sortColumn) params.set('sortColumn', sortColumn);
      if (sortDirection) params.set('sortDirection', sortDirection);
      params.set('includeFacets', 'false');
      params.set('exportAll', 'true');
      const exportFilters = buildQueryParams({ includeFacets: false, includePagination: false }).get('filters');
      if (exportFilters) params.set('filters', exportFilters);

      const response = await fetchWaybillItemsQuery(new URLSearchParams(params.toString()));
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body?.error || 'Failed to export items');
      const exportData: WaybillItem[] = Array.isArray(body.data) ? body.data : [];
      if (exportData.length === 0) {
        alert(lt('No data to export'));
        return;
      }

      const formatExportDate = (value: any) => {
        const date = typeof value === 'string' || value instanceof Date ? new Date(value) : null;
        if (!date || Number.isNaN(date.getTime())) return '';
        const day = String(date.getDate()).padStart(2, '0');
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const year = String(date.getFullYear());
        return `${day}.${month}.${year}`;
      };

      const toExcelSerial = (value: string) => {
        if (!value) return null;
        const trimmed = value.trim();
        if (!trimmed) return null;
        if (/^\d{2}\.\d{2}\.\d{4}$/.test(trimmed)) {
          const [dayStr, monthStr, yearStr] = trimmed.split('.');
          const day = Number(dayStr);
          const month = Number(monthStr);
          const year = Number(yearStr);
          if (!day || !month || !year) return null;
          const utc = Date.UTC(year, month - 1, day);
          return utc / 86400000 + 25569;
        }
        const parsed = new Date(trimmed);
        if (Number.isNaN(parsed.getTime())) return null;
        const utc = Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate());
        return utc / 86400000 + 25569;
      };

      const exportColumns = visibleColumns;
      const dateColumnIndexes = exportColumns
        .map((col, index) => ((col.format === 'date' || col.format === 'datetime') ? index : -1))
        .filter((index) => index >= 0);

      const header = exportColumns.map((col) => col.label);
      const rows = exportData.map((row) =>
        exportColumns.map((col) => {
          const rawValue = getCellValue(row, col.key);
          if (col.format === 'date' || col.format === 'datetime') {
            return formatExportDate(rawValue);
          }
          if (col.format === 'boolean') return rawValue ? 'Yes' : 'No';
          if (rawValue === null || rawValue === undefined) return '';
          return String(rawValue);
        })
      );

      const worksheet = XLSX.utils.aoa_to_sheet([header, ...rows]);
      if (dateColumnIndexes.length > 0) {
        for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
          for (const colIndex of dateColumnIndexes) {
            const value = rows[rowIndex][colIndex];
            const serial = toExcelSerial(String(value || ''));
            if (serial === null) continue;
            const cellAddress = XLSX.utils.encode_cell({ r: rowIndex + 1, c: colIndex });
            worksheet[cellAddress] = { t: 'n', v: serial, z: 'dd.mm.yyyy' };
          }
        }
      }
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'Waybill Items');
      const dateStamp = new Date().toISOString().slice(0, 10);
      XLSX.writeFile(workbook, `waybill-items-${dateStamp}.xlsx`, { bookType: 'xlsx' });
    } catch (error: any) {
      alert(error?.message || lt('Failed to export items'));
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between">
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <div className="relative w-full sm:w-80">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => {
                logFilter('SEARCH_INPUT_CHANGED', { searchTerm: e.target.value, length: e.target.value.length });
                setSearch(e.target.value);
              }}
              placeholder={lt('Search items...')}
              className="pl-9"
              onKeyDown={(e) => {
                if (e.key === 'Enter') runSearch();
              }}
            />
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-2 rounded-md border border-gray-200 bg-white px-2 py-1">
              <Label htmlFor="itemsPeriodFrom" className="text-xs text-gray-600 whitespace-nowrap">{lt('From period')}</Label>
              <Input
                id="itemsPeriodFrom"
                type="month"
                value={periodFrom}
                onChange={(e) => {
                  logFilter('PERIOD_FROM_CHANGED', { newValue: e.target.value, oldValue: periodFrom });
                  setPeriodFrom(e.target.value);
                  setCurrentPage(1);
                }}
                className="h-8 w-36"
              />
            </div>
            <div className="flex items-center gap-2 rounded-md border border-gray-200 bg-white px-2 py-1">
              <Label htmlFor="itemsPeriodTo" className="text-xs text-gray-600 whitespace-nowrap">{lt('To period')}</Label>
              <Input
                id="itemsPeriodTo"
                type="month"
                value={periodTo}
                onChange={(e) => {
                  logFilter('PERIOD_TO_CHANGED', { newValue: e.target.value, oldValue: periodTo });
                  setPeriodTo(e.target.value);
                  setCurrentPage(1);
                }}
                className="h-8 w-36"
              />
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="gap-2"
            onClick={handleManualRefresh}
            disabled={isRefreshing}
            title={lt('Refresh data')}
          >
            <span className={isRefreshing ? 'animate-spin' : ''}>🔄</span>
            {isRefreshing ? lt('Refreshing...') : lt('Refresh')}
          </Button>
        </div>

        <div className="flex items-center gap-2">
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm">
                <Settings className="h-4 w-4 mr-2" />
                <T k="toolbar.columns" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-64">
              <div className="space-y-3">
                <div className="text-sm font-medium">{lt('Show columns')}</div>
                <div className="space-y-2 max-h-64 overflow-auto">
                  {columns.map((col) => (
                    <label key={col.key} className="flex items-center gap-2 text-sm">
                      <Checkbox
                        checked={col.visible}
                        onCheckedChange={(checked) =>
                          setColumns((prev) =>
                            prev.map((item) =>
                              item.key === col.key ? { ...item, visible: Boolean(checked) } : item
                            )
                          )
                        }
                      />
                      <span><ColumnName label={col.label} /></span>
                    </label>
                  ))}
                </div>
              </div>
            </PopoverContent>
          </Popover>
          <ClearFiltersButton
            activeCount={
              columnFilters.length +
              advancedFilters.size +
              (appliedSearch ? 1 : 0) +
              (periodFrom ? 1 : 0) +
              (periodTo ? 1 : 0)
            }
            onClear={handleClearFilters}
          />
          <Dialog open={newInventoryRow !== null} onOpenChange={(open) => { if (!open && !newInventorySaving) closeNewInventory(); }}>
            <DialogContent className="max-w-lg">
              <DialogHeader>
                <DialogTitle>{newInventoryCapex ? lt('New CAPEX inventory from waybill item') : lt('New inventory from waybill item')}</DialogTitle>
              </DialogHeader>
              {newInventoryRow && (
                <div className="space-y-4">
                  <div className="text-sm text-muted-foreground">
                    {lt('Waybill')}{' '}{newInventoryRow.waybill_no ?? ''}: {newInventoryRow.goods_name ?? ''}
                  </div>
                  {!newInventoryInfo && !newInventoryError && <div className="text-sm">{lt('Loading…')}</div>}
                  {newInventoryInfo && (
                    <>
                      <div className="grid grid-cols-2 gap-3 text-sm">
                        <div>
                          <div className="text-muted-foreground">{lt('Internal number')}</div>
                          <div className="font-medium">{newInventoryInfo.next_internal_number}</div>
                        </div>
                        <div>
                          <div className="text-muted-foreground">{lt('Unit')}</div>
                          <div className="font-medium">{newInventoryInfo.dimension ?? newInventoryInfo.unit ?? ''}</div>
                        </div>
                      </div>
                      {newInventoryCapex && (
                        <div className="rounded border border-purple-200 bg-purple-50 px-2 py-1 text-sm text-purple-800">
                          {lt('The inventory is saved as CAPEX.')}
                        </div>
                      )}
                      <div className="space-y-1">
                        <Label htmlFor="new-inventory-name">{lt('Name')}</Label>
                        <Input id="new-inventory-name" value={newInventoryName} onChange={(e) => setNewInventoryName(e.target.value)} />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="new-inventory-group">{lt('Group')}</Label>
                        <select
                          id="new-inventory-group"
                          className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                          value={newInventoryGroup}
                          onChange={(e) => setNewInventoryGroup(e.target.value)}
                        >
                          <option value="">{lt('Choose a group')}</option>
                          {newInventoryInfo.groups.map((group) => (
                            <option key={group.uuid} value={group.uuid}>{group.name}</option>
                          ))}
                        </select>
                        {newInventoryInfo.groups.length === 0 && (
                          <div className="text-xs text-red-600">{lt('No active group has this unit. Add one on Inventory Groups first.')}</div>
                        )}
                      </div>
                      {newInventoryInfo.existing && (
                        <div className="rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
                          {lt('An inventory with this name and unit already exists:')}{' '}
                          <span className="font-medium">
                            {[newInventoryInfo.existing.internal_number, newInventoryInfo.existing.group_name, newInventoryInfo.existing.name].filter(Boolean).join(' | ')}
                          </span>
                          <div className="mt-2">
                            <Button size="sm" variant="outline" onClick={() => void bindExistingInventory()} disabled={newInventorySaving}>
                              {lt('Bind to the existing one')}
                            </Button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                  {newInventoryError && <div className="text-sm text-red-600">{newInventoryError}</div>}
                  <div className="flex justify-end gap-2">
                    <Button variant="outline" onClick={closeNewInventory} disabled={newInventorySaving}>{lt('Cancel')}</Button>
                    <Button
                      onClick={() => void saveNewInventory()}
                      disabled={!newInventoryInfo || newInventorySaving || !newInventoryName.trim() || !newInventoryGroup}
                    >
                      {newInventorySaving ? lt('Creating…') : newInventoryCapex ? lt('Create CAPEX and bind') : lt('Create and bind')}
                    </Button>
                  </div>
                </div>
              )}
            </DialogContent>
          </Dialog>
          {selectedIds.size > 0 && (
            <Dialog open={isBulkEditOpen} onOpenChange={(open) => {
              setIsBulkEditOpen(open);
              if (!open) resetBulkEdit();
            }}>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>{lt('Edit')}{' '}{selectedIds.size}{' '}{lt('selected items')}</DialogTitle>
                </DialogHeader>
                <div className="space-y-4">
                  <p className="text-sm text-muted-foreground">
                    {lt('Gives these items their own project or financial code (splits their waybills). Fields left empty are not changed.')}
                  </p>
                  <div className="space-y-2">
                    <Label>{lt('Project')}</Label>
                    <Combobox
                      options={projectOptionsWithNone}
                      value={bulkProjectUuid}
                      onValueChange={setBulkProjectUuid}
                      placeholder={lt('Select project')}
                      searchPlaceholder={lt('Search projects...')}
                      emptyText={lt('No projects found')}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>{lt('Financial Code')}</Label>
                    <Combobox
                      options={financialCodeOptionsWithNone}
                      value={bulkFinancialCodeUuid}
                      onValueChange={setBulkFinancialCodeUuid}
                      placeholder={lt('Select financial code')}
                      searchPlaceholder={lt('Search financial codes...')}
                      emptyText={lt('No financial codes found')}
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-4">
                  <Button variant="outline" onClick={() => setIsBulkEditOpen(false)} disabled={isBulkSaving}>
                    {lt('Cancel')}
                  </Button>
                  <Button onClick={handleBulkEditSave} disabled={isBulkSaving}>
                    {isBulkSaving ? lt('Saving...') : lt('Apply Updates')}
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
          )}
          {selectedIds.size > 0 && (
            <Button variant="outline" size="sm" onClick={() => setIsBulkEditOpen(true)}>
              <Edit2 className="mr-1 h-4 w-4" />
              {lt('Edit selected (')}{selectedIds.size})
            </Button>
          )}
          {selectedSuggestedIds.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => confirmRows(selectedSuggestedRows)}
              disabled={selectedSuggestedIds.some((id) => confirmingIds.has(id))}
            >
              <Check className="mr-1 h-4 w-4" />
              {lt('Confirm suggestions (')}{selectedSuggestedIds.length})
            </Button>
          )}
          {selectedSuggestedIds.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              className="text-red-600 hover:text-red-700"
              onClick={() => declineRows(selectedSuggestedRows)}
              disabled={selectedSuggestedIds.some((id) => confirmingIds.has(id))}
            >
              <X className="mr-1 h-4 w-4" />
              {lt('Decline suggestions (')}{selectedSuggestedIds.length})
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={handleExportXlsx}
            disabled={isExporting || total === 0}
          >
            {isExporting ? lt('Exporting...') : lt('Export XLSX')}
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
        <div>{lt('Total records:')}{' '}{total}</div>
        <div className="flex items-center gap-2">
          <span>{lt('Rows per page')}</span>
          <select
            className="border rounded px-2 py-1 text-sm"
            value={pageSize}
            onChange={(e) => {
              const nextSize = Number(e.target.value) || 200;
              setPageSize(nextSize);
              setCurrentPage(1);
            }}
          >
            {[100, 200, 300, 500, 1000].map((size) => (
              <option key={size} value={size}>{size}</option>
            ))}
          </select>
        </div>
      </div>

      <div ref={tableContainerRef} className="overflow-auto border rounded max-h-[70vh]">
        <table style={{ tableLayout: 'fixed', width: '100%' }} className="min-w-full text-sm">
          <thead
            className="bg-background"
            style={{
              display: 'table',
              width: '100%',
              tableLayout: 'fixed',
              position: 'sticky',
              top: 0,
              zIndex: 20,
            }}
          >
            <tr>
              <th
                className="text-left px-3 py-2"
                style={{ width: 48, minWidth: 48, maxWidth: 48 }}
              >
                <Checkbox
                  checked={allVisibleSelected ? true : someVisibleSelected ? 'indeterminate' : false}
                  onCheckedChange={(checked) => toggleSelectAllVisible(Boolean(checked))}
                  disabled={!visibleIds.length}
                />
              </th>
              {visibleColumns.map((col) => (
                <th
                  key={col.key}
                  className={`text-left px-3 py-2 relative select-none cursor-move overflow-hidden ${
                    draggedColumn === col.key ? 'opacity-50' : ''
                  } ${
                    dragOverColumn === col.key ? 'border-l-4 border-blue-500' : ''
                  }`}
                  style={{ width: col.width, minWidth: col.width, maxWidth: col.width }}
                  draggable={!isResizing}
                  onDragStart={(event) => handleDragStart(event, col.key)}
                  onDragOver={(event) => handleDragOver(event, col.key)}
                  onDragLeave={handleDragLeave}
                  onDrop={(event) => handleDrop(event, col.key)}
                  onDragEnd={handleDragEnd}
                >
                  <div className="flex items-center gap-2 pr-4 overflow-hidden">
                    <button
                      type="button"
                      className="flex items-center gap-1 min-w-0"
                      onClick={() => {
                        if (!col.sortable) return;
                        const current = sorting;
                        if (current?.id === col.key) {
                          setSorting({ id: col.key, desc: !current.desc });
                        } else {
                          setSorting({ id: col.key, desc: false });
                        }
                      }}
                    >
                      <span className="truncate font-medium"><ColumnName label={col.label} /></span>
                      {sortColumn === col.key && (sortDirection === 'asc' ? (
                        <ArrowUp className="h-3 w-3 text-muted-foreground" />
                      ) : (
                        <ArrowDown className="h-3 w-3 text-muted-foreground" />
                      ))}
                    </button>
                    {col.filterable && (
                      <ColumnFilterPopover
                        columnKey={col.key}
                        columnLabel={col.label}
                        values={getUniqueValues(col.key)}
                        onOpen={() => loadFacetValues(col.key)}
                        onFacetSearch={isDateColumn(col.format) ? undefined : (search) => loadFacetValues(col.key, search)}
                        sortValues={
                          col.key === 'waybill_activation_date'
                            ? sortDayLabels
                            : isDateColumn(col.format)
                              ? sortDateRawValues
                              : undefined
                        }
                        activeFilters={filtersMap.get(col.key) || new Set()}
                        activeFilter={advancedFilters.get(col.key)}
                        onFilterChange={(values) => {
                          logFilter('COLUMN_FILTER_CHANGED', { columnKey: col.key, columnLabel: col.label, filterCount: values.size });
                          setColumnFilters((prev: { id: string; value: any[] }[]) => {
                            const existing = prev.find(f => f.id === col.key);
                            if (values.size === 0) {
                              return prev.filter(f => f.id !== col.key);
                            }
                            const newFilter = { id: col.key, value: Array.from(values) };
                            if (existing) {
                              return prev.map(f => f.id === col.key ? newFilter : f);
                            }
                            return [...prev, newFilter];
                          });
                          setCurrentPage(1);
                        }}
                        {...(!col.format || col.format === 'text' ? {
                          onAdvancedFilterChange: (filter: ColumnFilter | null) => {
                            logFilter('ADVANCED_FILTER_CHANGED', { columnKey: col.key, columnLabel: col.label });
                            setAdvancedFilters((prev: Map<ColumnKey, ColumnFilter>) => {
                              const next = new Map(prev);
                              if (filter) next.set(col.key, filter);
                              else next.delete(col.key);
                              return next;
                            });
                            setCurrentPage(1);
                          },
                        } : {})}
                        onSort={(direction) => {
                          logFilter('SORT_CHANGED', { columnKey: col.key, columnLabel: col.label, direction });
                          setSorting({ id: col.key, desc: direction === 'desc' });
                          setCurrentPage(1);
                        }}
                        columnFormat={col.format}
                        renderValue={(value) => renderFilterValue(col.key, value)}
                      />
                    )}
                  </div>
                  <div
                    className="absolute top-0 right-0 bottom-0 w-5 cursor-col-resize hover:bg-blue-500/20 active:bg-blue-600/40 z-10"
                    style={{ marginRight: '-10px' }}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      const thElement = event.currentTarget.parentElement as HTMLElement | null;
                      if (!thElement) return;
                      setIsResizing({
                        column: col.key,
                        startX: event.clientX,
                        startWidth: col.width,
                        element: thElement,
                      });
                    }}
                    title={lt('Drag to resize')}
                  >
                    <div className="absolute right-2 top-0 bottom-0 w-1 bg-gray-300 hover:bg-blue-500 transition-colors" />
                  </div>
                </th>
              ))}
              <th
                className="text-left px-3 py-2"
                style={{ width: 96, minWidth: 96, maxWidth: 96 }}
              >
                <ColumnName label="Actions" />
              </th>
            </tr>
          </thead>
          <tbody style={{ display: 'block', position: 'relative', height: totalSize, width: '100%' }}>
            {renderedRows}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <div>
          {lt('Page')}{' '}{currentPage}{' '}{lt('of')}{' '}{totalPages}
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={currentPage <= 1 || loading}
            onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
          >
            {lt('Previous')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={currentPage >= totalPages || loading}
            onClick={() =>
              setCurrentPage((prev) => Math.min(totalPages || 1, prev + 1))
            }
          >
            {lt('Next')}
          </Button>
        </div>
      </div>

      <Dialog open={!!selected} onOpenChange={() => setSelected(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{lt('Item Details')}</DialogTitle>
          </DialogHeader>
          <pre className="text-xs bg-muted/50 p-3 rounded max-h-[60vh] overflow-auto">
            {selected ? JSON.stringify(selected, null, 2) : ''}
          </pre>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editing} onOpenChange={() => setEditing(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{lt('Edit Item')}</DialogTitle>
          </DialogHeader>
          {editing && (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label>{lt('Project')}</Label>
                <Combobox
                  options={projectOptionsWithNone}
                  value={editing.project_uuid ?? NONE_OPTION_VALUE}
                  onValueChange={(value) =>
                    setEditing({
                      ...editing,
                      project_uuid: value === NONE_OPTION_VALUE ? null : value,
                    })
                  }
                  placeholder={lt('Select project')}
                  searchPlaceholder={lt('Search projects...')}
                  emptyText={lt('No projects found')}
                />
              </div>
              <div className="space-y-2">
                <Label>{lt('Financial Code')}</Label>
                <Combobox
                  options={financialCodeOptionsWithNone}
                  value={editing.financial_code_uuid ?? NONE_OPTION_VALUE}
                  onValueChange={(value) =>
                    setEditing({
                      ...editing,
                      financial_code_uuid: value === NONE_OPTION_VALUE ? null : value,
                    })
                  }
                  placeholder={lt('Select financial code')}
                  searchPlaceholder={lt('Search financial codes...')}
                  emptyText={lt('No financial codes found')}
                />
              </div>
              <div className="space-y-2">
                <Label>{lt('Corresponding Account')}</Label>
                <div className="w-full rounded border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
                  {editing.corresponding_account || '—'}
                </div>
                <p className="text-xs text-muted-foreground">
                  Follows the financial code: the waybill&apos;s account for the waybill&apos;s code, otherwise the code&apos;s ORIS account.
                </p>
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setEditing(null)}>{lt('Cancel')}</Button>
                <Button onClick={handleSaveEdit}>{lt('Save')}</Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
