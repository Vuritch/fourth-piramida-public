import { randomUUID } from "node:crypto";
import { database } from "./database.js";

const ttlMs = 45000;
/** Short, renewable leases keep per-user concurrency limits shared and recover after a crash. */
export async function acquireRuntimeLease(namespace: string, ownerKey: string, max: number) {
  return database.$transaction(async tx => {
    await tx.$executeRawUnsafe("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", `runtime-lease:${namespace}:${ownerKey}`);
    const now = new Date();
    await tx.runtimeLease.deleteMany({ where: { namespace, ownerKey, expiresAt: { lte: now } } });
    if (await tx.runtimeLease.count({ where: { namespace, ownerKey } }) >= max) return null;
    return tx.runtimeLease.create({ data: { id: randomUUID(), namespace, ownerKey, expiresAt: new Date(now.getTime() + ttlMs) }, select: { id: true } });
  });
}
export async function renewRuntimeLease(id: string) {
  const now = new Date();
  return (await database.runtimeLease.updateMany({ where: { id, expiresAt: { gt: now } }, data: { expiresAt: new Date(now.getTime() + ttlMs) } })).count === 1;
}
export async function releaseRuntimeLease(id: string) {
  await database.runtimeLease.deleteMany({ where: { id } });
}
