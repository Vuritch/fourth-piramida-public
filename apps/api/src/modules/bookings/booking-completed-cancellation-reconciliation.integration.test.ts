import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";

test("completed booking cancellation financial reconciliation and date boundary regression", async (t) => {
  const url = process.env["TEST_DATABASE_URL"];
  if (!url || !/^fp_test_/.test(new URL(url).searchParams.get("schema") ?? "")) {
    throw new Error("An isolated database is required.");
  }
  process.env["DATABASE_URL"] = url;

  const { database: db } = await import("../../database.js");
  const { BookingStatusCorrectionService } = await import("./booking-status-correction.service.js");
  const { BookingCompletionService } = await import("../finance/booking-completion.service.js");
  const { postLedgerEntry } = await import("../finance/ledger-posting.js");
  const { balance } = await import("../wallet/wallet-core.js");

  const tag = randomUUID();
  const now = new Date();
  const pastServiceDate = new Date(now.getTime() - 24 * 3600000);
  const pastStart = new Date(now.getTime() - 20 * 3600000);
  const pastEnd = new Date(now.getTime() - 16 * 3600000);

  const futureServiceDate = new Date(now.getTime() + 72 * 3600000);
  const futureStart = new Date(now.getTime() + 72 * 3600000);
  const futureEnd = new Date(now.getTime() + 76 * 3600000);

  const company = await db.partnerCompany.create({
    data: {
      legalName: `Commercial Credit Lab ${tag}`,
      status: "ACTIVE",
    },
  });

  const admin = await db.user.create({
    data: {
      name: "Platform Owner",
      email: `owner-${tag}@example.invalid`,
      role: "PLATFORM_ADMIN",
    },
  });

  const partner = await db.user.create({
    data: {
      name: "Partner Admin",
      email: `partner-${tag}@example.invalid`,
      role: "PARTNER_ADMIN",
      partnerCompanyId: company.id,
    },
  });

  const category = await db.productCategory.create({
    data: { code: `CAT_${tag.replaceAll("-", "").slice(0, 10).toUpperCase()}`, name: "Tours" },
  });

  const product = await db.product.create({
    data: {
      code: `PROD_${tag.replaceAll("-", "").slice(0, 10).toUpperCase()}`,
      name: "Temple Day Tour",
      categoryId: category.id,
      status: "PUBLISHED",
      bookingUnit: "PER_PERSON",
      serviceLocation: "Luxor",
      durationMinutes: 240,
      guideLanguageMode: "NONE",
      operatingSeasons: {
        create: {
          startDate: new Date("2020-01-01"),
          endDate: new Date("2099-12-31"),
          weekdays: [0, 1, 2, 3, 4, 5, 6],
        },
      },
      availabilityPolicy: {
        create: {
          serviceMode: "DATE_ONLY",
          timeZone: "Africa/Cairo",
          localStartTime: "12:00",
          capacityMode: "UNLIMITED",
        },
      },
    },
  });

  const corrections = new BookingStatusCorrectionService();
  const completion = new BookingCompletionService();

  async function createCompletedBookingWithFrozenFutureDate() {
    const booking = await db.booking.create({
      data: {
        partnerCompanyId: company.id,
        productId: product.id,
        approvalStatus: "CONFIRMED",
        completionStatus: "COMPLETED",
        operationalCompletedAt: pastEnd,
        serviceDate: pastServiceDate,
        serviceStartsAt: pastStart,
        serviceEndsAt: pastEnd,
        adultCount: 1,
        childCount: 0,
        infantCount: 0,
        officialReference: `FP-${randomUUID().slice(0, 8).toUpperCase()}`,
        businessRulesVersion: 2,
        customerCurrencyCode: "USD",
        settlementCurrencyCode: "USD",
        createdByUserId: partner.id,
        updatedByUserId: admin.id,
        commercialSnapshot: {
          create: {
            baseUsdAmount: "105.00",
            addonUsdAmount: "0.00",
            discountUsdAmount: "0.00",
            finalUsdAmount: "105.00",
            settlementAmount: "105.00",
            settlementCurrencyCode: "USD",
            unitsPerUsd: "1",
            confirmedByUserId: admin.id,
            details: {
              travelerCounts: { adultCount: 1, childCount: 0, infantCount: 0 },
              // Simulate mismatch: frozen snapshot has future date, but actual booking completed in the past
              exceptionPolicy: {
                serviceStartsAt: futureStart.toISOString(),
                rules: [
                  {
                    kind: "CANCELLATION",
                    minimumHoursBeforeService: 24,
                    chargeKind: "NONE",
                    chargeValue: "0.00",
                  },
                  {
                    kind: "CANCELLATION",
                    minimumHoursBeforeService: 0,
                    chargeKind: "PERCENTAGE",
                    chargeValue: "50.00",
                  },
                ],
              },
              requirements: { documents: [], hotelName: true, roomNumber: false },
              lines: [
                {
                  kind: "BASE",
                  code: "ADULT",
                  quantity: 1,
                  amountUsd: "105.00",
                  totalUsd: "105.00",
                },
              ],
            },
          },
        },
        capacityReservation: {
          create: {
            productId: product.id,
            serviceDate: pastServiceDate,
            capacityMode: "UNLIMITED",
            units: 1,
            status: "CONFIRMED",
          },
        },
      },
    });

    // Post initial B2B charge
    await postLedgerEntry(db, {
      data: {
        bookingId: booking.id,
        partnerCompanyId: company.id,
        currencyCode: "USD",
        signedAmount: "105.00",
        type: "BOOKING_B2B_CHARGE",
        memo: `B2B entitlement for ${booking.officialReference}`,
        origin: "SYSTEM",
        postedAt: pastEnd,
        sourceEntityType: "BOOKING",
        sourceEntityId: booking.id,
        idempotencyKey: `b2b:${booking.id}`,
      },
    });

    await db.booking.update({
      where: { id: booking.id },
      data: { financialPostedAt: pastEnd },
    });

    return booking;
  }

  try {
    await t.test(
      "Completed → Cancelled status correction applies 0-hour policy fee ($52.50) consistently between preview and execution",
      async () => {
        const row = await createCompletedBookingWithFrozenFutureDate();

        // 1. Preview
        const preview = await corrections.preview(
          row.id,
          null,
          admin.id,
          {
            operation: "CHANGE_STATUS",
            targetStatus: "CANCELLED",
            expectedVersion: row.version,
          },
          now
        );

        assert.equal(preview.canCommit, true, preview.blockers.join(" "));
        assert.equal(preview.cancellationPolicyFee, "52.50", "Preview must compute 50% fee ($52.50)");
        assert.equal(preview.cancellationFee, "52.50", "Preview fee must match policy fee");
        assert.equal(preview.projectedBalance, "52.50", "Resulting projected obligation must be $52.50");
        assert.equal(preview.balanceAdjustment, "-52.50", "Balance adjustment must be -$52.50");
        assert.equal(preview.fundingSource, "COMMERCIAL_CREDIT");
        assert.equal(preview.wallet, null, "Wallet preview must be null for Commercial Credit");

        // 2. Execute
        const requestId = randomUUID();
        const result = await corrections.correct(
          row.id,
          admin.id,
          {
            operation: "CHANGE_STATUS",
            targetStatus: "CANCELLED",
            expectedVersion: row.version,
            requestId,
            reason: "Completed tour cancellation after audit.",
            previewToken: preview.previewToken,
          },
          now
        );

        assert.ok(result.id);

        // 3. Verify Database Booking State
        const updatedBooking = await db.booking.findUniqueOrThrow({
          where: { id: row.id },
          include: { exceptionCases: true, ledgerEntries: true },
        });

        assert.equal(updatedBooking.exceptionStatus, "CANCELLED");
        assert.equal(updatedBooking.completionStatus, "NOT_READY");
        assert.ok(updatedBooking.financialPostedAt !== null, "Financial posting must not be deferred");

        // 4. Verify Exception Case
        assert.equal(updatedBooking.exceptionCases.length, 1);
        const exceptionCase = updatedBooking.exceptionCases[0]!;
        assert.equal(exceptionCase.status, "APPLIED");
        assert.equal(exceptionCase.finalAmount?.toFixed(2), "52.50");
        assert.equal(exceptionCase.proposedAmount.toFixed(2), "52.50");
        assert.equal(exceptionCase.automatic, false, "Admin cancellation must not be marked automatic");

        // 5. Verify Ledger Entries
        const ledger = updatedBooking.ledgerEntries;
        const reversal = ledger.find((e) => e.type === "REVERSAL");
        assert.ok(reversal, "Must post REVERSAL of original B2B charge");
        assert.equal(reversal.signedAmount.toFixed(2), "-105.00");

        const cancellationCharge = ledger.find((e) => e.type === "CANCELLATION_CHARGE");
        assert.ok(cancellationCharge, "Must post CANCELLATION_CHARGE exactly once");
        assert.equal(cancellationCharge.signedAmount.toFixed(2), "52.50");
        assert.equal(cancellationCharge.origin, "PLATFORM_ADMIN");

        // Net obligation on booking
        const netSum = ledger.reduce((sum, e) => sum + Number(e.signedAmount.toFixed(2)), 0);
        assert.equal(netSum.toFixed(2), "52.50", "Net booking obligation must be exactly +$52.50");

        // 6. Test Idempotency: Retrying with same requestId returns prior correction without duplicates
        const secondCall = await corrections.correct(
          row.id,
          admin.id,
          {
            operation: "CHANGE_STATUS",
            targetStatus: "CANCELLED",
            expectedVersion: row.version,
            requestId,
            reason: "Completed tour cancellation after audit.",
            previewToken: preview.previewToken,
          },
          now
        );
        assert.equal(secondCall.id, result.id);

        const ledgerCount = await db.ledgerEntry.count({ where: { bookingId: row.id } });
        assert.equal(ledgerCount, 3, "No duplicate ledger entries on idempotent replay");
      }
    );

    await t.test(
      "Advance cancellation (>= 24h) evaluates to free ($0.00) in both preview and execution",
      async () => {
        const booking = await db.booking.create({
          data: {
            partnerCompanyId: company.id,
            productId: product.id,
            approvalStatus: "CONFIRMED",
            completionStatus: "NOT_READY",
            serviceDate: futureServiceDate,
            serviceStartsAt: futureStart,
            serviceEndsAt: futureEnd,
            adultCount: 1,
            officialReference: `FP-ADV-${randomUUID().slice(0, 8).toUpperCase()}`,
            customerCurrencyCode: "USD",
            settlementCurrencyCode: "USD",
            createdByUserId: partner.id,
            updatedByUserId: admin.id,
            commercialSnapshot: {
              create: {
                baseUsdAmount: "105.00",
                addonUsdAmount: "0.00",
                discountUsdAmount: "0.00",
                finalUsdAmount: "105.00",
                settlementAmount: "105.00",
                settlementCurrencyCode: "USD",
                unitsPerUsd: "1",
                confirmedByUserId: admin.id,
                details: {
                  travelerCounts: { adultCount: 1, childCount: 0, infantCount: 0 },
                  exceptionPolicy: {
                    serviceStartsAt: futureStart.toISOString(),
                    rules: [
                      {
                        kind: "CANCELLATION",
                        minimumHoursBeforeService: 24,
                        chargeKind: "NONE",
                        chargeValue: "0.00",
                      },
                      {
                        kind: "CANCELLATION",
                        minimumHoursBeforeService: 0,
                        chargeKind: "PERCENTAGE",
                        chargeValue: "50.00",
                      },
                    ],
                  },
                  requirements: { documents: [], hotelName: false, roomNumber: false },
                  lines: [{ kind: "BASE", code: "ADULT", quantity: 1, amountUsd: "105.00", totalUsd: "105.00" }],
                },
              },
            },
          },
        });

        await postLedgerEntry(db, {
          data: {
            bookingId: booking.id,
            partnerCompanyId: company.id,
            currencyCode: "USD",
            signedAmount: "105.00",
            type: "BOOKING_B2B_CHARGE",
            memo: "B2B charge",
            origin: "SYSTEM",
            postedAt: now,
            sourceEntityType: "BOOKING",
            sourceEntityId: booking.id,
            idempotencyKey: `b2b:${booking.id}`,
          },
        });

        const preview = await corrections.preview(
          booking.id,
          null,
          admin.id,
          {
            operation: "CHANGE_STATUS",
            targetStatus: "CANCELLED",
            expectedVersion: booking.version,
          },
          now
        );

        assert.equal(preview.cancellationFee, "0.00", "Advance cancellation fee must be 0");
        assert.equal(preview.balanceAdjustment, "-105.00");

        await corrections.correct(
          booking.id,
          admin.id,
          {
            operation: "CHANGE_STATUS",
            targetStatus: "CANCELLED",
            expectedVersion: booking.version,
            requestId: randomUUID(),
            reason: "Advance cancellation test",
            previewToken: preview.previewToken,
          },
          now
        );

        const ledger = await db.ledgerEntry.findMany({ where: { bookingId: booking.id } });
        const feeEntry = ledger.find((e) => e.type === "CANCELLATION_CHARGE");
        assert.equal(feeEntry, undefined, "No cancellation charge entry when fee is 0");

        const net = ledger.reduce((sum, e) => sum + Number(e.signedAmount.toFixed(2)), 0);
        assert.equal(net.toFixed(2), "0.00", "Net obligation must be $0.00");
      }
    );

    await t.test(
      "Cancelled booking restoration reverses cancellation charge and restores obligation cleanly",
      async () => {
        const row = await createCompletedBookingWithFrozenFutureDate();

        // 1. Cancel
        const cancelPreview = await corrections.preview(
          row.id,
          null,
          admin.id,
          {
            operation: "CHANGE_STATUS",
            targetStatus: "CANCELLED",
            expectedVersion: row.version,
          },
          now
        );

        await corrections.correct(
          row.id,
          admin.id,
          {
            operation: "CHANGE_STATUS",
            targetStatus: "CANCELLED",
            expectedVersion: row.version,
            requestId: randomUUID(),
            reason: "Cancel prior to restoration test",
            previewToken: cancelPreview.previewToken,
          },
          now
        );

        // 2. Prepare Restoration
        const ctx = await corrections.context(row.id, null, admin.id, now);
        const restoreInput = {
          operation: "RESTORE_GUESTS" as const,
          targetStatus: "COMPLETED" as const,
          expectedVersion: ctx.bookingVersion,
          restorations: ctx.cases.map((c) => ({
            caseId: c.id,
            travelerKeys: c.travelers.map((g) => g.key),
          })),
        };

        const restorePreview = await corrections.preview(row.id, null, admin.id, restoreInput, now);
        assert.equal(restorePreview.fundingSource, "COMMERCIAL_CREDIT");
        assert.equal(restorePreview.wallet, null, "Wallet must be null for Commercial Credit");
        assert.equal(restorePreview.restoredEntitlement, "105.00");
        assert.equal(restorePreview.reversedCancellationFee, "52.50");

        // 3. Execute Restoration
        await corrections.correct(
          row.id,
          admin.id,
          {
            ...restoreInput,
            requestId: randomUUID(),
            reason: "Restoring completed tour after cancellation",
            previewToken: restorePreview.previewToken,
          },
          now
        );

        const restoredBooking = await db.booking.findUniqueOrThrow({
          where: { id: row.id },
          include: { exceptionCases: true, ledgerEntries: true },
        });

        assert.equal(restoredBooking.exceptionStatus, "NONE");
        assert.equal(restoredBooking.completionStatus, "COMPLETED");

        // The cancellation case must now be marked RESTORED
        const restoredCase = restoredBooking.exceptionCases[0]!;
        assert.equal(restoredCase.status, "RESTORED");

        // Active ledger entries: cancellation charge was reversed
        const ledger = restoredBooking.ledgerEntries;
        const reversedEntries = new Set(ledger.map((e) => e.reversalOfId).filter(Boolean));
        const activeEntries = ledger.filter((e) => !reversedEntries.has(e.id));

        // When restored to COMPLETED, partner settlement review handles the active tour
        // The cancellation charge is reversed:
        const feeReversal = ledger.find((e) => e.type === "REVERSAL" && e.signedAmount.toFixed(2) === "-52.50");
        assert.ok(feeReversal, "Cancellation fee must be reversed upon restoration");
      }
    );
  } finally {
    await db.$disconnect();
  }
});
