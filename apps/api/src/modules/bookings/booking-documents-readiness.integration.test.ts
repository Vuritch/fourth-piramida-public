import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";

const url = process.env["TEST_DATABASE_URL"];
const isolated = Boolean(url && /^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema") ?? ""));

test("passenger document slots, age levels, waivers, 12-hour warnings and tour time slot cancellation", { skip: !isolated }, async () => {
  process.env["DATABASE_URL"] = url!;
  const { database } = await import("../../database.js");
  const { BookingLifecycleService } = await import("./booking-lifecycle.service.js");
  const { BookingExceptionService } = await import("./booking-exception.service.js");
  const { BookingRequirementsService } = await import("./booking-requirements.service.js");
  const { BookingDocumentService } = await import("./booking-document.service.js");
  const { createBookingDocumentStorage } = await import("./booking-document-storage.js");
  const { ProductDocumentRequirementService } = await import("../catalog/product-document-requirements.service.js");
  const { getAllPassengerSlots } = await import("./booking-passengers.js");

  const tag = `DOCS_${randomUUID().replaceAll("-", "").toUpperCase().slice(0, 10)}`;
  const partner = await database.partnerCompany.create({ data: { legalName: `${tag} Partner`, status: "ACTIVE" } });
  const admin = await database.user.create({ data: { name: "Docs Admin", email: `${tag}-admin@example.invalid`, role: "PLATFORM_ADMIN" } });
  const operator = await database.user.create({ data: { name: "Docs Operator", email: `${tag}-op@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: partner.id } });
  const category = await database.productCategory.create({ data: { name: tag, code: tag } });

  const product = await database.product.create({
    data: {
      code: tag,
      name: `${tag} Tour`,
      categoryId: category.id,
      serviceLocation: "Hurghada",
      bookingUnit: "PER_PERSON",
      durationMinutes: 180,
      status: "DRAFT",
      guideLanguageMode: "NONE",
      availabilityPolicy: { create: { serviceMode: "DATE_ONLY", timeZone: "Africa/Cairo", localStartTime: "09:00", capacityMode: "UNLIMITED" } },
      operatingSeasons: { create: { startDate: new Date(Date.now() - 86400000), endDate: null, weekdays: [0, 1, 2, 3, 4, 5, 6] } },
      basePrices: { create: [
        { chargeUnit: "ADULT", amount: "100.00", createdByUserId: admin.id },
        { chargeUnit: "CHILD", amount: "50.00", createdByUserId: admin.id },
        { chargeUnit: "INFANT", amount: "20.00", createdByUserId: admin.id },
      ] },
      exceptionRules: { create: {
        kind: "CANCELLATION",
        minimumHoursBeforeService: 0,
        chargeKind: "FIXED_USD",
        chargeValue: "30.00",
        adultFeeUsd: "30.00",
        childFeeUsd: "15.00",
        infantFeeUsd: "0.00",
      } },
    },
  });

  try {
  const docRequirementService = new ProductDocumentRequirementService();
  await docRequirementService.replace(product.id, [
    {
      code: "PASSPORT",
      title: "Passport Photo Page",
      scope: "PASSENGER",
      isRequired: true,
      adultRequirement: "REQUIRED",
      childRequirement: "REQUIRED",
      infantRequirement: "NOT_REQUIRED",
      allowMultiple: false,
      allowedMimeTypes: ["application/pdf", "image/jpeg", "image/png"],
      maxSizeBytes: 5 * 1048576,
      visibility: "PARTNER_AND_PLATFORM",
      isActive: true,
      sortOrder: 1,
    },
    {
      code: "PARENT_CONSENT",
      title: "Minor Consent Form",
      scope: "PASSENGER",
      isRequired: true,
      adultRequirement: "NOT_REQUIRED",
      childRequirement: "REQUIRED",
      infantRequirement: "OPTIONAL",
      allowMultiple: false,
      allowedMimeTypes: ["application/pdf"],
      maxSizeBytes: 5 * 1048576,
      visibility: "PARTNER_AND_PLATFORM",
      isActive: true,
      sortOrder: 2,
    },
  ]);

  await database.product.update({ where: { id: product.id }, data: { status: "PUBLISHED" } });

  // 1. Verify semantic slots helper
  const slots = getAllPassengerSlots(2, 1, 1, [
    { ordinal: 0, name: "Alice" },
    { ordinal: 2, name: "Charlie" },
  ]);
  assert.equal(slots.length, 4);
  assert.equal(slots[0]!.type, "ADULT");
  assert.equal(slots[0]!.label, "Adult 1 (Alice)");
  assert.equal(slots[1]!.type, "ADULT");
  assert.equal(slots[1]!.label, "Adult 2");
  assert.equal(slots[2]!.type, "CHILD");
  assert.equal(slots[2]!.label, "Child 1 (Charlie)");
  assert.equal(slots[3]!.type, "INFANT");
  assert.equal(slots[3]!.label, "Infant 1");

  const lifecycle = new BookingLifecycleService();
  const exceptions = new BookingExceptionService();
  const requirements = new BookingRequirementsService();
  const docService = new BookingDocumentService(createBookingDocumentStorage());

  const serviceDate = new Date(new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10));

  // 2. Create draft booking with missing hotel and room number
  const draft = await database.booking.create({
    data: {
      productId: product.id,
      partnerCompanyId: partner.id,
      serviceDate,
      adultCount: 2,
      childCount: 1,
      infantCount: 1,
      passengers: [{ ordinal: 0, name: "Alice" }, { ordinal: 2, name: "Charlie" }],
      businessRulesVersion: 2,
      approvalStatus: "SUBMITTED",
      pickupHotelName: null,
      roomNumber: null,
      customerCurrencyCode: "USD",
      expectedFpCollectionAmount: "0.00",
      settlementCurrencyCode: "USD",
      requestedCapacityUnits: 1,
      createdByUserId: operator.id,
      updatedByUserId: operator.id,
      capacityReservation: { create: { productId: product.id, serviceDate, capacityMode: "UNLIMITED", units: 4, status: "HELD" } },
    },
  });

  // Check missing required documents on draft before confirmation
  const draftMissingDocs = await docService.missingRequired(draft.id, partner.id);
  // PASSPORT: required for Adult 0, Adult 1, Child 2. Infant 3 NOT required.
  // PARENT_CONSENT: required for Child 2. Adult and Infant NOT required.
  assert.equal(draftMissingDocs.length, 4);
  assert.ok(draftMissingDocs.some((d) => d.code === "PASSPORT" && d.passengerOrdinal === 0));
  assert.ok(draftMissingDocs.some((d) => d.code === "PASSPORT" && d.passengerOrdinal === 1));
  assert.ok(draftMissingDocs.some((d) => d.code === "PASSPORT" && d.passengerOrdinal === 2));
  assert.ok(draftMissingDocs.some((d) => d.code === "PARENT_CONSENT" && d.passengerOrdinal === 2));
  assert.ok(!draftMissingDocs.some((d) => d.passengerOrdinal === 3)); // Infant not required

  // Confirmation requires a hotel. A later missing value remains a waivable requirement.
  await database.booking.update({ where: { id: draft.id }, data: { pickupHotelName: "Confirmed hotel" } });
  const confirmedBooking = (await lifecycle.confirm(draft.id, admin.id)).booking;
  await database.booking.update({ where: { id: draft.id }, data: { pickupHotelName: null } });

  // Context check on confirmed booking
  const reqContext = await requirements.context(confirmedBooking.id, null);
  assert.equal(reqContext.status, "PENDING"); // More than 24h away
  // Missing should include hotel-name, room-number, plus the 4 documents
  assert.ok(reqContext.missing.some((m) => m.kind === "HOTEL_NAME" && m.key === "hotel-name"));
  assert.ok(reqContext.missing.some((m) => m.kind === "ROOM_NUMBER" && m.key === "room-number"));
  assert.equal(reqContext.missing.filter((m) => m.kind === "DOCUMENT").length, 4);

  // 3. Test the current 12-hour warning window.
  const deadline = new Date(confirmedBooking.serviceStartsAt!.getTime() - 12 * 3600000);
  const statusAtDeadline = await requirements.process(confirmedBooking.id, deadline);
  assert.equal(statusAtDeadline, "NOT_READY");

  // 4. Test waiving requirements
  // Waive hotel-name
  await requirements.waive(confirmedBooking.id, "hotel-name", admin.id, "Partner will provide hotel name 6 hours before the tour time slot");
  // Waive room-number
  await requirements.waive(confirmedBooking.id, "room-number", admin.id, "Guests will obtain room key at check-in");

  // Upload required documents for the 4 slots
  const passReq = (await docService.context(confirmedBooking.id, null)).requirements.find((r) => r.code === "PASSPORT")!;
  const consentReq = (await docService.context(confirmedBooking.id, null)).requirements.find((r) => r.code === "PARENT_CONSENT")!;
  const dummyBuffer = Buffer.from("%PDF-1.4 dummy test document content");
  await assert.rejects(docService.upload({ bookingId: confirmedBooking.id, scopePartnerCompanyId: partner.id, code: passReq.code, passengerOrdinal: 3,
    fileName: "infant_not_required.pdf", declaredMimeType: "application/pdf", bytes: dummyBuffer, actorId: operator.id }), /does not apply/);

  // Upload Adult 1 passport
  await docService.upload({
    bookingId: confirmedBooking.id,
    scopePartnerCompanyId: null,
    code: passReq.code,
    passengerOrdinal: 0,
    fileName: "alice_passport.pdf",
    declaredMimeType: "application/pdf",
    bytes: dummyBuffer,
    actorId: admin.id,
  });

  // Upload Adult 2 passport
  await docService.upload({
    bookingId: confirmedBooking.id,
    scopePartnerCompanyId: null,
    code: passReq.code,
    passengerOrdinal: 1,
    fileName: "adult2_passport.pdf",
    declaredMimeType: "application/pdf",
    bytes: dummyBuffer,
    actorId: admin.id,
  });

  // Upload Child 1 passport
  await docService.upload({
    bookingId: confirmedBooking.id,
    scopePartnerCompanyId: null,
    code: passReq.code,
    passengerOrdinal: 2,
    fileName: "charlie_passport.pdf",
    declaredMimeType: "application/pdf",
    bytes: dummyBuffer,
    actorId: admin.id,
  });

  // Waive the minor consent form instead of uploading
  const consentKey = reqContext.missing.find((m) => m.code === "PARENT_CONSENT")!.key;
  await requirements.waive(confirmedBooking.id, consentKey, admin.id, "Parents traveling together with marriage and birth certificates presented");

  // 5. Verify READY_WITH_WAIVER representation
  const readyContext = await requirements.context(confirmedBooking.id, null);
  assert.equal(readyContext.missing.length, 0);
  assert.equal(readyContext.status, "READY_WITH_WAIVER");

  const readyProcess = await requirements.process(confirmedBooking.id, deadline);
  assert.equal(readyProcess, "READY_WITH_WAIVER");

  // 6. Both roles receive a warning before the current automatic departure cancellation.
  const unreadyBookingDraft = await database.booking.create({
    data: {
      productId: product.id,
      partnerCompanyId: partner.id,
      serviceDate,
      adultCount: 1,
      childCount: 0,
      infantCount: 0,
      businessRulesVersion: 2,
      approvalStatus: "SUBMITTED",
      pickupHotelName: null,
      roomNumber: null,
      customerCurrencyCode: "USD",
      expectedFpCollectionAmount: "0.00",
      settlementCurrencyCode: "USD",
      requestedCapacityUnits: 1,
      createdByUserId: operator.id,
      updatedByUserId: operator.id,
      capacityReservation: { create: { productId: product.id, serviceDate, capacityMode: "UNLIMITED", units: 1, status: "HELD" } },
    },
  });
  await database.booking.update({ where: { id: unreadyBookingDraft.id }, data: { pickupHotelName: "Confirmed hotel" } });
  const unreadyConfirmed = (await lifecycle.confirm(unreadyBookingDraft.id, admin.id)).booking;

  // Warn at 12 hours, then cancel missing required files at departure under the frozen policy.
  const departureTime = unreadyConfirmed.serviceStartsAt!;
  const warningResult = await requirements.process(unreadyConfirmed.id, new Date(departureTime.getTime() - 12 * 3600000));
  assert.equal(warningResult, "NOT_READY");

  // A predeparture warning keeps the booking active until departure.
  const opBooking = await database.booking.findUniqueOrThrow({ where: { id: unreadyConfirmed.id } });
  assert.equal(opBooking.approvalStatus, "CONFIRMED");
  assert.equal(opBooking.exceptionStatus, "NONE");

  // The departure-specific warning event must be recorded once.
  const warningEvent = await database.administrativeAuditEvent.findFirstOrThrow({
    where: { entityId: unreadyConfirmed.id, action: "REQUIREMENTS_WARNING_" + departureTime.getTime() },
  });
  assert.ok(warningEvent);

  // Both Admin and Partner must receive the predeparture warning notification.
  const notifications = await database.notification.findMany({
    where: { sourceEntityId: warningEvent.id, title: "Required booking details missing before the tour time slot" },
  });
  assert.ok(notifications.some((n) => n.recipientUserId === admin.id), "Platform Admin must receive tour time slot warning notification");
  assert.ok(notifications.some((n) => n.recipientUserId === operator.id), "Partner must receive tour time slot warning notification");

  // Repeated run at/after departure must not duplicate notifications
  assert.equal(await requirements.process(unreadyConfirmed.id, departureTime), "CANCELLED");
  assert.equal((await database.booking.findUniqueOrThrow({ where: { id: unreadyConfirmed.id } })).exceptionStatus, "CANCELLED");
  await requirements.process(unreadyConfirmed.id, new Date(departureTime.getTime() + 60000));
  const duplicateCheck = await database.notification.count({
    where: { sourceEntityId: warningEvent.id, title: "Required booking details missing before the tour time slot" },
  });
  assert.equal(duplicateCheck, notifications.length);
  } finally {
    await database.product.update({ where: { id: product.id }, data: { status: "UNPUBLISHED" } });
    await database.$disconnect();
  }
});
