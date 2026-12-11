import { assertOwnedTestSchema } from "../scripts/test-schema.mjs";
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { createPrismaClient } from "../packages/database/dist/client.js";
import { canonicalLanguageCode } from "../packages/localization/dist/index.js";
import { selectOption, resetAuthRateLimits } from "./test-fixtures.mjs";

const database = createPrismaClient(process.env.TEST_DATABASE_URL);
const apiRequire = createRequire(new URL("../apps/api/package.json", import.meta.url));
const { hashPassword } = await import(pathToFileURL(apiRequire.resolve("better-auth/crypto")).href);
const password = "isolated-browser-fixture-password";
const ids = { users: [], company: null, language: null, product: null, category: null };
const fixtureProductName = "Browser booking product " + randomUUID().slice(0,8);
let adminEmail, partnerEmail;
test.beforeEach(async () => { await resetAuthRateLimits(database); });
test.beforeAll(async () => {
  await assertOwnedTestSchema(process.env.TEST_DATABASE_URL);
  const hash = await hashPassword(password);
  const company = await database.partnerCompany.create({ data: { legalName: `Browser fixture ${randomUUID()}`, status: "ACTIVE" } }); ids.company = company.id;
  for (const role of ["PLATFORM_ADMIN", "PARTNER_ADMIN"]) {
    const user = await database.user.create({ data: { name: "Browser fixture", email: `${randomUUID()}@example.invalid`, role,
      partnerCompanyId: role === "PARTNER_ADMIN" ? company.id : null, emailVerified: true } }); ids.users.push(user.id);
    await database.account.create({ data: { accountId: user.id, userId: user.id, providerId: "credential", password: hash } });
    if (role === "PLATFORM_ADMIN") adminEmail = user.email; else partnerEmail = user.email;
  }
  ids.language = canonicalLanguageCode(`qaa-${randomUUID().slice(0,4).replace(/[0-9]/g, digit => String.fromCharCode(103+Number(digit)))}`);
  await database.platformLanguage.create({ data: { code: ids.language, name: "Browser RTL fixture", nativeName: "Browser RTL fixture",
    direction: "RTL", isEnabled: true } });
  await database.localizationRevision.updateMany({ data: { revision: { increment: 1 } } });
  const fixtureCode = `BROWSER_${randomUUID().replaceAll("-", "").toUpperCase()}`;
  const category = await database.productCategory.create({ data: { code: fixtureCode, name: "Browser fixture category" } }); ids.category = category.id;
  const locale = (await database.platformLanguage.findFirstOrThrow({ where: { isDefault: true } })).code;
  const product = await database.product.create({ data: { code: fixtureCode, name: fixtureProductName, categoryId: category.id,
    serviceLocation: "Cairo", bookingUnit: "PER_GROUP", durationMinutes: 120, status: "PUBLISHED",
    translations: { create: { locale, name: fixtureProductName } } } }); ids.product = product.id;
  await database.productBasePrice.create({ data: { productId: product.id, chargeUnit: "UNIT", amount: "100.00", createdByUserId: ids.users[0] } });
  await database.productAvailabilityPolicy.create({ data: { productId: product.id, serviceMode: "DATE_ONLY", timeZone: "Africa/Cairo",
    localStartTime: "09:00", capacityMode: "UNLIMITED", defaultCapacity: null } });
  await database.productOperatingSeason.create({ data: { productId: product.id,
    startDate: new Date(new Date(Date.now() - 86400000).toISOString().slice(0, 10)),
    endDate: new Date(new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10)), weekdays: [0, 1, 2, 3, 4, 5, 6] } });
});
test.afterAll(async () => {
  // The owned-schema runner tears down fixtures without bypassing immutable history or last-owner safeguards.
  await database.$disconnect();
});
async function login(page, email) {
  await page.goto("/login");
  await page.getByLabel("Email address", { exact: false }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in to Workspace", exact: true }).click();
  await expect(page).not.toHaveURL(/\/login$/);
}

test("Admin saves loaded cancellation rules repeatedly and continues to Publish", async ({ page }) => {
  await database.productExceptionRule.createMany({ data: [
    { productId: ids.product, kind: "CANCELLATION", minimumHoursBeforeService: 24, chargeKind: "NONE", chargeValue: "0.00" },
    { productId: ids.product, kind: "CANCELLATION", minimumHoursBeforeService: 0, chargeKind: "PERCENTAGE", chargeValue: "50.00" },
  ] });
  await login(page, adminEmail);
  await page.goto(`/products?productId=${ids.product}`);
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("tab", { name: "Policies & access", exact: true }).click();
  const rulesForm = page.locator("#product-exception-rules-form");
  const percentage = rulesForm.getByRole("textbox").last();
  await expect(percentage).toHaveValue("50");
  const saves = [];
  page.on("request", request => {
    if (request.method() === "PUT" && request.url().endsWith("/exception-rules")) saves.push(request.postDataJSON());
  });
  for (const value of ["45.00", "50.00"]) {
    await percentage.fill(value);
    const response = page.waitForResponse(response => response.request().method() === "PUT" && response.url().endsWith("/exception-rules"));
    await dialog.getByRole("button", { name: "Save changes", exact: true }).click();
    expect((await response).status()).toBe(200);
    await expect.poll(() => database.productExceptionRule.findFirst({ where: { productId: ids.product, minimumHoursBeforeService: 0 } }).then(rule => rule.chargeValue.toString())).toBe(String(Number(value)));
  }
  await percentage.fill("101.00");
  const rejected = page.waitForResponse(response => response.request().method() === "PUT" && response.url().endsWith("/exception-rules"));
  await dialog.getByRole("button", { name: "Save changes", exact: true }).click();
  expect((await rejected).status()).toBe(409);
  await expect(dialog.getByRole("alert").filter({ hasText: "Enter a percentage greater than 0 and no more than 100." })).toBeVisible();
  expect((await database.productExceptionRule.findFirst({ where: { productId: ids.product, minimumHoursBeforeService: 0 } })).chargeValue.toString()).toBe("50");
  await page.reload();
  await dialog.getByRole("tab", { name: "Policies & access", exact: true }).click();
  await expect(percentage).toHaveValue("50");
  await percentage.fill("55.00");
  const response = page.waitForResponse(response => response.request().method() === "PUT" && response.url().endsWith("/exception-rules"));
  await dialog.getByRole("button", { name: "Continue to Publish", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "You have unsaved changes. Please save before switching to another tab or page." })
    .getByRole("button", { name: "Save changes", exact: true }).click();
  expect((await response).status()).toBe(200);
  await expect(dialog.getByRole("tab", { name: "Review & publish", exact: true })).toHaveAttribute("aria-selected", "true");
  expect(saves).toHaveLength(4);
  for (const save of saves) for (const rule of save.rules) {
    expect(Object.keys(rule).sort()).toEqual(["adultFeeUsd", "chargeKind", "chargeValue", "childFeeUsd", "infantFeeUsd", "kind", "minimumHoursBeforeService"].sort());
  }
});
async function accessibility(page, scope) {
  await page.evaluate(() => Promise.all(document.getAnimations()
    .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
    .map((animation) => animation.finished.catch(() => {}))));
  const builder = new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]);
  if (scope) builder.include(scope);
  const scan = await builder.analyze();
  expect(scan.violations.map((issue) => ({ id: issue.id, impact: issue.impact, nodes: issue.nodes.map((node) => ({ target: node.target, html: node.html, summary: node.failureSummary })) }))).toEqual([]);
}

async function openLanguageMenu(page) {
  const source = await database.platformLanguage.findFirstOrThrow({ where: { isDefault: true } });
  await database.user.update({ where: { id: ids.users[1] }, data: { preferredLanguageCode: source.code } });
  await page.context().addCookies([
    { name: "fp_locale", value: source.code, url: "http://localhost:3007" },
    { name: "fp_dir", value: source.direction.toLowerCase(), url: "http://localhost:3007" },
  ]);
  await login(page, partnerEmail);
  await page.goto("/partner");
  await page.getByRole("button", { name: /^Select language/ }).click();
  return { source, option: page.getByRole("option", { name: new RegExp(ids.language, "i") }),
    documentStart: await page.evaluate(() => performance.timeOrigin) };
}

test("language switch recovers from temporary API and network failures without a page reload", async ({ page, context }) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const { option, documentStart } = await openLanguageMenu(page);
  let metadataRequests = 0, catalogRequests = 0;
  await page.route("**/api/localization/metadata?locale=*", async (route) => {
    if (new URL(route.request().url()).searchParams.get("locale") !== ids.language) return route.continue();
    metadataRequests++;
    if (metadataRequests === 1) return route.fulfill({ status: 502, contentType: "application/json", body: "{}" });
    if (metadataRequests === 2) return route.abort("connectionrefused");
    return route.continue();
  });
  await page.route("**/api/localization/catalog?*", async (route) => {
    if (new URL(route.request().url()).searchParams.get("locale") !== ids.language) return route.continue();
    catalogRequests++;
    if (catalogRequests === 1) return route.fulfill({ status: 503, contentType: "application/json", body: "{}" });
    return route.continue();
  });
  await option.click();
  await expect(page.locator("html")).toHaveAttribute("lang", ids.language);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  expect(metadataRequests).toBe(4);
  expect(catalogRequests).toBe(2);
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentStart);
  expect((await context.cookies()).find((cookie) => cookie.name === "fp_locale")?.value).toBe(ids.language);
  await expect.poll(async () => (await database.user.findUniqueOrThrow({ where: { id: ids.users[1] } })).preferredLanguageCode).toBe(ids.language);
  expect(errors).toEqual([]);
});

test("language switch preserves the current locale after exhausted retries and allows another selection", async ({ page, context }) => {
  const providerErrors = [];
  page.on("console", (message) => { if (message.type() === "error" && /Failed to set locale|Could not load languages/.test(message.text())) providerErrors.push(message.text()); });
  const { source, option, documentStart } = await openLanguageMenu(page);
  let catalogRequests = 0;
  const catalogRoute = "**/api/localization/catalog?*";
  await page.route(catalogRoute, async (route) => {
    if (new URL(route.request().url()).searchParams.get("locale") !== ids.language) return route.continue();
    catalogRequests++;
    return route.fulfill({ status: 503, contentType: "application/json", body: "{}" });
  });
  await option.click();
  const alert = page.getByRole("alert").filter({ hasText: "The language could not be loaded" });
  await expect(alert).toBeVisible();
  expect(catalogRequests).toBe(4);
  await expect(option).toBeEnabled();
  await expect(page.locator("html")).toHaveAttribute("lang", source.code);
  expect((await context.cookies()).find((cookie) => cookie.name === "fp_locale")?.value).toBe(source.code);
  expect((await database.user.findUniqueOrThrow({ where: { id: ids.users[1] } })).preferredLanguageCode).toBe(source.code);
  await page.unroute(catalogRoute);
  await option.click();
  await expect(page.locator("html")).toHaveAttribute("lang", ids.language);
  await expect(alert).toHaveCount(0);
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentStart);
  expect(providerErrors).toEqual([]);
});

test("language switch refreshes stale catalog metadata before applying translations", async ({ page }) => {
  const { option } = await openLanguageMenu(page);
  let requests = 0;
  await page.route("**/api/localization/metadata?locale=*", async (route) => {
    if (new URL(route.request().url()).searchParams.get("locale") !== ids.language) return route.continue();
    requests++;
    if (requests !== 1) return route.continue();
    const response = await route.fetch();
    const payload = await response.json();
    payload.data.catalogVersion = "0-0000000000000000";
    return route.fulfill({ response, json: payload });
  });
  await option.click();
  await expect(page.locator("html")).toHaveAttribute("lang", ids.language);
  await expect(page.getByRole("listbox")).toHaveCount(0);
  expect(requests).toBe(2);
});

test("language switch does not retry invalid requests or replace the current language", async ({ page }) => {
  const { source, option } = await openLanguageMenu(page);
  let requests = 0;
  await page.route("**/api/localization/metadata?locale=*", async (route) => {
    if (new URL(route.request().url()).searchParams.get("locale") !== ids.language) return route.continue();
    requests++;
    return route.fulfill({ status: 400, contentType: "application/json", body: "{}" });
  });
  await option.click();
  await expect(page.getByRole("alert").filter({ hasText: "The language could not be loaded" })).toBeVisible();
  await expect(option).toBeEnabled();
  expect(requests).toBe(1);
  await expect(page.locator("html")).toHaveAttribute("lang", source.code);
});

test("login has accessible controls and password visibility works on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("Password", { exact: true }).fill("fixture-text");
  await page.getByRole("button", { name: "Show password", exact: true }).click();
  await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Hide password", exact: true }).click();
  await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute("type", "password");
  await accessibility(page);
  await expect(page.getByRole("button", { name: "Sign in with Google", exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("admin can find archived partners by name and operator email on desktop and mobile", async ({ page }) => {
  const suffix = randomUUID();
  const name = `Archived browser fixture ${suffix}`;
  const email = `${suffix}@example.invalid`;
  const company = await database.partnerCompany.create({ data: {
    legalName: name, displayName: name, status: "ARCHIVED", archivedAt: new Date(),
  } });
  let user;
  try {
    user = await database.user.create({ data: {
      name: "Archived operator", email, role: "PARTNER_ADMIN", partnerCompanyId: company.id, emailVerified: true,
    } });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await login(page, adminEmail);
    await page.goto("/partners");
    const search = page.getByPlaceholder("Search partners by name, email, or ID…");
    await search.fill(name);
    const row = page.getByRole("row").filter({ hasText: name });
    await expect(row).toBeVisible();
    await expect(row.getByText("Archived", { exact: true })).toBeVisible();
    await expect(row.getByRole("button", { name: "Invite", exact: true })).toHaveCount(0);
    await search.fill(email.toUpperCase());
    await expect(row).toBeVisible();
    await page.getByRole("button", { name: /^Archived \(\d+\)$/ }).click();
    await expect(row).toBeVisible();
    await row.getByRole("link", { name: "Manage", exact: true }).click();
    await expect(page.getByText("Archived Company Record:", { exact: true })).toBeVisible();
    await expect(page.getByText(/Profile changes are blocked until a Platform Admin restores/)).toBeVisible();

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/partners?status=ARCHIVED");
    await search.fill(email);
    await expect(page.getByRole("link", { name: "Manage", exact: true })).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Invite", exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally {
    // The owned schema is removed by the runner, including its last workspace owner.
  }
});

test("admin restores company status and removes real operator access while preserving invitation history", async ({ page }) => {
  const suffix = randomUUID();
  const email = `${suffix}@example.invalid`;
  const company = await database.partnerCompany.create({ data: {
    legalName: `Team management fixture ${suffix}`, status: "ARCHIVED", archivedAt: new Date(),
  } });
  let operator;
  try {
    operator = await database.user.create({ data: {
      name: "Google team operator", email, role: "PARTNER_ADMIN", partnerCompanyId: company.id, emailVerified: true,
    } });
    await database.account.create({ data: { userId: operator.id, providerId: "google", accountId: suffix } });
    const invitation = await database.partnerInvitation.create({ data: {
      partnerCompanyId: company.id, name: operator.name, email, status: "ACCEPTED", acceptedByUserId: operator.id,
      acceptedAt: new Date(), expiresAt: new Date(Date.now() + 86400000), createdByUserId: ids.users[0],
      tokenHash: randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", ""),
    } });
    await login(page, adminEmail);
    await page.goto(`/partners/${company.id}`);
    await page.getByRole("button", { name: "Lifecycle & Governance", exact: true }).click();
    await page.getByRole("button", { name: "Apply Transition", exact: true }).first().click();
    await page.getByRole("dialog").getByRole("button", { name: "Restore and activate partner", exact: true }).click();
    await expect.poll(async () => (await database.partnerCompany.findUniqueOrThrow({ where: { id: company.id } })).status).toBe("ACTIVE");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect((await database.partnerCompany.findUniqueOrThrow({ where: { id: company.id } })).archivedAt).toBeNull();
    for (const status of ["SUSPENDED", "CHANGES_REQUESTED", "DRAFT", "REJECTED", "PENDING_REVIEW", "ARCHIVED"]) {
      await selectOption(page.getByLabel("New company status", { exact: true }), status);
      await page.getByRole("button", { name: "Review status change", exact: true }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Apply status change", exact: true }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      expect((await database.partnerCompany.findUniqueOrThrow({ where: { id: company.id } })).status).toBe(status);
    }
    await accessibility(page);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally {
    // Preserve the exercised lifecycle history until owned-schema teardown.
  }
});

test("shared-device search history is removed and new sensitive queries remain in memory", async ({ page, context }) => {
  await login(page, partnerEmail);
  await page.evaluate(() => localStorage.setItem("fp_recent_searches_partner", JSON.stringify(["previous-tenant-passenger"])));
  await page.goto("/partner/search");
  await expect(page.getByText("previous-tenant-passenger", { exact: true })).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => localStorage.getItem("fp_recent_searches_partner"))).toBeNull();
  const search = page.getByRole('combobox', { name: 'Search records', exact: true });
  const searched = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/partner/search" && response.request().method() === "POST" && response.request().postDataJSON()?.q === "sensitive-passenger-reference" && response.ok());
  await search.fill("sensitive-passenger-reference");
  await searched;
  await expect(search).toHaveValue("sensitive-passenger-reference");
  expect(await page.evaluate(() => localStorage.getItem("fp_recent_searches_partner"))).toBeNull();
  expect(new URL(page.url()).searchParams.has("q")).toBe(false);
  await search.fill("");
  await expect(search).toHaveValue("");
  await expect(page.getByRole("button", { name: /sensitive-passenger-reference/ })).toHaveCount(0);
  await context.clearCookies();
  await login(page, adminEmail); await page.goto("/search");
  await expect(page.getByText("sensitive-passenger-reference", { exact: true })).toHaveCount(0);
});

test("settings tabs load lazily, preferences persist, and operational status is real", async ({ page }) => {
  await login(page, adminEmail); await page.goto("/settings");
  const languages = [];
  page.on("request", (request) => { if (request.url().includes("/api/platform/languages")) languages.push(request.url()); });
  await page.getByRole("tab", { name: "Alert Preferences", exact: true }).click();
  const toggle = page.getByRole("button", { name: /booking/i }).first();
  await expect(toggle).toBeEnabled();
  const previous = await toggle.getAttribute("aria-pressed");
  await toggle.click(); await expect(toggle).toHaveAttribute("aria-pressed", previous === "true" ? "false" : "true");
  await page.reload(); await page.getByRole("tab", { name: "Alert Preferences", exact: true }).click();
  await expect(page.getByRole("button", { name: /booking/i }).first()).toHaveAttribute("aria-pressed", previous === "true" ? "false" : "true");
  expect(languages).toHaveLength(0);
  await page.getByRole("tab", { name: "System Health", exact: true }).click();
  await expect(page.getByText("Runtime status", { exact: true })).toBeVisible();
  await accessibility(page);
  await page.getByRole("tab", { name: "Languages & Content", exact: true }).click();
  await expect.poll(() => languages.length).toBeGreaterThan(0);
});

test("Partner booking dialog has gated sections and works in RTL on mobile", async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, partnerEmail); await page.goto("/partner/bookings");
  await page.getByRole("button", { name: /New Reservation|New Booking/i }).first().click();
  await expect(page).toHaveURL(/\/partner\/products$/);
  await page.getByRole("textbox", { name: "Search tours", exact: true }).fill(fixtureProductName);
  await page.locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: fixtureProductName, exact: true }) })
    .getByRole("button", { name: "Book Experience", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: /Date & participants/ })).toHaveAttribute("aria-expanded", "true");
  await expect(dialog.getByRole("button", { name: /Guest details & pickup/ })).toBeDisabled();
  await expect(dialog.getByRole("button", { name: /Extras & payment/ })).toBeDisabled();
  await accessibility(page, '[data-slot="dialog-content"]');
  await context.addCookies([{ name: "fp_locale", value: ids.language, url: "http://localhost:3007" }]);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await page.getByRole("textbox", { name: "Search tours", exact: true }).fill(fixtureProductName);
  await page.locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: fixtureProductName, exact: true }) })
    .getByRole("button", { name: "Book Experience", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await accessibility(page, '[data-slot="dialog-content"]');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("Partner books the selected catalog tour directly in a three-section dialog", async ({ page }) => {
  await login(page, partnerEmail); await page.goto("/partner/products");
  await page.getByRole("textbox", { name: "Search tours", exact: true }).fill(fixtureProductName);
  const card=page.locator('[data-slot="card"]').filter({ has: page.getByText(fixtureProductName, { exact: true }) });
  await card.getByRole("button", { name: "Book Experience", exact: true }).click();
  await expect(page).toHaveURL(/\/partner\/products$/);
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByPlaceholder("Filter products…", { exact: true })).toHaveCount(0);
  const dateSection = page.getByRole("dialog").locator("h3 > button").filter({ hasText: "Date & participants" });
  await dateSection.click(); await expect(dateSection).toHaveAttribute("aria-expanded", "true");
  await page.screenshot({ path: ".local/modern-booking-dialog.png", animations: "disabled" });
  const nextGuests=() => page.getByRole("button", { name: "Continue to guest details", exact: true }).click();
  const nextExtras=() => page.getByRole("button", { name: "Continue to extras & payment", exact: true }).click();
  await page.getByLabel("Tour date *", { exact: true }).fill(new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10));
  await expect(page.getByText("Checking schedule & tour time slots…", { exact: true })).toHaveCount(0);
  await expect(dateSection).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("button", { name: "Continue to guest details", exact: true })).toBeEnabled();
  await dateSection.click();
  await expect(dateSection).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByLabel("Tour date *", { exact: true })).toBeHidden();
  await dateSection.click();
  await nextGuests();
  await page.getByRole("textbox", { name: /^Lead guest name \*/ }).fill("Browser fixture traveler");
  await selectOption(page.getByLabel("Country calling code", { exact: true }), "+20");
  await page.getByLabel("WhatsApp number", { exact: true }).evaluate((input) => {
    const clipboardData = new DataTransfer(); clipboardData.setData('text/plain', '+48 123 456 789');
    input.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  });
  await expect(page.getByLabel("Country calling code", { exact: true })).toHaveAttribute("data-value", "+48");
  await expect(page.getByLabel("WhatsApp number", { exact: true })).toHaveValue("123456789");
  await selectOption(page.getByLabel("Country calling code", { exact: true }), "+20");
  await page.getByLabel("WhatsApp number", { exact: true }).fill("1234567890");

  await page.getByRole("textbox", { name: /^Hotel name \*/ }).fill("Manually entered hotel");
  const guestSection = page.getByRole("dialog").locator("h3 > button").filter({ hasText: "Guest details & pickup" });
  await guestSection.click(); await expect(guestSection).toHaveAttribute("aria-expanded", "false");
  await guestSection.press("Enter");
  await expect(page.getByRole("textbox", { name: /^Lead guest name \*/ })).toHaveValue("Browser fixture traveler");
  await nextExtras();
  await expect(page.getByRole("combobox", { name: "Customer collected by", exact: true })).toHaveCount(0);
  await selectOption(page.getByRole("combobox", { name: /^Collection currency/ }), "USD");
  await page.getByRole("textbox", { name: /^Amount to collect/ }).fill("140.00");
  const extrasSection = page.getByRole("dialog").locator("h3 > button").filter({ hasText: "Extras & payment" });
  await extrasSection.click(); await expect(extrasSection).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("dialog").locator('h3 > button[aria-expanded="true"]')).toHaveCount(0);
  await extrasSection.press("Enter");
  await expect(page.getByRole("textbox", { name: /^Amount to collect/ })).toHaveValue("140.00");
  await page.getByRole("button", { name: "Save Draft", exact: true }).last().click();
  await expect(page.getByRole("dialog").getByRole("status").filter({hasText:"Draft saved successfully."})).toBeVisible();
  await expect(page.getByText("Total tour price", { exact: true })).toBeVisible();
  await accessibility(page);
  await page.screenshot({ path: ".local/modern-booking-payment.png" });

  const submitted = page.waitForResponse((response) => response.request().method() === "POST" && /\/drafts\/[^/]+\/submit$/.test(new URL(response.url()).pathname));
  await page.getByRole("button", { name: "Book now", exact: true }).click();
  const response = await submitted;
  expect(response.ok(), await response.text()).toBe(true);
  const result = await response.json();
  expect(result.data.officialReference).toMatch(/^FP-\d{4}-[1-9]\d*$/);
  const booking = await database.booking.findFirstOrThrow({ where: { partnerCompanyId: ids.company, officialReference: result.data.officialReference } });
  expect(booking.approvalStatus).toBe("SUBMITTED");
  expect(booking.customerSellingAmount).toBeNull();
  expect(booking.declaredPartnerCollectionAmount).toBeNull();
  expect(booking.pickupHotelName).toBe("Manually entered hotel");
  expect(booking.leadGuestPhone).toBe("+201234567890");
  expect(booking.passengers).toEqual([]);
  expect(booking.customerCollectionMode).toBe("FOURTH_PIRAMIDA");
  expect(booking.expectedFpCollectionAmount.toFixed(2)).toBe("140.00");
  expect((await database.capacityReservation.findUniqueOrThrow({ where: { bookingId: booking.id } })).status).toBe("HELD");
  expect(await database.ledgerEntry.count({ where: { bookingId: booking.id } })).toBe(0);
});
