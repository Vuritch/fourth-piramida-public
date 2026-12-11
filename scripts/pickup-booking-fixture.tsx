import { createRoot } from "react-dom/client";
import { BookingTable } from "@/components/booking-table";
import { AccessProvider } from "@/components/access-provider";
import { LocalizationProvider } from "@/components/localization-provider";
import { ConfirmationProvider } from "@/components/confirmation-provider";
import { ToastProvider } from "@/components/ui/toast";
import { TooltipProvider } from "@/components/ui/tooltip";
import { bookingDetailsDefaults, uiMessageId } from "@fourth-piramida/localization";
import type { AccessContext } from "@fourth-piramida/access";

const params = new URLSearchParams(location.search), mode = params.has("partner") ? "partner" : "platform";
const locale = params.get("locale") ?? "en", direction = locale === "ar" ? "RTL" as const : "LTR" as const;
document.documentElement.dir = direction.toLowerCase(); document.documentElement.lang = locale;
document.documentElement.classList.toggle("dark", params.has("dark"));
const bootstrap = { locale, defaultLocale: "en", direction, languages: [{ code: locale, name: locale, nativeName: locale, direction, isDefault: true }], messages: Object.fromEntries(Object.entries(bookingDetailsDefaults(locale)).map(([source, value]) => [uiMessageId(source), value])), templates: [] };
const access: AccessContext = { userId: "admin-1", workspace: mode === "platform" ? "PLATFORM" : "PARTNER", applicationRole: "PLATFORM_STAFF", partnerCompanyId: null, owner: false,
  role: null, permissions: ["bookings.view", "pickups.view", "bookings.cancel", "bookings.exceptions", ...(!params.has("denied") && mode === "platform" ? ["pickups.edit"] : [])], bookingScope: "ALL", accessExpiresAt: null, suspended: false, expired: false, mustChangePassword: false, emailVerified: true, mfaRequired: false };
const id = "00000000-0000-4000-8000-000000000001";
const row = { id, version: 2, officialReference: "FP-2099-101", partnerCompanyId: "partner-1", productId: "product-1", approvalStatus: "CONFIRMED", completionStatus: "NOT_COMPLETED", exceptionStatus: "NONE", exceptionCase: null,
  pickupArranged: params.has("arranged"), canArrangePickup: true, pickupEditClosesAt: "2099-10-10T06:00:00Z", serviceStartsAt: "2099-10-10T06:00:00Z", serviceDate: "2099-10-10", departureLocalTime: "09:00",
  pickupLocalTime: params.has("arranged") ? "08:00" : null as string | null, pickupPartnerNote: params.has("arranged") ? "Original public instruction" : null as string | null, pickupAssignedAt: null,
  pickupHotelName: "Nile Hotel with a long name that should never hide the room number", roomNumber: "1204", leadGuestName: "Pickup guest", leadGuestPhone: "+20 100 123 4567", adultCount: 2, childCount: 1, infantCount: 1,
  commercialSnapshot: { settlementCurrencyCode: "USD", settlementAmount: "250.00" }, readinessStatus: "NOT_READY", readinessFreshness: { status: "CURRENT" }, missingRequirements: [] };
const state = { row, requests: [] as { path: string; method: string; body: any }[], failAssignment: false, failWarnings: false, failSave: 0, failRefresh: false, malformedAssignment: false, malformedSave: false, held: [] as (() => void)[], hold: "", saved: false,
  missing: [{ key: "passport", kind: "DOCUMENT", title: "Passport" }], otherRows: [] as any[] };
Object.assign(window, { pickupState: state });
window.fetch = async (input, init = {}) => {
  const url = new URL(String(input), location.origin), path = url.pathname, method = init.method ?? "GET", body = init.body ? JSON.parse(String(init.body)) : null;
  state.requests.push({ path: path + url.search, method, body });
  const response = (data: unknown, status = 200) => new Response(JSON.stringify(status < 300 ? { data } : { message: data }), { status, headers: { "content-type": "application/json" } });
  if (state.hold && path.endsWith(state.hold)) await new Promise<void>(resolve => state.held.push(resolve));
  if (path.includes("localization")) return response(bootstrap);
  if (path === "/api/access-context") return response(access);
  if (path.endsWith("/pickup-assignment")) {
    if (method === "GET") return state.failAssignment ? response("Assignment load failed", 503) : response(state.malformedAssignment ? {} : state.row);
    if (state.failSave) return response(state.failSave === 409 ? "The booking changed. Reload it." : "Save failed", state.failSave);
    if (body.expectedVersion !== state.row.version) return response("The booking changed. Reload it.", 409);
    Object.assign(state.row, body, { pickupArranged: true, version: state.row.version + 1 }); state.saved = true;
    return response(state.malformedSave ? {} : { ...state.row, partnerNotified: true, publicDetailsChanged: true });
  }
  if (path.endsWith("/requirements")) {
    if (state.failWarnings) return response("Warnings failed", 503);
    return response({
      status: "READY",
      policySource: "LIVE_DRAFT",
      missing: (state.missing ?? []).map(m => ({
        code: null,
        passengerOrdinal: null,
        ...m
      })),
      waivers: [],
      deadline: null,
      departure: null,
      canEdit: true,
      completed: true,
      persistedStatus: "READY",
      freshness: {
        status: "CURRENT",
        inputRevision: 1,
        evaluatedRevision: 1,
        evaluatedAt: null,
        nextAttemptAt: null,
        attempts: 0,
        errorCode: null
      }
    });
  }
  if (path.endsWith("/bookings/list")) {
    if (state.failRefresh && state.saved) return response("Refresh failed", 503);
    const rows = [state.row, ...state.otherRows];
    return response({ drafts: [], submitted: rows, order: rows.map(item => item.id), products: [{ id: "product-1", name: "Luxor Sunset Sail" }], partners: [{ id: "partner-1", legalName: "Agency One", displayName: null }], total: rows.length, nextCursor: null });
  }
  if (path.endsWith("/bookings/summary")) return response({ total: 1, confirmed: 1, review: 0, changesRequested: 0, draftCount: 0, completed: 0, cancelled: 0, rejected: 0 });
  if (path.match(/\/submitted\/[^/]+$/)) {
    const target = [state.row, ...state.otherRows].find(r => path.endsWith(r.id)) ?? state.row;
    return response({
      ...target,
      businessRulesVersion: 2,
      guestLanguageCode: "en",
      guideAssignmentId: null,
      tagIds: [],
      customTags: ["VIP Partner", "Early Arrival"],
      notes: "Guest requested English speaking guide and baby stroller.",
      passengers: [
        { ordinal: 1, name: "Omar Tarek", ageYears: 34, nationality: "EG", identityNumber: "29012345678" },
        { ordinal: 2, name: "Nouran Mansour", ageYears: 31, nationality: "EG", identityNumber: "29398765432" },
        { ordinal: 3, name: "Youssef Omar", ageYears: 7, nationality: "EG" },
        { ordinal: 4, name: "Layla Omar", ageYears: 1, nationality: "EG" }
      ],
      commercialSnapshot: target.commercialSnapshot ?? { settlementAmount: "250.00", settlementCurrencyCode: "USD" }
    });
  }
  if (path.endsWith("/booking-tags")) return response([{ id: "vip", label: "VIP", isActive: true }]);
  if (path.endsWith("/extra-services")) return response([]);
  if (path.endsWith("/price-receipt")) return response({ settlementCurrencyCode: "USD", settlementAmount: "250.00", items: [{ label: "Adult Travelers (2)", amount: "200.00" }, { label: "Child (1)", amount: "50.00" }] });
  if (path.endsWith("/staff-assignments")) return response({ guide: null, driver: null, tourLeader: null });
  if (path.endsWith("/exception-history")) {
    return response([
      {
        id: "case-1",
        status: "APPLIED",
        finalAmount: "50.00",
        proposedAmount: "50.00",
        currencyCode: "USD",
        requestNote: "Guest requested cancellation due to flight reschedule.",
        decisionReason: "Policy applied with 20% standard cancellation fee.",
        requestedAt: "2026-10-24T10:00:00Z",
        automatic: false,
        policySnapshot: {
          extraServiceCancellations: {},
          extraServiceOptions: []
        }
      }
    ]);
  }
  if (path.endsWith("/cancellation-revisions")) {
    return response([
      {
        id: "rev-1",
        caseId: "case-1",
        action: "FEE_EDIT",
        reason: "Reduced fee per partner request courtesy.",
        createdAt: "2026-10-24T12:00:00Z",
        actor: { name: "Ahmed Owner" },
        before: { cancellation: { finalAmount: "80.00", decisionReason: "Original fee", currencyCode: "USD" } },
        after: { cancellation: { finalAmount: "50.00" } }
      }
    ]);
  }
  if (path.includes("exception-preview")) {
    return response({
      bookingVersion: state.row.version,
      proposedCharge: "50.00",
      confirmedB2bEntitlement: "250.00",
      currencyCode: "USD",
      automaticallyFree: false,
      counts: { adultCount: state.row.adultCount, childCount: state.row.childCount, infantCount: state.row.infantCount },
      extraServiceOptions: []
    });
  }
  return response([]);
};
createRoot(document.getElementById("root")!).render(<LocalizationProvider initialLocale={locale} initialDirection={direction} initialBootstrap={bootstrap}><AccessProvider initialAccess={access}><ToastProvider><TooltipProvider delayDuration={180}><ConfirmationProvider>
  <BookingTable mode={mode} onNewReservation={() => {}} onEditDraft={() => {}} />
</ConfirmationProvider></TooltipProvider></ToastProvider></AccessProvider></LocalizationProvider>);
