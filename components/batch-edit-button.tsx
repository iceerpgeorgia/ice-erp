'use client';

import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, Pencil } from 'lucide-react';
import { BatchEditor } from '@/components/batch-editor';
import { appAlert } from '@/components/app-dialogs';
import { lt } from '@/lib/i18n/client';

type Props = {
  batchId: string;
  rawRecordUuid: string;
  rawRecordId1: string;
  rawRecordId2: string;
  bankAccountUuid: string;
  counteragentUuid?: string | null;
  accountCurrencyUuid?: string | null;
  accountCurrencyCode?: string | null;
  /** Date of the exchange rate: the correction date when set, otherwise the transaction date. */
  rateDate?: string | null;
  description?: string | null;
  disabled?: boolean;
  onSaved: () => void;
};

async function loadBatch(batchId: string) {
  const response = await fetch(`/api/bank-transaction-batches?batchId=${encodeURIComponent(batchId)}`);
  if (!response.ok) throw new Error('Failed to load batch');
  const data = await response.json();
  const rows: any[] = Array.isArray(data?.partitions) ? data.partitions : [];
  if (!data?.batchUuid || rows.length === 0) throw new Error('Batch not found');
  return {
    batchUuid: data.batchUuid as string,
    partitions: rows.map((p, index) => ({
      id: String(index + 1),
      uuid: p.uuid || null,
      partitionAmount: Number(p.partition_amount ?? 0),
      paymentUuid: p.payment_uuid || null,
      paymentId: p.payment_id || null,
      counteragentUuid: p.counteragent_uuid || null,
      projectUuid: p.project_uuid || null,
      financialCodeUuid: p.financial_code_uuid || null,
      nominalCurrencyUuid: p.nominal_currency_uuid || null,
      nominalAmount: p.nominal_amount ? Number(p.nominal_amount) : null,
      partitionNote: p.partition_note || '',
    })),
  };
}

// The same choice as in the bank transaction edit window
const ONLY_DUE_KEY = 'bank-tx-only-due-payments';

async function loadDuePaymentIds(): Promise<Set<string>> {
  const response = await fetch('/api/payments-report');
  if (!response.ok) return new Set();
  const rows: any[] = await response.json();
  return new Set(rows.filter((row) => row.due > 0 && row.paymentId).map((row) => row.paymentId as string));
}

/** Pencil that opens the Split into batches window for a transaction that is already split. */
export function BatchEditButton(props: Props) {
  const [loading, setLoading] = useState(false);
  const [batch, setBatch] = useState<Awaited<ReturnType<typeof loadBatch>> | null>(null);
  const [duePaymentIds, setDuePaymentIds] = useState<Set<string>>(new Set());

  const open = async () => {
    setLoading(true);
    // Not waited for: until it arrives, "only due" shows all payments
    loadDuePaymentIds()
      .then(setDuePaymentIds)
      .catch((error) => console.error('Failed to load due payments:', error));
    try {
      setBatch(await loadBatch(props.batchId));
    } catch (error) {
      console.error('Failed to load batch:', error);
      void appAlert(lt('Failed to load the batch. Reload the page and try again.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void open()}
        disabled={loading || props.disabled}
        title={lt('Edit batch')}
        aria-label={lt('Edit batch')}
        className="shrink-0 rounded p-1 text-gray-500 hover:bg-gray-200 hover:text-gray-900 disabled:opacity-50"
      >
        {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Pencil className="h-3.5 w-3.5" />}
      </button>
      {batch &&
        createPortal(
          // z-50 like the payment lists, which open later and so on top of the window
          <div className="relative z-50">
            <BatchEditor
              batchUuid={batch.batchUuid}
              initialPartitions={batch.partitions}
              rawRecordUuid={props.rawRecordUuid}
              rawRecordId1={props.rawRecordId1}
              rawRecordId2={props.rawRecordId2}
              bankAccountUuid={props.bankAccountUuid}
              counteragentUuid={props.counteragentUuid ?? null}
              accountCurrencyUuid={props.accountCurrencyUuid ?? null}
              accountCurrencyCode={props.accountCurrencyCode ?? null}
              transactionDate={props.rateDate ?? null}
              totalAmount={Number(batch.partitions.reduce((sum, p) => sum + p.partitionAmount, 0).toFixed(2))}
              description={props.description ?? ''}
              onClose={() => setBatch(null)}
              onSave={() => {
                setBatch(null);
                props.onSaved();
              }}
              onlyDue={localStorage.getItem(ONLY_DUE_KEY) === 'true'}
              onOnlyDueChange={(value) => localStorage.setItem(ONLY_DUE_KEY, String(value))}
              duePaymentIds={duePaymentIds}
            />
          </div>,
          document.body,
        )}
    </>
  );
}
