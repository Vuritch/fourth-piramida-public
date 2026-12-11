import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const url = process.env["TEST_DATABASE_URL"];
test("legacy booking notification links resolve in bounded pages without leaking another tenant's booking",
  { skip: !url || !/^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema") ?? "") }, async () => {
    process.env["DATABASE_URL"] = url!;
    const { database } = await import("../../database.js");
    const { NotificationService } = await import("./notification.service.js");
    const suffix = randomUUID();
    try {
      const partner = await database.partnerCompany.create({ data: { legalName: `Notification links ${suffix}`, status: "ACTIVE" } });
      const other = await database.partnerCompany.create({ data: { legalName: `Other notification links ${suffix}`, status: "ACTIVE" } });
      const admin = await database.user.create({ data: { name: "Link reviewer", email: `link-admin-${suffix}@example.invalid`, role: "PLATFORM_ADMIN", emailVerified: true } });
      const operator = await database.user.create({ data: { name: "Link partner", email: `link-partner-${suffix}@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: partner.id, emailVerified: true } });
      const bookings = await Promise.all([partner, other].map((company) => database.booking.create({ data: { partnerCompanyId: company.id, createdByUserId: admin.id, updatedByUserId: admin.id } })));
      const events = await Promise.all(bookings.map((booking) => database.bookingLifecycleEvent.create({ data: { bookingId: booking.id, fromStatus: "DRAFT", toStatus: "UNDER_REVIEW", actorId: admin.id } })));
      const notices = [];
      for (const [recipient, path, event] of [[operator, "/partner/bookings", events[0]!], [admin, "/approvals", events[0]!], [operator, "/partner/bookings", events[1]!]] as const) {
        notices.push(await database.notification.create({ data: { recipientUserId: recipient.id, category: "BOOKING", title: "Booking changes requested", body: "Review this reservation",
          deepLink: path, sourceEntityType: "BOOKING_LIFECYCLE_EVENT", sourceEntityId: event.id } }));
      }
      const service = new NotificationService();
      const input = { unreadOnly: false, archived: false, category: "BOOKING" as const, limit: 1 };
      const first = await service.list(operator.id, input);
      assert.equal(first.rows.length, 1); assert.ok(first.nextCursor);
      assert.equal(first.rows[0]?.deepLink, "/partner/bookings", "cross-tenant event must not reveal a booking id");
      const second = await service.list(operator.id, { ...input, cursor: first.nextCursor! });
      assert.equal(second.rows[0]?.deepLink, `/partner/bookings?bookingId=${bookings[0]!.id}`);
      assert.equal(second.nextCursor, null);
      assert.equal((await service.list(admin.id, input)).rows[0]?.deepLink, `/approvals?bookingId=${bookings[0]!.id}`);
      assert.equal(await database.notification.count({ where: { recipientUserId: operator.id } }), 2);
      assert.equal((await database.notification.findUniqueOrThrow({ where: { id: notices[0]!.id } })).deepLink, "/partner/bookings", "resolution must not rewrite audit records");
      assert.ok(!("sourceEntityId" in second.rows[0]!));
    } finally { await database.$disconnect(); }
  });
