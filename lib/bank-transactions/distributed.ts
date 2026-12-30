import { prisma } from '@/lib/prisma';

/** Shown through lt(), so it has its Georgian text in lib/i18n/ui-texts.ts. */
export const DISTRIBUTED_PAYMENT_MESSAGE =
  'This transaction is distributed to jobs, so its payment cannot be changed. Remove its job distributions on Handovers first.';

/**
 * True when one of these bank transactions, taken whole (not a part of a split), is distributed to jobs.
 * Its distributions name its payment, so another payment would leave them on the old one.
 */
export async function isDistributedToJobs(rawRecordUuids: Array<string | null | undefined>): Promise<boolean> {
  const uuids = rawRecordUuids.filter((uuid): uuid is string => Boolean(uuid));
  if (uuids.length === 0) return false;
  const count = await prisma.payments_jobs.count({
    where: { raw_record_uuid: { in: uuids }, batch_partition_uuid: null },
  });
  return count > 0;
}
