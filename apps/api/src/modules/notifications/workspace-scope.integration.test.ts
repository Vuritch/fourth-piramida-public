import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import test from "node:test";

test("notifications, search and overview enforce recipient and tenant scope through real sessions", async () => {
  assert.match(new URL(process.env["TEST_DATABASE_URL"]!).searchParams.get("schema")!, /^fp_test_[a-z0-9_]+$/);
  const { database } = await import("../../database.js");
  const { auth } = await import("../../auth.js");
  const { createApp } = await import("../../app.js");
  const { NotificationService, NotificationNotFoundError } = await import("./notification.service.js");
  await database.authRateLimit.deleteMany();
  const tag = randomUUID().replaceAll("-", ""), password = "test-only-scope-password-12345";
  const passwordHash = await (await auth.$context).password.hash(password);
  const companyA = await database.partnerCompany.create({ data: { legalName: `Scope A ${tag}`, status: "ACTIVE" } });
  const companyB = await database.partnerCompany.create({ data: { legalName: `Scope B ${tag}`, status: "ACTIVE" } });
  const user = await database.user.create({ data: { name: "Scope reviewer", email: `scope-${tag}@example.invalid`, emailVerified: true,
    role: "PARTNER_ADMIN", partnerCompanyId: companyA.id } });
  await database.account.create({ data: { accountId: user.id, userId: user.id, providerId: "credential", password: passwordHash } });
  const other = await database.user.create({ data: { name: "Other reviewer", email: `other-${tag}@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: companyB.id } });
  const category = await database.productCategory.create({ data: { name: tag, code: `SCOPE_${tag.toUpperCase()}`, isActive: true } });
  const publicProduct = await database.product.create({ data: { code: `PUBLIC_${tag.toUpperCase()}`, name: `ScopeTour ${tag}`, categoryId: category.id,
    serviceLocation: "Cairo", bookingUnit: "PER_PERSON", status: "PUBLISHED" } });
  const restricted = await database.product.create({ data: { code: `PRIVATE_${tag.toUpperCase()}`, name: `ScopeTour private ${tag}`, categoryId: category.id,
    serviceLocation: "Cairo", bookingUnit: "PER_PERSON", status: "PUBLISHED", partnerAccessMode: "RESTRICTED" } });
  const common = { createdByUserId: user.id, updatedByUserId: user.id, leadGuestName: `ScopeGuest ${tag}`,
    productId: publicProduct.id, adultCount: 1, serviceDate: new Date(Date.now() + 86400000) };
  const own = await database.booking.create({ data: { ...common, partnerCompanyId: companyA.id, approvalStatus: "UNDER_REVIEW" } });
  const hidden = await database.booking.create({ data: { ...common, partnerCompanyId: companyB.id, approvalStatus: "UNDER_REVIEW" } });
  const notification = await database.notification.create({ data: { recipientUserId: user.id, category: "BOOKING", title: `Scope notice ${tag}`,
    body: "Only this recipient can change the notification", deepLink: `/partner/bookings?bookingId=${own.id}`, sourceEntityType: "BOOKING", sourceEntityId: own.id } });
  const service = new NotificationService();
  const server = createApp().listen(0, "127.0.0.1"); await once(server, "listening");
  const address = server.address(); if (!address || typeof address === "string") throw new Error("Missing address.");
  const base = `http://127.0.0.1:${address.port}`;
  try {
    await assert.rejects(service.markRead(other.id, notification.id), NotificationNotFoundError);
    await assert.rejects(service.archive(other.id, notification.id), NotificationNotFoundError);
    assert.equal((await service.list(other.id, { archived: false, unreadOnly: false, category: null })).rows.length, 0);
    const login = await fetch(`${base}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:3000" }, body: JSON.stringify({ email: user.email, password }) });
    assert.equal(login.status, 200);
    const cookie = login.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
    const get = (path: string) => fetch(`${base}${path}`, { headers: { cookie } });
    assert.equal((await fetch(`${base}/api/partner/overview`)).status, 401);
    assert.equal((await get("/api/platform/overview")).status, 403);
    assert.equal((await get("/api/platform/operations/metrics")).status, 403);
    const overview = await get("/api/partner/overview"); assert.equal(overview.status, 200);
    const overviewData = (await overview.json() as { data: { bookings: number; recentItems: { id: string }[]; products: number } }).data;
    assert.equal(overviewData.bookings, 1);
    // Public tours from other isolated test fixtures are visible to this partner too.
    const { partnerProductAccessWhere } = await import("../catalog/product-partner-access.js");
    assert.equal(overviewData.products, await database.product.count({ where: {
      ...partnerProductAccessWhere(companyA.id), status: "PUBLISHED", category: { isActive: true } } }));
    assert.deepEqual(overviewData.recentItems.map((row) => row.id), [own.id]);
    const search = await get(`/api/partner/search?q=${encodeURIComponent(`ScopeGuest ${tag}`)}`); assert.equal(search.status, 200);
    const rows = (await search.json() as { data: { id: string; href: string }[] }).data;
    assert.ok(rows.some((row) => row.id === own.id)); assert.ok(rows.every((row) => row.id !== hidden.id));
    const tourSearch = await get(`/api/partner/search?q=${encodeURIComponent(`ScopeTour`)}`);
    const tours = (await tourSearch.json() as { data: { id: string }[] }).data;
    assert.ok(tours.some((row) => row.id === publicProduct.id)); assert.ok(tours.every((row) => row.id !== restricted.id));
    await service.markRead(user.id, notification.id); await service.markRead(user.id, notification.id);
    await service.archive(user.id, notification.id);
    assert.ok((await service.list(user.id, { archived: true, unreadOnly: false, category: "BOOKING" })).rows.some((row) => row.id === notification.id));
  } finally { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); await database.$disconnect(); }
});
