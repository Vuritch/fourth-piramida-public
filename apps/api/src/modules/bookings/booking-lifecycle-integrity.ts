import type { database } from "../../database.js";

type ReadTx = Pick<typeof database, "booking">;
export async function inspectBookingLifecycle(tx: ReadTx, at = new Date()) {
  const findings: { bookingId: string; reference: string | null; kind: string; severity: "HIGH" | "REVIEW";
    approvalStatus: string; exceptionStatus: string; completionStatus: string; reservationStatus: string | null }[] = [];
  let cursor: string | undefined, inspected = 0;
  while (true) {
    const rows = await tx.booking.findMany({ orderBy: { id: "asc" }, take: 500,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: { id: true, officialReference: true, approvalStatus: true, exceptionStatus: true,
        completionStatus: true, confirmedAt: true, serviceStartsAt: true, version: true,
        productId: true, serviceDate: true, departureLocalTime: true,
        product: { select: { availabilityPolicy: { select: { localStartTime: true } } } },
        commercialSnapshot: { select: { bookingId: true } }, commercialRevisions: { select: { id: true }, take: 1 },
        capacityReservation: { select: { status: true, productId: true, serviceDate: true, departureLocalTime: true } },
        amendments: { where: { status: "PENDING" }, select: { bookingVersion: true }, take: 1 } } });
    for (const row of rows) {
      inspected++;
      const add = (kind: string, severity: "HIGH" | "REVIEW") => findings.push({ bookingId: row.id,
        reference: row.officialReference, kind, severity, approvalStatus: row.approvalStatus,
        exceptionStatus: row.exceptionStatus, completionStatus: row.completionStatus,
        reservationStatus: row.capacityReservation?.status ?? null });
      const previouslyConfirmed = Boolean(row.confirmedAt || row.commercialSnapshot || row.commercialRevisions.length);
      const active = row.approvalStatus === "CONFIRMED" && row.exceptionStatus === "NONE" && row.completionStatus !== "COMPLETED";
      const future = Boolean(row.serviceStartsAt && row.serviceStartsAt > at);
      if (previouslyConfirmed && row.approvalStatus !== "CONFIRMED") add("PREVIOUSLY_CONFIRMED_APPROVAL_STATE", "HIGH");
      if (active && future && row.capacityReservation?.status !== "CONFIRMED") add("FUTURE_CONFIRMED_WITHOUT_CONFIRMED_CAPACITY", "HIGH");
      if (active && future && !row.commercialSnapshot) add("FUTURE_CONFIRMED_WITHOUT_ORIGINAL_SNAPSHOT", "HIGH");
      const reservation = row.capacityReservation;
      const defaultTime = row.product?.availabilityPolicy?.localStartTime ?? null;
      if (active && future && reservation && (reservation.productId !== row.productId ||
        reservation.serviceDate.toISOString().slice(0, 10) !== row.serviceDate?.toISOString().slice(0, 10) ||
        (reservation.departureLocalTime ?? defaultTime) !== (row.departureLocalTime ?? defaultTime))) add("CONFIRMED_RESERVATION_SLOT_MISMATCH", "HIGH");
      if (row.exceptionStatus === "CANCELLED" && reservation && ["HELD", "CONFIRMED"].includes(reservation.status)) add("CANCELLED_WITH_ACTIVE_CAPACITY", "REVIEW");
      const pending = row.amendments[0];
      if (pending && (!active || !future)) add("PENDING_AMENDMENT_NOT_ACTIONABLE", "REVIEW");
      if (pending && pending.bookingVersion !== row.version) add("PENDING_AMENDMENT_VERSION_MISMATCH", "REVIEW");
    }
    if (rows.length < 500) break;
    cursor = rows.at(-1)!.id;
  }
  return { evaluatedAt: at.toISOString(), inspected, findingCount: findings.length,
    affectedBookings: new Set(findings.map((row) => row.bookingId)).size, findings,
    note: "Read-only diagnostics. REVIEW findings need context; no historical or financial records were repaired." };
}
