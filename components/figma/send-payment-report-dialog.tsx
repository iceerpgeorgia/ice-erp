'use client';

import { useEffect, useState } from 'react';
import { Loader2, Mail } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import { Textarea } from '@/components/ui/textarea';

type ListOption = { uuid: string; name: string; description: string | null; memberCount?: number; members?: unknown[]; isActive?: boolean };
type SendResult = {
  id: number;
  status: 'sent' | 'partial' | 'failed';
  recipients: Array<{ email: string; name: string | null; status: 'sent' | 'failed'; error?: string }>;
};

// Payments Report "Send report": choose whole mailing lists and an optional message; the server
// computes the selected payments' figures itself, emails a table + .xlsx to every member and logs it.
export function SendPaymentReportDialog({
  open,
  onOpenChange,
  paymentIds,
  maxDate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  paymentIds: string[];
  maxDate: string | null;
}) {
  const [lists, setLists] = useState<ListOption[] | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SendResult | null>(null);

  useEffect(() => {
    if (!open) return;
    setChosen(new Set());
    setMessage('');
    setError(null);
    setResult(null);
    setLists(null);
    fetch('/api/mailing-lists')
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body?.error || 'Failed to load mailing lists');
        setLists((body.data as ListOption[]).filter((l) => l.isActive !== false));
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load mailing lists'));
  }, [open]);

  const memberCount = (l: ListOption) => l.memberCount ?? l.members?.length ?? 0;

  const send = async () => {
    setSending(true);
    setError(null);
    try {
      const res = await fetch('/api/payments-report/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paymentIds, listUuids: [...chosen], message: message.trim() || null, maxDate }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error || 'Failed to send the report');
      setResult(body as SendResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send the report');
    } finally {
      setSending(false);
    }
  };

  const sentCount = result?.recipients.filter((r) => r.status === 'sent').length ?? 0;

  return (
    <Dialog open={open} onOpenChange={(next) => !sending && onOpenChange(next)}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Send payments report</DialogTitle>
          <DialogDescription>
            {paymentIds.length} selected payment{paymentIds.length === 1 ? '' : 's'}
            {maxDate ? `, figures up to ${maxDate}` : ''}. Each member gets the table in the email and as an Excel file.
          </DialogDescription>
        </DialogHeader>

        {result ? (
          <div className="space-y-3 text-sm">
            <p className={result.status === 'sent' ? 'text-green-700' : result.status === 'partial' ? 'text-amber-700' : 'text-destructive'}>
              {result.status === 'failed'
                ? 'The report could not be sent to anyone.'
                : `Sent to ${sentCount} of ${result.recipients.length} recipients.`}{' '}
              It is logged as #{result.id} on Admin → Mailing Lists → Sent reports.
            </p>
            <ul className="max-h-48 space-y-0.5 overflow-auto">
              {result.recipients.map((r) => (
                <li key={r.email}>
                  {r.status === 'sent' ? '✓' : '✗'} {r.name ? `${r.name} <${r.email}>` : r.email}
                  {r.error && <span className="text-xs text-destructive"> — {r.error}</span>}
                </li>
              ))}
            </ul>
            <div className="flex justify-end">
              <Button onClick={() => onOpenChange(false)}>Close</Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <div className="mb-1 text-sm font-medium">Mailing lists</div>
              {!lists ? (
                <div className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
                  {error ? null : <Loader2 className="h-4 w-4 animate-spin" />} {error ? '' : 'Loading lists…'}
                </div>
              ) : lists.length === 0 ? (
                <p className="text-sm text-muted-foreground">No mailing lists yet. An admin creates them on Admin → Mailing Lists.</p>
              ) : (
                <div className="max-h-56 overflow-auto rounded border">
                  {lists.map((list) => (
                    <label key={list.uuid} className="flex cursor-pointer items-start gap-2 border-b px-3 py-2 text-sm last:border-b-0 hover:bg-accent">
                      <Checkbox
                        className="mt-0.5"
                        checked={chosen.has(list.uuid)}
                        disabled={memberCount(list) === 0}
                        onCheckedChange={(v) => {
                          const next = new Set(chosen);
                          if (v) next.add(list.uuid);
                          else next.delete(list.uuid);
                          setChosen(next);
                        }}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="font-medium">{list.name}</span>{' '}
                        <span className="text-xs text-muted-foreground">({memberCount(list)} members)</span>
                        {list.description && <span className="block truncate text-xs text-muted-foreground">{list.description}</span>}
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>
            <label className="block text-sm">
              <span className="mb-1 block font-medium">Message (optional)</span>
              <Textarea rows={3} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Shown above the table in the email" />
            </label>
            {error && <div className="rounded border border-destructive/40 bg-destructive/10 p-2 text-sm text-destructive">{error}</div>}
            <div className="flex justify-end gap-2">
              <Button variant="outline" disabled={sending} onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button disabled={sending || chosen.size === 0 || paymentIds.length === 0} onClick={() => void send()}>
                {sending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Mail className="mr-2 h-4 w-4" />}
                {sending ? 'Sending…' : 'Send'}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
