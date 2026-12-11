import assert from "node:assert/strict";
import test from "node:test";
import {
  evaluatePartnerDateAccess,
  partnerRuleMatchesDate,
  partnerRuleFingerprint,
  detectRuleConflicts,
  detectDraftConflicts,
  type PartnerDateRule
} from "@fourth-piramida/access";
import { bookingDatesRangeSchema, partnerAccessInputSchema } from "./partner-date-rule.schemas.js";
const groupId = "10000000-0000-4000-8000-000000000001",
  partnerId = "10000000-0000-4000-8000-000000000002";
const rule = (changes: Partial<PartnerDateRule> = {}): PartnerDateRule => ({
  effect: "ALLOW",
  targets: [{
    target: "GROUP",
    groupId,
    partnerCompanyId: null
  }],
  scheduleType: "WEEKLY",
  weekdays: [0],
  dates: [],
  extraDates: [],
  startDate: null,
  endDate: null,
  ...changes
});
test("multiple groups and individuals combine; blocks beat every allow", () => {
  const otherGroup = "10000000-0000-4000-8000-000000000003";
  const sunday = rule(),
    monday = rule({
      targets: [{
        target: "GROUP",
        groupId: otherGroup,
        partnerCompanyId: null
      }, {
        target: "PARTNER",
        groupId: null,
        partnerCompanyId: partnerId
      }],
      weekdays: [1]
    });
  const evaluate = (date: string, rules = [sunday, monday]) => evaluatePartnerDateAccess("RESTRICTED", rules, partnerId, [groupId], date);
  assert.equal(evaluate("2099-10-04").allowed, true);
  assert.equal(evaluate("2099-10-05").allowed, true);
  assert.equal(evaluate("2099-10-06").allowed, false);
  assert.equal(evaluate("2099-10-04", [sunday, monday, rule({
    effect: "DENY",
    targets: [{
      target: "PARTNER",
      groupId: null,
      partnerCompanyId: partnerId
    }]
  })]).allowed, false);
  assert.equal(evaluatePartnerDateAccess("RESTRICTED", [sunday], partnerId, [], "2099-10-04").allowed, false);
});
test("date limits are inclusive; specific and extra dates do not open dates outside limits", () => {
  const schedule = rule({
    startDate: "2099-10-04",
    endDate: "2099-10-11",
    extraDates: ["2099-10-06"]
  });
  assert.equal(partnerRuleMatchesDate(schedule, "2099-10-04"), true);
  assert.equal(partnerRuleMatchesDate(schedule, "2099-10-11"), true);
  assert.equal(partnerRuleMatchesDate(schedule, "2099-10-06"), true);
  assert.equal(partnerRuleMatchesDate(schedule, "2099-10-18"), false);
  assert.equal(partnerRuleMatchesDate(rule(), "2199-10-06"), true); // unbounded recurrence
  assert.equal(partnerRuleMatchesDate(rule({
    scheduleType: "SPECIFIC_DATES",
    dates: ["2099-10-07"]
  }), "2099-10-07"), true);
  assert.equal(partnerRuleMatchesDate(rule({
    scheduleType: "SPECIFIC_DATES",
    dates: ["2099-10-07"]
  }), "2099-10-04"), false);
});
test("public mode is unrestricted until a matching block; selected-only starts closed", () => {
  assert.equal(evaluatePartnerDateAccess("PUBLIC", [], partnerId, [], "2099-10-04").allowed, true);
  assert.equal(evaluatePartnerDateAccess("RESTRICTED", [], partnerId, [], "2099-10-04").allowed, false);
  assert.equal(evaluatePartnerDateAccess("PUBLIC", [rule({
    effect: "DENY",
    targets: [{
      target: "PUBLIC",
      groupId: null,
      partnerCompanyId: null
    }]
  })], partnerId, [], "2099-10-04").allowed, false);
});
test("specific partner or group rule takes precedence over public allow rule; other partners use public rule", () => {
  const specificPartner = rule({
    targets: [{
      target: "PARTNER",
      groupId: null,
      partnerCompanyId: partnerId
    }],
    scheduleType: "WEEKLY",
    weekdays: [1]
  });
  const publicEveryDay = rule({
    targets: [{
      target: "PUBLIC",
      groupId: null,
      partnerCompanyId: null
    }],
    scheduleType: "EVERY_DAY"
  });
  const rules = [specificPartner, publicEveryDay];
  // 2099-10-05 is Monday, 2099-10-06 is Tuesday
  assert.equal(evaluatePartnerDateAccess("RESTRICTED", rules, partnerId, [], "2099-10-05").allowed, true);
  assert.equal(evaluatePartnerDateAccess("RESTRICTED", rules, partnerId, [], "2099-10-06").allowed, false);

  const otherPartner = "10000000-0000-4000-8000-000000000099";
  assert.equal(evaluatePartnerDateAccess("RESTRICTED", rules, otherPartner, [], "2099-10-05").allowed, true);
  assert.equal(evaluatePartnerDateAccess("RESTRICTED", rules, otherPartner, [], "2099-10-06").allowed, true);

  const publicDenyMonday = rule({
    effect: "DENY",
    targets: [{
      target: "PUBLIC",
      groupId: null,
      partnerCompanyId: null
    }],
    scheduleType: "WEEKLY",
    weekdays: [1]
  });
  assert.equal(evaluatePartnerDateAccess("RESTRICTED", [...rules, publicDenyMonday], partnerId, [], "2099-10-05").allowed, false);
  assert.equal(evaluatePartnerDateAccess("RESTRICTED", [...rules, publicDenyMonday], otherPartner, [], "2099-10-05").allowed, false);
});
test("validation allows overlaps and rejects incomplete or invalid schedules", () => {
  const validate = (rules: unknown[]) => partnerAccessInputSchema.safeParse({
    mode: "RESTRICTED",
    rules
  }).success;
  assert.equal(validate([rule(), rule({
    effect: "DENY"
  })]), true);
  assert.equal(validate([rule({
    targets: []
  })]), false);
  assert.equal(validate([rule({
    weekdays: []
  })]), false);
  assert.equal(validate([rule({
    weekdays: [7]
  })]), false);
  assert.equal(validate([rule({
    scheduleType: "SPECIFIC_DATES",
    dates: ["2099-02-29"]
  })]), false);
  assert.equal(validate([rule({
    startDate: "2099-10-12",
    endDate: "2099-10-01"
  })]), false);
  assert.equal(validate([rule({
    startDate: "2099-10-12",
    extraDates: ["2099-10-01"]
  })]), false);
  assert.equal(bookingDatesRangeSchema.safeParse({
    serviceFrom: "2099-01-01",
    serviceTo: "2099-03-04"
  }).success, false);
  assert.equal(bookingDatesRangeSchema.safeParse({
    serviceFrom: "2099-01-01",
    serviceTo: "2099-01-01"
  }).success, true);
});
test("duplicate warnings compare schedules and audiences, ignoring names and IDs", () => {
  assert.equal(partnerRuleFingerprint(rule()), partnerRuleFingerprint(rule({
    id: partnerId,
    targets: [{
      target: "GROUP",
      groupId,
      partnerCompanyId: null,
      name: "Poland"
    }]
  })));
  assert.notEqual(partnerRuleFingerprint(rule()), partnerRuleFingerprint(rule({
    weekdays: [1]
  })));
});
test("detectRuleConflicts identifies superseding overwrites, contradictions, and duplicates", () => {
  const restrictedPartner = rule({
    targets: [{ target: "PARTNER", groupId: null, partnerCompanyId: partnerId, name: "test 1" }],
    scheduleType: "WEEKLY",
    weekdays: [1, 4],
    departures: ["09:00"]
  });
  const broaderPartner = rule({
    targets: [{ target: "PARTNER", groupId: null, partnerCompanyId: partnerId, name: "test 1" }],
    scheduleType: "EVERY_DAY",
    weekdays: [],
    departures: []
  });
  const conflicts = detectRuleConflicts([restrictedPartner, broaderPartner]);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0]!.type, "SUPERSEDES");
  assert.equal(conflicts[0]!.severity, "warning");
  assert.match(conflicts[0]!.message, /overwrites/);

  const denyPartner = rule({
    effect: "DENY",
    targets: [{ target: "PARTNER", groupId: null, partnerCompanyId: partnerId, name: "test 1" }],
    scheduleType: "WEEKLY",
    weekdays: [1]
  });
  const contradictionConflicts = detectRuleConflicts([restrictedPartner, denyPartner]);
  assert.equal(contradictionConflicts.length, 1);
  assert.equal(contradictionConflicts[0]!.type, "CONTRADICTION");
  assert.equal(contradictionConflicts[0]!.severity, "error");

  const draftConflicts = detectDraftConflicts(broaderPartner, [restrictedPartner], null);
  assert.equal(draftConflicts.length, 1);
  assert.equal(draftConflicts[0]!.type, "SUPERSEDES");
});
