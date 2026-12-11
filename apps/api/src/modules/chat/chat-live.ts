import { hasPermission, type AccessContext } from "@fourth-piramida/access";
import { requestAccess } from "../../access-context.js";
import { resolveAccesses, assertActive } from "../access/access.service.js";

export const chatChannel = "fourth_piramida_chat";
export type ChatLiveHint = { kind: "message" | "read" | "presence" };
const listeners = new Map<string, Set<(hint: ChatLiveHint) => void>>();
export function chatAllowed(access: AccessContext | null | undefined): access is AccessContext {
  if (!access || !hasPermission(access, "chat.view") || !access.owner && access.bookingScope !== "ALL") return false;
  try { assertActive(access); return true; } catch { return false; }
}
export function subscribeChat(userId: string, callback: (hint: ChatLiveHint) => void) {
  const callbacks = listeners.get(userId) ?? new Set(); callbacks.add(callback); listeners.set(userId, callbacks);
  return () => { callbacks.delete(callback); if (!callbacks.size) listeners.delete(userId); };
}
/** Payloads are invalidation hints only. Re-authorize every recipient outside the originating request context. */
export async function dispatchChatHint(raw: string | undefined, schema: string) {
  let hint: { schema?: string; companyId?: string | null; kind?: string };
  try { hint = JSON.parse(raw ?? ""); } catch { return; }
  if (hint.schema !== schema || !(hint.companyId === null || typeof hint.companyId === "string")) return;
  const kind = hint.kind === "presence" || hint.kind === "read" ? hint.kind : "message";
  await requestAccess.exit(async () => {
    const accesses = await resolveAccesses([...listeners.keys()]);
    for (const [userId, access] of accesses) {
      if (!chatAllowed(access) || access.workspace === "PARTNER" && hint.companyId !== null && access.partnerCompanyId !== hint.companyId) continue;
      for (const callback of listeners.get(userId) ?? []) callback({ kind });
    }
  });
}
