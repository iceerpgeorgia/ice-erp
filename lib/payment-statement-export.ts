import { NextRequest } from 'next/server';
import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import { normalizeToIsoDate, toDisplayDate, toDateSortTimestamp } from '@/lib/date-normalization';
import { GET as getPaymentStatement } from '@/app/api/payment-statement/route';

// Server-side copy of the Payment Statement page's "Export XLSX" (app/payment-statement/[paymentId]/page.tsx):
// the same rows (ledger, bank and adjustment lines with running Paid %, Due and Balance), the same
// columns, newest first. Keep the two in step when the statement changes. Used to attach one statement
// per payment, zipped, to the payments report email.
type StatementRow = {
  date: string;
  dateSort: number;
  type: 'ledger' | 'bank' | 'adjustment';
  accrual: number;
  payment: number;
  order: number;
  confirmed: boolean | null;
  ppc: number;
  paidPercent: number;
  due: number;
  balance: number;
  comment: string;
  user: string;
  caAccount: string;
  account: string;
  createdAt: string;
  id1: string | null;
  id2: string | null;
  batchId: string | null;
};

export function buildStatementRows(data: any): StatementRow[] {
  const rows: StatementRow[] = [
    ...(data.ledgerEntries ?? []).map((entry: any) => ({
      type: 'ledger' as const,
      date: toDisplayDate(entry.effectiveDate),
      dateSort: toDateSortTimestamp(entry.effectiveDate),
      accrual: entry.accrual,
      payment: 0,
      order: entry.order,
      confirmed: entry.confirmed ?? false,
      ppc: 0,
      paidPercent: 0,
      due: 0,
      balance: 0,
      comment: entry.comment || '-',
      user: entry.userEmail,
      caAccount: '-',
      account: '-',
      createdAt: toDisplayDate(entry.createdAt),
      id1: null,
      id2: null,
      batchId: null,
    })),
    ...(data.bankTransactions ?? []).map((tx: any) => {
      const nominalAmount = Number(tx.nominalAmount ?? 0);
      const accountAmount = Number(tx.accountCurrencyAmount ?? 0);
      const magnitude = Math.abs(Number.isFinite(nominalAmount) && nominalAmount !== 0 ? nominalAmount : accountAmount);
      const signedPayment = accountAmount < 0 ? -magnitude : accountAmount > 0 ? magnitude : Number.isFinite(nominalAmount) ? nominalAmount : 0;
      return {
        type: 'bank' as const,
        date: toDisplayDate(tx.date),
        dateSort: toDateSortTimestamp(tx.date),
        accrual: 0,
        payment: signedPayment,
        order: 0,
        confirmed: null,
        ppc: Number.isFinite(accountAmount) ? accountAmount : 0,
        paidPercent: 0,
        due: 0,
        balance: 0,
        comment: tx.description || '-',
        user: '-',
        caAccount: tx.counteragentAccountNumber || '-',
        account: tx.accountLabel || '-',
        createdAt: toDisplayDate(tx.createdAt),
        id1: tx.id1 || null,
        id2: tx.id2 || null,
        batchId: tx.batchId || null,
      };
    }),
    ...(data.adjustments ?? []).map((adj: any) => ({
      type: 'adjustment' as const,
      date: toDisplayDate(adj.effectiveDate),
      dateSort: toDateSortTimestamp(adj.effectiveDate),
      accrual: 0,
      payment: adj.nominalAmount ?? adj.amount,
      order: 0,
      confirmed: null,
      ppc: adj.faceAmount ?? adj.nominalAmount ?? adj.amount,
      paidPercent: 0,
      due: 0,
      balance: 0,
      comment: (adj.faceCurrencyCode && adj.faceAmount ? `[${adj.faceCurrencyCode} ${adj.faceAmount}] ` : '') + (adj.comment || '-'),
      user: adj.userEmail || '-',
      caAccount: '-',
      account: '-',
      createdAt: toDisplayDate(adj.createdAt),
      id1: null,
      id2: null,
      batchId: null,
    })),
  ].sort((a, b) => a.dateSort - b.dateSort);

  // Running totals, oldest first. Payments are netted first (a refund cancels a payment), then
  // income codes count the net as it is and expense codes by size, as the Payments Report does.
  const isIncome = data?.payment?.isIncome ?? false;
  let accrual = 0;
  let netPayment = 0;
  let order = 0;
  for (const row of rows) {
    accrual += row.accrual;
    netPayment += row.payment;
    const paid = isIncome ? netPayment : Math.abs(netPayment);
    order += row.order;
    row.paidPercent = accrual !== 0 ? parseFloat(((paid / accrual) * 100).toFixed(2)) : 0;
    row.due = parseFloat((order - paid).toFixed(2));
    row.balance = parseFloat((accrual - paid).toFixed(2));
  }
  return rows.reverse();
}

const toExcelDate = (value: unknown): number | string => {
  if (!value) return '';
  const iso = normalizeToIsoDate(typeof value === 'string' ? value.trim() : value);
  if (!iso) return String(value);
  const ms = Date.parse(`${iso}T00:00:00Z`);
  return Number.isNaN(ms) ? String(value) : (ms - Date.UTC(1899, 11, 30)) / 86400000;
};
const num = (v: number | null | undefined) => (v == null ? '' : Number(Number(v).toFixed(2)));

export function buildStatementXlsx(rows: StatementRow[]): Buffer {
  const sheet = XLSX.utils.json_to_sheet(
    rows.map((row) => ({
      Date: toExcelDate(row.date),
      Type: row.type,
      Accrual: num(row.accrual),
      Payment: num(row.payment),
      Order: num(row.order),
      PPC: num(row.ppc),
      'Paid %': num(row.paidPercent),
      Due: num(row.due),
      Balance: num(row.balance),
      Confirmed: row.confirmed == null ? '' : row.confirmed ? 'Yes' : 'No',
      Comment: row.comment ?? '',
      User: row.user ?? '',
      'CA Account': row.caAccount ?? '',
      Account: row.account ?? '',
      'Batch ID': row.batchId ?? '',
      ID1: row.id1 ?? '',
      ID2: row.id2 ?? '',
      'Created At': toExcelDate(row.createdAt),
    }))
  );
  // Date and Created At (columns A and R) as dd.mm.yyyy dates.
  for (const key of Object.keys(sheet)) {
    if (key.startsWith('!')) continue;
    const col = XLSX.utils.decode_col(key.match(/[A-Z]+/)?.[0] || 'A');
    const cell = sheet[key];
    if ((col === 0 || col === 17) && typeof cell?.v === 'number') {
      cell.t = 'n';
      cell.z = 'dd.mm.yyyy';
    }
  }
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Statement');
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

/**
 * One payment statement .xlsx per payment, in a zip (file names as the page's export). Statements are
 * loaded one at a time through the statement API with the sender's session. Payments whose statement
 * fails are listed in `missing` instead of stopping the send.
 */
export async function buildStatementsZip(
  req: NextRequest,
  paymentIds: string[]
): Promise<{ zip: Buffer; included: number; missing: string[] }> {
  const zip = new JSZip();
  const day = new Date().toISOString().slice(0, 10);
  const missing: string[] = [];
  let included = 0;
  for (const paymentId of paymentIds) {
    try {
      const url = new URL('/api/payment-statement', req.url);
      url.searchParams.set('paymentId', paymentId);
      const res = await getPaymentStatement(new NextRequest(url, { headers: req.headers }));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      zip.file(`payment_statement_${paymentId}_${day}.xlsx`, buildStatementXlsx(buildStatementRows(data)));
      included += 1;
    } catch (error) {
      console.error('[payment-statement-export] statement failed', { paymentId, error });
      missing.push(paymentId);
    }
  }
  return { zip: await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }), included, missing };
}
