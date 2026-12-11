import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { before, after, test } from "node:test";

let db: typeof import("../../database.js").database;
let Service: typeof import("./partner-statement.service.js").PartnerStatementService;
let Notifications: typeof import("../notifications/notification.service.js").NotificationService;
const schema = new URL(process.env["TEST_DATABASE_URL"]!).searchParams.get("schema")!;
before(async () => {
  assert.match(schema, /^fp_test_[a-z0-9_]+$/);
  process.env["REQUIRE_PLATFORM_MFA"] = "false";
  ({ database: db } = await import("../../database.js"));
  ({ PartnerStatementService: Service } = await import("./partner-statement.service.js"));
  ({ NotificationService: Notifications } = await import("../notifications/notification.service.js"));
});
after(async () => { await db?.$disconnect(); });
async function setup() {
  const tag = randomUUID();
  const company = await db.partnerCompany.create({ data: { legalName: `Notice ${tag}`, status: "ACTIVE" } });
  const other = await db.partnerCompany.create({ data: { legalName: `Other ${tag}`, status: "ACTIVE" } });
  async function owner(role: "PLATFORM_ADMIN" | "PARTNER_ADMIN", companyId: string | null) {
    return db.user.create({ data: { name: "Statement fixture", email: `${randomUUID()}@example.invalid`, role, partnerCompanyId: companyId, emailVerified: true } });
  }
  const actor = await owner("PLATFORM_ADMIN", null), observer = await owner("PLATFORM_ADMIN", null);
  const partner = await owner("PARTNER_ADMIN", company.id), outsider = await owner("PARTNER_ADMIN", other.id);
  async function staff(workspace: "PLATFORM" | "PARTNER", permissions = ["statements.view"], bookingScope = "ALL", patch: object = {}) {
    const accessRole = await db.accessRole.create({ data: { name: `Statement ${randomUUID()}`, workspace,
      partnerCompanyId: workspace === "PARTNER" ? company.id : null, permissions, bookingScope } });
    return db.user.create({ data: { name: "Statement staff", email: `${randomUUID()}@example.invalid`, emailVerified: true,
      role: workspace === "PARTNER" ? "PARTNER_STAFF" : "PLATFORM_STAFF", partnerCompanyId: workspace === "PARTNER" ? company.id : null,
      accessRoleId: accessRole.id, ...patch } });
  }
  const partnerStaff = await staff("PARTNER"), platformStaff = await staff("PLATFORM");
  const service = new Service();
  const statement = await service.prepare({ partnerCompanyId: company.id, currencyCode: "USD",
    periodStart: new Date(Date.now() - 3 * 86400000), periodEnd: new Date(Date.now() - 86400000), actorId: actor.id });
  const notices = (user: { id: string }) => db.notification.findMany({ where: { recipientUserId: user.id, category: "STATEMENT" }, orderBy: { createdAt: "asc" } });
  return { company, actor, observer, partner, outsider, partnerStaff, platformStaff, staff, service, statement, notices };
}

test("statement lifecycle sends exactly one event notice to all four eligible roles with working scoped links", async () => {
  const f = await setup(), id = f.statement.id;
  await f.service.transition(id, null, "ISSUE", f.actor.id, null);
  for (const user of [f.partner, f.partnerStaff]) {
    const rows = await f.notices(user); assert.equal(rows.length, 1);
    assert.equal(rows[0]!.deepLink, `/partner/statements?statementId=${id}`);
    assert.equal(rows[0]!.requiredPermission, "statements.view");
    assert.equal(rows[0]!.sourceEntityType, "STATEMENT_EVENT");
  }
  assert.equal((await f.notices(f.outsider)).length, 0); assert.equal((await f.notices(f.observer)).length, 0);
  await assert.rejects(f.service.transition(id, null, "ISSUE", f.actor.id, null));
  assert.equal((await f.notices(f.partner)).length, 1);
  await f.service.transition(id, f.company.id, "DISPUTE", f.partner.id, "Please check these statement entries.");
  await f.service.transition(id, null, "RESOLVE", f.actor.id, "Reviewed all original statement entries.");
  await f.service.transition(id, f.company.id, "ACCEPT", f.partner.id, null);
  for (const user of [f.partner, f.partnerStaff, f.actor, f.observer, f.platformStaff]) {
    const rows = await f.notices(user); assert.equal(rows.length, 2);
    assert.equal(new Set(rows.map(row => row.sourceEntityId)).size, 2);
    for (const row of rows) assert.equal(row.deepLink, `${user.role?.startsWith("PARTNER") ? "/partner" : ""}/statements?statementId=${id}`);
  }
  const event = await db.partnerStatementEvent.findFirstOrThrow({ where: { statementId: id, action: "ISSUE" } });
  await db.partnerStatementEvent.createMany({ data: [{ id: event.id, statementId: id, actorId: f.actor.id, action: "ISSUE" }], skipDuplicates: true });
  assert.equal((await f.notices(f.partnerStaff)).length, 2);
});

test("owner preference does not suppress opted-in staff; each staff and owner preference is respected", async () => {
  const f = await setup(), notifications = new Notifications();
  await notifications.setPreference(f.partner.id, "STATEMENT", false);
  await f.service.transition(f.statement.id, null, "ISSUE", f.actor.id, null);
  assert.equal((await f.notices(f.partner)).length, 0); assert.equal((await f.notices(f.partnerStaff)).length, 1);
  await notifications.setPreference(f.platformStaff.id, "STATEMENT", false);
  await f.service.transition(f.statement.id, f.company.id, "DISPUTE", f.partner.id, "Check the frozen statement lines please.");
  assert.equal((await f.notices(f.platformStaff)).length, 0); assert.equal((await f.notices(f.observer)).length, 1);
  await notifications.setPreference(f.partnerStaff.id, "STATEMENT", false);
  await f.service.transition(f.statement.id, null, "RESOLVE", f.actor.id, "All frozen statement lines were checked.");
  assert.equal((await f.notices(f.partnerStaff)).length, 1); assert.equal((await f.notices(f.partner)).length, 0);
});

test("suspended, expired, unverified, password-reset, archived, unpermitted and assigned-only staff are excluded", async () => {
  const f = await setup();
  const excluded = [
    await f.staff("PARTNER", [], "ALL"), await f.staff("PARTNER", ["statements.view"], "ASSIGNED"),
    await f.staff("PARTNER", ["statements.view"], "ALL", { suspendedAt: new Date() }),
    await f.staff("PARTNER", ["statements.view"], "ALL", { accessExpiresAt: new Date(Date.now() - 1000) }),
    await f.staff("PARTNER", ["statements.view"], "ALL", { emailVerified: false }),
    await f.staff("PARTNER", ["statements.view"], "ALL", { mustChangePassword: true }),
    await f.staff("PARTNER"),
  ];
  await db.accessRole.update({ where: { id: excluded.at(-1)!.accessRoleId! }, data: { archivedAt: new Date() } });
  await f.service.transition(f.statement.id, null, "ISSUE", f.actor.id, null);
  for (const user of excluded) assert.equal((await f.notices(user)).length, 0);
  assert.equal((await f.notices(f.partnerStaff)).length, 1);
  await db.accessRole.update({ where: { id: f.partnerStaff.accessRoleId! }, data: { permissions: [] } });
  await f.service.transition(f.statement.id, f.company.id, "DISPUTE", f.partner.id, "Check the frozen statement lines please.");
  await f.service.transition(f.statement.id, null, "RESOLVE", f.actor.id, "All frozen statement lines were checked.");
  assert.equal((await f.notices(f.partnerStaff)).length, 1);
});

test("suspended Partner companies receive no new Partner statement notices", async () => {
  const f = await setup(); await db.partnerCompany.update({ where: { id: f.company.id }, data: { status: "SUSPENDED" } });
  await f.service.transition(f.statement.id, null, "ISSUE", f.actor.id, null);
  assert.equal((await f.notices(f.partner)).length, 0); assert.equal((await f.notices(f.partnerStaff)).length, 0);
});

test("legacy link compatibility and forward migration retain statement history/read state and archive only an exact duplicate", async () => {
  const f = await setup(); await f.service.transition(f.statement.id, null, "ISSUE", f.actor.id, null);
  const canonical = (await f.notices(f.partner))[0]!, readAt = new Date();
  const legacy = await db.notification.create({ data: { recipientUserId: f.partner.id, category: "STATEMENT", priority: "NORMAL",
    title: "New statement issued", body: "Retained historical notice", deepLink: `/partner/finance/statements/${f.statement.id}`,
    sourceEntityType: "partner_statement", sourceEntityId: f.statement.id, createdAt: canonical.createdAt, readAt } });
  const feed = await new Notifications().list(f.partner.id, { unreadOnly: false, archived: false, category: "STATEMENT" });
  assert.equal(feed.rows.find(row => row.id === legacy.id)!.deepLink, `/partner/statements?statementId=${f.statement.id}`);
  const before = await db.partnerStatement.findUniqueOrThrow({ where: { id: f.statement.id }, include: { lines: true, events: true } });
  const requireDb = createRequire(new URL("../../../../../packages/database/package.json", import.meta.url));
  const { Client } = requireDb("pg"), client = new Client({ connectionString: process.env["TEST_DATABASE_URL"] });
  try {
    await client.connect(); await client.query(`SET search_path TO "${schema}",public`);
    await client.query(readFileSync(new URL("../../../../../packages/database/prisma/migrations/20261028140000_statement_event_notifications/migration.sql", import.meta.url), "utf8"));
  } finally { await client.end(); }
  const after = await db.notification.findUniqueOrThrow({ where: { id: legacy.id } });
  assert.equal(after.deepLink, `/partner/statements?statementId=${f.statement.id}`); assert.equal(after.requiredPermission, "statements.view");
  assert.equal(after.readAt?.getTime(), readAt.getTime()); assert.equal(after.body, legacy.body); assert.ok(after.archivedAt);
  assert.equal((await db.notification.findUniqueOrThrow({ where: { id: canonical.id } })).archivedAt, null);
  assert.deepEqual(await db.partnerStatement.findUniqueOrThrow({ where: { id: f.statement.id }, include: { lines: true, events: true } }), before);
});

test("real sessions across all four roles can read their statement notices and revoked staff lose access", async () => {
  const f = await setup(), { auth } = await import("../../auth.js"), { createApp } = await import("../../app.js");
  const password = "Synthetic-Statement-Access-2026!", hash = await (await auth.$context).password.hash(password);
  for (const user of [f.actor, f.partner, f.partnerStaff, f.platformStaff]) await db.account.create({ data: { userId: user.id, accountId: user.id, providerId: "credential", password: hash } });
  await f.service.transition(f.statement.id, null, "ISSUE", f.actor.id, null);
  await f.service.transition(f.statement.id, f.company.id, "DISPUTE", f.partner.id, "Check these synthetic statement lines.");
  await f.service.transition(f.statement.id, null, "RESOLVE", f.actor.id, "Checked these synthetic statement lines.");
  const other = await f.service.prepare({ partnerCompanyId: f.outsider.partnerCompanyId!, currencyCode: "USD", periodStart: new Date(Date.now() - 3 * 86400000), periodEnd: new Date(Date.now() - 86400000), actorId: f.actor.id });
  await f.service.transition(other.id, null, "ISSUE", f.actor.id, null);
  const server = createApp({ rateLimiter: (_req, _res, next) => next() }).listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    for (const user of [f.actor, f.partner, f.partnerStaff, f.platformStaff]) {
      const login = await fetch(`${base}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:3000" }, body: JSON.stringify({ email: user.email, password }) });
      assert.equal(login.status, 200, await login.clone().text());
      const cookie = login.headers.getSetCookie().map(value => value.split(";")[0]).join("; "), headers = { cookie };
      const feed = await fetch(`${base}/api/notifications?category=STATEMENT`, { headers }); assert.equal(feed.status, 200, await feed.clone().text());
      const rows = (await feed.json() as { data: { rows: { deepLink: string }[] } }).data.rows;
      const partnerMode = user.role?.startsWith("PARTNER");
      assert.equal(rows.length, partnerMode ? 2 : 1);
      assert.ok(rows.every(row => row.deepLink === `${partnerMode ? "/partner" : ""}/statements?statementId=${f.statement.id}`));
      const detail = await fetch(`${base}/api/${partnerMode ? "partner" : "platform"}/statements/${f.statement.id}`, { headers }); assert.equal(detail.status, 200, await detail.clone().text());
      if (partnerMode) assert.ok([403, 404].includes((await fetch(`${base}/api/partner/statements/${other.id}`, { headers })).status));
      if (user.id === f.partnerStaff.id) {
        await db.accessRole.update({ where: { id: user.accessRoleId! }, data: { permissions: [] } });
        assert.equal((await fetch(`${base}/api/partner/statements/${f.statement.id}`, { headers })).status, 403);
        const revoked = await fetch(`${base}/api/notifications?category=STATEMENT`, { headers });
        assert.equal(revoked.status, 200); assert.equal((await revoked.json() as { data: { rows: unknown[] } }).data.rows.length, 0);
      }
    }
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
});
