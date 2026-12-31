'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { applyToSet, useShiftSelect } from '@/lib/use-shift-select';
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
  Download,
  Link
} from 'lucide-react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Badge } from './ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from './ui/dialog';
import { Label } from './ui/label';
import { Switch } from './ui/switch';
import { Checkbox } from './ui/checkbox';
import { JobAttachments } from './job-attachments';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import { Combobox } from '@/components/ui/combobox';
import { MultiCombobox } from '@/components/ui/multi-combobox';
import { exportRowsToXlsx } from '@/lib/export-xlsx';
import { RequiredInsiderBadge } from './shared/required-insider-badge';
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
import type { BrandType } from '@/types/brand';
import { ColumnName, T, lt, plS } from '@/lib/i18n/client';

// Brand type alias for brand selection dropdown
export type Brand = BrandType;

export type Job = {
  id: number;
  jobUuid: string;
  jobName: string;
  factoryNo: string | null;
  floors: number | null;
  weight: number | null;
  isFf: boolean;
  sellingPrice: number | null;
  serviceState: string;
  brandUuid: string | null;
  brandName: string;
  jobIndex: string;
  projectUuid: string;
  projectIndex: string;
  projectName: string;
  bindingCount: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  insiderName?: string | null;
  certificateDate?: string | null;
  liftCertDate?: string | null;
  liftCertDocNo?: string | null;
  _rowKey: string;
};

type ColumnKey = keyof Job;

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
  { key: 'jobUuid', label: 'Job UUID', width: 200, visible: true, sortable: true, filterable: true, responsive: 'xl' },
  { key: 'brandUuid', label: 'Brand UUID', width: 200, visible: false, sortable: true, filterable: true, responsive: 'xl' },
  { key: 'jobIndex', label: 'Job Index', width: 400, visible: true, sortable: true, filterable: true },
  { key: 'projectIndex', label: 'Project', width: 300, visible: true, sortable: true, filterable: true },
  { key: 'jobName', label: 'Job Name', width: 200, visible: true, sortable: true, filterable: true },
  { key: 'factoryNo', label: 'Factory No', width: 160, visible: true, sortable: true, filterable: true },
  { key: 'insiderName', label: 'Insider', width: 180, visible: true, sortable: false, filterable: false },
  { key: 'brandName', label: 'Brand', width: 150, visible: true, sortable: true, filterable: true },
  { key: 'floors', label: 'Floors', width: 100, visible: true, sortable: true, filterable: true },
  { key: 'weight', label: 'Weight (kg)', width: 120, visible: true, sortable: true, filterable: true },
  { key: 'sellingPrice', label: 'Selling Price', width: 140, visible: true, sortable: true, filterable: true, format: 'number' },
  { key: 'serviceState', label: 'Service State', width: 140, visible: true, sortable: true, filterable: true },
  { key: 'isFf', label: 'FF', width: 80, visible: true, sortable: true, filterable: true },
  { key: 'isActive', label: 'Status', width: 100, visible: true, sortable: true, filterable: true },
  { key: 'createdAt', label: 'Created', width: 140, visible: false, sortable: true, filterable: true, format: 'date' },
  { key: 'updatedAt', label: 'Updated', width: 140, visible: false, sortable: true, filterable: true, format: 'date' },
];

export function JobsTable() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [projects, setProjects] = useState<Array<{ projectUuid: string; projectIndex: string; projectName: string }>>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [loading, setLoading] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [editingJob, setEditingJob] = useState<Job | null>(null);
  const [selectedJobUuids, setSelectedJobUuids] = useState<Set<string>>(new Set());
  const [isBulkBindOpen, setIsBulkBindOpen] = useState(false);
  const [bulkProjectUuids, setBulkProjectUuids] = useState<string[]>([]);
  const [isBulkBinding, setIsBulkBinding] = useState(false);
  const [isBulkServiceStateOpen, setIsBulkServiceStateOpen] = useState(false);
  const [bulkServiceState, setBulkServiceState] = useState<string>('Active');
  const [isBulkServiceStateUpdating, setIsBulkServiceStateUpdating] = useState(false);
  const [columns, setColumns] = useState<ColumnConfig[]>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('jobs-table-columns');
      const version = localStorage.getItem('jobs-table-columns-version');
      const currentVersion = '7'; // Increment this when changing default column visibility
      
      if (saved && version === currentVersion) {
        try {
          return JSON.parse(saved);
        } catch (e) {
          return defaultColumns;
        }
      } else {
        // Reset to defaults if version changed
        localStorage.setItem('jobs-table-columns-version', currentVersion);
        localStorage.setItem('jobs-table-columns', JSON.stringify(defaultColumns));
        return defaultColumns;
      }
    }
    return defaultColumns;
  });

  const {
    filters, searchTerm, sortColumn, sortDirection, currentPage, pageSize,
    sortedData: sortedJobs, paginatedData: paginatedJobs, totalPages,
    getColumnValues, setSearchTerm, handleSort, setSortColumn, setSortDirection,
    setCurrentPage, setPageSize, handleFilterChange, clearFilters, activeFilterCount,
  } = useTableFilters<Job, ColumnKey>({
    data: jobs,
    columns,
    defaultSortColumn: 'id',
    defaultSortDirection: 'asc',
    filtersStorageKey: 'jobs-table:column-filters',
  });
  
  // Resize and drag state
  const [isResizing, setIsResizing] = useState<{ column: ColumnKey; startX: number; startWidth: number } | null>(null);
  const [draggedColumn, setDraggedColumn] = useState<ColumnKey | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<ColumnKey | null>(null);

  const [formData, setFormData] = useState({
    projectUuid: '',
    projectUuids: [] as string[],
    jobName: '',
    factoryNo: '',
    floors: '' as string | number,
    weight: '' as string | number,
    sellingPrice: '' as string | number,
    serviceState: 'Active',
    isFf: false,
    brandUuid: '',
    insiderUuid: '',
  });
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

  // Save columns to localStorage
  useEffect(() => {
    localStorage.setItem('jobs-table-columns', JSON.stringify(columns));
  }, [columns]);

  // Apply URL query param filters on mount (e.g. ?jobUuid=UUID from payments report)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const jobUuid = params.get('jobUuid');
    if (jobUuid) {
      handleFilterChange('jobUuid', { mode: 'facet', values: new Set([jobUuid]) });
      setColumns((prev) =>
        prev.map((col) =>
          col.key === 'jobUuid' && !col.visible ? { ...col, visible: true } : col
        )
      );
    }
  }, []);
  
  // Handle column resizing
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizing) return;
      const diff = e.clientX - isResizing.startX;
      const newWidth = Math.max(60, isResizing.startWidth + diff);
      setColumns(cols => cols.map(col => 
        col.key === isResizing.column ? { ...col, width: newWidth } : col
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

  // Fetch data
  useEffect(() => {
    fetchJobs();
    fetchProjects();
    fetchBrands();
    fetchInsiderSelection();
  }, []);

  useEffect(() => {
    if (!isInsiderFixed || !fixedInsider?.insiderUuid) return;
    setFormData((prev) =>
      prev.insiderUuid === fixedInsider.insiderUuid
        ? prev
        : { ...prev, insiderUuid: fixedInsider.insiderUuid }
    );
  }, [isInsiderFixed, fixedInsider?.insiderUuid]);

  const fetchJobs = async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/jobs');
      if (res.ok) {
        const data = await res.json();
        const normalized = Array.isArray(data)
          ? data.map((job: any) => ({
              id: Number(job.id),
              jobUuid: job.jobUuid || job.job_uuid,
              jobName: job.jobName || job.job_name,
              factoryNo: job.factoryNo || job.factory_no || null,
              floors: job.floors ?? null,
              weight: job.weight ?? null,
              sellingPrice: job.sellingPrice !== undefined && job.sellingPrice !== null ? Number(job.sellingPrice) : null,
              serviceState: job.serviceState || 'Active',
              isFf: job.isFf ?? job.is_ff ?? false,
              brandUuid: job.brandUuid || job.brand_uuid || null,
              brandName: job.brandName || job.brand_name,
              jobIndex: job.jobIndex || job.job_index,
              projectUuid: job.projectUuid || '',
              projectIndex: job.projectIndex || '-',
              projectName: job.projectName || '-',
              bindingCount: job.bindingCount ?? 1,
              isActive: job.isActive ?? job.is_active ?? true,
              createdAt: job.createdAt || job.created_at,
              updatedAt: job.updatedAt || job.updated_at,
              insiderUuid: job.insiderUuid || job.insider_uuid || null,
              insiderName: job.insiderName || job.insider_name || null,
              _rowKey: job._rowKey || `${job.jobUuid || job.job_uuid}_${job.projectUuid || ''}`,
            }))
          : [];
        setJobs(normalized);
      }
    } catch (error) {
      console.error('Failed to fetch jobs:', error);
    } finally {
      setLoading(false);
    }
  };

  const fetchProjects = async () => {
    try {
      const res = await fetch('/api/projects-v2');
      if (res.ok) {
        const data = await res.json();
        setProjects(data.map((p: any) => ({
          projectUuid: p.project_uuid,
          projectIndex: p.project_index,
          projectName: p.project_name
        })));
      }
    } catch (error) {
      console.error('Failed to fetch projects:', error);
    }
  };

  const fetchBrands = async () => {
    try {
      const res = await fetch('/api/brands');
      if (res.ok) {
        const data: Brand[] = await res.json();
        setBrands(data);
      }
    } catch (error) {
      console.error('Failed to fetch brands:', error);
    }
  };

  const fetchInsiderSelection = async () => {
    try {
      const res = await fetch('/api/insider-selection', { cache: 'no-store' });
      if (!res.ok) return;

      const data = await res.json();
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
        setFormData((prev) => ({ ...prev, insiderUuid: selectedUuids[0] }));
      } else if (selectedUuids.length > 1) {
        setFormData((prev) => ({ ...prev, insiderUuid: prev.insiderUuid || selectedUuids[0] }));
      } else if (availableInsiders.length > 0) {
        setFormData((prev) => ({ ...prev, insiderUuid: prev.insiderUuid || availableInsiders[0].insiderUuid }));
      }
    } catch (error) {
      console.error('Failed to fetch insider selection for jobs:', error);
    }
  };

  const handleAdd = async () => {
    try {
      const payload = {
        ...formData,
        projectUuids: formData.projectUuids.length > 0 ? formData.projectUuids : (formData.projectUuid ? [formData.projectUuid] : []),
        factoryNo: formData.factoryNo.trim() || null,
        floors: formData.floors === '' ? null : Number(formData.floors),
        weight: formData.weight === '' ? null : Number(formData.weight),
        sellingPrice: formData.sellingPrice === '' ? null : Number(formData.sellingPrice),
      };
      const res = await fetch('/api/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (res.ok) {
        await fetchJobs();
        setIsAddDialogOpen(false);
        resetForm();
      }
    } catch (error) {
      console.error('Failed to create job:', error);
    }
  };

  const handleEdit = async () => {
    if (!editingJob) return;

    try {
      const payload = {
        id: editingJob.id,
        ...formData,
        projectUuids: formData.projectUuids && formData.projectUuids.length > 0 ? formData.projectUuids : (formData.projectUuid ? [formData.projectUuid] : []),
        factoryNo: formData.factoryNo.trim() || null,
        floors: formData.floors === '' ? null : Number(formData.floors),
        weight: formData.weight === '' ? null : Number(formData.weight),
        sellingPrice: formData.sellingPrice === '' ? null : Number(formData.sellingPrice),
      };
      const res = await fetch('/api/jobs', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (res.ok) {
        await fetchJobs();
        setIsEditDialogOpen(false);
        setEditingJob(null);
        resetForm();
      }
    } catch (error) {
      console.error('Failed to update job:', error);
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm(lt('Are you sure you want to delete this job?'))) return;

    try {
      const res = await fetch(`/api/jobs?id=${id}`, {
        method: 'DELETE'
      });

      if (res.ok) {
        await fetchJobs();
      }
    } catch (error) {
      console.error('Failed to delete job:', error);
    }
  };

  const openEditDialog = (job: Job) => {
    setEditingJob(job);
    // Gather all project bindings for this job from the full list
    const allBindings = jobs.filter(j => j.jobUuid === job.jobUuid);
    const allProjectUuids = [...new Set(allBindings.map(b => b.projectUuid).filter(Boolean))];
    setFormData({
      projectUuid: allProjectUuids[0] || '',
      projectUuids: allProjectUuids,
      jobName: job.jobName,
      factoryNo: job.factoryNo || '',
      floors: job.floors ?? '',
      weight: job.weight ?? '',
      sellingPrice: job.sellingPrice ?? '',
      serviceState: job.serviceState || 'Active',
      isFf: job.isFf,
      brandUuid: job.brandUuid || '',
      insiderUuid: isInsiderFixed ? (fixedInsider?.insiderUuid || '') : '',
    });
    setIsEditDialogOpen(true);
  };

  // Selection helpers
  const shiftSelect = useShiftSelect<string>();
  const toggleSelectJob = (jobUuid: string) => {
    setSelectedJobUuids(prev => {
      const next = new Set(prev);
      if (next.has(jobUuid)) next.delete(jobUuid);
      else next.add(jobUuid);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedJobUuids.size === paginatedJobs.length) {
      setSelectedJobUuids(new Set());
    } else {
      setSelectedJobUuids(new Set(paginatedJobs.map(j => j.jobUuid)));
    }
  };

  const handleBulkBind = async () => {
    if (selectedJobUuids.size === 0 || bulkProjectUuids.length === 0) return;
    setIsBulkBinding(true);
    try {
      const res = await fetch('/api/jobs', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jobUuids: Array.from(selectedJobUuids),
          projectUuids: bulkProjectUuids,
        }),
      });
      if (res.ok) {
        setSelectedJobUuids(new Set());
        setBulkProjectUuids([]);
        setIsBulkBindOpen(false);
        await fetchJobs();
      }
    } catch (error) {
      console.error('Failed to bulk bind:', error);
    } finally {
      setIsBulkBinding(false);
    }
  };

  const handleBulkServiceStateUpdate = async () => {
    if (selectedJobUuids.size === 0 || !bulkServiceState) return;
    setIsBulkServiceStateUpdating(true);
    try {
      const res = await fetch('/api/jobs', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jobUuids: Array.from(selectedJobUuids),
          serviceState: bulkServiceState,
          bulkUpdate: true,
        }),
      });
      if (res.ok) {
        setSelectedJobUuids(new Set());
        setBulkServiceState('Active');
        setIsBulkServiceStateOpen(false);
        await fetchJobs();
      }
    } catch (error) {
      console.error('Failed to bulk update service state:', error);
    } finally {
      setIsBulkServiceStateUpdating(false);
    }
  };

  const resetForm = () => {
    setFormData({
      projectUuid: '',
      projectUuids: [],
      jobName: '',
      factoryNo: '',
      floors: '',
      weight: '',
      sellingPrice: '',
      serviceState: 'Active',
      isFf: false,
      brandUuid: '',
      insiderUuid: fixedInsider?.insiderUuid || insidersList[0]?.insiderUuid || '',
    });
  };

  const handleExportXlsx = () => {
    if (sortedJobs.length === 0) return;
    setIsExporting(true);
    try {
      const fileName = `jobs_${new Date().toISOString().slice(0, 10)}.xlsx`;
      exportRowsToXlsx({
        rows: sortedJobs,
        columns,
        fileName,
        sheetName: 'Jobs',
      });
    } finally {
      setIsExporting(false);
    }
  };

  const visibleColumns = columns.filter(col => col.visible);

  const toggleColumnVisibility = (key: ColumnKey) => {
    setColumns(columns.map(col => 
      col.key === key ? { ...col, visible: !col.visible } : col
    ));
  };
  
  // Column drag handlers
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

  if (loading) {
    return <div className="p-8 text-center">{lt('Loading jobs...')}</div>;
  }

  return (
    <div className="w-full p-6 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">{lt('Jobs')}</h1>
          <RequiredInsiderBadge className="mt-2" />
          <p className="text-sm text-muted-foreground">
            {sortedJobs.length}{' '}{lt('bindings (')}{new Set(sortedJobs.map(j => j.jobUuid)).size}{' '}{lt('jobs)')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {selectedJobUuids.size > 0 && (
            <>
              <Button
                variant="default"
                size="sm"
                onClick={() => { setBulkProjectUuids([]); setIsBulkBindOpen(true); }}
              >
                <Link className="h-4 w-4 mr-2" />
                {lt('Bind')}{' '}{selectedJobUuids.size}{' '}{lt('to Projects')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => { setBulkServiceState('Active'); setIsBulkServiceStateOpen(true); }}
              >
                {lt('Edit Service State (')}{selectedJobUuids.size})
              </Button>
            </>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={handleExportXlsx}
            disabled={isExporting || sortedJobs.length === 0}
          >
            <Download className="h-4 w-4 mr-2" />
            {isExporting ? lt('Exporting...') : lt('Export XLSX')}
          </Button>
          <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
            <DialogTrigger asChild>
              <Button onClick={() => { resetForm(); setIsAddDialogOpen(true); }}>
                <Plus className="h-4 w-4 mr-2" />
                {lt('Add Job')}
              </Button>
            </DialogTrigger>
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{lt('Add New Job')}</DialogTitle>
              <DialogDescription>{lt('Create a new job entry')}</DialogDescription>
            </DialogHeader>
            <JobForm
              formData={formData}
              setFormData={setFormData}
              projects={projects}
              brands={brands}
              insiderOptions={insiderOptions}
              isInsiderFixed={isInsiderFixed}
              fixedInsiderName={fixedInsider?.insiderName || null}
              onSubmit={handleAdd}
              onCancel={() => setIsAddDialogOpen(false)}
            />
          </DialogContent>
        </Dialog>
      </div>
      </div>

      {/* Toolbar */}
      <div className="flex items-center gap-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder={lt('Search jobs...')}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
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

        {/* Column Visibility */}
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm">
              <Settings className="h-4 w-4 mr-2" />
              <T k="toolbar.columns" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-64">
            <div className="space-y-2">
              <div className="font-medium text-sm mb-2">{lt('Toggle columns')}</div>
              {columns.map(col => (
                <div key={col.key} className="flex items-center space-x-2">
                  <Checkbox
                    id={`col-${col.key}`}
                    checked={col.visible}
                    onCheckedChange={() => toggleColumnVisibility(col.key)}
                  />
                  <Label htmlFor={`col-${col.key}`} className="text-sm cursor-pointer">
                    <ColumnName label={col.label} />
                  </Label>
                </div>
              ))}
            </div>
          </PopoverContent>
        </Popover>

        {/* Page Size */}
        <Select value={String(pageSize)} onValueChange={(v) => setPageSize(Number(v))}>
          <SelectTrigger className="w-32">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="25">{lt('25 rows')}</SelectItem>
            <SelectItem value="50">{lt('50 rows')}</SelectItem>
            <SelectItem value="100">{lt('100 rows')}</SelectItem>
            <SelectItem value="200">{lt('200 rows')}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Table */}
      <div className="border rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10 bg-muted/50">
                  <Checkbox
                    checked={paginatedJobs.length > 0 && selectedJobUuids.size === paginatedJobs.length}
                    onCheckedChange={toggleSelectAll}
                  />
                </TableHead>
                {visibleColumns.map(column => (
                  <TableHead 
                    key={column.key}
                    draggable={!isResizing}
                    onDragStart={(e) => handleDragStart(e, column.key)}
                    onDragOver={(e) => handleDragOver(e, column.key)}
                    onDragLeave={handleDragLeave}
                    onDrop={(e) => handleDrop(e, column.key)}
                    onDragEnd={handleDragEnd}
                    className={`bg-muted/50 relative group ${
                      draggedColumn === column.key ? 'opacity-50' : ''
                    } ${
                      dragOverColumn === column.key ? 'border-l-4 border-l-blue-500' : ''
                    }`}
                    style={{ 
                      width: column.width,
                      cursor: isResizing ? 'col-resize' : 'grab'
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span><ColumnName label={column.label} /></span>
                        {column.sortable && (
                          <button
                            onClick={() => handleSort(column.key)}
                            className="hover:bg-accent rounded p-1"
                          >
                            {sortColumn === column.key ? (
                              sortDirection === 'asc' ? <ArrowUp className="h-4 w-4" /> : <ArrowDown className="h-4 w-4" />
                            ) : (
                              <ArrowUpDown className="h-4 w-4 text-muted-foreground" />
                            )}
                          </button>
                        )}
                      </div>
                      
                      {/* Column Filter */}
                      {column.filterable && (
                        <ColumnFilterPopover
                          columnKey={column.key}
                          columnLabel={column.label}
                          values={getColumnValues(column.key)}
                          activeFilters={filters.get(column.key)?.mode === 'facet' ? (filters.get(column.key) as any).values : new Set()}
                          activeFilter={filters.get(column.key)}
                          columnFormat={column.format as ColumnFormat | undefined}
                          onAdvancedFilterChange={(filter) => handleFilterChange(column.key, filter)}
                          onFilterChange={(values) => {
                            handleFilterChange(column.key, values.size > 0 ? { mode: 'facet', values } : null);
                          }}
                          onSort={(direction) => {
                            setSortColumn(column.key);
                            setSortDirection(direction);
                          }}
                        />
                      )}
                    </div>
                    
                    {/* Resize handle */}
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
                      onClick={(e) => e.stopPropagation()}
                      title={lt('Drag to resize column')}
                    >
                      <div className="absolute left-1/2 -translate-x-1/2 top-0 bottom-0 w-[2px] bg-gray-300 hover:bg-blue-500 transition-colors" />
                    </div>
                  </TableHead>
                ))}
                <TableHead className="w-32 bg-muted/50"><ColumnName label="Actions" /></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginatedJobs.map(job => (
                <TableRow key={job._rowKey} className={selectedJobUuids.has(job.jobUuid) ? 'bg-muted/30' : ''}>
                  <TableCell className="w-10">
                    <Checkbox
                      checked={selectedJobUuids.has(job.jobUuid)}
                      {...shiftSelect(job.jobUuid, () => paginatedJobs.map((j) => j.jobUuid), selectedJobUuids.has(job.jobUuid), applyToSet(setSelectedJobUuids))}
                      onCheckedChange={() => toggleSelectJob(job.jobUuid)}
                    />
                  </TableCell>
                  {visibleColumns.map(column => (
                    <TableCell key={column.key} style={{ width: column.width }}>
                      {column.key === 'isFf' ? (
                        <Badge variant={job.isFf ? 'default' : 'secondary'}>
                          {job.isFf ? 'FF' : 'NOT FF'}
                        </Badge>
                      ) : column.key === 'isActive' ? (
                        <Badge variant={job.isActive ? 'default' : 'secondary'}>
                          {job.isActive ? lt('Active') : lt('Inactive')}
                        </Badge>
                      ) : column.key === 'floors' ? (
                        <span>{job.floors == null ? '-' : lt('{v0} Floors', { v0: job.floors })}</span>
                      ) : column.key === 'weight' ? (
                        <span>{job.weight == null ? '-' : `${job.weight} kg`}</span>
                      ) : column.key === 'insiderName' ? (
                        <span className="text-sm">{job.insiderName || '-'}</span>
                      ) : column.key === 'projectIndex' ? (
                        <span className="text-sm" title={job.projectIndex}>
                          {job.projectIndex || '-'}
                          {job.bindingCount > 1 && (
                            <Badge variant="secondary" className="ml-1 text-[10px] px-1 py-0">{job.bindingCount}</Badge>
                          )}
                        </span>
                      ) : (
                        <span className="text-sm">{String(job[column.key] ?? '-')}</span>
                      )}
                    </TableCell>
                  ))}
                  <TableCell>
                    <div className="flex gap-2 items-center">
                      <JobAttachments
                        jobUuid={job.jobUuid}
                        jobName={job.jobName}
                        triggerTitle="Job attachments"
                      />
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => openEditDialog(job)}
                      >
                        <Edit2 className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDelete(job.id)}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>

      {/* Pagination */}
      <div className="flex items-center justify-between">
        <div className="text-sm text-muted-foreground">
          {lt('Showing')}{' '}{((currentPage - 1) * pageSize) + 1}{' '}{lt('to')}{' '}{Math.min(currentPage * pageSize, sortedJobs.length)}{' '}{lt('of')}{' '}{sortedJobs.length}
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
            disabled={currentPage === 1}
          >
            {lt('Previous')}
          </Button>
          <div className="flex items-center gap-2">
            <span className="text-sm">
              {lt('Page')}{' '}{currentPage}{' '}{lt('of')}{' '}{totalPages}
            </span>
          </div>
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

      {/* Edit Dialog */}
      <Dialog open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{lt('Edit Job')}</DialogTitle>
            <DialogDescription>{lt('Update job information')}</DialogDescription>
          </DialogHeader>
          <JobForm
            formData={formData}
            setFormData={setFormData}
            projects={projects}
            brands={brands}
            insiderOptions={insiderOptions}
            isInsiderFixed={isInsiderFixed}
            fixedInsiderName={fixedInsider?.insiderName || null}
            onSubmit={handleEdit}
            onCancel={() => { setIsEditDialogOpen(false); setEditingJob(null); }}
          />
        </DialogContent>
      </Dialog>

      {/* Bulk Bind Dialog */}
      <Dialog open={isBulkBindOpen} onOpenChange={setIsBulkBindOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{lt('Bulk Bind to Projects')}</DialogTitle>
            <DialogDescription>
              {lt('Add')}{' '}{selectedJobUuids.size}{' '}{lt('selected job')}{selectedJobUuids.size !== 1 ? plS() : ''}{' '}{lt('to projects')}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>{lt('Select Projects to Add')}</Label>
              <MultiCombobox
                options={projects.map(p => ({
                  value: p.projectUuid,
                  label: `${p.projectIndex} - ${p.projectName}`,
                  keywords: `${p.projectIndex} ${p.projectName}`
                }))}
                value={bulkProjectUuids}
                onValueChange={setBulkProjectUuids}
                placeholder={lt('Select one or more projects...')}
                searchPlaceholder={lt('Search projects...')}
                emptyText={lt('No project found.')}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setIsBulkBindOpen(false)}>{lt('Cancel')}</Button>
              <Button
                onClick={handleBulkBind}
                disabled={isBulkBinding || bulkProjectUuids.length === 0}
              >
                {isBulkBinding ? lt('Binding...') : lt('Bind to {v0} Project{v1}', { v0: bulkProjectUuids.length, v1: bulkProjectUuids.length !== 1 ? plS() : '' })}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Bulk Service State Dialog */}
      <Dialog open={isBulkServiceStateOpen} onOpenChange={setIsBulkServiceStateOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{lt('Change Service State')}</DialogTitle>
            <DialogDescription>
              {lt('Update service state for')}{' '}{selectedJobUuids.size}{' '}{lt('selected job')}{selectedJobUuids.size !== 1 ? plS() : ''}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label htmlFor="service-state-select">{lt('New Service State')}</Label>
              <Select value={bulkServiceState} onValueChange={setBulkServiceState}>
                <SelectTrigger id="service-state-select">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Active">{lt('Active')}</SelectItem>
                  <SelectItem value="Conversion">{lt('Conversion')}</SelectItem>
                  <SelectItem value="Free">{lt('Free')}</SelectItem>
                  <SelectItem value="Others">{lt('Others')}</SelectItem>
                  <SelectItem value="Recovery">{lt('Recovery')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setIsBulkServiceStateOpen(false)}>
                {lt('Cancel')}
              </Button>
              <Button
                onClick={handleBulkServiceStateUpdate}
                disabled={isBulkServiceStateUpdating || !bulkServiceState}
              >
                {isBulkServiceStateUpdating ? lt('Updating...') : lt('Update Service State')}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// Job Form Component
export function JobForm({
  formData,
  setFormData,
  projects,
  brands,
  insiderOptions,
  isInsiderFixed,
  fixedInsiderName,
  onSubmit,
  onCancel
}: {
  formData: any;
  setFormData: (data: any) => void;
  projects: Array<{ projectUuid: string; projectIndex: string; projectName: string }>;
  brands: Array<{ id: number; name: string }>;
  insiderOptions: Array<{ value: string; label: string; keywords?: string }>;
  isInsiderFixed: boolean;
  fixedInsiderName: string | null;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      {/* Insider Selection */}
      <div>
        <Label htmlFor="insider">{lt('Insider *')}</Label>
        <Combobox
          options={insiderOptions}
          value={formData.insiderUuid}
          onValueChange={(value: string) => setFormData({ ...formData, insiderUuid: value })}
          disabled={isInsiderFixed}
          placeholder={lt('Select insider')}
          searchPlaceholder={lt('Search insiders...')}
          emptyText={lt('No insider found.')}
          triggerClassName={isInsiderFixed ? 'bg-muted text-muted-foreground cursor-not-allowed' : ''}
        />
        {isInsiderFixed && fixedInsiderName && (
          <p className="text-xs text-muted-foreground mt-1">{lt('Fixed by homepage selection:')}{' '}{fixedInsiderName}</p>
        )}
      </div>

      {/* Project Selection */}
      <div>
        <Label htmlFor="project">{lt('Project *')}</Label>
        <MultiCombobox
          options={projects.map(p => ({
            value: p.projectUuid,
            label: `${p.projectIndex} - ${p.projectName}`,
            keywords: `${p.projectIndex} ${p.projectName}`
          }))}
          value={formData.projectUuids || []}
          onValueChange={(values: string[]) => setFormData({ ...formData, projectUuids: values, projectUuid: values[0] || '' })}
          placeholder={lt('Select one or more projects...')}
          searchPlaceholder={lt('Search projects...')}
          emptyText={lt('No project found.')}
        />
      </div>

      {/* Job Name */}
      <div>
        <Label htmlFor="jobName">{lt('Job Name *')}</Label>
        <Input
          id="jobName"
          value={formData.jobName}
          onChange={(e) => setFormData({ ...formData, jobName: e.target.value })}
          placeholder={lt('Enter job name')}
        />
      </div>

      <div>
        <Label htmlFor="factoryNo">{lt('Factory No')}</Label>
        <Input
          id="factoryNo"
          value={formData.factoryNo}
          onChange={(e) => setFormData({ ...formData, factoryNo: e.target.value })}
          placeholder={lt('Enter factory number')}
        />
      </div>

      {/* Brand Selection */}
      <div>
        <Label htmlFor="brand">{lt('Brand *')}</Label>
        <Select
          value={formData.brandUuid}
          onValueChange={(value) => setFormData({ ...formData, brandUuid: value })}
        >
          <SelectTrigger>
            <SelectValue placeholder={lt('Select brand...')} />
          </SelectTrigger>
          <SelectContent>
            {(brands as Brand[]).map((brand) => (
              <SelectItem key={brand.uuid} value={brand.uuid}>
                {brand.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Floors */}
      <div>
        <Label htmlFor="floors">{lt('Floors *')}</Label>
        <Input
          id="floors"
          type="number"
          value={formData.floors}
          onChange={(e) =>
            setFormData({
              ...formData,
              floors: e.target.value === '' ? '' : e.target.value,
            })
          }
          placeholder={lt('Enter number of floors')}
        />
      </div>

      {/* Weight */}
      <div>
        <Label htmlFor="weight">{lt('Weight (kg) *')}</Label>
        <Input
          id="weight"
          type="number"
          value={formData.weight}
          onChange={(e) =>
            setFormData({
              ...formData,
              weight: e.target.value === '' ? '' : e.target.value,
            })
          }
          placeholder={lt('Enter weight in kg')}
        />
      </div>

      {/* Selling Price */}
      <div>
        <Label htmlFor="sellingPrice">{lt('Selling Price')}</Label>
        <Input
          id="sellingPrice"
          type="number"
          min="0"
          step="0.01"
          value={formData.sellingPrice}
          onChange={(e) =>
            setFormData({
              ...formData,
              sellingPrice: e.target.value === '' ? '' : e.target.value,
            })
          }
          placeholder={lt('Enter selling price')}
        />
      </div>

      {/* Service State */}
      <div>
        <Label htmlFor="serviceState">{lt('Service State')}</Label>
        <Select
          value={formData.serviceState}
          onValueChange={(value) => setFormData({ ...formData, serviceState: value })}
        >
          <SelectTrigger>
            <SelectValue placeholder={lt('Select service state...')} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="Active">{lt('Active')}</SelectItem>
            <SelectItem value="Conversion">{lt('Conversion')}</SelectItem>
            <SelectItem value="Free">{lt('Free')}</SelectItem>
            <SelectItem value="Others">{lt('Others')}</SelectItem>
            <SelectItem value="Recovery">{lt('Recovery')}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Is FF Switch */}
      <div className="flex items-center space-x-2">
        <Switch
          id="isFf"
          checked={formData.isFf}
          onCheckedChange={(checked) => setFormData({ ...formData, isFf: checked })}
        />
        <Label htmlFor="isFf">{lt('FF (firefighter)')}</Label>
      </div>

      {/* Actions */}
      <div className="flex justify-end gap-2 pt-4">
        <Button variant="outline" onClick={onCancel}>
          {lt('Cancel')}
        </Button>
        <Button type="submit">
          <Check className="h-4 w-4 mr-2" />
          {lt('Save')}
        </Button>
      </div>
    </form>
  );
}
