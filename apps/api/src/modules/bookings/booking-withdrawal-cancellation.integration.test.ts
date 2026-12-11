import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";

const url = process.env["TEST_DATABASE_URL"];
const isolated = Boolean(url && /^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema") ?? ""));

test("Phase 5: pre-confirmation withdrawal, partial cancellation with Expected FP Collection revision, immutable collections", { skip: !isolated }, async () => {
  process.env["DATABASE_URL"] = url!;
  const { database } = await import("../../database.js");
  const { BookingLifecycleService } = await import("./booking-lifecycle.service.js");
  const { BookingExceptionService } = await import("./booking-exception.service.js");
  const { BookingCapacityService } = await import("./booking-capacity.service.js");

  const tag = `P5_${randomUUID().replaceAll("-", "").toUpperCase().slice(0, 10)}`;
  const partner = await database.partnerCompany.create({ data: { legalName: `${tag} Partner`, status: "ACTIVE" } });
  const admin = await database.user.create({ data: { name: "P5 Admin", email: `${tag}-admin@example.invalid`, role: "PLATFORM_ADMIN" } });
  const operator = await database.user.create({ data: { name: "P5 Operator", email: `${tag}-op@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: partner.id } });
  const category = await database.productCategory.create({ data: { name: tag, code: tag } });

  const product = await database.product.create({
    data: {
      code: tag,
      name: `${tag} Desert Safari`,
      categoryId: category.id,
      serviceLocation: "Hurghada",
      bookingUnit: "PER_PERSON",
      durationMinutes: 240,
      status: "PUBLISHED",
      guideLanguageMode: "NONE",
      availabilityPolicy: { create: { serviceMode: "DATE_ONLY", timeZone: "Africa/Cairo", localStartTime: "08:00", capacityMode: "UNLIMITED" } },
      operatingSeasons: { create: { startDate: new Date(Date.now() - 86400000), endDate: null, weekdays: [0, 1, 2, 3, 4, 5, 6] } },
      basePrices: { create: [
        { chargeUnit: "ADULT", amount: "100.00", createdByUserId: admin.id },
        { chargeUnit: "CHILD", amount: "50.00", createdByUserId: admin.id },
        { chargeUnit: "INFANT", amount: "20.00", createdByUserId: admin.id },
      ] },
      exceptionRules: { create: {
        kind: "CANCELLATION",
        minimumHoursBeforeService: 0,
        chargeKind: "NONE",
        chargeValue: "0.00",
      } },
    },
  });

  try {
  const lifecycle = new BookingLifecycleService();
  const exceptions = new BookingExceptionService();
  const capacity = new BookingCapacityService();

  const serviceDate = new Date(Date.now() + 5 * 86400000);

  // 1. Pre-confirmation withdrawal of a SUBMITTED booking
  const submittedBooking = await database.booking.create({
    data: {
      partnerCompanyId: partner.id,
      productId: product.id,
      officialReference: `${tag}-SUB-01`,
      serviceDate,
      departureLocalTime: "08:00",
      adultCount: 2,
      childCount: 1,
      infantCount: 0,
      leadGuestName: "Submitted Traveler",
      approvalStatus: "SUBMITTED",
      businessRulesVersion: 2,
      createdByUserId: operator.id,
      updatedByUserId: operator.id,
    },
  });

  await database.capacityReservation.create({
    data: {
      bookingId: submittedBooking.id,
      productId: product.id,
      serviceDate,
      departureLocalTime: "08:00",
      status: "HELD",
      capacityMode: "UNLIMITED",
      units: 1,
    },
  });
  const hold = await database.capacityReservation.findUniqueOrThrow({ where: { bookingId: submittedBooking.id } });
  assert.equal(hold.status, "HELD");

  const withdrawnResult = await lifecycle.withdraw(submittedBooking.id, operator.id, "Partner requested withdrawal before review", partner.id);
  assert.equal(withdrawnResult.approvalStatus, "WITHDRAWN");

  const releasedHold = await database.capacityReservation.findUniqueOrThrow({ where: { bookingId: submittedBooking.id } });
  assert.equal(releasedHold.status, "RELEASED");

  // No financial charge
  const ledgerCount = await database.ledgerEntry.count({ where: { bookingId: submittedBooking.id } });
  assert.equal(ledgerCount, 0);

  // Audit and lifecycle events
  const lifecycleEvent = await database.bookingLifecycleEvent.findFirstOrThrow({
    where: { bookingId: submittedBooking.id, toStatus: "WITHDRAWN" },
  });
  assert.equal(lifecycleEvent.fromStatus, "SUBMITTED");
  assert.equal(lifecycleEvent.actorId, operator.id);
  assert.match(lifecycleEvent.reason ?? "", /withdrawal/);

  const auditEvent = await database.administrativeAuditEvent.findFirstOrThrow({
    where: { entityId: submittedBooking.id, action: "BOOKING_WITHDRAWN" },
  });
  assert.equal(auditEvent.partnerCompanyId, partner.id);

  // Admin notification sent
  const adminNotices = await database.notification.findMany({
    where: { recipientUserId: admin.id, title: "Booking withdrawn by Partner" },
  });
  assert.ok(adminNotices.length >= 1);

  // 2. Withdrawal of a DRAFT booking
  const draftBooking = await database.booking.create({
    data: {
      partnerCompanyId: partner.id,
      productId: product.id,
      serviceDate,
      departureLocalTime: "08:00",
      adultCount: 1,
      childCount: 0,
      infantCount: 0,
      approvalStatus: "DRAFT",
      businessRulesVersion: 2,
      createdByUserId: operator.id,
      updatedByUserId: operator.id,
    },
  });

  const draftWithdrawn = await lifecycle.withdraw(draftBooking.id, admin.id, "No longer needed", null);
  assert.equal(draftWithdrawn.approvalStatus, "WITHDRAWN");
  assert.equal(await database.notification.count({ where: { recipientUserId: operator.id, title: "Booking withdrawn by Platform Admin", deepLink: { contains: draftBooking.id } } }), 1);
  assert.equal(await database.notification.count({ where: { recipientUserId: admin.id, title: "Booking withdrawn by Platform Admin", deepLink: { contains: draftBooking.id } } }), 0);

  // 3. Confirm a booking with Expected FP Collection
  const confirmedBooking = await database.booking.create({
    data: {
      partnerCompanyId: partner.id,
      productId: product.id,
      officialReference: `${tag}-CNF-01`,
      serviceDate,
      departureLocalTime: "08:00",
      adultCount: 2,
      childCount: 1,
      infantCount: 0,
      leadGuestName: "Confirmed Traveler",
      pickupHotelName: "Cancellation fixture hotel",
      approvalStatus: "SUBMITTED",
      businessRulesVersion: 2,
      createdByUserId: operator.id,
      updatedByUserId: operator.id,
      customerCollectionMode: "FOURTH_PIRAMIDA",
      customerCurrencyCode: "USD",
      settlementCurrencyCode: "USD",
      expectedFpCollectionAmount: "300.00",
    },
  });

  await database.capacityReservation.create({
    data: {
      bookingId: confirmedBooking.id,
      productId: product.id,
      serviceDate,
      departureLocalTime: "08:00",
      status: "HELD",
      capacityMode: "UNLIMITED",
      units: 1,
    },
  });
  await lifecycle.confirm(confirmedBooking.id, admin.id);

  const confirmedAfter = await database.booking.findUniqueOrThrow({ where: { id: confirmedBooking.id } });
  assert.equal(confirmedAfter.approvalStatus, "CONFIRMED");

  // Withdrawal is forbidden once confirmed
  await assert.rejects(
    lifecycle.withdraw(confirmedBooking.id, operator.id, "Trying to withdraw confirmed booking", partner.id),
    /pre-confirmation/,
  );

  // Add historical customer collection
  const paymentMethod = await database.paymentMethod.create({
    data: {
      code: tag,
      name: `${tag} Cash`,
      isActive: true,
      forCustomerCollection: true,
      forPartnerPayment: false,
      forPartnerPayout: false,
      requiresReference: false,
      requiresReceipt: false,
      createdByUserId: admin.id,
    },
  });

  const historicalCollection = await database.bookingCustomerCollection.create({
    data: {
      bookingId: confirmedBooking.id,
      collector: "FOURTH_PIRAMIDA",
      kind: "PAYMENT",
      signedAmount: "100.00",
      currencyCode: "USD",
      methodCode: paymentMethod.code,
      occurredAt: new Date(),
      recordedByUserId: admin.id,
    },
  });

  // 4. Cancellation preview for 1 Adult
  // Original: 2 Adults @ 100 + 1 Child @ 50 = 250 USD
  // Remaining: 1 Adult @ 100 + 1 Child @ 50 = 150 USD
  // Expected FP Collection: 300.00 -> Proportional: (300 * 150) / 250 = 180.00
  const preview = await exceptions.preview(confirmedBooking.id, partner.id, "CANCELLATION", new Date(), {
    adultCount: 1,
    childCount: 0,
    infantCount: 0,
  }, { travelerOrdinals: [0], expectedVersion: confirmedAfter.version });

  assert.ok(preview.collectionRevision, "Expected collectionRevision in preview");
  assert.equal(preview.collectionRevision?.previousExpectedFpCollection, "300.00");
  assert.equal(preview.collectionRevision?.suggestedRevisedAmount, "180.00");
  assert.equal(preview.collectionRevision?.currency, "USD");
  assert.ok(preview.collectionRevision?.calculationBasis.includes("Proportional"));

  // 5. Submit partial cancellation with custom revised collection: "175.00"
  const cancelResult = await exceptions.request(
    confirmedBooking.id,
    partner.id,
    "CANCELLATION",
    operator.id,
    "One adult traveler cannot attend",
    { adultCount: 1, childCount: 0, infantCount: 0 },
    new Date(),
    "175.00",
    { travelerOrdinals: [0], expectedVersion: confirmedAfter.version },
  );

  assert.equal(cancelResult.status, "APPLIED"); // Automatically free since >24h

  // Verify updated booking passenger counts & Expected FP Collection
  const updatedBooking = await database.booking.findUniqueOrThrow({ where: { id: confirmedBooking.id } });
  assert.equal(updatedBooking.adultCount, 1);
  assert.equal(updatedBooking.childCount, 1);
  assert.equal(updatedBooking.expectedFpCollectionAmount?.toFixed(2), "175.00");

  // Verify audit event
  const collectionAuditEvent = await database.administrativeAuditEvent.findFirstOrThrow({
    where: { entityId: confirmedBooking.id, action: "CANCELLATION_COLLECTION_REVISED" },
  });
  const auditDetails = JSON.parse(collectionAuditEvent.detail ?? "{}");
  assert.equal(auditDetails.previous, "300.00");
  assert.equal(auditDetails.suggested, "180.00");
  assert.equal(auditDetails.finalConfirmed, "175.00");
  assert.equal(auditDetails.currency, "USD");

  // 6. Verify historical collection was never rewritten or modified
  const currentCollection = await database.bookingCustomerCollection.findUniqueOrThrow({
    where: { id: historicalCollection.id },
  });
  assert.equal(currentCollection.signedAmount.toFixed(2), "100.00");
  assert.equal(currentCollection.currencyCode, "USD");
  } finally {
    await database.product.update({ where: { id: product.id }, data: { status: "UNPUBLISHED" } });
    await database.$disconnect();
  }
});
