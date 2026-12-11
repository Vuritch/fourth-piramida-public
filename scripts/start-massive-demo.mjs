import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";

const root = fileURLToPath(new URL("../", import.meta.url)), settings = {};
createRequire(new URL("../packages/database/package.json", import.meta.url))("dotenv").config({ path: path.join(root, ".env"), processEnv: settings, quiet: true });
const plan = JSON.parse(fs.readFileSync(path.join(root, ".local/massive-demo/preparation.json"), "utf8"));
const url = new URL(settings.DATABASE_URL);
if (!plan.active || url.searchParams.get("schema") !== plan.targetSchema || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) throw Error("An activated local demonstration schema is required.");
const pinned = fs.readFileSync(path.join(root, ".nvmrc"), "utf8").trim(), bundled = path.join(root, `.local/runtime/node-v${pinned}-win-x64/node.exe`);
const executable = process.platform === "win32" && fs.existsSync(bundled) ? bundled : process.execPath;
const environment = { ...process.env, ...settings, SMTP_HOST: "", SMTP_FROM: "", FX_PROVIDER: "DISABLED" };
const api = spawn(executable, ["--import", "tsx", "src/server.ts"], { cwd: path.join(root, "apps/api"), env: { ...environment, NODE_ENV: "development", PORT: "4000" }, stdio: "inherit", windowsHide: true });
const web = spawn(executable, [path.join(root, "apps/web/node_modules/next/dist/bin/next"), "start", "apps/web", "--port", "3000"], { cwd: root, env: { ...environment, NODE_ENV: "production" }, stdio: "inherit", windowsHide: true });
for (const child of [api, web]) child.once("error", error => { console.error(error.message); api.kill(); web.kill(); process.exitCode = 1; });
for (const child of [api, web]) child.once("exit", code => { if (code) { api.kill(); web.kill(); process.exitCode = code; } });
process.once("SIGINT", () => { api.kill(); web.kill(); }); process.once("SIGTERM", () => { api.kill(); web.kill(); });
