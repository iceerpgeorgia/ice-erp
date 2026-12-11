'use client';

import { useEffect, useState } from 'react';
import { Loader2, Mail } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';
import { Button } from './ui/button';
import { Textarea } from '@/components/ui/textarea';
import { lt, plS } from '@/lib/i18n/client';

type ReportList = { uuid: string; name: string; memberCount: number; members: Array<{ email: string; name: string | null }> };
type SendResult = {
  id: number;
  status: 'sent' | 'partial' | 'failed';
  recipients: Array<{ email: string; name: string | null; status: 'sent' | 'failed'; error?: string }>;
};

// Payments Report "Send report": goes to the fixed mailing list chosen for "Payments report" on
// Admin -> Mailing Lists (and to the sender); the user only adds an optional message. The server
// computes the selected payments' figures itself, emails every member and logs the send.
export function SendPaymentReportDialog({
  open,
  onOpenChange,
  paymentIds,
  maxDate,
  onSent,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  paymentIds: string[];
  maxDate: string | null;
  /** Called with the payments of the report once it reached at least one recipient. */
  onSent?: (paymentIds: string[]) => void;
}) {
  const [list, setList] = useState<ReportList | null>(null);
  const [listLoading, setListLoading] = useState(false);
  const [noListMessage, setNoListMessage] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SendResult | null>(null);
  // The payments as they were when the dialog opened: the page unticks them after a send.
  const [reportIds, setReportIds] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    setReportIds(paymentIds);
    setMessage('');
    setError(null);
    setResult(null);
    setList(null);
    setNoListMessage(null);
    setListLoading(true);
    fetch('/api/payments-report/send')
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body?.error || 'Failed to load the mailing list');
        setList(body.list ?? null);
        setNoListMessage(body.list ? null : body.message || 'No mailing list is chosen for payments reports.');
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load the mailing list'))
      .finally(() => setListLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the payments are taken once, when the dialog opens
  }, [open]);

  const send = async () => {
    setSending(true);
    setError(null);
    try {
      const res = await fetch('/api/payments-report/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paymentIds: reportIds, message: message.trim() || null, maxDate }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error || 'Failed to send the report');
      setResult(body as SendResult);
      if ((body as SendResult).status !== 'failed') onSent?.(reportIds);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send the report');
    } finally {
      setSending(false);
    }
  };

  const sentCount = result?.recipients.filter((r) => r.status === 'sent').length ?? 0;

  return (
    <Dialog open={open} onOpenChange={(next) => !sending && onOpenChange(next)}>
      <DialogContent className="max-w-lg min-w-0 overflow-hidden">
        <DialogHeader>
          <DialogTitle>{lt('Send payments report')}</DialogTitle>
          <DialogDescription>
            {reportIds.length}{' '}{lt('selected payment')}{reportIds.length === 1 ? '' : plS()}
            {maxDate ? lt(', figures up to {v0}', { v0: maxDate }) : ''}{lt('. Every member of the list and you get the table in the email and the payment statements as a zip.')}
          </DialogDescription>
        </DialogHeader>

        {result ? (
          <div className="space-y-3 text-sm">
            <p className={result.status === 'sent' ? 'text-green-700' : result.status === 'partial' ? 'text-amber-700' : 'text-destructive'}>
              {result.status === 'failed'
                ? lt('The report could not be sent to anyone.')
                : lt('Sent to {v0} of {v1} recipients.', { v0: sentCount, v1: result.recipients.length })}{' '}
              {lt('It is logged as #')}{result.id}{' '}{lt('on Admin → Mailing Lists → Sent reports.')}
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
              <Button onClick={() => onOpenChange(false)}>{lt('Close')}</Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded border px-3 py-2 text-sm">
              <span className="font-medium">{lt('To:')}{' '}</span>
              {listLoading ? (
                <span className="inline-flex items-center gap-1 text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />{' '}{lt('Loading…')}
                </span>
              ) : list ? (
                <>
                  <span>
                    {lt('mailing list')}{' '}<span className="font-medium">{list.name}</span>{' '}
                    <span className="text-xs text-muted-foreground">
                      ({list.memberCount}{' '}{lt('member')}{list.memberCount === 1 ? '' : plS()}{lt('), and you')}
                    </span>
                  </span>
                  {list.members.length === 0 ? (
                    <p className="mt-1 text-xs text-destructive">The list has no members with an email; only you will get the report.</p>
                  ) : (
                    <ul className="mt-2 max-h-40 space-y-0.5 overflow-auto">
                      {list.members.map((m) => (
                        <li key={m.email} className="break-words">
                          {m.name ? (
                            <>
                              {m.name} <span className="text-xs text-muted-foreground">&lt;{m.email}&gt;</span>
                            </>
                          ) : (
                            m.email
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              ) : (
                <span className="text-destructive">{noListMessage || '—'}</span>
              )}
            </div>
            <label className="block text-sm">
              <span className="mb-1 block font-medium">{lt('Message (optional)')}</span>
              <Textarea rows={3} value={message} onChange={(e) => setMessage(e.target.value)} placeholder={lt('Shown above the table in the email')} />
            </label>
            {error && <div className="rounded border border-destructive/40 bg-destructive/10 p-2 text-sm text-destructive">{error}</div>}
            <div className="flex justify-end gap-2">
              <Button variant="outline" disabled={sending} onClick={() => onOpenChange(false)}>
                {lt('Cancel')}
              </Button>
              <Button disabled={sending || listLoading || !list || reportIds.length === 0} onClick={() => void send()}>
                {sending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Mail className="mr-2 h-4 w-4" />}
                {sending ? lt('Sending…') : lt('Send')}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
