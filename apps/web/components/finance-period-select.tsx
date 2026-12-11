"use client";

import { useMemo } from "react";
import { financeMonth, shiftMonth, cairoDate, type FinancePeriodInput } from "@fourth-piramida/access";
import { T, useLocalization } from "./localization-provider";
import { currentUiLocale } from "@/lib/locale-format";
import { DropdownMenu } from "radix-ui";
import { Calendar, ChevronDown, Check, Clock, CalendarDays, CalendarRange, Layers } from "lucide-react";
import { cn } from "@/lib/utils";

export function monthLabel(month: string, includeYear = true, locale = currentUiLocale()) {
  return new Intl.DateTimeFormat(locale === "und" ? "en" : locale, {
    month: "long",
    ...(includeYear ? { year: "numeric" as const } : {}),
    timeZone: "UTC",
  }).format(new Date(`${month}-01T12:00:00Z`));
}

export function financePeriodParams(value: FinancePeriodInput) {
  return new URLSearchParams(
    Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1] !== "")
  ).toString();
}

export function FinancePeriodSelect({
  value,
  onChange,
  className,
}: {
  value: FinancePeriodInput;
  onChange: (value: FinancePeriodInput) => void;
  className?: string;
}) {
  const { t, direction, locale } = useLocalization();
  const current = financeMonth();

  const activePeriod = value.period ?? "THIS_MONTH";

  const displayLabel = useMemo(() => {
    if (activePeriod === "PREVIOUS_MONTH") {
      return `${t("Previous Month")} (${monthLabel(shiftMonth(current, -1), true, locale)})`;
    }
    if (activePeriod === "MONTH") {
      return value.month ? `${t("Month")}: ${monthLabel(value.month, true, locale)}` : t("Specific Month…");
    }
    if (activePeriod === "CUSTOM") {
      if (value.from && value.to) {
        return `${value.from} → ${value.to}`;
      }
      return t("Custom Date Range…");
    }
    if (activePeriod === "ALL") {
      return t("All Movements (All Time)");
    }
    return `${t("Current Month")} (${monthLabel(current, true, locale)})`;
  }, [activePeriod, value.month, value.from, value.to, current, locale, t]);

  return (
    <div className={cn("inline-flex flex-wrap items-center gap-2", className)}>
      <DropdownMenu.Root dir={direction === "RTL" ? "rtl" : "ltr"}>
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            aria-label={t("Financial period")}
            className="group inline-flex h-9 items-center gap-2 rounded-xl border border-border/80 bg-background/95 px-3 text-xs font-semibold shadow-2xs hover:border-primary/50 hover:bg-muted/30 transition-all cursor-pointer text-foreground select-none"
          >
            <Calendar className="size-3.5 text-muted-foreground shrink-0 group-hover:text-primary transition-colors" />
            <span className="truncate max-w-[160px] sm:max-w-[210px]">{displayLabel}</span>
            <ChevronDown className="size-3 text-muted-foreground shrink-0 transition-transform duration-200 group-data-[state=open]:rotate-180" />
          </button>
        </DropdownMenu.Trigger>

        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={6}
            collisionPadding={12}
            className="z-50 min-w-[250px] max-w-[calc(100vw-1.5rem)] rounded-2xl border border-border/80 bg-popover/95 backdrop-blur-md p-1.5 text-popover-foreground shadow-2xl motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0 motion-safe:data-[state=open]:zoom-in-95"
          >
            <DropdownMenu.Label className="px-3 pb-1.5 pt-1 text-[10px] font-bold uppercase tracking-[0.12em] text-[#8a6d1f] dark:text-[#d4af37]">
              <T source="Select Billing Period" />
            </DropdownMenu.Label>

            {/* Current Month */}
            <DropdownMenu.Item
              onClick={() => onChange({ period: "THIS_MONTH" })}
              className="flex min-h-9 cursor-pointer select-none items-center justify-between rounded-xl px-3 py-2 text-xs font-medium outline-none transition-colors data-[highlighted]:bg-[#8a6d1f]/10 data-[highlighted]:text-[#8a6d1f] dark:data-[highlighted]:bg-[#d4af37]/15 dark:data-[highlighted]:text-[#f3d982]"
            >
              <div className="flex items-center gap-2.5">
                <Calendar className="size-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>{t("Current Month")} ({monthLabel(current, true, locale)})</span>
              </div>
              {activePeriod === "THIS_MONTH" && (
                <Check className="size-4 text-[#8a6d1f] dark:text-[#d4af37] stroke-[2.5] shrink-0" />
              )}
            </DropdownMenu.Item>

            {/* Previous Month */}
            <DropdownMenu.Item
              onClick={() => onChange({ period: "PREVIOUS_MONTH" })}
              className="flex min-h-9 cursor-pointer select-none items-center justify-between rounded-xl px-3 py-2 text-xs font-medium outline-none transition-colors data-[highlighted]:bg-[#8a6d1f]/10 data-[highlighted]:text-[#8a6d1f] dark:data-[highlighted]:bg-[#d4af37]/15 dark:data-[highlighted]:text-[#f3d982]"
            >
              <div className="flex items-center gap-2.5">
                <Clock className="size-4 text-sky-600 dark:text-sky-400 shrink-0" />
                <span>{t("Previous Month")} ({monthLabel(shiftMonth(current, -1), true, locale)})</span>
              </div>
              {activePeriod === "PREVIOUS_MONTH" && (
                <Check className="size-4 text-[#8a6d1f] dark:text-[#d4af37] stroke-[2.5] shrink-0" />
              )}
            </DropdownMenu.Item>

            <DropdownMenu.Separator className="my-1 h-px bg-border/60" />

            {/* Specific Month */}
            <DropdownMenu.Item
              onClick={() => onChange({ period: "MONTH", month: value.month ?? current })}
              className="flex min-h-9 cursor-pointer select-none items-center justify-between rounded-xl px-3 py-2 text-xs font-medium outline-none transition-colors data-[highlighted]:bg-[#8a6d1f]/10 data-[highlighted]:text-[#8a6d1f] dark:data-[highlighted]:bg-[#d4af37]/15 dark:data-[highlighted]:text-[#f3d982]"
            >
              <div className="flex items-center gap-2.5">
                <CalendarDays className="size-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>{t("Specific Month…")}</span>
              </div>
              {activePeriod === "MONTH" && (
                <Check className="size-4 text-[#8a6d1f] dark:text-[#d4af37] stroke-[2.5] shrink-0" />
              )}
            </DropdownMenu.Item>

            {/* Custom Range */}
            <DropdownMenu.Item
              onClick={() => onChange({ period: "CUSTOM", from: value.from ?? `${current}-01`, to: value.to ?? cairoDate() })}
              className="flex min-h-9 cursor-pointer select-none items-center justify-between rounded-xl px-3 py-2 text-xs font-medium outline-none transition-colors data-[highlighted]:bg-[#8a6d1f]/10 data-[highlighted]:text-[#8a6d1f] dark:data-[highlighted]:bg-[#d4af37]/15 dark:data-[highlighted]:text-[#f3d982]"
            >
              <div className="flex items-center gap-2.5">
                <CalendarRange className="size-4 text-purple-600 dark:text-purple-400 shrink-0" />
                <span>{t("Custom Date Range…")}</span>
              </div>
              {activePeriod === "CUSTOM" && (
                <Check className="size-4 text-[#8a6d1f] dark:text-[#d4af37] stroke-[2.5] shrink-0" />
              )}
            </DropdownMenu.Item>

            <DropdownMenu.Separator className="my-1 h-px bg-border/60" />

            {/* All Time */}
            <DropdownMenu.Item
              onClick={() => onChange({ period: "ALL" })}
              className="flex min-h-9 cursor-pointer select-none items-center justify-between rounded-xl px-3 py-2 text-xs font-medium outline-none transition-colors data-[highlighted]:bg-[#8a6d1f]/10 data-[highlighted]:text-[#8a6d1f] dark:data-[highlighted]:bg-[#d4af37]/15 dark:data-[highlighted]:text-[#f3d982]"
            >
              <div className="flex items-center gap-2.5">
                <Layers className="size-4 text-muted-foreground shrink-0" />
                <span>{t("All Movements (All Time)")}</span>
              </div>
              {activePeriod === "ALL" && (
                <Check className="size-4 text-[#8a6d1f] dark:text-[#d4af37] stroke-[2.5] shrink-0" />
              )}
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>

      {/* Inline Month Picker when "Specific Month" is selected */}
      {activePeriod === "MONTH" && (
        <input
          type="month"
          aria-label={t("Specific Month")}
          value={value.month ?? current}
          onChange={(e) => onChange({ ...value, month: e.target.value })}
          className="h-9 rounded-xl border border-border/80 bg-background px-3 text-xs font-semibold shadow-2xs cursor-pointer text-foreground hover:border-primary/50 transition-colors animate-in fade-in-0 duration-200"
        />
      )}

      {/* Inline Date Range Pickers when "Custom Date Range" is selected */}
      {activePeriod === "CUSTOM" && (
        <div className="inline-flex items-center gap-1.5 bg-muted/40 p-0.5 rounded-xl border border-border/80 shadow-2xs animate-in fade-in-0 duration-200">
          <input
            type="date"
            aria-label={t("Start date")}
            value={value.from ?? ""}
            onChange={(e) => onChange({ ...value, from: e.target.value })}
            className="h-8 rounded-lg border-0 bg-background px-2 text-xs font-semibold shadow-2xs cursor-pointer text-foreground"
          />
          <span className="text-xs text-muted-foreground font-medium px-0.5">
            <T source="to" />
          </span>
          <input
            type="date"
            aria-label={t("End date")}
            value={value.to ?? ""}
            onChange={(e) => onChange({ ...value, to: e.target.value })}
            className="h-8 rounded-lg border-0 bg-background px-2 text-xs font-semibold shadow-2xs cursor-pointer text-foreground"
          />
        </div>
      )}
    </div>
  );
}
