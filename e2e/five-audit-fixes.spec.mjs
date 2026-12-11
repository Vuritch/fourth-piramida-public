import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { createPrismaClient } from "../packages/database/dist/client.js";
import { canonicalLanguageCode } from "../packages/localization/dist/index.js";
import { selectOption, resetAuthRateLimits } from "./test-fixtures.mjs";

const database = createPrismaClient(process.env.TEST_DATABASE_URL);
const requireApi = createRequire(new URL("../apps/api/package.json", import.meta.url));
const { hashPassword } = await import(pathToFileURL(requireApi.resolve("better-auth/crypto")).href);
const suffix = randomUUID().replaceAll("-", "");
const password = "five-audit-fixes-browser-password";
const origin = "http://localhost:3007";
const language = canonicalLanguageCode(`qaf-${String(Math.floor(Math.random() * 1000)).padStart(3, "0")}`);
let admin, partner, profileUser, tour, rule;

test.beforeAll(async () => {
  const source = await database.platformLanguage.findFirstOrThrow({ where: { isSource: true } });
  const company = await database.partnerCompany.create({ data: { legalName: `Five fixes ${suffix}`, status: "ACTIVE" } });
  const hash = await hashPassword(password);
  async function user(label, role, partnerCompanyId = null) {
    const result = await database.user.create({ data: { name: "Five fixes reviewer", email: `${label}-${suffix}@example.invalid`,
      role, partnerCompanyId, emailVerified: true, preferredLanguageCode: source.code } });
    await database.account.create({ data: { accountId: result.id, userId: result.id, providerId: "credential", password: hash } });
    return result;
  }
  admin = await user("admin", "PLATFORM_ADMIN");
  partner = await user("partner", "PARTNER_ADMIN", company.id);
  profileUser = await user("profile", null);
  const category = await database.productCategory.create({ data: { code: `FIVE_${suffix.toUpperCase()}`, name: "Five fixes category" } });
  tour = await database.product.create({ data: { code: `FIVE_${suffix.toUpperCase()}`, name: `Five fixes tour ${suffix}`,
    categoryId: category.id, serviceLocation: "Cairo", bookingUnit: "PER_GROUP", status: "DRAFT" } });
  rule = await database.productDocumentRequirement.create({ data: { productId: tour.id, code: "PASSPORT", title: "Passport copy",
    scope: "BOOKING", isRequired: true, allowedMimeTypes: ["application/pdf"], maxSizeBytes: 5 * 1048576 } });
});
test.beforeEach(async () => { await resetAuthRateLimits(database); });
test.afterAll(async () => {
  await database.platformLanguage.updateMany({ where: { code: language }, data: { isEnabled: false } });
  await database.$disconnect();
});

async function login(page, user = admin) {
  await page.goto("/login");
  await page.locator('input[type="email"]').fill(user.email);
  await page.locator('input[name="password"]').fill(password);
  await page.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}
async function documentEditor(page) {
  await page.goto(`/products?productId=${tour.id}`);
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("tab", { name: "Operations", exact: true }).click();
  await dialog.getByRole("button", { name: "Document Requirements", exact: true }).click();
  await expect(dialog.getByLabel("Code", { exact: true })).toHaveValue("PASSPORT");
  return dialog;
}

test("admin dashboard links to existing workspaces without the removed hotels tile", async ({ page }) => {
  await login(page); await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator('a[href="/hotels"]')).toHaveCount(0);
  await page.getByRole("main").locator('a[href="/products"]').first().click();
  await expect(page).toHaveURL(/\/products$/);
  await expect(page.getByRole("button", { name: /New Product|New Tour/, exact: true })).toBeVisible();
});

test("an admin catalog page read denied by the API opens access denied", async ({ page }) => {
  await login(page);
  await page.route("**/api/platform/catalog/products?**", (route) => route.fulfill({ status: 403,
    contentType: "application/json", body: JSON.stringify({ message: "Catalog access denied" }) }));
  await page.goto("/products");
  await expect(page).toHaveURL(/\/access-denied$/);
  await expect(page.getByRole("heading", { name: "Workspace unavailable" })).toBeVisible();
});

test("a partner catalog page read denied by the API opens access denied", async ({ page }) => {
  await login(page, partner);
  await page.route("**/api/partner/catalog?**", (route) => route.fulfill({ status: 403,
    contentType: "application/json", body: JSON.stringify({ message: "Partner catalog access denied" }) }));
  await page.goto("/partner/products");
  await expect(page).toHaveURL(/\/access-denied$/);
  await expect(page.getByRole("heading", { name: "Workspace unavailable" })).toBeVisible();
});

test("document rules save loaded records, retain edits after a denied save, and deactivate or restore the same rule", async ({ page }) => {
  const errors = []; page.on("pageerror", (error) => errors.push(error.message));
  await login(page);
  let dialog = await documentEditor(page);
  await dialog.getByLabel("Title", { exact: true }).fill("Updated passport copy");
  const endpoint = `**/api/platform/catalog/products/${tour.id}/document-requirements`;
  await page.route(endpoint, (route) => route.request().method() === "PUT" ? route.fulfill({ status: 403,
    contentType: "application/json", body: JSON.stringify({ message: "Document rule save denied" }) }) : route.continue());
  await dialog.getByRole("button", { name: "Save document rules", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("Document rule save denied");
  await expect(page).toHaveURL(/\/products/);
  await expect(dialog.getByLabel("Title", { exact: true })).toHaveValue("Updated passport copy");
  await page.unroute(endpoint);
  await dialog.getByRole("button", { name: "Save document rules", exact: true }).click();
  await expect.poll(async () => (await database.productDocumentRequirement.findUniqueOrThrow({ where: { id: rule.id } })).title).toBe("Updated passport copy");
  await dialog.getByRole("button", { name: "Deactivate", exact: true }).click();
  await expect(dialog.getByLabel("Code", { exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Save document rules", exact: true }).click();
  await expect.poll(async () => (await database.productDocumentRequirement.findUniqueOrThrow({ where: { id: rule.id } })).isActive).toBe(false);
  await page.reload();
  dialog = page.getByRole("dialog");
  await dialog.getByRole("tab", { name: "Operations", exact: true }).click();
  await dialog.getByRole("button", { name: "Document Requirements", exact: true }).click();
  await dialog.getByRole("checkbox", { name: /Inactive/ }).check();
  await expect(dialog.getByLabel("Code", { exact: true })).toHaveValue("PASSPORT");
  await dialog.getByRole("button", { name: "Activate", exact: true }).click();
  await dialog.getByRole("button", { name: "Save document rules", exact: true }).click();
  await expect.poll(async () => (await database.productDocumentRequirement.findUniqueOrThrow({ where: { id: rule.id } })).isActive).toBe(true);
  expect(await database.productDocumentRequirement.count({ where: { productId: tour.id, code: "PASSPORT" } })).toBe(1);
  expect(errors).toEqual([]);
});

test("translated registration and profile forms submit stable business types", async ({ page, browser }) => {
  test.setTimeout(180000);
  await login(page);
  const headers = { origin, "content-type": "application/json" };
  expect((await page.request.post("/api/platform/languages", { headers,
    data: { code: language, name: "Five fixes language", nativeName: "Five fixes language", direction: "LTR" } })).status()).toBe(201);
  expect((await page.request.patch(`/api/platform/languages/${language}`, { headers,
    data: { requireBusinessContent: false } })).status()).toBe(200);
  const template = await (await page.request.get(`/api/platform/languages/${language}/template?missing=1&limit=10000`)).json();
  for (const item of Object.values(template.messages)) item.translation = `⟦${item.source}⟧`;
  expect((await page.request.post(`/api/platform/languages/${language}/import`, { headers, data: template })).ok()).toBe(true);
  expect((await page.request.patch(`/api/platform/languages/${language}`, { headers, data: { isEnabled: true } })).status()).toBe(200);
  const context = await browser.newContext({ baseURL: origin });
  await context.addCookies([{ name: "fp_locale", value: language, url: origin }]);
  const applicant = await context.newPage();
  const chosen = "Destination Management Company (DMC)";
  await applicant.goto("/register");
  await expect(applicant.locator("html")).toHaveAttribute("lang", language);
  await expect(applicant.locator('#businessType option:checked')).toHaveText("⟦Tour Operator / Wholesaler⟧");
  await applicant.locator("#legalName").fill(`Translated application ${suffix}`);
  await selectOption(applicant.locator("#businessType"), { label: `⟦${chosen}⟧` });
  await applicant.getByRole("button", { name: /⟦Account & preferences⟧/ }).click();
  await applicant.locator("#contactName").fill("Translated applicant");
  await applicant.locator("#contactEmail").fill(`application-${suffix}@example.invalid`);
  await applicant.locator("#password").fill(password);
  await applicant.locator("#confirmPassword").fill(password);
  await applicant.getByRole("button", { name: "⟦Submit Partner Application⟧", exact: true }).click();
  await expect.poll(async () => (await database.partnerCompany.findFirst({ where: { legalName: `Translated application ${suffix}` } }))?.businessType).toBe(chosen);
  await context.close();

  const profileContext = await browser.newContext({ baseURL: origin });
  const profile = await profileContext.newPage();
  await login(profile, profileUser);
  await database.user.update({ where: { id: profileUser.id }, data: { preferredLanguageCode: language } });
  await profileContext.addCookies([{ name: "fp_locale", value: language, url: origin }]);
  await profile.goto("/complete-profile");
  await expect(profile.locator("html")).toHaveAttribute("lang", language);
  await expect(profile.locator('#businessType option:checked')).toHaveText("⟦Tour Operator / Wholesaler⟧");
  await profile.locator("#legalName").fill(`Translated profile ${suffix}`);
  await selectOption(profile.locator("#businessType"), { label: "⟦Online Travel Agency (OTA)⟧" });
  await profile.getByRole("button", { name: "⟦Complete Partner Profile⟧", exact: true }).click();
  await expect.poll(async () => (await database.partnerCompany.findFirst({ where: { legalName: `Translated profile ${suffix}` } }))?.businessType).toBe("Online Travel Agency (OTA)");
  await profileContext.close();
});
