import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
if (!process.env["TEST_DATABASE_URL"] || !/^fp_test_[a-z0-9_]+$/.test(new URL(process.env["TEST_DATABASE_URL"]).searchParams.get("schema") ?? "")) throw Error("An isolated test database is required.");
import { database as db } from "../../database.js";
import { BookingExceptionService } from "./booking-exception-workflow.service.js";
import { BookingLifecycleService } from "./booking-lifecycle.service.js";
import { BookingStatusCorrectionService } from "./booking-status-correction.service.js";
import { decisionCharge, money } from "./booking-cancellation-policy.js";
import { requestAccess } from "../../access-context.js";
import { readCancellationReview } from "./booking-cancellation-review.js";

test("Booking audit regressions: scoped search, cancelled guests, reviewed fees and cancellation concurrency", async t => {
  t.after(async () => {
    await db.$disconnect();
  });
  const tag = randomUUID().replaceAll("-", "").toUpperCase();
  const company = await db.partnerCompany.create({ data: { legalName: `Audit ${tag}`, status: "ACTIVE" } });
  const admin = await db.user.create({ data: { name: "Booking audit owner", email: `audit-admin-${tag}@example.invalid`.toLowerCase(), role: "PLATFORM_ADMIN" } });
  const partner = await db.user.create({ data: { name: "Booking audit partner", email: `audit-partner-${tag}@example.invalid`.toLowerCase(), role: "PARTNER_ADMIN", partnerCompanyId: company.id } });
  const category = await db.productCategory.create({ data: { code: `AUDIT_${tag}`, name: "Booking audit" } });
  const now = new Date();
  // The late-cancellation fixtures start in six hours. Keep their operating
  // schedule aligned so restoration is not closed by an unrelated 09:00 cutoff.
  const lateStartTime = new Date(now.getTime() + 6 * 3600000).toISOString().slice(11, 16);
  const product = await db.product.create({ data: { code: `AUDIT_${tag}`, name: "Booking audit tour", categoryId: category.id,
    status: "PUBLISHED", bookingUnit: "PER_PERSON", serviceLocation: "Cairo", durationMinutes: 120, guideLanguageMode: "NONE",
    operatingSeasons: { create: { startDate: new Date("2020-01-01"), endDate: new Date("2099-12-31"), weekdays: [0,1,2,3,4,5,6] } },
    availabilityPolicy: { create: { serviceMode: "DATE_ONLY", timeZone: "UTC", localStartTime: lateStartTime, capacityMode: "UNLIMITED" } } } });
  const exceptions = new BookingExceptionService(), lifecycle = new BookingLifecycleService(), corrections = new BookingStatusCorrectionService();
  async function booking(late = false, infants = 0, version = 0, policyPercent = "50.00", rate = "1", currency = "USD") {
    const start = new Date(now.getTime() + (late ? 6 : 120) * 3600000), date = new Date(start.toISOString().slice(0, 10));
    return db.booking.create({ data: { partnerCompanyId: company.id, productId: product.id, approvalStatus: "CONFIRMED",
      adultCount: 2, childCount: 0, infantCount: infants, version,
      serviceDate: date, serviceStartsAt: start, serviceEndsAt: new Date(start.getTime() + 2 * 3600000),
      officialReference: `FP-AUD-${randomUUID().slice(0, 12)}`, businessRulesVersion: 2, pickupHotelName: "Audit hotel", roomNumber: "101",
      customerCurrencyCode: "USD", settlementCurrencyCode: currency, createdByUserId: partner.id, updatedByUserId: partner.id,
      commercialSnapshot: { create: { baseUsdAmount: (200 / Number(rate)).toFixed(2), addonUsdAmount: "0", discountUsdAmount: "0", finalUsdAmount: (200 / Number(rate)).toFixed(2),
        settlementAmount: "200", settlementCurrencyCode: currency, unitsPerUsd: rate, confirmedByUserId: admin.id,
        details: { travelerCounts: { adultCount: 2, childCount: 0, infantCount: infants }, requirements: { documents: [], hotelName: true, roomNumber: true },
          exceptionPolicy: { serviceStartsAt: start.toISOString(), rules: [{ kind: "CANCELLATION", minimumHoursBeforeService: 0, chargeKind: "PERCENTAGE", chargeValue: policyPercent }] },
          lines: [{ kind: "BASE", code: "ADULT", quantity: 2, amountUsd: (100 / Number(rate)).toFixed(2), totalUsd: (200 / Number(rate)).toFixed(2) },
            { kind: "BASE", code: "INFANT", quantity: infants, amountUsd: "0.00", totalUsd: "0.00" }] } } },
      capacityReservation: { create: { productId: product.id, serviceDate: date, capacityMode: "UNLIMITED", units: 2 + infants, status: "CONFIRMED" } } } });
  }
  await t.test("searching Confirmed bookings works for Admin and Partner", async () => {
    const row = await booking();
    for (const scope of [null, company.id]) {
      const all = await lifecycle.unifiedPage(scope, null, 25, { search: row.officialReference! });
      assert.equal(all.order.includes(row.id), true);
      assert.deepEqual((await lifecycle.unifiedPage(scope, null, 25, { search: row.officialReference!, status: "CONFIRMED" })).order, [row.id]);
    }
  });
  await t.test("zero-price infant cancellation retains partial and restoration indicators", async () => {
    const row = await booking(false, 1);
    await exceptions.request(row.id, null, "CANCELLATION", admin.id, "Cancel the free infant only for the audit.", undefined, now, undefined,
      { travelerOrdinals: [2], expectedVersion: row.version }, undefined, undefined, undefined, row.version);
    const current = await db.booking.findUniqueOrThrow({ where: { id: row.id } });
    assert.equal(current.infantCount, 0); assert.equal(current.cancelledEntitlementAmount.toFixed(2), "0.00");
    const list = await lifecycle.unifiedPage(company.id, null, 25, { search: row.officialReference! });
    const projected = list.submitted.find(item => item.id === row.id)!;
    assert.equal(projected.isPartiallyCancelled, true);
    assert.equal(projected.canRequestRestoration, true);
    const context = await corrections.context(row.id, company.id, partner.id, now);
    assert.equal(context.canRequestRestoration, true); assert.equal(context.cases[0]!.travelers.length, 1);
    const input = { operation: "RESTORE_GUESTS" as const, targetStatus: "CONFIRMED" as const, expectedVersion: current.version,
      restorations: [{caseId:context.cases[0]!.id,travelerKeys:context.cases[0]!.travelers.map(guest=>guest.key)}] };
    const reviewed = await corrections.preview(row.id,null,admin.id,input,now);
    assert.equal(reviewed.canCommit,true,reviewed.blockers.join(" "));
    await corrections.correct(row.id,admin.id,{...input,previewToken:reviewed.previewToken,requestId:randomUUID(),reason:"Restore the previously cancelled free infant."},now);
    const refreshed = await lifecycle.unifiedPage(company.id,null,25,{search:row.officialReference!});
    assert.equal(refreshed.submitted[0]?.isPartiallyCancelled,false);
    assert.equal(refreshed.submitted[0]?.infantCount,1);
  });
  await t.test("assigned staff visibility is applied before search pagination", async () => {
    const needle = `staffaudit${tag}`;
    const staffRole = await db.accessRole.create({ data: { workspace: "PARTNER", partnerCompanyId: company.id, name: `Audit assigned ${tag}`,
      permissions: ["bookings.view"], bookingScope: "ASSIGNED" } });
    const staff = await db.user.create({ data: { name: "Assigned audit staff", email: `staff-${tag}@example.invalid`.toLowerCase(),
      role: "PARTNER_STAFF", partnerCompanyId: company.id, emailVerified: true, accessRoleId: staffRole.id } });
    await db.booking.createMany({ data: Array.from({ length: 30 }, (_, index) => ({ partnerCompanyId: company.id, productId: product.id,
      officialReference: `AAA-${tag}-${index}`, leadGuestName: needle, approvalStatus: "SUBMITTED" as const,
      createdByUserId: partner.id, updatedByUserId: partner.id })) });
    const assigned = await db.booking.create({ data: { partnerCompanyId: company.id, productId: product.id,
      officialReference: `ZZZ-${tag}`, leadGuestName: needle, approvalStatus: "SUBMITTED", createdByUserId: partner.id, updatedByUserId: partner.id,
      staffAssignments: { create: { userId: staff.id, assignedByUserId: admin.id } } } });
    const access = { userId: staff.id, applicationRole: "PARTNER_STAFF" as const, workspace: "PARTNER" as const,
      partnerCompanyId: company.id, owner: false, role: null, permissions: ["bookings.view"], bookingScope: "ASSIGNED" as const,
      accessExpiresAt: null, suspended: false, expired: false, mustChangePassword: false, emailVerified: true, mfaRequired: false };
    const page = await requestAccess.run(access, () => lifecycle.unifiedPage(company.id, null, 25, { search: needle }));
    assert.equal(page.total, 1); assert.deepEqual(page.order, [assigned.id]); assert.equal(page.nextCursor, null);
    const exact = await requestAccess.run(access, () => lifecycle.unifiedPage(company.id, null, 25, { search: assigned.officialReference! }));
    assert.deepEqual(exact.order, [assigned.id]);
  });
  await t.test("an old cancellation withdrawal cannot withdraw a replacement request", async () => {
    const row = await booking(true);
    const first = await exceptions.request(row.id, company.id, "CANCELLATION", partner.id, "Please cancel the first adult traveler.", undefined, now, undefined,
      { travelerOrdinals: [0], expectedVersion: row.version });
    await exceptions.withdraw(row.id, company.id, partner.id, "Withdraw the original request before replacement.", {caseId:first.id,expectedVersion:row.version});
    const second = await exceptions.request(row.id, company.id, "CANCELLATION", partner.id, "Please cancel the second adult traveler instead.", undefined, now, undefined,
      { travelerOrdinals: [1], expectedVersion: row.version });
    await assert.rejects(exceptions.withdraw(row.id, company.id, partner.id, "Stale browser intends to withdraw the original request.", {caseId:first.id,expectedVersion:row.version}), /request changed/);
    assert.equal((await db.bookingExceptionCase.findUniqueOrThrow({where:{id:second.id}})).status,"PENDING");
    const staleWithdrawal = {id:first.id};
  });
  await t.test("Partner cancellation requires the reviewed version", async () => {
    const row = await booking(true, 0, 7);
    await assert.rejects(exceptions.request(row.id, company.id, "CANCELLATION", partner.id, "Cancel the whole booking without a reviewed version."), /reviewed booking version/);
    const request = await exceptions.request(row.id, company.id, "CANCELLATION", partner.id, "Cancel the whole booking with the reviewed version.",undefined,now,undefined,undefined,undefined,undefined,undefined,row.version);
    assert.equal(request.status, "PENDING"); assert.equal(request.affectedAdultCount, 2);
  });
  await t.test("Financial oracle: backend calculates entitlement, affected guest counts and frozen FX correctly", async () => {
    assert.equal(money(decisionCharge({ mode: "PERCENTAGE", value: "50" }, 5000n, 20000n, "1", { adultCount: 1, childCount: 0, infantCount: 0 })), "100.00");
    assert.equal(money(decisionCharge({ mode: "FIXED", value: "10" }, 5000n, 20000n, "1", { adultCount: 1, childCount: 0, infantCount: 0 })), "10.00");
    assert.equal(money(decisionCharge({ mode: "AGE_FEES", adultFeeUsd: "10" }, 5000n, 20000n, "2", { adultCount: 1, childCount: 0, infantCount: 0 })), "20.00");
  });
  await t.test("Fee revision impact: a 50 percent revision really posts 100 on 200 entitlement despite a 50 policy fee", async () => {
    const row = await booking(true, 0, 0, "25.00");
    const cancelled = await exceptions.request(row.id, null, "CANCELLATION", admin.id, "Audit owner cancels under the frozen policy.", undefined, now,
      undefined, undefined, { mode: "POLICY" }, undefined, undefined, row.version);
    assert.equal(cancelled.proposedAmount.toFixed(2), "50.00"); assert.equal(cancelled.affectedEntitlementAmount?.toFixed(2), "200.00");
    const { BookingCancellationRevisionService } = await import("./booking-cancellation-revision.service.js");
    const current = await db.booking.findUniqueOrThrow({ where: { id: row.id } });
    const reviewed = await readCancellationReview(row.id,null,{mode:"REVISE",caseId:cancelled.id,expectedVersion:current.version,fee:{mode:"PERCENTAGE",value:"50"}});
    assert.equal(reviewed.entitlement,"200.00");assert.equal(reviewed.policyFee,"50.00");assert.equal(reviewed.finalFee,"100.00");
    await assert.rejects(new BookingCancellationRevisionService().revise(row.id,admin.id,"FEE_EDIT",{caseId:cancelled.id,expectedVersion:current.version,requestId:randomUUID(),reason:"Do not accept a fee different from the reviewed amount.",fee:{mode:"PERCENTAGE",value:"90"},reviewToken:reviewed.reviewToken}),/review changed or expired/);
    await new BookingCancellationRevisionService().revise(row.id, admin.id, "FEE_EDIT", { caseId: cancelled.id, expectedVersion: current.version,
      requestId: randomUUID(), reason: "Audit owner selects fifty percent of the cancelled tour.", fee: { mode: "PERCENTAGE", value: "50" }, reviewToken:reviewed.reviewToken }, now);
    const saved = await db.bookingExceptionCase.findUniqueOrThrow({ where: { id: cancelled.id } });
    assert.equal(saved.finalAmount?.toFixed(2), "100.00");
    const entries = await db.ledgerEntry.findMany({ where: { bookingId: row.id } });
    const net = entries.reduce((sum, entry) => sum + BigInt(entry.signedAmount.mul(100).toFixed(0)), 0n);
    assert.equal(net, 10000n);
  });
  await t.test("pending decisions review affected guests only and reject a changed reviewed fee atomically",async()=>{
    const row=await booking(true);
    const pending=await exceptions.request(row.id,company.id,"CANCELLATION",partner.id,"One adult can no longer attend.",undefined,now,undefined,{travelerOrdinals:[0],expectedVersion:row.version});
    const before=JSON.stringify(await db.booking.findUniqueOrThrow({where:{id:row.id}}));
    const input={mode:"DECIDE" as const,caseId:pending.id,expectedVersion:row.version,fee:{mode:"FIXED" as const,value:"10"}};
    const reviewed=await readCancellationReview(row.id,null,input);
    assert.equal(reviewed.entitlement,"100.00");assert.equal(reviewed.counts.adultCount,1);assert.equal(reviewed.finalFee,"10.00");
    assert.equal(JSON.stringify(await db.booking.findUniqueOrThrow({where:{id:row.id}})),before);
    assert.equal(await db.ledgerEntry.count({where:{bookingId:row.id}}),0);
    await assert.rejects(exceptions.decide(row.id,admin.id,"OVERRIDE","Reject a fee different from the review.",null,{mode:"FIXED",value:"20"},{caseId:pending.id,expectedVersion:row.version,reviewToken:reviewed.reviewToken}),/review changed or expired/);
    assert.equal(JSON.stringify(await db.booking.findUniqueOrThrow({where:{id:row.id}})),before);
    await exceptions.decide(row.id,admin.id,"OVERRIDE","Apply the exact reviewed per-person fee.",null,input.fee,{caseId:pending.id,expectedVersion:row.version,reviewToken:reviewed.reviewToken});
    assert.equal((await db.bookingExceptionCase.findUniqueOrThrow({where:{id:pending.id}})).finalAmount?.toFixed(2),"10.00");
    assert.equal((await db.booking.findUniqueOrThrow({where:{id:row.id}})).adultCount,1);
  });
  await t.test("new cancellation reviews bind selected guests, fees and versions before mutation",async()=>{
    const row=await booking(true),input={mode:"REQUEST" as const,expectedVersion:row.version,fee:{mode:"CUSTOM" as const,value:"25"},selection:{travelerOrdinals:[0],expectedVersion:row.version},extraServiceCancellations:{}};
    const reviewed=await readCancellationReview(row.id,null,input);
    await assert.rejects(exceptions.request(row.id,null,"CANCELLATION",admin.id,"Use a different guest with an old review.",undefined,now,undefined,{...input.selection,travelerOrdinals:[1]},input.fee,undefined,undefined,row.version,{},reviewed.reviewToken),/review changed or expired/);
    assert.equal(await db.bookingExceptionCase.count({where:{bookingId:row.id}}),0);
    const saved=await exceptions.request(row.id,null,"CANCELLATION",admin.id,"Apply the exact reviewed cancellation.",undefined,now,undefined,input.selection,input.fee,undefined,undefined,row.version,{},reviewed.reviewToken);
    assert.equal(saved.finalAmount?.toFixed(2),"25.00");
  });
  await t.test("all fee modes review against entitlement, affected counts and the frozen case exchange rate",async()=>{
    const row=await booking(true,0,0,"50.00","2","EUR"), pending=await exceptions.request(row.id,company.id,"CANCELLATION",partner.id,"Cancel one adult under the accepted tour terms.",undefined,now,undefined,{travelerOrdinals:[0],expectedVersion:row.version});
    const modes=[
      [{mode:"POLICY"},"50.00"],[{mode:"FREE"},"0.00"],[{mode:"FIXED",value:"10"},"10.00"],
      [{mode:"CUSTOM",value:"15"},"15.00"],[{mode:"PERCENTAGE",value:"25"},"25.00"],
      [{mode:"FULL"},"100.00"],[{mode:"REDUCTION",value:"5"},"45.00"],
      [{mode:"AGE_FEES",adultFeeUsd:"10",childFeeUsd:"99",infantFeeUsd:"99"},"20.00"],
    ] as const;
    const before=JSON.stringify(await db.booking.findUniqueOrThrow({where:{id:row.id}}));
    for(const [fee,expected] of modes){
      const review=await readCancellationReview(row.id,null,{mode:"DECIDE",caseId:pending.id,expectedVersion:row.version,fee});
      assert.equal(review.finalFee,expected); assert.equal(review.counts.adultCount,1);assert.equal(review.entitlement,"100.00");assert.equal(review.unitsPerUsd,"2.00000000");
    }
    assert.equal(JSON.stringify(await db.booking.findUniqueOrThrow({where:{id:row.id}})),before);
    assert.equal(await db.ledgerEntry.count({where:{bookingId:row.id}}),0);
    const fee={mode:"AGE_FEES" as const,adultFeeUsd:"10"}, review=await readCancellationReview(row.id,null,{mode:"DECIDE",caseId:pending.id,expectedVersion:row.version,fee});
    await assert.rejects(exceptions.decide(row.id,admin.id,"OVERRIDE","Do not accept a forged cancellation review.",null,fee,{caseId:pending.id,expectedVersion:row.version,reviewToken:review.reviewToken+"forged"}),/review changed or expired/);
    await assert.rejects(readCancellationReview(row.id,company.id,{mode:"DECIDE",caseId:pending.id,expectedVersion:row.version,fee}),/Partners can review a new cancellation request only/);
    await exceptions.decide(row.id,admin.id,"OVERRIDE","Use the frozen two-units exchange rate.",null,fee,{caseId:pending.id,expectedVersion:row.version,reviewToken:review.reviewToken});
    assert.equal((await db.bookingExceptionCase.findUniqueOrThrow({where:{id:pending.id}})).finalAmount?.toFixed(2),"20.00");
  });
  await t.test("fee revisions after partial restoration review only the guests and value still cancelled",async()=>{
    const row=await booking(true), cancelled=await exceptions.request(row.id,null,"CANCELLATION",admin.id,"Cancel both guests under the accepted policy.",undefined,now,undefined,undefined,{mode:"POLICY"},undefined,undefined,row.version);
    const context=await corrections.context(row.id,null,admin.id,now), current=await db.booking.findUniqueOrThrow({where:{id:row.id}});
    const fields={operation:"RESTORE_GUESTS" as const,targetStatus:"CONFIRMED" as const,expectedVersion:current.version,restorations:[{caseId:cancelled.id,travelerKeys:[context.cases[0]!.travelers[0]!.key]}]};
    const restoration=await corrections.preview(row.id,null,admin.id,fields,now);
    assert.equal(restoration.canCommit,true,restoration.blockers.join(" "));
    await corrections.correct(row.id,admin.id,{...fields,previewToken:restoration.previewToken,requestId:randomUUID(),reason:"Restore one adult and retain the other cancellation."},now);
    const restored=await db.booking.findUniqueOrThrow({where:{id:row.id}});
    const fee={mode:"FIXED" as const,value:"10"}, review=await readCancellationReview(row.id,null,{mode:"REVISE",caseId:cancelled.id,expectedVersion:restored.version,fee});
    assert.equal(review.counts.adultCount,1);assert.equal(review.entitlement,"100.00");assert.equal(review.policyFee,"50.00");assert.equal(review.finalFee,"10.00");
    const {BookingCancellationRevisionService}=await import("./booking-cancellation-revision.service.js");
    await new BookingCancellationRevisionService().revise(row.id,admin.id,"FEE_EDIT",{caseId:cancelled.id,expectedVersion:restored.version,fee,requestId:randomUUID(),reviewToken:review.reviewToken,reason:"Revise only the remaining cancelled adult fee."},now);
    assert.equal((await db.bookingExceptionCase.findUniqueOrThrow({where:{id:cancelled.id}})).finalAmount?.toFixed(2),"10.00");
  });
  await t.test("Authenticated HTTP: 101 guests support full cancellation and validation identifies invalid fields", async () => {
    const { auth } = await import("../../auth.js"), { createApp } = await import("../../app.js");
    const password = "Booking-audit-fictional-password-2026!", hash = await (await auth.$context).password.hash(password);
    for (const user of [admin, partner]) await db.account.create({ data: { accountId: user.id, userId: user.id, providerId: "credential", password: hash } });
    await db.user.updateMany({ where: { id: { in: [admin.id, partner.id] } }, data: { emailVerified: true } });
    await db.productBasePrice.create({ data: { productId: product.id, chargeUnit: "ADULT", amount: "100", createdByUserId: admin.id } });
    const server = createApp({ rateLimiter: (_req, _res, next) => next() }).listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`, origin = process.env["WEB_ORIGIN"]!;
    try {
      async function login(email: string) {
        const response = await fetch(`${base}/api/auth/sign-in/email`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
        assert.equal(response.status, 200, await response.clone().text());
        return response.headers.getSetCookie().map(value => value.split(";", 1)[0]).join("; ");
      }
      const partnerCookie = await login(partner.email), adminCookie = await login(admin.email);
      const post = (path: string, cookie: string, body: unknown) => fetch(base + path, { method: "POST", headers: { cookie, origin, "content-type": "application/json" }, body: JSON.stringify(body) });
      const draftInput = { productId: product.id, serviceDate: new Date(now.getTime() + 5 * 86400000).toISOString().slice(0,10), departureLocalTime: null,
        adultCount: 101, childCount: 0, infantCount: 0, leadGuestName: "Audit large group", leadGuestPhone: "+48123456789", leadGuestEmail: null,
        partnerReference: null, notes: null, customerCurrencyCode: null, customerSellingAmount: null, settlementCurrencyCode: "USD", pickupHotelName: "Audit hotel" };
      const draftResponse = await post("/api/partner/bookings/drafts", partnerCookie, draftInput);
      assert.equal(draftResponse.status, 201, await draftResponse.clone().text());
      const draft = (await draftResponse.json() as { data: { id: string; version: number } }).data;
      const submittedResponse = await post(`/api/partner/bookings/drafts/${draft.id}/submit`, partnerCookie, { version: draft.version, acknowledgeDuplicate: true, fundingSource: "ACCOUNT" });
      assert.equal(submittedResponse.status, 200, await submittedResponse.clone().text());
      const submitted = (await submittedResponse.json() as { data: { version: number } }).data;
      const confirmation = await post(`/api/platform/bookings/submitted/${draft.id}/confirm`, adminCookie, { expectedVersion: submitted.version });
      assert.equal(confirmation.status, 200, await confirmation.clone().text());
      const saved = await db.booking.findUniqueOrThrow({ where: { id: draft.id } });
      assert.equal(saved.adultCount, 101); assert.equal(saved.approvalStatus, "CONFIRMED");
      const cancellation = await post(`/api/partner/bookings/submitted/${draft.id}/cancellation-preview`, partnerCookie,
        { selection: { travelerOrdinals: Array.from({ length: 101 }, (_, i) => i), expectedVersion: saved.version } });
      assert.equal(cancellation.status, 200, await cancellation.clone().text());
      assert.equal((await cancellation.json() as {data:{counts:{adultCount:number}}}).data.counts.adultCount,101);
      const invalid = await post("/api/partner/bookings/drafts", partnerCookie, { ...draftInput, adultCount: -1 });
      const invalidBody = await invalid.json() as { message: string; issues: {path:string;message:string}[] };
      assert.equal(invalid.status,400);assert.match(invalidBody.message,/Adult count must be a whole number/);assert.equal(invalidBody.issues[0]?.path,"adultCount");
        } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
  });
});
