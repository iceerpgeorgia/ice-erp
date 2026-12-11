// One-off run of step 6 (same kind) over unbound waybill items without a suggestion whose waybill was
// activated on or after a date. Run (dry run first):
// node --env-file=.env.local node_modules/tsx/dist/cli.mjs scripts/run-kind-match-backfill.ts 2025-05-01 [limit] [--write]
import { prisma } from '@/lib/prisma';
import { runKindMatch } from '@/lib/waybills/llm-kind-match';

async function main() {
  const from = process.argv[2];
  const limit = Number(process.argv[3] || 5000);
  const write = process.argv.includes('--write');
  const started = Date.now();
  const result = await runKindMatch({ activatedFrom: from, limit, dryRun: !write, skipLabelling: true, parallel: 8 });
  const { picks, ...summary } = result;
  console.log(JSON.stringify({ ...summary, seconds: Math.round((Date.now() - started) / 1000) }));
  if (picks) for (const p of picks.slice(0, 40)) console.log(`${p.pick ? 'S' : '-'} ${p.confidence.toFixed(2)} ${p.goodsName} => ${p.pick ?? ''}`);
  await prisma.$disconnect();
}
main().catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
