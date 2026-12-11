import type { Prisma } from "@fourth-piramida/database";
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { database } from "../../database.js";
import { env } from "../../env.js";
import { requestAccess } from "../../access-context.js";
import { type WalletTx, balance, toUsd, retryableFinancialConflict, signedCents } from "../wallet/wallet-core.js";
import { lockBookingFinance, reconcileWalletBooking, reserveWalletAmendment, closeWalletAmendment } from "../wallet/wallet-booking.js";
import { postLedgerEntry } from "../finance/ledger-posting.js";
import { collectionFxInclude, settlementCollections } from "../finance/collection-fx.service.js";
import { effectiveCommercialSnapshot, latestCommercialRevision } from "./booking-commercial-snapshot.js";
import { BookingExceptionConflictError, BookingExceptionNotFoundError, cents, money, guestCount, minor, decisionCharge, frozenPolicy, policyCharge, ruleFor, type FeeDecision } from "./booking-cancellation-policy.js";
import { restorationCase, allocateRestoration, ages, emptyCounts, object, type RestoreSelection } from "./booking-restoration-allocation.js";
import { evaluateBookingRequirements, frozenRequirements, BookingRequirementsService } from "./booking-requirements.service.js";
import { BookingCapacityService } from "./booking-capacity.service.js";
import { ProductAvailabilityService } from "../catalog/product-availability.service.js";
import { computeMonthlyDocumentCleanupDueAt } from "./booking-document-retention.js";
import { PrismaProductAvailabilityRepository } from "../catalog/prisma-product-availability.repository.js";
import { extraCancellationAllocation } from "./booking-extra-service-cancellation.js";
import { BookingExceptionService } from "./booking-exception-workflow.service.js";
import { notifyBookingEvent } from "./booking-notifications.js";
import { invalidatePendingAmendments } from "./booking-amendment-state.js";

export type CorrectionInput = { operation: "RESTORE_GUESTS" | "CHANGE_STATUS"; targetStatus: "CONFIRMED" | "COMPLETED" | "CANCELLED";
  expectedVersion: number; restorations?: RestoreSelection[] | undefined; waiverKeys?: string[] | undefined; fee?: FeeDecision | undefined };
export type CorrectionCommand = CorrectionInput & { requestId: string; reason: string; previewToken: string };
const include = { commercialSnapshot: true, commercialRevisions: latestCommercialRevision,
  amendments: { where: { status:"PENDING" }, select:{id:true} },
  restorationRequests: { where:{status:"PENDING"},select:{id:true,status:true,expiresAt:true} },
  exceptionCases: { orderBy: [{ requestedAt: "asc" as const }, { id: "asc" as const }] },
  statusCorrections: { orderBy: [{ createdAt: "asc" as const }, { id: "asc" as const }],include:{actor:{select:{name:true}}} },
  requirementWaivers: true, capacityReservation: true } satisfies Prisma.BookingInclude;
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object" && !(value instanceof Date)) return `{${Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k,v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  return JSON.stringify(value);
}
const digest = (value: unknown) => createHash("sha256").update(canonical(value)).digest("hex");
function sign(payload: string) { return createHmac("sha256", env.BETTER_AUTH_SECRET).update(payload).digest("base64url"); }
function token(hash: string) { const payload = Buffer.from(JSON.stringify({ hash, expires: Date.now() + 300000 })).toString("base64url"); return `${payload}.${sign(payload)}`; }
function verify(value: string, hash: string) {
  try { const [payload, signature] = value.split("."); if (!payload || !signature) throw new Error();
    const expected = Buffer.from(sign(payload)), actual = Buffer.from(signature);
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual) || parsed.hash !== hash || parsed.expires <= Date.now()) throw new Error();
  } catch { throw new BookingExceptionConflictError("The correction preview changed or expired. Reload and review the impact again."); }
}
function requireReason(reason: string) { if (reason.trim().length < 10 || reason.length > 1000) throw new BookingExceptionConflictError("Provide a clear reason of 10–1000 characters."); }
const restorationLinks=(bookingId:string,requestId:string)=>({platform:`/approvals?tab=RESTORATIONS&bookingId=${bookingId}&restorationRequestId=${requestId}`,partner:`/partner/bookings?restorationBookingId=${bookingId}`});
async function owner(tx: WalletTx, actorId: string) {
  if (!await tx.user.findFirst({ where: { id: actorId, role: "PLATFORM_ADMIN", suspendedAt: null }, select: { id: true } }))
    throw new BookingExceptionConflictError("Only the Platform Admin owner can correct statuses or restore guests.");
}
async function read(tx: WalletTx, id: string, scope: string | null) {
  const booking = await tx.booking.findFirst({ where: { id, ...(scope ? { partnerCompanyId: scope } : {}) }, include });
  if (!booking) throw new BookingExceptionNotFoundError();
  const snapshot = effectiveCommercialSnapshot(booking);
  if (!snapshot || booking.approvalStatus !== "CONFIRMED" || !booking.serviceStartsAt || !booking.serviceEndsAt)
    throw new BookingExceptionConflictError("Status correction requires a confirmed booking with accepted prices and frozen tour times.");
  const decided=booking.exceptionCases.filter(row=>["APPLIED","WAIVED","OVERRIDDEN"].includes(row.status));
  const closing=decided.at(-1);
  const cases = decided.map(row => restorationCase(row, booking.statusCorrections, snapshot.details,
    row.id===closing?.id&&(["CANCELLED","NO_SHOW"].includes(booking.exceptionStatus)||booking.statusCorrections.some(change=>object(change.after).allocations?.some((allocation:any)=>allocation.caseId===row.id)))&&(!guestCount({adultCount:row.affectedAdultCount,childCount:row.affectedChildCount,infantCount:row.affectedInfantCount}))?
      {counts:{adultCount:booking.adultCount,childCount:booking.childCount,infantCount:booking.infantCount},entitlement:money(minor(snapshot.settlementAmount)-minor(booking.cancelledEntitlementAmount)),
       selectedOptionChoiceIds:booking.selectedOptionChoiceIds,selectedOptionQuantities:booking.selectedOptionQuantities,selectedOptionPassengerQuantities:booking.selectedOptionPassengerQuantities,consumedOptionChoiceIds:booking.consumedOptionChoiceIds}:undefined)).filter(row => row.travelers.length > 0);
  if (["CANCELLED", "NO_SHOW"].includes(booking.exceptionStatus) && !cases.some(row => row.full) && cases.length) cases[cases.length - 1]!.full = true;
  return { booking, snapshot, cases };
}
type Context = Awaited<ReturnType<typeof read>>;
const status = (booking: Context["booking"]) => booking.exceptionStatus === "CANCELLED" || booking.exceptionStatus === "NO_SHOW" ? "CANCELLED" : booking.completionStatus === "COMPLETED" ? "COMPLETED" : "CONFIRMED";

async function prepare(tx: WalletTx, id: string, scope: string | null, input: CorrectionInput, at: Date) {
  const context = await read(tx, id, scope), { booking, snapshot, cases } = context;
  if (booking.version !== input.expectedVersion) throw new BookingExceptionConflictError("The booking changed. Reload before reviewing this correction.");
  const ended = at >= booking.serviceEndsAt!, started = at >= booking.serviceStartsAt!;
  if (input.targetStatus === "COMPLETED" && !ended || input.targetStatus === "CONFIRMED" && ended)
    throw new BookingExceptionConflictError("Completed is available only after tour end; Confirmed is available only before tour end.");
  const selections = input.restorations ?? [];
  if (new Set(selections.map(row => row.caseId)).size !== selections.length) throw new BookingExceptionConflictError("Select each cancellation once.");
  if (input.operation === "RESTORE_GUESTS" && !selections.length || input.targetStatus === "CANCELLED" && selections.length)
    throw new BookingExceptionConflictError("Choose cancelled guests for restoration or a cancellation status correction.");
  if (input.operation === "CHANGE_STATUS" && status(booking) === input.targetStatus && !selections.length)
    throw new BookingExceptionConflictError("This action does not change the booking.");
  if (status(booking) === "CANCELLED" && input.targetStatus !== "CANCELLED" && !selections.length)
    throw new BookingExceptionConflictError("Select the cancelled guests being restored.");
  const calculated = selections.map(selection => { const found = cases.find(row => row.id === selection.caseId); if (!found) throw new BookingExceptionConflictError("The cancellation selection changed. Reload the cancelled guests."); return allocateRestoration(found, selection); });
  const allocations = calculated.map(row => row.allocation), restoredCounts = emptyCounts();
  allocations.forEach(row => ages.forEach(age => restoredCounts[age] += row.counts[age]));
  const closed = status(booking) === "CANCELLED", currentCounts = closed ? emptyCounts() : { adultCount: booking.adultCount, childCount: booking.childCount, infantCount: booking.infantCount };
  const afterCounts = { ...currentCounts }; ages.forEach(age => afterCounts[age] += restoredCounts[age]);
  if (guestCount(afterCounts) > 10000) throw new BookingExceptionConflictError("The restored guest count exceeds the booking limit.");
  const restoredEntitlement = allocations.reduce((sum, row) => sum + cents(row.entitlement), 0n);
  let baseCancelled = minor(booking.cancelledEntitlementAmount);
  if (closed && allocations.length) {
    const closing = cases.find(row => row.full && row.id === [...cases].reverse().find(row => row.full)?.id);
    if (!closing || !selections.some(row => row.caseId === closing.id)) throw new BookingExceptionConflictError("Restore guests from the closing cancellation before restoring earlier partial cancellations.");
    baseCancelled = baseCancelled >= minor(snapshot.settlementAmount)
      ? minor(snapshot.settlementAmount)
      : (baseCancelled + closing.remainingEntitlement > minor(snapshot.settlementAmount) ? minor(snapshot.settlementAmount) : baseCancelled + closing.remainingEntitlement);
  }
  const cancelledEntitlement = baseCancelled - restoredEntitlement;
  if (cancelledEntitlement < 0n || cancelledEntitlement > minor(snapshot.settlementAmount)) throw new BookingExceptionConflictError("The restored entitlement cannot be reconciled with the accepted booking.");
  const partyChanged = allocations.length > 0 && (!closed || ages.some(age => afterCounts[age] !== booking[age]));
  const nextPartyRevision = booking.partyRevision + (partyChanged ? 1 : 0);
  // New adults precede children/infants. Remap existing identities and documents by age, never by a guessed ordinal.
  const remap = (ordinal: number) => ordinal < currentCounts.adultCount ? ordinal : ordinal < currentCounts.adultCount + currentCounts.childCount ? ordinal + restoredCounts.adultCount : ordinal + restoredCounts.adultCount + restoredCounts.childCount;
  const existingPassengers = !closed && Array.isArray(booking.passengers) ? booking.passengers.map(object).map(row => ({ ...row, ordinal: remap(Number(row.ordinal)) })) : [];
  const addedByAge = emptyCounts();
  const restoredOrdinals=new Map<string,number>();
  const restoredPassengers=calculated.flatMap(row => row.selected.map(traveler => {
    const offset = traveler.age === "adultCount" ? currentCounts.adultCount : traveler.age === "childCount" ? afterCounts.adultCount + currentCounts.childCount : afterCounts.adultCount + afterCounts.childCount + currentCounts.infantCount;
    const ordinal=offset+addedByAge[traveler.age]++;restoredOrdinals.set(traveler.key,ordinal);
    return { ordinal, ...(traveler.name ? { name: traveler.name } : {}), ...(typeof traveler.ageYears === "number" ? { ageYears: traveler.ageYears } : {}) };
  }));
  const passengers=closed&&!partyChanged&&Array.isArray(booking.passengers)?booking.passengers:[...existingPassengers,...restoredPassengers];
  const closedOrdinals=new Map<number,number>();
  const closingCase=closed?[...cases].reverse().find(row=>row.full):null;
  for(const row of calculated)if(row.allocation.caseId===closingCase?.id)for(const traveler of row.selected)closedOrdinals.set(traveler.ordinal,restoredOrdinals.get(traveler.key)!);
  const docs = await tx.bookingDocument.findMany({ where: { bookingId: id, deletedAt: null }, select: { id: true, requirementId: true, passengerOrdinal: true, reviewVersion: true,reviewStatus:true,purgeClaimedAt:true,purgedAt:true } });
  const documentMoves=partyChanged?docs.filter(row=>row.passengerOrdinal!==null).map(row=>({id:row.id,ordinal:closed?closedOrdinals.get(row.passengerOrdinal!)??null:remap(row.passengerOrdinal!)})):[];
  const existingDocRows = docs.filter(row => row.reviewStatus==="APPROVED"&&!row.purgeClaimedAt&&!row.purgedAt&&(row.passengerOrdinal===null||!closed||!partyChanged||closedOrdinals.has(row.passengerOrdinal)))
    .map(row=>({...row,passengerOrdinal:row.passengerOrdinal===null?null:closed?partyChanged?closedOrdinals.get(row.passengerOrdinal)!:row.passengerOrdinal:remap(row.passengerOrdinal)}));
  const recoveredDocs:typeof docs=[];
  if(calculated.length){
    const audit=await tx.administrativeAuditEvent.findMany({where:{entityId:id,action:"CANCELLATION_DOCUMENT_ORDINALS_UPDATED"},select:{detail:true},orderBy:{createdAt:"desc"},take:1000});
    for(const row of calculated){
      const source=booking.exceptionCases.find(item=>item.id===row.allocation.caseId)!;
      if(!source.decidedAt)continue;
      for(const event of audit){let evidence:any;try{evidence=JSON.parse(event.detail??"{}");}catch{continue;}if(evidence.caseId!==source.id||!Array.isArray(evidence.changes))continue;
        for(const change of evidence.changes){const traveler=row.selected.find(person=>person.ordinal===change.beforeOrdinal);if(!traveler||change.afterOrdinal!==null||typeof change.documentId!=="string")continue;
          const document=await tx.bookingDocument.findFirst({where:{id:change.documentId,bookingId:id,deletedAt:source.decidedAt,purgeClaimedAt:null,purgedAt:null},select:{id:true,requirementId:true,passengerOrdinal:true,reviewVersion:true,reviewStatus:true,purgeClaimedAt:true,purgedAt:true}});
          if(document){const ordinal=restoredOrdinals.get(traveler.key)!;documentMoves.push({id:document.id,ordinal});recoveredDocs.push({...document,passengerOrdinal:ordinal});}
        }
      }
    }
  }
  existingDocRows.push(...recoveredDocs.filter(row=>row.reviewStatus==="APPROVED"));
  const waivers = booking.requirementWaivers.flatMap(row => {
    if (!partyChanged) return [row];
    if (row.partyRevision !== booking.partyRevision || closed && /:\d+$/.test(row.requirementKey)) return [];
    const match = /^(document:[^:]+:)(\d+)$/.exec(row.requirementKey);
    return [{ ...row, partyRevision: nextPartyRevision, requirementKey: match ? match[1]! + remap(Number(match[2])) : row.requirementKey }];
  });
  const policy = frozenRequirements.safeParse(snapshot.details);
  if (!policy.success) throw new BookingExceptionConflictError("The frozen document requirements need Admin review.");
  const missing = input.targetStatus === "CANCELLED" ? [] : evaluateBookingRequirements({ ...booking, ...afterCounts, passengers, partyRevision: nextPartyRevision }, policy.data.requirements, existingDocRows, waivers).missing;
  if (input.waiverKeys?.some(key => !missing.some(row => row.key === key && row.kind === "DOCUMENT"))) throw new BookingExceptionConflictError("Only currently missing required documents can be explicitly waived.");
  const requiredWaivers = started ? missing.filter(row => row.kind === "DOCUMENT").map(row => row.key) : [];
  const blockers: string[] = [];
  if (booking.exceptionCases.some(row => row.status === "PENDING")) blockers.push("Resolve the pending cancellation request before correcting this booking.");
  const extraOptions = calculated.flatMap(row => row.options.map(option => ({ ...option, caseId: row.allocation.caseId })));
  if (calculated.some(row => row.needsSelection)) blockers.push("Choose the extra-service quantities to restore for the selected guests.");
  const needsWaivers = requiredWaivers.filter(key => !input.waiverKeys?.includes(key));
  if (needsWaivers.length) blockers.push("Upload or explicitly waive every missing required document before restoring a departed booking.");
  let cancellationFee = 0n, cancellationEntitlement = 0n, cancellationPolicyFee = 0n;
  if (input.targetStatus === "CANCELLED") {
    const frozen = frozenPolicy(snapshot.details), entitlement = minor(snapshot.settlementAmount) - minor(booking.cancelledEntitlementAmount);
    const allocation = extraCancellationAllocation(snapshot.details, booking, booking, entitlement, booking.consumedOptionChoiceIds, booking.selectedOptionPassengerQuantities);
    const retainedConsumed = allocation?.retainedConsumed ?? 0n;
    const serviceStartsAt = booking.serviceStartsAt ? new Date(booking.serviceStartsAt) : new Date(frozen.serviceStartsAt);
    const proposed = policyCharge(ruleFor("CANCELLATION", frozen.rules, serviceStartsAt, at, false, true), entitlement-retainedConsumed, snapshot.unitsPerUsd.toFixed(8), booking)+retainedConsumed;
    cancellationEntitlement = entitlement; cancellationPolicyFee = proposed;
    cancellationFee = decisionCharge(input.fee ?? { mode: "POLICY" }, proposed, entitlement, snapshot.unitsPerUsd.toFixed(8), booking);
    if (cancellationFee < retainedConsumed) blockers.push("Consumed extra-service charges must remain covered by the cancellation fee.");
  }
  let capacity: { required: number; remaining: number | null } | null = null;
  if (allocations.length && !ended && booking.productId && booking.serviceDate) {
    try {
      const serviceDateStr = booking.serviceDate.toISOString().slice(0, 10);
      const isPastOrToday = at.toISOString().slice(0, 10) >= serviceDateStr;
      const startsOnServiceDate = Boolean(booking.serviceStartsAt && booking.serviceStartsAt.toISOString().slice(0, 10) === serviceDateStr);
      const previewInstant = (started || isPastOrToday) && startsOnServiceDate
        ? new Date(booking.serviceStartsAt!.getTime() - 1000)
        : isPastOrToday
        ? new Date(`${serviceDateStr}T00:00:00.000Z`)
        : at;
      const window = await new ProductAvailabilityService(new PrismaProductAvailabilityRepository(tx)).preview(booking.productId, serviceDateStr, previewInstant, true);
      const limit = booking.departureLocalTime ? window.departures.find(row => row.localTime === booking.departureLocalTime)?.capacityLimit ?? window.capacityLimit : window.capacityLimit;
      const units = window.capacityMode === "GUESTS" || window.capacityMode === "UNLIMITED" ? guestCount(afterCounts) : booking.requestedCapacityUnits ?? 1;
      const usage = await new BookingCapacityService().usageInTransaction(tx, booking.productId, booking.serviceDate.toISOString().slice(0,10), booking.departureLocalTime, limit, window.capacityMode, booking.id);
      capacity = { required: units, remaining: usage.remaining };
      if (usage.remaining !== null && units > usage.remaining) {
        blockers.push("The restored guests do not fit the available tour capacity.");
      } else if (window.reasons.includes("STOP_SELL") || window.reasons.includes("SUSPENDED")) {
        blockers.push("The restored guests do not fit the available tour capacity.");
      }
    } catch (error) { blockers.push(error instanceof Error ? error.message : "Capacity checking failed. Retry the preview."); }
  }
  const funding = await tx.bookingWalletFunding.findUnique({ where: { bookingId: id } });
  const fundingSource = funding?.source ?? "COMMERCIAL_CREDIT";
  const wallet = fundingSource === "WALLET" ? await balance(tx, booking.partnerCompanyId) : null;
  let walletRequired = 0n;
  const collections = await tx.bookingCustomerCollection.findMany({ where: { bookingId: id }, include: collectionFxInclude });
  const converted = settlementCollections(collections, (booking.customerCurrencyCode ?? snapshot.settlementCurrencyCode).trim(), snapshot.settlementCurrencyCode.trim());
  if (converted.missingConversionIds.length || converted.fpSettlementMinor < 0n) blockers.push("Resolve actual customer collection conversions before correcting the booking.");
  const totals={PARTNER:0n,FOURTH_PIRAMIDA:0n};
  for(const row of collections){totals[row.collector]+=minor(row.signedAmount);if(row.currencyCode.trim()!==(booking.customerCurrencyCode??snapshot.settlementCurrencyCode).trim())blockers.push("Resolve the actual collection currency before correcting the booking.");}
  if (totals.PARTNER < 0n || totals.FOURTH_PIRAMIDA < 0n) {
    blockers.push("Resolve negative collection balances before correcting the booking.");
  }
  const ledger = await tx.ledgerEntry.findMany({ where: { bookingId: id }, select: { id: true, signedAmount: true, reversalOfId: true, type: true }, orderBy: { id: "asc" } });
  const caseChanges = allocations.map(row => {
    const original = booking.exceptionCases.find(item => item.id === row.caseId)!;
    const amount = cents(original.finalAmount?.toFixed(2) ?? original.proposedAmount.toFixed(2)) - cents(row.reversedFee);
    return { id: row.caseId, status: row.allRestored ? "RESTORED" : amount === 0n ? "WAIVED" : "OVERRIDDEN", finalAmount: money(amount) };
  });
  const recognizedTypes=new Set(["BOOKING_B2B_CHARGE","FP_COLLECTION_APPLIED_TO_B2B","CANCELLATION_CHARGE","NO_SHOW_CHARGE","FP_COLLECTION_APPLIED_TO_EXCEPTION","PARTNER_CREDIT"]);
  const recognizedIds=new Set(ledger.filter(row=>recognizedTypes.has(row.type)).map(row=>row.id));
  const previousBalance=ledger.filter(row=>recognizedTypes.has(row.type)||row.reversalOfId&&recognizedIds.has(row.reversalOfId)).reduce((sum,row)=>sum+signedCents(row.signedAmount.toFixed(2)),0n);
  const residualFees=booking.exceptionCases.filter(row=>["APPLIED","WAIVED","OVERRIDDEN"].includes(row.status)).reduce((sum,row)=>{
    const change=caseChanges.find(value=>value.id===row.id);return sum+(change?cents(change.finalAmount):minor(row.finalAmount??row.proposedAmount));
  },0n);
  const resultingCharge=(input.targetStatus==="CANCELLED"?cancellationFee:minor(snapshot.settlementAmount)-cancelledEntitlement)+residualFees;
  const projectedBalance=resultingCharge-converted.fpSettlementMinor;
  if(funding?.source === "WALLET" && allocations.length){const net=minor(funding.capturedUsd)-minor(funding.refundedUsd),target=toUsd(resultingCharge,snapshot.unitsPerUsd.toFixed(8));walletRequired=target>net?target-net:0n;}
  if(wallet && wallet.available<walletRequired) blockers.push("The available wallet balance is too low to restore these guests.");
  const access=requestAccess.getStore(),canSeeWallet=!access||access.owner||access.bookingScope==="ALL"&&access.permissions.includes("wallet.view");
  const publicPreview = { bookingId: id, bookingVersion: booking.version, operation: input.operation, fromStatus: status(booking), targetStatus: input.targetStatus,
    currentCounts, restoredCounts, afterCounts, currencyCode: snapshot.settlementCurrencyCode.trim(), restoredEntitlement: money(restoredEntitlement),
    reversedCancellationFee: money(allocations.reduce((sum,row) => sum+cents(row.reversedFee),0n)), cancellationFee: money(cancellationFee),
    cancellationEntitlement: money(cancellationEntitlement), cancellationPolicyFee: money(cancellationPolicyFee),
    resultingTourAmount: input.targetStatus === "CANCELLED" ? "0.00" : money(minor(snapshot.settlementAmount)-cancelledEntitlement),
    cancelledEntitlement: money(cancelledEntitlement), allocations, extraOptions, missing, requiredWaivers, blockers, canCommit: blockers.length === 0,
    projectedBalance:money(projectedBalance),balanceAdjustment:money(projectedBalance-previousBalance),settlementReviewRequired:input.targetStatus==="COMPLETED",
    supersededAmendments:booking.amendments.length,pendingRestorationRequests:booking.restorationRequests.length,
    wallet: wallet ? { requiredUsd: money(walletRequired), availableUsd: canSeeWallet?money(wallet.available):null } : null, fundingSource, capacity };
  const hash = digest({ scope, input, preview: publicPreview, snapshot, cases: booking.exceptionCases, ledger, collections,
    funding, wallet: wallet ? money(wallet.available) : null, docs,recoveredDocs, waivers: booking.requirementWaivers, settlementGeneration: booking.settlementGeneration });
  return { ...context, publicPreview, hash, caseChanges, afterCounts, passengers, remap, waivers, nextPartyRevision, partyChanged, cancelledEntitlement,documentMoves };
}

async function closeRequest(tx: WalletTx, request: { id: string; bookingId: string; version: number }, next: string, actorId: string | null, reason: string, at: Date, correctionId?: string) {
  const updated = await tx.bookingRestorationRequest.updateMany({ where: { id: request.id, version: request.version, status: "PENDING" }, data: {
    status: next, decidedAt: at, decidedById: actorId, decisionReason: reason, version: { increment: 1 }, ...(correctionId ? { correctionId } : {}) } });
  if (updated.count !== 1) throw new BookingExceptionConflictError("This restoration request was already decided. Reload it.");
  const event = await tx.bookingRestorationRequestEvent.create({ data: { restorationRequestId: request.id, bookingId: request.bookingId, actorId, status: next, reason } });
  const booking = await tx.booking.findUniqueOrThrow({ where: { id: request.bookingId } });
  await notifyBookingEvent(tx, booking, event.id, `Booking restoration ${next.toLowerCase()}`, "BOTH", reason,false,"BOOKING",restorationLinks(booking.id,request.id));
}

export class BookingStatusCorrectionService {
  async context(id: string, scope: string | null, actorId: string, at = new Date()) {
    await this.expire(at, id);
    const { booking, snapshot, cases } = await read(database, id, scope);
    const actor = await database.user.findUnique({ where: { id: actorId }, select: { role: true } });
    const isOwner = scope === null && actor?.role === "PLATFORM_ADMIN";
    const requests = await database.bookingRestorationRequest.findMany({ where: { bookingId: id }, include: { events: { orderBy: { createdAt: "asc" } } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
    const current = status(booking);
    const candidateTargets = at >= booking.serviceEndsAt! ? ["COMPLETED", "CANCELLED"] : ["CONFIRMED", "CANCELLED"];
    const allowedStatusTargets = isOwner ? candidateTargets.filter((target) => target !== current) : [];
    return { bookingId: id, officialReference: booking.officialReference, serviceDate: booking.serviceDate, bookingVersion: booking.version, currentStatus: current, serviceStartsAt: booking.serviceStartsAt, serviceEndsAt: booking.serviceEndsAt,
      canCorrectStatus: isOwner, allowedStatusTargets,
      canRequestRestoration: Boolean(scope && cases.length && at < booking.serviceStartsAt! && !requests.some(row => row.status === "PENDING") && !booking.exceptionCases.some(row => row.status === "PENDING")),
      restorationRequestClosesAt: booking.serviceStartsAt, currencyCode: snapshot.settlementCurrencyCode.trim(),
      cases: cases.map(row => ({ id: row.id, status: row.status, travelers: row.travelers, extras: row.extras,
        remainingEntitlement: money(row.remainingEntitlement), remainingFee: money(row.remainingFee), full: row.full })),
      requests:requests.map(row=>({id:row.id,status:row.status,version:row.version,reason:row.reason,selection:row.selection,expiresAt:row.expiresAt,createdAt:row.createdAt,decisionReason:row.decisionReason,
        events:row.events.map(event=>({id:event.id,status:event.status,reason:event.reason,createdAt:event.createdAt}))})),
      corrections: booking.statusCorrections.map(row=>({id:row.id,operation:row.operation,targetStatus:row.targetStatus,reason:row.reason,createdAt:row.createdAt,actor:row.actor,
        before:{status:object(row.before).status,counts:object(row.before).counts},after:{afterCounts:object(row.after).afterCounts,restoredEntitlement:object(row.after).restoredEntitlement,reversedCancellationFee:object(row.after).reversedCancellationFee}})) };
  }
  async preview(id: string, scope: string | null, actorId: string, input: CorrectionInput, at = new Date()) {
    if (scope === null) await owner(database, actorId);
    else if (input.operation !== "RESTORE_GUESTS" || input.targetStatus !== "CONFIRMED" || input.waiverKeys?.length || input.fee)
      throw new BookingExceptionConflictError("Partners may only request guest restoration before the tour time slot.");
    await this.expire(at,id);
    const value = await database.$transaction(tx => prepare(tx, id, scope, input, at), { isolationLevel: "RepeatableRead" });
    if (scope && at >= value.booking.serviceStartsAt!) throw new BookingExceptionConflictError("Restoration requests close when the tour time slot starts.");
    return { ...value.publicPreview, previewToken: token(value.hash) };
  }
  async correct(id: string, actorId: string, input: CorrectionCommand, at = new Date(), approvedRequestId?: string, legacyRevision?: { caseId: string; requestHash: string }) {
    requireReason(input.reason);
    await owner(database,actorId);
    await this.expire(at,id);
    const startedAt=Date.now();
    const requestHash = digest({ id, actorId, ...input, previewToken: undefined });
    return database.$transaction(async tx => {
      await owner(tx, actorId); await lockBookingFinance(tx, id);
      at=new Date(at.getTime()+Date.now()-startedAt);
      const prior = await tx.bookingStatusCorrection.findUnique({ where: { requestId: input.requestId } });
      if (prior) { if (prior.bookingId !== id || prior.requestHash !== requestHash) throw new BookingExceptionConflictError("This request ID belongs to another correction."); return prior; }
      const locked = await tx.booking.updateMany({ where: { id, version: input.expectedVersion }, data: { updatedAt: at } });
      if (!locked.count) throw new BookingExceptionConflictError("The booking changed. Reload before correcting it.");
      const { requestId: _requestId, reason: _reason, previewToken: _token, ...fields } = input;
      const value = await prepare(tx, id, null, fields, at), { booking, snapshot, publicPreview: preview } = value;
      verify(input.previewToken, value.hash);
      if (!preview.canCommit) throw new BookingExceptionConflictError(preview.blockers.join(" "));
      const pendingRequests = await tx.bookingRestorationRequest.findMany({ where: { bookingId: id, status: "PENDING" } });
      const approving = approvedRequestId ? pendingRequests.find(row => row.id === approvedRequestId) : null;
      if (approvedRequestId && (!approving || at >= approving.expiresAt || digest(object(approving.selection).restorations) !== digest(input.restorations)))
        throw new BookingExceptionConflictError("The restoration request expired or its selection changed.");
      const correctionId = randomUUID();
      const result = await tx.bookingStatusCorrection.create({ data: { id: correctionId, requestId: input.requestId, requestHash, bookingId: id, actorId,
        operation: input.operation, targetStatus: input.targetStatus, reason: input.reason.trim(), before: JSON.parse(JSON.stringify({ bookingVersion: booking.version,
          status: status(booking), counts: { adultCount: booking.adultCount, childCount: booking.childCount, infantCount: booking.infantCount },
          financialPostedAt: booking.financialPostedAt, operationalCompletedAt: booking.operationalCompletedAt, settlementGeneration: booking.settlementGeneration,
          cases: booking.exceptionCases.map(row => ({ id: row.id, status: row.status, finalAmount: row.finalAmount?.toFixed(2) ?? null })) })),
        after: JSON.parse(JSON.stringify({ ...preview, caseChanges: value.caseChanges, waiverKeys: input.waiverKeys ?? [] })) } });
      for (const request of pendingRequests) await closeRequest(tx, request, request.id === approvedRequestId ? "APPROVED" : "SUPERSEDED", actorId, input.reason.trim(), at, correctionId);
      // Reverse active recognized booking/case allocations, then rebuild the cancellation residual and preserve all cash receipts.
      const entries = await tx.ledgerEntry.findMany({ where: { bookingId: id, OR: [
        { sourceEntityType: "BOOKING", type: { in: ["BOOKING_B2B_CHARGE", "FP_COLLECTION_APPLIED_TO_B2B", "PARTNER_CREDIT"] } },
        { sourceEntityType: "BOOKING_EXCEPTION_CASE", type: { in: ["CANCELLATION_CHARGE", "NO_SHOW_CHARGE", "FP_COLLECTION_APPLIED_TO_EXCEPTION", "PARTNER_CREDIT"] } },
        { sourceEntityType: "BOOKING_STATUS_CORRECTION", type: { in: ["CANCELLATION_CHARGE", "FP_COLLECTION_APPLIED_TO_EXCEPTION", "PARTNER_CREDIT"] } },
      ] } });
      const reversed = new Set((await tx.ledgerEntry.findMany({ where: { reversalOfId: { in: entries.map(row => row.id) } }, select: { reversalOfId: true } })).map(row => row.reversalOfId));
      const common = { bookingId: id, partnerCompanyId: booking.partnerCompanyId, currencyCode: snapshot.settlementCurrencyCode.trim(), origin: "PLATFORM_ADMIN" as const,
        createdByUserId: actorId, postedAt: at, memo: input.reason.trim().slice(0,500), sourceEntityType: "BOOKING_STATUS_CORRECTION", sourceEntityId: correctionId };
      for (const entry of entries.filter(row => !reversed.has(row.id))) await postLedgerEntry(tx, { data: { ...common, type: "REVERSAL", signedAmount: entry.signedAmount.negated().toFixed(2), reversalOfId: entry.id,
        idempotencyKey: `correction:${correctionId}:reverse:${entry.id}` } });
      for (const change of value.caseChanges) {
        const old = booking.exceptionCases.find(row => row.id === change.id)!;
        await tx.bookingExceptionCase.update({ where: { id: change.id }, data: { status: change.status as "RESTORED" | "WAIVED" | "OVERRIDDEN", finalAmount: change.finalAmount,
          decidedById: actorId, decisionReason: input.reason.trim(), decisionDetails: { ...object(old.decisionDetails), statusCorrectionId: correctionId } } });
      }
      for (const item of booking.exceptionCases.filter(row => ["APPLIED","WAIVED","OVERRIDDEN"].includes(row.status))) {
        const change = value.caseChanges.find(row => row.id === item.id), amount = change ? cents(change.finalAmount) : minor(item.finalAmount ?? item.proposedAmount);
        if (amount) await postLedgerEntry(tx, { data: { ...common, sourceEntityType: "BOOKING_EXCEPTION_CASE", sourceEntityId: item.id,
          type: item.kind === "NO_SHOW" ? "NO_SHOW_CHARGE" : "CANCELLATION_CHARGE", signedAmount: money(amount), idempotencyKey: `correction:${correctionId}:case:${item.id}` } });
      }
      // Reset only the current settlement projection; the immutable correction retains the previous posting evidence.
      await tx.booking.update({ where: { id }, data: { financialPostedAt: null, settlementGeneration: { increment: 1 }, updatedByUserId: actorId,
        ...(input.targetStatus !== "CANCELLED" ? { exceptionStatus: "NONE", completionStatus: input.targetStatus === "COMPLETED" ? "COMPLETED" : "NOT_READY",
          operationalCompletedAt: input.targetStatus === "COMPLETED" ? booking.operationalCompletedAt ?? at : null,
          ...value.afterCounts, cancelledEntitlementAmount: money(value.cancelledEntitlement),
          ...(preview.allocations.length ? { passengers: JSON.parse(JSON.stringify(value.passengers)), partyRevision: value.nextPartyRevision } : {}),
          ...(input.targetStatus === "CONFIRMED" ? { documentClosedAt: null, documentCleanupDueAt: null } : {
            documentClosedAt: booking.documentClosedAt ?? at, documentCleanupDueAt: booking.documentCleanupDueAt ?? computeMonthlyDocumentCleanupDueAt(at) }) } : { completionStatus: "NOT_READY" }) } });
      if (input.targetStatus === "CANCELLED") {
        await new BookingExceptionService().requestInTransaction(tx, id, null, "CANCELLATION", actorId, input.reason.trim(), undefined, at, false, undefined, undefined,
          input.fee ?? { mode: "POLICY" }, undefined, input.reason.trim(), booking.version, undefined, true);
      } else {
        if (preview.allocations.length) {
          const extraCounts = object(booking.selectedOptionPassengerQuantities), ids = new Set(booking.selectedOptionChoiceIds), units = object(booking.selectedOptionQuantities);
          if (status(booking) === "CANCELLED") for (const key of Object.keys(extraCounts)) if (!booking.consumedOptionChoiceIds.includes(key)) delete extraCounts[key];
          if (status(booking) === "CANCELLED") for (const key of [...ids]) if (!booking.consumedOptionChoiceIds.includes(key)) ids.delete(key);
          for (const allocation of preview.allocations) {
            for (const [choiceId, counts] of Object.entries(allocation.extraQuantities)) if (guestCount(counts)) {
              const current = object(extraCounts[choiceId]); extraCounts[choiceId] = Object.fromEntries(ages.map(age => [age, Number(current[age] ?? 0)+counts[age]])); ids.add(choiceId);
            }
            for (const choiceId of allocation.fixedServiceIds) { ids.add(choiceId); const found = value.cases.find(row => row.id === allocation.caseId)!; if (found.savedQuantities[choiceId]) units[choiceId] = found.savedQuantities[choiceId]; }
          }
          await tx.booking.update({ where: { id }, data: { selectedOptionChoiceIds: [...ids], selectedOptionPassengerQuantities: extraCounts, selectedOptionQuantities: units } });
          if (value.partyChanged) {
            // Temporarily remove affected slots inside the transaction to avoid active-document uniqueness collisions.
            await tx.bookingDocument.updateMany({where:{id:{in:value.documentMoves.map(row=>row.id)}},data:{deletedAt:at,deletedByUserId:actorId}});
            for(const doc of value.documentMoves)if(doc.ordinal!==null)await tx.bookingDocument.update({where:{id:doc.id},data:{passengerOrdinal:doc.ordinal,deletedAt:null,deletedByUserId:null}});
            for (const waiver of value.waivers) if (waiver.partyRevision === value.nextPartyRevision && !await tx.bookingRequirementWaiver.findFirst({ where: { bookingId: id, requirementKey: waiver.requirementKey, partyRevision: value.nextPartyRevision } }))
              await tx.bookingRequirementWaiver.create({ data: { bookingId: id, requirementKey: waiver.requirementKey, partyRevision: value.nextPartyRevision, actorId, reason: input.reason.trim() } });
          }
          if (at < booking.serviceEndsAt!) {
            if (booking.capacityReservation && ["CONFIRMED","HELD"].includes(booking.capacityReservation.status)) await new BookingCapacityService().transitionInTransaction(tx,id,"RELEASED",actorId,input.reason.slice(0,500));
            await new BookingCapacityService().reserveInTransaction(tx,id,actorId,booking.requestedCapacityUnits,true, at >= booking.serviceStartsAt! ? new Date(booking.serviceStartsAt!.getTime()-1) : at,true);
            await new BookingCapacityService().transitionInTransaction(tx,id,"CONFIRMED",actorId,input.reason.slice(0,500));
          }
        }
        for (const key of input.waiverKeys ?? []) await tx.bookingRequirementWaiver.create({ data: { bookingId:id, requirementKey:key, partyRevision:value.nextPartyRevision, actorId,reason:input.reason.trim() } });
        await tx.booking.update({where:{id},data:{version:{increment:1}}});
        await invalidatePendingAmendments(tx,id,actorId,"Superseded by an audited booking status correction.",at);
      }
      if (preview.allocations.length) {
        const amount = money(toUsd(cents(preview.resultingTourAmount),snapshot.unitsPerUsd.toFixed(8)));
        await reserveWalletAmendment(tx,id,correctionId,amount,actorId);
        await closeWalletAmendment(tx,id,correctionId,actorId,true);
      }
      if (input.targetStatus === "COMPLETED") await tx.bookingFinancialReview.upsert({ where: { bookingId:id },
        create: { bookingId:id, reasonCodes:["STATUS_CORRECTION_REQUIRES_SETTLEMENT"],note:"Operational status corrected. Review and post the current accepted tour settlement." },
        update: { status:"PENDING",reasonCodes:{set:["STATUS_CORRECTION_REQUIRES_SETTLEMENT"]},resolvedAt:null,resolvedByUserId:null,note:"Operational status corrected. Review and post the current accepted tour settlement." } });
      if (legacyRevision) {
        const original=booking.exceptionCases.find(row=>row.id===legacyRevision.caseId)!;
        const current=await tx.bookingExceptionCase.findUniqueOrThrow({where:{id:legacyRevision.caseId}});
        await tx.bookingCancellationRevision.create({data:{requestId:input.requestId,requestHash:legacyRevision.requestHash,bookingId:id,caseId:legacyRevision.caseId,actorId,action:"RESTORE",reason:input.reason.trim(),
          before:JSON.parse(JSON.stringify({cancellation:original,bookingVersion:booking.version,financialPostedAt:booking.financialPostedAt})),
          after:JSON.parse(JSON.stringify({restored:true,cancellation:current,correctionId,waiverKeys:input.waiverKeys??[]}))}});
      }
      await reconcileWalletBooking(tx,id,actorId);
      await new BookingRequirementsService().persistInTransaction(tx,id,at,false);
      await notifyBookingEvent(tx,booking,correctionId,"Booking status corrected","BOTH",input.reason.trim());
      return result;
    },{isolationLevel:"Serializable",timeout:30000}).catch((error: unknown) => {
      if (retryableFinancialConflict(error)) throw new BookingExceptionConflictError("The booking changed concurrently. Reload the correction preview.");
      throw error;
    });
  }
  async request(id: string, scope: string, actorId: string, input: CorrectionCommand, at = new Date()) {
    requireReason(input.reason);
    if (input.operation !== "RESTORE_GUESTS" || input.targetStatus !== "CONFIRMED" || input.waiverKeys?.length || input.fee) throw new BookingExceptionConflictError("Partners may only request restoration before the tour time slot.");
    await this.expire(at,id);
    const startedAt=Date.now();
    return database.$transaction(async tx => {
      await lockBookingFinance(tx,id);
      at=new Date(at.getTime()+Date.now()-startedAt);
      const requestHash=digest({id,scope,actorId,...input,previewToken:undefined});
      const prior=await tx.bookingRestorationRequest.findUnique({where:{requestId:input.requestId}});
      if(prior){if(prior.bookingId!==id||prior.requestHash!==requestHash)throw new BookingExceptionConflictError("This request ID belongs to another restoration request.");return prior;}
      const {requestId:_r,reason:_reason,previewToken:_token,...fields}=input;
      const value=await prepare(tx,id,scope,fields,at); verify(input.previewToken,value.hash);
      if(at>=value.booking.serviceStartsAt!)throw new BookingExceptionConflictError("Restoration requests close when the tour time slot starts.");
      if(!value.publicPreview.canCommit)throw new BookingExceptionConflictError(value.publicPreview.blockers.join(" "));
      if(await tx.bookingRestorationRequest.count({where:{bookingId:id,status:"PENDING"}}))throw new BookingExceptionConflictError("A restoration request is already awaiting review.");
      const created=await tx.bookingRestorationRequest.create({data:{bookingId:id,partnerCompanyId:scope,requestedById:actorId,requestId:input.requestId,requestHash,selection:{restorations:JSON.parse(JSON.stringify(input.restorations))},reason:input.reason.trim(),expiresAt:value.booking.serviceStartsAt!}});
      await tx.bookingRestorationRequestEvent.create({data:{bookingId:id,restorationRequestId:created.id,actorId,status:"PENDING",reason:input.reason.trim()}});
      await notifyBookingEvent(tx,value.booking,created.id,"Booking restoration awaiting approval","BOTH",input.reason.trim(),false,"BOOKING",restorationLinks(id,created.id));
      return created;
    },{isolationLevel:"Serializable"});
  }
  async decide(id:string,requestId:string,actorId:string,decision:"APPROVE"|"REJECT",version:number,reason:string,command?:CorrectionCommand,at=new Date()){
    requireReason(reason); await this.expire(at,id); await owner(database,actorId);
    const request=await database.bookingRestorationRequest.findFirst({where:{id:requestId,bookingId:id,status:"PENDING",version}});
    if(!request||at>=request.expiresAt)throw new BookingExceptionConflictError("The restoration request expired or was already decided.");
    if(decision==="APPROVE"){
      if(!command||command.targetStatus!=="CONFIRMED"||command.operation!=="RESTORE_GUESTS")throw new BookingExceptionConflictError("Review the current restoration impact before approval.");
      return this.correct(id,actorId,{...command,reason},at,requestId);
    }
    const startedAt=Date.now();
    return database.$transaction(async tx=>{
      await owner(tx,actorId);await lockBookingFinance(tx,id);
      at=new Date(at.getTime()+Date.now()-startedAt);
      const current=await tx.bookingRestorationRequest.findFirst({where:{id:requestId,bookingId:id,status:"PENDING",version}});
      if(!current||at>=current.expiresAt)throw new BookingExceptionConflictError("The restoration request expired or was already decided.");
      await closeRequest(tx,current,"REJECTED",actorId,reason.trim(),at);return {id:requestId,status:"REJECTED"};
    },{isolationLevel:"Serializable"});
  }
  async withdraw(id:string,requestId:string,scope:string,actorId:string,version:number,at=new Date()){
    await this.expire(at,id);
    const startedAt=Date.now();
    return database.$transaction(async tx=>{await lockBookingFinance(tx,id);await read(tx,id,scope);
      at=new Date(at.getTime()+Date.now()-startedAt);
      const request=await tx.bookingRestorationRequest.findFirst({where:{id:requestId,bookingId:id,partnerCompanyId:scope,status:"PENDING",version}});
      if(!request||at>=request.expiresAt)throw new BookingExceptionConflictError("The restoration request expired or was already decided.");
      await closeRequest(tx,request,"WITHDRAWN",actorId,"Partner withdrew the restoration request.",at);return {id:requestId,status:"WITHDRAWN"};},{isolationLevel:"Serializable"});
  }
  async expire(at=new Date(),bookingId?:string){
    const due=await database.bookingRestorationRequest.findMany({where:{status:"PENDING",expiresAt:{lte:at},...(bookingId?{bookingId}:{})},take:200,orderBy:{expiresAt:"asc"}});
    let expired=0;
    for(const request of due)await database.$transaction(async tx=>{await lockBookingFinance(tx,request.bookingId);const current=await tx.bookingRestorationRequest.findFirst({where:{id:request.id,status:"PENDING",expiresAt:{lte:at}}});if(!current)return;await closeRequest(tx,current,"EXPIRED",null,"Restoration request expired when the tour time slot started.",at);expired++;});
    return {expired};
  }
  async queue(cursor: string | null, at = new Date(), filters: {
    partnerCompanyId?: string | undefined; requestId?: string | undefined; search?: string | undefined;
  } = {}) {
    await this.expire(at);
    const search = filters.search ? { contains: filters.search, mode: "insensitive" as const } : undefined;
    const where: Prisma.BookingRestorationRequestWhereInput = {
      status: "PENDING", expiresAt: { gt: at },
      ...(filters.partnerCompanyId ? { partnerCompanyId: filters.partnerCompanyId } : {}),
      ...(filters.requestId ? { id: filters.requestId } : {}),
      ...(search ? { OR: [
        { reason: search },
        { booking: { officialReference: search } },
        { booking: { leadGuestName: search } },
        { booking: { product: { name: search } } },
        { booking: { partnerCompany: { OR: [{ displayName: search }, { legalName: search }] } } },
      ] } : {}),
    };
    const [rows, totalCount] = await Promise.all([
      database.bookingRestorationRequest.findMany({
        where,
        include: {
          booking: {
            select: {
              id: true,
              officialReference: true,
              leadGuestName: true,
              partnerCompanyId: true,
              product: { select: { name: true } },
              partnerCompany: { select: { id: true, legalName: true, displayName: true } },
              serviceDate: true,
              departureLocalTime: true,
            },
          },
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: 26,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      }),
      database.bookingRestorationRequest.count({ where }),
    ]);
    return {
      items: rows.slice(0, 25),
      nextCursor: rows.length > 25 ? rows[24]!.id : null,
      totalCount,
    };
  }
}
