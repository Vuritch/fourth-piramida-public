import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { database } from "../../database.js";
import { auditValues } from "./audit-values.js";

export type AuditActor = { actorId: string; requestId: string | null; name: string | null; role: string | null };
export const auditActorContext = new AsyncLocalStorage<AuditActor>();
export function auditEntityId(key: string) {
  const hex = createHash("sha256").update(`fourth-piramida:audit:${key}`).digest("hex");
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-5${hex.slice(13,16)}-a${hex.slice(17,20)}-${hex.slice(20,32)}`;
}
export async function recordAudit(tx: Pick<typeof database, "administrativeAuditEvent">, input: {
  category: string; entityType: string; entityId: string; action: string; actorId?: string | undefined;
  partnerCompanyId?: string | null | undefined; before?: unknown; after?: unknown; reason?: string | null | undefined;
  context?: Record<string, unknown> | undefined;
}) {
  const actor = auditActorContext.getStore(), before = auditValues(input.before), after = auditValues(input.after);
  // No-op saves do not claim a business change. Creates and note-only events remain recordable.
  if (before && JSON.stringify(before) === JSON.stringify(after) && !input.reason) return null;
  return tx.administrativeAuditEvent.create({ data: {
    actorId: input.actorId ?? actor?.actorId ?? null, requestId: actor?.requestId ?? null,
    partnerCompanyId: input.partnerCompanyId ?? null, category: input.category,
    entityType: input.entityType, entityId: input.entityId, action: input.action,
    detail: JSON.stringify({ version: 1, before, after, reason: input.reason ?? null,
      context: auditValues(input.context), actor: actor ? { name: actor.name, role: actor.role } : null }),
  } });
}

/** Standalone configuration writes and their evidence commit or roll back together. */
export async function auditConfigWrite<T>(meta:{category:string;entityType:string;action:string;table:string},
  operation:(tx:Omit<typeof database,"$connect"|"$disconnect"|"$on"|"$transaction"|"$extends">)=>Promise<{before:unknown;after:unknown;result:T;entityId:string}>) {
  return database.$transaction(async tx=>{const event=await operation(tx);await recordAudit(tx,{...meta,entityId:event.entityId,before:event.before,after:event.after});return event.result;},{isolationLevel:"Serializable"});
}
