'use client';

import { useEffect, useState } from 'react';
import type { CashLookups } from '@/lib/cash/import-rows';

/** Employees, companies, currencies and counteragents, loaded when a cash window first opens. */
export function useCashLookups(enabled: boolean): CashLookups | null {
  const [lookups, setLookups] = useState<CashLookups | null>(null);
  useEffect(() => {
    if (!enabled || lookups) return;
    let active = true;
    fetch('/api/cash-transactions/lookups')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data) setLookups(data);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [enabled, lookups]);
  return lookups;
}

export const personOptions = (people: CashLookups['employees']) =>
  people.map((p) => ({ value: p.uuid, label: p.taxId ? `${p.name} (${p.taxId})` : p.name }));

/** The error text of a failed request, or the fallback. */
export async function errorOf(res: Response, fallback: string): Promise<string> {
  const body = await res.json().catch(() => null);
  return typeof body?.error === 'string' ? body.error : fallback;
}
