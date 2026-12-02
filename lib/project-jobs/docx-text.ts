import JSZip from 'jszip';

// Plain text of a Word (.docx) file: paragraphs and table cells in reading order. A .docx is a zip
// whose word/document.xml holds the text; no Word library is needed for this.
const decodeXml = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

export async function docxText(buffer: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(buffer);
  const entry = zip.file('word/document.xml');
  if (!entry) throw new Error('This Word file has no text body');
  const xml = await entry.async('string');
  // a cell's last paragraph ends with its cell, not with a line break
  const flat = xml.replace(/<\/w:p>(?=<\/w:tc>)/g, '');

  // One pass over the tokens in document order: text, tabs and breaks; a paragraph ends a line and a table cell ends with " | ".
  const token = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\/>|<w:cr\/>|<\/w:p>|<\/w:tc>/g;
  let out = '';
  let m: RegExpExecArray | null;
  while ((m = token.exec(flat))) {
    if (m[1] !== undefined) out += decodeXml(m[1]);
    else if (m[0] === '<w:tab/>') out += '\t';
    else if (m[0] === '<w:br/>' || m[0] === '<w:cr/>') out += '\n';
    else if (m[0] === '</w:p>') out += '\n';
    else out += ' | ';
  }
  return out
    .split('\n')
    .map((line) => line.replace(/(\s*\|\s*)+$/, '').replace(/^(\s*\|\s*)+/, '').trim())
    .filter(Boolean)
    .join('\n');
}
