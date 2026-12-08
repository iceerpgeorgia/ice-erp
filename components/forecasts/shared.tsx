'use client';

import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Sigma, Trash2, X } from 'lucide-react';
import type { PnlRule } from '@/lib/forecasts/engine';
import type { ForecastLine } from '@/lib/forecasts/store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Combobox } from '@/components/ui/combobox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { lt, ltx } from '@/lib/i18n/client';

export type FinancialCodeOption = {
  uuid: string;
  code: string;
  name: string;
  is_income: boolean;
  parent_uuid: string | null;
  is_bundle: boolean;
};

const nf2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
export const money = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : nf2.format(v));
export const whole = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : nf0.format(v));

export const RULE_LABELS: Record<PnlRule, string> = {
  amount: 'per unit',
  per_floor: '× floors',
  per_container: '× containers',
  percent: '% of costs subtotal',
  percent_costs: '% of costs subtotal',
  percent_sales: '% of net sales',
  markup: 'markup (% of rows)',
  subtotal: 'subtotal',
  unit_price: 'unit price (bundle)',
  share: '% share of parent',
};
/** Rules a leaf financial-code row can choose. */
const LEAF_RULES: PnlRule[] = ['amount', 'per_floor', 'per_container', 'percent_costs', 'percent_sales'];

/** Lines in tree order (parents before their children), with their depth. */
export function treeOrder(lines: ForecastLine[]): Array<{ line: ForecastLine; depth: number }> {
  const keys = new Set(lines.map((l) => l.key));
  const byParent = new Map<string, ForecastLine[]>();
  for (const l of lines) {
    const p = l.parentKey && keys.has(l.parentKey) ? l.parentKey : '';
    byParent.set(p, [...(byParent.get(p) || []), l]);
  }
  const out: Array<{ line: ForecastLine; depth: number }> = [];
  const walk = (parent: string, depth: number) => {
    for (const l of byParent.get(parent) || []) {
      out.push({ line: l, depth });
      walk(l.key, depth + 1);
    }
  };
  walk('', 0);
  return out;
}

/** Plain-words description of how a line is calculated. */
export function describeLine(line: ForecastLine, lines: ForecastLine[]): string {
  const names = (line.baseKeys || []).map((k) => lines.find((l) => l.key === k)?.label || k).join(' + ');
  const hasChildren = lines.some((l) => l.parentKey === line.key && l.rule !== 'subtotal');
  if (hasChildren && line.rule !== 'unit_price') return 'sum of the codes under it';
  switch (line.rule) {
    case 'amount': return 'amount per unit';
    case 'per_floor': return `${money(line.value)} × floors`;
    case 'per_container': return `${money(line.value)} × containers`;
    case 'percent_sales':
      return `${line.value}% of net sales (price without VAT)`;
    case 'percent':
    case 'percent_costs':
      return `${line.value}% of ${names || '…'}${line.multiplier && line.multiplier !== 1 ? ` × ${line.multiplier}` : ''}${line.includeMarkup ? ' × (1 + markup %)' : ''}`;
    case 'markup': return `markup ${line.value}% of ${names || '…'}`;
    case 'subtotal': return `sum of ${names || '…'}`;
    case 'unit_price': return 'unit price incl. VAT';
    case 'share': return `${line.value}% of the code above`;
    default: return '';
  }
}

const parseNum = (s: string): number | null => {
  if (s.trim() === '') return null;
  const n = Number(s.replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};

/** Number input that keeps the typed text while editing and reports a number (or null when empty). */
export function NumberCell({
  value,
  onChange,
  placeholder,
  className = 'w-24',
  disabled,
}: {
  value: number | null | undefined;
  onChange: (v: number | null) => void;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (value === null || value === undefined ? '' : String(value));
  return (
    <Input
      inputMode="decimal"
      className={`h-7 px-1.5 text-right text-xs tabular-nums ${className}`}
      value={shown}
      placeholder={placeholder}
      disabled={disabled}
      onChange={(e) => {
        setDraft(e.target.value);
        const n = parseNum(e.target.value);
        if (n !== null || e.target.value.trim() === '') onChange(n);
      }}
      onBlur={() => setDraft(null)}
    />
  );
}

const codeKey = (code: string) => `fc_${code.replace(/\./g, '_')}`;
const uniqueKey = (base: string, taken: Set<string>) => {
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}_${n}`)) n++;
  return `${base}_${n}`;
};

/**
 * "Of rows" picker: the rows a subtotal, a % row or a markup row is taken of. A markup row cannot be
 * taken of another markup row.
 */
export function OfRowsPicker({ line, lines, readOnly, onChange }: { line: ForecastLine; lines: ForecastLine[]; readOnly?: boolean; onChange: (baseKeys: string[]) => void }) {
  const base = line.baseKeys || [];
  return (
    <>
      {lt('Of rows:')}{' '}
      <Popover>
        <PopoverTrigger asChild>
          <button type="button" disabled={readOnly} className="w-full truncate rounded-md border px-2 py-1 text-left text-xs hover:bg-muted disabled:opacity-60" title={base.join(', ')}>
            {base.length ? base.map((k) => lines.find((x) => x.key === k)?.label || k).join(' + ') : lt('Choose rows…')}
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-80 max-h-80 overflow-auto p-2" align="start">
          {treeOrder(lines)
            .filter(({ line: x }) => x.key !== line.key && (line.rule !== 'markup' || x.rule !== 'markup'))
            .map(({ line: x, depth: d }) => {
              const checked = base.includes(x.key);
              return (
                <label key={x.key} className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-xs hover:bg-muted" style={{ paddingLeft: 4 + d * 12 }}>
                  <Checkbox checked={checked} onCheckedChange={(v) => onChange(v ? [...base, x.key] : base.filter((k) => k !== x.key))} />
                  <span className="truncate">{x.rule === 'subtotal' ? 'Σ ' : ''}{ltx(x.label)}</span>
                </label>
              );
            })}
        </PopoverContent>
      </Popover>
    </>
  );
}

/**
 * Editor of the financial-code matrix (a forecast's lines, or the template), as a tree that follows the
 * chart of financial codes: "+ Add row" adds a financial code or a subtotal; a code that has child codes
 * gets its own "+", which offers only those child codes; a bundle code brings all its child codes as
 * % shares. A code with child codes under it shows their sum.
 */
export function LinesEditor({
  lines,
  onChange,
  financialCodes,
  readOnly,
  mode = 'forecast',
}: {
  lines: ForecastLine[];
  onChange: (lines: ForecastLine[]) => void;
  financialCodes: FinancialCodeOption[];
  readOnly?: boolean;
  /** template: bundle shares are listed without a % (each forecast sets them). */
  mode?: 'template' | 'forecast';
}) {
  const [addingUnder, setAddingUnder] = useState<string | null>(null); // '' = top level
  const codeByUuid = useMemo(() => new Map(financialCodes.map((f) => [f.uuid, f])), [financialCodes]);
  const childCodes = useMemo(() => {
    const m = new Map<string, FinancialCodeOption[]>();
    for (const f of financialCodes) if (f.parent_uuid) m.set(f.parent_uuid, [...(m.get(f.parent_uuid) || []), f]);
    return m;
  }, [financialCodes]);
  const ordered = useMemo(() => treeOrder(lines), [lines]);
  const hasLineChildren = (key: string) => lines.some((l) => l.parentKey === key && l.rule !== 'subtotal');
  const byKey = useMemo(() => new Map(lines.map((l) => [l.key, l])), [lines]);
  /** A bundle payment row: sits directly under a bundle (unit price) row. */
  const isBundleChild = (l: ForecastLine) => !!l.parentKey && byKey.get(l.parentKey)?.rule === 'unit_price';
  /** Only one income row (with its bundle children) is allowed. */
  const incomeRoot = lines.find((l) => l.isIncome && !(l.parentKey && byKey.get(l.parentKey)?.isIncome));
  const option = (f: FinancialCodeOption) => ({ value: f.uuid, label: `${f.code} ${f.name.replace(/^[\d.]+\s*/, '')}${f.is_bundle ? ' (bundle)' : ''}`, keywords: `${f.code} ${f.name}` });

  const update = (key: string, patch: Partial<ForecastLine>) => onChange(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const addCode = (parentKey: string | null, uuid: string) => {
    const f = codeByUuid.get(uuid);
    if (!f) return;
    const taken = new Set(lines.map((l) => l.key));
    const key = uniqueKey(codeKey(f.code), taken);
    taken.add(key);
    const added: ForecastLine[] = [{
      key, label: f.name, rule: f.is_bundle ? 'unit_price' : 'amount', value: 0, baseKeys: [], multiplier: 1, includeMarkup: false,
      financialCodeUuid: f.uuid, parentKey, isIncome: f.is_income, sortOrder: 0,
    }];
    if (f.is_bundle) {
      for (const c of childCodes.get(f.uuid) || []) {
        const ck = uniqueKey(codeKey(c.code), taken);
        taken.add(ck);
        added.push({ key: ck, label: c.name, rule: 'share', value: 0, baseKeys: [], multiplier: 1, includeMarkup: false, financialCodeUuid: c.uuid, parentKey: key, isIncome: c.is_income, sortOrder: 0 });
      }
    }
    onChange([...lines, ...added]);
    setAddingUnder(null);
  };
  const addSubtotal = (parentKey: string | null) => {
    const key = uniqueKey('subtotal', new Set(lines.map((l) => l.key)));
    onChange([...lines, { key, label: 'Subtotal', rule: 'subtotal', value: 0, baseKeys: [], multiplier: 1, includeMarkup: false, financialCodeUuid: null, parentKey, sortOrder: 0 }]);
    setAddingUnder(null);
  };
  /** A markup row: its % and the rows it applies to are set in each forecast (the template keeps none). */
  const addMarkup = (parentKey: string | null) => {
    const key = uniqueKey('markup', new Set(lines.map((l) => l.key)));
    onChange([...lines, { key, label: 'Markup', rule: 'markup', value: 0, baseKeys: [], multiplier: 1, includeMarkup: false, financialCodeUuid: null, parentKey, sortOrder: 0 }]);
    setAddingUnder(null);
  };
  const subtreeKeys = (key: string): Set<string> => {
    const out = new Set([key]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const l of lines) if (l.parentKey && out.has(l.parentKey) && !out.has(l.key)) { out.add(l.key); grew = true; }
    }
    return out;
  };
  const remove = (key: string) => {
    const gone = subtreeKeys(key);
    const usedBy = lines.filter((l) => !gone.has(l.key) && (l.baseKeys || []).some((b) => gone.has(b))).map((l) => l.label);
    if (usedBy.length) {
      alert(lt('This row (or a row under it) is used by: {v0}. Remove it from those rows first.', { v0: usedBy.join(', ') }));
      return;
    }
    if (gone.size > 1 && !confirm(lt('Delete this row and the {v0} row(s) under it?', { v0: gone.size - 1 }))) return;
    onChange(lines.filter((l) => !gone.has(l.key)));
  };
  const move = (key: string, d: -1 | 1) => {
    const line = lines.find((l) => l.key === key);
    if (!line) return;
    const siblings = lines.filter((l) => (l.parentKey || null) === (line.parentKey || null));
    const i = siblings.findIndex((l) => l.key === key);
    const other = siblings[i + d];
    if (!other) return;
    const a = lines.indexOf(line);
    const b = lines.indexOf(other);
    const next = [...lines];
    [next[a], next[b]] = [next[b], next[a]];
    onChange(next);
  };

  const AddRow = ({ parentKey }: { parentKey: string | null }) => {
    const parent = parentKey ? lines.find((l) => l.key === parentKey) : null;
    const parentCode = parent?.financialCodeUuid ? codeByUuid.get(parent.financialCodeUuid) : null;
    const insideIncome = !!parent?.isIncome;
    const choices = (parentCode ? childCodes.get(parentCode.uuid) || [] : financialCodes).filter((f) => insideIncome || !incomeRoot || !f.is_income);
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-md border border-dashed bg-muted/30 p-2">
        <span className="text-xs text-muted-foreground">{parent ? lt('Under {v0}:', { v0: parent.label }) : lt('Add a row:')}</span>
        {choices.length > 0 && (
          <div className="w-[420px] max-w-full">
            <Combobox
              options={choices.map(option)}
              value=""
              onValueChange={(v) => v && addCode(parentKey, v)}
              placeholder={parent ? lt('Choose a child code…') : lt('Choose a financial code…')}
              searchPlaceholder={lt('Search code or name…')}
              triggerClassName="h-8 text-xs w-full justify-between"
            />
          </div>
        )}
        <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => addSubtotal(parentKey)}><Sigma className="mr-1 h-3.5 w-3.5" />{' '}{lt('Subtotal')}</Button>
        {parentKey === null && <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => addMarkup(parentKey)}><Plus className="mr-1 h-3.5 w-3.5" />{' '}{lt('Markup')}</Button>}
        <button type="button" className="p-1 text-muted-foreground hover:text-foreground" onClick={() => setAddingUnder(null)} aria-label={lt('Cancel')}><X className="h-4 w-4" /></button>
      </div>
    );
  };

  return (
    <div className="space-y-2">
      {lines.length === 0 ? (
        <div className="rounded-md border p-6 text-center text-sm text-muted-foreground">{lt('No rows yet. Use')}{' '}<b>{lt('+ Add row')}</b>{' '}{lt('to choose the first financial code, a subtotal or a markup.')}</div>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-xs">
            <thead className="bg-muted/50 text-left text-[11px] uppercase text-muted-foreground">
              <tr>
                <th className="px-2 py-2">{lt('Row')}</th>
                <th className="px-2 py-2 w-36">{lt('Rule')}</th>
                <th className="px-2 py-2 w-32"></th>
              </tr>
            </thead>
            <tbody>
              {ordered.map(({ line: l, depth }) => {
                const code = l.financialCodeUuid ? codeByUuid.get(l.financialCodeUuid) : null;
                const isParent = hasLineChildren(l.key) && l.rule !== 'unit_price';
                const canAddChild = !readOnly && l.rule !== 'subtotal' && l.rule !== 'share' && (!!code && (childCodes.get(code.uuid) || []).length > 0);
                const usesBase = !isParent && (l.rule === 'percent' || l.rule === 'percent_costs' || l.rule === 'subtotal' || l.rule === 'markup');
                return (
                  <FragmentRow key={l.key}>
                    <tr className={`border-t align-middle ${l.rule === 'subtotal' ? 'bg-muted/30 font-medium' : isParent || l.rule === 'unit_price' ? 'bg-muted/10 font-medium' : ''}`}>
                      <td className="px-2 py-1">
                        <div className="flex items-center gap-2" style={{ paddingLeft: depth * 18 }}>
                          {l.rule === 'subtotal' ? <Sigma className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /> : <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{code?.code || '—'}</span>}
                          <Input className="h-7 min-w-[220px] text-xs" value={l.label} disabled={readOnly} onChange={(e) => update(l.key, { label: e.target.value })} />
                          {code?.is_income && <span className="shrink-0 rounded bg-emerald-50 px-1 text-[10px] text-emerald-700">{lt('income')}</span>}
                        
                        {usesBase && (
                          <div className="pl-6 text-[11px] text-muted-foreground">
                            {l.rule === 'markup' && mode === 'forecast' ? (
                              <span>{lt('Marks up:')}{' '}{(l.baseKeys || []).map((k) => lines.find((x) => x.key === k)?.label || k).join(', ') || lt('no rows (chosen in the template)')}</span>
                            ) : (
                              <OfRowsPicker line={l} lines={lines} readOnly={readOnly} onChange={(baseKeys) => update(l.key, { baseKeys })} />
                            )}
                          </div>
                        )}
                        </div>
                      </td>
                      <td className="px-2 py-1">
                        {isParent ? <span className="text-muted-foreground">{lt('Σ codes under it')}</span>
                          : l.rule === 'unit_price' ? <span className="text-muted-foreground">{lt('unit price (bundle)')}</span>
                          : isBundleChild(l) ? (mode === 'template' ? <span className="text-muted-foreground">{lt('bundle payment')}</span> : (
                            <select className="h-7 w-full rounded-md border bg-background px-1 text-xs" value={l.rule === 'share' ? 'share' : 'amount'} disabled={readOnly}
                              onChange={(e) => update(l.key, { rule: e.target.value as PnlRule })}>
                              <option value="share">{lt('% of bundle')}</option>
                              <option value="amount">{lt('manual amount')}</option>
                            </select>
                          ))
                          : l.rule === 'markup' ? (mode === 'template' ? <span className="text-muted-foreground">{lt('markup (% set in each forecast)')}</span> : (
                            <div className="flex items-center gap-1">
                              <NumberCell value={l.value} disabled={readOnly} onChange={(v) => update(l.key, { value: v ?? 0 })} className="w-20" />
                              <span className="text-[11px] text-muted-foreground">{lt('% markup')}</span>
                            </div>
                          ))
                          : l.rule === 'subtotal' ? <span className="text-muted-foreground">{lt('subtotal')}</span>
                          : (
                            <select className="h-7 w-full rounded-md border bg-background px-1 text-xs" value={l.rule} disabled={readOnly} onChange={(e) => update(l.key, { rule: e.target.value as PnlRule })}>
                              {LEAF_RULES.map((r) => <option key={r} value={r}>{RULE_LABELS[r]}</option>)}
                            </select>
                          )}
                      </td>
                      <td className="px-1 py-1 whitespace-nowrap text-right">
                        {!readOnly && (
                          <>
                            {canAddChild && (
                              <button type="button" title={lt('Add a child code or a subtotal under this row')} className="p-1 text-muted-foreground hover:text-foreground" onClick={() => setAddingUnder(l.key)}><Plus className="h-3.5 w-3.5" /></button>
                            )}
                            <button type="button" className="p-1 text-muted-foreground hover:text-foreground" onClick={() => move(l.key, -1)} aria-label={lt('Move up')}><ArrowUp className="h-3.5 w-3.5" /></button>
                            <button type="button" className="p-1 text-muted-foreground hover:text-foreground" onClick={() => move(l.key, 1)} aria-label={lt('Move down')}><ArrowDown className="h-3.5 w-3.5" /></button>
                            <button type="button" className="p-1 text-muted-foreground hover:text-destructive" onClick={() => remove(l.key)} aria-label={lt('Delete row')}><Trash2 className="h-3.5 w-3.5" /></button>
                          </>
                        )}
                      </td>
                    </tr>
                    {addingUnder === l.key && (
                      <tr><td colSpan={3} className="px-2 py-1" style={{ paddingLeft: 8 + (depth + 1) * 18 }}><AddRow parentKey={l.key} /></td></tr>
                    )}
                  </FragmentRow>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {!readOnly && (addingUnder === '' ? <AddRow parentKey={null} /> : (
        <Button variant="outline" size="sm" onClick={() => setAddingUnder('')}><Plus className="mr-1 h-3.5 w-3.5" />{' '}{lt('Add row')}</Button>
      ))}
    </div>
  );
}

/** Sum of a bundle's shares, flagged when it is not 100%. */
export function ShareTotal({ lines, bundleKey }: { lines: ForecastLine[]; bundleKey: string }) {
  const children = lines.filter((l) => l.parentKey === bundleKey);
  const total = children.filter((l) => l.rule === 'share').reduce((s, l) => s + (Number(l.value) || 0), 0);
  const manual = children.filter((l) => l.rule !== 'share').length;
  if (manual) {
    return <span className="whitespace-nowrap text-[11px] text-muted-foreground" title="Payments split by % and by manual amounts; each lift group shows whether they add up to the price">{+total.toFixed(4)}% + {manual}{' '}{lt('manual')}</span>;
  }
  const ok = Math.abs(total - 100) < 0.005;
  return (
    <span className={`whitespace-nowrap text-[11px] ${ok ? 'text-muted-foreground' : 'font-medium text-amber-700'}`} title={lt('The shares of this bundle should add up to 100%')}>
      {lt('shares')}{' '}{+total.toFixed(4)}%{ok ? '' : ' ≠ 100%'}
    </span>
  );
}

function FragmentRow({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
