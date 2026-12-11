import assert from "node:assert/strict";
import test from "node:test";
import { changedImpactRows, changedPriceLines, recordedFieldChanges, travelerField } from "./booking-change-display.js";

test("traveler labels distinguish age categories and remain compatible with older recorded positions", () => {
  assert.deepEqual(travelerField("traveler:child:1:age"), { kind: "child", number: 1, field: "age" });
  assert.deepEqual(travelerField("traveler:2:name"), { kind: "traveler", number: 3, field: "name" });
  assert.equal(travelerField("adultCount"), null);
});

test("amendment presentation retains every server-declared change and removes only unchanged rows", () => {
  const rows = [
    { key: "date", before: "2026-10-10", after: "2026-10-10", difference: "Unchanged" },
    { key: "adults", before: "2", after: "4", difference: "2" },
    { key: "roomNumber", before: "104", after: "105", difference: "Changed" },
    { key: "fx", before: "1.0", after: "1.0", difference: "Changed" },
  ];
  assert.deepEqual(changedImpactRows(rows).map(row => row.key), ["adults", "roomNumber", "fx"]);
  assert.deepEqual(rows[0], { key: "date", before: "2026-10-10", after: "2026-10-10", difference: "Unchanged" });
});
test("recorded comparisons ignore set ordering, unchanged quantities and technical versions", () => {
  assert.deepEqual(recordedFieldChanges({ tagIds: ["a", "b"], selectedOptionQuantities: { a: 2, b: 0 }, bookingVersion: 2, roomNumber: "101" },
    { tagIds: ["b", "a"], selectedOptionQuantities: { a: 2 }, bookingVersion: 3, roomNumber: "102" }).map(row => row.key), ["roomNumber"]);
});
test("history distinguishes unrecorded previous values from an explicitly empty previous value", () => {
  const proposed = recordedFieldChanges(null, { infantCount: 0, roomNumber: "102" });
  assert(proposed.every(row => !row.hasBefore)); assert.equal(proposed[0]!.after, 0);
  const applied = recordedFieldChanges({ roomNumber: null, adultCount: 1 }, { roomNumber: "102", adultCount: 0 });
  assert(applied.every(row => row.hasBefore)); assert.equal(applied[0]!.before, null); assert.equal(applied[1]!.after, 0);
});
test("price-line details preserve stored amounts and ignore internal source metadata", () => {
  const adult = { label: "adult", quantity: 2, amountUsd: "99.00", totalUsd: "198.00", source: "GLOBAL_BASE" };
  const child = { label: "child", quantity: 1, amountUsd: "52.00", totalUsd: "52.00", source: "GLOBAL_BASE" };
  const result = changedPriceLines([adult, child], [{ ...adult, quantity: 4, totalUsd: "396.00" }, { ...child, source: "PARTNER_OVERRIDE" }]);
  assert.equal(result.length, 1); assert.equal(result[0]!.before!.totalUsd, "198.00"); assert.equal(result[0]!.after!.totalUsd, "396.00");
});
test("price detail pairing handles removed and added lines and duplicate labels without overwriting", () => {
  const line = { label: "Upgrade", quantity: 1, amountUsd: "10.00", totalUsd: "10.00", source: "GLOBAL_BASE" };
  const result = changedPriceLines([line, { ...line, totalUsd: "20.00" }], [line]);
  assert.equal(result.length, 1); assert.equal(result[0]!.before!.totalUsd, "20.00"); assert.equal(result[0]!.after, undefined);
});
