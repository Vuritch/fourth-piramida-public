import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { database as db } from "../database.js";
import { WalletFundingService, WalletProofService } from "../modules/wallet/wallet-funding.js";
import { WalletDestinationService, WalletPayoutService } from "../modules/wallet/wallet-payout.js";
import { WalletRecoveryService } from "../modules/wallet/wallet-finance.js";
import { PartnerMoneyTransferService } from "../modules/finance/partner-money-transfer.service.js";
import { FinanceReceiptService } from "../modules/finance/finance-receipt.service.js";
import { createFinanceReceiptStorage } from "../modules/bookings/booking-document-storage.js";
import { demoPdf } from "./partner-workspace-seed.js";

export async function seedMassiveWalletCases(dir: string) {
  const admin = await db.user.findUniqueOrThrow({ where: { email: "test@gmail.com" } });
  const users = await db.user.findMany({ where: { role: "PARTNER_ADMIN" }, orderBy: { email: "asc" } });
  const funding = new WalletFundingService(), proof = new WalletProofService(), destinations = new WalletDestinationService(), payouts = new WalletPayoutService(), recovery = new WalletRecoveryService();
  const stateFile = path.join(dir, "wallet-cases-progress.json"), done: Record<string, boolean> = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, "utf8")) : {};
  const save = (key: string) => { done[key] = true; fs.writeFileSync(stateFile, JSON.stringify(done)); };
  const corePartner = users[0]!.partnerCompanyId!;
  for (let i = 0; i < 8; i++) {
    const name = `Fictional ${["Bank Transfer", "InstaPay", "Mobile Wallet", "Manual Clearing"][i % 4]} ${i + 1}`;
    if (await db.walletPaymentMethod.findFirst({ where: { name } })) continue;
    await funding.saveMethod(corePartner, admin.id, { name, kind: ["BANK_TRANSFER", "INSTAPAY", "MOBILE_WALLET", "OTHER"][i % 4]!, currencies: ["USD", "EUR", "GBP", "EGP", "PLN"], details: { Bank: "Fictional Demonstration Bank", Account: `DEMO-NOT-REAL-${i + 1}`, Instructions: "Fictional sample receiving details. No real payment should be made." }, status: i === 6 ? "DRAFT" : i === 7 ? "DISABLED" : "PUBLISHED", sortOrder: i, reason: "Fictional receiving-method configuration for the local demonstration." });
  }
  const methods = await db.walletPaymentMethodRevision.findMany({ where: { method: { status: "PUBLISHED" } }, orderBy: { createdAt: "asc" } });
  const map: Record<string, unknown>[] = [];
  for (const [pi, user] of users.entries()) {
    const pid = user.partnerCompanyId!;
    for (let i = 0; i < 30; i++) {
      const key = `topup:${pid}:${i}`; if (done[key]) continue;
      const currency = ["USD", "EUR", "GBP", "EGP", "PLN"][i % 5]!, amount = currency === "EGP" ? "5000.00" : currency === "PLN" ? "400.00" : "100.00";
      let request = await db.walletTopUpRequest.findFirst({ where: { partnerCompanyId: pid, reference: `DEMO-DEPOSIT-${pi + 1}-${i + 1}` } });
      if (!request) {
        const receipt = await proof.upload(pid, user.id, "WALLET_TOP_UP", `fictional-deposit-${pi + 1}-${i + 1}.pdf`, "application/pdf", demoPdf(`FICTIONAL WALLET DEPOSIT ${pi + 1}-${i + 1}`));
        request = await funding.topUp(pid, user.id, { requestId: randomUUID(), methodRevisionId: methods[i % methods.length]!.id, receiptId: receipt.id, amount, currency, reference: `DEMO-DEPOSIT-${pi + 1}-${i + 1}`, paymentDate: new Date().toISOString(), note: "Fictional deposit case for approval, rejection, withdrawal and reversal." });
      }
      if (i % 5 === 1 || i % 5 === 4) {
        const fields = { expectedVersion: request.version, gross: amount, fee: currency === "EGP" ? "50.00" : "1.00", zeroFeesConfirmed: false, reason: "Fictional bank evidence checked, incoming fee and conversion verified." };
        if (request.status === "PENDING_REVIEW") {
          const quote = await funding.previewTopUp(pid, admin.id, request.id, fields);
          await funding.decideTopUp(pid, admin.id, request.id, { ...fields, requestId: randomUUID(), decision: "APPROVE", quoteId: quote.id });
        }
        if (i % 5 === 4 && (await db.walletTopUpRequest.findUniqueOrThrow({ where: { id: request.id } })).status === "APPROVED") await recovery.reverseTopUp(pid, admin.id, request.id, "Fictional reversal: bank returned this demonstration transfer.", randomUUID());
      } else if (i % 5 === 2 || i % 5 === 3) await funding.decideTopUp(pid, i % 5 === 3 ? user.id : admin.id, request.id, { requestId: randomUUID(), expectedVersion: request.version, decision: i % 5 === 3 ? "WITHDRAW" : "REJECT", reason: i % 5 === 3 ? "Fictional request withdrawn by its Partner before review." : "Fictional proof rejected because its bank details require correction." });
      map.push({ partner: user.email, kind: "DEPOSIT", id: request.id, case: ["PENDING", "APPROVED", "REJECTED", "WITHDRAWN", "REVERSED"][i % 5] });
      save(key);
    }
    for (let i = 0; i < 8; i++) {
      const key = `destination:${pid}:${i}`; if (done[key]) continue;
      const destination = await destinations.save(pid, user.id, { label: `Fictional ${["USD Bank", "Euro Bank", "Egyptian Bank", "Backup Account"][i % 4]} ${i + 1}`, currencies: ["USD", "EUR", "GBP", "EGP"], accountName: "Fictional Demo Travel", accountNumber: `DEMO-NO-REAL-ACCOUNT-${pi + 1}-${1000 + i}`, bankName: "Fictional Demonstration Bank", instructions: "Demonstration only. No real banking details.", reason: "Fictional payout-destination demonstration." }, false);
      if (i % 4 !== 0) await destinations.review(pid, admin.id, destination.revisionId, "VERIFY", "Fictional beneficiary documents and account ownership verified.");
      if (i % 4 === 2) await destinations.review(pid, admin.id, destination.revisionId, "REVOKE", "Fictional safety revocation after changed bank details.");
      if (i % 4 === 3) await destinations.archive(pid, user.id, destination.id, destination.version, "Fictional unused beneficiary account archived.");
      save(key);
    }
    console.log(JSON.stringify({ event: "massive_wallet_partner", partner: user.email }));
  }
  const user = users.find(u => u.email === "settled.demo@fourthpiramida.test")!, pid = user.partnerCompanyId!;
  if (!done["payout-route"]) {
    for (const [i, currency] of ["USD", "EUR", "EGP", "GBP"].entries()) await payouts.route(pid, admin.id, { name: `Fictional USD to ${currency} withdrawal`, isActive: true, sourceCurrency: "USD", payoutCurrency: currency, fixedFee: i ? "3.00" : "2.00", percentFee: i ? "0.5" : "0", zeroFeesConfirmed: false, reason: "Fictional bank route with explicit fixed fee and conversion." });
    save("payout-route");
  }
  const route = await db.walletPayoutRoute.findFirstOrThrow({ where: { name: "Fictional USD to USD withdrawal" } });
  const destination = await db.walletDestinationRevision.findFirstOrThrow({ where: { status: "VERIFIED", destination: { partnerCompanyId: pid, isActive: true, safetyRevoked: false } } });
  for (let i = 0; i < 50; i++) {
    const key = `payout:${i}`; if (done[key]) continue;
    const quote = await payouts.preview(pid, { fundingSource: "WALLET", amount: "200.00", sourceCurrency: "USD", routeId: route.id, destinationRevisionId: destination.id });
    let request = await payouts.request(pid, user.id, randomUUID(), quote.id, "Fictional withdrawal request for the bank-processing demonstration.");
    const state = i % 10;
    if ([1, 2, 3, 4, 7, 9].includes(state)) request = await payouts.transition(pid, admin.id, request.id, { expectedVersion: request.version, action: "APPROVE", reason: "Fictional bank payout reviewed and approved." }) as any;
    if ([2, 3, 4, 7, 9].includes(state)) request = await payouts.transition(pid, admin.id, request.id, { expectedVersion: request.version, action: "START", reason: "Fictional bank payment attempt started." }) as any;
    if (state === 3) request = await payouts.transition(pid, admin.id, request.id, { expectedVersion: request.version, action: "UNKNOWN", reason: "Fictional bank outcome unknown; reconciliation required." }) as any;
    if (state === 4) request = await payouts.transition(pid, admin.id, request.id, { expectedVersion: request.version, action: "FAIL", verifiedNoPayment: true, reason: "Fictional payment failure verified; no money left the bank." }) as any;
    if (state === 5 || state === 6) request = await payouts.transition(pid, state === 6 ? user.id : admin.id, request.id, { expectedVersion: request.version, action: state === 5 ? "REJECT" : "CANCEL", reason: "Fictional withdrawal declined or cancelled before payment." }) as any;
    if (state === 8) {
      const revised = await payouts.preview(pid, { fundingSource: "WALLET", amount: "220.00", sourceCurrency: "USD", routeId: route.id, destinationRevisionId: destination.id, existingPayoutId: request.id });
      request = await payouts.revise(pid, admin.id, request.id, request.version, revised.id, "Fictional revised amount awaiting Partner consent.", false);
    }
    if (state === 7 || state === 9) {
      const attempt = await db.walletPaymentAttempt.findUniqueOrThrow({ where: { payoutRequestId: request.id } });
      const receipt = await proof.upload(pid, admin.id, "WALLET_PAYOUT", `fictional-payout-${i + 1}.pdf`, "application/pdf", demoPdf(`FICTIONAL BANK PAYOUT ${i + 1}`));
      request = await payouts.paid(pid, admin.id, request.id, { requestId: randomUUID(), expectedVersion: request.version, attemptId: attempt.id, receiptId: receipt.id, externalReference: `DEMO-PAID-${i + 1}`, occurredAt: new Date().toISOString(), paidAmount: state === 9 ? "195.00" : "198.00", paidCurrency: "USD", ...(state === 9 ? { feeDeducted: "3.00", feeReason: "Fictional beneficiary bank fee." } : {}), reason: "Fictional offline bank payment and receipt verified." }) as any;
      if (state === 7 && i < 20) {
        const returned = await proof.upload(pid, admin.id, "WALLET_PAYOUT", `fictional-return-${i + 1}.pdf`, "application/pdf", demoPdf(`FICTIONAL PAYOUT RETURN ${i + 1}`));
        await payouts.returned(pid, admin.id, request.id, { requestId: randomUUID(), receiptId: returned.id, amount: "50.00", currency: "USD", externalReference: `DEMO-RETURN-${i + 1}`, occurredAt: new Date().toISOString(), reason: "Fictional bank returned part of the completed withdrawal." });
      }
    }
    map.push({ partner: user.email, kind: "PAYOUT", id: request.id, case: request.status }); save(key);
  }
  for (let i = 0; i < 18; i++) {
    const key = `deduction:${i}`; if (done[key]) continue;
    const request = await funding.requestDeduction(pid, admin.id, { requestId: randomUUID(), amount: "25.00", reference: `DEMO-DEDUCTION-${i + 1}`, reason: "Fictional agreed operational charge awaiting Partner confirmation.", proofConfirmed: true });
    if (i % 3 !== 0) await funding.confirmDeduction(pid, user.id, request.id, i % 3 === 1 ? "APPROVE" : "DECLINE", "Fictional Partner decision after reviewing the supporting details.");
    save(key);
  }
  // Verified account payments remain visible in Finance's activity and payment history.
  const receipts = new FinanceReceiptService(createFinanceReceiptStorage()), transfers = new PartnerMoneyTransferService();
  for (const [pi, user] of users.entries()) for (let i = 0; i < 12; i++) {
    const key = `transfer:${user.id}:${i}`; if (done[key]) continue;
    const receipt = await receipts.uploadTransfer({ partnerCompanyId: user.partnerCompanyId!, actorId: admin.id, fileName: `fictional-payment-${pi + 1}-${i + 1}.pdf`, declaredMimeType: "application/pdf", bytes: demoPdf(`FICTIONAL VERIFIED PAYMENT ${pi + 1}-${i + 1}`) });
    const transfer = await transfers.record({ requestId: randomUUID(), partnerCompanyId: user.partnerCompanyId!, bookingId: null, kind: "PAYMENT", amount: "75.00", currencyCode: "USD", methodCode: "DEMO_CASH", occurredAt: new Date(), reference: `DEMO-FINANCE-PAYMENT-${pi + 1}-${i + 1}`, note: "Fictional verified payment credited to Wallet through the monthly flow.", actorId: admin.id, receiptId: receipt.id });
    if (i % 4 === 3) await transfers.reverse(transfer.id, admin.id, "Fictional payment reversal after a bank return.");
    save(key);
  }
  fs.writeFileSync(path.join(dir, "wallet-case-map.json"), JSON.stringify(map, null, 2));
  return { deposits: await db.walletTopUpRequest.groupBy({ by: ["status"], _count: true }), payouts: await db.walletPayoutRequest.groupBy({ by: ["status"], _count: true }), deductions: await db.walletDeductionRequest.groupBy({ by: ["status"], _count: true }), destinations: await db.walletDestination.count(), payments: await db.partnerMoneyTransfer.count() };
}
