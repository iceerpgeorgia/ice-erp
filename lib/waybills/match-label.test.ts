import { matchLabel, parseMatchLabel } from './match-label';

describe('match label', () => {
  it('shows the step and status', () => {
    expect(matchLabel('exact', 'auto')).toBe('1 (auto)');
    expect(matchLabel('kind', 'suggested')).toBe('6 (suggested)');
    expect(matchLabel(null, 'legacy')).toBe('legacy');
    expect(matchLabel(null, null)).toBe('');
  });
  it('round-trips', () => {
    for (const [m, s] of [['llm', 'confirmed'], ['expanded', 'declined'], [null, 'manual'], ['history', 'auto']] as const) {
      expect(parseMatchLabel(matchLabel(m, s))).toEqual({ method: m, status: s });
    }
    expect(parseMatchLabel('')).toBeNull();
    expect(parseMatchLabel('9 (auto)')).toBeNull();
  });
});
