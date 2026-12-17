import { normalizeProject1630 } from './project-1630';

describe('normalizeProject1630', () => {
  it('accepts the usual ways of writing it', () => {
    expect(normalizeProject1630('1 6 30 2492')).toBe('1 6 30 2492');
    expect(normalizeProject1630(' 1_6_30_2492 ')).toBe('1 6 30 2492');
    expect(normalizeProject1630('1630 2064')).toBe('1 6 30 2064');
    expect(normalizeProject1630('1631 810')).toBe('1 6 31 810');
    expect(normalizeProject1630('1 6 30 853 1')).toBe('1 6 30 853 1');
    expect(normalizeProject1630('2492')).toBe('1 6 30 2492');
    expect(normalizeProject1630(2492)).toBe('1 6 30 2492');
  });
  it('refuses other accounts and text', () => {
    expect(normalizeProject1630('')).toBeNull();
    expect(normalizeProject1630('1 6 20 10754')).toBeNull();
    expect(normalizeProject1630('1630')).toBeNull();
    expect(normalizeProject1630('abc')).toBeNull();
  });
});
