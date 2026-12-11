import assert from "node:assert/strict";
import test from "node:test";
import { dateControlDisplay, displayDate, isoDateInZone, parseDateControl, parseDisplayDate } from "./date-display.js";

test("numeric display dates round-trip leap days without timezone conversion", () => {
  assert.equal(displayDate("2028-02-29"), "29-02-2028");
  assert.equal(parseDisplayDate("29-02-2028"), "2028-02-29");
  for (const invalid of ["29-02-2027", "31-04-2026", "00-10-2026", "2026-02-30", "23-13-2026"]) assert.equal(parseDisplayDate(invalid), null);
  assert.equal(parseDisplayDate(""), "");
  assert.equal(parseDisplayDate("2026-10-23"), "2026-10-23");
  assert.equal(parseDisplayDate("\u206623-10-2026\u2069"), "2026-10-23");
});

test("date-time controls preserve wall time and canonical form values", () => {
  assert.equal(dateControlDisplay("2026-10-23T14:35"), "23-10-2026 14:35");
  assert.equal(parseDateControl("23-10-2026 14:35", "datetime-local"), "2026-10-23T14:35");
  assert.equal(parseDateControl("23-10-2026", "date"), "2026-10-23");
  assert.equal(parseDateControl("23-10-", "date"), null);
  assert.equal(parseDateControl("14:35", "time"), "14:35");
});

test("Cairo date boundaries remain distinct from UTC dates", () => {
  const instant = new Date("2026-10-23T22:30:00Z");
  assert.equal(isoDateInZone(instant, "UTC"), "2026-10-23");
  assert.equal(isoDateInZone(instant, "Africa/Cairo"), "2026-10-24");
});
