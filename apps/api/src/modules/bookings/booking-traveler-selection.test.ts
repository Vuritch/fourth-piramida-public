import assert from "node:assert/strict";
import test from "node:test";
import { selectTravelers, travelerOrdinalMapping } from "./booking-traveler-selection.js";

const booking = { adultCount: 2, childCount: 2, infantCount: 1, version: 4, businessRulesVersion: 2 };
test("selecting actual travelers derives counts and remaps surviving categories", () => {
  assert.deepEqual(selectTravelers(booking, undefined, { travelerOrdinals: [3, 0], expectedVersion: 4 }), {
    counts: { adultCount: 1, childCount: 1, infantCount: 0 }, ordinals: [0, 3],
  });
  assert.deepEqual([...travelerOrdinalMapping(5, [0, 3])], [[0, null], [1, 0], [2, 1], [3, null], [4, 2]]);
});
test("stale, duplicate and mismatched cancellation selections are rejected", () => {
  for (const travelerOrdinals of [[1, 1], [-1], [5], [], [0.5]]) assert.throws(() => selectTravelers(booking, undefined, { travelerOrdinals, expectedVersion: 4 }));
  assert.throws(() => selectTravelers(booking, undefined, { travelerOrdinals: [0], expectedVersion: 3 }), /changed/);
  assert.throws(() => selectTravelers(booking, { adultCount: 0, childCount: 1, infantCount: 0 }, { travelerOrdinals: [0], expectedVersion: 4 }), /match/);
  assert.throws(() => selectTravelers(booking, { adultCount: 1, childCount: 0, infantCount: 0 }), /actual travelers/);
  assert.equal(selectTravelers(booking).ordinals.length, 5);
});
