import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { createPrismaClient } from "../packages/database/dist/client.js";
import { resetAuthRateLimits } from "./test-fixtures.mjs";
if (!/^fp_test_[a-z0-9_]+$/.test(new URL(process.env.TEST_DATABASE_URL).searchParams.get("schema") ?? "")) throw new Error("Booking review browser tests require an isolated schema.");
const db = createPrismaClient(process.env.TEST_DATABASE_URL), requireApi = createRequire(new URL("../apps/api/package.json", import.meta.url));
const { hashPassword } = await import(pathToFileURL(requireApi.resolve("better-auth/crypto")).href);
const tag = randomUUID().replaceAll("-", "").toUpperCase(), password = "booking-review-browser-2026", origin = { origin: "http://localhost:3007" };
const date = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
let admin, partner, company, product, extras;
const data = async response => { expect(response.ok(), await response.text()).toBe(true); return (await response.json()).data; };
async function login(request, user) { return data(await request.post("/api/auth/sign-in/email", { headers: origin, data: { email: user.email, password } })); }
test.beforeAll(async () => {
  company = await db.partnerCompany.create({ data: { legalName: "Booking review " + tag, status: "ACTIVE" } });
  const user = async role => { const row = await db.user.create({ data: { name: role === "PLATFORM_ADMIN" ? "Maya Reviewer" : "Emma Partner", email: ("history-" + role + "-" + tag + "@example.invalid").toLowerCase(), role,
    emailVerified: true, preferredLanguageCode: "en", ...(role === "PARTNER_ADMIN" ? { partnerCompanyId: company.id } : {}) } });
    await db.account.create({ data: { accountId: row.id, userId: row.id, providerId: "credential", password: await hashPassword(password) } }); return row; };
  admin = await user("PLATFORM_ADMIN"); partner = await user("PARTNER_ADMIN");
  const category = await db.productCategory.create({ data: { code: "REVIEW_" + tag, name: "Review tours" } });
  product = await db.product.create({ data: { code: "REVIEW_" + tag, name: "Luxor West Bank Discovery", categoryId: category.id, serviceLocation: "Luxor", durationMinutes: 240, bookingUnit: "PER_PERSON",
    status: "PUBLISHED", guideLanguageMode: "NONE", availabilityPolicy: { create: { serviceMode: "DATE_ONLY", timeZone: "Africa/Cairo", localStartTime: "09:00", capacityMode: "UNLIMITED" } },
    operatingSeasons: { create: { startDate: new Date(Date.now() - 86400000), weekdays: [0, 1, 2, 3, 4, 5, 6] } },
    basePrices: { create: [{ chargeUnit: "ADULT", amount: "99", createdByUserId: admin.id }, { chargeUnit: "CHILD", amount: "52", createdByUserId: admin.id }, { chargeUnit: "INFANT", amount: "0", createdByUserId: admin.id }] } } });
  const group = await db.productOptionGroup.create({ data: { productId: product.id, code: "EXTRAS", label: "Extra services", selectionMode: "MULTI" } });
  extras = await Promise.all([
    ["PICKUP", "Private pickup upgrade", "PER_BOOKING", "25"], ["LUNCH", "Lunch upgrade", "PER_PASSENGER", "15"], ["EQUIPMENT", "Equipment rental", "PER_UNIT", "10"],
  ].map(([code, label, extraPricingUnit, amount]) => db.productOptionChoice.create({ data: { groupId: group.id, code, label, extraPricingUnit, maxQuantity: 10, eligibleInfants: false,
    basePrices: { create: { unit: extraPricingUnit === "PER_BOOKING" ? "BOOKING" : extraPricingUnit === "PER_PASSENGER" ? "PERSON" : "FLAT", amount, createdByUserId: admin.id } } } })));
});
test.beforeEach(async ({ page }) => { await resetAuthRateLimits(db); await login(page.request, admin); });
test.afterAll(async () => { await db.$disconnect(); });
async function fixture(page) {
  const row = await db.booking.create({ data: { officialReference: "FP-REVIEW-" + randomUUID().slice(0, 8).toUpperCase(), partnerCompanyId: company.id, productId: product.id, serviceDate: new Date(date),
    adultCount: 2, childCount: 1, passengers: [{ ordinal: 2, ageYears: 8 }], leadGuestName: "Emma Wilson", leadGuestPhone: "+201000000000", pickupHotelName: "Nile Hotel", roomNumber: "284",
    businessRulesVersion: 2, settlementCurrencyCode: "USD", approvalStatus: "SUBMITTED", selectedOptionChoiceIds: extras.map(row => row.id), selectedOptionQuantities: { [extras[2].id]: 2 },
    createdByUserId: partner.id, updatedByUserId: partner.id, capacityReservation: { create: { productId: product.id, serviceDate: new Date(date), capacityMode: "UNLIMITED", units: 3, status: "HELD" } } } });
  await data(await page.request.post(`/api/platform/bookings/submitted/${row.id}/confirm`, { headers: origin, data: {} }));
  return db.booking.findUniqueOrThrow({ where: { id: row.id } });
}
async function openHistory(page, row, mode = "platform") {
  await page.goto(`${mode === "partner" ? "/partner" : ""}/bookings?bookingId=${row.id}`);
  const dialog = page.getByRole("dialog"); await expect(dialog).toBeVisible(); await dialog.locator("[data-booking-activity-toggle]").click();
  const panel = dialog.locator("[data-booking-activity]"); await expect(panel.locator("[data-activity-id]").first()).toBeVisible(); return panel;
}

test("pending review shows changed details and changed extras only, then records actual applied history", async ({ page, browser }, info) => {
  const row = await fixture(page), context = await browser.newContext({ baseURL: "http://localhost:3007" }); let proposal;
  try { await login(context.request, partner); proposal = await data(await context.request.post(`/api/partner/bookings/submitted/${row.id}/amendments/apply`, { headers: origin, data: {
    version: row.version, reason: "Guests added family members and requested a larger equipment order.", fields: { adultCount: 4, childCount: 3, infantCount: 1, pickupHotelName: "Luxor Garden Hotel", roomNumber: "2842",
      leadGuestName: "Emma Wilson-Smith", selectedOptionQuantities: { [extras[2].id]: 3 }, passengers: [{ ordinal: 4, ageYears: 8 }, { ordinal: 5, ageYears: 7 }, { ordinal: 6, ageYears: 9 }] } } }));
  } finally { await context.close(); }
  const endpoint = `/api/platform/bookings/submitted/${row.id}/amendments/${proposal.id}/impact`;
  const impact = await data(await page.request.get(endpoint)); await page.goto(`/approvals?bookingId=${row.id}`);
  const panel = page.getByTestId("amendment-impact"); await expect(panel).toBeVisible();
  for (const key of ["product", "date", "departure", "start", "end", "timezone", "duration", "scheduledLanguages", "options", "consumedExtras"]) await expect(panel.getByTestId("impact-" + key)).toHaveCount(0);
  await expect(panel.getByTestId("impact-addon:" + extras[0].id)).toHaveCount(0);
  await expect(panel.getByTestId("impact-addon:" + extras[1].id)).toContainText("Lunch upgrade");
  await expect(panel.getByTestId("impact-addon:" + extras[2].id)).toContainText("Equipment rental");
  await expect(panel.getByTestId("impact-traveler:child:1:age")).toHaveCount(0);
  await expect(panel.getByTestId("impact-traveler:child:2:age")).toContainText("Child 2 · Age");
  await expect(panel.getByTestId("impact-traveler:child:2:age").locator("[data-change-after]")).toHaveText("7");
  await expect(panel.getByTestId("impact-adults").locator("[data-change-before]")).toHaveText("2");
  await expect(panel.getByTestId("impact-adults").locator("[data-change-after]")).toHaveText("4");
  const priceImpact = panel.getByText("Total Partner Price Impact", { exact: true }).locator("../..");
  await expect(priceImpact).toContainText(impact.before.price.finalUsdAmount + " USD");
  await expect(priceImpact).toContainText(impact.after.price.finalUsdAmount + " USD");
  await expect(panel).not.toContainText("Unchanged"); await expect(panel).not.toContainText("GLOBAL_BASE"); await expect(panel).not.toContainText("Calculated by the server");
  for (const width of [375, 1440]) { await page.setViewportSize({ width, height: 1000 }); await panel.scrollIntoViewIfNeeded(); expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`amendment-review-${width}.png`), fullPage: true }); }
  await page.getByRole("button", { name: "Confirm & Apply Changes", exact: true }).click();
  await expect.poll(async () => (await db.bookingAmendment.findUniqueOrThrow({ where: { id: proposal.id } })).status).toBe("APPLIED");
  const saved = await db.booking.findUniqueOrThrow({ where: { id: row.id }, include: { capacityReservation: true } });
  expect(saved.serviceStartsAt.getTime()).toBe(row.serviceStartsAt.getTime()); expect(saved.serviceEndsAt.getTime()).toBe(row.serviceEndsAt.getTime());
  expect(saved.capacityReservation.status).toBe("CONFIRMED"); expect(saved.capacityReservation.units).toBe(8); expect(saved.financialPostedAt).toBe(null);
  const history = await openHistory(page, saved), applied = history.locator('[data-activity-id^="AMENDMENT_DECISION:"]'); await expect(applied).toBeVisible();
  await expect(history.locator('[data-activity-id^="CORRECTION:"]')).toHaveCount(0);
  for (const summary of await applied.locator("summary").all()) await summary.click();
  await expect(applied).toContainText("Emma Wilson-Smith"); await expect(applied).toContainText("Luxor Garden Hotel"); await expect(applied).toContainText("3 × Equipment rental");
  await expect(history).toContainText("Amendment approved and applied"); await expect(history).toContainText("Requested values only");
  expect(await applied.textContent()).not.toMatch(/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/i);
});

test("history filters cover older pages with readable names, clear actors and safe Partner visibility", async ({ page, browser }, info) => {
  const row = await fixture(page), at = new Date(Date.now() - 10000);
  await db.bookingAdminCorrectionEvent.createMany({ data: Array.from({ length: 41 }, (_, index) => ({ bookingId: row.id, actorId: admin.id,
    reason: "PRIVATE_ADMIN_JUSTIFICATION " + index, createdAt: new Date(at.getTime() - index * 1000), before: { roomNumber: "284", selectedOptionQuantities: { [extras[2].id]: 2 }, leadGuestName: "Emma Wilson" },
    after: { roomNumber: "285", selectedOptionQuantities: { [extras[2].id]: 3 }, leadGuestName: "Emma Wilson", notes: "PRIVATE_INTERNAL_NOTE" } })) });
  const history = await openHistory(page, row); const bBtn = history.getByRole("button", { name: "Booking changes", exact: true }); if (await bBtn.count() > 0) await bBtn.click();
  await expect(history.locator("[data-activity-id]")).toHaveCount(30);
  const first = history.locator("[data-activity-id]").first(); await expect(first).toContainText("Maya Reviewer"); await expect(first).toContainText("Platform admin");
  await expect(first).toContainText("3 × Equipment rental"); await expect(first).not.toContainText("Lead traveler");
  const seen = await history.locator("[data-activity-id]").evaluateAll(nodes => nodes.map(node => node.dataset.activityId));
  await history.getByRole("button", { name: "Next", exact: true }).click(); await expect(history.locator("[data-activity-id]")).toHaveCount(11);
  seen.push(...await history.locator("[data-activity-id]").evaluateAll(nodes => nodes.map(node => node.dataset.activityId))); expect(new Set(seen).size).toBe(41);
  const fBtn = history.getByRole("button", { name: "Finance", exact: true }); if (await fBtn.count() > 0) await fBtn.click(); await expect(history).toContainText("Commercial terms accepted");
  if (await bBtn.count() > 0) await bBtn.click(); await expect(history.locator("[data-activity-id]")).toHaveCount(30);
  for (const width of [320, 1440]) { await page.setViewportSize({ width, height: 1000 }); await history.scrollIntoViewIfNeeded(); expect(await history.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    const audit = await new AxeBuilder({ page }).include("[data-booking-activity]").withTags(["wcag2a", "wcag2aa"]).analyze(); expect(audit.violations.filter(row => ["serious", "critical"].includes(row.impact))).toEqual([]);
    await page.screenshot({ path: info.outputPath(`booking-history-${width}.png`), fullPage: true }); }
  const context = await browser.newContext({ baseURL: "http://localhost:3007" });
  try { const partnerPage = await context.newPage(); await login(partnerPage.request, partner); const own = await openHistory(partnerPage, row, "partner");
    const ownBtn = own.getByRole("button", { name: "Booking changes", exact: true }); if (await ownBtn.count() > 0) await ownBtn.click(); await expect(own).toContainText("Equipment rental");
    await expect(own).not.toContainText("PRIVATE_INTERNAL_NOTE"); await expect(own).not.toContainText("PRIVATE_ADMIN_JUSTIFICATION");
  } finally { await context.close(); }
});
