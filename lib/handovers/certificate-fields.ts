/** Reads the fields of a lift inspection certificate from its OCR text and finds the job it belongs to. */

export type ParsedCertificateFields = {
  certificateNo: string | null;
  reportNo: string | null;
  liftNo: string | null;
  inspectionDate: string | null;
  issueDate: string | null;
  validUntil: string | null;
};

// Cyrillic letters that look like Latin ones: typed by mistake in factory numbers, or returned by OCR.
const CYRILLIC_LOOKALIKES: Record<string, string> = {
  А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T', У: 'Y', Х: 'X',
};

function toLatinLookalikes(value: string): string {
  return value.replace(/[АВЕКМНОРСТУХавекмнорстух]/g, (ch) => CYRILLIC_LOOKALIKES[ch.toUpperCase()] ?? ch);
}

export function normalizeLiftIdentifier(value: string | null | undefined): string {
  if (!value) return '';
  return toLatinLookalikes(String(value)).toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function parseDateToIso(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = String(value).match(/(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
  if (!match) return null;
  return `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
}

/**
 * The lift number follows the word "ლიფტი" ("ლიფტი № D022360E", "ლიფტი N K6NC 0409").
 * It may contain spaces, dashes and slashes ("QHE - 5945", "2022/1407 L2"), so the rest of the
 * line is taken as long as it is Latin letters, digits and these.
 * The maker's name also follows that word ("სამგზავრო ლიფტი Otis Electric Elevator Co."):
 * text without a digit is never a lift number, and a number after a №/N/No/# mark wins.
 */
function parseLiftNo(text: string): string | null {
  const pattern =
    /(?:ლიფტი|LIFT)\s*(№|#|N[O0]?(?=[\s.:№#]))?[\s.:№#–—-]*([A-Z0-9][A-Z0-9 \t/-]*)/gi;
  const candidates = Array.from(toLatinLookalikes(text).matchAll(pattern))
    .map((match) => ({ marked: Boolean(match[1]), value: match[2].toUpperCase().replace(/\s+/g, ' ').replace(/[ /-]+$/, '') }))
    .filter(({ value }) => /\d/.test(value) && normalizeLiftIdentifier(value).length >= 4);
  return (candidates.find((candidate) => candidate.marked) ?? candidates[0])?.value ?? null;
}

export function parseCertificateFields(rawText: string): ParsedCertificateFields {
  const text = String(rawText || '').replace(/\u00a0/g, ' ');

  const certNoMatch = text.match(/ინსპექტირების\s*სერტიფიკატი\s*№?\s*([A-Z0-9-]{3,})/i);
  const reportNoMatch = text.match(/ინსპექტირების\s*ანგარიში\s*№?\s*([A-Z0-9-]{3,})/i);
  const inspectionDateMatch = text.match(/ინსპექტირების\s*თარიღი\s*[:\-]?\s*(\d{1,2}[./-]\d{1,2}[./-]\d{4})/i);
  const issueDateMatch = text.match(/სერტ\.?\s*გაცემის\s*თარიღი\s*[:\-]?\s*(\d{1,2}[./-]\d{1,2}[./-]\d{4})/i);
  const validUntilMatch = text.match(/მოქმედებაშია\s*(\d{1,2}[./-]\d{1,2}[./-]\d{4})/i);

  return {
    certificateNo: certNoMatch?.[1] ?? null,
    reportNo: reportNoMatch?.[1] ?? null,
    liftNo: parseLiftNo(text),
    inspectionDate: parseDateToIso(inspectionDateMatch?.[1]),
    issueDate: parseDateToIso(issueDateMatch?.[1]),
    validUntil: parseDateToIso(validUntilMatch?.[1]),
  };
}

export function findMatchingJobsByLiftNo<T extends { factoryNo: string | null }>(
  liftNo: string | null,
  jobs: T[],
): T[] {
  const liftKey = normalizeLiftIdentifier(liftNo);
  if (!liftKey) return [];

  const exact = jobs.filter((job) => normalizeLiftIdentifier(job.factoryNo) === liftKey);
  if (exact.length > 0) return exact;

  // Fallback for minor OCR noise around separators.
  return jobs.filter((job) => {
    const factoryKey = normalizeLiftIdentifier(job.factoryNo);
    if (!factoryKey || factoryKey.length < 4) return false;
    return factoryKey.includes(liftKey) || liftKey.includes(factoryKey);
  });
}
