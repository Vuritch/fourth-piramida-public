import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";

test("global API limit covers unmatched routes before parsing and leaves health probes available", async () => {
  assert.match(new URL(process.env["TEST_DATABASE_URL"]!).searchParams.get("schema")!, /^fp_test_[a-z0-9_]+$/);
  process.env["API_RATE_LIMIT_PER_MINUTE"] = "2";
  const { createApp } = await import("./app.js");
  const { database } = await import("./database.js");
  await database.authRateLimit.deleteMany();
  const server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing HTTP address.");
  const base = `http://127.0.0.1:${address.port}`;
  try {
    assert.equal((await fetch(`${base}/api/missing`)).status, 404);
    assert.equal((await fetch(`${base}/api/missing`)).status, 404);
    const limited = await fetch(`${base}/api/missing`, { headers: { "x-forwarded-for": "203.0.113.99" } });
    assert.equal(limited.status, 429); assert.ok(Number(limited.headers.get("retry-after")) > 0);
    assert.equal((await limited.json() as { error: string }).error, "RATE_LIMITED");
    assert.equal((await fetch(`${base}/health`)).status, 200);
  } finally { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); await database.$disconnect(); }
});
