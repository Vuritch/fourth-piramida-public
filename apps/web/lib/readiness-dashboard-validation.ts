type Freshness = { status: "CURRENT" | "PENDING" | "RETRY" | "ATTENTION" | "UNVERIFIED"; evaluatedAt: string | null; inputRevision: number; evaluatedRevision: number; nextAttemptAt: string | null; attempts: number; errorCode: string | null };
export type DashboardRow = { id: string; reference: string | null; product: { id: string | null; name: string | null }; partner: { id: string; name: string };
  serviceDate: string | null; departureLocalTime: string | null; departure: string | null; serviceEnd: string | null; timeZone: string | null;
  status: string | null; persistedStatus: string; completed: boolean; freshness: Freshness;
  missing: { key: string; kind: string; title: string; code: string | null; passengerOrdinal: number | null; passengerSlotLabel?: string | null }[];
  waiverKeys: string[]; deadline: string | null; urgency: string; evidenceIssue: string | null };
export type DashboardData = { items: DashboardRow[]; total: number; nextCursor: string | null; asOf: string; pageSize: number; inspected: number;
  metrics: Record<"today" | "tomorrow" | "ready" | "followUp" | "overdue" | "pending" | "retryAttention" | "completedMissing", number>;
  diagnostics: Record<"missingFrozenPolicy" | "invalidFrozenPolicy" | "missingFrozenTiming", number> };
const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
const count = (value: unknown) => typeof value === "number" && Number.isInteger(value) && value >= 0;
const text = (value: unknown) => value === null || typeof value === "string";
const date = (value: unknown) => value === null || typeof value === "string" && /^\d{4}-\d\d-\d\dT/.test(value) && Number.isFinite(Date.parse(value));
const uuid = (value: unknown) => typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
export function validateReadinessDashboard(value: unknown): DashboardData {
  const row = (item: unknown) => {
    if (!record(item) || !record(item["product"]) || !record(item["partner"]) || !record(item["freshness"])) return false;
    const product = item["product"], partner = item["partner"], freshness = item["freshness"];
    return uuid(item["id"]) && text(item["reference"]) && (product["id"] === null || uuid(product["id"])) && text(product["name"]) && uuid(partner["id"]) && typeof partner["name"] === "string" &&
      ["serviceDate", "departureLocalTime", "timeZone"].every(key => text(item[key])) && ["departure", "serviceEnd", "deadline"].every(key => date(item[key])) &&
      (item["status"] === null || ["PENDING", "READY", "READY_WITH_WAIVER", "NOT_READY"].includes(String(item["status"]))) && typeof item["persistedStatus"] === "string" && typeof item["completed"] === "boolean" &&
      ["CURRENT", "PENDING", "RETRY", "ATTENTION", "UNVERIFIED"].includes(String(freshness["status"])) && ["inputRevision", "evaluatedRevision", "attempts"].every(key => count(freshness[key])) && date(freshness["evaluatedAt"]) && date(freshness["nextAttemptAt"]) && text(freshness["errorCode"]) &&
      Array.isArray(item["waiverKeys"]) && item["waiverKeys"].every(key => typeof key === "string") &&
      Array.isArray(item["missing"]) && item["missing"].every(missing => record(missing) && typeof missing["key"] === "string" && typeof missing["title"] === "string" && ["DOCUMENT", "ROOM_NUMBER", "HOTEL_NAME"].includes(String(missing["kind"])) && text(missing["code"]) && (missing["passengerOrdinal"] === null || count(missing["passengerOrdinal"])) && (missing["passengerSlotLabel"] === undefined || text(missing["passengerSlotLabel"]))) &&
      ["EVIDENCE_REVIEW", "COMPLETED", "DEPARTURE_PASSED", "DEADLINE_PASSED", "NEAR_DEADLINE", "WITHIN_WINDOW"].includes(String(item["urgency"])) && (item["evidenceIssue"] === null || ["INVALID_FROZEN_POLICY", "MISSING_FROZEN_POLICY", "MISSING_FROZEN_TIMING"].includes(String(item["evidenceIssue"])));
  };
  if (!record(value) || !Array.isArray(value["items"]) || value["items"].length > 100 || !value["items"].every(row) || new Set(value["items"].map(item => item.id)).size !== value["items"].length ||
    !["total", "pageSize", "inspected"].every(key => count(value[key])) || value["asOf"] === null || !date(value["asOf"]) || !(value["nextCursor"] === null || typeof value["nextCursor"] === "string" && value["nextCursor"].length > 0) ||
    !record(value["metrics"]) || !["today", "tomorrow", "ready", "followUp", "overdue", "pending", "retryAttention", "completedMissing"].every(key => count((value["metrics"] as Record<string, unknown>)[key])) ||
    !record(value["diagnostics"]) || !["missingFrozenPolicy", "invalidFrozenPolicy", "missingFrozenTiming"].every(key => count((value["diagnostics"] as Record<string, unknown>)[key])))
    throw new Error("The service returned invalid readiness results. Retry before continuing.");
  return value as unknown as DashboardData;
}
