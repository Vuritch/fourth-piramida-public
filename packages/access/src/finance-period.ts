/** Business calendar shared by Finance reads, exports, and the settlement worker. */
export const FINANCE_TIME_ZONE = "Africa/Cairo";
export type FinancePeriod = "THIS_MONTH" | "PREVIOUS_MONTH" | "MONTH" | "CUSTOM" | "ALL";
export type FinancePeriodInput = { period?: string | undefined; month?: string | undefined; from?: string | undefined; to?: string | undefined };

const cairoDayFormatter = new Intl.DateTimeFormat("en-CA", { timeZone: FINANCE_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const cairoTimeFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: FINANCE_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

export function cairoDate(at = new Date()): string {
  const parts = cairoDayFormatter.formatToParts(at);
  const get = (name: string) => parts.find(p => p.type === name)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}
export const financeMonth = (at = new Date()) => cairoDate(at).slice(0, 7);
export function shiftMonth(month: string, offset: number): string {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new RangeError("Choose a valid month.");
  const date = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 + offset, 1));
  return date.toISOString().slice(0, 7);
}
function validDay(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day) throw new RangeError("Choose a valid date.");
  return day;
}
export function cairoMidnight(day: string): Date {
  validDay(day);
  const target = Date.parse(`${day}T00:00:00Z`);
  let result = target;
  for (let i = 0; i < 5; i++) {
    const p = cairoTimeFormatter.formatToParts(new Date(result));
    const get = (name: string) => p.find(item => item.type === name)!.value;
    const wall = Date.parse(`${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}:${get("second")}Z`);
    const next = result + target - wall;
    if (next === result) return new Date(result);
    // A skipped midnight is the first valid hour of that local calendar day.
    if (i === 4) return new Date(Math.max(result, next));
    result = next;
  }
  return new Date(result);
}
export function financePeriod(input: FinancePeriodInput = {}, now = new Date()) {
  const period = input.period ?? "THIS_MONTH";
  if (!["THIS_MONTH", "PREVIOUS_MONTH", "MONTH", "CUSTOM", "ALL"].includes(period)) throw new RangeError("Choose a valid financial period.");
  const currentMonth = financeMonth(now);
  if (period === "ALL") return { period: period as FinancePeriod, currentMonth, month: null, from: null, to: null };
  if (period === "CUSTOM") {
    if (!input.from || !input.to || validDay(input.from) > validDay(input.to)) throw new RangeError("Choose a valid start and end date.");
    const next = new Date(`${input.to}T00:00:00Z`); next.setUTCDate(next.getUTCDate() + 1);
    return { period: period as FinancePeriod, currentMonth, month: null, from: cairoMidnight(input.from), to: cairoMidnight(next.toISOString().slice(0, 10)) };
  }
  const month = period === "MONTH" ? input.month ?? "" : period === "PREVIOUS_MONTH" ? shiftMonth(currentMonth, -1) : currentMonth;
  const next = shiftMonth(month, 1);
  return { period: period as FinancePeriod, currentMonth, month, from: cairoMidnight(`${month}-01`), to: cairoMidnight(`${next}-01`) };
}
