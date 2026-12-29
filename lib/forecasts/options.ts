import { prisma, withRetry } from '@/lib/prisma';

/** Active financial codes (with their tree and bundle flag) for the matrix's code picker. */
export async function loadFinancialCodeOptions() {
  return withRetry(() =>
    prisma.$queryRawUnsafe<Array<{ uuid: string; code: string; name: string; is_income: boolean; parent_uuid: string | null; is_bundle: boolean }>>(
      `SELECT uuid::text AS uuid, rtrim(code, '.') AS code, coalesce(validation, code) AS name, coalesce(is_income, false) AS is_income,
              parent_uuid::text AS parent_uuid, coalesce(is_bundle, false) AS is_bundle
         FROM financial_codes WHERE coalesce(is_active, true)
        ORDER BY string_to_array(rtrim(code, '.'), '.')::int[]`
    )
  );
}

/** The project a forecast belongs to. */
export async function loadProjectHeader(projectUuid: string) {
  const [p] = await withRetry(() =>
    prisma.$queryRawUnsafe<any[]>(
      `SELECT p.project_uuid::text AS project_uuid, p.project_name, p.project_index, p.value, cur.code AS currency,
              COALESCE(ins.insider_name, ins.name) AS insider_name, ctr.name AS counteragent_name
         FROM projects p
         LEFT JOIN currencies cur ON cur.uuid = p.currency_uuid
         LEFT JOIN counteragents ins ON ins.counteragent_uuid = p.insider_uuid
         LEFT JOIN counteragents ctr ON ctr.counteragent_uuid = p.counteragent_uuid
        WHERE p.project_uuid = $1::uuid`,
      projectUuid
    )
  );
  if (!p) return null;
  return {
    projectUuid: p.project_uuid as string,
    projectName: p.project_name as string,
    projectIndex: p.project_index as string | null,
    value: p.value === null ? null : Number(p.value),
    currency: p.currency as string | null,
    insiderName: p.insider_name as string | null,
    counteragentName: p.counteragent_name as string | null,
  };
}
