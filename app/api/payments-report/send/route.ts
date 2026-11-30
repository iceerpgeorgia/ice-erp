import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, isAuthError } from '@/lib/auth-guard';
import { MAX_REPORT_PAYMENTS, loadReportRows, sendPaymentReport } from '@/lib/payment-report-send';
import { buildStatementsZip } from '@/lib/payment-statement-export';

export const dynamic = 'force-dynamic';
// Building one statement per payment takes about a second each.
export const maxDuration = 300;

// POST { paymentIds, listUuids, message?, maxDate? }: send the selected payments' report to whole
// mailing lists (table in the email + .xlsx), one email per member, and log it.
export async function POST(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  const body = await req.json().catch(() => ({}));
  const paymentIds: string[] = Array.from(
    new Set<string>((Array.isArray(body?.paymentIds) ? body.paymentIds : []).map(String).filter(Boolean))
  );
  const listUuids: string[] = Array.isArray(body?.listUuids) ? body.listUuids.map(String) : [];
  const message = typeof body?.message === 'string' && body.message.trim() ? body.message.trim().slice(0, 2000) : null;
  const maxDate = typeof body?.maxDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.maxDate) ? body.maxDate : null;
  if (paymentIds.length === 0) return NextResponse.json({ error: 'Select at least one payment' }, { status: 400 });
  if (paymentIds.length > MAX_REPORT_PAYMENTS) {
    return NextResponse.json({ error: `At most ${MAX_REPORT_PAYMENTS} payments per report` }, { status: 400 });
  }
  if (listUuids.length === 0) return NextResponse.json({ error: 'Choose at least one mailing list' }, { status: 400 });
  try {
    const rows = await loadReportRows(req, paymentIds, maxDate);
    if (rows.length === 0) return NextResponse.json({ error: 'None of the selected payments were found' }, { status: 404 });
    const statements = await buildStatementsZip(req, rows.map((r) => r.paymentId));
    if (statements.included === 0) {
      return NextResponse.json({ error: 'The payment statements could not be built' }, { status: 500 });
    }
    const user = auth.user as { id?: string; email?: string | null; name?: string | null };
    const result = await sendPaymentReport({
      sender: { id: user.id ?? null, email: user.email ?? null, name: user.name ?? null },
      listUuids,
      rows,
      message,
      maxDate,
      statementsZip: statements.zip,
    });
    if (result.recipients.length === 0) {
      return NextResponse.json({ ...result, error: 'The chosen lists have no members with an email' }, { status: 422 });
    }
    return NextResponse.json({ ...result, statementsMissing: statements.missing }, { status: 201 });
  } catch (err: any) {
    console.error('[payments-report/send] POST error', err);
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}
