import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";

// These HTTP tests do not connect to PostgreSQL, but app initialization needs
// well-formed configuration when a developer or CI runner has no local .env.
process.env["DATABASE_URL"] ??=
  "postgresql://test:test@127.0.0.1:5433/fourth_piramida_test";
process.env["BETTER_AUTH_SECRET"] ??=
  "test-only-better-auth-secret-000000000000";
process.env["BETTER_AUTH_URL"] ??= "http://localhost:4000";
process.env["WEB_ORIGIN"] ??= "http://localhost:3000";

const { createApp } = await import("./app.js");

async function withAppServer<T>(
  run: (baseUrl: string) => Promise<T>,
): Promise<T> {
  // Unit route/auth checks have no database. Real durable throttling is exercised by its integration test.
  const server = createServer(createApp({ rateLimiter: (_request, _response, next) => next() }));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const address = server.address() as AddressInfo;
    return await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      });
    });
  }
}

test("health responses include a request identifier", async () => {
  await withAppServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/health`);

    assert.equal(response.status, 200);
    assert.match(response.headers.get("x-request-id") ?? "", /^[0-9a-f-]{36}$/);
    assert.deepEqual(await response.json(), {
      service: "fourth-piramida-api",
      status: "ok",
    });
  });
});

test("unknown API paths return JSON with the request identifier", async () => {
  await withAppServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/not-a-route`);
    const payload = await response.json() as Record<string, unknown>;

    assert.equal(response.status, 404);
    assert.match(response.headers.get("content-type") ?? "", /application\/json/);
    assert.equal(payload["error"], "NOT_FOUND");
    assert.equal(payload["requestId"], response.headers.get("x-request-id"));
  });
});

test("malformed JSON returns a safe validation response", async () => {
  await withAppServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/platform/partners`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{",
    });
    const payload = await response.json() as Record<string, unknown>;

    assert.equal(response.status, 400);
    assert.equal(payload["error"], "INVALID_JSON");
    assert.equal(payload["requestId"], response.headers.get("x-request-id"));
    assert.equal(JSON.stringify(payload).includes("SyntaxError"), false);
  });
});

test("oversized JSON returns a safe size error", async () => {
  await withAppServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/platform/partners`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "x".repeat(1_100_000) }),
    });
    const payload = await response.json() as Record<string, unknown>;

    assert.equal(response.status, 413);
    assert.equal(payload["error"], "PAYLOAD_TOO_LARGE");
    assert.equal(payload["requestId"], response.headers.get("x-request-id"));
  });
});

test("large translation imports reach authentication under the catalog size limit", async () => {
  await withAppServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/platform/languages/ar/import`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "x".repeat(1_100_000) }),
    });
    const payload = await response.json() as Record<string, unknown>;

    assert.equal(response.status, 401);
    assert.equal(payload["error"], "UNAUTHENTICATED");
  });
});

test("product content routes require a real authenticated Platform Admin", async () => {
  await withAppServer(async (baseUrl) => {
    const productId = "01995c4a-3e81-7000-8000-000000000001";
    const response = await fetch(
      `${baseUrl}/api/platform/catalog/products/${productId}/translations`,
    );
    const payload = await response.json() as Record<string, unknown>;

    assert.equal(response.status, 401);
    assert.equal(payload["error"], "UNAUTHENTICATED");
  });
});

test("settlement currency routes require a real authenticated Platform Admin", async () => {
  await withAppServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/platform/finance/currencies`);
    const payload = await response.json() as Record<string, unknown>;
    assert.equal(response.status, 401);
    assert.equal(payload["error"], "UNAUTHENTICATED");
  });
});

test("dispute routes require an authenticated role before exposing case lists", async () => {
  await withAppServer(async (baseUrl) => {
    for (const path of ["/api/platform/disputes", "/api/partner/disputes"]) {
      const response = await fetch(`${baseUrl}${path}`);
      const payload = await response.json() as Record<string, unknown>;
      assert.equal(response.status, 401);
      assert.equal(payload["error"], "UNAUTHENTICATED");
    }
  });
});

test("the global audit center requires an authenticated Platform Admin", async () => {
  await withAppServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/platform/audit/events`);
    const payload = await response.json() as Record<string, unknown>;
    assert.equal(response.status, 401);
    assert.equal(payload["error"], "UNAUTHENTICATED");
  });
});
