import { validIsoDate, isoDateInZone } from "./date-display";

/** Only carry recognized, valid filters across the retired dispatch route. */
export function legacyPickupUrl(params: Record<string, string | string[] | undefined>, now = new Date()) {
  const value = (key: string) => typeof params[key] === "string" ? params[key] as string : "";
  const query = new URLSearchParams();
  const bookingId = value("bookingId") || value("id");
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(bookingId)) query.set("pickupBookingId", bookingId);
  const from = value("serviceFrom"), to = value("serviceTo");
  if (validIsoDate(from) && validIsoDate(to) && from <= to) { query.set("serviceFrom", from); query.set("serviceTo", to); }
  else if (validIsoDate(value("date"))) { query.set("serviceFrom", value("date")); query.set("serviceTo", value("date")); }
  else if (["TODAY", "TOMORROW", "WEEK"].includes(value("date"))) {
    const today = isoDateInZone(now, "Africa/Cairo");
    const day = (offset: number) => new Date(Date.parse(`${today}T12:00:00Z`) + offset * 86400000).toISOString().slice(0, 10);
    query.set("serviceFrom", day(value("date") === "TOMORROW" ? 1 : 0));
    query.set("serviceTo", day(value("date") === "WEEK" ? 7 : value("date") === "TOMORROW" ? 1 : 0));
  }
  return `/bookings${query.size ? `?${query}` : ""}`;
}
