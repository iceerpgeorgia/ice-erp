import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod/v4';
import { prisma } from '@/lib/prisma';
import { directBlocks, documentKind, localText } from '@/lib/project-jobs/parse-document';
import {
  matchFinancialCode,
  normalizeTaxId,
  safeProjectName,
  type FinancialCodeOption,
  type NamedOption,
} from './document-suggest-match';

// Add Project → "Fill from document": Claude Haiku reads an invoice, contract or offer and suggests the
// new project's fields. Nothing is saved here; the person checks the filled form and saves it.
// Word, Excel and CSV are read as text; PDFs and images are sent to the model as they are.
export const PROJECT_SUGGEST_MODEL = 'claude-haiku-5-5';

const PartySchema = z.object({
  name: z.string().nullable().describe('Company or person name as written'),
  tax_id: z.string().nullable().describe('Tax / identification code (ს/კ, ს.კ., ID, TIN) as written, digits only when Georgian'),
});

const ResultSchema = z.object({
  document_kind: z.string().describe('What the document is, e.g. proforma invoice, invoice, contract, offer'),
  document_number: z.string().nullable(),
  document_date: z.string().nullable().describe('Date of the document as YYYY-MM-DD'),
  contract_date: z.string().nullable().describe('Date of the contract the document refers to, YYYY-MM-DD, only when stated'),
  issuer: PartySchema.describe('Who issued the document (the seller / contractor)'),
  recipient: PartySchema.describe('Who the document is addressed to (the buyer / customer)'),
  currency: z.string().nullable().describe('ISO code: USD, GEL or EUR. "$" is USD, "₾" or "ლარი" is GEL, "€" is EUR'),
  total_amount: z.number().nullable().describe('The grand total to be paid, including VAT when the total includes it'),
  site_address: z.string().nullable().describe('Address of the object or site where the work is done, only when written'),
  project_name: z.string().nullable().describe('A short project name in English letters and digits only (no other characters), e.g. "Orbi D2 Door Frames"'),
  financial_code_number: z.number().nullable().describe('Number of the best income financial code from the list, or null'),
  document_type_number: z.number().nullable().describe('Number of the document type from the list that fits this file, or null'),
  notes: z.string().describe('Short: what the document is for, and anything unclear'),
});

type Parsed = z.infer<typeof ResultSchema>;

const SYSTEM_PROMPT = `You read invoices, contracts and commercial offers of a lift (elevator) company in Georgia, to fill in a new project in its accounting app. Text may be Georgian, Russian or English.

- Use only what the document says. Put null when a value is not written; never guess a number, date or code.
- Dates as YYYY-MM-DD. "20.09.2024" is 2024-09-20.
- total_amount is the grand total. Numbers like "7.825 $" or "44 458" use a dot or space as thousands separator when followed by exactly three digits: 7.825 $ is 7825.
- issuer is the company that wrote the document (its logo, its bank details, its director's signature). recipient is the customer it is addressed to.
- project_name: short, English letters and digits only, describing the customer and the work, e.g. "Orbi Card System" or "Twin Tower Lifts".
- financial_code_number: choose from the numbered income codes. The lift sales code is only for supplying whole new lifts (or escalators). Maintenance contracts are planned service. Repairs, spare parts, cables, buttons, boards, reprogramming and other one-off work or materials for lifts already installed are unplanned service, even when the price includes delivery and installation. null when unsure.
- document_type_number: choose from the numbered document types, or null.`;

function numberedList(title: string, items: string[]): string {
  return `${title}:\n${items.map((item, i) => `${i + 1}. ${item}`).join('\n')}`;
}

async function askModel(buffer: Buffer, fileName: string, codes: FinancialCodeOption[], docTypes: NamedOption[]): Promise<Parsed> {
  const kind = documentKind(fileName);
  if (!kind) throw new Error('Use a PDF, an image (PNG, JPG, WEBP), a Word (.docx), an Excel file or a CSV file.');
  const content: Anthropic.ContentBlockParam[] =
    kind === 'sheet' || kind === 'word' ? [{ type: 'text', text: await localText(buffer, fileName) }] : directBlocks(buffer, fileName);
  const client = new Anthropic();
  const response = await client.messages.parse({
    model: PROJECT_SUGGEST_MODEL,
    max_tokens: 4000,
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: 'user',
        content: [
          ...content,
          { type: 'text', text: numberedList('Income financial codes', codes.map((c) => `${c.code} ${c.name}`)) },
          { type: 'text', text: numberedList('Document types', docTypes.map((d) => d.name)) },
          { type: 'text', text: 'Read this document and suggest the new project.' },
        ],
      },
    ],
    output_config: { format: zodOutputFormat(ResultSchema) },
  });
  if (!response.parsed_output) throw new Error('The document could not be read');
  return response.parsed_output;
}

const isoDate = (value: string | null | undefined) => (value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null);

type PartyMatch = {
  name: string | null;
  taxId: string | null;
  counteragentUuid: string | null;
  label: string | null;
  isInsider: boolean;
};

export type ProjectDocumentSuggestion = {
  fields: {
    projectName: string | null;
    /** yyyy-mm-dd */
    date: string | null;
    value: number | null;
    currencyUuid: string | null;
    counteragentUuid: string | null;
    insiderUuid: string | null;
    financialCodeUuid: string | null;
    address: string | null;
  };
  document: {
    kind: string;
    number: string | null;
    date: string | null;
    contractDate: string | null;
    currency: string | null;
    documentTypeUuid: string | null;
  };
  /** The customer the project is for (the party that is not one of our companies). */
  customer: PartyMatch | null;
  /** Our company in the document (an insider), when found. */
  insider: PartyMatch | null;
  financialCodeLabel: string | null;
  /** Projects of the same customer with the same value and currency: the project may already exist. */
  possibleDuplicates: Array<{ projectUuid: string; projectIndex: string }>;
  notes: string;
  model: string;
};

async function matchParty(name: string | null, taxId: string | null): Promise<PartyMatch> {
  const key = normalizeTaxId(taxId);
  const result: PartyMatch = { name, taxId, counteragentUuid: null, label: null, isInsider: false };
  if (!key) return result;
  const rows = await prisma.$queryRawUnsafe<Array<{ counteragent_uuid: string; counteragent: string | null; name: string | null; insider: boolean | null }>>(
    `SELECT counteragent_uuid::text, counteragent, name, insider FROM counteragents
      WHERE ltrim(regexp_replace(upper(coalesce(identification_number, '')), '[^A-Z0-9]', '', 'g'), '0') = $1
      ORDER BY is_active DESC NULLS LAST LIMIT 1`,
    key,
  );
  const row = rows[0];
  if (!row) return result;
  return { ...result, counteragentUuid: row.counteragent_uuid, label: row.counteragent || row.name, isInsider: Boolean(row.insider) };
}

/** Reads the document and suggests the new project's fields. */
export async function suggestProjectFromDocument(buffer: Buffer, fileName: string): Promise<ProjectDocumentSuggestion> {
  const [codes, docTypes, currencies] = await Promise.all([
    prisma.$queryRawUnsafe<FinancialCodeOption[]>(
      `SELECT uuid::text, code, name, validation FROM financial_codes
        WHERE is_income = true AND applies_to_pl = true AND is_active IS NOT FALSE ORDER BY code`,
    ),
    prisma.$queryRawUnsafe<NamedOption[]>(`SELECT uuid::text, name FROM document_types WHERE is_active IS NOT FALSE ORDER BY name`),
    prisma.$queryRawUnsafe<Array<{ uuid: string; code: string }>>(`SELECT uuid::text, code FROM currencies`),
  ]);

  const parsed = await askModel(buffer, fileName, codes, docTypes);

  const issuer = await matchParty(parsed.issuer.name, parsed.issuer.tax_id);
  const recipient = await matchParty(parsed.recipient.name, parsed.recipient.tax_id);
  // Our company is whichever party is an insider; the other one is the customer.
  let insider: PartyMatch | null = null;
  let customer: PartyMatch | null = recipient;
  if (issuer.isInsider && !recipient.isInsider) insider = issuer;
  else if (recipient.isInsider && !issuer.isInsider) {
    insider = recipient;
    customer = issuer;
  } else if (issuer.isInsider) insider = issuer;

  const code = matchFinancialCode(parsed.financial_code_number, codes);
  const docType = parsed.document_type_number ? docTypes[parsed.document_type_number - 1] ?? null : null;
  const currencyCode = (parsed.currency || '').trim().toUpperCase();
  const currency = currencies.find((c) => c.code.toUpperCase() === currencyCode) ?? null;
  const value = parsed.total_amount != null && parsed.total_amount > 0 ? Math.round(parsed.total_amount * 100) / 100 : null;

  let possibleDuplicates: ProjectDocumentSuggestion['possibleDuplicates'] = [];
  if (customer?.counteragentUuid && value != null) {
    possibleDuplicates = await prisma.$queryRawUnsafe<Array<{ projectUuid: string; projectIndex: string }>>(
      `SELECT p.project_uuid::text AS "projectUuid", coalesce(p.project_index, p.project_name) AS "projectIndex"
         FROM projects p
        WHERE p.counteragent_uuid = $1::uuid AND p.value = $2::numeric
          AND ($3::uuid IS NULL OR p.currency_uuid = $3::uuid)
        ORDER BY p.date DESC LIMIT 5`,
      customer.counteragentUuid,
      value,
      currency?.uuid ?? null,
    );
  }

  return {
    fields: {
      projectName: safeProjectName(parsed.project_name),
      date: isoDate(parsed.contract_date) ?? isoDate(parsed.document_date),
      value,
      currencyUuid: currency?.uuid ?? null,
      counteragentUuid: customer?.counteragentUuid ?? null,
      insiderUuid: insider?.counteragentUuid ?? null,
      financialCodeUuid: code?.uuid ?? null,
      address: parsed.site_address?.trim() || null,
    },
    document: {
      kind: parsed.document_kind,
      number: parsed.document_number,
      date: isoDate(parsed.document_date),
      contractDate: isoDate(parsed.contract_date),
      currency: currencyCode || null,
      documentTypeUuid: docType?.uuid ?? null,
    },
    customer,
    insider,
    financialCodeLabel: code ? code.validation || `${code.code} ${code.name}` : null,
    possibleDuplicates,
    notes: parsed.notes,
    model: PROJECT_SUGGEST_MODEL,
  };
}
