// app/dictionaries/counteragents/api/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma, withRetry } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { reparseByCounteragentInn } from "@/lib/bank-import/reparse";
import { rebindWaybillsByInn } from "@/lib/waybills/rebind";
import { requireAuth, isAuthError } from "@/lib/auth-guard";

export const revalidate = 0;

const normalizeIdentificationNumber = (value: string | null | undefined) => {
  if (!value) return null;
  const digits = String(value).replace(/\D/g, "");
  if (!digits) return null;
  if (digits.length === 10) return `0${digits}`;
  return digits;
};

const normalizeInsiderFlag = (value: unknown): boolean => {
  return value === true;
};

// Default cost code: a cost financial code (is_income = false) without child codes. Waybills from this
// counteragent get it as their financial code when imported (database trigger on rs_waybills_in_api).
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function validateDefaultCostFc(raw: unknown): Promise<{ value?: string | null; error?: string }> {
  if (raw === undefined) return { value: undefined };
  if (raw === null || raw === '') return { value: null };
  const uuid = String(raw).trim();
  if (!UUID_RE.test(uuid)) return { error: 'Invalid default cost code' };
  const rows = await prisma.$queryRaw<Array<{ is_income: boolean | null; has_children: boolean }>>`
    SELECT f.is_income, EXISTS (SELECT 1 FROM financial_codes c WHERE c.parent_uuid = f.uuid) AS has_children
      FROM financial_codes f WHERE f.uuid = ${uuid}::uuid`;
  if (rows.length === 0) return { error: 'Default cost code not found' };
  if (rows[0].is_income || rows[0].has_children) {
    return { error: 'The default cost code must be a cost code (not income) without child codes' };
  }
  return { value: uuid };
}

// Adds default_cost_fc ("code name") for display next to default_cost_fc_uuid.
async function enrichWithDefaultCostFc<T extends { default_cost_fc_uuid?: string | null }>(rows: T[]): Promise<Array<T & { default_cost_fc: string | null }>> {
  const uuids = Array.from(new Set(rows.map((r) => r.default_cost_fc_uuid).filter((v): v is string => !!v)));
  const codes = uuids.length
    ? await prisma.financial_codes.findMany({ where: { uuid: { in: uuids } }, select: { uuid: true, code: true, name: true } })
    : [];
  const labels = new Map(codes.map((c) => [c.uuid, `${c.code} ${c.name}`]));
  return rows.map((r) => ({ ...r, default_cost_fc: r.default_cost_fc_uuid ? labels.get(r.default_cost_fc_uuid) ?? null : null }));
}

// Map Prisma (snake_case) to API JSON
function toApi(row: any) {
  return {
    id: Number(row.id),
    createdAt: row.created_at?.toISOString() ?? null,
    updatedAt: row.updated_at?.toISOString() ?? null,
    ts: row.ts?.toISOString() ?? null,

    name: row.name,
    identification_number: row.identification_number,
    birth_or_incorporation_date: row.birth_or_incorporation_date
      ? new Date(row.birth_or_incorporation_date).toISOString().slice(0, 10)
      : null,
    entityType: row.entity_type,
    sex: row.sex,
    pension_scheme: row.pension_scheme,
    country: row.country,
    address_line_1: row.address_line_1,
    address_line_2: row.address_line_2,
    zip_code: row.zip_code,
    iban: row.iban,
    swift: row.swift,
    director: row.director,
    director_id: row.director_id,
    email: row.email,
    phone: row.phone,
    oris_id: row.oris_id,
    default_cost_fc_uuid: row.default_cost_fc_uuid ?? null,
    default_cost_fc: row.default_cost_fc ?? null,

    counteragent: row.counteragent,
    country_uuid: row.country_uuid,
    entity_type_uuid: row.entity_type_uuid,
    counteragent_uuid: row.counteragent_uuid,
    internal_number: row.internal_number ?? null,
    is_active: row.is_active ?? true,
    is_emploee: row.is_emploee ?? null,
    was_emploee: row.was_emploee ?? null,
    insider: row.insider ?? false,
    insider_uuid: row.insider_uuid ?? null,
    insider_name: row.insider_name ?? null,
  };
}

async function enrichWithInsiderName<T extends { insider_uuid?: string | null; insider_name?: string | null; insider?: boolean | null; name?: string | null }>(rows: T[]): Promise<Array<T & { insider_name: string | null }>> {
  const insiderUuids = Array.from(
    new Set(rows.map((r) => r.insider_uuid).filter((v): v is string => Boolean(v)))
  );

  if (insiderUuids.length === 0) {
    return rows.map((row) => ({
      ...row,
      insider_name: row.insider_name ?? (row.insider ? (row.name ?? null) : null),
    }));
  }

  const insiderRows = await withRetry(() => prisma.counteragents.findMany({
    where: { counteragent_uuid: { in: insiderUuids } },
    select: {
      counteragent_uuid: true,
      counteragent: true,
      name: true,
      insider_name: true,
    },
  }));

  const insiderMap = new Map<string, string>();
  insiderRows.forEach((row) => {
    insiderMap.set(row.counteragent_uuid, row.insider_name || row.counteragent || row.name || row.counteragent_uuid);
  });

  return rows.map((row) => ({
    ...row,
    insider_name:
      row.insider_uuid
        ? insiderMap.get(row.insider_uuid) ?? row.insider_name ?? row.insider_uuid
        : row.insider_name ?? (row.insider ? (row.name ?? null) : null),
  }));
}

async function resolveStoredInsiderName(params: {
  insider?: boolean | null;
  insider_uuid?: string | null;
  insider_name?: string | null;
  fallbackName?: string | null;
}): Promise<string | null> {
  const insiderFlag = Boolean(params.insider);
  const insiderUuid = params.insider_uuid ?? null;

  if (insiderFlag) {
    const explicit = (params.insider_name ?? '').trim();
    if (explicit) return explicit;
    const own = (params.fallbackName ?? '').trim();
    return own || null;
  }

  if (!insiderUuid) return null;

  const linked = await withRetry(() => prisma.counteragents.findFirst({
    where: { counteragent_uuid: insiderUuid },
    select: { counteragent: true, name: true, insider_name: true },
  }));

  const label = (linked?.insider_name ?? linked?.counteragent ?? linked?.name ?? '').trim();
  return label || null;
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const isEmployeeFilter = searchParams.get('is_emploee');
    
    const where: any = {};
    if (isEmployeeFilter === 'true') {
      where.is_emploee = true;
    }
    
    const rows = await withRetry(() => prisma.counteragents.findMany({
      where,
      orderBy: { id: "asc" },
      select: {
        id: true,
        created_at: true,
        updated_at: true,
        ts: true,

        name: true,
        identification_number: true,
        birth_or_incorporation_date: true,
        entity_type: true,
        sex: true,
        pension_scheme: true,
        country: true,
        address_line_1: true,
        address_line_2: true,
        zip_code: true,
        iban: true,
        swift: true,
        director: true,
        director_id: true,
        email: true,
        phone: true,
        oris_id: true,
        default_cost_fc_uuid: true,

        counteragent: true,
        country_uuid: true,
        entity_type_uuid: true,
        counteragent_uuid: true,
        internal_number: true,
        is_active: true,
        is_emploee: true,
        was_emploee: true,
        insider: true,
        insider_uuid: true,
        insider_name: true,
      },
    }));
    const rowsWithInsiderName = await enrichWithDefaultCostFc(await enrichWithInsiderName(rows));
    return NextResponse.json(rowsWithInsiderName.map(toApi), { status: 200 });
  } catch (err: any) {
    console.error("GET /counteragents/api failed:", err);
    return NextResponse.json({ error: err.message ?? "Server error" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  try {
    const body = await req.json();

    const defaultCostFc = await validateDefaultCostFc(body.default_cost_fc_uuid);
    if (defaultCostFc.error) return NextResponse.json({ error: defaultCostFc.error }, { status: 400 });

    const normalizedIdentificationNumber = normalizeIdentificationNumber(body.identification_number);
    if (normalizedIdentificationNumber) {
      const existing = await prisma.counteragents.findFirst({
        where: { identification_number: normalizedIdentificationNumber },
        select: { id: true },
      });
      if (existing) {
        return NextResponse.json(
          { error: "This identification number already exists" },
          { status: 409 }
        );
      }
    }

    // Generate UUID for counteragent_uuid using crypto
    const counteragent_uuid = crypto.randomUUID();
    const normalizedInsider = normalizeInsiderFlag(body.insider);

    const insiderName = await resolveStoredInsiderName({
      insider: normalizedInsider,
      insider_uuid: body.insider_uuid,
      insider_name: body.insider_name,
      fallbackName: body.name,
    });

    const created = await prisma.counteragents.create({
      data: {
        counteragent_uuid,
        name: body.name?.trim(),
        identification_number: normalizedIdentificationNumber,
        birth_or_incorporation_date: body.birth_or_incorporation_date
          ? new Date(body.birth_or_incorporation_date)
          : null,
        sex: body.sex ?? null,
        pension_scheme: body.pension_scheme ?? null,
        // Don't set entity_type or country - they are auto-populated by trigger from UUIDs
        address_line_1: body.address_line_1 ?? null,
        address_line_2: body.address_line_2 ?? null,
        zip_code: body.zip_code ?? null,
        iban: body.iban ?? null,
        swift: body.swift ?? null,
        director: body.director ?? null,
        director_id: body.director_id ?? null,
        email: body.email ?? null,
        phone: body.phone ?? null,
        oris_id: body.oris_id ?? null,
        default_cost_fc_uuid: defaultCostFc.value ?? null,

        // Only set UUIDs - triggers will populate the name fields
        country_uuid: body.country_uuid ?? null,
        entity_type_uuid: body.entity_type_uuid ?? null,
        is_active: body.is_active ?? true,
        is_emploee: body.is_emploee ?? null,
        was_emploee: body.was_emploee ?? null,
        insider: normalizedInsider,
        insider_uuid: body.insider_uuid ?? null,
        insider_name: insiderName,
        updated_at: new Date(),
      },
      select: {
        id: true,
      },
    });

    // Auto-generate internal_number based on ID (format: ICE000001, ICE000002, etc.)
    const idStr = created.id.toString();
    const zeros = '0'.repeat(Math.max(0, 6 - idStr.length));
    const internalNumber = `ICE${zeros}${idStr}`;

    // Update the record with internal_number and fetch complete data
    const updated = await prisma.counteragents.update({
      where: { id: created.id },
      data: { internal_number: internalNumber },
      select: {
        id: true,
        created_at: true,
        updated_at: true,
        ts: true,

        name: true,
        identification_number: true,
        birth_or_incorporation_date: true,
        entity_type: true,
        sex: true,
        pension_scheme: true,
        country: true,
        address_line_1: true,
        address_line_2: true,
        zip_code: true,
        iban: true,
        swift: true,
        director: true,
        director_id: true,
        email: true,
        phone: true,
        oris_id: true,
        default_cost_fc_uuid: true,

        counteragent: true,
        country_uuid: true,
        entity_type_uuid: true,
        counteragent_uuid: true,
        internal_number: true,
        insider: true,
        insider_uuid: true,
        insider_name: true,
        is_emploee: true,
        was_emploee: true,
      },
    });

    // Log audit for the creation
    await logAudit({
      table: "counteragents",
      recordId: updated.id,
      action: "create",
    });

    let reparseSummary: { updated: number; byTable: Record<string, number> } | null = null;
    let waybillRebind: { updated: number } | null = null;
    if (normalizedIdentificationNumber) {
      try {
        reparseSummary = await reparseByCounteragentInn([normalizedIdentificationNumber]);
      } catch (reparseError) {
        console.error('[POST /counteragents] Auto-reparse by INN failed:', reparseError);
      }
      if (updated.counteragent_uuid) {
        try {
          waybillRebind = await rebindWaybillsByInn(normalizedIdentificationNumber, updated.counteragent_uuid as string);
        } catch (waybillError) {
          console.error('[POST /counteragents] Waybill rebind by INN failed:', waybillError);
        }
      }
    }

    const updatedWithInsiderName = await enrichWithDefaultCostFc(await enrichWithInsiderName([updated]));
    return NextResponse.json(
      {
        ...toApi(updatedWithInsiderName[0]),
        reparse: reparseSummary,
        waybillRebind,
      },
      { status: 201 }
    );
  } catch (err: any) {
    console.error("POST /counteragents/api failed:", err);

    if (err?.code === 'P2002' && Array.isArray(err?.meta?.target) && err.meta.target.includes('insider')) {
      return NextResponse.json(
        { error: 'Insider unique constraint is still active in the database. Apply latest migrations and retry.' },
        { status: 409 }
      );
    }
    
    // PostgreSQL unique constraint violation
    if (err.code === '23505' && err.meta?.target?.includes('identification_number')) {
      return NextResponse.json(
        { error: "This identification number already exists" },
        { status: 409 }
      );
    }
    
    return NextResponse.json({ error: err.message ?? "Server error" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    
    if (!id) {
      return NextResponse.json({ error: "Missing id parameter" }, { status: 400 });
    }

    const body = await req.json();

    const defaultCostFc = await validateDefaultCostFc(body.default_cost_fc_uuid);
    if (defaultCostFc.error) return NextResponse.json({ error: defaultCostFc.error }, { status: 400 });

    if (Object.prototype.hasOwnProperty.call(body, 'identification_number')) {
      const normalizedIdentificationNumber = normalizeIdentificationNumber(body.identification_number);
      if (normalizedIdentificationNumber) {
        const existing = await prisma.counteragents.findFirst({
          where: {
            identification_number: normalizedIdentificationNumber,
            id: { not: BigInt(id) },
          },
          select: { id: true },
        });
        if (existing) {
          return NextResponse.json(
            { error: "This identification number already exists" },
            { status: 409 }
          );
        }
      }
      body.identification_number = normalizedIdentificationNumber;
    }
    
    // Fetch existing record for change tracking
    const existing = await prisma.counteragents.findUnique({
      where: { id: BigInt(id) },
      select: {
        id: true,
        name: true,
        identification_number: true,
        birth_or_incorporation_date: true,
        entity_type: true,
        sex: true,
        pension_scheme: true,
        country: true,
        address_line_1: true,
        address_line_2: true,
        zip_code: true,
        iban: true,
        swift: true,
        director: true,
        director_id: true,
        email: true,
        phone: true,
        oris_id: true,
        default_cost_fc_uuid: true,
        country_uuid: true,
        entity_type_uuid: true,
        internal_number: true,
        is_active: true,
        is_emploee: true,
        was_emploee: true,
        insider: true,
        insider_uuid: true,
        insider_name: true,
      },
    });

    if (!existing) {
      return NextResponse.json({ error: "Counteragent not found" }, { status: 404 });
    }

    // Build changes object for audit
    const changes: Record<string, { from: any; to: any }> = {};

    const normalizedInsider = body.insider !== undefined
      ? normalizeInsiderFlag(body.insider)
      : existing.insider;

    const insiderName = await resolveStoredInsiderName({
      insider: normalizedInsider,
      insider_uuid: body.insider_uuid !== undefined ? body.insider_uuid : existing.insider_uuid,
      insider_name: body.insider_name !== undefined ? body.insider_name : existing.insider_name,
      fallbackName: body.name !== undefined ? body.name : existing.name,
    });
    
    // Track changes only for fields we actually update
    // Note: entity_type, country, counteragent are auto-populated by triggers from UUIDs
    const fieldMap: Record<string, keyof typeof body> = {
      name: 'name',
      identification_number: 'identification_number',
      birth_or_incorporation_date: 'birth_or_incorporation_date',
      sex: 'sex',
      pension_scheme: 'pension_scheme',
      address_line_1: 'address_line_1',
      address_line_2: 'address_line_2',
      zip_code: 'zip_code',
      iban: 'iban',
      swift: 'swift',
      director: 'director',
      director_id: 'director_id',
      email: 'email',
      phone: 'phone',
      oris_id: 'oris_id',
      default_cost_fc_uuid: 'default_cost_fc_uuid',
      country_uuid: 'country_uuid',
      entity_type_uuid: 'entity_type_uuid',
      internal_number: 'internal_number',
      is_active: 'is_active',
      is_emploee: 'is_emploee',
      was_emploee: 'was_emploee',
      insider: 'insider',
      insider_uuid: 'insider_uuid',
      insider_name: 'insider_name',
    };

    if ((existing as any).insider_name !== insiderName) {
      changes.insider_name = { from: (existing as any).insider_name ?? null, to: insiderName };
    }

    Object.entries(fieldMap).forEach(([dbField, bodyField]) => {
      if (bodyField in body) {
        const oldVal = (existing as any)[dbField];
        const newVal = body[bodyField];
        
        // Convert dates for comparison
        const oldCompare = oldVal instanceof Date ? oldVal.toISOString().slice(0, 10) : oldVal;
        const newCompare = newVal;
        
        if (oldCompare !== newCompare) {
          changes[dbField] = { from: oldCompare, to: newCompare };
        }
      }
    });

    // Add human-readable labels for UUID changes
    if (changes.country_uuid) {
      changes.country_uuid_label = {
        from: existing.country || 'N/A',
        to: body.country || 'N/A'
      };
    }
    if (changes.entity_type_uuid) {
      changes.entity_type_uuid_label = {
        from: existing.entity_type || 'N/A',
        to: body.entity_type || 'N/A'
      };
    }

    // Update the record
    const updated = await prisma.counteragents.update({
        where: { id: BigInt(id) },
        data: {
          name: body.name !== undefined ? body.name?.trim() : undefined,
          identification_number: body.identification_number !== undefined ? body.identification_number : undefined,
          birth_or_incorporation_date: body.birth_or_incorporation_date !== undefined
            ? (body.birth_or_incorporation_date ? new Date(body.birth_or_incorporation_date) : null)
            : undefined,
          sex: body.sex !== undefined ? body.sex : undefined,
          pension_scheme: body.pension_scheme !== undefined ? body.pension_scheme : undefined,
          // Don't update entity_type or country - they are auto-populated by trigger from UUIDs
          address_line_1: body.address_line_1 !== undefined ? body.address_line_1 : undefined,
          address_line_2: body.address_line_2 !== undefined ? body.address_line_2 : undefined,
          zip_code: body.zip_code !== undefined ? body.zip_code : undefined,
          iban: body.iban !== undefined ? body.iban : undefined,
          swift: body.swift !== undefined ? body.swift : undefined,
          director: body.director !== undefined ? body.director : undefined,
          director_id: body.director_id !== undefined ? body.director_id : undefined,
          email: body.email !== undefined ? body.email : undefined,
          phone: body.phone !== undefined ? body.phone : undefined,
          oris_id: body.oris_id !== undefined ? body.oris_id : undefined,
          default_cost_fc_uuid: defaultCostFc.value,
          // Only update UUIDs - triggers will populate the name fields
          country_uuid: body.country_uuid !== undefined ? body.country_uuid : undefined,
          entity_type_uuid: body.entity_type_uuid !== undefined ? body.entity_type_uuid : undefined,
          internal_number: body.internal_number !== undefined ? body.internal_number : undefined,
          is_active: body.is_active !== undefined ? body.is_active : undefined,
          is_emploee: body.is_emploee !== undefined ? body.is_emploee : undefined,
          was_emploee: body.was_emploee !== undefined ? body.was_emploee : undefined,
          insider: body.insider !== undefined ? normalizedInsider : undefined,
          insider_uuid: body.insider_uuid !== undefined ? body.insider_uuid : undefined,
          insider_name: insiderName,
        },
        select: {
          id: true,
          created_at: true,
          updated_at: true,
          ts: true,
          name: true,
          identification_number: true,
          birth_or_incorporation_date: true,
          entity_type: true,
          sex: true,
          pension_scheme: true,
          country: true,
          address_line_1: true,
          address_line_2: true,
          zip_code: true,
          iban: true,
          swift: true,
          director: true,
          director_id: true,
          email: true,
          phone: true,
          oris_id: true,
          default_cost_fc_uuid: true,
          counteragent: true,
          country_uuid: true,
          entity_type_uuid: true,
          counteragent_uuid: true,
          internal_number: true,
          is_active: true,
          is_emploee: true,
          was_emploee: true,
          insider: true,
          insider_uuid: true,
          insider_name: true,
        },
      });

    console.log('[AUDIT DEBUG] Changes detected:', Object.keys(changes).length, changes);

    // Log audit if there were changes
    if (Object.keys(changes).length > 0) {
      const recordId = typeof updated.id === "bigint" ? updated.id : BigInt(updated.id);
      console.log('[AUDIT DEBUG] Calling logAudit with:', { table: "counteragents", recordId, action: "update" });
      await logAudit({ 
        table: "counteragents", 
        recordId, 
        action: "update",
        changes 
      });
      console.log('[AUDIT DEBUG] logAudit completed');
    } else {
      console.log('[AUDIT DEBUG] No changes detected, skipping audit log');
    }

    const reparseInns = Array.from(
      new Set(
        [
          normalizeIdentificationNumber(existing.identification_number as string | null | undefined),
          normalizeIdentificationNumber(body.identification_number as string | null | undefined),
        ].filter((value): value is string => Boolean(value))
      )
    );

    let reparseSummary: { updated: number; byTable: Record<string, number> } | null = null;
    let waybillRebind: { updated: number } | null = null;
    if (reparseInns.length > 0) {
      try {
        reparseSummary = await reparseByCounteragentInn(reparseInns);
      } catch (reparseError) {
        console.error('[PATCH /counteragents] Auto-reparse by INN failed:', reparseError);
      }
      if (updated.counteragent_uuid) {
        const rebindInn = normalizeIdentificationNumber(body.identification_number as string | null | undefined)
          ?? normalizeIdentificationNumber(existing.identification_number as string | null | undefined);
        if (rebindInn) {
          try {
            waybillRebind = await rebindWaybillsByInn(rebindInn, updated.counteragent_uuid as string);
          } catch (waybillError) {
            console.error('[PATCH /counteragents] Waybill rebind by INN failed:', waybillError);
          }
        }
      }
    }

    const updatedWithInsiderName = await enrichWithDefaultCostFc(await enrichWithInsiderName([updated]));
    return NextResponse.json(
      {
        ...toApi(updatedWithInsiderName[0]),
        reparse: reparseSummary,
        waybillRebind,
      },
      { status: 200 }
    );
  } catch (err: any) {
    console.error("PATCH /counteragents failed:", err);

    if (err?.code === 'P2002' && Array.isArray(err?.meta?.target) && err.meta.target.includes('insider')) {
      return NextResponse.json(
        { error: 'Insider unique constraint is still active in the database. Apply latest migrations and retry.' },
        { status: 409 }
      );
    }
    
    // PostgreSQL unique constraint violation
    if (err.code === '23505' && err.meta?.target?.includes('identification_number')) {
      return NextResponse.json(
        { error: "This identification number already exists" },
        { status: 409 }
      );
    }
    
    return NextResponse.json({ error: err.message ?? "Server error" }, { status: 500 });
  }
}




