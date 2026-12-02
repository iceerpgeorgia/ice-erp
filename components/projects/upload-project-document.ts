// Saves a file as a project attachment: signed upload URL, PUT to storage, then the confirm call that
// creates the database rows (the same steps as the project attachments dialog).

export type SavedProjectDocument = { path: string; bucket: string; attachmentUuid?: string };

export async function uploadProjectDocument(params: {
  projectUuid: string;
  file: File;
  documentTypeUuid: string;
  /** yyyy-mm-dd */
  documentDate: string;
}): Promise<SavedProjectDocument> {
  const { projectUuid, file, documentTypeUuid, documentDate } = params;
  const meta = {
    projectUuid,
    fileName: file.name,
    documentTypeUuid,
    documentDate,
  };

  const urlRes = await fetch('/api/projects/attachments/upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(meta),
  });
  const urlBody = await urlRes.json().catch(() => ({}));
  if (!urlRes.ok) throw new Error(urlBody.error || 'Could not prepare the upload');

  const putRes = await fetch(urlBody.signedUrl, {
    method: 'PUT',
    body: file,
    headers: { 'Content-Type': file.type || 'application/octet-stream' },
  });
  if (!putRes.ok) throw new Error('The file could not be uploaded');

  const confirmRes = await fetch('/api/projects/attachments/confirm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...meta,
      storagePath: urlBody.path,
      storageBucket: urlBody.bucket,
      mimeType: file.type,
      fileSizeBytes: file.size,
    }),
  });
  const confirmBody = await confirmRes.json().catch(() => ({}));
  if (!confirmRes.ok) throw new Error(confirmBody.error || 'The file was uploaded but not saved to the project');

  return { path: urlBody.path, bucket: urlBody.bucket, attachmentUuid: confirmBody.attachmentUuid };
}
