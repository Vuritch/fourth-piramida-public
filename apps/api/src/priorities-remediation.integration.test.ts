import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Pool } from "pg";
import { spawnSync } from "node:child_process";
import { runExclusiveDatabaseJob } from "@fourth-piramida/database";
import { database, databaseSchemaSql as schema } from "./database.js";
import { BookingOperationalCompletionService } from "./modules/bookings/booking-operational-completion.service.js";
import { BookingRequirementsService } from "./modules/bookings/booking-requirements.service.js";
import { processReadiness } from "./modules/bookings/booking-readiness-processing.js";
import { BookingLifecycleService } from "./modules/bookings/booking-lifecycle.service.js";
import { SearchService } from "./modules/search/search.service.js";
import { readPartnerBookingDates } from "./modules/catalog/partner-booking-dates.service.js";
import { countDefaultApprovalQueue } from "./modules/bookings/approval-queue-count.js";
import { closeSearchDatabase } from "./modules/search/search-budget.js";
import { requestAccess } from "./access-context.js";
import { deliverQueuedMail } from "./mail.js";
import { sealData } from "./sealed-data.js";

test("priority audit regressions recover independently and preserve access boundaries", async t => {
  const url = process.env["TEST_DATABASE_URL"]!;
  assert.match(new URL(url).searchParams.get("schema")!, /^fp_test_[a-z0-9_]+$/);
  assert.ok(["127.0.0.1", "localhost"].includes(new URL(url).hostname));
  const admin = await database.user.create({ data: { name: "Regression admin", email: `${randomUUID()}@example.invalid`, role: "PLATFORM_ADMIN" } });
  const company = await database.partnerCompany.create({ data: { legalName: `Regression ${randomUUID()}`, status: "ACTIVE" } });
  const other = await database.partnerCompany.create({ data: { legalName: `Other ${randomUUID()}`, status: "ACTIVE" } });
  const at = new Date();
  const requirements = new BookingRequirementsService();
  async function booking(start: Date, details: object, documentCancellationEnabled = false) {
    const row = await database.booking.create({ data: { partnerCompanyId: company.id, approvalStatus: "CONFIRMED", adultCount: 1,
      serviceDate: new Date(start.toISOString().slice(0,10)), serviceStartsAt: start, serviceEndsAt: new Date(start.getTime()+3600000),
      documentCancellationEnabled, createdByUserId: admin.id, updatedByUserId: admin.id } });
    await database.bookingCommercialSnapshot.create({ data: { bookingId: row.id, baseUsdAmount: 0, addonUsdAmount: 0,
      discountUsdAmount: 0, finalUsdAmount: 0, settlementAmount: 0, settlementCurrencyCode: "USD", unitsPerUsd: 1, confirmedByUserId: admin.id, details } });
    return row;
  }
  const ready = { requirements: { documents: [], hotelName: false, roomNumber: false } };
  try {
    await t.test("poisoned frozen policy cannot block a healthy completion", async () => {
      const start = new Date(at.getTime()-7200000);
      const bad = await booking(start, { requirements: { documents: "damaged" } }, true);
      const good = await booking(start, ready);
      const result = await new BookingOperationalCompletionService().run(at);
      assert.equal(result.failed, 1); assert.equal(result.completed, 1);
      assert.equal((await database.booking.findUniqueOrThrow({ where: { id: good.id } })).completionStatus, "COMPLETED");
      assert.equal((await database.booking.findUniqueOrThrow({ where: { id: bad.id } })).completionStatus, "NOT_READY");
      assert.equal((await database.bookingReadinessWork.findUniqueOrThrow({ where: { bookingId: bad.id } })).status, "ATTENTION");
    });
    await t.test("busy company lock is skipped promptly", async () => {
      const row = await booking(new Date(at.getTime()+86400000), ready);
      let release!: () => void, locked!: () => void;
      const acquired = new Promise<void>(resolve => locked=resolve);
      const held = database.$transaction(async tx => {
        await tx.$queryRawUnsafe("SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))::text", `${schema.replaceAll('"','')}:partner-finance`, company.id);
        locked(); await new Promise<void>(resolve => release=resolve);
      });
      await acquired;
      try {
        const begin = Date.now();
        assert.equal(await processReadiness((tx,id,when) => requirements.contextInTransaction(tx,id,null,when), row.id, at, true), "SKIPPED");
        assert.ok(Date.now()-begin < 1000);
      } finally { release(); await held; }
    });
    await t.test("a Cairo clock-gap date cannot break the full partner calendar range", async () => {
      const code=`DST_${randomUUID().slice(0,8).toUpperCase()}`;
      const category=await database.productCategory.create({data:{code,name:"Clock gap regression"}});
      const product=await database.product.create({data:{code,name:"Clock gap tour",categoryId:category.id,status:"PUBLISHED",bookingUnit:"PER_PERSON",serviceLocation:"Cairo",durationMinutes:60,partnerAccessMode:"PUBLIC",
        availabilityPolicy:{create:{serviceMode:"DATE_ONLY",timeZone:"Africa/Cairo",localStartTime:"00:30",capacityMode:"UNLIMITED"}},
        operatingSeasons:{create:{startDate:new Date("2026-04-01"),endDate:new Date("2026-05-31"),weekdays:[0,1,2,3,4,5,6]}}}});
      const result=await readPartnerBookingDates(product.id,company.id,"2026-04-01","2026-05-12",undefined,new Date("2026-03-25T00:00:00Z"));
      assert.equal(result?.days.length,42);
      assert.equal(result?.days.find(day=>day.date==="2026-04-24")?.bookable,false);
      assert.match(result?.days.find(day=>day.date==="2026-04-24")?.reason??"",/clocks change/);
      assert.equal(result?.days.find(day=>day.date==="2026-04-25")?.bookable,true);
    });
    await t.test("reserved deadline lane processes fresh warning before ordinary backlog", async () => {
      const backlog = await database.booking.createManyAndReturn({ data: Array.from({length: 550}, () => ({
        partnerCompanyId: company.id, approvalStatus: "DRAFT" as const, adultCount: 1, createdByUserId: admin.id, updatedByUserId: admin.id })) });
      await database.bookingReadinessWork.updateMany({ where: { bookingId: { in: backlog.map(row=>row.id) } }, data: { nextAttemptAt: new Date(0) } });
      const row = await booking(new Date(at.getTime()+3600000), { requirements: { documents: [], hotelName: true, roomNumber: false } }, true);
      await database.bookingReadinessWork.update({ where: { bookingId: row.id }, data: { nextAttemptAt: new Date(at.getTime()-1) } });
      const result = await requirements.runDeadlines(at, 10);
      assert.equal(result.checked, 1);
      const notice = await database.bookingOperationalNotification.findFirstOrThrow({ where: { bookingId: row.id, title: "Required booking details missing before the tour time slot" } });
      assert.match(notice.body!, /Complete the listed booking details/);
      assert.doesNotMatch(notice.body!, /cancel|fee|upload/i);
      assert.ok(await database.bookingReadinessWork.count({ where: { bookingId: { in: backlog.map(row=>row.id) } } }) >= 550);
    });
    await t.test("already-submitted authorized drafts give a conflict and foreign drafts stay hidden", async () => {
      const row = await database.booking.create({ data: { partnerCompanyId: company.id, approvalStatus: "SUBMITTED", adultCount: 1, createdByUserId: admin.id, updatedByUserId: admin.id } });
      const service = new BookingLifecycleService();
      await assert.rejects(service.submit(row.id, company.id, row.version, false, admin.id), /already been submitted.*Refresh/);
      await assert.rejects(service.submit(row.id, other.id, row.version, false, admin.id), error => error instanceof Error && error.constructor.name === "BookingLifecycleNotFoundError");
    });
    await t.test("reserved deadline lane cancels missing required documents at the frozen start", async () => {
      const start = new Date(at.getTime()-1000);
      const row = await booking(start, { requirements: { documents: [{ id: randomUUID(), code: "REQUIRED", title: "Required document", scope: "BOOKING", isRequired: true }], hotelName: false, roomNumber: false },
        exceptionPolicy: { serviceStartsAt: start.toISOString(), rules: [{ kind: "CANCELLATION", minimumHoursBeforeService: 0, chargeKind: "NONE", chargeValue: "0.00" }] } }, true);
      await database.bookingReadinessWork.update({ where: { bookingId: row.id }, data: { nextAttemptAt: start } });
      assert.equal((await requirements.runDeadlines(at, 10)).checked, 1);
      assert.equal((await database.booking.findUniqueOrThrow({where:{id:row.id}})).exceptionStatus,"CANCELLED");
      assert.equal(await database.bookingExceptionCase.count({where:{bookingId:row.id,kind:"CANCELLATION"}}),1);
      await requirements.runDeadlines(at,10);
      assert.equal(await database.bookingExceptionCase.count({where:{bookingId:row.id,kind:"CANCELLATION"}}),1);
    });
    await t.test("search projection updates, excludes protected fields, and enforces tenant and assignment", async () => {
      const word = `guest${randomUUID().replaceAll('-','')}`;
      const row = await database.booking.create({ data: { partnerCompanyId: company.id, adultCount: 1, leadGuestName: word,
        pickupInternalNote: "adminonlysecretnote", passengers: [{ordinal:0,name:word,passportNumber:"protectedpassportsecret"}], createdByUserId: admin.id, updatedByUserId: admin.id } });
      const search = new SearchService(); const page = { limit: 20, cursor: null, kind: "BOOKING" as const };
      assert.deepEqual((await search.search(word, company.id, page)).items.map(item=>item.id), [row.id]);
      assert.equal((await search.search(word, other.id, page)).items.length, 0);
      assert.equal((await search.search("protectedpassportsecret", null, page)).items.length, 0);
      assert.equal((await search.search("adminonlysecretnote", company.id, page)).items.length, 0);
      assert.equal((await search.search("adminonlysecretnote", null, page)).items[0]?.id, row.id);
      const role = await database.accessRole.create({data:{workspace:"PARTNER",partnerCompanyId:company.id,name:`Assigned ${randomUUID()}`,permissions:["bookings.view"],bookingScope:"ASSIGNED"}});
      const staff = await database.user.create({data:{name:"Assigned staff",email:`${randomUUID()}@example.invalid`,role:"PARTNER_STAFF",partnerCompanyId:company.id,accessRoleId:role.id,emailVerified:true}});
      const context = {userId:staff.id, applicationRole:"PARTNER_STAFF" as const, workspace:"PARTNER" as const, partnerCompanyId:company.id,
        owner:false, role:null, permissions:["bookings.view"], bookingScope:"ASSIGNED" as const, accessExpiresAt:null, suspended:false, expired:false, mustChangePassword:false, emailVerified:true, mfaRequired:false};
      assert.equal((await requestAccess.run(context,()=>search.search(word, company.id, page))).items.length, 0);
      await database.bookingStaffAssignment.create({data:{bookingId:row.id,userId:staff.id,assignedByUserId:admin.id}});
      assert.equal((await requestAccess.run(context,()=>search.search(word, company.id, page))).items[0]?.id, row.id);
      const renamed=`renamed${randomUUID().replaceAll('-','')}`;
      await database.partnerCompany.update({where:{id:company.id},data:{displayName:renamed}});
      assert.ok((await search.search(`${word} ${renamed}`,company.id,page)).items.some(item=>item.id===row.id));
      await database.booking.update({where:{id:row.id},data:{leadGuestName:"Changed guest",passengers:[]}});
      assert.equal((await search.search(word,company.id,page)).items.length,0);
    });
    await t.test("security mail precedes a bulk backlog without starving operational mail", async () => {
      await database.outboundMail.deleteMany();
      const envelope = (subject:string,security=false) => sealData(JSON.stringify({to:"priority@example.invalid",subject,body:security?"/reset-password?token=test":"Booking update",classification:security?"SECURITY":"OPERATIONAL"}),"mail-outbox");
      await database.outboundMail.createMany({data:Array.from({length:120},(_,i)=>({envelope:envelope(`ordinary${i}`),classification:"OPERATIONAL",priority:0,expiresAt:new Date(Date.now()+600000),nextAttemptAt:new Date(0)}))});
      await database.outboundMail.createMany({data:Array.from({length:8},(_,i)=>({envelope:envelope(`security${i}`,true),classification:"SECURITY",priority:100,expiresAt:new Date(Date.now()+600000)}))});
      const subjects:string[]=[];
      await deliverQueuedMail(async message=>{subjects.push(message.subject)},5);
      assert.ok(subjects.slice(0,4).every(subject=>subject.startsWith("security")));
      assert.ok(subjects[4]?.startsWith("ordinary"));
      await database.outboundMail.deleteMany();
      const expiry=new Date(Date.now()+120000);
      const legacy=await database.outboundMail.create({data:{envelope:envelope("legacy-security",true),expiresAt:expiry}});
      await deliverQueuedMail(async message=>{assert.equal(message.subject,"legacy-security")},1);
      const sent=await database.outboundMail.findUniqueOrThrow({where:{id:legacy.id}});
      assert.equal(sent.priority,100); assert.equal(sent.expiresAt.getTime(),expiry.getTime()); assert.equal(sent.status,"SENT");
    });
    await t.test("bounded search retains reference ranking and complete stable pagination", async () => {
      const q=`priority${randomUUID().replaceAll('-','').slice(0,12)}`;
      const common={partnerCompanyId:company.id,adultCount:1,leadGuestName:q,createdByUserId:admin.id,updatedByUserId:admin.id};
      const rows=await database.booking.createManyAndReturn({data:Array.from({length:35},()=>({...common}))});
      const exact=await database.booking.create({data:{...common,partnerReference:q}});
      const prefix=await database.booking.create({data:{...common,officialReference:q+'-prefix'}});
      const search=new SearchService(),ids:string[]=[];let cursor:string|null=null;
      do {const page:{items:readonly {id:string}[];nextCursor:string|null}=await search.search(q,company.id,{kind:"BOOKING",limit:7,cursor});ids.push(...page.items.map(row=>row.id));cursor=page.nextCursor;}while(cursor);
      assert.equal(ids[0],exact.id);assert.equal(ids[1],prefix.id);assert.equal(ids.length,37);assert.equal(new Set(ids).size,37);
      assert.deepEqual(new Set(ids),new Set([...rows.map(row=>row.id),exact.id,prefix.id]));
    });
    await t.test("optimized approval totals match visible rows and retain tenant/assignment restrictions", async () => {
      const amend=await booking(new Date(at.getTime()+86400000),ready);
      await database.bookingAmendment.create({data:{bookingId:amend.id,bookingVersion:amend.version,proposedFields:{pickupHotelName:"Updated hotel"},requestedById:admin.id,requestedByName:admin.name,requestReason:"Regression amendment awaiting review"}});
      const cancel=await booking(new Date(at.getTime()+86400000),ready);
      await database.bookingExceptionCase.create({data:{bookingId:cancel.id,kind:"CANCELLATION",status:"PENDING",requestedById:admin.id,requestNote:"Regression cancellation awaiting review",proposedAmount:0,currencyCode:"USD",policySnapshot:{}}});
      await database.booking.create({data:{partnerCompanyId:other.id,approvalStatus:"SUBMITTED",adultCount:1,createdByUserId:admin.id,updatedByUserId:admin.id}});
      const service=new BookingLifecycleService();
      for(const scope of [null,company.id,other.id]){
        const page=await service.cursorPage(scope,null,100,true,{tab:"ALL",status:"ALL"});
        assert.equal(page.total,page.items.length);
        const filtered=await service.cursorPage(scope,null,100,true,{createdFrom:"2000-01-01"});
        assert.equal(page.total,filtered.total);
      }
      const staff=await database.user.findFirstOrThrow({where:{name:"Assigned staff",partnerCompanyId:company.id}});
      await database.bookingStaffAssignment.create({data:{bookingId:amend.id,userId:staff.id,assignedByUserId:admin.id}});
      const context={userId:staff.id,applicationRole:"PARTNER_STAFF" as const,workspace:"PARTNER" as const,partnerCompanyId:company.id,owner:false,role:null,permissions:["bookings.view","approvals.view"],bookingScope:"ASSIGNED" as const,accessExpiresAt:null,suspended:false,expired:false,mustChangePassword:false,emailVerified:true,mfaRequired:false};
      const page=await requestAccess.run(context,()=>service.cursorPage(company.id,null,100,true));
      assert.equal(page.total,1);assert.deepEqual(page.items.map(item=>item.id),[amend.id]);
      assert.equal(await requestAccess.run(context,()=>countDefaultApprovalQueue(other.id)),0);
    });
    await t.test("worker check detects cleanup and notification failures and delayed security mail", async () => {
      const names=["smtp_outbox","payment_reminders","receipt_cleanup","auth_rate_cleanup","financial_integrity","booking_operational_completion","product_image_cleanup","booking_document_cleanup","booking_operational_notifications","booking_readiness_deadlines","storage_maintenance"];
      for(const name of names)await database.operationalJobState.upsert({where:{name},create:{name,status:"COMPLETED",startedAt:new Date(),finishedAt:new Date()},update:{status:"COMPLETED",startedAt:new Date(),finishedAt:new Date()}});
      const invoke=()=>spawnSync(process.execPath,["--import","tsx","src/scripts/check-operations.ts","--worker-only"],{encoding:"utf8",timeout:15000,env:{...process.env,FX_PROVIDER:"DISABLED",SMTP_HOST:""}});
      const shortLived=await database.outboundMail.create({data:{envelope:sealData(JSON.stringify({to:"check@example.invalid",subject:"Password recovery",body:"test"}),"mail-outbox"),classification:"SECURITY",priority:100,expiresAt:new Date(Date.now()+60000)}});
      const healthy=invoke();assert.equal(healthy.status,0,healthy.stdout+healthy.stderr);
      await database.operationalJobState.updateMany({where:{name:{in:["booking_document_cleanup","booking_operational_notifications"]}},data:{status:"FAILED"}});
      await database.outboundMail.update({where:{id:shortLived.id},data:{createdAt:new Date(Date.now()-45000)}});
      const failed=invoke();assert.equal(failed.status,1);
      assert.match(failed.stdout,/job:booking_document_cleanup/);assert.match(failed.stdout,/job:booking_operational_notifications/);assert.match(failed.stdout,/delayed_security_mail/);
    });
    await t.test("losing the job connection rolls back and fences the stale continuation", async () => {
      const control = new Pool({connectionString:url,max:1});
      await database.$executeRawUnsafe(`CREATE TABLE ${schema}.ownership_probe (id integer PRIMARY KEY)`);
      let ready!: (pid:number)=>void, resume!:()=>void, staleDone!:()=>void;
      const pidReady=new Promise<number>(resolve=>ready=resolve), continued=new Promise<void>(resolve=>staleDone=resolve);
      const key=9107;
      let staleBlocked=false;
      const job=runExclusiveDatabaseJob(url,key,async()=>{
        try {
          await database.$transaction(async tx=>{
            const [backend]=await tx.$queryRawUnsafe<{pid:number}[]>("SELECT pg_backend_pid()::int pid");
            const locks=await tx.$queryRawUnsafe<{held:boolean}[]>("SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=pg_backend_pid() AND locktype='advisory' AND classid=734001 AND objid=$1::oid) held",key);
            assert.equal(locks[0]?.held,true);
            await tx.$executeRawUnsafe(`INSERT INTO ${schema}.ownership_probe VALUES (1)`);
            ready(backend!.pid); await new Promise<void>(resolve=>resume=resolve);
          });
        } catch { /* expected physical connection loss */ }
        try { await database.$executeRawUnsafe(`INSERT INTO ${schema}.ownership_probe VALUES (2)`); }
        catch { staleBlocked=true; }
        finally { staleDone(); }
      });
      const rejected=assert.rejects(job,/ownership was lost/);
      try {
        const pid=await pidReady;
        await control.query("SELECT pg_terminate_backend($1)",[pid]);
        await rejected; resume(); await continued;
        assert.equal(staleBlocked,true);
        assert.equal((await database.$queryRawUnsafe<unknown[]>(`SELECT * FROM ${schema}.ownership_probe`)).length,0);
        assert.equal((await runExclusiveDatabaseJob(url,key,async()=>database.$executeRawUnsafe(`INSERT INTO ${schema}.ownership_probe VALUES (3)`))).acquired,true);
        assert.equal((await database.$queryRawUnsafe<unknown[]>(`SELECT * FROM ${schema}.ownership_probe`)).length,1);
      } finally { resume?.(); await control.end(); }
    });
  } finally { await closeSearchDatabase(); await database.$disconnect(); }
});
