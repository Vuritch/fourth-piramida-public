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
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "fp-partner-editing-tests-"));
  await build({ entryPoints: [path.join(root, "scripts/partner-editing-fixture.tsx")], outfile: path.join(directory, "fixture.js"),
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
  if(directory && path.dirname(directory)===os.tmpdir() && path.basename(directory).startsWith("fp-partner-editing-tests-")) fs.rmSync(directory,{recursive:true});
});
async function open(scenario = "waiting", mode = "partner") {
  await page.goto(`${base}/?case=${scenario}&mode=${mode}`);
  if (!["cancelled", "completed", "cancellation"].includes(scenario) && !(mode === "platform" && scenario === "pending")) await page.locator("#amendment-lead-name").waitFor();
}
async function patch(values) { await page.evaluate(values => Object.assign(window.partnerEditing, values), values); }
async function writes(suffix = "") { return page.evaluate(suffix => window.partnerEditing.requests.filter(r => r.method !== "GET" && !r.path.endsWith("/preview") && r.path.endsWith(suffix)), suffix); }
async function save(name) { const button = page.getByRole("button", { name, exact: true }); await button.waitFor(); await page.waitForFunction(name => [...document.querySelectorAll("button")].some(button => button.textContent === name && !button.disabled), name); await button.click(); }
async function select(id, name) { await page.locator(id).click(); await page.getByRole("option", { name, exact: true }).click(); }

test("opening and closing the waiting editor never changes the booking or releases seats", async () => {
  await open(); await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await page.getByText("Editor closed", { exact: true }).waitFor(); assert.equal((await writes()).length, 0);
});
test("Partner edits before first approval save through the waiting route with version and preview token", async () => {
  await open(); await page.locator("#amendment-lead-name").fill("Corrected leader"); await page.locator("#amendment-room").fill("402");
  await save("Save changes for Admin review"); await page.waitForFunction(() => window.partnerEditing.saved === 1 && !window.partnerEditing.busy);
  const [write] = await writes("/edit/save"); assert.equal(write.body.version, 1); assert.equal(write.body.previewToken, "a".repeat(64));
  assert.equal(write.body.fields.leadGuestName, "Corrected leader"); assert.equal(write.body.fields.roomNumber, "402");
  assert.equal(await page.evaluate(() => window.partnerEditing.booking.version), 2); assert.equal(await page.evaluate(() => window.partnerEditing.dirty), false);
});
test("same-tour date, tour time slot and headcount edits retain hidden partner fields", async () => {
  await open(); await page.getByRole("button", { name: "Add adult", exact: true }).click(); await page.locator("#amendment-date").fill("2099-10-11");
  assert.equal(await page.locator("#amendment-tour").isDisabled(), true); await select("#amendment-departure", "14:00");
  assert.equal(await page.locator("#amendment-language").count(), 0);
  assert.equal(await page.locator("#amendment-email").count(), 0);
  assert.equal(await page.getByText("Individual Traveler Names (Optional)", { exact: true }).count(), 0);
  await save("Save changes for Admin review");
  await page.waitForFunction(() => window.partnerEditing.saved === 1 && !window.partnerEditing.busy);
  const [write] = await writes("/edit/save"); assert.equal(write.body.fields.productId, undefined); assert.equal(write.body.fields.serviceDate, "2099-10-11");
  assert.equal(write.body.fields.departureLocalTime, "14:00"); assert.equal(write.body.fields.guestLanguageCode, undefined); assert.equal(write.body.fields.adultCount, 3);
});
test("the tour selector stays locked on confirmed partner bookings", async () => {
  await open("confirmed"); assert.equal(await page.locator("#amendment-tour").isDisabled(),true);
  assert.equal(await page.evaluate(() => window.partnerEditing.booking.productId), "product-1");
});
test("closing unsaved edits requires an explicit discard and performs no write", async () => {
  await open(); await page.locator("#amendment-lead-name").fill("Unsent correction"); await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await page.getByRole("button", { name: "Keep editing", exact: true }).click(); assert.equal(await page.locator("#amendment-lead-name").inputValue(), "Unsent correction");
  await page.getByRole("button", { name: "Close dialog", exact: true }).click(); await page.getByRole("button", { name: "Close form", exact: true }).click();
  await page.getByText("Editor closed", { exact: true }).waitFor(); assert.equal((await writes()).length, 0);
});
test("pending request preloads proposed fields; further hotel corrections revise the request without applying them", async () => {
  await open("pending"); assert.equal(await page.locator("#amendment-hotel").inputValue(), "Requested hotel");
  assert.equal(await page.getByRole("button", { name: "Update requested changes", exact: true }).isDisabled(), true);
  await page.locator("#amendment-hotel").fill("Corrected requested hotel"); await save("Update requested changes");
  await page.waitForFunction(() => window.partnerEditing.saved === 1 && !window.partnerEditing.busy);
  const [write] = await writes("/revise"); assert.ok(write.path.endsWith("/amendments/request-1/revise"));
  assert.equal(write.body.fields.adultCount, 3); assert.equal(write.body.fields.pickupHotelName, "Corrected requested hotel");
  assert.equal((await writes("/apply")).length, 0); assert.equal(await page.evaluate(() => window.partnerEditing.booking.pickupHotelName), "Original hotel");
  assert.equal(await page.evaluate(() => window.partnerEditing.booking.version), 1); assert.equal(await page.evaluate(() => window.partnerEditing.dirty), false);
});
test("reset discards only unsaved corrections and retains the latest pending request", async () => {
  await open("pending"); await page.locator("#amendment-hotel").fill("Unsent hotel"); await page.getByRole("button", { name: "Reset all changes", exact: true }).click();
  assert.equal(await page.locator("#amendment-hotel").inputValue(), "Requested hotel"); assert.equal(await page.getByRole("button", { name: "Update requested changes", exact: true }).isDisabled(), true);
});
test("withdrawal requires confirmation and keeps the original booking after all proposed changes are reverted", async () => {
  await open("pending"); await page.getByRole("button", { name: "Remove adult", exact: true }).click(); await page.locator("#amendment-hotel").fill("Original hotel");
  await page.getByRole("button", { name: "Withdraw requested changes", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancel", exact: true }).click(); assert.equal((await writes()).length, 0);
  await page.getByRole("button", { name: "Withdraw requested changes", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Withdraw requested changes", exact: true }).click();
  await page.waitForFunction(() => window.partnerEditing.saved === 1 && !window.partnerEditing.busy);
  assert.equal((await writes("/withdraw")).length, 1); assert.equal(await page.evaluate(() => window.partnerEditing.booking.adultCount), 2);
  assert.equal(await page.evaluate(() => window.partnerEditing.booking.version), 1); assert.equal(await page.getByRole("button", { name: "Update requested changes", exact: true }).count(), 0);
});
test("failed saves retain typed values and can be retried successfully", async () => {
  await open(); await patch({ saveFailure: "network" }); await page.locator("#amendment-lead-name").fill("Retained name"); await save("Save changes for Admin review");
  await page.getByText("The save failed. Your existing booking is unchanged.", { exact: true }).first().waitFor(); assert.equal(await page.locator("#amendment-lead-name").inputValue(), "Retained name");
  assert.equal(await page.evaluate(() => window.partnerEditing.saved), 0); await patch({ saveFailure: "" }); await save("Save changes for Admin review");
  await page.waitForFunction(() => window.partnerEditing.saved === 1 && !window.partnerEditing.busy); assert.equal(await page.evaluate(() => window.partnerEditing.booking.leadGuestName), "Retained name");
});
test("conflicting revisions retain unsaved edits and reload the newest request before a new save", async () => {
  await open("pending"); await patch({ saveFailure: "conflict" }); await page.locator("#amendment-room").fill("704"); await save("Update requested changes");
  await page.getByRole("button", { name: "Reload latest details and keep my edits", exact: true }).waitFor(); assert.equal(await page.locator("#amendment-room").inputValue(), "704");
  await page.evaluate(() => { window.partnerEditing.amendments[0].id = "request-new"; window.partnerEditing.amendments[0].proposedFields.pickupHotelName = "Newer requested hotel"; window.partnerEditing.saveFailure = ""; });
  await page.getByRole("button", { name: "Reload latest details and keep my edits", exact: true }).click();
  await page.waitForFunction(() => document.querySelector("#amendment-hotel")?.value === "Newer requested hotel");
  assert.equal(await page.locator("#amendment-room").inputValue(), "704"); await save("Update requested changes");
  await page.waitForFunction(() => window.partnerEditing.saved === 1 && !window.partnerEditing.busy); assert.ok((await writes("/revise")).at(-1).path.endsWith("/request-new/revise"));
});
test("failed amendment history never becomes an empty successful list", async () => {
  await page.goto(`${base}/?case=pending&readFail=1`); await page.getByRole("button", { name: "Reload booking details", exact: true }).waitFor();
  assert.equal(await page.locator("#amendment-lead-name").count(), 0); assert.equal((await writes()).length, 0);
  await patch({ readFailure: "" }); await page.getByRole("button", { name: "Reload booking details", exact: true }).click();
  await page.locator("#amendment-lead-name").waitFor(); assert.equal(await page.locator("#amendment-hotel").inputValue(), "Requested hotel");
});
test("failed conflict reload retains typed values and keeps editing blocked until a complete retry", async () => {
  await open("pending"); await patch({ readFailure: "/amendments" });
  await patch({ saveFailure: "conflict" }); await page.locator("#amendment-room").fill("705"); await save("Update requested changes");
  await page.getByRole("button", { name: "Reload latest details and keep my edits", exact: true }).click();
  await page.getByText("The requested booking information could not be loaded.", { exact: true }).waitFor();
  assert.equal(await page.locator("#amendment-room").inputValue(), "705"); assert.equal((await writes("/apply")).length, 0);
  await patch({ readFailure: "", saveFailure: "" }); await page.getByRole("button", { name: "Reload latest details and keep my edits", exact: true }).click();
  assert.equal(await page.locator("#amendment-room").inputValue(), "705");
});
test("malformed pricing blocks Save and cannot be treated as a zero-price success", async () => {
  await open(); await patch({ previewFailure: "malformed" }); await page.locator("#amendment-room").fill("403");
  await page.getByText("The amendment quote response is invalid. Retry pricing.", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Save changes for Admin review", exact: true }).isDisabled(), true); assert.equal((await writes()).length, 0);
});
test("busy saves cannot be closed or submitted twice", async () => {
  await open(); await patch({ holdSave: true }); await page.locator("#amendment-room").fill("405"); await save("Save changes for Admin review");
  await page.waitForFunction(() => window.partnerEditing.held.length === 1); await page.keyboard.press("Escape"); assert.equal(await page.locator("#amendment-room").count(), 1);
  assert.equal(await page.getByRole("button", { name: "Save changes for Admin review", exact: true }).isDisabled(), true);
  await page.evaluate(() => { window.partnerEditing.holdSave = false; window.partnerEditing.held.splice(0).forEach(resolve => resolve()); });
  await page.waitForFunction(() => window.partnerEditing.saved === 1 && !window.partnerEditing.busy); assert.equal((await writes("/edit/save")).length, 1);
});
for (const scenario of ["cancelled", "completed", "cancellation"]) test(`${scenario} bookings expose no editable form`, async () => {
  await open(scenario); await page.waitForTimeout(150); assert.equal(await page.locator("#amendment-lead-name").count(), 0); assert.equal((await writes()).length, 0);
});
test("Admin's direct editor stays locked during pending amendment review", async () => {
  await open("pending", "platform"); await page.waitForTimeout(150); assert.equal(await page.locator("#amendment-lead-name").count(), 0); assert.equal((await writes("/apply")).length, 0);
});
test("confirmed hotel corrections create an approval request and preserve accepted details", async () => {
  await open("confirmed"); await page.locator("#amendment-hotel").fill("Immediate corrected hotel"); await save("Send changes for Admin review");
  await page.waitForFunction(() => window.partnerEditing.saved === 1 && !window.partnerEditing.busy); assert.equal((await writes("/apply")).length, 1); assert.equal((await writes("/revise")).length, 0); assert.equal(await page.evaluate(()=>window.partnerEditing.booking.pickupHotelName),"Original hotel"); assert.equal(await page.evaluate(()=>window.partnerEditing.booking.hasPendingAmendment),true);
});
test("the price comparison uses the booking's settlement currency", async () => {
  await open(); await page.locator("#amendment-room").fill("401"); await page.getByText("Validated", { exact: true }).waitFor();
  assert.equal(await page.locator('[role="status"]').filter({ hasText: "Price Impact" }).getByText("180.00 GBP", { exact: true }).count(), 2);
});
async function changeBookingBehindDialog() {
  await page.evaluate(() => { window.partnerEditing.booking.version = 2; window.partnerEditing.booking.leadGuestName = "Newer unseen leader"; window.dispatchEvent(new CustomEvent("notifications:changed", { detail: { remote: true } })); });
  await page.waitForFunction(() => window.partnerEditing.requests.filter(request => request.path.includes("/bookings/list")).length >= 2);
  await page.waitForTimeout(100);
}
test("Admin confirmation sends the displayed version despite a booking changed behind the dialog", async () => {
  await page.goto(`${base}/?case=approval&bookingId=booking-1`);
  const pageConfirm = page.getByRole("button", { name: "Confirm & lock booking", exact: true }).first();
  await pageConfirm.waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll("button")].some(button => button.textContent === "Confirm & lock booking" && !button.disabled));
  await pageConfirm.click();
  const dialog = page.getByRole("dialog"); await dialog.getByText("Confirm & lock this booking?", { exact: true }).waitFor();
  await page.evaluate(() => { window.partnerEditing.booking.version = 2; });
  await dialog.getByRole("button", { name: "Confirm & lock booking", exact: true }).click();
  await page.getByText("The Partner updated this booking. Reload and review the latest details before deciding.", { exact: true }).first().waitFor();
  assert.equal((await writes("/confirm"))[0].body.expectedVersion, 1); assert.equal(await page.evaluate(() => window.partnerEditing.saved), 0);
});
for (const noAvailability of [false,true]) test(`Admin requests changes with ${noAvailability ? "No availability" : "only a typed reason"}`, async () => {
  await page.goto(`${base}/?case=approval&bookingId=booking-1`);
  await page.getByRole("button",{name:"Request Changes",exact:true}).click();
  const dialog=page.getByRole("dialog");await dialog.locator("#reason").fill("Please review the requested service date.");
  if(noAvailability)await dialog.getByRole("button",{name:"No availability",exact:true}).click();
  await dialog.getByRole("button",{name:"Send Change Request",exact:true}).click();
  await page.waitForFunction(()=>window.partnerEditing.saved===1);
  const [request]=await writes("/request-changes");
  assert.deepEqual(request.body.affectedSections,noAvailability?["NO_AVAILABILITY"]:[]);
  assert.equal(request.body.expectedVersion,1);
});
test("Admin rejection retains the version reviewed when opening the decision dialog", async () => {
  await page.goto(`${base}/?case=table&mode=platform`); await page.getByRole("button", { name: "More booking actions", exact: true }).click();
  await page.getByRole("menuitem", { name: "Reject Booking", exact: true }).click();
  await page.locator("#decision-reason").fill("Decision based on the reviewed details"); await changeBookingBehindDialog();
  await page.getByRole("button", { name: "Save Decision", exact: true }).click();
  await page.getByText("The Partner updated this booking. Reload and review the latest details before deciding.", { exact: true }).first().waitFor();
  assert.equal((await writes("/reject"))[0].body.expectedVersion, 1); assert.equal(await page.evaluate(() => window.partnerEditing.saved), 0);
});
test("Partner can reach the waiting editor from the actual Reservations Desk action menu", async () => {
  await page.goto(`${base}/?case=table&mode=partner`); await page.getByRole("button", { name: "More booking actions", exact: true }).click();
  await page.getByRole("menuitem", { name: "Edit booking", exact: true }).click(); await page.locator("#amendment-lead-name").waitFor();
  await page.locator("#amendment-room").fill("409"); await save("Save changes for Admin review"); await page.waitForFunction(() => window.partnerEditing.saved === 1 && !window.partnerEditing.busy);
  assert.equal((await writes("/edit/save")).length, 1);
});

test("a saved Partner amendment with a failed reload blocks resubmission and recovers through reads", async () => {
  await open(); await patch({ afterSaveReadFailure: '/amendments' });
  await page.locator('#amendment-room').fill('711'); await save('Save changes for Admin review');
  await page.getByText('Your change was saved, but the latest details could not be loaded. Reload the latest details before making another change.', { exact: true }).first().waitFor();
  assert.equal((await writes('/edit/save')).length, 1);
  assert.equal(await page.getByRole('button', { name: 'Save changes for Admin review', exact: true }).isDisabled(), true);
  await patch({ readFailure: '', afterSaveReadFailure: '' });
  await page.getByRole('button', { name: 'Reload latest details and keep my edits', exact: true }).click();
  await page.getByRole('button', { name: 'Reload latest details and keep my edits', exact: true }).waitFor({ state: 'hidden' });
  assert.equal(await page.locator('#amendment-room').inputValue(), '711');
  assert.equal(await page.evaluate(() => window.partnerEditing.booking.version), 2);
  assert.equal((await writes('/edit/save')).length, 1);
});

test("a successful Admin approval is not reported as a failed decision when reloading the queue fails", async () => {
  await page.goto(`${base}/?case=approval&bookingId=booking-1`);
  const approve = page.getByRole('button', { name: 'Confirm & lock booking', exact: true }).first();
  await approve.waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some(button => button.textContent === 'Confirm & lock booking' && !button.disabled));
  await approve.click(); await patch({ afterSaveReadFailure: '/submitted' });
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm & lock booking', exact: true }).click();
  await page.getByText('Booking Confirmed & Locked', { exact: true }).waitFor();
  await page.getByText('Your change was saved, but the latest details could not be loaded. Reload the latest details before making another change.', { exact: true }).waitFor();
  assert.equal(await page.getByText('Decision Error', { exact: true }).count(), 0);
  assert.equal((await writes('/confirm')).length, 1);
  await patch({ readFailure: '', afterSaveReadFailure: '' });
  await page.getByRole('button', { name: 'Try again', exact: true }).click();
  await page.getByRole('button', { name: 'Try again', exact: true }).waitFor({ state: 'hidden' });
  assert.equal((await writes('/confirm')).length, 1);
});
