import "server-only";
import { headers } from "next/headers";
import { getInternalApiUrl } from "./internal-api-url";

/** Use the same access-gated API as the client. Keep the browser fallback for slow or failed reads. */
export async function readWorkspaceInitialData<T>(path: string): Promise<T | null> {
  const cookie = (await headers()).get("cookie");
  if (!cookie) return null;
  try {
    const response = await fetch(new URL(path, getInternalApiUrl()), {
      headers: { cookie }, cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(1200),
    });
    if (!response.ok) return null;
    const payload = await response.json() as { data?: T };
    return payload.data ?? null;
  } catch {
    return null;
  }
}
