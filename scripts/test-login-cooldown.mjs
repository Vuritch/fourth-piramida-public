import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("login form contains rate limit countdown timer implementation", () => {
  const loginFormPath = path.join(root, "apps", "web", "components", "login-form.tsx");
  const code = fs.readFileSync(loginFormPath, "utf8");

  // Verify rate limit state
  assert.ok(code.includes("rateLimitSecondsLeft"), "Must declare rateLimitSecondsLeft state");
  assert.ok(code.includes("rateLimitTotalSeconds"), "Must declare rateLimitTotalSeconds state");

  // Verify formatRemaining function
  assert.ok(code.includes("formatRemaining"), "Must define formatRemaining helper");

  // Verify session storage persistence
  assert.ok(code.includes("fp_login_lockout_until"), "Must persist lockout timestamp to sessionStorage");
  assert.ok(code.includes("fp_login_lockout_total"), "Must persist total lockout seconds to sessionStorage");

  // Verify countdown effect
  assert.ok(code.includes("setInterval"), "Must use setInterval to tick countdown");
  assert.ok(code.includes("Rate limit cleared. You may now try signing in."), "Must clear lockout and notify user when timer completes");

  // Verify 429 and rate limit detection
  assert.ok(code.includes("isRateLimited"), "Must identify rate limit errors");
  assert.ok(code.includes("status === 429"), "Must check for HTTP 429 status");
  assert.ok(code.includes("x-retry-after") || code.includes("retry-after"), "Must inspect retry-after headers");

  // Verify UI elements
  assert.ok(code.includes('data-testid="rate-limit-timer"'), "Must render rate limit timer testid");
  assert.ok(code.includes('role="progressbar"'), "Must render progress bar for visual cooldown");
  assert.ok(code.includes("Cooldown active"), "Must show Cooldown active label");
  assert.ok(code.includes("Try again in {seconds}s"), "Must display remaining seconds in alert");

  // Verify submit button disabled and displaying timer
  assert.ok(
    code.includes("disabled={isSubmitting || rateLimitSecondsLeft > 0}"),
    "Submit button must be disabled while rate limited"
  );
  assert.ok(
    code.includes('values={{ seconds: rateLimitSecondsLeft }}'),
    "Submit button must display countdown value"
  );
});

test("account recovery dialog also contains rate limit timer", () => {
  const recoveryPath = path.join(root, "apps", "web", "components", "account-recovery-dialog.tsx");
  const code = fs.readFileSync(recoveryPath, "utf8");

  assert.ok(code.includes("rateLimitSecondsLeft"), "Recovery dialog must declare rateLimitSecondsLeft");
  assert.ok(code.includes("response.status === 429"), "Recovery dialog must check for 429");
  assert.ok(code.includes("Try again in {seconds}s"), "Recovery dialog must show countdown");
  assert.ok(code.includes("disabled={isSubmitting || rateLimitSecondsLeft > 0}"), "Recovery button must be disabled while rate limited");
});

test("two-factor challenge contains luxury segmented mode switch, trust device, and timer", () => {
  const challengePath = path.join(root, "apps", "web", "components", "two-factor-challenge.tsx");
  const code = fs.readFileSync(challengePath, "utf8");

  assert.ok(code.includes("Authenticator App"), "Must include Authenticator App mode");
  assert.ok(code.includes("Recovery Code"), "Must include Recovery Code mode");
  assert.ok(code.includes("verifyTotp"), "Must call verifyTotp");
  assert.ok(code.includes("verifyBackupCode"), "Must call verifyBackupCode");
  assert.ok(code.includes("trustDevice"), "Must support remember device toggle");
  assert.ok(code.includes("lockoutSecondsLeft"), "Must support lockout countdown timer");
  assert.ok(code.includes("Return to Sign In"), "Must include return to sign in link");
  assert.ok(code.includes("FormAlert"), "Must use FormAlert for errors");
});

test("two-factor page uses split hero layout matching login page", () => {
  const pagePath = path.join(root, "apps", "web", "app", "(auth)", "two-factor", "page.tsx");
  const code = fs.readFileSync(pagePath, "utf8");

  assert.ok(code.includes("HERO_IMAGE"), "Must include scenic Egypt hero photo");
  assert.ok(code.includes("TwoFactorChallenge"), "Must embed TwoFactorChallenge component");
  assert.ok(code.includes("Account Protection"), "Must display security eyebrow");
  assert.ok(code.includes("Verify your sign-in"), "Must display verify heading");
});

test("localization dictionaries include all cooldown strings across all supported languages", async () => {
  const { delivery4Copy } = await import(pathToFileURL(path.join(root, "packages", "localization", "dist", "delivery4-copy.js")).href);
  const { authErrorDefaults } = await import(pathToFileURL(path.join(root, "packages", "localization", "dist", "auth-error-defaults.js")).href);

  const requiredKeys = [
    "Too many requests. Please try again later.",
    "Cooldown active",
    "Try again in {seconds}s",
    "Rate limit cleared. You may now try signing in.",
    "Please wait {seconds}s before attempting to sign in again.",
    "Rate limit cooldown",
  ];

  for (const key of requiredKeys) {
    const entry = delivery4Copy[key];
    assert.ok(entry, `delivery4Copy must include "${key}"`);
    assert.equal(entry.length, 3, `"${key}" must have Arabic, Polish, German translations`);
    assert.ok(entry[0] && entry[0].length > 0, `"${key}" must have valid Arabic translation`);
    assert.ok(entry[1] && entry[1].length > 0, `"${key}" must have valid Polish translation`);
    assert.ok(entry[2] && entry[2].length > 0, `"${key}" must have valid German translation`);
  }

  // Check auth error defaults
  const arDefaults = authErrorDefaults("ar");
  assert.ok(arDefaults["Too many requests. Please try again later."], "Arabic auth default must include rate limit message");
  const plDefaults = authErrorDefaults("pl");
  assert.ok(plDefaults["Too many requests. Please try again later."], "Polish auth default must include rate limit message");
  const deDefaults = authErrorDefaults("de");
  assert.ok(deDefaults["Too many requests. Please try again later."], "German auth default must include rate limit message");
});
