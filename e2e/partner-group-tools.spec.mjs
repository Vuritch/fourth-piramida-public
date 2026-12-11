import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { createPrismaClient } from "../packages/database/dist/client.js";
import { resetAuthRateLimits, selectOption } from "./test-fixtures.mjs";

const db = createPrismaClient(process.env.TEST_DATABASE_URL);
const requireApi = createRequire(new URL("../apps/api/package.json", import.meta.url));
const { hashPassword } = await import(pathToFileURL(requireApi.resolve("better-auth/crypto")).href);
const suffix = randomUUID().slice(0, 8), password = "groups-tool-review-password-2026";
const origin = "http://localhost:3007", headers = { origin };
let admin, partner, group, otherGroup, companies, tour, connectTour;
test.beforeAll(async () => {
  const language = await db.platformLanguage.findFirstOrThrow({ where: { isSource: true } });
  admin = await db.user.create({ data: { name: "Agency group administrator", email: `group-tools-${suffix}@example.invalid`, role: "PLATFORM_ADMIN", emailVerified: true, preferredLanguageCode: language.code } });
  companies = Array.from({ length: 526 }, (_, index) => ({ id: randomUUID(), legalName: index === 0 ? `=Agency, "Quoted" ${suffix}` : `Agency ${String(index).padStart(3, "0")} ${suffix}`, status: index % 2 ? "SUSPENDED" : "ACTIVE" }));
  await db.partnerCompany.createMany({ data: companies });
  partner = await db.user.create({ data: { name: "Group member", email: `group-member-${suffix}@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: companies[0].id, emailVerified: true, preferredLanguageCode: language.code } });
  const hash = await hashPassword(password);
  await db.account.createMany({ data: [admin, partner].map(user => ({ userId: user.id, accountId: user.id, providerId: "credential", password: hash })) });
  group = await db.partnerGroup.create({ data: { name: `Polish agencies ${suffix}`, description: "Agencies with shared access to selected experiences." } });
  otherGroup = await db.partnerGroup.create({ data: { name: `Seasonal exclusions ${suffix}` } });
  await db.partnerGroupMembership.createMany({ data: companies.map(company => ({ groupId: group.id, partnerCompanyId: company.id })) });
  await db.partnerGroupMembership.create({ data: { groupId: otherGroup.id, partnerCompanyId: companies[0].id } });
  const category = await db.productCategory.create({ data: { name: `Group tours ${suffix}`, code: `GROUP_${suffix}`.toUpperCase() } });
  const product = { categoryId: category.id, serviceLocation: "Cairo", bookingUnit: "PER_PERSON", status: "PUBLISHED", partnerAccessMode: "RESTRICTED", durationMinutes: 90 };
  tour = await db.product.create({ data: { ...product, name: `Group access tour ${suffix}`, code: `GROUP_TOUR_${suffix}`.toUpperCase() } });
  connectTour = await db.product.create({ data: { ...product, name: `Group connect tour ${suffix}`, code: `GROUP_CONNECT_${suffix}`.toUpperCase(), partnerAccessMode: "PUBLIC" } });
  await db.productAccessRule.createMany({ data: [
    { productId: tour.id, target: "GROUP", groupId: group.id, effect: "ALLOW", startDate: new Date("2028-01-10"), endDate: new Date("2028-01-20") },
    { productId: tour.id, target: "GROUP", groupId: otherGroup.id, effect: "DENY", startDate: new Date("2028-01-15"), endDate: new Date("2028-01-15") },
  ] });
  await db.administrativeAuditEvent.createMany({ data: Array.from({ length: 28 }, (_, index) => ({ actorId: admin.id, category: "PARTNER", entityType: "PARTNER_GROUP", entityId: group.id, action: "GROUP_UPDATED", detail: JSON.stringify({ reason: `Reviewed agency segment ${index}`, before: { isArchived: false }, after: { isArchived: false } }), createdAt: new Date(Date.now() - (index + 1) * 1000) })) });
});
test.beforeEach(async () => { await resetAuthRateLimits(db); });
test.afterAll(async () => { await db.$disconnect(); });
async function login(page, user = admin, path = "/partner-groups") {
  await page.goto("/login"); await page.getByLabel("Email address", { exact: false }).fill(user.email); await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in to Workspace", exact: true }).click(); await expect(page).not.toHaveURL(/\/login/); await page.goto(path);
}
async function focusGroup(page) {
  await page.getByLabel("Search groups", { exact: true }).fill(group.name);
  await expect(page.getByRole("region", { name: "Selected group", exact: true }).getByRole("heading", { name: group.name, exact: true })).toBeVisible();
}
async function menu(page, label) { await page.getByRole("button", { name: "Group actions", exact: true }).click(); await page.getByRole("menuitem", { name: label, exact: true }).click(); }
async function accessible(page) {
  const result = await new AxeBuilder({ page }).include("main").withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(result.violations.filter(item => ["critical", "serious"].includes(item.impact))).toEqual([]);
}

test("group tools use bounded member pages, export all matches, copy safely and record activity", async ({ page }) => {
  test.setTimeout(150000); const errors = []; page.on("pageerror", error => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1100 }); await login(page); await focusGroup(page);
  const url = `/api/platform/partner-groups/${group.id}`;
  expect((await (await page.request.get(`/api/platform/partner-groups?paged=1&search=missing-${suffix}&selectedId=${group.id}`)).json()).data.selected.id).toBe(group.id);
  expect((await (await page.request.get(`${url}/members?paged=1&search=missing-${suffix}&selectedId=${companies[520].id}`)).json()).data.selected.id).toBe(companies[520].id);
  let data = (await (await page.request.get(`${url}/members?paged=1&limit=25`)).json()).data;
  expect(data.items).toHaveLength(25); expect(data.total).toBe(526); expect(data.nextCursor).toBeTruthy();
  const next = (await (await page.request.get(`${url}/members?paged=1&limit=25&cursor=${data.nextCursor}`)).json()).data;
  expect(next.items).toHaveLength(25); expect(next.items.some(item => data.items.some(first => item.id === first.id))).toBe(false);
  await selectOption(page.getByRole("combobox", { name: "Member status", exact: true }), "ACTIVE");
  await expect(page.getByRole("navigation", { name: "Member pages" }).getByRole("status")).toContainText("of 263");
  await expect(page.getByRole("region", { name: "Selected group" }).getByText("526 members · 1 linked tours", { exact: true })).toBeVisible();
  const csvResponse = await page.request.get(`${url}/members/export?status=ACTIVE&limit=12`);
  expect(csvResponse.headers()["content-type"]).toContain("text/csv");
  const csv = await csvResponse.text(); expect(csv.trim().split("\r\n")).toHaveLength(264);
  expect(csv).toContain(`"'=Agency, ""Quoted"" ${suffix}"`); expect(csv).not.toContain("SUSPENDED");
  const allCsv = await (await page.request.get(`${url}/members/export?limit=12`)).text(); expect(allCsv.trim().split("\r\n")).toHaveLength(527);
  const downloadPromise = page.waitForEvent("download"); await menu(page, "Export filtered members");
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe(`partner-group-${group.id}-members.csv`);
  expect(readFileSync(await download.path(), "utf8").trim().split("\r\n")).toHaveLength(264);
  await menu(page, "Copy group"); const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Group name", { exact: true }).fill(`Group copy ${suffix}`); await dialog.getByLabel("Change reason", { exact: true }).fill("Create a new agency segment from current members");
  await dialog.getByRole("button", { name: "Create copy", exact: true }).click(); await expect(dialog).toBeHidden();
  const copied = await db.partnerGroup.findFirstOrThrow({ where: { name: `Group copy ${suffix}` } });
  expect(await db.partnerGroupMembership.count({ where: { groupId: copied.id } })).toBe(526); expect(await db.productAccessRule.count({ where: { groupId: copied.id } })).toBe(0);
  await expect(page.getByRole("region", { name: "Selected group" }).getByText("526 members · 0 linked tours", { exact: true })).toBeVisible();
  const operationId = randomUUID(), payload = { operationId, name: `Empty copy ${suffix}`, description: null, copyMembers: false, reason: "Start another segment without copied membership" };
  for (let i = 0; i < 2; i++) expect((await page.request.post(`${url}/duplicate`, { headers, data: payload })).status()).toBe(201);
  expect(await db.partnerGroupMembership.count({ where: { groupId: operationId } })).toBe(0);
  expect(await db.administrativeAuditEvent.count({ where: { entityId: operationId, action: "GROUP_COPIED" } })).toBe(1);
  expect((await page.request.post(`${url}/duplicate`, { headers, data: { ...payload, name: "Changed retry" } })).status()).toBe(409);
  expect((await page.request.post(`${url}/duplicate`, { headers, data: { ...payload, operationId: randomUUID(), name: payload.name.toUpperCase() } })).status()).toBe(409);
  await focusGroup(page); await page.getByRole("tab", { name: "Activity", exact: true }).click();
  await expect(page.getByText("Members exported", { exact: true }).first()).toBeVisible(); await expect(page.getByText(admin.name, { exact: true }).first()).toBeVisible();
  await page.getByRole("navigation", { name: "Activity pages" }).getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Activity pages" }).getByRole("status")).toContainText("26–31 of 31");
  await accessible(page); await page.getByRole("tab", { name: "Members", exact: true }).click();
  await page.getByRole("button", { name: "Dismiss message", exact: true }).click(); await selectOption(page.getByRole("combobox", { name: "Member status", exact: true }), "ALL");
  await page.screenshot({ path: ".local/partner-groups-enhanced-desktop.png", animations: "disabled" });
  expect(errors).toEqual([]);
});

test("access preview explains date boundaries and exclusions from another group", async ({ page }) => {
  await login(page); await focusGroup(page);
  const url = `/api/platform/partner-groups/${group.id}/access-preview?productId=${tour.id}&partnerCompanyId=${companies[0].id}`;
  for (const [date, allowed, reason] of [["2028-01-09", false, "NO_ALLOW"], ["2028-01-10", true, "ALLOW_RULE"], ["2028-01-15", false, "EXCLUSION"], ["2028-01-20", true, "ALLOW_RULE"], ["2028-01-21", false, "NO_ALLOW"]]) {
    const response = await page.request.get(`${url}&serviceDate=${date}`); expect(response.ok(), await response.text()).toBe(true);
    expect((await response.json()).data).toMatchObject({ allowed, reason });
  }
  expect((await page.request.get(url + "&serviceDate=2028-02-31")).status()).toBe(400);
  expect((await page.request.get(url.replace(companies[0].id, randomUUID()) + "&serviceDate=2028-01-15")).status()).toBe(404);
  await page.getByRole("tab", { name: "Linked tours", exact: true }).click(); await expect(page.getByRole("heading", { name: tour.name, exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Check access", exact: true }).click(); const dialog = page.getByRole("dialog");
  await selectOption(dialog.getByRole("combobox", { name: "Partner", exact: true }), companies[0].id);
  const dateField = dialog.getByRole("textbox", { name: "Service date", exact: true });
  await dateField.fill("2028-01-15"); await dateField.press("Tab");
  await dialog.getByRole("button", { name: "Check access", exact: true }).click(); await expect(dialog.getByRole("heading", { name: "Access blocked", exact: true })).toBeVisible();
  await dialog.getByText("Matching rules", { exact: true }).click(); await expect(dialog.getByText(new RegExp(otherGroup.name))).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await db.partnerGroup.update({ where: { id: otherGroup.id }, data: { isArchived: true } });
  expect((await (await page.request.get(`${url}&serviceDate=2028-01-15`)).json()).data.allowed).toBe(true);
  await db.partnerGroup.update({ where: { id: otherGroup.id }, data: { isArchived: false } });
});

test("connect tour opens partner access with group selected, then saves a reviewed rule", async ({ page }) => {
  await login(page); await focusGroup(page); await menu(page, "Connect a tour"); let dialog = page.getByRole("dialog");
  await selectOption(dialog.getByRole("combobox", { name: "Tour", exact: true }), connectTour.id);
  await dialog.getByRole("link", { name: "Open tour access", exact: true }).click(); dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("tab", { name: "Operations", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(dialog.getByRole("checkbox", { name: group.name, exact: true })).toBeChecked();
  expect(await db.productAccessRule.count({ where: { productId: connectTour.id } })).toBe(0);
  await dialog.getByRole("radio", { name: /^Only selected groups and partners/ }).check();
  await dialog.getByRole("button", { name: "Add rule", exact: true }).last().click();
  await dialog.getByRole("textbox", { name: "Reason for access change", exact: true }).fill("Make this tour available to the Polish agency group");
  await dialog.getByRole("button", { name: "Save changes", exact: true }).click(); await expect(dialog.getByText("Tour access saved.", { exact: true })).toBeVisible();
  expect(await db.productAccessRule.count({ where: { productId: connectTour.id, groupId: group.id, effect: "ALLOW" } })).toBe(1);
  await page.goto("/partner-groups"); await focusGroup(page); await menu(page, "Connect a tour"); await page.getByRole("dialog").getByRole("link", { name: "Create tour", exact: true }).click();
  dialog = page.getByRole("dialog"); await expect(dialog.getByRole("tab", { name: "Details", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(dialog.getByRole("tab", { name: "Operations", exact: true })).toBeDisabled();
  await dialog.getByLabel("Tour name *", { exact: true }).fill(`Group new tour ${suffix}`);
  await dialog.getByRole("button", { name: "Create draft", exact: true }).click();
  await expect(dialog.getByRole("tab", { name: "Operations", exact: true })).toBeEnabled();
  await dialog.getByRole("tab", { name: "Operations", exact: true }).click();
  await dialog.getByRole("button", { name: "Partner access", exact: true }).click();
  await expect(dialog.getByRole("checkbox", { name: group.name, exact: true })).toBeChecked();
  const created = await db.product.findFirstOrThrow({ where: { name: `Group new tour ${suffix}` } });
  expect(await db.productAccessRule.count({ where: { productId: created.id } })).toBe(0);
});

test("empty search recovers, group tabs fit mobile and partner accounts cannot manage groups", async ({ page, browser }) => {
  await login(page); await focusGroup(page);
  await page.getByRole("textbox", { name: "Search groups", exact: true }).fill(`No group ${randomUUID()}`); await expect(page.getByText("No groups match these filters.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Clear filters", exact: true }).click(); await focusGroup(page);
  await page.setViewportSize({ width: 390, height: 844 }); await page.evaluate(() => { document.documentElement.dir = "rtl"; document.documentElement.classList.add("dark"); });
  for (const name of ["Members", "Linked tours", "Activity"]) { await page.getByRole("tab", { name, exact: true }).click(); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); await accessible(page); }
  await page.getByRole("tab", { name: "Linked tours", exact: true }).click(); await expect(page.getByRole("heading", { name: tour.name, exact: true })).toBeVisible(); await page.screenshot({ path: ".local/partner-groups-enhanced-mobile.png", animations: "disabled", fullPage: true });
  const context = await browser.newContext(); const memberPage = await context.newPage(); await login(memberPage, partner, "/partner/products");
  for (const resource of ["tours", "activity", "members/export", `access-preview?productId=${tour.id}&partnerCompanyId=${companies[0].id}&serviceDate=2028-01-10`]) expect((await memberPage.request.get(`/api/platform/partner-groups/${group.id}/${resource}`)).status()).toBe(403);
  expect((await memberPage.request.post(`/api/platform/partner-groups/${group.id}/duplicate`, { headers, data: { operationId: randomUUID(), name: "Unauthorized copy", description: null, copyMembers: true, reason: "Forbidden copy of platform agency segment" } })).status()).toBe(403);
  await context.close();
});
