import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { database } from "../../database.js";
import { env } from "../../env.js";
import type { WalletTx } from "../wallet/wallet-core.js";
import { effectiveCommercialSnapshot, latestCommercialRevision } from "./booking-commercial-snapshot.js";
import { cancellationProposal } from "./booking-exception-workflow.service.js";
import { restorationCase, emptyCounts } from "./booking-restoration-allocation.js";
import { BookingExceptionConflictError, BookingExceptionNotFoundError, cents, decisionCharge, guestCount, minor, money, type FeeDecision } from "./booking-cancellation-policy.js";
import type { TravelerSelection } from "./booking-traveler-selection.js";
import type { PassengerQuantities } from "./booking-extra-services.js";

export type CancellationReviewInput = { mode: "REQUEST" | "DECIDE" | "REVISE"; expectedVersion: number; caseId?: string | undefined;
  fee: FeeDecision; selection?: TravelerSelection | undefined; extraServiceCancellations?: PassengerQuantities | undefined };
const canonical = (value: unknown): string => Array.isArray(value) ? `[${value.map(canonical).join(",")}]` : value && typeof value === "object"
  ? `{${Object.entries(value).filter(([,item]) => item !== undefined).sort(([a],[b]) => a.localeCompare(b)).map(([key,item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(",")}}` : JSON.stringify(value);
const hash = (value: unknown) => createHash("sha256").update(canonical(value)).digest("hex");
const sign = (value: string) => createHmac("sha256", env.BETTER_AUTH_SECRET).update(value).digest("base64url");
export function cancellationRate(request: {policySnapshot: unknown}, fallback: string): string {
  const policy = request.policySnapshot as {unitsPerUsd?: string;restoration?:{details?:{fx?:{unitsPerUsd?:string}}}} | null;
  const value = policy?.unitsPerUsd ?? policy?.restoration?.details?.fx?.unitsPerUsd ?? fallback;
  if (!/^\d+(?:\.\d{1,8})?$/.test(value) || /^0+(?:\.0+)?$/.test(value)) throw new BookingExceptionConflictError("The accepted cancellation exchange rate needs Admin review.");
  const [whole,fraction=""] = value.split("."); return `${whole}.${fraction.padEnd(8,"0")}`;
}

/** Shared by the fee-revision writer and its read-only review. */
export function cancellationCaseBasis(request: Parameters<typeof restorationCase>[0], corrections: Parameters<typeof restorationCase>[1], details: unknown,
  fallbackEntitlement: bigint, fallbackCounts: { adultCount: number; childCount: number; infantCount: number }, fallbackRate = "1.00000000") {
  const restored = corrections.some(row => Array.isArray((row.after as { allocations?: unknown })?.allocations));
  const remaining = restored ? restorationCase(request, corrections, details) : null;
  const stored = { adultCount: request.affectedAdultCount, childCount: request.affectedChildCount, infantCount: request.affectedInfantCount };
  const counts = remaining ? remaining.travelers.reduce((sum,row) => { sum[row.age]++; return sum; }, emptyCounts()) : guestCount(stored) ? stored : fallbackCounts;
  const entitlement = remaining?.remainingEntitlement ?? (request.affectedEntitlementAmount ? cents(request.affectedEntitlementAmount.toFixed(2)) : fallbackEntitlement);
  const original = request.affectedEntitlementAmount ? cents(request.affectedEntitlementAmount.toFixed(2)) : entitlement;
  const proposed = remaining && original ? (cents(request.proposedAmount.toFixed(2)) * entitlement + original / 2n) / original : cents(request.proposedAmount.toFixed(2));
  return { counts, entitlement, proposed, unitsPerUsd: cancellationRate(request,fallbackRate), retainedConsumed: cents((request.policySnapshot as { retainedConsumedAmount?: string })?.retainedConsumedAmount ?? "0.00") };
}

export async function cancellationReview(tx: WalletTx, bookingId: string, scope: string | null, input: CancellationReviewInput, at = new Date()) {
  const booking = await tx.booking.findFirst({ where: { id: bookingId, ...(scope ? { partnerCompanyId: scope } : {}) },
    include: { commercialSnapshot: true, commercialRevisions: latestCommercialRevision, statusCorrections: true } });
  if (!booking) throw new BookingExceptionNotFoundError();
  if (booking.version !== input.expectedVersion) throw new BookingExceptionConflictError("The booking changed. Reload its details before reviewing cancellation fees.");
  const snapshot = effectiveCommercialSnapshot(booking);
  if (!snapshot) throw new BookingExceptionConflictError("The accepted booking prices are missing. Contact Admin before cancelling.");
  if (scope && input.mode !== "REQUEST") throw new BookingExceptionConflictError("Partners can review a new cancellation request only.");
  let basis: ReturnType<typeof cancellationCaseBasis>, caseStatus: string | null = null, previousFee: string | null = null;
  if (input.mode === "REQUEST") {
    if (booking.approvalStatus !== "CONFIRMED" || booking.exceptionStatus !== "NONE" || booking.completionStatus === "COMPLETED" ||
      booking.serviceEndsAt && at >= booking.serviceEndsAt || await tx.bookingExceptionCase.count({ where: { bookingId, status: "PENDING" } }))
      throw new BookingExceptionConflictError("Only an active confirmed booking without a pending cancellation can be cancelled.");
    const proposal = cancellationProposal({ booking, snapshot }, "CANCELLATION", at, undefined, false, input.selection, true, input.extraServiceCancellations);
    if (proposal.needsExtraServiceSelection) throw new BookingExceptionConflictError("Choose the extra-service quantities for the cancelled guests first.");
    basis = { counts: proposal.counts, entitlement: cents(proposal.confirmedB2bEntitlement), proposed: cents(proposal.proposedCharge), unitsPerUsd: snapshot.unitsPerUsd.toFixed(8), retainedConsumed: cents(proposal.retainedConsumedAmount) };
  } else {
    const request = await tx.bookingExceptionCase.findFirst({ where: { id: input.caseId ?? "00000000-0000-0000-0000-000000000000", bookingId, kind: "CANCELLATION",
      status: input.mode === "DECIDE" ? "PENDING" : { in: ["APPLIED", "WAIVED", "OVERRIDDEN"] } } });
    if (!request) throw new BookingExceptionConflictError("This cancellation changed. Reload and select the current request.");
    if (input.mode === "REVISE" && await tx.bookingExceptionCase.count({ where: { bookingId, status: "PENDING" } })) throw new BookingExceptionConflictError("Resolve the pending cancellation request before revising an approved fee.");
    caseStatus = request.status; previousFee = request.finalAmount?.toFixed(2) ?? null;
    basis = cancellationCaseBasis(request, input.mode === "REVISE" ? booking.statusCorrections : [], snapshot.details, minor(snapshot.settlementAmount), booking, snapshot.unitsPerUsd.toFixed(8));
    if (!guestCount(basis.counts)) throw new BookingExceptionConflictError("All guests in this cancellation have already been restored.");
  }
  const fee = scope ? { mode: "POLICY" as const } : input.fee;
  const finalFee = decisionCharge(fee, basis.proposed, basis.entitlement, basis.unitsPerUsd, basis.counts);
  if (finalFee < basis.retainedConsumed) throw new BookingExceptionConflictError("The fee cannot be lower than the consumed extra-service charges. Choose a higher fee or request an audited finance adjustment.");
  const summary = { bookingId, bookingVersion: booking.version, mode: input.mode, caseId: input.caseId ?? null, caseStatus,
    currencyCode: snapshot.settlementCurrencyCode.trim(), unitsPerUsd: basis.unitsPerUsd, counts: basis.counts,
    entitlement: money(basis.entitlement), policyFee: money(basis.proposed), finalFee: money(finalFee), valueReleased: money(basis.entitlement - finalFee), retainedConsumedAmount: money(basis.retainedConsumed), previousFee };
  const fingerprint = hash({ summary, input: { ...input, fee } });
  const expires = Date.now() + 300000, payload = Buffer.from(JSON.stringify({ fingerprint, expires })).toString("base64url");
  return { ...summary, fingerprint, expiresAt: new Date(expires).toISOString(), reviewToken: `${payload}.${sign(payload)}` };
}

export async function verifyCancellationReview(token: string | undefined, tx: WalletTx, bookingId: string, scope: string | null, input: CancellationReviewInput, at: Date) {
  if (!token) return; // Internal callers can explicitly apply a fee without a browser review.
  try {
    const [payload, signature] = token.split(".");
    const expected = Buffer.from(sign(payload ?? "")), supplied = Buffer.from(signature ?? "");
    if (!payload || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) throw Error();
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { fingerprint: string; expires: number };
    if (!Number.isFinite(decoded.expires) || decoded.expires < Date.now()) throw Error();
    const current = await cancellationReview(tx, bookingId, scope, input, at);
    if (decoded.fingerprint !== current.fingerprint) throw Error();
  } catch { throw new BookingExceptionConflictError("The cancellation review changed or expired. Refresh the fee preview before confirming."); }
}

export async function readCancellationReview(bookingId: string, scope: string | null, input: CancellationReviewInput) {
  return database.$transaction(async tx => { await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY"); return cancellationReview(tx, bookingId, scope, input); }, { isolationLevel: "RepeatableRead" });
}
