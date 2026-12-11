import { z } from "zod";
import { database, databaseSchemaSql } from "../../database.js";

type ReadTx = Pick<typeof database, "$queryRawUnsafe">;
type Tx = ReadTx & Pick<typeof database, "$executeRawUnsafe">;
export type ExcludedGuideRange = Readonly<{ startDate: string; endDate: string | null }>;
export type UnlimitedGuideRule = Readonly<{
  productId: string; languageCode: string; weekday: number; departureLocalTime: string;
  startDate: string; excludedRanges: readonly ExcludedGuideRange[];
}>;
const ranges = z.array(z.object({ startDate: z.iso.date(), endDate: z.iso.date().nullable() }).strict()
  .refine((range) => !range.endDate || range.endDate >= range.startDate));
const table = `${databaseSchemaSql}."product_guide_schedule_rules"`;
const iso = (date: Date) => date.toISOString().slice(0, 10);
const shift = (date: string, days: number) => iso(new Date(Date.parse(date) + days * 86_400_000));

/** Identifiers come exclusively from the validated database schema; all values are bound parameters. */
export async function readUnlimitedGuideRules(tx: ReadTx, productIds: readonly string[]): Promise<UnlimitedGuideRule[]> {
  if (!productIds.length) return [];
  const rows = await tx.$queryRawUnsafe<{ productId: string; languageCode: string; weekday: number;
    departureLocalTime: string; startDate: Date; excludedRanges: unknown }[]>(
    `SELECT product_id AS "productId", language_code AS "languageCode", weekday,
      departure_local_time AS "departureLocalTime", start_date AS "startDate", excluded_ranges AS "excludedRanges"
     FROM ${table} WHERE product_id IN (SELECT value::uuid FROM jsonb_array_elements_text($1::jsonb))
     ORDER BY language_code, weekday, departure_local_time`, JSON.stringify(productIds));
  return rows.map((row) => ({ ...row, startDate: iso(row.startDate), excludedRanges: ranges.parse(row.excludedRanges) }));
}

export function unlimitedGuideRuleMatches(rule: UnlimitedGuideRule, date: string, time: string) {
  return time === rule.departureLocalTime && date >= rule.startDate && new Date(date + "T00:00:00Z").getUTCDay() === rule.weekday
    && !rule.excludedRanges.some((range) => date >= range.startDate && (!range.endDate || date <= range.endDate));
}

export function mergeExcludedGuideRanges(input: readonly ExcludedGuideRange[]) {
  const result: { startDate: string; endDate: string | null }[] = [];
  for (const range of [...input].sort((a, b) => a.startDate.localeCompare(b.startDate))) {
    const previous = result.at(-1);
    if (previous && (!previous.endDate || range.startDate <= shift(previous.endDate, 1))) {
      previous.endDate = !previous.endDate || !range.endDate ? null : previous.endDate > range.endDate ? previous.endDate : range.endDate;
    } else result.push({ ...range });
  }
  return result;
}

/** Inclusive rule periods after exclusions. Null endDate is a real open-ended period. */
export function unlimitedGuideRulePeriods(rule: UnlimitedGuideRule, fromDate = rule.startDate) {
  let start = rule.startDate > fromDate ? rule.startDate : fromDate;
  const periods: { startDate: string; endDate: string | null }[] = [];
  for (const range of mergeExcludedGuideRanges(rule.excludedRanges)) {
    if (range.endDate && range.endDate < start) continue;
    if (range.startDate > start) periods.push({ startDate: start, endDate: shift(range.startDate, -1) });
    if (!range.endDate) return align(periods, rule.weekday);
    start = shift(range.endDate, 1);
  }
  periods.push({ startDate: start, endDate: null });
  return align(periods, rule.weekday);
}
function align(periods: { startDate: string; endDate: string | null }[], weekday: number) {
  return periods.flatMap((period) => {
    const startDate = shift(period.startDate, (weekday - new Date(period.startDate).getUTCDay() + 7) % 7);
    const endDate = period.endDate ? shift(period.endDate, -(new Date(period.endDate).getUTCDay() - weekday + 7) % 7) : null;
    return endDate && endDate < startDate ? [] : [{ startDate, endDate }];
  });
}

// Callers hold the Product lock, also used by booking/capacity transactions.
export async function saveUnlimitedGuideRule(tx: Tx, rule: Omit<UnlimitedGuideRule, "excludedRanges">) {
  await tx.$executeRawUnsafe(`INSERT INTO ${table} (product_id, language_code, weekday, departure_local_time, start_date)
    VALUES ($1::uuid, $2, $3::smallint, $4, $5::date)
    ON CONFLICT (product_id, language_code, weekday, departure_local_time) DO UPDATE
    SET start_date = EXCLUDED.start_date, excluded_ranges = '[]'::jsonb, updated_at = CURRENT_TIMESTAMP`,
    rule.productId, rule.languageCode, rule.weekday, rule.departureLocalTime, rule.startDate);
}
export async function excludeUnlimitedGuideRule(tx: Tx, rule: UnlimitedGuideRule, range: ExcludedGuideRange) {
  const excluded = mergeExcludedGuideRanges([...rule.excludedRanges, range]);
  await tx.$executeRawUnsafe(`UPDATE ${table} SET excluded_ranges = $5::jsonb, updated_at = CURRENT_TIMESTAMP
    WHERE product_id = $1::uuid AND language_code = $2 AND weekday = $3::smallint AND departure_local_time = $4`,
    rule.productId, rule.languageCode, rule.weekday, rule.departureLocalTime, JSON.stringify(excluded));
}
export async function removeUnlimitedGuideRule(tx: Tx, rule: UnlimitedGuideRule) {
  await tx.$executeRawUnsafe(`DELETE FROM ${table}
    WHERE product_id = $1::uuid AND language_code = $2 AND weekday = $3::smallint AND departure_local_time = $4`,
    rule.productId, rule.languageCode, rule.weekday, rule.departureLocalTime);
}

/** Read-only language coverage for booking options and previews, including dates years ahead. */
export async function scheduledLanguageAvailability(tx: ReadTx & Pick<typeof database, "product" | "guideAssignment">,
  productId: string, serviceDate: Date) {
  const [product, assignments, rules] = await Promise.all([
    tx.product.findUniqueOrThrow({ where: { id: productId }, select: { guestLanguageCodes: true } }),
    tx.guideAssignment.findMany({ where: { productId, serviceDate, guide: { isActive: true } },
      include: { guide: { select: { languageCodes: true, absences: true } } } }),
    readUnlimitedGuideRules(tx, [productId]),
  ]);
  const slots = new Map<string, { languageCode: string; departureLocalTime: string }>();
  const add = (row: { languageCode: string; departureLocalTime: string }) => {
    if (product.guestLanguageCodes.includes(row.languageCode)) slots.set(row.languageCode + "/" + row.departureLocalTime,
      { languageCode: row.languageCode, departureLocalTime: row.departureLocalTime });
  };
  for (const assignment of assignments) if (assignment.guide.languageCodes.includes(assignment.languageCode)
    && !assignment.guide.absences.some((absence) => absence.startsAt < assignment.endsAt && absence.endsAt > assignment.startsAt)) add(assignment);
  for (const rule of rules) if (unlimitedGuideRuleMatches(rule, iso(serviceDate), rule.departureLocalTime)) add(rule);
  return [...slots.values()].sort((a, b) => a.languageCode.localeCompare(b.languageCode) || a.departureLocalTime.localeCompare(b.departureLocalTime));
}
