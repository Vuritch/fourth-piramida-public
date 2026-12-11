import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
const url=process.env['TEST_DATABASE_URL'];const isolated=!!url&&/^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get('schema')??'');
test('complete Audit Center preserves source evidence, contexts, outcomes, snapshots and transactional recording',{skip:!isolated},async t=>{
  process.env['DATABASE_URL']=url!;
  const {database:db}=await import('../../database.js');const {AuditCenterService,AuditFilterError}=await import('./audit-center.service.js');
  const {recordAudit,auditActorContext,auditConfigWrite}=await import('./audit-recording.js');
  const suffix=randomUUID();const actor=await db.user.create({data:{name:'Audit editor '+suffix,email:'audit-full-'+suffix+'@example.invalid',role:'PLATFORM_ADMIN',emailVerified:true}});
  const partner=await db.partnerCompany.create({data:{legalName:'Audit context '+suffix,status:'ACTIVE'}});
  const booking=await db.booking.create({data:{partnerCompanyId:partner.id,approvalStatus:'SUBMITTED',serviceDate:new Date(),customerCurrencyCode:'USD',settlementCurrencyCode:'USD',createdByUserId:actor.id,updatedByUserId:actor.id}});
  const day=new Date().toISOString().slice(0,10),service=new AuditCenterService();const f={from:day,to:day,category:null,actor:null,partnerCompanyId:partner.id,bookingId:booking.id,entityType:null,action:null,page:1};
  const pending=await db.bookingAmendment.create({data:{bookingId:booking.id,bookingVersion:1,requestedById:actor.id,requestedByName:actor.name,requestReason:'More adults requested',proposedFields:{adultCount:4,roomNumber:'123'}}});
  await db.administrativeAuditEvent.create({data:{actorId:actor.id,category:'BOOKING',entityType:'BOOKING_AMENDMENT',entityId:pending.id,action:'AMENDMENT_REQUESTED',detail:JSON.stringify({before:{adultCount:2,roomNumber:'123'},after:{adultCount:4,roomNumber:'123'}})}});
  const rejected=await db.bookingAmendment.create({data:{bookingId:booking.id,bookingVersion:1,requestedById:actor.id,requestedByName:actor.name,requestReason:'Rejected proposal',proposedFields:{adultCount:9},status:'REJECTED',decidedById:actor.id,decidedAt:new Date(),decisionReason:'Not accepted'}});
  await db.bookingAdminCorrectionEvent.create({data:{bookingId:booking.id,actorId:actor.id,reason:'Not accepted',before:{status:'PENDING'},after:{status:'REJECTED',amendmentId:rejected.id}}});
  const correction=await db.bookingAdminCorrectionEvent.create({data:{bookingId:booking.id,actorId:actor.id,reason:'Hotel corrected',before:{pickupHotelName:'Old hotel',roomNumber:'123'},after:{pickupHotelName:'New hotel',roomNumber:'123'}}});
  const pickup=await db.bookingPickupAssignmentEvent.create({data:{bookingId:booking.id,actorId:actor.id,reason:'Instructions corrected',before:{pickupLocalTime:'08:30',pickupPartnerNote:'Old note'},after:{pickupLocalTime:'08:30',pickupPartnerNote:'New note'}}});
  const completion=await db.administrativeAuditEvent.create({data:{category:'BOOKING',entityType:'BOOKING',entityId:booking.id,action:'OPERATIONALLY_COMPLETED',detail:JSON.stringify({source:'AUTOMATIC',before:{completionStatus:'NOT_COMPLETED',readinessStatus:'NOT_READY'},after:{completionStatus:'COMPLETED',readinessStatus:'NOT_READY'},missingRequirements:['room-number']})}});
  await t.test('amendment request mirrors do not duplicate and rejected proposals are not corrections',async()=>{
    const r=await service.list(f,100,null);assert.equal(r.items.filter(e=>e.entityId===pending.id&&e.action==='AMENDMENT_REQUESTED').length,1);
    const request=r.items.find(e=>e.entityId===pending.id)!;assert.equal(request.before?.['adultCount'],2);assert.equal(request.after?.['adultCount'],4);assert.equal(request.outcome,'REQUESTED');
    assert.equal(r.items.filter(e=>e.entityId===rejected.id&&e.action==='AMENDMENT_REJECTED').length,1);assert.equal(r.items.filter(e=>e.action==='BOOKING_CORRECTED').length,1);
  });
  await t.test('correction and pickup return exact stored values, completion retains missing readiness and resolves booking/partner',async()=>{
    const r=await service.list(f,100,null);assert.deepEqual(r.items.find(e=>e.id===correction.id)?.before,{pickupHotelName:'Old hotel',roomNumber:'123'});assert.equal(r.items.find(e=>e.id===pickup.id)?.after?.['pickupPartnerNote'],'New note');
    const done=r.items.find(e=>e.id===completion.id)!;assert.equal(done.bookingId,booking.id);assert.equal(done.partnerCompanyId,partner.id);assert.equal(done.after?.['readinessStatus'],'NOT_READY');assert.equal(done.outcome,'COMPLETED');
  });
  await t.test('whole-range stats and equal timestamp cursor traversal include every source once',async()=>{
    const first=await service.list(f,1,null);const all=[];let r=first;for(;;){all.push(...r.items);if(!r.nextCursor)break;r=await service.list(f,1,r.nextCursor);}
    assert.equal(new Set(all.map(e=>e.eventKey)).size,all.length);assert.equal(all.length,first.total);assert.equal(Object.values(first.stats).reduce((a,b)=>a+b,0),first.total);
  });
  await t.test('signed cursors reject altered or different filters and exclude new concurrent events',async()=>{
    const first=await service.list(f,1,null);assert.ok(first.nextCursor);
    await assert.rejects(service.list({...f,category:'BOOKING'},1,first.nextCursor),AuditFilterError);
    await assert.rejects(service.list(f,1,first.nextCursor+'x'),AuditFilterError);
    const late=await db.administrativeAuditEvent.create({data:{category:'BOOKING',entityType:'BOOKING',entityId:booking.id,action:'LATE_ACTIVITY'}});
    const rest=[];let cursor:string|null=first.nextCursor;while(cursor){const r=await service.list(f,100,cursor);rest.push(...r.items);cursor=r.nextCursor;}
    assert.equal(rest.some(e=>e.id===late.id),false);assert.equal((await service.list(f,100,null)).items.some(e=>e.id===late.id),true);
  });
  await t.test('CSV exports recorded values, names, source IDs and as-of, with no private payloads',async()=>{
    const csv=await service.csv(f);for(const value of ['event_id','source','booking_reference','partner_name','before','after','as_of','New hotel','New note'])assert.ok(csv.includes(value));assert.equal(csv.split('\r\n').length-2,(await service.list(f)).total);
  });
  await t.test('invalid dates and oversized ranges fail safely',async()=>{
    for(const patch of [{from:'2026-02-30'},{from:day,to:'2025-01-01'},{from:'2024-01-01',to:day}])await assert.rejects(service.list({...f,...patch}),AuditFilterError);
  });
  await t.test('configuration and audit failures roll back together',async()=>{
    const code='ARB_'+suffix.replaceAll('-','').slice(0,12).toUpperCase();await assert.rejects(auditConfigWrite({category:'x'.repeat(60),entityType:'CATEGORY',table:'product_categories',action:'CATEGORY_CREATED'},async tx=>{const row=await tx.productCategory.create({data:{code,name:'Rollback'}});return {before:null,after:{name:row.name},result:row,entityId:row.id};}));assert.equal(await db.productCategory.count({where:{code}}),0);
  });
  await t.test('withdrawal and orphan mirrors remain distinguishable from rejected and missing events',async()=>{
    const withdrawn=await db.bookingExceptionCase.create({data:{bookingId:booking.id,kind:'CANCELLATION',status:'REJECTED',requestNote:'Withdraw request',proposedAmount:'10.00',currencyCode:'USD',policySnapshot:{},requestedById:actor.id,decidedById:actor.id,decidedAt:new Date(),decisionReason:'Partner withdrew',decisionDetails:{withdrawn:true}}});
    const orphan=await db.administrativeAuditEvent.create({data:{actorId:actor.id,partnerCompanyId:partner.id,category:'BOOKING',entityType:'BOOKING_AMENDMENT',entityId:randomUUID(),action:'AMENDMENT_REQUESTED',detail:'Legacy request without amendment source'}});
    const r=await service.list({...f,bookingId:null},100,null);const event=r.items.find(e=>e.entityId===withdrawn.id&&e.source==='exception_decision')!;assert.equal(event.action,'CANCELLATION_REQUEST_WITHDRAWN');assert.equal(event.outcome,'WITHDRAWN');assert.equal(event.after?.['status'],'REJECTED');assert.ok(r.items.some(e=>e.id===orphan.id));
  });
  await t.test('request actor context records event-time identity and redacts sensitive values',async()=>{
    const event=await auditActorContext.run({actorId:actor.id,requestId:randomUUID(),name:actor.name,role:'PLATFORM_ADMIN'},()=>db.$transaction(tx=>recordAudit(tx,{category:'SETTINGS',entityType:'USER',entityId:actor.id,action:'PROFILE_TEST',before:{name:'Before'},after:{name:'After',secret:'private',nested:{token:'private'}}})));
    assert.ok(event);const payload=JSON.parse(event.detail!);assert.equal(payload.actor.name,actor.name);assert.doesNotMatch(event.detail!,/private/);assert.equal(event.actorId,actor.id);assert.ok(event.requestId);
  });
  await t.test('concurrent configuration saves record each real committed predecessor',async()=>{
    const {PrismaProductCatalogRepository}=await import('../catalog/prisma-product-catalog.repository.js');const repo=new PrismaProductCatalogRepository();const cat=await repo.createCategory({code:'AC_'+suffix.replaceAll('-','').slice(0,12).toUpperCase(),name:'Initial',sortOrder:0});
    await Promise.all([repo.updateCategory(cat.id,{name:'First'}),repo.updateCategory(cat.id,{name:'Second'})]);const events=await db.administrativeAuditEvent.findMany({where:{entityId:cat.id,action:'CATEGORY_UPDATED'},orderBy:[{createdAt:'asc'},{id:'asc'}]});assert.equal(events.length,2);
    const changes=events.map(e=>JSON.parse(e.detail!));assert.equal(changes[0].before.name,'Initial');assert.equal(changes[1].before.name,changes[0].after.name);assert.equal((await db.productCategory.findUniqueOrThrow({where:{id:cat.id}})).name,changes[1].after.name);
  });
  await t.test('draft creation, concurrent edits and deletion keep immutable evidence without duplicate creation',async()=>{
    const {PrismaBookingDraftRepository}=await import('../bookings/prisma-booking-draft.repository.js');const repo=new PrismaBookingDraftRepository();
    const input={productId:null,serviceDate:null,departureLocalTime:null,adultCount:2,childCount:0,infantCount:0,leadGuestName:'Draft guest',leadGuestPhone:null,leadGuestEmail:null,partnerReference:null,notes:null,customerCurrencyCode:'USD',customerSellingAmount:null,declaredPartnerCollectionAmount:null,expectedFpCollectionAmount:null,settlementCurrencyCode:'USD',roomNumber:null,requestedCapacityUnits:1,selectedOptionChoiceIds:[],promotionCode:null};
    const draft=await repo.create(partner.id,input,actor.id);
    const first=await service.list({...f,bookingId:draft.id},50,null);assert.equal(first.items.filter(e=>e.action==='BOOKING_CREATED').length,1);assert.equal(first.items.find(e=>e.action==='BOOKING_CREATED')!.after?.['adultCount'],2);
    const updates=await Promise.all([repo.update(draft.id,partner.id,draft.version,{...input,adultCount:3},actor.id),repo.update(draft.id,partner.id,draft.version,{...input,adultCount:4},actor.id)]);assert.equal(updates.filter(Boolean).length,1);
    const events=await db.administrativeAuditEvent.findMany({where:{entityId:draft.id,action:'BOOKING_DRAFT_UPDATED'}});assert.equal(events.length,1);assert.equal(JSON.parse(events[0]!.detail!).before.adultCount,2);assert.equal(JSON.parse(events[0]!.detail!).after.adultCount,updates.find(Boolean)!.adultCount);
    assert.equal(await repo.delete(draft.id,partner.id),true);const deletion=await db.administrativeAuditEvent.findFirstOrThrow({where:{entityId:draft.id,action:'BOOKING_DRAFT_DELETED'}});assert.equal(JSON.parse(deletion.detail!).context.bookingReference,draft.officialReference);assert.equal(await repo.delete(draft.id,partner.id),false);
    const history=await service.list({...f,bookingId:draft.id},50,null);assert.ok(history.items.some(e=>e.action==='BOOKING_DRAFT_DELETED'&&e.bookingReference===draft.officialReference));
    await assert.rejects(db.administrativeAuditEvent.delete({where:{id:deletion.id}}));
  });
  await db.$disconnect();
});
