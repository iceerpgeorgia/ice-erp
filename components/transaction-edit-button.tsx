'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import { Edit2, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { appAlert } from '@/components/app-dialogs';
import { lt } from '@/lib/i18n/client';
import type { BankTransaction } from '@/components/figma/bank-transactions-table';

const BankTransactionsTable = dynamic(
  () => import('@/components/figma/bank-transactions-table').then((m) => m.BankTransactionsTable),
  { ssr: false },
);

type Props = {
  rawRecordUuid: string;
  /** The part of a split to open; empty for a transaction that is not split. */
  batchPartitionUuid?: string | null;
  disabled?: boolean;
  /** Called when the window closes after something was saved in it. */
  onChanged: () => void;
};

const toTransaction = (row: any): BankTransaction => ({
  id: Number(row.id),
  uuid: row.uuid,
  accountUuid: row.bank_account_uuid || '',
  accountCurrencyUuid: row.account_currency_uuid || '',
  accountCurrencyCode: row.account_currency_code ?? null,
  accountCurrencyAmount: row.account_currency_amount ?? null,
  paymentUuid: row.payment_uuid ?? null,
  counteragentUuid: row.counteragent_uuid ?? null,
  projectUuid: row.project_uuid ?? null,
  financialCodeUuid: row.financial_code_uuid ?? null,
  nominalCurrencyUuid: row.nominal_currency_uuid ?? null,
  nominalAmount: row.nominal_amount ?? null,
  date: row.transaction_date || '',
  correctionDate: row.correction_date ?? null,
  exchangeRate: row.exchange_rate ?? null,
  nominalExchangeRate: row.nominal_exchange_rate ?? null,
  usdGelRate: row.usd_gel_rate ?? null,
  id1: row.id1 || row.dockey || null,
  id2: row.id2 || row.entriesid || null,
  batchId: row.batch_id ?? null,
  recordUuid: row.raw_record_uuid || '',
  counteragentAccountNumber: row.counteragent_account_number ? String(row.counteragent_account_number) : null,
  description: row.description ?? null,
  comment: row.comment ?? null,
  processingCase: row.processing_case ?? null,
  appliedRuleId: row.applied_rule_id ?? null,
  parsingLock: row.parsing_lock ?? false,
  createdAt: row.created_at || '',
  updatedAt: row.updated_at || '',
  isBalanceRecord: false,
  accountNumber: row.account_number ?? null,
  bankName: row.bank_name ?? null,
  counteragentName: row.counteragent_name ?? null,
  projectIndex: row.project_index ?? null,
  financialCode: row.financial_code ?? null,
  paymentId: row.payment_id ?? null,
  paymentIdRaw: row.payment_id_raw ?? null,
  nominalCurrencyCode: row.nominal_currency_code ?? null,
  sourceTable: row.source_table ?? null,
  sourceId: row.source_id ?? null,
});

/** Opens the edit window of a bank (or cash) transaction, the same one as on Bank Transactions. */
export function TransactionEditButton({ rawRecordUuid, batchPartitionUuid, disabled, onChanged }: Props) {
  const [loading, setLoading] = useState(false);
  const [transaction, setTransaction] = useState<BankTransaction | null>(null);

  const open = async () => {
    setLoading(true);
    try {
      const response = await fetch(`/api/bank-transactions?recordUuid=${encodeURIComponent(rawRecordUuid)}`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const result = await response.json();
      const rows: any[] = Array.isArray(result) ? result : Array.isArray(result?.data) ? result.data : [];
      // Every part of a split has the same bank transaction: open the part that was clicked
      const row = rows.find(
        (r) =>
          r.raw_record_uuid === rawRecordUuid &&
          (r.batch_partition_uuid ?? null) === (batchPartitionUuid ?? null),
      );
      if (!row) {
        void appAlert(lt('This split was changed meanwhile. Reload the page.'));
        return;
      }
      setTransaction(toTransaction(row));
    } catch (error) {
      console.error('Failed to load transaction:', error);
      void appAlert(lt('Failed to fetch bank transaction'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => void open()}
        disabled={disabled || loading}
        title={lt('Edit transaction')}
        aria-label={lt('Edit transaction')}
      >
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Edit2 className="h-4 w-4" />}
      </Button>
      {transaction && (
        <BankTransactionsTable
          data={[transaction]}
          renderMode="dialog-only"
          autoEditId={transaction.id}
          onDialogClose={(changed) => {
            setTransaction(null);
            if (changed) onChanged();
          }}
        />
      )}
    </>
  );
}
