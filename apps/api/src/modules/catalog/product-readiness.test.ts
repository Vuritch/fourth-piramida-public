import assert from "node:assert/strict";
import test from "node:test";

import {
  evaluateProductReadiness,
  ProductNotReadyError,
  ProductReadinessService,
  type ProductReadinessFacts,
} from "./product-readiness.service.js";

const completeTranslations = ["en", "ar", "pl", "de"].map((locale) => ({
  locale,
  name: `Name ${locale}`,
  shortDescription: `Short ${locale}`,
}));

const readyFacts: ProductReadinessFacts = {
  id: "01995c4a-3e81-7000-8000-000000000001",
  status: "DRAFT",
  bookingUnit: "PER_PERSON",
  durationMinutes: 150,
  categoryActive: true,
  categoryTranslationLocales: ["en", "ar", "pl", "de"],
  requiredLocales: ["en", "ar", "pl", "de"],
  hasCoverImage: true,
  translations: completeTranslations,
  currentBasePriceUnits: ["ADULT", "CHILD", "INFANT"],
  ageBands: [
    { code: "INFANT", minAgeYears: 0, maxAgeYears: 2 },
    { code: "CHILD", minAgeYears: 3, maxAgeYears: 11 },
    { code: "ADULT", minAgeYears: 12, maxAgeYears: null },
  ],
  availability: { serviceMode: "DATE_ONLY", activeSeasonCount: 1, activeDepartureRuleCount: 0, openDepartureExceptionCount: 0 },
  activeOptionGroups: [],
  activePriceComponents: [],
};

test("complete product content and all required price units are publishable", () => {
  assert.deepEqual(evaluateProductReadiness(readyFacts), {
    productId: readyFacts.id,
    readyToPublish: true,
    blockers: [],
    warnings: [],
  });
});

test("a newly required language is checked without changing application code", () => {
  const result = evaluateProductReadiness(readyFacts, ["fr"]);
  assert.deepEqual(result.blockers.filter((blocker) => blocker.locale === "fr").map((blocker) => blocker.code),
    ["CATEGORY_TRANSLATION_MISSING", "TRANSLATION_MISSING"]);
  assert.equal(result.readyToPublish, false);
});

test("readiness identifies exact missing locale and price units", () => {
  const result = evaluateProductReadiness({
    ...readyFacts,
    categoryActive: false,
    translations: completeTranslations.filter((item) => item.locale !== "ar"),
    currentBasePriceUnits: ["ADULT"],
  });

  assert.equal(result.readyToPublish, false);
  assert.deepEqual(result.blockers.map((item) => item.code), [
    "CATEGORY_INACTIVE",
    "TRANSLATION_MISSING",
    "GLOBAL_PRICE_MISSING",
    "GLOBAL_PRICE_MISSING",
  ]);
  assert.equal(result.blockers[1]?.locale, "ar");
  assert.equal(result.blockers[2]?.chargeUnit, "CHILD");
  assert.equal(result.blockers[3]?.chargeUnit, "INFANT");
});

test("publication is blocked until the missing content is resolved", async () => {
  const service = new ProductReadinessService({
    async inspect() {
      return { ...readyFacts, translations: [] };
    },
  }, { platformLanguage: { async findMany() { return ["en", "ar", "pl", "de"].map((code) => ({ code })); } } });

  await assert.rejects(
    service.assertReadyToPublish(readyFacts.id),
    (error: unknown) => error instanceof ProductNotReadyError && error.blockers.some((b) => b.locale === "en" && b.code === "TRANSLATION_MISSING"),
  );
});

test("custom components replace legacy unit price requirements", () => {
  const result = evaluateProductReadiness({
    ...readyFacts,
    bookingUnit: "PER_VEHICLE",
    currentBasePriceUnits: [],
    activePriceComponents: [
      { code: "SEDAN", label: "Sedan", kind: "VEHICLE", hasCurrentBasePrice: true },
      { code: "MINIVAN", label: "Minivan", kind: "VEHICLE", hasCurrentBasePrice: false },
    ],
  });
  assert.deepEqual(result.blockers.map((item) => item.code), ["COMPONENT_PRICE_MISSING"]);
  assert.match(result.blockers[0]?.message ?? "", /Minivan/);
});

test("person products require complete age bands", () => {
  const missing = evaluateProductReadiness({ ...readyFacts, ageBands: [] });
  assert.deepEqual(missing.blockers.map((item) => item.code), ["AGE_BANDS_MISSING"]);

  const vehicle = evaluateProductReadiness({
    ...readyFacts,
    bookingUnit: "PER_VEHICLE",
    currentBasePriceUnits: ["UNIT"],
    ageBands: [],
  });
  assert.equal(vehicle.readyToPublish, true);

  const personComponent = evaluateProductReadiness({
    ...readyFacts,
    bookingUnit: "PER_VEHICLE",
    currentBasePriceUnits: [],
    ageBands: [],
    activePriceComponents: [
      { code: "ADULT", label: "Adult", kind: "PERSON", hasCurrentBasePrice: true },
    ],
  });
  assert.deepEqual(personComponent.blockers.map((item) => item.code), ["AGE_BANDS_MISSING"]);
});

test("active option groups need choices and paid choices need global prices", () => {
  const result = evaluateProductReadiness({
    ...readyFacts,
    activeOptionGroups: [
      { label: "Meal", choices: [] },
      { label: "Transfer", choices: [
        { label: "Included pickup", isIncluded: true, currentBasePriceUnits: [] },
        { label: "Private car", isIncluded: false, currentBasePriceUnits: [] },
      ] },
    ],
  });
  assert.deepEqual(result.blockers.map((item) => item.code), ["OPTION_GROUP_EMPTY", "OPTION_PRICE_MISSING"]);
});

test("publication requires translations of every source-language marketing and policy field", () => {
  const source = { ...completeTranslations[0]!, included: ["Lunch", "Transfer"], pickupInformation: "Lobby pickup" };
  const target = { ...completeTranslations[1]!, included: ["Translated lunch"], pickupInformation: null };
  const facts = { ...readyFacts, sourceLocale: "en", requiredLocales: ["ar"], translations: [source, target] };
  assert.equal(evaluateProductReadiness(facts).blockers[0]?.code, "CONTENT_INCOMPLETE");
  assert.equal(evaluateProductReadiness({ ...facts, translations: [source, { ...target,
    included: ["Translated lunch", "Translated transfer"], pickupInformation: "Translated pickup" }] }).readyToPublish, true);
});

test("publication requires availability policy, season, and scheduled tour time slots", () => {
  assert.deepEqual(evaluateProductReadiness({
    ...readyFacts, availability: null,
  }).blockers.map((item) => item.code), ["AVAILABILITY_POLICY_MISSING"]);
  assert.deepEqual(evaluateProductReadiness({
    ...readyFacts,
    availability: { serviceMode: "SCHEDULED", activeSeasonCount: 0, activeDepartureRuleCount: 0, openDepartureExceptionCount: 0 },
  }).blockers.map((item) => item.code), ["OPERATING_SEASON_MISSING", "DEPARTURE_RULE_MISSING"]);
  assert.deepEqual(evaluateProductReadiness({
    ...readyFacts,
    availability: { serviceMode: "SCHEDULED", activeSeasonCount: 1, activeDepartureRuleCount: 0, openDepartureExceptionCount: 1 },
  }).blockers, []);
});

test("publication requires a positive duration for automatic service completion", () => {
  assert.deepEqual(evaluateProductReadiness({ ...readyFacts, durationMinutes: null })
    .blockers.map((item) => item.code), ["DURATION_MISSING"]);
});

test("missing translations in non-required platform languages are warnings and do not block publication", () => {
  const englishOnlyFacts = {
    ...readyFacts,
    sourceLocale: "en",
    requiredLocales: ["en"],
    categoryTranslationLocales: ["en"],
    translations: [completeTranslations[0]!],
  };
  const result = evaluateProductReadiness(englishOnlyFacts, ["en"], ["en", "pl", "de", "ar"]);
  assert.equal(result.readyToPublish, true);
  assert.deepEqual(result.blockers, []);
  assert.ok(result.warnings && result.warnings.length > 0);
  const warningLocales = result.warnings.map((w) => w.locale);
  assert.ok(warningLocales.includes("pl"));
  assert.ok(warningLocales.includes("de"));
  assert.ok(warningLocales.includes("ar"));
});
