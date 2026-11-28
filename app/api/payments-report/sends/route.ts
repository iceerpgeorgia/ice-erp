import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, isAuthError } from '@/lib/auth-guard';
import { LIST_ADMIN_ROLES } from '@/lib/mailing-lists';
import { listReportSends } from '@/lib/payment-report-send';

export const dynamic = 'force-dynamic';

// GET ?paymentId=: the log of sent payment reports (newest 200), optionally only those containing a
// payment. Admins see every send; other users only the sends of a payment they ask about.
export async function GET(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  const paymentId = new URL(req.url).searchParams.get('paymentId');
  if (!paymentId && !LIST_ADMIN_ROLES.includes(String((auth.user as any).role))) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  try {
    return NextResponse.json({ data: await listReportSends(paymentId) });
  } catch (err: any) {
    console.error('[payments-report/sends] GET error', err);
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}
