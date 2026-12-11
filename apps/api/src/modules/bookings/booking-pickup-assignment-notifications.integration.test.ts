import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";

test("pickup arrangements are public, scoped, atomic and preserve confirmed commitments", async t => {
  const url = process.env["TEST_DATABASE_URL"];
  if (!url || !/^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema") ?? "")) throw new Error("An isolated database is required.");
  process.env["DATABASE_URL"] = url;
  const { database: db, databaseSchemaSql } = await import("../../database.js");
  const { BookingPickupAssignmentService, BookingPickupAssignmentConflictError, BookingPickupAssignmentNotFoundError } = await import("./booking-pickup-assignment.service.js");
  const { BookingLifecycleService } = await import("./booking-lifecycle.service.js");
  const { notifyBookingEvent } = await import("./booking-notifications.js");
  const { pickupAssignmentNotification } = await import("./booking-pickup-assignment-notification.js");
  const { requestAccess } = await import("../../access-context.js");
  const { bookingVoucherDocument } = await import("../documents/document-pdf.service.js");
  const tag = randomUUID(), code = `PICKUP_${tag.replaceAll("-", "").toUpperCase()}`;
  const company = await db.partnerCompany.create({ data: { legalName: `Pickup Partner ${tag}`, status: "ACTIVE" } });
  const other = await db.partnerCompany.create({ data: { legalName: `Other Partner ${tag}`, status: "ACTIVE" } });
  const admin = await db.user.create({ data: { name: "Pickup Admin", email: `admin-${tag}@example.invalid`, role: "PLATFORM_ADMIN" } });
  const partner = await db.user.create({ data: { name: "Pickup Partner", email: `partner-${tag}@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: company.id } });
  const outsider = await db.user.create({ data: { name: "Other Partner", email: `other-${tag}@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: other.id } });
  const category = await db.productCategory.create({ data: { code, name: "Pickup fixture" } });
  const product = await db.product.create({ data: { code, name: "Pickup fixture tour", categoryId: category.id, bookingUnit: "PER_PERSON", status: "PUBLISHED", serviceLocation: "Cairo", durationMinutes: 120, guideLanguageMode: "NONE", availabilityPolicy: { create: { serviceMode: "DATE_ONLY", timeZone: "Africa/Cairo", localStartTime: "09:00", capacityMode: "UNLIMITED" } } } });
  const date = new Date(new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10)), service = new BookingPickupAssignmentService();
  async function booking() {
    return db.booking.create({ data: { productId: product.id, partnerCompanyId: company.id, serviceDate: date, departureLocalTime: "09:00", adultCount: 2, businessRulesVersion: 2, approvalStatus: "CONFIRMED", officialReference: `FP-PU-${randomUUID().slice(0, 12)}`,
      serviceStartsAt: new Date(date.getTime() + 6 * 3600000), serviceEndsAt: new Date(date.getTime() + 8 * 3600000), leadGuestName: "Pickup guest", pickupHotelName: "Nile Hotel", roomNumber: "101", createdByUserId: partner.id, updatedByUserId: partner.id,
      capacityReservation: { create: { productId: product.id, serviceDate: date, capacityMode: "UNLIMITED", units: 2, status: "CONFIRMED" } }, commercialSnapshot: { create: { baseUsdAmount: "200", addonUsdAmount: "0", discountUsdAmount: "0", finalUsdAmount: "200", settlementAmount: "200", settlementCurrencyCode: "USD", unitsPerUsd: "1", confirmedByUserId: admin.id, details: { requirements: { documents: [], hotelName: true, roomNumber: true } } } } } });
  }
  const input = (version: number, note = "Meet in the lobby at 08:20.") => ({ expectedVersion: version, pickupLocalTime: "08:30", pickupPartnerNote: note, pickupInternalNote: "PRIVATE vehicle reference", reason: "Pickup confirmed with hotel reception" });
  const alerts = (id: string) => db.notification.findMany({ where: { deepLink: `/partner/bookings?bookingId=${id}` } });
  const commitments = async (id: string) => JSON.stringify({ snapshot: await db.bookingCommercialSnapshot.findUniqueOrThrow({ where: { bookingId: id } }), capacity: await db.capacityReservation.findUniqueOrThrow({ where: { bookingId: id } }), ledger: await db.ledgerEntry.findMany({ where: { bookingId: id } }), revisions: await db.bookingCommercialRevision.findMany({ where: { bookingId: id } }) });
  try {
    await t.test("pickup reads and transactional saves respect staff assignment and company boundaries", async () => {
      const row = await booking();
      const role = await db.accessRole.create({ data: { name: "Pickup staff", workspace: "PLATFORM", bookingScope: "ASSIGNED", permissions: ["bookings.view", "pickups.view", "pickups.edit"] } });
      const staff = await db.user.create({ data: { name: "Pickup staff", email: `pickup-staff-${tag}@example.invalid`, role: "PLATFORM_STAFF", accessRoleId: role.id } });
      const access = { userId: staff.id, applicationRole: "PLATFORM_STAFF" as const, workspace: "PLATFORM" as const,
        partnerCompanyId: null as string | null, owner: false, role: null, permissions: ["bookings.view", "pickups.view", "pickups.edit"], bookingScope: "ASSIGNED" as const,
        accessExpiresAt: null, suspended: false, expired: false, mustChangePassword: false, emailVerified: true, mfaRequired: false };
      await requestAccess.run(access, async () => {
        await assert.rejects(service.detail(row.id, null), BookingPickupAssignmentNotFoundError);
        await assert.rejects(service.assign(row.id, staff.id, input(row.version)), BookingPickupAssignmentConflictError);
      });
      await db.bookingStaffAssignment.create({ data: { bookingId: row.id, userId: staff.id, assignedByUserId: admin.id } });
      await requestAccess.run(access, async () => {
        assert.equal((await service.detail(row.id, null)).id, row.id);
        assert.equal((await service.assign(row.id, staff.id, input(row.version))).pickupArranged, true);
      });
      await requestAccess.run({ ...access, partnerCompanyId: other.id }, async () => {
        await assert.rejects(service.detail(row.id, null), BookingPickupAssignmentNotFoundError);
        await assert.rejects(service.assign(row.id, staff.id, input(row.version + 1)), BookingPickupAssignmentConflictError);
      });
      assert.equal(await db.bookingPickupAssignmentEvent.count({ where: { bookingId: row.id } }), 1);
    });
    await t.test("missing booking requirements do not block pickup or clear requirements and omission preserves private notes", async () => {
      const row = await booking(), original = await commitments(row.id);
      await db.booking.update({ where: { id: row.id }, data: { pickupHotelName: null, roomNumber: null,
        pickupInternalNote: "PRIVATE retained vehicle", readinessStatus: "NOT_READY",
        missingRequirements: [{ key: "hotel", kind: "HOTEL_NAME", title: "Hotel name" }, { key: "document", kind: "DOCUMENT", title: "Passport" }] } });
      const saved = await service.assign(row.id, admin.id, { expectedVersion: row.version, pickupLocalTime: "08:15", pickupPartnerNote: "Please wait at the hotel gate." });
      assert.equal(saved.pickupArranged, true); assert.equal(saved.canArrangePickup, true);
      assert.equal(saved.pickupInternalNote, "PRIVATE retained vehicle"); assert.equal(saved.pickupHotelName, null);
      assert.equal(saved.roomNumber, null); assert.equal(saved.readinessStatus, "NOT_READY");
      assert.equal((saved.missingRequirements as unknown[]).length, 2); assert.equal(await commitments(row.id), original);
      const voucher = await bookingVoucherDocument(row.id, company.id, { locale: "en", direction: "LTR", messages: {} });
      assert.equal(voucher.pickupArranged, true); assert.equal(voucher.pickupTime, "08:15");
      assert.equal(voucher.pickupNote, "Please wait at the hotel gate."); assert.ok(!JSON.stringify(voucher).includes("PRIVATE"));
      const event = await db.bookingPickupAssignmentEvent.findFirstOrThrow({ where: { bookingId: row.id } });
      assert.equal(event.reason, "Pickup schedule updated");
      assert.equal((event.after as Record<string, unknown>)["pickupInternalNote"], "PRIVATE retained vehicle");
      const edited = await service.assign(row.id, admin.id, { expectedVersion: saved.version, pickupLocalTime: "08:20", pickupPartnerNote: null });
      assert.equal(edited.pickupInternalNote, "PRIVATE retained vehicle");
    });
    await t.test("legacy saved times are arranged in assignment, booking detail and both booking list responses", async () => {
      const row = await booking();
      await db.booking.update({ where: { id: row.id }, data: { pickupLocalTime: "08:30", pickupAssignedAt: null, pickupAssignedById: null } });
      const lifecycle = new BookingLifecycleService();
      assert.equal((await service.detail(row.id, null)).pickupArranged, true);
      assert.equal((await lifecycle.detail(row.id, company.id)).pickupArranged, true);
      const listed = (await lifecycle.list(company.id)).find(item => item.id === row.id)!;
      assert.equal(listed.pickupArranged, true); assert.equal(listed.canArrangePickup, true);
      const unified = await lifecycle.unifiedPage(company.id, null, 100, {});
      assert.equal(unified.submitted.find(item => item.id === row.id)?.pickupArranged, true);
      const saved = await service.assign(row.id, admin.id, { expectedVersion: row.version, pickupLocalTime: "08:30", pickupPartnerNote: null });
      assert.ok(saved.pickupAssignedAt); assert.equal(saved.pickupArranged, true);
    });
    await t.test("first arrangement returns names, sends one detailed alert and keeps private notes out of Partner reads", async () => {
      const row = await booking(), original = await commitments(row.id), saved = await service.assign(row.id, admin.id, input(row.version));
      assert.equal(saved.partnerNotified, true); assert.equal(saved.publicDetailsChanged, true); assert.equal(saved.version, row.version + 1);
      assert.equal(saved.serviceStartsAt!.getTime(), row.serviceStartsAt!.getTime()); assert.equal(saved.serviceEndsAt!.getTime(), row.serviceEndsAt!.getTime()); assert.equal(await commitments(row.id), original);
      const detail = await service.detail(row.id, null); assert.equal(detail.product?.name, product.name); assert.equal(detail.partnerCompany.legalName, company.legalName);
      assert.deepEqual([detail.adultCount, detail.childCount, detail.infantCount], [row.adultCount, row.childCount, row.infantCount]);
      const publicDetail = JSON.stringify(await service.detail(row.id, company.id)); assert.ok(publicDetail.includes("Meet in the lobby")); assert.ok(!publicDetail.includes("PRIVATE")); assert.ok(!publicDetail.includes("pickupInternalNote")); assert.ok(!publicDetail.includes("pickupAssignmentEvents"));
      assert.ok(!JSON.stringify(await new BookingLifecycleService().detail(row.id, company.id)).includes("PRIVATE"));
      await assert.rejects(service.detail(row.id, other.id), BookingPickupAssignmentNotFoundError);
      const notices = await alerts(row.id); assert.equal(notices.length, 1); assert.equal(notices[0]!.recipientUserId, partner.id); assert.notEqual(notices[0]!.recipientUserId, outsider.id);
      assert.equal(notices[0]!.title, "Pickup arranged by admin"); assert.ok(notices[0]!.body.includes("08:30")); assert.ok(notices[0]!.body.includes("Meet in the lobby")); assert.ok(!notices[0]!.body.includes("PRIVATE"));
      const event = await db.bookingPickupAssignmentEvent.findFirstOrThrow({ where: { bookingId: row.id } });
      const notice = pickupAssignmentNotification(row.officialReference!, date, row, { pickupLocalTime: saved.pickupLocalTime!, pickupPartnerNote: saved.pickupPartnerNote })!;
      await db.$transaction(tx => notifyBookingEvent(tx, row, event.id, notice.title, "PARTNER", notice.body, false, "PICKUP")); assert.equal((await alerts(row.id)).length, 1);
      assert.equal(notices[0]!.category, "PICKUP");
    });
    await t.test("changed instructions and removed instructions notify; internal-only and no-op saves do not spam the Partner", async () => {
      const row = await booking(), first = await service.assign(row.id, admin.id, input(row.version));
      const updated = await service.assign(row.id, admin.id, input(first.version, "Meet outside the east entrance.")); assert.equal(updated.partnerNotified, true); assert.ok((await alerts(row.id)).some(n => n.title === "Pickup updated by admin"));
      const removed = await service.assign(row.id, admin.id, { ...input(updated.version), pickupPartnerNote: null }); assert.equal(removed.partnerNotified, true); assert.ok((await alerts(row.id)).some(n => n.body.includes("No guest instructions")));
      const privateSave = await service.assign(row.id, admin.id, { ...input(removed.version), pickupPartnerNote: null, pickupInternalNote: "PRIVATE changed vehicle" }); assert.equal(privateSave.partnerNotified, false); assert.equal(privateSave.publicDetailsChanged, false); assert.equal((await alerts(row.id)).length, 3);
      await assert.rejects(service.assign(row.id, admin.id, { ...input(privateSave.version), pickupPartnerNote: null, pickupInternalNote: "PRIVATE changed vehicle" }), /No pickup detail changed/);
      assert.equal((await db.booking.findUniqueOrThrow({ where: { id: row.id } })).version, privateSave.version); assert.equal(await db.bookingPickupAssignmentEvent.count({ where: { bookingId: row.id } }), 4);
    });
    await t.test("concurrent saves produce one winning arrangement and one alert", async () => {
      const row = await booking(), results = await Promise.allSettled(["First pickup note", "Second pickup note"].map(note => service.assign(row.id, admin.id, input(row.version, note))));
      assert.equal(results.filter(r => r.status === "fulfilled").length, 1); assert.equal(results.filter(r => r.status === "rejected" && r.reason instanceof BookingPickupAssignmentConflictError).length, 1);
      assert.equal((await alerts(row.id)).length, 1); assert.equal(await db.bookingPickupAssignmentEvent.count({ where: { bookingId: row.id } }), 1);
    });
    await t.test("notification storage failure rolls back assignment and history; retry succeeds once", async () => {
      const row = await booking(), original = await commitments(row.id);
      await db.$executeRawUnsafe(`CREATE FUNCTION ${databaseSchemaSql}.fail_assignment_notice() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.deep_link = '/partner/bookings?bookingId=${row.id}' THEN RAISE EXCEPTION 'Simulated assignment notification failure'; END IF; RETURN NEW; END $$`);
      await db.$executeRawUnsafe(`CREATE TRIGGER fail_assignment_notice BEFORE INSERT ON ${databaseSchemaSql}.notifications FOR EACH ROW EXECUTE FUNCTION ${databaseSchemaSql}.fail_assignment_notice()`);
      try { await assert.rejects(service.assign(row.id, admin.id, input(row.version)), /Simulated assignment notification failure/); }
      finally { await db.$executeRawUnsafe(`DROP TRIGGER fail_assignment_notice ON ${databaseSchemaSql}.notifications`); await db.$executeRawUnsafe(`DROP FUNCTION ${databaseSchemaSql}.fail_assignment_notice()`); }
      const saved = await db.booking.findUniqueOrThrow({ where: { id: row.id } }); assert.equal(saved.pickupLocalTime, null); assert.equal(saved.version, row.version); assert.equal(await db.bookingPickupAssignmentEvent.count({ where: { bookingId: row.id } }), 0); assert.equal(await commitments(row.id), original);
      await service.assign(row.id, admin.id, input(row.version)); assert.equal((await alerts(row.id)).length, 1);
    });
    await t.test("closed, departed, cancellation-pending and stale Bookings cannot receive an arrangement", async () => {
      for (const state of ["DRAFT", "SUBMITTED", "CHANGES_REQUESTED", "CANCELLED", "NO_SHOW", "COMPLETED", "PENDING", "DEPARTED", "STALE"]) {
        const row = await booking();
        if (state === "CANCELLED") await db.booking.update({ where: { id: row.id }, data: { exceptionStatus: "CANCELLED" } });
        if (state === "NO_SHOW") await db.booking.update({ where: { id: row.id }, data: { exceptionStatus: "NO_SHOW" } });
        if (["DRAFT", "SUBMITTED", "CHANGES_REQUESTED"].includes(state)) await db.booking.update({ where: { id: row.id }, data: { approvalStatus: state as "DRAFT" | "SUBMITTED" | "CHANGES_REQUESTED" } });
        if (state === "COMPLETED") await db.booking.update({ where: { id: row.id }, data: { completionStatus: "COMPLETED" } });
        if (state === "DEPARTED") await db.booking.update({ where: { id: row.id }, data: { serviceStartsAt: new Date(Date.now() - 60000) } });
        if (state === "PENDING") await db.bookingExceptionCase.create({ data: { bookingId: row.id, kind: "CANCELLATION", status: "PENDING", requestedById: partner.id, requestNote: "Guest requested cancellation", proposedAmount: "0", currencyCode: "USD", policySnapshot: {} } });
        if (state !== "STALE") assert.equal((await service.detail(row.id, null)).canArrangePickup, false);
        await assert.rejects(service.assign(row.id, admin.id, input(state === "STALE" ? row.version + 1 : row.version)), BookingPickupAssignmentConflictError); assert.equal((await alerts(row.id)).length, 0);
      }
    });
    await t.test("muted preferences remain respected while the saved public arrangement remains available", async () => {
      await db.notificationPreference.create({ data: { userId: partner.id, category: "PICKUP", enabled: false } });
      try { const row = await booking(), saved = await service.assign(row.id, admin.id, input(row.version)); assert.equal(saved.partnerNotified, false); assert.equal(saved.publicDetailsChanged, true); assert.equal((await alerts(row.id)).length, 0); assert.equal((await service.detail(row.id, company.id)).pickupLocalTime, "08:30"); }
      finally { await db.notificationPreference.delete({ where: { userId_category: { userId: partner.id, category: "PICKUP" } } }); }
    });
  } finally { await db.$disconnect(); }
});
