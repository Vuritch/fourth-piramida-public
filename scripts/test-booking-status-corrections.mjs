import assert from "node:assert/strict";
import { before, after, beforeEach, afterEach, test } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { createRequire } from "node:module";
import { chromium, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { bookingDetailsDefaults } from "../packages/localization/dist/index.js";

const root = path.resolve(import.meta.dirname, "..");
const loader = fs.realpathSync(createRequire(path.join(root, "apps/api/package.json")).resolve("tsx"));
const { build } = createRequire(loader)("esbuild");
let browser, server, directory, base, page, errors, context;
before(async () => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "fp-status-correction-tests-"));
  await build({ entryPoints:[path.join(root,"scripts/booking-status-correction-fixture.tsx")], outfile:path.join(directory,"fixture.js"),
    bundle:true, platform:"browser", format:"iife", jsx:"automatic", define:{"process.env.NODE_ENV":'"production"',"process.env":'{}'},
    nodePaths:[path.join(root,"apps/web/node_modules"),path.join(root,"node_modules")],
    plugins:[{name:"workspace",setup(builder){
      builder.onResolve({filter:/^@\//},args=>{const p=path.join(root,"apps/web",args.path.slice(2));return {path:[p,p+".tsx",p+".ts"].find(fs.existsSync)};});
      builder.onResolve({filter:/^next\/(navigation|link|image|dynamic)$/},args=>({path:args.path,namespace:"fixture"}));
      builder.onLoad({filter:/.*/,namespace:"fixture"},args=>({contents:args.path.endsWith("navigation")
        ? 'const router={refresh(){},push(href){window.navigated=href;},replace(href){window.navigated=href;}};export const usePathname=()=>location.pathname,useSearchParams=()=>new URLSearchParams(location.search),useRouter=()=>router;'
        : args.path.endsWith("dynamic") ? 'import {lazy,Suspense,createElement} from "react";export default function dynamic(load){const C=lazy(async()=>{const v=await load();return{default:v.default??v}});return props=>createElement(Suspense,{fallback:null},createElement(C,props));}' : args.path.endsWith("image") ? 'import{createElement}from"react";export const getImageProps=props=>({props});export default function Image({fill,priority,unoptimized,...props}){return createElement("img",props);}' : 'import{createElement}from"react";export default function Link({children,href,prefetch,...props}){return createElement("a",{...props,href},children)}',loader:"js",resolveDir:path.join(root,"apps/web")}));
    }}]});
  const webRequire=createRequire(path.join(root,"apps/web/package.json"));
  const postcss=createRequire(webRequire.resolve("@tailwindcss/postcss"))("postcss");
  const css=(await postcss([webRequire("@tailwindcss/postcss")({base:path.join(root,"apps/web")})]).process(fs.readFileSync(path.join(root,"apps/web/app/globals.css"),"utf8"),{from:path.join(root,"apps/web/app/globals.css")})).css;
  server=http.createServer((req,res)=>{const pathname=new URL(req.url,"http://fixture.invalid").pathname;res.setHeader("content-type",pathname==="/fixture.js"?"text/javascript":pathname==="/fixture.css"?"text/css":"text/html");res.end(pathname==="/fixture.js"?fs.readFileSync(path.join(directory,"fixture.js")):pathname==="/fixture.css"?css:'<!doctype html><html lang="en"><head><title>Booking status corrections</title><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><style>body{font-family:system-ui}main{padding:24px;max-width:1280px;margin:auto}</style></head><body><main id="root"></main><script src="/fixture.js"></script></body></html>');});
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));base=`http://127.0.0.1:${server.address().port}`;
  browser=await chromium.launch({headless:true});
});
beforeEach(async()=>{context=await browser.newContext({viewport:{width:1280,height:900},reducedMotion:"reduce"});page=await context.newPage();page.setDefaultTimeout(7000);errors=[];page.on("pageerror",e=>errors.push(e.message));});
afterEach(async()=>{await context.close();assert.deepEqual(errors,[]);});
after(async()=>{await browser?.close();if(server)await new Promise(resolve=>server.close(resolve));if(directory&&path.dirname(directory)===os.tmpdir()&&path.basename(directory).startsWith("fp-status-correction-tests-"))fs.rmSync(directory,{recursive:true});});

const dialog=()=>page.getByRole("dialog");
async function open(query=""){await page.goto(base+query);await page.getByRole("button",{name:query.includes("partner")?"Request guest restoration":"Change booking status",exact:true}).click();await dialog().getByText("Cancelled guests to restore",{exact:true}).waitFor();}
async function patch(value){await page.evaluate(value=>Object.assign(window.correctionState,value),value);}
async function reason(value="Owner checked the guest selection and reviewed all charges."){await dialog().getByRole("textbox",{name:"Correction reason",exact:true}).fill(value);}
async function preview(){await dialog().getByText("Reviewed impact",{exact:true}).waitFor();}
async function posts(){return page.evaluate(()=>window.correctionState.requests.filter(r=>r.method==="POST"&&!r.path.endsWith("/status-preview")));}
test("Owner restores selected guests using accepted charges and a fresh reviewed preview",async()=>{
 await open();await dialog().getByRole("checkbox",{name:"Bob",exact:true}).uncheck();await preview();await reason();await dialog().getByRole("button",{name:"Confirm booking correction",exact:true}).click();await dialog().getByText("Booking change saved.",{exact:true}).waitFor();
 const body=(await posts())[0].body;assert.equal(body.targetStatus,"CONFIRMED");assert.equal(body.operation,"RESTORE_GUESTS");assert.deepEqual(body.restorations[0].travelerKeys,["a1","c1"]);assert.equal(body.expectedVersion,2);assert.equal(body.previewToken,"signed-review-token-valid");
});
test("Owner changes a cancelled past booking to Completed and sees separate financial review",async()=>{
 await open("?past");await preview();await dialog().getByText("Operational completion will be saved. The restored tour settlement must be reviewed and posted separately.",{exact:true}).waitFor();await reason();await dialog().getByRole("button",{name:"Confirm booking correction",exact:true}).click();await dialog().getByText("Booking change saved.",{exact:true}).waitFor();assert.equal((await posts())[0].body.targetStatus,"COMPLETED");
});
test("Required document waivers are explicit and cannot be skipped",async()=>{
 await open("?past&documents");await preview();await reason();await expect(dialog().getByRole("button",{name:"Confirm booking correction",exact:true})).toBeDisabled();
 await dialog().getByRole("checkbox",{name:"Explicitly waive this required document",exact:true}).check();await expect(dialog().getByRole("button",{name:"Confirm booking correction",exact:true})).toBeEnabled();await dialog().getByRole("button",{name:"Confirm booking correction",exact:true}).click();await dialog().getByText("Booking change saved.",{exact:true}).waitFor();assert.deepEqual((await posts())[0].body.waiverKeys,["document:passport:booking"]);
});
test("Ambiguous extras require an explicit age quantity selection",async()=>{
 await open("?extras");await reason();await preview();await expect(dialog().getByRole("button",{name:"Confirm booking correction",exact:true})).toBeDisabled();
 await dialog().getByRole("spinbutton",{name:"Lunch Adults",exact:true}).fill("1");await expect(dialog().getByRole("button",{name:"Confirm booking correction",exact:true})).toBeEnabled();await dialog().getByRole("button",{name:"Confirm booking correction",exact:true}).click();await dialog().getByText("Booking change saved.",{exact:true}).waitFor();assert.equal((await posts())[0].body.restorations[0].extraQuantities.lunch.adultCount,1);
});
test("Partner requests stay pending until approval and can be withdrawn",async()=>{
 await open("?partner");await preview();await reason("Please restore the selected cancelled guests before the tour time slot.");await dialog().getByRole("button",{name:"Send restoration request",exact:true}).click();await dialog().getByText("Booking change saved.",{exact:true}).waitFor();await dialog().getByText("Restoration awaiting review",{exact:true}).waitFor();
 assert.equal((await posts())[0].path.endsWith("/restoration-requests"),true);assert.equal(await dialog().getByRole("combobox",{name:"New status",exact:true}).count(),0);
 await dialog().getByRole("button",{name:"Withdraw restoration request",exact:true}).click();await expect(dialog().getByText("Restoration awaiting review",{exact:true})).toHaveCount(0);assert.equal((await posts())[1].path.endsWith("/withdraw"),true);
});
test("Partner requests close when the tour time slot starts without exposing a save action",async()=>{
 await open("?partner&past");await dialog().getByText("Restoration requests close when the tour time slot starts. Contact Admin for a correction.",{exact:true}).waitFor();assert.equal(await dialog().getByRole("button",{name:"Send restoration request",exact:true}).count(),0);
});
test("Owner approval reviews the requested selection and uses the decision endpoint",async()=>{
 await open("?approval");await preview();await reason("Owner approved the exact guests requested by the partner.");await dialog().getByRole("button",{name:"Approve restoration",exact:true}).click();await dialog().getByText("Booking change saved.",{exact:true}).waitFor();const body=(await posts())[0].body;assert.equal(body.decision,"APPROVE");assert.deepEqual(body.command.restorations[0].travelerKeys,["a1","a2","c1"]);
});
test("Conflicts preserve the reason and selections until an explicit reload",async()=>{
 await open();await preview();await reason("My unsaved correction reason must be retained.");await patch({failSave:409});await dialog().getByRole("button",{name:"Confirm booking correction",exact:true}).click();await dialog().getByRole("alert").waitFor();await expect(dialog().getByRole("textbox",{name:"Correction reason",exact:true})).toHaveValue("My unsaved correction reason must be retained.");await expect(dialog().getByRole("button",{name:"Confirm booking correction",exact:true})).toBeDisabled();
 await patch({failSave:0});await dialog().getByRole("button",{name:"Reload current values",exact:true}).click();await expect(dialog().getByRole("button",{name:"Confirm booking correction",exact:true})).toBeEnabled();
});
test("Malformed previews cannot enable confirmation and retry can recover",async()=>{
 await page.goto(base);await patch({malformed:true});await page.getByRole("button",{name:"Change booking status",exact:true}).click();await dialog().getByText("The correction preview is invalid. Retry before saving.",{exact:true}).waitFor();await reason();await expect(dialog().getByRole("button",{name:"Confirm booking correction",exact:true})).toBeDisabled();await patch({malformed:false});await dialog().getByRole("button",{name:"Retry preview",exact:true}).click();await expect(dialog().getByRole("button",{name:"Confirm booking correction",exact:true})).toBeEnabled();
});
test("A committed change with refresh failure is reported separately and retried without another write",async()=>{
 await open();await preview();await reason();await patch({failRefresh:true});await dialog().getByRole("button",{name:"Confirm booking correction",exact:true}).click();await dialog().getByText("The change was saved, but booking data could not refresh. Retry refresh.",{exact:true}).waitFor();assert.equal((await posts()).length,1);await patch({failRefresh:false});await dialog().getByRole("button",{name:"Retry refresh",exact:true}).click();await expect(dialog().getByText("The change was saved, but booking data could not refresh. Retry refresh.",{exact:true})).toHaveCount(0);assert.equal((await posts()).length,1);
});
test("Saving cannot be duplicated or dismissed while pending",async()=>{
 await open();await preview();await reason();await patch({hold:"/status-corrections"});await dialog().getByRole("button",{name:"Confirm booking correction",exact:true}).dblclick();await page.waitForFunction(()=>window.correctionState.held.length===1);await page.keyboard.press("Escape");await expect(dialog()).toHaveCount(1);await expect(dialog().getByRole("button",{name:"Close",exact:true})).toBeDisabled();assert.equal((await posts()).length,1);await page.evaluate(()=>{window.correctionState.hold="";window.correctionState.held.splice(0).forEach(resolve=>resolve());});await dialog().getByText("Booking change saved.",{exact:true}).waitFor();
});
test("Platform staff cannot initiate an owner-only correction",async()=>{
 await page.goto(base+"?staff");assert.equal(await page.getByRole("button",{name:"Change booking status",exact:true}).count(),0);
 await page.goto(base+"?staff&forceOpen");await dialog().getByText(/Current status/).waitFor();assert.equal(await dialog().getByRole("button",{name:"Confirm booking correction",exact:true}).count(),0);
});
test("The live Approvals queue loads later restoration pages and retries a failed request",async()=>{
 await page.goto(base+"?view=queue&tab=RESTORATIONS&failQueue");
 await page.getByText("Restoration queue temporarily unavailable.",{exact:true}).waitFor();
 await expect(page.getByText("No restoration requests awaiting review",{exact:true})).toHaveCount(0);
 await patch({failQueue:false});
 await page.getByRole("button",{name:"Retry loading restoration requests",exact:true}).click();
 await page.getByText("FP-RESTORE-FIRST",{exact:true}).waitFor();
 await page.getByRole("button",{name:"Load more restoration requests",exact:true}).click();
 await page.getByText("FP-RESTORE-LATER",{exact:true}).waitFor();
 await expect(page.getByText("FP-RESTORE-FIRST",{exact:true})).toBeVisible();
 const query=await page.evaluate(()=>window.correctionState.requests.find(r=>r.query.cursor)?.query);
 assert.equal(query.cursor,"00000000-0000-4000-8000-000000000003");
});
test("A legacy restoration notification can look up a ticket past the first page",async()=>{
 await page.goto(base+"?view=queue&restorationRequestId=00000000-0000-4000-8000-000000000004");
 await page.waitForFunction(()=>window.correctionState.requests.some(r=>r.path.endsWith("/submitted/00000000-0000-4000-8000-000000000005")));
 const lookup=await page.evaluate(()=>window.correctionState.requests.find(r=>r.query.requestId)?.query);
 assert.equal(lookup.requestId,"00000000-0000-4000-8000-000000000004");
});
test("The live restoration review panel opens the pending request and preselects its guests",async()=>{
 await page.goto(base+"?view=review&approval");
 await page.getByText(/Partner asks to restore the cancelled guests/).waitFor();
 await expect(page.getByRole("checkbox",{name:/Alice/})).toBeChecked();
 const approve=page.getByRole("button",{name:"Approve restoration",exact:true});
 const reasonInput=page.getByRole("textbox",{name:/Correction reason/});
 await approve.click();
 await expect(page.getByRole("alert").filter({hasText:"Provide a clear reason of at least 10 characters."})).toHaveCount(1);
 await expect(reasonInput).toBeFocused();
 assert.equal((await posts()).length,0);
 await reasonInput.fill("The owner checked the exact requested guests.");
 await patch({failSave:503});
 await approve.click();
 await page.getByText("Write failed",{exact:true}).waitFor();
 await expect(reasonInput).toHaveValue("The owner checked the exact requested guests.");
 await patch({failSave:0});
 await approve.click();
 await page.getByText("Restoration approved and booking reinstated.",{exact:true}).waitFor();
 await expect(approve).toHaveCount(0);
 assert.equal((await posts()).at(-1).body.decision,"APPROVE");
});
test("An old restoration link cannot open the decision controls for a newer request",async()=>{
 await page.goto(base+"?view=review&approval&request=00000000-0000-4000-8000-000000000004");
 await page.getByText("No pending restoration request found for this booking.",{exact:true}).waitFor();
 await expect(page.getByRole("button",{name:"Approve restoration",exact:true})).toHaveCount(0);
});
test("Completed booking status correction defaults to Cancelled without identical status error",async()=>{
 await page.goto(base+"?completed&past");
 await page.getByRole("button",{name:"Change booking status",exact:true}).click();
 await dialog().getByText(/Current status/).waitFor();
 await expect(dialog().getByText("This action does not change the booking.")).toHaveCount(0);
 const select=dialog().getByRole("combobox",{name:"New status",exact:true});
 await expect(select).toContainText("Cancelled");
 await select.click();
 await expect(page.getByRole("option",{name:"Completed",exact:true})).toHaveCount(0);
 await page.getByRole("option",{name:"Cancelled",exact:true}).click();
});
test("Desktop and mobile Arabic dark correction dialogs are accessible and fit the viewport",async()=>{
 const output=path.join(root,"output","booking-status-corrections");fs.mkdirSync(output,{recursive:true});
 async function accessible(name){
  await dialog().evaluate(async element=>{await document.fonts.ready;await Promise.all(element.getAnimations({subtree:true}).filter(animation=>animation.effect?.getTiming().iterations!==Infinity).map(animation=>animation.finished.catch(()=>{})));await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));});
  const issues=await new AxeBuilder({page}).include('[role="dialog"]').analyze();fs.writeFileSync(path.join(output,name+'-accessibility.json'),JSON.stringify(issues.violations,null,2));assert.deepEqual(issues.violations,[]);
 }
 await open();await preview();await accessible('desktop');await page.screenshot({path:path.join(output,"desktop.png")});await page.keyboard.press("Escape");await expect(page.getByRole("button",{name:"Change booking status",exact:true})).toBeFocused();
 await page.setViewportSize({width:390,height:844});await page.goto(base+"?locale=ar&dark");await page.getByRole("button",{name:"Change booking status",exact:true}).click();await dialog().getByText(bookingDetailsDefaults("ar")["Reviewed impact"]??"Reviewed impact",{exact:true}).waitFor();await accessible('mobile-arabic-dark');const box=await dialog().boundingBox();assert.ok(box.x>=0&&box.x+box.width<=390);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:path.join(output,"mobile-arabic-dark.png")});
});

