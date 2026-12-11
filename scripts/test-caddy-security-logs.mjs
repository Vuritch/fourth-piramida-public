import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import assert from "node:assert/strict";

const CADDY_PORT = 8089;
const HEALTHY_UPSTREAM_PORT = 19283;
const UNREACHABLE_UPSTREAM_PORT = 19284; // nothing listening
const CONTAINER_NAME = "caddy-sec-regression-test";

const FICTIONAL_SECRETS = [
  "HEALTHY_RESET_PATH_TOKEN_111",
  "HEALTHY_QUERY_TOKEN_222",
  "healthy-referer-secret-333",
  "HEALTHY_INVITE_TOKEN_444",
  "HEALTHY_OP_TOKEN_555",
  "FAILURE_RESET_PATH_TOKEN_666",
  "FAILURE_QUERY_TOKEN_777",
  "failure-referer-secret-888",
  "FAILURE_INVITE_TOKEN_999",
  "FAILURE_OP_TOKEN_000",
];

async function run() {
  console.log("Starting Caddy security logging regression check...");

  // 1. Start mock healthy upstream HTTP server
  const healthyServer = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ status: "ok", path: req.url }));
  });

  await new Promise((resolve) => healthyServer.listen(HEALTHY_UPSTREAM_PORT, "0.0.0.0", resolve));
  console.log(`Healthy mock upstream listening on port ${HEALTHY_UPSTREAM_PORT}`);

  // 2. Read production deploy/Caddyfile and adjust domain & upstreams for test container
  const rawCaddyfile = fs.readFileSync(path.resolve("deploy/Caddyfile"), "utf8");
  const testCaddyfile = rawCaddyfile
    .replace("{$APP_DOMAIN}", `:${CADDY_PORT}`)
    .replace(/web:3000/g, `host.docker.internal:${HEALTHY_UPSTREAM_PORT}`);

  const testCaddyfilePath = path.resolve("test-caddyfile-regression");
  fs.writeFileSync(testCaddyfilePath, testCaddyfile, "utf8");

  // Clean up any stale container
  try {
    execSync(`docker rm -f ${CONTAINER_NAME}`, { stdio: "ignore" });
  } catch {}

  console.log("Spawning the pinned Caddy container...");
  execSync(
    `docker run -d --name ${CONTAINER_NAME} -p ${CADDY_PORT}:${CADDY_PORT} --add-host=host.docker.internal:host-gateway -v "${testCaddyfilePath}:/etc/caddy/Caddyfile" -e ACME_EMAIL=admin@test.local caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0`,
    { stdio: "inherit" }
  );

  await new Promise((r) => setTimeout(r, 2000));

  try {
    // Phase 1: Healthy upstream requests
    console.log("Executing Phase 1 (Healthy upstream requests)...");
    await fetch(`http://localhost:${CADDY_PORT}/api/auth/reset-password/${FICTIONAL_SECRETS[0]}?callbackURL=http%3A%2F%2Flocalhost%3A3000&token=${FICTIONAL_SECRETS[1]}`, {
      headers: { Referer: `https://example.com/${FICTIONAL_SECRETS[2]}` },
    });
    await fetch(`http://localhost:${CADDY_PORT}/accept-invitation?token=${FICTIONAL_SECRETS[3]}`, {
      headers: { Referer: `https://example.com/${FICTIONAL_SECRETS[2]}` },
    });
    await fetch(`http://localhost:${CADDY_PORT}/api/bookings?token=${FICTIONAL_SECRETS[4]}&code=sample_code`, {
      headers: { Referer: `https://example.com/${FICTIONAL_SECRETS[2]}` },
    });

    // Close healthy server to force upstream unreachable (502 Bad Gateway)
    await new Promise((resolve) => healthyServer.close(resolve));
    console.log("Healthy server closed. Upstream is now unreachable.");

    // Phase 2: Unreachable upstream requests
    console.log("Executing Phase 2 (Unreachable upstream failure requests)...");
    const failResp1 = await fetch(`http://localhost:${CADDY_PORT}/api/auth/reset-password/${FICTIONAL_SECRETS[5]}?callbackURL=http%3A%2F%2Flocalhost%3A3000&token=${FICTIONAL_SECRETS[6]}`, {
      headers: { Referer: `https://example.com/${FICTIONAL_SECRETS[7]}` },
    });
    assert.equal(failResp1.status, 502, "Expected 502 Bad Gateway on unreachable upstream");

    const failResp2 = await fetch(`http://localhost:${CADDY_PORT}/accept-invitation?token=${FICTIONAL_SECRETS[8]}`, {
      headers: { Referer: `https://example.com/${FICTIONAL_SECRETS[7]}` },
    });
    assert.equal(failResp2.status, 502, "Expected 502 Bad Gateway on unreachable upstream");

    const failResp3 = await fetch(`http://localhost:${CADDY_PORT}/api/bookings?token=${FICTIONAL_SECRETS[9]}`, {
      headers: { Referer: `https://example.com/${FICTIONAL_SECRETS[7]}` },
    });
    assert.equal(failResp3.status, 502, "Expected 502 Bad Gateway on unreachable upstream");

    await new Promise((r) => setTimeout(r, 1000));

    // 3. Collect and verify logs
    console.log("Inspecting Caddy container logs...");
    const logs = execSync(`docker logs ${CONTAINER_NAME}`, { encoding: "utf8" });

    // Assert zero leak of any fictional secret
    for (const secret of FICTIONAL_SECRETS) {
      assert.ok(
        !logs.includes(secret),
        `CRITICAL SECURITY LEAK: Fictional secret "${secret}" was found in Caddy logs!`
      );
    }
    console.log("✔ Zero fictional secrets leaked across all logs (access + error).");

    // Assert sensitive auth masking was applied
    assert.ok(logs.includes("[REDACTED_AUTH_ENDPOINT]"), "Expected [REDACTED_AUTH_ENDPOINT] in logs");
    assert.ok(logs.includes("[REDACTED]"), "Expected [REDACTED] in logs");
    console.log("✔ Redaction placeholders verified.");

    // Assert error log and status diagnostics are present
    assert.ok(logs.includes("http.log.error.sensitive_log"), "Expected http.log.error.sensitive_log in logs");
    assert.ok(logs.includes('"status":502'), "Expected status 502 in error logs");
    console.log("✔ Useful error diagnostics and HTTP 502 status preserved.");

    console.log("ALL CADDY REGRESSION CHECKS PASSED!");
  } finally {
    try {
      execSync(`docker rm -f ${CONTAINER_NAME}`, { stdio: "ignore" });
    } catch {}
    if (fs.existsSync(testCaddyfilePath)) {
      fs.unlinkSync(testCaddyfilePath);
    }
  }
}

run().catch((err) => {
  console.error("Caddy regression check failed:", err);
  process.exit(1);
});
