// Which documents the project job parser can read, by file extension. No SDK import here, so it can be
// tested and used on its own.
const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  csv: 'text/csv',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

export function mimeForExtension(ext: string): string | undefined {
  return MIME_BY_EXTENSION[ext.toLowerCase()];
}

/** The document kind the parser can read, from the file name; null when it cannot be read. */
export function documentKind(fileName: string): 'pdf' | 'image' | 'sheet' | 'word' | null {
  const ext = fileName.split('.').pop()?.toLowerCase() || '';
  const mime = mimeForExtension(ext);
  if (!mime) return null;
  if (mime === 'application/pdf') return 'pdf';
  if (mime.startsWith('image/')) return 'image';
  if (ext === 'docx') return 'word';
  return 'sheet';
}
