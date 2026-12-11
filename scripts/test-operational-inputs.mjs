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
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "fp-operational-tests-"));
  await build({ entryPoints: [path.join(root, "scripts/operational-input-fixture.tsx")], outfile: path.join(directory, "fixture.js"),
    bundle: true, platform: "browser", format: "iife", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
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
      '<html><style>svg{width:16px;height:16px}input,button{margin:5px;padding:5px}.hidden{display:none}@media(min-width:768px){.md\\:block{display:block}.md\\:grid{display:grid}.md\\:hidden{display:none}}[aria-hidden="true"]{pointer-events:none}@media(min-width:1024px){.lg\\:block{display:block}.lg\\:hidden{display:none}}</style><div id="root"></div><script>window.process=window.process||{env:{NODE_ENV:"production"}};</script><script src="/fixture.js"></script></html>');
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});
beforeEach(async () => { page = await browser.newPage({viewport:{width:1280,height:1000},reducedMotion:"reduce"}); page.setDefaultTimeout(7000); errors=[]; page.on("pageerror",error=>errors.push(error.message)); });
afterEach(async () => { await page?.close(); assert.deepEqual(errors,[]); });
after(async () => {
  await browser?.close(); if(server) await new Promise(resolve=>server.close(resolve));
  if(directory && path.dirname(directory)===os.tmpdir() && path.basename(directory).startsWith("fp-operational-tests-")) fs.rmSync(directory,{recursive:true});
});
async function open(scenario, mode="platform") { await page.goto(`${base}/?case=${scenario}&mode=${mode}`); }
async function patch(value) { await page.evaluate(value=>Object.assign(window.operational,value),value); }
async function requests(method="GET") { return page.evaluate(method=>window.operational.requests.filter(r=>r.method===method),method); }
async function release() { await page.evaluate(()=>{ window.operational.heldPath=""; window.operational.held.splice(0).forEach(resolve=>resolve()); }); }
async function held() { await page.waitForFunction(()=>window.operational.held.length>0); }
async function selectDispute(subject) { await page.getByRole("row").filter({hasText:subject}).getByRole("button",{name:"View details",exact:true}).click(); }
async function disputeForm(mode="platform") { await open("disputes",mode); await selectDispute("Case 0"); await page.getByRole("textbox",{name:/^(Resolution Rationale Note|Case Note)$/}).waitFor(); }

test("Audit filter drafts preserve rows and submit the latest value only when applied",async()=>{
  await open("audit"); await page.getByText("Original actor",{exact:true}).waitFor();
  await page.evaluate(()=>{window.auditRow=document.querySelector("[data-audit-event]");if(!window.auditRow)throw new Error("A real audit row is required");}); await patch({formatters:0,requests:[]});
  await page.locator("#audit-search").pressSequentially("latest actor"); assert.deepEqual(await requests(),[]);
  assert.equal(await page.evaluate(()=>window.auditRow===document.querySelector("[data-audit-event]")),true);
  assert.equal(await page.evaluate(()=>window.operational.formatters),0);
  await page.getByRole("button",{name:"Apply filters",exact:true}).click(); await page.waitForFunction(()=>window.operational.requests.some(r=>r.path.includes("latest+actor")));
});
test("Audit refresh renders changed same-ID evidence and shows read failures",async()=>{
  await open("audit"); await page.getByText("Original actor",{exact:true}).waitFor(); await patch({patch:{actorName:"Updated actor"}});
  await page.getByRole("button",{name:"Apply filters",exact:true}).click(); await page.getByText("Updated actor",{exact:true}).waitFor();
  await patch({failRead:true}); await page.getByRole("button",{name:"Apply filters",exact:true}).click(); await page.getByRole("alert").filter({hasText:"Fixture read failure"}).waitFor();
  assert.equal(await page.getByRole("alert").filter({hasText:"Fixture read failure"}).count(), 1);
});
test("Admin Dispute decision uses the latest note and closes actions after resolution",async()=>{
  await disputeForm(); await page.getByRole("combobox",{name:"Action",exact:true}).click(); await page.getByRole("option",{name:/^(Accept & Resolve dispute|Approve & Resolve Issue)$/,exact:true}).click();
  await page.getByRole("textbox",{name:/^(Resolution Rationale Note|Case Note)$/}).fill("Latest resolution explanation"); await page.getByRole("button",{name:/^(Accept & Resolve dispute|Approve & Resolve Issue)$/,exact:true}).click();
  await page.waitForFunction(()=>window.operational.wrote); const {requestId,...decision}=(await requests("POST"))[0].body; assert.match(requestId,/^[0-9a-f-]{36}$/); assert.deepEqual(decision,{action:"RESOLVE",note:"Latest resolution explanation",resolutionType:"NO_CORRECTION_NEEDED"});
  await page.waitForFunction(()=>document.querySelector('[aria-label="Resolution Rationale Note"], [aria-label="Case Note"]')?.value === "");
  assert.equal(await page.getByRole("button",{name:/^(Accept & Resolve dispute|Approve & Resolve Issue)$/,exact:true}).count(),0);
});
test("Partner Dispute response preserves its allowed action and latest draft",async()=>{
  await disputeForm("partner"); await page.getByRole("textbox",{name:/^(Resolution Rationale Note|Case Note)$/}).fill("Latest agency response note");
  await page.getByRole("button",{name:/^(Submit agency response|Send Reply)$/,exact:true}).click(); await page.waitForFunction(()=>window.operational.wrote);
  const {requestId,...response}=(await requests("POST"))[0].body; assert.match(requestId,/^[0-9a-f-]{36}$/); assert.deepEqual(response,{action:"RESPOND",note:"Latest agency response note"});
  await page.waitForFunction(()=>document.querySelector('[aria-label="Resolution Rationale Note"], [aria-label="Case Note"]')?.value === "");
  assert.equal(await page.getByRole("button",{name:/^(Submit agency response|Send Reply)$/,exact:true}).count(),0);
});
test("Dispute failed action retains its draft and permits a corrected retry",async()=>{
  await disputeForm(); await patch({failWrite:true}); const note=page.getByRole("textbox",{name:/^(Resolution Rationale Note|Case Note)$/}); await note.fill("Initial investigation note");
  await page.getByRole("button",{name:/^(Start investigation|Start Review)$/,exact:true}).click(); await page.getByText("Fixture write conflict.",{exact:true}).first().waitFor();
  assert.equal(await note.inputValue(),"Initial investigation note"); await patch({failWrite:false}); await note.fill("Corrected investigation note");
  await page.getByRole("button",{name:/^(Start investigation|Start Review)$/,exact:true}).click(); await page.waitForFunction(()=>window.operational.wrote);
  assert.equal((await requests("POST"))[1].body.note,"Corrected investigation note");
});
test("Dispute record switching ignores late details and resets local notes",async()=>{
  await disputeForm(); await page.getByRole("textbox",{name:/^(Resolution Rationale Note|Case Note)$/}).fill("Do not carry this draft");
  await page.getByRole("button",{name:"Back",exact:true}).click();
  await patch({heldPath:"/api/platform/disputes/dispute-1"}); await selectDispute("Case 1"); await held();
  await page.getByRole("button",{name:"Back",exact:true}).click(); await selectDispute("Case 0"); await page.getByRole("textbox",{name:/^(Resolution Rationale Note|Case Note)$/}).waitFor(); await release();
  assert.equal(await page.getByRole("textbox",{name:/^(Resolution Rationale Note|Case Note)$/}).inputValue(),"");
  await page.getByRole("textbox",{name:/^(Resolution Rationale Note|Case Note)$/}).fill("Current case response note"); await page.getByRole("button",{name:/^(Start investigation|Start Review)$/,exact:true}).click();
  await page.waitForFunction(()=>window.operational.wrote); assert.equal((await requests("POST"))[0].path,"/api/platform/disputes/dispute-0/actions");
});
test("Partner Network renders one layout and preserves selection across viewport changes",async()=>{
  await open("partners"); const select=page.getByRole("checkbox",{name:"Select Agency 0",exact:true}); await select.check();
  assert.equal(await page.getByText("Agency 0",{exact:true}).count(),1); await page.setViewportSize({width:600,height:1000});
  await page.waitForFunction(()=>!document.querySelector('[aria-label="Select Agency 0"]')); assert.equal(await page.getByText("Agency 0",{exact:true}).count(),1);
  await page.setViewportSize({width:1280,height:1000}); await select.waitFor(); assert.equal(await select.isChecked(),true);
});
test("Partner Network exposes the shared pager even when the directory fits on one page",async()=>{
  await open("partners"); const pager=page.getByRole("navigation",{name:"Pagination"}); await pager.waitFor();
  assert.equal(await pager.getByRole("button",{name:"Previous",exact:true}).isDisabled(),true);
  assert.equal(await pager.getByRole("button",{name:"Next",exact:true}).isDisabled(),true);
  assert.equal(await pager.getByRole("combobox",{name:"Rows per page"}).getAttribute("data-value"),"25");
});
test("Partner page selection preserves other pages and submits both selected agencies", async () => {
  await open("partner-export");
  const header = page.getByRole("checkbox", { name: "Select all partners" });
  await page.getByRole("checkbox", { name: "Select Agency 0" }).check();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  const second = page.getByRole("checkbox", { name: "Select Agency 1" });
  await second.waitFor();
  assert.equal(await header.isChecked(), false);
  await header.check();
  await page.getByRole("button", { name: "Export selected (2)" }).click();
  assert.deepEqual((await requests("POST")).at(-1).body.ids, ["partner-0", "partner-1"]);
  await header.uncheck();
  await page.getByRole("button", { name: "Previous", exact: true }).click();
  const first = page.getByRole("checkbox", { name: "Select Agency 0" });
  await first.waitFor();
  assert.equal(await first.isChecked(), true);
});

test("Payment Method edit after rebase requires and submits an audit reason", async () => {
  await open("payment-methods");
  await page.getByRole("button", { name: "Configure" }).click();
  await page.getByRole("checkbox", { name: "Partner Ledger Payouts" }).check();
  const name = page.getByRole("textbox", { name: "Display Name *" });
  await name.fill("Temporary name");
  await name.fill("Original cash method");
  await patch({ patch: { updatedAt: "2030-10-11T00:00:00Z", name: "Concurrent cash name", requiresReference: true } });
  const save = page.getByRole("button", { name: "Save Changes" });
  await save.click();
  const reference = page.getByRole("checkbox", { name: /Require Reference Number/ });
  await page.waitForFunction(() => document.querySelector("#payment-method-name")?.value === "Concurrent cash name");
  assert.equal(await reference.isChecked(), true);
  await reference.uncheck();
  const reason = page.getByRole("textbox", { name: "Audit Justification Required" });
  await reason.waitFor();
  assert.equal(await save.isDisabled(), true);
  await reason.fill("Verified the new receipt-based workflow");
  await save.click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  const saved = (await requests("PUT")).at(-1).body;
  assert.equal(saved.name, "Concurrent cash name");
  assert.equal(saved.forPartnerPayout, true);
  assert.equal(saved.auditReason, "Verified the new receipt-based workflow");
});

test("Partner overview shows native amounts and a pending close with no FX rates", async () => {
  await open("partner-overview", "partner");
  const card = page.getByRole("link").filter({ hasText: "Monthly Settlement" });
  await card.getByText("USD total unavailable").waitFor();
  await card.getByText("125.00 EUR, 200.00 PLN").waitFor();
  await card.getByText(/Awaiting month-end close/).waitFor();
  assert.equal(await card.getByText(/All prior cycles settled/).count(), 0);
});
test("Partner Network keeps rows mounted and inert during refresh, then updates same-ID data",async()=>{
  await open("partners"); await page.getByText("Agency 0",{exact:true}).waitFor(); await page.evaluate(()=>window.partnerRow=document.querySelector("[data-audit-event]"));
  await patch({heldPath:"/api/platform/partners",patch:{legalName:"Updated agency",status:"SUSPENDED"}}); await page.evaluate(()=>window.dispatchEvent(new CustomEvent("partners:refresh"))); await held();
  assert.equal(await page.evaluate(()=>window.partnerRow===document.querySelector("[data-audit-event]")),true);
  assert.equal(await page.locator("tbody").evaluate(node=>!!node.closest("[inert]")),true); await release(); await page.getByText("Updated agency",{exact:true}).waitFor();
  await page.getByText("Suspended",{exact:true}).first().waitFor();
});
test("Notification refresh renders changed same-ID content and read status",async()=>{
  await open("notifications"); await page.getByText("Fixture notification",{exact:true}).first().waitFor(); await patch({patch:{title:"Updated notification",body:"Fresh booking information"}});
  await page.evaluate(()=>window.dispatchEvent(new Event("notifications:changed"))); await page.getByText("Updated notification",{exact:true}).first().waitFor();
  await page.getByTitle(/Mark.*read/).click(); await page.getByTitle(/Mark.*read/).waitFor({state:"detached"});
  assert.equal((await requests("POST"))[0].path,"/api/notifications/notice-0/read");
});
test("Notification failed write keeps unread state and a visible error until retry succeeds",async()=>{
  await open("notifications"); await page.getByTitle(/Mark.*read/).waitFor(); await patch({failWrite:true}); await page.getByTitle(/Mark.*read/).click();
  await page.getByText("Fixture write conflict.",{exact:true}).first().waitFor(); assert.equal(await page.getByTitle(/Mark.*read/).isEnabled(),true);
  await patch({failWrite:false}); await page.getByTitle(/Mark.*read/).click(); await page.getByTitle(/Mark.*read/).waitFor({state:"detached"});
});
test("Partner Tours offers only page sizes accepted by the authoritative API",async()=>{
  await open("catalog","partner"); await page.getByRole("heading",{name:"Fixture tour",exact:true}).waitFor(); await page.getByRole("button",{name:"Filters",exact:true}).click(); const size=page.getByRole("combobox",{name:"Rows per page",exact:true});
  await size.click(); assert.deepEqual(await page.getByRole("option").allTextContents(),["12","24","25","50"]); await page.keyboard.press("Escape");
  for(const value of ["50","25","24","12"]) { await size.click(); await page.getByRole("option",{name:value,exact:true}).click(); await page.waitForFunction(value=>window.operational.requests.some(r=>r.path.includes("pageSize="+value)),value); }
  assert.equal((await requests()).filter(r=>r.path.startsWith("/api/partner/catalog?")).some(r=>new URL(r.path,base).searchParams.get("pageSize")==="100"),false);
});
test("Partner Tours keeps stale cards inert while loading and exposes failures and successful retries",async()=>{
  await open("catalog","partner"); await page.getByRole("heading",{name:"Fixture tour",exact:true}).waitFor();
  await page.getByRole("button",{name:"Filters",exact:true}).click();
  await patch({heldPath:"/api/partner/catalog"}); await page.evaluate(()=>window.dispatchEvent(new CustomEvent("catalog:refresh"))); await held();
  assert.equal(await page.getByRole("heading",{name:"Fixture tour",exact:true}).count(),1); assert.equal(await page.locator("section[aria-label='Tour results'] [inert]").count(),1);
  await patch({failRead:true}); await release(); await page.getByRole("alert").filter({hasText:"Fixture read failure"}).waitFor();
  assert.equal(await page.getByRole("heading",{name:"Fixture tour",exact:true}).count(),0); await patch({failRead:false,patch:{content:{name:"Updated tour",shortDescription:"New description",highlights:[],included:[],notIncluded:[],pickupInformation:null,cancellationCopy:null},prices:[{chargeUnit:"ADULT",amount:"125.00",currencyCode:"USD"}]}});
  await page.getByRole("button",{name:"Retry",exact:true}).click(); await page.getByRole("heading",{name:"Updated tour",exact:true}).waitFor(); await page.getByText("$125.00",{exact:true}).waitFor();
});

test("Readiness drafts retain result rows and submit the latest filter only on Apply",async()=>{
  await open("readiness"); const row=page.locator("[data-readiness-booking]"); await row.waitFor(); await page.locator("summary").filter({hasText:"More readiness filters"}).click(); await page.locator("summary").filter({hasText:"Advanced verification filters"}).click();
  await row.evaluate(node=>{window.readinessRow=node;}); await patch({formatters:0,requests:[]}); await page.getByRole("textbox",{name:"Missing document code",exact:true}).pressSequentially(" latest document ");
  assert.equal(await page.evaluate(()=>window.readinessRow===document.querySelector("[data-readiness-booking]")),true); assert.equal(await page.evaluate(()=>window.operational.formatters),0); assert.deepEqual(await requests(),[]);
  await page.getByRole("button",{name:"Apply filters",exact:true}).click(); await page.waitForFunction(()=>window.operational.requests.some(r=>r.path.includes("documentCode=latest+document")));
});
test("Readiness refreshed requirements replace memoized same-ID rows and failed reads remain errors",async()=>{
  await open("readiness"); const row=page.locator("[data-readiness-booking]"); await row.waitFor(); await patch({patch:{status:"READY",missing:[]}});
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent("readiness:refresh")));
  await page.waitForFunction(()=>document.querySelector('[data-readiness-booking]')?.querySelectorAll('td')[2]?.textContent.trim()==='Requirements');
  assert.equal(await row.getByText("Requirements satisfied",{exact:true}).count(),0); assert.equal(await row.getByText("Ready for the tour time slot",{exact:true}).count(),0);
  await patch({failRead:true}); await page.evaluate(()=>window.dispatchEvent(new CustomEvent("readiness:refresh"))); await page.getByRole("alert").filter({hasText:"Fixture read failure"}).waitFor(); assert.equal(await row.count(),0);
  await patch({failRead:false}); await page.getByRole("button",{name:"Retry readiness",exact:true}).click(); await row.waitFor();
  assert.equal(await row.getByText("Requirements satisfied",{exact:true}).count(),0);
});

test("Readiness window drafts require Apply and keep overview totals independent of list filters",async()=>{
  await open("readiness"); await page.locator("[data-readiness-booking]").waitFor(); await patch({requests:[]});
  await page.getByRole("combobox",{name:"Service window",exact:true}).click(); await page.getByRole("option",{name:"Tomorrow",exact:true}).click();
  await page.getByText("Filters changed. Apply to update the list.",{exact:true}).waitFor(); assert.deepEqual(await requests(),[]);
  assert.equal(await page.getByRole("heading",{name:"Next seven days",exact:true}).count(),1);
  await page.getByRole("button",{name:"Apply filters",exact:true}).click(); await page.getByRole("heading",{name:"Tomorrow",exact:true}).waitFor();
  assert.equal(new URL((await requests()).find(r=>r.path.includes("bookings/readiness")).path,base).searchParams.get("period"),"TOMORROW");
  await page.waitForFunction(()=>document.querySelector("[data-metric=followUp]")?.textContent==="1"); assert.equal(await page.locator("[data-metric=followUp]").textContent(),"1");
  await page.getByRole("button",{name:"Clear filters",exact:true}).click(); await page.getByRole("heading",{name:"Next seven days",exact:true}).waitFor();
});
test("Completed Readiness rows retain amber missing requirements and provide read-only Booking links",async()=>{
  await open("readiness"); await page.locator("[data-readiness-booking]").waitFor();
  await patch({patch:{completed:true,urgency:"COMPLETED"}}); await page.getByRole("combobox",{name:"Service window",exact:true}).click();
  await page.getByRole("option",{name:"Completed with missing requirements",exact:true}).click(); await page.getByRole("button",{name:"Apply filters",exact:true}).click();
  const row=page.locator("[data-readiness-booking]"); await row.getByText("Completed",{exact:true}).waitFor();
  assert.equal(await row.getByText("Completed with missing requirements",{exact:true}).count(),0);
  assert.match(await row.getByText("Room number",{exact:true}).locator("..").locator("..").getAttribute("class"),/bg-amber/);
  assert.match(await row.getByRole("link",{name:"Open Booking",exact:true}).getAttribute("href"),/^\/bookings\?bookingId=/);
  await page.getByRole("note").filter({hasText:"financial settlement stay independent"}).waitFor(); assert.deepEqual(await requests("POST"),[]); assert.deepEqual(await requests("PUT"),[]);
});
test("Complete requirements hide badges while pending verification remains visible",async()=>{
  await open("readiness"); await page.locator("[data-readiness-booking]").waitFor();
  await patch({patch:{status:"READY_WITH_WAIVER",missing:[],waiverKeys:["room-number"]}}); await page.evaluate(()=>window.dispatchEvent(new CustomEvent("readiness:refresh")));
  const row=page.locator("[data-readiness-booking]"); await page.waitForFunction(()=>document.querySelector("[data-readiness-booking] td:nth-child(3)")?.textContent.trim()==="Requirements");
  assert.equal(await row.getByText("Ready with waiver",{exact:true}).count(),0);
  assert.equal(await row.getByText("1 valid waivers",{exact:true}).count(),0);
  await patch({patch:{status:"READY_WITH_WAIVER",missing:[],waiverKeys:["room-number"],freshness:{status:"PENDING",inputRevision:2,evaluatedRevision:1,evaluatedAt:"2030-10-10T00:00:00Z",nextAttemptAt:null,attempts:0,errorCode:null}}});
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent("readiness:refresh"))); await row.locator("[data-slot=badge]").filter({hasText:"Requirement verification pending"}).waitFor();
  assert.doesNotMatch(await row.locator("[data-slot=badge]").getAttribute("class"),/bg-success/); assert.equal(await row.getByText("Ready with waiver",{exact:true}).count(),0);
});
test("Historical evidence gaps remain unverified instead of being labeled satisfied",async()=>{
  await open("readiness"); await page.locator("[data-readiness-booking]").waitFor();
  await patch({patch:{status:null,missing:[],evidenceIssue:"MISSING_FROZEN_POLICY",urgency:"EVIDENCE_REVIEW"}}); await page.getByRole("combobox",{name:"Service window",exact:true}).click();
  await page.getByRole("option",{name:"Historical evidence review",exact:true}).click(); await page.getByRole("button",{name:"Apply filters",exact:true}).click();
  const row=page.locator("[data-readiness-booking]"); await row.getByText("Evidence unverified",{exact:true}).waitFor(); assert.equal(await row.getByText("Requirements satisfied",{exact:true}).count(),0);
  await page.getByRole("note").filter({hasText:"not proven missing-requirement errors"}).waitFor();
});
test("Readiness can expand every missing traveler requirement and verification timestamp",async()=>{
  await open("readiness"); await page.locator("[data-readiness-booking]").waitFor();
  await patch({patch:{missing:Array.from({length:5},(_,i)=>({key:"document:"+i,kind:"DOCUMENT",title:"Travel confirmation PDF",code:"TRAVEL",passengerOrdinal:i,passengerSlotLabel:"Traveler "+(i+1)}))}});
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent("readiness:refresh"))); const row=page.locator("[data-readiness-booking]"); await row.locator("summary").filter({hasText:"Show 2 more requirements"}).waitFor();
  assert.equal(await row.getByText("Traveler 5",{exact:true}).isVisible(),false); await row.locator("summary").filter({hasText:"Show 2 more requirements"}).click(); await row.getByText("Traveler 5",{exact:true}).waitFor();
  assert.equal(await row.getByText("Travel confirmation PDF",{exact:true}).count(),5); await row.locator("summary").filter({hasText:"Verification details"}).click(); await row.getByText(/Last requirement verification/).waitFor();
});
test("Readiness pagination sends the authoritative cursor and resets on changing filters",async()=>{
  await open("readiness"); await page.locator("[data-readiness-booking]").waitFor(); await patch({readinessResponse:{total:2,nextCursor:"fixture-cursor"}});
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent("readiness:refresh"))); const navigation=page.getByRole("navigation",{name:"Readiness pages",exact:true}); await navigation.waitFor();
  await navigation.getByRole("button",{name:"Next",exact:true}).click(); await navigation.getByText("Page 2",{exact:true}).waitFor();
  assert.equal(new URL((await requests()).filter(r=>r.path.includes("bookings/readiness")).at(-1).path,base).searchParams.get("cursor"),"fixture-cursor");
  await page.getByRole("combobox",{name:"Service window",exact:true}).click(); await page.getByRole("option",{name:"Today",exact:true}).click(); await page.getByRole("button",{name:"Apply filters",exact:true}).click(); await navigation.getByText("Page 1",{exact:true}).waitFor();
  assert.equal(new URL((await requests()).filter(r=>r.path.includes("bookings/readiness")).at(-1).path,base).searchParams.has("cursor"),false);
});
test("Readiness empty and malformed responses never claim all bookings are ready",async()=>{
  await open("readiness"); await page.locator("[data-readiness-booking]").waitFor(); await patch({readinessResponse:{items:[],total:0}}); await page.evaluate(()=>window.dispatchEvent(new CustomEvent("readiness:refresh")));
  await page.getByText("No Bookings match these readiness filters.",{exact:true}).waitFor(); await page.waitForFunction(()=>document.querySelector("[data-metric=followUp]")?.textContent==="1"); assert.equal(await page.locator("[data-metric=followUp]").textContent(),"1");
  await patch({readinessResponse:{items:[{}],total:1}}); await page.evaluate(()=>window.dispatchEvent(new CustomEvent("readiness:refresh"))); await page.getByRole("alert").filter({hasText:"invalid readiness results"}).waitFor();
  const displayedMetrics = await page.locator("[data-metric]:visible").allTextContents();
  assert.ok(displayedMetrics.length > 0);
  assert.ok(displayedMetrics.every(value => value.trim() === "—"));
  assert.equal(await page.getByText("No Bookings match these readiness filters.",{exact:true}).count(),0);
  await patch({readinessResponse:{}}); await page.getByRole("button",{name:"Retry readiness",exact:true}).click(); await page.locator("[data-readiness-booking]").waitFor();
});

for (const mode of ["partner", "platform"]) test(`${mode} statement notification links reuse the existing workspace, including old saved URLs`, async () => {
  const id = "01234567-89ab-4def-8123-0123456789ab";
  await open("notifications", mode); await page.getByText("Fixture notification", { exact: true }).first().waitFor();
  await patch({ patch: { category: "STATEMENT", title: "Statement issue", deepLink: `/${mode}/finance/statements/${id}` } });
  await page.evaluate(() => window.dispatchEvent(new Event("notifications:changed")));
  const link = page.getByRole("link", { name: "New monthly statement ready", exact: true }).first(); await link.waitFor();
  assert.equal(await link.getAttribute("href"), `${mode === "partner" ? "/partner" : ""}/statements?statementId=${id}`);
});
