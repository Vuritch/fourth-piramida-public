import "server-only";
import { headers } from "next/headers";
import type { AccessContext } from "@fourth-piramida/access";
import { readInternalApiJson, invalidInternalApiPayload } from "./internal-api-read";

export async function getCurrentAccess(): Promise<AccessContext> {
  const cookie = (await headers()).get("cookie") ?? "";
  const result = await readInternalApiJson("accessContext", cookie) as { data?: AccessContext } | null;
  if (!result?.data || typeof result.data.owner !== "boolean" || !Array.isArray(result.data.permissions) || typeof result.data.userId !== "string") throw invalidInternalApiPayload("accessContext");
  return result.data;
}
