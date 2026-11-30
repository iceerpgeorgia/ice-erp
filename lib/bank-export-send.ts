import * as XLSX from 'xlsx';
import { prisma, withRetry } from '@/lib/prisma';
import { sendEmail } from '@/lib/payment-notifications';
import { getEmailTypeRecipients } from '@/lib/mailing-lists';
import { getAppBaseUrl } from '@/lib/app-url';

// BOG bank files sent after payments of a sent report are confirmed. The Payments Report builds the
// rows exactly like its "Bank XLSX → Export BOG format" (asking for missing IBANs and sender accounts),
// grouped by insider; this module turns each group into a .xlsx, emails all of them in one message to
// the list chosen for the "bank_export" automatic email, and logs it in bank_export_sends.
export const BOG_HEADERS = [
  'გამგზავნის ანგარიშის ნომერი',
  'დოკუმენტის ნომერი',
  'მიმღები ბანკის კოდი(არასავალდებულო)',
  'მიმღების ანგარიშის ნომერი',
  'მიმღების დასახელება',
  'მიმღების საიდენტიფიკაციო კოდი',
  'დანიშნულება',
  'თანხა',
  'ხელფასი',
  'გადარიცხვის მეთოდი',
  'დამატებითი ინფორმაცია',
];
const AMOUNT_COLUMN = 7;
const PAYMENT_ID_COLUMN = 10;

export type BankExportFile = { insiderUuid: string | null; insiderName: string; rows: Array<Array<string | number>> };

/** Validates the files from the browser: 11 columns per row, a numeric amount and a payment ID. */
export function parseBankExportFiles(value: unknown): { files?: BankExportFile[]; error?: string } {
  if (!Array.isArray(value) || value.length === 0) return { error: 'No bank file rows' };
  const files: BankExportFile[] = [];
  for (const raw of value as any[]) {
    const rows = Array.isArray(raw?.rows) ? raw.rows : [];
    if (rows.length === 0) continue;
    for (const row of rows) {
      if (!Array.isArray(row) || row.length !== BOG_HEADERS.length) return { error: 'Each bank row needs 11 columns' };
      if (typeof row[AMOUNT_COLUMN] !== 'number' || !Number.isFinite(row[AMOUNT_COLUMN])) return { error: 'Bank row amount must be a number' };
      if (!String(row[PAYMENT_ID_COLUMN] ?? '').trim()) return { error: 'Bank row without a payment ID' };
    }
    files.push({
      insiderUuid: typeof raw?.insiderUuid === 'string' ? raw.insiderUuid : null,
      insiderName: String(raw?.insiderName || 'No insider').slice(0, 200),
      rows: rows.map((row: any[]) => row.map((cell, i) => (i === AMOUNT_COLUMN ? Number(cell) : String(cell ?? '')))),
    });
  }
  return files.length ? { files } : { error: 'No bank file rows' };
}

const safeFilePart = (value: string) => value.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, '_').slice(0, 60) || 'insider';

export function buildBogXlsx(rows: Array<Array<string | number>>): Buffer {
  const sheet = XLSX.utils.aoa_to_sheet([BOG_HEADERS, ...rows]);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Sheet1');
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

export type BankExportResult = {
  id: number;
  status: 'sent' | 'partial' | 'failed';
  files: Array<{ insiderName: string; fileName: string; payments: number }>;
  recipients: Array<{ userId: string; email: string; name: string | null; status: 'sent' | 'failed'; error?: string }>;
};

export async function sendBankExport(input: {
  reportId: number | null;
  sender: { id: string | null; email: string | null; name: string | null };
  files: BankExportFile[];
}): Promise<BankExportResult | { error: string }> {
  const people = await getEmailTypeRecipients('bank_export');
  if (people.length === 0) {
    return { error: 'No mailing list is chosen for "Bank export after confirmation" (Admin → Mailing Lists → Automatic emails), or it has no members.' };
  }
  const day = new Date().toISOString().slice(0, 10);
  const files = input.files.map((file) => ({
    ...file,
    fileName: `Bank_of_Georgia_${safeFilePart(file.insiderName)}_${day}.xlsx`,
  }));
  const paymentIds = Array.from(new Set(files.flatMap((f) => f.rows.map((r) => String(r[PAYMENT_ID_COLUMN])))));
  const senderName = input.sender.name || input.sender.email || 'A user';
  const total = (rows: BankExportFile['rows']) =>
    rows.reduce((sum, row) => sum + Number(row[AMOUNT_COLUMN] || 0), 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const reportPart = input.reportId ? ` (რეპორტი №${input.reportId})` : '';
  const subject = `ICE ERP: ბანკის ფაილი დადასტურებული გადახდებისთვის${reportPart} — ${paymentIds.length} გადახდა`;
  const lines = files.map((f) => `${f.insiderName}: ${f.rows.length} გადახდა, ${total(f.rows)} GEL — ${f.fileName}`);
  const link = input.reportId ? `${getAppBaseUrl()}/dictionaries/payments-report?sentReport=${input.reportId}` : null;
  const intro = `გადახდები დაადასტურა: ${senderName}${reportPart}. თან ერთვის Bank of Georgia-ს ფაილი თითოეული ინსაიდერისთვის.`;
  const text = [intro, '', ...lines, ...(link ? ['', `რეპორტის გახსნა: ${link}`] : [])].join('\n');
  const escape = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const html =
    `<p>${escape(intro)}</p><ul>${lines.map((l) => `<li>${escape(l)}</li>`).join('')}</ul>` +
    (link ? `<p><a href="${escape(link)}">რეპორტის გახსნა Payments Report-ში</a></p>` : '');
  const attachments = files.map((f) => ({
    filename: f.fileName,
    content: buildBogXlsx(f.rows),
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  }));

  const recipients: BankExportResult['recipients'] = [];
  for (const person of people) {
    try {
      await sendEmail({ to: person.email, subject, text, html, fromName: 'ICE ERP Payments', attachments });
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
  const sent = recipients.filter((r) => r.status === 'sent').length;
  const status: BankExportResult['status'] = sent === 0 ? 'failed' : sent === recipients.length ? 'sent' : 'partial';

  const [row] = await withRetry(() =>
    prisma.$queryRawUnsafe<Array<{ id: bigint }>>(
      `INSERT INTO bank_export_sends (report_id, sent_by_id, sent_by_email, sent_by_name, payment_ids, files, recipients, status)
       VALUES ($1, $2, $3, $4, $5::text[], $6::jsonb, $7::jsonb, $8)
       RETURNING id`,
      input.reportId,
      input.sender.id,
      input.sender.email,
      input.sender.name,
      paymentIds,
      JSON.stringify(files),
      JSON.stringify(recipients),
      status
    )
  );
  return {
    id: Number(row.id),
    status,
    files: files.map((f) => ({ insiderName: f.insiderName, fileName: f.fileName, payments: f.rows.length })),
    recipients,
  };
}

/** Bank files sent for the given reports, for the admin log. */
export async function listBankExportsByReport(reportIds: number[]) {
  if (reportIds.length === 0) return [];
  const rows = await withRetry(() =>
    prisma.$queryRawUnsafe<any[]>(
      `SELECT id, report_id, sent_at, sent_by_name, sent_by_email, payment_ids, files, recipients, status
         FROM bank_export_sends WHERE report_id = ANY($1::bigint[]) ORDER BY sent_at`,
      reportIds
    )
  );
  return rows.map((r) => ({
    id: Number(r.id),
    reportId: r.report_id == null ? null : Number(r.report_id),
    sentAt: new Date(r.sent_at).toISOString(),
    sentBy: r.sent_by_name || r.sent_by_email,
    paymentIds: r.payment_ids ?? [],
    files: (r.files ?? []).map((f: any) => ({ insiderName: f.insiderName, fileName: f.fileName, payments: (f.rows ?? []).length })),
    recipients: r.recipients ?? [],
    status: r.status as 'sent' | 'partial' | 'failed',
  }));
}
