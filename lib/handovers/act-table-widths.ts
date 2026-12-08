// Column widths for the handover act table (DOCX and the pdfkit PDF fallback), sized to fit the
// contents: a column is never narrower than its longest word, so headers such as "მწარმოებელი"
// are not broken in the middle (they were with the old fixed percentages, 2026-12-08). When the words
// do not fit across the page, the header row gets smaller first, then the whole table.

/** Rough advance width of one character, in em, for the fonts Word / LibreOffice pick for Georgian and Latin. */
function charEm(ch: string): number {
  const code = ch.codePointAt(0) ?? 0;
  if ((code >= 0x10a0 && code <= 0x10ff) || (code >= 0x1c90 && code <= 0x1cbf)) return 0.68; // Georgian
  if (ch === ' ') return 0.28;
  if (/[0-9]/.test(ch)) return 0.56;
  if (/[A-Z]/.test(ch)) return 0.7;
  if (/[a-z]/.test(ch)) return 0.54;
  if ('.,:;\'|!'.includes(ch)) return 0.3;
  if ('()[]-/'.includes(ch)) return 0.36;
  return 0.62; // #, ₾, $, %, other symbols
}

/** Estimated width of a single line of text in points. */
export function estimateTextWidth(text: string, fontPt: number, bold = false): number {
  let em = 0;
  for (const ch of text) em += charEm(ch);
  return em * fontPt * (bold ? 1.06 : 1) * 1.02; // small safety margin
}

export type Measure = (text: string, fontPt: number, bold: boolean) => number;
/** A row of cells; `null` = not considered (e.g. covered by a column span). `header` rows use the header font size. */
export type SizingRow = { cells: Array<string | null | undefined>; bold?: boolean; header?: boolean };
export type FontStep = { body: number; header: number };

/** Default steps: body 11 pt as long as the headers fit at 9 pt or more, then smaller. */
export const DEFAULT_FONT_STEPS: FontStep[] = [
  { body: 11, header: 11 },
  { body: 11, header: 10 },
  { body: 11, header: 9 },
  { body: 10, header: 9 },
  { body: 10, header: 8 },
  { body: 9, header: 8 },
  { body: 8, header: 7 },
];

function columnNeeds(rows: SizingRow[], columnCount: number, step: FontStep, paddingPt: number, measure: Measure) {
  const min = new Array<number>(columnCount).fill(paddingPt + step.body);
  const pref = new Array<number>(columnCount).fill(paddingPt + step.body);
  for (const row of rows) {
    const fontPt = row.header ? step.header : step.body;
    const bold = Boolean(row.bold);
    for (let i = 0; i < columnCount; i += 1) {
      const text = row.cells[i];
      if (text == null || text === '') continue;
      const words = text.split(/\s+/).filter(Boolean);
      pref[i] = Math.max(pref[i], measure(text, fontPt, bold) + paddingPt);
      min[i] = Math.max(min[i], ...words.map((w) => measure(w, fontPt, bold) + paddingPt));
    }
  }
  return { min, pref };
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/**
 * Widths (points) for `columnCount` columns filling `available` points at one font step, or null when
 * even the longest words do not fit (the caller then tries a smaller step).
 */
export function fitColumnWidths(
  rows: SizingRow[],
  columnCount: number,
  available: number,
  step: FontStep,
  paddingPt: number,
  measure: Measure = estimateTextWidth,
): number[] | null {
  const { min, pref } = columnNeeds(rows, columnCount, step, paddingPt, measure);
  const sumPref = sum(pref);
  if (sumPref <= available) {
    // Everything fits on one line: share the spare room in proportion to the contents.
    return pref.map((w) => w + ((available - sumPref) * w) / sumPref);
  }
  const sumMin = sum(min);
  if (sumMin > available) return null;
  // Every word fits; give the rest to the columns whose text wraps, in proportion to how much they need.
  const need = pref.map((w, i) => w - min[i]);
  const sumNeed = sum(need);
  return min.map((w, i) => w + (sumNeed > 0 ? ((available - sumMin) * need[i]) / sumNeed : (available - sumMin) / columnCount));
}

/** Tries `steps` in order and returns the first that fits; if none does, the last step's word widths scaled to the page. */
export function fitColumnWidthsWithFont(
  rows: SizingRow[],
  columnCount: number,
  available: number,
  paddingPt: number,
  steps: FontStep[] = DEFAULT_FONT_STEPS,
  measure: Measure = estimateTextWidth,
): { step: FontStep; widths: number[] } {
  for (const step of steps) {
    const widths = fitColumnWidths(rows, columnCount, available, step, paddingPt, measure);
    if (widths) return { step, widths };
  }
  const step = steps[steps.length - 1];
  const { min } = columnNeeds(rows, columnCount, step, paddingPt, measure);
  const total = sum(min);
  return { step, widths: min.map((w) => (w * available) / total) };
}
