import assert from "node:assert/strict";
import test from "node:test";
import { languageDisplayName, uiDateTimeFormat, uiDisplayNames, uiNumberFormat } from "./locale-format.js";

test("date formatting uses numeric LTR dates across locales and preserves timezones", () => {
  const instant = new Date("2030-06-20T06:00:00Z");
  for (const locale of ["en", "ar", "pl"]) {
    for (const timeZone of ["UTC", "Africa/Cairo"]) {
      const options: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short", timeZone };
      const formatted = uiDateTimeFormat(locale, options).format(instant);
      assert.match(formatted.replace(/[\u2066\u2069]/g, ""), /^20-06-2030 · /);
      assert.equal(/[\u0660-\u0669]/.test(formatted), false);
      if (locale === "ar") assert.ok(formatted.startsWith("\u2066") && formatted.endsWith("\u2069"));
      assert.equal(uiDateTimeFormat(locale, options).formatToParts(instant).find(p => p.type === "day")?.value, new Intl.DateTimeFormat(locale, options).formatToParts(instant).find(p => p.type === "day")?.value);
    }
  }
  assert.notEqual(uiDateTimeFormat("en", { hour: "numeric", timeZone: "UTC" }).format(instant),
    uiDateTimeFormat("en", { hour: "numeric", timeZone: "Africa/Cairo" }).format(instant));
});

test("language display formatting does not reuse another locale's names", () => {
  assert.equal(uiDisplayNames(["en"], { type: "language" }).of("de"), "German");
  assert.notEqual(uiDisplayNames(["ar"], { type: "language" }).of("de"), "German");
  assert.equal(languageDisplayName("de", "en", "fallback"), "German");
  assert.equal(languageDisplayName("invalid_language_code", "en", "fallback"), "fallback");
});

test("bounded formatter reuse retains correct behavior after many option sets", () => {
  const expected = uiDateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" }).format(new Date("2030-10-10T00:00:00Z"));
  for (const timeZone of Intl.supportedValuesOf("timeZone").slice(0, 140)) {
    uiDateTimeFormat("en", { dateStyle: "medium", timeZone });
  }
  assert.equal(uiDateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" }).format(new Date("2030-10-10T00:00:00Z")), expected);
});

test("currency formatter reuse preserves locale, currency, precision and invalid-code handling", () => {
  for (const locale of ["en", "ar", "pl"]) for (const currency of ["USD", "EUR", "JPY"]) {
    const options = { style: "currency" as const, currency, minimumFractionDigits: 2, maximumFractionDigits: 2 };
    assert.equal(uiNumberFormat(locale, options).format(1234.56), new Intl.NumberFormat(locale, options).format(1234.56));
    assert.equal(uiNumberFormat(locale, options), uiNumberFormat(locale, { ...options }));
  }
  assert.throws(() => uiNumberFormat("en", { style: "currency", currency: "invalid" }), RangeError);
  assert.notEqual(uiNumberFormat("en", { maximumFractionDigits: 0 }).format(1.5),
    uiNumberFormat("en", { maximumFractionDigits: 2 }).format(1.5));
});
