import { syncBundlePaymentActivity } from '@/lib/projects/bundle-activity';
import { NextRequest, NextResponse } from 'next/server';
import { v4 as uuidv4 } from 'uuid';
import { bogApiRequest, getBogConfigStatus, hasBogCredentials } from '@/lib/integrations/bog/client';
import { mapBogStatementPayloadToXml } from '@/lib/integrations/bog/statement-mapper';
import { processBOGGELDeconsolidated, loadSharedDictionaries, type BogImportResult } from '@/lib/bank-import/import_bank_xml_data_deconsolidated';
import { getSupabaseClient } from '@/lib/bank-import/db-utils';

export const dynamic = 'force-dynamic';
// BOG cron import can process multiple accounts/days; allow extended runtime on Vercel.
export const maxDuration = 300;
// Stop starting new statements this long before Vercel kills the function, so the run can still
// log what it did and what it skipped (a killed function logs nothing).
const TIME_BUDGET_MS = (maxDuration - 40) * 1000;

// Logging (2026-12-08): Vercel keeps only the first 256 log lines of a run, and the import library
// printed ~40 per day, so the end of the run (and any failure) never reached the logs. The library
// now runs quiet; this job writes one line per account and day, every failure as console.error,
// and a one-line [CRON] SUMMARY at the end.
const errText = (error: any) =>
  String(error?.message || error?.details || error?.hint || (typeof error === 'string' ? error : JSON.stringify(error)) || 'Unknown error').slice(0, 500);

type BogAccount = {
  uuid: string;
  account_number: string;
  currency_uuid: string;
  insider_uuid: string | null;
};

function getTbilisiYmd(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tbilisi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;

  if (!year || !month || !day) {
    throw new Error('Failed to derive Tbilisi date parts');
  }

  return `${year}-${month}-${day}`;
}

function getLastThreeDaysRangeInTbilisi() {
  const includeToday = String(process.env.BOG_CRON_INCLUDE_TODAY || '').trim() === '1';
  // Default to 3 days to match route intent and keep cron runtime predictable.
  const rawLookback = Number(process.env.BOG_CRON_LOOKBACK_DAYS || 3);
  const lookbackDays = Number.isFinite(rawLookback) ? Math.max(1, Math.floor(rawLookback)) : 3;

  const todayYmd = getTbilisiYmd(new Date());
  const end = new Date(`${todayYmd}T00:00:00Z`);
  if (!includeToday) {
    end.setUTCDate(end.getUTCDate() - 1);
  }

  const endYmd = end.toISOString().slice(0, 10);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - (lookbackDays - 1));
  const startYmd = start.toISOString().slice(0, 10);

  return { startYmd, endYmd };
}

function parseCredentialsMapInsiders(): string[] {
  const raw = process.env.BOG_CREDENTIALS_MAP;
  if (!raw) return [];

  const normalized = raw.trim().replace(/^['"]|['"]$/g, '');
  let parsed: unknown;
  try {
    parsed = JSON.parse(normalized);
  } catch {
    try {
      parsed = JSON.parse(normalized.replace(/\\"/g, '"'));
    } catch {
      return [];
    }
  }

  if (!Array.isArray(parsed)) return [];

  return parsed
    .map((entry) => {
      if (!entry || typeof entry !== 'object') return '';
      const row = entry as Record<string, unknown>;
      return String(row.insiderUuid || row.INSIDER_UUID || '').trim();
    })
    .filter((value) => value.length > 0);
}

function parseAllowedAccountUuids(): Set<string> | null {
  const raw = String(process.env.BOG_CRON_ACCOUNT_UUIDS || '').trim();
  if (!raw) return null;

  const values = raw
    .split(',')
    .map((value) => value.trim())
    .filter((value) => value.length > 0);

  return values.length > 0 ? new Set(values) : null;
}

function* iterateDays(startYmd: string, endYmd: string): Generator<string> {
  const start = new Date(`${startYmd}T00:00:00Z`);
  const end = new Date(`${endYmd}T00:00:00Z`);

  for (let day = new Date(start); day <= end; day.setUTCDate(day.getUTCDate() + 1)) {
    yield day.toISOString().slice(0, 10);
  }
}

export async function GET(req: NextRequest) {
  const runStartedAt = Date.now();
  const elapsedS = () => Math.round((Date.now() - runStartedAt) / 1000);
  try {
    const authHeader = req.headers.get('authorization');
    const vercelCronHeader = req.headers.get('x-vercel-cron');
    const vercelInfraHeader = req.headers.get('x-vercel-id');
    const userAgent = req.headers.get('user-agent') || '';
    const cronSecret = String(process.env.CRON_SECRET || '').trim();

    const hasValidSecret = Boolean(cronSecret) && authHeader === `Bearer ${cronSecret}`;
    const hasVercelCronHeader = vercelCronHeader !== null;
    const hasVercelInfraSignals = Boolean(vercelInfraHeader) && /vercel|cron/i.test(userAgent);
    const isAuthorized = hasVercelCronHeader || hasVercelInfraSignals || hasValidSecret;

    if (!isAuthorized) {
      console.warn('[CRON] BOG import: unauthorized request refused');
      return NextResponse.json(
        {
          ok: false,
          error: 'Unauthorized',
          hints: {
            hasVercelCronHeader,
            hasVercelInfraHeader: Boolean(vercelInfraHeader),
            userAgentSample: userAgent.slice(0, 120),
            hasAuthorizationHeader: Boolean(authHeader),
            hasCronSecretConfigured: Boolean(cronSecret),
          },
        },
        { status: 401 }
      );
    }

    const supabase = getSupabaseClient();
    const insiderCandidates = parseCredentialsMapInsiders();
    const defaultInsiderUuid = insiderCandidates.length === 1 ? insiderCandidates[0] : null;
    const allowedAccounts = parseAllowedAccountUuids();
    const { startYmd, endYmd } = getLastThreeDaysRangeInTbilisi();

    const { data: bogBank, error: bankError } = await supabase
      .from('banks')
      .select('uuid')
      .eq('bank_name', 'BOG')
      .maybeSingle();

    if (bankError) {
      throw new Error(`Failed to resolve BOG bank UUID: ${bankError.message}`);
    }

    if (!bogBank?.uuid) {
      console.error('[CRON] BOG import: no bank named BOG in banks; nothing imported');
      return NextResponse.json({ ok: true, message: 'No BOG bank configured', processed: 0 });
    }

    const { data: accounts, error: accountsError } = await supabase
      .from('bank_accounts')
      .select('uuid, account_number, currency_uuid, insider_uuid')
      .eq('bank_uuid', bogBank.uuid);

    if (accountsError) {
      throw new Error(`Failed to load BOG bank accounts: ${accountsError.message}`);
    }

    const allBogAccounts = ((accounts || []) as BogAccount[])
      .filter((acc) => String(acc.account_number || '').trim().length > 0)
      .filter((acc) => true);

    let filterIgnored = false;
    let bogAccounts = allBogAccounts.filter((acc) => (allowedAccounts ? allowedAccounts.has(acc.uuid) : true));
    if (allowedAccounts && bogAccounts.length === 0 && allBogAccounts.length > 0) {
      // Prevent silent total skip when env filter becomes stale.
      filterIgnored = true;
      bogAccounts = allBogAccounts;
    }

    if (filterIgnored) {
      console.warn('[CRON] BOG import: BOG_CRON_ACCOUNT_UUIDS matches no account; importing all BOG accounts');
    }

    if (bogAccounts.length === 0) {
      console.error('[CRON] BOG import: no BOG accounts; nothing imported');
      return NextResponse.json({
        ok: true,
        message: 'No BOG accounts selected for cron import',
        processed: 0,
      });
    }

    const currencyUuids = Array.from(new Set(bogAccounts.map((acc) => acc.currency_uuid)));
    const { data: currencies, error: currenciesError } = await supabase
      .from('currencies')
      .select('uuid, code')
      .in('uuid', currencyUuids);

    if (currenciesError) {
      throw new Error(`Failed to load currencies: ${currenciesError.message}`);
    }

    const currencyMap = new Map<string, string>();
    for (const row of currencies || []) {
      currencyMap.set(String(row.uuid), String(row.code).trim().toUpperCase());
    }

    const successes: Array<{
      accountUuid: string;
      accountNumber: string;
      currencyCode: string;
      detailsCount: number;
      correlationId: string | null;
      path: string;
      noTransactions?: boolean;
      result?: BogImportResult;
    }> = [];
    const failures: Array<{
      accountUuid: string;
      accountNumber: string;
      reason: string;
    }> = [];

    console.log(
      `[CRON] BOG import start: days ${startYmd} → ${endYmd}, ${bogAccounts.length} accounts`
    );
    const emptyDays: string[] = [];
    const notBookedYet: string[] = [];
    const skipped: string[] = [];
    // Accounts whose company has no BOG API credentials are skipped, not failed.
    const noCredentials: string[] = [];
    let totalInserted = 0;

    for (const account of bogAccounts) {
      const accountNumber = String(account.account_number || '').trim().toUpperCase();
      const currencyCode = currencyMap.get(account.currency_uuid);

      if (!currencyCode) {
        const reason = `Currency code not found for currency_uuid=${account.currency_uuid}`;
        console.error(`[CRON] ❌ ${accountNumber}: ${reason}`);
        failures.push({ accountUuid: account.uuid, accountNumber, reason });
        continue;
      }

      const insiderUuid = account.insider_uuid || defaultInsiderUuid || undefined;
      if (!hasBogCredentials(insiderUuid)) {
        noCredentials.push(`${accountNumber} ${currencyCode}`);
        console.log(`[CRON] ⏭️  ${accountNumber} ${currencyCode}: skipped, no BOG API credentials for its company`);
        continue;
      }
      // Load dictionaries once per account (not per day) to avoid 9s reload overhead per iteration.
      let sharedDicts;
      try {
        sharedDicts = await loadSharedDictionaries();
      } catch (e: any) {
        const reason = `Failed to load shared dictionaries: ${errText(e)}`;
        console.error(`[CRON] ❌ ${accountNumber} ${currencyCode}: ${reason}`);
        failures.push({ accountUuid: account.uuid, accountNumber, reason });
        continue;
      }

      for (const day of iterateDays(startYmd, endYmd)) {
        const label = `${accountNumber} ${currencyCode} ${day}`;
        if (Date.now() - runStartedAt > TIME_BUDGET_MS) {
          skipped.push(label);
          continue;
        }
        const path = `/statement/${accountNumber}/${currencyCode}/${day}/${day}`;

        try {
          const bogResponse = await bogApiRequest<unknown>({
            method: 'GET',
            path,
            insiderUuid,
          });

          if (!bogResponse.ok) {
            console.error(
              `[CRON] ❌ ${label}: BOG API ${bogResponse.status} (correlationId=${bogResponse.correlationId || 'n/a'})`
            );
            failures.push({
              accountUuid: account.uuid,
              accountNumber,
              reason: `BOG API ${bogResponse.status} on ${day} (correlationId=${bogResponse.correlationId || 'n/a'})`,
            });
            continue;
          }

          const mapped = mapBogStatementPayloadToXml(bogResponse.data, {
            accountNoWithCurrency: `${accountNumber}${currencyCode}`,
            currencyCode,
            allowEmptyStatement: true,
          });

          if (mapped.detailsCount === 0) {
            emptyDays.push(label);
            // The last day is the one users expect; an empty statement there is worth a warning.
            if (day === endYmd) console.warn(`[CRON] ⚠️  ${label}: BOG statement is empty`);
            successes.push({
              accountUuid: account.uuid,
              accountNumber,
              currencyCode,
              detailsCount: 0,
              correlationId: bogResponse.correlationId,
              path,
              noTransactions: true,
            });
            continue;
          }

          const result = await processBOGGELDeconsolidated(
            mapped.xmlContent,
            account.uuid,
            accountNumber,
            currencyCode,
            uuidv4(),
            sharedDicts,
            { quiet: true }
          );
          totalInserted += result.inserted;
          const parts = [
            `${result.inStatement} in statement`,
            `${result.inserted} new`,
            `${result.duplicates} already imported`,
          ];
          if (result.noCompletionDate) parts.push(`${result.noCompletionDate} not booked yet (no EntryPDate)`);
          if (result.missingKeys) parts.push(`${result.missingKeys} without DocKey/EntriesId`);
          if (result.invalidDates) parts.push(`${result.invalidDates} without a valid date`);
          if (result.missingNbgRateDates.length) parts.push(`no NBG rate for ${result.missingNbgRateDates.join(', ')}`);
          const line = `[CRON] ${label}: ${parts.join(', ')}`;
          if (result.noCompletionDate) notBookedYet.push(`${label} (${result.noCompletionDate})`);
          if (result.noCompletionDate || result.missingKeys || result.invalidDates || result.missingNbgRateDates.length) {
            console.warn(line);
          } else {
            console.log(line);
          }

          successes.push({
            accountUuid: account.uuid,
            accountNumber,
            currencyCode,
            detailsCount: mapped.detailsCount,
            correlationId: bogResponse.correlationId,
            path,
            result,
          });
        } catch (error: any) {
          const reason = `${errText(error)} on ${day}`;
          console.error(`[CRON] ❌ ${label}: ${errText(error)}`, error?.stack ? `\n${String(error.stack).split('\n').slice(0, 4).join('\n')}` : '');
          failures.push({ accountUuid: account.uuid, accountNumber, reason });
        }
      }
    }

    if (skipped.length) {
      console.error(
        `[CRON] ❌ Time limit reached: ${skipped.length} account-days not imported (the next run retries them): ${skipped.join('; ')}`
      );
      for (const label of skipped) {
        failures.push({ accountUuid: '', accountNumber: label.split(' ')[0], reason: `Time limit: ${label} not imported` });
      }
    }

    // Money imported to a bundle payment without a value must not stay hidden
    if (totalInserted > 0) {
      try {
        const activity = await syncBundlePaymentActivity();
        if (activity.activated || activity.deactivated) {
          console.log(`[CRON] bundle payments: ${activity.activated} activated, ${activity.deactivated} deactivated`);
        }
      } catch (error: any) {
        console.error(`[CRON] bundle payment activity failed: ${errText(error)}`);
      }
    }

    const summary = {
      days: `${startYmd}→${endYmd}`,
      accounts: bogAccounts.length,
      skippedNoCredentials: noCredentials,
      seconds: elapsedS(),
      inserted: totalInserted,
      failures: failures.map((f) => `${f.accountNumber}: ${f.reason}`),
      notBookedYet,
      emptyLastDay: emptyDays.filter((d) => d.endsWith(endYmd)),
    };
    (failures.length ? console.error : console.log)(`[CRON] SUMMARY ${JSON.stringify(summary)}`);

    return NextResponse.json({
      ok: failures.length === 0,
      period: { startYmd, endYmd, timeZone: 'Asia/Tbilisi' },
      filterIgnored,
      consideredAccounts: bogAccounts.length,
      processedAccounts: successes.length,
      skippedNoCredentials: noCredentials,
      failedAccounts: failures.length,
      successes,
      failures,
      config: getBogConfigStatus(),
    });
  } catch (error: any) {
    console.error(`[CRON] ❌ BOG import failed after ${elapsedS()} s: ${errText(error)}`, error?.stack || '');
    return NextResponse.json(
      {
        ok: false,
        error: error?.message || 'BOG cron import failed',
        config: getBogConfigStatus(),
      },
      { status: 500 }
    );
  }
}
