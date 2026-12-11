import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import test from "node:test";

test("live booking signals are transactional, authorized, assignment-aware, and shared across HTTP servers", async () => {
  const url = process.env["TEST_DATABASE_URL"];
  assert.match(new URL(url!).searchParams.get("schema")!, /^fp_test_[a-z0-9_]+$/);
  const { database, databaseSchemaSql } = await import("../../database.js");
  const { auth } = await import("../../auth.js");
  const { createApp } = await import("../../app.js");
  const { closeNotificationStreams } = await import("./notification-stream.js");
  await database.authRateLimit.deleteMany();
  const tag = randomUUID().replaceAll("-", ""), password = "live-booking-integration-password";
  const hash = await (await auth.$context).password.hash(password);
  const companyA = await database.partnerCompany.create({ data: { legalName: `Booking A ${tag}`, status: "ACTIVE" } });
  const companyB = await database.partnerCompany.create({ data: { legalName: `Booking B ${tag}`, status: "ACTIVE" } });
  async function user(label: string, partnerCompanyId: string | null, role: string, accessRoleId?: string) {
    const saved = await database.user.create({ data: { name: label, email: `${label}-${tag}@example.invalid`, emailVerified: true,
      role, partnerCompanyId, ...(accessRoleId ? { accessRoleId } : {}) } });
    await database.account.create({ data: { accountId: saved.id, userId: saved.id, providerId: "credential", password: hash } });
    return saved;
  }
  const platform = await user("platform", null, "PLATFORM_ADMIN");
  const adminA = await user("admin-a", companyA.id, "PARTNER_ADMIN");
  const adminB = await user("admin-b", companyB.id, "PARTNER_ADMIN");
  const staffRole = await database.accessRole.create({ data: { workspace: "PARTNER", partnerCompanyId: companyA.id,
    name: `Assigned ${tag}`, permissions: ["bookings.view"], bookingScope: "ASSIGNED" } });
  const staff = await user("staff", companyA.id, "PARTNER_STAFF", staffRole.id);
  const staffRoleB = await database.accessRole.create({ data: { workspace: "PARTNER", partnerCompanyId: companyB.id,
    name: `Assigned B ${tag}`, permissions: ["bookings.view"], bookingScope: "ASSIGNED" } });
  const staffB = await user("staff-b", companyB.id, "PARTNER_STAFF", staffRoleB.id);
  // Booking alerts are intentionally off. Live booking invalidation must not depend on notification preferences.
  await database.notificationPreference.create({ data: { userId: staff.id, category: "BOOKING", enabled: false } });
  const bookingA = await database.booking.create({ data: { partnerCompany: { connect: { id: companyA.id } },
    createdBy: { connect: { id: adminA.id } }, updatedBy: { connect: { id: adminA.id } }, notes: "initial A" } });
  const unassignedA = await database.booking.create({ data: { partnerCompany: { connect: { id: companyA.id } },
    createdBy: { connect: { id: adminA.id } }, updatedBy: { connect: { id: adminA.id } }, notes: "unassigned A" } });
  const bookingB = await database.booking.create({ data: { partnerCompany: { connect: { id: companyB.id } },
    createdBy: { connect: { id: adminB.id } }, updatedBy: { connect: { id: adminB.id } }, notes: "initial B" } });
  await database.bookingStaffAssignment.create({ data: { booking: { connect: { id: bookingA.id } },
    user: { connect: { id: staff.id } }, assignedBy: { connect: { id: adminA.id } } } });
  await database.bookingStaffAssignment.create({ data: { booking: { connect: { id: bookingB.id } },
    user: { connect: { id: staffB.id } }, assignedBy: { connect: { id: adminB.id } } } });

  const servers = [createApp().listen(0, "127.0.0.1"), createApp().listen(0, "127.0.0.1")];
  await Promise.all(servers.map((server) => once(server, "listening")));
  const bases = servers.map((server) => {
    const address = server.address(); if (!address || typeof address === "string") throw new Error("No listening address");
    return `http://127.0.0.1:${address.port}`;
  });
  async function login(email: string) {
    const reply = await fetch(`${bases[0]}/api/auth/sign-in/email`, { method: "POST", headers: { origin: "http://localhost:3000", "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
    assert.equal(reply.status, 200); return reply.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
  }
  const aborts: AbortController[] = [];
  type Event = { id: string; event: string; data: string };
  async function stream(cookie: string, base = bases[0], cursor?: string, expectBooking = true) {
    const abort = new AbortController(); aborts.push(abort);
    const response = await fetch(`${base}/api/notifications/stream`, { headers: { cookie, ...(cursor ? { "last-event-id": cursor } : {}) }, signal: abort.signal });
    assert.equal(response.status, 200); assert.match(response.headers.get("content-type")!, /text\/event-stream/);
    const reader = response.body!.getReader(), decoder = new TextDecoder(), events: Event[] = [];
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
    async function until(predicate: () => boolean, timeout = 6000) {
      const end = Date.now() + timeout;
      while (!predicate() && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 25));
      assert.ok(predicate(), "The booking stream did not deliver the expected event in time");
    }
    await until(() => events.some((event) => event.event === "sync"));
    if (expectBooking) await until(() => events.some((event) => event.event === "bookings-changed"));
    return { events, abort, reading, until };
  }
  const bookings = (streamValue: Awaited<ReturnType<typeof stream>>) => streamValue.events.filter((event) => event.event === "bookings-changed").length;
  async function waitCount(streamValue: Awaited<ReturnType<typeof stream>>, count: number) {
    await streamValue.until(() => bookings(streamValue) >= count);
  }
  async function settle(ms = 250) { await new Promise((resolve) => setTimeout(resolve, ms)); }

  try {
    const [platformCookie, adminACookie, adminBCookie, staffCookie, staffBCookie] = await Promise.all([
      login(platform.email), login(adminA.email), login(adminB.email), login(staff.email), login(staffB.email)]);
    // The first subscriber creates the shared PG connection. Its ASSIGNED
    // request context must never restrict later recipients' fan-out queries.
    const staffStream = await stream(staffCookie);
    const platformStream = await stream(platformCookie), adminAStream = await stream(adminACookie);
    const adminBStream = await stream(adminBCookie);
    const staffBStream = await stream(staffBCookie);
    const secondProcess = await stream(adminACookie, bases[1]);
    assert.ok([platformStream, adminAStream, adminBStream, staffStream, secondProcess].every((item) => item.events[0]?.event === "sync"));
    assert.ok(bookings(adminAStream) >= 1 && bookings(staffStream) >= 1);
    async function expectChange(update: () => Promise<unknown>, recipients: (typeof adminAStream)[], quiet: (typeof adminAStream)[]) {
      const before = new Map([...recipients, ...quiet].map((item) => [item, bookings(item)]));
      await update();
      for (const recipient of recipients) await waitCount(recipient, (before.get(recipient) ?? 0) + 1);
      await settle();
      for (const item of quiet) assert.equal(bookings(item), before.get(item), "A non-recipient received a booking signal");
    }

    await expectChange(() => database.booking.update({ where: { id: bookingA.id }, data: { notes: "authorized change" } }),
      [adminAStream, staffStream, platformStream, secondProcess], [adminBStream]);

    const beforeRollback = new Map([adminAStream, staffStream, platformStream].map((item) => [item, bookings(item)]));
    await assert.rejects(database.$transaction(async (tx) => {
      await tx.booking.update({ where: { id: bookingA.id }, data: { notes: "rolled back change" } });
      throw new Error("Booking rollback test");
    }), /Booking rollback test/);
    await settle(300);
    for (const [streamValue, count] of beforeRollback) assert.equal(bookings(streamValue), count, "Rolled-back booking change notified");

    const beforeTouch = new Map([adminAStream, staffStream, platformStream].map((item) => [item, bookings(item)]));
    await database.$executeRawUnsafe(`UPDATE ${databaseSchemaSql}.bookings SET updated_at = now(), notes = notes WHERE id = $1::uuid`, bookingA.id);
    await settle(300);
    for (const [streamValue, count] of beforeTouch) assert.equal(bookings(streamValue), count, "Touch-only booking update notified");

    await expectChange(() => database.booking.update({ where: { id: unassignedA.id }, data: { notes: "unassigned change" } }),
      [adminAStream, platformStream, secondProcess], [adminBStream, staffStream]);

    await expectChange(() => database.bookingStaffAssignment.delete({ where: { bookingId_userId: { bookingId: bookingA.id, userId: staff.id } } }),
      [staffStream, adminAStream, platformStream, secondProcess], [adminBStream]);
    const afterRemoval = bookings(staffStream);
    await database.booking.update({ where: { id: bookingA.id }, data: { notes: "after assignment removal" } });
    await waitCount(adminAStream, bookings(adminAStream) + 1);
    await settle();
    assert.equal(bookings(staffStream), afterRemoval, "A removed assignee kept receiving list changes");

    await database.bookingStaffAssignment.create({ data: { booking: { connect: { id: bookingA.id } },
      user: { connect: { id: staff.id } }, assignedBy: { connect: { id: adminA.id } } } });
    await settle();
    const beforePreference = bookings(staffStream);
    await database.booking.update({ where: { id: bookingA.id }, data: { notes: "booking alerts disabled but live data on" } });
    await waitCount(staffStream, beforePreference + 1);
    assert.equal((await database.notificationPreference.findUnique({ where: { userId_category: { userId: staff.id, category: "BOOKING" } } }))?.enabled, false);

    await expectChange(() => database.booking.update({ where: { id: bookingB.id }, data: { notes: "company B change" } }),
      [adminBStream, staffBStream, platformStream], [adminAStream, staffStream, secondProcess]);

    await database.accessRole.update({ where: { id: staffRole.id }, data: { permissions: [] } });
    await settle(300);
    const deniedStream = await stream(staffCookie, bases[0], undefined, false);
    await settle(300);
    assert.equal(bookings(deniedStream), 0, "Initial sync bypassed bookings.view");
    const beforeDenied = bookings(staffStream);
    await database.booking.update({ where: { id: bookingA.id }, data: { notes: "no bookings.view" } });
    await waitCount(adminAStream, bookings(adminAStream) + 1);
    await settle();
    assert.equal(bookings(staffStream), beforeDenied, "A role without bookings.view received a booking signal");
    const beforeRestored = bookings(staffStream);
    await database.accessRole.update({ where: { id: staffRole.id }, data: { permissions: ["bookings.view"] } });
    await waitCount(staffStream, beforeRestored + 1);

    const beforeSchema = bookings(adminAStream);
    await database.$executeRawUnsafe(`SELECT pg_notify('fourth_piramida_bookings', $1)`,
      JSON.stringify({ v: 1, schema: "not_our_schema", kind: "booking", partnerCompanyId: companyA.id, bookingId: bookingA.id }));
    await settle(300);
    assert.equal(bookings(adminAStream), beforeSchema, "A foreign-schema hint woke this schema's streams");

    const beforeReconnect = bookings(adminAStream);
    adminAStream.abort.abort(); await adminAStream.reading;
    await database.booking.update({ where: { id: bookingA.id }, data: { notes: "while SSE disconnected" } });
    const reconnected = await stream(adminACookie);
    assert.equal(reconnected.events[0]?.event, "sync");
    assert.ok(bookings(reconnected) >= 1 && beforeReconnect >= 1);

    // Scope termination to this owned schema's listener. Never interrupt an
    // application or another test schema sharing the same database.
    const beforeListenerReconnect = new Map([adminBStream, staffStream, platformStream, secondProcess, reconnected].map((item) => [item, bookings(item)]));
    await database.$executeRawUnsafe(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity
      WHERE datname = current_database() AND application_name = $1 AND query = 'LISTEN fourth_piramida_bookings'`,
      `fp-live:${new URL(url!).searchParams.get("schema")}`.slice(0, 63));
    await database.booking.update({ where: { id: bookingB.id }, data: { notes: "after listener reconnect" } });
    for (const [streamValue, count] of beforeListenerReconnect) await streamValue.until(() => bookings(streamValue) > count, 10000);
    await secondProcess.until(() => bookings(secondProcess) > (beforeListenerReconnect.get(secondProcess) ?? 0), 10000);

    // The BEFORE DELETE trigger captures assignees before cascade removal; the
    // deleted row cannot be resolved by the child-table trigger any more.
    const beforeDelete = bookings(staffStream);
    await database.booking.delete({ where: { id: bookingA.id } });
    await waitCount(staffStream, beforeDelete + 1);
  } finally {
    for (const abort of aborts) abort.abort();
    await closeNotificationStreams();
    for (const server of servers) { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); }
    await database.$disconnect();
  }
});
