import { cancellationRestorationSnapshot } from "./booking-restoration-allocation.js";
import type { PassengerQuantities } from "./booking-extra-services.js";
import { lockBookingFinance, reconcileWalletBooking } from "../wallet/wallet-booking.js";
import type { WalletTx } from "../wallet/wallet-core.js";
import { extraCancellationAllocation, hasManagedExtras, passengerCancellationSelection } from "./booking-extra-service-cancellation.js";
import { postLedgerEntry } from "../finance/ledger-posting.js";
import { randomUUID } from "node:crypto";
import { database } from "../../database.js";
import { collectionFxInclude, settlementCollections } from "../finance/collection-fx.service.js";
import { LiveFxService } from "../finance/live-fx.service.js";
import { effectiveCommercialSnapshot, latestCommercialRevision } from "./booking-commercial-snapshot.js";
import { BookingCapacityService } from "./booking-capacity.service.js";
import { notifyBookingEvent } from "./booking-notifications.js";
import { computeMonthlyDocumentCleanupDueAt } from "./booking-document-retention.js";
import { selectTravelers, travelerOrdinalMapping, type TravelerSelection } from "./booking-traveler-selection.js";
import { affectedCounts, affectedEntitlement, calculateSuggestedCollection, cancellationIsFree, cents, decisionCharge, frozenPolicy, guestCount, minor, money, policyCharge, ruleFor,
  BookingExceptionConflictError, BookingExceptionNotFoundError, type TravelerCounts, type FeeDecision } from "./booking-cancellation-policy.js";
export { BookingExceptionConflictError, BookingExceptionNotFoundError } from "./booking-cancellation-policy.js";
import { BookingRequirementsService } from "./booking-requirements.service.js";
import { invalidatePendingAmendments } from "./booking-amendment-state.js";
import { cancellationRate, verifyCancellationReview } from "./booking-cancellation-review.js";
type Tx = WalletTx;
const include = { commercialSnapshot: true, commercialRevisions: latestCommercialRevision } as const;
const capacity = new BookingCapacityService();
async function context(tx: Tx, bookingId: string, scope: string | null) {
  const booking = await tx.booking.findFirst({ where: { id: bookingId, ...(scope ? { partnerCompanyId: scope } : {}) }, include });
  if (!booking) throw new BookingExceptionNotFoundError();
  const snapshot = effectiveCommercialSnapshot(booking); if (!snapshot) throw new BookingExceptionConflictError("The confirmed commercial snapshot is missing.");
  return { booking, snapshot };
}
export function cancellationProposal(value: Awaited<ReturnType<typeof context>>, kind: "CANCELLATION" | "NO_SHOW", at: Date, requested?: TravelerCounts, automaticAtDeparture = false, selection?: TravelerSelection, allowPostDeparture = false, extraServiceCancellations?: PassengerQuantities) {
  const { booking, snapshot } = value, policy = frozenPolicy(snapshot.details);
  const selected = kind === "NO_SHOW" ? null : selectTravelers(booking, requested, selection);
  const counts = selected?.counts ?? { adultCount: booking.adultCount, childCount: booking.childCount, infantCount: booking.infantCount }, remaining = minor(snapshot.settlementAmount) - minor(booking.cancelledEntitlementAmount);
  if (remaining < 0n) throw new BookingExceptionConflictError("The remaining tour entitlement is invalid; contact Admin.");
  const extras = passengerCancellationSelection(snapshot.details, booking, counts, booking.selectedOptionPassengerQuantities, booking.consumedOptionChoiceIds, extraServiceCancellations);
  const extraAllocation = extraCancellationAllocation(snapshot.details, booking, counts, remaining, booking.consumedOptionChoiceIds, booking.selectedOptionPassengerQuantities, extras.selected);
  const entitlement = extraAllocation?.entitlement ?? affectedEntitlement(snapshot.details, booking, counts, remaining);
  const retainedConsumed = extraAllocation?.retainedConsumed ?? 0n;
  const serviceStartsAt = booking.serviceStartsAt ? new Date(booking.serviceStartsAt) : new Date(policy.serviceStartsAt);
  const selectedRule = ruleFor(kind, policy.rules, serviceStartsAt, at, automaticAtDeparture, allowPostDeparture);
  const proposed = policyCharge(selectedRule, entitlement - retainedConsumed, snapshot.unitsPerUsd.toFixed(8), counts) + retainedConsumed;
  const isPartial = kind === "CANCELLATION" && guestCount(counts) < guestCount(booking);
  const remainingCounts = { adultCount: booking.adultCount - counts.adultCount, childCount: booking.childCount - counts.childCount, infantCount: booking.infantCount - counts.infantCount };
  const collectionRevision = isPartial && booking.expectedFpCollectionAmount !== null ? {
    previousExpectedFpCollection: booking.expectedFpCollectionAmount.toFixed(2),
    suggestedRevisedAmount: hasManagedExtras(snapshot.details) ? booking.expectedFpCollectionAmount.toFixed(2) : money(calculateSuggestedCollection(snapshot.details, booking, remainingCounts, minor(booking.expectedFpCollectionAmount))),
    currency: (booking.customerCurrencyCode ?? snapshot.settlementCurrencyCode).trim(),
    calculationBasis: hasManagedExtras(snapshot.details) ? "Extra services selected. Review expected FP collection independently; the stored amount is retained until explicitly revised." : `Proportional to remaining travelers based on frozen passenger economics (${remainingCounts.adultCount} Adult, ${remainingCounts.childCount} Child, ${remainingCounts.infantCount} Infant of original ${booking.adultCount} Adult, ${booking.childCount} Child, ${booking.infantCount} Infant)`,
  } : null;
  return { bookingId: booking.id, kind, serviceStartsAt: serviceStartsAt.toISOString(), currencyCode: snapshot.settlementCurrencyCode.trim(),
    retainedConsumedAmount: money(retainedConsumed), confirmedB2bEntitlement: money(entitlement), proposedCharge: money(proposed), selectedRule, counts, unitsPerUsd: snapshot.unitsPerUsd.toFixed(8),
    automaticallyFree: booking.completionStatus !== "COMPLETED" && retainedConsumed === 0n && kind === "CANCELLATION" && cancellationIsFree(serviceStartsAt, at),
    extraServiceCancellations: extras.selected, remainingExtraServiceQuantities: extras.remaining, extraServiceOptions: extras.options, needsExtraServiceSelection: extras.needsSelection,
    collectionRevision, selectedTravelerOrdinals: selected?.ordinals ?? [], bookingVersion: booking.version, partyRevision: booking.partyRevision };
}
export class BookingExceptionService {
  async history(bookingId: string, scope: string | null) {
    if (!await database.booking.findFirst({ where: { id: bookingId, ...(scope ? { partnerCompanyId: scope } : {}) }, select: { id: true } })) throw new BookingExceptionNotFoundError();
    return database.bookingExceptionCase.findMany({ where: { bookingId }, orderBy: [{ requestedAt: "desc" }, { id: "desc" }] });
  }
  async detail(bookingId: string, scope: string | null) { return (await this.history(bookingId, scope))[0] ?? null; }
  async preview(bookingId: string, scope: string | null, kind: "CANCELLATION" | "NO_SHOW", at = new Date(), counts?: TravelerCounts, selection?: TravelerSelection, extraServiceCancellations?: PassengerQuantities) {
    if (kind !== "CANCELLATION") throw new BookingExceptionConflictError("Use cancellation for non-attendance.");
    const value = await context(database, bookingId, scope);
    if (value.booking.approvalStatus !== "CONFIRMED" || (scope !== null && value.booking.completionStatus === "COMPLETED") || value.booking.exceptionStatus !== "NONE" ||
      await database.bookingExceptionCase.count({ where: { bookingId, status: "PENDING" } })) throw new BookingExceptionConflictError("Only an active confirmed booking without a pending request can be canceled.");
    return cancellationProposal(value, kind, at, counts, false, selection, true, extraServiceCancellations);
  }
  async request(bookingId: string, scope: string | null, kind: "CANCELLATION" | "NO_SHOW", actorId: string, note: string, counts?: TravelerCounts, at = new Date(), revisedExpectedFpCollection?: string | null, selection?: TravelerSelection, feeDecision?: FeeDecision, decision?: "APPLY" | "WAIVE" | "OVERRIDE", decisionReason?: string | null, expectedVersion?: number, extraServiceCancellations?: PassengerQuantities, reviewToken?: string) {
    if (kind !== "CANCELLATION") throw new BookingExceptionConflictError("Use cancellation for non-attendance.");
    if (typeof expectedVersion !== "number" && typeof selection?.expectedVersion !== "number") {
      throw new BookingExceptionConflictError("The reviewed booking version is required to finalize an action.");
    }
    const result = await database.$transaction((tx) => this.requestInTransaction(tx, bookingId, scope, kind, actorId, note, counts, at, false, revisedExpectedFpCollection, selection, feeDecision, decision, decisionReason, expectedVersion, extraServiceCancellations, false, reviewToken), { isolationLevel: "Serializable", timeout: 15000 });
    if (result.automatic && result.status !== "PENDING") await this.postAutomaticCancellation(bookingId).catch(() => undefined);
    if (result.status !== "PENDING" && result.kind === "CANCELLATION") {
      await new BookingRequirementsService().processSafely(bookingId);
    }
    return result;
  }
  async requestInTransaction(tx: Tx, bookingId: string, scope: string | null, kind: "CANCELLATION" | "NO_SHOW", actorId: string | null,
    note: string, counts: TravelerCounts | undefined, at: Date, automaticAtDeparture = false, revisedExpectedFpCollection?: string | null, selection?: TravelerSelection, feeDecision?: FeeDecision, decision?: "APPLY" | "WAIVE" | "OVERRIDE", decisionReason?: string | null, expectedVersion?: number, extraServiceCancellations?: PassengerQuantities, ownerCorrection = false, reviewToken?: string) {
    const targetVersion = expectedVersion ?? selection?.expectedVersion;
    if (!automaticAtDeparture && typeof targetVersion !== "number") {
      throw new BookingExceptionConflictError("The reviewed booking version is required to finalize an action.");
    }
    await lockBookingFinance(tx, bookingId);
    const locked = await tx.booking.updateMany({ where: { id: bookingId, approvalStatus: "CONFIRMED", exceptionStatus: "NONE", financialPostedAt: null,
      ...(targetVersion !== undefined ? { version: targetVersion } : {}),
      ...(automaticAtDeparture || scope === null ? {} : { completionStatus: { not: "COMPLETED" } }), ...(scope ? { partnerCompanyId: scope } : {}) }, data: { updatedAt: at } });
    if (locked.count !== 1) {
      const existing = await tx.booking.findFirst({
        where: { id: bookingId, ...(scope ? { partnerCompanyId: scope } : {}) },
        select: { id: true, version: true },
      });
      if (!existing) throw new BookingExceptionNotFoundError();
      if (targetVersion !== undefined && existing.version !== targetVersion) {
        throw new BookingExceptionConflictError(
          `The booking has been modified (current version: ${existing.version}, reviewed: ${targetVersion}). Review the updated booking before finalizing.`
        );
      }
      throw new BookingExceptionConflictError("The booking cannot be cancelled in its current state.");
    }
    const value = await context(tx, bookingId, scope);
    if (await tx.bookingExceptionCase.count({ where: { bookingId, status: "PENDING" } })) throw new BookingExceptionConflictError("Review the pending cancellation request first.");
    if (kind !== "CANCELLATION") throw new BookingExceptionConflictError("Use cancellation for non-attendance.");
    if (!ownerCorrection && !automaticAtDeparture && (value.booking.completionStatus === "COMPLETED" || value.booking.serviceEndsAt && at >= value.booking.serviceEndsAt))
      throw new BookingExceptionConflictError("Cancellation closes when the tour ends.");
    const preview = cancellationProposal(value, kind, at, counts, automaticAtDeparture, selection, true, extraServiceCancellations);
    await verifyCancellationReview(reviewToken, tx, bookingId, scope, { mode: "REQUEST", expectedVersion: value.booking.version, fee: feeDecision ?? (decision === "WAIVE" ? { mode: "FREE" } : { mode: "POLICY" }), selection, extraServiceCancellations }, at);
    if (preview.needsExtraServiceSelection) throw new BookingExceptionConflictError("Choose which extra-service quantities to cancel before confirming.");
    if (scope !== null && !preview.automaticallyFree && (note.trim().length < 10 || note.length > 1000)) throw new BookingExceptionConflictError("Explain the late cancellation request.");
    if (scope === null && feeDecision && feeDecision.mode !== "POLICY" && (decisionReason?.trim()?.length ?? note.trim().length) < 10) throw new BookingExceptionConflictError("An override or fee waiver requires a reason of at least 10 characters.");
    let collectionRevision: { previous: string | null; suggested: string; finalConfirmed: string; currency: string } | null = null;
    if (preview.collectionRevision) {
      if (revisedExpectedFpCollection !== undefined && revisedExpectedFpCollection !== null) {
        if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(revisedExpectedFpCollection.trim())) {
          throw new BookingExceptionConflictError("Enter a valid nonnegative revised collection amount.");
        }
      }
      const finalConfirmed = revisedExpectedFpCollection !== undefined && revisedExpectedFpCollection !== null
        ? Number(revisedExpectedFpCollection.trim()).toFixed(2)
        : preview.collectionRevision.suggestedRevisedAmount;
      collectionRevision = {
        previous: preview.collectionRevision.previousExpectedFpCollection,
        suggested: preview.collectionRevision.suggestedRevisedAmount,
        finalConfirmed,
        currency: preview.collectionRevision.currency,
      };
    }
    const automatic = preview.automaticallyFree || automaticAtDeparture;
    const request = await tx.bookingExceptionCase.create({ data: { bookingId, kind, requestNote: note.trim() || (scope === null ? "Direct cancellation by Platform Admin." : "Free cancellation at least 24 hours before the tour time slot."),
      proposedAmount: preview.proposedCharge, currencyCode: preview.currencyCode, policySnapshot: { ...preview, restoration: JSON.parse(JSON.stringify(cancellationRestorationSnapshot(value.booking, preview.selectedTravelerOrdinals, value.snapshot.details))), collectionRevision, beforeCounts: { adultCount: value.booking.adultCount, childCount: value.booking.childCount, infantCount: value.booking.infantCount } },
      affectedAdultCount: preview.counts.adultCount, affectedChildCount: preview.counts.childCount, affectedInfantCount: preview.counts.infantCount,
      affectedEntitlementAmount: preview.confirmedB2bEntitlement, requestedById: actorId, automatic, requestedAt: at } });
    if (scope === null && (kind === "CANCELLATION" || decision)) {
      const effectiveFeeDecision = feeDecision ?? (decision === "WAIVE" ? { mode: "FREE" as const } : { mode: "POLICY" as const });
      const effectiveDecision = decision ?? (effectiveFeeDecision.mode === "FREE" ? "WAIVE" : effectiveFeeDecision.mode === "POLICY" ? "APPLY" : "OVERRIDE");
      const effectiveReason = decisionReason?.trim() || note.trim() || "Direct cancellation by Platform Admin.";
      return this.finalize(tx, value, request, actorId, effectiveDecision, effectiveReason, effectiveFeeDecision, at);
    }
    if (automatic) return this.finalize(tx, value, request, null, "APPLY", automaticAtDeparture ? note : "Automatically free: cancellation at least 24 hours before the tour time slot.", null, at);
    await notifyBookingEvent(tx, value.booking, request.id, "Cancellation request awaiting admin approval", "BOTH",
      `Partner requested cancellation for ${value.booking.officialReference ?? "booking"}. Review refund and policy fees.`, false, "BOOKING", {
        platform: `/approvals?tab=CANCELLATIONS&bookingId=${value.booking.id}`,
        partner: `/partner/bookings?bookingId=${value.booking.id}&action=cancellation`,
      });
    return request;
  }
  async decide(bookingId: string, actorId: string, decision: "APPLY" | "WAIVE" | "OVERRIDE" | "REJECT", reason: string | null,
    overrideAmount: string | null, feeDecision: FeeDecision | undefined, reviewed: { caseId: string; expectedVersion: number; reviewToken?: string | undefined }) {
    if (!reviewed?.caseId || !Number.isInteger(reviewed.expectedVersion) || reviewed.expectedVersion < 0) {
      throw new BookingExceptionConflictError("A specific case ID and expected version are required to decide an exception.");
    }
    const { expectedVersion, caseId } = reviewed;
    if ((decision !== "APPLY" || feeDecision && feeDecision.mode !== "POLICY") && (!reason || reason.trim().length < 10 || reason.length > 1000))
      throw new BookingExceptionConflictError("An override, waiver or rejection needs a clear reason.");
    const updated = await database.$transaction(async (tx) => {
      await lockBookingFinance(tx, bookingId);
      const locked = await tx.booking.updateMany({
        where: {
          id: bookingId,
          approvalStatus: "CONFIRMED",
          financialPostedAt: null,
          exceptionStatus: { in: ["NONE", "CANCELLED"] },
          version: expectedVersion,
        },
        data: { updatedAt: new Date() },
      });
      if (!locked.count) throw new BookingExceptionConflictError("This booking cannot receive a cancellation decision, or its version has changed.");
      const value = await context(tx, bookingId, null);
      const request = await tx.bookingExceptionCase.findFirst({
        where: { id: caseId, bookingId, status: "PENDING" },
        orderBy: { requestedAt: "desc" },
      });
      if (!request) throw new BookingExceptionConflictError("This cancellation request changed or is no longer pending. Review the latest request.");
      if (request.automatic && decision === "REJECT") throw new BookingExceptionConflictError("The service is already operationally cancelled. Choose a fee or waive it instead of rejecting the cancellation.");
      const option = feeDecision ?? (decision === "WAIVE" ? { mode: "FREE" as const } : decision === "OVERRIDE" ? { mode: "CUSTOM" as const, value: overrideAmount ?? "" } : { mode: "POLICY" as const });
      if (decision !== "REJECT") await verifyCancellationReview(reviewed.reviewToken, tx, bookingId, null,
        { mode: "DECIDE", caseId, expectedVersion, fee: option }, new Date());
      return this.finalize(tx, value, request, actorId, decision, reason, option, new Date());
    }, { isolationLevel: "Serializable", timeout: 15000 });
    if (updated.automatic && decision !== "REJECT") {
      try {
        await this.postAutomaticCancellation(bookingId);
      } catch {
        // Deferred posting handles financial review creation
      }
    }
    if (decision !== "REJECT" && updated.kind === "CANCELLATION") {
      await new BookingRequirementsService().processSafely(bookingId);
    }
    return updated;
  }
  async withdraw(bookingId: string, scope: string | null, actorId: string, reason?: string, reviewed?: { caseId: string; expectedVersion: number }) {
    const at = new Date();
    const updated = await database.$transaction(async (tx) => {
      await lockBookingFinance(tx, bookingId);
      const locked = await tx.booking.updateMany({ where: { id: bookingId,
        ...(scope ? { partnerCompanyId: scope } : {}), approvalStatus: "CONFIRMED", exceptionStatus: "NONE" }, data: { updatedAt: at } });
      if (!locked.count) throw new BookingExceptionConflictError("Only a pending cancellation on an active confirmed booking can be withdrawn. Approved cancellations are closed.");
      const booking = await tx.booking.findFirst({
        where: { id: bookingId, ...(scope ? { partnerCompanyId: scope } : {}) },
        select: { id: true, partnerCompanyId: true, officialReference: true, approvalStatus: true, exceptionStatus: true },
      });
      if (!booking) throw new BookingExceptionNotFoundError();
      const request = await tx.bookingExceptionCase.findFirst({
        where: { bookingId, status: "PENDING" },
        orderBy: { requestedAt: "desc" },
      });
      if (!request) throw new BookingExceptionConflictError("There is no pending cancellation request to withdraw.");
      const current = await tx.booking.findUniqueOrThrow({ where: { id: bookingId }, select: { version: true } });
      if (!reviewed || reviewed.caseId !== request.id || reviewed.expectedVersion !== current.version)
        throw new BookingExceptionConflictError("This cancellation request changed. Reload and review the current request before withdrawing it.");
      if (request.automatic) throw new BookingExceptionConflictError("An automatic tour time slot cancellation cannot be withdrawn.");

      const updatedCase = await tx.bookingExceptionCase.update({
        where: { id: request.id },
        data: {
          status: "REJECTED",
          finalAmount: null,
          decisionReason: reason?.trim() || (scope ? "Withdrawn by partner agency." : "Withdrawn by platform operator."),
          decidedById: actorId,
          decidedAt: at,
          decisionDetails: {
            withdrawn: true,
            withdrawnByPartner: Boolean(scope),
            reason: reason?.trim() || (scope ? "Withdrawn by partner agency." : "Withdrawn by platform operator."),
          },
        },
      });

      await tx.administrativeAuditEvent.create({
        data: {
          actorId,
          partnerCompanyId: booking.partnerCompanyId,
          category: "BOOKING",
          entityType: "BOOKING",
          entityId: booking.id,
          action: "CANCELLATION_REQUEST_WITHDRAWN",
          detail: JSON.stringify({
            caseId: request.id,
            officialReference: booking.officialReference,
            reason: reason?.trim() || (scope ? "Withdrawn by partner agency." : "Withdrawn by platform operator."),
          }),
        },
      });

      await notifyBookingEvent(tx, booking, request.id, "Cancellation request withdrawn", scope ? "ADMIN" : "PARTNER",
        `Cancellation request for ${booking.officialReference ?? "booking"} was withdrawn.`, false, "BOOKING", {
          platform: `/approvals?tab=CANCELLATIONS&bookingId=${booking.id}`,
          partner: `/partner/bookings?bookingId=${booking.id}&action=cancellation`,
        });

      return updatedCase;
    }, { isolationLevel: "Serializable", timeout: 15000 });
    return updated;
  }
  // Operational automatic cancellation commits first. A closed accounting period or
  // unresolved historical FX must never leave guests booked after departure.
  async postAutomaticCancellation(bookingId: string) {
    try { return await database.$transaction(async (tx) => {
      await lockBookingFinance(tx, bookingId);
      const lock = await tx.booking.updateMany({ where: { id: bookingId, financialPostedAt: null, exceptionStatus: "CANCELLED" }, data: { updatedAt: new Date() } });
      if (!lock.count) {
        const existing = await tx.booking.findUnique({ where: { id: bookingId }, select: { exceptionStatus: true, financialPostedAt: true } });
        if (!existing) throw new BookingExceptionNotFoundError();
        if (existing.exceptionStatus === "CANCELLED" && existing.financialPostedAt) return;
        throw new BookingExceptionConflictError("Only an automatically cancelled booking can retry cancellation finance.");
      }
      const { booking, snapshot } = await context(tx, bookingId, null);
      const request = await tx.bookingExceptionCase.findFirst({ where: { bookingId, automatic: true, kind: "CANCELLATION", status: { in: ["APPLIED", "WAIVED", "OVERRIDDEN"] } }, orderBy: { requestedAt: "desc" } });
      if (!request?.finalAmount) throw new BookingExceptionConflictError("The automatic cancellation decision is missing.");
      const charge = minor(request.finalAmount), currency = request.currencyCode.trim(), customerCurrency = booking.customerCurrencyCode?.trim() ?? currency;
      const records = await tx.bookingCustomerCollection.findMany({ where: { bookingId }, include: collectionFxInclude });
      const totals = { PARTNER: 0n, FOURTH_PIRAMIDA: 0n };
      for (const record of records) {
        if (record.currencyCode.trim() !== customerCurrency) throw new BookingExceptionConflictError("Resolve the actual collection currency before posting cancellation.");
        totals[record.collector] += minor(record.signedAmount);
      }
      const targetCurrency = snapshot.settlementCurrencyCode.trim();
      const freezeActorId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(request.decidedById ?? "")
        ? request.decidedById!
        : (booking.updatedByUserId ?? booking.createdByUserId);
      for (const record of records) {
        if (!record.conversion && record.currencyCode.trim() !== targetCurrency && !record.reversedBy && record.kind !== "REVERSAL") {
          try {
            await new LiveFxService().freezeCollection(tx, record, freezeActorId, new Date(), targetCurrency);
          } catch {
            // If live FX is unavailable, converted.missingConversionIds will report it
          }
        }
      }
      const activeRecords = await tx.bookingCustomerCollection.findMany({ where: { bookingId }, include: collectionFxInclude });
      const converted = settlementCollections(activeRecords, customerCurrency, targetCurrency);
      if (converted.missingConversionIds.length || totals.PARTNER < 0n || totals.FOURTH_PIRAMIDA < 0n || booking.customerSellingAmount !== null && totals.PARTNER + totals.FOURTH_PIRAMIDA > minor(booking.customerSellingAmount))
        throw new BookingExceptionConflictError("Resolve actual collection corrections and FX conversions before posting cancellation.");
      const common = { partnerCompanyId: booking.partnerCompanyId, currencyCode: currency, sourceEntityType: "BOOKING_EXCEPTION_CASE", sourceEntityId: request.id,
        bookingId, postedAt: request.decidedAt ?? new Date(), origin: "SYSTEM" as const, createdByUserId: null };
      if (charge) await postLedgerEntry(tx, { data: { ...common, signedAmount: money(charge), type: "CANCELLATION_CHARGE", memo: (request.decisionReason ?? "Automatic cancellation").slice(0, 500), idempotencyKey: `exception:${request.id}:charge` } });
      const applied = converted.fpSettlementMinor < charge ? converted.fpSettlementMinor : charge;
      if (applied) await postLedgerEntry(tx, { data: { ...common, signedAmount: money(-applied), type: "FP_COLLECTION_APPLIED_TO_EXCEPTION", memo: "FP collection applied to cancellation", idempotencyKey: `exception:${request.id}:fp-applied` } });
      const excess = converted.fpSettlementMinor - applied;
      if (excess) await postLedgerEntry(tx, { data: { ...common, signedAmount: money(-excess), type: "PARTNER_CREDIT", memo: "Excess FP collection credited to Partner", idempotencyKey: `exception:${request.id}:partner-credit` } });
      await tx.booking.update({ where: { id: bookingId }, data: { financialPostedAt: request.decidedAt ?? new Date() } });
      await reconcileWalletBooking(tx, bookingId, request.decidedById ?? booking.updatedByUserId);
      await tx.bookingFinancialReview.updateMany({ where: { bookingId, status: "PENDING", reasonCodes: { has: "AUTOMATIC_CANCELLATION_FINANCE_PENDING" } },
        data: { status: "RESOLVED", resolvedAt: new Date(), note: "Automatic cancellation financial posting completed after validation." } });
    }, { isolationLevel: "Serializable", timeout: 15000 }); }
    catch (error) {
      await database.$transaction(async (tx) => {
      await lockBookingFinance(tx, bookingId);
        const booking = await tx.booking.findUnique({ where: { id: bookingId } });
        if (!booking || booking.financialPostedAt || booking.exceptionStatus !== "CANCELLED") return;
        const old = await tx.bookingFinancialReview.findUnique({ where: { bookingId } });
        const code = "AUTOMATIC_CANCELLATION_FINANCE_PENDING";
        if (old?.status === "PENDING" && old.reasonCodes.includes(code)) return;
        const reason = error instanceof BookingExceptionConflictError ? error.message : "The cancellation finance posting needs admin review of accounting periods and collection conversions.";
        await tx.bookingFinancialReview.upsert({ where: { bookingId }, create: { bookingId, reasonCodes: [code], note: reason },
          update: { status: "PENDING", reasonCodes: [...new Set([...(old?.reasonCodes ?? []), code])], note: reason, resolvedAt: null, resolvedByUserId: null } });
        const event = await tx.administrativeAuditEvent.create({ data: { category: "BOOKING", entityType: "BOOKING", entityId: bookingId,
          action: "AUTOMATIC_CANCELLATION_FINANCE_DEFERRED", detail: JSON.stringify({ reason, operativeCancellationRetained: true }) } });
        await notifyBookingEvent(tx, booking, event.id, "Cancelled booking finance needs review", "ADMIN");
      });
      throw error;
    }
  }
  async retryAutomaticPostings(limit = 100) {
    let checked = 0, failed = 0, cursor: string | undefined;
    do {
      const rows = await database.booking.findMany({ where: { exceptionStatus: "CANCELLED", financialPostedAt: null, exceptionCases: { some: { automatic: true, status: { in: ["APPLIED", "WAIVED", "OVERRIDDEN"] } } } },
        select: { id: true }, take: limit, orderBy: { id: "asc" }, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
      for (const row of rows) { checked++; try { await this.postAutomaticCancellation(row.id); } catch { failed++; } }
      cursor = rows.length === limit ? rows.at(-1)!.id : undefined;
    } while (cursor);
    return { checked, failed };
  }
  private async finalize(tx: Tx, value: Awaited<ReturnType<typeof context>>, request: Awaited<ReturnType<typeof database.bookingExceptionCase.create>>,
    actorId: string | null, decision: "APPLY" | "WAIVE" | "OVERRIDE" | "REJECT", reason: string | null, option: FeeDecision | null, at: Date) {
    const { booking, snapshot } = value;
    const modernCase = request.affectedEntitlementAmount !== null;
    const counts = modernCase ? { adultCount: request.affectedAdultCount, childCount: request.affectedChildCount, infantCount: request.affectedInfantCount } : request.kind === "NO_SHOW" && !guestCount(booking) ? { adultCount: 0, childCount: 0, infantCount: 0 } : affectedCounts(booking);
    if (guestCount(booking) || request.kind === "CANCELLATION") affectedCounts(booking, counts);
    const entitlement = modernCase ? minor(request.affectedEntitlementAmount!) : minor(snapshot.settlementAmount);
    const finalCharge = decision === "REJECT" ? 0n : decisionCharge(option ?? { mode: "POLICY" }, minor(request.proposedAmount), entitlement, cancellationRate(request,snapshot.unitsPerUsd.toFixed(8)), counts);
    const retainedConsumed = cents((request.policySnapshot as { retainedConsumedAmount?: string })?.retainedConsumedAmount ?? "0.00");
    if (decision !== "REJECT" && finalCharge < retainedConsumed) throw new BookingExceptionConflictError("Consumed extra-service charges cannot be refunded by cancellation. Use an audited finance adjustment if required.");
    const all = guestCount(counts) === guestCount(booking);
    const deferred = all && request.automatic && !actorId;
    const savedPolicy = request.policySnapshot as { selectedTravelerOrdinals?: number[]; partyRevision?: number; remainingExtraServiceQuantities?: PassengerQuantities } | null;
    if (savedPolicy?.partyRevision !== undefined && savedPolicy.partyRevision !== booking.partyRevision) throw new BookingExceptionConflictError("The traveler composition changed. Review the cancellation selection again.");
    const cancelledOrdinals = savedPolicy?.selectedTravelerOrdinals ?? Array.from({ length: guestCount(booking) }, (_, ordinal) => ordinal).filter((ordinal) => ordinal < booking.adultCount ? ordinal >= booking.adultCount - counts.adultCount : ordinal < booking.adultCount + booking.childCount ? ordinal >= booking.adultCount + booking.childCount - counts.childCount : ordinal >= guestCount(booking) - counts.infantCount);
    const ordinalMapping = travelerOrdinalMapping(guestCount(booking), cancelledOrdinals);
    if (decision !== "REJECT") {
      const currency = request.currencyCode.trim();
      const common = { partnerCompanyId: booking.partnerCompanyId, currencyCode: currency, sourceEntityType: "BOOKING_EXCEPTION_CASE", sourceEntityId: request.id,
        bookingId: booking.id, postedAt: at, origin: actorId ? "PLATFORM_ADMIN" as const : "SYSTEM" as const, createdByUserId: actorId };

      if (!deferred && finalCharge > 0n) await postLedgerEntry(tx, { data: { ...common, signedAmount: money(finalCharge),
        type: request.kind === "CANCELLATION" ? "CANCELLATION_CHARGE" : "NO_SHOW_CHARGE", memo: (reason ?? "Configured cancellation policy applied").slice(0, 500), idempotencyKey: `exception:${request.id}:charge` } });
      if (all && !deferred) {
        const customerCurrency = booking.customerCurrencyCode?.trim();
        const records = await tx.bookingCustomerCollection.findMany({ where: { bookingId: booking.id }, include: collectionFxInclude });
        const totals = { PARTNER: 0n, FOURTH_PIRAMIDA: 0n };
        for (const record of records) { if (record.currencyCode.trim() !== customerCurrency) throw new BookingExceptionConflictError("Resolve the actual collection currency before posting cancellation."); totals[record.collector] += minor(record.signedAmount); }
        const converted = settlementCollections(records, customerCurrency ?? currency, currency);
        if (converted.missingConversionIds.length || totals.PARTNER < 0n || totals.FOURTH_PIRAMIDA < 0n || booking.customerSellingAmount !== null && totals.PARTNER + totals.FOURTH_PIRAMIDA > minor(booking.customerSellingAmount))
          throw new BookingExceptionConflictError("Resolve actual collection corrections and FX conversions before posting cancellation.");
        const applied = converted.fpSettlementMinor < finalCharge ? converted.fpSettlementMinor : finalCharge;
        if (applied) await postLedgerEntry(tx, { data: { ...common, signedAmount: money(-applied), type: "FP_COLLECTION_APPLIED_TO_EXCEPTION", memo: "FP collection applied to cancellation", idempotencyKey: `exception:${request.id}:fp-applied` } });
        const excess = converted.fpSettlementMinor - applied;
        if (excess) await postLedgerEntry(tx, { data: { ...common, signedAmount: money(-excess), type: "PARTNER_CREDIT", memo: "Excess FP collection credited to Partner", idempotencyKey: `exception:${request.id}:partner-credit` } });
      }
      const reservation = await tx.capacityReservation.findUnique({ where: { bookingId: booking.id } });
      if (request.kind === "CANCELLATION" && reservation && ["HELD", "CONFIRMED"].includes(reservation.status)) {
        if (all) await capacity.transitionInTransaction(tx, booking.id, "RELEASED", actorId, "All remaining travelers canceled");
        else {
          await tx.product.update({ where: { id: reservation.productId }, data: { updatedAt: at } });
          const units = ["GUESTS", "UNLIMITED"].includes(reservation.capacityMode) ? guestCount(booking) - guestCount(counts) : reservation.units;
          await tx.capacityReservation.update({ where: { bookingId: booking.id }, data: { units } });
          await tx.capacityReservationEvent.create({ data: { bookingId: booking.id, status: reservation.status, actorId, reason: `Partial cancellation: ${counts.adultCount} adult, ${counts.childCount} child, ${counts.infantCount} infant` } });
        }
      }
      const snap = request.policySnapshot as { collectionRevision?: { previous: string | null; suggested: string; finalConfirmed: string; currency: string } } | null;
      const collectionRevision = !all && request.kind === "CANCELLATION" ? snap?.collectionRevision : null;
      const remainingExtras = savedPolicy?.remainingExtraServiceQuantities;
      const removedExtras = remainingExtras ? Object.entries(remainingExtras).filter(([id, q]) => !booking.consumedOptionChoiceIds.includes(id) && guestCount(q) === 0).map(([id]) => id) : [];
      const partialData = !all && request.kind === "CANCELLATION" ? {
        ...(remainingExtras ? { selectedOptionPassengerQuantities: Object.fromEntries(Object.entries(remainingExtras).filter(([id]) => !removedExtras.includes(id))),
          selectedOptionChoiceIds: booking.selectedOptionChoiceIds.filter(id => !removedExtras.includes(id)) } : {}), adultCount: booking.adultCount - counts.adultCount, childCount: booking.childCount - counts.childCount, infantCount: booking.infantCount - counts.infantCount,
        cancelledEntitlementAmount: { increment: money(entitlement) }, partyRevision: { increment: 1 },
        ...(collectionRevision ? { expectedFpCollectionAmount: collectionRevision.finalConfirmed } : {}) } : {};
      if (collectionRevision) {
        await tx.administrativeAuditEvent.create({
          data: {
            actorId, partnerCompanyId: booking.partnerCompanyId, category: "BOOKING", entityType: "BOOKING", entityId: booking.id,
            action: "CANCELLATION_COLLECTION_REVISED", detail: JSON.stringify({ caseId: request.id, ...collectionRevision }),
          },
        });
      }
      if (!all && request.kind === "CANCELLATION") {
        const documents = await tx.bookingDocument.findMany({ where: { bookingId: booking.id, deletedAt: null, passengerOrdinal: { not: null } }, orderBy: { passengerOrdinal: "asc" } });
        const newOrdinal = (ordinal: number) => ordinalMapping.get(ordinal) ?? null;
        const changes = [];
        for (const document of documents) {
          const ordinal = newOrdinal(document.passengerOrdinal!);
          if (ordinal !== document.passengerOrdinal) {
            await tx.bookingDocument.update({ where: { id: document.id }, data: ordinal === null ? { deletedAt: at, deletedByUserId: actorId } : { passengerOrdinal: ordinal } });
            changes.push({ documentId: document.id, beforeOrdinal: document.passengerOrdinal, afterOrdinal: ordinal });
          }
        }
        await tx.administrativeAuditEvent.create({ data: { actorId: actorId ?? request.requestedById, category: "BOOKING", entityType: "BOOKING", entityId: booking.id, action: "CANCELLATION_DOCUMENT_ORDINALS_UPDATED", detail: JSON.stringify({ caseId: request.id, selectedTravelerOrdinals: cancelledOrdinals, mapping: [...ordinalMapping].map(([beforeOrdinal, afterOrdinal]) => ({ beforeOrdinal, afterOrdinal })), changes }) } });
      }
      if (!all && booking.businessRulesVersion >= 2 && Array.isArray(booking.passengers)) {
        const travelers = booking.passengers.filter((item): item is { ordinal: number; name?: string; ageYears?: number } => Boolean(item && typeof item === "object" && "ordinal" in item))
          .flatMap((item) => {
            const ordinal = ordinalMapping.get(item.ordinal) ?? null;
            return ordinal === null ? [] : [{ ...item, ordinal }];
          });
        await tx.booking.update({ where: { id: booking.id }, data: { passengers: travelers } });
      }
      await tx.booking.update({ where: { id: booking.id }, data: { ...partialData, ...(all ? {
        exceptionStatus: request.kind === "CANCELLATION" ? "CANCELLED" : "NO_SHOW", completionStatus: "NOT_READY", financialPostedAt: deferred ? null : at,
        documentClosedAt: at, documentCleanupDueAt: computeMonthlyDocumentCleanupDueAt(at) } : {}),
        ...(actorId ? { updatedByUserId: actorId } : {}), version: { increment: 1 } } });
    }
    if (decision !== "REJECT") await invalidatePendingAmendments(tx, booking.id, actorId,
      request.kind === "NO_SHOW" ? "Pending amendment closed because the booking was marked NO_SHOW." :
        "Pending amendment closed because an accepted cancellation changed the confirmed commitment.", at);
    const overridden = decision === "OVERRIDE" || Boolean(option && !["POLICY", "FREE"].includes(option.mode));
    const status = decision === "REJECT" ? "REJECTED" : decision === "WAIVE" || option?.mode === "FREE" ? "WAIVED" : overridden ? "OVERRIDDEN" : "APPLIED";
    const updated = await tx.bookingExceptionCase.update({ where: { id: request.id }, data: { status, finalAmount: decision === "REJECT" ? null : money(finalCharge),
      decisionReason: reason?.trim() ?? null, decidedById: actorId, decidedAt: at, decisionDetails: { ...(option ?? { mode: "POLICY" }), counts, affectedEntitlement: money(entitlement), automatic: request.automatic } } });
    const audit = await tx.administrativeAuditEvent.create({ data: { id: randomUUID(), actorId, category: "BOOKING", entityType: "BOOKING", entityId: booking.id,
      action: "CANCELLATION_DECIDED", detail: JSON.stringify({ caseId: request.id, reason, status, automatic: request.automatic, counts, partial: !all, affectedEntitlement: money(entitlement), fee: money(finalCharge), calculation: option ?? { mode: "POLICY" }, policy: request.policySnapshot }) } });
    const decisionBody = decision === "REJECT"
      ? `Cancellation request for ${booking.officialReference ?? "booking"} was rejected by Admin. Reason: ${reason ?? "Request rejected."}`
      : `Cancellation decision recorded for ${booking.officialReference ?? "booking"}: ${decision}. ${reason ?? ""}`.trim();
    await notifyBookingEvent(tx, booking, audit.id, decision === "REJECT" ? "Cancellation request rejected" : request.automatic ? "Booking cancellation applied automatically" : "Cancellation decision recorded", "BOTH", decisionBody, false, "BOOKING", {
      platform: `/approvals?tab=CANCELLATIONS&bookingId=${booking.id}`,
      partner: `/partner/bookings?bookingId=${booking.id}&action=cancellation`,
    });
    // Automatic full-party cancellations post their accepted charge in the
    // follow-up transaction. Retain funding until that charge is recognized;
    // refunding now would require an artificial recovery of the same fee.
    if (decision !== "REJECT" && actorId && !deferred) await reconcileWalletBooking(tx, booking.id, actorId);
    return updated;
  }
}
