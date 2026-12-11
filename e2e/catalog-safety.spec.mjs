import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { appendFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { createPrismaClient } from "../packages/database/dist/client.js";
import AxeBuilder from "@axe-core/playwright";
const db = createPrismaClient(process.env.TEST_DATABASE_URL), requestApi = createRequire(new URL("../apps/api/package.json", import.meta.url));
const { hashPassword } = await import(pathToFileURL(requestApi.resolve("better-auth/crypto")).href);
const evidence = process.env.REVIEW_EVIDENCE, password = "Fictional-farah-browser-password-2026!", origin = { origin: "http://localhost:3129" };
const observe = (name, data) => { appendFileSync(evidence + "/browser-findings.jsonl", JSON.stringify({ name, data }) + "\n"); console.log(JSON.stringify({ name, data })); };
async function expectSeparated(pager) {
 const overlaps=await pager.evaluate(element=>{const nodes=[...element.querySelectorAll('button,[role="combobox"]')].filter(e=>e.getClientRects().length);const boxes=nodes.map(e=>e.getBoundingClientRect());return boxes.flatMap((a,i)=>boxes.slice(i+1).filter(b=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1).map(()=>i));});
 expect(overlaps).toEqual([]);
}
let admin, viewer;
test.beforeAll(async () => {
  for (const [code, name, direction] of [["en", "English", "LTR"], ["ar", "Arabic", "RTL"]]) await db.platformLanguage.upsert({ where: { code }, update: { isEnabled: true }, create: { code, name, nativeName: name, direction, isEnabled: true } });
  const hash = await hashPassword(password), tag = randomUUID().replaceAll("-", "").toUpperCase();
  const category = await db.productCategory.create({ data: { code: "RB_" + tag, name: "Review browser category" } });
  const role = await db.accessRole.create({ data: { name: "Read only review " + tag, workspace: "PLATFORM", permissions: ["tours.view"], bookingScope: "ALL" } });
  for (const [name, applicationRole, accessRoleId] of [["Review admin", "PLATFORM_ADMIN", null], ["Review reader", "PLATFORM_STAFF", role.id]]) {
    const saved = await db.user.create({ data: { name, email: randomUUID() + "@example.invalid", role: applicationRole, emailVerified: true, preferredLanguageCode: "en", accessRoleId } });
    await db.account.create({ data: { userId: saved.id, accountId: saved.id, providerId: "credential", password: hash } });
    if (applicationRole === "PLATFORM_ADMIN") admin = saved; else viewer = saved;
  }
  await db.product.createMany({ data: Array.from({ length: 35 }, (_, index) => ({ code: "RB_" + tag + "_" + index, name: `Review tour ${index}`, categoryId: category.id, serviceLocation: "Cairo", bookingUnit: "PER_PERSON", status: "DRAFT" })) });
  await db.partnerCompany.createMany({ data: Array.from({ length: 75 }, (_, index) => ({ legalName: `Review agency ${tag} ${index}`, status: "ACTIVE" })) });
});
test.afterAll(() => db.$disconnect());
async function login(page, user) { const response = await page.request.post("http://localhost:4129/api/auth/sign-in/email", { headers: origin, data: { email: user.email, password } }); expect(response.ok()).toBeTruthy(); await page.request.put("/api/localization/preference", { headers: origin, data: { locale: "en" } }); }

test("tour catalogue, pagination, creation, mobile and RTL stay usable", async ({ page }) => {
  await login(page, admin); await page.goto("/products");
  const main = page.getByRole("main"), pager = main.getByRole("navigation", { name: "Pagination", exact: true });
  await expect(main.getByRole("button", { name: /Total Tours/ })).toBeVisible();
  await expect(pager.getByRole("button", { name: "Next", exact: true })).toBeEnabled();
  await pager.getByRole("button", { name: "Next", exact: true }).click();
  await expect(pager).toContainText("2");
  await pager.getByRole("button", { name: "First", exact: true }).click();
  await expect(main.getByText("Review tour 34", { exact: true })).toBeVisible();
  await page.screenshot({ path: evidence + "/catalogue-desktop.png", fullPage: true });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(pager).toBeVisible();
    const layout = await pager.evaluate(element => { const box = element.getBoundingClientRect(); return { width: box.width, controls: [...element.querySelectorAll('button,[role="combobox"]')].map(c => { const rect = c.getBoundingClientRect(); return { label: c.getAttribute("aria-label") ?? c.textContent.trim(), left: rect.left - box.left, right: rect.right - box.left }; }), pageOverflow: document.documentElement.scrollWidth - innerWidth }; });
    expect(layout.pageOverflow).toBeLessThanOrEqual(1); await expectSeparated(pager); observe("pager-" + width, layout); await page.screenshot({ path: evidence + `/catalogue-${width}.png`, fullPage: true });
  }
  const axe = await new AxeBuilder({ page }).include("main").withTags(["wcag2a", "wcag2aa"]).analyze(); observe("catalogue-a11y", axe.violations.map(v => ({ id: v.id, impact: v.impact, count: v.nodes.length, help: v.help, nodes: v.nodes.map(n => ({html:n.html,target:n.target})) })));
  expect(axe.violations.filter(v => ["critical", "serious"].includes(v.impact))).toEqual([]);
  await page.request.put("/api/localization/preference", { headers: origin, data: { locale: "ar" } }); await page.reload();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(main.getByText("Review tour 34", { exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  await expectSeparated(main.locator("nav[aria-label]").filter({ has: page.getByRole("combobox") }));
  await page.screenshot({ path: evidence + "/catalogue-arabic.png", fullPage: true });
});
test("read-only staff delete affordance is checked against API permission", async ({ page }) => {
  await login(page, viewer); await page.goto("/products");
  await expect(page.getByRole("main").getByText("Review tour 34", { exact: true })).toBeVisible();
  const row = page.getByRole("row").filter({ hasText: "Review tour 34" });
  await row.getByRole("button", { name: "Actions", exact: true }).click();
  const item = page.getByRole("menuitem", { name: "Delete tour", exact: true });
  await expect(item).toHaveCount(0);
  const target = await db.product.findFirstOrThrow({ where: { name: "Review tour 34" }, orderBy: { createdAt: "desc" } });
  const denied = await page.request.delete(`/api/platform/catalog/products/${target.id}`, { headers: origin });
  observe("read-only-delete-api", { status: denied.status(), retained: !!await db.product.findUnique({ where: { id: target.id } }) });
  expect(denied.status()).toBe(403);
  await page.screenshot({ path: evidence + "/read-only-actions.png", fullPage: true });
});
test("System Health can recover from a transient failure without reloading the page", async ({ page }) => {
  await login(page, admin); let reads = 0, unavailable = true;
  await page.route("**/api/platform/operations", route => { reads++; if (!unavailable) return route.continue(); return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "Review transient outage" }) }); });
  await page.goto("/settings?tab=system");
  await expect(page.getByRole("heading", { name: "System Health", exact: true })).toBeVisible();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Review transient outage");
  const retry = page.getByRole("button", { name: /Refresh|Retry|Try again/ });
  await expect(retry).toBeEnabled(); const previousReads=reads; unavailable=false; await retry.click(); await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0); await expect(page.getByText("Runtime status",{exact:true})).toBeVisible(); expect(reads).toBeGreaterThan(previousReads);
  await page.screenshot({ path: evidence + "/system-health-outage.png", fullPage: true });
});

test("narrow booking partner picker keeps pagination controls separate", async ({ page }) => {
  await login(page, admin); await page.setViewportSize({ width: 320, height: 844 }); await page.goto("/bookings");
  await page.getByRole("main").getByRole("button", { name: "New Reservation", exact: true }).first().click();
  const dialog = page.getByRole("dialog"), pager = dialog.getByRole("navigation", { name: "Option pages", exact: true });
  await expect(pager).toBeVisible();
  await expectSeparated(pager);
  observe("modal-pager-320", await pager.evaluate(element => { const box = element.getBoundingClientRect(); return { width: box.width, controls: [...element.querySelectorAll('button,[role="combobox"]')].map(c => { const rect = c.getBoundingClientRect(); return { label: c.getAttribute("aria-label") ?? c.textContent.trim(), left: rect.left - box.left, right: rect.right - box.left }; }) }; }));
  await page.screenshot({ path: evidence + "/booking-modal-pagination-320.png" });
});

test("new tour validation focuses the invalid field and creates a draft afterward", async ({ page }) => {
  await login(page, admin); await page.goto("/products"); await page.getByRole("button", { name: "New Product", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Create draft & continue", exact: true }).click();
  await expect(dialog.locator("#basics-name")).toBeFocused();
  await dialog.locator("#basics-name").fill("Review creation " + randomUUID());
  const saved = page.waitForResponse(response => response.url().endsWith("/api/platform/catalog/products") && response.request().method() === "POST");
  await dialog.getByRole("button", { name: "Create draft & continue", exact: true }).click();
  const result = await saved; observe("create-tour", { status: result.status() }); expect(result.status()).toBe(201);
});
