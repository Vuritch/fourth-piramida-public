import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { createPrismaClient } from "../packages/database/dist/client.js";
import { selectOption, resetAuthRateLimits } from "./test-fixtures.mjs";
const database = createPrismaClient(process.env.TEST_DATABASE_URL);
const apiRequire = createRequire(new URL("../apps/api/package.json", import.meta.url));
const { hashPassword } = await import(pathToFileURL(apiRequire.resolve("better-auth/crypto")).href);
const sharp = (await import(pathToFileURL(apiRequire.resolve("sharp")).href)).default;
const suffix = randomUUID().replaceAll("-", "").toUpperCase(), password = "audit-browser-password-2026";
let admin, partner, company, category, product;
test.beforeAll(async () => {
  const hash = await hashPassword(password);
  company = await database.partnerCompany.create({ data: { legalName: `Audit partner ${suffix}`, status: "ACTIVE" } });
  for (const role of ["PLATFORM_ADMIN", "PARTNER_ADMIN"]) {
    const user = await database.user.create({ data: { name: "Audit user", email: `${role}-${suffix}@example.invalid`.toLowerCase(), role, emailVerified: true, preferredLanguageCode: "en", partnerCompanyId: role === "PARTNER_ADMIN" ? company.id : null } });
    await database.account.create({ data: { userId: user.id, accountId: user.id, providerId: "credential", password: hash } });
    if (role === "PLATFORM_ADMIN") admin = user; else partner = user;
  }
  category = await database.productCategory.create({ data: { code: `AUDIT_${suffix}`, name: `Audit category ${suffix}` } });
  product = await database.product.create({ data: { code: `AUDIT_${suffix}`, name: `Audit tour ${suffix}`, categoryId: category.id, serviceLocation: "Cairo", status: "PUBLISHED", bookingUnit: "PER_PERSON", durationMinutes: 120,
    translations: { create: { locale: "en", name: `Audit tour ${suffix}`, shortDescription: "Audit fixture" } },
    availabilityPolicy: { create: { serviceMode: "DATE_ONLY", capacityMode: "UNLIMITED", timeZone: "Africa/Cairo", localStartTime: "09:00" } },
    operatingSeasons: { create: { startDate: new Date(Date.now() - 86400000), endDate: null, weekdays: [0,1,2,3,4,5,6] } },
    basePrices: { create: [{ chargeUnit: "ADULT", amount: "100.00", createdByUserId: admin.id }, { chargeUnit: "CHILD", amount: "50.00", createdByUserId: admin.id }, { chargeUnit: "INFANT", amount: "10.00", createdByUserId: admin.id }] },
    documentRequirements: { create: { code: "CHILD_DOC", title: "Traveler document", scope: "PASSENGER", isRequired: true, adultRequirement: "NOT_REQUIRED", childRequirement: "REQUIRED", infantRequirement: "OPTIONAL", allowedMimeTypes: ["application/pdf"], maxSizeBytes: 100000 } } } });
});
test.beforeEach(async () => resetAuthRateLimits(database));
test.afterAll(async () => { await database.product.update({ where: { id: product.id }, data: { status: "UNPUBLISHED" } }); await database.$disconnect(); });
async function login(page, user) {
  await page.request.post("/api/auth/sign-out", { data: {}, headers: { origin: "http://localhost:3007" } });
  await page.goto("/login"); await page.getByLabel("Email address", { exact: false }).fill(user.email); await page.getByLabel("Password", { exact: true }).fill(password);
  await page.locator('button[type="submit"]').click(); await expect(page).not.toHaveURL(/\/login/);
}
test("product uploads reject unauthorized and fake images, normalize valid images, and serve them", async ({ page, browser }) => {
  const anonymous = await browser.newContext();
  const uploadPath = "/api/platform/catalog/media/upload";
  const input = await sharp({ create: { width: 12, height: 8, channels: 3, background: "blue" } }).png().toBuffer();
  const rejected = await anonymous.request.post(`http://localhost:3007${uploadPath}`, { headers: { "content-type": "image/png" }, data: input }); expect(rejected.status()).toBe(401); expect(rejected.headers()["x-request-id"]).toBeTruthy(); await anonymous.close();
  await login(page, partner);
  expect((await page.request.post(uploadPath, { headers: { "content-type": "image/png" }, data: input })).status()).toBe(403);
  await login(page, admin);
  expect((await page.request.post(uploadPath, { headers: { "content-type": "image/png" }, data: Buffer.from("not an image") })).status()).toBe(400);
  const result = await page.request.post(uploadPath, { headers: { "content-type": "image/png" }, data: input }); expect(result.status(), await result.text()).toBe(201);
  const image = (await result.json()).data; expect(image.mimeType).toBe("image/webp"); expect(image.url).toMatch(/fp_[a-f0-9-]+\.webp$/);
  const fetched = await page.request.get(image.url); expect(fetched.ok()).toBe(true); expect(fetched.headers()["content-type"]).toContain("image/webp"); expect((await sharp(await fetched.body()).metadata()).width).toBe(12);
});
test("CSP permits hydration and session expiry keeps product form values", async ({ page }) => {
  await page.addInitScript(() => { window.auditCspViolations = []; window.addEventListener("securitypolicyviolation", (event) => window.auditCspViolations.push(event.violatedDirective)); });
  await login(page, admin); const response = await page.goto("/products");
  expect(response.headers()["content-security-policy"]).toContain("'strict-dynamic'");
  await page.getByRole("button", { name: /New Product|Create.*Product|New Tour/i }).first().click(); const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Tour basics", exact: true }).click();
  await dialog.getByLabel("Tour name *", { exact: true }).fill(`Keep my entered tour ${suffix}`);
  await selectOption(dialog.getByLabel("Category *", { exact: true }), category.id); await dialog.getByLabel("Location *", { exact: true }).fill("Cairo");
  await page.route("**/api/platform/catalog/products", async (route) => {
    if (route.request().method() === "POST") await route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ message: "Authentication is required.", requestId: "expired-session-test" }) }); else await route.continue();
  });
  await dialog.getByRole("button", { name: "Create draft", exact: true }).click();
  await expect(page.getByText("Your session has expired. Your entered details are still on this page.", { exact: true })).toBeVisible();
  await expect(dialog.getByLabel("Tour name *", { exact: true })).toHaveValue(`Keep my entered tour ${suffix}`); await expect(page).toHaveURL(/\/products/);
  expect(await page.evaluate(() => window.auditCspViolations)).toEqual([]);
});
test("draft document contract exposes age rules and cancellation selects the actual traveler", async ({ page }) => {
  await login(page, admin);
  const date = new Date(new Date(Date.now() + 7 * 86400000).toISOString().slice(0,10));
  const booking = await database.booking.create({ data: { productId: product.id, partnerCompanyId: company.id, serviceDate: date, adultCount: 2, childCount: 1, infantCount: 1, businessRulesVersion: 2, approvalStatus: "SUBMITTED",
    officialReference: `AUDIT-${randomUUID().slice(0, 24)}`, leadGuestName: "Audit lead guest", leadGuestPhone: "+201234567890", pickupHotelName: "Audit hotel", roomNumber: "405", customerCurrencyCode: "USD", expectedFpCollectionAmount: "0.00", settlementCurrencyCode: "USD",
    passengers: [{ ordinal: 0, name: "Adult removed" }, { ordinal: 1, name: "Adult stays" }, { ordinal: 2, name: "Child stays" }, { ordinal: 3, name: "Infant stays" }], createdByUserId: partner.id, updatedByUserId: partner.id,
    capacityReservation: { create: { productId: product.id, serviceDate: date, capacityMode: "UNLIMITED", units: 4, status: "HELD" } } } });
  const confirmation = await page.request.post(`/api/platform/bookings/submitted/${booking.id}/confirm`, { data: {} }); expect(confirmation.ok(), await confirmation.text()).toBe(true);
  await login(page, partner);
  const rules = await page.request.get(`/api/partner/bookings/products/${product.id}/document-requirements`); expect(rules.ok()).toBe(true);
  expect((await rules.json()).data[0]).toMatchObject({ adultRequirement: "NOT_REQUIRED", childRequirement: "REQUIRED", infantRequirement: "OPTIONAL" });
  await page.goto("/partner/bookings");
  await page.getByRole("button", { name: "Cancellation / No-show", exact: true }).click(); const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Preview cancellation", exact: true })).toBeDisabled();
  await dialog.getByRole("checkbox", { name: "Adult 1 · Adult removed", exact: true }).check();
  await dialog.getByRole("button", { name: "Preview cancellation", exact: true }).click();
  await expect(dialog.getByText("This cancellation is free and completes immediately.", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Confirm free cancellation", exact: true }).click();
  await expect(dialog.getByText("Free cancellation completed. Admin and partner were notified.", { exact: true })).toBeVisible();
  expect((await database.booking.findUniqueOrThrow({ where: { id: booking.id } })).passengers).toEqual([{ ordinal: 0, name: "Adult stays" }, { ordinal: 1, name: "Child stays" }, { ordinal: 2, name: "Infant stays" }]);
});

test("booking list rejects malformed pages without crashing and settings tabs support the keyboard", async ({ page }) => {
  const errors = []; page.on("pageerror", (error) => errors.push(error.message));
  await login(page, admin);
  await page.route("**/api/platform/bookings/submitted?*", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: [] }) }));
  await page.goto("/bookings");
  await expect(page.getByRole("alert").filter({ hasText: "The service returned an unexpected response." })).toBeVisible();
  await page.unroute("**/api/platform/bookings/submitted?*");
  await page.getByTitle("Refresh bookings", { exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "The service returned an unexpected response." })).toHaveCount(0);
  await page.goto("/settings");
  const first = page.getByRole("tab", { name: "Profile & Account", exact: true });
  const security = page.getByRole("tab", { name: "Security & Password", exact: true });
  await first.focus(); await first.press("ArrowRight"); await expect(security).toBeFocused(); await expect(security).toHaveAttribute("aria-selected", "true");
  await security.press("Home"); await expect(first).toBeFocused();
  await first.press("End"); await expect(page.getByRole("tab", { name: "System Health", exact: true })).toBeFocused();
  expect(errors).toEqual([]);
});
