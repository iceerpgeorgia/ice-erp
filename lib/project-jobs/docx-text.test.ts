import JSZip from 'jszip';
import { docxText } from './docx-text';

async function makeDocx(bodyXml: string): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('word/document.xml', `<?xml version="1.0"?><w:document xmlns:w="x"><w:body>${bodyXml}</w:body></w:document>`);
  return zip.generateAsync({ type: 'nodebuffer' });
}

describe('docxText', () => {
  it('reads paragraphs and table cells in order, with entities decoded', async () => {
    const buf = await makeDocx(
      '<w:p><w:r><w:t>Quotation &amp; offer</w:t></w:r></w:p>' +
        '<w:p><w:r><w:t>Lift </w:t></w:r><w:r><w:t>L1</w:t></w:r></w:p>' +
        '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Floors</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>8</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'
    );
    expect(await docxText(buf)).toBe('Quotation & offer\nLift L1\nFloors | 8');
  });

  it('refuses a file without a document body', async () => {
    const zip = new JSZip();
    zip.file('other.xml', '<x/>');
    await expect(docxText(await zip.generateAsync({ type: 'nodebuffer' }))).rejects.toThrow(/no text body/);
  });
});
