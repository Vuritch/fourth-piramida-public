import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env["TEST_DATABASE_URL"];
test("collection confirmations preserve permissions, proof, money and atomic decisions", { skip: !url || !/^fp_test_/.test(new URL(url).searchParams.get("schema") ?? "") }, async t => {
  process.env["DATABASE_URL"] = url!;
  const { database: db } = await import("../../database.js");
  const { CollectionConfirmationService } = await import("./collection-confirmation.service.js");
  const { BookingCompletionService } = await import("./booking-completion.service.js");
  const { recordAutomaticCompletionCollection } = await import("./automatic-collection.js");
  const { paymentInstructions } = await import("./payment-instructions.js");
  const admin = await db.user.create({ data: { name: "Confirmation Admin", email: `confirm-${randomUUID()}@example.invalid`, role: "PLATFORM_ADMIN", emailVerified: true } });
  const company = await db.partnerCompany.create({ data: { legalName: "Confirmation fictional agency", status: "ACTIVE" } });
  const other = await db.partnerCompany.create({ data: { legalName: "Other fictional agency", status: "ACTIVE" } });
  const partner = await db.user.create({ data: { name: "Confirming partner", email: `confirm-${randomUUID()}@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: company.id, emailVerified: true } });
  const method = await db.paymentMethod.create({ data: { code: `CONF_${randomUUID().slice(0,8).toUpperCase()}`, name: "Fictional cash", createdByUserId: admin.id } });
  const service = new CollectionConfirmationService(), completion = new BookingCompletionService();
  async function fixture() {
    const booking = await db.booking.create({ data: { partnerCompanyId: company.id, approvalStatus: "CONFIRMED", completionStatus: "COMPLETED",
      customerCollectionMode: "FOURTH_PIRAMIDA", customerSellingAmount: "150", expectedFpCollectionAmount: "150", customerCurrencyCode: "USD", settlementCurrencyCode: "USD",
      adultCount: 1, serviceStartsAt: new Date(Date.now()-7200000), serviceEndsAt: new Date(Date.now()-3600000), operationalCompletedAt: new Date(Date.now()-3600000),
      createdByUserId: admin.id, updatedByUserId: admin.id } });
    await db.bookingCommercialSnapshot.create({ data: { bookingId: booking.id, baseUsdAmount: "100", addonUsdAmount: "0", discountUsdAmount: "0", finalUsdAmount: "100",
      settlementAmount: "100", settlementCurrencyCode: "USD", unitsPerUsd: "1", confirmedByUserId: admin.id, details: {} } });
    const input = { bookingId: booking.id, actorId: admin.id, requestId: randomUUID(), collector: "FOURTH_PIRAMIDA" as const, kind: "PAYMENT" as const,
      amount: "50.00", currencyCode: "USD", methodCode: method.code, occurredAt: new Date(), reference: null, note: null, receiptId: null as string | null };
    return { booking, input };
  }
  try {
    await t.test("proposals are validated, idempotent and never assume the expected payment while pending", async () => {
      const { booking, input } = await fixture();
      await assert.rejects(service.create({ ...input, amount: "0" }));
      await assert.rejects(service.create({ ...input, currencyCode: "EUR" }), /customer selling currency/);
      const [one,two] = await Promise.all([service.create(input),service.create(input)]);
      assert.equal(one.request.id,two.request.id);
      await assert.rejects(service.create({ ...input, amount: "60" }), /different collection details/);
      assert.equal(await db.bookingCustomerCollection.count({ where: { bookingId: booking.id } }),0);
      await db.$transaction(tx=>recordAutomaticCompletionCollection(tx,booking.id,admin.id));
      assert.equal(await db.bookingCustomerCollection.count({ where: { bookingId: booking.id } }),0);
      const notices = await db.notification.findMany({ where: { sourceEntityId: one.request.id } });
      assert.equal(notices.length,1); assert.equal(notices[0]!.requiredPermission,"collections.view");
      assert.equal(notices[0]!.bookingId,booking.id);
      await assert.rejects(service.list(booking.id,other.id), /not found/);
      await assert.rejects(db.bookingCollectionConfirmationRequest.update({ where: { id:one.request.id },data:{amount:"500"} }), /immutable/);
      const approved = await Promise.all([service.approve(booking.id,one.request.id,company.id,partner.id),service.approve(booking.id,one.request.id,company.id,partner.id)]);
      assert.equal(approved[0]!.collection.id,approved[1]!.collection.id);
      assert.equal(approved[0]!.collection.recordedByUserId,admin.id);
      assert.equal(approved[0]!.request.approvedByUserId,partner.id);
      assert.equal(await db.bookingCustomerCollection.count({ where:{bookingId:booking.id} }),1);
      assert.equal((await completion.complete(booking.id,admin.id,"Verified actual partial collection after partner confirmation")).status,"COMPLETED");
      assert.equal((await db.ledgerEntry.aggregate({where:{bookingId:booking.id},_sum:{signedAmount:true}}))._sum.signedAmount?.toFixed(2),"50.00");
    });
    await t.test("only eligible company partners approve; only platform actors cancel", async () => {
      const { booking,input } = await fixture(), pending = await service.create(input);
      await assert.rejects(service.approve(booking.id,pending.request.id,company.id,admin.id),/authorized staff/);
      await assert.rejects(service.approve(booking.id,pending.request.id,other.id,partner.id),/not found/);
      await assert.rejects(service.cancel(booking.id,pending.request.id,partner.id),/authorized staff/);
      const role = await db.accessRole.create({ data:{workspace:"PARTNER",partnerCompanyId:company.id,name:"Confirmation observer",permissions:["bookings.view","collections.view"]} });
      const staff = await db.user.create({data:{name:"Confirmation reader",email:`confirm-${randomUUID()}@example.invalid`,role:"PARTNER_STAFF",partnerCompanyId:company.id,accessRoleId:role.id,emailVerified:true}});
      await assert.rejects(service.approve(booking.id,pending.request.id,company.id,staff.id),/authorized staff/);
      const cancelled=await service.cancel(booking.id,pending.request.id,admin.id);
      assert.equal(cancelled.request.status,"CANCELLED");
      assert.equal((await service.cancel(booking.id,pending.request.id,admin.id)).request.id,pending.request.id);
      await assert.rejects(service.approve(booking.id,pending.request.id,company.id,partner.id),/no longer pending/);
      assert.equal(await db.bookingCustomerCollection.count({where:{bookingId:booking.id}}),0);
    });
    await t.test("cancellation and approval cannot both commit", async () => {
      const {booking,input}=await fixture(), pending=await service.create(input);
      const results=await Promise.allSettled([service.approve(booking.id,pending.request.id,company.id,partner.id),service.cancel(booking.id,pending.request.id,admin.id)]);
      assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
      const saved=await db.bookingCollectionConfirmationRequest.findUniqueOrThrow({where:{id:pending.request.id}});
      assert.equal(await db.bookingCustomerCollection.count({where:{bookingId:booking.id}}),saved.status==="APPROVED"?1:0);
    });
    await t.test("reserved proof survives approval and cannot be reused or supplied by another company", async () => {
      const {booking,input}=await fixture();
      const proof=await db.financeReceipt.create({data:{partnerCompanyId:company.id,bookingId:booking.id,purpose:"COLLECTION",collector:"FOURTH_PIRAMIDA",fingerprint:randomUUID(),originalFileName:"proof.pdf",mimeType:"application/pdf",byteSize:100,storageKey:`test/${randomUUID()}`,uploadedByUserId:admin.id}});
      const pending=await service.create({...input,receiptId:proof.id});
      assert.ok((await db.financeReceipt.findUniqueOrThrow({where:{id:proof.id}})).claimedAt);
      await assert.rejects(service.create({...input,requestId:randomUUID(),receiptId:proof.id}),/receipt.*unavailable|already used/i);
      const approved=await service.approve(booking.id,pending.request.id,company.id,partner.id);
      assert.equal(approved.collection.receiptStorageKey,proof.storageKey);
      assert.equal(approved.collection.recordedByUserId,admin.id);
    });
    await t.test("reconciliation failure rolls back a decision and its financial record together", async () => {
      const {booking,input}=await fixture(); await service.recordDirect({...input,amount:"30"});
      await completion.complete(booking.id,admin.id,"Verified initial partial collection for atomic confirmation test");
      const pending=await service.create({...input,requestId:randomUUID(),amount:"20"});
      const schema=new URL(url!).searchParams.get("schema")!; assert.match(schema,/^fp_test_[a-z0-9_]+$/);
      await db.$executeRawUnsafe(`CREATE FUNCTION "${schema}".reject_confirmation_test() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Fictional confirmation posting failure'; END $$`);
      await db.$executeRawUnsafe(`CREATE TRIGGER reject_confirmation_test BEFORE INSERT ON "${schema}".ledger_entries FOR EACH ROW WHEN (NEW.type::text='COLLECTION_RECONCILIATION' AND NEW.booking_id='${booking.id}'::uuid) EXECUTE FUNCTION "${schema}".reject_confirmation_test()`);
      try {
        await assert.rejects(service.approve(booking.id,pending.request.id,company.id,partner.id),/Fictional confirmation posting failure/);
        assert.equal((await db.bookingCollectionConfirmationRequest.findUniqueOrThrow({where:{id:pending.request.id}})).status,"PENDING");
        assert.equal(await db.bookingCustomerCollection.count({where:{bookingId:booking.id}}),1);
      } finally {await db.$executeRawUnsafe(`DROP TRIGGER reject_confirmation_test ON "${schema}".ledger_entries`);await db.$executeRawUnsafe(`DROP FUNCTION "${schema}".reject_confirmation_test()`);}
      await service.approve(booking.id,pending.request.id,company.id,partner.id);
      assert.equal((await db.ledgerEntry.aggregate({where:{bookingId:booking.id},_sum:{signedAmount:true}}))._sum.signedAmount?.toFixed(2),"50.00");
    });
    await t.test("payment instructions contain only configured published receiving accounts", async () => {
      assert.deepEqual(await paymentInstructions("USD"),{methods:[]});
      const published=await db.walletPaymentMethod.create({data:{name:"Verified fictional bank",kind:"BANK_TRANSFER",status:"PUBLISHED",draft:{},revisions:{create:{version:0,name:"Verified fictional bank",kind:"BANK_TRANSFER",currencies:["USD"],details:{IBAN:"FICTIONAL-ONLY",Bank:"Test bank"},actorId:admin.id}}}});
      await db.walletPaymentMethod.create({data:{name:"Unpublished fictional bank",kind:"BANK_TRANSFER",status:"DRAFT",draft:{},revisions:{create:{version:0,name:"Unpublished fictional bank",kind:"BANK_TRANSFER",currencies:["USD"],details:{IBAN:"PRIVATE-DRAFT"},actorId:admin.id}}}});
      const instructions=await paymentInstructions("USD");assert.equal(instructions.methods.length,1);assert.equal(instructions.methods[0]!.name,published.name);assert.equal(instructions.methods[0]!.details["IBAN"],"FICTIONAL-ONLY");
      assert.deepEqual(await paymentInstructions("EUR"),{methods:[]});
    });
  } finally { await db.$disconnect(); }
});
