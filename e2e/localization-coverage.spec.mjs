import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { createPrismaClient } from "../packages/database/dist/client.js";
import { uiCatalog } from "../packages/localization/dist/catalog.js";
import { resetAuthRateLimits } from "./test-fixtures.mjs";

const database = createPrismaClient(process.env.TEST_DATABASE_URL);
const requireApi = createRequire(new URL("../apps/api/package.json", import.meta.url));
const { hashPassword } = await import(pathToFileURL(requireApi.resolve("better-auth/crypto")).href);
const password = "isolated-localization-password";
const origin = "http://localhost:3007";
const language = "fa";
const mark = "⟦";
const ids = { users: [], company: null, product: null, category: null, code: null };
let adminEmail, partnerEmail;
test.beforeEach(async () => { await resetAuthRateLimits(database); });
const textSources = uiCatalog.map((entry) => entry.source).filter((source) => /[a-z]/.test(source));
const neutral = ["Fourth Piramida", "Cairo", "Node.js", "PostgreSQL", "USD", "EUR", "GBP", "EGP", "API", "B2B", "JSON", "CSV", "ID", "UTC", "Africa/Cairo", "RTL", "LTR", "und", "Core"];

test.beforeAll(async () => {
  const hash = await hashPassword(password);
  const company = await database.partnerCompany.create({ data: { legalName: `Coverage company ${randomUUID()}`, status: "ACTIVE" } }); ids.company = company.id;
  for (const role of ["PLATFORM_ADMIN", "PARTNER_ADMIN"]) {
    const email = `${randomUUID()}@example.invalid`;
    const user = await database.user.create({ data: { name: "Coverage operator", email, role, emailVerified: true,
      partnerCompanyId: role === "PARTNER_ADMIN" ? company.id : null } }); ids.users.push(user.id);
    await database.account.create({ data: { providerId: "credential", accountId: user.id, userId: user.id, password: hash } });
    if (role === "PLATFORM_ADMIN") adminEmail = email; else partnerEmail = email;
  }
  const code = `COVERAGE_${randomUUID().replaceAll("-", "").toUpperCase()}`;
  ids.code = code;
  const category = await database.productCategory.create({ data: { code, name: "Coverage category" } }); ids.category = category.id;
  const source = await database.platformLanguage.findFirstOrThrow({ where: { isSource: true } });
  const product = await database.product.create({ data: { code, name: "Coverage tour", categoryId: category.id,
    serviceLocation: "Cairo", bookingUnit: "PER_GROUP", status: "PUBLISHED", partnerAccessMode: "PUBLIC", durationMinutes: 120, translations: { create: {
      locale: source.code, name: "Coverage tour", shortDescription: "Coverage short",
    } } } }); ids.product = product.id;
});

test.afterAll(async () => {
  if (ids.product) await database.product.delete({ where: { id: ids.product } });
  if (ids.category) await database.productCategory.delete({ where: { id: ids.category } });
  const source = await database.platformLanguage.findFirstOrThrow({ where: { isSource: true } });
  await database.user.updateMany({ where: { id: { in: ids.users } }, data: { preferredLanguageCode: source.code } });
  await database.platformLanguage.updateMany({ where: { code: language }, data: { isEnabled: false } });
  // Translation revision records intentionally remain in the isolated test schema.
  await database.$disconnect();
});

async function login(page, email) {
  await page.goto("/login");
  const form = page.locator("main:visible form:visible").last();
  await form.locator('input[type="email"]').fill(email);
  await form.locator('input[name="password"]').fill(password);
  await form.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}

async function untranslated(page) {
  return page.evaluate(({ sources, neutral }) => {
    const set = new Set(sources), ignored = new Set(neutral), found = new Set();
    const normalize = (value) => value.replace(/\s+/g, " ").trim();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const parent = node.parentElement;
      if (!parent || parent.closest('script,style,code,pre,textarea,[aria-hidden="true"],[data-localization-source]') || !parent.getClientRects().length) continue;
      const text = normalize(node.textContent ?? "");
      if (set.has(text) && !ignored.has(text)) found.add(text);
    }
    for (const element of document.querySelectorAll('[placeholder],[aria-label],[title],img[alt]')) {
      if (!element.getClientRects().length) continue;
      for (const attribute of ["placeholder", "aria-label", "title", "alt"]) {
        const value = normalize(element.getAttribute(attribute) ?? "");
        if (set.has(value) && !ignored.has(value)) found.add(`${attribute}: ${value}`);
      }
    }
    return [...found].sort();
  }, { sources: textSources, neutral });
}

test("a catalog larger than 10,000 messages exports, imports, and activates", async ({ page }) => {
  const templateLanguage = "zh-Hant-419";
  await login(page, adminEmail);
  const headers = { origin, "content-type": "application/json" };
  const path = `/api/platform/languages/${templateLanguage}`;
  const created = await page.request.post("/api/platform/languages", { headers, data: {
    code: templateLanguage, name: "Large template language", nativeName: "Large template language", direction: "LTR",
  } });
  expect(created.status()).toBe(201);
  const configure = await page.request.patch(path, { headers, data: { requireBusinessContent: false } });
  expect(configure.status()).toBe(200);

  const partial = await page.request.get(`${path}/template?missing=0&limit=25`);
  expect(partial.ok()).toBe(true);
  expect(partial.headers()["content-disposition"]).toContain("first-25-catalog");
  expect(Object.keys((await partial.json()).messages)).toHaveLength(25);
  const full = await page.request.get(`${path}/template?missing=0&all=1`);
  expect(full.ok()).toBe(true);
  expect(full.headers()["content-disposition"]).toContain("full-catalog");
  const template = await full.json();
  expect(Object.keys(template.messages).length).toBeGreaterThan(10000);
  const missing = await page.request.get(`${path}/template?missing=1&limit=10000`);
  expect(missing.ok()).toBe(true);
  expect(missing.headers()["content-disposition"]).toContain("all-missing");
  expect(Object.keys((await missing.json()).messages)).toHaveLength(Object.keys(template.messages).length);

  for (const item of Object.values(template.messages)) item.translation = `${mark}${item.source}⟧`;
  const imported = await page.request.post(`${path}/import`, { headers, data: template });
  expect(imported.ok(), await imported.text()).toBe(true);
  expect((await imported.json()).data.missing).toBe(0);
  const published = await page.request.patch(path, { headers, data: { isEnabled: true } });
  expect(published.status(), await published.text()).toBe(200);
});

test("complete imported language covers public, admin and partner pages, tabs and errors", async ({ page, browser }) => {
  test.setTimeout(240000);
  const errors = []; page.on("pageerror", (error) => errors.push(error.message));
  const inspectText = async (target, label) => {
    await expect.poll(async () => {
      try { return await untranslated(target); }
      catch (error) {
        if (!/Execution context was destroyed|Cannot find context/i.test(error.message)) throw error;
        return ["Waiting for navigation"];
      }
    }, { timeout: 10000, message: `Untranslated interface text on ${label}` }).toEqual([]);
  };
  await login(page, adminEmail);
  const headers = { origin, "content-type": "application/json" };
  const created = await page.request.post("/api/platform/languages", { headers, data: {
    code: language, name: "Coverage language", nativeName: "Coverage language", direction: "RTL",
  } }); expect(created.status()).toBe(201);
  const patch = (data) => page.request.patch(`/api/platform/languages/${language}`, { headers, data });
  expect((await patch({ isEnabled: true })).status()).toBe(409);
  const response = await page.request.get(`/api/platform/languages/${language}/template?missing=1&all=1`);
  expect(response.ok()).toBe(true);
  const template = await response.json();
  for (const item of Object.values(template.messages)) item.translation = `${mark}${item.source}⟧`;
  const imported = await page.request.post(`/api/platform/languages/${language}/import`, { headers, data: template });
  expect(imported.ok()).toBe(true);
  expect((await patch({ isEnabled: true })).status()).toBe(409);
  // Earlier suites preserve immutable financial fixtures. Complete this language
  // for all published products instead of assuming this fixture is the only one.
  const sourceLanguage = await database.platformLanguage.findFirstOrThrow({ where: { isSource: true } });
  const products = await database.product.findMany({ where: { status: "PUBLISHED" }, include: {
    category: true, translations: { where: { locale: sourceLanguage.code } },
  } });
  const marked = (value) => value?.trim() ? `${mark}${value}⟧` : null;
  for (const product of products) {
    const categoryName = marked(product.category.name);
    await database.productCategoryTranslation.upsert({ where: { categoryId_locale: {
      categoryId: product.categoryId, locale: language } },
      create: { categoryId: product.categoryId, locale: language, name: categoryName }, update: { name: categoryName } });
    const source = product.translations[0];
    const content = { name: marked(product.name), shortDescription: marked(source?.shortDescription ?? "Coverage short"),
      pickupInformation: marked(source?.pickupInformation),
      cancellationCopy: marked(source?.cancellationCopy),
      ...Object.fromEntries(["highlights", "included", "notIncluded"].map((key) =>
        [key, (source?.[key] ?? []).filter((value) => value.trim()).map(marked)])) };
    await database.productTranslation.upsert({ where: { productId_locale: { productId: product.id, locale: language } },
      create: { productId: product.id, locale: language, ...content }, update: content });
  }
  const published = await patch({ isEnabled: true });
  expect(published.status(), JSON.stringify(await published.json())).toBe(200);
  await page.context().addCookies([{ name: "fp_locale", value: language, url: origin }, { name: "fp_dir", value: "rtl", url: origin }]);
  await database.user.updateMany({ where: { id: { in: ids.users } }, data: { preferredLanguageCode: language } });
  const main = page.getByRole("main").last();
  const waitForWorkspace = async () => {
    await expect(main).toBeVisible();
    await expect(main).not.toContainText(`${mark}Loading page…⟧`);
  };
  const inspect = async (route) => {
    await page.goto(route); await waitForWorkspace();
    await expect(page.locator("html")).toHaveAttribute("lang", language);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await inspectText(page, route);
  };
  await page.setViewportSize({ width: 1440, height: 1000 });
  for (const route of ["/", "/approvals", "/bookings", "/products", "/partners", `/partners/${ids.company}`,
    "/partner-groups", "/booking-tags", "/readiness", "/pickups", "/finance", "/statements", "/disputes", "/reports", "/audit", "/notifications", "/search", "/security-setup", "/settings"]) await inspect(route);
  await inspect("/partner-groups");
  await page.getByRole("button", { name: `${mark}New group⟧`, exact: true }).click();
  await inspectText(page, "Partner group creation popup");
  await page.getByRole("dialog").getByRole("button", { name: `${mark}Cancel⟧`, exact: true }).click();
  await inspect("/settings");
  for (const label of ["Profile & Account", "Security & Password", "Finance & Rates", "Languages & Content", "Alert Preferences", "System Health"]) {
    await page.getByRole("tab", { name: `${mark}${label}⟧`, exact: false }).first().click();
    await waitForWorkspace(); await inspectText(page, `Settings tab ${label}`);
  }
  await inspect("/products");
  for (const label of ["Categories Taxonomy", "B2B Promotions", "Tour Products"]) {
    await page.getByRole("button", { name: `${mark}${label}⟧`, exact: true }).click();
    await waitForWorkspace(); await inspectText(page, `Products tab ${label}`);
  }
  await inspect(`/partners/${ids.company}`);
  for (const label of ["Profile & Commercial Terms", "Lifecycle & Governance"]) {
    await page.getByRole("button", { name: `${mark}${label}⟧`, exact: false }).first().click();
    await waitForWorkspace(); await inspectText(page, `Partner detail ${label}`);
  }
  await inspect(`/products?productId=${ids.product}`);
  const editor = page.getByRole("dialog");
  for (const [tab, type, sections] of [["Details & media", "button", ["Tour basics", "Story & descriptions", "Photos & gallery"]],
    ["Pricing & add-ons", "tab", ["Base & partner rates", "Custom options & choices", "Extra services (Add-ons)"]],
    ["Schedule & tour time slots", "tab", []],
    ["Policies & access", "tab", ["Age & cancellation", "Guides & languages", "Partner access", "Document requirements", "Booking tags"]],
    ["Review & publish", "tab", []]]) {
    await editor.getByRole("tab", { name: mark + tab + "⟧", exact: true }).click();
    for (const title of sections) {
      const section = editor.getByRole(type, { name: mark + title + "⟧", exact: type === "tab" });
      if (type === "tab" || await section.getAttribute("aria-expanded") !== "true") await section.click();
      await inspectText(page, "Product editor " + title);
    }
    await inspectText(page, "Product tab " + tab);
  }
  const context = await browser.newContext({ baseURL: origin, viewport: { width: 390, height: 844 } });
  const publicPage = await context.newPage();
  publicPage.on("pageerror", error => errors.push(error.message));
  await context.addCookies([{ name: "fp_locale", value: language, url: origin }, { name: "fp_dir", value: "rtl", url: origin }]);
  for (const width of [390, 1440]) {
    await publicPage.setViewportSize({ width, height: 844 });
    await publicPage.goto(`/explore/trips?query=${encodeURIComponent("Coverage tour")}`);
    await expect(publicPage.getByText("۲ h", { exact: false }).first()).toBeVisible();
  }
  await publicPage.setViewportSize({ width: 390, height: 844 });
  await publicPage.goto(`/explore/trips/${ids.code}`);
  await expect(publicPage.getByRole("heading", { name: `${mark}Coverage tour⟧`, exact: true }).first()).toBeVisible();
  for (const route of ["/login", "/register", "/forgot-password", "/reset-password", "/accept-invitation", "/access-denied", "/complete-profile", "/two-factor"]) {
    await publicPage.goto(route); await expect(publicPage.locator("html")).toHaveAttribute("lang", language);
    await inspectText(publicPage, `Public mobile page ${route}`);
  }
  await publicPage.goto("/login");
  await publicPage.route("**/api/auth/sign-in/email", (route) => route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ message: "Invalid email or password" }) }));
  const publicLogin = publicPage.locator("main:visible form:visible").last();
  await publicLogin.locator('input[type="email"]').fill("failure@example.invalid");
  await publicLogin.locator('input[name="password"]').fill("invalid-password");
  await publicLogin.locator('button[type="submit"]').click();
  await expect(publicPage.getByRole("alert").filter({ hasText: "Invalid email or password" })).toContainText(mark);
  await context.close();
  await page.context().clearCookies();
  await login(page, partnerEmail);
  await page.context().addCookies([{ name: "fp_locale", value: language, url: origin }, { name: "fp_dir", value: "rtl", url: origin }]);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const route of ["/partner", "/partner/products", "/partner/bookings", "/partner/finance", "/partner/statements",
    "/partner/disputes", "/partner/reports", "/partner/notifications", "/partner/search", "/partner/settings"]) await inspect(route);
  for (const label of ["Agency Profile", "Billing & Terms", "Account Security", "Dispatch Alerts", "Preferences & Time"]) {
    await page.getByRole("tab", { name: `${mark}${label}⟧`, exact: false }).first().click();
    await waitForWorkspace(); await inspectText(page, `Partner settings ${label}`);
  }
  expect(errors).toEqual([]);
});
