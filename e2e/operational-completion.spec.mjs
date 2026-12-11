import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { createPrismaClient } from "../packages/database/dist/client.js";
import { resetAuthRateLimits } from "./test-fixtures.mjs";

const url = process.env.TEST_DATABASE_URL;
if (!/^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema"))) throw new Error("Isolated browser database required.");
const database = createPrismaClient(url);
const apiRequire = createRequire(new URL("../apps/api/package.json", import.meta.url));
const { hashPassword } = await import(pathToFileURL(apiRequire.resolve("better-auth/crypto")).href);
const password = "isolated-completion-browser-password";

test("Completed tour remains editable in finance and its state is clear on desktop and mobile", async ({ page, browser }) => {
  await resetAuthRateLimits(database);
  const suffix = randomUUID().replaceAll("-", "");
  const hash = await hashPassword(password);
  const company = await database.partnerCompany.create({ data: { legalName: `Completion ${suffix}`, status: "ACTIVE" } });
  const source = await database.platformLanguage.findFirstOrThrow({ where: { isSource: true } });
  async function actor(role) {
    const user = await database.user.create({ data: { name: "Completion browser actor", email: `${role}-${suffix}@example.invalid`.toLowerCase(),
      role, partnerCompanyId: role === "PARTNER_ADMIN" ? company.id : null, emailVerified: true, preferredLanguageCode: source.code } });
    await database.account.create({ data: { userId: user.id, accountId: user.id, providerId: "credential", password: hash } });
    return user;
  }
  const admin = await actor("PLATFORM_ADMIN"); const partner = await actor("PARTNER_ADMIN");
  const methodCode = `END_${suffix.toUpperCase()}`;
  await database.paymentMethod.create({ data: { code: methodCode, name: "Completion browser cash", isActive: true,
    forCustomerCollection: true, createdByUserId: admin.id } });
  const reference = `END-${suffix}`;
  const start = new Date(Date.now() - 3 * 3600000); const end = new Date(start.getTime() + 2 * 3600000);
  const booking = await database.booking.create({ data: { partnerCompanyId: company.id, officialReference: reference,
    approvalStatus: "CONFIRMED", serviceDate: new Date(start.toISOString().slice(0, 10)), serviceStartsAt: start, serviceEndsAt: end,
    adultCount: 2, leadGuestName: "Completion browser guest", submittedAt: new Date(),
    customerCurrencyCode: "USD", customerSellingAmount: "140.00", expectedFpCollectionAmount: "140.00", settlementCurrencyCode: "USD",
    createdByUserId: partner.id, updatedByUserId: admin.id } });
  await database.bookingCommercialSnapshot.create({ data: { bookingId: booking.id, baseUsdAmount: "100.00", addonUsdAmount: "0.00",
    discountUsdAmount: "0.00", finalUsdAmount: "100.00", settlementCurrencyCode: "USD", settlementAmount: "100.00",
    unitsPerUsd: "1.00000000", details: {}, confirmedByUserId: admin.id } });
  async function login(target, user) {
    await target.goto("/login"); await target.getByLabel("Email address", { exact: false }).fill(user.email);
    await target.getByLabel("Password", { exact: true }).fill(password);
    await target.getByRole("button", { name: "Sign in to Workspace", exact: true }).click();
    await expect(target).not.toHaveURL(/\/login$/);
  }
  async function post(path, data = {}) {
    const response = await page.request.post(path, { data, headers: { origin: "http://localhost:3007" } });
    expect(response.ok(), await response.text()).toBe(true); return (await response.json()).data;
  }
  const partnerContext = await browser.newContext();
  try {
    await login(page, admin);
    await post(`/api/platform/bookings/submitted/${booking.id}/ready-to-complete`);
    await page.goto("/bookings");
    await page.getByRole("button", { name: /^Completed/ }).click();
    await page.getByPlaceholder("Search by reference, guest name, partner, or tour…").fill(reference);
    const row = page.locator(`[data-booking-id="${booking.id}"]:visible`);
    await expect(row.getByText("Completed", { exact: true })).toBeVisible();
    await expect(row.getByText("Finance pending", { exact: true })).toBeVisible();
    await expect(page.getByRole("checkbox")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Select bookings", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Post Selected Finances", exact: true })).toHaveCount(0);
    await page.getByPlaceholder("Search by reference, guest name, partner, or tour…").fill(`${reference} other`);
    await expect(row).toHaveCount(0);
    await page.getByPlaceholder("Search by reference, guest name, partner, or tour…").fill(reference);
    await expect(row).toBeVisible();
    await row.getByRole("button", { name: "Post finances", exact: true }).click();
    const review = page.getByRole("dialog");
    await expect(review.getByText("The tour is Completed. This review affects financial posting only.")).toBeVisible();
    await review.getByRole("button", { name: "Close", exact: true }).click();
    await expect(review).toBeHidden();
    await expect(row.getByText("Finance needs review", { exact: true })).toBeVisible();
    await row.getByText("Finance needs review", { exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: ".local/completion-admin.png" });
    await page.setViewportSize({ width: 393, height: 852 });
    const card = page.locator(`[data-booking-id="${booking.id}"]:visible`);
    await expect(card.getByText("Completed", { exact: true })).toBeVisible();
    await expect(card.getByText("Finance needs review", { exact: true })).toBeVisible();
    await expect(card.getByRole("button", { name: "Post finances", exact: true })).toBeVisible();
    await card.getByText("Finance needs review", { exact: true }).scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: ".local/completion-admin-mobile.png" });
    const partnerPage = await partnerContext.newPage(); await login(partnerPage, partner); await partnerPage.goto("/partner/bookings");
    await partnerPage.getByRole("button", { name: /^Completed/ }).click();
    await partnerPage.getByPlaceholder("Search by reference, guest name, partner, or tour…").fill(reference);
    const partnerRow = partnerPage.locator(`[data-booking-id="${booking.id}"]:visible`);
    await expect(partnerRow.getByText("Completed", { exact: true })).toBeVisible();
    await expect(partnerRow.getByText(/Finance pending|Finance needs review|Finance posted/)).toHaveCount(0);
    await post(`/api/platform/bookings/submitted/${booking.id}/collections`, { requestId: randomUUID(), collector: "FOURTH_PIRAMIDA",
      kind: "PAYMENT", amount: "140.00", currencyCode: "USD", methodCode, occurredAt: new Date().toISOString(), reference: null, note: null });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByTitle("Refresh bookings", { exact: true }).click();
    await row.getByRole("button", { name: "Post finances", exact: true }).click();
    await expect(row.getByText("Finance posted", { exact: true })).toBeVisible();
    await expect(row.getByRole("button", { name: "Post finances", exact: true })).toHaveCount(0);
    expect((await database.booking.findUniqueOrThrow({ where: { id: booking.id } })).completionStatus).toBe("COMPLETED");
    const entries = await database.ledgerEntry.findMany({ where: { bookingId: booking.id } });
    expect(entries.reduce((sum, entry) => sum + Number(entry.signedAmount), 0)).toBe(-40);
  } finally { await partnerContext.close(); await database.$disconnect(); }
});
