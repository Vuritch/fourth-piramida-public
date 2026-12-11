import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { createPrismaClient } from "../packages/database/dist/client.js";
import { selectOption, resetAuthRateLimits } from "./test-fixtures.mjs";

const database = createPrismaClient(process.env.TEST_DATABASE_URL);
const apiRequire = createRequire(new URL("../apps/api/package.json", import.meta.url));
const { hashPassword } = await import(pathToFileURL(apiRequire.resolve("better-auth/crypto")).href);
const suffix = randomUUID().replaceAll("-", "");
const password = "guides-modern-ui-password-2026";
let admin, tours;
const date = (offset) => {
  const value = new Date(Date.now() + offset * 86400000);
  return value.toISOString().slice(0, 10);
};

test.beforeAll(async () => {
  const source = await database.platformLanguage.findFirstOrThrow({ where: { isSource: true } });
  admin = await database.user.create({
    data: {
      name: "Guide reviewer",
      email: `guides-${suffix}@example.invalid`,
      role: "PLATFORM_ADMIN",
      emailVerified: true,
      preferredLanguageCode: source.code,
    },
  });
  await database.account.create({
    data: {
      userId: admin.id,
      accountId: admin.id,
      providerId: "credential",
      password: await hashPassword(password),
    },
  });
  const category = await database.productCategory.create({
    data: { code: `GUIDES_${suffix.toUpperCase()}`, name: `Guide tours ${suffix}` },
  });
  tours = await Promise.all(
    ["City", "Desert"].map((name) =>
      database.product.create({
        data: {
          name: `${name} tour ${suffix}`,
          code: `GUIDE_${name}_${suffix}`.toUpperCase(),
          categoryId: category.id,
          serviceLocation: "Cairo",
          bookingUnit: "PER_PERSON",
          durationMinutes: 120,
          status: "PUBLISHED",
          guestLanguageCodes: ["en", "pl"],
          guideLanguageMode: "NONE",
          availabilityPolicy: {
            create: {
              serviceMode: "DATE_ONLY",
              capacityMode: "UNLIMITED",
              timeZone: "Africa/Cairo",
              localStartTime: "09:00",
            },
          },
          operatingSeasons: {
            create: {
              startDate: new Date(date(-1)),
              endDate: new Date(date(370)),
              weekdays: [0, 1, 2, 3, 4, 5, 6],
            },
          },
        },
      }),
    ),
  );
});

test.beforeEach(async () => {
  await resetAuthRateLimits(database);
});

test.afterAll(async () => {
  await database.$disconnect();
});

async function login(page, path = "/products") {
  await page.goto("/login");
  await page.getByLabel("Email address", { exact: false }).fill(admin.email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in to Workspace", exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.goto(path);
}

async function accessible(page, dialog = false) {
  const result = await new AxeBuilder({ page })
    .include(dialog ? '[data-slot="dialog-content"]' : "main")
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();
  expect(result.violations.filter((row) => ["serious", "critical"].includes(row.impact))).toEqual([]);
}

test("guides page is removed: sidebar link is absent and /guides redirects to /products", async ({ page }) => {
  test.setTimeout(120000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await login(page, "/products");

  // Navigation does not have /guides
  await expect(page.locator('a[href="/guides"]')).toHaveCount(0);

  // Directly navigating to /guides redirects to /products
  await page.goto("/guides");
  await expect(page).toHaveURL(/\/products/);
  expect(errors).toEqual([]);
});

test("Admin creates a tour and configures guide schedule with Every Sunday preset on desktop and mobile", async ({ page }) => {
  test.setTimeout(180000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await login(page, "/products");

  await page.getByRole("button", { name: "New Product", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const name = `Draft guide tour ${suffix}`;
  await dialog.getByLabel("Tour name *", { exact: true }).fill(name);
  await selectOption(dialog.getByRole("combobox", { name: /^Category/ }), tours[0].categoryId);
  await dialog.getByLabel("Location *", { exact: true }).fill("Cairo");
  await dialog.getByLabel("Duration (hours) *", { exact: true }).fill("2");
  await dialog.getByRole("button", { name: "Create draft", exact: true }).click();
  await expect(dialog.getByRole("tab", { name: "Operations", exact: true })).toBeEnabled();

  const draft = await database.product.findFirstOrThrow({ where: { name } });
  expect(draft.status).toBe("DRAFT");

  // Configure availability first
  await dialog.getByRole("tab", { name: "Operations", exact: true }).click();
  await dialog.getByText("Recurring schedule and advanced settings", { exact: true }).click();
  await selectOption(dialog.getByRole("combobox", { name: /^Service mode/ }), "DATE_ONLY");
  await dialog.getByLabel("IANA time zone", { exact: true }).fill("Africa/Cairo");
  await dialog.getByLabel("Local service start", { exact: true }).fill("09:00");
  await dialog.getByRole("button", { name: "Add season", exact: true }).click();
  await dialog.getByLabel("From", { exact: true }).fill(date(1));
  await dialog.getByLabel("Until (optional)", { exact: true }).fill(date(180));
  await dialog.getByRole("button", { name: "Save availability", exact: true }).click();
  await expect.poll(async () => await database.productOperatingSeason.count({ where: { productId: draft.id } })).toBe(1);

  // Open Guides & languages
  await dialog.getByRole("button", { name: "Guides & languages", exact: true }).click();

  // Guide schedules remain operational; booking no longer requires staffing.
  await expect(dialog.getByRole("switch", { name: "Require a guide to book", exact: true })).toHaveCount(0);
  await dialog.getByLabel("Change reason (optional)", { exact: true }).fill("Save supported tour languages");
  await dialog.getByRole("button", { name: "Save language settings", exact: true }).click();
  await expect(dialog.getByText("Tour language settings saved.", { exact: true })).toBeVisible();

  // Test Every Sunday preset
  await dialog.getByRole("button", { name: "Every Sunday", exact: true }).click();
  await dialog.getByRole("button", { name: "Apply Guide Schedule", exact: true }).click();
  await expect(dialog.getByText(/Guide schedule applied:/, { exact: false })).toBeVisible();

  // Verify active schedule card displays Every Sunday
  await expect(dialog.getByText("Every Sunday", { exact: true })).toBeVisible();

  // Check database for guide assignments
  const assignmentCount = await database.guideAssignment.count({
    where: { productId: draft.id, languageCode: "en" },
  });
  expect(assignmentCount).toBeGreaterThan(0);

  // Mobile viewport check
  await page.setViewportSize({ width: 393, height: 852 });
  await accessible(page, true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: ".local/tour-guide-schedule-mobile.png", animations: "disabled" });

  expect(errors).toEqual([]);
});

test("Admin spot-checks single date guide availability and clears schedule", async ({ page }) => {
  test.setTimeout(180000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await login(page, `/products?productId=${tours[0].id}&section=guides`);

  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("tab", { name: "Operations", exact: true })).toHaveAttribute("aria-selected", "true");

  // Apply Daily schedule for Polish
  await dialog.getByRole("button", { name: /Polish/i }).first().click();
  await dialog.getByRole("button", { name: "Daily", exact: true }).click();
  await dialog.getByRole("button", { name: "Apply Guide Schedule", exact: true }).click();
  await expect(dialog.getByText(/Guide schedule applied:/, { exact: false })).toBeVisible();

  // Verify Active Schedules has Polish
  await expect(dialog.getByText("Daily (All days)", { exact: true })).toBeVisible();

  // Clear Polish schedule
  await dialog.getByRole("button", { name: "Clear schedule", exact: true }).click();
  await expect(dialog.getByText(/Guide schedule cleared/, { exact: false })).toBeVisible();

  // Verify Polish schedule is removed
  await expect(dialog.getByText("Daily (All days)", { exact: true })).toHaveCount(0);

  // Accessible check
  await accessible(page, true);
  expect(errors).toEqual([]);
});
