import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { randomUUID, createHmac } from "node:crypto";
import { performance } from "node:perf_hooks";
import { chromium } from "@playwright/test";
import { createPrismaClient } from "../packages/database/dist/client.js";

const root = fileURLToPath(new URL("../", import.meta.url)), dir = path.join(root, ".local/massive-demo");
const settings = {};
createRequire(new URL("../packages/database/package.json", import.meta.url))("dotenv").config({ path: path.join(root, ".env"), processEnv: settings, quiet: true });
const plan = JSON.parse(fs.readFileSync(path.join(dir, "preparation.json"), "utf8"));
if (!plan.active || new URL(settings.DATABASE_URL).searchParams.get("schema") !== plan.targetSchema) throw Error("Activate the verified dataset first.");
const db = createPrismaClient(settings.DATABASE_URL), browser = await chromium.launch({ headless: true });
const screenshots = path.join(root, "test-results/massive-demo"); fs.mkdirSync(screenshots, { recursive: true });
const report = { pages: [], apiTimings: [], serverErrors: [], warnings: [], downloads: [], thirdAccountLogin: false }, sessions = [];
const base = "http://localhost:3000";
async function contextFor(user) {
  const token = randomUUID() + randomUUID(), expiresAt = new Date(Date.now() + 3600000);
  const session = await db.session.create({ data: { token, userId: user.id, expiresAt } }); sessions.push(session.id);
  const context = await browser.newContext({ viewport: { width: 1536, height: 1000 } });
  const value = token + "." + createHmac("sha256", settings.BETTER_AUTH_SECRET).update(token).digest("base64");
  await context.addCookies([{ name: "better-auth.session_token", value, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax", expires: Math.floor(expiresAt.getTime() / 1000) }]);
  const response = await context.request.get(base + "/api/auth/get-session");
  const auth = await response.json();
  if (auth?.user?.id !== user.id) throw Error(`Browser session did not resolve ${user.email}; status ${response.status()}, resolved ${auth?.user?.email ?? "none"}`);
  return context;
}
async function visit(page, role, route, capture) {
  const start = performance.now();
  const response = await page.goto(base + route, { waitUntil: "domcontentloaded", timeout: 120000 });
  await page.getByRole("main").first().waitFor({ state: "visible", timeout: 45000 });
  try { await page.waitForFunction(() => (document.querySelector("main")?.textContent?.trim().length ?? 0) > 20, null, { timeout: 45000 }); }
  catch(error) {
    await page.screenshot({ path: path.join(screenshots, role+"-failure.png"), fullPage:true });
    console.log(JSON.stringify({event:"page_wait_failure",role,route,url:page.url(),body:(await page.locator("body").innerText()).slice(0,6000)}));
    throw error;
  }
  if (/\/login|\/access-denied|\/security-setup/.test(new URL(page.url()).pathname)) throw Error(`${role} redirected away from ${route}: ${new URL(page.url()).pathname}`);
  await page.waitForTimeout(500);
  const pending = page.demoPendingRequests;
  const deadline = Date.now()+25000;
  while (pending?.size && Date.now()<deadline) await new Promise(resolve=>setTimeout(resolve,100));
  if (pending?.size) throw Error(`Requests did not settle for ${role} ${route}: ${[...pending].map(r=>new URL(r.url()).pathname).join(",")}`);
  await page.waitForTimeout(250);
  const text = await page.getByRole("main").first().innerText();
  if (/Application error:|Internal Server Error|Something went wrong/i.test(text)) throw Error(`Page failed: ${role} ${route}`);
  const result = { role, route, status: response?.status(), navigationMs: Math.round(performance.now() - start), visibleTextLength: text.length };
  report.pages.push(result); console.log(JSON.stringify({ event: "page_checked", ...result }));
  if (capture) await page.screenshot({ path: path.join(screenshots, capture + ".png"), fullPage: true });
}
try {
  const users = await db.user.findMany({ where: { email: { in: ["test@gmail.com", "test1@gmail.com", "finance.lab@fourthpiramida.com", "settled.demo@fourthpiramida.test"] } } });
  for (const email of ["test@gmail.com", "finance.lab@fourthpiramida.com", "test1@gmail.com", "settled.demo@fourthpiramida.test"]) {
    const user = users.find(u => u.email === email), admin = user.role === "PLATFORM_ADMIN", name = admin ? "admin" : email.startsWith("finance") ? "finance-lab" : email.startsWith("test1") ? "test-1" : "settled";
    const context = await contextFor(user), page = await context.newPage();
    page.demoPendingRequests = new Set();
    page.on("request", request => { const pathname=new URL(request.url()).pathname;if(pathname.startsWith("/api/")&&!/stream|presence|heartbeat/.test(pathname))page.demoPendingRequests.add(request); });
    page.on("requestfinished", request=>page.demoPendingRequests.delete(request));
    page.on("requestfailed", request=>page.demoPendingRequests.delete(request));
    page.on("pageerror", error => console.log(JSON.stringify({event:"page_error",role:name,message:error.message})));
    page.on("console", message => { if(message.type()==="error")console.log(JSON.stringify({event:"browser_console_error",role:name,message:message.text().slice(0,1200)})); });
    page.on("response", response => { if (response.status() >= 400 && new URL(response.url()).origin === base) { const finding={role:name,status:response.status(),path:new URL(response.url()).pathname};if(response.status()>=500)report.serverErrors.push(finding);console.log(JSON.stringify({event:"http_error",...finding})); } });
    const routes = admin ? ["/", "/products", "/partners", "/bookings", "/approvals", "/readiness", "/finance", "/wallets", "/statements", "/disputes", "/partner-groups", "/booking-tags", "/chat", "/team", "/email-center", "/audit", "/reports", "/settings", "/notifications", "/search?q=demo"] : ["/partner", "/partner/bookings", "/partner/products", "/partner/finance", "/partner/wallet", "/partner/statements", "/partner/disputes", "/partner/chat", "/partner/team", "/partner/settings", "/partner/reports", "/partner/notifications", "/partner/search?q=demo"];
    for (const route of routes.filter(route=>!process.argv.includes("--skip-overview") || !["/","/partner"].includes(route))) await visit(page, name, route, ["/bookings", "/approvals", "/products", "/partner/finance", "/partner/wallet"].includes(route) ? name + route.replaceAll("/", "-") : undefined);
    if (!admin) {
      const response = await context.request.get(base + "/api/partner/bookings/monthly-summary");
      if (response.status() !== 200) throw Error(`Monthly summary returned ${response.status()}`);
      const summary = (await response.json()).data;
      const expected = name === "finance-lab";
      if (summary.warningActive !== expected) throw Error(`Incorrect warning state for ${name}`);
      await page.goto(base + "/partner/finance", { waitUntil: "domcontentloaded" });
      await page.getByRole("button", { name: "Payment Terms", exact: true }).click();
      await page.locator("[data-monthly-due-card]").waitFor();
      const overdue = await page.locator("[data-monthly-overdue-card]").count();
      if (Boolean(overdue) !== (Number(summary.overdueUsd) > 0)) throw Error(`Incorrect card visibility for ${name}`);
      if (expected) await page.getByRole("main").locator("[data-negative-wallet-warning]").waitFor();
      else if (await page.getByRole("main").locator("[data-negative-wallet-warning]").count()) throw Error(`Unexpected warning for ${name}`);
      report.warnings.push({ account: name, active: summary.warningActive, enabled: summary.warningEnabled, walletUsd: summary.walletUsd, overdueUsd: summary.overdueUsd, historicalSettlements: summary.settlements.length, overdueCards: overdue });
      await page.screenshot({ path: path.join(screenshots, name + "-payment-terms.png"), fullPage: true });
      const receipt=await db.walletTopUpRequest.findFirst({where:{partnerCompanyId:user.partnerCompanyId}});
      const document=await db.bookingDocument.findFirst({where:{booking:{partnerCompanyId:user.partnerCompanyId},deletedAt:null,purgedAt:null}});
      const chat=await db.chatAttachment.findFirst({where:{message:{conversation:{partnerCompanyId:user.partnerCompanyId}}},include:{message:{select:{conversationId:true}}}});
      const dispute=await db.disputeAttachment.findFirst({where:{dispute:{partnerCompanyId:user.partnerCompanyId}}});
      const files=[receipt?`/api/partner/wallet/accounts/${user.partnerCompanyId}/receipts/${receipt.receiptId}`:null,document?`/api/partner/bookings/drafts/${document.bookingId}/documents/${document.id}`:null,chat?`/api/partner/chat/conversations/${chat.message.conversationId}/attachments/${chat.id}`:null,dispute?`/api/partner/disputes/${dispute.disputeId}/attachments/${dispute.id}`:null].filter(Boolean);
      for(const endpoint of files){const response=await context.request.get(base+endpoint),bytes=await response.body();if(response.status()!==200||!bytes.subarray(0,5).equals(Buffer.from("%PDF-")))throw Error(`Download failed: ${endpoint} (${response.status()})`);report.downloads.push({account:name,path:endpoint,bytes:bytes.length});}
    } else {
      const lab = users.find(u => u.email === "finance.lab@fourthpiramida.com");
      const endpoints = ["/api/platform/bookings/list?pageSize=25&status=ALL", "/api/platform/bookings/summary", `/api/platform/finance/partners/${lab.partnerCompanyId}/monthly-summary?period=THIS_MONTH`, `/api/platform/finance/partners/${lab.partnerCompanyId}/monthly-summary?period=MONTH&month=2026-02`];
      for (const endpoint of endpoints) for (let i = 0; i < 4; i++) {
        const start = performance.now(), response = await context.request.get(base + endpoint, { timeout: 60000 }), body = await response.body();
        if (response.status() !== 200) throw Error(`API ${endpoint} returned ${response.status()}`);
        report.apiTimings.push({ endpoint, run: i + 1, ms: Math.round(performance.now() - start), bytes: body.length });
      }
      const start = performance.now();
      const concurrent = await Promise.all(Array.from({ length: 10 }, () => context.request.get(base + endpoints[0], { timeout: 60000 })));
      report.concurrentBookingReads = { requests: 10, elapsedMs: Math.round(performance.now() - start), statuses: concurrent.map(r => r.status()), errors:await Promise.all(concurrent.filter(r=>r.status()!==200).map(async r=>({status:r.status(),body:await r.json().catch(()=>null)}))) };
      if (concurrent.some(r => r.status() !== 200)) throw Error("Concurrent booking read failed.");
      const photos=await db.productImageUpload.findMany();
      for(const photo of photos){const response=await context.request.get(base+"/uploads/products/"+photo.fileName);if(response.status()!==200)throw Error("A tour photo is unavailable.");}
      report.photosChecked=photos.length;
    }
    await context.close();
  }
  // Exercise the newly generated login through the real sign-in form as well.
  const login = fs.readFileSync(path.join(dir, "new-partner-login.txt"), "utf8"), email = login.match(/^Email: (.+)$/m)[1], password = login.match(/^Password: (.+)$/m)[1];
  const context = await browser.newContext(), page = await context.newPage();
  await page.goto(base + "/login"); await page.getByLabel("Email address", { exact: false }).fill(email); await page.getByLabel("Password", { exact: true }).fill(password); await page.getByRole("button", { name: "Sign in to Workspace", exact: true }).click();
  await page.waitForURL(url => url.pathname.startsWith("/partner"), { timeout: 45000 }); report.thirdAccountLogin = true;
  await context.close();
  report.passed = report.serverErrors.length === 0;
  if (!report.passed) throw Error("Browser server errors found.");
} finally {
  await browser.close(); await db.session.deleteMany({ where: { id: { in: sessions } } }); await db.$disconnect();
  fs.writeFileSync(path.join(dir, "browser-results.json"), JSON.stringify(report, null, 2));
}
console.log(JSON.stringify({ passed: report.passed, pagesChecked: report.pages.length, apiRequestsTimed: report.apiTimings.length, thirdAccountLogin: report.thirdAccountLogin, serverErrors: report.serverErrors.length }));
