/**
 * Before a certificate is uploaded by auto-attach, the files already attached are checked, so that
 * running it twice does not save the same certificate twice (found 2026-12-29 on Nutsubidze).
 */
export type AttachedFile = {
  attachmentUuid: string;
  fileName: string | null;
  fileSizeBytes: number | bigint | null;
  documentTypeUuid: string | null;
  documentNo: string | null;
};

export type CertificateFile = {
  fileName: string;
  fileSizeBytes: number;
  documentTypeUuid: string;
  documentNo?: string | null;
};

const norm = (value: string | null | undefined) => (value ?? '').normalize('NFC').trim().toLowerCase();

const isSameFile = (a: AttachedFile, file: CertificateFile) =>
  norm(a.fileName) !== '' &&
  norm(a.fileName) === norm(file.fileName) &&
  a.fileSizeBytes !== null &&
  Number(a.fileSizeBytes) === file.fileSizeBytes;

/** The certificate the lift already has: the same file, or the same type and document number. */
export function findOnJob(attached: AttachedFile[], file: CertificateFile): AttachedFile | null {
  const no = norm(file.documentNo);
  return (
    attached.find(
      (a) =>
        a.documentTypeUuid === file.documentTypeUuid &&
        (isSameFile(a, file) || (no !== '' && norm(a.documentNo) === no)),
    ) ?? null
  );
}

/**
 * A copy kept on the project that no lift has (it was removed from the lift). Only the very same
 * file counts: a new scan with the same number is uploaded, not replaced by the old one.
 */
export function findOnProject(attached: AttachedFile[], file: CertificateFile): AttachedFile | null {
  return attached.find((a) => a.documentTypeUuid === file.documentTypeUuid && isSameFile(a, file)) ?? null;
}
