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
const suffix = randomUUID().slice(0, 8), password = "partner-catalog-review-password-2026";
let partner, company, source, categories, tours, rtl, languageGuide, firstSunday;
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500"><defs><linearGradient id="g"><stop stop-color="#176383"/><stop offset="1" stop-color="#93c1c5"/></linearGradient></defs><path fill="url(#g)" d="M0 0h800v500H0z"/><circle cx="610" cy="130" r="65" fill="#ffe5ac"/><path d="M0 410 300 160 600 430 800 280v220H0" fill="#dfc191"/><path d="M0 450 480 300 800 450v50H0" fill="#bc9566"/></svg>';

test.beforeAll(async () => {
  source = await database.platformLanguage.findFirstOrThrow({ where: { isSource: true } });
  company = await database.partnerCompany.create({ data: { legalName: "Catalog review " + suffix, status: "ACTIVE" } });
  partner = await database.user.create({ data: { name: "Catalog partner", email: "catalog-" + suffix + "@example.invalid", role: "PARTNER_ADMIN", emailVerified: true, partnerCompanyId: company.id, preferredLanguageCode: source.code } });
  await database.account.create({ data: { userId: partner.id, accountId: partner.id, providerId: "credential", password: await hashPassword(password) } });
  const admin = await database.user.create({ data: { name: "Catalog administrator", email: "catalog-admin-" + suffix + "@example.invalid", role: "PLATFORM_ADMIN" } });
  categories = await Promise.all(["Sea escapes", "Desert adventures"].map((name, index) => database.productCategory.create({ data: { code: ("CATALOG_" + index + "_" + suffix).toUpperCase(), name: name + " " + suffix } })));
  tours = [];
  for (let index = 0; index < 28; index++) {
    tours.push(await database.product.create({ data: { name: "Catalog tour " + String(index).padStart(2, "0") + " " + suffix, code: ("CAT_" + suffix + "_" + index).toUpperCase(), categoryId: categories[index % 2].id, serviceLocation: (index % 2 ? "Luxor valley " : "Hurghada coast ") + suffix, durationMinutes: 120, bookingUnit: "PER_GROUP", status: "PUBLISHED",
      translations: { create: { locale: source.code, name: "Catalog tour " + String(index).padStart(2, "0") + " " + suffix, shortDescription: "Discover the coast, explore quiet places and enjoy an unforgettable day.", highlights: ["A scenic route with an experienced guide"], included: ["Transfer and guide"], notIncluded: ["Personal purchases"], pickupInformation: "Meet at the hotel lobby 15 minutes before the tour time slot.", cancellationCopy: "Cancel before the configured cutoff." } },
      basePrices: { create: { chargeUnit: "UNIT", amount: "100.00", createdByUserId: admin.id } },
      availabilityPolicy: { create: { serviceMode: "DATE_ONLY", timeZone: "Africa/Cairo", localStartTime: "09:00", capacityMode: "UNLIMITED" } },
      operatingSeasons: { create: { startDate: new Date("2026-01-01"), endDate: new Date("2030-01-01"), weekdays: [0, 1, 2, 3, 4, 5, 6] } },
      media: index < 3 ? { create: { role: "COVER", sourceUrl: "http://localhost:3007/catalog-review-cover.svg", mimeType: "image/svg+xml", altText: "Tour landscape illustration" } } : undefined
    } }));
  }
  await database.partnerProductPriceOverride.create({ data: { productId: tours[0].id, partnerCompanyId: company.id, chargeUnit: "UNIT", amount: "75.50", createdByUserId: admin.id } });
  rtl = await database.platformLanguage.create({ data: { code: canonicalLanguageCode("qaz-" + Math.floor(Math.random() * 900 + 100)), name: "Catalog RTL", nativeName: "Catalog RTL", direction: "RTL", isEnabled: true } });
  await database.product.update({ where: { id: tours[0].id }, data: { guideLanguageMode: "REQUIRED", guestLanguageCodes: ["ar", "en"] } });
  languageGuide = await database.guide.create({ data: { name: "Internal language coverage " + suffix, languageCodes: ["ar", "en"] } });
  firstSunday = new Date(Date.now() + 14 * 86400000);
  firstSunday.setUTCHours(0, 0, 0, 0);
  firstSunday.setUTCDate(firstSunday.getUTCDate() + (7 - firstSunday.getUTCDay()) % 7);
  const assignment = (productId, languageCode, offsetDays, departureLocalTime) => {
    const serviceDate = new Date(firstSunday.getTime() + offsetDays * 86400000);
    const startsAt = new Date(serviceDate.toISOString().slice(0, 10) + "T" + departureLocalTime + ":00Z");
    return { productId, guideId: languageGuide.id, languageCode, serviceDate, departureLocalTime,
      startsAt, endsAt: new Date(startsAt.getTime() + 3600000) };
  };
  await database.guideAssignment.createMany({ data: [
    ...[0, 7, 14, 21].map((day) => assignment(tours[0].id, "en", day, "09:00")),
    ...[2, 9, 16, 23].map((day) => assignment(tours[0].id, "en", day, "14:30")),
    ...[1, 8, 15, 22].map((day) => assignment(tours[0].id, "ar", day, "18:00")),
    assignment(tours[0].id, "en", 4, "16:00"), assignment(tours[0].id, "en", 35, "09:00"),
    // A real schedule remains visible when guide selection is optional.
    assignment(tours[2].id, "en", 3, "11:15"),
  ] });
  await database.localizationRevision.updateMany({ data: { revision: { increment: 1 } } });
});
test.beforeEach(async ({ page }) => {
  await resetAuthRateLimits(database);
  await page.route("**/catalog-review-cover.svg", (route) => route.fulfill({ contentType: "image/svg+xml", body: svg }));
});
test.afterAll(async () => { await database.$disconnect(); });
async function login(page) {
  await page.goto("/login"); await page.getByLabel("Email address", { exact: false }).fill(partner.email); await page.getByLabel("Password", { exact: true }).fill(password); await page.getByRole("button", { name: "Sign in to Workspace", exact: true }).click(); await expect(page).not.toHaveURL(/\/login/); await page.goto("/partner/products"); await expect(page.getByRole("heading", { name: "Tours & Experiences", exact: true })).toBeVisible();
}
const cards = (page) => page.getByRole("region", { name: "Tour results", exact: true }).locator('[data-slot="card"]');
async function searchTours(page, value) {
  if (await page.getByRole("textbox", { name: "Search tours", exact: true }).inputValue() === value) return;
  await Promise.all([page.waitForResponse((response) => { const url = new URL(response.url()); return url.pathname === "/api/partner/catalog" && url.searchParams.get("search") === value; }), page.getByRole("textbox", { name: "Search tours", exact: true }).fill(value)]);
}
async function accessible(page, dialog = false) {
  await page.evaluate(() => Promise.all(document.getAnimations().filter((animation) => animation.effect?.getTiming().iterations !== Infinity).map((animation) => animation.finished.catch(() => {}))));
  const result = await new AxeBuilder({ page }).include(dialog ? '[data-slot="dialog-content"]' : "main").withTags(["wcag2a", "wcag2aa"]).analyze(); expect(result.violations.filter((row) => ["serious", "critical"].includes(row.impact))).toEqual([]);
}
async function filters(page, open = true) {
  const toggle = page.getByRole("button", { name: "Filters", exact: true });
  if ((await toggle.getAttribute("aria-expanded")) !== String(open)) await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", String(open));
  if (open) await expect(page.getByRole("combobox", { name: "Category", exact: true })).toBeVisible();
  else await expect(page.getByRole("combobox", { name: "Category", exact: true })).toBeHidden();
}

test("partner catalog uses real contracted rates, destination search, categories, pagination and direct booking", async ({ page }) => {
  const errors = []; page.on("pageerror", (error) => errors.push(error.message)); await page.setViewportSize({ width: 1440, height: 1000 }); await login(page);
  await expect(page.getByText("Partner collection", { exact: true })).toHaveCount(0); await expect(page.getByRole("heading", { name: "Discover experiences", exact: true })).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Category", exact: true })).toBeHidden();
  await searchTours(page, suffix); await expect(cards(page)).toHaveCount(24); await expect(page.locator("span.inline-flex").filter({ hasText: /^28\s*tours$/ })).toBeVisible();
  const first = cards(page).filter({ has: page.getByRole("heading", { name: tours[0].name, exact: true }) }); await expect(first).toContainText("75.50"); await expect(first.getByRole("img")).toBeVisible(); await accessible(page);
  await page.getByRole("button", { name: "Next", exact: true }).click(); await expect(cards(page)).toHaveCount(4); await page.getByRole("button", { name: "Previous", exact: true }).click(); await expect(cards(page)).toHaveCount(24);
  await filters(page); await accessible(page); await selectOption(page.getByRole("combobox", { name: "Category", exact: true }), categories[1].code); await expect(cards(page)).toHaveCount(14);
  await filters(page, false); await expect(page.getByRole("tab", { name: categories[1].name, exact: true })).toHaveAttribute("aria-selected", "true"); await expect(cards(page)).toHaveCount(14); await filters(page); await expect(page.getByRole("combobox", { name: "Category", exact: true })).toHaveAttribute("data-value", categories[1].code);
  await selectOption(page.getByRole("combobox", { name: "Category", exact: true }), "ALL"); await searchTours(page, "hUrGhAdA coast " + suffix); await expect(cards(page)).toHaveCount(14); await expect(page.locator("span.inline-flex").filter({ hasText: /^14\s*tours$/ })).toBeVisible(); await expect(cards(page).first()).toContainText("Hurghada");
  await first.getByRole("button", { name: "View details", exact: true }).click(); let dialog = page.getByRole("dialog"); await expect(dialog.getByRole("heading", { name: tours[0].name, exact: true })).toBeVisible(); await expect(dialog.getByRole("region", { name: "Your partner rates", exact: true })).toContainText("75.50"); await expect(dialog.getByText("Transfer and guide", { exact: true })).toBeVisible(); await accessible(page, true);
  await page.screenshot({ path: ".local/partner-catalog-wide-details-desktop.png", animations: "disabled" });
  await dialog.getByRole("button", { name: "Book Experience", exact: true }).click(); dialog = page.getByRole("dialog"); await expect(page.getByRole("dialog")).toHaveCount(1); await expect(page).toHaveURL(/\/partner\/products$/); await expect(dialog.getByRole("button", { name: /Date & participants/ })).toBeVisible(); await expect(dialog.getByPlaceholder("Filter products…", { exact: true })).toHaveCount(0); await dialog.getByRole("button", { name: "Close dialog", exact: true }).click(); await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "List view", exact: true }).click(); await expect(page.getByRole("button", { name: "List view", exact: true })).toHaveAttribute("aria-pressed", "true"); const box = await first.boundingBox(); const imageBox = await first.getByRole("img").boundingBox(); expect(imageBox.width).toBeLessThan(box.width / 2);
  await page.getByRole("textbox", { name: "Search tours", exact: true }).fill("no-matching-tour-" + suffix); await expect(page.getByRole("heading", { name: "No experiences found", exact: true })).toBeVisible(); await expect(page.getByRole("button", { name: "Clear all filters", exact: true })).toHaveCount(1); await page.getByRole("button", { name: "Clear all filters", exact: true }).click(); await expect(cards(page).first()).toBeVisible(); expect(errors).toEqual([]);
});

test("guide availability pairs languages with exact days and tour time slots, with extra periods expandable", async ({ page }) => {
  await login(page); await searchTours(page, suffix); await expect(cards(page)).toHaveCount(24);
  const names = new Intl.DisplayNames([source.code], { type: "language" });
  const serviceDay = (offset) => new Date(firstSunday.getTime() + offset * 86400000).toISOString().slice(0, 10);
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await cards(page).filter({ has: page.getByRole("heading", { name: tours[0].name, exact: true }) }).getByRole("button", { name: "View details", exact: true }).click();
    const dialog = page.getByRole("dialog"), availability = dialog.getByRole("region", { name: "Guide availability", exact: true });
    await expect(availability).toBeVisible();
    await expect(availability.getByRole("heading", { name: "Guide languages", exact: true })).toBeVisible();
    await expect(availability.locator('[data-slot="badge"]')).toHaveText([names.of("ar"), names.of("en")]);
    const english = availability.getByRole("group", { name: "Guide language: " + names.of("en"), exact: true });
    const arabic = availability.getByRole("group", { name: "Guide language: " + names.of("ar"), exact: true });
    const visible = english.locator('[data-guide-schedule]:visible');
    await expect(visible).toHaveCount(2);
    await expect(visible.nth(0)).toContainText("Every Sunday");
    await expect(visible.nth(0).locator('time[datetime="09:00"]')).toHaveText(/^(09:00|9:00 AM)$/);
    await expect(visible.nth(0).locator('time[datetime="' + serviceDay(0) + '"]')).toBeVisible();
    await expect(visible.nth(0).locator('time[datetime="' + serviceDay(21) + '"]')).toBeVisible();
    await expect(visible.nth(1)).toContainText("Every Tuesday");
    await expect(visible.nth(1).locator('time[datetime="14:30"]')).toHaveText(/^(14:30|2:30 PM)$/);
    await expect(arabic).toContainText("Every Monday");
    await expect(arabic.locator('time[datetime="18:00"]')).toHaveText(/^(18:00|6:00 PM)$/);
    await expect(availability.getByText("Tour local time", { exact: true })).toBeVisible();
    await expect(dialog.getByText(languageGuide.name, { exact: true })).toHaveCount(0);
    expect(await availability.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    await availability.scrollIntoViewIfNeeded(); await accessible(page, true);
    await page.screenshot({ path: ".local/tour-guide-schedules-" + width + ".png", animations: "disabled" });
    const more = english.locator("summary");
    await expect(more).toHaveText("View 2 more schedules");
    await more.focus(); await page.keyboard.press("Enter");
    await expect(english.locator("details")).toHaveAttribute("open", "");
    await expect(visible).toHaveCount(4);
    await expect(visible.nth(2)).toContainText("Thursday");
    await expect(visible.nth(2)).not.toContainText("Every");
    await expect(visible.nth(2).locator('time[datetime="16:00"]')).toHaveText(/^(16:00|4:00 PM)$/);
    await expect(visible.nth(3)).not.toContainText("Every");
    await expect(visible.nth(3).locator('time[datetime="' + serviceDay(35) + '"]')).toBeVisible();
    await expect(visible.nth(3).locator("time")).toHaveCount(2);
    await accessible(page, true);
    await page.keyboard.press("Enter"); await expect(visible).toHaveCount(2);
    await dialog.getByRole("button", { name: "Close dialog", exact: true }).click();
  }
  await cards(page).filter({ has: page.getByRole("heading", { name: tours[2].name, exact: true }) }).getByRole("button", { name: "View details", exact: true }).click();
  const optionalDialog = page.getByRole("dialog"), optional = optionalDialog.getByRole("region", { name: "Guide availability", exact: true });
  await expect(optional.locator('[data-slot="badge"]')).toHaveText([names.of("en")]);
  await expect(optional).toContainText("Wednesday"); await expect(optional).not.toContainText("Every");
  await expect(optional.locator('time[datetime="11:15"]')).toHaveText(/^(11:15|11:15 AM)$/);
  await expect(optional.locator('time[datetime="' + serviceDay(3) + '"]')).toBeVisible();
  await expect(optionalDialog.getByText(languageGuide.name, { exact: true })).toHaveCount(0);
  await optionalDialog.getByRole("button", { name: "Close dialog", exact: true }).click();
  await cards(page).filter({ has: page.getByRole("heading", { name: tours[1].name, exact: true }) }).getByRole("button", { name: "View details", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("region", { name: "Guide availability", exact: true })).toHaveCount(0);
});

test("catalog failures retry, pagination retains existing cards and stale pages cannot enter new filters", async ({ page }) => {
  let initialFailures = 1, moreFailures = 1, delayedPage, releasePage; const requests = [];
  await page.route("**/api/partner/catalog?*", async (route) => {
    const params = new URL(route.request().url()).searchParams; requests.push(Object.fromEntries(params)); const cursor = params.get("cursor");
    if (!cursor && params.get("search") === suffix && initialFailures-- > 0) return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "Catalog temporarily unavailable" }) });
    if (cursor && moreFailures-- > 0) return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "More tours temporarily unavailable" }) });
    if (cursor && delayedPage) { releasePage(); await delayedPage; }
    return route.continue();
  });
  await login(page); await searchTours(page, suffix); await expect(page.locator("main").getByRole("alert")).toContainText("Catalog temporarily unavailable"); await expect(cards(page)).toHaveCount(0); await page.getByRole("button", { name: "Retry", exact: true }).click(); await expect(cards(page).first()).toBeVisible();
  await searchTours(page, suffix); await expect(cards(page)).toHaveCount(24); await page.getByRole("button", { name: "Next", exact: true }).click(); await expect(page.locator("main").getByRole("alert")).toContainText("More tours temporarily unavailable"); await expect(cards(page)).toHaveCount(0); await page.getByRole("button", { name: "Retry", exact: true }).click(); await expect(cards(page)).toHaveCount(4);
  await filters(page); await page.getByRole("button", { name: "Previous", exact: true }).click(); await expect(cards(page)).toHaveCount(24);
  let finish; delayedPage = new Promise((resolve) => { finish = resolve; }); const started = new Promise((resolve) => { releasePage = resolve; });
  await page.getByRole("button", { name: "Next", exact: true }).click(); await started; await selectOption(page.getByRole("combobox", { name: "Category", exact: true }), categories[1].code); await expect(cards(page)).toHaveCount(14); finish(); await expect(page.getByRole("button", { name: "Next", exact: true })).toBeDisabled(); await expect(cards(page)).toHaveCount(14); expect(requests.some((row) => row.cursor)).toBe(true);
  await page.route("**/catalog-missing-cover.svg", (route) => route.fulfill({ status: 404, body: "" }));
  await page.route("**/api/partner/catalog?*", async (route) => { const response = await route.fetch(); const payload = await response.json(); if (payload.data?.items?.length) payload.data.items[0].coverImage = { sourceUrl: "http://localhost:3007/catalog-missing-cover.svg", altText: "Unavailable tour photo" }; await route.fulfill({ response, json: payload }); });
  await selectOption(page.getByRole("combobox", { name: "Category", exact: true }), "ALL"); await expect(cards(page)).toHaveCount(24); await expect(cards(page).first().getByRole("img")).toHaveCount(0); await expect(cards(page).first().getByRole("button", { name: "Book Experience", exact: true })).toBeEnabled();
});

test("catalog grid, list and details fit phone, tablet, desktop, RTL, dark mode and reduced motion", async ({ page, context }) => {
  const errors = []; page.on("pageerror", (error) => errors.push(error.message)); await page.emulateMedia({ reducedMotion: "reduce" }); await login(page); await searchTours(page, suffix); await expect(cards(page)).toHaveCount(24); await filters(page);
  for (const width of [320, 393, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 }); for (const view of ["Grid view", "List view"]) { await page.getByRole("button", { name: view, exact: true }).click(); const metrics = await page.evaluate(() => ({ width: innerWidth, document: document.documentElement.scrollWidth, overflow: [...document.querySelectorAll("header,main,input,select")].map((element) => ({ tag: element.tagName, class: element.className, right: element.getBoundingClientRect().right })).filter((row) => row.right > innerWidth) })); expect(metrics.document, JSON.stringify({ view, ...metrics })).toBeLessThanOrEqual(width); const box = await cards(page).first().boundingBox(); expect(box.width).toBeLessThanOrEqual(width); }
  }
  await page.setViewportSize({ width: 1440, height: 1100 }); await page.getByRole("button", { name: "Grid view", exact: true }).click(); await accessible(page); await page.screenshot({ path: ".local/partner-catalog-clean-filters.png", animations: "disabled" }); await filters(page, false); await page.screenshot({ path: ".local/partner-catalog-clean-desktop.png", animations: "disabled" });
  expect(await cards(page).first().evaluate((element) => getComputedStyle(element).animationName)).toBe("none");
  await cards(page).first().hover(); expect(await cards(page).first().evaluate((element) => getComputedStyle(element).transform)).toBe("none");
  await page.emulateMedia({ reducedMotion: "no-preference" }); expect(await cards(page).first().evaluate((element) => getComputedStyle(element).animationName)).not.toBe("none"); await accessible(page); await cards(page).first().hover(); await expect.poll(() => cards(page).first().evaluate((element) => Math.round(new DOMMatrix(getComputedStyle(element).transform).m42))).toBeLessThan(0); await expect.poll(() => cards(page).first().getByRole("img").evaluate((element) => new DOMMatrix(getComputedStyle(element).transform).m11)).toBeGreaterThan(1); await page.mouse.move(0, 0);
  await page.setViewportSize({ width: 393, height: 852 }); await page.getByRole("button", { name: "Open search", exact: true }).click(); await expect(page.getByRole("dialog")).toBeVisible(); await page.keyboard.press("Escape"); await expect(page.getByRole("dialog")).toBeHidden(); await page.screenshot({ path: ".local/partner-catalog-clean-mobile.png", animations: "disabled" }); await cards(page).first().scrollIntoViewIfNeeded(); await page.screenshot({ path: ".local/partner-catalog-clean-mobile-card.png", animations: "disabled" });
  await cards(page).first().getByRole("button", { name: "View details", exact: true }).click(); const dialog = page.getByRole("dialog"); await accessible(page, true); const bounds = await dialog.boundingBox(); expect(bounds.width).toBeLessThanOrEqual(393); expect(bounds.height).toBeLessThanOrEqual(852); await page.screenshot({ path: ".local/partner-catalog-clean-mobile-details.png", animations: "disabled" }); await dialog.getByRole("button", { name: "Close dialog", exact: true }).click();
  await database.user.update({ where: { id: partner.id }, data: { preferredLanguageCode: rtl.code } }); await context.addCookies([{ name: "fp_locale", value: rtl.code, url: "http://localhost:3007" }, { name: "fp_dir", value: "rtl", url: "http://localhost:3007" }]); await page.reload(); await expect(page.locator("html")).toHaveAttribute("dir", "rtl"); await page.evaluate(() => document.documentElement.classList.add("dark")); await expect(cards(page).first()).toBeVisible(); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); await accessible(page); await page.screenshot({ path: ".local/partner-catalog-clean-mobile-rtl-dark.png", animations: "disabled" });
  await filters(page); await selectOption(page.getByRole("combobox", { name: "Tour content language", exact: true }), source.code); await expect(cards(page).first()).toBeVisible(); await filters(page, false); await cards(page).first().getByRole("button", { name: "Book Experience", exact: true }).click(); await expect(page.getByRole("dialog")).toBeVisible(); await expect(page).toHaveURL(/\/partner\/products$/); expect(errors).toEqual([]);
  await database.user.update({ where: { id: partner.id }, data: { preferredLanguageCode: source.code } });
});
