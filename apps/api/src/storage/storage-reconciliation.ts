import { opendir } from "node:fs/promises";
import { resolve } from "node:path";
import { database } from "../database.js";
import { env } from "../env.js";
import { storageNamespaces, validStorageKey } from "./storage-maintenance.js";

const limit = 10000;

async function localKeys(directory: string, namespace: (typeof storageNamespaces)[number]) {
  const keys = new Set<string>();
  let entries;
  try { entries = await opendir(directory); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return keys; throw error; }
  for await (const entry of entries) {
    if (entry.isFile() && validStorageKey(namespace, entry.name)) keys.add(entry.name);
    if (keys.size > limit) break;
  }
  return keys;
}

export async function reconcileLocalStorage() {
  const encrypted = env.DOCUMENT_STORAGE_DRIVER === "filesystem";
  const documentRoot = encrypted ? env.DOCUMENT_PRIVATE_DIR! : env.DOCUMENT_LOCAL_DIR ?? ".local/documents";
  const scan = { take: limit + 1, orderBy: { storageKey: "asc" } } as const;
  const [bookings, receipts, disputes, chat, photos, intents] = await Promise.all([
    database.bookingDocument.findMany({ ...scan, select: { storageKey: true, purgedAt: true } }),
    database.financeReceipt.findMany({ ...scan, select: { storageKey: true, purgedAt: true } }),
    database.disputeAttachment.findMany({ ...scan, select: { storageKey: true } }),
    database.chatAttachment.findMany({ ...scan, select: { storageKey: true } }),
    database.productImageUpload.findMany({ take: limit + 1, orderBy: { fileName: "asc" }, select: { fileName: true } }),
    database.bookingDocumentUploadIntent.findMany({ ...scan, select: { storageKey: true } }),
  ]);
  const records = {
    "booking-documents": bookings,
    "finance-receipts": receipts,
    "dispute-attachments": disputes,
    "chat-attachments": chat,
    "product-images": photos.map(photo => ({ storageKey: photo.fileName })),
  };
  const staged = new Set(intents.map(intent => intent.storageKey));
  const families = await Promise.all(storageNamespaces.map(async namespace => {
    if (env.DOCUMENT_STORAGE_DRIVER === "s3" && namespace !== "product-images") {
      const pending = await database.storedUpload.count({ where: { namespace, state: "PENDING_RM" } });
      return { namespace, pending, status: "REMOTE" as const };
    }
    const directory = namespace === "product-images" ? resolve(env.PRODUCT_IMAGE_DIRECTORY ?? ".local/product-images")
      : resolve(documentRoot, !encrypted && namespace === "booking-documents" ? "" : namespace);
    const [keys, metered] = await Promise.all([
      localKeys(directory, namespace),
      database.storedUpload.findMany({ ...scan, where: { namespace }, select: { storageKey: true, state: true } }),
    ]);
    const rows: { storageKey: string; purgedAt?: Date | null }[] = records[namespace];
    if (keys.size > limit || rows.length > limit || metered.length > limit || (namespace === "booking-documents" && intents.length > limit)) {
      return { namespace, status: "LIMIT" as const };
    }
    const expected = rows.filter(row => !row.purgedAt);
    const known = new Set([...expected.map(row => row.storageKey), ...metered.map(row => row.storageKey)]);
    const untracked = [...keys].filter(key => !known.has(key) && !(namespace === "booking-documents" && staged.has(key))).length;
    return { namespace, status: "COMPLETE" as const, files: keys.size, untracked, missing: expected.filter(row => !keys.has(row.storageKey)).length,
      pending: metered.filter(row => row.state === "PENDING_RM").length };
  }));
  return { families, checkedAt: new Date().toISOString() };
}
