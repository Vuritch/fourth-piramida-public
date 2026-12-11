import assert from "node:assert/strict";
import test from "node:test";
import { mergeAmendmentPassengers } from "./booking-amendment-passengers.js";
import { normalizeBookingPassengers, protectBookingPassengers } from "./booking-passengers.js";
import { openData } from "../../sealed-data.js";

const party = { adultCount: 2, childCount: 1, infantCount: 1 };
const saved = protectBookingPassengers(Array.from({ length: 4 }, (_, ordinal) => ({
  ordinal, name: `Traveler ${ordinal}`, nationality: "EG", birthDate: ordinal === 2 ? "2018-01-01" : "1990-01-01",
  identityNumber: `SYNTHETIC-${ordinal}`, identityExpiry: "2035-01-01", ...(ordinal === 2 ? { ageYears: 8 } : {}),
})));

test("amendment labels preserve all hidden fields and unchanged encrypted bytes", () => {
  const updated = mergeAmendmentPassengers(saved, [{ ordinal: 0, name: "Corrected guest" }, { ordinal: 2, ageYears: 9 }], party, party);
  for (const original of saved) {
    const passenger = updated[original.ordinal] as typeof original;
    for (const key of ["nationality", "birthDate", "identityNumber", "identityExpiry"] as const) assert.equal(passenger[key], original[key]);
  }
  assert.equal(updated[0]?.name, "Corrected guest");
  assert.equal(updated[2]?.ageYears, 9);
  assert.equal(normalizeBookingPassengers(updated)[3]?.identityNumber, "SYNTHETIC-3");
});

test("clearing optional labels never removes identities, and omitted passenger edits leave labels intact", () => {
  assert.deepEqual(mergeAmendmentPassengers(saved, undefined, party, party), saved);
  const cleared = mergeAmendmentPassengers(saved, [], party, party);
  assert.equal(cleared.length, 4);
  assert.equal(cleared[0]?.name, undefined);
  assert.equal(normalizeBookingPassengers(cleared)[0]?.identityNumber, "SYNTHETIC-0");
  const explicit = mergeAmendmentPassengers(saved, [{ ordinal: 0, name: null }], party, party);
  assert.equal(explicit[0]?.name, null);
  assert.equal(normalizeBookingPassengers(explicit)[0]?.birthDate, "1990-01-01");
});

test("count reductions remove only trailing travelers within each category and rebind protected positions", () => {
  const updated = mergeAmendmentPassengers(saved, undefined, party, { adultCount: 1, childCount: 1, infantCount: 1 });
  assert.deepEqual(normalizeBookingPassengers(updated).map(({ ordinal, name, identityNumber }) => ({ ordinal, name, identityNumber })), [
    { ordinal: 0, name: "Traveler 0", identityNumber: "SYNTHETIC-0" },
    { ordinal: 1, name: "Traveler 2", identityNumber: "SYNTHETIC-2" },
    { ordinal: 2, name: "Traveler 3", identityNumber: "SYNTHETIC-3" },
  ]);
  assert.equal((updated[0] as typeof saved[0]).identityNumber, saved[0]?.identityNumber);
  const shifted = updated[1] as typeof saved[0];
  assert.notEqual(shifted.identityNumber, saved[2]?.identityNumber);
  assert.equal(openData(shifted.identityNumber!, "passenger:1:identityNumber"), "SYNTHETIC-2");
  assert.throws(() => openData(shifted.identityNumber!, "passenger:2:identityNumber"));
  assert.equal(updated[1]?.ageYears, 8);
});

test("new travelers cannot inherit an old child or infant identity", () => {
  const next = { adultCount: 3, childCount: 1, infantCount: 1 };
  const updated = mergeAmendmentPassengers(saved, [{ ordinal: 2, name: "New adult" }, { ordinal: 3, ageYears: 8 }], party, next);
  const passengers = normalizeBookingPassengers(updated);
  assert.equal(passengers.find((p) => p.ordinal === 2)?.identityNumber, null);
  assert.equal(passengers.find((p) => p.ordinal === 3)?.identityNumber, "SYNTHETIC-2");
  assert.equal(passengers.find((p) => p.ordinal === 4)?.identityNumber, "SYNTHETIC-3");
});

test("legacy identity aliases and metadata survive amendments without entering the edit schema", () => {
  const original = [{ ordinal: 0, name: "Legacy", passportNumber: "LEGACY-SYNTHETIC", nationality: "EG", retainedMetadata: { imported: true } }];
  const updated = mergeAmendmentPassengers(original, [{ ordinal: 0, name: "Updated" }], { adultCount: 1, childCount: 0, infantCount: 0 }, { adultCount: 1, childCount: 0, infantCount: 0 });
  assert.deepEqual(updated, [{ ...original[0], name: "Updated" }]);
});

test("invalid passenger positions and excessive merged records are rejected", () => {
  for (const edits of [[{ ordinal: -1 }], [{ ordinal: 4 }], [{ ordinal: 0 }, { ordinal: 0 }]]) {
    assert.throws(() => mergeAmendmentPassengers(saved, edits, party, party), /positions/);
  }
  assert.throws(() => mergeAmendmentPassengers([{ ordinal: 0 }, { ordinal: 0 }], undefined, party, party), /positions repeat/);
  assert.throws(() => mergeAmendmentPassengers([{ ordinal: -1 }], undefined, party, party), /saved passenger details/);
  const hundred = Array.from({ length: 100 }, (_, ordinal) => ({ ordinal, nationality: "EG" }));
  const counts = { adultCount: 200, childCount: 0, infantCount: 0 };
  assert.throws(() => mergeAmendmentPassengers(hundred, [{ ordinal: 100, name: "Extra" }], counts, counts), /At most 100/);
});

test("browser traveler labels use the same age-category mapping as retained identities", async () => {
  const { remapTravelerLabels } = await import(new URL("../../../../web/lib/booking-traveler-positions.ts", import.meta.url).href);
  const labels = saved.map(({ ordinal, name, ageYears }) => ({ ordinal, name, ...(ageYears !== undefined ? { ageYears } : {}) }));
  for (const next of [{ adultCount: 1, childCount: 1, infantCount: 1 }, { adultCount: 3, childCount: 1, infantCount: 1 }, { adultCount: 2, childCount: 0, infantCount: 2 }]) {
    const retainedLabels = normalizeBookingPassengers(mergeAmendmentPassengers(saved, undefined, party, next))
      .map(({ ordinal, name, ageYears }) => ({ ordinal, name, ...(ageYears !== undefined ? { ageYears } : {}) }));
    assert.deepEqual(remapTravelerLabels(labels, party, next), retainedLabels);
  }
});
