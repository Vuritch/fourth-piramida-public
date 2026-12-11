import { resolve } from "node:path";
import { defineConfig } from "@playwright/test";
if (!/^fp_test_catalog_safety_/.test(new URL(process.env.TEST_DATABASE_URL).searchParams.get("schema") ?? "")) throw Error("Use scripts/test-catalog-safety.mjs with its owned schema");
export default defineConfig({ testDir: import.meta.dirname, testMatch: ["catalog-safety.spec.mjs"], workers: 1, fullyParallel: false, timeout: 90000,
  outputDir: process.env.REVIEW_EVIDENCE + "/browser-results", reporter: [["list"]],
  use: { baseURL: "http://localhost:3129", browserName: "chromium", actionTimeout: 15000, trace: "retain-on-failure", screenshot: "only-on-failure" },
  webServer: [
    { command: "node apps/api/dist/server.js", cwd: resolve(import.meta.dirname,".."), url: "http://localhost:4129/ready", env: { ...process.env, PORT: "4129", HOST: "127.0.0.1", API_RUN_JOBS: "false" }, reuseExistingServer: false, timeout: 60000 },
    { command: "node apps/web/node_modules/next/dist/bin/next start apps/web --port 3129", cwd: resolve(import.meta.dirname,".."), url: "http://localhost:3129/login", env: { ...process.env, NODE_ENV: "production" }, reuseExistingServer: false, timeout: 60000 },
  ] });
