import { NextRequest, NextResponse } from 'next/server';
import * as XLSX from 'xlsx';
import { requireAuth, isAuthError } from '@/lib/auth-guard';
import { logAudit } from '@/lib/audit';
import { cashErrorResponse } from '@/lib/cash/http';
import { CASH_COLUMNS, parseCashRows } from '@/lib/cash/import-rows';
import { CashError, findExistingCash, insertCash, loadCashLookups, prepareCash } from '@/lib/cash/store';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MAX_ROWS = 2000;
const HEADERS = Object.values(CASH_COLUMNS);

/** GET → the Excel template: an empty Cash sheet, how to fill it, and the names it accepts. */
export async function GET() {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  try {
    const lookups = await loadCashLookups();
    const book = XLSX.utils.book_new();
    const cash = XLSX.utils.aoa_to_sheet([HEADERS]);
    cash['!cols'] = [12, 32, 14, 14, 10, 22, 26, 44, 30].map((wch) => ({ wch }));
    XLSX.utils.book_append_sheet(book, cash, 'Cash');

    const help = XLSX.utils.aoa_to_sheet([
      ['Column', 'What to write', 'Example'],
      [CASH_COLUMNS.date, 'Date of the transaction, dd.mm.yyyy', '05.12.2026'],
      [CASH_COLUMNS.employee, 'Name or tax ID of the employee, as on the Lists sheet', lookups.employees[0]?.name ?? ''],
      [CASH_COLUMNS.company, 'Company the cash belongs to, as on the Lists sheet', lookups.companies[0]?.name ?? ''],
      [CASH_COLUMNS.amount, 'Minus when the employee paid cash out, plus when the employee received cash', -150.5],
      [CASH_COLUMNS.currency, 'Currency code; empty = GEL', 'GEL'],
      [CASH_COLUMNS.counteragent, 'Tax ID of who was paid (optional; taken from the payment when there is a Payment ID)', ''],
      [CASH_COLUMNS.payment, 'Payment ID the cash belongs to (optional; can be set later)', ''],
      [CASH_COLUMNS.description, 'What it was for (optional)', ''],
      [CASH_COLUMNS.comment, 'Comment (optional)', ''],
    ]);
    help['!cols'] = [{ wch: 22 }, { wch: 80 }, { wch: 32 }];
    XLSX.utils.book_append_sheet(book, help, 'How to fill');

    const lines = Math.max(lookups.employees.length, lookups.companies.length, lookups.currencies.length);
    const lists = XLSX.utils.aoa_to_sheet([
      ['Employee', 'Employee tax ID', 'Company', 'Currency'],
      ...Array.from({ length: lines }, (_, i) => [
        lookups.employees[i]?.name ?? '',
        lookups.employees[i]?.taxId ?? '',
        lookups.companies[i]?.name ?? '',
        lookups.currencies[i]?.code ?? '',
      ]),
    ]);
    lists['!cols'] = [{ wch: 36 }, { wch: 18 }, { wch: 16 }, { wch: 10 }];
    XLSX.utils.book_append_sheet(book, lists, 'Lists');

    const buffer = XLSX.write(book, { type: 'buffer', bookType: 'xlsx', compression: true }) as Buffer;
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': 'attachment; filename="Cash_transactions_template.xlsx"',
      },
    });
  } catch (error) {
    return cashErrorResponse(error);
  }
}

/**
 * POST (multipart: file, dryRun, includeExisting) → checks every row; with dryRun "false" saves the
 * rows without errors in one go. Rows already in the ledger are left out unless includeExisting.
 */
export async function POST(request: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  try {
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof Blob)) throw new CashError('Choose an Excel file');
    let rows: Array<Record<string, unknown>>;
    try {
      const book = XLSX.read(Buffer.from(await file.arrayBuffer()), { type: 'buffer' });
      const sheet = book.Sheets['Cash'] ?? book.Sheets[book.SheetNames[0]];
      // blankrows keeps empty rows, so the row numbers shown match Excel's.
      rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '', raw: true, blankrows: true });
    } catch {
      throw new CashError('The file could not be read: use the Excel template');
    }
    const first = rows[0] ?? {};
    const missing = [CASH_COLUMNS.date, CASH_COLUMNS.employee, CASH_COLUMNS.company, CASH_COLUMNS.amount].filter((h) => !(h in first));
    if (missing.length > 0) throw new CashError(`The file has no rows or lacks the columns: ${missing.join(', ')} (use the template)`);

    const parsed = parseCashRows(rows, await loadCashLookups());
    if (parsed.length > MAX_ROWS) throw new CashError(`At most ${MAX_ROWS} rows in one file`);
    const good = parsed.filter((p) => p.input);
    const checked = await prepareCash(good.map((p) => p.input!));
    const ready: Array<{ row: number; label: string; value: Record<string, string | null> }> = [];
    checked.forEach((c, i) => {
      if (c.ok) ready.push({ row: good[i].row, label: good[i].label, value: c.value });
      else good[i].errors.push(c.error);
    });
    const existing = await findExistingCash(ready.map((r) => r.value));
    const errors = parsed.filter((p) => p.errors.length > 0).map((p) => ({ row: p.row, label: p.label, reason: p.errors.join('; ') }));
    const duplicates = ready.filter((_, i) => existing.has(i)).map((r) => ({ row: r.row, label: r.label }));
    const includeExisting = form.get('includeExisting') === 'true';
    const toSave = ready.filter((_, i) => includeExisting || !existing.has(i));

    if (form.get('dryRun') !== 'false') {
      return NextResponse.json({ ready: ready.map((r) => ({ row: r.row, label: r.label })), duplicates, errors });
    }
    const saved = await insertCash(toSave.map((r) => r.value), auth.user.email);
    if (saved.length > 0) {
      await logAudit({
        table: 'cash_transactions',
        recordId: saved[0].id,
        action: 'create',
        changes: { source: 'Cash Excel upload', count: saved.length, ids: saved.map((s) => s.id) },
      });
    }
    return NextResponse.json({ saved: saved.length, errors, duplicates: includeExisting ? [] : duplicates });
  } catch (error) {
    return cashErrorResponse(error);
  }
}
