import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, isAuthError } from '@/lib/auth-guard';
import { loadUndistributedPayments } from '@/lib/handovers/load-undistributed';

export const dynamic = 'force-dynamic';

/** GET ?projectUuid= → { payments: [{ paymentId, date, amount }] }: income not distributed to lifts yet. */
export async function GET(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  const projectUuid = req.nextUrl.searchParams.get('projectUuid') ?? '';
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(projectUuid)) {
    return NextResponse.json({ error: 'projectUuid is required' }, { status: 400 });
  }
  try {
    return NextResponse.json({ payments: await loadUndistributedPayments(projectUuid) });
  } catch (error) {
    console.error('[handovers/undistributed]', error);
    return NextResponse.json({ error: 'Undistributed payments could not be loaded' }, { status: 500 });
  }
}
