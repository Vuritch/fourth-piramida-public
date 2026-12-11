import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { database as db } from "../../database.js";
import { requestAccess } from "../../access-context.js";
import { ReportService, reportCsv, reportRange } from "./report.service.js";
import type { AccessContext } from "@fourth-piramida/access";
const url = process.env["TEST_DATABASE_URL"];
const schema = url ? new URL(url).searchParams.get("schema") : null;

test("reports preserve cancellation/readiness states, free partial cancellations, restorations and assigned scope across batches", {skip:!schema || !/^fp_test_[a-z0-9_]+$/.test(schema)}, async t => {
  t.after(() => db.$disconnect());
  const tag = randomUUID();
  const company = await db.partnerCompany.create({data:{legalName:`Report statuses ${tag}`,status:"ACTIVE"}});
  const other = await db.partnerCompany.create({data:{legalName:`Report outsider ${tag}`,status:"ACTIVE"}});
  const role = await db.accessRole.create({data:{name:`Report staff ${tag}`,workspace:"PARTNER",partnerCompanyId:company.id,bookingScope:"ASSIGNED",permissions:["bookings.view","reports.view"]}});
  const staff = await db.user.create({data:{name:"Report staff",email:`report-${tag}@example.invalid`,role:"PARTNER_STAFF",partnerCompanyId:company.id,accessRoleId:role.id}});
  const actor = await db.user.create({data:{name:"Report reviewer",email:`report-admin-${tag}@example.invalid`,role:"PLATFORM_ADMIN"}});
  const common={createdByUserId:actor.id,updatedByUserId:actor.id}; const day = "2040-02-29",serviceDate = new Date(day);
  await db.booking.createMany({data:Array.from({length:501},()=>({...common,partnerCompanyId:company.id,serviceDate,approvalStatus:"DRAFT" as const,adultCount:1}))});
  const active = await db.booking.create({data:{...common,partnerCompanyId:company.id,serviceDate,approvalStatus:"CONFIRMED",adultCount:2,readinessStatus:"READY"}});
  const full = await db.booking.create({data:{...common,partnerCompanyId:company.id,serviceDate,approvalStatus:"CONFIRMED",exceptionStatus:"CANCELLED",adultCount:2}});
  await db.booking.create({data:{...common,partnerCompanyId:company.id,serviceDate,approvalStatus:"CONFIRMED",exceptionStatus:"NO_SHOW",adultCount:1}});
  const partial = await db.booking.create({data:{...common,partnerCompanyId:company.id,serviceDate,approvalStatus:"CONFIRMED",adultCount:1}});
  const restored = await db.booking.create({data:{...common,partnerCompanyId:company.id,serviceDate,approvalStatus:"CONFIRMED",adultCount:2}});
  await db.booking.create({data:{...common,partnerCompanyId:company.id,serviceDate,approvalStatus:"CONFIRMED",completionStatus:"COMPLETED",readinessStatus:"NOT_READY",adultCount:1}});
  for (const row of [partial,restored]) {
    const cancellation = await db.bookingExceptionCase.create({data:{bookingId:row.id,kind:"CANCELLATION",status:"WAIVED",requestNote:"Free guest cancellation",proposedAmount:"0",finalAmount:"0",currencyCode:"USD",policySnapshot:{},affectedAdultCount:1,requestedById:actor.id,decidedById:actor.id,decidedAt:new Date(),decisionReason:"Approved free cancellation"}});
    if (row.id === restored.id) await db.bookingStatusCorrection.create({data:{requestId:randomUUID(),requestHash:"a".repeat(64),bookingId:row.id,actorId:actor.id,operation:"RESTORE_GUESTS",targetStatus:"CONFIRMED",reason:"Restore the previously removed guest",before:{},after:{allocations:[{caseId:cancellation.id,travelerKeys:["adult:1"]}]}}});
  }
  await db.booking.createMany({data:[{...common,partnerCompanyId:other.id,serviceDate,adultCount:9},{...common,partnerCompanyId:company.id,serviceDate:new Date("2040-03-01"),adultCount:9},{...common,partnerCompanyId:company.id,serviceDate:new Date("2040-02-28"),adultCount:9}]});
  await db.bookingStaffAssignment.createMany({data:[partial,full].map(row=>({bookingId:row.id,userId:staff.id,assignedByUserId:actor.id}))});
  const service = new ReportService(),filter={from:day,to:day,partnerCompanyId:company.id};
  const report = await service.summary(filter);
  assert.equal(report.bookingStates.reduce((sum,row)=>sum+row.count,0),507);
  assert.equal(report.bookingStates.find(row=>row.cancellationStatus === "FULL")?.count,1);
  assert.equal(report.bookingStates.find(row=>row.cancellationStatus === "PARTIAL")?.count,1);
  assert.equal(report.bookingStates.find(row=>row.exceptionStatus === "NO_SHOW")?.count,1);
  assert.ok(report.bookingStates.some(row=>row.completionStatus === "COMPLETED" && row.readinessStatus === "NOT_READY"));
  assert.equal(report.bookingStates.find(row=>row.exceptionStatus === "NONE" && row.approvalStatus === "CONFIRMED" && row.readinessStatus === "PENDING" && row.cancellationStatus === "NONE")?.passengers,2);
  const context:AccessContext={userId:staff.id,applicationRole:"PARTNER_STAFF",workspace:"PARTNER",partnerCompanyId:company.id,owner:false,role:null,permissions:role.permissions,bookingScope:"ASSIGNED",accessExpiresAt:null,suspended:false,expired:false,mustChangePassword:false,emailVerified:true,mfaRequired:false};
  const scoped = await requestAccess.run(context,()=>service.summary(filter));
  assert.equal(scoped.bookingStates.reduce((sum,row)=>sum+row.count,0),2);
  assert.deepEqual(scoped.originalB2bByCurrency,[]);assert.deepEqual(scoped.closingBalances,[]);
  const csv=reportCsv(scoped);assert.match(csv,/"exception_status","readiness_status","cancellation_status"/);assert.match(csv,/"CANCELLED","PENDING","FULL"/);assert.match(csv,/"NONE","PENDING","PARTIAL"/);assert.ok(csv.includes(`"filter","service_date_from","","","","${day}"`));
  assert.throws(()=>reportRange({...filter,from:"2040-03-01"}),/end date must be on or after/);
  assert.equal(active.readinessStatus,"READY");
});
