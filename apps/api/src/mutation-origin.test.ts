import assert from "node:assert/strict";
import test from "node:test";
import { mutationOriginAllowed } from "./mutation-origin.js";

test("cookie mutations reject foreign, null, and missing browser origins", () => {
  const origin = "https://portal.example.com";
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    assert.equal(mutationOriginAllowed(method, "https://evil.example.com", "same-site", origin), false);
    assert.equal(mutationOriginAllowed(method, "null", undefined, origin), false);
    assert.equal(mutationOriginAllowed(method, undefined, "cross-site", origin), false);
    assert.equal(mutationOriginAllowed(method, undefined, "same-origin", origin), false);
    assert.equal(mutationOriginAllowed(method, origin, "same-origin", origin), true);
    assert.equal(mutationOriginAllowed(method, undefined, undefined, origin), true);
  }
  assert.equal(mutationOriginAllowed("GET", "https://evil.example.com", "cross-site", origin), true);
});
