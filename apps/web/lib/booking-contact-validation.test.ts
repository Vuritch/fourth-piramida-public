import assert from "node:assert/strict";
import test from "node:test";
import { normalizeWhatsAppNumber, validateCollectionAmount, validateWhatsAppNumber } from "./booking-contact-validation";

test("optional collection stays blank and valid positive values retain decimal precision", () => {
  assert.equal(validateCollectionAmount(""), null);
  for (const value of ["0.01", "150", "150.25", "999999999999.99"]) assert.equal(validateCollectionAmount(value), null, value);
  assert.ok(validateCollectionAmount("", true));
});
test("collection validation rejects letters, signs, exponent syntax, excess precision and oversized values", () => {
  for (const value of ["assadas", " ", "-1", "+10", "1e3", "NaN", "Infinity", "1,50", "1.234", "1000000000000", "0", "0.00"])
    assert.ok(validateCollectionAmount(value), value);
});
test("WhatsApp validation permits formatted international values and normalizes Arabic digits", () => {
  for (const value of ["+48 123 456 789", "+20 (100) 000-0000", "+٢٠١٠٠٠٠٠٠٠٠٠", "+۲۰۱۰۰۰۰۰۰۰۰۰"])
    assert.equal(validateWhatsAppNumber(value, true), null, value);
  assert.equal(normalizeWhatsAppNumber("+٢٠ (١٠٠) ٠٠٠-٠٠٠٠"), "+201000000000");
});
test("WhatsApp rejects missing required values, letters, missing plus and invalid international lengths", () => {
  assert.equal(validateWhatsAppNumber(""), null);
  for (const value of ["", "+48", "+4812", "201000000000", "+00123456789", "+481234abc789", "+1234567890123456"])
    assert.ok(validateWhatsAppNumber(value, true), value);
});
