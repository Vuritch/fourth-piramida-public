import { canonicalLanguageCode, isLanguageCode, uiMessageId } from "@fourth-piramida/localization";
import { recoverySources, recoveryTranslator } from "./error-recovery-messages";

const prefix = "fp-recovery-v1:";
export type RecoveryLocale = { locale: string; direction: "LTR" | "RTL"; messages: Record<string, string> };
export function saveRecoveryLocale(storage: Pick<Storage, "setItem">, locale: string, direction: "LTR" | "RTL", t: (source: string) => string) {
  if (!isLanguageCode(locale)) return;
  const messages = Object.fromEntries(recoverySources.map(source => [uiMessageId(source), t(source)]));
  try { storage.setItem(prefix + canonicalLanguageCode(locale), JSON.stringify({ locale, direction, messages })); } catch { /* Recovery works when storage is unavailable. */ }
}
export function loadRecoveryLocale(storage: Pick<Storage, "getItem">, rawLocale: string | null, rawDirection: string | null): RecoveryLocale {
  const locale = rawLocale && isLanguageCode(rawLocale) ? canonicalLanguageCode(rawLocale) : "en";
  let saved: unknown;
  try { saved = JSON.parse(storage.getItem(prefix + locale) ?? "null"); } catch { /* Use the safe dictionary fallback. */ }
  const direction = rawDirection?.toUpperCase() === "RTL" ? "RTL" : rawDirection?.toUpperCase() === "LTR" ? "LTR" : locale.split("-")[0] === "ar" ? "RTL" : "LTR";
  if (saved && typeof saved === "object" && "locale" in saved && saved.locale === locale && "direction" in saved && ["LTR", "RTL"].includes(String(saved.direction)) && "messages" in saved && saved.messages && typeof saved.messages === "object") {
    const entries = Object.entries(saved.messages).filter(([key, value]) => recoverySources.some(source => uiMessageId(source) === key) && typeof value === "string" && value.trim().length > 0 && value.length <= 10000);
    return { locale, direction: saved.direction as "LTR" | "RTL", messages: Object.fromEntries(entries) };
  }
  return { locale, direction, messages: {} };
}
export function recoveryLocaleTranslator(value: RecoveryLocale) {
  return recoveryTranslator(value.locale, source => value.messages[uiMessageId(source)] ?? source);
}
