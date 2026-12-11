import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
const url = process.env["TEST_DATABASE_URL"];
if (!url || !/^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema") ?? "")) throw new Error("Booking history tests require an isolated schema.");
process.env["DATABASE_URL"] = url;

test("booking history categories, readable references and safe recorded changes", async t => {
  const { database: db } = await import("../../database.js");
  const { BookingActivityService } = await import("./booking-activity.service.js");
  const tag = randomUUID().replaceAll("-", "").toUpperCase(), activity = new BookingActivityService();
  try {
    const company = await db.partnerCompany.create({ data: { legalName: "History " + tag, status: "ACTIVE" } });
    const other = await db.partnerCompany.create({ data: { legalName: "Other history " + tag } });
    const admin = await db.user.create({ data: { name: "History reviewer", email: tag + "-admin@example.invalid", role: "PLATFORM_ADMIN" } });
    const partner = await db.user.create({ data: { name: "History Partner", email: tag + "-partner@example.invalid", role: "PARTNER_ADMIN", partnerCompanyId: company.id } });
    const category = await db.productCategory.create({ data: { code: "HISTORY_" + tag, name: "History" } });
    const product = await db.product.create({ data: { code: "HISTORY_" + tag, name: "Readable history tour", categoryId: category.id, serviceLocation: "Cairo", bookingUnit: "PER_PERSON" } });
    const group = await db.productOptionGroup.create({ data: { productId: product.id, label: "Extras", code: "HISTORY", selectionMode: "MULTI" } });
    const choice = await db.productOptionChoice.create({ data: { groupId: group.id, label: "Lunch upgrade", code: "LUNCH" } });
    const bookingTag = await db.bookingTag.create({ data: { label: "VIP history" } });
    const booking = await db.booking.create({ data: { partnerCompanyId: company.id, productId: product.id, officialReference: "HISTORY_" + tag,
      createdByUserId: partner.id, updatedByUserId: partner.id, adultCount: 1, serviceDate: new Date("2032-07-16"), settlementCurrencyCode: "USD" } });
    const timestamp = new Date(Date.now() - 20000);
    const correction = await db.bookingAdminCorrectionEvent.create({ data: { bookingId: booking.id, actorId: admin.id, createdAt: timestamp, reason: "PRIVATE_ADMIN_REASON",
      before: { roomNumber: "101", selectedOptionQuantities: { [choice.id]: 1 }, passengers: [{ ordinal: 0, name: "Old guest", ageYears: 8, identityNumber: "PRIVATE_IDENTITY" }] },
      after: { roomNumber: "102", productId: product.id, selectedOptionQuantities: { [choice.id]: 2 }, tagIds: [bookingTag.id],
        passengers: [{ ordinal: 0, name: "New guest", ageYears: 9, identityNumber: "PRIVATE_IDENTITY" }], notes: "PRIVATE_BOOKING_NOTE", storageKey: "PRIVATE_STORAGE" } } });
    await db.bookingAmendment.createMany({ data: Array.from({ length: 67 }, () => ({ bookingId: booking.id, bookingVersion: booking.version, status: "REJECTED", requestedById: partner.id,
      requestedByName: partner.name, requestReason: "Request room change", proposedFields: { roomNumber: "103" }, requestedAt: timestamp,
      decidedAt: new Date(timestamp.getTime() + 1000), decidedById: admin.id, decisionReason: "Keep original room" })) });
    const before = JSON.stringify(await db.booking.findUniqueOrThrow({ where: { id: booking.id } }));
    await t.test("category filters apply to the complete history, not only the loaded page", async () => {
      const ids: string[] = []; let cursor: string | undefined;
      do { const page = await activity.list(booking.id, null, cursor, 13, "CHANGES"); assert(page.items.every(item => ["CORRECTION", "AMENDMENT_REQUEST", "AMENDMENT_DECISION", "AMENDMENT_REVIEW"].includes(item.source)));
        ids.push(...page.items.map(item => item.id)); cursor = page.nextCursor ?? undefined; } while (cursor);
      assert.equal(ids.length, 135); assert.equal(new Set(ids).size, ids.length); assert(ids.includes("CORRECTION:" + correction.id));
      const status = await activity.list(booking.id, null, undefined, 30, "STATUS"); assert(status.items.some(item => item.type === "BOOKING_CREATED"));
      const finance = await activity.list(booking.id, null, undefined, 30, "FINANCE"); assert.equal(finance.items.length, 0);
    });
    await t.test("readable references and traveler changes retain exact values without exposing private payloads", async () => {
      const own = await activity.list(booking.id, company.id, undefined, 100, "CHANGES");
      const row = own.items.find(item => item.id === "CORRECTION:" + correction.id)!;
      assert.equal(row.before!["traveler:0:name"], "Old guest"); assert.equal(row.after!["traveler:0:name"], "New guest");
      assert.equal(row.after!["traveler:0:age"], 9); assert.deepEqual(row.after!["selectedOptionQuantities"], { [choice.id]: 2 });
      assert.equal(row.valueLabels[choice.id], "Lunch upgrade"); assert.equal(row.valueLabels[bookingTag.id], "VIP history");
      assert.equal(row.valueLabels[product.id], "Readable history tour");
      for (const secret of ["PRIVATE_ADMIN_REASON", "PRIVATE_BOOKING_NOTE", "PRIVATE_IDENTITY", "PRIVATE_STORAGE"]) assert.equal(JSON.stringify(own).includes(secret), false);
      const privileged = await activity.list(booking.id, null, undefined, 100, "CHANGES"); assert(JSON.stringify(privileged).includes("PRIVATE_BOOKING_NOTE"));
      assert.equal(JSON.stringify(privileged).includes("PRIVATE_IDENTITY"), false);
    });
    await t.test("cursor reuse across history filters or companies is rejected, and reads make no booking changes", async () => {
      const page = await activity.list(booking.id, company.id, undefined, 1, "CHANGES"); assert(page.nextCursor);
      await assert.rejects(activity.list(booking.id, company.id, page.nextCursor!, 30, "STATUS"), /different history category/);
      await assert.rejects(activity.list(booking.id, other.id, page.nextCursor!, 30, "CHANGES"), /different Booking/);
      await assert.rejects(activity.list(booking.id, other.id, undefined, 30, "CHANGES"));
      assert.equal(JSON.stringify(await db.booking.findUniqueOrThrow({ where: { id: booking.id } })), before);
    });
    await t.test("new requests retain a baseline and one applied decision records implicit changes atomically", async () => {
      const { BookingAmendmentService } = await import("./booking-amendment.service.js");
      const { BookingLifecycleService } = await import("./booking-lifecycle.service.js");
      const { BookingCapacityService } = await import("./booking-capacity.service.js");
      await db.product.update({ where: { id: product.id }, data: { status: "PUBLISHED", durationMinutes: 120, guideLanguageMode: "NONE",
        availabilityPolicy: { create: { serviceMode: "DATE_ONLY", timeZone: "Africa/Cairo", localStartTime: "09:00", capacityMode: "UNLIMITED" } },
        operatingSeasons: { create: { startDate: new Date("2030-01-01"), weekdays: [0, 1, 2, 3, 4, 5, 6] } },
        basePrices: { create: [{ chargeUnit: "ADULT", amount: "100", createdByUserId: admin.id }, { chargeUnit: "CHILD", amount: "40", createdByUserId: admin.id }] } } });
      const row = await db.booking.create({ data: { productId: product.id, partnerCompanyId: company.id, serviceDate: new Date("2032-07-16"), adultCount: 1, childCount: 1,
        passengers: [{ ordinal: 1, name: "Child retained", ageYears: 8, identityNumber: "PRIVATE_IDENTITY" }],
        leadGuestName: "Future history leader", leadGuestPhone: "+201000000000", pickupHotelName: "Nile Hotel", roomNumber: "101", businessRulesVersion: 2,
        customerCollectionMode: "FOURTH_PIRAMIDA", expectedFpCollectionAmount: "250", customerCurrencyCode: "EUR",
        settlementCurrencyCode: "USD", approvalStatus: "SUBMITTED", createdByUserId: partner.id, updatedByUserId: partner.id } });
      await new BookingCapacityService().reserve(row.id, partner.id);
      const confirmed = (await new BookingLifecycleService().confirm(row.id, admin.id)).booking, amendments = new BookingAmendmentService();
      const proposal = await amendments.request(row.id, company.id, confirmed.version, { adultCount: 2, customerCollectionMode: "PARTNER" }, partner.id, "Partner asks to add one adult and collect directly");
      const pending = (await activity.list(row.id, company.id, undefined, 100, "CHANGES")).items[0]!;
      assert.equal(pending.source, "AMENDMENT_REQUEST"); assert.equal(pending.before!["adultCount"], 1); assert.equal(pending.after!["adultCount"], 2);
      assert.equal(pending.before!["customerCurrencyCode"], "EUR"); assert.equal(pending.after!["customerCurrencyCode"], null);
      assert.equal(pending.before!["traveler:child:1:name"], "Child retained"); assert.equal(pending.after!["traveler:child:1:name"], "Child retained");
      const baseline = await db.administrativeAuditEvent.findFirstOrThrow({ where: { entityId: proposal.id, action: "AMENDMENT_REQUESTED" } });
      assert.equal(baseline.detail!.includes("PRIVATE_IDENTITY"), false);
      const recorded = JSON.parse(baseline.detail!) as { before: { passengers: { ordinal: number }[] }; after: { passengers: { ordinal: number }[] } };
      assert.equal(recorded.before.passengers[0]!.ordinal, 1); assert.equal(recorded.after.passengers[0]!.ordinal, 2);
      const state = JSON.stringify(await db.booking.findUniqueOrThrow({ where: { id: row.id } }));
      await assert.rejects(amendments.decide(row.id, proposal.id, admin.id, true, "Approve the current reviewed change", "0".repeat(64)), /impact changed/);
      assert.equal(JSON.stringify(await db.booking.findUniqueOrThrow({ where: { id: row.id } })), state);
      assert.equal(await db.bookingAdminCorrectionEvent.count({ where: { bookingId: row.id } }), 0);
      const impact = await amendments.impact(row.id, proposal.id);
      assert.equal(impact.rows.some(item => item.key.startsWith("traveler:child:1:")), false, "Retained child values must not look removed and added when adults change");
      await amendments.decide(row.id, proposal.id, admin.id, true, "Approve the current reviewed change", impact.previewToken);
      const history = await activity.list(row.id, company.id, undefined, 100, "CHANGES");
      assert.equal(history.items.length, 2); assert.equal(history.items.filter(item => item.source === "CORRECTION").length, 0);
      const applied = history.items.find(item => item.source === "AMENDMENT_DECISION")!;
      assert.equal(applied.type, "AMENDMENT_APPLIED"); assert.equal(applied.before!["adultCount"], 1); assert.equal(applied.after!["adultCount"], 2);
      assert.equal(applied.after!["customerCurrencyCode"], null); assert.equal(applied.after!["expectedFpCollectionAmount"], null);
      assert.equal(applied.after!["traveler:child:1:name"], "Child retained"); assert.equal(JSON.stringify(history).includes("PRIVATE_IDENTITY"), false);
      const saved = await db.booking.findUniqueOrThrow({ where: { id: row.id }, include: { capacityReservation: true } });
      assert.equal(saved.capacityReservation!.status, "CONFIRMED"); assert.equal(saved.capacityReservation!.units, 3);
      assert.equal(saved.serviceEndsAt!.getTime(), confirmed.serviceEndsAt!.getTime()); assert.equal(saved.financialPostedAt, null);
      await assert.rejects(amendments.decide(row.id, proposal.id, admin.id, true, "Duplicate decision must not write", impact.previewToken));
      assert.equal(await db.bookingAdminCorrectionEvent.count({ where: { bookingId: row.id } }), 1);
    });
  } finally { await db.$disconnect(); }
});
