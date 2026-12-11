import { tourTimeSlotAliases } from "./tour-time-slot-aliases.js";

export { tourTimeSlotAliases };
const legacySources = new Map<string, string[]>();
for (const [source, canonical] of Object.entries(tourTimeSlotAliases)) {
  const values = legacySources.get(canonical) ?? [];
  values.push(source); legacySources.set(canonical, values);
}
export const canonicalTourTimeSlotSource = (source: string): string => Object.hasOwn(tourTimeSlotAliases, source) ? tourTimeSlotAliases[source]! : source;
export const legacyTourTimeSlotSources = (source: string): readonly string[] => legacySources.get(source) ?? [];

/** Only apply this to known interface translations, never interpolated traveler/tour data. */
export function normalizeTourTimeSlotTranslation(value: string): string {
  return canonicalTourTimeSlotSource(value)
    .replace(/(\{[A-Za-z][\w]*\})|\bdeparture(?:\s+(?:time slots?|slots?|times?))?s?\b/gi, (match, token: string | undefined) =>
      token ?? `${match.charAt(0) === match.charAt(0).toUpperCase() ? "Tour Time Slot" : "tour time slot"}${/s$/i.test(match) ? "s" : ""}`)
    .replace(/مواعيد المغادرة|أوقات المغادرة|مغادرات/g, "الفترات الزمنية للرحلات")
    .replace(/وقت المغادرة|موعد المغادرة|توقيت المغادرة|المغادرة|مغادرة/g, "الفترة الزمنية للرحلة")
    .replace(/للفترة الزمنية للرحلة|للالفترة الزمنية للرحلة|للمغادرة/g, "للفترة الزمنية للرحلة")
    .replace(/لالفترة/g, "للفترة")
    .replace(/Godzina wyjazdu|Godzina odjazdu/g, "Przedział czasowy wycieczki")
    .replace(/godzina wyjazdu|godzina odjazdu/g, "przedział czasowy wycieczki")
    .replace(/wyjazdów/gi, "przedziałów czasowych wycieczki").replace(/wyjazdy/gi, "przedziały czasowe wycieczki")
    .replace(/wyjeździe/gi, "rozpoczęciu przedziału czasowego wycieczki").replace(/wyjazdem/gi, "przedziałem czasowym wycieczki")
    .replace(/wyjazdu/gi, "przedziału czasowego wycieczki").replace(/wyjazd/gi, "przedział czasowy wycieczki")
    .replace(/z chwilą przedziału/g, "z chwilą rozpoczęcia przedziału")
    .replace(/Abfahrtszeiten|Abfahrtszeit|Abfahrtsstunden/gi, "Tour-Zeitfenster")
    .replace(/Abfahrtsfristen/gi, "Fristen für Tour-Zeitfenster").replace(/Abfahrtsdatum/gi, "Datum des Tour-Zeitfensters")
    .replace(/Abfahrtsregeln/gi, "Regeln für Tour-Zeitfenster").replace(/Abfahrten|Abfahrt|Abreise/gi, "Tour-Zeitfenster")
    .replace(/abfahrbereit/gi, "bereit für das Tour-Zeitfenster")
    .replace(/zur Tour-Zeitfenster/g, "für das Tour-Zeitfenster")
    .replace(/bei Tour-Zeitfenster/g, "bei Beginn des Tour-Zeitfensters")
    .replace(/nach Tour-Zeitfenster/g, "nach Beginn des Tour-Zeitfensters")
    .replace(/vor Tour-Zeitfenster/g, "vor dem Tour-Zeitfenster");
}
