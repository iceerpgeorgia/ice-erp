import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, isAuthError } from '@/lib/auth-guard';
import { LIST_ADMIN_ROLES } from '@/lib/mailing-lists';
import { getReportSendForUser, listReportSends } from '@/lib/payment-report-send';
import { listBankExportsByReport } from '@/lib/bank-export-send';

export const dynamic = 'force-dynamic';

// GET ?id=N: one sent report (used by the email link to open its payments in the Payments Report);
// allowed for admins, the sender and its recipients.
// GET ?paymentId=: the sends that contained one payment. GET without parameters: the whole log
// (newest 200), admins only.
export async function GET(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  const params = new URL(req.url).searchParams;
  const user = auth.user as { id?: string; email?: string | null; role?: string | null };
  try {
    const idParam = params.get('id');
    if (idParam !== null) {
      const id = Number(idParam);
      if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'Invalid report number' }, { status: 400 });
      const send = await getReportSendForUser(id, user, LIST_ADMIN_ROLES);
      if (!send) return NextResponse.json({ error: 'Report not found, or it was not sent to you' }, { status: 404 });
      return NextResponse.json({ data: send });
    }
    const paymentId = params.get('paymentId');
    if (!paymentId && !LIST_ADMIN_ROLES.includes(String(user.role))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    const sends = await listReportSends(paymentId);
    // Bank files sent after confirming each report's payments.
    const bankExports = await listBankExportsByReport(sends.map((s) => s.id));
    return NextResponse.json({
      data: sends.map((s) => ({ ...s, bankExports: bankExports.filter((b) => b.reportId === s.id) })),
    });
  } catch (err: any) {
    console.error('[payments-report/sends] GET error', err);
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}
