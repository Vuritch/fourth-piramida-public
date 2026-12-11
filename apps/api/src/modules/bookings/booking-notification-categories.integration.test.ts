import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
test("pickup and booking preferences are independent and mandatory operational warnings remain delivered", async () => {
  const url = process.env["TEST_DATABASE_URL"];
  if (!url || !/^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema") ?? "")) throw new Error("An isolated test schema is required.");
  process.env["DATABASE_URL"] = url;
  const { database: db } = await import("../../database.js"), { notifyBookingEvent } = await import("./booking-notifications.js");
  const tag = randomUUID(), company = await db.partnerCompany.create({ data: { legalName: `Notification fixture ${tag}`, status: "ACTIVE" } });
  const user = await db.user.create({ data: { name: "Fixture Partner", email: `${tag}@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: company.id } });
  const booking = { id: randomUUID(), partnerCompanyId: company.id, officialReference: "AUDIT-ONLY" };
  try {
    for (const [bookingEnabled, pickupEnabled] of [[true, true], [true, false], [false, true], [false, false]] as const) {
      for (const [category, enabled] of [["BOOKING", bookingEnabled], ["PICKUP", pickupEnabled]] as const) await db.notificationPreference.upsert({ where: { userId_category: { userId: user.id, category } }, create: { userId: user.id, category, enabled }, update: { enabled } });
      const pickup = await db.$transaction(tx => notifyBookingEvent(tx, booking, randomUUID(), "Pickup arranged by admin", "PARTNER", "Public instructions", false, "PICKUP"));
      const normal = await db.$transaction(tx => notifyBookingEvent(tx, booking, randomUUID(), "Booking confirmed", "PARTNER"));
      const mandatory = await db.$transaction(tx => notifyBookingEvent(tx, booking, randomUUID(), "Booking not ready: missing requirements", "PARTNER", undefined, true));
      assert.equal(pickup.partnerNotified, pickupEnabled); assert.equal(normal.partnerNotified, bookingEnabled); assert.equal(mandatory.partnerNotified, true);
    }
  } finally { await db.$disconnect(); }
});
