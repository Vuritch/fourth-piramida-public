import assert from "node:assert/strict";
import { before, after, beforeEach, afterEach, test } from "node:test";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import http from "node:http";
import { createRequire } from "node:module";
import { chromium, expect } from "@playwright/test";
const root = process.cwd(), auditDirectory = path.resolve(root, "artifacts/booking-flow-fixes-2026-10-25/components");
const apiRequire = createRequire(path.join(root, "apps/api/package.json"));
const { build } = createRequire(apiRequire.resolve("tsx"))("esbuild");
let browser, server, directory, base, page;
const observations = [];
before(async () => {
  fs.mkdirSync(auditDirectory,{recursive:true});
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "fp-booking-audit-"));
  await build({ entryPoints: [path.join(root,"scripts/booking-cancellation-fixture.tsx")], outfile: path.join(directory, "fixture.js"),
    bundle: true, platform: "browser", format: "iife", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' },
    nodePaths: [path.join(root, "apps/web/node_modules"), path.join(root, "node_modules")],
    plugins: [{ name: "workspace-alias", setup(builder) {
      builder.onResolve({ filter: /^@\// }, args => { const source = path.join(root, "apps/web", args.path.slice(2)); return { path: [source, source + ".tsx", source + ".ts"].find(fs.existsSync) }; });
      builder.onResolve({ filter: /^next\/(navigation|link)$/ }, args => ({ path: args.path.split("/")[1], namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ contents: args.path === "navigation" ? 'export const usePathname=()=>"/bookings",useRouter=()=>({refresh(){},push(){},replace(){}}),useSearchParams=()=>new URLSearchParams(location.search);' :
        'import {createElement} from "react";export default function Link({children,href,prefetch,...props}){return createElement("a",{...props,href},children)}', loader: "js", resolveDir: path.join(root, "apps/web") }));
    } }],
  });
  const webRequire = createRequire(path.join(root, "apps/web/package.json"));
  const postcss = createRequire(webRequire.resolve("@tailwindcss/postcss"))("postcss");
  const css = (await postcss([webRequire("@tailwindcss/postcss")({ base: path.join(root, "apps/web") })]).process(fs.readFileSync(path.join(root, "apps/web/app/globals.css"), "utf8"), { from: path.join(root, "apps/web/app/globals.css") })).css;
  server = http.createServer((req, res) => {
    const pathname = new URL(req.url, "http://audit.invalid").pathname;
    res.setHeader("content-type", pathname === "/fixture.js" ? "text/javascript" : pathname === "/fixture.css" ? "text/css" : "text/html");
    res.end(pathname === "/fixture.js" ? fs.readFileSync(path.join(directory, "fixture.js")) : pathname === "/fixture.css" ? css : '<!doctype html><html lang="en"><head><title>Booking cancellation audit</title><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/fixture.css"></head><body><main id="root" style="max-width:900px;margin:24px auto;padding:16px"></main><script src="/fixture.js"></script></body></html>');
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve)); base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});
beforeEach(async () => { page = await browser.newPage({ viewport: { width: 1280, height: 960 } }); page.setDefaultTimeout(6000); });
afterEach(async () => { await page?.close(); });
after(async () => {
  fs.writeFileSync(path.join(auditDirectory, "ui-observations.json"), JSON.stringify(observations, null, 2));
  await browser?.close(); if (server) await new Promise(resolve => server.close(resolve));
  if (directory && path.dirname(directory) === os.tmpdir() && path.basename(directory).startsWith("fp-booking-audit-")) fs.rmSync(directory, { recursive: true });
});
async function record(id, facts) {
  observations.push({ id, ...facts });
  await page.screenshot({ path: path.join(auditDirectory, `${id}.png`), fullPage: true });
  fs.writeFileSync(path.join(auditDirectory, `${id}.txt`), await page.locator("body").innerText());
}
async function selectFee(label) {
  await page.getByRole("combobox", { name: "Cancellation fee", exact: true }).click();
  await page.getByRole("option", { name: label, exact: true }).click();
}
test("Approved fee revision uses the server-reviewed entitlement and percentage",async()=>{
 await page.goto(base+'?case=fee-edit');await selectFee('Percentage of tour price (%)');await page.getByRole('textbox',{name:'Fee value',exact:true}).fill('50');
 await expect(page.getByText('Calculated cancellation fee',{exact:true}).locator('..')).toContainText('100.00 USD');await expect(page.getByText('Total canceled tour value',{exact:true}).locator('..')).toContainText('200.00 USD');
 await record('percentage-fixed',{entitlement:'200.00',fee:'100.00'});
});
test("Pending partial cancellation uses the affected guest and exact case",async()=>{
 await page.goto(base+'?case=pending-partial');await selectFee('Fixed fee per traveler');await page.getByRole('textbox',{name:'Fee value',exact:true}).fill('10');
 await expect(page.getByText('Calculated cancellation fee',{exact:true}).locator('..')).toContainText('10.00 USD');await expect(page.getByText('Total canceled tour value',{exact:true}).locator('..')).toContainText('200.00 USD');
 const requests=await page.evaluate(()=>window.cancellationState.requests.filter(r=>r.path.endsWith('/cancellation-review')));assert.equal(requests.at(-1).body.caseId,'case-1');assert.equal(requests.at(-1).body.mode,'DECIDE');
 await expect(page.getByText('Reviewed cancellation fee',{exact:true}).locator('..')).toContainText('10.00 USD');
});
test("Pending cancellation renders traveler count badges with numbers instead of sequential labels",async()=>{
 await page.goto(base+'?case=pending-partial');
 await page.getByText('Travelers being cancelled',{exact:true}).waitFor();
 await expect(page.getByText('1 Adult',{exact:true})).toBeVisible();
 await expect(page.getByText('2 Adults',{exact:true})).toBeVisible();
 await expect(page.getByText('Adult 1',{exact:true})).toHaveCount(0);
});
test("Admin and Partner withdrawals include the exact pending case and reviewed version",async()=>{
 for(const scenario of ['pending-partial','partner-pending']){
  await page.goto(base+'?case='+scenario);await page.getByRole('button',{name:'Withdraw cancellation request',exact:true}).click();await page.getByRole('button',{name:'Continue',exact:true}).click();await page.getByText('Cancellation change saved.',{exact:true}).waitFor();
  const writes=await page.evaluate(()=>window.cancellationState.requests.filter(r=>r.method==='POST'&&r.path.endsWith('/cancellation-withdraw')));assert.equal(writes.length,1);assert.equal(writes[0].body.caseId,'case-1');assert.equal(writes[0].body.expectedVersion,1);
 }
});
test("USD age fees display the backend-converted settlement amount",async()=>{
 await page.goto(base+'?case=fx');await selectFee('Custom fee by age group');await page.getByRole('textbox',{name:'Adult fee (USD)',exact:true}).fill('10');
 await expect(page.getByText('Calculated cancellation fee',{exact:true}).locator('..')).toContainText('20.00 EUR');await record('frozen-fx-fixed',{inputUsd:'10.00',feeEur:'20.00'});
});
test("Completed partial cancellations do not display a full cancellation banner",async()=>{
 await page.goto(base+'?case=completed-partial');await page.getByRole('button',{name:'Edit an approved cancellation',exact:true}).waitFor();await expect(page.getByText('Booking Cancelled',{exact:true})).toHaveCount(0);
});
test("Saved changes with failed refresh have a read-only retry and cannot be resubmitted",async()=>{
 await page.goto(base+'?case=save-refresh');const save=page.getByRole('button',{name:'Save cancellation fee and reason',exact:true});await expect(save).toBeEnabled();await page.getByRole('textbox',{name:'Fee value',exact:true}).fill('20');await expect(save).toBeEnabled();await save.click();await page.getByRole('button',{name:'Continue',exact:true}).click();
 await page.getByText('The change was saved, but booking data could not refresh. Retry refresh.',{exact:true}).waitFor();await expect(save).toBeDisabled();assert.equal(await page.evaluate(()=>window.cancellationState.saved),true);
 await page.evaluate(()=>{window.cancellationState.failRefresh=false;});await page.getByRole('button',{name:'Retry refresh',exact:true}).click();await expect(page.getByText('The change was saved, but booking data could not refresh. Retry refresh.',{exact:true})).toHaveCount(0);
 assert.equal(await page.evaluate(()=>window.cancellationState.requests.filter(r=>r.method==='POST'&&r.path.endsWith('/cancellation-revisions')).length),1);
});
test("A 101-guest selection reaches an enabled full cancellation action",async()=>{
 await page.goto(base+'?case=large');await expect(page.getByRole('button',{name:'Send cancellation request',exact:true})).toBeEnabled();
 const last=await page.evaluate(()=>window.cancellationState.requests.filter(r=>r.path.endsWith('/cancellation-review')).at(-1));assert.equal(last.body.selection.travelerOrdinals.length,101);
});
test("Fee inputs reject partial numbers and out-of-range percentages without a misleading preview",async()=>{
 await page.goto(base+'?case=fee-edit');const input=page.getByRole('textbox',{name:'Fee value',exact:true}),save=page.getByRole('button',{name:'Save cancellation fee and reason',exact:true});
 for(const value of ['12abc','-1','1.234','NaN','Infinity','']){await input.fill(value);await expect(save).toBeDisabled();await expect(page.getByRole('alert')).toContainText('Enter a fee of 0 or more');await expect(page.getByText('Calculated cancellation fee',{exact:true})).toHaveCount(0);}
 await selectFee('Percentage of tour price (%)');await input.fill('101');await expect(page.getByRole('alert')).toContainText('Percentage must be between 0 and 100.');await expect(save).toBeDisabled();
 await input.fill('50');await expect(save).toBeEnabled();
});
test("Malformed fee reviews block saving and recover through Retry",async()=>{
 await page.goto(base+'?case=malformed');await page.getByText('The cancellation review is invalid. Retry before confirming.',{exact:true}).waitFor();await expect(page.getByRole('button',{name:'Save cancellation fee and reason',exact:true})).toBeDisabled();
 await page.evaluate(()=>{window.cancellationState.malformed=false;});await page.getByRole('button',{name:'Retry fee review',exact:true}).click();await expect(page.getByRole('button',{name:'Save cancellation fee and reason',exact:true})).toBeEnabled();
});
test("Late fee-review responses cannot replace a newer reviewed value",async()=>{
 await page.goto(base+'?case=race');const input=page.getByRole('textbox',{name:'Fee value',exact:true});await expect(page.getByRole('button',{name:'Save cancellation fee and reason',exact:true})).toBeEnabled();
 await input.fill('80');await page.waitForFunction(()=>window.cancellationState.lateReviews===1);await input.fill('25');await expect(page.getByText('Calculated cancellation fee',{exact:true}).locator('..')).toContainText('25.00 USD');await page.waitForTimeout(800);await expect(page.getByText('Calculated cancellation fee',{exact:true}).locator('..')).toContainText('25.00 USD');
});
test("Pending writes disable dismissal and settle once",async()=>{
 await page.goto(base+'?case=busy-close');await page.evaluate(()=>{window.cancellationState.hold=true;});const save=page.getByRole('button',{name:'Save cancellation fee and reason',exact:true});await expect(save).toBeEnabled();await save.dblclick();await page.getByRole('button',{name:'Continue',exact:true}).click();await page.waitForFunction(()=>window.cancellationState.postStarted);
 await expect(page.getByRole('button',{name:'Close',exact:true})).toBeDisabled();await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(1);await page.evaluate(()=>{window.cancellationState.hold=false;window.cancellationState.pendingResolvers.splice(0).forEach(resolve=>resolve());});await page.getByText('Cancellation change saved.',{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>window.cancellationState.requests.filter(r=>r.method==='POST'&&r.path.endsWith('/cancellation-revisions')).length),1);
});
