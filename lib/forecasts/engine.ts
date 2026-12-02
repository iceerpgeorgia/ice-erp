// Forecast (project P&L) calculation (pure, no I/O). Mirrors the CALC sheet of the lift offer workbooks
// (e.g. "Ranshin 06.11.2026"): one column per lift group, one row per P&L line.
//
// Lines form a tree that follows the chart of financial codes (`parentKey`): a code line whose child
// codes were picked under it shows the SUM of its children. Leaf lines have a rule:
//   amount        value per unit                                  (factory price, terminal, bonuses)
//   per_floor     value × the group's floors                      (installation 810/floor, EI60→E60 −150/floor)
//   per_container value × the group's containers per unit         (transport 9,000/container)
//   percent_costs value % × Σ base lines × multiplier [× (1 + markup %)]   (customs 6%, overhead 10%, sales bonus 3%)
//   markup        value % × Σ base lines: a markup on the chosen cost rows, added to the price
//   subtotal      Σ base lines; shown, never counted as a cost itself (can sit anywhere in the tree)
//   unit_price    the group's unit selling price incl. VAT (a bundle income code, e.g. 1.1.1)
//   share         value % of the parent line (a bundle's child codes: 15% advance, 35% factory ready…)
// A group may override a line's value (e.g. 0% customs for one group, 5,000/floor installation).
// Cost per unit = Σ leaf cost lines: no children, not subtotal / unit_price / share / markup / % of net sales,
// not an income code.
// Markup per unit = Σ markup lines. Unit price (VAT incl.) = (cost + markup) × (1 + VAT %), rounded up to `roundTo`.
// A `includeMarkup` line is grossed up by (1 + Σ markup %) of the forecast's markup lines.

// percent_costs: % of the chosen rows (a costs subtotal). 'percent' is the older name of percent_costs.
// percent_sales: % of net sales (the unit price without VAT); a sales cost, it lowers profit, not the price.
export type PnlRule = 'amount' | 'per_floor' | 'per_container' | 'percent' | 'percent_costs' | 'percent_sales' | 'markup' | 'subtotal' | 'unit_price' | 'share';

export type PnlLine = {
  key: string;
  label: string;
  rule: PnlRule;
  /** Default value: an amount, or a percent number (6 = 6%). */
  value: number;
  /** Lines summed by the percent, markup and subtotal rules. */
  baseKeys?: string[];
  /** Extra factor for `percent` lines (sales bonus: 1.04 × 1.25 = 1.3). */
  multiplier?: number;
  /** `percent` lines that are also grossed up by (1 + the forecast's markup %). */
  includeMarkup?: boolean;
  financialCodeUuid?: string | null;
  /** The line this one sits under (its parent financial code, or a placement for subtotals). */
  parentKey?: string | null;
  /** Income code: never counted as a cost. */
  isIncome?: boolean;
};

export type PnlGroup = {
  key: string;
  name: string;
  quantity: number;
  floors: number;
  /** Containers per unit (transport). */
  containers: number;
  /** Per-line value overrides for this group (same unit as the line's value). */
  values?: Record<string, number | null | undefined>;
};

export type PnlSettings = {
  /** VAT percent (20 = 20%). */
  vatPct: number;
  /** Unit price rounded up to a multiple of this (10 in the workbooks); 0 = no rounding. */
  roundTo: number;
};

export type PnlGroupResult = {
  key: string;
  /** Amount per unit for every line key (subtotals and parents included). */
  amounts: Record<string, number>;
  costPerUnit: number;
  markupPerUnit: number;
  priceNetPerUnit: number;
  /** Unit selling price including VAT, rounded. */
  pricePerUnit: number;
  quantity: number;
  totalPrice: number;
  totalCost: number;
  totalProfit: number;
};

export type PnlResult = {
  groups: PnlGroupResult[];
  /** Σ over groups of amount × quantity, per line key. */
  lineTotals: Record<string, number>;
  totalCost: number;
  totalMarkup: number;
  /** Σ unit price (VAT incl.) × quantity. */
  totalPrice: number;
  totalVat: number;
  /** Net revenue (price without VAT) − cost. */
  totalProfit: number;
  /** Profit ÷ net revenue. */
  marginPct: number;
  totalQuantity: number;
};

const roundUp = (x: number, step: number) => (step > 0 ? Math.ceil(x / step - 1e-9) * step : x);

export function lineValue(line: PnlLine, group: PnlGroup): number {
  const o = group.values?.[line.key];
  return o === null || o === undefined || Number.isNaN(Number(o)) ? line.value : Number(o);
}

/** Child lines (not subtotals) of every line, by parent key. */
export function childrenByParent(lines: PnlLine[]): Map<string, PnlLine[]> {
  const map = new Map<string, PnlLine[]>();
  for (const l of lines) {
    if (!l.parentKey || l.rule === 'subtotal') continue;
    const list = map.get(l.parentKey) || [];
    list.push(l);
    map.set(l.parentKey, list);
  }
  return map;
}

/** Leaf lines that make up the cost. */
export function costLineKeys(lines: PnlLine[]): string[] {
  const kids = childrenByParent(lines);
  return lines
    .filter((l) => !kids.has(l.key) && !['subtotal', 'unit_price', 'share', 'percent_sales', 'markup'].includes(l.rule) && !l.isIncome)
    .map((l) => l.key);
}

type GroupEval = { amounts: Record<string, number>; cost: number; sales: number; markup: number; priceNet: number; price: number };

function evaluateGroup(lines: PnlLine[], group: PnlGroup, settings: PnlSettings): GroupEval {
  const byKey = new Map(lines.map((l) => [l.key, l]));
  const kids = childrenByParent(lines);
  const costKeys = costLineKeys(lines);
  const markupKeys = lines.filter((l) => l.rule === 'markup' && !kids.has(l.key)).map((l) => l.key);
  /** Σ of the markup lines' percents: the rate a `includeMarkup` line is grossed up by. */
  const markupRatePct = markupKeys.reduce((s, k) => s + lineValue(byKey.get(k)!, group), 0);
  const amounts: Record<string, number> = {};
  const visiting = new Set<string>();
  let priceMemo: { cost: number; markup: number; priceNet: number; price: number } | null = null;

  const priceOf = () => {
    if (priceMemo) return priceMemo;
    if (visiting.has('__price')) throw new Error('A cost line depends on the unit price');
    visiting.add('__price');
    const cost = costKeys.reduce((s, k) => s + amountOf(k), 0);
    const markup = markupKeys.reduce((s, k) => s + amountOf(k), 0);
    const priceNet = cost + markup;
    const price = roundUp(priceNet * (1 + settings.vatPct / 100), settings.roundTo);
    visiting.delete('__price');
    priceMemo = { cost, markup, priceNet, price };
    return priceMemo;
  };

  const amountOf = (key: string): number => {
    if (key in amounts) return amounts[key];
    const line = byKey.get(key);
    if (!line) return 0;
    if (visiting.has(key)) throw new Error(`P&L line "${line.label}" refers to itself through its base lines`);
    visiting.add(key);
    const v = lineValue(line, group);
    const sumBase = () => (line.baseKeys || []).reduce((s, k) => s + amountOf(k), 0);
    const children = kids.get(key);
    let a = 0;
    if (line.rule === 'unit_price') {
      a = priceOf().price;
    } else if (children && children.length) {
      a = children.reduce((s, c) => s + amountOf(c.key), 0);
    } else {
      switch (line.rule) {
        case 'amount': a = v; break;
        case 'per_floor': a = v * (group.floors || 0); break;
        case 'per_container': a = v * (group.containers || 0); break;
        case 'percent':
        case 'percent_costs':
          a = (v / 100) * sumBase() * (line.multiplier ?? 1) * (line.includeMarkup ? 1 + markupRatePct / 100 : 1);
          break;
        case 'markup':
          a = (v / 100) * sumBase();
          break;
        case 'percent_sales':
          a = (v / 100) * (priceOf().price / (1 + settings.vatPct / 100));
          break;
        case 'subtotal': a = sumBase(); break;
        case 'share': a = (v / 100) * (line.parentKey ? amountOf(line.parentKey) : 0); break;
      }
    }
    visiting.delete(key);
    amounts[key] = a;
    return a;
  };

  const p = priceOf();
  for (const l of lines) amountOf(l.key);
  const sales = lines
    .filter((l) => l.rule === 'percent_sales' && !kids.has(l.key))
    .reduce((s, l) => s + (amounts[l.key] || 0), 0);
  return { amounts, cost: p.cost, sales, markup: p.markup, priceNet: p.priceNet, price: p.price };
}

/** Per-unit amounts of every line for one group. */
export function groupAmounts(lines: PnlLine[], group: PnlGroup, settings: PnlSettings): Record<string, number> {
  return evaluateGroup(lines, group, settings).amounts;
}

export function computePnl(lines: PnlLine[], groups: PnlGroup[], settings: PnlSettings): PnlResult {
  const lineTotals: Record<string, number> = Object.fromEntries(lines.map((l) => [l.key, 0]));
  const results: PnlGroupResult[] = groups.map((g) => {
    const e = evaluateGroup(lines, g, settings);
    const q = g.quantity || 0;
    for (const l of lines) lineTotals[l.key] += (e.amounts[l.key] || 0) * q;
    const netPrice = e.price / (1 + settings.vatPct / 100);
    return {
      key: g.key, amounts: e.amounts, costPerUnit: e.cost, markupPerUnit: e.markup, priceNetPerUnit: e.priceNet, pricePerUnit: e.price,
      quantity: q, totalPrice: e.price * q, totalCost: (e.cost + e.sales) * q, totalProfit: (netPrice - e.cost - e.sales) * q,
    };
  });
  const totalPrice = results.reduce((s, r) => s + r.totalPrice, 0);
  const totalCost = results.reduce((s, r) => s + r.totalCost, 0);
  const netRevenue = totalPrice / (1 + settings.vatPct / 100);
  const totalProfit = netRevenue - totalCost;
  return {
    groups: results,
    lineTotals,
    totalCost,
    totalMarkup: results.reduce((s, r) => s + r.markupPerUnit * r.quantity, 0),
    totalPrice,
    totalVat: totalPrice - netRevenue,
    totalProfit,
    marginPct: netRevenue ? (totalProfit / netRevenue) * 100 : 0,
    totalQuantity: results.reduce((s, r) => s + r.quantity, 0),
  };
}

/**
 * The lift P&L matrix of the CALC sheet as flat lines (no parents). Kept for the engine test; the
 * database template arranges the same lines under their financial codes.
 */
export const DEFAULT_LIFT_PNL_LINES: Array<PnlLine & { financialCode?: string }> = [
  { key: 'factory', label: 'ლიფტების ღირებულება (ქარხნული)', rule: 'amount', value: 0, financialCode: '2.1.1.1' },
  { key: 'customs', label: 'საბაჟო გადასახადი', rule: 'percent', value: 6, baseKeys: ['factory', 'transport', 'terminal'], financialCode: '2.1.1.5' },
  { key: 'ei60', label: 'EI60 >>> E60', rule: 'per_floor', value: -150, financialCode: '2.1.1.1' },
  { key: 'scaffolding', label: 'ხარაჩოები', rule: 'amount', value: 0, financialCode: '2.1.1.16' },
  { key: 'transport', label: 'ტრანსპორტირება', rule: 'per_container', value: 9000, financialCode: '2.1.1.2' },
  { key: 'terminal', label: 'ტერმინალის მომსახურება', rule: 'amount', value: 100, financialCode: '2.1.1.5' },
  { key: 'rent', label: 'ბინის ქირა', rule: 'amount', value: 0, financialCode: '2.1.1.7' },
  { key: 'install_discount', label: 'მონტაჟის ფასდაკლება', rule: 'amount', value: 0, financialCode: '2.1.1.3.1' },
  { key: 'installation', label: 'მონტაჟი', rule: 'per_floor', value: 810, financialCode: '2.1.1.3.1' },
  { key: 'subtotal1', label: 'ერთეულის ქვეჯამი', rule: 'subtotal', value: 0, baseKeys: ['factory', 'customs', 'ei60', 'scaffolding', 'transport', 'terminal', 'rent', 'install_discount', 'installation'] },
  { key: 'overhead', label: 'ზედნადები', rule: 'percent', value: 10, baseKeys: ['subtotal1'], financialCode: '2.1.1.12' },
  { key: 'contingency', label: 'გაუთვალისწინებელი', rule: 'percent', value: 3, baseKeys: ['subtotal1'], financialCode: '2.1.1.8' },
  { key: 'subtotal2', label: 'ერთეულის ქვეჯამი (ზედნადებით)', rule: 'subtotal', value: 0, baseKeys: ['subtotal1', 'overhead', 'contingency'] },
  { key: 'install_bonus', label: 'მონტაჟის ბონუსი', rule: 'amount', value: 500 / 2.6 / 0.8, financialCode: '2.1.1.9' },
  { key: 'sales_bonus', label: 'მოტანის ბონუსი', rule: 'percent', value: 3, baseKeys: ['subtotal2', 'install_bonus', 'service_bonus'], multiplier: 1.04 * 1.25, includeMarkup: true, financialCode: '2.1.1.10' },
  { key: 'service_bonus', label: 'მომსახურების ბონუსი', rule: 'amount', value: 250 * 1.25, financialCode: '2.1.1.11' },
  { key: 'markup', label: 'ფასნამატი', rule: 'markup', value: 9.5, baseKeys: ['factory', 'customs', 'ei60', 'scaffolding', 'transport', 'terminal', 'rent', 'install_discount', 'installation', 'overhead', 'contingency', 'install_bonus', 'sales_bonus', 'service_bonus'] },
];
