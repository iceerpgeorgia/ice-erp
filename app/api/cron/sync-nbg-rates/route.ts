import { NextRequest, NextResponse } from 'next/server';
import { syncNbgRates } from '@/lib/nbg-rates';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

// Manual / external trigger with the cron secret. Same logic as /api/cron/update-nbg-rates:
// every missing date of the last two weeks plus today and tomorrow, each asked for by date.
export async function GET(req: NextRequest) {
  const authHeader = req.headers.get('authorization');
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const summary = await syncNbgRates({ lookbackDays: 14 });
    console.log('[NBG Sync] done', JSON.stringify(summary));
    return NextResponse.json({ success: summary.errors.length === 0, ...summary });
  } catch (error: any) {
    console.error('[NBG Sync] error', error);
    return NextResponse.json({ success: false, error: error?.message || 'Failed to sync NBG rates' }, { status: 500 });
  }
}
