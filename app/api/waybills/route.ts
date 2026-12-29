import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma, withRetry } from '@/lib/prisma';
import { getInsiderOptions, resolveInsiderSelection } from '@/lib/insider-selection';
import { requireAuth, isAuthError } from '@/lib/auth-guard';
import { syncWaybillPayment } from '@/lib/waybills/sync-waybill-payment';
import { formatActivationDate, parseActivationDateRange } from '@/lib/waybills/activation-date';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const tableExists = async (tableName: string) => {
  const rows = await prisma.$queryRaw<{ regclass: string | null }[]>`
    SELECT to_regclass(${`public.${tableName}`})::text as regclass
  `;
  return Array.isArray(rows) && rows[0]?.regclass !== null;
};

const toNumber = (value: any) => (typeof value === 'bigint' ? Number(value) : value);

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const UUID_FILTER_FIELDS = new Set(['counteragent_uuid', 'driver_uuid', 'project_uuid', 'financial_code_uuid']);
// Fields a waybill can be split on at item level (items may carry their own values).
const SPLIT_FIELDS = new Set(['project_uuid', 'financial_code_uuid', 'corresponding_account']);
const NON_BLANK_FILTER_TOKEN = '__NON_BLANK__';

const isValidUuid = (value: string) => UUID_REGEX.test(value.trim());

const parseMonthBoundary = (value: string | null, mode: 'start' | 'endExclusive') => {
  if (!value) return null;
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}$/.test(trimmed)) return null;
  const [yearStr, monthStr] = trimmed.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) return null;
  if (mode === 'start') {
    return new Date(Date.UTC(year, month - 1, 1));
  }
  return new Date(Date.UTC(year, month, 1));
};

const serializeWaybill = (row: any) => ({
  ...row,
  id: toNumber(row.id),
  check: Boolean(row.project_uuid || row.financial_code_uuid || row.corresponding_account),
  sum: row.sum?.toString() ?? null,
  transportation_sum: row.transportation_sum?.toString() ?? null,
  transportation_cost: row.transportation_cost?.toString() ?? null,
  activation_time: row.activation_time ? new Date(row.activation_time).toISOString() : null,
  date: formatActivationDate(row.activation_time),
  transportation_beginning_time: row.transportation_beginning_time
    ? new Date(row.transportation_beginning_time).toISOString()
    : null,
  submission_time: row.submission_time ? new Date(row.submission_time).toISOString() : null,
  cancellation_time: row.cancellation_time ? new Date(row.cancellation_time).toISOString() : null,
  synced_at: row.synced_at ? new Date(row.synced_at).toISOString() : null,
});

export async function GET(req: NextRequest) {
  try {
    const selection = await resolveInsiderSelection(req);
    const insider = selection.primaryInsider;
    if (!(await tableExists('rs_waybills_in_api'))) {
      return NextResponse.json(
        { error: 'Waybills table is not available yet. Please run migrations.' },
        { status: 503 }
      );
    }
    const { searchParams } = new URL(req.url);
    const limit = Math.min(Number(searchParams.get('limit') || 200), 50000);
    const offset = Math.max(Number(searchParams.get('offset') || 0), 0);
    const search = (searchParams.get('search') || '').trim();
    const includeFacets = searchParams.get('includeFacets') === 'true';
    const facetField = searchParams.get('facetField') || '';
    const facetOnly = searchParams.get('facetOnly') === 'true';
    const countOnly = searchParams.get('countOnly') === 'true';
    const skipCount = searchParams.get('skipCount') === 'true';
    const facetSearch = (searchParams.get('facetSearch') || '').trim();
    const facetLimit = Math.min(
      Math.max(Number(searchParams.get('facetLimit') || 250), 1),
      50000
    );
    const sortColumn = searchParams.get('sortColumn') || '';
    const sortDirection = searchParams.get('sortDirection') === 'asc' ? 'asc' : 'desc';
    const filtersParam = searchParams.get('filters');
    const periodFromParam = searchParams.get('periodFrom');
    const periodToParam = searchParams.get('periodTo');
    const missingCounteragents = searchParams.get('missingCounteragents') === 'true';
    const exportAll = searchParams.get('exportAll') === 'true';

    const periodFromDate = parseMonthBoundary(periodFromParam, 'start');
    const periodToExclusiveDate = parseMonthBoundary(periodToParam, 'endExclusive');

    const periodRangeClause: Prisma.rs_waybills_in_apiWhereInput | null =
      periodFromDate && periodToExclusiveDate
        ? { activation_time: { gte: periodFromDate, lt: periodToExclusiveDate } }
        : periodFromDate
          ? { activation_time: { gte: periodFromDate } }
          : periodToExclusiveDate
            ? { activation_time: { lt: periodToExclusiveDate } }
            : null;

    const allowedFilterFields = new Set([
      'waybill_no',
      'state',
      'condition',
      'category',
      'type',
      'counteragent_name',
      'counteragent_inn',
      'vat',
      'sum',
      'driver',
      'vehicle',
      'activation_time',
      'date',
      'period',
      'rs_id',
      'transportation_sum',
      'transportation_cost',
      'shipping_address',
      'departure_address',
      'project_uuid',
      'financial_code_uuid',
      'corresponding_account',
      'check',
      'transportation_beginning_time',
      'submission_time',
      'cancellation_time',
      'note',
    ]);

    const allowedSortColumns = new Set([
      'waybill_no',
      'state',
      'condition',
      'category',
      'type',
      'counteragent_name',
      'counteragent_inn',
      'vat',
      'sum',
      'driver',
      'vehicle',
      'activation_time',
      'date',
      'period',
      'rs_id',
      'transportation_sum',
      'transportation_cost',
      'shipping_address',
      'departure_address',
      'project_uuid',
      'financial_code_uuid',
      'corresponding_account',
      'transportation_beginning_time',
      'submission_time',
      'cancellation_time',
      'note',
      'id',
    ]);

    const baseSearch: Prisma.rs_waybills_in_apiWhereInput = search
      ? {
          OR: [
            { waybill_no: { contains: search, mode: Prisma.QueryMode.insensitive } },
            { counteragent: { contains: search, mode: Prisma.QueryMode.insensitive } },
            { counteragent_inn: { contains: search, mode: Prisma.QueryMode.insensitive } },
            { counteragent_name: { contains: search, mode: Prisma.QueryMode.insensitive } },
            { driver: { contains: search, mode: Prisma.QueryMode.insensitive } },
            { driver_id: { contains: search, mode: Prisma.QueryMode.insensitive } },
            { vehicle: { contains: search, mode: Prisma.QueryMode.insensitive } },
            { rs_id: { contains: search, mode: Prisma.QueryMode.insensitive } },
          ],
        }
      : {};

    let parsedFilterEntries: Array<[string, unknown]> = [];
    if (filtersParam) {
      try {
        const parsed = JSON.parse(filtersParam);
        parsedFilterEntries = (Array.isArray(parsed)
          ? parsed
          : Object.entries(parsed || {})) as Array<[string, unknown]>;
      } catch {
        parsedFilterEntries = [];
      }
    }

    // Parse advanced (text condition) filters
    const advancedFiltersParam = searchParams.get('advancedFilters');
    type ParsedAdvancedFilter = { mode: string; operator: string; value?: string };
    let parsedAdvancedFilters: Array<[string, ParsedAdvancedFilter]> = [];
    if (advancedFiltersParam) {
      try {
        const parsed = JSON.parse(advancedFiltersParam);
        parsedAdvancedFilters = (Array.isArray(parsed) ? parsed : []) as Array<[string, ParsedAdvancedFilter]>;
      } catch {
        parsedAdvancedFilters = [];
      }
    }

    const buildFilterClauses = async (
      excludeColumnKey?: string
    ): Promise<Prisma.rs_waybills_in_apiWhereInput[]> => {
      const clauses: Prisma.rs_waybills_in_apiWhereInput[] = [];

      const entries = parsedFilterEntries
        .filter(([key]) => allowedFilterFields.has(key))
        .map(([key, values]) => {
          const list = Array.isArray(values) ? values : [];
          const normalized = list
            .filter((value) => value !== null && value !== undefined)
            .map((value) => String(value));
          const requireNonBlank = normalized.some((value) => value === NON_BLANK_FILTER_TOKEN);
          const includeBlank = normalized.some((value) => value === '');
          const nonBlank = normalized.filter((value) => value !== '' && value !== NON_BLANK_FILTER_TOKEN);
          return [key, { nonBlank, includeBlank, requireNonBlank }] as const;
        })
        .filter(
          ([key, value]) => key !== excludeColumnKey && (value.nonBlank.length > 0 || value.includeBlank || value.requireNonBlank)
        );

      const counteragentFilter = entries.find(([key]) => key === 'counteragent_name');
      if (counteragentFilter) {
        const { nonBlank, includeBlank, requireNonBlank } = counteragentFilter[1];
        if (requireNonBlank && nonBlank.length === 0 && !includeBlank) {
          clauses.push({ counteragent_uuid: { not: null } });
          return clauses;
        }
        let uuids: string[] = [];
        if (nonBlank.length > 0) {
          const counteragents = await prisma.counteragents.findMany({
            where: {
              OR: [
                { counteragent: { in: nonBlank } },
                { name: { in: nonBlank } },
              ],
            },
            select: { counteragent_uuid: true },
          });
          uuids = counteragents.map((row) => row.counteragent_uuid).filter(Boolean);
        }

        if (uuids.length > 0 && includeBlank) {
          clauses.push({ OR: [{ counteragent_uuid: { in: uuids } }, { counteragent_uuid: null }] });
        } else if (uuids.length > 0) {
          clauses.push({ counteragent_uuid: { in: uuids } });
        } else if (includeBlank) {
          clauses.push({ counteragent_uuid: null });
        } else {
          clauses.push({ counteragent_uuid: { in: ['__none__'] } });
        }
      }

      entries.forEach(([key, value]) => {
        if (key === 'counteragent_name') return;
        const { nonBlank, includeBlank, requireNonBlank } = value;

        if (key === 'check') {
          const boolValues = new Set(
            nonBlank
              .map((item) => item.toLowerCase())
              .filter((item) => item === 'true' || item === 'false')
          );
          if (boolValues.size === 1) {
            if (boolValues.has('true')) {
              clauses.push({
                OR: [
                  { project_uuid: { not: null } },
                  { financial_code_uuid: { not: null } },
                  { corresponding_account: { not: null } },
                ],
              });
            } else {
              clauses.push({
                project_uuid: null,
                financial_code_uuid: null,
                OR: [
                  { corresponding_account: null },
                  { corresponding_account: '' },
                ],
              });
            }
          }
          return;
        }

        if (requireNonBlank && nonBlank.length === 0 && !includeBlank) {
          if (UUID_FILTER_FIELDS.has(key)) {
            clauses.push({ [key]: { not: null } } as Prisma.rs_waybills_in_apiWhereInput);
            return;
          }
          if (key === 'vat') {
            return;
          }
          if (key === 'date' || key === 'activation_time') {
            clauses.push({ activation_time: { not: null } });
            return;
          }
          if (['sum', 'transportation_sum', 'transportation_cost'].includes(key)) {
            clauses.push({ [key]: { not: null } } as Prisma.rs_waybills_in_apiWhereInput);
            return;
          }
          clauses.push({
            AND: [
              { [key]: { not: null } } as Prisma.rs_waybills_in_apiWhereInput,
              { [key]: { not: '' } } as Prisma.rs_waybills_in_apiWhereInput,
            ],
          });
          return;
        }

        if (UUID_FILTER_FIELDS.has(key)) {
          const uuidValues = nonBlank.filter((item) => isValidUuid(item));
          // A waybill split at item level matches every project / code its items carry.
          if (SPLIT_FIELDS.has(key)) {
            const anyOf: Prisma.rs_waybills_in_apiWhereInput[] = [];
            if (uuidValues.length > 0) {
              anyOf.push({ [key]: { in: uuidValues } } as Prisma.rs_waybills_in_apiWhereInput);
              anyOf.push({ waybill_items: { some: { [key]: { in: uuidValues } } } } as Prisma.rs_waybills_in_apiWhereInput);
            }
            if (includeBlank) anyOf.push({ [key]: null } as Prisma.rs_waybills_in_apiWhereInput);
            if (anyOf.length > 0) clauses.push({ OR: anyOf });
            return;
          }
          if (uuidValues.length > 0 && includeBlank) {
            clauses.push({ OR: [{ [key]: { in: uuidValues } }, { [key]: null }] } as Prisma.rs_waybills_in_apiWhereInput);
          } else if (uuidValues.length > 0) {
            clauses.push({ [key]: { in: uuidValues } } as Prisma.rs_waybills_in_apiWhereInput);
          } else if (includeBlank) {
            clauses.push({ [key]: null } as Prisma.rs_waybills_in_apiWhereInput);
          }
          return;
        }

        if (key === 'vat') {
          const boolValues = nonBlank
            .map((value) => value.toLowerCase())
            .filter((value) => value === 'true' || value === 'false')
            .map((value) => value === 'true');
          if (boolValues.length === 1) {
            clauses.push({ vat: { equals: boolValues[0] } });
          }
          return;
        }

        if (key === 'date') {
          const ranges = nonBlank
            .map((value) => parseActivationDateRange(value))
            .filter((range): range is { start: Date; end: Date } => Boolean(range));
          if (ranges.length > 0) {
            const dateOr: Prisma.rs_waybills_in_apiWhereInput[] = ranges.map((range) => ({
              activation_time: {
                gte: range.start,
                lt: range.end,
              },
            }));
            if (includeBlank) {
              dateOr.push({ activation_time: null });
            }
            clauses.push({ OR: dateOr });
          } else if (includeBlank) {
            clauses.push({ activation_time: null });
          }
          return;
        }

        if (key === 'activation_time') {
          const dates = nonBlank
            .map((value) => new Date(value))
            .filter((date) => !Number.isNaN(date.getTime()));
          if (dates.length > 0 && includeBlank) {
            clauses.push({ OR: [{ activation_time: { in: dates } }, { activation_time: null }] });
          } else if (dates.length > 0) {
            clauses.push({ activation_time: { in: dates } });
          } else if (includeBlank) {
            clauses.push({ activation_time: null });
          }
          return;
        }

        if (key === 'corresponding_account' && nonBlank.length > 0) {
          // Also waybills split at item level whose items carry one of these accounts.
          const anyOf: Prisma.rs_waybills_in_apiWhereInput[] = [
            { corresponding_account: { in: nonBlank } },
            { waybill_items: { some: { corresponding_account: { in: nonBlank } } } },
          ];
          if (includeBlank) anyOf.push({ corresponding_account: null }, { corresponding_account: '' });
          clauses.push({ OR: anyOf });
          return;
        }

        if (['sum', 'transportation_sum', 'transportation_cost'].includes(key)) {
          const numbers = nonBlank.map((value) => Number(value)).filter((value) => !Number.isNaN(value));
          if (numbers.length > 0 && includeBlank) {
            clauses.push({ OR: [{ [key]: { in: numbers } }, { [key]: null }] } as Prisma.rs_waybills_in_apiWhereInput);
          } else if (numbers.length > 0) {
            clauses.push({ [key]: { in: numbers } } as Prisma.rs_waybills_in_apiWhereInput);
          } else if (includeBlank) {
            clauses.push({ [key]: null } as Prisma.rs_waybills_in_apiWhereInput);
          }
          return;
        }

        if (nonBlank.length > 0 && includeBlank) {
          clauses.push({
            OR: [
              { [key]: { in: nonBlank } } as Prisma.rs_waybills_in_apiWhereInput,
              { [key]: null } as Prisma.rs_waybills_in_apiWhereInput,
              { [key]: '' } as Prisma.rs_waybills_in_apiWhereInput,
            ],
          });
          return;
        }
        if (nonBlank.length > 0) {
          clauses.push({ [key]: { in: nonBlank } } as Prisma.rs_waybills_in_apiWhereInput);
          return;
        }
        if (includeBlank) {
          clauses.push({ OR: [{ [key]: null } as Prisma.rs_waybills_in_apiWhereInput, { [key]: '' } as Prisma.rs_waybills_in_apiWhereInput] });
        }
      });

      // Apply advanced text condition filters
      for (const [key, filter] of parsedAdvancedFilters) {
        if (!allowedFilterFields.has(key)) continue;
        if (key === excludeColumnKey) continue;
        if (filter.mode !== 'text') continue;
        const op = filter.operator;
        const val = filter.value ?? '';

        if (op === 'blank') {
          // For UUID fields, only check for NULL (not empty string)
          if (UUID_FILTER_FIELDS.has(key)) {
            clauses.push({ [key]: null } as Prisma.rs_waybills_in_apiWhereInput);
          } else {
            clauses.push({ OR: [{ [key]: null } as Prisma.rs_waybills_in_apiWhereInput, { [key]: '' } as Prisma.rs_waybills_in_apiWhereInput] });
          }
          continue;
        }
        if (op === 'notBlank') {
          // For UUID fields, only check for NOT NULL (not empty string)
          if (UUID_FILTER_FIELDS.has(key)) {
            clauses.push({ [key]: { not: null } } as Prisma.rs_waybills_in_apiWhereInput);
          } else {
            clauses.push({ AND: [{ [key]: { not: null } } as Prisma.rs_waybills_in_apiWhereInput, { [key]: { not: '' } } as Prisma.rs_waybills_in_apiWhereInput] });
          }
          continue;
        }
        if (!val) continue;

        if (key === 'counteragent_name') {
          // For counteragent_name: search both linked counteragents table and raw counteragent_name field
          const counteragents = await prisma.counteragents.findMany({
            where: {
              OR: [
                { counteragent: { contains: val, mode: Prisma.QueryMode.insensitive } },
                { name: { contains: val, mode: Prisma.QueryMode.insensitive } },
              ],
            },
            select: { counteragent_uuid: true },
          });
          const uuids = counteragents.map((row) => row.counteragent_uuid).filter(Boolean) as string[];
          const nameClause: Prisma.rs_waybills_in_apiWhereInput = op === 'notContains'
            ? {
                AND: [
                  uuids.length > 0 ? { counteragent_uuid: { notIn: uuids } } : {},
                  { OR: [{ counteragent_name: null }, { counteragent_name: { not: { contains: val, mode: Prisma.QueryMode.insensitive } } }] },
                ] as Prisma.rs_waybills_in_apiWhereInput[],
              }
            : {
                OR: [
                  ...(uuids.length > 0 ? [{ counteragent_uuid: { in: uuids } } as Prisma.rs_waybills_in_apiWhereInput] : []),
                  { counteragent_name: { contains: val, mode: Prisma.QueryMode.insensitive } },
                ],
              };
          clauses.push(nameClause);
          continue;
        }

        // Generic text conditions for other string fields
        const prismaOp: Prisma.StringFilter = (() => {
          switch (op) {
            case 'contains':    return { contains: val, mode: Prisma.QueryMode.insensitive };
            case 'notContains': return { not: { contains: val, mode: Prisma.QueryMode.insensitive } };
            case 'equals':      return { equals: val, mode: Prisma.QueryMode.insensitive };
            case 'notEquals':   return { not: { equals: val, mode: Prisma.QueryMode.insensitive } };
            case 'startsWith':  return { startsWith: val, mode: Prisma.QueryMode.insensitive };
            case 'endsWith':    return { endsWith: val, mode: Prisma.QueryMode.insensitive };
            default:            return { contains: val, mode: Prisma.QueryMode.insensitive };
          }
        })();
        clauses.push({ [key]: prismaOp } as Prisma.rs_waybills_in_apiWhereInput);
      }

      return clauses;
    };

    const buildWhere = async (excludeColumnKey?: string): Promise<Prisma.rs_waybills_in_apiWhereInput> => {
      const filterClauses = await buildFilterClauses(excludeColumnKey);
      return {
        AND: [
          baseSearch,
          { insider_uuid: { in: selection.selectedUuids } },
          ...(periodRangeClause ? [periodRangeClause] : []),
          ...filterClauses,
          ...(missingCounteragents
            ? [
                { counteragent_uuid: null },
                { counteragent_inn: { not: null } },
                { counteragent_inn: { not: '' } },
              ]
            : []),
        ],
      };
    };

    const filterClauses = await buildFilterClauses();

    const where: Prisma.rs_waybills_in_apiWhereInput = await buildWhere();

    const missingCounteragentWhere: Prisma.rs_waybills_in_apiWhereInput = {
      AND: [
        baseSearch,
        ...(periodRangeClause ? [periodRangeClause] : []),
        ...filterClauses,
          { insider_uuid: { in: selection.selectedUuids } },
        { counteragent_uuid: null },
        { counteragent_inn: { not: null } },
        { counteragent_inn: { not: '' } },
      ],
    };

    const orderBy: Prisma.rs_waybills_in_apiOrderByWithRelationInput[] =
      allowedSortColumns.has(sortColumn)
        ? [
            sortColumn === 'date'
              ? ({ activation_time: sortDirection } as Prisma.rs_waybills_in_apiOrderByWithRelationInput)
              : ({ [sortColumn]: sortDirection } as Prisma.rs_waybills_in_apiOrderByWithRelationInput),
            { id: Prisma.SortOrder.desc },
          ]
        : [
            { activation_time: Prisma.SortOrder.desc },
            { id: Prisma.SortOrder.desc },
          ];

    const rows = facetOnly || countOnly ? [] : await withRetry(() => prisma.rs_waybills_in_api.findMany({
      where,
      orderBy,
      ...(exportAll ? {} : { take: limit, skip: offset }),
    }));
    const total = facetOnly || skipCount ? 0 : await withRetry(() => prisma.rs_waybills_in_api.count({ where }));
    const missingCounteragentCount = facetOnly || skipCount ? 0 : await withRetry(() =>
      prisma.rs_waybills_in_api.count({ where: missingCounteragentWhere })
    );

    const counteragentUuids = Array.from(
      new Set(rows.map((row: any) => row.counteragent_uuid).filter(Boolean))
    );
    const counteragentMap = new Map<string, string>();
    if (counteragentUuids.length > 0) {
      const counteragents = await prisma.counteragents.findMany({
        where: { counteragent_uuid: { in: counteragentUuids } },
        select: { counteragent_uuid: true, counteragent: true, name: true },
      });
      counteragents.forEach((row) => {
        const label = row.counteragent || row.name || '';
        if (row.counteragent_uuid && label) {
          counteragentMap.set(row.counteragent_uuid, label);
        }
      });
    }

    // Split waybills: items with their own project / financial code / account. For each waybill on the
    // page, the distinct values its items carry (only when they differ from the waybill's own value).
    const splitByRsId = new Map<string, { projects: Array<string | null>; codes: Array<string | null>; accounts: Array<string | null> }>();
    const rsIds = rows.map((row: any) => row.rs_id).filter(Boolean) as string[];
    if (rsIds.length > 0) {
      const itemValues = await withRetry(() => prisma.$queryRaw<Array<{ rs_id: string; projects: Array<string | null>; codes: Array<string | null>; accounts: Array<string | null> }>>`
        SELECT i.rs_id,
               array_agg(DISTINCT i.project_uuid::text) AS projects,
               array_agg(DISTINCT i.financial_code_uuid::text) AS codes,
               array_agg(DISTINCT nullif(btrim(i.corresponding_account), '')) AS accounts
          FROM rs_waybills_in_items i
         WHERE i.rs_id IN (${Prisma.join(rsIds)})
         GROUP BY i.rs_id`);
      itemValues.forEach((row) => splitByRsId.set(row.rs_id, row));
    }
    const splitOf = (values: Array<string | null> | undefined, own: string | null | undefined) => {
      if (!values) return null;
      const normalized = Array.from(new Set(values.map((v) => (v === null || v === undefined || v === '' ? null : String(v)))));
      const ownValue = own === null || own === undefined || own === '' ? null : String(own);
      return normalized.length > 1 || (normalized.length === 1 && normalized[0] !== ownValue) ? normalized : null;
    };

    let facets: Record<string, any[]> | undefined;
    if (includeFacets) {
      const facetFields = facetField && allowedFilterFields.has(facetField)
        ? [facetField]
        : Array.from(allowedFilterFields);

      // Only build per-field WHERE clauses for fields that currently have an active filter.
      // For all other fields the global `where` (already computed above) is identical to
      // buildWhere(field), so we can reuse it directly.  This avoids up to 26 parallel
      // DB round-trips (especially the repeated counteragent UUID lookup).
      const activeFilterKeys = new Set(
        parsedFilterEntries
          .filter(([key]) => allowedFilterFields.has(key))
          .filter(([, values]) =>
            Array.isArray(values) &&
            (values as unknown[]).some((v) => v !== null && v !== undefined)
          )
          .map(([key]) => key)
      );

      const fieldWhereMap = new Map<string, Prisma.rs_waybills_in_apiWhereInput>();
      await Promise.all(
        Array.from(activeFilterKeys).map(async (field) => {
          fieldWhereMap.set(field, await buildWhere(field));
        })
      );

      // Run all facet distinct queries in parallel with per-field error isolation and limits
      const facetResults = await Promise.all(
        facetFields.map(async (field): Promise<readonly [string, any[]]> => {
          // Use per-field WHERE (excludes its own filter) when that field is actively filtered;
          // otherwise reuse the already-computed global `where`.
          const facetWhere = fieldWhereMap.get(field) ?? where;
          try {
            if (field === 'check') {
              return [field, [true, false]] as const;
            }

            if (field === 'counteragent_name') {
              const counteragentWhere = facetSearch
                ? {
                    OR: [
                      { counteragent: { contains: facetSearch, mode: Prisma.QueryMode.insensitive } },
                      { name: { contains: facetSearch, mode: Prisma.QueryMode.insensitive } },
                    ],
                  }
                : {};
              const uuids = await prisma.rs_waybills_in_api.findMany({
                where: facetWhere,
                distinct: ['counteragent_uuid'],
                select: { counteragent_uuid: true },
                take: facetLimit,
                orderBy: { counteragent_uuid: 'asc' },
              });
              const ids = uuids
                .map((row: any) => row.counteragent_uuid)
                .filter((value: any) => value !== null && value !== undefined);
              if (ids.length === 0) return [field, []] as const;
              const counteragents = await prisma.counteragents.findMany({
                where: { counteragent_uuid: { in: ids }, ...counteragentWhere },
                select: { counteragent: true, name: true },
              });
              const values = counteragents
                .map((row) => row.counteragent || row.name)
                .filter((value) => value !== null && value !== undefined && String(value).trim() !== '') as string[];
              const includeBlank = uuids.some((row: any) => row.counteragent_uuid === null);
              if (includeBlank) values.unshift('');
              return [field, Array.from(new Set(values))] as const;
            }

            if (field === 'date') {
              const rows = await prisma.rs_waybills_in_api.findMany({
                where: facetWhere,
                distinct: ['activation_time'],
                select: { activation_time: true },
                orderBy: { activation_time: 'desc' },
              });
              // Many timestamps share a day, so limit the days, not the timestamps.
              const values = rows.map((row: any) => formatActivationDate(row.activation_time) ?? '');
              return [field, Array.from(new Set(values)).slice(0, facetLimit)] as const;
            }

            if (field === 'vat') {
              const rows = await prisma.rs_waybills_in_api.findMany({
                where: facetWhere,
                distinct: ['vat'],
                select: { vat: true },
              });
              const values = rows.map((row: any) => (row.vat === true ? 'true' : 'false'));
              return [field, Array.from(new Set(values)).slice(0, facetLimit)] as const;
            }

            const searchableFacetFields = new Set([
              'waybill_no', 'state', 'condition', 'category', 'type',
              'counteragent_inn', 'driver', 'vehicle', 'rs_id',
              'shipping_address', 'departure_address',
              'corresponding_account', 'note',
            ]);
            const searchedFacetWhere = facetSearch && searchableFacetFields.has(field)
              ? {
                  AND: [
                    facetWhere,
                    { [field]: { contains: facetSearch, mode: Prisma.QueryMode.insensitive } },
                  ],
                } as Prisma.rs_waybills_in_apiWhereInput
              : facetWhere;
            const rows = await prisma.rs_waybills_in_api.findMany({
              where: searchedFacetWhere,
              distinct: [field as any],
              select: { [field]: true } as Prisma.rs_waybills_in_apiSelect,
              take: facetLimit,
              orderBy: { [field]: 'asc' } as Prisma.rs_waybills_in_apiOrderByWithRelationInput,
            });
            const values = rows
              .map((row: any) => row[field])
              .map((value) => (value === null || value === undefined ? '' : String(value)));
            if (SPLIT_FIELDS.has(field)) {
              // Values of split items, so a split waybill can be found by any of them.
              const itemRows = await prisma.rs_waybills_in_items.findMany({
                where: { waybill: searchedFacetWhere, NOT: { [field]: null } } as Prisma.rs_waybills_in_itemsWhereInput,
                distinct: [field as any],
                select: { [field]: true } as Prisma.rs_waybills_in_itemsSelect,
                take: facetLimit,
              });
              itemRows.forEach((row: any) => values.push(String(row[field])));
            }
            return [field, Array.from(new Set(values))] as const;
          } catch (err) {
            console.error(`[facets] field "${field}" failed:`, err);
            return [field, []] as const;
          }
        })
      );

      facets = Object.fromEntries(facetResults);
    }

    const insiderNames = new Map((await getInsiderOptions()).map((o) => [o.insiderUuid, o.insiderName]));
    return NextResponse.json({
      data: rows.map((row: any) => {
        const resolved = counteragentMap.get(row.counteragent_uuid) || row.counteragent_name || row.counteragent;
        const split = splitByRsId.get(row.rs_id);
        return serializeWaybill({
          ...row,
          // Arrays of the distinct values the items carry (null = items without a value) when the
          // waybill is split on that field, otherwise null.
          split_projects: splitOf(split?.projects, row.project_uuid),
          split_financial_codes: splitOf(split?.codes, row.financial_code_uuid),
          split_accounts: splitOf(split?.accounts, row.corresponding_account),
          counteragent_name: resolved,
          insider_uuid: row.insider_uuid ?? insider?.insiderUuid ?? null,
          insider_name: insiderNames.get(row.insider_uuid ?? insider?.insiderUuid ?? '') ?? null,
        });
      }),
      total,
      limit,
      offset,
      facets,
      missingCounteragentCount,
    });
  } catch (error: any) {
    console.error('[GET /api/waybills] Error:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to fetch waybills' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    
    // Build query parameters from body to reuse GET handler logic
    const params = new URLSearchParams();
    
    if (body.limit !== undefined) params.set('limit', String(body.limit));
    if (body.offset !== undefined) params.set('offset', String(body.offset));
    if (body.search) params.set('search', body.search);
    if (body.includeFacets !== undefined) params.set('includeFacets', String(body.includeFacets));
    if (body.sortColumn) params.set('sortColumn', body.sortColumn);
    if (body.sortDirection) params.set('sortDirection', body.sortDirection);
    if (body.periodFrom) params.set('periodFrom', body.periodFrom);
    if (body.periodTo) params.set('periodTo', body.periodTo);
    if (body.missingCounteragents !== undefined) params.set('missingCounteragents', String(body.missingCounteragents));
    if (body.exportAll !== undefined) params.set('exportAll', String(body.exportAll));
    if (body.filters) params.set('filters', JSON.stringify(body.filters));
    if (body.advancedFilters) params.set('advancedFilters', JSON.stringify(body.advancedFilters));
    
    // Create a GET request with query parameters to avoid URL length limits
    const url = new URL(req.url);
    url.search = params.toString();
    const getRequest = new NextRequest(url, { 
      method: 'GET',
      headers: req.headers,
    });
    
    return GET(getRequest);
  } catch (error: any) {
    console.error('[POST /api/waybills] Error:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to fetch waybills' },
      { status: 400 }
    );
  }
}

// corresponding_account is not editable: the trg_rs_waybills_in_api_financial_code trigger sets it from
// the financial code's ORIS account whenever the financial code changes.
const allowedUpdateFields = new Set([
  'project_uuid',
  'financial_code_uuid',
  'counteragent_uuid',
  'driver_uuid',
  'note',
  'vat_doc_id',
  'stat',
  'transportation_cost',
  'transportation_sum',
  'departure_address',
  'shipping_address',
  'vehicle',
  'state',
  'condition',
  'category',
  'type',
]);

export async function PATCH(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;
  try {
    const selection = await resolveInsiderSelection(req);
    const insider = selection.primaryInsider;
    if (!(await tableExists('rs_waybills_in_api'))) {
      return NextResponse.json(
        { error: 'Waybills table is not available yet. Please run migrations.' },
        { status: 503 }
      );
    }
    const { searchParams } = new URL(req.url);
    const idParam = searchParams.get('id');
    if (!idParam) {
      return NextResponse.json({ error: 'Missing id' }, { status: 400 });
    }
    const id = BigInt(Number(idParam));

    const body = await req.json().catch(() => ({}));
    const updates: Record<string, any> = {};

    for (const [key, value] of Object.entries(body || {})) {
      if (!allowedUpdateFields.has(key)) continue;
      if (
        key === 'project_uuid' ||
        key === 'financial_code_uuid' ||
        key === 'counteragent_uuid' ||
        key === 'driver_uuid'
      ) {
        if (value === null || value === undefined || value === '') {
          updates[key] = null;
          continue;
        }
        const normalized = String(value).trim();
        if (!isValidUuid(normalized)) {
          return NextResponse.json({ error: `Invalid UUID for ${key}` }, { status: 400 });
        }
        updates[key] = normalized;
        continue;
      }
      if (key === 'transportation_cost' || key === 'transportation_sum') {
        updates[key] = value === null || value === '' ? null : String(value);
        continue;
      }
      updates[key] = value === '' ? null : value;
    }

    if (Object.keys(updates).length === 0) {
      return NextResponse.json({ error: 'No valid fields to update' }, { status: 400 });
    }

    const updated = await prisma.rs_waybills_in_api.update({
      where: { id },
      data: updates,
    });

    // Sync waybill-derived payment whenever project or counteragent binding changes
    if (('project_uuid' in updates || 'counteragent_uuid' in updates) && updated.rs_id) {
      try {
        await syncWaybillPayment(
          {
            rs_id: String(updated.rs_id),
            sum: updated.sum,
            type: updated.type,
            waybill_no: updated.waybill_no,
            project_uuid: updated.project_uuid,
            counteragent_uuid: updated.counteragent_uuid,
            activation_time: updated.activation_time,
            insider_uuid: updated.insider_uuid,
          },
          auth.user.email
        );
      } catch (syncErr) {
        console.error('[PATCH /api/waybills] syncWaybillPayment error:', syncErr);
      }
    }

    const waybillInsiderUuid = updated.insider_uuid ?? insider?.insiderUuid ?? null;
    const insiderNames = new Map((await getInsiderOptions()).map((o) => [o.insiderUuid, o.insiderName]));
    return NextResponse.json({
      data: serializeWaybill({
        ...updated,
        insider_uuid: waybillInsiderUuid,
        insider_name: insiderNames.get(waybillInsiderUuid ?? '') ?? null,
      }),
    });
  } catch (error: any) {
    console.error('[PATCH /api/waybills] Error:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to update waybill' },
      { status: 500 }
    );
  }
}
