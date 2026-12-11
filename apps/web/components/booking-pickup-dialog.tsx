"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, AlertTriangle, Building2, Calendar, Check, Clock, Compass, DoorClosed, LoaderCircle, RotateCcw } from "lucide-react";
import { useCan } from "@/components/access-provider";
import { T, useT } from "@/components/localization-provider";
import { Button } from "@/components/access-button";
import { DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogRoot, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { RequiredLabel } from "@/components/ui/required-label";
import { requestErrorMessage, ApiRequestError, fetchApiResponse, readApiData } from "@/lib/api-fetch";
import { displayDate } from "@/lib/date-display";
import { toast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";

export type SavedPickup = {
  id: string;
  version: number;
  pickupLocalTime: string;
  pickupPartnerNote: string | null;
  pickupArranged: boolean;
  pickupNeedsReconfirmation?: boolean;
  canArrangePickup: boolean;
  pickupEditClosesAt: string | null;
};

type Assignment = Omit<SavedPickup, "pickupLocalTime"> & {
  pickupLocalTime: string | null;
  officialReference: string | null;
  pickupHotelName: string | null;
  roomNumber: string | null;
  serviceDate: string | null;
  departureLocalTime: string | null;
};

type Missing = { key: string; kind: string; title: string; passengerSlotLabel?: string | null };

const validTime = (value: unknown): value is string => typeof value === "string" && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(value);
const nullableText = (value: unknown) => value === null || typeof value === "string";

function validAssignment(value: Assignment, id: string) {
  return (
    value &&
    value.id === id &&
    Number.isInteger(value.version) &&
    value.version >= 0 &&
    nullableText(value.pickupLocalTime) &&
    nullableText(value.pickupPartnerNote) &&
    nullableText(value.officialReference) &&
    nullableText(value.pickupHotelName) &&
    nullableText(value.roomNumber) &&
    nullableText(value.serviceDate) &&
    nullableText(value.departureLocalTime) &&
    typeof value.pickupArranged === "boolean" &&
    typeof value.canArrangePickup === "boolean" &&
    (value.pickupEditClosesAt === null || (typeof value.pickupEditClosesAt === "string" && Number.isFinite(Date.parse(value.pickupEditClosesAt))))
  );
}

export function BookingPickupDialog({
  bookingId,
  mode = "platform",
  onClose,
  onSaved,
}: {
  bookingId: string;
  mode?: "platform" | "partner";
  onClose: () => void;
  onSaved: (saved: SavedPickup) => Promise<void>;
}) {
  const t = useT(), allowed = useCan("pickups.edit");
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [time, setTime] = useState(""), [instructions, setInstructions] = useState("");
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null), [needsReload, setNeedsReload] = useState(false);
  const [missing, setMissing] = useState<Missing[] | null>(null), [warningsError, setWarningsError] = useState(false);
  const [loadKey, setLoadKey] = useState(0), [warningKey, setWarningKey] = useState(0);
  const [saved, setSaved] = useState<SavedPickup | null>(null), [refreshError, setRefreshError] = useState(false);
  const [now, setNow] = useState(Date.now());
  const submitting = useRef(false), mounted = useRef(true);
  const returnFocus = useRef<HTMLElement | null>(typeof document === "undefined" ? null : document.activeElement as HTMLElement);
  const endpoint = `/api/${mode}/bookings/submitted/${encodeURIComponent(bookingId)}`;

  useEffect(() => {
    mounted.current = true;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => { mounted.current = false; clearInterval(timer); };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void fetchApiResponse(`${endpoint}/pickup-assignment`, { signal: controller.signal })
      .then(readApiData<Assignment>)
      .then((value) => {
        if (!validAssignment(value, bookingId)) throw new Error("The service returned an unexpected response. Please try again.");
        if (controller.signal.aborted) return;
        setAssignment(value);
        setTime(value.pickupLocalTime ?? "");
        setInstructions(value.pickupPartnerNote ?? "");
        setNeedsReload(false);
        setSaved(null);
        setRefreshError(false);
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setError(requestErrorMessage(cause, "Unable to load pickup details."));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [endpoint, bookingId, loadKey]);

  useEffect(() => {
    if (mode === "partner") return;
    const controller = new AbortController();
    setWarningsError(false);
    setMissing(null);
    void fetchApiResponse(`${endpoint}/requirements`, { signal: controller.signal })
      .then(readApiData<{ missing: Missing[] }>)
      .then((value) => {
        if (!value || !Array.isArray(value.missing) || !value.missing.every((item) => item && typeof item.key === "string" && typeof item.kind === "string" && typeof item.title === "string")) {
          throw new Error("Warnings unavailable");
        }
        if (!controller.signal.aborted) setMissing(value.missing.filter((item) => ["HOTEL_NAME", "ROOM_NUMBER", "DOCUMENT"].includes(item.kind)));
      })
      .catch(() => {
        if (!controller.signal.aborted) setWarningsError(true);
      });
    return () => controller.abort();
  }, [endpoint, warningKey, loadKey, mode]);

  const canEdit = allowed && mode === "platform" && assignment?.canArrangePickup && Boolean(assignment.pickupEditClosesAt && Date.parse(assignment.pickupEditClosesAt) > now);
  const unchanged = assignment?.pickupArranged && !assignment.pickupNeedsReconfirmation && time === assignment.pickupLocalTime && (instructions.trim() || null) === assignment.pickupPartnerNote;

  async function refresh(value: SavedPickup) {
    try {
      await onSaved(value);
      if (mounted.current) {
        setRefreshError(false);
        toast.success(t("Pickup saved"));
        onClose();
      }
    } catch {
      if (mounted.current) setRefreshError(true);
    }
  }

  async function save() {
    if (submitting.current || !assignment || !canEdit || needsReload || loading || unchanged || !validTime(time) || instructions.length > 1000) return;
    submitting.current = true;
    setBusy(true);
    setError(null);
    setRefreshError(false);
    setSaved(null);
    try {
      const value = await fetchApiResponse(`${endpoint}/pickup-assignment`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          pickupLocalTime: time,
          pickupPartnerNote: instructions.trim() || null,
          expectedVersion: assignment.version,
        }),
      }).then(readApiData<SavedPickup>);

      if (
        !value ||
        value.id !== bookingId ||
        !Number.isInteger(value.version) ||
        value.version <= assignment.version ||
        !validTime(value.pickupLocalTime) ||
        value.pickupLocalTime !== time ||
        value.pickupPartnerNote !== (instructions.trim() || null) ||
        value.pickupArranged !== true ||
        typeof value.canArrangePickup !== "boolean" ||
        !(value.pickupEditClosesAt === null || (typeof value.pickupEditClosesAt === "string" && Number.isFinite(Date.parse(value.pickupEditClosesAt))))
      ) {
        setNeedsReload(true);
        throw new Error("The service returned an unexpected response. Reload current values to check whether pickup was saved.");
      }
      if (!mounted.current) return;
      setAssignment({ ...assignment, ...value });
      setSaved(value);
      await refresh(value);
    } catch (cause) {
      if (!mounted.current) return;
      if (cause instanceof ApiRequestError && (cause.status === 409 || (cause.status >= 200 && cause.status < 300))) setNeedsReload(true);
      setError(requestErrorMessage(cause, "Unable to save pickup details."));
    } finally {
      submitting.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <DialogRoot
      open
      onOpenChange={(open) => {
        if (!open && !submitting.current) onClose();
      }}
    >
      <DialogContent
        className="max-w-lg rounded-2xl"
        showClose={!busy}
        onEscapeKeyDown={(event) => {
          if (busy) event.preventDefault();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          requestAnimationFrame(() => {
            const target = returnFocus.current;
            if (target?.isConnected && target !== document.body) target.focus();
            else document.querySelector<HTMLElement>(`[data-booking-id="${CSS.escape(bookingId)}"] [data-pickup-action]`)?.focus();
          });
        }}
      >
        <DialogHeader className="pe-12 pb-3 border-b border-border/50">
          <div className="flex items-center gap-3">
            <div className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary shrink-0">
              <Compass className="size-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <DialogTitle className="text-base font-bold text-foreground">
                  <T source={mode === "partner" ? "Booking pickup details" : "Pickup arrangement"} />
                </DialogTitle>
                {assignment?.pickupNeedsReconfirmation ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 border border-amber-500/25 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300 shrink-0">
                    <AlertTriangle className="size-3 stroke-[2.5]" />
                    <T source="Needs reconfirmation" />
                  </span>
                ) : assignment?.pickupArranged ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 shrink-0">
                    <Check className="size-3 stroke-[2.5]" />
                    <T source="Pickup arranged" />
                  </span>
                ) : null}
              </div>
              <DialogDescription className="text-xs text-muted-foreground font-mono mt-0.5">
                {assignment?.officialReference ?? <T source="Booking pickup details" />}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <DialogBody className="space-y-4 pt-1">
          {loading && (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground py-4 justify-center">
              <LoaderCircle className="size-4 animate-spin" />
              <T source="Loading pickup details…" />
            </p>
          )}

          {assignment && (
            <div className="rounded-2xl border border-border/70 bg-card p-4 space-y-3 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-2.5 text-xs">
                <div className="flex items-center gap-2 font-semibold text-foreground">
                  <Calendar className="size-4 text-muted-foreground shrink-0" />
                  <bdi dir="ltr" className="tabular-nums font-semibold">{displayDate(assignment.serviceDate ?? "")}</bdi>
                </div>
                <div className="inline-flex items-center gap-1.5 rounded-lg bg-muted/60 border border-border/50 px-2.5 py-1 text-xs font-medium text-muted-foreground shadow-2xs">
                  <Clock className="size-3.5 text-primary shrink-0" />
                  <span><T source="Tour Time Slot" />:</span>
                  <bdi dir="ltr" className="font-bold tabular-nums text-foreground">{assignment.departureLocalTime ?? "—"}</bdi>
                </div>
              </div>

              <div className="space-y-3 pt-0.5 text-xs">
                {/* Hotel pickup row: label on left, hotel name on right same as room */}
                <div className="flex items-start justify-between gap-3">
                  <span className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground flex items-center gap-1.5 shrink-0 pt-0.5">
                    <Building2 className="size-3.5 text-muted-foreground shrink-0" />
                    <T source="Hotel pickup" />
                  </span>
                  <div className="text-end font-semibold text-xs sm:text-sm text-foreground break-words max-w-[68%]">
                    {assignment.pickupHotelName ? (
                      <span className="break-words font-semibold text-foreground">
                        {assignment.pickupHotelName}
                      </span>
                    ) : (
                      <span className="italic font-normal text-muted-foreground text-xs">
                        <T source="No hotel specified" />
                      </span>
                    )}
                  </div>
                </div>

                {/* Room row: label on left, room number/badge on right */}
                <div className="flex items-center justify-between gap-3 pt-2.5 border-t border-border/50">
                  <span className="text-[10px] uppercase font-bold tracking-wider text-muted-foreground flex items-center gap-1.5 shrink-0">
                    <DoorClosed className="size-3.5 text-muted-foreground shrink-0" />
                    <T source="Room" />
                  </span>
                  {assignment.roomNumber?.trim() ? (
                    <div className="inline-flex items-center gap-1.5 rounded-lg bg-muted/60 border border-border/60 px-2.5 py-1 font-mono font-bold text-xs tabular-nums text-foreground shadow-2xs">
                      <bdi dir="ltr">{assignment.roomNumber}</bdi>
                    </div>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                      <AlertCircle className="size-2.5 shrink-0" aria-hidden="true" />
                      <T source="Room not filled yet" />
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}

          {assignment?.pickupNeedsReconfirmation && (
            <div role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/[0.08] p-3 text-xs space-y-1">
              <p className="flex items-center gap-1.5 font-bold text-amber-900 dark:text-amber-200">
                <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <T source="Tour departure was moved" />
              </p>
              <p className="text-amber-800 dark:text-amber-300 leading-snug">
                <T source="The tour schedule was rescheduled. Please verify or update the hotel pickup time for the new departure and save to confirm." />
              </p>
            </div>
          )}

          {Boolean(missing?.length) && (
            <div role="status" className="rounded-xl border border-amber-500/20 bg-amber-500/[0.04] p-3 text-xs space-y-2">
              <p className="flex items-center gap-2 font-semibold text-amber-900 dark:text-amber-200">
                <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <T source="Booking details still needed" />
              </p>
              <ul className="mt-1.5 list-disc ps-5 text-muted-foreground space-y-0.5">
                {missing!.map((item) => (
                  <li key={item.key}>
                    {t(item.title)}{item.passengerSlotLabel ? <T source={"· {value0}"} values={{ value0: (t(item.passengerSlotLabel)) }} /> : ""}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-muted-foreground">
                <T source="Pickup can still be saved. These booking requirements remain outstanding." />
              </p>
            </div>
          )}

          {warningsError && (
            <div role="status" className="rounded-xl border bg-muted/30 p-3 text-xs flex items-center justify-between gap-3">
              <div>
                <p className="font-semibold"><T source="Warnings unavailable" /></p>
                <p className="mt-0.5 text-muted-foreground"><T source="You can still save pickup. Retry to check missing booking requirements." /></p>
              </div>
              <Button type="button" variant="ghost" size="sm" onClick={() => setWarningKey((key) => key + 1)}>
                <RotateCcw className="size-3.5" />
                <T source="Retry warnings" />
              </Button>
            </div>
          )}

          {error && (
            <div role="alert" className="rounded-xl border border-destructive/25 bg-destructive/5 p-3 text-sm text-destructive">
              <p>{t(error)}</p>
              {(needsReload || !assignment) && (
                <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => setLoadKey((key) => key + 1)}>
                  <RotateCcw className="size-3.5" />
                  <T source="Reload current values" />
                </Button>
              )}
            </div>
          )}

          {/* Read-Only View (for Partners) */}
          {mode === "partner" ? (
            assignment && !loading && (
              <div className="space-y-4 pt-1 animate-in fade-in-50 duration-200">
                <div
                  className={cn(
                    "rounded-2xl border p-4 flex items-center justify-between gap-3 shadow-2xs",
                    assignment.pickupNeedsReconfirmation
                      ? "border-amber-500/30 bg-amber-500/[0.05]"
                      : "border-emerald-500/25 bg-emerald-500/[0.04]"
                  )}
                >
                  <div className="flex items-center gap-3.5">
                    <div
                      className={cn(
                        "grid size-11 place-items-center rounded-xl shrink-0",
                        assignment.pickupNeedsReconfirmation
                          ? "bg-amber-500/10 text-amber-700 dark:text-amber-300"
                          : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                      )}
                    >
                      <Clock className="size-5" />
                    </div>
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        <T source="Pickup time" />
                      </p>
                      <p className="text-2xl font-bold font-mono tracking-tight text-foreground tabular-nums mt-0.5">
                        <bdi dir="ltr">{assignment.pickupLocalTime ?? "—"}</bdi>
                      </p>
                    </div>
                  </div>
                  {assignment.pickupNeedsReconfirmation ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 border border-amber-500/25 px-3 py-1 text-xs font-bold text-amber-800 dark:text-amber-300 shrink-0">
                      <AlertTriangle className="size-3.5 stroke-[2.5]" />
                      <T source="Update pending" />
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 px-3 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300 shrink-0">
                      <Check className="size-3.5 stroke-[2.5]" />
                      <T source={assignment.pickupArranged ? "Pickup arranged" : "Pending"} />
                    </span>
                  )}
                </div>

                <div className="space-y-1.5">
                  <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                    <T source="Guest instructions" />
                  </span>
                  <div className="rounded-xl border border-border bg-card p-3.5 text-xs text-foreground leading-relaxed min-h-16 shadow-2xs">
                    {assignment.pickupPartnerNote ? (
                      <p className="whitespace-pre-wrap font-medium">{assignment.pickupPartnerNote}</p>
                    ) : (
                      <p className="text-muted-foreground italic"><T source="No specific instructions provided." /></p>
                    )}
                  </div>
                </div>
              </div>
            )
          ) : (
            <>
              {assignment && !loading && !canEdit && (
                <p role="status" className="text-xs text-muted-foreground">
                  <T source="Pickup editing is unavailable for this booking or your role." />
                </p>
              )}
              <fieldset disabled={busy || loading || !canEdit || needsReload} className="space-y-4 disabled:opacity-60">
                <div className="space-y-1.5">
                  <label htmlFor="booking-pickup-time" className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                    <Clock className="size-3.5 text-muted-foreground" />
                    <span><T source="Pickup time" /></span>
                    <RequiredLabel />
                  </label>
                  <div className="max-w-44">
                    <Input
                      id="booking-pickup-time"
                      type="time"
                      required
                      value={time}
                      onChange={(event) => {
                        setTime(event.target.value);
                        setSaved(null);
                      }}
                      dir="ltr"
                      className="h-10 text-base font-semibold font-mono tabular-nums rounded-xl"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label htmlFor="booking-pickup-instructions" className="text-xs font-semibold text-foreground">
                      <T source="Guest instructions" />
                    </label>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 px-2.5 rounded-lg text-xs font-semibold text-foreground cursor-pointer hover:border-primary active:scale-95 transition-all"
                        onClick={() => {
                          setInstructions("Gate");
                          setSaved(null);
                        }}
                      >
                        <T source="Gate" />
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 px-2.5 rounded-lg text-xs font-semibold text-foreground cursor-pointer hover:border-primary active:scale-95 transition-all"
                        onClick={() => {
                          setInstructions("Reception");
                          setSaved(null);
                        }}
                      >
                        <T source="Reception" />
                      </Button>
                    </div>
                  </div>

                  <textarea
                    id="booking-pickup-instructions"
                    dir="auto"
                    value={instructions}
                    maxLength={1000}
                    rows={3}
                    aria-describedby="pickup-quick-fill-hint pickup-instructions-count"
                    placeholder={t("e.g. Please wait in the main lobby 10 minutes before the tour time slot...")}
                    onChange={(event) => {
                      setInstructions(event.target.value);
                      setSaved(null);
                    }}
                    className="w-full resize-y rounded-xl border border-border bg-background p-3 text-xs leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring transition-all"
                  />
                  <span id="pickup-quick-fill-hint" className="sr-only">
                    <T source="Quick fill replaces instructions" />
                  </span>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                    <span><T source="Shared with partner and guest vouchers" /></span>
                    <span id="pickup-instructions-count" className="tabular-nums font-mono" dir="ltr">{instructions.length}/1000</span>
                  </div>
                </div>
              </fieldset>
            </>
          )}

          {saved && (
            <p role="status" className="flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
              <Check className="size-4 stroke-[2.5]" />
              <T source="Pickup saved" />
            </p>
          )}

          {refreshError && saved && (
            <div role="alert" className="rounded-xl border border-amber-500/25 p-3 text-xs flex items-center justify-between gap-3">
              <p><T source="Pickup was saved, but booking data could not refresh." /></p>
              <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => { void refresh(saved); }}>
                <RotateCcw className="size-3.5" />
                <T source="Retry refresh" />
              </Button>
            </div>
          )}
        </DialogBody>

        <DialogFooter className="gap-2 sm:gap-2 pt-2 border-t border-border/50">
          <Button type="button" variant="outline" disabled={busy} onClick={onClose} className="rounded-xl">
            <T source="Close" />
          </Button>
          {mode === "platform" && (
            <Button
              type="button"
              permission="pickups.edit"
              disabled={busy || loading || !canEdit || needsReload || Boolean(unchanged) || !validTime(time) || instructions.length > 1000}
              onClick={() => { void save(); }}
              className="rounded-xl gap-2 font-semibold"
            >
              {busy ? <LoaderCircle className="size-4 animate-spin" /> : <Check className="size-4" />}
              <T source={assignment?.pickupNeedsReconfirmation ? "Reconfirm pickup" : "Save pickup"} />
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </DialogRoot>
  );
}
