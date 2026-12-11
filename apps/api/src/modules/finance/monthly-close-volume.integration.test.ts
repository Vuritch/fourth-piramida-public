import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

test("monthly close batches 5001 unpaid sources and validates one atomic settlement", async () => {
  assert.match(new URL(process.env["TEST_DATABASE_URL"]!).searchParams.get("schema") ?? "", /^fp_test_/);
  const { database: db } = await import("../../database.js");
  const { requestMetrics } = await import("../../request-metrics.js");
  const { closePartnerFinanceMonth } = await import("./monthly-finance.service.js");
  const { balance } = await import("../wallet/wallet-core.js");
  const p = await db.partnerCompany.create({ data: { legalName: "Fictional large unpaid monthly bill", status: "ACTIVE" } });
  const actor = await db.user.create({ data: { name: "Fictional volume owner", email: `volume-${randomUUID()}@example.invalid`, role: "PLATFORM_ADMIN" } });
  await db.settlementCurrency.upsert({ where: { code: "USD" }, create: { code: "USD", displayName: "USD", isEnabled: true }, update: { isEnabled: true } });
  try {
    for (let offset = 0; offset < 5001; offset += 500) await db.ledgerEntry.createMany({ data: Array.from({ length: Math.min(500, 5001 - offset) }, () => ({
      partnerCompanyId: p.id, currencyCode: "USD", signedAmount: "0.01", type: "MANUAL_ADJUSTMENT", origin: "PLATFORM_ADMIN", createdByUserId: actor.id,
      sourceEntityType: "VOLUME_REGRESSION", sourceEntityId: randomUUID(), postedAt: new Date("2097-10-15T12:00:00Z"), idempotencyKey: randomUUID(),
    })) });
    const metrics = { dbOperations: 0, dbOperationMs: 0, dbSlowOperations: 0 }, started = performance.now();
    const result = await requestMetrics.run(metrics, () => closePartnerFinanceMonth(p.id, "2097-10", "USD", new Date("2097-11-01T12:00:00Z")));
    const elapsedMs = Math.round(performance.now() - started);
    assert.equal(result.amount, "50.01"); assert.ok(metrics.dbOperations < 200, `Expected bounded batch operations, got ${metrics.dbOperations}`);
    assert.ok(elapsedMs < 60000, `Monthly close exceeded generous regression budget: ${elapsedMs}ms`);
    assert.equal((await balance(db, p.id)).total, -5001n);
    assert.equal(await db.ledgerEntry.count({ where: { partnerCompanyId: p.id, type: "MONTHLY_WALLET_TRANSFER" } }), 5001);
    assert.equal(await db.monthlyFinanceSource.count({ where: { settlementId: result.id! } }), 5001);
    assert.equal(await db.monthlyFinanceValidationWork.count(), 0);
    assert.equal((await closePartnerFinanceMonth(p.id, "2097-10", "USD", new Date("2097-11-01T12:00:00Z"))).existing, true);
    console.log(JSON.stringify({ openSources: 5001, elapsedMs, dbOperations: metrics.dbOperations }));
  } finally { await db.$disconnect(); }
});
