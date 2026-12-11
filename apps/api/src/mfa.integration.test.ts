import { cleanupOwnedUsers } from "./test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";

function totp(uri: string): string {
  const encoded = new URL(uri).searchParams.get("secret")!;
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = [...encoded.replace(/=+$/, "").toUpperCase()].map((char) => alphabet.indexOf(char).toString(2).padStart(5, "0")).join("");
  const secret = Buffer.from(bits.match(/.{8}/g)!.map((part) => parseInt(part, 2)));
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const hash = createHmac("sha1", secret).update(counter).digest();
  const offset = hash[hash.length - 1]! & 15;
  return ((hash.readUInt32BE(offset) & 0x7fffffff) % 1000000).toString().padStart(6, "0");
}

test("Platform MFA requires enrollment, challenges sign-in, and consumes recovery codes once", async () => {
  assert.match(new URL(process.env["TEST_DATABASE_URL"]!).searchParams.get("schema") ?? "", /^fp_test_[a-z0-9_]+$/);
  process.env["REQUIRE_PLATFORM_MFA"] = "true";
  const { database } = await import("./database.js");
  const { auth } = await import("./auth.js");
  const { createApp } = await import("./app.js");
  const password = "isolated-mfa-test-password";
  const user = await database.user.create({ data: { name: "MFA fixture", email: `${randomUUID()}@example.invalid`,
    role: "PLATFORM_ADMIN", emailVerified: true } });
  await database.account.create({ data: { userId: user.id, accountId: user.id, providerId: "credential", password: await (await auth.$context).password.hash(password) } });
  const server = createServer(createApp());
  const jar = new Map<string, string>();
  try {
    server.listen(0, "127.0.0.1"); await once(server, "listening");
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    async function request(path: string, body?: unknown) {
      const response = await fetch(`${base}${path}`, { method: body ? "POST" : "GET",
        headers: { "content-type": "application/json", origin: process.env["WEB_ORIGIN"] ?? "http://localhost:3000",
          cookie: [...jar].map(([name, value]) => `${name}=${value}`).join("; ") }, ...(body ? { body: JSON.stringify(body) } : {}) });
      for (const cookie of response.headers.getSetCookie()) {
        const item = cookie.split(";", 1)[0]!; const index = item.indexOf("=");
        if (/max-age=0/i.test(cookie)) jar.delete(item.slice(0, index)); else jar.set(item.slice(0, index), item.slice(index + 1));
      }
      return response;
    }
    assert.equal((await request("/api/auth/sign-in/email", { email: user.email, password })).status, 200);
    const previousCookie = [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
    jar.clear();
    assert.equal((await request("/api/auth/sign-in/email", { email: user.email, password })).status, 200);
    assert.equal((await request("/api/platform/catalog/products")).status, 403);
    assert.equal((await request("/api/security-policy")).status, 200);
    const setup = await request("/api/auth/two-factor/enable", { password });
    assert.equal(setup.status, 200);
    const credentials = await setup.json() as { totpURI: string; backupCodes: string[] };
    assert.ok(credentials.backupCodes.length);
    assert.equal((await database.user.findUniqueOrThrow({ where: { id: user.id } })).twoFactorEnabled, false);
    assert.equal((await request("/api/auth/two-factor/verify-totp", { code: totp(credentials.totpURI) })).status, 200);
    assert.equal((await request("/api/platform/catalog/products")).status, 200);
    assert.equal((await fetch(`${base}/api/platform/catalog/products`, { headers: { cookie: previousCookie } })).status, 401,
      "an existing password-only session must be revoked on enrollment");
    await request("/api/auth/sign-out", {}); jar.clear();
    const challenge = await request("/api/auth/sign-in/email", { email: user.email, password });
    assert.equal(challenge.status, 200); assert.equal((await challenge.json() as { twoFactorRedirect: boolean }).twoFactorRedirect, true);
    assert.equal((await request("/api/platform/catalog/products")).status, 401);
    assert.equal((await request("/api/auth/two-factor/verify-totp", { code: "invalid" })).status, 401);
    assert.equal((await request("/api/auth/two-factor/verify-backup-code", { code: credentials.backupCodes[0] })).status, 200);
    assert.equal((await request("/api/platform/catalog/products")).status, 200);
    await request("/api/auth/sign-out", {}); jar.clear();
    await request("/api/auth/sign-in/email", { email: user.email, password });
    assert.notEqual((await request("/api/auth/two-factor/verify-backup-code", { code: credentials.backupCodes[0] })).status, 200);
    assert.equal((await request("/api/auth/two-factor/verify-totp", { code: totp(credentials.totpURI) })).status, 200);
    assert.equal(await database.administrativeAuditEvent.count({ where: { entityId: user.id, action: "MFA_ENABLED" } }), 1);
  } finally {
    if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
    await cleanupOwnedUsers(database, "delete", { where: { id: user.id } }); await database.$disconnect();
  }
});
