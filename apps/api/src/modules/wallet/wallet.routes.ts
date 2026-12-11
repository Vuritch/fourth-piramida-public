import { sendPrivateFile } from "../../storage/private-preview.js";
import { bankEvidenceQuery, bankPaymentEvidencePage } from "../finance/bank-payment-evidence.js";
import { LiveFxService } from "../finance/live-fx.service.js";
import { periodInput } from "../finance/finance-period.js";
import { bufferedDocumentTransfer } from "../../buffered-document-transfer.js";
import { Router, raw } from "express";
import { z } from "zod";
import { type AccessContext } from "@fourth-piramida/access";
import { env } from "../../env.js";
import { requireRole, type RequestSession } from "../../authorization.js";
import { requestRateLimit } from "../../request-rate-limit.js";
import { database } from "../../database.js";
import { requirePartnerOperationalAccess } from "../partner-workspace/partner-company-access.middleware.js";
import { PartnerCompanyAccessService } from "../partner-workspace/partner-company-access.service.js";
import { PrismaPartnerCompanyContextRepository } from "../partner-workspace/prisma-partner-company-context.repository.js";
import { WalletFundingService, WalletProofService, walletPolicy } from "./wallet-funding.js";
import { WalletFinanceService, WalletRecoveryService } from "./wallet-finance.js";
import { WalletDestinationService, WalletPayoutService } from "./wallet-payout.js";
import { WalletError, balance, event, notify, reason, version, walletTransaction, walletInstalled, fx, type WalletTx } from "./wallet-core.js";
import { walletConfiguration, walletPage, walletSummary, listNegativeBalances, walletPartners, walletFinanceEntries, enrichWalletReservations, enrichFinancialOperations } from "./wallet-read.js";
import { inspectWalletIntegrity } from "./wallet-integrity.js";
import { queueWalletDebtReminder } from "./wallet-reminder.js";

const id = z.uuid(), amount = z.string().regex(/^\d{1,12}(?:\.\d{1,2})?$/), currency = z.string().regex(/^[A-Z]{3}$/), note = z.string().trim().max(1000).optional().transform(s => s && s.length >= 2 ? s : "Administrative action by platform admin"), ver = z.number().int().nonnegative();
const funding = new WalletFundingService(), finance = new WalletFinanceService(), destinations = new WalletDestinationService(), payouts = new WalletPayoutService(), recovery = new WalletRecoveryService(), proof = new WalletProofService();
const schemas = {
  "payment-reminder": z.object({ requestId: id, reason: note }).strict(),
  "policy": z.object({ mode: z.enum(["OPTIONAL", "REQUIRED", "INHERIT"]), global: z.boolean().default(false), reason: note }).strict(),
  "method": z.object({ id: id.optional(), expectedVersion: ver.optional(), sortOrder: z.number().int().min(0).max(10000).optional(), name: z.string().trim().min(1).max(100), kind: z.enum(["BANK_TRANSFER", "INSTAPAY", "MOBILE_WALLET", "OTHER"]), currencies: z.array(currency).min(1).max(30), details: z.record(z.string().max(80), z.string().max(1000)), status: z.enum(["DRAFT", "PUBLISHED", "DISABLED"]), reason: z.string().trim().min(10, "Please provide an audit reason of at least 10 characters.").max(1000) }).strict(),
  "top-up": z.object({ requestId: id, methodRevisionId: id, receiptId: id, amount, currency, reference: z.string().trim().min(3).max(160), paymentDate: z.iso.datetime().optional(), note: z.string().max(1000).optional(), acceptPreviousInstructions: z.boolean().optional() }).strict(),
  "top-up-decision": z.object({ id, requestId: id, expectedVersion: ver, decision: z.enum(["APPROVE", "REJECT", "WITHDRAW"]), quoteId: id.optional(), gross: amount.optional(), fee: amount.optional(), zeroFeesConfirmed: z.boolean().optional(), unitsPerUsd: z.string().max(24).optional(), fxSource: z.string().max(300).optional(), reason: note, duplicatesVerified: z.boolean().optional(), paymentEvidenceId: id.optional(), bankReceivedAmount: amount.optional(), separatePaymentNote: z.string().trim().min(10).max(1000).optional() }).strict().refine(p => p.decision !== "APPROVE" || Boolean(p.quoteId), { message: "Review the top-up calculation before approval." }).refine(p => p.decision !== "WITHDRAW" || (typeof p.reason === "string" && p.reason.trim().length >= 5 && p.reason !== "Administrative action by platform admin"), { message: "Please explain the reason for withdrawal using at least 5 characters." }),
  "top-up-preview": z.object({ id, expectedVersion: ver, gross: amount, fee: amount, zeroFeesConfirmed: z.boolean(), unitsPerUsd: z.string().max(24).optional(), fxSource: z.string().max(300).optional(), reason: note, duplicatesVerified: z.boolean().optional(), paymentEvidenceId: id.optional(), bankReceivedAmount: amount.optional(), separatePaymentNote: z.string().trim().min(10).max(1000).optional() }).strict(),
  "transfer-preview": z.object({ currency, amount }).strict(),
  "transfer": z.object({ requestId: id, quoteId: id }).strict(),
  "credit-verification": z.object({ entryId: id, reason: note }).strict(),
  "offset": z.object({ requestId: id, targetId: id, amount, reason: note }).strict(),
  "destination": z.object({ id: id.optional(), expectedVersion: ver.optional(), label: z.string().trim().min(1).max(100), currencies: z.array(currency).min(1).max(30), accountName: z.string().trim().min(1).max(300), accountNumber: z.string().trim().min(1).max(300), bankName: z.string().trim().min(1).max(300), instructions: z.string().max(1000).optional(), reason: note }).strict(),
  "destination-review": z.object({ revisionId: id, action: z.enum(["VERIFY", "REVOKE"]), reason: note }).strict(),
  "destination-archive": z.object({ id, expectedVersion: ver, reason: note }).strict(),
  "destination-reveal": z.object({ revisionId: id, reason: note }).strict(),
  "route": z.object({ id: id.optional(), expectedVersion: ver.optional(), name: z.string().trim().min(1).max(100), isActive: z.boolean(), sourceCurrency: currency, payoutCurrency: currency, fixedFee: amount, percentFee: z.string().max(10), zeroFeesConfirmed: z.boolean(), reason: note }).strict(),
  "payout-preview": z.object({ fundingSource: z.enum(["WALLET", "FINANCE"]), amount, sourceCurrency: currency, routeId: id, destinationRevisionId: id, existingPayoutId: id.optional() }).strict(),
  "payout-revision-preview": z.object({ id, expectedVersion: ver }).strict(),
  "payout-return": z.object({ id, requestId: id, receiptId: id, amount, currency, externalReference: z.string().trim().min(3).max(160), occurredAt: z.iso.datetime(), reason: note }).strict(),
  "payout": z.object({ requestId: id, quoteId: id, note: z.string().max(1000).optional() }).strict(),
  "payout-transition": z.object({ id, expectedVersion: ver, action: z.enum(["APPROVE", "REJECT", "CANCEL", "START", "UNKNOWN", "FAIL", "HANDOFF"]), reason: note, ownerId: id.optional(), verifiedNoPayment: z.boolean().optional() }).strict(),
  "payout-revise": z.object({ id, expectedVersion: ver, quoteId: id, reason: note, consent: z.boolean() }).strict(),
  "payout-paid": z.object({ id, requestId: id, expectedVersion: ver, attemptId: id, receiptId: id, externalReference: z.string().trim().min(3).max(160), occurredAt: z.iso.datetime(), paidAmount: amount, paidCurrency: currency, feeDeducted: amount.optional().nullable(), feeReason: z.string().trim().max(500).optional().nullable(), reason: note, varianceConfirmed: z.boolean().optional(), overpaymentApproved: z.boolean().optional() }).strict(),
  "top-up-recovery": z.object({ id, requestId: id, reason: note }).strict(),
  "credit-recovery": z.object({ entryId: id, requestId: id, reason: note }).strict(),
  "recovery-apply": z.object({ id, requestId: id, expectedVersion: ver, amount, reason: note }).strict(),
  "suspend": z.object({ expectedVersion: ver, suspended: z.boolean(), reason: note }).strict(),
  "admin-adjustment": z.object({ requestId: id, type: z.enum(["CREDIT", "DEBIT"]), amount, currency: z.literal("USD").default("USD"), reference: z.string().trim().min(3).max(160), reason: note, proofConfirmed: z.boolean(), receiptId: id.optional().nullable(), directDebit: z.boolean().optional().default(false) }).strict(),
  "deduction-confirm": z.object({ id: id.optional(), deductionId: id.optional(), action: z.enum(["APPROVE", "DECLINE"]), reason: z.string().trim().max(1000).optional() }).strict(),
};
const adminOnly = new Set(["payment-reminder", "policy", "method", "route", "top-up-preview", "credit-verification", "credit-recovery", "offset", "destination-review", "payout-paid", "payout-return", "top-up-recovery", "recovery-apply", "suspend", "admin-adjustment"]);
function makeRoutes(admin: boolean) {
  const router = Router(); router.use(requireRole(admin ? "PLATFORM_ADMIN" : "PARTNER_ADMIN"));
  if (admin) router.get("/integrity", requestRateLimit("wallet-integrity", 10, 3600), async (_req, res, next) => { try { res.setHeader("Cache-Control", "private, no-store"); res.json({ data: await inspectWalletIntegrity() }); } catch (e) { next(e); } });
  if (!admin) router.use(requirePartnerOperationalAccess(new PartnerCompanyAccessService(new PrismaPartnerCompanyContextRepository())));
  router.use((_req, res, next) => { res.setHeader("Cache-Control", "private, no-store"); next(); });
  const context = (res: import("express").Response, candidate: unknown) => {
    const session = res.locals["authSession"] as NonNullable<RequestSession>, actor = session.user.id;
    if (!admin && candidate !== "self" && candidate !== session.user.partnerCompanyId) throw new WalletError("NOT_FOUND", "Wallet account not found.", 404);
    const p = id.safeParse(admin ? candidate : session.user.partnerCompanyId); if (!p.success) throw new WalletError("INVALID_PARTNER", "Choose a Partner account.", 422); return { partnerId: p.data, actor };
  };
  router.get("/funding/:bookingId", async (req, res, next) => {
    try {
      const session = res.locals["authSession"] as NonNullable<RequestSession>;
      if (!await walletInstalled()) { res.json({ data: null }); return; }
      const booking = await database.booking.findFirst({ where: { id: id.parse(req.params["bookingId"]), ...(admin ? {} : { partnerCompanyId: session.user.partnerCompanyId ?? "00000000-0000-4000-8000-000000000000" }) }, select: { id: true, walletFunding: true, partnerCompanyId: true } });
      if (!booking) throw new WalletError("NOT_FOUND", "Booking not found.", 404);
      const holds = await database.walletReservation.aggregate({ where: { partnerCompanyId: booking.partnerCompanyId, sourceId: booking.id, sourceType: "BOOKING", status: "ACTIVE" }, _sum: { amount: true } });
      res.json({ data: booking.walletFunding ? { ...booking.walletFunding, reserved: holds._sum.amount?.toFixed(2) ?? "0.00" } : null });
    } catch (e) { next(e); }
  });
  if (admin) router.get("/review-queue", async (req, res, next) => {
    try {
      if (!await walletInstalled()) { res.json({ data: { items: [], nextCursor: null } }); return; }
      const kind = z.enum(["top-ups", "payouts"]).parse(req.query["kind"] ?? "top-ups"), cursor = id.optional().parse(req.query["cursor"]);
      const payoutInclude = {
        wallet: { select: { partnerCompany: { select: { legalName: true } } } },
        destinationRevision: { select: { maskedLabel: true } },
        attempt: { select: { externalReference: true } },
      };
      const topUpInclude = {
        wallet: { select: { partnerCompany: { select: { legalName: true } } } },
      };
      const where = { ...(cursor ? { id: { gt: cursor } } : {}), status: { in: kind === "top-ups" ? ["PENDING_REVIEW"] : ["PENDING_REVIEW", "APPROVED", "AWAITING_PARTNER_CONFIRMATION", "PROCESSING", "RECONCILIATION_REQUIRED"] } };
      const total = kind === "top-ups" ? await database.walletTopUpRequest.count({ where: { status: { in: where.status.in } } }) : await database.walletPayoutRequest.count({ where: { status: { in: where.status.in } } });
      if (z.enum(["0", "1"]).default("0").parse(req.query["countsOnly"]) === "1") {
        res.json({ data: { total, items: [], nextCursor: null } }); return;
      }
      const rows = kind === "top-ups"
        ? await database.walletTopUpRequest.findMany({ where, include: topUpInclude, orderBy: { id: "asc" }, take: 26 })
        : await database.walletPayoutRequest.findMany({ where, include: payoutInclude, orderBy: { id: "asc" }, take: 26 });
      res.json({
        data: {
          total,
          items: rows.slice(0, 25).map((r: any) => ({
            id: r.id,
            partnerCompanyId: r.partnerCompanyId,
            partnerName: r.wallet.partnerCompany.legalName,
            status: r.status,
            createdAt: r.createdAt,
            amount: kind === "top-ups" ? r.amount : (r.payoutAmount ?? r.sourceAmount),
            currency: kind === "top-ups" ? r.currencyCode : (r.payoutCurrency ?? r.sourceCurrency),
            reference: kind === "top-ups" ? r.reference : (r.attempt?.externalReference ?? null),
            destinationMasked: kind === "payouts" ? (r.destinationRevision?.maskedLabel ?? null) : null,
          })),
          nextCursor: rows.length > 25 ? rows[24]?.id : null,
        },
      });
    } catch (e) { next(e); }
  });
  if (admin) router.get("/negative-balances", async (_req, res, next) => {
    try {
      res.json({ data: await listNegativeBalances() });
    } catch (e) {
      next(e);
    }
  });
  if (admin) router.get("/partners", async (req, res, next) => {
    try {
      const search = z.string().trim().max(100).parse(req.query["search"] ?? "");
      const rawCursor = req.query["cursor"];
      const cursor = rawCursor && typeof rawCursor === "string" && rawCursor.trim() !== "" ? id.nullable().parse(rawCursor) : null;
      const status = z.enum(["ALL", "ACTIVE", "PENDING_REVIEW", "SUSPENDED"]).parse(req.query["status"] ?? "ALL");
      const limit = z.coerce.number().int().min(1).max(100).parse(req.query["limit"] ?? 25);
      res.json({ data: await walletPartners(search, cursor, status, limit) });
    } catch (e) {
      next(e);
    }
  });
  if (admin) router.get("/accounts/:partnerId/finance-entries", async (req, res, next) => {
    try {
      const c = context(res, req.params["partnerId"]);
      res.json({ data: await walletFinanceEntries(c.partnerId, z.enum(["credit", "debt", "recoverable"]).parse(req.query["kind"] ?? "credit"), z.string().trim().max(100).parse(req.query["search"] ?? ""), id.nullable().parse(req.query["cursor"] ?? null)) });
    } catch (e) { next(e); }
  });
  if (admin) router.get("/accounts/:partnerId/payment-evidence", async (req,res,next)=>{try { const c=context(res,req.params["partnerId"]);res.json({data:await bankPaymentEvidencePage(c.partnerId,bankEvidenceQuery.parse(req.query))});}catch(e){next(e);} });
  router.get("/accounts/:partnerId", async (req, res, next) => { try { const c = context(res, req.params["partnerId"]); res.json({ data: await walletSummary(c.partnerId) }); } catch (e) { next(e); } });
  router.get("/accounts/:partnerId/booking-context", async (req, res, next) => {
    try {
      const c = context(res, req.params["partnerId"]); if (!await walletInstalled()) { res.json({ data: { installed: false } }); return; }
      const bookingId = id.optional().parse(req.query["bookingId"]);
      const booking = bookingId ? await database.booking.findFirst({ where: { id: bookingId, partnerCompanyId: c.partnerId }, select: { approvalStatus: true, submittedAt: true, walletFunding: true } }) : null;
      if (bookingId && !booking) throw new WalletError("NOT_FOUND", "Booking not found.", 404);
      const warningPartner = await database.partnerCompany.findUniqueOrThrow({where:{id:c.partnerId},select:{negativeWalletWarningEnabled:true}});
      const warningCash = await balance(database,c.partnerId);
      const policy = booking?.walletFunding?.policy ?? await walletPolicy(database, c.partnerId, booking?.submittedAt ?? undefined);
      const held = bookingId ? await database.walletReservation.aggregate({ where: { partnerCompanyId: c.partnerId, sourceType: "BOOKING", sourceId: bookingId, status: "ACTIVE" }, _sum: { amount: true } }) : null;
      res.json({ data: { installed: true, warningEnabled: warningPartner.negativeWalletWarningEnabled, warningActive: warningPartner.negativeWalletWarningEnabled && warningCash.total < 0n, policy, source: booking?.walletFunding?.source ?? null, ownReservationUsd: held?._sum.amount?.toFixed(2) ?? "0.00" } });
    } catch (e) { next(e); }
  });
  router.get("/accounts/:partnerId/configuration", async (req, res, next) => {
    try {
      const candidate = req.params["partnerId"];
      if (admin && (candidate === "self" || candidate === "global")) {
        res.json({ data: await walletConfiguration(null, true) });
        return;
      }
      const c = context(res, candidate);
      res.json({ data: await walletConfiguration(c.partnerId, admin) });
    } catch (e) {
      next(e);
    }
  });
  if (admin) router.get("/accounts/:partnerId/top-ups/:topUpId/warnings", async (req, res, next) => { try { const c = context(res, req.params["partnerId"]), topUpId = id.parse(req.params["topUpId"]); const owned = await database.walletTopUpRequest.findFirst({ where: { id: topUpId, partnerCompanyId: c.partnerId } }); if (!owned) throw new WalletError("NOT_FOUND", "Top-up request not found.", 404); res.json({ data: await funding.duplicateWarnings(database, topUpId) }); } catch (e) { next(e); } });
  router.get("/accounts/:partnerId/pages/:resource", async (req, res, next) => {
    try {
      const c = context(res, req.params["partnerId"]);
      const rawCursor = typeof req.query["cursor"] === "string" ? req.query["cursor"].trim() : null;
      const parsedCursor = rawCursor && rawCursor.length > 0 ? id.parse(rawCursor) : null;
      res.json({
        data: await walletPage(
          c.partnerId,
          z.string().parse(req.params["resource"]),
          parsedCursor,
          z.string().max(40).nullable().parse(req.query["status"] ?? null),
          z.coerce.number().int().min(1).max(100).parse(req.query["limit"] ?? 25),
          z.string().trim().max(100).parse(req.query["search"] ?? ""),
          periodInput(req.query)
        ),
      });
    } catch (e) {
      next(e);
    }
  });
  router.get("/accounts/:partnerId/records/:recordId", async (req, res, next) => {
    try {
      const c = context(res, req.params["partnerId"]), where = { id: id.parse(req.params["recordId"]), partnerCompanyId: c.partnerId };
      const topUp = await database.walletTopUpRequest.findFirst({ where, include: { methodRevision: true, receipt: { select: { id: true, originalFileName: true, mimeType: true, byteSize: true } } } });
      if (topUp) { res.json({ data: { section: "top-ups", item: topUp } }); return; }
      const deduction = await database.walletDeductionRequest.findFirst({ where, include: { receipt: { select: { id: true, originalFileName: true, mimeType: true, byteSize: true } } } });
      if (deduction) { res.json({ data: { section: "deductions", item: deduction } }); return; }
      const payout = await database.walletPayoutRequest.findFirst({ where, include: { attempt: { include: { receipt: { select: { id: true, originalFileName: true, mimeType: true, byteSize: true } } } }, destinationRevision: { select: { maskedLabel: true, status: true } } } });
      if (payout) { res.json({ data: { section: "payouts", item: payout } }); return; }
      const reservation = await database.walletReservation.findFirst({ where });
      if (reservation) {
        const [enriched] = await enrichWalletReservations(database as unknown as WalletTx, c.partnerId, [reservation]);
        res.json({ data: { section: "reservations", item: enriched } });
        return;
      }
      const transaction = await database.financialOperation.findFirst({ where, include: { postings: true } });
      if (transaction) {
        const [enriched] = await enrichFinancialOperations(database as unknown as WalletTx, c.partnerId, [transaction]);
        const receiptId = id.safeParse((transaction.details as Record<string, unknown> | null)?.["receiptId"]);
        const receipt = receiptId.success ? await database.financeReceipt.findFirst({ where: { id: receiptId.data, partnerCompanyId: c.partnerId, claimedAt: { not: null } }, select: { id: true, originalFileName: true, mimeType: true, byteSize: true } }) : null;
        res.json({ data: { section: "transactions", item: { ...(enriched || transaction), ...(receipt ? { receiptId: receipt.id, receipt } : {}) } } }); return;
      }
      const recovery = await database.walletRecoveryCase.findFirst({ where });
      if (recovery) { res.json({ data: { section: "recoveries", item: recovery } }); return; }
      const dest = await database.walletDestination.findFirst({
        where: { partnerCompanyId: c.partnerId, OR: [{ id: where.id }, { revisions: { some: { id: where.id } } }] },
        include: { revisions: { orderBy: { createdAt: "desc" } } },
      });
      if (dest) {
        const matchingRev = dest.revisions.find(r => r.id === where.id) ?? dest.revisions[0];
        res.json({
          data: {
            section: "destinations",
            item: {
              id: dest.id,
              revisionId: matchingRev?.id ?? "",
              label: dest.label,
              maskedLabel: matchingRev?.maskedLabel ?? dest.label,
              status: matchingRev?.status ?? (dest.isActive ? "ACTIVE" : "ARCHIVED"),
              version: dest.version,
            },
          },
        });
        return;
      }
      const activity = await database.walletEvent.findFirst({ where: { partnerCompanyId: c.partnerId, OR: [{ id: where.id }, { sourceId: where.id }] }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
      if (activity) {
        if (activity.sourceType === "WALLET_RESERVATION") {
          const resv = await database.walletReservation.findFirst({ where: { id: activity.sourceId, partnerCompanyId: c.partnerId } });
          if (resv) {
            const [enriched] = await enrichWalletReservations(database as unknown as WalletTx, c.partnerId, [resv]);
            res.json({ data: { section: "reservations", item: enriched } });
            return;
          }
        }
        res.json({ data: { section: "activity", item: activity } });
        return;
      }
      throw new WalletError("NOT_FOUND", "Wallet record not found.", 404);
    } catch (e) { next(e); }
  });
  if (admin) router.get("/accounts/:partnerId/top-ups/:topUpId/review", async (req, res, next) => {
    try {
      const c = context(res, req.params["partnerId"]), topUpId = id.parse(req.params["topUpId"]);
      const topUp = await database.walletTopUpRequest.findFirst({ where: { id: topUpId, partnerCompanyId: c.partnerId } });
      if (!topUp) throw new WalletError("NOT_FOUND", "Top-up request not found.", 404);
      const force = req.query["refresh"] === "true";
      try {
        const liveService = new LiveFxService();
        if (force) {
          await liveService.refresh(new Date(), true);
        } else {
          await liveService.ensureRate(topUp.currencyCode);
        }
      } catch {
        // Fall back gracefully to existing observations / commercial rates if offline
      }
      const [rate, duplicates] = await Promise.all([fx(database, topUp.currencyCode), funding.duplicateWarnings(database, topUpId)]);
      res.json({ data: { unitsPerUsd: rate.unitsPerUsd, rateId: rate.versionId, duplicates } });
    } catch (e) { next(e); }
  });
  router.post("/accounts/:partnerId/receipts/:purpose", requestRateLimit("wallet-proof", 30, 3600), bufferedDocumentTransfer(async (req, res, next) => {
    try { const c = context(res, req.params["partnerId"]), purpose = z.enum(["WALLET_TOP_UP", "WALLET_PAYOUT"]).parse(req.params["purpose"]); if (!admin && purpose !== "WALLET_TOP_UP") throw new WalletError("FORBIDDEN", "Only Admin may upload a bank payout receipt.", 403);
      if (!Buffer.isBuffer(req.body)) throw new WalletError("INVALID_PROOF", "Upload a receipt file.", 422);
      let fileName: string;
      try { fileName = decodeURIComponent(z.string().max(800).parse(req.headers["x-file-name"] ?? "receipt")); } catch { throw new WalletError("INVALID_PROOF", "Provide a valid receipt file name.", 422); }
      res.status(201).json({ data: await proof.upload(c.partnerId, c.actor, purpose, fileName, String(req.headers["content-type"] ?? ""), req.body) });
    } catch (e) { next(e); }
  }, raw({ type: "*/*", limit: "5mb" })));
  router.get("/accounts/:partnerId/receipts/:receiptId", requestRateLimit("wallet-proof-read", 120, 3600), bufferedDocumentTransfer(async (req, res, next) => {
    try {
      let partnerId: string;
      let actor: string;
      const session = res.locals["authSession"] as NonNullable<RequestSession>;
      if (admin) {
        actor = session.user.id;
        const candidate = req.params["partnerId"];
        const parsed = id.safeParse(candidate);
        if (!parsed.success || candidate === "global") {
          const r = await database.financeReceipt.findUnique({
            where: { id: id.parse(req.params["receiptId"]) },
            select: { partnerCompanyId: true }
          });
          if (!r) throw new WalletError("NOT_FOUND", "Receipt not found.", 404);
          partnerId = r.partnerCompanyId;
        } else {
          partnerId = parsed.data;
        }
      } else {
        const c = context(res, req.params["partnerId"]);
        partnerId = c.partnerId;
        actor = c.actor;
      }
      if (req.query["info"] === "1") {
        const receipt = await proof.info(partnerId, id.parse(req.params["receiptId"]), actor);
        return res.json({
          data: {
            id: receipt.id,
            originalFileName: receipt.originalFileName,
            mimeType: receipt.mimeType,
            byteSize: receipt.byteSize,
          },
        });
      }
      const data = await proof.download(partnerId, id.parse(req.params["receiptId"]), actor);
      await sendPrivateFile(req, res, data.bytes, data.receipt.mimeType, data.receipt.originalFileName);
    } catch (e) { next(e); }
  }));
  router.post("/accounts/:partnerId/actions/:action", requestRateLimit("wallet-mutation", 80, 3600), async (req, res, next) => {
    try {
      const candidate = req.params["partnerId"];
      const a = String(req.params["action"]);
      if (!(a in schemas)) throw new WalletError("NOT_FOUND", "Wallet action not found.", 404);
      if (!admin && (adminOnly.has(a) || a === "top-up-decision" && req.body?.decision !== "WITHDRAW" || a === "payout-transition" && req.body?.action !== "CANCEL" || a === "payout-revise" && req.body?.consent !== true)) throw new WalletError("FORBIDDEN", "This wallet action requires Admin access.", 403);
      if (admin && (a === "deduction-confirm" || (a === "payout-revise" && req.body?.consent === true))) throw new WalletError("FORBIDDEN", "Only an authorized partner user can submit partner consent.", 403);
      const session = res.locals["authSession"] as NonNullable<RequestSession>;
      const isGlobalAction = admin && (candidate === "self" || candidate === "global") && (a === "method" || a === "route" || (a === "policy" && req.body?.global === true));
      const c = isGlobalAction ? { partnerId: "global", actor: session.user.id } : context(res, candidate);
      let data: unknown;
      switch (a) {
        case "payment-reminder": { const p = schemas["payment-reminder"].parse(req.body); data = await queueWalletDebtReminder(c.partnerId, c.actor, p.requestId, p.reason); break; }
        case "policy": {
          const p = schemas.policy.parse(req.body);
          data = await funding.policy(c.partnerId, c.actor, p.mode, p.reason, p.global);
          break;
        }
        case "method": {
          const access = res.locals["accessContext"] as AccessContext | undefined;
          const isPlatformOwner = session?.user?.role === "PLATFORM_ADMIN" || (access?.owner && access.workspace === "PLATFORM");
          if (!isPlatformOwner) {
            throw new WalletError("FORBIDDEN", "Only the Platform Owner can manage official receiving bank accounts.", 403);
          }
          if (env.REQUIRE_PLATFORM_MFA === "true" && !session?.user?.twoFactorEnabled) {
            throw new WalletError("MFA_REQUIRED", "Two-factor authentication is required to manage official platform receiving bank accounts.", 403);
          }
          data = await funding.saveMethod(c.partnerId, c.actor, schemas.method.parse(req.body));
          break;
        }
        case "top-up": data = await funding.topUp(c.partnerId, c.actor, schemas["top-up"].parse(req.body)); break;
        case "top-up-decision": { const p = schemas["top-up-decision"].parse(req.body); data = await funding.decideTopUp(c.partnerId, c.actor, p.id, p); break; }
        case "top-up-preview": { const p = schemas["top-up-preview"].parse(req.body); data = await funding.previewTopUp(c.partnerId, c.actor, p.id, p); break; }
        case "transfer-preview": { const p = schemas["transfer-preview"].parse(req.body); data = await finance.previewTransfer(c.partnerId, p.currency, p.amount); break; }
        case "transfer": { const p = schemas.transfer.parse(req.body); data = await finance.transfer(c.partnerId, c.actor, p.requestId, p.quoteId); break; }
        case "credit-verification": { const p = schemas["credit-verification"].parse(req.body); data = await finance.verifyCredit(c.partnerId, c.actor, p.entryId, p.reason); break; }
        case "offset": { const p = schemas.offset.parse(req.body); data = await finance.offset(c.partnerId, c.actor, p.requestId, p.targetId, p.amount, p.reason); break; }
        case "destination": data = await destinations.save(c.partnerId, c.actor, schemas.destination.parse(req.body)); break;
        case "destination-review": { const p = schemas["destination-review"].parse(req.body); data = await destinations.review(c.partnerId, c.actor, p.revisionId, p.action, p.reason); break; }
        case "destination-archive": { const p = schemas["destination-archive"].parse(req.body); data = await destinations.archive(c.partnerId, c.actor, p.id, p.expectedVersion, p.reason); break; }
        case "destination-reveal": { const p = schemas["destination-reveal"].parse(req.body); data = await destinations.reveal(c.partnerId, c.actor, p.revisionId, p.reason); break; }
        case "route": data = await payouts.route(c.partnerId, c.actor, schemas.route.parse(req.body)); break;
        case "payout-preview": data = await payouts.preview(c.partnerId, schemas["payout-preview"].parse(req.body)); break;
        case "payout-revision-preview": { const p = schemas["payout-revision-preview"].parse(req.body); data = await payouts.consentPreview(c.partnerId, p.id, p.expectedVersion); break; }
        case "payout-return": { const p = schemas["payout-return"].parse(req.body); data = await payouts.returned(c.partnerId, c.actor, p.id, p); break; }
        case "payout": { const p = schemas.payout.parse(req.body); data = await payouts.request(c.partnerId, c.actor, p.requestId, p.quoteId, p.note); break; }
        case "payout-transition": { const p = schemas["payout-transition"].parse(req.body); data = await payouts.transition(c.partnerId, c.actor, p.id, p); break; }
        case "payout-revise": { const p = schemas["payout-revise"].parse(req.body); data = await payouts.revise(c.partnerId, c.actor, p.id, p.expectedVersion, p.quoteId, p.reason, p.consent); break; }
        case "payout-paid": { const p = schemas["payout-paid"].parse(req.body); data = await payouts.paid(c.partnerId, c.actor, p.id, p); break; }
        case "top-up-recovery": { const p = schemas["top-up-recovery"].parse(req.body); data = await recovery.reverseTopUp(c.partnerId, c.actor, p.id, p.reason, p.requestId); break; }
        case "credit-recovery": { const p = schemas["credit-recovery"].parse(req.body); data = await recovery.reverseFinanceCredit(c.partnerId, c.actor, p.entryId, p.requestId, p.reason); break; }
        case "recovery-apply": { const p = schemas["recovery-apply"].parse(req.body); data = await recovery.apply(c.partnerId, c.actor, p.id, p); break; }
        case "suspend": {
          const p = schemas.suspend.parse(req.body);
          data = await walletTransaction(c.partnerId, async (tx) => {
            const w = await tx.partnerWallet.findUniqueOrThrow({ where: { partnerCompanyId: c.partnerId } });
            version(w.version, p.expectedVersion);
            const r = await tx.partnerWallet.update({
              where: { partnerCompanyId: c.partnerId },
              data: { status: p.suspended ? "SUSPENDED" : "ACTIVE", version: { increment: 1 } },
            });
            await event(tx, c.partnerId, "PARTNER_WALLET", c.partnerId, "WALLET_ACCESS_CHANGED", c.actor, reason(p.reason), { status: r.status });
            await notify(
              tx,
              c.partnerId,
              c.partnerId,
              p.suspended ? "Wallet spending access restricted" : "Wallet spending access restored",
              p.suspended
                ? `Outgoing wallet spending has been restricted by administration. Reason: ${p.reason}`
                : "Your business wallet spending access has been restored to normal active status."
            );
            return r;
          });
          break;
        }
        case "admin-adjustment": {
          const p = schemas["admin-adjustment"].parse(req.body);
          if (p.type === "DEBIT" && !p.directDebit) {
            data = await funding.requestDeduction(c.partnerId, c.actor, p);
          } else {
            data = await funding.adminAdjustment(c.partnerId, c.actor, p);
          }
          break;
        }
        case "deduction-confirm": {
          const body = req.body as Record<string, unknown>;
          const deductionId = id.parse(body?.["deductionId"] ?? body?.["id"]);
          const p = schemas["deduction-confirm"].parse(req.body);
          data = await funding.confirmDeduction(c.partnerId, c.actor, deductionId, p.action, p.reason);
          break;
        }
      }
      res.json({ data });
    } catch (e) { next(e); }
  });
  router.use(((error: unknown, _req: unknown, res: import("express").Response, next: import("express").NextFunction) => {
    if (error instanceof WalletError) { res.status(error.status).json({ error: error.code, message: error.message }); return; }
    if (error instanceof z.ZodError) { res.status(422).json({ error: "INVALID_WALLET_INPUT", message: "Review the required fields and try again.", fields: error.issues.map(i => i.path.join(".")) }); return; } next(error);
  }) as import("express").ErrorRequestHandler);
  return router;
}
export const platformWalletRoutes = makeRoutes(true);
export const partnerWalletRoutes = makeRoutes(false);
