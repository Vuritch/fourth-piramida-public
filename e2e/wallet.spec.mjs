import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { createPrismaClient } from "../packages/database/dist/client.js";
import { resetAuthRateLimits } from "./test-fixtures.mjs";

const url = process.env.TEST_DATABASE_URL;
if (!/^fp_test_wallet_[0-9]+$/.test(new URL(url).searchParams.get("schema") ?? "")) throw new Error("Owned Wallet schema required.");
const db = createPrismaClient(url), requireApi = createRequire(new URL("../apps/api/package.json", import.meta.url));
const { hashPassword } = await import(pathToFileURL(requireApi.resolve("better-auth/crypto")).href);
const password = "Wallet-browser-fictional-password-2026!", proof = { name: "fictional-payment.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7 fictional offline payment evidence") };
let company, admin, partner, method, destinationRevision, route;
const account = (platform = false) => `/api/${platform ? "platform" : "partner"}/wallet/accounts/${company.id}`;
const evidence = process.env.WALLET_TEST_EVIDENCE;
test.describe.configure({ mode: "serial" });
async function post(page, path, data) {
  const r = await page.request.post(path, { data, headers: { origin: "http://localhost:3107" } });
  expect(r.ok(), await r.text()).toBe(true); return (await r.json()).data;
}
async function action(page, name, body, platform = false) { return post(page, `${account(platform)}/actions/${name}`, body); }
async function login(page, user) {
  await page.goto("/login"); await page.getByLabel("Email address", { exact: false }).fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(password); await page.getByRole("button", { name: "Sign in to Workspace", exact: true }).click();
  await expect(page).not.toHaveURL(/\/login$/);
}
async function field(page, name, value) { await page.locator(`[role="dialog"] [name="${name}"]`).fill(value); }
async function select(page, name, value) {
  const control = page.locator(`[role="dialog"] select[name="${name}"]`);
  const id = await control.getAttribute("id");
  if (id?.endsWith("-native")) {
    await page.locator(`[id="${id.slice(0, -7)}"]`).click();
    await page.getByRole("option").and(page.locator(`[data-value="${value}"]`)).click();
  } else await control.selectOption(value);
}
const submit = page => page.getByRole("dialog").locator('button[type="submit"]').click();
async function noHorizontalOverflow(page,label) {
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true).catch(async error=>{
    console.log("Wallet overflow",label,await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,items:[...document.querySelectorAll('main *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1).slice(0,12).map(e=>({tag:e.tagName,classes:e.className,text:e.textContent?.slice(0,70),right:e.getBoundingClientRect().right}))})));
    throw error;
  });
}
test.beforeAll(async () => {
  const hash = await hashPassword(password);
  company = await db.partnerCompany.create({ data: { legalName: "Wallet browser fictional agency", status: "ACTIVE" } });
  for (const [code, name, nativeName, direction] of [["en", "English", "English", "LTR"], ["ar", "Arabic", "العربية", "RTL"], ["pl", "Polish", "Polski", "LTR"], ["de", "German", "Deutsch", "LTR"]]) await db.platformLanguage.upsert({ where: { code }, update: { isEnabled: true }, create: { code, name, nativeName, direction, isEnabled: true } });
  async function user(role, partnerCompanyId) {
    const row = await db.user.create({ data: { name: "Wallet browser tester", email: `wallet-${randomUUID()}@example.invalid`, emailVerified: true, preferredLanguageCode: "en", role, partnerCompanyId } });
    await db.account.create({ data: { userId: row.id, accountId: row.id, providerId: "credential", password: hash } }); return row;
  }
  admin = await user("PLATFORM_ADMIN", null); partner = await user("PARTNER_ADMIN", company.id);
});
test.beforeEach(async () => resetAuthRateLimits(db));
test.afterAll(async () => db.$disconnect());

test("authenticated Partner top-up and Admin reviewed approval; error preserves receipt and entered data", async ({ page, browser }) => {
  await login(page, admin);
  const m = await action(page, "method", { name: "Fictional Company Bank", kind: "BANK_TRANSFER", currencies: ["USD"], details: { "Account name": "Fictional Tours Company", "Bank account": "TEST-ONLY-1234", Instructions: "Include the agency reference" }, status: "PUBLISHED", reason: "Publish fictional receiving instructions" }, true);
  method = await db.walletPaymentMethodRevision.findFirstOrThrow({ where: { methodId: m.id } });
  route = await action(page, "route", { name: "Fictional USD bank route", isActive: true, sourceCurrency: "USD", payoutCurrency: "USD", fixedFee: "2", percentFee: "0", zeroFeesConfirmed: false, reason: "Configure fictional withdrawal route" }, true);
  const ctx = await browser.newContext(), partnerPage = await ctx.newPage(); await login(partnerPage, partner); await partnerPage.goto("/partner/wallet");
  await partnerPage.getByRole("button", { name: /Add Funds/, exact: false }).first().click();
  await expect(partnerPage.getByRole("dialog").getByText("TEST-ONLY-1234")).toBeVisible();
  await field(partnerPage, "amount", "200"); await field(partnerPage, "reference", "BROWSER-TRANSFER-2026");
  await partnerPage.locator('[role="dialog"] input[type="file"]').setInputFiles(proof);
  let fail = true;
  await partnerPage.route("**/actions/top-up", async route => { if (fail) { fail = false; await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "Fictional temporary outage; your payment is not credited yet." }) }); } else await route.continue(); });
  await submit(partnerPage); await expect(partnerPage.getByRole("alert")).toContainText("Fictional temporary outage; your payment is not credited yet.");
  await expect(partnerPage.locator('[role="dialog"] [name="amount"]')).toHaveValue("200");
  await expect(partnerPage.locator('[role="dialog"] [name="reference"]')).toHaveValue("BROWSER-TRANSFER-2026");
  await submit(partnerPage); await expect(partnerPage.getByRole("dialog")).toHaveCount(0);
  const topUp = await db.walletTopUpRequest.findFirstOrThrow({ where: { partnerCompanyId: company.id } });
  expect(await db.financeReceipt.count({ where: { partnerCompanyId: company.id } })).toBe(1);
  await page.goto(`/wallets?partnerId=${company.id}&itemId=${topUp.id}`);
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Verify Bank Deposit", exact: true })).toBeVisible();
  await expect(page.locator('[role="dialog"] [name="zeroFeesConfirmed"]')).not.toBeChecked();
  await field(page, "fee", "0"); await field(page, "reason", "Verified fictional two hundred dollar bank transfer");
  await page.locator('[role="dialog"] [name="zeroFeesConfirmed"]').check();
  await page.getByRole("dialog").getByRole("button", { name: "Calculate & Preview", exact: true }).click(); await expect(page.getByRole("dialog").getByText("200.00", { exact: false }).first()).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm & Credit Wallet", exact: true }).click(); await expect(page.getByRole("dialog")).toHaveCount(0);
  expect((await db.walletTopUpRequest.findUniqueOrThrow({ where: { id: topUp.id } })).creditedUsd.toFixed(2)).toBe("200.00");
  await page.screenshot({ path: evidence + "/admin-wallet-desktop.png", fullPage: true });
  await partnerPage.reload(); await partnerPage.screenshot({ path: evidence + "/partner-wallet-desktop.png", fullPage: true });

  await page.mouse.move(0, 0);
  await page.goto(`/wallets?partnerId=${company.id}&itemId=${topUp.id}`);
  const record = page.getByRole("dialog", { name: "Wallet Record Details" });
  const heading = record.getByRole("heading", { name: "Wallet Record Details" });
  const copy = record.getByRole("button", { name: "Copy reference", exact: true });
  const tip = page.getByRole("tooltip", { name: "Copy reference", exact: true });
  await expect(heading).toBeFocused();
  await expect(tip).toHaveCount(0);
  await copy.focus();
  await expect(copy).toBeFocused();
  await expect(tip).toHaveCount(0);
  await copy.hover();
  await expect(tip).toBeVisible();
  await heading.hover();
  await expect(tip).toBeHidden();
  await copy.press("Enter");
  await expect(page.getByText("Reference copied to clipboard", { exact: true })).toBeVisible();
  await ctx.close();
});

test("authenticated Finance-to-Wallet transfer and private destination with offline withdrawal finalization", async ({ page, browser }) => {
  await db.ledgerEntry.create({ data: { partnerCompanyId: company.id, currencyCode: "USD", signedAmount: "-30", type: "PARTNER_CREDIT", origin: "PLATFORM_ADMIN", sourceEntityType: "BROWSER_FIXTURE", sourceEntityId: randomUUID(), createdByUserId: admin.id, idempotencyKey: randomUUID() } });
  await login(page, partner); await page.goto("/partner/wallet?action=transfer");
  await field(page, "amount", "20"); await page.getByRole("dialog").getByRole("button", { name: "Calculate & Preview", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm & Move Credit", exact: true }).click(); await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goto("/partner/wallet?action=destination");
  for (const [key, value] of Object.entries({ label: "Fictional agency bank", accountName: "Fictional agency", bankName: "Fictional bank", accountNumber: "123456789012", reason: "Submit fictional payout destination" })) await field(page, key, value);
  await submit(page); await expect(page.getByRole("dialog")).toHaveCount(0);
  const destination = await db.walletDestinationRevision.findFirstOrThrow({ where: { destination: { partnerCompanyId: company.id } } }); destinationRevision = destination.id;
  await page.getByRole("tab", { name: /^Bank Accounts/ }).click();
  await page.getByRole("button", { name: "View details", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("123456789012");
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).last().click();
  await page.route("**/actions/destination-reveal", r => r.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "Fictional bank details outage" }) }));
  await page.getByRole("button", { name: "View details", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("Fictional bank details outage");
  await expect(page.getByRole("dialog").getByText("Loading bank details…", { exact: true })).toHaveCount(0);
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).last().click();
  await page.unroute("**/actions/destination-reveal");
  const ctx = await browser.newContext(), adminPage = await ctx.newPage(); await login(adminPage, admin);
  await action(adminPage, "destination-review", { revisionId: destinationRevision, action: "VERIFY", reason: "Verified fictional agency bank ownership" }, true);
  await page.goto("/partner/wallet?action=payout");
  await field(page, "amount", "50"); await select(page, "routeId", route.id); await select(page, "destinationRevisionId", destinationRevision);
  await page.getByRole("dialog").getByRole("button", { name: "Calculate & Preview", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: /(Confirm Bank Withdrawal|Submit Withdrawal Request)/ }).click(); await expect(page.getByRole("dialog")).toHaveCount(0);
  const payout = await db.walletPayoutRequest.findFirstOrThrow({ where: { partnerCompanyId: company.id } });
  await action(adminPage, "payout-transition", { id: payout.id, expectedVersion: 0, action: "APPROVE", reason: "Approve fictional bank withdrawal" }, true);
  await adminPage.goto(`/wallets?partnerId=${company.id}`);
  await expect(adminPage.getByRole("main").getByRole("heading", { name: "Withdrawal Processing", exact: true })).toBeVisible();
  expect(["APPROVED", "PROCESSING"]).toContain((await db.walletPayoutRequest.findUniqueOrThrow({ where: { id: payout.id } })).status);
  await action(adminPage, "payout-transition", { id: payout.id, expectedVersion: 1, action: "START", reason: "Take ownership of fictional bank payment" }, true);
  await adminPage.goto(`/wallets?partnerId=${company.id}&itemId=${payout.id}`);
  await adminPage.getByRole("dialog").getByRole("button", { name: "Complete Bank Payout", exact: true }).click();
  await field(adminPage, "externalReference", "FICTIONAL-BANK-PAID-2026"); await field(adminPage, "occurredAt", new Date().toISOString().slice(0, 16));
  await field(adminPage, "reason", "Verified fictional offline bank payout with receipt"); await adminPage.locator('[role="dialog"] input[type="file"]').setInputFiles({ ...proof, name: "bank-payout.pdf" });
  await submit(adminPage); await expect(adminPage.getByRole("dialog")).toHaveCount(0);
  expect((await db.walletPayoutRequest.findUniqueOrThrow({ where: { id: payout.id } })).status).toBe("PAID");
  await adminPage.screenshot({ path: evidence + "/admin-payout-paid.png", fullPage: true }); await ctx.close();
});

test("Partner submits booking under monthly policy; confirmation creates no Wallet hold or capture", async ({ page, browser }) => {
  const tag = `WAL_UI_${randomUUID().slice(0, 8).toUpperCase()}`;
  const category = await db.productCategory.create({ data: { code: tag, name: "Fictional Wallet tours" } });
  const product = await db.product.create({ data: { code: tag, name: "Fictional Wallet booking tour", categoryId: category.id, serviceLocation: "Cairo", durationMinutes: 60, status: "PUBLISHED", bookingUnit: "PER_PERSON", guideLanguageMode: "NONE", availabilityPolicy: { create: { serviceMode: "DATE_ONLY", timeZone: "Africa/Cairo", localStartTime: "09:00", capacityMode: "UNLIMITED" } }, operatingSeasons: { create: { startDate: new Date(Date.now() - 86400000), weekdays: [0, 1, 2, 3, 4, 5, 6] } }, basePrices: { create: { chargeUnit: "ADULT", amount: "50.00", createdByUserId: admin.id } } } });
  await login(page, partner); await page.goto("/partner/products");
  await page.getByRole("textbox", { name: "Search tours", exact: true }).fill(product.name);
  const card = page.getByRole("region", { name: "Tour results", exact: true }).locator('[data-slot="card"]').filter({ hasText: product.name });
  await card.getByRole("button", { name: "Book Experience", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Tomorrow", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Increase adults", exact: true }).click();
  await page.getByRole("navigation", { name: "Booking steps" }).getByRole("button", { name: /Guest details/ }).click();
  await page.locator("#lead-name").fill("Fictional wallet traveler"); await page.getByRole("textbox", { name: "WhatsApp number", exact: true }).fill("1000000000");
  await page.locator("#pickup-hotel").fill("Fictional training hotel");
  await page.getByRole("dialog").getByRole("button", { name: "Continue to extras & payment", exact: true }).click();
  await expect(page.getByRole("radio", { name: /Wallet balance/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Book now", exact: true })).toBeEnabled();
  await page.screenshot({ path: evidence + "/partner-booking-monthly-checkout.png", fullPage: true });
  await page.getByRole("button", { name: "Book now", exact: true }).click();
  await expect.poll(async () => await db.booking.count({ where: { productId: product.id, approvalStatus: "SUBMITTED" } })).toBe(1);
  const booking = await db.booking.findFirstOrThrow({ where: { productId: product.id } });
  expect(await db.walletReservation.count({ where: { sourceId: booking.id, status: "ACTIVE" } })).toBe(0);
  const ctx = await browser.newContext(), adminPage = await ctx.newPage(); await login(adminPage, admin);
  await post(adminPage, `/api/platform/bookings/submitted/${booking.id}/confirm`, { expectedVersion: booking.version });
  const funding = await db.bookingWalletFunding.findUnique({ where: { bookingId: booking.id } });
  expect(funding?.capturedUsd ?? 0n).toBe(0n);
  await ctx.close();
});

test("historical captured Wallet records remain visible and searchable in Partner wallet history", async ({ page }) => {
  const tag = `WAL_HIST_${randomUUID().slice(0, 8).toUpperCase()}`;
  const category = await db.productCategory.create({ data: { code: tag, name: "Historical Wallet tours" } });
  const product = await db.product.create({ data: { code: tag, name: "Historical Wallet booking tour", categoryId: category.id, serviceLocation: "Cairo", durationMinutes: 60, status: "PUBLISHED", bookingUnit: "PER_PERSON", guideLanguageMode: "NONE", availabilityPolicy: { create: { serviceMode: "DATE_ONLY", timeZone: "Africa/Cairo", localStartTime: "09:00", capacityMode: "UNLIMITED" } }, operatingSeasons: { create: { startDate: new Date(Date.now() - 86400000), weekdays: [0, 1, 2, 3, 4, 5, 6] } } } });
  const booking = await db.booking.create({
    data: {
      product: { connect: { id: product.id } },
      partnerCompany: { connect: { id: company.id } },
      createdBy: { connect: { id: partner.id } },
      updatedBy: { connect: { id: partner.id } },
      serviceDate: new Date(),
      leadGuestName: "Historical guest",
      leadGuestPhone: "+201000000000",
      officialReference: `FP-${tag}`,
      approvalStatus: "CONFIRMED",
      adultCount: 2,
      childCount: 0,
      infantCount: 0,
    }
  });
  await db.$transaction(async (tx) => {
    await tx.financialOperation.create({
      data: {
        partnerCompanyId: company.id,
        action: "BOOKING_WALLET_CAPTURE",
        requestId: randomUUID(),
        requestHash: "0".repeat(64),
        businessKey: `test:booking:${booking.id}`,
        sourceType: "BOOKING",
        sourceId: booking.id,
        reason: `Historical wallet capture for ${booking.officialReference}`,
        details: { bookingId: booking.id },
        postings: {
          create: [
            {
              account: "WALLET",
              currencyCode: "USD",
              signedAmount: "-100.00",
              bookingId: booking.id,
            },
            {
              account: "BOOKING_FUNDING",
              currencyCode: "USD",
              signedAmount: "100.00",
              bookingId: booking.id,
            }
          ]
        }
      }
    });
    await tx.bookingWalletFunding.create({
      data: {
        booking: { connect: { id: booking.id } },
        wallet: { connect: { partnerCompanyId: company.id } },
        source: "WALLET",
        policy: { mode: "WALLET" },
        capturedUsd: "100.00",
      }
    });
    await tx.ledgerEntry.create({
      data: {
        partnerCompanyId: company.id,
        bookingId: booking.id,
        type: "BOOKING_B2B_CHARGE",
        currencyCode: "USD",
        signedAmount: 100.00,
        sourceEntityType: "BOOKING",
        sourceEntityId: booking.id,
        origin: "SYSTEM",
        idempotencyKey: `wallet-capture:${booking.id}`,
        memo: `Wallet capture for ${booking.officialReference}`,
      }
    });
  });
  await login(page, partner);
  await page.goto("/partner/wallet");
  const search = page.getByPlaceholder(/Search all (records|movements) by reference, tour, or note…/);
  await search.fill(booking.officialReference);
  await expect(page.getByRole("main").locator("article").filter({ hasText: booking.officialReference })).toHaveCount(1);
  await expect(page.getByRole("main").locator(`article a[href="/partner/bookings?bookingId=${booking.id}"]`)).toBeVisible();
});

test("four languages, Arabic RTL, keyboard and 320px layouts keep Wallet usable", async ({ page, context }) => {
  await login(page, partner);
  for (const code of ["en", "ar", "pl", "de"]) {
    await db.user.update({ where: { id: partner.id }, data: { preferredLanguageCode: code } });
    await context.addCookies([{ name: "fp_locale", value: code, url: "http://localhost:3107" }]);
    await page.setViewportSize({ width: code === "en" ? 1440 : 320, height: 900 }); await page.goto("/partner/wallet");
    await expect(page.locator("html")).toHaveAttribute("lang", code); await expect(page.locator("html")).toHaveAttribute("dir", code === "ar" ? "rtl" : "ltr");
    await expect(page.locator("[data-wallet-balances]:visible")).toHaveCount(1);
    await expect(page.getByRole("main")).not.toContainText("Wallet is awaiting activation");
    await expect(page.getByRole("button", { name: ({ en: "Deposits", ar: "الإيداعات", pl: "Wpłaty", de: "Einzahlungen" })[code], exact: true })).toBeVisible();
    await noHorizontalOverflow(page,code);
    await page.keyboard.press("Tab"); expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true);
    await page.screenshot({ path: `${evidence}/partner-wallet-${code}.png`, fullPage: true });
  }
});

test("Admin and Partner wallet balances remain usable on mobile and in dark mode", async ({ browser }) => {
  for (const user of [admin, partner]) {
    await db.user.update({ where: { id: user.id }, data: { preferredLanguageCode: "en" } });
    const ctx = await browser.newContext({ viewport: { width: 320, height: 900 } }), page = await ctx.newPage(); await login(page, user);
    await page.goto(user === admin ? `/wallets?partnerId=${company.id}` : "/partner/wallet");
    await expect(page.locator("[data-wallet-balances]:visible")).toHaveCount(1);
    await noHorizontalOverflow(page,user.role);
    await page.getByRole("button", { name: "Profile", exact: true }).click();
    await page.getByRole("button", { name: "Toggle color theme", exact: true }).click(); await page.reload();
    await expect(page.locator("html")).toHaveClass(/dark/); await expect(page.locator("[data-wallet-balances]:visible")).toHaveCount(1);
    await page.screenshot({ path: `${evidence}/${user === admin ? "admin" : "partner"}-wallet-mobile-dark.png`, fullPage: true });
    if (user === admin) { await page.goto("/wallets?queue=top-ups"); await expect(page.getByRole("main").locator("#wallet-review-queue")).toBeVisible(); await noHorizontalOverflow(page, "admin directory"); }
    await ctx.close();
  }
});

test("global route and policy forms work without selecting a Partner; queues open exact records", async ({ page }) => {
  await login(page,admin);
  await page.goto("/wallets?view=global");
  await page.getByRole("button",{name:"Add Payout Route",exact:true}).click();
  await expect(page.locator('[role="dialog"] select[name="sourceCurrency"] option[value="USD"]')).toHaveCount(1);
  await field(page,"name","Fictional UI zero fee route");
  await select(page,"sourceCurrency","USD"); await select(page,"payoutCurrency","USD");
  await page.locator('[role="dialog"] [name="zeroFeesConfirmed"]').check();
  await field(page,"reason","Verify global route creation without Partner context");
  await submit(page); await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button",{name:"Configure Global Policy",exact:true}).click();
  await expect(page.locator('[role="dialog"] select[name="global"]')).toHaveValue("true");
  await expect(page.locator('[role="dialog"] select[name="global"] option[value="false"]')).toHaveCount(0);
  await expect(page.locator('[role="dialog"] select[name="mode"] option[value="INHERIT"]')).toHaveCount(0);
  await expect(page.locator('[role="dialog"] [name="reason"]')).toHaveCount(0);
  await submit(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button",{name:"Toggle Wallets Menu",exact:true}).click();
  await page.getByRole("button",{name:/Process Payouts/}).click();
  await expect(page).toHaveURL(/queue=payouts/);
  await expect(page.getByRole("main").locator("#wallet-review-queue")).toBeVisible();
  await expect(page.getByRole("main").locator("#wallet-review-queue").getByRole("button",{name:/Withdrawals/})).toBeVisible();
  // A fresh deposit tests queue-to-record navigation and deliberate instruction consent.
  const receipt=await postRawReceipt(page,company.id);
  const request=await action(page,"top-up",{requestId:randomUUID(),methodRevisionId:method.id,receiptId:receipt.id,amount:"5",currency:"USD",reference:`QUEUE-${randomUUID()}`},true);
  await page.goto("/wallets?queue=top-ups");
  await page.getByRole("main").locator("#wallet-review-queue").getByRole("button").filter({hasText:company.legalName}).click();
  await expect(page.getByRole("dialog").getByRole("heading",{name:"Verify Bank Deposit",exact:true})).toBeVisible();
  await expect(page.locator('[role="dialog"] [name="zeroFeesConfirmed"]')).not.toBeChecked();
  await action(page,"top-up-decision",{id:request.id,requestId:randomUUID(),expectedVersion:0,decision:"WITHDRAW",reason:"Withdraw fictional queue test deposit"},true);
});

async function postRawReceipt(page,partnerId) {
  const response=await page.request.post(`/api/platform/wallet/accounts/${partnerId}/receipts/WALLET_TOP_UP`,{headers:{origin:"http://localhost:3107","content-type":"application/pdf","x-file-name":"fictional-queue.pdf"},data:Buffer.from(`%PDF-fictional-${randomUUID()}`)});
  expect(response.ok(),await response.text()).toBe(true);return (await response.json()).data;
}

test("foreign Finance withdrawal follows route currency and funding switches invalidate the preview", async ({page,browser})=>{
  await db.settlementCurrency.upsert({where:{code:"EUR"},create:{code:"EUR",displayName:"Euro",isEnabled:true},update:{isEnabled:true}});
  await db.commercialFxRate.create({data:{currencyCode:"EUR",unitsPerUsd:"0.90000000",effectiveFrom:new Date(Date.now()-1000),referenceSource:"Fictional browser FX",createdByUserId:admin.id}});
  await db.ledgerEntry.create({data:{partnerCompanyId:company.id,currencyCode:"EUR",signedAmount:"-90.00",type:"PARTNER_CREDIT",origin:"PLATFORM_ADMIN",sourceEntityType:"BROWSER_FIXTURE",sourceEntityId:randomUUID(),createdByUserId:admin.id,idempotencyKey:randomUUID()}});
  const ctx=await browser.newContext(),adminPage=await ctx.newPage();await login(adminPage,admin);
  const eurRoute=await action(adminPage,"route",{name:"Fictional EUR credit route",isActive:true,sourceCurrency:"EUR",payoutCurrency:"EUR",fixedFee:"1",percentFee:"0",zeroFeesConfirmed:false,reason:"Set up fictional foreign-credit withdrawal"},true);
  const dest=await action(adminPage,"destination",{label:"Fictional EUR destination",currencies:["EUR"],accountName:"Fictional agency",accountNumber:"FICTIONAL-EUR-9999",bankName:"Fictional bank",reason:"Create fictional EUR receiving destination"},true);
  await action(adminPage,"destination-review",{revisionId:dest.revisionId,action:"VERIFY",reason:"Verify fictional EUR receiving destination"},true);
  await login(page,partner);await page.goto("/partner/wallet?action=payout");
  await page.getByRole("dialog").getByRole("button",{name:"Finance Credit",exact:true}).click();
  await select(page,"routeId",eurRoute.id);await select(page,"destinationRevisionId",dest.revisionId);await field(page,"amount","45");
  await expect(page.getByRole("dialog")).toContainText("90.00");
  await page.getByRole("dialog").getByRole("button",{name:"Calculate & Preview",exact:true}).click();
  await expect(page.getByRole("dialog").getByRole("button",{name:/(Confirm Bank Withdrawal|Submit Withdrawal Request)/})).toBeVisible();
  await page.getByRole("dialog").getByRole("button",{name:"Wallet Balance",exact:true}).click();
  await expect(page.getByRole("dialog").getByRole("button",{name:/(Confirm Bank Withdrawal|Submit Withdrawal Request)/})).toHaveCount(0);
  await page.getByRole("dialog").getByRole("button",{name:"Finance Credit",exact:true}).click();
  await select(page,"routeId",eurRoute.id);
  await page.getByRole("dialog").getByRole("button",{name:"Calculate & Preview",exact:true}).click();
  await page.getByRole("dialog").getByRole("button",{name:/(Confirm Bank Withdrawal|Submit Withdrawal Request)/}).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const payout=await db.walletPayoutRequest.findFirstOrThrow({where:{partnerCompanyId:company.id,sourceCurrency:"EUR"}});
  expect(payout.sourceAmount.toFixed(2)).toBe("45.00");expect(payout.payoutAmount.toFixed(2)).toBe("44.00");
  await action(page,"payout-transition",{id:payout.id,expectedVersion:0,action:"CANCEL",reason:"Cancel fictional foreign withdrawal after browser check"});
  await ctx.close();
});

test("Admin direct credit accepts an empty optional note and keeps a default audit reason", async ({ page }) => {
  await login(page, admin); await page.goto(`/wallets?partnerId=${company.id}`);
  await page.getByRole("button", { name: /Top Up( Funds)?/ }).first().click();
  const reference = `OPTIONAL-NOTE-${randomUUID()}`;
  await field(page, "amount", "5"); await field(page, "reference", reference);
  await page.locator('[role="dialog"] [name="proofConfirmed"]').check();
  await expect(page.locator('[role="dialog"] [name="reason"]')).toHaveValue("");
  await submit(page); await expect(page.getByRole("dialog")).toHaveCount(0);
  const op = await db.financialOperation.findFirstOrThrow({ where: { partnerCompanyId: company.id, action: "ADMIN_ADJUSTMENT_CREDIT", details: { path: ["reference"], equals: reference } } });
  expect(op.reason).toBe("Direct top-up by platform administrator");
  expect((await db.financialPosting.findFirstOrThrow({ where: { operationId: op.id, account: "WALLET" } })).signedAmount.toFixed(2)).toBe("5.00");
});

test("review queue errors stay visible and navbar queue navigation works inside a selected Wallet", async ({ page }) => {
  await login(page, admin); await page.goto(`/wallets?partnerId=${company.id}`);
  await expect(page.locator("[data-wallet-balances]:visible")).toHaveCount(1);
  await page.route("**/wallet/review-queue?**", r => r.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "Fictional queue outage" }) }));
  await page.getByRole("button", { name: "Toggle Wallets Menu", exact: true }).click();
  await page.getByRole("button", { name: /Process Payouts/ }).click();
  const queue = page.getByRole("main").locator("#wallet-review-queue");
  await expect(queue).toBeVisible();
  await expect(queue).toContainText("Failed to load review queue.");
  await expect(queue).not.toContainText("No pending review requests in this category.");
  await page.unroute("**/wallet/review-queue?**");
  await queue.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(queue).toContainText("No pending review requests in this category.");
  await expect(queue.getByRole("button", { name: /Withdrawals/ })).toBeVisible();
});

test("switching review categories ignores a late load-more response from the previous category", async ({ page }) => {
  await login(page, admin);
  const depositId = randomUUID();
  let release, loaded;
  const hold = new Promise(resolve => { release = resolve; });
  const started = new Promise(resolve => { loaded = resolve; });
  await page.route("**/wallet/review-queue?**", async r => {
    const query = new URL(r.request().url()).searchParams;
    const payout = query.get("kind") === "payouts", more = query.has("cursor");
    if (more) { loaded(); await hold; }
    await r.fulfill({ contentType: "application/json", body: JSON.stringify({ data: {
      total: payout ? 1 : 26, nextCursor: !payout && !more ? depositId : null,
      items: [{ id: more ? randomUUID() : depositId, partnerCompanyId: company.id, partnerName: payout ? "Current withdrawal queue" : more ? "Stale deposit page" : "Current deposit queue", status: "PENDING_REVIEW" }],
    } }) });
  });
  await page.goto("/wallets?queue=top-ups");
  const queue = page.getByRole("main").locator("#wallet-review-queue");
  await expect(queue).toContainText("Current deposit queue");
  await queue.getByRole("button", { name: "Load more requests", exact: true }).click();
  await started;
  await queue.getByRole("button", { name: /Withdrawals/ }).click();
  await expect(queue).toContainText("Current withdrawal queue");
  const response = page.waitForResponse(r => r.url().includes("/wallet/review-queue?") && r.url().includes("cursor="));
  release(); await (await response).finished();
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await expect(queue).not.toContainText("Stale deposit page");
  await expect(queue).not.toContainText("Current deposit queue");
});

test("unified history keeps filtered pages consistent and supports previous-page navigation", async ({ page }) => {
  await login(page, admin);
  const marker = `UI-PAGES-${randomUUID()}`;
  for (let i = 0; i < 17; i++) await action(page, "admin-adjustment", { requestId: randomUUID(), type: "CREDIT", amount: "1", currency: "USD", reference: `${marker}-${i}`, proofConfirmed: true, reason: "Fictional unified history pagination" }, true);
  await page.context().clearCookies();
  await login(page, partner); await page.goto("/partner/wallet");
  await page.getByPlaceholder(/Search all (records|movements) by reference, tour, or note…/).fill(marker);
  const records = page.getByRole("main").locator("article").filter({ hasText: marker });
  await expect(records).toHaveCount(15);
  await expect(page.getByText(/17 matching (records|movements)/)).toBeVisible();
  const firstIds = await records.allTextContents();
  const pagination = page.getByRole("navigation", { name: "Pagination", exact: true });
  await pagination.getByRole("button", { name: "Next", exact: true }).click();
  await expect(records).toHaveCount(2);
  expect((await records.allTextContents()).every(row => !firstIds.includes(row))).toBe(true);
  await pagination.getByRole("button", { name: "Previous", exact: true }).click();
  await expect(records).toHaveCount(15);
  expect(await records.allTextContents()).toEqual(firstIds);
});

test("completed collection correction preserves its request ID after a lost response and updates Wallet once", async ({ page, browser }) => {
  await login(page, admin);
  const agency = await db.partnerCompany.create({ data: { legalName: "Collection correction browser fixture", status: "ACTIVE" } });
  const end = new Date(Date.now()-3600000);
  const booking = await db.booking.create({ data: { partnerCompanyId: agency.id, businessRulesVersion: 2,
    approvalStatus: "CONFIRMED", completionStatus: "COMPLETED", operationalCompletedAt: end,
    serviceDate: end, serviceStartsAt: new Date(end.getTime()-3600000), serviceEndsAt: end, adultCount: 2,
    leadGuestName: "Correction browser guest", officialReference: "CORRECT-"+randomUUID().slice(0,8),
    customerCollectionMode: "FOURTH_PIRAMIDA", customerCurrencyCode: "USD", customerSellingAmount: "150", expectedFpCollectionAmount: "150",
    settlementCurrencyCode: "USD", createdByUserId: admin.id, updatedByUserId: admin.id } });
  await db.bookingCommercialSnapshot.create({ data: { bookingId: booking.id, baseUsdAmount: "100", addonUsdAmount: "0", discountUsdAmount: "0",
    finalUsdAmount: "100", settlementAmount: "100", settlementCurrencyCode: "USD", unitsPerUsd: "1", confirmedByUserId: admin.id, details: {} } });
  const base = `/api/platform/bookings/submitted/${booking.id}`;
  await post(page, `${base}/complete`, {});
  const original = await db.bookingCustomerCollection.findFirstOrThrow({ where: { bookingId: booking.id, recordingSource: "AUTO_COMPLETION" } });
  const ids = [];
  await page.route(`**${base}/collections/${original.id}/correct`, async route => {
    ids.push(route.request().postDataJSON().requestId);
    if (ids.length === 1) { const accepted=await route.fetch(); expect(accepted.ok(),await accepted.text()).toBe(true); await route.abort("failed"); }
    else await route.continue();
  });
  await page.goto(`/bookings?collectionBookingId=${booking.id}`);
  await expect(page.getByText(/Automatic (collection recorded upon tour completion|completion collection)/)).toBeVisible();
  await page.getByRole("button", { name: "Correct amount", exact: true }).click();
  const dialog=page.getByRole("dialog", { name: "Correct collected amount", exact: true });
  await dialog.getByLabel("Actual collected amount", { exact: false }).fill("30");
  await dialog.getByLabel("Correction reason", { exact: true }).fill("Admin verified thirty dollars in actual cash");
  const bypass = dialog.locator('#bypass-correction-partner-confirmation');
  if (await bypass.count()) await bypass.check();
  await dialog.getByRole("button", { name: "Save correction", exact: true }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(dialog.getByLabel("Actual collected amount", { exact: false })).toHaveValue("30");
  await dialog.getByRole("button", { name: "Save correction", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  expect(ids).toHaveLength(2); expect(ids[1]).toBe(ids[0]);
  expect(await db.bookingCustomerCollection.count({ where: { reversalOfId: original.id } })).toBe(1);
  expect((await db.ledgerEntry.aggregate({ where: { bookingId: booking.id }, _sum: { signedAmount: true } }))._sum.signedAmount.toFixed(2)).toBe("70.00");
  expect((await db.financialPosting.aggregate({ where: { operation: { partnerCompanyId: agency.id }, account: "WALLET", currencyCode: "USD" }, _sum: { signedAmount: true } }))._sum.signedAmount.toFixed(2)).toBe("0.00");
  await db.user.update({ where: { id: admin.id }, data: { preferredLanguageCode: "ar" } });
  await page.context().addCookies([{ name: "fp_locale", value: "ar", url: "http://localhost:3107" }]);
  await page.setViewportSize({ width: 320, height: 900 }); await page.reload();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await page.getByRole("button", { name: "تصحيح المبلغ", exact: true }).click();
  const rtlDialog=page.getByRole("dialog", { name: "تصحيح المبلغ المحصل", exact: true });
  await expect(rtlDialog).toBeVisible();
  const rect=await rtlDialog.boundingBox(); expect(rect.x).toBeGreaterThanOrEqual(0); expect(rect.x+rect.width).toBeLessThanOrEqual(320);
  await page.keyboard.press("Tab"); expect(await rtlDialog.evaluate(el=>el.contains(document.activeElement))).toBe(true);
  await page.evaluate(()=>document.documentElement.classList.add("dark"));
  await page.screenshot({ path: `${evidence}/collection-correction-mobile-rtl-dark.png` });
  await page.keyboard.press("Escape"); await expect(rtlDialog).not.toBeVisible();
  // A partner session cannot invoke the platform correction proxy or its partner equivalent.
  const context=await browser.newContext(), partnerPage=await context.newPage(); await login(partnerPage, partner);
  const denied=await partnerPage.request.post(`/api/partner/bookings/submitted/${booking.id}/collections/${original.id}/correct`, { data: { requestId: randomUUID(), amount: "20", reason: "Unauthorized correction must be rejected" }, headers: { origin: "http://localhost:3107" } });
  expect([403,404,405]).toContain(denied.status());
  await context.close();
});

test("partner confirms an admin collection once after a lost response and a recoverable history outage", async ({page,browser})=>{
  await db.user.update({where:{id:admin.id},data:{preferredLanguageCode:"en"}});
  await db.user.update({where:{id:partner.id},data:{preferredLanguageCode:"en"}});
  await login(page,admin);
  const booking=await db.booking.create({data:{partnerCompanyId:company.id,businessRulesVersion:2,approvalStatus:"CONFIRMED",adultCount:1,
    leadGuestName:"Confirmation browser guest",customerCollectionMode:"FOURTH_PIRAMIDA",customerCurrencyCode:"USD",customerSellingAmount:"150",expectedFpCollectionAmount:"150",settlementCurrencyCode:"USD",
    createdByUserId:admin.id,updatedByUserId:admin.id}});
  const method=await db.paymentMethod.create({data:{code:"BROWSER_CONF_"+randomUUID().slice(0,8).toUpperCase(),name:"Confirmation browser cash",createdByUserId:admin.id}});
  const base=`/api/platform/bookings/submitted/${booking.id}`;
  const pending=await post(page,`${base}/collections`,{requestId:randomUUID(),collector:"FOURTH_PIRAMIDA",kind:"PAYMENT",amount:"50",currencyCode:"USD",methodCode:method.code,occurredAt:new Date().toISOString(),reference:null,note:null,bypassPartnerConfirmation:false});
  expect(pending.pendingConfirmation).toBe(true);
  expect(await db.bookingCustomerCollection.count({where:{bookingId:booking.id}})).toBe(0);
  const denied=await page.request.post(`${base}/collection-requests/${pending.request.id}/approve`,{headers:{origin:"http://localhost:3107"}});expect(denied.status()).toBe(403);
  const context=await browser.newContext(), p=await context.newPage();await login(p,partner);
  const partnerBase=`/api/partner/bookings/submitted/${booking.id}`;
  let fail=true;
  await p.route(`**${partnerBase}/collection-requests`,async route=>{if(fail){await route.fulfill({status:503,contentType:"application/json",body:JSON.stringify({message:"Fictional confirmation history outage"})});}else await route.continue();});
  await p.goto(`/partner/bookings?collectionBookingId=${booking.id}`);
  await expect(p.getByRole("alert").filter({hasText:"Fictional confirmation history outage"})).toBeVisible();
  fail=false;
  await p.getByRole("alert").filter({hasText:"Fictional confirmation history outage"}).getByRole("button",{name:"Retry",exact:true}).click();
  const approve=p.getByRole("button",{name:"Approve Collection",exact:true});await expect(approve).toBeVisible();
  let attempts=0;
  await p.route(`**${partnerBase}/collection-requests/${pending.request.id}/approve`,async route=>{attempts++;if(attempts===1){const accepted=await route.fetch();expect(accepted.ok(),await accepted.text()).toBe(true);await route.abort("failed");}else await route.continue();});
  await approve.click();await expect.poll(()=>attempts).toBe(1);await expect(approve).toBeEnabled();
  await approve.click();await expect(approve).not.toBeVisible();
  expect(attempts).toBe(2);
  const saved=await db.bookingCollectionConfirmationRequest.findUniqueOrThrow({where:{id:pending.request.id}});
  expect(saved.status).toBe("APPROVED");expect(saved.approvedByUserId).toBe(partner.id);
  expect(await db.bookingCustomerCollection.count({where:{bookingId:booking.id}})).toBe(1);
  await context.close();
});
