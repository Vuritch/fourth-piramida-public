import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

test("read-only integrity verification detects a projection without authoritative ledger events", async () => {
  assert.match(new URL(process.env["TEST_DATABASE_URL"]!).searchParams.get("schema") ?? "", /^fp_test_[a-z0-9_]+$/);
  const { database } = await import("./database.js");
  const { checkFinancialIntegrity } = await import("./operational-jobs.js");
  const partner = await database.partnerCompany.create({ data: { legalName: `Integrity ${randomUUID()}` } });
  try {
    await database.ledgerDailyTotal.create({ data: { partnerCompanyId: partner.id, postedDay: new Date("2026-09-30"),
      currencyCode: "USD", type: "MANUAL_ADJUSTMENT", signedAmount: "1.00", movementCount: 1n } });
    await assert.rejects(checkFinancialIntegrity(), { name: "FinancialIntegrityError" });
    assert.equal(await database.ledgerEntry.count({ where: { partnerCompanyId: partner.id } }), 0);
    await database.ledgerDailyTotal.deleteMany({ where: { partnerCompanyId: partner.id } });
    assert.deepEqual(await checkFinancialIntegrity(), {
      projectionMismatches: 0,
      statementMismatches: 0,
      unbalancedOperations: 0,
      overReservedWallets: 0,
      unpostedCompletedTours: 0,
      duplicateTopUpReferences: 0,
    });
  } finally {
    await database.ledgerDailyTotal.deleteMany({ where: { partnerCompanyId: partner.id } });
    await database.partnerCompany.delete({ where: { id: partner.id } }); await database.$disconnect();
  }
});
