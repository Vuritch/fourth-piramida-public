"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Clock, MessageSquare, RefreshCw, Truck, AlertTriangle } from "lucide-react";
import { T, useT } from "./localization-provider";
import { Button } from "./ui/button";
import { readApiData, fetchApiResponse as fetch } from "@/lib/api-fetch";
import { currentUiLocale, uiDateTimeFormat } from "@/lib/locale-format";
import { cn } from "@/lib/utils";

export type BookingPickupInfo = Readonly<{
  pickupLocalTime: string | null;
  pickupPartnerNote: string | null;
  pickupAssignedAt: string | null;
  serviceDate: string | null;
  departureLocalTime: string | null;
  pickupNeedsReconfirmation?: boolean | null | undefined;
}>;

function validPickup(value: unknown): value is BookingPickupInfo {
  if (!value || typeof value !== "object") return false;
  const pickup = value as BookingPickupInfo;
  return (
    [pickup.pickupLocalTime, pickup.departureLocalTime].every(
      (time) => time === null || (typeof time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(time))
    ) &&
    (pickup.pickupPartnerNote === null || typeof pickup.pickupPartnerNote === "string") &&
    [pickup.serviceDate, pickup.pickupAssignedAt].every(
      (date) => date === null || (typeof date === "string" && Number.isFinite(Date.parse(date)))
    )
  );
}

function timeLabel(time: string): string {
  return uiDateTimeFormat(currentUiLocale(), { hour: "2-digit", minute: "2-digit", hour12: false, hourCycle: "h23", timeZone: "UTC" }).format(
    new Date(`2000-01-01T${time}:00Z`)
  );
}

/** A modern logistics arrangement panel, unifying pickup time with hotel accommodation. */
export function BookingPickupSummary({
  base,
  bookingId,
  initial,
  closed,
  children,
  embedded = false,
}: Readonly<{
  base: string;
  bookingId: string;
  initial: BookingPickupInfo;
  closed: boolean;
  children?: React.ReactNode;
  embedded?: boolean;
}>) {
  const t = useT(),
    [pickup, setPickup] = useState(initial),
    [error, setError] = useState(false),
    [loading, setLoading] = useState(false);
  const request = useRef<AbortController | null>(null);

  const reload = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    try {
      const value = await fetch(`${base}/submitted/${encodeURIComponent(bookingId)}/pickup-assignment`, {
        cache: "no-store",
        signal: controller.signal,
      }).then(readApiData<unknown>);
      if (!validPickup(value)) throw new Error("Invalid pickup details");
      if (!controller.signal.aborted) {
        setPickup(value);
        setError(false);
      }
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [base, bookingId]);

  useEffect(() => {
    setPickup(initial);
    setError(false);
    return () => request.current?.abort();
  }, [initial]);

  const arranged = Boolean(pickup.pickupLocalTime);

  return (
    <section
      aria-label={t("Pickup arrangement")}
      data-booking-pickup-summary
      aria-busy={loading}
      className={cn(
        "min-w-0 transition-all",
        embedded
          ? ""
          : "overflow-hidden rounded-2xl border border-border bg-card shadow-2xs"
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 border-b border-border/60">
        <h4 className="flex items-center gap-2 text-xs sm:text-sm font-semibold tracking-tight text-foreground">
          <Truck className="size-4 text-primary" aria-hidden="true" />
          <T source="Pickup arrangement" />
        </h4>
        <span
          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-wide border ${
            closed
              ? "bg-muted text-muted-foreground border-border/60"
              : pickup.pickupNeedsReconfirmation
              ? "bg-amber-500/10 text-amber-800 dark:text-amber-200 border-amber-500/25"
              : arranged
              ? "bg-emerald-500/10 text-emerald-800 dark:text-emerald-200 border-emerald-500/25"
              : "bg-muted text-muted-foreground border-border/60"
          }`}
        >
          <T
            source={
              closed
                ? "Booking closed · read-only"
                : pickup.pickupNeedsReconfirmation
                ? "Needs reconfirmation"
                : arranged
                ? "Arranged by Admin"
                : "Not arranged yet"
            }
          />
        </span>
      </div>

      <div className="p-3.5 sm:p-4 space-y-3.5">
        {pickup.pickupNeedsReconfirmation && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/[0.08] p-3 text-xs space-y-1">
            <p className="font-semibold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
              <AlertTriangle className="size-3.5 text-amber-600 dark:text-amber-400" />
              <T source="Tour departure was moved" />
            </p>
            <p className="text-amber-800 dark:text-amber-300 leading-snug">
              <T source="The tour schedule was rescheduled. Platform operations will reconfirm the updated pickup time shortly." />
            </p>
          </div>
        )}
        {arranged ? (
          <>
            {pickup.serviceDate && (
              <p className="text-[11px] text-muted-foreground">
                {uiDateTimeFormat(currentUiLocale(), { dateStyle: "medium", timeZone: "UTC" }).format(
                  new Date(pickup.serviceDate)
                )}{" "}
                · <T source="Times are local to the tour" />
              </p>
            )}
            <dl className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl bg-primary/5 border border-primary/15 p-3 space-y-0.5">
                <dt className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                  <Clock className="size-3 text-primary" aria-hidden="true" />
                  <T source="Pickup time" />
                </dt>
                <dd data-pickup-time className="text-lg sm:text-xl font-bold tabular-nums text-foreground">
                  {timeLabel(pickup.pickupLocalTime!)}
                </dd>
              </div>
              <div className="rounded-xl border border-border/60 bg-muted/20 p-3 space-y-0.5">
                <dt className="text-[11px] font-medium text-muted-foreground">
                  <T source="Tour Time Slot" />
                </dt>
                <dd className="text-base sm:text-lg font-bold tabular-nums text-foreground">
                  {pickup.departureLocalTime ? (
                    timeLabel(pickup.departureLocalTime)
                  ) : (
                    <span className="text-xs font-normal text-muted-foreground">
                      <T source="See tour schedule" />
                    </span>
                  )}
                </dd>
              </div>
            </dl>
          </>
        ) : (
          !closed && (
            <p className="text-xs leading-relaxed text-muted-foreground">
              <T source="Admin will share the pickup time and guest instructions here once arranged." />
            </p>
          )
        )}

        {children}

        {pickup.pickupPartnerNote && (
          <div
            className="space-y-1.5 rounded-xl border border-primary/20 bg-primary/[0.03] p-3 text-xs"
            data-pickup-guest-instructions
          >
            <p className="flex items-center gap-1.5 font-semibold text-foreground text-[11px] uppercase tracking-wider">
              <MessageSquare className="size-3.5 text-primary" aria-hidden="true" />
              <T source="Admin's guest instructions" />
            </p>
            <p
              dir="auto"
              className="whitespace-pre-wrap break-words text-xs sm:text-sm leading-relaxed text-foreground/90 [overflow-wrap:anywhere]"
            >
              {pickup.pickupPartnerNote}
            </p>
          </div>
        )}

        {pickup.pickupAssignedAt && (
          <p className="text-[10px] text-muted-foreground">
            <T
              source="Last updated {date}"
              values={{
                date: uiDateTimeFormat(currentUiLocale(), {
                  dateStyle: "medium",
                  timeStyle: "short",
                }).format(new Date(pickup.pickupAssignedAt)),
              }}
            />
          </p>
        )}
      </div>

      {error && (
        <div role="alert" className="space-y-2 border-t border-amber-500/20 bg-amber-500/5 p-3 text-xs">
          <p>
            <T source="Pickup updates couldn't be loaded. Showing the last saved details." />
          </p>
          <Button variant="outline" size="sm" disabled={loading} onClick={() => void reload()} className="h-7 text-xs gap-1.5">
            <RefreshCw className="size-3" aria-hidden="true" />
            <T source="Retry pickup details" />
          </Button>
        </div>
      )}
    </section>
  );
}
