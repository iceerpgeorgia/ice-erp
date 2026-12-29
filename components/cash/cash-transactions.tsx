'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { ChevronDown, ChevronRight, HandCoins, Plus, Trash2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { appAlert, appConfirm } from '@/components/app-dialogs';
import type { BankTransaction } from '@/components/figma/bank-transactions-table';
import { lt } from '@/lib/i18n/client';
import { CashFormDialog, type CashTransactionRow } from './cash-form-dialog';
import { CashImportDialog } from './cash-import-dialog';
import { errorOf } from './use-cash-lookups';

const LedgerTable = dynamic(() => import('@/components/figma/bank-transactions-table'), {
  ssr: false,
  loading: () => <p className="p-12 text-center text-muted-foreground">{lt('Loading table component...')}</p>,
});

type Balance = { employee_uuid: string; employee: string; insider: string; currency: string; received: number; spent: number; balance: number };

const money = (n: number) => (Math.abs(n) < 0.005 ? 0 : n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const text = (v: unknown) => (v === null || v === undefined ? null : String(v));

const toRow = (r: any): CashTransactionRow => ({
  id: r.id,
  sourceTable: r.source_table,
  sourceId: r.source_id,
  uuid: r.uuid,
  accountUuid: r.bank_account_uuid,
  accountCurrencyUuid: r.account_currency_uuid,
  accountCurrencyCode: r.account_currency_code,
  accountCurrencyAmount: String(r.account_currency_amount),
  paymentUuid: null,
  counteragentUuid: r.counteragent_uuid,
  projectUuid: r.project_uuid,
  financialCodeUuid: r.financial_code_uuid,
  nominalCurrencyUuid: r.nominal_currency_uuid,
  nominalAmount: text(r.nominal_amount),
  date: r.transaction_date,
  correctionDate: r.correction_date,
  exchangeRate: text(r.exchange_rate),
  usdGelRate: r.usd_gel_rate,
  id1: r.dockey,
  id2: r.entriesid,
  recordUuid: r.raw_record_uuid,
  counteragentAccountNumber: null,
  description: r.description,
  comment: r.comment,
  processingCase: null,
  appliedRuleId: null,
  parsingLock: true,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  accountNumber: r.account_number,
  bankName: r.bank_name,
  counteragentName: r.counteragent_name,
  projectIndex: r.project_index,
  financialCode: r.financial_code,
  paymentId: r.payment_id,
  batchId: r.batch_id,
  nominalCurrencyCode: r.nominal_currency_code,
  isBankLinked: r.is_bank_linked,
  employeeUuid: r.employee_uuid,
  insiderUuid: r.insider_uuid,
});

export function CashTransactions() {
  const [rows, setRows] = useState<CashTransactionRow[] | null>(null);
  const [balances, setBalances] = useState<Balance[]>([]);
  const [showBalances, setShowBalances] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [form, setForm] = useState<{ row: CashTransactionRow | null } | null>(null);
  const [importing, setImporting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkPaymentId, setBulkPaymentId] = useState('');
  const [assigning, setAssigning] = useState(false);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const request = ++latest.current;
    try {
      const params = new URLSearchParams();
      if (from) params.set('fromDate', from);
      if (to) params.set('toDate', to);
      const res = await fetch(`/api/cash-transactions?${params}`, { cache: 'no-store' });
      if (request !== latest.current) return;
      if (!res.ok) {
        setError(await errorOf(res, lt('Error loading transactions')));
        return;
      }
      const body = await res.json();
      if (request !== latest.current) return;
      setRows(body.data.map(toRow));
      setBalances(body.balances);
      setError(null);
    } catch {
      if (request === latest.current) setError(lt('Error loading transactions'));
    }
  }, [from, to]);

  useEffect(() => {
    void load();
  }, [load]);

  const remove = async (row: CashTransactionRow) => {
    const question = row.isBankLinked
      ? lt('Delete this entry? The bank transaction stays, only its link to the employee is removed.')
      : lt('Delete this cash transaction?');
    if (!(await appConfirm(question, { destructive: true, confirmLabel: lt('Delete') }))) return;
    const res = await fetch(`/api/cash-transactions/${row.sourceId}`, { method: 'DELETE' }).catch(() => null);
    if (!res?.ok) {
      await appAlert(lt(res ? await errorOf(res, 'The cash transaction was not deleted') : 'The cash transaction was not deleted'));
      return;
    }
    await load();
  };

  const assign = async () => {
    setAssigning(true);
    try {
      const res = await fetch('/api/bank-transactions/bulk-bind', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: Array.from(selected), payment_uuid: bulkPaymentId.trim() || null }),
      });
      if (!res.ok) {
        await appAlert(lt(await errorOf(res, 'The payment ID was not assigned')));
        return;
      }
      const body = await res.json();
      const skipped = body.batchSkipped?.length ?? 0;
      setSelected(new Set());
      setBulkPaymentId('');
      await load();
      await appAlert(
        skipped > 0
          ? lt('Updated: {v0}. Skipped because they are split into batches: {v1}.', { v0: body.updatedCount, v1: skipped })
          : lt('Updated: {v0}.', { v0: body.updatedCount })
      );
    } catch {
      await appAlert(lt('The payment ID was not assigned'));
    } finally {
      setAssigning(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-4 rounded-lg bg-gray-50 p-4">
        <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
          {lt('From:')}
          <Input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className="w-40 bg-white" />
        </label>
        <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
          {lt('To:')}
          <Input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className="w-40 bg-white" />
        </label>
        {(from || to) && (
          <Button variant="outline" size="sm" onClick={() => { setFrom(''); setTo(''); }}>
            {lt('All dates')}
          </Button>
        )}
      </div>

      {balances.length > 0 && (
        <section className="rounded-lg border bg-white">
          <button
            type="button"
            className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm font-semibold"
            aria-expanded={showBalances}
            onClick={() => setShowBalances((v) => !v)}
          >
            {showBalances ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            {lt('Cash held by employees (all dates)')}
          </button>
          {showBalances && (
            <div className="max-h-56 overflow-auto border-t">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-gray-50 text-left">
                  <tr>
                    <th className="px-4 py-2 font-medium">{lt('Employee')}</th>
                    <th className="px-4 py-2 font-medium">{lt('Company')}</th>
                    <th className="px-4 py-2 font-medium">{lt('Currency')}</th>
                    <th className="px-4 py-2 text-right font-medium">{lt('Received')}</th>
                    <th className="px-4 py-2 text-right font-medium">{lt('Paid out')}</th>
                    <th className="px-4 py-2 text-right font-medium">{lt('Balance')}</th>
                  </tr>
                </thead>
                <tbody>
                  {balances.map((b) => (
                    <tr key={`${b.employee_uuid}|${b.insider}|${b.currency}`} className="border-t">
                      <td className="px-4 py-1.5">{b.employee}</td>
                      <td className="px-4 py-1.5">{b.insider}</td>
                      <td className="px-4 py-1.5">{b.currency}</td>
                      <td className="px-4 py-1.5 text-right tabular-nums">{money(b.received)}</td>
                      <td className="px-4 py-1.5 text-right tabular-nums">{money(b.spent)}</td>
                      <td className={`px-4 py-1.5 text-right font-semibold tabular-nums ${b.balance < -0.005 ? 'text-red-600' : ''}`}>{money(b.balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-blue-200 bg-blue-50 p-3">
          <span className="text-sm font-medium text-blue-800">{lt('Selected: {v0}', { v0: selected.size })}</span>
          <Input
            value={bulkPaymentId}
            onChange={(e) => setBulkPaymentId(e.target.value)}
            placeholder={lt('Payment ID (leave blank to clear)')}
            className="w-72 bg-white"
          />
          <Button size="sm" onClick={assign} disabled={assigning}>
            {assigning ? lt('Assigning…') : lt('Assign Payment ID')}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setSelected(new Set())}>
            {lt('Clear selection')}
          </Button>
        </div>
      )}

      {error && (
        <p role="alert" className="rounded border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">
          {lt(error)}
        </p>
      )}
      {rows === null ? (
        !error && <p className="p-12 text-center text-muted-foreground">{lt('Loading...')}</p>
      ) : (
        <LedgerTable
          ledger="cash"
          data={rows}
          filterStorageKey="cash-transactions-filters"
          selectionEnabled
          selectedIds={selected}
          onSelectionChange={setSelected}
          onTransactionUpdated={() => void load()}
          toolbarStart={
            <>
              <Button size="sm" onClick={() => setForm({ row: null })}>
                <Plus className="mr-2 h-4 w-4" />
                {lt('Add cash')}
              </Button>
              <Button size="sm" variant="outline" onClick={() => setImporting(true)}>
                <Upload className="mr-2 h-4 w-4" />
                {lt('Upload Excel')}
              </Button>
            </>
          }
          rowActions={(row: BankTransaction) => (
            <>
              <Button size="sm" variant="outline" className="h-7 w-7 p-0" title={lt('Edit cash details')} onClick={() => setForm({ row: row as CashTransactionRow })}>
                <HandCoins className="h-3 w-3" />
              </Button>
              <Button size="sm" variant="outline" className="h-7 w-7 p-0" title={lt('Delete')} onClick={() => void remove(row as CashTransactionRow)}>
                <Trash2 className="h-3 w-3" />
              </Button>
            </>
          )}
        />
      )}

      <CashFormDialog
        open={form !== null}
        row={form?.row ?? null}
        onClose={() => setForm(null)}
        onSaved={() => {
          setForm(null);
          void load();
        }}
      />
      <CashImportDialog
        open={importing}
        onClose={() => setImporting(false)}
        onSaved={(count) => {
          void load();
          void appAlert(lt('Saved: {v0}.', { v0: count }));
        }}
      />
    </div>
  );
}
