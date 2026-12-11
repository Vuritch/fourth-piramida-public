import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

test("booking lists calculate current missing requirements without processing or changing bookings", async t => {
  assert.match(new URL(process.env["TEST_DATABASE_URL"]!).searchParams.get("schema") ?? "", /^fp_test_/);
  const { database: db } = await import("../../database.js");
  const { bookingRequirementsSummaries } = await import("./booking-requirements-summary.js");
  const { BookingLifecycleService } = await import("./booking-lifecycle.service.js");
  const { requestAccess } = await import("../../access-context.js");
  try {
    const suffix = randomUUID();
    const company = await db.partnerCompany.create({ data: { legalName: `Requirements ${suffix}`, status: "ACTIVE" } });
    const foreign = await db.partnerCompany.create({ data: { legalName: `Foreign ${suffix}`, status: "ACTIVE" } });
    const admin = await db.user.create({ data: { name: "Requirements Admin", email: `req-admin-${suffix}@example.invalid`, role: "PLATFORM_ADMIN" } });
    const staffRole = await db.accessRole.create({ data: { workspace: "PARTNER", partnerCompanyId: company.id, name: `Requirements ${suffix}`, permissions: ["bookings.view"], bookingScope: "ASSIGNED" } });
    const staff = await db.user.create({ data: { name: "Requirements Staff", email: `req-staff-${suffix}@example.invalid`, role: "PARTNER_STAFF", partnerCompanyId: company.id, accessRoleId: staffRole.id } });
    const code = `REQ_${suffix.replaceAll("-", "").toUpperCase()}`;
    const category = await db.productCategory.create({ data: { code, name: "Requirements" } });
    const product = await db.product.create({ data: { code, name: "Requirements Tour", categoryId: category.id, serviceLocation: "Cairo", bookingUnit: "PER_PERSON" } });
    const document = await db.productDocumentRequirement.create({ data: { productId: product.id, code: "PASS", title: "Passport", scope: "BOOKING", isRequired: true, maxSizeBytes: 100000, allowedMimeTypes: ["image/png"] } });
    const frozenDocument = { id: document.id, code: "PASS", title: "Passport", scope: "BOOKING", isRequired: true };
    const at = new Date("2032-07-01T00:00:00Z");
    async function booking(extra: object = {}, requirements: unknown = { documents: [frozenDocument], hotelName: true, roomNumber: true }) {
      return db.booking.create({ data: { partnerCompanyId: company.id, productId: product.id, approvalStatus: "CONFIRMED", officialReference: `REQ-${randomUUID()}`,
        serviceStartsAt: new Date("2032-07-03T07:00:00Z"), serviceEndsAt: new Date("2032-07-03T09:00:00Z"), adultCount: 1,
        pickupHotelName: "Test hotel", roomNumber: "101", createdByUserId: admin.id, updatedByUserId: admin.id,
        commercialSnapshot: { create: { baseUsdAmount: "100", addonUsdAmount: "0", discountUsdAmount: "0", finalUsdAmount: "100", settlementAmount: "100", settlementCurrencyCode: "USD", unitsPerUsd: "1", confirmedByUserId: admin.id,
          details: requirements === null ? { privateMarker: "NEVER_EXPOSE_POLICY" } : { requirements } } }, ...extra } });
    }
    const lifecycle = new BookingLifecycleService();
    await t.test("newly confirmed bookings show missing document titles on the first list read", async () => {
      const row = await booking();
      const before = JSON.stringify(await db.booking.findUniqueOrThrow({ where: { id: row.id }, include: { readinessWork: true } }));
      const page = await lifecycle.unifiedPage(company.id, null, 100, {});
      const summary = page.submitted.find(item => item.id === row.id)!.requirementsSummary;
      assert.equal(summary?.state, "CURRENT"); assert.deepEqual(summary?.missing.map(item => item.title), ["Passport"]);
      assert.notEqual(page.submitted.find(item => item.id === row.id)!.readinessFreshness.status, "CURRENT");
      assert.deepEqual((await lifecycle.list(company.id)).find(item => item.id === row.id)!.requirementsSummary, summary);
      assert.equal(JSON.stringify(await db.booking.findUniqueOrThrow({ where: { id: row.id }, include: { readinessWork: true } })), before);
      assert.equal(await db.administrativeAuditEvent.count({ where: { entityId: row.id } }), 0);
    });
    await t.test("missing hotel and room are calculated even when the stored list is empty", async () => {
      const row = await booking({ pickupHotelName: null, roomNumber: null });
      const summary = (await bookingRequirementsSummaries([row.id], at)).get(row.id)!;
      assert.deepEqual(summary.missing.map(item => item.kind).sort(), ["DOCUMENT", "HOTEL_NAME", "ROOM_NUMBER"]);
    });
    await t.test("approved uploads remove the missing item without a worker retry", async () => {
      const row = await booking();
      const file = await db.bookingDocument.create({ data: { bookingId: row.id, requirementId: document.id, passengerOrdinal: null, originalFileName: "passport.png", mimeType: "image/png", byteSize: 1, storageKey: randomUUID(), uploadedByUserId: admin.id, reviewStatus: "PENDING" } });
      assert.equal((await bookingRequirementsSummaries([row.id], at)).get(row.id)!.missing.length, 1);
      await db.bookingDocument.update({ where: { id: file.id }, data: { reviewStatus: "REJECTED" } });
      assert.equal((await bookingRequirementsSummaries([row.id], at)).get(row.id)!.missing.length, 1);
      await db.bookingDocument.update({ where: { id: file.id }, data: { reviewStatus: "APPROVED" } });
      assert.deepEqual((await bookingRequirementsSummaries([row.id], at)).get(row.id), { state: "CURRENT", missing: [] });
      assert.equal((await db.booking.findUniqueOrThrow({ where: { id: row.id } })).readinessEvaluatedAt, null);
    });
    await t.test("current waivers and passenger-specific requirements are honored", async () => {
      const row = await booking({ adultCount: 2, childCount: 1 }, { documents: [{ ...frozenDocument, scope: "PASSENGER", adultRequirement: "REQUIRED", childRequirement: "OPTIONAL", infantRequirement: "NOT_REQUIRED" }], hotelName: false, roomNumber: false });
      await db.bookingRequirementWaiver.create({ data: { bookingId: row.id, requirementKey: `document:${document.id}:0`, partyRevision: row.partyRevision, actorId: admin.id, reason: "Admin approved this requirement waiver" } });
      const missing = (await bookingRequirementsSummaries([row.id], at)).get(row.id)!.missing;
      assert.equal(missing.length, 1); assert.equal(missing[0]!.passengerOrdinal, 1);
    });
    await t.test("live tour edits do not replace the booking's frozen requirements", async () => {
      const row = await booking();
      await db.productDocumentRequirement.update({ where: { id: document.id }, data: { title: "Changed live title", isRequired: false } });
      assert.equal((await bookingRequirementsSummaries([row.id], at)).get(row.id)!.missing[0]!.title, "Passport");
    });
    await t.test("missing or malformed original policy is never presented as ready", async () => {
      const legacy = await booking({}, null), invalid = await booking({}, { documents: "damaged" });
      const summaries = await bookingRequirementsSummaries([legacy.id, invalid.id], at);
      for (const row of [legacy, invalid]) assert.deepEqual(summaries.get(row.id), { state: "UNAVAILABLE", missing: [] });
      const page = await lifecycle.unifiedPage(company.id, null, 100, {});
      assert.equal(JSON.stringify(page).includes("NEVER_EXPOSE_POLICY"), false);
    });
    await t.test("company and assigned-staff restrictions apply to live summaries", async () => {
      const assigned = await booking(), unassigned = await booking(), other = await booking({ partnerCompanyId: foreign.id });
      await db.bookingStaffAssignment.create({ data: { bookingId: assigned.id, userId: staff.id, assignedByUserId: admin.id } });
      const context = { userId: staff.id, applicationRole: "PARTNER_STAFF" as const, workspace: "PARTNER" as const, partnerCompanyId: company.id, owner: false, role: null,
        permissions: ["bookings.view"], bookingScope: "ASSIGNED" as const, accessExpiresAt: null, suspended: false, expired: false, mustChangePassword: false, emailVerified: true, mfaRequired: false };
      const summaries = await requestAccess.run(context, () => bookingRequirementsSummaries([assigned.id, unassigned.id, other.id], at));
      assert.deepEqual([...summaries.keys()], [assigned.id]);
      const page = await requestAccess.run(context, () => lifecycle.unifiedPage(company.id, null, 100, {}));
      assert.deepEqual(page.submitted.map(row => row.id), [assigned.id]);
      assert.equal(page.submitted[0]!.requirementsSummary?.state, "CURRENT");
    });
  } finally { await db.$disconnect(); }
});
