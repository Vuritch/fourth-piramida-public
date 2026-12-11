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
const row = (id, kind = "BOOKING") => ({ kind, id, title:id, subtitle:"Test record", href:"/bookings?bookingId=" + encodeURIComponent(id) });
before(async () => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "fp-extra-service-tests-"));
  await build({ entryPoints:[path.join(root,"scripts/extra-service-fixture.tsx")], outfile:path.join(directory,"fixture.js"),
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
  server=http.createServer((req,res)=>{const pathname=new URL(req.url,"http://fixture.invalid").pathname;res.setHeader("content-type",pathname==="/fixture.js"?"text/javascript":pathname==="/fixture.css"?"text/css":"text/html");res.end(pathname==="/fixture.js"?fs.readFileSync(path.join(directory,"fixture.js")):pathname==="/fixture.css"?css:'<!doctype html><html lang="en"><head><title>Extra services</title><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><style>body{font-family:system-ui}main{padding:24px;max-width:1280px;margin:auto}</style></head><body><main id="root"></main><script src="/fixture.js"></script></body></html>');});
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));base=`http://127.0.0.1:${server.address().port}`;
  browser=await chromium.launch({headless:true});
});
beforeEach(async()=>{context=await browser.newContext({viewport:{width:1280,height:900}});page=await context.newPage();page.setDefaultTimeout(7000);errors=[];page.on("pageerror",e=>errors.push(e.message));});
afterEach(async()=>{await context.close();assert.deepEqual(errors,[]);});
after(async()=>{await browser?.close();if(server)await new Promise(resolve=>server.close(resolve));if(directory&&path.dirname(directory)===os.tmpdir()&&path.basename(directory).startsWith("fp-extra-service-tests-"))fs.rmSync(directory,{recursive:true});});

const serviceId = "00000000-0000-4000-8000-000000000001";
async function choose(locator, name) { await locator.click(); await page.getByRole("option", { name, exact:true }).click(); }
async function writes() { return page.evaluate(() => window.extraState.requests.filter(row => row.method !== "GET")); }
test("Admin configures separate age prices and visible pricing hints", async () => {
  await page.goto(base + "?empty"); await page.getByRole("button", { name:"Add extra service", exact:true }).click();
  const dialog=page.getByRole("dialog"); await dialog.getByLabel("Service name", { exact:true }).fill("Lunch by age");
  await dialog.getByRole("radio", { name:/per eligible passenger/ }).check();
  await dialog.getByText("One fixed charge for the whole booking, regardless of guest count.", { exact:true }).waitFor();
  await dialog.getByText("Charge for the number of units selected, such as equipment or vehicles.", { exact:true }).waitFor();
  await dialog.getByLabel("Adults USD price", { exact:true }).fill("10"); await dialog.getByLabel("Children USD price", { exact:true }).fill("5");
  await dialog.getByRole("checkbox", { name:"Infants", exact:true }).check(); await dialog.getByLabel("Infants USD price", { exact:true }).fill("0");
  await dialog.getByRole("button", { name:"Save extra service", exact:true }).click(); await expect(dialog).toHaveCount(0);
  const body=(await writes())[0].body; assert.deepEqual(body.passengerPrices,{ADULT:"10",CHILD:"5",INFANT:"0"}); assert.equal(body.amount,undefined);
  await page.getByRole("button",{name:"Edit extra service",exact:true}).click(); await expect(page.getByLabel("Adults USD price",{exact:true})).toHaveValue("10.00");
});
test("Archive conflicts remain visible and cannot claim success",async()=>{
  await page.goto(base); await page.getByRole("button",{name:"Archive",exact:true}).waitFor();
  await page.evaluate(()=>window.extraState.archiveFailure=true);
  await page.getByRole("button",{name:"Archive",exact:true}).click(); await page.getByRole("alertdialog").getByRole("button",{name:"Archive",exact:true}).click();
  await expect(page.getByRole("alert")).toContainText("changed");
  assert.equal((await writes()).filter(row=>row.method==="DELETE").length,1);
  assert.equal((await writes()).some(row=>row.path.includes("/options/choices/")),false);
  assert.equal(await page.getByText("Extra service archived. Its Booking and price history are retained.",{exact:true}).count(),0);
});
test("Archive retains the service and Restore makes it selectable again",async()=>{
  await page.goto(base); await page.getByRole("button",{name:"Archive",exact:true}).click(); await page.getByRole("alertdialog").getByRole("button",{name:"Archive",exact:true}).click();
  await page.getByText("Extra service archived. Its Booking and price history are retained.",{exact:true}).waitFor();
  await page.getByRole("button",{name:/Archived \(1\)/}).click(); await page.getByRole("button",{name:"Restore",exact:true}).click();
  await page.getByText("Extra service restored.",{exact:true}).waitFor(); await page.getByRole("button",{name:/Available \(1\)/}).click(); await page.getByRole("button",{name:"Edit extra service",exact:true}).waitFor();
});
test("Partner age overrides save one atomic payload with global fallback",async()=>{
  await page.goto(base); await page.locator('[data-testid="extra-service-partner-prices"] summary').first().click();
  await choose(page.getByLabel("Partner for extra-service pricing",{exact:true}),"Partner One");
  await choose(page.getByLabel("Extra service for Partner pricing",{exact:true}),"Lunch upgrade");
  await page.getByLabel("Adults partner USD price",{exact:true}).fill("7");
  await page.getByRole("button",{name:"Save Partner extra-service price",exact:true}).click();
  await page.waitForFunction(()=>window.extraState.requests.some(row=>row.method==="PUT"&&row.path.includes("/partner-prices/")));
  const body=(await writes()).find(row=>row.path.includes("/partner-prices/")).body;
  assert.deepEqual(body.prices,{ADULT:"7",CHILD:null,INFANT:null}); assert.equal(body.version,0);
});
test("Passenger extras start at zero and show the 25 USD subset calculation",async()=>{
  await page.goto(base+"?selection"); await page.getByRole("checkbox").check();
  for(const age of ["Adults","Children","Infants"])await expect(page.getByRole("spinbutton",{name:`${age} for Lunch upgrade`,exact:true})).toHaveValue("0");
  await page.getByRole("spinbutton",{name:"Adults for Lunch upgrade",exact:true}).fill("2");
  await page.getByRole("spinbutton",{name:"Children for Lunch upgrade",exact:true}).fill("1");
  await page.getByRole("spinbutton",{name:"Infants for Lunch upgrade",exact:true}).fill("1");
  await expect(page.getByTestId(`extra-service-charge-${serviceId}`)).toContainText("25.00 USD");
  assert.deepEqual(await page.evaluate(id=>window.selection[id],serviceId),{adultCount:2,childCount:1,infantCount:1});
  await page.getByRole("button",{name:"Increase Adults for Lunch upgrade",exact:true}).focus(); await page.keyboard.press("Enter");
  await expect(page.getByRole("spinbutton",{name:"Adults for Lunch upgrade",exact:true})).toHaveValue("3");
});
test("Participant bounds show inline errors and deselecting resets new choices",async()=>{
  await page.goto(base+"?selection&reduced"); await page.getByRole("checkbox").check();
  await page.getByRole("spinbutton",{name:"Adults for Lunch upgrade",exact:true}).fill("2"); await expect(page.getByRole("alert")).toContainText("guest counts");
  await page.getByRole("checkbox").uncheck(); await page.getByRole("checkbox").check(); await expect(page.getByRole("spinbutton",{name:"Adults for Lunch upgrade",exact:true})).toHaveValue("0");
});
test("Cancellation asks which age extras to cancel and sends the reviewed quantities",async()=>{
  await page.goto(base+"?cancellation"); await page.getByRole("checkbox",{name:"Adult 1",exact:true}).waitFor();
  for(const name of ["Adult 2","Adult 3","Adult 4","Child 1","Child 2","Infant 1","Infant 2"])await page.getByRole("checkbox",{name,exact:true}).uncheck();
  await page.getByRole("button",{name:"Confirm extra quantities",exact:true}).waitFor();
  await expect(page.getByRole("button",{name:"Confirm free cancellation",exact:true})).toBeDisabled();
  await page.getByLabel("Adults (0–1)",{exact:true}).fill("1");
  await expect(page.getByRole("button",{name:"Confirm free cancellation",exact:true})).toBeEnabled();
  await page.getByRole("button",{name:"Confirm free cancellation",exact:true}).click(); await page.getByRole("alertdialog").getByRole("button",{name:"Continue",exact:true}).click();
  await page.waitForFunction(()=>window.extraState.requests.some(row=>row.path.endsWith("/cancellation-request")));
  assert.deepEqual((await writes()).find(row=>row.path.endsWith("/cancellation-request")).body.extraServiceCancellations,{[serviceId]:{adultCount:1,childCount:0,infantCount:0}});
});
for(const layout of [{width:1280,dark:false,locale:"en"},{width:390,dark:true,locale:"en"},{width:390,dark:false,locale:"ar"}])test(`Age selector is readable at ${layout.width}px in ${layout.locale}${layout.dark?" dark":""}`,async()=>{
  await page.setViewportSize({width:layout.width,height:1000});await page.goto(base+`?selection&locale=${layout.locale}${layout.dark?"&dark":""}`); await page.getByRole("checkbox").check();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  const audit=await new AxeBuilder({page}).include('[data-testid="extra-service-selection"]').withTags(["wcag2a","wcag2aa"]).analyze();assert.deepEqual(audit.violations,[]);
  fs.mkdirSync(path.join(root,"output","extra-services"),{recursive:true});await page.screenshot({path:path.join(root,"output","extra-services",`selection-${layout.width}-${layout.locale}${layout.dark?"-dark":""}.png`),fullPage:true});
});
test("Admin price editor fits a mobile viewport",async()=>{
  await page.setViewportSize({width:390,height:1000});await page.goto(base+"?dark"); await page.getByRole("button",{name:"Edit extra service",exact:true}).click();
  await expect(page.getByLabel("Adults USD price",{exact:true})).toHaveValue("10.00");
  const dialogBox=await page.getByRole("dialog").boundingBox(),saveBox=await page.getByRole("button",{name:"Save extra service",exact:true}).boundingBox();assert.ok(saveBox.x>=dialogBox.x&&saveBox.x+saveBox.width<=dialogBox.x+dialogBox.width);
  await page.getByLabel("Adults USD price",{exact:true}).scrollIntoViewIfNeeded();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  const audit=await new AxeBuilder({page}).include('[role="dialog"]').withTags(["wcag2a","wcag2aa"]).analyze();assert.deepEqual(audit.violations,[]);
  await page.screenshot({path:path.join(root,"output","extra-services","admin-mobile-dark.png"),fullPage:true});
});
test("Stale editors retain inputs until the user explicitly loads current settings",async()=>{
  await page.goto(base);await page.getByRole("button",{name:"Edit extra service",exact:true}).click();
  await page.getByLabel("Adults USD price",{exact:true}).fill("12");await page.evaluate(()=>{window.extraState.services[0].version=1;window.extraState.services[0].label="Updated by another admin";});
  await page.getByRole("button",{name:"Save extra service",exact:true}).click();await expect(page.getByRole("alert")).toContainText("changed");
  await expect(page.getByLabel("Adults USD price",{exact:true})).toHaveValue("12");
  await page.getByRole("button",{name:"Load latest settings",exact:true}).click();await expect(page.getByLabel("Service name",{exact:true})).toHaveValue("Updated by another admin");
  await expect(page.getByLabel("Adults USD price",{exact:true})).toHaveValue("10.00");
});
test("Large extra cancellation selections use a request body instead of an oversized URL",async()=>{
  await page.goto(base+"?cancellation");await page.getByRole("checkbox",{name:"Adult 1",exact:true}).waitFor();await page.evaluate(()=>window.extraState.massOptions=true);
  for(const name of ["Adult 2","Adult 3","Adult 4","Child 1","Child 2","Infant 1","Infant 2"])await page.getByRole("checkbox",{name,exact:true}).uncheck();
  await page.getByRole("button",{name:"Confirm extra quantities",exact:true}).click();
  await page.waitForFunction(()=>window.extraState.requests.some(row=>row.path.endsWith("/cancellation-preview")&&row.method==="POST"));
  const request=(await writes()).find(row=>row.path.endsWith("/cancellation-preview"));assert.equal(Object.keys(request.body.extraServiceCancellations).length,100);
});
