import assert from "node:assert/strict";
import test from "node:test";
import { resolveLegacyBookingTiming } from "./booking-timing-backfill.js";

const at = new Date("2026-10-01T12:00:00Z");
const future = new Date("2026-10-03T05:00:00Z"), past = new Date("2026-09-25T05:00:00Z");
function candidate(start = future, details: unknown = {}) {
  return { serviceStartsAt: start, snapshotDetails: details, productDurationMinutes: 300, productStatus: "PUBLISHED" };
}
test("legacy timing uses booking history before today's product duration", () => {
  const result = resolveLegacyBookingTiming(candidate(past, { serviceTiming: { durationMinutes: 120 } }), at);
  assert.deepEqual(result, { start: past, end: new Date("2026-09-25T07:00:00Z"),
    durationMinutes: 120, source: "HISTORICAL_SNAPSHOT" });
  assert.equal("reviewReason" in resolveLegacyBookingTiming(candidate(past), at), true);
  const upcoming = resolveLegacyBookingTiming(candidate(), at);
  assert.equal("source" in upcoming && upcoming.source, "CURRENT_PRODUCT_UPCOMING");
  assert.equal("end" in upcoming && upcoming.end.toISOString(), "2026-10-03T10:00:00.000Z");
  assert.equal("reviewReason" in resolveLegacyBookingTiming({ ...candidate(), productDurationMinutes: null }, at), true);
  assert.equal("reviewReason" in resolveLegacyBookingTiming({ ...candidate(), serviceStartsAt: null }, at), true);
});
test("ambiguous historical start, end and duration are flagged instead of guessed", () => {
  const examples = [
    { serviceTiming: { durationMinutes: 0 } },
    { serviceTiming: { durationMinutes: "120" } },
    { serviceTiming: { durationMinutes: 120 }, product: { durationMinutes: 240 } },
    { serviceTiming: { serviceStartsAt: "2026-10-03T06:00:00Z", durationMinutes: 120 } },
    { serviceTiming: { serviceEndsAt: "yesterday" } },
    { serviceTiming: { serviceEndsAt: "2026-10-03T04:00:00Z" } },
    { serviceTiming: { serviceEndsAt: "2026-10-03T09:00:00Z", durationMinutes: 120 } },
  ];
  for (const details of examples) assert.ok("reviewReason" in resolveLegacyBookingTiming(candidate(future, details), at));
  const frozenEnd = resolveLegacyBookingTiming(candidate(past, { serviceTiming: { serviceEndsAt: "2026-09-25T08:00:00Z" } }), at);
  assert.equal("source" in frozenEnd && frozenEnd.source, "HISTORICAL_SNAPSHOT");
});
