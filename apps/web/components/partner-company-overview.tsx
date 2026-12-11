"use client";
import { displayDate } from "@/lib/date-display";

import { requestErrorMessage, readApiData, fetchApiResponse as fetch } from "@/lib/api-fetch";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Bell,
  Building2,
  Calendar,
  CalendarCheck2,
  Check,
  CheckCircle2,
  Clock,
  Compass,
  Copy,
  Eye,
  FileSpreadsheet,
  Plus,
  RefreshCw,
  TriangleAlert,
  Users,
  WalletCards,
} from "lucide-react";

import { T, useLocalization } from "@/components/localization-provider";
import { DashboardScenicPhoto } from "@/components/dashboard-scenic-photo";
import { uiDateTimeFormat, currentUiLocale  } from "@/lib/locale-format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { NumberTicker } from "@/components/ui/number-ticker";
import { StatusBeacon } from "@/components/ui/status-beacon";
import { LocalizedCode,  localizedCode  } from "@/components/localized-code";
import { Card, CardContent } from "@/components/ui/card";
import { DashboardSkeleton } from "@/components/ui/page-skeletons";
import { Skeleton } from "@/components/ui/skeleton";
import { PartnerWeekStrip } from "@/components/partner-week-strip";
import { PartnerPendingApprovalState } from "@/components/partner-pending-approval-state";

const partnerStatuses = [
  "DRAFT",
  "PENDING_REVIEW",
  "CHANGES_REQUESTED",
  "ACTIVE",
  "SUSPENDED",
  "REJECTED",
  "ARCHIVED",
] as const;

type PartnerStatus = (typeof partnerStatuses)[number];

type PartnerCompany = Readonly<{
  id: string;
  legalName: string;
  displayName: string | null;
  status: PartnerStatus;
  createdAt?: string;
}>;

type BookingItem = Readonly<{
  id: string;
  officialReference: string;
  productId: string;
  productName?: string | null;
  approvalStatus: string;
  serviceDate: string;
  departureLocalTime: string | null;
  leadGuestName: string | null;
  adultCount: number;
  childCount: number;
  infantCount: number;
  submittedAt: string | null;
}>;
const emptyBookings: readonly BookingItem[] = [];

type BalanceItem = Readonly<{
  currencyCode: string;
  signedBalance: string;
  displayAmount: string;
  direction: "PARTNER_OWES_FP" | "FP_OWES_PARTNER" | "SETTLED";
}>;

type MonthlySummary = Readonly<{
  currentMonth: string;
  current: {
    amountUsd: string | null;
    convertedAmountUsd?: string | null;
    missingRates?: readonly string[];
    currencies: readonly {
      currencyCode: string;
      amount: string;
      amountUsd?: string | null;
      unitsPerUsd?: string | null;
    }[];
  };
  overdueUsd: string;
  pendingClose?: readonly { billingMonth: string; currencyCode: string; amount: string }[];
  overdue: readonly {
    id: string;
    billingMonth: string;
    currencyCode: string;
    remainingUsd: string;
    remainingOriginal: string;
  }[];
}>;

type OverviewStats = Readonly<{ bookings: number; upcomingBookings: number;
  attentionBookings: number; products: number; recentItems: readonly BookingItem[];
  upcomingItems: readonly BookingItem[]; attentionItems: readonly BookingItem[] }>;

type NotificationFeed = Readonly<{
  rows: readonly { id: string; title: string; createdAt: string; readAt: string | null }[];
  unreadCount: number;
}>;


function PartnerStatusBadge({ status }: Readonly<{ status: PartnerStatus }>) {
  switch (status) {
    case "ACTIVE":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-2.5 py-0.5 text-xs font-semibold text-white shadow-xs">
          <span className="size-1.5 rounded-full bg-white animate-pulse" />
          <T source={"Active Agency"} />
        </span>
      );
    case "PENDING_REVIEW":
    case "CHANGES_REQUESTED":
      return (
        <Badge variant="outline" className="border-amber-500 text-amber-700 dark:text-amber-400 bg-amber-500/10 font-semibold">
          {<LocalizedCode value={status} />}
        </Badge>
      );
    case "SUSPENDED":
    case "REJECTED":
      return <Badge variant="destructive" className="font-semibold">{<LocalizedCode value={status} />}</Badge>;
    case "DRAFT":
    case "ARCHIVED":
      return <Badge variant="secondary" className="font-semibold">{<LocalizedCode value={status} />}</Badge>;
  }
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return uiDateTimeFormat(currentUiLocale(), { dateStyle: "medium" }).format(date);
}

function formatMonth(month: string, locale: string): string {
  const date = new Date(`${month}-01T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return month;
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function formatOverdueMonthList(months: readonly string[], locale: string): string {
  if (months.length === 0) return "";
  return months
    .map((m) => {
      const date = new Date(`${m}-01T12:00:00Z`);
      if (Number.isNaN(date.getTime())) return m;
    return new Intl.DateTimeFormat(locale, {
        month: "short",
        timeZone: "UTC",
      }).format(date);
    })
    .join(", ");
}

const dateOnly = (value: string | null) => value?.slice(0, 10) ?? "";

function cairoToday() {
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

async function readJson<Value>(response: Response): Promise<Value> {
  const value = await readApiData<Value>(response);
  const object = (item: unknown): item is Record<string, unknown> => Boolean(item && typeof item === "object" && !Array.isArray(item));
  const count = (item: unknown) => typeof item === "number" && Number.isInteger(item) && item >= 0;
  const booking = (item: unknown) => object(item) && ["id", "officialReference", "approvalStatus", "serviceDate"].every(key => typeof item[key] === "string");
  const valid = Array.isArray(value) ? value.every(item => object(item) && typeof item["currencyCode"] === "string" && typeof item["signedBalance"] === "string" && /^-?\d+(\.\d+)?$/.test(item["signedBalance"]) && ["PARTNER_OWES_FP", "FP_OWES_PARTNER", "SETTLED"].includes(String(item["direction"]))) : object(value) && (
    "currentMonth" in value ? typeof value["currentMonth"] === "string" && Array.isArray(value["overdue"]) &&
      object(value["current"]) && Array.isArray(value["current"]["currencies"]) :
    "upcomingBookings" in value ? ["bookings", "upcomingBookings", "attentionBookings", "products"].every(key => count(value[key])) && ["recentItems", "upcomingItems", "attentionItems"].every(key => Array.isArray(value[key]) && value[key].every(booking)) :
    "unreadCount" in value ? count(value["unreadCount"]) && Array.isArray(value["rows"]) && value["rows"].every(item => object(item) && typeof item["id"] === "string" && typeof item["title"] === "string") :
    typeof value["id"] === "string" && typeof value["legalName"] === "string" && (partnerStatuses as readonly string[]).includes(String(value["status"])));
  if (!valid) throw new Error("Some dashboard information could not be loaded. Refresh before relying on totals or balances.");
  return value;
}

export function PartnerCompanyOverview({ initialCompany }: Readonly<{ initialCompany: PartnerCompany | null }>) {
  const { t: translateUi, locale } = useLocalization();
  const [company, setCompany] = useState(initialCompany);
  const companyId = useRef(initialCompany?.id ?? null);
  const pendingRequest = useRef<AbortController | null>(null);
  const [stats, setStats] = useState<OverviewStats | null>(null);
  const [balances, setBalances] = useState<readonly BalanceItem[] | null>(null);
  const [monthly, setMonthly] = useState<MonthlySummary | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState<number | null>(null);
  type Section = "bookings" | "balances" | "settlement" | "notifications";
  const [unavailable, setUnavailable] = useState<ReadonlySet<Section>>(() => new Set());
  const bookings = stats?.recentItems ?? emptyBookings;
  const upcomingBookings = stats?.upcomingItems ?? emptyBookings;
  const attentionBookings = stats?.attentionItems ?? emptyBookings;

  const [bookingTab, setBookingTab] = useState<"UPCOMING" | "ALL" | "ATTENTION">("UPCOMING");
  const [isLoading, setIsLoading] = useState(!initialCompany);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [today, setToday] = useState(() => cairoToday());

  const loadAll = useCallback(async (refresh = false) => {
    pendingRequest.current?.abort();
    const controller = new AbortController();
    pendingRequest.current = controller;
    const options = { cache: "no-store", signal: controller.signal } as const;
    if (refresh) setIsRefreshing(true);
    else setIsLoading(true);
    setError(null);
    setUnavailable(new Set());

    async function loadSection<Value>(section: Section, url: string, receive: (value: Value) => void) {
      try {
        const value = await fetch(url, options).then(readJson<Value>);
        if (!controller.signal.aborted) receive(value);
      } catch {
        if (!controller.signal.aborted) setUnavailable(current => new Set(current).add(section));
      }
    }

    try {
      const companyData = await fetch("/api/partner/me", options).then(readJson<PartnerCompany>);
      if (controller.signal.aborted) return;
      if (companyId.current !== companyData.id || companyData.status !== "ACTIVE") {
        setStats(null);
        setBalances(null);
        setMonthly(null);
        setUnreadNotifications(null);
      }
      companyId.current = companyData.id;
      setCompany(companyData);
      setIsLoading(false);
      if (companyData.status !== "ACTIVE") return;

      await Promise.all([
        loadSection<OverviewStats>("bookings", "/api/partner/overview", setStats),
        loadSection<readonly BalanceItem[]>("balances", "/api/partner/bookings/partner-balances", setBalances),
        loadSection<NotificationFeed>("notifications", "/api/notifications?unreadOnly=true", value => setUnreadNotifications(value.unreadCount)),
        loadSection<MonthlySummary>("settlement", "/api/partner/bookings/monthly-summary", setMonthly),
      ]);
    } catch (caught) {
      if (!controller.signal.aborted) setError(requestErrorMessage(caught, "Unable to load partner dashboard."));
    } finally {
      if (!controller.signal.aborted) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      const nextDay = cairoToday();
      if (nextDay !== today) {
        setToday(nextDay);
        void loadAll(true);
      }
    }, 10000);
    return () => clearInterval(timer);
  }, [today, loadAll]);

  useEffect(() => {
    void loadAll(Boolean(initialCompany));
    return () => pendingRequest.current?.abort();
  }, [initialCompany, loadAll]);

  function handleCopy(text: string) {
    void navigator.clipboard.writeText(text);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  }

  const displayedBookings = useMemo(() => {
    if (bookingTab === "UPCOMING") return upcomingBookings;
    if (bookingTab === "ATTENTION") return attentionBookings;
    return bookings;
  }, [bookingTab, upcomingBookings, attentionBookings, bookings]);
  const displayedBookingCount = bookingTab === "UPCOMING" ? stats?.upcomingBookings ?? upcomingBookings.length
    : bookingTab === "ATTENTION" ? stats?.attentionBookings ?? attentionBookings.length
    : stats?.bookings ?? bookings.length;

  const monthlyMetrics = useMemo(() => {
    const dueMonth = monthly?.currentMonth ?? today.slice(0, 7);
    const current = monthly?.current;
    const currencies = current?.currencies ?? [];
    const singleCurrency = currencies.length === 1 ? currencies[0] : undefined;
    const missing = currencies.filter(row => current?.missingRates?.includes(row.currencyCode) || row.amountUsd === null);
    const isPartialConversion = currencies.length > 1 && missing.length > 0 && currencies.some(row => row.amountUsd != null);
    const currentAmount = singleCurrency?.amount ?? current?.amountUsd ?? (isPartialConversion ? current?.convertedAmountUsd : null);
    const currentCurrency = singleCurrency?.currencyCode ?? "USD";
    const formatter = new Intl.NumberFormat(currentUiLocale(), {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    const formattedDueAmount = currentAmount == null ? null : formatter.format(Number(currentAmount));
    const nativeAmounts = missing.map(row => `${formatter.format(Number(row.amount))} ${row.currencyCode}`).join(", ");
    const pendingMonths = formatOverdueMonthList([...new Set(monthly?.pendingClose?.map(row => row.billingMonth) ?? [])].sort(), locale);

    const hasOverdue = monthly ? (Number(monthly.overdueUsd) > 0 || monthly.overdue.length > 0) : false;
    const overdueMonths = monthly
      ? Array.from(new Set(monthly.overdue.map((o) => o.billingMonth))).sort()
      : [];
    const overdueMonthsText = formatOverdueMonthList(overdueMonths, locale);

    let formattedOverdueText = "";
    if (monthly && hasOverdue) {
      const firstCur = monthly.overdue[0]?.currencyCode;
      const allSame = firstCur && monthly.overdue.every((o) => o.currencyCode === firstCur);
      if (allSame && firstCur) {
        const sumOrig = monthly.overdue.reduce((acc, o) => acc + (Number(o.remainingOriginal) || 0), 0);
        formattedOverdueText = `${formatter.format(sumOrig)} ${firstCur}`;
      } else {
        formattedOverdueText = `${formatter.format(Number(monthly.overdueUsd) || 0)} USD`;
      }
    }

    const dueMonthLabel = formatMonth(dueMonth, locale);

    return {
      dueMonthLabel,
      currentCurrency,
      formattedDueAmount,
      hasOverdue,
      formattedOverdueText,
      overdueMonthsText,
      isPartialConversion,
      missingRates: missing.map(row => row.currencyCode).join(", "),
      nativeAmounts: singleCurrency ? "" : nativeAmounts,
      pendingMonths,
    };
  }, [monthly, today, locale]);

  if (isLoading) {
    return <DashboardSkeleton />;
  }

  if (error || !company) {
    return (
      <Card className="border-destructive/30 bg-destructive/5 shadow-sm rounded-2xl overflow-hidden animate-in fade-in duration-300">
        <CardContent className="flex min-h-80 flex-col items-center justify-center p-8 text-center">
          <TriangleAlert className="mb-3 size-9 text-destructive" aria-hidden="true" />
          <p className="font-bold text-destructive text-base"><T source={"Partner Portal Could Not Load"} /></p>
          <p className="mt-1.5 max-w-md text-xs text-muted-foreground">
            {error ?? <T source={"No partner company was returned."} />}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-4 gap-2 rounded-xl active:scale-95 transition-all"
            onClick={() => void loadAll()}
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            <span><T source={"Try Again"} /></span>
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (company.status !== "ACTIVE") {
    return (
      <PartnerPendingApprovalState
        feature="overview"
        company={company}
        onRefresh={() => loadAll(true)}
        isRefreshing={isRefreshing}
      />
    );
  }

  const companyName = company.displayName ?? company.legalName;
  const unread = unreadNotifications ?? 0;
  const nextDepartures = upcomingBookings.filter(booking => dateOnly(booking.serviceDate) === today).length;
  const eyebrow = "text-[11px] font-bold uppercase tracking-[0.25em] text-[#8a6d1f] dark:text-[#d4af37]";
  const panel = "overflow-hidden rounded-2xl bg-card shadow-sm ring-1 ring-[#e5e0d2] dark:ring-white/10";
  const headline = "text-xl sm:text-2xl font-black uppercase leading-tight tracking-tight text-[#0b1329] after:mt-2 after:block after:h-1 after:w-12 after:rounded-full after:bg-[#d4af37] dark:text-white";
  const tabs = [
    { key: "UPCOMING", label: "Upcoming", count: stats?.upcomingBookings ?? upcomingBookings.length },
    { key: "ATTENTION", label: "In Review", count: stats?.attentionBookings ?? attentionBookings.length },
    { key: "ALL", label: "All", count: stats?.bookings ?? bookings.length },
  ] as const;
  const workspaces = [
    {
      title: "Experience Catalog",
      href: "/partner/products",
      description: "Browse excursions, multilingual descriptions, and your net prices.",
      icon: Compass,
      badge: stats ? `${stats.products} Tours` : "—",
    },
    {
      title: "Bookings & Drafts",
      href: "/partner/bookings",
      description: "Create draft bookings, check passport requirements, and manage reservations.",
      icon: CalendarCheck2,
      badge: stats ? `${stats.bookings} Bookings` : "—",
    },
    {
      title: "Financial Ledger",
      href: "/partner/finance",
      description: "Audit trail of immutable transaction movements, deposits, and payouts.",
      icon: WalletCards,
      badge: "Ledger",
    },
    {
      title: "Settlement Statements",
      href: "/partner/statements",
      description: "Review issued monthly statements, accept settlements, or raise disputes.",
      icon: FileSpreadsheet,
      badge: "Monthly Closures",
    },
    {
      title: "Activity & Notifications",
      href: "/partner/notifications",
      description: "Live operational updates for pickups, booking approvals, and statements.",
      icon: Bell,
      badge: unreadNotifications === null ? "—" : unread > 0 ? `${unread} Unread` : "Clean",
      highlight: unread > 0,
    },
  ];

  return (
    <div className="space-y-10 lg:space-y-14">
      {/* Agency banner, in the navy and gold style of the public site */}
      <section className="relative isolate overflow-hidden rounded-3xl bg-[#132448] text-white shadow-xl shadow-[#0b1329]/10 border border-[#d4af37]/30 transition-colors duration-300 dark:bg-[#070c1a] dark:border-[#d4af37]/30">
        <DashboardScenicPhoto />
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10 bg-gradient-to-r from-[#0e1c3b]/85 via-[#152952]/70 to-[#1b3366]/30 transition-all duration-300 dark:from-[#050914]/90 dark:via-[#070d1e]/60 dark:to-[#0a142c]/15 rtl:bg-gradient-to-l"
        />

        <div className="flex flex-col gap-8 px-6 pb-20 pt-10 sm:px-10 sm:pt-12 xl:flex-row xl:items-end xl:justify-between lg:px-12 lg:pb-24">
          <div className="min-w-0 space-y-4 [overflow-wrap:anywhere]">
            <p className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.3em] text-[#d4af37]">
              <Building2 className="size-3.5" aria-hidden="true" /><T source={"Partner Portal"} />
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="min-w-0 text-3xl font-black uppercase leading-tight tracking-tight sm:text-4xl lg:text-5xl">{companyName}</h1>
              <PartnerStatusBadge status={company.status} />
            </div>

            {company.displayName && company.legalName !== company.displayName && (
              <p className="flex items-center gap-1.5 text-sm text-white/70">
                <T source={"Legal Entity:"} />
                <span className="font-semibold text-white">{company.legalName}</span>
              </p>
            )}

            <div className="flex flex-col items-start gap-2 text-xs text-white/70 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 font-mono ring-1 ring-white/15">
                <span><T source={"ID:"} /></span>
                <span className="font-semibold text-white">{company.id.slice(0, 8)}...</span>
                <button
                  type="button"
                  onClick={() => handleCopy(company.id)}
                  className="inline-flex size-5 items-center justify-center rounded-full text-white/70 transition-colors hover:bg-white/15 hover:text-white"
                  title={translateUi("Copy full Partner ID")}
                >
                  {copiedId ? <Check className="size-3 text-emerald-400" /> : <Copy className="size-3" />}
                </button>
              </span>
              <span className="inline-flex items-center gap-1">
                <span><T source={"Partner since"} /></span>
                <span className="inline-flex w-[11ch] shrink-0 items-center whitespace-nowrap font-medium tabular-nums text-white">
                  {company.createdAt
                    ? formatDate(company.createdAt)
                    : <span data-slot="skeleton" aria-hidden="true" className="h-3 w-full rounded-lg bg-white/15" />}
                </span>
              </span>
              <span className="inline-flex items-center gap-2 rounded-full bg-emerald-400/10 px-3 py-1 font-semibold text-emerald-300 ring-1 ring-emerald-400/25">
                <StatusBeacon status="emerald" size="sm" />
                <span><T source={"Cairo Live:"} /> {today}</span>
              </span>
            </div>
          </div>

          {/* Quick actions: two equal buttons in one row */}
          <div className="grid w-full grid-cols-1 sm:grid-cols-2 gap-3 xl:w-[28rem] xl:shrink-0">
            <Link href="/partner/products"
              className="inline-flex h-12 w-full items-center justify-center gap-2 whitespace-nowrap rounded-full bg-white/5 px-5 text-sm font-semibold text-white ring-1 ring-white/35 backdrop-blur-sm transition hover:bg-white/15 active:scale-95">
              <Compass className="size-4 text-[#e6c55a]" />
              <span><T source={"Browse Tours"} /></span>
            </Link>
            <Link href="/partner/bookings"
              className="fp-primary-action inline-flex h-12 w-full items-center justify-center gap-2 whitespace-nowrap rounded-full px-5 text-sm font-bold shadow-lg transition active:scale-95">
              <Plus className="size-4" />
              <span><T source={"New Reservation"} /></span>
            </Link>
          </div>
        </div>
      </section>

      {/* Key figures: one calm strip overlapping the banner */}
      <section className={`relative z-10 mx-3 !-mt-[5.5rem] grid min-w-0 grid-cols-1 sm:mx-6 sm:grid-cols-2 lg:!-mt-[6.5rem] xl:grid-cols-4 ${panel} shadow-lg`}>
        <Link href="/partner/bookings" className="group block border-b border-[#e5e0d2] px-6 py-5 transition hover:bg-[#f8f6f0] sm:border-e xl:border-b-0 dark:border-white/10 dark:hover:bg-white/5">
          <p className={eyebrow}><T source={"Total Bookings"} /></p>
          <div className="mt-2 flex min-h-9 items-center text-3xl font-extrabold tracking-tight text-[#0b1329] dark:text-white">
            {stats ? <NumberTicker value={stats.bookings} delay={0.1} /> : unavailable.has("bookings") ? "—" : <Skeleton className="inline-block h-7 w-12" />}
          </div>
          <p className="mt-1 flex items-center justify-between text-xs text-[#5a6378] dark:text-white/60">
            {stats && <span>{stats.upcomingBookings}{" "}<T source={"upcoming ·"} />{" "}{stats.attentionBookings}{" "}<T source={"review"} /></span>}
            <ArrowRight className="size-4 transition group-hover:translate-x-0.5 group-hover:text-[#8a6d1f] rtl:rotate-180" />
          </p>
        </Link>

        <Link
          href="/partner/finance"
          className="group block border-b border-[#e5e0d2] px-6 py-5 transition hover:bg-[#f8f6f0] xl:border-b-0 xl:border-e dark:border-white/10 dark:hover:bg-white/5"
        >
          <p className={eyebrow}><T source={"Monthly Settlement"} /></p>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <div className="flex items-baseline gap-1.5 flex-wrap">
              <div className="min-h-8 font-mono text-2xl font-extrabold tracking-tight text-[#0b1329] dark:text-white">
                {monthlyMetrics.formattedDueAmount !== null ? (
                  <T source="{value0} {value1}" values={{ value0: monthlyMetrics.formattedDueAmount, value1: monthlyMetrics.currentCurrency }} />
                ) : monthly ? <T source="USD total unavailable" /> : unavailable.has("settlement") ? <T source="Settlement unavailable" /> : <Skeleton className="inline-block h-6 w-24" />}
              </div>
              {monthlyMetrics.isPartialConversion && (
                <span className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                  <T source={"(partial FX)"} />
                </span>
              )}
            </div>
            <span className="shrink-0 text-xs font-semibold text-[#8a6d1f] dark:text-[#d4af37]">
              {monthlyMetrics.dueMonthLabel}
            </span>
          </div>
          {monthlyMetrics.missingRates && (
            <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
              <T
                source={"Missing rates for: {currencies}"}
                values={{ currencies: monthlyMetrics.missingRates }}
              />
            </p>
          )}
          {monthlyMetrics.nativeAmounts && (
            <p className="mt-1 text-xs text-foreground"><bdi>{monthlyMetrics.nativeAmounts}</bdi></p>
          )}
          <div className="mt-1 flex items-center justify-between text-xs">
            <div className="min-w-0 space-y-1">
            {monthlyMetrics.hasOverdue && (
              <span className="flex min-w-0 items-center gap-1.5 font-medium text-amber-700 dark:text-amber-400">
                <span className="size-1.5 shrink-0 rounded-full bg-amber-500" />
                <span className="truncate">
                  <T source={"Overdue"} />:{" "}
                  <span className="font-semibold">{monthlyMetrics.formattedOverdueText}</span>
                  {monthlyMetrics.overdueMonthsText ? <T source={"({value0})"} values={{ value0: (monthlyMetrics.overdueMonthsText) }} /> : ""}
                </span>
              </span>
            )}
            {monthlyMetrics.pendingMonths && (
              <p className="font-medium text-amber-700 dark:text-amber-400">
                <T source="Awaiting month-end close ({months})" values={{ months: monthlyMetrics.pendingMonths }} />
              </p>
            )}
            {monthly && !monthlyMetrics.hasOverdue && !monthlyMetrics.pendingMonths && (
              <span className="flex min-w-0 items-center gap-1.5 text-xs text-[#5a6378] dark:text-white/60">
                <span className="size-1.5 shrink-0 rounded-full bg-emerald-500" />
                <span className="truncate"><T source={"No overdue · All prior cycles settled"} /></span>
              </span>
            )}
            </div>
            <ArrowRight className="size-4 shrink-0 text-[#5a6378] transition group-hover:translate-x-0.5 group-hover:text-[#8a6d1f] rtl:rotate-180" />
          </div>
        </Link>

        <Link href="/partner/products" className="group block border-b border-[#e5e0d2] px-6 py-5 transition hover:bg-[#f8f6f0] sm:border-b-0 sm:border-e dark:border-white/10 dark:hover:bg-white/5">
          <p className={eyebrow}><T source={"Bookable Experiences"} /></p>
          <div className="mt-2 flex min-h-9 items-center text-3xl font-extrabold tracking-tight text-[#0b1329] dark:text-white">
            {stats ? <NumberTicker value={stats.products} delay={0.2} /> : unavailable.has("bookings") ? "—" : <Skeleton className="inline-block h-7 w-12" />}
          </div>
          <p className="mt-1 flex items-center justify-between text-xs text-[#5a6378] dark:text-white/60">
            <span><T source={"Published tours with net rates"} /></span>
            <ArrowRight className="size-4 transition group-hover:translate-x-0.5 group-hover:text-[#8a6d1f] rtl:rotate-180" />
          </p>
        </Link>

        <Link href="/partner/notifications" className="group block px-6 py-5 transition hover:bg-[#f8f6f0] dark:hover:bg-white/5">
          <p className={eyebrow}><T source={"Alerts & Dispatches"} /></p>
          <div className="mt-2 flex min-h-9 items-center text-3xl font-extrabold tracking-tight text-[#0b1329] dark:text-white">
            {unreadNotifications !== null ? <NumberTicker value={unread} delay={0.3} /> : unavailable.has("notifications") ? "—" : <Skeleton className="inline-block h-7 w-12" />}
          </div>
          <p className="mt-1 flex items-center justify-between text-xs text-[#5a6378] dark:text-white/60">
            <span>{unreadNotifications === 0 ? <T source={"All dispatches acknowledged"} /> : <T source={"Unread operational updates"} />}</span>
            <ArrowRight className="size-4 transition group-hover:translate-x-0.5 group-hover:text-[#8a6d1f] rtl:rotate-180" />
          </p>
        </Link>
      </section>

      {unavailable.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 text-sm">
          <p role="status"><T source="Some dashboard information could not be loaded. Refresh before relying on totals or balances." /></p>
          <Button type="button" variant="outline" size="sm" disabled={isRefreshing} onClick={() => void loadAll(true)}>
            <T source="Try Again" />
          </Button>
        </div>
      )}

      <div className="grid min-w-0 grid-cols-1 gap-8 xl:grid-cols-[minmax(0,1.5fr)_minmax(320px,1fr)]">
        {/* Bookings and departures: stretches to the height of the right-hand column */}
        <section className="flex min-w-0 flex-col">
          <div className="mb-5 flex flex-col gap-4 border-b border-[#e5e0d2] pb-4 sm:flex-row sm:items-center sm:justify-between dark:border-white/10">
            <div className="min-w-0">
              <h2 className={headline}><T source={"Your Bookings & Tour Time Slots"} /></h2>
            </div>
            <div
              role="tablist"
              aria-label={translateUi("Booking filters")}
              className="inline-flex min-w-0 max-w-full flex-nowrap items-center gap-1 sm:gap-1.5 rounded-2xl bg-[#e5e0d2]/50 p-1 sm:p-1.5 ring-1 ring-[#e5e0d2] shrink-0 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden dark:bg-white/5 dark:ring-white/10"
            >
              {tabs.map((tab) => {
                const isSelected = bookingTab === tab.key;
                const isAttention = tab.key === "ATTENTION" && tab.count > 0;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setBookingTab(tab.key)}
                    className={`group relative flex shrink-0 whitespace-nowrap items-center gap-1.5 sm:gap-2 rounded-xl px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-xs sm:text-sm font-bold transition-all ${
                      isSelected
                        ? "bg-white text-[#0b1329] shadow-xs dark:bg-[#0b1329] dark:text-white ring-1 ring-black/5 dark:ring-white/15"
                        : "text-[#5a6378] hover:bg-white/60 hover:text-[#0b1329] dark:text-white/60 dark:hover:bg-white/5 dark:hover:text-white"
                    }`}
                  >
                    <span><T source={tab.label} /></span>
                    <span
                      className={`inline-flex items-center justify-center rounded-full px-1.5 sm:px-2 py-0.5 text-xs tabular-nums transition-colors ${
                        isSelected
                          ? isAttention
                            ? "bg-amber-500/20 text-amber-900 dark:bg-amber-400/25 dark:text-amber-300 font-extrabold ring-1 ring-amber-500/30"
                            : "bg-[#0b1329]/10 text-[#0b1329] dark:bg-white/20 dark:text-white font-extrabold"
                          : isAttention
                          ? "bg-amber-500/20 text-amber-800 dark:bg-amber-400/25 dark:text-amber-300 font-bold"
                          : "bg-black/5 text-[#5a6378] dark:bg-white/10 dark:text-white/60"
                      }`}
                    >
                      {stats ? tab.count : "—"}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {!stats ? (
            <div className={`min-h-56 p-6 ${panel}`} aria-busy={!unavailable.has("bookings")}>
              {unavailable.has("bookings") ? <T source="Unable to load dashboard totals." /> : (
                <div className="space-y-3">
                  <span className="sr-only" role="status"><T source="Loading bookings…" /></span>
                  {Array.from({ length: 3 }, (_, index) => <Skeleton key={index} className="h-12 w-full rounded-xl" />)}
                </div>
              )}
            </div>
          ) : displayedBookings.length === 0 ? (
            <div className={`flex flex-1 flex-col items-center justify-center px-6 py-14 text-center ${panel}`}>
              <span className="grid size-14 place-items-center rounded-full bg-[#d4af37]/15 text-[#8a6d1f] dark:text-[#d4af37]">
                <Calendar className="size-6" />
              </span>
              <p className="mt-4 text-lg font-bold text-[#0b1329] dark:text-white">
                {bookingTab === "UPCOMING"
                  ? <T source={"No upcoming tour time slots scheduled"} />
                  : bookingTab === "ATTENTION"
                  ? <T source={"No bookings currently require partner revision"} />
                  : <T source={"No reservations on record yet"} />}
              </p>
              <p className="mt-1 max-w-sm text-sm text-[#5a6378] dark:text-white/65">
                <T source={"Create a new booking draft to hold capacity and receive instant B2B quotation."} />
              </p>
              <Link href="/partner/bookings"
                className="fp-primary-action mt-6 inline-flex h-11 items-center gap-2 rounded-full px-6 text-sm font-bold shadow-md transition hover:bg-[#c29d2b]">
                <Plus className="size-4" />
                <span><T source={"Create New Booking"} /></span>
              </Link>
            </div>
          ) : (
            <div className={`flex flex-1 flex-col ${panel}`}>
              <ul className="flex-1 divide-y divide-[#e5e0d2] dark:divide-white/10">
                {displayedBookings.slice(0, 12).map((item) => {
                  const isToday = dateOnly(item.serviceDate) === today;
                  const adultCount = item.adultCount ?? 0;
                  const childCount = item.childCount ?? 0;
                  const infantCount = item.infantCount ?? 0;
                  const totalPax = adultCount + childCount + infantCount;
                  return (
                    <li key={item.id}>
                      <Link
                        href={`/partner/bookings?bookingId=${encodeURIComponent(item.id)}`}
                        className="group flex flex-col gap-3 px-5 py-3.5 transition-colors hover:bg-[#f8f6f0]/70 sm:flex-row sm:items-center sm:gap-6 dark:hover:bg-white/[0.03]"
                      >
                        {/* 1. Date & Departure Time */}
                        <div className="flex shrink-0 sm:w-28 flex-row sm:flex-col items-center sm:items-start justify-between sm:justify-center gap-1">
                          <p className="text-xs font-bold text-[#0b1329] dark:text-white tabular-nums tracking-tight">
                            {displayDate(dateOnly(item.serviceDate))}
                          </p>
                          {item.departureLocalTime ? (
                            <p className="flex items-center gap-1 text-[11px] font-medium text-[#5a6378] dark:text-white/60 tabular-nums">
                              <Clock className="size-3 text-[#8a6d1f] dark:text-[#d4af37] shrink-0" />
                              <span>{item.departureLocalTime}</span>
                            </p>
                          ) : null}
                        </div>

                        {/* 2. Tour Title & Clean Secondary Metadata */}
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="truncate text-sm font-bold text-[#0b1329] transition-colors group-hover:text-[#8a6d1f] dark:text-white dark:group-hover:text-[#d4af37]">
                            {item.productName || item.officialReference}
                          </p>
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#5a6378] dark:text-white/60">
                            <span className="font-mono text-[11px] font-semibold text-[#8a6d1f] dark:text-[#d4af37]">
                              {item.officialReference}
                            </span>
                            <span className="text-[#d8d3c5] dark:text-white/20" aria-hidden="true">•</span>
                            <span className="inline-flex items-center gap-1.5 font-medium">
                              <Users className="size-3.5 text-[#8a6d1f] dark:text-[#d4af37] shrink-0" />
                              <span className="font-semibold text-[#0b1329] dark:text-white">{totalPax} <T source={"Pax"} /></span>
                              <span className="text-[#7d8699] dark:text-white/50 text-[11px] tabular-nums">
                                ({adultCount} <T source={"AD"} />{childCount > 0 ? <>, {childCount} <T source={"CH"} /></> : null}{infantCount > 0 ? <>, {infantCount} <T source={"INF"} /></> : null})
                              </span>
                            </span>
                            {item.leadGuestName ? (
                              <>
                                <span className="text-[#d8d3c5] dark:text-white/20" aria-hidden="true">•</span>
                                <span className="truncate max-w-[150px] font-medium text-[#4b5568] dark:text-white/70">
                                  {item.leadGuestName}
                                </span>
                              </>
                            ) : null}
                          </div>
                        </div>

                        {/* 3. Status Badges & Smooth Action */}
                        <div className="flex shrink-0 flex-wrap items-center justify-between sm:justify-end gap-2.5 sm:gap-3 pt-1 sm:pt-0">
                          {isToday && (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 border border-amber-500/25 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                              <span className="size-1.5 rounded-full bg-amber-500 animate-pulse" />
                              <T source={"Departs Today"} />
                            </span>
                          )}
                          <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold border ${
                            item.approvalStatus === "CONFIRMED"
                              ? "bg-emerald-500/10 text-emerald-700 border-emerald-500/25 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30"
                              : item.approvalStatus === "CHANGES_REQUESTED"
                              ? "bg-rose-500/10 text-rose-700 border-rose-500/25 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30"
                              : item.approvalStatus === "RESUBMITTED" || item.approvalStatus === "UNDER_REVIEW" || item.approvalStatus === "PENDING_REVIEW"
                              ? "bg-amber-500/10 text-amber-800 border-amber-500/25 dark:bg-amber-400/15 dark:text-amber-300 dark:border-amber-400/30"
                              : "bg-[#0b1329]/5 text-[#5a6378] border-[#e5e0d2] dark:bg-white/10 dark:text-white/70 dark:border-white/10"
                          }`}>
                            {localizedCode(item.approvalStatus, translateUi)}
                          </span>
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs font-bold text-[#0b1329] shadow-xs ring-1 ring-black/5 transition dark:bg-[#0b1329] dark:text-white dark:ring-white/15 group-hover:bg-[#d4af37] group-hover:text-[#0b1329] group-hover:ring-[#d4af37]">
                            <Eye className="size-3.5" />
                            <span><T source={"View Details"} /></span>
                          </span>
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
              {displayedBookingCount > displayedBookings.length && (
                <Link
                  href={
                    bookingTab === "ATTENTION"
                      ? "/partner/bookings?status=CHANGES_REQUESTED"
                      : bookingTab === "UPCOMING"
                      ? "/partner/bookings?status=CONFIRMED"
                      : "/partner/bookings"
                  }
                  className="flex items-center justify-center gap-1.5 border-t border-[#e5e0d2] px-5 py-3.5 text-sm font-semibold text-[#0b1329] hover:bg-[#f8f6f0] dark:border-white/10 dark:text-[#e6c55a] dark:hover:bg-white/5">
                  <span><T source={"View all"} />{" "}{displayedBookingCount}{" "}<T source={"reservations"} /></span>
                  <ArrowRight className="size-3.5 rtl:rotate-180" />
                </Link>
              )}
            </div>
          )}
        </section>

        {/* Money and shortcuts: also stretches, so both columns end on the same line */}
        <div className="flex min-w-0 flex-col gap-6">
          <section className="rounded-2xl border border-[#d4af37]/40 bg-gradient-to-br from-white via-[#faf6eb] to-[#f4ebd6] p-6 text-[#0b1329] shadow-sm sm:p-7 dark:border-transparent dark:bg-none dark:bg-[#0b1329] dark:text-white dark:shadow-xl dark:shadow-[#0b1329]/10">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-xl font-black uppercase tracking-tight text-[#0b1329] after:mt-2 after:block after:h-1 after:w-10 after:rounded-full after:bg-[#d4af37] dark:text-white">
                <T source={"Financial Position"} />
              </h2>
              <Link href="/partner/finance" className="inline-flex items-center gap-1 text-xs font-semibold text-[#856313] hover:text-[#0b1329] dark:text-white/75 dark:hover:text-[#e6c55a]">
                <span><T source={"Ledger"} /></span>
                <ArrowRight className="size-3.5 rtl:rotate-180" />
              </Link>
            </div>
            <p className="mt-3 text-xs text-[#5a6378] dark:text-white/60"><T source={"Real-time settlement balances posted from confirmed reservations and payments."} /></p>

            {balances === null ? (
              <div className="mt-4 space-y-2" aria-busy={!unavailable.has("balances")}>
                {unavailable.has("balances") ? <T source="Balances unavailable" /> : <Skeleton className="h-12 w-full rounded-xl" />}
              </div>
            ) : balances.length === 0 ? (
              <div className="mt-5 rounded-xl bg-white/70 p-5 text-center text-xs dark:bg-white/5">
                <p className="font-bold text-[#0b1329] dark:text-white"><T source={"No active ledger balances"} /></p>
                <p className="mt-1 text-[#5a6378] dark:text-white/60"><T source={"Balances appear once your bookings are confirmed."} /></p>
              </div>
            ) : (
              <ul className="mt-4 divide-y divide-[#e5e0d2] dark:divide-white/10">
                {balances.map((b) => (
                  <li key={b.currencyCode} className="flex items-center justify-between gap-3 py-3.5">
                    <div>
                      <p className="font-mono text-xl font-extrabold tracking-tight text-[#856313] dark:text-[#e6c55a]">
                        {b.displayAmount} <span className="text-sm font-semibold text-[#5a6378] dark:text-white/60">{b.currencyCode}</span>
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#5a6378] dark:text-white/60">
                        {b.direction === "PARTNER_OWES_FP"
                          ? <T source={"Owed to Fourth Piramida"} />
                          : b.direction === "FP_OWES_PARTNER"
                          ? <T source={"Credit with Fourth Piramida"} />
                          : <T source={"Settled Balance"} />}
                      </p>
                    </div>
                    <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${b.direction === "PARTNER_OWES_FP"
                      ? "bg-[#d4af37]/20 text-[#856313] dark:text-[#e6c55a]"
                      : b.direction === "FP_OWES_PARTNER"
                      ? "bg-emerald-500/15 text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-300"
                      : "bg-[#f1ede3] text-[#5a6378] dark:bg-white/10 dark:text-white/70"}`}>
                      {b.direction === "PARTNER_OWES_FP"
                        ? <T source={"Payable"} />
                        : b.direction === "FP_OWES_PARTNER"
                        ? <T source={"Credit"} />
                        : <T source={"Settled"} />}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            <Link href="/partner/statements"
              className="mt-4 inline-flex h-10 w-full items-center justify-center gap-2 rounded-full border border-[#0b1329]/15 bg-white text-sm font-semibold text-[#0b1329] shadow-xs transition hover:bg-[#faf6eb] hover:border-[#d4af37] dark:border-transparent dark:ring-1 dark:ring-white/25 dark:bg-transparent dark:text-white dark:hover:bg-white/10">
              <FileSpreadsheet className="size-4 text-[#856313] dark:text-[#e6c55a]" />
              <span><T source={"View Periodic Statements"} /></span>
            </Link>
          </section>

          <section className={`flex flex-1 flex-col ${panel}`}>
            <div className="border-b border-[#e5e0d2] px-5 py-5 dark:border-white/10">
              <h2 className="text-xl font-black uppercase tracking-tight text-[#0b1329] after:mt-2 after:block after:h-1 after:w-10 after:rounded-full after:bg-[#d4af37] dark:text-white"><T source={"Operational Priorities"} /></h2>
              <p className="mt-3 text-xs text-[#5a6378] dark:text-white/60"><T source={"Live attention items, today's operations, and quick booking access."} /></p>
            </div>
            <ul className="flex flex-1 flex-col divide-y divide-[#e5e0d2] dark:divide-white/10">
              {stats && <>
              {/* Priority 1: Review Queue */}
              <li className="flex flex-1">
                <Link href={stats && stats.attentionBookings > 0 ? "/partner/bookings?status=CHANGES_REQUESTED" : "/partner/bookings"}
                  className="group flex w-full items-center gap-3.5 px-5 py-4 transition hover:bg-[#f8f6f0] dark:hover:bg-white/5">
                  <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${
                    stats && stats.attentionBookings > 0
                      ? "bg-amber-500/15 text-amber-700 dark:bg-amber-400/20 dark:text-amber-300 ring-1 ring-amber-500/30"
                      : "bg-emerald-500/10 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-400 ring-1 ring-emerald-500/20"
                  }`}>
                    {stats && stats.attentionBookings > 0 ? <AlertCircle className="size-5" /> : <CheckCircle2 className="size-5" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold text-[#0b1329] group-hover:text-[#8a6d1f] dark:text-white">
                      {stats && stats.attentionBookings > 0 ? <T source={"Bookings Awaiting Review"} /> : <T source={"Booking Queue Clear"} />}
                    </span>
                    <span className="block truncate text-xs text-[#5a6378] dark:text-white/60">
                      {stats && stats.attentionBookings > 0
                        ? <T source="{count} reservations require agency confirmation or revision" values={{ count: stats.attentionBookings }} />
                        : <T source={"All reservations are confirmed and up to date"} />}
                    </span>
                  </span>
                  <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                    stats && stats.attentionBookings > 0
                      ? "bg-amber-500/20 text-amber-900 dark:bg-amber-400/25 dark:text-amber-300 ring-1 ring-amber-500/30"
                      : "bg-emerald-500/15 text-emerald-800 dark:bg-emerald-400/20 dark:text-emerald-300"
                  }`}>
                    {stats && stats.attentionBookings > 0 ? <T source={"Action Required"} /> : <T source={"Clear"} />}
                  </span>
                </Link>
              </li>

              {/* Priority 2: Today's Departures */}
              <li className="flex flex-1">
                <Link href={`/partner/bookings?serviceFrom=${today}&serviceTo=${today}`}
                  className="group flex w-full items-center gap-3.5 px-5 py-4 transition hover:bg-[#f8f6f0] dark:hover:bg-white/5">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#d4af37]/15 text-[#8a6d1f] ring-1 ring-[#d4af37]/30 dark:text-[#e6c55a]">
                    <Clock className="size-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold text-[#0b1329] group-hover:text-[#8a6d1f] dark:text-white"><T source={"Today's Tour Departures"} /></span>
                    <span className="block truncate text-xs text-[#5a6378] dark:text-white/60">
                      {nextDepartures > 0
                        ? <T source="{count} active departures scheduled for today" values={{ count: nextDepartures }} />
                        : <T source={"Passenger pickups & active tour slots"} />}
                    </span>
                  </span>
                  <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                    nextDepartures > 0
                      ? "bg-[#d4af37]/20 text-[#856313] dark:text-[#e6c55a] ring-1 ring-[#d4af37]/35"
                      : "bg-[#f1ede3] text-[#5a6378] dark:bg-white/10 dark:text-white/70"
                  }`}>
                    {nextDepartures > 0
                      ? <T source={"Active Today"} />
                      : <T source={"No Departures"} />}
                  </span>
                </Link>
              </li>
              </>}

              {/* Priority 3: Dispatches & Alerts */}
              {unreadNotifications !== null && <li className="flex flex-1">
                <Link href="/partner/notifications"
                  className="group flex w-full items-center gap-3.5 px-5 py-4 transition hover:bg-[#f8f6f0] dark:hover:bg-white/5">
                  <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${
                    unread > 0
                      ? "bg-[#d4af37]/20 text-[#8a6d1f] ring-1 ring-[#d4af37]/40 dark:text-[#e6c55a]"
                      : "bg-[#f1ede3] text-[#5a6378] dark:bg-white/10 dark:text-white/60"
                  }`}>
                    <Bell className="size-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold text-[#0b1329] group-hover:text-[#8a6d1f] dark:text-white"><T source={"Operational Dispatches"} /></span>
                    <span className="block truncate text-xs text-[#5a6378] dark:text-white/60">
                      {unread > 0
                        ? <T source="{count} unread notifications from Fourth Piramida" values={{ count: unread }} />
                        : <T source={"All operational updates acknowledged"} />}
                    </span>
                  </span>
                  <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                    unread > 0
                      ? "bg-[#d4af37]/20 text-[#8a6d1f] dark:text-[#e6c55a]"
                      : "bg-[#f1ede3] text-[#5a6378] dark:bg-white/10 dark:text-white/70"
                  }`}>
                    {unread > 0 ? <T source="{count} Unread" values={{ count: unread }} /> : <T source={"All Read"} />}
                  </span>
                </Link>
              </li>}
            </ul>

            <div className="border-t border-[#e5e0d2] p-4 dark:border-white/10">
              <Link href="/partner/bookings"
                className="fp-primary-action inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold shadow-md transition hover:bg-[#c29d2b] active:scale-95">
                <Plus className="size-4" />
                <span><T source={"Create New Booking"} /></span>
              </Link>
            </div>
          </section>
        </div>
      </div>

      <PartnerWeekStrip />
    </div>
  );
}
