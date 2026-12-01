import { NextRequest, NextResponse } from 'next/server';
import { syncNbgRates, tbilisiDate } from '@/lib/nbg-rates';

// Force dynamic rendering for cron endpoint
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

// Vercel Cron (vercel.json): stores NBG's official rates for every date of the last two weeks that
// is missing, plus today and tomorrow (Tbilisi), each asked for by its own date (lib/nbg-rates.ts).
// Runs twice a day so that tomorrow's rate, published by NBG in the evening, is in before morning.
export async function GET(req: NextRequest) {
  const authHeader = req.headers.get('authorization');
  const vercelCronHeader = req.headers.get('x-vercel-cron');
  const userAgent = req.headers.get('user-agent') || '';
  const isAuthorized =
    Boolean(vercelCronHeader) ||
    userAgent.includes('vercel-cron') ||
    (Boolean(process.env.CRON_SECRET) && authHeader === `Bearer ${process.env.CRON_SECRET}`);
  if (!isAuthorized) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const summary = await syncNbgRates({ lookbackDays: 14 });
    const today = tbilisiDate();
    const todayMissing = summary.latestStored == null || summary.latestStored < today;
    const log = { today, ...summary };
    // Warnings, not errors: a date NBG has not published yet is normal. Only a missing rate for
    // today after the run, or dates that failed every retry, are reported as errors.
    if (summary.errors.length > 0 || todayMissing) {
      console.error('[CRON] NBG rates: problems', JSON.stringify(log));
    } else {
      console.log('[CRON] NBG rates: done', JSON.stringify(log));
    }
    return NextResponse.json({ success: summary.errors.length === 0, ...log });
  } catch (error: any) {
    console.error('[CRON] NBG rates update error', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to update NBG rates', timestamp: new Date().toISOString() },
      { status: 500 }
    );
  }
}
