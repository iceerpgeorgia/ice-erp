import { NextRequest } from 'next/server';
import * as XLSX from 'xlsx';
import { prisma, withRetry } from '@/lib/prisma';
import { sendEmail } from '@/lib/payment-notifications';
import { resolveListRecipients, isUuid } from '@/lib/mailing-lists';
import { GET as getPaymentsReport } from '@/app/api/payments-report/route';
import { getAppBaseUrl } from '@/lib/app-url';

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

// Columns of the email table and the .xlsx, in Georgian (decided 2026-11-30). The log keeps every
// figure of the row (accrual, order, payment, balance too).
const COLUMNS: Array<{ key: keyof ReportRow; label: string; numeric?: boolean }> = [
  { key: 'paymentId', label: 'ID' },
  { key: 'counteragent', label: 'კონტრაგენტი' },
  { key: 'project', label: 'პროექტი' },
  { key: 'financialCode', label: 'ფინ. კოდი' },
  { key: 'currency', label: 'ვალუტა' },
  { key: 'due', label: 'გადასახდელი', numeric: true },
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

// Sum of the due amounts per currency.
function dueByCurrency(rows: ReportRow[]) {
  const totals = new Map<string, number>();
  for (const row of rows) {
    const key = row.currency || '—';
    totals.set(key, (totals.get(key) ?? 0) + row.due);
  }
  return totals;
}

const cellText = (row: ReportRow, c: (typeof COLUMNS)[number]) =>
  c.numeric ? money(row[c.key] as number) : String(row[c.key] ?? '');

// yyyy-mm-dd -> dd.mm.yyyy
const formatDay = (iso: string) => iso.split('-').reverse().join('.');

export function buildReportXlsx(rows: ReportRow[]): Buffer {
  const sheet = XLSX.utils.json_to_sheet(
    rows.map((row, index) => ({ '№': index + 1, ...Object.fromEntries(COLUMNS.map((c) => [c.label, row[c.key] ?? ''])) })),
    { header: ['№', ...COLUMNS.map((c) => c.label)] }
  );
  sheet['!cols'] = [{ wch: 5 }, ...COLUMNS.map((c) => ({ wch: c.key === 'counteragent' ? 40 : c.numeric ? 16 : 20 }))];
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'გადახდები');
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

/** Link that opens exactly this report's payments in the Payments Report (filtered and selected). */
export function sentReportLink(reportNo: number): string {
  const base = getAppBaseUrl();
  return `${base}/dictionaries/payments-report?sentReport=${reportNo}`;
}

export function buildReportEmail(input: {
  rows: ReportRow[];
  senderName: string;
  message: string | null;
  maxDate: string | null;
  // The send's number in the log (payment_report_sends.id), shown as №.
  reportNo: number;
  link: string;
}): { subject: string; text: string; html: string } {
  const { rows, senderName, message, maxDate, reportNo, link } = input;
  const upTo = maxDate ? ` (${formatDay(maxDate)}-ის მდგომარეობით)` : '';
  const subject = `ICE ERP: გადახდების რეპორტი №${reportNo} — ${rows.length} გადახდა${upTo}`;
  const totals = dueByCurrency(rows);
  const intro = `გადახდების რეპორტი №${reportNo}. გამომგზავნი: ${senderName}. გადახდების რაოდენობა: ${rows.length}${upTo}. თითოეული გადახდის ამონაწერი (Excel) თან ერთვის zip ფაილად.`;
  const linkText = 'ამ გადახდების გახსნა Payments Report-ში';

  const text = [
    intro,
    message ? `\nშეტყობინება: ${message}` : '',
    '',
    ['№', ...COLUMNS.map((c) => c.label)].join('\t'),
    ...rows.map((row, index) => [String(index + 1), ...COLUMNS.map((c) => cellText(row, c))].join('\t')),
    '',
    ...[...totals.entries()].map(([cur, due]) => `სულ გადასახდელი ${cur}: ${money(due)}`),
    '',
    `${linkText}: ${link}`,
  ].join('\n');

  const cell = 'padding:4px 8px;border:1px solid #ddd;font-size:12px';
  const head =
    `<th style="${cell};background:#f3f4f6;text-align:right">№</th>` +
    COLUMNS.map((c) => `<th style="${cell};background:#f3f4f6;text-align:${c.numeric ? 'right' : 'left'}">${c.label}</th>`).join('');
  const body = rows
    .map((row, index) =>
      `<tr><td style="${cell};text-align:right;color:#6b7280">${index + 1}</td>` +
      COLUMNS.map((c) => `<td style="${cell};text-align:${c.numeric ? 'right' : 'left'}">${escapeHtml(cellText(row, c))}</td>`).join('') +
      '</tr>'
    )
    .join('');
  const totalRows = [...totals.entries()]
    .map(([cur, due]) =>
      `<tr><td style="${cell};font-weight:600" colspan="${COLUMNS.length - 1}">სულ</td>` +
      `<td style="${cell};font-weight:600">${escapeHtml(cur)}</td>` +
      `<td style="${cell};font-weight:600;text-align:right">${money(due)}</td></tr>`
    )
    .join('');
  const button =
    `<p style="margin-top:16px"><a href="${escapeHtml(link)}" style="display:inline-block;padding:8px 14px;background:#2563eb;color:#ffffff;border-radius:6px;text-decoration:none">${linkText}</a></p>`;
  const html =
    `<p>${escapeHtml(intro)}</p>` +
    (message ? `<p style="white-space:pre-wrap;border-left:3px solid #ccc;padding-left:12px">${escapeHtml(message)}</p>` : '') +
    `<table style="border-collapse:collapse"><thead><tr>${head}</tr></thead><tbody>${body}${totalRows}</tbody></table>` +
    button;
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
  // One payment statement .xlsx per payment, zipped (lib/payment-statement-export.ts).
  statementsZip: Buffer;
}): Promise<SendResult> {
  const listUuids = [...new Set(input.listUuids.filter(isUuid))];
  const lists = await withRetry(() =>
    prisma.$queryRawUnsafe<Array<{ uuid: string; name: string }>>(
      `SELECT uuid::text AS uuid, name FROM mailing_lists WHERE uuid = ANY($1::uuid[]) AND is_active ORDER BY name`,
      listUuids
    )
  );
  const people = await resolveListRecipients(lists.map((l) => l.uuid));
  // The sender always gets a copy too (decided 2026-12-01), once, even when not on the chosen lists.
  const senderEmail = input.sender.email?.trim();
  if (senderEmail && !people.some((p) => p.email.toLowerCase() === senderEmail.toLowerCase())) {
    people.push({ id: input.sender.id ?? '', email: senderEmail, name: input.sender.name });
  }
  // The log number is taken first so the email can show it (№) and link to it.
  const [{ id: reservedId }] = await withRetry(() =>
    prisma.$queryRawUnsafe<Array<{ id: bigint }>>(`SELECT nextval(pg_get_serial_sequence('payment_report_sends', 'id')) AS id`)
  );
  const reportNo = Number(reservedId);
  const email = buildReportEmail({
    rows: input.rows,
    senderName: input.sender.name || input.sender.email || 'A user',
    message: input.message,
    maxDate: input.maxDate,
    reportNo,
    link: sentReportLink(reportNo),
  });
  // The payment statements (one .xlsx per payment) in one zip, instead of the report table as Excel
  // (decided 2026-11-30). buildReportXlsx stays available for the report table.
  const attachment = {
    filename: `payment-statements-report-${reportNo}.zip`,
    content: input.statementsZip,
    contentType: 'application/zip',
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
         (id, sent_by_id, sent_by_email, sent_by_name, lists, recipients, payment_ids, rows, max_date, subject, message, status)
       VALUES ($12, $1, $2, $3, $4::jsonb, $5::jsonb, $6::text[], $7::jsonb, $8::date, $9, $10, $11)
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
      status,
      reportNo
    )
  );
  return { id: Number(row.id), status, recipients };
}

export type SendLogEntry = {
  id: number;
  sentAt: string;
  sentBy: string | null;
  sentById: string | null;
  sentByEmail: string | null;
  lists: Array<{ uuid: string; name: string }>;
  recipients: SendResult['recipients'];
  paymentIds: string[];
  rows: ReportRow[];
  maxDate: string | null;
  subject: string;
  message: string | null;
  status: SendResult['status'];
};

export async function getReportSendForUser(
  id: number,
  user: { id?: string | null; email?: string | null; role?: string | null },
  adminRoles: string[]
): Promise<SendLogEntry | null> {
  const [send] = await listReportSendsWhere(`WHERE id = $1`, [id]);
  if (!send) return null;
  const isAdmin = adminRoles.includes(String(user.role));
  const email = (user.email || '').toLowerCase();
  const isSender = Boolean(user.id && send.sentById === user.id) || Boolean(email && send.sentByEmail?.toLowerCase() === email);
  const isRecipient = send.recipients.some((r) => (user.id && r.userId === user.id) || (email && r.email.toLowerCase() === email));
  return isAdmin || isSender || isRecipient ? send : null;
}

export async function listReportSends(paymentId?: string | null): Promise<SendLogEntry[]> {
  return paymentId ? listReportSendsWhere(`WHERE $1 = ANY(payment_ids)`, [paymentId]) : listReportSendsWhere('', []);
}

async function listReportSendsWhere(where: string, params: unknown[]): Promise<SendLogEntry[]> {
  const rows = await withRetry(() =>
    prisma.$queryRawUnsafe<any[]>(`SELECT * FROM payment_report_sends ${where} ORDER BY sent_at DESC LIMIT 200`, ...params)
  );
  return rows.map((r) => ({
    id: Number(r.id),
    sentAt: new Date(r.sent_at).toISOString(),
    sentBy: r.sent_by_name || r.sent_by_email,
    sentById: r.sent_by_id ?? null,
    sentByEmail: r.sent_by_email ?? null,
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
