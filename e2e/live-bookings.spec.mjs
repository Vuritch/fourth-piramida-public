import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { createPrismaClient } from "../packages/database/dist/client.js";
import { resetAuthRateLimits } from "./test-fixtures.mjs";

const db = createPrismaClient(process.env.TEST_DATABASE_URL);
const requireApi = createRequire(new URL("../apps/api/package.json", import.meta.url));
const { hashPassword } = await import(pathToFileURL(requireApi.resolve("better-auth/crypto")).href);
const tag = `LIVE_${randomUUID().replaceAll("-", "").toUpperCase()}`;
const password = "live-bookings-browser-password";
const origin = { origin: "http://localhost:3007" };
const baseURL = "http://localhost:3007";
const date = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
let admin, partner, company, product;

test.beforeAll(async () => {
  const language = await db.platformLanguage.findFirst({ where: { isEnabled: true, isDefault: true } });
  if (!language) await db.platformLanguage.upsert({ where: { code: "en" },
    create: { code: "en", name: "English", nativeName: "English", isEnabled: true, isDefault: true },
    update: { isEnabled: true, isDefault: true } });
  company = await db.partnerCompany.create({ data: { legalName: `${tag} Travel`, status: "ACTIVE" } });
  const hash = await hashPassword(password);
  async function actor(role, partnerCompanyId) {
    const user = await db.user.create({ data: { name: `${tag} ${role}`, email: `${tag}-${role}@example.invalid`.toLowerCase(),
      role, partnerCompanyId, emailVerified: true, preferredLanguageCode: "en" } });
    await db.account.create({ data: { accountId: user.id, userId: user.id, providerId: "credential", password: hash } });
    return user;
  }
  admin = await actor("PLATFORM_ADMIN", null);
  partner = await actor("PARTNER_ADMIN", company.id);
  const category = await db.productCategory.create({ data: { code: tag, name: tag } });
  product = await db.product.create({ data: { code: tag, name: "Live booking browser tour", categoryId: category.id,
    serviceLocation: "Cairo", durationMinutes: 120, bookingUnit: "PER_PERSON", status: "PUBLISHED", guideLanguageMode: "NONE",
    availabilityPolicy: { create: { serviceMode: "DATE_ONLY", timeZone: "Africa/Cairo", localStartTime: "09:00", capacityMode: "UNLIMITED" } },
    operatingSeasons: { create: { startDate: new Date(Date.now() - 86400000), weekdays: [0, 1, 2, 3, 4, 5, 6] } },
    basePrices: { create: { chargeUnit: "ADULT", amount: "100.00", createdByUserId: admin.id } } } });
  await db.settlementCurrency.upsert({ where: { code: "USD" }, update: { isEnabled: true },
    create: { code: "USD", displayName: "US dollar", isEnabled: true } });
});
test.beforeEach(async () => { await resetAuthRateLimits(db); });
test.afterAll(async () => { await db.$disconnect(); });

async function booking() {
  return db.booking.create({ data: { officialReference: `FP-LIVE-${randomUUID().slice(0, 8).toUpperCase()}`,
    partnerCompanyId: company.id, productId: product.id, serviceDate: new Date(date),
    adultCount: 2, leadGuestName: `${tag} guest`, leadGuestPhone: "+201000000000", pickupHotelName: "Fixture hotel", roomNumber: "101",
    businessRulesVersion: 2, settlementCurrencyCode: "USD", approvalStatus: "SUBMITTED", createdByUserId: partner.id, updatedByUserId: partner.id,
    capacityReservation: { create: { productId: product.id, serviceDate: new Date(date), capacityMode: "UNLIMITED", units: 2, status: "HELD" } } } });
}
async function login(page, user) {
  const response = await page.request.post("/api/auth/sign-in/email", { headers: origin, data: { email: user.email, password } });
  expect(response.ok(), await response.text()).toBe(true);
}
function row(page, booking) { return page.locator(`[data-booking-id="${booking.id}"]`); }

test("Admin confirmation reaches an open Partner Bookings page while booking alerts are muted", async ({ page, browser }) => {
  const rowData = await booking();
  const partnerContext = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 } });
  const partnerPage = await partnerContext.newPage();
  const errors = [];
  partnerPage.on("pageerror", (error) => errors.push(error.message));
  try {
    await login(partnerPage, partner);
    const muted = await partnerPage.request.put("/api/notifications/preferences/BOOKING", { headers: origin, data: { enabled: false } });
    expect(muted.ok(), await muted.text()).toBe(true);
    expect((await partnerPage.request.get("/api/notifications/preferences")).ok()).toBe(true);
    const notificationsBefore = await db.notification.count({ where: { recipientUserId: partner.id } });
    await partnerPage.goto("/partner/bookings");
    const partnerRow = row(partnerPage, rowData);
    await expect(partnerRow).toBeVisible();
    await expect(partnerRow.getByText("Submitted", { exact: true })).toBeVisible();

    await login(page, admin);
    await page.goto(`/approvals?bookingId=${rowData.id}`);
    const trigger = page.getByRole("button", { name: "Confirm & lock booking", exact: true });
    await expect(trigger).toBeEnabled({ timeout: 20000 });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Confirm & lock this booking?", exact: true });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Confirm & lock booking", exact: true }).click();
    await expect(dialog).toHaveCount(0, { timeout: 20000 });

    await expect(partnerRow.getByText("Confirmed", { exact: true })).toBeVisible({ timeout: 15000 });
    const confirmed = await db.booking.findUniqueOrThrow({ where: { id: rowData.id } });
    expect(confirmed.approvalStatus).toBe("CONFIRMED");
    expect(confirmed.pickupHotelName).toBe("Fixture hotel"); expect(confirmed.roomNumber).toBe("101");
    await expect.poll(() => db.notification.count({ where: { recipientUserId: partner.id } })).toBe(notificationsBefore);
    expect(errors).toEqual([]);
  } finally {
    await partnerContext.close();
  }
});

test("Booking pickup action uses the assigned time independently of hotel and room", async ({ page }) => {
  const rowData = await booking(); await login(page, admin);
  const confirmed = await page.request.post(`/api/platform/bookings/submitted/${rowData.id}/confirm`, { headers: origin, data: { expectedVersion: rowData.version } });
  expect(confirmed.ok(), await confirmed.text()).toBe(true);
  await page.goto('/bookings');
  await expect(row(page,rowData).getByRole('button',{name:'Pickup',exact:true})).toBeVisible();
  await expect(row(page,rowData).getByRole('button',{name:'Pickup arranged',exact:true})).toHaveCount(0);
  await db.booking.update({ where: { id: rowData.id }, data: { pickupHotelName: null, roomNumber: null, pickupLocalTime: "08:30" } });
  await page.reload();
  await expect(row(page,rowData).getByRole('button',{name:'Pickup arranged',exact:true})).toBeVisible();
  await expect(row(page,rowData).getByRole('button',{name:'Pickup',exact:true})).toHaveCount(0);
});

test("a hidden Partner tab makes no booking reads until it is foregrounded again", async ({ browser }) => {
  const rowData = await booking();
  const context = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 } });
  const partnerPage = await context.newPage();
  try {
    await login(partnerPage, partner);
    await partnerPage.goto("/partner/bookings");
    const partnerRow = row(partnerPage, rowData);
    await expect(partnerRow).toBeVisible();
    await partnerPage.waitForTimeout(1500);

    const reads = [];
    partnerPage.on("request", (request) => {
      const pathname = new URL(request.url()).pathname;
      if (pathname === "/api/partner/bookings/list" || pathname === "/api/partner/bookings/summary") reads.push(pathname);
    });
    // Headless Chromium has no tab strip and keeps every page visible. Drive
    // the same visibilitychange path Chromium emits when a real tab is hidden.
    await partnerPage.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await partnerPage.waitForTimeout(500);
    reads.length = 0;

    await db.booking.update({ where: { id: rowData.id }, data: { leadGuestName: "Hidden background update" } });
    await partnerPage.waitForTimeout(2500);
    expect(reads).toEqual([]);

    await partnerPage.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(partnerRow.getByText("Hidden background update", { exact: true })).toBeVisible({ timeout: 8000 });
    await expect.poll(() => reads.filter((pathname) => pathname.endsWith("/list")).length).toBe(1);
    await expect.poll(() => reads.filter((pathname) => pathname.endsWith("/summary")).length).toBe(1);
  } finally {
    await context.close();
  }
});
