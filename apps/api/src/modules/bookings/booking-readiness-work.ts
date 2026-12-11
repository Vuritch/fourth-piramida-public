import { effectiveCommercialSnapshot } from "./booking-commercial-snapshot.js";
import { frozenRequirements } from "./booking-requirements-policy.js";

export class ReadinessInvalidInputError extends Error {
  constructor(readonly code: string, message: string) { super(message); this.name = "ReadinessInvalidInputError"; }
}
export function readinessFreshness(booking: { readinessInputRevision: number; readinessEvaluatedRevision: number; readinessEvaluatedAt: Date | null;
  readinessWork?: { status: string; nextAttemptAt: Date; attempts: number; lastErrorCode: string | null } | null;
  approvalStatus?: string; commercialSnapshot?: { details?: unknown } | null; commercialRevisions?: readonly { details?: unknown }[] }, at = new Date()) {
  const work = booking.readinessWork;
  const historicalEvidenceMissing = booking.approvalStatus === "CONFIRMED" && "commercialSnapshot" in booking &&
    !frozenRequirements.safeParse(effectiveCommercialSnapshot({ commercialSnapshot: booking.commercialSnapshot ?? null, commercialRevisions: booking.commercialRevisions ?? [] })?.details).success;
  const status = work?.status === "ATTENTION" ? "ATTENTION" : work?.status === "RETRY" ? "RETRY" : historicalEvidenceMissing ? "UNVERIFIED" : !booking.readinessEvaluatedAt ? work ? "PENDING" : "UNVERIFIED"
    : booking.readinessEvaluatedRevision !== booking.readinessInputRevision || work && work.nextAttemptAt <= at ? "PENDING" : "CURRENT";
  return { status, inputRevision: booking.readinessInputRevision, evaluatedRevision: booking.readinessEvaluatedRevision, evaluatedAt: booking.readinessEvaluatedAt,
    nextAttemptAt: work?.nextAttemptAt ?? null, attempts: work?.attempts ?? 0, errorCode: work?.lastErrorCode ?? null };
}

export function readinessFailure(error: unknown) {
  if (error instanceof ReadinessInvalidInputError) return { status: "ATTENTION" as const, code: error.code };
  const source = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  return { status: "RETRY" as const, code: ["P2034", "40001", "40P01"].includes(source) ? "CONCURRENT_CHANGE" : "PROCESSING_UNAVAILABLE" };
}

export function readinessRetryAt(attempts: number, at = new Date()) {
  // Bounded exponential backoff; retryable work is never abandoned because of age.
  return new Date(at.getTime() + Math.min(6 * 3600000, 15000 * 2 ** Math.min(attempts - 1, 12)));
}

export function reportReadinessFailure(event: string, bookingId: string, error: unknown) {
  const failure = readinessFailure(error);
  console.error(JSON.stringify({ event, bookingId, status: failure.status, errorCode: failure.code }));
}
