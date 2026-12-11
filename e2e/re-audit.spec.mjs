import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { mkdir } from "node:fs/promises";
import { createPrismaClient } from "../packages/database/dist/client.js";
import { resetAuthRateLimits } from "./test-fixtures.mjs";
const database = createPrismaClient(process.env.TEST_DATABASE_URL);
const requireApi = createRequire(new URL("../apps/api/package.json", import.meta.url));
const { hashPassword } = await import(pathToFileURL(requireApi.resolve("better-auth/crypto")).href);
const password = "reaudit-fixture-password-2026";
let admin, partner, company, statement;
test.beforeAll(async () => {
  const schema = new URL(process.env.TEST_DATABASE_URL).searchParams.get("schema");
  if (!/^fp_test_[a-z0-9_]+$/.test(schema)) throw new Error("Only a disposable schema may reproduce a legacy record.");
  company = await database.partnerCompany.create({ data: { legalName: `Re-audit ${randomUUID()}`, status: "ACTIVE" } });
  const passwordHash = await hashPassword(password);
  for (const role of ["PLATFORM_ADMIN", "PARTNER_ADMIN"]) {
    const user = await database.user.create({ data: { name: "Re-audit reviewer", email: `${randomUUID()}@example.invalid`,
      emailVerified: true, preferredLanguageCode: "en", role, partnerCompanyId: role === "PARTNER_ADMIN" ? company.id : null } });
    await database.account.create({ data: { userId: user.id, accountId: user.id, providerId: "credential", password: passwordHash } });
    if (role === "PLATFORM_ADMIN") admin = user; else partner = user;
  }
  const postedAt = new Date(Date.now() - 86400000);
  const entry = await database.ledgerEntry.create({ data: { partnerCompanyId: company.id, currencyCode: "USD", signedAmount: "12.50",
    type: "MANUAL_ADJUSTMENT", sourceEntityType: "PARTNER_ACCOUNT", sourceEntityId: company.id, postedAt,
    createdByUserId: admin.id, origin: "PLATFORM_ADMIN", idempotencyKey: `reaudit:${randomUUID()}` } });
  statement = await database.partnerStatement.create({ data: { partnerCompanyId: company.id, currencyCode: "USD",
    openingBalance: "100.00", closingBalance: "999.00", preparedByUserId: admin.id,
    periodStart: new Date(Date.now() - 2 * 86400000), periodEnd: new Date(Date.now() - 3600000),
    lines: { create: { ledgerEntryId: entry.id, signedAmount: entry.signedAmount, type: entry.type, postedAt } } } });
  await database.$executeRawUnsafe(`ALTER TABLE "${schema}".partner_statements DISABLE TRIGGER partner_statement_issuance_guard`);
  try { await database.partnerStatement.update({ where: { id: statement.id }, data: { status: "AWAITING_PARTNER_REVIEW", issuedAt: new Date() } }); }
  finally { await database.$executeRawUnsafe(`ALTER TABLE "${schema}".partner_statements ENABLE TRIGGER partner_statement_issuance_guard`); }
});
test.beforeEach(async () => resetAuthRateLimits(database));
test.afterAll(async () => database.$disconnect());
async function login(page, user) {
  await page.goto("/login"); await page.getByLabel("Email address", { exact: false }).fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(password); await page.locator('button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}
test("admin reconciles a legacy balance through the modal and exports its audit", async ({ page }) => {
  await login(page, admin);
  await page.goto(`/statements?partnerCompanyId=${company.id}&statementId=${statement.id}`);
  await page.getByRole("button", { name: "Reconcile balance", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Record correction", exact: true })).toBeDisabled();
  await expect(dialog.getByText("112.50 USD", { exact: true })).toBeVisible();
  await mkdir(".local", { recursive: true });
  await page.screenshot({ path: ".local/reaudit-statement-modal.png" });
  await dialog.locator("input").fill("Reviewed opening balance and all frozen transaction lines.");
  await dialog.getByRole("button", { name: "Record correction", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Balance reconciled", exact: true })).toBeVisible();
  await expect(page.getByText(/Original closing balance.*999.00/)).toBeVisible();
  await page.screenshot({ path: ".local/reaudit-statement-correction.png" });
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV", exact: true }).click();
  const exported = await download; const file = await exported.path();
  const { readFile } = await import("node:fs/promises"); const csv = await readFile(file, "utf8");
  expect(csv).toContain('"Original Closing Balance","999.00"'); expect(csv).toContain('"Closing Balance","112.50"');
  expect(csv).toContain("Correction ID");
  const original = await database.partnerStatement.findUniqueOrThrow({ where: { id: statement.id }, include: { reconciliation: true } });
  expect(original.closingBalance.toFixed(2)).toBe("999.00"); expect(original.reconciliation.correctedClosingBalance.toFixed(2)).toBe("112.50");
});
test("partner sees the corrected balance and cannot create a reconciliation", async ({ page }) => {
  await login(page, admin);
  const correction = await page.request.post(`/api/platform/statements/${statement.id}/actions/RECONCILE`, { data: { note: "Reviewed opening balance and all frozen transaction lines." } });
  expect(correction.status()).toBe(200);
  await page.context().clearCookies();
  await login(page, partner); await page.goto(`/partner/statements?statementId=${statement.id}`);
  await expect(page.getByRole("heading", { name: "Balance reconciled", exact: true })).toBeVisible();
  await expect(page.getByText(/Corrected closing balance.*112.50/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Reconcile balance", exact: true })).toHaveCount(0);
  const forbidden = await page.request.post(`/api/partner/statements/${statement.id}/actions/RECONCILE`, { data: { note: "Partner must not correct history" } });
  expect(forbidden.status()).toBe(403);
  const metrics = await page.request.get("/api/platform/operations/metrics"); expect(metrics.status()).toBe(403);
});

test("admin opens bounded API metrics in System Health", async ({ page }) => {
  await login(page, admin); await page.goto("/settings");
  await page.getByRole("tab", { name: "System Health", exact: true }).click();
  await page.getByText("API metrics since startup", { exact: true }).click();
  await expect(page.getByText("Requests", { exact: true })).toBeVisible();
  await expect(page.getByText("Average response time", { exact: true })).toBeVisible();
  const response = await page.request.get("/api/platform/operations/metrics");
  expect(response.status()).toBe(200);
  const { data } = await response.json();
  expect(data.requests).toBeGreaterThan(0); expect(data.durationBuckets.length).toBe(8);
  expect(data.scope).toBe("current API process since startup");
  await mkdir(".local", { recursive: true });
  await page.screenshot({ path: ".local/reaudit-api-metrics.png" });
});
