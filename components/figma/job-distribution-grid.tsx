"use client";

import React, { useState, useEffect, useMemo } from 'react';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import { Checkbox } from './ui/checkbox';
import { AlertCircle, Loader2, Briefcase, TrendingUp } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from './ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import { lt } from '@/lib/i18n/client';

export type JobDistributionRow = {
  jobUuid: string;
  jobName: string;
  factoryNo: string | null;
  sellingPrice: number | null;
  percentage: number | string;
  amount: number | string;
  amountAccountCurr: number | string;
  weight?: number;
};

function toNumber(value: number | string | null | undefined): number {
  if (value === null || value === undefined || value === '') return 0;
  return typeof value === 'number' ? value : parseFloat(value);
}

type JobDistributionGridProps = {
  paymentUuid: string;
  batchPartitionUuid?: string | null;
  rawRecordUuid?: string | null;
  paymentId: string;
  paymentAmount: number;
  paymentCurrencyCode: string;
  accountCurrencyRate?: number;
  projectUuid: string;
  financialCodeUuid?: string | null;
  value: JobDistributionRow[];
  onChange: (distribution: JobDistributionRow[]) => void;
  disabled?: boolean;
  onSave?: () => void;
};

export function JobDistributionGrid({
  paymentUuid,
  batchPartitionUuid,
  rawRecordUuid,
  paymentId,
  paymentAmount,
  paymentCurrencyCode,
  accountCurrencyRate = 1,
  projectUuid,
  financialCodeUuid = null,
  value,
  onChange,
  disabled = false,
  onSave,
}: JobDistributionGridProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [jobs, setJobs] = useState<Array<{
    uuid: string;
    name: string;
    factory_no: string | null;
    selling_price: number | null;
  }>>([]);
  const [loading, setLoading] = useState(false);
  const [fillDataLoading, setFillDataLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [localValue, setLocalValue] = useState<JobDistributionRow[]>([]);
  const [distributionMode, setDistributionMode] = useState<'all' | 'manual'>('all');
  const [bundlePercent, setBundlePercent] = useState<number | null>(null);
  const [otherAllocationsByJob, setOtherAllocationsByJob] = useState<Map<string, number>>(new Map());
  // jobs ticked to take part in the weighted distribution
  const [includedJobs, setIncludedJobs] = useState<Set<string>>(new Set());
  // per job: what other bank transactions of this project already distributed to it (nominal)
  const [distributedElsewhereByJob, setDistributedElsewhereByJob] = useState<Map<string, number>>(new Map());

  // Load jobs when dialog opens
  useEffect(() => {
    if (!isOpen || !projectUuid) return;

    setLoading(true);
    fetch(`/api/jobs?project_uuid=${projectUuid}&is_active=true`)
      .then(res => res.json())
      .then(data => {
        if (Array.isArray(data)) {
          const jobsList = data.map(job => ({
            uuid: job.jobUuid,
            name: job.jobName,
            factory_no: job.factoryNo,
            selling_price: job.sellingPrice,
          }));
          setJobs(jobsList);

          // Always include all jobs, merging with existing distributions
          const existingByUuid = new Map(value.map(v => [v.jobUuid, v]));
          const nextValue = jobsList.map(job => {
            const existing = existingByUuid.get(job.uuid);
            // saved rows may lack the job's details: take them from the jobs list
            return existing ? {
              ...existing,
              jobName: existing.jobName || job.name,
              factoryNo: existing.factoryNo ?? job.factory_no,
              sellingPrice: existing.sellingPrice ?? job.selling_price,
            } : {
              jobUuid: job.uuid,
              jobName: job.name,
              factoryNo: job.factory_no,
              sellingPrice: job.selling_price,
              percentage: '',
              amount: '',
              amountAccountCurr: '',
            };
          });

          setLocalValue(nextValue);

          // ticked: the jobs this transaction is already distributed to, otherwise every job
          const distributedTo = value.filter((v) => toNumber(v.amount) > 0).map((v) => v.jobUuid);
          const nextIncluded = new Set(distributedTo.length > 0 ? distributedTo : jobsList.map((j) => j.uuid));
          setIncludedJobs(nextIncluded);

          if (value.length === 0 && distributionMode === 'all') {
            handleAutoDistribute(nextValue, nextIncluded);
          }
        }
        setLoading(false);
      })
      .catch(err => {
        console.error('Error loading jobs:', err);
        setLoading(false);
      });
  }, [isOpen, projectUuid]);

  useEffect(() => {
    if (!isOpen || !projectUuid || !paymentUuid) return;

    let isActive = true;

    const loadFillData = async () => {
      setFillDataLoading(true);
      setBundlePercent(null);
      setOtherAllocationsByJob(new Map());
      setDistributedElsewhereByJob(new Map());

      try {
        const bundleRequest = financialCodeUuid
          ? fetch(`/api/projects/bundle-distribution?projectUuid=${encodeURIComponent(projectUuid)}`)
          : Promise.resolve(null);
        const paymentJobsRequest = fetch(
          `/api/payments-jobs?payment_uuid=${encodeURIComponent(paymentUuid)}`,
        );
        const projectJobsRequest = fetch(
          `/api/payments-jobs?project_uuid=${encodeURIComponent(projectUuid)}`,
        );

        const [bundleRes, paymentJobsRes, projectJobsRes] = await Promise.all([
          bundleRequest,
          paymentJobsRequest,
          projectJobsRequest,
        ]);

        const nextElsewhere = new Map<string, number>();
        if (projectJobsRes.ok) {
          const projectDists = await projectJobsRes.json();
          if (Array.isArray(projectDists)) {
            projectDists.forEach((dist: any) => {
              if (!dist?.job_uuid) return;
              const isCurrent = batchPartitionUuid
                ? dist.batch_partition_uuid === batchPartitionUuid
                : rawRecordUuid
                ? dist.raw_record_uuid === rawRecordUuid
                : dist.payment_uuid === paymentUuid && !dist.batch_partition_uuid && !dist.raw_record_uuid;
              if (isCurrent) return;
              const amount = Number(dist.amount ?? 0);
              if (!Number.isFinite(amount) || amount === 0) return;
              nextElsewhere.set(dist.job_uuid, (nextElsewhere.get(dist.job_uuid) ?? 0) + amount);
            });
          }
        }

        let nextBundlePercent: number | null = null;
        if (bundleRes && bundleRes.ok && financialCodeUuid) {
          const bundleData = await bundleRes.json();
          const match = Array.isArray(bundleData)
            ? bundleData.find((row: any) => row.financialCodeUuid === financialCodeUuid)
            : null;
          if (match?.percentage) {
            const parsed = parseFloat(match.percentage);
            if (Number.isFinite(parsed) && parsed > 0) {
              nextBundlePercent = parsed;
            }
          }
        }

        const nextOtherTotals = new Map<string, number>();
        if (paymentJobsRes.ok) {
          const paymentsJobsData = await paymentJobsRes.json();
          if (Array.isArray(paymentsJobsData)) {
            paymentsJobsData.forEach((dist: any) => {
              if (!dist?.job_uuid) return;

              const isCurrentDistribution = batchPartitionUuid
                ? dist.batch_partition_uuid === batchPartitionUuid
                : rawRecordUuid
                ? dist.raw_record_uuid === rawRecordUuid
                : !dist.batch_partition_uuid && !dist.raw_record_uuid;

              if (isCurrentDistribution) return;

              const amount = Number(dist.amount ?? 0);
              if (!Number.isFinite(amount) || amount === 0) return;

              nextOtherTotals.set(
                dist.job_uuid,
                (nextOtherTotals.get(dist.job_uuid) ?? 0) + amount,
              );
            });
          }
        }

        if (!isActive) return;
        setBundlePercent(nextBundlePercent);
        setOtherAllocationsByJob(nextOtherTotals);
        setDistributedElsewhereByJob(nextElsewhere);
      } catch (error) {
        console.error('Error loading fill data:', error);
        if (!isActive) return;
        setBundlePercent(null);
        setOtherAllocationsByJob(new Map());
      } finally {
        if (isActive) setFillDataLoading(false);
      }
    };

    loadFillData();

    return () => {
      isActive = false;
    };
  }, [
    isOpen,
    projectUuid,
    paymentUuid,
    financialCodeUuid,
    batchPartitionUuid,
    rawRecordUuid,
  ]);

  // Adjust last row's percentage to hit exactly 100% if aggregate is >99.99%
  const adjustedLocalValue = useMemo(() => {
    const totalPercent = localValue.reduce(
      (sum, row) => sum + (toNumber(row.percentage) || 0),
      0
    );

    // If total is >99.99% but not exactly 100%, round the last row to hit exactly 100%
    if (totalPercent > 99.99 && totalPercent < 100 && distributionMode === 'manual') {
      const adjusted = [...localValue];
      // Find last row with a non-empty percentage
      for (let i = adjusted.length - 1; i >= 0; i--) {
        if (toNumber(adjusted[i].percentage) > 0) {
          const otherPercent = localValue
            .slice(0, i)
            .reduce((sum, row) => sum + (toNumber(row.percentage) || 0), 0);
          const adjustedPercent = 100 - otherPercent;
          const adjustedAmount = (paymentAmount * adjustedPercent) / 100;

          adjusted[i] = {
            ...adjusted[i],
            percentage: adjustedPercent.toFixed(6),
            amount: adjustedAmount.toFixed(2),
            amountAccountCurr: (adjustedAmount * accountCurrencyRate).toFixed(2),
          };
          return adjusted;
        }
      }
    }

    return localValue;
  }, [localValue, paymentAmount, accountCurrencyRate, distributionMode]);

  // Calculate totals
  const totals = useMemo(() => {
    const totalPercent = adjustedLocalValue.reduce(
      (sum, row) => sum + (toNumber(row.percentage) || 0),
      0
    );
    const totalAmount = adjustedLocalValue.reduce(
      (sum, row) => sum + (toNumber(row.amount) || 0),
      0
    );
    const totalAmountAcct = adjustedLocalValue.reduce(
      (sum, row) => sum + (toNumber(row.amountAccountCurr) || 0),
      0
    );

    return {
      percent: totalPercent,
      amount: totalAmount,
      amountAcct: totalAmountAcct,
      percentValid: Math.abs(totalPercent - 100) < 0.01,
      amountValid: Math.abs(totalAmount - paymentAmount) < 0.01,
    };
  }, [adjustedLocalValue, paymentAmount]);

  // Handle percentage change
  const handlePercentageChange = (index: number, value: string) => {
    const updated = [...localValue];
    updated[index].percentage = value;

    // Auto-calculate amount
    const percent = toNumber(value) || 0;
    if (percent > 0) {
      const amount = (paymentAmount * percent) / 100;
      updated[index].amount = amount.toFixed(2);
      updated[index].amountAccountCurr = (amount * accountCurrencyRate).toFixed(2);
    }

    setLocalValue(updated);
  }

  // Handle amount change
  const handleAmountChange = (index: number, value: string) => {
    const updated = [...localValue];
    updated[index].amount = value;

    // Auto-calculate percentage and account currency amount
    const amount = toNumber(value) || 0;
    if (amount > 0 && paymentAmount > 0) {
      const percent = (amount / paymentAmount) * 100;
      updated[index].percentage = percent.toFixed(6);
      updated[index].amountAccountCurr = (amount * accountCurrencyRate).toFixed(2);
    }

    setLocalValue(updated);
  };

  const handleFillRow = (index: number) => {
    if (distributionMode !== 'manual') return;

    const row = localValue[index];
    if (!row) return;

    const percent = bundlePercent ?? 0;
    const sellingPrice = toNumber(row.sellingPrice);
    if (sellingPrice <= 0 || paymentAmount <= 0) return;

    // Bundle payment: the lift's share for this stage (selling price × stage %) minus what this payment's other
    // transactions gave it. Any other payment: the lift's balance (selling price − what the project's other
    // transactions distributed to it).
    const targetAmount = percent ? (sellingPrice * percent) / 100 : sellingPrice;
    const alreadyFilled = percent
      ? otherAllocationsByJob.get(row.jobUuid) ?? 0
      : distributedElsewhereByJob.get(row.jobUuid) ?? 0;

    const otherRowsTotal = localValue.reduce(
      (sum, item, idx) => (idx === index ? sum : sum + toNumber(item.amount)),
      0,
    );
    const paymentRemaining = Math.max(paymentAmount - otherRowsTotal, 0);
    const fillAmount = Math.max(Math.min(targetAmount - alreadyFilled, paymentRemaining), 0);

    const updated = [...localValue];
    updated[index] = {
      ...row,
      amount: fillAmount > 0 ? fillAmount.toFixed(2) : '',
      percentage:
        fillAmount > 0 && paymentAmount > 0
          ? ((fillAmount / paymentAmount) * 100).toFixed(6)
          : '',
      amountAccountCurr:
        fillAmount > 0 ? (fillAmount * accountCurrencyRate).toFixed(2) : '',
    };

    setLocalValue(updated);
  };

  // Auto-distribute by selling price
  const handleAutoDistribute = async (baseRows = localValue, included = includedJobs) => {
    const tickedUuids = baseRows.map((row) => row.jobUuid).filter((uuid) => included.has(uuid));
    if (tickedUuids.length === 0) {
      alert(lt('Tick at least one job to distribute the payment to.'));
      return;
    }
    setLoading(true);
    try {
      const response = await fetch('/api/payments-jobs/auto-distribute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          payment_uuid: paymentUuid,
          batch_partition_uuid: batchPartitionUuid,
          raw_record_uuid: rawRecordUuid,
          project_uuid: projectUuid,
          payment_amount: paymentAmount,
          payment_currency_code: paymentCurrencyCode,
          account_currency_rate: accountCurrencyRate,
          // only the ticked jobs share the payment (all ticked = every job, as before)
          job_uuids: tickedUuids.length < baseRows.length ? tickedUuids : undefined,
        }),
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to auto-distribute');

      // Update local value with auto-distributed amounts
      const updated = baseRows.map(row => {
        const dist = data.distributions.find((d: any) => d.job_uuid === row.jobUuid);
        if (dist) {
          return {
            ...row,
            percentage: dist.percent.toFixed(6),
            amount: dist.amount.toFixed(2),
            amountAccountCurr: dist.amount_account_curr.toFixed(2),
            weight: dist.weight,
          };
        }
        // a job left out of the distribution gets nothing
        return { ...row, percentage: '', amount: '', amountAccountCurr: '' };
      });

      setLocalValue(updated);
      setLoading(false);
    } catch (error: any) {
      console.error('Auto-distribute error:', error);
      alert(error.message || lt('Failed to auto-distribute'));
      setLoading(false);
    }
  };

  // Manual mode: split the payment across the ticked jobs by selling price, in the window only (Save stores it)
  const handleSplitTicked = () => {
    const ticked = localValue.filter((row) => includedJobs.has(row.jobUuid) && toNumber(row.sellingPrice) > 0);
    if (ticked.length === 0) {
      alert(lt('Tick at least one job with a selling price.'));
      return;
    }
    const totalPrice = ticked.reduce((sum, row) => sum + toNumber(row.sellingPrice), 0);
    const round2 = (n: number) => Math.round(n * 100) / 100;
    const totalAcct = round2(paymentAmount * accountCurrencyRate);
    let usedAmount = 0;
    let usedAcct = 0;
    const lastUuid = ticked[ticked.length - 1].jobUuid;
    const amounts = new Map<string, { amount: number; acct: number; percent: number }>();
    ticked.forEach((row) => {
      const weight = toNumber(row.sellingPrice) / totalPrice;
      const isLast = row.jobUuid === lastUuid;
      const amount = isLast ? round2(paymentAmount - usedAmount) : round2(paymentAmount * weight);
      const acct = isLast ? round2(totalAcct - usedAcct) : round2(amount * accountCurrencyRate);
      usedAmount = round2(usedAmount + amount);
      usedAcct = round2(usedAcct + acct);
      amounts.set(row.jobUuid, { amount, acct, percent: weight * 100 });
    });
    setLocalValue(
      localValue.map((row) => {
        const a = amounts.get(row.jobUuid);
        return a
          ? { ...row, amount: a.amount.toFixed(2), amountAccountCurr: a.acct.toFixed(2), percentage: a.percent.toFixed(6), weight: a.percent / 100 }
          : { ...row, amount: '', amountAccountCurr: '', percentage: '' };
      }),
    );
  };

  // Save distributions
  const handleSave = async (dataToSave = adjustedLocalValue) => {
    setSaving(true);
    try {
      // Filter out rows with no amount
      const distributions = dataToSave
        .filter(row => toNumber(row.amount) > 0)
        .map(row => ({
          job_uuid: row.jobUuid,
          project_uuid: projectUuid,
          amount: toNumber(row.amount),
          amount_account_curr: toNumber(row.amountAccountCurr) || null,
          allocation_type: distributionMode === 'all' ? 'auto_weighted' : 'manual',
          allocation_percent: toNumber(row.percentage) || null,
          is_auto_distributed: distributionMode === 'all',
          weight_snapshot: row.weight || null,
        }));

      if (distributions.length === 0) {
        alert(lt('Nothing to save: no job has an amount. Choose All (Weighted) to distribute by selling price, or enter amounts in Manual. To remove the distribution, use Clear All.'));
        setSaving(false);
        return;
      }

      console.log('[Job Dist Save] Saving distributions:', {
        payment_uuid: paymentUuid,
        batch_partition_uuid: batchPartitionUuid,
        raw_record_uuid: rawRecordUuid,
        payment_id: paymentId,
        distributions_count: distributions.length,
        replace_all: true,
      });

      const response = await fetch('/api/payments-jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          payment_uuid: paymentUuid,
          batch_partition_uuid: batchPartitionUuid,
          raw_record_uuid: rawRecordUuid,
          distributions,
          replace_all: true,
        }),
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to save');

      console.log('[Job Dist Save] Save successful');
      onChange(dataToSave);
      setSaving(false);
      setIsOpen(false);
      if (onSave) onSave();
    } catch (error: any) {
      console.error('Save error:', error);
      alert(error.message || lt('Failed to save job distribution'));
      setSaving(false);
    }
  };

  // Clear all distributions
  const handleClear = async () => {
    if (!confirm(lt('Clear all job distributions for this payment?'))) return;

    setSaving(true);
    try {
      const deleteUrl = batchPartitionUuid
        ? `/api/payments-jobs?payment_uuid=${paymentUuid}&batch_partition_uuid=${batchPartitionUuid}`
        : rawRecordUuid
        ? `/api/payments-jobs?payment_uuid=${paymentUuid}&raw_record_uuid=${rawRecordUuid}`
        : `/api/payments-jobs?payment_uuid=${paymentUuid}`;

      const response = await fetch(deleteUrl, {
        method: 'DELETE',
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to clear');

      const cleared = adjustedLocalValue.map(row => ({
        ...row,
        percentage: '',
        amount: '',
        amountAccountCurr: '',
      }));

      setLocalValue(cleared);
      onChange(cleared);
      setSaving(false);
      setIsOpen(false);
      if (onSave) onSave();
    } catch (error: any) {
      console.error('Clear error:', error);
      alert(error.message || lt('Failed to clear distributions'));
      setSaving(false);
    }
  };

  const distributionCount = value.filter(v => toNumber(v.amount) > 0).length;

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setIsOpen(true)}
        disabled={disabled}
        className="gap-2"
      >
        <Briefcase className="h-4 w-4" />
        {distributionCount > 0 && (
          <Badge variant="secondary" className="ml-1">
            {distributionCount}
          </Badge>
        )}
      </Button>

      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{lt('Distribute Payment to Jobs')}</DialogTitle>
            <DialogDescription>
              {lt('Payment ID:')}{' '}{paymentId}{' '}{lt('| Amount:')}{' '}{paymentAmount.toFixed(2)} {paymentCurrencyCode}
            </DialogDescription>
          </DialogHeader>

          {loading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin" />
            </div>
          ) : (
            <div className="space-y-4">
              {/* Distribution Mode Selector */}
              <div className="flex items-center gap-4">
                <Label>{lt('Distribution Mode:')}</Label>
                <Select
                  value={distributionMode}
                  onValueChange={(val: 'all' | 'manual') => {
                    setDistributionMode(val);
                    if (val === 'all') {
                      handleAutoDistribute();
                    } else if (val === 'manual') {
                      // Clear only amounts when switching to manual, keep all jobs visible
                      const cleared = localValue.map(row => ({
                        ...row,
                        percentage: '',
                        amount: '',
                        amountAccountCurr: '',
                      }));
                      setLocalValue(cleared);
                    }
                  }}
                >
                  <SelectTrigger className="w-[200px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{lt('All (Weighted)')}</SelectItem>
                    <SelectItem value="manual">{lt('Manual')}</SelectItem>
                  </SelectContent>
                </Select>

                {/* Distribution Type Badge */}
                <Badge variant={distributionMode === 'all' ? 'default' : 'secondary'}>
                  {distributionMode === 'all' ? lt('Weighted Distribution') : lt('Manual Distribution')}
                </Badge>

                {distributionMode === 'all' && (
                  <Button
                    type="button"
                    onClick={() => handleAutoDistribute()}
                    disabled={loading || !projectUuid}
                    className="gap-2"
                  >
                    <TrendingUp className="h-4 w-4" />
                    {lt('Recalculate')}
                  </Button>
                )}

                {distributionMode === 'manual' && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleSplitTicked}
                    disabled={loading}
                    className="gap-2"
                  >
                    <TrendingUp className="h-4 w-4" />
                    {lt('Split ticked by selling price')}
                  </Button>
                )}
              </div>

              <p className="text-xs text-muted-foreground">
                {distributionMode === 'all'
                  ? lt('Only ticked jobs share the payment by selling price. Untick the jobs this payment does not concern, then Recalculate.')
                  : lt('Split ticked by selling price fills the amounts of the ticked jobs; change them if needed, then Save Distribution.')}
              </p>

              {/* Distribution Grid */}
              <div className="border rounded-md overflow-hidden">
                <table className="w-full text-sm">
                  <thead className="bg-muted">
                    <tr>
                      <th className="p-2 w-8">
                        <Checkbox
                          aria-label={lt('Tick all jobs')}
                          checked={adjustedLocalValue.length > 0 && adjustedLocalValue.every((row) => includedJobs.has(row.jobUuid))}
                          onCheckedChange={(checked) =>
                            setIncludedJobs(checked ? new Set(adjustedLocalValue.map((row) => row.jobUuid)) : new Set())
                          }
                        />
                      </th>
                      <th className="text-left p-2">{lt('Job')}</th>
                      <th className="text-left p-2">{lt('Factory No')}</th>
                      <th className="text-right p-2">{lt('Selling Price')}</th>
                      <th className="text-right p-2" title={lt('Distributed to this job from the project\'s other bank transactions')}>{lt('Distributed before')}</th>
                      <th className="text-right p-2">{lt('Percent %')}</th>
                      <th className="text-right p-2">{lt('Amount (')}{paymentCurrencyCode})</th>
                      <th className="text-center p-2">{lt('Fill')}</th>
                      {accountCurrencyRate !== 1 && (
                        <th className="text-right p-2">{lt('Amount (GEL)')}</th>
                      )}
                      <th className="text-right p-2" title={lt('Selling price minus what was distributed before and this payment\'s amount')}>{lt('Balance')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {adjustedLocalValue.map((row, index) => (
                      <tr key={row.jobUuid} className={`border-t ${includedJobs.has(row.jobUuid) ? '' : 'opacity-60'}`}>
                        <td className="p-2">
                          <Checkbox
                            aria-label={lt('Include job {v0}', { v0: row.jobName })}
                            checked={includedJobs.has(row.jobUuid)}
                            onCheckedChange={() =>
                              setIncludedJobs((prev) => {
                                const next = new Set(prev);
                                if (next.has(row.jobUuid)) next.delete(row.jobUuid);
                                else next.add(row.jobUuid);
                                return next;
                              })
                            }
                          />
                        </td>
                        <td className="p-2">
                          <div className="font-medium">{row.jobName}</div>
                        </td>
                        <td className="p-2 text-muted-foreground">{row.factoryNo || '—'}</td>
                        <td className="p-2 text-right text-muted-foreground">
                          {row.sellingPrice ? row.sellingPrice.toFixed(2) : '—'}
                        </td>
                        <td className="p-2 text-right text-muted-foreground">
                          {fillDataLoading ? '…' : (distributedElsewhereByJob.get(row.jobUuid) ?? 0).toFixed(2)}
                        </td>
                        <td className="p-2">
                          <Input
                            type="text"
                            inputMode="decimal"
                            value={row.percentage}
                            onChange={(e) => handlePercentageChange(index, e.target.value.replace(',', '.').replace(/[^0-9.\-]/g, ''))}
                            className="text-right min-w-[110px] tabular-nums"
                            disabled={distributionMode === 'all'}
                          />
                        </td>
                        <td className="p-2">
                          <Input
                            type="text"
                            inputMode="decimal"
                            value={row.amount}
                            onChange={(e) => handleAmountChange(index, e.target.value.replace(',', '.').replace(/[^0-9.\-]/g, ''))}
                            className="text-right min-w-[110px] tabular-nums"
                            disabled={distributionMode === 'all'}
                          />
                        </td>
                        <td className="p-2 text-center">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => handleFillRow(index)}
                            title={
                              bundlePercent
                                ? lt('Fill this lift\'s share of the stage: selling price × {v0}% minus what this payment already gave it', { v0: bundlePercent })
                                : lt('Fill this lift\'s balance: selling price minus what was distributed to it before (up to what is left of the payment)')
                            }
                            disabled={
                              distributionMode !== 'manual' ||
                              fillDataLoading ||
                              toNumber(row.sellingPrice) <= 0 ||
                              paymentAmount <= 0
                            }
                          >
                            {lt('Fill')}
                          </Button>
                        </td>
                        {accountCurrencyRate !== 1 && (
                          <td className="p-2 text-right text-muted-foreground">
                            {row.amountAccountCurr || '—'}
                          </td>
                        )}
                        <td className="p-2 text-right">
                          {fillDataLoading || row.sellingPrice == null ? '—' : (() => {
                            const rawBalance =
                              toNumber(row.sellingPrice) -
                              (distributedElsewhereByJob.get(row.jobUuid) ?? 0) -
                              toNumber(row.amount);
                            const balance = Math.abs(rawBalance) < 0.005 ? 0 : rawBalance;
                            return (
                              <span className={balance < -0.005 ? 'text-red-600 font-medium' : ''}>
                                {balance.toFixed(2)}
                              </span>
                            );
                          })()}
                        </td>
                      </tr>
                    ))}
                    {/* Totals Row */}
                    <tr className="border-t bg-muted font-semibold">
                      <td colSpan={3} className="p-2">
                        {lt('Total')}
                      </td>
                      <td className="p-2 text-right">
                        {adjustedLocalValue.reduce((sum, row) => sum + toNumber(row.sellingPrice), 0).toFixed(2)}
                      </td>
                      <td className="p-2 text-right">
                        {fillDataLoading
                          ? '…'
                          : adjustedLocalValue
                              .reduce((sum, row) => sum + (distributedElsewhereByJob.get(row.jobUuid) ?? 0), 0)
                              .toFixed(2)}
                      </td>
                      <td className="p-2 text-right">
                        <span className={totals.percentValid ? 'text-green-600' : 'text-red-600'}>
                          {totals.percent.toFixed(6)}%
                        </span>
                      </td>
                      <td className="p-2 text-right">
                        <span className={totals.amountValid ? 'text-green-600' : 'text-red-600'}>
                          {totals.amount.toFixed(2)}
                        </span>
                      </td>
                      <td className="p-2" />
                      {accountCurrencyRate !== 1 && (
                        <td className="p-2 text-right">{totals.amountAcct.toFixed(2)}</td>
                      )}
                      <td className="p-2 text-right">
                        {fillDataLoading
                          ? '…'
                          : adjustedLocalValue
                              .reduce(
                                (sum, row) =>
                                  sum +
                                  toNumber(row.sellingPrice) -
                                  (distributedElsewhereByJob.get(row.jobUuid) ?? 0) -
                                  toNumber(row.amount),
                                0,
                              )
                              .toFixed(2)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Validation Messages */}
              {distributionMode === 'manual' && !totals.percentValid && (
                <div className="flex items-center gap-2 text-sm text-amber-600">
                  <AlertCircle className="h-4 w-4" />
                  <span>{lt('Total percentage must equal 100%')}</span>
                </div>
              )}
              {distributionMode === 'manual' && !totals.amountValid && (
                <div className="flex items-center gap-2 text-sm text-amber-600">
                  <AlertCircle className="h-4 w-4" />
                  <span>{lt('Total amount must equal payment amount')}</span>
                </div>
              )}

              {/* Action Buttons */}
              <div className="flex justify-between pt-4">
                <Button
                  type="button"
                  variant="destructive"
                  onClick={handleClear}
                  disabled={saving || distributionCount === 0}
                >
                  {lt('Clear All')}
                </Button>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setIsOpen(false)}
                    disabled={saving}
                  >
                    {lt('Cancel')}
                  </Button>
                  <Button
                    type="button"
                    onClick={() => handleSave()}
                    disabled={saving || (distributionMode === 'manual' && !totals.amountValid)}
                  >
                    {saving ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        {lt('Saving...')}
                      </>
                    ) : (
                      lt('Save Distribution')
                    )}
                  </Button>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
