import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { readFile, writeFile } from "node:fs/promises";
import { createPrismaClient } from "../packages/database/dist/client.js";
import { selectOption, resetAuthRateLimits } from "./test-fixtures.mjs";

const database = createPrismaClient(process.env.TEST_DATABASE_URL);
const requireApi = createRequire(new URL("../apps/api/package.json", import.meta.url));
const { hashPassword } = await import(pathToFileURL(requireApi.resolve("better-auth/crypto")).href);
const suffix = randomUUID().replaceAll("-", ""), password = "pdf-notification-browser-password", origin = "http://localhost:3007";
let admin, partner, company, booking, statement;
test.beforeAll(async () => {
  company = await database.partnerCompany.create({ data: { legalName: `PDF browser agency ${suffix}`, contactPhone: "+201000000000", status: "ACTIVE" } });
  await database.platformLanguage.upsert({ where: { code: "pl" }, create: { code: "pl", name: "Polish", nativeName: "Polski", direction: "LTR", isEnabled: true }, update: { isEnabled: true } });
  await database.platformLanguage.upsert({ where: { code: "de" }, create: { code: "de", name: "German", nativeName: "Deutsch", direction: "LTR", isEnabled: true }, update: { isEnabled: true } });
  const hash = await hashPassword(password);
  async function user(label, role, partnerCompanyId = null) {
    const result = await database.user.create({ data: { name: "Document reviewer", email: `${label}-${suffix}@example.invalid`, role, partnerCompanyId, emailVerified: true, preferredLanguageCode: "en" } });
    await database.account.create({ data: { accountId: result.id, userId: result.id, providerId: "credential", password: hash } }); return result;
  }
  admin = await user("document-admin", "PLATFORM_ADMIN"); partner = await user("document-partner", "PARTNER_ADMIN", company.id);
  const category = await database.productCategory.create({ data: { code: `PDF_${suffix.toUpperCase()}`, name: "Document sample category" } });
  const product = await database.product.create({ data: { code: `PDF_${suffix.toUpperCase()}`, name: "Pyramids browser tour", categoryId: category.id, serviceLocation: "Giza", bookingUnit: "PER_PERSON", durationMinutes: 120, status: "PUBLISHED",
    availabilityPolicy: { create: { serviceMode: "DATE_ONLY", timeZone: "Africa/Cairo", localStartTime: "09:00", capacityMode: "UNLIMITED" } } } });
  booking = await database.booking.create({ data: { officialReference: `PDF-BROWSER-${suffix.slice(0, 8)}`, partnerCompanyId: company.id, productId: product.id, approvalStatus: "CONFIRMED", serviceDate: new Date(Date.now() + 7 * 86400000), serviceStartsAt: new Date(Date.now() + 7 * 86400000), serviceEndsAt: new Date(Date.now() + 7 * 86400000 + 7200000),
    adultCount: 2, leadGuestName: "Document browser guest", leadGuestPhone: "+201000000000", settlementCurrencyCode: "USD", pickupHotelName: "Sample Giza Hotel", pickupLocalTime: "08:15", createdByUserId: partner.id, updatedByUserId: partner.id,
    commercialSnapshot: { create: { baseUsdAmount: "200.00", addonUsdAmount: "0.00", discountUsdAmount: "0.00", finalUsdAmount: "200.00", settlementAmount: "200.00", settlementCurrencyCode: "USD", unitsPerUsd: "1.00000000", confirmedByUserId: admin.id,
      details: { product: { name: "Pyramids browser tour" }, serviceTiming: { timeZone: "Africa/Cairo" }, customerInformation: { title: "Pyramids browser tour", location: "Giza", sourceLocale: "en", translations: [{ locale: "en", name: "Pyramids browser tour", pickupInformation: "Meet in the hotel lobby." }, { locale: "pl", name: "Piramidy w Gizie", pickupInformation: "Spotkaj się z przedstawicielem w holu hotelu." }], extras: ["Lunch"] } } } } } });
  statement = await database.partnerStatement.create({ data: { partnerCompanyId: company.id, currencyCode: "USD", periodStart: new Date("2026-09-01"), periodEnd: new Date("2026-10-01"), openingBalance: "0.00", closingBalance: "0.00", status: "AWAITING_PARTNER_REVIEW", issuedAt: new Date(), preparedByUserId: admin.id } });
  await database.notification.createMany({ data: Array.from({ length: 72 }, (_, index) => ({ recipientUserId: partner.id, category: "MESSAGE", title: `History notice ${index} ${suffix}`, body: "Saved notification", deepLink: "/partner/bookings", sourceEntityType: "PDF_BROWSER_HISTORY", sourceEntityId: randomUUID(), createdAt: new Date(Date.now() - (index + 1) * 1000) })) });
});
test.beforeEach(async () => { await resetAuthRateLimits(database); });
test.afterAll(async () => { await database.$disconnect(); });
async function login(page, user = partner) {
  await page.goto("/login"); await page.locator("#email").fill(user.email); await page.locator("#password").fill(password);
  await page.locator('button[type="submit"]').click(); await expect(page).not.toHaveURL(/\/login/, { timeout: 30000 });
}
async function openVoucher(page) {
  const search=page.getByRole('textbox',{name:'Search bookings',exact:true});await search.fill(booking.officialReference);
  const row=page.locator('[data-booking-id="'+booking.id+'"]:visible').first();await expect(row).toBeVisible();await row.getByRole('button',{name:'More booking actions',exact:true}).click();await page.getByRole('menuitem',{name:'Download voucher',exact:true}).click();
}
async function notice(title) {
  return database.notification.create({ data: { recipientUserId: partner.id, category: "BOOKING", title, body: "Your booking has an update", deepLink: `/partner/bookings?bookingId=${booking.id}`, sourceEntityType: "PDF_BROWSER_NOTICE", sourceEntityId: randomUUID() } });
}

test("live inbox keeps the selected page and synchronizes read/archive changes across tabs", async ({ page, context }) => {
  await login(page); await page.goto("/partner/notifications");
  await expect(page.getByText(`History notice 0 ${suffix}`, { exact: true })).toBeVisible();
  await selectOption(page.getByRole("combobox", { name: "Rows per page", exact: true }), "50");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText(`History notice 71 ${suffix}`, { exact: true })).toBeVisible();
  const sibling = await context.newPage(); await sibling.goto("/partner/notifications");
  await expect(sibling.getByText(`History notice 0 ${suffix}`, { exact: true })).toBeVisible();
  const arrived = await notice(`Live update ${suffix}`);
  const card = page.locator(`[data-notification-id="${arrived.id}"]`), siblingCard = sibling.locator(`[data-notification-id="${arrived.id}"]`);
  await expect(siblingCard).toBeVisible({ timeout: 10000 });
  await expect(card).toHaveCount(0);
  await expect(page.getByText(`History notice 71 ${suffix}`, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "First", exact: true }).click();
  await expect(card).toBeVisible();
  await siblingCard.getByRole("button", { name: "Mark read", exact: true }).click();
  await expect(card.getByRole("button", { name: "Mark read", exact: true })).toHaveCount(0);
  await siblingCard.getByRole("button", { name: "Archive", exact: true }).click();
  await expect(card).toHaveCount(0); await sibling.close();
});

test("the stream catches up after disconnection and the notification opens its booking", async ({ page, context }) => {
  await login(page); await page.goto("/partner/notifications");
  await expect(page.locator("[data-notification-id]").first()).toBeVisible();
  await context.setOffline(true);
  const missed = await notice(`Missed decision ${suffix}`);
  await context.setOffline(false);
  await expect(page.locator(`[data-notification-id="${missed.id}"]`)).toBeVisible({ timeout: 15000 });
  const newest = await notice(`Toast decision ${suffix}`);
  await expect(page.locator(`[data-notification-id="${newest.id}"]`)).toBeVisible({ timeout: 15000 });
  await page.locator(`[data-notification-id="${newest.id}"]`).getByRole("link", {name:newest.title,exact:true}).click();
  await expect(page).toHaveURL(new RegExp(`/partner/bookings\\?bookingId=${booking.id}`));
});

test("polling fallback refreshes the bell and inbox when streaming is unavailable", async ({ page }) => {
  await page.route("**/api/notifications/stream*", (route) => route.fulfill({ status: 503, contentType: "application/json", body: '{"message":"Test stream unavailable"}' }));
  await login(page); await page.goto("/partner/notifications");
  await expect(page.locator("[data-notification-id]").first()).toBeVisible();
  const arrived = await notice(`Fallback update ${suffix}`);
  // Real poll interval is 30–40 seconds; assertions wait through it without changing production timers.
  await expect(page.locator(`[data-notification-id="${arrived.id}"]`)).toBeVisible({ timeout: 50000 });
  await page.getByRole("button", { name: "Toggle notifications menu", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Notifications panel" }).getByText(arrived.title, { exact: true })).toBeVisible();
});

test("partner downloads a shareable customer voucher and a private statement on desktop and mobile", async ({ page }, testInfo) => {
  const errors = []; page.on("pageerror", (error) => errors.push(error.message));
  await login(page); await page.goto("/partner/bookings");
  await openVoucher(page);
  const modal = page.getByRole("dialog", { name: "Booking voucher", exact: true });
  await expect(modal).toBeVisible(); await selectOption(modal.getByLabel("Document language"), "pl");
  const downloadPromise = page.waitForEvent("download"); await modal.getByRole("button", { name: "Download voucher", exact: true }).click();
  const download = await downloadPromise, file = testInfo.outputPath("customer-voucher.pdf"); await download.saveAs(file);
  expect((await readFile(file)).subarray(0, 5).toString()).toBe("%PDF-"); expect(download.suggestedFilename()).toContain(booking.officialReference);
  expect(download.suggestedFilename()).toMatch(/-pl\.pdf$/); await expect(modal).toBeHidden();
  // Next's visually hidden route announcer also has role="alert" in development.
  await expect(page.locator('[role="alert"]:not(#__next-route-announcer__)')).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Download voucher", exact: true }).filter({ visible: true }).first().click();
  await expect(modal).toBeVisible();
  const layout = await page.evaluate(() => ({ viewport: window.innerWidth, width: document.documentElement.scrollWidth,
    overflow: [...document.querySelectorAll("body *")].filter((element) => element.getBoundingClientRect().right > window.innerWidth + 1).slice(0, 8).map((element) => ({ tag: element.tagName, className: element.className, right: element.getBoundingClientRect().right })) }));
  expect(layout.width, JSON.stringify(layout)).toBeLessThanOrEqual(layout.viewport);
  await selectOption(modal.getByLabel("Document language"), "pl");
  const mobilePromise = page.waitForEvent("download"); await modal.getByRole("button", { name: "Download voucher", exact: true }).click();
  await (await mobilePromise).saveAs(testInfo.outputPath("customer-voucher-mobile-pl.pdf"));
  await expect(modal).toBeHidden(); await expect(page.locator('[role="alert"]:not(#__next-route-announcer__)')).toHaveCount(0);
  await page.goto(`/partner/statements?statementId=${statement.id}`);
  await page.getByRole("button", { name: "Download PDF", exact: true }).click();
  const statementModal = page.getByRole("dialog", { name: "Partner statement", exact: true });
  await selectOption(statementModal.getByLabel("Document language"), "pl");
  const statementPromise = page.waitForEvent("download"); await statementModal.getByRole("button", { name: "Download PDF", exact: true }).click();
  const statementDownload = await statementPromise, statementFile = testInfo.outputPath("statement.pdf"); await statementDownload.saveAs(statementFile);
  expect((await readFile(statementFile)).subarray(0, 5).toString()).toBe("%PDF-"); await expect(statementModal).toBeHidden(); expect(errors).toEqual([]);
});

test("voucher preparation recovers from an invalid response and hands binary downloads to the browser", async ({ page }, testInfo) => {
  await login(page); await page.setViewportSize({ width: 393, height: 852 }); await page.goto("/partner/bookings");
  let attempts = 0;
  await page.route("**/api/partner/bookings/submitted/*/voucher-download", async (route) => {
    attempts++;
    if (attempts === 1) return route.fulfill({ status: 200, contentType: "application/json", body: '{"data":{}}' });
    return route.continue();
  });
  await page.route("**/api/partner/bookings/submitted/*/voucher.pdf*", async (route) => {
    expect(route.request().resourceType()).not.toBe("fetch");
    const response = await route.fetch();
    return route.fulfill({ response, headers: { ...response.headers(), "content-type": "application/octet-stream" } });
  });
  await openVoucher(page);
  const modal = page.getByRole("dialog", { name: "Booking voucher", exact: true });
  await selectOption(modal.getByLabel("Document language"), "pl");
  await modal.getByRole("button", { name: "Download voucher", exact: true }).click();
  await expect(modal.getByRole("alert")).toHaveText("The PDF could not be prepared. Please try again shortly.");
  const downloadPromise = page.waitForEvent("download"); await modal.getByRole("button", { name: "Download voucher", exact: true }).click();
  const download = await downloadPromise; await download.saveAs(testInfo.outputPath("customer-voucher-binary-pl.pdf"));
  expect(download.suggestedFilename()).toMatch(/-pl\.pdf$/); await expect(modal).toBeHidden();
  await expect(page.locator('[role="alert"]:not(#__next-route-announcer__)')).toHaveCount(0); expect(attempts).toBe(2);
});

test("a download manager can capture the German attachment without leaving a popup error", async ({ page, context }, testInfo) => {
  await login(page, admin);
  const captured = Promise.withResolvers(); let fileRequests = 0;
  await page.exposeFunction("__testDownloadManager", async (url) => {
    fileRequests++;
    const response = await context.request.get(url), bytes = await response.body();
    expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
    await writeFile(testInfo.outputPath("manager-captured-german-voucher.pdf"), bytes);
    captured.resolve();
  });
  await page.addInitScript(() => {
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (this.download && this.href.includes("/voucher.pdf?download=")) {
        // Model an extension owning the download. It returns no PDF body to the application.
        void window.__testDownloadManager(this.href); return;
      }
      click.call(this);
    };
  });
  await page.goto("/bookings");
  await openVoucher(page);
  const modal = page.getByRole("dialog", { name: "Booking voucher", exact: true });
  await selectOption(modal.getByLabel("Document language"), "de");
  await modal.getByRole("button", { name: "Download voucher", exact: true }).click();
  await captured.promise; await expect(modal).toBeHidden();
  await expect(page.locator('[role="alert"]:not(#__next-route-announcer__)')).toHaveCount(0); expect(fileRequests).toBe(1);
});

test("admin can export a German voucher and draft statement PDF without exposing it to the partner", async ({ page }, testInfo) => {
  await login(page, admin); await page.goto("/bookings");
  await openVoucher(page);
  const modal = page.getByRole("dialog", { name: "Booking voucher", exact: true });
  await selectOption(modal.getByLabel("Document language"), "de");
  const downloaded = page.waitForEvent("download"); await modal.getByRole("button", { name: "Download voucher", exact: true }).click();
  const voucher = await downloaded; expect(voucher.suggestedFilename()).toContain(booking.officialReference);
  expect(voucher.suggestedFilename()).toMatch(/-de\.pdf$/); await voucher.saveAs(testInfo.outputPath("admin-german-voucher.pdf")); await expect(modal).toBeHidden();
  const prepared = await database.partnerStatement.create({ data: { partnerCompanyId: company.id, currencyCode: "USD", periodStart: new Date("2026-08-01"), periodEnd: new Date("2026-09-01"), openingBalance: "0.00", closingBalance: "0.00", status: "PREPARED", preparedByUserId: admin.id } });
  await page.goto(`/statements?partnerCompanyId=${company.id}&statementId=${prepared.id}`);
  await page.getByRole("button", { name: "Download PDF", exact: true }).click();
  const draftDialog = page.getByRole("dialog", { name: "Partner statement", exact: true });
  await selectOption(draftDialog.getByLabel("Document language"), "de");
  const pdf = page.waitForEvent("download"); await draftDialog.getByRole("button", { name: "Download PDF", exact: true }).click();
  const statementPdf = await pdf; expect(statementPdf.suggestedFilename()).toMatch(/^statement-.*-de\.pdf$/);
  await statementPdf.saveAs(testInfo.outputPath("admin-german-draft-statement.pdf")); await expect(draftDialog).toBeHidden();
});
