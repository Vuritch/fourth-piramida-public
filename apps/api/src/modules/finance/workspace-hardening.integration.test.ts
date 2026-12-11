import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const url = process.env["TEST_DATABASE_URL"];
const isolated = url && /^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema") ?? "");
test("Finance workspace controls, statement context and independent case recovery", { skip: !isolated }, async t => {
  if (!url) throw new Error("An owned disposable schema is required.");
  process.env["DATABASE_URL"] = url;
  const { database: db } = await import("../../database.js");
  const { PartnerMoneyTransferService } = await import("./partner-money-transfer.service.js");
  const { PartnerStatementService } = await import("./partner-statement.service.js");
  const { DisputeService } = await import("./dispute.service.js");
  const { disputeTarget, disputeTargetOptions } = await import("./dispute-targets.js");
  const { bankPaymentEvidencePage } = await import("./bank-payment-evidence.js");
  const { financeOverview } = await import("./finance-overview.js");
  const { WalletFundingService, WalletProofService } = await import("../wallet/wallet-funding.js");
  const { BusinessMessageService } = await import("./business-message.service.js");
  const storage = { async put() {}, async get() { return Buffer.from("%PDF-1.7\nfixture"); }, async remove() {} };
  const transfers = new PartnerMoneyTransferService(), statements = new PartnerStatementService();
  const disputes = new DisputeService(storage), funding = new WalletFundingService();
  try {
  const admin = await db.user.create({ data: { name: "Hardening Admin", email: `${randomUUID()}@example.invalid`, role: "PLATFORM_ADMIN", emailVerified: true } });
  const company = async () => db.partnerCompany.create({ data: { legalName: `Hardening ${randomUUID()}`, status: "ACTIVE" } });
  const method = await db.paymentMethod.create({ data: { code: `TEST_${randomUUID().replaceAll("-","").toUpperCase()}`, name: "Verified bank payment", createdByUserId: admin.id, forPartnerPayment: true, forPartnerPayout: true, requiresReference: true, isActive: true } });
  const post = (partnerCompanyId: string, amount: string, bookingId: string | null = null, postedAt = new Date()) => db.ledgerEntry.create({ data: {
    partnerCompanyId, bookingId, signedAmount: amount, currencyCode: "USD", type: "MANUAL_ADJUSTMENT", postedAt,
    sourceEntityType: "HARDENING_TEST", sourceEntityId: randomUUID(), createdByUserId: admin.id, origin: "PLATFORM_ADMIN", idempotencyKey: randomUUID() } });
  const payment = (partnerCompanyId: string, reference: string, amount = "100.00", extra = {}) => transfers.record({ partnerCompanyId, requestId: randomUUID(), bookingId: null,
    kind: "PAYMENT", amount, currencyCode: "USD", occurredAt: new Date(), reference, methodCode: method.code, note: null, actorId: admin.id, ...extra });
    await t.test("Finance debt is reported independently from Wallet records and by currency", async () => {
      const c = await company(); await post(c.id,"100.00");
      assert.equal(await db.partnerWallet.count({ where: { partnerCompanyId: c.id } }),0);
      const overview = await financeOverview();
      assert.equal(overview.debtors.find(d=>d.partnerId===c.id)?.balances[0]?.signedBalance,"100.00");
      assert.ok(overview.currencies.some(c=>c.currencyCode==="USD" && Number(c.receivable)>=100));
    });
    await t.test("direct payouts require the withdrawal workflow before and after Wallet initialization", async () => {
      const c = await company(); await post(c.id,"-100.00");
      const payout = () => transfers.record({ partnerCompanyId:c.id,requestId:randomUUID(),bookingId:null,kind:"PAYOUT",amount:"20.00",currencyCode:"USD",occurredAt:new Date(),reference:"OUT",methodCode:method.code,note:null,actorId:admin.id });
      await assert.rejects(payout,/Wallet withdrawal workflow/);
      await db.partnerWallet.create({data:{partnerCompanyId:c.id}});
      await assert.rejects(payout,/Wallet withdrawal workflow/);
      assert.equal(await db.partnerMoneyTransfer.count({where:{partnerCompanyId:c.id}}),0);
      const credit=(await transfers.balances(c.id))[0]!;assert.equal(credit.eligibleCredit,"0.00");assert.equal(credit.unavailableNetCredit,"100.00");assert.ok(credit.availabilityReasons.includes("Review verification and posting status for this credit."));
    });
    await t.test("payment evidence prevents Finance-to-Wallet and Wallet-to-Finance duplicate benefits", async () => {
      const a=await company(),b=await company(),ref=randomUUID(),otherRef=randomUUID(); await post(a.id,"100.00");await post(b.id,"100.00");
      const input = (reference:string) => ({requestId:randomUUID(),type:"CREDIT" as const,amount:"100.00",currency:"USD",reference,reason:"Verified fictional bank payment",proofConfirmed:true});
      await payment(a.id,ref);
      await assert.rejects(funding.adminAdjustment(a.id,admin.id,input(ref)),/matching|already|evidence/i);
      const sharedRequestId=randomUUID();
      const credited=await funding.adminAdjustment(b.id,admin.id,{...input(otherRef),requestId:sharedRequestId});
      const another=await company();
      const otherCredit=await funding.adminAdjustment(another.id,admin.id,{...input(randomUUID()),requestId:sharedRequestId});
      const directAllocations=await db.bankPaymentAllocation.findMany({where:{sourceType:"WALLET_DIRECT",sourceId:{in:[credited.id,otherCredit.id]}},include:{evidence:true}});
      assert.equal(directAllocations.length,2);
      assert.deepEqual(new Set(directAllocations.map(a=>a.evidence.partnerCompanyId)),new Set([b.id,another.id]));
      await assert.rejects(payment(b.id,otherRef),/Matching payment evidence/);
      assert.equal((await transfers.balances(b.id))[0]?.signedBalance,"100.00");
    });
    await t.test("one verified receipt can fund a recorded payment and Wallet deposit, with an enforced cap", async () => {
      const c=await company(),ref=randomUUID();await post(c.id,"100.00");
      await payment(c.id,ref,"60.00",{bankReceivedAmount:"100.00"});
      const evidence=await db.bankPaymentEvidence.findFirstOrThrow({where:{partnerCompanyId:c.id}});
      const receiving=await funding.saveMethod(c.id,admin.id,{name:"Hardening bank",kind:"BANK_TRANSFER",currencies:["USD"],details:{account:"Fictional account"},status:"PUBLISHED",reason:"Publish fictional receiving instructions"});
      const revision=await db.walletPaymentMethodRevision.findFirstOrThrow({where:{methodId:receiving.id}});
      const proof=await new WalletProofService(storage).upload(c.id,admin.id,"WALLET_TOP_UP","proof.pdf","application/pdf",Buffer.from("%PDF-1.7\n"+randomUUID()));
      const deposit=await funding.topUp(c.id,admin.id,{requestId:randomUUID(),methodRevisionId:revision.id,receiptId:proof.id,amount:"40.00",currency:"USD",reference:ref});
      const calculation={expectedVersion:deposit.version,gross:"40.00",fee:"0.00",zeroFeesConfirmed:true,reason:"Allocate remainder of verified bank receipt",paymentEvidenceId:evidence.id};
      const preview=await funding.previewTopUp(c.id,admin.id,deposit.id,calculation);
      await funding.decideTopUp(c.id,admin.id,deposit.id,{...calculation,requestId:randomUUID(),decision:"APPROVE",quoteId:preview.id});
      const allocations=await db.bankPaymentAllocation.aggregate({where:{evidenceId:evidence.id},_sum:{amount:true}});
      assert.equal(allocations._sum.amount?.toFixed(2),"100.00");
      await assert.rejects(payment(c.id,ref,"10.00",{paymentEvidenceId:evidence.id}),/insufficient unallocated/);
      assert.equal((await transfers.balances(c.id))[0]?.signedBalance,"100.00");
      assert.equal((await db.financialPosting.aggregate({where:{account:"WALLET",operation:{partnerCompanyId:c.id}},_sum:{signedAmount:true}}))._sum.signedAmount?.toFixed(2),"100.00");
      assert.equal((await db.walletTopUpRequest.findUniqueOrThrow({where:{id:deposit.id}})).creditedUsd?.toFixed(2),"40.00");
    });
    await t.test("Finance reversals release the original receipt allocation without a second bank receipt", async () => {
      const c=await company(),ref=randomUUID();await post(c.id,"100.00");const recorded=await payment(c.id,ref);
      const evidence=await db.bankPaymentEvidence.findFirstOrThrow({where:{partnerCompanyId:c.id}});
      await transfers.reverse(recorded.id,admin.id,"Reverse the payment recorded with an incorrect reference");
      assert.equal((await db.bankPaymentAllocation.aggregate({where:{evidenceId:evidence.id},_sum:{amount:true}}))._sum.amount?.toFixed(2),"0.00");
      await payment(c.id,ref+"-corrected","100.00",{paymentEvidenceId:evidence.id});
      assert.equal(await db.bankPaymentEvidence.count({where:{partnerCompanyId:c.id}}),1);
      assert.equal((await transfers.balances(c.id))[0]?.signedBalance,"100.00");
      assert.equal((await db.financialPosting.aggregate({where:{account:"WALLET",operation:{partnerCompanyId:c.id}},_sum:{signedAmount:true}}))._sum.signedAmount?.toFixed(2),"100.00");
    });
    await t.test("future statements freeze booking context and never turn estimates into collections", async () => {
      const c=await company();const today=new Date(new Date().toISOString().slice(0,10)+"T00:00:00Z"),start=new Date(today.getTime()-86400000);
      const b=await db.booking.create({data:{partnerCompanyId:c.id,approvalStatus:"CONFIRMED",createdByUserId:admin.id,updatedByUserId:admin.id,leadGuestName:"Original guest",adultCount:2,expectedFpCollectionAmount:"80.00"}});
      await post(c.id,"100.00",b.id,new Date(start.getTime()+3600000));await post(c.id,"-20.00",b.id,new Date(start.getTime()+7200000));
      const statement=await statements.prepare({partnerCompanyId:c.id,currencyCode:"USD",periodStart:start,periodEnd:today,actorId:admin.id});
      await statements.transition(statement.id,null,"ISSUE",admin.id,null);
      await db.booking.update({where:{id:b.id},data:{adultCount:4,leadGuestName:"Changed guest"}});
      const detail=await statements.detail(statement.id,c.id);
      assert.equal(detail.contextMode,"FROZEN_AT_PREPARATION");assert.equal(detail.lines[0]?.booking?.adultCount,2);
      assert.equal(detail.lines[0]?.booking?.actualCollectionAmount,"0.00");assert.equal(detail.lines[0]?.booking?.leadGuestName,"Original guest");
      assert.equal((await disputeTargetOptions("STATEMENT",c.id,start.toISOString().slice(0,10)))[0]?.id,statement.id);
      const line=detail.lines[0]!; const context=await disputeTarget("STATEMENT_LINE",line.id);assert.ok(context?.path.includes("statementId="+statement.id));
      const reviewer=await db.user.create({data:{name:"Statement Partner",email:`${randomUUID()}@example.invalid`,role:"PARTNER_ADMIN",partnerCompanyId:c.id,emailVerified:true}});
      await statements.transition(statement.id,c.id,"ACCEPT",reviewer.id,null);
      assert.equal((await transfers.balances(c.id))[0]?.signedBalance,"80.00");
    });
    await t.test("case events notify once, honor muted owners and notify eligible staff independently", async () => {
      const c=await company();const owner=await db.user.create({data:{name:"Muted Partner",email:`${randomUUID()}@example.invalid`,role:"PARTNER_ADMIN",partnerCompanyId:c.id,emailVerified:true}});
      await db.notificationPreference.create({data:{userId:owner.id,category:"DISPUTE",enabled:false}});
      const role=await db.accessRole.create({data:{name:"Case reviewer",workspace:"PARTNER",partnerCompanyId:c.id,bookingScope:"ALL",permissions:["disputes.view","disputes.edit"]}});
      const staff=await db.user.create({data:{name:"Opted-in staff",email:`${randomUUID()}@example.invalid`,role:"PARTNER_STAFF",partnerCompanyId:c.id,emailVerified:true,accessRoleId:role.id}});
      const b=await db.booking.create({data:{partnerCompanyId:c.id,approvalStatus:"CONFIRMED",createdByUserId:owner.id,updatedByUserId:owner.id}});
      const requestId=randomUUID();const input={targetType:"BOOKING" as const,targetId:b.id,subject:"Investigate collection",reason:"Please check the recorded payment evidence",actorId:owner.id,scopePartnerCompanyId:c.id,requestId};
      const opened=await disputes.open(input);assert.equal((await disputes.open(input)).id,opened.id);
      const event=await db.disputeEvent.findFirstOrThrow({where:{disputeId:opened.id,action:"OPEN"}});
      assert.equal(await db.notification.count({where:{recipientUserId:admin.id,sourceEntityType:"DISPUTE_EVENT",sourceEntityId:event.id}}),1);
      await disputes.transition(opened.id,null,"REQUEST_PARTNER",admin.id,"Please provide supporting payment evidence");
      await disputes.transition(opened.id,c.id,"RESPOND",owner.id,"The supporting receipt has been provided");
      await disputes.transition(opened.id,null,"RESOLVE",admin.id,"The evidence confirms the recorded payment");
      const events=await db.disputeEvent.findMany({where:{disputeId:opened.id,action:{in:["REQUEST_PARTNER","RESOLVE"]}},select:{id:true}});
      assert.equal(await db.notification.count({where:{recipientUserId:owner.id,sourceEntityId:{in:events.map(e=>e.id)}}}),0);
      const notices=await db.notification.findMany({where:{recipientUserId:staff.id,sourceEntityId:{in:events.map(e=>e.id)}}});assert.equal(notices.length,2);assert.ok(notices.every(n=>n.deepLink.includes("?id="+opened.id)));
      await disputes.transition(opened.id,null,"REOPEN",admin.id,"Reopen after receiving new supporting evidence");
      const assignment={assignedToUserId:admin.id,requestId:randomUUID()};
      await disputes.transition(opened.id,null,"ASSIGN",admin.id,"Assign investigation to the responsible Admin",assignment);
      await disputes.transition(opened.id,null,"ASSIGN",admin.id,"Assign investigation to the responsible Admin",assignment);
      assert.equal(await db.disputeEvent.count({where:{disputeId:opened.id,action:"ASSIGN"}}),1);
      await assert.rejects(disputes.transition(opened.id,null,"ASSIGN",admin.id,"A different explanation for the same operation",assignment),/another case action/);
      const correction=await post(c.id,"-20.00");await disputes.transition(opened.id,null,"LINK_CORRECTION",admin.id,"Link approved accounting correction to this case",{correctionLedgerEntryId:correction.id});
      const detail=await disputes.detail(opened.id,c.id);assert.equal(detail.assignedToUserId,admin.id);assert.equal(detail.correctionLedgerEntryId,correction.id);
      const upload={disputeId:opened.id,scopePartnerCompanyId:c.id,visibility:"SHARED" as const,fileName:"evidence.pdf",bytes:Buffer.from("%PDF-1.7\nimmutable proof"),declaredMimeType:"application/pdf",actorId:owner.id,uploadRequestId:randomUUID()};
      const first=await disputes.uploadAttachment(upload);assert.equal((await disputes.uploadAttachment(upload)).id,first.id);
      await assert.rejects(disputes.uploadAttachment({...upload,bytes:Buffer.from("%PDF-1.7\ndifferent proof")}),/different evidence/);
      assert.equal(await db.disputeAttachment.count({where:{disputeId:opened.id}}),1);
      assert.equal((await disputeTargetOptions("BOOKING",c.id,b.id))[0]?.id,b.id);
      const outsider=await company();await assert.rejects(disputes.open({...input,requestId:randomUUID(),scopePartnerCompanyId:outsider.id}),/not found/);
    });
    await t.test("older bank receipts remain searchable with filtered counts and a separate selected identity", async()=>{
      const c=await company(),other=await company();
      await db.bankPaymentEvidence.createMany({data:Array.from({length:55},(_,i)=>({partnerCompanyId:c.id,reference:i===0?"older-target":"newer-"+i,referenceKey:i===0?"older-target":"newer-"+i,currencyCode:"USD",receivedAmount:"100.00",verifiedByUserId:admin.id,createdAt:new Date(Date.UTC(2024,0,1+i))}))});
      const newest=await db.bankPaymentEvidence.findFirstOrThrow({where:{partnerCompanyId:c.id},orderBy:{createdAt:"desc"}});
      const page=await bankPaymentEvidencePage(c.id,{search:"older-target",limit:1,selectedId:newest.id});
      assert.equal(page.total,1);assert.equal(page.items[0]?.reference,"older-target");assert.equal(page.selected?.id,newest.id);assert.equal(page.items.length,1);
      assert.equal((await bankPaymentEvidencePage(other.id,{search:"",limit:1,selectedId:newest.id})).selected,null);
    });
    await t.test("message retries return the original row and focused history enforces visibility", async () => {
      const c=await company();const b=await db.booking.create({data:{partnerCompanyId:c.id,approvalStatus:"CONFIRMED",createdByUserId:admin.id,updatedByUserId:admin.id}});
      const service=new BusinessMessageService(),target={bookingId:b.id,statementId:null,disputeId:null},requestId=randomUUID();
      const first=await service.create(target,null,"SHARED","Original message",admin.id,requestId);
      assert.equal((await service.create(target,null,"SHARED","Original message",admin.id,requestId)).id,first.id);
      await assert.rejects(service.create(target,null,"SHARED","Changed message",admin.id,requestId),/another message/);
      await db.businessMessage.createMany({data:Array.from({length:110},(_,i)=>({bookingId:b.id,visibility:"SHARED" as const,body:`Later ${i}`,createdByUserId:admin.id}))});
      const focused=await service.page(target,c.id,null,50,first.id);assert.ok(focused.items.some(m=>m.id===first.id));
      const internal=await service.create(target,null,"INTERNAL","Internal evidence",admin.id);
      await assert.rejects(service.page(target,c.id,null,50,internal.id),/not found/);
    });
  } finally { await db.$disconnect(); }
});
