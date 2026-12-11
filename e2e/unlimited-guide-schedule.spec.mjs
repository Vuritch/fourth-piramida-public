import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { createPrismaClient } from "../packages/database/dist/client.js";
import { resetAuthRateLimits } from "./test-fixtures.mjs";

const schema = new URL(process.env.TEST_DATABASE_URL).searchParams.get("schema");
if (!/^fp_test_[a-z0-9_]+$/.test(schema ?? "")) throw new Error("Unlimited schedule browser tests require an isolated schema.");
const db = createPrismaClient(process.env.TEST_DATABASE_URL);
const apiRequire = createRequire(new URL("../apps/api/package.json", import.meta.url));
const { hashPassword } = await import(pathToFileURL(apiRequire.resolve("better-auth/crypto")).href);
const tag = randomUUID().slice(0, 8), password = "unlimited-guide-browser-password-2026";
let admin, partner, tours;
const future = new Date(Date.now() + 5 * 366 * 86400000);
future.setUTCHours(0, 0, 0, 0); future.setUTCDate(future.getUTCDate() + (7 - future.getUTCDay()) % 7);
const date = (days = 0) => new Date(future.getTime() + days * 86400000).toISOString().slice(0, 10);
const base = "/api/platform/catalog";
test.beforeAll(async () => {
  const source = await db.platformLanguage.findFirstOrThrow({ where: { isSource: true } });
  const company = await db.partnerCompany.create({ data: { legalName: "Unlimited schedules " + tag, status: "ACTIVE" } });
  const createUser = async (role) => {
    const user = await db.user.create({ data: { name: "Schedule " + role, email: "unlimited-" + role.toLowerCase() + "-" + tag + "@example.invalid",
      role, emailVerified: true, preferredLanguageCode: source.code, ...(role === "PARTNER_ADMIN" ? { partnerCompanyId: company.id } : {}) } });
    await db.account.create({ data: { userId: user.id, accountId: user.id, providerId: "credential", password: await hashPassword(password) } });
    return user;
  };
  admin = await createUser("PLATFORM_ADMIN"); partner = await createUser("PARTNER_ADMIN");
  const category = await db.productCategory.create({ data: { code: "UNLIMITED_" + tag.toUpperCase(), name: "Schedule browser tours" } });
  tours = await Promise.all(["REQUIRED", "NONE"].map((guideLanguageMode, index) => db.product.create({ data: {
    name: "Unlimited language tour " + index + " " + tag, code: "UNLIMITED_" + index + "_" + tag.toUpperCase(), categoryId: category.id,
    serviceLocation: "Cairo", durationMinutes: 120, bookingUnit: "PER_PERSON", status: "PUBLISHED", guestLanguageCodes: ["en", "pl"], guideLanguageMode,
    basePrices: { create: [{ chargeUnit: "ADULT", amount: "60", createdByUserId: admin.id }, { chargeUnit: "CHILD", amount: "30", createdByUserId: admin.id }] },
    availabilityPolicy: { create: { serviceMode: "SCHEDULED", timeZone: "Africa/Cairo", localStartTime: "09:00", capacityMode: "UNLIMITED" } },
    operatingSeasons: { create: { startDate: new Date(Date.now() - 86400000), weekdays: [0, 1, 2, 3, 4, 5, 6] } },
    departureRules: { create: ["09:00", "14:00"].map((localTime) => ({ localTime, startDate: new Date(Date.now() - 86400000), weekdays: [0, 1, 2, 3, 4, 5, 6] })) },
  } })));
});
test.beforeEach(async () => { await resetAuthRateLimits(db); });
test.afterAll(async () => { await db.$disconnect(); });
async function login(page, user, path) {
  await page.goto("/login"); await page.getByLabel("Email address", { exact: false }).fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(password); await page.getByRole("button", { name: "Sign in to Workspace", exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/); await page.goto(path);
}
async function open(page, index) {
  await login(page, admin, "/products?productId=" + tours[index].id + "&section=guides");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Guide availability by language", exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Unlimited", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Unlimited", exact: true })).toHaveAttribute("aria-pressed", "true");
  await dialog.getByRole("button", { name: "09:00", exact: true }).click();
  return dialog;
}
async function coverage(page, product, days = 0) {
  const response = await page.request.get(base + "/guide-assignments/coverage?productId=" + product.id + "&serviceDate=" + date(days));
  expect(response.ok()).toBe(true); return (await response.json()).data;
}
const assigned = (value, time = "09:00") => value.departures.find((row) => row.localTime === time).assignedLanguages.map((row) => row.languageCode);

test("Admin saves Unlimited; exact future coverage persists and Partner sees no end date", async ({ page, browser }) => {
  const dialog = await open(page, 0);
  const request = page.waitForRequest((request) => request.url().endsWith("/guide-assignments/schedule-rule") && request.method() === "POST");
  await dialog.getByRole("button", { name: "Set Guide for Every Sunday", exact: true }).click();
  const submitted = (await request).postDataJSON();
  expect(submitted.unlimited).toBe(true); expect(submitted.endDate).toBeUndefined(); expect(submitted.departureLocalTimes).toEqual(["09:00"]);
  await expect(page.getByText("Guide schedule saved with no end date.", { exact: true })).toBeVisible();
  await expect(dialog.getByText("No end date", { exact: true }).first()).toBeVisible();
  expect(assigned(await coverage(page, tours[0]))).toEqual(["en"]);
  expect(assigned(await coverage(page, tours[0]), "14:00")).toEqual([]);
  expect(assigned(await coverage(page, tours[0], 1))).toEqual([]);
  expect(await db.guideAssignment.count({ where: { productId: tours[0].id } })).toBe(0);
  const invalid = await page.request.post(base + "/guide-assignments/schedule-rule", { data: { ...submitted, endDate: date() } });
  expect(invalid.status()).toBe(400);
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await dialog.getByRole("button", { name: "Unlimited", exact: true }).scrollIntoViewIfNeeded();
    expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    expect(await dialog.getByRole("button", { name: "Unlimited", exact: true }).evaluate((element) =>
      element.parentElement.scrollWidth <= element.parentElement.clientWidth)).toBe(true);
    const audit = await new AxeBuilder({ page }).include('[data-slot="dialog-content"]').withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(audit.violations.filter((row) => ["serious", "critical"].includes(row.impact))).toEqual([]);
    await page.screenshot({ path: ".local/unlimited-guide-schedule-" + width + ".png", animations: "disabled" });
  }
  await page.reload(); await expect(page.getByRole("dialog").getByText("No end date", { exact: true }).first()).toBeVisible();
  const context = await browser.newContext({ baseURL: "http://localhost:3007", viewport: { width: 1440, height: 900 } });
  try {
    const partnerPage = await context.newPage(); await login(partnerPage, partner, "/partner/products");
    await partnerPage.getByRole("textbox", { name: "Search tours", exact: true }).fill(tours[0].name);
    const card = partnerPage.getByRole("region", { name: "Tour results", exact: true })
      .locator('[data-slot="card"]').filter({ has: partnerPage.getByRole("heading", { name: tours[0].name, exact: true }) });
    await card.getByRole("button", { name: "View details", exact: true }).click();
    const section = partnerPage.getByRole("region", { name: "Guide availability", exact: true });
    await expect(section.locator('[data-slot="badge"]')).toHaveText(["English"]);
    await expect(section).toContainText("Every Sunday"); await expect(section.locator('time[datetime="09:00"]')).toHaveText(/^(09:00|9:00 AM)$/);
    await expect(section.getByText("No end date", { exact: true })).toBeVisible();
    const denied = await partnerPage.request.post(base + "/guide-assignments/schedule-rule", { data: submitted }); expect(denied.status()).toBe(403);
  } finally { await context.close(); }
});

test("failed Unlimited save retries, date removal/restoration works, and Clear stops recurrence", async ({ page }) => {
  const dialog = await open(page, 1);
  let failures = 1;
  await page.route("**/guide-assignments/schedule-rule", (route) => failures-- > 0 ? route.fulfill({ status: 503,
    contentType: "application/json", body: JSON.stringify({ message: "Schedule service temporarily unavailable" }) }) : route.continue());
  const save = dialog.getByRole("button", { name: "Set Guide for Every Sunday", exact: true });
  await save.click(); await expect(page.getByText("Schedule service temporarily unavailable", { exact: true })).toBeVisible();
  expect(assigned(await coverage(page, tours[1]))).toEqual([]); await expect(save).toBeEnabled();
  await save.click();
  await expect(page.getByText("Guide schedule saved with no end date.", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Clear schedule", exact: true })).toBeVisible();
  await expect(dialog.getByText("No end date", { exact: true }).first()).toBeVisible();
  await dialog.getByRole("button", { name: "Open inspector", exact: true }).click();
  await dialog.getByLabel("Service date for language availability", { exact: true }).fill(date());
  await dialog.getByLabel("Service date for language availability", { exact: true }).press("Tab");
  await expect(dialog.getByLabel("Service date for language availability", { exact: true })).toHaveValue(date().split("-").reverse().join("-"));
  const departure = dialog.getByRole("group", { name: "Guide availability for 09:00", exact: true });
  const active = departure.getByRole("button", { name: "English Guide active", exact: true });
  await expect(active).toBeVisible(); await active.click();
  const missing = departure.getByRole("button", { name: "English No guide", exact: true });
  await expect(missing).toBeEnabled(); expect(assigned(await coverage(page, tours[1]))).toEqual([]);
  expect(assigned(await coverage(page, tours[1], 7))).toEqual(["en"]);
  await missing.click(); await expect(active).toBeVisible(); expect(assigned(await coverage(page, tours[1]))).toEqual(["en"]);
  await dialog.getByRole("button", { name: "Clear schedule", exact: true }).click();
  await expect(dialog.getByText("No guide schedules configured yet.", { exact: true })).toBeVisible();
  expect(assigned(await coverage(page, tours[1], 7))).toEqual([]);
});
