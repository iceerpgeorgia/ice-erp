// One "Match" value per waybill item: the matching step and the status, e.g. "6 (suggested)" or "1 (auto)".
// Items without a step (legacy, manual, none) show the status alone. The label is also the filter value.

export const MATCH_METHOD_STEP: Record<string, number> = {
  exact: 1,
  history: 2,
  fuzzy: 3,
  llm: 4,
  expanded: 5,
  kind: 6,
};

export const MATCH_STEP_NAMES: Record<number, string> = {
  1: 'Exact name',
  2: 'Bound before',
  3: 'Similar name',
  4: 'AI exact product',
  5: 'AI closest size',
  6: 'Same kind',
};

const STEP_METHOD: Record<number, string> = Object.fromEntries(
  Object.entries(MATCH_METHOD_STEP).map(([method, step]) => [step, method]),
);

export function matchLabel(method: string | null | undefined, status: string | null | undefined): string {
  const st = (status ?? '').trim();
  const step = method ? MATCH_METHOD_STEP[method] : undefined;
  if (step) return st ? `${step} (${st})` : String(step);
  if (method) return st ? `${method} (${st})` : method;
  return st;
}

/** Turns a label back into the stored method and status (method null = no step). */
export function parseMatchLabel(label: string): { method: string | null; status: string | null } | null {
  const text = label.trim();
  if (!text) return null;
  const m = /^(\S+?)(?:\s*\(([^)]*)\))?$/.exec(text);
  if (!m) return null;
  const head = m[1];
  const status = m[2] !== undefined ? m[2].trim() || null : null;
  if (/^\d+$/.test(head)) {
    const method = STEP_METHOD[Number(head)];
    return method ? { method, status } : null;
  }
  if (m[2] !== undefined) return { method: head, status }; // unknown method with a status
  return { method: null, status: head }; // status alone
}
