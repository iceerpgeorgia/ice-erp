import { findOnJob, findOnProject, type AttachedFile } from './existing-certificate';

const file = { fileName: '415-25 ლიფტი 1.pdf', fileSizeBytes: 395814, documentTypeUuid: 'cert', documentNo: '0415-25' };
const saved: AttachedFile = { attachmentUuid: 'a1', fileName: '415-25 ლიფტი 1.pdf', fileSizeBytes: 395814n, documentTypeUuid: 'cert', documentNo: '0415-25' };

describe('existing certificate', () => {
  it('finds the same file on the lift', () => {
    expect(findOnJob([{ ...saved, documentNo: null }], file)?.attachmentUuid).toBe('a1');
  });
  it('finds the same document number on the lift under another file name', () => {
    expect(findOnJob([{ ...saved, fileName: 'scan.pdf', fileSizeBytes: 1 }], file)?.attachmentUuid).toBe('a1');
  });
  it('does not match another certificate, another type, or two empty numbers', () => {
    expect(findOnJob([{ ...saved, fileName: 'x.pdf', documentNo: '0416-25' }], file)).toBeNull();
    expect(findOnJob([{ ...saved, documentTypeUuid: 'invoice' }], file)).toBeNull();
    expect(findOnJob([{ ...saved, fileName: 'x.pdf', documentNo: null }], { ...file, documentNo: '' })).toBeNull();
  });
  it('reuses a project copy only when it is the very same file', () => {
    expect(findOnProject([saved], file)?.attachmentUuid).toBe('a1');
    expect(findOnProject([{ ...saved, fileSizeBytes: 400000 }], file)).toBeNull();
  });
});
