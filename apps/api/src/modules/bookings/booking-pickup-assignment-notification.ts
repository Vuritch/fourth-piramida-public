import type { BookingEventBody } from "./booking-notifications.js";

const bodySources = {
  arranged: "{reference}: Admin arranged pickup.\nPickup: {date} · {time}\nGuest instructions: {instructions}",
  updated: "{reference}: Admin updated pickup.\nPickup: {date} · {time}\nGuest instructions: {instructions}",
} as const;

/** Only public arrangement changes belong in the Partner's inbox or email. */
export function pickupAssignmentNotification(reference: string, serviceDate: Date,
  before: Readonly<{ pickupLocalTime: string | null; pickupPartnerNote: string | null; pickupAssignedAt: Date | null }>,
  after: Readonly<{ pickupLocalTime: string; pickupPartnerNote: string | null }>): { title: string; body: BookingEventBody } | null {
  if (before.pickupAssignedAt && before.pickupLocalTime === after.pickupLocalTime && before.pickupPartnerNote === after.pickupPartnerNote) return null;
  const arranged = !before.pickupAssignedAt;
  const source = arranged ? bodySources.arranged : bodySources.updated;
  const values = { reference, date: serviceDate.toISOString().slice(0, 10), time: after.pickupLocalTime,
    instructions: JSON.stringify(after.pickupPartnerNote ?? "No guest instructions") };
  return { title: arranged ? "Pickup arranged by admin" : "Pickup updated by admin", body: {
    text: source.replace(/\{(\w+)\}/g, (match, key: string) => values[key as keyof typeof values] ?? match), source, values,
  } };
}
