import { createRoot } from "react-dom/client";
import { AuditCenterWorkspace } from "@/components/audit-center-workspace";
import { DisputeWorkspace } from "@/components/dispute-workspace";
import { PartnerManagement } from "@/components/partner-management";
import { PartnerCompanyOverview } from "@/components/partner-company-overview";
import { PaymentMethodManagement } from "@/components/payment-method-management";
import { PartnerProductCatalog } from "@/components/partner-product-catalog";
import { NotificationWorkspace } from "@/components/notification-workspace";
import { ReadinessDashboardWorkspace } from "@/components/readiness-dashboard-workspace";
import { LocalizationProvider } from "@/components/localization-provider";
import { ToastProvider } from "@/components/ui/toast";
import { delivery4Defaults, readinessDefaults, uiMessageId } from "@fourth-piramida/localization";

const config = new URLSearchParams(location.search), scenario = config.get("case"), mode = config.get("mode") === "partner" ? "partner" : "platform";
const locale = ["ar", "pl", "de"].includes(config.get("locale") ?? "") ? config.get("locale")! : "en";
const direction: "LTR" | "RTL" = locale === "ar" ? "RTL" : "LTR";
const bootstrap = { locale, defaultLocale: "en", direction, messages: Object.fromEntries(Object.entries({ ...readinessDefaults(locale), ...delivery4Defaults(locale) }).map(([source, translation]) => [uiMessageId(source), translation])), templates: [], languages: [{ code: locale, name: locale, nativeName: locale, direction, isDefault: true }] };
type FixtureState = { requests: { path: string; method: string; body: Record<string, unknown> | null }[]; failWrite: boolean; failRead: boolean; failAfterWrite: boolean; wrote: boolean; heldPath: string; held: (() => void)[]; patch: Record<string, unknown>; readinessResponse: Record<string, unknown>; pickupResponse: Record<string, unknown>; pickupPages: Record<string, Record<string, unknown> & { ids?: string[] }>; failPickupCursor: string | null; pickupHistory: Record<string, unknown>[]; formatters: number; pickups: Record<string, Record<string, unknown>>; disputeStatus: string; notificationRead: boolean };
const state: FixtureState = { requests: [], failWrite: false, failRead: false, failAfterWrite: false, wrote: false, heldPath: "", held: [], patch: {}, readinessResponse: {}, pickupResponse: {}, pickupPages: {}, failPickupCursor: null, pickupHistory: [], formatters: 0, pickups: {}, disputeStatus: mode === "partner" ? "WAITING_FOR_PARTNER" : "OPEN", notificationRead: false };
Object.assign(window, { operational: state });
const OriginalFormatter = Intl.DateTimeFormat;
Intl.DateTimeFormat = new Proxy(OriginalFormatter, { construct(target, args) { state.formatters++; return Reflect.construct(target, args); } });
const instant = "2030-10-10T00:00:00Z", product = { id: "product-0", name: "Fixture tour" }, partner = { id: "partner-0", legalName: "Agency 0", displayName: null };
const method = { code: "TEST_CASH", name: "Original cash method", isActive: true, updatedAt: instant, forCustomerCollection: true,
  forPartnerPayment: false, forPartnerPayout: false, requiresReference: false, requiresReceipt: false };
const localBalances = [{ currencyCode: "EUR", amount: "125.00", amountUsd: null }, { currencyCode: "PLN", amount: "200.00", amountUsd: null }];
function pickup(id: string) { return { id, officialReference: "FP-2099-" + id.slice(-1), version: 2, businessRulesVersion: 1, partnerCompanyId: partner.id, productId: product.id, product, partnerCompany: partner, serviceDate: "2099-10-10", departureLocalTime: "09:00", leadGuestName: "Guest " + id.slice(-1), adultCount: 3, childCount: 2, infantCount: 1, pickupHotelName: "Hotel " + id.slice(-1), roomNumber: "100", pickupLocalTime: "08:00", pickupPartnerNote: "Note " + id.slice(-1), pickupInternalNote: null, pickupAssignedAt: null, ...state.pickups[id], ...(id === "booking-0" ? state.patch : {}) }; }
function dispute(id: string) { return { id, partnerCompanyId: partner.id, targetType: "BOOKING", targetId: "booking-0", subject: "Case " + id.slice(-1), reason: "Fixture dispute reason", status: state.disputeStatus, createdAt: instant, updatedAt: instant, openedBy: { name: "Fixture actor", role: "PARTNER_ADMIN" }, ...(id === "dispute-0" ? state.patch : {}) }; }
function data(url: URL) {
  const p = url.pathname;
  if (p.includes("/localization/")) return bootstrap;
  if (p === "/api/platform/finance/payment-methods") return [{ ...method, ...state.patch }];
  if (p === "/api/partner/me") return { ...partner, status: "ACTIVE", createdAt: instant, preferredSettlementCurrency: "USD" };
  if (p === "/api/partner/overview") return { bookings: 0, upcomingBookings: 0, attentionBookings: 0, products: 0,
    recentItems: [], upcomingItems: [], attentionItems: [] };
  if (p === "/api/partner/bookings/monthly-summary") return { currentMonth: "2030-10", overdueUsd: "0.00", overdue: [],
    current: { amountUsd: null, convertedAmountUsd: "0.00", missingRates: ["EUR", "PLN"], currencies: localBalances },
    pendingClose: [{ billingMonth: "2030-09", currencyCode: "EUR", amount: "125.00" }] };
  if (p.endsWith("/partners/lookup")) return { items: [partner], selected: null, total: 1, nextCursor: null };
  if (p.endsWith("/products/lookup")) return { items: [product], selected: null, total: 1, nextCursor: null };
  if (p.endsWith("/bookings/readiness")) return { items: [{ id: "00000000-0000-4000-8000-000000000001", reference: "FP-2099-0", product: { id: null, name: "Fixture tour" }, partner: { id: "00000000-0000-4000-8000-000000000002", name: "Agency 0" }, serviceDate: "2030-10-10", departureLocalTime: "09:00", departure: instant, serviceEnd: instant, timeZone: "UTC", status: "NOT_READY", persistedStatus: "NOT_READY", completed: false, freshness: { status: "CURRENT", inputRevision: 1, evaluatedRevision: 1, evaluatedAt: instant, nextAttemptAt: null, attempts: 0, errorCode: null }, missing: [{ key: "room-number", kind: "ROOM_NUMBER", title: "Room number", code: null, passengerOrdinal: null }], waiverKeys: [], deadline: instant, urgency: "DEADLINE_PASSED", evidenceIssue: null, ...state.patch }], total: 1, pageSize: 30, inspected: 1, nextCursor: null, asOf: instant, metrics: { today: 0, tomorrow: 0, ready: 0, followUp: 1, overdue: 1, pending: 0, retryAttention: 0, completedMissing: 0 }, diagnostics: { missingFrozenPolicy: 0, invalidFrozenPolicy: 0, missingFrozenTiming: 0 }, ...state.readinessResponse };
  if (p.endsWith("/pickup-desk")) { const items = [0, 1].map(i => pickup("booking-" + i)), batch = state.pickupPages[url.searchParams.get("cursor") ?? ""]; return { items, total: 2, nextCursor: null, unassigned: items.filter(row => !row.pickupAssignedAt).length, assigned: items.filter(row => row.pickupAssignedAt).length, todayCount: 0, ...state.pickupResponse, ...batch, ...(batch?.ids ? { items: batch.ids.map(pickup) } : {}) }; }
  if (p.endsWith("/pickup-assignment")) return url.searchParams.get("paged") === "1" ? { items: state.pickupHistory, nextCursor: null } : { approvalStatus: "CONFIRMED", exceptionStatus: "NONE", ...pickup(p.split("/").at(-2)!), pickupAssignmentEvents: state.pickupHistory };
  if (p.endsWith("/disputes")) return { items: [0, 1].map(i => dispute("dispute-" + i)), total: 2, nextCursor: null, byStatus: { [state.disputeStatus]: 2 } };
  if (/\/disputes\/dispute-/.test(p)) return { ...dispute(p.split("/").at(-1)!), events: [], attachments: [] };
  if (p.endsWith("/messages")) return { items: [], nextCursor: null };
  if (p.endsWith("/audit/events")) return { items: [{ id: "event-0", eventKey:"lifecycle:event-0",source:"booking_lifecycle_events",outcome:"RECORDED",actorKind:"USER",actorIdentityRecorded:false,productId:null,productName:null,before:{approvalStatus:"SUBMITTED"},after:{approvalStatus:"CONFIRMED"},reason:null,context:null,requestId:null,detailsAvailable:true,valueLabels:{}, entityType: "BOOKING", entityId: "booking-0", category: "BOOKING", action: "BOOKING_CONFIRMED", occurredAt: instant, actorName: "Original actor", actorEmail: "actor@example.invalid", actorId: null, actorRole: "PLATFORM_ADMIN", partnerCompanyId: null, partnerName: null, bookingId: null, bookingReference: "FP-2099-0", detail: null, ...state.patch }], total: 1, stats:{BOOKING:1},asOf:instant,page: 1, pageSize: 50, nextCursor: null };
  if (p === "/api/platform/partners") {
    const paged = scenario === "partner-export";
    const secondPage = url.searchParams.has("cursor");
    const indices = paged ? [Number(secondPage)] : [0, 1];
    return { items: indices.map(i => ({ id: "partner-" + i, legalName: "Agency " + i, displayName: null, status: "ACTIVE", createdAt: instant, updatedAt: instant, ...(i === 0 ? state.patch : {}) })),
      total: 2, nextCursor: paged && !secondPage ? "partner-0" : null, stats: { total: 2, active: 2, pending: 0, changesRequested: 0, drafts: 0, inactive: 0, archived: 0 } };
  }
  if (p === "/api/notifications") return { rows: [{ id: "notice-0", category: "BOOKING", priority: "NORMAL", title: "Fixture notification", body: "Booking updated", deepLink: "/bookings", readAt: state.notificationRead ? instant : null, archivedAt: null, createdAt: instant, ...state.patch }], total: 1, nextCursor: null, unreadCount: state.notificationRead ? 0 : 1, highCount: 0 };
  if (p === "/api/notifications/preferences") return [];
  if (p === "/api/partner/catalog/categories") return [{ code: "TOURS", name: "Tours" }];
  if (p === "/api/partner/catalog") return { items: [{ id: "product-0", code: "TOUR", bookingUnit: "PER_PERSON", serviceLocation: "Cairo", durationMinutes: 240, bookingCutoffMinutes: 0, guideLanguages: ["en"], guideSchedules: [], category: { code: "TOURS", name: "Tours" }, content: { name: "Fixture tour", shortDescription: "Fixture description", highlights: [], included: [], notIncluded: [], pickupInformation: null, cancellationCopy: null }, coverImage: null, ageBands: [], prices: [{ chargeUnit: "ADULT", amount: "90.00", currencyCode: "USD" }], componentPrices: [], options: [], ...state.patch }], total: 1, nextCursor: null };
  return [];
}
window.fetch = async (input, init = {}) => {
  const url = new URL(String(input), location.origin), method = init.method ?? "GET", body = init.body ? JSON.parse(String(init.body)) : null;
  if (url.origin !== location.origin) throw new Error("External fixture requests blocked.");
  state.requests.push({ path: url.pathname + url.search, method, body });
  if (url.pathname === state.heldPath) await new Promise<void>(resolve => state.held.push(resolve));
  const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
  if (method !== "GET") {
    if (state.failWrite) return json({ message: "Fixture write conflict." }, 409);
    if (url.pathname.startsWith("/api/platform/finance/payment-methods/")) {
      if (body.expectedUpdatedAt !== (state.patch["updatedAt"] ?? instant)) {
        return json({ error: "PAYMENT_METHOD_VERSION_CONFLICT", message: "A concurrent edit changed this payment method." }, 409);
      }
      if (state.patch["requiresReference"] && !body.requiresReference && !body.auditReason) {
        return json({ error: "PAYMENT_METHOD_AUDIT_REASON_REQUIRED", message: "Provide an audit reason." }, 409);
      }
    }
    if (url.pathname === "/api/platform/partners/export") {
      return new Response("Fixture CSV", { headers: { "content-type": "text/csv", "x-total-count": String(body.ids.length) } });
    }
    if (url.pathname.endsWith("/pickup-assignment")) { const id = url.pathname.split("/").at(-2)!; const old = pickup(id); if (body.expectedVersion !== old.version) return json({ message: "Fixture version conflict." }, 409); state.pickups[id] = { ...body, version: Number(old.version) + 1, pickupAssignedAt: instant }; state.pickupHistory.unshift({ id: "pickup-event-" + state.pickupHistory.length, reason: body.reason, createdAt: instant, before: { pickupLocalTime: old.pickupLocalTime, pickupPartnerNote: old.pickupPartnerNote, pickupInternalNote: old.pickupInternalNote, pickupAssignedAt: old.pickupAssignedAt }, after: { pickupLocalTime: body.pickupLocalTime, pickupPartnerNote: body.pickupPartnerNote, pickupInternalNote: body.pickupInternalNote, pickupAssignedAt: instant } }); }
    if (url.pathname.endsWith("/actions")) state.disputeStatus = mode === "partner" ? "UNDER_REVIEW" : "RESOLVED";
    if (url.pathname.endsWith("/read")) state.notificationRead = true;
    state.wrote = true;
    return json({ data: url.pathname.endsWith("/pickup-assignment") ? { ...pickup(url.pathname.split("/").at(-2)!), partnerNotified: state.patch["partnerNotified"] ?? true, publicDetailsChanged: state.patch["publicDetailsChanged"] ?? true } : {} });
  }
  if (state.failRead || state.failAfterWrite && state.wrote) return json({ message: "Fixture read failure." }, 503);
  if (url.pathname.endsWith("/pickup-desk") && url.searchParams.get("cursor") && url.searchParams.get("cursor") === state.failPickupCursor) return json({ message: "Fixture additional bookings failure." }, 503);
  if (url.pathname === "/api/partner/catalog" && Number(url.searchParams.get("pageSize")) > 50) return json({ message: "Invalid catalog page." }, 400);
  return json({ data: data(url) });
};
createRoot(document.getElementById("root")!).render(<LocalizationProvider initialLocale={locale} initialDirection={direction} initialBootstrap={bootstrap}><ToastProvider>
  {scenario === "pickup" ? (
    <p>Pickup is managed in Bookings.</p>
  ) : scenario === "audit" ? (
    <AuditCenterWorkspace />
  ) : scenario === "disputes" ? (
    <DisputeWorkspace mode={mode} />
  ) : scenario === "partners" || scenario === "partner-export" ? (
    <PartnerManagement />
  ) : scenario === "partner-overview" ? (
    <PartnerCompanyOverview />
  ) : scenario === "payment-methods" ? (
    <PaymentMethodManagement />
  ) : scenario === "catalog" ? (
    <PartnerProductCatalog />
  ) : scenario === "readiness" ? (
    <ReadinessDashboardWorkspace />
  ) : (
    <NotificationWorkspace />
  )}
</ToastProvider></LocalizationProvider>);
