import assert from "node:assert/strict";
import { before, after, beforeEach, afterEach, test } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const loader = fs.realpathSync(createRequire(path.join(root, "apps/api/package.json")).resolve("tsx"));
const { build } = createRequire(loader)("esbuild");
let browser, server, directory, base, page, errors;
before(async () => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "fp-catalog-recovery-tests-"));
  await build({ entryPoints: [path.join(root, "scripts/catalog-recovery-fixture.tsx")], outfile: path.join(directory, "fixture.js"),
    bundle: true, platform: "browser", format: "iife", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' },
    nodePaths: [path.join(root, "apps/web/node_modules"), path.join(root, "node_modules")],
    plugins: [{ name: "workspace-alias", setup(builder) {
      builder.onResolve({ filter: /^@\// }, (args) => {
        const source = path.join(root, "apps/web", args.path.slice(2));
        return { path: [source, source + ".tsx", source + ".ts"].find((candidate) => fs.existsSync(candidate)) };
      });
      builder.onResolve({ filter: /^next\/(navigation|link|dynamic|image)$/ }, (args) => ({ path: args.path.split("/")[1], namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, (args) => ({ contents: args.path === "navigation"
        ? 'const router={refresh(){},push(){},replace(){},prefetch(){}};const params=new URLSearchParams(location.search);export const useRouter=()=>router,useSearchParams=()=>params,usePathname=()=>location.pathname;'
        : args.path === "dynamic" ? 'import {lazy,Suspense,createElement} from "react"; export default function dynamic(load){const C=lazy(async()=>{const value=await load();return {default:value.default??value}});return props=>createElement(Suspense,{fallback:null},createElement(C,props));}'
        : args.path === "image" ? 'import {createElement} from "react";export const getImageProps=props=>({props});export default function Image({fill,priority,unoptimized,...props}){return createElement("img",props);}'
        : 'import {createElement} from "react";export default function Link({children,href,prefetch,...props}){return createElement("a",{...props,href},children);}', loader: "js", resolveDir: path.join(root,"apps/web") }));
      builder.onLoad({filter:/\.css$/},()=>({contents:"",loader:"css"}));
    } }],
  });
  server = http.createServer((request, response) => {
    response.setHeader("content-type", request.url === "/fixture.js" ? "text/javascript" : "text/html");
    response.end(request.url === "/fixture.js" ? fs.readFileSync(path.join(directory, "fixture.js")) :
      '<html><style>svg{width:16px;height:16px}input,button{margin:5px;padding:5px}.hidden{display:none}@media(min-width:768px){.md\\:block{display:block}.md\\:grid{display:grid}.md\\:hidden{display:none}}[aria-hidden="true"]{pointer-events:none}</style><div id="root"></div><script src="/fixture.js"></script></html>');
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});
beforeEach(async () => { page = await browser.newPage({viewport:{width:1280,height:1000}}); page.setDefaultTimeout(7000); errors=[]; page.on("pageerror",error=>errors.push(error.message)); });
afterEach(async () => { await page?.close(); assert.deepEqual(errors,[]); });
after(async () => {
  await browser?.close(); if(server) await new Promise(resolve=>server.close(resolve));
  if(directory && path.dirname(directory)===os.tmpdir() && path.basename(directory).startsWith("fp-catalog-recovery-tests-")) fs.rmSync(directory,{recursive:true});
});

for (const retryAfter of ["120", "Sun, 18 Oct 2026 00:02:00 GMT"]) test(`Every catalog read respects Retry-After: ${retryAfter}`, async () => {
  await page.clock.install({ time: new Date("2026-10-18T00:00:00Z") });
  await page.goto(`${base}/?retryAfter=${encodeURIComponent(retryAfter)}`);
  await page.getByRole("button", { name: "Configure", exact: true }).waitFor();
  await page.evaluate(() => { window.recoveryTest.status = 429; window.recoveryTest.requests = []; });
  await page.getByRole("group", {name:"Filter tours by status"}).getByRole("button", {name:/^Published Live/}).click();
  const retry = page.getByRole("button", { name: "Retry Tours", exact: true });
  await retry.waitFor(); assert.equal(await retry.isDisabled(), true);
  await page.getByRole("group", {name:"Filter tours by status"}).getByRole("button", {name:/^Drafts/}).click();
  await page.clock.fastForward(61000);
  await page.evaluate(() => { window.dispatchEvent(new Event("focus")); window.dispatchEvent(new Event("online")); });
  assert.equal(await page.evaluate(() => window.recoveryTest.requests.filter(r => r.path.endsWith("/products")).length), 1);
  await page.evaluate(() => window.recoveryTest.status = 0);
  await page.clock.fastForward(60000);
  await page.getByRole("button", { name: "Configure", exact: true }).waitFor();
  const reads = await page.evaluate(() => window.recoveryTest.requests.filter(r => r.path.endsWith("/products")));
  assert.equal(reads.length, 2); assert.match(reads[1].query, /status=DRAFT/);
  assert.equal(await page.getByRole("alert").count(), 0);
});

for (const category of ["PICKUP", "FINANCE", "VOUCHER", "PARTNER"]) test(`Translated email retains its ${category} category`, async () => {
  await page.goto(`${base}/?mail&category=${category}`);
  const recipient = page.getByText("fixture@example.invalid", { exact: true }).filter({ visible: true });
  await recipient.waitFor();
  await page.getByRole("combobox", {name:"Filter by category"}).click();
  await page.getByRole("option").and(page.locator(`[data-value="${category}"]`)).click();
  await recipient.waitFor();
  await page.getByRole("combobox", {name:"Filter by category"}).click();
  await page.getByRole("option").and(page.locator('[data-value="SECURITY"]')).click();
  await recipient.waitFor({ state: "hidden" });
});

for (const width of [390, 1280]) test(`Archived tours restore to draft and publish directly at ${width}px`, async () => {
  await page.setViewportSize({width, height:1000});
  await page.goto(`${base}/?productStatus=ARCHIVED`);
  await page.getByRole("button", {name:"Configure", exact:true}).waitFor();
  assert.equal(await page.getByText("Archived", {exact:true}).count(), 2);
  assert.match(await page.getByRole("group", {name:"Filter tours by status"}).getByRole("button", {name:/^Archived/}).innerText(), /1/);
  await page.getByRole("button", {name:"Actions", exact:true}).click();
  assert.equal(await page.getByRole("menuitem", {name:"Publish tour", exact:true}).count(), 0);
  await page.getByRole("menuitem", {name:"Restore to draft", exact:true}).click();
  await page.getByRole("alertdialog").getByRole("button", {name:"Restore to draft", exact:true}).click();
  await page.getByText("Draft", {exact:true}).waitFor();
  await page.getByRole("button", {name:"Actions", exact:true}).click();
  await page.getByRole("menuitem", {name:"Publish tour", exact:true}).click();
  await page.waitForFunction(() => window.recoveryTest.writes.length === 2);
  assert.deepEqual(await page.evaluate(() => window.recoveryTest.writes), ["DRAFT", "PUBLISHED"]);
});

test("The catalog has no ready-for-review stage", async () => {
  await page.goto(base);
  await page.getByRole("button", {name:"Configure", exact:true}).waitFor();
  assert.equal(await page.getByText("Ready for review", {exact:true}).count(), 0);
  assert.equal(await page.locator('[data-tab-id="READY_FOR_REVIEW"]').count(), 0);
});

for (const width of [390,1280]) for (const status of ["DRAFT","PUBLISHED","UNPUBLISHED"]) test(`Actions archive a ${status} tour at ${width}px`,async()=>{
  await page.setViewportSize({width,height:1000}); await page.goto(`${base}/?productStatus=${status}`);
  await page.getByRole("button",{name:"Configure",exact:true}).waitFor();
  await page.getByRole("button",{name:"Actions",exact:true}).click();
  await page.getByRole("menuitem",{name:"Archive tour",exact:true}).click();
  const confirmation=page.getByRole("alertdialog"); await confirmation.getByRole("button",{name:"Cancel",exact:true}).click();
  assert.deepEqual(await page.evaluate(()=>window.recoveryTest.writes),[]);
  await page.getByRole("button",{name:"Actions",exact:true}).click();
  await page.getByRole("menuitem",{name:"Archive tour",exact:true}).click();
  await confirmation.getByRole("button",{name:"Archive tour",exact:true}).click();
  await page.waitForFunction(()=>window.recoveryTest.writes.length===1);
  assert.deepEqual(await page.evaluate(()=>window.recoveryTest.writes),["ARCHIVED"]);
  await page.getByText("Archived",{exact:true}).last().waitFor();
  await page.getByRole("button",{name:"Actions",exact:true}).click();
  assert.equal(await page.getByRole("menuitem",{name:"Archive tour",exact:true}).count(),0);
  await page.getByRole("menuitem",{name:"Restore to draft",exact:true}).waitFor();
});
