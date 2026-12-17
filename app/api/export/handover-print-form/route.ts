import { NextRequest, NextResponse } from 'next/server';
import JSZip from 'jszip';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  HeightRule,
  Packer,
  PageNumber,
  PageOrientation,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  WidthType,
  convertInchesToTwip,
} from 'docx';
import { requireAuth, isAuthError } from '@/lib/auth-guard';
import { prisma, withRetry } from '@/lib/prisma';
import { getJobLiftCertInfo } from '@/lib/attachments';
import { toGenitiveCase } from '@/lib/georgian-genitive';
import { findMissingActFields } from '@/lib/handovers/act-fields';
import { fitColumnWidthsWithFont } from '@/lib/handovers/act-table-widths';
import { computeHandoverGel, toGelDistribution, type HandoverGelDistribution } from '@/lib/handovers/job-gel';
import { loadDistributionPaymentDates } from '@/lib/handovers/payment-dates';
import { convertDocxToPdf, isPdfConversionConfigured } from '@/lib/export/docx-to-pdf';
import fs from 'fs';
import { createRequire } from 'module';
import path from 'path';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const serverRequire = createRequire(import.meta.url);

type ExportFormat = 'pdf' | 'docx';

type ProjectData = {
  project_uuid: string;
  project_index: string | null;
  project_name: string | null;
  department: string | null;
  date: string | null;
  address: string | null;
  entity_type: string | null;
  name: string | null;
  director: string | null;
  address_line_1: string | null;
  address_line_2: string | null;
  identification_number: string | null;
  insider_entity_type: string | null;
  insider_name_field: string | null;
  insider_director: string | null;
  insider_address_line_1: string | null;
  insider_address_line_2: string | null;
  insider_identification_number: string | null;
  currency: string | null;
  customer_uuid: string | null;
  insider_uuid: string | null;
};

type JobData = {
  job_uuid: string;
  job_name: string | null;
  factory_no: string | null;
  brand_name: string | null;
  floors: number | null;
  weight: number | null;
  selling_price: number | null;
};

type DistributionData = {
  payment_id: string;
  uuid: string;
  raw_record_uuid: string | null;
  batch_partition_uuid: string | null;
  job_uuid: string;
  amount: number;
  amount_account_curr: number;
};

type PrintableRow = {
  index: number;
  jobName: string;
  brandName: string;
  factoryNo: string;
  weight: number | null;
  floors: number | null;
  liftCertDocNo: string | null;
  sellingPrice: number;
  totalGel: number | null;
};

type LiftCertInfo = {
  date: string | null;
  docNo: string | null;
};

type PrintableTotals = { nominal: number; gel: number; gelCount: number };

type PrintableData = {
  project: ProjectData;
  certDate: string;
  rows: PrintableRow[];
  totals: PrintableTotals;
};

type PrintableBuildResult = {
  buffer: Buffer;
  pdfRenderer?: 'cloudconvert' | 'pdfkit-fallback';
};

type PrintableBaseData = {
  project: ProjectData;
  jobs: JobData[];
  liftInfo: Record<string, LiftCertInfo>;
  distsByJob: Map<string, HandoverGelDistribution[]>;
  rateByDate: Map<string, number | null>;
};

const MONTHS_NOMINATIVE = [
  'იანვარი',
  'თებერვალი',
  'მარტი',
  'აპრილი',
  'მაისი',
  'ივნისი',
  'ივლისი',
  'აგვისტო',
  'სექტემბერი',
  'ოქტომბერი',
  'ნოემბერი',
  'დეკემბერი',
];

const MONTHS_GENITIVE = [
  'იანვარის',
  'თებერვალის',
  'მარტის',
  'აპრილის',
  'მაისის',
  'ივნისის',
  'ივლისის',
  'აგვისტოს',
  'სექტემბრის',
  'ოქტომბრის',
  'ნოემბრის',
  'დეკემბრის',
];

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Verbatim notes block from the shared Handover template (reproduced exactly).
const HANDOVER_NOTES =
  'ცხრილში მოცემული თანხები მოცემულია მონტაჟის ღირებულების და დღგ-ს ჩათვლით.\n' +
  '1. მხარეები აცხადებენ, რომ ამ თარიღისთვის ხელშეკრულებით ნაკისრი ვალდებულებავ შემსრულებლის მიერ გაწეულია სრულად და ჯეროვნად. \n' +
  '2. წინამდებარე აქტზე ხელის მოწერით მხარეები ადასტურებენ, რომ ერთმანეთის მიმართ პრეტენზია არ გააჩნიათ.\n' +
  '3. წინამდებარე აქტი შედგენილია თანაბარი იურიდიული ძალის მქონე 2 (ორი) ეგზემპლარად, ერთი ეგზემპლარი გადაეცემა დამკვეთს, ხოლო ერთი - შემსრულებელს.';

// Georgian table headers matching the shared Handover template (factory-number column shown as ლიფტის #).
const handoverTableHeaders = (currencyCode: string): string[] => [
  '#',
  'კონტ. #',
  'მწარმოებელი',
  'ლიფტის #',
  'ამწეობა (კგ)',
  'სართ.',
  'სერტ. #',
  `თანხა ${currencyCode}`,
  'თანხა ₾',
];

const DOCX_CELL_BORDERS = {
  top: { style: BorderStyle.SINGLE, size: 4, color: '000000' },
  bottom: { style: BorderStyle.SINGLE, size: 4, color: '000000' },
  left: { style: BorderStyle.SINGLE, size: 4, color: '000000' },
  right: { style: BorderStyle.SINGLE, size: 4, color: '000000' },
};

const DOCX_NO_BORDERS = {
  top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
};

// A4 portrait minus 0.7" side margins = 6.87" = 494.6 pt; Word / LibreOffice cell margins ≈ 0.08" a side.
const DOCX_TABLE_WIDTH_PT = 6.87 * 72;
const DOCX_CELL_PADDING_PT = 12;

function sanitizeFilePart(value: string | null | undefined, fallback: string): string {
  const normalized = String(value || '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/[\u0000-\u001F]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/_+/g, '_')
    .slice(0, 120);

  return normalized.length > 0 ? normalized : fallback;
}

function toDateKey(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = String(value).trim();
  const isoPrefix = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoPrefix) return isoPrefix[1];
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().split('T')[0];
}

function formatDateDdMmYyyy(dateKey: string | null | undefined): string {
  if (!dateKey) return '-';
  const [year, month, day] = dateKey.split('-');
  if (!year || !month || !day) return '-';
  return `${day}.${month}.${year}`;
}

function formatGeorgianDate(dateKey: string | null | undefined, genitive: boolean): string {
  if (!dateKey) return '';
  const [yearRaw, monthRaw, dayRaw] = dateKey.split('-');
  const year = Number(yearRaw);
  const month = Number(monthRaw);
  const day = Number(dayRaw);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day) || month < 1 || month > 12) {
    return '';
  }
  const months = genitive ? MONTHS_GENITIVE : MONTHS_NOMINATIVE;
  // Georgian date reads "YYYY წლის D <month-genitive>" (e.g. 2024 წლის 1 სექტემბრის).
  return genitive
    ? `${year} წლის ${day} ${months[month - 1]}`
    : `${day} ${months[month - 1]} ${year}`;
}

function formatMoney(value: number | null | undefined): string {
  if (value == null) return '-';
  return Math.abs(value).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function toPdfBuffer(doc: any): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer | Uint8Array) => chunks.push(Buffer.from(chunk)));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}

function toResponseArrayBuffer(bytes: Buffer | Uint8Array): ArrayBuffer {
  const source = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const arrayBuffer = new ArrayBuffer(source.byteLength);
  new Uint8Array(arrayBuffer).set(source);
  return arrayBuffer;
}

function multilineRuns(text: string, size: number, bold = false): TextRun[] {
  const lines = text.split('\n');
  return lines.map((line, idx) => new TextRun({ text: line, size, bold, break: idx > 0 ? 1 : 0 }));
}

/** " - წარმოდგენილი დირექტორის X-ის სახით", or nothing when there is no director (a natural person). */
function representedBy(director: string | null): string {
  return director && director.trim() ? ` - წარმოდგენილი დირექტორის ${toGenitiveCase(director)} სახით` : '';
}

function buildDocxCell(
  text: string,
  width: number | { dxa: number },
  opts: {
    align?: (typeof AlignmentType)[keyof typeof AlignmentType];
    bold?: boolean;
    size?: number;
    shaded?: boolean;
    columnSpan?: number;
  } = {},
) {
  return new TableCell({
    width:
      typeof width === 'number'
        ? { size: width, type: WidthType.PERCENTAGE }
        : { size: Math.round(width.dxa), type: WidthType.DXA },
    borders: DOCX_CELL_BORDERS,
    shading: opts.shaded
      ? {
          type: ShadingType.CLEAR,
          fill: 'EDEDED',
          color: 'auto',
        }
      : undefined,
    columnSpan: opts.columnSpan,
    children: [
      new Paragraph({
        alignment: opts.align ?? AlignmentType.LEFT,
        children: [
          new TextRun({
            text,
            bold: opts.bold,
            size: opts.size ?? 20,
          }),
        ],
      }),
    ],
  });
}

async function getRateForDate(dateKey: string, currencyCode: string | null): Promise<number | null> {
  const normalizedCurrency = currencyCode ? currencyCode.toUpperCase() : null;
  if (!normalizedCurrency) return null;
  if (normalizedCurrency === 'GEL') return 1;

  const rate = await withRetry(() =>
    prisma.nbg_exchange_rates.findFirst({
      where: { date: { lte: new Date(`${dateKey}T00:00:00Z`) } },
      orderBy: { date: 'desc' },
    }),
  );

  if (!rate) return null;
  const key = `${normalizedCurrency.toLowerCase()}_rate` as keyof typeof rate;
  const raw = rate[key];
  const numeric = raw != null ? Number(raw) : null;
  return numeric && Number.isFinite(numeric) && numeric > 0 ? numeric : null;
}

async function loadPrintableBaseData(projectUuid: string): Promise<PrintableBaseData> {
  const projects = await withRetry(() =>
    prisma.$queryRawUnsafe<ProjectData[]>(
      `SELECT
         p.project_uuid::text AS project_uuid,
         p.project_index,
         p.project_name,
         p.department,
         p.date::text AS date,
         p.address,
         ca.entity_type,
         ca.name,
         ca.director,
         ca.address_line_1,
         ca.address_line_2,
         ca.identification_number,
         ins.entity_type AS insider_entity_type,
         ins.name AS insider_name_field,
         ins.director AS insider_director,
         ins.address_line_1 AS insider_address_line_1,
         ins.address_line_2 AS insider_address_line_2,
         ins.identification_number AS insider_identification_number,
         curr.code AS currency,
         ca.counteragent_uuid::text AS customer_uuid,
         ins.counteragent_uuid::text AS insider_uuid
       FROM projects p
       LEFT JOIN counteragents ca ON ca.counteragent_uuid = p.counteragent_uuid
       LEFT JOIN counteragents ins ON ins.counteragent_uuid = p.insider_uuid
       LEFT JOIN currencies curr ON curr.uuid = p.currency_uuid
       WHERE p.project_uuid = $1::uuid
       LIMIT 1`,
      projectUuid,
    ),
  );

  const project = projects[0] ?? null;
  if (!project) {
    throw new Error('Project not found');
  }

  const jobs = await withRetry(() =>
    prisma.$queryRawUnsafe<JobData[]>(
      `SELECT
         j.job_uuid::text AS job_uuid,
         j.job_name,
         j.factory_no,
         b.name AS brand_name,
         j.floors,
         j.weight,
         j.selling_price::numeric AS selling_price
       FROM jobs j
       JOIN job_projects jp ON jp.job_uuid = j.job_uuid
       LEFT JOIN brands b ON b.uuid = j.brand_uuid
       WHERE jp.project_uuid = $1::uuid
         AND j.is_active = true
       ORDER BY j.job_name ASC`,
      projectUuid,
    ),
  );

  const jobUuids = jobs.map((j) => j.job_uuid).filter(Boolean);
  const liftInfo = (await getJobLiftCertInfo(jobUuids)) as Record<string, LiftCertInfo>;

  const incomePayments = await withRetry(() =>
    prisma.$queryRawUnsafe<Array<{ payment_id: string }>>(
      `SELECT p.payment_id
       FROM payments p
       LEFT JOIN financial_codes fc ON fc.uuid = p.financial_code_uuid
       WHERE p.project_uuid = $1::uuid
         AND p.is_active = true
         AND COALESCE(fc.is_income, false) = true`,
      projectUuid,
    ),
  );
  const incomePaymentIds = new Set(incomePayments.map((p) => String(p.payment_id)));

  const distributions = await withRetry(() =>
    prisma.$queryRawUnsafe<DistributionData[]>(
      `SELECT
         p.payment_id,
         pj.uuid::text AS uuid,
         pj.raw_record_uuid::text AS raw_record_uuid,
         pj.batch_partition_uuid::text AS batch_partition_uuid,
         pj.job_uuid::text AS job_uuid,
         pj.amount::numeric AS amount,
         COALESCE(pj.amount_account_curr, 0)::numeric AS amount_account_curr
       FROM payments_jobs pj
       JOIN payments p ON p.record_uuid = pj.payment_uuid
       WHERE pj.project_uuid = $1::uuid`,
      projectUuid,
    ),
  );

  // date of the bank transaction behind each distribution: handed-over lifts are valued as at the handover
  const paymentDates = await loadDistributionPaymentDates(distributions);
  const distsByJob = new Map<string, HandoverGelDistribution[]>();

  distributions.forEach((dist) => {
    if (!dist.payment_id || !incomePaymentIds.has(String(dist.payment_id))) return;
    const key = String(dist.job_uuid);
    const list = distsByJob.get(key) ?? [];
    list.push(toGelDistribution({ ...dist, payment_date: paymentDates.get(dist.uuid) ?? null }));
    distsByJob.set(key, list);
  });

  const rateByDate = new Map<string, number | null>();
  const uniqueCertDates = Array.from(
    new Set(
      Object.values(liftInfo)
        .map((x) => toDateKey(x?.date ?? null))
        .filter((x): x is string => Boolean(x)),
    ),
  );

  await Promise.all(
    uniqueCertDates.map(async (dateKey) => {
      const rate = await getRateForDate(dateKey, project.currency);
      rateByDate.set(dateKey, rate);
    }),
  );

  return {
    project,
    jobs,
    liftInfo,
    distsByJob,
    rateByDate,
  };
}

function buildPrintableDataForDate(base: PrintableBaseData, certDate: string): PrintableData {
  const { project, jobs, liftInfo, distsByJob, rateByDate } = base;

  const normalizedSelectedDate = toDateKey(certDate);
  if (!normalizedSelectedDate) {
    throw new Error('Invalid cert date format. Use YYYY-MM-DD.');
  }

  const rows: PrintableRow[] = jobs
    .map((job) => {
      const sellingPrice = job.selling_price != null ? Number(job.selling_price) : 0;
      const certDateKey = toDateKey(liftInfo[job.job_uuid]?.date ?? null);
      const rate = certDateKey ? (rateByDate.get(certDateKey) ?? null) : null;
      const { totalGel } = computeHandoverGel({
        sellingPrice,
        certDate: certDateKey,
        rate,
        distributions: distsByJob.get(String(job.job_uuid)) ?? [],
      });

      return {
        index: 0,
        jobName: String(job.job_name || ''),
        brandName: String(job.brand_name || ''),
        factoryNo: String(job.factory_no || ''),
        weight: job.weight == null ? null : Number(job.weight),
        floors: job.floors == null ? null : Number(job.floors),
        liftCertDocNo: liftInfo[job.job_uuid]?.docNo ?? null,
        sellingPrice,
        totalGel,
        certDateKey,
      } as PrintableRow & { certDateKey: string | null };
    })
    .filter((row: PrintableRow & { certDateKey: string | null }) => row.certDateKey === normalizedSelectedDate)
    .sort((a, b) => a.jobName.localeCompare(b.jobName, 'en'))
    .map((row, idx) => {
      const { certDateKey: _ignored, ...rest } = row as PrintableRow & { certDateKey?: string | null };
      return { ...rest, index: idx + 1 } as PrintableRow;
    });

  const totals = rows.reduce(
    (acc, row) => {
      acc.nominal += Number(row.sellingPrice || 0);
      if (row.totalGel != null) {
        acc.gel += Number(row.totalGel);
        acc.gelCount += 1;
      }
      return acc;
    },
    { nominal: 0, gel: 0, gelCount: 0 },
  );

  return {
    project,
    certDate: normalizedSelectedDate,
    rows,
    totals,
  };
}

async function buildDocxPrintable(data: PrintableData): Promise<Buffer> {
  const { project, certDate, rows, totals } = data;
  const certDateDisplay = formatDateDdMmYyyy(certDate);
  const contractDateText = formatGeorgianDate(toDateKey(project.date), true);
  const currencyCode = String(project.currency || 'GEL').toUpperCase();

  const intro =
    `ერთი მხრივ ${project.entity_type || ''} ${project.name || ''}${representedBy(project.director)} (შემდგომში დამკვეთი).\n` +
    `მისამართი: ${project.address_line_1 || ''} ${project.address_line_2 || ''}\n` +
    `საიდენტიფიკაციო კოდი: ${project.identification_number || ''}\n\n` +
    `მეორე მხრივ ${project.insider_entity_type || ''} ${project.insider_name_field || ''}${representedBy(project.insider_director)} (შემდგომში შემსრულებელი).\n` +
    `მისამართი: ${project.insider_address_line_1 || ''} ${project.insider_address_line_2 || ''}\n` +
    `საიდენტიფიკაციო ნომერი: ${project.insider_identification_number || ''}\n\n` +
    `${contractDateText ? `${contractDateText} ხელშეკრულების თანახმად` : 'ხელშეკრულების თანახმად'} დამკვეთმა მიიღო, ხოლო შემსრულებელმა ჩააბარა დამკვეთის ობიექტზე მისამართზე ${project.address || ''} ქვემოთ მოცემული ერთეულები:`;

  const headers = handoverTableHeaders(currencyCode);
  const bodyValues = rows.map((row) => [
    String(row.index),
    row.jobName || '-',
    row.brandName || '-',
    row.factoryNo || '-',
    row.weight == null ? '-' : `${row.weight} კგ`,
    row.floors == null ? '-' : String(row.floors),
    row.liftCertDocNo || '-',
    formatMoney(row.sellingPrice),
    formatMoney(row.totalGel),
  ]);
  // Columns sized to their contents (no word broken in the middle); the font gets smaller only when
  // the longest words do not fit across the page at 11 pt.
  const fit = fitColumnWidthsWithFont(
    [
      { cells: headers, bold: true, header: true },
      ...bodyValues.map((cells) => ({ cells })),
      {
        cells: [null, null, null, null, null, null, null, formatMoney(totals.nominal), totals.gelCount > 0 ? formatMoney(totals.gel) : '-'],
        bold: true,
      },
    ],
    headers.length,
    DOCX_TABLE_WIDTH_PT,
    DOCX_CELL_PADDING_PT,
  );
  const cellSize = fit.step.body * 2;
  const headerSize = fit.step.header * 2;
  const colDxa = fit.widths.map((w) => w * 20);
  const dxa = (idx: number) => ({ dxa: colDxa[idx] });

  const tableRows: TableRow[] = [
    new TableRow({
      tableHeader: true,
      children: headers.map((header, idx) =>
        buildDocxCell(header, dxa(idx), {
          align: AlignmentType.CENTER,
          bold: true,
          size: headerSize,
          shaded: true,
        }),
      ),
    }),
  ];

  if (rows.length === 0) {
    tableRows.push(
      new TableRow({
        children: [
          buildDocxCell('ამ სერტიფიკატის თარიღისთვის მონაცემები არ მოიძებნა.', { dxa: DOCX_TABLE_WIDTH_PT * 20 }, {
            align: AlignmentType.CENTER,
            size: cellSize,
            columnSpan: 9,
          }),
        ],
      }),
    );
  } else {
    bodyValues.forEach((values) => {
      tableRows.push(
        new TableRow({
          cantSplit: true,
          children: values.map((value, idx) =>
            buildDocxCell(value, dxa(idx), {
              align:
                idx === 0 || idx === 4 || idx === 5 || idx === 6
                  ? AlignmentType.CENTER
                  : idx >= 7
                    ? AlignmentType.RIGHT
                    : AlignmentType.LEFT,
              size: cellSize,
            }),
          ),
        }),
      );
    });

    tableRows.push(
      new TableRow({
        children: [
          buildDocxCell('ჯამი', { dxa: colDxa.slice(0, 7).reduce((a, b) => a + b, 0) }, {
            align: AlignmentType.RIGHT,
            bold: true,
            size: cellSize,
            shaded: true,
            columnSpan: 7,
          }),
          buildDocxCell(formatMoney(totals.nominal), dxa(7), {
            align: AlignmentType.RIGHT,
            bold: true,
            size: cellSize,
            shaded: true,
          }),
          buildDocxCell(totals.gelCount > 0 ? formatMoney(totals.gel) : '-', dxa(8), {
            align: AlignmentType.RIGHT,
            bold: true,
            size: cellSize,
            shaded: true,
          }),
        ],
      }),
    );
  }

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            size: {
              orientation: PageOrientation.PORTRAIT,
              width: convertInchesToTwip(8.27),
              height: convertInchesToTwip(11.69),
            },
            margin: {
              top: convertInchesToTwip(0.8),
              bottom: convertInchesToTwip(0.8),
              left: convertInchesToTwip(0.7),
              right: convertInchesToTwip(0.7),
            },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun('Page '),
                  new TextRun({ children: [PageNumber.CURRENT] }),
                  new TextRun(' / '),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES] }),
                ],
              }),
            ],
          }),
        },
        children: [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 120 },
            children: [new TextRun({ text: 'მიღება-ჩაბარების აქტი', bold: true, size: 22 })],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 220 },
            children: [new TextRun({ text: certDateDisplay, size: 22, bold: true })],
          }),
          new Paragraph({
            spacing: { after: 240 },
            children: multilineRuns(intro, 22),
          }),
          new Table({
            width: { size: Math.round(DOCX_TABLE_WIDTH_PT * 20), type: WidthType.DXA },
            columnWidths: colDxa.map((w) => Math.round(w)),
            layout: TableLayoutType.FIXED,
            rows: tableRows,
          }),
          new Paragraph({
            spacing: { before: 200, after: 380 },
            children: multilineRuns(HANDOVER_NOTES, 22),
          }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            layout: TableLayoutType.FIXED,
            rows: [
              new TableRow({
                height: { value: convertInchesToTwip(1.7), rule: HeightRule.ATLEAST },
                children: [
                  new TableCell({
                    width: { size: 50, type: WidthType.PERCENTAGE },
                    borders: DOCX_NO_BORDERS,
                    margins: { top: 160, bottom: 160, left: 160, right: 160 },
                    children: [
                      new Paragraph({ spacing: { after: 140 }, children: [new TextRun({ text: 'დამკვეთი', bold: true, size: 22 })] }),
                      new Paragraph({ children: [new TextRun({ text: `${project.entity_type || ''} ${project.name || ''}`.trim(), size: 22 })] }),
                      ...(project.director ? [new Paragraph({ children: [new TextRun({ text: `დირექტორი: ${project.director}`, size: 22 })] })] : []),
                      new Paragraph({ text: '' }),
                      new Paragraph({ children: [new TextRun({ text: 'ხელმოწერა: ____________________', size: 22 })] }),
                    ],
                  }),
                  new TableCell({
                    width: { size: 50, type: WidthType.PERCENTAGE },
                    borders: DOCX_NO_BORDERS,
                    margins: { top: 160, bottom: 160, left: 160, right: 160 },
                    children: [
                      new Paragraph({ spacing: { after: 140 }, children: [new TextRun({ text: 'შემსრულებელი', bold: true, size: 22 })] }),
                      new Paragraph({ children: [new TextRun({ text: `${project.insider_entity_type || ''} ${project.insider_name_field || ''}`.trim(), size: 22 })] }),
                      ...(project.insider_director ? [new Paragraph({ children: [new TextRun({ text: `დირექტორი: ${project.insider_director}`, size: 22 })] })] : []),
                      new Paragraph({ text: '' }),
                      new Paragraph({ children: [new TextRun({ text: 'ხელმოწერა: ____________________', size: 22 })] }),
                    ],
                  }),
                ],
              }),
            ],
          }),
        ],
      },
    ],
  });

  const buffer = await Packer.toBuffer(doc);
  return Buffer.from(buffer);
}

async function buildPdfPrintable(data: PrintableData): Promise<Buffer> {
  const { project, certDate, rows, totals } = data;
  const certDateDisplay = formatDateDdMmYyyy(certDate);
  const contractDateText = formatGeorgianDate(toDateKey(project.date), true);
  const currencyCode = String(project.currency || 'GEL').toUpperCase();

  const intro =
    `ერთი მხრივ ${project.entity_type || ''} ${project.name || ''}${representedBy(project.director)} (შემდგომში დამკვეთი).\n` +
    `მისამართი: ${project.address_line_1 || ''} ${project.address_line_2 || ''}\n` +
    `საიდენტიფიკაციო კოდი: ${project.identification_number || ''}\n\n` +
    `მეორე მხრივ ${project.insider_entity_type || ''} ${project.insider_name_field || ''}${representedBy(project.insider_director)} (შემდგომში შემსრულებელი).\n` +
    `მისამართი: ${project.insider_address_line_1 || ''} ${project.insider_address_line_2 || ''}\n` +
    `საიდენტიფიკაციო ნომერი: ${project.insider_identification_number || ''}\n\n` +
    `${contractDateText ? `${contractDateText} ხელშეკრულების თანახმად` : 'ხელშეკრულების თანახმად'} დამკვეთმა მიიღო, ხოლო შემსრულებელმა ჩააბარა დამკვეთის ობიექტზე მისამართზე ${project.address || ''} ქვემოთ მოცემული ერთეულები:`;

  const PDFDocument = serverRequire('pdfkit');

  const fontPath = path.join(
    process.cwd(),
    'app',
    'api',
    'export',
    'handover-print-form',
    'fonts',
    'noto-sans-georgian-georgian-400-normal.woff',
  );

  const hasGeoFont = fs.existsSync(fontPath);
  const geoFontBuffer = hasGeoFont ? fs.readFileSync(fontPath) : null;
  const latinFontPath = path.join(
    process.cwd(),
    'app',
    'api',
    'export',
    'handover-print-form',
    'fonts',
    'noto-sans-georgian-latin-400-normal.woff',
  );
  const hasLatinFont = fs.existsSync(latinFontPath);
  const latinFontBuffer = hasLatinFont ? fs.readFileSync(latinFontPath) : null;
  const activeFont = hasGeoFont ? 'Geo' : 'Helvetica';
  const numberFont = hasLatinFont ? 'Latin' : activeFont;

  const doc = new PDFDocument({
    size: 'A4',
    layout: 'portrait',
    margins: { top: 42, right: 38, bottom: 42, left: 38 },
    bufferPages: true,
    font: hasGeoFont ? geoFontBuffer : 'Helvetica',
  });

  if (hasGeoFont && geoFontBuffer) {
    doc.registerFont('Geo', geoFontBuffer);
  }
  if (hasLatinFont && latinFontBuffer) {
    doc.registerFont('Latin', latinFontBuffer);
  }
  doc.font(activeFont);

  const isGeorgianChar = (ch: string) => /[\u10A0-\u10FF\u1C90-\u1CBF\u2D00-\u2D2F]/.test(ch);
  const fontForGeo = (geo: boolean) => (geo ? activeFont : numberFont);
  const splitScriptRuns = (text: string): Array<{ text: string; geo: boolean }> => {
    const out: Array<{ text: string; geo: boolean }> = [];
    for (const ch of text) {
      const geo = isGeorgianChar(ch);
      const last = out[out.length - 1];
      if (last && last.geo === geo) last.text += ch;
      else out.push({ text: ch, geo });
    }
    return out;
  };
  const mixedLineWidth = (text: string, size: number): number => {
    let total = 0;
    for (const run of splitScriptRuns(text)) {
      doc.font(fontForGeo(run.geo)).fontSize(size);
      total += doc.widthOfString(run.text);
    }
    return total;
  };
  // Single-line text with manual alignment; Georgian letters use the Georgian font, everything else (digits, Latin, punctuation) uses the Latin font so numbers are not dropped.
  const drawMixedLine = (
    text: string,
    x: number,
    y: number,
    width: number,
    align: 'left' | 'center' | 'right',
    size: number,
    color = '#000000',
  ) => {
    const runs = splitScriptRuns(text);
    if (runs.length === 0) return;
    const total = mixedLineWidth(text, size);
    let startX = x;
    if (align === 'center') startX = x + Math.max(0, (width - total) / 2);
    else if (align === 'right') startX = x + Math.max(0, width - total);
    doc.fillColor(color);
    runs.forEach((run, i) => {
      doc.font(fontForGeo(run.geo)).fontSize(size);
      if (i === 0) doc.text(run.text, startX, y, { continued: i < runs.length - 1, lineBreak: false });
      else doc.text(run.text, { continued: i < runs.length - 1, lineBreak: false });
    });
  };
  // Left-aligned, wrapping text starting at (x, y).
  const drawMixedLeft = (text: string, x: number, y: number, width: number, size: number, lineGap = 0) => {
    const runs = splitScriptRuns(text.length ? text : ' ');
    doc.fillColor('#000000');
    runs.forEach((run, i) => {
      doc.font(fontForGeo(run.geo)).fontSize(size);
      const opts = { continued: i < runs.length - 1, align: 'left' as const, width, lineGap };
      if (i === 0) doc.text(run.text, x, y, opts);
      else doc.text(run.text, opts);
    });
  };

  const contentX = doc.page.margins.left;
  const contentWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;

  drawMixedLine('მიღება-ჩაბარების აქტი', contentX, doc.y, contentWidth, 'center', 11);
  doc.font(activeFont).fontSize(11);
  doc.y = doc.y + doc.currentLineHeight();
  doc.moveDown(0.2);
  drawMixedLine(certDateDisplay, contentX, doc.y, contentWidth, 'center', 11);
  doc.font(activeFont).fontSize(11);
  doc.y = doc.y + doc.currentLineHeight();
  doc.moveDown(0.8);

  for (const para of intro.split('\n')) {
    if (para.length === 0) {
      doc.font(activeFont).fontSize(11);
      doc.moveDown(0.5);
      continue;
    }
    drawMixedLeft(para, contentX, doc.y, contentWidth, 11, 2);
  }
  doc.moveDown(1);

  const tableBottomPadding = 40;
  const minRowHeight = 22;

  const headers = handoverTableHeaders(currencyCode);
  const xStart = doc.page.margins.left;
  const tableWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;

  const bodyCellRows: string[][] =
    rows.length === 0
      ? [['', 'ამ სერტიფიკატის თარიღისთვის მონაცემები არ მოიძებნა.', '', '', '', '', '', '', '']]
      : rows.map((row) => [
          String(row.index),
          row.jobName || '-',
          row.brandName || '-',
          row.factoryNo || '-',
          row.weight == null ? '-' : `${row.weight} კგ`,
          row.floors == null ? '-' : String(row.floors),
          row.liftCertDocNo || '-',
          formatMoney(row.sellingPrice),
          formatMoney(row.totalGel),
        ]);

  const totalCells = [
    '',
    '',
    '',
    '',
    '',
    '',
    'ჯამი',
    formatMoney(totals.nominal),
    totals.gelCount > 0 ? formatMoney(totals.gel) : '-',
  ];

  // Columns sized to their contents (shared with the DOCX: lib/handovers/act-table-widths.ts). Left
  // columns wrap at spaces; centred and right-aligned cells are drawn on one line, so their whole text
  // is kept together ( glues the words for the sizing only).
  const GLUE = '';
  const leftColumns = new Set([1, 2, 3]);
  const glued = (cells: Array<string | null>) =>
    cells.map((c, i) => (c == null || leftColumns.has(i) ? c : c.replace(/ /g, GLUE)));
  const sizingRows = [
    { cells: glued(headers), bold: true, header: true },
    ...(rows.length === 0 ? [] : bodyCellRows.map((cells) => ({ cells: glued(cells) }))),
    ...(rows.length === 0 ? [] : [{ cells: glued([null, null, null, null, null, null, null, totalCells[7], totalCells[8]]), bold: true }]),
  ];
  const fit = fitColumnWidthsWithFont(
    sizingRows,
    headers.length,
    Math.floor(tableWidth),
    10,
    [
      { body: 10, header: 10 },
      { body: 10, header: 9 },
      { body: 10, header: 8 },
      { body: 9, header: 8 },
      { body: 8, header: 7 },
    ],
    (text, size) => mixedLineWidth(text.split(GLUE).join(' '), size),
  );
  const TABLE_FONT = fit.step.body;
  const HEADER_FONT = fit.step.header;
  const colWidths = fit.widths.map((w) => Math.floor(w));
  colWidths[1] += Math.floor(tableWidth) - colWidths.reduce((a, b) => a + b, 0);

  let y = doc.y;
  const textAlignByColumn: Array<'left' | 'center' | 'right'> = [
    'center',
    'left',
    'left',
    'left',
    'center',
    'center',
    'center',
    'right',
    'right',
  ];
  const getContentBottom = () => doc.page.height - doc.page.margins.bottom - tableBottomPadding;

  const measureRowHeight = (cells: string[], opts: { isHeader?: boolean; isTotal?: boolean }) => {
    const fontSize = opts.isHeader ? HEADER_FONT : TABLE_FONT;
    let maxHeight = minRowHeight;
    cells.forEach((cell, index) => {
      const innerWidth = Math.max((colWidths[index] ?? 80) - 8, 16);
      let measured = fontSize * 1.3;
      if (textAlignByColumn[index] === 'left') {
        doc.font(activeFont).fontSize(fontSize);
        measured = doc.heightOfString(cell, {
          width: innerWidth,
          align: 'left',
          lineGap: 2,
        });
      }
      maxHeight = Math.max(maxHeight, measured + 12);
    });
    return maxHeight;
  };

  const drawRow = (
    cells: string[],
    opts: { isHeader?: boolean; isTotal?: boolean; rowHeight: number },
  ) => {
    let x = xStart;
    cells.forEach((cell, index) => {
      const width = colWidths[index] ?? 80;
      if (opts.isHeader || opts.isTotal) {
        doc.save();
        doc.rect(x, y, width, opts.rowHeight).fillAndStroke('#EFEFEF', '#000000');
        doc.restore();
      } else {
        doc.rect(x, y, width, opts.rowHeight).stroke();
      }

      const cellSize = opts.isHeader ? HEADER_FONT : TABLE_FONT;
      const cellAlign = textAlignByColumn[index];
      if (cellAlign === 'left') {
        drawMixedLeft(cell, x + 4, y + 4, width - 8, cellSize);
      } else {
        drawMixedLine(cell, x + 4, y + 4, width - 8, cellAlign, cellSize);
      }
      x += width;
    });
    y += opts.rowHeight;
  };

  const addPageAndHeader = () => {
    doc.addPage({ size: 'A4', layout: 'portrait', margins: { top: 42, right: 38, bottom: 42, left: 38 } });
    y = doc.page.margins.top;
    const headerHeight = measureRowHeight(headers, { isHeader: true });
    drawRow(headers, { isHeader: true, rowHeight: headerHeight });
  };

  const headerHeight = measureRowHeight(headers, { isHeader: true });
  drawRow(headers, { isHeader: true, rowHeight: headerHeight });

  if (rows.length === 0) {
    const noDataRow = ['', 'ამ სერტიფიკატის თარიღისთვის მონაცემები არ მოიძებნა.', '', '', '', '', '', '', ''];
    const noDataHeight = measureRowHeight(noDataRow, {});
    if (y + noDataHeight > getContentBottom()) {
      addPageAndHeader();
    }
    drawRow(noDataRow, { rowHeight: noDataHeight });
  } else {
    rows.forEach((row) => {
      const cells = [
        String(row.index),
        row.jobName || '-',
        row.brandName || '-',
        row.factoryNo || '-',
        row.weight == null ? '-' : `${row.weight} კგ`,
        row.floors == null ? '-' : String(row.floors),
        row.liftCertDocNo || '-',
        formatMoney(row.sellingPrice),
        formatMoney(row.totalGel),
      ];

      const rowHeight = measureRowHeight(cells, {});
      if (y + rowHeight > getContentBottom()) {
        addPageAndHeader();
      }

      drawRow(cells, { rowHeight });
    });

    const totalRow = [
      '',
      '',
      '',
      '',
      '',
      '',
      'ჯამი',
      formatMoney(totals.nominal),
      totals.gelCount > 0 ? formatMoney(totals.gel) : '-',
    ];

    const totalHeight = measureRowHeight(totalRow, { isTotal: true });
    if (y + totalHeight > getContentBottom()) {
      addPageAndHeader();
    }
    drawRow(totalRow, { isTotal: true, rowHeight: totalHeight });
  }

  y += 16;
  doc.y = y;
  for (const line of HANDOVER_NOTES.split('\n')) {
    if (doc.y > doc.page.height - doc.page.margins.bottom - 40) {
      doc.addPage({ size: 'A4', layout: 'portrait', margins: { top: 42, right: 38, bottom: 42, left: 38 } });
      doc.y = doc.page.margins.top;
    }
    drawMixedLeft(line.length ? line : ' ', xStart, doc.y, tableWidth, 11, 2);
  }
  y = doc.y + 24;
  const sigBoxHeight = 130;
  if (y + sigBoxHeight > doc.page.height - doc.page.margins.bottom) {
    doc.addPage({ size: 'A4', layout: 'portrait', margins: { top: 42, right: 38, bottom: 42, left: 38 } });
    y = doc.page.margins.top;
  }

  const sigGap = 18;
  const sigBoxWidth = Math.floor((tableWidth - sigGap) / 2);
  const sigPad = 10;
  const drawSignatureBox = (bx: number, title: string, entity: string, director: string) => {
    const innerW = sigBoxWidth - 2 * sigPad;
    drawMixedLine(title, bx + sigPad, y + sigPad, innerW, 'left', 11);
    drawMixedLine(entity, bx + sigPad, y + sigPad + 26, innerW, 'left', 11);
    if (director && director !== '-') drawMixedLine(`დირექტორი: ${director}`, bx + sigPad, y + sigPad + 44, innerW, 'left', 11);
    drawMixedLine('ხელმოწერა: ____________________', bx + sigPad, y + sigBoxHeight - 26, innerW, 'left', 11);
  };
  drawSignatureBox(
    xStart,
    'დამკვეთი',
    `${project.entity_type || ''} ${project.name || ''}`.trim(),
    project.director || '-',
  );
  drawSignatureBox(
    xStart + sigBoxWidth + sigGap,
    'შემსრულებელი',
    `${project.insider_entity_type || ''} ${project.insider_name_field || ''}`.trim(),
    project.insider_director || '-',
  );
  y += sigBoxHeight;

  const pageRange = doc.bufferedPageRange();
  for (let i = 0; i < pageRange.count; i += 1) {
    doc.switchToPage(i);
    const pageLabel = `Page ${i + 1} / ${pageRange.count}`;
    drawMixedLine(pageLabel, 0, doc.page.height - 24, doc.page.width, 'center', 11);
  }

  return toPdfBuffer(doc);
}

function buildContentDisposition(fileName: string) {
  const fileNameAscii = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  return `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}; filename="${fileNameAscii}"`;
}

function buildPerDateFileName(projectToken: string, certDate: string, today: string, format: ExportFormat) {
  const dateToken = sanitizeFilePart(certDate, 'cert-date');
  return `handover-print-${projectToken}-${dateToken}-${today}.${format}`;
}

function buildZipFileName(projectToken: string, today: string, format: ExportFormat) {
  return `handover-print-${projectToken}-${today}-${format}.zip`;
}

async function buildPrintableBuffer(data: PrintableData, format: ExportFormat): Promise<PrintableBuildResult> {
  if (format === 'docx') {
    return { buffer: await buildDocxPrintable(data) };
  }
  // PDF: prefer a high-fidelity conversion of the DOCX so the PDF matches Word output exactly
  // (fonts, tables, spacing). Fall back to the hand-drawn pdfkit renderer when conversion is
  // unavailable (no API key) or fails for any reason, so PDF export never breaks.
  if (isPdfConversionConfigured()) {
    try {
      const docxBuffer = await buildDocxPrintable(data);
      const convertedBuffer = await convertDocxToPdf(docxBuffer, 'handover.docx');
      console.info('Printable PDF renderer: cloudconvert');
      return { buffer: convertedBuffer, pdfRenderer: 'cloudconvert' };
    } catch (error) {
      console.error('DOCX->PDF conversion failed; falling back to pdfkit renderer:', error);
    }
  }
  console.warn('Printable PDF renderer: pdfkit-fallback');
  return { buffer: await buildPdfPrintable(data), pdfRenderer: 'pdfkit-fallback' };
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth();
  if (isAuthError(auth)) return auth;

  try {
    const body = await req.json().catch(() => ({}));
    const projectUuid = String(body?.projectUuid || '').trim();
    const certDate = String(body?.certDate || '').trim();
    const certDates = Array.isArray(body?.certDates)
      ? body.certDates.map((x: unknown) => String(x || '').trim()).filter(Boolean)
      : [];
    const zipRequested = Boolean(body?.zip);
    const format = String(body?.format || '').toLowerCase() as ExportFormat;

    const requestedDates: string[] = certDates.length > 0 ? certDates : (certDate ? [certDate] : []);
    const uniqueDates: string[] = Array.from(new Set(requestedDates)).sort((a, b) => a.localeCompare(b));

    if (!projectUuid || !UUID_REGEX.test(projectUuid)) {
      return NextResponse.json({ error: 'Valid projectUuid is required' }, { status: 400 });
    }
    if (uniqueDates.length === 0) {
      return NextResponse.json({ error: 'At least one cert date is required' }, { status: 400 });
    }
    if (uniqueDates.some((d) => !/^\d{4}-\d{2}-\d{2}$/.test(d))) {
      return NextResponse.json({ error: 'All certDates must use YYYY-MM-DD format' }, { status: 400 });
    }
    if (format !== 'pdf' && format !== 'docx') {
      return NextResponse.json({ error: 'format must be "pdf" or "docx"' }, { status: 400 });
    }

    const baseData = await loadPrintableBaseData(projectUuid);

    // The act must not go out with blank parties or address: report what is missing so the page can
    // ask for it, save it, and request the document again (added 2026-12-08).
    if (!baseData.project.customer_uuid || !baseData.project.insider_uuid) {
      return NextResponse.json(
        {
          error: !baseData.project.customer_uuid
            ? 'The project has no counteragent (customer). Set it on the Projects page first.'
            : 'The project has no insider (contractor). Set it on the Projects page first.',
        },
        { status: 409 },
      );
    }
    const missingFields = findMissingActFields(baseData.project);
    if (missingFields.length > 0) {
      return NextResponse.json(
        {
          code: 'ACT_FIELDS_MISSING',
          error: `The handover act has empty fields: ${missingFields.join(', ')}`,
          missingFields,
          customerName: baseData.project.name,
          insiderName: baseData.project.insider_name_field,
        },
        { status: 409 },
      );
    }

    const today = new Date().toISOString().split('T')[0];
    const projectToken = sanitizeFilePart(baseData.project.project_index || baseData.project.project_name, 'project');
    const shouldZip = zipRequested || uniqueDates.length > 1;

    if (shouldZip) {
      const zip = new JSZip();
      const pdfRenderers = new Set<'cloudconvert' | 'pdfkit-fallback'>();

      for (const dateKey of uniqueDates) {
        const data = buildPrintableDataForDate(baseData, dateKey);
        const buildResult = await buildPrintableBuffer(data, format);
        const fileBuffer = buildResult.buffer;
        if (format === 'pdf' && buildResult.pdfRenderer) {
          pdfRenderers.add(buildResult.pdfRenderer);
        }
        const fileName = buildPerDateFileName(projectToken, dateKey, today, format);
        zip.file(fileName, fileBuffer);
      }

      const zipBytes = await zip.generateAsync({
        type: 'uint8array',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });

      const zipFileName = buildZipFileName(projectToken, today, format);
      const responseBody = toResponseArrayBuffer(zipBytes);
      const headers: Record<string, string> = {
        'Content-Type': 'application/zip',
        'Content-Disposition': buildContentDisposition(zipFileName),
        'Cache-Control': 'no-store',
      };
      if (format === 'pdf' && pdfRenderers.size > 0) {
        headers['X-Printable-Pdf-Renderer'] = Array.from(pdfRenderers).join(',');
      }

      return new NextResponse(responseBody, {
        headers,
      });
    }

    const selectedDate = uniqueDates[0];
    const data = buildPrintableDataForDate(baseData, selectedDate);
    const fileName = buildPerDateFileName(projectToken, selectedDate, today, format);
    const buildResult = await buildPrintableBuffer(data, format);
    const responseBody = toResponseArrayBuffer(buildResult.buffer);

    if (format === 'docx') {
      return new NextResponse(responseBody, {
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          'Content-Disposition': buildContentDisposition(fileName),
          'Cache-Control': 'no-store',
        },
      });
    }

    return new NextResponse(responseBody, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': buildContentDisposition(fileName),
        'Cache-Control': 'no-store',
        ...(buildResult.pdfRenderer ? { 'X-Printable-Pdf-Renderer': buildResult.pdfRenderer } : {}),
      },
    });
  } catch (error: any) {
    console.error('POST /api/export/handover-print-form error:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to generate printable handover form' },
      { status: 500 },
    );
  }
}
