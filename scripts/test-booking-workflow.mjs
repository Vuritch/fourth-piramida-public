import assert from "node:assert/strict";
import { before, after, beforeEach, afterEach, test } from "node:test";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import http from "node:http";
import { createRequire } from "node:module";
import { chromium } from "@playwright/test";

const root = process.cwd(), requireApi = createRequire(path.join(root, "apps/api/package.json"));
const { build } = createRequire(requireApi.resolve("tsx"))("esbuild");
let browser, server, directory, base, page, errors;
before(async () => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "fp-booking-workflow-"));
  await build({ entryPoints: [path.join(root, "scripts/booking-workflow-fixture.tsx")], outfile: path.join(directory, "fixture.js"),
    bundle: true, platform: "browser", format: "iife", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' },
    nodePaths: [path.join(root, "apps/web/node_modules"), path.join(root, "node_modules")],
    plugins: [{ name: "workspace-alias", setup(builder) {
      builder.onResolve({ filter: /^@\// }, args => { const source = path.join(root, "apps/web", args.path.slice(2)); return { path: [source, source + ".tsx", source + ".ts"].find(p => fs.existsSync(p)) }; });
      builder.onResolve({ filter: /^next\/(navigation|link)$/ }, args => ({ path: args.path.split("/")[1], namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ contents: args.path === "navigation" ? 'export const usePathname=()=>"/bookings",useRouter=()=>({refresh(){},push(url){(window.navigatedUrls=window.navigatedUrls||[]).push(url);},replace(url){(window.navigatedUrls=window.navigatedUrls||[]).push(url);}}),useSearchParams=()=>new URLSearchParams(location.search);' :
        'import {createElement} from "react";export default function Link({children,href,prefetch,...props}){return createElement("a",{...props,href},children)}', loader: "js", resolveDir: path.join(root, "apps/web") }));
    } }],
  });
  server = http.createServer((req, res) => { res.setHeader("content-type", req.url === "/fixture.js" ? "text/javascript" : "text/html");
    res.end(req.url === "/fixture.js" ? fs.readFileSync(path.join(directory, "fixture.js")) : '<html><style>svg{width:16px;height:16px}input,button,textarea{margin:5px;padding:5px}[aria-hidden="true"]{pointer-events:none}</style><div id="root"></div><script src="/fixture.js"></script></html>'); });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve)); base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});
beforeEach(async () => { page = await browser.newPage(); page.setDefaultTimeout(6000); errors = []; page.on("pageerror", error => errors.push(error.message)); });
afterEach(async () => { await page?.close(); assert.deepEqual(errors, []); });
after(async () => { await browser?.close(); if (server) await new Promise(resolve => server.close(resolve));
  if (directory && path.dirname(directory) === os.tmpdir() && path.basename(directory).startsWith("fp-booking-workflow-")) fs.rmSync(directory, { recursive: true }); });

test("phone controls default to +48, preserve saved numbers, and submit international values", async () => {
  await page.goto(base); await page.locator("#new-phone").waitFor();
  assert.ok((await page.getByRole("combobox", { name: "Country calling code" }).nth(0).innerText()).includes("+48"));
  assert.ok((await page.getByRole("combobox", { name: "Country calling code" }).nth(1).innerText()).includes("+20"));
  await page.locator("#new-phone").fill("123456789"); await page.getByRole("button", { name: "Submit phones" }).click();
  assert.deepEqual(await page.evaluate(() => window.submittedPhones), { newPhone: "+48123456789", savedPhone: "+201234567890" });
  await page.getByRole("combobox", { name: "Country calling code" }).nth(0).click(); await page.getByRole("option", { name: "+44", exact: true }).click();
  await page.getByRole("button", { name: "Submit phones" }).click(); assert.equal(await page.evaluate(() => window.submittedPhones.newPhone), "+44123456789");
});
test("typed notes and selected tags remain together in Notes", async () => {
  await page.goto(base); await page.getByRole("textbox", { name: "Notes", exact: true }).fill("Meet the guests in the lobby.");
  await page.getByRole("button", { name: "VIP", exact: true }).click();
  assert.ok((await page.locator("#notes-result").textContent()).includes("Meet the guests in the lobby. vip"));
});
test("admin revises cancellation fees and opens the separate reviewed status correction flow", async () => {
  await page.goto(`${base}/?case=cancelled`); await page.getByRole("button", { name: "Save cancellation fee and reason" }).waitFor();
  assert.equal(await page.getByRole("textbox", { name: "Fee value" }).inputValue(), "50.00");
  await page.getByRole("textbox", { name: "Fee value" }).fill("20.00");
  await page.getByRole("textbox", { name: "Reason", exact: true }).fill("Administrator corrects the cancellation fee.");
  await page.getByRole("button", { name: "Save cancellation fee and reason" }).click(); await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.waitForFunction(() => window.workflow.revisions.length === 1);
  if (await page.getByText("Cancellation history").count()) {
    await page.getByText("Cancellation history").click();
  }
  await page.getByText("Fee: 50.00 USD → 20.00 USD", { exact: true }).waitFor();
  await page.getByText("Previous decision: Administrator initially cancelled this booking.", { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.workflow.requests.find(r => r.path.endsWith("/cancellation-revisions") && r.method === "POST").body.expectedVersion), 1);
  assert.equal(await page.getByRole("button", { name: "Restore booking", exact: true }).count(), 0);
  await page.getByRole("button", { name: "Change booking status", exact: true }).click();
  await page.getByRole("dialog").getByText("Cancelled guests to restore", { exact:true }).waitFor();
  assert.equal((await page.evaluate(()=>window.workflow.requests.filter(r=>r.method === "POST" && !r.path.endsWith("/cancellation-review")))).length,1);
  assert.equal(/no[ -]?show/i.test(await page.locator("body").innerText()), false);
});
test("partner can request cancellation after the tour time slot starts without restoration controls", async () => {
  await page.goto(`${base}/?case=active`); await page.getByRole("button", { name: "Send cancellation request" }).waitFor();
  await page.getByRole("textbox", { name: "Reason", exact: true }).fill("Guests did not attend after the tour time slot.");
  await page.getByRole("button", { name: "Send cancellation request" }).click(); await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByText("Cancellation awaiting review", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Restore booking", exact: true }).count(), 0);
  assert.equal(/no[ -]?show/i.test(await page.locator("body").innerText()), false);
});
test("admin clicks cancellation pending label to go to approvals page, while action button opens cancellation popup", async () => {
  await page.goto(`${base}/?case=status-nav`);
  await page.getByText("Cancellation Pending").waitFor();
  await page.getByText("Cancellation Pending").click();
  const navigated = await page.evaluate(() => window.navigatedUrls || []);
  assert.deepEqual(navigated, ["/approvals?tab=CANCELLATIONS&bookingId=booking-99"]);
  assert.equal(await page.locator("#cancellation-popup").count(), 0);

  await page.getByRole("button", { name: "Action Cancellation" }).click();
  await page.locator("#cancellation-popup").waitFor();
  assert.equal(await page.locator("#cancellation-popup").textContent(), "Cancellation popup opened");
});
