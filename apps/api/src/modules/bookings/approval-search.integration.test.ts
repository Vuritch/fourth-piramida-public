import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";

test("Approval Queue search applies every tab and access restriction before pagination", async t => {
  assert.match(new URL(process.env["TEST_DATABASE_URL"]!).searchParams.get("schema") ?? "", /^fp_test_/);
  const { database: db } = await import("../../database.js");
  const { BookingLifecycleService } = await import("./booking-lifecycle.service.js");
  const { requestAccess } = await import("../../access-context.js");
  const { rankedBookingIds } = await import("./booking-ranked-search.js");
  let fixtureActorId: string | null = null;
  try {
    const suffix = randomUUID().replaceAll("-", "").toUpperCase();
    const company = await db.partnerCompany.create({ data: { legalName: `Queue agency ${suffix}`, status: "ACTIVE" } });
    const other = await db.partnerCompany.create({ data: { legalName: `Other queue agency ${suffix}`, status: "ACTIVE" } });
    const admin = await db.user.create({ data: { name: "Queue Admin", email: `queue-${suffix}@example.invalid`.toLowerCase(), role: "PLATFORM_ADMIN", emailVerified: true } });
    fixtureActorId = admin.id;
    const category = await db.productCategory.create({ data: { code: `QS_${suffix}`, name: "Queue search" } });
    const product = await db.product.create({ data: { code: `QS_${suffix}`, name: "Abu Simbel queue tour", categoryId: category.id, bookingUnit: "PER_PERSON", serviceLocation: "Cairo" } });
    const today = new Date(new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()) + "T00:00:00Z");
    const future = new Date(today.getTime() + 8 * 86400000);
    async function booking(extra: object = {}) {
      return db.booking.create({ data: { partnerCompanyId: company.id, productId: product.id, officialReference: `QS-${randomUUID()}`,
        approvalStatus: "SUBMITTED", adultCount: 1, leadGuestName: "Abu queue guest", partnerReference: "Agency queue reference", serviceDate: today,
        createdByUserId: admin.id, updatedByUserId: admin.id, ...extra } });
    }
    const submitted = await booking(), reviewed = await booking({ approvalStatus: "UNDER_REVIEW" }), resubmitted = await booking({ approvalStatus: "RESUBMITTED", serviceDate: future });
    const amendment = await booking({ approvalStatus: "CONFIRMED", serviceDate: future });
    await db.bookingAmendment.create({ data: { bookingId: amendment.id, bookingVersion: amendment.version, proposedFields: { notes: "New details" }, requestedById: admin.id, requestedByName: admin.name!, requestReason: "Please review updated details" } });
    const cancellation = await booking({ approvalStatus: "CONFIRMED" });
    await db.bookingExceptionCase.create({ data: { bookingId: cancellation.id, kind: "CANCELLATION", requestNote: "Please cancel this booking", proposedAmount: "0", currencyCode: "USD", policySnapshot: {} } });
    const foreign = await booking({ partnerCompanyId: other.id });
    await booking({ approvalStatus: "CONFIRMED" });
    await booking({ approvalStatus: "REJECTED" });
    await booking({ approvalStatus: "CHANGES_REQUESTED" });
    await booking({ approvalStatus: "DRAFT" });
    const service = new BookingLifecycleService();
    const expectations = {
      ALL: [submitted, reviewed, resubmitted, amendment, cancellation],
      ACTION_REQUIRED: [submitted, resubmitted, amendment, cancellation],
      RESUBMITTED: [resubmitted, amendment], UNDER_REVIEW: [reviewed],
      CANCELLATIONS: [cancellation], URGENT: [submitted, reviewed, cancellation],
    };
    const ids = (rows: readonly { id: string }[]) => rows.map(row => row.id).sort();
    for (const tab of Object.keys(expectations) as (keyof typeof expectations)[]) await t.test(`${tab}: search, company filter, counts and next pages`, async () => {
      for (const search of ["abu", "ABU", "Abu queue guest", "Agency queue reference", company.legalName, submitted.officialReference!]) {
        const expected = search === submitted.officialReference ? expectations[tab].filter(row => row.id === submitted.id) : expectations[tab];
        let cursor: string | null = null;
        const found: string[] = [];
        do {
          const page = await service.cursorPage(company.id, cursor, 1, true, { tab, search });
          assert.equal(page.total, expected.length, `${tab}: ${search}`);
          assert.equal(page.items.length <= 1, true);
          found.push(...page.items.map(row => row.id)); cursor = page.nextCursor;
          assert.equal(found.length <= expected.length, true, "pagination must not loop");
        } while (cursor);
        assert.deepEqual(found.sort(), ids(expected));
      }
    });
    await t.test("no match and cleared search are successful reads", async () => {
      const empty = await service.cursorPage(company.id, null, 25, true, { search: `no-match-${suffix}` });
      assert.deepEqual(empty.items, []); assert.equal(empty.total, 0); assert.equal(empty.nextCursor, null);
      const restored = await service.cursorPage(company.id, null, 25, true, { search: "" });
      assert.deepEqual(ids(restored.items), ids(expectations.ALL));
      // Unknown compiler predicates still fail closed instead of dropping a scope.
      await assert.rejects(rankedBookingIds({ unexpectedScope: true }, "abu", 5), /Unsupported booking search predicate/);
    });
    await t.test("assigned staff cannot search unassigned or foreign bookings", async () => {
      const role = await db.accessRole.create({ data: { workspace: "PLATFORM", name: `Queue ${suffix}`, permissions: ["bookings.view"], bookingScope: "ASSIGNED" } });
      const staff = await db.user.create({ data: { name: "Queue staff", email: `queue-staff-${suffix}@example.invalid`.toLowerCase(), role: "PLATFORM_STAFF", accessRoleId: role.id } });
      await db.bookingStaffAssignment.create({ data: { bookingId: cancellation.id, userId: staff.id, assignedByUserId: admin.id } });
      const context = { userId: staff.id, applicationRole: "PLATFORM_STAFF" as const, workspace: "PLATFORM" as const, partnerCompanyId: null, owner: false, role: null,
        permissions: ["bookings.view"], bookingScope: "ASSIGNED" as const, accessExpiresAt: null, suspended: false, expired: false, mustChangePassword: false, emailVerified: true, mfaRequired: false };
      const page = await requestAccess.run(context, () => service.cursorPage(null, null, 1, true, { search: "abu" }));
      assert.deepEqual(ids(page.items), [cancellation.id]); assert.equal(page.total, 1);
      const hidden = await requestAccess.run(context, () => service.cursorPage(null, null, 25, true, { search: foreign.officialReference! }));
      assert.equal(hidden.total, 0); assert.deepEqual(hidden.items, []);
      const { SearchService } = await import("../search/search.service.js");
      const search = new SearchService();
      const workspace = await requestAccess.run(context, () => search.search("abu", null, { kind: "BOOKING", limit: 25, cursor: null }));
      assert.deepEqual(ids(workspace.items), [cancellation.id]);
      const privateReference = await requestAccess.run(context, () => search.search(foreign.officialReference!, null, { kind: "BOOKING", limit: 25, cursor: null }));
      assert.deepEqual(privateReference.items, []);
    });
    await t.test("HTTP Approval Queue search succeeds for every tab and validates input", async () => {
      const { auth } = await import("../../auth.js"), { createApp } = await import("../../app.js");
      const password = "queue-isolated-test-password", hash = await (await auth.$context).password.hash(password);
      await db.account.create({ data: { userId: admin.id, accountId: admin.id, providerId: "credential", password: hash } });
      const server = createServer(createApp()); server.listen(0, "127.0.0.1"); await once(server, "listening");
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      try {
        const login = await fetch(`${base}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: process.env["WEB_ORIGIN"] ?? "http://localhost:3000" }, body: JSON.stringify({ email: admin.email, password }) });
        assert.equal(login.status, 200); const cookie = login.headers.getSetCookie().map(value => value.split(";", 1)[0]).join("; ");
        const get = (query: string, signedIn = true) => fetch(`${base}/api/platform/bookings/submitted?cursorPage=1&queue=1&${query}`, { headers: signedIn ? { cookie } : {} });
        for (const tab of Object.keys(expectations)) {
          const response = await get(new URLSearchParams({ tab, search: "abu", partnerCompanyId: company.id }).toString());
          assert.equal(response.status, 200); const body = await response.json() as { data: { items: { id: string }[] } };
          assert.deepEqual(ids(body.data.items), ids(expectations[tab as keyof typeof expectations]));
        }
        assert.equal((await get("search=abu", false)).status, 401);
        assert.equal((await get("search=abu&tab=INVALID")).status, 400);
        assert.equal((await get("search=" + "a".repeat(101))).status, 400);
      } finally { server.closeAllConnections(); server.close(); await once(server, "close"); }
    });
  } finally {
    if (fixtureActorId) await db.bookingReadinessWork.deleteMany({ where: { booking: { createdByUserId: fixtureActorId } } });
    await db.$disconnect(); await (await import("../search/search-budget.js")).closeSearchDatabase();
  }
});
