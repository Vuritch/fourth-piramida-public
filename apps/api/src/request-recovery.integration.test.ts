import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import express from "express";
import { retryDatabaseTransaction, databaseConcurrencyConflict } from "./operational-error.js";

test("request recovery classifies conflicts and retries real notification feed rollbacks without duplicates", async t => {
  assert.match(new URL(process.env["TEST_DATABASE_URL"]!).searchParams.get("schema") ?? "", /^fp_test_/);
  const { database: db } = await import("./database.js");
  const { apiErrorHandler } = await import("./app.js");
  try {
    await t.test("a real serializable notification-feed collision is retried in a fresh transaction", async () => {
      const user = await db.user.create({ data: { name: "Recovery fixture", email: `recovery-${randomUUID()}@example.invalid`, role: "PLATFORM_ADMIN" } });
      await db.notificationFeedState.create({ data: { userId: user.id } });
      let observedConflicts = 0;
      for (let round = 0; round < 3; round++) {
        let arrivals = 0, release!: () => void;
        const barrier = new Promise<void>(resolve => { release = resolve; });
        await Promise.all([0, 1].map(async index => {
          let attempt = 0; const eventId = randomUUID();
          await retryDatabaseTransaction(async () => {
            attempt++;
            try {
              return await db.$transaction(async tx => {
                await tx.notificationFeedState.findUniqueOrThrow({ where: { userId: user.id } });
                if (attempt === 1) { if (++arrivals === 2) release(); await barrier; }
                return tx.notification.create({ data: { recipientUserId: user.id, category: "BOOKING", title: `Recovery ${round}:${index}`, body: "Isolated fixture", deepLink: "/bookings", sourceEntityType: "RECOVERY_FIXTURE", sourceEntityId: eventId } });
              }, { isolationLevel: "Serializable", timeout: 10000 });
            } catch (error) { if (databaseConcurrencyConflict(error)) observedConflicts++; throw error; }
          });
        }));
      }
      assert.ok(observedConflicts >= 3, "the test must actually exercise the database conflict");
      const rows = await db.notification.findMany({ where: { recipientUserId: user.id }, select: { sourceEntityId: true } });
      assert.equal(rows.length, 6); assert.equal(new Set(rows.map(row => row.sourceEntityId)).size, 6);
      assert.equal((await db.notificationFeedState.findUniqueOrThrow({ where: { userId: user.id } })).revision, 6n);
    });
    await t.test("global HTTP handling distinguishes retryable reads from rolled-back actions", async () => {
      const app = express();
      app.use((request, response, next) => {
        response.locals["requestId"] = "recovery-support-123"; response.setHeader("x-request-id", "recovery-support-123");
        next({ meta: { driverAdapterError: { cause: { originalCode: "40001", originalMessage: "private SQL and guest@example.invalid" } } } });
      });
      app.use(apiErrorHandler);
      const server = app.listen(0, "127.0.0.1"); await once(server, "listening");
      const address = server.address(); assert.ok(address && typeof address !== "string");
      try {
        for (const [method, path, status] of [["GET", "/api/platform/bookings", 503], ["POST", "/api/platform/search", 503], ["POST", "/api/platform/bookings/confirm", 409], ["PATCH", "/api/partner/bookings", 409]] as const) {
          const response = await fetch(`http://127.0.0.1:${address.port}${path}`, { method });
          assert.equal(response.status, status); assert.equal(response.headers.get("retry-after"), "1");
          const body = await response.text(); assert.match(body, /recovery-support-123/);
          assert.doesNotMatch(body, /private SQL|guest@example|An unexpected error occurred/);
        }
      } finally { server.closeAllConnections(); server.close(); await once(server, "close"); }
    });
    await t.test("parallel notification preference saves retain one row per category and audit actual changes once", async () => {
      const { NotificationService } = await import("./modules/notifications/notification.service.js");
      const user = await db.user.create({ data: { name: "Preference recovery", email: `recovery-prefs-${randomUUID()}@example.invalid`, role: "PLATFORM_ADMIN" } });
      await db.notificationPreference.create({ data: { userId: user.id, category: "BOOKING", enabled: true } });
      const service = new NotificationService();
      await Promise.all([service.setPreference(user.id, "BOOKING", false), service.setPreference(user.id, "BOOKING", false), service.setEmailPreference(user.id, "BOOKING", false), service.setEmailPreference(user.id, "BOOKING", false)]);
      assert.equal(await db.notificationPreference.count({ where: { userId: user.id } }), 2);
      assert.equal((await db.notificationPreference.findUniqueOrThrow({ where: { userId_category: { userId: user.id, category: "BOOKING" } } })).enabled, false);
      assert.equal((await db.notificationPreference.findUniqueOrThrow({ where: { userId_category: { userId: user.id, category: "EMAIL_BOOKING" } } })).enabled, false);
      assert.equal(await db.administrativeAuditEvent.count({ where: { actorId: user.id, action: "NOTIFICATION_PREFERENCE_CHANGED" } }), 2);
    });
  } finally { await db.$disconnect(); await (await import("./modules/search/search-budget.js")).closeSearchDatabase(); }
});
