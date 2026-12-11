import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env["TEST_DATABASE_URL"];
test("Wallet: atomic offline funding, reservations, Finance allocations and bank payout ownership", { skip: !url || !/^fp_test_/.test(new URL(url).searchParams.get("schema") ?? "") }, async t => {
  process.env["DATABASE_URL"] = url!;
  const { database: db, databaseSchemaSql: schema } = await import("../../database.js");
  const core = await import("./wallet-core.js"), { WalletFundingService, WalletProofService } = await import("./wallet-funding.js"), { WalletFinanceService, WalletRecoveryService, financeEligibility } = await import("./wallet-finance.js"), { WalletDestinationService, WalletPayoutService } = await import("./wallet-payout.js");
  const funding = new WalletFundingService(), finance = new WalletFinanceService(), payout = new WalletPayoutService(), destination = new WalletDestinationService(), recovery = new WalletRecoveryService();
  const actor = await db.user.create({ data: { name: "Wallet test Admin", email: `wallet-${randomUUID()}@example.invalid`, role: "PLATFORM_ADMIN" } });
  const partner = await db.partnerCompany.create({ data: { legalName: "Wallet isolated fictional Partner", status: "ACTIVE" } });
  const user = await db.user.create({ data: { name: "Wallet test Partner", email: `wallet-${randomUUID()}@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: partner.id } });
  const other = await db.partnerCompany.create({ data: { legalName: "Other wallet test Partner", status: "ACTIVE" } });
  await db.settlementCurrency.upsert({ where: { code: "USD" }, update: { isEnabled: true }, create: { code: "USD", displayName: "US Dollar", isEnabled: true } });
  let proofReads = 0;
  const bytes = new Map<string, Buffer>(), proofs = new WalletProofService({ async put(k, b) { bytes.set(k, b); }, async get(k) { proofReads++; return bytes.get(k)!; }, async remove(k) { bytes.delete(k); } });
  const receipt = async (purpose: "WALLET_TOP_UP" | "WALLET_PAYOUT" = "WALLET_TOP_UP") => proofs.upload(partner.id, purpose === "WALLET_TOP_UP" ? user.id : actor.id, purpose, "receipt.pdf", "application/pdf", Buffer.from(`%PDF-1.7 fictional-${randomUUID()}`));
  let methodId = "", topUpId = "", destId = "", revisionId = "", routeId = "";
  const topup = async (value: string) => { const r = await receipt(); return funding.topUp(partner.id, user.id, { requestId: randomUUID(), methodRevisionId: methodId, receiptId: r.id, amount: value, currency: "USD", reference: randomUUID() }); };
  const approve = (id: string, value: string) => funding.decideTopUp(partner.id, actor.id, id, { requestId: randomUUID(), expectedVersion: 0, decision: "APPROVE", gross: value, fee: "0", zeroFeesConfirmed: true, reason: "Verified fictional offline payment" });
  try {
    await t.test("WAL-01/02 receiving instructions are published and receipt submission adds no balance", async () => {
      const m = await funding.saveMethod(partner.id, actor.id, { name: "Fictional bank", kind: "BANK_TRANSFER", currencies: ["USD"], details: { Account: "Fictional account 1234", Instructions: "Use your Partner reference" }, status: "PUBLISHED", reason: "Publish fictional receiving details" });
      methodId = (await db.walletPaymentMethodRevision.findFirstOrThrow({ where: { methodId: m.id } })).id;
      const row = await topup("200"); topUpId = row.id;
      assert.equal((await core.balance(db, partner.id)).total, 0n);
      assert.ok((await db.financeReceipt.findUniqueOrThrow({ where: { id: row.receiptId } })).claimedAt);
      const readsBefore = proofReads;
      const metadata = await proofs.info(partner.id, row.receiptId, user.id);
      assert.equal(metadata.id, row.receiptId); assert.ok(metadata.byteSize > 0); assert.equal(proofReads, readsBefore, "Receipt metadata must not read/decrypt the original file.");
      assert.ok((await proofs.download(partner.id, row.receiptId, user.id)).bytes.length > 0); assert.equal(proofReads, readsBefore + 1);
      await assert.rejects(proofs.info(other.id, row.receiptId, actor.id), /not found/);
      await assert.rejects(proofs.download(other.id, row.receiptId, actor.id), /not found/);
    });
    await t.test("WAL-03 concurrent approval credits once; retry survives finalization", async () => {
      const input = { requestId: randomUUID(), expectedVersion: 0, decision: "APPROVE" as const, gross: "200", fee: "0", zeroFeesConfirmed: true, reason: "Verified fictional offline payment" };
      const rows = await Promise.all([funding.decideTopUp(partner.id, actor.id, topUpId, input), funding.decideTopUp(partner.id, actor.id, topUpId, input)]);
      assert.equal(rows[0]?.id, rows[1]?.id); assert.equal((await core.balance(db, partner.id)).total, 20000n);
      await assert.rejects(funding.decideTopUp(partner.id, actor.id, topUpId, { ...input, gross: "201" }), /different operation/);
    });
    await t.test("WAL-04 fees need explicit zero confirmation and audit failure rolls back", async () => {
      const row = await topup("10"); await assert.rejects(funding.decideTopUp(partner.id, actor.id, row.id, { requestId: randomUUID(), expectedVersion: 0, decision: "APPROVE", gross: "10", fee: "0", reason: "Verified fictional transfer" }), /zero fees/);
      await db.$executeRawUnsafe(`CREATE FUNCTION ${schema}.wallet_test_audit_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action='TOP_UP_APPROVED' THEN RAISE EXCEPTION 'fictional audit failure'; END IF; RETURN NEW; END $$`);
      await db.$executeRawUnsafe(`CREATE TRIGGER wallet_test_audit_fail BEFORE INSERT ON ${schema}.administrative_audit_events FOR EACH ROW EXECUTE FUNCTION ${schema}.wallet_test_audit_fail()`);
      try { await assert.rejects(approve(row.id, "10"), /fictional audit failure/); } finally { await db.$executeRawUnsafe(`DROP TRIGGER wallet_test_audit_fail ON ${schema}.administrative_audit_events`); }
      assert.equal((await db.walletTopUpRequest.findUniqueOrThrow({ where: { id: row.id } })).status, "PENDING_REVIEW"); assert.equal((await core.balance(db, partner.id)).total, 20000n);
    });
    await t.test("WAL-05 competing reservations cannot overspend and release preserves the journal", async () => {
      const sourceIds = [randomUUID(), randomUUID()]; const outcomes = await Promise.allSettled(sourceIds.map(source => core.walletTransaction(partner.id, tx => core.reserve(tx, partner.id, "BOOKING", source, 15000n, user.id, "Fictional booking hold"))));
      assert.equal(outcomes.filter(o => o.status === "fulfilled").length, 1); assert.equal((await core.balance(db, partner.id)).available, 5000n);
      await core.walletTransaction(partner.id, async tx => { for (const source of sourceIds) await core.reserve(tx, partner.id, "BOOKING", source, 0n, actor.id, "Release fictional booking hold"); });
      assert.equal((await core.balance(db, partner.id)).total, 20000n);
    });
    await t.test("WAL-06 database rejects unbalanced journals and history mutation", async () => {
      await assert.rejects(core.walletTransaction(partner.id, async tx => { await tx.financialOperation.create({ data: { partnerCompanyId: partner.id, action: "INVALID", requestId: randomUUID(), requestHash: "a".repeat(64), businessKey: randomUUID(), actorId: actor.id, sourceType: "WALLET", sourceId: partner.id, reason: "Invalid operation must roll back", details: {} } }); }), /balance/);
      const op = await db.financialOperation.findFirstOrThrow(); await assert.rejects(db.financialOperation.update({ where: { id: op.id }, data: { reason: "Forbidden history rewrite" } }), /immutable/);
    });
    await t.test("WAL-07 bank details encrypted, edit invalidates verification and ordinary reads stay masked", async () => {
      const d = await destination.save(partner.id, user.id, { label: "Fictional USD bank", currencies: ["USD"], accountName: "Fictional Agency", bankName: "Test Bank", accountNumber: "987654321098", reason: "Submit fictional payout destination" }); destId = d.id; revisionId = d.revisionId;
      const stored = await db.walletDestinationRevision.findUniqueOrThrow({ where: { id: revisionId } }); assert.ok(!stored.encryptedDetails.includes("987654321098"));
      await destination.review(partner.id, actor.id, revisionId, "VERIFY", "Verified fictional destination ownership");
      assert.equal((await destination.reveal(partner.id, actor.id, revisionId, "Verify bank details before payout")).accountNumber, "987654321098");
    });
    await t.test("WAL-08 payout preview freezes fees; reserve then cancel releases exactly once", async () => {
      const r = await payout.route(partner.id, actor.id, { name: "USD bank", isActive: true, sourceCurrency: "USD", payoutCurrency: "USD", fixedFee: "2", percentFee: "1", zeroFeesConfirmed: false, reason: "Configure fictional payout fees" }); routeId = r.id;
      const q = await payout.preview(partner.id, { fundingSource: "WALLET", amount: "100", sourceCurrency: "USD", routeId, destinationRevisionId: revisionId });
      assert.equal((q.payload as { feeAmount: string }).feeAmount, "3.00"); const requestId = randomUUID();
      const row = await payout.request(partner.id, user.id, requestId, q.id); assert.equal((await core.balance(db, partner.id)).reserved, 10000n);
      assert.equal((await payout.request(partner.id, user.id, requestId, q.id)).id, row.id);
      await payout.transition(partner.id, user.id, row.id, { expectedVersion: 0, action: "CANCEL", reason: "Cancel fictional withdrawal before processing" }); assert.equal((await core.balance(db, partner.id)).reserved, 0n);
    });
    await t.test("WAL-09 uncertain bank outcome keeps holds; only owner records payment; duplicate paid retry safe", async () => {
      const q = await payout.preview(partner.id, { fundingSource: "WALLET", amount: "50", sourceCurrency: "USD", routeId, destinationRevisionId: revisionId }); const row = await payout.request(partner.id, user.id, randomUUID(), q.id);
      await payout.transition(partner.id, actor.id, row.id, { expectedVersion: 0, action: "APPROVE", reason: "Verified fictional payout request" });
      await payout.transition(partner.id, actor.id, row.id, { expectedVersion: 1, action: "START", reason: "Own fictional offline bank payment" });
      await payout.transition(partner.id, actor.id, row.id, { expectedVersion: 2, action: "UNKNOWN", reason: "Bank outcome not yet known" }); assert.equal((await core.balance(db, partner.id)).reserved, 5000n);
      await assert.rejects(payout.transition(partner.id, actor.id, row.id, { expectedVersion: 3, action: "CANCEL", reason: "Cannot release an uncertain bank payment" }), /unavailable/);
      const attempt = await db.walletPaymentAttempt.findUniqueOrThrow({ where: { payoutRequestId: row.id } }), r = await receipt("WALLET_PAYOUT");
      const input = { requestId: randomUUID(), expectedVersion: 3, attemptId: attempt.id, receiptId: r.id, externalReference: randomUUID(), occurredAt: new Date().toISOString(), paidAmount: row.payoutAmount.toFixed(2), paidCurrency: "USD", reason: "Verified fictional bank payment with receipt" };
      await assert.rejects(payout.paid(partner.id, user.id, row.id, input), /owner/); await payout.paid(partner.id, actor.id, row.id, input); await payout.paid(partner.id, actor.id, row.id, input);
      assert.equal((await core.balance(db, partner.id)).total, 15000n); assert.equal((await core.balance(db, partner.id)).reserved, 0n);
    });
    await t.test("WAL-10 legacy credit verification and internal transfer cannot create duplicate Finance credit", async () => {
      const credit = await db.ledgerEntry.create({ data: { partnerCompanyId: partner.id, currencyCode: "USD", signedAmount: "-30", type: "MANUAL_ADJUSTMENT", sourceEntityType: "TEST", sourceEntityId: randomUUID(), origin: "PLATFORM_ADMIN", createdByUserId: actor.id, postedAt: new Date(), idempotencyKey: randomUUID() } });
      assert.equal((await financeEligibility(db, partner.id, "USD")).eligible, 0n); await finance.verifyCredit(partner.id, actor.id, credit.id, "Verify fictional historical credit evidence");
      const q = await finance.previewTransfer(partner.id, "USD", "30"), requestId = randomUUID(); await finance.transfer(partner.id, user.id, requestId, q.id); await finance.transfer(partner.id, user.id, requestId, q.id);
      assert.equal((await core.balance(db, partner.id)).total, 18000n); assert.equal((await financeEligibility(db, partner.id, "USD")).eligible, 0n);
      assert.equal((await db.ledgerEntry.aggregate({ where: { partnerCompanyId: partner.id }, _sum: { signedAmount: true } }))._sum.signedAmount?.toFixed(2), "0.00");
    });
    await t.test("WAL-25/31 revised terms require Partner consent and destination edits never redirect a request", async () => {
      const q = await payout.preview(partner.id, { fundingSource: "WALLET", amount: "20", sourceCurrency: "USD", routeId, destinationRevisionId: revisionId });
      const row = await payout.request(partner.id, user.id, randomUUID(), q.id);
      const changed = await destination.save(partner.id, user.id, { id: destId, expectedVersion: 1, label: "Changed fictional bank", currencies: ["USD"], accountName: "Fictional Agency", bankName: "New Fictional Bank", accountNumber: "777788889999", reason: "Update fictional bank account" });
      assert.equal((await db.walletDestinationRevision.findUniqueOrThrow({ where: { id: changed.revisionId } })).status, "PENDING");
      assert.equal((await db.walletPayoutRequest.findUniqueOrThrow({ where: { id: row.id } })).destinationRevisionId, revisionId);
      const revised = await payout.preview(partner.id, { fundingSource: "WALLET", amount: "25", sourceCurrency: "USD", routeId, destinationRevisionId: revisionId, existingPayoutId: row.id });
      await payout.revise(partner.id, actor.id, row.id, 0, revised.id, "Propose a reviewed fictional withdrawal amount", false);
      assert.equal((await core.balance(db, partner.id)).reserved, 2000n);
      await assert.rejects(payout.transition(partner.id, actor.id, row.id, { expectedVersion: 1, action: "START", reason: "Cannot skip Partner acceptance" }), /unavailable/);
      const consent = await payout.consentPreview(partner.id, row.id, 1);
      await payout.revise(partner.id, user.id, row.id, 1, consent.id, "Accept reviewed revised withdrawal amount", true);
      assert.equal((await core.balance(db, partner.id)).reserved, 2500n);
      await destination.review(partner.id, actor.id, revisionId, "REVOKE", "Safety revoke the original fictional bank account");
      await assert.rejects(payout.transition(partner.id, actor.id, row.id, { expectedVersion: 2, action: "APPROVE", reason: "Cannot approve a revoked destination" }), /verified destination/);
      await payout.transition(partner.id, user.id, row.id, { expectedVersion: 2, action: "CANCEL", reason: "Cancel safely after destination revocation" });
      // A separately submitted destination is required after permanent safety revocation.
      const fresh = await destination.save(partner.id, user.id, { label: "New verified fictional bank", currencies: ["USD"], accountName: "Fictional Agency", accountNumber: "123412341234", bankName: "Fictional Bank", reason: "Submit a new fictional payout destination" });
      revisionId = fresh.revisionId; await destination.review(partner.id, actor.id, revisionId, "VERIFY", "Verified new fictional bank account ownership");
    });
    await t.test("WAL-23/24 explicit offsets preserve ledger totals and simultaneous transfer/payout cannot reuse Finance credit", async () => {
      const credit = await db.ledgerEntry.create({ data: { partnerCompanyId: partner.id, currencyCode: "USD", signedAmount: "-40", type: "PARTNER_CREDIT", sourceEntityType: "TEST", sourceEntityId: randomUUID(), origin: "PLATFORM_ADMIN", createdByUserId: actor.id, postedAt: new Date(), idempotencyKey: randomUUID() } });
      const debt = await db.ledgerEntry.create({ data: { partnerCompanyId: partner.id, currencyCode: "USD", signedAmount: "10", type: "MANUAL_ADJUSTMENT", sourceEntityType: "TEST", sourceEntityId: randomUUID(), origin: "PLATFORM_ADMIN", createdByUserId: actor.id, postedAt: new Date(), idempotencyKey: randomUUID() } });
      assert.equal((await financeEligibility(db, partner.id, "USD")).eligible, 0n);
      const before = (await db.ledgerEntry.aggregate({ where: { partnerCompanyId: partner.id }, _sum: { signedAmount: true } }))._sum.signedAmount!.toFixed(2);
      await finance.offset(partner.id, actor.id, randomUUID(), debt.id, "10", "Explicitly offset identified fictional USD debt");
      assert.equal((await db.ledgerEntry.aggregate({ where: { partnerCompanyId: partner.id }, _sum: { signedAmount: true } }))._sum.signedAmount!.toFixed(2), before);
      assert.equal((await financeEligibility(db, partner.id, "USD")).eligible, 3000n);
      const tq = await finance.previewTransfer(partner.id, "USD", "30"), pq = await payout.preview(partner.id, { fundingSource: "FINANCE", amount: "30", sourceCurrency: "USD", routeId, destinationRevisionId: revisionId });
      const results = await Promise.allSettled([finance.transfer(partner.id, user.id, randomUUID(), tq.id), payout.request(partner.id, user.id, randomUUID(), pq.id)]);
      assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
      assert.equal((await financeEligibility(db, partner.id, "USD")).eligible, 0n);
      const request = await db.walletPayoutRequest.findFirst({ where: { partnerCompanyId: partner.id, fundingSource: "FINANCE", status: "PENDING_REVIEW" } });
      if (request) await payout.transition(partner.id, user.id, request.id, { expectedVersion: 0, action: "CANCEL", reason: "Release the fictional Finance race reservation" });
      assert.ok(await db.ledgerEntry.findUnique({ where: { id: credit.id } }));
    });
    await t.test("WAL-28/33 a returned bank overpayment never creates extra Partner money", async () => {
      const before = await core.balance(db, partner.id);
      const q = await payout.preview(partner.id, { fundingSource: "WALLET", amount: "20", sourceCurrency: "USD", routeId, destinationRevisionId: revisionId });
      const row = await payout.request(partner.id, user.id, randomUUID(), q.id);
      await payout.transition(partner.id, actor.id, row.id, { expectedVersion: 0, action: "APPROVE", reason: "Approve fictional bank payment" });
      await payout.transition(partner.id, actor.id, row.id, { expectedVersion: 1, action: "START", reason: "Take ownership of fictional bank payment" });
      const attempt = await db.walletPaymentAttempt.findUniqueOrThrow({ where: { payoutRequestId: row.id } });
      await assert.rejects(payout.paid(partner.id, actor.id, row.id, { requestId: randomUUID(), expectedVersion: 2, attemptId: attempt.id, receiptId: (await receipt("WALLET_PAYOUT")).id, externalReference: randomUUID(), occurredAt: new Date().toISOString(), paidAmount: "25", paidCurrency: "USD", varianceConfirmed: true, reason: "Unapproved overpayment must be blocked" }), (error: Error & { code?: string }) => error.code === "OVERPAYMENT_RECONCILIATION_REQUIRED");
      await payout.paid(partner.id, actor.id, row.id, { requestId: randomUUID(), expectedVersion: 2, attemptId: attempt.id, receiptId: (await receipt("WALLET_PAYOUT")).id, externalReference: randomUUID(), occurredAt: new Date().toISOString(), paidAmount: "25", paidCurrency: "USD", varianceConfirmed: true, overpaymentApproved: true, reason: "Verified fictional company-funded bank overpayment" });
      const input = { requestId: randomUUID(), receiptId: (await receipt("WALLET_PAYOUT")).id, amount: "25", currency: "USD", externalReference: randomUUID(), occurredAt: new Date().toISOString(), reason: "Verified full return of fictional bank payment" };
      await payout.returned(partner.id, actor.id, row.id, input); await payout.returned(partner.id, actor.id, row.id, input);
      assert.equal((await core.balance(db, partner.id)).total, before.total - core.cents(row.feeAmount, true));
      await assert.rejects(payout.returned(partner.id, actor.id, row.id, { ...input, requestId: randomUUID(), receiptId: (await receipt("WALLET_PAYOUT")).id }), /cannot exceed/);
    });
    await t.test("FP-FIN-01 underpayment shortfall debits FX_CLEARING without debiting OFFLINE_CLEARING in source currency", async () => {
      const q = await payout.preview(partner.id, { fundingSource: "WALLET", amount: "50", sourceCurrency: "USD", routeId, destinationRevisionId: revisionId });
      const row = await payout.request(partner.id, user.id, randomUUID(), q.id);
      await payout.transition(partner.id, actor.id, row.id, { expectedVersion: 0, action: "APPROVE", reason: "Approve fictional underpaid withdrawal" });
      await payout.transition(partner.id, actor.id, row.id, { expectedVersion: 1, action: "START", reason: "Start payment attempt" });
      const attempt = await db.walletPaymentAttempt.findUniqueOrThrow({ where: { payoutRequestId: row.id } });
      const r = await receipt("WALLET_PAYOUT");
      await payout.paid(partner.id, actor.id, row.id, { requestId: randomUUID(), expectedVersion: 2, attemptId: attempt.id, receiptId: r.id, externalReference: randomUUID(), occurredAt: new Date().toISOString(), paidAmount: "40", paidCurrency: "USD", varianceConfirmed: true, reason: "Bank underpaid by 10 USD" });
      const postings = await db.financialPosting.findMany({ where: { operation: { sourceId: row.id, action: "PAYOUT_SHORTFALL" } } });
      assert.equal(postings.length, 2);
      const fxClearing = postings.find(p => p.account === "FX_CLEARING");
      const walletPosting = postings.find(p => p.account === "WALLET");
      assert.ok(fxClearing && fxClearing.signedAmount.isNegative(), "FX_CLEARING must be debited for shortfall");
      assert.ok(walletPosting && walletPosting.signedAmount.isPositive(), "WALLET must be credited with restored amount");
      const offlineDebits = postings.filter(p => p.account === "OFFLINE_CLEARING");
      assert.equal(offlineDebits.length, 0, "OFFLINE_CLEARING must not be in PAYOUT_SHORTFALL");
    });
    await t.test("WAL-10/11 foreign offline deposit freezes net credit after fees and later FX changes", async () => {
      const p = await db.partnerCompany.create({ data: { legalName: "Fictional EUR wallet", status: "ACTIVE" } });
      await db.settlementCurrency.upsert({ where: { code: "EUR" }, update: { isEnabled: true }, create: { code: "EUR", displayName: "Euro", isEnabled: true } });
      await db.commercialFxRate.updateMany({ where: { currencyCode: "EUR", effectiveTo: null }, data: { effectiveTo: new Date() } });
      await db.commercialFxRate.create({ data: { currencyCode: "EUR", unitsPerUsd: "0.90000000", referenceSource: "Fictional deposit rate", createdByUserId: actor.id } });
      const method = await funding.saveMethod(p.id, actor.id, { name: "Fictional EUR bank", kind: "BANK_TRANSFER", currencies: ["EUR"], details: { Account: "FICTIONAL-EUR-ACCOUNT" }, status: "PUBLISHED", reason: "Publish fictional EUR receiving method" });
      const mr = await db.walletPaymentMethodRevision.findFirstOrThrow({ where: { methodId: method.id } });
      const proof = await proofs.upload(p.id, actor.id, "WALLET_TOP_UP", "eur.pdf", "application/pdf", Buffer.from("%PDF-fictional-eur"));
      const row = await funding.topUp(p.id, actor.id, { requestId: randomUUID(), amount: "95", currency: "EUR", receiptId: proof.id, reference: randomUUID(), methodRevisionId: mr.id });
      await funding.decideTopUp(p.id, actor.id, row.id, { requestId: randomUUID(), expectedVersion: 0, decision: "APPROVE", gross: "95", fee: "5", reason: "Verified ninety net EUR received at frozen rate" });
      assert.equal((await core.balance(db, p.id)).total, 10000n);
      await db.commercialFxRate.updateMany({ where: { currencyCode: "EUR", effectiveTo: null }, data: { effectiveTo: new Date() } });
      await db.commercialFxRate.create({ data: { currencyCode: "EUR", unitsPerUsd: "1.20000000", referenceSource: "Fictional later EUR rate", createdByUserId: actor.id } });
      await funding.saveMethod(p.id, actor.id, { id: method.id, expectedVersion: 1, name: "Changed fictional EUR bank", kind: "BANK_TRANSFER", currencies: ["EUR"], details: { Account: "CHANGED-FICTIONAL-EUR" }, status: "PUBLISHED", reason: "Change receiving instructions for future deposits" });
      assert.equal((await core.balance(db, p.id)).total, 10000n); assert.equal((await db.walletTopUpRequest.findUniqueOrThrow({ where: { id: row.id } })).methodRevisionId, mr.id);
      const bank = await destination.save(p.id, actor.id, { label: "Fictional EUR payout", currencies: ["EUR"], accountName: "Fictional agency", bankName: "Fictional EUR bank", accountNumber: "EUR-ONLY-1234", reason: "Submit fictional foreign payout account" });
      await destination.review(p.id, actor.id, bank.revisionId, "VERIFY", "Verified fictional EUR account ownership");
      const corridor = await payout.route(p.id, actor.id, { name: "Fictional USD to EUR route", isActive: true, sourceCurrency: "USD", payoutCurrency: "EUR", fixedFee: "2", percentFee: "0.5", zeroFeesConfirmed: false, reason: "Configure fictional cross-currency fees" });
      const terms = { fundingSource: "WALLET" as const, amount: "100", sourceCurrency: "USD", routeId: corridor.id, destinationRevisionId: bank.revisionId };
      const stale = await payout.preview(p.id, terms); assert.equal((stale.payload as { payoutAmount: string }).payoutAmount, "117.00");
      await db.commercialFxRate.updateMany({ where: { currencyCode: "EUR", effectiveTo: null }, data: { effectiveTo: new Date() } });
      await db.commercialFxRate.create({ data: { currencyCode: "EUR", unitsPerUsd: "1.30000000", createdByUserId: actor.id } });
      await assert.rejects(payout.request(p.id, actor.id, randomUUID(), stale.id), /exchange rate changed|terms changed/);
      const fresh = await payout.preview(p.id, terms), request = await payout.request(p.id, actor.id, randomUUID(), fresh.id);
      assert.equal(request.payoutAmount.toFixed(2), "126.75"); assert.equal(request.feeAmount.toFixed(2), "2.50");
      await db.commercialFxRate.updateMany({ where: { currencyCode: "EUR", effectiveTo: null }, data: { effectiveTo: new Date() } });
      await db.commercialFxRate.create({ data: { currencyCode: "EUR", unitsPerUsd: "1.40000000", createdByUserId: actor.id } });
      await payout.transition(p.id, actor.id, request.id, { expectedVersion: 0, action: "APPROVE", reason: "Approve the accepted frozen EUR terms" });
      await payout.transition(p.id, actor.id, request.id, { expectedVersion: 1, action: "START", reason: "Own the fictional EUR bank payment" });
      const attempt = await db.walletPaymentAttempt.findUniqueOrThrow({ where: { payoutRequestId: request.id } });
      const bankProof = await proofs.upload(p.id, actor.id, "WALLET_PAYOUT", "bank-eur.pdf", "application/pdf", Buffer.from("%PDF-fictional-EUR-bank"));
      await payout.paid(p.id, actor.id, request.id, { requestId: randomUUID(), expectedVersion: 2, attemptId: attempt.id, receiptId: bankProof.id, externalReference: randomUUID(), occurredAt: new Date().toISOString(), paidAmount: "126.75", paidCurrency: "EUR", reason: "Verified fictional payment using accepted frozen EUR terms" });
      assert.equal((await core.balance(db, p.id)).total, 0n);
      const returnedProof = await proofs.upload(p.id, actor.id, "WALLET_PAYOUT", "returned-eur.pdf", "application/pdf", Buffer.from("%PDF-fictional-EUR-return"));
      await payout.returned(p.id, actor.id, request.id, { requestId: randomUUID(), receiptId: returnedProof.id, amount: "126.75", currency: "EUR", externalReference: randomUUID(), occurredAt: new Date().toISOString(), reason: "Verified return converted with the original accepted EUR rate" });
      assert.equal((await core.balance(db, p.id)).total, 9750n, "Original fee is retained; later FX never changes returned Partner entitlement");
    });
    await t.test("WAL-37 more than one thousand history records remain reachable with scoped cursors", async () => {
      const { walletPage } = await import("./wallet-read.js");
      const historyPartner = await db.partnerCompany.create({ data: { legalName: "Fictional long wallet history", status: "ACTIVE" } });
      await db.partnerWallet.create({ data: { partnerCompanyId: historyPartner.id } });
      await db.walletEvent.createMany({ data: Array.from({ length: 1001 }, () => ({ partnerCompanyId: historyPartner.id, sourceType: "WALLET", sourceId: historyPartner.id, action: "TEST_HISTORY", actorId: actor.id, reason: "Fictional pagination evidence", details: {} })) });
      let cursor: string | null = null; const seen = new Set<string>();
      do { const page = await walletPage(historyPartner.id, "activity", cursor, null, 100); assert.equal(page.total, 1001); for (const item of page.items as { id: string }[]) { assert.ok(!seen.has(item.id)); seen.add(item.id); } cursor = page.nextCursor; } while (cursor);
      assert.equal(seen.size, 1001); await assert.rejects(walletPage(partner.id, "activity", [...seen][0]!, null), /page changed/);
    });
    await t.test("read-only integrity inspection detects an orphan without changing funds or history", async () => {
      const { inspectWalletIntegrity } = await import("./wallet-integrity.js");
      const initial = await inspectWalletIntegrity(); assert.equal(initial.readOnly, true); assert.deepEqual(initial.findings, []);
      const source = randomUUID(); await core.walletTransaction(partner.id, tx => core.reserve(tx, partner.id, "BOOKING", source, 1n, actor.id, "Fictional orphan for read-only inspection"));
      const before = await core.balance(db, partner.id), events = await db.walletEvent.count();
      const report = await inspectWalletIntegrity(); assert.ok(report.findings.some(f => f.kind === "ORPHAN_BOOKING_RESERVATION"));
      assert.deepEqual(await core.balance(db, partner.id), before); assert.equal(await db.walletEvent.count(), events);
      await core.walletTransaction(partner.id, tx => core.reserve(tx, partner.id, "BOOKING", source, 0n, actor.id, "Release the diagnosed fictional orphan"));
    });
    await t.test("top-up reversal preserves reservations and later funds replenish Wallet without another Finance debt", async () => {
      const recoveryPartner = await db.partnerCompany.create({ data: { legalName: "Wallet recovery fictional Partner", status: "ACTIVE" } });
      const recoveryUser = await db.user.create({ data: { name: "Wallet recovery test Partner", email: `wallet-recovery-${randomUUID()}@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: recoveryPartner.id } });
      const recoveryMethod = await funding.saveMethod(recoveryPartner.id, actor.id, { name: "Recovery fictional bank", kind: "BANK_TRANSFER", currencies: ["USD"], details: { Account: "Fictional recovery account", Instructions: "Use the recovery reference" }, status: "PUBLISHED", reason: "Publish isolated recovery fixture" });
      const recoveryRevision = await db.walletPaymentMethodRevision.findFirstOrThrow({ where: { methodId: recoveryMethod.id } });
      const recoveryTopup = async (value: string) => { const proof = await proofs.upload(recoveryPartner.id, recoveryUser.id, "WALLET_TOP_UP", "recovery.pdf", "application/pdf", Buffer.from(`%PDF-1.7 recovery-${randomUUID()}`)); return funding.topUp(recoveryPartner.id, recoveryUser.id, { requestId: randomUUID(), methodRevisionId: recoveryRevision.id, receiptId: proof.id, amount: value, currency: "USD", reference: randomUUID() }); };
      const approveRecovery = (id: string, value: string) => funding.decideTopUp(recoveryPartner.id, actor.id, id, { requestId: randomUUID(), expectedVersion: 0, decision: "APPROVE", gross: value, fee: "0", zeroFeesConfirmed: true, reason: "Verified fictional recovery payment" });
      const seeded = await recoveryTopup("200"); await approveRecovery(seeded.id, "200");
      const holdId = randomUUID(); await core.walletTransaction(recoveryPartner.id, tx => core.reserve(tx, recoveryPartner.id, "BOOKING", holdId, 17000n, recoveryUser.id, "Protect an existing fictional booking hold"));
      await recovery.reverseTopUp(recoveryPartner.id,actor.id,seeded.id,"Verified fictional payment reversal");
      assert.equal((await core.balance(db,recoveryPartner.id)).total,0n);
      assert.equal((await core.balance(db,recoveryPartner.id)).reserved,17000n);
      assert.equal(await db.walletRecoveryCase.count({where:{partnerCompanyId:recoveryPartner.id}}),0);
      const row=await recoveryTopup("200");await approveRecovery(row.id,"200");
      assert.equal((await core.balance(db,recoveryPartner.id)).total,20000n);
      assert.equal((await core.balance(db,recoveryPartner.id)).available,3000n);
      await core.walletTransaction(recoveryPartner.id,tx=>core.assertOutgoing(tx,recoveryPartner.id));
      assert.equal(await db.ledgerEntry.count({where:{partnerCompanyId:recoveryPartner.id,type:"WALLET_RECOVERY_DEBT"}}),0);
    });

    await t.test("WA-09: withdrawal holds and bank returns state matrix", async () => {
      const wa09Partner = await db.partnerCompany.create({ data: { legalName: "WA-09 Bank Test Partner", status: "ACTIVE" } });
      const wa09User = await db.user.create({ data: { name: "WA-09 User", email: `wa09-${randomUUID()}@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: wa09Partner.id } });
      const otherAdmin = await db.user.create({ data: { name: "Other Staff Admin", email: `other-admin-${randomUUID()}@example.invalid`, role: "PLATFORM_ADMIN" } });
      await core.walletTransaction(wa09Partner.id, async tx => {
        await core.operation(tx, { partnerId: wa09Partner.id, action: "SEED_FUNDS", requestId: randomUUID(), fields: ["500"], actorId: actor.id, sourceType: "SEED", sourceId: randomUUID(), reason: "Initial funds" }, [{ account: "OFFLINE_CLEARING", currency: "USD", amount: -50000n }, { account: "WALLET", currency: "USD", amount: 50000n }]);
      });
      assert.equal((await core.balance(db, wa09Partner.id)).available, 50000n);

      const bank = await destination.save(wa09Partner.id, wa09User.id, { label: "WA-09 Destination", currencies: ["USD"], accountName: "WA-09 Agency", bankName: "WA-09 Bank", accountNumber: "1122334455", reason: "Submit bank details" });
      await destination.review(wa09Partner.id, actor.id, bank.revisionId, "VERIFY", "Verified bank details");
      const route = await payout.route(wa09Partner.id, actor.id, { name: "WA-09 USD Route", isActive: true, sourceCurrency: "USD", payoutCurrency: "USD", fixedFee: "0", percentFee: "0", zeroFeesConfirmed: true, reason: "Zero fee route" });

      const terms = { fundingSource: "WALLET" as const, amount: "200", sourceCurrency: "USD", routeId: route.id, destinationRevisionId: bank.revisionId };
      const preview = await payout.preview(wa09Partner.id, terms);
      const req = await payout.request(wa09Partner.id, wa09User.id, randomUUID(), preview.id);

      // Verify hold placed
      const balAfterReq = await core.balance(db, wa09Partner.id);
      assert.equal(balAfterReq.reserved, 20000n);
      assert.equal(balAfterReq.available, 30000n);

      // Approve and Start
      await payout.transition(wa09Partner.id, actor.id, req.id, { expectedVersion: 0, action: "APPROVE", reason: "Approve withdrawal" });
      await payout.transition(wa09Partner.id, actor.id, req.id, { expectedVersion: 1, action: "START", reason: "Start bank transfer" });

      // Destination is revoked while in PROCESSING
      await destination.review(wa09Partner.id, actor.id, bank.revisionId, "REVOKE", "Safety revocation while in flight");
      const reqAfterRevoke = await db.walletPayoutRequest.findUniqueOrThrow({ where: { id: req.id }, include: { attempt: true } });
      assert.equal(reqAfterRevoke.status, "RECONCILIATION_REQUIRED");
      assert.equal(reqAfterRevoke.attempt?.status, "UNKNOWN");

      // Verify hold is NOT released!
      const balAfterRevoke = await core.balance(db, wa09Partner.id);
      assert.equal(balAfterRevoke.reserved, 20000n, "Hold must remain locked when bank outcome is unknown");
      assert.equal(balAfterRevoke.available, 30000n);

      // Non-owner cannot finalize
      const payoutProof = await proofs.upload(wa09Partner.id, actor.id, "WALLET_PAYOUT", "proof.pdf", "application/pdf", Buffer.from("%PDF-1.7 proof"));
      await assert.rejects(
        payout.paid(wa09Partner.id, otherAdmin.id, req.id, {
          requestId: randomUUID(),
          expectedVersion: reqAfterRevoke.version,
          attemptId: reqAfterRevoke.attempt!.id,
          receiptId: payoutProof.id,
          externalReference: "WIRE-REF-12345",
          occurredAt: new Date().toISOString(),
          paidAmount: "200.00",
          paidCurrency: "USD",
          reason: "Unauthorized attempt finalization",
        }),
        /Only the owner of this payment attempt may record the verified outcome/
      );

      // Owner handoff
      await payout.transition(wa09Partner.id, actor.id, req.id, { expectedVersion: reqAfterRevoke.version, action: "HANDOFF", ownerId: otherAdmin.id, reason: "Handoff to other admin" });

      // New owner finalizes payment
      await payout.paid(wa09Partner.id, otherAdmin.id, req.id, {
        requestId: randomUUID(),
        expectedVersion: reqAfterRevoke.version,
        attemptId: reqAfterRevoke.attempt!.id,
        receiptId: payoutProof.id,
        externalReference: "WIRE-REF-12345",
        occurredAt: new Date().toISOString(),
        paidAmount: "200.00",
        paidCurrency: "USD",
        reason: "Owner finalized after verifying bank confirmation",
      });
      assert.equal((await core.balance(db, wa09Partner.id)).total, 30000n);
      assert.equal((await core.balance(db, wa09Partner.id)).reserved, 0n);

      // Bank Return arrives
      const returnProof = await proofs.upload(wa09Partner.id, otherAdmin.id, "WALLET_PAYOUT", "return.pdf", "application/pdf", Buffer.from("%PDF-1.7 return"));
      await payout.returned(wa09Partner.id, otherAdmin.id, req.id, {
        requestId: randomUUID(),
        receiptId: returnProof.id,
        amount: "200.00",
        currency: "USD",
        externalReference: "BANK-RETURN-REF-999",
        occurredAt: new Date().toISOString(),
        reason: "Bank returned full wire amount",
      });
      assert.equal((await core.balance(db, wa09Partner.id)).total, 50000n);

      // Duplicate bank return reference is rejected
      await assert.rejects(
        payout.returned(wa09Partner.id, otherAdmin.id, req.id, {
          requestId: randomUUID(),
          receiptId: returnProof.id,
          amount: "50.00",
          currency: "USD",
          externalReference: "BANK-RETURN-REF-999",
          occurredAt: new Date().toISOString(),
          reason: "Duplicate return replay",
        })
      );
    });

    await t.test("WA-10: automatic allocation of deposits to recovery cases under Decision B15", async () => {
      const wa10Partner = await db.partnerCompany.create({ data: { legalName: "WA-10 Recovery Test Partner", status: "ACTIVE" } });
      const wa10User = await db.user.create({ data: { name: "WA-10 User", email: `wa10-${randomUUID()}@example.invalid`, role: "PARTNER_ADMIN", partnerCompanyId: wa10Partner.id } });
      await core.walletTransaction(wa10Partner.id, async tx => {
        // Seed initial balance of $50 so a tour reservation can be placed before the recovery case occurred
        await core.operation(tx, { partnerId: wa10Partner.id, action: "SEED_FUNDS", requestId: randomUUID(), fields: ["50"], actorId: actor.id, sourceType: "SEED", sourceId: randomUUID(), reason: "Initial funds" }, [{ account: "OFFLINE_CLEARING", currency: "USD", amount: -5000n }, { account: "WALLET", currency: "USD", amount: 5000n }]);
        const tourHoldId = randomUUID();
        await core.reserve(tx, wa10Partner.id, "BOOKING", tourHoldId, 1000n, wa10User.id, "Committed tour hold");
        // Create an open recovery case of $80
        await tx.walletRecoveryCase.create({
          data: {
            id: randomUUID(),
            partnerCompanyId: wa10Partner.id,
            sourceKey: `dispute-correction:${randomUUID()}`,
            outstandingUsd: "80.00",
            recoveredUsd: "0.00",
            debtCurrencyCode: "USD",
            debtAmount: "80.00",
            settledDebtAmount: "0.00",
            debtUnitsPerUsd: 1,
            status: "OPEN",
            reason: "Disputed compensation correction",
            details: {},
          },
        });
      });

      const initialBal = await core.balance(db, wa10Partner.id);
      assert.equal(initialBal.total, 5000n);
      assert.equal(initialBal.reserved, 1000n);
      assert.equal(initialBal.available, 4000n);

      // Verify outgoing is restricted while recovery case is open
      await assert.rejects(
        core.walletTransaction(wa10Partner.id, tx => core.assertOutgoing(tx, wa10Partner.id)),
        /Outgoing funds are restricted/
      );

      // Partner submits and admin approves a $250 top-up deposit
      const topupMethod = await funding.saveMethod(wa10Partner.id, actor.id, { name: "WA-10 Method", kind: "BANK_TRANSFER", currencies: ["USD"], details: { Account: "WA-10 Account", Instructions: "WA-10 Instructions" }, status: "PUBLISHED", reason: "Method fixture" });
      const topupRev = await db.walletPaymentMethodRevision.findFirstOrThrow({ where: { methodId: topupMethod.id } });
      const topupProof = await proofs.upload(wa10Partner.id, wa10User.id, "WALLET_TOP_UP", "deposit.pdf", "application/pdf", Buffer.from("%PDF-1.7 deposit"));
      const topupReq = await funding.topUp(wa10Partner.id, wa10User.id, { requestId: randomUUID(), methodRevisionId: topupRev.id, receiptId: topupProof.id, amount: "250.00", currency: "USD", reference: "DEP-250-WA10" });

      await funding.decideTopUp(wa10Partner.id, actor.id, topupReq.id, { requestId: randomUUID(), expectedVersion: 0, decision: "APPROVE", gross: "250.00", fee: "0", zeroFeesConfirmed: true, reason: "Approved $250 deposit" });

      // After approval:
      // $250 deposit credited ($50 initial + $250 = $300 cash)
      // Next, $80 is automatically allocated to the open recovery case -> wallet cash = $220
      // Tour hold ($10) remains protected -> reserved = $10, available = $210
      const finalBal = await core.balance(db, wa10Partner.id);
      assert.equal(finalBal.total, 22000n, "Total cash must be $220 ($50 initial + $250 topup - $80 recovery)");
      assert.equal(finalBal.reserved, 1000n, "Committed tour hold of $10 must be preserved");
      assert.equal(finalBal.available, 21000n, "Spendable available balance must be $210");

      // Verify Recovery Case is now RESOLVED
      const cases = await db.walletRecoveryCase.findMany({ where: { partnerCompanyId: wa10Partner.id } });
      assert.equal(cases.length, 1);
      assert.equal(cases[0]!.status, "RESOLVED");
      assert.equal(cases[0]!.outstandingUsd.toFixed(2), "0.00");
      assert.equal(cases[0]!.recoveredUsd.toFixed(2), "80.00");

      // With recovery case resolved, assertOutgoing passes (only subject to standard balance check)
      await core.walletTransaction(wa10Partner.id, tx => core.assertOutgoing(tx, wa10Partner.id));
    });
  } finally { await db.$disconnect(); }
});
