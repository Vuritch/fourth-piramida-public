import assert from "node:assert/strict";
import test from "node:test";
import { localizedNotificationBody, localizedNotificationTitle } from "../components/localized-notification.js";
import { bookingDetailsDefaults } from "../../../packages/localization/src/booking-details-copy.js";

const translate = (source: string, values: Readonly<Record<string, unknown>> = {}) => source.replace(/\{(\w+)\}/g,
  (match, key: string) => values[key] === undefined ? match : String(values[key]));

test("readiness warnings translate the applicable policy without changing business values", () => {
  const actions=["Complete the listed booking details before the Tour Time Slot.",
    "Upload the missing required documents and complete the listed details before the Tour Time Slot.",
    "Upload the missing required documents and complete the listed details before the Tour Time Slot. Missing required documents will cause automatic cancellation when the Tour Time Slot starts, according to this booking's policy."];
  for(const locale of ["ar","pl","de"]){
    const defaults=bookingDetailsDefaults(locale);
    const t=(source:string,values:Readonly<Record<string,unknown>>={})=>translate(defaults[source]??source,values);
    for(const action of actions){const body=`FP-TEST: Missing Partner-entered detail. ${action}`,localized=localizedNotificationBody(body,t);
      assert.notEqual(localized,body);assert.ok(localized.includes("FP-TEST"));assert.ok(localized.includes("Partner-entered detail"));
      assert.doesNotMatch(localized,/policy fees|automatic cancellation/);
    }
  }
});

test("assignment alerts show the date, pickup time and literal multiline guest instructions", () => {
  const note = 'Meet in "Lobby"\nBring {reference} → voucher <b>text</b>';
  const body = `FP-TEST: Admin arranged pickup.\nPickup: 2026-10-12 · 08:30\nGuest instructions: ${JSON.stringify(note)}`;
  assert.equal(localizedNotificationBody(body, translate), `FP-TEST: Admin arranged pickup.\nPickup: 12-10-2026 · 08:30\nGuest instructions: ${note}`);
  assert.equal(localizedNotificationTitle("Hotel pickup assignment updated", translate), "Pickup assignment updated");
  assert.equal(localizedNotificationTitle("Pickup arranged by admin", translate), "Pickup arranged by admin");
  const t = (source: string, values: Readonly<Record<string, unknown>> = {}) => translate({ "Guest instructions: {instructions}": "Instrukcje: {instructions}", "No guest instructions": "Brak instrukcji" }[source] ?? source, values);
  assert.ok(localizedNotificationBody('FP-TEST: Admin updated pickup.\nPickup: 2026-10-12 · 08:30\nGuest instructions: "No guest instructions"', t).endsWith("Instrukcje: Brak instrukcji"));
});

test("pickup alerts display both changed values and safely retain quotes, newlines and arrows in hotel names", () => {
  const hotel = 'Nile "Grand"\nHotel → East';
  const body = `FP-TEST: Admin updated pickup details.\nHotel: ${JSON.stringify(hotel)} → "New Hotel"\nRoom: "101" → "202"`;
  assert.equal(localizedNotificationBody(body, translate), `FP-TEST: Admin updated pickup details.\nHotel: ${hotel} → New Hotel\nRoom: 101 → 202`);
  assert.equal(localizedNotificationTitle("Room updated by admin", translate), "Room updated by admin");
});

test("pickup labels and missing-value text translate without translating Partner-entered business values", () => {
  const t = (source: string, values: Readonly<Record<string, unknown>> = {}) => translate({
    "{reference}: Admin updated pickup details.": "{reference}: Zmieniono dane odbioru.",
    "Hotel: {before} → {after}": "Hotel: {before} → {after}", "Room: {before} → {after}": "Pokój: {before} → {after}",
    "Not provided": "Nie podano",
  }[source] ?? source, values);
  assert.equal(localizedNotificationBody('FP-TEST: Admin updated pickup details.\nHotel: "Not provided" → "Nile Hotel"\nRoom: "101" → "202"', t),
    "FP-TEST: Zmieniono dane odbioru.\nHotel: Nie podano → Nile Hotel\nPokój: 101 → 202");
  assert.equal(localizedNotificationBody("FP-TEST requires your attention.", t), "FP-TEST requires your attention.");
  const malformed = 'FP-TEST: Admin updated pickup details.\nHotel: "bad" → not quoted';
  assert.equal(localizedNotificationBody(malformed, t), malformed);
});
