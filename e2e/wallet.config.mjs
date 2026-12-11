import { defineConfig } from "@playwright/test";
import { fileURLToPath } from "node:url";
const url = process.env.TEST_DATABASE_URL;
if (!/^fp_test_wallet_[0-9]+$/.test(new URL(url).searchParams.get("schema") ?? "")) throw new Error("Use scripts/test-wallet.mjs --browser with its owned schema.");
const common = { ...process.env, DATABASE_URL: url, TEST_DATABASE_URL: url, API_RUN_JOBS: "false", REQUIRE_PLATFORM_MFA: "false" };
const cwd = fileURLToPath(new URL("../", import.meta.url));
export default defineConfig({
  testDir: ".", testMatch: "wallet.spec.mjs", workers: 1, fullyParallel: false, timeout: 120000,
  outputDir: process.env.WALLET_TEST_EVIDENCE + "/browser-results", reporter: [["list"]],
  use: { baseURL: "http://localhost:3107", browserName: "chromium", timezoneId: "UTC", actionTimeout: 30000, trace: "on", screenshot: "only-on-failure" },
  webServer: [
    { command: "node apps/api/dist/server.js", cwd, url: "http://localhost:4107/ready", env: { ...common, PORT: "4107", HOST: "127.0.0.1", NODE_ENV: "test" }, timeout: 60000, reuseExistingServer: false },
    { command: "node apps/web/node_modules/next/dist/bin/next start apps/web --port 3107", cwd, url: "http://localhost:3107/login", env: { ...common, NODE_ENV: "production" }, timeout: 60000, reuseExistingServer: false },
  ],
});
