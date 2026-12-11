import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { createPrismaClient } from "../packages/database/dist/client.js";
import { assertOwnedTestSchema } from "../scripts/test-schema.mjs";

const databaseUrl = process.env.TEST_DATABASE_URL;
const db = createPrismaClient(databaseUrl);
const requireApi = createRequire(new URL("../apps/api/package.json", import.meta.url));
const origin = { origin: "http://localhost:3007" };
const password = "Isolated-launch-audit-2026!";
let admin;

test.beforeAll(async () => {
  await assertOwnedTestSchema(databaseUrl);
  const { hashPassword } = await import(pathToFileURL(requireApi.resolve("better-auth/crypto")).href);
  admin = await db.user.create({ data: {
    name: "Launch check operator", email: `${randomUUID()}@example.invalid`,
    emailVerified: true, role: "PLATFORM_ADMIN", preferredLanguageCode: "en",
  } });
  await db.account.create({ data: {
    userId: admin.id, accountId: admin.id, providerId: "credential", password: await hashPassword(password),
  } });
});

test.afterAll(() => db.$disconnect());

async function authenticate(page) {
  const response = await page.request.post("/api/auth/sign-in/email", {
    headers: origin, data: { email: admin.email, password },
  });
  expect(response.ok()).toBe(true);
}

test("fresh public pages omit promotional claims and static sample media", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const route of ["/login", "/register", "/two-factor", "/complete-profile", "/reset-password"]) {
    await page.goto(route);
    await expect(page.locator("main").first()).toBeVisible();
    await expect(page.getByText(/250\+ verified travel partners|500\+ Verified Tours|verified within 24 hours|Live Dispatch/i)).toHaveCount(0);
  }

  await page.goto("/photo-credits");
  await expect(page.getByText("No tour photo credits to display.")).toBeVisible();
  expect((await page.request.get("/demo-tour-photos/transfer.webp")).status()).toBe(404);
  expect((await page.request.get("/media/hero/giza-pyramids.webp")).ok()).toBe(true);

  await page.context().addCookies([
    { name: "fp_locale", value: "ar", url: origin.origin },
    { name: "fp_dir", value: "rtl", url: origin.origin },
  ]);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByText("لا توجد بيانات اعتماد لصور الرحلات لعرضها.")).toBeVisible();
});

test("an active Admin session ignores the retired two-factor preview parameter", async ({ page }) => {
  await authenticate(page);
  await page.goto("/two-factor?preview=1&returnTo=%2Faudit");
  await expect(page).toHaveURL(/\/audit\??/);
  await expect(page.getByRole("heading", { name: "Audit Center" })).toBeVisible();
});

test("production-style Email Center offers SMTP testing and rejects an unenabled scenario", async ({ page }) => {
  await authenticate(page);
  await page.goto("/email-center");
  await page.getByRole("button", { name: "Send test email", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Send test email" });
  await expect(dialog.getByLabel("Recipient Email Address")).toHaveValue(admin.email);
  await expect(dialog.getByText("Staging test scenario", { exact: true })).toHaveCount(0);

  const response = await page.request.post("/api/platform/mail-delivery/test-email", {
    headers: origin, data: { to: admin.email, scenario: "booking_confirmed" },
  });
  expect(response.status()).toBe(403);
  expect((await response.json()).error).toBe("MAIL_TEST_SCENARIO_DISABLED");
});

test("Audit Center shows the demo category only when historical events exist", async ({ page }) => {
  await authenticate(page);
  const initial = page.waitForResponse(response => response.url().includes("/api/platform/audit/events?"));
  await page.goto("/audit");
  expect((await (await initial).json()).data.hasSeedEvents).toBe(false);
  const category = page.getByRole("combobox").filter({ hasText: "All categories" });
  await category.click();
  await expect(page.getByRole("option", { name: "Demo data", exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");

  await db.administrativeAuditEvent.create({ data: {
    actorId: admin.id, category: "SEED", entityType: "LOCAL_DEMO_DATASET", entityId: randomUUID(),
    action: "LATEST_PROJECT_SEED_COMPLETED", createdAt: new Date("2025-03-01T10:00:00Z"),
  } });
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect.poll(async () => {
    const response = await page.request.get("/api/platform/audit/events");
    return (await response.json()).data?.hasSeedEvents;
  }).toBe(true);
  await category.click();
  await expect(page.getByRole("option", { name: "Demo data", exact: true })).toBeVisible();
  await page.goto("/audit?category=SEED&from=2025-03-01&to=2025-03-01");
  await expect(page.getByText("System data seed completed", { exact: true })).toBeVisible();
});

test("an Admin tour thumbnail opens that tour's photos", async ({ page }) => {
  const tag = randomUUID().replaceAll("-", "").toUpperCase();
  const category = await db.productCategory.create({ data: { name: "City tours", code: `UI_${tag}` } });
  const tour = await db.product.create({ data: {
    name: "Giza city tour", code: `UI_${tag}`, categoryId: category.id, serviceLocation: "Giza", bookingUnit: "PER_PERSON",
    media: { create: { role: "COVER", sourceUrl: "/media/hero/giza-pyramids.webp", altText: "Giza pyramids", mimeType: "image/webp" } },
  } });
  await authenticate(page);
  await page.goto("/products");
  await page.locator(`[data-product-id="${tour.id}"]`).getByRole("button", { name: "View tour photos" }).click();
  const editor = page.getByRole("dialog", { name: /Giza city tour/ });
  await expect(editor).toBeVisible();
  await expect(editor.getByRole("button", { name: /Photos & gallery/ })).toHaveAttribute("aria-expanded", "true");
});
