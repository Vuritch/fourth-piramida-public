import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { before, after, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

let database: typeof import("../../database.js").database;
let repair: typeof import("./ledger-projection-repair.js").repairLedgerProjection;
let rebuild: typeof import("./ledger-projection.service.js").rebuildLedgerProjection;
let fixture: typeof import("../../scripts/showcase-finance-fixture.js").withShowcaseFinanceFixture;
let actorId: string, partnerId: string, otherPartnerId: string;
const reason = "Repair disposable test summaries from their authoritative ledger entries.";
const savedAcknowledgement = process.env["ALLOW_LOCAL_SAMPLE_SEED"];
before(async () => {
  const schema = new URL(process.env["TEST_DATABASE_URL"]!).searchParams.get("schema")!;
  assert.match(schema, /^fp_test_[a-z0-9_]+$/);
  ({ database } = await import("../../database.js"));
  ({ repairLedgerProjection: repair } = await import("./ledger-projection-repair.js"));
  ({ rebuildLedgerProjection: rebuild } = await import("./ledger-projection.service.js"));
  ({ withShowcaseFinanceFixture: fixture } = await import("../../scripts/showcase-finance-fixture.js"));
  process.env["ALLOW_LOCAL_SAMPLE_SEED"] = "true";
  actorId = (await database.user.create({ data: { name: "Projection fixture admin", email: `${randomUUID()}@example.invalid`, role: "PLATFORM_ADMIN" } })).id;
  partnerId = (await database.partnerCompany.create({ data: { legalName: `Projection ${randomUUID()}` } })).id;
  otherPartnerId = (await database.partnerCompany.create({ data: { legalName: `Projection other ${randomUUID()}` } })).id;
});
after(async () => {
  if (savedAcknowledgement === undefined) delete process.env["ALLOW_LOCAL_SAMPLE_SEED"]; else process.env["ALLOW_LOCAL_SAMPLE_SEED"] = savedAcknowledgement;
  await database?.$disconnect();
});
function entry(amount: string, date: string, partner = partnerId, currency = "USD") {
  return { partnerCompanyId: partner, currencyCode: currency, type: "MANUAL_ADJUSTMENT" as const, signedAmount: amount,
    postedAt: new Date(date), sourceEntityType: "PARTNER_ACCOUNT", sourceEntityId: partner, origin: "PLATFORM_ADMIN" as const,
    createdByUserId: actorId, idempotencyKey: `projection-fixture:${randomUUID()}` };
}
const ledger = () => database.ledgerEntry.findMany({ orderBy: { id: "asc" } });

test("repair fixes missing, orphan and incorrect groups; preserves zero totals, UTC days, currencies, partners and ledger history", async () => {
  await database.ledgerEntry.create({ data: entry("12.34", "2026-10-28T00:30:00+02:00") });
  await database.ledgerEntry.create({ data: entry("-12.34", "2026-10-27T23:30:00Z") });
  await database.ledgerEntry.create({ data: entry("20.00", "2026-10-28T01:00:00Z", partnerId, "EUR") });
  await database.ledgerEntry.create({ data: entry("1.11", "2026-10-28T01:00:00Z", otherPartnerId) });
  await database.ledgerDailyTotal.updateMany({ where: { partnerCompanyId: partnerId, currencyCode: "USD" }, data: { signedAmount: "7.00", movementCount: 99n } });
  await database.ledgerDailyTotal.deleteMany({ where: { partnerCompanyId: partnerId, currencyCode: "EUR" } });
  await database.ledgerDailyTotal.create({ data: { partnerCompanyId: partnerId, postedDay: new Date("2026-10-26"), currencyCode: "USD", type: "MANUAL_ADJUSTMENT", signedAmount: "4.00", movementCount: 1n } });
  const before = await ledger();
  await database.operationalJobState.upsert({ where: { name: "financial_integrity" }, create: { name: "financial_integrity", status: "FAILED", startedAt: new Date(), consecutiveFailures: 927 }, update: { status: "FAILED", consecutiveFailures: 927 } });
  const repaired = await repair(reason) as {
    projection: { before: number; after: number; removed: number; upserted: number };
    verification: {
      projectionMismatches: number;
      statementMismatches: number;
      unbalancedOperations: number;
      overReservedWallets: number;
      unpostedCompletedTours: number;
      duplicateTopUpReferences: number;
    };
  };
  assert.deepEqual(repaired.projection, { before: 3, after: 0, upserted: 2, removed: 1 });
  assert.deepEqual(repaired.verification, {
    projectionMismatches: 0,
    statementMismatches: 0,
    unbalancedOperations: 0,
    overReservedWallets: 0,
    unpostedCompletedTours: 0,
    duplicateTopUpReferences: 0,
  });
  assert.deepEqual(await ledger(), before);
  const zero = await database.ledgerDailyTotal.findFirstOrThrow({ where: { partnerCompanyId: partnerId, currencyCode: "USD" } });
  assert.equal(zero.postedDay.toISOString().slice(0, 10), "2026-10-27"); assert.equal(zero.signedAmount.toFixed(2), "0.00"); assert.equal(zero.movementCount, 2n);
  const monitor = await database.operationalJobState.findUniqueOrThrow({ where: { name: "financial_integrity" } });
  assert.equal(monitor.status, "COMPLETED"); assert.equal(monitor.consecutiveFailures, 0); assert.equal(monitor.lastError, null);
  assert.equal(await database.administrativeAuditEvent.count({ where: { action: "LEDGER_PROJECTION_REBUILT" } }), 1);
  const second = await repair(reason) as typeof repaired;
  assert.deepEqual(second.projection, { before: 0, after: 0, upserted: 0, removed: 0 });
  assert.equal(await database.administrativeAuditEvent.count({ where: { action: "LEDGER_PROJECTION_REBUILT" } }), 1);
});

test("ordinary postings continue to update the repaired projection through enabled triggers", async () => {
  await database.ledgerEntry.create({ data: entry("2.22", "2026-10-28T02:00:00Z", otherPartnerId) });
  const total = await database.ledgerDailyTotal.findFirstOrThrow({ where: { partnerCompanyId: otherPartnerId } });
  assert.equal(total.signedAmount.toFixed(2), "3.33"); assert.equal(total.movementCount, 2n);
});

test("a rebuild rolls back atomically when its surrounding transaction fails", async () => {
  await database.ledgerDailyTotal.updateMany({ where: { partnerCompanyId: otherPartnerId }, data: { signedAmount: "99.00" } });
  await assert.rejects(database.$transaction(async tx => { await rebuild(tx); throw new Error("fixture failure after rebuild"); }), /fixture failure/);
  assert.equal((await database.ledgerDailyTotal.findFirstOrThrow({ where: { partnerCompanyId: otherPartnerId } })).signedAmount.toFixed(2), "99.00");
  await repair(reason);
});

test("fixture replacement rebuilds deleted and newly imported entries on the same transaction", async () => {
  const imported = await fixture(async tx => {
    await tx.ledgerEntry.deleteMany({ where: { partnerCompanyId: otherPartnerId } });
    return tx.ledgerEntry.create({ data: entry("6.66", "2026-10-29T01:00:00Z", otherPartnerId) });
  });
  const totals = await database.ledgerDailyTotal.findMany({ where: { partnerCompanyId: otherPartnerId } });
  assert.equal(totals.length, 1); assert.equal(totals[0]!.signedAmount.toFixed(2), "6.66"); assert.equal(totals[0]!.movementCount, 1n);
  assert.equal(totals[0]!.postedDay.toISOString().slice(0, 10), "2026-10-29");
  await assert.rejects(database.ledgerEntry.update({ where: { id: imported.id }, data: { signedAmount: "0.00" } }));
});

test("failed fixture writes roll back, restore trigger behavior and preserve the original ledger", async () => {
  const before = await ledger();
  await assert.rejects(fixture(async tx => {
    await tx.ledgerEntry.deleteMany({ where: { partnerCompanyId: otherPartnerId } });
    await tx.ledgerEntry.create({ data: entry("9.99", "2026-10-30T01:00:00Z", otherPartnerId) });
    throw new Error("fixture import failed");
  }), /fixture import failed/);
  assert.deepEqual(await ledger(), before);
  const setting = await database.$queryRawUnsafe<{ role: string }[]>("SELECT current_setting('session_replication_role') AS role");
  assert.equal(setting[0]!.role, "origin");
  await assert.rejects(database.ledgerEntry.delete({ where: { id: before[0]!.id } }));
});

test("a concurrent posting waits for the fixture rebuild and is counted exactly once", async () => {
  let entered!: () => void, release!: () => void;
  const inside = new Promise<void>(resolve => { entered = resolve; }), hold = new Promise<void>(resolve => { release = resolve; });
  const importing = fixture(async tx => { await tx.ledgerEntry.create({ data: entry("1.00", "2026-10-29T02:00:00Z", otherPartnerId) }); entered(); await hold; });
  await inside;
  let finished = false;
  const posting = database.ledgerEntry.create({ data: entry("2.00", "2026-10-29T03:00:00Z", otherPartnerId) }).then(() => { finished = true; });
  try { await delay(150); assert.equal(finished, false); } finally { release(); }
  await Promise.all([importing, posting]);
  const total = await database.ledgerDailyTotal.findFirstOrThrow({ where: { partnerCompanyId: otherPartnerId } });
  assert.equal(total.signedAmount.toFixed(2), "9.66"); assert.equal(total.movementCount, 3n);
});

test("repair respects the existing integrity-job lock and requires a meaningful reason", async () => {
  await assert.rejects(repair("short"), /repair reason/);
  const { runExclusiveDatabaseJob } = await import("@fourth-piramida/database");
  const { env } = await import("../../env.js");
  let entered!: () => void, release!: () => void;
  const inside = new Promise<void>(resolve => { entered = resolve; }), hold = new Promise<void>(resolve => { release = resolve; });
  const monitor = runExclusiveDatabaseJob(env.DATABASE_URL, 5, async () => { entered(); await hold; });
  await inside;
  try { await assert.rejects(repair(reason), /already running/); } finally { release(); await monitor; }
});

test("repair preserves issued statements and cannot clear an unrelated statement integrity failure", async () => {
  const statement = await fixture(tx => tx.partnerStatement.create({ data: {
    partnerCompanyId: otherPartnerId, currencyCode: "USD", periodStart: new Date("2026-10-01"), periodEnd: new Date("2026-10-31"),
    openingBalance: "10.00", closingBalance: "999.00", status: "CLOSED", issuedAt: new Date(), preparedByUserId: actorId,
  } }));
  const entries = await ledger();
  await database.operationalJobState.update({ where: { name: "financial_integrity" }, data: { status: "FAILED", consecutiveFailures: 9 } });
  await assert.rejects(repair(reason), { name: "FinancialIntegrityError" });
  const monitor = await database.operationalJobState.findUniqueOrThrow({ where: { name: "financial_integrity" } });
  assert.equal(monitor.status, "FAILED"); assert.equal(monitor.consecutiveFailures, 9);
  assert.deepEqual(await database.partnerStatement.findUniqueOrThrow({ where: { id: statement.id } }), statement);
  assert.deepEqual(await ledger(), entries);
});
