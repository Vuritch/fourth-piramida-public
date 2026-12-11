import { createRoot } from "react-dom/client";
import { useState } from "react";
import { ProductPartnerAccessManagement } from "@/components/product-partner-access-management";
import { LocalizationProvider } from "@/components/localization-provider";
import { Input } from "@/components/ui/input";
import { usePartnerBookingDates } from "@/lib/use-partner-booking-dates";
import { evaluatePartnerDateAccess, type PartnerDateRule } from "@fourth-piramida/access";
const productId = "10000000-0000-4000-8000-000000000001",
  groupId = "10000000-0000-4000-8000-000000000002",
  partnerId = "10000000-0000-4000-8000-000000000003";
const initial: PartnerDateRule = {
  effect: "ALLOW",
  targets: [{
    target: "GROUP",
    groupId,
    partnerCompanyId: null,
    name: "Poland group"
  }],
  scheduleType: "WEEKLY",
  weekdays: [0],
  dates: [],
  extraDates: [],
  startDate: null,
  endDate: null
};
const state = {
  mode: "RESTRICTED",
  rules: [initial],
  writes: [] as unknown[],
  failDates: false,
  failSave: false,
  previewBodies: [] as unknown[]
};
Object.assign(window, {
  dateRulesTest: state
});
window.fetch = async (input, init) => {
  const url = new URL(String(input), location.origin),
    path = url.pathname;
  let data: unknown = [];
  if (path.endsWith("/access") && init?.method === "PUT") {
    if (state.failSave) return new Response(JSON.stringify({
      message: "This tour changed. Reload access rules before saving."
    }), {
      status: 409
    });
    const body = JSON.parse(String(init.body));
    state.writes.push(body);
    state.mode = body.mode;
    state.rules = body.rules;
    data = {
      saved: true,
      version: "2026-10-24T01:00:01.000Z"
    };
  } else if (path.endsWith("/access")) data = {
    mode: state.mode,
    rules: state.rules,
    version: "2026-10-24T01:00:00.000Z"
  };else if (path.endsWith("/access/preview") || path.endsWith("/booking-dates")) {
    if (state.failDates) return new Response(JSON.stringify({
      message: "Available dates could not be loaded."
    }), {
      status: 503
    });
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    if (body) state.previewBodies.push(body);
    const from = body?.serviceFrom ?? url.searchParams.get("serviceFrom")!,
      to = body?.serviceTo ?? url.searchParams.get("serviceTo")!;
    const days = [];
    for (let stamp = Date.parse(from); stamp <= Date.parse(to); stamp += 86400000) {
      const date = new Date(stamp).toISOString().slice(0, 10);
      const access = evaluatePartnerDateAccess(body?.access.mode ?? state.mode, body?.access.rules ?? state.rules, partnerId, [groupId], date);
      days.push({
        date,
        bookable: access.allowed,
        reason: access.reason
      });
    }
    data = {
      serviceFrom: from,
      serviceTo: to,
      timeZone: "Africa/Cairo",
      days
    };
  } else if (path.includes("/partner-groups")) data = {
    items: [{
      id: groupId,
      name: "Poland group"
    }],
    selected: null,
    nextCursor: null,
    total: 1
  };else if (path.endsWith("/partners/lookup")) data = {
    items: [{
      id: partnerId,
      legalName: "Polish Agency A",
      displayName: "Agency A"
    }],
    selected: null,
    nextCursor: null,
    total: 1
  };
  return new Response(JSON.stringify({
    data
  }), {
    headers: {
      "content-type": "application/json"
    }
  });
};
function BookingDateFixture() {
  const [date, setDate] = useState(""),
    dates = usePartnerBookingDates("/api/partner/bookings", productId, "", date, true);
  return <div className="space-y-3"><label htmlFor="test-booking-date">Service date</label><Input id="test-booking-date" type="date" value={date} onChange={event => setDate(event.target.value)} isDateAllowed={dates.allowed} dateUnavailableReason={dates.reason} dateAvailabilityLoading={dates.loading} onCalendarMonthChange={dates.onMonthChange} /><button type="button" disabled={!dates.selectedDay?.bookable}>Continue booking</button>{dates.selectedDay && <p role="status">{dates.selectedDay.reason}</p>}{dates.error && <button onClick={dates.retry}>Retry available dates</button>}<button type="button" onClick={() => {
      state.failDates = true;
      dates.retry();
    }}>Simulate outage</button></div>;
}
function EmbeddedAdminFixture() {
  const [dirty, setDirty] = useState(false);
  return <><ProductPartnerAccessManagement productId={productId} embedded onDirtyChange={value => setDirty(value)} onSaved={() => setDirty(false)} /><button type="button" disabled={!dirty} onClick={() => { const form = document.getElementById("product-partner-access-form") as HTMLFormElement & { __submitAsync: () => Promise<boolean> }; void form.__submitAsync(); }}>Save changes</button></>;
}
const bootstrap = {
  locale: "en",
  defaultLocale: "en",
  direction: "LTR" as const,
  languages: [{
    code: "en",
    name: "English",
    nativeName: "English",
    direction: "LTR" as const,
    isDefault: true
  }],
  messages: {},
  templates: []
};
createRoot(document.getElementById("root")!).render(<LocalizationProvider initialLocale="en" initialDirection="LTR" initialBootstrap={bootstrap}><main className="mx-auto max-w-3xl space-y-4 p-5"><h1 className="text-lg font-bold">Partner access</h1>{new URLSearchParams(location.search).has("booking") ? <BookingDateFixture /> : new URLSearchParams(location.search).has("embedded") ? <EmbeddedAdminFixture /> : <ProductPartnerAccessManagement productId={productId} />}</main></LocalizationProvider>);
