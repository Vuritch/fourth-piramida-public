import assert from "node:assert/strict";
import test from "node:test";
import { safeApplicationLink } from "./safe-navigation";
test("legacy statement links open existing workspaces and retain other query state", () => {
  const id = "01234567-89ab-4def-8123-0123456789ab";
  assert.equal(safeApplicationLink(`/partner/finance/statements/${id}`), `/partner/statements?statementId=${id}`);
  assert.equal(safeApplicationLink(`/platform/finance/statements/${id}?messageId=m#details`), `/statements?messageId=m&statementId=${id}#details`);
  assert.equal(safeApplicationLink(`/statements?statementId=${id}`), `/statements?statementId=${id}`);
});
test("link compatibility retains navigation's URL safety boundaries", () => {
  for (const value of ["https://evil.invalid", "//evil.invalid", "/%2f%2fevil.invalid", "/\\evil.invalid", "javascript:alert(1)", "/bad\npath"]) assert.equal(safeApplicationLink(value), null);
  assert.equal(safeApplicationLink("/bookings?bookingId=fixture"), "/bookings?bookingId=fixture");
});
