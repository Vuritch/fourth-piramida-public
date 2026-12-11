import { BookingAmendmentPanel } from "@/components/booking-amendment-panel";
import { ProductAvailabilityManagement } from "@/components/product-availability-management";
import { ConfirmationProvider } from "@/components/confirmation-provider";

const parameters = new URLSearchParams(location.search);
const mode = parameters.get("mode") === "partner" ? "partner" : "platform";
const quote = { quoteToken: "a".repeat(64), lines: [{ kind: "BASE", code: "adult", label: "Adults", quantity: 2, amountUsd: "90.00", totalUsd: "180.00", source: "GLOBAL_BASE" }],
  baseUsdAmount: "180.00", addonUsdAmount: "0.00", discountUsdAmount: "0.00", finalUsdAmount: "180.00", settlementCurrencyCode: "USD", settlementAmount: "180.00", fx: { unitsPerUsd: "1.00000000" }, promotion: null };
const booking = { id: "booking-1", version: 1, approvalStatus: "CONFIRMED", completionStatus: "NOT_COMPLETED", exceptionStatus: "NONE",
  serviceStartsAt: "2099-10-10T06:00:00Z", serviceEndsAt: "2099-10-10T10:00:00Z", productId: "product-1", productName: "Input test tour", partnerCompanyId: "partner-1",
  serviceDate: "2099-10-10", departureLocalTime: "09:00", guestLanguageCode: "en", adultCount: 2, childCount: 0, infantCount: 0,
  leadGuestName: "Test guest", leadGuestPhone: "+201000000000", leadGuestEmail: null, pickupHotelName: "Test hotel", roomNumber: "100", notes: "", partnerReference: "TEST",
  customerCollectionMode: "PARTNER", customerCurrencyCode: "USD", expectedFpCollectionAmount: null, selectedOptionChoiceIds: [], selectedOptionQuantities: {},
  passengers: [], tagIds: [], customTags: [], commercialSnapshot: { settlementAmount: "180.00", settlementCurrencyCode: "USD" } };
const policy = { serviceMode: "SCHEDULED", timeZone: "Africa/Cairo", localStartTime: "09:00", minLeadMinutes: 0, maxAdvanceDays: null,
  onRequestDefault: false, isSuspended: false, capacityMode: "UNLIMITED", defaultCapacity: null, fewLeftThreshold: 3 };
const availability = { updatedAt: "2030-01-01T00:00:00Z", policy,
  seasons: Array.from({ length: 3 }, () => ({ startDate: "2030-01-01", endDate: "2030-12-31", weekdays: [0, 1, 2, 3, 4, 5, 6], isActive: true })),
  departureRules: Array.from({ length: 3 }, () => ({ startDate: "2030-01-01", endDate: "2030-12-31", weekdays: [0, 1, 2, 3, 4, 5, 6], localTime: "09:00", capacityLimit: null, onRequest: false, isActive: true })),
  dateOverrides: [], departureExceptions: [] };

type FixtureWindow = Window & { previewRequests: { version: number; fields: Record<string, unknown> }[]; previewBehavior: string; attemptedApply: unknown };
const fixtureWindow = window as unknown as FixtureWindow;
export function installBookingInputFetch() {
  fixtureWindow.previewRequests = []; fixtureWindow.previewBehavior = "success";
  window.fetch = async (input, init = {}) => {
    const url = new URL(String(input), location.origin), path = url.pathname;
    if (url.origin !== location.origin) throw new Error("External fixture requests are blocked.");
    if (path.endsWith("/amendments/apply")) {
      fixtureWindow.attemptedApply = JSON.parse(String(init.body));
      return new Response(JSON.stringify({ message: "Fixture writes are blocked." }), { status: 409 });
    }
    let data: unknown = [];
    if (path.endsWith("/amendments/preview")) {
      const body = JSON.parse(String(init.body)); fixtureWindow.previewRequests.push(body);
      const behavior = fixtureWindow.previewBehavior;
      if (behavior === "failure") return new Response(JSON.stringify({ message: "Preview temporarily unavailable." }), { status: 503 });
      if (behavior === "malformed") return new Response(JSON.stringify({ data: {} }), { status: 200 });
      const old = body.fields.leadGuestName === "Old edits";
      // Deliberately allow a superseded response to arrive even after abort.
      if (behavior === "out-of-order" && old) await new Promise((resolve) => setTimeout(resolve, 750));
      data = { quote: { ...quote, settlementAmount: old ? "999.00" : "180.00" }, currentAmount: "180.00", previewToken: (old ? "b" : "a").repeat(64) };
    } else {
      if ((init.method ?? "GET") !== "GET") throw new Error("Fixture writes are blocked.");
      if (path.endsWith("/submitted/booking-1")) data = booking;
      else if (path.endsWith("/amendment-options")) data = { departures: ["09:00"], languages: ["en"], guideLanguageMode: "REQUIRED", assignments: [{ languageCode: "en", departureLocalTime: "09:00" }], bands: [], groups: [] };
      else if (path.endsWith("/products/lookup")) data = [{ id: "product-1", name: "Input test tour" }];
      else if (path.endsWith("/settlement-currencies")) data = [{ code: "USD", displayName: "US Dollar", unitsPerUsd: "1.00000000" }];
      else if (path.endsWith("/availability")) data = availability;
      else if (path.endsWith("/products/product-1")) data = { id: "product-1", name: "Input test tour", code: "TEST", status: "DRAFT" };
      else if (path.endsWith("/activity")) data = { items: [], nextCursor: null, total: 0 };
      else if (path.endsWith("/audit")) data = { items: [], nextCursor: null };
    }
    return new Response(JSON.stringify({ data }), { status: 200, headers: { "content-type": "application/json" } });
  };
}

export function BookingInputFixture({ schedule = false }: { schedule?: boolean }) {
  return <ConfirmationProvider>{schedule ? <ProductAvailabilityManagement initialProductId="product-1" hideProductSelect /> :
    <BookingAmendmentPanel mode={mode} bookingId="booking-1" />}</ConfirmationProvider>;
}
