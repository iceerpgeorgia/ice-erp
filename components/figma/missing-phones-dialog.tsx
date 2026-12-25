'use client';

import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { lt } from '@/lib/i18n/client';

export type MissingPhoneItem = {
  counteragentRowId: number;
  name: string;
  entityName: string | null;
};

/** A phone number: digits, spaces, +, -, ( ), with at least 6 digits. */
export const isValidPhone = (value: string) => {
  const v = value.trim();
  return /^[+\d\s()-]+$/.test(v) && (v.match(/\d/g) || []).length >= 6;
};

/**
 * Asks for the phone numbers of natural-person counteragents (ფიზ. პირი, ინდ. მეწარმე, მცირე
 * მეწარმე…) that have none, before a payment is registered or a bank file (payment order) is made for them. Each number is
 * saved on its counteragent; closing the dialog without saving stops the payment or the bank file.
 */
export function MissingPhonesDialog({
  items,
  description,
  onDone,
}: {
  items: MissingPhoneItem[] | null;
  /** Why the number is asked for; the bank file text when left out. */
  description?: string;
  /** Called with the saved numbers by counteragent row id, or null when cancelled. */
  onDone: (saved: Map<number, string> | null) => void;
}) {
  const [values, setValues] = useState<Record<number, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (items) {
      setValues({});
      setError(null);
      setTouched(false);
    }
  }, [items]);

  if (!items) return null;

  const invalid = items.filter((item) => !isValidPhone(values[item.counteragentRowId] || ''));

  const save = async () => {
    setTouched(true);
    if (invalid.length > 0) return;
    setSaving(true);
    setError(null);
    const saved = new Map<number, string>();
    try {
      for (const item of items) {
        const phone = values[item.counteragentRowId].trim();
        const res = await fetch(`/api/counteragents?id=${item.counteragentRowId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone }),
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(`${item.name}: ${body?.error || res.status}`);
        }
        saved.set(item.counteragentRowId, phone);
      }
      onDone(saved);
    } catch (err) {
      setError(lt('Failed to save the phone number: {v0}', { v0: err instanceof Error ? err.message : String(err) }));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onDone(null)}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{lt('Phone number required')}</DialogTitle>
          <DialogDescription>
            {description ?? lt('These counteragents are natural persons or entrepreneurs and have no phone number. Enter it to make the bank file; it is saved on the counteragent.')}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          {items.map((item) => {
            const showError = touched && !isValidPhone(values[item.counteragentRowId] || '');
            return (
              <div key={item.counteragentRowId} className="space-y-1">
                <Label htmlFor={`phone-${item.counteragentRowId}`}>
                  {item.name}
                  {item.entityName ? <span className="text-muted-foreground"> ({item.entityName})</span> : null}
                </Label>
                <Input
                  id={`phone-${item.counteragentRowId}`}
                  type="tel"
                  inputMode="tel"
                  placeholder={lt('e.g. 555 12 34 56')}
                  value={values[item.counteragentRowId] || ''}
                  onChange={(e) => setValues((prev) => ({ ...prev, [item.counteragentRowId]: e.target.value }))}
                  aria-invalid={showError}
                  className={showError ? 'border-destructive' : ''}
                />
                {showError && <p className="text-xs text-destructive">{lt('Enter a phone number (at least 6 digits).')}</p>}
              </div>
            );
          })}
          {error && <p className="text-sm text-destructive">{error}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" disabled={saving} onClick={() => onDone(null)}>
              {lt('Cancel')}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {lt('Save and continue')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
