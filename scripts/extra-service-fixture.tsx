import { useState } from "react";
import { createRoot } from "react-dom/client";
import { LocalizationProvider } from "@/components/localization-provider";
import { ConfirmationProvider } from "@/components/confirmation-provider";
import { ProductExtraServicesManagement } from "@/components/product-extra-services-management";
import { ExtraServiceSelection, type ExtraPassengerQuantities } from "@/components/extra-service-selection";
import { BookingCancellationPanel } from "@/components/booking-cancellation-workspace";
import { extraServiceDefaults, uiMessageId } from "@fourth-piramida/localization";
const params = new URLSearchParams(location.search), locale = params.get("locale") ?? "en", direction = locale === "ar" ? "RTL" as const : "LTR" as const;
document.documentElement.dir = direction.toLowerCase(); document.documentElement.classList.toggle("dark", params.has("dark"));
const bootstrap = { locale, defaultLocale: "en", direction, languages: [{ code: locale, name: locale, nativeName: locale, direction, isDefault: true }], messages: Object.fromEntries(Object.entries(extraServiceDefaults(locale)).map(([source, value]) => [uiMessageId(source), value])), templates: [] };
const id = "00000000-0000-4000-8000-000000000001", productId = "00000000-0000-4000-8000-000000000002", partnerId = "00000000-0000-4000-8000-000000000003";
const service = { id, version: 0, label: "Lunch upgrade", description: "Choose lunch for selected guests", amount: null, pricingUnit: "PER_PASSENGER", passengerPrices: { ADULT: "10.00", CHILD: "5.00", INFANT: "0.00" }, isActive: true, partnerSelectable: true, eligibleAdults: true, eligibleChildren: true, eligibleInfants: true, minQuantity: 1, maxQuantity: 5, sortOrder: 0 };
const state = { services: params.has("empty") ? [] as typeof service[] : [service], requests: [] as { path: string; method: string; body: Record<string, any> }[], archiveFailure: false, massOptions: false, history: [] as { id: string; unit: string; amount: string; effectiveTo: string | null }[] };
Object.assign(window, { extraState: state });
window.fetch = async (request, init) => {
  const url = new URL(typeof request === "string" ? request : request instanceof URL ? request.href : request.url, location.origin), path = url.pathname, method = init?.method ?? "GET", body = init?.body ? JSON.parse(String(init.body)) : {};
  state.requests.push({ path, method, body }); let data: unknown = {};
  const response = (data: unknown, status = 200) => new Response(JSON.stringify(status < 300 ? { data } : { message: data }), { status, headers: { "content-type": "application/json" } });
  if (path.includes("localization")) data = bootstrap;
  else if (path.endsWith("/pricing/partners")) data = [{ id: partnerId, legalName: "Partner One", displayName: null, status: "ACTIVE" }];
  else if (path.endsWith("/history")) data = { partnerPrices: state.history };
  else if (method === "PUT" && path.includes("/partner-prices/")) {
    data = { id, version: ++state.services[0]!.version };
    state.history = Object.entries(body.prices).filter(([, amount]) => amount !== null).map(([unit, amount]) => ({ id: unit, unit, amount: Number(amount).toFixed(2), effectiveTo: null }));
  } else if (path.endsWith("/extra-services") && method === "GET") data = state.services;
  else if (path.endsWith("/extra-services") && method === "POST" || path.includes("/extra-services/") && method === "PUT") {
    if (method === "PUT" && body.version !== state.services[0]?.version) return response("This extra service changed. Reload before saving.", 409);
    const input = method === "POST" ? body : body.service;
    const next = { ...service, ...input, id, amount: input.amount !== undefined ? Number(input.amount).toFixed(2) : null,
      passengerPrices: Object.fromEntries(Object.entries(input.passengerPrices ?? {}).map(([age, amount]) => [age, Number(amount).toFixed(2)])), version: method === "POST" ? 0 : body.version + 1 };
    state.services = [next]; data = { id, version: next.version };
  } else if (path.includes("/extra-services/") && method === "DELETE") {
    if (state.archiveFailure) return response("This extra service changed. Reload before saving.", 409);
    state.services[0] = { ...state.services[0]!, isActive: false, version: state.services[0]!.version + 1 }; data = { id, version: state.services[0]!.version, isActive: false, retainedForHistory: true };
  } else if (path.endsWith("/exception-history")) data = [];
  else if ((path.endsWith("/exception-preview") || path.endsWith("/cancellation-preview"))) {
    const selection = (method === "POST" ? body.selection : JSON.parse(url.searchParams.get("selection") ?? "{}")).travelerOrdinals as number[];
    const canceled = { adultCount: selection.filter(n => n < 4).length, childCount: selection.filter(n => n >= 4 && n < 6).length, infantCount: selection.filter(n => n >= 6).length };
    const total = { adultCount: 4, childCount: 2, infantCount: 2 }, bought = { adultCount: 2, childCount: 1, infantCount: 1 }, min = { ...bought }, max = { ...bought };
    for (const key of ["adultCount", "childCount", "infantCount"] as const) { min[key] = Math.max(0, bought[key] - (total[key] - canceled[key])); max[key] = Math.min(bought[key], canceled[key]); }
    const explicit = method === "POST" ? body.extraServiceCancellations : JSON.parse(url.searchParams.get("extraServiceCancellations") ?? "null"), quantities = explicit?.[id] ?? min;
    const needsSelection = !explicit?.[id] && Object.keys(min).some(key => min[key as keyof typeof min] !== max[key as keyof typeof max]);
    const ids = state.massOptions ? Array.from({ length: 100 }, (_, index) => "00000000-0000-4000-8000-" + String(index + 1).padStart(12, "0")) : [id];
    data = { proposedCharge: "0.00", confirmedB2bEntitlement: "60.00", currencyCode: "USD", automaticallyFree: true, bookingVersion: 1, counts: canceled,
      extraServiceOptions: ids.map(id => ({ id, label: service.label, min, max, quantities: explicit?.[id] ?? quantities, needsSelection })), needsExtraServiceSelection: needsSelection, extraServiceCancellations: Object.fromEntries(ids.map(id => [id, explicit?.[id] ?? quantities])) };
  } else if (path.endsWith("/cancellation-review")) {
    data = { bookingId: "booking-1", bookingVersion: 1, caseId: body?.caseId ?? null, currencyCode: "USD", unitsPerUsd: "1.00000000",
      counts: { adultCount: 1, childCount: 0, infantCount: 0 }, entitlement: "60.00", policyFee: "0.00", finalFee: "0.00",
      valueReleased: "60.00", retainedConsumedAmount: "0.00", previousFee: null, reviewToken: "reviewed-cancellation-token-fixture-valid", expiresAt: new Date(Date.now() + 300000).toISOString() };
  } else if (path.endsWith("/cancellation-request")) data = { id: "case-1" };
  else if (path.includes("/submitted/")) data = { id: "booking-1", version: 1, approvalStatus: "CONFIRMED", exceptionStatus: "NONE", completionStatus: "NOT_READY", adultCount: 4, childCount: 2, infantCount: 2, serviceStartsAt: "2099-10-23T09:00:00Z", serviceEndsAt: "2099-10-23T11:00:00Z", passengers: [] };
  return response(data);
};
function Selection() {
  const [selectedIds, setSelected] = useState<string[]>([]), [participants, setParticipants] = useState<ExtraPassengerQuantities>({});
  const counts = params.has("reduced") ? { adultCount: 1, childCount: 2, infantCount: 2 } : { adultCount: 4, childCount: 2, infantCount: 2 };
  const values = participants[id], ages = [["ADULT", "adultCount", 10], ["CHILD", "childCount", 5], ["INFANT", "infantCount", 0]] as const;
  const lines = values ? ages.filter(([, key]) => values[key] > 0).map(([unit, key, amount]) => ({ choiceId: id, label: service.label, chargeUnit: unit, quantity: values[key], amountUsd: amount.toFixed(2), totalUsd: (values[key] * amount).toFixed(2) })) : [];
  return <ExtraServiceSelection choices={[{ ...service, extraPricingUnit: "PER_PASSENGER", prices: ages.map(([unit, , amount]) => ({ unit, amount: amount.toFixed(2) })) }]} selectedIds={selectedIds} quantities={{}} passengerQuantities={participants} counts={counts} lines={lines} onChange={(ids, _quantities, values) => { setSelected(ids); setParticipants(values); Object.assign(window, { selection: values }); }} />;
}
createRoot(document.getElementById("root")!).render(<LocalizationProvider initialLocale={locale} initialDirection={direction} initialBootstrap={bootstrap}><ConfirmationProvider>
  {params.has("selection") ? <Selection /> : params.has("cancellation") ? <BookingCancellationPanel base="/api/partner/bookings" bookingId="booking-1" mode="partner" /> : <ProductExtraServicesManagement productId={productId} />}
</ConfirmationProvider></LocalizationProvider>);
