import assert from "node:assert/strict";
import test from "node:test";
import { legacyPickupUrl } from "./legacy-pickup-url";
const id = "00000000-0000-4000-8000-000000000001", now = new Date("2026-10-23T22:30:00Z");
test("legacy pickup links open the intended booking popup and preserve valid date filters", () => {
  assert.equal(legacyPickupUrl({ bookingId: id, serviceFrom: "2026-10-23", serviceTo: "2026-10-24" }), `/bookings?pickupBookingId=${id}&serviceFrom=2026-10-23&serviceTo=2026-10-24`);
  assert.equal(legacyPickupUrl({ id }), `/bookings?pickupBookingId=${id}`);
  assert.equal(legacyPickupUrl({ date: "TODAY" }, now), "/bookings?serviceFrom=2026-10-24&serviceTo=2026-10-24");
  assert.equal(legacyPickupUrl({ date: "TOMORROW" }, now), "/bookings?serviceFrom=2026-10-25&serviceTo=2026-10-25");
  assert.equal(legacyPickupUrl({ date: "WEEK" }, now), "/bookings?serviceFrom=2026-10-24&serviceTo=2026-10-31");
});
test("legacy redirect drops malformed identifiers, arrays, impossible dates and reversed ranges", () => {
  assert.equal(legacyPickupUrl({ bookingId: "//external.invalid", serviceFrom: "2026-02-30", serviceTo: "2026-10-24" }), "/bookings");
  assert.equal(legacyPickupUrl({ id: [id], date: ["TODAY"] }), "/bookings");
  assert.equal(legacyPickupUrl({ serviceFrom: "2026-10-24", serviceTo: "2026-10-23" }), "/bookings");
});
