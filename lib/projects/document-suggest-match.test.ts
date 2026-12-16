import { matchFinancialCode, normalizeTaxId, safeProjectName } from './document-suggest-match';

describe('normalizeTaxId', () => {
  it('ignores spaces, punctuation and leading zeros', () => {
    expect(normalizeTaxId(' 445 468 798 ')).toBe('445468798');
    expect(normalizeTaxId('0445468798')).toBe('445468798');
    expect(normalizeTaxId('lv-1234567')).toBe('LV1234567');
  });
  it('refuses values too short to be a tax ID', () => {
    expect(normalizeTaxId('12')).toBeNull();
    expect(normalizeTaxId(null)).toBeNull();
  });
});

describe('safeProjectName', () => {
  it('keeps only English letters, digits and single spaces', () => {
    expect(safeProjectName('Orbi D2 – Door Frames (18)')).toBe('Orbi D2 Door Frames 18');
    expect(safeProjectName('ორბი')).toBeNull();
  });
});

describe('matchFinancialCode', () => {
  const codes = [
    { uuid: 'a', code: '1.1.1', name: 'sales', validation: null },
    { uuid: 'b', code: '1.1.3', name: 'unplanned', validation: null },
  ];
  it('takes the code by its 1-based number', () => {
    expect(matchFinancialCode(2, codes)?.code).toBe('1.1.3');
  });
  it('returns null for a missing or invalid number', () => {
    expect(matchFinancialCode(null, codes)).toBeNull();
    expect(matchFinancialCode(3, codes)).toBeNull();
    expect(matchFinancialCode(1.5, codes)).toBeNull();
  });
});
