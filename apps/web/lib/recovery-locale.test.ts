import assert from "node:assert/strict";
import test from "node:test";
import { loadRecoveryLocale, recoveryLocaleTranslator, saveRecoveryLocale } from "./recovery-locale";
import { uiMessageId } from "@fourth-piramida/localization";
test("emergency recovery uses a cached arbitrary language, script tag and configured direction", () => {
  const rows = new Map<string, string>(), storage = { setItem: (key: string, value: string) => { rows.set(key, value); }, getItem: (key: string) => rows.get(key) ?? null };
  saveRecoveryLocale(storage, "zh-Hant", "RTL", source => "translated:" + source);
  const value = loadRecoveryLocale(storage, "zh-Hant", "rtl");
  assert.equal(value.locale, "zh-Hant"); assert.equal(value.direction, "RTL");
  assert.equal(recoveryLocaleTranslator(value)("Try again"), "translated:Try again");
});
test("corrupt or unavailable recovery storage uses readable fallbacks without throwing", () => {
  const value = loadRecoveryLocale({ getItem: () => "invalid JSON" }, "fr-FR", "rtl");
  assert.equal(value.direction, "RTL"); assert.equal(recoveryLocaleTranslator(value)("Try again"), "Try again");
  assert.equal(loadRecoveryLocale({ getItem: () => { throw new Error("Blocked storage"); } }, "bad tag!", "ltr").locale, "en");
  const empty = loadRecoveryLocale({ getItem: () => JSON.stringify({ locale: "fr-FR", direction: "LTR", messages: { [uiMessageId("Try again")]: "  " } }) }, "fr-FR", "ltr");
  assert.equal(recoveryLocaleTranslator(empty)("Try again"), "Try again");
});
