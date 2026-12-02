import { computePnl, DEFAULT_LIFT_PNL_LINES, type PnlGroup } from './engine';

// The CALC sheet of "Ranshin 06.11.2026" (RENSHIN ORBELI, Sky line): 22 price groups, 57 units.
// [name, quantity, floors, factory price, transport (containers × 9,000), unit price expected, overrides]
const RANSHIN: Array<[string, number, number, number, number, number, Record<string, number>?]> = [
  ['A L1-L2', 8, 39, 100500, 19800, 227020, { customs: 0 }],
  ['A L3-L5', 15, 25, 93200, 12692.307692307693, 190410, { customs: 0 }],
  ['A L6', 5, 42, 80200, 21323.076923076922, 201020, { customs: 0 }],
  ['A3 L1-L2', 2, 39, 97100, 19800, 221760, { customs: 0 }],
  ['C1 L1', 1, 8, 28600, 8941.176470588236, 70710],
  ['C1 L2', 1, 9, 29800, 10058.823529411766, 75540],
  ['C1 L3', 1, 9, 33400, 10058.823529411766, 81440],
  ['C2 L1', 1, 8, 29100, 8941.176470588236, 71530],
  ['C2 L2', 1, 9, 30300, 10058.823529411766, 76360],
  ['C2 L3', 1, 9, 33000, 10058.823529411766, 80790],
  ['C3 L1', 1, 7, 28500, 7823.529411764706, 67690],
  ['C3 L2', 1, 10, 40700, 11176.470588235294, 96280],
  ['C4-C6 L1', 3, 7, 28200, 7823.529411764706, 67200],
  ['C4-C6 L2', 3, 10, 40300, 11176.470588235294, 95620],
  ['D1 L1', 1, 10, 31200, 11176.470588235294, 80690],
  ['D1 L2', 1, 6, 26800, 6705.882352941177, 62040],
  ['B1 L1', 1, 6, 24600, 6705.882352941177, 58430],
  ['B1 L2', 1, 5, 23500, 5588.235294117647, 53770],
  ['B1 L3', 1, 6, 28300, 6705.882352941177, 64510],
  ['E1 Pavillion', 1, 2, 19300, 9000, 49410],
  ['E2 Pavillion', 1, 2, 20900, 9000, 52040],
  // escalators: no EI60 adjustment, installation 10,000 flat (5,000 per floor at 2 floors)
  ['E1-E6 escalators', 6, 2, 20600, 18000, 79760, { ei60: 0, installation: 5000 }],
];

const groups: PnlGroup[] = RANSHIN.map(([name, quantity, floors, factory, transport, , overrides], i) => ({
  key: `g${i}`,
  name,
  quantity,
  floors,
  containers: transport / 9000,
  values: { factory, ...(overrides || {}) },
}));

describe('project P&L engine', () => {
  const result = computePnl(DEFAULT_LIFT_PNL_LINES, groups, { vatPct: 20, roundTo: 10 });

  it('reproduces every unit price of the Ranshin workbook', () => {
    result.groups.forEach((g, i) => expect([RANSHIN[i][0], g.pricePerUnit]).toEqual([RANSHIN[i][0], RANSHIN[i][5]]));
  });

  it('reproduces the project total, cost and profit', () => {
    expect(result.totalQuantity).toBe(57);
    expect(result.totalPrice).toBe(8129180);
    expect(result.totalCost).toBeCloseTo(6186338.59, 1);
    expect(result.totalProfit).toBeCloseTo(587978.07, 1);
    expect(result.lineTotals.factory).toBe(3554300);
    expect(result.lineTotals.transport).toBeCloseTo(792000, 6);
    expect(result.lineTotals.customs).toBeCloseTo(63408, 0);
  });

  it('rejects a line that refers to itself', () => {
    expect(() =>
      computePnl([{ key: 'a', label: 'A', rule: 'subtotal', value: 0, baseKeys: ['a'] }], [groups[0]], { vatPct: 0, roundTo: 0 })
    ).toThrow(/refers to itself/);
  });
});

describe('project P&L engine: code tree, bundle and subtotals', () => {
  // The same Ranshin lines, arranged under their codes, plus the income bundle 1.1.1 with stage shares.
  const tree = [
    { key: 'c211', label: '2.1.1 cost of lifts', rule: 'amount' as const, value: 0 },
    // markup rows sit at the top level (never under a cost code, whose sum they would change)
    ...DEFAULT_LIFT_PNL_LINES.map((l) => ({ ...l, parentKey: l.rule === 'markup' ? null : 'c211' })),
    { key: 'c111', label: '1.1.1 income (bundle)', rule: 'unit_price' as const, value: 0, isIncome: true },
    ...[15, 35, 20, 20, 10].map((v, i) => ({ key: `s${i + 1}`, label: `stage ${i + 1}`, rule: 'share' as const, value: v, parentKey: 'c111', isIncome: true })),
  ];
  const result = computePnl(tree, groups, { vatPct: 20, roundTo: 10 });

  it('gives the same prices and profit as the flat matrix (parents and income are not costs)', () => {
    expect(result.totalPrice).toBe(8129180);
    expect(result.totalProfit).toBeCloseTo(587978.07, 1);
  });

  it('sums the children into the parent code, and splits the bundle by its shares', () => {
    const g = result.groups[4]; // C1 Block L1
    expect(g.amounts.c211).toBeCloseTo(g.costPerUnit, 6);
    expect(g.amounts.c111).toBe(70710);
    expect(g.amounts.s2).toBeCloseTo(70710 * 0.35, 6);
    expect(result.lineTotals.c111).toBe(8129180);
  });

  it('rejects a cost line that depends on the unit price', () => {
    const bad = [
      { key: 'p', label: 'price', rule: 'unit_price' as const, value: 0, isIncome: true },
      { key: 'x', label: 'x', rule: 'percent' as const, value: 10, baseKeys: ['p'] },
    ];
    expect(() => computePnl(bad, [groups[0]], { vatPct: 0, roundTo: 0 })).toThrow();
  });
});

describe('project P&L engine: markup rows', () => {
  const lines = [
    { key: 'a', label: 'A', rule: 'amount' as const, value: 1000 },
    { key: 'b', label: 'B', rule: 'amount' as const, value: 500 },
    { key: 'mk', label: 'markup', rule: 'markup' as const, value: 10, baseKeys: ['a'] },
    { key: 'price', label: 'bundle', rule: 'unit_price' as const, value: 0, isIncome: true },
  ];
  const r = computePnl(lines, [{ key: 'g', name: 'g', quantity: 2, floors: 1, containers: 1 }], { vatPct: 0, roundTo: 0 });

  it('adds the markup of the rows it picks to the price, and only those', () => {
    const grp = r.groups[0];
    expect(grp.amounts.mk).toBeCloseTo(100, 6); // 10% of A only, not of B
    expect(grp.costPerUnit).toBeCloseTo(1500, 6); // a markup is not a cost
    expect(grp.priceNetPerUnit).toBeCloseTo(1600, 6);
    expect(r.totalMarkup).toBeCloseTo(200, 6); // 100 × quantity 2
  });

  it('a markup row with no rows picked adds nothing', () => {
    const none = lines.map((l) => (l.key === 'mk' ? { ...l, baseKeys: [] } : l));
    expect(computePnl(none, [{ key: 'g', name: 'g', quantity: 1, floors: 1, containers: 1 }], { vatPct: 0, roundTo: 0 }).groups[0].priceNetPerUnit).toBeCloseTo(1500, 6);
  });
});

describe('project P&L engine: % of costs subtotal and % of net sales', () => {
  const base = [
    { key: 'cost', label: 'cost', rule: 'amount' as const, value: 1000 },
    { key: 'costsPct', label: 'costs %', rule: 'percent_costs' as const, value: 10, baseKeys: ['cost'] },
    { key: 'salesPct', label: 'sales %', rule: 'percent_sales' as const, value: 2 },
    { key: 'markup', label: 'markup', rule: 'markup' as const, value: 10, baseKeys: ['cost', 'costsPct'] },
    { key: 'price', label: 'bundle', rule: 'unit_price' as const, value: 0, isIncome: true },
  ];
  const g = [{ key: 'g', name: 'g', quantity: 1, floors: 1, containers: 1 }];
  const r = computePnl(base, g, { vatPct: 20, roundTo: 0 });

  it('takes % of costs from the chosen rows, and % of net sales from the unit price without VAT', () => {
    const grp = r.groups[0];
    expect(grp.amounts.costsPct).toBeCloseTo(100, 6);
    expect(grp.pricePerUnit).toBeCloseTo((1000 + 100) * 1.1 * 1.2, 6);
    expect(grp.amounts.salesPct).toBeCloseTo(0.02 * (1100 * 1.1), 6);
  });

  it('keeps the sales % out of the price, and counts it against profit', () => {
    const grp = r.groups[0];
    const netSales = grp.pricePerUnit / 1.2;
    expect(grp.priceNetPerUnit).toBeCloseTo(1100 * 1.1, 6);
    expect(grp.totalProfit).toBeCloseTo(netSales - grp.costPerUnit - grp.amounts.salesPct, 6);
  });
});
