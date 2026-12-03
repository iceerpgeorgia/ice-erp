import { fitSheets } from './sheet-text';

describe('fitSheets', () => {
  it('sends a small workbook whole', () => {
    expect(fitSheets([{ name: 'A', text: 'x,1' }, { name: 'B', text: 'y,2' }], 1000)).toBe('Sheet "A":\nx,1\n\nSheet "B":\ny,2');
  });

  it('keeps a small last sheet whole when big sheets come first', () => {
    const big = 'a'.repeat(50_000);
    const sheets = [
      ...Array.from({ length: 15 }, (_, i) => ({ name: `Spec ${i}`, text: big })),
      { name: 'Sheet2', text: 'Type,FOB US$ Price/unit\nLEHY-M-II,96500' },
    ];
    const out = fitSheets(sheets, 200_000);
    expect(out).toContain('Sheet "Sheet2":\nType,FOB US$ Price/unit\nLEHY-M-II,96500');
    expect(out.length).toBeLessThan(200_000 + 16 * 200);
    expect(out.indexOf('Spec 14')).toBeLessThan(out.indexOf('Sheet2'));
    expect(out).toContain('[the rest of this sheet was not sent');
  });

  it('gives unused share to the larger sheets', () => {
    const out = fitSheets([{ name: 'S', text: 'x' }, { name: 'L', text: 'b'.repeat(500) }], 100);
    expect(out).toContain('b'.repeat(99));
  });
});
