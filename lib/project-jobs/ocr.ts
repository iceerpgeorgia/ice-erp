import { DocumentProcessorServiceClient } from '@google-cloud/documentai';

// Google Document AI, Enterprise Document OCR: turns a scanned PDF or photo into text. The text then
// goes to the cheaper text model (see parse-document.ts). Configured by DOCUMENT_AI_PROJECT_ID,
// DOCUMENT_AI_LOCATION and DOCUMENT_AI_PROCESSOR_ID. Credentials: GOOGLE_CREDENTIALS_JSON (the key's
// JSON, used on Vercel) or GOOGLE_APPLICATION_CREDENTIALS (a key file path, used locally).

export type OcrConfig = { projectId: string; location: string; processorId: string };

export function ocrConfig(): OcrConfig | null {
  const projectId = process.env.DOCUMENT_AI_PROJECT_ID?.trim();
  const processorId = process.env.DOCUMENT_AI_PROCESSOR_ID?.trim();
  const location = (process.env.DOCUMENT_AI_LOCATION || 'eu').trim();
  if (!projectId || !processorId) return null;
  return { projectId, location, processorId };
}

export type OcrResult = { text: string; pages: number };

/** The text of a scanned or photographed document (PDF, PNG, JPG, WEBP, TIFF). */
export async function ocrText(config: OcrConfig, buffer: Buffer, mimeType: string): Promise<OcrResult> {
  const credentialsJson = process.env.GOOGLE_CREDENTIALS_JSON;
  const client = new DocumentProcessorServiceClient({
    apiEndpoint: `${config.location}-documentai.googleapis.com`,
    ...(credentialsJson ? { credentials: JSON.parse(credentialsJson) } : {}),
  });
  const [response] = await client.processDocument({
    name: client.processorPath(config.projectId, config.location, config.processorId),
    rawDocument: { content: buffer, mimeType },
  });
  return {
    text: response.document?.text ?? '',
    pages: response.document?.pages?.length ?? 0,
  };
}
