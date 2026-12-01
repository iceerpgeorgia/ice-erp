import { prisma, withRetry } from '@/lib/prisma';

// Mailing lists (members are app users). Admins manage them on /admin/mailing-lists; the Payments
// Report "Send report" action sends to whole lists, and each automatic email goes to the list
// assigned to its type (email_type_lists). Raw SQL so this does not depend on a regenerated client.
export const LIST_ADMIN_ROLES = ['admin', 'system_admin'];

export const EMAIL_TYPES = [
  { type: 'payment_attachment', label: 'Document attached to a payment', note: 'The person who attached the document also gets it.' },
  { type: 'ai_chat_request', label: 'New AI chat request', note: 'Bug reports and ideas sent from the AI chat.' },
  { type: 'unit_mapping', label: 'RS unit mapping', note: 'New RS unit texts Claude mapped, or could not map.' },
  { type: 'payments_report', label: 'Payments report', note: 'Reports sent with Selected (N) → Send report on the Payments Report. The sender also gets a copy.' },
  { type: 'bank_export', label: 'Bank export after confirmation', note: 'BOG bank files (one per insider) when payments of a sent report are confirmed.' },
] as const;
export type EmailType = (typeof EMAIL_TYPES)[number]['type'];
export const isEmailType = (value: string): value is EmailType => EMAIL_TYPES.some((t) => t.type === value);

export type Recipient = { id: string; email: string; name: string | null };
export type MailingList = {
  uuid: string;
  name: string;
  description: string | null;
  isActive: boolean;
  members: Recipient[];
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID_REGEX.test(value);

/** Every list with its members (authorized users with an email only). */
export async function listMailingLists(): Promise<MailingList[]> {
  const lists = await withRetry(() =>
    prisma.$queryRawUnsafe<Array<{ uuid: string; name: string; description: string | null; is_active: boolean }>>(
      `SELECT uuid::text AS uuid, name, description, is_active FROM mailing_lists ORDER BY name`
    )
  );
  const members = await withRetry(() =>
    prisma.$queryRawUnsafe<Array<{ list_uuid: string; id: string; email: string | null; name: string | null }>>(
      `SELECT m.list_uuid::text AS list_uuid, u.id, u.email, u.name
         FROM mailing_list_members m
         JOIN "User" u ON u.id = m.user_id
        ORDER BY u.name NULLS LAST, u.email`
    )
  );
  return lists.map((list) => ({
    uuid: list.uuid,
    name: list.name,
    description: list.description,
    isActive: list.is_active,
    members: members
      .filter((m) => m.list_uuid === list.uuid && m.email)
      .map((m) => ({ id: m.id, email: m.email as string, name: m.name })),
  }));
}

/** Distinct authorized users with an email in the given active lists. */
export async function resolveListRecipients(listUuids: string[]): Promise<Recipient[]> {
  const uuids = listUuids.filter(isUuid);
  if (uuids.length === 0) return [];
  return withRetry(() =>
    prisma.$queryRawUnsafe<Recipient[]>(
      `SELECT DISTINCT u.id, u.email, u.name
         FROM mailing_list_members m
         JOIN mailing_lists l ON l.uuid = m.list_uuid AND l.is_active
         JOIN "User" u ON u.id = m.user_id
        WHERE m.list_uuid = ANY($1::uuid[])
          AND u."isAuthorized" = true
          AND u.email IS NOT NULL
        ORDER BY u.email`,
      uuids
    )
  );
}

/** Recipients of an automatic email: the members of the list assigned to its type (none if unassigned). */
export async function getEmailTypeRecipients(type: EmailType): Promise<Recipient[]> {
  const [row] = await withRetry(() =>
    prisma.$queryRawUnsafe<Array<{ list_uuid: string | null }>>(
      `SELECT list_uuid::text AS list_uuid FROM email_type_lists WHERE email_type = $1`,
      type
    )
  );
  return row?.list_uuid ? resolveListRecipients([row.list_uuid]) : [];
}

/** The active list chosen for "Payments report" (Send report on the Payments Report), with its member count. */
export async function getReportMailingList(): Promise<{
  uuid: string;
  name: string;
  memberCount: number;
  members: Array<{ email: string; name: string | null }>;
} | null> {
  const [row] = await withRetry(() =>
    prisma.$queryRawUnsafe<Array<{ uuid: string; name: string }>>(
      `SELECT l.uuid::text AS uuid, l.name
         FROM email_type_lists t
         JOIN mailing_lists l ON l.uuid = t.list_uuid AND l.is_active
        WHERE t.email_type = 'payments_report'`
    )
  );
  if (!row) return null;
  // Exactly the people the report will be emailed to (same rule as resolveListRecipients).
  const members = await resolveListRecipients([row.uuid]);
  return {
    uuid: row.uuid,
    name: row.name,
    memberCount: members.length,
    members: members.map((m) => ({ email: m.email, name: m.name })),
  };
}

export async function getEmailTypeAssignments(): Promise<Record<string, string | null>> {
  const rows = await withRetry(() =>
    prisma.$queryRawUnsafe<Array<{ email_type: string; list_uuid: string | null }>>(
      `SELECT email_type, list_uuid::text AS list_uuid FROM email_type_lists`
    )
  );
  return Object.fromEntries(EMAIL_TYPES.map((t) => [t.type, rows.find((r) => r.email_type === t.type)?.list_uuid ?? null]));
}

export async function setEmailTypeList(type: EmailType, listUuid: string | null, by: string | null) {
  await withRetry(() =>
    prisma.$executeRawUnsafe(
      `INSERT INTO email_type_lists (email_type, list_uuid, updated_by, updated_at)
       VALUES ($1, $2::uuid, $3, now())
       ON CONFLICT (email_type) DO UPDATE SET list_uuid = EXCLUDED.list_uuid, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      type,
      listUuid,
      by
    )
  );
}

export async function createMailingList(input: { name: string; description: string | null }, by: string | null): Promise<string> {
  const [row] = await withRetry(() =>
    prisma.$queryRawUnsafe<Array<{ uuid: string }>>(
      `INSERT INTO mailing_lists (name, description, created_by) VALUES ($1, $2, $3) RETURNING uuid::text AS uuid`,
      input.name,
      input.description,
      by
    )
  );
  return row.uuid;
}

export async function updateMailingList(
  uuid: string,
  changes: { name?: string; description?: string | null; isActive?: boolean; memberIds?: string[] },
  by: string | null
): Promise<boolean> {
  const [row] = await withRetry(() =>
    prisma.$queryRawUnsafe<Array<{ uuid: string }>>(
      `UPDATE mailing_lists
          SET name = COALESCE($2, name),
              description = CASE WHEN $3::boolean THEN $4 ELSE description END,
              is_active = COALESCE($5, is_active),
              updated_at = now()
        WHERE uuid = $1::uuid
        RETURNING uuid::text AS uuid`,
      uuid,
      changes.name ?? null,
      changes.description !== undefined,
      changes.description ?? null,
      changes.isActive ?? null
    )
  );
  if (!row) return false;
  if (changes.memberIds) {
    const ids = [...new Set(changes.memberIds.filter((id) => typeof id === 'string' && id))];
    await withRetry(() =>
      prisma.$transaction([
        prisma.$executeRawUnsafe(
          `DELETE FROM mailing_list_members WHERE list_uuid = $1::uuid AND NOT (user_id = ANY($2::text[]))`,
          uuid,
          ids
        ),
        prisma.$executeRawUnsafe(
          `INSERT INTO mailing_list_members (list_uuid, user_id, added_by)
           SELECT $1::uuid, u.id, $3 FROM "User" u WHERE u.id = ANY($2::text[])
           ON CONFLICT DO NOTHING`,
          uuid,
          ids,
          by
        ),
      ])
    );
  }
  return true;
}

export async function deleteMailingList(uuid: string): Promise<boolean> {
  const count = await withRetry(() => prisma.$executeRawUnsafe(`DELETE FROM mailing_lists WHERE uuid = $1::uuid`, uuid));
  return count > 0;
}

/** Authorized users with an email, for the member picker. */
export async function listSelectableUsers(): Promise<Recipient[]> {
  return withRetry(() =>
    prisma.$queryRawUnsafe<Recipient[]>(
      `SELECT id, email, name FROM "User" WHERE "isAuthorized" = true AND email IS NOT NULL ORDER BY name NULLS LAST, email`
    )
  );
}
