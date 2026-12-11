"use client";
import { usePagedLookup } from "@/lib/use-paged-lookup";
import { Select } from "@/components/ui/select";

import { requestErrorMessage, readApiData, fetchApiResponse as fetch } from "@/lib/api-fetch";
import { validateReport } from "@/lib/workspace-response";
import { Can } from "@/components/access-provider";
import Link from "next/link";

import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Building2,
  Calendar,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  CreditCard,
  DollarSign,
  Download,
  ExternalLink,
  FileText,
  Filter,
  Layers,
  LoaderCircle,
  Printer,
  RotateCcw,
  Search,
  Sparkles,
  Users,
  Wallet,
} from "lucide-react";

import { T, useT } from "@/components/localization-provider";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { SearchInput } from "@/components/ui/search-input";
import { Skeleton } from "@/components/ui/skeleton";
import { AnimatedTabs } from "@/components/ui/animated-tabs";
import { NumberTicker } from "@/components/ui/number-ticker";
import { localizedCode } from "@/components/localized-code";
import { uiDateTimeFormat, currentUiLocale  } from "@/lib/locale-format";
import { cn } from "@/lib/utils";

type Report = Readonly<{
  bookingStates: readonly {
    approvalStatus: string;
    completionStatus: string;
    exceptionStatus: string;
    readinessStatus: string;
    cancellationStatus: string;
    count: number;
    passengers: number;
  }[];
  topProducts: readonly { productId: string; name: string; count: number }[];
  originalB2bByCurrency: readonly { currencyCode: string; amount: string }[];
  actualCollections: readonly {
    currencyCode: string;
    collector: string;
    recordingSource?: string;
    signedAmount: string;
  }[];
  ledgerActivity: readonly {
    currencyCode: string;
    type: string;
    count: number;
    signedAmount: string;
  }[];
  closingBalances: readonly {
    currencyCode: string;
    signedBalance: string;
    totalReceivables?: string;
    totalPayableCredits?: string;
    netPosition?: string;
    debtorCount?: number;
    creditorCount?: number;
    isPlatformAggregate?: boolean;
  }[];
  receivablesAndPayablesByCurrency?: readonly {
    currencyCode: string;
    totalReceivables: string;
    totalPayableCredits: string;
    netPosition: string;
    debtorCount: number;
    creditorCount: number;
    isSettled: boolean;
  }[];
  pendingFinancialReviews: number;
  unpostedCompletedBookings?: number;
  mode?: string;
  generatedAt: string;
}>;

type Partner = Readonly<{ id: string; legalName: string; displayName: string | null }>;
type FilterState = { from: string; to: string; partnerCompanyId: string };

function cairoToday(): string {
  const parts = uiDateTimeFormat(undefined, {
    calendar: "gregory", numberingSystem: "latn",
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function shiftDate(value: string, days: number): string {
  return new Date(Date.parse(`${value}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
}

const today = cairoToday();
const initial: FilterState = { from: shiftDate(today, -29), to: today, partnerCompanyId: "" };

function getPresetDates(preset: "today" | "7d" | "30d" | "mtd" | "last_month" | "ytd") {
  const cairoStr = cairoToday();
  const [year, month] = cairoStr.split("-").map(Number);
  if (!year || !month) return { from: shiftDate(cairoStr, -29), to: cairoStr };

  switch (preset) {
    case "today":
      return { from: cairoStr, to: cairoStr };
    case "7d":
      return { from: shiftDate(cairoStr, -6), to: cairoStr };
    case "30d":
      return { from: shiftDate(cairoStr, -29), to: cairoStr };
    case "mtd": {
      const monthStart = `${year}-${String(month).padStart(2, "0")}-01`;
      return { from: monthStart, to: cairoStr };
    }
    case "last_month": {
      const prevMonth = month === 1 ? 12 : month - 1;
      const prevYear = month === 1 ? year - 1 : year;
      const daysInPrevMonth = new Date(prevYear, prevMonth, 0).getDate();
      return {
        from: `${prevYear}-${String(prevMonth).padStart(2, "0")}-01`,
        to: `${prevYear}-${String(prevMonth).padStart(2, "0")}-${daysInPrevMonth}`,
      };
    }
    case "ytd":
      return { from: `${year}-01-01`, to: cairoStr };
  }
}

const readData = readApiData;

function formatAmount(value: string, currency: string): string {
  return `${new Intl.NumberFormat(currentUiLocale(), {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value))} ${currency}`;
}

function buildQuery(filter: FilterState): string {
  const params = new URLSearchParams({ from: filter.from, to: filter.to });
  if (filter.partnerCompanyId) params.set("partnerCompanyId", filter.partnerCompanyId);
  return params.toString();
}

export function ReportWorkspace({
  mode,
}: Readonly<{
  mode: "platform" | "partner";
}>) {
  const translateUi = useT();
  const [filter, setFilter] = useState<FilterState>(initial);
  const [applied, setApplied] = useState<FilterState>(initial);
  const [activePreset, setActivePreset] = useState<string>("30d");
  const [report, setReport] = useState<Report | null>(null);
  const [partners, setPartners] = useState<readonly Partner[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  const [sectionView, setSectionView] = useState<"ALL" | "REVENUE" | "LEDGER">("ALL");

  // Pagination states (Prevents endless vertical scrolling)
  const [bookingPage, setBookingPage] = useState(1);
  const [productsPage, setProductsPage] = useState(1);
  const [b2bPage, setB2bPage] = useState(1);
  const [collectionsPage, setCollectionsPage] = useState(1);
  const [ledgerPage, setLedgerPage] = useState(1);
  const [closingPage, setClosingPage] = useState(1);

  const BOOKINGS_PAGE_SIZE = 6;
  const PRODUCTS_PAGE_SIZE = 5;
  const B2B_PAGE_SIZE = 5;
  const COLLECTIONS_PAGE_SIZE = 5;
  const LEDGER_PAGE_SIZE = 5;
  const CLOSING_PAGE_SIZE = 5;

  useEffect(() => {
    setBookingPage(1);
    setProductsPage(1);
    setB2bPage(1);
    setCollectionsPage(1);
    setLedgerPage(1);
    setClosingPage(1);
  }, [applied, retry]);

  const [partnerSearch, setPartnerSearch] = useState("");
  const partnerLookup = usePagedLookup<Partner>("/api/platform/partners/lookup", partnerSearch, filter.partnerCompanyId, mode === "platform", 100);

  const base = `/api/${mode}/reports/summary`;

  useEffect(() => { setPartners(partnerLookup.items); }, [partnerLookup.items]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    fetch(`${base}?${buildQuery(applied)}`, { cache: "no-store" })
      .then(readData<unknown>).then(validateReport<Report>)
      .then((result) => {
        if (active) setReport(result);
      })
      .catch((cause: unknown) => {
        if (active) {
          setReport(null);
          setError(requestErrorMessage(cause, "Unable to load reporting data."));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [base, applied, retry]);

  function handlePresetClick(presetKey: "today" | "7d" | "30d" | "mtd" | "last_month" | "ytd") {
    const dates = getPresetDates(presetKey);
    const nextFilter: FilterState = { ...filter, from: dates.from, to: dates.to };
    setFilter(nextFilter);
    setActivePreset(presetKey);
    setApplied(nextFilter);
  }

  function handleCustomApply() {
    setActivePreset("custom");
    setApplied({ ...filter });
  }

  function handleReset() {
    const dates = getPresetDates("30d");
    const nextFilter: FilterState = { from: dates.from, to: dates.to, partnerCompanyId: "" };
    setFilter(nextFilter);
    setActivePreset("30d");
    setApplied(nextFilter);
    setPartnerSearch("");
  }

  function handlePrint() {
    window.print();
  }

  const bookings = useMemo(
    () => report?.bookingStates.reduce((sum, row) => sum + row.count, 0) ?? 0,
    [report]
  );
  const passengers = useMemo(
    () => report?.bookingStates.reduce((sum, row) => sum + row.passengers, 0) ?? 0,
    [report]
  );
  const maxProductCount = Math.max(
    1,
    ...(report?.topProducts.map((row) => row.count) ?? [])
  );
  const csvUrl = `${base}?${buildQuery(applied)}&format=csv`;
  const manifestQuery = new URLSearchParams({ serviceFrom: applied.from, serviceTo: applied.to });
  if (mode === "platform" && applied.partnerCompanyId) {
    manifestQuery.set("partnerCompanyId", applied.partnerCompanyId);
  }
  const manifestHref = `${mode === "platform" ? "/bookings" : "/partner/bookings"}?${manifestQuery}`;

  return (
    <div className="space-y-6 pb-12" data-admin-theme>
      {/* Header and Export Tools */}
      <PageHeader
        variant="banner"
        compact
        eyebrow={translateUi("Reports & Analytics")}
        title={mode === "platform" ? translateUi("Performance Reports") : translateUi("Settlement & Booking Reports")}
        description={translateUi("Overview of tour volumes, passenger manifests, and financial settlements.")}
        actions={
          <div className="flex min-w-0 flex-wrap items-center gap-2 print:hidden">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handlePrint}
              className="h-8.5 px-3 rounded-xl gap-1.5 text-xs font-semibold shadow-2xs hover:bg-muted/60"
            >
              <Printer className="size-3.5 text-muted-foreground" />
              <span><T source={"Print"} /></span>
            </Button>

            <Can permissions={["reports.export", "financial_reports.export"]}>{report ? (
              <Button asChild size="sm" className="h-8.5 px-3.5 rounded-xl gap-1.5 text-xs font-bold bg-[#d4af37] text-[#0b1329] hover:bg-[#e6c55a] shadow-2xs">
                <a href={csvUrl} download>
                  <Download className="size-3.5" />
                  <span><T source={"Export Summary CSV"} /></span>
                </a>
              </Button>
            ) : (
              <Button size="sm" disabled className="h-8.5 px-3.5 rounded-xl gap-1.5 text-xs font-semibold">
                <Download className="size-3.5" />
                <span><T source={"Export Summary CSV"} /></span>
              </Button>
            )}</Can>

            <Button asChild variant="outline" size="sm" className="h-8.5 px-3 rounded-xl gap-1.5 text-xs font-semibold shadow-2xs hover:bg-muted/60">
              <Link href={manifestHref}>
                <ExternalLink className="size-3.5 text-muted-foreground" />
                <span><T source={"Full Booking Manifest"} /></span>
              </Link>
            </Button>
          </div>
        }
      />

      {/* Control Filter Bar */}
      <Card className="border-border/80 bg-card shadow-xs print:hidden">
        <CardContent className="p-4 sm:p-5 space-y-4">
          {/* Quick Date Presets */}
          <div className="flex flex-wrap items-center gap-1.5 pb-3 border-b border-border/60">
            <span className="text-xs font-semibold text-muted-foreground me-1.5 flex items-center gap-1.5">
              <CalendarDays className="size-3.5 text-primary" />
              <T source={"Quick Range:"} />
            </span>

            <div className="overflow-x-auto py-0.5">
              <AnimatedTabs
                activeId={activePreset}
                className="flex items-center gap-1.5 min-w-max"
                gliderClassName="bg-[#d4af37]/20 rounded-full shadow-2xs"
              >
                {[
                  { id: "today", label: "Today" },
                  { id: "7d", label: "Last 7 Days" },
                  { id: "30d", label: "Last 30 Days" },
                  { id: "mtd", label: "This Month (MTD)" },
                  { id: "last_month", label: "Last Month" },
                  { id: "ytd", label: "Year to Date (YTD)" },
                ].map((p) => {
                  const isSelected = activePreset === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      data-tab-id={p.id}
                      onClick={() => handlePresetClick(p.id as any)}
                      className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer border border-transparent ${
                        isSelected
                          ? "text-[#856313] dark:text-amber-300 font-bold"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <T source={p.label} />
                    </button>
                  );
                })}
              </AnimatedTabs>
            </div>
          </div>

          {/* Date & Partner Inputs Grid */}
          <div className={`grid gap-3.5 ${mode === "platform" ? "sm:grid-cols-2 lg:grid-cols-4" : "sm:grid-cols-2"}`}>
            <div className="space-y-1.5">
              <label htmlFor="report-service-from" className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                <Calendar className="size-3.5 text-primary" />
                <T source={"From Service Date"} />
              </label>
              <Input
                id="report-service-from"
                type="date"
                value={filter.from}
                onChange={(e) => {
                  setFilter({ ...filter, from: e.target.value });
                  setActivePreset("custom");
                }}
                className="h-10 text-xs rounded-xl"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="report-service-to" className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                <Calendar className="size-3.5 text-primary" />
                <T source={"To Service Date"} />
              </label>
              <Input
                id="report-service-to"
                type="date"
                value={filter.to}
                onChange={(e) => {
                  setFilter({ ...filter, to: e.target.value });
                  setActivePreset("custom");
                }}
                className="h-10 text-xs rounded-xl"
              />
            </div>

            {mode === "platform" && (
              <>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                    <Building2 className="size-3.5 text-primary" />
                    <T source={"Partner Filter"} />
                  </label>
                  <Select
                    aria-label={translateUi("Partner Filter")}
                    value={filter.partnerCompanyId}
                    onChange={(e) => {
                      setFilter({ ...filter, partnerCompanyId: e.target.value });
                      setActivePreset("custom");
                    }}
                    className="w-full h-10 rounded-xl border border-input bg-background px-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  >
                    <option value="">{translateUi("All Partner Agencies")}</option>
                    {partnerLookup.selected && !partners.some((p) => p.id === partnerLookup.selected?.id) && (
                      <option key={partnerLookup.selected.id} value={partnerLookup.selected.id}>
                        {partnerLookup.selected.displayName || partnerLookup.selected.legalName}
                      </option>
                    )}
                    {partners.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.displayName || p.legalName}
                      </option>
                    ))}
                  </Select>
                  {partnerLookup.nextCursor && (
                    <div className="pt-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={partnerLookup.loading}
                        onClick={() => partnerLookup.pagination.next(partnerLookup.nextCursor!)}
                        className="h-7 text-xs px-2 text-primary hover:text-primary/80"
                      >
                        <T source={"Load More Partners"} />
                      </Button>
                    </div>
                  )}
                  {partnerLookup.error && (
                    <div className="flex items-center gap-1.5 pt-1 text-destructive text-xs">
                      <span>{partnerLookup.error}</span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => partnerLookup.retry()}
                        className="h-6 text-xs px-1.5 underline"
                      >
                        <T source={"Retry"} />
                      </Button>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                    <Search className="size-3.5 text-primary" />
                    <T source={"Search Partners"} />
                  </label>
                  <SearchInput
                    aria-label={translateUi("Search partners")}
                    placeholder={translateUi("Filter partner list…")}
                    value={partnerSearch}
                    onValueChange={setPartnerSearch}
                    className="h-10 text-xs rounded-xl"
                  />
                </div>
              </>
            )}
          </div>

          {/* Form Actions Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3.5 border-t border-border/60">
            <p className="text-xs text-muted-foreground">
              <T source="All booking states within the selected service dates. Cancellation and readiness are shown separately." />
            </p>

            <div className="flex items-center gap-2 ms-auto">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleReset}
                className="h-9 px-3.5 text-xs font-semibold gap-1.5 rounded-xl"
              >
                <RotateCcw className="size-3.5" />
                <span><T source={"Reset filters"} /></span>
              </Button>

              <Button
                type="button"
                onClick={handleCustomApply}
                disabled={!filter.from || !filter.to || loading}
                className="h-9 px-4 text-xs font-bold gap-1.5 rounded-xl shadow-xs"
              >
                {loading ? (
                  <LoaderCircle className="size-3.5 animate-spin" />
                ) : (
                  <Filter className="size-3.5" />
                )}
                <span><T source={"Apply Filter"} /></span>
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Error state */}
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-xs text-destructive font-medium flex items-center gap-2"
        >
          <AlertCircle className="size-4 shrink-0" />
          <span>{translateUi(error)}</span>
          <Button type="button" size="sm" variant="outline" disabled={loading} onClick={() => setRetry(value => value + 1)}><T source="Retry report" /></Button>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && !report && (
        <div className="space-y-6 animate-in fade-in duration-300">
          {/* KPI cards row */}
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            {[0, 1, 2, 3, 4].map((i) => (
              <Card key={i} className="border-border/80 shadow-xs">
                <CardContent className="p-4 sm:p-5 space-y-3">
                  <Skeleton className="h-3.5 w-24 rounded-md" />
                  <Skeleton className="h-8 w-20 rounded-lg" />
                  <Skeleton className="h-3 w-16 rounded-md" />
                </CardContent>
              </Card>
            ))}
          </div>
          {/* Charts placeholder */}
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="border-border/80 shadow-sm">
              <CardContent className="p-5 space-y-3">
                <Skeleton className="h-4 w-32 rounded-md" />
                <Skeleton className="h-48 w-full rounded-xl" />
              </CardContent>
            </Card>
            <Card className="border-border/80 shadow-sm">
              <CardContent className="p-5 space-y-3">
                <Skeleton className="h-4 w-40 rounded-md" />
                <Skeleton className="h-48 w-full rounded-xl" />
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* Report Dashboard Content */}
      {report && (
        <div className="space-y-6">
          {/* Executive KPI Metric Cards */}
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <Card className="border-border/80 bg-card rounded-2xl shadow-xs transition-all hover:shadow-sm hover:border-blue-500/30">
              <CardContent className="p-4 sm:p-5 flex items-center justify-between">
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-muted-foreground">
                    <T source="All bookings" />
                  </p>
                  <h3 className="text-2xl sm:text-3xl font-black tracking-tight text-[#0b1329] dark:text-white tabular-nums">
                    <NumberTicker value={bookings} />
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    <T source={"Services in date window"} />
                  </p>
                </div>
                <div className="grid size-11 place-items-center rounded-xl bg-blue-500/10 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400 border border-blue-500/20">
                  <CalendarDays className="size-5" />
                </div>
              </CardContent>
            </Card>

            <Card className="border-border/80 bg-card rounded-2xl shadow-xs transition-all hover:shadow-sm hover:border-emerald-500/30">
              <CardContent className="p-4 sm:p-5 flex items-center justify-between">
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-muted-foreground">
                    <T source={"Passenger Volume"} />
                  </p>
                  <h3 className="text-2xl sm:text-3xl font-black tracking-tight text-[#0b1329] dark:text-white tabular-nums">
                    <NumberTicker value={passengers} />
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    <T source="Current stored party counts" />
                  </p>
                </div>
                <div className="grid size-11 place-items-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400 border border-emerald-500/20">
                  <Users className="size-5" />
                </div>
              </CardContent>
            </Card>

            <Card className="border-border/80 bg-card rounded-2xl shadow-xs transition-all hover:shadow-sm hover:border-purple-500/30">
              <CardContent className="p-4 sm:p-5 flex items-center justify-between">
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-muted-foreground">
                    <T source={"Average Group Size"} />
                  </p>
                  <h3 className="text-2xl sm:text-3xl font-black tracking-tight text-[#0b1329] dark:text-white tabular-nums">
                    <NumberTicker value={bookings > 0 ? passengers / bookings : 0} decimalPlaces={1} />
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    <T source={"Guests per booking"} />
                  </p>
                </div>
                <div className="grid size-11 place-items-center rounded-xl bg-purple-500/10 text-purple-600 dark:bg-purple-500/20 dark:text-purple-400 border border-purple-500/20">
                  <Compass className="size-5" />
                </div>
              </CardContent>
            </Card>

            <Card className="border-border/80 bg-card rounded-2xl shadow-xs transition-all hover:shadow-sm hover:border-amber-500/30">
              <CardContent className="p-4 sm:p-5 flex items-center justify-between">
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-muted-foreground">
                    <T source={"Top Currencies"} />
                  </p>
                  <h3 className="text-2xl sm:text-3xl font-black tracking-tight text-[#0b1329] dark:text-white tabular-nums">
                    <NumberTicker value={report.originalB2bByCurrency.length} />
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    <T source={"Active settlement currencies"} />
                  </p>
                </div>
                <div className="grid size-11 place-items-center rounded-xl bg-amber-500/10 text-amber-600 dark:bg-amber-500/20 dark:text-amber-400 border border-amber-500/20">
                  <DollarSign className="size-5" />
                </div>
              </CardContent>
            </Card>

            <Card className="border-border/80 bg-card rounded-2xl shadow-xs transition-all hover:shadow-sm hover:border-rose-500/30">
              <CardContent className="p-4 sm:p-5 flex items-center justify-between">
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-muted-foreground">
                    <T source={"Pending Audits"} />
                  </p>
                  <h3 className="text-2xl sm:text-3xl font-black tracking-tight text-[#0b1329] dark:text-white tabular-nums">
                    {report.pendingFinancialReviews}
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    <T source={"Unresolved review cases"} />
                  </p>
                </div>
                <div className={`grid size-11 place-items-center rounded-xl ${report.pendingFinancialReviews > 0 ? "bg-rose-500/10 text-rose-600 dark:bg-rose-500/20 dark:text-rose-400 border border-rose-500/20" : "bg-muted text-muted-foreground border border-border"}`}>
                  <AlertCircle className="size-5" />
                </div>
              </CardContent>
            </Card>

            <Card className="border-border/80 bg-card rounded-2xl shadow-xs transition-all hover:shadow-sm hover:border-amber-500/30">
              <CardContent className="p-4 sm:p-5 flex items-center justify-between">
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-muted-foreground">
                    <T source={"Completed Unposted"} />
                  </p>
                  <h3 className="text-2xl sm:text-3xl font-black tracking-tight text-[#0b1329] dark:text-white tabular-nums">
                    {report.unpostedCompletedBookings ?? 0}
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    <T source={"Tours awaiting billing"} />
                  </p>
                </div>
                <div className={`grid size-11 place-items-center rounded-xl ${(report.unpostedCompletedBookings ?? 0) > 0 ? "bg-amber-500/10 text-amber-600 dark:bg-amber-500/20 dark:text-amber-400 border border-amber-500/20" : "bg-muted text-muted-foreground border border-border"}`}>
                  <Clock className="size-5" />
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Section Navigation Tabs / View Switcher (Saves Admin Scrolling) */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 pb-3 print:hidden">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "ALL", icon: Layers },
                  { id: "REVENUE", icon: CreditCard },
                  { id: "LEDGER", icon: Wallet },
                ] as const
              ).map((tab) => {
                const isSelected = sectionView === tab.id;
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSectionView(tab.id)}
                    className={cn(
                      "flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer border",
                      isSelected
                        ? "bg-primary text-primary-foreground border-primary shadow-xs font-bold"
                        : "border-border/70 bg-card text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                    )}
                  >
                    <Icon className="size-3.5" />
                    {tab.id === "ALL" && <T source="Overview" />}
                    {tab.id === "REVENUE" && <T source="Customer Collections" />}
                    {tab.id === "LEDGER" && <T source="Financial Ledger" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Section 1: Booking States & Top Products */}
          {sectionView === "ALL" && (
            <div className="grid gap-6 lg:grid-cols-2">
              {/* Booking States Breakdown */}
              <Card className="border-border/80 rounded-2xl shadow-sm overflow-hidden flex flex-col justify-between">
                <div>
                  <CardHeader className="bg-muted/20 border-b border-border/70 p-4">
                    <div className="flex items-center gap-2">
                      <Calendar className="size-4 text-primary" />
                      <CardTitle className="text-sm font-bold text-foreground">
                        <T source={"Booking Lifecycle Distribution"} />
                      </CardTitle>
                    </div>
                  </CardHeader>
                  <CardContent className="p-4 space-y-3">
                    {report.bookingStates.length === 0 ? (
                      <p className="text-xs text-muted-foreground text-center py-6">
                        <T source={"No bookings recorded in this service date window."} />
                      </p>
                    ) : (
                      report.bookingStates
                        .slice((bookingPage - 1) * BOOKINGS_PAGE_SIZE, bookingPage * BOOKINGS_PAGE_SIZE)
                        .map((row) => (
                          <div
                            key={`${row.approvalStatus}:${row.completionStatus}:${row.exceptionStatus}:${row.readinessStatus}:${row.cancellationStatus}`}
                            className="p-3.5 rounded-xl border border-border/70 bg-card/60 space-y-2 hover:bg-muted/20 transition-colors"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <div className="flex flex-wrap items-center gap-2 font-bold text-foreground">
                                <span>{localizedCode(row.approvalStatus, translateUi)}</span>
                                <span className="text-muted-foreground font-normal">·</span>
                                <Badge variant="outline" className="text-[10px] py-0 px-1 font-medium">
                                  {localizedCode(row.completionStatus, translateUi)}
                                </Badge>
                                {row.exceptionStatus !== "NONE" && <Badge variant="outline">{localizedCode(row.exceptionStatus, translateUi)}</Badge>}
                                {row.cancellationStatus === "PARTIAL" && <Badge variant="outline"><T source="Partially cancelled" /></Badge>}
                                <Badge variant="outline">{localizedCode(row.readinessStatus, translateUi)}</Badge>
                              </div>
                              <span className="text-xs font-mono font-bold text-primary">
                                {row.count} <T source={"bookings"} />
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                              <span><T source={"Total passengers:"} /> {row.passengers}</span>
                              <span>{bookings > 0 ? ((row.count / bookings) * 100).toFixed(0) : 0}% <T source={"of volume"} /></span>
                            </div>
                            <div className="h-2 rounded-full bg-[#0b1329]/8 ring-1 ring-inset ring-[#0b1329]/15 dark:bg-[#d4af37]/10 dark:ring-[#d4af37]/20">
                              <div
                                className="h-full rounded-full border border-[#3b5590]/60 bg-gradient-to-r from-[#0b1329]/45 via-[#1a2747]/80 to-[#2c4580] shadow-[0_0_6px_rgb(11_19_41/0.55),0_0_14px_rgb(44_69_128/0.4)] dark:border-[#f3d982]/70 dark:from-[#d4af37]/45 dark:via-[#e6c55a]/80 dark:to-[#f3d982] dark:shadow-[0_0_6px_rgb(212_175_55/0.85),0_0_14px_rgb(212_175_55/0.45)] backdrop-blur-sm transition-all"
                                style={{ width: `${bookings > 0 ? (row.count / bookings) * 100 : 0}%` }}
                              />
                            </div>
                          </div>
                        ))
                    )}
                  </CardContent>
                </div>
                {report.bookingStates.length > BOOKINGS_PAGE_SIZE && (
                  <div className="p-4 pt-2 border-t border-border/60 flex items-center justify-between">
                    <span className="text-[11px] text-muted-foreground">
                      <T
                        source="Showing {from}-{to} of {total}"
                        values={{
                          from: (bookingPage - 1) * BOOKINGS_PAGE_SIZE + 1,
                          to: Math.min(bookingPage * BOOKINGS_PAGE_SIZE, report.bookingStates.length),
                          total: report.bookingStates.length,
                        }}
                      />
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={bookingPage <= 1}
                        onClick={() => setBookingPage((p) => p - 1)}
                        className="h-7 px-2 text-xs rounded-lg gap-1"
                      >
                        <ChevronLeft className="size-3.5" />
                        <T source="Previous" />
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={bookingPage >= Math.ceil(report.bookingStates.length / BOOKINGS_PAGE_SIZE)}
                        onClick={() => setBookingPage((p) => p + 1)}
                        className="h-7 px-2 text-xs rounded-lg gap-1"
                      >
                        <T source="Next" />
                        <ChevronRight className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                )}
              </Card>

              {/* Top Products Leaderboard */}
              <Card className="border-border/80 rounded-2xl shadow-sm overflow-hidden flex flex-col justify-between">
                <div>
                  <CardHeader className="bg-muted/20 border-b border-border/70 p-4">
                    <div className="flex items-center gap-2">
                      <Sparkles className="size-4 text-primary" />
                      <CardTitle className="text-sm font-bold text-foreground">
                        <T source={"Top Performance Catalog Products"} />
                      </CardTitle>
                    </div>
                  </CardHeader>
                  <CardContent className="p-4 space-y-3">
                    {report.topProducts.length === 0 ? (
                      <p className="text-xs text-muted-foreground text-center py-6">
                        <T source={"No submitted excursions or tours in this period."} />
                      </p>
                    ) : (
                      report.topProducts
                        .slice((productsPage - 1) * PRODUCTS_PAGE_SIZE, productsPage * PRODUCTS_PAGE_SIZE)
                        .map((row, index) => {
                          const rank = (productsPage - 1) * PRODUCTS_PAGE_SIZE + index + 1;
                          return (
                            <div key={row.productId} className="space-y-1.5 p-3 rounded-xl border border-border/60 bg-card/60 hover:bg-muted/20 transition-colors">
                              <div className="flex items-center justify-between text-xs">
                                <div className="flex items-center gap-2 font-semibold text-foreground truncate max-w-[80%]">
                                  <span className="size-5 rounded-full bg-muted grid place-items-center text-[10px] font-bold shrink-0">
                                    #{rank}
                                  </span>
                                  <span className="truncate">{translateUi(row.name)}</span>
                                </div>
                                <span className="font-mono font-bold text-foreground shrink-0">
                                  {row.count} <T source={"units"} />
                                </span>
                              </div>
                              <div className="h-2 rounded-full bg-[#0b1329]/8 ring-1 ring-inset ring-[#0b1329]/15 dark:bg-[#d4af37]/10 dark:ring-[#d4af37]/20">
                                <div
                                  className="h-full rounded-full border border-[#3b5590]/60 bg-gradient-to-r from-[#0b1329]/45 via-[#1a2747]/80 to-[#2c4580] shadow-[0_0_6px_rgb(11_19_41/0.55),0_0_14px_rgb(44_69_128/0.4)] dark:border-[#f3d982]/70 dark:from-[#d4af37]/45 dark:via-[#e6c55a]/80 dark:to-[#f3d982] dark:shadow-[0_0_6px_rgb(212_175_55/0.85),0_0_14px_rgb(212_175_55/0.45)] backdrop-blur-sm transition-all"
                                  style={{ width: `${(row.count / maxProductCount) * 100}%` }}
                                />
                              </div>
                            </div>
                          );
                        })
                    )}
                  </CardContent>
                </div>
                {report.topProducts.length > PRODUCTS_PAGE_SIZE && (
                  <div className="p-4 pt-2 border-t border-border/60 flex items-center justify-between">
                    <span className="text-[11px] text-muted-foreground">
                      <T
                        source="Showing {from}-{to} of {total}"
                        values={{
                          from: (productsPage - 1) * PRODUCTS_PAGE_SIZE + 1,
                          to: Math.min(productsPage * PRODUCTS_PAGE_SIZE, report.topProducts.length),
                          total: report.topProducts.length,
                        }}
                      />
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={productsPage <= 1}
                        onClick={() => setProductsPage((p) => p - 1)}
                        className="h-7 px-2 text-xs rounded-lg gap-1"
                      >
                        <ChevronLeft className="size-3.5" />
                        <T source="Previous" />
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={productsPage >= Math.ceil(report.topProducts.length / PRODUCTS_PAGE_SIZE)}
                        onClick={() => setProductsPage((p) => p + 1)}
                        className="h-7 px-2 text-xs rounded-lg gap-1"
                      >
                        <T source="Next" />
                        <ChevronRight className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                )}
              </Card>
            </div>
          )}

          {/* Section 2: Financial Entitlements & Actual Customer Collections */}
          {(sectionView === "ALL" || sectionView === "REVENUE") && (
            <div className="grid gap-6 lg:grid-cols-2">
              {/* Original B2B Entitlement */}
              <Card className="border-border/80 rounded-2xl shadow-sm overflow-hidden flex flex-col justify-between">
                <div>
                  <CardHeader className="bg-muted/20 border-b border-border/70 p-4">
                    <div className="flex items-center gap-2">
                      <CreditCard className="size-4 text-primary" />
                      <div>
                        <CardTitle className="text-sm font-bold text-foreground">
                          <T source={"Confirmed B2B Entitlements"} />
                        </CardTitle>
                        <CardDescription className="text-[11px] text-muted-foreground mt-0.5">
                          <T source={"Contractual B2B price frozen at booking confirmation."} />
                        </CardDescription>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="p-4 space-y-2.5">
                    {report.originalB2bByCurrency.length === 0 ? (
                      <p className="text-xs text-muted-foreground text-center py-6">
                        <T source={"No confirmed B2B entitlement in this period."} />
                      </p>
                    ) : (
                      report.originalB2bByCurrency
                        .slice((b2bPage - 1) * B2B_PAGE_SIZE, b2bPage * B2B_PAGE_SIZE)
                        .map((row) => (
                          <div
                            key={row.currencyCode}
                            className="flex items-center justify-between p-3 rounded-xl border border-border/70 bg-card hover:bg-muted/20 transition-colors"
                          >
                            <Badge variant="outline" className="font-mono text-xs font-bold px-2 py-0.5 border-border/80">
                              {row.currencyCode}
                            </Badge>
                            <span className="text-sm font-bold font-mono text-foreground">
                              {formatAmount(row.amount, row.currencyCode)}
                            </span>
                          </div>
                        ))
                    )}
                  </CardContent>
                </div>
                {report.originalB2bByCurrency.length > B2B_PAGE_SIZE && (
                  <div className="p-4 pt-2 border-t border-border/60 flex items-center justify-between">
                    <span className="text-[11px] text-muted-foreground">
                      <T
                        source="Showing {from}-{to} of {total}"
                        values={{
                          from: (b2bPage - 1) * B2B_PAGE_SIZE + 1,
                          to: Math.min(b2bPage * B2B_PAGE_SIZE, report.originalB2bByCurrency.length),
                          total: report.originalB2bByCurrency.length,
                        }}
                      />
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={b2bPage <= 1}
                        onClick={() => setB2bPage((p) => p - 1)}
                        className="h-7 px-2 text-xs rounded-lg gap-1"
                      >
                        <ChevronLeft className="size-3.5" />
                        <T source="Previous" />
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={b2bPage >= Math.ceil(report.originalB2bByCurrency.length / B2B_PAGE_SIZE)}
                        onClick={() => setB2bPage((p) => p + 1)}
                        className="h-7 px-2 text-xs rounded-lg gap-1"
                      >
                        <T source="Next" />
                        <ChevronRight className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                )}
              </Card>

              {/* Actual Customer Collections */}
              <Card className="border-border/80 rounded-2xl shadow-sm overflow-hidden flex flex-col justify-between">
                <div>
                  <CardHeader className="bg-muted/20 border-b border-border/70 p-4">
                    <div className="flex items-center gap-2">
                      <Wallet className="size-4 text-primary" />
                      <div>
                        <CardTitle className="text-sm font-bold text-foreground">
                          <T source={"Actual Customer Collections"} />
                        </CardTitle>
                        <CardDescription className="text-[11px] text-muted-foreground mt-0.5">
                          <T source={"Gross collected net of approved refunds by service date."} />
                        </CardDescription>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="p-4 space-y-2.5">
                    {report.actualCollections.length === 0 ? (
                      <p className="text-xs text-muted-foreground text-center py-6">
                        <T source={"No actual collections recorded in this period."} />
                      </p>
                    ) : (
                      report.actualCollections
                        .slice((collectionsPage - 1) * COLLECTIONS_PAGE_SIZE, collectionsPage * COLLECTIONS_PAGE_SIZE)
                        .map((row) => (
                          <div
                            key={`${row.currencyCode}:${row.collector}:${row.recordingSource ?? "MANUAL"}`}
                            className="flex items-center justify-between p-3 rounded-xl border border-border/70 bg-card hover:bg-muted/20 transition-colors"
                          >
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <Badge
                                variant="outline"
                                className={`text-[10px] font-bold px-1.5 py-0.5 ${
                                  row.collector === "PARTNER"
                                    ? "border-indigo-500/30 text-indigo-600 bg-indigo-500/10"
                                    : "border-primary/30 text-primary bg-primary/10"
                                }`}
                              >
                                {row.collector === "PARTNER" ? translateUi("Partner Collected") : translateUi("Platform Collected")}
                              </Badge>
                              {row.recordingSource && row.recordingSource !== "MANUAL" && (
                                <Badge variant="secondary" className="text-[9px] uppercase px-1 py-0 bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20">
                                  {row.recordingSource === "AUTO_COMPLETION" ? translateUi("Assumed") : row.recordingSource}
                                </Badge>
                              )}
                              <span className="text-xs font-mono font-bold text-muted-foreground">
                                {row.currencyCode}
                              </span>
                            </div>
                            <span className="text-sm font-bold font-mono text-foreground">
                              {formatAmount(row.signedAmount, row.currencyCode)}
                            </span>
                          </div>
                        ))
                    )}
                  </CardContent>
                </div>
                {report.actualCollections.length > COLLECTIONS_PAGE_SIZE && (
                  <div className="p-4 pt-2 border-t border-border/60 flex items-center justify-between">
                    <span className="text-[11px] text-muted-foreground">
                      <T
                        source="Showing {from}-{to} of {total}"
                        values={{
                          from: (collectionsPage - 1) * COLLECTIONS_PAGE_SIZE + 1,
                          to: Math.min(collectionsPage * COLLECTIONS_PAGE_SIZE, report.actualCollections.length),
                          total: report.actualCollections.length,
                        }}
                      />
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={collectionsPage <= 1}
                        onClick={() => setCollectionsPage((p) => p - 1)}
                        className="h-7 px-2 text-xs rounded-lg gap-1"
                      >
                        <ChevronLeft className="size-3.5" />
                        <T source="Previous" />
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={collectionsPage >= Math.ceil(report.actualCollections.length / COLLECTIONS_PAGE_SIZE)}
                        onClick={() => setCollectionsPage((p) => p + 1)}
                        className="h-7 px-2 text-xs rounded-lg gap-1"
                      >
                        <T source="Next" />
                        <ChevronRight className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                )}
              </Card>
            </div>
          )}

          {/* Section 3: Immutable Ledger Postings & Closing Balances */}
          {(sectionView === "ALL" || sectionView === "LEDGER") && (
            <Card className="border-border/80 rounded-2xl shadow-sm overflow-hidden">
              <CardHeader className="bg-muted/20 border-b border-border/70 p-4">
                <div className="flex items-center gap-2">
                  <Layers className="size-4 text-primary" />
                  <div>
                    <CardTitle className="text-sm font-bold text-foreground">
                      <T source={"Ledger Postings & Settlement Closing Balances"} />
                    </CardTitle>
                    <CardDescription className="text-[11px] text-muted-foreground mt-0.5">
                      <T source={"Activity reflects posting dates. Positive balance means Partner owes Platform; negative indicates Platform owes Partner."} />
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="p-5">
                <div className="grid gap-6 lg:grid-cols-2">
                  {/* Ledger Activity List */}
                  <div className="space-y-3 flex flex-col justify-between">
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                        <FileText className="size-3.5 text-primary" />
                        <T source={"Activity During Range"} />
                      </h4>
                      {report.ledgerActivity.length === 0 ? (
                        <p className="text-xs text-muted-foreground py-4">
                          <T source={"No ledger postings occurred in this period."} />
                        </p>
                      ) : (
                        <div className="space-y-2 mt-2">
                          {report.ledgerActivity
                            .slice((ledgerPage - 1) * LEDGER_PAGE_SIZE, ledgerPage * LEDGER_PAGE_SIZE)
                            .map((row) => (
                              <div
                                key={`${row.currencyCode}:${row.type}`}
                                className="flex items-center justify-between p-2.5 rounded-xl border border-border/60 bg-muted/20 text-xs hover:bg-muted/30 transition-colors"
                              >
                                <div className="space-y-0.5">
                                  <span className="font-bold text-foreground">
                                    {localizedCode(row.type, translateUi)}
                                  </span>
                                  <span className="text-[10px] text-muted-foreground block">
                                    {row.count} <T source={"postings"} /> · {row.currencyCode}
                                  </span>
                                </div>
                                <span className="font-mono font-bold text-foreground">
                                  {formatAmount(row.signedAmount, row.currencyCode)}
                                </span>
                              </div>
                            ))}
                        </div>
                      )}
                    </div>
                    {report.ledgerActivity.length > LEDGER_PAGE_SIZE && (
                      <div className="pt-3 border-t border-border/60 flex items-center justify-between">
                        <span className="text-[11px] text-muted-foreground">
                          <T
                            source="Showing {from}-{to} of {total}"
                            values={{
                              from: (ledgerPage - 1) * LEDGER_PAGE_SIZE + 1,
                              to: Math.min(ledgerPage * LEDGER_PAGE_SIZE, report.ledgerActivity.length),
                              total: report.ledgerActivity.length,
                            }}
                          />
                        </span>
                        <div className="flex items-center gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={ledgerPage <= 1}
                            onClick={() => setLedgerPage((p) => p - 1)}
                            className="h-7 px-2 text-xs rounded-lg gap-1"
                          >
                            <ChevronLeft className="size-3.5" />
                            <T source="Previous" />
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={ledgerPage >= Math.ceil(report.ledgerActivity.length / LEDGER_PAGE_SIZE)}
                            onClick={() => setLedgerPage((p) => p + 1)}
                            className="h-7 px-2 text-xs rounded-lg gap-1"
                          >
                            <T source="Next" />
                            <ChevronRight className="size-3.5" />
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Closing Balances */}
                  <div className="space-y-3 flex flex-col justify-between">
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                        <Wallet className="size-3.5 text-primary" />
                        <T source={"Period Closing Balance Position"} />
                      </h4>
                      {report.closingBalances.length === 0 ? (
                        <p className="text-xs text-muted-foreground py-4">
                          <T source={"No open balances recorded."} />
                        </p>
                      ) : (
                        <div className="space-y-2 mt-2">
                          {report.closingBalances
                            .slice((closingPage - 1) * CLOSING_PAGE_SIZE, closingPage * CLOSING_PAGE_SIZE)
                            .map((row) => {
                              const numeric = Number(row.signedBalance);
                              const hasReceivables = row.totalReceivables !== undefined && Number(row.totalReceivables) > 0;
                              const hasPayables = row.totalPayableCredits !== undefined && Number(row.totalPayableCredits) > 0;
                              const isPlatformAggregate = row.isPlatformAggregate ?? Boolean(row.totalReceivables !== undefined);

                              // Finding RP-01: In platform-wide views, numeric === 0 is ONLY settled if there are NO outstanding receivables and NO credits
                              const isTrulySettled = numeric === 0 && !hasReceivables && !hasPayables;
                              const isOffsettingNetZero = numeric === 0 && (hasReceivables || hasPayables);
                              const isPartnerOwes = numeric > 0;

                              return (
                                <div
                                  key={row.currencyCode}
                                  className={`p-3 rounded-xl border text-xs space-y-2 ${
                                    isTrulySettled
                                      ? "border-border bg-card"
                                      : isOffsettingNetZero
                                      ? "border-amber-500/40 bg-amber-500/5 dark:bg-amber-950/20"
                                      : isPartnerOwes
                                      ? "border-amber-500/30 bg-amber-500/5"
                                      : "border-emerald-500/30 bg-emerald-500/5"
                                  }`}
                                >
                                  <div className="flex items-center justify-between">
                                    <div className="space-y-0.5">
                                      <span className="font-bold text-foreground font-mono text-xs">
                                        {row.currencyCode}
                                      </span>
                                      <span className="text-[10px] text-muted-foreground block">
                                        {isPlatformAggregate ? (
                                          isTrulySettled
                                            ? translateUi("All Partner Accounts Fully Settled ($0.00)")
                                            : isOffsettingNetZero
                                            ? translateUi("Net Zero Offset (Outstanding Debts & Credits Exist)")
                                            : isPartnerOwes
                                            ? translateUi("Net Platform Receivable Position")
                                            : translateUi("Net Platform Payable Position")
                                        ) : (
                                          numeric === 0
                                            ? translateUi("Settled / Neutral")
                                            : isPartnerOwes
                                            ? translateUi("Partner Owes Fourth Piramida")
                                            : translateUi("Fourth Piramida Owes Partner")
                                        )}
                                      </span>
                                    </div>
                                    <div className="text-end">
                                      <span className="text-[10px] text-muted-foreground block">
                                        <T source="Net Position" />
                                      </span>
                                      <span
                                        className={`text-sm font-bold font-mono ${
                                          isTrulySettled
                                            ? "text-muted-foreground"
                                            : isOffsettingNetZero
                                            ? "text-amber-600 dark:text-amber-400 font-semibold"
                                            : isPartnerOwes
                                            ? "text-[#8a6d1f] dark:text-amber-400"
                                            : "text-emerald-600 dark:text-emerald-400"
                                        }`}
                                      >
                                        {formatAmount(row.signedBalance, row.currencyCode)}
                                      </span>
                                    </div>
                                  </div>

                                  {/* Finding RP-01: Separately display Total Receivables and Total Payable Credits */}
                                  {isPlatformAggregate && (row.totalReceivables !== undefined || row.totalPayableCredits !== undefined) && (
                                    <div className="pt-2 border-t border-border/50 grid grid-cols-2 gap-2 text-[11px]">
                                      <div className="p-2 rounded-lg bg-background/60 border border-amber-500/20 space-y-0.5">
                                        <span className="text-[10px] text-muted-foreground flex items-center justify-between">
                                          <span><T source="Total Receivables (Agencies Owe FP)" /></span>
                                          {row.debtorCount !== undefined && (
                                            <Badge variant="outline" className="text-[9px] py-0 px-1 border-amber-300 text-amber-700 dark:text-amber-300">
                                              {row.debtorCount}
                                            </Badge>
                                          )}
                                        </span>
                                        <span className="font-mono font-semibold text-[#8a6d1f] dark:text-amber-400 block text-xs">
                                          +{formatAmount(row.totalReceivables ?? "0.00", row.currencyCode)}
                                        </span>
                                      </div>
                                      <div className="p-2 rounded-lg bg-background/60 border border-emerald-500/20 space-y-0.5">
                                        <span className="text-[10px] text-muted-foreground flex items-center justify-between">
                                          <span><T source="Total Payable Credits (FP Owes Agencies)" /></span>
                                          {row.creditorCount !== undefined && (
                                            <Badge variant="outline" className="text-[9px] py-0 px-1 border-emerald-300 text-emerald-700 dark:text-emerald-300">
                                              {row.creditorCount}
                                            </Badge>
                                          )}
                                        </span>
                                        <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 block text-xs">
                                          -{formatAmount(row.totalPayableCredits ?? "0.00", row.currencyCode)}
                                        </span>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                        </div>
                      )}
                    </div>
                    {report.closingBalances.length > CLOSING_PAGE_SIZE && (
                      <div className="pt-3 border-t border-border/60 flex items-center justify-between">
                        <span className="text-[11px] text-muted-foreground">
                          <T
                            source="Showing {from}-{to} of {total}"
                            values={{
                              from: (closingPage - 1) * CLOSING_PAGE_SIZE + 1,
                              to: Math.min(closingPage * CLOSING_PAGE_SIZE, report.closingBalances.length),
                              total: report.closingBalances.length,
                            }}
                          />
                        </span>
                        <div className="flex items-center gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={closingPage <= 1}
                            onClick={() => setClosingPage((p) => p - 1)}
                            className="h-7 px-2 text-xs rounded-lg gap-1"
                          >
                            <ChevronLeft className="size-3.5" />
                            <T source="Previous" />
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={closingPage >= Math.ceil(report.closingBalances.length / CLOSING_PAGE_SIZE)}
                            onClick={() => setClosingPage((p) => p + 1)}
                            className="h-7 px-2 text-xs rounded-lg gap-1"
                          >
                            <T source="Next" />
                            <ChevronRight className="size-3.5" />
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
