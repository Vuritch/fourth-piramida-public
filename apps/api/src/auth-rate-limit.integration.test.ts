import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";

const testUrl = process.env["TEST_DATABASE_URL"];
const schema = testUrl ? new URL(testUrl).searchParams.get("schema") : null;
const isolated = Boolean(schema && /^fp_test_[a-z0-9_]+$/.test(schema));

test("authentication limits consume atomically across concurrent requests", { skip: !isolated }, async () => {
  if (!testUrl) throw new Error("An isolated TEST_DATABASE_URL is required.");
  process.env["DATABASE_URL"] = testUrl;
  const { consumeAuthRateLimit } = await import("./auth-rate-limit.js");
  const key = `test:${randomUUID()}`;
  const results = await Promise.all(Array.from({ length: 20 }, () =>
    consumeAuthRateLimit(key, { window: 60, max: 5 })));
  assert.equal(results.filter((result) => result.allowed).length, 5);
  assert.equal(results.filter((result) => !result.allowed).length, 15);
  assert.ok(results.every((result) => result.allowed ? result.retryAfter === null :
    result.retryAfter !== null && result.retryAfter > 0 && result.retryAfter <= 61));
});

test("partner registration rejects requests after its shared hourly limit", { skip: !isolated }, async () => {
  if (!testUrl) throw new Error("An isolated TEST_DATABASE_URL is required.");
  process.env["DATABASE_URL"] = testUrl;
  const { database } = await import("./database.js");
  const key = createHash("sha256").update("fourth-piramida:auth-rate-limit:partner-registration:127.0.0.1")
    .digest("hex");
  await database.authRateLimit.deleteMany({ where: { key } });
  const { createApp } = await import("./app.js");
  const server = createServer(createApp());
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address() as AddressInfo;
    const url = `http://127.0.0.1:${address.port}/api/partner-registration`;
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" },
        body: "{}" });
      assert.equal(response.status, 400);
    }
    const blocked = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    assert.equal(blocked.status, 429);
    assert.equal((await blocked.json() as { error: string }).error, "RATE_LIMITED");
    assert.ok(Number(blocked.headers.get("retry-after")) > 0);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await database.authRateLimit.deleteMany({ where: { key } });
  }
});
