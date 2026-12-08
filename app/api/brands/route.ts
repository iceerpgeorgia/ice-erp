import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import type { BrandType } from '@/types/brand';
import { requireAuth, isAuthError } from '@/lib/auth-guard';
import { createBrandSchema, updateBrandSchema, formatZodErrors } from '@/lib/api-schemas';

// Brands of lifts (jobs.brand_uuid). Managed on the Brands page (/dictionaries/brands).
// A brand is never deleted: deactivating hides it from every brand dropdown, jobs keep it.

/** Another brand with the same name, ignoring case and spaces at the ends. */
async function sameName(name: string, exceptId?: number) {
  const rows = (await prisma.$queryRaw`
    SELECT id, is_active FROM brands
     WHERE lower(trim(name)) = lower(trim(${name}))
       AND (${exceptId ?? null}::bigint IS NULL OR id <> ${exceptId ?? null}::bigint)
     LIMIT 1
  `) as Array<{ id: bigint; is_active: boolean }>;
  return rows[0] ?? null;
}

const duplicateMessage = (active: boolean) =>
  active
    ? 'A brand with this name already exists.'
    : 'A deactivated brand has this name. Show deactivated brands and activate it instead.';

// GET: the active brands (for dropdowns). ?all=1 (signed in): every brand with its counteragents,
// active flag and the number of jobs using it, for the Brands page.
export async function GET(req: NextRequest) {
  const all = new URL(req.url).searchParams.get('all') === '1';
  try {
    if (all) {
      const auth = await requireAuth();
      if (isAuthError(auth)) return auth;
      const rows = (await prisma.$queryRaw`
        SELECT b.id, b.uuid::text AS uuid, b.name, b.is_active, b.counteragent_uuids::text[] AS counteragent_uuids,
               b.created_at, b.updated_at,
               (SELECT count(*) FROM jobs j WHERE j.brand_uuid = b.uuid)::int AS job_count
          FROM brands b
         ORDER BY lower(b.name)
      `) as any[];
      return NextResponse.json(
        rows.map((b) => ({
          id: Number(b.id),
          uuid: b.uuid,
          name: b.name,
          isActive: !!b.is_active,
          counteragentUuids: b.counteragent_uuids ?? [],
          jobCount: Number(b.job_count ?? 0),
          createdAt: b.created_at,
          updatedAt: b.updated_at,
        }))
      );
    }

    const brands = await prisma.$queryRaw`
      SELECT id, uuid, name FROM brands WHERE is_active = true ORDER BY name ASC
    `;
    const serialized: BrandType[] = (brands as any[]).map((brand: any) => ({
      id: Number(brand.id),
      uuid: brand.uuid,
      name: brand.name,
    }));
    return NextResponse.json(serialized);
  } catch (error: any) {
    console.error('GET /api/brands error:', error);
    return NextResponse.json({ error: error?.message || 'Failed to fetch brands' }, { status: 500 });
  }
}

// POST { name, counteragentUuids? }: a new active brand.
export async function POST(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  try {
    const parsed = createBrandSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation failed', details: formatZodErrors(parsed.error) }, { status: 400 });
    }
    const { name, counteragentUuids: uuids } = parsed.data;
    const existing = await sameName(name);
    if (existing) return NextResponse.json({ error: duplicateMessage(existing.is_active) }, { status: 409 });

    const result = (await prisma.$queryRaw`
      INSERT INTO brands (name, counteragent_uuids)
      VALUES (${name}, ${uuids}::uuid[])
      RETURNING id, uuid::text AS uuid
    `) as any[];
    return NextResponse.json({ id: Number(result[0].id), uuid: result[0].uuid });
  } catch (error: any) {
    console.error('POST /api/brands error:', error);
    return NextResponse.json({ error: error?.message || 'Failed to create brand' }, { status: 500 });
  }
}

// PUT { id, name, counteragentUuids?, isActive? }: rename, change counteragents, (re)activate.
export async function PUT(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  try {
    const parsed = updateBrandSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation failed', details: formatZodErrors(parsed.error) }, { status: 400 });
    }
    const { id, name, counteragentUuids, isActive } = parsed.data;
    const existing = await sameName(name, id);
    if (existing) return NextResponse.json({ error: duplicateMessage(existing.is_active) }, { status: 409 });

    const updated = (await prisma.$queryRaw`
      UPDATE brands
         SET name = ${name},
             counteragent_uuids = COALESCE(${counteragentUuids ?? null}::uuid[], counteragent_uuids),
             is_active = COALESCE(${isActive ?? null}::boolean, is_active),
             updated_at = CURRENT_TIMESTAMP
       WHERE id = ${id}
       RETURNING id
    `) as any[];
    if (!updated.length) return NextResponse.json({ error: 'Brand not found' }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('PUT /api/brands error:', error);
    return NextResponse.json({ error: error?.message || 'Failed to update brand' }, { status: 500 });
  }
}

// DELETE ?id=: deactivate (jobs keep the brand; it is no longer offered in dropdowns).
export async function DELETE(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  try {
    const id = Number(new URL(req.url).searchParams.get('id'));
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: 'Brand ID is required' }, { status: 400 });
    }
    await prisma.$queryRaw`
      UPDATE brands SET is_active = false, updated_at = CURRENT_TIMESTAMP WHERE id = ${id}
    `;
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('DELETE /api/brands error:', error);
    return NextResponse.json({ error: error?.message || 'Failed to delete brand' }, { status: 500 });
  }
}
