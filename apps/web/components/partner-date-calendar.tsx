"use client";

import { useLocalization, useT } from "@/components/localization-provider";
import { Button } from "@/components/ui/button";
import type { BookingDateDay } from "@fourth-piramida/access";
import { ChevronLeft, ChevronRight } from "lucide-react";
export function calendarRange(month: string) {
  const first = new Date(month + "-01T12:00:00Z");
  first.setUTCDate(first.getUTCDate() - (first.getUTCDay() + 6) % 7);
  const end = new Date(first);
  end.setUTCDate(end.getUTCDate() + 41);
  return {
    serviceFrom: first.toISOString().slice(0, 10),
    serviceTo: end.toISOString().slice(0, 10)
  };
}
export function PartnerDateCalendar({
  month,
  onMonthChange,
  days,
  loading,
  onInspect
}: {
  month: string;
  onMonthChange: (month: string) => void;
  days: BookingDateDay[];
  loading: boolean;
  onInspect: (day: BookingDateDay) => void;
}) {
  const t = useT(),
    {
      locale
    } = useLocalization();
  const first = new Date(month + "-01T12:00:00Z");
  const format = (date: Date, options: Intl.DateTimeFormatOptions) => date.toLocaleDateString(locale === "und" ? "en" : locale, {
    ...options,
    timeZone: "UTC"
  });
  const move = (offset: number) => {
    const next = new Date(first);
    next.setUTCMonth(next.getUTCMonth() + offset);
    onMonthChange(next.toISOString().slice(0, 7));
  };
  const {
    serviceFrom
  } = calendarRange(month);
  const byDate = new Map(days.map(day => [day.date, day]));
  return <div className="space-y-3" aria-busy={loading}>
    <div className="flex items-center justify-between gap-2"><Button type="button" variant="outline" size="sm" aria-label={t("Previous month")} onClick={() => move(-1)}><ChevronLeft className="size-4" /></Button><p className="text-sm font-semibold">{format(first, {
          month: "long",
          year: "numeric"
        })}</p><Button type="button" variant="outline" size="sm" aria-label={t("Next month")} onClick={() => move(1)}><ChevronRight className="size-4" /></Button></div>
    <div role="grid" aria-label={format(first, {
      month: "long",
      year: "numeric"
    })} className="space-y-1">
      <div role="row" className="grid grid-cols-7 gap-1">{Array.from({
          length: 7
        }, (_, i) => {
          const day = new Date("2026-10-05T12:00:00Z");
          day.setUTCDate(day.getUTCDate() + i);
          return <span key={i} role="columnheader" className="text-center text-[10px] text-muted-foreground">{format(day, {
              weekday: "short"
            })}</span>;
        })}</div>
      {Array.from({
        length: 6
      }, (_, week) => <div key={week} role="row" className="grid grid-cols-7 gap-1">{Array.from({
          length: 7
        }, (_, weekday) => {
          const stamp = new Date(serviceFrom + "T12:00:00Z");
          stamp.setUTCDate(stamp.getUTCDate() + week * 7 + weekday);
          const date = stamp.toISOString().slice(0, 10),
            day = byDate.get(date);
          const isCurrentMonth = date.slice(0, 7) === month;
          const isBookable = Boolean(day?.bookable && !loading);
          return <div role="gridcell" key={date}><button type="button" disabled={loading || !day} title={day ? t(day.reason) : t("Loading available dates…")} onClick={() => day && onInspect(day)} aria-label={format(stamp, {
              dateStyle: "full"
            })} className={"w-full rounded-lg py-2 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary " + (isBookable ? "bg-primary/20 font-bold text-foreground border border-primary/30 shadow-2xs " : (isCurrentMonth ? "bg-muted/50 text-muted-foreground " : "bg-muted/30 text-muted-foreground/40 opacity-30 "))}>{stamp.getUTCDate()}</button></div>;
        })}</div>)}
    </div>
    <p className="text-xs text-muted-foreground">{loading ? t("Loading available dates…") : days.some(day => day.date.startsWith(month) && day.bookable) ? t("Highlighted dates are available. Select any date to see why.") : t("No available dates this month.")}</p>
  </div>;
}
