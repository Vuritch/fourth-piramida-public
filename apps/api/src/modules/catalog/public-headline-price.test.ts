import assert from "node:assert/strict";
import test from "node:test";
import { formatPublicTrip, getPublicProductSelect } from "./public-catalog.routes.js";

const price = (amount: string, unit = "ADULT", currencyCode = "USD") => ({ amount: Number(amount), unit, currencyCode });
const choice = (basePrices: object[], isIncluded = false) => ({ code: "ENTRY", label: "Entry", isIncluded, basePrices });
const required = (choices: object[]) => [{ code: "ENTRY", label: "Entry", isRequired: true, choices }];
const product = {
  id: "test", code: "TEST", name: "Test", bookingUnit: "PER_PERSON", translations: [], media: [],
  category: { code: "TEST", name: "Test", sortOrder: 0, translations: [] },
  basePrices: [{ chargeUnit: "ADULT", amount: "80", currencyCode: "USD" }], priceComponents: [], optionGroups: [],
};

for (const [label, changes, expected] of [
  ["additive adult and booking option rows", { optionGroups: required([choice([price("15"), price("10", "BOOKING")])]) }, "105.00"],
  ["infant rows never substitute for adult rows", { optionGroups: required([choice([price("0", "INFANT"), price("15")])]) }, "95.00"],
  ["missing mandatory price", { optionGroups: required([choice([])]) }, null],
  ["missing mandatory choices", { optionGroups: required([]) }, null],
  ["included mandatory choice", { optionGroups: required([choice([], true)]) }, "80.00"],
  ["cheapest complete mandatory choice", { optionGroups: required([choice([price("15"), price("10", "BOOKING")]), choice([price("20")])]) }, "100.00"],
  ["unpriced choice is not free", { optionGroups: required([choice([]), choice([price("20")])]) }, "100.00"],
  ["mixed currency option cannot be summed", { optionGroups: required([choice([price("15", "ADULT", "EUR")])]) }, null],
  ["missing adult base does not fall back to infant price", { basePrices: [{ chargeUnit: "INFANT", amount: "0", currencyCode: "USD" }] }, null],
  ["components include mandatory flat and vehicle charges", { bookingUnit: "MIXED", priceComponents: [
    { kind: "PERSON", basePrices: [price("80")] }, { kind: "FLAT", basePrices: [price("30")] },
    { kind: "VEHICLE", basePrices: [price("50")] },
  ] }, "160.00"],
  ["unpriced component never falls back to legacy base", { priceComponents: [{ kind: "PERSON", basePrices: [] }] }, null],
  ["group uses unit base", { bookingUnit: "PER_GROUP", basePrices: [{ chargeUnit: "UNIT", amount: "150", currencyCode: "USD" }] }, "150.00"],
  ["per-unit mandatory service uses its minimum quantity", { optionGroups: required([{
    ...choice([price("10", "FLAT")]), id: "00000000-0000-4000-8000-000000000001", extraPricingUnit: "PER_UNIT",
    minQuantity: 2, maxQuantity: 5, partnerSelectable: true, eligibleAdults: true, eligibleChildren: true, eligibleInfants: false,
  }]) }, "100.00"],
] as const) {
  test(`Public headline: ${label}`, () => {
    const result = formatPublicTrip({ ...product, ...changes }, "en", "en");
    assert.equal(result.fromPrice?.amount ?? null, expected);
  });
}

test("Public price eligibility is evaluated for each request", () => {
  const first = new Date("2026-10-18T00:00:00Z"), later = new Date("2026-10-18T01:00:00Z");
  assert.equal(getPublicProductSelect(first).basePrices.where.effectiveFrom.lte, first);
  assert.equal(getPublicProductSelect(later).basePrices.where.effectiveFrom.lte, later);
});

for (const [label, changes, basis] of [
  ["legacy group", { bookingUnit: "PER_GROUP", basePrices: [{ chargeUnit: "UNIT", amount: "150", currencyCode: "USD" }] }, "PERSON"],
  ["flat fee", { priceComponents: [{ kind: "FLAT", basePrices: [price("30")] }] }, "PERSON"],
  ["vehicle", { priceComponents: [{ kind: "VEHICLE", basePrices: [price("50")] }] }, "PERSON"],
  ["person plus flat fee", { priceComponents: [{ kind: "PERSON", basePrices: [price("80")] }, { kind: "FLAT", basePrices: [price("30")] }] }, "PERSON"],
  ["person plus mandatory booking charge", { optionGroups: required([choice([price("15"), price("10", "BOOKING")])]) }, "PERSON"],
  ["person plus mandatory person charge", { optionGroups: required([choice([price("15")])]) }, "PERSON"],
] as const) test(`Public headline basis: ${label}`, () => {
  assert.equal(formatPublicTrip({ ...product, ...changes }, "en", "en").fromPrice?.basis, basis);
});
