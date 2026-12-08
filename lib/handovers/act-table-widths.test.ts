import { estimateTextWidth, fitColumnWidths, fitColumnWidthsWithFont } from './act-table-widths';
import { findMissingActFields, type ActSource } from './act-fields';

const headers = ['#', 'კონტ. #', 'მწარმოებელი', 'ლიფტის #', 'ამწეობა (კგ)', 'სართ.', 'სერტ. #', 'თანხა USD', 'თანხა ₾'];
const body = [
  ['1', 'მშენებელი 2004 ლიფტი 1', 'SMEC', 'SM-2024-0012', '630 კგ', '12', 'LC-0001', '25,000.00', '68,750.00'],
  ['2', 'მშენებელი 2004 ლიფტი 2', 'SMEC', 'SM-2024-0013', '630 კგ', '12', 'LC-0002', '25,000.00', '68,750.00'],
];
const PAGE = 6.87 * 72;

describe('handover act table widths', () => {
  it('fills the page and keeps every word of every column on one line', () => {
    const rows: Array<{ cells: string[]; bold?: boolean; header?: boolean }> = [{ cells: headers, bold: true, header: true }, ...body.map((cells) => ({ cells }))];
    const { step, widths } = fitColumnWidthsWithFont(rows, 9, PAGE, 12);
    expect(step.body).toBeGreaterThanOrEqual(9);
    expect(widths.reduce((a, b) => a + b, 0)).toBeCloseTo(PAGE, 3);
    for (const row of rows) {
      row.cells.forEach((text, i) => {
        for (const word of text.split(/\s+/)) {
          expect(estimateTextWidth(word, row.header ? step.header : step.body, row.bold) + 12).toBeLessThanOrEqual(widths[i] + 1e-6);
        }
      });
    }
    // The header that used to break mid-word fits whole.
    expect(widths[2]).toBeGreaterThanOrEqual(estimateTextWidth('მწარმოებელი', step.header, true) + 12);
  });

  it('returns null when the longest words cannot fit, so a smaller font is tried', () => {
    expect(fitColumnWidths([{ cells: ['ძალიანგრძელისიტყვა'.repeat(5)] }], 1, 100, { body: 11, header: 11 }, 13)).toBeNull();
    const fit = fitColumnWidthsWithFont([{ cells: ['ა'.repeat(20), 'ბ'] }], 2, 120, 10);
    expect(fit.step.body).toBe(8);
    expect(fit.widths.reduce((a, b) => a + b, 0)).toBeCloseTo(120, 3);
  });
});

describe('handover act missing fields', () => {
  const full: ActSource = {
    address: 'თბილისი, ვაჟა-ფშაველას 1',
    name: 'მშენებელი 2004',
    director: 'გიორგი',
    address_line_1: 'თბილისი',
    address_line_2: null,
    identification_number: '123456789',
    insider_name_field: 'ICE',
    insider_director: 'ნიკა',
    insider_address_line_1: null,
    insider_address_line_2: 'თბილისი',
    insider_identification_number: '987654321',
  };

  it('finds nothing when the act is complete (either address line counts)', () => {
    expect(findMissingActFields(full)).toEqual([]);
  });

  it('lists blank and "-" fields', () => {
    expect(findMissingActFields({ ...full, director: '-', address: ' ', address_line_1: null })).toEqual([
      'project.address',
      'customer.director',
      'customer.address_line_1',
    ]);
  });
});
