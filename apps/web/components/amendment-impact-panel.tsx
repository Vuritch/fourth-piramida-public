"use client";

type Requirements = { required: number; uploaded: number; waived: number; outstanding: number;
  slots: { key: string; title: string; code: string; passengerOrdinal: number | null; passengerType: string; fulfilledBy: string }[];
  missing: { key: string; title: string; passengerSlotLabel?: string | null }[] };
type Price = { finalUsdAmount: string; settlementAmount: string; settlementCurrencyCode: string;
  lines: { label: string; choiceId?: string; chargeUnit?: string; quantity: number; amountUsd: string; totalUsd: string; source: string }[] };
export type AmendmentImpact = { extraServiceLabels?: Record<string, string>; bookingId: string; amendmentId: string; bookingVersion: number; checkedAt: string;
  previewToken: string; canApprove: boolean; rows: { key: string; before: string; after: string; difference: string }[];
  blockers: string[]; warnings: string[]; before: { price: Price; requirements: Requirements }; after: { price: Price; requirements: Requirements } };
const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
const textKeys = (value: Record<string, unknown>, keys: string[]) => keys.every((key) => typeof value[key] === "string");
const integer = (value: unknown) => typeof value === "number" && Number.isInteger(value) && value >= 0;
const array = (value: unknown, valid: (item: unknown) => boolean) => Array.isArray(value) && value["every"](valid);
export const amendmentImpactSchema = { safeParse(value: unknown): { success: true; data: AmendmentImpact } | { success: false } {
  const side = (data: unknown) => {
    if (!record(data) || !record(data["price"]) || !record(data["requirements"])) return false;
    const { price, requirements } = data;
    return textKeys(price, ["finalUsdAmount", "settlementAmount", "settlementCurrencyCode"]) &&
      array(price["lines"], (line) => record(line) && textKeys(line, ["label", "amountUsd", "totalUsd", "source"]) && integer(line["quantity"])) &&
      ["required", "uploaded", "waived", "outstanding"].every((key) => integer(requirements[key])) &&
      array(requirements["slots"], (slot) => record(slot) && textKeys(slot, ["key", "title", "code", "passengerType", "fulfilledBy"]) &&
        ["UPLOADED", "WAIVED", "OUTSTANDING"].includes(String(slot["fulfilledBy"])) && (slot["passengerOrdinal"] === null || integer(slot["passengerOrdinal"]))) &&
      array(requirements["missing"], (item) => record(item) && textKeys(item, ["key", "title"]) &&
        (item["passengerSlotLabel"] === undefined || item["passengerSlotLabel"] === null || typeof item["passengerSlotLabel"] === "string"));
  };
  if (!record(value) || !textKeys(value, ["bookingId", "amendmentId", "checkedAt", "previewToken"]) || !integer(value["bookingVersion"]) ||
    !Number.isFinite(Date.parse(String(value["checkedAt"]))) || !/^[a-f0-9]{64}$/.test(String(value["previewToken"])) || typeof value["canApprove"] !== "boolean" ||
    !array(value["rows"], (row) => record(row) && textKeys(row, ["key", "before", "after", "difference"])) || !Array.isArray(value["rows"]) || value["rows"].length < 20 ||
    !array(value["blockers"], (item) => typeof item === "string") || !array(value["warnings"], (item) => typeof item === "string") || !side(value["before"]) || !side(value["after"])) return { success: false };
  if (value["extraServiceLabels"] !== undefined && (!record(value["extraServiceLabels"]) || Object.keys(value["extraServiceLabels"]).length > 200 ||
    !Object.values(value["extraServiceLabels"]).every(label => typeof label === "string"))) return { success: false };
  const keys = new Set(value["rows"].map((row: { key: string }) => row.key));
  if (keys.size !== value["rows"].length || ["product", "adults", "children", "infants", "date", "departure", "start", "end", "timezone", "duration",
    "capacityUnits", "targetCapacity", "dailyCapacity", "language", "scheduledLanguages", "options", "b2bUsd", "settlement", "fx",
    "cancellationPolicy", "collector", "expectedCollection", "requiredDocs", "uploadedDocs", "waivedDocs", "outstandingDocs"].some((key) => !keys.has(key))) return { success: false };
  return { success: true, data: value as AmendmentImpact };
} };

export { AmendmentImpactPanel } from "./amendment-change-summary";
