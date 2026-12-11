import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";

const url = process.env["TEST_DATABASE_URL"];
const schema = url ? new URL(url).searchParams.get("schema") : null;
if (!url || !schema || !/^fp_test_[a-z0-9_]+$/.test(schema)) {
  throw new Error("Use an isolated TEST_DATABASE_URL with an fp_test_ schema.");
}
process.env["DATABASE_URL"] = url;
const partnerId = process.argv[process.argv.indexOf("--partner") + 1];
if (!partnerId || !/^[0-9a-f-]{36}$/i.test(partnerId)) throw new Error("Pass --partner UUID.");
const { database, databaseSchemaSql } = await import("../database.js");
const { PartnerPaymentTermsService, advanceDueProjection, projectionDues } =
  await import("../modules/finance/partner-payment-terms.service.js");
const service = new PartnerPaymentTermsService();
const now = new Date();
try {
  const entries = await database.ledgerEntry.count({ where: { partnerCompanyId: partnerId } });
  await service.dues(partnerId, now);
  const samples = [];
  for (let iteration = 0; iteration < 5; iteration++) {
    await database.ledgerEntry.create({ data: { partnerCompanyId: partnerId, currencyCode: "USD", signedAmount: "1.00",
      type: "MANUAL_ADJUSTMENT", origin: "PLATFORM_ADMIN", sourceEntityType: "BENCHMARK",
      sourceEntityId: randomUUID(), idempotencyKey: `benchmark:due-check:${randomUUID()}` } });
    const start = performance.now();
    await service.dues(partnerId, now);
    samples.push(performance.now() - start);
  }
  // Replay in bounded batches to check the stored incremental result against the immutable source.
  const terms = await database.partnerPaymentTermVersion.findMany({ where: { partnerCompanyId: partnerId },
    orderBy: [{ effectiveFrom: "asc" }, { id: "asc" }] });
  let projection: ReturnType<typeof advanceDueProjection> | null = null;
  let after: { createdAt: Date; id: string } | null = null;
  for (;;) {
    const boundary: { createdAt: Date; id: string } | null = after;
    const batch: { id: string; bookingId: string | null; currencyCode: string;
      signedAmount: { toFixed: (digits: number) => string }; createdAt: Date; postedAt: Date }[] = await database.ledgerEntry.findMany({ where: { partnerCompanyId: partnerId,
      ...(boundary ? { OR: [{ createdAt: { gt: boundary.createdAt } },
        { createdAt: boundary.createdAt, id: { gt: boundary.id } }] } : {}) },
      select: { id: true, bookingId: true, currencyCode: true, signedAmount: true, createdAt: true, postedAt: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 2000 });
    if (!batch.length) break;
    const lines = await database.partnerStatementLine.findMany({ where: { ledgerEntryId: { in: batch.map((row) => row.id) },
      statement: { partnerCompanyId: partnerId, issuedAt: { not: null }, status: { not: "VOIDED" } } },
      select: { ledgerEntryId: true, statement: { select: { issuedAt: true } } } });
    projection = advanceDueProjection(projection, batch.map((row) => ({ ...row, signedAmount: row.signedAmount.toFixed(2) })),
      terms, lines.flatMap((line) => line.statement.issuedAt ? [{ ledgerEntryId: line.ledgerEntryId,
        issuedAt: line.statement.issuedAt }] : []));
    const last = batch.at(-1)!;
    after = { createdAt: last.createdAt, id: last.id };
  }
  const cached = await service.dues(partnerId, now);
  const replayMatches = isDeepStrictEqual(cached, projectionDues(projection!, now));
  const balances = await database.ledgerEntry.groupBy({ by: ["currencyCode"], where: { partnerCompanyId: partnerId },
    _sum: { signedAmount: true } });
  const balanceMatches = balances.every((row) => cached.find((item) => item.currencyCode === row.currencyCode.trim())
    ?.signedBalance === row._sum.signedAmount?.toFixed(2));
  const plan = await database.$queryRawUnsafe(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
    SELECT l.id FROM ${databaseSchemaSql}.partner_due_pending_entries p
    JOIN ${databaseSchemaSql}.ledger_entries l ON l.id = p.ledger_entry_id
    WHERE p.partner_company_id = $1::uuid ORDER BY l.created_at, l.id LIMIT 2000`, partnerId);
  const result = { date: new Date().toISOString(), schema, partnerId, entriesBefore: entries,
    incrementalMs: samples, replayMatches, balanceMatches, plan };
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
  await mkdir(resolve(root, "docs/performance-results"), { recursive: true });
  const output = resolve(root, "docs/performance-results/due-incremental-check.json");
  await writeFile(output, JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ output, ...result, plan: undefined }, null, 2));
  if (!replayMatches || !balanceMatches) process.exitCode = 1;
} finally { await database.$disconnect(); }
