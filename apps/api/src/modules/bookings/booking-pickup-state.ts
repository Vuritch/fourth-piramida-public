import { bookingDeparture } from "./booking-edit-window.js";

type PickupBooking = Parameters<typeof bookingDeparture>[0] & Readonly<{
  pickupLocalTime: string | null; approvalStatus: string;
  exceptionStatus: string; completionStatus: string;
  pickupNeedsReconfirmation?: boolean | null | undefined;
}>;

/** The frozen departure is authoritative; catalog availability is only a legacy fallback. */
export function bookingPickupState(booking: PickupBooking, pendingCancellation: boolean, now = new Date()) {
  const departure = bookingDeparture(booking);
  const needsReconfirmation = Boolean(booking.pickupNeedsReconfirmation);
  return {
    pickupArranged: Boolean(booking.pickupLocalTime && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(booking.pickupLocalTime)) && !needsReconfirmation,
    pickupNeedsReconfirmation: needsReconfirmation,
    canArrangePickup: booking.approvalStatus === "CONFIRMED" && booking.exceptionStatus === "NONE" &&
      booking.completionStatus !== "COMPLETED" && !pendingCancellation && Boolean(departure && departure > now),
    pickupEditClosesAt: departure?.toISOString() ?? null,
  };
}
