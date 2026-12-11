import { cleanupOwnedUsers } from "../../test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const testUrl = process.env["TEST_DATABASE_URL"];
const schema = testUrl ? new URL(testUrl).searchParams.get("schema") : null;
const isolated = Boolean(schema && /^fp_test_[a-z0-9_]+$/.test(schema));

test("unclaimed receipt bytes expire after 24 hours while claimed proof stays available",
  { skip: !isolated }, async () => {
    if (!testUrl || !schema) throw new Error("An isolated TEST_DATABASE_URL is required.");
    process.env["DATABASE_URL"] = testUrl;
    const { database } = await import("../../database.js");
    const { FinanceReceiptCleanupService } = await import("./finance-receipt-cleanup.service.js");
    const suffix = randomUUID().replaceAll("-", "");
    const stored = new Map<string, Buffer>();
    const cleanup = new FinanceReceiptCleanupService({
      async put(key, bytes) { stored.set(key, bytes); },
      async get(key) { const bytes = stored.get(key); if (!bytes) throw new Error("Missing receipt"); return bytes; },
      async remove(key) { stored.delete(key); },
    });
    let partnerId: string | undefined;
    let userId: string | undefined;
    try {
      partnerId = (await database.partnerCompany.create({ data: {
        legalName: `Receipt cleanup ${suffix}`, status: "ACTIVE" } })).id;
      userId = (await database.user.create({ data: { name: "Receipt cleanup actor",
        email: `receipt-cleanup-${suffix}@example.invalid`, role: "PLATFORM_ADMIN",
        emailVerified: true } })).id;
      const now = new Date("2026-09-29T12:00:00.000Z");
      const old = new Date(now.getTime() - 48 * 60 * 60 * 1000);
      const fresh = new Date(now.getTime() - 60 * 60 * 1000);
      const rows = await Promise.all([old, fresh, old].map((createdAt, index) =>
        database.financeReceipt.create({ data: { partnerCompanyId: partnerId!, bookingId: null,
          purpose: "TRANSFER", collector: null, originalFileName: `proof-${index}.pdf`,
          mimeType: "application/pdf", byteSize: 5, storageKey: `${randomUUID()}.blob`,
          uploadedByUserId: userId!, createdAt } })));
      for (const row of rows) stored.set(row.storageKey, Buffer.from("proof"));
      await database.financeReceipt.update({ where: { id: rows[2]!.id }, data: { claimedAt: old } });
      assert.deepEqual(await cleanup.run(now), { expired: 1, purged: 1 });
      assert.deepEqual(await cleanup.run(now), { expired: 0, purged: 0 });
      const expired = await database.financeReceipt.findUniqueOrThrow({ where: { id: rows[0]!.id } });
      assert.ok(expired.expiredAt && expired.purgedAt);
      assert.equal(stored.has(expired.storageKey), false);
      assert.equal((await database.financeReceipt.updateMany({ where: { id: expired.id,
        expiredAt: null }, data: { claimedAt: now } })).count, 0);
      assert.equal(stored.has(rows[1]!.storageKey), true);
      assert.equal(stored.has(rows[2]!.storageKey), true);
      assert.equal((await database.financeReceipt.findUniqueOrThrow({ where: { id: rows[2]!.id } })).purgedAt, null);
    } finally {
      await database.$executeRawUnsafe(`ALTER TABLE "${schema}"."finance_receipts" DISABLE TRIGGER "finance_receipts_immutable_guard"`);
      try { if (partnerId) await database.financeReceipt.deleteMany({ where: { partnerCompanyId: partnerId } }); }
      finally { await database.$executeRawUnsafe(`ALTER TABLE "${schema}"."finance_receipts" ENABLE TRIGGER "finance_receipts_immutable_guard"`); }
      if (userId) await cleanupOwnedUsers(database, "delete", { where: { id: userId } });
      if (partnerId) await database.partnerCompany.delete({ where: { id: partnerId } });
      await database.$disconnect();
    }
  });
