import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import test from "node:test";

test("live notification revisions commit atomically, reconnect without losing state, and close revoked sessions", async () => {
  const url = process.env["TEST_DATABASE_URL"];
  assert.match(new URL(url!).searchParams.get("schema")!, /^fp_test_[a-z0-9_]+$/);
  const { database, databaseSchemaSql } = await import("../../database.js");
  const { env } = await import("../../env.js");
  const { auth } = await import("../../auth.js");
  const { createApp } = await import("../../app.js");
  const { closeNotificationStreams } = await import("./notification-stream.js");
  const { NotificationService } = await import("./notification.service.js");
  await database.authRateLimit.deleteMany();
  const tag = randomUUID().replaceAll("-", ""), password = "live-notification-integration-password";
  const hash = await (await auth.$context).password.hash(password);
  const company = await database.partnerCompany.create({ data: { legalName: `Stream ${tag}`, status: "ACTIVE" } });
  const otherCompany = await database.partnerCompany.create({ data: { legalName: `Other stream ${tag}`, status: "ACTIVE" } });
  async function user(label: string, partnerCompanyId: string) {
    const saved = await database.user.create({ data: { name: label, email: `${label}-${tag}@example.invalid`, emailVerified: true, role: "PARTNER_ADMIN", partnerCompanyId } });
    await database.account.create({ data: { accountId: saved.id, userId: saved.id, providerId: "credential", password: hash } }); return saved;
  }
  const recipient = await user("stream", company.id), other = await user("other-stream", otherCompany.id);
  const server = createApp().listen(0, "127.0.0.1"); await once(server, "listening");
  const address = server.address(); if (!address || typeof address === "string") throw new Error("No listening address");
  const base = `http://127.0.0.1:${address.port}`;
  const notices = (userId: string, title: string) => ({ recipientUserId: userId, category: "BOOKING", title, body: "Private message never present in the stream", deepLink: "/partner/bookings", sourceEntityType: "STREAM_TEST", sourceEntityId: randomUUID() });
  async function login(email: string) {
    const reply = await fetch(`${base}/api/auth/sign-in/email`, { method: "POST", headers: { origin: "http://localhost:3000", "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
    assert.equal(reply.status, 200); return reply.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
  }
  const aborts: AbortController[] = [];
  async function stream(cookie: string, cursor?: string) {
    const abort = new AbortController(); aborts.push(abort);
    const response = await fetch(`${base}/api/notifications/stream`, { headers: { cookie, ...(cursor ? { "last-event-id": cursor } : {}) }, signal: abort.signal });
    assert.equal(response.status, 200); assert.match(response.headers.get("content-type")!, /text\/event-stream/);
    const reader = response.body!.getReader(), decoder = new TextDecoder(), events: { id: string; event: string; data: string }[] = [];
    let buffer = "";
    const reading = (async () => {
      try { while (true) {
        const result = await reader.read(); if (result.done) break;
        buffer += decoder.decode(result.value, { stream: true });
        let index: number;
        while ((index = buffer.indexOf("\n\n")) >= 0) {
          const block = buffer.slice(0, index); buffer = buffer.slice(index + 2);
          if (!block.startsWith(":")) events.push({ id: block.match(/^id: (.*)$/m)?.[1] ?? "", event: block.match(/^event: (.*)$/m)?.[1] ?? "", data: block.match(/^data: (.*)$/m)?.[1] ?? "" });
        }
      } } catch { /* Aborting a test stream is normal cleanup. */ }
    })();
    async function until(predicate: () => boolean) {
      const end = Date.now() + 5000;
      while (!predicate() && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 25));
      assert.ok(predicate(), "The stream did not deliver the committed change in five seconds");
    }
    await until(() => events.some((event) => event.event === "sync"));
    // Finish both initial event types before asserting that another user's
    // notification causes no later traffic on this shared SSE transport.
    if (env.BOOKING_PUSH_ENABLED) await until(() => events.some((event) => event.event === "bookings-changed"));
    return { events, abort, reading, until };
  }
  async function revision(userId: string) { return (await database.notificationFeedState.findUnique({ where: { userId } }))?.revision ?? 0n; }
  try {
    const cookie = await login(recipient.email), otherCookie = await login(other.email);
    assert.equal((await fetch(`${base}/api/notifications/stream`)).status, 401);
    const own = await stream(cookie), foreign = await stream(otherCookie);
    const foreignCount = foreign.events.length;
    const before = await revision(recipient.id);
    await assert.rejects(database.$transaction(async (tx) => { await tx.notification.create({ data: notices(recipient.id, "Rolled back") }); throw new Error("Rollback test"); }), /Rollback test/);
    assert.equal(await revision(recipient.id), before);
    const committedAt = Date.now();
    const notification = await database.notification.create({ data: notices(recipient.id, "New submission") });
    const committedRevision = await revision(recipient.id);
    await own.until(() => own.events.some((event) => event.id === `${recipient.id}:${committedRevision}`));
    assert.ok(Date.now() - committedAt < 5000);
    assert.equal(foreign.events.length, foreignCount);
    assert.ok(own.events.every((event) => !event.data.includes("Private message") && !event.data.includes(other.id)));
    const service = new NotificationService();
    await service.markRead(recipient.id, notification.id);
    const read = await revision(recipient.id);
    await own.until(() => own.events.some((event) => event.id === `${recipient.id}:${read}`));
    const cursor = `${recipient.id}:${read}`;
    own.abort.abort(); await own.reading;
    await service.archive(recipient.id, notification.id);
    await database.notification.create({ data: notices(recipient.id, "Offline decision") });
    const reconnected = await stream(cookie, cursor);
    assert.equal(reconnected.events[0]?.id, `${recipient.id}:${await revision(recipient.id)}`);
    const inbox = await service.list(recipient.id, { unreadOnly: false, archived: false, category: null });
    assert.ok(inbox.rows.some((item) => item.title === "Offline decision")); assert.ok(inbox.rows.every((item) => item.id !== notification.id));
    const foreignCursor = await stream(cookie, `${other.id}:999`); assert.equal(foreignCursor.events[0]?.id, `${recipient.id}:${await revision(recipient.id)}`);
    foreignCursor.abort.abort(); await foreignCursor.reading;
    const prior = await revision(recipient.id);
    await database.notificationPreference.upsert({ where: { userId_category: { userId: recipient.id, category: "BOOKING" } }, create: { userId: recipient.id, category: "BOOKING", enabled: false }, update: { enabled: false } });
    assert.ok(await revision(recipient.id) > prior);
    // A wakeup from a different database schema cannot invalidate this recipient's stream.
    const count = reconnected.events.length;
    await database.$executeRawUnsafe(`SELECT pg_notify('fourth_piramida_notifications', $1)`, JSON.stringify({ schema: "not_our_schema", recipient: recipient.id }));
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.ok(reconnected.events.length <= count + 1); // Only the committed preference wakeup can be pending.
    await database.session.deleteMany({ where: { userId: recipient.id } });
    await database.notification.create({ data: notices(recipient.id, "After revocation") });
    await reconnected.until(() => reconnected.events.some((event) => event.event === "access-revoked"));
    await reconnected.reading;
    await database.partnerCompany.update({ where: { id: otherCompany.id }, data: { status: "SUSPENDED" } });
    await database.notification.create({ data: notices(other.id, "After suspension") });
    await foreign.until(() => foreign.events.some((event) => event.event === "access-revoked")); await foreign.reading;
    assert.equal((await fetch(`${base}/api/notifications/stream`, { headers: { cookie: otherCookie } })).status, 403);
    const triggers = await database.$queryRawUnsafe<{ count: bigint }[]>(`SELECT count(*)::bigint AS count FROM pg_trigger WHERE tgrelid = '${databaseSchemaSql}.notifications'::regclass AND tgname LIKE 'notification_feed_%'`);
    assert.equal(triggers[0]?.count, 3n);
  } finally { for (const abort of aborts) abort.abort(); await closeNotificationStreams(); server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); await database.$disconnect(); }
});
