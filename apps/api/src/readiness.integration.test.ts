import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

test("readiness verifies PostgreSQL and removes draining replicas from service", async () => {
  assert.match(new URL(process.env["TEST_DATABASE_URL"]!).searchParams.get("schema") ?? "", /^fp_test_[a-z0-9_]+$/);
  const { database } = await import("./database.js");
  const { createApp } = await import("./app.js");
  const { serviceState } = await import("./service-state.js");
  const server = createServer(createApp());
  try {
    server.listen(0, "127.0.0.1"); await once(server, "listening");
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    assert.equal((await fetch(`${base}/ready`)).status, 200);
    serviceState.draining = true;
    assert.equal((await fetch(`${base}/ready`)).status, 503);
    assert.equal((await fetch(`${base}/health`)).status, 200);
    const headers = (await fetch(`${base}/health`)).headers;
    assert.equal(headers.get("x-content-type-options"), "nosniff");
    assert.equal(headers.get("x-frame-options"), "DENY");
    const rejection = await fetch(`${base}/api/partner-registration`, { method: "POST",
      headers: { origin: "https://untrusted.example.invalid", "content-type": "application/json" }, body: "{}" });
    assert.equal(rejection.status, 403);
  } finally {
    serviceState.draining = false;
    await new Promise<void>((resolve) => server.close(() => resolve())); await database.$disconnect();
  }
});
