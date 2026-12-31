/**
 * @jest-environment node
 */
// The nightly BOG import must log every failure, empty last day and not-yet-booked transactions,
// in few enough lines that Vercel (256 lines per run) keeps them all.
import { NextRequest } from 'next/server';

const bogApiRequest = jest.fn();
const credentialInsiders = new Set(['ins']);
const processBOGGELDeconsolidated = jest.fn();

jest.mock('@/lib/projects/bundle-activity', () => ({
  syncBundlePaymentActivity: async () => ({ activated: 0, deactivated: 0 }),
}));
jest.mock('uuid', () => ({ v4: () => 'batch-id' })); // uuid ships ESM only, which this Jest setup does not load
jest.mock('@/lib/integrations/bog/client', () => ({
  bogApiRequest: (...args: unknown[]) => bogApiRequest(...args),
  getBogConfigStatus: () => ({}),
  hasBogCredentials: (insiderUuid?: string) => credentialInsiders.has(String(insiderUuid))
}));
jest.mock('@/lib/integrations/bog/statement-mapper', () => ({
  mapBogStatementPayloadToXml: (data: { count: number }) => ({ detailsCount: data.count, xmlContent: '<xml/>' }),
}));
jest.mock('@/lib/bank-import/import_bank_xml_data_deconsolidated', () => ({
  processBOGGELDeconsolidated: (...args: unknown[]) => processBOGGELDeconsolidated(...args),
  loadSharedDictionaries: async () => ({}),
}));

const tables: Record<string, unknown> = {
  banks: { uuid: 'bank-bog' },
  bank_accounts: [
    { uuid: 'acc-a', account_number: 'GE00BGA', currency_uuid: 'cur-gel', insider_uuid: 'ins' },
    { uuid: 'acc-b', account_number: 'GE00BGB', currency_uuid: 'cur-gel', insider_uuid: 'ins' },
    { uuid: 'acc-c', account_number: 'GE00BGC', currency_uuid: 'cur-gel', insider_uuid: 'no-creds' },
  ],
  currencies: [{ uuid: 'cur-gel', code: 'GEL' }],
};
jest.mock('@/lib/bank-import/db-utils', () => ({
  getSupabaseClient: () => ({
    from: (table: string) => {
      const result = { data: tables[table], error: null };
      const builder: any = {
        select: () => builder,
        eq: () => builder,
        in: () => builder,
        maybeSingle: async () => result,
        then: (resolve: (value: unknown) => void) => resolve(result),
      };
      return builder;
    },
  }),
}));

import { GET } from './route';

const importResult = (over: Record<string, unknown> = {}) => ({
  inStatement: 0,
  inserted: 0,
  duplicates: 0,
  noCompletionDate: 0,
  missingKeys: 0,
  invalidDates: 0,
  pendingCompleted: 0,
  canceledDeleted: 0,
  missingNbgRateDates: [],
  ...over,
});

const cronRequest = () => new NextRequest('http://localhost/api/cron/bog-import-last-3-days', { headers: { 'x-vercel-cron': '1' } });

describe('BOG nightly import logging', () => {
  let log: jest.SpyInstance;
  let warn: jest.SpyInstance;
  let error: jest.SpyInstance;
  const lines = (spy: jest.SpyInstance) => spy.mock.calls.map((c) => String(c[0]));

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-12-08T00:00:05Z'), advanceTimers: true });
    process.env.BOG_CRON_LOOKBACK_DAYS = '2';
    bogApiRequest.mockReset();
    processBOGGELDeconsolidated.mockReset();
    log = jest.spyOn(console, 'log').mockImplementation(() => {});
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    error = jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('logs each day in one line and every failure as an error', async () => {
    bogApiRequest.mockImplementation(async ({ path }: { path: string }) => {
      if (path === '/statement/GE00BGA/GEL/2026-12-06/2026-12-06') return { ok: true, data: { count: 3 }, correlationId: 'c1' };
      if (path === '/statement/GE00BGA/GEL/2026-12-07/2026-12-07') return { ok: true, data: { count: 0 }, correlationId: 'c2' };
      if (path === '/statement/GE00BGB/GEL/2026-12-06/2026-12-06') return { ok: false, status: 500, correlationId: 'c3' };
      return { ok: true, data: { count: 5 }, correlationId: 'c4' };
    });
    processBOGGELDeconsolidated
      .mockResolvedValueOnce(importResult({ inStatement: 3, inserted: 1, noCompletionDate: 2 }))
      .mockRejectedValueOnce(new Error('insert failed'));

    const res = await GET(cronRequest());
    const body = await res.json();

    expect(body.ok).toBe(false);
    expect(processBOGGELDeconsolidated.mock.calls[0][6]).toEqual({ quiet: true });
    expect(lines(log)).toContain('[CRON] BOG import start: days 2026-12-06 → 2026-12-07, 3 accounts');
    expect(lines(warn)).toEqual(
      expect.arrayContaining([
        '[CRON] GE00BGA GEL 2026-12-06: 3 in statement, 1 new, 0 already imported, 2 not booked yet (no EntryPDate)',
        '[CRON] ⚠️  GE00BGA GEL 2026-12-07: BOG statement is empty',
      ])
    );
    const errors = lines(error);
    expect(errors).toContain('[CRON] ❌ GE00BGB GEL 2026-12-06: BOG API 500 (correlationId=c3)');
    expect(errors).toContain('[CRON] ❌ GE00BGB GEL 2026-12-07: insert failed');
    const summary = errors.find((l) => l.startsWith('[CRON] SUMMARY '))!;
    expect(JSON.parse(summary.slice('[CRON] SUMMARY '.length))).toMatchObject({
      days: '2026-12-06→2026-12-07',
      inserted: 1,
      notBookedYet: ['GE00BGA GEL 2026-12-06 (2)'],
      emptyLastDay: ['GE00BGA GEL 2026-12-07'],
      skippedNoCredentials: ['GE00BGC GEL'],
      failures: ['GE00BGB: BOG API 500 on 2026-12-06 (correlationId=c3)', 'GE00BGB: insert failed on 2026-12-07'],
    });
  });

  it('skips accounts without credentials without calling BOG or counting a failure', async () => {
    bogApiRequest.mockResolvedValue({ ok: true, data: { count: 1 }, correlationId: 'c' });
    processBOGGELDeconsolidated.mockResolvedValue(importResult({ inStatement: 1, inserted: 1 }));

    const body = await (await GET(cronRequest())).json();

    expect(bogApiRequest.mock.calls.map((c) => c[0].path).some((p: string) => p.includes('GE00BGC'))).toBe(false);
    expect(bogApiRequest).toHaveBeenCalledTimes(4);
    expect(body.ok).toBe(true);
    expect(body.skippedNoCredentials).toEqual(['GE00BGC GEL']);
    expect(lines(log)).toContain('[CRON] ⏭️  GE00BGC GEL: skipped, no BOG API credentials for its company');
    expect(lines(error)).toEqual([]);
  });

  it('stops before the time limit and says which days were left', async () => {
    bogApiRequest.mockImplementation(async () => {
      jest.setSystemTime(Date.now() + 200_000); // each statement "takes" 200 s
      return { ok: true, data: { count: 1 }, correlationId: 'c' };
    });
    processBOGGELDeconsolidated.mockResolvedValue(importResult({ inStatement: 1, inserted: 1 }));

    const body = await (await GET(cronRequest())).json();

    expect(bogApiRequest).toHaveBeenCalledTimes(2);
    expect(body.ok).toBe(false);
    const timeLimit = lines(error).find((l) => l.includes('Time limit reached'));
    expect(timeLimit).toContain('2 account-days not imported');
    expect(timeLimit).toContain('GE00BGB GEL 2026-12-06; GE00BGB GEL 2026-12-07');
    expect(lines(error).some((l) => l.startsWith('[CRON] SUMMARY '))).toBe(true);
  });
});
