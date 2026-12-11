import { z } from "zod";
const target = z.object({
  target: z.enum(["PUBLIC", "GROUP", "PARTNER"]),
  groupId: z.preprocess(val => val === "" ? null : val, z.uuid().nullable()),
  partnerCompanyId: z.preprocess(val => val === "" ? null : val, z.uuid().nullable()),
  name: z.string().optional()
}).strict().transform(({ name: _name, ...rest }) => rest).refine(t => t.target === "PUBLIC" ? !t.groupId && !t.partnerCompanyId : t.target === "GROUP" ? !!t.groupId && !t.partnerCompanyId : !!t.partnerCompanyId && !t.groupId);
export const partnerDateRuleSchema = z.object({
  id: z.preprocess(val => val === "" ? undefined : val, z.uuid().optional()),
  effect: z.enum(["ALLOW", "DENY"]),
  targets: z.array(target).min(1).max(500),
  scheduleType: z.enum(["EVERY_DAY", "WEEKLY", "SPECIFIC_DATES"]),
  weekdays: z.array(z.number().int().min(0).max(6)).max(7),
  dates: z.array(z.iso.date()).max(500),
  extraDates: z.array(z.iso.date()).max(500),
  departures: z.array(z.string().regex(/^\d{2}:\d{2}$/)).max(50).default([]),
  startDate: z.preprocess(val => val === "" ? null : val, z.iso.date().nullable()),
  endDate: z.preprocess(val => val === "" ? null : val, z.iso.date().nullable())
}).strict().refine(r => (!r.startDate || !r.endDate || r.startDate <= r.endDate) && (r.scheduleType !== "WEEKLY" || r.weekdays.length > 0) && (r.scheduleType !== "SPECIFIC_DATES" || r.dates.length > 0) && [...r.dates, ...r.extraDates].every(date => (!r.startDate || date >= r.startDate) && (!r.endDate || date <= r.endDate)) && (!r.targets.some(t => t.target === "PUBLIC") || r.targets.length === 1), "Check audience, schedule and date limits.");
const legacyRule = z.object({
  effect: z.enum(["ALLOW", "DENY"]),
  target: z.enum(["PUBLIC", "GROUP", "PARTNER"]),
  groupId: z.uuid().nullable(),
  partnerCompanyId: z.uuid().nullable(),
  startDate: z.iso.date().nullable(),
  endDate: z.iso.date().nullable()
}).strict().transform(({
  effect,
  startDate,
  endDate,
  ...audience
}): z.input<typeof partnerDateRuleSchema> => ({
  effect,
  startDate,
  endDate,
  targets: [audience],
  scheduleType: "EVERY_DAY" as const,
  weekdays: [],
  dates: [],
  extraDates: [],
  departures: []
})).pipe(partnerDateRuleSchema);
export const partnerAccessInputSchema = z.object({
  mode: z.enum(["PUBLIC", "RESTRICTED"]),
  rules: z.array(z.union([partnerDateRuleSchema, legacyRule])).max(500),
  reason: z.string().trim().max(1000).optional(),
  expectedVersion: z.iso.datetime().optional()
}).strict().refine(input => input.rules.reduce((count, rule) => count + rule.targets.length, 0) <= 5000, "Select no more than 5,000 total audience targets.");
export const bookingDatesRangeSchema = z.object({
  serviceFrom: z.iso.date(),
  serviceTo: z.iso.date()
}).refine(r => r.serviceTo >= r.serviceFrom && (Date.parse(r.serviceTo) - Date.parse(r.serviceFrom)) / 86400000 < 62, "Choose up to 62 days.");
