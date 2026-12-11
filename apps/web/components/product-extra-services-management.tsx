"use client";
import { completeSavedCallback } from "@/lib/saved-refresh";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { requestErrorMessage, fetchApiResponse as fetch, readApiData } from "@/lib/api-fetch";
import { T, useT } from "./localization-provider";
import { Button } from "@/components/access-button";
import { Input } from "./ui/input";
import { NumericDraftInput } from "./ui/numeric-draft-input";
import { Badge } from "./ui/badge";
import { ExtraServicePartnerPrices } from "./extra-service-partner-prices";
import { extraAgeTypes, extraPricingHints } from "./extra-service-selection";
import { TabLoadingSkeleton } from "./tab-loading-skeleton";
import { useConfirm } from "./confirmation-provider";
import { DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogRoot, DialogTitle } from "./ui/dialog";
import { Sparkles, Plus, Pencil, Archive, RotateCcw, Save, LoaderCircle } from "lucide-react";

type Unit = keyof typeof extraPricingHints;
export type ManagedExtraService = { id: string; version: number; label: string; description: string | null; localizedLabel?: string; localizedDescription?: string | null; amount: string | null;
  passengerPrices: { ADULT: string | null; CHILD: string | null; INFANT: string | null }; pricingUnit: Unit; isActive: boolean; partnerSelectable: boolean;
  eligibleAdults: boolean; eligibleChildren: boolean; eligibleInfants: boolean; minQuantity: number; maxQuantity: number; sortOrder: number };
const empty = { label: "", description: "", amount: "", passengerPrices: { ADULT: "", CHILD: "", INFANT: "" }, pricingUnit: "PER_BOOKING" as Unit, bookingPricingMode: "AGE_PRICED" as "AGE_PRICED" | "FLAT",
  isActive: true, partnerSelectable: true, eligibleAdults: true, eligibleChildren: true, eligibleInfants: false, minQuantity: 1, maxQuantity: 10000, sortOrder: 0 };
type Form = typeof empty;
const asForm = (service: ManagedExtraService): Form => {
  const hasAgePrices = Boolean(service.passengerPrices && (service.passengerPrices.ADULT || service.passengerPrices.CHILD || service.passengerPrices.INFANT));
  return { ...service, bookingPricingMode: hasAgePrices ? "AGE_PRICED" : "FLAT", description: service.description ?? "", amount: service.amount ?? "",
    passengerPrices: { ADULT: service.passengerPrices.ADULT ?? service.amount ?? "", CHILD: service.passengerPrices.CHILD ?? service.amount ?? "", INFANT: service.passengerPrices.INFANT ?? service.amount ?? "" } };
};
function payload(form: Form) {
  const { amount, passengerPrices, label, isActive, partnerSelectable, eligibleAdults, eligibleChildren, eligibleInfants, minQuantity, maxQuantity, sortOrder, pricingUnit, bookingPricingMode } = form;
  const rest = { label, isActive, partnerSelectable, eligibleAdults, eligibleChildren, eligibleInfants, minQuantity, maxQuantity, sortOrder, pricingUnit };
  const isAgePriced = pricingUnit === "PER_PASSENGER" || (pricingUnit === "PER_BOOKING" && bookingPricingMode === "AGE_PRICED");
  return { ...rest, description: form.description.trim() || null, ...(isAgePriced ?
    { passengerPrices: Object.fromEntries(Object.entries(passengerPrices).filter(([, value]) => value !== "")) } : { amount }) };
}
const validAmount = (value: unknown) => typeof value === "string" && /^\d+\.\d{2}$/.test(value);

export function ProductExtraServicesManagement({ productId, disabled = false, onDirtyChange, onBusyChange, onSaved }: {
  productId: string; disabled?: boolean; onDirtyChange?: (dirty: boolean) => void; onBusyChange?: (busy: boolean) => void; onSaved?: () => void;
}) {
  const t = useT(), confirm = useConfirm(), generation = useRef(0), saving = useRef(false), reloadEditor = useRef(false);
  const [services, setServices] = useState<ManagedExtraService[]>([]), [form, setForm] = useState(empty), [editing, setEditing] = useState<ManagedExtraService | null>(null);
  const [opened, setOpened] = useState(false), [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [notice, setNotice] = useState(""), [retry, setRetry] = useState(0), [loadFailed, setLoadFailed] = useState(false), [view, setView] = useState<"ACTIVE" | "ARCHIVED">("ACTIVE");
  const path = `/api/platform/catalog/products/${encodeURIComponent(productId)}/extra-services`;
  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);
  useEffect(() => {
    const current = ++generation.current, controller = new AbortController();
    setLoading(true); setLoadFailed(false); setError(""); setServices([]);
    void fetch(path, { signal: controller.signal }).then(readApiData<ManagedExtraService[]>).then(rows => {
      if (!Array.isArray(rows) || rows.some(s => !s || typeof s.id !== "string" || !Number.isInteger(s.version) || typeof s.label !== "string" ||
        !Object.keys(extraPricingHints).includes(s.pricingUnit) || [s.isActive, s.partnerSelectable, s.eligibleAdults, s.eligibleChildren, s.eligibleInfants].some(v => typeof v !== "boolean") ||
        !Number.isInteger(s.minQuantity) || !Number.isInteger(s.maxQuantity) ||
        (s.pricingUnit === "PER_PASSENGER" || (s.pricingUnit === "PER_BOOKING" && s.passengerPrices && Object.values(s.passengerPrices).some(v => v !== null)) ? extraAgeTypes.some(age => s[age.eligibility] && !validAmount(s.passengerPrices[age.unit])) : !validAmount(s.amount))))
        throw new Error("The extra-service response is invalid. Retry loading.");
      if (current === generation.current) {
        setServices(rows);
        if (reloadEditor.current) {
          const latest = rows.find(row => row.id === editing?.id);
          if (latest) { setEditing(latest); setForm(asForm(latest)); }
          reloadEditor.current = false;
        }
      }
    }).catch(cause => { if (!controller.signal.aborted) { setLoadFailed(true); setError(requestErrorMessage(cause, "Unable to load extra services.")); } })
      .finally(() => { if (current === generation.current) setLoading(false); });
    return () => { controller.abort(); generation.current++; };
  }, [path, retry]);
  useEffect(() => { setOpened(false); setEditing(null); setNotice(""); }, [productId]);
  function edit(service: ManagedExtraService | null) { setEditing(service); setForm(service ? asForm(service) : empty); setOpened(true); setError(""); setNotice(""); }
  async function writeService(service: Form, existing: ManagedExtraService | null, restored = false) {
    if (saving.current || disabled || loadFailed) return;
    saving.current = true; setBusy(true); setError(""); const current = generation.current;
    try {
      const saved = await fetch(existing ? `${path}/${existing.id}` : path, { method: existing ? "PUT" : "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify(existing ? { version: existing.version, service: payload(service) } : payload(service)) }).then(readApiData<{ id: string; version: number }>);
      if (!saved || typeof saved.id !== "string" || !Number.isInteger(saved.version) || existing && (saved.id !== existing.id || saved.version !== existing.version + 1))
        throw new Error("The extra-service response is invalid. Retry loading.");
      if (current === generation.current) { setOpened(false); setNotice(restored ? "Extra service restored." : "Extra service saved. Existing accepted Booking prices are preserved."); setRetry(v => v + 1); await completeSavedCallback(() => onSaved?.()); }
    } catch (cause) { if (current === generation.current) setError(requestErrorMessage(cause, "Unable to save extra service.")); }
    finally { saving.current = false; setBusy(false); }
  }
  async function archive(service: ManagedExtraService) {
    if (saving.current || disabled || !await confirm({ title: t("Archive extra service"),
      message: t("Archive '{label}'? It will no longer be available for new bookings. Existing bookings and price history are retained.", { label: service.label }), confirmLabel: t("Archive") })) return;
    saving.current = true; setBusy(true); setError(""); const current = generation.current;
    try {
      const saved = await fetch(`${path}/${service.id}`, { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: service.version }) })
        .then(readApiData<{ id: string; version: number; isActive: boolean; retainedForHistory: boolean }>);
      if (saved?.id !== service.id || saved.version !== service.version + 1 || saved.isActive !== false || saved.retainedForHistory !== true)
        throw new Error("The extra-service response is invalid. Retry loading.");
      if (current === generation.current) { setOpened(false); setNotice("Extra service archived. Its Booking and price history are retained."); setRetry(v => v + 1); await completeSavedCallback(() => onSaved?.()); }
    } catch (cause) { if (current === generation.current) setError(requestErrorMessage(cause, "Unable to archive extra service.")); }
    finally { saving.current = false; setBusy(false); }
  }
  function save(event: FormEvent) { event.preventDefault(); void writeService(form, editing); }
  const list = services.filter(service => view === "ACTIVE" ? service.isActive : !service.isActive);
  const feedback = error ? <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 space-y-2 text-sm text-destructive"><p>{t(error)}</p>
    {opened && editing && <p className="text-xs"><T source="Your edits are retained. Loading the latest settings replaces these unsaved values." /></p>}
    <Button type="button" variant="outline" disabled={busy || loading} onClick={() => { reloadEditor.current = Boolean(opened && editing); setRetry(v => v + 1); }}><T source={opened && editing ? "Load latest settings" : "Reload extra services"} /></Button></div> : null;
  return <section data-testid="extra-service-editor" className="min-w-0 space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4"><div><h4 className="flex items-center gap-2 text-sm font-bold"><Sparkles className="size-4 text-primary" /><T source="Extra Services (Add-ons)" /></h4>
      <p className="mt-1 text-xs text-muted-foreground"><T source="Optional paid services. Save this section to keep the Tour's other settings." /></p></div>
      <Button permission="tours.pricing" type="button" disabled={disabled || loading || busy || loadFailed} onClick={() => edit(null)}><Plus className="size-4" /><T source="Add extra service" /></Button></div>
    {!opened && feedback}
    {notice && <p role="status" className="rounded-xl border border-primary/25 bg-primary/5 p-3 text-sm">{t(notice)}</p>}
    {loading && <TabLoadingSkeleton type="options" title={t("Extra services (Add-ons)")} description={t("Loading optional paid services, quantities, and pricing units…")} />}
    {!loading && !loadFailed && <><div className="flex w-fit gap-1 rounded-xl border bg-muted/30 p-1" aria-label={t("Extra-service status")}>
      {(["ACTIVE", "ARCHIVED"] as const).map(tab => <button key={tab} type="button" aria-pressed={view === tab} onClick={() => setView(tab)} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${view === tab ? "bg-foreground text-background" : "text-muted-foreground"}`}>{t(tab === "ACTIVE" ? "Available" : "Archived")} ({services.filter(service => tab === "ACTIVE" ? service.isActive : !service.isActive).length})</button>)}
    </div>
    {!list.length && <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">{t(view === "ACTIVE" ? "Add optional paid services for Partners to select when booking." : "No archived extra services.")}</p>}
    <div className="space-y-3">{list.map(service => <div key={service.id} className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-card p-4">
      <div className="min-w-0 space-y-1"><p className="text-sm font-semibold">{service.localizedLabel ?? service.label} <Badge variant="outline" className="ms-2 text-[10px]">{t(service.isActive ? "Available" : "Archived")}</Badge></p>
        <p className="text-xs text-muted-foreground">{service.pricingUnit === "PER_PASSENGER" || (service.pricingUnit === "PER_BOOKING" && service.passengerPrices && Object.values(service.passengerPrices).some(v => v !== null)) ? extraAgeTypes.filter(age => service[age.eligibility]).map(age => t("{age}: {amount} USD", { age: t(age.label), amount: service.passengerPrices[age.unit] ?? "—" })).join(" · ") + (service.pricingUnit === "PER_BOOKING" ? ` · ${t("all booking guests")}` : "") : t("{amount} USD · {unit}", { amount: service.amount ?? "—", unit: t(service.pricingUnit === "PER_BOOKING" ? "per Booking" : "per unit") })}</p>
        {service.description && <p className="text-xs text-muted-foreground break-words">{service.localizedDescription ?? service.description}</p>}
        {!service.partnerSelectable && <p className="text-xs text-muted-foreground"><T source="Hidden from partner selections" /></p>}</div>
      <div className="flex gap-2"><Button permission="tours.pricing" type="button" size="sm" variant="outline" disabled={disabled || busy} onClick={() => edit(service)}><Pencil className="size-3.5" /><T source="Edit extra service" /></Button>
        <Button permission="tours.pricing" type="button" size="sm" variant="ghost" disabled={disabled || busy} onClick={() => service.isActive ? void archive(service) : void writeService({ ...asForm(service), isActive: true }, service, true)}>
          {service.isActive ? <Archive className="size-3.5" /> : <RotateCcw className="size-3.5" />}<T source={service.isActive ? "Archive" : "Restore"} /></Button></div>
    </div>)}</div></>}
    <DialogRoot open={opened} onOpenChange={value => { if (!busy) setOpened(value); }}><DialogContent className="max-w-2xl">
      <form data-editor-independent onSubmit={save} className="flex max-h-[85vh] flex-col" aria-label={t("Extra service configuration")}>
        <DialogHeader><DialogTitle>{t(editing ? "Edit extra service" : "Add extra service")}</DialogTitle><DialogDescription><T source="Configure a new optional service or add-on for this tour." /></DialogDescription></DialogHeader>
        <DialogBody className="space-y-5 overflow-y-auto">{feedback}
          <div className="grid gap-3 sm:grid-cols-2"><label className="space-y-1 text-xs font-semibold"><span><T source="Service name" /></span><Input required maxLength={120} value={form.label} disabled={busy} onChange={event => setForm(v => ({ ...v, label: event.target.value }))} /></label>
            <label className="space-y-1 text-xs"><span><T source="Extra-service display order" /></span><NumericDraftInput min={0} max={100000} step={1} value={form.sortOrder} disabled={busy} onValueChange={value => setForm(v => ({ ...v, sortOrder: value }))} /></label>
            <label className="space-y-1 text-xs sm:col-span-2"><span><T source="Service description (optional)" /></span><Input maxLength={1000} value={form.description} disabled={busy} onChange={event => setForm(v => ({ ...v, description: event.target.value }))} /></label></div>
          <fieldset><legend className="mb-2 text-xs font-semibold"><T source="Extra-service pricing unit" /></legend><div className="grid gap-2 sm:grid-cols-3">{Object.entries(extraPricingHints).map(([unit, hint]) => <label key={unit} className={`cursor-pointer rounded-xl border p-3 ${form.pricingUnit === unit ? "border-primary bg-primary/5" : "border-border"}`}>
            <span className="flex items-center gap-2 text-xs font-semibold"><input type="radio" name="extra-service-pricing-unit" value={unit} checked={form.pricingUnit === unit} disabled={busy} onChange={() => setForm(v => ({ ...v, pricingUnit: unit as Unit }))} className="accent-primary" />{t(unit === "PER_BOOKING" ? "per Booking" : unit === "PER_PASSENGER" ? "per eligible passenger" : "per unit")}</span>
            <span className="mt-2 block text-xs leading-relaxed text-muted-foreground">{t(hint)}</span></label>)}</div></fieldset>
          {form.pricingUnit === "PER_BOOKING" && (
            <div className="flex flex-wrap items-center gap-4 text-xs font-medium rounded-xl border border-border/70 bg-muted/20 p-3">
              <label className="flex items-center gap-2 cursor-pointer font-semibold text-foreground">
                <input
                  type="radio"
                  name="bookingPricingMode"
                  value="AGE_PRICED"
                  checked={form.bookingPricingMode === "AGE_PRICED"}
                  disabled={busy}
                  onChange={() => setForm(v => ({ ...v, bookingPricingMode: "AGE_PRICED" }))}
                  className="accent-primary size-3.5"
                />
                <T source="Price for each guest by age (Adults, Children, Infants)" />
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-muted-foreground hover:text-foreground">
                <input
                  type="radio"
                  name="bookingPricingMode"
                  value="FLAT"
                  checked={form.bookingPricingMode === "FLAT"}
                  disabled={busy}
                  onChange={() => setForm(v => ({ ...v, bookingPricingMode: "FLAT" }))}
                  className="accent-primary size-3.5"
                />
                <T source="Single flat fee for whole booking" />
              </label>
            </div>
          )}

          {(form.pricingUnit === "PER_PASSENGER" || (form.pricingUnit === "PER_BOOKING" && form.bookingPricingMode === "AGE_PRICED")) ? (
            <fieldset className="space-y-3">
              <legend className="mb-2 text-xs font-semibold"><T source="Age prices (USD)" /></legend>
              <div className="grid gap-3 sm:grid-cols-3">
                {extraAgeTypes.map(age => (
                  <div key={age.unit} className="space-y-3 rounded-xl border bg-muted/15 p-3">
                    <label className="flex items-center gap-2 text-xs font-semibold">
                      <input type="checkbox" checked={form[age.eligibility]} disabled={busy} onChange={event => setForm(v => ({ ...v, [age.eligibility]: event.target.checked }))} className="accent-primary" />
                      {t(age.label)}
                    </label>
                    <label className="block space-y-1 text-xs">
                      <span>{t("{age} USD price", { age: t(age.label) })}</span>
                      <Input required={form[age.eligibility]} disabled={busy || !form[age.eligibility]} inputMode="decimal" pattern="[0-9]{1,10}(\.[0-9]{1,2})?" placeholder="0.00" value={form.passengerPrices[age.unit]} onChange={event => setForm(v => ({ ...v, passengerPrices: { ...v.passengerPrices, [age.unit]: event.target.value } }))} />
                    </label>
                    {!form[age.eligibility] && <p className="text-xs text-muted-foreground"><T source="Not available for this age" /></p>}
                  </div>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                {form.pricingUnit === "PER_BOOKING"
                  ? <T source="Applied automatically to all guests on the booking based on their age." />
                  : <T source="Enter 0 for a free age group. Only enabled ages can be selected." />}
              </p>
            </fieldset>
          ) : (
            <label className="block space-y-1 text-xs font-semibold">
              <span><T source="USD unit price" /></span>
              <Input required inputMode="decimal" pattern="[0-9]{1,10}(\.[0-9]{1,2})?" value={form.amount} disabled={busy} onChange={event => setForm(v => ({ ...v, amount: event.target.value }))} placeholder="0.00" />
            </label>
          )}
          {form.pricingUnit === "PER_UNIT" && <div className="grid gap-3 sm:grid-cols-2"><label className="space-y-1 text-xs"><span><T source="Minimum units" /></span><NumericDraftInput required min={1} max={10000} step={1} value={form.minQuantity} disabled={busy} onValueChange={value => setForm(v => ({ ...v, minQuantity: value }))} /></label>
            <label className="space-y-1 text-xs"><span><T source="Maximum units" /></span><NumericDraftInput required min={form.minQuantity} max={10000} step={1} value={form.maxQuantity} disabled={busy} onValueChange={value => setForm(v => ({ ...v, maxQuantity: value }))} /></label></div>}
          <div className="flex flex-wrap gap-4 text-xs"><label className="flex items-center gap-2"><input type="checkbox" checked={form.isActive} disabled={busy} onChange={event => setForm(v => ({ ...v, isActive: event.target.checked }))} className="accent-primary" /><T source="Available for new bookings" /></label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={form.partnerSelectable} disabled={busy} onChange={event => setForm(v => ({ ...v, partnerSelectable: event.target.checked }))} className="accent-primary" /><T source="Partners can select this service" /></label></div>
        </DialogBody><DialogFooter className="flex flex-wrap justify-between gap-2">
          {editing?.isActive && <Button permission="tours.pricing" type="button" variant="ghost" disabled={busy} onClick={() => void archive(editing)}><Archive className="size-4" /><T source="Archive extra service" /></Button>}
          <div className="flex w-full flex-col-reverse gap-2 sm:ms-auto sm:w-auto sm:flex-row"><Button type="button" variant="outline" disabled={busy} onClick={() => setOpened(false)}><T source="Discard extra-service edits" /></Button>
            <Button permission="tours.pricing" type="submit" disabled={busy || disabled || loadFailed}>{busy ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />}<T source="Save extra service" /></Button></div>
        </DialogFooter>
      </form></DialogContent></DialogRoot>
    {!loading && !loadFailed && <ExtraServicePartnerPrices productId={productId} services={services} disabled={disabled || busy} onChanged={() => setRetry(v => v + 1)} onDirtyChange={onDirtyChange} onBusyChange={onBusyChange} onSaved={onSaved} />}
  </section>;
}
