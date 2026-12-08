'use client';

import type { BrandOption } from '@/lib/project-jobs/job-draft';
import { lt } from '@/lib/i18n/client';

/** Brand of a job, chosen from the Brands list; empty = no brand. */
export function BrandSelect({
  brands,
  value,
  onChange,
  className = '',
}: {
  brands: BrandOption[];
  value: string | null;
  onChange: (uuid: string | null) => void;
  className?: string;
}) {
  return (
    <select
      className={`rounded-md border border-input bg-background px-2 text-xs ${className}`}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value || null)}
      aria-label={lt('Brand')}
    >
      <option value="">—</option>
      {brands.map((b) => (
        <option key={b.uuid} value={b.uuid}>
          {b.name}
        </option>
      ))}
    </select>
  );
}
