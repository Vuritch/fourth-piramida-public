import { database } from "../../database.js";
import { type BookingDocumentStorage } from "../bookings/booking-document-storage.js";

const RETENTION_MS = 24 * 60 * 60 * 1000;
const BATCH_SIZE = 500;

export class FinanceReceiptCleanupService {
  constructor(private readonly storage: BookingDocumentStorage) {}

  async run(now = new Date()) {
    const pending = await database.financeReceipt.findMany({ where: { claimedAt: null,
      expiredAt: null, createdAt: { lt: new Date(now.getTime() - RETENTION_MS) } },
    select: { id: true }, orderBy: { createdAt: "asc" }, take: BATCH_SIZE });
    let expired = 0;
    for (const row of pending) {
      const changed = await database.financeReceipt.updateMany({ where: { id: row.id,
        claimedAt: null, expiredAt: null }, data: { expiredAt: now } });
      expired += changed.count;
    }
    const expiredRows = await database.financeReceipt.findMany({ where: { claimedAt: null,
      expiredAt: { not: null }, purgedAt: null }, select: { id: true, storageKey: true },
    orderBy: { expiredAt: "asc" }, take: BATCH_SIZE });
    let purged = 0;
    for (const row of expiredRows) {
      if (this.storage.purge) await this.storage.purge(row.storageKey); else await this.storage.remove(row.storageKey);
      const changed = await database.financeReceipt.updateMany({ where: { id: row.id,
        claimedAt: null, expiredAt: { not: null }, purgedAt: null }, data: { purgedAt: now } });
      purged += changed.count;
    }
    return { expired, purged };
  }
}
