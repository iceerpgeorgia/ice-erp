"use client";

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';
import { JobForm, type Brand } from './jobs-table';
import { appAlert } from '@/components/app-dialogs';
import { lt } from '@/lib/i18n/client';

type ProjectOption = { projectUuid: string; projectIndex: string; projectName: string };
type InsiderOption = { insiderUuid: string; insiderName: string };

const emptyForm = (insiderUuid: string) => ({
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
  insiderUuid,
});

/**
 * Add Job dialog opened from other pages (e.g. the Payments Report's + Add menu).
 * Same form and API as the Jobs page's Add Job.
 */
export function AddJobDialog({
  open,
  onOpenChange,
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
}) {
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [insiders, setInsiders] = useState<InsiderOption[]>([]);
  const [selectedInsiderUuids, setSelectedInsiderUuids] = useState<string[]>([]);
  const [formData, setFormData] = useState(() => emptyForm(''));
  const [isSaving, setIsSaving] = useState(false);

  const isInsiderFixed = selectedInsiderUuids.length === 1;
  const fixedInsider = useMemo(
    () => (isInsiderFixed ? insiders.find((i) => i.insiderUuid === selectedInsiderUuids[0]) ?? null : null),
    [isInsiderFixed, insiders, selectedInsiderUuids]
  );
  const insiderOptions = useMemo(
    () => insiders.map((i) => ({ value: i.insiderUuid, label: i.insiderName, keywords: i.insiderName })),
    [insiders]
  );

  const load = useCallback(async () => {
    const [projectsRes, brandsRes, insiderRes] = await Promise.all([
      fetch('/api/projects-v2').catch(() => null),
      fetch('/api/brands').catch(() => null),
      fetch('/api/insider-selection', { cache: 'no-store' }).catch(() => null),
    ]);
    if (projectsRes?.ok) {
      const data = await projectsRes.json();
      setProjects(
        (Array.isArray(data) ? data : []).map((p: any) => ({
          projectUuid: p.project_uuid,
          projectIndex: p.project_index,
          projectName: p.project_name,
        }))
      );
    }
    if (brandsRes?.ok) {
      const data = await brandsRes.json();
      setBrands(Array.isArray(data) ? data : []);
    }
    let defaultInsider = '';
    if (insiderRes?.ok) {
      const data = await insiderRes.json();
      const selectedUuids: string[] = Array.isArray(data?.selectedUuids) ? data.selectedUuids : [];
      const selected = Array.isArray(data?.selectedInsiders) ? data.selectedInsiders : [];
      const options = Array.isArray(data?.options) ? data.options : [];
      const available: InsiderOption[] = (selected.length > 0 ? selected : options).map((o: any) => ({
        insiderUuid: o.insiderUuid,
        insiderName: o.insiderName,
      }));
      setSelectedInsiderUuids(selectedUuids);
      setInsiders(available);
      defaultInsider = selectedUuids[0] || available[0]?.insiderUuid || '';
    }
    setFormData(emptyForm(defaultInsider));
  }, []);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const handleSubmit = async () => {
    if (isSaving) return;
    const projectUuids =
      formData.projectUuids.length > 0 ? formData.projectUuids : formData.projectUuid ? [formData.projectUuid] : [];
    setIsSaving(true);
    try {
      const res = await fetch('/api/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...formData,
          projectUuids,
          factoryNo: formData.factoryNo.trim() || null,
          floors: formData.floors === '' ? null : Number(formData.floors),
          weight: formData.weight === '' ? null : Number(formData.weight),
          sellingPrice: formData.sellingPrice === '' ? null : Number(formData.sellingPrice),
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        await appAlert(lt('Failed to create job: {v0}', { v0: String(data?.error || res.status) }));
        return;
      }
      onOpenChange(false);
      onSuccess?.();
    } catch (error: any) {
      await appAlert(lt('Failed to create job: {v0}', { v0: String(error?.message || error) }));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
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
          onSubmit={handleSubmit}
          onCancel={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
