import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";

const root = fileURLToPath(new URL("../", import.meta.url));
const id = `fp-clean-${randomBytes(8).toString("hex")}`;
const candidate = process.env.CLEAN_LAUNCH_IMAGE?.trim();
const image = candidate || `${id}:latest`;
const postgres = `${id}-db`;
const api = `${id}-api`;
const web = `${id}-web`;
const worker = `${id}-worker`;
const password = randomBytes(24).toString("hex");
const databaseUrl = `postgresql://launch_check:${password}@${postgres}:5432/launch_check`;
const containers = [];
let networkCreated = false;
let imageBuilt = false;

function docker(args, options = {}) {
  return spawnSync("docker", args, { cwd: root, encoding: "utf8", timeout: 45000, ...options });
}

function run(args, options) {
  const result = docker(args, options);
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr?.trim() || `Docker ${args[0]} exited with ${result.status}.`);
  return result.stdout?.trim() ?? "";
}

function start(name, imageName, environment, command = [], options = []) {
  run(["run", "--detach", "--name", name, "--network", id,
    ...options,
    ...Object.entries(environment).flatMap(([key, value]) => ["--env", `${key}=${value}`]),
    imageName, ...command]);
  containers.push(name);
}

async function waitUntil(label, probe, timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs;
  do {
    if (probe()) return;
    await sleep(500);
  } while (Date.now() < deadline);
  throw new Error(`${label} did not become ready.`);
}

const sql = (statement) => run(["exec", "-i", postgres, "psql", "-X", "-A", "-t", "-F", "|",
  "-U", "launch_check", "-d", "launch_check", "-v", "ON_ERROR_STOP=1"], { input: statement });

function assertDatabaseDefaults(allowed) {
  const nonempty = sql(`
    SELECT format('SELECT %L, count(*) FROM %I.%I HAVING count(*) > 0;', tablename, schemaname, tablename)
    FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename
    \\gexec
  `).split(/\r?\n/).filter(Boolean);
  const tables = nonempty.map(row => row.split("|")[0]);
  assert.ok(tables.includes("_prisma_migrations"), "Fresh database contains migration history.");
  assert.deepEqual(tables.filter(table => !allowed.includes(table)), [], "Unexpected populated tables on a fresh launch.");
  assert.equal(sql("SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NULL;"), "0");
}

function fetchFrom(container, path, port) {
  const code = `const response = await fetch(${JSON.stringify(`http://127.0.0.1:${port}${path}`)}, { signal: AbortSignal.timeout(10000) });
    console.log(JSON.stringify({ status: response.status, body: await response.text() }));`;
  return JSON.parse(run(["exec", container, "node", "--input-type=module", "-e", code]));
}

try {
  if (!candidate) {
    run(["build", "--file", "deploy/Dockerfile", "--tag", image, "."], { stdio: "inherit", timeout: 900000 });
    imageBuilt = true;
  }
  run(["run", "--rm", "--network", "none", "--entrypoint", "node", image, "-e", `
    const fs = require("node:fs"), assert = require("node:assert/strict");
    for (const path of ["fixtures", "apps/web/public/demo-tour-photos", "scripts/seed-statement-test1-full-cases.mjs"]) {
      assert.equal(fs.existsSync(path), false, "Fixture shipped in the image at " + path);
    }
    assert.equal(fs.readdirSync("apps/api/dist/scripts").some(name => name.startsWith("seed-")), false);
    assert.ok(fs.existsSync("apps/api/assets/tour-photo-credits.json"), "Photo attribution manifest is available.");
  `]);
  console.log("Production image excludes fixture media and seed commands.");

  run(["network", "create", "--internal", id]);
  networkCreated = true;
  start(postgres, "postgres:18.7-alpine3.23@sha256:339a86bf416979bb4d3d2e30a1f9e096e7302564faff4151b804cf53463059d5", {
    POSTGRES_DB: "launch_check", POSTGRES_USER: "launch_check", POSTGRES_PASSWORD: password,
  });
  await waitUntil("PostgreSQL", () => docker(["exec", postgres, "pg_isready", "-h", "127.0.0.1",
    "-U", "launch_check", "-d", "launch_check"]).status === 0);
  run(["run", "--rm", "--network", id, "--env", `DATABASE_URL=${databaseUrl}`, image,
    "node", "packages/database/node_modules/prisma/build/index.js", "migrate", "deploy", "--config", "packages/database/prisma7.config.ts"],
    { stdio: "inherit", timeout: 180000 });

  const defaults = ["_prisma_migrations", "booking_reference_counters", "localization_revisions", "platform_languages", "settlement_currencies"];
  assertDatabaseDefaults(defaults);

  const apiEnv = {
    NODE_ENV: "production", DATABASE_URL: databaseUrl, HOST: "0.0.0.0", PORT: "4000",
    BETTER_AUTH_URL: "https://portal.example.invalid", WEB_ORIGIN: "https://portal.example.invalid",
    BETTER_AUTH_SECRET: randomBytes(32).toString("base64url"),
    DOCUMENT_STORAGE_DRIVER: "filesystem", DOCUMENT_PRIVATE_DIR: "/app-data/private-documents",
    DOCUMENT_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
    DATA_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
    SMTP_HOST: "127.0.0.1", SMTP_PORT: "1", SMTP_FROM: "launch-check@example.invalid", SMTP_REQUIRE_TLS: "true",
    API_RUN_JOBS: "false", FX_PROVIDER: "DISABLED", ENABLE_MAIL_TEST_SCENARIOS: "false",
  };
  start(api, image, apiEnv, ["node", "apps/api/dist/server.js"]);
  start(worker, image, apiEnv, ["node", "apps/api/dist/worker.js"], ["--cpus", "0.5", "--memory", "512m"]);
  start(web, image, { API_INTERNAL_URL: `http://${api}:4000`, BETTER_AUTH_URL: apiEnv.BETTER_AUTH_URL, WEB_ORIGIN: apiEnv.WEB_ORIGIN },
    ["node", "apps/web/node_modules/next/dist/bin/next", "start", "apps/web", "--hostname", "0.0.0.0", "--port", "3000"]);

  await waitUntil("API", () => docker(["exec", api, "node", "-e",
    "fetch('http://127.0.0.1:4000/ready').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]).status === 0);
  await waitUntil("Web", () => docker(["exec", web, "node", "-e",
    "fetch('http://127.0.0.1:3000/login').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]).status === 0);
  await waitUntil("Worker", () => docker(["exec", worker, "node", "apps/api/dist/scripts/check-operations.js", "--worker-only"]).status === 0, 60000);

  for (const route of ["/api/public/catalog/trips", "/api/public/catalog/photo-credits"]) {
    const response = fetchFrom(api, route, 4000);
    assert.equal(response.status, 200, route);
    assert.deepEqual(JSON.parse(response.body).data, [], route);
  }
  for (const route of ["/login", "/register", "/two-factor", "/complete-profile", "/reset-password", "/photo-credits"]) {
    const response = fetchFrom(web, route, 3000);
    assert.equal(response.status, 200, route);
    assert.doesNotMatch(response.body, /250\+ verified travel partners|500\+ Verified Tours|Verified within 24 hours|Live Dispatch • FP-2026-CAI|Nile Crest Travel|\/demo-tour-photos\//i, route);
  }
  assert.equal(fetchFrom(web, "/demo-tour-photos/transfer.webp", 3000).status, 404);
  assertDatabaseDefaults([...defaults, "auth_rate_limits", "operational_job_states", "runtime_leases"]);
  console.log("Fresh migrations, worker startup, empty catalog and clean public pages verified in the release image.");
} finally {
  for (const container of containers.reverse()) docker(["rm", "--force", "--volumes", container]);
  if (networkCreated) docker(["network", "rm", id]);
  if (imageBuilt) docker(["image", "rm", image]);
}
