import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env["TEST_DATABASE_URL"];
test("Wallet audit regressions: cross-path credits, protected data, search and real reminders", { skip: !url || !/^fp_test_/.test(new URL(url).searchParams.get("schema") ?? "") }, async t => {
  process.env["DATABASE_URL"] = url!;
  const { database: db } = await import("../../database.js");
  const core = await import("./wallet-core.js");
  const { WalletFundingService, WalletProofService } = await import("./wallet-funding.js");
  const { WalletDestinationService, WalletPayoutService } = await import("./wallet-payout.js");
  const { walletConfiguration, walletPage, walletPartners, walletFinanceEntries } = await import("./wallet-read.js");
  const { inspectWalletIntegrity } = await import("./wallet-integrity.js");
  const { queueWalletDebtReminder } = await import("./wallet-reminder.js");
  const { repairWalletRecord } = await import("./wallet-record-repair.js");
  const funding = new WalletFundingService();
  const actor = await db.user.create({ data: { name: "Audit fictional Admin", email: `audit-${randomUUID()}@example.invalid`, role: "PLATFORM_ADMIN", emailVerified: true } });
  await db.settlementCurrency.upsert({ where: { code: "USD" }, update: { isEnabled: true }, create: { code: "USD", displayName: "US Dollar", isEnabled: true } });
  const partner = await db.partnerCompany.create({ data: { legalName: `Audit fictional agency ${randomUUID()}`, status: "ACTIVE" } });
  const user = await db.user.create({ data: { name: "Audit fictional Partner", email: `audit-${randomUUID()}@example.invalid`, role: "PARTNER_ADMIN", emailVerified: true, partnerCompanyId: partner.id } });
  const proofService = new WalletProofService({ async put() {}, async get() { return Buffer.from("%PDF-fictional"); }, async remove() {} });
  const proof = (bytes = `%PDF-${randomUUID()}`) => proofService.upload(partner.id, actor.id, "WALLET_TOP_UP", "fictional.pdf", "application/pdf", Buffer.from(bytes));
  const method = await funding.saveMethod("global", actor.id, { name: "Audit fictional bank", kind: "BANK_TRANSFER", currencies: ["USD"], details: { Account: "Fictional account only" }, status: "PUBLISHED", reason: "Publish fictional audit method" });
  const revision = await db.walletPaymentMethodRevision.findFirstOrThrow({ where: { methodId: method.id } });
  const submit = async (reference: string, receiptId = "") => funding.topUp(partner.id, actor.id, { requestId: randomUUID(), methodRevisionId: revision.id, receiptId: receiptId || (await proof()).id, amount: "100", currency: "USD", reference });
  const credit = (reference: string, receiptId?: string) => funding.adminAdjustment(partner.id, actor.id, { requestId: randomUUID(), type: "CREDIT", amount: "100", currency: "USD", reference, proofConfirmed: true, reason: "Verified fictional payment evidence", ...(receiptId ? { receiptId } : {}) });
  try {
    await t.test("manual credit then normalized-reference deposit requires duplicate review; reverse order is blocked", async () => {
      const ref = `AUDIT-${randomUUID()}`;
      await credit(ref);
      const row = await submit(ref.toLowerCase().replaceAll("-", "- "));
      assert.ok((await funding.duplicateWarnings(db, row.id)).some(r => r.status === "DIRECT_CREDIT"));
      await assert.rejects(funding.previewTopUp(partner.id, actor.id, row.id, { expectedVersion: 0, gross: "100", fee: "0", zeroFeesConfirmed: true, reason: "Review fictional duplicate reference" }), (e: Error & { code?: string }) => e.code === "DUPLICATE_EVIDENCE");
      assert.equal((await core.balance(db,partner.id)).total,10000n);
      const ref2 = `AUDIT-${randomUUID()}`;
      await submit(ref2);
      await assert.rejects(credit(ref2), (e: Error & { code?: string }) => e.code === "DUPLICATE_EVIDENCE");
      assert.equal((await core.balance(db,partner.id)).total,10000n);
    });
    await t.test("receipt fingerprints connect direct credits to different-reference deposits", async () => {
      const bytes=`%PDF-fictional-${randomUUID()}`;
      await credit(randomUUID(),(await proof(bytes)).id);
      const row=await submit(randomUUID(),(await proof(bytes)).id);
      assert.ok((await funding.duplicateWarnings(db,row.id)).some(r=>r.status==="DIRECT_CREDIT"));
      const unsupported = { requestId:randomUUID(),type:"CREDIT" as const,amount:"1",currency:"EUR",reference:randomUUID(),proofConfirmed:true,reason:"Reject foreign direct adjustment" };
      await assert.rejects(funding.adminAdjustment(partner.id,actor.id,unsupported), (e: Error & { code?: string })=>e.code==="INVALID_CURRENCY");
    });
    await t.test("damaged bank encryption fails closed without invented bank details or a success event", async () => {
      const d=await db.walletDestination.create({data:{partnerCompanyId:partner.id,label:"Fictional damaged account",version:1}});
      const r=await db.walletDestinationRevision.create({data:{destinationId:d.id,version:1,maskedLabel:"Fictional bank 9999",currencies:["USD"],encryptedDetails:"v1:corrupted-audit-fixture",status:"VERIFIED",verifiedById:actor.id,verifiedAt:new Date(),verificationNote:"Reproduce a damaged legacy verified destination"}});
      await assert.rejects(new WalletDestinationService().reveal(partner.id,actor.id,r.id,"Inspect fictional damaged encryption"),(e:Error & {code?:string})=>e.code==="BANK_DETAILS_UNAVAILABLE");
      await assert.rejects(new WalletDestinationService().review(partner.id,actor.id,r.id,"VERIFY","Inspect fictional damaged encryption"),(e:Error & {code?:string})=>e.code==="BANK_DETAILS_UNAVAILABLE");
      const configuration=await walletConfiguration(partner.id,true);
      const masked=configuration.destinations.find((row:{id:string})=>row.id===d.id).revisions[0];
      assert.equal(masked.detailsReadable,false);assert.equal("encryptedDetails" in masked,false);
      const payout=new WalletPayoutService();
      const route=await payout.route("global",actor.id,{name:"Fictional damaged-bank guard",isActive:true,sourceCurrency:"USD",payoutCurrency:"USD",fixedFee:"0",percentFee:"0",zeroFeesConfirmed:true,reason:"Guard payout against damaged banking details"});
      await assert.rejects(payout.preview(partner.id,{fundingSource:"WALLET",amount:"10",sourceCurrency:"USD",routeId:route.id,destinationRevisionId:r.id}),(e:Error & {code?:string})=>e.code==="BANK_DETAILS_UNAVAILABLE");
      assert.equal(await db.walletEvent.count({where:{sourceId:d.id,action:"BANK_DETAILS_REVEALED"}}),0);
    });
    await t.test("global configuration supplies currencies without a selected Partner", async()=>{
      const c=await walletConfiguration(null,true);
      assert.ok(c.currencies.some((r:{code:string})=>r.code==="USD"));
      assert.equal(c.destinations.length,0);
    });
    await t.test("Partner search and status pagination reach more than one hundred matches", async()=>{
      const prefix=`Audit-page-${randomUUID()}`;
      await db.partnerCompany.createMany({data:Array.from({length:106},(_,i)=>({legalName:`${prefix}-${String(i).padStart(3,"0")}`,displayName:`${prefix}-${String(i).padStart(3,"0")}`,status:i===105?"SUSPENDED" as const:"ACTIVE" as const}))});
      const first=await walletPartners(prefix,null,"ACTIVE");
      assert.equal(first.total,105); assert.equal(first.items.length,100); assert.ok(first.nextCursor);
      const second=await walletPartners(prefix,first.nextCursor,"ACTIVE");
      assert.equal(second.items.length,5); assert.equal(second.nextCursor,null);
      assert.equal(new Set([...first.items,...second.items].map(r=>r.id)).size,105);
      assert.equal((await walletPartners(prefix,null,"SUSPENDED")).total,1);
    });
    await t.test("history search reaches older movements, escapes wildcards, scopes tenants, and exposes adjustment proof",async()=>{
      const receipt=await proof(); const marker=`needle-${randomUUID()}-%_`;
      const op=await credit(marker,receipt.id);
      for(let i=0;i<28;i++)await credit(`unrelated-${randomUUID()}`);
      const page=await walletPage(partner.id,"transactions",null,null,25,marker);
      assert.equal(page.total,1); assert.equal(page.items[0].id,op.id); assert.equal(page.items[0].receiptId,receipt.id);
      assert.equal(page.items[0].details.beforeAvailableUsd,"200.00");
      const other=await db.partnerCompany.create({data:{legalName:"Other fictional audit agency",status:"ACTIVE"}});
      assert.equal((await walletPage(other.id,"transactions",null,null,25,marker)).total,0);
      const entry=await db.ledgerEntry.create({data:{partnerCompanyId:partner.id,currencyCode:"USD",signedAmount:"-7.00",type:"MANUAL_ADJUSTMENT",sourceEntityType:"AUDIT",sourceEntityId:randomUUID(),origin:"PLATFORM_ADMIN",createdByUserId:actor.id,memo:marker,idempotencyKey:randomUUID()}});
      assert.equal((await walletFinanceEntries(partner.id,"credit",marker,null)).items[0].id,entry.id);
      assert.equal((await walletFinanceEntries(other.id,"credit",marker,null)).items.length,0);
    });
    await t.test("unified movement search paginates matching rows and rejects missing or foreign cursors", async () => {
      const marker = `unified-${randomUUID()}-%_`;
      const firstCredit = await credit(`${marker}-one`);
      const secondCredit = await credit(`${marker}-two`);
      const first = await walletPage(partner.id, "all", null, null, 1, marker);
      assert.equal(first.total, 2); assert.equal(first.items.length, 1); assert.ok(first.nextCursor);
      const second = await walletPage(partner.id, "all", first.nextCursor, null, 1, marker);
      assert.equal(second.total, 2); assert.equal(second.items.length, 1); assert.equal(second.nextCursor, null);
      assert.deepEqual(new Set([...first.items, ...second.items].map(r => r.id)), new Set([firstCredit.id, secondCredit.id]));
      await assert.rejects(walletPage(partner.id, "all", randomUUID(), null, 1, marker), (e: Error & { code?: string }) => e.code === "INVALID_CURSOR");
      const other = await db.partnerCompany.create({ data: { legalName: "Other unified-search tenant", status: "ACTIVE" } });
      assert.equal((await walletPage(other.id, "all", null, null, 1, marker)).total, 0);
      await assert.rejects(walletPage(other.id, "all", first.nextCursor, null, 1), (e: Error & { code?: string }) => e.code === "INVALID_CURSOR");
    });
    await t.test("negative Wallet without holds is accepted by diagnostics; reminders create real, idempotent notifications",async()=>{
      const debtor=await db.partnerCompany.create({data:{legalName:"Audit fictional debtor",status:"ACTIVE"}});
      const recipient=await db.user.create({data:{name:"Audit fictional debtor admin",email:`audit-${randomUUID()}@example.invalid`,role:"PARTNER_ADMIN",emailVerified:true,partnerCompanyId:debtor.id}});
      await core.walletTransaction(debtor.id,tx=>core.operation(tx,{partnerId:debtor.id,action:"AUDIT_LEGACY_DEBT",requestId:randomUUID(),fields:[],actorId:actor.id,sourceType:"AUDIT",sourceId:debtor.id,reason:"Fictional legacy negative Wallet balance"},[{account:"WALLET",currency:"USD",amount:-1000n},{account:"FINANCE_CLEARING",currency:"USD",amount:1000n}]));
      assert.ok(!(await inspectWalletIntegrity()).findings.some(f=>f.kind==="WALLET_OVER_RESERVED"&&f.id===debtor.id));
      const requestId=randomUUID(),note="Fictional administrator requested debt reminder";
      await queueWalletDebtReminder(debtor.id,actor.id,requestId,note);
      const before=await db.notification.count({where:{recipientUserId:recipient.id}});
      assert.ok(before>0);
      await queueWalletDebtReminder(debtor.id,actor.id,requestId,note);
      assert.equal(await db.notification.count({where:{recipientUserId:recipient.id}}),before);
      await assert.rejects(queueWalletDebtReminder(partner.id,actor.id,randomUUID(),note),(e:Error &{code?:string})=>e.code==="NO_OUTSTANDING_BALANCE");
    });
    await t.test("legacy link and unsupported funding repairs preserve cash and immutable journal history",async()=>{
      const receipt=await proof();
      await core.walletTransaction(partner.id,async tx=>{
        await tx.financeReceipt.update({where:{id:receipt.id},data:{claimedAt:new Date()}});
        const op=await core.operation(tx,{partnerId:partner.id,action:"TOP_UP_APPROVED",requestId:randomUUID(),fields:[],actorId:actor.id,sourceType:"WALLET_TOPUP",sourceId:partner.id,reason:"Reproduce fictional legacy source link"},[{account:"WALLET",currency:"USD",amount:100n},{account:"OFFLINE_CLEARING",currency:"USD",amount:-100n}]);
        await tx.walletTopUpRequest.create({data:{partnerCompanyId:partner.id,requestId:randomUUID(),requestHash:randomUUID(),methodRevisionId:revision.id,receiptId:receipt.id,amount:"1.00",currencyCode:"USD",reference:randomUUID(),referenceKey:randomUUID(),submittedById:actor.id,status:"APPROVED",creditedUsd:"1.00",decisionOperationId:op.id,review:{gross:"1.00"}}});
      });
      const row=await db.walletTopUpRequest.findUniqueOrThrow({where:{receiptId:receipt.id}});
      const cash=await core.balance(db,partner.id),operationBefore=await db.financialOperation.findUniqueOrThrow({where:{id:row.decisionOperationId!}});
      assert.ok((await inspectWalletIntegrity()).findings.some(f=>f.id===row.id&&f.kind==="TOP_UP_OPERATION_MISMATCH"));
      assert.equal((await repairWalletRecord("TOP_UP_OPERATION_MISMATCH",row.id,partner.id,actor.id,"Verify fictional historical link against existing journal")).changed,true);
      assert.equal((await repairWalletRecord("TOP_UP_OPERATION_MISMATCH",row.id,partner.id,actor.id,"Verify fictional historical link against existing journal")).changed,false);
      assert.ok(!(await inspectWalletIntegrity()).findings.some(f=>f.id===row.id&&f.kind==="TOP_UP_OPERATION_MISMATCH"));
      assert.deepEqual(await db.financialOperation.findUniqueOrThrow({where:{id:row.decisionOperationId!}}),operationBefore);
      const category=await db.productCategory.create({data:{code:`AUD_${randomUUID().slice(0,8).toUpperCase()}`,name:"Fictional audit category"}});
      const product=await db.product.create({data:{code:`AUD_${randomUUID().slice(0,8).toUpperCase()}`,name:"Fictional audit tour",categoryId:category.id,serviceLocation:"Cairo",durationMinutes:60,status:"PUBLISHED",bookingUnit:"PER_PERSON",guideLanguageMode:"NONE"}});
      const booking=await db.booking.create({data:{partnerCompanyId:partner.id,productId:product.id,serviceDate:new Date("2099-01-01"),adultCount:1,leadGuestName:"Fictional audit guest",createdByUserId:user.id,updatedByUserId:user.id,walletFunding:{create:{partnerCompanyId:partner.id,source:"WALLET",capturedUsd:"320.00",appliedUsd:"320.00",appliedSettlementAmount:"320.00",policy:{mode:"OPTIONAL"}}}}});
      await repairWalletRecord("BOOKING_SETTLEMENT_MISMATCH",booking.id,partner.id,actor.id,"Remove unsupported fictional projection and require evidence review");
      const f=await db.bookingWalletFunding.findUniqueOrThrow({where:{bookingId:booking.id}});
      assert.equal(f.capturedUsd.toFixed(2),"0.00");assert.equal(f.appliedSettlementAmount.toFixed(2),"0.00");
      assert.equal((await db.bookingFinancialReview.findUniqueOrThrow({where:{bookingId:booking.id}})).status,"PENDING");
      assert.equal((await core.balance(db,partner.id)).total,cash.total);
      assert.equal(await db.ledgerEntry.count({where:{bookingId:booking.id}}),0);
    });
  } finally { await db.$disconnect(); }
});
