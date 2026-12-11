import assert from "node:assert/strict";
import test from "node:test";
const { safeApplicationLink } = await import(new URL("../../web/lib/safe-navigation.ts", import.meta.url).href);
test("application navigation accepts internal queries and rejects schemes, authority URLs and controls", () => {
  for (const value of ["/bookings?bookingId=123", "/search?q=hotel%20name", "/partner/finance#history"]) assert.equal(safeApplicationLink(value), value);
  for (const value of ["javascript:alert(1)", "https://other.invalid", "//other.invalid", "/\\other.invalid", "/%2fother.invalid", "/%5cother.invalid", "/%00", "/%xx", null, 12]) assert.equal(safeApplicationLink(value), null);
});
