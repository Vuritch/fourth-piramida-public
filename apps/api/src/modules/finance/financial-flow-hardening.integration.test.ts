import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";

test("financial audit regressions: credit sources, held payouts, explicit reviews and reporting", async t => {
  const url = process.env["TEST_DATABASE_URL"];
  assert.ok(url && /^fp_test_/.test(new URL(url).searchParams.get("schema") ?? ""), "Owned isolated test database required");
  process.env["DATABASE_URL"] = url;
  process.env["REQUIRE_PLATFORM_MFA"] = "false";
  const { database: db, databaseSchemaSql: schema } = await import("../../database.js");
  const core = await import("../wallet/wallet-core.js"), finance = await import("../wallet/wallet-finance.js");
  const monthly = await import("./monthly-finance.service.js");
  const { postLedgerEntry } = await import("./ledger-posting.js");
  const { WalletPayoutService, WalletDestinationService } = await import("../wallet/wallet-payout.js");
  const { WalletProofService } = await import("../wallet/wallet-funding.js");
  const { BookingCompletionService } = await import("./booking-completion.service.js");
  const { CustomerCollectionService } = await import("./customer-collection.service.js");
  const { PartnerStatementService } = await import("./partner-statement.service.js");
  const { financeMonth } = await import("@fourth-piramida/access");
  const { writeFinanceCsv } = await import("./finance-export.js");
  const note = "Verified fictional financial audit regression evidence";
  const actor = await db.user.create({ data: { name: "Fictional financial owner", email: `money-${randomUUID()}@example.invalid`, role: "PLATFORM_ADMIN", emailVerified: true } });
  for (const code of ["USD", "EUR", "GBP"]) await db.settlementCurrency.upsert({ where: { code }, create: { code, displayName: code, isEnabled: true }, update: { isEnabled: true } });
  await db.commercialFxRate.updateMany({ where: { currencyCode: "EUR", effectiveTo: null }, data: { effectiveTo: new Date() } });
  await db.commercialFxRate.create({ data: { currencyCode: "EUR", unitsPerUsd: "2.00000000", createdByUserId: actor.id } });
  const company = () => db.partnerCompany.create({ data: { legalName: `Fictional money ${randomUUID()}`, status: "ACTIVE" } });
  type Company = Awaited<ReturnType<typeof company>>;
  const ledger = (p: Company, amount: string, type: "MANUAL_ADJUSTMENT" | "FINANCE_RETURN_CREDIT" = "MANUAL_ADJUSTMENT", currencyCode = "USD", postedAt = new Date()) => postLedgerEntry(db, { data: {
    partnerCompanyId: p.id, currencyCode, signedAmount: amount, type, origin: "PLATFORM_ADMIN", createdByUserId: actor.id, sourceEntityType: "MONEY_REGRESSION", sourceEntityId: randomUUID(), postedAt, idempotencyKey: randomUUID(),
  } });
  const credit = (p: Company, amount: string) => core.walletTransaction(p.id, tx => core.operation(tx, { partnerId: p.id, action: "REGRESSION_CREDIT", requestId: randomUUID(), fields: [amount], actorId: actor.id, sourceType: "MONEY_REGRESSION", sourceId: randomUUID(), reason: note }, [
    { account: "WALLET", currency: "USD", amount: core.cents(amount) }, { account: "OFFLINE_CLEARING", currency: "USD", amount: -core.cents(amount) },
  ]));
  const payout = new WalletPayoutService(), destinations = new WalletDestinationService();
  const proof = new WalletProofService({ async put() {}, async get() { return Buffer.from("%PDF-fictional"); }, async remove() {} });
  async function withdrawalQuote(p: Company, amount: string, fundingSource: "WALLET" | "FINANCE" = "WALLET") {
    const d = await destinations.save(p.id, actor.id, { label: "Fictional bank", currencies: ["USD"], accountName: "Fictional", accountNumber: "00001234", bankName: "Fictional bank", reason: note });
    await destinations.review(p.id, actor.id, d.revisionId, "VERIFY", note);
    const route = await payout.route(p.id, actor.id, { name: "Fictional no-fee USD", sourceCurrency: "USD", payoutCurrency: "USD", fixedFee: "0", percentFee: "0", zeroFeesConfirmed: true, isActive: true, reason: note });
    const q = await payout.preview(p.id, { fundingSource, amount, sourceCurrency: "USD", routeId: route.id, destinationRevisionId: d.revisionId });
    return q;
  }
  async function withdrawal(p: Company, amount: string, fundingSource: "WALLET" | "FINANCE" = "WALLET") {
    return payout.request(p.id, actor.id, randomUUID(), (await withdrawalQuote(p, amount, fundingSource)).id);
  }
  async function finish(p: Company, row: Awaited<ReturnType<typeof withdrawal>>, actual: string, fee?: string) {
    await payout.transition(p.id, actor.id, row.id, { expectedVersion: 0, action: "APPROVE", reason: note });
    await payout.transition(p.id, actor.id, row.id, { expectedVersion: 1, action: "START", reason: note });
    const attempt = await db.walletPaymentAttempt.findUniqueOrThrow({ where: { payoutRequestId: row.id } });
    const receipt = await proof.upload(p.id, actor.id, "WALLET_PAYOUT", "fictional.pdf", "application/pdf", Buffer.from(`%PDF-1.7 fictional ${randomUUID()}`));
    await payout.paid(p.id, actor.id, row.id, { requestId: randomUUID(), expectedVersion: 2, attemptId: attempt.id, receiptId: receipt.id, externalReference: randomUUID(), occurredAt: new Date().toISOString(), paidAmount: actual, paidCurrency: "USD", ...(fee ? { feeDeducted: fee, feeReason: note } : {}), reason: note });
    return db.financialOperation.findFirstOrThrow({ where: { sourceId: row.id, action: "PAYOUT_PAID" }, include: { postings: true } });
  }
  async function booking(p: Company, actual = "30.00") {
    const b = await db.booking.create({ data: { partnerCompanyId: p.id, approvalStatus: "CONFIRMED", completionStatus: "COMPLETED", businessRulesVersion: 2, customerCurrencyCode: "USD", customerSellingAmount: "150.00", customerCollectionMode: "FOURTH_PIRAMIDA", expectedFpCollectionAmount: "150.00", adultCount: 1, settlementCurrencyCode: "USD", serviceDate: new Date("2026-01-01"), serviceStartsAt: new Date("2026-01-01T10:00:00Z"), serviceEndsAt: new Date("2026-01-01T12:00:00Z"), createdByUserId: actor.id, updatedByUserId: actor.id } });
    await db.bookingCommercialSnapshot.create({ data: { bookingId: b.id, baseUsdAmount: "100.00", addonUsdAmount: "0.00", discountUsdAmount: "0.00", finalUsdAmount: "100.00", settlementCurrencyCode: "USD", settlementAmount: "100.00", unitsPerUsd: "1.00000000", details: { test: true }, confirmedByUserId: actor.id } });
    await db.paymentMethod.upsert({ where: { code: "REGRESSION_CASH" }, create: { code: "REGRESSION_CASH", name: "Fictional cash", isActive: true, forCustomerCollection: true }, update: {} });
    await db.bookingCustomerCollection.create({ data: { bookingId: b.id, collector: "FOURTH_PIRAMIDA", kind: "PAYMENT", signedAmount: actual, currencyCode: "USD", methodCode: "REGRESSION_CASH", occurredAt: new Date(), recordedByUserId: actor.id } });
    return b;
  }
  try {
    await t.test("F1 unverified credit cannot sweep, verified source is allocated once and retry cannot sweep new money", async () => {
      const p = await company(), entry = await ledger(p, "-100.00"), firstId = randomUUID();
      const before = await core.walletTransaction(p.id, tx => finance.sweepPartnerCommercialCredits(tx, p.id, actor.id, firstId));
      assert.equal(before.totalSweptUsd, "0.00"); assert.equal(before.skipped[0]?.reason, "FINANCE_UNAVAILABLE");
      await new finance.WalletFinanceService().verifyCredit(p.id, actor.id, entry.id, note);
      const id = randomUUID(), outcomes = await Promise.all([0, 1].map(() => core.walletTransaction(p.id, tx => finance.sweepPartnerCommercialCredits(tx, p.id, actor.id, id))));
      assert.deepEqual(outcomes[0], outcomes[1]); assert.equal(outcomes[0]!.totalSweptUsd, "100.00"); assert.equal((await core.balance(db, p.id)).total, 10000n);
      assert.equal(await db.financeAllocation.count({ where: { sourceLedgerEntryId: entry.id, state: "CONSUMED", sourceType: "TRANSFER" } }), 1);
      await ledger(p, "-25.00", "FINANCE_RETURN_CREDIT");
      assert.deepEqual(await core.walletTransaction(p.id, tx => finance.sweepPartnerCommercialCredits(tx, p.id, actor.id, id)), outcomes[0]);
      assert.equal((await core.balance(db, p.id)).total, 10000n);
    });
    await t.test("F1 held payout credit and suspended accounts remain protected", async () => {
      const p = await company(); await ledger(p, "-100.00", "FINANCE_RETURN_CREDIT");
      const row = await withdrawal(p, "100", "FINANCE");
      assert.equal((await core.walletTransaction(p.id, tx => finance.sweepPartnerCommercialCredits(tx, p.id, actor.id, randomUUID()))).totalSweptUsd, "0.00");
      assert.equal((await core.balance(db, p.id)).total, 0n);
      assert.equal((await db.financeAllocation.aggregate({ where: { sourceId: row.id, state: "RESERVED" }, _sum: { amount: true } }))._sum.amount?.toFixed(2), "100.00");
      await db.partnerCompany.update({ where: { id: p.id }, data: { status: "SUSPENDED" } });
      await assert.rejects(core.walletTransaction(p.id, tx => finance.sweepPartnerCommercialCredits(tx, p.id, actor.id, randomUUID())), (e: { code?: string }) => e.code === "FUNDS_RESTRICTED");
    });
    await t.test("F5 bulk selection keeps currencies separate and replays the original company selection", async () => {
      const p = await company(); await ledger(p, "-100.00", "FINANCE_RETURN_CREDIT"); await ledger(p, "200.00", "MANUAL_ADJUSTMENT", "EUR");
      const id = randomUUID(), first = await finance.sweepAllCommercialCredits(actor.id, id);
      assert.equal(first.details.find(r => r.partnerId === p.id)?.totalSweptUsd, "100.00");
      const later = await company(); await ledger(later, "-80.00", "FINANCE_RETURN_CREDIT");
      await finance.sweepAllCommercialCredits(actor.id, id); assert.equal((await core.balance(db, later.id)).total, 0n);
    });
    await t.test("F1 unresolved disputes, unposted bookings and a suspended Wallet block sweeping", async () => {
      const p = await company(), entry = await ledger(p, "-100.00");
      await new finance.WalletFinanceService().verifyCredit(p.id, actor.id, entry.id, note);
      const { DisputeService } = await import("./dispute.service.js");
      await new DisputeService({ async put() {}, async get() { return Buffer.from("%PDF-fictional"); }, async remove() {} }).open({ targetType: "ADJUSTMENT", targetId: entry.id, subject: "Verify fictional disputed credit", reason: note, actorId: actor.id, scopePartnerCompanyId: null });
      assert.equal((await core.walletTransaction(p.id, tx => finance.sweepPartnerCommercialCredits(tx, p.id, actor.id, randomUUID()))).totalSweptUsd, "0.00");
      const p2 = await company(), b = await booking(p2, "150.00");
      await postLedgerEntry(db, { data: { partnerCompanyId: p2.id, bookingId: b.id, currencyCode: "USD", signedAmount: "-50.00", type: "PARTNER_CREDIT", origin: "PLATFORM_ADMIN", createdByUserId: actor.id, sourceEntityType: "MONEY_REGRESSION", sourceEntityId: b.id, idempotencyKey: randomUUID() } });
      assert.equal((await core.walletTransaction(p2.id, tx => finance.sweepPartnerCommercialCredits(tx, p2.id, actor.id, randomUUID()))).totalSweptUsd, "0.00");
      const p3 = await company(); await ledger(p3, "-50.00", "FINANCE_RETURN_CREDIT");
      await core.walletTransaction(p3.id, tx => tx.partnerWallet.update({ where: { partnerCompanyId: p3.id }, data: { status: "SUSPENDED", version: { increment: 1 } } }));
      await assert.rejects(core.walletTransaction(p3.id, tx => finance.sweepPartnerCommercialCredits(tx, p3.id, actor.id, randomUUID())), (e: { code?: string }) => e.code === "FUNDS_RESTRICTED");
    });
    await t.test("F1 a sweep racing a Finance payout cannot spend the same source twice", async () => {
      const p = await company(); await ledger(p, "-100.00", "FINANCE_RETURN_CREDIT");
      const q = await withdrawalQuote(p, "100", "FINANCE"), id = randomUUID();
      await Promise.allSettled([payout.request(p.id, actor.id, randomUUID(), q.id), core.walletTransaction(p.id, tx => finance.sweepPartnerCommercialCredits(tx, p.id, actor.id, id))]);
      const held = await db.financeAllocation.aggregate({ where: { partnerCompanyId: p.id, state: "RESERVED" }, _sum: { amount: true } });
      assert.equal((await core.balance(db, p.id)).total + core.cents(held._sum.amount ?? "0", true), 10000n);
    });
    await t.test("F2 month-end defers without consuming holds; paying then closing creates correctly attributed debt", async () => {
      const p = await company(); await credit(p, "200"); const row = await withdrawal(p, "200");
      await ledger(p, "100.00", "MANUAL_ADJUSTMENT", "USD", new Date("2099-10-15T12:00:00Z"));
      const at = new Date("2099-11-01T12:00:00Z");
      const pending = await monthly.closePartnerFinanceMonth(p.id, "2099-10", "USD", at);
      assert.equal(pending.deferred, "PAYOUT_FUNDS_RESERVED"); assert.equal((await core.balance(db, p.id)).total, 20000n);
      assert.equal(await db.monthlyFinanceSettlement.count({ where: { partnerCompanyId: p.id } }), 0);
      const run = await monthly.runMonthlyFinance(at, p.id); assert.deepEqual(run.deferredPartners, [p.id]);
      assert.equal((await db.monthlyFinanceCutover.findUniqueOrThrow({ where: { partnerCompanyId: p.id } })).completedAt, null);
      await finish(p, row, "200"); await monthly.runMonthlyFinance(at, p.id);
      assert.equal((await core.balance(db, p.id)).total, -10000n); assert.equal((await monthly.monthlyOverdue(db, p.id))[0]?.remainingUsd, "100.00");
      await credit(p, "50"); assert.equal((await monthly.monthlyOverdue(db, p.id))[0]?.remainingUsd, "50.00");
      assert.equal((await monthly.closePartnerFinanceMonth(p.id, "2099-10", "USD", at)).existing, true);
    });
    await t.test("F2 concurrent month-end and withdrawal preserve backing; cancellation releases a deferred bill", async () => {
      const p = await company(); await credit(p, "200"); await ledger(p, "100.00", "MANUAL_ADJUSTMENT", "USD", new Date("2096-10-15T12:00:00Z"));
      const q = await withdrawalQuote(p, "200"), at = new Date("2096-11-01T12:00:00Z");
      await Promise.allSettled([payout.request(p.id, actor.id, randomUUID(), q.id), monthly.closePartnerFinanceMonth(p.id, "2096-10", "USD", at)]);
      const cash = await core.balance(db, p.id); assert.ok(cash.total >= cash.reserved);
      const held = await db.walletPayoutRequest.findFirst({ where: { partnerCompanyId: p.id, status: "PENDING_REVIEW" } });
      if (held) await payout.transition(p.id, actor.id, held.id, { expectedVersion: 0, action: "CANCEL", reason: note });
      await monthly.closePartnerFinanceMonth(p.id, "2096-10", "USD", at);
      assert.equal((await core.balance(db, p.id)).total, 10000n); assert.equal((await core.balance(db, p.id)).reserved, 0n);
      assert.equal((await monthly.monthlyOverdue(db, p.id)).length, 0);
    });
    await t.test("F6/F7 paid snapshot consumes its hold and bank fee is an explicit fee posting", async () => {
      const p = await company(); await credit(p, "100"); const row = await withdrawal(p, "100"), op = await finish(p, row, "90", "10");
      const details = op.details as { balanceSnapshot: { after: { total: string; reserved: string; available: string } } };
      assert.deepEqual(details.balanceSnapshot.after, { total: "0.00", reserved: "0.00", available: "0.00" });
      assert.equal(op.postings.find(r => r.account === "FEE_CLEARING")?.signedAmount.toFixed(2), "10.00");
      assert.equal(op.postings.filter(r => r.account === "FX_CLEARING").length, 0); assert.equal((await core.balance(db, p.id)).available, 0n);
      const { enrichFinancialOperations } = await import("../wallet/wallet-read.js");
      const oldSnapshot = { before: { total: "100.00", reserved: "100.00", available: "0.00" }, impact: { total: "-100.00", reserved: "0.00", available: "-100.00" }, after: { total: "0.00", reserved: "100.00", available: "-100.00" } };
      const [display] = await enrichFinancialOperations(db, p.id, [{ ...op, details: { balanceSnapshot: oldSnapshot } }]);
      const corrected = display!.details as { balanceSnapshot: { after: { reserved: string; available: string }; readReconciliation: string } };
      assert.equal(corrected.balanceSnapshot.after.reserved, "0.00"); assert.equal(corrected.balanceSnapshot.after.available, "0.00");
      assert.equal(corrected.balanceSnapshot.readReconciliation, "PAYOUT_HOLD_CAPTURE");
      assert.deepEqual((await db.financialOperation.findUniqueOrThrow({ where: { id: op.id } })).details, op.details);
    });
    await t.test("F8/F12 missing FX returns native debt, credits and Wallet without inventing zero due", async () => {
      const p = await company(); await db.commercialFxRate.deleteMany({ where: { currencyCode: "GBP" } });
      await ledger(p, "25.00", "MANUAL_ADJUSTMENT", "GBP"); await ledger(p, "-10.00", "MANUAL_ADJUSTMENT"); await credit(p, "200");
      const summary = await monthly.monthlyFinanceSummary(p.id, { period: "ALL" });
      assert.equal(summary.selected.amountUsd, null); assert.deepEqual(summary.selected.missingRates, ["GBP"]); assert.equal(summary.selected.currencies[0]?.amount, "25.00");
      assert.equal(summary.walletUsd, "200.00"); assert.equal(summary.financeCredits[0]?.unavailable, "10.00"); assert.equal(summary.calendar, "Africa/Cairo");
    });
    await t.test("F11 reports expose billing calendar and actual UTC timestamp without changing frozen statements", async () => {
      const p = await company(); await ledger(p, "75.00", "MANUAL_ADJUSTMENT", "USD", new Date("2025-10-31T22:30:00Z"));
      const statement = await new PartnerStatementService().prepare({ partnerCompanyId: p.id, currencyCode: "USD", periodStart: new Date("2025-10-01"), periodEnd: new Date("2025-11-01"), actorId: actor.id });
      assert.equal(statement.closingBalance.toFixed(2), "75.00"); assert.equal(financeMonth(new Date("2025-10-31T22:30:00Z")), "2025-11");
      let csv = ""; await writeFinanceCsv(p.id, { period: "ALL" }, async chunk => { csv += chunk; });
      assert.match(csv, /Actual posting timestamp \(UTC\)/); assert.match(csv, /Africa\/Cairo/); assert.match(csv, /SOURCE_BILLING_MONTH/);
    });
    await t.test("F10 deferred source validation rejects and rolls back a malformed batch, including immediate mode", async () => {
      const p = await company(); await ledger(p, "10.00", "MANUAL_ADJUSTMENT", "USD", new Date("2098-10-15T12:00:00Z"));
      await db.$executeRawUnsafe(`CREATE FUNCTION ${schema}.bad_monthly_source() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.amount:=NEW.amount+0.01; RETURN NEW; END $$`);
      await db.$executeRawUnsafe(`CREATE TRIGGER bad_monthly_source BEFORE INSERT ON ${schema}.monthly_finance_sources FOR EACH ROW EXECUTE FUNCTION ${schema}.bad_monthly_source()`);
      try { await assert.rejects(monthly.closePartnerFinanceMonth(p.id, "2098-10", "USD", new Date("2098-11-01T12:00:00Z")), /reconcile|mismatch|constraint/i); }
      finally { await db.$executeRawUnsafe(`DROP TRIGGER bad_monthly_source ON ${schema}.monthly_finance_sources`); }
      assert.equal((await core.balance(db, p.id)).total, 0n); assert.equal(await db.monthlyFinanceSettlement.count({ where: { partnerCompanyId: p.id } }), 0);
      const result = await monthly.closePartnerFinanceMonth(p.id, "2098-10", "USD", new Date("2098-11-01T12:00:00Z")); assert.ok(result.id);
      await assert.rejects(db.$transaction(async tx => {
        await tx.$executeRawUnsafe(`INSERT INTO ${schema}.monthly_finance_validation_work VALUES (txid_current(),$1::uuid)`, result.id);
        await tx.$executeRawUnsafe("SET CONSTRAINTS ALL IMMEDIATE");
        await tx.monthlyFinanceSettlement.update({ where: { id: result.id! }, data: { remainingOverdueUsd: "9.99" } });
      }), /reconcile|constraint/i);
      assert.equal(await db.monthlyFinanceValidationWork.count(), 0);
    });
    await t.test("F1/F3/F4/F12 HTTP permissions, explicit approval, stale review detection and unposted counts", async () => {
      const { auth } = await import("../../auth.js"), { createApp } = await import("../../app.js");
      const role = await db.accessRole.create({ data: { workspace: "PLATFORM", name: "Finance recorder only", bookingScope: "ALL", permissions: ["finance.view", "finance.record"] } });
      const staff = await db.user.create({ data: { name: "Fictional recorder", email: `recorder-${randomUUID()}@example.invalid`, role: "PLATFORM_STAFF", emailVerified: true, accessRoleId: role.id } });
      const password = "Fictional-money-regression-password!", hash = await (await auth.$context).password.hash(password);
      for (const u of [actor, staff]) await db.account.create({ data: { userId: u.id, accountId: u.id, providerId: "credential", password: hash } });
      const server = createApp({ rateLimiter: (_req, _res, next) => next() }).listen(0, "127.0.0.1"); await once(server, "listening"); const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
      const origin = (await import("../../env.js")).env.WEB_ORIGIN;
      async function login(email: string) { const r = await fetch(base + "/api/auth/sign-in/email", { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ email, password }) }); assert.equal(r.status, 200, await r.clone().text()); return r.headers.getSetCookie().map(s => s.split(";")[0]).join("; "); }
      const post = (path: string, body: unknown, cookie: string) => fetch(base + path, { method: "POST", headers: { cookie, origin, "content-type": "application/json" }, body: JSON.stringify(body) });
      try {
        const staffCookie = await login(staff.email), ownerCookie = await login(actor.email), p = await company(); await ledger(p, "-100.00", "FINANCE_RETURN_CREDIT");
        assert.equal((await post(`/api/platform/finance/partners/${p.id}/sweep-credits`, { requestId: randomUUID() }, staffCookie)).status, 403);
        assert.equal((await post(`/api/platform/finance/partners/${p.id}/sweep-credits`, {}, ownerCookie)).status, 400);
        const shortfallBooking = await booking(p, "30.00");
        const shortfallPath = `/api/platform/bookings/submitted/${shortfallBooking.id}/complete`;
        const shortfallRes = await post(shortfallPath, {}, ownerCookie);
        assert.equal(shortfallRes.status, 200);
        const shortfallData = (await shortfallRes.json() as { data: { status: string } }).data;
        assert.equal(shortfallData.status, "COMPLETED");
        assert.notEqual((await db.booking.findUniqueOrThrow({ where: { id: shortfallBooking.id } })).financialPostedAt, null);

        const b = await booking(p, "160.00"), path = `/api/platform/bookings/submitted/${b.id}/complete`;
        const first = await post(path, {}, ownerCookie); assert.equal(first.status, 200); const preview = (await first.json() as { data: { status: string } }).data;
        assert.equal(preview.status, "COMPLETED");
        assert.notEqual((await db.booking.findUniqueOrThrow({ where: { id: b.id } })).financialPostedAt, null);
        await db.booking.create({ data: { partnerCompanyId: p.id, approvalStatus: "CONFIRMED", completionStatus: "COMPLETED", createdByUserId: actor.id, updatedByUserId: actor.id } });
        const queue = await fetch(base + `/api/platform/bookings/financial-reviews?paged=1&partnerCompanyId=${p.id}`, { headers: { cookie: ownerCookie } });
        const state = (await queue.json() as { data: { total: number; processing: { unposted: number; missingSnapshot: number } } }).data;
        assert.equal(state.total, 0); assert.equal(state.processing.unposted, 1); assert.equal(state.processing.missingSnapshot, 1);
      } finally { server.closeAllConnections(); await new Promise<void>((resolve, reject) => server.close(e => e ? reject(e) : resolve())); }
    });
    // Excess cash from overcollection completes without review hold under non-blocking collection rules
    assert.equal((await new BookingCompletionService().complete((await booking(await company(), "160.00")).id, actor.id)).status, "COMPLETED");
  } finally { await db.$disconnect(); }
});
