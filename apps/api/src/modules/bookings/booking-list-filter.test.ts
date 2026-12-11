import assert from "node:assert/strict";
import test from "node:test";
import { bookingListFilterSchema, bookingListWhere } from "./booking-list-filter.js";

test("rejected and combined cancelled/no-show filters retain their separate status meanings", () => {
  const rejected = bookingListWhere(bookingListFilterSchema.parse({ status: "REJECTED" }));
  assert.ok("approvalStatus" in rejected);
  assert.equal(rejected.approvalStatus, "REJECTED");
  for (const status of ["CANCELLED", "NO_SHOW"]) {
    const cancelled = bookingListWhere(bookingListFilterSchema.parse({ status }));
    assert.ok("exceptionStatus" in cancelled);
    assert.deepEqual(cancelled.exceptionStatus, { in: ["CANCELLED", "NO_SHOW"] });
  }
});

test("pickup needed and pickup assigned filters generate correct Prisma operational constraints", () => {
  const needed = bookingListWhere(bookingListFilterSchema.parse({ status: "PICKUP_NEEDED" })) as any;
  assert.equal(needed.approvalStatus, "CONFIRMED");
  assert.deepEqual(needed.completionStatus, { not: "COMPLETED" });
  assert.equal(needed.exceptionStatus, "NONE");
  assert.ok("OR" in needed && Array.isArray(needed.OR));

  const assigned = bookingListWhere(bookingListFilterSchema.parse({ status: "PICKUP_ASSIGNED" })) as any;
  assert.equal(assigned.approvalStatus, "CONFIRMED");
  assert.deepEqual(assigned.completionStatus, { not: "COMPLETED" });
  assert.equal(assigned.exceptionStatus, "NONE");
  assert.deepEqual(assigned.pickupAssignedAt, { not: null });
  assert.deepEqual(assigned.pickupLocalTime, { not: null });
  assert.equal(assigned.pickupNeedsReconfirmation, false);

  const pickupAssignedParam = bookingListWhere(bookingListFilterSchema.parse({ pickup: "ASSIGNED" })) as any;
  assert.deepEqual(pickupAssignedParam.pickupAssignedAt, { not: null });
  assert.deepEqual(pickupAssignedParam.pickupLocalTime, { not: null });
});

test("booking date filters include the full end day and keep service and Cairo creation dates separate", () => {
  const where = bookingListWhere({ serviceFrom: "2026-10-01", serviceTo: "2026-10-01",
    createdFrom: "2026-10-01", createdTo: "2026-10-01", status: "CONFIRMED", search: " FP-2026 " });
  assert.equal(where.serviceDate?.gte?.toISOString(), "2026-10-01T00:00:00.000Z");
  assert.equal(where.serviceDate?.lt?.toISOString(), "2026-10-02T00:00:00.000Z");
  assert.equal(where.createdAt?.gte?.toISOString(), "2026-09-30T21:00:00.000Z");
  assert.equal(where.createdAt?.lt?.toISOString(), "2026-10-01T21:00:00.000Z");
  assert.equal("approvalStatus" in where && where.approvalStatus, "CONFIRMED");
  assert.equal(where.AND.length, 1);
  assert.ok(bookingListFilterSchema.safeParse({ serviceFrom: "2026-10-01", serviceTo: "2026-10-01" }).success);
  for (const input of [{ serviceFrom: "2026-10-02", serviceTo: "2026-10-01" },
    { createdFrom: "2026-10-02", createdTo: "2026-10-01" }, { serviceFrom: "2026-02-30" }]) {
    assert.equal(bookingListFilterSchema.safeParse(input).success, false);
  }
});
