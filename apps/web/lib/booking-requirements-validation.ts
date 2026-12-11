const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const nullableString = (value: unknown) => value === null || typeof value === "string";
const ordinal = (value: unknown) => value === null || Number.isInteger(value) && Number(value) >= 0;
const date = (value: unknown) => value === null || typeof value === "string" && Number.isFinite(Date.parse(value));
export type RequirementsContext = {
  status: string; missing: { key: string; kind: string; title: string; code: string | null; passengerOrdinal: number | null; passengerSlotLabel?: string | null }[];
  waivers: { id: string; requirementKey: string; reason: string }[]; deadline: string | null; departure: string | null; canEdit: boolean;
  completed: boolean; persistedStatus: string; policySource: "FROZEN" | "LEGACY_FALLBACK" | "LIVE_DRAFT";
  freshness: { status: string; inputRevision: number; evaluatedRevision: number; evaluatedAt: string | null; nextAttemptAt: string | null; attempts: number; errorCode: string | null };
};
export const malformedRequirements = "The service returned invalid requirement details. Reload before continuing.";
export function validateDocumentMutation<T>(value: unknown): T {
  if (!object(value) || typeof value["id"] !== "string" || !Number.isInteger(value["reviewVersion"]) || !["PENDING", "APPROVED", "REJECTED"].includes(String(value["reviewStatus"]))) throw new Error("The service returned invalid document details. Reload before continuing.");
  return value as T;
}
export function validateRequirements(value: unknown): RequirementsContext {
  if (!object(value) || !["PENDING", "NOT_READY", "READY", "READY_WITH_WAIVER"].includes(String(value["status"])) ||
    !["FROZEN", "LEGACY_FALLBACK", "LIVE_DRAFT"].includes(String(value["policySource"])) ||
    !Array.isArray(value["missing"]) || !value["missing"]["every"](item => object(item) && typeof item["key"] === "string" && ["DOCUMENT", "HOTEL_NAME", "ROOM_NUMBER"].includes(String(item["kind"])) && typeof item["title"] === "string" && nullableString(item["code"]) && ordinal(item["passengerOrdinal"])) ||
    !Array.isArray(value["waivers"]) || !value["waivers"]["every"](item => object(item) && typeof item["id"] === "string" && typeof item["requirementKey"] === "string" && typeof item["reason"] === "string") ||
    !date(value["deadline"]) || !date(value["departure"]) || typeof value["canEdit"] !== "boolean" || typeof value["completed"] !== "boolean" ||
    !object(value["freshness"]) || !["CURRENT", "PENDING", "RETRY", "ATTENTION", "UNVERIFIED"].includes(String(value["freshness"]["status"])) ||
    ![value["freshness"]["inputRevision"], value["freshness"]["evaluatedRevision"], value["freshness"]["attempts"]].every(item => Number.isInteger(item) && Number(item) >= 0) ||
    !date(value["freshness"]["evaluatedAt"]) || !date(value["freshness"]["nextAttemptAt"]) || !nullableString(value["freshness"]["errorCode"])) throw new Error(malformedRequirements);
  return value as RequirementsContext;
}
export function validateDocumentRows<T>(value: unknown): T {
  if (!Array.isArray(value) || !value["every"](item => object(item) && typeof item["id"] === "string" && typeof item["originalFileName"] === "string" &&
    typeof item["mimeType"] === "string" && Number.isInteger(item["byteSize"]) && ordinal(item["passengerOrdinal"]) &&
    ["PENDING", "APPROVED", "REJECTED"].includes(String(item["reviewStatus"])) && Number.isInteger(item["reviewVersion"]) &&
    nullableString(item["reviewReason"]) && date(item["reviewedAt"]) && (item["reviewedBy"] === null || object(item["reviewedBy"]) && typeof item["reviewedBy"]["name"] === "string") &&
    object(item["requirement"]) && typeof item["requirement"]["code"] === "string" && typeof item["requirement"]["title"] === "string")) throw new Error("The service returned invalid document details. Reload before continuing.");
  return value as T;
}
export function validateDocumentCheck<T>(value: unknown): T {
  if (!object(value) || !Array.isArray(value["missingRequired"]) || !value["missingRequired"]["every"](item => object(item) && typeof item["code"] === "string" && typeof item["title"] === "string" && ordinal(item["passengerOrdinal"]))) throw new Error(malformedRequirements);
  return value as T;
}
export function validateDocumentContext<T>(value: unknown): T {
  if (!object(value) || typeof value["canEdit"] !== "boolean" || typeof value["confirmed"] !== "boolean" || !Number.isInteger(value["passengerCount"]) || Number(value["passengerCount"]) < 0 ||
    !Array.isArray(value["passengerSlots"]) || !value["passengerSlots"]["every"](item => object(item) && Number.isInteger(item["ordinal"]) && ["ADULT", "CHILD", "INFANT"].includes(String(item["type"])) && typeof item["label"] === "string") ||
    !Array.isArray(value["requirements"]) || !value["requirements"]["every"](item => object(item) && typeof item["code"] === "string" && typeof item["title"] === "string" &&
      ["BOOKING", "PASSENGER"].includes(String(item["scope"])) && typeof item["isRequired"] === "boolean" && typeof item["allowMultiple"] === "boolean" &&
      [item["adultRequirement"], item["childRequirement"], item["infantRequirement"]].every(level => ["REQUIRED", "OPTIONAL", "NOT_REQUIRED"].includes(String(level))) &&
      Array.isArray(item["allowedMimeTypes"]) && item["allowedMimeTypes"]["every"](type => typeof type === "string") && Number.isInteger(item["maxSizeBytes"]) && Number(item["maxSizeBytes"]) > 0)) throw new Error(malformedRequirements);
  return value as T;
}
