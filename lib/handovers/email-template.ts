/**
 * The handover email for the customer, built like the "Email Template" sheet the user added to the
 * Handovers export: a greeting, the lifts with a certificate, the payments, and the payments split
 * by lift in the project's currency and in GEL. The HTML uses inline styles only, so Outlook keeps it.
 */
export type EmailJob = {
  jobUuid: string;
  jobName: string;
  factoryNo: string | null;
  brandName: string | null;
  floors: number | null;
  sellingPrice: number;
  paidNominal: number;
  paidGel: number;
  /** 0-100 */
  paidPercent: number;
  debitNominal: number;
  totalGel: number;
  certDate: string | null;
  certDocNo: string | null;
};

/** One transaction's share for one lift; a transaction without distributions has one row with jobUuid null. */
export type EmailDistribution = {
  /** ID1 of the transaction (the bank's document key) */
  id1: string;
  id2: string;
  date: string | null;
  jobUuid: string | null;
  amount: number;
  amountGel: number;
};

export type EmailTemplateInput = {
  contractDate: string | null;
  currency: string;
  jobs: EmailJob[];
  distributions: EmailDistribution[];
};

type Payment = { label: string; date: string | null; amount: number; gel: number; byJob: Map<string, { amount: number; gel: number }> };

const CASH_ID1 = 'CASH';
const sum = (values: number[]) => Math.round(values.reduce((s, v) => s + v, 0) * 100) / 100;

export function buildEmailData(input: EmailTemplateInput) {
  // As in the sheet: only lifts that have a certificate number
  const jobs = input.jobs
    .filter((j) => j.jobName && String(j.certDocNo ?? '').trim())
    .sort((a, b) => a.jobName.localeCompare(b.jobName, 'en', { numeric: true }));

  // One payment per ID1, so the parts of a split transaction are together. Every cash transaction
  // has the same ID1, so cash is told apart by its own number.
  const payments = new Map<string, Payment>();
  for (const d of input.distributions) {
    if (!d.id1) continue;
    const isCash = d.id1 === CASH_ID1;
    const key = isCash ? `${d.id1}:${d.id2}` : d.id1;
    let p = payments.get(key);
    if (!p) {
      p = { label: isCash ? 'ნაღდი' : d.id1, date: d.date, amount: 0, gel: 0, byJob: new Map() };
      payments.set(key, p);
    }
    p.amount += d.amount;
    p.gel += d.amountGel;
    if (d.jobUuid) {
      const cell = p.byJob.get(d.jobUuid) ?? { amount: 0, gel: 0 };
      cell.amount += d.amount;
      cell.gel += d.amountGel;
      p.byJob.set(d.jobUuid, cell);
    }
  }
  const list = Array.from(payments.values()).sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')));
  return { jobs, payments: list };
}

const fmtDate = (value: string | null) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? '');
  return m ? `${m[3]}.${m[2]}.${m[1]}` : '';
};
/** Excel's accounting format: zero is a dash, negatives are in parentheses. */
const fmtMoney = (value: number) => {
  const v = Math.round(value * 100) / 100;
  if (!v) return '-';
  const text = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return v < 0 ? `(${text})` : text;
};
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

type Cell = { text: string; align?: 'left' | 'center' | 'right'; head?: boolean; bold?: boolean; colSpan?: number; rowSpan?: number };
type Block = { type: 'text'; lines: string[] } | { type: 'table'; widths: number[]; rows: Cell[][] };

const head = (text: string, align: Cell['align'] = 'left', extra: Partial<Cell> = {}): Cell => ({ text, align, head: true, ...extra });
const cell = (text: string | number | null, align: Cell['align'] = 'left'): Cell => ({ text: text == null ? '' : String(text), align });
const money = (value: number, bold = false): Cell => ({ text: fmtMoney(value), align: 'right', bold });

function buildBlocks(input: EmailTemplateInput): Block[] {
  const { jobs, payments } = buildEmailData(input);
  const cur = input.currency;

  const lifts: Cell[][] = [
    [
      head('#'), head('საქარხნო #'), head('მწარმოებელი'), head('სართულები'), head(`გასაყიდი ფასი ${cur}`),
      head(`გადახდილი ${cur}`), head('გადახდილი GEL'), head('გადახდილი %'), head(`დავალიანება ${cur}`),
      head('ღირებულება GEL'), head('სერტიფიკატის თარიღი'), head('სერტიფიკატის #'),
    ],
    ...jobs.map((j) => [
      cell(j.jobName), cell(j.factoryNo), cell(j.brandName), cell(j.floors, 'right'), money(j.sellingPrice),
      money(j.paidNominal), money(j.paidGel), cell(`${Math.round(j.paidPercent)}%`, 'right'), money(j.debitNominal),
      money(j.totalGel), cell(fmtDate(j.certDate), 'center'), cell(j.certDocNo, 'center'),
    ]),
    [
      { text: 'ჯამი', align: 'center', colSpan: 4 }, money(sum(jobs.map((j) => j.sellingPrice))),
      money(sum(jobs.map((j) => j.paidNominal))), money(sum(jobs.map((j) => j.paidGel))), cell(''),
      money(sum(jobs.map((j) => j.debitNominal))), money(sum(jobs.map((j) => j.totalGel))), cell(''), cell(''),
    ],
  ];

  const paid: Cell[][] = [
    [head('#', 'center'), head('თარიღი', 'center'), head('თანხა GEL', 'center'), head(`თანხა ${cur}`, 'center')],
    ...payments.map((p) => [cell(p.label), cell(fmtDate(p.date), 'center'), money(p.gel), money(p.amount)]),
    [
      { text: 'ჯამი', align: 'center', bold: true, colSpan: 2 },
      money(sum(payments.map((p) => p.gel)), true), money(sum(payments.map((p) => p.amount)), true),
    ],
  ];

  const split = (field: 'amount' | 'gel'): Block => {
    const value = (p: Payment, jobUuid: string) => p.byJob.get(jobUuid)?.[field] ?? 0;
    const columnTotals = payments.map((p) => sum(jobs.map((j) => value(p, j.jobUuid))));
    return {
      type: 'table',
      widths: [95, ...payments.map(() => 115), 125],
      rows: [
        [head('#'), ...payments.map((p) => head(p.label, 'center')), head('ჯამი', 'center', { rowSpan: 2 })],
        [head('თარიღი'), ...payments.map((p) => head(fmtDate(p.date), 'center'))],
        ...jobs.map((j) => [
          cell(j.jobName),
          ...payments.map((p) => money(value(p, j.jobUuid))),
          money(sum(payments.map((p) => value(p, j.jobUuid)))),
        ]),
        [{ text: 'ჯამი', bold: true }, ...columnTotals.map((v) => money(v, true)), money(sum(columnTotals), true)],
      ],
    };
  };

  return [
    {
      type: 'text',
      lines: [
        'მოგესალმებით,',
        `გიგზავნით მიმდინარე მდგომარეობით არსებულ ინფორმაციას ${fmtDate(input.contractDate)} გაფორმებული ხელშეკრულების მიხედვით ჩაბარებული ან ჩასაბარებელი ერთეულების შესახებ:`,
      ],
    },
    { type: 'table', widths: [95, 95, 108, 95, 145, 130, 127, 109, 139, 146, 177, 125], rows: lifts },
    { type: 'text', lines: ['ზემოთ მოცემულ ცხრილში ასახულია შემდეგი გადახდები:'] },
    { type: 'table', widths: [115, 100, 120, 120], rows: paid },
    { type: 'text', lines: ['ეს გადახდები ერთეულების მიხედით განაწილებულია შემდეგნაირად:', `განაწილება ${cur}`] },
    split('amount'),
    { type: 'text', lines: ['განაწილება GEL'] },
    split('gel'),
  ];
}

const FONT = 'font-family:Calibri,Sylfaen,sans-serif;font-size:12pt;color:#000000';

function tableHtml(block: Extract<Block, { type: 'table' }>): string {
  const total = block.widths.reduce((s, w) => s + w, 0);
  const rows = block.rows.map((row) => {
    // The cell under a rowSpan is not in its row, and it is always the last one, so widths stay in step
    let col = 0;
    const cells = row.map((c) => {
      const span = c.colSpan ?? 1;
      const width = block.widths.slice(col, col + span).reduce((s, w) => s + w, 0);
      col += span;
      const attrs = [
        `width="${width}"`,
        `align="${c.align ?? 'left'}"`,
        'valign="middle"',
        c.colSpan ? `colspan="${c.colSpan}"` : '',
        c.rowSpan ? `rowspan="${c.rowSpan}"` : '',
        c.head ? 'bgcolor="#D9D9D9"' : '',
      ].filter(Boolean).join(' ');
      const style = `width:${width}px;border:1px solid #000000;padding:1px 5px;text-align:${c.align ?? 'left'};${FONT}` +
        `${c.head ? ';background:#D9D9D9' : ';white-space:nowrap'}${c.bold ? ';font-weight:bold' : ''}`;
      return `<td ${attrs} style="${style}">${c.text ? esc(c.text) : '&nbsp;'}</td>`;
    });
    return `<tr>${cells.join('')}</tr>`;
  });
  return `<table border="1" cellspacing="0" cellpadding="0" width="${total}" style="border-collapse:collapse;width:${total}px;${FONT}">${rows.join('')}</table>`;
}

/** The email as HTML (what Outlook pastes) and as plain text with tabs (for programs without HTML). */
export function buildEmailTemplate(input: EmailTemplateInput): { html: string; text: string } {
  const blocks = buildBlocks(input);
  const html = blocks.map((b) => (b.type === 'table'
    ? tableHtml(b)
    : b.lines.map((l) => `<p style="margin:12pt 0;${FONT}">${esc(l)}</p>`).join(''))).join('');
  const text = blocks.map((b) => (b.type === 'table'
    ? b.rows.map((r) => r.map((c) => c.text + '\t'.repeat((c.colSpan ?? 1) - 1)).join('\t')).join('\n')
    : b.lines.join('\n\n'))).join('\n\n');
  return { html: `<html><head><meta charset="utf-8"></head><body>${html}</body></html>`, text };
}
