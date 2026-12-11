import assert from "node:assert/strict";
import test from "node:test";
import { mergeExcludedGuideRanges, unlimitedGuideRuleMatches, unlimitedGuideRulePeriods, type UnlimitedGuideRule } from "./unlimited-guide-schedule.js";
import { summarizePartnerGuideSchedules } from "./partner-guide-schedule.js";

const rule: UnlimitedGuideRule = { productId: "tour", languageCode: "en", weekday: 0, departureLocalTime: "09:00",
  startDate: "2026-10-09", excludedRanges: [] };

test("unlimited coverage has no horizon and still requires the exact weekday and tour time slot", () => {
  for (const date of ["2026-10-11", "2036-10-12", "2046-10-14"]) assert(unlimitedGuideRuleMatches(rule, date, "09:00"));
  assert.equal(unlimitedGuideRuleMatches(rule, "2026-10-12", "09:00"), false);
  assert.equal(unlimitedGuideRuleMatches(rule, "2026-10-11", "14:00"), false);
  assert.equal(unlimitedGuideRuleMatches(rule, "2026-10-04", "09:00"), false);
});

test("single-date, finite-range and permanent removals preserve exact remaining recurrence", () => {
  const excluded = { ...rule, excludedRanges: [{ startDate: "2026-10-18", endDate: "2026-10-18" },
    { startDate: "2026-11-01", endDate: "2026-11-14" }, { startDate: "2027-01-01", endDate: null }] };
  assert.deepEqual(unlimitedGuideRulePeriods(excluded), [
    { startDate: "2026-10-11", endDate: "2026-10-11" },
    { startDate: "2026-10-25", endDate: "2026-10-25" },
    { startDate: "2026-11-15", endDate: "2026-12-27" },
  ]);
  for (let index = 0; index < 120; index++) {
    const date = new Date(Date.parse("2026-10-09") + index * 86400000).toISOString().slice(0, 10);
    const periods = unlimitedGuideRulePeriods(excluded);
    const represented = new Date(date).getUTCDay() === rule.weekday
      && periods.some((period) => date >= period.startDate && (!period.endDate || date <= period.endDate));
    assert.equal(represented, unlimitedGuideRuleMatches(excluded, date, "09:00"), date);
  }
});

test("overlapping or adjacent removal ranges consolidate without swallowing available dates", () => {
  assert.deepEqual(mergeExcludedGuideRanges([{ startDate: "2026-11-01", endDate: null },
    { startDate: "2026-10-18", endDate: "2026-10-25" }, { startDate: "2026-10-24", endDate: "2026-10-26" },
    { startDate: "2026-10-27", endDate: "2026-10-28" }, { startDate: "2026-12-01", endDate: "2026-12-02" }]), [
    { startDate: "2026-10-18", endDate: "2026-10-28" }, { startDate: "2026-11-01", endDate: null },
  ]);
});

test("Partner summaries retain excluded booked dates without duplicating unlimited coverage", () => {
  const excluded = { ...rule, excludedRanges: [{ startDate: "2026-10-18", endDate: "2026-10-18" }] };
  const rows = ["2026-10-11", "2026-10-18", "2026-10-25"].map((date) => ({
    productId: "tour", languageCode: "en", departureLocalTime: "09:00", serviceDate: new Date(date),
  }));
  assert.deepEqual(summarizePartnerGuideSchedules(rows, [excluded], "2026-10-09").get("tour")![0]!.patterns, [
    { weekdays: [0], departureLocalTime: "09:00", startDate: "2026-10-11", endDate: "2026-10-11", dateCount: 1 },
    { weekdays: [0], departureLocalTime: "09:00", startDate: "2026-10-18", endDate: "2026-10-18", dateCount: 1 },
    { weekdays: [0], departureLocalTime: "09:00", startDate: "2026-10-25", endDate: null, dateCount: null },
  ]);
});
