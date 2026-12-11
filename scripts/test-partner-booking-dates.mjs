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
let css = "";
before(async () => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "fp-partner-booking-dates-tests-"));
  await build({ entryPoints: [path.join(root, "scripts/partner-booking-dates-fixture.tsx")], outfile: path.join(directory, "fixture.js"),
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
  const webRequire = createRequire(path.join(root, "apps/web/package.json"));
  css = (await createRequire(webRequire.resolve("@tailwindcss/postcss"))("postcss")([webRequire("@tailwindcss/postcss")()]).process(fs.readFileSync(path.join(root,"apps/web/app/globals.css"),"utf8"), { from: path.join(root,"apps/web/app/globals.css") })).css;
  server = http.createServer((request, response) => {
    if(request.url === "/styles.css") { response.setHeader("content-type","text/css"); response.end(css); return; }
    response.setHeader("content-type", request.url === "/fixture.js" ? "text/javascript" : "text/html");
    response.end(request.url === "/fixture.js" ? fs.readFileSync(path.join(directory, "fixture.js")) :
      '<html lang="en"><link rel="stylesheet" href="/styles.css"><style>html{font-family:Arial,sans-serif}body{margin:0}</style><div id="root"></div><script src="/fixture.js"></script></html>');
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});
beforeEach(async () => { page = await browser.newPage({viewport:{width:1280,height:1000}}); page.setDefaultTimeout(7000); errors=[]; page.on("pageerror",error=>errors.push(error.message)); });
afterEach(async () => { await page?.close(); assert.deepEqual(errors,[]); });
after(async () => {
  await browser?.close(); if(server) await new Promise(resolve=>server.close(resolve));
  if(directory && path.dirname(directory)===os.tmpdir() && path.basename(directory).startsWith("fp-partner-booking-dates-tests-")) fs.rmSync(directory,{recursive:true});
});

test("rule editor combines groups and partners, saves recurrence and duplicates cards", async () => {
  await page.goto(base); await page.getByRole("button",{name:"Edit rule",exact:true}).click();
  await page.getByRole("tab",{name:"Partners",exact:true}).click();
  await page.getByRole("checkbox",{name:"Agency A",exact:true}).check();
  await page.getByRole("button",{name:"Monday",exact:true}).click();
  await page.getByRole("button",{name:"Done editing",exact:true}).click();
  await page.getByRole("button",{name:"Save tour access",exact:true}).click();
  await page.getByText("Tour access saved.",{exact:true}).waitFor();
  const writes=await page.evaluate(()=>window.dateRulesTest.writes);
  assert.equal(writes[0].rules[0].targets.length,2); assert.deepEqual(writes[0].rules[0].weekdays,[0,1]);
  await page.getByRole("button",{name:"Duplicate rule",exact:true}).click();
  await page.getByRole("button",{name:"Add rule",exact:true}).last().click();
  await page.getByText("Some rules are identical.",{exact:false}).waitFor();
});

test("preview uses unsaved edits; blocked dates become separate rules", async () => {
  await page.goto(base); await page.getByRole("button",{name:"Edit rule",exact:true}).click();
  await page.getByText("Date limits and exceptions (optional)",{exact:true}).click();
  await page.getByRole("textbox",{name:"Blocked dates",exact:true}).fill("04-10-2099");
  await page.getByRole("button",{name:"Add date",exact:true}).last().click();
  await page.getByRole("button",{name:"Done editing",exact:true}).click();
  await page.getByText("Preview as partner",{exact:true}).click();
  await page.getByRole("combobox",{name:"Preview partner",exact:true}).click();
  await page.getByRole("option",{name:"Agency A",exact:true}).click();
  await page.waitForFunction(()=>window.dateRulesTest.previewBodies.length>0);
  const body=await page.evaluate(()=>window.dateRulesTest.previewBodies.at(-1));
  assert.equal(body.access.rules.length,2); assert.equal(body.access.rules[1].effect,"DENY"); assert.deepEqual(body.access.rules[1].dates,["2099-10-04"]);
  assert.equal(await page.evaluate(()=>window.dateRulesTest.writes.length),0);
});

test("calendar disables non-Sundays, validates typed dates, and fails closed on outage", async () => {
  await page.clock.install({time:new Date("2099-10-01T09:00:00Z")});
  await page.goto(base+"/?booking=1");
  await page.getByRole("button",{name:"Open calendar",exact:true}).click();
  const sunday=page.locator('[data-day="2099-10-04"]'), monday=page.locator('[data-day="2099-10-05"]');
  await page.waitForFunction(()=>!document.querySelector('[data-day="2099-10-04"]')?.disabled);
  assert.equal(await sunday.isDisabled(),false); assert.equal(await monday.isDisabled(),true);
  await sunday.focus(); await sunday.press("ArrowRight");
  await page.waitForFunction(()=>document.activeElement?.getAttribute("data-day")==="2099-10-11");
  assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute("data-day")),"2099-10-11");
  await sunday.click(); await page.getByRole("button",{name:"Continue booking",exact:true}).waitFor({state:"visible"});
  await page.waitForFunction(()=>!Array.from(document.querySelectorAll('button')).find(button=>button.textContent==='Continue booking')?.disabled);
  await page.getByRole("textbox",{name:"Service date",exact:true}).fill("05-10-2099");
  await page.getByText("This partner is not allowed to book this date.",{exact:true}).waitFor();
  assert.equal(await page.getByRole("button",{name:"Continue booking",exact:true}).isDisabled(),true);
  await page.getByRole("button",{name:"Simulate outage",exact:true}).click();
  await page.getByRole("button",{name:"Retry available dates",exact:true}).waitFor();
  await page.getByRole("button",{name:"Open calendar",exact:true}).click();
  assert.equal(await page.locator('[data-day="2099-10-04"]').isDisabled(),true);
});

test("mobile editor and preview fit without horizontal overflow", async () => {
  await page.setViewportSize({width:390,height:844}); await page.goto(base);
  await page.getByRole("button",{name:"Edit rule",exact:true}).click();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
  await page.screenshot({path:path.join(root,"artifacts/partner-booking-dates-mobile.png"),fullPage:true});
});

test("embedded Save changes commits an open rule editor and clears dirty state", async () => {
  await page.goto(base+"/?embedded=1");
  await page.getByRole("button",{name:"Edit rule",exact:true}).click();
  await page.getByRole("button",{name:"Monday",exact:true}).click();
  await page.getByRole("button",{name:"Save changes",exact:true}).click();
  await page.getByText("Tour access saved.",{exact:true}).waitFor();
  assert.equal(await page.getByRole("button",{name:"Save changes",exact:true}).isDisabled(),true);
  const write=await page.evaluate(()=>window.dateRulesTest.writes.at(-1));
  assert.deepEqual(write.rules[0].weekdays,[0,1]);
});

test("other partners rule preserves specific partner restriction", async () => {
  await page.goto(base);
  await page.getByRole("button",{name:"Allow other partners every day",exact:true}).click();
  await page.getByRole("button",{name:"Add rule",exact:true}).last().click();
  await page.getByRole("button",{name:"Save tour access",exact:true}).click();
  await page.getByText("Tour access saved.",{exact:true}).waitFor();
  const writes=await page.evaluate(()=>window.dateRulesTest.writes);
  const lastWrite=writes.at(-1);
  assert.equal(lastWrite.rules.length, 2);
  assert.equal(lastWrite.rules[1].targets[0].target, "PUBLIC");
  assert.equal(lastWrite.rules[1].scheduleType, "EVERY_DAY");

  await page.getByText("Preview as partner",{exact:true}).click();
  await page.getByRole("combobox",{name:"Preview partner",exact:true}).click();
  await page.getByRole("option",{name:"Agency A",exact:true}).click();
  await page.waitForFunction(()=>window.dateRulesTest.previewBodies.length>0);
  const previewData = await page.evaluate(async () => {
    const res = await window.fetch("/api/platform/catalog/products/10000000-0000-4000-8000-000000000001/access/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        access: { mode: "RESTRICTED", rules: window.dateRulesTest.rules },
        partnerCompanyId: "10000000-0000-4000-8000-000000000003",
        serviceFrom: "2099-10-04",
        serviceTo: "2099-10-05"
      })
    });
    return (await res.json()).data;
  });
  assert.equal(previewData.days[0].bookable, true);
  assert.equal(previewData.days[1].bookable, false);
});

test("detects rule conflict and overwrite, showing live builder warning and alert center", async () => {
  await page.goto(base);
  await page.getByRole("button", { name: "Add rule", exact: true }).first().click();
  await page.getByRole("tab", { name: "Groups", exact: true }).click();
  await page.getByRole("checkbox", { name: "Poland group", exact: true }).check();

  // Live builder warning should be visible immediately
  await page.getByText("Warning: This rule conflicts with existing rules", { exact: false }).waitFor();
  await page.getByText("Rule Overwrite Conflict", { exact: false }).waitFor();

  // Add the conflicting rule to the card list
  await page.getByRole("button", { name: "Add rule", exact: true }).last().click();

  // Top-level Conflict Alert Center appears
  await page.getByText("Rule Conflicts & Overwrites Detected", { exact: false }).waitFor();
  await page.getByText("Rule Overwrite Conflict", { exact: false }).waitFor();

  // Rule cards show overwrite relationship badges
  await page.getByText("Overwritten by Rule #2", { exact: true }).waitFor();
  await page.getByText("Overwrites Rule #1", { exact: true }).waitFor();
});
