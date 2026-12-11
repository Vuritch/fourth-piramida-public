import { cleanupOwnedUsers } from "../../test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const testDatabaseUrl = process.env["TEST_DATABASE_URL"];
const schemaName = testDatabaseUrl ? new URL(testDatabaseUrl).searchParams.get("schema") : null;
const isolatedSchema = schemaName !== null && /^fp_test_[A-Za-z0-9_]+$/.test(schemaName);

test("immutable Partner ledger keeps settlement directions and currencies separate", { skip: !isolatedSchema }, async () => {
  if (!testDatabaseUrl || !schemaName) throw new Error("An isolated TEST_DATABASE_URL is required.");
  process.env["DATABASE_URL"] = testDatabaseUrl;
  const { database } = await import("../../database.js");
  const { PartnerLedgerService, LedgerConflictError } = await import("./partner-ledger.service.js");
  const { ManualAdjustmentService, ManualAdjustmentConflictError } = await import("./manual-adjustment.service.js");
  const { ReportService } = await import("../reports/report.service.js");
  const ledger = new PartnerLedgerService();
  const adjustments = new ManualAdjustmentService();
  const suffix = randomUUID().replaceAll("-", "");
  let partnerId: string | undefined;
  let userId: string | undefined;
  const bookingIds: string[] = [];
  try {
    const partner = await database.partnerCompany.create({ data: { legalName: `Ledger ${suffix}`, status: "ACTIVE" } });
    partnerId = partner.id;
    const user = await database.user.create({ data: { name: "Ledger actor", email: `ledger-${suffix}@example.invalid`,
      role: "PLATFORM_ADMIN", emailVerified: true } });
    userId = user.id;
    for (let index = 0; index < 3; index += 1) {
      const booking = await database.booking.create({ data: { partnerCompanyId: partnerId,
        approvalStatus: "CONFIRMED", createdByUserId: userId, updatedByUserId: userId } });
      bookingIds.push(booking.id);
    }
    async function post(bookingId: string | null, type: "BOOKING_B2B_CHARGE" | "FP_COLLECTION_APPLIED_TO_B2B" |
      "PARTNER_CREDIT" | "PARTNER_PAYMENT" | "PARTNER_PAYOUT", signedAmount: string, currencyCode = "USD") {
      return ledger.append({ partnerCompanyId: partnerId!, currencyCode, signedAmount, type,
        sourceEntityType: bookingId ? "BOOKING" : "PARTNER_ACCOUNT", sourceEntityId: bookingId ?? partnerId!,
        bookingId, postedAt: new Date(), origin: "SYSTEM", createdByUserId: null,
        memo: null, idempotencyKey: `${type}:${bookingId ?? partnerId}:${signedAmount}` });
    }
    const charge = await post(bookingIds[0]!, "BOOKING_B2B_CHARGE", "100.00");
    assert.equal((await post(bookingIds[0]!, "BOOKING_B2B_CHARGE", "100.00")).id, charge.id);
    await assert.rejects(ledger.append({ partnerCompanyId: partnerId, currencyCode: "USD", signedAmount: "99.00",
      type: "BOOKING_B2B_CHARGE", sourceEntityType: "BOOKING", sourceEntityId: bookingIds[0]!,
      bookingId: bookingIds[0]!, postedAt: new Date(), origin: "SYSTEM", createdByUserId: null,
      memo: null, idempotencyKey: charge.idempotencyKey }), LedgerConflictError);
    await post(bookingIds[0]!, "FP_COLLECTION_APPLIED_TO_B2B", "-60.00");
    assert.equal(await ledger.balance(partnerId, "USD", bookingIds[0]), "40.00");
    const payment = await post(bookingIds[0]!, "PARTNER_PAYMENT", "-40.00");
    assert.equal(await ledger.balance(partnerId, "USD", bookingIds[0]), "0.00");
    const reversal = await ledger.reverse(payment.id, userId, "Incorrect payment reference", `reverse:${payment.id}`);
    assert.equal(reversal.signedAmount.toFixed(2), "40.00");
    assert.equal(await ledger.balance(partnerId, "USD", bookingIds[0]), "40.00");
    assert.equal((await ledger.reverse(payment.id, userId, "Incorrect payment reference", `reverse:${payment.id}`)).id, reversal.id);
    await assert.rejects(ledger.reverse(payment.id, userId, "Again", `another-reversal:${payment.id}`), LedgerConflictError);
    await assert.rejects(ledger.reverse(reversal.id, userId, "Reverse the reversal", `reverse-reversal:${payment.id}`), /cannot reverse another reversal/);
    await assert.rejects(database.ledgerEntry.create({ data: {
      partnerCompanyId: partnerId, currencyCode: "USD", signedAmount: "-40.00", type: "REVERSAL",
      sourceEntityType: "LEDGER_ENTRY", sourceEntityId: reversal.id, bookingId: bookingIds[0]!,
      postedAt: new Date(), origin: "PLATFORM_ADMIN", createdByUserId: userId,
      memo: "Attempt bypassing the service", reversalOfId: reversal.id, idempotencyKey: `raw-reverse-reversal:${payment.id}`,
    } }), /cannot reverse another reversal/);
    await assert.rejects(database.ledgerEntry.update({ where: { id: charge.id }, data: { memo: "Tampered" } }));
    await assert.rejects(database.ledgerEntry.delete({ where: { id: charge.id } }));
    await assert.rejects(database.$executeRawUnsafe(`TRUNCATE TABLE "${schemaName}"."ledger_entries"`));

    await post(bookingIds[1]!, "BOOKING_B2B_CHARGE", "100.00");
    await post(bookingIds[1]!, "FP_COLLECTION_APPLIED_TO_B2B", "-100.00");
    await post(bookingIds[1]!, "PARTNER_CREDIT", "-40.00");
    assert.equal(await ledger.balance(partnerId, "USD", bookingIds[1]), "-40.00");
    await post(bookingIds[1]!, "PARTNER_PAYOUT", "25.00");
    assert.equal(await ledger.balance(partnerId, "USD", bookingIds[1]), "-15.00");
    await post(bookingIds[2]!, "BOOKING_B2B_CHARGE", "10.00", "EUR");
    assert.deepEqual(await ledger.balances(partnerId), [
      { currencyCode: "EUR", signedBalance: "10.00" },
      { currencyCode: "USD", signedBalance: "25.00" },
    ]);
    const adjustmentId = randomUUID();
    const debit = await adjustments.record({ partnerCompanyId: partnerId, bookingId: null,
      currencyCode: "USD", direction: "DEBIT_PARTNER", amount: "10.00",
      reason: "Correct a documented account undercharge", requestId: adjustmentId, actorId: userId });
    assert.equal(debit.signedAmount.toFixed(2), "10.00");
    assert.equal((await adjustments.record({ partnerCompanyId: partnerId, bookingId: null,
      currencyCode: "USD", direction: "DEBIT_PARTNER", amount: "10.00",
      reason: "Correct a documented account undercharge", requestId: adjustmentId, actorId: userId })).id, debit.id);
    const credit = await adjustments.record({ partnerCompanyId: partnerId, bookingId: null,
      currencyCode: "USD", direction: "CREDIT_PARTNER", amount: "15.00",
      reason: "Credit for documented service issue", requestId: randomUUID(), actorId: userId });
    assert.equal(await ledger.balance(partnerId, "USD"), "20.00");
    await adjustments.reverse(credit.id, userId, "Credit applied to wrong account period");
    assert.equal(await ledger.balance(partnerId, "USD"), "35.00");
    const today = new Date().toISOString().slice(0, 10);
    const report = await new ReportService().summary({ from: today, to: today, partnerCompanyId: partnerId });
    assert.deepEqual(report.closingBalances, [
      { currencyCode: "EUR", signedBalance: "10.00" },
      { currencyCode: "USD", signedBalance: "35.00" },
    ]);
    assert.ok(report.ledgerActivity.some((row) => row.type === "REVERSAL" && row.currencyCode === "USD"));
    await assert.rejects(adjustments.reverse(charge.id, userId,
      "Cannot reverse normal booking charge here"), ManualAdjustmentConflictError);
  } finally {
    // Test-only cleanup removes this partner's entries without touching concurrent tests.
    if (partnerId) {
      await database.$executeRawUnsafe(`ALTER TABLE "${schemaName}"."ledger_entries" DISABLE TRIGGER "ledger_entries_immutable_guard"`);
      try { await database.ledgerEntry.deleteMany({ where: { partnerCompanyId: partnerId } }); }
      finally { await database.$executeRawUnsafe(`ALTER TABLE "${schemaName}"."ledger_entries" ENABLE TRIGGER "ledger_entries_immutable_guard"`); }
    }
    await database.booking.deleteMany({ where: { id: { in: bookingIds } } });
    if (userId) await cleanupOwnedUsers(database, "delete", { where: { id: userId } });
    if (partnerId) await database.partnerCompany.delete({ where: { id: partnerId } });
    await database.$disconnect();
  }
});
