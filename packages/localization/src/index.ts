import { platformDictionary } from "./dictionaries/index.js";
import { financeDefaults } from "./finance-copy.js";
import { chatDefaults } from "./chat-copy.js";
import { storageDefaults } from "./storage-copy.js";
import { bookingDetailsDefaults } from "./booking-details-copy.js";
import { authErrorDefaults } from "./auth-error-defaults.js";
import { extraServiceDefaults } from "./extra-service-copy.js";
import { readinessDefaults } from "./readiness-copy.js";
import { delivery4Defaults } from "./delivery4-copy.js";
import { walletDefaults } from "./wallet-copy.js";

export { platformDictionary, arPlatformCopy, dePlatformCopy, plPlatformCopy } from "./dictionaries/index.js";
export { financeArabicCopy, financeDefaults } from "./finance-copy.js";
export { chatArabicCopy, chatDefaults } from "./chat-copy.js";
export { storageArabicCopy, storageDefaults } from "./storage-copy.js";
export { bookingDetailsCopy, bookingDetailsDefaults } from "./booking-details-copy.js";
export { authErrorDefaults } from "./auth-error-defaults.js";
export { extraServiceCopy, extraServiceDefaults } from "./extra-service-copy.js";
export { readinessCopy, readinessDefaults } from "./readiness-copy.js";
export { delivery4Copy, delivery4Defaults } from "./delivery4-copy.js";
export { walletCopy, walletDefaults } from "./wallet-copy.js";
import { canonicalTourTimeSlotSource, legacyTourTimeSlotSources, normalizeTourTimeSlotTranslation } from "./tour-time-slot.js";
export { canonicalTourTimeSlotSource, legacyTourTimeSlotSources, normalizeTourTimeSlotTranslation, tourTimeSlotAliases } from "./tour-time-slot.js";
export const maxLanguageCodeLength = 64;
export const languageCodePattern = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/;

export function isLanguageCode(code: string): boolean {
  if (code.length > maxLanguageCodeLength || !languageCodePattern.test(code)) return false;
  try {
    return new Intl.Locale(code).toString().length <= maxLanguageCodeLength;
  } catch {
    return false;
  }
}

export function canonicalLanguageCode(code: string): string {
  if (!isLanguageCode(code)) throw new RangeError("Unsupported language code.");
  return new Intl.Locale(code).toString();
}

export function localeCandidates(code: string): string[] {
  if (!isLanguageCode(code)) return [];
  const locale = new Intl.Locale(code);
  const candidates = new Set([locale.toString(), locale.baseName]);
  let base = locale.baseName;
  while (base.includes("-")) {
    base = base.slice(0, base.lastIndexOf("-"));
    candidates.add(base);
  }
  return [...candidates];
}

/** Stable source-based ID for interface copy. Normalize only whitespace, so punctuation stays meaningful. */
export function normalizeUiSource(source: string): string {
  return source.replace(/\s+/g, " ").trim();
}

const sourceIds = new Map<string, string>();
const sourceEncoder = new TextEncoder();
export function uiMessageId(source: string): string {
  const normalized = normalizeUiSource(source);
  const cached = sourceIds.get(normalized);
  if (cached) return cached;
  let hash = 0xcbf29ce484222325n;
  for (const byte of sourceEncoder.encode(normalized)) {
    hash ^= BigInt(byte);
    hash = BigInt.asUintN(64, hash * 0x100000001b3n);
  }
  const id = `ui.${hash.toString(16).padStart(16, "0")}`;
  if (normalized.length <= 256) {
    if (sourceIds.size >= 2048) sourceIds.delete(sourceIds.keys().next().value!);
    sourceIds.set(normalized, id);
  }
  return id;
}

export function businessMessageId(scope: string, source: string): string {
  return `business.${scope}.${uiMessageId(source).slice(3)}`;
}

export type UiCatalogEntry = Readonly<{ id: string; source: string; locations: readonly string[] }>;

export type UiTemplate = Readonly<{ source: string; translation: string }>;

function interpolate(value: string, values?: Readonly<Record<string, string | number>>, numbers?: Intl.NumberFormat): string {
  return value.replace(/\{([A-Za-z][\w]*)\}/g, (match, name: string) =>
    values && Object.hasOwn(values, name) ? (typeof values[name] === "number" && numbers ? numbers.format(values[name]) : String(values[name])) : match);
}

/** Resolve explicit UI text and server messages containing variable business values. */
export function createUiTranslator(messages: Readonly<Record<string, string>>, templates: readonly UiTemplate[] = [], locale?: string) {
  const numbers = locale && isLanguageCode(locale) ? new Intl.NumberFormat(locale, { maximumFractionDigits: 20 }) : undefined;
  const patterns = templates.map(({ source, translation }) => {
    if (canonicalTourTimeSlotSource(source) !== source || legacyTourTimeSlotSources(source).length) {
      translation = normalizeTourTimeSlotTranslation(translation);
    }
    const names: string[] = [];
    const parts = normalizeUiSource(source).split(/(\{[A-Za-z][\w]*\})/g);
    const pattern = parts.map((part) => {
      if (/^\{[A-Za-z][\w]*\}$/.test(part)) { names.push(part.slice(1, -1)); return "([\\s\\S]*?)"; }
      return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }).join("");
    return { names, translation, expression: new RegExp(`^${pattern}$`), weight: source.replace(/\{[^}]*\}/g, "").length };
  }).filter((item) => item.names.length && item.weight > 0).sort((a, b) => b.weight - a.weight);
  const resolved = new Map<string, string>();
  function remember(source: string, result: string): string {
    if (source.length <= 256) {
      if (resolved.size >= 2048) resolved.delete(resolved.keys().next().value!);
      resolved.set(source, result);
    }
    return result;
  }
  return (source: string, values?: Readonly<Record<string, string | number>>): string => {
    const clean = canonicalTourTimeSlotSource(source.replace(/^Error:\s*/, ""));
    if (!values && resolved.has(clean)) return resolved.get(clean)!;
    const aliases = legacyTourTimeSlotSources(clean);
    const direct = messages[uiMessageId(clean)] ?? aliases.map(legacy => messages[uiMessageId(legacy)]).find(Boolean);
    if (direct) {
      const copy = aliases.length ? normalizeTourTimeSlotTranslation(direct) : direct;
      return values ? interpolate(copy, values, numbers) : remember(clean, interpolate(copy));
    }
    if (!values && clean.length <= 10000) {
      const normalized = normalizeUiSource(clean);
      for (const template of patterns) {
        const match = template.expression.exec(normalized);
        if (match) return remember(clean, interpolate(template.translation, Object.fromEntries(template.names.map((name, index) => {
          const value = match[index + 1] ?? "";
          return [name, messages[uiMessageId(value)] || value];
        }))));
      }
    }
    return values ? interpolate(clean, values, numbers) : remember(clean, interpolate(clean));
  };
}

/** Merge built-in dictionary layers for a locale, keyed by UI message ID. */
export function builtInMessages(locale: string, allowedIds?: ReadonlySet<string>): Record<string, string> {
  const messages: Record<string, string> = {};
  for (const code of localeCandidates(locale).reverse()) {
    for (const dictionary of [platformDictionary, extraServiceDefaults, readinessDefaults, delivery4Defaults, bookingDetailsDefaults,
      authErrorDefaults, walletDefaults, financeDefaults, chatDefaults, storageDefaults]) {
      for (const [source, value] of Object.entries(dictionary(code))) {
        const id = uiMessageId(source);
        if (!allowedIds || allowedIds.has(id)) messages[id] = value;
      }
    }
  }
  return messages;
}

const intentionalSourceTerms = new Set([
  "Admin", "auto", "Bank", "Booking", "Browser", "Cairo", "Code", "Cutoff", "DocumentSans", "Documents", "Email",
  "A", "P", "Euro", "Euro (€)", "Extra", "Extras", "Fourth Piramida", "Gmail", "Halal", "Hotel", "Hurghada", "ID:",
  "InstaPay", "Luxor", "Max", "Media", "Min", "Minute", "Multi", "NaN", "Name", "Normal", "Noto Sans",
  "Noto Sans Arabic", "Online", "Optional", "Partner", "Partner USD", "Pax", "Person", "Prepaid", "Private",
  "Ref", "Ref:", "Ref: {reference}", "Route", "Single", "Smileys", "South Bay Resort", "Standard", "Status",
  "Status:", "Status: {status}", "Stripe", "System", "Team", "Text", "Time", "Tour", "Upgrade", "Vegan",
  "Version", "Wallet", "Wallets", "WebP", "Website", "Website:", "WhatsApp", "WhatsApp:", "optional", "s", "v",
  "(Global)", "(Optional)", "(Partner)", "1 USD =", "1e3", "🇪🇺 EUR — Euro (€)", "Hotel: {before} → {after}",
  "{traveler} · Name", "POST method requires deferSessionRefresh to be enabled in session config",
]);

/** Distinguish codes, URLs, schema tokens, and universal brands/loanwords from untranslated prose. */
export function isIntentionalSourceMatch(source: string): boolean {
  const trimmed = normalizeUiSource(source);
  if (intentionalSourceTerms.has(trimmed)) return true;
  const withoutPlaceholders = trimmed.replace(/\{[A-Za-z][\w]*\}/g, "").trim();
  if (!/[\p{L}]/u.test(withoutPlaceholders)) return true;
  if (/^https?:\/\/\S+$/i.test(trimmed) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return true;
  if (/^(?:[A-Z][A-Z0-9]+(?:[\s_/&,.:+-]*[A-Z0-9]+)*|BK:|ESC|UTC|FX|QR|IBAN|OTP|MFA|API|CSV|JSON|PDF|PNG|JPEG|WebP|AVIF)(?:\s*[-:,/]\s*[A-Za-z0-9./+-]+)*$/.test(trimmed)) return true;
  if (/^(?:FP-2026-[.\d]+|[a-z]+(?:_[a-z0-9]+)+|[a-z][A-Za-z0-9]*[A-Z][A-Za-z0-9]*|[A-Z][a-z]+(?:[A-Z][A-Za-z0-9]*)+)$/.test(trimmed)) return true;
  const residual = withoutPlaceholders.replace(/\b(?:USD|EUR|EGP|GBP|KB|MB|GB|min|rate|unit|currency|size|amount|age|count|quantity)\b/g, "").replace(/[^\p{L}]/gu, "");
  if (!residual) return true;
  if (/^(?:JPEG|PNG|WebP|AVIF)(?:,\s*(?:JPEG|PNG|WebP|AVIF))+$/.test(trimmed)) return true;
  return false;
}
