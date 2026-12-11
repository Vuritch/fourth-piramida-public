"use client";
import { completeSavedCallback } from "@/lib/saved-refresh";

import { Select } from "@/components/ui/select";

import { requestErrorMessage, readApiData, fetchApiResponse as fetch } from "@/lib/api-fetch";
import { toast } from "@/components/ui/toast";
import { ProductScheduleCalendar } from "@/components/product-schedule-calendar";
import { ProductDepartureMove } from "@/components/product-departure-move";
import { localizedCode } from "@/components/localized-code";
import { uiDateTimeFormat, currentUiLocale  } from "@/lib/locale-format";
import { T, useT } from "@/components/localization-provider";
import { TabLoadingSkeleton } from "@/components/tab-loading-skeleton";

import { memo, useCallback, useEffect, useMemo, useState, type Dispatch, type FormEvent, type SetStateAction } from "react";
import {
  AlertTriangle,
  Ban,
  Calendar,
  CalendarCheck,
  CheckCircle2,
  Clock,
  Copy,
  LoaderCircle,
  Lock,
  Plus,
  Repeat,
  Save,
  ShieldAlert,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";

import { Button } from "@/components/access-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  DialogRoot,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogBody,
  DialogFooter,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useConfirm } from "@/components/confirmation-provider";
import type { CatalogEditorElement } from "@/lib/catalog-editor-form";

type Product = Readonly<{ id: string; code: string; name: string; status: string }>;
type ServiceMode = "DATE_ONLY" | "SCHEDULED";
type CapacityMode = "UNLIMITED" | "GUESTS" | "VEHICLES" | "GROUPS" | "RESOURCE";
type Policy = {
  serviceMode: ServiceMode;
  timeZone: string;
  localStartTime: string;
  minLeadMinutes: number;
  maxAdvanceDays: number | null;
  onRequestDefault: boolean;
  isSuspended: boolean;
  capacityMode: CapacityMode;
  defaultCapacity: number | null;
  fewLeftThreshold: number;
};
type Season = { startDate: string; endDate: string | null; weekdays: number[]; isActive: boolean };
type DateOverride = { serviceDate: string; state: "OPEN" | "BLOCKED" | "ON_REQUEST" | "CANCELLED"; capacityLimit: number | null; reason: string | null };
type DepartureRule = { startDate: string; endDate: string | null; weekdays: number[]; localTime: string; capacityLimit: number | null; onRequest: boolean; isActive: boolean };
type DepartureException = { serviceDate: string; localTime: string; state: "OPEN" | "ON_REQUEST" | "CLOSED" | "CANCELLED"; capacityLimit: number | null; reason: string | null };
type Config = { updatedAt?: string | undefined; policy: Policy; seasons: Season[]; dateOverrides: DateOverride[]; departureRules: DepartureRule[]; departureExceptions: DepartureException[] };
type Window = Readonly<{
  state: "OPEN" | "ON_REQUEST" | "CLOSED" | "CANCELLED";
  reasons: readonly string[];
  capacityMode: CapacityMode;
  capacityLimit: number | null;
  capacityState?: string;
  remaining?: number | null;
  departures: readonly Readonly<{ localTime: string; state: string; capacityLimit: number | null; remaining?: number | null; capacityState?: string }>[];
}>;
type SuspensionEvent = Readonly<{
  id: string; isSuspended: boolean; reason: string; actorId: string; createdAt: string;
}>;
type StopSellEvent = Readonly<{
  id: string; serviceDate: string; localTime: string | null; isStopped: boolean;
  reason: string; actorId: string; createdAt: string;
}>;
type CancelPreflightResult = Readonly<{
  canCancel: boolean;
  financeBlockers: readonly { bookingId: string; reference: string; reason: string }[];
  previewToken: string;
  productId: string; serviceDate: string; localTime: string | null;
  totalBookingsCount: number; confirmedBookingsCount: number; pendingBookingsCount: number;
  affectedPassengersCount: number; adultCount: number; childCount: number; infantCount: number;
  languages: Record<string, number>; guides: Record<string, string>;
  financialExposure: {
    partnerCancellationFee: string; currencyCode: string | null;
    totalConfirmedEntitlement: string | null; fpCollectionsToRefundOrCredit: string | null;
    byCurrency: readonly { currencyCode: string; totalConfirmedEntitlement: string; fpCollectionsToRefundOrCredit: string }[];
    missingConversionCount: number;
  };
  bookings: readonly {
    id: string; reference: string; partnerCompanyName: string; approvalStatus: string;
    adultCount: number; childCount: number; infantCount: number;
    guestLanguageCode: string | null; guideName: string | null;
  }[];
}>;

const selectClass = "h-10 w-full rounded-lg border border-input bg-background px-3 text-xs sm:text-sm";
const emptyPlatformStops: readonly { serviceDate: string }[] = [];
const emptyConfig: Config = {
  policy: {
    serviceMode: "DATE_ONLY", timeZone: "Africa/Cairo", localStartTime: "09:00",
    minLeadMinutes: 0, maxAdvanceDays: 365, onRequestDefault: false,
    isSuspended: false, capacityMode: "UNLIMITED", defaultCapacity: null,
    fewLeftThreshold: 3,
  },
  seasons: [], dateOverrides: [], departureRules: [], departureExceptions: [],
};

function editableConfig(data: Config): Config {
  return structuredClone({
    ...(data.updatedAt ? { updatedAt: data.updatedAt } : {}),
    policy: data.policy,
    seasons: data.seasons,
    dateOverrides: data.dateOverrides,
    departureRules: data.departureRules,
    departureExceptions: data.departureExceptions,
  });
}

const readData = readApiData;

const SeasonRow = memo(function SeasonRow({
  season,
  index,
  editable,
  busy,
  onDirtyChange,
  setConfig,
  updateSeason,
}: {
  season: Season;
  index: number;
  editable: boolean;
  busy: boolean;
  onDirtyChange: ((dirty: boolean) => void) | undefined;
  setConfig: Dispatch<SetStateAction<Config>>;
  updateSeason: (index: number, patch: Partial<Season>) => void;
}) {
  const translateUi = useT();
  const today = new Date().toISOString().slice(0, 10);
  const seasonStatus = !season.isActive
    ? "Inactive"
    : season.startDate > today
      ? "Upcoming"
      : season.endDate && season.endDate < today
        ? "Past"
        : "Current";


  return (
    <div className="rounded-2xl border border-[#e5e0d2] dark:border-[#1e293b] bg-white dark:bg-[#0e172e] p-4 sm:p-5 shadow-xs space-y-4 transition-all hover:border-[#d4af37]/40">
      {/* Top Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#e5e0d2]/70 dark:border-[#1e293b] pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#f5efe6] dark:bg-[#1e293b] text-[#8a6d1f] dark:text-[#d4af37] font-bold text-xs">
            <Calendar className="size-3.5" />
            <span><T source="Season #{num}" values={{ num: index + 1 }} /></span>
          </div>

          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold border",
              seasonStatus === "Current"
                ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20"
                : seasonStatus === "Upcoming"
                  ? "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20"
                  : seasonStatus === "Past"
                    ? "bg-muted/50 text-muted-foreground border-border/50"
                    : "bg-muted text-muted-foreground border-border",
            )}
          >
            <span
              className={cn(
                "size-1.5 rounded-full",
                seasonStatus === "Current"
                  ? "bg-emerald-500 animate-pulse"
                  : seasonStatus === "Upcoming"
                    ? "bg-amber-500"
                    : "bg-muted-foreground/50",
              )}
            />
            {translateUi(seasonStatus)}
          </span>
          <span className="hidden sm:inline-flex text-[11px] font-medium text-muted-foreground bg-muted/30 px-2 py-0.5 rounded-lg border border-border/40">
            {season.weekdays.length === 7 ? (
              <T source="All days (7/7)" />
            ) : season.weekdays.length === 5 && [0, 1, 2, 3, 4].every((d) => season.weekdays.includes(d)) ? (
              <T source="Sun – Thu" />
            ) : season.weekdays.length === 5 && [1, 2, 3, 4, 5].every((d) => season.weekdays.includes(d)) ? (
              <T source="Mon – Fri" />
            ) : (
              <T source="{count} days/week" values={{ count: season.weekdays.length }} />
            )}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs font-semibold cursor-pointer px-2.5 py-1 rounded-xl bg-muted/30 hover:bg-muted/50 border border-border/50 transition-colors">
            <input
              type="checkbox"
              checked={season.isActive}
              onChange={(event) => updateSeason(index, { isActive: event.target.checked })}
              disabled={!editable || busy}
              className="size-3.5 rounded accent-[#d4af37] cursor-pointer"
            />
            <span className={season.isActive ? "text-foreground font-bold" : "text-muted-foreground"}>
              {season.isActive ? <T source="Active" /> : <T source="Paused" />}
            </span>
          </label>

          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 px-2.5 text-xs font-semibold rounded-xl border-[#e5e0d2] hover:border-[#d4af37] dark:border-[#1e293b] gap-1"
            disabled={!editable || busy}
            onClick={() => {
              onDirtyChange?.(true);
              setConfig((current) => ({
                ...current,
                seasons: [
                  ...current.seasons,
                  { ...season, startDate: "", endDate: null, weekdays: [...season.weekdays] },
                ],
              }));
            }}
            title={translateUi("Duplicate season")}
          >
            <Copy className="size-3.5" />
            <span className="hidden sm:inline"><T source="Duplicate" /></span>
          </Button>

          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-8 px-2 text-xs font-semibold rounded-xl text-destructive hover:bg-destructive/10"
            disabled={!editable || busy}
            onClick={() => {
              onDirtyChange?.(true);
              setConfig((current) => ({
                ...current,
                seasons: current.seasons.filter((_, at) => at !== index),
              }));
            }}
            title={translateUi("Remove season")}
          >
            <Trash2 className="size-3.5" />
          </Button>
        </div>
      </div>

      {/* Date Range Inputs */}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1.5 text-xs font-semibold">
          <span className="text-foreground flex items-center gap-1.5">
            <Calendar className="size-3.5 text-muted-foreground" />
            <T source="Season start date *" />
          </span>
          <Input
            type="date"
            value={season.startDate}
            onChange={(event) => updateSeason(index, { startDate: event.target.value })}
            required
            disabled={!editable || busy}
            className="rounded-xl h-10 text-xs sm:text-sm font-mono"
          />
        </label>
        <label className="space-y-1.5 text-xs font-semibold">
          <div className="flex items-center justify-between">
            <span className="text-foreground flex items-center gap-1.5">
              <Calendar className="size-3.5 text-muted-foreground" />
              <T source="Season end date (optional)" />
            </span>
            <span className="text-[10px] text-muted-foreground font-normal">
              <T source="Blank = Ongoing / Year-round" />
            </span>
          </div>
          <Input
            type="date"
            value={season.endDate ?? ""}
            onChange={(event) => updateSeason(index, { endDate: event.target.value || null })}
            disabled={!editable || busy}
            placeholder={translateUi("Ongoing")}
            className="rounded-xl h-10 text-xs sm:text-sm font-mono"
          />
        </label>
      </div>

      {/* Weekday Picker */}
      <WeekdayPicker
        value={season.weekdays}
        onChange={(days) => updateSeason(index, { weekdays: days })}
        disabled={!editable || busy}
      />
    </div>
  );
});

const DepartureRuleRow = memo(function DepartureRuleRow({
  rule,
  index,
  editable,
  busy,
  onDirtyChange,
  setConfig,
  updateDeparture,
}: {
  rule: DepartureRule;
  index: number;
  editable: boolean;
  busy: boolean;
  onDirtyChange: ((dirty: boolean) => void) | undefined;
  setConfig: Dispatch<SetStateAction<Config>>;
  updateDeparture: (index: number, patch: Partial<DepartureRule>) => void;
}) {
  const translateUi = useT();

  return (
    <div className="rounded-2xl border border-[#e5e0d2] dark:border-[#1e293b] bg-white dark:bg-[#0e172e] p-4 sm:p-5 shadow-xs space-y-4 transition-all hover:border-[#d4af37]/40">
      {/* Top Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#e5e0d2]/70 dark:border-[#1e293b] pb-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* Prominent Departure Time Badge */}
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#d4af37] text-[#0b1329] dark:bg-[#d4af37] dark:text-[#0b1329] font-mono text-sm font-bold shadow-xs">
            <Clock className="size-4" />
            <span>{rule.localTime || "--:--"}</span>
          </div>

          {/* Status & Options Badges */}
          <span className={cn(
            "rounded-full px-2.5 py-0.5 text-[11px] font-bold border",
            rule.isActive
              ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20"
              : "bg-muted text-muted-foreground border-border",
          )}>
            {rule.isActive ? translateUi("Active") : translateUi("Paused")}
          </span>

          {rule.onRequest && (
            <span className="rounded-full px-2.5 py-0.5 text-[11px] font-bold bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20">
              <T source="Manual Approval" />
            </span>
          )}

          <span className="text-[11px] font-medium text-muted-foreground bg-muted/30 px-2 py-0.5 rounded-lg border border-border/40">
            {rule.weekdays.length === 7 ? (
              <T source="Daily" />
            ) : rule.weekdays.length === 5 && [0, 1, 2, 3, 4].every((d) => rule.weekdays.includes(d)) ? (
              <T source="Sun – Thu" />
            ) : (
              <T source="{count} days/wk" values={{ count: rule.weekdays.length }} />
            )}{" "}
            ·{" "}
            {rule.capacityLimit ? (
              <T source="{limit} seats slot cap" values={{ limit: rule.capacityLimit }} />
            ) : (
              <T source="Unlimited slot capacity" />
            )}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs font-semibold cursor-pointer px-2.5 py-1 rounded-xl bg-muted/30 hover:bg-muted/50 border border-border/50 transition-colors">
            <input
              type="checkbox"
              checked={rule.isActive}
              onChange={(event) => updateDeparture(index, { isActive: event.target.checked })}
              disabled={!editable || busy}
              className="size-3.5 rounded accent-[#d4af37] cursor-pointer"
            />
            <span className={rule.isActive ? "text-foreground font-bold" : "text-muted-foreground"}>
              {rule.isActive ? <T source="Active" /> : <T source="Paused" />}
            </span>
          </label>

          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 px-2.5 text-xs font-semibold rounded-xl border-[#e5e0d2] hover:border-[#d4af37] dark:border-[#1e293b] gap-1"
            disabled={!editable || busy}
            onClick={() => {
              onDirtyChange?.(true);
              setConfig((current) => ({
                ...current,
                departureRules: [
                  ...current.departureRules,
                  { ...rule, startDate: "", endDate: null, weekdays: [...rule.weekdays] },
                ],
              }));
            }}
            title={translateUi("Copy tour time slot rule")}
          >
            <Copy className="size-3.5" />
            <span className="hidden sm:inline"><T source="Duplicate" /></span>
          </Button>

          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-8 px-2 text-xs font-semibold rounded-xl text-destructive hover:bg-destructive/10"
            disabled={!editable || busy}
            onClick={() => {
              onDirtyChange?.(true);
              setConfig((current) => ({
                ...current,
                departureRules: current.departureRules.filter((_, at) => at !== index),
              }));
            }}
            title={translateUi("Remove rule")}
          >
            <Trash2 className="size-3.5" />
          </Button>
        </div>
      </div>

      {/* Main Grid: Departure Time & Capacity (Left), Date Range (Right) */}
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {/* Local Departure Time */}
        <label className="space-y-1.5 text-xs font-semibold">
          <span className="text-foreground flex items-center gap-1.5">
            <Clock className="size-3.5 text-[#8a6d1f] dark:text-[#d4af37]" />
            <T source="Tour Time Slot *" />
          </span>
          <Input
            type="time"
            value={rule.localTime}
            onChange={(event) => updateDeparture(index, { localTime: event.target.value })}
            required
            disabled={!editable || busy}
            className="rounded-xl h-10 text-xs sm:text-sm font-mono font-bold"
          />
        </label>

        {/* Capacity Limit Override */}
        <label className="space-y-1.5 text-xs font-semibold">
          <div className="flex items-center justify-between">
            <span className="text-foreground flex items-center gap-1.5">
              <Users className="size-3.5 text-muted-foreground" />
              <T source="Slot seat cap" />
            </span>
            <span className="text-[10px] text-muted-foreground font-normal">
              <T source="Blank = Unlimited slot" />
            </span>
          </div>
          <Input
            id={index === 0 ? "product-capacity-field" : `departure-capacity-${index}`}
            type="number"
            min={1}
            max={1000000}
            step={1}
            value={rule.capacityLimit ?? ""}
            onChange={(event) =>
              updateDeparture(index, {
                capacityLimit: event.target.value === "" ? null : Number(event.target.value),
              })
            }
            disabled={!editable || busy}
            placeholder={translateUi("Unlimited slot")}
            className="rounded-xl h-10 text-xs sm:text-sm font-mono"
          />
        </label>

        {/* Start Date */}
        <label className="space-y-1.5 text-xs font-semibold">
          <span className="text-foreground flex items-center gap-1.5">
            <Calendar className="size-3.5 text-muted-foreground" />
            <T source="Effective from *" />
          </span>
          <Input
            type="date"
            value={rule.startDate}
            onChange={(event) => updateDeparture(index, { startDate: event.target.value })}
            required
            disabled={!editable || busy}
            className="rounded-xl h-10 text-xs sm:text-sm font-mono"
          />
        </label>

        {/* End Date */}
        <label className="space-y-1.5 text-xs font-semibold">
          <div className="flex items-center justify-between">
            <span className="text-foreground flex items-center gap-1.5">
              <Calendar className="size-3.5 text-muted-foreground" />
              <T source="Effective until" />
            </span>
            <span className="text-[10px] text-muted-foreground font-normal">
              <T source="Blank = Ongoing" />
            </span>
          </div>
          <Input
            type="date"
            value={rule.endDate ?? ""}
            onChange={(event) => updateDeparture(index, { endDate: event.target.value || null })}
            disabled={!editable || busy}
            placeholder={translateUi("Ongoing")}
            className="rounded-xl h-10 text-xs sm:text-sm font-mono"
          />
        </label>
      </div>

      {/* Weekday Picker & Approval Checkbox Row */}
      <div className="space-y-2 pt-1 border-t border-[#e5e0d2]/50 dark:border-[#1e293b]/70">
        <WeekdayPicker
          value={rule.weekdays}
          onChange={(days) => updateDeparture(index, { weekdays: days })}
          disabled={!editable || busy}
        />

        <div className="pt-1">
          <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer text-muted-foreground hover:text-foreground">
            <input
              type="checkbox"
              checked={rule.onRequest}
              onChange={(event) => updateDeparture(index, { onRequest: event.target.checked })}
              disabled={!editable || busy}
              className="size-3.5 rounded accent-[#d4af37] cursor-pointer"
            />
            <span><T source="Require manual admin approval for this tour time slot (On Request)" /></span>
          </label>
        </div>
      </div>
    </div>
  );
});

function WeekdayPicker({
  value,
  onChange,
  disabled,
}: Readonly<{
  value: readonly number[];
  onChange: (days: number[]) => void;
  disabled: boolean;
}>) {
  const dayLabels = [
    { index: 0, short: "Su", full: "Sun" },
    { index: 1, short: "Mo", full: "Mon" },
    { index: 2, short: "Tu", full: "Tue" },
    { index: 3, short: "We", full: "Wed" },
    { index: 4, short: "Th", full: "Thu" },
    { index: 5, short: "Fr", full: "Fri" },
    { index: 6, short: "Sa", full: "Sat" },
  ];

  function toggleDay(idx: number) {
    if (disabled) return;
    if (value.includes(idx)) {
      onChange(value.filter((d) => d !== idx));
    } else {
      onChange([...value, idx].sort((a, b) => a - b));
    }
  }

  function setPreset(days: number[]) {
    if (disabled) return;
    onChange(days);
  }

  const isAllDays = value.length === 7;
  const isWeekdays = value.length === 5 && [0, 1, 2, 3, 4].every((d) => value.includes(d));
  const isWeekends = value.length === 2 && [5, 6].every((d) => value.includes(d));

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
          <Calendar className="size-3.5 text-muted-foreground" />
          <T source="Operating days" />
        </span>
        <div className="flex items-center gap-1 text-[11px]">
          <button
            type="button"
            disabled={disabled}
            onClick={() => setPreset([0, 1, 2, 3, 4, 5, 6])}
            className={cn(
              "px-2 py-0.5 rounded-lg font-semibold transition-colors border",
              isAllDays
                ? "bg-[#d4af37]/15 text-[#8a6d1f] dark:text-[#d4af37] border-[#d4af37]/40 font-bold"
                : "text-muted-foreground hover:text-foreground border-transparent hover:bg-muted/50"
            )}
          >
            <T source="All days" />
          </button>
          <span className="text-muted-foreground/30">|</span>
          <button
            type="button"
            disabled={disabled}
            onClick={() => setPreset([0, 1, 2, 3, 4])}
            className={cn(
              "px-2 py-0.5 rounded-lg font-semibold transition-colors border",
              isWeekdays
                ? "bg-[#d4af37]/15 text-[#8a6d1f] dark:text-[#d4af37] border-[#d4af37]/40 font-bold"
                : "text-muted-foreground hover:text-foreground border-transparent hover:bg-muted/50"
            )}
          >
            <T source="Weekdays" />
          </button>
          <span className="text-muted-foreground/30">|</span>
          <button
            type="button"
            disabled={disabled}
            onClick={() => setPreset([5, 6])}
            className={cn(
              "px-2 py-0.5 rounded-lg font-semibold transition-colors border",
              isWeekends
                ? "bg-[#d4af37]/15 text-[#8a6d1f] dark:text-[#d4af37] border-[#d4af37]/40 font-bold"
                : "text-muted-foreground hover:text-foreground border-transparent hover:bg-muted/50"
            )}
          >
            <T source="Weekends" />
          </button>
        </div>
      </div>
      <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
        {dayLabels.map((d) => {
          const isSelected = value.includes(d.index);
          return (
            <button
              key={d.index}
              type="button"
              disabled={disabled}
              aria-pressed={isSelected}
              onClick={() => toggleDay(d.index)}
              className={cn(
                "flex h-8 sm:h-9 items-center justify-center rounded-xl text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37] cursor-pointer",
                isSelected
                  ? "fp-selected-control shadow-xs font-bold ring-1 ring-[#d4af37]/40"
                  : "bg-muted/30 text-muted-foreground hover:bg-muted hover:text-foreground border border-border/50 dark:bg-white/[0.02]",
                disabled && "opacity-50 cursor-not-allowed",
              )}
            >
              <span className="sm:hidden">{d.short}</span>
              <span className="hidden sm:inline">{d.full}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function ProductAvailabilityManagement({
  initialProductId,
  hideProductSelect = false,
  onBusyChange,
  onDirtyChange,
  onSaved,
}: Readonly<{
  initialProductId?: string;
  hideProductSelect?: boolean;
  onBusyChange?: (busy: boolean) => void;
  onDirtyChange?: (dirty: boolean) => void;
  onSaved?: () => void;
}> = {}) {
  const translateUi = useT();
  const [products, setProducts] = useState<readonly Product[]>([]);
  const [productId, setProductId] = useState(initialProductId ?? "");
  const [loadedProductId, setLoadedProductId] = useState("");
  const [config, setConfig] = useState<Config>(structuredClone(emptyConfig));
  const [previewDate, setPreviewDate] = useState("");
  const [preview, setPreview] = useState<Window | null>(null);
  const [hasSavedConfig, setHasSavedConfig] = useState(false);
  const [suspensionReason, setSuspensionReason] = useState("");
  const [suspensionHistory, setSuspensionHistory] = useState<readonly SuspensionEvent[]>([]);
  const [stopSellDate, setStopSellDate] = useState("");
  const [stopSellTime, setStopSellTime] = useState("");
  const [stopSellReason, setStopSellReason] = useState("");
  const [confirmedUsage, setConfirmedUsage] = useState<readonly { localTime: string | null; bookingCount: number }[]>([]);
  const [stopSellHistory, setStopSellHistory] = useState<readonly StopSellEvent[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [changeReason, setChangeReason] = useState("");
  const [quickDate, setQuickDate] = useState("");
  const [quickScope, setQuickScope] = useState<"DAY" | "DEPARTURE">("DAY");
  const [quickTime, setQuickTime] = useState("09:00");
  const [isCustomDepartureTime, setIsCustomDepartureTime] = useState(false);
  const [quickState, setQuickState] = useState<DateOverride["state"]>("OPEN");
  const [quickCapacity, setQuickCapacity] = useState("");
  const [cancelDate, setCancelDate] = useState("");
  const [cancelTime, setCancelTime] = useState("");
  const [cancelReason, setCancelReason] = useState("");
  const [cancelPreflight, setCancelPreflight] = useState<CancelPreflightResult | null>(null);
  const [cancelLoading, setCancelLoading] = useState(false);
  const [manageDateDialogOpen, setManageDateDialogOpen] = useState(false);
  // Default to seasons tab so admins can immediately set up operating periods and departures
  const confirm = useConfirm();
  const [scheduleConflict, setScheduleConflict] = useState(false);
  const [viewTab, setViewTab] = useState<"calendar" | "seasons" | "operations">("seasons");

  useEffect(() => {
    let active = true;
    fetch(`/api/platform/catalog/products/lookup${initialProductId ? `?productId=${encodeURIComponent(initialProductId)}` : ""}`, { cache: "no-store" })
      .then(readData<readonly Product[]>)
      .then((rows) => {
        if (!active) return;
        setProducts(rows);
        setProductId((current) => initialProductId || current || rows[0]?.id || "");
      })
      .catch((cause: unknown) => {
        if (active) setError(requestErrorMessage(cause, "Unable to load products."));
      });
    return () => { active = false; };
  }, [initialProductId]);

  useEffect(() => {
    if (initialProductId) {
      setProductId(initialProductId);
    }
  }, [initialProductId]);

  useEffect(() => {
    if (!productId) return;
    let active = true;
    setLoadedProductId("");
    setPreview(null);
    setHasSavedConfig(false);
    setSuspensionReason("");
    setSuspensionHistory([]);
    setStopSellHistory([]); setConfirmedUsage([]);
    setStopSellDate("");
    setStopSellTime("");
    setStopSellReason("");
    setError(null);
    setChangeReason("");
    setQuickDate("");
    setQuickScope("DAY");
    setQuickTime("09:00");
    setIsCustomDepartureTime(false);
    setQuickState("OPEN");
    setQuickCapacity("");
    Promise.all([
      fetch(`/api/platform/catalog/products/${encodeURIComponent(productId)}/availability`, { cache: "no-store" }).then(readData<Config | null>),
      fetch(`/api/platform/catalog/products/${encodeURIComponent(productId)}/availability/suspension`, { cache: "no-store" }).then(readData<readonly SuspensionEvent[]>),
      fetch(`/api/platform/catalog/products/${encodeURIComponent(productId)}/availability/stop-sell`, { cache: "no-store" }).then(readData<readonly StopSellEvent[]>),
      fetch(`/api/platform/catalog/products/${encodeURIComponent(productId)}/availability/confirmed-usage`, { cache: "no-store" }).then(readData<readonly { localTime: string | null; bookingCount: number }[]>),
    ]).then(([data, events, stops, usage]) => {
        if (!active) return;
        setConfig(data ? editableConfig(data) : structuredClone(emptyConfig));
        setHasSavedConfig(data !== null);
        setSuspensionHistory(events);
        setStopSellHistory(stops); setConfirmedUsage(usage);
        setLoadedProductId(productId);
      })
      .catch((cause: unknown) => {
        if (active) setError(requestErrorMessage(cause, "Unable to load availability."));
      });
    return () => { active = false; };
  }, [productId]);

  const product = products.find((item) => item.id === productId);
  const editable = loadedProductId === productId;
  const isLive = product?.status === "PUBLISHED";
  const quickNeedsDeparture = config.policy.serviceMode === "SCHEDULED" && quickScope === "DAY" &&
    quickState !== "BLOCKED" && !!quickDate &&
    !config.departureRules.some((rule) => rule.isActive && quickDate >= rule.startDate && (!rule.endDate || quickDate <= rule.endDate) &&
      rule.weekdays.includes(new Date(`${quickDate}T00:00:00Z`).getUTCDay())) &&
    !config.departureExceptions.some((item) => item.serviceDate === quickDate && item.state !== "CLOSED");

  const availableDeparturesOnDate = useMemo(() => {
    if (!quickDate || config.policy.serviceMode !== "SCHEDULED") return [];
    const weekday = new Date(`${quickDate}T00:00:00Z`).getUTCDay();

    const rules = config.departureRules.filter(
      (r) =>
        r.isActive &&
        r.startDate <= quickDate &&
        (!r.endDate || r.endDate >= quickDate) &&
        r.weekdays.includes(weekday)
    );

    const exceptions = config.departureExceptions.filter(
      (e) => e.serviceDate === quickDate
    );

    const allTimes = Array.from(
      new Set([...rules.map((r) => r.localTime), ...exceptions.map((e) => e.localTime)])
    ).sort();

    return allTimes.map((time) => {
      const rule = rules.find((r) => r.localTime === time);
      const exception = exceptions.find((e) => e.localTime === time);
      const isClosed = exception ? exception.state === "CLOSED" || exception.state === "CANCELLED" : false;
      const onRequest = exception ? exception.state === "ON_REQUEST" : (rule?.onRequest ?? false);
      const isExtra = !rule && !!exception;
      const capacityLimit = exception ? exception.capacityLimit : (rule?.capacityLimit ?? null);

      let statusLabel = "Scheduled";
      if (isClosed) {
        statusLabel = "Closed";
      } else if (onRequest) {
        statusLabel = "On request";
      } else if (isExtra) {
        statusLabel = "Extra tour time slot";
      }

      return {
        time,
        isClosed,
        onRequest,
        isExtra,
        capacityLimit,
        statusLabel,
      };
    });
  }, [config.policy.serviceMode, config.departureRules, config.departureExceptions, quickDate]);
  const activeStopSell = stopSellHistory.find((item) => item.serviceDate === stopSellDate && item.localTime === (stopSellTime || null))?.isStopped ?? false;


  const updateSeason = useCallback((index: number, patch: Partial<Season>) => {
    onDirtyChange?.(true);
    setConfig((current) => ({ ...current, seasons: current.seasons.map((item, at) => at === index ? { ...item, ...patch } : item) }));
  }, [onDirtyChange]);


  const updateDeparture = useCallback((index: number, patch: Partial<DepartureRule>) => {
    onDirtyChange?.(true);
    setConfig((current) => ({ ...current, departureRules: current.departureRules.map((item, at) => at === index ? { ...item, ...patch } : item) }));
  }, [onDirtyChange]);


  // Quick preset setup for unconfigured tours
  function setupAllYearDaily() {
    onDirtyChange?.(true);
    const today = new Date().toISOString().slice(0, 10);
    setConfig((current) => ({
      ...current,
      policy: {
        ...current.policy,
        serviceMode: "SCHEDULED",
      },
      seasons: [
        {
          startDate: today,
          endDate: null,
          weekdays: [0, 1, 2, 3, 4, 5, 6],
          isActive: true,
        },
      ],
      departureRules: [
        {
          startDate: today,
          endDate: null,
          weekdays: [0, 1, 2, 3, 4, 5, 6],
          localTime: "09:00",
          capacityLimit: null,
          onRequest: false,
          isActive: true,
        },
      ],
    }));
    toast.success(translateUi("Configured all-year daily schedule. Click 'Save schedule' to save."));
  }

  function setupWeekdaysOnly() {
    onDirtyChange?.(true);
    const today = new Date().toISOString().slice(0, 10);
    setConfig((current) => ({
      ...current,
      policy: {
        ...current.policy,
        serviceMode: "SCHEDULED",
      },
      seasons: [
        {
          startDate: today,
          endDate: null,
          weekdays: [0, 1, 2, 3, 4],
          isActive: true,
        },
      ],
      departureRules: [
        {
          startDate: today,
          endDate: null,
          weekdays: [0, 1, 2, 3, 4],
          localTime: "09:00",
          capacityLimit: null,
          onRequest: false,
          isActive: true,
        },
      ],
    }));
    toast.success(translateUi("Configured weekday schedule. Click 'Save schedule' to save."));
  }

  function updateServiceMode(mode: "SCHEDULED" | "DATE_ONLY") {
    onDirtyChange?.(true);
    setConfig((cur) => {
      const nextRules = mode === "SCHEDULED" && cur.departureRules.length === 0
        ? [
            {
              startDate: new Date().toISOString().slice(0, 10),
              endDate: null,
              weekdays: [0, 1, 2, 3, 4, 5, 6],
              localTime: "09:00",
              capacityLimit: null,
              onRequest: false,
              isActive: true,
            },
          ]
        : cur.departureRules;
      return {
        ...cur,
        policy: { ...cur.policy, serviceMode: mode },
        departureRules: nextRules,
      };
    });
  }

  async function save(event?: FormEvent<HTMLFormElement>): Promise<boolean> {
    if (event) event.preventDefault();
    return await persist(config);
  }

  async function persist(nextConfig: Config, customReason?: string): Promise<boolean> {
    if (!editable) return true;
    setBusy(true);
    onBusyChange?.(true);
    setError(null);
    try {
      const trimmedReason = (customReason ?? changeReason).trim();
      if (isLive && trimmedReason.length > 0 && trimmedReason.length < 5) {
        const msg = translateUi("Live availability changes require a reason of at least 5 characters for the audit log.");
        toast.error(msg);
        return false;
      }
      const effectiveReason =
        trimmedReason ||
        (isLive
          ? `Availability schedule update for ${product?.name ?? "published tour"}`
          : undefined);

      // Ensure expectedUpdatedAt is always present if tour is live
      let expectedUpdatedAt = config.updatedAt ?? null;
      if (!expectedUpdatedAt && isLive) {
        const fresh = await fetch(
          `/api/platform/catalog/products/${encodeURIComponent(productId)}/availability`,
          { cache: "no-store" },
        )
          .then(readData<Config | null>)
          .catch(() => null);
        if (fresh?.updatedAt) {
          expectedUpdatedAt = fresh.updatedAt;
          setConfig((current) => ({ ...current, updatedAt: fresh.updatedAt }));
        }
      }

      const response = await fetch(`/api/platform/catalog/products/${encodeURIComponent(productId)}/availability`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          policy: nextConfig.policy,
          seasons: nextConfig.seasons,
          dateOverrides: nextConfig.dateOverrides,
          departureRules: nextConfig.departureRules,
          departureExceptions: nextConfig.departureExceptions,
          expectedUpdatedAt,
          ...(effectiveReason ? { reason: effectiveReason } : {}),
        }),
      });
      const saved = await readData<Config>(response);
      setConfig(editableConfig(saved));
      setScheduleConflict(false);
      setHasSavedConfig(true);
      setPreview(null);
      setChangeReason("");
      toast.success(translateUi("Availability saved. New bookings use this schedule; existing reservations are preserved."));
      await completeSavedCallback(() => onSaved?.());
      onDirtyChange?.(false);
      return true;
    } catch (cause) {
      const msg = requestErrorMessage(cause, translateUi("Unable to save availability."));
      toast.error(msg);
      if (msg.toLowerCase().includes("changed while you were editing") || msg.toLowerCase().includes("conflict")) setScheduleConflict(true);
      return false;
    } finally {
      setBusy(false);
      onBusyChange?.(false);
    }
  }

  function openManageDate(date: string) {
    setQuickDate(date);
    setPreviewDate(date);
    setCancelDate(date);
    setCancelPreflight(null);
    setIsCustomDepartureTime(false);

    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    const rules = config.departureRules.filter(
      (r) =>
        r.isActive &&
        r.startDate <= date &&
        (!r.endDate || r.endDate >= date) &&
        r.weekdays.includes(weekday)
    );
    const exceptions = config.departureExceptions.filter((e) => e.serviceDate === date);
    const allTimes = Array.from(
      new Set([...rules.map((r) => r.localTime), ...exceptions.map((e) => e.localTime)])
    ).sort();

    if (allTimes.length > 0) {
      setQuickTime(allTimes[0]!);
    } else {
      setQuickTime("09:00");
    }

    const existingOverride = config.dateOverrides.find((item) => item.serviceDate === date);
    if (existingOverride) {
      setQuickState(existingOverride.state);
      setQuickCapacity(existingOverride.capacityLimit !== null ? String(existingOverride.capacityLimit) : "");
      setQuickScope("DAY");
    } else {
      setQuickState("OPEN");
      setQuickCapacity("");
      setQuickScope("DAY");
    }
    setManageDateDialogOpen(true);
  }

  async function resetDateOverride() {
    if (!quickDate || !editable) return;
    const next = editableConfig(config);
    if (quickScope === "DEPARTURE" && quickTime) {
      next.departureExceptions = next.departureExceptions.filter(
        (e) => e.serviceDate !== quickDate || e.localTime !== quickTime
      );
    } else {
      next.dateOverrides = next.dateOverrides.filter((d) => d.serviceDate !== quickDate);
      next.departureExceptions = next.departureExceptions.filter((e) => e.serviceDate !== quickDate);
    }
    await persist(
      next,
      `Reset schedule override on ${quickDate}${quickScope === "DEPARTURE" ? ` at ${quickTime}` : ""}`
    );
    setManageDateDialogOpen(false);
  }

  async function applyDateChange() {
    if (!quickDate) {
      const msg = translateUi("Please select a date to manage.");
      toast.error(msg);
      return;
    }
    const capacityLimit = quickCapacity === "" ? null : Number(quickCapacity);
    if (
      quickCapacity !== "" &&
      (!Number.isInteger(capacityLimit) || capacityLimit! < 1 || capacityLimit! > 1000000)
    ) {
      const msg = translateUi("Guest limit must be a positive whole number up to 1,000,000.");
      toast.error(msg);
      return;
    }
    const trimmedReason = changeReason.trim();
    if (isLive && trimmedReason.length > 0 && trimmedReason.length < 5) {
      const msg = translateUi("Live availability changes require a reason of at least 5 characters for the audit log.");
      toast.error(msg);
      return;
    }
    const autoReason =
      trimmedReason ||
      (isLive
        ? `Date change for ${quickDate}${quickScope === "DEPARTURE" ? ` at ${quickTime}` : ""}: ${quickState === "BLOCKED" ? "Closed" : "Open"}${capacityLimit ? ` (${capacityLimit} limit)` : ""}`
        : undefined);

    const next = editableConfig(config);
    if (quickScope === "DAY") {
      next.dateOverrides = [
        ...next.dateOverrides.filter((item) => item.serviceDate !== quickDate),
        {
          serviceDate: quickDate,
          state: quickState,
          capacityLimit: quickState === "BLOCKED" ? null : capacityLimit,
          reason: autoReason ?? null,
        },
      ].sort((a, b) => a.serviceDate.localeCompare(b.serviceDate));
    }
    if (quickScope === "DEPARTURE" || quickNeedsDeparture) {
      const departureState: DepartureException["state"] = quickState === "BLOCKED" ? "CLOSED" : quickState;
      next.departureExceptions = [
        ...next.departureExceptions.filter(
          (item) => item.serviceDate !== quickDate || item.localTime !== quickTime,
        ),
        {
          serviceDate: quickDate,
          localTime: quickTime,
          state: departureState,
          capacityLimit: quickScope === "DEPARTURE" && quickState !== "BLOCKED" ? capacityLimit : null,
          reason: autoReason ?? null,
        },
      ].sort((a, b) => `${a.serviceDate}|${a.localTime}`.localeCompare(`${b.serviceDate}|${b.localTime}`));
    }
    await persist(next, autoReason);
    setManageDateDialogOpen(false);
  }

  async function previewWindow() {
    if (!previewDate || !productId) return;
    setError(null);
    try {
      const path = isLive
        ? `/api/platform/bookings/products/${encodeURIComponent(productId)}/window`
        : `/api/platform/catalog/products/${encodeURIComponent(productId)}/availability/window`;
      const result = await fetch(`${path}?date=${encodeURIComponent(previewDate)}`, { cache: "no-store" })
        .then(readData<Window>);
      setPreview(result);
    } catch (cause) {
      const msg = requestErrorMessage(cause, translateUi("Unable to preview the schedule."));
      toast.error(msg);
    }
  }

  // Auto-preview availability schedule whenever previewDate is selected
  useEffect(() => {
    if (!previewDate || !productId) {
      setPreview(null);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const path = isLive
        ? `/api/platform/bookings/products/${encodeURIComponent(productId)}/window`
        : `/api/platform/catalog/products/${encodeURIComponent(productId)}/availability/window`;
      void fetch(`${path}?date=${encodeURIComponent(previewDate)}`, { cache: "no-store", signal: controller.signal })
        .then(readData<Window>)
        .then((result) => {
          if (!controller.signal.aborted) setPreview(result);
        })
        .catch(() => {});
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [isLive, productId, previewDate]);

  async function changeSuspension() {
    if (!hasSavedConfig || !productId) return;
    if (suspensionReason.trim().length < 5) {
      const msg = translateUi("Please enter a suspension reason of at least 5 characters.");
      toast.error(msg);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const saved = await readData<Config>(
        await fetch(`/api/platform/catalog/products/${encodeURIComponent(productId)}/availability/suspension`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ isSuspended: !config.policy.isSuspended, reason: suspensionReason.trim() }),
        }),
      );
      const events = await fetch(`/api/platform/catalog/products/${encodeURIComponent(productId)}/availability/suspension`, {
        cache: "no-store",
      }).then(readData<readonly SuspensionEvent[]>);
      setConfig(editableConfig(saved));
      setSuspensionHistory(events);
      setSuspensionReason("");
      setPreview(null);
      toast.success(translateUi(saved.policy.isSuspended ? "Service suspended." : "Service resumed."));
    } catch (cause) {
      const msg = requestErrorMessage(cause, translateUi("Unable to change service suspension."));
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  async function changeStopSell() {
    if (!productId || !stopSellDate) {
      const msg = translateUi("Please select a date for stop-sell.");
      toast.error(msg);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/platform/catalog/products/${encodeURIComponent(productId)}/availability/stop-sell`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          serviceDate: stopSellDate,
          localTime: stopSellTime || null,
          isStopped: !activeStopSell,
          reason: stopSellReason.trim(),
        }),
      });
      await readData<StopSellEvent>(response);
      const history = await fetch(`/api/platform/catalog/products/${encodeURIComponent(productId)}/availability/stop-sell`, {
        cache: "no-store",
      }).then(readData<readonly StopSellEvent[]>);
      setStopSellHistory(history);
      setStopSellReason("");
      setPreview(null);
      toast.success(translateUi(activeStopSell ? "Stop-sell cleared." : "Stop-sell activated."));
    } catch (cause) {
      const msg = requestErrorMessage(cause, translateUi("Unable to change stop-sell."));
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  async function runCancelPreflight() {
    if (!productId || !cancelDate) {
      const msg = translateUi("Please select a date to review tour time slot cancellation.");
      toast.error(msg);
      return;
    }
    setCancelLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/platform/catalog/products/${encodeURIComponent(productId)}/departures/cancel-preflight`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ serviceDate: cancelDate, localTime: cancelTime || null }),
      });
      const data = await readData<CancelPreflightResult>(res);
      setCancelPreflight(data);
    } catch (cause) {
      const msg = requestErrorMessage(cause, translateUi("Preflight check failed."));
      toast.error(msg);
    } finally {
      setCancelLoading(false);
    }
  }

  async function executeCancelDeparture() {
    if (!productId || !cancelDate) return;
    if (cancelReason.trim().length < 5) {
      const msg = translateUi("Cancellation reason must be at least 5 characters.");
      toast.error(msg);
      return;
    }
    setCancelLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/platform/catalog/products/${encodeURIComponent(productId)}/departures/cancel`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          serviceDate: cancelDate,
          localTime: cancelTime || null,
          reason: cancelReason.trim(),
          confirm: true,
          previewToken: cancelPreflight?.previewToken,
        }),
      });
      await readData(res);
      toast.success(translateUi("Tour Time Slot successfully cancelled. All affected bookings have been operationally cancelled with 0 fee."));
      setCancelPreflight(null);
      setCancelReason("");
      const refreshed = await fetch(`/api/platform/catalog/products/${encodeURIComponent(productId)}/availability`, {
        cache: "no-store",
      }).then(readData<Config | null>);
      if (refreshed) setConfig(editableConfig(refreshed));
    } catch (cause) {
      const msg = requestErrorMessage(cause, translateUi("Tour Time Slot cancellation failed."));
      toast.error(msg);
    } finally {
      setCancelLoading(false);
    }
  }


  return (
    <div id="product-availability-editor" ref={node => { if (node) (node as CatalogEditorElement).__submitAsync = () => save(); }} className="space-y-4 sm:space-y-5">
      {!hideProductSelect ? (
        <Card>
          <CardHeader>
            <CardTitle><T source={"Availability and tour time slots"} /></CardTitle>
            <CardDescription><T source={"Configure operating dates, lead time, date exceptions, and tour time slot schedules. Capacity usage and holds are connected in the booking workflow."} /></CardDescription>
          </CardHeader>
          <CardContent>
            <label className="grid max-w-xl gap-1 text-sm font-medium">
              <span><T source={"Product"} /></span>
              <Select className={selectClass} value={productId} onChange={(event) => setProductId(event.target.value)}>
                {products.map((item) => (
                  <option key={item.id} value={item.id}>
                    {translateUi(item.name)} ({item.code})
                  </option>
                ))}
              </Select>
            </label>
          </CardContent>
        </Card>
      ) : null}

      {error ? (
        <p role="alert" className="rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-xs sm:text-sm text-destructive">
          {translateUi(String(error ?? ""))}
        </p>
      ) : null}

      {scheduleConflict && <div className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm"><p><T source="Another Admin changed this schedule. Your edits are retained. Load the latest schedule and review its closures before saving again." /></p><Button type="button" variant="outline" disabled={busy} onClick={async () => {
        if (!await confirm({title: translateUi("Load latest schedule?"), message: translateUi("This replaces your unsaved schedule with the latest saved dates, closures and tour time slots."), confirmLabel: translateUi("Load latest schedule")})) return;
        try {
          const latest = await readData<Config>(await fetch('/api/platform/catalog/products/' + encodeURIComponent(productId) + '/availability'));
          setConfig(editableConfig(latest)); setScheduleConflict(false); setError(null); onDirtyChange?.(false);
        } catch (cause) { setError(requestErrorMessage(cause, translateUi("Unable to load the latest schedule. Your edits are retained. Please try again."))); }
      }}><T source="Load latest schedule" /></Button></div>}
      {product && loadedProductId === productId ? (
        <>
          {/* Horizontally Scrollable View Switcher Tabs (Row 3 - Pinned at top) */}
          <div
            role="tablist"
            aria-label={translateUi("Availability views")}
            className="sticky -top-4 sm:-top-5 z-20 -mx-5 sm:-mx-6 px-5 sm:px-6 py-2.5 bg-[#fcfbf9]/95 dark:bg-[#0b1329]/95 backdrop-blur-md border-b border-[#e5e0d2] dark:border-[#1e293b] flex items-center gap-1.5 overflow-x-auto no-scrollbar shadow-xs mb-1"
          >
            {[
              { id: "seasons" as const, label: "Recurring Seasons & Tour Time Slots", icon: Repeat },
              { id: "calendar" as const, label: "Calendar & Date Overrides", icon: Calendar },
              {
                id: "operations" as const,
                label: isLive ? "Operational Controls" : "Operational Controls (Locked)",
                icon: isLive ? ShieldAlert : Lock,
              },
            ].map((tab) => {
              const Icon = tab.icon;
              const isSelected = viewTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setViewTab(tab.id)}
                  className={cn(
                    "flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer border",
                    isSelected
                      ? "bg-white dark:bg-[#152347] text-[#0b1329] dark:text-[#f8fafc] border-[#e5e0d2] dark:border-[#2a3c6b] shadow-xs font-bold ring-1 ring-[#8a6d1f]/20"
                      : "bg-black/[0.02] dark:bg-white/[0.02] text-muted-foreground border-transparent hover:bg-black/[0.05] dark:hover:bg-white/[0.05] hover:text-foreground",
                  )}
                >
                  <Icon className={cn("size-3.5 shrink-0", isSelected ? "text-[#8a6d1f] dark:text-[#d4af37]" : "text-muted-foreground")} />
                  <T source={tab.label} />
                </button>
              );
            })}
          </div>

          {/* Executive KPI Overview Cards */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3.5 pt-1">
            <div className="rounded-2xl border border-[#e5e0d2] dark:border-[#1e293b] bg-white dark:bg-[#0e172e] p-3.5 sm:p-4 shadow-xs">
              <div className="flex items-center gap-2 text-muted-foreground">
                <div className="size-7 rounded-xl bg-[#f5efe6] dark:bg-[#1e293b] text-[#8a6d1f] dark:text-[#d4af37] flex items-center justify-center shrink-0">
                  <CalendarCheck className="size-3.5" />
                </div>
                <p className="text-[11px] font-medium leading-tight"><T source={"Global capacity"} /></p>
              </div>
              <p className="mt-2 text-xs sm:text-sm font-bold text-foreground truncate"><T source={"Unlimited pool"} /></p>
              <p className="mt-0.5 text-[10px] text-muted-foreground leading-tight">
                <T source={"Departure slot caps take precedence"} />
              </p>
            </div>
            <div className="rounded-2xl border border-[#e5e0d2] dark:border-[#1e293b] bg-white dark:bg-[#0e172e] p-3.5 sm:p-4 shadow-xs">
              <div className="flex items-center gap-2 text-muted-foreground">
                <div className="size-7 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                  <Repeat className="size-3.5" />
                </div>
                <p className="text-[11px] font-medium leading-tight"><T source={"Operating seasons"} /></p>
              </div>
              <p className="mt-2 text-xs sm:text-sm font-bold text-foreground">
                {config.seasons.filter((item) => item.isActive).length}{" "}
                <span className="text-[11px] font-normal text-muted-foreground">
                  {config.seasons.filter((item) => item.isActive).length === 0
                    ? translateUi("(Needs setup)")
                    : translateUi("active")}
                </span>
              </p>
            </div>
            <div className="rounded-2xl border border-[#e5e0d2] dark:border-[#1e293b] bg-white dark:bg-[#0e172e] p-3.5 sm:p-4 shadow-xs">
              <div className="flex items-center gap-2 text-muted-foreground">
                <div className="size-7 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <Clock className="size-3.5" />
                </div>
                <p className="text-[11px] font-medium leading-tight">
                  {config.policy.serviceMode === "SCHEDULED" ? (
                    <T source="Scheduled tour time slots" />
                  ) : (
                    <T source="Service mode" />
                  )}
                </p>
              </div>
              <p className="mt-2 text-xs sm:text-sm font-bold text-foreground truncate">
                {config.policy.serviceMode === "SCHEDULED" ? (
                  <T source={"{value0} {value1}"} values={{ value0: (config.departureRules.filter((r) => r.isActive).length), value1: (translateUi("active times")) }} />
                ) : (
                  <T source="Flexible / Date only" />
                )}
              </p>
            </div>
            <div className="rounded-2xl border border-[#e5e0d2] dark:border-[#1e293b] bg-white dark:bg-[#0e172e] p-3.5 sm:p-4 shadow-xs">
              <div className="flex items-center gap-2 text-muted-foreground">
                <div className="size-7 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
                  <Ban className="size-3.5" />
                </div>
                <p className="text-[11px] font-medium leading-tight"><T source={"Calendar overrides"} /></p>
              </div>
              <p className="mt-2 text-xs sm:text-sm font-bold text-foreground">
                {config.dateOverrides.length + config.departureExceptions.length}{" "}
                <span className="text-[11px] font-normal text-muted-foreground">
                  {config.dateOverrides.some((item) => item.state === "BLOCKED")
                    ? <T source={"({value0} {value1})"} values={{ value0: (config.dateOverrides.filter((item) => item.state === "BLOCKED").length), value1: (translateUi("closed")) }} />
                    : ""}
                </span>
              </p>
            </div>
          </div>

          {/* ============================================================== */}
          {/* TAB 1: RECURRING SEASONS & DEPARTURES (THE CORE SCHEDULE)       */}
          {/* ============================================================== */}
          {viewTab === "seasons" && (
            <form
              id="product-availability-form"
              ref={(node) => {
                if (node) {
                  (node as unknown as { __submitAsync: () => Promise<boolean> }).__submitAsync = () => save();
                }
              }}
              onSubmit={save}
              className="space-y-4 sm:space-y-5"
            >
              {/* Tour Operating Mode Card */}
              <div className="rounded-2xl border border-[#e5e0d2] dark:border-[#1e293b] bg-white dark:bg-[#0e172e] p-4 sm:p-5 shadow-xs space-y-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                      <Clock className="size-4 text-[#8a6d1f] dark:text-[#d4af37]" />
                      <T source="Tour Operating Mode" />
                    </h4>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      <T source="Choose whether guests book a specific tour time slot or simply choose a date." />
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-0.5">
                  <button
                    type="button"
                    disabled={!editable || busy}
                    onClick={() => {
                      if (config.policy.serviceMode !== "SCHEDULED") {
                        updateServiceMode("SCHEDULED");
                      }
                    }}
                    className={cn(
                      "flex items-start gap-3 rounded-2xl p-4 text-left border transition-all cursor-pointer relative",
                      config.policy.serviceMode === "SCHEDULED"
                        ? "border-[#d4af37] bg-[#fdfbf7] dark:bg-[#152347] ring-1 ring-[#d4af37]/40 shadow-xs"
                        : "border-[#e5e0d2] dark:border-[#1e293b] bg-white dark:bg-[#0e172e] hover:border-[#d4af37]/40 opacity-75 hover:opacity-100",
                    )}
                  >
                    <div className={cn(
                      "size-9 rounded-xl flex items-center justify-center shrink-0",
                      config.policy.serviceMode === "SCHEDULED"
                        ? "bg-[#d4af37]/20 text-[#8a6d1f] dark:text-[#d4af37]"
                        : "bg-muted text-muted-foreground"
                    )}>
                      <Clock className="size-4.5" />
                    </div>
                    <div className="space-y-1 pr-6">
                      <div className="flex items-center gap-2">
                        <p className="text-xs sm:text-sm font-bold text-foreground"><T source="Specific tour time slots" /></p>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#d4af37]/15 text-[#8a6d1f] dark:text-[#d4af37]">
                          <T source="Scheduled" />
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground leading-relaxed">
                        <T source="Daily time slots (e.g. 09:00, 14:00) with independent capacity per slot." />
                      </p>
                    </div>
                    {config.policy.serviceMode === "SCHEDULED" && (
                      <CheckCircle2 className="size-4 text-[#8a6d1f] dark:text-[#d4af37] absolute top-3.5 right-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={!editable || busy}
                    onClick={() => {
                      if (config.policy.serviceMode !== "DATE_ONLY") {
                        updateServiceMode("DATE_ONLY");
                      }
                    }}
                    className={cn(
                      "flex items-start gap-3 rounded-2xl p-4 text-left border transition-all cursor-pointer relative",
                      config.policy.serviceMode === "DATE_ONLY"
                        ? "border-[#d4af37] bg-[#fdfbf7] dark:bg-[#152347] ring-1 ring-[#d4af37]/40 shadow-xs"
                        : "border-[#e5e0d2] dark:border-[#1e293b] bg-white dark:bg-[#0e172e] hover:border-[#d4af37]/40 opacity-75 hover:opacity-100",
                    )}
                  >
                    <div className={cn(
                      "size-9 rounded-xl flex items-center justify-center shrink-0",
                      config.policy.serviceMode === "DATE_ONLY"
                        ? "bg-[#d4af37]/20 text-[#8a6d1f] dark:text-[#d4af37]"
                        : "bg-muted text-muted-foreground"
                    )}>
                      <Calendar className="size-4.5" />
                    </div>
                    <div className="space-y-1 pr-6">
                      <div className="flex items-center gap-2">
                        <p className="text-xs sm:text-sm font-bold text-foreground"><T source="Flexible / Whole day" /></p>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                          <T source="Date Only" />
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground leading-relaxed">
                        <T source="Guests select the date only (day passes, open tickets, or private excursions)." />
                      </p>
                    </div>
                    {config.policy.serviceMode === "DATE_ONLY" && (
                      <CheckCircle2 className="size-4 text-[#8a6d1f] dark:text-[#d4af37] absolute top-3.5 right-3.5" />
                    )}
                  </button>
                </div>
              </div>

              {/* If no seasons exist yet: 1-Click Quick Setup Presets */}
              {config.seasons.length === 0 && (
                <div className="rounded-2xl border border-[#d4af37]/40 bg-[#fdfbf7] dark:bg-[#1a233b]/40 p-4 sm:p-5 space-y-3.5 shadow-xs">
                  <div className="flex items-start gap-3">
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#f5efe6] dark:bg-[#1e293b] text-[#8a6d1f] dark:text-[#d4af37]">
                      <Sparkles className="size-4" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-foreground">
                        <T source="Quick Schedule Setup" />
                      </h4>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        <T source="This tour does not have an operating schedule yet. Choose a template to get started instantly:" />
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2.5 pt-1">
                    <Button
                      type="button"
                      size="sm"
                      onClick={setupAllYearDaily}
                      className="fp-primary-action font-bold text-xs rounded-xl hover:bg-[#c29d2b] shadow-xs"
                    >
                      <Sparkles className="size-3.5" />
                      <T source="All Year Round (Daily 09:00)" />
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={setupWeekdaysOnly}
                      className="text-xs rounded-xl border-[#e5e0d2] dark:border-[#1e293b] hover:bg-[#f5efe6]/50 dark:hover:bg-[#152347] font-semibold"
                    >
                      <T source="Weekdays Only (Sun - Thu)" />
                    </Button>
                  </div>
                </div>
              )}

              {confirmedUsage.length > 0 && (
                <div role="status" className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5 sm:p-4 text-xs sm:text-sm text-amber-900 dark:text-amber-200">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="size-4 shrink-0 text-amber-600 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-semibold">
                        <T source="Existing confirmed bookings keep their saved tour time slot. These changes apply to new bookings only. To move or cancel existing bookings, use the explicit tour time slot controls." />
                      </p>
                      <div className="space-y-0.5 text-xs opacity-90 pt-0.5">
                        {confirmedUsage.map((item) => (
                          <p key={item.localTime ?? "default"}>
                            {item.localTime ?? translateUi("Default Tour Time Slot")} ·{" "}
                            <T source="{count} confirmed bookings" values={{ count: item.bookingCount }} />
                          </p>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Operating Seasons Card */}
              <div className="rounded-2xl border border-[#e5e0d2] dark:border-[#1e293b] bg-white dark:bg-[#0e172e] p-4 sm:p-5 shadow-xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e5e0d2] dark:border-[#1e293b] pb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="size-8 rounded-xl bg-[#f5efe6] dark:bg-[#1e293b] text-[#8a6d1f] dark:text-[#d4af37] flex items-center justify-center shrink-0">
                      <Repeat className="size-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-foreground">
                        <T source="Operating seasons" />
                      </h3>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        <T source="At least one active season is required to publish." />
                      </p>
                    </div>
                  </div>
                  <Button permission="tours.availability"
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!editable || busy}
                    onClick={() => {
                      onDirtyChange?.(true);
                      setConfig((current) => ({
                        ...current,
                        seasons: [
                          ...current.seasons,
                          {
                            startDate: new Date().toISOString().slice(0, 10),
                            endDate: null,
                            weekdays: [0, 1, 2, 3, 4, 5, 6],
                            isActive: true,
                          },
                        ],
                      }));
                    }}
                    className="h-8 gap-1.5 text-xs font-semibold rounded-xl border-[#e5e0d2] dark:border-[#1e293b] hover:bg-[#f5efe6]/50 dark:hover:bg-[#152347]"
                  >
                    <Plus className="size-3.5 text-[#8a6d1f] dark:text-[#d4af37]" />
                    <T source="Add season" />
                  </Button>
                </div>

                {config.seasons.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[#e5e0d2] dark:border-[#1e293b] p-6 text-center space-y-2">
                    <p className="text-xs font-semibold text-muted-foreground">
                      <T source="No operating seasons configured yet." />
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {config.seasons.map((season, index) => (
                      <SeasonRow
                        key={index}
                        season={season}
                        index={index}
                        editable={editable}
                        busy={busy}
                        onDirtyChange={onDirtyChange}
                        setConfig={setConfig}
                        updateSeason={updateSeason}
                      />
                    ))}
                  </div>
                )}
              </div>

              {/* Departure Rules & Timetable Card (When Service Mode is Scheduled) */}
              {config.policy.serviceMode === "SCHEDULED" ? (
                <div id="product-availability-capacity" className="rounded-2xl border border-[#e5e0d2] dark:border-[#1e293b] bg-white dark:bg-[#0e172e] p-4 sm:p-5 shadow-xs space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e5e0d2] dark:border-[#1e293b] pb-3.5">
                    <div className="flex items-center gap-2.5">
                      <div className="size-8 rounded-xl bg-[#f5efe6] dark:bg-[#1e293b] text-[#8a6d1f] dark:text-[#d4af37] flex items-center justify-center shrink-0">
                        <Clock className="size-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-foreground">
                          <T source="Tour Time Slot rules & timetable" />
                        </h3>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          <T source="Define local tour time slots, guest limits, and operating days for scheduled tour time slots." />
                        </p>
                      </div>
                    </div>
                    <Button permission="tours.availability"
                      type="button"
                      size="sm"
                      disabled={!editable || busy}
                      onClick={() => {
                        onDirtyChange?.(true);
                        setConfig((current) => ({
                          ...current,
                          departureRules: [
                            ...current.departureRules,
                            {
                              startDate: new Date().toISOString().slice(0, 10),
                              endDate: null,
                              weekdays: [0, 1, 2, 3, 4, 5, 6],
                              localTime: "09:00",
                              capacityLimit: null,
                              onRequest: false,
                              isActive: true,
                            },
                          ],
                        }));
                      }}
                      className="fp-primary-action h-8 gap-1.5 text-xs font-bold rounded-xl hover:bg-[#c29d2b]"
                    >
                      <Plus className="size-3.5" />
                      <T source="Add tour time slot" />
                    </Button>
                  </div>

                  {/* Departure Timetable Quick Strip */}
                  {config.departureRules.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl bg-[#fcfbf9] dark:bg-[#0b1329]/60 border border-[#e5e0d2]/70 dark:border-[#1e293b]">
                      <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider px-1">
                        <T source="Active Times:" />
                      </span>
                      {config.departureRules.map((rule, idx) => (
                        <span
                          key={idx}
                          className={cn(
                            "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono font-bold border",
                            rule.isActive
                              ? "bg-[#d4af37]/15 text-[#8a6d1f] dark:text-[#d4af37] border-[#d4af37]/30"
                              : "bg-muted/40 text-muted-foreground border-border/40 opacity-60 line-through"
                          )}
                        >
                          <Clock className="size-3" />
                          {rule.localTime || "--:--"}
                          {rule.capacityLimit ? (
                            <span className="text-[10px] font-sans font-normal opacity-80">
                              (<T source="{count} seat cap" values={{ count: rule.capacityLimit }} />)
                            </span>
                          ) : (
                            <span className="text-[10px] font-sans font-normal opacity-60">
                              (<T source="Unlimited slot" />)
                            </span>
                          )}
                        </span>
                      ))}
                    </div>
                  )}

                  {config.departureRules.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-[#d4af37]/40 bg-[#fdfbf7] dark:bg-[#1a233b]/20 p-6 sm:p-8 text-center space-y-3">
                      <div className="size-10 rounded-2xl bg-[#f5efe6] dark:bg-[#1e293b] text-[#8a6d1f] dark:text-[#d4af37] grid place-items-center mx-auto">
                        <Clock className="size-5" />
                      </div>
                      <div className="space-y-1 max-w-sm mx-auto">
                        <h4 className="text-sm font-bold text-foreground">
                          <T source="No tour time slots configured yet" />
                        </h4>
                        <p className="text-xs text-muted-foreground">
                          <T source="Add your first tour time slot (e.g. 09:00 AM) to allow guests to book scheduled slots." />
                        </p>
                      </div>
                      <Button permission="tours.availability"
                        type="button"
                        size="sm"
                        onClick={() => {
                          onDirtyChange?.(true);
                          setConfig((current) => ({
                            ...current,
                            departureRules: [
                              {
                                startDate: new Date().toISOString().slice(0, 10),
                                endDate: null,
                                weekdays: [0, 1, 2, 3, 4, 5, 6],
                                localTime: "09:00",
                                capacityLimit: null,
                                onRequest: false,
                                isActive: true,
                              },
                            ],
                          }));
                        }}
                        className="fp-primary-action font-bold text-xs rounded-xl hover:bg-[#c29d2b] gap-1.5 h-8 px-3"
                      >
                        <Plus className="size-3.5" />
                        <T source="Add 09:00 AM tour time slot" />
                      </Button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {config.departureRules.map((rule, index) => (
                        <DepartureRuleRow
                          key={index}
                          rule={rule}
                          index={index}
                          editable={editable}
                          busy={busy}
                          onDirtyChange={onDirtyChange}
                          setConfig={setConfig}
                          updateDeparture={updateDeparture}
                        />
                      ))}
                    </div>
                  )}
                </div>
              ) : null}

              {/* Save Bar */}
              {error ? (
                <p role="alert" className="rounded-xl border border-destructive/50 bg-destructive/10 p-3 text-xs text-destructive">
                  {translateUi(String(error ?? ""))}
                </p>
              ) : null}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-[#e5e0d2] dark:border-[#1e293b] bg-white dark:bg-[#0e172e] p-3.5 sm:p-4 shadow-xs text-xs text-muted-foreground">
                <div className="space-y-0.5">
                  <p className="font-medium text-foreground">
                    <T source="Changes apply to future bookings; existing reservations are preserved." />
                  </p>
                  {isLive ? (
                    <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1.5">
                      <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
                      <T source="Live Tour (schedule changes recorded to administrative audit log)" />
                    </p>
                  ) : null}
                </div>
                {!hideProductSelect && (
                  <Button permission="tours.availability"
                    type="submit"
                    disabled={!editable || busy}
                    className="fp-primary-action gap-2 font-bold shrink-0 rounded-xl bg-gradient-to-r from-[#8a6d1f] via-[#c99732] to-[#8a6d1f] hover:opacity-95 shadow-md shadow-[#8a6d1f]/20 h-10 px-5"
                  >
                    {busy ? (
                      <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Save className="size-4" aria-hidden="true" />
                    )}
                    <T source="Save schedule" />
                  </Button>
                )}
              </div>
            </form>
          )}

          {/* ============================================================== */}
          {/* TAB 2: CALENDAR & DATE OVERRIDES                               */}
          {/* ============================================================== */}
          {viewTab === "calendar" && (
            <div className="space-y-4 sm:space-y-5">
              {/* Modern Pop-up Dialog for Date Management */}
              <DialogRoot open={manageDateDialogOpen} onOpenChange={setManageDateDialogOpen}>
                <DialogContent overlayClassName="z-[70]" className="z-[70] sm:max-w-lg">
                  <DialogHeader className="border-b border-[#e5e0d2] dark:border-[#1e293b] pb-3.5">
                    <div className="flex items-center gap-2.5">
                      <div className="size-9 rounded-xl bg-[#f5efe6] dark:bg-[#1e293b] text-[#8a6d1f] dark:text-[#d4af37] flex items-center justify-center shrink-0">
                        <Calendar className="size-4.5" />
                      </div>
                      <div>
                        <DialogTitle className="text-base font-bold text-foreground">
                          <T source="Manage Date: {date}" values={{ date: quickDate }} />
                        </DialogTitle>
                        <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                          <T source="Open an extra day, close service, or set a shared guest limit for this date." />
                        </DialogDescription>
                      </div>
                    </div>
                  </DialogHeader>
                  <DialogBody className="space-y-4 py-4">
                    {(() => {
                      const activeDepExc = config.departureExceptions.find(
                        (item) => item.serviceDate === quickDate && item.localTime === quickTime
                      );
                      const activeDateOvr = config.dateOverrides.find((item) => item.serviceDate === quickDate);
                      const hasOverride = quickScope === "DEPARTURE" ? !!activeDepExc : !!activeDateOvr;
                      if (!hasOverride) return null;
                      const isClosed = quickScope === "DEPARTURE"
                        ? (activeDepExc?.state === "CLOSED" || activeDepExc?.state === "CANCELLED")
                        : (activeDateOvr?.state === "BLOCKED");

                      return (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#d4af37]/30 bg-[#fdfbf7] dark:bg-[#1a233b]/40 px-3.5 py-2 text-xs">
                          <div className="flex items-center gap-1.5">
                            <span className="text-muted-foreground font-medium">
                              {quickScope === "DEPARTURE" ? (
                                <T source="Active tour time slot override ({time}):" values={{ time: quickTime }} />
                              ) : (
                                <T source="Active date override:" />
                              )}
                            </span>
                            <span className={cn(
                              "font-bold",
                              isClosed ? "text-destructive" : "text-emerald-600 dark:text-emerald-400"
                            )}>
                              {isClosed ? translateUi("Closed for bookings") : translateUi("Custom availability")}
                            </span>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={!editable || busy}
                            onClick={() => void resetDateOverride()}
                            className="h-7 px-2.5 text-[11px] font-semibold text-destructive hover:bg-destructive/10 rounded-lg gap-1"
                          >
                            <Trash2 className="size-3" />
                            {quickScope === "DEPARTURE" ? <T source="Reset tour time slot" /> : <T source="Reset date" />}
                          </Button>
                        </div>
                      );
                    })()}
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="grid gap-1 text-xs font-medium">
                        <T source={"Date to manage"} />
                        <Input
                          type="date"
                          value={quickDate}
                          onChange={(event) => {
                            setQuickDate(event.target.value);
                            setIsCustomDepartureTime(false);
                          }}
                          disabled={!editable || busy}
                        />
                      </label>
                      {config.policy.serviceMode === "SCHEDULED" ? (
                        <label className="grid gap-1 text-xs font-medium">
                          <T source={"Apply to"} />
                          <Select
                            className={selectClass}
                            value={quickScope}
                            onChange={(event) => {
                              const nextScope = event.target.value as "DAY" | "DEPARTURE";
                              setQuickScope(nextScope);
                              if (nextScope === "DEPARTURE" && availableDeparturesOnDate.length > 0) {
                                const targetDep =
                                  availableDeparturesOnDate.find((d) => d.time === quickTime) ??
                                  availableDeparturesOnDate[0]!;
                                setQuickTime(targetDep.time);
                                setIsCustomDepartureTime(false);
                                if (targetDep.isClosed) {
                                  setQuickState("BLOCKED");
                                  setQuickCapacity("");
                                } else if (targetDep.onRequest) {
                                  setQuickState("ON_REQUEST");
                                  setQuickCapacity(targetDep.capacityLimit !== null ? String(targetDep.capacityLimit) : "");
                                } else {
                                  setQuickState("OPEN");
                                  setQuickCapacity(targetDep.capacityLimit !== null ? String(targetDep.capacityLimit) : "");
                                }
                              } else if (nextScope === "DAY") {
                                const existingOverride = config.dateOverrides.find((item) => item.serviceDate === quickDate);
                                if (existingOverride) {
                                  setQuickState(existingOverride.state);
                                  setQuickCapacity(existingOverride.capacityLimit !== null ? String(existingOverride.capacityLimit) : "");
                                } else {
                                  setQuickState("OPEN");
                                  setQuickCapacity("");
                                }
                              }
                            }}
                            disabled={!editable || busy}
                          >
                            <option value="DAY"><T source={"Entire day"} /></option>
                            <option value="DEPARTURE"><T source={"One tour time slot"} /></option>
                          </Select>
                        </label>
                      ) : null}
                      <label className="grid gap-1 text-xs font-medium">
                        <T source={"Booking availability"} />
                        <Select
                          className={selectClass}
                          value={quickState}
                          onChange={(event) => setQuickState(event.target.value as DateOverride["state"])}
                          disabled={!editable || busy}
                        >
                          <option value="OPEN"><T source={"Open for bookings"} /></option>
                          <option value="BLOCKED"><T source={"Closed for bookings"} /></option>
                          <option value="ON_REQUEST"><T source={"Admin approval required"} /></option>
                        </Select>
                      </label>
                      {quickState !== "BLOCKED" ? (
                        <label className="grid gap-1 text-xs font-medium">
                          <T source={quickScope === "DEPARTURE" ? "Departure slot seat cap (leave blank for unlimited)" : "Day capacity limit (leave blank for unlimited)"} />
                          <Input
                            id="product-availability-quick-capacity"
                            type="number"
                            min={1}
                            max={1000000}
                            step={1}
                            value={quickCapacity}
                            onChange={(event) => setQuickCapacity(event.target.value)}
                            disabled={!editable || busy}
                            placeholder={(() => {
                              if (quickScope === "DEPARTURE") {
                                const dep = availableDeparturesOnDate.find((d) => d.time === quickTime);
                                if (dep?.capacityLimit !== null && dep?.capacityLimit !== undefined) {
                                  return translateUi("{count} seats (slot cap)", { count: dep.capacityLimit });
                                }
                                return translateUi("Unlimited slot");
                              }
                              return config.policy.defaultCapacity !== null
                                ? translateUi("{count} seats (default policy)", { count: config.policy.defaultCapacity })
                                : translateUi("Unlimited pool");
                            })()}
                          />
                        </label>
                      ) : null}
                      {quickScope === "DEPARTURE" ? (
                        <div className="space-y-2 sm:col-span-2">
                          {availableDeparturesOnDate.length > 0 ? (
                            <label className="grid gap-1 text-xs font-medium">
                              <T source="Select tour time slot" />
                              <Select
                                className={selectClass}
                                value={isCustomDepartureTime ? "__CUSTOM__" : quickTime}
                                onChange={(event) => {
                                  const val = event.target.value;
                                  if (val === "__CUSTOM__") {
                                    setIsCustomDepartureTime(true);
                                  } else {
                                    setIsCustomDepartureTime(false);
                                    setQuickTime(val);
                                    const dep = availableDeparturesOnDate.find((d) => d.time === val);
                                    if (dep) {
                                      if (dep.isClosed) {
                                        setQuickState("BLOCKED");
                                        setQuickCapacity("");
                                      } else if (dep.onRequest) {
                                        setQuickState("ON_REQUEST");
                                        setQuickCapacity(dep.capacityLimit !== null ? String(dep.capacityLimit) : "");
                                      } else {
                                        setQuickState("OPEN");
                                        setQuickCapacity(dep.capacityLimit !== null ? String(dep.capacityLimit) : "");
                                      }
                                    }
                                  }
                                }}
                                disabled={!editable || busy}
                              >
                                {availableDeparturesOnDate.map((dep) => (
                                  <option key={dep.time} value={dep.time}>
                                    {dep.time} — {translateUi(dep.statusLabel)} ({dep.capacityLimit !== null ? translateUi("{count} seats slot cap", { count: dep.capacityLimit }) : translateUi("Unlimited slot")})
                                  </option>
                                ))}
                                <option value="__CUSTOM__">+ {translateUi("Add custom tour time slot...")}</option>
                              </Select>
                            </label>
                          ) : null}
                          {(availableDeparturesOnDate.length === 0 || isCustomDepartureTime) && (
                            <label className="grid gap-1 text-xs font-medium">
                              <div className="flex items-center justify-between">
                                <span>
                                  {availableDeparturesOnDate.length === 0 ? (
                                    <T source="Tour Time Slot" />
                                  ) : (
                                    <T source="Custom tour time slot" />
                                  )}
                                </span>
                                {availableDeparturesOnDate.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setIsCustomDepartureTime(false);
                                      if (availableDeparturesOnDate[0]) {
                                        setQuickTime(availableDeparturesOnDate[0].time);
                                      }
                                    }}
                                    className="text-[11px] text-[#8a6d1f] hover:underline dark:text-[#d4af37]"
                                  >
                                    <T source="Back to scheduled tour time slots" />
                                  </button>
                                )}
                              </div>
                              <Input
                                type="time"
                                value={quickTime}
                                onChange={(event) => setQuickTime(event.target.value)}
                                disabled={!editable || busy}
                              />
                              <span className="text-[11px] font-normal text-muted-foreground">
                                {availableDeparturesOnDate.length === 0 ? (
                                  <T source="No regular tour time slots scheduled on this date. Enter the tour time slot." />
                                ) : (
                                  <T source="Enter the custom tour time slot to schedule on this date." />
                                )}
                              </span>
                            </label>
                          )}
                        </div>
                      ) : quickNeedsDeparture ? (
                        <label className="grid gap-1 text-xs font-medium sm:col-span-2">
                          <T source={"Extra tour time slot"} />
                          <Input
                            type="time"
                            value={quickTime}
                            onChange={(event) => setQuickTime(event.target.value)}
                            disabled={!editable || busy}
                          />
                          <span className="text-[11px] font-normal text-muted-foreground">
                            <T source={"An extra scheduled day needs at least one tour time slot."} />
                          </span>
                        </label>
                      ) : null}
                    </div>
                    <label className="grid gap-1 text-xs font-medium">
                      <span className="flex items-center justify-between">
                        <T source={"Availability change reason"} />
                        {isLive ? (
                          <span className="text-[11px] font-normal text-muted-foreground">
                            <T source="(Auto-filled if empty · min 5 chars)" />
                          </span>
                        ) : (
                          <span className="text-[11px] font-normal text-muted-foreground">
                            <T source="(Optional note for audit log)" />
                          </span>
                        )}
                      </span>
                      <Input
                        value={changeReason}
                        onChange={(event) => setChangeReason(event.target.value)}
                        maxLength={500}
                        placeholder={
                          isLive
                            ? translateUi("e.g. Added extra tour time slot or adjusted seat limit")
                            : translateUi("Optional note for audit log")
                        }
                        disabled={!editable || busy}
                      />
                    </label>
                    {error && (
                      <p role="alert" className="rounded-xl border border-destructive/50 bg-destructive/10 p-2.5 text-xs text-destructive">
                        {translateUi(String(error ?? ""))}
                      </p>
                    )}
                  </DialogBody>
                  <DialogFooter className="border-t border-[#e5e0d2] dark:border-[#1e293b] pt-3">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setManageDateDialogOpen(false)}
                      className="rounded-xl border-[#e5e0d2] dark:border-[#1e293b] font-semibold text-xs h-9"
                    >
                      <T source="Cancel" />
                    </Button>
                    <Button permission="tours.availability"
                      type="button"
                      disabled={
                        !editable ||
                        busy ||
                        !quickDate ||
                        (quickCapacity !== "" &&
                          (!Number.isInteger(Number(quickCapacity)) ||
                            Number(quickCapacity) < 1 ||
                            Number(quickCapacity) > 1000000)) ||
                        ((quickScope === "DEPARTURE" || quickNeedsDeparture) && !quickTime)
                      }
                      onClick={() => void applyDateChange()}
                      className="fp-primary-action font-bold text-xs rounded-xl hover:bg-[#c29d2b] h-9 px-4 gap-1.5"
                    >
                      {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />}
                      <T source={"Apply date change"} />
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </DialogRoot>

              {/* Monthly Interactive Calendar */}
              <ProductScheduleCalendar
                config={config}
                stops={stopSellHistory}
                platformStops={emptyPlatformStops}
                selectedDate={quickDate}
                onSelect={(date) => openManageDate(date)}
              />

              {/* Move Departure Tool */}
              <ProductDepartureMove
                productId={productId}
                selectedDate={quickDate}
                onChanged={() => {
                  setPreview(null);
                  setCancelPreflight(null);
                }}
              />
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 3: OPERATIONAL CONTROLS (ADVANCED)                          */}
          {/* ============================================================== */}
          {viewTab === "operations" && (
            String(product.status) !== "PUBLISHED" ? (
              <div className="rounded-2xl border border-dashed border-[#d4af37]/40 bg-[#fdfbf7] dark:bg-[#0b1329]/50 p-6 sm:p-8 text-center space-y-3 shadow-xs">
                <div className="size-12 rounded-2xl bg-[#f5efe6] dark:bg-[#1e293b] text-[#8a6d1f] dark:text-[#d4af37] grid place-items-center mx-auto shadow-2xs">
                  <Lock className="size-6" />
                </div>
                <div className="space-y-1 max-w-md mx-auto">
                  <h4 className="font-bold text-sm sm:text-base text-foreground">
                    <T source="Operational controls are locked" />
                  </h4>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    <T source="Emergency suspensions, tour time slot cancellations with passenger credits, and date stop-sells only apply to live, published tours with active reservations. Publish this tour to enable operational controls." />
                  </p>
                </div>
                <div className="pt-2">
                  <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-white dark:bg-[#152347] border border-[#e5e0d2] dark:border-[#2a3c6b] text-[11px] font-semibold text-muted-foreground shadow-2xs">
                    <span className="size-1.5 rounded-full bg-[#d4af37]" />
                    <T source="Current Status: {status}" values={{ status: localizedCode(product.status, translateUi) }} />
                  </span>
                </div>
              </div>
            ) : (
            <div className="space-y-4 sm:space-y-5">
              {hasSavedConfig ? (
                <div className="rounded-2xl border border-[#e5e0d2] dark:border-[#1e293b] bg-white dark:bg-[#0e172e] p-4 sm:p-5 shadow-xs space-y-3.5">
                  <div className="flex items-center gap-2.5 border-b border-[#e5e0d2] dark:border-[#1e293b] pb-3">
                    <div className="size-8 rounded-xl bg-[#f5efe6] dark:bg-[#1e293b] text-[#8a6d1f] dark:text-[#d4af37] flex items-center justify-center shrink-0">
                      <ShieldAlert className="size-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-foreground"><T source={"Temporary suspension"} /></h3>
                      <p className="text-xs text-muted-foreground">
                        <T source={"Pause or resume service with a recorded reason, including while the product is published."} />
                      </p>
                    </div>
                  </div>
                  <div className="space-y-3">
                    <p className="text-xs sm:text-sm font-medium">
                      <T source={"Current state:"} />{" "}
                      <span className={config.policy.isSuspended ? "text-destructive font-semibold" : "text-emerald-600 dark:text-emerald-400 font-semibold"}>
                        {config.policy.isSuspended ? <T source={"Suspended"} /> : <T source={"Operating"} />}
                      </span>
                    </p>
                    <div className="flex flex-wrap items-end gap-2">
                      <label className="grid min-w-52 flex-1 gap-1 text-xs font-medium">
                        <T source={"Reason"} />
                        <Input
                          value={suspensionReason}
                          onChange={(event) => setSuspensionReason(event.target.value)}
                          minLength={5}
                          maxLength={500}
                          disabled={busy}
                          placeholder={translateUi("Explain reason for suspension or resumption")}
                        />
                      </label>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busy || suspensionReason.trim().length < 5}
                        onClick={changeSuspension}
                        className="text-xs h-9 rounded-xl border-[#e5e0d2] dark:border-[#1e293b] font-semibold"
                      >
                        {config.policy.isSuspended ? <T source={"Resume service"} /> : <T source={"Suspend service"} />}
                      </Button>
                    </div>
                    {suspensionHistory.length ? (
                      <div className="border-t border-[#e5e0d2] dark:border-[#1e293b] pt-2.5 text-[11px] text-muted-foreground">
                        <p className="mb-1 font-semibold text-foreground"><T source={"Recent suspension changes"} /></p>
                        {suspensionHistory.slice(0, 5).map((event) => (
                          <p key={event.id}>
                            {uiDateTimeFormat(currentUiLocale(), { dateStyle: "medium", timeStyle: "short" }).format(new Date(event.createdAt))}: {event.isSuspended ? <T source={"Suspended"} /> : <T source={"Resumed"} />} — {event.reason}
                          </p>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>
              ) : null}

              {hasSavedConfig ? (
                <div className="rounded-2xl border border-[#e5e0d2] dark:border-[#1e293b] bg-white dark:bg-[#0e172e] p-4 sm:p-5 shadow-xs space-y-3.5">
                  <div className="flex items-center gap-2.5 border-b border-[#e5e0d2] dark:border-[#1e293b] pb-3">
                    <div className="size-8 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
                      <Ban className="size-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-foreground"><T source={"Date and tour time slot stop-sell"} /></h3>
                      <p className="text-xs text-muted-foreground">
                        <T source={"Stop sales for an entire service date or one scheduled tour time slot. Every activation and clearance records the administrator, time, and reason, including for published products."} />
                      </p>
                    </div>
                  </div>
                  <div className="space-y-3.5">
                    <div className="grid gap-3 md:grid-cols-3">
                      <label className="grid gap-1 text-xs font-medium">
                        <T source={"Service date"} />
                        <Input
                          type="date"
                          value={stopSellDate}
                          onChange={(event) => setStopSellDate(event.target.value)}
                          disabled={busy}
                        />
                      </label>
                      {config.policy.serviceMode === "SCHEDULED" ? (
                        <label className="grid gap-1 text-xs font-medium">
                          <T source={"Tour time slot (blank for entire day)"} />
                          <Input
                            type="time"
                            value={stopSellTime}
                            onChange={(event) => setStopSellTime(event.target.value)}
                            disabled={busy}
                          />
                        </label>
                      ) : null}
                      <label className="grid gap-1 text-xs font-medium">
                        <T source={"Reason (optional)"} />
                        <Input
                          value={stopSellReason}
                          onChange={(event) => setStopSellReason(event.target.value)}
                          placeholder={translateUi("Optional note")}
                          maxLength={500}
                          disabled={busy}
                        />
                      </label>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <p className="text-xs">
                        <T source={"Selected scope:"} />{" "}
                        <strong className={activeStopSell ? "text-destructive" : "text-foreground"}>
                          {activeStopSell ? <T source={"Stop-sell active"} /> : <T source={"Sales allowed by stop-sell control"} />}
                        </strong>
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busy || !stopSellDate}
                        onClick={() => void changeStopSell()}
                        className="text-xs h-9 rounded-xl border-[#e5e0d2] dark:border-[#1e293b] font-semibold"
                      >
                        {activeStopSell ? <T source={"Clear stop-sell"} /> : <T source={"Activate stop-sell"} />}
                      </Button>
                    </div>
                  </div>
                </div>
              ) : null}

              {hasSavedConfig ? (
                <div className="rounded-2xl border border-red-200 dark:border-red-950/60 bg-red-50/15 dark:bg-red-950/10 p-4 sm:p-5 shadow-xs space-y-3.5">
                  <div className="flex items-center gap-2.5 border-b border-red-200/60 dark:border-red-900/40 pb-3">
                    <div className="size-8 rounded-xl bg-red-100 dark:bg-red-900/40 text-destructive flex items-center justify-center shrink-0">
                      <AlertTriangle className="size-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-destructive">
                        <T source={"Cancel tour time slot (Operational)"} />
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        <T source={"Cancel a tour time slot that will not operate. Affected confirmed bookings are cancelled with fee = 0, FP collections are credited to the partner, and partners are notified."} />
                      </p>
                    </div>
                  </div>
                  <div className="space-y-3.5">
                    <div className="grid gap-3 md:grid-cols-3">
                      <label className="grid gap-1 text-xs font-medium">
                        <T source={"Service date"} />
                        <Input
                          type="date"
                          value={cancelDate}
                          onChange={(event) => { setCancelDate(event.target.value); setCancelPreflight(null); }}
                          disabled={cancelLoading}
                        />
                      </label>
                      {config.policy.serviceMode === "SCHEDULED" ? (
                        <label className="grid gap-1 text-xs font-medium">
                          <T source={"Tour time slot (blank for entire day)"} />
                          <Input
                            type="time"
                            value={cancelTime}
                            onChange={(event) => { setCancelTime(event.target.value); setCancelPreflight(null); }}
                            disabled={cancelLoading}
                          />
                        </label>
                      ) : null}
                      <div className="flex items-end">
                        <Button
                          type="button"
                          variant="outline"
                          disabled={cancelLoading || !cancelDate}
                          onClick={() => void runCancelPreflight()}
                          className="w-full text-xs h-9 rounded-xl border-[#e5e0d2] dark:border-[#1e293b] font-semibold"
                        >
                          <T source={"Preflight check"} />
                        </Button>
                      </div>
                    </div>

                    {cancelPreflight ? (
                      <div className="space-y-3 rounded-xl border border-destructive/20 bg-destructive/5 p-4 text-xs">
                        <div className="grid gap-2 sm:grid-cols-3 font-semibold">
                          <div><T source={"Total bookings:"} /> {cancelPreflight.totalBookingsCount} ({cancelPreflight.confirmedBookingsCount} <T source={"confirmed"} />)</div>
                          <div><T source={"Total passengers:"} /> {cancelPreflight.affectedPassengersCount}</div>
                          <div><T source={"Partner cancellation fee:"} /> {cancelPreflight.financialExposure.partnerCancellationFee} {cancelPreflight.financialExposure.currencyCode}</div>
                        </div>
                        <div className="pt-2">
                          <label className="grid gap-1 text-xs font-medium">
                            <T source={"Cancellation reason (required)"} />
                            <Input
                              value={cancelReason}
                              onChange={(event) => setCancelReason(event.target.value)}
                              minLength={5}
                              maxLength={500}
                              placeholder={translateUi("Explain why this tour time slot is being cancelled")}
                            />
                          </label>
                        </div>
                        <Button permission="tours.availability"
                          type="button"
                          variant="destructive"
                          disabled={cancelLoading || !cancelPreflight.canCancel || cancelReason.trim().length < 5}
                          onClick={() => void executeCancelDeparture()}
                          className="w-full sm:w-auto font-bold rounded-xl"
                        >
                          <T source={"Confirm cancel tour time slot"} />
                        </Button>
                      </div>
                    ) : null}
                  </div>
                </div>
              ) : null}

              {/* Availability Preview Tester */}
              <div className="rounded-2xl border border-[#e5e0d2] dark:border-[#1e293b] bg-white dark:bg-[#0e172e] p-4 sm:p-5 shadow-xs space-y-3.5">
                <div className="flex items-center gap-2.5 border-b border-[#e5e0d2] dark:border-[#1e293b] pb-3">
                  <div className="size-8 rounded-xl bg-[#f5efe6] dark:bg-[#1e293b] text-[#8a6d1f] dark:text-[#d4af37] flex items-center justify-center shrink-0">
                    <CalendarCheck className="size-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-foreground"><T source={"Availability preview"} /></h3>
                    <p className="text-xs text-muted-foreground"><T source={"Check the saved schedule and remaining places for a date. Live inventory is available for published tours."} /></p>
                  </div>
                </div>
                <div className="space-y-3">
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="space-y-1 text-xs font-medium">
                      <T source={"Service date"} />
                      <Input type="date" value={previewDate} onChange={(event) => setPreviewDate(event.target.value)} />
                    </label>
                    <Button type="button" variant="outline" disabled={!previewDate} onClick={previewWindow} className="text-xs h-9 rounded-xl border-[#e5e0d2] dark:border-[#1e293b] font-semibold">
                      <T source={"Check date"} />
                    </Button>
                  </div>
                  {preview ? (
                    <div className="space-y-2 pt-1 text-xs">
                      <div className="rounded-xl border border-[#e5e0d2] dark:border-[#1e293b] bg-[#fcfbf9] dark:bg-[#0b1329]/60 p-2.5 space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-foreground">
                            <T source="Global capacity pool:" />{" "}
                            <span className="text-[#8a6d1f] dark:text-[#d4af37] font-bold">
                              <T source="Unlimited" />
                            </span>
                          </span>
                          <span className="text-[11px] font-semibold">
                            {preview.capacityState
                              ? localizedCode(preview.capacityState, translateUi)
                              : preview.state === "CLOSED"
                                ? translateUi("Closed")
                                : preview.state === "ON_REQUEST"
                                  ? translateUi("On request")
                                  : translateUi("Schedule open")}
                          </span>
                        </div>
                        <p className="text-[10.5px] text-muted-foreground leading-tight">
                          <T source="Precedence: Departure slot caps override the global capacity pool for specific times." />
                        </p>
                      </div>

                      {preview.departures.length > 0 ? (
                        <div className="space-y-1.5">
                          <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                            <T source="Departure Time Slots:" />
                          </p>
                          {preview.departures.map((departure) => {
                            const isSoldOut = departure.capacityState === "FULL" || departure.remaining === 0;
                            const hasCap = departure.capacityLimit !== null && departure.capacityLimit !== undefined;
                            return (
                              <div
                                key={departure.localTime}
                                className={cn(
                                  "flex items-center justify-between rounded-lg border px-2.5 py-1.5",
                                  isSoldOut
                                    ? "border-destructive/30 bg-destructive/5 text-destructive"
                                    : "border-border/50 bg-background text-foreground"
                                )}
                              >
                                <div className="flex items-center gap-2">
                                  <span className="font-mono font-bold">{departure.localTime}</span>
                                  <span className="text-[11px] text-muted-foreground">
                                    {hasCap ? (
                                      <T source="Cap: {limit} seats" values={{ limit: departure.capacityLimit }} />
                                    ) : (
                                      <T source="Unlimited slot" />
                                    )}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2">
                                  {departure.remaining !== undefined && departure.remaining !== null ? (
                                    <span
                                      className={cn(
                                        "text-[11px] font-semibold",
                                        isSoldOut ? "text-destructive font-bold" : "text-emerald-600 dark:text-emerald-400"
                                      )}
                                    >
                                      {isSoldOut ? (
                                        <T source="Sold out (0 remaining)" />
                                      ) : (
                                        <T source="{count} seats left" values={{ count: departure.remaining }} />
                                      )}
                                    </span>
                                  ) : null}
                                  <span className="rounded px-1.5 py-0.5 text-[10px] font-semibold bg-muted/60">
                                    {localizedCode(departure.capacityState ?? departure.state, translateUi)}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
            )
          )}
        </>
      ) : (
        <TabLoadingSkeleton
          type="schedule"
          title={translateUi("Tour Time Slot schedule & operating calendar")}
          description={translateUi("Loading operating seasons, tour time slot hours, and capacity settings…")}
        />
      )}
    </div>
  );
}
