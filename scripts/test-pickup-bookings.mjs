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
before(async () => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "fp-pickup-booking-tests-"));
  await build({ entryPoints:[path.join(root,"scripts/pickup-booking-fixture.tsx")], outfile:path.join(directory,"fixture.js"),
    bundle:true, platform:"browser", format:"iife", jsx:"automatic", define:{"process.env.NODE_ENV":'"production"'},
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
  server=http.createServer((req,res)=>{const pathname=new URL(req.url,"http://fixture.invalid").pathname;res.setHeader("content-type",pathname==="/fixture.js"?"text/javascript":pathname==="/fixture.css"?"text/css":"text/html");res.end(pathname==="/fixture.js"?fs.readFileSync(path.join(directory,"fixture.js")):pathname==="/fixture.css"?css:'<!doctype html><html lang="en"><head><title>Booking pickups</title><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><style>body{font-family:system-ui}main{padding:24px;max-width:1280px;margin:auto}</style></head><body><main id="root"></main><script src="/fixture.js"></script></body></html>');});
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));base=`http://127.0.0.1:${server.address().port}`;
  browser=await chromium.launch({headless:true});
});
beforeEach(async()=>{context=await browser.newContext({viewport:{width:1280,height:900}});page=await context.newPage();page.setDefaultTimeout(7000);errors=[];page.on("pageerror",e=>errors.push(e.message));});
afterEach(async()=>{await context.close();assert.deepEqual(errors,[]);});
after(async()=>{await browser?.close();if(server)await new Promise(resolve=>server.close(resolve));if(directory&&path.dirname(directory)===os.tmpdir()&&path.basename(directory).startsWith("fp-pickup-booking-tests-"))fs.rmSync(directory,{recursive:true});});

const id = "00000000-0000-4000-8000-000000000001";
const bookingRow = () => page.locator(`[data-booking-id="${id}"]`);
const dialog = () => page.getByRole("dialog");
async function open(query = "") { await page.goto(base + query); await bookingRow().waitFor(); }
async function popup(query = "") { await open(query); await bookingRow().getByRole("button", { name: /^(Pickup|Pickup arranged)$/ }).click(); await dialog().getByLabel("Pickup time").waitFor(); }
async function patch(value) { await page.evaluate(value => Object.assign(window.pickupState, value), value); }
async function writes() { return page.evaluate(() => window.pickupState.requests.filter(item => item.method === "PUT")); }
async function typeTime(value = "07:45") { await dialog().getByLabel("Pickup time").fill(value); await dialog().getByLabel("Guest instructions").focus(); }
async function refreshRows() { await page.evaluate(() => window.dispatchEvent(new CustomEvent("bookings:refresh", { detail: { remote: false } }))); }
test("Admin action sits below View booking, saves only public fields, and becomes arranged immediately", async () => {
  await popup(); await dialog().getByText("Booking details still needed", { exact: true }).waitFor();
  assert.equal(await dialog().getByLabel("Operations note").count(), 0); assert.equal(await dialog().getByLabel("Reason for this change").count(), 0);
  await typeTime(); await dialog().getByRole("button", { name: "Gate", exact: true }).click();
  await dialog().getByRole("button", { name: "Save pickup", exact: true }).click(); await expect(dialog()).toHaveCount(0);
  assert.deepEqual((await writes())[0].body, { expectedVersion: 2, pickupLocalTime: "07:45", pickupPartnerNote: "Gate" });
  const action = bookingRow().getByRole("button", { name: "Pickup arranged", exact: true }); await action.waitFor();
  const view = await bookingRow().getByRole("button", { name: "View booking", exact: true }).boundingBox(), pickup = await action.boundingBox(); assert.ok(pickup.y >= view.y + view.height);
  await action.click(); await expect(dialog().getByLabel("Pickup time")).toHaveValue("07:45"); await expect(dialog().getByRole("button", { name: "Save pickup", exact: true })).toBeDisabled();
});
test("Gate and Reception replace all instructions and remain editable", async () => {
  await popup("?arranged"); const notes = dialog().getByLabel("Guest instructions");
  await notes.fill("Existing text"); await dialog().getByRole("button", { name: "Gate", exact: true }).click(); await expect(notes).toHaveValue("Gate");
  await dialog().getByRole("button", { name: "Reception", exact: true }).click(); await expect(notes).toHaveValue("Reception");
  await notes.fill("Reception. Ask for Omar."); await dialog().getByRole("button", { name: "Save pickup", exact: true }).click(); await expect(dialog()).toHaveCount(0);
  assert.equal((await writes())[0].body.pickupPartnerNote, "Reception. Ask for Omar.");
});
test("Missing hotel, room and required documents warn without blocking a valid save", async () => {
  await open(); await page.evaluate(() => { Object.assign(window.pickupState.row, { pickupHotelName: null, roomNumber: null }); window.pickupState.missing.push({ key: "hotel", kind: "HOTEL_NAME", title: "Hotel name" }, { key: "room", kind: "ROOM_NUMBER", title: "Room number" }); });
  await bookingRow().getByRole("button", { name: "Pickup", exact: true }).click(); await dialog().getByText("Passport", { exact: true }).waitFor();
  await dialog().getByText("Pickup can still be saved. These booking requirements remain outstanding.", { exact: true }).waitFor(); await typeTime();
  await dialog().getByRole("button", { name: "Save pickup", exact: true }).click(); await expect(dialog()).toHaveCount(0); assert.equal((await writes()).length, 1);
});
test("Warnings failure is retryable and does not block Save", async () => {
  await open(); await patch({ failWarnings: true }); await bookingRow().getByRole("button", { name: "Pickup", exact: true }).click(); await dialog().getByText("Warnings unavailable", { exact: true }).waitFor();
  await typeTime(); await expect(dialog().getByRole("button", { name: "Save pickup", exact: true })).toBeEnabled();
  await patch({ failWarnings: false }); await dialog().getByRole("button", { name: "Retry warnings", exact: true }).click(); await dialog().getByText("Passport", { exact: true }).waitFor();
  await dialog().getByRole("button", { name: "Save pickup", exact: true }).click(); await expect(dialog()).toHaveCount(0);
});
test("Assignment load failures and malformed details disable save until a successful explicit retry", async () => {
  await open(); await patch({ failAssignment: true }); await bookingRow().getByRole("button", { name: "Pickup", exact: true }).click(); await dialog().getByRole("alert").waitFor();
  await expect(dialog().getByRole("button", { name: "Save pickup", exact: true })).toBeDisabled();
  await patch({ failAssignment: false, malformedAssignment: true }); await dialog().getByRole("button", { name: "Reload current values", exact: true }).click(); await dialog().getByRole("alert").waitFor();
  await expect(dialog().getByRole("button", { name: "Save pickup", exact: true })).toBeDisabled();
  await patch({ malformedAssignment: false }); await dialog().getByRole("button", { name: "Reload current values", exact: true }).click(); await typeTime(); await expect(dialog().getByRole("button", { name: "Save pickup", exact: true })).toBeEnabled();
});
test("Conflicts retain typed instructions and require explicit current-value reload before saving", async () => {
  await popup(); await typeTime(); await dialog().getByLabel("Guest instructions").fill("Unsaved instructions");
  await page.evaluate(() => Object.assign(window.pickupState.row, { version: 3, pickupLocalTime: "08:15", pickupPartnerNote: "Another admin", pickupArranged: true }));
  await dialog().getByRole("button", { name: "Save pickup", exact: true }).click(); await dialog().getByRole("alert").waitFor();
  await expect(dialog().getByLabel("Guest instructions")).toHaveValue("Unsaved instructions"); await expect(dialog().getByRole("button", { name: "Save pickup", exact: true })).toBeDisabled();
  await dialog().getByRole("button", { name: "Reload current values", exact: true }).click(); await expect(dialog().getByLabel("Guest instructions")).toHaveValue("Another admin");
  await typeTime(); await dialog().getByRole("button", { name: "Save pickup", exact: true }).click(); await expect(dialog()).toHaveCount(0); assert.equal((await writes())[1].body.expectedVersion, 3);
});
test("Permission-denied and server-save failures retain typed values without success", async () => {
  await popup(); await typeTime(); await dialog().getByLabel("Guest instructions").fill("Keep my draft"); await patch({ failSave: 403 });
  await dialog().getByRole("button", { name: "Save pickup", exact: true }).click(); await dialog().getByRole("alert").waitFor(); await expect(dialog().getByLabel("Guest instructions")).toHaveValue("Keep my draft");
  assert.equal(await dialog().getByText("Pickup saved", { exact: true }).count(), 0);
  await patch({ failSave: 503 }); await dialog().getByRole("button", { name: "Save pickup", exact: true }).click(); await dialog().getByRole("alert").waitFor();
  await patch({ failSave: 0 }); await dialog().getByRole("button", { name: "Save pickup", exact: true }).click(); await expect(dialog()).toHaveCount(0);
});
test("Malformed save responses require reload and never claim success", async () => {
  await popup(); await typeTime(); await patch({ malformedSave: true }); await dialog().getByRole("button", { name: "Save pickup", exact: true }).click(); await dialog().getByRole("alert").waitFor();
  await expect(dialog().getByRole("button", { name: "Save pickup", exact: true })).toBeDisabled(); assert.equal(await dialog().getByText("Pickup saved", { exact: true }).count(), 0);
  await patch({ malformedSave: false }); await dialog().getByRole("button", { name: "Reload current values", exact: true }).click(); await expect(dialog().getByLabel("Pickup time")).toHaveValue("07:45");
});
test("Saved-but-refresh-failed is separate, retains arranged row and retries without another PUT", async () => {
  await popup(); await typeTime(); await patch({ failRefresh: true }); await dialog().getByRole("button", { name: "Save pickup", exact: true }).click();
  await dialog().getByText("Pickup was saved, but booking data could not refresh.", { exact: true }).waitFor(); await dialog().getByText("Pickup saved", { exact: true }).waitFor();
  await expect(dialog().getByRole("button", { name: "Save pickup", exact: true })).toBeDisabled();
  await patch({ failRefresh: false }); await dialog().getByRole("button", { name: "Retry refresh", exact: true }).click(); await expect(dialog()).toHaveCount(0); assert.equal((await writes()).length, 1);
  await bookingRow().getByRole("button", { name: "Pickup arranged", exact: true }).waitFor();
});
test("Pending saves cannot double submit or close the dialog", async () => {
  await popup(); await typeTime(); await patch({ hold: "/pickup-assignment" }); await dialog().getByRole("button", { name: "Save pickup", exact: true }).dblclick();
  await page.waitForFunction(() => window.pickupState.held.length === 1); await page.keyboard.press("Escape"); await expect(dialog()).toHaveCount(1); await expect(dialog().getByRole("button", { name: "Close", exact: true })).toBeDisabled(); assert.equal((await writes()).length, 1);
  await page.evaluate(() => { window.pickupState.hold = ""; window.pickupState.held.splice(0).forEach(resolve => resolve()); }); await expect(dialog()).toHaveCount(0);
});
test("Invalid times and empty times cannot save; guest instructions are optional and length-limited", async () => {
  await popup(); for (const value of ["", "25:00", "08:65"]) { await typeTime(value); await expect(dialog().getByRole("button", { name: "Save pickup", exact: true })).toBeDisabled(); }
  await typeTime(); assert.equal(await dialog().getByLabel("Guest instructions").getAttribute("maxlength"), "1000"); await dialog().getByLabel("Guest instructions").fill("x".repeat(1000));
  await dialog().getByLabel("Guest instructions").fill(""); await dialog().getByRole("button", { name: "Save pickup", exact: true }).click(); await expect(dialog()).toHaveCount(0); assert.equal((await writes())[0].body.pickupPartnerNote, null);
});
test("Partner sees clickable arranged button to view pickup details without editing", async () => {
  await open("?partner&arranged");
  const action = bookingRow().getByRole("button", { name: "Pickup arranged", exact: true });
  await action.waitFor();
  await action.click();
  await dialog().getByText("Pickup time").waitFor();
  await expect(dialog().getByRole("button", { name: "Save pickup", exact: true })).toHaveCount(0);
  await dialog().getByRole("button", { name: "Close", exact: true }).click();
  await open("?denied");
  assert.equal(await bookingRow().getByRole("button", { name: "Pickup", exact: true }).count(), 0);
});
test("Shared eligibility hides controls for closed states and keeps pending amendments eligible", async () => {
  await open();
  await page.evaluate(() => {
    const original = window.pickupState.row;
    window.pickupState.otherRows = ["DRAFT", "SUBMITTED", "CANCELLED", "COMPLETED", "CANCELLATION_PENDING", "DEPARTED", "AMENDMENT_PENDING"].map((status, i) => ({ ...original, id: "state-" + i, officialReference: status, approvalStatus: ["DRAFT", "SUBMITTED"].includes(status) ? status : "CONFIRMED", exceptionStatus: status === "CANCELLED" ? "CANCELLED" : "NONE", completionStatus: status === "COMPLETED" ? "COMPLETED" : "NOT_COMPLETED", exceptionCase: status === "CANCELLATION_PENDING" ? { status: "PENDING", kind: "CANCELLATION" } : null, canArrangePickup: status === "AMENDMENT_PENDING", editedByPartner: status === "AMENDMENT_PENDING", pickupEditClosesAt: status === "DEPARTED" ? "2000-01-01T00:00:00Z" : original.pickupEditClosesAt }));
  }); await refreshRows(); await page.locator('[data-booking-id="state-6"]').waitFor();
  for (let i = 0; i < 6; i++) assert.equal(await page.locator(`[data-booking-id="state-${i}"]`).getByRole("button", { name: "Pickup", exact: true }).count(), 0);
  await page.locator('[data-booking-id="state-6"]').getByRole("button", { name: "Pickup", exact: true }).waitFor();
});
test("Deep links open pickup directly and closing preserves filters; saves retain list query", async () => {
  await open(`?pickupBookingId=${id}&status=CONFIRMED&serviceFrom=2099-10-10&serviceTo=2099-10-10`); await dialog().getByLabel("Pickup time").waitFor(); await typeTime();
  await dialog().getByRole("button", { name: "Save pickup", exact: true }).click(); await expect(dialog()).toHaveCount(0);
  const paths = await page.evaluate(() => window.pickupState.requests.filter(item => item.path.includes("/list?")).map(item => item.path)); assert.ok(paths.every(path => path.includes("status=CONFIRMED") && path.includes("serviceFrom=2099-10-10")));
  const navigated = await page.evaluate(() => window.navigated); assert.ok(navigated.includes("status=CONFIRMED")); assert.ok(!navigated.includes("pickupBookingId"));
});
test("Desktop/mobile and Arabic dark dialogs fit the viewport, use English presets and restore keyboard focus", async () => {
  const output = path.join(root, "output", "pickup-bookings"); fs.mkdirSync(output, { recursive: true });
  await popup(); await typeTime(); const issues = await new AxeBuilder({ page }).include('[role="dialog"]').analyze(); assert.deepEqual(issues.violations.map(item => ({ id: item.id, impact: item.impact })), []);
  await page.screenshot({ path: path.join(output, "desktop.png") }); await page.keyboard.press("Escape"); await expect(bookingRow().getByRole("button", { name: "Pickup", exact: true })).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 }); await open("?locale=ar&dark"); await bookingRow().getByRole("button", { name: "Pickup", exact: true }).click(); await dialog().getByRole("button", { name: "البوابة", exact: true }).click();
  await expect(dialog().getByLabel("Guest instructions")).toHaveValue("Gate"); const box = await dialog().boundingBox(); assert.ok(box.x >= 0 && box.x + box.width <= 390);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true); await page.screenshot({ path: path.join(output, "mobile-arabic-dark.png") });
});

