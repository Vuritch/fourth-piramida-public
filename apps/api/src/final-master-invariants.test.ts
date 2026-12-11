import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const schemaPath = path.resolve(__dirname, "../../../packages/database/prisma/schema.prisma");
const schemaText = fs.readFileSync(schemaPath, "utf8");

function extractModel(modelName: string): string {
  const regex = new RegExp(`model\\s+${modelName}\\s+\\{([^}]+)\\}`, "m");
  const match = regex.exec(schemaText);
  return match ? match[1]! : "";
}

test("Final Master Invariants — Product Schema: no full description, what-to-bring, or generic notes", () => {
  const productModel = extractModel("Product");
  assert.ok(productModel, "Product model should exist");
  assert.ok(!productModel.includes("fullDescription"), "Product must not have fullDescription");
  assert.ok(!productModel.includes("whatToBring"), "Product must not have whatToBring");
  // Check no plain `notes String` field on Product (it only has internalNotes if any, or booking notes on Booking)
  assert.ok(!/^\s*notes\s+String/m.test(productModel), "Product must not have generic notes field");
});

test("Final Master Invariants — Hotel and Pickup Schema: no Hotel entity, HotelSuggestion, or booking hotelId", () => {
  assert.ok(!/model\s+Hotel\s+\{/.test(schemaText), "Active schema must not have a Hotel model");
  assert.ok(!/model\s+HotelSuggestion\s+\{/.test(schemaText), "Active schema must not have a HotelSuggestion model");

  const bookingModel = extractModel("Booking");
  assert.ok(bookingModel, "Booking model should exist");
  assert.ok(!/hotelId\s+/.test(bookingModel), "Booking must not have hotelId column");
  assert.ok(!/pickupMeetingPoint\s+/.test(bookingModel), "Booking must not have pickupMeetingPoint column");
  assert.ok(/pickupHotelName\s+String\?/.test(bookingModel), "Booking must have pickupHotelName String?");
  assert.ok(/roomNumber\s+String\?/.test(bookingModel), "Booking must have roomNumber String?");
});

test("Final Master Invariants — Guide Schema: no maxGuests on Guide or GuideAssignment", () => {
  const guideModel = extractModel("Guide");
  assert.ok(guideModel, "Guide model should exist");
  assert.ok(!guideModel.includes("maxGuests"), "Guide must not have maxGuests");

  const assignmentModel = extractModel("GuideAssignment");
  assert.ok(assignmentModel, "GuideAssignment model should exist");
  assert.ok(!assignmentModel.includes("maxGuests"), "GuideAssignment must not have maxGuests");
});

test("Final Master Invariants — Document Schema: Adult, Child, Infant requirement modes", () => {
  const docReqModel = extractModel("ProductDocumentRequirement");
  assert.ok(docReqModel, "ProductDocumentRequirement model should exist");
  assert.ok(/adultRequirement\s+ProductDocumentRequirementLevel/.test(docReqModel), "Must have adultRequirement");
  assert.ok(/childRequirement\s+ProductDocumentRequirementLevel/.test(docReqModel), "Must have childRequirement");
  assert.ok(/infantRequirement\s+ProductDocumentRequirementLevel/.test(docReqModel), "Must have infantRequirement");
});

test("Final Master Invariants — Capacity Invariants: product policy must be UNLIMITED with null defaultCapacity", async () => {
  const { validateAvailabilityConfig } = await import("./modules/catalog/product-availability.service.js");
  const baseConfig = {
    productId: "inv-prod",
    productStatus: "PUBLISHED" as const,
    bookingCutoffMinutes: 0,
    policy: {
      serviceMode: "DATE_ONLY" as const,
      timeZone: "Africa/Cairo",
      localStartTime: "09:00",
      minLeadMinutes: 0,
      maxAdvanceDays: 365,
      onRequestDefault: false,
      isSuspended: false,
      capacityMode: "UNLIMITED" as const,
      defaultCapacity: null,
      fewLeftThreshold: 3,
    },
    seasons: [{ startDate: "2026-01-01", endDate: null, weekdays: [0, 1, 2, 3, 4, 5, 6], isActive: true }],
    dateOverrides: [],
    departureRules: [],
    departureExceptions: [],
  };

  // Valid unlimited policy passes
  assert.doesNotThrow(() => validateAvailabilityConfig(baseConfig));

  // Finite policy capacity modes must be rejected
  assert.throws(
    () => validateAvailabilityConfig({ ...baseConfig, policy: { ...baseConfig.policy, capacityMode: "GUESTS" as any, defaultCapacity: 25 } }),
    /Product capacity mode must be UNLIMITED/
  );
  assert.throws(
    () => validateAvailabilityConfig({ ...baseConfig, policy: { ...baseConfig.policy, capacityMode: "UNLIMITED", defaultCapacity: 10 } }),
    /Product capacity mode must be UNLIMITED/
  );
});

test("Final Master Invariants — Cancellation Policy: exactly 24h is free, <24h is fee-based", async () => {
  const { cancellationIsFree } = await import("./modules/bookings/booking-cancellation-policy.js");
  const serviceStartsAt = new Date("2026-11-20T10:00:00.000Z");

  // Exactly 24 hours before service start
  const exactly24h = new Date(serviceStartsAt.getTime() - 24 * 3600 * 1000);
  assert.equal(cancellationIsFree(serviceStartsAt, exactly24h), true, "Exactly 24h before service must be free");

  // More than 24 hours before service start (e.g. 25h)
  const prior25h = new Date(serviceStartsAt.getTime() - 25 * 3600 * 1000);
  assert.equal(cancellationIsFree(serviceStartsAt, prior25h), true, ">=24h before service must be free");

  // Less than 24 hours before service start (e.g. 23h 59m 59s)
  const under24h = new Date(serviceStartsAt.getTime() - (24 * 3600 * 1000 - 1000));
  assert.equal(cancellationIsFree(serviceStartsAt, under24h), false, "<24h before service must not be automatically free");
});

// Database-backed invariant tests
const url = process.env["TEST_DATABASE_URL"];
const isolated = Boolean(url && /^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema") ?? ""));

test("Final Master Invariants — Integration: hotel is required, missing room permits confirmation, Partner details await approval", { skip: !isolated }, async () => {
  process.env["DATABASE_URL"] = url!;
  const { database } = await import("./database.js");
  const { BookingLifecycleService } = await import("./modules/bookings/booking-lifecycle.service.js");
  const { BookingAmendmentService } = await import("./modules/bookings/booking-amendment.service.js");

  const tag = `INV_${randomUUID().replaceAll("-", "").toUpperCase()}`;
  const partner = await database.partnerCompany.create({ data: { legalName: tag, status: "ACTIVE" } });
  const admin = await database.user.create({ data: { name: "Inv Admin", email: `${tag}@example.invalid`, role: "PLATFORM_ADMIN" } });
  const operator = await database.user.create({ data: { name: "Inv Partner", email: `${tag}-p@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: partner.id } });
  const category = await database.productCategory.create({ data: { name: tag, code: tag } });
  const product = await database.product.create({
    data: {
      code: tag,
      name: tag,
      categoryId: category.id,
      serviceLocation: "Cairo",
      bookingUnit: "PER_PERSON",
      durationMinutes: 120,
      status: "PUBLISHED",
      availabilityPolicy: { create: { serviceMode: "DATE_ONLY", timeZone: "Africa/Cairo", localStartTime: "09:00", capacityMode: "UNLIMITED" } },
      operatingSeasons: { create: { startDate: new Date(Date.now() - 86400000), endDate: new Date(Date.now() + 365 * 86400000), weekdays: [0, 1, 2, 3, 4, 5, 6] } },
      basePrices: { create: [{ chargeUnit: "ADULT", amount: "100.00", createdByUserId: admin.id }] },
    },
  });

  const lifecycle = new BookingLifecycleService();
  const amendments = new BookingAmendmentService();

  try {
    const serviceDate = new Date(new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));

    // 1. Create booking WITHOUT pickupHotelName or roomNumber
    const draft = await database.booking.create({
      data: {
        productId: product.id,
        partnerCompanyId: partner.id,
        serviceDate,
        adultCount: 2,
        childCount: 0,
        infantCount: 0,
        businessRulesVersion: 2,
        approvalStatus: "SUBMITTED",
        pickupHotelName: null,
        roomNumber: null,
        leadGuestName: "Invariant Lead",
        leadGuestPhone: "+201000000005",
        customerCurrencyCode: "USD",
        expectedFpCollectionAmount: "0.00",
        settlementCurrencyCode: "USD",
        requestedCapacityUnits: 2,
        createdByUserId: operator.id,
        updatedByUserId: operator.id,
        capacityReservation: { create: { productId: product.id, serviceDate, capacityMode: "UNLIMITED", units: 2, status: "HELD" } },
      },
    });

    // Hotel is required; rejection must retain the request, hold and original data.
    await assert.rejects(lifecycle.confirm(draft.id, admin.id), /Hotel name is required/);
    assert.equal((await database.booking.findUniqueOrThrow({ where: { id: draft.id } })).approvalStatus, "SUBMITTED");
    assert.equal((await database.capacityReservation.findUniqueOrThrow({ where: { bookingId: draft.id } })).status, "HELD");
    assert.equal(await database.bookingCommercialSnapshot.count({ where: { bookingId: draft.id } }), 0);
    await database.booking.update({ where: { id: draft.id }, data: { pickupHotelName: "Original Hotel" } });
    const confirmResult = await lifecycle.confirm(draft.id, admin.id);
    assert.equal(confirmResult.booking.approvalStatus, "CONFIRMED");
    assert.equal(confirmResult.booking.pickupHotelName, "Original Hotel");
    assert.equal(confirmResult.booking.roomNumber, null);

    // Simple Partner proposals get an automatic reason but still require review.
    const fields = { pickupHotelName: "Steigenberger Nile", roomNumber: "512" };
    await assert.rejects(amendments.apply(draft.id, confirmResult.booking.version, fields, operator.id, "", undefined, undefined, partner.id), /require admin review/);
    const preview = await amendments.preview(draft.id, partner.id, confirmResult.booking.version, fields);
    const request = await amendments.request(draft.id, partner.id, confirmResult.booking.version, fields, operator.id, "", preview.previewToken);
    assert.equal(request.status, "PENDING");
    assert.ok(request.requestReason.includes("Partner updated operational details"));
    assert.equal((await database.booking.findUniqueOrThrow({ where: { id: draft.id } })).pickupHotelName, "Original Hotel");
    const impact = await amendments.impact(draft.id, request.id);
    await amendments.decide(draft.id, request.id, admin.id, true, "Approve the requested hotel and room", impact.previewToken);

    const reloaded = await database.booking.findUniqueOrThrow({ where: { id: draft.id } });
    assert.equal(reloaded.pickupHotelName, "Steigenberger Nile");
    assert.equal(reloaded.roomNumber, "512");

    // Automatic audit event must be created
    const correctionEvent = await database.bookingAdminCorrectionEvent.findFirstOrThrow({
      where: { bookingId: draft.id },
      orderBy: { createdAt: "desc" },
    });
    assert.equal(correctionEvent.reason, "Approve the requested hotel and room");
    assert.equal((await database.bookingAmendment.findUniqueOrThrow({ where: { id: request.id } })).status, "APPLIED");

  } finally {
    await database.product.updateMany({ where: { id: product.id }, data: { status: "ARCHIVED", archivedAt: new Date() } });
    await database.$disconnect();
  }
});

test("Final Master Invariants — Customer Collection: locking after actual collection", { skip: !isolated }, async () => {
  process.env["DATABASE_URL"] = url!;
  const { database } = await import("./database.js");
  const { BookingAmendmentService } = await import("./modules/bookings/booking-amendment.service.js");

  const tag = `INV_COLL_${randomUUID().replaceAll("-", "").toUpperCase()}`;
  const partner = await database.partnerCompany.create({ data: { legalName: tag, status: "ACTIVE" } });
  const admin = await database.user.create({ data: { name: "Coll Admin", email: `${tag}@example.invalid`, role: "PLATFORM_ADMIN" } });
  const operator = await database.user.create({ data: { name: "Coll Partner", email: `${tag}-p@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: partner.id } });
  const category = await database.productCategory.create({ data: { name: tag, code: tag } });
  const product = await database.product.create({
    data: {
      code: tag,
      name: tag,
      categoryId: category.id,
      serviceLocation: "Cairo",
      bookingUnit: "PER_PERSON",
      durationMinutes: 120,
      status: "PUBLISHED",
      availabilityPolicy: { create: { serviceMode: "DATE_ONLY", timeZone: "Africa/Cairo", localStartTime: "09:00", capacityMode: "UNLIMITED" } },
      operatingSeasons: { create: { startDate: new Date(Date.now() - 86400000), endDate: new Date(Date.now() + 365 * 86400000), weekdays: [0, 1, 2, 3, 4, 5, 6] } },
    },
  });

  const amendments = new BookingAmendmentService();

  try {
    const serviceDate = new Date(new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10));
    const booking = await database.booking.create({
      data: {
        productId: product.id,
        partnerCompanyId: partner.id,
        serviceDate,
        adultCount: 1,
        childCount: 0,
        infantCount: 0,
        businessRulesVersion: 2,
        approvalStatus: "CONFIRMED",
        leadGuestName: "Collection Lead",
        pickupHotelName: "Fictional Collection Hotel",
        leadGuestPhone: "+201000000006",
        customerCollectionMode: "FOURTH_PIRAMIDA",
        customerCurrencyCode: "USD",
        expectedFpCollectionAmount: "100.00",
        settlementCurrencyCode: "USD",
        createdByUserId: operator.id,
        updatedByUserId: operator.id,
        commercialSnapshot: {
          create: {
            baseUsdAmount: "100.00",
            addonUsdAmount: "0.00",
            discountUsdAmount: "0.00",
            finalUsdAmount: "100.00",
            settlementAmount: "100.00",
            settlementCurrencyCode: "USD",
            unitsPerUsd: 1.0,
            details: {},
            confirmedByUserId: admin.id,
          },
        },
      },
    });

    const paymentMethod = await database.paymentMethod.upsert({
      where: { code: "INV_CASH" },
      update: {},
      create: { code: "INV_CASH", name: "Inv Cash", forCustomerCollection: true, createdByUserId: admin.id },
    });

    // Record an actual collection
    await database.bookingCustomerCollection.create({
      data: {
        bookingId: booking.id,
        collector: "FOURTH_PIRAMIDA",
        kind: "PAYMENT",
        currencyCode: "USD",
        signedAmount: "50.00",
        methodCode: paymentMethod.code,
        recordedByUserId: admin.id,
        occurredAt: new Date(),
      },
    });

    // Attempt to change collection mode to PARTNER after real collection exists must fail
    await assert.rejects(
      amendments.apply(
        booking.id,
        booking.version,
        { customerCollectionMode: "PARTNER" },
        operator.id,
        "Attempt to change collector back to partner",
        undefined,
        undefined,
        partner.id
      ),
      /collector cannot change/
    );

  } finally {
    await database.product.updateMany({ where: { id: product.id }, data: { status: "ARCHIVED", archivedAt: new Date() } });
    await database.$disconnect();
  }
});
