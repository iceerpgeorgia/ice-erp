import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, isAuthError } from '@/lib/auth-guard';
import { prisma, withRetry } from '@/lib/prisma';
import { logAudit } from '@/lib/audit';
import { ACT_FIELDS, isActFieldKey, type ActFieldOwner } from '@/lib/handovers/act-fields';

export const dynamic = 'force-dynamic';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Saves the handover act fields the user filled in on the Handovers page (the print form refuses
// with ACT_FIELDS_MISSING while they are blank). Project fields go to `projects`, customer and
// contractor fields to their `counteragents` row. Body: { projectUuid, values: { 'customer.director': '…', … } }.
export async function PUT(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;

  const body = await req.json().catch(() => ({}));
  const projectUuid = String(body?.projectUuid || '').trim();
  const rawValues = body?.values && typeof body.values === 'object' ? (body.values as Record<string, unknown>) : {};
  if (!UUID_REGEX.test(projectUuid)) {
    return NextResponse.json({ error: 'Valid projectUuid is required' }, { status: 400 });
  }

  const updates: Record<ActFieldOwner, Record<string, string>> = { project: {}, customer: {}, insider: {} };
  for (const [key, raw] of Object.entries(rawValues)) {
    if (!isActFieldKey(key)) return NextResponse.json({ error: `Unknown field ${key}` }, { status: 400 });
    const value = String(raw ?? '').trim();
    if (!value) return NextResponse.json({ error: `${key} is empty` }, { status: 400 });
    const field = ACT_FIELDS.find((f) => f.key === key)!;
    updates[field.owner][field.column] = value;
  }

  const rows = await withRetry(() =>
    prisma.$queryRawUnsafe<Array<{ customer_uuid: string | null; insider_uuid: string | null }>>(
      `SELECT p.counteragent_uuid::text AS customer_uuid, p.insider_uuid::text AS insider_uuid
         FROM projects p WHERE p.project_uuid = $1::uuid`,
      projectUuid,
    ),
  );
  const project = rows[0];
  if (!project) return NextResponse.json({ error: 'Project not found' }, { status: 404 });

  const targets: Array<{ owner: ActFieldOwner; table: 'projects' | 'counteragents'; keyColumn: string; uuid: string | null }> = [
    { owner: 'project', table: 'projects', keyColumn: 'project_uuid', uuid: projectUuid },
    { owner: 'customer', table: 'counteragents', keyColumn: 'counteragent_uuid', uuid: project.customer_uuid },
    { owner: 'insider', table: 'counteragents', keyColumn: 'counteragent_uuid', uuid: project.insider_uuid },
  ];

  try {
    for (const target of targets) {
      const set = updates[target.owner];
      const columns = Object.keys(set);
      if (columns.length === 0) continue;
      if (!target.uuid) {
        return NextResponse.json({ error: `The project has no ${target.owner === 'customer' ? 'counteragent' : 'insider'}` }, { status: 409 });
      }
      // Columns come from ACT_FIELDS only, never from the request.
      const before = await withRetry(() =>
        prisma.$queryRawUnsafe<Array<Record<string, string | null>>>(
          `SELECT ${columns.map((c) => `"${c}"`).join(', ')} FROM ${target.table} WHERE ${target.keyColumn} = $1::uuid`,
          target.uuid,
        ),
      );
      const assignments = columns.map((c, i) => `"${c}" = $${i + 2}`).join(', ');
      await withRetry(() =>
        prisma.$executeRawUnsafe(
          `UPDATE ${target.table} SET ${assignments}, updated_at = NOW() WHERE ${target.keyColumn} = $1::uuid`,
          target.uuid,
          ...columns.map((c) => set[c]),
        ),
      );
      await logAudit({
        table: target.table,
        recordId: target.uuid!,
        action: 'update',
        changes: Object.fromEntries(
          columns.map((c) => [c, { from: before[0]?.[c] ?? null, to: set[c] }]).concat([['source', 'Handover act' as any]]),
        ),
      });
    }
  } catch (error: any) {
    const message = String(error?.message || error);
    if (message.includes('23505') || /unique/i.test(message)) {
      return NextResponse.json(
        { error: 'This identification code already belongs to another counteragent.' },
        { status: 409 },
      );
    }
    console.error('PUT /api/handovers/act-fields error:', error);
    return NextResponse.json({ error: message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
