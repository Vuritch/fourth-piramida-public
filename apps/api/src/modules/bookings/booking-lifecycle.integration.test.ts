import { cleanupOwnedUsers } from "../../test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const testUrl = process.env["TEST_DATABASE_URL"];
const schema = testUrl ? new URL(testUrl).searchParams.get("schema") : null;
const isolated = Boolean(schema && /^fp_test_[a-z0-9_]+$/.test(schema));

test("booking submission and confirmation lock capacity, reference, B2B snapshot, and ledger atomically",
  { skip: !isolated }, async () => {
    if (!testUrl || !schema) throw new Error("An isolated TEST_DATABASE_URL is required.");
    process.env["DATABASE_URL"] = testUrl;
    const { database } = await import("../../database.js");
    const { BookingLifecycleService, BookingLifecycleConflictError, BookingLifecycleNotFoundError } =
      await import("./booking-lifecycle.service.js");
    const { PartnerLedgerService } = await import("../finance/partner-ledger.service.js");
    const { ProductExceptionRuleService } = await import("./product-exception-rule.service.js");
    const { BookingExceptionService } = await import("./booking-exception.service.js");
    const { BookingPickupAssignmentService, BookingPickupAssignmentConflictError } =
      await import("./booking-pickup-assignment.service.js");
    const { BookingAdminCorrectionService, BookingAdminCorrectionConflictError,
      BookingAdminCorrectionNotFoundError } = await import("./booking-admin-correction.service.js");
    const { BookingPassengerConflictError, protectBookingPassengers } = await import("./booking-passengers.js");
    const service = new BookingLifecycleService();
    const adminCorrections = new BookingAdminCorrectionService();
    const exceptions = new BookingExceptionService();
    const pickups = new BookingPickupAssignmentService();
    const suffix = randomUUID().replaceAll("-", "");
    const serviceDate = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
    const seasonStart = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const seasonEnd = new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10);
    let partnerId: string | undefined;
    let otherPartnerId: string | undefined;
    let userId: string | undefined;
    let categoryId: string | undefined;
    let productId: string | undefined;
    let requirementId: string | undefined;
    const bookingIds: string[] = [];
    try {
      const partner = await database.partnerCompany.create({ data: { legalName: `Lifecycle ${suffix}`, status: "ACTIVE" } });
      partnerId = partner.id;
      otherPartnerId = (await database.partnerCompany.create({ data: { legalName: `Other ${suffix}`, status: "ACTIVE" } })).id;
      userId = (await database.user.create({ data: { name: "Lifecycle admin", email: `life-${suffix}@example.invalid`,
        role: "PLATFORM_ADMIN", emailVerified: true } })).id;
      categoryId = (await database.productCategory.create({ data: { code: `LIFE_${suffix.toUpperCase()}`,
        name: "Lifecycle test" } })).id;
      productId = (await database.product.create({ data: { code: `LIFE_${suffix.toUpperCase()}`,
        name: "Lifecycle product", categoryId, serviceLocation: "Cairo", bookingUnit: "PER_GROUP",
        durationMinutes: 150, status: "PUBLISHED" } })).id;
      await database.productAvailabilityPolicy.create({ data: { productId, serviceMode: "DATE_ONLY",
        timeZone: "Africa/Cairo", localStartTime: "09:00", capacityMode: "UNLIMITED", defaultCapacity: null } });
      await database.productDateOverride.create({ data: { productId,
        serviceDate: new Date(`${serviceDate}T00:00:00Z`), state: "OPEN", capacityLimit: 4 } });
      await database.productOperatingSeason.create({ data: { productId,
        startDate: new Date(`${seasonStart}T00:00:00Z`), endDate: new Date(`${seasonEnd}T00:00:00Z`),
        weekdays: [0, 1, 2, 3, 4, 5, 6] } });
      await database.productBasePrice.create({ data: { productId, chargeUnit: "UNIT", amount: "100.00",
        createdByUserId: userId } });
      await new ProductExceptionRuleService().replace(productId, [
        { kind: "CANCELLATION", minimumHoursBeforeService: 0, chargeKind: "PERCENTAGE", chargeValue: "50.00" },
      ], userId);
      requirementId = (await database.productDocumentRequirement.create({ data: { productId,
        code: "TRAVEL_DOC", title: "Travel document", scope: "BOOKING", isRequired: true,
        allowMultiple: false, allowedMimeTypes: ["application/pdf"], maxSizeBytes: 100000,
        visibility: "PARTNER_AND_PLATFORM" } })).id;
      async function makeDraft(reference: string) {
        const booking = await database.booking.create({ data: { partnerCompanyId: partnerId!, productId: productId!,
          serviceDate: new Date(`${serviceDate}T00:00:00Z`), adultCount: 2,
          leadGuestName: "Omar Guest", leadGuestPhone: "+201234567890",
          partnerReference: reference, settlementCurrencyCode: "USD",
          customerCurrencyCode: "USD", customerSellingAmount: "140.00",
          pickupHotelName: "Marriott Mena House",
          createdByUserId: userId!, updatedByUserId: userId! } });
        bookingIds.push(booking.id);
        return booking;
      }
      const draft = await makeDraft("BOOKING-ONE");
      const legacy = await database.booking.create({ data: { partnerCompanyId: partnerId, productId,
        approvalStatus: "SUBMITTED", serviceDate: new Date(`${serviceDate}T00:00:00Z`), adultCount: 5,
        leadGuestName: "Legacy missing hold", settlementCurrencyCode: "USD",
        createdByUserId: userId, updatedByUserId: userId } });
      bookingIds.push(legacy.id);
      await assert.rejects(service.confirm(legacy.id, userId), /no active capacity hold/);
      assert.equal(await database.capacityReservation.findUnique({ where: { bookingId: legacy.id } }), null);
      assert.equal(await database.bookingCommercialSnapshot.findUnique({ where: { bookingId: legacy.id } }), null);
      assert.equal((await database.booking.findUniqueOrThrow({ where: { id: legacy.id } })).approvalStatus, "SUBMITTED");
      assert.equal((await service.quote(draft.id, partnerId)).finalUsdAmount, "100.00");
      await assert.rejects(service.submit(draft.id, partnerId, 1, false, userId), BookingLifecycleConflictError);
      assert.equal((await database.booking.findUniqueOrThrow({ where: { id: draft.id } })).officialReference, null);
      // A required passport may arrive later; submission and confirmation must still work.
      assert.equal(await database.bookingDocument.count({ where: { bookingId: draft.id } }), 0);
      const year = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Africa/Cairo", year: "numeric" }).format(new Date()));
      const sequenceBefore = await database.bookingReferenceCounter.findUnique({ where: { year } });
      const submitted = await service.submit(draft.id, partnerId, 0, false, userId);
      assert.match(submitted.officialReference ?? "", /^FP-\d{4}-[1-9]\d*$/);
      assert.equal(BigInt(submitted.officialReference!.split("-").at(-1)!),
        (sequenceBefore?.value ?? 0n) + 1n);
      assert.equal(submitted.approvalStatus, "SUBMITTED");
      assert.equal((await database.capacityReservation.findUniqueOrThrow({ where: { bookingId: draft.id } })).status, "HELD");
      await assert.rejects(service.detail(draft.id, otherPartnerId), BookingLifecycleNotFoundError);
      await database.product.update({ where: { id: productId }, data: { durationMinutes: null } });
      await assert.rejects(service.confirm(draft.id, userId), /Set the tour duration/);
      assert.equal(await database.bookingCommercialSnapshot.findUnique({ where: { bookingId: draft.id } }), null);
      assert.equal((await database.capacityReservation.findUniqueOrThrow({ where: { bookingId: draft.id } })).status, "HELD");
      await database.product.update({ where: { id: productId }, data: { durationMinutes: 150 } });
      const confirmed = await service.confirm(draft.id, userId);
      assert.equal(confirmed.quote.settlementAmount, "100.00");
      assert.equal(confirmed.booking.approvalStatus, "CONFIRMED");
      assert.equal(await database.bookingDocument.count({ where: { bookingId: draft.id } }), 0);
      assert.equal((await service.cursorPage(partnerId, null, 1, false,
        { serviceFrom: serviceDate, serviceTo: serviceDate })).total, 2);
      assert.equal((await service.cursorPage(partnerId, null, 1, false,
        { serviceTo: seasonStart })).total, 0);
      assert.equal((await database.capacityReservation.findUniqueOrThrow({ where: { bookingId: draft.id } })).status, "CONFIRMED");
      assert.equal(await new PartnerLedgerService().balance(partnerId, "USD", draft.id), "0.00");
      const assigned = await pickups.assign(draft.id, userId, { expectedVersion: confirmed.booking.version,
        pickupLocalTime: "08:00",
        pickupPartnerNote: "Please arrive ten minutes early", pickupInternalNote: "Blue bus",
        reason: "Operations assigned the confirmed pickup" });
      assert.equal(assigned.pickupLocalTime, "08:00");
      assert.equal((await pickups.detail(draft.id, partnerId)).pickupPartnerNote, "Please arrive ten minutes early");
      assert.equal((await pickups.detail(draft.id, partnerId)).pickupInternalNote, undefined);
      assert.equal((await pickups.detail(draft.id, null)).pickupInternalNote, "Blue bus");
      assert.equal("pickupInternalNote" in await service.detail(draft.id, partnerId), false);
      const platformDetail = await service.detail(draft.id, null);
      assert.equal("pickupInternalNote" in platformDetail && platformDetail.pickupInternalNote, "Blue bus");
      await assert.rejects(pickups.assign(draft.id, userId, { expectedVersion: confirmed.booking.version,
        pickupLocalTime: "08:15", pickupPartnerNote: null,
        pickupInternalNote: null, reason: "Trying a stale pickup version" }), BookingPickupAssignmentConflictError);
      const corrected = await adminCorrections.correct(draft.id, assigned.version,
        { roomNumber: "405" }, userId, "Guest moved to room 405 after confirmation");
      assert.equal(corrected.booking.roomNumber, "405");
      assert.equal((await adminCorrections.history(draft.id, partnerId))[0]?.reason,
        "Guest moved to room 405 after confirmation");
      await assert.rejects(adminCorrections.history(draft.id, otherPartnerId), BookingAdminCorrectionNotFoundError);
      await assert.rejects(adminCorrections.correct(draft.id, assigned.version,
        { roomNumber: "406" }, userId, "Stale operational correction attempt"), BookingAdminCorrectionConflictError);
      await assert.rejects(database.bookingAdminCorrectionEvent.update({ where: { id: corrected.event.id },
        data: { reason: "Tampered correction" } }));
      await assert.rejects(service.confirm(draft.id, userId), BookingLifecycleConflictError);
      const snapshot = await database.bookingCommercialSnapshot.findUniqueOrThrow({ where: { bookingId: draft.id } });
      assert.equal(confirmed.booking.serviceEndsAt!.getTime() - confirmed.booking.serviceStartsAt!.getTime(), 150 * 60000);
      const frozenTiming = (snapshot.details as { serviceTiming: { durationMinutes: number; timeZone: string } }).serviceTiming;
      assert.equal(frozenTiming.durationMinutes, 150);
      assert.equal(frozenTiming.timeZone, "Africa/Cairo");
      await database.product.update({ where: { id: productId }, data: { durationMinutes: 180 } });
      assert.equal((await database.booking.findUniqueOrThrow({ where: { id: draft.id } })).serviceEndsAt!.getTime(),
        confirmed.booking.serviceEndsAt!.getTime());
      await assert.rejects(database.bookingCommercialSnapshot.update({ where: { bookingId: draft.id },
        data: { settlementAmount: "1.00" } }));
      await assert.rejects(database.bookingCommercialSnapshot.delete({ where: { bookingId: draft.id } }));
      const second = await makeDraft("BOOKING-ONE");
      await database.bookingDocument.create({ data: { bookingId: second.id, requirementId,
        originalFileName: "test.pdf", mimeType: "application/pdf", byteSize: 10,
        storageKey: `${randomUUID()}.blob`, uploadedByUserId: userId } });
      await assert.rejects(service.submit(second.id, partnerId, 0, false, userId), BookingLifecycleConflictError);
      const repeated = await service.submit(second.id, partnerId, 0, true, userId);
      assert.equal(repeated.approvalStatus, "SUBMITTED");
      assert.equal((await database.bookingLifecycleEvent.findFirstOrThrow({ where: { bookingId: second.id } })).duplicateAcknowledged, true);
      const third = await makeDraft("BOOKING-THREE");
      await database.booking.update({ where: { id: third.id }, data: { leadGuestName: "Different Guest" } });
      await database.bookingDocument.create({ data: { bookingId: third.id, requirementId,
        originalFileName: "test.pdf", mimeType: "application/pdf", byteSize: 10,
        storageKey: `${randomUUID()}.blob`, uploadedByUserId: userId } });
      await assert.rejects(service.submit(third.id, partnerId, 0, false, userId), BookingLifecycleConflictError);
      assert.equal((await database.booking.findUniqueOrThrow({ where: { id: third.id } })).approvalStatus, "DRAFT");
      assert.equal((await database.booking.findUniqueOrThrow({ where: { id: third.id } })).officialReference, null);
      const changeRequested = await service.requestChanges(second.id, userId,
        "Correct the lead guest details", ["GUESTS"]);
      assert.equal(changeRequested.approvalStatus, "CHANGES_REQUESTED");
      assert.equal((await database.capacityReservation.findUniqueOrThrow({ where: { bookingId: second.id } })).status, "RELEASED");
      const revised = await service.submit(second.id, partnerId, changeRequested.version, true, userId);
      assert.equal(revised.approvalStatus, "RESUBMITTED");
      assert.equal(revised.officialReference, repeated.officialReference);
      assert.equal((await database.capacityReservation.findUniqueOrThrow({ where: { bookingId: second.id } })).status, "HELD");
      const rejected = await service.reject(second.id, userId, "Guest cancelled this request");
      assert.equal(rejected.approvalStatus, "REJECTED");
      assert.equal((await database.capacityReservation.findUniqueOrThrow({ where: { bookingId: second.id } })).status, "RELEASED");
      await database.product.update({ where: { id: productId }, data: {
        passengerNameMode: "REQUIRED", birthDateMode: "OPTIONAL" } });
      await database.productAgeBand.createMany({ data: [
        { productId, code: "INFANT", minAgeYears: 0, maxAgeYears: 1 },
        { productId, code: "CHILD", minAgeYears: 2, maxAgeYears: 11 },
        { productId, code: "ADULT", minAgeYears: 12, maxAgeYears: null },
      ] });
      await assert.rejects(service.submit(third.id, partnerId, 0, false, userId), BookingPassengerConflictError);
      assert.equal((await database.booking.findUniqueOrThrow({ where: { id: third.id } })).approvalStatus, "DRAFT");
      await database.booking.update({ where: { id: third.id }, data: { passengers: protectBookingPassengers([
        { ordinal: 0, name: "First Passenger", nationality: null, birthDate: "2010-01-01", identityNumber: null, identityExpiry: null },
        { ordinal: 1, name: "Second Passenger", nationality: null, birthDate: "2020-01-01", identityNumber: null, identityExpiry: null },
      ]) } });
      await assert.rejects(service.submit(third.id, partnerId, 0, false, userId), BookingPassengerConflictError);
      await database.booking.update({ where: { id: third.id }, data: { passengers: protectBookingPassengers([
        { ordinal: 0, name: "First Passenger", nationality: null, birthDate: "2010-01-01", identityNumber: null, identityExpiry: null },
        { ordinal: 1, name: "Second Passenger", nationality: null, birthDate: "2011-01-01", identityNumber: null, identityExpiry: null },
      ]) } });
      const thirdSubmitted = await service.submit(third.id, partnerId, 0, false, userId);
      assert.equal(thirdSubmitted.approvalStatus, "SUBMITTED");
      const adjustment = { kind: "PERCENT_DISCOUNT" as const, value: "10.00",
        reason: "Approved partner-specific commercial reduction" };
      await assert.rejects(service.confirm(third.id, userId, adjustment, {
        finalUsdAmount: "90.00", settlementAmount: "89.00", fxRateVersionId: null,
      }), /quote changed since the adjustment preview/);
      assert.equal(await database.bookingCommercialSnapshot.findUnique({ where: { bookingId: third.id } }), null);
      const adjustedConfirmation = await service.confirm(third.id, userId, adjustment, {
        finalUsdAmount: "90.00", settlementAmount: "90.00", fxRateVersionId: null,
      });
      assert.equal(adjustedConfirmation.quote.finalUsdAmount, "90.00");
      const adjustedSnapshot = await database.bookingCommercialSnapshot.findUniqueOrThrow({ where: { bookingId: third.id } });
      assert.equal(adjustedSnapshot.adjustmentKind, "PERCENT_DISCOUNT");
      assert.equal(adjustedSnapshot.adjustmentUsdAmount.toFixed(2), "-10.00");
      assert.equal(adjustedSnapshot.settlementAmount.toFixed(2), "90.00");
      assert.equal(adjustedSnapshot.adjustmentReason, adjustment.reason);
      await database.product.update({ where: { id: productId }, data: {
        passengerNameMode: "DISABLED", birthDateMode: "DISABLED" } });
      await database.productDateOverride.update({
        where: { productId_serviceDate: { productId, serviceDate: new Date(`${serviceDate}T00:00:00Z`) } },
        data: { capacityLimit: 10 },
      });
      const twins = await Promise.all([makeDraft("TWIN-ONE"), makeDraft("TWIN-TWO")]);
      for (const twin of twins) {
        await database.booking.update({ where: { id: twin.id }, data: { leadGuestName: "Twin Guest" } });
        await database.bookingDocument.create({ data: { bookingId: twin.id, requirementId,
          originalFileName: "test.pdf", mimeType: "application/pdf", byteSize: 10,
          storageKey: `${randomUUID()}.blob`, uploadedByUserId: userId } });
      }
      const simultaneous = await Promise.allSettled(twins.map((twin) =>
        service.submit(twin.id, partnerId!, 0, false, userId!)));
      assert.equal(simultaneous.filter((result) => result.status === "fulfilled").length, 1);
      assert.equal(simultaneous.filter((result) => result.status === "rejected" &&
        result.reason instanceof BookingLifecycleConflictError).length, 1);
      const rejectedTwin = twins.find((twin, index) => simultaneous[index]?.status === "rejected")!;
      assert.equal((await database.booking.findUniqueOrThrow({ where: { id: rejectedTwin.id } })).officialReference, null);
      assert.equal((await service.submit(rejectedTwin.id, partnerId, 0, true, userId)).approvalStatus, "SUBMITTED");
      assert.equal((await database.bookingCommercialSnapshot.findUniqueOrThrow({ where: { bookingId: draft.id } })).settlementAmount.toFixed(2), snapshot.settlementAmount.toFixed(2));
      await new ProductExceptionRuleService().replace(productId, [
        { kind: "CANCELLATION", minimumHoursBeforeService: 0, chargeKind: "NONE", chargeValue: "0.00" },
      ], userId);
      assert.equal((await exceptions.preview(draft.id, partnerId, "CANCELLATION")).proposedCharge, "0.00");
      const lateCancellationAt = new Date(confirmed.booking.serviceStartsAt!.getTime() - 3600000);
      assert.equal((await exceptions.preview(draft.id, partnerId, "CANCELLATION", lateCancellationAt)).proposedCharge, "50.00");
      const reviewedDraft = await database.booking.findUniqueOrThrow({ where: { id: draft.id } });
      const cancellation = await exceptions.request(draft.id, partnerId, "CANCELLATION", userId,
        "Customer requested cancellation before service", undefined, lateCancellationAt, undefined, undefined, undefined, undefined, undefined, reviewedDraft.version);
      assert.equal(cancellation.status, "PENDING");
      const draftVersion = (await database.booking.findUniqueOrThrow({ where: { id: draft.id }, select: { version: true } })).version;
      const decidedCancellation = await exceptions.decide(draft.id, userId, "APPLY", null, null, undefined, {
        caseId: cancellation.id,
        expectedVersion: draftVersion,
      });
      assert.equal(decidedCancellation.finalAmount?.toFixed(2), "50.00");
      assert.equal((await database.booking.findUniqueOrThrow({ where: { id: draft.id } })).exceptionStatus, "CANCELLED");
      assert.equal((await database.capacityReservation.findUniqueOrThrow({ where: { bookingId: draft.id } })).status, "RELEASED");
      assert.equal(await new PartnerLedgerService().balance(partnerId, "USD", draft.id), "50.00");
      await assert.rejects(exceptions.preview(draft.id, null, "NO_SHOW"), /Use cancellation/);
    } finally {
      const tableTriggers = [
        ["ledger_entries", "ledger_entries_immutable_guard"],
        ["booking_commercial_snapshots", "booking_financial_snapshot_no_update_delete"],
        ["booking_lifecycle_events", "booking_lifecycle_event_no_update_delete"],
        ["booking_exception_cases", "booking_exception_case_final_guard"],
        ["product_exception_rule_revisions", "product_exception_rule_revisions_immutable_guard"],
        ["booking_pickup_assignment_events", "booking_pickup_assignment_events_immutable_guard"],
        ["booking_admin_correction_events", "booking_admin_correction_events_immutable_guard"],
      ] as const;
      for (const [table, trigger] of tableTriggers) {
        await database.$executeRawUnsafe(`ALTER TABLE "${schema}"."${table}" DISABLE TRIGGER "${trigger}"`);
      }
      try {
        await database.ledgerEntry.deleteMany({ where: { bookingId: { in: bookingIds } } });
        await database.bookingCommercialSnapshot.deleteMany({ where: { bookingId: { in: bookingIds } } });
        await database.bookingLifecycleEvent.deleteMany({ where: { bookingId: { in: bookingIds } } });
        await database.bookingExceptionCase.deleteMany({ where: { bookingId: { in: bookingIds } } });
        await database.bookingPickupAssignmentEvent.deleteMany({ where: { bookingId: { in: bookingIds } } });
        await database.bookingAdminCorrectionEvent.deleteMany({ where: { bookingId: { in: bookingIds } } });
        if (productId) await database.productExceptionRuleRevision.deleteMany({ where: { productId } });
      } finally {
        for (const [table, trigger] of tableTriggers) {
          await database.$executeRawUnsafe(`ALTER TABLE "${schema}"."${table}" ENABLE TRIGGER "${trigger}"`);
        }
      }
      await database.bookingDocument.deleteMany({ where: { bookingId: { in: bookingIds } } });
      await database.capacityReservationEvent.deleteMany({ where: { bookingId: { in: bookingIds } } });
      await database.capacityReservation.deleteMany({ where: { bookingId: { in: bookingIds } } });
      await database.booking.deleteMany({ where: { id: { in: bookingIds } } });
      if (requirementId) await database.productDocumentRequirement.delete({ where: { id: requirementId } });
      if (productId) {
        await database.productBasePrice.deleteMany({ where: { productId } });
        await database.productExceptionRule.deleteMany({ where: { productId } });
        await database.product.delete({ where: { id: productId } });
      }
      if (categoryId) await database.productCategory.delete({ where: { id: categoryId } });
      if (userId) await cleanupOwnedUsers(database, "delete", { where: { id: userId } });
      if (partnerId) await database.partnerCompany.delete({ where: { id: partnerId } });
      if (otherPartnerId) await database.partnerCompany.delete({ where: { id: otherPartnerId } });
      await database.$disconnect();
    }
  });
