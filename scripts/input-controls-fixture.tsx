import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { LocalizationProvider } from "@/components/localization-provider";
import { DateInput } from "@/components/ui/date-input";
import { Select } from "@/components/ui/select";
import { SearchInput } from "@/components/ui/search-input";
import { ExtraServiceSelection } from "@/components/extra-service-selection";
import { BookingInputFixture, installBookingInputFetch } from "./booking-input-fixture";
import { WorkspaceInputFixture, installWorkspaceInputFetch } from "./workspace-input-fixture";
import { NumericDraftInput } from "@/components/ui/numeric-draft-input";
import { ToastProvider } from "@/components/ui/toast";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SavedRefreshFixture, installSavedRefreshFetch } from "./saved-refresh-fixture";

const lang = new URLSearchParams(location.search).get("locale") === "ar" ? "ar" : "en";
const fixtureCase = new URLSearchParams(location.search).get("case");
const bootstrap = { locale: lang, defaultLocale: lang, direction: lang === "ar" ? "RTL" as const : "LTR" as const,
  languages: [{ code: lang, name: lang, nativeName: lang, direction: lang === "ar" ? "RTL" as const : "LTR" as const, isDefault: true }], messages: {}, templates: [] };
window.fetch = async () => new Response(JSON.stringify({ data: bootstrap }), { headers: { "content-type": "application/json" } });
const workspaceCase = ["booking", "bookings-list", "products", "approvals", "finance"].includes(fixtureCase ?? "");
if (workspaceCase) installWorkspaceInputFetch();
else if (fixtureCase === "saved-read" || fixtureCase === "saved-callback") installSavedRefreshFetch();
else if (fixtureCase) installBookingInputFetch();
Object.assign(window, { published: [] as string[], dateChanges: [] as string[], formatterCalls: 0 });
const originalFormat = Intl.DateTimeFormat;
Intl.DateTimeFormat = new Proxy(originalFormat, { construct(target, args) {
  (window as unknown as { formatterCalls: number }).formatterCalls++;
  return Reflect.construct(target, args);
} });

function Fixture() {
  const [date, setDate] = useState("2030-10-10");
  const [departure, setDeparture] = useState("09:00");
  const [sibling, setSibling] = useState("");
  const [selection, setSelection] = useState("a");
  const [extraOption, setExtraOption] = useState(false);
  const [search, setSearch] = useState("");
  const [reset, setReset] = useState(0);
  const [selectedIds, setSelectedIds] = useState<string[]>(["extra"]);
  const [quantities, setQuantities] = useState<Record<string, number>>({ extra: 1 });
  const [count, setCount] = useState(2);
  const [bytes, setBytes] = useState(1048576);
  const [minutes, setMinutes] = useState(60);
  const [advance, setAdvance] = useState<number | null>(30);
  return <LocalizationProvider initialLocale={lang} initialDirection={bootstrap.direction} initialBootstrap={bootstrap}><ToastProvider><TooltipProvider delayDuration={180}>
    {fixtureCase === "saved-read" || fixtureCase === "saved-callback" ? <SavedRefreshFixture callback={fixtureCase === "saved-callback"} /> : workspaceCase ? <WorkspaceInputFixture /> : fixtureCase ? <BookingInputFixture schedule={fixtureCase === "schedule"} /> : <>
    <form id="control-form" onSubmit={(event) => {
      event.preventDefault();
      (window as unknown as { submitted: unknown }).submitted = Object.fromEntries(new FormData(event.currentTarget));
    }}>
      <label htmlFor="date">Service date</label>
      <DateInput id="date" name="serviceDate" type="date" required min="2030-10-01" max="2030-12-31" value={date}
        onChange={(event) => {
          setDate(event.target.value); setDeparture("");
          (window as unknown as { dateChanges: string[] }).dateChanges.push(event.target.value);
        }} />
      <output id="canonical">{date}</output><output id="departure">{departure}</output>
      <button type="button" id="reset-date" onClick={() => setDate("2030-11-25")}>Reset date</button>
      <button type="button" id="restore-date" onClick={() => setDate("2030-10-11")}>Restore date</button>
      <label htmlFor="sibling">Sibling text</label><input id="sibling" value={sibling} onChange={(event) => setSibling(event.target.value)} />
      <label htmlFor="options">Options</label>
      <Select id="options" name="option" aria-label="Options" required value={selection} onChange={(event) => setSelection(event.target.value)}>
        <option value="">Choose one</option><option value="a">Alpha</option><option value="b">Beta</option>
        <option value="b">Duplicate Beta</option><optgroup label="Disabled group" disabled><option value="disabled">Disabled</option></optgroup>
        {extraOption && <option value="c">Charlie</option>}
      </Select>
      <output id="selected">{selection}</output>
      <button type="button" id="add-option" onClick={() => setExtraOption(true)}>Add option</button>
      <button type="submit" id="submit">Submit</button>
    </form>
    <form id="uncontrolled-form">
      <DateInput id="uncontrolled-date" name="resetDate" defaultValue="2030-10-12" />
      <Select id="uncontrolled-select" name="resetOption" defaultValue="b" aria-label="Reset options"><option value="a">Alpha</option><option value="b">Beta</option></Select>
      <button type="reset" id="reset-form">Reset form</button>
    </form>
    <DateInput id="time" type="time" defaultValue="09:30" />
    <DateInput id="datetime" type="datetime-local" defaultValue="2030-10-10T09:30" />
    <DateInput id="disabled-date" type="date" disabled value="2030-10-10" />
    <DateInput id="readonly-date" type="date" readOnly value="2030-10-10" />
    <SearchInput id="search" aria-label="Search" value={search} resetKey={reset} maxLength={100} onValueChange={(next) => {
      setSearch(next); (window as unknown as { published: string[] }).published.push(next);
    }} />
    <output id="query">{search}</output>
    <button id="reset-search" onClick={() => { setSearch(""); setReset((value) => value + 1); }}>Clear search</button>
    <ExtraServiceSelection choices={[{ id: "extra", label: "Equipment", extraPricingUnit: "PER_UNIT", minQuantity: 1, maxQuantity: 10000 }]}
      selectedIds={selectedIds} quantities={quantities} onChange={(ids, next) => { setSelectedIds(ids); setQuantities(next); }} />
    <output id="quantity">{quantities["extra"] ?? "unset"}</output>
    <button id="reset-quantity" onClick={() => setQuantities({ extra: 77 })}>Reset quantity</button>
    <button id="restore-quantity" onClick={() => setQuantities({ extra: 12 })}>Restore quantity</button>
    <form id="numeric-form" onSubmit={event => { event.preventDefault(); (window as unknown as { numericSubmitted: unknown }).numericSubmitted = Object.fromEntries(new FormData(event.currentTarget)); }}>
      <NumericDraftInput id="count-draft" name="count" required min={0} max={5} step={1} value={count}
        toCanonical={value => Math.min(5, Math.max(0, value))} onValueChange={setCount} />
      <output id="count-value">{String(count)}</output>
      <NumericDraftInput id="byte-draft" name="megabytes" min={0.1} max={20} step={0.1} value={bytes}
        formatValue={value => String(Number((value / 1048576).toFixed(2)))} toCanonical={value => Math.round(value * 1048576)} onValueChange={setBytes} />
      <output id="byte-value">{bytes}</output>
      <NumericDraftInput id="lead-draft" min={0} step="any" value={minutes} formatValue={value => String(value / 60)}
        toCanonical={value => Math.round(value * 60)} onValueChange={setMinutes} />
      <output id="lead-value">{minutes}</output>
      <NumericDraftInput id="advance-draft" min={1} value={advance} onValueChange={setAdvance} onClear={() => setAdvance(null)} />
      <output id="advance-value">{String(advance)}</output>
      <button type="submit" id="numeric-submit">Submit numbers</button>
      <button type="reset" id="numeric-reset">Reset numbers</button>
    </form>
    <button id="numeric-external-reset" onClick={() => setCount(4)}>External reset</button>
    <button id="numeric-external-restore" onClick={() => setCount(2)}>External restore</button>
    </>}
  </TooltipProvider></ToastProvider></LocalizationProvider>;
}
let strictEffectRuns = 0;
function StrictReplayProbe() {
  useEffect(() => { Object.assign(window, { strictEffectRuns: ++strictEffectRuns }); }, []);
  return null;
}
createRoot(document.getElementById("root")!).render(new URLSearchParams(location.search).has("strict")
  ? <StrictMode><Fixture /><StrictReplayProbe /></StrictMode> : <Fixture />);
