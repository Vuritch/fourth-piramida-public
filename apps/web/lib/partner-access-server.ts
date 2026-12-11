import "server-only";
import { cache } from "react";
import { InternalApiReadError, invalidInternalApiPayload, readInternalApiJson } from "./internal-api-read";
import { cookies } from "next/headers";

export type PartnerAccessState = Readonly<{
  partnerCompanyId: string;
  legalName: string;
  displayName: string | null;
  status:
    | "DRAFT"
    | "PENDING_REVIEW"
    | "CHANGES_REQUESTED"
    | "ACTIVE"
    | "SUSPENDED"
    | "REJECTED"
    | "ARCHIVED";
  workspaceAllowed: boolean;
  operationalAllowed: boolean;
  restriction:
    | "SUSPENDED"
    | "REJECTED"
    | "ARCHIVED"
    | "NOT_ACTIVE"
    | null;
}>;

function isPartnerAccessState(value: unknown): value is PartnerAccessState {
  if (!value || typeof value !== "object") return false;
  const state = value as Record<string, unknown>;
  return typeof state["partnerCompanyId"] === "string" && typeof state["legalName"] === "string" &&
    (state["displayName"] === null || typeof state["displayName"] === "string") &&
    typeof state["status"] === "string" && ["DRAFT", "PENDING_REVIEW", "CHANGES_REQUESTED", "ACTIVE", "SUSPENDED", "REJECTED", "ARCHIVED"].includes(state["status"]) &&
    typeof state["workspaceAllowed"] === "boolean" && typeof state["operationalAllowed"] === "boolean" &&
    (state["restriction"] === null || typeof state["restriction"] === "string" && ["SUSPENDED", "REJECTED", "ARCHIVED", "NOT_ACTIVE"].includes(state["restriction"]));
}
export const getPartnerAccessState = cache(async (): Promise<PartnerAccessState | null> => {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map(({ name, value }) => `${name}=${value}`)
    .join("; ");

  let payload: unknown;
  try {
    payload = await readInternalApiJson("partnerAccess", cookieHeader);
  } catch (cause) {
    if (cause instanceof InternalApiReadError && cause.status === 401) return null;
    throw cause;
  }
  if (!payload || typeof payload !== "object" || !("data" in payload) || !isPartnerAccessState(payload.data)) throw invalidInternalApiPayload("partnerAccess");
  return payload.data;
});
