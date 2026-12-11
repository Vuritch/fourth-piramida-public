import { cleanupOwnedUsers } from "../../test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const testDatabaseUrl = process.env["TEST_DATABASE_URL"];
const isolatedSchema = testDatabaseUrl
  ? new URL(testDatabaseUrl).searchParams.get("schema")?.startsWith("fp_test_")
  : false;

test("capacity holds serialize concurrent bookings and release their usage", { skip: !isolatedSchema }, async () => {
  if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL is required.");
  process.env["DATABASE_URL"] = testDatabaseUrl;
  const { database } = await import("../../database.js");
  const { BookingCapacityService, BookingCapacityConflictError } = await import("./booking-capacity.service.js");
  const service = new BookingCapacityService();
  const suffix = randomUUID().replaceAll("-", "");
  const serviceDate = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  const seasonStart = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const seasonEnd = new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10);
  let partnerId: string | undefined;
  let userId: string | undefined;
  let categoryId: string | undefined;
  let productId: string | undefined;
  const bookingIds: string[] = [];
  try {
    const partner = await database.partnerCompany.create({ data: { legalName: `Capacity ${suffix}`, status: "ACTIVE" } });
    partnerId = partner.id;
    const user = await database.user.create({ data: { name: "Capacity actor", email: `capacity-${suffix}@example.invalid`,
      role: "PLATFORM_ADMIN", emailVerified: true } });
    userId = user.id;
    const category = await database.productCategory.create({ data: { code: `CAP_${suffix.toUpperCase()}`, name: "Capacity test" } });
    categoryId = category.id;
    const product = await database.product.create({ data: { code: `CAP_${suffix.toUpperCase()}`, name: "Capacity product",
      categoryId, serviceLocation: "Cairo", bookingUnit: "PER_GROUP", status: "PUBLISHED" } });
    productId = product.id;
    await database.productAvailabilityPolicy.create({ data: { productId, serviceMode: "DATE_ONLY", timeZone: "Africa/Cairo",
      localStartTime: "09:00", capacityMode: "UNLIMITED", defaultCapacity: null } });
    await database.productDateOverride.create({ data: { productId, serviceDate: new Date(`${serviceDate}T00:00:00Z`), state: "OPEN", capacityLimit: 3 } });
    await database.productOperatingSeason.create({ data: { productId, startDate: new Date(`${seasonStart}T00:00:00Z`),
      endDate: new Date(`${seasonEnd}T00:00:00Z`), weekdays: [0, 1, 2, 3, 4, 5, 6] } });
    // More concurrent transactions than the default five-connection pool.
    for (let index = 0; index < 12; index += 1) {
      const booking = await database.booking.create({ data: { partnerCompanyId: partnerId, productId,
        serviceDate: new Date(`${serviceDate}T00:00:00Z`), adultCount: 2, childCount: 1,
        approvalStatus: "SUBMITTED", createdByUserId: userId, updatedByUserId: userId } });
      bookingIds.push(booking.id);
    }
    const results = await Promise.allSettled(bookingIds.map((bookingId) => service.reserve(bookingId, userId!)));
    assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
    assert.equal(results.filter((result) => result.status === "rejected").length, 11);
    const rejection = results.find((result) => result.status === "rejected");
    assert.ok(rejection?.status === "rejected" && rejection.reason instanceof BookingCapacityConflictError);
    assert.deepEqual(await service.usage(productId, serviceDate, null, 3), { held: 3, confirmed: 0, remaining: 0 });
    const heldId = bookingIds[results.findIndex((result) => result.status === "fulfilled")]!;
    const freeId = bookingIds[results.findIndex((result) => result.status === "rejected")]!;
    await service.transition(heldId, "RELEASED", userId, "Customer cancelled before confirmation");
    assert.deepEqual(await service.usage(productId, serviceDate, null, 3), { held: 0, confirmed: 0, remaining: 3 });
    await service.reserve(freeId, userId);
    await service.transition(freeId, "CONFIRMED", userId);
    assert.deepEqual(await service.usage(productId, serviceDate, null, 3), { held: 0, confirmed: 3, remaining: 0 });
    const events = await database.capacityReservationEvent.findMany({ where: { bookingId: { in: bookingIds } } });
    assert.deepEqual(events.map((item) => item.status).sort(), ["CONFIRMED", "HELD", "HELD", "RELEASED"]);
  } finally {
    await database.capacityReservationEvent.deleteMany({ where: { bookingId: { in: bookingIds } } });
    await database.capacityReservation.deleteMany({ where: { bookingId: { in: bookingIds } } });
    await database.booking.deleteMany({ where: { id: { in: bookingIds } } });
    if (productId) await database.product.delete({ where: { id: productId } });
    if (categoryId) await database.productCategory.delete({ where: { id: categoryId } });
    if (userId) await cleanupOwnedUsers(database, "delete", { where: { id: userId } });
    if (partnerId) await database.partnerCompany.delete({ where: { id: partnerId } });
    await database.$disconnect();
  }
});

test("dated limits on unlimited tours count existing guests and share seats across tour time slots", { skip: !isolatedSchema }, async () => {
  process.env["DATABASE_URL"] = testDatabaseUrl!;
  const { database } = await import("../../database.js");
  const { BookingCapacityService, BookingCapacityConflictError } = await import("./booking-capacity.service.js");
  const service = new BookingCapacityService();
  const code = `DAY_${randomUUID().replaceAll("-", "").toUpperCase()}`;
  const date = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  const serviceDate = new Date(`${date}T00:00:00Z`);
  const partner = await database.partnerCompany.create({ data: { legalName: code, status: "ACTIVE" } });
  const user = await database.user.create({ data: { name: "Seat admin", email: `${code}@example.invalid`, role: "PLATFORM_ADMIN" } });
  const category = await database.productCategory.create({ data: { code, name: "Dated seats" } });
  const product = await database.product.create({ data: { code, name: "Dated seats", categoryId: category.id,
    serviceLocation: "Cairo", bookingUnit: "PER_PERSON", status: "PUBLISHED" } });
  const bookingIds: string[] = [];
  try {
    await database.productAvailabilityPolicy.create({ data: { productId: product.id, serviceMode: "SCHEDULED", capacityMode: "UNLIMITED" } });
    await database.productOperatingSeason.create({ data: { productId: product.id, startDate: serviceDate, endDate: serviceDate, weekdays: [0, 1, 2, 3, 4, 5, 6] } });
    for (const localTime of ["09:00", "17:00"]) await database.productDepartureRule.create({ data: {
      productId: product.id, startDate: serviceDate, endDate: serviceDate, weekdays: [0, 1, 2, 3, 4, 5, 6], localTime,
    } });
    for (const [departureLocalTime, adultCount] of [["09:00", 3], ["17:00", 2], ["09:00", 1]] as const) {
      const booking = await database.booking.create({ data: { partnerCompanyId: partner.id, productId: product.id,
        serviceDate, departureLocalTime, adultCount, approvalStatus: "SUBMITTED", createdByUserId: user.id, updatedByUserId: user.id } });
      bookingIds.push(booking.id);
    }
    // Simulate a historical unlimited booking that stored one unit for three guests.
    await database.capacityReservation.create({ data: { bookingId: bookingIds[0]!, productId: product.id,
      serviceDate, departureLocalTime: "09:00", capacityMode: "UNLIMITED", units: 1, status: "CONFIRMED" } });
    await database.productDateOverride.create({ data: { productId: product.id, serviceDate, state: "OPEN", capacityLimit: 5 } });
    assert.deepEqual(await service.usage(product.id, date, undefined, 5, "UNLIMITED"), { held: 0, confirmed: 3, remaining: 2 });
    const held = await service.reserve(bookingIds[1]!, user.id);
    assert.equal(held.units, 2);
    assert.deepEqual(await service.usage(product.id, date, undefined, 5, "UNLIMITED"), { held: 2, confirmed: 3, remaining: 0 });
    await assert.rejects(service.reserve(bookingIds[2]!, user.id), BookingCapacityConflictError);
    await service.transition(bookingIds[0]!, "RELEASED", user.id, "Partial test day released");
    await service.reserve(bookingIds[2]!, user.id);
    assert.deepEqual(await service.usage(product.id, date, undefined, 5, "UNLIMITED"), { held: 3, confirmed: 0, remaining: 2 });
    await database.productDateOverride.update({ where: { productId_serviceDate: { productId: product.id, serviceDate } }, data: { state: "BLOCKED", capacityLimit: null } });
    await assert.rejects(service.reserve(bookingIds[0]!, user.id), BookingCapacityConflictError);
    assert.equal(await database.capacityReservation.count({ where: { bookingId: { in: bookingIds }, status: "HELD" } }), 2);
  } finally {
    await database.capacityReservationEvent.deleteMany({ where: { bookingId: { in: bookingIds } } });
    await database.capacityReservation.deleteMany({ where: { bookingId: { in: bookingIds } } });
    await database.booking.deleteMany({ where: { id: { in: bookingIds } } });
    await database.product.delete({ where: { id: product.id } });
    await database.productCategory.delete({ where: { id: category.id } });
    await cleanupOwnedUsers(database, "delete", { where: { id: user.id } });
    await database.partnerCompany.delete({ where: { id: partner.id } });
    await database.$disconnect();
  }
});
