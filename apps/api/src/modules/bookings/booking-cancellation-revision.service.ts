import { createHash, randomUUID } from "node:crypto";
import { BookingStatusCorrectionService } from "./booking-status-correction.service.js";
import { database } from "../../database.js";
import { lockBookingFinance, reconcileWalletBooking } from "../wallet/wallet-booking.js";
import { retryableFinancialConflict } from "../wallet/wallet-core.js";
import { postLedgerEntry } from "../finance/ledger-posting.js";
import { collectionFxInclude, settlementCollections } from "../finance/collection-fx.service.js";
import { effectiveCommercialSnapshot, latestCommercialRevision } from "./booking-commercial-snapshot.js";
import { BookingRequirementsService, evaluateBookingRequirements } from "./booking-requirements.service.js";
import { frozenRequirements } from "./booking-requirements-policy.js";
import { cancellationCaseBasis, verifyCancellationReview } from "./booking-cancellation-review.js";
import { notifyBookingEvent } from "./booking-notifications.js";
import { BookingExceptionConflictError, cents, decisionCharge, minor, money, type FeeDecision } from "./booking-cancellation-policy.js";

export type CancellationRevisionInput = {
  caseId: string; expectedVersion: number; requestId: string; reason: string;
  fee?: FeeDecision | undefined; waiverKeys?: string[] | undefined; reviewToken?: string | undefined;
};
const json = (value: unknown): object => JSON.parse(JSON.stringify(value)) as object;

export class BookingCancellationRevisionService {
  async restorationContext(bookingId: string) {
    return database.$transaction(async tx => {
      await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
      const { booking } = await new BookingRequirementsService().contextInTransaction(tx, bookingId, null);
      const policy = frozenRequirements.safeParse(effectiveCommercialSnapshot(booking)?.details);
      if (!policy.success) throw new BookingExceptionConflictError("The frozen document requirements need Admin review.");
      const uploads = await tx.bookingDocument.findMany({ where: { bookingId, deletedAt: null, reviewStatus: "APPROVED", purgeClaimedAt: null, purgedAt: null },
        select: { requirementId: true, passengerOrdinal: true } });
      return { missing: evaluateBookingRequirements(booking, policy.data.requirements, uploads, booking.requirementWaivers).missing };
    }, { isolationLevel: "RepeatableRead" });
  }
  async history(bookingId: string) {
    return database.bookingCancellationRevision.findMany({ where: { bookingId }, orderBy: { createdAt: "desc" },
      include: { actor: { select: { name: true } } } });
  }

  async revise(bookingId: string, actorId: string, action: "FEE_EDIT" | "RESTORE", input: CancellationRevisionInput, at = new Date()) {
    if (input.reason.trim().length < 10 || input.reason.length > 1000)
      throw new BookingExceptionConflictError("Provide a clear reason of at least 10 characters.");
    const requestHash = createHash("sha256").update(JSON.stringify({ bookingId, actorId, action, ...input })).digest("hex");
    if (action === "RESTORE") {
      if (!await database.user.findFirst({where:{id:actorId,role:"PLATFORM_ADMIN"},select:{id:true}})) throw new BookingExceptionConflictError("Only Platform Admin can revise or restore a cancellation.");
      const prior=await database.bookingCancellationRevision.findUnique({where:{requestId:input.requestId}});
      if(prior){if(prior.requestHash!==requestHash)throw new BookingExceptionConflictError("This request ID belongs to a different cancellation change.");return prior;}
      const engine=new BookingStatusCorrectionService(),context=await engine.context(bookingId,null,actorId,at),selected=context.cases.find(row=>row.id===input.caseId);
      if(!selected)throw new BookingExceptionConflictError("Select an approved cancellation with remaining cancelled guests.");
      const fields={operation:"RESTORE_GUESTS" as const,targetStatus:at>=context.serviceEndsAt!?"COMPLETED" as const:"CONFIRMED" as const,expectedVersion:input.expectedVersion,
        restorations:[{caseId:selected.id,travelerKeys:selected.travelers.map(row=>row.key)}],...(input.waiverKeys?.length?{waiverKeys:input.waiverKeys}:{})};
      const preview=await engine.preview(bookingId,null,actorId,fields,at);
      await engine.correct(bookingId,actorId,{...fields,requestId:input.requestId,reason:input.reason,previewToken:preview.previewToken},at,undefined,{caseId:input.caseId,requestHash});
      return database.bookingCancellationRevision.findUniqueOrThrow({where:{requestId:input.requestId}});
    }
    const result = await database.$transaction(async tx => {
      if (!await tx.user.findFirst({ where: { id: actorId, role: "PLATFORM_ADMIN" }, select: { id: true } }))
        throw new BookingExceptionConflictError("Only Platform Admin can revise or restore a cancellation.");
      await lockBookingFinance(tx, bookingId);
      const prior = await tx.bookingCancellationRevision.findUnique({ where: { requestId: input.requestId } });
      if (prior) {
        if (prior.requestHash !== requestHash) throw new BookingExceptionConflictError("This request ID belongs to a different cancellation change.");
        return prior;
      }
      const locked = await tx.booking.updateMany({ where: { id: bookingId, version: input.expectedVersion }, data: { updatedAt: at } });
      if (!locked.count) throw new BookingExceptionConflictError("The booking changed. Reload before revising its cancellation.");
      const booking = await tx.booking.findUniqueOrThrow({ where: { id: bookingId }, include: {
        commercialSnapshot: true, commercialRevisions: latestCommercialRevision, statusCorrections: true,
      } });
      const request = await tx.bookingExceptionCase.findFirst({ where: { id: input.caseId, bookingId, kind: "CANCELLATION",
        status: { in: ["APPLIED", "WAIVED", "OVERRIDDEN"] } } });
      const snapshot = effectiveCommercialSnapshot(booking);
      if (!request || !snapshot) throw new BookingExceptionConflictError("Select an approved cancellation with confirmed commercial terms.");
      await verifyCancellationReview(input.reviewToken, tx, bookingId, null, { mode: "REVISE", caseId: input.caseId,
        expectedVersion: input.expectedVersion, fee: input.fee ?? { mode: "CUSTOM", value: request.finalAmount?.toFixed(2) ?? "0.00" } }, at);
      if (await tx.bookingExceptionCase.count({ where: { bookingId, status: "PENDING" } }))
        throw new BookingExceptionConflictError("Resolve the pending cancellation request first.");
      const latest = booking.exceptionStatus === "CANCELLED" ? await tx.bookingExceptionCase.findFirst({ where: { bookingId, status: { in: ["APPLIED", "WAIVED", "OVERRIDDEN"] } },
        orderBy: [{ requestedAt: "desc" }, { id: "desc" }] }) : null;
      const full = booking.exceptionStatus === "CANCELLED" && latest?.id === request.id;
      const id = randomUUID();
      const before = json({ cancellation: request, exceptionStatus: booking.exceptionStatus, financialPostedAt: booking.financialPostedAt, bookingVersion: booking.version });
      // Reverse only active postings belonging to this cancellation, including previous revisions.
      const postings = await tx.ledgerEntry.findMany({ where: { bookingId, sourceEntityType: "BOOKING_EXCEPTION_CASE", sourceEntityId: request.id,
        type: { in: ["CANCELLATION_CHARGE", "NO_SHOW_CHARGE", "FP_COLLECTION_APPLIED_TO_EXCEPTION", "PARTNER_CREDIT"] } } });
      const reversals = await tx.ledgerEntry.findMany({ where: { reversalOfId: { in: postings.map(row => row.id) } }, select: { reversalOfId: true } });
      const reversed = new Set(reversals.map(row => row.reversalOfId));
      for (const entry of postings.filter(row => !reversed.has(row.id))) await postLedgerEntry(tx, { data: {
        partnerCompanyId: booking.partnerCompanyId, bookingId, currencyCode: entry.currencyCode,
        type: "REVERSAL", signedAmount: entry.signedAmount.negated().toFixed(2), reversalOfId: entry.id,
        sourceEntityType: "BOOKING_CANCELLATION_REVISION", sourceEntityId: id, origin: "PLATFORM_ADMIN", createdByUserId: actorId,
        postedAt: at, memo: input.reason.trim().slice(0, 500), idempotencyKey: `cancellation-revision:${id}:reverse:${entry.id}`,
      } });
      let finalCharge = 0n;
      if (action === "FEE_EDIT") {
        const { counts, entitlement, proposed, unitsPerUsd } = cancellationCaseBasis(request, booking.statusCorrections, snapshot.details, minor(snapshot.settlementAmount), booking, snapshot.unitsPerUsd.toFixed(8));
        finalCharge = decisionCharge(input.fee ?? { mode: "CUSTOM", value: request.finalAmount?.toFixed(2) ?? "0.00" }, proposed, entitlement, unitsPerUsd, counts);
        if (finalCharge < cents((request.policySnapshot as { retainedConsumedAmount?: string })?.retainedConsumedAmount ?? "0.00"))
          throw new BookingExceptionConflictError("Consumed extra-service charges require an audited finance adjustment.");
        const common = { partnerCompanyId: booking.partnerCompanyId, bookingId, currencyCode: request.currencyCode,
          sourceEntityType: "BOOKING_EXCEPTION_CASE", sourceEntityId: request.id, origin: "PLATFORM_ADMIN" as const,
          createdByUserId: actorId, postedAt: at, memo: input.reason.trim().slice(0, 500) };
        if (finalCharge) await postLedgerEntry(tx, { data: { ...common, type: "CANCELLATION_CHARGE", signedAmount: money(finalCharge), idempotencyKey: `cancellation-revision:${id}:charge` } });
        if (full) {
          const records = await tx.bookingCustomerCollection.findMany({ where: { bookingId }, include: collectionFxInclude });
          const customerCurrency = (booking.customerCurrencyCode ?? request.currencyCode).trim(), totals = { PARTNER: 0n, FOURTH_PIRAMIDA: 0n };
          for (const record of records) {
            if (record.currencyCode.trim() !== customerCurrency) throw new BookingExceptionConflictError("Resolve the actual collection currency before revising cancellation fees.");
            totals[record.collector] += minor(record.signedAmount);
          }
          const converted = settlementCollections(records, customerCurrency, request.currencyCode.trim());
          if (converted.missingConversionIds.length || converted.fpSettlementMinor < 0n || totals.PARTNER < 0n || totals.FOURTH_PIRAMIDA < 0n ||
            booking.customerSellingAmount !== null && totals.PARTNER + totals.FOURTH_PIRAMIDA > minor(booking.customerSellingAmount))
            throw new BookingExceptionConflictError("Resolve customer collection conversions before revising cancellation fees.");
          const applied = converted.fpSettlementMinor < finalCharge ? converted.fpSettlementMinor : finalCharge;
          if (applied) await postLedgerEntry(tx, { data: { ...common, type: "FP_COLLECTION_APPLIED_TO_EXCEPTION", signedAmount: money(-applied), idempotencyKey: `cancellation-revision:${id}:applied` } });
          const excess = converted.fpSettlementMinor - applied;
          if (excess) await postLedgerEntry(tx, { data: { ...common, type: "PARTNER_CREDIT", signedAmount: money(-excess), idempotencyKey: `cancellation-revision:${id}:credit` } });
          if (!booking.financialPostedAt) await tx.booking.update({ where: { id: bookingId }, data: { financialPostedAt: at } });
        }
      }
      const status = finalCharge === 0n ? ("WAIVED" as const) : input.fee?.mode === "POLICY" ? ("APPLIED" as const) : ("OVERRIDDEN" as const);
      if (action === "FEE_EDIT") await tx.bookingCancellationRevision.create({ data: { id, requestId: input.requestId, requestHash,
        bookingId, caseId: request.id, actorId, action, reason: input.reason.trim(), before,
        after: json({ cancellation: { ...request, status, finalAmount: money(finalCharge), decisionReason: input.reason.trim() }, fee: input.fee }) } });
      await tx.bookingExceptionCase.update({ where: { id: request.id }, data: {
        status,
        finalAmount: money(finalCharge), decisionReason: input.reason.trim(), decidedById: actorId,
        decisionDetails: { ...(request.decisionDetails as object ?? {}), latestRevisionId: id, restored: false },
      } });
      await tx.booking.update({ where: { id: bookingId }, data: { version: { increment: 1 }, updatedByUserId: actorId } });
      const revision = await tx.bookingCancellationRevision.findUniqueOrThrow({ where: { id } });
      await reconcileWalletBooking(tx, bookingId, actorId);
      if (full) await tx.bookingFinancialReview.updateMany({ where: { bookingId, status: "PENDING",
        reasonCodes: { equals: ["AUTOMATIC_CANCELLATION_FINANCE_PENDING"] } }, data: { status: "RESOLVED", resolvedAt: at,
          note: "Automatic cancellation finance reconciled by an audited fee revision." } });
      await notifyBookingEvent(tx, booking, revision.id, "Cancellation fee updated", "BOTH", input.reason);
      return revision;
    }, { isolationLevel: "Serializable", timeout: 20000 }).catch((error: unknown) => {
      if (retryableFinancialConflict(error)) throw new BookingExceptionConflictError("The booking changed concurrently. Reload before revising its cancellation.");
      if (error && typeof error === "object" && "code" in error && error.code === "P2002") throw new BookingExceptionConflictError("This cancellation request ID has already been used. Reload the booking.");
      throw error;
    });
    await new BookingRequirementsService().processSafely(bookingId, at);
    return result;
  }
}
