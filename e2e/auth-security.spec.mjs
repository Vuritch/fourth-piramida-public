import { assertOwnedTestSchema } from "../scripts/test-schema.mjs";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { expect, test } from "@playwright/test";
import { createPrismaClient } from "../packages/database/dist/client.js";
import { resetAuthRateLimits } from "./test-fixtures.mjs";

const database = createPrismaClient(process.env.TEST_DATABASE_URL);
const email = `browser-recovery-${randomUUID()}@example.invalid`;
const generic = "If an account exists for this email address, a password reset link has been dispatched. The link expires in 60 minutes.";
let userId;
const roleUsers = new Map(), companyIds = [], password = "browser-security-password-12345";

test.beforeAll(async () => {
  await assertOwnedTestSchema(process.env.TEST_DATABASE_URL);
  if (!await database.platformLanguage.findFirst({ where: { isDefault: true } })) {
    await database.platformLanguage.upsert({ where: { code: "en" },
      create: { code: "en", name: "English", nativeName: "English", isEnabled: true, isDefault: true },
      update: { isEnabled: true, isDefault: true } });
  }
  userId = (await database.user.create({ data: { name: "Recovery browser fixture", email, emailVerified: true } })).id;
  const requireApi = createRequire(new URL("../apps/api/package.json", import.meta.url));
  const { hashPassword } = await import(pathToFileURL(requireApi.resolve("better-auth/crypto")).href);
  const passwordHash = await hashPassword(password);
  for (const kind of ["ADMIN", "ACTIVE", "SUSPENDED"]) {
    let partnerCompanyId = null;
    if (kind !== "ADMIN") {
      partnerCompanyId = (await database.partnerCompany.create({ data: { legalName: `Security browser agency ${randomUUID()}`, status: kind } })).id;
      companyIds.push(partnerCompanyId);
    }
    const user = await database.user.create({ data: { name: `Security browser ${kind}`, email: `${randomUUID()}@example.invalid`,
      emailVerified: true, preferredLanguageCode: "en", role: kind === "ADMIN" ? "PLATFORM_ADMIN" : "PARTNER_ADMIN", partnerCompanyId } });
    await database.account.create({ data: { userId: user.id, accountId: user.id, providerId: "credential", password: passwordHash } });
    roleUsers.set(kind, user);
  }
});
test.beforeEach(async () => resetAuthRateLimits(database));
test.afterAll(async () => {
  // The owned-schema runner tears down fixtures without bypassing immutable history or last-owner safeguards.
  await database.$disconnect();
});

test("login preserves credentials typed before hydration and submits their visible values", async ({ page }) => {
  let release;
  const gate = new Promise(resolve => release=resolve);
  await page.route("**/_next/**/*.js*", async route => { await gate; await route.continue(); });
  await page.goto("/login", {waitUntil:"commit"});
  const email=page.getByLabel("Email address",{exact:false}),passwordInput=page.getByLabel("Password",{exact:true});
  await email.fill("early-input@example.invalid");await passwordInput.fill("early-input-password");
  expect(await email.evaluate(el=>Object.keys(el).some(key=>key.startsWith("__reactProps$")))).toBe(false);
  release();
  await expect.poll(()=>email.evaluate(el=>Object.keys(el).some(key=>key.startsWith("__reactProps$")))).toBe(true);
  await expect(email).toHaveValue("early-input@example.invalid");await expect(passwordInput).toHaveValue("early-input-password");
  let posted;
  await page.route("**/api/auth/sign-in/email",async route=>{posted=route.request().postDataJSON();await route.fulfill({status:401,contentType:"application/json",body:JSON.stringify({code:"INVALID_EMAIL_OR_PASSWORD",message:"Invalid email or password"})});});
  await page.getByRole("button",{name:"Sign in to Workspace",exact:true}).click();
  await expect.poll(()=>posted?.email).toBe("early-input@example.invalid");expect(posted.password).toBe("early-input-password");
});

for (const kind of ["ADMIN", "ACTIVE", "SUSPENDED"]) {
  test(`${kind} account retains its correct workspace access after dependency updates`, async ({ page }) => {
    const user = roleUsers.get(kind), errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const login = await page.request.post("/api/auth/sign-in/email", { headers: { origin: "http://localhost:3007" }, data: { email: user.email, password } });
    expect(login.status()).toBe(200);
    await page.goto(kind === "ADMIN" ? "/" : "/partner");
    if (kind === "SUSPENDED") {
      await expect(page.getByRole("heading", { name: "Partner access suspended", exact: true })).toBeVisible();
      const response = await page.request.patch("/api/partner/me", { headers: { origin: "http://localhost:3007" }, data: { displayName: "Forbidden browser edit" } });
      expect(response.status()).toBe(403);
      expect((await response.json()).error).toBe("PARTNER_WORKSPACE_BLOCKED");
      expect((await database.partnerCompany.findUniqueOrThrow({ where: { id: user.partnerCompanyId } })).displayName).toBeNull();
    } else {
      await expect(page.locator(`a[href="${kind === "ADMIN" ? "/products" : "/partner/bookings"}"]`).first()).toBeVisible();
    }
    expect(errors).toEqual([]);
  });
}

for (const width of [1440, 390]) for (const known of [false, true]) {
  test(`recovery dialog is private for ${known ? "known" : "unknown"} email at ${width}px`, async ({ page }) => {
    const errors = []; page.on("pageerror", error => errors.push(error.message));
    await page.setViewportSize({ width, height: 900 }); await page.goto("/login");
    await page.getByRole("button", { name: /Forgot Password/i }).click();
    const dialog = page.getByRole("dialog"); await expect(dialog).toBeVisible();
    await dialog.getByLabel("Registered Email Address").fill(known ? email : `unknown-${randomUUID()}@example.invalid`);
    const result = page.waitForResponse(response => new URL(response.url()).pathname === "/api/auth-recovery/request-password-reset");
    await dialog.getByRole("button", { name: /Send.*Reset/i }).click();
    const response = await result; expect(response.status()).toBe(200);
    await expect(dialog.getByText(generic, { exact: true })).toBeVisible();
    await expect(dialog.getByText(/verified your account|not registered/i)).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test("recovery dialog displays a real request failure and permits retry", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/auth-recovery/request-password-reset", async route => {
    calls++;
    if (calls === 1) await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "SERVICE_UNAVAILABLE" }) });
    else await route.continue();
  });
  await page.goto("/login"); await page.getByRole("button", { name: /Forgot Password/i }).click();
  const dialog = page.getByRole("dialog"); await dialog.getByLabel("Registered Email Address").fill(email);
  await dialog.getByRole("button", { name: /Send.*Reset/i }).click();
  await expect(dialog.getByText("Failed to process password reset request. Please try again.", { exact: true })).toBeVisible();
  await expect(dialog.getByText(generic, { exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: /Send.*Reset/i }).click();
  await expect(dialog.getByText(generic, { exact: true })).toBeVisible();
});

test("legacy recovery URL opens the private recovery dialog for an unknown email", async ({ page }) => {
  await page.goto("/forgot-password");
  await expect(page).toHaveURL(/\/login\?forgot=1$/);
  const dialog = page.getByRole("dialog"); await expect(dialog).toBeVisible();
  await dialog.getByLabel("Registered Email Address").fill(`unknown-${randomUUID()}@example.invalid`);
  await dialog.getByRole("button", { name: "Send Reset Link", exact: true }).click();
  await expect(dialog.getByText(generic, { exact: true })).toBeVisible();
});
