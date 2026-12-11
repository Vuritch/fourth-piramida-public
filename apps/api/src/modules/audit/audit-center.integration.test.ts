import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const testUrl = process.env["TEST_DATABASE_URL"];
const schema = testUrl ? new URL(testUrl).searchParams.get("schema") : null;
const isolated = Boolean(schema && /^fp_test_[a-z0-9_]+$/.test(schema));

test("audit center filters immutable events by actor, partner, booking, and category",
  { skip: !isolated }, async () => {
    if (!testUrl) throw new Error("An isolated TEST_DATABASE_URL is required.");
    process.env["DATABASE_URL"] = testUrl;
    const { database } = await import("../../database.js");
    const { AuditCenterService } = await import("./audit-center.service.js");
    const suffix = randomUUID();
    const actorName = `Audit actor ${suffix}`;
    const actor = await database.user.create({ data: { name: actorName,
      email: `audit-${suffix}@example.invalid`, role: "PLATFORM_ADMIN", emailVerified: true } });
    const partner = await database.partnerCompany.create({ data: {
      legalName: `Audit agency ${suffix}`, status: "ACTIVE" } });
    const booking = await database.booking.create({ data: { partnerCompanyId: partner.id,
      approvalStatus: "SUBMITTED", serviceDate: new Date(), customerCurrencyCode: "USD",
      settlementCurrencyCode: "USD", createdByUserId: actor.id, updatedByUserId: actor.id } });
    const event = await database.bookingLifecycleEvent.create({ data: { bookingId: booking.id,
      fromStatus: "DRAFT", toStatus: "SUBMITTED", actorId: actor.id,
      reason: "Submitted for audit integration verification" } });
    try {
      const day = new Date().toISOString().slice(0, 10);
      const filter = { from: day, to: day, category: "BOOKING", actor: actorName,
        partnerCompanyId: partner.id, bookingId: booking.id, entityType: "BOOKING",
        action: "SUBMITTED", page: 1 };
      const service = new AuditCenterService();
      const matching = await service.list(filter);
      assert.equal(matching.total, 1);
      assert.equal(matching.items[0]?.id, event.id);
      assert.equal(matching.items[0]?.actorEmail, actor.email);
      assert.equal(matching.items[0]?.partnerCompanyId, partner.id);
      const csv = await service.csv(filter);
      assert.match(csv, /"occurred_at","category","action"/);
      assert.match(csv, /"BOOKING_SUBMITTED"/);
      const absent = await service.list({ ...filter, partnerCompanyId: randomUUID() });
      assert.equal(absent.total, 0);
      assert.deepEqual(absent.items, []);
      const secondEvent = await database.bookingLifecycleEvent.create({ data: { bookingId: booking.id,
        fromStatus: "SUBMITTED", toStatus: "UNDER_REVIEW", actorId: actor.id, createdAt: event.createdAt,
        reason: "Second audit cursor event" } });
      const allActions = { ...filter, action: null };
      const first = await service.list(allActions, 1, null);
      assert.equal(first.total, 3);
      assert.ok(first.nextCursor);
      const next = await service.list(allActions, 1, first.nextCursor);
      assert.ok(next.nextCursor);
      const third=await service.list(allActions,1,next.nextCursor);
      assert.equal(third.nextCursor,null);
      assert.deepEqual(new Set([first.items[0]?.id, next.items[0]?.id,third.items[0]?.id]), new Set([event.id, secondEvent.id,booking.id]));
      assert.equal([first,next,third].flatMap(page=>page.items).filter(row=>row.action==='BOOKING_CREATED').length,1);
    } finally {
      // Immutable audit rows intentionally remain until this isolated schema is discarded.
      await database.$disconnect();
    }
  });
