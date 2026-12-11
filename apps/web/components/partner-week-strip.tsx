"use client";
import { readBookingCalendar } from "@/lib/booking-calendar";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { T } from "@/components/localization-provider";
import { uiDateTimeFormat, currentUiLocale  } from "@/lib/locale-format";
import { cn } from "@/lib/utils";


function cairoDay(offset = 0) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" })
    .format(new Date());
  return new Date(Date.parse(`${parts}T00:00:00Z`) + offset * 86400000).toISOString().slice(0, 10);
}

/**
 * Read-only strip of the next seven days with the number of departing bookings each day.
 * Uses complete backend aggregates; failed reads remain visible with a retry action.
 */
export function PartnerWeekStrip() {
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  const [failed, setFailed] = useState(false), [reload, setReload] = useState(0);
  const days = Array.from({ length: 7 }, (_, offset) => cairoDay(offset));

  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    void readBookingCalendar("/api/partner/bookings", cairoDay(0), cairoDay(6), controller.signal)
      .then((result) => { if (!controller.signal.aborted) setCounts(result.days); })
      .catch(() => { if (!controller.signal.aborted) { setCounts(null); setFailed(true); } });
    const timer = window.setInterval(() => { if (!document.hidden) setReload((value) => value + 1); }, 60000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [reload]);

  if (!counts) return failed ? <p role="alert" className="flex items-center justify-between gap-3 rounded-2xl border p-4 text-sm text-muted-foreground"><T source="Booking counts unavailable" /><button type="button" className="font-semibold text-foreground hover:underline" onClick={() => setReload((value) => value + 1)}><T source="Try again" /></button></p> : null;

  const locale = currentUiLocale();
  const weekday = uiDateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
  const dayNumber = uiDateTimeFormat(locale, { day: "numeric", timeZone: "UTC" });
  const total = Object.values(counts).reduce((sum, value) => sum + value, 0);

  return (
    <section aria-labelledby="partner-week-strip-title">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="partner-week-strip-title"
            className="text-2xl font-black uppercase leading-tight tracking-tight text-[#0b1329] after:mt-2 after:block after:h-1 after:w-12 after:rounded-full after:bg-[#d4af37] dark:text-white">
            <T source="This week's tour time slots" />
          </h2>
          <p className="mt-3 text-sm text-[#5a6378] dark:text-white/65">
            <T source="{count} bookings with tour time slots in the next 7 days." values={{ count: total }} />
          </p>
        </div>
        <Link href="/partner/bookings" className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0b1329] hover:text-[#8a6d1f] dark:text-[#e6c55a]">
          <T source="Reservations Desk" /><ArrowRight className="size-4 rtl:rotate-180" aria-hidden="true" />
        </Link>
      </div>

      <ol className="grid grid-cols-7 overflow-hidden rounded-2xl bg-card shadow-sm ring-1 ring-[#e5e0d2] dark:ring-white/10">
        {days.map((day, index) => {
          const count = counts[day] ?? 0;
          const date = new Date(`${day}T00:00:00Z`);
          return (
            <li key={day} className={cn(index > 0 && "border-s border-[#e5e0d2] dark:border-white/10")}>
              <Link href={`/partner/bookings?serviceFrom=${day}&serviceTo=${day}`}
                className={cn("flex h-full flex-col items-center gap-1 px-1 py-4 text-center transition hover:bg-[#f8f6f0] dark:hover:bg-white/5",
                  index === 0 && "bg-[#d4af37]/10")}>
                <span className="text-[10px] font-bold uppercase tracking-[0.15em] text-[#8a6d1f] dark:text-[#d4af37]">{weekday.format(date)}</span>
                <span className="text-xl font-black text-[#0b1329] dark:text-white">{dayNumber.format(date)}</span>
                <span className={cn("mt-1 inline-flex min-w-7 items-center justify-center rounded-full px-2 py-0.5 text-xs font-bold",
                  count > 0 ? "bg-[#d4af37] text-[#0b1329] shadow-xs dark:bg-[#d4af37] dark:text-[#0b1329]" : "text-[#5a6378]/60 dark:text-white/30")}>
                  {count > 0 ? count : "—"}
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
