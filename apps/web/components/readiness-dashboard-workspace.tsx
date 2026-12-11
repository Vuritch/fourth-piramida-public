"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock3,
  Copy,
  FileText,
  History,
  Info,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";
import { smoothScrollToTop } from "@/components/ui/pagination";
import { validateReadinessDashboard, type DashboardData, type DashboardRow } from "@/lib/readiness-dashboard-validation";
import { requestErrorMessage, fetchApiResponse as fetch, readApiData } from "@/lib/api-fetch";
import { usePagedLookup } from "@/lib/use-paged-lookup";
import { currentUiLocale, uiDateTimeFormat } from "@/lib/locale-format";
import { cn } from "@/lib/utils";
import { PageHeader } from "./page-header";
import { T, useT } from "./localization-provider";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Select } from "./ui/select";
import { Skeleton } from "./ui/skeleton";
import { LookupPages } from "./ui/lookup-pages";
import { NumberTicker } from "./ui/number-ticker";

const statuses = ["PENDING", "READY", "READY_WITH_WAIVER", "NOT_READY"] as const;
const freshnessStatuses = ["CURRENT", "PENDING", "RETRY", "ATTENTION", "UNVERIFIED"] as const;

const periods = {
  NEXT_7_DAYS: "Next seven days",
  TODAY: "Today",
  TOMORROW: "Tomorrow",
  OVERDUE: "Overdue requirements",
  COMPLETED: "Completed with missing requirements",
  DIAGNOSTICS: "Historical evidence review",
};


const freshnessLabels: Record<string, string> = {
  CURRENT: "Requirements verified",
  PENDING: "Requirement verification pending",
  RETRY: "Requirement verification delayed; retry scheduled",
  ATTENTION: "Requirements need Admin review",
  UNVERIFIED: "Historical requirement state is unverified",
};

const statusLabels: Record<string, string> = {
  PENDING: "Requirements pending",
  READY: "Ready for the tour time slot",
  READY_WITH_WAIVER: "Ready with waiver",
  NOT_READY: "Not ready for the tour time slot",
};

const overviewCards = [
  {
    key: "followUp" as const,
    label: "Bookings requiring follow-up",
    hint: "Missing hotel, room or documents",
    icon: ClipboardCheck,
    tone: "text-amber-800 dark:text-amber-200 bg-amber-500/10",
  },
  {
    key: "overdue" as const,
    label: "Overdue missing requirements",
    hint: "Requirement deadline has passed",
    icon: Clock3,
    tone: "text-rose-800 dark:text-rose-200 bg-rose-500/10",
  },
  {
    key: "ready" as const,
    label: "Ready Bookings",
    hint: "Requirements complete and verified",
    icon: CheckCircle2,
    tone: "text-emerald-800 dark:text-emerald-200 bg-emerald-500/10",
  },
  {
    key: "completedMissing" as const,
    label: "Completed with missing requirements",
    hint: "Tour finished; details still missing",
    icon: History,
    tone: "text-muted-foreground bg-muted",
  },
] as const;

type Filter = {
  period: keyof typeof periods;
  partnerId: string;
  productId: string;
  missing: string;
  documentCode: string;
  status: string;
  freshness: string;
};

const initial: Filter = {
  period: "NEXT_7_DAYS",
  partnerId: "",
  productId: "",
  missing: "",
  documentCode: "",
  status: "",
  freshness: "",
};

type Named = { id: string; name: string };
type PartnerOption = { id: string; legalName: string; displayName: string | null };

function formatDate(value: string | null, timeZone?: string | null) {
  if (!value) return "—";
  const options: Intl.DateTimeFormatOptions = {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  };
  try {
    return uiDateTimeFormat(currentUiLocale(), { ...options, ...(timeZone ? { timeZone } : {}) }).format(
      new Date(value),
    );
  } catch {
    return "—";
  }
}

function formatServiceDay(value: string | null) {
  if (!value) return "—";
  const date = new Date(value + "T12:00:00Z");
  return Number.isNaN(date.getTime())
    ? value
    : uiDateTimeFormat(currentUiLocale(), {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      }).format(date);
}

function ReadinessBooking({ row }: { row: DashboardRow }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const verified = row.freshness.status === "CURRENT" && !row.evidenceIssue;
  const label = row.evidenceIssue
    ? "Evidence unverified"
    : row.completed && row.missing.length
      ? "Completed with missing requirements"
      : !row.missing.length && !verified
        ? freshnessLabels[row.freshness.status]!
        : row.status
          ? statusLabels[row.status]!
          : "Evidence unverified";

  async function handleCopy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  }

  const renderMissingTag = (item: DashboardRow["missing"][number]) => {
    const isHotel = item.kind === "HOTEL_NAME";
    const isDoc = item.kind === "DOCUMENT";
    const Icon = isDoc ? FileText : isHotel ? Building2 : ClipboardCheck;

    return (
      <span
        key={item.key}
        className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-900 dark:text-amber-200"
      >
        <Icon aria-hidden="true" className="size-3 shrink-0 text-amber-700 dark:text-amber-400" />
        <span className="truncate">
          <span>{t(item.title)}</span>
          {item.passengerSlotLabel && (
            <span className="ms-1 text-[11px] opacity-75">
              <span> · </span>
              <span>{t(item.passengerSlotLabel)}</span>
            </span>
          )}
        </span>
      </span>
    );
  };

  return (
    <tr
      data-readiness-booking={row.id}
      className="group grid min-w-0 gap-3 rounded-2xl border border-border bg-card p-4 shadow-2xs transition-colors hover:bg-muted/15 lg:table-row lg:rounded-none lg:border-0 lg:shadow-none"
    >
      {/* Column 1: Booking & Partner */}
      <td className="min-w-0 align-top lg:p-4 lg:py-4">
        <div className="flex flex-wrap items-center gap-1.5">
          <Link
            href={"/bookings?bookingId=" + row.id}
            className="font-mono text-xs font-bold text-foreground hover:text-primary hover:underline tracking-tight"
          >
            {row.reference ?? row.id}
          </Link>
          <button
            type="button"
            onClick={() => handleCopy(row.reference ?? row.id)}
            className="text-muted-foreground hover:text-foreground transition-colors p-0.5"
            title={t("Copy reference")}
          >
            {copied ? (
              <Check className="size-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            ) : (
              <Copy className="size-3" aria-hidden="true" />
            )}
            <span className="sr-only">{copied ? t("Copied") : t("Copy")}</span>
          </button>
          {row.completed && (
            <Badge variant="secondary" className="text-[10px] px-1.5 py-0 font-medium">
              <T source="Completed" />
            </Badge>
          )}
        </div>
        <p className="mt-1 break-words text-sm font-semibold text-foreground leading-snug" dir="auto">
          {row.product.name ?? "—"}
        </p>
        <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground" dir="auto">
          <Building2 aria-hidden="true" className="size-3 shrink-0 text-muted-foreground/80" />
          <span className="truncate">{row.partner.name}</span>
        </p>
      </td>

      {/* Column 2: Departure Date & Timing */}
      <td className="min-w-0 align-top lg:p-4 lg:py-4">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
          <CalendarDays aria-hidden="true" className="size-3.5 shrink-0 text-primary" />
          <span>{formatServiceDay(row.serviceDate)}</span>
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground font-mono">
          {row.departureLocalTime ?? "—"}
        </p>
        {row.deadline && row.missing.length > 0 && (
          <p className="mt-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-300 flex items-center gap-1">
            <Clock3 className="size-3 shrink-0" aria-hidden="true" />
            <span>
              <T source="Warning starts" />: {formatDate(row.deadline, row.timeZone)}
            </span>
          </p>
        )}
      </td>

      {/* Column 3: Missing Requirements */}
      <td className="min-w-0 align-top lg:p-4 lg:py-4">
        <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground lg:hidden">
          <T source="Requirements" />
        </p>
        {row.evidenceIssue ? (
          <p className="rounded-lg border border-amber-500/25 bg-amber-500/10 p-2 text-xs font-medium text-amber-900 dark:text-amber-200">
            <T source="Effective requirements cannot be verified from frozen evidence." />
          </p>
        ) : row.missing.length > 0 ? (
          <div className="space-y-1.5">
            <div className="flex flex-wrap gap-1.5">
              {row.missing.slice(0, 3).map(renderMissingTag)}
            </div>
            {row.missing.length > 3 && (
              <details className="mt-1 group">
                <summary className="cursor-pointer text-[11px] font-semibold text-primary select-none flex items-center gap-1 hover:underline">
                  <T source="Show {count} more requirements" values={{ count: row.missing.length - 3 }} />
                  <ChevronDown className="size-3 transition-transform group-open:rotate-180" aria-hidden="true" />
                </summary>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {row.missing.slice(3).map(renderMissingTag)}
                </div>
              </details>
            )}
          </div>
        ) : null}
        {row.waiverKeys.length > 0 && row.missing.length > 0 && (
          <p className="mt-1 text-[11px] text-muted-foreground">
            <T source="{count} valid waivers" values={{ count: row.waiverKeys.length }} />
          </p>
        )}
      </td>

      {/* Column 4: Readiness Status & Action */}
      <td className="min-w-0 align-top lg:p-4 lg:py-4">
        <div className="space-y-2">
          {!verified && <Badge variant="warning" className="max-w-full whitespace-normal text-start text-xs">
            <AlertCircle aria-hidden="true" className="size-3.5 shrink-0" />
            {t(label)}
          </Badge>}

          <details className="text-xs group">
            <summary className="cursor-pointer text-[11px] font-semibold text-muted-foreground hover:text-foreground flex items-center gap-1 select-none">
              <T source="Verification details" />
              <ChevronDown className="size-3 transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>
            <div className="mt-1 space-y-1 text-[11px] text-muted-foreground">
              <p><T source="Last requirement verification" />: {formatDate(row.freshness.evaluatedAt, row.timeZone)}</p>
              <p>{t(freshnessLabels[row.freshness.status]!)}</p>
            </div>
          </details>

          <div>
            <Button asChild variant="outline" size="sm" className="h-8 gap-1.5 font-semibold text-xs shadow-2xs">
              <Link href={"/bookings?bookingId=" + row.id}>
                <T source="Open Booking" />
                <ArrowRight aria-hidden="true" className="size-3.5 rtl:rotate-180" />
              </Link>
            </Button>
          </div>
        </div>
      </td>
    </tr>
  );
}

export function ReadinessDashboardWorkspace() {
  const translateUi = useT();
  const t = useT();
  const [draft, setDraft] = useState<Filter>(initial);
  const [filters, setFilters] = useState<Filter>(initial);
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [retry, setRetry] = useState(0);
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const [index, setIndex] = useState(0);
  const [partnerSearch, setPartnerSearch] = useState("");
  const [productSearch, setProductSearch] = useState("");

  const partners = usePagedLookup<PartnerOption>("/api/platform/partners/lookup", partnerSearch, draft.partnerId);
  const products = usePagedLookup<Named>("/api/platform/catalog/products/lookup", productSearch, draft.productId);

  const cursor = cursors[index] ?? null;

  const resetPages = () => {
    setIndex(0);
    setCursors([null]);
  };

  const applyFilters = (next: Filter) => {
    resetPages();
    setFilters({ ...next, documentCode: next.documentCode.trim() });
  };

  const filtersChanged = Object.keys(initial).some(
    (key) => draft[key as keyof Filter].trim() !== filters[key as keyof Filter],
  );

  const filterCount = Object.entries(filters).filter(([key, value]) => key !== "period" && value).length;

  useEffect(() => {
    const controller = new AbortController();
    setBusy(true);
    setError(null);
    setData(null);
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value) params.set(key, value);
    });
    if (cursor) params.set("cursor", cursor);
    void fetch("/api/platform/bookings/readiness?" + params, { signal: controller.signal })
      .then((response) => readApiData<unknown>(response))
      .then((value) => {
        const parsed = validateReadinessDashboard(value);
        if (!controller.signal.aborted) setData(parsed);
      })
      .catch((cause) => {
        if (!controller.signal.aborted)
          setError(requestErrorMessage(cause, "Readiness could not be loaded."));
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [filters, cursor, retry]);

  const readinessRows = useMemo(
    () => data?.items.map((row) => <ReadinessBooking key={row.id} row={row} />),
    [data?.items, t],
  );

  const refresh = () => {
    resetPages();
    setRetry((value) => value + 1);
  };

  useEffect(() => {
    const handleRefresh = () => refresh();
    window.addEventListener("readiness:refresh", handleRefresh);
    return () => window.removeEventListener("readiness:refresh", handleRefresh);
  }, []);

  return (
    <div className="min-w-0 space-y-6 pb-12">
      {/* Header */}
      <PageHeader
        eyebrow={translateUi("Tour Time Slot checklist")}
        title={translateUi("Booking readiness")}
        description={translateUi(
          "See what is missing, follow up with Partners and prepare each booking for the tour time slot.",
        )}
      />

      {/* Clean KPI Cards */}
        <section aria-label={t("Readiness overview")} aria-busy={!data && !error} className="space-y-3">
          <dl className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {overviewCards.map(({ key, label, hint, icon: Icon, tone }) => (
              <div
                key={key}
                className="min-w-0 rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-2xs transition-all space-y-1.5"
              >
                <dt className="flex items-center justify-between gap-2 text-xs font-semibold text-muted-foreground">
                  <span className="truncate">{t(label)}</span>
                  <span className={cn("hidden size-8 shrink-0 items-center justify-center rounded-xl sm:flex", tone)}>
                    <Icon aria-hidden="true" className="size-4" />
                  </span>
                </dt>
                <dd
                  className="text-3xl font-bold tracking-tight text-foreground tabular-nums"
                  data-metric={key}
                >
                  {data ? <NumberTicker value={data.metrics[key]} /> : error ? "—" : <Skeleton className="inline-block h-6 w-9" />}
                </dd>
                <dd className="text-xs text-muted-foreground line-clamp-1">{t(hint)}</dd>
              </div>
            ))}
          </dl>

          {/* Timing indicators */}
          <div className="flex flex-wrap items-center gap-2 px-1 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 font-medium text-foreground shadow-2xs">
              <CalendarDays aria-hidden="true" className="size-3.5 text-primary" />
              <T source="Departing today" />:
              <strong data-metric="today" className="tabular-nums font-bold">
                {data ? <NumberTicker value={data.metrics.today} /> : "—"}
              </strong>
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 font-medium text-foreground shadow-2xs">
              <T source="Departing tomorrow" />:
              <strong data-metric="tomorrow" className="tabular-nums font-bold">
                {data ? <NumberTicker value={data.metrics.tomorrow} /> : "—"}
              </strong>
            </span>
          </div>

          {/* Hidden metrics required for background checks */}
          <div className="hidden" aria-hidden="true">
            <span data-metric="pending">{data?.metrics.pending}</span>
            <span data-metric="retryAttention">{data?.metrics.retryAttention}</span>
          </div>
        </section>

      {/* Filter Card */}
      <form
        className="min-w-0 rounded-2xl border border-border bg-card shadow-2xs"
        onSubmit={(event) => {
          event.preventDefault();
          applyFilters(draft);
        }}
      >
        <div className="flex flex-wrap items-end justify-between gap-3 p-4 sm:p-5">
          <label className="min-w-0 w-full space-y-1.5 sm:w-72">
            <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
              <CalendarDays className="size-3.5 text-primary" aria-hidden="true" />
              <T source="Service window" />
            </span>
            <Select
              aria-label={t("Service window")}
              value={draft.period}
              onChange={(event) =>
                setDraft((value) => ({ ...value, period: event.target.value as Filter["period"] }))
              }
              className="h-10 text-sm font-semibold rounded-xl w-full min-w-[200px]"
            >
              {Object.entries(periods).map(([key, label]) => (
                <option key={key} value={key}>
                  {t(label)}
                </option>
              ))}
            </Select>
          </label>

          <div className="flex flex-wrap items-center gap-2">
            {filtersChanged && (
              <span
                role="status"
                className="inline-flex items-center gap-1 rounded-lg border border-amber-500/25 bg-amber-500/10 px-2.5 py-1 text-xs font-semibold text-amber-800 dark:text-amber-200"
              >
                <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
                <T source="Filters changed. Apply to update the list." />
              </span>
            )}
            <Button type="submit" size="sm" className="h-10 px-4 rounded-xl font-semibold gap-1.5 shadow-2xs">
              <SlidersHorizontal className="size-3.5" aria-hidden="true" />
              <T source="Apply filters" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setDraft(initial);
                setFilters(initial);
                setPartnerSearch("");
                setProductSearch("");
                resetPages();
              }}
              className="h-10 px-4 rounded-xl font-semibold"
            >
              <T source="Clear filters" />
            </Button>
          </div>
        </div>

        {/* More Filters Drawer */}
        <details className="group border-t border-border">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-xs font-semibold text-muted-foreground outline-none hover:text-foreground hover:bg-muted/20 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-5 [&::-webkit-details-marker]:hidden transition-colors">
            <SlidersHorizontal aria-hidden="true" className="size-3.5 text-primary" />
            <span><T source="More readiness filters" /></span>
            {filterCount > 0 && (
              <Badge variant="secondary" className="px-1.5 py-0 text-[10px] font-bold">
                {filterCount}
              </Badge>
            )}
            <ChevronDown
              aria-hidden="true"
              className="ms-auto size-4 text-muted-foreground transition-transform group-open:rotate-180"
            />
          </summary>

          <div className="grid min-w-0 gap-4 border-t border-border p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-3 bg-muted/5">
            {/* Partner Filter */}
            <div className="min-w-0 space-y-2">
              <label htmlFor="readiness-partner-search" className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                <Building2 className="size-3.5 text-primary" aria-hidden="true" />
                <T source="Partner" />
              </label>
              <Input
                id="readiness-partner-search"
                aria-label={t("Find Partner")}
                placeholder={t("Find Partner")}
                value={partnerSearch}
                onChange={(event) => setPartnerSearch(event.target.value)}
                className="h-9 text-xs"
              />
              <Select
                aria-label={t("Partner")}
                disabled={partners.loading || Boolean(partners.error)}
                value={draft.partnerId}
                onChange={(event) => setDraft((value) => ({ ...value, partnerId: event.target.value }))}
                className="h-9 text-xs"
              >
                <option value="">{t("All Partners")}</option>
                {partners.items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.displayName || item.legalName}
                  </option>
                ))}
              </Select>
              {partners.error ? (
                <div role="alert" className="space-y-1 text-xs text-destructive">
                  {t(partners.error)}
                  <Button type="button" variant="outline" size="sm" onClick={partners.retry}>
                    <T source="Retry Partner options" />
                  </Button>
                </div>
              ) : (
                <LookupPages lookup={partners} />
              )}
            </div>

            {/* Tour Filter */}
            <div className="min-w-0 space-y-2">
              <label htmlFor="readiness-tour-search" className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                <CalendarDays className="size-3.5 text-primary" aria-hidden="true" />
                <T source="Tour" />
              </label>
              <Input
                id="readiness-tour-search"
                aria-label={t("Find Tour")}
                placeholder={t("Find Tour")}
                value={productSearch}
                onChange={(event) => setProductSearch(event.target.value)}
                className="h-9 text-xs"
              />
              <Select
                aria-label={t("Tour")}
                disabled={products.loading || Boolean(products.error)}
                value={draft.productId}
                onChange={(event) => setDraft((value) => ({ ...value, productId: event.target.value }))}
                className="h-9 text-xs"
              >
                <option value="">{t("All Tours")}</option>
                {products.items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </Select>
              {products.error ? (
                <div role="alert" className="space-y-1 text-xs text-destructive">
                  {t(products.error)}
                  <Button type="button" variant="outline" size="sm" onClick={products.retry}>
                    <T source="Retry Tour options" />
                  </Button>
                </div>
              ) : (
                <LookupPages lookup={products} />
              )}
            </div>

            {/* Requirements & Status */}
            <div className="min-w-0 space-y-2">
              <label className="min-w-0 block space-y-1 text-xs font-semibold text-foreground">
                <span><T source="Missing requirement" /></span>
                <Select
                  aria-label={t("Missing requirement")}
                  value={draft.missing}
                  onChange={(event) => setDraft((value) => ({ ...value, missing: event.target.value }))}
                  className="h-9 text-xs"
                >
                  <option value="">{t("Any requirement")}</option>
                  <option value="DOCUMENT">{t("Document")}</option>
                  <option value="HOTEL_NAME">{t("Hotel name")}</option>
                  <option value="ROOM_NUMBER">{t("Room number")}</option>
                </Select>
              </label>

              <label className="min-w-0 block space-y-1 text-xs font-semibold text-foreground">
                <span><T source="Readiness" /></span>
                <Select
                  aria-label={t("Readiness")}
                  value={draft.status}
                  onChange={(event) => setDraft((value) => ({ ...value, status: event.target.value }))}
                  className="h-9 text-xs"
                >
                  <option value="">{t("Any readiness status")}</option>
                  {statuses.map((status) => (
                    <option key={status} value={status}>
                      {t(statusLabels[status]!)}
                    </option>
                  ))}
                </Select>
              </label>
            </div>

            {/* Advanced Filters */}
            <details className="min-w-0 sm:col-span-2 lg:col-span-3 text-xs pt-1 group">
              <summary className="cursor-pointer font-semibold text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring flex items-center gap-1.5 select-none hover:text-foreground">
                <span><T source="Advanced verification filters" /></span>
                <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" aria-hidden="true" />
              </summary>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 pt-2 border-t border-border/40">
                <label className="min-w-0 space-y-1 text-xs font-semibold text-foreground">
                  <span><T source="Missing document code" /></span>
                  <Input
                    aria-label={t("Missing document code")}
                    value={draft.documentCode}
                    onChange={(event) => setDraft((value) => ({ ...value, documentCode: event.target.value }))}
                    className="h-9 text-xs"
                  />
                </label>
                <label className="min-w-0 space-y-1 text-xs font-semibold text-foreground">
                  <span><T source="Processing freshness" /></span>
                  <Select
                    aria-label={t("Processing freshness")}
                    value={draft.freshness}
                    onChange={(event) => setDraft((value) => ({ ...value, freshness: event.target.value }))}
                    className="h-9 text-xs"
                  >
                    <option value="">{t("Any freshness status")}</option>
                    {freshnessStatuses.map((status) => (
                      <option key={status} value={status}>
                        {t(freshnessLabels[status]!)}
                      </option>
                    ))}
                  </Select>
                </label>
              </div>
            </details>
          </div>
        </details>
      </form>

      {/* Loading state */}
      {busy && (
        <section aria-busy="true" aria-label={t("Loading readiness…")} className="space-y-3">
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground font-medium">
            <RefreshCw aria-hidden="true" className="size-4 animate-spin text-primary" />
            <T source="Loading readiness…" />
          </p>
          {[0, 1, 2].map((key) => (
            <Skeleton key={key} className="h-24 w-full rounded-2xl" />
          ))}
        </section>
      )}

      {/* Error state */}
      {error && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-2xl border border-destructive/30 bg-destructive/5 p-5 shadow-sm"
        >
          <AlertCircle aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-destructive" />
          <div className="min-w-0 space-y-3">
            <p className="font-bold text-destructive">
              <T source="Readiness could not be loaded." />
            </p>
            <p className="break-words text-sm text-muted-foreground">{t(error)}</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" disabled={busy} onClick={() => setRetry((value) => value + 1)}>
                <RefreshCw aria-hidden="true" className="size-4" />
                <T source="Retry readiness" />
              </Button>
              {index > 0 && (
                <Button type="button" variant="outline" onClick={refresh}>
                  <T source="Refresh readiness" />
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Data Table */}
      {data && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 px-1">
            <div>
              <h2 className="text-base font-bold text-foreground tracking-tight">{t(periods[filters.period])}</h2>
              <p className="text-xs text-muted-foreground">
                <T source="{count} Bookings" values={{ count: data.total }} /> ·{" "}
                <T source="Urgent bookings appear first" />
              </p>
            </div>
          </div>

          {filters.period === "COMPLETED" && (
            <div
              role="note"
              className="flex items-center gap-2 rounded-xl border border-border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground"
            >
              <Info aria-hidden="true" className="size-3.5 shrink-0 text-primary" />
              <T source="These tours are completed. Missing requirements remain visible for follow-up; completion and financial settlement stay independent." />
            </div>
          )}

          {filters.period === "DIAGNOSTICS" && (
            <div
              role="note"
              className="flex items-center gap-2 rounded-xl border border-border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground"
            >
              <Info aria-hidden="true" className="size-3.5 shrink-0 text-primary" />
              <T source="These records lack reliable frozen evidence. They require review and are not proven missing-requirement errors." />
            </div>
          )}

          {data.items.length === 0 ? (
            <div
              role="status"
              className="flex flex-col items-center rounded-2xl border border-dashed border-border bg-card px-5 py-16 text-center shadow-2xs"
            >
              <span className="mb-3 rounded-2xl bg-muted p-3">
                <ClipboardCheck aria-hidden="true" className="size-8 text-muted-foreground/60" />
              </span>
              <p className="font-semibold text-foreground text-sm">
                <T source="No Bookings match these readiness filters." />
              </p>
              <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                <T source="Try another service window or clear the filters to see more bookings." />
              </p>
            </div>
          ) : (
            <div className="min-w-0 lg:overflow-hidden lg:rounded-2xl lg:border lg:border-border lg:bg-card lg:shadow-2xs">
              <table className="block w-full table-fixed text-start lg:table">
                <caption className="sr-only">
                  <T source="Readiness exception Bookings" />
                </caption>
                <colgroup className="hidden lg:table-column-group">
                  <col className="w-[30%]" />
                  <col className="w-[22%]" />
                  <col className="w-[28%]" />
                  <col className="w-[20%]" />
                </colgroup>
                <thead className="hidden bg-muted/30 border-b border-border/60 lg:table-header-group">
                  <tr>
                    {["Booking", "Tour Time Slot", "Requirements", "Readiness"].map((label) => (
                      <th
                        scope="col"
                        key={label}
                        className="px-4 py-3 text-start text-[11px] font-bold uppercase tracking-wider text-muted-foreground"
                      >
                        {t(label)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="grid gap-3 lg:table-row-group lg:divide-y lg:divide-border/60">{readinessRows}</tbody>
              </table>
            </div>
          )}

          {/* Pagination */}
          {(index > 0 || data.nextCursor) && (
            <nav
              aria-label={t("Readiness pages")}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/70 bg-card/90 backdrop-blur-sm px-4 py-3 shadow-2xs transition-all sm:px-5"
            >
              <div className="flex items-center gap-2">
                <span className="size-1.5 shrink-0 rounded-full bg-primary/70 animate-pulse" aria-hidden="true" />
                <span className="text-xs font-semibold text-muted-foreground tabular-nums">
                  <T source="Page {number}" values={{ number: index + 1 }} />
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy || index === 0}
                  onClick={() => {
                    smoothScrollToTop();
                    setIndex((value) => value - 1);
                  }}
                  className="h-9 min-w-24 gap-1.5 rounded-xl border-border/80 bg-background/80 text-foreground hover:bg-muted text-xs font-semibold shadow-2xs transition-all active:scale-[0.98] disabled:opacity-35 disabled:pointer-events-none cursor-pointer"
                >
                  <ChevronLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
                  <T source="Previous" />
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy || !data.nextCursor}
                  onClick={() => {
                    smoothScrollToTop();
                    setCursors((values) => [...values.slice(0, index + 1), data.nextCursor]);
                    setIndex((value) => value + 1);
                  }}
                  className="h-9 min-w-24 gap-1.5 rounded-xl border-border/80 bg-background/80 text-foreground hover:bg-muted text-xs font-semibold shadow-2xs transition-all active:scale-[0.98] disabled:opacity-35 disabled:pointer-events-none cursor-pointer"
                >
                  <T source="Next" />
                  <ChevronRight className="size-4 rtl:rotate-180" aria-hidden="true" />
                </Button>
              </div>
            </nav>
          )}
        </div>
      )}
    </div>
  );
}
