import { useState } from "react";
import { createRoot } from "react-dom/client";
import { WhatsAppInput } from "@/components/whatsapp-input";
import { BookingTagsPicker } from "@/components/booking-tags-picker";
import { BookingCancellationPanel } from "@/components/booking-cancellation-panel";
import { BookingStatus } from "@/components/booking-table";
import { LocalizationProvider } from "@/components/localization-provider";
import { ConfirmationProvider } from "@/components/confirmation-provider";
import { ToastProvider } from "@/components/ui/toast";
import { TooltipProvider } from "@/components/ui/tooltip";

const scenario = new URLSearchParams(location.search).get("case") ?? "phones";
const state = { requests: [] as { path: string; method: string; body: any }[],
  booking: { id: "booking-1", version: 1, approvalStatus: "CONFIRMED", exceptionStatus: scenario === "active" ? "NONE" : "CANCELLED", completionStatus: "NOT_READY",
    adultCount: 1, childCount: 0, infantCount: 0, passengers: [], serviceStartsAt: new Date(Date.now() - 3600000).toISOString(), serviceEndsAt: new Date(Date.now() + 7200000).toISOString() },
  cases: scenario === "active" ? [] : [{ id: "case-1", status: "APPLIED", finalAmount: "50.00", proposedAmount: "50.00", currencyCode: "USD", requestNote: "Original cancellation request.", decisionReason: "Administrator initially cancelled this booking.", requestedAt: new Date().toISOString(), automatic: false }],
  revisions: [] as any[], malformed: false,
};
Object.assign(window, { workflow: state });
window.fetch = async (input, init = {}) => {
  const url = new URL(String(input), location.origin), path = url.pathname, method = init.method ?? "GET";
  if (url.origin !== location.origin) throw Error("External fixture requests are blocked.");
  const body = init.body ? JSON.parse(String(init.body)) : null; state.requests.push({ path, method, body });
  let data: unknown = [];
  if (path.endsWith("/status-context")) data = { bookingId:"booking-1",bookingVersion:state.booking.version,currentStatus:"CANCELLED",officialReference:"FP-2099-1",serviceDate:"2099-10-10",serviceStartsAt:state.booking.serviceStartsAt,serviceEndsAt:state.booking.serviceEndsAt,canCorrectStatus:true,canRequestRestoration:false,allowedStatusTargets:["CONFIRMED","CANCELLED"],currencyCode:"USD",cases:[{id:"case-1",full:true,remainingEntitlement:"100.00",remainingFee:"20.00",travelers:[{key:"case-1:adultCount:0",age:"adultCount"}]}],requests:[],corrections:[] };
  else if (path.endsWith("/booking-tags")) data = [{ id: "vip", label: "VIP", isActive: true }];
  else if (method === "GET" && path.endsWith("/submitted/booking-1")) data = state.booking;
  else if (method === "GET" && path.endsWith("/exception-history")) data = state.cases;
  else if (method === "GET" && path.endsWith("/cancellation-revisions")) data = state.revisions;
  else if (method === "GET" && path.endsWith("/restore")) data = { missing: [{ key: "document:passport:0", title: "Passport", kind: "DOCUMENT", passengerSlotLabel: "Adult 1" }] };
  else if (method === "GET" && path.endsWith("/exception-preview")) data = { proposedCharge: "50.00", confirmedB2bEntitlement: "100.00", currencyCode: "USD", automaticallyFree: false, bookingVersion: state.booking.version, counts: { adultCount: 1, childCount: 0, infantCount: 0 } };
  else if (method === "POST" && path.endsWith("/cancellation-review")) {
    const finalFee = body.fee.mode === "CUSTOM" ? body.fee.value : "50.00";
    data = { bookingId:"booking-1", bookingVersion:state.booking.version, mode:body.mode, caseId:body.caseId ?? null,
      caseStatus:body.mode === "REVISE" ? "APPLIED" : null, currencyCode:"USD", unitsPerUsd:"1.00000000",
      counts:{adultCount:1,childCount:0,infantCount:0}, entitlement:"100.00", policyFee:"50.00", finalFee,
      valueReleased:(100-Number(finalFee)).toFixed(2), retainedConsumedAmount:"0.00", previousFee:body.mode === "REVISE" ? "50.00" : null,
      fingerprint:"fixture-review", expiresAt:new Date(Date.now()+300000).toISOString(), reviewToken:"fixture-reviewed-cancellation-token" };
  }
  else if (method === "POST" && path.endsWith("/cancellation-revisions")) {
    const item = state.cases.find(item => item.id === body.caseId)!, before = { cancellation: { ...item } }; item.finalAmount = body.fee.value; item.decisionReason = body.reason; item.status = "OVERRIDDEN";
    state.booking.version++; data = { id: body.requestId, caseId: item.id, action: "FEE_EDIT", reason: body.reason, before, after: { cancellation: { ...item } }, actor: { name: "Admin" }, createdAt: new Date().toISOString() }; state.revisions.push(data);
  } else if (method === "POST" && path.endsWith("/restore")) {
    state.booking.exceptionStatus = "NONE"; state.booking.version++; state.cases.find(item => item.id === body.caseId)!.status = "RESTORED";
    data = { id: body.requestId, caseId: body.caseId, action: "RESTORE", reason: body.reason, actor: { name: "Admin" }, createdAt: new Date().toISOString() }; state.revisions.push(data);
  } else if (method === "POST" && path.endsWith("/cancellation-request")) {
    data = { id: "request-1", status: "PENDING", finalAmount: null, proposedAmount: "50.00", currencyCode: "USD", requestNote: body.note, decisionReason: null, requestedAt: new Date().toISOString(), automatic: false }; state.cases.push(data as any);
  }
  return new Response(JSON.stringify({ data }), { headers: { "content-type": "application/json" } });
};
function Phones() {
  const [phone, setPhone] = useState(""), [notes, setNotes] = useState(""), [ids, setIds] = useState<string[]>([]), [custom, setCustom] = useState<string[]>([]);
  return <form id="phone-form" onSubmit={event => { event.preventDefault(); Object.assign(window, { submittedPhones: Object.fromEntries(new FormData(event.currentTarget)) }); }}>
    <label htmlFor="new-phone">New phone</label><WhatsAppInput id="new-phone" value={phone} onChange={setPhone} name="newPhone" />
    <label htmlFor="saved-phone">Saved phone</label><WhatsAppInput id="saved-phone" defaultValue="+201234567890" name="savedPhone" />
    <BookingTagsPicker mode="partner" ids={ids} custom={custom} notes={notes} onNotesChange={setNotes} onChange={(next, values) => { setIds(next); setCustom(values); }} />
    <output id="notes-result">{notes} {ids.join(",")} {custom.join(",")}</output><button type="submit">Submit phones</button>
  </form>;
}
function StatusNav() {
  const [openedPopup, setOpenedPopup] = useState(false);
  const sampleRow = {
    id: "booking-99",
    officialReference: "FP-2099-99",
    approvalStatus: "CONFIRMED",
    exceptionStatus: "NONE",
    completionStatus: "NOT_READY",
    exceptionCase: { id: "case-99", status: "PENDING", kind: "CANCELLATION" },
    isPartiallyCancelled: true,
  } as any;
  return <div>
    <div id="status-box">
      <BookingStatus row={sampleRow} mode="platform" onOpenCancellation={() => setOpenedPopup(true)} />
    </div>
    <div id="action-box">
      <button type="button" onClick={() => setOpenedPopup(true)}>Action Cancellation</button>
    </div>
    {openedPopup && <div id="cancellation-popup">Cancellation popup opened</div>}
  </div>;
}
const bootstrap = { locale: "en", defaultLocale: "en", direction: "LTR" as const,
  languages: [{ code: "en", name: "English", nativeName: "English", direction: "LTR" as const, isDefault: true }], messages: {}, templates: [] };
createRoot(document.getElementById("root")!).render(<LocalizationProvider initialLocale="en" initialDirection="LTR" initialBootstrap={bootstrap}><ToastProvider><TooltipProvider delayDuration={180}><ConfirmationProvider>
  {scenario === "phones" ? <Phones /> : scenario === "status-nav" ? <StatusNav /> : <BookingCancellationPanel base={`/api/${scenario === "active" ? "partner" : "platform"}/bookings`} bookingId="booking-1" mode={scenario === "active" ? "partner" : "platform"} />}
</ConfirmationProvider></TooltipProvider></ToastProvider></LocalizationProvider>);
