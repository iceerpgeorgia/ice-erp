'use client';

import React, { useMemo, useState } from 'react';
import { applyToSet, useShiftSelect } from '@/lib/use-shift-select';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Filter, Search } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Checkbox } from '../ui/checkbox';

// Resizable filter window (AI chat requests №6/7, 2026-12-01): drag the bottom-right grip to make the
// window wider (longer value texts) and taller (more values). One size for every column filter, kept
// in this browser; double-click the grip to go back to the default size.
const FILTER_SIZE_KEY = 'column-filter-popover-size';
const DEFAULT_FILTER_WIDTH = 320; // w-80
const DEFAULT_LIST_HEIGHT = 192; // max-h-48
type FilterSize = { width: number; listHeight: number };
const clampFilterSize = (size: FilterSize): FilterSize => {
  const maxWidth = typeof window === 'undefined' ? 1200 : Math.max(DEFAULT_FILTER_WIDTH, window.innerWidth - 32);
  const maxList = typeof window === 'undefined' ? 800 : Math.max(DEFAULT_LIST_HEIGHT, window.innerHeight - 320);
  return {
    width: Math.round(Math.min(maxWidth, Math.max(DEFAULT_FILTER_WIDTH, size.width))),
    listHeight: Math.round(Math.min(maxList, Math.max(DEFAULT_LIST_HEIGHT, size.listHeight))),
  };
};
const readFilterSize = (): FilterSize | null => {
  try {
    const raw = JSON.parse(window.localStorage.getItem(FILTER_SIZE_KEY) || 'null');
    if (raw && Number.isFinite(raw.width) && Number.isFinite(raw.listHeight)) return clampFilterSize(raw);
  } catch {
    // storage unavailable or invalid: default size
  }
  return null;
};
import type {
  ColumnFilter,
  ColumnFormat,
  NumericOperator,
  TextOperator,
  DateOperator,
} from './table-filters';
import { BLANK_FACET_TOKEN } from './table-filters';
import { inferFilterMode, hasActiveFilter } from './table-filters';
import { ColumnName, lt, ltx } from '@/lib/i18n/client';

// ─── Value helpers ──────────────────────────────────────────────────────────

const isBlankValue = (value: any, renderValue?: (value: any) => string) => {
  if (value === BLANK_FACET_TOKEN) return true;
  if (value === null || value === undefined) return true;
  const text = (renderValue ? renderValue(value) : String(value)).trim().toLowerCase();
  return text === '' || text === 'blank' || text === '(blank)';
};

const getFacetLabel = (value: any, renderValue?: (value: any) => string) => {
  if (value === BLANK_FACET_TOKEN) return '(Blank)';
  return renderValue ? renderValue(value) : String(value);
};

const isBankPriorityLabel = (label: string) => {
  const normalized = label.trim().toLowerCase();
  if (!normalized) return false;

  return (
    /(^|\s)bank(\s|$)/.test(normalized) ||
    normalized.startsWith('bog') ||
    normalized.startsWith('tbc') ||
    normalized.includes('bank of georgia')
  );
};

const normalizeFacetValues = (rawValues: any[], renderValue?: (value: any) => string) => {
  const normalized: any[] = [];
  let hasBlank = false;

  rawValues.forEach((value) => {
    if (isBlankValue(value, renderValue)) {
      hasBlank = true;
      return;
    }
    normalized.push(value);
  });

  if (hasBlank) {
    normalized.push(BLANK_FACET_TOKEN);
  }

  return normalized;
};

const normalizeFacetSelection = (selection: Set<any>, renderValue?: (value: any) => string) => {
  const normalized = new Set<any>();
  let hasBlank = false;

  selection.forEach((value) => {
    if (isBlankValue(value, renderValue)) {
      hasBlank = true;
      return;
    }
    normalized.add(value);
  });

  if (hasBlank) {
    normalized.add(BLANK_FACET_TOKEN);
  }

  return normalized;
};

const defaultSortValues = (values: any[], renderValue?: (value: any) => string) =>
  [...values].sort((a, b) => {
    const aBlank = isBlankValue(a, renderValue);
    const bBlank = isBlankValue(b, renderValue);
    if (aBlank && !bBlank) return -1;
    if (!aBlank && bBlank) return 1;

    const aLabel = getFacetLabel(a, renderValue);
    const bLabel = getFacetLabel(b, renderValue);
    const aBankPriority = isBankPriorityLabel(aLabel);
    const bBankPriority = isBankPriorityLabel(bLabel);
    if (aBankPriority && !bBankPriority) return -1;
    if (!aBankPriority && bBankPriority) return 1;

    const aIsNum = !Number.isNaN(Number(aLabel));
    const bIsNum = !Number.isNaN(Number(bLabel));

    if (aIsNum && bIsNum) {
      return Number(aLabel) - Number(bLabel);
    }
    if (aIsNum && !bIsNum) return -1;
    if (!aIsNum && bIsNum) return 1;
    return aLabel.localeCompare(bLabel);
  });

// ─── Operator labels ────────────────────────────────────────────────────────

const NUMERIC_OPERATORS: { value: NumericOperator; label: string }[] = [
  { value: 'eq', label: 'Equals (=)' },
  { value: 'neq', label: 'Not equals (≠)' },
  { value: 'gt', label: 'Greater than (>)' },
  { value: 'gte', label: 'Greater or equal (≥)' },
  { value: 'lt', label: 'Less than (<)' },
  { value: 'lte', label: 'Less or equal (≤)' },
  { value: 'between', label: 'Between' },
  { value: 'blank', label: 'Is blank' },
  { value: 'notBlank', label: 'Is not blank' },
];

const TEXT_OPERATORS: { value: TextOperator; label: string }[] = [
  { value: 'contains', label: 'Contains' },
  { value: 'notContains', label: 'Does not contain' },
  { value: 'equals', label: 'Equals' },
  { value: 'notEquals', label: 'Not equals' },
  { value: 'startsWith', label: 'Starts with' },
  { value: 'endsWith', label: 'Ends with' },
  { value: 'blank', label: 'Is blank' },
  { value: 'notBlank', label: 'Is not blank' },
];

const DATE_OPERATORS: { value: DateOperator; label: string }[] = [
  { value: 'eq', label: 'Equals' },
  { value: 'neq', label: 'Not equals' },
  { value: 'gt', label: 'After' },
  { value: 'gte', label: 'On or after' },
  { value: 'lt', label: 'Before' },
  { value: 'lte', label: 'On or before' },
  { value: 'between', label: 'Between' },
  { value: 'blank', label: 'Is blank' },
  { value: 'notBlank', label: 'Is not blank' },
];

// ─── Component ──────────────────────────────────────────────────────────────

export function ColumnFilterPopover({
  columnKey,
  columnLabel,
  values,
  activeFilter,
  activeFilters,
  onFilterChange,
  onAdvancedFilterChange,
  onSort,
  columnFormat,
  maxOptions = 250,
  renderValue,
  sortValues,
  onOpen,
  onFacetSearch,
}: {
  columnKey: string;
  columnLabel: string;
  values: any[];
  /** New unified filter – takes precedence when provided */
  activeFilter?: ColumnFilter;
  /** Legacy facet filter (backward compat) */
  activeFilters?: Set<any>;
  /** Legacy facet callback */
  onFilterChange?: (values: Set<any>) => void;
  /** New unified callback */
  onAdvancedFilterChange?: (filter: ColumnFilter | null) => void;
  onSort: (direction: 'asc' | 'desc') => void;
  /** Column format hint – controls which filter modes are available */
  columnFormat?: ColumnFormat;
  maxOptions?: number;
  renderValue?: (value: any) => string;
  sortValues?: (values: any[], renderValue?: (value: any) => string) => any[];
  onOpen?: () => void | Promise<void>;
  onFacetSearch?: (search: string) => void | Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [optionsLoading, setOptionsLoading] = useState(false);

  // Determine available modes based on column format
  const inferredMode = inferFilterMode(columnFormat);
  const showAdvanced = Boolean(onAdvancedFilterChange) && inferredMode !== 'facet';

  // ── Facet state ───────────────────────────────────────────────────────────
  const resolvedActiveFilters = activeFilter?.mode === 'facet'
    ? activeFilter.values
    : (activeFilters ?? new Set<any>());

  const [tempSelected, setTempSelected] = useState<Set<any>>(
    normalizeFacetSelection(new Set(resolvedActiveFilters), renderValue)
  );
  const [filterSearchTerm, setFilterSearchTerm] = useState('');
  const onFacetSearchRef = React.useRef(onFacetSearch);
  onFacetSearchRef.current = onFacetSearch;

  React.useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      const handler = onFacetSearchRef.current;
      if (!handler) return;
      setOptionsLoading(true);
      Promise.resolve(handler(filterSearchTerm)).finally(() => setOptionsLoading(false));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [filterSearchTerm, open]);

  // ── Mode switching ────────────────────────────────────────────────────────
  type FilterTab = 'facet' | 'condition';
  const [tab, setTab] = useState<FilterTab>(
    activeFilter && activeFilter.mode !== 'facet' ? 'condition' : 'facet'
  );

  // ── Condition state ───────────────────────────────────────────────────────
  const [numOp, setNumOp] = useState<NumericOperator>(
    activeFilter?.mode === 'numeric' ? activeFilter.operator : 'gt'
  );
  const [numVal, setNumVal] = useState<string>(
    activeFilter?.mode === 'numeric' && activeFilter.value != null ? String(activeFilter.value) : ''
  );
  const [numVal2, setNumVal2] = useState<string>(
    activeFilter?.mode === 'numeric' && activeFilter.value2 != null ? String(activeFilter.value2) : ''
  );

  const [textOp, setTextOp] = useState<TextOperator>(
    activeFilter?.mode === 'text' ? activeFilter.operator : 'contains'
  );
  const [textVal, setTextVal] = useState<string>(
    activeFilter?.mode === 'text' ? (activeFilter.value ?? '') : ''
  );

  const [dateOp, setDateOp] = useState<DateOperator>(
    activeFilter?.mode === 'date' ? activeFilter.operator : 'eq'
  );
  const [dateVal, setDateVal] = useState<string>(
    activeFilter?.mode === 'date' ? (activeFilter.value ?? '') : ''
  );
  const [dateVal2, setDateVal2] = useState<string>(
    activeFilter?.mode === 'date' ? (activeFilter.value2 ?? '') : ''
  );

  // ── Facet filtering ───────────────────────────────────────────────────────
  const normalizedValues = useMemo(
    () => normalizeFacetValues(values, renderValue),
    [values, renderValue]
  );

  const filteredValues = useMemo(() => {
    if (!filterSearchTerm) return normalizedValues;
    return normalizedValues.filter((value) =>
      getFacetLabel(value, renderValue)
        .toLowerCase()
        .includes(filterSearchTerm.toLowerCase())
    );
  }, [normalizedValues, filterSearchTerm, renderValue]);

  const sortedFilteredValues = useMemo(() => {
    if (sortValues) {
      return sortValues(filteredValues, renderValue);
    }
    return defaultSortValues(filteredValues, renderValue);
  }, [filteredValues, renderValue, sortValues]);

  // The list element lives in state, not a ref: the popover content mounts after the virtualizer
  // first runs, and only a state change re-renders it with the element in place. With a plain ref
  // the value list stayed empty until a second click or a keystroke re-rendered the popover.
  // initialRect lets the first render already show rows before the list is measured.
  const [facetScrollElement, setFacetScrollElement] = useState<HTMLDivElement | null>(null);
  const [filterSize, setFilterSize] = useState<FilterSize | null>(null);
  const startResize = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const start = { x: event.clientX, y: event.clientY };
    const base = filterSize ?? { width: DEFAULT_FILTER_WIDTH, listHeight: DEFAULT_LIST_HEIGHT };
    // Keep the window on screen: its right and bottom edges may not pass the viewport (16 px margin).
    const content = event.currentTarget.parentElement;
    const rect = content?.getBoundingClientRect();
    const listEl = facetScrollElement;
    const chromeHeight = rect ? rect.height - (listEl ? listEl.getBoundingClientRect().height : 0) : 0;
    const maxWidth = rect ? window.innerWidth - rect.left - 16 : Infinity;
    const maxList = rect ? window.innerHeight - rect.top - chromeHeight - 16 : Infinity;
    let latest = base;
    const onMove = (e: PointerEvent) => {
      const wanted = clampFilterSize({ width: base.width + (e.clientX - start.x), listHeight: base.listHeight + (e.clientY - start.y) });
      latest = {
        width: Math.max(DEFAULT_FILTER_WIDTH, Math.min(wanted.width, maxWidth)),
        listHeight: Math.max(DEFAULT_LIST_HEIGHT, Math.min(wanted.listHeight, maxList)),
      };
      setFilterSize(latest);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      try {
        window.localStorage.setItem(FILTER_SIZE_KEY, JSON.stringify(latest));
      } catch {
        // not saved: the size still applies until the page is reloaded
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };
  const resetSize = () => {
    setFilterSize(null);
    try {
      window.localStorage.removeItem(FILTER_SIZE_KEY);
    } catch {
      // ignore
    }
  };
  const facetVirtualizer = useVirtualizer({
    count: sortedFilteredValues.length,
    getScrollElement: () => facetScrollElement,
    estimateSize: () => 32,
    overscan: 8,
    initialRect: { width: 240, height: 192 },
  });

  // ── Open / close ──────────────────────────────────────────────────────────
  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) {
      if (onOpen) {
        setOptionsLoading(true);
        Promise.resolve(onOpen()).finally(() => setOptionsLoading(false));
      }
      const resolved = activeFilter?.mode === 'facet'
        ? activeFilter.values
        : (activeFilters ?? new Set<any>());
      setTempSelected(normalizeFacetSelection(new Set(resolved), renderValue));
      setFilterSearchTerm('');
      setTab(activeFilter && activeFilter.mode !== 'facet' ? 'condition' : 'facet');
      // Reset condition state from activeFilter
      if (activeFilter?.mode === 'numeric') {
        setNumOp(activeFilter.operator);
        setNumVal(activeFilter.value != null ? String(activeFilter.value) : '');
        setNumVal2(activeFilter.value2 != null ? String(activeFilter.value2) : '');
      }
      if (activeFilter?.mode === 'text') {
        setTextOp(activeFilter.operator);
        setTextVal(activeFilter.value ?? '');
      }
      if (activeFilter?.mode === 'date') {
        setDateOp(activeFilter.operator);
        setDateVal(activeFilter.value ?? '');
        setDateVal2(activeFilter.value2 ?? '');
      }
    }
  };

  // ── Apply ─────────────────────────────────────────────────────────────────
  const handleApply = () => {
    if (tab === 'facet') {
      // Facet mode should always use onFilterChange to work with columnFilters
      if (onFilterChange) {
        onFilterChange(tempSelected);
      } else if (onAdvancedFilterChange) {
        if (tempSelected.size === 0) {
          onAdvancedFilterChange(null);
        } else {
          onAdvancedFilterChange({ mode: 'facet', values: tempSelected });
        }
      }
    } else if (tab === 'condition' && onAdvancedFilterChange) {
      if (inferredMode === 'numeric') {
        if (numOp === 'blank' || numOp === 'notBlank') {
          onAdvancedFilterChange({ mode: 'numeric', operator: numOp });
        } else {
          const v = parseFloat(numVal);
          if (Number.isNaN(v)) {
            onAdvancedFilterChange(null);
          } else {
            const v2 = numOp === 'between' ? parseFloat(numVal2) : undefined;
            onAdvancedFilterChange({
              mode: 'numeric',
              operator: numOp,
              value: v,
              value2: numOp === 'between' && !Number.isNaN(v2!) ? v2 : undefined,
            });
          }
        }
      } else if (inferredMode === 'date') {
        if (dateOp === 'blank' || dateOp === 'notBlank') {
          onAdvancedFilterChange({ mode: 'date', operator: dateOp });
        } else {
          onAdvancedFilterChange({
            mode: 'date',
            operator: dateOp,
            value: dateVal || undefined,
            value2: dateOp === 'between' ? (dateVal2 || undefined) : undefined,
          });
        }
      } else if (inferredMode === 'text') {
        if (textOp === 'blank' || textOp === 'notBlank') {
          onAdvancedFilterChange({ mode: 'text', operator: textOp });
        } else if (!textVal) {
          onAdvancedFilterChange(null);
        } else {
          onAdvancedFilterChange({ mode: 'text', operator: textOp, value: textVal });
        }
      }
    }
    setOpen(false);
  };

  const handleCancel = () => {
    setOpen(false);
  };

  const handleClear = () => {
    if (onAdvancedFilterChange) {
      onAdvancedFilterChange(null);
    } else if (onFilterChange) {
      onFilterChange(new Set());
    }
    setOpen(false);
  };

  const handleSelectAll = () => {
    setTempSelected(new Set(sortedFilteredValues));
  };

  const handleClearAll = () => {
    setTempSelected(new Set());
  };

  const shiftSelect = useShiftSelect<any>();
  const handleToggle = (value: any) => {
    const nextSelected = new Set(tempSelected);
    if (nextSelected.has(value)) {
      nextSelected.delete(value);
    } else {
      nextSelected.add(value);
    }
    setTempSelected(nextSelected);
  };

  // ── Is active? ────────────────────────────────────────────────────────────
  const isActive = activeFilter
    ? hasActiveFilter(activeFilter)
    : (activeFilters ? activeFilters.size > 0 : false);

  const activeCount = activeFilter?.mode === 'facet'
    ? activeFilter.values.size
    : (activeFilters ? activeFilters.size : 0);

  const showCount = (tab === 'facet' || !activeFilter || activeFilter.mode === 'facet') && activeCount > 0;

  // ── Needs value input? ────────────────────────────────────────────────────
  const numNeedsValue = numOp !== 'blank' && numOp !== 'notBlank';
  const textNeedsValue = textOp !== 'blank' && textOp !== 'notBlank';
  const dateNeedsValue = dateOp !== 'blank' && dateOp !== 'notBlank';

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setFilterSize(readFilterSize());
        handleOpenChange(next);
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className={`h-6 px-1 ${isActive ? 'text-blue-600' : ''}`}
        >
          <Filter className="h-3 w-3" />
          {showCount && (
            <span className="ml-1 text-xs">{activeCount}</span>
          )}
          {isActive && !showCount && (
            <span className="ml-1 text-xs">●</span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="relative w-80 max-w-[calc(100vw-2rem)] max-h-[calc(100vh-2rem)] overflow-y-auto"
        align="start"
        collisionPadding={16}
        style={filterSize ? { width: filterSize.width } : undefined}
      >
        <div className="space-y-3">
          {/* Header */}
          <div className="flex items-center justify-between border-b pb-2">
            <div className="font-medium text-sm"><ColumnName label={columnLabel} /></div>
            <div className="text-xs text-muted-foreground">
              {tab === 'facet' ? lt('{v0} values', { v0: filteredValues.length }) : lt('Condition')}
            </div>
          </div>

          {/* Sort */}
          <div className="space-y-1">
            <button
              className="w-full text-left text-sm py-1 px-2 hover:bg-muted rounded"
              onClick={() => { onSort('asc'); setOpen(false); }}
            >
              {lt('Sort A to Z')}
            </button>
            <button
              className="w-full text-left text-sm py-1 px-2 hover:bg-muted rounded"
              onClick={() => { onSort('desc'); setOpen(false); }}
            >
              {lt('Sort Z to A')}
            </button>
          </div>

          {/* Tab selector (only when advanced modes available) */}
          {showAdvanced && (
            <div className="flex gap-1 border-t pt-2">
              <button
                className={`flex-1 text-xs py-1.5 rounded font-medium transition-colors ${
                  tab === 'facet'
                    ? 'bg-blue-100 text-blue-700'
                    : 'bg-gray-50 text-gray-600 hover:bg-gray-100'
                }`}
                onClick={() => setTab('facet')}
              >
                {lt('Values')}
              </button>
              <button
                className={`flex-1 text-xs py-1.5 rounded font-medium transition-colors ${
                  tab === 'condition'
                    ? 'bg-blue-100 text-blue-700'
                    : 'bg-gray-50 text-gray-600 hover:bg-gray-100'
                }`}
                onClick={() => setTab('condition')}
              >
                {lt('Condition')}
              </button>
            </div>
          )}

          <div className="border-t pt-3">
            {/* ── FACET TAB ──────────────────────────────────────────── */}
            {tab === 'facet' && (
              <>
                <div className="font-medium text-sm mb-2">{lt('Filter by values')}</div>
                <div className="flex items-center justify-between mb-2">
                  <div className="flex gap-2">
                    <button onClick={handleSelectAll} className="text-xs text-blue-600 hover:underline">
                      {lt('Select all')}{' '}{sortedFilteredValues.length}
                    </button>
                    <span className="text-xs text-muted-foreground">·</span>
                    <button onClick={handleClearAll} className="text-xs text-blue-600 hover:underline">
                      {lt('Clear')}
                    </button>
                  </div>
                </div>
                <div className="relative mb-3">
                  <Search className="absolute left-2 top-1/2 transform -translate-y-1/2 h-3 w-3 text-muted-foreground" />
                  <Input
                    placeholder={lt('Search values...')}
                    value={filterSearchTerm}
                    onChange={(event) => setFilterSearchTerm(event.target.value)}
                    className="pl-7 h-8 text-sm"
                  />
                </div>
                <div
                  ref={setFacetScrollElement}
                  className="overflow-auto border rounded p-2"
                  style={{ maxHeight: filterSize?.listHeight ?? DEFAULT_LIST_HEIGHT }}
                >
                  {optionsLoading ? (
                    <div className="text-xs text-muted-foreground py-6 text-center">{lt('Loading options...')}</div>
                  ) : sortedFilteredValues.length === 0 ? (
                    <div className="text-xs text-muted-foreground py-2 text-center">{lt('No values found')}</div>
                  ) : (
                    <div
                      className="relative w-full"
                      style={{ height: `${facetVirtualizer.getTotalSize()}px` }}
                    >
                      {facetVirtualizer.getVirtualItems().map((virtualItem) => {
                        const value = sortedFilteredValues[virtualItem.index];
                        const valueLabel = getFacetLabel(value, renderValue);
                        const valueKey = value === BLANK_FACET_TOKEN ? '__blank__' : String(value);
                        return (
                          <div
                            key={`${columnKey}-${valueKey}`}
                            className="absolute left-0 right-0 flex items-center gap-2 py-1 overflow-hidden"
                            style={{
                              height: `${virtualItem.size}px`,
                              transform: `translateY(${virtualItem.start}px)`,
                            }}
                          >
                            <Checkbox
                              id={`${columnKey}-${valueKey}`}
                              className="shrink-0"
                              checked={tempSelected.has(value)}
                              {...shiftSelect(value, () => sortedFilteredValues, tempSelected.has(value), applyToSet(setTempSelected))}
                              onCheckedChange={() => handleToggle(value)}
                            />
                            <label
                              htmlFor={`${columnKey}-${valueKey}`}
                              className="text-sm flex-1 min-w-0 cursor-pointer truncate whitespace-nowrap"
                              title={valueLabel}
                            >
                              {valueLabel}
                            </label>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            )}

            {/* ── NUMERIC CONDITION TAB ──────────────────────────────── */}
            {tab === 'condition' && inferredMode === 'numeric' && (
              <div className="space-y-3">
                <div className="font-medium text-sm">{lt('Number filter')}</div>
                <select
                  className="w-full border rounded px-2 py-1.5 text-sm bg-white"
                  value={numOp}
                  onChange={(e) => setNumOp(e.target.value as NumericOperator)}
                >
                  {NUMERIC_OPERATORS.map((op) => (
                    <option key={op.value} value={op.value}>{ltx(op.label)}</option>
                  ))}
                </select>
                {numNeedsValue && (
                  <Input
                    type="number"
                    placeholder={lt('Value')}
                    value={numVal}
                    onChange={(e) => setNumVal(e.target.value)}
                    className="h-8 text-sm"
                  />
                )}
                {numOp === 'between' && (
                  <Input
                    type="number"
                    placeholder={lt('End value')}
                    value={numVal2}
                    onChange={(e) => setNumVal2(e.target.value)}
                    className="h-8 text-sm"
                  />
                )}
              </div>
            )}

            {/* ── TEXT CONDITION TAB ─────────────────────────────────── */}
            {tab === 'condition' && inferredMode === 'text' && (
              <div className="space-y-3">
                <div className="font-medium text-sm">{lt('Text filter')}</div>
                <select
                  className="w-full border rounded px-2 py-1.5 text-sm bg-white"
                  value={textOp}
                  onChange={(e) => setTextOp(e.target.value as TextOperator)}
                >
                  {TEXT_OPERATORS.map((op) => (
                    <option key={op.value} value={op.value}>{ltx(op.label)}</option>
                  ))}
                </select>
                {textNeedsValue && (
                  <Input
                    placeholder={lt('Text...')}
                    value={textVal}
                    onChange={(e) => setTextVal(e.target.value)}
                    className="h-8 text-sm"
                  />
                )}
              </div>
            )}

            {/* ── DATE CONDITION TAB ─────────────────────────────────── */}
            {tab === 'condition' && inferredMode === 'date' && (
              <div className="space-y-3">
                <div className="font-medium text-sm">{lt('Date filter')}</div>
                <select
                  className="w-full border rounded px-2 py-1.5 text-sm bg-white"
                  value={dateOp}
                  onChange={(e) => setDateOp(e.target.value as DateOperator)}
                >
                  {DATE_OPERATORS.map((op) => (
                    <option key={op.value} value={op.value}>{ltx(op.label)}</option>
                  ))}
                </select>
                {dateNeedsValue && (
                  <Input
                    type="date"
                    value={dateVal}
                    onChange={(e) => setDateVal(e.target.value)}
                    className="h-8 text-sm"
                  />
                )}
                {dateOp === 'between' && (
                  <Input
                    type="date"
                    value={dateVal2}
                    onChange={(e) => setDateVal2(e.target.value)}
                    className="h-8 text-sm"
                  />
                )}
              </div>
            )}
          </div>

          {/* ── Footer ──────────────────────────────────────────────── */}
          <div className="flex justify-between pt-2 border-t">
            <Button variant="ghost" size="sm" onClick={handleClear} className="text-red-600 hover:text-red-700">
              {lt('Reset')}
            </Button>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={handleCancel}>
                {lt('Cancel')}
              </Button>
              <Button size="sm" onClick={handleApply} className="bg-green-600 hover:bg-green-700">
                OK
              </Button>
            </div>
          </div>
        </div>
        <div
          role="separator"
          aria-label={lt('Resize the filter window')}
          title={lt('Drag to resize · double-click to reset')}
          onPointerDown={startResize}
          onDoubleClick={resetSize}
          className="absolute bottom-0.5 right-0.5 h-4 w-4 cursor-se-resize touch-none text-muted-foreground/60 hover:text-muted-foreground"
        >
          <svg viewBox="0 0 16 16" className="h-4 w-4" aria-hidden="true">
            <path d="M14 6 6 14M14 10l-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" fill="none" />
          </svg>
        </div>
      </PopoverContent>
    </Popover>
  );
}
