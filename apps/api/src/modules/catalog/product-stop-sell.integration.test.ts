import { cleanupOwnedUsers } from "../../test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const testDatabaseUrl = process.env["TEST_DATABASE_URL"];
const isolatedSchema = testDatabaseUrl
  ? new URL(testDatabaseUrl).searchParams.get("schema")?.startsWith("fp_test_")
  : false;

test("stop-sell events are audited and govern schedule preview", { skip: !isolatedSchema }, async () => {
  if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL is required.");
  process.env["DATABASE_URL"] = testDatabaseUrl;
  const { database } = await import("../../database.js");
  const { PrismaProductCatalogRepository } = await import("./prisma-product-catalog.repository.js");
  const { PrismaProductAvailabilityRepository } = await import("./prisma-product-availability.repository.js");
  const { ProductAvailabilityService, AvailabilityConflictError } = await import("./product-availability.service.js");
  const catalog = new PrismaProductCatalogRepository();
  const availability = new ProductAvailabilityService(new PrismaProductAvailabilityRepository());
  const suffix = randomUUID().replaceAll("-", "").slice(0, 16).toUpperCase();
  let categoryId: string | undefined;
  let productId: string | undefined;
  let actorId: string | undefined;
  try {
    const category = await catalog.createCategory({ code: `STOP_${suffix}`, name: "Stop sell test", sortOrder: 0 });
    categoryId = category.id;
    const product = await catalog.createProduct({
      code: `STOP_${suffix}`, name: "Stop sell test", categoryId,
      serviceLocation: "Cairo", bookingUnit: "PER_PERSON",
      bookingCutoffMinutes: null, durationMinutes: null,
    });
    productId = product.id;
    const actor = await database.user.create({
      data: { name: "Stop sell test admin", email: `stop-${suffix.toLowerCase()}@example.invalid`, role: "PLATFORM_ADMIN" },
    });
    actorId = actor.id;
    await availability.replace(productId, {
      policy: {
        serviceMode: "SCHEDULED", timeZone: "Africa/Cairo", localStartTime: "09:00",
        minLeadMinutes: 0, maxAdvanceDays: 3650, onRequestDefault: false,
        isSuspended: false, capacityMode: "UNLIMITED", defaultCapacity: null, fewLeftThreshold: 3,
      },
      seasons: [{ startDate: "2026-01-01", endDate: "2028-12-31", weekdays: [0, 1, 2, 3, 4, 5, 6], isActive: true }],
      dateOverrides: [],
      departureRules: [
        { startDate: "2026-01-01", endDate: "2028-12-31", weekdays: [0, 1, 2, 3, 4, 5, 6], localTime: "09:00", capacityLimit: null, onRequest: false, isActive: true },
        { startDate: "2026-01-01", endDate: "2028-12-31", weekdays: [0, 1, 2, 3, 4, 5, 6], localTime: "17:00", capacityLimit: null, onRequest: false, isActive: true },
      ],
      departureExceptions: [],
    });
    const serviceDate = "2026-11-01";
    const now = new Date("2026-09-28T00:00:00Z");
    assert.equal((await availability.preview(productId, serviceDate, now)).departures.length, 2);
    const first = await availability.changeStopSell(productId, serviceDate, "09:00", true, "Vehicle unavailable", actorId);
    assert.equal(first.isStopped, true);
    assert.deepEqual((await availability.preview(productId, serviceDate, now)).departures.map((item) => item.localTime), ["17:00"]);
    await assert.rejects(availability.changeStopSell(productId, serviceDate, "09:00", true, "Duplicate closure", actorId), AvailabilityConflictError);
    await assert.rejects(availability.changeStopSell(productId, serviceDate, "12:00", true, "Unknown tour time slot", actorId), AvailabilityConflictError);
    await availability.changeStopSell(productId, serviceDate, null, true, "Entire date stopped", actorId);
    assert.deepEqual((await availability.preview(productId, serviceDate, now)).reasons, ["STOP_SELL"]);
    await availability.changeStopSell(productId, serviceDate, null, false, "Date sales resumed", actorId);
    assert.deepEqual((await availability.preview(productId, serviceDate, now)).departures.map((item) => item.localTime), ["17:00"]);
    await availability.changeStopSell(productId, serviceDate, "09:00", false, "Tour Time Slot resumed", actorId);
    assert.equal((await availability.preview(productId, serviceDate, now)).departures.length, 2);
    assert.equal((await availability.stopSellHistory(productId)).length, 4);
  } finally {
    if (productId) {
      await database.productStopSellEvent.deleteMany({ where: { productId } });
      await database.product.delete({ where: { id: productId } });
    }
    if (categoryId) await database.productCategory.delete({ where: { id: categoryId } });
    if (actorId) await cleanupOwnedUsers(database, "delete", { where: { id: actorId } });
    await database.$disconnect();
  }
});
