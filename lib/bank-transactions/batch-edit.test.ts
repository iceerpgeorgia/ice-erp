import { batchDeleteRefusal, planBatchEdit, type EditedPart, type StoredPart } from './batch-edit';

const stored = (uuid: string, o: Partial<StoredPart> = {}): StoredPart => ({
  uuid, partitionAmount: 38205.63, nominalAmount: 13897, nominalCurrencyUuid: 'usd', paymentUuid: 'p1', distributions: 4, emitted: 0, ...o,
});
const edit = (s: StoredPart, o: Partial<EditedPart> = {}): EditedPart => ({
  uuid: s.uuid, partitionAmount: s.partitionAmount, nominalAmount: s.nominalAmount, nominalCurrencyUuid: s.nominalCurrencyUuid, paymentUuid: s.paymentUuid, ...o,
});
const a = stored('a'), b = stored('b');
const projects = new Map([['a', 'proj'], ['b', 'proj']]);
const payments = new Map([
  ['p2', { projectUuid: 'proj', isIncome: true }],
  ['other', { projectUuid: 'proj2', isIncome: true }],
  ['cost', { projectUuid: 'proj', isIncome: false }],
]);
const plan = (edited: EditedPart[], s = [a, b]) => planBatchEdit(s, edited, projects, payments);
const refusal = (f: () => unknown) => { try { f(); } catch (e: any) { return [e.code, e.part]; } return null; };

describe('planBatchEdit', () => {
  it('moves the distributions to another payment of the project and keeps the stored nominal', () => {
    const p = plan([edit(a), edit(b, { paymentUuid: 'p2', nominalAmount: 13897.01 })]);
    expect(p.parts[0]).toEqual({ storedUuid: 'a', nominalAmount: 13897, moveDistributions: false });
    expect(p.parts[1]).toEqual({ storedUuid: 'b', nominalAmount: 13897, moveDistributions: true });
    expect(p.removed).toEqual([]);
  });
  it('refuses a payment of another project, a cost payment and no payment', () => {
    for (const paymentUuid of ['other', 'cost', null]) {
      expect(refusal(() => plan([edit(a), edit(b, { paymentUuid })]))).toEqual(['distributed_payment', 2]);
    }
  });
  it('refuses changing the amount of, or removing, a distributed part', () => {
    expect(refusal(() => plan([edit(a, { partitionAmount: 1 }), edit(b)]))).toEqual(['distributed_amount', 1]);
    expect(refusal(() => plan([edit(a), { ...edit(b), uuid: null, partitionAmount: 5 }]))).toEqual(['distributed_removed', 2]);
  });
  it('locks parts of an emitted handover but lets the others change', () => {
    const e = stored('a', { emitted: 4 });
    expect(refusal(() => plan([edit(e, { paymentUuid: 'p2' }), edit(b)], [e, b]))).toEqual(['emitted', 1]);
    expect(plan([edit(e), edit(b, { paymentUuid: 'p2' })], [e, b]).parts[1].moveDistributions).toBe(true);
  });
  it('lets parts without distributions change freely', () => {
    const f = stored('a', { distributions: 0 }), g = stored('b', { distributions: 0 });
    const p = plan([edit(f, { partitionAmount: 5, paymentUuid: 'other' }), { ...edit(g), uuid: null, partitionAmount: 7 }], [f, g]);
    expect(p.parts.map((x) => x.storedUuid)).toEqual(['a', null]);
    expect(p.removed).toEqual(['b']);
  });
  it('recognises parts sent without uuid, also when two have the same amount and payment', () => {
    const noId = (e: EditedPart): EditedPart => ({ ...e, uuid: undefined });
    const p = plan([noId(edit(a)), noId(edit(b, { paymentUuid: 'p2' }))]);
    expect(p.parts.map((x) => [x.storedUuid, x.moveDistributions])).toEqual([['a', false], ['b', true]]);
    expect(p.removed).toEqual([]);
    // the first of the two changes: the unchanged one keeps a part, the changed one takes the other
    const q = plan([noId(edit(a, { paymentUuid: 'p2' })), noId(edit(b))]);
    expect(q.parts.map((x) => [x.storedUuid, x.moveDistributions])).toEqual([['a', true], ['b', false]]);
  });
  it('refuses a part that is no longer stored', () => {
    expect(refusal(() => plan([edit(a), edit(stored('gone'))]))).toEqual(['stale', null]);
  });
});

describe('batchDeleteRefusal', () => {
  const part = (n: number, distributions: number, emitted = 0, projects: string | null = 'Nutsubidze') => ({
    part: n, distributions, emitted, projects,
  });
  it('allows a split without distributions', () => {
    expect(batchDeleteRefusal([])).toBeNull();
    expect(batchDeleteRefusal([part(1, 0)])).toBeNull();
  });
  it('names the distributed parts and their project once', () => {
    const r = batchDeleteRefusal([part(1, 4), part(3, 4)]);
    expect(r).toMatchObject({ code: 'batch_distributed', parts: '1, 3', projects: 'Nutsubidze' });
    expect(r?.error).toContain('part 1, 3 is distributed to jobs (Nutsubidze)');
  });
  it('reports emitted parts first', () => {
    expect(batchDeleteRefusal([part(1, 4), part(2, 4, 4)])).toMatchObject({ code: 'batch_emitted', parts: '2' });
  });
});
