import { NextResponse, NextRequest } from 'next/server';
import { prisma, withRetry } from '@/lib/prisma';
import { getSourceTables } from '@/lib/source-tables';
import { CASH_TABLE } from '@/lib/cash/constants';
import { BatchEditError, batchDeleteRefusal, planBatchEdit } from '@/lib/bank-transactions/batch-edit';

const formatBatchId = (uuid: string) => {
  const compact = uuid.replace(/-/g, '').toUpperCase();
  const part1 = compact.slice(0, 6);
  const part2 = compact.slice(6, 8);
  const part3 = compact.slice(8, 14);
  return `BTC_${part1}_${part2}_${part3}`;
};

export async function GET(request: NextRequest) {
  try {
    const sourceTables = await getSourceTables();
    const { searchParams } = new URL(request.url);
    const batchUuid = searchParams.get('batchUuid');
    const batchId = searchParams.get('batchId');
    const rawRecordUuid = searchParams.get('rawRecordUuid');
    
    if (batchUuid) {
      // Get specific batch with all partitions
      const partitions = await withRetry(() => prisma.$queryRawUnsafe(`
        SELECT 
          btb.id,
          btb.uuid,
          btb.batch_id,
          btb.batch_uuid,
          btb.partition_amount,
          btb.partition_sequence,
          btb.payment_uuid,
          btb.payment_id,
          btb.counteragent_uuid,
          btb.project_uuid,
          btb.financial_code_uuid,
          btb.nominal_currency_uuid,
          btb.nominal_amount,
          btb.partition_note,
          p.payment_id as payment_identifier,
          c.counteragent as counteragent_name,
          proj.project_index,
          fc.validation as financial_code,
          curr.code as currency_code
        FROM bank_transaction_batches btb
        LEFT JOIN payments p ON btb.payment_uuid = p.record_uuid
        LEFT JOIN counteragents c ON btb.counteragent_uuid = c.counteragent_uuid
        LEFT JOIN projects proj ON btb.project_uuid = proj.project_uuid
        LEFT JOIN financial_codes fc ON btb.financial_code_uuid = fc.uuid
        LEFT JOIN currencies curr ON btb.nominal_currency_uuid = curr.uuid
        WHERE btb.batch_uuid = $1::uuid
        ORDER BY btb.partition_sequence
      `, batchUuid)) as any[];

      const mappedPartitions = partitions.map((partition) => ({
        ...partition,
        id: partition.id !== null && partition.id !== undefined ? Number(partition.id) : null,
        partition_sequence:
          partition.partition_sequence !== null && partition.partition_sequence !== undefined
            ? Number(partition.partition_sequence)
            : null,
        partition_amount:
          partition.partition_amount !== null && partition.partition_amount !== undefined
            ? Number(partition.partition_amount)
            : null,
        nominal_amount:
          partition.nominal_amount !== null && partition.nominal_amount !== undefined
            ? Number(partition.nominal_amount)
            : null,
      }));

      return NextResponse.json({
        batchUuid,
        batchId: formatBatchId(batchUuid),
        partitions: mappedPartitions,
      });
    }

    if (batchId) {
      const partitions = await withRetry(() => prisma.$queryRawUnsafe(`
        SELECT 
          btb.id,
          btb.uuid,
          btb.batch_id,
          btb.batch_uuid,
          btb.partition_amount,
          btb.partition_sequence,
          btb.payment_uuid,
          btb.payment_id,
          btb.counteragent_uuid,
          btb.project_uuid,
          btb.financial_code_uuid,
          btb.nominal_currency_uuid,
          btb.nominal_amount,
          btb.partition_note,
          p.payment_id as payment_identifier,
          c.counteragent as counteragent_name,
          proj.project_index,
          fc.validation as financial_code,
          curr.code as currency_code
        FROM bank_transaction_batches btb
        LEFT JOIN payments p ON btb.payment_uuid = p.record_uuid
        LEFT JOIN counteragents c ON btb.counteragent_uuid = c.counteragent_uuid
        LEFT JOIN projects proj ON btb.project_uuid = proj.project_uuid
        LEFT JOIN financial_codes fc ON btb.financial_code_uuid = fc.uuid
        LEFT JOIN currencies curr ON btb.nominal_currency_uuid = curr.uuid
        WHERE btb.batch_id = $1
        ORDER BY btb.partition_sequence
      `, batchId)) as any[];

      const mappedPartitions = partitions.map((partition) => ({
        ...partition,
        id: partition.id !== null && partition.id !== undefined ? Number(partition.id) : null,
        partition_sequence:
          partition.partition_sequence !== null && partition.partition_sequence !== undefined
            ? Number(partition.partition_sequence)
            : null,
        partition_amount:
          partition.partition_amount !== null && partition.partition_amount !== undefined
            ? Number(partition.partition_amount)
            : null,
        nominal_amount:
          partition.nominal_amount !== null && partition.nominal_amount !== undefined
            ? Number(partition.nominal_amount)
            : null,
      }));

      const batchUuidValue = partitions[0]?.batch_uuid ?? null;

      return NextResponse.json({
        batchUuid: batchUuidValue,
        batchId,
        partitions: mappedPartitions,
      });
    }
    
    if (rawRecordUuid) {
      // Check if raw record already has batches
      const batches = await withRetry(() => prisma.$queryRawUnsafe(`
        SELECT
          batch_uuid,
          COUNT(*) as partition_count,
          SUM(partition_amount) as total_amount,
          ARRAY_AGG(payment_id ORDER BY partition_sequence) as payment_ids
        FROM bank_transaction_batches
        WHERE raw_record_uuid::text = $1::text
        GROUP BY batch_uuid
      `, rawRecordUuid)) as any[];

      const mapped = batches.map((batch) => ({
        batchUuid: batch.batch_uuid,
        batchId: formatBatchId(batch.batch_uuid),
        partitionCount: Number(batch.partition_count || 0),
        totalAmount: batch.total_amount ? Number(batch.total_amount) : 0,
        paymentIds: batch.payment_ids || [],
      }));

      return NextResponse.json({
        hasBatch: mapped.length > 0,
        batchCount: mapped.length,
        batches: mapped,
      });
    }
    
    // Get all batches summary
    const batches = await withRetry(() => prisma.$queryRawUnsafe(`
      WITH raw_union AS (
        ${sourceTables.map((table) => table === CASH_TABLE
          ? `SELECT raw_record_uuid, description AS docnomination, transaction_date AS docvaluedate FROM "${table}"`
          : `SELECT raw_record_uuid, docnomination, docvaluedate FROM "${table}"`).join(' UNION ALL ')}
      ),
      payment_breakdown AS (
        SELECT
          batch_uuid,
          json_agg(
            json_build_object(
              'paymentId', payment_id,
              'amount', total_amount,
              'count', partition_count
            )
            ORDER BY payment_id
          ) as payment_breakdown
        FROM (
          SELECT
            batch_uuid,
            payment_id,
            SUM(partition_amount) as total_amount,
            COUNT(*) as partition_count
          FROM bank_transaction_batches
          GROUP BY batch_uuid, payment_id
        ) grouped
        GROUP BY batch_uuid
      )
      SELECT
        btb.batch_uuid,
        MIN(btb.bank_account_uuid) as bank_account_uuid,
        MIN(btb.raw_record_id_1) as raw_record_id_1,
        MIN(btb.raw_record_id_2) as raw_record_id_2,
        MIN(btb.raw_record_uuid) as raw_record_uuid,
        COUNT(*) as partition_count,
        SUM(btb.partition_amount) as total_partition_amount,
        ARRAY_AGG(btb.payment_id ORDER BY btb.partition_sequence) as payment_ids,
        MIN(btb.created_at) as created_at,
        raw.docnomination,
        raw.docvaluedate,
        pb.payment_breakdown
      FROM bank_transaction_batches btb
      LEFT JOIN raw_union raw
        ON raw.raw_record_uuid::text = btb.raw_record_uuid::text
      LEFT JOIN payment_breakdown pb
        ON pb.batch_uuid = btb.batch_uuid
      GROUP BY btb.batch_uuid, raw.docnomination, raw.docvaluedate, pb.payment_breakdown
      ORDER BY MIN(btb.created_at) DESC
      LIMIT 200
    `)) as any[];

    const mapped = batches.map((batch) => ({
      batchUuid: batch.batch_uuid,
      batchId: formatBatchId(batch.batch_uuid),
      bankAccountUuid: batch.bank_account_uuid,
      rawRecordId1: batch.raw_record_id_1,
      rawRecordId2: batch.raw_record_id_2,
      rawRecordUuid: batch.raw_record_uuid,
      partitionCount: Number(batch.partition_count || 0),
      totalAmount: batch.total_partition_amount ? Number(batch.total_partition_amount) : 0,
      paymentIds: batch.payment_ids || [],
      paymentBreakdown: batch.payment_breakdown || [],
      createdAt: batch.created_at,
      docnomination: batch.docnomination || null,
      docvaluedate: batch.docvaluedate || null,
    }));

    return NextResponse.json(mapped);
  } catch (error) {
    console.error('Error fetching batches:', error);
    return NextResponse.json(
      { error: 'Failed to fetch batches' },
      { status: 500 }
    );
  }
}

/**
 * Saves an edited split in place: kept parts keep their uuid (and so their job distributions), a part
 * moved to another payment takes its distributions along, new parts are added, missing ones removed.
 */
async function updateBatch(batchUuid: string, rawRecordUuid: string, partitions: any[]): Promise<string> {
  return prisma.$transaction(async (tx) => {
    const stored = await tx.$queryRawUnsafe<any[]>(
      `SELECT b.uuid::text AS uuid, b.batch_id, b.bank_account_uuid::text AS bank_account_uuid, b.raw_record_id_1, b.raw_record_id_2,
              b.partition_amount::float8 AS partition_amount, b.nominal_amount::float8 AS nominal_amount,
              b.nominal_currency_uuid::text AS nominal_currency_uuid, b.payment_uuid
         FROM bank_transaction_batches b
        WHERE b.batch_uuid = $1::uuid AND b.raw_record_uuid::text = $2::text
        ORDER BY b.partition_sequence FOR UPDATE`,
      batchUuid,
      rawRecordUuid
    );
    if (stored.length === 0) throw new BatchEditError('stale', null);

    const dists = await tx.$queryRawUnsafe<any[]>(
      `SELECT batch_partition_uuid::text AS part, min(project_uuid::text) AS project_uuid,
              count(*)::int AS n, count(emission_uuid)::int AS emitted
         FROM payments_jobs WHERE batch_partition_uuid = ANY($1::uuid[]) GROUP BY 1`,
      stored.map((s) => s.uuid)
    );
    const distByPart = new Map(dists.map((d) => [d.part as string, d]));
    const targets = await tx.$queryRawUnsafe<any[]>(
      `SELECT p.record_uuid::text AS uuid, p.project_uuid::text AS project_uuid, f.is_income
         FROM payments p JOIN financial_codes f ON f.uuid = p.financial_code_uuid
        WHERE p.record_uuid::text = ANY($1::text[]) AND p.is_active = true`,
      partitions.map((p) => p.paymentUuid).filter(Boolean)
    );

    const plan = planBatchEdit(
      stored.map((s) => ({
        uuid: s.uuid,
        partitionAmount: s.partition_amount,
        nominalAmount: s.nominal_amount,
        nominalCurrencyUuid: s.nominal_currency_uuid,
        paymentUuid: s.payment_uuid,
        distributions: distByPart.get(s.uuid)?.n ?? 0,
        emitted: distByPart.get(s.uuid)?.emitted ?? 0,
      })),
      partitions.map((p) => ({
        uuid: p.uuid || null,
        partitionAmount: Math.abs(Number(p.partitionAmount)),
        nominalAmount: p.nominalAmount === null || p.nominalAmount === undefined ? null : Math.abs(Number(p.nominalAmount)),
        nominalCurrencyUuid: p.nominalCurrencyUuid || null,
        paymentUuid: p.paymentUuid || null,
      })),
      new Map(dists.map((d) => [d.part as string, d.project_uuid as string])),
      new Map(targets.map((t) => [t.uuid as string, { projectUuid: t.project_uuid, isIncome: Boolean(t.is_income) }]))
    );

    if (plan.removed.length > 0) {
      await tx.$executeRawUnsafe(`DELETE FROM bank_transaction_batches WHERE uuid = ANY($1::uuid[])`, plan.removed);
    }
    const head = stored[0];
    for (let index = 0; index < partitions.length; index++) {
      const partition = partitions[index];
      const { storedUuid, nominalAmount, moveDistributions } = plan.parts[index];
      const values = [
        Math.abs(Number(partition.partitionAmount)),
        index + 1,
        partition.paymentUuid || null,
        partition.paymentId || null,
        partition.counteragentUuid || null,
        partition.projectUuid || null,
        partition.financialCodeUuid || null,
        partition.nominalCurrencyUuid || null,
        nominalAmount,
        partition.partitionNote || null,
      ];
      if (storedUuid) {
        await tx.$executeRawUnsafe(
          `UPDATE bank_transaction_batches
              SET partition_amount = $1, partition_sequence = $2, payment_uuid = $3, payment_id = $4,
                  counteragent_uuid = $5::uuid, project_uuid = $6::uuid, financial_code_uuid = $7::uuid,
                  nominal_currency_uuid = $8::uuid, nominal_amount = $9, partition_note = $10
            WHERE uuid = $11::uuid`,
          ...values,
          storedUuid
        );
        if (moveDistributions) {
          await tx.$executeRawUnsafe(
            `UPDATE payments_jobs SET payment_uuid = $1, updated_at = NOW() WHERE batch_partition_uuid = $2::uuid`,
            partition.paymentUuid,
            storedUuid
          );
        }
      } else {
        await tx.$executeRawUnsafe(
          `INSERT INTO bank_transaction_batches (
             partition_amount, partition_sequence, payment_uuid, payment_id, counteragent_uuid, project_uuid,
             financial_code_uuid, nominal_currency_uuid, nominal_amount, partition_note,
             bank_account_uuid, raw_record_id_1, raw_record_id_2, raw_record_uuid, batch_id, batch_uuid
           ) VALUES ($1, $2, $3, $4, $5::uuid, $6::uuid, $7::uuid, $8::uuid, $9, $10,
                     $11::uuid, $12, $13, $14, $15, $16::uuid)`,
          ...values,
          head.bank_account_uuid,
          head.raw_record_id_1,
          head.raw_record_id_2,
          rawRecordUuid,
          head.batch_id,
          batchUuid
        );
      }
    }
    return head.batch_id as string;
  }, { timeout: 30000 });
}

export async function POST(request: Request) {
  try {
    const sourceTables = await getSourceTables();
    const body = await request.json();
    const { 
      bankAccountUuid, 
      rawRecordId1, 
      rawRecordId2, 
      rawRecordUuid,
      replaceBatchUuid,
      partitions 
    } = body;

    // Validation
    if (!bankAccountUuid || !rawRecordId1 || !rawRecordId2 || !rawRecordUuid || !partitions || partitions.length === 0) {
      return NextResponse.json(
        { error: 'Missing required fields' },
        { status: 400 }
      );
    }

    if (partitions.length < 2) {
      return NextResponse.json(
        { error: 'Batch must have at least 2 partitions' },
        { status: 400 }
      );
    }

    if (replaceBatchUuid) {
      const batchId = await updateBatch(replaceBatchUuid, rawRecordUuid, partitions);
      return NextResponse.json({ success: true, batchUuid: replaceBatchUuid, batchId });
    }

    // A transaction can be split only once
    {
      const existingBatches = await prisma.$queryRawUnsafe<Array<{ batch_id: string }>>(
        `SELECT DISTINCT batch_id FROM bank_transaction_batches WHERE raw_record_uuid::text = $1::text`,
        rawRecordUuid
      );

      if (existingBatches.length > 0) {
        return NextResponse.json(
          {
            error: 'Batch already exists for this transaction.',
            batchIds: existingBatches.map((row) => row.batch_id),
          },
          { status: 409 }
        );
      }
    }

    // Distributions of the whole transaction would belong to none of the parts
    const distributed = await prisma.payments_jobs.count({
      where: { raw_record_uuid: rawRecordUuid, batch_partition_uuid: null },
    });
    if (distributed > 0) throw new BatchEditError('transaction_distributed', null);

    // Generate batch UUID
    const batchUuidResult = await prisma.$queryRawUnsafe(`SELECT gen_random_uuid()::text as uuid`) as any[];
    const newBatchUuid = batchUuidResult[0].uuid;
    const batchId = formatBatchId(newBatchUuid);

    await prisma.$transaction(async (tx) => {
      // Insert partitions one-by-one with parameterized queries
      for (let index = 0; index < partitions.length; index++) {
        const partition = partitions[index];
        const safePartitionAmount = Math.abs(Number(partition.partitionAmount));
        const safeNominalAmount =
          partition.nominalAmount !== null && partition.nominalAmount !== undefined
            ? Math.abs(Number(partition.nominalAmount))
            : null;

        await tx.$executeRawUnsafe(
          `INSERT INTO bank_transaction_batches (
            bank_account_uuid, raw_record_id_1, raw_record_id_2, raw_record_uuid,
            batch_id, batch_uuid, partition_amount, partition_sequence,
            payment_uuid, payment_id, counteragent_uuid, project_uuid,
            financial_code_uuid, nominal_currency_uuid, nominal_amount, partition_note
          ) VALUES (
            $1::uuid, $2, $3, $4::uuid,
            $5, $6::uuid, $7, $8,
            $9::uuid, $10, $11::uuid, $12::uuid,
            $13::uuid, $14::uuid, $15, $16
          )`,
          bankAccountUuid,
          rawRecordId1,
          rawRecordId2,
          rawRecordUuid,
          batchId,
          newBatchUuid,
          safePartitionAmount,
          index + 1,
          partition.paymentUuid || null,
          partition.paymentId || null,
          partition.counteragentUuid || null,
          partition.projectUuid || null,
          partition.financialCodeUuid || null,
          partition.nominalCurrencyUuid || null,
          safeNominalAmount,
          partition.partitionNote || null
        );
      }

      await Promise.all(
        sourceTables.map((table) =>
          tx.$executeRawUnsafe(
            `UPDATE "${table}" SET payment_id = $1, parsing_lock = true, updated_at = NOW() WHERE raw_record_uuid::text = $2::text`,
            batchId,
            rawRecordUuid
          )
        )
      );
    }, { timeout: 30000 });

    return NextResponse.json({ 
      success: true, 
      batchUuid: newBatchUuid,
      batchId,
    });
  } catch (error: any) {
    if (error instanceof BatchEditError) {
      return NextResponse.json({ error: error.message, code: error.code, part: error.part }, { status: 409 });
    }
    console.error('Error creating batch:', error);
    return NextResponse.json(
      { error: error.message || 'Failed to create batch' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const sourceTables = await getSourceTables();
    const { searchParams } = new URL(request.url);
    const batchUuid = searchParams.get('batchUuid');
    const partitionUuid = searchParams.get('partitionUuid');
    const paymentId = searchParams.get('paymentId');
    const paymentUuid = searchParams.get('paymentUuid');
    const rawRecordUuid = searchParams.get('rawRecordUuid');

    const getAffectedRawRecordUuids = async (): Promise<string[]> => {
      if (batchUuid) {
        const rows = await prisma.$queryRawUnsafe<Array<{ raw_record_uuid: string | null }>>(
          `SELECT DISTINCT raw_record_uuid::text as raw_record_uuid FROM bank_transaction_batches WHERE batch_uuid = $1`,
          batchUuid
        );
        return rows.map((row) => row.raw_record_uuid).filter((value): value is string => Boolean(value));
      }

      if (partitionUuid) {
        const rows = await prisma.$queryRawUnsafe<Array<{ raw_record_uuid: string | null }>>(
          `SELECT DISTINCT raw_record_uuid::text as raw_record_uuid FROM bank_transaction_batches WHERE uuid = $1`,
          partitionUuid
        );
        return rows.map((row) => row.raw_record_uuid).filter((value): value is string => Boolean(value));
      }

      if (paymentId) {
        const rows = await prisma.$queryRawUnsafe<Array<{ raw_record_uuid: string | null }>>(
          `SELECT DISTINCT raw_record_uuid::text as raw_record_uuid
           FROM bank_transaction_batches
           WHERE payment_id = $1`,
          paymentId
        );
        return rows.map((row) => row.raw_record_uuid).filter((value): value is string => Boolean(value));
      }

      if (paymentUuid) {
        const rows = await prisma.$queryRawUnsafe<Array<{ raw_record_uuid: string | null }>>(
          `SELECT DISTINCT raw_record_uuid::text as raw_record_uuid
           FROM bank_transaction_batches
           WHERE payment_uuid = $1::uuid`,
          paymentUuid
        );
        return rows.map((row) => row.raw_record_uuid).filter((value): value is string => Boolean(value));
      }

      if (rawRecordUuid) {
        return [rawRecordUuid];
      }

      return [];
    };

    const getFallbackCounteragentMap = async (affectedRawRecordUuids: string[]) => {
      if (affectedRawRecordUuids.length === 0) return new Map<string, string>();

      const rows = await prisma.$queryRawUnsafe<
        Array<{ raw_record_uuid: string; counteragent_uuid: string | null }>
      >(
        `SELECT
           btb.raw_record_uuid::text as raw_record_uuid,
           COALESCE(MAX(btb.counteragent_uuid::text), MAX(p.counteragent_uuid::text)) as counteragent_uuid
         FROM bank_transaction_batches btb
         LEFT JOIN payments p ON p.record_uuid = btb.payment_uuid
         WHERE btb.raw_record_uuid::text = ANY($1::text[])
         GROUP BY btb.raw_record_uuid::text`,
        affectedRawRecordUuids
      );

      const map = new Map<string, string>();
      rows.forEach((row) => {
        if (row.raw_record_uuid && row.counteragent_uuid) {
          map.set(row.raw_record_uuid, row.counteragent_uuid);
        }
      });
      return map;
    };

    const cleanupRawBatchMarkers = async (
      affectedRawRecordUuids: string[],
      fallbackCounteragentByRawUuid: Map<string, string>
    ) => {
      for (const uuid of affectedRawRecordUuids) {
        const remaining = await prisma.$queryRawUnsafe<Array<{ cnt: bigint }>>(
          `SELECT COUNT(*)::bigint as cnt
           FROM bank_transaction_batches
           WHERE raw_record_uuid::text = $1::text`,
          uuid
        );
        const remainingCount = Number(remaining[0]?.cnt ?? 0n);
        if (remainingCount > 0) continue;

        const fallbackCounteragentUuid = fallbackCounteragentByRawUuid.get(uuid) ?? null;

        await Promise.all(
          sourceTables.map((table) =>
            fallbackCounteragentUuid
              ? prisma.$executeRawUnsafe(
                  `UPDATE "${table}"
                   SET payment_id = NULL,
                       parsing_lock = false,
                       counteragent_uuid = COALESCE(counteragent_uuid, $2::uuid),
                       updated_at = NOW()
                   WHERE raw_record_uuid::text = $1::text
                     AND payment_id ILIKE 'BTC_%'`,
                  uuid,
                  fallbackCounteragentUuid
                )
              : prisma.$executeRawUnsafe(
                  `UPDATE "${table}"
                   SET payment_id = NULL,
                       parsing_lock = false,
                       updated_at = NOW()
                   WHERE raw_record_uuid::text = $1::text
                     AND payment_id ILIKE 'BTC_%'`,
                  uuid
                )
          )
        );
      }
    };

    // Job distributions point at the parts, so a distributed part cannot be deleted: say which one.
    const target = batchUuid
      ? { column: 'batch_uuid', value: batchUuid }
      : partitionUuid
        ? { column: 'uuid', value: partitionUuid }
        : paymentId
          ? { column: 'payment_id', value: paymentId }
          : paymentUuid
            ? { column: 'payment_uuid', value: paymentUuid }
            : rawRecordUuid
              ? { column: 'raw_record_uuid', value: rawRecordUuid }
              : null;
    if (target) {
      const distributed = await prisma.$queryRawUnsafe<
        Array<{ part: number; distributions: number; emitted: number; projects: string | null }>
      >(
        `SELECT
           (SELECT COUNT(*)::int FROM bank_transaction_batches o
             WHERE o.batch_uuid = b.batch_uuid AND o.partition_sequence <= b.partition_sequence) AS part,
           COUNT(pj.uuid)::int AS distributions,
           COUNT(pj.emission_uuid)::int AS emitted,
           STRING_AGG(DISTINCT pr.project_name, '; ') AS projects
         FROM bank_transaction_batches b
         JOIN payments_jobs pj ON pj.batch_partition_uuid = b.uuid
         LEFT JOIN projects pr ON pr.project_uuid = pj.project_uuid
         WHERE b.${target.column}::text = $1::text
         GROUP BY b.uuid, b.batch_uuid, b.partition_sequence
         ORDER BY 1`,
        target.value
      );
      const refusal = batchDeleteRefusal(distributed);
      if (refusal) return NextResponse.json(refusal, { status: 409 });
    }

    const affectedRawRecordUuids = await getAffectedRawRecordUuids();
    const fallbackCounteragentByRawUuid = await getFallbackCounteragentMap(affectedRawRecordUuids);

    if (batchUuid) {
      // Delete entire batch
      await prisma.$executeRawUnsafe(
        `DELETE FROM bank_transaction_batches WHERE batch_uuid = $1::uuid`,
        batchUuid
      );
      await cleanupRawBatchMarkers(affectedRawRecordUuids, fallbackCounteragentByRawUuid);
      return NextResponse.json({ success: true });
    }
    
    if (partitionUuid) {
      // Delete single partition
      await prisma.$executeRawUnsafe(
        `DELETE FROM bank_transaction_batches WHERE uuid = $1::uuid`,
        partitionUuid
      );
      await cleanupRawBatchMarkers(affectedRawRecordUuids, fallbackCounteragentByRawUuid);
      return NextResponse.json({ success: true });
    }

    if (paymentId) {
      await prisma.$executeRaw`
        DELETE FROM bank_transaction_batches
        WHERE payment_id = ${paymentId}
      `;
      await cleanupRawBatchMarkers(affectedRawRecordUuids, fallbackCounteragentByRawUuid);
      return NextResponse.json({ success: true });
    }

    if (paymentUuid) {
      await prisma.$executeRaw`
        DELETE FROM bank_transaction_batches
        WHERE payment_uuid = ${paymentUuid}::uuid
      `;
      await cleanupRawBatchMarkers(affectedRawRecordUuids, fallbackCounteragentByRawUuid);
      return NextResponse.json({ success: true });
    }

    if (rawRecordUuid) {
      await prisma.$executeRaw`
        DELETE FROM bank_transaction_batches
        WHERE raw_record_uuid::text = ${rawRecordUuid}::text
      `;
      await cleanupRawBatchMarkers(affectedRawRecordUuids, fallbackCounteragentByRawUuid);
      return NextResponse.json({ success: true });
    }

    return NextResponse.json(
      { error: 'Missing batchUuid, partitionUuid, paymentId, paymentUuid, or rawRecordUuid' },
      { status: 400 }
    );
  } catch (error) {
    console.error('Error deleting batch:', error);
    return NextResponse.json(
      { error: 'Failed to delete batch' },
      { status: 500 }
    );
  }
}
