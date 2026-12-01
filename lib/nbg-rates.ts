import { Prisma } from '@prisma/client';
import { v4 as uuidv4 } from 'uuid';
import { prisma } from '@/lib/prisma';

// NBG (National Bank of Georgia) official rates -> nbg_exchange_rates.
//
// Always ask NBG for a specific date (?date=YYYY-MM-DD). Its "latest" address (no date) is not
// reliable: on 2026-11-30 it answered with 7 November's rates, and later with nothing, so the old
// job stored nothing new from 27 November on.
//
// Every calendar day up to today gets a row: the rate NBG gives for that date, i.e. the rate in
// force that day (for a Sunday, a Monday or a holiday NBG answers with the last published rate, e.g.
// ?date=Monday -> the Saturday rate). This keeps the table as it always was, one row per day, which
// the exact-date joins of bank transactions and parsing rules need. A future date (tomorrow) is
// stored only when NBG has published that exact date; otherwise it would be today's rate copied.

export const NBG_API_URL = 'https://nbg.gov.ge/gw/api/ct/monetarypolicy/currencies/en/json/';

const RATE_COLUMNS = {
  USD: 'usd_rate',
  EUR: 'eur_rate',
  CNY: 'cny_rate',
  GBP: 'gbp_rate',
  RUB: 'rub_rate',
  TRY: 'try_rate',
  AED: 'aed_rate',
  KZT: 'kzt_rate',
} as const;
type RateColumn = (typeof RATE_COLUMNS)[keyof typeof RATE_COLUMNS];
type Rates = Partial<Record<RateColumn, Prisma.Decimal>>;

/** Calendar date (YYYY-MM-DD) in Tbilisi, independent of the server's time zone. */
export function tbilisiDate(d: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tbilisi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

export function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function parseRates(currencies: any[]): Rates {
  const rates: Rates = {};
  for (const currency of currencies || []) {
    const code = String(currency?.code || '').toUpperCase() as keyof typeof RATE_COLUMNS;
    const column = RATE_COLUMNS[code];
    const quantity = Number(currency?.quantity || 1);
    const rate = Number(currency?.rate || 0);
    if (column && rate > 0 && quantity > 0) rates[column] = new Prisma.Decimal(rate / quantity);
  }
  return rates;
}

export type NbgDayResult =
  | { status: 'ok'; effectiveDate: string; rates: Rates }
  | { status: 'not_published'; effectiveDate: string | null } // NBG has no rate for this date (yet)
  | { status: 'error'; error: string };

/** NBG's rates for one date, with retries. Never throws. */
export async function fetchNbgRatesForDate(dateStr: string, attempts = 3): Promise<NbgDayResult> {
  let lastError = 'unknown error';
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const response = await fetch(`${NBG_API_URL}?date=${dateStr}`, {
        headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 (compatible; ICE-ERP rates job)' },
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
      });
      const body = await response.text();
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      if (!body.trim()) {
        // An empty answer is how NBG says "nothing for this date".
        return { status: 'not_published', effectiveDate: null };
      }
      if (body.trimStart().startsWith('<')) throw new Error('non-JSON answer');
      const data = JSON.parse(body);
      const day = Array.isArray(data) ? data[0] : data;
      const effectiveDate = String(day?.date || '').slice(0, 10) || null;
      // NBG's effective date can be earlier than the date asked for (weekend, holiday, Monday): that is
      // the rate in force on the date, accepted for dates up to today only. Later than asked = wrong.
      const inForce = effectiveDate != null && effectiveDate < dateStr && dateStr <= tbilisiDate();
      if (effectiveDate !== dateStr && !inForce) return { status: 'not_published', effectiveDate };
      const rates = parseRates(day?.currencies);
      if (!rates.usd_rate || !rates.eur_rate) throw new Error('USD or EUR missing in the answer');
      return { status: 'ok', effectiveDate, rates };
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      if (attempt < attempts) await sleep(3000 * attempt);
    }
  }
  return { status: 'error', error: lastError };
}

const isComplete = (row: Record<string, unknown> | null) =>
  Boolean(row) && Object.values(RATE_COLUMNS).every((c) => row![c] != null && Number(row![c]) > 0);

export type NbgSyncSummary = {
  checked: string[];
  stored: Array<{ date: string; usd: number | null; action: 'created' | 'updated' }>;
  notPublished: string[];
  errors: Array<{ date: string; error: string }>;
  latestStored: string | null;
};

/**
 * Makes sure every date from `lookbackDays` ago to tomorrow (Tbilisi) has NBG's rates: dates missing
 * or incomplete are fetched one by one by date. Today and tomorrow are always asked again, because
 * tomorrow's rate is published in the evening. One date failing never stops the others.
 */
export async function syncNbgRates(options: { lookbackDays?: number } = {}): Promise<NbgSyncSummary> {
  const lookbackDays = Math.max(1, Math.min(options.lookbackDays ?? 14, 60));
  const today = tbilisiDate();
  const from = addDays(today, -lookbackDays);
  const to = addDays(today, 1);

  const existing = await prisma.nbg_exchange_rates.findMany({
    where: { date: { gte: new Date(`${from}T00:00:00.000Z`), lte: new Date(`${to}T00:00:00.000Z`) } },
  });
  const byDate = new Map(existing.map((r) => [r.date.toISOString().slice(0, 10), r as unknown as Record<string, unknown>]));

  const summary: NbgSyncSummary = { checked: [], stored: [], notPublished: [], errors: [], latestStored: null };
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const row = byDate.get(d) ?? null;
    if (isComplete(row) && d !== today && d !== to) continue;
    // Be gentle: NBG drops connections (ECONNRESET) after a quick burst of requests.
    if (summary.checked.length > 0) await sleep(700);
    summary.checked.push(d);
    const result = await fetchNbgRatesForDate(d);
    if (result.status === 'not_published') {
      summary.notPublished.push(d);
      continue;
    }
    if (result.status === 'error') {
      summary.errors.push({ date: d, error: result.error });
      continue;
    }
    try {
      const date = new Date(`${d}T00:00:00.000Z`);
      await prisma.nbg_exchange_rates.upsert({
        where: { date },
        create: { uuid: uuidv4(), date, ...result.rates, updated_at: new Date() },
        update: { ...result.rates, updated_at: new Date() },
      });
      summary.stored.push({ date: d, usd: result.rates.usd_rate ? Number(result.rates.usd_rate) : null, action: row ? 'updated' : 'created' });
    } catch (error) {
      summary.errors.push({ date: d, error: error instanceof Error ? error.message : String(error) });
    }
  }

  const latest = await prisma.nbg_exchange_rates.findFirst({ orderBy: { date: 'desc' }, select: { date: true } });
  summary.latestStored = latest ? latest.date.toISOString().slice(0, 10) : null;
  return summary;
}
