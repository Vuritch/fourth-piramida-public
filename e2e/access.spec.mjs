import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { createPrismaClient } from "../packages/database/dist/client.js";
import { resetAuthRateLimits } from "./test-fixtures.mjs";

const databaseUrl = process.env.TEST_DATABASE_URL;
if (!/^fp_test_[a-z0-9_]+$/.test(new URL(databaseUrl).searchParams.get("schema") ?? "")) throw new Error("An isolated browser schema is required.");
const db = createPrismaClient(databaseUrl), requireApi = createRequire(new URL("../apps/api/package.json", import.meta.url));
const { hashPassword } = await import(pathToFileURL(requireApi.resolve("better-auth/crypto")).href);
const password = "Fictional-access-browser-password-2026!";
let company, admin, owner;
test.describe.configure({ mode: "serial" });
test.beforeAll(async () => {
  await db.platformLanguage.upsert({ where: { code: "en" }, update: { isEnabled: true }, create: { code: "en", name: "English", nativeName: "English", direction: "LTR", isEnabled: true } });
  company = await db.partnerCompany.create({ data: { legalName: "Fictional Access Browser Agency", status: "ACTIVE" } });
  const hashed = await hashPassword(password);
  async function createOwner(role, partnerCompanyId) {
    const user = await db.user.create({ data: { name: "Fictional access owner", email: `owner-${randomUUID()}@example.invalid`, emailVerified: true, preferredLanguageCode: "en", role, partnerCompanyId } });
    await db.account.create({ data: { userId: user.id, accountId: user.id, providerId: "credential", password: hashed } }); return user;
  }
  admin = await createOwner("PLATFORM_ADMIN", null); owner = await createOwner("PARTNER_ADMIN", company.id);
});
test.beforeEach(async ({ page }) => { page.setDefaultTimeout(10000); await resetAuthRateLimits(db); });
test.afterAll(async () => db.$disconnect());
async function login(page, user, suppliedPassword = password) {
  await page.goto("/login"); await page.getByLabel("Email address", { exact: false }).fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(suppliedPassword); await page.getByRole("button", { name: "Sign in to Workspace", exact: true }).click();
  await expect(page).not.toHaveURL(/\/login$/);
}
async function choose(page, label, option) {
  await page.getByRole("combobox", { name: label, exact: true }).click(); await page.getByRole("option", { name: option, exact: true }).click();
}
test("Partner owner creates staff through the real proxy, previews impact, and staff complete setup", async ({ page, browser }) => {
  await login(page, owner); await page.goto("/partner/team");
  await page.getByRole("button", { name: "Add user", exact: true }).click(); const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Booking User", exact: true }).click();
  const email = `staff-${randomUUID()}@example.invalid`;
  await dialog.getByLabel("Full name", { exact: true }).fill("Fictional booking teammate");
  await dialog.getByLabel("Email address", { exact: true }).fill(email);
  await dialog.getByText("Temporary password", { exact: true }).click();
  await dialog.getByLabel("Temporary password", { exact: true }).fill(password);
  await dialog.getByLabel("Access expires", { exact: true }).fill("2099-12-01T10:15");
  await dialog.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Account created." })).toBeVisible();
  const staff = await db.user.findUniqueOrThrow({ where: { email } }); expect(staff.role).toBe("PARTNER_STAFF"); expect(staff.partnerCompanyId).toBe(company.id); expect(staff.mustChangePassword).toBe(true);
  await page.getByRole("tab", { name: "Roles", exact: true }).click();
  await page.getByRole("button", { name: "More actions for Booking User", exact: true }).click();
  await page.getByRole("menuitem", { name: "Preview access", exact: true }).click(); await expect(page.getByRole("dialog").getByRole("checkbox").first()).toBeDisabled();
  await page.getByRole("dialog").getByRole("button", { name: "Close preview", exact: true }).click();
  await page.getByRole("row").filter({ hasText: "Booking User" }).getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("dialog").getByText("Assigned bookings only", { exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Review changes", exact: true }).click(); await expect(page.getByRole("heading", { name: "Review role changes", exact: true })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Save role", exact: true }).click();
  await expect(page.getByText("Role saved. Affected staff will sign in again with their updated access.", { exact: true })).toBeVisible();
  await db.user.update({ where: { id: staff.id }, data: { emailVerified: true } });
  const context = await browser.newContext(), staffPage = await context.newPage(); staffPage.setDefaultTimeout(10000);
  try {
    await login(staffPage, staff); await expect(staffPage).toHaveURL(/\/account-setup/);
    await expect(staffPage.getByRole("heading", { name: "Set your own password" })).toBeVisible();
    expect((await staffPage.request.get("/api/partner/users")).status()).toBe(403);
    await staffPage.getByLabel("Temporary password", { exact: true }).fill(password);
    await staffPage.getByLabel("New password", { exact: true }).fill(password + "Changed!");
    await staffPage.getByLabel("Confirm new password", { exact: true }).fill(password + "Changed!");
    await staffPage.getByRole("button", { name: "Save password", exact: true }).click();
    await expect(staffPage.getByRole("status")).toContainText("Your password was changed.");
    await login(staffPage, staff, password + "Changed!"); await staffPage.goto("/partner/bookings");
    expect((await staffPage.request.get("/api/partner/bookings/drafts")).status()).toBe(200);
    expect((await staffPage.request.get("/api/partner/wallet/accounts/self")).status()).toBe(403);
    await expect(staffPage.getByRole("link", { name: "Users & Roles", exact: true })).toHaveCount(0);
  } finally { await context.close(); }
});
test("Platform owner selects an existing partner and creates a role in that company's workspace", async ({ page }) => {
  const companiesBefore = await db.partnerCompany.count();
  await login(page, admin); await page.goto("/team");
  await page.getByRole("button", { name: "Manage workspace", exact: true }).click();
  await Promise.all([
    page.waitForResponse(response => { const url = new URL(response.url()); return url.pathname === "/api/platform/roles" && url.searchParams.get("partnerCompanyId") === company.id; }),
    page.getByRole("dialog").getByRole("button").filter({ hasText: company.legalName }).click(),
  ]);
  await expect(page.getByRole("button", { name: "Manage workspace", exact: true })).toContainText(company.legalName);
  await page.getByRole("button", { name: "Add user", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Tours User", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Add staff account" })).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("combobox", { name: "Role", exact: true })).toContainText("Tours User");
  const role = await db.accessRole.findFirstOrThrow({ where: { name: "Tours User", partnerCompanyId: company.id } });
  expect(role.workspace).toBe("PARTNER"); expect(role.permissions).toEqual(["overview.view", "tours.view"]);
  expect(await db.partnerCompany.count()).toBe(companiesBefore);
});
