// Same mapping as components/figma/counteragents-table.tsx, for pages that open the counteragent form
// (CounteragentFormDialog): maps API rows (snake_case) to the form's shape.
export const mapCounteragentData = (row: any) => ({
  id: row.id || row.ID,
  createdAt: row.created_at || row.createdAt || '',
  updatedAt: row.updated_at || row.updatedAt || '',
  ts: row.ts || row.TS || '',
  counteragentUuid: row.counteragent_uuid || row.counteragentUuid || '',
  name: row.name || row.NAME || '',
  identificationNumber: row.identification_number || row.identificationNumber || null,
  birthOrIncorporationDate: row.birth_or_incorporation_date || row.birthOrIncorporationDate || null,
  entityType: row.entity_type || row.entityType || null,
  sex: row.sex || row.SEX || null,
  pensionScheme: row.pension_scheme || row.pensionScheme || null,
  country: row.country || row.COUNTRY || null,
  addressLine1: row.address_line_1 || row.addressLine1 || null,
  addressLine2: row.address_line_2 || row.addressLine2 || null,
  zipCode: row.zip_code || row.zipCode || null,
  iban: row.iban || row.IBAN || null,
  swift: row.swift || row.SWIFT || null,
  director: row.director || row.DIRECTOR || null,
  directorId: row.director_id || row.directorId || null,
  email: row.email || row.EMAIL || null,
  phone: row.phone || row.PHONE || null,
  orisId: row.oris_id || row.orisId || null,
  defaultCostFcUuid: row.default_cost_fc_uuid || row.defaultCostFcUuid || null,
  defaultCostFc: row.default_cost_fc || row.defaultCostFc || null,
  counteragent: row.counteragent || row.COUNTERAGENT || null,
  countryUuid: row.country_uuid || row.countryUuid || null,
  entityTypeUuid: row.entity_type_uuid || row.entityTypeUuid || null,
  internalNumber: row.internal_number || row.internalNumber || null,
  isActive: row.is_active ?? row.isActive ?? true,
  isEmploye: row.is_emploee ?? row.isEmploye ?? null,
  wasEmploye: row.was_emploee ?? row.wasEmploye ?? null,
  insider: row.insider ?? false,
  insiderName: row.insider_name || row.insiderName || null,
  insiderUuid: row.insider_uuid ?? row.insiderUuid ?? null,
});

export const normalizeEntityType = (et: any) => ({
  entityTypeUuid: et.entity_type_uuid || et.entityTypeUuid,
  entityType: et.name_ka || et.entityType,
  id: et.id,
  isNaturalPerson: et.is_natural_person ?? et.isNaturalPerson ?? false,
  isIdExempt: et.is_id_exempt ?? et.isIdExempt ?? false,
});

export const normalizeCountry = (c: any) => ({
  countryUuid: c.country_uuid || c.countryUuid,
  country: c.country,
  id: c.id,
});

export const getApiErrorMessage = async (response: Response, fallback: string): Promise<string> => {
  try {
    const text = await response.text();
    if (!text) return fallback;
    try {
      const parsed = JSON.parse(text);
      if (parsed?.error && typeof parsed.error === 'string') return parsed.error;
    } catch {
      // Non-JSON response.
    }
    return text;
  } catch {
    return fallback;
  }
};
