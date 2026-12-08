// Fields the handover act (მიღება-ჩაბარების აქტი) prints. When one is blank the print form asks the
// user for it before making the document (added 2026-12-08). Project fields are saved on `projects`,
// customer and contractor (insider) fields on their `counteragents` row, which is where the act reads them.

export type ActFieldOwner = 'project' | 'customer' | 'insider';
export type ActFieldColumn = 'address' | 'name' | 'director' | 'address_line_1' | 'identification_number';
export type ActFieldKey = `${ActFieldOwner}.${ActFieldColumn}`;

export const ACT_FIELDS: Array<{ key: ActFieldKey; owner: ActFieldOwner; column: ActFieldColumn }> = [
  { key: 'project.address', owner: 'project', column: 'address' },
  { key: 'customer.name', owner: 'customer', column: 'name' },
  { key: 'customer.director', owner: 'customer', column: 'director' },
  { key: 'customer.address_line_1', owner: 'customer', column: 'address_line_1' },
  { key: 'customer.identification_number', owner: 'customer', column: 'identification_number' },
  { key: 'insider.name', owner: 'insider', column: 'name' },
  { key: 'insider.director', owner: 'insider', column: 'director' },
  { key: 'insider.address_line_1', owner: 'insider', column: 'address_line_1' },
  { key: 'insider.identification_number', owner: 'insider', column: 'identification_number' },
];

export const isActFieldKey = (k: string): k is ActFieldKey => ACT_FIELDS.some((f) => f.key === k);

/** The act's values as the print route loads them (customer = `ca`, contractor = `ins`). */
export type ActSource = {
  address: string | null;
  entity_type?: string | null;
  insider_entity_type?: string | null;
  name: string | null;
  director: string | null;
  address_line_1: string | null;
  address_line_2: string | null;
  identification_number: string | null;
  insider_name_field: string | null;
  insider_director: string | null;
  insider_address_line_1: string | null;
  insider_address_line_2: string | null;
  insider_identification_number: string | null;
};

/** Legal forms of a natural person: they have no director, so the act names the person alone. */
const PERSON_ENTITY_TYPES = new Set(['ფიზ. პირი', 'ინდ. მეწარმე', 'მცირე მეწარმე', 'არარეზიდენტი ფიზ. პირი']);
export const isNaturalPerson = (entityType: string | null | undefined) => PERSON_ENTITY_TYPES.has(String(entityType ?? '').trim());

const blank = (v: string | null | undefined) => !v || !String(v).trim() || String(v).trim() === '-';

/** Act fields that are empty. An address counts as filled when either address line has text. */
export function findMissingActFields(p: ActSource): ActFieldKey[] {
  const value: Record<ActFieldKey, string | null> = {
    'project.address': p.address,
    'project.name': 'x',
    'project.director': 'x',
    'project.address_line_1': 'x',
    'project.identification_number': 'x',
    'customer.address': 'x',
    'customer.name': p.name,
    'customer.director': isNaturalPerson(p.entity_type) ? 'n/a' : p.director,
    'customer.address_line_1': blank(p.address_line_1) ? p.address_line_2 : p.address_line_1,
    'customer.identification_number': p.identification_number,
    'insider.address': 'x',
    'insider.name': p.insider_name_field,
    'insider.director': isNaturalPerson(p.insider_entity_type) ? 'n/a' : p.insider_director,
    'insider.address_line_1': blank(p.insider_address_line_1) ? p.insider_address_line_2 : p.insider_address_line_1,
    'insider.identification_number': p.insider_identification_number,
  };
  return ACT_FIELDS.filter((f) => blank(value[f.key])).map((f) => f.key);
}
