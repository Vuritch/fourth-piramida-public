import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { createPrismaClient } from "../packages/database/dist/client.js";
import { selectOption, resetAuthRateLimits } from "./test-fixtures.mjs";

// Immutable fixtures remain in this disposable schema for inspection.
const url = process.env.TEST_DATABASE_URL;
if (!/^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema"))) throw new Error("Isolated browser database required.");
const database = createPrismaClient(url);
const apiRequire = createRequire(new URL("../apps/api/package.json", import.meta.url));
const { hashPassword } = await import(pathToFileURL(apiRequire.resolve("better-auth/crypto")).href);
const password = "isolated-financial-browser-password";
const suffix = randomUUID().replaceAll("-", "").toUpperCase();
const methodCode = `E2E_${suffix}`;
let admin, owner, outsider, company, booking;
test.beforeEach(async () => { await resetAuthRateLimits(database); });
test.beforeAll(async () => {
  const hash = await hashPassword(password);
  company = await database.partnerCompany.create({ data: { legalName: `Financial browser ${suffix}`, status: "ACTIVE" } });
  const otherCompany = await database.partnerCompany.create({ data: { legalName: `Other financial browser ${suffix}`, status: "ACTIVE" } });
  async function actor(role, partnerCompanyId) {
    const user = await database.user.create({ data: { name: "Financial browser fixture", email: `${randomUUID()}@example.invalid`,
      role, partnerCompanyId, emailVerified: true } });
    await database.account.create({ data: { userId: user.id, accountId: user.id, providerId: "credential", password: hash } }); return user;
  }
  admin = await actor("PLATFORM_ADMIN", null); owner = await actor("PARTNER_ADMIN", company.id); outsider = await actor("PARTNER_ADMIN", otherCompany.id);
  await database.paymentMethod.create({ data: { code: methodCode, name: "Browser cash fixture", isActive: true,
    forCustomerCollection: true, forPartnerPayment: true, forPartnerPayout: true, requiresReference: false, requiresReceipt: false,
    createdByUserId: admin.id } });
  const category = await database.productCategory.create({ data: { code: `E2E_${suffix}`, name: "Financial browser category" } });
  const product = await database.product.create({ data: { code: `E2E_${suffix}`, name: "Financial browser product", categoryId: category.id,
    durationMinutes: 120, status: "PUBLISHED", serviceLocation: "Cairo", bookingUnit: "PER_GROUP" } });
  await database.productBasePrice.create({ data: { productId: product.id, chargeUnit: "UNIT", amount: "100.00", createdByUserId: admin.id } });
  await database.productAvailabilityPolicy.create({ data: { productId: product.id, serviceMode: "DATE_ONLY", timeZone: "Africa/Cairo",
    localStartTime: "09:00", capacityMode: "UNLIMITED", defaultCapacity: null } });
  const serviceDate = new Date(new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10));
  booking = await database.booking.create({ data: { partnerCompanyId: company.id, productId: product.id, officialReference: `BROWSER-${suffix}`,
    approvalStatus: "SUBMITTED", submittedAt: new Date(), serviceDate, adultCount: 2, customerCurrencyCode: "USD", customerSellingAmount: "140.00", settlementCurrencyCode: "USD",
    leadGuestName: "Financial browser guest", createdByUserId: owner.id, updatedByUserId: owner.id } });
  await database.capacityReservation.create({ data: { bookingId: booking.id, productId: product.id, serviceDate, capacityMode: "UNLIMITED", units: 2 } });
});
test.afterAll(async () => { await database.$disconnect(); });
async function login(page, user) {
  await page.goto("/login"); await page.getByLabel("Email address", { exact: false }).fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in to Workspace", exact: true }).click(); await expect(page).not.toHaveURL(/\/login$/);
}
async function post(request, path, data = {}) {
  const response = await request.post(path, { data, headers: { origin: "http://localhost:3007" } });
  expect(response.ok(), await response.text()).toBe(true); return (await response.json()).data;
}

test("authenticated booking confirmation, scoped collections, completion, transfers and statement closure reconcile", async ({ page, browser }) => {
  await login(page, admin);
  const base = `/api/platform/bookings/submitted/${booking.id}`;
  const confirmed = await post(page.request, `${base}/confirm`);
  expect(confirmed.quote.settlementAmount).toBe("100.00");
  expect((await database.capacityReservation.findUniqueOrThrow({ where: { bookingId: booking.id } })).status).toBe("CONFIRMED");
  const partnerContext = await browser.newContext(); const partnerPage = await partnerContext.newPage(); await login(partnerPage, owner);
  const input = { requestId: randomUUID(), collector: "PARTNER", kind: "PAYMENT", amount: "140.00", currencyCode: "USD",
    methodCode, occurredAt: new Date().toISOString(), reference: "browser collection", note: null };
  const [one, two] = await Promise.all([post(partnerPage.request, `/api/partner/bookings/submitted/${booking.id}/collections`, input),
    post(partnerPage.request, `/api/partner/bookings/submitted/${booking.id}/collections`, input)]);
  expect(one.id).toBe(two.id);
  const otherContext = await browser.newContext(); const otherPage = await otherContext.newPage(); await login(otherPage, outsider);
  expect((await otherPage.request.get(`/api/partner/bookings/submitted/${booking.id}/collections`)).status()).toBe(404);
  await post(page.request, `${base}/ready-to-complete`); await post(page.request, `${base}/complete`);
  await post(page.request, `${base}/complete`);
  expect(await database.ledgerEntry.count({ where: { bookingId: booking.id, type: "BOOKING_B2B_CHARGE" } })).toBe(1);
  const transferBase = `/api/platform/finance/partners/${company.id}`;
  const transferInput = { requestId: randomUUID(), bookingId: booking.id, kind: "PAYMENT", amount: "10.00", currencyCode: "USD",
    methodCode, occurredAt: new Date().toISOString(), reference: "browser transfer", note: null };
  const transfer = await post(page.request, `${transferBase}/transfers`, transferInput);
  expect((await post(page.request, `${transferBase}/transfers`, transferInput)).id).toBe(transfer.id);
  const mismatch = await page.request.post(`${transferBase}/transfers`, { data: { ...transferInput, amount: "11.00" }, headers: { origin: "http://localhost:3007" } });
  expect(mismatch.status()).toBe(409);
  await post(page.request, `/api/platform/finance/transfers/${transfer.id}/reverse`, { reason: "Browser regression reversal proof" });
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  await database.ledgerEntry.create({ data: { partnerCompanyId: company.id, currencyCode: "USD", signedAmount: "25.00",
    type: "MANUAL_ADJUSTMENT", origin: "PLATFORM_ADMIN", sourceEntityType: "BROWSER_PERIOD_FIXTURE", sourceEntityId: randomUUID(),
    postedAt: new Date(`${yesterday}T12:00:00Z`), createdByUserId: admin.id, idempotencyKey: `browser-period:${randomUUID()}` } });
  const statement = await post(page.request, "/api/platform/statements", { partnerCompanyId: company.id, currencyCode: "USD", periodStart: yesterday, periodEnd: today });
  expect(Number(statement.closingBalance)).toBe(25);
  await post(page.request, `/api/platform/statements/${statement.id}/actions/ISSUE`);
  const closed = await post(partnerPage.request, `/api/partner/statements/${statement.id}/actions/ACCEPT`);
  expect(closed.status).toBe("CLOSED");
  expect((await otherPage.request.get(`/api/partner/statements/${statement.id}`)).status()).toBe(404);
  await partnerContext.close(); await otherContext.close();
});

test("a lost transfer response retries the same browser operation without another ledger posting", async ({ page }) => {
  const company = await database.partnerCompany.create({ data: { legalName: `Retry browser ${randomUUID()}`, status: "ACTIVE" } });
  // Standalone debt fixture allows this test to run independently of statement closure.
  await database.ledgerEntry.create({ data: { partnerCompanyId: company.id, currencyCode: "USD", signedAmount: "50.00",
    type: "MANUAL_ADJUSTMENT", origin: "PLATFORM_ADMIN", sourceEntityType: "BROWSER_FIXTURE", sourceEntityId: randomUUID(),
    createdByUserId: admin.id, idempotencyKey: `browser-retry:${randomUUID()}` } });
  await login(page, admin); await page.goto("/finance");
  await page.getByPlaceholder("Search partner agencies by brand name, legal name, or ID...").fill(company.legalName);
  await page.getByRole("button", { name: new RegExp(company.legalName) }).click();
  await page.getByRole("button", { name: /^Transfers & Payments/ }).click();
  await page.getByRole("button", { name: "+ Record Transfer", exact: true }).click();
  const dialog = page.getByRole("dialog"); await dialog.getByPlaceholder("0.00").fill("20.00");
  await selectOption(dialog.getByRole("combobox").nth(0), "USD"); await selectOption(dialog.getByRole("combobox").nth(1), methodCode);
  const operations = [];
  await page.route(`**/api/platform/finance/partners/${company.id}/transfers`, async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    operations.push(route.request().postDataJSON());
    if (operations.length === 1) { const accepted = await route.fetch(); expect(accepted.ok()).toBe(true); await route.abort("failed"); }
    else await route.continue();
  });
  const before = await database.partnerMoneyTransfer.count({ where: { partnerCompanyId: company.id } });
  const submit = dialog.getByRole("button", { name: /Post Payment|Record Transfer|Post Transfer/ }).last();
  await submit.click(); await expect.poll(() => operations.length).toBe(1); await expect(submit).toBeEnabled();
  await submit.click(); await expect(dialog).not.toBeVisible();
  expect(operations).toHaveLength(2); expect(operations[1]).toEqual(operations[0]);
  expect(await database.partnerMoneyTransfer.count({ where: { partnerCompanyId: company.id } })).toBe(before + 1);
});
