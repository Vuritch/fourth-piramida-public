import assert from "node:assert/strict";
import test from "node:test";
import { summarizePartnerGuideSchedules } from "./partner-guide-schedule.js";

const day = 86_400_000;
const assignment = (date: string, time = "09:00", languageCode = "en", productId = "tour") => ({
  productId, languageCode, serviceDate: new Date(date), departureLocalTime: time,
});
const patterns = (rows: ReturnType<typeof assignment>[]) => summarizePartnerGuideSchedules(rows).get("tour")![0]!.patterns;

test("a continuous weekly series becomes one exact weekday/tour time slot period", () => {
  assert.deepEqual(patterns([assignment("2026-10-11"), assignment("2026-10-18"), assignment("2026-10-25")]), [
    { weekdays: [0], departureLocalTime: "09:00", startDate: "2026-10-11", endDate: "2026-10-25", dateCount: 3 },
  ]);
});

test("missing weeks break recurrence, while isolated dates remain separate", () => {
  assert.deepEqual(patterns([assignment("2026-10-11"), assignment("2026-10-18"), assignment("2026-11-01")]), [
    { weekdays: [0], departureLocalTime: "09:00", startDate: "2026-10-11", endDate: "2026-10-18", dateCount: 2 },
    { weekdays: [0], departureLocalTime: "09:00", startDate: "2026-11-01", endDate: "2026-11-01", dateCount: 1 },
  ]);
  assert.equal(patterns([assignment("2026-10-12"), assignment("2026-10-14")]).length, 2);
});

test("only matching recurring weekday ranges share a tour time slot row", () => {
  const rows = ["2026-10-12", "2026-10-19", "2026-10-14", "2026-10-21"].map((date) => assignment(date));
  assert.deepEqual(patterns(rows), [
    { weekdays: [1, 3], departureLocalTime: "09:00", startDate: "2026-10-12", endDate: "2026-10-21", dateCount: 4 },
  ]);
  const result = patterns([...rows, assignment("2026-10-16", "14:30"), assignment("2026-10-23", "14:30"),
    assignment("2026-10-15"), assignment("2026-10-22"), assignment("2026-10-29")]);
  assert.deepEqual(result.map(({ weekdays, departureLocalTime, dateCount }) => ({ weekdays, departureLocalTime, dateCount })), [
    { weekdays: [1, 3], departureLocalTime: "09:00", dateCount: 4 },
    { weekdays: [4], departureLocalTime: "09:00", dateCount: 3 },
    { weekdays: [5], departureLocalTime: "14:30", dateCount: 2 },
  ]);
});

test("duplicates collapse without mixing products, languages or tour time slots", () => {
  const result = summarizePartnerGuideSchedules([assignment("2026-10-11"), assignment("2026-10-11"),
    assignment("2026-10-11", "14:30"), assignment("2026-10-11", "09:00", "ar"),
    assignment("2026-10-11", "09:00", "de", "other")]);
  assert.deepEqual(result.get("tour")!.map((row) => row.languageCode), ["ar", "en"]);
  assert.deepEqual(result.get("tour")![1]!.patterns.map((row) => [row.departureLocalTime, row.dateCount]), [["09:00", 1], ["14:30", 1]]);
  assert.equal(result.get("other")![0]!.languageCode, "de");
  assert.equal(summarizePartnerGuideSchedules([]).size, 0);
});

test("service calendar dates and local tour time slot clocks survive DST and year boundaries", () => {
  const result = patterns([assignment("2026-10-23"), assignment("2026-10-30"), assignment("2026-11-06"),
    assignment("2026-12-27", "23:30"), assignment("2027-01-03", "23:30")]);
  assert.deepEqual(result, [
    { weekdays: [5], departureLocalTime: "09:00", startDate: "2026-10-23", endDate: "2026-11-06", dateCount: 3 },
    { weekdays: [0], departureLocalTime: "23:30", startDate: "2026-12-27", endDate: "2027-01-03", dateCount: 2 },
  ]);
});

test("expanding every summary exactly reproduces irregular assigned dates with no invented availability", () => {
  const rows: ReturnType<typeof assignment>[] = [];
  const start = Date.parse("2026-10-01");
  for (let index = 0; index < 120; index++) {
    for (const language of ["en", "ar"]) for (const time of ["09:00", "14:30"]) {
      if ((index * 7 + language.length + (time === "14:30" ? 3 : 0)) % 11 < 3) continue;
      rows.push(assignment(new Date(start + index * day).toISOString().slice(0, 10), time, language));
    }
  }
  const expected = [...new Set(rows.map((row) => `${row.languageCode}/${row.departureLocalTime}/${row.serviceDate.toISOString().slice(0, 10)}`))].sort();
  const actual: string[] = [];
  for (const schedule of summarizePartnerGuideSchedules(rows.reverse()).get("tour")!) {
    for (const period of schedule.patterns) {
      assert(period.endDate, "finite assignments must never become an unlimited rule");
      let count = 0;
      for (let stamp = Date.parse(period.startDate); stamp <= Date.parse(period.endDate); stamp += day) {
        if (!period.weekdays.includes(new Date(stamp).getUTCDay())) continue;
        actual.push(`${schedule.languageCode}/${period.departureLocalTime}/${new Date(stamp).toISOString().slice(0, 10)}`);
        count++;
      }
      assert.equal(count, period.dateCount);
    }
  }
  assert.deepEqual(actual.sort(), expected);
});
