"use client";
import { displayDate } from "@/lib/date-display";

import { uiDateTimeFormat } from "@/lib/locale-format";

import { requestErrorMessage, readApiData, fetchApiResponse as fetch } from "@/lib/api-fetch";

import { useEffect, useMemo, useRef, useState } from "react";
import { liveNotificationsConnected } from "@/components/live-notifications";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Bell,
  Building2,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Compass,
  DollarSign,
  MapPin,
  Plus,
  RefreshCw,
  ShieldCheck,
  Truck,
  Users,
} from "lucide-react";

import { T, useT } from "@/components/localization-provider";
import { DashboardScenicPhoto } from "@/components/dashboard-scenic-photo";
import { AnimatedTabs } from "@/components/ui/animated-tabs";
import { Button } from "@/components/ui/button";
import { NumberTicker } from "@/components/ui/number-ticker";
import { DashboardSkeleton } from "@/components/ui/page-skeletons";
import { platformOverviewQueries } from "@/lib/platform-overview-queries";
import { StatusBeacon } from "@/components/ui/status-beacon";
import { localizedCode } from "@/components/localized-code";

type BookingItem = Readonly<{
  id: string;
  officialReference: string;
  partnerCompanyId: string;
  productId: string;
  product?: { id: string; name: string } | null;
  partnerCompany?: { id: string; legalName: string; displayName: string | null };

  approvalStatus: string;
  hasPendingAmendment?: boolean;
  hasPendingCancellation?: boolean;
  serviceDate: string;
  departureLocalTime: string | null;
  leadGuestName: string | null;
  adultCount: number;
  childCount: number;
}>;

type PickupItem = Readonly<{
  id: string;
  officialReference: string;
  partnerCompanyId: string;
  productId: string;
  product?: { id: string; name: string } | null;
  partnerCompany?: { id: string; legalName: string; displayName: string | null };

  serviceDate: string;
  departureLocalTime: string | null;
  leadGuestName: string | null;
  pickupLocalTime: string | null;
  pickupHotelName?: string | null;
  roomNumber?: string | null;
  pickupAssignedAt: string | null;
}>;

type Named = Readonly<{ id: string; name?: string; legalName?: string; displayName?: string | null; status?: string }>;
type OverviewStats = Readonly<{
  partners: number;
  activePartners: number;
  pendingPartners: number;
  products: number;
  pendingApprovals: number;
  urgentApprovals: number;
  revisedApprovals: number;
  upcomingPickups: number;
  unassignedPickups?: number;
  assignedPickups?: number;
  todayPickups?: number;
  completedUnposted?: number;
  pendingReviews?: number;
}>;

export type OverviewInitialData = Readonly<{
  approvals: { items: readonly BookingItem[] };
  pickups: { items: readonly PickupItem[] };
  notifications: { unreadCount: number };
  stats: OverviewStats;
}>;

const readData = readApiData;

const dateOnly = (value: string | null) => value?.slice(0, 10) ?? "";

function cairoToday() {
  const parts = uiDateTimeFormat("en-GB", {
    calendar: "gregory", numberingSystem: "latn",
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function cairoTomorrow(todayStr: string) {
  const d = new Date(Date.parse(`${todayStr}T00:00:00Z`) + 86400000);
  return d.toISOString().slice(0, 10);
}

export function PlatformOverview({ initialData }: Readonly<{ initialData?: OverviewInitialData | undefined }>) {
  const translateUi = useT();
  const [submittedBookings, setSubmittedBookings] = useState<readonly BookingItem[]>(initialData?.approvals.items ?? []);
  const [partners, setPartners] = useState<readonly Named[]>([]);
  const [products, setProducts] = useState<readonly Named[]>([]);
  const [pickups, setPickups] = useState<readonly PickupItem[]>(initialData?.pickups.items ?? []);
  const [unreadNotifications, setUnreadNotifications] = useState(initialData?.notifications.unreadCount ?? 0);
  const [stats, setStats] = useState<OverviewStats | null>(initialData?.stats ?? null);

  const [activeTab, setActiveTab] = useState<"APPROVALS" | "PICKUPS">("APPROVALS");
  const [pickupSubFilter, setPickupSubFilter] = useState<"ALL" | "UNASSIGNED" | "ASSIGNED">("ALL");
  const [loading, setLoading] = useState(!initialData);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = useRef<{ sequence: number; controller: AbortController | null; pending: boolean; failed: boolean }>({ sequence: 0, controller: null, pending: false, failed: false });

  const [today, setToday] = useState(() => cairoToday());
  const tomorrow = useMemo(() => cairoTomorrow(today), [today]);

  useEffect(() => {
    const timer = setInterval(() => {
      const nextDay = cairoToday();
      if (nextDay !== today) {
        setToday(nextDay);
        void loadData(true);
      }
    }, 10000);
    return () => clearInterval(timer);
  }, [today]);

  async function loadData(refresh = false) {
    request.current.controller?.abort();
    const controller = new AbortController(), sequence = ++request.current.sequence;
    request.current.controller = controller; request.current.pending = true;
    // Dashboard reads share a hard deadline, including transport retries.
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]);
    if (refresh) setIsRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const [bookingsRes, pickupsRes, notifRes, statsRes] = await Promise.allSettled([
        fetch(platformOverviewQueries.approvals, { cache: "no-store", signal })
          .then(readData<{ items: readonly BookingItem[] }>).then((page) => page.items),
        fetch(platformOverviewQueries.pickups, { cache: "no-store", signal })
          .then(readData<{ items: readonly PickupItem[] }>).then((page) => page.items),
        fetch(platformOverviewQueries.notifications, { cache: "no-store", signal }).then(
          readData<{ unreadCount: number }>
        ),
        fetch(platformOverviewQueries.stats, { cache: "no-store", signal }).then(readData<OverviewStats>),
      ]);
      if (controller.signal.aborted || sequence !== request.current.sequence) return;

      if (bookingsRes.status === "fulfilled") setSubmittedBookings(bookingsRes.value);
      if (pickupsRes.status === "fulfilled") setPickups(pickupsRes.value);
      if (notifRes.status === "fulfilled") setUnreadNotifications(notifRes.value.unreadCount);
      if (statsRes.status === "fulfilled") setStats(statsRes.value);
      const failures = [bookingsRes, pickupsRes, notifRes, statsRes]
        .filter((result) => result.status === "rejected");
      request.current.failed = failures.length > 0;
      if (failures.length) setError(`${failures.length} dashboard data source${failures.length === 1 ? " is" : "s are"} unavailable. Refresh or open the related workspace.`);
    } catch (cause) {
      if (controller.signal.aborted || sequence !== request.current.sequence) return;
      request.current.failed = true;
      setError(requestErrorMessage(cause, "Unable to load dashboard data."));
    } finally {
      if (sequence === request.current.sequence) {
        request.current.pending = false; setLoading(false); setIsRefreshing(false);
      }
    }
  }

  useEffect(() => {
    if (!initialData) void loadData();
    let recoverTimer: ReturnType<typeof setTimeout> | undefined;
    const recover = () => {
      if (request.current.failed && !request.current.pending && document.visibilityState !== "hidden") {
        if (recoverTimer) clearTimeout(recoverTimer);
        recoverTimer = setTimeout(() => { void loadData(true); }, 1000);
      }
    };
    const reconnected = () => { if (liveNotificationsConnected()) recover(); };
    window.addEventListener("online", recover); window.addEventListener("focus", recover);
    document.addEventListener("visibilitychange", recover);
    window.addEventListener("notifications:connection", reconnected);
    return () => {
      if (recoverTimer) clearTimeout(recoverTimer);
      request.current.sequence++; request.current.controller?.abort();
      window.removeEventListener("online", recover); window.removeEventListener("focus", recover);
      document.removeEventListener("visibilitychange", recover);
      window.removeEventListener("notifications:connection", reconnected);
    };
  }, []);

  const pendingApprovals = useMemo(() => {
    return submittedBookings.filter((b) =>
      ["SUBMITTED", "UNDER_REVIEW", "RESUBMITTED"].includes(b.approvalStatus) ||
      Boolean(b.hasPendingAmendment) ||
      Boolean(b.hasPendingCancellation)
    );
  }, [submittedBookings]);

  const urgentBookings = useMemo(() => {
    return pendingApprovals.filter((b) => {
      const d = dateOnly(b.serviceDate);
      return d && d <= tomorrow;
    });
  }, [pendingApprovals, tomorrow]);

  const upcomingPickups = useMemo(() => {
    return pickups.filter((p) => {
      const d = dateOnly(p.serviceDate);
      return d && d >= today;
    });
  }, [pickups, today]);

  const displayPickups = useMemo(() => {
    return [...upcomingPickups]
      .filter((p) => {
        const isAssigned = Boolean(p.pickupLocalTime || p.pickupAssignedAt);
        if (pickupSubFilter === "UNASSIGNED") return !isAssigned;
        if (pickupSubFilter === "ASSIGNED") return isAssigned;
        return true;
      })
      .sort((a, b) => {
        const aAssigned = Boolean(a.pickupLocalTime || a.pickupAssignedAt);
        const bAssigned = Boolean(b.pickupLocalTime || b.pickupAssignedAt);
        if (!aAssigned && bAssigned) return -1;
        if (aAssigned && !bAssigned) return 1;
        return a.serviceDate.localeCompare(b.serviceDate);
      });
  }, [upcomingPickups, pickupSubFilter]);

  const pendingPartners = useMemo(() => {
    return partners.filter((p) => p.status === "PENDING_REVIEW");
  }, [partners]);

  const activePartners = useMemo(() => {
    return partners.filter((p) => p.status === "ACTIVE");
  }, [partners]);
  const unassignedCount = stats?.unassignedPickups ?? upcomingPickups.filter((p) => !p.pickupAssignedAt && !p.pickupLocalTime).length;
  const assignedCount = stats?.assignedPickups ?? upcomingPickups.filter((p) => Boolean(p.pickupAssignedAt || p.pickupLocalTime)).length;
  const todayPickupCount = stats?.todayPickups ?? upcomingPickups.filter((p) => dateOnly(p.serviceDate) === today).length;
  const upcomingCount = stats?.upcomingPickups ?? upcomingPickups.length;

  const counts = stats ? {
    ...stats,
    upcomingPickups: stats.upcomingPickups ?? upcomingCount,
    unassignedPickups: stats.unassignedPickups ?? unassignedCount,
    assignedPickups: stats.assignedPickups ?? assignedCount,
    todayPickups: stats.todayPickups ?? todayPickupCount,
  } : {
    partners: partners.length,
    activePartners: activePartners.length,
    pendingPartners: pendingPartners.length,
    products: products.length,
    pendingApprovals: pendingApprovals.length,
    urgentApprovals: urgentBookings.length,
    revisedApprovals: pendingApprovals.filter((b) => b.approvalStatus === "RESUBMITTED").length,
    upcomingPickups: upcomingCount,
    unassignedPickups: unassignedCount,
    assignedPickups: assignedCount,
    todayPickups: todayPickupCount,
    completedUnposted: 0,
    pendingReviews: 0,
  };

  const partnerName = (id: string) => {
    const p = [...submittedBookings, ...pickups].find((item) => item.partnerCompanyId === id)?.partnerCompany;
    return p?.displayName || p?.legalName || id;
  };

  const productName = (id: string) => [...submittedBookings, ...pickups].find((item) => item.productId === id)?.product?.name ?? id;

  const quickNav = [
    {
      title: "Approval Queue",
      href: "/approvals",
      description: "Audit submitted reservations, verify B2B quotes, inspect capacity holds, and confirm.",
      icon: Clock,
      color: "amber",
      badgeLabel: "{count} Pending",
      badgeValues: { count: counts.pendingApprovals },
      highlight: counts.pendingApprovals > 0,
    },
    {
      title: "Booking Pickups",
      href: (counts.unassignedPickups ?? 0) > 0 ? "/bookings?pickup=needed" : "/bookings?status=CONFIRMED",
      description: "Arrange pickup times, vehicle dispatches, and guest instructions from confirmed bookings.",
      icon: Truck,
      color: "indigo",
      badgeLabel: (counts.unassignedPickups ?? 0) > 0 ? "{count} Unassigned" : "{count} Confirmed",
      badgeValues: { count: (counts.unassignedPickups ?? 0) > 0 ? (counts.unassignedPickups ?? 0) : counts.upcomingPickups },
      highlight: (counts.unassignedPickups ?? 0) > 0,
    },
    {
      title: "Partner Network",
      href: "/partners",
      description: "B2B agencies directory, onboarding dialog, commission terms, and operator invites.",
      icon: Building2,
      color: "sky",
      badgeLabel: "{count} Agencies",
      badgeValues: { count: counts.partners },
      highlight: false,
    },
    {
      title: "Commercial Catalog",
      href: "/products",
      description: "Tours, multi-language copy, availability rules, and contracted B2B prices.",
      icon: Compass,
      color: "emerald",
      badgeLabel: "{count} Products",
      badgeValues: { count: counts.products },
      highlight: false,
    },
    {
      title: "Finance & Settlements",
      href: "/finance",
      description: "Multi-currency balance positions, immutable ledger entries, and bank settlements.",
      icon: DollarSign,
      color: (counts.completedUnposted ?? 0) > 0 ? "rose" : (counts.pendingReviews ?? 0) > 0 ? "amber" : "emerald",
      badgeLabel:
        (counts.completedUnposted ?? 0) > 0
          ? "{count} Unposted"
          : (counts.pendingReviews ?? 0) > 0
            ? "{count} In Review"
            : "Ledger",
      badgeValues:
        (counts.completedUnposted ?? 0) > 0
          ? { count: counts.completedUnposted! }
          : (counts.pendingReviews ?? 0) > 0
            ? { count: counts.pendingReviews! }
            : undefined,
      highlight: (counts.completedUnposted ?? 0) > 0 || (counts.pendingReviews ?? 0) > 0,
    },
    {
      title: "Activity Center",
      href: "/notifications",
      description: "Live operational alerts for bookings, dispatches, statement settlements, and exceptions.",
      icon: Bell,
      color: "rose",
      badgeLabel: unreadNotifications > 0 ? "{count} Unread" : "Clean",
      badgeValues: unreadNotifications > 0 ? { count: unreadNotifications } : undefined,
      highlight: unreadNotifications > 0,
    },
  ];

  const cairoTimezoneOffset = useMemo(() => {
    return (
      uiDateTimeFormat("en-GB", { timeZone: "Africa/Cairo", timeZoneName: "shortOffset" })
        .formatToParts(new Date())
        .find((part) => part.type === "timeZoneName")
        ?.value.replace("GMT", "UTC") ?? "Africa/Cairo"
    );
  }, []);

  if (loading && submittedBookings.length === 0 && partners.length === 0) {
    return <DashboardSkeleton />;
  }

  const eyebrow = "text-[11px] font-bold uppercase tracking-[0.25em] text-[#8a6d1f] dark:text-[#d4af37]";
  const panel = "overflow-hidden rounded-2xl bg-card shadow-sm ring-1 ring-[#e5e0d2] dark:ring-white/10";
  const sectionTitle = "text-2xl font-black uppercase leading-tight tracking-tight text-[#0b1329] after:mt-2 after:block after:h-1 after:w-12 after:rounded-full after:bg-[#d4af37] dark:text-white";
  const kpis = [
    { href: "/approvals", label: "Approval Queue", value: counts.pendingApprovals, icon: Clock,
      note: <T source="{urgentCount} urgent · {revisedCount} revised" values={{ urgentCount: counts.urgentApprovals, revisedCount: counts.revisedApprovals }} /> },
    { href: "/partners", label: "Partner Agencies", value: counts.partners, icon: Building2,
      note: counts.pendingPartners > 0
        ? <T source="{activeCount} active · {reviewCount} in review" values={{ activeCount: counts.activePartners, reviewCount: counts.pendingPartners }} />
        : <T source="{activeCount} active" values={{ activeCount: counts.activePartners }} /> },
    { href: "/products", label: "Commercial Catalog", value: counts.products, icon: Compass, note: <T source={"All tours across catalog statuses"} /> },
    {
      href: (counts.unassignedPickups ?? 0) > 0 ? "/bookings?pickup=needed" : "/bookings?status=CONFIRMED",
      label: (counts.unassignedPickups ?? 0) > 0 ? "Pickups Needed" : "Booking Pickups",
      value: (counts.unassignedPickups ?? 0) > 0 ? (counts.unassignedPickups ?? 0) : counts.upcomingPickups,
      icon: Truck,
      note: (counts.unassignedPickups ?? 0) > 0
        ? <T source="{unassigned} unassigned · {assigned} confirmed" values={{ unassigned: counts.unassignedPickups ?? 0, assigned: counts.assignedPickups ?? 0 }} />
        : <T source="All {count} upcoming pickups assigned" values={{ count: counts.upcomingPickups }} />,
    },
  ];
  const tabs = [
    { id: "APPROVALS" as const, label: "Pending Approvals", icon: Clock, count: counts.pendingApprovals },
    {
      id: "PICKUPS" as const,
      label: (counts.unassignedPickups ?? 0) > 0 ? "Pickups Needed" : "Upcoming Pickups",
      icon: Truck,
      count: (counts.unassignedPickups ?? 0) > 0 ? (counts.unassignedPickups ?? 0) : counts.upcomingPickups,
    },
  ];

  const rowClass = "group flex flex-col gap-2.5 px-5 py-4 text-xs transition hover:bg-[#f8f6f0] sm:flex-row sm:items-center sm:justify-between dark:hover:bg-white/5";

  return (
    <div className="space-y-10 lg:space-y-14">
      {/* Command Center banner, in the navy and gold style of the partner portal */}
      <section className="relative isolate overflow-hidden rounded-3xl bg-[#132448] text-white shadow-xl shadow-[#0b1329]/10 border border-[#d4af37]/30 transition-colors duration-300 dark:bg-[#070c1a] dark:border-[#d4af37]/30">
        <DashboardScenicPhoto />
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10 bg-gradient-to-r from-[#0e1c3b]/85 via-[#152952]/70 to-[#1b3366]/30 transition-all duration-300 dark:from-[#050914]/90 dark:via-[#070d1e]/60 dark:to-[#0a142c]/15 rtl:bg-gradient-to-l"
        />

        <div className="flex flex-col gap-8 px-6 pb-14 pt-8 sm:px-10 sm:pt-10 xl:flex-row xl:items-end xl:justify-between lg:px-12 lg:pb-18">
          <div className="min-w-0 space-y-4">
            <p className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.3em] text-[#d4af37]">
              <ShieldCheck className="size-3.5" aria-hidden="true" /><T source={"Platform Admin"} />
            </p>
            <h1 className="text-3xl font-black uppercase leading-tight tracking-tight sm:text-4xl lg:text-5xl"><T source={"Command Center"} /></h1>
            <div className="flex flex-col items-start gap-2 text-xs text-white/70 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
              <span className="inline-flex items-center gap-2 rounded-full bg-emerald-400/10 px-3 py-1 font-semibold text-emerald-300 ring-1 ring-emerald-400/25">
                <StatusBeacon status="emerald" size="sm" />
                <span><T source={"Cairo Live:"} /> {today}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Clock className="size-3.5" aria-hidden="true" />
                <span><T source={"Africa/Cairo ({offset})"} values={{ offset: cairoTimezoneOffset }} /></span>
              </span>
            </div>
          </div>

          {/* Quick actions: two equal buttons in one row */}
          <div className="grid w-full grid-cols-1 sm:grid-cols-2 gap-3 xl:w-[28rem] xl:shrink-0">
            <Link href="/partners"
              className="inline-flex h-12 w-full items-center justify-center gap-2 whitespace-nowrap rounded-full bg-white/5 px-5 text-sm font-semibold text-white ring-1 ring-white/35 backdrop-blur-sm transition hover:bg-white/15 active:scale-95">
              <Building2 className="size-4 text-[#e6c55a]" />
              <span><T source={"Onboard Partner"} /></span>
            </Link>
            <Link href="/bookings"
              className="fp-primary-action inline-flex h-12 w-full items-center justify-center gap-2 whitespace-nowrap rounded-full px-5 text-sm font-bold shadow-lg transition active:scale-95">
              <Plus className="size-4" />
              <span><T source={"New Booking"} /></span>
            </Link>
          </div>
        </div>
      </section>

      {/* Key figures: one calm strip overlapping the banner */}
      <section className={`relative z-10 mx-3 !-mt-[4.5rem] grid min-w-0 grid-cols-2 sm:mx-6 lg:!-mt-[5rem] xl:grid-cols-4 ${panel} shadow-lg`}>
        {kpis.map((kpi, index) => {
          const Icon = kpi.icon;
          return (
            <Link key={kpi.href} href={kpi.href}
              className={`group flex min-w-0 flex-col border-[#e5e0d2] px-3.5 py-4 transition hover:bg-[#f8f6f0] sm:px-6 sm:py-5 dark:border-white/10 dark:hover:bg-white/5 ${index < 2 ? "border-b xl:border-b-0" : ""} ${index % 2 === 0 ? "border-e" : ""} ${index === 1 ? "xl:border-e" : ""}`}>
              <p className={`flex items-start justify-between gap-2 ${eyebrow}`}>
                <span className="min-w-0"><T source={kpi.label} /></span>
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[#d4af37]/15 text-[#856313] dark:bg-[#d4af37] dark:text-[#0b1329]"><Icon className="size-4" aria-hidden="true" /></span>
              </p>
              <p className="mt-2 text-2xl font-extrabold tracking-tight text-[#0b1329] sm:text-3xl dark:text-white">
                <NumberTicker value={kpi.value} delay={0} />
              </p>
              <p className="mt-auto flex items-end justify-between gap-2 pt-1 text-[11px] text-[#5a6378] sm:text-xs dark:text-white/60">
                <span className="min-w-0">{kpi.note}</span>
                <ArrowRight className="size-4 transition group-hover:translate-x-0.5 group-hover:text-[#8a6d1f] rtl:rotate-180" />
              </p>
            </Link>
          );
        })}
      </section>

      {error && (
        <div role="alert" className="flex items-center justify-between rounded-2xl border border-destructive/40 bg-destructive/10 p-4 text-xs text-destructive">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="size-4 shrink-0" />
            <span className="font-medium">{translateUi(String(error ?? ""))}</span>
          </div>
          <Button type="button" variant="ghost" size="sm" className="h-7 text-xs hover:bg-destructive/20" disabled={isRefreshing} onClick={() => void loadData(true)}>
            <T source={"Try again"} />
          </Button>
        </div>
      )}

      {/* Completed tours pending financial posting */}
      {Boolean((counts.completedUnposted ?? 0) > 0) && (
        <div className="flex flex-col justify-between gap-4 rounded-2xl border-s-4 border-rose-500 bg-card p-5 shadow-sm ring-1 ring-border sm:flex-row sm:items-center">
          <div className="flex items-center gap-3.5">
            <div className="grid size-11 shrink-0 place-items-center rounded-full bg-rose-500/15 text-rose-700 dark:bg-rose-500/20 dark:text-rose-400">
              <AlertTriangle className="size-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-[#0b1329] dark:text-white">
                {(counts.completedUnposted ?? 0) === 1
                  ? <T source={"1 Completed Tour Pending Financial Posting"} />
                  : <T source="{count} Completed Tours Pending Financial Posting" values={{ count: counts.completedUnposted! }} />}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                <T source={"Finished tours require background ledger posting or administrative financial review before being settled."} />
              </p>
            </div>
          </div>
          <Link href="/finance?tab=reviews"
            className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full bg-rose-600 px-5 text-xs font-bold text-white shadow-md transition hover:bg-rose-700">
            <T source="Open Financial Queue ({count})" values={{ count: counts.completedUnposted! }} />
            <ArrowRight className="size-3.5 rtl:rotate-180" />
          </Link>
        </div>
      )}

      {/* Pending partner applications */}
      {counts.pendingPartners > 0 && (
        <div className="flex flex-col justify-between gap-4 rounded-2xl border-s-4 border-[#d4af37] bg-card p-5 shadow-sm ring-1 ring-[#e5e0d2] sm:flex-row sm:items-center dark:ring-white/10">
          <div className="flex items-center gap-3.5">
            <div className="grid size-11 shrink-0 place-items-center rounded-full bg-[#d4af37]/15 text-[#856313] dark:bg-[#d4af37] dark:text-[#0b1329]">
              <Building2 className="size-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-[#0b1329] dark:text-white">
                {counts.pendingPartners === 1 ? <T source={"1 Partner Application Awaiting Review"} />
                  : <T source="{count} Partner Applications Awaiting Review" values={{ count: counts.pendingPartners }} />}
              </p>
              <p className="mt-0.5 text-xs text-[#5a6378] dark:text-white/65">
                <T source={"New travel agencies have submitted onboarding registration. Inspect their credentials and Accept or Decline access."} />
              </p>
            </div>
          </div>
          <Link href="/partners?status=PENDING_REVIEW"
            className="fp-primary-action inline-flex h-10 shrink-0 items-center gap-2 rounded-full px-5 text-xs font-bold shadow-md transition hover:bg-[#c29d2b]">
            <T source="Review Applications ({count})" values={{ count: counts.pendingPartners }} />
            <ArrowRight className="size-3.5 rtl:rotate-180" />
          </Link>
        </div>
      )}

      {/* Main grid: live operations · workspaces */}
      <div className="grid min-w-0 grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1.5fr)_minmax(320px,1fr)]">
        <section className="min-w-0">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <h2 className={sectionTitle}><T source={"Live Operations"} /></h2>
            <Link href={activeTab === "APPROVALS" ? "/approvals" : "/bookings?status=CONFIRMED"}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0b1329] hover:text-[#8a6d1f] dark:text-[#e6c55a]">
              <T source={"Open Desk"} /><ArrowRight className="size-4 rtl:rotate-180" />
            </Link>
          </div>
          <div className={`${panel} min-h-[420px] flex flex-col`}>
            <div className="border-b border-[#e5e0d2] bg-[#f8f6f0] p-2 dark:border-white/10 dark:bg-white/5" role="group" aria-label={translateUi("Live Operations")}>
              <AnimatedTabs
                activeId={activeTab}
                className="flex gap-1.5 w-full"
                gliderClassName="shadow-sm font-bold"
              >
                {tabs.map((tab) => {
                  const Icon = tab.icon;
                  const selected = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      data-tab-id={tab.id}
                      aria-pressed={selected}
                      onClick={() => setActiveTab(tab.id)}
                      className={`flex flex-1 items-center justify-center gap-2 rounded-full px-4 py-2 text-xs font-bold transition-colors cursor-pointer ${
                        selected
                          ? "text-white font-bold dark:text-[#0b1329]"
                          : "text-[#0b1329] hover:bg-white/50 dark:text-white dark:hover:bg-white/10"
                      }`}
                    >
                      <Icon className={`size-3.5 ${selected ? "text-white dark:text-[#0b1329]" : "text-[#8a6d1f]"}`} />
                      <span><T source={tab.label} /></span>
                      <span data-slot="tab-badge" className={`min-w-6 rounded-full px-1.5 text-[10px] font-black ${selected ? "bg-[#d4af37] text-[#0b1329] dark:bg-[#0b1329] dark:text-[#d4af37]" : "bg-white text-[#0b1329] ring-1 ring-[#e5e0d2] dark:bg-white/10 dark:text-white dark:ring-white/10"}`}>{tab.count}</span>
                    </button>
                  );
                })}
              </AnimatedTabs>
            </div>

            {loading && pendingApprovals.length === 0 ? (
              <div className="flex flex-col items-center justify-center p-12 text-center text-xs text-[#5a6378]">
                <RefreshCw className="size-6 animate-spin text-[#8a6d1f]" />
                <p className="mt-3 font-medium text-[#0b1329] dark:text-white"><T source={"Checking operational queue..."} /></p>
              </div>
            ) : activeTab === "APPROVALS" ? (
              pendingApprovals.length === 0 ? (
                <div className="flex flex-col items-center justify-center p-10 text-center text-xs text-[#5a6378] dark:text-white/65">
                  <div className="mb-2 grid size-12 place-items-center rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"><CheckCircle2 className="size-6" /></div>
                  <p className="text-sm font-semibold text-[#0b1329] dark:text-white"><T source={"Approval Queue is Clear"} /></p>
                  <p className="mt-1 max-w-sm"><T source={"All submitted partner bookings have been reviewed and locked."} /></p>
                </div>
              ) : (
                <div className="divide-y divide-[#e5e0d2] dark:divide-white/10">
                  {pendingApprovals.slice(0, 5).map((item) => {
                    const itemDate = dateOnly(item.serviceDate);
                    const isPast = itemDate < today;
                    const isTomorrow = itemDate === tomorrow;
                    const isToday = dateOnly(item.serviceDate) === today;
                    return (
                      <Link key={item.id} href={`/approvals?bookingId=${encodeURIComponent(item.id)}`} className={rowClass}>
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold text-[#8a6d1f] dark:text-[#e6c55a]">{item.officialReference}</span>
                            {item.hasPendingAmendment ? (
                              <span className="rounded-full border border-blue-400/60 bg-blue-500/15 px-2 py-0.5 text-[10px] font-bold text-blue-800 dark:text-blue-300">
                                <T source={"Amendment Pending"} />
                              </span>
                            ) : item.hasPendingCancellation ? (
                              <span className="rounded-full border border-rose-400/60 bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold text-rose-800 dark:text-rose-300">
                                <T source={"Cancellation Pending"} />
                              </span>
                            ) : (
                              <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${item.approvalStatus === "RESUBMITTED"
                                ? "border-purple-300 bg-purple-50 text-purple-700 dark:bg-purple-950/40 dark:text-purple-300" : "border-[#0b1329]/15 bg-[#0b1329]/[0.05] text-[#0b1329] dark:border-white/15 dark:text-white"}`}>
                                {localizedCode(item.approvalStatus, translateUi)}
                              </span>
                            )}
                            {isPast ? (
                              <span className="rounded-full border border-rose-500/50 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"><T source={"Overdue"} /></span>
                            ) : isToday ? (
                              <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white"><T source={"Today"} /></span>
                            ) : isTomorrow ? (
                              <span className="rounded-full border border-amber-500/50 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-500/15 dark:text-amber-200"><T source={"Tomorrow"} /></span>
                            ) : null}
                          </div>
                          <p className="truncate text-sm font-bold text-[#0b1329] dark:text-white">{productName(item.productId)}</p>
                          <p className="flex flex-wrap items-center gap-2 text-[11px] text-[#5a6378] dark:text-white/60">
                            <span className="inline-flex items-center gap-1"><Building2 className="size-3" /><span>{partnerName(item.partnerCompanyId)}</span></span>
                            <span>·</span>
                            <span className="inline-flex items-center gap-1"><Calendar className="size-3" /><span>{displayDate(dateOnly(item.serviceDate))}{item.departureLocalTime ? <T source={"@ {value0}"} values={{ value0: (item.departureLocalTime) }} /> : ""}</span></span>
                          </p>
                        </div>
                        <div className="flex items-center gap-2.5 self-end sm:self-center">
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#f8f6f0] px-2.5 py-1 text-[11px] font-medium text-[#0b1329] ring-1 ring-[#e5e0d2] dark:bg-white/5 dark:text-white dark:ring-white/10">
                            <Users className="size-3 text-[#8a6d1f]" />
                            <span>{item.leadGuestName ? item.leadGuestName.split(" ")[0] : <T source={"Guest"} />}{" "}<T source="({count} pax)" values={{ count: item.adultCount + item.childCount }} /></span>
                          </span>
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-bold bg-[#d4af37]/15 hover:bg-[#d4af37]/25 text-[#0b1329] dark:text-[#f3d982] border border-[#d4af37]/35 shadow-2xs transition group-hover:bg-[#d4af37] group-hover:text-[#0b1329]">
                            <ClipboardCheck className="size-3.5" />
                            <span><T source={"Review Booking"} /></span>
                            <ArrowRight className="size-3.5 rtl:rotate-180" />
                          </span>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )
            ) : upcomingPickups.length === 0 ? (
              <div className="flex flex-col items-center justify-center p-10 text-center text-xs text-[#5a6378] dark:text-white/65">
                <div className="mb-2 grid size-12 place-items-center rounded-full bg-[#f8f6f0] text-[#8a6d1f] dark:bg-white/5"><Truck className="size-6" /></div>
                <p className="text-sm font-semibold text-[#0b1329] dark:text-white"><T source={"No upcoming pickups"} /></p>
                <p className="mt-1 max-w-sm"><T source={"No confirmed bookings depart today or tomorrow."} /></p>
              </div>
            ) : (
              <div>
                <div className="flex items-center justify-between border-b border-[#e5e0d2] px-5 py-2.5 bg-[#f8f6f0]/60 dark:border-white/10 dark:bg-white/5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold">
                    <button
                      type="button"
                      onClick={() => setPickupSubFilter("ALL")}
                      className={`px-2.5 py-1 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                        pickupSubFilter === "ALL"
                          ? "bg-[#0b1329] text-white dark:bg-white dark:text-[#0b1329]"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <T source="All" /> ({counts.upcomingPickups})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPickupSubFilter("UNASSIGNED")}
                      className={`px-2.5 py-1 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                        pickupSubFilter === "UNASSIGNED"
                          ? "bg-amber-500 text-white dark:bg-amber-500 dark:text-black"
                          : "text-amber-800 dark:text-amber-300 hover:bg-amber-500/10"
                      }`}
                    >
                      <T source="Needs Attention" /> ({counts.unassignedPickups ?? 0})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPickupSubFilter("ASSIGNED")}
                      className={`px-2.5 py-1 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                        pickupSubFilter === "ASSIGNED"
                          ? "bg-emerald-600 text-white dark:bg-emerald-500 dark:text-black"
                          : "text-emerald-800 dark:text-emerald-300 hover:bg-emerald-500/10"
                      }`}
                    >
                      <T source="Assigned" /> ({counts.assignedPickups ?? 0})
                    </button>
                  </div>
                  <span className="text-[11px] text-muted-foreground">
                    <T source="{todayCount} today" values={{ todayCount: counts.todayPickups ?? 0 }} />
                  </span>
                </div>
                {displayPickups.length === 0 ? (
                  <div className="flex flex-col items-center justify-center p-10 text-center text-xs text-[#5a6378] dark:text-white/65">
                    <div className="mb-2 grid size-12 place-items-center rounded-full bg-emerald-500/10 text-emerald-600">
                      <ShieldCheck className="size-6" />
                    </div>
                    <p className="text-sm font-semibold text-[#0b1329] dark:text-white">
                      {pickupSubFilter === "UNASSIGNED" ? <T source="All upcoming pickups assigned" /> : <T source="No pickups found" />}
                    </p>
                    <p className="mt-1 max-w-sm">
                      {pickupSubFilter === "UNASSIGNED"
                        ? <T source="No confirmed bookings are currently missing pickup times or driver scheduling." />
                        : <T source="No pickups match the selected filter." />}
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-[#e5e0d2] dark:divide-white/10">
                    {displayPickups.slice(0, 10).map((p) => {
                      const tour = p.product?.name ?? productName(p.productId);
                      const itemDate = dateOnly(p.serviceDate);
                      const isPast = itemDate < today;
                      const isToday = itemDate === today;
                      const isTomorrow = itemDate === tomorrow;
                      return (
                        <Link key={p.id} href={`/bookings?pickupBookingId=${encodeURIComponent(p.id)}`} className={rowClass}>
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-bold text-[#8a6d1f] dark:text-[#e6c55a]">{p.officialReference}</span>
                              <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${p.pickupLocalTime
                                ? "border-emerald-500/30 bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300" : "border-amber-500/50 bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200"}`}>
                                {p.pickupLocalTime ? <T source={"Assigned"} /> : <T source={"Unassigned"} />}
                              </span>
                              {isPast ? (
                                <span className="rounded-full border border-rose-500/50 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"><T source={"Overdue"} /></span>
                              ) : isToday ? (
                                <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white"><T source={"Today"} /></span>
                              ) : isTomorrow ? (
                                <span className="rounded-full border border-amber-500/50 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-500/15 dark:text-amber-200"><T source={"Tomorrow"} /></span>
                              ) : null}
                            </div>
                            <p className="truncate text-sm font-bold text-[#0b1329] dark:text-white">
                              {tour}
                            </p>
                            <p className="flex flex-wrap items-center gap-2 text-[11px] text-[#5a6378] dark:text-white/60">
                              <span className="inline-flex items-center gap-1 font-semibold text-foreground/80">
                                <Users className="size-3 text-[#8a6d1f]" />
                                <span>{p.leadGuestName || <T source={"Guest Party"} />}</span>
                              </span>
                              <span>·</span>
                              <span className="inline-flex items-center gap-1"><MapPin className="size-3 text-[#8a6d1f]" />
                                <span>{p.pickupHotelName ? <T source={"{value0}{value1}"} values={{ value0: (p.pickupHotelName), value1: (p.roomNumber ? ` · Rm ${p.roomNumber}` : "") }} /> : <T source={"Hotel not provided"} />}</span></span>
                              <span>·</span>
                              <span className="inline-flex items-center gap-1"><Calendar className="size-3" /><span>{displayDate(itemDate)}{p.departureLocalTime ? <T source={"@ {value0}"} values={{ value0: (p.departureLocalTime) }} /> : ""}</span></span>
                              <span>·</span>
                              <span className="inline-flex items-center gap-1"><Clock className="size-3" /><span><T source={"Pickup:"} />{" "}{p.pickupLocalTime ?? <T source={"TBD"} />}</span></span>
                            </p>
                          </div>
                          <div className="flex items-center gap-2 self-end sm:self-center">
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-bold bg-[#d4af37]/15 hover:bg-[#d4af37]/25 text-[#0b1329] dark:text-[#f3d982] border border-[#d4af37]/35 shadow-2xs transition group-hover:bg-[#d4af37] group-hover:text-[#0b1329]">
                              <Truck className="size-3.5" />
                              <span>{p.pickupLocalTime ? <T source={"Review Pickup"} /> : <T source={"Assign Pickup"} />}</span>
                              <ArrowRight className="size-3.5 rtl:rotate-180" />
                            </span>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                )}
                {displayPickups.length > 10 && (
                  <div className="p-3 text-center border-t border-[#e5e0d2] bg-[#f8f6f0]/30 dark:border-white/10 dark:bg-white/5">
                    <Link href="/bookings?status=CONFIRMED" className="text-xs font-bold text-[#8a6d1f] hover:underline inline-flex items-center gap-1">
                      <T source="View all {count} pickups in Reservations Desk" values={{ count: displayPickups.length }} />
                      <ArrowRight className="size-3.5 rtl:rotate-180" />
                    </Link>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Operational workspaces, in navy/gold */}
        <section className="min-w-0 rounded-2xl border border-[#d4af37]/40 bg-gradient-to-br from-white via-[#faf6eb] to-[#f4ebd6] p-6 text-[#0b1329] shadow-sm sm:p-7 dark:border-transparent dark:bg-none dark:bg-[#0b1329] dark:text-white dark:shadow-xl dark:shadow-[#0b1329]/10">
          <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-[#856313] dark:text-[#d4af37]"><T source={"Administrative Quick Actions"} /></p>
          <p className="mt-1 text-sm text-[#5a6378] dark:text-white/65"><T source={"Fast shortcuts to primary operational centers."} /></p>
          <div className="mt-5 divide-y divide-[#e5e0d2] dark:divide-white/10">
            {quickNav.map((item) => {
              const Icon = item.icon;
              return (
                <Link key={item.href} href={item.href} className="group flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#d4af37]/15 text-[#856313] transition group-hover:bg-[#d4af37] group-hover:text-[#0b1329] dark:bg-white/10 dark:text-[#d4af37]"><Icon className="size-4" /></span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-bold text-[#0b1329] group-hover:text-[#856313] dark:text-white dark:group-hover:text-[#e6c55a]"><T source={item.title} /></span>
                      <span className="block truncate text-[11px] text-[#5a6378] dark:text-white/60"><T source={item.description} /></span>
                    </span>
                  </span>
                  <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${item.highlight ? "bg-[#d4af37] text-[#0b1329]" : "bg-[#f1ede3] text-[#5a6378] dark:bg-white/10 dark:text-white/75"}`}>
                    {item.badgeValues ? <T source={item.badgeLabel} values={item.badgeValues} /> : <T source={item.badgeLabel} />}
                  </span>
                </Link>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
