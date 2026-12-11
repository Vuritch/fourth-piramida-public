import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env["TEST_DATABASE_URL"];
test("Wallet booking funding: real lifecycle and recognized collection reconciliation", { skip: !url || !/^fp_test_/.test(new URL(url).searchParams.get("schema") ?? "") }, async t => {
  process.env["DATABASE_URL"] = url!;
  const { database: db } = await import("../../database.js"), core = await import("./wallet-core.js");
  const { WalletFundingService, WalletProofService } = await import("./wallet-funding.js"), { BookingLifecycleService } = await import("../bookings/booking-lifecycle.service.js"), { BookingCompletionService } = await import("../finance/booking-completion.service.js"), { CustomerCollectionService } = await import("../finance/customer-collection.service.js"), { BookingAmendmentService } = await import("../bookings/booking-amendment.service.js");
  const { BookingWaitingEditService } = await import("../bookings/booking-waiting-edit.service.js"), { BookingExceptionService } = await import("../bookings/booking-exception-workflow.service.js");
  const funding = new WalletFundingService(), lifecycle = new BookingLifecycleService(), completion = new BookingCompletionService(), collections = new CustomerCollectionService(), amendments = new BookingAmendmentService();
  const actor = await db.user.create({ data: { name: "Wallet booking Admin", email: `wallet-book-${randomUUID()}@example.invalid`, role: "PLATFORM_ADMIN", emailVerified: true } });
  await db.settlementCurrency.upsert({ where: { code: "USD" }, update: { isEnabled: true }, create: { code: "USD", displayName: "US Dollar", isEnabled: true } });
  const category = await db.productCategory.create({ data: { code: `WAL_${randomUUID().slice(0, 8).toUpperCase()}`, name: "Wallet fictional tours" } });
  const product = await db.product.create({ data: { code: `WAL_${randomUUID().slice(0, 8).toUpperCase()}`, name: "Wallet fictional tour", categoryId: category.id, serviceLocation: "Cairo", bookingUnit: "PER_PERSON", durationMinutes: 60, guideLanguageMode: "NONE", status: "PUBLISHED", basePrices: { create: [{ chargeUnit: "ADULT", amount: "50.00", createdByUserId: actor.id }, { chargeUnit: "CHILD", amount: "25.00", createdByUserId: actor.id }] } } });
  await db.productAvailabilityPolicy.create({ data: { productId: product.id, serviceMode: "DATE_ONLY", timeZone: "Africa/Cairo", localStartTime: "09:00", capacityMode: "UNLIMITED" } });
  await db.productOperatingSeason.create({ data: { productId: product.id, startDate: new Date("2099-01-01"), endDate: new Date("2099-12-31"), weekdays: [0, 1, 2, 3, 4, 5, 6] } });
  await db.paymentMethod.upsert({ where: { code: "WALLET_TEST_CASH" }, update: {}, create: { code: "WALLET_TEST_CASH", name: "Fictional cash", isActive: true, forCustomerCollection: true, forPartnerPayment: false, forPartnerPayout: false, requiresReference: false, requiresReceipt: false, createdByUserId: actor.id } });
  const proofs = new WalletProofService({ async put() {}, async get() { return Buffer.from("%PDF-fictional"); }, async remove() {} });
  async function fixture() {
    const partner = await db.partnerCompany.create({ data: { legalName: `Wallet booking ${randomUUID()}`, status: "ACTIVE" } });
    const user = await db.user.create({ data: { name: "Wallet booking Partner", email: `wallet-book-${randomUUID()}@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: partner.id } });
    const method = await funding.saveMethod(partner.id, actor.id, { name: "Fictional bank", kind: "BANK_TRANSFER", currencies: ["USD"], details: { Account: "Fictional bank account" }, status: "PUBLISHED", reason: "Publish fictional receiving account" });
    const revision = await db.walletPaymentMethodRevision.findFirstOrThrow({ where: { methodId: method.id } });
    const proof = await proofs.upload(partner.id, user.id, "WALLET_TOP_UP", "receipt.pdf", "application/pdf", Buffer.from(`%PDF-${randomUUID()}`));
    const topup = await funding.topUp(partner.id, user.id, { requestId: randomUUID(), methodRevisionId: revision.id, receiptId: proof.id, amount: "1000", currency: "USD", reference: randomUUID() });
    await funding.decideTopUp(partner.id, actor.id, topup.id, { requestId: randomUUID(), expectedVersion: 0, decision: "APPROVE", gross: "1000", fee: "0", zeroFeesConfirmed: true, reason: "Verified fictional bank payment" });
    const booking = await db.booking.create({ data: { partnerCompanyId: partner.id, productId: product.id, businessRulesVersion: 2, serviceDate: new Date("2099-02-10"), adultCount: 2, leadGuestName: "Fictional Guest", pickupHotelName: "Fictional hotel", leadGuestPhone: "+201111111111", guestLanguageCode: "en", customerCollectionMode: "FOURTH_PIRAMIDA", customerCurrencyCode: "USD", customerSellingAmount: "150", expectedFpCollectionAmount: "150", settlementCurrencyCode: "USD", createdByUserId: user.id, updatedByUserId: user.id } });
    return { partner, user, booking };
  }
  // Explicit historical fixture: production submissions now stay in monthly
  // Finance. These snapshots simulate money captured before the cutover.
  async function legacyFunding(f: Awaited<ReturnType<typeof fixture>>,amount="100.00") {
    await core.walletTransaction(f.partner.id,async tx=>{
      await tx.bookingWalletFunding.create({data:{bookingId:f.booking.id,partnerCompanyId:f.partner.id,source:"WALLET",policy:{mode:"OPTIONAL",historicalFixture:true}}});
      await core.reserve(tx,f.partner.id,"BOOKING",f.booking.id,core.cents(amount),f.user.id,"Historical pre-cutover booking funding fixture");
      await core.capture(tx,f.partner.id,"BOOKING",f.booking.id,f.booking.id,actor.id);
    });
  }
  async function confirm(f: Awaited<ReturnType<typeof fixture>>) {
    const q=await lifecycle.quote(f.booking.id,f.partner.id);
    const submitted=await lifecycle.submit(f.booking.id,f.partner.id,0,true,f.user.id,"quoteToken" in q?q.quoteToken:undefined,"WALLET");
    assert.equal((await core.balance(db,f.partner.id)).reserved,0n);
    await lifecycle.confirm(f.booking.id,actor.id,null,null,submitted.version);
    assert.equal((await core.balance(db,f.partner.id)).total,100000n);
    await legacyFunding(f);
    assert.equal((await core.balance(db,f.partner.id)).total,90000n);
  }
  try {
    for (const paid of [0, 60, 100, 150]) await t.test(`Account-funded collection ${paid}: automatic default, manual priority, Wallet earnings and reservations`, async () => {
      const actual = paid || 150;
      const f=await fixture(), q=await lifecycle.quote(f.booking.id,f.partner.id);
      const submitted=await lifecycle.submit(f.booking.id,f.partner.id,0,true,f.user.id,("quoteToken" in q?q.quoteToken:undefined),"ACCOUNT");
      await lifecycle.confirm(f.booking.id,actor.id,null,null,submitted.version);
      const holdId=randomUUID();
      await core.walletTransaction(f.partner.id,tx=>core.reserve(tx,f.partner.id,"PAYOUT",holdId,95000n,f.user.id,"Preserve other fictional committed funds"));
      try {
        if(paid)await collections.record({requestId:randomUUID(),bookingId:f.booking.id,scopePartnerCompanyId:null,collector:"FOURTH_PIRAMIDA",kind:"PAYMENT",amount:String(paid),currencyCode:"USD",methodCode:"WALLET_TEST_CASH",occurredAt:new Date(),reference:"Fictional account-funded guest collection",note:null,actorId:actor.id});
        await db.booking.update({where:{id:f.booking.id},data:{serviceStartsAt:new Date(Date.now()-7200000),serviceEndsAt:new Date(Date.now()-3600000)}});
        await completion.markReady(f.booking.id,actor.id);
        assert.equal((await completion.complete(f.booking.id,actor.id,"Review fictional account-funded settlement")).status,"COMPLETED");
        assert.equal((await core.balance(db,f.partner.id)).total,100000n + BigInt(Math.max(actual - 100, 0)) * 100n);
        assert.equal((await core.balance(db,f.partner.id)).reserved,95000n);
        assert.equal((await db.ledgerEntry.aggregate({where:{bookingId:f.booking.id},_sum:{signedAmount:true}}))._sum.signedAmount?.toFixed(2),Math.max(100-actual,0).toFixed(2));
        await completion.complete(f.booking.id,actor.id,"Repeat fictional account-funded completion");
        assert.equal((await core.balance(db,f.partner.id)).total,100000n + BigInt(Math.max(actual - 100, 0)) * 100n);
        assert.equal(await db.bookingCustomerCollection.count({where:{bookingId:f.booking.id,recordingSource:"AUTO_COMPLETION"}}),paid ? 0 : 1);
      } finally { await core.walletTransaction(f.partner.id,tx=>core.reserve(tx,f.partner.id,"PAYOUT",holdId,0n,actor.id,"Release fictional reservation after audit verification")); }
    });
    for (const paid of [0, 60, 100, 150]) await t.test(`WAL-18 recognized FP collection ${paid}: restore original funding without duplicate Finance credit`, async () => {
      const actual = paid || 150;
      const f = await fixture(); await confirm(f);
      if (paid) await collections.record({ requestId: randomUUID(), bookingId: f.booking.id, scopePartnerCompanyId: null, collector: "FOURTH_PIRAMIDA", kind: "PAYMENT", amount: String(paid), currencyCode: "USD", methodCode: "WALLET_TEST_CASH", occurredAt: new Date(), reference: "Fictional guest payment", note: null, actorId: actor.id });
      assert.equal((await core.balance(db, f.partner.id)).total, 90000n, "Expected or unrecognized collections never create wallet funds");
      await db.booking.update({ where: { id: f.booking.id }, data: { serviceStartsAt: new Date(Date.now() - 7200000), serviceEndsAt: new Date(Date.now() - 3600000) } });
      await completion.markReady(f.booking.id, actor.id);
      const result = await completion.complete(f.booking.id, actor.id, "Reviewed fictional outstanding customer payment before finance posting"); assert.equal(result.status, "COMPLETED");
      const wallet = await core.balance(db, f.partner.id), finance = await db.ledgerEntry.aggregate({ where: { bookingId: f.booking.id }, _sum: { signedAmount: true } });
      assert.equal(wallet.total, 90000n + BigInt(actual) * 100n);
      assert.equal(finance._sum.signedAmount?.toFixed(2), "0.00");
      await completion.complete(f.booking.id, actor.id, "Replay a completed fictional booking"); assert.equal((await core.balance(db, f.partner.id)).total, wallet.total);
    });
    for (const source of ["ACCOUNT", "WALLET"] as const) await t.test(`${source}: corrections reconcile atomically, retain originals and replay safely`, async () => {
      const f = await fixture(), q = await lifecycle.quote(f.booking.id, f.partner.id);
      const submitted = await lifecycle.submit(f.booking.id, f.partner.id, 0, true, f.user.id, "quoteToken" in q ? q.quoteToken : undefined, source);
      await lifecycle.confirm(f.booking.id, actor.id, null, null, submitted.version);
      if(source==="WALLET")await legacyFunding(f);
      await db.booking.update({ where: { id: f.booking.id }, data: { serviceStartsAt: new Date(Date.now()-7200000), serviceEndsAt: new Date(Date.now()-3600000) } });
      await completion.markReady(f.booking.id, actor.id);
      await Promise.all([completion.complete(f.booking.id, actor.id), completion.complete(f.booking.id, actor.id)]);
      const original = await db.bookingCustomerCollection.findFirstOrThrow({ where: { bookingId: f.booking.id, recordingSource: "AUTO_COMPLETION" } });
      assert.equal((await core.balance(db, f.partner.id)).total, 105000n);
      const oldLedger = await db.ledgerEntry.findMany({ where: { bookingId: f.booking.id }, orderBy: { id: "asc" } });
      const command = { requestId: randomUUID(), amount: "30", reason: "Admin verified only thirty dollars collected" };
      const corrected = await collections.correct(f.booking.id, original.id, actor.id, command) as { replacementCollectionId: string };
      assert.deepEqual(await collections.correct(f.booking.id, original.id, actor.id, command), corrected);
      await assert.rejects(collections.correct(f.booking.id, original.id, actor.id, { ...command, amount: "40" }), /different correction/);
      assert.equal((await core.balance(db, f.partner.id)).total, 100000n);
      assert.equal((await db.ledgerEntry.aggregate({ where: { bookingId: f.booking.id }, _sum: { signedAmount: true } }))._sum.signedAmount?.toFixed(2), "70.00");
      for (const entry of oldLedger) assert.deepEqual(await db.ledgerEntry.findUniqueOrThrow({ where: { id: entry.id } }), entry);
      assert.equal((await db.bookingCustomerCollection.findUniqueOrThrow({ where: { id: original.id } })).signedAmount.toFixed(2), "150.00");
      const restored = await collections.correct(f.booking.id, corrected.replacementCollectionId, actor.id, { requestId: randomUUID(), amount: "150", reason: "Admin verified full collection after checking receipt" }) as { replacementCollectionId: string };
      assert.equal((await core.balance(db, f.partner.id)).total, 105000n);
      assert.equal((await db.ledgerEntry.aggregate({ where: { bookingId: f.booking.id }, _sum: { signedAmount: true } }))._sum.signedAmount?.toFixed(2), "0.00");
      const zero = { requestId: randomUUID(), amount: "0", reason: "Admin confirmed no guest payment was collected" };
      const zeroResult = await collections.correct(f.booking.id, restored.replacementCollectionId, actor.id, zero) as { replacementCollectionId: string | null };
      assert.equal(zeroResult.replacementCollectionId, null);
      assert.deepEqual(await collections.correct(f.booking.id, restored.replacementCollectionId, actor.id, zero), zeroResult);
      await completion.complete(f.booking.id, actor.id);
      assert.equal(await db.bookingCustomerCollection.count({ where: { bookingId: f.booking.id, recordingSource: "AUTO_COMPLETION" } }), 1);
      assert.equal((await core.balance(db, f.partner.id)).total, 100000n);
      assert.equal((await collections.summary(f.booking.id, null)).fpCollectionInSettlementCurrency, "0.00");
    });
    await t.test("Automatic worker retries financial completion and respects reserved funds during correction recovery", async () => {
      const f = await fixture(); await confirm(f);
      await db.booking.update({ where: { id: f.booking.id }, data: { serviceStartsAt: new Date(Date.now()-7200000), serviceEndsAt: new Date(Date.now()-3600000) } });
      const { BookingOperationalCompletionService } = await import("../bookings/booking-operational-completion.service.js");
      await new BookingOperationalCompletionService().run();
      assert.ok((await db.booking.findUniqueOrThrow({ where: { id: f.booking.id } })).financialPostedAt);
      assert.equal((await core.balance(db, f.partner.id)).total, 105000n);
      await new BookingOperationalCompletionService().run();
      const original = await db.bookingCustomerCollection.findFirstOrThrow({ where: { bookingId: f.booking.id, recordingSource: "AUTO_COMPLETION" } });
      const hold = randomUUID();
      await core.walletTransaction(f.partner.id, async tx => {
        await core.operation(tx, { partnerId: f.partner.id, actorId: actor.id, action: "TEST_SPENT", requestId: randomUUID(), fields: [], sourceType: "WALLET", sourceId: f.partner.id, reason: "Fictional previously spent earnings" }, [{ account: "WALLET", currency: "USD", amount: -100000n }, { account: "OFFLINE_CLEARING", currency: "USD", amount: 100000n }]);
        await core.reserve(tx, f.partner.id, "PAYOUT", hold, 4000n, actor.id, "Protect existing fictional payout hold");
      });
      const corrected = await collections.correct(f.booking.id, original.id, actor.id, { requestId: randomUUID(), amount: "30", reason: "Verified actual collection and preserve pending payout" }) as { replacementCollectionId: string };
      assert.equal((await core.balance(db, f.partner.id)).total, 4000n);
      assert.equal((await core.balance(db, f.partner.id)).reserved, 4000n);
      assert.equal((await db.walletRecoveryCase.aggregate({ where: { partnerCompanyId: f.partner.id }, _sum: { outstandingUsd: true } }))._sum.outstandingUsd?.toFixed(2), "40.00");
      await collections.correct(f.booking.id, corrected.replacementCollectionId, actor.id, { requestId: randomUUID(), amount: "150", reason: "Restored full payment and reconcile related recovery debt" });
      assert.equal((await core.balance(db, f.partner.id)).total, 5000n);
      assert.equal((await core.balance(db, f.partner.id)).reserved, 4000n);
      assert.equal(await db.walletRecoveryCase.count({ where: { partnerCompanyId: f.partner.id, status: "OPEN" } }), 0);
      assert.equal((await db.ledgerEntry.aggregate({ where: { partnerCompanyId: f.partner.id }, _sum: { signedAmount: true } }))._sum.signedAmount?.toFixed(2), "0.00");
      await core.walletTransaction(f.partner.id, tx => core.reserve(tx, f.partner.id, "PAYOUT", hold, 0n, actor.id, "Release fictional test reservation"));
    });
    await t.test("Correction permissions, company scope and competing changes are enforced", async () => {
      const f = await fixture(); await confirm(f);
      await db.booking.update({ where: { id: f.booking.id }, data: { serviceStartsAt: new Date(Date.now()-7200000), serviceEndsAt: new Date(Date.now()-3600000) } });
      await completion.markReady(f.booking.id, actor.id); await completion.complete(f.booking.id, actor.id);
      const original = await db.bookingCustomerCollection.findFirstOrThrow({ where: { bookingId: f.booking.id, recordingSource: "AUTO_COMPLETION" } });
      const command = { requestId: randomUUID(), amount: "30", reason: "Verify collection correction permission enforcement" };
      const { requestAccess } = await import("../../access-context.js");
      const context = { userId: actor.id, applicationRole: "PLATFORM_STAFF" as const, workspace: "PLATFORM" as const, partnerCompanyId: null, owner: false, role: null, permissions: ["bookings.view", "collections.view", "collections.record"], bookingScope: "ALL" as const, accessExpiresAt: null, suspended: false, expired: false, mustChangePassword: false, emailVerified: true, mfaRequired: false };
      await assert.rejects(requestAccess.run(context, () => collections.correct(f.booking.id, original.id, actor.id, command)), /authorized platform staff/);
      await assert.rejects(collections.correct(f.booking.id, original.id, f.user.id, command), /Only platform staff/);
      await assert.rejects(requestAccess.run({ ...context, workspace: "PARTNER", partnerCompanyId: f.partner.id, permissions: [...context.permissions, "collections.reverse"] }, () => collections.correct(f.booking.id, original.id, actor.id, command)), /authorized platform staff/);
      await assert.rejects(requestAccess.run({ ...context, bookingScope: "ASSIGNED", permissions: [...context.permissions, "collections.reverse"] }, () => collections.correct(f.booking.id, original.id, actor.id, command)), /not found|No record was found/i);
      const results = await Promise.allSettled([collections.correct(f.booking.id, original.id, actor.id, command), collections.correct(f.booking.id, original.id, actor.id, { ...command, requestId: randomUUID(), amount: "40" })]);
      assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
      assert.equal(await db.bookingCustomerCollection.count({ where: { reversalOfId: original.id } }), 1);
    });
    await t.test("A failed reconciliation rolls back collections, review, Wallet and audit together", async () => {
      const f = await fixture(); await confirm(f);
      await db.booking.update({ where: { id: f.booking.id }, data: { serviceStartsAt: new Date(Date.now()-7200000), serviceEndsAt: new Date(Date.now()-3600000) } });
      await completion.markReady(f.booking.id, actor.id); await completion.complete(f.booking.id, actor.id);
      const original = await db.bookingCustomerCollection.findFirstOrThrow({ where: { bookingId: f.booking.id, recordingSource: "AUTO_COMPLETION" } });
      const schema = new URL(url!).searchParams.get("schema")!;
      assert.match(schema, /^fp_test_[a-z0-9_]+$/);
      await db.$executeRawUnsafe(`CREATE FUNCTION "${schema}".reject_correction_test() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Fictional reconciliation journal failure'; END $$`);
      await db.$executeRawUnsafe(`CREATE TRIGGER reject_correction_test BEFORE INSERT ON "${schema}".ledger_entries FOR EACH ROW WHEN (NEW.type::text='COLLECTION_RECONCILIATION' AND NEW.booking_id='${f.booking.id}'::uuid) EXECUTE FUNCTION "${schema}".reject_correction_test()`);
      const command = { requestId: randomUUID(), amount: "30", reason: "Validate atomic rollback when reconciliation cannot post" };
      try {
        await assert.rejects(collections.correct(f.booking.id, original.id, actor.id, command), /Fictional reconciliation journal failure/);
        assert.equal(await db.bookingCustomerCollection.count({ where: { bookingId: f.booking.id } }), 1);
        assert.equal((await core.balance(db, f.partner.id)).total, 105000n);
        assert.equal(await db.administrativeAuditEvent.count({ where: { id: command.requestId } }), 0);
        assert.equal(await db.bookingFinancialReview.count({ where: { bookingId: f.booking.id, status: "PENDING" } }), 0);
      } finally {
        await db.$executeRawUnsafe(`DROP TRIGGER reject_correction_test ON "${schema}".ledger_entries`);
        await db.$executeRawUnsafe(`DROP FUNCTION "${schema}".reject_correction_test()`);
      }
      await collections.correct(f.booking.id, original.id, actor.id, command);
      assert.equal((await core.balance(db, f.partner.id)).total, 100000n);
      assert.equal((await db.ledgerEntry.aggregate({where:{bookingId:f.booking.id},_sum:{signedAmount:true}}))._sum.signedAmount?.toFixed(2),"70.00");
    });
    await t.test("monthly pending edits never reserve Wallet cash or depend on its funding policy",async()=>{
      const f=await fixture(),q=await lifecycle.quote(f.booking.id,f.partner.id);
      const submitted=await lifecycle.submit(f.booking.id,f.partner.id,0,true,f.user.id,"quoteToken" in q?q.quoteToken:undefined,"WALLET"),edits=new BookingWaitingEditService();
      const p=await edits.preview(f.booking.id,f.partner.id,submitted.version,{adultCount:3});
      const changed=await edits.save(f.booking.id,f.partner.id,submitted.version,{adultCount:3},f.user.id,"Correct fictional traveler count",p.previewToken);
      assert.equal((await core.balance(db,f.partner.id)).reserved,0n);
      const huge=await edits.preview(f.booking.id,f.partner.id,changed.version,{adultCount:30});
      await edits.save(f.booking.id,f.partner.id,changed.version,{adultCount:30},f.user.id,"Monthly booking with more fictional travelers",huge.previewToken);
      assert.equal((await core.balance(db,f.partner.id)).total,100000n);assert.equal((await core.balance(db,f.partner.id)).reserved,0n);
    });
    await t.test("WAL-16/17 pending amendments reserve delta and release on replacement and withdrawal", async () => {
      const f = await fixture(); await confirm(f); const row = await db.booking.findUniqueOrThrow({ where: { id: f.booking.id } });
      const p = await amendments.preview(row.id, f.partner.id, row.version, { adultCount: 3 });
      const a = await amendments.request(row.id, f.partner.id, row.version, { adultCount: 3 }, f.user.id, "Add one fictional traveler", p.previewToken);
      assert.equal((await core.balance(db, f.partner.id)).reserved, 0n); assert.equal((await db.booking.findUniqueOrThrow({ where: { id: row.id } })).adultCount, 2);
      const p2 = await amendments.preview(row.id, f.partner.id, row.version, { adultCount: 4 });
      const replacement = await amendments.revise(row.id, a.id, f.partner.id, row.version, { adultCount: 4 }, f.user.id, "Add two fictional travelers", p2.previewToken);
      assert.equal((await core.balance(db, f.partner.id)).reserved, 0n);
      await amendments.withdrawRequest(row.id, replacement.id, f.partner.id, row.version, f.user.id); assert.equal((await core.balance(db, f.partner.id)).reserved, 0n); assert.equal((await core.balance(db, f.partner.id)).total, 90000n);
    });
    await t.test("WAL-19 full cancellation retains the approved fee and restores only the remainder", async () => {
      const f = await fixture(); await confirm(f); const b = await db.booking.findUniqueOrThrow({ where: { id: f.booking.id } });
      await new BookingExceptionService().request(b.id, null, "CANCELLATION", actor.id, "Verified full cancellation with thirty dollar fee", undefined, new Date(), undefined, undefined, { mode: "CUSTOM", value: "30" }, "OVERRIDE", "Retain the agreed thirty dollar cancellation fee", b.version);
      assert.equal((await core.balance(db, f.partner.id)).total, 97000n);
      const funding = await db.bookingWalletFunding.findUniqueOrThrow({ where: { bookingId: b.id } });
      assert.equal(funding.refundedUsd.toFixed(2), "70.00"); assert.equal(funding.appliedUsd.toFixed(2), "30.00");
      assert.equal((await db.ledgerEntry.aggregate({ where: { bookingId: b.id }, _sum: { signedAmount: true } }))._sum.signedAmount?.toFixed(2), "0.00");
    });
    await t.test("WAL-19 partial cancellation keeps fifty dollars service and ten dollars fee", async () => {
      const f = await fixture(); await confirm(f); const b = await db.booking.findUniqueOrThrow({ where: { id: f.booking.id } });
      await new BookingExceptionService().request(b.id, null, "CANCELLATION", actor.id, "Cancel one fictional traveler with ten dollar fee", { adultCount: 1, childCount: 0, infantCount: 0 }, new Date(), "75", { travelerOrdinals: [0], expectedVersion: b.version }, { mode: "CUSTOM", value: "10" }, "OVERRIDE", "Retain the agreed ten dollar partial cancellation fee", b.version);
      assert.equal((await core.balance(db, f.partner.id)).total, 94000n);
      assert.equal((await db.bookingWalletFunding.findUniqueOrThrow({ where: { bookingId: b.id } })).refundedUsd.toFixed(2), "40.00");
    });
    await t.test("WAL-19 cancellation for non-attendance retains only the explicitly approved twenty dollar charge", async () => {
      const f = await fixture(); await confirm(f); const b = await db.booking.findUniqueOrThrow({ where: { id: f.booking.id } });
      await new BookingExceptionService().request(b.id, null, "CANCELLATION", actor.id, "Verified fictional non-attendance cancellation and twenty dollar fee", undefined, b.serviceStartsAt!, undefined, undefined, { mode: "CUSTOM", value: "20" }, "OVERRIDE", "Approve the fictional non-attendance cancellation charge", b.version);
      assert.equal((await core.balance(db, f.partner.id)).total, 98000n);
    });
    await t.test("monthly amendment increases defer payment and decreases return only historical captured funding", async () => {
      const f = await fixture(); await confirm(f); let b = await db.booking.findUniqueOrThrow({ where: { id: f.booking.id } });
      for (const count of [3, 1]) {
        const p = await amendments.preview(b.id, f.partner.id, b.version, { adultCount: count });
        const a = await amendments.request(b.id, f.partner.id, b.version, { adultCount: count }, f.user.id, "Revise fictional travelers for approval", p.previewToken);
        const before = await core.balance(db, f.partner.id);
        assert.equal(before.total, 90000n);
        const impact = await amendments.impact(b.id, a.id);
        await amendments.decide(b.id, a.id, actor.id, true, "Approve reviewed fictional traveler change", impact.previewToken);
        assert.equal((await core.balance(db, f.partner.id)).total, count === 3 ? 90000n : 95000n);
        b = await db.booking.findUniqueOrThrow({ where: { id: b.id } });
      }
    });
    await t.test("a reversed legacy collection remains in Finance until monthly transfer without duplicate recovery debt", async () => {
      const f = await fixture(); await confirm(f);
      const collection = await collections.record({ requestId: randomUUID(), bookingId: f.booking.id, scopePartnerCompanyId: null, collector: "FOURTH_PIRAMIDA", kind: "PAYMENT", amount: "100", currencyCode: "USD", methodCode: "WALLET_TEST_CASH", occurredAt: new Date(), reference: "Fictional reversible guest payment", note: null, actorId: actor.id });
      await db.booking.update({ where: { id: f.booking.id }, data: { serviceStartsAt: new Date(Date.now() - 7200000), serviceEndsAt: new Date(Date.now() - 3600000) } });
      await completion.markReady(f.booking.id, actor.id); await completion.complete(f.booking.id, actor.id, "Recognize fictional guest payment");
      assert.equal((await core.balance(db, f.partner.id)).total, 100000n);
      await core.walletTransaction(f.partner.id, tx => core.operation(tx, { partnerId: f.partner.id, action: "TEST_SPENT", requestId: randomUUID(), fields: [], actorId: actor.id, sourceType: "WALLET", sourceId: f.partner.id, reason: "Fictional funds already paid out" }, [{ account: "WALLET", currency: "USD", amount: -98000n }, { account: "OFFLINE_CLEARING", currency: "USD", amount: 98000n }]));
      await collections.reverse(collection.id, null, actor.id, "Verified reversal of fictional collected cash");
      assert.equal((await core.balance(db, f.partner.id)).available, 2000n, "Unreviewed collection corrections do not alter wallet funding");
      await completion.reconcileCompletedCollections(f.booking.id, actor.id, "Recognize verified reversal of fictional guest collection");
      const cases = await db.walletRecoveryCase.findMany({ where: { partnerCompanyId: f.partner.id } });
      assert.equal(cases.length,0);
      assert.equal((await core.balance(db,f.partner.id)).available,2000n);
      assert.equal((await db.ledgerEntry.aggregate({where:{partnerCompanyId:f.partner.id},_sum:{signedAmount:true}}))._sum.signedAmount?.toFixed(2),"100.00");
      const {financeMonth,shiftMonth}=await import("@fourth-piramida/access"),monthly=await import("../finance/monthly-finance.service.js");
      await monthly.closePartnerFinanceMonth(f.partner.id,financeMonth(),"USD",new Date(shiftMonth(financeMonth(),1)+"-01T12:00:00Z"));
      assert.equal((await core.balance(db,f.partner.id)).total,-8000n);
      assert.equal((await monthly.monthlyOverdue(db,f.partner.id))[0]!.remainingUsd,"80.00");
      assert.equal(await db.walletRecoveryCase.count({where:{partnerCompanyId:f.partner.id}}),0);
    });
    await t.test("WAL-20 non-USD booking and same-currency collection retain their confirmed exchange rate", async () => {
      await db.settlementCurrency.upsert({ where: { code: "EUR" }, update: { isEnabled: true }, create: { code: "EUR", displayName: "Euro", isEnabled: true } });
      await db.commercialFxRate.updateMany({ where: { currencyCode: "EUR", effectiveTo: null }, data: { effectiveTo: new Date() } });
      await db.commercialFxRate.create({ data: { currencyCode: "EUR", unitsPerUsd: "0.90000000", referenceSource: "Fictional frozen booking rate", createdByUserId: actor.id, effectiveFrom: new Date(Date.now() - 1000) } });
      const f = await fixture(); await db.partnerCompany.update({ where: { id: f.partner.id }, data: { preferredSettlementCurrency: "EUR" } });
      await db.booking.update({ where: { id: f.booking.id }, data: { settlementCurrencyCode: "EUR", customerCurrencyCode: "EUR", customerSellingAmount: "135", expectedFpCollectionAmount: "135" } });
      await confirm(f);
      const snapshot = await db.bookingCommercialSnapshot.findUniqueOrThrow({ where: { bookingId: f.booking.id } }); assert.equal(snapshot.settlementAmount.toFixed(2), "90.00");
      await db.commercialFxRate.updateMany({ where: { currencyCode: "EUR", effectiveTo: null }, data: { effectiveTo: new Date() } });
      await db.commercialFxRate.create({ data: { currencyCode: "EUR", unitsPerUsd: "1.10000000", referenceSource: "Fictional later rate", createdByUserId: actor.id } });
      await collections.record({ requestId: randomUUID(), bookingId: f.booking.id, scopePartnerCompanyId: null, collector: "FOURTH_PIRAMIDA", kind: "PAYMENT", amount: "54", currencyCode: "EUR", methodCode: "WALLET_TEST_CASH", occurredAt: new Date(), reference: "Fictional EUR guest payment", note: null, actorId: actor.id });
      await db.booking.update({ where: { id: f.booking.id }, data: { serviceStartsAt: new Date(Date.now() - 7200000), serviceEndsAt: new Date(Date.now() - 3600000) } });
      await completion.markReady(f.booking.id, actor.id); await completion.complete(f.booking.id, actor.id, "Approve fictional outstanding EUR customer collection");
      assert.equal((await core.balance(db, f.partner.id)).total, 96000n);
      assert.equal((await db.ledgerEntry.aggregate({ where: { bookingId: f.booking.id }, _sum: { signedAmount: true } }))._sum.signedAmount?.toFixed(2), "0.00");
    });
    await t.test("legacy required policy cannot block monthly submissions", async () => {
      const old = await fixture(), fresh = await fixture(), q = await lifecycle.quote(old.booking.id, old.partner.id);
      const submitted = await lifecycle.submit(old.booking.id, old.partner.id, 0, true, old.user.id, ("quoteToken" in q ? q.quoteToken : undefined), "ACCOUNT");
      await lifecycle.requestChanges(old.booking.id, actor.id, "Return fictional request for correction", ["GUESTS"], submitted.version);
      await funding.policy(fresh.partner.id, actor.id, "REQUIRED", "Require wallet for new submissions only", true);
      const previous = await db.booking.findUniqueOrThrow({ where: { id: old.booking.id } }); await lifecycle.submit(previous.id, old.partner.id, previous.version, true, old.user.id, ("quoteToken" in q ? q.quoteToken : undefined), "ACCOUNT");
      const freshQuote=await lifecycle.quote(fresh.booking.id,fresh.partner.id);
      await lifecycle.submit(fresh.booking.id,fresh.partner.id,0,true,fresh.user.id,"quoteToken" in freshQuote?freshQuote.quoteToken:undefined,"ACCOUNT");
      assert.equal((await db.booking.findUniqueOrThrow({where:{id:fresh.booking.id}})).approvalStatus,"SUBMITTED");
      assert.equal((await core.balance(db,fresh.partner.id)).reserved,0n);
      await funding.policy(fresh.partner.id, actor.id, "OPTIONAL", "Restore optional after isolated verification", true);
    });
  } finally { await db.$disconnect(); }
});
