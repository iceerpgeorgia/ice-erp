import { documentKind } from './document-kind';

describe('project job documents', () => {
  it('accepts the documents the parser can read', () => {
    expect(documentKind('Quotation Ranshin.PDF')).toBe('pdf');
    expect(documentKind('scan.jpeg')).toBe('image');
    expect(documentKind('offer.xlsx')).toBe('sheet');
    expect(documentKind('list.csv')).toBe('sheet');
    expect(documentKind('offer.docx')).toBe('word');
  });

  it('refuses other files, the old .doc format included', () => {
    expect(documentKind('offer.doc')).toBeNull();
    expect(documentKind('photo.heic')).toBeNull();
    expect(documentKind('noextension')).toBeNull();
  });
});
