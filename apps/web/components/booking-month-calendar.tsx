"use client";
import { readBookingCalendar } from "@/lib/booking-calendar";

import { useEffect, useState } from "react";
import { Popover } from "radix-ui";
import { CalendarDays, ChevronLeft, ChevronRight, LoaderCircle } from "lucide-react";

import { T, useT } from "@/components/localization-provider";
import { uiDateTimeFormat, currentUiLocale  } from "@/lib/locale-format";
import { cn } from "@/lib/utils";


function monthKey(year: number, month: number) { return `${year}-${String(month + 1).padStart(2, "0")}`; }
function cairoToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

/**
 * Read-only month calendar with the number of bookings on each tour day.
 * Reads complete scoped counts from the backend, without fetching private booking detail rows.
 */
export function BookingMonthCalendar({
  base,
  partnerCompanyId,
  refreshKey = 0,
  selectedDate,
  onSelectDate,
}: Readonly<{
  base: string;
  partnerCompanyId?: string;
  refreshKey?: number;
  selectedDate?: string | null;
  onSelectDate?: (date: string) => void;
}>) {
  const t = useT();
  const today = cairoToday();
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(() => ({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) - 1 }));
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  const [retry, setRetry] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController(), key = monthKey(cursor.year, cursor.month);
    const lastDay = new Date(Date.UTC(cursor.year, cursor.month + 1, 0)).getUTCDate();
    setCounts(null); setFailed(false);
    void readBookingCalendar(base, `${key}-01`, `${key}-${String(lastDay).padStart(2, "0")}`, controller.signal, partnerCompanyId)
      .then((result) => { if (!controller.signal.aborted) setCounts(result.days); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [open, base, cursor, partnerCompanyId, refreshKey, retry]);

  const locale = currentUiLocale();
  const first = new Date(Date.UTC(cursor.year, cursor.month, 1));
  const daysInMonth = new Date(Date.UTC(cursor.year, cursor.month + 1, 0)).getUTCDate();
  const leading = first.getUTCDay();
  const monthLabel = uiDateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(first);
  const weekdays = Array.from({ length: 7 }, (_, index) =>
    uiDateTimeFormat(locale, { weekday: "narrow", timeZone: "UTC" }).format(new Date(Date.UTC(2023, 0, 1 + index))));
  const key = monthKey(cursor.year, cursor.month);
  const monthTotal = counts ? Object.values(counts).reduce((sum, value) => sum + value, 0) : 0;
  const shift = (step: number) => setCursor(({ year, month }) => {
    const value = month + step;
    return { year: year + Math.floor(value / 12), month: ((value % 12) + 12) % 12 };
  });

  return <Popover.Root open={open} onOpenChange={setOpen}>
    <Popover.Trigger asChild>
      <button type="button" aria-label={t("Bookings calendar")} title={t("Bookings calendar")}
        className={cn("relative grid size-9 place-items-center rounded-full border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37] cursor-pointer",
          selectedDate || open ? "fp-selected-control border-[#0b1329] dark:border-[#d4af37] shadow-xs" : "border-[#0b1329]/15 bg-white text-[#0b1329] hover:border-[#d4af37] hover:bg-[#d4af37]/10 dark:border-white/15 dark:bg-white/5 dark:text-white")}>
        <CalendarDays className="size-4" aria-hidden="true" />
        {selectedDate && (
          <span className="absolute -top-0.5 -end-0.5 size-2 rounded-full bg-emerald-500 ring-2 ring-background" />
        )}
      </button>
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content align="end" sideOffset={8} collisionPadding={12}
        className="z-50 w-[25rem] max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-2xl border border-[#e5e0d2] bg-white text-[#0b1329] shadow-xl outline-none motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0 motion-safe:data-[state=open]:zoom-in-95 dark:border-white/10 dark:bg-[#111c36] dark:text-white">
        <div className="flex items-center justify-between gap-2 border-b border-[#d4af37]/30 bg-gradient-to-r from-white via-[#faf6eb] to-[#f4ebd6] px-3 py-2.5 text-[#0b1329] dark:border-transparent dark:bg-none dark:bg-[#0b1329] dark:text-white">
          <button type="button" onClick={() => shift(-1)} aria-label={t("Previous month")}
            className="grid size-7 place-items-center rounded-full text-[#5a6378] hover:bg-[#d4af37]/15 hover:text-[#0b1329] dark:text-white/80 dark:hover:bg-white/10 dark:hover:text-[#d4af37]"><ChevronLeft className="size-4 rtl:rotate-180" aria-hidden="true" /></button>
          <p className="text-sm font-black uppercase tracking-wide text-[#0b1329] dark:text-white" aria-live="polite">{monthLabel}</p>
          <button type="button" onClick={() => shift(1)} aria-label={t("Next month")}
            className="grid size-7 place-items-center rounded-full text-[#5a6378] hover:bg-[#d4af37]/15 hover:text-[#0b1329] dark:text-white/80 dark:hover:bg-white/10 dark:hover:text-[#d4af37]"><ChevronRight className="size-4 rtl:rotate-180" aria-hidden="true" /></button>
        </div>
        <div className="p-4">
          <div className="grid grid-cols-7 text-center text-[10px] font-bold uppercase text-[#8a6d1f] dark:text-[#d4af37]" aria-hidden="true">
            {weekdays.map((day, index) => <span key={index} className="py-1">{day}</span>)}
          </div>
          <ol className="grid grid-cols-7 gap-1" aria-label={monthLabel}>
            {Array.from({ length: leading }, (_, index) => <li key={`empty-${index}`} aria-hidden="true" />)}
            {Array.from({ length: daysInMonth }, (_, index) => {
              const day = `${key}-${String(index + 1).padStart(2, "0")}`;
              const count = counts?.[day] ?? 0;
              const isSelected = selectedDate === day;
              return <li key={day}>
                <button
                  type="button"
                  onClick={() => {
                    onSelectDate?.(day);
                    setOpen(false);
                  }}
                  aria-label={counts ? t("{day}: {count} bookings", { day: index + 1, count }) : t("{day}: booking counts unavailable", { day: index + 1 })}
                  className={cn("relative flex h-12 w-full flex-col items-center justify-center rounded-lg text-base font-semibold transition-all cursor-pointer hover:scale-105 active:scale-95",
                    isSelected
                      ? "fp-selected-control ring-2 ring-[#d4af37] dark:bg-white shadow-xs font-bold"
                      : day === today
                      ? "ring-2 ring-[#d4af37] bg-[#d4af37]/10 text-foreground"
                      : count > 0
                      ? "bg-[#f8f6f0] hover:bg-[#eae4d3] text-foreground dark:bg-white/5 dark:hover:bg-white/10"
                      : "text-[#5a6378] hover:bg-muted/40 dark:text-white/50"
                  )}
                >
                  <span aria-hidden="true">{index + 1}</span>
                  {count > 0 && <span aria-hidden="true" className={cn("mt-0.5 min-w-4 rounded-full px-1 text-[11px] font-semibold leading-[16px]", isSelected ? "bg-[#d4af37] text-[#0b1329]" : "bg-[#d4af37] text-[#0b1329]")}>{count}</span>}
                </button>
              </li>;
            })}
          </ol>
        </div>
        <p className="flex items-center justify-between gap-2 border-t border-[#e5e0d2] px-3 py-2 text-[11px] text-[#5a6378] dark:border-white/10 dark:text-white/65">
          {failed ? <T source="Bookings could not be loaded" /> : !counts ? <span className="flex items-center gap-1.5"><LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /><T source="Updating bookings…" /></span> :
            <span><T source="{count} bookings this month" values={{ count: monthTotal }} /></span>}
          {failed && <button type="button" onClick={() => setRetry((value) => value + 1)} className="font-semibold text-[#8a6d1f] hover:underline dark:text-[#e6c55a]"><T source="Try again" /></button>}
          {cursor.year !== Number(today.slice(0, 4)) || cursor.month !== Number(today.slice(5, 7)) - 1 ?
            <button type="button" className="font-semibold text-[#8a6d1f] hover:underline dark:text-[#e6c55a]"
              onClick={() => setCursor({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) - 1 })}><T source="Today" /></button> : null}
        </p>
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>;
}
