import { applyToSet, idsBetween } from './use-shift-select';

describe('shift-click selection', () => {
  const ids = ['a', 'b', 'c', 'd'];

  it('takes the rows between the two clicks, in either direction', () => {
    expect(idsBetween(ids, 'b', 'd')).toEqual(['b', 'c', 'd']);
    expect(idsBetween(ids, 'd', 'b')).toEqual(['b', 'c', 'd']);
    expect(idsBetween(ids, 'c', 'c')).toEqual(['c']);
  });

  it('gives nothing when the first row is no longer shown', () => {
    expect(idsBetween(ids, 'x', 'b')).toBeNull();
  });

  it('ticks and unticks the range and keeps the other rows', () => {
    let selected = new Set(['a']);
    const apply = applyToSet<string>((update) => { selected = update(selected); });
    apply(['b', 'c'], true);
    expect([...selected]).toEqual(['a', 'b', 'c']);
    apply(['a', 'b'], false);
    expect([...selected]).toEqual(['c']);
  });
});
