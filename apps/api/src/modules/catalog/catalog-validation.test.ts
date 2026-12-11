import assert from "node:assert/strict";
import test from "node:test";
import { catalogValidation } from "./catalog-validation.js";
import { createProductSchema, updateProductSchema, createProductCategorySchema } from "./product-catalog.schemas.js";
import { setOptionPriceSchema } from "./product-options.schemas.js";
import { putProductTranslationSchema } from "./product-content.schemas.js";

const product = { code: "TEST_TOUR", name: "Test tour", categoryId: "e88bd864-7840-42dd-9ec0-f8f62601289b", serviceLocation: "Cairo", bookingUnit: "PER_PERSON" };
test("cutoff errors identify the field, allowed range and hours", () => {
  for (const value of [-1, 10081]) {
    const parsed = createProductSchema.safeParse({ ...product, bookingCutoffMinutes: value });
    assert.equal(parsed.success, false);
    const result = catalogValidation(parsed.error);
    assert.equal(result.message, "Booking cutoff must be between 0 and 168 hours.");
    assert.equal(result.issues[0]?.path, "bookingCutoffMinutes");
  }
});
test("blank cutoff stays null, zero remains a valid value, and duration bounds hold", () => {
  for (const value of [null, 0, 10080]) assert.equal(createProductSchema.parse({ ...product, bookingCutoffMinutes: value }).bookingCutoffMinutes, value);
  for (const durationMinutes of [0, 10081]) assert.match(catalogValidation(createProductSchema.safeParse({ ...product, durationMinutes }).error).message, /duration.*1 minute.*168 hours/i);
});
test("an update version alone is not a change and invalid versions are rejected", () => {
  assert.equal(updateProductSchema.safeParse({ expectedUpdatedAt: new Date().toISOString() }).success, false);
  assert.equal(updateProductSchema.safeParse({ name: "Test", expectedUpdatedAt: "yesterday" }).success, false);
  assert.equal(updateProductSchema.safeParse({ name: "Test", expectedUpdatedAt: new Date().toISOString() }).success, true);
});
test("required text is trimmed and has actionable length errors", () => {
  for (const name of [" ", "a", "a".repeat(201)]) {
    const result = catalogValidation(createProductSchema.safeParse({ ...product, name }).error);
    assert.match(result.message, /Tour name.*(2|200).*characters/);
    assert.equal(result.issues[0]?.path, "name");
  }
});
test("hyphenated category codes give the category-specific rule", () => {
  const result = catalogValidation(createProductCategorySchema.safeParse({ name: "City tours", code: "CITY-TOURS" }).error);
  assert.match(result.message, /Category code.*underscore/);
  assert.equal(createProductCategorySchema.safeParse({ name: "رحلات القاهرة", code: "CITY_TOURS" }).success, true);
});
test("money validation rejects negative, exponent and excess precision values clearly", () => {
  for (const amount of ["-1", "1.111", "1e3", "NaN"]) assert.match(catalogValidation(setOptionPriceSchema.safeParse({ unit: "PERSON", amount }).error).message, /USD price.*0.*2 decimal/);
  for (const amount of ["0", "0.00", "75.50"]) assert.equal(setOptionPriceSchema.safeParse({ unit: "PERSON", amount }).success, true);
});
test("long summaries get a field-specific message", () => {
  const result = catalogValidation(putProductTranslationSchema.safeParse({ name: "Tour", shortDescription: "a".repeat(501) }).error);
  assert.match(result.message, /Short description.*500/);
});
test("unknown fields and empty error fallback give recovery instructions", () => {
  assert.match(catalogValidation(updateProductSchema.safeParse({ name: "Test", oldField: "x" }).error).message, /Refresh the editor/);
  assert.match(catalogValidation().message, /valid tour.*entered values/);
});
