import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
const url = process.env["TEST_DATABASE_URL"];
test("Platform staff are subject to the same mandatory MFA policy as owners", { skip: !url || !/^fp_test_/.test(new URL(url).searchParams.get("schema") ?? "") }, async () => {
  process.env["DATABASE_URL"] = url!; process.env["REQUIRE_PLATFORM_MFA"] = "true";
  const { database } = await import("../../database.js"), { auth } = await import("../../auth.js"), { createApp } = await import("../../app.js");
  const role = await database.accessRole.create({ data: { workspace: "PLATFORM", name: `MFA observer ${randomUUID()}`, permissions: ["overview.view"] } });
  const user = await database.user.create({ data: { name: "Fictional MFA staff", email: `mfa-staff-${randomUUID()}@example.invalid`, emailVerified: true, role: "PLATFORM_STAFF", accessRoleId: role.id } });
  const password = "Fictional-MFA-staff-password-2026!";
  await database.account.create({ data: { userId: user.id, accountId: user.id, providerId: "credential", password: await (await auth.$context).password.hash(password) } });
  await database.authRateLimit.deleteMany({});
  const server = createApp({ rateLimiter: (_req, _res, next) => next() }).listen(0, "127.0.0.1"); await once(server, "listening"); const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    const login = await fetch(base + "/api/auth/sign-in/email", { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:3000" }, body: JSON.stringify({ email: user.email, password }) });
    assert.equal(login.status, 200, await login.clone().text());
    const cookie = login.headers.getSetCookie().map(s => s.split(";")[0]).join("; ");
    const denied = await fetch(base + "/api/platform/overview", { headers: { cookie } }); assert.equal(denied.status, 403); assert.equal((await denied.json() as { error: string }).error, "MFA_REQUIRED");
    const context = await fetch(base + "/api/access-context", { headers: { cookie } }); assert.equal(context.status, 200); assert.equal((await context.json() as { data: { mfaRequired: boolean } }).data.mfaRequired, true);
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); await database.$disconnect(); }
});
