'use client';
/* eslint-disable react-hooks/exhaustive-deps */

import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Combobox } from '@/components/ui/combobox';
import { X, Plus, Check, AlertCircle, ClipboardPaste } from 'lucide-react';
import { lt, ltx } from '@/lib/i18n/client';
import { BATCH_EDIT_MESSAGES, type BatchEditRefusal } from '@/lib/bank-transactions/batch-edit';

interface Payment {
  recordUuid: string;
  paymentId: string;
  label?: string | null;
  counteragentName: string;
  currencyCode: string;
  currencyUuid: string;
  projectUuid: string | null;
  financialCodeUuid: string | null;
  projectIndex: string | null;
  projectName?: string | null;
  financialCodeValidation?: string | null;
  jobName?: string | null;
  incomeTax?: boolean | null;
  financialCode: string;
  counteragentUuid: string;
  isActive: boolean;
}

interface Partition {
  id: string;
  /** The saved part this row edits; empty for a new part. */
  uuid?: string | null;
  partitionAmount: number;
  paymentUuid: string | null;
  paymentId: string | null;
  paymentLabel?: string | null;
  counteragentUuid: string | null;
  projectUuid: string | null;
  financialCodeUuid: string | null;
  nominalCurrencyUuid: string | null;
  nominalAmount: number | null;
  partitionNote: string;
}

interface BatchEditorProps {
  batchUuid?: string | null;
  initialPartitions?: Partition[];
  rawRecordUuid: string;
  rawRecordId1: string;
  rawRecordId2: string;
  bankAccountUuid: string;
  counteragentUuid?: string | null;
  accountCurrencyUuid?: string | null;
  accountCurrencyCode?: string | null;
  transactionDate?: string | null;
  totalAmount: number;
  description: string;
  onClose: () => void;
  onSave: () => void;
  onlyDue?: boolean;
  onOnlyDueChange?: (value: boolean) => void;
  duePaymentIds?: Set<string>;
}

const BATCH_PAYMENT_ID_REGEX = /^BTC_[A-F0-9]{6}_[A-F0-9]{2}_[A-F0-9]{6}$/i;
const sanitizePaymentId = (value?: string | null) =>
  value && BATCH_PAYMENT_ID_REGEX.test(value) ? null : value ?? null;
const normalizePaymentId = (value: string) => value.trim().toLowerCase();

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const stripCounteragentFromLabel = (label?: string | null, counteragent?: string | null) => {
  if (!label) return null;
  if (!counteragent) return label.trim();
  const pattern = new RegExp(`\\b${escapeRegExp(counteragent)}\\b`, 'ig');
  const cleaned = label.replace(pattern, '').replace(/\s{2,}/g, ' ').trim();
  return cleaned || null;
};

const formatFinancialCodeLabel = (payment: Payment) => {
  const value = payment.financialCodeValidation || payment.financialCode || '-';
  if (!value || value === '-') return '-';
  if (/(\(\+\)|\(-\))/i.test(value)) return value;
  if (payment.incomeTax === null || payment.incomeTax === undefined) return value;
  const sign = payment.incomeTax ? '+' : '-';
  const [codePart, ...rest] = value.split(' ');
  if (!codePart) return value;
  const restText = rest.join(' ').trim();
  return restText ? `${codePart} (${sign}) ${restText}` : `${codePart} (${sign})`;
};

const buildPaymentOptionLabel = (payment: Payment, counteragentLabel?: string | null) => {
  const projectName = payment.projectName || payment.projectIndex || 'No Project';
  const jobName = payment.jobName || '-';
  const financialCode = formatFinancialCodeLabel(payment);
  const currencyCode = payment.currencyCode || '-';
  const incomeTax = payment.incomeTax ? 'TRUE' : 'FALSE';
  const labelParts = [payment.paymentId, projectName, jobName, financialCode, currencyCode, incomeTax];
  const label = labelParts.join(' | ');
  return counteragentLabel ? stripCounteragentFromLabel(label, counteragentLabel) ?? label : label;
};

export function BatchEditor({
  batchUuid = null,
  initialPartitions,
  rawRecordUuid,
  rawRecordId1,
  rawRecordId2,
  bankAccountUuid,
  counteragentUuid = null,
  accountCurrencyUuid = null,
  accountCurrencyCode = null,
  transactionDate = null,
  totalAmount,
  description,
  onClose,
  onSave,
  onlyDue: onlyDueProp = false,
  onOnlyDueChange,
  duePaymentIds,
}: BatchEditorProps) {
  const [onlyDue, setOnlyDueLocal] = useState(onlyDueProp);
  const [partitions, setPartitions] = useState<Partition[]>([
    {
      id: '1',
      partitionAmount: totalAmount,
      paymentUuid: null,
      paymentId: null,
      paymentLabel: null,
      counteragentUuid: null,
      projectUuid: null,
      financialCodeUuid: null,
      nominalCurrencyUuid: null,
      nominalAmount: null,
      partitionNote: '',
    },
  ]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(false);
  const [currencyMap, setCurrencyMap] = useState<Record<string, string>>({});
  const [exchangeRates, setExchangeRates] = useState<any | null>(null);
  const [paymentIdsInput, setPaymentIdsInput] = useState('');
  const [paymentLabelSelect, setPaymentLabelSelect] = useState('');
  const [missingPaymentIds, setMissingPaymentIds] = useState<string[]>([]);
  const [autoAddRemaining, setAutoAddRemaining] = useState(true);

  const filteredPayments = (() => {
    if (!counteragentUuid) return payments;

    // When a counteragent is known, show ONLY payments for that counteragent.
    // Salary entries that belong to this counteragent are included naturally;
    // salary entries for other employees are excluded.
    const counteragentPayments = payments.filter(
      (p) => p.counteragentUuid === counteragentUuid ||
             (p.recordUuid.startsWith('salary__') && p.counteragentUuid === counteragentUuid)
    );

    let result = counteragentPayments;
    if (onlyDue && duePaymentIds && duePaymentIds.size > 0) {
      result = result.filter((payment) => duePaymentIds.has(payment.paymentId));
    }
    return result;
  })();

  // The list above the parts replaces all parts, so it hides only what is already in it.
  const pendingPaymentIds = new Set(
    paymentIdsInput
      .split(/[,;\n]+/)
      .map((id) => id.trim())
      .filter(Boolean)
      .map(normalizePaymentId)
  );

  const availablePayments = filteredPayments.filter(
    (p) => p.isActive && !pendingPaymentIds.has(normalizePaymentId(p.paymentId))
  );

  /** Payments a part can take: several parts may share one payment, so those in use are marked, not hidden. */
  const partPaymentOptions = (partition: Partition) => {
    const current = partition.paymentId ? normalizePaymentId(partition.paymentId) : null;
    const usedByOthers = new Set(
      partitions
        .filter((p) => p.id !== partition.id && p.paymentId)
        .map((p) => normalizePaymentId(p.paymentId!))
    );
    return filteredPayments
      .filter((p) => p.isActive || normalizePaymentId(p.paymentId) === current)
      .map((p) => {
        const label = buildPaymentOptionLabel(p, counteragentLabel);
        return {
          value: p.recordUuid,
          label: usedByOthers.has(normalizePaymentId(p.paymentId))
            ? `${label} (${lt('also in another part')})`
            : label,
        };
      });
  };

  const counteragentLabel = counteragentUuid
    ? (filteredPayments[0]?.counteragentName || null)
    : null;

  const findPaymentForPartition = (partition: Partition): Payment | null => {
    if (partition.paymentUuid) {
      return payments.find((p) => p.recordUuid === partition.paymentUuid) || null;
    }
    if (partition.paymentId) {
      return payments.find(
        (p) => normalizePaymentId(p.paymentId) === normalizePaymentId(partition.paymentId!)
      ) || null;
    }
    return null;
  };

  const resolvedAccountCurrencyCode =
    accountCurrencyCode || (accountCurrencyUuid ? currencyMap[accountCurrencyUuid] : undefined) || 'GEL';

  const toDateInput = (value?: string | null) => {
    if (!value) return '';
    const trimmed = String(value).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
    if (/^\d{2}\.\d{2}\.\d{4}$/.test(trimmed)) {
      const [day, month, year] = trimmed.split('.');
      return `${year}-${month}-${day}`;
    }
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().split('T')[0];
    return '';
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    fetchPayments();
    fetchCurrencies();
  }, []);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!transactionDate) return;
    const effectiveDate = toDateInput(transactionDate);
    if (!effectiveDate) return;
    fetchExchangeRates(effectiveDate);
  }, [transactionDate]);

  useEffect(() => {
    if (initialPartitions && initialPartitions.length > 0) {
      const sanitized = initialPartitions.map((partition) => ({
        ...partition,
        paymentId: sanitizePaymentId(partition.paymentId),
      }));
      setPartitions(ensureTrailingPartition(sanitized));
    }
  }, [initialPartitions]);

  const fetchPayments = async () => {
    try {
      const [paymentsRes, salaryRes] = await Promise.all([
        fetch('/api/payments'),
        fetch('/api/payment-id-options?includeSalary=true&projectionMonths=36'),
      ]);
      const paymentsData = await paymentsRes.json();
      const normalized: Payment[] = Array.isArray(paymentsData)
        ? paymentsData.map((payment: any) => ({
            recordUuid: payment.recordUuid || payment.record_uuid || '',
            paymentId: payment.paymentId || payment.payment_id || '',
            label: payment.label ?? payment.payment_label ?? null,
            counteragentName: payment.counteragentName || payment.counteragent_name || '',
            currencyCode: payment.currencyCode || payment.currency_code || '',
            currencyUuid: payment.currencyUuid || payment.currency_uuid || '',
            projectUuid: payment.projectUuid || payment.project_uuid || null,
            financialCodeUuid: payment.financialCodeUuid || payment.financial_code_uuid || null,
            projectIndex: payment.projectIndex || payment.project_index || null,
            projectName: payment.projectName || payment.project_name || null,
            financialCodeValidation: payment.financialCodeValidation || payment.financial_code_validation || null,
            jobName: payment.jobName || payment.job_name || null,
            incomeTax: payment.incomeTax ?? payment.income_tax ?? null,
            financialCode: payment.financialCode || payment.financial_code || '',
            counteragentUuid: payment.counteragentUuid || payment.counteragent_uuid || '',
            isActive: (payment.isActive ?? payment.is_active) !== false,
          }))
        : [];

      // Merge salary accrual payment IDs not already in the payments list
      const salaryData = await salaryRes.json();
      if (Array.isArray(salaryData)) {
        const existingIds = new Set(normalized.map((p) => p.paymentId.toLowerCase()));
        for (const opt of salaryData) {
          const pid = opt.paymentId || opt.payment_id || '';
          if (!pid || existingIds.has(pid.toLowerCase())) continue;
          existingIds.add(pid.toLowerCase());
          normalized.push({
            recordUuid: `salary__${pid}`,
            paymentId: pid,
            label: null,
            counteragentName: opt.counteragentName || opt.counteragent_name || '',
            currencyCode: opt.currencyCode || opt.currency_code || '',
            currencyUuid: opt.currencyUuid || opt.currency_uuid || '',
            projectUuid: opt.projectUuid || opt.project_uuid || null,
            financialCodeUuid: opt.financialCodeUuid || opt.financial_code_uuid || null,
            projectIndex: opt.projectIndex || opt.project_index || null,
            projectName: opt.projectName || opt.project_name || null,
            financialCodeValidation: opt.financialCodeValidation || opt.financial_code_validation || null,
            jobName: opt.jobName || opt.job_name || null,
            incomeTax: opt.incomeTax ?? opt.income_tax ?? null,
            financialCode: opt.financialCode || opt.financial_code || '',
            counteragentUuid: opt.counteragentUuid || opt.counteragent_uuid || '',
            isActive: true,
          });
        }
      }

      setPayments(normalized);
    } catch (error) {
      console.error('Error fetching payments:', error);
    }
  };

  const fetchCurrencies = async () => {
    try {
      const response = await fetch('/api/currencies');
      const result = await response.json();
      const rows = Array.isArray(result?.data) ? result.data : Array.isArray(result) ? result : [];
      const nextMap: Record<string, string> = {};
      rows.forEach((currency: any) => {
        if (currency?.uuid && currency?.code) {
          nextMap[currency.uuid] = currency.code;
        }
      });
      setCurrencyMap(nextMap);
    } catch (error) {
      console.error('Error fetching currencies:', error);
    }
  };

  const fetchExchangeRates = async (date: string) => {
    try {
      const response = await fetch(`/api/exchange-rates?date=${date}`);
      if (!response.ok) return;
      const ratesData = await response.json();
      const rates = Array.isArray(ratesData) && ratesData.length > 0 ? ratesData[0] : null;
      setExchangeRates(rates);
    } catch (error) {
      console.error('Error fetching exchange rates:', error);
    }
  };

  const getCurrencyCode = (currencyUuid?: string | null, fallbackCode?: string) => {
    if (fallbackCode) return fallbackCode;
    if (!currencyUuid) return undefined;
    return currencyMap[currencyUuid];
  };

  const getExchangeRate = (paymentCurrencyUuid?: string | null, paymentCurrencyCode?: string) => {
    const accountCode = resolvedAccountCurrencyCode;
    const paymentCode = getCurrencyCode(paymentCurrencyUuid, paymentCurrencyCode);
    if (!paymentCode || !accountCode) return null;
    if (!exchangeRates) return null;
    if (accountCode === paymentCode) return 1;

    const getRate = (code: string) =>
      exchangeRates?.[code.toLowerCase()] ?? exchangeRates?.[`${code.toLowerCase()}_rate`];

    if (accountCode === 'GEL' && paymentCode !== 'GEL') {
      const rate = getRate(paymentCode);
      return rate ? Number(rate) : null;
    }

    if (accountCode !== 'GEL' && paymentCode === 'GEL') {
      const rate = getRate(accountCode);
      return rate ? Number(rate) : null;
    }

    const accountRate = getRate(accountCode);
    const paymentRate = getRate(paymentCode);
    if (!accountRate || !paymentRate) return null;
    return Number(accountRate) / Number(paymentRate);
  };

  const convertAccountToNominal = (amount: number, paymentCurrencyUuid?: string | null, paymentCurrencyCode?: string) => {
    const rate = getExchangeRate(paymentCurrencyUuid, paymentCurrencyCode);
    if (!rate) return null;
    return Number(amount) * (1 / rate);
  };

  const convertNominalToAccount = (amount: number, paymentCurrencyUuid?: string | null, paymentCurrencyCode?: string) => {
    const rate = getExchangeRate(paymentCurrencyUuid, paymentCurrencyCode);
    if (!rate) return null;
    return Number(amount) / (1 / rate);
  };

  const applyNominalForPartition = (partition: Partition, payment?: Payment | null) => {
    if (!payment) {
      return {
        ...partition,
        nominalAmount: null,
        nominalCurrencyUuid: null,
      };
    }

    const nominalAmount = convertAccountToNominal(partition.partitionAmount, payment.currencyUuid, payment.currencyCode);
    return {
      ...partition,
      nominalAmount: nominalAmount !== null ? Number(nominalAmount.toFixed(2)) : null,
      nominalCurrencyUuid: payment.currencyUuid || null,
    };
  };

  const ensureTrailingPartition = (input: Partition[]) => {
    if (!autoAddRemaining) return input;
    const totalAllocated = input.reduce((sum, p) => sum + (Number(p.partitionAmount) || 0), 0);
    const remaining = Number((totalAmount - totalAllocated).toFixed(2));
    if (remaining > 0.01) {
      const last = input[input.length - 1];
      if (
        last &&
        !last.paymentUuid &&
        !last.paymentId &&
        !last.partitionNote &&
        !last.nominalAmount &&
        !last.nominalCurrencyUuid &&
        Number(last.partitionAmount) === 0
      ) {
        return input.map((partition, idx) =>
          idx === input.length - 1 ? { ...partition, partitionAmount: remaining } : partition
        );
      }
      const nextId = String(input.length + 1);
      return [
        ...input,
        {
          id: nextId,
          partitionAmount: remaining,
          paymentUuid: null,
          paymentId: null,
          counteragentUuid: null,
          projectUuid: null,
          financialCodeUuid: null,
          nominalCurrencyUuid: null,
          nominalAmount: null,
          partitionNote: '',
        },
      ];
    }
    return input;
  };

  const addPartition = () => {
    const newId = String(partitions.length + 1);
    setPartitions(ensureTrailingPartition([
      ...partitions,
      {
        id: newId,
        partitionAmount: 0,
        paymentUuid: null,
        paymentId: null,
        paymentLabel: null,
        counteragentUuid: null,
        projectUuid: null,
        financialCodeUuid: null,
        nominalCurrencyUuid: null,
        nominalAmount: null,
        partitionNote: '',
      },
    ]));
  };

  const removePartition = (id: string) => {
    if (partitions.length > 1) {
      setPartitions(ensureTrailingPartition(partitions.filter((p) => p.id !== id)));
    }
  };

  const updatePartition = (id: string, field: keyof Partition, value: any) => {
    const updated = partitions.map((partition) => {
      if (partition.id !== id) return partition;
      return { ...partition, [field]: value };
    });

    const recalculated = updated.map((partition) => {
      if (field !== 'partitionAmount') return partition;
      const payment = findPaymentForPartition(partition);
      if (!payment) return partition;
      return applyNominalForPartition(partition, payment);
    });

    setPartitions(ensureTrailingPartition(recalculated));
  };

  const selectPayment = (partitionId: string, paymentUuid: string) => {
    const payment = payments.find((p) => p.recordUuid === paymentUuid);
    if (payment) {
      const isSalaryEntry = payment.recordUuid.startsWith('salary__');
      setPartitions((prev) => {
        const updated = prev.map((partition) => {
          if (partition.id !== partitionId) return partition;
          const next = {
            ...partition,
            paymentUuid: isSalaryEntry ? null : payment.recordUuid,
            paymentId: payment.paymentId,
            paymentLabel: payment.label ?? null,
            counteragentUuid: payment.counteragentUuid || null,
            projectUuid: payment.projectUuid || null,
            financialCodeUuid: payment.financialCodeUuid || null,
            nominalCurrencyUuid: payment.currencyUuid || null,
          };
          return applyNominalForPartition(next, payment);
        });
        return ensureTrailingPartition(updated);
      });
    }
  };

  const handleNominalChange = (partitionId: string, value: string) => {
    const nominal = parseFloat(value);
    setPartitions((prev) => {
      const updated = prev.map((partition) => {
        if (partition.id !== partitionId) return partition;
        const payment = findPaymentForPartition(partition);
        if (!payment) return partition;
        const accountAmount = Number.isNaN(nominal)
          ? null
          : convertNominalToAccount(nominal, payment.currencyUuid, payment.currencyCode);
        const nextPartitionAmount = accountAmount !== null ? Number(accountAmount.toFixed(2)) : partition.partitionAmount;
        return {
          ...partition,
          nominalAmount: Number.isNaN(nominal) ? null : nominal,
          nominalCurrencyUuid: payment.currencyUuid || null,
          partitionAmount: nextPartitionAmount,
        };
      });
      return ensureTrailingPartition(updated);
    });
  };

  const appendPaymentIdToInput = (nextId: string) => {
    setPaymentIdsInput((prev) => {
      const existing = prev
        .split(/[,;\n]+/)
        .map((id) => id.trim())
        .filter(Boolean);
      if (existing.some((id) => normalizePaymentId(id) === normalizePaymentId(nextId))) {
        return prev;
      }
      return [...existing, nextId].join(', ');
    });
  };

  const handlePaymentLabelSelect = (value: string) => {
    setPaymentLabelSelect(value);
    const payment = payments.find((p) => p.recordUuid === value);
    if (payment?.paymentId) {
      appendPaymentIdToInput(payment.paymentId);
      setPaymentLabelSelect('');
    }
  };

  const handlePaymentIdChange = (partitionId: string, value: string) => {
    const trimmed = value.trim();
    setPartitions((prev) => {
      const updated = prev.map((partition) => {
        if (partition.id !== partitionId) return partition;
        if (!trimmed) {
          return {
            ...partition,
            paymentId: null,
            paymentUuid: null,
            paymentLabel: null,
            counteragentUuid: null,
            projectUuid: null,
            financialCodeUuid: null,
            nominalCurrencyUuid: null,
            nominalAmount: null,
          };
        }

        const payment = payments.find(
          (p) => normalizePaymentId(p.paymentId) === normalizePaymentId(trimmed)
        );

        if (!payment) {
          return {
            ...partition,
            paymentId: trimmed,
            paymentUuid: null,
            paymentLabel: null,
            counteragentUuid: null,
            projectUuid: null,
            financialCodeUuid: null,
            nominalCurrencyUuid: null,
            nominalAmount: null,
          };
        }

        const isSalary = payment.recordUuid.startsWith('salary__');
        const next = {
          ...partition,
          paymentId: payment.paymentId,
          paymentUuid: isSalary ? null : payment.recordUuid,
          paymentLabel: payment.label ?? null,
          counteragentUuid: payment.counteragentUuid || null,
          projectUuid: payment.projectUuid || null,
          financialCodeUuid: payment.financialCodeUuid || null,
          nominalCurrencyUuid: payment.currencyUuid || null,
        };
        return applyNominalForPartition(next, payment);
      });

      return ensureTrailingPartition(updated);
    });
  };

  const buildPartitionsFromPaymentIds = () => {
    const ids = paymentIdsInput
      .split(/[,;\n]+/)
      .map((id) => id.trim())
      .filter(Boolean);
    if (ids.length === 0) return;

    const paymentById = new Map(payments.map((payment) => [normalizePaymentId(payment.paymentId), payment]));
    const missing: string[] = [];
    const next = ids.map((id, idx) => {
      const payment = paymentById.get(normalizePaymentId(id)) || null;
      if (!payment) missing.push(id);
      const isSalary = payment?.recordUuid?.startsWith('salary__');
      const base: Partition = {
        id: String(idx + 1),
        partitionAmount: 0,
        paymentUuid: isSalary ? null : (payment?.recordUuid ?? null),
        paymentId: payment?.paymentId ?? id,
        paymentLabel: payment?.label ?? null,
        counteragentUuid: payment?.counteragentUuid ?? null,
        projectUuid: payment?.projectUuid ?? null,
        financialCodeUuid: payment?.financialCodeUuid ?? null,
        nominalCurrencyUuid: payment?.currencyUuid ?? null,
        nominalAmount: null,
        partitionNote: '',
      };
      return payment ? applyNominalForPartition(base, payment) : base;
    });

    setMissingPaymentIds(missing);
    setAutoAddRemaining(false);
    setPartitions(next);
    setPaymentIdsInput('');
  };

  const pasteFromReport = async () => {
    try {
      const text = await navigator.clipboard.readText();
      const items: { paymentId: string; amount: number }[] = JSON.parse(text);
      if (!Array.isArray(items) || items.length === 0) return;

      const paymentById = new Map(payments.map((p) => [normalizePaymentId(p.paymentId), p]));
      const missing: string[] = [];
      const next = items.map((item, idx) => {
        const payment = paymentById.get(normalizePaymentId(item.paymentId)) || null;
        if (!payment) missing.push(item.paymentId);
        const isSalary = payment?.recordUuid?.startsWith('salary__');
        const base: Partition = {
          id: String(idx + 1),
          partitionAmount: 0,
          paymentUuid: isSalary ? null : (payment?.recordUuid ?? null),
          paymentId: payment?.paymentId ?? item.paymentId,
          paymentLabel: payment?.label ?? null,
          counteragentUuid: payment?.counteragentUuid ?? null,
          projectUuid: payment?.projectUuid ?? null,
          financialCodeUuid: payment?.financialCodeUuid ?? null,
          nominalCurrencyUuid: payment?.currencyUuid ?? null,
          nominalAmount: item.amount || null,
          partitionNote: '',
        };
        return base;
      });

      setMissingPaymentIds(missing);
      setAutoAddRemaining(false);
      setPartitions(next);
      setPaymentIdsInput('');
    } catch {
      // Not valid JSON or clipboard access denied – ignore
    }
  };

  useEffect(() => {
    if (!exchangeRates) return;
    if (payments.length === 0) return;
    setPartitions((prev) =>
      prev.map((partition) => {
        if (partition.nominalAmount !== null && partition.nominalAmount !== undefined) return partition;
        const payment = findPaymentForPartition(partition);
        if (!payment) return partition;
        return applyNominalForPartition(partition, payment);
      })
    );
  }, [exchangeRates, payments]);

  // Reverse conversion: nominalAmount → partitionAmount when exchange rates become available
  useEffect(() => {
    if (!exchangeRates) return;
    if (payments.length === 0) return;
    setPartitions((prev) =>
      prev.map((partition) => {
        // Skip if already has meaningful partitionAmount
        if (partition.partitionAmount && partition.partitionAmount > 0.01) return partition;
        // Skip if no nominalAmount to convert from
        if (!partition.nominalAmount || partition.nominalAmount === 0) return partition;
        const payment = findPaymentForPartition(partition);
        if (!payment) return partition;
        const accountAmt = convertNominalToAccount(
          partition.nominalAmount,
          payment.currencyUuid,
          payment.currencyCode
        );
        if (accountAmt === null) return partition;
        return {
          ...partition,
          partitionAmount: Number(accountAmt.toFixed(2)),
        };
      })
    );
  }, [exchangeRates, payments]);

  useEffect(() => {
    if (payments.length === 0) return;
    setPartitions((prev) =>
      prev.map((partition) => {
        if (partition.paymentUuid || !partition.paymentId) return partition;
        const match = payments.find(
          (p) => normalizePaymentId(p.paymentId) === normalizePaymentId(partition.paymentId ?? '')
        );
        if (!match) return partition;
        const isSalary = match.recordUuid.startsWith('salary__');
        return {
          ...partition,
          paymentUuid: isSalary ? null : match.recordUuid,
          paymentLabel: match.label ?? partition.paymentLabel ?? null,
          counteragentUuid: partition.counteragentUuid || match.counteragentUuid || null,
          projectUuid: partition.projectUuid || match.projectUuid || null,
          financialCodeUuid: partition.financialCodeUuid || match.financialCodeUuid || null,
          nominalCurrencyUuid: partition.nominalCurrencyUuid || match.currencyUuid || null,
        };
      })
    );
  }, [payments]);

  const calculateRemaining = () => {
    const allocated = partitions.reduce(
      (sum, p) => sum + (parseFloat(String(p.partitionAmount)) || 0),
      0
    );
    return totalAmount - allocated;
  };

  const isValid = () => {
    const remaining = calculateRemaining();
    return (
      partitions.length >= 2 &&
      Math.abs(remaining) < 0.01 &&
      partitions.every((p) => p.partitionAmount > 0)
    );
  };

  const handleSave = async () => {
    if (partitions.length < 2) {
      alert(lt('Batch must have at least 2 partitions'));
      return;
    }
    if (!isValid()) {
      alert(lt('Partitions must sum to total amount and all amounts must be positive'));
      return;
    }

    setLoading(true);
    try {
      const normalizedPartitions = partitions.map((partition) => {
        const sanitizedPaymentId = sanitizePaymentId(partition.paymentId);
        if (!partition.paymentUuid) {
          return {
            ...partition,
            paymentId: sanitizedPaymentId,
            // Fall back to the transaction-level counteragent when the partition has no payment
            counteragentUuid: partition.counteragentUuid || counteragentUuid || null,
          };
        }
        const payment = payments.find((p) => p.recordUuid === partition.paymentUuid) || null;
        if (!payment) return partition;

        return {
          ...partition,
          paymentId: sanitizedPaymentId || payment.paymentId,
          counteragentUuid: partition.counteragentUuid || payment.counteragentUuid || counteragentUuid || null,
          projectUuid: partition.projectUuid || payment.projectUuid || null,
          financialCodeUuid: partition.financialCodeUuid || payment.financialCodeUuid || null,
          nominalCurrencyUuid: partition.nominalCurrencyUuid || payment.currencyUuid || null,
        };
      });

      const response = await fetch('/api/bank-transaction-batches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bankAccountUuid,
          rawRecordId1,
          rawRecordId2,
          rawRecordUuid,
          replaceBatchUuid: batchUuid || undefined,
          partitions: normalizedPartitions.map((p) => ({
            uuid: p.uuid || null,
            partitionAmount: p.partitionAmount,
            paymentUuid: p.paymentUuid,
            paymentId: p.paymentId,
            counteragentUuid: p.counteragentUuid,
            projectUuid: p.projectUuid,
            financialCodeUuid: p.financialCodeUuid,
            nominalCurrencyUuid: p.nominalCurrencyUuid,
            nominalAmount: p.nominalAmount,
            partitionNote: p.partitionNote,
          })),
        }),
      });

      if (response.ok) {
        onSave();
      } else {
        const error = await response.json();
        const refusal = BATCH_EDIT_MESSAGES[error.code as BatchEditRefusal];
        alert(refusal ? lt(refusal, { v0: error.part ?? '' }) : lt('Error: {v0}', { v0: error.error }));
      }
    } catch (error) {
      console.error('Error saving batch:', error);
      alert(lt('Failed to save batch'));
    } finally {
      setLoading(false);
    }
  };

  const remaining = calculateRemaining();
  const valid = isValid();

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[100]">
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow-xl w-[95vw] max-w-6xl max-h-[90vh] overflow-y-auto p-6">
        <div className="flex justify-between items-center mb-6">
          <h2 className="text-2xl font-bold">{lt('Split Transaction into Batches')}</h2>
          <Button variant="ghost" size="icon" onClick={onClose}>
            <X className="h-5 w-5" />
          </Button>
        </div>

        <div className="mb-6 p-4 bg-gray-50 dark:bg-gray-900 rounded">
          <div className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <span className="font-medium">{lt('Transaction ID:')}</span> {rawRecordId1}_{rawRecordId2}
            </div>
            <div>
              <span className="font-medium">{lt('Total Amount:')}</span> {totalAmount.toFixed(2)} GEL
            </div>
            <div className="col-span-2">
              <span className="font-medium">{lt('Description:')}</span> {ltx(description)}
            </div>
          </div>
        </div>

        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-lg font-semibold">{lt('Partitions')}</h3>
          <div className="flex items-center gap-4">
            <div className={`text-sm font-medium ${Math.abs(remaining) < 0.01 ? 'text-green-600' : 'text-red-600'}`}>
              {remaining > 0 ? lt('Remaining: {v0} GEL', { v0: remaining.toFixed(2) }) : remaining < 0 ? lt('Over by: {v0} GEL', { v0: Math.abs(remaining).toFixed(2) }) : lt('✓ Balanced')}
            </div>
            <Button onClick={addPartition} size="sm">
              <Plus className="h-4 w-4 mr-2" />
              {lt('Add Partition')}
            </Button>
          </div>
        </div>

        <div className="mb-6 rounded-lg border bg-gray-50 dark:bg-gray-900 p-4">
          <div className="grid grid-cols-1 gap-3">
            <div className="flex items-center justify-between">
              {counteragentLabel && (
                <div className="text-sm">
                  <span className="font-medium">{lt('Counteragent:')}</span> {counteragentLabel}
                </div>
              )}
              <div className="flex items-center gap-2">
                <Checkbox
                  checked={onlyDue}
                  onCheckedChange={(checked) => {
                    const val = Boolean(checked);
                    setOnlyDueLocal(val);
                    onOnlyDueChange?.(val);
                  }}
                />
                <Label className="text-sm">{lt('Only due')}</Label>
              </div>
            </div>
            <div>
              <Label htmlFor="payment-label-select">{lt('Add payment by label')}</Label>
              <Combobox
                options={availablePayments.map((p) => ({
                  value: p.recordUuid,
                  label: buildPaymentOptionLabel(p, counteragentLabel),
                }))}
                value={paymentLabelSelect}
                onValueChange={handlePaymentLabelSelect}
                placeholder={lt('Select payment by label...')}
                searchPlaceholder={lt('Search by label or payment ID...')}
              />
              <p className="text-xs text-muted-foreground mt-1">
                {lt('Selecting a payment adds its ID to the list below.')}
              </p>
            </div>
            <div>
              <Label htmlFor="payment-ids-input">{lt('Payment IDs (comma-separated)')}</Label>
              <Textarea
                id="payment-ids-input"
                value={paymentIdsInput}
                onChange={(e) => setPaymentIdsInput(e.target.value)}
                placeholder={lt('e.g. NP_abc123_NJ_def456_PRL042026')}
                rows={2}
              />
              <p className="text-xs text-muted-foreground mt-1">
                {lt('Type or paste payment IDs directly. Use this to add payments not shown in the dropdown above.')}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" size="sm" onClick={buildPartitionsFromPaymentIds}>
                {lt('Create Partitions from Payment IDs')}
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={pasteFromReport}>
                <ClipboardPaste className="mr-2 h-4 w-4" />
                {lt('Paste from Report')}
              </Button>
              <p className="text-xs text-muted-foreground">
                {lt('Creates one partition per payment ID so you only enter amounts.')}
              </p>
            </div>
            {missingPaymentIds.length > 0 && (
              <div className="text-xs text-red-600">
                {lt('Missing payments:')}{' '}{missingPaymentIds.join(', ')}
              </div>
            )}
          </div>
        </div>

        <div className="space-y-4 mb-6">
          {partitions.map((partition, index) => {
            const matchedPayment =
              payments.find((p) => p.recordUuid === partition.paymentUuid) ||
              payments.find((p) =>
                normalizePaymentId(p.paymentId) === normalizePaymentId(partition.paymentId ?? '')
              );
            const paymentLabel = matchedPayment
              ? buildPaymentOptionLabel(matchedPayment, counteragentLabel)
              : stripCounteragentFromLabel(partition.paymentLabel ?? null, counteragentLabel ?? null);

            return (
              <div key={partition.id} className="border rounded-lg p-4 space-y-4">
              <div className="flex justify-between items-center">
                <h4 className="font-medium">{lt('Partition')}{' '}{index + 1}</h4>
                {partitions.length > 1 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => removePartition(partition.id)}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label htmlFor={`amount-${partition.id}`}>{lt('Amount (GEL)')}</Label>
                  <Input
                    id={`amount-${partition.id}`}
                    type="number"
                    step="0.01"
                    value={partition.partitionAmount}
                    onChange={(e) =>
                      updatePartition(partition.id, 'partitionAmount', parseFloat(e.target.value) || 0)
                    }
                  />
                </div>

                <div>
                  <Label htmlFor={`nominal-${partition.id}`}>{lt('Nominal Amount')}</Label>
                  <Input
                    id={`nominal-${partition.id}`}
                    type="number"
                    step="0.01"
                    value={partition.nominalAmount !== null ? partition.nominalAmount : ''}
                    onChange={(e) => handleNominalChange(partition.id, e.target.value)}
                    disabled={!partition.paymentUuid && !partition.paymentId}
                  />
                  <p className="text-xs text-muted-foreground">
                    {partition.nominalCurrencyUuid
                      ? getCurrencyCode(partition.nominalCurrencyUuid) || ''
                      : ''}
                  </p>
                </div>

                <div className="col-span-2">
                  <Label htmlFor={`payment-${partition.id}`}>{lt('Payment ID')}</Label>
                  <div className="space-y-2">
                    <Input
                      id={`payment-${partition.id}`}
                      value={partition.paymentId ?? ''}
                      onChange={(e) => handlePaymentIdChange(partition.id, e.target.value)}
                      placeholder={lt('Enter payment ID or pick from the list')}
                    />
                    <Combobox
                      options={partPaymentOptions(partition)}
                      value={
                        partition.paymentUuid
                          || (partition.paymentId
                            ? (payments.find((p) => normalizePaymentId(p.paymentId) === normalizePaymentId(partition.paymentId ?? ''))?.recordUuid || '')
                            : '')
                      }
                      onValueChange={(value) => selectPayment(partition.id, value)}
                      placeholder={lt('Select payment...')}
                      searchPlaceholder={lt('Search payments...')}
                    />
                    {paymentLabel && (
                      <p className="text-xs text-muted-foreground">{lt('Label:')}{' '}{paymentLabel}</p>
                    )}
                  </div>
                </div>

                <div className="col-span-2">
                  <Label htmlFor={`note-${partition.id}`}>{lt('Note (Optional)')}</Label>
                  <Input
                    id={`note-${partition.id}`}
                    value={partition.partitionNote}
                    onChange={(e) =>
                      updatePartition(partition.id, 'partitionNote', e.target.value)
                    }
                    placeholder={lt('Add a note about this partition...')}
                  />
                </div>
              </div>
              </div>
            );
          })}
        </div>

        {!valid && (
          <div className="mb-4 p-3 bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-300 rounded flex items-center gap-2">
            <AlertCircle className="h-5 w-5" />
            <span>{lt('Partitions must sum to')}{' '}{totalAmount.toFixed(2)}{' '}{lt('GEL and all amounts must be positive')}</span>
          </div>
        )}

        <div className="flex justify-end gap-3">
          <Button variant="outline" onClick={onClose} disabled={loading}>
            {lt('Cancel')}
          </Button>
          <Button onClick={handleSave} disabled={!valid || loading}>
            {loading ? lt('Saving...') : lt('Save Batch')}
          </Button>
        </div>
      </div>
    </div>
  );
}
