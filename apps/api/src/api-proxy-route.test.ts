import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";

test("generated proxy routes encode parameters and preserve queries and method contracts", async () => {
  const { createApiProxyRoute } = await import(new URL("../../web/lib/api-proxy-route.ts", import.meta.url).href);
  const previous = process.env["API_INTERNAL_URL"];
  let upstreamCalls = 0;
  const server = createServer((request, response) => {
    upstreamCalls++; response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ data: { path: request.url, method: request.method, cookie: request.headers.cookie, privateHeader: request.headers["x-private"] ?? null, replyToId: request.headers["x-reply-to-id"] } }));
  });
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  const address = server.address(); if (!address || typeof address === "string") throw new Error("Missing address.");
  process.env["API_INTERNAL_URL"] = `http://127.0.0.1:${address.port}`;
  const request = { method: "GET", headers: new Headers({ cookie: "test=fixture", "x-private": "must-not-forward", "x-reply-to-id": "00000000-0000-4000-8000-000000000001" }),
    nextUrl: new URL("http://localhost/api/platform/statements/placeholder?paged=1&limit=50&search=EUR"), signal: new AbortController().signal };
  try {
    const route = createApiProxyRoute("/api/platform/statements/[statementId]");
    const response = await route(request, { params: Promise.resolve({ statementId: "A + B" }) });
    assert.equal(response.status, 200);
    const result = await response.json() as { data: { path: string; method: string; cookie: string; privateHeader: null; replyToId: string } };
    assert.equal(result.data.path, "/api/platform/statements/A%20%2B%20B?paged=1&limit=50&search=EUR");
    assert.equal(result.data.method, "GET"); assert.equal(result.data.cookie, "test=fixture"); assert.equal(result.data.privateHeader, null);
    assert.equal(result.data.replyToId, "00000000-0000-4000-8000-000000000001");
    assert.equal((await route(request, { params: Promise.resolve({ statementId: "../other" }) })).status, 400);
    assert.equal(upstreamCalls, 1);
  } finally {
    if (previous === undefined) delete process.env["API_INTERNAL_URL"]; else process.env["API_INTERNAL_URL"] = previous;
    server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("the web proxy preserves bodyless success and cache responses", async () => {
  const { proxyRequest } = await import(new URL("../../web/lib/internal-api-proxy.ts", import.meta.url).href);
  const previous = process.env["API_INTERNAL_URL"];
  const server = createServer((request, response) => {
    response.statusCode = Number(request.url?.slice(1) ?? 204); response.end();
  });
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  const address = server.address(); if (!address || typeof address === "string") throw new Error("Missing address.");
  process.env["API_INTERNAL_URL"] = `http://127.0.0.1:${address.port}`;
  try {
    for (const status of [204, 205, 304]) {
      const response = await proxyRequest({ method: "GET", headers: new Headers(), nextUrl: new URL("http://localhost/test"), signal: new AbortController().signal }, `/${status}`);
      assert.equal(response.status, status); assert.equal(response.body, null);
    }
  } finally {
    if (previous === undefined) delete process.env["API_INTERNAL_URL"]; else process.env["API_INTERNAL_URL"] = previous;
    server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("MEET-01: proxy redacts secret tokens from paths and queries while preserving diagnostic connection codes and abort distinctions", async () => {
  const { proxyRequest } = await import(new URL("../../web/lib/internal-api-proxy.ts", import.meta.url).href);
  const previous = process.env["API_INTERNAL_URL"];
  process.env["API_INTERNAL_URL"] = "http://127.0.0.1:59999"; // port with no listener

  const originalError = console.error;
  const originalWarn = console.warn;
  const errorLogs: string[] = [];
  const warnLogs: string[] = [];
  console.error = (...args: unknown[]) => errorLogs.push(args.map(String).join(" "));
  console.warn = (...args: unknown[]) => warnLogs.push(args.map(String).join(" "));

  try {
    const sensitiveTokens = [
      { path: "/api/auth/reset-password/SECRET_PASSWORD_RESET_TOKEN_2026?token=QUERY_SECRET", token: "SECRET_PASSWORD_RESET_TOKEN_2026" },
      { path: "/api/auth/verify-email/SECRET_EMAIL_VERIFY_TOKEN_XYZ", token: "SECRET_EMAIL_VERIFY_TOKEN_XYZ" },
      { path: "/api/partner-invitations/acceptance/SECRET_INVITATION_ACCEPT_TOKEN", token: "SECRET_INVITATION_ACCEPT_TOKEN" },
    ];

    for (const item of sensitiveTokens) {
      errorLogs.length = 0;
      const request = {
        method: "GET",
        headers: new Headers(),
        nextUrl: new URL(`http://localhost${item.path}`),
        signal: new AbortController().signal,
      };
      const response = await proxyRequest(request as any, item.path);
      assert.equal(response.status, 502);
      const lastLog = errorLogs.at(-1) ?? "";
      assert.ok(!lastLog.includes(item.token), `Sensitive token leaked in log: ${lastLog}`);
      assert.ok(!lastLog.includes("QUERY_SECRET"), `Query parameter leaked in log: ${lastLog}`);
      assert.ok(lastLog.includes("ECONNREFUSED"), `Expected connection code preserved: ${lastLog}`);
      assert.ok(lastLog.includes("[redacted]"), `Expected [redacted] in path: ${lastLog}`);
    }

    // Client abort
    const abortController = new AbortController();
    abortController.abort();
    const abortRequest = {
      method: "POST",
      headers: new Headers(),
      nextUrl: new URL("http://localhost/api/platform/bookings"),
      signal: abortController.signal,
    };
    errorLogs.length = 0;
    warnLogs.length = 0;
    const abortResponse = await proxyRequest(abortRequest as any, "/api/platform/bookings");
    assert.equal(abortResponse.status, 408);
    assert.equal(errorLogs.length, 0, "Client abort must not be logged as error outage");
    assert.ok(warnLogs.at(-1)?.includes("CLIENT_ABORTED"), "Client abort logged with CLIENT_ABORTED kind");
  } finally {
    console.error = originalError;
    console.warn = originalWarn;
    if (previous === undefined) delete process.env["API_INTERNAL_URL"]; else process.env["API_INTERNAL_URL"] = previous;
  }
});
