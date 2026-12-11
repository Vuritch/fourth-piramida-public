import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

test("statement reconciliation preserves frozen history and is immutable, admin-only and idempotent", async () => {
  const schema = new URL(process.env["TEST_DATABASE_URL"]!).searchParams.get("schema")!;
  assert.match(schema, /^fp_test_[a-z0-9_]+$/);
  const { database } = await import("../../database.js");
  const { PartnerStatementService } = await import("./partner-statement.service.js");
  const { checkFinancialIntegrity } = await import("../../operational-jobs.js");
  const service = new PartnerStatementService();
  const partner = await database.partnerCompany.create({ data: { legalName: `Reconcile ${randomUUID()}`, status: "ACTIVE" } });
  const admin = await database.user.create({ data: { name: "Reconciliation admin", email: `${randomUUID()}@example.invalid`, role: "PLATFORM_ADMIN" } });
  const outsider = await database.user.create({ data: { name: "Partner", email: `${randomUUID()}@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: partner.id } });
  try {
    const entry = await database.ledgerEntry.create({ data: { partnerCompanyId: partner.id, currencyCode: "USD",
      type: "MANUAL_ADJUSTMENT", signedAmount: "12.50", sourceEntityType: "PARTNER_ACCOUNT", sourceEntityId: partner.id,
      createdByUserId: admin.id, origin: "PLATFORM_ADMIN", idempotencyKey: `reconcile:${randomUUID()}` } });
    const start = new Date(Date.now() - 86400000), end = new Date(Date.now() + 86400000);
    const legacy = await database.partnerStatement.create({ data: { partnerCompanyId: partner.id, currencyCode: "USD",
      periodStart: start, periodEnd: end, openingBalance: "100.00", closingBalance: "999.00", preparedByUserId: admin.id,
      lines: { create: { ledgerEntryId: entry.id, signedAmount: entry.signedAmount, type: entry.type, postedAt: entry.postedAt } } } });
    // Reproduce a pre-guard legacy record in this disposable schema only. No production correction bypasses a guard.
    await database.$executeRawUnsafe(`ALTER TABLE "${schema}".partner_statements DISABLE TRIGGER partner_statement_issuance_guard`);
    try { await database.partnerStatement.update({ where: { id: legacy.id }, data: { status: "AWAITING_PARTNER_REVIEW", issuedAt: new Date() } }); }
    finally { await database.$executeRawUnsafe(`ALTER TABLE "${schema}".partner_statements ENABLE TRIGGER partner_statement_issuance_guard`); }
    await service.transition(legacy.id, partner.id, "ACCEPT", outsider.id, null);
    const original = await service.detail(legacy.id, null);
    const ledgerCount = await database.ledgerEntry.count({ where: { partnerCompanyId: partner.id } });
    await assert.rejects(checkFinancialIntegrity(), { name: "FinancialIntegrityError" });
    await assert.rejects(service.reconcile(legacy.id, outsider.id, "Reviewed original frozen lines"), /Only an admin/);
    await assert.rejects(service.reconcile(legacy.id, admin.id, "short"), /clear note/);
    const invalid = { statementId: legacy.id, actorId: admin.id, originalOpeningBalance: "100.00", originalClosingBalance: "999.00",
      frozenLinesTotal: "12.50", frozenLineCount: 1, correctedClosingBalance: "0.00", reason: "Reviewed original frozen lines" };
    await assert.rejects(database.partnerStatementReconciliation.create({ data: invalid }));
    await assert.rejects(database.partnerStatementReconciliation.create({ data: { ...invalid, correctedClosingBalance: "112.50", actorId: outsider.id } }));
    await Promise.all([service.reconcile(legacy.id, admin.id, invalid.reason), service.reconcile(legacy.id, admin.id, invalid.reason)]);
    const corrected = await service.detail(legacy.id, partner.id);
    assert.equal(corrected.reconciliation?.correctedClosingBalance.toFixed(2), "112.50");
    assert.equal(corrected.reconciliation?.originalClosingBalance.toFixed(2), "999.00");
    assert.equal(corrected.closingBalance.toFixed(2), "999.00");
    assert.equal(corrected.openingBalance.toFixed(2), "100.00");
    assert.equal(corrected.status, "CLOSED");
    assert.deepEqual(corrected.lines, original.lines);
    assert.equal(await database.ledgerEntry.count({ where: { partnerCompanyId: partner.id } }), ledgerCount);
    assert.equal(corrected.events.filter((event) => event.action === "RECONCILE").length, 1);
    assert.equal(await database.administrativeAuditEvent.count({ where: { entityId: legacy.id, action: "STATEMENT_BALANCE_RECONCILED" } }), 1);
    await assert.rejects(database.partnerStatementReconciliation.update({ where: { statementId: legacy.id }, data: { reason: "Changed explanation" } }));
    await assert.rejects(database.partnerStatementReconciliation.delete({ where: { statementId: legacy.id } }));
    await assert.rejects(database.partnerStatementLine.create({ data: { statementId: legacy.id, ledgerEntryId: entry.id,
      signedAmount: "1.00", type: entry.type, postedAt: entry.postedAt } }));
    assert.deepEqual(await checkFinancialIntegrity(), {
      projectionMismatches: 0,
      statementMismatches: 0,
      unbalancedOperations: 0,
      overReservedWallets: 0,
      unpostedCompletedTours: 0,
      duplicateTopUpReferences: 0,
    });
  } finally { await database.$disconnect(); }
});
