import { cleanupOwnedUsers } from "../../test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const testDatabaseUrl = process.env["TEST_DATABASE_URL"];
const isolatedSchema = testDatabaseUrl && /^fp_test_[a-z0-9_]+$/.test(new URL(testDatabaseUrl).searchParams.get("schema") ?? "");

test("published schedules support audited extra dates and reject stale admin edits", { skip: !isolatedSchema }, async () => {
  process.env["DATABASE_URL"] = testDatabaseUrl!;
  const { database } = await import("../../database.js");
  const { PrismaProductAvailabilityRepository } = await import("./prisma-product-availability.repository.js");
  const { ProductAvailabilityService, AvailabilityConflictError } = await import("./product-availability.service.js");
  const service = new ProductAvailabilityService(new PrismaProductAvailabilityRepository());
  const code = `LIVE_${randomUUID().replaceAll("-", "").toUpperCase()}`;
  const category = await database.productCategory.create({ data: { code, name: "Live availability" } });
  const product = await database.product.create({ data: { code, name: "Live availability", categoryId: category.id,
    serviceLocation: "Cairo", bookingUnit: "PER_PERSON" } });
  const actor = await database.user.create({ data: { name: "Availability admin", email: `${code}@example.invalid`, role: "PLATFORM_ADMIN" } });
  try {
    const first = await service.replace(product.id, {
      policy: { serviceMode: "SCHEDULED", timeZone: "Africa/Cairo", localStartTime: "09:00", minLeadMinutes: 0,
        maxAdvanceDays: 3650, onRequestDefault: false, isSuspended: false, capacityMode: "UNLIMITED", defaultCapacity: null, fewLeftThreshold: 3 },
      seasons: [{ startDate: "2026-01-01", endDate: "2028-12-31", weekdays: [1], isActive: true }],
      dateOverrides: [], departureExceptions: [],
      departureRules: [{ startDate: "2026-01-01", endDate: "2028-12-31", weekdays: [1], localTime: "09:00", capacityLimit: null, onRequest: false, isActive: true }],
    });
    await database.product.update({ where: { id: product.id }, data: { status: "PUBLISHED" } });
    const { updatedAt: _version, productId: _id, productStatus: _status, bookingCutoffMinutes: _cutoff, ...config } = first;
    const extra = { ...config,
      dateOverrides: [{ serviceDate: "2026-11-06", state: "OPEN" as const, capacityLimit: 6, reason: "Extra Friday" }],
      departureExceptions: [{ serviceDate: "2026-11-06", localTime: "12:00", state: "OPEN" as const, capacityLimit: null, reason: "Extra Friday" }],
    };
    await assert.rejects(service.replace(product.id, extra), AvailabilityConflictError);
    const saved = await service.replace(product.id, extra, { expectedUpdatedAt: first.updatedAt!,
      context: { actorId: actor.id, requestId: null, reason: "Extra Friday for this tour" } });
    assert.equal(saved.productStatus, "PUBLISHED");
    assert.notEqual(saved.updatedAt, first.updatedAt);
    const preview = await service.preview(product.id, "2026-11-06", new Date("2026-10-01T00:00:00Z"));
    assert.equal(preview.state, "OPEN");
    assert.equal(preview.dailyCapacityLimit, 6);
    assert.deepEqual(preview.departures.map((row) => row.localTime), ["12:00"]);
    // Extra departures can use the same immediate stop-sell controls as recurring ones.
    await service.changeStopSell(product.id, "2026-11-06", "12:00", true, "Guide unavailable", actor.id);
    assert.equal((await service.preview(product.id, "2026-11-06", new Date("2026-10-01T00:00:00Z"))).state, "CLOSED");
    await service.changeStopSell(product.id, "2026-11-06", "12:00", false, "Guide available again", actor.id);
    const concurrent = await Promise.allSettled([6, 7].map((limit) => service.replace(product.id,
      { ...extra, dateOverrides: [{ ...extra.dateOverrides[0]!, capacityLimit: limit }] },
      { expectedUpdatedAt: saved.updatedAt!, context: { actorId: actor.id, requestId: null, reason: "Revise dated seat limit" } })));
    assert.equal(concurrent.filter((item) => item.status === "fulfilled").length, 1);
    const rejected = concurrent.find((item) => item.status === "rejected");
    assert.ok(rejected?.status === "rejected" && rejected.reason instanceof AvailabilityConflictError);
    const audits = await database.administrativeAuditEvent.findMany({ where: { entityId: product.id, action: "AVAILABILITY_UPDATED" } });
    assert.equal(audits.length, 3);
    assert.equal(audits.filter((row) => row.actorId === actor.id).length, 2);
  } finally {
    await database.productStopSellEvent.deleteMany({ where: { productId: product.id } });
    await database.product.delete({ where: { id: product.id } });
    await database.productCategory.delete({ where: { id: category.id } });
    await cleanupOwnedUsers(database, "delete", { where: { id: actor.id } });
    await database.$disconnect();
  }
});
