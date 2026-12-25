import { prisma } from '@/lib/prisma';

export const PHONE_REQUIRED_CODE = 'COUNTERAGENT_PHONE_REQUIRED';

type PhoneCheckRow = {
  id: bigint | number;
  name: string | null;
  phone: string | null;
  entity_name: string | null;
  is_natural_person: boolean | null;
  is_income: boolean | null;
};

/** A cost payment to a natural person (or entrepreneur) needs the counteragent's phone number. */
export const isPhoneMissing = (row: Pick<PhoneCheckRow, 'phone' | 'is_natural_person' | 'is_income'>) =>
  row.is_natural_person === true && row.is_income !== true && !String(row.phone ?? '').trim();

/**
 * The refusal to answer with (HTTP 409) when a payment must not be registered yet because its
 * counteragent has no phone number, or null when it may be. The phone is needed later in the bank
 * file, so it is collected before the payment exists (decided 2026-12-25).
 */
export async function findMissingPhone(counteragentUuid: string, financialCodeUuid: string) {
  const rows = await prisma.$queryRawUnsafe<PhoneCheckRow[]>(
    `SELECT c.id, c.name, c.phone, et.name_ka AS entity_name, et.is_natural_person,
            (SELECT fc.is_income FROM financial_codes fc WHERE fc.uuid = $2::uuid) AS is_income
     FROM counteragents c
     LEFT JOIN entity_types et ON et.entity_type_uuid = c.entity_type_uuid
     WHERE c.counteragent_uuid = $1::uuid
     LIMIT 1`,
    counteragentUuid,
    financialCodeUuid
  );
  const row = rows[0];
  if (!row || !isPhoneMissing(row)) return null;
  return {
    error: `${row.name || 'The counteragent'} has no phone number. Enter it before registering the payment.`,
    code: PHONE_REQUIRED_CODE,
    counteragent: { counteragentRowId: Number(row.id), name: row.name || '', entityName: row.entity_name },
  };
}
