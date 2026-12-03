import { z } from 'zod/v4';

// A lift (job) as suggested from a quotation, offer or invoice, or typed by hand. Every field but the
// name may be unknown (null). Shared by the parser (its structured output) and the save route.
export const JobDraftSchema = z.object({
  job_name: z.string().describe('Job name, e.g. "L1" or "A L1-L2" as written in the document; L1, L2, … when there is none'),
  factory_no: z.string().nullable().describe('Factory or serial number of this lift, if stated'),
  model: z.string().nullable().describe('Lift model or series name, if stated'),
  floors: z.number().nullable().describe('Number of floors served (stops ÷ the floor count), if stated'),
  stops: z.number().nullable().describe('Number of stops'),
  doors: z.number().nullable().describe('Number of doors (entrances)'),
  speed_ms: z.number().nullable().describe('Speed in metres per second'),
  travel_mm: z.number().nullable().describe('Travel height in millimetres'),
  shaft_width_mm: z.number().nullable().describe('Shaft width in millimetres'),
  shaft_depth_mm: z.number().nullable().describe('Shaft depth in millimetres'),
  car_width_mm: z.number().nullable().describe('Car width in millimetres'),
  car_depth_mm: z.number().nullable().describe('Car depth in millimetres'),
  car_height_mm: z.number().nullable().describe('Car height in millimetres'),
  door_width_mm: z.number().nullable().describe('Door opening width in millimetres'),
  door_height_mm: z.number().nullable().describe('Door opening height in millimetres'),
  door_type: z.string().nullable().describe('Door type, e.g. "telescopic" or "central opening"'),
  manufacturing_standard: z.string().nullable().describe('Manufacturing standard, e.g. "EN 81-20"'),
  selling_price: z.number().nullable().describe('Price of ONE lift as stated in the document (not a total), without VAT; null when only a total is given'),
  factory_cost: z.number().nullable().describe('Factory cost of ONE lift as stated in the offer (the manufacturer price, before our margin); null when not stated'),
  brand_uuid: z.string().nullable().default(null).describe('Brand (brands.uuid) of the lift; null when not chosen'),
});

/** A brand a job can have (the Brands list). */
export type BrandOption = { uuid: string; name: string };

export type JobDraft = z.infer<typeof JobDraftSchema>;

/** Spec columns a draft fills on `jobs`, with whether they are whole numbers. */
export const JOB_DRAFT_COLUMNS = [
  { key: 'factory_no', integer: false, text: true },
  { key: 'model', integer: false, text: true },
  { key: 'floors', integer: true, text: false },
  { key: 'stops', integer: true, text: false },
  { key: 'doors', integer: true, text: false },
  { key: 'speed_ms', integer: false, text: false },
  { key: 'travel_mm', integer: true, text: false },
  { key: 'shaft_width_mm', integer: true, text: false },
  { key: 'shaft_depth_mm', integer: true, text: false },
  { key: 'car_width_mm', integer: true, text: false },
  { key: 'car_depth_mm', integer: true, text: false },
  { key: 'car_height_mm', integer: true, text: false },
  { key: 'door_width_mm', integer: true, text: false },
  { key: 'door_height_mm', integer: true, text: false },
  { key: 'door_type', integer: false, text: true },
  { key: 'manufacturing_standard', integer: false, text: true },
  { key: 'selling_price', integer: false, text: false },
  { key: 'factory_cost', integer: false, text: false },
] as const;

// What the model returns. The API allows at most 16 nullable fields in an output schema, so unknown
// values are an empty string or 0 here (no lift has a 0 size, speed, floor count or price), and
// `toJobDraft` turns them into null.
const NUM = (desc: string) => z.number().describe(`${desc}; 0 when not stated`);
const TXT = (desc: string) => z.string().describe(`${desc}; empty when not stated`);
export const ParsedJobSchema = z.object({
  job_name: z.string().describe('Job name, e.g. "L1" or "A L1-L2" as written in the document; L1, L2, … when there is none'),
  factory_no: TXT('Factory or serial number of this lift'),
  model: TXT('Lift model or series name'),
  floors: NUM('Number of floors served'),
  stops: NUM('Number of stops'),
  doors: NUM('Number of doors (entrances)'),
  speed_ms: NUM('Speed in metres per second'),
  travel_mm: NUM('Travel height in millimetres'),
  shaft_width_mm: NUM('Shaft width in millimetres'),
  shaft_depth_mm: NUM('Shaft depth in millimetres'),
  car_width_mm: NUM('Car width in millimetres'),
  car_depth_mm: NUM('Car depth in millimetres'),
  car_height_mm: NUM('Car height in millimetres'),
  door_width_mm: NUM('Door opening width in millimetres'),
  door_height_mm: NUM('Door opening height in millimetres'),
  door_type: TXT('Door type, e.g. "telescopic" or "central opening"'),
  manufacturing_standard: TXT('Manufacturing standard, e.g. "EN 81-20"'),
  selling_price: NUM('Price of ONE lift as stated in the document (not a total), without VAT; when only a total is given, 0'),
  factory_cost: NUM('Factory cost of ONE lift as stated in the offer (the manufacturer price, before our margin); 0 when not stated'),
  brand: TXT('Brand (maker) of the lift, written exactly as one name of the brand list given in the instructions'),
});

export type ParsedJob = z.infer<typeof ParsedJobSchema>;

const brandKey = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** The brand the model named, matched to the brand list by name (case and spaces ignored); null when none matches. */
export function matchBrand(name: string, brands: BrandOption[]): string | null {
  const key = brandKey(name);
  if (!key || key === 'n/a') return null;
  return brands.find((b) => brandKey(b.name) === key)?.uuid ?? null;
}

/** A model answer as a draft: empty strings and zeros become null; the brand name becomes its UUID. */
export function toJobDraft(p: ParsedJob, brands: BrandOption[] = []): JobDraft {
  const txt = (v: string) => (v.trim() ? v.trim() : null);
  const num = (v: number) => (Number.isFinite(v) && v !== 0 ? v : null);
  return {
    brand_uuid: matchBrand(p.brand ?? '', brands),
    job_name: p.job_name.trim() || 'L?',
    factory_no: txt(p.factory_no),
    model: txt(p.model),
    floors: num(p.floors),
    stops: num(p.stops),
    doors: num(p.doors),
    speed_ms: num(p.speed_ms),
    travel_mm: num(p.travel_mm),
    shaft_width_mm: num(p.shaft_width_mm),
    shaft_depth_mm: num(p.shaft_depth_mm),
    car_width_mm: num(p.car_width_mm),
    car_depth_mm: num(p.car_depth_mm),
    car_height_mm: num(p.car_height_mm),
    door_width_mm: num(p.door_width_mm),
    door_height_mm: num(p.door_height_mm),
    door_type: txt(p.door_type),
    manufacturing_standard: txt(p.manufacturing_standard),
    selling_price: num(p.selling_price),
    factory_cost: num(p.factory_cost),
  };
}
