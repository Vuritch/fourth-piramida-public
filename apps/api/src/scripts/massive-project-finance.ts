import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { database as db } from "../database.js";
import { withShowcaseFinanceFixture } from "./showcase-finance-fixture.js";
import { WalletFundingService, WalletProofService } from "../modules/wallet/wallet-funding.js";
import { balance, cents, money } from "../modules/wallet/wallet-core.js";
import { monthlyFinanceSummary, runMonthlyFinance } from "../modules/finance/monthly-finance.service.js";
import { recordMonthlyRepayment } from "../modules/finance/monthly-repayments.js";
import { demoPdf } from "./partner-workspace-seed.js";

type Partner = { id: string; actorId: string; email: string; core: boolean };
const uuid = (key: string) => { const h = createHash("sha256").update(`massive-finance:${key}`).digest("hex"); return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`; };
export async function seedMassiveFinance(dir: string) {
  const admin = await db.user.findUniqueOrThrow({ where: { email: "test@gmail.com" } });
  const definitions = JSON.parse(fs.readFileSync(path.join(dir, "demo-partners.json"), "utf8")) as { core: Partner[]; active: Partner[] };
  const partners = [...definitions.core, ...definitions.active], funding = new WalletFundingService();
  const journalFile = path.join(dir, "foundation-journal.json");
  if (!fs.existsSync(journalFile)) {
    // Stage only freshly authored November fixture earnings until the simulated timeline reaches November.
    const operations = await db.financialOperation.findMany({ where: { action: "COMMERCIAL_SETTLEMENT_CREDIT" }, include: { postings: true, allocations: true } });
    fs.writeFileSync(journalFile, JSON.stringify(operations, null, 2));
    await withShowcaseFinanceFixture(async tx => {
      const ids = operations.map(o => o.id);
      await tx.financeAllocation.deleteMany({ where: { operationId: { in: ids } } });
      await tx.financialPosting.deleteMany({ where: { operationId: { in: ids } } });
      await tx.financialOperation.deleteMany({ where: { id: { in: ids } } });
    });
  }
  const stateFile = path.join(dir, "finance-progress.json");
  const state: Record<string, { bill: string; pre: string; post: string; done?: boolean; receiptId?: string }> = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, "utf8")) : {};
  const save = () => fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
  if (!fs.existsSync(path.join(dir, "foundation-statements-voided.json"))) {
    const statements = await db.partnerStatement.findMany({ select: { id: true } });
    await withShowcaseFinanceFixture(async tx => {
      await tx.partnerStatement.updateMany({ data: { status: "VOIDED", issuedAt: null, acceptedAt: null, closedAt: null } });
      await tx.partnerFinancialPeriodLock.deleteMany();
    });
    fs.writeFileSync(path.join(dir, "foundation-statements-voided.json"), JSON.stringify(statements));
  }
  const foundationStatements = JSON.parse(fs.readFileSync(path.join(dir, "foundation-statements-voided.json"), "utf8")) as { id: string }[];
  await withShowcaseFinanceFixture(async tx => {
    await tx.partnerStatement.updateMany({ where: { id: { in: foundationStatements.map(r => r.id) } }, data: { status: "VOIDED", issuedAt: null, acceptedAt: null, closedAt: null } });
  });
  async function credit(partner: Partner, amount: string, key: string, at: Date, receiptId?: string) {
    if (cents(amount, true) === 0n) return;
    const op = await funding.adminAdjustment(partner.id, admin.id, { requestId: uuid(key), type: "CREDIT", amount, currency: "USD", reference: `DEMO-${key}`, reason: "FICTIONAL DEMO: verified sample deposit for the historical monthly payment timeline. No real money moved.", proofConfirmed: true, ...(receiptId ? { receiptId } : {}) });
    await withShowcaseFinanceFixture(async tx => {
      await tx.financialOperation.update({ where: { id: op.id }, data: { createdAt: at } });
      await tx.monthlyFinanceRepayment.updateMany({ where: { operationId: op.id }, data: { createdAt: at } });
      await tx.bankPaymentAllocation.updateMany({ where: { sourceId: op.id }, data: { createdAt: at } });
      await tx.walletEvent.updateMany({ where: { sourceId: op.id }, data: { createdAt: at } });
      await tx.notification.updateMany({ where: { sourceEntityId: op.id }, data: { createdAt: at } });
    });
  }
  for (let mi = 0; mi < 9; mi++) {
    const month = `2026-${String(2 + mi).padStart(2, "0")}`, beforeAt = new Date(`${month}-25T10:00:00Z`), closeAt = new Date(Date.UTC(2026, mi + 2, 1, 1)), afterAt = new Date(closeAt.getTime() + 2 * 86400000);
    for (const [pi, partner] of partners.entries()) {
      const key = `${month}:${partner.id}`;
      if (state[key]?.done) continue;
      if (!state[key]) {
        const summary = await monthlyFinanceSummary(partner.id, { period: "MONTH", month }, beforeAt), cash = (await balance(db, partner.id)).total, bill = cents(summary.selected.amountUsd, true);
        let pre = 0n, post = 0n;
        const settled = partner.email === "settled.demo@fourthpiramida.test";
        if (settled || partner.email === "test1@gmail.com" && mi < 7 || partner.email === "finance.lab@fourthpiramida.com" && mi < 5 || !partner.core && pi % 3 === 0) pre = bill + (settled ? 2500000n : 200000n) - cash;
        else {
          pre = bill * BigInt(partner.core ? mi % 2 ? 35 : 55 : pi % 4 * 15) / 100n;
          post = bill * BigInt(mi % 3 === 0 ? 20 : mi % 3 === 1 ? 10 : 0) / 100n;
        }
        state[key] = { bill: money(bill), pre: money(pre > 0n ? pre : 0n), post: money(post) };
        save();
      }
      const item = state[key]!;
      if (partner.core && cents(item.pre, true) > 0n && !item.receiptId) {
        item.receiptId = (await new WalletProofService().upload(partner.id, admin.id, "WALLET_TOP_UP", `fictional-${month}-${pi + 1}-deposit.pdf`, "application/pdf", demoPdf(`FICTIONAL DEMO DEPOSIT ${month} ${pi + 1}: ${item.pre} USD`))).id;
        save();
      }
      await credit(partner, item.pre, `${month}-${pi + 1}-PRE`, beforeAt, item.receiptId);
      const result = await runMonthlyFinance(closeAt, partner.id);
      if (result.failures.length) throw Error(JSON.stringify(result.failures));
      await withShowcaseFinanceFixture(async tx => {
        const settlements = await tx.monthlyFinanceSettlement.findMany({ where: { partnerCompanyId: partner.id, billingMonth: month } });
        for (const row of settlements) {
          await tx.monthlyFinanceSettlement.update({ where: { id: row.id }, data: { createdAt: closeAt } });
          await tx.financialOperation.update({ where: { id: row.operationId }, data: { createdAt: closeAt } });
        }
      });
      await credit(partner, item.post, `${month}-${pi + 1}-POST`, afterAt);
      item.done = true; save();
    }
    console.log(JSON.stringify({ event: "massive_finance_month", month, partners: partners.length }));
  }
  await withShowcaseFinanceFixture(async tx => {
    const original = JSON.parse(fs.readFileSync(journalFile, "utf8")) as Record<string, any>[];
    for (const value of original) {
      const { postings, allocations, ...op } = value;
      if (await tx.financialOperation.findUnique({ where: { id: op["id"] } })) continue;
      const before = await balance(tx, op["partnerCompanyId"]);
      await tx.financialOperation.createMany({ data: [op] as any, skipDuplicates: true });
      if (postings.length) await tx.financialPosting.createMany({ data: postings, skipDuplicates: true });
      if (allocations.length) await tx.financeAllocation.createMany({ data: allocations, skipDuplicates: true });
      await recordMonthlyRepayment(tx, op["partnerCompanyId"], op["id"], undefined, before.total, (await balance(tx, op["partnerCompanyId"])).total);
    }
  });
  const summaries = [];
  for (const partner of definitions.core) {
    const summary = await monthlyFinanceSummary(partner.id);
    summaries.push({ email: partner.email, partnerId: partner.id, wallet: summary.walletUsd, currentDue: summary.current.amountUsd, overdue: summary.overdueUsd, warningEnabled: summary.warningEnabled, warningActive: summary.warningActive, months: summary.settlements.length, overdueBreakdown: summary.overdue });
  }
  fs.writeFileSync(path.join(dir, "monthly-finance-results.json"), JSON.stringify(summaries, null, 2));
  await db.administrativeAuditEvent.create({ data: { actorId: admin.id, category: "SEED", entityType: "LOCAL_DEMO_DATASET", entityId: randomUUID(), action: "MASSIVE_FINANCE_COMPLETED", detail: JSON.stringify({ partners: partners.length, monthRange: "2026-02 to 2026-10", settlements: await db.monthlyFinanceSettlement.count() }) } });
  return summaries;
}
