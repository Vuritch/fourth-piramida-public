import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";

const url = process.env["TEST_DATABASE_URL"];
test("Monthly Finance transfers, oldest-month recovery, frozen FX and retries", { skip: !url || !/^fp_test_/.test(new URL(url).searchParams.get("schema") ?? "") }, async t => {
  process.env["DATABASE_URL"] = url!;
  const { database: db } = await import("../../database.js");
  const core = await import("../wallet/wallet-core.js");
  const monthly = await import("./monthly-finance.service.js");
  const { postLedgerEntry } = await import("./ledger-posting.js");
  const { ledgerPage } = await import("./finance-history.js");
  const actor = await db.user.create({data:{name:"Monthly test admin",email:`monthly-${randomUUID()}@example.invalid`,role:"PLATFORM_ADMIN"}});
  for (const code of ["USD","EUR"]) await db.settlementCurrency.upsert({where:{code},create:{code,displayName:code,isEnabled:true},update:{isEnabled:true}});
  async function fixture(warning=false) { return db.partnerCompany.create({data:{legalName:`Monthly ${randomUUID()}`,status:"ACTIVE",negativeWalletWarningEnabled:warning}}); }
  async function charge(partnerId:string,amount:string,month="2099-11",currencyCode="USD") {
    return postLedgerEntry(db,{data:{partnerCompanyId:partnerId,currencyCode,signedAmount:amount,type:"MANUAL_ADJUSTMENT",origin:"PLATFORM_ADMIN",createdByUserId:actor.id,sourceEntityType:"MONTHLY_TEST",sourceEntityId:randomUUID(),postedAt:new Date(`${month}-15T12:00:00Z`),idempotencyKey:randomUUID()}});
  }
  async function credit(partnerId:string,amount:string) {
    return core.walletTransaction(partnerId, tx=>core.operation(tx,{partnerId,action:"MONTHLY_TEST_CREDIT",requestId:randomUUID(),fields:[amount],actorId:actor.id,sourceType:"MONTHLY_TEST",sourceId:randomUUID(),reason:"Verified fictional test funding"},[{account:"OFFLINE_CLEARING",currency:"USD",amount:-core.cents(amount)},{account:"WALLET",currency:"USD",amount:core.cents(amount)}]));
  }
  try {
    await t.test("500 bill and 200 Wallet, with warning independent from accounting",async()=>{
      for(const enabled of [false,true]){
        const p=await fixture(enabled);await credit(p.id,"200.00");await charge(p.id,"500.00");
        const preview=await monthly.previewMonthlyCutover(p.id,new Date("2099-11-20"));assert.equal(preview.walletUsd,"200.00");assert.equal(await db.monthlyFinanceSettlement.count({where:{partnerCompanyId:p.id}}),0);
        const results=await Promise.all([monthly.closePartnerFinanceMonth(p.id,"2099-11","USD",new Date("2099-12-01T00:00:00Z")),monthly.closePartnerFinanceMonth(p.id,"2099-11","USD",new Date("2099-12-01T00:00:00Z"))]);
        assert.equal(results.filter(r=>!r.existing).length,1);assert.equal((await core.balance(db,p.id)).total,-30000n);
        let summary=await monthly.monthlyFinanceSummary(p.id,{},new Date("2099-12-01"));assert.equal(summary.current.amountUsd,"0.00");assert.equal(summary.overdueUsd,"300.00");assert.equal(summary.warningActive,enabled);
        assert.equal(await db.ledgerEntry.count({where:{partnerCompanyId:p.id,type:"WALLET_RECOVERY_DEBT"}}),0);
        await credit(p.id,"100.00");summary=await monthly.monthlyFinanceSummary(p.id,{},new Date("2099-12-01"));assert.equal(summary.walletUsd,"-200.00");assert.equal(summary.overdueUsd,"200.00");
        await credit(p.id,"250.00");summary=await monthly.monthlyFinanceSummary(p.id,{},new Date("2099-12-01"));assert.equal(summary.walletUsd,"50.00");assert.equal(summary.overdueUsd,"0.00");assert.equal(summary.warningActive,false);
        const history=await ledgerPage(p.id,null,100,{period:"MONTH",month:"2099-11"});assert.equal(history.total,2);assert.equal(history.items.length,2);
        const december=await ledgerPage(p.id,null,100,{period:"MONTH",month:"2099-12"});assert.equal(december.total,0);
      }
    });
    await t.test("multiple months repay oldest first, and supporting credit reversal restores month",async()=>{
      const p=await fixture();await charge(p.id,"100.00","2099-10");await monthly.closePartnerFinanceMonth(p.id,"2099-10","USD",new Date("2099-11-01"));await charge(p.id,"200.00");await monthly.closePartnerFinanceMonth(p.id,"2099-11","USD",new Date("2099-12-01"));
      const payment=await credit(p.id,"150.00");let rows=await monthly.monthlyOverdue(db,p.id);assert.equal(rows.length,1);assert.equal(rows[0]!.billingMonth,"2099-11");assert.equal(rows[0]!.remainingUsd,"150.00");
      await core.walletTransaction(p.id,tx=>core.operation(tx,{partnerId:p.id,action:"MONTHLY_TEST_REVERSAL",requestId:randomUUID(),fields:[payment.id],actorId:actor.id,sourceType:"MONTHLY_TEST",sourceId:payment.id,reversalOfId:payment.id,reason:"Reverse test funding"},[{account:"WALLET",currency:"USD",amount:-15000n},{account:"OFFLINE_CLEARING",currency:"USD",amount:15000n}]));
      rows=await monthly.monthlyOverdue(db,p.id);assert.equal(rows[0]!.billingMonth,"2099-10");assert.equal(rows.reduce((n,r)=>n+Number(r.remainingUsd),0),300);
    });
    await t.test("reversing a surplus repayment restores the later month it also funded",async()=>{
      const p=await fixture();await charge(p.id,"300.00","2099-10");await monthly.closePartnerFinanceMonth(p.id,"2099-10","USD",new Date("2099-11-01"));
      const paid=await credit(p.id,"400.00");await charge(p.id,"500.00");await monthly.closePartnerFinanceMonth(p.id,"2099-11","USD",new Date("2099-12-01"));
      await core.walletTransaction(p.id,tx=>core.operation(tx,{partnerId:p.id,action:"SURPLUS_REVERSED",requestId:randomUUID(),fields:[paid.id],actorId:actor.id,sourceType:"MONTHLY_TEST",sourceId:paid.id,reversalOfId:paid.id,reason:"Reverse a repayment and its later-month coverage"},[{account:"WALLET",currency:"USD",amount:-40000n},{account:"OFFLINE_CLEARING",currency:"USD",amount:40000n}]));
      const lots=await monthly.monthlyOverdue(db,p.id);assert.equal(lots.find(l=>l.billingMonth==="2099-10")?.remainingUsd,"300.00");assert.equal(lots.find(l=>l.billingMonth==="2099-11")?.remainingUsd,"500.00");assert.equal((await core.balance(db,p.id)).total,-80000n);
    });
    await t.test("foreign currency bill freezes rate and keeps original currency",async()=>{
      const p=await fixture();await db.commercialFxRate.updateMany({where:{currencyCode:"EUR",effectiveTo:null},data:{effectiveTo:new Date()}});const rate=await db.commercialFxRate.create({data:{currencyCode:"EUR",unitsPerUsd:"2.00000000",createdByUserId:actor.id}});
      await charge(p.id,"500.00","2099-11","EUR");await monthly.closePartnerFinanceMonth(p.id,"2099-11","EUR",new Date("2099-12-01"));
      const stored=await db.monthlyFinanceSettlement.findFirstOrThrow({where:{partnerCompanyId:p.id}});assert.equal(stored.amountUsd.toFixed(2),"250.00");assert.equal(stored.fxVersionId,rate.id);
      await credit(p.id,"100.00");const rows=await monthly.monthlyOverdue(db,p.id);assert.equal(rows[0]!.remainingOriginal,"300.00");assert.equal(rows[0]!.remainingUsd,"150.00");
    });
    await t.test("Wallet activity period filtering runs before counts and pagination",async()=>{
      const p=await fixture();await credit(p.id,"10.00");await credit(p.id,"20.00");const {walletPage}=await import("../wallet/wallet-read.js");
      const all=await walletPage(p.id,"transactions",null,null,1,"",{period:"ALL"});assert.equal(all.total,2);assert.equal(all.items.length,1);assert.ok(all.nextCursor);
      const current=await walletPage(p.id,"transactions",null,null,25);assert.equal(current.total,2);
      const empty=await walletPage(p.id,"all",null,null,25,"",{period:"MONTH",month:"2000-01"});assert.equal(empty.total,0);assert.equal(empty.items.length,0);
    });
    await t.test("does not close the current month",async()=>{const p=await fixture();await charge(p.id,"100.00");await assert.rejects(monthly.closePartnerFinanceMonth(p.id,"2099-11","USD",new Date("2099-11-30T20:00:00Z")),/finished calendar month/);});

    await t.test("imported proof approval credits Wallet once without a duplicate Finance receivable",async()=>{
      const p=await fixture(), submitted=await db.user.create({data:{name:"Fictional proof sender",email:randomUUID()+"@example.invalid",role:"PARTNER_ADMIN",partnerCompanyId:p.id}});
      await charge(p.id,"300.00");await monthly.closePartnerFinanceMonth(p.id,"2099-11","USD",new Date("2099-12-01"));
      const method=await db.paymentMethod.create({data:{code:"MONTHLY_"+randomUUID().slice(0,8).toUpperCase(),name:"Fictional monthly bank",isActive:true,forPartnerPayment:true,requiresReceipt:true,requiresReference:true,createdByUserId:actor.id}});
      const receipt=await db.financeReceipt.create({data:{partnerCompanyId:p.id,purpose:"TRANSFER",originalFileName:"old-proof.pdf",mimeType:"application/pdf",byteSize:20,storageKey:randomUUID(),uploadedByUserId:submitted.id,createdAt:new Date("2020-01-01")}});
      const request=await db.partnerPaymentRequest.create({data:{partnerCompanyId:p.id,requestId:randomUUID(),amount:"100.00",currencyCode:"USD",methodCode:method.code,paymentDate:new Date(),reference:randomUUID(),receiptId:receipt.id,submittedByUserId:submitted.id,status:"PENDING_REVIEW"}});
      const {PartnerPaymentRequestService}=await import("./partner-payment-request.service.js");const service=new PartnerPaymentRequestService();
      await service.approve(request.id,actor.id);
      const {PartnerMoneyTransferService:TransferService}=await import("./partner-money-transfer.service.js");
      const transferView = new TransferService();
      const recorded = (await transferView.page(p.id, null, 25, { period: "ALL" })).items[0];
      assert.equal(recorded?.walletCredited, true);
      assert.equal(recorded?.methodName, method.name);
      assert.equal((await transferView.list(p.id))[0]?.methodName, method.name);
      assert.equal((await core.balance(db,p.id)).total,-20000n);assert.equal((await monthly.monthlyOverdue(db,p.id))[0]!.remainingUsd,"200.00");
      assert.equal(await db.ledgerEntry.count({where:{partnerCompanyId:p.id,type:"PARTNER_PAYMENT"}}),0);
      const transfer=await db.partnerMoneyTransfer.findUniqueOrThrow({where:{partnerCompanyId_requestId:{partnerCompanyId:p.id,requestId:request.id}}});
      const {PartnerMoneyTransferService}=await import("./partner-money-transfer.service.js");await new PartnerMoneyTransferService().reverse(transfer.id,actor.id,"Reverse the fictional imported payment");
      assert.equal((await monthly.monthlyOverdue(db,p.id))[0]!.remainingUsd,"300.00");
      assert.equal((await new TransferService().page(p.id,null,25,{period:"ALL"})).items[0]?.isReversed,true);
      const {financeCsv}=await import("./finance-export.js");assert.match(await financeCsv(p.id,{period:"ALL"}),/PAYMENT_REVERSED/);
    });
    await t.test("new bookings ignore legacy REQUIRED funding and a negative Wallet",async()=>{
      const p=await fixture(true);await charge(p.id,"50.00");await monthly.closePartnerFinanceMonth(p.id,"2099-11","USD",new Date("2099-12-01"));
      await db.partnerWalletPolicyVersion.create({data:{partnerCompanyId:p.id,mode:"REQUIRED",actorId:actor.id,reason:"Preserved historical policy"}});
      const booking=await db.booking.create({data:{partnerCompanyId:p.id,createdByUserId:actor.id,updatedByUserId:actor.id}});
      const {submitWalletFunding}=await import("../wallet/wallet-booking.js");await core.walletTransaction(p.id,tx=>submitWalletFunding(tx,booking.id,p.id,"100.00",actor.id,"WALLET"));
      assert.equal((await core.balance(db,p.id)).total,-5000n);assert.equal((await core.balance(db,p.id)).reserved,0n);assert.equal(await db.bookingWalletFunding.count({where:{bookingId:booking.id}}),0);
    });
    await t.test("worker converts older Finance once, releases uncaptured holds, and catches up next month",async()=>{
      const p=await fixture();await credit(p.id,"200.00");await charge(p.id,"500.00","2099-10");await charge(p.id,"30.00","2099-11");
      const booking=await db.booking.create({data:{partnerCompanyId:p.id,approvalStatus:"SUBMITTED",createdByUserId:actor.id,updatedByUserId:actor.id,walletFunding:{create:{partnerCompanyId:p.id,source:"WALLET",policy:{mode:"REQUIRED"}}}}});
      await core.walletTransaction(p.id,tx=>core.reserve(tx,p.id,"BOOKING",booking.id,5000n,actor.id,"Historical uncaptured hold"));
      const first=await monthly.runMonthlyFinance(new Date("2099-11-20"),p.id);assert.deepEqual(first.failures,[]);assert.equal(first.closed,1);
      assert.equal((await core.balance(db,p.id)).reserved,0n);assert.equal((await db.bookingWalletFunding.findUniqueOrThrow({where:{bookingId:booking.id}})).source,"ACCOUNT");
      assert.equal((await monthly.monthlyFinanceSummary(p.id,{},new Date("2099-11-20"))).current.amountUsd,"30.00");
      const retry=await monthly.runMonthlyFinance(new Date("2099-11-21"),p.id);assert.equal(retry.closed,0);assert.equal((await core.balance(db,p.id)).total,-30000n);
      await credit(p.id,"200.00");const next=await monthly.runMonthlyFinance(new Date("2099-12-01"),p.id);assert.deepEqual(next.failures,[]);assert.equal(next.closed,1);
      const summary=await monthly.monthlyFinanceSummary(p.id,{},new Date("2099-12-01"));assert.equal(summary.current.amountUsd,"0.00");assert.equal(summary.overdueUsd,"130.00");assert.equal(summary.overdue.length,2);
    });
    await t.test("worker does not duplicate an unexplained existing Wallet deficit",async()=>{
      const p=await fixture();await core.walletTransaction(p.id,tx=>core.operation(tx,{partnerId:p.id,action:"LEGACY_DEFICIT",requestId:randomUUID(),fields:[],actorId:actor.id,sourceType:"MONTHLY_TEST",sourceId:randomUUID(),reason:"Unattributed historical deficit fixture"},[{account:"WALLET",currency:"USD",amount:-5000n},{account:"OFFLINE_CLEARING",currency:"USD",amount:5000n}]));
      await charge(p.id,"50.00","2099-10");const result=await monthly.runMonthlyFinance(new Date("2099-11-20"),p.id);assert.equal(result.failures.length,1);assert.match(result.failures[0]!.error,/RECONCILIATION_REQUIRED/);assert.equal(await db.monthlyFinanceSettlement.count({where:{partnerCompanyId:p.id}}),0);assert.equal((await core.balance(db,p.id)).total,-5000n);
    });
    await t.test("missing FX rolls back and immutable monthly snapshots reject edits",async()=>{
      const p=await fixture();await db.settlementCurrency.upsert({where:{code:"ZZZ"},create:{code:"ZZZ",displayName:"Fictional FX",isEnabled:true},update:{}});await charge(p.id,"10.00","2099-11","ZZZ");
      await assert.rejects(monthly.closePartnerFinanceMonth(p.id,"2099-11","ZZZ",new Date("2099-12-01")),/MONTHLY_FX_REQUIRED/);assert.equal(await db.monthlyFinanceSettlement.count({where:{partnerCompanyId:p.id}}),0);
      const pending=await monthly.monthlyFinanceSummary(p.id,{},new Date("2099-12-01"));assert.equal(pending.pendingClose[0]?.currencyCode,"ZZZ");assert.equal(pending.pendingClose[0]?.amount,"10.00");
      const snapshot=await db.monthlyFinanceSettlement.findFirstOrThrow();await assert.rejects(db.monthlyFinanceSettlement.update({where:{id:snapshot.id},data:{amountUsd:"99.00"}}),/immutable|constraint/i);
    });
    await t.test("partner wallet warning status distinguishes warning-enabled positive vs negative vs disabled", async () => {
      const { auth } = await import("../../auth.js");
      const { createApp } = await import("../../app.js");
      const { closeNotificationStreams } = await import("../notifications/notification-stream.js");
      const password = "warning-status-test-password-123";
      const hash = await (await auth.$context).password.hash(password);
      const admin = await db.user.create({ data: { name: "Warning Admin", email: `warn-${randomUUID()}@example.invalid`, role: "PLATFORM_ADMIN", emailVerified: true, twoFactorEnabled: false } });
      await db.account.create({ data: { accountId: admin.id, userId: admin.id, providerId: "credential", password: hash } });
      const [warnNeg, warnPos, warnZero, noWarnPos, noWarnNeg] = await Promise.all([
        fixture(true), fixture(true), fixture(true), fixture(false), fixture(false),
      ]);
      await core.walletTransaction(warnNeg.id, tx => core.operation(tx, { partnerId: warnNeg.id, action: "WARN_NEG", requestId: randomUUID(), fields: [], actorId: admin.id, sourceType: "TEST", sourceId: randomUUID(), reason: "Negative warning fixture" }, [{ account: "WALLET", currency: "USD", amount: -1000n }, { account: "OFFLINE_CLEARING", currency: "USD", amount: 1000n }]));
      await credit(warnPos.id, "25.00");
      await credit(noWarnPos.id, "50.00");
      await core.walletTransaction(noWarnNeg.id, tx => core.operation(tx, { partnerId: noWarnNeg.id, action: "NOWARN_NEG", requestId: randomUUID(), fields: [], actorId: admin.id, sourceType: "TEST", sourceId: randomUUID(), reason: "Negative disabled warning fixture" }, [{ account: "WALLET", currency: "USD", amount: -1000n }, { account: "OFFLINE_CLEARING", currency: "USD", amount: 1000n }]));
      const server = createApp({ rateLimiter: (_req, _res, next) => next() }).listen(0, "127.0.0.1");
      await once(server, "listening");
      const addr = server.address();
      if (!addr || typeof addr === "string") throw new Error("No server address");
      const base = `http://127.0.0.1:${addr.port}`, origin = process.env["WEB_ORIGIN"] ?? "http://localhost:3000";
      try {
        const login = await fetch(`${base}/api/auth/sign-in/email`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ email: admin.email, password }) });
        assert.equal(login.status, 200);
        const cookie = login.headers.getSetCookie().map(v => v.split(";")[0]).join("; ");
        const res = await fetch(`${base}/api/platform/bookings/partner-wallet-warnings?ids=${[warnNeg.id, warnPos.id, warnZero.id, noWarnPos.id, noWarnNeg.id].join(",")}`, { headers: { cookie } });
        assert.equal(res.status, 200);
        const payload = await res.json() as { data: { partnerId: string; warningEnabled: boolean; warningActive: boolean; positiveActive: boolean }[] };
        const byId = new Map(payload.data.map(r => [r.partnerId, r]));
        assert.deepEqual(byId.get(warnNeg.id), { partnerId: warnNeg.id, warningEnabled: true, warningActive: true, positiveActive: false });
        assert.deepEqual(byId.get(warnPos.id), { partnerId: warnPos.id, warningEnabled: true, warningActive: false, positiveActive: true });
        assert.deepEqual(byId.get(warnZero.id), { partnerId: warnZero.id, warningEnabled: true, warningActive: false, positiveActive: false });
        assert.deepEqual(byId.get(noWarnPos.id), { partnerId: noWarnPos.id, warningEnabled: false, warningActive: false, positiveActive: false });
        assert.deepEqual(byId.get(noWarnNeg.id), { partnerId: noWarnNeg.id, warningEnabled: false, warningActive: false, positiveActive: false });
      } finally {
        await closeNotificationStreams();
        server.closeAllConnections();
        await new Promise<void>(resolve => server.close(() => resolve()));
      }
    });
  } finally { await db.$disconnect(); }
});
