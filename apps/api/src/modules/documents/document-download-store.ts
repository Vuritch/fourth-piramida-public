import { createHash, randomBytes } from "node:crypto";
import { database, databaseSchemaSql } from "../../database.js";

type Binding = Readonly<{ actorId: string; scope: string | null; kind: "voucher" | "statement"; id: string }>;
export type PreparedPdf = Binding & Readonly<{ bytes: Buffer; filename: string; locale: string; expiresAt: number; bookingVersion?: number | null }>;

/** Short-lived, authenticated downloads. Tickets alone never grant access. */
export class DocumentDownloadStore {
  constructor(private readonly now = Date.now, private readonly ttlMs = 180000, private readonly maxBytes = 64 * 1024 * 1024) {}
  async pruneExpired() { await database.preparedDocumentDownload.deleteMany({ where: { expiresAt: { lte: new Date(this.now()) } } }); }
  async put(document: Omit<PreparedPdf, "expiresAt">) {
    if (document.bytes.subarray(0, 5).toString() !== "%PDF-") throw new Error("Invalid generated PDF.");
    if (document.bytes.length > 32 * 1024 * 1024) return null;
    const token = randomBytes(32).toString("hex"), expiresAt = this.now() + this.ttlMs;
    return database.$transaction(async tx => {
      // Bound storage across replicas without evicting another user's valid ticket.
      await tx.$executeRawUnsafe("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", `${databaseSchemaSql}:prepared-pdfs`);
      await tx.preparedDocumentDownload.deleteMany({ where: { expiresAt: { lte: new Date(this.now()) } } });
      const used = await tx.preparedDocumentDownload.aggregate({ _count: true, _sum: { byteSize: true } });
      if (used._count >= 1024 || (used._sum.byteSize ?? 0) + document.bytes.length > this.maxBytes) return null;
      await tx.preparedDocumentDownload.create({ data: {
        tokenHash: this.hash(token), actorId: document.actorId, scope: document.scope, kind: document.kind, documentId: document.id,
        bookingVersion: document.bookingVersion ?? null,
        bytes: new Uint8Array(document.bytes), byteSize: document.bytes.length, filename: document.filename, locale: document.locale, expiresAt: new Date(expiresAt),
      } });
      return { token, expiresAt };
    });
  }
  async get(token: unknown, binding: Binding): Promise<PreparedPdf | null> {
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) return null;
    const entry = await database.preparedDocumentDownload.findFirst({ where: { tokenHash: this.hash(token), actorId: binding.actorId,
      scope: binding.scope, kind: binding.kind, documentId: binding.id, expiresAt: { gt: new Date(this.now()) } } });
    return entry ? { ...binding, bytes: Buffer.from(entry.bytes), filename: entry.filename, locale: entry.locale, expiresAt: entry.expiresAt.getTime(), bookingVersion: entry.bookingVersion } : null;
  }
  async expire(token: unknown) {
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) return;
    await database.preparedDocumentDownload.deleteMany({ where: { tokenHash: this.hash(token) } });
  }
  private hash(token: string) { return createHash("sha256").update(token).digest("hex"); }
}
