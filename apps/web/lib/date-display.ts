/** Display dates are DD-MM-YYYY. Wire values remain ISO dates. */
export function validIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function displayDate(value: string): string {
  const day = value.slice(0, 10);
  return validIsoDate(day) ? `${day.slice(8, 10)}-${day.slice(5, 7)}-${day.slice(0, 4)}` : value;
}

export function parseDisplayDate(value: string): string | null {
  const trimmed = value.replace(/[\u2066-\u2069\u200e\u200f]/g, "").trim();
  if (!trimmed) return "";
  if (validIsoDate(trimmed)) return trimmed;
  const match = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(trimmed);
  if (!match) return null;
  const iso = `${match[3]}-${match[2]}-${match[1]}`;
  return validIsoDate(iso) ? iso : null;
}

export function dateControlDisplay(value: string): string {
  return validIsoDate(value.slice(0, 10)) ? displayDate(value.slice(0, 10)) + value.slice(10).replace("T", " ") : value;
}

function parseTimePart(timeStr: string): string | null {
  const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i);
  if (!match) return null;
  let hour = parseInt(match[1]!, 10);
  const minute = match[2]!;
  const ampm = match[4] ? match[4].toUpperCase() : null;
  if (ampm) {
    if (ampm === "PM" && hour < 12) hour += 12;
    if (ampm === "AM" && hour === 12) hour = 0;
  }
  return `${String(hour).padStart(2, "0")}:${minute}`;
}

export function parseDateControl(value: string, type: string): string | null {
  if (type === "time") return parseTimePart(value) ?? value;
  if (type === "date") return parseDisplayDate(value);
  if (!value.trim()) return "";
  const trimmed = value.replace(/[\u2066-\u2069\u200e\u200f]/g, "").trim();
  const parts = trimmed.split(/\s+/);
  if (parts.length >= 2) {
    const day = parseDisplayDate(parts[0]!);
    const time = parseTimePart(parts.slice(1).join(" "));
    if (day && time) return `${day}T${time}`;
  }
  const day = parseDisplayDate(trimmed.slice(0, 10));
  if (day && /^[T ]\d{2}:\d{2}(?::\d{2})?$/.test(trimmed.slice(10))) {
    return `${day}T${trimmed.slice(11)}`;
  }
  const d = new Date(trimmed);
  if (!Number.isNaN(d.getTime())) {
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  return null;
}

export function isoDateInZone(value: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", numberingSystem: "latn", calendar: "gregory" }).formatToParts(value);
  const part = (type: string) => parts.find(item => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}
