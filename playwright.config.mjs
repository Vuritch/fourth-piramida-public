import { defineConfig } from "@playwright/test";

const databaseUrl = process.env.TEST_DATABASE_URL;
if (!databaseUrl || !/^fp_test_[a-z0-9_]+$/.test(new URL(databaseUrl).searchParams.get("schema") ?? "")) {
  throw new Error("Browser tests require an isolated TEST_DATABASE_URL.");
}
const common = { DATABASE_URL: databaseUrl, BETTER_AUTH_URL: "http://localhost:4007", WEB_ORIGIN: "http://localhost:3007",
  BETTER_AUTH_SECRET: "isolated-browser-test-secret-at-least-32-characters", REQUIRE_PLATFORM_MFA: "false",
  GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "",
  API_INTERNAL_URL: "http://localhost:4007", API_RUN_JOBS: "false", SMTP_HOST: "127.0.0.1", SMTP_PORT: "1025", SMTP_FROM: "browser-test@example.invalid" };
export default defineConfig({
  testDir: "./e2e", testIgnore: /wallet\.spec\.mjs/, outputDir: "./playwright-artifacts", workers: 1, fullyParallel: false, timeout: 90000,
  use: { baseURL: common.WEB_ORIGIN, browserName: "chromium", trace: "retain-on-failure", screenshot: "only-on-failure" },
  reporter: [["list"], ["html", { open: "never" }]],
  webServer: [
    { command: "pnpm --filter @fourth-piramida/api start", url: "http://localhost:4007/ready", timeout: 60000,
      reuseExistingServer: false, env: { ...common, NODE_ENV: "test", PORT: "4007", HOST: "127.0.0.1" } },
    { command: "pnpm --filter @fourth-piramida/web start --port 3007", url: `${common.WEB_ORIGIN}/login`, timeout: 60000,
      reuseExistingServer: false, env: { ...common, NODE_ENV: "production" } },
  ],
});
