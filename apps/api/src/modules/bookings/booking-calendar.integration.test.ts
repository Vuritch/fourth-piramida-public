import { cleanupOwnedUsers } from "../../test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

test("calendar counts are complete, scoped, status-aware and bounded", async (t) => {
  const url = process.env["TEST_DATABASE_URL"];
  assert.match(url ? new URL(url).searchParams.get("schema") ?? "" : "", /^fp_test_[a-z0-9_]+$/);
  const { database: db } = await import("../../database.js");
  const { bookingCalendarCounts, bookingCalendarQuery } = await import("./booking-calendar.service.js");
  const { PrismaPartnerCatalogRepository } = await import("../catalog/prisma-partner-catalog.repository.js");
  const tag = `CAL_${randomUUID().replaceAll("-", "").toUpperCase()}`;
  const company = await db.partnerCompany.create({ data: { legalName: tag, status: "ACTIVE" } });
  const other = await db.partnerCompany.create({ data: { legalName: `${tag} other`, status: "ACTIVE" } });
  const admin = await db.user.create({ data: { name: "Calendar test", email: `${tag.toLowerCase()}@example.invalid`, role: "PLATFORM_ADMIN" } });
  const category = await db.productCategory.create({ data: { code: tag, name: "Calendar tests" } });
  const tour = await db.product.create({ data: { categoryId: category.id, code: tag, name: "Calendar tour", status: "PUBLISHED", serviceLocation: "Cairo", durationMinutes: 180, bookingUnit: "PER_PERSON" } });
  const date = new Date("2035-06-15T00:00:00Z"), range = { serviceFrom: "2035-06-01", serviceTo: "2035-06-30" };
  const booking = { partnerCompanyId: company.id, productId: tour.id, adultCount: 1, serviceDate: date,
    createdByUserId: admin.id, updatedByUserId: admin.id, approvalStatus: "CONFIRMED" as const };
  try {
    await t.test("counts every match beyond both old page caps and excludes non-departing states", async () => {
      await db.booking.createMany({ data: Array.from({ length: 601 }, () => booking) });
      for (const extra of [{ approvalStatus: "DRAFT" as const }, { approvalStatus: "CHANGES_REQUESTED" as const }, { approvalStatus: "REJECTED" as const }, { approvalStatus: "WITHDRAWN" as const }, { exceptionStatus: "NO_SHOW" as const }, { exceptionStatus: "CANCELLED" as const }]) await db.booking.create({ data: { ...booking, ...extra } });
      const result = await bookingCalendarCounts(company.id, range);
      assert.deepEqual(result.days, { "2035-06-15": 601 }); assert.equal(result.total, 601);
    });
    await t.test("includes waiting review bookings and keeps company/date boundaries", async () => {
      for (const approvalStatus of ["SUBMITTED", "UNDER_REVIEW", "RESUBMITTED"] as const) await db.booking.create({ data: { ...booking, approvalStatus } });
      await db.booking.create({ data: { ...booking, partnerCompanyId: other.id } });
      await db.booking.create({ data: { ...booking, serviceDate: new Date("2035-07-01") } });
      assert.equal((await bookingCalendarCounts(company.id, range)).total, 604);
      assert.equal((await bookingCalendarCounts(other.id, range)).total, 1);
      assert.equal((await bookingCalendarCounts(null, range)).total, 605);
    });
    await t.test("range validation rejects inversion, excessive width and invalid dates", () => {
      assert.equal(bookingCalendarQuery.safeParse(range).success, true);
      for (const input of [{ serviceFrom: "2035-07-01", serviceTo: "2035-06-01" }, { serviceFrom: "2035-01-01", serviceTo: "2035-12-31" }, { serviceFrom: "2035-02-30", serviceTo: "2035-03-02" }]) assert.equal(bookingCalendarQuery.safeParse(input).success, false);
    });
    await t.test("catalog city/duration filters run before paging and retain scheduled-language shape", async () => {
      const repo = new PrismaPartnerCatalogRepository();
      const rows = await repo.listPublished("en", company.id, { search: tag, city: "cai", duration: "2_TO_4H", pageSize: 1 });
      assert.equal(rows.length, 1); assert.equal(rows[0]!.id, tour.id); assert.ok(Array.isArray(rows[0]!.guideSchedules));
      assert.equal((await repo.listPublished("en", company.id, { search: tag, city: "Luxor", pageSize: 1 })).length, 0);
      assert.equal((await repo.listPublished("en", company.id, { search: tag, duration: "UP_TO_2H", pageSize: 1 })).length, 0);
    });
    await t.test("actual HTTP routes enforce authentication, roles and Partner scope", async () => {
      const { auth } = await import("../../auth.js"), { createApp } = await import("../../app.js");
      await db.user.update({ where: { id: admin.id }, data: { emailVerified: true } });
      const partner = await db.user.create({ data: { name: "Calendar partner", email: `${tag.toLowerCase()}-partner@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: company.id, emailVerified: true } });
      const password = "calendar-isolated-test-password", hash = await (await auth.$context).password.hash(password);
      for (const user of [admin, partner]) await db.account.create({ data: { userId: user.id, accountId: user.id, providerId: "credential", password: hash } });
      const server = createServer(createApp()); server.listen(0, "127.0.0.1"); await once(server, "listening");
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`, query = new URLSearchParams(range);
      try {
        const cookies = await Promise.all([admin, partner].map(async (user) => {
          const response = await fetch(`${base}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: process.env["WEB_ORIGIN"] ?? "http://localhost:3000" }, body: JSON.stringify({ email: user.email, password }) });
          assert.equal(response.status, 200); return response.headers.getSetCookie().map((cookie) => cookie.split(";", 1)[0]).join("; ");
        }));
        const get = (path: string, cookie?: string) => fetch(`${base}${path}`, { headers: cookie ? { cookie } : {} });
        assert.equal((await get(`/api/platform/bookings/calendar?${query}`)).status, 401);
        assert.equal((await get(`/api/platform/bookings/calendar?${query}`, cookies[1])).status, 403);
        const own = await get(`/api/partner/bookings/calendar?${query}&partnerCompanyId=${other.id}`, cookies[1]);
        assert.equal(own.status, 200); assert.equal((await own.json() as { data: { total: number } }).data.total, 604);
        const scoped = await get(`/api/platform/bookings/calendar?${query}&partnerCompanyId=${other.id}`, cookies[0]);
        assert.equal(scoped.status, 200); assert.equal((await scoped.json() as { data: { total: number } }).data.total, 1);
        assert.equal((await get(`/api/platform/bookings/calendar?${query}&partnerCompanyId=bad`, cookies[0])).status, 400);
        assert.equal((await get("/api/platform/bookings/calendar?serviceFrom=2035-01-01&serviceTo=2035-12-31", cookies[0])).status, 400);
        await db.platformLanguage.upsert({ where: { code: "en" }, create: { code: "en", name: "English", nativeName: "English", direction: "LTR", isEnabled: true, isDefault: true, isSource: true }, update: {} });
        const catalogQuery = new URLSearchParams({ locale: "en", paged: "1", pageSize: "1", search: tag, city: "cai", duration: "2_TO_4H" });
        const filtered = await get(`/api/partner/catalog?${catalogQuery}`, cookies[1]);
        assert.equal(filtered.status, 200);
        const catalogPage = await filtered.json() as { data: { total: number; items: { id: string }[] } };
        assert.equal(catalogPage.data.total, 1); assert.deepEqual(catalogPage.data.items.map((item) => item.id), [tour.id]);
        for (const invalid of [{ duration: "UNKNOWN" }, { city: "x".repeat(101) }, { pageSize: "100" }]) {
          assert.equal((await get(`/api/partner/catalog?${new URLSearchParams({ locale: "en", paged: "1", ...invalid })}`, cookies[1])).status, 400);
        }
      } finally {
        server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve()));
        await db.session.deleteMany({ where: { userId: { in: [admin.id, partner.id] } } }); await db.account.deleteMany({ where: { userId: { in: [admin.id, partner.id] } } }); await cleanupOwnedUsers(db, "delete", { where: { id: partner.id } });
      }
    });
  } finally {
    await db.bookingReadinessWork.deleteMany({ where: { booking: { partnerCompanyId: { in: [company.id, other.id] } } } });
    await db.booking.deleteMany({ where: { partnerCompanyId: { in: [company.id, other.id] } } });
    await db.product.delete({ where: { id: tour.id } }); await db.productCategory.delete({ where: { id: category.id } });
    await cleanupOwnedUsers(db, "delete", { where: { id: admin.id } }); await db.partnerCompany.deleteMany({ where: { id: { in: [company.id, other.id] } } }); await db.$disconnect();
  }
});
