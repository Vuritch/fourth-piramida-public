import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env["TEST_DATABASE_URL"];
test("Booking pages stay bounded with a large company ledger and compare currencies separately", { skip: !url || !/^fp_test_/.test(new URL(url).searchParams.get("schema") ?? "") }, async () => {
  process.env["DATABASE_URL"] = url!;
  const { database: db } = await import("../../database.js");
  const { BookingLifecycleService } = await import("./booking-lifecycle.service.js");
  try {
    const actor = await db.user.create({ data: { name: "Volume verification owner", email: `${randomUUID()}@example.invalid`, role: "PLATFORM_ADMIN" } });
    const debtor = await db.partnerCompany.create({ data: { legalName: "Large ledger company", status: "ACTIVE" } });
    const settled = await db.partnerCompany.create({ data: { legalName: "Settled company", status: "ACTIVE" } });
    for (const code of ["USD", "EUR"]) await db.settlementCurrency.upsert({ where: { code }, create: { code, displayName: code, isEnabled: true }, update: {} });
    await db.booking.createMany({ data: Array.from({ length: 20 }, (_, i) => ({ partnerCompanyId: i === 19 ? settled.id : debtor.id,
      approvalStatus: "CONFIRMED" as const, completionStatus: "COMPLETED" as const,
      adultCount: 2, serviceDate: new Date("2026-01-01"), serviceStartsAt: new Date("2026-01-01T07:00:00Z"), serviceEndsAt: new Date("2026-01-01T10:00:00Z"),
      createdByUserId: actor.id, updatedByUserId: actor.id })) });
    await db.ledgerEntry.createMany({ data: Array.from({ length: 1000 }, (_, i) => ({ partnerCompanyId: debtor.id,
      currencyCode: i % 2 ? "EUR" : "USD", signedAmount: i % 2 ? "-1.00" : "1.00", type: "MANUAL_ADJUSTMENT" as const,
      origin: "PLATFORM_ADMIN" as const, createdByUserId: actor.id, sourceEntityType: "VOLUME_TEST", sourceEntityId: randomUUID(), idempotencyKey: randomUUID() })) });
    const result = await new BookingLifecycleService().unifiedPage(null, null, 25, {}, true, actor.id, false);
    assert.equal(result.submitted.length, 20);
    assert.ok(Buffer.byteLength(JSON.stringify(result)) < 100000, "The page must not grow with the company's complete ledger history.");
    assert.ok(result.partners.every(p => !("ledgerEntries" in p)));
    assert.equal(result.partners.length, 2, "A company summary must appear only once per page.");
    const beforeBytes = Buffer.byteLength(JSON.stringify(result));
    await db.ledgerEntry.createMany({ data: Array.from({ length: 9000 }, (_, i) => ({ partnerCompanyId: debtor.id,
      currencyCode: i % 2 ? "EUR" : "USD", signedAmount: i % 2 ? "-1.00" : "1.00", type: "MANUAL_ADJUSTMENT" as const,
      origin: "PLATFORM_ADMIN" as const, createdByUserId: actor.id, sourceEntityType: "VOLUME_TEST", sourceEntityId: randomUUID(), idempotencyKey: randomUUID() })) });
    const grown = await new BookingLifecycleService().unifiedPage(null, null, 25, {}, true, actor.id, false);
    const afterBytes = Buffer.byteLength(JSON.stringify(grown));
    assert.ok(Math.abs(afterBytes - beforeBytes) < 1024, "Ten times more history must not enlarge a fixed booking page.");
    assert.ok(result.submitted.filter(b => b.partnerCompanyId === debtor.id).every(b => !b.isPartnerSettled), "An EUR credit must not hide USD debt.");
    assert.ok(result.submitted.find(b => b.partnerCompanyId === settled.id)?.isPartnerSettled);
    const currencyBookings = result.submitted.filter(row => row.partnerCompanyId === debtor.id).slice(0, 3);
    const method = await db.paymentMethod.create({ data: { code: randomUUID(), name: "Volume cash" } });
    for (const row of currencyBookings) await db.booking.update({ where: { id: row.id }, data: { customerCurrencyCode: "USD", settlementCurrencyCode: row.id === currencyBookings[1]!.id ? "USD" : "EUR", expectedFpCollectionAmount: "100.00" } });
    const record = async (bookingId: string, amount: string, currencyCode: string) => db.bookingCustomerCollection.create({ data: { bookingId, collector: "FOURTH_PIRAMIDA", kind: amount.startsWith("-") ? "REFUND" : "PAYMENT", signedAmount: amount, currencyCode, methodCode: method.code, occurredAt: new Date(), recordedByUserId: actor.id } });
    await record(currencyBookings[0]!.id, "100.00", "USD"); await record(currencyBookings[0]!.id, "-100.00", "USD");
    const converted = await record(currencyBookings[1]!.id, "10.00", "EUR");
    await db.bookingCustomerCollectionConversion.create({ data: { collectionId: converted.id, sourceSignedAmount: "10.00", sourceCurrencyCode: "EUR", settlementSignedAmount: "12.00", settlementCurrencyCode: "USD", unitsPerSource: "1.20000000", reason: "Frozen test conversion", approvedByUserId: actor.id } });
    await record(currencyBookings[2]!.id, "20.00", "EUR");
    const collectionPage = await new BookingLifecycleService().unifiedPage(null, null, 25, {}, true, actor.id, false);
    assert.equal(collectionPage.submitted.find(row => row.id === currencyBookings[0]!.id)?.actualCollectedAmount, "0.00");
    assert.equal(collectionPage.submitted.find(row => row.id === currencyBookings[1]!.id)?.actualCollectedAmount, "12.00");
    assert.equal(collectionPage.submitted.find(row => row.id === currencyBookings[2]!.id)?.actualCollectedAmount, null);
    assert.equal(collectionPage.submitted.find(row => row.id === currencyBookings[2]!.id)?.actualCollectionUnconverted, true);
    const role = await db.accessRole.create({ data: { workspace: "PLATFORM", name: "Assigned bookings without Finance", permissions: ["bookings.view"], bookingScope: "ASSIGNED" } });
    const staff = await db.user.create({ data: { name: "Scoped booking reader", email: `${randomUUID()}@example.invalid`, role: "PLATFORM_STAFF", emailVerified: true, accessRoleId: role.id } });
    const booking = result.submitted.find(b => b.partnerCompanyId === settled.id)!;
    await db.bookingStaffAssignment.create({ data: { bookingId: booking.id, userId: staff.id, assignedByUserId: actor.id } });
    const { resolveAccess } = await import("../access/access.service.js");
    const { requestAccess } = await import("../../access-context.js");
    const access = await resolveAccess(staff.id); assert.ok(access);
    const scoped = await requestAccess.run(access, () => new BookingLifecycleService().unifiedPage(null, null, 25, {}, false, staff.id, false));
    assert.equal(scoped.submitted.length, 1);
    assert.equal(scoped.submitted[0]?.isPartnerSettled, false, "Booking-only staff must not learn the company's Finance status.");
    assert.ok(scoped.partners.every(p => !("ledgerEntries" in p)));
    assert.ok(!("actualCollectedAmount" in scoped.submitted[0]!));
    assert.ok(!("pendingCollectionRequest" in scoped.submitted[0]!));
    assert.ok(!("financeStatus" in scoped.submitted[0]!));
    console.log(JSON.stringify({ finding: "F1", ledgerRows: 10000, bookings: 20, companySummaries: result.partners.length, beforeBytes, afterBytes }));
  } finally { await db.$disconnect(); }
});
