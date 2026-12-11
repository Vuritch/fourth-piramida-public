"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Clock,
  Compass,
  FileCheck,
  FileText,
  Languages,
  LoaderCircle,
  Minus,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { DialogRoot, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/access-button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { usePagedLookup } from "@/lib/use-paged-lookup";
import { requestErrorMessage, fetchApiResponse as fetch, readApiData } from "@/lib/api-fetch";
import { T, useT, useLocalization } from "@/components/localization-provider";
import { LocalizedCode } from "@/components/localized-code";
import { cn } from "@/lib/utils";
import { usePartnerBookingDates } from "@/lib/use-partner-booking-dates";
import { calendarRange } from "@/components/partner-date-calendar";

type Partner = {
  id: string;
  legalName: string;
  displayName: string | null;
  status?: string;
};

export type FixSection =
  | "basics"
  | "pricing"
  | "schedule"
  | "access"
  | "documents"
  | "ageRules"
  | "media"
  | "content"
  | "options"
  | "extras"
  | "guides"
  | "publish"
  | "cutoff"
  | "capacity"
  | "cancellation";

type SimulationReason = {
  category: string;
  passed: boolean;
  message: string;
  sectionShortcut?: FixSection;
};

type SimulationQuoteLine = {
  kind: string;
  code: string;
  label: string;
  quantity: number;
  amountUsd: string;
  totalUsd: string;
  baseAmountUsd: string;
  baseTotalUsd: string;
  source: string;
  unitSettlementAmount: string;
  totalSettlementAmount: string;
  pricingUnit: string | null;
  chargeUnit: string | null;
};

type SimulationResponse = {
  checkedAt: string;
  effectivePartnerCurrency: string;
  availableCurrencies: Array<{ code: string; displayName: string }>;
  optionGroups: Array<{
    id: string;
    code: string;
    label: string;
    isRequired: boolean;
    selectionMode: "SINGLE" | "MULTI";
    choices: Array<{
      id: string;
      code: string;
      label: string;
      isIncluded: boolean;
      extraPricingUnit: string | null;
      eligibleAdults: boolean;
      eligibleChildren: boolean;
      eligibleInfants: boolean;
    }>;
  }>;
  departures?: Array<{
    localTime: string;
    isAllowed: boolean;
    capacityLimit: number | null;
    remainingCapacity: number | null;
  }>;
  visibility: {
    productStatus: string;
    isCatalogVisible: boolean;
    isCategoryActive: boolean;
    isPartnerActive: boolean;
    categoryName: string;
    partnerName: string;
    partnerStatus: string;
    partnerGroupNames: string[];
  };
  eligibility: {
    status: "ALLOWED" | "AVAILABLE_ON_REQUEST" | "DENIED" | "INCOMPLETE_CHECK";
    isAllowed: boolean;
    isRehearsal: boolean;
    headline: string;
    reasons: SimulationReason[];
    matchingRules: Array<{
      id: string;
      effect: string;
      target: string;
      groupName: string | null;
      startDate: string | null;
      endDate: string | null;
      schedule?: {
        id: string;
        scheduleType: string;
        weekdays: number[];
        dates: string[];
        extraDates: string[];
        departures: string[];
      } | null;
    }>;
    partnerSchedules?: Array<{
      id: string;
      effect: string;
      scheduleType: string;
      weekdays: number[];
      dates: string[];
      extraDates: string[];
      departures: string[];
      startDate: string | null;
      endDate: string | null;
    }>;
    cutoff: {
      cutoffMinutes: number | null;
      deadlineUtc: string | null;
      deadlineLocal: string | null;
      timeZone: string;
      isPassed: boolean;
    };
    capacity: {
      requestedParty: number;
      availableUnits: number | null;
      isSufficient: boolean;
    };
  };
  rehearsal?: {
    isRehearsal: boolean;
    readyToPublish: boolean;
    blockers: Array<{ section: FixSection; message: string }>;
  };
  pricing: {
    isReferenceOnly: boolean;
    baseUsdAmount: string;
    addonUsdAmount: string;
    discountUsdAmount: string;
    finalUsdAmount: string;
    settlementCurrencyCode: string;
    settlementAmount: string;
    fx: {
      rateVersionId: string | null;
      unitsPerUsd: string;
      effectiveFrom: string | null;
    };
    promotion: { id: string; code: string; discountUsdAmount: string } | null;
    lines: SimulationQuoteLine[];
    error?: string;
  } | null;
  guides: {
    configuredLanguages: string[];
    assignedGuideName: string | null;
    isOptionalGuide: boolean;
    schedules: Array<{
      languageCode: string;
      guideUserId: string | null;
      guideName: string | null;
      dateRule: string;
      validFrom: string;
      validTo: string | null;
      label: string;
    }>;
    departureLanguages: string[];
  };
  documents: {
    requirements: Array<{
      id?: string;
      code?: string;
      title?: string;
      documentType?: string;
      isRequired?: boolean;
      applicableGuestAges?: string[];
      deadlineKind?: string;
      allowedExtensions?: string[];
      allowedMimeTypes?: string[];
      maxSizeBytes?: number;
    }>;
    enforcementNotice: string;
  };
  cancellation: {
    configuredRules: Array<{
      id?: string;
      hoursBeforeDeparture?: number;
      feePercentage?: number;
      label?: string;
      ruleType?: string;
      description?: string;
    }>;
    disclaimer: string;
  };
};

type Props = {
  productId: string;
  productName: string;
  productStatus: string;
  isOpen: boolean;
  onClose: () => void;
  onFix?: (section: FixSection) => void;
  initialPartnerId?: string;
};

function SimulationCalendar({
  month,
  onMonthChange,
  allowed,
  reason,
  loading,
  selectedDate,
  onSelectDate,
}: {
  month: string;
  onMonthChange: (month: string) => void;
  allowed: (date: string) => boolean;
  reason: (date: string) => string;
  loading: boolean;
  selectedDate: string;
  onSelectDate: (date: string) => void;
}) {
  const translateUi = useT();
  const { locale } = useLocalization();
  const { serviceFrom } = calendarRange(month);
  const monthDate = useMemo(() => new Date(month + "-01T12:00:00Z"), [month]);

  const moveMonth = (offset: number) => {
    const next = new Date(monthDate);
    next.setUTCMonth(next.getUTCMonth() + offset);
    onMonthChange(next.toISOString().slice(0, 7));
  };

  const jumpToToday = () => {
    const now = new Date();
    onMonthChange(now.toISOString().slice(0, 7));
    onSelectDate(now.toISOString().slice(0, 10));
  };

  const format = (date: Date, options: Intl.DateTimeFormatOptions) =>
    date.toLocaleDateString(locale === "und" ? "en" : locale, {
      ...options,
      timeZone: "UTC",
    });

  const weekHeaders = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

  return (
    <div className="rounded-xl border border-border/80 bg-background/70 p-3 space-y-2.5 shadow-2xs">
      {/* Month Navigation */}
      <div className="flex items-center justify-between gap-1">
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => moveMonth(-1)}
            className="size-7 p-0"
            aria-label={translateUi("Previous month")}
          >
            <ChevronLeft className="size-3.5" />
          </Button>
          <span className="text-xs font-bold text-foreground min-w-[110px] text-center">
            {format(monthDate, { month: "long", year: "numeric" })}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => moveMonth(1)}
            className="size-7 p-0"
            aria-label={translateUi("Next month")}
          >
            <ChevronRight className="size-3.5" />
          </Button>
        </div>

        <button
          type="button"
          onClick={jumpToToday}
          className="text-[11px] font-semibold text-primary hover:underline px-2 py-0.5 rounded cursor-pointer"
        >
          <T source="Today" />
        </button>
      </div>

      {/* Weekday Column Headers */}
      <div className="grid grid-cols-7 gap-1 text-center">
        {weekHeaders.map((h) => (
          <span key={h} className="text-[10px] font-bold text-muted-foreground uppercase">
            <T source={h} />
          </span>
        ))}
      </div>

      {/* Days Grid - All dates are clickable to test allowed vs blocked simulation */}
      <div className="grid grid-cols-7 gap-1" aria-busy={loading}>
        {Array.from({ length: 42 }, (_, i) => {
          const stamp = new Date(serviceFrom + "T12:00:00Z");
          stamp.setUTCDate(stamp.getUTCDate() + i);
          const dateStr = stamp.toISOString().slice(0, 10);
          const isCurrentMonth = dateStr.slice(0, 7) === month;
          const isSelected = dateStr === selectedDate;
          const isBookable = allowed(dateStr);
          const dayReason = reason(dateStr);
          const dayNum = stamp.getUTCDate();

          return (
            <button
              key={dateStr}
              type="button"
              onClick={() => {
                onSelectDate(dateStr);
                if (!isCurrentMonth) {
                  onMonthChange(dateStr.slice(0, 7));
                }
              }}
              title={
                !isCurrentMonth
                  ? translateUi("{value0} ({value1}) · {value2}", { value0: String(dateStr), value1: String(format(stamp, { month: "short", day: "numeric" })), value2: String(dayReason || (isBookable ? translateUi("Allowed date") : translateUi("Blocked"))) })
                  : dayReason || dateStr
              }
              aria-label={format(stamp, { dateStyle: "full" })}
              className={cn(
                "relative h-8 rounded-lg text-xs font-medium flex flex-col items-center justify-center transition cursor-pointer",
                // 1. Selected date (Primary highlight)
                isSelected &&
                  "fp-selected-control font-black ring-2 ring-primary/40 shadow-xs scale-105 z-10 opacity-100",
                // 2. Bookable in current month (Clean crisp emerald)
                !isSelected &&
                  isBookable &&
                  isCurrentMonth &&
                  "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 font-bold hover:bg-emerald-500/25 border border-emerald-500/40 shadow-2xs opacity-100",
                // 3. Bookable in adjacent month (Next/Prev month - fully legible, high contrast)
                !isSelected &&
                  isBookable &&
                  !isCurrentMonth &&
                  "bg-emerald-500/20 text-emerald-950 dark:text-emerald-50 font-bold hover:bg-emerald-500/30 border-2 border-emerald-500/60 shadow-xs opacity-100 ring-1 ring-emerald-500/30",
                // 4. Blocked in current month (Neutral styling, clickable to test diagnostics)
                !isSelected &&
                  !isBookable &&
                  isCurrentMonth &&
                  "hover:bg-muted text-muted-foreground/70",
                // 5. Blocked in adjacent month (Subtle neutral, clickable to test diagnostics)
                !isSelected &&
                  !isBookable &&
                  !isCurrentMonth &&
                  "opacity-35 hover:opacity-75 hover:bg-muted text-muted-foreground"
              )}
            >
              <span className="leading-none">{dayNum}</span>
              {isBookable && !isSelected && (
                <span
                  className={cn(
                    "size-1 rounded-full absolute bottom-1",
                    isCurrentMonth ? "bg-emerald-600 dark:bg-emerald-400" : "bg-emerald-700 dark:bg-emerald-300"
                  )}
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Legend */}
      <div className="flex items-center justify-between text-[10px] text-muted-foreground pt-1 border-t border-border/60">
        <span className="flex items-center gap-1.5 font-medium text-emerald-600 dark:text-emerald-400">
          <span className="size-2 rounded-full bg-emerald-500" />
          <T source="Allowed dates" />
        </span>
        <span className="flex items-center gap-1.5 text-muted-foreground opacity-70">
          <span className="size-2 rounded-full bg-muted-foreground/40" />
          <T source="Blocked (click to inspect)" />
        </span>
      </div>
    </div>
  );
}

export function PartnerPreviewModal({
  productId,
  productName,
  productStatus,
  isOpen,
  onClose,
  onFix,
  initialPartnerId,
}: Props) {
  const translateUi = useT();

  // Partner selection
  const [partnerSearch, setPartnerSearch] = useState("");
  const [selectedPartnerId, setSelectedPartnerId] = useState(initialPartnerId ?? "");
  const [selectedPartnerName, setSelectedPartnerName] = useState("");

  const partnersLookup = usePagedLookup<Partner>(
    "/api/platform/partners/lookup",
    partnerSearch,
    selectedPartnerId,
    isOpen
  );

  // Set default partner if none selected and lookup loaded
  useEffect(() => {
    if (!selectedPartnerId && partnersLookup.items.length > 0) {
      const first = partnersLookup.items[0];
      if (first) {
        setSelectedPartnerId(first.id);
        setSelectedPartnerName(first.displayName || first.legalName);
      }
    }
  }, [selectedPartnerId, partnersLookup.items]);

  // Sync selected partner name
  useEffect(() => {
    if (selectedPartnerId) {
      const found = partnersLookup.items.find((p) => p.id === selectedPartnerId);
      if (found) {
        setSelectedPartnerName(found.displayName || found.legalName);
      }
    }
  }, [selectedPartnerId, partnersLookup.items]);

  // Tomorrow's date formatted as YYYY-MM-DD
  const defaultDate = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.toISOString().slice(0, 10);
  }, []);

  // Form selections
  const [serviceDate, setServiceDate] = useState(defaultDate);
  const [departureTime, setDepartureTime] = useState("");
  const [guestLanguageCode, setGuestLanguageCode] = useState("");
  const [adultCount, setAdultCount] = useState(2);
  const [childCount, setChildCount] = useState(0);
  const [infantCount, setInfantCount] = useState(0);
  const [requestedCapacityUnits, setRequestedCapacityUnits] = useState(1);
  const isDraftOrUnpublished = productStatus === "DRAFT" || productStatus === "UNPUBLISHED";
  const [rehearsalMode, setRehearsalMode] = useState(isDraftOrUnpublished);
  const [selectedOptionChoiceIds, setSelectedOptionChoiceIds] = useState<string[]>([]);
  const [settlementCurrencyCode, setSettlementCurrencyCode] = useState("");
  const [promotionCode, setPromotionCode] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showAuditDetails, setShowAuditDetails] = useState(false);

  // Simulation API results
  const [simulationData, setSimulationData] = useState<SimulationResponse | null>(null);
  const [isFetching, setIsFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  // Partner booking dates for the interactive calendar
  const bookingDates = usePartnerBookingDates(
    "/api/platform/bookings",
    productId,
    selectedPartnerId,
    serviceDate,
    isOpen && Boolean(selectedPartnerId)
  );

  const handleSelectDate = (date: string) => {
    setServiceDate(date);
    if (date.slice(0, 7) !== bookingDates.month) {
      bookingDates.onMonthChange(date.slice(0, 7));
    }
  };

  // Auto-switch to the first upcoming allowed date if current date is blocked upon partner switch
  useEffect(() => {
    if (!bookingDates.loading && bookingDates.days && bookingDates.days.length > 0) {
      const todayStr = new Date().toISOString().slice(0, 10);
      const currentAllowed = bookingDates.allowed(serviceDate);
      if (!currentAllowed) {
        const nextAllowed =
          bookingDates.days.find((d) => d.bookable && d.date >= todayStr) ||
          bookingDates.days.find((d) => d.bookable);
        if (nextAllowed) {
          setServiceDate(nextAllowed.date);
          if (nextAllowed.date.slice(0, 7) !== bookingDates.month) {
            bookingDates.onMonthChange(nextAllowed.date.slice(0, 7));
          }
        }
      }
    }
  }, [bookingDates.days, bookingDates.loading, selectedPartnerId]);

  // Sync departure time when simulation data arrives or departures update
  useEffect(() => {
    if (simulationData?.departures && simulationData.departures.length > 0) {
      const currentAllowed = simulationData.departures.find((d) => d.localTime === departureTime && d.isAllowed);
      if (!currentAllowed) {
        const firstAllowed = simulationData.departures.find((d) => d.isAllowed);
        if (firstAllowed) {
          setDepartureTime(firstAllowed.localTime);
        } else if (!departureTime && simulationData.departures[0]) {
          setDepartureTime(simulationData.departures[0].localTime);
        }
      }
    }
  }, [simulationData?.departures, departureTime]);

  // Automatically expand audit details when booking is DENIED
  useEffect(() => {
    if (simulationData?.eligibility.status === "DENIED") {
      setShowAuditDetails(true);
    }
  }, [simulationData?.eligibility.status]);

  const reqSeq = useRef(0);

  // Fetch simulation
  useEffect(() => {
    if (!isOpen || !productId || !selectedPartnerId || !serviceDate) {
      return;
    }

    const currentSeq = ++reqSeq.current;
    const controller = new AbortController();

    const timer = setTimeout(async () => {
      setIsFetching(true);
      setFetchError(null);

      try {
        const payload = {
          partnerCompanyId: selectedPartnerId,
          serviceDate,
          departureLocalTime: departureTime || undefined,
          guestLanguageCode: guestLanguageCode || undefined,
          adultCount,
          childCount,
          infantCount,
          requestedCapacityUnits: requestedCapacityUnits > 1 ? requestedCapacityUnits : undefined,
          selectedOptionChoiceIds,
          settlementCurrencyCode: settlementCurrencyCode || undefined,
          promotionCode: promotionCode.trim() || undefined,
          rehearsalMode,
        };

        const res = await fetch(
          `/api/platform/catalog/products/${encodeURIComponent(productId)}/partner-simulation`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(payload),
            signal: controller.signal,
          }
        );

        if (!res.ok) {
          const errData = await readApiData<{ message?: string }>(res).catch(() => null);
          throw new Error(errData?.message || translateUi("Simulation request failed."));
        }

        const json = (await res.json()) as { data: SimulationResponse };

        if (reqSeq.current === currentSeq) {
          setSimulationData(json.data);

          // Default guest language if empty
          if (!guestLanguageCode && json.data.guides.configuredLanguages[0]) {
            setGuestLanguageCode(json.data.guides.configuredLanguages[0]);
          }

          // Default currency if empty
          if (!settlementCurrencyCode && json.data.effectivePartnerCurrency) {
            setSettlementCurrencyCode(json.data.effectivePartnerCurrency);
          }
        }
      } catch (err: unknown) {
        if (!controller.signal.aborted && reqSeq.current === currentSeq) {
          setFetchError(requestErrorMessage(err, translateUi("Simulation request failed.")));
        }
      } finally {
        if (reqSeq.current === currentSeq) {
          setIsFetching(false);
        }
      }
    }, 250); // 250ms debounce

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    isOpen,
    productId,
    selectedPartnerId,
    serviceDate,
    departureTime,
    guestLanguageCode,
    adultCount,
    childCount,
    infantCount,
    requestedCapacityUnits,
    selectedOptionChoiceIds,
    settlementCurrencyCode,
    promotionCode,
    rehearsalMode,
    refreshKey,
    translateUi,
  ]);

  // Handle option toggle
  const toggleChoice = (groupId: string, choiceId: string, mode: "SINGLE" | "MULTI") => {
    setSelectedOptionChoiceIds((prev) => {
      if (mode === "SINGLE") {
        const group = simulationData?.optionGroups.find((g) => g.id === groupId);
        const groupChoiceIds = new Set(group?.choices.map((c) => c.id) ?? []);
        const withoutGroup = prev.filter((id) => !groupChoiceIds.has(id));
        return [...withoutGroup, choiceId];
      } else {
        if (prev.includes(choiceId)) {
          return prev.filter((id) => id !== choiceId);
        } else {
          return [...prev, choiceId];
        }
      }
    });
  };

  const handleFix = (section?: FixSection) => {
    if (!section) return;
    onClose();
    onFix?.(section);
  };

  const statusBadge = (status: string) => {
    switch (status) {
      case "PUBLISHED":
        return <Badge variant="outline" className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"><LocalizedCode value={status} /></Badge>;
      case "DRAFT":
        return <Badge variant="outline" className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20"><LocalizedCode value={status} /></Badge>;
      case "UNPUBLISHED":
        return <Badge variant="outline" className="bg-neutral-500/10 text-neutral-600 dark:text-neutral-400 border-neutral-500/20"><LocalizedCode value={status} /></Badge>;
      case "ARCHIVED":
        return <Badge variant="outline" className="bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20"><LocalizedCode value={status} /></Badge>;
      default:
        return <Badge variant="outline"><LocalizedCode value={status} /></Badge>;
    }
  };

  const resolveReasonShortcut = (reason: SimulationReason): FixSection => {
    if (reason.category === "CUTOFF") return "cutoff";
    if (reason.category === "CAPACITY") return "capacity";
    if (reason.category === "ACCESS_RULE") return "access";
    return reason.sectionShortcut ?? "schedule";
  };

  // Find shortcut section for primary fix action when booking is blocked
  const primaryFailedSection = useMemo((): FixSection => {
    const firstFailedReason = simulationData?.eligibility.reasons.find((r) => !r.passed);
    if (!firstFailedReason) return "schedule";
    return resolveReasonShortcut(firstFailedReason);
  }, [simulationData?.eligibility.reasons]);

  const isSameCurrency = !simulationData?.pricing?.settlementCurrencyCode || simulationData.pricing.settlementCurrencyCode === "USD";

  return (
    <DialogRoot open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        showClose={false}
        overlayClassName="z-[70]"
        className="z-[70] w-[calc(100%-1rem)] sm:w-[calc(100%-2rem)] max-w-6xl h-[min(92vh,calc(100dvh-2rem))] flex flex-col p-0 overflow-hidden bg-background border border-border shadow-2xl rounded-2xl"
      >
        {/* Top Header */}
        <div className="sticky top-0 z-20 flex items-center justify-between border-b border-border bg-background/95 px-6 py-4 backdrop-blur-xs">
          <div className="space-y-1 min-w-0 pr-4">
            <div className="flex items-center gap-2 flex-wrap">
              <DialogTitle className="text-lg font-bold text-foreground">
                <T source="Preview as Partner" />
              </DialogTitle>
              {statusBadge(productStatus)}

              {/* Rehearsal Mode Toggle (Header Pill) */}
              {isDraftOrUnpublished && (
                <label className={cn(
                  "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold cursor-pointer border transition",
                  rehearsalMode
                    ? "bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/30"
                    : "bg-muted text-muted-foreground border-border hover:bg-muted/80"
                )}>
                  <input
                    type="checkbox"
                    checked={rehearsalMode}
                    onChange={(e) => setRehearsalMode(e.target.checked)}
                    className="sr-only"
                  />
                  <Sparkles className="size-3" />
                  <span><T source="Rehearsal Mode" /></span>
                  <span className="text-[10px] opacity-70">({rehearsalMode ? translateUi("On") : translateUi("Off")})</span>
                </label>
              )}
            </div>
            <DialogDescription className="text-xs text-muted-foreground truncate">
              <T source={productName} />
            </DialogDescription>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isFetching}
              onClick={() => setRefreshKey((k) => k + 1)}
              className="size-8 p-0 shrink-0"
              title={translateUi("Refresh simulation")}
            >
              <RefreshCw className={cn("size-3.5", isFetching && "animate-spin text-primary")} />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onClose}
              className="size-8 p-0 shrink-0 text-muted-foreground hover:text-foreground cursor-pointer"
              aria-label={translateUi("Close preview")}
            >
              <X className="size-4" />
            </Button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
          {fetchError && (
            <div className="rounded-xl border border-red-500/20 bg-red-500/10 p-4 flex items-start gap-3 text-red-700 dark:text-red-400">
              <AlertCircle className="size-5 shrink-0 mt-0.5" />
              <div className="space-y-1 text-xs">
                <p className="font-semibold"><T source="Simulation error" /></p>
                <p><T source={fetchError} /></p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* LEFT COLUMN: Booking Simulator Inputs (5 cols) */}
            <div className="lg:col-span-5 space-y-4">
              {/* 1. Partner Company Selection */}
              <div className="rounded-xl border border-border bg-card p-4 space-y-3 shadow-2xs">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Building2 className="size-3.5 text-primary" />
                  <span><T source="Partner Account" /></span>
                </h4>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-foreground flex items-center justify-between">
                    <span><T source="Select Partner Company" /></span>
                    {simulationData?.visibility.partnerStatus && (
                      <span className="text-[11px] text-muted-foreground">
                        <T source="Status:" /> <strong className="text-foreground"><LocalizedCode value={simulationData.visibility.partnerStatus} /></strong>
                      </span>
                    )}
                  </label>

                  <Select
                    value={selectedPartnerId}
                    onChange={(e) => setSelectedPartnerId(e.target.value)}
                    className="w-full text-xs font-medium"
                  >
                    {partnersLookup.items.length === 0 && (
                      <option value="">{partnersLookup.loading ? translateUi("Loading partners...") : translateUi("No partners found")}</option>
                    )}
                    {partnersLookup.items.map((partner) => (
                      <option key={partner.id} value={partner.id}>
                        {partner.displayName ? <T source={"{value0} ({value1})"} values={{ value0: (partner.displayName), value1: (partner.legalName) }} /> : partner.legalName}
                      </option>
                    ))}
                  </Select>

                  {simulationData?.visibility.partnerGroupNames && simulationData.visibility.partnerGroupNames.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      <span className="text-[11px] text-muted-foreground mr-1"><T source="Groups:" /></span>
                      {simulationData.visibility.partnerGroupNames.map((grp) => (
                        <Badge key={grp} variant="secondary" className="text-[10px] px-1.5 py-0">
                          <T source={grp} />
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* 2. Interactive Calendar & Departure Time Selection */}
              <div className="rounded-xl border border-border bg-card p-4 space-y-3.5 shadow-2xs">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <Calendar className="size-3.5 text-primary" />
                    <span><T source="Date & Tour Time Slot" /></span>
                  </h4>
                  <span className="text-xs font-bold text-primary">{serviceDate}</span>
                </div>

                {/* Calendar */}
                <div className="space-y-2">
                  <SimulationCalendar
                    month={bookingDates.month}
                    onMonthChange={bookingDates.onMonthChange}
                    allowed={bookingDates.allowed}
                    reason={bookingDates.reason}
                    loading={bookingDates.loading}
                    selectedDate={serviceDate}
                    onSelectDate={handleSelectDate}
                  />
                </div>

                {/* Blocked Date Alert Notice (Immediate feedback on selection) */}
                {simulationData?.eligibility.status === "DENIED" && (
                  <div className="p-2.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-950 dark:text-rose-100 text-xs flex items-start gap-2">
                    <AlertTriangle className="size-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                    <div className="space-y-0.5 flex-1 min-w-0">
                      <p className="font-bold text-rose-700 dark:text-rose-300">
                        <T source="Selected date is blocked for this partner" />
                      </p>
                      <p className="text-[11px] opacity-90 leading-snug">
                        <T source={simulationData.eligibility.headline} />
                      </p>
                    </div>
                  </div>
                )}

                {/* Departure Time Selectable Pills */}
                <div className="space-y-1.5 pt-2 border-t border-border/60">
                  <label className="text-xs font-semibold text-foreground flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Clock className="size-3.5 text-primary" />
                      <span><T source="Tour Time Slot" /></span>
                    </span>
                    {simulationData?.departures && simulationData.departures.length > 0 && (
                      <span className="text-[10px] text-muted-foreground font-normal">
                        <T source="{count} configured" values={{ count: simulationData.departures.length }} />
                      </span>
                    )}
                  </label>

                  {simulationData?.departures && simulationData.departures.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {simulationData.departures.map((dep) => {
                        const isSelected = departureTime === dep.localTime;
                        return (
                          <button
                            key={dep.localTime}
                            type="button"
                            onClick={() => setDepartureTime(dep.localTime)}
                            className={cn(
                              "px-2.5 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-2 transition cursor-pointer",
                              isSelected
                                ? "fp-selected-control border-primary shadow-xs"
                                : dep.isAllowed
                                ? "border-border bg-background hover:bg-muted/60 text-foreground"
                                : "border-border/60 bg-muted/20 text-muted-foreground opacity-60 hover:opacity-100"
                            )}
                          >
                            <span>{dep.localTime}</span>
                            {dep.isAllowed ? (
                              <span className={cn(
                                "text-[10px] px-1.5 py-0.5 rounded font-medium",
                                isSelected ? "bg-primary-foreground/20 text-primary-foreground" : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                              )}>
                                <T source="Allowed" />
                              </span>
                            ) : (
                              <span className={cn(
                                "text-[10px] px-1.5 py-0.5 rounded font-medium",
                                isSelected ? "bg-rose-500/80 text-white" : "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                              )}>
                                <T source="Blocked" />
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <Input
                      type="time"
                      value={departureTime}
                      placeholder={translateUi("09:00")}
                      onChange={(e) => setDepartureTime(e.target.value)}
                      className="text-xs h-8 max-w-[140px]"
                    />
                  )}
                </div>
              </div>

              {/* 3. Travelers & Options */}
              <div className="rounded-xl border border-border bg-card p-4 space-y-4 shadow-2xs">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <Users className="size-3.5 text-primary" />
                    <span><T source="Travelers & Services" /></span>
                  </h4>
                  {simulationData?.optionGroups && simulationData.optionGroups.length > 0 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => handleFix("options")}
                      className="text-[11px] h-6 px-1.5 text-primary hover:text-primary font-medium"
                    >
                      <T source="Edit options" />
                    </Button>
                  )}
                </div>

                {/* Traveler Steppers */}
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="p-2.5 rounded-lg border border-border/80 bg-background flex flex-col items-center">
                    <span className="text-xs font-medium text-muted-foreground"><T source="Adults" /></span>
                    <div className="flex items-center gap-2 mt-1.5">
                      <button
                        type="button"
                        disabled={adultCount <= 0}
                        onClick={() => setAdultCount((c) => Math.max(0, c - 1))}
                        className="size-6 inline-flex items-center justify-center rounded border border-border hover:bg-muted text-muted-foreground disabled:opacity-40 cursor-pointer"
                      >
                        <Minus className="size-3" />
                      </button>
                      <span className="text-sm font-semibold w-5 text-center">{adultCount}</span>
                      <button
                        type="button"
                        onClick={() => setAdultCount((c) => c + 1)}
                        className="size-6 inline-flex items-center justify-center rounded border border-border hover:bg-muted text-muted-foreground cursor-pointer"
                      >
                        <Plus className="size-3" />
                      </button>
                    </div>
                  </div>

                  <div className="p-2.5 rounded-lg border border-border/80 bg-background flex flex-col items-center">
                    <span className="text-xs font-medium text-muted-foreground"><T source="Children" /></span>
                    <div className="flex items-center gap-2 mt-1.5">
                      <button
                        type="button"
                        disabled={childCount <= 0}
                        onClick={() => setChildCount((c) => Math.max(0, c - 1))}
                        className="size-6 inline-flex items-center justify-center rounded border border-border hover:bg-muted text-muted-foreground disabled:opacity-40 cursor-pointer"
                      >
                        <Minus className="size-3" />
                      </button>
                      <span className="text-sm font-semibold w-5 text-center">{childCount}</span>
                      <button
                        type="button"
                        onClick={() => setChildCount((c) => c + 1)}
                        className="size-6 inline-flex items-center justify-center rounded border border-border hover:bg-muted text-muted-foreground cursor-pointer"
                      >
                        <Plus className="size-3" />
                      </button>
                    </div>
                  </div>

                  <div className="p-2.5 rounded-lg border border-border/80 bg-background flex flex-col items-center">
                    <span className="text-xs font-medium text-muted-foreground"><T source="Infants" /></span>
                    <div className="flex items-center gap-2 mt-1.5">
                      <button
                        type="button"
                        disabled={infantCount <= 0}
                        onClick={() => setInfantCount((c) => Math.max(0, c - 1))}
                        className="size-6 inline-flex items-center justify-center rounded border border-border hover:bg-muted text-muted-foreground disabled:opacity-40 cursor-pointer"
                      >
                        <Minus className="size-3" />
                      </button>
                      <span className="text-sm font-semibold w-5 text-center">{infantCount}</span>
                      <button
                        type="button"
                        onClick={() => setInfantCount((c) => c + 1)}
                        className="size-6 inline-flex items-center justify-center rounded border border-border hover:bg-muted text-muted-foreground cursor-pointer"
                      >
                        <Plus className="size-3" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Guest Language */}
                {simulationData?.guides.configuredLanguages && simulationData.guides.configuredLanguages.length > 0 && (
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-foreground">
                      <T source="Guest Language" />
                    </label>
                    <Select
                      value={guestLanguageCode}
                      onChange={(e) => setGuestLanguageCode(e.target.value)}
                      className="text-xs uppercase"
                    >
                      <option value="">{translateUi("Default")}</option>
                      {simulationData.guides.configuredLanguages.map((code) => (
                        <option key={code} value={code}>
                          {code.toUpperCase()}
                        </option>
                      ))}
                    </Select>
                  </div>
                )}

                {/* Option Groups */}
                {simulationData?.optionGroups && simulationData.optionGroups.length > 0 && (
                  <div className="space-y-3 pt-2 border-t border-border/60">
                    <h5 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                      <Compass className="size-3.5 text-primary" />
                      <span><T source="Options & Add-on Services" /></span>
                    </h5>

                    <div className="space-y-3">
                      {simulationData.optionGroups.map((group) => (
                        <div key={group.id} className="p-3 rounded-lg border border-border/80 bg-background space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-foreground"><T source={group.label} /></span>
                            {group.isRequired && (
                              <Badge variant="outline" className="text-[10px] bg-red-500/10 text-red-600 border-red-500/20">
                                <T source="Required" />
                              </Badge>
                            )}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                            {group.choices.map((choice) => {
                              const isSelected = selectedOptionChoiceIds.includes(choice.id);
                              return (
                                <button
                                  key={choice.id}
                                  type="button"
                                  onClick={() => toggleChoice(group.id, choice.id, group.selectionMode)}
                                  className={cn(
                                    "flex items-center justify-between p-2 rounded border text-xs text-start transition-colors cursor-pointer",
                                    isSelected
                                      ? "border-primary bg-primary/5 font-semibold text-primary"
                                      : "border-border hover:bg-muted/50 text-foreground"
                                  )}
                                >
                                  <span><T source={choice.label} /></span>
                                  {isSelected && <CheckCircle2 className="size-3.5 text-primary shrink-0" />}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Advanced Settings: Currency & Promotion */}
                <div className="pt-2 border-t border-border/60">
                  <button
                    type="button"
                    onClick={() => setShowAdvanced((v) => !v)}
                    className="text-xs font-medium text-muted-foreground hover:text-foreground flex items-center gap-1.5 cursor-pointer"
                  >
                    <ChevronRight className={cn("size-3.5 transition-transform", showAdvanced && "rotate-90")} />
                    <span><T source="Advanced: Currency & Promo Code" /></span>
                  </button>

                  {showAdvanced && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3">
                      <div className="space-y-1">
                        <label className="text-xs font-medium text-foreground">
                          <T source="Settlement Currency" />
                        </label>
                        <Select
                          value={settlementCurrencyCode}
                          onChange={(e) => setSettlementCurrencyCode(e.target.value)}
                          className="text-xs font-medium"
                        >
                          {simulationData?.availableCurrencies.map((curr) => (
                            <option key={curr.code} value={curr.code}>
                              {curr.code} — {translateUi(curr.displayName)}
                            </option>
                          ))}
                        </Select>
                      </div>

                      <div className="space-y-1">
                        <label className="text-xs font-medium text-foreground">
                          <T source="Promotion Code" />
                        </label>
                        <Input
                          type="text"
                          value={promotionCode}
                          placeholder={translateUi("Optional code")}
                          onChange={(e) => setPromotionCode(e.target.value)}
                          className="text-xs uppercase"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* RIGHT COLUMN: Live Partner Quote & Operational Specs (7 cols) */}
            <div className="lg:col-span-7 space-y-4">
              {/* 1. Live Booking Status Hero Banner */}
              {simulationData ? (
                <div
                  className={cn(
                    "rounded-xl border p-4 space-y-3 shadow-2xs transition",
                    simulationData.eligibility.status === "ALLOWED"
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-950 dark:text-emerald-100"
                      : simulationData.eligibility.status === "AVAILABLE_ON_REQUEST"
                      ? "border-amber-500/30 bg-amber-500/10 text-amber-950 dark:text-amber-100"
                      : "border-rose-500/30 bg-rose-500/10 text-rose-950 dark:text-rose-100"
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      {simulationData.eligibility.status === "ALLOWED" ? (
                        <CheckCircle2 className="size-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      ) : simulationData.eligibility.status === "AVAILABLE_ON_REQUEST" ? (
                        <Clock className="size-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="size-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <h3 className="text-sm font-bold">
                          {simulationData.eligibility.status === "ALLOWED" && <T source="Allowed — Partner Can Book" />}
                          {simulationData.eligibility.status === "AVAILABLE_ON_REQUEST" && <T source="Available on Request" />}
                          {simulationData.eligibility.status === "DENIED" && <T source="Denied — Booking Blocked" />}
                          {simulationData.eligibility.status === "INCOMPLETE_CHECK" && <T source="Incomplete Check" />}
                        </h3>
                        <p className="text-xs opacity-90 leading-relaxed mt-0.5">
                          <T source={simulationData.eligibility.headline} />
                        </p>
                      </div>
                    </div>

                    {/* Contextual Fix Shortcut Button */}
                    {simulationData.eligibility.status === "DENIED" && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleFix(primaryFailedSection)}
                        className="shrink-0 text-xs font-semibold h-7 px-3 bg-background border-rose-500/30 text-rose-700 dark:text-rose-300 hover:bg-rose-500/10 shadow-2xs"
                      >
                        <T source="Fix in Tour Editor" />
                      </Button>
                    )}
                  </div>

                  {/* Rehearsal Assessment Blockers (if any) */}
                  {simulationData.rehearsal && simulationData.rehearsal.blockers.length > 0 && (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 space-y-2 text-xs">
                      <div className="flex items-center gap-1.5 font-bold text-amber-900 dark:text-amber-200">
                        <AlertTriangle className="size-4 shrink-0 text-amber-600" />
                        <span><T source="Publication Blockers ({count})" values={{ count: simulationData.rehearsal.blockers.length }} /></span>
                      </div>
                      <div className="space-y-1.5">
                        {simulationData.rehearsal.blockers.map((b, idx) => (
                          <div key={idx} className="flex items-center justify-between gap-2 p-2 rounded bg-background border border-border/80 text-xs">
                            <span className="text-foreground"><T source={b.message} /></span>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => handleFix(b.section)}
                              className="text-[11px] h-6 px-2 text-primary font-medium"
                            >
                              <T source="Fix in editor" />
                            </Button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-border bg-card p-6 flex flex-col items-center justify-center text-muted-foreground gap-2">
                  <LoaderCircle className="size-5 animate-spin text-primary" />
                  <span className="text-xs font-medium"><T source="Calculating partner simulation..." /></span>
                </div>
              )}

              {/* 2. Operational Quick-Specs (Compact 4-Tile Row) */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {/* Cutoff Tile */}
                <div className="rounded-xl border border-border bg-card p-3 space-y-1 shadow-2xs flex flex-col justify-between">
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider">
                      <Clock className="size-3 text-primary" />
                      <T source="Cutoff" />
                    </span>
                    <button
                      type="button"
                      onClick={() => handleFix("cutoff")}
                      className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-primary/10 hover:bg-primary/20 text-primary border border-primary/25 transition-colors cursor-pointer"
                    >
                      <T source="Edit" />
                    </button>
                  </div>
                  <div className="pt-1">
                    <p className="text-xs font-bold text-foreground">
                      {simulationData?.eligibility.cutoff.cutoffMinutes !== null && simulationData?.eligibility.cutoff.cutoffMinutes !== undefined
                        ? <T source="{count}m before" values={{ count: simulationData.eligibility.cutoff.cutoffMinutes }} />
                        : translateUi("No cutoff")}
                    </p>
                    <p className="text-[10px] text-muted-foreground truncate">
                      {simulationData?.eligibility.cutoff.deadlineLocal || translateUi("Instant booking")}
                    </p>
                  </div>
                </div>

                {/* Capacity Tile */}
                <div className="rounded-xl border border-border bg-card p-3 space-y-1 shadow-2xs flex flex-col justify-between">
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider">
                      <Users className="size-3 text-primary" />
                      <T source="Capacity" />
                    </span>
                    <button
                      type="button"
                      onClick={() => handleFix("capacity")}
                      className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-primary/10 hover:bg-primary/20 text-primary border border-primary/25 transition-colors cursor-pointer"
                    >
                      <T source="Edit" />
                    </button>
                  </div>
                  <div className="pt-1">
                    <p className="text-xs font-bold text-foreground">
                      {simulationData?.eligibility.capacity.availableUnits !== null && simulationData?.eligibility.capacity.availableUnits !== undefined
                        ? <T source="{requested} / {available}" values={{
                            requested: simulationData.eligibility.capacity.requestedParty,
                            available: simulationData.eligibility.capacity.availableUnits,
                          }} />
                        : translateUi("Unlimited")}
                    </p>
                    <p className="text-[10px] text-muted-foreground truncate">
                      {simulationData?.eligibility.capacity.isSufficient ? translateUi("Available") : translateUi("Exceeded")}
                    </p>
                  </div>
                </div>

                {/* Guide Tile */}
                <div className="rounded-xl border border-border bg-card p-3 space-y-1 shadow-2xs flex flex-col justify-between">
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider">
                      <Languages className="size-3 text-primary" />
                      <T source="Guides" />
                    </span>
                    <button
                      type="button"
                      onClick={() => handleFix("guides")}
                      className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-primary/10 hover:bg-primary/20 text-primary border border-primary/25 transition-colors cursor-pointer"
                    >
                      <T source="Edit" />
                    </button>
                  </div>
                  <div className="pt-1">
                    <p className="text-xs font-bold text-foreground truncate">
                      {simulationData?.guides.assignedGuideName ? (
                        <T source={simulationData.guides.assignedGuideName} />
                      ) : simulationData?.guides.isOptionalGuide ? (
                        translateUi("Optional guide")
                      ) : (
                        translateUi("Unassigned")
                      )}
                    </p>
                    <p className="text-[10px] text-muted-foreground truncate">
                      {simulationData?.guides.configuredLanguages && simulationData.guides.configuredLanguages.length > 0
                        ? simulationData.guides.configuredLanguages.map((l) => l.toUpperCase()).join(", ")
                        : translateUi("No languages")}
                    </p>
                  </div>
                </div>

                {/* Policy & Documents Tile */}
                <div className="rounded-xl border border-border bg-card p-3 space-y-1 shadow-2xs flex flex-col justify-between">
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider">
                      <FileCheck className="size-3 text-primary" />
                      <T source="Policies" />
                    </span>
                  </div>
                  <div className="pt-1 space-y-1.5">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs font-bold text-foreground truncate">
                        {simulationData?.documents.requirements && simulationData.documents.requirements.length > 0
                          ? <T source="{count} docs required" values={{ count: simulationData.documents.requirements.length }} />
                          : translateUi("No docs required")}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleFix("documents")}
                        className="shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded bg-primary/10 hover:bg-primary/20 text-primary border border-primary/25 transition-colors cursor-pointer"
                      >
                        <T source="Docs" />
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-1.5 border-t border-border/40 pt-1">
                      <span className="text-[10px] text-muted-foreground truncate">
                        {simulationData?.cancellation.configuredRules && simulationData.cancellation.configuredRules.length > 0
                          ? <T source="{count} cancel tiers" values={{ count: simulationData.cancellation.configuredRules.length }} />
                          : translateUi("Standard refund")}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleFix("cancellation")}
                        className="shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded bg-primary/10 hover:bg-primary/20 text-primary border border-primary/25 transition-colors cursor-pointer"
                      >
                        <T source="Cancel" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* 3. Contract Pricing & Quote */}
              <div className="rounded-xl border border-border bg-card p-4 space-y-3.5 shadow-2xs">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <CircleDollarSign className="size-3.5 text-primary" />
                    <span><T source="Contract Pricing & Quote" /></span>
                  </h4>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleFix("pricing")}
                    className="text-xs h-7 px-2.5 gap-1.5 border-border hover:bg-muted font-semibold text-primary"
                  >
                    <CircleDollarSign className="size-3" />
                    <span><T source="Edit pricing" /></span>
                  </Button>
                </div>

                {simulationData?.pricing?.isReferenceOnly && (
                  <div className="rounded-lg border border-amber-500/20 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                    <AlertTriangle className="size-4 shrink-0 mt-0.5 text-amber-600" />
                    <div className="space-y-0.5">
                      <p className="font-bold"><T source="Reference prices — booking blocked" /></p>
                      <p className="text-[11px] opacity-90">
                        <T source="Calculated contracted rates for this party size. Booking cannot be submitted due to the eligibility rules shown above." />
                      </p>
                    </div>
                  </div>
                )}

                {simulationData?.pricing?.error && (
                  <div className="rounded-lg border border-amber-500/20 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
                    <AlertCircle className="size-4 shrink-0 mt-0.5" />
                    <p><T source={simulationData.pricing.error} /></p>
                  </div>
                )}

                {simulationData?.pricing && simulationData.pricing.lines.length > 0 ? (
                  <div className="space-y-3">
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-start">
                        <thead>
                          <tr className="border-b border-border/80 text-muted-foreground">
                            <th className="py-2 text-start font-medium"><T source="Charge Item" /></th>
                            <th className="py-2 text-center font-medium"><T source="Qty" /></th>
                            <th className="py-2 text-end font-medium"><T source="Rate" /></th>
                            <th className="py-2 text-end font-medium"><T source="Total (USD)" /></th>
                            {!isSameCurrency && (
                              <th className="py-2 text-end font-medium">
                                <T source="Total" /> ({simulationData.pricing.settlementCurrencyCode})
                              </th>
                            )}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/40">
                          {simulationData.pricing.lines.map((line, idx) => (
                            <tr key={idx} className="hover:bg-muted/30">
                              <td className="py-2 font-medium text-foreground">
                                <div><T source={line.label} /></div>
                                {line.source === "PARTNER_OVERRIDE" && (
                                  <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold">
                                    <T source="Contract override (Base: ${amount})" values={{ amount: line.baseAmountUsd }} />
                                  </span>
                                )}
                              </td>
                              <td className="py-2 text-center text-muted-foreground">{line.quantity}</td>
                              <td className="py-2 text-end text-muted-foreground">${line.amountUsd}</td>
                              <td className="py-2 text-end font-semibold text-foreground">${line.totalUsd}</td>
                              {!isSameCurrency && (
                                <td className="py-2 text-end font-medium text-foreground">
                                  {line.totalSettlementAmount} {simulationData.pricing?.settlementCurrencyCode}
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Total Summary */}
                    <div className="rounded-lg bg-muted/40 p-3 space-y-1.5 text-xs">
                      <div className="flex justify-between text-muted-foreground">
                        <span><T source="Base Subtotal:" /></span>
                        <span><T source="${amount} USD" values={{ amount: simulationData.pricing.baseUsdAmount }} /></span>
                      </div>

                      {Number(simulationData.pricing.addonUsdAmount) > 0 && (
                        <div className="flex justify-between text-muted-foreground">
                          <span><T source="Add-ons Subtotal:" /></span>
                          <span><T source="${amount} USD" values={{ amount: simulationData.pricing.addonUsdAmount }} /></span>
                        </div>
                      )}

                      {Number(simulationData.pricing.discountUsdAmount) > 0 && (
                        <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                          <span><T source="Discount:" /></span>
                          <span><T source="-${amount} USD" values={{ amount: simulationData.pricing.discountUsdAmount }} /></span>
                        </div>
                      )}

                      <div className="border-t border-border/80 pt-1.5 flex justify-between items-baseline font-bold text-sm text-foreground">
                        <span><T source="Settlement Total:" /></span>
                        <span className="text-primary text-base">
                          {isSameCurrency ? (
                            <T source="${amount} USD" values={{ amount: simulationData.pricing.settlementAmount }} />
                          ) : (
                            <>
                              <span>{simulationData.pricing.settlementAmount} {simulationData.pricing.settlementCurrencyCode}</span>
                              <span className="text-xs text-muted-foreground font-normal ml-1.5">
                                (<T source="${amount} USD" values={{ amount: simulationData.pricing.finalUsdAmount }} />)
                              </span>
                            </>
                          )}
                        </span>
                      </div>

                      {!isSameCurrency && (
                        <p className="text-[11px] text-muted-foreground pt-1 border-t border-border/40">
                          <T source="FX Conversion: 1 USD = {rate} {currency} as of {date}" values={{
                            rate: simulationData.pricing.fx.unitsPerUsd,
                            currency: simulationData.pricing.settlementCurrencyCode,
                            date: simulationData.pricing.fx.effectiveFrom ? simulationData.pricing.fx.effectiveFrom.slice(0, 10) : "",
                          }} />
                        </p>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground italic">
                    <T source="No calculable price lines available." />
                  </p>
                )}
              </div>

              {/* 4. Verification Audit & Tour Policies (Collapsible) */}
              <div className="rounded-xl border border-border bg-card overflow-hidden shadow-2xs">
                <button
                  type="button"
                  onClick={() => setShowAuditDetails((prev) => !prev)}
                  className="w-full flex items-center justify-between p-4 bg-card hover:bg-muted/30 transition text-start cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="size-4 text-primary" />
                    <span className="text-xs font-bold text-foreground uppercase tracking-wider">
                      <T source="Verification Audit & Tour Policies" />
                    </span>
                    {simulationData?.eligibility.reasons && (
                      <Badge
                        variant="outline"
                        className={cn(
                          "text-[10px] ml-1.5",
                          simulationData.eligibility.isAllowed
                            ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/20"
                            : "bg-rose-500/10 text-rose-600 border-rose-500/20"
                        )}
                      >
                        <T
                          source="{passed} of {total} checks passed"
                          values={{
                            passed: simulationData.eligibility.reasons.filter((r) => r.passed).length,
                            total: simulationData.eligibility.reasons.length,
                          }}
                        />
                      </Badge>
                    )}
                  </div>
                  <ChevronDown className={cn("size-4 text-muted-foreground transition-transform", showAuditDetails && "rotate-180")} />
                </button>

                {showAuditDetails && (
                  <div className="p-4 pt-0 space-y-4 border-t border-border/60">
                    {/* Eligibility Checklist */}
                    <div className="space-y-2 pt-3">
                      <h5 className="text-xs font-bold text-foreground">
                        <T source="Eligibility Checks" />
                      </h5>
                      <div className="space-y-1.5">
                        {simulationData?.eligibility.reasons.map((reason, idx) => (
                          <div
                            key={idx}
                            className={cn(
                              "flex items-start justify-between gap-3 p-2.5 rounded-lg border text-xs",
                              reason.passed
                                ? "border-emerald-500/20 bg-emerald-500/5 text-foreground"
                                : "border-rose-500/20 bg-rose-500/5 text-rose-950 dark:text-rose-100"
                            )}
                          >
                            <div className="flex items-start gap-2 min-w-0">
                              {reason.passed ? (
                                <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                              ) : (
                                <AlertCircle className="size-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                              )}
                              <span className="leading-snug"><T source={reason.message} /></span>
                            </div>

                            {!reason.passed && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => handleFix(resolveReasonShortcut(reason))}
                                className="shrink-0 text-[11px] h-6 px-2 text-primary hover:text-primary"
                              >
                                <T source="Fix" />
                              </Button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Cancellation Fee Schedule */}
                    <div className="space-y-2 pt-2 border-t border-border/60">
                      <div className="flex items-center justify-between">
                        <h5 className="text-xs font-bold text-foreground flex items-center gap-1.5">
                          <Clock className="size-3 text-primary" />
                          <T source="Cancellation Fee Schedule" />
                        </h5>
                        <button
                          type="button"
                          onClick={() => handleFix("cancellation")}
                          className="text-[11px] text-primary hover:underline font-medium cursor-pointer"
                        >
                          <T source="Edit cancellation" />
                        </button>
                      </div>

                      {simulationData?.cancellation.configuredRules && simulationData.cancellation.configuredRules.length > 0 ? (
                        <div className="space-y-1.5 text-xs">
                          {simulationData.cancellation.configuredRules.map((rule, idx) => {
                            const hours = rule.hoursBeforeDeparture ?? 0;
                            const fee = rule.feePercentage ?? 0;
                            return (
                              <div key={rule.id ?? idx} className="p-2 rounded border border-border/80 bg-background flex items-center justify-between">
                                <span className="text-foreground">
                                  {rule.label ? (
                                    <T source={rule.label} />
                                  ) : (
                                    <T source="More than {hours} hours before the tour time slot" values={{ hours }} />
                                  )}
                                </span>
                                <span className="font-bold text-foreground">
                                  <T source="{fee}% fee" values={{ fee }} />
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="text-[11px] text-muted-foreground italic">
                          <T source="Standard platform cancellation rules apply." />
                        </p>
                      )}
                    </div>

                    {/* Document Upload Requirements */}
                    <div className="space-y-2 pt-2 border-t border-border/60">
                      <div className="flex items-center justify-between">
                        <h5 className="text-xs font-bold text-foreground flex items-center gap-1.5">
                          <FileText className="size-3 text-primary" />
                          <T source="Required Documents" />
                        </h5>
                        <button
                          type="button"
                          onClick={() => handleFix("documents")}
                          className="text-[11px] text-primary hover:underline font-medium cursor-pointer"
                        >
                          <T source="Edit documents" />
                        </button>
                      </div>

                      {simulationData?.documents.requirements && simulationData.documents.requirements.length > 0 ? (
                        <div className="space-y-1.5 text-xs">
                          {simulationData.documents.requirements.map((doc, idx) => {
                            const docTitle = doc.title || doc.documentType || doc.code || translateUi("Document");
                            const exts = Array.isArray(doc.allowedExtensions) && doc.allowedExtensions.length > 0
                              ? doc.allowedExtensions.join(", ")
                              : "PDF, JPG, PNG";
                            const sizeMb = doc.maxSizeBytes ? Math.round(doc.maxSizeBytes / 1024 / 1024) : 10;
                            return (
                              <div key={doc.id ?? idx} className="p-2.5 rounded border border-border/80 bg-background flex items-center justify-between">
                                <div className="space-y-0.5">
                                  <p className="font-semibold text-foreground"><T source={docTitle} /></p>
                                  <p className="text-[11px] text-muted-foreground">
                                    <T source="Accepted: {exts} (max {size}MB)" values={{ exts, size: sizeMb }} />
                                  </p>
                                </div>
                                {doc.isRequired && (
                                  <Badge variant="outline" className="bg-red-500/10 text-red-600 border-red-500/20 text-[10px]">
                                    <T source="Mandatory" />
                                  </Badge>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="text-[11px] text-muted-foreground italic">
                          <T source="No document uploads required from partner travelers for this tour." />
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </DialogRoot>
  );
}

export const PartnerPreviewDrawer = PartnerPreviewModal;
