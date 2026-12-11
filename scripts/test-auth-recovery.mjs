import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const loader = fs.realpathSync(createRequire(path.join(root, "apps/api/package.json")).resolve("tsx"));
const { build } = createRequire(loader)("esbuild");
const originalApi = process.env.API_INTERNAL_URL;
let directory, subject, state;
const session = { user: { id: "user-1", name: "Fixture Partner", email: "partner@example.invalid", emailVerified: true, twoFactorEnabled: false, role: "PARTNER_ADMIN", partnerCompanyId: "partner-1" }, session: { id: "session-1", userId: "user-1", expiresAt: "2099-10-10T09:00:00Z" } };
const access = { partnerCompanyId: "partner-1", legalName: "Fixture Agency", displayName: null, status: "ACTIVE", workspaceAllowed: true, operationalAllowed: true, restriction: null };
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
const unavailable = () => new TypeError("PRIVATE raw connection message", { cause: Object.assign(new Error("PRIVATE connection details"), { code: "ECONNREFUSED" }) });

before(async () => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "fp-auth-recovery-"));
  const filename = path.join(directory, "subject.mjs");
  await build({ stdin: { contents: 'export * from "./apps/web/lib/auth-server"; export * from "./apps/web/lib/partner-access-server"; export * from "./apps/web/lib/internal-api-read";', resolveDir: root, loader: "ts" }, outfile: filename,
    bundle: true, platform: "node", format: "esm", target: "node24", plugins: [{ name: "server-request-context", setup(builder) {
      builder.onResolve({ filter: /^(server-only|next\/headers)$/ }, args => ({ path: args.path, namespace: "request-fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "request-fixture" }, args => ({ contents: args.path === "server-only" ? "" : 'export async function headers(){return new Headers(globalThis.authRecoveryFixture.cookie ? {cookie:globalThis.authRecoveryFixture.cookie} : {});} export async function cookies(){return {getAll:()=>globalThis.authRecoveryFixture.cookie ? [{name:"fixture-session",value:globalThis.authRecoveryFixture.cookie.split("=").slice(1).join("=")}] : []};}', loader: "js" }));
    } }] });
  subject = await import(pathToFileURL(filename).href);
});
beforeEach(t => {
  state = { cookie: "fixture-session=PRIVATE-COOKIE", requests: [], sleeps: [], logs: [], now: 0, responses: [] };
  globalThis.authRecoveryFixture = state;
  process.env.API_INTERNAL_URL = "http://api.fixture.invalid/";
  t.mock.method(Date, "now", () => state.now);
  t.mock.method(globalThis, "setTimeout", (callback, delay) => { state.sleeps.push(delay); state.now += delay; queueMicrotask(callback); return 0; });
  for (const level of ["warn", "error", "info"]) t.mock.method(console, level, line => { state.logs.push({ level, ...JSON.parse(line) }); });
  t.mock.method(globalThis, "fetch", async (url, init) => {
    state.requests.push({ url: String(url), ...init });
    const next = state.responses.shift();
    if (next instanceof Error) throw next;
    if (typeof next === "function") return next(url, init);
    if (next) return next;
    throw new Error("Unexpected fixture request");
  });
});
after(() => {
  if (originalApi === undefined) delete process.env.API_INTERNAL_URL; else process.env.API_INTERNAL_URL = originalApi;
  delete globalThis.authRecoveryFixture;
  if (directory && path.dirname(directory) === os.tmpdir() && path.basename(directory).startsWith("fp-auth-recovery-")) fs.rmSync(directory, { recursive: true });
});

test("Healthy session remains an uncached authenticated GET without retries or logging", async () => {
  state.responses = [json(session)];
  assert.deepEqual(await subject.getCurrentSession(), session);
  assert.equal(state.requests.length, 1);
  const request = state.requests[0];
  assert.equal(request.url, "http://api.fixture.invalid/api/auth/get-session");
  assert.equal(request.method, "GET"); assert.equal(request.cache, "no-store"); assert.equal(request.redirect, "manual");
  assert.equal(request.headers.cookie, state.cookie); assert.equal(request.body, undefined); assert.ok(request.signal instanceof AbortSignal);
  assert.deepEqual(state.sleeps, []); assert.deepEqual(state.logs, []);
});
test("Missing cookie skips the session endpoint and expired session remains null", async () => {
  state.cookie = ""; assert.equal(await subject.getCurrentSession(), null); assert.equal(state.requests.length, 0);
  state.cookie = "fixture-session=PRIVATE-COOKIE"; state.responses = [json(null)];
  assert.equal(await subject.getCurrentSession(), null); assert.equal(state.requests.length, 1); assert.deepEqual(state.sleeps, []);
});
test("A brief API connection failure recovers automatically using the same cookie", async () => {
  state.responses = [unavailable(), json(session)];
  assert.deepEqual(await subject.getCurrentSession(), session); assert.equal(state.requests.length, 2);
  assert.deepEqual(state.sleeps, [500]); assert.ok(state.requests.every(request => request.headers.cookie === state.cookie));
  assert.notEqual(state.requests[0].signal, state.requests[1].signal);
  assert.equal(state.logs[0].event, "workspace_dependency_retry"); assert.equal(state.logs[0].errorCode, "ECONNREFUSED");
  assert.equal(state.logs[1].event, "workspace_dependency_recovered");
  const logs = JSON.stringify(state.logs); assert.ok(!logs.includes("PRIVATE")); assert.ok(!logs.includes("example.invalid")); assert.ok(!logs.includes("api.fixture.invalid"));
});
for (const status of [408, 500, 502, 503, 504]) test(`Temporary HTTP ${status} retries and recovers`, async () => {
  state.responses = [json({ internal: "PRIVATE response body" }, status), json(session)];
  assert.deepEqual(await subject.getCurrentSession(), session); assert.equal(state.requests.length, 2);
  assert.equal(state.logs[0].status, status); assert.ok(!JSON.stringify(state.logs).includes("PRIVATE"));
});
for (const status of [401, 403, 429, 302]) test(`HTTP ${status} fails immediately without authentication bypass or blind retry`, async () => {
  state.responses = [json({}, status), json(session)];
  await assert.rejects(subject.getCurrentSession(), error => error.status === status && error.kind === "http");
  assert.equal(state.requests.length, 1); assert.deepEqual(state.sleeps, []);
});

for (const status of [500, 503]) test(`Persistent HTTP ${status} fails closed with its upstream reference`, async () => {
  state.responses = Array.from({ length: 7 }, () => new Response(JSON.stringify({ private: 'never log this' }), { status, headers: { 'content-type': 'application/json', 'x-request-id': 'auth-upstream-123' } }));
  await assert.rejects(subject.getCurrentSession(), error => error.status === status && error.requestId === 'auth-upstream-123');
  assert.equal(state.requests.length, 7); assert.equal(state.now, 14000);
  assert.equal(state.logs.at(-1).upstreamRequestId, 'auth-upstream-123');
  assert.ok(!JSON.stringify(state.logs).includes('never log this'));
});
test("A persistent outage fails closed within the original deadline with bounded backoff", async () => {
  state.responses = Array.from({ length: 7 }, unavailable);
  await assert.rejects(subject.getCurrentSession(), /Authentication service is unavailable/);
  assert.equal(state.requests.length, 7); assert.deepEqual(state.sleeps, [500, 1500, 3000, 3000, 3000, 3000]);
  assert.equal(state.now, 14000); assert.equal(state.logs.at(-1).event, "workspace_dependency_failed");
  assert.equal(state.logs.at(-1).attempts, 7); assert.equal(state.logs.at(-1).errorCode, "ECONNREFUSED");
  state.responses = [json(session)]; assert.deepEqual(await subject.getCurrentSession(), session);
  assert.equal(state.requests.length, 8, "a subsequent request checks the API again rather than caching the outage");
});

test("A restart longer than five seconds recovers without replacing the authenticated session", async () => {
  state.responses = [...Array.from({ length: 4 }, unavailable), json(session)];
  assert.deepEqual(await subject.getCurrentSession(), session);
  assert.equal(state.requests.length, 5); assert.equal(state.now, 8000);
  assert.equal(state.logs.at(-1).event, "workspace_dependency_recovered");
  assert.ok(state.requests.every(request => request.headers.cookie === state.cookie));
});
test("The full request including response body shares the original 15-second deadline", async () => {
  state.responses = [() => { state.now += 15000; throw new DOMException("PRIVATE timeout message", "TimeoutError"); }];
  await assert.rejects(subject.getCurrentSession(), error => error.kind === "timeout");
  assert.equal(state.requests.length, 1); assert.deepEqual(state.sleeps, []);
  assert.equal(state.logs.at(-1).elapsedMs, 15000); assert.ok(!JSON.stringify(state.logs).includes("PRIVATE"));
});
test("Retry budget cannot be multiplied by repeated slow failures", async () => {
  state.responses = Array.from({ length: 4 }, () => () => { state.now += Math.min(6000, 15000 - state.now); throw unavailable(); });
  await assert.rejects(subject.getCurrentSession(), /Authentication service is unavailable/);
  assert.equal(state.requests.length, 3); assert.deepEqual(state.sleeps, [500, 1500]);
  assert.equal(state.now, 15000);
  assert.equal(state.logs.at(-1).attempts, 3);
});
test("A broken response stream retries instead of turning the read into an empty session", async () => {
  state.responses = [{ ok: true, json: async () => { throw new TypeError("PRIVATE stream error", { cause: { code: "UND_ERR_SOCKET" } }); } }, json(session)];
  assert.deepEqual(await subject.getCurrentSession(), session); assert.equal(state.requests.length, 2);
  assert.equal(state.logs[0].errorCode, "UND_ERR_SOCKET");
});
test("Malformed JSON and invalid session payloads fail without retry or leaked payloads", async () => {
  state.responses = [new Response("PRIVATE invalid JSON"), json(session)];
  await assert.rejects(subject.getCurrentSession(), error => error.kind === "invalid_json");
  assert.equal(state.requests.length, 1); assert.deepEqual(state.sleeps, []);
  state.responses = [json({ user: { name: "PRIVATE invalid user" } })];
  await assert.rejects(subject.getCurrentSession(), /invalid session payload/);
  assert.ok(!JSON.stringify(state.logs).includes("PRIVATE"));
});
test("A session body returned after its deadline is never accepted", async () => {
  state.responses = [{ ok: true, json: async () => { state.now += 15000; return session; } }];
  await assert.rejects(subject.getCurrentSession(), error => error.kind === "timeout");
  assert.equal(state.requests.length, 1);
});
test("Partner access recovers but preserves a suspended company's restrictions", async () => {
  const restricted = { ...access, status: "SUSPENDED", workspaceAllowed: false, operationalAllowed: false, restriction: "SUSPENDED" };
  state.responses = [unavailable(), json({ data: restricted })];
  assert.deepEqual(await subject.getPartnerAccessState(), restricted);
  assert.equal(state.requests[1].url, "http://api.fixture.invalid/api/partner/access");
  assert.equal(state.requests[1].headers.cookie, state.cookie);
});
test("Partner 401 stays unauthenticated and 403 remains denied without retries", async () => {
  state.responses = [new Response("", { status: 401 })];
  assert.equal(await subject.getPartnerAccessState(), null); assert.deepEqual(state.sleeps, []);
  state.responses = [json({}, 403)]; await assert.rejects(subject.getPartnerAccessState(), error => error.status === 403);
  assert.equal(state.requests.length, 2);
});
test("Malformed Partner access cannot grant workspace permission", async () => {
  for (const value of [null, {}, { data: null }, { data: { ...access, workspaceAllowed: "true" } }, { data: { ...access, status: "UNKNOWN" } }]) {
    state.responses = [json(value)]; await assert.rejects(subject.getPartnerAccessState(), /invalid access payload/);
  }
  assert.equal(state.requests.length, 5); assert.deepEqual(state.sleeps, []);
});
test("MFA policy recovers and preserves explicit true and false values", async () => {
  for (const required of [true, false]) {
    state.responses = [json({}, 503), json({ data: { platformMfaRequired: required } })];
    assert.equal(await subject.platformMfaRequired(), required);
  }
  assert.ok(state.requests.every(request => request.url.endsWith("/api/security-policy")));
});
test("Malformed or unavailable MFA policy cannot silently disable MFA", async () => {
  for (const value of [{}, { data: {} }, { data: { platformMfaRequired: "false" } }, { data: { platformMfaRequired: null } }]) {
    state.responses = [json(value)]; await assert.rejects(subject.platformMfaRequired(), /invalid payload/);
  }
  state.responses = Array.from({ length: 7 }, unavailable);
  await assert.rejects(subject.platformMfaRequired(), /Security policy is unavailable/);
});
test("Parallel users do not share session results or cookie headers", async () => {
  state.responses = [(_url, init) => json({ cookie: init.headers.cookie }), (_url, init) => json({ cookie: init.headers.cookie })];
  const results = await Promise.all([subject.readInternalApiJson("session", "fixture-session=user-a"), subject.readInternalApiJson("session", "fixture-session=user-b")]);
  assert.deepEqual(results, [{ cookie: "fixture-session=user-a" }, { cookie: "fixture-session=user-b" }]);
  assert.equal(state.requests.length, 2);
});
test("An isolated HTTP socket interruption recovers through real fetch without user refresh", async t => {
  // This uses an isolated loopback server and never stops the user's API or changes its database.
  t.mock.restoreAll();
  for (const level of ["warn", "error", "info"]) t.mock.method(console, level, line => { state.logs.push({ level, ...JSON.parse(line) }); });
  let hits = 0;
  const server = http.createServer((request, response) => {
    hits++;
    assert.equal(request.url, "/api/auth/get-session"); assert.equal(request.headers.cookie, state.cookie);
    if (hits === 1) { request.socket.destroy(); return; }
    response.setHeader("content-type", "application/json"); response.end(JSON.stringify(session));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  process.env.API_INTERNAL_URL = "http://127.0.0.1:" + server.address().port;
  try { assert.deepEqual(await subject.getCurrentSession(), session); assert.equal(hits, 2); assert.equal(state.logs.at(-1).event, "workspace_dependency_recovered"); }
  finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
});

test("A real connection refusal lasting over five seconds recovers within the same request", async t => {
  t.mock.restoreAll();
  for (const level of ["warn", "error", "info"]) t.mock.method(console, level, line => { state.logs.push({ level, ...JSON.parse(line) }); });
  const server = http.createServer((request, response) => {
    assert.equal(request.headers.cookie, state.cookie);
    response.setHeader("content-type", "application/json"); response.end(JSON.stringify(session));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  process.env.API_INTERNAL_URL = `http://127.0.0.1:${port}`;
  const restart = setTimeout(() => server.listen(port, "127.0.0.1"), 6000);
  try {
    assert.deepEqual(await subject.getCurrentSession(), session);
    assert.equal(state.logs.at(-1).event, "workspace_dependency_recovered");
    assert.equal(state.logs.at(-1).attempts, 5);
    assert.ok(state.logs.at(-1).elapsedMs >= 6000 && state.logs.at(-1).elapsedMs < 15000);
    assert.ok(state.logs.some(log => log.errorCode === "ECONNREFUSED"));
  } finally { clearTimeout(restart); server.closeAllConnections(); if (server.listening) await new Promise(resolve => server.close(resolve)); }
});
