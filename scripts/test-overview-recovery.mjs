import assert from "node:assert/strict";
import { before, after, beforeEach, afterEach, test } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { createRequire } from "node:module";
import { chromium, expect } from "@playwright/test";

const root = path.resolve(import.meta.dirname, "..");
const { build } = createRequire(createRequire(path.join(root, "apps/api/package.json")).resolve("tsx"))("esbuild");
let directory, server, browser, page, base, state, errors;
const overview = "/api/platform/overview", bookings = "/api/platform/bookings/submitted";
const stats = { partners: 3, activePartners: 3, pendingPartners: 0, products: 2, pendingApprovals: 1, urgentApprovals: 0, revisedApprovals: 0, upcomingPickups: 0 };
const booking = { id: "fixture-booking", officialReference: "FP-2099-101", partnerCompanyId: "partner", productId: "tour", product: { id: "tour", name: "Recovery fixture tour" }, partnerCompany: { id: "partner", legalName: "Fixture agency", displayName: null }, approvalStatus: "SUBMITTED", serviceDate: "2099-10-28", departureLocalTime: "09:00", leadGuestName: "Fixture guest", adultCount: 1, childCount: 0 };
before(async () => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "fp-overview-recovery-"));
  await build({ entryPoints: [path.join(root, "scripts/overview-recovery-fixture.tsx")], outfile: path.join(directory, "fixture.js"), bundle: true, platform: "browser", format: "iife", jsx: "automatic", define: { "process.env.NODE_ENV": '"development"' },
    nodePaths: [path.join(root, "apps/web/node_modules"), path.join(root, "node_modules")], plugins: [{ name: "workspace", setup(builder) {
      builder.onResolve({ filter: /^@\// }, args => { const source = path.join(root, "apps/web", args.path.slice(2)); return { path: [source, source + ".tsx", source + ".ts"].find(fs.existsSync) }; });
      builder.onResolve({ filter: /^next\/(navigation|link)$/ }, args => ({ path: args.path, namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ contents: args.path.endsWith("navigation") ? 'export const useRouter=()=>({refresh(){},push(){},replace(){}});' : 'import{createElement}from"react";export default function Link({children,href,prefetch,...props}){return createElement("a",{...props,href},children)}', loader: "js", resolveDir: path.join(root, "apps/web") }));
    } }] });
  server = http.createServer((req, res) => {
    const pathname = new URL(req.url, "http://fixture.invalid").pathname;
    if (pathname === "/fixture.js") { res.setHeader("content-type", "text/javascript"); res.end(fs.readFileSync(path.join(directory, "fixture.js"))); return; }
    if (!pathname.startsWith("/api/")) { res.setHeader("content-type", "text/html"); res.end('<!doctype html><html lang="en"><head><title>Overview recovery</title><style>svg{width:16px;height:16px}.animate-pulse{height:10px}</style></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>'); return; }
    if (pathname === "/api/notifications/stream") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" }); res.flushHeaders();
      state.streams.add(res); res.on("close", () => state.streams.delete(res)); return;
    }
    state.reads.push(pathname);
    if (state.stalled.has(pathname)) { state.held.add(res); res.on("close", () => state.held.delete(res)); return; }
    if (state.bodyStalled.has(pathname)) { res.writeHead(200, { "content-type": "application/json" }); res.write('{"data":'); state.held.add(res); res.on("close", () => state.held.delete(res)); return; }
    if (state.fail.has(pathname) || state.transient > 0 && pathname === overview && state.transient-- > 0) { res.writeHead(503, { "content-type": "application/json", "x-request-id": "overview-fixture-failure" }); res.end(JSON.stringify({ message: "The service is temporarily unavailable. Please try again." })); return; }
    const data = pathname === overview ? stats : pathname === bookings ? { items: [booking] } : pathname.includes("pickup-desk") ? { items: [] } : { unreadCount: 0 };
    res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ data }));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve)); base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});
beforeEach(async () => {
  state = { reads: [], fail: new Set(), stalled: new Set(), bodyStalled: new Set(), held: new Set(), streams: new Set(), transient: 0 };
  errors = []; page = await browser.newPage({ reducedMotion: "reduce" }); page.setDefaultTimeout(15000); page.on("pageerror", error => errors.push(error.message));
  await page.route("https://images.unsplash.com/**", route => route.abort());
});
afterEach(async () => { await page.close(); for (const response of [...state.streams, ...state.held]) response.destroy(); assert.deepEqual(errors, []); });
after(async () => {
  await browser?.close(); if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
  if (directory && path.dirname(directory) === os.tmpdir() && path.basename(directory).startsWith("fp-overview-recovery-")) fs.rmSync(directory, { recursive: true });
});
const ready = async () => { await page.getByRole("heading", { name: "Command Center", exact: true }).waitFor(); };
const readCount = () => state.reads.length;
async function sync() { await expect.poll(() => state.streams.size).toBeGreaterThan(0); for (const stream of state.streams) stream.write('event: sync\ndata: {"cursor":"overview-fixture:1"}\n\n'); }

test("Strict Mode settles once; healthy focus and live-sync events do not cause a load loop", async () => {
  await page.goto(base); await ready(); await page.getByText("Recovery fixture tour", { exact: true }).waitFor();
  await sync(); await page.waitForTimeout(250); const count = readCount();
  await page.evaluate(() => { for (let i = 0; i < 20; i++) { window.dispatchEvent(new Event("focus")); window.dispatchEvent(new Event("online")); document.dispatchEvent(new Event("visibilitychange")); } });
  await sync(); await page.waitForTimeout(1200);
  assert.equal(readCount(), count); assert.equal(await page.getByRole("alert").count(), 0);
  assert.equal(await page.evaluate(() => performance.getEntriesByType("navigation").length), 1);
});
test("temporary API failure recovers within bounded read retries", async () => {
  state.transient = 2; await page.goto(base); await ready();
  assert.equal(state.reads.filter(value => value === overview).length, 3);
  assert.equal(await page.getByRole("alert").count(), 0);
});
test("a failed section retains working data and Try again recovers in place", async () => {
  state.fail.add(overview); await page.goto(base); await ready(); await page.getByRole("alert").waitFor();
  await page.getByText("Recovery fixture tour", { exact: true }).waitFor(); state.fail.clear();
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await page.getByRole("alert").waitFor({ state: "detached" }); await page.getByText("Recovery fixture tour", { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => performance.getEntriesByType("navigation").length), 1);
});
for (const event of ["online", "focus", "visibilitychange", "live-sync"]) test(`failed Overview automatically recovers on ${event} without page navigation`, async () => {
  state.fail.add(overview); await page.goto(base); await ready(); await page.getByRole("alert").waitFor(); state.fail.clear();
  if (event === "live-sync") await sync(); else await page.evaluate(type => (type === "visibilitychange" ? document : window).dispatchEvent(new Event(type)), event);
  await page.getByRole("alert").waitFor({ state: "detached" }); const count = readCount();
  await page.waitForTimeout(1100); assert.equal(readCount(), count);
});
test("an unanswered request ends the skeleton at the real ten-second deadline and can recover", async () => {
  state.stalled.add(overview); const start = Date.now(); await page.goto(base);
  await page.locator('[class*="animate-skeleton-shimmer"]').first().waitFor({ state: "attached" }); await ready();
  assert.ok(Date.now() - start < 12500, "initial loading must stop at the deadline");
  await page.getByRole("alert").waitFor(); state.stalled.clear();
  await page.getByRole("button", { name: "Try again", exact: true }).click(); await page.getByRole("alert").waitFor({ state: "detached" });
});
test("a response with stalled JSON also reaches the loading deadline", async () => {
  // Keep native fetch/body cancellation while shortening only the dashboard's deadline.
  await page.addInitScript(() => { const timeout = AbortSignal.timeout.bind(AbortSignal); AbortSignal.timeout = ms => timeout(ms === 10000 ? 500 : ms); });
  state.bodyStalled.add(overview); await page.goto(base); await ready(); await page.getByRole("alert").waitFor();
  assert.equal(await page.locator('[class*="animate-skeleton-shimmer"]').count(), 0);
});
test("persistent failures stop retrying; repeated recovery signals cannot overlap reads", async () => {
  state.fail.add(overview); await page.goto(base); await ready(); await page.getByRole("alert").waitFor();
  const before = state.reads.filter(value => value === overview).length;
  await page.evaluate(() => { for (let i = 0; i < 20; i++) window.dispatchEvent(new Event("online")); });
  await page.getByRole("alert").waitFor({ state: "detached" }); await page.getByRole("alert").waitFor();
  assert.equal(state.reads.filter(value => value === overview).length, before + 3);
  const count = readCount(); await page.waitForTimeout(1600); assert.equal(readCount(), count);
});
