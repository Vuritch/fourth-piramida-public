"use client";
import { completeSavedCallback } from "@/lib/saved-refresh";


import { useEffect, useState } from "react";
import { T, useT } from "@/components/localization-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { toast } from "@/components/ui/toast";
import { requestErrorMessage, fetchApiResponse as fetch } from "@/lib/api-fetch";
import {
  AlertTriangle,
  ArrowRight,
  ArrowRightLeft,
  Calendar,
  CalendarCheck,
  ChevronDown,
  Clock,
  Info,
  LoaderCircle,
  ShieldCheck,
  Users,
} from "lucide-react";

type Preview = {
  previewToken: string;
  affectedBookingsCount: number;
  affectedPassengersCount: number;
  canMove: boolean;
  issues: string[];
  bookings: { id: string; reference: string; partnerCompanyName: string; guestLanguageCode: string }[];
};

async function read<T>(response: Response): Promise<T> {
  const result = await response.json();
  if (!response.ok) throw new Error(result.message ?? "Tour Time Slot operation failed.");
  return result.data;
}

export function ProductDepartureMove({
  productId,
  selectedDate,
  onChanged,
}: Readonly<{ productId: string; selectedDate: string; onChanged: () => void }>) {
  const t = useT();
  const [fromDate, setFromDate] = useState(selectedDate);
  const [fromTime, setFromTime] = useState("");
  const [toDate, setToDate] = useState("");
  const [toTime, setToTime] = useState("");
  const [times, setTimes] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const path = `/api/platform/catalog/products/${productId}/departures`;

  useEffect(() => {
    setFromDate(selectedDate);
    setConfirm(false);
  }, [selectedDate, productId]);

  useEffect(() => {
    if (!toDate) return;
    const controller = new AbortController();
    setTimes([]);
    void fetch(`/api/platform/catalog/products/${productId}/availability/window?date=${toDate}&existing=1`, {
      signal: controller.signal,
    })
      .then(async (res) => (res.ok ? await read<{ departures: { localTime: string }[] }>(res) : { departures: [] }))
      .then((result) => {
        if (!controller.signal.aborted) {
          setTimes(result.departures.map((item) => item.localTime));
          if (result.departures.length) setToTime(result.departures[0]!.localTime);
        }
      })
      .catch((cause) => {
        if (!controller.signal.aborted) {
          setError(requestErrorMessage(cause, "Unable to load tour time slots."));
        }
      });
    return () => controller.abort();
  }, [productId, toDate]);

  // Auto-preview affected bookings whenever dates or times are configured
  useEffect(() => {
    if (!fromDate || !toDate) {
      setPreview(null);
      setPreviewLoading(false);
      return;
    }
    const controller = new AbortController();
    setPreviewLoading(true);
    const timer = setTimeout(() => {
      const body = {
        fromDate,
        fromTime: fromTime || null,
        toDate,
        toTime: toTime || null,
      };
      void fetch(`${path}/move-preflight`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      })
        .then(read<Preview>)
        .then((result) => {
          if (!controller.signal.aborted) {
            setPreview(result);
            setPreviewLoading(false);
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) setPreviewLoading(false);
        });
    }, 250);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [path, fromDate, fromTime, toDate, toTime]);

  function invalidate() {
    setConfirm(false);
    setNotice("");
  }

  async function run(execute: boolean) {
    setBusy(true);
    setError("");
    try {
      const body = {
        fromDate,
        fromTime: fromTime || null,
        toDate,
        toTime: toTime || null,
        ...(execute ? { reason: reason.trim(), confirm, previewToken: preview?.previewToken } : {}),
      };
      const result = await fetch(`${path}/${execute ? "move" : "move-preflight"}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }).then(read<Preview>);

      if (execute) {
        invalidate();
        const successMsg = "Bookings moved and partners notified. Confirmed prices were preserved.";
        setNotice(successMsg);
        toast.success(t(successMsg));
        await completeSavedCallback(() => onChanged());
      } else {
        setPreview(result);
        if (result.issues.length) {
          toast.error(t(result.issues[0] ?? "Booking issues detected."));
        }
      }
    } catch (cause) {
      const msg = requestErrorMessage(cause, "Tour Time Slot operation failed.");
      toast.error(t(msg));
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="group rounded-2xl border border-[#e5e0d2] dark:border-[#1e293b] bg-white dark:bg-[#0e172e] p-4 sm:p-5 shadow-xs transition-all">
      <summary className="flex items-center justify-between cursor-pointer list-none font-bold text-xs sm:text-sm text-foreground select-none">
        <div className="flex items-center gap-2.5">
          <div className="size-8 rounded-xl bg-[#f5efe6] dark:bg-[#1e293b] text-[#8a6d1f] dark:text-[#d4af37] flex items-center justify-center shrink-0">
            <ArrowRightLeft className="size-4" />
          </div>
          <div>
            <span className="text-foreground"><T source="Move existing bookings to another tour time slot" /></span>
            <p className="text-[11px] font-normal text-muted-foreground">
              <T source="Operational migration tool for confirmed reservations" />
            </p>
          </div>
        </div>
        <ChevronDown className="size-4 text-muted-foreground transition-transform duration-200 group-open:rotate-180" />
      </summary>

      <div className="mt-4 pt-4 border-t border-[#e5e0d2] dark:border-[#1e293b] space-y-4 text-xs sm:text-sm">
        {/* Operational Guidance Callout */}
        <div className="flex items-start gap-2.5 rounded-xl border border-[#d4af37]/30 bg-[#fdfbf7] dark:bg-[#1a233b]/30 p-3 text-xs text-muted-foreground">
          <ShieldCheck className="size-4 text-[#8a6d1f] dark:text-[#d4af37] shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <T source="Use this only when existing confirmed bookings must move. Ordinary schedule edits apply to new bookings only." />
          </p>
        </div>

        {error && (
          <p role="alert" className="rounded-xl border border-destructive/50 bg-destructive/10 p-3 text-xs text-destructive font-medium">
            {t(error)}
          </p>
        )}
        {notice && (
          <p role="status" className="rounded-xl border border-emerald-500/50 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-400 font-semibold flex items-center gap-2">
            <ShieldCheck className="size-4 shrink-0" />
            <span>{t(notice)}</span>
          </p>
        )}

        {/* Source ➔ Destination Directional Cards */}
        <div className="grid gap-4 lg:grid-cols-2">
          {/* Source Departure Panel */}
          <div className="rounded-xl border border-[#e5e0d2] dark:border-[#1e293b] bg-background/50 p-3.5 sm:p-4 space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-border/50 text-foreground font-semibold text-xs">
              <Calendar className="size-3.5 text-[#8a6d1f] dark:text-[#d4af37]" />
              <T source="Source Tour Time Slot (From)" />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1.5 font-medium text-xs">
                <span className="text-foreground"><T source="From service date" /></span>
                <Input
                  type="date"
                  aria-label={t("From service date")}
                  value={fromDate}
                  onChange={(e) => {
                    setFromDate(e.target.value);
                    invalidate();
                  }}
                />
              </label>
              <label className="grid gap-1.5 font-medium text-xs">
                <span className="text-foreground"><T source="From tour time slot (blank = entire day)" /></span>
                <Input
                  type="time"
                  aria-label={t("From tour time slot (blank = entire day)")}
                  value={fromTime}
                  onChange={(e) => {
                    setFromTime(e.target.value);
                    invalidate();
                  }}
                />
              </label>
            </div>
            <p className="text-[11px] text-muted-foreground flex items-center gap-1.5">
              <Info className="size-3 shrink-0" />
              <T source="Leave tour time slot blank to migrate all tour time slots on this date." />
            </p>
          </div>

          {/* Destination Departure Panel */}
          <div className="rounded-xl border border-[#e5e0d2] dark:border-[#1e293b] bg-background/50 p-3.5 sm:p-4 space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-border/50 text-foreground font-semibold text-xs">
              <CalendarCheck className="size-3.5 text-emerald-600 dark:text-emerald-400" />
              <T source="Destination Tour Time Slot (To)" />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1.5 font-medium text-xs">
                <span className="text-foreground"><T source="To service date" /></span>
                <Input
                  type="date"
                  aria-label={t("To service date")}
                  value={toDate}
                  onChange={(e) => {
                    setToDate(e.target.value);
                    setToTime("");
                    invalidate();
                  }}
                />
              </label>
              <label className="grid gap-1.5 font-medium text-xs">
                <span className="text-foreground"><T source="To tour time slot" /></span>
                <Select
                  aria-label={t("To tour time slot")}
                  className="h-10 w-full rounded-xl border border-[#e5e0d2] dark:border-[#1e293b] bg-background px-3"
                  value={toTime}
                  onChange={(e) => {
                    setToTime(e.target.value);
                    invalidate();
                  }}
                >
                  <option value="">{t("Default Tour Time Slot")}</option>
                  {times.map((time) => (
                    <option key={time} value={time}>{time}</option>
                  ))}
                </Select>
              </label>
            </div>
            <p className="text-[11px] text-muted-foreground flex items-center gap-1.5">
              <Clock className="size-3 shrink-0" />
              <T source="Target tour time slot schedule automatically refreshed." />
            </p>
          </div>
        </div>

        {/* Action Button */}
        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            disabled={busy || !fromDate || !toDate}
            onClick={() => void run(false)}
            className="rounded-xl border-[#e5e0d2] dark:border-[#1e293b] font-semibold text-xs h-9 gap-2"
          >
            <ArrowRight className="size-3.5" />
            <T source="Preview affected bookings" />
          </Button>
        </div>

        {previewLoading && !preview && (
          <div role="status" className="flex items-center gap-2.5 p-3.5 rounded-xl border border-[#e5e0d2] dark:border-[#1e293b] bg-[#fdfbf7] dark:bg-[#1a233b]/20 text-xs text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin text-[#8a6d1f] dark:text-[#d4af37]" />
            <span><T source="Calculating adjusted B2B pricing..." /></span>
          </div>
        )}

        {preview && (
          <div className="space-y-4 rounded-xl border border-[#d4af37]/40 bg-[#fdfbf7] dark:bg-[#1a233b]/30 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold text-foreground text-sm flex items-center gap-2">
                <Users className="size-4 text-[#8a6d1f] dark:text-[#d4af37]" />
                <span>
                  {t("{bookings} bookings · {guests} guests", {
                    bookings: preview.affectedBookingsCount,
                    guests: preview.affectedPassengersCount,
                  })}
                </span>
              </p>
              {preview.canMove && preview.affectedBookingsCount > 0 ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                  <ShieldCheck className="size-3" />
                  <T source="Ready to migrate" />
                </span>
              ) : null}
            </div>

            {preview.issues.map((issue) => (
              <p key={issue} role="alert" className="flex items-center gap-2 text-destructive font-semibold text-xs bg-destructive/10 border border-destructive/30 rounded-xl p-2.5">
                <AlertTriangle className="size-4 shrink-0" />
                <span>{t(issue)}</span>
              </p>
            ))}

            {preview.bookings.length > 0 ? (
              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                {preview.bookings.map((booking) => (
                  <div key={booking.id} className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg bg-background border border-border/60 text-xs">
                    <span className="font-mono font-bold text-foreground">{booking.reference}</span>
                    <span className="text-muted-foreground">{booking.partnerCompanyName}</span>
                    <span className="text-[11px] uppercase px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-semibold">
                      {booking.guestLanguageCode}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}

            <label className="grid gap-1.5 text-xs font-semibold">
              <span className="text-foreground flex items-center justify-between">
                <T source="Move reason" />
                <span className="text-[11px] font-normal text-muted-foreground">
                  <T source="(min 5 chars)" />
                </span>
              </span>
              <Input
                aria-label={t("Move reason")}
                value={reason}
                maxLength={500}
                placeholder={t("Reason for moving bookings (min 5 chars)")}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>

            <label className="flex items-center gap-2.5 cursor-pointer font-medium text-xs text-foreground select-none">
              <input
                type="checkbox"
                checked={confirm}
                onChange={(e) => setConfirm(e.target.checked)}
                className="size-4 rounded accent-[#d4af37]"
              />
              <span><T source="I confirm moving these bookings and notifying the partners." /></span>
            </label>

            <Button
              disabled={
                busy ||
                !preview.canMove ||
                !preview.affectedBookingsCount ||
                !confirm ||
                reason.trim().length < 5
              }
              onClick={() => void run(true)}
              className="w-full sm:w-auto font-bold rounded-xl bg-destructive text-white hover:bg-destructive/90 gap-2 h-10 px-5 shadow-sm"
            >
              {busy ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <ArrowRightLeft className="size-4" />
              )}
              <T source="Confirm and move bookings" />
            </Button>
          </div>
        )}
      </div>
    </details>
  );
}
