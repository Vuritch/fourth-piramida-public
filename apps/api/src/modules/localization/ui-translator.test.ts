import assert from "node:assert/strict";
import test from "node:test";
import { builtInMessages, createUiTranslator, isIntentionalSourceMatch, normalizeUiSource, platformDictionary, uiMessageId, delivery4Defaults, chatDefaults, financeDefaults } from "@fourth-piramida/localization";
import { uiCatalog } from "@fourth-piramida/localization/catalog";

test("chat recovery/search and the monthly Wallet warning have Arabic defaults", () => {
  const chat = chatDefaults("ar-EG"), finance = financeDefaults("ar");
  for (const source of ["Search in conversation", "No matching messages.", "Searching messages…", "This message was deleted", "Reactions: {reactions}"])
    assert.match(chat[source]!, /[\u0600-\u06ff]/);
  const warning = "Your wallet balance is below zero. Please top up your Wallet to settle the outstanding balance. You can continue submitting bookings; monthly billing still applies.";
  assert.match(finance[warning]!, /[\u0600-\u06ff]/);
  assert.ok(chat["Reactions: {reactions}"]!.includes("{reactions}"));
});

test("translated dynamic messages preserve values, punctuation and reordered placeholders", () => {
  const source = 'Partner "{value0}" is now {value1}.';
  const t = createUiTranslator({ [uiMessageId("Active")]: "نشط", [uiMessageId("Save")]: "حفظ" }, [
    { source, translation: 'الحالة {value1} للشركة "{value0}".' },
    { source: "Request failed ({value0}).", translation: "فشل الطلب ({value0})." },
  ]);
  assert.equal(t(" Save  "), "حفظ");
  assert.equal(t('Partner "Sunrise & Nile (HQ)" is now Active.'), 'الحالة نشط للشركة "Sunrise & Nile (HQ)".');
  assert.equal(t('Error: Request failed (502).'), "فشل الطلب (502).");
  assert.equal(t("Unknown customer message."), "Unknown customer message.");
  assert.equal(t("{name}", { name: "Company $& <script>" }), "Company $& <script>");
});

test("literal regex characters are escaped and explicit translations interpolate without HTML evaluation", () => {
  const t = createUiTranslator({ [uiMessageId("Imported {count} translations.")]: "تم استيراد {count} ترجمات." }, [
    { source: "Price ({value0}) + tax?", translation: "السعر ({value0}) + ضريبة؟" },
  ]);
  assert.equal(t("Imported {count} translations.", { count: 42 }), "تم استيراد 42 ترجمات.");
  assert.equal(t("Price (10.50 USD) + tax?"), "السعر (10.50 USD) + ضريبة؟");
  assert.equal(t("Price 10X50 USD + tax?"), "Price 10X50 USD + tax?");
});

test("cached messages preserve changing interpolation values, templates and locale isolation", () => {
  const source = "Saved {count} items.";
  const en = createUiTranslator({ [uiMessageId(source)]: "Saved {count} items." }, [
    { source: "Booking {value} approved.", translation: "Approved booking {value}." },
  ]);
  const ar = createUiTranslator({ [uiMessageId(source)]: "تم حفظ {count} عناصر." });
  assert.equal(en(source), source);
  assert.equal(en(source, { count: 1 }), "Saved 1 items.");
  assert.equal(en(source, { count: 2 }), "Saved 2 items.");
  assert.equal(ar(source, { count: 2 }), "تم حفظ 2 عناصر.");
  assert.equal(en("Booking FP-1 approved."), "Approved booking FP-1.");
  assert.equal(en("Booking FP-2 approved."), "Approved booking FP-2.");
  assert.equal(en("Booking FP-1 approved.", {}), "Booking FP-1 approved.");
  for (let index = 0; index < 2100; index++) en(`Unknown source ${index}`);
  assert.equal(en(source, { count: 3 }), "Saved 3 items.");
  assert.equal(uiMessageId(" Save  "), uiMessageId("Save"));
});

test("Partner editing states and actions are exported in the translation catalog and honor Admin overrides", () => {
  const messages = ["Edit booking", "Edit requested changes", "Save changes for Admin review", "Update requested changes",
    "Booking updated and awaiting Admin review.", "Requested changes updated. Your confirmed booking stays unchanged until Admin approves.",
    "Reload latest details and keep my edits", "Withdraw requested changes", "Withdraw requested changes?", "(Optional before first confirmation)",
    "{reference}: The Partner updated this booking. Review the latest details before confirming.",
    "{reference}: The Partner updated the pending amendment. Review the latest request before approving; the confirmed booking is unchanged."];
  const sources = new Set(uiCatalog.map(entry => entry.source));
  for (const message of messages) assert.ok(sources.has(message), `Missing catalog entry: ${message}`);
  for (const locale of ["ar", "pl", "de"]) {
    const defaults = delivery4Defaults(locale);
    for (const message of messages) assert.ok(defaults[message] && defaults[message] !== message, `Missing ${locale} default: ${message}`);
    const message = messages[0]!, override = "Admin reviewed interface copy";
    const translator = createUiTranslator({ ...Object.fromEntries(Object.entries(defaults).map(([source, value]) => [uiMessageId(source), value])), [uiMessageId(message)]: override });
    assert.equal(translator(message), override);
  }
});
test("Tour Time Slot aliases retain saved labels without renaming interpolated business data", () => {
  const legacy = createUiTranslator({ [uiMessageId("Departure time")]: "وقت المغادرة" });
  assert.equal(legacy("Tour Time Slot"), "الفترة الزمنية للرحلة");
  assert.equal(legacy("Departure time"), "الفترة الزمنية للرحلة");
  const current = createUiTranslator({[uiMessageId("Tour Time Slot")]:"Admin slot label"});
  assert.equal(current("Departure"), "Admin slot label");
  const sentence = "{reference}: Missing {missingSummary}. Upload required documents before departure to avoid automatic cancellation and policy fees.";
  const t = createUiTranslator({}, [{source:sentence,translation:"{reference}: Missing {missingSummary}. Upload required documents before the tour time slot to avoid automatic cancellation and policy fees."}]);
  assert.equal(t("FP-1: Missing passport. Upload required documents before departure to avoid automatic cancellation and policy fees."), "FP-1: Missing passport. Upload required documents before the tour time slot to avoid automatic cancellation and policy fees.");
  assert.equal(t("{name}",{name:"Departure Tours"}),"Departure Tours");
  assert.equal(t("Departure Tours"),"Departure Tours");
  assert.equal(t("constructor"),"constructor");
  assert.equal(t("__proto__"),"__proto__");
  const legacyTemplate = createUiTranslator({}, [{source:sentence,translation:sentence}]);
  assert.equal(legacyTemplate("FP-1: Missing Departure Tours permit. Upload required documents before departure to avoid automatic cancellation and policy fees."), "FP-1: Missing Departure Tours permit. Upload required documents before the tour time slot to avoid automatic cancellation and policy fees.");
});

test("built-in coverage distinguishes intentional codes and brands from untranslated prose and covers statement labels", () => {
  for (const code of ["USD", "PDF", "AVIF", "WhatsApp", "Fourth Piramida", "ACCESS_EXPIRED", "https://agency.com", "1 USD = {rate} {currency}", "Hotel: {before} → {after}"]) {
    assert.equal(isIntentionalSourceMatch(code), true, `Expected intentional match: ${code}`);
  }
  for (const prose of [
    "Post verified settlement funds to reduce partner debt on the immutable ledger.",
    "No active platform-wide stop-sell found for this date.",
    "Save changes before continuing.",
    "Destination Management Company (DMC)",
  ]) {
    assert.equal(isIntentionalSourceMatch(prose), false, `Expected prose to require translation/review: ${prose}`);
  }

  const iface = uiCatalog.filter(e => !e.locations.every(l => l.startsWith("apps/api/src/scripts/")));
  for (const locale of ["ar", "de", "pl"]) {
    const builtIns = builtInMessages(locale, new Set(iface.map(e => e.id)));
    const unreviewedSame = iface.filter(e => {
      const value = builtIns[e.id];
      return value && normalizeUiSource(value) === normalizeUiSource(e.source) && !isIntentionalSourceMatch(e.source);
    });
    assert.deepEqual(unreviewedSame.map(e => e.source), [], `${locale} has unreviewed identical built-in copy`);
    for (const required of ["Waived Fee", "Active tour cost + posted cancellation fee", "BOOKING NOTICE", "PICKUP DISPATCH"]) {
      assert.ok(platformDictionary(locale)[required], `Missing ${locale} dictionary translation for ${required}`);
    }
  }
});
