import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
const testUrl = process.env["TEST_DATABASE_URL"];
test("Staff roles: real sessions, tenant and assignment boundaries, lifecycle and owner invariants", { skip: !testUrl || !/^fp_test_/.test(new URL(testUrl).searchParams.get("schema") ?? "") }, async t => {
  process.env["DATABASE_URL"] = testUrl!; process.env["REQUIRE_PLATFORM_MFA"] = "false";
  const { database: db } = await import("../../database.js"), { auth } = await import("../../auth.js"), { createApp } = await import("../../app.js");
  const password = "Fictional-staff-test-password-2026!", hash = await (await auth.$context).password.hash(password);
  const company = await db.partnerCompany.create({ data: { legalName: `Staff company ${randomUUID()}`, status: "ACTIVE" } }), other = await db.partnerCompany.create({ data: { legalName: `Other staff company ${randomUUID()}`, status: "ACTIVE" } });
  async function owner(role: "PLATFORM_ADMIN" | "PARTNER_ADMIN", partnerCompanyId: string | null) { const user = await db.user.create({ data: { name: "Fictional owner", email: `owner-${randomUUID()}@example.invalid`, emailVerified: true, role, partnerCompanyId } }); await db.account.create({ data: { userId: user.id, accountId: user.id, providerId: "credential", password: hash } }); return user; }
  const admin = await owner("PLATFORM_ADMIN", null), agency = await owner("PARTNER_ADMIN", company.id), secondOwner = await owner("PARTNER_ADMIN", company.id), outsider = await owner("PARTNER_ADMIN", other.id);
  const server = createApp({ rateLimiter: (_req, _res, next) => next() }).listen(0, "127.0.0.1"); await once(server, "listening"); const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  async function login(email: string, supplied = password) { await db.authRateLimit.deleteMany({}); const response = await fetch(`${base}/api/auth/sign-in/email`, { method: "POST", headers: { origin: "http://localhost:3000", "content-type": "application/json" }, body: JSON.stringify({ email, password: supplied }) }); assert.equal(response.status, 200, await response.clone().text()); return response.headers.getSetCookie().map(c => c.split(";")[0]).join("; "); }
  const call = (path: string, cookie: string, method = "GET", body?: unknown) => fetch(base + path, { method, headers: { cookie, origin: "http://localhost:3000", "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  async function data<T>(response: Response, status = 200): Promise<T> { assert.equal(response.status, status, await response.clone().text()); return (await response.json() as { data: T }).data; }
  const adminCookie = await login(admin.email), ownerCookie = await login(agency.email), otherCookie = await login(outsider.email);
  let role = { id: "", version: 1 }, staffId = "", staffEmail = "", staffCookie = "", bookingId = "", hiddenId = "";
  const roleBody = { name: `Booking staff ${randomUUID()}`, description: "Fictional scoped staff", permissions: ["overview.view", "tours.view", "bookings.view", "bookings.create", "bookings.edit", "bookings.submit", "bookings.documents", "collections.view", "disputes.view", "reports.view"], bookingScope: "ASSIGNED" };
  try {
    await t.test("owners create scoped roles, dependency previews and staff without new companies", async () => {
      const preview = await data<{ dependenciesAdded: string[] }>(await call("/api/partner/roles/preview", ownerCookie, "POST", { ...roleBody, permissions: ["bookings.edit"] })); assert.ok(preview.dependenciesAdded.includes("bookings.view"));
      role = await data(await call("/api/partner/roles", ownerCookie, "POST", roleBody), 201);
      assert.equal((await call("/api/partner/roles", otherCookie, "PATCH", {})).status, 404);
      const before = await db.partnerCompany.count(); staffEmail = `staff-${randomUUID()}@example.invalid`;
      const user = await data<{ id: string }>(await call("/api/partner/users", ownerCookie, "POST", { name: "Booking teammate", email: staffEmail, accessRoleId: role.id, accessExpiresAt: null, temporaryPassword: password }), 201); staffId = user.id;
      assert.equal(await db.partnerCompany.count(), before);
      const stored = await db.user.findUniqueOrThrow({ where: { id: staffId } }); assert.equal(stored.role, "PARTNER_STAFF"); assert.equal(stored.partnerCompanyId, company.id); assert.equal(stored.mustChangePassword, true); assert.equal(stored.emailVerified, false);
      assert.equal((await call("/api/partner/users", otherCookie, "POST", { name: "Wrong tenant", email: `wrong-${randomUUID()}@example.invalid`, accessRoleId: role.id, accessExpiresAt: null, temporaryPassword: password })).status, 404);
      await db.user.update({ where: { id: staffId }, data: { emailVerified: true } }); staffCookie = await login(staffEmail);
      assert.equal((await call("/api/partner/bookings/drafts", staffCookie)).status, 403);
      const access = await data<{ mustChangePassword: boolean }>(await call("/api/access-context", staffCookie)); assert.equal(access.mustChangePassword, true);
      await data(await call("/api/staff-password", staffCookie, "POST", { currentPassword: password, newPassword: password + "New!" }));
      assert.equal((await call("/api/partner/bookings/drafts", staffCookie)).status, 401);
      staffCookie = await login(staffEmail, password + "New!");
    });
    await t.test("API and query scopes exclude unassigned bookings and related records before counts", async () => {
      const own = await db.booking.create({ data: { partnerCompanyId: company.id, createdByUserId: staffId, updatedByUserId: staffId, serviceDate: new Date("2026-10-20T00:00:00Z") } }); bookingId = own.id;
      hiddenId = (await db.booking.create({ data: { partnerCompanyId: company.id, createdByUserId: agency.id, updatedByUserId: agency.id, leadGuestName: "Hidden staff guest", serviceDate: new Date("2026-10-20T00:00:00Z") } })).id;
      assert.equal(await db.bookingStaffAssignment.count({ where: { bookingId, userId: staffId } }), 1);
      const drafts = await data<{ id: string }[]>(await call("/api/partner/bookings/drafts", staffCookie)); assert.deepEqual(drafts.map(b => b.id), [bookingId]);
      await data(await call(`/api/partner/bookings/drafts/${bookingId}`, staffCookie));
      assert.equal((await call(`/api/partner/bookings/drafts/${hiddenId}`, staffCookie)).status, 404);
      assert.equal((await call(`/api/partner/bookings/drafts/${bookingId}`, otherCookie)).status, 404);
      assert.equal((await call("/api/partner/users", staffCookie)).status, 403);
      assert.equal((await call("/api/platform/partners", staffCookie)).status, 403);
      assert.equal((await call("/api/partner/bookings/partner-ledger", staffCookie)).status, 403);
      assert.equal((await call("/api/partner/wallet/accounts/self", staffCookie)).status, 403);
      assert.equal((await call("/api/partner/roles", ownerCookie, "POST", { ...roleBody, name: "Invalid assigned finance", permissions: ["finance.view"] })).status, 400);
      const search = await data<unknown[]>(await call("/api/partner/search?q=Hidden", staffCookie)); assert.deepEqual(search, []);
      const report = await data<{ bookingStates: { count: number }[]; ledgerActivity: unknown[]; closingBalances: unknown[] }>(await call("/api/partner/reports/summary?from=2026-10-01&to=2026-10-31", staffCookie));
      assert.equal(report.bookingStates.reduce((sum, row) => sum + row.count, 0), 1); assert.deepEqual(report.ledgerActivity, []); assert.deepEqual(report.closingBalances, []);
      assert.equal((await call("/api/partner/reports/summary?from=2026-10-01&to=2026-10-31&format=csv", staffCookie)).status, 403);
      assert.equal((await call(`/api/partner/bookings/drafts/${hiddenId}/documents`, staffCookie)).status, 404);
    });
    await t.test("disputes and notifications respect assignments and disappear after access is removed", async () => {
      const visible = await db.dispute.create({ data: { partnerCompanyId: company.id, targetType: "BOOKING", targetId: bookingId, subject: "Visible dispute", reason: "Fictional visibility regression", openedByUserId: agency.id } });
      const hidden = await db.dispute.create({ data: { partnerCompanyId: company.id, targetType: "BOOKING", targetId: hiddenId, subject: "Hidden dispute", reason: "Fictional visibility regression", openedByUserId: agency.id } });
      const derived = await db.dispute.update({ where: { id: visible.id }, data: { bookingId: hiddenId } }); assert.equal(derived.bookingId, bookingId);
      await assert.rejects(db.dispute.update({ where: { id: visible.id }, data: { targetId: hiddenId } }), /immutable/);
      const disputes = await data<{ id: string }[]>(await call("/api/partner/disputes", staffCookie)); assert.deepEqual(disputes.map(d => d.id), [visible.id]);
      assert.equal((await call(`/api/partner/disputes/${hidden.id}`, staffCookie)).status, 404);
      const notifications = await db.notification.createMany({ data: [bookingId, hiddenId].map(id => ({ recipientUserId: staffId, category: "BOOKING", title: "Scoped booking notice", body: "Fictional notice", deepLink: `/partner/bookings?bookingId=${id}`, sourceEntityType: "BOOKING", sourceEntityId: id })) }); assert.equal(notifications.count, 1);
      const feed = await data<{ rows: { id: string }[]; unreadCount: number }>(await call("/api/notifications", staffCookie)); assert.ok(feed.rows.length >= 1);
      const summary = await data(await call("/api/partner/navigation-summary", staffCookie));
      assert.deepEqual(summary, { notifications: feed.unreadCount, approvals: 0, disputes: 1, topUps: 0, payouts: 0 });
      assert.equal((await call("/api/platform/navigation-summary", staffCookie)).status, 403);
      assert.equal((await call("/api/partner/navigation-summary", "")).status, 401);
      await db.bookingStaffAssignment.deleteMany({ where: { bookingId, userId: staffId } });
      const removed = await data<{ rows: { id: string }[]; unreadCount: number }>(await call("/api/notifications", staffCookie)); assert.deepEqual(removed.rows, []); assert.equal(removed.unreadCount, 0);
      assert.deepEqual(await data(await call("/api/partner/navigation-summary", staffCookie)), { notifications: 0, approvals: 0, disputes: 0, topUps: 0, payouts: 0 });
      await db.bookingStaffAssignment.create({ data: { bookingId, userId: staffId, assignedByUserId: agency.id } });
    });
    await t.test("owners replace assignments while other partners and staff cannot", async () => {
      const assignmentPath = `/api/partner/bookings/${hiddenId}/staff-assignments`;
      assert.equal((await call(`/api/platform/bookings/${hiddenId}/staff-assignments`, ownerCookie)).status, 403);
      const colleague = await db.user.create({ data: { name: "Second booking assignee", email: `colleague-${randomUUID()}@example.invalid`, role: "PARTNER_STAFF", partnerCompanyId: company.id, accessRoleId: role.id } });
      await data(await call(assignmentPath, ownerCookie, "PUT", { userIds: [staffId, colleague.id] }));
      assert.equal(await db.bookingStaffAssignment.count({ where: { bookingId: hiddenId } }), 2);
      assert.equal((await call(assignmentPath, staffCookie, "PUT", { userIds: [staffId] })).status, 403);
      assert.equal((await call(assignmentPath, otherCookie, "PUT", { userIds: [staffId] })).status, 404);
      await data(await call(assignmentPath, ownerCookie, "PUT", { userIds: [staffId] }));
      await data(await call(`/api/partner/bookings/drafts/${hiddenId}`, staffCookie));
      await data(await call(assignmentPath, ownerCookie, "PUT", { userIds: [] }));
      assert.equal((await call(`/api/partner/bookings/drafts/${hiddenId}`, staffCookie)).status, 404);
    });
    await t.test("suspension and expiry are checked on requests; extending expiry keeps suspension", async () => {
      await db.user.update({ where: { id: staffId }, data: { accessExpiresAt: new Date(Date.now() - 1000) } });
      assert.equal((await call("/api/partner/bookings/drafts", staffCookie)).status, 403);
      await db.user.update({ where: { id: staffId }, data: { accessExpiresAt: new Date(Date.now() + 86400000), suspendedAt: new Date() } });
      assert.equal((await call("/api/partner/bookings/drafts", staffCookie)).status, 403);
      await db.user.update({ where: { id: staffId }, data: { suspendedAt: null } });
      assert.equal((await call("/api/partner/bookings/drafts", staffCookie)).status, 200);
    });
    await t.test("live streams stop on expiry and queued business mail rechecks assignments", async () => {
      const stream = await fetch(base + "/api/notifications/stream", { headers: { cookie: staffCookie }, signal: AbortSignal.timeout(25000) });
      assert.equal(stream.status, 200); const reader = stream.body!.getReader();
      const decoder = new TextDecoder(); let events = "";
      while (!events.includes("event: sync")) { const next = await reader.read(); assert.equal(next.done, false); events += decoder.decode(next.value); }
      await db.user.update({ where: { id: staffId }, data: { accessExpiresAt: new Date(Date.now() - 1) } });
      while (!events.includes("event: access-revoked")) { const next = await reader.read(); if (next.done) break; events += decoder.decode(next.value); }
      assert.match(events, /event: access-revoked/); await reader.cancel();
      await db.user.update({ where: { id: staffId }, data: { accessExpiresAt: null } });
      const { sealData } = await import("../../sealed-data.js"), { deliverQueuedMail } = await import("../../mail.js");
      await db.bookingStaffAssignment.deleteMany({ where: { bookingId, userId: staffId } });
      const mail = await db.outboundMail.create({ data: { envelope: sealData(JSON.stringify({ to: staffEmail, subject: "Booking activity", body: "Fictional private booking notice", classification: "BUSINESS", accessUserId: staffId, accessPermission: "bookings.view", accessBookingId: bookingId }), "mail-outbox"), expiresAt: new Date(Date.now() + 600000) } });
      const sent: string[] = []; await deliverQueuedMail(async message => { sent.push(message.id); }, 100);
      assert.equal(sent.includes(mail.id), false);
      const stored = await db.outboundMail.findUniqueOrThrow({ where: { id: mail.id } }); assert.equal(stored.status, "EXPIRED"); assert.equal(stored.envelope, null); assert.equal(stored.lastError, "RecipientAccessRevoked");
      await db.bookingStaffAssignment.create({ data: { bookingId, userId: staffId, assignedByUserId: agency.id } });
    });
    await t.test("role versioning, impact, deletion conflicts and session revocation", async () => {
      const preview = await data<{ affectedUsers: number }>(await call("/api/partner/roles/preview", ownerCookie, "POST", { ...roleBody, roleId: role.id, expectedVersion: 1 })); assert.equal(preview.affectedUsers, 2);
      assert.equal((await call(`/api/partner/roles/${role.id}`, ownerCookie, "DELETE", { expectedVersion: 1 })).status, 409);
      role = await data(await call(`/api/partner/roles/${role.id}`, ownerCookie, "PATCH", { ...roleBody, expectedVersion: 1, permissions: ["bookings.view"] })); assert.equal(role.version, 2);
      assert.equal((await call(`/api/partner/roles/${role.id}`, ownerCookie, "PATCH", { ...roleBody, expectedVersion: 1 })).status, 409);
      assert.equal((await call("/api/partner/bookings/drafts", staffCookie)).status, 401);
    });
    await t.test("role duplication, invitation impact, resend, revocation and deletion conflicts", async () => {
      const copy = await data<{ id: string; version: number }>(await call(`/api/partner/roles/${role.id}/duplicate`, ownerCookie, "POST", { name: "Temporary invitation role" }), 201);
      const body = { name: "Invited reviewer", email: `reviewer-${randomUUID()}@example.invalid`, accessRoleId: copy.id, accessExpiresAt: null };
      const invitation = await data<{ id: string; invitationUrl: string }>(await call("/api/partner/staff-invitations", ownerCookie, "POST", body), 201);
      const preview = await data<{ affectedUsers: number; affectedInvitations: number }>(await call("/api/partner/roles/preview", ownerCookie, "POST", { name: "Temporary invitation role", permissions: ["bookings.view"], bookingScope: "ASSIGNED", roleId: copy.id, expectedVersion: copy.version }));
      assert.equal(preview.affectedUsers, 0); assert.equal(preview.affectedInvitations, 1);
      assert.equal((await call(`/api/partner/roles/${copy.id}`, ownerCookie, "DELETE", { expectedVersion: copy.version })).status, 409);
      assert.equal((await call("/api/partner/users", ownerCookie, "POST", { ...body, temporaryPassword: password })).status, 409);
      const resent = await data<{ id: string; invitationUrl: string }>(await call(`/api/partner/staff-invitations/${invitation.id}/resend`, ownerCookie, "POST", {}));
      const oldToken = new URL(invitation.invitationUrl).searchParams.get("token"), token = new URL(resent.invitationUrl).searchParams.get("token");
      assert.notEqual(token, oldToken); assert.equal((await call(`/api/staff-invitations?token=${oldToken}`, "")).status, 410);
      await data(await call(`/api/partner/staff-invitations/${resent.id}/revoke`, ownerCookie, "POST", {}));
      assert.equal((await call(`/api/staff-invitations?token=${token}`, "")).status, 410);
      await data(await call(`/api/partner/roles/${copy.id}`, ownerCookie, "DELETE", { expectedVersion: copy.version }));
      assert.equal((await db.accessRole.findUniqueOrThrow({ where: { id: copy.id } })).archivedAt !== null, true);
    });
    await t.test("invitation acceptance is single use and preserves its partner and expiry", async () => {
      const email = `invited-${randomUUID()}@example.invalid`, expiry = new Date(Date.now() + 86400000).toISOString();
      const invitation = await data<{ id: string; invitationUrl: string }>(await call("/api/partner/staff-invitations", ownerCookie, "POST", { name: "Invited teammate", email, accessRoleId: role.id, accessExpiresAt: expiry }), 201);
      const token = new URL(invitation.invitationUrl).searchParams.get("token")!;
      const accepted = await data<{ id: string }>(await call("/api/staff-invitations/accept", "", "POST", { token, password }), 201);
      const stored = await db.user.findUniqueOrThrow({ where: { id: accepted.id } }); assert.equal(stored.partnerCompanyId, company.id); assert.equal(stored.role, "PARTNER_STAFF"); assert.equal(stored.accessExpiresAt?.toISOString(), expiry); assert.equal(stored.mustChangePassword, false);
      assert.equal((await call("/api/staff-invitations/accept", "", "POST", { token, password })).status, 410);
    });
    await t.test("platform staff use the platform workspace without inheriting owner powers", async () => {
      const platformRole = await data<{ id: string }>(await call("/api/platform/roles", adminCookie, "POST", { name: "Platform scoped observer", permissions: ["overview.view"], bookingScope: "ALL" }), 201);
      const email = `platform-staff-${randomUUID()}@example.invalid`;
      const created = await data<{ id: string }>(await call("/api/platform/users", adminCookie, "POST", { name: "Platform observer", email, accessRoleId: platformRole.id, accessExpiresAt: null, temporaryPassword: password }), 201);
      await db.user.update({ where: { id: created.id }, data: { emailVerified: true, mustChangePassword: false } }); const cookie = await login(email);
      assert.equal((await call("/api/platform/roles", cookie)).status, 403); assert.equal((await call("/api/platform/partners", cookie)).status, 403); assert.equal((await call("/api/partner/bookings/drafts", cookie)).status, 403);
      const overview = await data<{ partners: number; products: number; pendingApprovals: number }>(await call("/api/platform/overview", cookie)); assert.equal(overview.partners, 0); assert.equal(overview.products, 0); assert.equal(overview.pendingApprovals, 0);
      assert.deepEqual(await data(await call("/api/platform/navigation-summary", cookie)), { notifications: 0, approvals: 0, disputes: 0, topUps: 0, payouts: 0 });
      const partnerRole = await data<{ id: string }>(await call(`/api/platform/roles?partnerCompanyId=${other.id}`, adminCookie, "POST", { name: "Admin-created partner role", permissions: ["tours.view"], bookingScope: "ALL" }), 201);
      const partnerStaff = await data<{ id: string }>(await call(`/api/platform/users?partnerCompanyId=${other.id}`, adminCookie, "POST", { name: "Other company teammate", email: `admin-assigned-${randomUUID()}@example.invalid`, accessRoleId: partnerRole.id, accessExpiresAt: null, temporaryPassword: password }), 201);
      assert.equal((await db.user.findUniqueOrThrow({ where: { id: partnerStaff.id } })).partnerCompanyId, other.id);
    });
    await t.test("concurrent owner removal leaves one active owner and blocks the legacy removal path", async () => {
      const results = await Promise.allSettled([agency.id, secondOwner.id].map(id => db.user.update({ where: { id }, data: { role: null, partnerCompanyId: null } })));
      assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
      const remaining = await db.user.findFirstOrThrow({ where: { role: "PARTNER_ADMIN", partnerCompanyId: company.id } });
      const response = await call(`/api/platform/partners/${company.id}/operators/${remaining.id}`, adminCookie, "DELETE"); assert.equal(response.status, 409, await response.text());
    });
  } finally { server.closeAllConnections(); await new Promise<void>((resolve, reject) => server.close(e => e ? reject(e) : resolve())); await db.$disconnect(); }
});
