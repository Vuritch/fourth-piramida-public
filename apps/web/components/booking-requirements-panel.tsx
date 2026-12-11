"use client";
import { completeSavedCallback } from "@/lib/saved-refresh";


import { requestErrorMessage, fetchApiResponse as fetch, readApiData } from "@/lib/api-fetch";
import { validateRequirements, type RequirementsContext } from "@/lib/booking-requirements-validation";
import { useEffect, useRef, useState } from "react";
import { AlertCircle, Building2, ChevronDown, Clock, DoorClosed, FileText } from "lucide-react";
import { T, useT } from "@/components/localization-provider";
import { Button } from "@/components/access-button";
import { useAccess, useCan } from "@/components/access-provider";
import { Input } from "@/components/ui/input";
import { uiDateTimeFormat, currentUiLocale } from "@/lib/locale-format";
import { localizedTravelerLabel } from "./localized-code";
import { cn } from "@/lib/utils";

export function BookingRequirementsPanel({ base, bookingId, onEditRoom, onEditHotel, onOpenDocuments,
  onChanged, refreshKey = 0, cancellationPending = false, embedded = false }: Readonly<{
  base: string; bookingId: string; onEditRoom?: () => void; onEditHotel?: () => void;
  onOpenDocuments?: () => void; onChanged?: () => void; refreshKey?: number; cancellationPending?: boolean;
  embedded?: boolean;
}>) {
  const t = useT(), access = useAccess();
  const [value, setValue] = useState<RequirementsContext | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [showWaivers, setShowWaivers] = useState(false);
  const url = `${base}/submitted/${encodeURIComponent(bookingId)}/requirements`;
  const canEditBooking = useCan(base.includes("/platform/") ? "bookings.correct" : "bookings.edit");
  const canEditDocuments = useCan("bookings.documents");
  const canEditReadiness = useCan("readiness.edit");
  const admin = base.includes("/platform/") && (!access || access.applicationRole === "PLATFORM_ADMIN");
  const trusted = value?.policySource === "FROZEN";
  const canWaive = admin && canEditReadiness && Boolean(value?.canEdit) && trusted && !cancellationPending;
  const read = async (response: Response) => validateRequirements(await readApiData<unknown>(response));

  const previousUrl = useRef(url);
  useEffect(() => {
    const controller = new AbortController();
    if (previousUrl.current !== url) {
      previousUrl.current = url;
      setValue(null);
    }
    setError(""); setShowWaivers(false); setReason("");
    async function load() {
        try {
          const data = await fetch(url, { cache: "no-store", signal: controller.signal }).then(read);
          if (!controller.signal.aborted) setValue(data);
          return;
        } catch (cause) {
          if (controller.signal.aborted) return;
          setError(requestErrorMessage(cause, "Unable to load booking requirements."));
          return;
        }
    }
    void load();
    return () => controller.abort();
  }, [url, refreshKey, reload]);

  async function waive(key: string) {
    if (busy || !canWaive) return;
    setBusy(true); setError("");
    let committed = false;
    try {
      const data = await fetch(`${url}/waive`, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ key, reason }) }).then(readApiData<unknown>);
      committed = true;
      if (!data || typeof data !== "object" || !("id" in data)) throw new Error("The service returned an unexpected response. Please try again.");
      setReason("");
      setValue(await fetch(url, { cache: "no-store" }).then(read));
      await completeSavedCallback(() => onChanged?.());
    } catch (cause) {
      setError(committed ? "Change saved. Reload requirement details before continuing."
        : requestErrorMessage(cause, "Unable to load booking requirements."));
      setValue(null);
    } finally { setBusy(false); }
  }

  if (error) return <div data-testid="booking-requirements" role="alert"
    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/20 bg-destructive/5 p-3 text-xs">
    <p className="flex items-center gap-2 text-destructive"><AlertCircle aria-hidden="true" className="size-4 shrink-0" />{t(error)}</p>
    <Button size="sm" variant="outline" disabled={busy} onClick={() => setReload(count => count + 1)}><T source="Try again" /></Button>
  </div>;

  if (!value) return <section data-testid="booking-requirements" role="status" aria-label={t("Loading booking requirements…")}
    className={cn(
      "min-w-0 p-3.5 sm:p-4 text-xs space-y-3 animate-pulse",
      embedded
        ? "border-b border-amber-500/25 bg-amber-500/5"
        : "rounded-xl border border-border/70 bg-card shadow-2xs"
    )}>
    <div className="flex items-center justify-between gap-3">
      <div className="flex items-center gap-2 min-w-0">
        <div className="size-2 rounded-full bg-amber-500/40 animate-ping" />
        <div className="h-4 w-44 rounded-md bg-muted/70" />
        <span className="sr-only"><T source="Loading booking requirements…" /></span>
      </div>
      <div className="h-4 w-20 rounded-full bg-muted/60" />
    </div>
    <div className="space-y-2 pt-1 border-t border-border/40">
      <div className="flex items-center justify-between gap-2 py-1">
        <div className="flex items-center gap-2.5">
          <div className="size-4 rounded-md bg-muted/60" />
          <div className="h-3.5 w-36 rounded-md bg-muted/60" />
        </div>
        <div className="h-7 w-20 rounded-lg bg-muted/50" />
      </div>
    </div>
  </section>;

  if (!trusted) return <section data-testid="booking-requirements" className="rounded-xl border border-border bg-muted/20 p-3 text-xs space-y-1">
    <p className="font-semibold text-foreground"><T source="Requirements need Admin review" /></p>
    <p className="text-muted-foreground"><T source="The original requirements for this booking are unavailable. Contact Admin to review them." /></p>
  </section>;

  const missing = value.missing;
  // The GET response already evaluates current evidence. Background-job freshness
  // is operational metadata, not a reason to hide the missing items or ask for a POST.
  if (!missing.length) return null;
  const groups = [...new Map(missing.map(item => [`${item.kind}:${item.title}`, item])).values()];
  const documentMissing = missing.some(item => item.kind === "DOCUMENT");
  const canEdit = value.canEdit && !cancellationPending && !value.completed;

  return <section data-testid="booking-requirements" aria-busy={busy}
    className={cn(
      "min-w-0 p-3.5 sm:p-4 text-xs motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-200",
      embedded
        ? "border-b border-amber-500/35 bg-gradient-to-br from-amber-500/12 via-amber-500/6 to-transparent"
        : "rounded-2xl border border-amber-500/35 bg-gradient-to-br from-amber-500/10 via-amber-500/5 to-card shadow-2xs"
    )}>
    <div className="flex items-start justify-between gap-3">
      <div className="flex items-start gap-2.5 min-w-0">
        <div className="size-7 rounded-lg bg-amber-500/20 text-amber-700 dark:text-amber-300 grid place-items-center shrink-0 border border-amber-500/30 mt-0.5">
          <Clock aria-hidden="true" className="size-4" />
        </div>
        <div className="min-w-0 space-y-1">
          <h4 className="text-sm font-bold normal-case tracking-normal text-amber-950 dark:text-amber-100">
            {value.completed ? <T source="Completed · details still missing" /> : <T source="Missing before the Tour Time Slot" />}
          </h4>
          {!value.completed && value.departure && <p className="flex items-center gap-1.5 text-[11px] text-amber-900/80 dark:text-amber-200/80">
            <Clock aria-hidden="true" className="size-3 shrink-0" />
            <T source="Complete by {date}" values={{ date: uiDateTimeFormat(currentUiLocale(), { dateStyle: "medium", timeStyle: "short" }).format(new Date(value.departure)) }} />
          </p>}
        </div>
      </div>
      <span className="shrink-0 rounded-full bg-amber-500/20 border border-amber-500/40 px-2.5 py-1 text-[10px] font-bold text-amber-900 dark:text-amber-200">
        {missing.length === 1 ? <T source="1 item missing" /> : <T source="{count} items missing" values={{ count: missing.length }} />}
      </span>
    </div>

    <ul className="mt-3 divide-y divide-amber-500/20 border-t border-amber-500/20 pt-1">
      {groups.map(item => {
        const related = missing.filter(row => row.kind === item.kind && row.title === item.title);
        const Icon = item.kind === "HOTEL_NAME" ? Building2 : item.kind === "ROOM_NUMBER" ? DoorClosed : FileText;
        const edit = item.kind === "HOTEL_NAME" ? onEditHotel : item.kind === "ROOM_NUMBER" ? onEditRoom : undefined;
        return <li key={`${item.kind}:${item.title}`} className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-1 last:pb-0">
          <div className="flex min-w-0 items-start gap-2.5">
            <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400" />
            <div className="min-w-0 space-y-0.5">
              <p className="break-words font-semibold text-foreground">{t(item.title)}</p>
              {related.some(row => row.passengerSlotLabel) && <p className="text-[11px] text-muted-foreground break-words">
                {related.map(row => row.passengerSlotLabel ? localizedTravelerLabel(row.passengerSlotLabel, t) : "").filter(Boolean).join(" · ")}
              </p>}
            </div>
          </div>
          {canEdit && canEditBooking && edit && <Button size="sm" variant="outline" disabled={busy} onClick={edit} className="border-amber-500/40 hover:bg-amber-500/10">
            {item.kind === "HOTEL_NAME" ? <T source="Add hotel" /> : <T source="Add room" />}
          </Button>}
        </li>;
      })}
    </ul>

    {documentMissing && canEditDocuments && onOpenDocuments && <div className="mt-3 pt-2 border-t border-amber-500/20">
      <Button size="sm" variant="outline" onClick={onOpenDocuments} disabled={busy} className="gap-1.5 border-amber-500/40 hover:bg-amber-500/10 text-amber-950 dark:text-amber-100 font-semibold shadow-2xs">
        <FileText aria-hidden="true" className="size-3.5 text-amber-700 dark:text-amber-400" /><T source="View Documents" />
      </Button>
    </div>}

    {(value.waivers.length > 0 || canWaive) && <div className="mt-3 border-t border-amber-500/20 pt-2.5">
      <button type="button" aria-expanded={showWaivers} onClick={() => setShowWaivers(open => !open)}
        className="inline-flex items-center gap-1.5 text-[11px] font-medium text-amber-900/80 dark:text-amber-200/80 hover:text-foreground cursor-pointer">
        <ChevronDown aria-hidden="true" className={cn("size-3.5 transition-transform", showWaivers && "rotate-180")} /><T source="Admin waivers" />
        {value.waivers.length > 0 && <span>({value.waivers.length})</span>}
      </button>
      {showWaivers && <div className="mt-3 space-y-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3">
        {canWaive && <>
          <label className="grid gap-1.5 font-medium"><T source="Waiver reason" />
            <Input maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} disabled={busy}
              placeholder={t("Enter at least 10 characters for waiver reason…")} className="h-8 text-xs" />
          </label>
          <div className="space-y-2">{missing.map(item => <div key={item.key} className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 break-words">{t(item.title)}{item.passengerSlotLabel && <span className="ms-1 text-muted-foreground">{localizedTravelerLabel(item.passengerSlotLabel, t)}</span>}</span>
            <Button size="sm" variant="outline" disabled={busy || reason.trim().length < 10} onClick={() => void waive(item.key)}><T source="Waive requirement" /></Button>
          </div>)}</div>
        </>}
        {value.waivers.map(waiver => <p key={waiver.id} className="break-words text-muted-foreground">
          <T source="Admin waiver" /> ({t(waiver.requirementKey === "hotel-name" ? "Hotel name" : waiver.requirementKey === "room-number" ? "Room number" : "Document")}): {waiver.reason}
        </p>)}
      </div>}
    </div>}
  </section>;
}
