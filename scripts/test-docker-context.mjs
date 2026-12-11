import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";

test("sanitized Compose templates keep the standalone and shared-host ports separate", { timeout: 30000 }, () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fp-compose-config-"));
  try {
    for (const [source, target] of [["compose.production.yaml", "compose.production.yaml"], ["compose.shared-host.yaml", "compose.shared-host.yaml"], ["Caddyfile", "Caddyfile"],
      [".env.example", ".env.production"], ["api.env.example", ".env.api"], ["worker.env.example", ".env.worker"],
      ["web.env.example", ".env.web"], ["migrate.env.example", ".env.migrate"]]) {
      fs.copyFileSync(new URL(`../deploy/${source}`, import.meta.url), path.join(root, target));
    }
    const base = ["compose", "--env-file", path.join(root, ".env.production"), "-f", path.join(root, "compose.production.yaml")];
    const shared = [...base, "-f", path.join(root, "compose.shared-host.yaml")];
    const resolveConfig = (args, env = {}) => JSON.parse(execFileSync("docker", [...args, "config", "--format", "json"], {
      encoding: "utf8", windowsHide: true, timeout: 10000, env: { ...process.env, COMPOSE_PROFILES: "", ...env },
    }));
    const standalone = resolveConfig(base);
    assert.deepEqual(Object.keys(standalone.services).sort(), ["api", "edge", "migrate", "postgres", "web", "worker"]);
    assert.deepEqual(standalone.services.edge.ports.map(port => port.published).sort(), ["443", "443", "80"]);
    assert.equal(standalone.services.web.ports, undefined);

    const sharedHost = resolveConfig(shared, { HOST_WEB_PORT: "13001" });
    assert.equal(sharedHost.services.edge, undefined);
    assert.deepEqual(Object.keys(sharedHost.services).sort(), ["api", "migrate", "postgres", "web", "worker"]);
    assert.equal(Object.values(sharedHost.services).reduce((bytes, service) => bytes + Number(service.mem_limit), 0), 3.5 * 1024 ** 3);
    const publishedPorts = Object.entries(sharedHost.services).flatMap(([name, service]) =>
      (service.ports ?? []).map(({ host_ip, published, target }) => [name, host_ip, published, target]));
    assert.deepEqual(publishedPorts, [["web", "127.0.0.1", "13001", 3000]]);
    const sharedWithEdgeProfile = resolveConfig([...shared, "--profile", "bundled-edge"], { HOST_WEB_PORT: "13001" });
    assert.equal(sharedWithEdgeProfile.services.edge.ports?.length ?? 0, 0);
  } finally {
    if (path.dirname(root) === os.tmpdir() && path.basename(root).startsWith("fp-compose-config-")) fs.rmSync(root, { recursive: true });
  }
});

test("Docker exclusions survive environment-template exceptions while required source remains available", { timeout: 60000 }, () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fp-docker-context-")), tag = `fp-context-test-${randomUUID()}`;
  const required = [".npmrc", ".env.example", "deploy/.env.example", "deploy/api.env.example", "deploy/Caddyfile", "apps/web/app/api/platform/catalog/guide-assignments/coverage/route.ts", "apps/web/app/uploads/products/[filename]/route.ts"];
  const forbidden = [".env", "deploy/.env.api", "deploy/api.env.local", "apps/api/.envrc", "apps/api/.auth/storage.json", "apps/api/.data/guests.json", "apps/api/certs/local.key", "artifacts/baseline/deploy/.env.example", ".local/copy/deploy/.env.example", "artifacts/financial.json", ".data/guests.json", "apps/api/private.log", "apps/web/tsconfig.tsbuildinfo", "backups/data.dump", "apps/web/public/uploads/products/seed-private-photo.webp", "deploy/snapshot.fpbackup", "deploy/snapshot.fpbackup.partial", "deploy/.storage-backup.lock"];
  const run = (args, options = {}) => execFileSync("docker", args, { encoding: "utf8", windowsHide: true, timeout: 40000, maxBuffer: 2 * 1024 * 1024, ...options });
  let container;
  try {
    fs.copyFileSync(new URL("../.dockerignore", import.meta.url), path.join(root, ".dockerignore"));
    fs.writeFileSync(path.join(root, "Dockerfile"), "FROM scratch\nCOPY . /snapshot\n");
    for (const name of [...required, ...forbidden]) { fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true }); fs.writeFileSync(path.join(root, name), "synthetic context fixture"); }
    run(["build", "--quiet", "-t", tag, root]); container = run(["create", tag, "/not-started"]).trim();
    assert.match(container, /^[a-f0-9]{64}$/);
    const archive = path.join(root, "image.tar"); run(["export", "--output", archive, container]);
    const entries = execFileSync("tar", ["-tf", archive], { encoding: "utf8", windowsHide: true }).split(/\r?\n/);
    for (const name of required) assert.ok(entries.includes(`snapshot/${name}`), `Required file lost: ${name}`);
    for (const name of forbidden) assert.equal(entries.includes(`snapshot/${name}`), false, `Private/generated file included: ${name}`);
    for (const directory of ["artifacts", ".local", ".data", "backups"]) assert.equal(entries.includes(`snapshot/${directory}/`), false, `Excluded parent resurrected: ${directory}`);
  } finally {
    if (container && /^[a-f0-9]{64}$/.test(container)) { try { run(["rm", container]); } catch {} }
    try { run(["image", "rm", tag]); } catch {}
    if (path.dirname(root) === os.tmpdir() && path.basename(root).startsWith("fp-docker-context-")) fs.rmSync(root, { recursive: true });
  }
});
