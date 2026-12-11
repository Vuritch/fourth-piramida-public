import { useState } from "react";
import { createRoot } from "react-dom/client";
import { ApprovalQueueWorkspace } from "@/components/approval-queue-workspace";
import { BookingAmendmentPanel } from "@/components/booking-amendment-panel";
import { BookingTable } from "@/components/booking-table";
import { EditorDialog } from "@/components/editor-dialog";
import { LocalizationProvider } from "@/components/localization-provider";
import { ConfirmationProvider } from "@/components/confirmation-provider";
import { ToastProvider } from "@/components/ui/toast";
import { TooltipProvider } from "@/components/ui/tooltip";

const scenario = new URLSearchParams(location.search).get("case") ?? "waiting";
const mode = new URLSearchParams(location.search).get("mode") === "platform" ? "platform" : "partner";
const approvalScenario = scenario === "approval";
const waitingScenario = ["waiting", "table", "approval"].includes(scenario);
const booking = { id: "booking-1", version: 1, officialReference: "FP-2099-1", partnerCompanyId: "partner-1", businessRulesVersion: 2, approvalStatus: waitingScenario ? "SUBMITTED" : "CONFIRMED",
  submittedAt: waitingScenario ? "2099-09-01T09:00:00Z" : null, createdAt: "2099-09-01T08:00:00Z", updatedAt: "2099-09-01T09:00:00Z", latestPartnerUpdate: null, lifecycleEvents: [] as { toStatus: string; duplicateAcknowledged?: boolean }[], capacityReservation: { status: "HELD" },
  canEditBeforeConfirmation: waitingScenario, hasConfirmedCommitment: !waitingScenario, hasPendingAmendment: scenario === "pending",
  completionStatus: scenario === "completed" ? "COMPLETED" : "NOT_COMPLETED", exceptionStatus: scenario === "cancelled" ? "CANCELLED" : "NONE",
  serviceStartsAt: waitingScenario ? null : "2099-10-10T06:00:00Z", editClosesAt: "2099-10-10T06:00:00Z", serviceEndsAt: "2099-10-10T10:00:00Z",
  productId: "product-1", serviceDate: "2099-10-10", departureLocalTime: "09:00", guestLanguageCode: "en", adultCount: 2, childCount: 0, infantCount: 0,
  leadGuestName: "Original leader", leadGuestPhone: "+201000000000", leadGuestEmail: null, requestedCapacityUnits: null, promotionCode: null,
  pickupHotelName: "Original hotel", roomNumber: "101", notes: null, partnerReference: "TEST", customerCollectionMode: "PARTNER", customerCurrencyCode: "USD",
  expectedFpCollectionAmount: null, selectedOptionChoiceIds: [], selectedOptionQuantities: {}, passengers: [], tagIds: [], customTags: [], settlementCurrencyCode: "GBP",
  commercialSnapshot: waitingScenario ? null : { settlementAmount: "180.00", settlementCurrencyCode: "GBP" } };
const initialRequest = { id: "request-1", bookingVersion: 1, status: "PENDING", proposedFields: { adultCount: 3, pickupHotelName: "Requested hotel" },
  proposedQuote: null, requestedByName: "Partner", requestedAt: "2099-09-01T09:00:00Z", requestReason: "Correct the guest count and hotel", decisionReason: null as string | null };
const quote = { quoteToken: "a".repeat(64), lines: [{ kind: "BASE", code: "adult", label: "Adults", quantity: 2, amountUsd: "100.00", totalUsd: "200.00", source: "GLOBAL_BASE" }],
  baseUsdAmount: "200.00", addonUsdAmount: "0.00", discountUsdAmount: "0.00", finalUsdAmount: "200.00", settlementCurrencyCode: "GBP", settlementAmount: "180.00", fx: { unitsPerUsd: "0.90000000" }, promotion: null };
const state = { booking, amendments: scenario === "pending" ? [initialRequest] : [], requests: [] as { path: string; method: string; body: Record<string, unknown> | null }[],
  readFailure: new URLSearchParams(location.search).get("readFail") ? "/amendments" : "", afterSaveReadFailure: "", previewFailure: "", saveFailure: "", holdSave: false, held: [] as (() => void)[], saved: 0, dirty: false, busy: false };
Object.assign(window, { partnerEditing: state });
window.fetch = async (input, init = {}) => {
  const url = new URL(String(input), location.origin), path = url.pathname, method = init.method ?? "GET";
  if (url.origin !== location.origin) throw new Error("External fixture requests are blocked.");
  const body = init.body ? JSON.parse(String(init.body)) as Record<string, unknown> : null;
  state.requests.push({ path, method, body });
  const failure = (message: string, status = 503) => new Response(JSON.stringify({ message }), { status, headers: { "content-type": "application/json" } });
  let data: unknown = [];
  if (method === "GET") {
    if (state.readFailure && path.endsWith(state.readFailure)) return failure("The requested booking information could not be loaded.");
    if (path === "/api/platform/bookings/submitted") data = { items: [{ ...state.booking, product: { id: "product-1", name: "Fixture tour" }, partnerCompany: { id: "partner-1", legalName: "Fixture Partner", displayName: null } }], total: 1, nextCursor: null };
    else if (path === "/api/platform/overview") data = { pendingApprovals: 1, urgentApprovals: 0, revisedApprovals: 0, reviewingApprovals: 0, newApprovals: 1 };
    else if (path === "/api/platform/finance/currencies") data = [{ code: "USD", currentRate: { unitsPerUsd: "1.00000000" } }];
    else if (path.endsWith("/drafts/booking-1/quote")) data = quote;
    else if (path.endsWith("/submitted/booking-1/admin-corrections")) data = [];
    else if (path.endsWith("/products/product-1/document-requirements")) data = [];
    else if (path.endsWith("/drafts/booking-1/documents")) data = [];
    else if (path.endsWith("/submitted/booking-1")) data = state.booking;
    else if (path.endsWith("/bookings/list")) data = { drafts: [], submitted: [{ ...state.booking, readinessStatus: "NOT_READY", missingRequirements: [], readinessFreshness: { status: "CURRENT" }, financeStatus: "UNPOSTED", financialPostedAt: null, submittedAt: "2099-09-01T09:00:00Z", exceptionCase: null }],
      products: [{ id: "product-1", name: "Fixture tour" }], partners: [{ id: "partner-1", legalName: "Fixture Partner", displayName: null }], order: ["booking-1"], total: 1, nextCursor: null };
    else if (path.endsWith("/bookings/summary")) data = { total: 1, confirmed: 0, review: 1, changesRequested: 0, draftCount: 0, completed: 0, noShow: 0, cancelled: 0 };
    else if (path.endsWith("/document-context")) data = { requirements: [], confirmed: false, passengerCount: 2, passengerSlots: [{ ordinal: 0, type: "ADULT", label: "Adult 1" }, { ordinal: 1, type: "ADULT", label: "Adult 2" }], partyRevision: 0, canEdit: true };
    else if (path.endsWith("/amendments")) data = state.amendments;
    else if (path.endsWith("/exception-history")) data = scenario === "cancellation" ? [{ id: "cancellation-1", status: "PENDING", kind: "CANCELLATION", requestNote: "Cancel the original request", proposedAmount: "20.00", currencyCode: "GBP" }] : [];
    else if (path.endsWith("/booking-dates")) { const serviceFrom=url.searchParams.get("serviceFrom")!, serviceTo=url.searchParams.get("serviceTo")!; const start=Date.parse(serviceFrom+"T12:00:00Z"), end=Date.parse(serviceTo+"T12:00:00Z"); data={serviceFrom,serviceTo,timeZone:"UTC",days:Array.from({length:Math.round((end-start)/86400000)+1},(_,i)=>({date:new Date(start+i*86400000).toISOString().slice(0,10),bookable:true,reason:"AVAILABLE",departures:["09:00","14:00"]}))}; }
    else if (path.endsWith("/amendment-options")) data = { capacityMode: "UNLIMITED", serviceMode: new URLSearchParams(location.search).has("targetDateOnly") && url.searchParams.get("productId") === "product-2" ? "DATE_ONLY" : "SCHEDULED", defaultDeparture: "09:00", departures: ["09:00", "14:00"], languages: ["en", "pl"], guideLanguageMode: "REQUIRED",
      assignments: [{ languageCode: "en", departureLocalTime: "09:00" }, { languageCode: "pl", departureLocalTime: "14:00" }], bands: [], groups: [] };
    else if (path.endsWith("/lookup")) data = [{ id: "product-1", name: "Fixture tour" }, { id: "product-2", name: "Alternative tour" }];
    else if (path.endsWith("/activity")) data = { items: [], nextCursor: null, asOf: "2099-09-01T09:00:00Z", historyCoverage: {} };
  } else if (path.endsWith("/preview")) {
    if (state.previewFailure === "malformed") data = {};
    else if (state.previewFailure) return failure("Pricing is unavailable. Retry pricing.");
    else data = { quote, currentAmount: "180.00", previewToken: "a".repeat(64) };
  } else {
    if (state.holdSave) await new Promise<void>(resolve => state.held.push(resolve));
    if (state.saveFailure === "conflict") return failure("This request was updated or decided while you were editing.", 409);
    if (state.saveFailure) return failure("The save failed. Your existing booking is unchanged.");
    const fields = body?.["fields"] as Partial<typeof booking>;
    if (path.endsWith("/confirm") || path.endsWith("/reject") || path.endsWith("/request-changes")) {
      if (body?.["expectedVersion"] !== state.booking.version) return failure("The Partner updated this booking. Reload and review the latest details before deciding.", 409);
      data = state.booking;
    }
    else if (path.endsWith("/edit/save")) { Object.assign(state.booking, fields, { approvalStatus: "RESUBMITTED", version: state.booking.version + 1 }); data = state.booking; }
    else if (path.endsWith("/withdraw")) { const prior = state.amendments.find(row => row.status === "PENDING")!; prior.status = "INVALIDATED"; prior.decisionReason = "Partner withdrew the requested changes; confirmed booking unchanged."; state.booking.hasPendingAmendment = false; data = prior; }
    else if (path.endsWith("/revise")) {
      const previous = state.amendments.find(row => row.status === "PENDING")!;
      previous.status = "INVALIDATED";
      const replacement = { ...previous, id: "request-" + (state.saved + 2), status: "PENDING", proposedFields: fields, requestReason: String(body?.["reason"] ?? previous.requestReason) };
      state.amendments.push(replacement as typeof initialRequest); data = replacement;
    } else if (path.endsWith("/apply") && mode === "partner") {
      const proposal = {...initialRequest,id:"requested-correction",proposedFields:fields}; state.amendments.push(proposal as typeof initialRequest); state.booking.hasPendingAmendment=true; data=proposal;
    } else if (path.endsWith("/apply")) { Object.assign(state.booking, fields, { version: state.booking.version + 1 }); data = { id: "correction-1", partnerNotified: true }; }
    else throw new Error("Unexpected fixture write: " + path);
    state.saved++;
    if (state.afterSaveReadFailure) state.readFailure = state.afterSaveReadFailure;
  }
  return new Response(JSON.stringify({ data }), { headers: { "content-type": "application/json" } });
};
function Fixture() {
  const [open, setOpen] = useState(true), [dirty, setDirty] = useState(false), [busy, setBusy] = useState(false);
  const bootstrap = { locale: "en", defaultLocale: "en", direction: "LTR" as const, languages: [{ code: "en", name: "English", nativeName: "English", direction: "LTR" as const, isDefault: true }], messages: {}, templates: [] };
  return <LocalizationProvider initialLocale="en" initialDirection="LTR" initialBootstrap={bootstrap}><ToastProvider><TooltipProvider delayDuration={180}><ConfirmationProvider>
    {approvalScenario ? <ApprovalQueueWorkspace /> : scenario === "table" ? <BookingTable mode={mode} onNewReservation={() => {}} onEditDraft={() => {}} /> : open ? <EditorDialog title="Edit booking" description="Save the latest details for Admin review." dirty={dirty} busy={busy} onClose={() => setOpen(false)}>
      <BookingAmendmentPanel mode={mode} bookingId="booking-1" onDirtyChange={value => { setDirty(value); state.dirty = value; }} onBusyChange={value => { setBusy(value); state.busy = value; }} />
    </EditorDialog> : <p>Editor closed</p>}
  </ConfirmationProvider></TooltipProvider></ToastProvider></LocalizationProvider>;
}
createRoot(document.getElementById("root")!).render(<Fixture />);
