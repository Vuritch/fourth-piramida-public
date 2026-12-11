import assert from "node:assert/strict";
import test from "node:test";
import {
  computeMonthlyDocumentCleanupDueAt,
  DOCUMENT_RETENTION_PURGE_DAY_OF_MONTH,
  DOCUMENT_RETENTION_TIMEZONE,
} from "./booking-document-retention.js";

function getCairoParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: DOCUMENT_RETENTION_TIMEZONE,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hour12: false,
  }).formatToParts(date);

  const get = (type: string) => parseInt(parts.find((p) => p.type === type)!.value, 10);
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
    second: get("second"),
  };
}

test("computeMonthlyDocumentCleanupDueAt purges October 2026 bookings on November 7 at 00:00 Cairo time", () => {
  const date = new Date("2026-10-29T10:00:00Z");
  const due = computeMonthlyDocumentCleanupDueAt(date);
  const parts = getCairoParts(due);

  assert.equal(parts.year, 2026);
  assert.equal(parts.month, 11);
  assert.equal(parts.day, DOCUMENT_RETENTION_PURGE_DAY_OF_MONTH);
  assert.equal(parts.hour, 0);
  assert.equal(parts.minute, 0);
  assert.equal(parts.second, 0);
  assert.equal(due.toISOString(), "2026-11-06T22:00:00.000Z");
});

test("computeMonthlyDocumentCleanupDueAt purges November 2026 bookings on December 7 at 00:00 Cairo time", () => {
  const startOfNov = new Date("2026-11-01T00:00:00Z");
  const dueStart = computeMonthlyDocumentCleanupDueAt(startOfNov);
  const partsStart = getCairoParts(dueStart);

  assert.equal(partsStart.year, 2026);
  assert.equal(partsStart.month, 12);
  assert.equal(partsStart.day, 7);
  assert.equal(partsStart.hour, 0);
  assert.equal(partsStart.minute, 0);
  assert.equal(dueStart.toISOString(), "2026-12-06T22:00:00.000Z");

  // Cairo is UTC+2 in November, so 2026-11-30T21:59:59Z is 2026-11-30 23:59:59 Cairo local
  const endOfNovCairo = new Date("2026-11-30T21:59:59Z");
  const dueEnd = computeMonthlyDocumentCleanupDueAt(endOfNovCairo);
  const partsEnd = getCairoParts(dueEnd);

  assert.equal(partsEnd.year, 2026);
  assert.equal(partsEnd.month, 12);
  assert.equal(partsEnd.day, 7);
  assert.equal(partsEnd.hour, 0);
  assert.equal(partsEnd.minute, 0);
  assert.equal(dueEnd.toISOString(), "2026-12-06T22:00:00.000Z");
});

test("computeMonthlyDocumentCleanupDueAt rolls over from December to January 7 of next year", () => {
  const date = new Date("2026-12-15T15:30:00Z");
  const due = computeMonthlyDocumentCleanupDueAt(date);
  const parts = getCairoParts(due);

  assert.equal(parts.year, 2027);
  assert.equal(parts.month, 1);
  assert.equal(parts.day, 7);
  assert.equal(parts.hour, 0);
  assert.equal(parts.minute, 0);
  assert.equal(due.toISOString(), "2027-01-06T22:00:00.000Z");
});

test("computeMonthlyDocumentCleanupDueAt handles Egyptian summer time (DST)", () => {
  // April -> May (in May Egypt is in DST UTC+3)
  const aprilDate = new Date("2026-04-10T12:00:00Z");
  const dueMay = computeMonthlyDocumentCleanupDueAt(aprilDate);
  const partsMay = getCairoParts(dueMay);

  assert.equal(partsMay.year, 2026);
  assert.equal(partsMay.month, 5);
  assert.equal(partsMay.day, 7);
  assert.equal(partsMay.hour, 0);
  assert.equal(partsMay.minute, 0);
  // In DST (UTC+3), 00:00 Cairo is 21:00 UTC on the previous day
  assert.equal(dueMay.toISOString(), "2026-05-06T21:00:00.000Z");
});

test("computeMonthlyDocumentCleanupDueAt handles leap year correctly", () => {
  const leapDate = new Date("2028-02-29T12:00:00Z");
  const due = computeMonthlyDocumentCleanupDueAt(leapDate);
  const parts = getCairoParts(due);

  assert.equal(parts.year, 2028);
  assert.equal(parts.month, 3);
  assert.equal(parts.day, 7);
  assert.equal(parts.hour, 0);
  assert.equal(parts.minute, 0);
});
