// Pure helpers for the Add Project "Fill from document" suggestion (no database or SDK, so they can be
// tested on their own).

export type FinancialCodeOption = { uuid: string; code: string; name: string; validation: string | null };
export type NamedOption = { uuid: string; name: string };

/** A tax ID compared the way counteragents are matched: letters and digits only, upper case, no leading zeros. */
export function normalizeTaxId(value: string | null | undefined): string | null {
  const key = String(value ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .replace(/^0+/, '');
  return key.length >= 5 ? key : null;
}

/** Project names may hold only English letters, digits and spaces (the Add Project form's rule). */
export function safeProjectName(value: string | null | undefined): string | null {
  const name = String(value ?? '')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return name || null;
}

/** The code the model picked by its number in the list (1-based); null when out of range. */
export function matchFinancialCode(number: number | null | undefined, codes: FinancialCodeOption[]): FinancialCodeOption | null {
  if (!number || !Number.isInteger(number)) return null;
  return codes[number - 1] ?? null;
}
