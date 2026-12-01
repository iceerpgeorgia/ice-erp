import { NextResponse } from 'next/server';
import { requireAuth, isAuthError } from '@/lib/auth-guard';
import { syncNbgRates } from '@/lib/nbg-rates';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

// "Update rates now" (NBG Rates page, and the Payments Report when today's rate is missing): the same
// sync as the daily job (lib/nbg-rates.ts). Every missing date of the last two weeks plus today and
// tomorrow is asked for by its own date and stored only under NBG's effective date; rates are never
// copied to other days (weekends included). Before 2026-12-01 this route stored whatever NBG returned
// under today and copied it onto the coming weekend days.
export async function POST() {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  try {
    const summary = await syncNbgRates({ lookbackDays: 14 });
    return NextResponse.json({ success: summary.errors.length === 0, message: 'Rates updated', ...summary });
  } catch (error: any) {
    console.error('[exchange-rates/update] Error:', error);
    return NextResponse.json({ error: error?.message || 'Failed to update from NBG API' }, { status: 500 });
  }
}
