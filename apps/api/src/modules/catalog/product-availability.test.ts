import assert from "node:assert/strict";
import test from "node:test";

import {
  AvailabilityConflictError,
  evaluateScheduleWindow,
  localDateTimeToUtc,
  validateAvailabilityConfig,
  type AvailabilityConfig,
} from "./product-availability.service.js";

const config: AvailabilityConfig = {
  productId: "product-a",
  productStatus: "DRAFT",
  bookingCutoffMinutes: 120,
  policy: {
    serviceMode: "DATE_ONLY",
    timeZone: "Africa/Cairo",
    localStartTime: "09:00",
    minLeadMinutes: 60,
    maxAdvanceDays: 365,
    onRequestDefault: false,
    isSuspended: false,
    capacityMode: "UNLIMITED",
    defaultCapacity: null,
    fewLeftThreshold: 3,
  },
  seasons: [{
    startDate: "2026-10-01", endDate: "2026-12-31",
    weekdays: [0, 1, 2, 3, 4, 5, 6], isActive: true,
  }],
  dateOverrides: [{ serviceDate: "2026-10-10", state: "BLOCKED", capacityLimit: null, reason: "Closed" }],
  departureRules: [],
  departureExceptions: [],
};

test("Cairo spring clock gap closes only the nonexistent time slot", () => {
  const spring = { ...config, dateOverrides: [], seasons: [{ startDate: "2026-04-01", endDate: "2026-05-31", weekdays: [0,1,2,3,4,5,6], isActive: true }],
    policy: { ...config.policy, localStartTime: "00:30" } } satisfies AvailabilityConfig;
  const now = new Date("2026-04-01T00:00:00Z");
  assert.equal(evaluateScheduleWindow(spring, "2026-04-24", now).state, "CLOSED");
  assert.ok(evaluateScheduleWindow(spring, "2026-04-24", now).reasons.includes("NONEXISTENT_LOCAL_TIME"));
  assert.equal(evaluateScheduleWindow(spring, "2026-04-25", now).state, "OPEN");
  const scheduled: AvailabilityConfig = { ...spring, policy: { ...spring.policy, serviceMode: "SCHEDULED" },
    departureRules: ["00:30", "09:00"].map(localTime => ({ startDate: "2026-04-01", endDate: "2026-05-31", weekdays: [0,1,2,3,4,5,6], localTime, capacityLimit: null, onRequest: false, isActive: true })) };
  const result = evaluateScheduleWindow(scheduled, "2026-04-24", now);
  assert.equal(result.state, "OPEN");
  assert.deepEqual(result.departures.map(row => row.localTime), ["09:00"]);
  assert.deepEqual(result.unavailableLocalTimes, ["00:30"]);
});

test("date-only schedule follows season, blocked override, cutoff, and local time zone", () => {
  validateAvailabilityConfig(config);
  const early = new Date("2026-09-28T00:00:00Z");
  assert.equal(evaluateScheduleWindow(config, "2026-10-09", early).state, "OPEN");
  assert.deepEqual(evaluateScheduleWindow(config, "2026-10-10", early).reasons, ["BLOCKED_DATE"]);
  assert.deepEqual(evaluateScheduleWindow(config, "2026-09-30", early).reasons, ["OUTSIDE_OPERATING_SEASON"]);

  const serviceStart = localDateTimeToUtc("2026-10-09", "09:00", "Africa/Cairo");
  const localHour = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(serviceStart);
  assert.equal(localHour, "09:00");
  assert.deepEqual(evaluateScheduleWindow(config, "2026-10-09", new Date(serviceStart.getTime() - 60 * 60000)).reasons, ["BOOKING_CUTOFF"]);
});

test("scheduled products expose only tour time slots within the booking window", () => {
  const scheduled: AvailabilityConfig = {
    ...config,
    dateOverrides: [],
    policy: { ...config.policy, serviceMode: "SCHEDULED" },
    departureRules: [
      { startDate: "2026-10-01", endDate: "2026-12-31", weekdays: [0, 1, 2, 3, 4, 5, 6], localTime: "09:00", capacityLimit: 10, onRequest: false, isActive: true },
      { startDate: "2026-10-01", endDate: "2026-12-31", weekdays: [0, 1, 2, 3, 4, 5, 6], localTime: "17:00", capacityLimit: 5, onRequest: true, isActive: true },
    ],
  };
  validateAvailabilityConfig(scheduled);
  const result = evaluateScheduleWindow(scheduled, "2026-10-09", new Date("2026-09-28T00:00:00Z"));
  assert.equal(result.state, "OPEN");
  assert.deepEqual(result.departures.map((item) => [item.localTime, item.state, item.capacityLimit]), [
    ["09:00", "OPEN", 10], ["17:00", "ON_REQUEST", 5],
  ]);
  const late = localDateTimeToUtc("2026-10-09", "12:00", "Africa/Cairo");
  assert.deepEqual(evaluateScheduleWindow(scheduled, "2026-10-09", late).departures.map((item) => item.localTime), ["17:00"]);
});

test("invalid time zones, duplicate overrides, and overlapping tour time slots are rejected", () => {
  assert.throws(() => validateAvailabilityConfig({
    ...config, policy: { ...config.policy, timeZone: "Not/A_Time_Zone" },
  }), AvailabilityConflictError);
  assert.throws(() => validateAvailabilityConfig({
    ...config, dateOverrides: [...config.dateOverrides, config.dateOverrides[0]!],
  }), AvailabilityConflictError);
  assert.throws(() => validateAvailabilityConfig({
    ...config,
    policy: { ...config.policy, serviceMode: "SCHEDULED" },
    departureRules: [
      { startDate: "2026-10-01", endDate: "2026-11-01", weekdays: [1], localTime: "09:00", capacityLimit: null, onRequest: false, isActive: true },
      { startDate: "2026-10-15", endDate: "2026-12-01", weekdays: [1], localTime: "09:00", capacityLimit: null, onRequest: false, isActive: true },
    ],
  }), AvailabilityConflictError);
});

test("stop-sell closes an entire date or a selected tour time slot without changing the schedule", () => {
  const scheduled: AvailabilityConfig = {
    ...config,
    dateOverrides: [],
    policy: { ...config.policy, serviceMode: "SCHEDULED" },
    departureRules: [
      { startDate: "2026-10-01", endDate: "2026-12-31", weekdays: [0, 1, 2, 3, 4, 5, 6], localTime: "09:00", capacityLimit: 10, onRequest: false, isActive: true },
      { startDate: "2026-10-01", endDate: "2026-12-31", weekdays: [0, 1, 2, 3, 4, 5, 6], localTime: "17:00", capacityLimit: 5, onRequest: false, isActive: true },
    ],
  };
  const now = new Date("2026-09-28T00:00:00Z");
  assert.deepEqual(evaluateScheduleWindow(scheduled, "2026-10-09", now, [{ localTime: "09:00" }])
    .departures.map((item) => item.localTime), ["17:00"]);
  const closed = evaluateScheduleWindow(scheduled, "2026-10-09", now, [{ localTime: null }]);
  assert.equal(closed.state, "CLOSED");
  assert.deepEqual(closed.reasons, ["STOP_SELL"]);
  assert.deepEqual(closed.departures, []);
});

test("date-specific tour time slot exceptions can close, reopen, or add a tour time slot", () => {
  const scheduled: AvailabilityConfig = {
    ...config,
    dateOverrides: [],
    policy: { ...config.policy, serviceMode: "SCHEDULED" },
    departureRules: [
      { startDate: "2026-10-01", endDate: "2026-12-31", weekdays: [0, 1, 2, 3, 4, 5, 6], localTime: "09:00", capacityLimit: 10, onRequest: false, isActive: true },
      { startDate: "2026-10-01", endDate: "2026-12-31", weekdays: [0, 1, 2, 3, 4, 5, 6], localTime: "17:00", capacityLimit: 5, onRequest: false, isActive: true },
    ],
    departureExceptions: [
      { serviceDate: "2026-10-09", localTime: "09:00", state: "CLOSED", capacityLimit: null, reason: "No guide" },
      { serviceDate: "2026-10-09", localTime: "12:00", state: "ON_REQUEST", capacityLimit: 4, reason: "Extra tour time slot" },
      { serviceDate: "2026-10-09", localTime: "17:00", state: "OPEN", capacityLimit: 7, reason: "Extra seats" },
    ],
  };
  validateAvailabilityConfig(scheduled);
  const result = evaluateScheduleWindow(scheduled, "2026-10-09", new Date("2026-09-28T00:00:00Z"));
  assert.deepEqual(result.departures.map((item) => [item.localTime, item.state, item.capacityLimit]), [
    ["12:00", "ON_REQUEST", 4], ["17:00", "OPEN", 7],
  ]);
  assert.throws(() => validateAvailabilityConfig({
    ...scheduled, departureExceptions: [...scheduled.departureExceptions, scheduled.departureExceptions[0]!],
  }), AvailabilityConflictError);
});

test("an extra tour time slot opens a non-operating weekday but cannot bypass a whole-day closure", () => {
  const extra: AvailabilityConfig = { ...config,
    policy: { ...config.policy, serviceMode: "SCHEDULED", capacityMode: "UNLIMITED", defaultCapacity: null },
    seasons: [{ startDate: "2026-10-01", endDate: "2026-12-31", weekdays: [1], isActive: true }],
    dateOverrides: [],
    departureExceptions: [{ serviceDate: "2026-10-09", localTime: "12:00", state: "OPEN", capacityLimit: 8, reason: "Extra Friday" }],
  };
  const now = new Date("2026-09-28T00:00:00Z");
  const open = evaluateScheduleWindow(extra, "2026-10-09", now);
  assert.equal(open.state, "OPEN");
  assert.deepEqual(open.departures.map((item) => [item.localTime, item.capacityLimit]), [["12:00", 8]]);
  assert.equal(evaluateScheduleWindow(extra, "2026-10-09", now, [{ localTime: null }]).state, "CLOSED");
  assert.equal(evaluateScheduleWindow({ ...extra, dateOverrides: [{ serviceDate: "2026-10-09", state: "BLOCKED", capacityLimit: null, reason: "Closed day" }] }, "2026-10-09", now).state, "CLOSED");
  assert.equal(evaluateScheduleWindow({ ...extra, dateOverrides: [{ serviceDate: "2026-10-09", state: "OPEN", capacityLimit: 5, reason: "Daily seats" }] }, "2026-10-09", now).dailyCapacityLimit, 5);
});

test("product policy must be UNLIMITED with null defaultCapacity", () => {
  assert.throws(
    () => validateAvailabilityConfig({ ...config, policy: { ...config.policy, capacityMode: "GUESTS" as any, defaultCapacity: 20 } }),
    /Product capacity mode must be UNLIMITED/
  );
  assert.throws(
    () => validateAvailabilityConfig({ ...config, policy: { ...config.policy, capacityMode: "UNLIMITED", defaultCapacity: 10 } }),
    /Product capacity mode must be UNLIMITED/
  );
});

test("an explicit unlimited tour time slot override replaces recurring limits while retaining the shared daily limit", () => {
  const scheduled: AvailabilityConfig = {
    ...config,
    policy: { ...config.policy, serviceMode: "SCHEDULED", onRequestDefault: true },
    dateOverrides: [{ serviceDate: "2026-10-09", state: "OPEN", capacityLimit: 20, reason: "Shared daily maximum" }],
    departureRules: [{ startDate: "2026-10-01", endDate: null, weekdays: [0, 1, 2, 3, 4, 5, 6],
      localTime: "09:00", capacityLimit: 5, onRequest: true, isActive: true }],
    departureExceptions: [{ serviceDate: "2026-10-09", localTime: "09:00", state: "OPEN", capacityLimit: null, reason: "Unlimited tour time slot" }],
  };
  validateAvailabilityConfig(scheduled);
  const window = evaluateScheduleWindow(scheduled, "2026-10-09", new Date("2026-09-28T00:00:00Z"));
  assert.equal(window.departures[0]?.capacityLimit, null);
  assert.equal(window.departures[0]?.state, "OPEN");
  assert.equal(window.dailyCapacityLimit, 20);
  assert.equal(evaluateScheduleWindow({ ...scheduled, departureExceptions: [] }, "2026-10-09", new Date("2026-09-28T00:00:00Z")).departures[0]?.capacityLimit, 5);
});
