import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";

const root = fileURLToPath(new URL("../", import.meta.url));
const settings = {};
createRequire(new URL("../packages/database/package.json", import.meta.url))("dotenv").config({ path: path.join(root, ".env"), processEnv: settings, quiet: true });
const plan = JSON.parse(fs.readFileSync(path.join(root, ".local/massive-demo/preparation.json"), "utf8"));
const url = new URL(settings.DATABASE_URL);
if (![plan.sourceSchema, plan.targetSchema].includes(url.searchParams.get("schema"))) throw Error("The active database changed.");
url.searchParams.set("schema", plan.targetSchema);
const pinned = fs.readFileSync(path.join(root, ".nvmrc"), "utf8").trim();
const bundled = path.join(root, ".local/runtime", `node-v${pinned}-win-x64/node.exe`);
const executable = process.platform === "win32" && fs.existsSync(bundled) ? bundled : process.execPath;
const child = spawn(executable, ["--import", pathToFileURL(path.join(root, "apps/api/node_modules/tsx/dist/loader.mjs")).href, path.join(root, "apps/api/src/scripts/seed-massive-project.ts"), ...process.argv.slice(2)], {
  cwd: root, stdio: "inherit", windowsHide: true,
  env: { ...process.env, DATABASE_URL: url.href, NODE_ENV: "development", ALLOW_LOCAL_SAMPLE_SEED: "true", API_RUN_JOBS: "false", SMTP_HOST: "", SMTP_FROM: "", FX_PROVIDER: "DISABLED", MASSIVE_DEMO_DIR: path.join(root, ".local/massive-demo") },
});
child.once("error", error => { console.error(error.message); process.exitCode = 1; });
child.once("exit", code => { process.exitCode = code ?? 1; });
