import assert from "node:assert/strict";
import test from "node:test";
import { streamCursor, readStreamCursor } from "./notification-stream.js";
test("stream reconnect cursors are recipient bound, finite and cannot inject SSE fields", () => {
  const own = "01800000-0000-7000-8000-000000000001", other = "01800000-0000-7000-8000-000000000002";
  assert.equal(readStreamCursor(streamCursor(own, 9223372036854775807n), own), `${own}:9223372036854775807`);
  for (const bad of [streamCursor(other, 1n), `${own}:01`, `${own}:-1`, `${own}:1\nevent: other`, `${own}:${"9".repeat(30)}`, [streamCursor(own, 1n)]]) assert.equal(readStreamCursor(bad, own), null);
});
