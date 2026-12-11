import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { financePeriod } from "@fourth-piramida/access";

const testUrl = process.env["TEST_DATABASE_URL"];
const isolated = testUrl && /^fp_test_[a-z0-9_]+$/.test(new URL(testUrl).searchParams.get("schema") ?? "");
const sourceType = "MONTHLY_BILLING_TEST";
const january = new Date("2099-01-15T12:00:00Z");
const february = new Date("2099-02-15T12:00:00Z");
const afterJanuary = new Date("2099-02-02T12:00:00Z");
const afterFebruary = new Date("2099-03-02T12:00:00Z");

test("Monthly billing reconciles the Finance sources and Wallet journal", { skip: !isolated }, async t => {
  process.env["DATABASE_URL"] = testUrl!;
  const { database } = await import("../../database.js");
  const { postLedgerEntry } = await import("./ledger-posting.js");
  const { closePartnerFinanceMonth, monthlyFinanceSummary, runMonthlyFinance } = await import("./monthly-finance.service.js");
  const { balance, signedCents, operation, walletTransaction } = await import("../wallet/wallet-core.js");
  const { financeEligibility } = await import("../wallet/wallet-finance.js");
  t.after(() => database.$disconnect());

  const actor = await database.user.create({ data: {
    name: "Monthly billing test admin", role: "PLATFORM_ADMIN", email: `billing-${randomUUID()}@example.invalid`,
  } });

  async function currency(code: string) {
    await database.settlementCurrency.upsert({
      where: { code }, create: { code, displayName: code, isEnabled: true }, update: { isEnabled: true },
    });
  }
  await currency("USD");

  async function partner() {
    return (await database.partnerCompany.create({ data: {
      legalName: `Monthly billing ${randomUUID()}`, status: "ACTIVE", negativeWalletWarningEnabled: true,
    } })).id;
  }

  function adjustment(partnerCompanyId: string, signedAmount: string, postedAt: Date, currencyCode = "USD", createdAt?: Date) {
    return postLedgerEntry(database, { data: {
      partnerCompanyId, currencyCode, signedAmount, type: "MANUAL_ADJUSTMENT", origin: "PLATFORM_ADMIN",
      createdByUserId: actor.id, sourceEntityType: sourceType, sourceEntityId: randomUUID(),
      postedAt, ...(createdAt ? { createdAt } : {}), idempotencyKey: randomUUID(),
    } });
  }

  function fund(partnerId: string, amount: bigint, requestId = randomUUID()) {
    return walletTransaction(partnerId, tx => operation(tx, {
      partnerId, requestId, action: "MONTHLY_BILLING_TEST_FUNDING", fields: [amount.toString()], actorId: actor.id,
      sourceType, sourceId: requestId, reason: "Fictional Wallet funding",
    }, [
      { account: "WALLET", currency: "USD", amount },
      { account: "OFFLINE_CLEARING", currency: "USD", amount: -amount },
    ]));
  }

  await t.test("Cairo midnight closes the old month and keeps the first millisecond of the new month open", async () => {
    const id = await partner();
    const boundary = financePeriod({ period: "MONTH", month: "2099-04" }, afterFebruary).to!;
    const lastMoment = new Date(boundary.getTime() - 1);
    const previous = await adjustment(id, "0.01", lastMoment);
    const current = await adjustment(id, "0.02", boundary);
    assert.equal((await runMonthlyFinance(lastMoment, id)).closed, 0);
    assert.equal((await runMonthlyFinance(boundary, id)).closed, 1);
    const summary = await monthlyFinanceSummary(id, { period: "MONTH", month: "2099-04" }, boundary);
    assert.equal(summary.selected.amountUsd, "0.00");
    assert.equal(summary.current.amountUsd, "0.02");
    assert.equal(summary.overdueUsd, "0.01");
    assert.ok(await database.monthlyFinanceSource.findUnique({ where: { ledgerEntryId: previous.id } }));
    assert.equal(await database.monthlyFinanceSource.findUnique({ where: { ledgerEntryId: current.id } }), null);
  });

  await t.test("a late-recorded January charge clears its own source before February", async () => {
    const id = await partner();
    const newer = await adjustment(id, "40.00", february, "USD", new Date("2001-01-01T12:00:00Z"));
    const older = await adjustment(id, "100.00", january, "USD", new Date("2001-01-02T12:00:00Z"));
    const result = await runMonthlyFinance(afterFebruary, id);
    assert.deepEqual(result.failures, []);
    const summary = await monthlyFinanceSummary(id, {}, afterFebruary);
    const sources = await database.monthlyFinanceSource.findMany({
      where: { settlement: { partnerCompanyId: id } }, include: { transferEntry: true, settlement: true },
    });
    assert.deepEqual({
      closed: result.closed,
      pending: summary.pendingClose,
      wallet: summary.walletUsd,
      links: sources.map(row => [row.settlement.billingMonth, row.ledgerEntryId, row.transferEntry.signedAmount.toFixed(2)]).sort(),
    }, {
      closed: 2, pending: [], wallet: "-140.00",
      links: [["2099-01", older.id, "-100.00"], ["2099-02", newer.id, "-40.00"]],
    });
  });

  await t.test("rebuilding due balances preserves the remaining source after a linked January transfer", async () => {
    const id = await partner();
    await adjustment(id, "40.00", february, "USD", new Date("2001-02-01T12:00:00Z"));
    await adjustment(id, "100.00", january, "USD", new Date("2001-02-02T12:00:00Z"));
    await closePartnerFinanceMonth(id, "2099-01", "USD", afterJanuary);
    await database.partnerDueState.update({ where: { partnerCompanyId: id }, data: { requiresRebuild: true } });
    const rebuilt = await monthlyFinanceSummary(id, { period: "MONTH", month: "2099-01" }, afterJanuary);
    assert.deepEqual([rebuilt.selected.amountUsd, rebuilt.current.amountUsd, rebuilt.walletUsd], ["0.00", "40.00", "-100.00"]);
  });

  await t.test("a stale cached source is rebuilt before monthly settlement links the real ledger entry", async () => {
    const id = await partner();
    const charge = await adjustment(id, "40.00", january);
    await monthlyFinanceSummary(id, {}, afterJanuary);
    const state = await database.partnerDueState.findUniqueOrThrow({ where: { partnerCompanyId: id } });
    const payload = structuredClone(state.payload) as { items: { ledgerEntryId: string }[] }[];
    const cached = payload.flatMap(account => account.items).find(item => item.ledgerEntryId === charge.id);
    assert.ok(cached);
    cached.ledgerEntryId = randomUUID();
    await database.partnerDueState.update({ where: { partnerCompanyId: id }, data: { payload } });

    const result = await runMonthlyFinance(afterJanuary, id);
    assert.deepEqual(result.failures, []);
    assert.equal(result.closed, 1);
    const source = await database.monthlyFinanceSource.findUniqueOrThrow({ where: { ledgerEntryId: charge.id } });
    assert.equal(source.amount.toFixed(2), "40.00");
    assert.equal(await database.monthlyFinanceSource.count({ where: { settlementId: source.settlementId } }), 1);
    assert.equal((await runMonthlyFinance(afterJanuary, id)).closed, 0);
  });

  await t.test("Wallet eligibility removes a settled company-wide charge", async () => {
    const id = await partner();
    await fund(id, 20000n);
    const debit = await adjustment(id, "100.00", january);
    assert.equal((await financeEligibility(database, id, "USD")).debt, 10000n);
    const result = await runMonthlyFinance(afterJanuary, id);
    assert.equal(result.closed, 1);
    const summary = await monthlyFinanceSummary(id, {}, afterJanuary);
    const source = await database.monthlyFinanceSource.findUniqueOrThrow({
      where: { ledgerEntryId: debit.id }, include: { transferEntry: true },
    });
    assert.equal(source.transferEntry.signedAmount.toFixed(2), "-100.00");
    assert.deepEqual([summary.walletUsd, summary.overdueUsd, summary.pendingClose], ["100.00", "0.00", []]);
    assert.equal((await financeEligibility(database, id, "USD")).debt, 0n);
  });

  await t.test("a backdated posting accepted after an empty worker run is billed in the same month", async () => {
    const id = await partner();
    assert.equal((await runMonthlyFinance(afterJanuary, id)).closed, 0);
    await adjustment(id, "30.00", january);
    const result = await runMonthlyFinance(new Date("2099-02-03T12:00:00Z"), id);
    assert.deepEqual(result.failures, []);
    const summary = await monthlyFinanceSummary(id, {}, afterJanuary);
    assert.deepEqual([result.closed, summary.pendingClose, summary.overdueUsd], [1, [], "30.00"]);
  });

  await t.test("a missing currency rate leaves both books untouched and can retry in the same month", async () => {
    const id = await partner();
    await currency("XTS");
    await fund(id, 2000n);
    const debit = await adjustment(id, "50.00", january, "XTS");
    const failure = await runMonthlyFinance(afterJanuary, id);
    assert.equal(failure.closed, 0);
    assert.match(failure.failures[0]?.error ?? "", /MONTHLY_FX_REQUIRED/);
    assert.equal(await database.monthlyFinanceSource.findUnique({ where: { ledgerEntryId: debit.id } }), null);
    assert.equal((await balance(database, id)).total, 2000n);
    const rate = await database.commercialFxRate.create({ data: {
      currencyCode: "XTS", unitsPerUsd: "2.00000000", createdByUserId: actor.id,
    } });
    const retry = await runMonthlyFinance(new Date("2099-02-03T12:00:00Z"), id);
    assert.deepEqual(retry.failures, []);
    assert.equal(retry.closed, 1);
    const settlement = await database.monthlyFinanceSettlement.findFirstOrThrow({
      where: { partnerCompanyId: id }, include: { operation: { include: { postings: true } } },
    });
    assert.equal(settlement.fxVersionId, rate.id);
    assert.equal(settlement.remainingOverdueUsd.toFixed(2), "5.00");
    assert.equal(settlement.operation.postings.length, 4);
    for (const code of ["XTS", "USD"]) {
      assert.equal(settlement.operation.postings.filter(line => line.currencyCode === code)
        .reduce((sum, line) => sum + signedCents(line.signedAmount), 0n), 0n);
    }
  });

  await t.test("a month close racing a duplicate one-cent repayment records one credit and one allocation", async () => {
    const id = await partner();
    await adjustment(id, "0.03", january);
    const requestId = randomUUID();
    const [credit, , replay] = await Promise.all([
      fund(id, 1n, requestId), runMonthlyFinance(afterJanuary, id), fund(id, 1n, requestId),
    ]);
    assert.equal(credit.id, replay.id);
    const result = await monthlyFinanceSummary(id, {}, afterJanuary);
    assert.deepEqual([result.walletUsd, result.overdueUsd, result.pendingClose], ["-0.02", "0.02", []]);
    assert.equal(await database.financialOperation.count({ where: { partnerCompanyId: id, requestId } }), 1);
    const settlement = await database.monthlyFinanceSettlement.findFirstOrThrow({
      where: { partnerCompanyId: id }, include: { repayments: true },
    });
    // Funding can be applied at close or recorded as a repayment against the existing settlement.
    const allocated = settlement.repayments.reduce((sum, row) => sum + signedCents(row.amountUsd), 0n);
    assert.equal(allocated, signedCents(settlement.initialOverdueUsd) - 2n);
  });
});
