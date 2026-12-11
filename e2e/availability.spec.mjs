import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { createPrismaClient } from "../packages/database/dist/client.js";
import { selectOption, resetAuthRateLimits } from "./test-fixtures.mjs";

const database = createPrismaClient(process.env.TEST_DATABASE_URL);
const apiRequire = createRequire(new URL("../apps/api/package.json", import.meta.url));
const { hashPassword } = await import(pathToFileURL(apiRequire.resolve("better-auth/crypto")).href);
const password = "isolated-availability-test-password";

test("admin manages live extra days and partners see seat counts in a tour time slot dropdown", async ({ page, browser }) => {
  await resetAuthRateLimits(database);
  const code = `SEATS_${randomUUID().replaceAll("-", "").toUpperCase()}`;
  const hash = await hashPassword(password);
  const company = await database.partnerCompany.create({ data: { legalName: code, status: "ACTIVE" } });
  const users = [];
  const category = await database.productCategory.create({ data: { code, name: "Availability browser category" } });
  const source = await database.platformLanguage.findFirstOrThrow({ where: { isSource: true } });
  const product = await database.product.create({ data: { code, name: "Availability browser tour", categoryId: category.id,
    serviceLocation: "Cairo", bookingUnit: "PER_PERSON", status: "DRAFT",
    translations: { create: { locale: source.code, name: "Availability browser tour" } } } });
  const partnerContext = await browser.newContext();
  try {
    for (const role of ["PLATFORM_ADMIN", "PARTNER_ADMIN"]) {
      const user = await database.user.create({ data: { name: "Availability browser user", email: `${role}-${code}@example.invalid`.toLowerCase(),
        role, partnerCompanyId: role === "PARTNER_ADMIN" ? company.id : null, emailVerified: true, preferredLanguageCode: source.code } });
      users.push(user);
      await database.account.create({ data: { accountId: user.id, userId: user.id, providerId: "credential", password: hash } });
    }
    await database.productAvailabilityPolicy.create({ data: { productId: product.id, serviceMode: "SCHEDULED", capacityMode: "UNLIMITED" } });
    const startDate = new Date(Date.now() - 86400000);
    const endDate = new Date(Date.now() + 365 * 86400000);
    await database.productOperatingSeason.create({ data: { productId: product.id, startDate, endDate, weekdays: [1] } });
    await database.productDepartureRule.create({ data: { productId: product.id, startDate, endDate, weekdays: [1], localTime: "09:00" } });
    const extraDate = new Date(Date.now() + 20 * 86400000);
    while (extraDate.getUTCDay() !== 5) extraDate.setUTCDate(extraDate.getUTCDate() + 1);
    const date = extraDate.toISOString().slice(0, 10);
    const overrideKey = { productId_serviceDate: { productId: product.id, serviceDate: new Date(date) } };
    async function login(target, email) {
      await target.goto("/login");
      await target.getByLabel("Email address", { exact: false }).fill(email);
      await target.getByLabel("Password", { exact: true }).fill(password);
      await target.getByRole("button", { name: "Sign in to Workspace", exact: true }).click();
      await expect(target).not.toHaveURL(/\/login$/);
    }
    await login(page, users[0].email);
    await page.goto(`/products?productId=${product.id}`);
    await page.getByLabel("Duration (hours) *", { exact: true }).fill("2.5");
    await page.locator("#basics-cutoff").fill("1.25");
    await page.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("Tour details saved.");
    const hoursProduct = await database.product.findUniqueOrThrow({ where: { id: product.id } });
    expect(hoursProduct.durationMinutes).toBe(150);
    expect(hoursProduct.bookingCutoffMinutes).toBe(75);
    await database.product.update({ where: { id: product.id }, data: { status: "PUBLISHED" } });
    await page.goto(`/products?productId=${product.id}`);
    await page.getByRole("tab", { name: "Schedule & tour time slots", exact: true }).click();
    await page.getByRole("tab", { name: "Calendar & Date Overrides", exact: true }).click();
    if (date.slice(0, 7) !== new Date().toISOString().slice(0, 7)) {
      await page.getByRole("button", { name: "Next month", exact: true }).click();
    }
    const calendarDay = page.getByRole("button", { name: new RegExp(`^${date}:`) });
    await calendarDay.click();
    const manageDate = page.getByRole("dialog", { name: new RegExp(`^Manage Date: ${date}`) });
    await expect(manageDate).toBeVisible();
    await page.getByLabel("Extra tour time slot", { exact: false }).fill("12:00");
    await page.getByLabel("Day capacity limit (leave blank for unlimited)", { exact: true }).fill("7");
    await page.getByLabel("Availability change reason", { exact: false }).fill("Extra Friday with seven seats");
    await page.getByRole("button", { name: "Apply date change", exact: true }).click();
    await expect.poll(async () => (await database.productDateOverride.findUnique({ where: overrideKey }))?.capacityLimit).toBe(7);
    await expect(manageDate).toBeHidden();
    expect((await database.product.findUniqueOrThrow({ where: { id: product.id } })).status).toBe("PUBLISHED");
    await page.screenshot({ path: ".local/availability-admin.png", fullPage: false });
    await page.setViewportSize({ width: 393, height: 852 });
    await calendarDay.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: ".local/availability-admin-mobile.png", fullPage: false });
    const partnerPage = await partnerContext.newPage();
    await login(partnerPage, users[1].email);
    await partnerPage.goto("/partner/bookings");
    await partnerPage.getByRole("button", { name: /New Reservation|New Booking/i }).first().click();
    await expect(partnerPage).toHaveURL(/\/partner\/products$/);
    await partnerPage.getByRole("textbox", { name: "Search tours", exact: true }).fill(product.name);
    await partnerPage.locator('[data-slot="card"]').filter({ has: partnerPage.getByRole("heading", { name: product.name, exact: true }) })
      .getByRole("button", { name: "Book Experience", exact: true }).click();
    await expect(partnerPage.getByPlaceholder("Filter products…", { exact: true })).toHaveCount(0);

    await partnerPage.getByLabel("Tour date *", { exact: true }).fill(date);
    await expect(partnerPage.getByRole("region", { name: /Date & travelers/ })).toContainText(/Available\s*\(7 left\)/);
    const departures = partnerPage.getByLabel("Tour Time Slot *", { exact: true });
    await expect(departures).toHaveAttribute("role", "combobox");
    await departures.click();
    const slot = partnerPage.getByRole("option", { name: /12:00/ });
    await expect(slot).toContainText("(7 left)");
    await slot.click();
    await partnerPage.screenshot({ path: ".local/availability-partner.png", fullPage: false });
    await partnerPage.setViewportSize({ width: 393, height: 852 });
    await expect(departures).toBeVisible();
    expect(await partnerPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await partnerPage.screenshot({ path: ".local/availability-partner-mobile.png", fullPage: false });
    await calendarDay.click();
    await selectOption(manageDate.getByRole("combobox", { name: "Booking availability", exact: true }), "BLOCKED");
    await page.getByLabel("Availability change reason", { exact: false }).fill("Close the entire Friday");
    await page.getByRole("button", { name: "Apply date change", exact: true }).click();
    await expect.poll(async () => (await database.productDateOverride.findUnique({ where: overrideKey }))?.state).toBe("BLOCKED");
    const closedResponse = await partnerContext.request.get(`/api/partner/bookings/products/${product.id}/window?date=${date}`);
    expect(closedResponse.ok()).toBe(true);
    const closed = (await closedResponse.json()).data;
    expect(closed.capacityState).toBe("CLOSED");
    expect(closed.departures).toEqual([]);
    expect("held" in closed).toBe(false);
    expect("confirmed" in closed).toBe(false);
    expect(await database.administrativeAuditEvent.count({ where: { entityId: product.id, action: "AVAILABILITY_UPDATED", actorId: users[0].id } })).toBe(2);
  } finally {
    await partnerContext.close();
    // Both fixture accounts are workspace owners. The owned schema cleans up these records.
    await database.$disconnect();
  }
});
