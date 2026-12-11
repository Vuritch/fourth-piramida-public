import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
test("competing booking rejection/change requests release capacity and record one transition", async () => {
  assert.match(new URL(process.env["TEST_DATABASE_URL"]!).searchParams.get("schema") ?? "", /^fp_test_[a-z0-9_]+$/);
  const { database } = await import("../../database.js");
  const { BookingLifecycleService } = await import("./booking-lifecycle.service.js");
  const tag = `RACE_${randomUUID().replaceAll("-", "").toUpperCase()}`;
  const partner = await database.partnerCompany.create({ data: { legalName: tag, status: "ACTIVE" } });
  const actor = await database.user.create({ data: { email: `${tag}@example.invalid`, name: "Race admin", role: "PLATFORM_ADMIN" } });
  const category = await database.productCategory.create({ data: { code: tag, name: tag } });
  const product = await database.product.create({ data: { code: tag, name: tag, categoryId: category.id, serviceLocation: "Cairo", bookingUnit: "PER_PERSON" } });
  const service = new BookingLifecycleService();
  try {
    for (let run = 0; run < 5; run++) {
      const date = new Date("2026-12-01");
      const booking = await database.booking.create({ data: { productId: product.id, partnerCompanyId: partner.id, serviceDate: date, adultCount: 1, approvalStatus: "SUBMITTED", createdByUserId: actor.id, updatedByUserId: actor.id,
        capacityReservation: { create: { productId: product.id, serviceDate: date, capacityMode: "UNLIMITED", units: 1, status: "HELD" } } } });
      const results = await Promise.allSettled([
        service.reject(booking.id, actor.id, "Booking cannot be accepted as requested"),
        service.requestChanges(booking.id, actor.id, "Please provide the required traveler details", ["GUESTS"]),
      ]);
      assert.equal(results.filter((row) => row.status === "fulfilled").length, 1);
      assert.equal(await database.bookingLifecycleEvent.count({ where: { bookingId: booking.id } }), 1);
      assert.equal((await database.booking.findUniqueOrThrow({ where: { id: booking.id } })).version, 1);
      assert.equal((await database.capacityReservation.findUniqueOrThrow({ where: { bookingId: booking.id } })).status, "RELEASED");
      assert.equal(await database.ledgerEntry.count({ where: { bookingId: booking.id } }), 0);
    }
  } finally {
    // Keep immutable lifecycle evidence in this disposable schema.
    await database.$disconnect();
  }
});
