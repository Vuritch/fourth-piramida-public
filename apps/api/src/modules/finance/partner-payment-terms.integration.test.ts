import { cleanupOwnedUsers } from "../../test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const testUrl = process.env["TEST_DATABASE_URL"];
const schema = testUrl ? new URL(testUrl).searchParams.get("schema") : null;
const isolated = Boolean(schema && /^fp_test_[a-z0-9_]+$/.test(schema));

test("payment terms are versioned and due rows use posted ledger balances", { skip: !isolated }, async () => {
  if (!testUrl || !schema) throw new Error("An isolated TEST_DATABASE_URL is required.");
  process.env["DATABASE_URL"] = testUrl;
  const { database } = await import("../../database.js");
  const { PartnerPaymentTermsService } = await import("./partner-payment-terms.service.js");
  const service = new PartnerPaymentTermsService();
  const suffix = randomUUID().replaceAll("-", "");
  let partnerId: string | undefined;
  let userId: string | undefined;
  try {
    partnerId = (await database.partnerCompany.create({ data: {
      legalName: `Terms ${suffix}`, status: "ACTIVE" } })).id;
    userId = (await database.user.create({ data: { name: "Terms actor",
      email: `terms-${suffix}@example.invalid`, role: "PLATFORM_ADMIN", emailVerified: true } })).id;
    assert.equal((await service.current(partnerId)).current.mode, "DAYS_AFTER_COMPLETION");
    const first = await service.set(partnerId, "DAYS_AFTER_COMPLETION", 3, userId,
      "Three days after completion agreed");
    assert.equal(first.offsetDays, 3);
    assert.equal((await service.set(partnerId, "DAYS_AFTER_COMPLETION", 3, userId,
      "Repeated configuration request" )).id, first.id);
    const second = await service.set(partnerId, "WEEKLY", null, userId,
      "Move future postings to weekly terms");
    assert.notEqual(second.id, first.id);
    const current = await service.current(partnerId);
    assert.equal(current.current.mode, "WEEKLY");
    assert.equal(current.history.length, 2);
    await assert.rejects(service.set(partnerId, "WEEKLY", 5, userId,
      "Invalid offset for weekly terms"));
    await assert.rejects(service.set(partnerId, "DAYS_AFTER_COMPLETION", 0, userId,
      "Zero days offset must reject"));
    await assert.rejects(service.set(partnerId, "DAYS_AFTER_STATEMENT", 0, userId,
      "Zero days offset must reject"));
    await assert.rejects(database.partnerPaymentTermVersion.create({
      data: { partnerCompanyId: partnerId, mode: "DAYS_AFTER_STATEMENT", offsetDays: 0,
        reason: "Direct database insert bypass with zero offset", createdByUserId: userId }
    }), /partner_payment_term_versions_offset_check/);
    await assert.rejects(database.partnerPaymentTermVersion.update({ where: { id: first.id },
      data: { reason: "Changed after posting" } }));
    await database.ledgerEntry.create({ data: { partnerCompanyId: partnerId, currencyCode: "USD",
      signedAmount: "100.00", type: "MANUAL_ADJUSTMENT", sourceEntityType: "TEST",
      sourceEntityId: randomUUID(), bookingId: null, origin: "PLATFORM_ADMIN", createdByUserId: userId,
      idempotencyKey: `terms:${suffix}:charge` } });
    await database.ledgerEntry.create({ data: { partnerCompanyId: partnerId, currencyCode: "USD",
      signedAmount: "-40.00", type: "PARTNER_PAYMENT", sourceEntityType: "TEST",
      sourceEntityId: randomUUID(), bookingId: null, origin: "PLATFORM_ADMIN", createdByUserId: userId,
      idempotencyKey: `terms:${suffix}:payment` } });
    const dues = await service.dues(partnerId);
    assert.equal(dues.length, 1);
    assert.equal(dues[0]?.currencyCode, "USD");
    assert.equal(dues[0]?.signedBalance, "60.00");
    assert.equal(dues[0]?.items[0]?.remainingAmount, "60.00");
    const saved = await database.partnerDueState.findUniqueOrThrow({ where: { partnerCompanyId: partnerId } });
    assert.equal(saved.requiresRebuild, false);
    assert.ok(saved.projection);
    assert.equal(await database.partnerDuePendingEntry.count({ where: { partnerCompanyId: partnerId } }), 0);
    assert.deepEqual(await service.dues(partnerId), dues);
    await database.ledgerEntry.create({ data: { partnerCompanyId: partnerId, currencyCode: "USD",
      signedAmount: "-10.00", type: "PARTNER_PAYMENT", sourceEntityType: "TEST",
      sourceEntityId: randomUUID(), origin: "PLATFORM_ADMIN", idempotencyKey: `terms:${suffix}:incremental` } });
    assert.equal((await service.dues(partnerId))[0]?.signedBalance, "50.00");
    assert.equal(await database.partnerDuePendingEntry.count({ where: { partnerCompanyId: partnerId } }), 0);
    // A historical event inserted after a checkpoint must trigger a complete ordered replay.
    await database.ledgerEntry.create({ data: { partnerCompanyId: partnerId, currencyCode: "USD",
      signedAmount: "25.00", type: "MANUAL_ADJUSTMENT", sourceEntityType: "TEST",
      sourceEntityId: randomUUID(), origin: "PLATFORM_ADMIN", createdAt: new Date("2026-01-01T00:00:00Z"),
      idempotencyKey: `terms:${suffix}:late` } });
    assert.equal((await service.dues(partnerId))[0]?.signedBalance, "75.00");
    const refreshed = await database.partnerDueState.findUniqueOrThrow({ where: { partnerCompanyId: partnerId } });
    assert.equal(refreshed.cachedRevision, refreshed.revision);

    // Real upgrade test: a seeded version 1 dues payload with stale fabricated balance
    // must be rejected by the cache-hit predicate and recalculated to true ledger balance.
    const now = new Date();
    const asOfDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    await database.partnerDueState.update({
      where: { partnerCompanyId: partnerId },
      data: {
        payload: [{ currencyCode: "USD", signedBalance: "123.45", amountDue: "123.45", overdueAmount: "0.00", dueSoonAmount: "0.00", unbilledAmount: "0.00", oldestDueDate: null, items: [] }],
        projection: { accounts: [], lastCreatedAt: null, lastId: null }, // Notice: version 1 has no version property
        requiresRebuild: false,
        cachedRevision: refreshed.revision,
        asOfDay,
      },
    });
    const upgradedDues = await service.dues(partnerId, now);
    assert.equal(upgradedDues[0]?.signedBalance, "75.00");
    const upgradedState = await database.partnerDueState.findUniqueOrThrow({ where: { partnerCompanyId: partnerId } });
    assert.equal((upgradedState.projection as { version?: number })?.version, 2);
  } finally {
    await database.$executeRawUnsafe(`ALTER TABLE "${schema}"."ledger_entries" DISABLE TRIGGER "ledger_entries_immutable_guard"`);
    await database.$executeRawUnsafe(`ALTER TABLE "${schema}"."partner_payment_term_versions" DISABLE TRIGGER "partner_payment_term_versions_immutable_guard"`);
    try {
      if (partnerId) {
        await database.ledgerEntry.deleteMany({ where: { partnerCompanyId: partnerId } });
        await database.partnerPaymentTermVersion.deleteMany({ where: { partnerCompanyId: partnerId } });
      }
    } finally {
      await database.$executeRawUnsafe(`ALTER TABLE "${schema}"."partner_payment_term_versions" ENABLE TRIGGER "partner_payment_term_versions_immutable_guard"`);
      await database.$executeRawUnsafe(`ALTER TABLE "${schema}"."ledger_entries" ENABLE TRIGGER "ledger_entries_immutable_guard"`);
    }
    if (userId) await cleanupOwnedUsers(database, "delete", { where: { id: userId } });
    if (partnerId) await database.partnerCompany.delete({ where: { id: partnerId } });
    await database.$disconnect();
  }
});
