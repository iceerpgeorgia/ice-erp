import { DISTRIBUTED_PAYMENT_MESSAGE, isDistributedToJobs } from '@/lib/bank-transactions/distributed';
import { NextRequest, NextResponse } from "next/server";
import { Decimal } from "@prisma/client/runtime/library";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { findBindablePayment } from "@/lib/bank-transactions/bindable-payment";
import { CASH_OFFSET, CASH_TABLE } from "@/lib/cash/constants";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";

export const revalidate = 0;

/* ── dynamic offset resolution (aligned with counteragent-statement) ── */
const BATCH_OFFSET = 2000000000000n;
const OFFSET_SPACING = 10000000000n; // bank_account.id * 10 billion

/** Table name safety: only alphanumeric + underscore */
const SAFE_TABLE_RE = /^[A-Za-z0-9_]+$/;

async function buildOffsetMap(): Promise<Map<bigint, string>> {
  const rows = await prisma.$queryRawUnsafe<{ id: number; raw_table_name: string }[]>(
    `SELECT id, raw_table_name FROM bank_accounts WHERE raw_table_name IS NOT NULL AND raw_table_name <> '' ORDER BY id`
  );
  const map = new Map<bigint, string>();
  for (const row of rows) {
    map.set(BigInt(row.id) * OFFSET_SPACING, row.raw_table_name);
  }
  map.set(BigInt(CASH_OFFSET), CASH_TABLE);
  return map;
}

function resolveSyntheticId(
  rawId: bigint,
  offsetMap: Map<bigint, string>
): { tableName: string; recordId: bigint; isBatch: boolean } | null {
  if (rawId < 0n) return null;

  let isBatch = false;
  let id = rawId;

  if (id >= BATCH_OFFSET) {
    isBatch = true;
    id -= BATCH_OFFSET;
  }

  // Find the largest offset that is <= id
  let bestOffset = -1n;
  let bestTable = '';
  for (const [offset, tableName] of offsetMap) {
    if (offset <= id && offset > bestOffset) {
      bestOffset = offset;
      bestTable = tableName;
    }
  }

  if (!bestTable || !SAFE_TABLE_RE.test(bestTable)) return null;

  return { tableName: bestTable, recordId: id - bestOffset, isBatch };
}

const normalizeDateToISO = (value?: string | null): string | null => {
  if (!value) return null;
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
  if (/^\d{2}\.\d{2}\.\d{4}$/.test(trimmed)) {
    const [day, month, year] = trimmed.split(".");
    return `${year}-${month}-${day}`;
  }
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().split("T")[0];
  return null;
};

/**
 * Bulk-bind payment to multiple bank transactions in one request.
 * Replaces N individual PATCH /api/bank-transactions/[id] calls.
 *
 * Body: { ids: (number|string)[], payment_uuid: string }
 */
export async function PATCH(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();
    const { ids, payment_uuid } = body;

    if (!Array.isArray(ids) || ids.length === 0) {
      return NextResponse.json({ error: "ids array is required" }, { status: 400 });
    }
    if (payment_uuid === undefined) {
      return NextResponse.json({ error: "payment_uuid is required" }, { status: 400 });
    }

    console.log(`[bulk-bind] Binding ${ids.length} transactions to payment ${payment_uuid}`);

    /* ── 1. Build dynamic offset map and resolve synthetic IDs ── */
    const offsetMap = await buildOffsetMap();

    type ResolvedEntry = {
      originalId: string;
      tableName: string;
      recordId: bigint;
    };
    const resolved: ResolvedEntry[] = [];
    const batchSkipped: string[] = [];

    for (const id of ids) {
      const synth = resolveSyntheticId(BigInt(id), offsetMap);
      if (!synth) continue;
      if (synth.isBatch) {
        batchSkipped.push(String(id));
        continue;
      }
      resolved.push({
        originalId: String(id),
        tableName: synth.tableName,
        recordId: synth.recordId,
      });
    }

    if (resolved.length === 0) {
      return NextResponse.json({
        success: true,
        message: "No eligible transactions to update",
        updatedCount: 0,
        batchSkipped,
      });
    }

    /* ── 2. Group by table ── */
    const byTable = new Map<string, ResolvedEntry[]>();
    for (const entry of resolved) {
      let list = byTable.get(entry.tableName);
      if (!list) {
        list = [];
        byTable.set(entry.tableName, list);
      }
      list.push(entry);
    }

    /* ── 3. Look up payment once ── */
    const normalizedPaymentId = payment_uuid || null;
    let paymentCurrencyUuid: string | null = null;
    let paymentCounteragentUuid: string | null = null;
    let paymentProjectUuid: string | null = null;
    let paymentFinancialCodeUuid: string | null = null;
    let isSalary = false;

    if (normalizedPaymentId) {
      const payment = await findBindablePayment(normalizedPaymentId);
      if (!payment) {
        return NextResponse.json(
          { error: `Payment not found: ${normalizedPaymentId}` },
          { status: 400 }
        );
      }
      if (!payment.currency_uuid) {
        return NextResponse.json(
          { error: `Payment currency is missing for: ${normalizedPaymentId}` },
          { status: 400 }
        );
      }
      paymentCurrencyUuid = payment.currency_uuid;
      paymentCounteragentUuid = payment.counteragent_uuid;
      paymentProjectUuid = payment.project_uuid;
      paymentFinancialCodeUuid = payment.financial_code_uuid;
      isSalary = payment.source === "salary_accruals";
    }

    /* ── 4. Process each table ── */
    // Checked for all tables first, so a refusal leaves nothing half done
    for (const [tableName, entries] of byTable) {
      const changing: any[] = await prisma.$queryRawUnsafe(
        `SELECT raw_record_uuid::text AS raw_record_uuid FROM "${tableName}"
          WHERE id = ANY($1::bigint[]) AND payment_id IS DISTINCT FROM $2`,
        entries.map((e) => e.recordId),
        normalizedPaymentId
      );
      if (await isDistributedToJobs(changing.map((r) => r.raw_record_uuid))) {
        return NextResponse.json({ error: DISTRIBUTED_PAYMENT_MESSAGE }, { status: 409 });
      }
    }

    let totalUpdated = 0;

    for (const [tableName, entries] of byTable) {
      const recordIds = entries.map((e) => e.recordId);

      // Batch-fetch all rows in this table
      const placeholders = recordIds.map((_, i) => `$${i + 1}`).join(",");
      const rows: any[] = await prisma.$queryRawUnsafe(
        `SELECT * FROM "${tableName}" WHERE id IN (${placeholders})`,
        ...recordIds
      );

      if (rows.length === 0) continue;
      if (normalizedPaymentId && rows.some((r) => r.source_bank_uuid)) {
        return NextResponse.json(
          { error: "A cash entry that mirrors a bank transaction cannot be bound to a payment: bind the bank transaction instead." },
          { status: 409 }
        );
      }

      if (normalizedPaymentId && paymentCurrencyUuid) {
        /* ── payment is being SET ── */

        // 4a. Collect unique effective dates
        const dateSet = new Set<string>();
        for (const row of rows) {
          const txISO = normalizeDateToISO(row.transaction_date);
          const corrISO = row.correction_date
            ? normalizeDateToISO(row.correction_date)
            : null;
          const effectiveDate =
            corrISO && corrISO !== txISO ? corrISO : txISO;
          if (effectiveDate) dateSet.add(effectiveDate);
        }

        // 4b. Batch-fetch NBG rates for all needed dates
        const dates = Array.from(dateSet);
        const ratesMap = new Map<string, any>();
        if (dates.length > 0) {
          const datePlaceholders = dates
            .map((_, i) => `$${i + 1}::date`)
            .join(",");
          // The rate for each date: its own row, else the latest earlier one (a day without a row,
          // e.g. a Sunday not stored yet). Before 2026-12-01 only exact dates were read, and a row
          // without one was saved with the account amount as nominal (unconverted).
          const rateRows: any[] = await prisma.$queryRawUnsafe(
            `SELECT d.req::text AS req_date, r.*
               FROM unnest(ARRAY[${datePlaceholders}]) AS d(req)
               JOIN LATERAL (
                 SELECT * FROM nbg_exchange_rates n WHERE n.date <= d.req ORDER BY n.date DESC LIMIT 1
               ) r ON true`,
            ...dates
          );
          for (const r of rateRows) {
            ratesMap.set(String(r.req_date).slice(0, 10), r);
          }
        }

        // 4c. Batch-fetch currency codes
        const currencyUuids = new Set<string>();
        currencyUuids.add(paymentCurrencyUuid);
        for (const row of rows) {
          if (row.account_currency_uuid)
            currencyUuids.add(row.account_currency_uuid);
        }
        const uuidArr = Array.from(currencyUuids);
        const currUuidPlaceholders = uuidArr
          .map((_, i) => `$${i + 1}::uuid`)
          .join(",");
        const currencyRows: Array<{ uuid: string; code: string }> =
          await prisma.$queryRawUnsafe(
            `SELECT uuid::text, code FROM currencies WHERE uuid IN (${currUuidPlaceholders})`,
            ...uuidArr
          );
        const codeOf = new Map<string, string>();
        for (const c of currencyRows) codeOf.set(c.uuid, c.code);

        const nominalCode = codeOf.get(paymentCurrencyUuid);
        const getRateField = (code: string) => `${code.toLowerCase()}_rate`;

        // 4d. Build per-row VALUES for the UPDATE
        const valueFragments: string[] = [];
        const valueParams: any[] = [];
        let pi = 1; // param index

        for (const row of rows) {
          const accountCode = codeOf.get(row.account_currency_uuid);

          let exchangeRate = new Decimal(1);
          let nominalAmount = new Decimal(
            row.account_currency_amount?.toString?.() ??
              row.account_currency_amount
          );

          if (
            accountCode &&
            nominalCode &&
            accountCode !== nominalCode
          ) {
            const txISO = normalizeDateToISO(row.transaction_date);
            const corrISO = row.correction_date
              ? normalizeDateToISO(row.correction_date)
              : null;
            const effectiveDate =
              corrISO && corrISO !== txISO ? corrISO : txISO;
            const rateData = effectiveDate
              ? ratesMap.get(effectiveDate)
              : null;
            if (!rateData) {
              // Never save an unconverted amount as the nominal: refuse the binding instead.
              throw new Error(
                `No NBG ${accountCode}/${nominalCode} rate for ${effectiveDate || 'the transaction date'}; update the NBG rates and try again.`
              );
            }

            if (rateData) {
              if (accountCode === "GEL") {
                const rate = rateData[getRateField(nominalCode)];
                if (rate) {
                  exchangeRate = new Decimal(rate.toString());
                  nominalAmount = new Decimal(
                    row.account_currency_amount.toString()
                  )
                    .mul(new Decimal(1).div(exchangeRate))
                    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
                }
              } else if (nominalCode === "GEL") {
                const rate = rateData[getRateField(accountCode)];
                if (rate) {
                  exchangeRate = new Decimal(rate.toString());
                  nominalAmount = new Decimal(
                    row.account_currency_amount.toString()
                  )
                    .mul(exchangeRate)
                    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
                }
              } else {
                // Foreign → Foreign cross rate
                const accountRate =
                  rateData[getRateField(accountCode)];
                const nominalRate =
                  rateData[getRateField(nominalCode)];
                if (accountRate && nominalRate) {
                  exchangeRate = new Decimal(
                    accountRate.toString()
                  ).div(new Decimal(nominalRate.toString()));
                  nominalAmount = new Decimal(
                    row.account_currency_amount.toString()
                  )
                    .mul(exchangeRate) // account x (account->GEL / nominal->GEL); divided before 2026-12-01
                    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
                }
              }
            }
          }

          // Auto-assign counteragent from payment if row has none
          const counteragentUuid =
            row.counteragent_uuid || paymentCounteragentUuid || null;

          // A salary has no project: do not keep the project of the previous payment.
          const projectUuid = isSalary ? null : paymentProjectUuid ?? row.project_uuid ?? null;
          const financialCodeUuid = paymentFinancialCodeUuid ?? row.financial_code_uuid ?? null;

          valueFragments.push(
            `($${pi}::bigint, $${pi + 1}::numeric, $${pi + 2}::numeric, $${pi + 3}::uuid, $${pi + 4}::uuid, $${pi + 5}::uuid)`
          );
          valueParams.push(
            row.id,
            exchangeRate.toString(),
            nominalAmount.toString(),
            counteragentUuid,
            projectUuid,
            financialCodeUuid
          );
          pi += 6;
        }

        // 4e. Single UPDATE … FROM (VALUES …).
        // No parsing_lock guard: bulk-bind is an explicit user action and must
        // always succeed, regardless of whether the record is already locked
        // (same behaviour as the individual PATCH /api/bank-transactions/[id]).
        const updateQuery = `
          UPDATE "${tableName}" AS t
          SET payment_id       = $${pi},
              parsing_lock     = true,
              nominal_currency_uuid = $${pi + 1}::uuid,
              exchange_rate    = data.er,
              nominal_amount   = data.na,
              counteragent_uuid = data.ca,
              project_uuid = data.project_uuid,
              financial_code_uuid = data.financial_code_uuid,
              updated_at       = NOW()
          FROM (VALUES ${valueFragments.join(",")})
            AS data(id, er, na, ca, project_uuid, financial_code_uuid)
          WHERE t.id = data.id
          RETURNING t.id
        `;
        valueParams.push(normalizedPaymentId, paymentCurrencyUuid);

        const updatedRows = await prisma.$queryRawUnsafe<{ id: bigint }[]>(updateQuery, ...valueParams);
        totalUpdated += updatedRows.length;
      } else {
        /* ── payment is being CLEARED ── */
        // No parsing_lock guard: explicit user clear must always succeed.
        const clearPlaceholders = recordIds
          .map((_, i) => `$${i + 1}`)
          .join(",");
        const clearedRows = await prisma.$queryRawUnsafe<{ id: bigint }[]>(
          `UPDATE "${tableName}"
           SET payment_id           = NULL,
               parsing_lock         = false,
               project_uuid         = NULL,
               financial_code_uuid  = NULL,
               nominal_currency_uuid = account_currency_uuid,
               exchange_rate        = 1,
               nominal_amount       = account_currency_amount,
               updated_at           = NOW()
           WHERE id IN (${clearPlaceholders})
           RETURNING id`,
          ...recordIds
        );
        totalUpdated += clearedRows.length;
      }

      // Audit log per table (one entry instead of N).
      // record_id is bigint NOT NULL, so pass the first numeric record ID and
      // store the full list in changes to avoid a type-cast failure.
      try {
        await logAudit({
          table: tableName as any,
          recordId: entries[0]?.recordId ?? 0,
          action: "update",
          changes: {
            bulkBind: true,
            payment_uuid: normalizedPaymentId,
            recordCount: entries.length,
            recordIds: entries.map((e) => e.originalId),
          },
        });
      } catch (auditErr) {
        console.warn("[bulk-bind] Audit log failed (non-fatal):", auditErr);
      }
    }

    console.log(
      `[bulk-bind] ✓ Updated ${totalUpdated} transactions (${batchSkipped.length} batch partitions skipped)`
    );

    return NextResponse.json({
      success: true,
      message: `Updated ${totalUpdated} transactions`,
      updatedCount: totalUpdated,
      batchSkipped,
    });
  } catch (error: any) {
    console.error("[PATCH /api/bank-transactions/bulk-bind] Error:", error);
    return NextResponse.json(
      { error: error?.message || "Failed to bulk update transactions" },
      { status: 500 }
    );
  }
}
