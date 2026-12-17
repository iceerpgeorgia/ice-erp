import { NextRequest, NextResponse } from 'next/server';
import * as XLSX from 'xlsx';
import { prisma } from '@/lib/prisma';
import { requireAuth, isAuthError } from '@/lib/auth-guard';
import { getRequiredInsider } from '@/lib/required-insider';
import { logAudit } from '@/lib/audit';
import { classifyLine } from '@/lib/oris-export/entries';
import { loadOrisLines } from '@/lib/oris-export/load-lines';
import { normalizeProject1630 } from '@/lib/oris-export/project-1630';

export const revalidate = 0;
export const maxDuration = 60;

const PROBLEM = 'Project has no ORIS 1630 account';
const isIsoDate = (value: string | null): value is string => !!value && /^\d{4}-\d{2}-\d{2}$/.test(value);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Column headers of the file; the upload finds the columns by these names.
const COL_PROJECT = 'Project';
const COL_UUID = 'Project UUID';
const COL_LINES = 'Lines';
const COL_AMOUNT = 'Amount';
const COL_1630 = 'ORIS 1630';

/**
 * Projects whose waybill lines in the ORIS export are held back for "Project has no ORIS 1630 account".
 * GET ?from=yyyy-mm-dd&to=yyyy-mm-dd → .xlsx: project label, project UUID, lines, amount, empty ORIS 1630 column.
 * POST (multipart, field "file")     → writes the filled accounts to projects.oris_1630 (only where empty).
 */
export async function GET(request: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;

  const { searchParams } = new URL(request.url);
  const from = searchParams.get('from');
  const to = searchParams.get('to');
  if (!isIsoDate(from) || !isIsoDate(to) || from > to) {
    return NextResponse.json({ error: 'Give a valid period: from and to as yyyy-mm-dd' }, { status: 400 });
  }

  try {
    const insider = await getRequiredInsider();
    const lines = await loadOrisLines(insider.insiderUuid, from, to);
    const projects = new Map<string, { lines: number; amount: number }>();
    for (const line of lines) {
      const { problems } = classifyLine(line);
      if (!problems.includes(PROBLEM) || !line.projectUuid) continue;
      const current = projects.get(line.projectUuid) ?? { lines: 0, amount: 0 };
      current.lines += 1;
      current.amount += line.total;
      projects.set(line.projectUuid, current);
    }

    const uuids = Array.from(projects.keys());
    const labels = uuids.length
      ? await prisma.$queryRawUnsafe<Array<{ project_uuid: string; label: string }>>(
          `SELECT p.project_uuid::text AS project_uuid,
                  concat_ws(' | ', p.project_name, nullif(p.project_index, ''), c.name) AS label
             FROM projects p LEFT JOIN counteragents c ON c.counteragent_uuid = p.counteragent_uuid
            WHERE p.project_uuid = ANY($1::uuid[])`,
          uuids
        )
      : [];
    const labelOf = new Map(labels.map((l) => [l.project_uuid, l.label]));

    const rows = Array.from(projects.entries())
      .sort((a, b) => b[1].amount - a[1].amount)
      .map(([uuid, p]) => ({
        [COL_PROJECT]: labelOf.get(uuid) ?? '',
        [COL_UUID]: uuid,
        [COL_LINES]: p.lines,
        [COL_AMOUNT]: Math.round(p.amount * 100) / 100,
        [COL_1630]: '',
      }));
    const sheet = XLSX.utils.json_to_sheet(rows, { header: [COL_PROJECT, COL_UUID, COL_LINES, COL_AMOUNT, COL_1630] });
    sheet['!cols'] = [{ wch: 60 }, { wch: 38 }, { wch: 8 }, { wch: 12 }, { wch: 16 }];
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Projects');
    const buffer = XLSX.write(book, { type: 'buffer', bookType: 'xlsx', compression: true }) as Buffer;
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="Projects_without_ORIS_1630_${from}_${to}.xlsx"`,
      },
    });
  } catch (error) {
    console.error('[ORIS-EXPORT] Project 1630 template failed', error);
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Download failed' }, { status: 500 });
  }
}

type Skipped = { row: number; supplier: string; reason: string };

export async function POST(request: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;

  try {
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof Blob)) return NextResponse.json({ error: 'Choose an Excel file' }, { status: 400 });

    const book = XLSX.read(Buffer.from(await file.arrayBuffer()), { type: 'buffer' });
    const sheet = book.Sheets[book.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '', raw: false });
    if (rows.length === 0 || !(COL_UUID in rows[0]) || !(COL_1630 in rows[0])) {
      return NextResponse.json(
        { error: `The file needs the columns "${COL_UUID}" and "${COL_1630}" (use the downloaded file).` },
        { status: 400 }
      );
    }

    // "supplier" holds the project label here, so the page can show both uploads the same way.
    const skipped: Skipped[] = [];
    const wanted = new Map<string, { row: number; supplier: string; account: string }>();
    rows.forEach((r, index) => {
      const row = index + 2; // Excel row number (row 1 is the header)
      const label = String(r[COL_PROJECT] ?? '').trim();
      const uuid = String(r[COL_UUID] ?? '').trim().toLowerCase();
      const typed = String(r[COL_1630] ?? '').trim();
      if (!typed) return; // left empty: nothing to fill
      if (!UUID_RE.test(uuid)) return skipped.push({ row, supplier: label, reason: 'No valid project UUID' });
      const account = normalizeProject1630(typed);
      if (!account) {
        return skipped.push({ row, supplier: label, reason: `"${typed}" is not an ORIS 1630 account (write it like 1 6 30 2492)` });
      }
      const earlier = wanted.get(uuid);
      if (earlier && earlier.account !== account) {
        return skipped.push({ row, supplier: label, reason: `Same project given two accounts (${earlier.account} in row ${earlier.row})` });
      }
      wanted.set(uuid, { row, supplier: label, account });
    });

    const uuids = Array.from(wanted.keys());
    const existing = uuids.length
      ? await prisma.$queryRawUnsafe<Array<{ id: bigint; project_uuid: string; oris_1630: string | null }>>(
          `SELECT id, project_uuid::text AS project_uuid, nullif(btrim(oris_1630), '') AS oris_1630
             FROM projects WHERE project_uuid = ANY($1::uuid[])`,
          uuids
        )
      : [];
    const byUuid = new Map(existing.map((p) => [p.project_uuid.toLowerCase(), p]));

    let updated = 0;
    let unchanged = 0;
    for (const [uuid, w] of wanted) {
      const project = byUuid.get(uuid);
      if (!project) {
        skipped.push({ row: w.row, supplier: w.supplier, reason: 'Project not found' });
        continue;
      }
      if (project.oris_1630 === w.account) {
        unchanged += 1;
        continue;
      }
      if (project.oris_1630) {
        skipped.push({ row: w.row, supplier: w.supplier, reason: `Already has ORIS 1630 ${project.oris_1630}; change it on the Projects page` });
        continue;
      }
      // Only while still empty, in case someone set it meanwhile.
      const changed = await prisma.$executeRawUnsafe(
        `UPDATE projects SET oris_1630 = $1, updated_at = now()
          WHERE id = $2 AND nullif(btrim(oris_1630), '') IS NULL`,
        w.account,
        project.id
      );
      if (changed === 0) {
        skipped.push({ row: w.row, supplier: w.supplier, reason: 'Was given an ORIS 1630 account meanwhile; check it on the Projects page' });
        continue;
      }
      await logAudit({
        table: 'projects',
        recordId: project.id,
        action: 'update',
        changes: { oris_1630: { from: null, to: w.account }, source: 'ORIS export: projects file' },
      });
      updated += 1;
    }

    skipped.sort((a, b) => a.row - b.row);
    return NextResponse.json({ updated, unchanged, skipped });
  } catch (error) {
    console.error('[ORIS-EXPORT] Project 1630 upload failed', error);
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Upload failed' }, { status: 500 });
  }
}
