import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, isAuthError } from '@/lib/auth-guard';
import { MAX_REPORT_PAYMENTS, loadReportRows, sendPaymentReport } from '@/lib/payment-report-send';
import { buildStatementsZip } from '@/lib/payment-statement-export';
import { getReportMailingList } from '@/lib/mailing-lists';

export const dynamic = 'force-dynamic';
// Building one statement per payment takes about a second each.
export const maxDuration = 300;

const NO_LIST_MESSAGE =
  'No mailing list is chosen for "Payments report". An admin chooses it on Admin → Mailing Lists → Automatic emails.';

// GET: the mailing list reports go to (the one chosen for the automatic email "Payments report").
export async function GET() {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  const list = await getReportMailingList();
  return NextResponse.json({ list, message: list ? null : NO_LIST_MESSAGE });
}

// POST { paymentIds, message?, maxDate? }: send the selected payments' report to the fixed
// "Payments report" mailing list (and the sender), one email per person, and log it.
export async function POST(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  const body = await req.json().catch(() => ({}));
  const paymentIds: string[] = Array.from(
    new Set<string>((Array.isArray(body?.paymentIds) ? body.paymentIds : []).map(String).filter(Boolean))
  );
  const message = typeof body?.message === 'string' && body.message.trim() ? body.message.trim().slice(0, 2000) : null;
  const maxDate = typeof body?.maxDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.maxDate) ? body.maxDate : null;
  if (paymentIds.length === 0) return NextResponse.json({ error: 'Select at least one payment' }, { status: 400 });
  if (paymentIds.length > MAX_REPORT_PAYMENTS) {
    return NextResponse.json({ error: `At most ${MAX_REPORT_PAYMENTS} payments per report` }, { status: 400 });
  }
  const list = await getReportMailingList();
  if (!list) return NextResponse.json({ error: NO_LIST_MESSAGE }, { status: 409 });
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
      listUuids: [list.uuid],
      rows,
      message,
      maxDate,
      statementsZip: statements.zip,
    });
    if (result.recipients.length === 0) {
      return NextResponse.json({ ...result, error: 'The mailing list has no members with an email' }, { status: 422 });
    }
    return NextResponse.json({ ...result, statementsMissing: statements.missing }, { status: 201 });
  } catch (err: any) {
    console.error('[payments-report/send] POST error', err);
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}
