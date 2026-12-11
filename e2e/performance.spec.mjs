import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { createPrismaClient } from "../packages/database/dist/client.js";
import { readFile } from "node:fs/promises";

const db = createPrismaClient(process.env.TEST_DATABASE_URL);
const requireApi = createRequire(new URL("../apps/api/package.json", import.meta.url));
const { hashPassword } = await import(pathToFileURL(requireApi.resolve("better-auth/crypto")).href);
const evidence = process.env.CHAT_TEST_EVIDENCE;
test.afterAll(() => db.$disconnect());
test.beforeEach(async () => {
  if (!/^fp_test_chat_browser_/.test(new URL(process.env.TEST_DATABASE_URL).searchParams.get("schema") ?? "")) throw new Error("Owned browser fixture required");
  await db.authRateLimit.deleteMany({});
});

test("minimized chat and closed Wallet avoid repeated inbox/history reads while idle", async ({ browser }) => {
  const password = "Fictional-idle-password-2026!", actor = await db.user.create({ data: { name: "Idle performance owner", email: `${randomUUID()}@example.invalid`, role: "PLATFORM_ADMIN", emailVerified: true, preferredLanguageCode: "en" } });
  await db.account.create({ data: { userId: actor.id, accountId: actor.id, providerId: "credential", password: await hashPassword(password) } });
  const context = await browser.newContext(), page = await context.newPage();
  try {
    const login = await context.request.post("http://localhost:4113/api/auth/sign-in/email", { headers: { origin: "http://localhost:3113" }, data: { email: actor.email, password } }); expect(login.ok()).toBeTruthy();
    await page.goto("/notifications"); await page.bringToFront();
    await expect(page.locator('button[aria-haspopup="dialog"][aria-label="Chat"]')).toBeVisible();
    await page.waitForTimeout(2000);
    const requests = [];
    page.on("request", request => { const path = new URL(request.url()).pathname; if (/\/api\/.*(?:chat\/|wallet\/)/.test(path)) requests.push({ method: request.method(), path }); });
    await page.waitForTimeout(35000);
    const inbox = requests.filter(request => request.method === "GET" && request.path.includes("/chat/conversations"));
    const wallet = requests.filter(request => request.method === "GET" && request.path.includes("/wallet/"));
    expect(inbox).toHaveLength(0); expect(wallet.length).toBeLessThanOrEqual(2);
    console.log(JSON.stringify({ finding: "F3", idleSeconds: 35, chatInboxOrHistoryReads: inbox.length, walletReads: wallet.length, chatAndWalletRequests: requests.length }));
  } finally { await context.close(); }
});

test("public catalog renders one page from 1,000 tours, searches the full catalog and lazily opens details", async ({ browser }) => {
  const category = await db.productCategory.create({ data: { code: "PERF_" + randomUUID().replaceAll("-", "").toUpperCase(), name: "Performance tours" } });
  const products = Array.from({ length: 1000 }, (_, i) => ({ id: randomUUID(), code: `PERF-${i}`, name: `Perf tour ${String(i).padStart(4, "0")}`,
    categoryId: category.id, serviceLocation: i === 999 ? "Aswan" : i === 998 ? "Luxor" : "Cairo", bookingUnit: "PER_PERSON", status: "PUBLISHED",
    guestLanguageCodes: i === 999 ? ["en", "ar", "de", "pl"] : i === 998 ? [] : ["en"], guideLanguageMode: "NONE", publishedAt: new Date("2026-11-01") }));
  await db.product.createMany({ data: products });
  await db.productMedia.createMany({ data: [
    { productId: products[999].id, role: "COVER", sourceUrl: "/media/hero/giza-pyramids.webp", mimeType: "image/webp", altText: "Performance tour cover" },
    { productId: products[999].id, role: "GALLERY", sourceUrl: "/media/auth/luxor-1620-21bae6f84289.webp", mimeType: "image/webp", altText: "Performance tour gallery" },
  ] });
  const context = await browser.newContext(), page = await context.newPage(), errors = [];
  page.on("pageerror", error => errors.push(error.message));
  try {
    await page.goto("/explore");
    await expect(page.locator("#trips h3")).toHaveCount(12);
    const domNodes = await page.locator("*").count();
    expect(domNodes).toBeLessThan(6000);
    const imagePath = "/media/hero/giza-pyramids.webp";
    const originalImage = await context.request.get(imagePath);
    const thumbnail = await context.request.get(`/_next/image?url=${encodeURIComponent(imagePath)}&w=64&q=75`, { headers: { accept: "image/webp" } });
    expect(originalImage.ok()).toBeTruthy(); expect(thumbnail.ok()).toBeTruthy();
    const smallBytes = await thumbnail.body(), sourceBytes = await originalImage.body();
    expect((await requireApi("sharp")(smallBytes).metadata()).width).toBe(64); expect(smallBytes.length).toBeLessThan(sourceBytes.length);
    console.log(JSON.stringify({ finding: "F4/F5", catalogTours: 1000, landingCards: 12, domNodes, sourceImageBytes: sourceBytes.length, thumbnailBytes: smallBytes.length }));
    await page.screenshot({ path: evidence + "/catalog-1000-landing.png", fullPage: true });

    const destinations = page.getByRole("list", { name: "Travel destinations" });
    const nextDestination = page.getByRole("button", { name: "Next destinations" });
    const previousDestination = page.getByRole("button", { name: "Previous destinations" });
    await page.setViewportSize({ width: 1536, height: 900 });
    await expect(destinations.getByRole("listitem")).toHaveCount(3);
    await expect(nextDestination).toBeHidden();
    await expect(previousDestination).toBeHidden();
    await page.setViewportSize({ width: 1024, height: 900 });
    await expect(nextDestination).toBeEnabled();
    await expect(previousDestination).toBeDisabled();
    await nextDestination.click();
    await expect.poll(() => destinations.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
    await expect(nextDestination).toBeDisabled();
    await previousDestination.click();
    await expect(previousDestination).toBeDisabled();
    await expect.poll(() => destinations.evaluate(element => element.scrollLeft)).toBe(0);
    await page.setViewportSize({ width: 1536, height: 900 });
    await expect(nextDestination).toBeHidden();

    const landingButton = page.locator("#trips").getByRole("link", { name: "View trip", exact: true }).first();
    await landingButton.evaluate(button => button.scrollIntoView({ block: "center" }));
    const landingPosition = await page.evaluate(() => ({ scroll: window.scrollY, loadedAt: performance.timeOrigin }));
    expect(landingPosition.scroll).toBeGreaterThan(400);
    let releaseDetails;
    const waitForDetails = new Promise(resolve => { releaseDetails = resolve; });
    const detailsRoute = "**/api/public/catalog/trips/*?**";
    await page.route(detailsRoute, async route => { await waitForDetails; await route.continue(); });
    try {
      await landingButton.click();
      const preview = page.getByRole("dialog");
      await expect(preview.getByRole("status")).toHaveText("Loading tour details");
      await expect(preview.locator('[data-slot="skeleton"]').first()).toBeVisible();
      const pendingHeight = await preview.evaluate(element => element.offsetHeight);
      await expect(page.locator("#trips")).toBeVisible();
      expect(await page.evaluate(() => ({ scroll: window.scrollY, loadedAt: performance.timeOrigin }))).toEqual(landingPosition);
      releaseDetails();
      await expect(preview.getByRole("heading", { name: "Guide Languages & Service", exact: true })).toBeVisible();
      expect(await preview.evaluate(element => element.offsetHeight)).toBe(pendingHeight);
      expect(await page.evaluate(() => window.scrollY)).toBe(landingPosition.scroll);
      await preview.locator('[data-slot="dialog-header"]').click({ position: { x: 8, y: 4 } });
      await expect(preview).toBeVisible();
      await page.mouse.click(4, page.viewportSize().height / 2);
      await expect(preview).toHaveCount(0);
      await expect(landingButton).toBeFocused();
      expect(await page.evaluate(() => window.scrollY)).toBe(landingPosition.scroll);
    } finally {
      releaseDetails();
      await page.unroute(detailsRoute);
    }

    const filteredUrl = "/explore/trips?" + new URLSearchParams({ category: category.code, city: "Aswan", query: "Perf tour 0999" });
    const initialHtml = await (await context.request.get(filteredUrl)).text();
    expect(initialHtml).toMatch(/<h3[^>]*>Perf tour 0999<\/h3>/);
    expect(initialHtml.match(/<h3[^>]*>Perf tour \d{4}<\/h3>/g)).toHaveLength(1);
    await page.goto(filteredUrl);
    await expect(page.getByRole("region", { name: "Trip results", exact: true }).locator("h3")).toHaveCount(1);
    await expect(page.getByRole("textbox", { name: "Search trips", exact: true })).toHaveValue("Perf tour 0999");

    await page.goto("/explore/trips");
    const results = page.getByRole("region", { name: "Trip results", exact: true });
    const search = page.getByRole("textbox", { name: "Search trips", exact: true });
    const empty = results.getByRole("heading", { name: "No trips found", exact: true });
    await expect(results.locator("h3")).toHaveCount(12);
    await search.fill("no tour matches this search");
    await expect(empty).toBeVisible();
    let releaseSearch;
    const heldSearch = new Promise(resolve => { releaseSearch = resolve; });
    await page.route("**/api/public/catalog/browse?**", async route => { await heldSearch; await route.continue(); }, { times: 1 });
    try {
      await search.fill("Perf tour 0999");
      await expect(results).toHaveAttribute("aria-busy", "true");
      await expect(results.locator('[data-slot="skeleton"]').first()).toBeVisible();
      await expect(empty).toBeHidden();
      await expect(page.getByText("0 trips available", { exact: true })).toHaveCount(0);
    } finally {
      releaseSearch();
    }
    await expect(results.locator("h3")).toHaveCount(1);
    await expect(page.getByRole("heading", { name: "Perf tour 0999", exact: true })).toBeVisible();
    const tripTitle = page.getByRole("link", { name: "Perf tour 0999", exact: true }).first();
    const tourReads = [];
    page.on("request", request => {
      if (new URL(request.url()).pathname === "/api/public/catalog/trips/PERF-999") tourReads.push(request.method());
    });
    const details = page.locator('[data-slot="dialog-content"]');
    const guide = details.getByRole("heading", { name: "Guide Languages & Service", exact: true });
    let releaseCatalogTour;
    const waitForCatalogTour = new Promise(resolve => { releaseCatalogTour = resolve; });
    const catalogTourRoute = "**/api/public/catalog/trips/PERF-999?**";
    await page.route(catalogTourRoute, async route => { await waitForCatalogTour; await route.continue(); }, { times: 1 });
    try {
      await tripTitle.press("Enter");
      await expect(details.getByRole("status")).toHaveText("Loading tour details");
      await expect(details.locator('[data-slot="skeleton"]').first()).toBeVisible();
      await expect(details.getByRole("img", { name: "Performance tour cover", exact: true })).toBeVisible();
      await expect(guide).toBeHidden();
      releaseCatalogTour();
      await expect(guide).toBeVisible();
    } finally {
      releaseCatalogTour();
    }
    await expect(details.getByRole("heading", { name: "Perf tour 0999", exact: true })).toBeVisible();
    const guideLanguages = details.getByRole("region", { name: "Guide Languages & Service", exact: true });
    for (const language of ["English (EN)", "Arabic (AR)", "German (DE)", "Polish (PL)"])
      await expect(guideLanguages.getByText(language, { exact: true })).toBeVisible();
    await expect(guideLanguages.getByText("None", { exact: true })).toHaveCount(0);
    const openGallery = details.getByRole("button", { name: "View tour photos", exact: true }).first();
    await openGallery.press("Enter");
    const viewer = page.getByRole("dialog", { name: "Perf tour 0999", exact: true });
    await expect(viewer.getByRole("button", { name: "Close preview", exact: true })).toBeFocused();
    await viewer.getByRole("button", { name: "Next", exact: true }).click();
    await expect(viewer.getByRole("img", { name: "Performance tour gallery", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(viewer).toBeHidden();
    await expect(details).toBeVisible();
    await expect(openGallery).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(tripTitle).toBeFocused();
    await tripTitle.press("Enter");
    await expect(guide).toBeVisible();
    expect(tourReads).toEqual(["GET"]);
    await page.keyboard.press("Escape");
    await expect(tripTitle).toBeFocused();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => { document.documentElement.dir = "rtl"; document.documentElement.classList.add("dark"); });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    await page.screenshot({ path: evidence + "/catalog-mobile-rtl-dark.png", fullPage: true });
    expect(errors).toEqual([]);

    const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    try {
      const trip = await mobile.newPage();
      await trip.goto(new URL("/explore/trips?trip=PERF-999", page.url()).href);
      await expect(trip.getByRole("heading", { name: "Guide Languages & Service", exact: true })).toBeVisible();
      const backdrop = trip.locator('[data-slot="dialog-overlay"]');
      await backdrop.tap({ position: { x: 6, y: 422 } });
      await expect(trip.getByRole("dialog")).toHaveCount(0);

      await trip.goto(new URL("/explore/trips?trip=PERF-998", page.url()).href);
      const emptyGuide = trip.getByRole("dialog").getByRole("region", { name: "Guide Languages & Service", exact: true });
      await expect(emptyGuide.getByText("None", { exact: true })).toBeVisible();
      await expect(emptyGuide.getByText("Guided experiences are available", { exact: false })).toHaveCount(0);
    } finally {
      await mobile.close();
    }
    for (const [code, hasLanguages] of [["PERF-998", false], ["PERF-999", true]]) {
      await page.goto(`/explore/trips/${code}`);
      const standaloneGuide = page.getByRole("region", { name: "Guide Languages & Service", exact: true });
      await expect(standaloneGuide.getByText("None", { exact: true })).toHaveCount(hasLanguages ? 0 : 1);
      await expect(standaloneGuide.getByText("English (EN)", { exact: true })).toHaveCount(hasLanguages ? 1 : 0);
    }
  } finally { await context.close(); }
});

test("statement navigation pages ledger rows while balances and CSV retain all 300 movements", async ({ browser }) => {
  const password = "Fictional-performance-password-2026!", actor = await db.user.create({ data: { name: "Performance owner", email: `${randomUUID()}@example.invalid`, role: "PLATFORM_ADMIN", emailVerified: true, preferredLanguageCode: "en" } });
  await db.account.create({ data: { userId: actor.id, accountId: actor.id, providerId: "credential", password: await hashPassword(password) } });
  const company = await db.partnerCompany.create({ data: { legalName: "Performance statement company", status: "ACTIVE" } });
  await db.settlementCurrency.upsert({ where: { code: "USD" }, update: {}, create: { code: "USD", displayName: "USD", isEnabled: true } });
  await db.ledgerEntry.createMany({ data: Array.from({ length: 300 }, (_, i) => ({ partnerCompanyId: company.id, currencyCode: "USD", signedAmount: "1.00", type: "MANUAL_ADJUSTMENT",
    origin: "PLATFORM_ADMIN", createdByUserId: actor.id, sourceEntityType: "PERFORMANCE_BROWSER", sourceEntityId: randomUUID(), idempotencyKey: randomUUID(), memo: `Browser movement ${i}`, postedAt: new Date("2026-10-15") })) });
  const context = await browser.newContext(), page = await context.newPage(), errors = [];
  page.on("pageerror", error => errors.push(error.message));
  try {
    const login = await context.request.post("http://localhost:4113/api/auth/sign-in/email", { headers: { origin: "http://localhost:3113" }, data: { email: actor.email, password } }); expect(login.ok()).toBeTruthy();
    const prepared = await context.request.post("/api/platform/statements", { headers: { origin: "http://localhost:3113" }, data: { partnerCompanyId: company.id, currencyCode: "USD", periodStart: "2026-10-01", periodEnd: "2026-11-01" } }); expect(prepared.ok()).toBeTruthy();
    const statement = (await prepared.json()).data;
    const issued = await context.request.post(`/api/platform/statements/${statement.id}/actions/ISSUE`, { headers: { origin: "http://localhost:3113" }, data: { note: null } }); expect(issued.ok()).toBeTruthy();
    await page.goto(`/statements?statementId=${statement.id}`);
    const main = page.getByRole("main");
    await expect(main.getByRole("button", { name: "Adjustments", exact: true })).toBeVisible();
    await expect(main.getByText("300.00 USD", { exact: true }).first()).toBeVisible();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      main.getByRole("button", { name: "Export Excel / CSV", exact: true }).click(),
    ]);
    const csv = await readFile(await download.path(), "utf8");
    expect((csv.match(/Browser movement /g) ?? []).length).toBe(300);
    const ledger = main.getByRole("link", { name: "Ledger", exact: true });
    await expect(ledger).toHaveAttribute("href", `/finance?partnerId=${company.id}`);
    await ledger.click();
    await expect(page).toHaveURL(new RegExp(`/finance\\?partnerId=${company.id}`));
    await page.goto(`/finance?partnerId=${company.id}&tab=ledger&period=ALL`);
    const activity = main.locator("#all-activity-desk");
    const rows = activity.locator("tbody tr:visible");
    await expect(rows).toHaveCount(10);
    const first = await rows.allTextContents();
    await activity.getByRole("button", { name: "Load older activity", exact: true }).click();
    await activity.getByRole("button", { name: "Next", exact: true }).click();
    await expect(rows).toHaveCount(10);
    await expect.poll(() => rows.allTextContents()).not.toEqual(first);
    await page.screenshot({ path: evidence + "/statement-ledger-page.png", fullPage: true });
    expect(errors).toEqual([]);
  } finally { await context.close(); }
});
