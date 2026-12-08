import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { v5 as uuidv5 } from "uuid";
import { monthOf, planRecurringEntries, type Month, type MonthTotals, type PlannedEntry } from "@/lib/recurring-payments/plan";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const DNS_NAMESPACE = "6ba7b810-9dad-11d1-80b4-00c04fd430c8";
const SYSTEM_USER = "system@recurring-monthly";

// Recurring payments: a carry-over ledger entry per month (rules in lib/recurring-payments/plan.ts).
// Runs every day since 2026-12-08 (was only on the 1st, so a missed run or an entry added after the
// 1st stopped a payment for good). A month is filled once: the entry's record_uuid is fixed per
// payment and month, so an entry someone deleted is not created again.
// ?dryRun=1 lists the planned entries without writing (cron secret or Vercel cron only).

interface RecurringPayment {
  payment_id: string;
  insider_uuid: string | null;
}

export async function GET(req: NextRequest) {
  try {
    const authHeader = req.headers.get("authorization");
    const vercelCronHeader = req.headers.get("x-vercel-cron");
    const userAgent = req.headers.get("user-agent") || "";
    const cronSecret = String(process.env.CRON_SECRET || "").trim();

    const isAuthorized =
      vercelCronHeader ||
      userAgent.includes("vercel-cron") ||
      (Boolean(cronSecret) && authHeader === `Bearer ${cronSecret}`);

    if (!isAuthorized) {
      console.warn("[CRON] recurring payments: unauthorized request refused");
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const dryRun = new URL(req.url).searchParams.get("dryRun") === "1";
    const currentMonth = monthOf(new Date());

    const recurringPayments = await prisma.$queryRaw<RecurringPayment[]>(Prisma.sql`
      SELECT payment_id, insider_uuid::text AS insider_uuid
      FROM payments
      WHERE is_recurring = true
        AND COALESCE(is_active, true) = true
        AND payment_id IS NOT NULL
    `);

    const totals = await prisma.$queryRaw<Array<{ payment_id: string; month: string; accrual: string; order: string }>>(Prisma.sql`
      SELECT pl.payment_id,
             to_char(date_trunc('month', pl.effective_date), 'YYYY-MM') AS month,
             COALESCE(SUM(COALESCE(pl.accrual, 0)), 0)::text AS accrual,
             COALESCE(SUM(COALESCE(pl."order", 0)), 0)::text AS "order"
        FROM payments_ledger pl
        JOIN payments p ON p.payment_id = pl.payment_id
       WHERE p.is_recurring = true
         AND COALESCE(p.is_active, true) = true
         AND COALESCE(pl.is_deleted, false) = false
       GROUP BY 1, 2
    `);
    const monthsByPayment = new Map<string, Map<Month, MonthTotals>>();
    for (const row of totals) {
      if (!monthsByPayment.has(row.payment_id)) monthsByPayment.set(row.payment_id, new Map());
      monthsByPayment.get(row.payment_id)!.set(row.month, { accrual: Number(row.accrual), order: Number(row.order) });
    }

    const planned: Array<PlannedEntry & { insiderUuid: string | null }> = [];
    const notPlanned: Array<{ payment_id: string; reason: string }> = [];
    for (const payment of recurringPayments) {
      const { entries, reason } = planRecurringEntries(
        payment.payment_id,
        monthsByPayment.get(payment.payment_id) ?? new Map(),
        currentMonth
      );
      if (entries.length === 0 && reason) notPlanned.push({ payment_id: payment.payment_id, reason });
      for (const entry of entries) planned.push({ ...entry, insiderUuid: payment.insider_uuid });
    }

    if (dryRun) {
      return NextResponse.json({ ok: true, dryRun: true, currentMonth, planned, notPlanned });
    }

    const inserted: string[] = [];
    const alreadyCreated: string[] = [];
    const errors: Array<{ payment_id: string; month: string; error: string }> = [];

    for (const entry of planned) {
      const label = `${entry.paymentId} ${entry.month}`;
      try {
        const monthStart = `${entry.month}-01`;
        const recordUuid = uuidv5(`${entry.paymentId}_recurring_${monthStart}`, DNS_NAMESPACE);
        const [yyyy, mm] = entry.month.split("-");
        const comment = `Auto-recurring carry-over ${mm}_${yyyy}`;

        const result = await prisma.$executeRaw(Prisma.sql`
          INSERT INTO payments_ledger (
            record_uuid, payment_id, effective_date, accrual, "order",
            user_email, comment, insider_uuid, is_deleted
          ) VALUES (
            ${recordUuid}::uuid, ${entry.paymentId}, ${entry.effectiveDate}::date,
            ${entry.accrual}::numeric, ${entry.order}::numeric,
            ${SYSTEM_USER}, ${comment}, ${entry.insiderUuid}::uuid, false
          )
          ON CONFLICT (record_uuid) DO NOTHING
        `);

        if (result > 0) {
          inserted.push(label);
          console.log(
            `[CRON] recurring ${label}: entry created (accrual ${entry.accrual}, order ${entry.order}, copied from ${entry.sourceMonth})`
          );
        } else {
          alreadyCreated.push(label);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(`[CRON] ❌ recurring ${label}: ${message}`);
        errors.push({ payment_id: entry.paymentId, month: entry.month, error: message });
      }
    }

    const summary = {
      currentMonth,
      payments: recurringPayments.length,
      inserted: inserted.length,
      alreadyCreated: alreadyCreated.length,
      errors: errors.length,
      stopped: notPlanned.filter((n) => n.reason.startsWith("no entry")).map((n) => n.payment_id),
    };
    (errors.length ? console.error : console.log)(`[CRON] recurring payments SUMMARY ${JSON.stringify(summary)}`);

    return NextResponse.json({ ok: errors.length === 0, currentMonth, inserted, alreadyCreated, errors, notPlanned });
  } catch (error) {
    console.error("[CRON] ❌ recurring payments failed", error);
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}
