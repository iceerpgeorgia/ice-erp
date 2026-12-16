"use client";

import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { Plus } from 'lucide-react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from './ui/dialog';
import { Label } from './ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import { Combobox } from '@/components/ui/combobox';
import { MultiCombobox } from '@/components/ui/multi-combobox';
import { lt } from '@/lib/i18n/client';
import type { ProjectDocumentSuggestion } from '@/lib/projects/document-suggest';
import {
  ProjectFromDocument,
  pendingProjectDocumentProblem,
  savePendingProjectDocument,
  type PendingProjectDocument,
} from '@/components/projects/project-from-document';

const SERVICE_STATE_OPTIONS = ['Active', 'Conversion', 'Others', 'Free', 'Recovery'];
const DEPARTMENT_OPTIONS = ['Batumi', 'Tbilisi'];

type AddProjectDialogProps = {
  /** Pre-fill and lock the counteragent field */
  fixedCounteragentUuid?: string;
  fixedCounteragentName?: string;
  /** Called after a project is successfully created */
  onSuccess?: () => void;
  /** Custom trigger button. If not provided, a default "Add Project" button is rendered. */
  trigger?: React.ReactNode;
  /** Controlled mode (e.g. opened from a menu): no trigger button is rendered. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

export function AddProjectDialog({
  fixedCounteragentUuid,
  fixedCounteragentName,
  onSuccess,
  trigger,
  open: controlledOpen,
  onOpenChange,
}: AddProjectDialogProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : uncontrolledOpen;
  const setOpen = (value: boolean) => {
    if (isControlled) onOpenChange?.(value);
    else setUncontrolledOpen(value);
  };
  const [isSaving, setIsSaving] = useState(false);

  // Reference data
  const [counteragentsList, setCounteragentsList] = useState<Array<{ id: number; name: string; counteragentUuid: string }>>([]);
  const [financialCodesList, setFinancialCodesList] = useState<Array<{ id: number; validation: string; uuid: string }>>([]);
  const [currenciesList, setCurrenciesList] = useState<Array<{ id: number; code: string; uuid: string }>>([]);
  const [statesList, setStatesList] = useState<Array<{ id: number; name: string; uuid: string }>>([]);
  const [employeesList, setEmployeesList] = useState<Array<{ id: number; name: string; counteragentUuid: string }>>([]);
  const [insidersList, setInsidersList] = useState<Array<{ insiderUuid: string; insiderName: string }>>([]);
  const [selectedInsiderUuids, setSelectedInsiderUuids] = useState<string[]>([]);

  const isInsiderFixed = selectedInsiderUuids.length === 1;
  const fixedInsider = useMemo(() => {
    if (!isInsiderFixed) return null;
    return insidersList.find((i) => i.insiderUuid === selectedInsiderUuids[0]) ?? null;
  }, [isInsiderFixed, insidersList, selectedInsiderUuids]);

  const insiderOptions = useMemo(
    () => insidersList.map((i) => ({ value: i.insiderUuid, label: i.insiderName, keywords: i.insiderName })),
    [insidersList]
  );

  const [formData, setFormData] = useState({
    projectName: '',
    date: '',
    value: '',
    oris1630: '',
    address: '',
    department: '',
    serviceState: '',
    insiderUuid: '',
    counteragentUuid: fixedCounteragentUuid || '',
    financialCodeUuid: '',
    currencyUuid: '',
    stateUuid: '',
    employees: [] as string[],
  });
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [pendingDoc, setPendingDoc] = useState<PendingProjectDocument | null>(null);
  const [docWarnings, setDocWarnings] = useState<string[]>([]);

  // Fill from document: every value the document gave replaces the field; what cannot be applied is listed.
  const applySuggestion = (s: ProjectDocumentSuggestion) => {
    const warnings: string[] = [];
    const f = s.fields;
    const next = { ...formData };
    if (f.projectName) next.projectName = f.projectName;
    if (f.date) { const [y, m, d] = f.date.split('-'); next.date = `${d}.${m}.${y}`; }
    if (f.value != null) next.value = String(f.value);
    if (f.currencyUuid) {
      if (currenciesList.some((c) => c.uuid === f.currencyUuid)) next.currencyUuid = f.currencyUuid;
      else warnings.push(lt('The currency {v0} cannot be chosen for a project.', { v0: s.document.currency || '' }));
    }
    if (f.financialCodeUuid) next.financialCodeUuid = f.financialCodeUuid;
    if (f.address) next.address = f.address;
    if (f.counteragentUuid) {
      if (fixedCounteragentUuid && fixedCounteragentUuid !== f.counteragentUuid) warnings.push(lt('The document is for another counteragent than the one fixed here.'));
      else if (!fixedCounteragentUuid) next.counteragentUuid = f.counteragentUuid;
    }
    if (f.insiderUuid && f.insiderUuid !== next.insiderUuid) {
      if (isInsiderFixed) warnings.push(lt('The document is from {v0}, but the insider is fixed by Insider View.', { v0: s.insider?.label || '' }));
      else if (insidersList.some((i) => i.insiderUuid === f.insiderUuid)) next.insiderUuid = f.insiderUuid;
      else warnings.push(lt('The document is from {v0}, which is not ticked in Insider View.', { v0: s.insider?.label || '' }));
    }
    setFormData(next);
    setFormErrors({});
    setDocWarnings(warnings);
  };

  const resetForm = useCallback(() => {
    setFormData({
      projectName: '',
      date: '',
      value: '',
      oris1630: '',
      address: '',
      department: '',
      serviceState: '',
      insiderUuid: fixedInsider?.insiderUuid || insidersList[0]?.insiderUuid || '',
      counteragentUuid: fixedCounteragentUuid || '',
      financialCodeUuid: '',
      currencyUuid: '',
      stateUuid: '',
      employees: [],
    });
    setFormErrors({});
    setPendingDoc(null);
    setDocWarnings([]);
  }, [fixedCounteragentUuid, fixedInsider, insidersList]);

  // Controlled mode is opened from outside, which bypasses the Dialog's own open handler.
  useEffect(() => {
    if (isControlled && controlledOpen) resetForm();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isControlled, controlledOpen]);

  // Load reference data each time dialog opens
  useEffect(() => {
    if (!open) return;
    const fetchData = async () => {
      try {
        const [caRes, fcRes, curRes, stRes, empRes, insRes] = await Promise.all([
          fetch('/api/counteragents'),
          fetch('/api/financial-codes'),
          fetch('/api/currencies'),
          fetch('/api/project-states'),
          fetch('/api/counteragents?is_emploee=true'),
          fetch('/api/insider-selection'),
        ]);

        if (caRes.ok) {
          const data = await caRes.json();
          setCounteragentsList(data.map((c: any) => ({
            id: c.id,
            name: c.counteragent || c.name,
            counteragentUuid: c.counteragent_uuid || c.counteragentUuid,
          })));
        }

        if (fcRes.ok) {
          const data = await fcRes.json();
          const filtered = data.filter((fc: any) => {
            const isIncome = fc.isIncome ?? fc.is_income;
            const appliesToPL = fc.appliesToPL ?? fc.applies_to_pl;
            return isIncome === true && appliesToPL === true;
          });
          setFinancialCodesList(filtered.map((fc: any) => ({
            id: fc.id,
            validation: fc.validation || fc.code || fc.name,
            uuid: fc.uuid || fc.financial_code_uuid,
          })));
        }

        if (curRes.ok) {
          const curResp = await curRes.json();
          const curData = Array.isArray(curResp) ? curResp : curResp.data;
          const allowed = ['USD', 'GEL', 'EUR'];
          const filtered = allowed.map((code) => curData.find((c: any) => c.code === code)).filter(Boolean);
          setCurrenciesList(filtered.map((c: any) => ({
            id: c.id,
            code: c.code,
            uuid: c.uuid || c.currency_uuid,
          })));
        }

        if (stRes.ok) {
          const data = await stRes.json();
          setStatesList(data.map((s: any) => ({
            id: s.id,
            name: s.name,
            uuid: s.uuid || s.state_uuid,
          })));
        }

        if (empRes.ok) {
          const data = await empRes.json();
          setEmployeesList(data.map((e: any) => ({
            id: e.id,
            name: e.counteragent || e.name,
            counteragentUuid: e.counteragent_uuid || e.counteragentUuid,
          })));
        }

        if (insRes.ok) {
          const data = await insRes.json();
          const options = Array.isArray(data?.options) ? data.options : [];
          const selectedInsiders = Array.isArray(data?.selectedInsiders) ? data.selectedInsiders : [];
          const selectedUuids = Array.isArray(data?.selectedUuids) ? data.selectedUuids : [];
          const availableRaw = selectedInsiders.length > 0 ? selectedInsiders : options;
          const available = availableRaw.map((o: any) => ({ insiderUuid: o.insiderUuid, insiderName: o.insiderName }));
          setInsidersList(available);
          setSelectedInsiderUuids(selectedUuids);

          const defaultInsider = selectedUuids.length > 0 ? selectedUuids[0] : available[0]?.insiderUuid || '';
          setFormData((prev) => ({ ...prev, insiderUuid: prev.insiderUuid || defaultInsider }));
        }

      } catch (error) {
        console.error('Failed to fetch project form data:', error);
      }
    };
    fetchData();
  }, [open]);

  const validateForm = () => {
    const errors: Record<string, string> = {};
    if (!formData.projectName.trim()) errors.projectName = 'Project name is required';
    else if (!/^[a-zA-Z0-9\s]+$/.test(formData.projectName)) errors.projectName = 'Only English letters and numbers';
    if (!formData.date) errors.date = 'Date is required';
    if (!formData.value) errors.value = 'Value is required';
    else if (parseFloat(formData.value) <= 0) errors.value = 'Must be > 0';
    if (!formData.counteragentUuid) errors.counteragentUuid = 'Counteragent is required';
    if (!formData.financialCodeUuid) errors.financialCodeUuid = 'Financial code is required';
    if (!formData.currencyUuid) errors.currencyUuid = 'Currency is required';
    if (!formData.stateUuid) errors.stateUuid = 'State is required';
    if (!formData.insiderUuid) errors.insiderUuid = 'Insider is required';
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSave = async () => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      if (!validateForm()) return;
      const docProblem = pendingProjectDocumentProblem(pendingDoc);
      if (docProblem) {
        alert(docProblem);
        return;
      }

      const response = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectName: formData.projectName,
          date: (() => { if (!formData.date) return ''; const m = formData.date.match(/^(\d{2})\.(\d{2})\.(\d{4})$/); return m ? `${m[3]}-${m[2]}-${m[1]}` : formData.date; })(),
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
        }),
      });

      if (!response.ok) {
        const error = await response.json();
        alert(lt('Failed to add: {v0}', { v0: error.error || 'Unknown error' }));
        return;
      }

      const created = await response.json().catch(() => ({}));
      const docError = await savePendingProjectDocument(created?.project_uuid, pendingDoc);
      if (docError) alert(docError);

      setOpen(false);
      resetForm();
      onSuccess?.();
    } catch (error) {
      console.error('Add project error:', error);
      alert(lt('Failed to save project.'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (v) resetForm(); }}>
      {!isControlled && (
        <DialogTrigger asChild>
          {trigger || (
            <Button variant="outline" size="sm">
              <Plus className="h-4 w-4 mr-2" />
              {lt('Add Project')}
            </Button>
          )}
        </DialogTrigger>
      )}
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{lt('Add New Project')}</DialogTitle>
          <DialogDescription>
            {lt('Enter the details for the new project. Fields marked with * are required.')}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 py-4">
          <ProjectFromDocument onSuggestion={applySuggestion} pending={pendingDoc} onPendingChange={setPendingDoc} warnings={docWarnings} />

          {/* Insider */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label className="text-right">{lt('Insider *')}</Label>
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
                <p className="text-xs text-muted-foreground mt-1">{lt('Fixed:')}{' '}{fixedInsider.insiderName}</p>
              )}
              {formErrors.insiderUuid && <p className="text-xs text-red-500 mt-1">{formErrors.insiderUuid}</p>}
            </div>
          </div>

          {/* Project Name */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label className="text-right">{lt('Project Name *')}</Label>
            <div className="col-span-3">
              <Input
                value={formData.projectName}
                onChange={(e) => { setFormData({ ...formData, projectName: e.target.value }); if (formErrors.projectName) setFormErrors({ ...formErrors, projectName: '' }); }}
                className={formErrors.projectName ? 'border-red-500' : ''}
                placeholder={lt('Only English letters and numbers')}
              />
              {formErrors.projectName && <p className="text-xs text-red-500 mt-1">{formErrors.projectName}</p>}
            </div>
          </div>

          {/* Date */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label className="text-right">{lt('Date *')}</Label>
            <div className="col-span-3">
              <div className="flex gap-2">
                <Input
                  type="text"
                  value={formData.date}
                  onChange={(e) => {
                    let v = e.target.value.replace(/[^\d.]/g, '');
                    if (v.length === 2 && !v.includes('.')) v += '.';
                    else if (v.length === 5 && v.split('.').length === 2) v += '.';
                    if (v.length <= 10) { setFormData({ ...formData, date: v }); if (formErrors.date) setFormErrors({ ...formErrors, date: '' }); }
                  }}
                  placeholder="dd.mm.yyyy"
                  maxLength={10}
                  className={formErrors.date ? 'border-red-500 flex-1' : 'flex-1'}
                />
                <input
                  type="date"
                  onChange={(e) => { if (e.target.value) { const [y, m, d] = e.target.value.split('-'); setFormData({ ...formData, date: `${d}.${m}.${y}` }); if (formErrors.date) setFormErrors({ ...formErrors, date: '' }); } }}
                  className="border border-input rounded-md px-2 cursor-pointer w-12 flex-shrink-0"
                  title={lt('Pick date from calendar')}
                />
              </div>
              {formErrors.date && <p className="text-xs text-red-500 mt-1">{formErrors.date}</p>}
            </div>
          </div>

          {/* Value */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label className="text-right">{lt('Value *')}</Label>
            <div className="col-span-3">
              <Input
                type="number"
                step="0.01"
                value={formData.value}
                onChange={(e) => { setFormData({ ...formData, value: e.target.value }); if (formErrors.value) setFormErrors({ ...formErrors, value: '' }); }}
                className={formErrors.value ? 'border-red-500' : ''}
                placeholder={lt('Must be greater than 0')}
              />
              {formErrors.value && <p className="text-xs text-red-500 mt-1">{formErrors.value}</p>}
            </div>
          </div>

          {/* ORIS 1630 */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label className="text-right">ORIS 1630</Label>
            <div className="col-span-3">
              <Input value={formData.oris1630} onChange={(e) => setFormData({ ...formData, oris1630: e.target.value })} />
            </div>
          </div>

          {/* Address */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label className="text-right">{lt('Address')}</Label>
            <div className="col-span-3">
              <Input value={formData.address} onChange={(e) => setFormData({ ...formData, address: e.target.value })} placeholder={lt('Project address')} />
            </div>
          </div>

          {/* Department */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label className="text-right">{lt('Department')}</Label>
            <div className="col-span-3">
              <Select value={formData.department || undefined} onValueChange={(v) => setFormData({ ...formData, department: v })}>
                <SelectTrigger><SelectValue placeholder={lt('Select department')} /></SelectTrigger>
                <SelectContent>
                  {DEPARTMENT_OPTIONS.map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Service State */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label className="text-right">{lt('Service State')}</Label>
            <div className="col-span-3">
              <Select value={formData.serviceState || undefined} onValueChange={(v) => setFormData({ ...formData, serviceState: v })}>
                <SelectTrigger><SelectValue placeholder={lt('Select service state')} /></SelectTrigger>
                <SelectContent>
                  {SERVICE_STATE_OPTIONS.map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Counteragent */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label className="text-right">{lt('Counteragent *')}</Label>
            <div className="col-span-3">
              {fixedCounteragentUuid ? (
                <>
                  <Input value={fixedCounteragentName || fixedCounteragentUuid} disabled className="bg-muted text-muted-foreground cursor-not-allowed" />
                  <p className="text-xs text-muted-foreground mt-1">{lt('Fixed from statement context')}</p>
                </>
              ) : (
                <Combobox
                  options={counteragentsList.map((c) => ({ value: c.counteragentUuid, label: c.name, keywords: c.name }))}
                  value={formData.counteragentUuid}
                  onValueChange={(value: string) => {
                    setFormData({ ...formData, counteragentUuid: value });
                    if (formErrors.counteragentUuid) setFormErrors({ ...formErrors, counteragentUuid: '' });
                  }}
                  placeholder={lt('Select counteragent')}
                  searchPlaceholder={lt('Search counteragents...')}
                  emptyText={lt('No counteragent found.')}
                  triggerClassName={formErrors.counteragentUuid ? 'border-red-500' : ''}
                />
              )}
              {formErrors.counteragentUuid && <p className="text-xs text-red-500 mt-1">{formErrors.counteragentUuid}</p>}
            </div>
          </div>

          {/* Financial Code */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label className="text-right">{lt('Financial Code *')}</Label>
            <div className="col-span-3">
              <Combobox
                options={financialCodesList.map((fc) => ({ value: fc.uuid, label: fc.validation, keywords: fc.validation }))}
                value={formData.financialCodeUuid}
                onValueChange={(value: string) => {
                  setFormData({ ...formData, financialCodeUuid: value });
                  if (formErrors.financialCodeUuid) setFormErrors({ ...formErrors, financialCodeUuid: '' });
                }}
                placeholder={lt('Select financial code')}
                searchPlaceholder={lt('Search financial codes...')}
                emptyText={lt('No financial code found.')}
                triggerClassName={formErrors.financialCodeUuid ? 'border-red-500' : ''}
              />
              {formErrors.financialCodeUuid && <p className="text-xs text-red-500 mt-1">{formErrors.financialCodeUuid}</p>}
            </div>
          </div>

          {/* Currency */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label className="text-right">{lt('Currency *')}</Label>
            <div className="col-span-3">
              <Combobox
                options={currenciesList.map((c) => ({ value: c.uuid, label: c.code, keywords: c.code }))}
                value={formData.currencyUuid}
                onValueChange={(value: string) => {
                  setFormData({ ...formData, currencyUuid: value });
                  if (formErrors.currencyUuid) setFormErrors({ ...formErrors, currencyUuid: '' });
                }}
                placeholder={lt('Select currency')}
                searchPlaceholder={lt('Search currencies...')}
                emptyText={lt('No currency found.')}
                triggerClassName={formErrors.currencyUuid ? 'border-red-500' : ''}
              />
              {formErrors.currencyUuid && <p className="text-xs text-red-500 mt-1">{formErrors.currencyUuid}</p>}
            </div>
          </div>

          {/* State */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label className="text-right">{lt('State *')}</Label>
            <div className="col-span-3">
              <Combobox
                options={statesList.map((s) => ({ value: s.uuid, label: s.name, keywords: s.name }))}
                value={formData.stateUuid}
                onValueChange={(value: string) => {
                  setFormData({ ...formData, stateUuid: value });
                  if (formErrors.stateUuid) setFormErrors({ ...formErrors, stateUuid: '' });
                }}
                placeholder={lt('Select state')}
                searchPlaceholder={lt('Search states...')}
                emptyText={lt('No state found.')}
                triggerClassName={formErrors.stateUuid ? 'border-red-500' : ''}
              />
              {formErrors.stateUuid && <p className="text-xs text-red-500 mt-1">{formErrors.stateUuid}</p>}
            </div>
          </div>

          {/* Employees */}
          <div className="grid grid-cols-4 items-center gap-4">
            <Label className="text-right">{lt('Employees')}</Label>
            <div className="col-span-3">
              <MultiCombobox
                options={employeesList.map((e) => ({ value: e.counteragentUuid, label: e.name, keywords: e.name }))}
                value={formData.employees}
                onValueChange={(values) => setFormData({ ...formData, employees: values })}
                placeholder={lt('Select employees...')}
                searchPlaceholder={lt('Search employees...')}
                emptyText={lt('No employee found.')}
              />
            </div>
          </div>
        </div>
        <div className="flex justify-end space-x-2">
          <Button variant="outline" onClick={() => setOpen(false)} disabled={isSaving}>{lt('Cancel')}</Button>
          <Button onClick={handleSave} disabled={isSaving}>{isSaving ? lt('Saving...') : lt('Save Project')}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
