import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const testUrl = process.env["TEST_DATABASE_URL"];
const schema = testUrl ? new URL(testUrl).searchParams.get("schema") : null;
const isolated = Boolean(schema && /^fp_test_[a-z0-9_]+$/.test(schema));

test("tour end completes operations independently and finance remains postable exactly once",
  { skip: !isolated }, async () => {
    if (!testUrl || !schema) throw new Error("An isolated TEST_DATABASE_URL is required.");
    process.env["DATABASE_URL"] = testUrl;
    const { database } = await import("../../database.js");
    const { BookingOperationalCompletionService } = await import("./booking-operational-completion.service.js");
    const { BookingLifecycleService } = await import("./booking-lifecycle.service.js");
    const { BookingCompletionService } = await import("../finance/booking-completion.service.js");
    const { CustomerCollectionService } = await import("../finance/customer-collection.service.js");
    const { BookingExceptionService } = await import("./booking-exception.service.js");
    const { balance } = await import("../wallet/wallet-core.js");
    const suffix = randomUUID().replaceAll("-", "");
    const partner = await database.partnerCompany.create({ data: { legalName: `Auto complete ${suffix}`, status: "ACTIVE" } });
    const actor = await database.user.create({ data: { name: "Completion admin", email: `end-${suffix}@example.invalid`, role: "PLATFORM_ADMIN" } });
    const methodCode = `END_${suffix.toUpperCase()}`;
    await database.paymentMethod.create({ data: { code: methodCode, name: "Completion cash",
      isActive: true, forCustomerCollection: true, createdByUserId: actor.id } });
    const ids: string[] = [];
    const completion = new BookingCompletionService();
    const operations = new BookingOperationalCompletionService();
    const lifecycle = new BookingLifecycleService();
    const customer = new CustomerCollectionService();
    const exceptions = new BookingExceptionService();
    const end = new Date(Date.now() - 60000);
    const start = new Date(end.getTime() - 150 * 60000);
    async function booking(overrides: { serviceEndsAt?: Date | null; exceptionStatus?: "CANCELLED";
      approvalStatus?: "SUBMITTED"; financialPostedAt?: Date; businessRulesVersion?: number;
      readinessStatus?: "READY"; roomNumber?: string | null; customerCollectionMode?: "FOURTH_PIRAMIDA" } = {}) {
      const row = await database.booking.create({ data: { partnerCompanyId: partner.id,
        approvalStatus: "CONFIRMED", serviceDate: new Date(start.toISOString().slice(0, 10)),
        serviceStartsAt: start, serviceEndsAt: end, adultCount: 2,
        customerCollectionMode: "PARTNER", customerCurrencyCode: "USD", customerSellingAmount: "140.00", expectedFpCollectionAmount: null,
        settlementCurrencyCode: "USD", pickupHotelName: "Completion test hotel", createdByUserId: actor.id, updatedByUserId: actor.id, ...overrides } });
      ids.push(row.id);
      await database.bookingCommercialSnapshot.create({ data: { bookingId: row.id,
        baseUsdAmount: "100.00", addonUsdAmount: "0.00", discountUsdAmount: "0.00", finalUsdAmount: "100.00",
        settlementCurrencyCode: "USD", settlementAmount: "100.00", unitsPerUsd: "1.00000000",
        details: { exceptionPolicy: { serviceStartsAt: start.toISOString(), rules: [
          { kind: "CANCELLATION", minimumHoursBeforeService: 0, chargeKind: "FULL", chargeValue: "0.00" },
          { kind: "NO_SHOW", minimumHoursBeforeService: 0, chargeKind: "FULL", chargeValue: "0.00" },
        ] } }, confirmedByUserId: actor.id } });
      return row;
    }
    try {
      const row = await booking();
      await customer.record({ requestId: randomUUID(), bookingId: row.id, scopePartnerCompanyId: null,
        collector: "PARTNER", kind: "PAYMENT", amount: "160.00", currencyCode: "USD",
        methodCode, occurredAt: new Date(), reference: null, note: "Collected directly by the Partner", actorId: actor.id });
      const fpCollected = await booking({ customerCollectionMode: "FOURTH_PIRAMIDA" });
      await customer.record({ requestId: randomUUID(), bookingId: fpCollected.id, scopePartnerCompanyId: null,
        collector: "FOURTH_PIRAMIDA", kind: "PAYMENT", amount: "160.00", currencyCode: "USD",
        methodCode, occurredAt: new Date(), reference: null, note: "Collected by Fourth Piramida", actorId: actor.id });
      const future = await booking({ serviceEndsAt: new Date(Date.now() + 86400000) });
      const legacy = await booking({ serviceEndsAt: null });
      const cancelled = await booking({ exceptionStatus: "CANCELLED", financialPostedAt: end });
      const submitted = await booking({ approvalStatus: "SUBMITTED" });
      const pending = await booking();
      const missing = await booking({ businessRulesVersion: 2, readinessStatus: "READY", roomNumber: null });
      const modernReady = await booking({ businessRulesVersion: 2, roomNumber: "404" });
      const modernNoShow = await booking({ businessRulesVersion: 2, roomNumber: "405" });
      // Legacy no-show records remain readable and decidable; new no-show creation is retired.
      const pendingCase = await database.bookingExceptionCase.create({data:{bookingId:pending.id,kind:"NO_SHOW",status:"PENDING",requestedById:actor.id,requestNote:"Historical no-show request awaiting an admin decision",proposedAmount:"100.00",currencyCode:"USD",policySnapshot:{}}});
      const modernNoShowCase = await database.bookingExceptionCase.create({data:{bookingId:modernNoShow.id,kind:"NO_SHOW",status:"PENDING",requestedById:actor.id,requestNote:"Historical non-attendance report",proposedAmount:"100.00",currencyCode:"USD",policySnapshot:{}}});
      assert.equal((await operations.run(new Date(end.getTime() - 1))).completed, 0);
      const results = await Promise.all([operations.run(end), operations.run(end)]);
      assert.equal(results.reduce((sum, result) => sum + result.completed, 0), 4);
      const completed = await database.booking.findUniqueOrThrow({ where: { id: row.id } });
      assert.equal(completed.completionStatus, "COMPLETED");
      assert.equal(completed.operationalCompletedAt!.toISOString(), end.toISOString());
      assert.notEqual(completed.financialPostedAt, null);
      assert.equal(await database.ledgerEntry.count({ where: { bookingId: row.id } }), 1);
      assert.equal(await database.administrativeAuditEvent.count({ where: { entityId: row.id, action: "OPERATIONALLY_COMPLETED" } }), 1);
      const fpCompleted = await database.booking.findUniqueOrThrow({ where: { id: fpCollected.id } });
      assert.equal(fpCompleted.completionStatus, "COMPLETED");
      assert.notEqual(fpCompleted.financialPostedAt, null);
      const fpEntries = await database.ledgerEntry.findMany({ where: { bookingId: fpCollected.id } });
      assert.equal(fpEntries.length, 4);
      assert.deepEqual(Object.fromEntries(fpEntries.map(entry => [entry.type, entry.signedAmount.toFixed(2)])), {
        BOOKING_B2B_CHARGE: "100.00",
        FP_COLLECTION_APPLIED_TO_B2B: "-100.00",
        PARTNER_CREDIT: "-60.00",
        FINANCE_TO_WALLET: "60.00",
      });
      assert.equal((await balance(database, partner.id)).total, 6000n);
      assert.equal(await database.bookingFinancialReview.count({ where: { bookingId: fpCollected.id, status: "PENDING" } }), 0);
      assert.equal((await operations.run(end)).completed, 0);
      for (const untouched of [future, legacy, cancelled, submitted, pending, modernNoShow]) {
        assert.equal((await database.booking.findUniqueOrThrow({ where: { id: untouched.id } })).completionStatus, "NOT_READY");
      }
      assert.equal((await database.booking.findUniqueOrThrow({ where: { id: modernReady.id } })).completionStatus, "COMPLETED");
      const completedMissing = await database.booking.findUniqueOrThrow({ where: { id: missing.id } });
      assert.equal(completedMissing.completionStatus, "COMPLETED");
      assert.equal(completedMissing.readinessStatus, "NOT_READY");
      assert.ok(Array.isArray(completedMissing.missingRequirements) && completedMissing.missingRequirements.length > 0);
      assert.ok(await database.notification.count({ where: { title: "Tour completed with missing details", deepLink: { contains: missing.id } } }) >= 1);
      assert.equal((await completion.markReady(missing.id, actor.id)).completionStatus, "COMPLETED");
      await assert.rejects(completion.markReady(future.id, actor.id), /tour must finish/);
      await assert.rejects(completion.markReady(pending.id, actor.id), /Exceptional bookings/);
      await assert.rejects(completion.complete(pending.id, actor.id), /Prepare this confirmed booking/);
      const pendingVersion = (await database.booking.findUniqueOrThrow({ where: { id: pending.id }, select: { version: true } })).version;
      assert.equal((await exceptions.decide(pending.id, actor.id, "REJECT",
        "The operational team confirmed that the guests attended", null, undefined, { caseId: pendingCase.id, expectedVersion: pendingVersion })).status, "REJECTED");
      assert.equal((await operations.run(end)).completed, 1);
      assert.equal((await database.booking.findUniqueOrThrow({ where: { id: pending.id } })).completionStatus, "COMPLETED");
      const modernVersion = (await database.booking.findUniqueOrThrow({ where: { id: modernNoShow.id }, select: { version: true } })).version;
      await exceptions.decide(modernNoShow.id, actor.id, "WAIVE", "Admin confirms no show and waives its fee", null, undefined, { caseId: modernNoShowCase.id, expectedVersion: modernVersion });
      assert.equal((await database.booking.findUniqueOrThrow({ where: { id: modernNoShow.id } })).exceptionStatus, "NO_SHOW");
      assert.equal((await operations.run(end)).completed, 0);
      assert.notEqual((await database.booking.findUniqueOrThrow({ where: { id: modernNoShow.id } })).completionStatus, "COMPLETED");
      assert.equal((await completion.complete(fpCollected.id, actor.id)).status, "COMPLETED");
      assert.equal(await database.ledgerEntry.count({ where: { bookingId: fpCollected.id } }), 4);
      assert.equal((await balance(database, partner.id)).total, 6000n);
      await assert.rejects(database.booking.update({ where: { id: row.id }, data: { financialPostedAt: null } }));
      const adminRows = await lifecycle.list(null);
      const partnerRows = await lifecycle.list(partner.id);
      assert.equal(adminRows.find((item) => item.id === row.id)!.financeStatus, "POSTED");
      assert.equal(adminRows.find((item) => item.id === fpCollected.id)!.financeStatus, "POSTED");
      assert.equal(adminRows.find((item) => item.id === pending.id)!.financeStatus, "POSTED");
      assert.equal("financeStatus" in partnerRows.find((item) => item.id === row.id)!, false);
      assert.equal((await lifecycle.summary(partner.id)).completed, 5);
    } finally {
      // The harness drops this suite's owned schema, including immutable journal fixtures.
      await database.$disconnect();
    }
  });
