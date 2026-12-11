import type { Response } from "express";
import type { RequestSession } from "./authorization.js";

export type MutationContext = Readonly<{ actorId: string; requestId: string | null; reason: string | null }>;
export function mutationContext(response: Response, reason?: string): MutationContext {
  const session = response.locals["authSession"] as RequestSession;
  if (!session) throw new Error("A mutation requires an authenticated actor.");
  return { actorId: session.user.id, requestId: response.locals["requestId"] ?? null, reason: reason?.trim() || null };
}
export class ConcurrentMutationError extends Error {
  constructor() { super("This record changed while you were editing. Reload it and try again."); this.name = "ConcurrentMutationError"; }
}
