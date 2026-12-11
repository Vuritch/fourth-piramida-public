import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { createPrismaClient } from "../packages/database/dist/client.js";
import { selectOption, resetAuthRateLimits } from "./test-fixtures.mjs";

const database = createPrismaClient(process.env.TEST_DATABASE_URL);
const requireApi = createRequire(new URL("../apps/api/package.json", import.meta.url));
const { hashPassword } = await import(pathToFileURL(requireApi.resolve("better-auth/crypto")).href);
const password = "modern-dialog-test-password";
const suffix = randomUUID().replaceAll("-", "");
let admin, category, profileUser;
test.beforeAll(async () => {
  const source = await database.platformLanguage.findFirstOrThrow({ where: { isSource: true } });
  admin = await database.user.create({ data: { name: "Dialog reviewer", email: `${suffix}@example.invalid`,
    role: "PLATFORM_ADMIN", emailVerified: true, preferredLanguageCode: source.code } });
  await database.account.create({ data: { accountId: admin.id, userId: admin.id, providerId: "credential", password: await hashPassword(password) } });
  profileUser = await database.user.create({ data: { name: "Profile owner", email: `profile-${suffix}@example.invalid`,
    role: null, emailVerified: true, preferredLanguageCode: source.code } });
  await database.account.create({ data: { accountId: profileUser.id, userId: profileUser.id, providerId: "credential", password: await hashPassword(password) } });
  category = await database.productCategory.create({ data: { code: `DIALOG_${suffix.toUpperCase()}`, name: `Dialog category ${suffix}` } });
});
test.beforeEach(async () => { await resetAuthRateLimits(database); });
test.afterAll(async () => { await database.$disconnect(); });
async function login(page, email = admin.email) {
  await page.goto("/login");
  await page.getByLabel("Email address", { exact: false }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}
async function accessibleDialog(page) {
  const results = await new AxeBuilder({ page }).include('[data-slot="dialog-content"]').withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(results.violations.filter((item) => ["serious", "critical"].includes(item.impact))).toEqual([]);
}
async function bounded(page) {
  const box = await page.getByRole("dialog").boundingBox();
  const viewport = page.viewportSize();
  expect(box.x).toBeGreaterThan(0); expect(box.y).toBeGreaterThan(0);
  expect(box.x + box.width).toBeLessThan(viewport.width);
  expect(box.y + box.height).toBeLessThan(viewport.height);
}
async function collapseAndReopen(dialog, title) {
  const button = dialog.locator("h3 > button").filter({ hasText: title });
  if (await button.getAttribute("aria-expanded") !== "true") await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  const panel = dialog.locator(`[id="${await button.getAttribute("aria-controls")}"]`);
  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expect(panel).toBeHidden();
  await expect(dialog.locator('h3 > button[aria-expanded="true"]')).toHaveCount(0);
  await button.press("Enter");
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await expect(panel).toBeVisible();
}

test("product dialog unlocks four tabs, retains edits and saves changes", async ({ page }) => {
  const errors = []; page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await login(page); await page.goto("/products");
  await page.getByRole("button", { name: /New Product|Create.*Product|New Tour/i }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible(); await bounded(page);
  await expect(dialog.getByRole("tab")).toHaveCount(4);
  await expect(dialog.getByRole("tab", { name: "Operations", exact: true })).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "Create draft", exact: true })).toHaveCount(1);
  await expect(dialog.getByLabel("Tour code", { exact: true })).toBeHidden();
  await page.screenshot({ path: ".local/clean-tour-create.png" });
  const basicsSection = dialog.getByRole("button", { name: "Tour basics", exact: true });
  await basicsSection.click(); await expect(basicsSection).toHaveAttribute("aria-expanded", "true");
  await dialog.getByLabel("Tour name *", { exact: true }).fill(`Compact tour ${suffix}`);
  await selectOption(dialog.getByLabel("Category *", { exact: true }), category.id);
  await dialog.getByLabel("Location *", { exact: true }).fill("Cairo");
  await dialog.getByText("Additional settings", { exact: true }).click();
  await expect(dialog.getByLabel("Tour code", { exact: true })).toHaveValue(`COMPACT_TOUR_${suffix.toUpperCase()}`);
  await dialog.getByText("Additional settings", { exact: true }).click();
  await expect(basicsSection).toHaveAttribute("aria-expanded", "true");
  const created = page.waitForResponse((res) => res.request().method() === "POST" && new URL(res.url()).pathname === "/api/platform/catalog/products");
  await dialog.locator('[data-slot="dialog-footer"]').getByRole("button", { name: "Create draft", exact: true }).click();
  const response = await created; expect(response.ok(), await response.text()).toBe(true);
  const product = (await response.json()).data;
  await expect(dialog.getByRole("tab", { name: "Operations", exact: true })).toBeEnabled();
  const shortDescription = dialog.getByRole("textbox", { name: "Short description", exact: true });
  await shortDescription.fill("Unsaved content stays available when changing sections.");
  await collapseAndReopen(dialog, "Content & translations");
  await expect(shortDescription).toHaveValue("Unsaved content stays available when changing sections.");
  await dialog.getByRole("button", { name: "Photos & gallery", exact: true }).click();
  await collapseAndReopen(dialog, "Photos & gallery");
  await dialog.getByRole("button", { name: "Content & translations", exact: true }).click();
  await expect(shortDescription).toHaveValue("Unsaved content stays available when changing sections.");
  await dialog.getByRole("button", { name: "Tour basics", exact: true }).click();
  await dialog.getByLabel("Tour name *", { exact: true }).fill(`Edited tour ${suffix}`);
  await collapseAndReopen(dialog, "Tour basics");
  await dialog.getByRole("tab", { name: "Operations", exact: true }).click();
  await dialog.getByRole("tab", { name: "Details", exact: true }).click();
  await expect(dialog.getByLabel("Tour name *", { exact: true })).toHaveValue(`Edited tour ${suffix}`);
  await dialog.getByRole("button", { name: "Save details", exact: true }).click();
  await expect.poll(async () => (await database.product.findUniqueOrThrow({ where: { id: product.id } })).name).toBe(`Edited tour ${suffix}`);
  await accessibleDialog(page);
  await page.screenshot({ path: ".local/modern-product-dialog.png" });
  await dialog.getByRole("tab", { name: "Pricing & policies", exact: true }).click();
  for (const title of ["Base & Partner Rates", "Options & add-ons", "Age rules & cancellation"]) await collapseAndReopen(dialog, title);
  await dialog.getByRole("tab", { name: "Operations", exact: true }).click();
  for (const title of ["Seasons & Tour Time Slots", "Guides & languages", "Partner access", "Document Requirements", "Booking Tags"]) await collapseAndReopen(dialog, title);
  await dialog.getByRole("tab", { name: "Operations", exact: true }).press("ArrowRight");
  await expect(dialog.getByRole("tab", { name: "Publish", exact: true })).toBeFocused();
  await expect(dialog.getByText(/Complete these before publishing/)).toBeVisible();
  await expect(dialog.getByText("Publication Blockers Detected", { exact: false })).toHaveCount(0);
  expect(await dialog.getByRole("button", { name: "Open section", exact: true }).count()).toBeLessThanOrEqual(7);
  await page.screenshot({ path: ".local/clean-tour-publish.png" });
  await page.route("**/api/platform/catalog/products/*/readiness", (route) => route.fulfill({ status: 503, contentType: "application/json", body: "{}" }));
  await dialog.getByRole("tab", { name: "Details", exact: true }).click();
  await dialog.getByRole("tab", { name: "Publish", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("Publish checks could not be loaded.");
  await expect(dialog.getByRole("button", { name: "Publish tour", exact: true })).toHaveCount(0);
  await page.unroute("**/api/platform/catalog/products/*/readiness");
  await dialog.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(dialog.getByText("Complete these before publishing", { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 }); await bounded(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: ".local/modern-product-dialog-mobile.png" });
  await dialog.getByRole("tab", { name: "Pricing & policies", exact: true }).click();
  await expect(dialog.getByText("Partner prices (optional)", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("combobox", { name: "Partner for custom pricing", exact: true })).toBeHidden();
  await accessibleDialog(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: ".local/clean-tour-pricing-mobile.png" });
  expect(errors).toEqual([]);
});

test("tour creation recovers from category and save failures without losing entered details", async ({ page }) => {
  await login(page); await page.goto("/products");
  await page.route("**/api/platform/catalog/categories", (route) => route.fulfill({ status: 503, contentType: "application/json", body: "{}" }));
  await page.getByRole("button", { name: /New Product|Create.*Product|New Tour/i }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("alert")).toContainText("The service is temporarily unavailable. Please try again.");
  await expect(dialog.getByRole("button", { name: "Create draft", exact: true })).toBeDisabled();
  await page.unroute("**/api/platform/catalog/categories");
  await dialog.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Create draft", exact: true })).toBeEnabled();
  await dialog.getByLabel("Tour name *", { exact: true }).fill(`Retry tour ${suffix}`);
  await selectOption(dialog.getByLabel("Category *", { exact: true }), category.id);
  await dialog.getByText("Additional settings", { exact: true }).click();
  await dialog.getByLabel("Tour name *", { exact: true }).fill("جولة تجريبية");
  await expect(dialog.getByLabel("Tour code", { exact: true })).toHaveValue(/^TOUR_[A-F0-9]{12}$/);
  await dialog.getByLabel("Tour name *", { exact: true }).fill(`Retry tour ${suffix}`);
  await dialog.getByLabel("Booking closes (hours before the tour time slot)", { exact: true }).fill("-1");
  await dialog.getByText("Additional settings", { exact: true }).click();
  await dialog.getByRole("button", { name: "Create draft", exact: true }).click();
  await expect(dialog.getByLabel("Booking closes (hours before the tour time slot)", { exact: true })).toBeVisible();
  await dialog.getByLabel("Booking closes (hours before the tour time slot)", { exact: true }).fill("2");
  await dialog.getByText("Additional settings", { exact: true }).click();
  await page.route("**/api/platform/catalog/products", (route) => route.request().method() === "POST" ? route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "Temporary save failure" }) }) : route.continue());
  await dialog.getByRole("button", { name: "Create draft", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("Temporary save failure");
  await expect(dialog.getByLabel("Tour name *", { exact: true })).toHaveValue(`Retry tour ${suffix}`);
  await page.unroute("**/api/platform/catalog/products");
  await dialog.getByRole("button", { name: "Create draft", exact: true }).click();
  await expect(dialog.getByRole("tab", { name: "Operations", exact: true })).toBeEnabled();
  expect(await database.product.count({ where: { name: `Retry tour ${suffix}` } })).toBe(1);
});

test("publish checklist preserves draft after a failed publish, then publishes and unpublishes", async ({ page }) => {
  const languages = await database.platformLanguage.findMany({ where: { isEnabled: true, requireBusinessContent: true } });
  for (const language of languages) await database.productCategoryTranslation.upsert({ where: { categoryId_locale: { categoryId: category.id, locale: language.code } }, create: { categoryId: category.id, locale: language.code, name: "Publish fixture category" }, update: {} });
  const tour = await database.product.create({ data: { code: `PUBLISH_${suffix.toUpperCase()}`, name: "Publish checklist fixture", categoryId: category.id,
    serviceLocation: "Cairo", bookingUnit: "PER_GROUP", durationMinutes: 120,
    translations: { create: languages.map((language) => ({ locale: language.code, name: "Publish checklist fixture", shortDescription: "Complete isolated publish fixture." })) },
    media: { create: { role: "COVER", sourceUrl: "https://example.invalid/fixture-cover.png", mimeType: "image/png", altText: "Isolated fixture cover" } },
    availabilityPolicy: { create: { serviceMode: "DATE_ONLY", timeZone: "Africa/Cairo", localStartTime: "09:00", capacityMode: "UNLIMITED" } },
    operatingSeasons: { create: { startDate: new Date("2026-01-01"), endDate: new Date("2030-01-01"), weekdays: [0, 1, 2, 3, 4, 5, 6] } } } });
  await database.productBasePrice.create({ data: { productId: tour.id, chargeUnit: "UNIT", amount: "100.00", createdByUserId: admin.id } });
  await login(page); await page.goto(`/products?productId=${tour.id}`);
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("tab", { name: "Publish", exact: true }).click();
  await expect(dialog.getByText("Ready to publish", { exact: true })).toBeVisible();
  await accessibleDialog(page);
  const publishResponses = [];
  page.on("response", (response) => { if (response.request().method() === "POST" && new URL(response.url()).pathname === `/api/platform/catalog/products/${tour.id}/status`) publishResponses.push(response); });
  await page.route(`**/api/platform/catalog/products/${tour.id}/status`, (route) => JSON.parse(route.request().postData()).status === "PUBLISHED" ? route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "Temporary publication failure" }) }) : route.continue());
  await dialog.getByRole("button", { name: "Publish tour", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("Temporary publication failure");
  expect((await database.product.findUniqueOrThrow({ where: { id: tour.id } })).status).toBe("DRAFT");
  expect(publishResponses.map((response) => JSON.parse(response.request().postData()).status)).toEqual(["PUBLISHED"]);
  expect(publishResponses[0].status()).toBe(503);
  await page.unroute(`**/api/platform/catalog/products/${tour.id}/status`);
  publishResponses.length = 0;
  await dialog.getByRole("button", { name: "Publish tour", exact: true }).click();
  await expect.poll(async () => (await database.product.findUniqueOrThrow({ where: { id: tour.id } })).status).toBe("PUBLISHED");
  expect(publishResponses.map((response) => JSON.parse(response.request().postData()).status)).toEqual(["PUBLISHED"]);
  expect(publishResponses[0].ok()).toBe(true);
  await expect(dialog.getByRole("button", { name: "Unpublish Tour", exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Unpublish Tour", exact: true }).click();
  await expect.poll(async () => (await database.product.findUniqueOrThrow({ where: { id: tour.id } })).status).toBe("UNPUBLISHED");
  await expect(dialog.getByRole("button", { name: "Publish tour", exact: true })).toBeEnabled();
});

test("partner dialog validates invitation details and persists active partner and invitation", async ({ page }) => {
  await login(page); await page.goto("/partners");
  await page.getByRole("button", { name: "Onboard New Partner", exact: true }).click();
  const dialog = page.getByRole("dialog"); await expect(dialog).toBeVisible(); await bounded(page);
  await expect(dialog.getByRole("button", { name: /Contact & access/ })).toBeDisabled();
  const companySection = dialog.locator("h3 > button").filter({ hasText: "Company details" });
  await companySection.click(); await expect(companySection).toHaveAttribute("aria-expanded", "true");
  await dialog.getByLabel("Legal Registered Entity Name *", { exact: true }).fill(`Dialog agency ${suffix}`);
  await expect(companySection).toHaveAttribute("aria-expanded", "true");
  await collapseAndReopen(dialog, "Company details");
  await expect(dialog.getByLabel("Legal Registered Entity Name *", { exact: true })).toHaveValue(`Dialog agency ${suffix}`);
  await dialog.getByRole("button", { name: "Continue to contact & access", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Create partner", exact: true })).toBeDisabled();
  await dialog.getByLabel("Corporate Business Email Address", { exact: true }).fill(`operator-${suffix}@example.invalid`);
  await dialog.getByLabel("Administrator Full Name", { exact: true }).fill("Portal owner");
  await collapseAndReopen(dialog, "Contact & access");
  await expect(dialog.getByLabel("Administrator Full Name", { exact: true })).toHaveValue("Portal owner");
  await accessibleDialog(page);
  await page.screenshot({ path: ".local/modern-partner-dialog.png" });
  await dialog.getByRole("button", { name: "Create partner", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Partner created", exact: true })).toBeVisible();
  await expect(dialog.getByText("Primary Operator Invitation Ready", { exact: true })).toBeVisible();
  const partner = await database.partnerCompany.findFirstOrThrow({ where: { legalName: `Dialog agency ${suffix}` } });
  expect(partner.status).toBe("ACTIVE");
  expect(await database.partnerInvitation.count({ where: { partnerCompanyId: partner.id } })).toBe(1);
  await dialog.getByRole("button", { name: "Done & Back to Directory", exact: true }).click();
  await expect(dialog).toHaveCount(0);
});

test("failed activation reports the saved partner and prevents duplicate creation", async ({ page }) => {
  await login(page); await page.goto("/partners");
  await page.getByRole("button", { name: "Onboard New Partner", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Legal Registered Entity Name *", { exact: true }).fill(`Partial agency ${suffix}`);
  await dialog.getByRole("button", { name: "Continue to contact & access", exact: true }).click();
  await dialog.getByRole("checkbox", { name: /Automatically generate partner portal/ }).uncheck();
  await page.route("**/api/platform/partners/*/status", (route) => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "Fixture failure" }) }));
  await dialog.getByRole("button", { name: "Create partner", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("Partner created, but review status could not be applied.");
  await expect(dialog.getByRole("button", { name: "Create partner", exact: true })).toHaveCount(0);
  expect(await database.partnerCompany.count({ where: { legalName: `Partial agency ${suffix}` } })).toBe(1);
});

test("public registration uses a two-section dialog and submits a validated account", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/register");
  const dialog = page.getByRole("dialog"); await expect(dialog).toBeVisible(); await bounded(page);
  await expect(dialog.getByRole("button", { name: /Account & preferences/ })).toBeDisabled();
  const companySection = dialog.locator("h3 > button").filter({ hasText: "Company details" });
  await companySection.click(); await expect(companySection).toHaveAttribute("aria-expanded", "true");
  await dialog.locator("#legalName").fill(`Registered agency ${suffix}`);
  await expect(companySection).toHaveAttribute("aria-expanded", "true");
  await collapseAndReopen(dialog, "Company details");
  await dialog.getByRole("button", { name: "Continue to contact details", exact: true }).click();
  await dialog.locator("#contactName").fill("Registered owner");
  await dialog.locator("#contactEmail").fill(`registered-${suffix}@example.invalid`);
  await dialog.locator("#password").fill(password);
  await dialog.locator("#confirmPassword").fill(password);
  await collapseAndReopen(dialog, "Account & preferences");
  await expect(dialog.locator("#password")).toHaveValue(password);
  await accessibleDialog(page);
  await dialog.getByRole("button", { name: "Submit Partner Application", exact: true }).click();
  await expect(page.getByText(/Application (Received|Submitted)/).first()).toBeVisible();
  expect(await database.user.count({ where: { email: `registered-${suffix}@example.invalid` } })).toBe(1);
});

test("profile completion sections collapse and retain inputs after prerequisites unlock", async ({ page }) => {
  await login(page, profileUser.email); await page.goto("/complete-profile");
  const dialog = page.getByRole("dialog"); await expect(dialog).toBeVisible();
  await expect(dialog.locator("h3 > button").filter({ hasText: "Contact & preferences" })).toBeDisabled();
  const companySection = dialog.locator("h3 > button").filter({ hasText: "Company details" });
  await companySection.click(); await expect(companySection).toHaveAttribute("aria-expanded", "true");
  await dialog.locator("#legalName").fill(`Profile agency ${suffix}`);
  await expect(companySection).toHaveAttribute("aria-expanded", "true");
  await collapseAndReopen(dialog, "Company details");
  await expect(dialog.locator("#legalName")).toHaveValue(`Profile agency ${suffix}`);
  await dialog.getByRole("button", { name: "Continue to contact details", exact: true }).click();
  await dialog.locator("#contactName").fill("Updated profile owner");
  await collapseAndReopen(dialog, "Contact & preferences");
  await expect(dialog.locator("#contactName")).toHaveValue("Updated profile owner");
  await expect(dialog.getByRole("button", { name: "Complete Partner Profile", exact: true })).toBeEnabled();
});
