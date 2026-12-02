import { NextResponse } from 'next/server';
import { requireAuth, isAuthError } from '@/lib/auth-guard';
import { listForecasts } from '@/lib/forecasts/store';

export const dynamic = 'force-dynamic';

// GET: every project that has a forecast, with its totals (Forecasts list page).
export async function GET() {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  try {
    return NextResponse.json({ data: await listForecasts() });
  } catch (err: any) {
    console.error('[forecasts] GET error', err);
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}
