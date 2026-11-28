import { NextRequest } from 'next/server';
import * as XLSX from 'xlsx';
import { prisma, withRetry } from '@/lib/prisma';
import { sendEmail } from '@/lib/payment-notifications';
import { resolveListRecipients, isUuid } from '@/lib/mailing-lists';
import { GET as getPaymentsReport } from '@/app/api/payments-report/route';

// "Send report" from the Payments Report: the selected payments' figures go to whole mailing lists
// as a table in the email plus an .xlsx, one email per recipient, and every send is logged in
// payment_report_sends with the figures exactly as sent.
export type ReportRow = {
  paymentId: string;
  label: string | null;
  counteragent: string | null;
  project: string | null;
  financialCode: string | null;
  currency: string | null;
  accrual: number;
  order: number;
  payment: number;
  due: number;
  balance: number;
};

export const MAX_REPORT_PAYMENTS = 500;

const COLUMNS: Array<{ key: keyof ReportRow; label: string; numeric?: boolean }> = [
  { key: 'paymentId', label: 'Payment ID' },
  { key: 'label', label: 'Label' },
  { key: 'counteragent', label: 'Counteragent' },
  { key: 'project', label: 'Project' },
  { key: 'financialCode', label: 'Financial Code' },
  { key: 'currency', label: 'Currency' },
  { key: 'accrual', label: 'Accrual', numeric: true },
  { key: 'order', label: 'Order', numeric: true },
  { key: 'payment', label: 'Payment', numeric: true },
  { key: 'due', label: 'Due', numeric: true },
  { key: 'balance', label: 'Balance', numeric: true },
];

/** The selected payments' rows, computed by the Payments Report itself (same figures as on screen). */
export async function loadReportRows(req: NextRequest, paymentIds: string[], maxDate: string | null): Promise<ReportRow[]> {
  const url = new URL('/api/payments-report', req.url);
  if (maxDate) url.searchParams.set('maxDate', maxDate);
  const res = await getPaymentsReport(new NextRequest(url, { headers: req.headers }));
  if (!res.ok) throw new Error(`Payments report failed (HTTP ${res.status})`);
  const all = (await res.json()) as any[];
  const wanted = new Set(paymentIds);
  return all
    .filter((row) => wanted.has(row.paymentId))
    .map((row) => ({
      paymentId: row.paymentId,
      label: row.label ?? null,
      counteragent: row.counteragent ?? null,
      project: row.project ?? null,
      financialCode: row.financialCode ?? null,
      currency: row.currency ?? null,
      accrual: Number(row.accrual) || 0,
      order: Number(row.order) || 0,
      payment: Number(row.payment) || 0,
      due: Number(row.due) || 0,
      balance: Number(row.balance) || 0,
    }));
}

const money = (value: number) =>
  value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function totalsByCurrency(rows: ReportRow[]) {
  const totals = new Map<string, { accrual: number; order: number; payment: number; due: number; balance: number }>();
  for (const row of rows) {
    const key = row.currency || '—';
    const t = totals.get(key) ?? { accrual: 0, order: 0, payment: 0, due: 0, balance: 0 };
    t.accrual += row.accrual;
    t.order += row.order;
    t.payment += row.payment;
    t.due += row.due;
    t.balance += row.balance;
    totals.set(key, t);
  }
  return totals;
}

export function buildReportXlsx(rows: ReportRow[]): Buffer {
  const sheet = XLSX.utils.json_to_sheet(
    rows.map((row) => Object.fromEntries(COLUMNS.map((c) => [c.label, row[c.key] ?? '']))),
    { header: COLUMNS.map((c) => c.label) }
  );
  sheet['!cols'] = COLUMNS.map((c) => ({ wch: c.numeric ? 14 : c.key === 'counteragent' || c.key === 'label' ? 36 : 18 }));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Payments');
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

export function buildReportEmail(input: {
  rows: ReportRow[];
  senderName: string;
  message: string | null;
  maxDate: string | null;
}): { subject: string; text: string; html: string } {
  const { rows, senderName, message, maxDate } = input;
  const subject = `ICE ERP payments report: ${rows.length} payment${rows.length === 1 ? '' : 's'}${maxDate ? ` (up to ${maxDate})` : ''}`;
  const totals = totalsByCurrency(rows);
  const intro = `${senderName} sent you a payments report with ${rows.length} payment${rows.length === 1 ? '' : 's'}${maxDate ? `, figures up to ${maxDate}` : ''}. The same rows are attached as an Excel file.`;

  const text = [
    intro,
    message ? `\nMessage: ${message}` : '',
    '',
    COLUMNS.map((c) => c.label).join('\t'),
    ...rows.map((row) => COLUMNS.map((c) => (c.numeric ? money(row[c.key] as number) : String(row[c.key] ?? ''))).join('\t')),
    '',
    ...[...totals.entries()].map(([cur, t]) => `Total ${cur}: accrual ${money(t.accrual)}, order ${money(t.order)}, payment ${money(t.payment)}, due ${money(t.due)}, balance ${money(t.balance)}`),
  ].join('\n');

  const cell = 'padding:4px 8px;border:1px solid #ddd;font-size:12px';
  const head = COLUMNS.map((c) => `<th style="${cell};background:#f3f4f6;text-align:${c.numeric ? 'right' : 'left'}">${c.label}</th>`).join('');
  const body = rows
    .map((row) =>
      `<tr>${COLUMNS.map((c) =>
        `<td style="${cell};text-align:${c.numeric ? 'right' : 'left'}">${escapeHtml(c.numeric ? money(row[c.key] as number) : String(row[c.key] ?? ''))}</td>`
      ).join('')}</tr>`
    )
    .join('');
  const totalRows = [...totals.entries()]
    .map(([cur, t]) =>
      `<tr><td style="${cell};font-weight:600" colspan="5">Total</td><td style="${cell};font-weight:600">${escapeHtml(cur)}</td>` +
      [t.accrual, t.order, t.payment, t.due, t.balance].map((v) => `<td style="${cell};font-weight:600;text-align:right">${money(v)}</td>`).join('') +
      '</tr>'
    )
    .join('');
  const html =
    `<p>${escapeHtml(intro)}</p>` +
    (message ? `<p style="white-space:pre-wrap;border-left:3px solid #ccc;padding-left:12px">${escapeHtml(message)}</p>` : '') +
    `<table style="border-collapse:collapse"><thead><tr>${head}</tr></thead><tbody>${body}${totalRows}</tbody></table>`;
  return { subject, text, html };
}

export type SendResult = {
  id: number;
  status: 'sent' | 'partial' | 'failed';
  recipients: Array<{ userId: string; email: string; name: string | null; status: 'sent' | 'failed'; error?: string }>;
};

/** Sends the report to every member of the lists (one email each) and logs the send. */
export async function sendPaymentReport(input: {
  sender: { id: string | null; email: string | null; name: string | null };
  listUuids: string[];
  rows: ReportRow[];
  message: string | null;
  maxDate: string | null;
}): Promise<SendResult> {
  const listUuids = [...new Set(input.listUuids.filter(isUuid))];
  const lists = await withRetry(() =>
    prisma.$queryRawUnsafe<Array<{ uuid: string; name: string }>>(
      `SELECT uuid::text AS uuid, name FROM mailing_lists WHERE uuid = ANY($1::uuid[]) AND is_active ORDER BY name`,
      listUuids
    )
  );
  const people = await resolveListRecipients(lists.map((l) => l.uuid));
  const email = buildReportEmail({
    rows: input.rows,
    senderName: input.sender.name || input.sender.email || 'A user',
    message: input.message,
    maxDate: input.maxDate,
  });
  const attachment = {
    filename: `payments-report-${new Date().toISOString().slice(0, 10)}.xlsx`,
    content: buildReportXlsx(input.rows),
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  };

  const recipients: SendResult['recipients'] = [];
  for (const person of people) {
    try {
      await sendEmail({ to: person.email, ...email, fromName: 'ICE ERP Payments', attachments: [attachment] });
      recipients.push({ userId: person.id, email: person.email, name: person.name, status: 'sent' });
    } catch (error) {
      recipients.push({
        userId: person.id,
        email: person.email,
        name: person.name,
        status: 'failed',
        error: error instanceof Error ? error.message.slice(0, 300) : String(error),
      });
    }
  }
  const sentCount = recipients.filter((r) => r.status === 'sent').length;
  const status: SendResult['status'] = sentCount === 0 ? 'failed' : sentCount === recipients.length ? 'sent' : 'partial';

  const [row] = await withRetry(() =>
    prisma.$queryRawUnsafe<Array<{ id: bigint }>>(
      `INSERT INTO payment_report_sends
         (sent_by_id, sent_by_email, sent_by_name, lists, recipients, payment_ids, rows, max_date, subject, message, status)
       VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6::text[], $7::jsonb, $8::date, $9, $10, $11)
       RETURNING id`,
      input.sender.id,
      input.sender.email,
      input.sender.name,
      JSON.stringify(lists),
      JSON.stringify(recipients),
      input.rows.map((r) => r.paymentId),
      JSON.stringify(input.rows),
      input.maxDate,
      email.subject,
      input.message,
      status
    )
  );
  return { id: Number(row.id), status, recipients };
}

export type SendLogEntry = {
  id: number;
  sentAt: string;
  sentBy: string | null;
  lists: Array<{ uuid: string; name: string }>;
  recipients: SendResult['recipients'];
  paymentIds: string[];
  rows: ReportRow[];
  maxDate: string | null;
  subject: string;
  message: string | null;
  status: SendResult['status'];
};

export async function listReportSends(paymentId?: string | null): Promise<SendLogEntry[]> {
  const rows = await withRetry(() =>
    paymentId
      ? prisma.$queryRawUnsafe<any[]>(
          `SELECT * FROM payment_report_sends WHERE $1 = ANY(payment_ids) ORDER BY sent_at DESC LIMIT 200`,
          paymentId
        )
      : prisma.$queryRawUnsafe<any[]>(`SELECT * FROM payment_report_sends ORDER BY sent_at DESC LIMIT 200`)
  );
  return rows.map((r) => ({
    id: Number(r.id),
    sentAt: new Date(r.sent_at).toISOString(),
    sentBy: r.sent_by_name || r.sent_by_email,
    lists: r.lists ?? [],
    recipients: r.recipients ?? [],
    paymentIds: r.payment_ids ?? [],
    rows: r.rows ?? [],
    maxDate: r.max_date ? new Date(r.max_date).toISOString().slice(0, 10) : null,
    subject: r.subject,
    message: r.message,
    status: r.status,
  }));
}
