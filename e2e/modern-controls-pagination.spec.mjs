import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { randomUUID, createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { createPrismaClient } from "../packages/database/dist/client.js";
import { resetAuthRateLimits, selectOption } from "./test-fixtures.mjs";
const database = createPrismaClient(process.env.TEST_DATABASE_URL);
const requireApi = createRequire(new URL("../apps/api/package.json", import.meta.url));
const { hashPassword } = await import(pathToFileURL(requireApi.resolve("better-auth/crypto")).href);
const suffix = randomUUID().slice(0, 8), password = "modern-controls-browser-password";
let admin, partner, company, product, foreignBooking;
test.beforeAll(async () => {
  company = await database.partnerCompany.create({ data: { legalName: `Pagination agency ${suffix}`, status: "ACTIVE" } });
  const hash = await hashPassword(password);
  for (const role of ["PLATFORM_ADMIN", "PARTNER_ADMIN"]) {
    const actor = await database.user.create({ data: { email: `pagination-${role.toLowerCase()}-${suffix}@example.invalid`, name: "Pagination reviewer", role, emailVerified: true, preferredLanguageCode: "en", partnerCompanyId: role === "PARTNER_ADMIN" ? company.id : null } });
    await database.account.create({ data: { userId: actor.id, accountId: actor.id, providerId: "credential", password: hash } });
    if (role === "PLATFORM_ADMIN") admin = actor; else partner = actor;
  }
  const category = await database.productCategory.create({ data: { code: `PAGE_${suffix.toUpperCase()}`, name: "Pagination tours" } });
  product = await database.product.create({ data: { code: `PAGE_${suffix.toUpperCase()}`, name: `Pagination cruise ${suffix}`, categoryId: category.id, status: "PUBLISHED", serviceLocation: "Cairo", durationMinutes: 120, bookingUnit: "PER_PERSON" } });
  await database.booking.createMany({ data: Array.from({ length: 57 }, (_, index) => ({
    partnerCompanyId: company.id, productId: product.id, officialReference: `PAGE-${suffix}-${String(index).padStart(3, "0")}`, leadGuestName: `Pagination guest ${String(index).padStart(3, "0")}`,
    approvalStatus: index % 2 ? "DRAFT" : "CONFIRMED", adultCount: 1, serviceDate: new Date("2026-11-12T00:00:00Z"),
    createdAt: new Date(Date.UTC(2026, 9, 1, 0, index)), createdByUserId: partner.id, updatedByUserId: partner.id,
  })) });
  await database.guide.createMany({ data: Array.from({ length: 37 }, (_, index) => ({ name: `Paging guide ${suffix} ${String(index).padStart(3, "0")}`, languageCodes: ["en"], isActive: true })) });
  await database.partnerGroup.createMany({ data: Array.from({ length: 37 }, (_, index) => ({ name: `Paging group ${suffix} ${String(index).padStart(3, "0")}` })) });
  await database.bookingTag.createMany({ data: Array.from({ length: 37 }, (_, index) => ({ label: `Paging tag ${suffix} ${String(index).padStart(3, "0")}` })) });
  const other = await database.partnerCompany.create({ data: { legalName: `Other tenant ${randomUUID()}`, status: "ACTIVE" } });
  foreignBooking = await database.booking.create({ data: { partnerCompanyId: other.id, approvalStatus: "DRAFT", createdByUserId: admin.id, updatedByUserId: admin.id } });
});
test.beforeEach(async () => resetAuthRateLimits(database));
test.afterAll(async () => database.$disconnect());
async function login(page, actor = partner) {
  await page.goto("/login"); await page.locator("#email").fill(actor.email); await page.locator("#password").fill(password);
  await page.locator('button[type="submit"]').click(); await expect(page).not.toHaveURL(/\/login/);
}
async function cleanLayout(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze()).violations).toEqual([]);
}
test("bookings use bounded server pages, reset on filters, and keep keyboard dropdown access", async ({ page }) => {
  const requests = [], errors = [];
  page.on("request", (request) => { if (request.url().includes("/bookings/list?")) requests.push(new URL(request.url()).searchParams); });
  page.on("pageerror", (error) => errors.push(error.message));
  await login(page); await page.goto("/partner/bookings"); await expect(page.locator("[data-booking-id]")).toHaveCount(25);
  const nav = page.getByRole("navigation", { name: "Pagination", exact: true });
  await selectOption(nav.getByRole("combobox"), "12"); await expect(page.locator("[data-booking-id]")).toHaveCount(12);
  const first = await page.locator("[data-booking-id]").first().getAttribute("data-booking-id");
  await nav.getByRole("button", { name: "Next", exact: true }).click(); await expect(nav.getByText("13–24 of 57")).toBeVisible();
  expect(await page.locator("[data-booking-id]").first().getAttribute("data-booking-id")).not.toBe(first);
  await nav.getByRole("button", { name: "Previous", exact: true }).click(); await expect(nav.getByText("1–12 of 57")).toBeVisible();
  expect(await page.locator("[data-booking-id]").first().getAttribute("data-booking-id")).toBe(first);
  await page.getByLabel("Search bookings", { exact: true }).fill("Pagination guest 000"); await expect(page.locator("[data-booking-id]")).toHaveCount(1);
  await expect(nav.getByRole("button", { name: "Next", exact: true })).toBeDisabled();
  expect(requests.some((query) => query.get("cursor") && query.get("pageSize") === "12")).toBe(true);
  await page.setViewportSize({ width: 393, height: 852 }); await cleanLayout(page);
  expect(errors).toEqual([]);
});
test("calendar popup changes actual filters and confirmations cancel without writing", async ({ page }, testInfo) => {
  let nativeDialogs = 0, writes = 0;
  page.on("dialog", (dialog) => { nativeDialogs++; void dialog.dismiss(); });
  page.on("request", (request) => { if (request.url().includes("/withdraw") && request.method() === "POST") writes++; });
  await login(page); await page.goto("/partner/bookings");
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  const field = page.getByLabel("Tour date from", { exact: true }); await field.fill("2026-11-12");
  await field.locator("..").getByRole("button", { name: "Open calendar", exact: true }).click();
  await expect(page.getByRole("grid")).toBeVisible(); await cleanLayout(page);
  await page.locator('[data-day="2026-11-13"]').click(); await expect(field).toHaveValue("2026-11-13");
  await expect(page.locator("[data-booking-id]")).toHaveCount(0); await field.fill("");
  await expect(page.locator("[data-booking-id]")).toHaveCount(25);
  const draft = page.locator("[data-booking-id]").filter({ hasText: "Draft" }).first();
  await draft.getByRole("button", { name: "More booking actions", exact: true }).click(); await page.getByRole("menuitem", { name: /Withdraw/ }).click();
  const modal = page.getByRole("alertdialog"); await expect(modal).toBeVisible(); await cleanLayout(page);
  await modal.getByRole("button", { name: "Cancel", exact: true }).click(); await expect(modal).toBeHidden();
  expect(writes).toBe(0); expect(nativeDialogs).toBe(0);
  await page.screenshot({ path: testInfo.outputPath("modern-booking-pagination.png"), fullPage: true });
});
test("directory search is applied on the server and finds entries beyond page one", async ({ page }) => {
  await login(page, admin);
  for (const [url, label, value] of [["/guides", "Search guides", `Paging guide ${suffix} 036`], ["/partner-groups", "Search groups", `Paging group ${suffix} 036`], ["/booking-tags", "Search tags", `Paging tag ${suffix} 036`]]) {
    await page.goto(url); await page.getByLabel(label, { exact: true }).fill(value);
    await expect(page.getByText(value, { exact: url !== "/booking-tags" }).first()).toBeVisible();
    await page.setViewportSize({ width: 393, height: 852 }); await cleanLayout(page);
  }
});

test("booking API pages have no duplicates, enforce tenant scope and reject excessive limits", async ({ page }) => {
  await login(page);
  const ids = [], cursors = new Set(); let cursor;
  do {
    const response = await page.request.get(`/api/partner/bookings/list?${new URLSearchParams({ pageSize: "12", ...(cursor ? { cursor } : {}) })}`);
    expect(response.status()).toBe(200); const { data } = await response.json();
    expect(data.total).toBe(57); expect(data.order.length).toBeLessThanOrEqual(12);
    expect([...data.drafts, ...data.submitted].every((row) => row.partnerCompanyId === company.id)).toBe(true);
    expect(data.submitted.every(row => !("financeStatus" in row))).toBe(true);
    ids.push(...data.order); cursor = data.nextCursor;
    if (cursor) { expect(cursors.has(cursor)).toBe(false); cursors.add(cursor); }
  } while (cursor);
  expect(ids).toHaveLength(57); expect(new Set(ids).size).toBe(57);
  const excessive = await page.request.get("/api/partner/bookings/list?pageSize=101"); expect(excessive.status()).toBe(400);
  const crossTenant = await page.request.get(`/api/partner/bookings/list?pageSize=12&cursor=${foreignBooking.id}`); expect(crossTenant.status()).toBe(409);
  for (const route of ["/api/platform/catalog/guides?paged=1", "/api/platform/partner-groups?paged=1", `/api/platform/partners/${company.id}/operators/team`]) {
    const response = await page.request.get(route); expect(response.status()).toBe(403);
  }
  await page.context().clearCookies(); await login(page, admin);
  const filtered = await page.request.get(`/api/platform/bookings/list?pageSize=12&partnerCompanyId=${company.id}`);
  expect(filtered.status()).toBe(200); const scoped = (await filtered.json()).data;
  expect(scoped.total).toBe(29); expect(scoped.submitted.length).toBeGreaterThan(0);
  expect(scoped.drafts).toHaveLength(0);
  expect(scoped.submitted.every(row => row.partnerCompanyId === company.id && row.financeStatus === "PENDING")).toBe(true);
});

test("directory APIs page all matches with stable order and selected lookup records", async ({ page }) => {
  await login(page, admin);
  for (const [endpoint, prefix] of [["/api/platform/catalog/guides", "Paging guide"], ["/api/platform/partner-groups", "Paging group"], ["/api/platform/booking-tags", "Paging tag"]]) {
    const seen = []; let cursor;
    do {
      const response = await page.request.get(`${endpoint}?${new URLSearchParams({ paged: "1", limit: "12", search: `${prefix} ${suffix}`, ...(cursor ? { cursor } : {}) })}`);
      expect(response.status()).toBe(200); const { data } = await response.json(); expect(data.total).toBe(37); expect(data.items.length).toBeLessThanOrEqual(12);
      seen.push(...data.items.map((row) => row.id)); cursor = data.nextCursor;
    } while (cursor);
    expect(seen).toHaveLength(37); expect(new Set(seen).size).toBe(37);
    expect((await page.request.get(`${endpoint}?paged=1&limit=101`)).status()).toBe(400);
  }
  const lookup = await page.request.get(`/api/platform/catalog/products/lookup?paged=1&search=no-matches-${suffix}&selectedId=${product.id}`);
  const { data } = await lookup.json(); expect(data.items).toHaveLength(0); expect(data.selected.id).toBe(product.id);
  const scopedTour = await page.request.get(`/api/platform/catalog/products/lookup?productId=${product.id}`);
  expect((await scopedTour.json()).data.map((row) => row.id)).toEqual([product.id]);
});

test("global search walks multiple result types and partner team pages expose no invitation secrets", async ({ page }) => {
  await login(page, admin);
  const all = []; let cursor;
  do {
    const response = await page.request.get(`/api/platform/search?${new URLSearchParams({ q: suffix, paged: "1", limit: "12", ...(cursor ? { cursor } : {}) })}`);
    expect(response.status()).toBe(200); const { data } = await response.json(); expect(data.items.length).toBeLessThanOrEqual(12);
    all.push(...data.items); cursor = data.nextCursor;
  } while (cursor);
  expect(all.filter((row) => row.kind === "BOOKING")).toHaveLength(57);
  expect(all.some((row) => row.kind === "PARTNER")).toBe(true); expect(all.some((row) => row.kind === "PRODUCT")).toBe(true);
  expect(new Set(all.map((row) => `${row.kind}:${row.id}`)).size).toBe(all.length);
  await database.user.createMany({ data: Array.from({ length: 17 }, (_, index) => ({ email: `staff-${suffix}-${index}@example.invalid`, name: `Paging staff ${index}`, role: "PARTNER_ADMIN", partnerCompanyId: company.id })) });
  await database.partnerInvitation.createMany({ data: Array.from({ length: 17 }, (_, index) => ({ partnerCompanyId: company.id, name: `Invited staff ${index}`, email: `invited-${suffix}-${index}@example.invalid`, createdByUserId: admin.id, expiresAt: new Date("2027-01-01"), tokenHash: createHash("sha256").update(`${suffix}-${index}`).digest("hex") })) });
  const team = []; cursor = null;
  do {
    const response = await page.request.get(`/api/platform/partners/${company.id}/operators/team?${new URLSearchParams({ limit: "12", ...(cursor ? { cursor } : {}) })}`);
    expect(response.status()).toBe(200); const body = await response.json(); expect(JSON.stringify(body)).not.toContain("tokenHash"); expect(body.data.total).toBe(35);
    expect(body.data.items.length).toBeLessThanOrEqual(12); team.push(...body.data.items); cursor = body.data.nextCursor;
  } while (cursor);
  expect(team).toHaveLength(35); expect(new Set(team.map((row) => row.id)).size).toBe(35);
});

test("statements page on the server for both roles and ignore a late refresh after filtering", async ({ page }) => {
  await database.partnerStatement.createMany({ data: Array.from({ length: 37 }, (_, index) => ({
    partnerCompanyId: company.id, currencyCode: "USD", openingBalance: "0.00", closingBalance: "0.00", preparedByUserId: admin.id,
    periodStart: new Date(Date.UTC(2026, 0, 1 + index)), periodEnd: new Date(Date.UTC(2026, 0, 2 + index)),
    preparedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)), issuedAt: new Date(Date.UTC(2026, 0, 2 + index)), status: "AWAITING_PARTNER_REVIEW",
  })) });
  const rows = () => page.locator('button[class*="p-3.5"]:has(span.font-mono)');
  for (const [actor, url] of [[admin, `/statements?partnerCompanyId=${company.id}`], [partner, "/partner/statements"]]) {
    await page.context().clearCookies(); await login(page, actor); await page.goto(url);
    await expect(rows()).toHaveCount(25); await page.getByRole("button", { name: "Next", exact: true }).click(); await expect(rows()).toHaveCount(12);
    await page.getByRole("button", { name: "Previous", exact: true }).click(); await expect(rows()).toHaveCount(25);
  }
  await page.getByRole("button", { name: "Next", exact: true }).click(); await expect(rows()).toHaveCount(12);
  await rows().first().click(); await expect(page.getByRole("button", { name: "Refresh", exact: true })).toBeVisible();
  let started; const pending = new Promise(resolve => { started = resolve; });
  let release; const gate = new Promise(resolve => { release = resolve; }); let hold = true;
  await page.route("**/api/partner/statements?**", async route => {
    const url = new URL(route.request().url());
    if (hold && url.searchParams.has("cursor")) { hold = false; const response = await route.fetch(); started(); await gate; await route.fulfill({ response }); }
    else await route.continue();
  });
  await page.getByRole("button", { name: "Refresh", exact: true }).click(); await pending;
  const filtered = page.waitForResponse(response => { const url = new URL(response.url()); return url.pathname === "/api/partner/statements" && url.searchParams.get("search") === "EUR"; });
  await page.getByPlaceholder("Search by currency, dates...", { exact: true }).fill("EUR"); await filtered; await expect(rows()).toHaveCount(0);
  const late = page.waitForResponse(response => { const url = new URL(response.url()); return url.pathname === "/api/partner/statements" && url.searchParams.has("cursor"); });
  release(); await late; await expect(rows()).toHaveCount(0); await expect(page.getByRole("button", { name: "Next", exact: true })).toBeDisabled();
  await page.setViewportSize({ width: 393, height: 852 }); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("pricing editor reads only current prices and the selected partner through the web proxy", async ({ page }) => {
  await login(page, admin);
  const base = `/api/platform/catalog/pricing/base?productId=${product.id}`;
  for (const amount of ["45.00", "55.00"]) {
    const saved = await page.request.post("/api/platform/catalog/pricing/base", { data: { productId: product.id, chargeUnit: "ADULT", amount } });
    expect(saved.status()).toBe(201);
  }
  const other = await database.partnerCompany.create({ data: { legalName: `Pricing tenant ${suffix}`, status: "ACTIVE" } });
  for (const [partnerCompanyId, amount] of [[company.id, "40.00"], [company.id, "42.00"], [other.id, "35.00"]]) {
    const saved = await page.request.post("/api/platform/catalog/pricing/overrides", { data: { productId: product.id, partnerCompanyId, chargeUnit: "ADULT", amount } });
    expect(saved.status()).toBe(201);
  }
  const current = await page.request.get(base + "&currentOnly=1");
  expect(current.status()).toBe(200); const prices = (await current.json()).data.prices;
  expect(prices).toHaveLength(1); expect(prices[0].amount).toBe("55.00"); expect(prices[0].effectiveTo).toBeNull();
  const history = await page.request.get(base); expect((await history.json()).data.prices).toHaveLength(2);
  const overrides = await page.request.get(`/api/platform/catalog/pricing/overrides?productId=${product.id}&currentOnly=1&partnerCompanyId=${company.id}`);
  expect(overrides.status()).toBe(200); const rows = (await overrides.json()).data.overrides;
  expect(rows).toHaveLength(1); expect(rows[0].partnerCompanyId).toBe(company.id); expect(rows[0].amount).toBe("42.00");
  expect((await page.request.get(`/api/platform/catalog/pricing/overrides?productId=${product.id}&partnerCompanyId=invalid`)).status()).toBe(400);
  const cleared = await page.request.delete("/api/platform/catalog/pricing/overrides", { data: { productId: product.id, partnerCompanyId: company.id, chargeUnit: "ADULT" } });
  expect(cleared.status()).toBe(204);
  expect((await (await page.request.get(overrides.url())).json()).data.overrides).toHaveLength(0);
});

test("ten thousand bookings stay bounded and use a booking cursor index", async ({ page }, testInfo) => {
  test.setTimeout(120000);
  const schema = new URL(process.env.TEST_DATABASE_URL).searchParams.get("schema");
  expect(schema).toMatch(/^fp_test_[a-z0-9_]+$/);
  const benchmark = await database.partnerCompany.create({ data: { legalName: `Pagination benchmark ${randomUUID()}`, status: "ACTIVE" } });
  for (let batch = 0; batch < 20; batch++) await database.booking.createMany({ data: Array.from({ length: 500 }, (_, index) => ({
    partnerCompanyId: benchmark.id, approvalStatus: "CONFIRMED", adultCount: 1, leadGuestName: `Benchmark guest ${batch * 500 + index}`,
    createdByUserId: admin.id, updatedByUserId: admin.id, createdAt: new Date(Date.UTC(2026, 0, 1, 0, batch * 500 + index)),
  })) });
  await login(page, admin);
  const started = performance.now();
  const response = await page.request.get(`/api/platform/bookings/list?pageSize=25&partnerCompanyId=${benchmark.id}`);
  expect(response.status()).toBe(200); const content = await response.text(), data = JSON.parse(content).data;
  expect(data.total).toBe(10000); expect(data.order).toHaveLength(25); expect(data.drafts).toHaveLength(0); expect(data.submitted).toHaveLength(25);
  const durationMs = performance.now() - started;
  await database.$executeRawUnsafe(`ANALYZE "${schema}".bookings`);
  const explain = await database.$queryRawUnsafe(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT id, created_at FROM "${schema}".bookings WHERE partner_company_id=$1::uuid ORDER BY created_at DESC,id DESC LIMIT 26`, benchmark.id);
  const indexScan = explain[0]["QUERY PLAN"][0].Plan.Plans[0];
  expect(["bookings_partner_created_cursor_idx", "bookings_created_cursor_idx"]).toContain(indexScan["Index Name"]);
  expect(indexScan["Actual Rows"]).toBe(26);
  expect(indexScan["Rows Removed by Filter"] ?? 0).toBeLessThan(100);
  await mkdir("docs/performance-results", { recursive: true });
  await writeFile("docs/performance-results/pagination-10000-bookings.json", JSON.stringify({ environment: `Isolated local test database; ${testInfo.config.configFile.includes("production") ? "production" : "development"} web proxy`, records: 10000, pageSize: 25, returned: data.order.length, payloadBytes: Buffer.byteLength(content), durationMs: Math.round(durationMs), explain }, null, 2));
});
