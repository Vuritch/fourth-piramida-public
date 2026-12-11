"use client";
import { displayDate } from "@/lib/date-display";


import { useState } from "react";
import { T, useT } from "@/components/localization-provider";
import { uiDateTimeFormat, currentUiLocale  } from "@/lib/locale-format";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  CalendarDays,
  Calendar as CalendarIcon,
  List as ListIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  Users,
} from "lucide-react";
import { cn } from "@/lib/utils";

type Period = {
  startDate: string;
  endDate: string | null;
  weekdays: number[];
  isActive: boolean;
};

type Config = {
  policy: {
    serviceMode: string;
    localStartTime: string;
    isSuspended: boolean;
    defaultCapacity: number | null;
  };
  seasons: Period[];
  departureRules: (Period & { localTime: string; capacityLimit: number | null })[];
  dateOverrides: { serviceDate: string; state: string; capacityLimit: number | null }[];
  departureExceptions: {
    serviceDate: string;
    localTime: string;
    state: string;
    capacityLimit: number | null;
  }[];
};

export function ProductScheduleCalendar({
  config,
  stops,
  platformStops,
  onSelect,
  selectedDate,
}: Readonly<{
  config: Config;
  stops: readonly { serviceDate: string; localTime: string | null; isStopped: boolean }[];
  platformStops: readonly { serviceDate: string }[];
  onSelect: (date: string) => void;
  selectedDate?: string;
}>) {
  const translateUi = useT();
  const t = useT();
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [view, setView] = useState<"CALENDAR" | "LIST">("CALENDAR");

  const first = new Date(`${month}-01T00:00:00Z`);
  const count = new Date(
    Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)
  ).getUTCDate();

  const days = Array.from({ length: count }, (_, index) => {
    const date = `${month}-${String(index + 1).padStart(2, "0")}`;
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    const override = config.dateOverrides.find((item) => item.serviceDate === date);
    const active = (item: Period) =>
      item.isActive &&
      item.startDate <= date &&
      (!item.endDate || item.endDate >= date) &&
      item.weekdays.includes(weekday);

    const times = new Map(
      config.departureRules.filter(active).map((item) => [item.localTime, item.capacityLimit])
    );

    for (const item of config.departureExceptions.filter((item) => item.serviceDate === date)) {
      if (["CLOSED", "CANCELLED"].includes(item.state)) {
        times.delete(item.localTime);
      } else {
        times.set(item.localTime, item.capacityLimit);
      }
    }

    const relevant = new Map<string, boolean>();
    for (const item of stops.filter((item) => item.serviceDate.slice(0, 10) === date)) {
      if (!relevant.has(item.localTime ?? "DAY")) {
        relevant.set(item.localTime ?? "DAY", item.isStopped);
      }
    }
    for (const [time, stopped] of relevant) {
      if (stopped) times.delete(time);
    }

    const open =
      override?.state === "OPEN" ||
      override?.state === "ON_REQUEST" ||
      config.seasons.some(active) ||
      config.departureExceptions.some(
        (item) => item.serviceDate === date && ["OPEN", "ON_REQUEST"].includes(item.state)
      );

    const status =
      override?.state === "CANCELLED"
        ? "Cancelled"
        : config.policy.isSuspended ||
          override?.state === "BLOCKED" ||
          relevant.get("DAY") ||
          platformStops.some((item) => item.serviceDate.slice(0, 10) === date)
        ? "Stop Sales"
        : !open || (config.policy.serviceMode === "SCHEDULED" && times.size === 0)
        ? "No scheduled service"
        : override?.state === "ON_REQUEST"
        ? "On request"
        : "Open";

    const departures = Array.from(times.entries()).map(([localTime, capacityLimit]) => ({
      localTime,
      capacityLimit,
    }));

    let effectiveLimit: number | null = override?.capacityLimit ?? null;
    if (effectiveLimit === null) {
      if (departures.length > 0) {
        const caps = departures.map((d) => d.capacityLimit).filter((c): c is number => c !== null);
        if (caps.length === departures.length) {
          effectiveLimit = caps.reduce((sum, c) => sum + c, 0);
        } else if (caps.length > 0) {
          effectiveLimit = caps[0] ?? null;
        } else {
          effectiveLimit = config.policy.defaultCapacity;
        }
      } else {
        effectiveLimit = config.policy.defaultCapacity;
      }
    }

    return {
      date,
      day: index + 1,
      weekday,
      status,
      departures,
      times:
        config.policy.serviceMode === "SCHEDULED"
          ? [...times.keys()].join(" · ")
          : config.policy.localStartTime,
      limit: effectiveLimit,
    };
  });

  function shift(offset: number) {
    setMonth(
      new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + offset, 1))
        .toISOString()
        .slice(0, 7)
    );
  }

  return (
    <div className="rounded-2xl border border-[#e5e0d2] bg-white shadow-xs overflow-hidden dark:border-white/10 dark:bg-white/5">
      {/* Top Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5 border-b border-[#e5e0d2]/70 bg-muted/15 dark:border-white/10">
        <div className="flex items-center gap-2.5">
          <div className="flex size-8 items-center justify-center rounded-xl bg-[#d4af37]/15 text-[#8a6d1f] dark:text-[#d4af37]">
            <CalendarDays className="size-4" />
          </div>
          <div>
            <h4 className="text-sm font-bold text-[#0b1329] dark:text-white">
              <T source="Schedule & availability preview" />
            </h4>
            <p className="text-xs text-muted-foreground">
              <T source="Visual calendar of scheduled tour time slots, open days, and capacity thresholds." />
            </p>
          </div>
        </div>

        {/* View Toggle */}
        <div className="inline-flex rounded-xl border border-border/60 bg-muted/50 p-1 text-xs">
          <button
            type="button"
            onClick={() => setView("CALENDAR")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
              view === "CALENDAR"
                ? "bg-background text-[#0b1329] shadow-xs font-bold dark:text-white"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <CalendarIcon className="size-3.5" />
            <T source="Calendar" />
          </button>
          <button
            type="button"
            onClick={() => setView("LIST")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
              view === "LIST"
                ? "bg-background text-[#0b1329] shadow-xs font-bold dark:text-white"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <ListIcon className="size-3.5" />
            <T source="List" />
          </button>
        </div>
      </div>

      <div className="p-4 sm:p-5 space-y-4">
        {/* Month Selector & Status Legend */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-[#e5e0d2]/60 dark:border-white/10">
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="icon"
              aria-label={t("Previous month")}
              onClick={() => shift(-1)}
              className="size-8 rounded-full border-[#e5e0d2] hover:border-[#d4af37] dark:border-white/15"
            >
              <ChevronLeft className="size-4" />
            </Button>
            <span className="min-w-36 text-center text-sm font-bold text-[#0b1329] dark:text-white">
              {uiDateTimeFormat(currentUiLocale(), {
                month: "long",
                year: "numeric",
                timeZone: "UTC",
              }).format(first)}
            </span>
            <Button
              variant="outline"
              size="icon"
              aria-label={t("Next month")}
              onClick={() => shift(1)}
              className="size-8 rounded-full border-[#e5e0d2] hover:border-[#d4af37] dark:border-white/15"
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>

          {/* Mini Status Legend */}
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-emerald-500 shadow-2xs" />
              <T source="Open" />
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-amber-500 shadow-2xs" />
              <T source="On request" />
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-destructive shadow-2xs" />
              <T source="Stop Sales / Closed" />
            </span>
          </div>
        </div>

        {/* View Mode */}
        {view === "CALENDAR" ? (
          <div>
            {/* Weekday Headers */}
            <div className="grid grid-cols-7 gap-1 sm:gap-1.5 mb-1.5">
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
                <div
                  key={day}
                  className="text-center text-[11px] font-bold text-muted-foreground uppercase py-1"
                >
                  {t(day)}
                </div>
              ))}
            </div>

            {/* Days Grid */}
            <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
              {Array.from({ length: first.getUTCDay() }, (_, i) => (
                <div key={`blank${i}`} className="min-h-12 sm:min-h-14 opacity-20" />
              ))}
              {days.map((item) => {
                const isSelected = item.date === selectedDate;
                const isOpen = item.status === "Open";
                const isOnRequest = item.status === "On request";
                const isCancelled = item.status === "Cancelled" || item.status === "Stop Sales";

                return (
                  <button
                    key={item.date}
                    type="button"
                    onClick={() => onSelect(item.date)}
                    aria-label={translateUi("{value0}: {value1}", {
                      value0: String(item.date),
                      value1: String(t(item.status)),
                    })}
                    className={`min-h-12 sm:min-h-14 md:min-h-16 rounded-xl border p-1 sm:p-2 text-start transition relative flex flex-col justify-between cursor-pointer ${
                      isSelected
                        ? "ring-2 ring-[#d4af37] border-[#d4af37] bg-[#d4af37]/15 shadow-xs font-bold"
                        : isOpen
                        ? "bg-emerald-500/5 border-emerald-500/20 hover:border-[#d4af37]/60 hover:bg-emerald-500/10"
                        : isOnRequest
                        ? "bg-amber-500/5 border-amber-500/20 hover:border-amber-500/40"
                        : isCancelled
                        ? "bg-destructive/5 border-destructive/20 hover:border-destructive/40"
                        : "bg-muted/20 border-border/60 opacity-60 hover:opacity-100"
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span
                        className={`text-xs ${
                          isSelected ? "font-extrabold text-[#8a6d1f] dark:text-[#d4af37]" : "font-bold text-foreground"
                        }`}
                      >
                        {item.day}
                      </span>
                      <span
                        className={`size-1.5 rounded-full ${
                          isOpen
                            ? "bg-emerald-500"
                            : isOnRequest
                            ? "bg-amber-500"
                            : isCancelled
                            ? "bg-destructive"
                            : "bg-muted-foreground/40"
                        }`}
                      />
                    </div>

                    <div className="w-full truncate">
                      <span
                        className={`block text-[10px] leading-tight font-semibold truncate ${
                          isOpen
                            ? "text-emerald-700 dark:text-emerald-400"
                            : isOnRequest
                            ? "text-amber-700 dark:text-amber-400"
                            : isCancelled
                            ? "text-destructive"
                            : "text-muted-foreground"
                        }`}
                      >
                        {t(item.status)}
                      </span>
                      {isOpen && (
                        <div className="mt-1 space-y-0.5">
                          {item.departures.length > 0 ? (
                            item.departures.map((dep) => (
                              <div
                                key={dep.localTime}
                                className="flex items-center justify-between gap-1 text-[9px] font-medium leading-tight"
                              >
                                <span className="font-mono text-muted-foreground">{dep.localTime}</span>
                                <span
                                  className={cn(
                                    "inline-flex items-center gap-0.5 rounded px-1 py-0.2 text-[8.5px] font-bold font-mono shrink-0",
                                    dep.capacityLimit !== null
                                      ? "bg-[#d4af37]/20 text-[#8a6d1f] dark:text-[#d4af37] border border-[#d4af37]/30"
                                      : "bg-muted/80 text-muted-foreground",
                                  )}
                                  title={
                                    dep.capacityLimit !== null
                                      ? translateUi("Departure slot cap: {count} seats (takes precedence over global unlimited pool)", { count: dep.capacityLimit })
                                      : translateUi("Unlimited slot capacity")
                                  }
                                >
                                  <Users className="size-2 shrink-0" />
                                  <span>{dep.capacityLimit !== null ? dep.capacityLimit : "∞"}</span>
                                </span>
                              </div>
                            ))
                          ) : item.times ? (
                            <div className="flex items-center justify-between gap-1 text-[9px] font-medium leading-tight">
                              <span className="font-mono text-muted-foreground">{item.times}</span>
                              {item.limit !== null && (
                                <span className="inline-flex items-center gap-0.5 rounded px-1 py-0.2 text-[8.5px] font-bold font-mono bg-[#d4af37]/20 text-[#8a6d1f] dark:text-[#d4af37] border border-[#d4af37]/30">
                                  <Users className="size-2 shrink-0" />
                                  <span>{item.limit}</span>
                                </span>
                              )}
                            </div>
                          ) : null}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="max-h-96 overflow-y-auto rounded-xl border border-border divide-y divide-border">
            {days.map((item) => {
              const isSelected = item.date === selectedDate;
              const isOpen = item.status === "Open";
              return (
                <button
                  key={item.date}
                  type="button"
                  onClick={() => onSelect(item.date)}
                  className={`flex w-full flex-wrap items-center justify-between gap-3 p-3 text-start text-xs transition ${
                    isSelected ? "bg-primary/10 font-bold" : "hover:bg-muted/40"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span className="font-mono font-bold text-foreground">{displayDate(item.date)}</span>
                    <Badge
                      variant={
                        isOpen
                          ? "success"
                          : item.status === "On request"
                          ? "warning"
                          : "outline"
                      }
                      className="text-[10px]"
                    >
                      {t(item.status)}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-4 text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <Clock className="size-3" />
                      {item.times || "—"}
                    </span>
                    <span className="flex items-center gap-1">
                      <Users className="size-3" />
                      {item.limit === null
                        ? t("Global pool: Unlimited")
                        : t("Slot cap: {count} seats", { count: item.limit })}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
