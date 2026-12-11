const format = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", calendar: "gregory", numberingSystem: "latn", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export function cairoDateTimeInput(iso: string | null) {
  if (!iso) return "";
  const parts = format.formatToParts(new Date(iso));
  const part = (type: string) => parts.find(p => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`;
}
export function cairoExpiryToUtc(input: string): string | null {
  if (!input) return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(input)) throw new Error("Enter a valid expiry date and time.");
  const target = Date.parse(`${input}:00Z`);
  if (!Number.isFinite(target)) throw new Error("Enter a valid expiry date and time.");
  let value = target;
  for (let n = 0; n < 4; n++) value += target - Date.parse(`${cairoDateTimeInput(new Date(value).toISOString())}:00Z`);
  // Use the earlier instant when Cairo's autumn clock change repeats a local time.
  const matching = [value - 3600000, value, value + 3600000].filter(v => cairoDateTimeInput(new Date(v).toISOString()) === input);
  if (!matching.length) throw new Error("This Cairo time does not exist because of a clock change. Choose another time.");
  return new Date(Math.min(...matching)).toISOString();
}
