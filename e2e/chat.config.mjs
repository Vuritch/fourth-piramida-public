import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";
if (!/^fp_test_chat_browser_/.test(new URL(process.env.TEST_DATABASE_URL).searchParams.get("schema") ?? "")) throw new Error("Use scripts/test-chat.mjs with an owned schema.");
const root = resolve(import.meta.dirname, "..");
export default defineConfig({ testDir: import.meta.dirname, testMatch: ["chat.spec.mjs", "chat-reliability.spec.mjs", "performance.spec.mjs"], workers: 1, fullyParallel: false, timeout: 120000,
  outputDir: process.env.CHAT_TEST_EVIDENCE + "/browser-results", reporter: [["list"]],
  use: { baseURL: "http://localhost:3113", browserName: "chromium", actionTimeout: 15000, trace: "retain-on-failure", screenshot: "only-on-failure" },
  webServer: [
    { command: "node apps/api/dist/server.js", cwd: root, url: "http://localhost:4113/ready", env: { ...process.env, PORT: "4113", HOST: "127.0.0.1", API_RUN_JOBS: "false" }, reuseExistingServer: false, timeout: 60000 },
    { command: "node apps/web/node_modules/next/dist/bin/next start apps/web --port 3113", cwd: root, url: "http://localhost:3113/login", env: { ...process.env, NODE_ENV: "production" }, reuseExistingServer: false, timeout: 60000 },
  ] });
