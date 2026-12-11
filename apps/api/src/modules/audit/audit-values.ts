import { travelerChangeValues } from "../bookings/booking-traveler-change-values.js";

export function auditObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
const privateKey = /password|secret|token|otp|passport|identity|storage|receiptStorage|originalFile|mimeType|byteSize|encryption|nationalId|birthDate|dateOfBirth|session/i;
/** Audit business values, never authentication credentials or private document payloads. */
export function auditValues(value: unknown, depth = 0): Record<string, unknown> | null {
  if (depth > 8) return null;
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(auditObject(value))) {
    if (privateKey.test(key) && !["birthDateMode","identityNumberMode","identityExpiryMode"].includes(key) || ["createdAt", "updatedAt", "created_at", "updated_at"].includes(key)) continue;
    if (key === "passengers" && Array.isArray(item)) { Object.assign(result, travelerChangeValues(item, auditObject(value))); continue; }
    if (item === null || typeof item === "string" || typeof item === "boolean" || typeof item === "number" && Number.isFinite(item)) result[key] = item;
    else if (item instanceof Date) result[key] = item.toISOString();
    else if (Array.isArray(item)) result[key] = item.map(entry => typeof entry === "object" && entry !== null ? auditValues(entry, depth + 1) : entry);
    else if (item && typeof item === "object" && "toFixed" in item && typeof item.toFixed === "function") result[key] = String(item);
    else if (item && typeof item === "object") result[key] = auditValues(item, depth + 1);
  }
  return Object.keys(result).length ? result : null;
}
export function parseAuditDetail(detail: string | null) {
  try { return auditObject(JSON.parse(detail ?? "null")); } catch { return {}; }
}
