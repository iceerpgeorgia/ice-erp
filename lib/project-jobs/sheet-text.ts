// Text of a workbook for the model. A large workbook is shortened so that every
// sheet gets its share: small sheets (like a price summary sheet after many
// specification sheets) are always sent whole, and only the large sheets are cut.

export type SheetText = { name: string; text: string };

/** Fits the sheets into `maxChars`; sheets stay in workbook order. */
export function fitSheets(sheets: SheetText[], maxChars: number): string {
  const kept = new Map<number, string>();
  let budget = maxChars;
  const bySize = sheets.map((sheet, index) => ({ index, sheet })).sort((a, b) => a.sheet.text.length - b.sheet.text.length);
  bySize.forEach(({ index, sheet }, position) => {
    const share = Math.max(0, Math.floor(budget / (bySize.length - position)));
    const text =
      sheet.text.length <= share
        ? sheet.text
        : `${sheet.text.slice(0, share)}\n[the rest of this sheet was not sent: ${sheet.text.length - share} characters]`;
    kept.set(index, text);
    budget -= Math.min(sheet.text.length, share);
  });
  return sheets.map((sheet, index) => `Sheet "${sheet.name}":\n${kept.get(index)}`).join('\n\n');
}
