import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";

const url = process.env["TEST_DATABASE_URL"];
const isolated = Boolean(url && /^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema") ?? ""));
test("Partner corrections before confirmation and revisions of pending amendments", { skip: !isolated }, async t => {
  process.env["DATABASE_URL"] = url!;
  const { database: db, databaseSchemaSql } = await import("../../database.js");
  const { BookingWaitingEditService } = await import("./booking-waiting-edit.service.js");
  const { BookingLifecycleService } = await import("./booking-lifecycle.service.js");
  const { BookingAmendmentService } = await import("./booking-amendment.service.js");
  const { BookingActivityService } = await import("./booking-activity.service.js");
  const { BookingRequirementsService } = await import("./booking-requirements.service.js");
  const { BookingDocumentService } = await import("./booking-document.service.js");
  const waiting = new BookingWaitingEditService(), lifecycle = new BookingLifecycleService(), amendments = new BookingAmendmentService();
  const tag = `EDIT_${randomUUID().replaceAll("-", "").toUpperCase()}`, emailTag = tag.toLowerCase();
  const company = await db.partnerCompany.create({ data: { legalName: tag, status: "ACTIVE" } });
  const other = await db.partnerCompany.create({ data: { legalName: `${tag} other`, status: "ACTIVE" } });
  const admin = await db.user.create({ data: { name: "Editing admin", email: `${emailTag}@example.invalid`, role: "PLATFORM_ADMIN", emailVerified: true } });
  const partner = await db.user.create({ data: { name: "Editing partner", email: `${emailTag}-p@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: company.id, emailVerified: true } });
  const stranger = await db.user.create({ data: { name: "Other partner", email: `${emailTag}-s@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: other.id, emailVerified: true } });
  const category = await db.productCategory.create({ data: { code: tag, name: "Partner editing regression" } });
  const date = new Date(new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10)), products: string[] = [];
  async function tour(limit = 10000) {
    const value = await db.product.create({ data: { code: `${tag}_${products.length}`, name: `Correction tour ${products.length}`, status: "PUBLISHED",
      categoryId: category.id, bookingUnit: "PER_PERSON", serviceLocation: "Cairo", durationMinutes: 120, guideLanguageMode: "NONE",
      availabilityPolicy: { create: { serviceMode: "DATE_ONLY", timeZone: "Africa/Cairo", localStartTime: "09:00", capacityMode: "UNLIMITED" } },
      ...(limit < 10000 ? { dateOverrides: { create: { serviceDate: date, state: "OPEN", capacityLimit: limit } } } : {}),
      operatingSeasons: { create: { startDate: new Date(Date.now() - 86400000), weekdays: [0, 1, 2, 3, 4, 5, 6] } },
      basePrices: { create: [{ chargeUnit: "ADULT", amount: "100.00", createdByUserId: admin.id }, { chargeUnit: "CHILD", amount: "50.00", createdByUserId: admin.id }, { chargeUnit: "INFANT", amount: "0.00", createdByUserId: admin.id }] },
      exceptionRules: { create: { kind: "CANCELLATION", minimumHoursBeforeService: 0, chargeKind: "FIXED_USD", chargeValue: "20.00" } } } });
    products.push(value.id); return value;
  }
  const base = await tour();
  async function submitted(productId = base.id, adults = 2) {
    return db.booking.create({ data: { productId, partnerCompanyId: company.id, serviceDate: date, adultCount: adults,
      approvalStatus: "SUBMITTED", leadGuestName: "Original leader", leadGuestPhone: "+201000000000", pickupHotelName: "Original hotel", roomNumber: "101",
      guestLanguageCode: "en", settlementCurrencyCode: "USD", businessRulesVersion: 2, createdByUserId: partner.id, updatedByUserId: partner.id,
      passengers: [{ ordinal: 0, name: "Original traveler", identityNumber: "PRIVATE_IDENTITY_RETAINED" }],
      capacityReservation: { create: { productId, serviceDate: date, units: adults, capacityMode: "UNLIMITED", status: "HELD" } } } });
  }
  const saved = (id: string) => db.booking.findUniqueOrThrow({ where: { id }, include: { capacityReservation: true } });
  const commitment = async (id: string) => JSON.stringify({ booking: await saved(id), snapshot: await db.bookingCommercialSnapshot.findUnique({ where: { bookingId: id } }),
    revisions: await db.bookingCommercialRevision.findMany({ where: { bookingId: id } }), ledger: await db.ledgerEntry.findMany({ where: { bookingId: id } }) }, (key, value) => ["updatedAt"].includes(key) ? undefined : value);
  async function save(row: { id: string; version: number }, fields: Parameters<typeof waiting.preview>[3]) {
    const preview = await waiting.preview(row.id, company.id, row.version, fields);
    return waiting.save(row.id, company.id, row.version, fields, partner.id, undefined, preview.previewToken);
  }
  async function confirmed() { return (await lifecycle.confirm((await submitted()).id, admin.id)).booking; }
  async function request(row: { id: string; version: number }, fields: Parameters<typeof amendments.preview>[3] = { adultCount: 3 }) {
    return amendments.request(row.id, company.id, row.version, fields, partner.id, "Partner requested corrected traveler details");
  }
  async function revise(row: { id: string; version: number }, id: string, fields: Parameters<typeof amendments.preview>[3]) {
    const preview = await amendments.preview(row.id, company.id, row.version, fields);
    return amendments.revise(row.id, id, company.id, row.version, fields, partner.id, "Partner corrected the latest requested changes", preview.previewToken);
  }
  async function failAudit(work: () => Promise<unknown>, action: string) {
    await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION ${databaseSchemaSql}.fail_edit_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='${action}' THEN RAISE EXCEPTION 'Injected editing audit failure'; END IF; RETURN NEW; END $$`);
    await db.$executeRawUnsafe(`CREATE TRIGGER fail_edit_audit BEFORE INSERT ON ${databaseSchemaSql}.administrative_audit_events FOR EACH ROW EXECUTE FUNCTION ${databaseSchemaSql}.fail_edit_audit()`);
    try { await assert.rejects(work()); }
    finally { await db.$executeRawUnsafe(`DROP TRIGGER fail_edit_audit ON ${databaseSchemaSql}.administrative_audit_events`); await db.$executeRawUnsafe(`DROP FUNCTION ${databaseSchemaSql}.fail_edit_audit()`); }
  }
  try {
    await t.test("preview and opening details are read-only; guest correction retains the existing hold", async () => {
      const row = await submitted(), before = await saved(row.id), count = await db.capacityReservationEvent.count({ where: { bookingId: row.id } });
      assert.equal((await lifecycle.detail(row.id, company.id)).canEditBeforeConfirmation, true);
      const fields = { leadGuestName: "Corrected leader", leadGuestEmail: "leader@example.invalid", roomNumber: "302", pickupHotelName: "Corrected hotel" };
      await waiting.preview(row.id, company.id, row.version, fields); assert.deepEqual(await saved(row.id), before);
      const result = await save(row, fields), after = await saved(row.id);
      assert.equal(result.approvalStatus, "RESUBMITTED"); assert.equal(result.version, row.version + 1); assert.equal(after.roomNumber, "302");
      assert.deepEqual(after.capacityReservation, before.capacityReservation); assert.equal(await db.capacityReservationEvent.count({ where: { bookingId: row.id } }), count);
      assert.equal(await db.bookingCommercialSnapshot.count({ where: { bookingId: row.id } }), 0);
      assert.equal(await db.administrativeAuditEvent.count({ where: { entityId: row.id, action: "BOOKING_REQUEST_UPDATED" } }), 1);
      assert.ok(await db.notification.count({ where: { recipientUserId: admin.id, deepLink: { contains: row.id }, title: "Booking request updated" } }));
      const activity = await new BookingActivityService().list(row.id, company.id);
      assert.ok(activity.items.some(item => item.type === "BOOKING_REQUEST_UPDATED" && item.after?.["roomNumber"] === "302"));
    });
    await t.test("count and date edits within the selected tour reallocate one hold atomically and retain passenger identity", async () => {
      const row = await submitted(), newDate = new Date(date.getTime() + 86400000).toISOString().slice(0, 10);
      await assert.rejects(save(row, { productId: (await tour()).id }), /tour cannot be changed/);
      const result = await save(row, { adultCount: 3, serviceDate: newDate, passengers: [{ ordinal: 0, name: "Corrected traveler" }] });
      const after = await saved(row.id); assert.equal(after.capacityReservation!.units, 3); assert.equal(after.capacityReservation!.productId, row.productId);
      assert.equal(after.capacityReservation!.status, "HELD"); assert.equal(after.serviceDate!.toISOString().slice(0, 10), newDate);
      assert.equal((after.passengers as { identityNumber?: string }[])[0]!.identityNumber, "PRIVATE_IDENTITY_RETAINED"); assert.equal(result.partyRevision, row.partyRevision + 1);
      const audit = await db.administrativeAuditEvent.findFirstOrThrow({ where: { entityId: row.id, action: "BOOKING_REQUEST_UPDATED" } });
      assert.ok(!audit.detail?.includes("PRIVATE_IDENTITY_RETAINED"));
      assert.deepEqual((await db.capacityReservationEvent.findMany({ where: { bookingId: row.id }, orderBy: { createdAt: "asc" } })).map(e => e.status), ["RELEASED", "HELD"]);
    });
    await t.test("full capacity, stale preview and foreign scope preserve the booking", async () => {
      const limited = await tour(2), row = await submitted(limited.id), before = await saved(row.id);
      await assert.rejects(save(row, { adultCount: 3 }), /full/);
      await assert.rejects(waiting.preview(row.id, other.id, row.version, { roomNumber: "203" }), /not found/);
      await assert.rejects(waiting.preview(row.id, company.id, row.version, { priceAdjustment: { kind: "FULL_OVERRIDE", value: "1", reason: "Unauthorized price override" } }), /Only Platform Admin/);
      await assert.rejects(waiting.save(row.id, company.id, row.version, { roomNumber: "203" }, partner.id, undefined, "0".repeat(64)), /preview changed/);
      await db.product.update({ where: { id: limited.id }, data: { guideLanguageMode: "REQUIRED", guestLanguageCodes: ["en", "pl"] } });
      await save(row, { guestLanguageCode: "pl" }); assert.equal((await saved(row.id)).guestLanguageCode, "pl");
    });
    await t.test("access changes preserve existing dates and seats but reject moves to newly disallowed dates", async () => {
      const product = await tour(), row = await submitted(product.id);
      const restriction = await db.productAccessRule.create({ data: { productId: product.id, effect: "DENY", target: "PUBLIC" } });
      try {
        await save(row, { leadGuestName: "Existing booking retained" });
        const updated = await saved(row.id);
        await save(updated, { adultCount: 3 });
        const kept = await saved(row.id);
        assert.equal(kept.capacityReservation!.status, "HELD"); assert.equal(kept.capacityReservation!.units, 3);
        const otherDate = new Date(date.getTime() + 86400000).toISOString().slice(0, 10);
        await assert.rejects(waiting.preview(kept.id, company.id, kept.version, { serviceDate: otherDate }), /access/);
        assert.deepEqual(await saved(row.id), kept);
      } finally { await db.productAccessRule.delete({ where: { id: restriction.id } }); }
    });
    await t.test("guide schedules stay operational while supported languages remain bookable", async () => {
      const product = await tour(), row = await submitted(product.id);
      await db.product.update({ where: { id: product.id }, data: { guideLanguageMode: "REQUIRED", guestLanguageCodes: ["en", "pl"] } });
      await db.productAvailabilityPolicy.update({ where: { productId: product.id }, data: { serviceMode: "SCHEDULED" } });
      await db.productDepartureRule.createMany({ data: ["09:00", "14:00"].map(localTime => ({ productId: product.id, localTime, startDate: new Date(Date.now() - 86400000), weekdays: [0, 1, 2, 3, 4, 5, 6] })) });
      await db.booking.update({ where: { id: row.id }, data: { departureLocalTime: "09:00" } });
      await db.capacityReservation.update({ where: { bookingId: row.id }, data: { departureLocalTime: "09:00" } });
      const { GuideService } = await import("../catalog/guide.service.js");
      const guides = new GuideService();
      await guides.applyScheduleRule({ productId: product.id, languageCode: "en", specificDates: [date.toISOString().slice(0, 10)], departureLocalTimes: ["09:00"] }, admin.id);
      await guides.applyScheduleRule({ productId: product.id, languageCode: "pl", specificDates: [date.toISOString().slice(0, 10)], departureLocalTimes: ["14:00"] }, admin.id);
      await save(row, { guestLanguageCode: "pl" });
      assert.equal((await saved(row.id)).guideAssignmentId, null);
      await save(await saved(row.id), { departureLocalTime: "14:00", guestLanguageCode: "pl" });
      const current = await saved(row.id); assert.equal(current.guestLanguageCode, "pl"); assert.equal(current.capacityReservation!.departureLocalTime, "14:00"); assert.ok(current.guideAssignmentId);
    });
    await t.test("extras, contact, notes, FP collection and traveler names use backend validation and pricing", async () => {
      const product = await tour(), row = await submitted(product.id);
      const group = await db.productOptionGroup.create({ data: { productId: product.id, code: "EXTRAS", label: "Equipment", selectionMode: "MULTI", choices: { create: { code: "RENTAL", label: "Equipment rental", extraPricingUnit: "PER_UNIT", minQuantity: 1, maxQuantity: 10,
        basePrices: { create: { unit: "FLAT", amount: "25.00", createdByUserId: admin.id } } } } }, include: { choices: true } });
      const choice = group.choices[0]!.id;
      const fields = { selectedOptionChoiceIds: [choice], selectedOptionQuantities: { [choice]: 2 }, leadGuestPhone: "+48123456789", leadGuestEmail: "leader@example.invalid", notes: "Corrected arrival details", partnerReference: "AG-CORRECTED",
        customerCollectionMode: "FOURTH_PIRAMIDA" as const, customerCurrencyCode: "USD" as const, expectedFpCollectionAmount: "350.00", passengers: [{ ordinal: 0, name: null }] };
      const preview = await waiting.preview(row.id, company.id, row.version, fields); assert.equal(preview.quote.finalUsdAmount, "250.00");
      await save(row, fields); const after = await saved(row.id);
      assert.equal(after.leadGuestEmail, fields.leadGuestEmail); assert.equal(after.notes, fields.notes); assert.equal(after.expectedFpCollectionAmount!.toFixed(2), "350.00");
      assert.equal((after.passengers as { name?: string | null; identityNumber?: string }[])[0]!.name, null); assert.equal((after.passengers as { identityNumber?: string }[])[0]!.identityNumber, "PRIVATE_IDENTITY_RETAINED");
      assert.equal((await lifecycle.confirm(row.id, admin.id, null, null, after.version)).quote.finalUsdAmount, "250.00");
    });
    await t.test("concurrent moves cannot oversell the target tour time slot or lose the losing booking's original hold", async () => {
      const target = await tour(3), first = await submitted(target.id), second = await submitted(target.id), targetDate = new Date(date.getTime() + 86400000), fields = { serviceDate: targetDate.toISOString().slice(0,10) };
      await db.productDateOverride.create({ data: { productId: target.id, serviceDate: targetDate, state: "OPEN", capacityLimit: 3 } });
      const previews = await Promise.all([first, second].map(row => waiting.preview(row.id, company.id, row.version, fields)));
      const outcomes = await Promise.allSettled([first, second].map((row, index) => waiting.save(row.id, company.id, row.version, fields, partner.id, undefined, previews[index]!.previewToken)));
      assert.equal(outcomes.filter(r => r.status === "fulfilled").length, 1);
      const current = await Promise.all([first, second].map(row => saved(row.id))); assert.equal(current.filter(row => row.serviceDate!.getTime() === targetDate.getTime()).length, 1);
      for (const [index, row] of current.entries()) { assert.equal(row.capacityReservation!.status, "HELD"); assert.equal(row.capacityReservation!.units, 2); assert.equal(row.capacityReservation!.productId, row.productId);
        if (outcomes[index]!.status === "rejected") { assert.equal(row.version, [first, second][index]!.version); assert.equal(row.productId, [first, second][index]!.productId); } }
    });
    await t.test("pending cancellation blocks both editing paths, without changing their holds or proposals", async () => {
      for (const confirmedBooking of [false, true]) {
        const row = confirmedBooking ? await confirmed() : await submitted(), prior = confirmedBooking ? await request(row) : null;
        await db.bookingExceptionCase.create({ data: { bookingId: row.id, kind: "CANCELLATION", requestNote: "Review cancellation before further corrections", proposedAmount: "20.00", currencyCode: "USD", policySnapshot: {}, requestedById: partner.id } });
        const before = await saved(row.id);
        if (prior) await assert.rejects(revise(row, prior.id, { adultCount: 4 }), /pending cancellation/);
        else await assert.rejects(save(row, { roomNumber: "304" }), /pending cancellation/);
        assert.deepEqual(await saved(row.id), before); if (prior) assert.equal((await db.bookingAmendment.findUniqueOrThrow({ where: { id: prior.id } })).status, "PENDING");
      }
    });
    await t.test("an audit failure after reallocation rolls back every booking, capacity and notification write; retry succeeds once", async () => {
      const row = await submitted(), before = await saved(row.id), fields = { adultCount: 4 };
      const preview = await waiting.preview(row.id, company.id, row.version, fields), notices = await db.notification.count({ where: { deepLink: { contains: row.id } } });
      await failAudit(() => waiting.save(row.id, company.id, row.version, fields, partner.id, undefined, preview.previewToken), "BOOKING_REQUEST_UPDATED");
      assert.deepEqual(await saved(row.id), before); assert.equal(await db.capacityReservationEvent.count({ where: { bookingId: row.id } }), 0);
      assert.equal(await db.notification.count({ where: { deepLink: { contains: row.id } } }), notices);
      await save(row, fields); await assert.rejects(save(row, fields), /changed while/);
      assert.equal(await db.administrativeAuditEvent.count({ where: { entityId: row.id, action: "BOOKING_REQUEST_UPDATED" } }), 1);
    });
    await t.test("stale first-confirmation decisions are rejected even when the price has not changed", async () => {
      const row = await submitted(), edited = await save(row, { leadGuestName: "A corrected name with the same price" });
      await assert.rejects(lifecycle.confirm(row.id, admin.id, null, null, row.version), /updated/);
      await assert.rejects(lifecycle.confirm(row.id, admin.id), /latest/);
      await assert.rejects(lifecycle.reject(row.id, admin.id, "Reject based on outdated review", row.version), /updated/);
      await assert.rejects(lifecycle.requestChanges(row.id, admin.id, "Review outdated guest details", ["GUESTS"], row.version), /updated/);
      const result = await lifecycle.confirm(row.id, admin.id, null, null, edited.version);
      assert.equal(result.booking.leadGuestName, edited.leadGuestName); assert.equal((await saved(row.id)).capacityReservation!.status, "CONFIRMED");
    });
    await t.test("legacy under-review bookings can be confirmed, rejected or returned directly", async () => {
      for (const action of ["confirm", "reject", "request-changes"] as const) {
        const submittedRow = await submitted();
        const row = await db.booking.update({where:{id:submittedRow.id},data:{approvalStatus:"UNDER_REVIEW",version:{increment:1}}});
        const event = await db.bookingLifecycleEvent.create({data:{bookingId:row.id,fromStatus:"SUBMITTED",toStatus:"UNDER_REVIEW",actorId:admin.id}});
        if (action === "confirm") {
          const result = await lifecycle.confirm(row.id, admin.id, null, null, row.version);
          assert.equal(result.booking.approvalStatus,"CONFIRMED");
        } else if (action === "reject") {
          assert.equal((await lifecycle.reject(row.id,admin.id,"The requested service is unavailable",row.version)).approvalStatus,"REJECTED");
        } else {
          assert.equal((await lifecycle.requestChanges(row.id,admin.id,"Please correct the traveler details",["GUESTS"],row.version)).approvalStatus,"CHANGES_REQUESTED");
        }
        assert.ok(await db.bookingLifecycleEvent.findUnique({where:{id:event.id}}));
      }
    });
    await t.test("two simultaneous corrections produce one winning version and one intact capacity allocation", async () => {
      const row = await submitted(), fields = { adultCount: 4 }, preview = await waiting.preview(row.id, company.id, row.version, fields);
      const results = await Promise.allSettled([1, 2].map(() => waiting.save(row.id, company.id, row.version, fields, partner.id, undefined, preview.previewToken)));
      assert.equal(results.filter(r => r.status === "fulfilled").length, 1); assert.equal((await saved(row.id)).version, row.version + 1);
      assert.equal((await saved(row.id)).capacityReservation!.units, 4); assert.equal(await db.administrativeAuditEvent.count({ where: { entityId: row.id, action: "BOOKING_REQUEST_UPDATED" } }), 1);
    });
    await t.test("confirmation versus Partner save cannot approve unseen new details", async () => {
      const row = await submitted(), fields = { leadGuestName: "Race corrected leader" }, preview = await waiting.preview(row.id, company.id, row.version, fields);
      const result = await Promise.allSettled([waiting.save(row.id, company.id, row.version, fields, partner.id, undefined, preview.previewToken), lifecycle.confirm(row.id, admin.id, null, null, row.version)]);
      assert.equal(result.filter(r => r.status === "fulfilled").length, 1);
      const after = await saved(row.id); if (after.approvalStatus === "CONFIRMED") assert.equal(after.leadGuestName, row.leadGuestName);
      else { assert.equal(after.approvalStatus, "RESUBMITTED"); assert.equal(await db.bookingCommercialSnapshot.count({ where: { bookingId: row.id } }), 0); }
    });
    await t.test("withdrawn, cancelled, completed and already confirmed bookings cannot use the waiting editor", async () => {
      for (const state of ["WITHDRAWN", "CANCELLED", "COMPLETED", "CONFIRMED"] as const) {
        const row = state === "CONFIRMED" ? await confirmed() : await submitted();
        if (state === "WITHDRAWN") await lifecycle.withdraw(row.id, partner.id, undefined, company.id);
        if (state === "CANCELLED") await db.booking.update({ where: { id: row.id }, data: { exceptionStatus: "CANCELLED" } });
        if (state === "COMPLETED") await db.booking.update({ where: { id: row.id }, data: { completionStatus: "COMPLETED" } });
        const current = await saved(row.id); await assert.rejects(waiting.preview(row.id, company.id, current.version, { roomNumber: "302" }), /first confirmation/);
      }
    });
    await t.test("revision replaces the immutable proposal, preserves the whole commitment and invalidates old decisions", async () => {
      const row = await confirmed(), prior = await request(row), before = await commitment(row.id), oldImpact = await amendments.impact(row.id, prior.id);
      const next = await revise(row, prior.id, { adultCount: 4, roomNumber: "404", leadGuestEmail: "changed@example.invalid" });
      assert.notEqual(next.id, prior.id); assert.equal(await commitment(row.id), before);
      assert.equal((await db.bookingAmendment.findUniqueOrThrow({ where: { id: prior.id } })).status, "INVALIDATED");
      assert.equal(await db.bookingAmendment.count({ where: { bookingId: row.id, status: "PENDING" } }), 1);
      assert.equal(next.bookingVersion, row.version);
      for (const approve of [true, false]) await assert.rejects(amendments.decide(row.id, prior.id, admin.id, approve, "Decide based on superseded amendment", oldImpact.previewToken), /no longer pending/);
      const activity = await new BookingActivityService().list(row.id, company.id);
      const change = activity.items.find(item => item.type === "AMENDMENT_REVISED"); assert.equal(change?.before?.["adultCount"], 3); assert.equal(change?.after?.["adultCount"], 4);
      const impact = await amendments.impact(row.id, next.id); await amendments.decide(row.id, next.id, admin.id, true, "Approve the latest requested details", impact.previewToken);
      const after = await saved(row.id); assert.equal(after.adultCount, 4); assert.equal(after.roomNumber, "404"); assert.equal(after.version, row.version + 1);
      assert.equal(after.serviceStartsAt!.getTime(), row.serviceStartsAt!.getTime()); assert.equal(after.serviceEndsAt!.getTime(), row.serviceEndsAt!.getTime());
      assert.equal(after.capacityReservation!.status, "CONFIRMED"); assert.equal(after.capacityReservation!.units, 4);
    });
    await t.test("hotel-only revision goes to review, and rejecting the latest revision retains confirmed hotel and seats", async () => {
      const row = await confirmed(), prior = await request(row, { pickupHotelName: "Requested hotel" });
      const next = await revise(row, prior.id, { pickupHotelName: "Corrected requested hotel", roomNumber: "402" });
      assert.equal((await saved(row.id)).pickupHotelName, "Original hotel");
      await amendments.decide(row.id, next.id, admin.id, false, "Keep the confirmed original hotel details");
      assert.equal((await saved(row.id)).roomNumber, "101"); assert.equal((await saved(row.id)).version, row.version);
    });
    await t.test("revision failure, no-op retry and concurrent revisions preserve one pending proposal", async () => {
      const row = await confirmed(), prior = await request(row), before = await commitment(row.id), fields = { adultCount: 4 };
      const preview = await amendments.preview(row.id, company.id, row.version, fields);
      await failAudit(() => amendments.revise(row.id, prior.id, company.id, row.version, fields, partner.id, "Revised traveler count for review", preview.previewToken), "AMENDMENT_REVISED");
      assert.equal(await commitment(row.id), before); assert.equal((await db.bookingAmendment.findUniqueOrThrow({ where: { id: prior.id } })).status, "PENDING");
      const outcomes = await Promise.allSettled([1, 2].map(() => amendments.revise(row.id, prior.id, company.id, row.version, fields, partner.id, "Revised traveler count for review", preview.previewToken)));
      assert.equal(outcomes.filter(r => r.status === "fulfilled").length, 1); assert.equal(await db.bookingAmendment.count({ where: { bookingId: row.id, status: "PENDING" } }), 1);
      const next = await db.bookingAmendment.findFirstOrThrow({ where: { bookingId: row.id, status: "PENDING" } });
      const count = await db.notification.count({ where: { deepLink: { contains: row.id } } });
      const same = await amendments.revise(row.id, next.id, company.id, row.version, fields, partner.id, next.requestReason, preview.previewToken);
      assert.equal(same.id, next.id); assert.equal(await db.notification.count({ where: { deepLink: { contains: row.id } } }), count);
    });
    await t.test("revision against an Admin approval yields one decision, without losing confirmed capacity", async () => {
      const row = await confirmed(), prior = await request(row), fields = { adultCount: 4 }, preview = await amendments.preview(row.id, company.id, row.version, fields);
      const outcomes = await Promise.allSettled([amendments.revise(row.id, prior.id, company.id, row.version, fields, partner.id, "Revised traveler count during review", preview.previewToken),
        amendments.decide(row.id, prior.id, admin.id, true, "Approve the originally reviewed request")]);
      assert.equal(outcomes.filter(r => r.status === "fulfilled").length, 1);
      const after = await saved(row.id); assert.equal(after.capacityReservation!.status, "CONFIRMED");
      if (await db.bookingAmendment.count({ where: { bookingId: row.id, status: "PENDING" } })) { assert.equal(after.adultCount, 2); assert.equal(after.version, row.version); }
      else { assert.equal(after.adultCount, 3); assert.equal(after.version, row.version + 1); }
    });
    await t.test("withdrawing an amendment preserves the full commitment, history and a distinct Admin notification", async () => {
      const row = await confirmed(), prior = await request(row), before = await commitment(row.id);
      await assert.rejects(amendments.withdrawRequest(row.id, prior.id, other.id, row.version, stranger.id), /not found/);
      await failAudit(() => amendments.withdrawRequest(row.id, prior.id, company.id, row.version, partner.id), "AMENDMENT_WITHDRAWN");
      assert.equal((await db.bookingAmendment.findUniqueOrThrow({ where: { id: prior.id } })).status, "PENDING");
      await amendments.withdrawRequest(row.id, prior.id, company.id, row.version, partner.id);
      assert.equal(await commitment(row.id), before); assert.equal(await db.bookingAmendment.count({ where: { bookingId: row.id, status: "PENDING" } }), 0);
      await assert.rejects(amendments.decide(row.id, prior.id, admin.id, true, "Approve the withdrawn amendment"), /no longer pending/);
      await assert.rejects(amendments.withdrawRequest(row.id, prior.id, company.id, row.version, partner.id), /updated or decided/);
      assert.equal(await db.notification.count({ where: { recipientUserId: admin.id, title: "Booking amendment withdrawn", deepLink: { contains: row.id } } }), 1);
      assert.ok((await new BookingActivityService().list(row.id, company.id)).items.some(item => item.type === "AMENDMENT_WITHDRAWN"));
    });
    await t.test("withdrawal racing with approval cannot withdraw an applied request or release its confirmed seats", async () => {
      const row = await confirmed(), prior = await request(row);
      const outcomes = await Promise.allSettled([amendments.withdrawRequest(row.id, prior.id, company.id, row.version, partner.id), amendments.decide(row.id, prior.id, admin.id, true, "Approve the reviewed traveler change")]);
      assert.equal(outcomes.filter(result => result.status === "fulfilled").length, 1);
      const after = await saved(row.id), decision = await db.bookingAmendment.findUniqueOrThrow({ where: { id: prior.id } });
      assert.equal(after.capacityReservation!.status, "CONFIRMED");
      assert.equal(after.adultCount, decision.status === "APPLIED" ? 3 : 2);
    });
    await t.test("documents remain permitted during amendment review and do not apply proposed guest changes", async () => {
      const newTour = await tour();
      const requirement = await db.productDocumentRequirement.create({ data: { productId: newTour.id, code: "CONFIRMATION", title: "Travel confirmation", scope: "BOOKING", isRequired: true, allowedMimeTypes: ["application/pdf"], maxSizeBytes: 10000 } });
      const row = (await lifecycle.confirm((await submitted(newTour.id)).id, admin.id)).booking, prior = await request(row);
      const files = new Map<string, Buffer>(); const documents = new BookingDocumentService({ put: async (key, bytes) => { files.set(key, bytes); }, get: async key => files.get(key)!, remove: async key => { files.delete(key); } });
      assert.equal((await new BookingRequirementsService().context(row.id, company.id)).canEdit, true);
      await documents.upload({ bookingId: row.id, scopePartnerCompanyId: company.id, actorId: partner.id, code: requirement.code, passengerOrdinal: null, fileName: "confirmation.pdf", declaredMimeType: "application/pdf", bytes: Buffer.from("%PDF-1.7\n") });
      assert.equal(await db.bookingDocument.count({ where: { bookingId: row.id, deletedAt: null } }), 1);
      assert.equal((await saved(row.id)).adultCount, 2); assert.equal((await db.bookingAmendment.findUniqueOrThrow({ where: { id: prior.id } })).status, "PENDING");
    });
    await t.test("real HTTP routes require authentication, tenant scope, strict payloads and reviewed versions", async () => {
      const { auth } = await import("../../auth.js"), { createApp } = await import("../../app.js");
      const password = "isolated-partner-editing-password", hash = await (await auth.$context).password.hash(password);
      for (const user of [admin, partner, stranger]) await db.account.create({ data: { userId: user.id, accountId: user.id, providerId: "credential", password: hash } });
      const server = createServer(createApp()); server.listen(0, "127.0.0.1"); await once(server, "listening");
      const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      try {
      const cookies = await Promise.all([admin, partner, stranger].map(async user => {
        const response = await fetch(`${origin}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: process.env["WEB_ORIGIN"]! }, body: JSON.stringify({ email: user.email, password }) });
        assert.equal(response.status, 200); return response.headers.getSetCookie().map(cookie => cookie.split(";", 1)[0]).join("; ");
      }));
      const post = (path: string, body: object, cookie?: string) => fetch(`${origin}${path}`, { method: "POST", headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
        const row = await submitted(), path = `/api/partner/bookings/submitted/${row.id}/edit`, fields = { roomNumber: "808" }, body = { version: row.version, fields };
        const options = await fetch(`${origin}/api/partner/bookings/submitted/${row.id}/amendment-options?productId=${base.id}&serviceDate=${date.toISOString().slice(0, 10)}`, { headers: { cookie: cookies[1]! } });
        assert.equal(options.status, 200); const metadata = (await options.json() as { data: { serviceMode: string; defaultDeparture: string } }).data;
        assert.equal(metadata.serviceMode, "DATE_ONLY"); assert.equal(metadata.defaultDeparture, "09:00");
        assert.equal((await post(`${path}/preview`, body)).status, 401);
        assert.equal((await post(`${path}/preview`, body, cookies[0])).status, 403);
        assert.equal((await post(`${path}/preview`, body, cookies[2])).status, 409);
        assert.equal((await post(`${path}/preview`, { ...body, fields: { adminOnly: true } }, cookies[1])).status, 400);
        assert.equal((await post(`${path}/save`, body, cookies[1])).status, 409);
        const previewResponse = await post(`${path}/preview`, body, cookies[1]); assert.equal(previewResponse.status, 200);
        const preview = (await previewResponse.json() as { data: { previewToken: string } }).data;
        const savedResponse = await post(`${path}/save`, { ...body, previewToken: preview.previewToken }, cookies[1]); assert.equal(savedResponse.status, 200);
        const updated = (await savedResponse.json() as { data: { version: number } }).data;
        assert.equal((await post(`${path}/save`, { ...body, previewToken: preview.previewToken }, cookies[1])).status, 409);
        const confirmPath = `/api/platform/bookings/submitted/${row.id}/confirm`;
        assert.equal((await post(confirmPath, { expectedVersion: row.version }, cookies[0])).status, 409);
        assert.equal((await post(confirmPath, {}, cookies[0])).status, 409);
        assert.equal((await post(confirmPath, { expectedVersion: updated.version }, cookies[0])).status, 200);
        const current = await saved(row.id), prior = await request(current), changes = { adultCount: 5, roomNumber: "809" };
        const amendmentPreview = await amendments.preview(row.id, company.id, current.version, changes);
        const revisionPath = `/api/partner/bookings/submitted/${row.id}/amendments/${prior.id}/revise`;
        const revisionBody = { version: current.version, fields: changes, previewToken: amendmentPreview.previewToken };
        assert.equal((await post(revisionPath, revisionBody, cookies[2])).status, 409);
        const revised = await post(revisionPath, revisionBody, cookies[1]); assert.equal(revised.status, 200);
        const latest = (await revised.json() as { data: { id: string } }).data;
        assert.equal((await post(revisionPath, revisionBody, cookies[1])).status, 409);
        assert.equal((await saved(row.id)).adultCount, 2);
        const withdrawalPath = `/api/partner/bookings/submitted/${row.id}/amendments/${latest.id}/withdraw`;
        assert.equal((await post(withdrawalPath, { version: current.version }, cookies[2])).status, 409);
        assert.equal((await post(withdrawalPath, { version: current.version, fields: {} }, cookies[1])).status, 400);
        assert.equal((await post(withdrawalPath, { version: current.version }, cookies[1])).status, 200);
        assert.equal((await post(withdrawalPath, { version: current.version }, cookies[1])).status, 409);
        assert.equal((await saved(row.id)).capacityReservation!.status, "CONFIRMED");
      } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
    });
  } finally {
    await db.bookingReadinessWork.deleteMany({ where: { booking: { partnerCompanyId: company.id } } });
    await db.product.updateMany({ where: { id: { in: products } }, data: { status: "DRAFT" } });
    await db.$disconnect();
  }
});
