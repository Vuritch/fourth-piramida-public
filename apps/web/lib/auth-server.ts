import { invalidInternalApiPayload, readInternalApiJson } from "./internal-api-read";
import "server-only";

import { headers } from "next/headers";

export type ApplicationRole =
  | "PLATFORM_ADMIN"
  | "PARTNER_ADMIN"
  | "PLATFORM_STAFF"
  | "PARTNER_STAFF";
  // Staff share the workspace while custom roles control their capabilities.

export type ApplicationSession = Readonly<{
  user: Readonly<{
    id: string;
    name: string;
    email: string;
    emailVerified: boolean;
    twoFactorEnabled: boolean;
    role: ApplicationRole | null;
    partnerCompanyId: string | null;
  }>;
  session: Readonly<{
    id: string;
    userId: string;
    expiresAt: string;
  }>;
}>;



function isApplicationSession(value: unknown): value is ApplicationSession {
  if (!value || typeof value !== "object") {
    return false;
  }

  const candidate = value as {
    user?: unknown;
    session?: unknown;
  };

  if (
    !candidate.user ||
    typeof candidate.user !== "object" ||
    !candidate.session ||
    typeof candidate.session !== "object"
  ) {
    return false;
  }

  const user = candidate.user as Record<string, unknown>;
  const session = candidate.session as Record<string, unknown>;

  return (
    typeof user["id"] === "string" &&
    typeof user["name"] === "string" &&
    typeof user["email"] === "string" &&
    typeof session["id"] === "string" &&
    typeof session["userId"] === "string"
  );
}

export async function getCurrentSession(): Promise<ApplicationSession | null> {
  const requestHeaders = await headers();
  const cookie = requestHeaders.get("cookie");

  if (!cookie) {
    return null;
  }

  const payload = await readInternalApiJson("session", cookie);

  if (payload === null) {
    return null;
  }

  if (!isApplicationSession(payload)) {
    throw invalidInternalApiPayload("session");
  }

  return payload;
}

export async function platformMfaRequired(): Promise<boolean> {
  const cookie = (await headers()).get("cookie");
  const result = await readInternalApiJson("securityPolicy", cookie ?? "");
  if (!result || typeof result !== "object" || !("data" in result) || !result.data || typeof result.data !== "object" ||
    !("platformMfaRequired" in result.data) || typeof result.data.platformMfaRequired !== "boolean") throw invalidInternalApiPayload("securityPolicy");
  return result.data.platformMfaRequired;
}
