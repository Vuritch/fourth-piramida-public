import { cleanupOwnedUsers } from "./test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";

const testUrl = process.env["TEST_DATABASE_URL"];
const isolated = Boolean(testUrl && /^fp_test_[a-z0-9_]+$/.test(new URL(testUrl).searchParams.get("schema") ?? ""));

test("recovery privacy, shared account quotas and company profile permissions", { skip: !isolated }, async t => {
  if (!testUrl) throw new Error("An isolated TEST_DATABASE_URL is required.");
  process.env["DATABASE_URL"] = testUrl;
  process.env["SMTP_HOST"] = "127.0.0.1";
  process.env["SMTP_PORT"] = "1025";
  process.env["SMTP_FROM"] = "auth-security-test@example.invalid";
  const { database } = await import("./database.js");
  const { auth, createAuth } = await import("./auth.js");
  const { createApp } = await import("./app.js");
  const { env } = await import("./env.js");
  const { openData } = await import("./sealed-data.js");
  const { PrismaPartnerCompanyContextRepository } = await import("./modules/partner-workspace/prisma-partner-company-context.repository.js");
  const { PartnerCompanyContextService } = await import("./modules/partner-workspace/partner-company-context.service.js");
  const { PartnerCompanyWorkspaceBlockedError } = await import("./modules/partner-workspace/partner-company-access.service.js");
  const suffix = randomUUID(), email = `auth-security-${suffix}@example.invalid`;
  const password = "security-test-password-12345", nextPassword = "updated-security-password-12345";
  let companyId: string | undefined, otherCompanyId: string | undefined, userId: string | undefined;
  const startedAt = new Date(), server = createServer(createApp());
  const bucket = createHash("sha256").update(`fourth-piramida:auth-rate-limit:pwd-reset-account:${email}`).digest("hex");
  let cookie = "";
  try {
    if (!await database.platformLanguage.findFirst({ where: { isDefault: true } })) {
      await database.platformLanguage.upsert({ where: { code: "en" },
        create: { code: "en", nativeName: "English", name: "English", isEnabled: true, isDefault: true },
        update: { isEnabled: true, isDefault: true } });
    }
    await database.authRateLimit.deleteMany();
    companyId = (await database.partnerCompany.create({ data: { legalName: `Security agency ${suffix}`, status: "ACTIVE" } })).id;
    otherCompanyId = (await database.partnerCompany.create({ data: { legalName: `Other agency ${suffix}`, status: "ACTIVE" } })).id;
    userId = (await database.user.create({ data: { name: "Security Partner", email, emailVerified: true,
      role: "PARTNER_ADMIN", partnerCompanyId: companyId } })).id;
    await database.account.create({ data: { userId, accountId: userId, providerId: "credential",
      password: await (await auth.$context).password.hash(password) } });
    server.listen(0, "127.0.0.1"); await once(server, "listening");
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const post = (path: string, body: unknown, authenticated = false) => fetch(base + path,
      { method: "POST", headers: { "content-type": "application/json", origin: env.WEB_ORIGIN,
        ...(authenticated ? { cookie } : {}) }, body: JSON.stringify(body) });
    const queued = async () => (await database.outboundMail.findMany({ where: { createdAt: { gte: startedAt }, envelope: { not: null } } }))
      .map(row => JSON.parse(openData(row.envelope!, "mail-outbox")) as { to: string; body: string })
      .filter(mail => mail.to.toLowerCase() === email);
    const sessions = () => database.session.count({ where: { userId: userId! } });

    await t.test("known and unknown recovery requests have identical successful responses", async () => {
      const missing = await post("/api/auth-recovery/request-password-reset", { email: `missing-${suffix}@example.invalid` });
      const known = await post("/api/auth-recovery/request-password-reset", { email: `  ${email.toUpperCase()}  ` });
      assert.equal(missing.status, 200); assert.equal(known.status, 200);
      const body = await known.json() as { data: { message: string } }; assert.deepEqual(await missing.json(), body);
      assert.match(body.data.message, /^If an account exists/);
      assert.equal((await queued()).length, 1);
    });

    await t.test("standard and custom recovery share the account quota", async () => {
      const unknown = await post("/api/auth/request-password-reset", { email: `unknown-${suffix}@example.invalid` });
      const known = await post("/api/auth/request-password-reset", { email: email.toUpperCase() });
      assert.equal(unknown.status, 200); assert.equal(known.status, 200);
      assert.deepEqual(await unknown.json(), await known.json());
      assert.equal((await queued()).length, 2);
    });

    await t.test("concurrent requests across auth instances queue at most five emails per account", async () => {
      const replica = createAuth();
      const results = await Promise.all(Array.from({ length: 20 }, (_, index) =>
        (index % 2 ? replica : auth).api.requestPasswordReset({ body: { email, redirectTo: `${env.WEB_ORIGIN}/reset-password` } })));
      assert.ok(results.every(result => result.status === true));
      assert.equal((await queued()).length, 5);
      const record = await database.authRateLimit.findUniqueOrThrow({ where: { key: bucket } });
      assert.equal(record.attempts, 22);
      assert.match(record.key, /^[0-9a-f]{64}$/); assert.ok(!record.key.includes(email));
    });

    await t.test("quota does not lock login or sessions, and existing reset links remain usable once", async () => {
      const signIn = await post("/api/auth/sign-in/email", { email, password });
      assert.equal(signIn.status, 200); cookie = signIn.headers.getSetCookie().map(value => value.split(";", 1)[0]).join("; ");
      assert.equal(await sessions(), 1);
      const response = await post("/api/auth-recovery/request-password-reset", { email });
      assert.equal(response.status, 200); assert.equal((await queued()).length, 5); assert.equal(await sessions(), 1);
      const link = (await queued())[0]!.body.match(/https?:\/\/[^\s]+/)?.[0]; assert.ok(link);
      const token = new URL(link).pathname.split("/").at(-1); assert.ok(token);
      assert.equal((await post("/api/auth/reset-password", { token, newPassword: nextPassword })).status, 200);
      assert.equal(await sessions(), 0);
      assert.equal((await post("/api/auth/reset-password", { token, newPassword: password })).status, 400);
      assert.equal((await post("/api/auth/sign-in/email", { email, password })).status, 401);
      const updated = await post("/api/auth/sign-in/email", { email, password: nextPassword }); assert.equal(updated.status, 200);
      cookie = updated.headers.getSetCookie().map(value => value.split(";", 1)[0]).join("; ");
    });

    await t.test("account quota permits recovery again when its window expires", async () => {
      await database.authRateLimit.update({ where: { key: bucket }, data: { expiresAt: new Date(0) } });
      assert.equal((await post("/api/auth-recovery/request-password-reset", { email })).status, 200);
      assert.equal((await queued()).length, 6);
      assert.equal((await database.authRateLimit.findUniqueOrThrow({ where: { key: bucket } })).attempts, 1);
    });

    await t.test("invalid recovery input and foreign-origin requests remain rejected", async () => {
      assert.equal((await post("/api/auth-recovery/request-password-reset", { email: "not-an-email" })).status, 400);
      const rejected = await fetch(base + "/api/auth-recovery/request-password-reset", { method: "POST",
        headers: { "content-type": "application/json", origin: "https://attacker.example.invalid", "sec-fetch-site": "cross-site" },
        body: JSON.stringify({ email }) });
      assert.equal(rejected.status, 403);
    });

    for (const status of ["ACTIVE", "DRAFT", "PENDING_REVIEW", "CHANGES_REQUESTED", "SUSPENDED", "REJECTED", "ARCHIVED"] as const) {
      await t.test(`${status} profile mutation follows workspace permission`, async () => {
        await database.partnerCompany.update({ where: { id: companyId! }, data: { status } });
        const before = await database.partnerCompany.findUniqueOrThrow({ where: { id: companyId! } });
        const response = await fetch(base + "/api/partner/me", { method: "PATCH", headers: { cookie, origin: env.WEB_ORIGIN,
          "content-type": "application/json" }, body: JSON.stringify({ displayName: `Profile ${status}` }) });
        const blocked = ["SUSPENDED", "REJECTED", "ARCHIVED"].includes(status);
        assert.equal(response.status, blocked ? 403 : 200);
        if (blocked) assert.equal((await response.json() as { error: string }).error, "PARTNER_WORKSPACE_BLOCKED");
        assert.equal((await database.partnerCompany.findUniqueOrThrow({ where: { id: companyId! } })).displayName,
          blocked ? before.displayName : `Profile ${status}`);
        assert.equal((await fetch(base + "/api/partner/me", { headers: { cookie } })).status, 200);
        assert.equal((await database.partnerCompany.findUniqueOrThrow({ where: { id: otherCompanyId! } })).displayName, null);
      });
    }

    await t.test("company suspension between validation and update prevents the write atomically", async () => {
      await database.partnerCompany.update({ where: { id: companyId! }, data: { status: "ACTIVE", displayName: "Before race" } });
      const original = new PrismaPartnerCompanyContextRepository();
      const service = new PartnerCompanyContextService({ findById: id => original.findById(id),
        async updateProfile(id, input) {
          await database.partnerCompany.update({ where: { id }, data: { status: "SUSPENDED" } });
          return original.updateProfile(id, input);
        } });
      await assert.rejects(service.updateOwnProfile(companyId, { displayName: "Forbidden race edit" }),
        error => error instanceof PartnerCompanyWorkspaceBlockedError && error.status === "SUSPENDED");
      assert.equal((await database.partnerCompany.findUniqueOrThrow({ where: { id: companyId! } })).displayName, "Before race");
    });

    await t.test("profile cannot change its company identity or elevate its role", async () => {
      await database.partnerCompany.update({ where: { id: companyId! }, data: { status: "ACTIVE" } });
      const response = await fetch(base + "/api/partner/me", { method: "PATCH", headers: { cookie, origin: env.WEB_ORIGIN,
        "content-type": "application/json" }, body: JSON.stringify({ partnerCompanyId: otherCompanyId, role: "PLATFORM_ADMIN", displayName: "Injected" }) });
      assert.equal(response.status, 400);
      assert.equal((await database.user.findUniqueOrThrow({ where: { id: userId! } })).role, "PARTNER_ADMIN");
    });
  } finally {
    server.closeAllConnections();
    if (server.listening) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await database.outboundMail.deleteMany({ where: { createdAt: { gte: startedAt } } });
    if (userId) { await database.verification.deleteMany({ where: { value: userId } }); await cleanupOwnedUsers(database, "delete", { where: { id: userId } }); }
    await database.partnerCompany.deleteMany({ where: { id: { in: [companyId, otherCompanyId].filter((id): id is string => Boolean(id)) } } });
    await database.authRateLimit.deleteMany();
    await database.$disconnect();
  }
});
