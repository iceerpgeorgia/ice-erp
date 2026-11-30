import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, isAuthError } from '@/lib/auth-guard';
import { LIST_ADMIN_ROLES } from '@/lib/mailing-lists';
import { getReportSendForUser } from '@/lib/payment-report-send';
import { parseBankExportFiles, sendBankExport } from '@/lib/bank-export-send';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

// POST { reportId, files: [{ insiderUuid, insiderName, rows }] }: after payments of a sent report are
// confirmed in the Payments Report, email one BOG bank file per insider (rows built in the browser like
// "Export BOG format") to the list chosen for "Bank export after confirmation", and log it.
// Only payments of that report are accepted, and only by someone who may open the report.
export async function POST(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  const body = await req.json().catch(() => ({}));
  const reportId = Number(body?.reportId);
  if (!Number.isInteger(reportId) || reportId <= 0) return NextResponse.json({ error: 'reportId is required' }, { status: 400 });
  const { files, error } = parseBankExportFiles(body?.files);
  if (!files) return NextResponse.json({ error }, { status: 400 });

  const user = auth.user as { id?: string; email?: string | null; name?: string | null; role?: string | null };
  try {
    const report = await getReportSendForUser(reportId, user, LIST_ADMIN_ROLES);
    if (!report) return NextResponse.json({ error: 'Report not found, or it was not sent to you' }, { status: 404 });
    const inReport = new Set(report.paymentIds);
    const outside = files.flatMap((f) => f.rows.map((r) => String(r[10]))).filter((id) => !inReport.has(id));
    if (outside.length > 0) {
      return NextResponse.json({ error: `Not in report №${reportId}: ${Array.from(new Set(outside)).join(', ')}` }, { status: 400 });
    }
    const result = await sendBankExport({
      reportId,
      sender: { id: user.id ?? null, email: user.email ?? null, name: user.name ?? null },
      files,
    });
    if ('error' in result) return NextResponse.json(result, { status: 422 });
    return NextResponse.json(result, { status: 201 });
  } catch (err: any) {
    console.error('[payments-report/bank-export] POST error', err);
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}
