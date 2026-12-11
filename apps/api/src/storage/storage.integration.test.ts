import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, readFile, rename, rmdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { once } from "node:events";

test("encrypted upload accounting reserves concurrent capacity, recovers failures and protects the admin report", async () => {
  assert.match(new URL(process.env["TEST_DATABASE_URL"]!).searchParams.get("schema")!, /^fp_test_/);
  const root = await mkdtemp(join(tmpdir(), "fp-storage-integration-"));
  process.env["DOCUMENT_STORAGE_DRIVER"] = "filesystem"; process.env["DOCUMENT_PRIVATE_DIR"] = root;
  process.env["DOCUMENT_ENCRYPTION_KEY"] = randomBytes(32).toString("base64");
  process.env["STORAGE_MAX_BYTES"] = "1024"; process.env["STORAGE_COMPANY_MAX_BYTES"] = "160";
  process.env["STORAGE_MAX_FILES"] = "8"; process.env["STORAGE_COMPANY_MAX_FILES"] = "2";
  process.env["STORAGE_MIN_FREE_BYTES"] = "0";
  process.env["BOOKING_REMOVED_DOCUMENT_RETENTION_DAYS"] = "30";
  process.env["ABANDONED_DRAFT_RETENTION_DAYS"] = "30";
  const { database } = await import("../database.js");
  const { createBookingDocumentStorage } = await import("../modules/bookings/booking-document-storage.js");
  const { StorageCapacityError, accountStorage, storageSummary, diskSpace } = await import("./storage-accounting.js");
  const { maintainStorage } = await import("./storage-maintenance.js");
  const storage = createBookingDocumentStorage(), company = randomUUID(), other = randomUUID();
  try {
    const keys = Array.from({ length: 5 }, () => `${randomUUID()}.blob`), bytes = Buffer.alloc(40, 42);
    const results = await Promise.allSettled(keys.map(key => storage.put(key, bytes, { partnerCompanyId: company })));
    assert.equal(results.filter(r => r.status === "fulfilled").length, 2);
    assert.ok(results.filter(r => r.status === "rejected").every(r => r.status === "rejected" && r.reason instanceof StorageCapacityError));
    const stored = await database.storedUpload.findMany({ where: { partnerCompanyId: company } });
    assert.equal(stored.length, 2); assert.equal(stored.reduce((n, r) => n + Number(r.byteSize), 0), 152);
    assert.deepEqual(await storage.get(stored[0]!.storageKey), bytes);
    assert.equal((await readFile(join(root, "booking-documents", stored[0]!.storageKey))).includes(bytes), false);
    const otherKey = `${randomUUID()}.blob`; await storage.put(otherKey, bytes, { partnerCompanyId: other });
    assert.equal((await storageSummary()).files, 3);
    const stats = await diskSpace(join(root, "does-not-exist")); assert.ok(stats.freeBytes > 0);
    await storage.purge!(stored[0]!.storageKey); await storage.purge!(stored[0]!.storageKey);
    assert.equal(await database.storedUpload.count(), 2);
    // A collision in an unmetered/legacy object must not delete its original bytes.
    const conflict = `${randomUUID()}.blob`, existing = new Map([[conflict, Buffer.from("original")]]);
    const legacy = accountStorage({ async put() { throw Object.assign(new Error("exists"), { code: "EEXIST" }); }, async get(key) { return existing.get(key)!; }, async remove(key) { existing.delete(key); } }, "chat-attachments");
    await assert.rejects(legacy.put(conflict, bytes)); assert.equal(existing.get(conflict)!.toString(), "original");
    assert.equal(await database.storedUpload.count({ where: { storageKey: conflict } }), 0);
    // Ambiguous failures retain their reservation until durable recovery removes them.
    const abandoned = `${randomUUID()}.blob`;
    const broken = accountStorage({ async put() { throw new Error("disk interrupted"); }, async get() { return bytes; }, async remove() {} }, "booking-documents");
    await assert.rejects(broken.put(abandoned, bytes));
    assert.equal((await database.storedUpload.findUniqueOrThrow({ where: { namespace_storageKey: { namespace: "booking-documents", storageKey: abandoned } } })).state, "RESERVED");
    const recovery = await maintainStorage(new Date(Date.now() + 2 * 86400000)); assert.equal(recovery.removed, 3); assert.equal(await database.storedUpload.count(), 0);
    // Limits are enforced by the API error boundary and the report is admin-only.
    const { auth } = await import("../auth.js"), { createApp } = await import("../app.js");
    const password = "fixture-storage-password-123456", hash = await (await auth.$context).password.hash(password);
    const companyRecord = await database.partnerCompany.create({ data: { legalName: "Storage scope fixture", status: "ACTIVE" } });
    const staffRole = await database.accessRole.create({ data: { name: "Storage test staff", workspace: "PLATFORM", permissions: ["operations.view", "operations.edit"] } });
    const users = await Promise.all((["PLATFORM_ADMIN", "PARTNER_ADMIN", "PLATFORM_STAFF"] as const).map(role => database.user.create({ data: { name: "Storage reviewer", email: `${role.toLowerCase()}-${randomUUID()}@example.invalid`, emailVerified: true, role, ...(role === "PARTNER_ADMIN" ? { partnerCompanyId: companyRecord.id } : {}), ...(role === "PLATFORM_STAFF" ? { accessRoleId: staffRole.id } : {}) } })));
    for (const user of users) await database.account.create({ data: { accountId: user.id, userId: user.id, providerId: "credential", password: hash } });
    const fixtureCode = `STORAGE_${randomUUID().replaceAll("-", "").toUpperCase()}`;
    const category = await database.productCategory.create({ data: { name: "Storage fixture", code: fixtureCode } });
    const product = await database.product.create({ data: { name: "Storage fixture", code: fixtureCode, categoryId: category.id, serviceLocation: "Cairo", bookingUnit: "PER_PERSON" } });
    const requirement = await database.productDocumentRequirement.create({ data: { productId: product.id, code: "PASSPORT", title: "Passport", scope: "BOOKING", allowedMimeTypes: ["application/pdf"], maxSizeBytes: 5242880 } });
    const actor = users[0]!;
    const drafts = await Promise.all([31, 31, 1].map(days => database.booking.create({ data: { partnerCompanyId: companyRecord.id, productId: product.id, createdByUserId: actor.id, updatedByUserId: actor.id, approvalStatus: "DRAFT", updatedAt: new Date(Date.now() - days * 86400000) } })));
    const documents = [];
    for (const booking of drafts) {
      const key = `${randomUUID()}.blob`; await storage.put(key, bytes);
      documents.push(await database.bookingDocument.create({ data: { bookingId: booking.id, requirementId: requirement.id, originalFileName: "passport.pdf", mimeType: "application/pdf", byteSize: bytes.length, storageKey: key, uploadedByUserId: actor.id } }));
    }
    await database.financeReceipt.create({ data: { bookingId: drafts[1]!.id, partnerCompanyId: companyRecord.id, purpose: "COLLECTION", originalFileName: "financial-proof.pdf", mimeType: "application/pdf", byteSize: 1, storageKey: `${randomUUID()}.blob`, uploadedByUserId: actor.id, claimedAt: new Date() } });
    const { BookingDocumentCleanupService } = await import("../modules/bookings/booking-document-cleanup.service.js");
    const expired = await new BookingDocumentCleanupService(storage).run(); assert.equal(expired.purged, 1);
    assert.ok((await database.bookingDocument.findUniqueOrThrow({ where: { id: documents[0]!.id } })).purgedAt);
    assert.ok((await database.bookingDocument.findUniqueOrThrow({ where: { id: documents[1]!.id } })).nextPurgeAt! > new Date());
    assert.deepEqual(await storage.get(documents[1]!.storageKey), bytes); assert.deepEqual(await storage.get(documents[2]!.storageKey), bytes);
    const server = createApp().listen(0, "127.0.0.1"); await once(server, "listening");
    try {
      const address = server.address(); assert.ok(address && typeof address !== "string"); const base = `http://127.0.0.1:${address.port}`;
      assert.equal((await fetch(`${base}/api/platform/operations/storage`)).status, 401);
      for (const user of users) {
        const login = await fetch(`${base}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:3000" }, body: JSON.stringify({ email: user.email, password }) });
        assert.equal(login.status, 200);
        const cookie = login.headers.getSetCookie().map(v => v.split(";")[0]).join("; ");
        const response = await fetch(`${base}/api/platform/operations/storage`, { headers: { cookie } });
        assert.equal(response.status, user.role === "PLATFORM_ADMIN" ? 200 : 403);
        const remove = (storageKey: string) => fetch(base + "/api/platform/operations/storage/files", {
          method: "DELETE", headers: { cookie, origin: "http://localhost:3000", "content-type": "application/json" },
          body: JSON.stringify({ namespace: "booking-documents", storageKey }),
        });
        assert.equal((await remove(documents[2]!.storageKey)).status, user.role === "PLATFORM_ADMIN" ? 409 : 403);
        if (response.ok) {
          const report = await response.json() as { data: { encryptedFiles: boolean } }; assert.equal(report.data.encryptedFiles, true); assert.match(response.headers.get("cache-control")!, /no-store/);
          const rejected = await fetch(`${base}/api/platform/bookings/drafts/${drafts[2]!.id}/documents`, { method: "POST", headers: { cookie, origin: "http://localhost:3000", "content-type": "application/pdf", "x-file-name": "large.pdf", "x-document-code": "PASSPORT" }, body: Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(900)]) });
          assert.equal(rejected.status, 507); assert.equal((await rejected.json() as { error: string }).error, "STORAGE_CAPACITY");
          assert.equal(await database.bookingDocumentUploadIntent.count(), 0);
          assert.deepEqual(await storage.get(documents[2]!.storageKey), bytes);
          const rawDownload = await fetch(base + "/api/platform/operations/storage/files/download?" +
            new URLSearchParams({ namespace: "booking-documents", storageKey: documents[2]!.storageKey, inline: "1" }), { headers: { cookie } });
          assert.equal(rawDownload.status, 200);
          assert.match(rawDownload.headers.get("content-disposition")!, /^attachment/);
          assert.match(rawDownload.headers.get("cache-control")!, /no-store/);

          const orphan = randomUUID() + ".blob";
          await storage.put(orphan, bytes);
          await database.storedUpload.updateMany({ where: { storageKey: orphan }, data: { createdAt: new Date(Date.now() - 2 * 86400000) } });
          const queued = await remove(orphan);
          assert.equal(queued.status, 202);
          const where = { namespace_storageKey: { namespace: "booking-documents", storageKey: orphan } };
          assert.equal((await database.storedUpload.findUniqueOrThrow({ where })).state, "PENDING_RM");

          const path = join(root, "booking-documents", orphan);
          const held = path + ".test-hold";
          await rename(path, held); await mkdir(path);
          await assert.rejects(maintainStorage(), /retry/i);
          assert.equal((await database.storedUpload.findUniqueOrThrow({ where })).state, "PENDING_RM");
          await rmdir(path); await rename(held, path);
          await maintainStorage(new Date(Date.now() + 2 * 3600000));
          assert.equal(await database.storedUpload.findUnique({ where }), null);
          await assert.rejects(storage.get(orphan));

          const unmatched = randomUUID() + ".blob";
          await writeFile(join(root, "booking-documents", unmatched), bytes);
          const compared = await fetch(base + "/api/platform/operations/storage/reconciliation", { headers: { cookie } });
          assert.equal(compared.status, 200);
          const comparison = await compared.json() as { data: { families: { namespace: string; untracked: number }[] } };
          assert.equal(comparison.data.families.find(family => family.namespace === "booking-documents")?.untracked, 1);
        }
      }
      const now = new Date();
      await database.bookingDocument.update({ where: { id: documents[2]!.id }, data: { deletedAt: new Date(now.getTime() - 31 * 86400000) } });
      const dispute = await database.dispute.create({ data: { targetType: "BOOKING", targetId: drafts[2]!.id, bookingId: drafts[2]!.id,
        partnerCompanyId: companyRecord.id, openedByUserId: actor.id, subject: "Keep removed evidence", reason: "Storage retention test" } });
      const cleaner = new BookingDocumentCleanupService(storage);
      assert.equal((await cleaner.run(now)).purged, 0);
      assert.deepEqual(await storage.get(documents[2]!.storageKey), bytes);
      await database.dispute.update({ where: { id: dispute.id }, data: { status: "RESOLVED" } });
      const removed = await cleaner.run(new Date(now.getTime() + 2 * 86400000));
      assert.equal(removed.purged, 1);
      assert.ok((await database.bookingDocument.findUniqueOrThrow({ where: { id: documents[2]!.id } })).purgedAt);
      await assert.rejects(storage.get(documents[2]!.storageKey));
    } finally { server.closeAllConnections(); await new Promise<void>(done => server.close(() => done())); }
  } finally { await database.$disconnect(); if (dirname(root) === tmpdir()) await rm(root, { recursive: true }); }
});
