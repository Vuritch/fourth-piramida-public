import assert from "node:assert/strict";
import test from "node:test";
import { openData, sealData } from "./sealed-data.js";

test("protected data uses unique ciphertext and rejects tampering and another purpose", () => {
  const original = "test-only-passport-1234", sealed = sealData(original, "test-purpose");
  assert.equal(openData(sealed, "test-purpose"), original);
  assert.notEqual(sealed, sealData(original, "test-purpose"));
  assert.ok(!sealed.includes(original));
  assert.throws(() => openData(sealed, "another-purpose"));
  const bytes = Buffer.from(sealed.slice(3), "base64"); bytes[bytes.length - 1] = (bytes[bytes.length - 1] ?? 0) ^ 1;
  assert.throws(() => openData(`v1:${bytes.toString("base64")}`, "test-purpose"));
});
