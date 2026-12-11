import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { createPrismaClient } from "../packages/database/dist/client.js";
import { resetAuthRateLimits } from "./test-fixtures.mjs";

const database = createPrismaClient(process.env.TEST_DATABASE_URL);
const requireApi = createRequire(new URL("../apps/api/package.json", import.meta.url));
const { hashPassword } = await import(pathToFileURL(requireApi.resolve("better-auth/crypto")).href);
const suffix = randomUUID().replaceAll("-", "").slice(0, 10), password = "bookings-ui-browser-password";
let admin, partner, company, confirmed, draft, submitted;
test.beforeAll(async () => {
  company = await database.partnerCompany.create({ data: { legalName: `Atlas Travel ${suffix}`, status: "ACTIVE" } });
  const hash = await hashPassword(password);
  async function actor(role) {
    const user = await database.user.create({ data: { name: "Booking reviewer", email: `${role.toLowerCase()}-${suffix}@example.invalid`, role,
      partnerCompanyId: role === "PARTNER_ADMIN" ? company.id : null, emailVerified: true, preferredLanguageCode: "en" } });
    await database.account.create({ data: { userId: user.id, accountId: user.id, providerId: "credential", password: hash } }); return user;
  }
  admin = await actor("PLATFORM_ADMIN"); partner = await actor("PARTNER_ADMIN");
  const category = await database.productCategory.create({ data: { code: `UI_${suffix.toUpperCase()}`, name: "City experiences" } });
  const product = await database.product.create({ data: { code: `UI_${suffix.toUpperCase()}`, name: "Nile dinner cruise with a folkloric Tanoura show", categoryId: category.id,
    serviceLocation: "Cairo", durationMinutes: 120, bookingUnit: "PER_PERSON", status: "PUBLISHED",
    availabilityPolicy: { create: { serviceMode: "DATE_ONLY", timeZone: "Africa/Cairo", localStartTime: "19:00", capacityMode: "UNLIMITED" } } } });
  const common = { partnerCompanyId: company.id, productId: product.id, businessRulesVersion: 2, adultCount: 2,
    serviceDate: new Date("2026-11-12T00:00:00Z"), departureLocalTime: "19:00", serviceStartsAt: new Date("2026-11-12T17:00:00Z"), serviceEndsAt: new Date("2026-11-12T19:00:00Z"),
    leadGuestPhone: "+201000000000", pickupHotelName: "Cairo Riverside Hotel", roomNumber: "302", createdByUserId: partner.id, updatedByUserId: partner.id };
  draft = await database.booking.create({ data: { ...common, officialReference: `FP-UI-${suffix}-01`, approvalStatus: "DRAFT", leadGuestName: "Anna Kowalska", customerSellingAmount: "180.00", customerCurrencyCode: "USD" } });
  confirmed = await database.booking.create({ data: { ...common, officialReference: `FP-UI-${suffix}-02`, approvalStatus: "CONFIRMED", leadGuestName: "Thomas Weber", pickupLocalTime: "18:15", submittedAt: new Date(),
    settlementCurrencyCode: "USD", commercialSnapshot: { create: { baseUsdAmount: "140.00", addonUsdAmount: "0.00", discountUsdAmount: "0.00", finalUsdAmount: "140.00", settlementCurrencyCode: "USD", settlementAmount: "140.00", unitsPerUsd: "1.00000000", confirmedByUserId: admin.id, details: {} } } } });
  submitted = await database.booking.create({ data: { ...common, officialReference: `FP-UI-${suffix}-03`, approvalStatus: "SUBMITTED", leadGuestName: "Emma Wilson", submittedAt: new Date(Date.now() - 1000) } });
  await database.capacityReservation.create({ data: { bookingId: submitted.id, productId: product.id, serviceDate: common.serviceDate,
    departureLocalTime: "19:00", capacityMode: "UNLIMITED", units: 2, status: "HELD" } });
});
test.beforeEach(async () => { await resetAuthRateLimits(database); });
test.afterAll(async () => { await database.$disconnect(); });
async function login(page, user = partner) {
  await page.goto("/login"); await page.locator("#email").fill(user.email); await page.locator("#password").fill(password);
  await page.locator('button[type="submit"]').click(); await expect(page).not.toHaveURL(/\/login/);
}
function row(page, booking) { return page.locator(`[data-booking-id="${booking.id}"]`); }
async function noOverflow(page) {
  const layout = await page.evaluate(() => ({ width: document.documentElement.scrollWidth, viewport: innerWidth,
    overflowing: [...document.querySelectorAll("body *")].filter((element) => {
      const rect = element.getBoundingClientRect(); return rect.width > 0 && rect.right > innerWidth + 1;
    }).slice(0, 6).map((element) => ({ tag: element.tagName, className: element.className })) }));
  expect(layout.width, JSON.stringify(layout)).toBeLessThanOrEqual(layout.viewport);
}

for (const workspace of ["admin", "partner"]) {
  test(`${workspace} reports open the applied manifest in the correct workspace at phone width`, async ({ page }) => {
    const partnerMode = workspace === "partner";
    await login(page, partnerMode ? partner : admin);
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto(partnerMode ? "/partner/reports" : "/reports");
    await page.getByLabel("From Service Date", { exact: true }).fill("2026-11-12");
    await page.getByLabel("To Service Date", { exact: true }).fill("2026-11-12");
    if (!partnerMode) {
      await page.getByRole("combobox", { name: "Partner Filter" }).click();
      await page.getByRole("option", { name: company.legalName, exact: true }).click();
    }
    await page.getByRole("button", { name: "Apply Filter", exact: true }).click();
    await page.getByLabel("From Service Date", { exact: true }).fill("2026-11-11");

    const manifest = page.getByRole("link", { name: "Full Booking Manifest" });
    await expect(manifest).toBeVisible();
    const action = await manifest.boundingBox();
    expect(action.x + action.width).toBeLessThanOrEqual(320);
    const bookingList = page.waitForRequest(request => {
      const url = new URL(request.url());
      return url.pathname === `/api/${partnerMode ? "partner" : "platform"}/bookings/list` &&
        url.searchParams.get("serviceFrom") === "2026-11-12";
    });
    await manifest.click();
    const request = new URL((await bookingList).url());
    const destination = new URL(page.url());
    expect(destination.pathname).toBe(partnerMode ? "/partner/bookings" : "/bookings");
    expect(request.searchParams.get("serviceFrom")).toBe("2026-11-12");
    expect(request.searchParams.get("serviceTo")).toBe("2026-11-12");
    expect(request.searchParams.get("partnerCompanyId")).toBe(partnerMode ? null : company.id);
    await expect(row(page, confirmed)).toBeVisible();
    if (!partnerMode) await expect(row(page, draft)).toHaveCount(0);
    await noOverflow(page);
  });
}

for (const workspace of ["admin", "partner"]) {
  test(`${workspace} booking details retain the header WhatsApp link after resolving the URL`, async ({ page }) => {
    const route = workspace === "admin" ? "/bookings" : "/partner/bookings";
    await login(page, workspace === "admin" ? admin : partner);
    await page.goto(route);
    const phoneLink = 'a[href="https://wa.me/201000000000"]';
    const dialog = page.getByRole("dialog");
    const headerPhone = dialog.locator('[data-slot="dialog-header"]').locator(phoneLink);
    const bodyPhone = dialog.locator('[data-slot="dialog-body"]').locator(phoneLink).first();
    await page.route(`**/submitted/${submitted.id}`, async request => {
      await new Promise(resolve => setTimeout(resolve, 350));
      await request.continue();
    });
    await row(page, submitted).getByRole("button", { name: "View booking", exact: true }).click();
    await expect(headerPhone).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`bookingId=${submitted.id}`));
    await expect(bodyPhone).toBeVisible();
    await expect(headerPhone).toBeVisible();
    await page.reload();
    await expect(bodyPhone).toBeVisible();
    await expect(headerPhone).toBeVisible();
  });
}

test("partner bookings stay compact, searchable and usable at desktop and phone widths", async ({ page }, testInfo) => {
  const errors = []; page.on("pageerror", (error) => errors.push(error.message));
  await login(page); await page.goto("/partner/bookings"); await expect(row(page, confirmed)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Bookings", exact: true })).toHaveCount(1);
  await expect(page.getByLabel("Tour date from", { exact: true })).toBeHidden();
  await expect(row(page, confirmed).getByText("Pickup: 18:15", { exact: true })).toBeVisible();
  await expect(row(page, draft).getByText("Tour start: 19:00", { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 980 }); await noOverflow(page);
  await page.screenshot({ path: testInfo.outputPath("partner-bookings-desktop.png"), fullPage: true });
  const search = page.getByRole("textbox", { name: "Search bookings", exact: true });
  await search.fill("Thomas"); await expect(row(page, draft)).toHaveCount(0); await expect(search).toBeFocused();
  await search.pressSequentially(" Weber", { delay: 280 }); await expect(row(page, confirmed)).toBeVisible(); await expect(search).toBeFocused();
  await page.getByRole("button", { name: "Clear search", exact: true }).click(); await expect(row(page, draft)).toBeVisible();
  for (const width of [768, 393, 360, 320]) {
    await page.setViewportSize({ width, height: 852 }); await noOverflow(page);
    const details = row(page, confirmed).getByRole("button", { name: "View booking", exact: true });
    await expect(details).toBeVisible();
    if (width === 393) {
      await page.screenshot({ path: testInfo.outputPath("partner-bookings-mobile.png"), fullPage: true });
      await page.getByRole("button", { name: "Filters", exact: true }).click();
      await page.getByLabel("Tour date from", { exact: true }).fill("2027-01-01");
      await expect(page.getByText("No matching bookings", { exact: true })).toBeVisible(); await noOverflow(page);
      await page.getByRole("button", { name: "Filters", exact: false }).filter({ hasText: "Filters" }).first().click();
      await expect(page.getByText("Date filters active", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Clear Filters", exact: true }).first().click(); await expect(row(page, confirmed)).toBeVisible();
      await details.click(); const modal = page.getByRole("dialog", { name: "Booking details", exact: true });
      await expect(modal.getByText("Cairo Riverside Hotel", { exact: false })).toBeVisible(); await noOverflow(page);
      await modal.getByRole("button", { name: "Close", exact: true }).click();
      await row(page, confirmed).getByRole("button", { name: "More booking actions", exact: true }).click();
      await page.getByRole("menuitem", { name: "Collections", exact: true }).click();
      await expect(page.getByRole("dialog", { name: "Customer Collections", exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Close dialog", exact: true }).click();
    }
  }
  await page.setViewportSize({ width: 393, height: 852 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.evaluate(() => { document.documentElement.dir = "rtl"; document.documentElement.classList.add("dark"); });
  await noOverflow(page); await page.screenshot({ path: testInfo.outputPath("partner-bookings-rtl-dark.png"), fullPage: true });
  expect(errors).toEqual([]);
});

test("admin reviews a booking on a responsive page and requests changes in Approval", async ({ page }, testInfo) => {
  const errors = []; page.on("pageerror", (error) => errors.push(error.message));
  await login(page, admin); await page.goto("/bookings");
  await page.getByRole("textbox", { name: "Search bookings", exact: true }).fill(`FP-UI-${suffix}`);
  await expect(row(page, submitted)).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 980 }); await noOverflow(page);
  const pageSize = page.getByRole("combobox", { name: "Rows per page", exact: true });
  await expect(pageSize).toBeEnabled();
  await expect.poll(() => pageSize.evaluate(element => getComputedStyle(element).opacity)).toBe("1");
  await page.screenshot({ path: testInfo.outputPath("admin-bookings-desktop.png"), fullPage: true });
  const accessibility = await new AxeBuilder({ page }).include('[data-testid="bookings-workspace"]').analyze();
  expect(accessibility.violations).toEqual([]);
  await row(page, submitted).getByRole("button", { name: "View booking", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("link", { name: "Confirm booking", exact: true })).toHaveAttribute("href", `/approvals?bookingId=${submitted.id}`);
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
  const actions = row(page, submitted).getByRole("button", { name: "More booking actions", exact: true });
  await actions.focus(); await page.keyboard.press("Enter"); await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("Escape"); await expect(actions).toBeFocused();
  for (const width of [768, 393, 360, 320]) { await page.setViewportSize({ width, height: 852 }); await noOverflow(page); }
  await page.setViewportSize({ width: 393, height: 852 });
  await page.screenshot({ path: testInfo.outputPath("admin-bookings-mobile.png"), fullPage: true });
  await actions.click(); await page.getByRole("menuitem", { name: "Request changes", exact: true }).click();
  const decision = page.getByRole("dialog", { name: "Request Changes from Partner", exact: true });
  const send = decision.getByRole("button", { name: "Send Change Request", exact: true });
  await expect(send).toBeDisabled();
  await decision.getByRole("button", { name: "Guest Manifest & Counts", exact: true }).click();
  await decision.getByRole("textbox", { name: /Instructions \/ Reason for Partner/ }).fill("Please check the lead guest phone number.");
  let firstAttempt = true;
  await page.route(`**/api/platform/bookings/submitted/${submitted.id}/request-changes`, async (route) => {
    if (firstAttempt) { firstAttempt = false; return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ message: "This booking changed. Reload it before requesting changes." }) }); }
    return route.continue();
  });
  await send.click();
  await expect(page.getByRole("alert").filter({ hasText: "This booking changed. Reload it before requesting changes." })).toBeVisible();
  await send.click(); await expect(decision).toBeHidden();
  await page.goto("/bookings");
  await page.getByRole("textbox", { name: "Search bookings", exact: true }).fill(`FP-UI-${suffix}`);
  await expect(row(page, submitted).getByText("Changes requested", { exact: true })).toBeVisible();
  expect((await database.booking.findUniqueOrThrow({ where: { id: submitted.id } })).approvalStatus).toBe("CHANGES_REQUESTED");
  const summary = await page.request.get("/api/platform/bookings/summary");
  expect((await summary.json()).data.review).toBe(await database.booking.count({ where: { approvalStatus: { in: ["SUBMITTED", "UNDER_REVIEW", "RESUBMITTED"] } } }));
  expect(errors).toEqual([]);
});

test("booking load failures offer a retry and never pretend the account has no reservations", async ({ page }) => {
  await login(page); let allowRecovery = false;
  await page.route("**/api/partner/bookings/list?*", async (route) => {
    if (!allowRecovery) return route.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ message: "Booking service unavailable" }) });
    return route.continue();
  });
  await page.goto("/partner/bookings");
  await expect(page.getByText("Bookings could not be loaded", { exact: true })).toBeVisible();
  await expect(page.getByText("No bookings yet", { exact: true })).toHaveCount(0);
  allowRecovery = true;
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(row(page, confirmed)).toBeVisible(); await expect(page.getByText("Bookings could not be loaded", { exact: true })).toHaveCount(0);
});
