import { unlimitedGuideRuleMatches, unlimitedGuideRulePeriods, type UnlimitedGuideRule } from "./unlimited-guide-schedule.js";

export type PartnerGuideSchedulePattern = Readonly<{
  weekdays: readonly number[];
  departureLocalTime: string;
  startDate: string;
  endDate: string | null;
  dateCount: number | null;
}>;
export type PartnerGuideLanguageSchedule = Readonly<{
  languageCode: string;
  patterns: readonly PartnerGuideSchedulePattern[];
}>;
type Assignment = Readonly<{ productId: string; languageCode: string; serviceDate: Date; departureLocalTime: string }>;
const day = 86_400_000;
const dateString = (value: number) => new Date(value).toISOString().slice(0, 10);

/** Compress actual assigned dates; a missing week always breaks a recurring series. */
export function summarizePartnerGuideSchedules(assignments: readonly Assignment[], rules: readonly UnlimitedGuideRule[] = [], fromDate = new Date().toISOString().slice(0, 10)) {
  const groups = new Map<string, { productId: string; languageCode: string; weekday: number; departureLocalTime: string; dates: Set<number> }>();
  for (const assignment of assignments) {
    if (rules.some((rule) => rule.productId === assignment.productId && rule.languageCode === assignment.languageCode
      && unlimitedGuideRuleMatches(rule, assignment.serviceDate.toISOString().slice(0, 10), assignment.departureLocalTime))) continue;
    const date = assignment.serviceDate;
    const stamp = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
    const weekday = date.getUTCDay();
    const key = JSON.stringify([assignment.productId, assignment.languageCode, weekday, assignment.departureLocalTime]);
    const group = groups.get(key) ?? { productId: assignment.productId, languageCode: assignment.languageCode,
      weekday, departureLocalTime: assignment.departureLocalTime, dates: new Set<number>() };
    group.dates.add(stamp);
    groups.set(key, group);
  }
  const periods = new Map<string, { productId: string; languageCode: string; weekdays: Set<number>;
    departureLocalTime: string; start: number; end: number; count: number }>();
  for (const group of groups.values()) {
    const dates = [...group.dates].sort((a, b) => a - b);
    for (let index = 0; index < dates.length;) {
      const start = dates[index]!;
      let end = start, count = 1;
      while (dates[index + 1] === end + 7 * day) { end = dates[++index]!; count++; }
      index++;
      // Merge recurring weekdays only when they share the same departure and full weeks.
      // A pair of one-off dates must not be presented as a weekly recurrence.
      const key = JSON.stringify([group.productId, group.languageCode, group.departureLocalTime,
        start - group.weekday * day, end - group.weekday * day, count === 1 ? group.weekday : null]);
      const period = periods.get(key) ?? { productId: group.productId, languageCode: group.languageCode,
        weekdays: new Set<number>(), departureLocalTime: group.departureLocalTime, start, end, count: 0 };
      period.weekdays.add(group.weekday);
      period.start = Math.min(period.start, start);
      period.end = Math.max(period.end, end);
      period.count += count;
      periods.set(key, period);
    }
  }
  const products = new Map<string, Map<string, PartnerGuideSchedulePattern[]>>();
  for (const period of periods.values()) {
    const languages = products.get(period.productId) ?? new Map<string, PartnerGuideSchedulePattern[]>();
    const patterns = languages.get(period.languageCode) ?? [];
    patterns.push({ weekdays: [...period.weekdays].sort((a, b) => a - b), departureLocalTime: period.departureLocalTime,
      startDate: dateString(period.start), endDate: dateString(period.end), dateCount: period.count });
    languages.set(period.languageCode, patterns);
    products.set(period.productId, languages);
  }
  for (const rule of rules) {
    const languages = products.get(rule.productId) ?? new Map<string, PartnerGuideSchedulePattern[]>();
    const patterns = languages.get(rule.languageCode) ?? [];
    for (const period of unlimitedGuideRulePeriods(rule, fromDate)) {
      patterns.push({ weekdays: [rule.weekday], departureLocalTime: rule.departureLocalTime, ...period,
        dateCount: period.endDate ? Math.round((Date.parse(period.endDate) - Date.parse(period.startDate)) / (7 * day)) + 1 : null });
    }
    languages.set(rule.languageCode, patterns); products.set(rule.productId, languages);
  }
  const result = new Map<string, PartnerGuideLanguageSchedule[]>();
  for (const [productId, languages] of products) {
    result.set(productId, [...languages].sort(([a], [b]) => a.localeCompare(b)).map(([languageCode, patterns]) => ({
      languageCode, patterns: patterns.sort((a, b) => a.startDate.localeCompare(b.startDate)
        || a.departureLocalTime.localeCompare(b.departureLocalTime) || (a.endDate ?? "9999").localeCompare(b.endDate ?? "9999")),
    })));
  }
  return result;
}
