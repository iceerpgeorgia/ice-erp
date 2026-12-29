'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Combobox } from '@/components/ui/combobox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { BankTransaction } from '@/components/figma/bank-transactions-table';
import { lt } from '@/lib/i18n/client';
import { errorOf, personOptions, useCashLookups } from './use-cash-lookups';

export type CashTransactionRow = BankTransaction & { employeeUuid: string; insiderUuid: string };

type Direction = 'out' | 'in';
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Tbilisi' });

/** Adds a cash transaction, or edits the cash side of one (`row`); its payment is edited like a bank transaction's. */
export function CashFormDialog({
  open,
  row,
  onClose,
  onSaved,
}: {
  open: boolean;
  row: CashTransactionRow | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const lookups = useCashLookups(open);
  const [direction, setDirection] = useState<Direction>('out');
  const [date, setDate] = useState('');
  const [employeeUuid, setEmployeeUuid] = useState('');
  const [insiderUuid, setInsiderUuid] = useState('');
  const [amount, setAmount] = useState('');
  const [currencyUuid, setCurrencyUuid] = useState('');
  const [counteragentUuid, setCounteragentUuid] = useState('');
  const [paymentId, setPaymentId] = useState('');
  const [description, setDescription] = useState('');
  const [comment, setComment] = useState('');
  const [payments, setPayments] = useState<Array<{ value: string; label: string }>>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const value = Number(row?.accountCurrencyAmount ?? 0);
    setDirection(row && value > 0 ? 'in' : 'out');
    setDate(row?.date ?? today());
    setEmployeeUuid(row?.employeeUuid ?? '');
    setInsiderUuid(row?.insiderUuid ?? '');
    setAmount(row ? String(Math.abs(value)) : '');
    setCurrencyUuid(row?.accountCurrencyUuid ?? '');
    setCounteragentUuid(row?.counteragentUuid ?? '');
    setPaymentId('');
    setDescription(row?.description ?? '');
    setComment(row?.comment ?? '');
    setError(null);
  }, [open, row]);

  // A new entry starts in GEL.
  useEffect(() => {
    if (open && !row && lookups) setCurrencyUuid((c) => c || lookups.currencies[0]?.uuid || '');
  }, [open, row, lookups]);

  // Payments of the chosen counteragent in the chosen company.
  useEffect(() => {
    setPayments([]);
    setPaymentId('');
    if (!open || row || !insiderUuid || !counteragentUuid) return;
    let active = true;
    const params = new URLSearchParams({ counteragentUuid, bankAccountUuid: insiderUuid, includeSalary: 'true', projectionMonths: '0' });
    fetch(`/api/payment-id-options?${params}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => {
        if (!active || !Array.isArray(data)) return;
        setPayments(
          data.map((p: any) => ({
            value: p.paymentId,
            label: [p.paymentId, p.projectIndex, p.jobName, p.financialCodeValidation, p.currencyCode].filter(Boolean).join(' | '),
          }))
        );
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [open, row, insiderUuid, counteragentUuid]);

  const linked = Boolean(row?.isBankLinked);
  const ready = Boolean(date && employeeUuid && insiderUuid && amount.trim() && currencyUuid);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const typed = amount.trim().replace(/^[-+]/, '');
      const body: Record<string, unknown> = { employeeUuid, description, comment };
      if (!linked) {
        Object.assign(body, {
          date,
          insiderUuid,
          currencyUuid,
          counteragentUuid: counteragentUuid || null,
          amount: direction === 'out' ? `-${typed}` : typed,
        });
      }
      if (!row && paymentId) body.paymentId = paymentId;
      const res = await fetch(row ? `/api/cash-transactions/${row.sourceId}` : '/api/cash-transactions', {
        method: row ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setError(await errorOf(res, lt('The cash transaction was not saved')));
        return;
      }
      onSaved();
    } catch {
      setError(lt('The cash transaction was not saved'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !saving && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{row ? lt('Edit cash details') : lt('Add cash transaction')}</DialogTitle>
          <DialogDescription>
            {linked
              ? lt('This entry comes from a bank transaction: only the employee and the texts can be changed.')
              : row
                ? lt('To change the payment, use Edit transaction in the row.')
                : lt('Cash an employee paid out or received.')}
          </DialogDescription>
        </DialogHeader>
        {!lookups ? (
          <p className="py-8 text-center text-sm text-muted-foreground">{lt('Loading...')}</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2 flex gap-2" role="radiogroup" aria-label={lt('Direction')}>
              {(['out', 'in'] as const).map((d) => (
                <Button
                  key={d}
                  type="button"
                  size="sm"
                  role="radio"
                  aria-checked={direction === d}
                  variant={direction === d ? 'default' : 'outline'}
                  disabled={linked}
                  onClick={() => setDirection(d)}
                >
                  {d === 'out' ? lt('Paid out') : lt('Received')}
                </Button>
              ))}
            </div>
            <div className="space-y-1">
              <Label htmlFor="cash-date">{lt('Date')}</Label>
              <Input id="cash-date" type="date" value={date} max={today()} disabled={linked} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>{lt('Company')}</Label>
              <Combobox
                options={lookups.companies.map((c) => ({ value: c.uuid, label: c.name }))}
                value={insiderUuid}
                onValueChange={setInsiderUuid}
                disabled={linked}
                placeholder={lt('Choose a company')}
                searchPlaceholder={lt('Search...')}
                emptyText={lt('Nothing found')}
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label>{lt('Employee')}</Label>
              <Combobox
                options={personOptions(lookups.employees)}
                value={employeeUuid}
                onValueChange={setEmployeeUuid}
                placeholder={lt('Choose an employee')}
                searchPlaceholder={lt('Search...')}
                emptyText={lt('Nothing found')}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="cash-amount">{lt('Amount')}</Label>
              <Input id="cash-amount" inputMode="decimal" value={amount} disabled={linked} placeholder="0.00" onChange={(e) => setAmount(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>{lt('Currency')}</Label>
              <Combobox
                options={lookups.currencies.map((c) => ({ value: c.uuid, label: c.code }))}
                value={currencyUuid}
                onValueChange={setCurrencyUuid}
                disabled={linked}
                placeholder={lt('Choose a currency')}
                searchPlaceholder={lt('Search...')}
                emptyText={lt('Nothing found')}
              />
            </div>
            {!linked && (
              <div className="space-y-1 sm:col-span-2">
                <Label>{direction === 'out' ? lt('Paid to (counteragent)') : lt('Received from (counteragent)')}</Label>
                <Combobox
                  options={personOptions(lookups.counteragents)}
                  value={counteragentUuid}
                  onValueChange={setCounteragentUuid}
                  placeholder={lt('Optional')}
                  searchPlaceholder={lt('Search...')}
                  emptyText={lt('Nothing found')}
                />
              </div>
            )}
            {!row && (
              <div className="space-y-1 sm:col-span-2">
                <Label>{lt('Payment ID')}</Label>
                <Combobox
                  options={payments}
                  value={paymentId}
                  onValueChange={setPaymentId}
                  disabled={!insiderUuid || !counteragentUuid}
                  placeholder={!insiderUuid || !counteragentUuid ? lt('Choose the company and counteragent first') : lt('Optional, can be set later')}
                  searchPlaceholder={lt('Search...')}
                  emptyText={lt('Nothing found')}
                />
              </div>
            )}
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="cash-description">{lt('Description')}</Label>
              <Textarea id="cash-description" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="cash-comment">{lt('Comment')}</Label>
              <Input id="cash-comment" value={comment} onChange={(e) => setComment(e.target.value)} />
            </div>
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {lt(error)}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>
            {lt('Cancel')}
          </Button>
          <Button onClick={save} disabled={!ready || saving}>
            {saving ? lt('Saving...') : lt('Save')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
