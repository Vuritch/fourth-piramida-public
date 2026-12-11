import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";

const { readApiData, apiFetch, fetchApiResponse, fetchApiPageResponse, ApiRequestError, requestErrorMessage } = await import(new URL("../../web/lib/api-fetch.ts", import.meta.url).href);
function isApiError(error: unknown): error is Error & { status: number; requestId: string | null; retryAfter: string | null } {
  return error instanceof ApiRequestError;
}
const json = (value: unknown, status = 200, headers = {}) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json", ...headers } });

function browser(context: TestContext) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { location: { origin: "http://local.invalid" }, dispatchEvent() {} } });
  context.after(() => { if (previous) Object.defineProperty(globalThis, "window", previous); else Reflect.deleteProperty(globalThis, "window"); });
}

test("six file downloads wait for body completion within two browser transfer slots", async context => {
  browser(context);
  let active = 0, maximum = 0;
  context.mock.method(globalThis, "fetch", async () => {
    active++; maximum = Math.max(maximum, active);
    return new Response(new ReadableStream({ start(controller) {
      controller.enqueue(new TextEncoder().encode("private-original"));
      setTimeout(() => { active--; controller.close(); }, 30);
    } }));
  });
  const results = await Promise.all(Array.from({ length: 6 }, async (_, i) => (await fetchApiResponse(`/api/partner/bookings/drafts/${i}/documents/file`)).text()));
  assert.deepEqual(results, Array(6).fill("private-original")); assert.equal(maximum, 2); assert.equal(active, 0);
});

test("only pre-handler DOCUMENTS_BUSY permits an upload retry; ambiguous upload failure stays manual", async context => {
  browser(context);
  for (const code of ["DOCUMENTS_BUSY", "STORAGE_UNAVAILABLE"]) {
    let calls = 0;
    context.mock.method(globalThis, "fetch", async () => ++calls === 1 ? json({ error: code }, 503) : json({ data: { uploaded: true } }));
    const result = apiFetch("/api/partner/bookings/receipts", { method: "POST", body: new Blob(["bytes"]) });
    if (code === "DOCUMENTS_BUSY") { assert.deepEqual(await result, { uploaded: true }); assert.equal(calls, 2); }
    else { await assert.rejects(result); assert.equal(calls, 1); }
  }
});

test("safe reads recover from a brief server failure and retain the successful data", async context => {
  let calls = 0;
  context.mock.method(globalThis, "fetch", async () => ++calls === 1 ? json({ message: "An unexpected error occurred." }, 500) : json({ data: { current: true } }));
  assert.deepEqual(await apiFetch("/api/platform/bookings/list"), { current: true });
  assert.equal(calls, 2);
});

test("read retries are bounded and preserve the final support reference", async context => {
  let calls = 0;
  context.mock.method(globalThis, "fetch", async () => json({ message: "An unexpected error occurred." }, 500, { "x-request-id": `failure-${++calls}` }));
  await assert.rejects(apiFetch("/api/platform/overview"), (error: unknown) => {
    assert.equal(calls, 3); assert.equal(requestErrorMessage(error), "The service is temporarily unavailable. Please try again. Support reference: failure-3"); return true;
  });
});

test("read retries recover connection failures but never repeat mutations", async context => {
  for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"]) {
    let calls = 0;
    context.mock.method(globalThis, "fetch", async () => { calls++; if (calls === 1) throw new TypeError("private connection address"); return json({ data: "fresh" }); });
    if (method === "GET") assert.equal(await apiFetch("/api/platform/bookings/submitted", { method }), "fresh");
    else await assert.rejects(apiFetch("/api/platform/bookings/submitted/decision", { method }), /Unable to connect/);
    assert.equal(calls, method === "GET" ? 2 : 1);
  }
});

test("a Request object's POST method cannot be mistaken for a retryable GET", async context => {
  let calls = 0;
  context.mock.method(globalThis, "fetch", async () => { calls++; return json({}, 503); });
  await assert.rejects(fetchApiResponse(new Request("http://example.invalid/api/platform/save", { method: "POST" })), /unavailable/);
  assert.equal(calls, 1);
});

test("only explicit read-only search POST endpoints can recover automatically", async context => {
  for (const path of ["/api/platform/search", "/api/partner/search", "/api/platform/search/approve", "/api/auth/sign-in/email", "/api/platform/bookings/confirm", "https://foreign.invalid/api/platform/search"]) {
    let calls = 0;
    context.mock.method(globalThis, "fetch", async () => ++calls === 1 ? json({}, 503) : json({ data: "fresh" }));
    const request = apiFetch(path, { method: "POST", body: JSON.stringify({ q: "guest" }) });
    const readOnly = path === "/api/platform/search" || path === "/api/partner/search";
    if (readOnly) assert.equal(await request, "fresh"); else await assert.rejects(request);
    assert.equal(calls, readOnly ? 2 : 1);
  }
});

test("access, validation, conflicts and rate limits are never retried automatically", async context => {
  for (const status of [400, 401, 403, 404, 409, 422, 429]) {
    let calls = 0;
    context.mock.method(globalThis, "fetch", async () => { calls++; return json({ message: "Please review the current state" }, status); });
    await assert.rejects(apiFetch("/api/platform/products"), (error: unknown) => isApiError(error) && error.status === status);
    assert.equal(calls, 1);
  }
});

test("a caller abort interrupts retry backoff before any later request", async context => {
  let calls = 0; const controller = new AbortController();
  context.mock.method(globalThis, "fetch", async () => { calls++; setTimeout(() => controller.abort(), 20); return json({}, 503); });
  await assert.rejects(apiFetch("/api/platform/overview", { signal: controller.signal }), (error: unknown) => error instanceof Error && error.name === "AbortError");
  assert.equal(calls, 1);
});

test("retry delays share the original deadline and do not ignore long Retry-After values", async context => {
  let calls = 0;
  context.mock.method(globalThis, "fetch", async () => { calls++; return json({}, 503); });
  await assert.rejects(fetchApiResponse("/api/platform/overview", {}, 30)); assert.equal(calls, 1);
  calls = 0;
  context.mock.method(globalThis, "fetch", async () => { calls++; return json({}, 503, { "retry-after": "60" }); });
  await assert.rejects(fetchApiResponse("/api/platform/overview")); assert.equal(calls, 1);
});

test("support references cannot inject unbounded or unsafe banner text", () => {
  assert.equal(requestErrorMessage(new ApiRequestError("Unavailable", 503, "x".repeat(129), null)), "Unavailable");
  assert.equal(requestErrorMessage(new ApiRequestError("Unavailable", 503, "private\nvalue", null)), "Unavailable");
  assert.equal(requestErrorMessage(new Error("Validation message")), "Validation message");
});

test("public server reads keep their explicit Next revalidation policy", async context => {
  context.mock.method(globalThis, "fetch", async (_url: unknown, options: RequestInit & { next?: { revalidate: number } }) => {
    assert.equal(options.cache, undefined); assert.equal(options.next?.revalidate, 60); return json({ data: [] });
  });
  const init = { next: { revalidate: 60 } } as RequestInit & { next: { revalidate: number } };
  await fetchApiResponse("http://example.invalid/api/public/tours", init);
});

test("public authentication errors keep their explanation rather than claiming an existing session expired", async context => {
  let calls = 0;
  context.mock.method(globalThis, "fetch", async () => { calls++; return json({ message: "Invalid email or password" }, 401); });
  await assert.rejects(fetchApiResponse("/api/auth/sign-in/email", { method: "POST" }), (error: unknown) => isApiError(error) && error.message === "Invalid email or password");
  assert.equal(calls, 1);
});

test("shared fetch rejects expired sessions before old redirect branches and preserves conflict responses", async (context) => {
  context.mock.method(globalThis, "fetch", async () => json({ message: "Expired" }, 401));
  await assert.rejects(fetchApiResponse("/api/platform/partners"), (error: unknown) => isApiError(error) && error.status === 401);
  context.mock.method(globalThis, "fetch", async () => json({ message: "Duplicate", details: { reference: "fixture" } }, 409));
  const response = await fetchApiResponse("/api/partner/bookings");
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { message: "Duplicate", details: { reference: "fixture" } });
});

test("shared fetch rejects malformed success but accepts the auth service's own JSON contract", async (context) => {
  context.mock.method(globalThis, "fetch", async () => json({ unexpected: true }));
  await assert.rejects((await fetchApiResponse("/api/platform/partners")).json(), /unexpected response/);
  assert.deepEqual(await (await fetchApiResponse("/api/auth/get-session")).json(), { unexpected: true });
  context.mock.method(globalThis, "fetch", async () => new Response("<html>private details</html>", { headers: { "content-type": "text/html" } }));
  await assert.rejects((await fetchApiResponse("/api/platform/partners")).json(), /unexpected response/);
});

test("API reader accepts data including null and rejects malformed successful envelopes", async () => {
  assert.deepEqual(await readApiData(json({ data: { id: "saved" } })), { id: "saved" });
  assert.equal(await readApiData(json({ data: null })), null);
  for (const value of ["unexpected", [], 4, null, { result: "missing envelope" }]) {
    await assert.rejects(readApiData(json(value)), (error: unknown) => isApiError(error) && /unexpected response/.test(error.message));
  }
});

test("API reader provides safe HTML errors, session/permission messages and rate-limit metadata", async () => {
  await assert.rejects(readApiData(new Response("<html>private server details</html>", { status: 502, headers: { "content-type": "text/html", "x-request-id": "trace-502" } })), (error: unknown) => isApiError(error) && error.status === 502 && error.requestId === "trace-502" && !error.message.includes("private"));
  await assert.rejects(readApiData(json({}, 401)), /Your session has expired/);
  await assert.rejects(readApiData(json({}, 403)), /permission/);
  await assert.rejects(readApiData(json({ message: "Wait before retrying", requestId: "trace-429" }, 429, { "retry-after": "60" })), (error: unknown) => isApiError(error) && error.requestId === "trace-429" && error.retryAfter === "60" && error.message === "Wait before retrying");
});

test("API mutations are not retried on connection failure and caller cancellation remains an abort", async (context) => {
  let calls = 0;
  context.mock.method(globalThis, "fetch", async (_url: unknown, options: RequestInit) => {
    calls++; assert.equal(options.method, "POST"); assert.equal(options.cache, "no-store");
    options.signal?.throwIfAborted(); throw new TypeError("internal socket address");
  });
  await assert.rejects(apiFetch("http://example.invalid/save", { method: "POST" }), /Unable to connect/);
  assert.equal(calls, 1);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(apiFetch("http://example.invalid/save", { method: "POST", signal: controller.signal }), (error: unknown) => error instanceof Error && error.name === "AbortError");
  assert.equal(calls, 2);
});

test("denied page reads navigate while denied mutations keep the typed error and user context", async (context) => {
  const destinations: string[] = [];
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { location: { assign: (url: string) => destinations.push(url) }, dispatchEvent: () => true } });
  try {
    context.mock.method(globalThis, "fetch", async () => json({ message: "Scope revoked" }, 403));
    await assert.rejects(fetchApiPageResponse("/api/partner/catalog"), (error: unknown) => isApiError(error) && error.status === 403 && error.message === "Scope revoked");
    assert.deepEqual(destinations, ["/access-denied"]);
    await assert.rejects(fetchApiResponse("/api/platform/catalog/products", { method: "POST" }), (error: unknown) => isApiError(error) && error.status === 403);
    assert.deepEqual(destinations, ["/access-denied"]);
    context.mock.method(globalThis, "fetch", async () => json({ message: "Session ended" }, 401));
    await assert.rejects(fetchApiPageResponse("/api/partner/catalog"), (error: unknown) => isApiError(error) && error.status === 401);
    assert.deepEqual(destinations, ["/access-denied"]);
  } finally {
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("cancelled page reads never redirect after a forbidden response", async (context) => {
  const destinations: string[] = [];
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { location: { assign: (url: string) => destinations.push(url) } } });
  const controller = new AbortController();
  try {
    context.mock.method(globalThis, "fetch", async () => { controller.abort(); return json({}, 403); });
    await assert.rejects(fetchApiPageResponse("/api/partner/catalog", { signal: controller.signal }), (error: unknown) => isApiError(error) && error.status === 403);
    assert.deepEqual(destinations, []);
  } finally {
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("exempt endpoints like localization preference do not dispatch session:expired", async (context) => {
  const events: string[] = [];
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { dispatchEvent: (event: { type: string }) => { events.push(event.type); return true; } } });
  try {
    context.mock.method(globalThis, "fetch", async () => json({ message: "Unauthorized" }, 401));
    await assert.rejects(fetchApiResponse("/api/localization/preference", { method: "PUT" }), (error: unknown) => isApiError(error) && error.status === 401);
    assert.deepEqual(events, []);

    await assert.rejects(fetchApiResponse("/api/auth/sign-in/email", { method: "POST" }), (error: unknown) => isApiError(error) && error.status === 401);
    assert.deepEqual(events, []);

    await assert.rejects(fetchApiResponse("/api/platform/partners"), (error: unknown) => isApiError(error) && error.status === 401);
    assert.deepEqual(events, ["session:expired"]);
  } finally {
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else Reflect.deleteProperty(globalThis, "window");
  }
});
