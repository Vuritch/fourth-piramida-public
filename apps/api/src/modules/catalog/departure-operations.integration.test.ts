import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const testDatabaseUrl = process.env["TEST_DATABASE_URL"];
const isolatedSchema = testDatabaseUrl && /^fp_test_[a-z0-9_]+$/.test(new URL(testDatabaseUrl).searchParams.get("schema") ?? "");
const asDate = (val: string) => new Date(`${val}T00:00:00.000Z`);
const dayFrom = (at: Date, days: number) => new Date(at.getTime() + days * 86400000).toISOString().slice(0, 10);

test("cancellation preview separates legacy settlement currencies and flags missing collection conversions", { skip: !isolatedSchema }, async () => {
  process.env["DATABASE_URL"] = testDatabaseUrl!;
  const { database } = await import("../../database.js");
  const { ProductDepartureOperationsService } = await import("./product-departure-operations.service.js");
  const serviceDate = dayFrom(new Date(), 7);
  const code = `DEPOP_FX_${randomUUID().replaceAll("-", "").toUpperCase()}`;
  const admin = await database.user.create({ data: { name: "Exposure admin", email: `${code}@example.invalid`, role: "PLATFORM_ADMIN" } });
  const partner = await database.partnerCompany.create({ data: { legalName: code, status: "ACTIVE" } });
  const category = await database.productCategory.create({ data: { code, name: code } });
  const product = await database.product.create({ data: { code, name: code, categoryId: category.id, serviceLocation: "Cairo", bookingUnit: "PER_PERSON" } });
  const method = await database.paymentMethod.upsert({ where: { code: "TEST_CASH" }, update: {}, create: { code: "TEST_CASH", name: "Test cash", forCustomerCollection: true, createdByUserId: admin.id } });
  try {
    for (const currency of ["USD", "EUR"]) {
      const booking = await database.booking.create({ data: { productId: product.id, partnerCompanyId: partner.id, serviceDate: asDate(serviceDate), approvalStatus: "CONFIRMED", adultCount: 1, customerCurrencyCode: currency === "USD" ? "USD" : "EGP", createdByUserId: admin.id, updatedByUserId: admin.id,
        commercialSnapshot: { create: { baseUsdAmount: "100", addonUsdAmount: "0", discountUsdAmount: "0", finalUsdAmount: "100", settlementAmount: currency === "USD" ? "100" : "90", settlementCurrencyCode: currency, unitsPerUsd: currency === "USD" ? "1" : "0.9", confirmedByUserId: admin.id, details: {} } } } });
      await database.bookingCustomerCollection.create({ data: { bookingId: booking.id, collector: "FOURTH_PIRAMIDA", kind: "PAYMENT", currencyCode: currency === "USD" ? "USD" : "EGP", signedAmount: currency === "USD" ? "30" : "1000", methodCode: method.code, recordedByUserId: admin.id, occurredAt: new Date() } });
    }
    const preview = await new ProductDepartureOperationsService().cancelPreflight(product.id, serviceDate, null);
    assert.equal(preview.financialExposure.currencyCode, null);
    assert.equal(preview.financialExposure.totalConfirmedEntitlement, null);
    assert.equal(preview.financialExposure.fpCollectionsToRefundOrCredit, null);
    assert.deepEqual(preview.financialExposure.byCurrency, [
      { currencyCode: "EUR", totalConfirmedEntitlement: "90.00", fpCollectionsToRefundOrCredit: "0.00" },
      { currencyCode: "USD", totalConfirmedEntitlement: "100.00", fpCollectionsToRefundOrCredit: "30.00" },
    ]);
    assert.equal(preview.financialExposure.missingConversionCount, 1);
    assert.equal(await database.ledgerEntry.count({ where: { booking: { productId: product.id } } }), 0);
  } finally { await database.$disconnect(); }
});

test("tour time slot operations: cancel tour time slot with fee = 0 and credit, move tour time slot, platform stop-sell, and open-ended seasons", { skip: !isolatedSchema }, async () => {
  process.env["DATABASE_URL"] = testDatabaseUrl!;
  const { database } = await import("../../database.js");
  const { PrismaProductAvailabilityRepository } = await import("./prisma-product-availability.repository.js");
  const { ProductAvailabilityService, localDateTimeToUtc } = await import("./product-availability.service.js");
  const { PlatformStopSellService } = await import("./platform-stop-sell.service.js");
  const { ProductDepartureOperationsService } = await import("./product-departure-operations.service.js");
  const { BookingCapacityService } = await import("../bookings/booking-capacity.service.js");

  const repo = new PrismaProductAvailabilityRepository();
  const availabilityService = new ProductAvailabilityService(repo);
  const platformStopSellService = new PlatformStopSellService();
  const departureOpsService = new ProductDepartureOperationsService();
  const capacityService = new BookingCapacityService();

  const now = new Date();
  const serviceDate = dayFrom(now, 7);
  const stopDate = dayFrom(now, 14);
  const seasonStart = dayFrom(now, -7);
  const seasonEnd = dayFrom(now, 60);
  const code = `DEPOP_${randomUUID().replaceAll("-", "").toUpperCase()}`;
  const category = await database.productCategory.create({ data: { code, name: "Tour Time Slot Ops Test" } });
  const product = await database.product.create({
    data: {
      code,
      name: "Tour Time Slot Ops Tour",
      categoryId: category.id,
      serviceLocation: "Hurghada",
      bookingUnit: "PER_PERSON",
      durationMinutes: 180,
      guestLanguageCodes: ["en", "de"],
      guideLanguageMode: "NONE",
      status: "DRAFT",
    },
  });

  const partnerCompany = await database.partnerCompany.create({
    data: {
      legalName: `Agency ${code}`,
      businessType: "DMC",
      status: "ACTIVE",
    },
  });

  const adminUser = await database.user.create({
    data: {
      name: "Ops Admin",
      email: `${code}@example.invalid`,
      role: "PLATFORM_ADMIN",
    },
  });

  const partnerUser = await database.user.create({
    data: {
      name: "Partner User",
      email: `partner_${code}@example.invalid`,
      role: "PARTNER_ADMIN",
      partnerCompanyId: partnerCompany.id,
    },
  });

  try {
    // 1. Configure availability with an open-ended season (endDate: null)
    const availability = await availabilityService.replace(product.id, {
      policy: {
        serviceMode: "SCHEDULED",
        timeZone: "Africa/Cairo",
        localStartTime: "09:00",
        minLeadMinutes: 0,
        maxAdvanceDays: 365,
        onRequestDefault: false,
        isSuspended: false,
        capacityMode: "UNLIMITED",
        defaultCapacity: null,
        fewLeftThreshold: 3,
      },
      seasons: [
        { startDate: seasonStart, endDate: null, weekdays: [0, 1, 2, 3, 4, 5, 6], isActive: true },
      ],
      dateOverrides: [],
      departureRules: [
        { startDate: seasonStart, endDate: seasonEnd, weekdays: [0, 1, 2, 3, 4, 5, 6], localTime: "09:00", capacityLimit: 10, onRequest: false, isActive: true },
        { startDate: seasonStart, endDate: seasonEnd, weekdays: [0, 1, 2, 3, 4, 5, 6], localTime: "14:00", capacityLimit: 10, onRequest: false, isActive: true },
      ],
      departureExceptions: [],
    }, { expectedUpdatedAt: null, context: { actorId: adminUser.id, requestId: null, reason: "Setup schedule" } });

    assert.ok(availability);
    assert.equal(availability.seasons[0]?.endDate, null, "Season endDate should be null for open-ended season");
    await database.product.update({ where: { id: product.id }, data: { status: "PUBLISHED" } });

    // 2. Test Platform Date Stop-Sell
    const normalPreview = await availabilityService.preview(product.id, stopDate, now);
    assert.equal(normalPreview.state, "OPEN");

    const platformStop = await platformStopSellService.create(stopDate, "National Holiday Closure", adminUser.id);
    assert.equal(platformStop.serviceDate, stopDate);

    // Now product availability preview on stopDate should be CLOSED due to STOP_SELL
    const stoppedPreview = await availabilityService.preview(product.id, stopDate, now);
    assert.equal(stoppedPreview.state, "CLOSED");
    assert.ok(stoppedPreview.reasons.includes("STOP_SELL"), "Should include STOP_SELL reason from platform stop sell");

    // Clear platform stop sell
    await platformStopSellService.remove(stopDate, adminUser.id);
    const clearedPreview = await availabilityService.preview(product.id, stopDate, now);
    assert.equal(clearedPreview.state, "OPEN");

    // 3. Create a confirmed booking at 09:00
    const targetServiceDate = asDate(serviceDate);
    const booking = await database.booking.create({
      data: {
        partnerCompanyId: partnerCompany.id,
        productId: product.id,
        serviceDate: targetServiceDate,
        departureLocalTime: "09:00",
        approvalStatus: "SUBMITTED",
        adultCount: 2,
        childCount: 1,
        infantCount: 0,
        guestLanguageCode: "en",
        leadGuestName: "Jane Traveler",
        leadGuestPhone: "+201000000001",
        pickupHotelName: "Sunrise Resort",
        roomNumber: "101",
        createdByUserId: partnerUser.id,
        updatedByUserId: adminUser.id,
      },
    });

    // Create commercial snapshot
    await database.bookingCommercialSnapshot.create({
      data: {
        bookingId: booking.id,
        baseUsdAmount: "150.00",
        addonUsdAmount: "0.00",
        discountUsdAmount: "0.00",
        finalUsdAmount: "150.00",
        settlementAmount: "150.00",
        settlementCurrencyCode: "USD",
        unitsPerUsd: 1.0,
        details: {
          pricing: { base: 150 },
          serviceTiming: { serviceStartsAt: localDateTimeToUtc(serviceDate, "09:00", "Africa/Cairo").toISOString(),
            serviceEndsAt: localDateTimeToUtc(serviceDate, "12:00", "Africa/Cairo").toISOString() },
        },
        confirmedByUserId: adminUser.id,
      },
    });

    // Ensure a payment method exists
    const paymentMethod = await database.paymentMethod.upsert({
      where: { code: "TEST_CASH" },
      update: {},
      create: {
        code: "TEST_CASH",
        name: "Test Cash",
        forCustomerCollection: true,
        forPartnerPayment: true,
        forPartnerPayout: true,
        createdByUserId: adminUser.id,
      },
    });

    // Create FP customer collection of $50
    await database.bookingCustomerCollection.create({
      data: {
        bookingId: booking.id,
        collector: "FOURTH_PIRAMIDA",
        kind: "PAYMENT",
        currencyCode: "USD",
        signedAmount: "50.00",
        methodCode: paymentMethod.code,
        recordedByUserId: adminUser.id,
        occurredAt: new Date(),
        reference: "FP-COLL-001",
      },
    });

    // Hold capacity and confirm
    await capacityService.reserve(booking.id, adminUser.id);
    await database.booking.update({
      where: { id: booking.id },
      data: {
        approvalStatus: "CONFIRMED",
        pickupLocalTime: "07:30",
        pickupAssignedAt: now,
        pickupAssignedById: adminUser.id,
        pickupHotelName: "Marriott Mena House",
      },
    });
    await capacityService.transition(booking.id, "CONFIRMED", adminUser.id);

    // 4. Test Move Preflight and Execution
    const movePreflight = await departureOpsService.movePreflight(
      product.id,
      serviceDate,
      "09:00",
      serviceDate,
      "14:00"
    );
    assert.equal(movePreflight.affectedBookingsCount, 1);
    assert.equal(movePreflight.affectedPassengersCount, 3);
    assert.equal(movePreflight.canMove, true);

    // Execute Move to 14:00
    const moveResult = await departureOpsService.moveDeparture(
      product.id,
      serviceDate,
      "09:00",
      serviceDate,
      "14:00",
      "Operational shift requested by ops team",
      adminUser.id
    );
    assert.equal(moveResult.movedBookingsCount, 1);

    const movedBooking = await database.booking.findUniqueOrThrow({ where: { id: booking.id } });
    assert.equal(movedBooking.departureLocalTime, "14:00");
    assert.equal(movedBooking.serviceTimingSource, "ADMIN_DEPARTURE_MOVE");
    assert.equal(movedBooking.pickupNeedsReconfirmation, true);
    assert.equal(movedBooking.pickupLocalTime, "07:30");

    // 5. Test Cancel Departure Preflight
    const cancelPreflight = await departureOpsService.cancelPreflight(
      product.id,
      serviceDate,
      "14:00"
    );
    assert.equal(cancelPreflight.confirmedBookingsCount, 1);
    assert.equal(cancelPreflight.affectedPassengersCount, 3);
    assert.equal(cancelPreflight.financialExposure.partnerCancellationFee, "0.00");
    assert.equal(cancelPreflight.financialExposure.fpCollectionsToRefundOrCredit, "50.00");

    // Execute Cancel Departure
    const cancelResult = await departureOpsService.cancelDeparture(
      product.id,
      serviceDate,
      "14:00",
      "Extreme weather condition preventing tour operation",
      adminUser.id
    );
    assert.equal(cancelResult.affectedBookingsCount, 1);
    assert.equal(cancelResult.affectedPassengersCount, 3);

    // Verify booking is CANCELLED operationally
    const cancelledBooking = await database.booking.findUniqueOrThrow({ where: { id: booking.id } });
    assert.equal(cancelledBooking.exceptionStatus, "CANCELLED");

    // Verify exception case was created with fee = 0
    const exceptionCase = await database.bookingExceptionCase.findFirstOrThrow({
      where: { bookingId: booking.id },
    });
    assert.equal(exceptionCase.finalAmount?.toFixed(2), "0.00");
    assert.equal(exceptionCase.status, "WAIVED");

    // Verify Partner Credit ledger entry was created for the $50 FP collected
    const ledgerEntry = await database.ledgerEntry.findFirstOrThrow({
      where: {
        bookingId: booking.id,
        type: "PARTNER_CREDIT",
      },
    });
    assert.equal(ledgerEntry.signedAmount.toFixed(2), "-50.00");

    // Verify departure is marked CANCELLED in productDepartureExceptions
    const depException = await database.productDepartureException.findUniqueOrThrow({
      where: {
        productId_serviceDate_localTime: {
          productId: product.id,
          serviceDate: asDate(serviceDate),
          localTime: "14:00",
        },
      },
    });
    assert.equal(depException.state, "CANCELLED");

  } finally {
    await database.product.updateMany({ where: { id: product.id }, data: { status: "ARCHIVED", archivedAt: new Date() } });
    await database.platformDateStopSell.deleteMany({ where: { serviceDate: asDate(stopDate) } });
    await database.$disconnect();
  }
});

test("tour time slot operations: cancel tour time slot handles mixed states including CHANGES_REQUESTED, SUBMITTED, UNDER_REVIEW, RESUBMITTED, and CONFIRMED", { skip: !isolatedSchema }, async () => {
  process.env["DATABASE_URL"] = testDatabaseUrl!;
  const now = new Date();
  const targetDate = dayFrom(now, 21);
  const seasonStart = dayFrom(now, -7);
  const seasonEnd = dayFrom(now, 60);
  const { database } = await import("../../database.js");
  const { PrismaProductAvailabilityRepository } = await import("./prisma-product-availability.repository.js");
  const { ProductAvailabilityService } = await import("./product-availability.service.js");
  const { ProductDepartureOperationsService } = await import("./product-departure-operations.service.js");
  const { BookingCapacityService } = await import("../bookings/booking-capacity.service.js");

  const repo = new PrismaProductAvailabilityRepository();
  const availabilityService = new ProductAvailabilityService(repo);
  const departureOpsService = new ProductDepartureOperationsService();
  const capacityService = new BookingCapacityService();

  const code = `DEPOP_MIX_${randomUUID().replaceAll("-", "").toUpperCase()}`;
  const category = await database.productCategory.create({ data: { code, name: "Tour Time Slot Mixed States Test" } });
  const product = await database.product.create({
    data: {
      code,
      name: "Tour Time Slot Mixed States Tour",
      categoryId: category.id,
      serviceLocation: "Aswan",
      bookingUnit: "PER_PERSON",
      durationMinutes: 120,
      guestLanguageCodes: ["en"],
      status: "DRAFT",
    },
  });

  const partnerCompany = await database.partnerCompany.create({
    data: { legalName: `Agency Mixed ${code}`, businessType: "DMC", status: "ACTIVE" },
  });

  const adminUser = await database.user.create({
    data: { name: "Mixed Ops Admin", email: `${code}@example.invalid`, role: "PLATFORM_ADMIN" },
  });

  const partnerUser = await database.user.create({
    data: { name: "Mixed Partner", email: `partner_${code}@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: partnerCompany.id },
  });

  try {
    await availabilityService.replace(product.id, {
      policy: {
        serviceMode: "SCHEDULED",
        timeZone: "Africa/Cairo",
        localStartTime: "10:00",
        minLeadMinutes: 0,
        maxAdvanceDays: 365,
        onRequestDefault: false,
        isSuspended: false,
        capacityMode: "UNLIMITED",
        defaultCapacity: null,
        fewLeftThreshold: 3,
      },
      seasons: [{ startDate: seasonStart, endDate: null, weekdays: [0, 1, 2, 3, 4, 5, 6], isActive: true }],
      dateOverrides: [],
      departureRules: [{ startDate: seasonStart, endDate: seasonEnd, weekdays: [0, 1, 2, 3, 4, 5, 6], localTime: "10:00", capacityLimit: 50, onRequest: false, isActive: true }],
      departureExceptions: [],
    }, { expectedUpdatedAt: null, context: { actorId: adminUser.id, requestId: null, reason: "Setup schedule" } });
    await database.product.update({ where: { id: product.id }, data: { status: "PUBLISHED" } });

    const targetServiceDate = asDate(targetDate);

    // Create bookings in SUBMITTED, UNDER_REVIEW, CHANGES_REQUESTED, RESUBMITTED, CONFIRMED
    const statuses = ["SUBMITTED", "UNDER_REVIEW", "CHANGES_REQUESTED", "RESUBMITTED", "CONFIRMED"] as const;
    const createdBookings: Record<string, any> = {};

    for (const status of statuses) {
      const b = await database.booking.create({
        data: {
          partnerCompanyId: partnerCompany.id,
          productId: product.id,
          serviceDate: targetServiceDate,
          departureLocalTime: "10:00",
          approvalStatus: "SUBMITTED",
          adultCount: 2,
          childCount: 0,
          infantCount: 0,
          guestLanguageCode: "en",
          leadGuestName: `Guest ${status}`,
          leadGuestPhone: "+201000000002",
          pickupHotelName: "Nile Palace",
          roomNumber: "202",
          createdByUserId: partnerUser.id,
          updatedByUserId: adminUser.id,
        },
      });

      // Hold capacity while in SUBMITTED
      await capacityService.reserve(b.id, adminUser.id);

      // Transition to target approvalStatus
      if (status !== "SUBMITTED") {
        await database.booking.update({
          where: { id: b.id },
          data: { approvalStatus: status },
        });
      }

      if (status === "CONFIRMED") {
        await capacityService.transition(b.id, "CONFIRMED", adminUser.id);
        await database.bookingCommercialSnapshot.create({
          data: {
            bookingId: b.id,
            baseUsdAmount: "200.00",
            addonUsdAmount: "0.00",
            discountUsdAmount: "0.00",
            finalUsdAmount: "200.00",
            settlementAmount: "200.00",
            settlementCurrencyCode: "USD",
            unitsPerUsd: 1.0,
            details: {},
            confirmedByUserId: adminUser.id,
          },
        });
      }
      createdBookings[status] = b;
    }

    // Run cancelPreflight
    const preflight = await departureOpsService.cancelPreflight(product.id, targetDate, "10:00");
    assert.equal(preflight.totalBookingsCount, 5, "Preflight must count all 5 bookings including CHANGES_REQUESTED");
    assert.equal(preflight.confirmedBookingsCount, 1, "Only 1 confirmed booking");
    assert.equal(preflight.pendingBookingsCount, 4, "4 pending bookings");
    assert.equal(preflight.affectedPassengersCount, 2, "Confirmed passenger count in preview is 2");

    // Execute cancelDeparture
    const result = await departureOpsService.cancelDeparture(
      product.id,
      targetDate,
      "10:00",
      "Maintenance required on Nile cruise ship",
      adminUser.id
    );

    assert.equal(result.affectedBookingsCount, 5);
    assert.equal(result.cancelledBookingIds.length, 1);

    // Verify all pre-confirmation bookings are WITHDRAWN, capacity released, and no cancellation fee
    for (const status of ["SUBMITTED", "UNDER_REVIEW", "CHANGES_REQUESTED", "RESUBMITTED"] as const) {
      const b = await database.booking.findUniqueOrThrow({
        where: { id: createdBookings[status].id },
        include: { capacityReservation: true },
      });
      assert.equal(b.approvalStatus, "WITHDRAWN", `Booking initially ${status} must be WITHDRAWN`);
      assert.equal(b.capacityReservation?.status, "RELEASED", `Capacity for ${status} must be RELEASED`);
      assert.equal(await database.bookingExceptionCase.count({ where: { bookingId: b.id } }), 0, "No fee exception case for withdrawn booking");
    }

    // Verify confirmed booking is operationally CANCELLED with fee = 0
    const confirmedBooking = await database.booking.findUniqueOrThrow({
      where: { id: createdBookings["CONFIRMED"].id },
      include: { capacityReservation: true },
    });
    assert.equal(confirmedBooking.exceptionStatus, "CANCELLED");
    assert.equal(confirmedBooking.capacityReservation?.status, "RELEASED");

    const feeCase = await database.bookingExceptionCase.findFirstOrThrow({
      where: { bookingId: confirmedBooking.id },
    });
    assert.equal(feeCase.finalAmount?.toFixed(2), "0.00");
    assert.equal(feeCase.status, "WAIVED");

    // Verify no active bookings remain on the cancelled departure
    const remainingActive = await database.booking.count({
      where: {
        productId: product.id,
        serviceDate: targetServiceDate,
        departureLocalTime: "10:00",
        approvalStatus: { in: ["CONFIRMED", "SUBMITTED", "UNDER_REVIEW", "RESUBMITTED", "CHANGES_REQUESTED"] },
        exceptionStatus: "NONE",
      },
    });
    assert.equal(remainingActive, 0, "No active bookings should remain on cancelled tour time slot");

  } finally {
    await database.product.updateMany({ where: { id: product.id }, data: { status: "ARCHIVED", archivedAt: new Date() } });
    await database.$disconnect();
  }
});

