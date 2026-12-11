import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";

test("Admin pickup changes notify the owning Partner atomically and preserve Booking commitments", async t => {
  const url = process.env["TEST_DATABASE_URL"];
  if (!url || !/^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema") ?? "")) throw new Error("An isolated database is required.");
  process.env["DATABASE_URL"] = url;
  process.env["SMTP_HOST"] = "127.0.0.1"; process.env["SMTP_PORT"] = "1025"; process.env["SMTP_FROM"] = "fixture@example.invalid";
  const { database: db, databaseSchemaSql } = await import("../../database.js");
  const { env } = await import("../../env.js");
  const { BookingAmendmentService, BookingAmendmentConflictError } = await import("./booking-amendment.service.js");
  const { BookingAdminCorrectionService } = await import("./booking-admin-correction.service.js");
  const { notifyBookingEvent } = await import("./booking-notifications.js");
  const { adminPickupChangeNotification } = await import("./booking-pickup-change-notification.js");
  const { openData } = await import("../../sealed-data.js");
  const { canonicalLanguageCode, uiMessageId } = await import("@fourth-piramida/localization");
  const tag = randomUUID();
  const company = await db.partnerCompany.create({ data: { legalName: tag, status: "ACTIVE" } });
  const other = await db.partnerCompany.create({ data: { legalName: `Other ${tag}`, status: "ACTIVE" } });
  const admin = await db.user.create({ data: { name: "Pickup Admin", email: `admin-${tag}@example.invalid`, role: "PLATFORM_ADMIN" } });
  const partner = await db.user.create({ data: { name: "Pickup Partner", email: `partner-${tag}@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: company.id } });
  const outsider = await db.user.create({ data: { name: "Other Partner", email: `other-${tag}@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: other.id } });
  const code = `PICKUP_${tag.replaceAll("-", "").toUpperCase()}`;
  const category = await db.productCategory.create({ data: { code, name: "Pickup notification fixture" } });
  const product = await db.product.create({ data: { code, name: "Pickup notification tour", categoryId: category.id, bookingUnit: "PER_PERSON", status: "PUBLISHED", serviceLocation: "Cairo", durationMinutes: 120, guideLanguageMode: "NONE",
    availabilityPolicy: { create: { serviceMode: "DATE_ONLY", timeZone: "Africa/Cairo", localStartTime: "09:00", capacityMode: "UNLIMITED" } } } });
  const serviceDate = new Date(new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10));
  const amendments = new BookingAmendmentService(), corrections = new BookingAdminCorrectionService();
  async function booking() {
    return db.booking.create({ data: { productId: product.id, partnerCompanyId: company.id, serviceDate, adultCount: 2, businessRulesVersion: 2,
      officialReference: `FP-PU-${randomUUID().slice(0, 12)}`, approvalStatus: "CONFIRMED", serviceStartsAt: new Date(serviceDate.getTime() + 6 * 3600000), serviceEndsAt: new Date(serviceDate.getTime() + 8 * 3600000),
      leadGuestName: "Synthetic leader", leadGuestPhone: "+201000000000", pickupHotelName: "Original Hotel", roomNumber: "101", settlementCurrencyCode: "USD", createdByUserId: partner.id, updatedByUserId: partner.id,
      capacityReservation: { create: { productId: product.id, serviceDate, capacityMode: "UNLIMITED", units: 2, status: "CONFIRMED" } },
      commercialSnapshot: { create: { baseUsdAmount: "200", addonUsdAmount: "0", discountUsdAmount: "0", finalUsdAmount: "200", settlementAmount: "200", settlementCurrencyCode: "USD", unitsPerUsd: "1", confirmedByUserId: admin.id, details: { requirements: { documents: [], hotelName: true, roomNumber: true } } } } } });
  }
  const notices = (eventId: string) => db.notification.findMany({ where: { sourceEntityId: eventId } });
  const commitments = async (id: string) => JSON.stringify({ snapshot: await db.bookingCommercialSnapshot.findUniqueOrThrow({ where: { bookingId: id } }),
    capacity: await db.capacityReservation.findUniqueOrThrow({ where: { bookingId: id } }), revisions: await db.bookingCommercialRevision.findMany({ where: { bookingId: id } }), ledger: await db.ledgerEntry.findMany({ where: { bookingId: id } }),
    timing: await db.booking.findUniqueOrThrow({ where: { id }, select: { approvalStatus: true, exceptionStatus: true, completionStatus: true, serviceStartsAt: true, serviceEndsAt: true } }) });
  try {
    for (const fields of [{ pickupHotelName: "New Hotel", roomNumber: "202" }, { pickupHotelName: "New Hotel", roomNumber: "101" }, { pickupHotelName: "Original Hotel", roomNumber: "202" }]) await t.test(`quick edit reports the actual ${Object.values(fields).join(" / ")} changes once`, async () => {
      const row = await booking(), original = await commitments(row.id);
      const event = await amendments.apply(row.id, row.version, fields, admin.id, "Admin updated pickup details");
      assert.equal(event.partnerNotified, true);
      const found = await notices(event.id), received = found.filter(n => n.recipientUserId === partner.id);
      assert.equal(received.length, 1); assert.equal(found.some(n => n.recipientUserId === outsider.id), false);
      const expected = adminPickupChangeNotification(row.officialReference!, row, fields)!;
      assert.equal(received[0]!.title, expected.title); assert.equal(received[0]!.body, expected.body.text);
      assert.equal(received[0]!.deepLink, `/partner/bookings?bookingId=${row.id}`);
      const saved = await db.booking.findUniqueOrThrow({ where: { id: row.id } });
      assert.equal(saved.version, row.version + 1); assert.equal(saved.pickupHotelName, fields.pickupHotelName); assert.equal(saved.roomNumber, fields.roomNumber);
      assert.equal(await commitments(row.id), original);
      await db.$transaction(tx => notifyBookingEvent(tx, row, event.id, expected.title, "BOTH", expected.body));
      assert.equal((await notices(event.id)).filter(n => n.recipientUserId === partner.id).length, 1);
    });
    await t.test("legacy Admin correction uses the same explicit Partner notification", async () => {
      const row = await booking(), original = await commitments(row.id);
      const result = await corrections.correct(row.id, row.version, { roomNumber: "303" }, admin.id, "Guest moved to another room");
      const found = await notices(result.event.id);
      assert.equal(found.length, 1); assert.equal(found[0]!.recipientUserId, partner.id); assert.equal(found[0]!.title, "Room updated by admin");
      assert.ok(found[0]!.body.includes('Room: "101" → "303"')); assert.equal(await commitments(row.id), original);
    });
    await t.test("unchanged and stale requests never create misleading alerts", async () => {
      const row = await booking();
      await assert.rejects(amendments.apply(row.id, row.version, { pickupHotelName: row.pickupHotelName, roomNumber: row.roomNumber }, admin.id), /No booking detail changed/);
      const event = await amendments.apply(row.id, row.version, { roomNumber: "404" }, admin.id);
      await assert.rejects(amendments.apply(row.id, row.version, { roomNumber: "405" }, admin.id), BookingAmendmentConflictError);
      assert.equal(await db.bookingAdminCorrectionEvent.count({ where: { bookingId: row.id } }), 1);
      assert.equal((await notices(event.id)).filter(n => n.recipientUserId === partner.id).length, 1);
    });
    await t.test("concurrent quick edits produce one winning change and one Partner alert", async () => {
      const row = await booking();
      const results = await Promise.allSettled(["501", "502"].map(roomNumber => amendments.apply(row.id, row.version, { roomNumber }, admin.id)));
      assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
      assert.equal(results.filter(r => r.status === "rejected" && r.reason instanceof BookingAmendmentConflictError).length, 1);
      const events = await db.bookingAdminCorrectionEvent.findMany({ where: { bookingId: row.id } });
      assert.equal(events.length, 1); assert.equal((await notices(events[0]!.id)).filter(n => n.recipientUserId === partner.id).length, 1);
      assert.equal((await db.booking.findUniqueOrThrow({ where: { id: row.id } })).version, row.version + 1);
    });
    await t.test("notification storage failure rolls back the edit and retry creates one alert", async () => {
      const row = await booking(), original = await commitments(row.id);
      await db.$executeRawUnsafe(`CREATE FUNCTION ${databaseSchemaSql}.fail_pickup_notice() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.deep_link = '/partner/bookings?bookingId=${row.id}' THEN RAISE EXCEPTION 'Simulated pickup notification storage failure'; END IF; RETURN NEW; END $$`);
      await db.$executeRawUnsafe(`CREATE TRIGGER fail_pickup_notice BEFORE INSERT ON ${databaseSchemaSql}.notifications FOR EACH ROW EXECUTE FUNCTION ${databaseSchemaSql}.fail_pickup_notice()`);
      try { await assert.rejects(amendments.apply(row.id, row.version, { roomNumber: "601" }, admin.id), /Simulated pickup notification storage failure/); }
      finally { await db.$executeRawUnsafe(`DROP TRIGGER fail_pickup_notice ON ${databaseSchemaSql}.notifications`); await db.$executeRawUnsafe(`DROP FUNCTION ${databaseSchemaSql}.fail_pickup_notice()`); }
      const saved = await db.booking.findUniqueOrThrow({ where: { id: row.id } });
      assert.equal(saved.version, row.version); assert.equal(saved.roomNumber, "101"); assert.equal(await db.bookingAdminCorrectionEvent.count({ where: { bookingId: row.id } }), 0);
      assert.equal(await commitments(row.id), original);
      const event = await amendments.apply(row.id, row.version, { roomNumber: "601" }, admin.id);
      assert.equal((await notices(event.id)).filter(n => n.recipientUserId === partner.id).length, 1);
    });
    await t.test("Partner change requests notify Admin without applying details or claiming an Admin changed them", async () => {
      const row = await booking();
      const event = await amendments.request(row.id, company.id, row.version, { roomNumber: "701" }, partner.id, "Please review the corrected room number");
      const found = await notices(event.id);
      assert.ok(found.some(n => n.recipientUserId === admin.id && n.title === "Booking change awaiting approval"));
      assert.ok(found.every(n => !n.body.includes("Admin updated pickup details")));
      assert.equal((await db.booking.findUniqueOrThrow({ where: { id: row.id } })).roomNumber, "101");
    });
    await t.test("existing muted Booking preferences remain respected", async () => {
      await db.notificationPreference.create({ data: { userId: partner.id, category: "BOOKING", enabled: false } });
      try {
        const row = await booking(), event = await amendments.apply(row.id, row.version, { roomNumber: "801" }, admin.id);
        assert.equal(event.partnerNotified, false);
        assert.equal((await notices(event.id)).filter(n => n.recipientUserId === partner.id).length, 0);
      } finally { await db.notificationPreference.delete({ where: { userId_category: { userId: partner.id, category: "BOOKING" } } }); }
    });
    await t.test("localized mail uses the same detailed source and retries do not duplicate the queued email", async () => {
      const code = canonicalLanguageCode(`qaa-${randomUUID().slice(0, 8)}`);
      await db.platformLanguage.create({ data: { code, name: "Pickup translation fixture", nativeName: "Fixture", isEnabled: true } });
      await db.user.update({ where: { id: partner.id }, data: { preferredLanguageCode: code } });
      const row = await booking(), expected = adminPickupChangeNotification(row.officialReference!, row, { roomNumber: "901" })!;
      await db.uiTranslation.createMany({ data: [{ languageCode: code, key: uiMessageId(expected.title), value: "Translated room update", updatedByUserId: admin.id },
        { languageCode: code, key: uiMessageId(expected.body.source), value: "{reference}: translated room {beforeRoom} → {afterRoom}", updatedByUserId: admin.id }] });
      const beforeRows = await db.outboundMail.findMany({ select: { id: true } });
      const before = beforeRows.length;
      const event = await amendments.apply(row.id, row.version, { roomNumber: "901" }, admin.id);
      const mailRows = await db.outboundMail.findMany({ where: { id: { notIn: beforeRows.map(row => row.id) }, envelope: { not: null } }, orderBy: { createdAt: "desc" } });
      const translatedChange = `${row.officialReference}: translated room "101" → "901"`;
      const queued = mailRows.map(m => JSON.parse(openData(m.envelope!, "mail-outbox")) as { to: string; subject: string; body: string })
        .find(m => m.to === partner.email && m.body.split("\n")[0] === translatedChange);
      assert.ok(queued);
      assert.equal(queued.subject, "Translated room update");
      assert.equal(queued.body, [
        translatedChange,
        `Tour Experience: ${product.name}`,
        `Tour Date: ${new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" }).format(serviceDate)}`,
        "Guide Language: English",
        "Guests: 2 Travelers",
        `${env.WEB_ORIGIN}/partner/bookings?bookingId=${row.id}`,
      ].join("\n"));
      const after = await db.outboundMail.count(); assert.ok(after > before);
      await db.$transaction(tx => notifyBookingEvent(tx, row, event.id, expected.title, "BOTH", expected.body));
      assert.equal(await db.outboundMail.count(), after);
    });
  } finally { await db.$disconnect(); }
});
