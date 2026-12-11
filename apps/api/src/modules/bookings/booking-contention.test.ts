import assert from "node:assert/strict";
import test from "node:test";
import { bookingContentionMessage } from "./booking-contention.js";
test("transaction contention gives safe refresh guidance without hiding unrelated transaction failures", () => {
  for (const error of [{ code: "P2024" }, { code: "P2028", meta: { error: "Unable to start a transaction in the given time." } },
    { code: "P2028", meta: { error: "Transaction already closed: A query cannot be executed on an expired transaction." } }]) {
    assert.match(bookingContentionMessage(error)!, /Refresh the booking to check its current status/);
  }
  for (const error of [null, new Error("Unknown failure"), { code: "P2028", message: "Invalid transaction client" }, { code: "P2002" }]) assert.equal(bookingContentionMessage(error), null);
});
