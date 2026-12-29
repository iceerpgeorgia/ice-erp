'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Combobox } from '@/components/ui/combobox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import type { BankTransaction } from '@/components/figma/bank-transactions-table';
import { lt } from '@/lib/i18n/client';
import { errorOf, personOptions, useCashLookups } from './use-cash-lookups';

export type BankLink = { id: number; bank_uuid: string; employee: string };

/** Marks a bank transaction as cash given to (or returned by) an employee, or takes the mark off. */
export function CashLinkDialog({
  row,
  link,
  onClose,
  onChanged,
}: {
  row: BankTransaction | null;
  link: BankLink | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const lookups = useCashLookups(Boolean(row) && !link);
  const [employeeUuid, setEmployeeUuid] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setEmployeeUuid('');
    setError(null);
  }, [row]);

  const amount = Number(row?.accountCurrencyAmount ?? 0);
  const given = amount < 0;

  const send = async () => {
    if (!row) return;
    setBusy(true);
    setError(null);
    try {
      const res = link
        ? await fetch(`/api/cash-transactions/${link.id}`, { method: 'DELETE' })
        : await fetch('/api/cash-transactions/bank-link', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sourceTable: row.sourceTable, uuid: row.uuid, employeeUuid }),
          });
      if (!res.ok) {
        setError(await errorOf(res, lt('The change was not saved')));
        return;
      }
      onChanged();
      onClose();
    } catch {
      setError(lt('The change was not saved'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={Boolean(row)} onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{given ? lt('Cash given to an employee') : lt('Cash returned by an employee')}</DialogTitle>
          <DialogDescription>
            {link
              ? lt('This bank transaction is in the cash of {v0}.', { v0: link.employee })
              : given
                ? lt("The amount is added to the employee's cash. The bank transaction itself does not change.")
                : lt("The amount is taken off the employee's cash. The bank transaction itself does not change.")}
          </DialogDescription>
        </DialogHeader>
        <p className="text-sm">
          <span className="font-medium">{Math.abs(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          {row?.description && <span className="text-muted-foreground"> · {row.description}</span>}
        </p>
        {!link && (
          <div className="space-y-1">
            <Label>{lt('Employee')}</Label>
            <Combobox
              options={lookups ? personOptions(lookups.employees) : []}
              value={employeeUuid}
              onValueChange={setEmployeeUuid}
              disabled={!lookups}
              placeholder={lookups ? lt('Choose an employee') : lt('Loading...')}
              searchPlaceholder={lt('Search...')}
              emptyText={lt('Nothing found')}
            />
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {lt(error)}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            {lt('Cancel')}
          </Button>
          <Button variant={link ? 'destructive' : 'default'} onClick={send} disabled={busy || (!link && !employeeUuid)}>
            {link ? lt('Remove from cash') : lt('Save')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
