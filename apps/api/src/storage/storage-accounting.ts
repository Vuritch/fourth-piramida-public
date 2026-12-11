import { statfs } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { database, databaseSchemaSql } from "../database.js";
import { env } from "../env.js";
import type { BookingDocumentStorage } from "../modules/bookings/booking-document-storage.js";

export type StorageContext = Readonly<{ partnerCompanyId: string | null }>;
export class StorageCapacityError extends Error {
  constructor(message = "Upload storage is full. Contact Admin to review storage usage before trying again.") { super(message); }
}
export class StorageObjectExistsError extends Error {}
export async function diskSpace(root: string) {
  let current = resolve(root);
  for (;;) {
    try { const result = await statfs(current, { bigint: true }); return { freeBytes: Number(result.bavail * result.bsize), totalBytes: Number(result.blocks * result.bsize) }; }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT" || dirname(current) === current) throw error; current = dirname(current); }
  }
}
export async function reserveUpload(namespace: string, storageKey: string, byteSize: number, context?: StorageContext, root?: string) {
  if (root && env.STORAGE_MIN_FREE_BYTES) {
    const disk = await diskSpace(root);
    if (disk.freeBytes - byteSize < env.STORAGE_MIN_FREE_BYTES) throw new StorageCapacityError("The server needs free disk space before accepting more uploads. Contact Admin; existing files remain available.");
  }
  await database.$transaction(async tx => {
    await tx.$executeRawUnsafe("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", `${databaseSchemaSql}:storage-quota`);
    const all = await tx.storedUpload.aggregate({ _count: true, _sum: { byteSize: true } });
    if (env.STORAGE_MAX_BYTES && Number(all._sum.byteSize ?? 0n) + byteSize > env.STORAGE_MAX_BYTES || env.STORAGE_MAX_FILES && all._count + 1 > env.STORAGE_MAX_FILES) throw new StorageCapacityError();
    if (context?.partnerCompanyId) {
      const own = await tx.storedUpload.aggregate({ where: { partnerCompanyId: context.partnerCompanyId }, _count: true, _sum: { byteSize: true } });
      if (env.STORAGE_COMPANY_MAX_BYTES && Number(own._sum.byteSize ?? 0n) + byteSize > env.STORAGE_COMPANY_MAX_BYTES || env.STORAGE_COMPANY_MAX_FILES && own._count + 1 > env.STORAGE_COMPANY_MAX_FILES) throw new StorageCapacityError("Your company has reached its upload storage limit. Contact Admin before uploading more files.");
    }
    await tx.storedUpload.create({ data: { namespace, storageKey, byteSize, partnerCompanyId: context?.partnerCompanyId ?? null } });
  });
}
/** Failed removals retain accounting, so a later cleanup can safely retry. */
export type StorageTransaction = Omit<typeof database, "$connect" | "$disconnect" | "$on" | "$transaction" | "$extends">;
export async function withStorageDeletion<T>(work: (tx: StorageTransaction) => Promise<T>): Promise<T> {
  return database.$transaction(async tx => {
    return work(tx);
  }, { timeout: 120000, maxWait: 5000 });
}
export function accountStorage(storage: BookingDocumentStorage, namespace: string, root?: string, overhead = 0): BookingDocumentStorage {
  const remove = (key: string, purge: boolean) => withStorageDeletion(async tx => {
    if (purge && storage.purge) await storage.purge(key); else await storage.remove(key);
    await tx.storedUpload.deleteMany({ where: { namespace, storageKey: key } });
  });
  return {
    async put(key, bytes, context) {
      await reserveUpload(namespace, key, bytes.length + overhead, context, root);
      let written = false;
      try {
        await storage.put(key, bytes, context);
        written = true;
        await database.storedUpload.update({ where: { namespace_storageKey: { namespace, storageKey: key } }, data: { state: "STORED" } });
      } catch (error) {
        // Ambiguous failures may leave an object. Never delete an existing object
        // after a failed no-overwrite write; maintenance recovers abandoned writes.
        if (written) await remove(key, true).catch(() => {});
        else if (error instanceof StorageObjectExistsError || (error as NodeJS.ErrnoException).code === "EEXIST")
          await database.storedUpload.deleteMany({ where: { namespace, storageKey: key } });
        throw error;
      }
    },
    get: key => storage.get(key),
    ...(storage.assertAvailable ? { assertAvailable: storage.assertAvailable.bind(storage) } : {}),
    remove: key => remove(key, false), purge: key => remove(key, true),
  };
}
export async function storageSummary() {
  const [families, companies, total] = await Promise.all([
    database.storedUpload.groupBy({ by: ["namespace"], _count: true, _sum: { byteSize: true } }),
    database.storedUpload.groupBy({ by: ["partnerCompanyId"], where: { partnerCompanyId: { not: null } }, _count: true, _sum: { byteSize: true }, orderBy: { _sum: { byteSize: "desc" } }, take: 100 }),
    database.storedUpload.aggregate({ _count: true, _sum: { byteSize: true } }),
  ]);
  const ids = companies.flatMap(c => c.partnerCompanyId ? [c.partnerCompanyId] : []);
  const names = await database.partnerCompany.findMany({ where: { id: { in: ids } }, select: { id: true, legalName: true, displayName: true } });
  const root = env.DOCUMENT_STORAGE_DRIVER === "filesystem" ? env.DOCUMENT_PRIVATE_DIR! : env.DOCUMENT_LOCAL_DIR ?? ".local/documents";
  const disk = env.DOCUMENT_STORAGE_DRIVER === "s3" ? null : await diskSpace(root);
  const usedBytes = Number(total._sum.byteSize ?? 0n), maxBytes = env.STORAGE_MAX_BYTES;
  const warning = Boolean(maxBytes && usedBytes >= maxBytes * 0.8 || env.STORAGE_MAX_FILES && total._count >= env.STORAGE_MAX_FILES * 0.8 || disk && env.STORAGE_MIN_FREE_BYTES && disk.freeBytes < env.STORAGE_MIN_FREE_BYTES * 2);
  return { driver: env.DOCUMENT_STORAGE_DRIVER, encryptedFiles: env.DOCUMENT_STORAGE_DRIVER === "filesystem", usedBytes, files: total._count, warning, disk,
    limits: { maxBytes, companyMaxBytes: env.STORAGE_COMPANY_MAX_BYTES, maxFiles: env.STORAGE_MAX_FILES, companyMaxFiles: env.STORAGE_COMPANY_MAX_FILES, minFreeBytes: env.STORAGE_MIN_FREE_BYTES },
    families: families.map(r => ({ namespace: r.namespace, files: r._count, usedBytes: Number(r._sum.byteSize ?? 0n) })),
    companies: companies.map(r => ({ id: r.partnerCompanyId!, name: names.find(n => n.id === r.partnerCompanyId)?.displayName || names.find(n => n.id === r.partnerCompanyId)?.legalName || r.partnerCompanyId!, files: r._count, usedBytes: Number(r._sum.byteSize ?? 0n) })),
    draftRetentionDays: env.ABANDONED_DRAFT_RETENTION_DAYS, checkedAt: new Date().toISOString() };
}
