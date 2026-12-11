import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";

test("audited status corrections, guest restoration and partner request deadlines",async t=>{
 const url=process.env["TEST_DATABASE_URL"];if(!url||!/^fp_test_/.test(new URL(url).searchParams.get("schema")??""))throw new Error("An isolated database is required.");process.env["DATABASE_URL"]=url;
 const {database:db}=await import("../../database.js");const {BookingStatusCorrectionService}=await import("./booking-status-correction.service.js");
 const {BookingExceptionService}=await import("./booking-exception-workflow.service.js");
 const tag=randomUUID(), now=new Date(), future=new Date(now.getTime()+7*86400000),date=new Date(future.toISOString().slice(0,10));
 const company=await db.partnerCompany.create({data:{legalName:`Restoration ${tag}`,status:"ACTIVE"}});
 const admin=await db.user.create({data:{name:"Owner",email:`restore-admin-${tag}@example.invalid`,role:"PLATFORM_ADMIN"}});
 const partner=await db.user.create({data:{name:"Partner",email:`restore-partner-${tag}@example.invalid`,role:"PARTNER_ADMIN",partnerCompanyId:company.id}});
 const category=await db.productCategory.create({data:{code:`RESTORE_${tag.replaceAll("-", "").toUpperCase()}`,name:"Restoration"}});
 const product=await db.product.create({data:{code:`RESTORE_${tag.replaceAll("-", "").toUpperCase()}`,name:"Restoration tour",categoryId:category.id,status:"PUBLISHED",bookingUnit:"PER_PERSON",serviceLocation:"Cairo",durationMinutes:120,guideLanguageMode:"NONE",operatingSeasons:{create:{startDate:new Date("2020-01-01"),endDate:new Date("2099-12-31"),weekdays:[0,1,2,3,4,5,6]}},availabilityPolicy:{create:{serviceMode:"DATE_ONLY",timeZone:"Africa/Cairo",localStartTime:"09:00",capacityMode:"UNLIMITED"}}}});
 const corrections=new BookingStatusCorrectionService(),exceptions=new BookingExceptionService();
 async function booking(past=false,mode="PARTNER"){const start=past?new Date(now.getTime()-4*3600000):new Date(date.getTime()+6*3600000);return db.booking.create({data:{partnerCompanyId:company.id,productId:product.id,approvalStatus:"CONFIRMED",adultCount:2,childCount:1,infantCount:0,serviceDate:past?new Date(start.toISOString().slice(0,10)):date,serviceStartsAt:start,serviceEndsAt:new Date(start.getTime()+2*3600000),departureLocalTime:null,officialReference:`FP-R-${randomUUID().slice(0,12)}`,businessRulesVersion:2,customerCollectionMode:mode,pickupHotelName:"Nile Hotel",roomNumber:"101",customerCurrencyCode:"USD",settlementCurrencyCode:"USD",createdByUserId:partner.id,updatedByUserId:partner.id,
 commercialSnapshot:{create:{baseUsdAmount:"250",addonUsdAmount:"0",discountUsdAmount:"0",finalUsdAmount:"250",settlementAmount:"250",settlementCurrencyCode:"USD",unitsPerUsd:"1",confirmedByUserId:admin.id,details:{travelerCounts:{adultCount:2,childCount:1,infantCount:0},exceptionPolicy:{serviceStartsAt:start.toISOString(),rules:[{kind:"CANCELLATION",minimumHoursBeforeService:0,chargeKind:"PERCENTAGE",chargeValue:"50.00"}]},requirements:{documents:[],hotelName:true,roomNumber:true},lines:[{kind:"BASE",code:"ADULT",quantity:2,amountUsd:"100.00",totalUsd:"200.00"},{kind:"BASE",code:"CHILD",quantity:1,amountUsd:"50.00",totalUsd:"50.00"}]}}},capacityReservation:{create:{productId:product.id,serviceDate:past?new Date(start.toISOString().slice(0,10)):date,departureLocalTime:null,capacityMode:"UNLIMITED",units:3,status:"CONFIRMED"}}}});}
 async function command(row:{id:string},fields:Record<string,any>,at=now){const current=await db.booking.findUniqueOrThrow({where:{id:row.id}});const input={operation:"CHANGE_STATUS" as const,targetStatus:"CANCELLED" as const,expectedVersion:current.version,...fields};const preview=await corrections.preview(row.id,null,admin.id,input,at);assert.equal(preview.canCommit,true,preview.blockers.join(" "));return {...input,requestId:randomUUID(),reason:"Owner reviewed and confirmed this correction.",previewToken:preview.previewToken};}
 try{
 await t.test("cancel then restore all before the tour time slot with immutable history and accepted charges",async()=>{
  const row=await booking();await exceptions.request(row.id,null,"CANCELLATION",admin.id,"Owner cancels this reservation for testing.",undefined,now,undefined,undefined,{mode:"CUSTOM",value:"60.00"},undefined,"Owner reviewed this cancellation charge.",row.version);
  const ctx=await corrections.context(row.id,null,admin.id,now);assert.equal(ctx.currentStatus,"CANCELLED");assert.equal(ctx.cases[0]!.travelers.length,3);
  const cmd=await command(row,{operation:"RESTORE_GUESTS",targetStatus:"CONFIRMED",restorations:ctx.cases.map(c=>({caseId:c.id,travelerKeys:c.travelers.map(g=>g.key)}))});
  const saved=await corrections.correct(row.id,admin.id,cmd,now);assert.equal((await corrections.correct(row.id,admin.id,cmd,now)).id,saved.id);
  const after=await db.booking.findUniqueOrThrow({where:{id:row.id}});assert.equal(after.exceptionStatus,"NONE");assert.equal(after.adultCount,2);assert.equal(after.childCount,1);assert.equal(after.cancelledEntitlementAmount.toFixed(2),"0.00");
  assert.equal(await db.bookingStatusCorrection.count({where:{bookingId:row.id}}),1);
  await assert.rejects(db.bookingStatusCorrection.update({where:{id:saved.id},data:{reason:"Tamper with an immutable status correction"}}));
 });
 await t.test("owner can correct a completed past tour to cancelled and then back to completed",async()=>{
  const row=await booking(true);await db.booking.update({where:{id:row.id},data:{completionStatus:"COMPLETED",operationalCompletedAt:now}});
  await corrections.correct(row.id,admin.id,await command(row,{}),now);let current=await db.booking.findUniqueOrThrow({where:{id:row.id}});assert.equal(current.exceptionStatus,"CANCELLED");
  const ctx=await corrections.context(row.id,null,admin.id,now);
  await corrections.correct(row.id,admin.id,await command(row,{operation:"RESTORE_GUESTS",targetStatus:"COMPLETED",restorations:ctx.cases.map(c=>({caseId:c.id,travelerKeys:c.travelers.map(g=>g.key)}))}),now);
  current=await db.booking.findUniqueOrThrow({where:{id:row.id}});assert.equal(current.exceptionStatus,"NONE");assert.equal(current.completionStatus,"COMPLETED");
 });
 await t.test("partial cancellation can be restored in separate guest selections without double restoration",async()=>{
  const row=await booking();await exceptions.request(row.id,null,"CANCELLATION",admin.id,"Cancel selected guests to verify partial restoration.",{adultCount:1,childCount:1,infantCount:0},now,undefined,{travelerOrdinals:[1,2],expectedVersion:row.version},{mode:"CUSTOM",value:"30.00"},undefined,"Review selected guests and cancellation fee.",row.version);
  let ctx=await corrections.context(row.id,null,admin.id,now),item=ctx.cases[0]!;
  const selection={caseId:item.id,travelerKeys:[item.travelers.find(g=>g.age==="childCount")!.key]};
  await corrections.correct(row.id,admin.id,await command(row,{operation:"RESTORE_GUESTS",targetStatus:"CONFIRMED",restorations:[selection]}),now);
  let current=await db.booking.findUniqueOrThrow({where:{id:row.id}});assert.equal(current.adultCount,1);assert.equal(current.childCount,1);assert.equal(current.cancelledEntitlementAmount.toFixed(2),"100.00");
  await assert.rejects(corrections.preview(row.id,null,admin.id,{operation:"RESTORE_GUESTS",targetStatus:"CONFIRMED",expectedVersion:current.version,restorations:[selection]},now),/already been restored/);
  ctx=await corrections.context(row.id,null,admin.id,now);item=ctx.cases[0]!;
  await corrections.correct(row.id,admin.id,await command(row,{operation:"RESTORE_GUESTS",targetStatus:"CONFIRMED",restorations:[{caseId:item.id,travelerKeys:item.travelers.map(g=>g.key)}]}),now);
  current=await db.booking.findUniqueOrThrow({where:{id:row.id}});assert.equal(current.adultCount,2);assert.equal(current.cancelledEntitlementAmount.toFixed(2),"0.00");
 });
 await t.test("partner reopening requests expire exactly when the tour time slot starts and cannot be approved late",async()=>{
  const row=await booking();await exceptions.request(row.id,null,"CANCELLATION",admin.id,"Cancel booking before testing a partner request.",undefined,now,undefined,undefined,undefined,undefined,undefined,row.version);
  const ctx=await corrections.context(row.id,company.id,partner.id,now),input={operation:"RESTORE_GUESTS" as const,targetStatus:"CONFIRMED" as const,expectedVersion:ctx.bookingVersion,restorations:ctx.cases.map(c=>({caseId:c.id,travelerKeys:c.travelers.map(g=>g.key)}))};
  const preview=await corrections.preview(row.id,company.id,partner.id,input,now);
  const req=await corrections.request(row.id,company.id,partner.id,{...input,requestId:randomUUID(),reason:"Partner requests that the cancelled guests be restored.",previewToken:preview.previewToken},now);
  assert.equal(req.status,"PENDING");await corrections.expire(row.serviceStartsAt!,row.id);
  assert.equal((await db.bookingRestorationRequest.findUniqueOrThrow({where:{id:req.id}})).status,"EXPIRED");
  await assert.rejects(corrections.decide(row.id,req.id,admin.id,"APPROVE",0,"Owner attempted approval after the tour time slot starts.",undefined,row.serviceStartsAt!),/expired/);
 });
 await t.test("partner request is read-only until an owner approves the exact reviewed selection",async()=>{
  const row=await booking();await exceptions.request(row.id,null,"CANCELLATION",admin.id,"Prepare owner review of a partner restoration.",undefined,now,undefined,undefined,undefined,undefined,undefined,row.version);
  const ctx=await corrections.context(row.id,company.id,partner.id,now),input={operation:"RESTORE_GUESTS" as const,targetStatus:"CONFIRMED" as const,expectedVersion:ctx.bookingVersion,restorations:ctx.cases.map(c=>({caseId:c.id,travelerKeys:c.travelers.map(g=>g.key)}))};
  const preview=await corrections.preview(row.id,company.id,partner.id,input,now),request=await corrections.request(row.id,company.id,partner.id,{...input,requestId:randomUUID(),reason:"Please reinstate all travellers in this cancelled booking.",previewToken:preview.previewToken},now);
  assert.equal((await db.booking.findUniqueOrThrow({where:{id:row.id}})).exceptionStatus,"CANCELLED");
  const pending = await corrections.queue(null, now, { partnerCompanyId: company.id, search: "REINSTATE ALL TRAVELLERS" });
  assert.deepEqual(pending.items.map(item => item.id), [request.id]);
  assert.equal(pending.totalCount, 1);
  assert.equal((await corrections.queue(null, now, { requestId: request.id })).items[0]?.bookingId, row.id);
  assert.equal((await corrections.queue(null, now, { requestId: request.id, partnerCompanyId: randomUUID() })).totalCount, 0);
  await assert.rejects(corrections.decide(row.id,request.id,partner.id,"REJECT",0,"Partner tries to decide their own request.",undefined,now),/Only the Platform Admin owner/);
  const ownerCommand=await command(row,input);
  await corrections.decide(row.id,request.id,admin.id,"APPROVE",0,"Owner reviewed and approved the requested guests.",ownerCommand,now);
  assert.equal((await db.bookingRestorationRequest.findUniqueOrThrow({where:{id:request.id}})).status,"APPROVED");
  assert.equal((await corrections.queue(null, now, { requestId: request.id })).totalCount, 0);
  assert.equal((await db.booking.findUniqueOrThrow({where:{id:row.id}})).exceptionStatus,"NONE");
 });
 await t.test("required documents must be explicitly waived for historical restoration",async()=>{
  const row=await booking(true),requirement=randomUUID();
  const snap=await db.bookingCommercialSnapshot.findUniqueOrThrow({where:{bookingId:row.id}});
  // A distinct immutable snapshot is created with the test booking; SQL cannot mutate accepted snapshots.
  const other=await booking(true);
  const docPolicy={documents:[{id:requirement,code:"PASSPORT",title:"Passport",scope:"PASSENGER",adultRequirement:"REQUIRED",childRequirement:"REQUIRED",infantRequirement:"NOT_REQUIRED"}],hotelName:true,roomNumber:true};
  await db.bookingCommercialRevision.create({data:{bookingId:other.id,bookingVersion:other.version,baseUsdAmount:"250",addonUsdAmount:"0",discountUsdAmount:"0",finalUsdAmount:"250",settlementAmount:"250",settlementCurrencyCode:"USD",unitsPerUsd:"1",confirmedByUserId:admin.id,details:{...(snap.details as object),requirements:docPolicy}}});
  await corrections.correct(other.id,admin.id,await command(other,{}),now);
  const ctx=await corrections.context(other.id,null,admin.id,now),current=await db.booking.findUniqueOrThrow({where:{id:other.id}}),fields={operation:"RESTORE_GUESTS" as const,targetStatus:"COMPLETED" as const,expectedVersion:current.version,restorations:ctx.cases.map(c=>({caseId:c.id,travelerKeys:c.travelers.map(g=>g.key)}))};
  const blocked=await corrections.preview(other.id,null,admin.id,fields,now);assert.equal(blocked.canCommit,false);assert.equal(blocked.requiredWaivers.length,3);
  await assert.rejects(corrections.correct(other.id,admin.id,{...fields,reason:"Attempt correction without explicit document waivers.",requestId:randomUUID(),previewToken:blocked.previewToken},now),/waive/);
  const cmd=await command(other,{...fields,waiverKeys:blocked.requiredWaivers});await corrections.correct(other.id,admin.id,cmd,now);
  assert.equal(await db.bookingRequirementWaiver.count({where:{bookingId:other.id}}),3);
 });
 await t.test("stale previews, forged tokens and simultaneous corrections cannot overwrite an unseen booking",async()=>{
  const row=await booking(true),cmd=await command(row,{targetStatus:"COMPLETED"});
  await assert.rejects(corrections.correct(row.id,admin.id,{...cmd,previewToken:cmd.previewToken.slice(0,-3)+"bad"},now),/preview/);
  const results=await Promise.allSettled([corrections.correct(row.id,admin.id,cmd,now),corrections.correct(row.id,admin.id,{...cmd,requestId:randomUUID()},now)]);
  assert.equal(results.filter(r=>r.status==="fulfilled").length,1);assert.equal(await db.bookingStatusCorrection.count({where:{bookingId:row.id}}),1);
 });
 await t.test("owner-only access, timing targets and company visibility are enforced",async()=>{
  const row=await booking();await assert.rejects(corrections.preview(row.id,null,partner.id,{operation:"CHANGE_STATUS",targetStatus:"CANCELLED",expectedVersion:row.version},now),/Only the Platform Admin owner/);
  await assert.rejects(corrections.preview(row.id,null,admin.id,{operation:"CHANGE_STATUS",targetStatus:"COMPLETED",expectedVersion:row.version},now),/only after tour end/);
  await assert.rejects(corrections.context(row.id,randomUUID(),partner.id,now),/not found/);
  const past=await booking(true);await assert.rejects(corrections.preview(past.id,null,admin.id,{operation:"CHANGE_STATUS",targetStatus:"CONFIRMED",expectedVersion:past.version},now),/only before tour end/);
 });
 await t.test("legacy Restore route delegates to the engine and retains compatible revision history",async()=>{
  const row=await booking(),cancelled=await exceptions.request(row.id,null,"CANCELLATION",admin.id,"Prepare a legacy full-restoration call.",undefined,now,undefined,undefined,undefined,undefined,undefined,row.version);
  const {BookingCancellationRevisionService}=await import("./booking-cancellation-revision.service.js"),service=new BookingCancellationRevisionService();
  const current=await db.booking.findUniqueOrThrow({where:{id:row.id}}),input={caseId:cancelled.id,expectedVersion:current.version,requestId:randomUUID(),reason:"Owner restores via the compatible legacy resource."};
  const result=await service.revise(row.id,admin.id,"RESTORE",input,now);assert.equal(result.action,"RESTORE");assert.equal((await service.revise(row.id,admin.id,"RESTORE",input,now)).id,result.id);
  assert.equal(await db.bookingStatusCorrection.count({where:{bookingId:row.id}}),1);
 });
 await t.test("posted finances can be corrected repeatedly without rewriting cash receipts or duplicating settlement",async()=>{
  const {BookingCompletionService}=await import("../finance/booking-completion.service.js"),{CustomerCollectionService}=await import("../finance/customer-collection.service.js");
  const completion=new BookingCompletionService(),collections=new CustomerCollectionService(),row=await booking(true,"FOURTH_PIRAMIDA"),method=`REST_${tag.replaceAll("-","").slice(0,12).toUpperCase()}`;
  await db.paymentMethod.create({data:{code:method,name:"Restoration cash",isActive:true,forCustomerCollection:true,createdByUserId:admin.id}});
  await collections.record({requestId:randomUUID(),bookingId:row.id,scopePartnerCompanyId:null,collector:"FOURTH_PIRAMIDA",kind:"PAYMENT",amount:"50.00",currencyCode:"USD",methodCode:method,occurredAt:now,reference:null,note:null,actorId:admin.id});
  await completion.markReady(row.id,admin.id);await completion.complete(row.id,admin.id,"Owner approved the initial financial settlement.");
  const net=async()=>Number((await db.ledgerEntry.aggregate({where:{bookingId:row.id},_sum:{signedAmount:true}}))._sum.signedAmount?.toFixed(2)??0);
  assert.equal(await net(),200);
  for(const fee of ["40.00","20.00"]){
    await corrections.correct(row.id,admin.id,await command(row,{fee:{mode:"CUSTOM",value:fee}}),now);assert.equal(await net(),Number(fee)-50);
    const ctx=await corrections.context(row.id,null,admin.id,now);
    await corrections.correct(row.id,admin.id,await command(row,{operation:"RESTORE_GUESTS",targetStatus:"COMPLETED",restorations:ctx.cases.map(c=>({caseId:c.id,travelerKeys:c.travelers.map(g=>g.key)}))}),now);
    await completion.complete(row.id,admin.id,"Owner reviewed the restored tour settlement.");assert.equal(await net(),200);
    const count=await db.ledgerEntry.count({where:{bookingId:row.id}});await completion.complete(row.id,admin.id);assert.equal(await db.ledgerEntry.count({where:{bookingId:row.id}}),count);
  }
  assert.equal(await db.bookingCustomerCollection.count({where:{bookingId:row.id}}),1);
 });
 await t.test("overcollection does not block status correction and excess posts only once", async () => {
  const { BookingCompletionService } = await import("../finance/booking-completion.service.js");
  const { CustomerCollectionService } = await import("../finance/customer-collection.service.js");
  const { balance } = await import("../wallet/wallet-core.js");
  const row = await booking(true, "FOURTH_PIRAMIDA");
  await db.booking.update({ where: { id: row.id }, data: { customerSellingAmount: "275.00" } });
  const method = `EARN_${tag.replaceAll("-", "").slice(0, 12).toUpperCase()}`;
  await db.paymentMethod.create({ data: { code: method, name: "Status correction cash", isActive: true, forCustomerCollection: true, createdByUserId: admin.id } });
  await new CustomerCollectionService().record({ requestId: randomUUID(), bookingId: row.id, scopePartnerCompanyId: null,
    collector: "FOURTH_PIRAMIDA", kind: "PAYMENT", amount: "300.00", currencyCode: "USD", methodCode: method,
    occurredAt: now, reference: null, note: null, actorId: admin.id });
  const walletBefore = (await balance(db, company.id)).total;
  const input = await command(row, { targetStatus: "COMPLETED" });
  const corrected = await corrections.correct(row.id, admin.id, input, now);
  assert.equal((await corrections.correct(row.id, admin.id, input, now)).id, corrected.id);
  const completion = new BookingCompletionService();
  assert.equal((await completion.complete(row.id, admin.id)).status, "COMPLETED");
  assert.equal((await completion.complete(row.id, admin.id)).status, "COMPLETED");
  assert.equal((await balance(db, company.id)).total - walletBefore, 5000n);
  assert.equal(await db.ledgerEntry.count({ where: { bookingId: row.id, type: "FINANCE_TO_WALLET" } }), 1);
  assert.equal(await db.bookingCustomerCollection.count({ where: { bookingId: row.id } }), 1);
 });
 await t.test("restored partial guests do not apply an existing customer collection twice",async()=>{
  const {BookingCompletionService}=await import("../finance/booking-completion.service.js"),{CustomerCollectionService}=await import("../finance/customer-collection.service.js");
  const row=await booking(true,"FOURTH_PIRAMIDA"),at=new Date(row.serviceStartsAt!.getTime()+60000);
  await exceptions.request(row.id,null,"CANCELLATION",admin.id,"Partial cancellation while the tour was running.",{adultCount:1,childCount:1,infantCount:0},at,undefined,{travelerOrdinals:[1,2],expectedVersion:row.version},{mode:"CUSTOM",value:"30.00"},undefined,"Owner reviewed this partial cancellation.",row.version);
  const method=`PART_${tag.replaceAll("-","").slice(0,12).toUpperCase()}`;await db.paymentMethod.create({data:{code:method,name:"Partial cash",isActive:true,forCustomerCollection:true,createdByUserId:admin.id}});
  await new CustomerCollectionService().record({requestId:randomUUID(),bookingId:row.id,scopePartnerCompanyId:null,collector:"FOURTH_PIRAMIDA",kind:"PAYMENT",amount:"50.00",currencyCode:"USD",methodCode:method,occurredAt:now,reference:null,note:null,actorId:admin.id});
  const ctx=await corrections.context(row.id,null,admin.id,now),item=ctx.cases[0]!;
  await corrections.correct(row.id,admin.id,await command(row,{operation:"RESTORE_GUESTS",targetStatus:"COMPLETED",restorations:[{caseId:item.id,travelerKeys:item.travelers.filter(g=>g.age==="childCount").map(g=>g.key)}]}),now);
  await new BookingCompletionService().complete(row.id,admin.id,"Owner reviewed the partial restoration settlement.");
  assert.equal((await db.ledgerEntry.aggregate({where:{bookingId:row.id},_sum:{signedAmount:true}}))._sum.signedAmount?.toFixed(2),"120.00");
 });
 await t.test("age-priced accepted extras including free infants restore without a current catalogue option",async()=>{
  const row=await booking(),choiceId=randomUUID(),snap=await db.bookingCommercialSnapshot.findUniqueOrThrow({where:{bookingId:row.id}});
  await db.booking.update({where:{id:row.id},data:{infantCount:1,selectedOptionChoiceIds:[choiceId],selectedOptionPassengerQuantities:{[choiceId]:{adultCount:2,childCount:1,infantCount:1}}}});
  const details={...(snap.details as object),travelerCounts:{adultCount:2,childCount:1,infantCount:1},lines:[...(snap.details as {lines:any[]}).lines,...[ ["ADULT",2,"10.00","20.00"],["CHILD",1,"5.00","5.00"],["INFANT",1,"0.00","0.00"] ].map(([chargeUnit,quantity,amountUsd,totalUsd])=>({kind:"ADDON",code:`EXTRA:${choiceId}:${chargeUnit}`,label:"Archived lunch",choiceId,chargeUnit,quantity,amountUsd,totalUsd,pricingUnit:"PER_PASSENGER",eligibility:{adults:true,children:true,infants:true}}))]};
  await db.bookingCommercialRevision.create({data:{bookingId:row.id,bookingVersion:row.version,baseUsdAmount:"250",addonUsdAmount:"25",discountUsdAmount:"0",finalUsdAmount:"275",settlementAmount:"275",settlementCurrencyCode:"USD",unitsPerUsd:"1",confirmedByUserId:admin.id,details}});
  await exceptions.request(row.id,null,"CANCELLATION",admin.id,"Cancel guests with accepted archived lunch prices.",undefined,now,undefined,undefined,{mode:"CUSTOM",value:"55.00"},undefined,"Owner reviewed the frozen age-price cancellation.",row.version);
  const ctx=await corrections.context(row.id,null,admin.id,now),cmd=await command(row,{operation:"RESTORE_GUESTS",targetStatus:"CONFIRMED",restorations:ctx.cases.map(c=>({caseId:c.id,travelerKeys:c.travelers.map(g=>g.key)}))});
  await corrections.correct(row.id,admin.id,cmd,now);const current=await db.booking.findUniqueOrThrow({where:{id:row.id}});
  assert.deepEqual(current.selectedOptionPassengerQuantities,{[choiceId]:{adultCount:2,childCount:1,infantCount:1}});assert.equal(current.infantCount,1);
 });
 }finally{await db.$disconnect();}
});
