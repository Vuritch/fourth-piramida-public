"use client";
import { completeSavedCallback } from "@/lib/saved-refresh";

import { useEffect, useState } from "react";
import { requestErrorMessage, fetchApiResponse as fetch, readApiData } from "@/lib/api-fetch";
import { T, useT } from "./localization-provider";
import { Button } from "./access-button";
import { extraAgeTypes } from "./extra-service-selection";
import { Input } from "./ui/input";

type Detail = { bookingId: string; version: number; approvalStatus: string; exceptionStatus: string; cancellationPending: boolean; source: string; currency: string;
  lines: { id: string; choiceId: string | null; label: string; pricingUnit: string | null; chargeUnit?: string | null; quantity: number; remainingQuantity: number;
    unitUsd: string; totalUsd: string; totalSettlement: string; remainingGrossSettlement: string; consumed: boolean }[] };
export function BookingExtraServicesPanel({ base, bookingId, mode, onChanged }: { base: string; bookingId: string; mode: "partner" | "platform"; onChanged?: (() => void) | undefined }) {
  const t = useT(), [detail, setDetail] = useState<Detail | null>(null), [error, setError] = useState(""), [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false), [consumeId, setConsumeId] = useState(""), [reason, setReason] = useState("");
  useEffect(() => {
    const controller = new AbortController(); setDetail(null); setError(""); setConsumeId("");
    void fetch(`${base}/submitted/${encodeURIComponent(bookingId)}/extra-services`, { cache: "no-store", signal: controller.signal })
      .then(readApiData<Detail>).then(data => {
        if (!data || data.bookingId !== bookingId || !Number.isInteger(data.version) || !["FROZEN", "CURRENT_QUOTE"].includes(data.source) ||
          !/^[A-Z]{3}$/.test(data.currency) || !Array.isArray(data.lines) || data.lines.some(line => !line || typeof line.id !== "string" || typeof line.label !== "string" ||
            !Number.isInteger(line.quantity) || !Number.isInteger(line.remainingQuantity) || typeof line.consumed !== "boolean" ||
            [line.unitUsd, line.totalUsd, line.totalSettlement, line.remainingGrossSettlement].some(value => typeof value !== "string" || !/^\d+\.\d{2}$/.test(value))))
          throw new Error("The extra-service response is invalid. Retry loading.");
        if (!controller.signal.aborted) setDetail(data);
      }).catch(cause => { if (!controller.signal.aborted) setError(requestErrorMessage(cause, "Unable to load extra services.")); });
    return () => controller.abort();
  }, [base, bookingId, retry]);
  async function consume() {
    if (!detail || busy || reason.trim().length < 10) return; setBusy(true); setError("");
    try {
      const saved = await fetch(`${base}/submitted/${bookingId}/extra-services/${consumeId}/consumed`, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ version: detail.version, reason }) }).then(readApiData<{ id: string; version: number; consumedOptionChoiceIds: string[] }>);
      if (saved?.id !== bookingId || !Number.isInteger(saved.version) || !Array.isArray(saved.consumedOptionChoiceIds) || !saved.consumedOptionChoiceIds.includes(consumeId)) throw new Error("The extra-service response is invalid. Retry loading.");
      setRetry(value => value + 1); await completeSavedCallback(() => onChanged?.());
    } catch (cause) { setError(requestErrorMessage(cause, "Unable to mark extra service consumed.")); }
    finally { setBusy(false); }
  }
  if (!error && detail?.lines.length === 0) return null;
  if (!error && !detail) return <p role="status" className="text-xs text-muted-foreground"><T source="Loading extra services…" /></p>;
  return <section className="rounded-xl border bg-card p-3 space-y-3 min-w-0" data-testid="booking-extra-services">
    <h4 className="font-semibold text-sm"><T source="Extra Services (Add-ons)" /></h4>
    {error && <div role="alert" className="space-y-2 text-destructive"><p>{t(error)}</p><Button type="button" variant="outline" onClick={() => setRetry(v => v + 1)}><T source="Reload extra services" /></Button></div>}
    {detail && !error && <>
      <ul className="space-y-3">{[...new Set(detail.lines.map(line => line.choiceId ?? line.id))].map(id => {
        const rows = detail.lines.filter(line => (line.choiceId ?? line.id) === id), first = rows[0]!;
        const total = rows.reduce((sum, line) => sum + Math.round(Number(line.totalSettlement) * 100), 0) / 100;
        return <li key={id} className="space-y-2 rounded-xl border p-3">
          <div className="flex items-start justify-between gap-3 text-xs font-semibold"><p className="break-words">{t(first.label)}</p><p dir="ltr" className="shrink-0 tabular-nums">{total.toFixed(2)} {detail.currency}</p></div>
          {rows.map(line => {
            const unitAmount = detail.currency === "USD" ? line.unitUsd : (Number(line.totalSettlement) / (line.quantity || 1)).toFixed(2);
            return (
              <div key={line.id} className="text-xs text-muted-foreground">
                <p>{line.chargeUnit ? t(extraAgeTypes.find(age => age.unit === line.chargeUnit)?.label ?? "Unit") + " · " : ""}<span dir="ltr"><T source="{quantity} × {amount} {currency}" values={{ quantity: line.quantity, amount: unitAmount, currency: detail.currency }} /></span></p>
                {line.remainingQuantity !== line.quantity && <p><T source="Remaining eligible quantity: {quantity} · Gross charge: {amount} {currency}" values={{ quantity: line.remainingQuantity, amount: line.remainingGrossSettlement, currency: detail.currency }} /></p>}
              </div>
            );
          })}
          {first.consumed && <p className="text-xs text-muted-foreground"><T source="Consumed service: its accepted charge is protected." /></p>}
          {mode === "platform" && detail.approvalStatus === "CONFIRMED" && detail.exceptionStatus === "NONE" && !detail.cancellationPending && first.choiceId && !first.consumed && rows.some(line => line.remainingQuantity > 0) &&
            <Button permission="bookings.complete" type="button" size="sm" variant="ghost" className="h-7 px-0 text-xs text-muted-foreground" disabled={busy} onClick={() => { setConsumeId(first.choiceId!); setReason(""); }}><T source="Mark extra service consumed" /></Button>}
        </li>;
      })}</ul>
    </>}
    {consumeId && !error && <div className="space-y-2 rounded-lg border border-amber-500 p-3">
      <p className="text-xs"><T source="This records consumption and prevents removal or automatic refunds. Pending amendments will require a new review." /></p>
      <label className="block text-xs space-y-1"><span><T source="Consumption audit reason" /></span><Input value={reason} minLength={10} maxLength={1000} disabled={busy} onChange={event => setReason(event.target.value)} /></label>
      <div className="flex flex-wrap gap-2"><Button permission="bookings.complete" type="button" disabled={busy || reason.trim().length < 10} onClick={() => void consume()}><T source="Confirm consumed service" /></Button>
        <Button type="button" variant="outline" disabled={busy} onClick={() => setConsumeId("")}><T source="Cancel" /></Button></div>
    </div>}
  </section>;
}
