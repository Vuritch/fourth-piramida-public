import { isReadableUpload } from "../../storage/private-preview.js";
import { receiptFingerprint, allocateBankPayment, matchingBankPayments, PaymentEvidenceConflictError, type EvidenceInput } from "../finance/bank-payment-evidence.js";
import { basename } from "node:path";
import { databaseSchemaSql } from "../../database.js";
import { createFinanceReceiptStorage, identifyDocumentMimeType, type BookingDocumentStorage } from "../bookings/booking-document-storage.js";
import { cents, money, toUsd, fx, json, digest, uuid, newId, reason, version, fail, event, notify, operation, existingOperation, walletTransaction, requireWallet, quote, readQuote, rate, balance, type WalletTx } from "./wallet-core.js";
import { notifyReceivingMethodPublished, notifyTopUpSubmitted } from "./wallet-notifications.js";
import { env } from "../../env.js";
import { autoAllocateAvailableToRecovery } from "./wallet-finance.js";
import { financialRequestHash } from "../finance/financial-request.js";

export const paymentReferenceKey = (reference: string) => digest(reference.toLowerCase().replace(/\s/g, ""));
/** Search both credit paths, including pre-existing manual credits without a normalized key. */
async function paymentMatches(tx: WalletTx, reference: string, fingerprint: string | null, excludeTopUpId?: string) {
  const requests = await tx.walletTopUpRequest.findMany({
    where: {
      ...(excludeTopUpId ? { id: { not: excludeTopUpId } } : {}),
      status: { notIn: ["REJECTED", "WITHDRAWN"] },
      OR: [
        { referenceKey: paymentReferenceKey(reference) },
        ...(fingerprint ? [{ receipt: { walletFingerprint: { fingerprint } } }] : []),
      ],
    },
    select: {
      id: true,
      partnerCompanyId: true,
      status: true,
      reference: true,
      amount: true,
      currencyCode: true,
      createdAt: true,
      wallet: {
        select: {
          partnerCompany: {
            select: { displayName: true, legalName: true },
          },
        },
      },
    },
    take: 25,
  });

  const adjustments = await tx.$queryRawUnsafe<{
    id: string;
    partnerCompanyId: string;
    status: string;
    reference: string | null;
    amount: string | null;
    currencyCode: string | null;
    createdAt: Date;
    partnerName: string | null;
  }[]>(`
    SELECT o.id, o.partner_company_id AS "partnerCompanyId", 'DIRECT_CREDIT' AS status,
      o.details->>'reference' AS reference,
      o.details->>'amount' AS amount,
      o.details->>'currency' AS "currencyCode",
      o.created_at AS "createdAt",
      coalesce(p.display_name, p.legal_name) AS "partnerName"
    FROM ${databaseSchemaSql}.financial_operations o
    LEFT JOIN ${databaseSchemaSql}.wallet_receipt_fingerprints f ON f.receipt_id::text=o.details->>'receiptId'
    LEFT JOIN ${databaseSchemaSql}.partner_companies p ON p.id = o.partner_company_id
    WHERE o.action='ADMIN_ADJUSTMENT_CREDIT' AND
      (regexp_replace(lower(coalesce(o.details->>'reference','')), '\\s', '', 'g')=$1 OR ($2::text IS NOT NULL AND f.fingerprint=$2))
    ORDER BY o.created_at DESC, o.id DESC LIMIT 25`, reference.toLowerCase().replace(/\s/g, ""), fingerprint);

  const finance = await matchingBankPayments(tx, reference, fingerprint, excludeTopUpId);

  const mappedRequests = requests.map(r => ({
    id: r.id,
    partnerCompanyId: r.partnerCompanyId,
    status: r.status,
    reference: r.reference,
    amount: String(r.amount),
    currencyCode: r.currencyCode,
    createdAt: r.createdAt,
    partnerName: r.wallet?.partnerCompany?.displayName || r.wallet?.partnerCompany?.legalName || null,
  }));

  return [...new Map([...mappedRequests, ...adjustments, ...finance].map(r => [r.id, r])).values()];
}

export async function claimProof(tx: WalletTx, partnerId: string, receiptId: string, purpose: string, uploader?: string | undefined) {
  const n = await tx.financeReceipt.updateMany({ where: { id: uuid(receiptId), partnerCompanyId: partnerId, purpose, claimedAt: null, expiredAt: null, purgedAt: null, createdAt: { gte: new Date(Date.now() - 86400000) }, ...(uploader ? { uploadedByUserId: uploader } : {}) }, data: { claimedAt: new Date() } });
  if (n.count !== 1) fail("INVALID_PROOF", "This receipt is unavailable, expired or already used. Upload a new receipt.");
}
export class WalletProofService {
  constructor(private readonly storage: BookingDocumentStorage = createFinanceReceiptStorage()) {}
  async upload(partnerId: string, actorId: string, purpose: "WALLET_TOP_UP" | "WALLET_PAYOUT", fileName: string, mime: string, bytes: Buffer) {
    await requireWallet();
    const actual = identifyDocumentMimeType(bytes), name = basename(fileName.replaceAll("\\", "/")).replace(/[\x00-\x1f\x7f]/g, "").trim();
    if (!name || name.length > 255 || !actual || !["application/pdf", "image/png", "image/jpeg"].includes(actual) || actual !== mime || bytes.length > 5242880 || bytes.length === 0) fail("INVALID_PROOF", "Upload a PDF, JPEG or PNG receipt up to 5 MB.", 422);
    if (!await isReadableUpload(bytes, actual)) fail("INVALID_PROOF", "The receipt image is damaged or exceeds the supported image dimensions.", 422);
    const storageKey = `${newId()}.blob`;
    await this.storage.put(storageKey, bytes, { partnerCompanyId: partnerId });
    try { return await walletTransaction(partnerId, async tx => {
      const receipt = await tx.financeReceipt.create({ data: { partnerCompanyId: partnerId, purpose, fingerprint: receiptFingerprint(bytes), originalFileName: name, mimeType: actual, byteSize: bytes.length, storageKey, uploadedByUserId: actorId } });
      await tx.walletReceiptFingerprint.create({ data: { receiptId: receipt.id, fingerprint: digest(bytes.toString("base64")) } });
      await event(tx, partnerId, "FINANCE_RECEIPT", receipt.id, "WALLET_PROOF_UPLOADED", actorId, "Private wallet evidence uploaded", { purpose, byteSize: bytes.length });
      return { id: receipt.id, fileName: name, mimeType: actual, byteSize: bytes.length };
    }); } catch (e) { await this.storage.remove(storageKey); throw e; }
  }
  async info(partnerId: string, receiptId: string, actorId: string) {
    const receipt = await walletTransaction(partnerId, async tx => {
      const receipt = await tx.financeReceipt.findFirst({ where: { id: uuid(receiptId), partnerCompanyId: partnerId, purpose: { in: ["WALLET_TOP_UP", "WALLET_PAYOUT"] }, expiredAt: null, purgedAt: null } });
      if (!receipt || !receipt.claimedAt && receipt.uploadedByUserId !== actorId) return fail("NOT_FOUND", "Receipt not found.", 404);
      await event(tx, partnerId, "FINANCE_RECEIPT", receipt.id, "WALLET_PROOF_VIEWED", actorId, "Private evidence accessed");
      return receipt;
    });
    return receipt;
  }
  async download(partnerId: string, receiptId: string, actorId: string) {
    const receipt = await this.info(partnerId, receiptId, actorId);
    return { receipt, bytes: await this.storage.get(receipt.storageKey) };
  }
}
export async function walletPolicy(tx: WalletTx, partnerId?: string | null, at?: Date) {
  const hasPartner = Boolean(partnerId && partnerId !== "global" && partnerId !== "self" && partnerId !== "00000000-0000-0000-0000-000000000000");
  const [global, override] = await Promise.all([
    tx.walletPolicyVersion.findFirst({ where: at ? { createdAt: { lte: at } } : {}, orderBy: [{ createdAt: "desc" }, { id: "desc" }] }),
    hasPartner
      ? tx.partnerWalletPolicyVersion.findFirst({ where: { partnerCompanyId: partnerId!, ...(at ? { createdAt: { lte: at } } : {}) }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] })
      : Promise.resolve(null),
  ]);
  return { mode: override && override.mode !== "INHERIT" ? override.mode : global?.mode ?? "OPTIONAL", globalId: global?.id ?? null, overrideId: override?.id ?? null, override: override?.mode ?? "INHERIT" };
}
export class WalletFundingService {
  async previewTopUp(partnerId: string, actorId: string, id: string, input: { expectedVersion: number; gross: string; fee: string; zeroFeesConfirmed: boolean; unitsPerUsd?: string | undefined; fxSource?: string | undefined; duplicatesVerified?: boolean | undefined; reason: string } & EvidenceInput) {
    return walletTransaction(partnerId, async tx => {
      const row = await tx.walletTopUpRequest.findFirst({ where: { id: uuid(id), partnerCompanyId: partnerId, status: "PENDING_REVIEW" } }); if (!row) return fail("ALREADY_DECIDED", "This top-up request has already been decided."); version(row.version, input.expectedVersion);
      const gross = cents(input.gross), fee = cents(input.fee, true), note = reason(input.reason), configured = await fx(tx, row.currencyCode), units = input.unitsPerUsd ?? configured.unitsPerUsd;
      if (fee >= gross || fee === 0n && !input.zeroFeesConfirmed) fail("FEE_CONFIRMATION_REQUIRED", "Record the incoming fee or explicitly confirm zero fees.", 422);
      if (row.currencyCode === "USD" && rate(units) !== 100000000n) fail("INVALID_RATE", "USD top-ups use a rate of one.", 422);
      if (units !== configured.unitsPerUsd && !input.fxSource?.trim()) fail("FX_SOURCE_REQUIRED", "Provide the source and reason for the exchange-rate override.", 422);
      const duplicates = await this.duplicateWarnings(tx, id);
      if (duplicates.length && !input.paymentEvidenceId) {
        if (!input.duplicatesVerified) fail("DUPLICATE_EVIDENCE", "A matching payment reference or receipt exists. Verify that this is a separate bank payment.");
      }
      const separateNote = (input.separatePaymentNote?.trim() || (note.trim().length >= 10 ? note.trim() : "") || (input.duplicatesVerified ? "Distinct bank transfer verified by administrator" : ""));
      const usd = toUsd(gross - fee, units); if (usd === 0n) fail("AMOUNT_TOO_SMALL", "The credited amount rounds to zero.", 422);
      return quote(tx, partnerId, "TOP_UP_APPROVAL", { topUpId: id, expectedVersion: row.version, gross: money(gross), fee: money(fee), net: money(gross - fee), creditUsd: money(usd), currency: row.currencyCode, unitsPerUsd: units, configuredRateId: configured.versionId, fxSource: input.fxSource ?? "", reason: note, duplicatesVerified: input.duplicatesVerified === true, zeroFeesConfirmed: input.zeroFeesConfirmed, actorId, paymentEvidenceId: input.paymentEvidenceId ?? null, bankReceivedAmount: input.bankReceivedAmount ?? null, separatePaymentNote: separateNote.length >= 10 ? separateNote : null });
    });
  }
  async policy(partnerId: string, actorId: string, mode: string, note: string, global = false) {
    if (!(global ? ["OPTIONAL", "REQUIRED"] : ["INHERIT", "OPTIONAL", "REQUIRED"]).includes(mode)) fail("INVALID_POLICY", "Choose a valid wallet payment policy.", 422);
    return walletTransaction(partnerId, async tx => {
      const data = { mode, actorId, reason: reason(note), createdAt: new Date() };
      const p = global ? await tx.walletPolicyVersion.create({ data }) : await tx.partnerWalletPolicyVersion.create({ data: { ...data, partnerCompanyId: partnerId } });
      await event(tx, global ? null : partnerId, "WALLET_POLICY", p.id, "WALLET_POLICY_CHANGED", actorId, note, { mode, appliesTo: "NEW_FIRST_SUBMISSIONS" });
      if (!global) await notify(tx, partnerId, p.id, "Booking payment policy updated", "The payment policy for future bookings changed. Review your current Wallet booking rule before submitting a new reservation.");
      return p;
    }, { allPartners: global });
  }
  async saveMethod(partnerId: string, actorId: string, input: { id?: string | undefined; expectedVersion?: number | undefined; sortOrder?: number | undefined; name: string; kind: string; currencies: string[]; details: Record<string, string>; status: "DRAFT" | "PUBLISHED" | "DISABLED"; reason: string }) {
    if (!input.name.trim() || input.name.length > 100 || !["BANK_TRANSFER", "INSTAPAY", "MOBILE_WALLET", "OTHER"].includes(input.kind) || !["DRAFT", "PUBLISHED", "DISABLED"].includes(input.status)) fail("INVALID_METHOD", "Provide a name and a valid receiving method.", 422);
    if (!input.reason || input.reason.trim().length < 10) fail("REASON_REQUIRED", "Please provide a detailed audit reason (at least 10 characters) for managing receiving bank accounts.", 422);
    const note = reason(input.reason);
    return walletTransaction(partnerId, async tx => {
      const caller = await tx.user.findUnique({
        where: { id: actorId },
        select: { id: true, role: true, twoFactorEnabled: true },
      });
      if (caller?.role !== "PLATFORM_ADMIN") {
        fail("FORBIDDEN", "Only the Platform Owner can manage official receiving bank accounts.", 403);
      }
      if (env.REQUIRE_PLATFORM_MFA === "true" && !caller?.twoFactorEnabled) {
        fail("MFA_REQUIRED", "Two-factor authentication is required to manage official platform receiving bank accounts.", 403);
      }
      const currencies = [...new Set(input.currencies)];
      if (!currencies.length || currencies.length > 30 || await tx.settlementCurrency.count({ where: { code: { in: currencies }, isEnabled: true } }) !== currencies.length) fail("INVALID_CURRENCY", "Choose enabled currencies for this receiving method.", 422);
      if (Object.keys(input.details).length === 0 || Object.entries(input.details).some(([k, v]) => !k.trim() || k.length > 80 || !v.trim() || v.length > 1000)) fail("INVALID_METHOD", "Provide the receiving account details and payment instructions.", 422);
      if (input.kind === "BANK_TRANSFER" && input.status === "PUBLISHED") {
        const keys = Object.keys(input.details);
        const values = Object.values(input.details);
        const hasAccountOrIban = keys.some(k => /account|iban|wire/i.test(k)) || values.some(v => v.trim().length >= 4);
        if (!hasAccountOrIban) {
          fail("INCOMPLETE_BANK_DETAILS", "Please provide valid account number or IBAN details for wire transfers.", 422);
        }
      }
      const old = input.id ? await tx.walletPaymentMethod.findUnique({ where: { id: input.id } }) : null;
      if (input.id && !old) fail("NOT_FOUND", "Receiving method not found.", 404);
      if (old) version(old.version, input.expectedVersion ?? -1);
      const data = { name: input.name.trim(), kind: input.kind, status: input.status, sortOrder: input.sortOrder ?? old?.sortOrder ?? 0, draft: json({ currencies, details: input.details }) };
      const row = old ? await tx.walletPaymentMethod.update({ where: { id: old.id }, data: { ...data, version: { increment: 1 } } }) : await tx.walletPaymentMethod.create({ data: { ...data, version: 1 } });
      if (input.status === "PUBLISHED") {
        const revision = await tx.walletPaymentMethodRevision.create({ data: { methodId: row.id, version: row.version, name: row.name, kind: row.kind, currencies, details: json(input.details), actorId } });
        await notifyReceivingMethodPublished(tx, revision.id, row.name, currencies, Boolean(old && old.status === "PUBLISHED"));
      }
      await event(tx, null, "WALLET_METHOD", row.id, "WALLET_METHOD_CHANGED", actorId, note, { status: row.status, version: row.version, currencies }); return row;
    });
  }
  async topUp(partnerId: string, actorId: string, input: { requestId: string; methodRevisionId: string; receiptId: string; amount: string; currency: string; reference: string; paymentDate?: string | undefined; note?: string | undefined; acceptPreviousInstructions?: boolean | undefined }) {
    const amount = money(cents(input.amount)), ref = input.reference.trim();
    if (ref.length < 3 || ref.length > 160) fail("REFERENCE_REQUIRED", "Provide the bank or transfer reference.", 422);
    const fields = [input.methodRevisionId, input.receiptId, amount, input.currency, ref, input.paymentDate ?? null, input.note ?? null, input.acceptPreviousInstructions === true];
    const hash = financialRequestHash(uuid(input.requestId), fields);
    return walletTransaction(partnerId, async tx => {
      const old = await tx.walletTopUpRequest.findUnique({ where: { partnerCompanyId_requestId: { partnerCompanyId: partnerId, requestId: input.requestId } } });
      if (old) { if (old.requestHash !== hash) fail("REQUEST_REUSED", "This request identifier belongs to a different operation."); return old; }
      const method = await tx.walletPaymentMethodRevision.findUnique({ where: { id: uuid(input.methodRevisionId) }, include: { method: true } });
      if (!method || !method.currencies.includes(input.currency)) fail("INVALID_METHOD", "This receiving method does not support the selected currency.");
      const cur = await tx.settlementCurrency.findUnique({ where: { code: input.currency } });
      if (!cur?.isEnabled) fail("CURRENCY_DISABLED", "This currency is currently disabled for new deposits.", 422);
      if ((method.method.status !== "PUBLISHED" || method.version !== method.method.version) && !input.acceptPreviousInstructions) fail("INSTRUCTIONS_CHANGED", "These receiving instructions changed. Confirm that you already paid using the previous instructions.");
      const paidAt = input.paymentDate ? new Date(input.paymentDate) : null;
      if (paidAt && (!Number.isFinite(paidAt.getTime()) || paidAt.getTime() > Date.now() + 86400000)) fail("INVALID_DATE", "Enter a valid payment date.", 422);
      await claimProof(tx, partnerId, input.receiptId, "WALLET_TOP_UP", actorId);
      const row = await tx.walletTopUpRequest.create({ data: { partnerCompanyId: partnerId, requestId: input.requestId, requestHash: hash, methodRevisionId: method.id, receiptId: input.receiptId, amount, currencyCode: input.currency, reference: ref, referenceKey: paymentReferenceKey(ref), paymentDate: paidAt, note: input.note ?? null, submittedById: actorId } });
      await event(tx, partnerId, "WALLET_TOP_UP", row.id, "TOP_UP_SUBMITTED", actorId, "Offline payment proof submitted", { amount, currency: input.currency, receiptId: row.receiptId });
      await notifyTopUpSubmitted(tx, partnerId, row.id, amount, input.currency);
      return row;
    });
  }
  async duplicateWarnings(tx: WalletTx, id: string) {
    const row = await tx.walletTopUpRequest.findUnique({ where: { id }, include: { receipt: { include: { walletFingerprint: true } } } });
    if (!row) return [];
    return paymentMatches(tx, row.reference, row.receipt.walletFingerprint?.fingerprint ?? null, id);
  }
  async decideTopUp(partnerId: string, actorId: string, id: string, input: { requestId: string; expectedVersion: number; decision: "APPROVE" | "REJECT" | "WITHDRAW"; quoteId?: string | undefined; gross?: string | undefined; fee?: string | undefined; zeroFeesConfirmed?: boolean | undefined; unitsPerUsd?: string | undefined; fxSource?: string | undefined; reason: string; duplicatesVerified?: boolean | undefined } & EvidenceInput) {
    const note = reason(input.reason), fields = [id, input.expectedVersion, input.decision, input.gross ?? null, input.fee ?? null, input.zeroFeesConfirmed ?? false, input.unitsPerUsd ?? null, input.fxSource ?? null, note, input.duplicatesVerified ?? false, input.quoteId ?? null, ...(input.paymentEvidenceId || input.bankReceivedAmount || input.separatePaymentNote ? [input.paymentEvidenceId ?? null, input.bankReceivedAmount ?? null, input.separatePaymentNote ?? null] : [])];
    return walletTransaction(partnerId, async tx => {
      const prior = await existingOperation(tx, partnerId, "TOP_UP_APPROVED", uuid(input.requestId), fields); if (prior) return tx.walletTopUpRequest.findUnique({ where: { id } });
      const row = await tx.walletTopUpRequest.findFirst({ where: { id: uuid(id), partnerCompanyId: partnerId } });
      if (!row) return fail("NOT_FOUND", "Top-up request not found.", 404);
      const recordedDecision = row.review as { decisionRequestId?: string; decisionHash?: string } | null;
      if (recordedDecision?.decisionRequestId === input.requestId) { if (recordedDecision.decisionHash !== digest(fields)) fail("REQUEST_REUSED", "This request identifier belongs to a different operation."); return row; }
      if (row.status !== "PENDING_REVIEW") fail("ALREADY_DECIDED", "This top-up request has already been decided.");
      version(row.version, input.expectedVersion);
      if (input.decision !== "APPROVE") {
        if (input.decision === "WITHDRAW" && (!note || note.trim().length < 5 || note === "Administrative action by platform admin")) {
          fail("REASON_REQUIRED", "Explain the reason for withdrawal using 5 to 1,000 characters.", 422);
        }
        const changed = await tx.walletTopUpRequest.update({ where: { id }, data: { status: input.decision === "WITHDRAW" ? "WITHDRAWN" : "REJECTED", review: json({ actorId, reason: note, decisionRequestId: input.requestId, decisionHash: digest(fields) }), version: { increment: 1 } } });
        await event(tx, partnerId, "WALLET_TOP_UP", id, `TOP_UP_${changed.status}`, actorId, note);
        if (input.decision === "WITHDRAW") {
          const partner = await tx.partnerCompany.findUnique({ where: { id: partnerId }, select: { legalName: true } });
          const partnerName = partner?.legalName ?? "Partner";
          await notify(
            tx,
            partnerId,
            id,
            "Top-up request withdrawn by partner",
            `${partnerName} withdrew the top-up deposit request of ${row.amount} ${row.currencyCode} (Ref: ${row.reference}). Reason: ${note}`,
            true
          );
          await notify(
            tx,
            partnerId,
            id,
            "Top-up request withdrawn",
            `Top-up deposit request of ${row.amount} ${row.currencyCode} (${row.reference}) has been withdrawn.`,
            false
          );
        } else {
          await notify(tx, partnerId, id, "Wallet top-up updated", note, false);
        }
        return changed;
      }
      const gross = cents(input.gross), fee = cents(input.fee, true);
      if (fee >= gross || fee === 0n && !input.zeroFeesConfirmed) fail("FEE_CONFIRMATION_REQUIRED", "Record the incoming fee or explicitly confirm zero fees.", 422);
      const warnings = await this.duplicateWarnings(tx, id);
      if (warnings.length && !input.duplicatesVerified && !input.paymentEvidenceId) fail("DUPLICATE_EVIDENCE", "A matching payment reference or receipt exists. Verify that this is a separate bank payment.");
      const configured = await fx(tx, row.currencyCode), units = input.unitsPerUsd ?? configured.unitsPerUsd;
      const finalSeparateNote = (input.separatePaymentNote?.trim() || (note.trim().length >= 10 ? note.trim() : "") || (input.duplicatesVerified ? "Distinct bank transfer verified by administrator" : ""));
      const expectedSeparateNote = finalSeparateNote.length >= 10 ? finalSeparateNote : null;
      if (input.quoteId) {
        const preview = await readQuote<Record<string, unknown>>(tx, partnerId, input.quoteId, "TOP_UP_APPROVAL");
        if (preview["topUpId"] !== id || (preview["expectedVersion"] !== row.version && preview["expectedVersion"] !== input.expectedVersion) || preview["actorId"] !== actorId || preview["gross"] !== money(gross) || preview["fee"] !== money(fee) || preview["unitsPerUsd"] !== units || preview["configuredRateId"] !== configured.versionId || preview["reason"] !== note || preview["fxSource"] !== (input.fxSource ?? "") || preview["duplicatesVerified"] !== (input.duplicatesVerified === true) || preview["zeroFeesConfirmed"] !== (input.zeroFeesConfirmed === true) || preview["paymentEvidenceId"] !== (input.paymentEvidenceId ?? null) || preview["bankReceivedAmount"] !== (input.bankReceivedAmount ?? null) || preview["separatePaymentNote"] !== expectedSeparateNote) fail("QUOTE_CHANGED", "The top-up calculation changed. Review a fresh preview before approval.");
      }
      if (row.currencyCode === "USD" && rate(units) !== 100000000n) fail("INVALID_RATE", "USD top-ups use a rate of one.", 422);
      if (units !== configured.unitsPerUsd && !input.fxSource?.trim()) fail("FX_SOURCE_REQUIRED", "Provide the source and reason for the exchange-rate override.", 422);
      const net = gross - fee, credit = toUsd(net, units);
      if (credit === 0n) fail("AMOUNT_TOO_SMALL", "The credited amount rounds to zero.", 422);
      const review = { gross: money(gross), fee: money(fee), net: money(net), currency: row.currencyCode, unitsPerUsd: units, configuredRate: configured, fxSource: input.fxSource ?? "Configured commercial rate", creditUsd: money(credit), difference: gross !== cents(row.amount), actorId, reason: note, duplicatesVerified: input.duplicatesVerified === true };
      const postings = row.currencyCode === "USD" ? [{ account: "OFFLINE_CLEARING", currency: "USD", amount: -gross }, { account: "FEE_CLEARING", currency: "USD", amount: fee }, { account: "WALLET", currency: "USD", amount: credit }] : [{ account: "OFFLINE_CLEARING", currency: row.currencyCode, amount: -gross }, { account: "FEE_CLEARING", currency: row.currencyCode, amount: fee }, { account: "FX_CLEARING", currency: row.currencyCode, amount: net }, { account: "FX_CLEARING", currency: "USD", amount: -credit }, { account: "WALLET", currency: "USD", amount: credit }];
      const op = await operation(tx, { partnerId, action: "TOP_UP_APPROVED", requestId: input.requestId, fields, actorId, sourceType: "WALLET_TOP_UP", sourceId: id, reason: note, details: review }, postings);
      try { await allocateBankPayment(tx, { ...input, ...(expectedSeparateNote ? { separatePaymentNote: expectedSeparateNote } : {}), partnerId, actorId, reference: row.reference, receiptId: row.receiptId, currency: row.currencyCode, amount: money(gross), sourceType: "WALLET_TOP_UP", sourceId: row.id, excludeTopUpId: row.id }); }
      catch (e) { if (e instanceof PaymentEvidenceConflictError) fail("DUPLICATE_EVIDENCE", e.message); throw e; }
      const changed = await tx.walletTopUpRequest.update({ where: { id }, data: { status: "APPROVED", creditedUsd: money(credit), decisionOperationId: op.id, review: json(review), version: { increment: 1 } } });
      const autoAllocations = await autoAllocateAvailableToRecovery(tx, partnerId, actorId, `Top-Up deposit ${row.reference}`);
      const totalRecovered = autoAllocations.reduce((sum, a) => sum + cents(a.amount), 0n);
      await notify(
        tx,
        partnerId,
        id,
        "Wallet top-up approved",
        `Your wallet was credited with ${money(credit)} USD.${totalRecovered > 0n ? ` ${money(totalRecovered)} USD was automatically allocated to settle open recovery debt.` : ""} Review the verified payment, fees and exchange rate in Wallet.`
      );
      return changed;
    });
  }
  async adminAdjustment(
    partnerId: string,
    actorId: string,
    input: {
      requestId: string;
      type: "CREDIT" | "DEBIT";
      amount: string;
      currency?: string | undefined;
      reference: string;
      reason: string;
      proofConfirmed: boolean;
      receiptId?: string | null | undefined;
    }
  ) {
    if (!input.proofConfirmed) {
      fail("CONFIRMATION_REQUIRED", "You must confirm that you verified payment proof for this transaction.", 422);
    }
    const curr = input.currency ?? "USD";
    if (curr !== "USD") fail("INVALID_CURRENCY", "Direct Wallet adjustments must be recorded in USD. Use a reviewed deposit for foreign-currency payments.", 422);
    const note = reason(input.reason);
    const n = cents(input.amount);
    if (n <= 0n) fail("INVALID_AMOUNT", "Enter an amount greater than zero.", 422);
    const ref = input.reference.trim();
    if (ref.length < 3 || ref.length > 160) fail("REFERENCE_REQUIRED", "Provide a reference between 3 and 160 characters.", 422);

    const fields = [
      input.type,
      money(n),
      curr,
      ref,
      note,
      input.proofConfirmed,
      input.receiptId ?? null,
    ];

    return walletTransaction(partnerId, async (tx) => {
      const prior = await existingOperation(tx, partnerId, `ADMIN_ADJUSTMENT_${input.type}`, uuid(input.requestId), fields);
      if (prior) return prior;

      const beforeAvailableUsd = (await balance(tx, partnerId)).available;

      if (input.type === "CREDIT") {
        const fingerprint = input.receiptId ? await tx.walletReceiptFingerprint.findUnique({ where: { receiptId: input.receiptId } }) : null;
        if ((await paymentMatches(tx, ref, fingerprint?.fingerprint ?? null)).length) {
          fail("DUPLICATE_EVIDENCE", "A deposit or direct credit already uses this reference or receipt. Review the existing payment before adding funds. A separate payment with matching evidence must use the reviewed deposit workflow.");
        }
      }

      if (input.receiptId) {
        await claimProof(tx, partnerId, input.receiptId, "WALLET_TOP_UP", actorId);
      }

      if (input.type === "DEBIT") {
        const { available } = await balance(tx, partnerId);
        if (n > available) {
          fail(
            "INSUFFICIENT_FUNDS",
            `Cannot deduct ${money(n)} ${curr}. Current available balance is ${money(available)} USD.`,
            422
          );
        }

        const postings = [
          { account: "WALLET", currency: curr, amount: -n },
          { account: "OFFLINE_CLEARING", currency: curr, amount: n },
        ];

        const op = await operation(
          tx,
          {
            partnerId,
            action: "ADMIN_ADJUSTMENT_DEBIT",
            requestId: input.requestId,
            fields,
            actorId,
            sourceType: "WALLET_ADJUSTMENT",
            sourceId: input.requestId,
            reason: note,
            details: {
              type: "DEBIT",
              amount: money(n),
              currency: curr,
              reference: ref,
              receiptId: input.receiptId ?? null,
              proofConfirmed: input.proofConfirmed,
              beforeAvailableUsd: money(beforeAvailableUsd), afterAvailableUsd: money(beforeAvailableUsd - n),
            },
          },
          postings
        );

        await notify(
          tx,
          partnerId,
          op.id,
          "Money deducted from wallet",
          `$${money(n)} ${curr} was deducted from your wallet by Admin. Reason: ${note} (Ref: ${ref})`,
          false,
          "HIGH"
        );

        return op;
      } else {
        const postings = [
          { account: "OFFLINE_CLEARING", currency: curr, amount: -n },
          { account: "WALLET", currency: curr, amount: n },
        ];

        const op = await operation(
          tx,
          {
            partnerId,
            action: "ADMIN_ADJUSTMENT_CREDIT",
            requestId: input.requestId,
            fields,
            actorId,
            sourceType: "WALLET_ADJUSTMENT",
            sourceId: input.requestId,
            reason: note,
            details: {
              type: "CREDIT",
              amount: money(n),
              currency: curr,
              reference: ref,
              receiptId: input.receiptId ?? null,
              proofConfirmed: input.proofConfirmed,
              beforeAvailableUsd: money(beforeAvailableUsd), afterAvailableUsd: money(beforeAvailableUsd + n),
            },
          },
          postings
        );

        try { await allocateBankPayment(tx, { partnerId, actorId, reference: ref, receiptId: input.receiptId, currency: curr, amount: money(n), sourceType: "WALLET_DIRECT", sourceId: op.id }); }
        catch (e) { if (e instanceof PaymentEvidenceConflictError) fail("DUPLICATE_EVIDENCE", e.message); throw e; }

        const autoAllocations = await autoAllocateAvailableToRecovery(tx, partnerId, actorId, `Direct credit adjustment ${ref}`);
        const totalRecovered = autoAllocations.reduce((sum, a) => sum + cents(a.amount), 0n);

        await notify(
          tx,
          partnerId,
          op.id,
          "Money added to wallet",
          `+$${money(n)} ${curr} was added to your wallet by Admin.${totalRecovered > 0n ? ` $${money(totalRecovered)} USD was automatically allocated to settle open recovery debt.` : ""} Reason: ${note} (Ref: ${ref})`,
          false,
          "NORMAL"
        );

        return op;
      }
    });
  }

  async requestDeduction(
    partnerId: string,
    actorId: string,
    input: {
      requestId: string;
      amount: string;
      currency?: string | undefined;
      reference: string;
      reason: string;
      proofConfirmed: boolean;
      receiptId?: string | null | undefined;
    }
  ) {
    if (!input.proofConfirmed) {
      fail("CONFIRMATION_REQUIRED", "You must confirm that you verified authorization for this balance adjustment.", 422);
    }
    const curr = input.currency ?? "USD";
    if (curr !== "USD") fail("INVALID_CURRENCY", "Wallet deduction requests must be recorded in USD.", 422);
    const note = reason(input.reason);
    if (!note || note.trim().length < 5) fail("REASON_REQUIRED", "Please provide a clear reason for the deduction (minimum 5 characters).", 422);
    const n = cents(input.amount);
    if (n <= 0n) fail("INVALID_AMOUNT", "Enter an amount greater than zero.", 422);
    const ref = input.reference.trim();
    if (ref.length < 3 || ref.length > 160) fail("REFERENCE_REQUIRED", "Provide a reference between 3 and 160 characters.", 422);

    return walletTransaction(partnerId, async (tx) => {
      const existing = await tx.walletDeductionRequest.findUnique({
        where: { partnerCompanyId_requestId: { partnerCompanyId: partnerId, requestId: uuid(input.requestId) } },
      });
      if (existing) return existing;

      const { available } = await balance(tx, partnerId);
      if (n > available) {
        fail(
          "INSUFFICIENT_FUNDS",
          `Cannot request deduction of ${money(n)} ${curr}. Current available balance is ${money(available)} USD.`,
          422
        );
      }

      if (input.receiptId) {
        await claimProof(tx, partnerId, input.receiptId, "WALLET_TOP_UP", actorId);
      }

      const row = await tx.walletDeductionRequest.create({
        data: {
          partnerCompanyId: partnerId,
          requestId: uuid(input.requestId),
          amount: money(n),
          currencyCode: curr,
          reference: ref,
          reason: note,
          status: "AWAITING_PARTNER_CONFIRMATION",
          receiptId: input.receiptId ?? null,
          submittedById: actorId,
        },
      });

      await event(tx, partnerId, "WALLET_DEDUCTION", row.id, "DEDUCTION_REQUESTED", actorId, note, {
        amount: money(n),
        currency: curr,
        reference: ref,
        reason: note,
      });

      await notify(
        tx,
        partnerId,
        row.id,
        "Wallet deduction requested",
        `Platform Administration requested a wallet deduction of $${money(n)} ${curr} (Ref: ${ref}). Reason: ${note}. Please review and approve or decline.`,
        false
      );

      return row;
    });
  }

  async confirmDeduction(
    partnerId: string,
    actorId: string,
    deductionId: string,
    action: "APPROVE" | "DECLINE",
    inputReason?: string
  ) {
    return walletTransaction(partnerId, async (tx) => {
      const row = await tx.walletDeductionRequest.findFirst({
        where: { id: uuid(deductionId), partnerCompanyId: partnerId },
      });
      if (!row) fail("NOT_FOUND", "Deduction request not found.", 404);
      if (row.status !== "AWAITING_PARTNER_CONFIRMATION") {
        fail("INVALID_STATE", `This deduction request is already ${row.status.toLowerCase()}.`, 409);
      }

      const actor = await tx.user.findUnique({
        where: { id: actorId },
        select: { id: true, partnerCompanyId: true },
      });
      if (!actor || actor.partnerCompanyId !== partnerId) {
        fail("FORBIDDEN", "Only an authorized partner user can confirm or decline a wallet deduction request.", 403);
      }

      if (action === "DECLINE") {
        const note = reason(inputReason ?? "");
        if (!note || note.trim().length < 3) {
          fail("REASON_REQUIRED", "Please provide a reason for declining this deduction request (minimum 3 characters).", 422);
        }

        const updated = await tx.walletDeductionRequest.update({
          where: { id: row.id },
          data: {
            status: "REJECTED",
            declineReason: note,
            partnerConfirmedAt: new Date(),
            partnerConfirmedById: actorId,
            version: { increment: 1 },
          },
        });

        await event(tx, partnerId, "WALLET_DEDUCTION", row.id, "DEDUCTION_DECLINED", actorId, note, {
          reference: row.reference,
          amount: row.amount.toString(),
          declineReason: note,
        });

        await notify(
          tx,
          partnerId,
          row.id,
          "Wallet deduction declined by partner",
          `Partner declined the requested deduction of $${row.amount.toString()} USD (Ref: ${row.reference}). Reason: ${note}`,
          true
        );

        await notify(
          tx,
          partnerId,
          row.id,
          "Wallet deduction request declined",
          `You declined the wallet deduction request of $${row.amount.toString()} USD (Ref: ${row.reference}). Reason: ${note}`,
          false
        );

        return updated;
      }

      // APPROVE:
      const n = cents(row.amount.toString());
      const curr = row.currencyCode;
      const { available } = await balance(tx, partnerId);
      if (n > available) {
        fail("INSUFFICIENT_FUNDS", `Cannot deduct ${money(n)} ${curr}. Current available balance is ${money(available)} USD.`, 422);
      }

      const beforeAvailableUsd = (await balance(tx, partnerId)).available;
      const postings = [
        { account: "WALLET", currency: curr, amount: -n },
        { account: "OFFLINE_CLEARING", currency: curr, amount: n },
      ];

      const op = await operation(
        tx,
        {
          partnerId,
          action: "ADMIN_ADJUSTMENT_DEBIT",
          requestId: row.requestId,
          fields: ["DEBIT", money(n), curr, row.reference, row.reason, true, row.receiptId],
          actorId: row.submittedById,
          sourceType: "WALLET_ADJUSTMENT",
          sourceId: row.id,
          reason: row.reason,
          details: {
            type: "DEBIT",
            amount: money(n),
            currency: curr,
            reference: row.reference,
            receiptId: row.receiptId,
            proofConfirmed: true,
            deductionRequestId: row.id,
            partnerConfirmedById: actorId,
            partnerConfirmedAt: new Date().toISOString(),
            beforeAvailableUsd: money(beforeAvailableUsd),
            afterAvailableUsd: money(beforeAvailableUsd - n),
          },
        },
        postings
      );

      const updated = await tx.walletDeductionRequest.update({
        where: { id: row.id },
        data: {
          status: "APPROVED",
          decisionOperationId: op.id,
          partnerConfirmedAt: new Date(),
          partnerConfirmedById: actorId,
          version: { increment: 1 },
        },
      });

      await event(tx, partnerId, "WALLET_DEDUCTION", row.id, "DEDUCTION_APPROVED", actorId, "Partner approved deduction", {
        operationId: op.id,
        amount: money(n),
        currency: curr,
        reference: row.reference,
      });

      await notify(
        tx,
        partnerId,
        row.id,
        "Wallet deduction approved",
        `Partner approved wallet deduction of $${money(n)} USD (Ref: ${row.reference}). Ledger updated.`,
        true
      );

      await notify(
        tx,
        partnerId,
        op.id,
        "Money deducted from wallet",
        `$${money(n)} ${curr} was deducted from your wallet upon your confirmation (Ref: ${row.reference}). Reason: ${row.reason}`,
        false,
        "NORMAL"
      );

      return updated;
    });
  }
}
