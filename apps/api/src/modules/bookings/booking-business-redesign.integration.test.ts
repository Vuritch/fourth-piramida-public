import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
const url = process.env["TEST_DATABASE_URL"];
const isolated = Boolean(url && /^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema") ?? ""));
test("confirmed changes, per-person cancellations and requirement deadlines preserve immutable finances", { skip: !isolated }, async () => {
  process.env["DATABASE_URL"] = url!;
  const { database } = await import("../../database.js");
  const { BookingLifecycleService } = await import("./booking-lifecycle.service.js");
  const { BookingAmendmentService } = await import("./booking-amendment.service.js");
  const { BookingExceptionService } = await import("./booking-exception.service.js");
  const { BookingRequirementsService } = await import("./booking-requirements.service.js");
  const { BookingCompletionService } = await import("../finance/booking-completion.service.js");
  const { decisionCharge, affectedEntitlement, cancellationIsFree } = await import("./booking-cancellation-policy.js");
  const tag = `BIZ_${randomUUID().replaceAll("-", "").toUpperCase()}`;
  const partner = await database.partnerCompany.create({ data: { legalName: tag, status: "ACTIVE" } });
  const other = await database.partnerCompany.create({ data: { legalName: `${tag} other`, status: "ACTIVE" } });
  const admin = await database.user.create({ data: { name: "Business admin", email: `${tag}@example.invalid`, role: "PLATFORM_ADMIN" } });
  const operator = await database.user.create({ data: { name: "Business partner", email: `${tag}-partner@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: partner.id } });
  const category = await database.productCategory.create({ data: { name: tag, code: tag } });
  const product = await database.product.create({ data: { code: tag, name: tag, categoryId: category.id, serviceLocation: "Cairo", bookingUnit: "PER_PERSON", durationMinutes: 120, status: "PUBLISHED",
    availabilityPolicy: { create: { serviceMode: "DATE_ONLY", timeZone: "Africa/Cairo", localStartTime: "09:00", capacityMode: "UNLIMITED" } },
    operatingSeasons: { create: { startDate: new Date(Date.now() - 86400000), endDate: new Date(Date.now() + 365 * 86400000), weekdays: [0,1,2,3,4,5,6] } },
    basePrices: { create: [{ chargeUnit: "ADULT", amount: "100.00", createdByUserId: admin.id }, { chargeUnit: "CHILD", amount: "50.00", createdByUserId: admin.id }, { chargeUnit: "INFANT", amount: "10.00", createdByUserId: admin.id }] },
    exceptionRules: { create: { kind: "CANCELLATION", minimumHoursBeforeService: 0, chargeKind: "FIXED_USD", chargeValue: "20.00", adultFeeUsd: "20.00", childFeeUsd: "10.00", infantFeeUsd: "0.00" } } } });
  const lifecycle = new BookingLifecycleService(), amendments = new BookingAmendmentService(), exceptions = new BookingExceptionService(), requirements = new BookingRequirementsService();
  async function confirmed(adultCount = 2, childCount = 1, infantCount = 1, roomNumber: string | null = "405") {
    const serviceDate = new Date(new Date(Date.now() + 7 * 86400000).toISOString().slice(0,10));
    const booking = await database.booking.create({ data: { productId: product.id, partnerCompanyId: partner.id, serviceDate, adultCount, childCount, infantCount,
      businessRulesVersion: 2, approvalStatus: "SUBMITTED", pickupHotelName: "Typed hotel", roomNumber,
      leadGuestName: "Leader only", leadGuestPhone: "+201000000000", customerCurrencyCode: "USD", expectedFpCollectionAmount: "0.00", settlementCurrencyCode: "USD", requestedCapacityUnits: 1,
      createdByUserId: operator.id, updatedByUserId: operator.id,
      capacityReservation: { create: { productId: product.id, serviceDate, capacityMode: "UNLIMITED", units: adultCount + childCount + infantCount, status: "HELD" } } } });
    return (await lifecycle.confirm(booking.id, admin.id)).booking;
  }
  try {
    const direct = await confirmed(2, 0, 0);
    const directSnapshot = JSON.stringify(await database.bookingCommercialSnapshot.findUnique({ where: { bookingId: direct.id } }));
    await assert.rejects(amendments.apply(direct.id, direct.version, { roomNumber: "901" }, operator.id, "Update the assigned guest room", undefined, undefined, other.id), /not found/);
    await assert.rejects(amendments.apply(direct.id, direct.version, { customerCollectionMode: "FOURTH_PIRAMIDA" }, operator.id, "Change who collects the guest payment", undefined, undefined, partner.id), /positive expected/);
    await assert.rejects(amendments.apply(direct.id, direct.version, { customerCollectionMode: "FOURTH_PIRAMIDA", expectedFpCollectionAmount: "240.00", customerCurrencyCode: "USD" }, operator.id, "Change who collects the guest payment", undefined, undefined, partner.id), /Partner booking changes require admin review/);
    const detailsRequest = await amendments.request(direct.id, partner.id, direct.version, { roomNumber: "901", passengers: [{ ordinal: 0, name: "Optional adult label" }] }, operator.id, "Update the assigned guest room");
    assert.notEqual((await database.booking.findUniqueOrThrow({ where: { id: direct.id } })).roomNumber, "901");
    const detailsImpact = await amendments.impact(direct.id, detailsRequest.id);
    await amendments.decide(direct.id, detailsRequest.id, admin.id, true, "Approve the reviewed guest room and name correction", detailsImpact.previewToken);
    const directUpdated = await database.booking.findUniqueOrThrow({ where: { id: direct.id } });
    assert.equal(directUpdated.roomNumber, "901");
    assert.deepEqual(directUpdated.passengers, [{ ordinal: 0, name: "Optional adult label" }]);
    assert.equal(await database.bookingAmendment.count({ where: { bookingId: direct.id, status: "PENDING" } }), 0);
    assert.equal(JSON.stringify(await database.bookingCommercialSnapshot.findUnique({ where: { bookingId: direct.id } })), directSnapshot);
    assert.ok(await database.notification.count({ where: { recipientUserId: admin.id, title: "Booking change awaiting approval" } }));
    await assert.rejects(amendments.apply(direct.id, direct.version, { roomNumber: "902" }, operator.id, "Change the assigned guest room again", undefined, undefined, partner.id), /changed/);
    await amendments.apply(direct.id, directUpdated.version, { customerCollectionMode: "FOURTH_PIRAMIDA", expectedFpCollectionAmount: "240.00", customerCurrencyCode: "USD" }, admin.id, "Fourth Piramida will collect the guest payment", undefined, undefined, null);
    const collected = await database.booking.findUniqueOrThrow({ where: { id: direct.id } });
    const directMethod = await database.paymentMethod.upsert({ where: { code: "BIZ_CASH" }, update: {}, create: { code: "BIZ_CASH", name: "Business cash", forCustomerCollection: true, createdByUserId: admin.id } });
    await database.bookingCustomerCollection.create({ data: { bookingId: direct.id, collector: "FOURTH_PIRAMIDA", kind: "PAYMENT", currencyCode: "USD", signedAmount: "20.00", methodCode: directMethod.code, recordedByUserId: admin.id, occurredAt: new Date() } });
    await assert.rejects(amendments.apply(direct.id, collected.version, { customerCollectionMode: "PARTNER" }, admin.id, "Change the collector after receiving a payment", undefined, undefined, null), /collector cannot change/);
    assert.equal((await database.booking.findUniqueOrThrow({ where: { id: direct.id } })).customerCollectionMode, "FOURTH_PIRAMIDA");
    const booking = await confirmed(2, 0, 0);
    await assert.rejects(exceptions.postAutomaticCancellation(booking.id), /Only an automatically cancelled booking/);
    await assert.rejects(exceptions.postAutomaticCancellation(randomUUID()), /not found/);
    const original = JSON.stringify(await database.bookingCommercialSnapshot.findUnique({ where: { bookingId: booking.id } }));
    await assert.rejects(amendments.request(booking.id, other.id, booking.version, { roomNumber: "406" }, operator.id, "Partner requested a different room"), /not found/);
    const request = await amendments.request(booking.id, partner.id, booking.version, { roomNumber: "406", adultCount: 3 }, operator.id, "Add one traveler and update hotel room");
    const currentVersion = (await database.booking.findUniqueOrThrow({ where: { id: booking.id } })).version;
    await assert.rejects(amendments.request(booking.id, partner.id, currentVersion, { notes: "Other change" }, operator.id, "Another requested booking change"), /already waiting/);
    await assert.rejects(amendments.apply(booking.id, currentVersion, { roomNumber: "407" }, operator.id, "Direct room edit while amendment is pending", undefined, undefined, partner.id), /Partner booking changes require admin review/);
    assert.equal((await database.booking.findUniqueOrThrow({ where: { id: booking.id } })).approvalStatus, "CONFIRMED");
    assert.equal((await database.capacityReservation.findUniqueOrThrow({ where: { bookingId: booking.id } })).status, "CONFIRMED");
    await amendments.decide(booking.id, request.id, admin.id, true, "Approved additional traveler and room update");
    const edited = await database.booking.findUniqueOrThrow({ where: { id: booking.id } });
    assert.equal(edited.adultCount, 3); assert.equal(edited.roomNumber, "406");
    assert.equal((await database.capacityReservation.findUniqueOrThrow({ where: { bookingId: booking.id } })).units, 3);
    assert.equal(JSON.stringify(await database.bookingCommercialSnapshot.findUnique({ where: { bookingId: booking.id } })), original);
    assert.equal((await lifecycle.detail(booking.id, partner.id)).commercialSnapshot?.settlementAmount.toFixed(2), "300.00");
    await assert.rejects(database.bookingCommercialRevision.updateMany({ where: { bookingId: booking.id }, data: { settlementAmount: "1.00" } }), /immutable/);
    assert.ok(await database.notification.count({ where: { recipientUserId: operator.id, title: "Room updated by admin", deepLink: `/partner/bookings?bookingId=${booking.id}` } }));
    const rejected = await amendments.request(booking.id, partner.id, edited.version, { roomNumber: "407" }, operator.id, "Request another room number change");
    await amendments.decide(booking.id, rejected.id, admin.id, false, "The hotel room remains correctly assigned");
    assert.equal((await database.booking.findUniqueOrThrow({ where: { id: booking.id } })).roomNumber, "406");
    assert.ok(await database.notification.count({ where: { recipientUserId: operator.id, title: "Booking change rejected" } }));
    const start = edited.serviceStartsAt!;
    assert.equal(cancellationIsFree(start, new Date(start.getTime() - 86400000)), true);
    assert.equal(cancellationIsFree(start, new Date(start.getTime() - 86400000 + 1)), false);
    const early = await confirmed();
    await database.booking.update({ where: { id: early.id }, data: { passengers: [{ ordinal: 0, name: "Adult stays" }, { ordinal: 1, name: "Adult cancelled" }, { ordinal: 2, name: "Child stays", ageYears: 8 }, { ordinal: 3, name: "Infant stays" }] } });
    const earlyCase = await exceptions.request(early.id, partner.id, "CANCELLATION", operator.id, "", { adultCount: 1, childCount: 0, infantCount: 0 }, new Date(early.serviceStartsAt!.getTime() - 86400000), undefined, { travelerOrdinals: [1], expectedVersion: early.version });
    assert.equal(earlyCase.automatic, true); assert.equal(earlyCase.finalAmount?.toFixed(2), "0.00"); assert.equal(earlyCase.status, "APPLIED");
    const remaining = await database.booking.findUniqueOrThrow({ where: { id: early.id } });
    assert.equal(remaining.adultCount, 1); assert.equal(remaining.exceptionStatus, "NONE"); assert.equal(remaining.cancelledEntitlementAmount.toFixed(2), "100.00");
    assert.deepEqual(remaining.passengers, [{ ordinal: 0, name: "Adult stays" }, { ordinal: 1, name: "Child stays", ageYears: 8 }, { ordinal: 2, name: "Infant stays" }]);
    assert.equal((await database.capacityReservation.findUniqueOrThrow({ where: { bookingId: early.id } })).units, 3);
    assert.equal(await database.ledgerEntry.count({ where: { bookingId: early.id } }), 0);
    assert.ok(await database.notification.count({ where: { recipientUserId: admin.id, title: "Booking cancellation applied automatically" } }));
    const lateAt = new Date(early.serviceStartsAt!.getTime() - 3600000);
    await assert.rejects(exceptions.request(early.id, partner.id, "CANCELLATION", operator.id, "", { adultCount: 0, childCount: 1, infantCount: 0 }, lateAt, undefined, { travelerOrdinals: [1], expectedVersion: remaining.version }), /Explain/);
    const late = await exceptions.request(early.id, partner.id, "CANCELLATION", operator.id, "Cancel child due to medical issue", { adultCount: 0, childCount: 1, infantCount: 0 }, lateAt, undefined, { travelerOrdinals: [1], expectedVersion: remaining.version });
    assert.equal(late.proposedAmount.toFixed(2), "10.00"); assert.equal(late.affectedEntitlementAmount?.toFixed(2), "50.00");
    const earlyVersion = (await database.booking.findUniqueOrThrow({ where: { id: early.id }, select: { version: true } })).version;
    await assert.rejects(exceptions.decide(early.id, admin.id, "OVERRIDE", null, "5.00", undefined, { caseId: late.id, expectedVersion: earlyVersion }), /reason/);
    await exceptions.decide(early.id, admin.id, "OVERRIDE", "Reduce the configured fee due to illness", null, { mode: "PERCENTAGE", value: "10.00" }, { caseId: late.id, expectedVersion: earlyVersion });
    assert.equal((await database.bookingExceptionCase.findUniqueOrThrow({ where: { id: late.id } })).finalAmount?.toFixed(2), "5.00");
    const after = await database.booking.findUniqueOrThrow({ where: { id: early.id } });
    assert.equal(after.childCount, 0); assert.equal(after.cancelledEntitlementAmount.toFixed(2), "150.00");
    const finish = new Date(Date.now()-1000);
    await database.booking.update({ where: { id: early.id }, data: { serviceStartsAt: new Date(finish.getTime()-7200000), serviceEndsAt: finish } });
    const completion = new BookingCompletionService(); await completion.markReady(early.id, admin.id); await completion.complete(early.id, admin.id);
    const sum = await database.ledgerEntry.aggregate({ where: { bookingId: early.id }, _sum: { signedAmount: true } });
    assert.equal(sum._sum.signedAmount?.toFixed(2), "115.00"); // remaining adult+infant 110 plus child cancellation fee 5
    await completion.complete(early.id, admin.id); assert.equal(await database.ledgerEntry.count({ where: { bookingId: early.id } }), 2);
    const counts = { adultCount: 1, childCount: 1, infantCount: 1 };
    for (const [option, expected] of [[{ mode: "FREE" },0n],[{ mode: "FIXED",value:"8.00" },2400n],[{ mode: "CUSTOM",value:"9.00" },900n],[{ mode:"PERCENTAGE",value:"25.00" },2500n],[{ mode:"FULL" },10000n],[{ mode:"REDUCTION",value:"5.00" },1500n],[{ mode:"AGE_FEES",adultFeeUsd:"10.00",childFeeUsd:"5.00",infantFeeUsd:"0.00" },1500n],[{ mode:"POLICY" },2000n]] as const)
      assert.equal(decisionCharge(option,2000n,10000n,"1.00000000",counts),expected);
    assert.equal(affectedEntitlement({}, counts, { adultCount:1,childCount:0,infantCount:0 }, 100n),33n);
    const urgent = await confirmed(1,0,0,null);
    const deadline = new Date(urgent.serviceStartsAt!.getTime()-12*3600000);
    assert.equal(await requirements.process(urgent.id,new Date(deadline.getTime()-1)),"PENDING");
    assert.equal(await requirements.process(urgent.id,deadline),"NOT_READY");
    const notifications = await database.notification.count({ where: { recipientUserId: operator.id, title: "Required booking details missing before the tour time slot" } });
    assert.ok(notifications > 0);
    await requirements.process(urgent.id,deadline); assert.equal(await database.notification.count({ where: { recipientUserId: operator.id, title: "Required booking details missing before the tour time slot" } }),notifications);
    await assert.rejects(requirements.waive(urgent.id,"room-number",admin.id,"short"),/reason/);
    await requirements.waive(urgent.id,"room-number",admin.id,"Hotel confirms the room will be assigned on arrival");
    assert.equal(await requirements.process(urgent.id,urgent.serviceStartsAt!),"READY_WITH_WAIVER");
    assert.equal((await database.booking.findUniqueOrThrow({ where: { id: urgent.id } })).exceptionStatus,"NONE");
    const missing = await confirmed(2,1,1,null);
    assert.equal(await requirements.process(missing.id,new Date(missing.serviceStartsAt!.getTime()-12*3600000)),"NOT_READY");
    assert.equal(await requirements.process(missing.id,missing.serviceStartsAt!),"NOT_READY");
    const activeBooking = await database.booking.findUniqueOrThrow({ where: { id: missing.id } });
    assert.equal(activeBooking.approvalStatus, "CONFIRMED");
    assert.equal(activeBooking.exceptionStatus, "NONE");
    assert.equal(activeBooking.readinessStatus, "NOT_READY");
    assert.equal(activeBooking.financialPostedAt, null);
    assert.equal((await database.capacityReservation.findUniqueOrThrow({ where: { bookingId: missing.id } })).status, "CONFIRMED");
    assert.equal(await database.bookingExceptionCase.count({ where: { bookingId: missing.id } }), 0);

    const warningEvent = await database.administrativeAuditEvent.findFirstOrThrow({
      where: { entityId: missing.id, action: { startsWith: "REQUIREMENTS_WARNING_" } },
    });
    assert.ok(warningEvent);
    const departureNotices = await database.notification.findMany({
      where: { sourceEntityId: warningEvent.id, title: "Required booking details missing before the tour time slot" },
    });
    assert.ok(departureNotices.some((n) => n.recipientUserId === admin.id));
    assert.ok(departureNotices.some((n) => n.recipientUserId === operator.id));

    // Subsequent process is idempotent and preserves active state
    assert.equal(await requirements.process(missing.id, new Date(missing.serviceStartsAt!.getTime() + 60000)), "NOT_READY");
    assert.equal(await database.notification.count({ where: { sourceEntityId: warningEvent.id, title: "Required booking details missing before the tour time slot" } }), departureNotices.length);

    // Operational cancellation must survive a historical collection lacking FX.
    const blocked = await confirmed(1,0,0,null);
    await database.booking.update({ where: { id: blocked.id }, data: { customerCurrencyCode: "EUR" } });
    const method = await database.paymentMethod.create({ data: { code: tag, name: "Business fixture cash", isActive: true, forCustomerCollection: true, forPartnerPayment: false, forPartnerPayout: false, requiresReference: false, requiresReceipt: false, createdByUserId: admin.id } });
    const payment = await database.bookingCustomerCollection.create({ data: { bookingId: blocked.id, collector: "FOURTH_PIRAMIDA", kind: "PAYMENT", signedAmount: "40.00",
      currencyCode: "EUR", methodCode: method.code, occurredAt: new Date(), recordedByUserId: admin.id } });
    const at = blocked.serviceStartsAt!;
    const preview = await exceptions.preview(blocked.id, null, "CANCELLATION", at);
    await database.capacityReservation.updateMany({ where: { bookingId: blocked.id }, data: { status: "RELEASED" } });
    await database.booking.update({
      where: { id: blocked.id },
      data: { exceptionStatus: "CANCELLED", completionStatus: "NOT_READY", financialPostedAt: null, updatedAt: at, version: { increment: 1 } },
    });
    const blockedCase = await database.bookingExceptionCase.create({
      data: {
        bookingId: blocked.id, kind: "CANCELLATION", status: "APPLIED", finalAmount: preview.proposedCharge,
        decidedAt: at, decisionReason: "Automatic operational cancellation; finance awaits validation",
        requestNote: "Operational cancellation fixture",
        proposedAmount: preview.proposedCharge, currencyCode: preview.currencyCode,
        policySnapshot: { ...preview, beforeCounts: { adultCount: blocked.adultCount, childCount: blocked.childCount, infantCount: blocked.infantCount } },
        affectedAdultCount: preview.counts.adultCount, affectedChildCount: preview.counts.childCount, affectedInfantCount: preview.counts.infantCount,
        affectedEntitlementAmount: preview.confirmedB2bEntitlement, requestedById: null, automatic: true, requestedAt: at,
      },
    });
    assert.equal((await database.booking.findUniqueOrThrow({ where: { id: blocked.id } })).financialPostedAt,null);
    assert.equal((await database.capacityReservation.findUniqueOrThrow({ where: { bookingId: blocked.id } })).status,"RELEASED");
    assert.equal(await database.ledgerEntry.count({ where: { bookingId: blocked.id } }),0);
    await assert.rejects(exceptions.postAutomaticCancellation(blocked.id), /FX/);
    assert.equal((await database.bookingFinancialReview.findUniqueOrThrow({ where: { bookingId: blocked.id } })).status,"PENDING");
    const notices = await database.notification.count({ where: { recipientUserId: admin.id, title: "Cancelled booking finance needs review" } });
    await assert.rejects(exceptions.postAutomaticCancellation(blocked.id),/FX/);
    assert.equal(await database.notification.count({ where: { recipientUserId: admin.id, title: "Cancelled booking finance needs review" } }),notices);
    await database.bookingCustomerCollectionConversion.create({ data: { collectionId: payment.id, sourceSignedAmount: "40.00", sourceCurrencyCode: "EUR",
      settlementSignedAmount: "48.00", settlementCurrencyCode: "USD", unitsPerSource: "1.20000000", reason: "Verified historical EUR conversion for cancellation", approvedByUserId: admin.id } });
    await exceptions.postAutomaticCancellation(blocked.id); await exceptions.postAutomaticCancellation(blocked.id);
    assert.equal(await database.ledgerEntry.count({ where: { bookingId: blocked.id } }),3);
    assert.equal((await database.ledgerEntry.aggregate({ where: { bookingId: blocked.id }, _sum: { signedAmount: true } }))._sum.signedAmount?.toFixed(2),"-28.00");
    assert.equal((await database.bookingFinancialReview.findUniqueOrThrow({ where: { bookingId: blocked.id } })).status,"RESOLVED");
    // A fresh commercial revision prices the remaining party. Historical fees stay
    // in the ledger; carrying the old cancellation deduction would subtract twice.
    const rebased = await confirmed(2, 1, 0);
    const frozenBefore = JSON.stringify(await database.bookingCommercialSnapshot.findUnique({ where: { bookingId: rebased.id } }));
    const rebasedCase = await exceptions.request(rebased.id, partner.id, "CANCELLATION", operator.id, "One adult cannot attend this tour time slot", { adultCount: 1, childCount: 0, infantCount: 0 }, new Date(rebased.serviceStartsAt!.getTime() - 3600000), undefined, { travelerOrdinals: [0], expectedVersion: rebased.version });
    const rebasedVersion = (await database.booking.findUniqueOrThrow({ where: { id: rebased.id }, select: { version: true } })).version;
    await exceptions.decide(rebased.id, admin.id, "APPLY", "Apply the saved adult cancellation fee", null, undefined, { caseId: rebasedCase.id, expectedVersion: rebasedVersion });
    const reduced = await database.booking.findUniqueOrThrow({ where: { id: rebased.id } });
    assert.equal(reduced.cancelledEntitlementAmount.toFixed(2), "100.00");
    await amendments.apply(rebased.id, reduced.version, { adultCount: 2 }, admin.id, "Add a new adult to the remaining party");
    const revised = await database.booking.findUniqueOrThrow({ where: { id: rebased.id } });
    assert.equal(revised.cancelledEntitlementAmount.toFixed(2), "0.00");
    assert.equal((await lifecycle.detail(rebased.id, null)).commercialSnapshot?.settlementAmount.toFixed(2), "250.00");
    assert.equal(JSON.stringify(await database.bookingCommercialSnapshot.findUnique({ where: { bookingId: rebased.id } })), frozenBefore);
    await database.booking.update({ where: { id: rebased.id }, data: { serviceStartsAt: new Date(finish.getTime() - 7200000), serviceEndsAt: finish } });
    await completion.markReady(rebased.id, admin.id); await completion.complete(rebased.id, admin.id); await completion.complete(rebased.id, admin.id);
    assert.equal((await database.ledgerEntry.aggregate({ where: { bookingId: rebased.id }, _sum: { signedAmount: true } }))._sum.signedAmount?.toFixed(2), "270.00");
    assert.equal(await database.ledgerEntry.count({ where: { bookingId: rebased.id } }), 2);
    const priced = await confirmed(1,0,0);
    const priceFields = { priceAdjustment: { kind: "FULL_OVERRIDE" as const, value: "75.00", reason: "Approved special total tour price for partner" } };
    const pricePreview = await amendments.preview(priced.id,null,priced.version,priceFields);
    await database.productBasePrice.updateMany({ where: { productId: product.id, chargeUnit: "ADULT" }, data: { amount: "110.00" } });
    await assert.rejects(amendments.apply(priced.id,priced.version,priceFields,admin.id,"Approve the negotiated tour price",undefined,pricePreview.previewToken),/preview changed/);
    await database.productBasePrice.updateMany({ where: { productId: product.id, chargeUnit: "ADULT" }, data: { amount: "100.00" } });
    await amendments.apply(priced.id,priced.version,priceFields,admin.id,"Approve the negotiated tour price",undefined,pricePreview.previewToken);
    const newPriced = await database.booking.findUniqueOrThrow({ where: { id: priced.id } });
    await amendments.apply(priced.id,newPriced.version,{adultCount:2},admin.id,"Add a traveler retaining the agreed price");
    assert.equal((await lifecycle.detail(priced.id,null)).commercialSnapshot?.settlementAmount.toFixed(2),"75.00");
    const frozenRule = await database.productDocumentRequirement.create({ data: { productId: product.id, code: "PASS", title: "Passport", scope: "PASSENGER", isRequired: true, allowedMimeTypes: ["application/pdf"], maxSizeBytes: 100000 } });
    const documented = await confirmed(1,0,0);
    await database.productDocumentRequirement.update({ where: { id: frozenRule.id }, data: { isActive: false, visibility: "PLATFORM_ONLY", title: "Changed future document" } });
    const { BookingDocumentService } = await import("./booking-document.service.js");
    const documents = new BookingDocumentService({ put: async () => undefined, get: async () => Buffer.from("%PDF-1.7\n"), remove: async () => undefined });
    assert.equal((await documents.context(documented.id,partner.id)).requirements[0]?.title,"Passport");
    assert.equal((await documents.missingRequired(documented.id,partner.id))[0]?.code,"PASS");
    const uploaded = await documents.upload({ bookingId: documented.id, scopePartnerCompanyId: partner.id, actorId: operator.id, code: "PASS", passengerOrdinal: 0,
      fileName: "passport.pdf", declaredMimeType: "application/pdf", bytes: Buffer.from("%PDF-1.7\n") });
    assert.equal(uploaded.reviewStatus,"APPROVED");
    assert.equal((await documents.missingRequired(documented.id,partner.id)).length,0);
    await database.productDocumentRequirement.update({ where: { id: frozenRule.id }, data: { isActive: true, visibility: "PARTNER_AND_PLATFORM", title: "Passport", isRequired: false, adultRequirement: "OPTIONAL", childRequirement: "OPTIONAL", infantRequirement: "OPTIONAL" } });
    const remapped = await confirmed(2,1,1);
    const files = [];
    for (const ordinal of [0,1,2,3]) files.push(await documents.upload({ bookingId: remapped.id, scopePartnerCompanyId: partner.id, actorId: operator.id, code: "PASS", passengerOrdinal: ordinal,
      fileName: `traveler-${ordinal}.pdf`, declaredMimeType: "application/pdf", bytes: Buffer.from("%PDF-1.7\n") }));
    await exceptions.request(remapped.id, partner.id, "CANCELLATION", operator.id, "", { adultCount: 1, childCount: 0, infantCount: 0 }, new Date(remapped.serviceStartsAt!.getTime() - 86400000), undefined, { travelerOrdinals: [0], expectedVersion: remapped.version });
    const surviving = await documents.list(remapped.id, partner.id);
    assert.deepEqual(surviving.map((file) => [file.id, file.passengerOrdinal]), [[files[1]!.id,0],[files[2]!.id,1],[files[3]!.id,2]]);
    assert.ok((await database.bookingDocument.findUniqueOrThrow({ where: { id: files[0]!.id } })).deletedAt);
    const pastBooking = await database.booking.update({ where: { id: booking.id }, data: { serviceStartsAt:new Date(Date.now()-1) } });
    await assert.rejects(amendments.apply(booking.id,pastBooking.version,{roomNumber:"999"},admin.id,"Trying to edit after scheduled tour time slot"),/stop when the tour time slot starts/);
  } finally {
    // Retain immutable booking/finance/audit fixtures in the isolated schema, but
    // archive their product so they cannot affect language publishing coverage.
    await database.product.updateMany({ where: { code: { startsWith: "BIZ_" } }, data: { status:"UNPUBLISHED" } });
    await database.$disconnect();
  }
});
