import { cleanupOwnedUsers } from "./test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";

test("identity reads are masked and reveal requires scoped password proof and immutable audit", async () => {
  const url = process.env["TEST_DATABASE_URL"];
  const schema = url && new URL(url).searchParams.get("schema");
  assert.match(schema ?? "", /^fp_test_[a-z0-9_]+$/);
  const { database } = await import("./database.js");
  const { auth } = await import("./auth.js");
  const { createApp } = await import("./app.js");
  const { protectBookingPassengers } = await import("./modules/bookings/booking-passengers.js");
  const { encryptLegacyPassengerData } = await import("./modules/bookings/passenger-encryption-backfill.js");
  const password = "isolated-privacy-test-password";
  const hash = await (await auth.$context).password.hash(password);
  const companies: string[] = [], users: string[] = [];
  const server = createServer(createApp());
  let bookingId: string | undefined;
  try {
    async function user() {
      const company = await database.partnerCompany.create({ data: { legalName: `Privacy ${randomUUID()}`, status: "ACTIVE" } });
      companies.push(company.id);
      const record = await database.user.create({ data: { email: `${randomUUID()}@example.invalid`, name: "Privacy test",
        role: "PARTNER_ADMIN", partnerCompanyId: company.id, emailVerified: true } });
      users.push(record.id);
      await database.account.create({ data: { userId: record.id, accountId: record.id, providerId: "credential", password: hash } });
      return record;
    }
    const owner = await user(), other = await user();
    const passenger = { ordinal: 0, name: "Identity fixture", nationality: "EG", birthDate: "1990-01-01",
      identityNumber: "TEST-123456789", identityExpiry: "2030-01-01" };
    const booking = await database.booking.create({ data: { partnerCompanyId: companies[0]!,
      createdByUserId: owner.id, updatedByUserId: owner.id, adultCount: 1, passengers: protectBookingPassengers([passenger]) } });
    bookingId = booking.id;
    server.listen(0, "127.0.0.1"); await once(server, "listening");
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    async function signIn(email: string) {
      const result = await fetch(`${base}/api/auth/sign-in/email`, { method: "POST",
        headers: { "content-type": "application/json", origin: process.env["WEB_ORIGIN"] ?? "http://localhost:3000" }, body: JSON.stringify({ email, password }) });
      assert.equal(result.status, 200);
      return result.headers.getSetCookie().map((cookie) => cookie.split(";", 1)[0]).join("; ");
    }
    const cookie = await signIn(owner.email), otherCookie = await signIn(other.email);
    const read = await fetch(`${base}/api/partner/bookings/drafts/${booking.id}`, { headers: { cookie } });
    assert.equal(read.status, 200);
    const masked = await read.text();
    assert.equal(masked.includes(passenger.identityNumber), false); assert.ok(masked.includes("••••6789"));
    const reveal = (session: string, proof: string) => fetch(`${base}/api/partner/bookings/${booking.id}/passenger-identities/reveal`, {
      method: "POST", headers: { cookie: session, "content-type": "application/json" },
      body: JSON.stringify({ password: proof, reason: "Verify passenger manifest for service" }) });
    assert.equal((await reveal(otherCookie, password)).status, 404);
    assert.equal((await reveal(cookie, "incorrect-password")).status, 403);
    const authorized = await reveal(cookie, password);
    assert.equal(authorized.status, 200); assert.equal(authorized.headers.get("cache-control"), "no-store");
    assert.equal((await authorized.json() as { data: { identityNumber: string }[] }).data[0]?.identityNumber, passenger.identityNumber);
    const events = await database.administrativeAuditEvent.findMany({ where: { entityId: booking.id } });
    assert.equal(events.length, 1); assert.equal(events[0]?.actorId, owner.id);
    assert.equal(JSON.stringify(events).includes(passenger.identityNumber), false);
    await assert.rejects(database.administrativeAuditEvent.update({ where: { id: events[0]!.id }, data: { detail: "Changed" } }));
    await database.booking.update({ where: { id: booking.id }, data: { passengers: [passenger] } });
    assert.ok((await encryptLegacyPassengerData(false)).eligible >= 1);
    await encryptLegacyPassengerData(true);
    const encrypted = await database.booking.findUniqueOrThrow({ where: { id: booking.id } });
    assert.equal(JSON.stringify(encrypted.passengers).includes(passenger.identityNumber), false);
    assert.equal((await reveal(cookie, password)).status, 200, "backfill preserves identity, without deleting it");
    // A social-only account must establish a credential through the verified
    // password reset flow; the reveal route must never bypass password proof.
    await database.account.deleteMany({ where: { userId: owner.id, providerId: "credential" } });
    await database.account.create({ data: { userId: owner.id, accountId: randomUUID(), providerId: "google" } });
    const setup = await reveal(cookie, password);
    assert.equal(setup.status, 409);
    assert.equal((await setup.json() as { error: string }).error, "PASSWORD_SETUP_REQUIRED");
    const token = randomUUID();
    await database.verification.create({ data: { identifier: `reset-password:${token}`, value: owner.id,
      expiresAt: new Date(Date.now() + 60000) } });
    await auth.api.resetPassword({ body: { token, newPassword: password } });
    const freshCookie = await signIn(owner.email);
    assert.equal((await reveal(freshCookie, password)).status, 200);
  } finally {
    if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
    if (bookingId) await database.booking.deleteMany({ where: { id: bookingId } });
    await cleanupOwnedUsers(database, "deleteMany", { where: { id: { in: users } } });
    await database.partnerCompany.deleteMany({ where: { id: { in: companies } } });
    await database.$disconnect();
  }
});
