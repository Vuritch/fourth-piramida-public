import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import test from "node:test";

const testUrl = process.env["TEST_DATABASE_URL"];
const isolated = !!testUrl && /^fp_test_/.test(new URL(testUrl).searchParams.get("schema") ?? "");

test("draft deletion preserves history, permissions and atomicity while removing unused setup", { skip: !isolated }, async (t) => {
  process.env["DATABASE_URL"] = testUrl!;
  const { database } = await import("../../database.js");
  const { auth } = await import("../../auth.js");
  const { createApp } = await import("../../app.js");
  const { PrismaProductCatalogRepository } = await import("./prisma-product-catalog.repository.js");
  const repository = new PrismaProductCatalogRepository();
  const tag = randomUUID().replaceAll("-", "").toUpperCase();
  const password = "Fictional-draft-deletion-test-2026!";
  const category = await database.productCategory.create({ data: { code: `DELETE_${tag}`, name: "Deletion fixtures" } });
  const partner = await database.partnerCompany.create({ data: { legalName: `Deletion partner ${tag}`, status: "ACTIVE" } });
  const viewerRole = await database.accessRole.create({ data: { name: `Deletion viewer ${tag}`, workspace: "PLATFORM", permissions: ["tours.view"], bookingScope: "ALL" } });
  const hash = await (await auth.$context).password.hash(password);
  async function user(role: "PLATFORM_ADMIN" | "PLATFORM_STAFF", accessRoleId?: string) {
    const saved = await database.user.create({ data: { name: "Deletion tester", email: `${randomUUID()}@example.invalid`, role, emailVerified: true, ...(accessRoleId ? { accessRoleId } : {}) } });
    await database.account.create({ data: { userId: saved.id, accountId: saved.id, providerId: "credential", password: hash } });
    return saved;
  }
  const admin = await user("PLATFORM_ADMIN"), viewer = await user("PLATFORM_STAFF", viewerRole.id);
  const server = createApp({ rateLimiter: (_req, _res, next) => next() }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}`;
  const origin = process.env["WEB_ORIGIN"]!;
  async function login(email: string) {
    const response = await fetch(`${base}/api/auth/sign-in/email`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
    assert.equal(response.status, 200);
    return response.headers.getSetCookie().map(value => value.split(";")[0]).join("; ");
  }
  async function product(extra: { status?: "PUBLISHED"; publishedAt?: Date } = {}) {
    return database.product.create({ data: { code: `D_${randomUUID().replaceAll("-", "").toUpperCase()}`, name: "Deletion draft", categoryId: category.id, serviceLocation: "Cairo", bookingUnit: "PER_PERSON", ...extra } });
  }
  try {
    const cookie = await login(admin.email), readOnlyCookie = await login(viewer.email);
    const remove = (id: string, session = cookie) => fetch(`${base}/api/platform/catalog/products/${id}`, { method: "DELETE", headers: { origin, cookie: session } });
    await t.test("unused option prices and partner overrides are removed with one audit", async () => {
      const draft = await product();
      const group = await database.productOptionGroup.create({ data: { productId: draft.id, code: "MEAL", label: "Meal", selectionMode: "SINGLE" } });
      const choice = await database.productOptionChoice.create({ data: { groupId: group.id, code: "LUNCH", label: "Lunch" } });
      await database.productBasePrice.create({ data: { productId: draft.id, chargeUnit: "ADULT", amount: "10", createdByUserId: admin.id } });
      await database.productOptionBasePrice.create({ data: { choiceId: choice.id, unit: "BOOKING", amount: "12", createdByUserId: admin.id } });
      await database.partnerProductOptionPriceOverride.create({ data: { choiceId: choice.id, partnerCompanyId: partner.id, unit: "BOOKING", amount: "11", createdByUserId: admin.id } });
      assert.equal((await remove(draft.id)).status, 204);
      assert.equal(await database.product.findUnique({ where: { id: draft.id } }), null);
      assert.equal(await database.productOptionBasePrice.count({ where: { choiceId: choice.id } }), 0);
      assert.equal(await database.partnerProductOptionPriceOverride.count({ where: { choiceId: choice.id } }), 0);
      assert.equal(await database.administrativeAuditEvent.count({ where: { entityId: draft.id, action: "PRODUCT_DELETED", actorId: admin.id } }), 1);
    });
    await t.test("policy and operational histories return 409 without deleting any setup or audit", async () => {
      for (const kind of ["exception", "passengers", "stop-sell", "suspension"] as const) {
        const draft = await product();
        await database.productBasePrice.create({ data: { productId: draft.id, chargeUnit: "ADULT", amount: "10", createdByUserId: admin.id } });
        if (kind === "exception") await database.productExceptionRuleRevision.create({ data: { productId: draft.id, actorId: admin.id, rules: [] } });
        if (kind === "passengers") await database.productPassengerPolicyEvent.create({ data: { productId: draft.id, actorId: admin.id, before: {}, after: {}, reason: "Policy fixture" } });
        if (kind === "stop-sell") await database.productStopSellEvent.create({ data: { productId: draft.id, actorId: admin.id, serviceDate: new Date("2027-01-01"), isStopped: true, reason: "Stop sell fixture" } });
        if (kind === "suspension") await database.productAvailabilitySuspensionEvent.create({ data: { productId: draft.id, actorId: admin.id, isSuspended: true, reason: "Suspension fixture" } });
        const response = await remove(draft.id);
        assert.equal(response.status, 409, kind);
        assert.match((await response.json() as { message: string }).message, /Archive/);
        assert.ok(await database.product.findUnique({ where: { id: draft.id } }));
        assert.equal(await database.productBasePrice.count({ where: { productId: draft.id } }), 1);
        const historyCount = kind === "exception"
          ? await database.productExceptionRuleRevision.count({ where: { productId: draft.id } })
          : kind === "passengers"
            ? await database.productPassengerPolicyEvent.count({ where: { productId: draft.id } })
            : kind === "stop-sell"
              ? await database.productStopSellEvent.count({ where: { productId: draft.id } })
              : await database.productAvailabilitySuspensionEvent.count({ where: { productId: draft.id } });
        assert.equal(historyCount, 1, kind);
        assert.equal(await database.administrativeAuditEvent.count({ where: { entityId: draft.id, action: "PRODUCT_DELETED" } }), 0);
      }
    });
    await t.test("published, previously published and booked drafts are retained", async () => {
      const booked = await product();
      await database.booking.create({ data: { productId: booked.id, partnerCompanyId: partner.id, createdByUserId: admin.id, updatedByUserId: admin.id } });
      for (const draft of [booked, await product({ status: "PUBLISHED", publishedAt: new Date() }), await product({ publishedAt: new Date() })]) {
        assert.equal((await remove(draft.id)).status, 409);
        assert.ok(await database.product.findUnique({ where: { id: draft.id } }));
      }
    });
    await t.test("read-only staff and anonymous users cannot delete", async () => {
      const draft = await product();
      assert.equal((await remove(draft.id, readOnlyCookie)).status, 403);
      assert.equal((await remove(draft.id, "")).status, 401);
      assert.ok(await database.product.findUnique({ where: { id: draft.id } }));
    });
    await t.test("stale revisions and simultaneous deletes cannot remove newer data or duplicate audits", async () => {
      const draft = await product();
      await database.product.update({ where: { id: draft.id }, data: { name: "Changed draft", updatedAt: new Date(draft.updatedAt.getTime() + 1000) } });
      assert.equal(await repository.deleteDraftProduct(draft.id, { updatedAt: draft.updatedAt }), false);
      assert.ok(await database.product.findUnique({ where: { id: draft.id } }));
      const responses = await Promise.all([remove(draft.id), remove(draft.id)]);
      assert.equal(responses.filter(response => response.status === 204).length, 1);
      assert.ok(responses.every(response => [204, 404, 409].includes(response.status)));
      assert.equal(await database.administrativeAuditEvent.count({ where: { entityId: draft.id, action: "PRODUCT_DELETED" } }), 1);
    });
    await t.test("an audit write failure rolls back deletion and setup cleanup", async () => {
      const draft = await product();
      await database.productBasePrice.create({ data: { productId: draft.id, chargeUnit: "ADULT", amount: "10", createdByUserId: admin.id } });
      // Force the final audit insert to fail UUID validation after setup cleanup.
      await assert.rejects(repository.deleteDraftProduct(draft.id, { updatedAt: draft.updatedAt }, { actorId: admin.id, requestId: "invalid-audit-request-id", reason: null }));
      assert.ok(await database.product.findUnique({ where: { id: draft.id } }));
      assert.equal(await database.productBasePrice.count({ where: { productId: draft.id } }), 1);
      assert.equal(await database.administrativeAuditEvent.count({ where: { entityId: draft.id, action: "PRODUCT_DELETED" } }), 0);
    });
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    // Fixtures include immutable history; the owning runner drops the isolated schema.
    await database.$disconnect();
  }
});
