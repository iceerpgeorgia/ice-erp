import { prisma, withRetry } from '@/lib/prisma';
import { computePnl, type PnlLine, type PnlResult, type PnlRule } from './engine';

// Forecasts (a project's planned P&L): database access. Tables from migrations
// 20261202120000_project_pnl + 20261202130000_rename_pnl_to_forecasts.

export const RULES: PnlRule[] = ['amount', 'per_floor', 'per_container', 'percent_costs', 'percent_sales', 'markup', 'subtotal', 'unit_price', 'share'];

export type ForecastLine = PnlLine & { sortOrder: number };
export type GroupSpec = {
  model?: string | null;
  capacity_kg?: number | null;
  speed_ms?: number | null;
  stops?: number | null;
  doors?: number | null;
  is_ff?: boolean | null;
  shaft_width_mm?: number | null;
  shaft_depth_mm?: number | null;
  travel_mm?: number | null;
  overhead_mm?: number | null;
  pit_mm?: number | null;
  car_width_mm?: number | null;
  car_depth_mm?: number | null;
  car_height_mm?: number | null;
  door_width_mm?: number | null;
  door_height_mm?: number | null;
  door_type?: string | null;
  manufacturing_standard?: string | null;
};
export type ForecastGroup = {
  key: string; // the group's uuid once saved
  name: string;
  sortOrder: number;
  quantity: number;
  floors: number;
  containers: number;
  values: Record<string, number | null>;
  spec: GroupSpec;
  jobNames: string[];
};
/** The markup % lives on each markup row, not here (`project_forecasts.markup_pct` is no longer used). */
export type ForecastSettings = { vatPct: number; roundTo: number; notes: string | null };
export type ForecastDoc = {
  uuid: string;
  projectUuid: string;
  templateName: string | null;
  settings: ForecastSettings;
  lines: ForecastLine[];
  groups: ForecastGroup[];
  updatedAt: string | null;
  updatedBy: string | null;
};

const num = (v: unknown, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

const mapLine = (r: any): ForecastLine => ({
  key: r.line_key,
  label: r.label,
  rule: r.rule === 'percent' ? 'percent_costs' : r.rule,
  value: num(r.value),
  baseKeys: r.base_keys || [],
  multiplier: num(r.multiplier, 1),
  includeMarkup: !!r.include_markup,
  financialCodeUuid: r.financial_code_uuid || null,
  parentKey: r.parent_key || null,
  isIncome: !!r.fc_is_income,
  sortOrder: num(r.sort_order),
});

// Lines with their financial code's income flag (income codes are never costs).
const LINES_SELECT = (table: string) =>
  `SELECT l.*, coalesce(fc.is_income, false) AS fc_is_income FROM ${table} l LEFT JOIN financial_codes fc ON fc.uuid = l.financial_code_uuid`;

/** Sets each line's income flag from its financial code (never trusted from the browser). */
export async function withIncomeFlags<T extends ForecastLine>(lines: T[]): Promise<T[]> {
  const uuids = [...new Set(lines.map((l) => l.financialCodeUuid).filter((u): u is string => !!u))];
  const rows = uuids.length
    ? await withRetry(() => prisma.$queryRawUnsafe<Array<{ uuid: string; is_income: boolean }>>(
        `SELECT uuid::text AS uuid, coalesce(is_income, false) AS is_income FROM financial_codes WHERE uuid = ANY($1::uuid[])`, uuids))
    : [];
  const income = new Map(rows.map((r) => [r.uuid, r.is_income]));
  return lines.map((l) => ({ ...l, isIncome: !!(l.financialCodeUuid && income.get(l.financialCodeUuid)) }));
}

/** Lines must have unique keys, a known rule, base lines that exist, and no loop. */
export function validateLines(lines: ForecastLine[]): string | null {
  const keys = new Set<string>();
  for (const l of lines) {
    if (!l.key || !/^[a-z0-9_]{1,40}$/.test(l.key)) return `Line key "${l.key}" must be 1-40 lowercase letters, digits or _`;
    if (keys.has(l.key)) return `Two lines have the key "${l.key}"`;
    keys.add(l.key);
    if (!l.label?.trim()) return `Line "${l.key}" needs a name`;
    if (!RULES.includes(l.rule)) return `Line "${l.label}" has an unknown rule`;
    if (!Number.isFinite(Number(l.value))) return `Line "${l.label}" has an invalid value`;
  }
  const byKey = new Map(lines.map((l) => [l.key, l]));
  for (const l of lines) {
    for (const b of l.baseKeys || []) if (!keys.has(b)) return `Line "${l.label}" sums a line that does not exist (${b})`;
    if ((l.rule === 'percent' || l.rule === 'percent_costs' || l.rule === 'subtotal') && !(l.baseKeys || []).length) return `Line "${l.label}" needs rows to sum`;
    if (l.parentKey && !keys.has(l.parentKey)) return `Line "${l.label}" sits under a line that does not exist (${l.parentKey})`;
    if (l.rule === 'share' && !l.parentKey) return `Line "${l.label}" is a share, so it must sit under a bundle code`;
    if (l.isIncome && l.parentKey && !byKey.get(l.parentKey)?.isIncome) return `Income code "${l.label}" cannot sit under a cost row`;
    // no loops in the tree
    const seen = new Set<string>([l.key]);
    let p = l.parentKey ? byKey.get(l.parentKey) : undefined;
    while (p) {
      if (seen.has(p.key)) return `Line "${l.label}" sits under itself`;
      seen.add(p.key);
      p = p.parentKey ? byKey.get(p.parentKey) : undefined;
    }
  }
  const incomeRoots = lines.filter((l) => l.isIncome && !(l.parentKey && byKey.get(l.parentKey)?.isIncome));
  if (incomeRoots.length > 1) return `Only one income row is allowed (with its bundle payments); found ${incomeRoots.map((l) => l.label).join(', ')}`;
  try {
    computePnl(lines, [{ key: 'check', name: 'check', quantity: 1, floors: 1, containers: 1 }], { vatPct: 0, roundTo: 0 });
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
  return null;
}

export type TemplateSummary = { uuid: string; name: string; lineCount: number; updatedAt: string; updatedBy: string | null };

export async function listTemplates(): Promise<TemplateSummary[]> {
  const rows = await withRetry(() =>
    prisma.$queryRawUnsafe<any[]>(
      `SELECT t.uuid::text AS uuid, t.name, t.updated_at, t.updated_by, count(l.uuid) AS line_count
         FROM forecast_templates t LEFT JOIN forecast_template_lines l ON l.template_uuid = t.uuid
        WHERE t.is_active GROUP BY t.uuid ORDER BY t.name`
    )
  );
  return rows.map((r) => ({
    uuid: r.uuid,
    name: r.name,
    lineCount: num(r.line_count),
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : '',
    updatedBy: r.updated_by ?? null,
  }));
}

export async function loadTemplate(templateUuid: string): Promise<{ name: string; lines: ForecastLine[] } | null> {
  const [t] = await withRetry(() => prisma.$queryRawUnsafe<any[]>(`SELECT name FROM forecast_templates WHERE uuid = $1::uuid AND is_active`, templateUuid));
  if (!t) return null;
  const rows = await withRetry(() =>
    prisma.$queryRawUnsafe<any[]>(`${LINES_SELECT('forecast_template_lines')} WHERE l.template_uuid = $1::uuid AND l.is_active ORDER BY l.sort_order, l.line_key`, templateUuid)
  );
  return { name: t.name, lines: rows.map(mapLine) };
}

export async function createTemplate(name: string, by: string | null): Promise<string> {
  const [t] = await withRetry(() =>
    prisma.$queryRawUnsafe<any[]>(`INSERT INTO forecast_templates (name, created_by, updated_by) VALUES ($1, $2, $2) RETURNING uuid::text AS uuid`, name.trim(), by)
  );
  return t.uuid;
}

/** Renames and/or replaces a template's matrix. Values and factors are never stored in a template. */
export async function saveTemplate(templateUuid: string, lines: ForecastLine[], name: string | null, by: string | null) {
  await prisma.$transaction(async (tx) => {
    if (name !== null) {
      await tx.$executeRawUnsafe(`UPDATE forecast_templates SET name = $2, updated_at = now(), updated_by = $3 WHERE uuid = $1::uuid`, templateUuid, name.trim(), by);
    }
    await tx.$executeRawUnsafe(`UPDATE forecast_templates SET updated_at = now(), updated_by = $2 WHERE uuid = $1::uuid`, templateUuid, by);
    await tx.$executeRawUnsafe(`DELETE FROM forecast_template_lines WHERE template_uuid = $1::uuid`, templateUuid);
    for (const [i, l] of lines.entries()) {
      await tx.$executeRawUnsafe(
        `INSERT INTO forecast_template_lines (template_uuid, line_key, label, rule, value, base_keys, multiplier, include_markup, financial_code_uuid, sort_order, updated_by, parent_key)
         VALUES ($1::uuid, $2, $3, $4, $5, $6::text[], $7, $8, $9::uuid, $10, $11, $12)`,
        // A markup row's rows (base_keys) are part of the template; its % is set per forecast (the template keeps 0).
        templateUuid, l.key, l.label.trim(), l.rule, 0, l.baseKeys || [], 1, !!l.includeMarkup, l.financialCodeUuid || null, (i + 1) * 10, by, l.parentKey || null
      );
    }
  });
}

export async function deleteTemplate(templateUuid: string) {
  // Forecasts keep their own copy of the rows and the template's name; only the template goes.
  await prisma.$executeRawUnsafe(`UPDATE forecast_templates SET is_active = false WHERE uuid = $1::uuid`, templateUuid);
}

export async function loadForecast(projectUuid: string): Promise<ForecastDoc | null> {
  const [f] = await withRetry(() =>
    prisma.$queryRawUnsafe<any[]>(`SELECT * FROM project_forecasts WHERE project_uuid = $1::uuid`, projectUuid)
  );
  if (!f) return null;
  const [lines, groups] = await Promise.all([
    withRetry(() => prisma.$queryRawUnsafe<any[]>(`${LINES_SELECT('project_forecast_lines')} WHERE l.forecast_uuid = $1::uuid ORDER BY l.sort_order, l.line_key`, f.uuid)),
    withRetry(() => prisma.$queryRawUnsafe<any[]>(`SELECT * FROM project_forecast_groups WHERE forecast_uuid = $1::uuid ORDER BY sort_order, name`, f.uuid)),
  ]);
  return {
    uuid: f.uuid,
    projectUuid: f.project_uuid,
    templateName: f.template_name ?? null,
    settings: { vatPct: num(f.vat_pct), roundTo: num(f.round_to), notes: f.notes ?? null },
    lines: lines.map(mapLine),
    groups: groups.map((g) => ({
      key: g.uuid,
      name: g.name,
      sortOrder: num(g.sort_order),
      quantity: num(g.quantity),
      floors: num(g.floors),
      containers: num(g.containers),
      values: g.line_values || {},
      spec: g.spec || {},
      jobNames: g.job_names || [],
    })),
    updatedAt: f.updated_at ? new Date(f.updated_at).toISOString() : null,
    updatedBy: f.updated_by ?? null,
  };
}

/** New forecast for a project, copied from a named template (its name is kept on the forecast). */
export async function createForecast(projectUuid: string, templateUuid: string, by: string | null): Promise<void> {
  const [t] = await withRetry(() => prisma.$queryRawUnsafe<any[]>(`SELECT name FROM forecast_templates WHERE uuid = $1::uuid AND is_active`, templateUuid));
  if (!t) throw new Error('Choose a template first');
  await prisma.$transaction(async (tx) => {
    const [f] = await tx.$queryRawUnsafe<any[]>(
      `INSERT INTO project_forecasts (project_uuid, template_uuid, template_name, created_by, updated_by) VALUES ($1::uuid, $2::uuid, $3, $4, $4)
       ON CONFLICT (project_uuid) DO NOTHING RETURNING uuid`,
      projectUuid, templateUuid, t.name, by
    );
    if (!f) return; // already exists
    await tx.$executeRawUnsafe(
      `INSERT INTO project_forecast_lines (forecast_uuid, line_key, label, rule, value, base_keys, multiplier, include_markup, financial_code_uuid, sort_order, parent_key)
       SELECT $1::uuid, line_key, label, rule, value, base_keys, multiplier, include_markup, financial_code_uuid, sort_order, parent_key
         FROM forecast_template_lines WHERE template_uuid = $2::uuid AND is_active`,
      f.uuid, templateUuid
    );
  });
}

const isUuid = (v: unknown) => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);

/** Saves the whole forecast document: settings, the matrix and the lift groups. */
export async function saveForecast(projectUuid: string, doc: Pick<ForecastDoc, 'settings' | 'lines' | 'groups'>, by: string | null) {
  await prisma.$transaction(async (tx) => {
    const [f] = await tx.$queryRawUnsafe<any[]>(
      `UPDATE project_forecasts SET vat_pct = $2, round_to = $3, notes = $4, updated_at = now(), updated_by = $5
        WHERE project_uuid = $1::uuid RETURNING uuid`,
      projectUuid, num(doc.settings.vatPct), num(doc.settings.roundTo), doc.settings.notes || null, by
    );
    if (!f) throw new Error('This project has no forecast yet');
    await tx.$executeRawUnsafe(`DELETE FROM project_forecast_lines WHERE forecast_uuid = $1::uuid`, f.uuid);
    for (const [i, l] of doc.lines.entries()) {
      await tx.$executeRawUnsafe(
        `INSERT INTO project_forecast_lines (forecast_uuid, line_key, label, rule, value, base_keys, multiplier, include_markup, financial_code_uuid, sort_order, parent_key)
         VALUES ($1::uuid, $2, $3, $4, $5, $6::text[], $7, $8, $9::uuid, $10, $11)`,
        f.uuid, l.key, l.label.trim(), l.rule, num(l.value), l.baseKeys || [], num(l.multiplier, 1), !!l.includeMarkup, l.financialCodeUuid || null, (i + 1) * 10, l.parentKey || null
      );
    }
    const keep = doc.groups.map((g) => g.key).filter(isUuid);
    await tx.$executeRawUnsafe(
      `DELETE FROM project_forecast_groups WHERE forecast_uuid = $1::uuid AND NOT (uuid = ANY($2::uuid[]))`,
      f.uuid, keep
    );
    const lineKeys = new Set(doc.lines.map((l) => l.key));
    for (const [i, g] of doc.groups.entries()) {
      const values = Object.fromEntries(
        Object.entries(g.values || {}).filter(([k, v]) => lineKeys.has(k) && v !== null && v !== undefined && Number.isFinite(Number(v))).map(([k, v]) => [k, Number(v)])
      );
      const params = [g.name.trim() || `Group ${i + 1}`, (i + 1) * 10, Math.max(0, Math.round(num(g.quantity))), Math.round(num(g.floors)), num(g.containers), JSON.stringify(values), JSON.stringify(g.spec || {}), (g.jobNames || []).map((s) => s.trim()).filter(Boolean)];
      if (isUuid(g.key)) {
        await tx.$executeRawUnsafe(
          `UPDATE project_forecast_groups SET name = $3, sort_order = $4, quantity = $5, floors = $6, containers = $7, line_values = $8::jsonb, spec = $9::jsonb, job_names = $10::text[]
            WHERE uuid = $1::uuid AND forecast_uuid = $2::uuid`,
          g.key, f.uuid, ...params
        );
      } else {
        await tx.$executeRawUnsafe(
          `INSERT INTO project_forecast_groups (forecast_uuid, name, sort_order, quantity, floors, containers, line_values, spec, job_names)
           VALUES ($1::uuid, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9::text[])`,
          f.uuid, ...params
        );
      }
    }
  });
}

export function computeForecast(doc: Pick<ForecastDoc, 'settings' | 'lines' | 'groups'>): PnlResult {
  return computePnl(doc.lines, doc.groups, doc.settings);
}

/** All projects that have a forecast, with their totals. */
export async function listForecasts() {
  const rows = await withRetry(() =>
    prisma.$queryRawUnsafe<any[]>(
      `SELECT f.project_uuid::text AS project_uuid, p.project_name, p.project_index, cur.code AS currency, COALESCE(ca.insider_name, ca.name) AS insider_name, f.template_name, f.updated_at, f.updated_by
         FROM project_forecasts f
         JOIN projects p ON p.project_uuid = f.project_uuid
         LEFT JOIN currencies cur ON cur.uuid = p.currency_uuid
         LEFT JOIN counteragents ca ON ca.counteragent_uuid = p.insider_uuid
        ORDER BY f.updated_at DESC`
    )
  );
  const out = [];
  for (const r of rows) {
    const doc = await loadForecast(r.project_uuid);
    let totals = { totalPrice: 0, totalCost: 0, totalProfit: 0, marginPct: 0, totalQuantity: 0 };
    try {
      if (doc) totals = computeForecast(doc);
    } catch {
      // a broken matrix shows zeros in the list; the forecast page shows the error
    }
    out.push({
      templateName: r.template_name ?? null,
      projectUuid: r.project_uuid,
      projectName: r.project_name,
      projectIndex: r.project_index,
      currency: r.currency,
      insiderName: r.insider_name,
      groups: doc?.groups.length ?? 0,
      units: totals.totalQuantity,
      totalPrice: totals.totalPrice,
      totalCost: totals.totalCost,
      totalProfit: totals.totalProfit,
      marginPct: totals.marginPct,
      updatedAt: r.updated_at,
      updatedBy: r.updated_by,
    });
  }
  return out;
}
