import { cleanupOwnedUsers } from "./test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

test("detail history pages reach all corrections, pickup changes, and older payment terms", async () => {
  const schema = new URL(process.env["TEST_DATABASE_URL"]!).searchParams.get("schema");
  assert.match(schema ?? "", /^fp_test_[a-z0-9_]+$/);
  const { database } = await import("./database.js");
  const { BookingAdminCorrectionService } = await import("./modules/bookings/booking-admin-correction.service.js");
  const { BookingPickupAssignmentService } = await import("./modules/bookings/booking-pickup-assignment.service.js");
  const { PartnerPaymentTermsService } = await import("./modules/finance/partner-payment-terms.service.js");
  const partner = await database.partnerCompany.create({ data: { legalName: `History ${randomUUID()}`, status: "ACTIVE" } });
  const actor = await database.user.create({ data: { email: `${randomUUID()}@example.invalid`, name: "History fixture", role: "PLATFORM_ADMIN" } });
  const booking = await database.booking.create({ data: { partnerCompanyId: partner.id, createdByUserId: actor.id, updatedByUserId: actor.id } });
  const tables = ["booking_admin_correction_events", "booking_pickup_assignment_events", "partner_payment_term_versions"];
  try {
    const events = Array.from({ length: 105 }, () => ({ bookingId: booking.id, actorId: actor.id,
      reason: "Synthetic paginated history", before: {}, after: {} }));
    await database.bookingAdminCorrectionEvent.createMany({ data: events });
    await database.bookingPickupAssignmentEvent.createMany({ data: events });
    await database.partnerPaymentTermVersion.createMany({ data: Array.from({ length: 26 }, (_, index) => ({ partnerCompanyId: partner.id,
      mode: "DAYS_AFTER_COMPLETION" as const, offsetDays: index + 1, reason: "Synthetic payment term history", createdByUserId: actor.id,
      effectiveFrom: new Date(Date.UTC(2026, 0, index + 1)) })) });
    async function allIds(fetchPage: (cursor: string | null) => Promise<{ items: { id: string }[]; nextCursor: string | null }>) {
      const ids = new Set<string>(); let cursor: string | null = null;
      do { const page = await fetchPage(cursor); page.items.forEach((item) => { assert.equal(ids.has(item.id), false); ids.add(item.id); }); cursor = page.nextCursor; } while (cursor);
      return ids;
    }
    const corrections = new BookingAdminCorrectionService();
    assert.equal((await allIds((cursor) => corrections.historyPage(booking.id, partner.id, cursor))).size, 105);
    await assert.rejects(corrections.historyPage(booking.id, randomUUID(), null));
    assert.equal((await allIds((cursor) => new BookingPickupAssignmentService().historyPage(booking.id, cursor))).size, 105);
    const terms = new PartnerPaymentTermsService();
    assert.equal((await allIds(async (cursor) => {
      const page = await terms.current(partner.id, cursor);
      assert.equal(page.current.offsetDays, 26, "paging must not replace the active term with an old version");
      assert.equal(page.historyTotal, 26); return { items: page.history, nextCursor: page.nextCursor };
    })).size, 26);
  } finally {
    for (const table of tables) await database.$executeRawUnsafe(`ALTER TABLE "${schema}"."${table}" DISABLE TRIGGER "${table}_immutable_guard"`);
    try {
      await database.notification.deleteMany({ where: { recipient: { partnerCompanyId: partner.id } } });
      await database.bookingAdminCorrectionEvent.deleteMany({ where: { bookingId: booking.id } });
      await database.bookingPickupAssignmentEvent.deleteMany({ where: { bookingId: booking.id } });
      await database.partnerPaymentTermVersion.deleteMany({ where: { partnerCompanyId: partner.id } });
    } finally { for (const table of tables) await database.$executeRawUnsafe(`ALTER TABLE "${schema}"."${table}" ENABLE TRIGGER "${table}_immutable_guard"`); }
    await database.booking.delete({ where: { id: booking.id } }); await cleanupOwnedUsers(database, "delete", { where: { id: actor.id } });
    await database.partnerCompany.delete({ where: { id: partner.id } }); await database.$disconnect();
  }
});
