"use client";
import { completeSavedCallback } from "@/lib/saved-refresh";

import { useEffect, useRef, useState } from "react";
import { requestErrorMessage, fetchApiResponse as fetch, fetchApiPageResponse as fetchPage, readApiData } from "@/lib/api-fetch";
import { T, useT } from "./localization-provider";
import { Button } from "./access-button";
import { Input } from "./ui/input";
import { Select } from "./ui/select";
import { extraAgeTypes } from "./extra-service-selection";
import type { CatalogEditorElement } from "@/lib/catalog-editor-form";
import { useConfirm } from "./confirmation-provider";
type Partner = { id: string; legalName: string; displayName: string | null; status: string };
type Price = { id: string; unit: string; amount: string; effectiveTo: string | null };
type Service = { id: string; version: number; label: string; pricingUnit: string; isActive: boolean; amount: string | null;
  passengerPrices: { ADULT: string | null; CHILD: string | null; INFANT: string | null }; eligibleAdults: boolean; eligibleChildren: boolean; eligibleInfants: boolean };
export function ExtraServicePartnerPrices({ productId, services, disabled, onChanged, onDirtyChange, onBusyChange, onSaved }: {
  productId: string; services: Service[]; disabled: boolean; onChanged: () => void;
  onDirtyChange?: ((dirty: boolean) => void) | undefined; onBusyChange?: ((busy: boolean) => void) | undefined; onSaved?: (() => void) | undefined;
}) {
  const confirm = useConfirm();
  const [dirty, setDirty] = useState(false), [loadedContext, setLoadedContext] = useState("");
  const t = useT(), [partners, setPartners] = useState<Partner[]>([]), [partnerId, setPartnerId] = useState("");
  const [choiceId, setChoiceId] = useState(""), [amounts, setAmounts] = useState<Record<string, string>>({}), [history, setHistory] = useState<Price[]>([]);
  const [loading, setLoading] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(""), [retry, setRetry] = useState(0);
  const saving = useRef(false), selected = services.find(service => service.id === choiceId);
  const context = productId + ":" + partnerId + ":" + choiceId;
  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);
  function markDirty(value: boolean) { setDirty(value); onDirtyChange?.(value); }
  async function selectContext(set: (value: string) => void, value: string) {
    if (dirty && !await confirm({ title: t("Discard unsaved extra-service prices?"),
      message: t("Changing the partner or extra service replaces the prices you are editing. Save them first or discard the changes."),
      confirmLabel: t("Discard changes") })) return;
    markDirty(false); set(value);
  }
  async function reloadPrices() {
    if (dirty && !await confirm({ title: t("Load latest extra-service prices?"), message: t("This replaces your unsaved partner prices with the latest saved values."), confirmLabel: t("Load latest prices") })) return;
    markDirty(false); setRetry(value => value + 1); onChanged();
  }
  const units = selected?.pricingUnit === "PER_PASSENGER" ? extraAgeTypes.map(age => age.unit) : [selected?.pricingUnit === "PER_BOOKING" ? "BOOKING" : "FLAT"];
  useEffect(() => {
    const controller = new AbortController(); setError("");
    void fetchPage("/api/platform/catalog/pricing/partners", { signal: controller.signal }).then(readApiData<Partner[]>).then(rows => {
      if (!Array.isArray(rows) || rows.some(row => typeof row.id !== "string" || typeof row.legalName !== "string")) throw new Error("Unable to load Partner price context.");
      if (!controller.signal.aborted) setPartners(rows.filter(row => !["ARCHIVED", "REJECTED"].includes(row.status)));
    }).catch(cause => { if (!controller.signal.aborted) setError(requestErrorMessage(cause, "Unable to load Partner price context.")); });
    return () => controller.abort();
  }, [productId, retry]);
  useEffect(() => {
    setHistory([]); setAmounts({}); setLoadedContext(""); setLoading(false); if (!choiceId || !partnerId) return;
    const controller = new AbortController(); setLoading(true); setError("");
    void fetch(`/api/platform/catalog/products/${productId}/options/choices/${choiceId}/history?partnerCompanyId=${partnerId}`, { signal: controller.signal })
      .then(readApiData<{ partnerPrices: Price[] }>).then(data => {
        if (!Array.isArray(data?.partnerPrices) || data.partnerPrices.some(row => typeof row.id !== "string" || typeof row.unit !== "string" || !/^\d+\.\d{2}$/.test(row.amount))) throw new Error("Unable to load Partner price history.");
        if (!controller.signal.aborted) {
          setHistory(data.partnerPrices);
          setLoadedContext(context);
          const current = data.partnerPrices.filter(price => !price.effectiveTo), legacy = current.find(price => price.unit === "PERSON");
          setAmounts(Object.fromEntries(["ADULT", "CHILD", "INFANT", "BOOKING", "FLAT"].map(unit => [unit, current.find(price => price.unit === unit)?.amount ?? (extraAgeTypes.some(age => age.unit === unit) ? legacy?.amount : undefined) ?? ""])));
        }
      }).catch(cause => { if (!controller.signal.aborted) setError(requestErrorMessage(cause, "Unable to load Partner price history.")); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [productId, partnerId, choiceId, retry]);
  async function save(clear = false): Promise<boolean> {
    if (saving.current || disabled || !selected || !partnerId || loading || loadedContext !== context) return false;
    if (!clear && units.some(unit => amounts[unit]?.trim() && !/^\d{1,10}(\.\d{1,2})?$/.test(amounts[unit]!.trim()))) {
      setError("Enter a USD price of 0 or more with up to 2 decimal places."); return false;
    }
    saving.current = true; setBusy(true); setError("");
    try {
      const response = await fetch(`/api/platform/catalog/products/${productId}/extra-services/${choiceId}/partner-prices/${partnerId}`, {
        method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: selected.version,
          prices: Object.fromEntries(units.map(unit => [unit, clear || !amounts[unit]?.trim() ? null : amounts[unit]!.trim()])) }),
      }).then(readApiData<{ id: string; version: number }>);
      if (response?.id !== choiceId || response.version !== selected.version + 1) throw new Error("The extra-service response is invalid. Retry loading.");
      markDirty(false); setRetry(value => value + 1); await completeSavedCallback(() => onChanged()); await completeSavedCallback(() => onSaved?.()); return true;
    } catch (cause) { setError(requestErrorMessage(cause, "Unable to save Partner extra-service price.")); return false; }
    finally { saving.current = false; setBusy(false); }
  }
  if (!services.length) return null;
  const invalid = units.some(unit => amounts[unit]?.trim() && !/^\d{1,10}(\.\d{1,2})?$/.test(amounts[unit]!.trim()));
  return <details id="product-extra-services-editor" ref={node => { if (node) (node as CatalogEditorElement).__submitAsync = () => dirty ? save() : Promise.resolve(true); }} className="space-y-4 rounded-xl border p-4" data-testid="extra-service-partner-prices"><summary className="cursor-pointer text-sm font-semibold"><T source="Partner extra-service prices" /></summary>
    <p className="text-xs text-muted-foreground"><T source="Leave a price empty to use the global age price. Accepted Booking prices stay frozen." /></p>
    {error && <div role="alert" className="text-sm text-destructive">{t(error)} <Button type="button" variant="outline" onClick={() => void reloadPrices()}><T source="Load latest prices" /></Button></div>}
    <div data-editor-independent className="grid gap-3 sm:grid-cols-2"><label className="space-y-1 text-xs"><span><T source="Partner for extra-service pricing" /></span><Select aria-label={t("Partner for extra-service pricing")} value={partnerId} disabled={busy} onChange={event => void selectContext(setPartnerId, event.target.value)}><option value="">{t("Select Partner")}</option>{partners.map(partner => <option key={partner.id} value={partner.id}>{partner.displayName ?? partner.legalName}</option>)}</Select></label>
      <label className="space-y-1 text-xs"><span><T source="Extra service for Partner pricing" /></span><Select aria-label={t("Extra service for Partner pricing")} value={choiceId} disabled={busy} onChange={event => void selectContext(setChoiceId, event.target.value)}><option value="">{t("Select extra service")}</option>{services.map(service => <option key={service.id} value={service.id}>{t(service.label)}</option>)}</Select></label></div>
    {selected && partnerId && <div className="space-y-3"><div className={`grid gap-3 ${selected.pricingUnit === "PER_PASSENGER" ? "sm:grid-cols-3" : ""}`}>{units.map(unit => {
      const age = extraAgeTypes.find(age => age.unit === unit), global = age ? selected.passengerPrices[age.unit] : selected.amount;
      return <label key={unit} className="space-y-1 rounded-xl border bg-muted/15 p-3 text-xs"><span className="font-semibold">{age ? t("{age} partner USD price", { age: t(age.label) }) : t("Partner USD unit price")}</span>
        <Input aria-label={age ? t("{age} partner USD price", { age: t(age.label) }) : t("Partner USD unit price")} value={amounts[unit] ?? ""} inputMode="decimal" placeholder={global ?? "0.00"} disabled={loading || busy || disabled || !selected.isActive || Boolean(age && !selected[age.eligibility])} onChange={event => { setAmounts(v => ({ ...v, [unit]: event.target.value })); markDirty(true); }} />
        <span className="block text-muted-foreground">{t("Global price: {amount} USD", { amount: global ?? "—" })}</span></label>;
    })}</div>
      {invalid && <p role="alert" className="text-xs text-destructive"><T source="Enter a USD price of 0 or more with up to 2 decimal places." /></p>}
      <div className="flex flex-wrap gap-2"><Button permission="tours.pricing" type="button" disabled={loading || busy || disabled || loadedContext !== context || !selected.isActive || invalid} onClick={() => void save()}><T source="Save Partner extra-service price" /></Button>
        <Button permission="tours.pricing" type="button" variant="outline" disabled={loading || busy || disabled || loadedContext !== context || !history.some(price => !price.effectiveTo)} onClick={() => void save(true)}><T source="Use global extra-service price" /></Button></div>
      <details className="text-xs"><summary className="cursor-pointer font-medium"><T source="Price history" /></summary><ul className="mt-2 space-y-1 text-muted-foreground">{history.map(price => <li key={price.id}>{t(extraAgeTypes.find(age => age.unit === price.unit)?.label ?? "Unit")} · {price.amount} <T source="USD" /> · {t(price.effectiveTo ? "Historical price" : "Current price")}</li>)}</ul></details>
    </div>}
  </details>;
}
