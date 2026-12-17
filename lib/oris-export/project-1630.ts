// The ORIS 1630 account of a project as typed in an Excel upload, written the way projects store it:
// account groups separated by single spaces, e.g. "1 6 30 2492", "1 6 31 810", "1 6 30 853 1".
// Accepted: "1 6 30 2492", "1_6_30_2492", "1630 2492", "1631 810" and a number alone ("2492" → "1 6 30 2492").

export function normalizeProject1630(input: unknown): string | null {
  const text = String(input ?? '')
    .replace(/[_\-.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return null;
  if (/^\d+$/.test(text)) return text.length >= 1 && !/^163[01]$/.test(text) ? `1 6 30 ${text}` : null;
  const compact = /^(163[01]) (\d+(?: \d+)*)$/.exec(text);
  if (compact) return `1 6 ${compact[1].slice(2)} ${compact[2]}`;
  if (/^1 6 3[01](?: \d+)+$/.test(text)) return text;
  return null;
}
