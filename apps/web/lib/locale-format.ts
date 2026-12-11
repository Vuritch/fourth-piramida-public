/** Use the active interface language for display-only dates and amounts. */
export function currentUiLocale(): string {
  return typeof document === "undefined" ? "und" : document.documentElement.lang || "und";
}

const dateFormats = new Map<string, Intl.DateTimeFormat>();
const displayNames = new Map<string, Intl.DisplayNames>();
const numberFormats = new Map<string, Intl.NumberFormat>();
function cachedFormatter<T>(cache: Map<string, T>, key: string, create: () => T): T {
  const existing = cache.get(key);
  if (existing) return existing;
  const formatter = create();
  if (cache.size >= 128) cache.delete(cache.keys().next().value!);
  cache.set(key, formatter);
  return formatter;
}
export function uiDateTimeFormat(locales?: ConstructorParameters<typeof Intl.DateTimeFormat>[0], options?: Intl.DateTimeFormatOptions) {
  return cachedFormatter(dateFormats, JSON.stringify([locales, options]), () => {
    const settings = options ?? {};
    const hasDate = settings.dateStyle || settings.year || settings.month || settings.day || (!options || !Object.keys(settings).length);
    if (!hasDate) {
      return new Intl.DateTimeFormat(locales, {
        numberingSystem: "latn",
        hourCycle: "h23",
        hour12: false,
        ...settings,
        ...(settings.hour12 === undefined && settings.hourCycle === undefined ? { hour12: false, hourCycle: "h23" } : {}),
      });
    }
    const native = new Intl.DateTimeFormat(locales, {
      ...settings,
      ...(settings.hour12 === undefined && settings.hourCycle === undefined ? { hour12: false, hourCycle: "h23" } : {}),
    });
    const numeric = new Intl.DateTimeFormat("en-GB", { timeZone: settings.timeZone, calendar: "gregory", numberingSystem: "latn", year: "numeric", month: "2-digit", day: "2-digit" });
    const hasTime = settings.timeStyle || settings.hour || settings.minute || settings.second;
    const time = hasTime ? new Intl.DateTimeFormat(locales, {
      timeZone: settings.timeZone,
      numberingSystem: "latn",
      hourCycle: settings.hourCycle ?? "h23",
      hour12: settings.hour12 ?? false,
      ...(settings.timeStyle ? { timeStyle: settings.timeStyle } : { hour: settings.hour, minute: settings.minute, second: settings.second }),
    }) : null;
    const format = (value?: Date | number) => {
      const parts = numeric.formatToParts(value);
      const part = (type: string) => parts.find(item => item.type === type)?.value ?? "";
      const date = settings.month && !settings.day && !settings.dateStyle
        ? settings.year ? `${part("month")}-${part("year")}` : part("month")
        : settings.year && !settings.month && !settings.day && !settings.dateStyle ? part("year")
        : settings.day && !settings.month && !settings.year && !settings.dateStyle ? part("day")
        : `${part("day")}-${part("month")}-${part("year")}`;
      const text = date + (time ? ` · ${time.format(value)}` : "");
      // Isolate numeric dates in RTL paragraphs without changing machine parts.
      return /^(ar|fa|he|ur)\b/.test(native.resolvedOptions().locale) ? `\u2066${text}\u2069` : text;
    };
    return new Proxy(native, { get(target, key) {
      if (key === "format") return format;
      if (key === "formatRange") return (start: Date | number, end: Date | number) => `${format(start)} – ${format(end)}`;
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    } });
  });
}
export function uiDisplayNames(locales: ConstructorParameters<typeof Intl.DisplayNames>[0], options: Intl.DisplayNamesOptions) {
  return cachedFormatter(displayNames, JSON.stringify([locales, options]), () => new Intl.DisplayNames(locales, options));
}
export function uiNumberFormat(locales?: ConstructorParameters<typeof Intl.NumberFormat>[0], options?: Intl.NumberFormatOptions) {
  return cachedFormatter(numberFormats, JSON.stringify([locales, options]), () => new Intl.NumberFormat(locales, options));
}

export function relativeUiTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return uiDateTimeFormat(currentUiLocale(), { dateStyle: "medium", timeStyle: "short" }).format(date);
}
export function languageDisplayName(code: string, locale: string, fallback: string): string {
  try {
    const name = uiDisplayNames([locale], { type: "language" }).of(code);
    return name && name !== code ? name : fallback;
  } catch { return fallback; }
}
