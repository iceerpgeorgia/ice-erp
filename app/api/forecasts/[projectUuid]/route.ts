import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, isAuthError } from '@/lib/auth-guard';
import { createForecast, loadForecast, saveForecast, validateLines, withIncomeFlags, type ForecastDoc } from '@/lib/forecasts/store';
import { loadFinancialCodeOptions, loadProjectHeader } from '@/lib/forecasts/options';

export const dynamic = 'force-dynamic';

const isUuid = (v: string) => /^[0-9a-f-]{36}$/i.test(v);

// GET: the project, its forecast (null when it has none yet) and the financial codes for the matrix.
export async function GET(_req: NextRequest, { params }: { params: { projectUuid: string } }) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  if (!isUuid(params.projectUuid)) return NextResponse.json({ error: 'Invalid project' }, { status: 400 });
  try {
    const project = await loadProjectHeader(params.projectUuid);
    if (!project) return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    const forecast = await loadForecast(params.projectUuid);
    const financialCodes = await loadFinancialCodeOptions();
    return NextResponse.json({ project, forecast, financialCodes });
  } catch (err: any) {
    console.error('[forecasts/project] GET error', err);
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}

// POST: create the project's forecast from the template matrix.
export async function POST(req: NextRequest, { params }: { params: { projectUuid: string } }) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  if (!isUuid(params.projectUuid)) return NextResponse.json({ error: 'Invalid project' }, { status: 400 });
  try {
    if (!(await loadProjectHeader(params.projectUuid))) return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    const body = await req.json().catch(() => ({}));
    const templateUuid = typeof body?.templateUuid === 'string' ? body.templateUuid : '';
    if (!isUuid(templateUuid)) return NextResponse.json({ error: 'Choose a template first' }, { status: 400 });
    await createForecast(params.projectUuid, templateUuid, (auth.user as any)?.email ?? null);
    return NextResponse.json({ forecast: await loadForecast(params.projectUuid) }, { status: 201 });
  } catch (err: any) {
    console.error('[forecasts/project] POST error', err);
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}

// PUT { settings, lines, groups }: save the whole forecast.
export async function PUT(req: NextRequest, { params }: { params: { projectUuid: string } }) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  if (!isUuid(params.projectUuid)) return NextResponse.json({ error: 'Invalid project' }, { status: 400 });
  const body = (await req.json().catch(() => ({}))) as Partial<ForecastDoc>;
  if (!body.settings || !Array.isArray(body.lines) || !Array.isArray(body.groups)) {
    return NextResponse.json({ error: 'settings, lines and groups are required' }, { status: 400 });
  }
  body.lines = await withIncomeFlags(body.lines);
  const problem = validateLines(body.lines);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  try {
    await saveForecast(params.projectUuid, body as ForecastDoc, (auth.user as any)?.email ?? null);
    return NextResponse.json({ forecast: await loadForecast(params.projectUuid) });
  } catch (err: any) {
    console.error('[forecasts/project] PUT error', err);
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}
