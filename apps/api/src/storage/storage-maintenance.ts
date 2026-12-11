import { database, databaseSchemaSql } from "../database.js";
import { createBookingDocumentStorage, createFinanceReceiptStorage, createDisputeAttachmentStorage, createChatAttachmentStorage } from "../modules/bookings/booking-document-storage.js";
import { productPhotoStorage } from "../modules/catalog/product-image-storage.js";
import { storageSummary, type StorageTransaction } from "./storage-accounting.js";
import { env } from "../env.js";
import { EncryptedFileStore } from "./encrypted-files.js";
import { cleanupBudget } from "./cleanup-budget.js";

export const storageNamespaces = ["booking-documents", "finance-receipts", "dispute-attachments", "chat-attachments", "product-images"] as const;
type StorageNamespace = (typeof storageNamespaces)[number];

export function validStorageKey(namespace: StorageNamespace, key: string) {
  return namespace === "product-images" ? /^fp_[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.webp$/.test(key) : /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.blob$/.test(key);
}

async function isReferenced(tx: StorageTransaction, namespace: StorageNamespace, storageKey: string) {
  switch (namespace) {
    case "booking-documents":
      return Boolean(await tx.bookingDocument.findFirst({ where: { storageKey, purgedAt: null }, select: { id: true } })
        || await tx.bookingDocumentUploadIntent.findUnique({ where: { storageKey }, select: { storageKey: true } }));
    case "finance-receipts":
      return Boolean(await tx.financeReceipt.findFirst({ where: { storageKey, purgedAt: null }, select: { id: true } }));
    case "dispute-attachments":
      return Boolean(await tx.disputeAttachment.findUnique({ where: { storageKey }, select: { id: true } }));
    case "chat-attachments":
      return Boolean(await tx.chatAttachment.findUnique({ where: { storageKey }, select: { id: true } }));
    case "product-images":
      return Boolean(await tx.productImageUpload.findUnique({ where: { fileName: storageKey }, select: { fileName: true } })
        || await tx.productMedia.findFirst({ where: { sourceUrl: "/uploads/products/" + storageKey }, select: { id: true } }));
  }
}

export async function queueStorageDeletion(file: { namespace: StorageNamespace; storageKey: string }, actorId: string, at = new Date()) {
  return database.$transaction(async tx => {
    const where = { namespace_storageKey: file };
    const upload = await tx.storedUpload.findUnique({ where });
    if (!upload || !validStorageKey(file.namespace, file.storageKey) || await isReferenced(tx, file.namespace, file.storageKey)) return false;
    if (upload.state === "PENDING_RM") return true;
    const changed = await tx.storedUpload.updateMany({ where: { ...file, state: "STORED", createdAt: { lt: new Date(at.getTime() - 86400000) } },
      data: { state: "PENDING_RM", checkedAt: new Date(0) } });
    if (!changed.count) return false;
    await tx.administrativeAuditEvent.create({ data: { actorId, category: "OPERATIONS", entityType: "STORAGE_UPLOAD",
      entityId: file.storageKey.replace(/^fp_/, "").split(".")[0]!, action: "ADMIN_STORAGE_FILE_DELETION_REQUESTED", detail: JSON.stringify(file) } });
    return true;
  });
}

/** Registration completes within the request deadline; allow a full day for recovery. */
export async function maintainStorage(at = new Date()) {
  const s = databaseSchemaSql;
  const budget = cleanupBudget();
  const eligible = `u.checked_at < $2 AND (u.state = 'PENDING_RM' OR (u.created_at < $1 AND (u.state = 'RESERVED' OR CASE u.namespace
      WHEN 'booking-documents' THEN NOT EXISTS (SELECT 1 FROM ${s}.booking_documents d WHERE d.storage_key=u.storage_key AND d.purged_at IS NULL)
      WHEN 'finance-receipts' THEN NOT EXISTS (SELECT 1 FROM ${s}.finance_receipts d WHERE d.storage_key=u.storage_key AND d.purged_at IS NULL)
      WHEN 'dispute-attachments' THEN NOT EXISTS (SELECT 1 FROM ${s}.dispute_attachments d WHERE d.storage_key=u.storage_key)
      WHEN 'chat-attachments' THEN NOT EXISTS (SELECT 1 FROM ${s}.chat_attachments d WHERE d.storage_key=u.storage_key)
      WHEN 'product-images' THEN NOT EXISTS (SELECT 1 FROM ${s}.product_image_uploads d WHERE d.file_name=u.storage_key)
      ELSE false END)))`;
  const dates = [new Date(at.getTime() - 86400000), new Date(at.getTime() - 3600000)];
  let removed = 0, recovered = 0, failed = 0, checked = 0;
  batches: for (let batch = 0; batch < budget.maxBatches && budget.available(); batch++) {
  const rows = await database.$queryRawUnsafe<{ namespace: string; storageKey: string; state: string }[]>(`
    SELECT u.namespace,u.storage_key AS "storageKey",u.state FROM ${s}.stored_uploads u
    WHERE ${eligible} ORDER BY u.checked_at,u.storage_key LIMIT $3::integer`, ...dates, budget.batchSize);
  if (!rows.length) break;
  for (const row of rows) {
    if (!budget.available()) break batches;
    checked++;
    try {
      const namespace = storageNamespaces.find(value => value === row.namespace);
      if (!namespace) continue;
      const referenced = await isReferenced(database, namespace, row.storageKey);
      let storage;
      switch (row.namespace) {
        case "booking-documents": storage = createBookingDocumentStorage(); break;
        case "finance-receipts": storage = createFinanceReceiptStorage(); break;
        case "dispute-attachments": storage = createDisputeAttachmentStorage(); break;
        case "chat-attachments": storage = createChatAttachmentStorage(); break;
        case "product-images": storage = productPhotoStorage(); break;
        default: continue;
      }
      if (referenced) {
        if (row.state === "RESERVED" || row.state === "PENDING_RM") {
          await database.storedUpload.update({
            where: { namespace_storageKey: { namespace: row.namespace, storageKey: row.storageKey } },
            data: { state: "STORED" }
          });
          recovered++;
        }
        // Rotate the bounded recovery queue; live files cannot starve abandoned writes.
        await database.storedUpload.update({
          where: { namespace_storageKey: { namespace: row.namespace, storageKey: row.storageKey } },
          data: { checkedAt: at }
        });
      } else {
        await (storage.purge ?? storage.remove)(row.storageKey);
        removed++;
      }
    } catch { failed++; await database.storedUpload.updateMany({ where: { namespace: row.namespace, storageKey: row.storageKey }, data: { checkedAt: at } }); }
  }
  }
  const [backlog] = await database.$queryRawUnsafe<{ pendingChecks: number; oldestPendingAt: Date | null }[]>(`
    SELECT count(*)::integer AS "pendingChecks",min(u.created_at) AS "oldestPendingAt" FROM ${s}.stored_uploads u WHERE ${eligible}`, ...dates);
  const summary = await storageSummary();
  let pendingRemoved = 0;
  if (env.DOCUMENT_STORAGE_DRIVER === "filesystem") for (const namespace of ["booking-documents", "finance-receipts", "dispute-attachments", "chat-attachments"]) {
    pendingRemoved += await new EncryptedFileStore(env.DOCUMENT_PRIVATE_DIR!, namespace, Buffer.from(env.DOCUMENT_ENCRYPTION_KEY!, "base64")).cleanupPending(new Date(at.getTime() - 86400000));
  }
  if (summary.warning) console.error(JSON.stringify({ event: "operational_alert", job: "storage_maintenance", reason: "storage_capacity", usedBytes: summary.usedBytes, freeBytes: summary.disk?.freeBytes }));
  const result = { checked, removed, recovered, pendingRemoved, failed, pendingChecks: backlog?.pendingChecks ?? 0, oldestPendingAt: backlog?.oldestPendingAt ?? null, warning: summary.warning };
  if (failed) { console.error(JSON.stringify({ event: "storage_cleanup_retry", ...result })); throw new Error("Upload recovery failed; storage maintenance will retry."); }
  return result;
}
