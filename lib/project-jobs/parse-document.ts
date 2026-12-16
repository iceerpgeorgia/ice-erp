import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod/v4';
import * as XLSX from 'xlsx';
import { ParsedJobSchema, toJobDraft, type BrandOption, type JobDraft } from './job-draft';
import { documentKind, mimeForExtension } from './document-kind';
import { docxText } from './docx-text';
import { ocrConfig, ocrText } from './ocr';
import { fitSheets } from './sheet-text';

export { documentKind };

// AI parser for a project's documents (quotation, offer, invoice, specification). It suggests the lifts
// (jobs) the document describes; nothing is saved until a person confirms the suggestions.
//
// Cost routing (decided 2026-12-03):
// - Scans, photos and PDFs: Google Document AI OCR turns them into text, and the cheaper text model
//   (Haiku 5.5) reads that text. If OCR finds too little text or no lifts, the file is read directly
//   by Sonnet 5.5 as a fallback.
// - Word, Excel and CSV files: their text is extracted locally and read by Haiku 5.5.
// Without OCR configuration, scans and PDFs are read directly by Sonnet 5.5.
export const TEXT_MODEL = 'claude-haiku-5-5';
export const DIRECT_MODEL = 'claude-sonnet-5-5';
export const MAX_DOCUMENT_BYTES = 15 * 1024 * 1024;
const MAX_SHEET_CHARS = 200_000;
const MAX_OCR_CHARS = 300_000;
const MIN_OCR_CHARS = 50;

const ParseResultSchema = z.object({
  jobs: z.array(ParsedJobSchema).describe('One entry per lift. Expand a quantity: three identical lifts are three entries'),
  notes: z.string().describe('What the document is (quotation, invoice…), its currency, and anything unclear. Short.'),
});

export type ParsedProjectJobs = { jobs: JobDraft[]; notes: string };

const SYSTEM_PROMPT = `You read the commercial and technical documents of a lift (elevator) company in Georgia: quotations, offers, invoices and specifications. Text may be in Georgian, Russian or English.

Suggest one job per lift the document describes.
- Expand quantities: "3 lifts of this type" gives three jobs, named by continuing the numbering.
- Use only values written in the document. Put null for anything not stated; never guess a number.
- selling_price is the price of ONE lift without VAT, as stated per unit. If only a total for several lifts is given, divide only when the document states the quantity clearly; otherwise null.
- factory_cost is the factory (manufacturer) cost of ONE lift. A supplier or factory quotation gives it as FOB, EXW or ex-works price per unit (for example "FOB US$ Price/unit", "FOB price", "EXW", "factory price"), possibly in a separate sheet or column. Copy that per-unit price into factory_cost, even when the sheet is titled quotation.
- selling_price is only the price charged to the customer, per lift, without VAT. Do not copy a FOB or factory price into selling_price. Use null when the document is a supplier quotation with no customer price.
- Freight, delivery or transport per unit is neither factory_cost nor selling_price: leave it out.
- If the document names no lifts, suggest L1, L2, … in order and say so in notes.
- Keep the document's own names and model names.
- Text from OCR may contain recognition mistakes; prefer numbers that agree with the surrounding text, and say in notes when a value looks doubtful.
- In notes, describe the document only; do not mention the output format or how unknown values are written.
- brand is the maker of the lift. Choose it only from the brand list given with the document, written exactly as there, when the document shows the maker: its name or logo text, its model series, its quotation or forecast numbers (for example "SMEC-…"). Leave it empty when the maker is not on the list or not clear; never write N/A.`;

/** The brand list the model may pick from, sent with the document. */
function brandListText(brands: BrandOption[]): string {
  const names = brands.map((b) => b.name.trim()).filter((n) => n && !/^n\/?a$/i.test(n) && /[a-z0-9]/i.test(n));
  return names.length ? `Brand list: ${names.join('; ')}` : 'Brand list: (empty, leave brand empty)';
}

const INSTRUCTION = { type: 'text', text: 'Suggest the lifts (jobs) this document describes.' } as const;

type ContentBlock = Anthropic.ContentBlockParam;

/** A scan, photo or PDF as content for the model itself (used when OCR is off or found too little). */
export function directBlocks(buffer: Buffer, fileName: string): ContentBlock[] {
  const ext = fileName.split('.').pop()?.toLowerCase() || '';
  if (documentKind(fileName) === 'pdf') {
    return [{ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: buffer.toString('base64') } }];
  }
  const mediaType = mimeForExtension(ext) as 'image/png' | 'image/jpeg' | 'image/webp';
  return [{ type: 'image', source: { type: 'base64', media_type: mediaType, data: buffer.toString('base64') } }];
}

/** Text of a spreadsheet or Word file, read locally. */
export async function localText(buffer: Buffer, fileName: string): Promise<string> {
  const ext = fileName.split('.').pop()?.toLowerCase() || '';
  if (documentKind(fileName) === 'word') {
    const text = await docxText(buffer);
    if (!text.trim()) throw new Error('No text was found in this Word file');
    return `Word document ${fileName}:\n${text}`;
  }
  const workbook = ext === 'csv' ? XLSX.read(buffer.toString('utf8'), { type: 'string' }) : XLSX.read(buffer, { type: 'buffer' });
  // blank rows and trailing empty cells dropped; a large workbook is shortened per sheet,
  // so a small price sheet after many big specification sheets is still sent whole
  const sheets = workbook.SheetNames.map((name) => ({
    name,
    text: XLSX.utils.sheet_to_csv(workbook.Sheets[name], { blankrows: false, strip: true }),
  }));
  return `Spreadsheet ${fileName}:\n${fitSheets(sheets, MAX_SHEET_CHARS)}`;
}

async function askModel(model: string, content: ContentBlock[], brands: BrandOption[]): Promise<ParsedProjectJobs> {
  const client = new Anthropic();
  const response = await client.messages.parse({
    model,
    max_tokens: 16000,
    system: SYSTEM_PROMPT,
    messages: [{ role: 'user', content: [...content, { type: 'text', text: brandListText(brands) }, INSTRUCTION] }],
    output_config: { effort: 'medium', format: zodOutputFormat(ParseResultSchema) },
  });
  if (!response.parsed_output) throw new Error('The document could not be read into jobs');
  return { notes: response.parsed_output.notes, jobs: response.parsed_output.jobs.map((job) => toJobDraft(job, brands)) };
}

/** Reads the document and suggests the jobs it describes. The notes say which route read it. */
export async function parseProjectDocument(buffer: Buffer, fileName: string, brands: BrandOption[] = []): Promise<ParsedProjectJobs> {
  const kind = documentKind(fileName);
  if (!kind) throw new Error('Use a PDF, an image (PNG, JPG, WEBP), a Word (.docx), an Excel file or a CSV file.');

  if (kind === 'sheet' || kind === 'word') {
    const parsed = await askModel(TEXT_MODEL, [{ type: 'text', text: await localText(buffer, fileName) }], brands);
    return { ...parsed, notes: `Read as text by ${TEXT_MODEL}. ${parsed.notes}` };
  }

  // scan, photo or PDF
  const ocr = ocrConfig();
  if (!ocr) {
    const parsed = await askModel(DIRECT_MODEL, directBlocks(buffer, fileName), brands);
    return { ...parsed, notes: `Read directly by ${DIRECT_MODEL}. ${parsed.notes}` };
  }
  const mimeType = kind === 'pdf' ? 'application/pdf' : (mimeForExtension(fileName.split('.').pop()?.toLowerCase() || '') as string);
  try {
    const { text, pages } = await ocrText(ocr, buffer, mimeType);
    if (text.trim().length >= MIN_OCR_CHARS) {
      const ocrInput = text.length > MAX_OCR_CHARS ? `${text.slice(0, MAX_OCR_CHARS)}\n[the rest of the document was not sent]` : text;
      const parsed = await askModel(TEXT_MODEL, [{ type: 'text', text: `OCR text of ${fileName} (${pages} page(s)):\n${ocrInput}` }], brands);
      if (parsed.jobs.length > 0) return { ...parsed, notes: `Read by OCR and ${TEXT_MODEL}. ${parsed.notes}` };
    }
  } catch (error) {
    console.error('Document AI OCR failed, reading the file directly:', error);
  }
  // OCR failed, found too little text, or found no lifts: the model reads the file itself
  const parsed = await askModel(DIRECT_MODEL, directBlocks(buffer, fileName), brands);
  return { ...parsed, notes: `Read directly by ${DIRECT_MODEL} (OCR found too little text or failed). ${parsed.notes}` };
}
