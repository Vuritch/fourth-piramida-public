import assert from "node:assert/strict";
import { before, after, beforeEach, afterEach, test } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { createRequire } from "node:module";
import { chromium, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const root = path.resolve(import.meta.dirname, "..");
const loader = fs.realpathSync(createRequire(path.join(root, "apps/api/package.json")).resolve("tsx"));
const { build } = createRequire(loader)("esbuild");
let browser, server, directory, base, page, errors, context;
function searchRequestParams(request) {
 const url=new URL(request.url());if(!url.pathname.endsWith('/search'))return url.searchParams;
 assert.equal(request.method(),'POST');assert.equal(url.search,'');
 const body=request.postDataJSON(),params=new URLSearchParams(Object.entries(body).map(([key,value])=>[key,String(value)]));
 if(params.get('kind')==='ALL')params.delete('kind');return params;
}
const row = (id, kind = "BOOKING") => ({ kind, id, title:id, subtitle:"Test record", href:"/bookings?bookingId=" + encodeURIComponent(id) });
before(async () => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "fp-search-tests-"));
  await build({ entryPoints:[path.join(root,"scripts/search-workspace-fixture.tsx")], outfile:path.join(directory,"fixture.js"),
    bundle:true, platform:"browser", format:"iife", jsx:"automatic", define:{"process.env.NODE_ENV":'"production"'},
    nodePaths:[path.join(root,"apps/web/node_modules"),path.join(root,"node_modules")],
    plugins:[{name:"workspace",setup(builder){
      builder.onResolve({filter:/^@\//},args=>{const p=path.join(root,"apps/web",args.path.slice(2));return {path:[p,p+".tsx",p+".ts"].find(fs.existsSync)};});
      builder.onResolve({filter:/^next\/(navigation|link)$/},args=>({path:args.path,namespace:"fixture"}));
      builder.onLoad({filter:/.*/,namespace:"fixture"},args=>({contents:args.path.endsWith("navigation")
        ? 'export const usePathname=()=>location.pathname;export const useRouter=()=>({refresh(){},push(href){window.navigated=href;},replace(){}});'
        : 'import{createElement}from"react";export default function Link({children,href,prefetch,...props}){return createElement("a",{...props,href},children)}',loader:"js",resolveDir:path.join(root,"apps/web")}));
    }}]});
  const webRequire=createRequire(path.join(root,"apps/web/package.json"));
  const postcss=createRequire(webRequire.resolve("@tailwindcss/postcss"))("postcss");
  const css=(await postcss([webRequire("@tailwindcss/postcss")({base:path.join(root,"apps/web")})]).process(fs.readFileSync(path.join(root,"apps/web/app/globals.css"),"utf8"),{from:path.join(root,"apps/web/app/globals.css")})).css;
  server=http.createServer((req,res)=>{const pathname=new URL(req.url,"http://fixture.invalid").pathname;res.setHeader("content-type",pathname==="/fixture.js"?"text/javascript":pathname==="/fixture.css"?"text/css":"text/html");res.end(pathname==="/fixture.js"?fs.readFileSync(path.join(directory,"fixture.js")):pathname==="/fixture.css"?css:'<!doctype html><html lang="en"><head><title>Workspace search</title><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><style>body{font-family:system-ui}main{padding:24px;max-width:1280px;margin:auto}</style></head><body><main id="root"></main><script src="/fixture.js"></script></body></html>');});
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));base=`http://127.0.0.1:${server.address().port}`;
  browser=await chromium.launch({headless:true});
});
beforeEach(async()=>{context=await browser.newContext({viewport:{width:1280,height:900}});page=await context.newPage();page.setDefaultTimeout(7000);errors=[];page.on("pageerror",e=>errors.push(e.message));});
afterEach(async()=>{await context.close();assert.deepEqual(errors,[]);});
after(async()=>{await browser?.close();if(server)await new Promise(resolve=>server.close(resolve));if(directory&&path.dirname(directory)===os.tmpdir()&&path.basename(directory).startsWith("fp-search-tests-"))fs.rmSync(directory,{recursive:true});});

for(const change of ["query","category","clear"]) test(`Pending pagination cannot append rows after ${change} changes`,async()=>{
  let releaseOld, started;
  const pending=new Promise(resolve=>started=resolve);
  await page.route("**/api/platform/search",async route=>{
    const url=({searchParams:searchRequestParams(route.request())}),q=url.searchParams.get("q"),kind=url.searchParams.get("kind");
    if(url.searchParams.has("cursor")){started();await new Promise(resolve=>releaseOld=resolve);await route.fulfill({json:{data:{items:[row("OLD PAGE")],nextCursor:null}}}).catch(()=>{});}
    else await route.fulfill({json:{data:{items:[row(kind?"CURRENT PRODUCT":q==="beta"?"CURRENT BETA":"ALPHA",kind??"BOOKING")],nextCursor:q==="alpha"&&!kind?"old-cursor":null}}});
  });
  await page.goto(base);const input=page.getByRole("combobox",{name:"Search records",exact:true});
  await input.fill("alpha");await page.getByRole("heading",{name:"ALPHA",exact:true}).waitFor();
  await page.getByRole("button",{name:"Load more records",exact:true}).click();await pending;
  if(change==="query")await input.fill("beta");
  else if(change==="category")await page.getByRole("button",{name:"Products",exact:true}).click();
  else await input.fill("");
  if(change!=="clear")await page.getByRole("heading",{name:change==="query"?"CURRENT BETA":"CURRENT PRODUCT",exact:true}).waitFor();
  releaseOld();await page.waitForTimeout(300);
  await expect(page.getByRole("heading",{name:"OLD PAGE",exact:true})).toHaveCount(0);
  if(change==="clear")await expect(page.getByRole("option")).toHaveCount(0);
});

for(const failure of ["503","malformed","repeated cursor"])test(`Pagination ${failure} preserves results and retries visibly`,async()=>{
  let attempts=0,fail=true;
  await page.route("**/api/platform/search",async route=>{
    const url=({searchParams:searchRequestParams(route.request())});
    if(!url.searchParams.has("cursor"))return route.fulfill({json:{data:{items:[row("FIRST")],nextCursor:"cursor-1"}}});
    attempts++;
    if(fail){if(failure==="503")return route.fulfill({status:503,json:{message:"Temporary search outage"}});
      return route.fulfill({json:{data:failure==="malformed"?{items:"wrong",nextCursor:null}:{items:[row("FIRST")],nextCursor:"cursor-1"}}});}
    return route.fulfill({json:{data:{items:[row("FIRST"),row("SECOND"),row("SECOND")],nextCursor:null}}});
  });
  await page.goto(base);await page.getByRole("combobox",{name:"Search records",exact:true}).fill("alpha");
  await page.getByRole("heading",{name:"FIRST",exact:true}).waitFor();
  await page.getByRole("button",{name:"Load more records",exact:true}).click();
  await expect(page.getByRole("alert")).toBeVisible();await expect(page.getByRole("heading",{name:"FIRST",exact:true})).toBeVisible();
  const failedAttempts = failure === "503" ? 3 : 1;
  await page.evaluate(()=>window.dispatchEvent(new Event("scroll")));await page.waitForTimeout(300);assert.equal(attempts,failedAttempts);
  fail=false;await page.getByRole("button",{name:"Try again",exact:true}).click();
  await expect(page.getByRole("heading",{name:"SECOND",exact:true})).toHaveCount(1);await expect(page.getByRole("heading",{name:"FIRST",exact:true})).toHaveCount(1);
  await expect(page.getByRole("alert")).toHaveCount(0);assert.equal(attempts,failedAttempts+1);
});

test("First-page failures can be retried without changing the query",async()=>{
  let fail=true;
  await page.route("**/api/platform/search",route=>route.fulfill(fail?{status:503,json:{message:"Temporary search outage"}}:{json:{data:{items:[row("RECOVERED")],nextCursor:null}}}));
  await page.goto(base);await page.getByRole("combobox",{name:"Search records",exact:true}).fill("alpha");
  await expect(page.getByRole("alert")).toBeVisible();fail=false;
  await page.getByRole("button",{name:"Try again",exact:true}).click();await expect(page.getByRole("heading",{name:"RECOVERED",exact:true})).toBeVisible();
});

test("Full search initializes its query and category from the URL",async()=>{
  let requested;
  await page.route("**/api/platform/search",route=>{requested=({searchParams:searchRequestParams(route.request())});return route.fulfill({json:{data:{items:[row("HOTEL MATCH")],nextCursor:null}}});});
  await page.goto(`${base}/search?q=hotel&kind=BOOKING`);
  await page.getByRole("heading",{name:"HOTEL MATCH",exact:true}).waitFor();
  assert.equal(new URL(page.url()).searchParams.has("q"),false);assert.equal(requested.searchParams.get("q"),"hotel");assert.equal(requested.searchParams.get("kind"),"BOOKING");
  await expect(page.getByRole("button",{name:"Bookings",exact:true})).toHaveAttribute("aria-pressed","true");
});

test("Quick search rejects stale pagination and resets its category when reopened",async()=>{
  let releaseOld,started;const pending=new Promise(resolve=>started=resolve);
  await page.route("**/api/platform/search",async route=>{
    const url=({searchParams:searchRequestParams(route.request())});
    if(url.searchParams.has("cursor")){started();await new Promise(resolve=>releaseOld=resolve);return route.fulfill({json:{data:{items:[row("OLD PAGE")],nextCursor:null}}}).catch(()=>{});}
    return route.fulfill({json:{data:{items:[row(url.searchParams.get("q")==="beta"?"CURRENT BETA":"ALPHA")],nextCursor:url.searchParams.get("q")==="alpha"?"cursor-1":null}}});
  });
  await page.goto(`${base}/?quick=1`);await page.getByRole("button",{name:"Search workspace",exact:true}).click();
  const input=page.getByRole("combobox",{name:"Search workspace",exact:true});await input.fill("alpha");
  await page.getByRole("heading",{name:"ALPHA",exact:true}).waitFor();await page.getByRole("button",{name:"Load more records",exact:true}).click();await pending;
  await input.fill("beta");await page.getByRole("heading",{name:"CURRENT BETA",exact:true}).waitFor();releaseOld();await page.waitForTimeout(250);
  await expect(page.getByRole("heading",{name:"OLD PAGE",exact:true})).toHaveCount(0);
  await page.getByRole("button",{name:"Products",exact:true}).click();await page.keyboard.press("Escape");
  await expect(page.getByRole("button",{name:"Search workspace",exact:true})).toBeFocused();
  await page.getByRole("button",{name:"Search workspace",exact:true}).click();await expect(input).toHaveValue("");
  await expect(page.getByRole("button",{name:"All",exact:true})).toHaveAttribute("aria-pressed","true");
});

test("Quick search shows failures, retries, and opens keyboard-selected records",async()=>{
  let failed=true;await page.route("**/api/platform/search",route=>route.fulfill(failed?{status:503,json:{message:"Temporary search outage"}}:{json:{data:{items:[row("FIRST"),row("SECOND")],nextCursor:null}}}));
  await page.goto(`${base}/?quick=1`);await page.keyboard.press("Control+k");
  const input=page.getByRole("combobox",{name:"Search workspace",exact:true});await input.fill("search");
  await expect(page.getByRole("alert")).toBeVisible();failed=false;await page.getByRole("button",{name:"Try again",exact:true}).click();
  await page.getByRole("heading",{name:"FIRST",exact:true}).waitFor();await input.press("ArrowDown");await input.press("Enter");
  await page.waitForFunction(()=>window.navigated);assert.equal(await page.evaluate(()=>window.navigated),"/bookings?bookingId=SECOND");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("empty quick-search results open full search without putting the query in the URL",async()=>{
  await page.route("**/api/platform/search",route=>route.fulfill({json:{data:{items:[],nextCursor:null}}}));
  await page.goto(`${base}/?quick=1`);await page.keyboard.press("Control+k");
  const input=page.getByRole("combobox",{name:"Search workspace",exact:true});await input.fill("private guest reference");
  await page.getByText("No matches found",{exact:true}).first().waitFor();
  await input.press("Enter");await page.waitForFunction(()=>window.navigated);
  const href=await page.evaluate(()=>window.navigated);assert.equal(href,"/search");assert.ok(!href.includes("private"));
});

test("Expired search cursors restart from the first page on retry",async()=>{
  let starts=0;await page.route("**/api/platform/search",route=>{
    if(({searchParams:searchRequestParams(route.request())}).searchParams.has("cursor"))return route.fulfill({status:400,json:{message:"This search page expired. Start the search again."}});
    return route.fulfill({json:{data:{items:[row(++starts===1?"FIRST":"FRESH")],nextCursor:starts===1?"expired-cursor":null}}});
  });
  await page.goto(base);await page.getByRole("combobox",{name:"Search records",exact:true}).fill("hotel");
  await page.getByRole("button",{name:"Load more records",exact:true}).click();await expect(page.getByRole("alert")).toBeVisible();
  await page.getByRole("button",{name:"Try again",exact:true}).click();await page.getByRole("heading",{name:"FRESH",exact:true}).waitFor();
  assert.equal(starts,2);
});

test("Search highlights repeated and regex-special terms consistently",async()=>{
  await page.route("**/api/platform/search",route=>route.fulfill({json:{data:{items:[row("VIP VIP (VIP) +")],nextCursor:null}}}));
  await page.goto(base);await page.getByRole("combobox",{name:"Search records",exact:true}).fill("VIP (VIP) +");
  const heading=page.getByRole("heading",{name:"VIP VIP (VIP) +",exact:true});await heading.waitFor();
  assert.deepEqual(await heading.locator("mark").allTextContents(),["VIP","VIP","(VIP)","+"]);
});

test("Search and the enlarged calendar fit desktop/mobile and remain accessible",async()=>{
  await page.emulateMedia({reducedMotion:"reduce"});
  const output=path.join(root,"output/booking-ux");fs.mkdirSync(output,{recursive:true});
  await page.route("**/api/platform/search",route=>route.fulfill({json:{data:{items:[{...row("FP-2026-104"),subtitle:"Abu Simbel Day · 24-10-2026 · 4 pax",snippet:"Nile Garden Hotel · Room B704 · Wheelchair assistance"}],nextCursor:null}}}));
  for(const width of [1280,390]){
    await page.setViewportSize({width,height:900});await page.goto(`${base}/?q=hotel${width===390?"&dark=1":""}`);
    await page.getByRole("heading",{name:"FP-2026-104",exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    const axe=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa"]).analyze();assert.deepEqual(axe.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)})),[]);
    await page.screenshot({path:path.join(output,`search-${width}.png`),fullPage:true});
  }
  await page.route("**/api/platform/bookings/calendar?**",route=>{const url=({searchParams:searchRequestParams(route.request())}),from=url.searchParams.get("serviceFrom"),to=url.searchParams.get("serviceTo");return route.fulfill({json:{data:{serviceFrom:from,serviceTo:to,total:150,days:{[from.slice(0,7)+"-23"]:142,[from.slice(0,7)+"-24"]:8}}}});});
  for(const width of [1280,390]){
    await page.setViewportSize({width,height:900});await page.goto(`${base}/?calendar=1${width===390?"&dark=1":""}`);
    await page.getByRole("button",{name:"Bookings calendar",exact:true}).click();
    await page.getByRole("button",{name:"23: 142 bookings",exact:true}).waitFor();
    const wrapper=page.locator("[data-radix-popper-content-wrapper]");const box=await wrapper.boundingBox();assert.ok(box.width <= width-20);if(width===1280)assert.ok(box.width>=395);
    const day=await page.getByRole("button",{name:"23: 142 bookings",exact:true}).boundingBox();assert.ok(day.height>=47);
    await wrapper.screenshot({path:path.join(output,`calendar-${width}.png`)});
  }
});
