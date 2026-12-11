"use client";
import { memo, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  Clock3,
  Download,
  History,
  Search,
  ShieldCheck,
  Copy,
  ArrowUpRight,
  Filter as FilterIcon,
  RotateCcw,
  Check,
  ChevronLeft,
  ChevronRight,
  Building2,
  CheckCircle2,
  Compass,
  GitCompare,
  Sparkles,
  Ticket,
  User,
  Activity,
  Receipt,
  Layers,
  Lock,
  SlidersHorizontal,
  RefreshCw,
} from "lucide-react";
import { requestErrorMessage, fetchApiResponse, readApiData } from "@/lib/api-fetch";
import {
  auditCategories,
  auditRecordTypes,
  auditChanges,
  auditDateRange,
  auditFieldLabels,
  auditOutcomes,
  auditTitle,
  validateAuditResult,
  type AuditEvent,
  type AuditResult,
  type AuditValue,
} from "@/lib/audit-display";
import { uiDateTimeFormat, languageDisplayName  } from "@/lib/locale-format";
import { travelerField } from "@/lib/booking-change-display";
import { usePagedLookup } from "@/lib/use-paged-lookup";
import { smoothScrollToTop } from "./ui/pagination";
import { PageHeader } from "./page-header";
import { BookingChangeRow } from "./booking-change-row";
import { localizedCode } from "./localized-code";
import { useT, T, useLocalization } from "./localization-provider";
import { toast } from "@/components/ui/toast";
import { Button } from "./ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "./ui/input";
import { SearchInput } from "./ui/search-input";
import { Select } from "./ui/select";
import {
  DialogRoot,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogBody,
  DialogFooter,
} from "./ui/dialog";
import { cn } from "@/lib/utils";

export type { AuditEvent } from "@/lib/audit-display";

type Filter = {
  from: string;
  to: string;
  category: string;
  actor: string;
  partnerCompanyId: string;
  bookingId: string;
  entityType: string;
  action: string;
  outcome: string;
  productId: string;
};

const emptyFilter = (): Filter => ({
  ...auditDateRange(30),
  category: "",
  actor: "",
  partnerCompanyId: "",
  bookingId: "",
  entityType: "",
  action: "",
  outcome: "",
  productId: "",
});

function query(filter: Filter) {
  const p = new URLSearchParams();
  for (const [key, value] of Object.entries(filter)) {
    if (value.trim()) p.set(key, value.trim());
  }
  return p;
}

function fromUrl() {
  const f = emptyFilter(),
    p = new URLSearchParams(window.location.search);
  for (const key of Object.keys(f) as (keyof Filter)[]) {
    if (p.has(key)) f[key] = p.get(key)!;
  }
  return f;
}

type Translate = (source: string, values?: Record<string, string | number>) => string;

function fieldLabel(key: string, t: Translate) {
  const traveler = travelerField(key);
  return traveler
    ? t(traveler.field === "name" ? "{traveler} · Name" : "{traveler} · Age", {
        traveler: t(
          traveler.kind === "adult"
            ? "Adult {number}"
            : traveler.kind === "child"
            ? "Child {number}"
            : traveler.kind === "infant"
            ? "Infant {number}"
            : "Traveler {number}",
          { number: traveler.number }
        ),
      })
    : auditFieldLabels[key]
    ? t(auditFieldLabels[key])
    : t("Recorded field: {field}", { field: key });
}

function formatValue(
  key: string,
  value: AuditValue | undefined,
  event: AuditEvent,
  locale: string,
  t: Translate,
  depth = 0
): string {
  if (value === undefined) return t("Not recorded");
  if (value === null || value === "") return t("Not provided");
  if (typeof value === "boolean") return t(value ? "Yes" : "No");
  if (key === "status" && event.outcome === "WITHDRAWN" && value === "REJECTED")
    return t("Withdrawn");
  if (depth > 8) return t("Recorded detail");
  if (key === "weekdays" && Array.isArray(value)) {
    const days = [
      "Sunday",
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
    ];
    return value
      .filter((d): d is number => typeof d === "number" && d >= 0 && d <= 6)
      .map((d) => t(days[d]!))
      .join(", ");
  }
  if (key === "departureTimes" && Array.isArray(value)) return value.join(", ");
  if (
    key === "languageCode" &&
    typeof value === "string" &&
    /^[a-z]{2}(-[A-Z]{2})?$/.test(value)
  )
    return languageDisplayName(value, locale, value);
  if (
    [
      "approvalStatus",
      "completionStatus",
      "reviewStatus",
      "status",
      "customerCollectionMode",
      "bookingUnit",
      "capacityMode",
      "extraPricingUnit",
      "partnerAccessMode",
      "guideLanguageMode",
      "mode",
      "direction",
    ].includes(key)
  )
    return localizedCode(String(value), t);
  if (
    ["serviceDate", "startDate", "endDate"].includes(key) &&
    typeof value === "string" &&
    Number.isFinite(Date.parse(value))
  )
    return uiDateTimeFormat(locale, {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(value));
  if (
    ["serviceStartsAt", "serviceEndsAt", "effectiveFrom", "pickupAssignedAt"].includes(key) &&
    typeof value === "string" &&
    Number.isFinite(Date.parse(value))
  )
    return uiDateTimeFormat(locale, {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Africa/Cairo",
    }).format(new Date(value));
  return (
    event.valueLabels[String(value)] ??
    (typeof value === "number"
      ? new Intl.NumberFormat(locale).format(value)
      : String(value))
  );
}

function Outcome({ event }: { event: AuditEvent }) {
  const { t } = useLocalization();
  const outcome = event.outcome;
  const isApproved = outcome === "APPROVED" || outcome === "APPLIED" || outcome === "COMPLETED";
  const isRejected = outcome === "REJECTED";
  const isRequested = outcome === "REQUESTED" || outcome === "REVIEWING";
  const style = isRejected
    ? "border-rose-500/30 bg-rose-500/10 text-rose-800 dark:text-rose-200"
    : isRequested
    ? "border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200"
    : isApproved
    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
    : "border-border/80 bg-muted/60 text-foreground";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider",
        style
      )}
    >
      {isApproved && (
        <CheckCircle2 className="size-3 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
      )}
      {isRejected && <span className="size-1.5 rounded-full bg-rose-600" aria-hidden="true" />}
      {isRequested && (
        <span className="size-1.5 rounded-full bg-amber-600 animate-pulse" aria-hidden="true" />
      )}
      {t(auditOutcomes[outcome] ?? outcome)}
    </span>
  );
}

function Changes({ event, limit = Infinity, changes = auditChanges(event) }: { event: AuditEvent; limit?: number; changes?: ReturnType<typeof auditChanges> }) {
  const { locale, t } = useLocalization();
  return (
    <dl className="grid min-w-0 gap-2.5 sm:grid-cols-2">
      {changes.slice(0, limit).map((c) => (
        <BookingChangeRow
          key={c.key}
          label={fieldLabel(c.key, t)}
          hasBefore={c.hasBefore}
          before={formatValue(c.key, c.before, event, locale, t)}
          after={formatValue(c.key, c.after, event, locale, t)}
          afterLabel={
            event.outcome === "REQUESTED" ? "Requested" : c.hasBefore ? "After" : "Recorded"
          }
        />
      ))}
    </dl>
  );
}

function ScheduleSummary({ event }: { event: AuditEvent }) {
  const { locale, t } = useLocalization();
  const c = event.context;
  if (!event.action.startsWith("GUIDE_SCHEDULE_") || typeof c?.["languageCode"] !== "string")
    return null;
  return (
    <div className="mt-3 rounded-xl border border-border/70 bg-card/60 p-3 text-xs">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-medium text-foreground">
        <span className="font-semibold text-foreground">
          {t("Guide language")}: {languageDisplayName(c["languageCode"], locale, c["languageCode"])}
        </span>
        {Array.isArray(c["weekdays"]) && (
          <span>{formatValue("weekdays", c["weekdays"], event, locale, t)}</span>
        )}
        {Array.isArray(c["departureTimes"]) && <span>{c["departureTimes"].join(", ")}</span>}
        {c["unlimited"] === true && <span>{t("No end date")}</span>}
      </div>
    </div>
  );
}

const AuditRows = memo(function AuditRows({
  items,
  zone,
  onInspect,
}: {
  items: AuditEvent[];
  zone: string;
  onInspect: (event: AuditEvent) => void;
}) {
  const { locale, t } = useLocalization();
  const dateFormat = useMemo(
    () =>
      uiDateTimeFormat(locale, {
        day: "numeric",
        month: "long",
        year: "numeric",
        weekday: "long",
        timeZone: zone,
      }),
    [locale, zone]
  );
  const groupedItems = useMemo(() => {
    const groups: { day: string; events: AuditEvent[] }[] = [];
    let currentGroup: { day: string; events: AuditEvent[] } | null = null;
    for (const item of items) {
      const day = dateFormat.format(new Date(item.occurredAt));
      if (!currentGroup || currentGroup.day !== day) {
        currentGroup = { day, events: [] };
        groups.push(currentGroup);
      }
      currentGroup.events.push(item);
    }
    return groups;
  }, [items, dateFormat]);
  const timeFormat = useMemo(
    () => uiDateTimeFormat(locale, { hour: "numeric", minute: "2-digit", timeZone: zone }),
    [locale, zone],
  );

  return (
    <div className="divide-y divide-border/60" data-audit-timeline>
      {groupedItems.map((group) => (
        <section key={group.day} className="relative">
          <div className="sticky top-16 sm:top-[4.5rem] z-20 flex items-center justify-between border-y border-border/70 bg-card/95 backdrop-blur-md px-5 py-2.5 sm:px-6 shadow-2xs transition-colors duration-200">
            <div className="flex items-center gap-2 text-xs font-bold text-foreground">
              <Clock3 className="size-3.5 text-[#d4af37]" aria-hidden="true" />
              <span>{group.day}</span>
            </div>
            <span className="font-mono text-[11px] font-semibold text-muted-foreground bg-muted/60 px-2 py-0.5 rounded-full border border-border/60">
              {group.events.length} <T source="events" />
            </span>
          </div>
          <div className="divide-y divide-border/50">
            {group.events.map((event) => {
              const changes = auditChanges(event);
              return (
                <article
                  key={event.eventKey}
                  data-audit-event={event.eventKey}
                  className="group relative min-w-0 p-5 sm:p-6 transition-colors hover:bg-muted/20"
                >
              {/* Header Bar: Category, Outcome, Target, Time & Action Button */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center rounded-lg border border-border/80 bg-muted/80 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-foreground">
                    {t(auditCategories[event.category] ?? "Activity")}
                  </span>
                  <Outcome event={event} />
                  {event.bookingReference ? (
                    <span className="font-mono font-bold text-xs px-2 py-0.5 rounded-md bg-[#d4af37]/15 text-amber-950 dark:text-[#f3d982] border border-[#d4af37]/40">
                      {event.bookingReference}
                    </span>
                  ) : event.productName ? (
                    <span className="inline-flex items-center gap-1 rounded-md border border-border/60 bg-muted/30 px-2 py-0.5 text-xs font-semibold text-foreground truncate max-w-xs">
                      <Compass className="size-3 text-muted-foreground" aria-hidden="true" />
                      {event.productName}
                    </span>
                  ) : null}
                </div>

                <div className="flex items-center gap-3">
                  <time
                    dateTime={event.occurredAt}
                    className="text-xs font-semibold text-muted-foreground tabular-nums flex items-center gap-1.5"
                  >
                    <Clock3 className="size-3.5 text-muted-foreground/70" aria-hidden="true" />
                    <span>
                      {timeFormat.format(new Date(event.occurredAt))} · {t(zone === "UTC" ? "UTC" : "Cairo")}
                    </span>
                  </time>
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1.5 h-8.5 rounded-xl border-border/80 px-3 text-xs font-semibold shrink-0 shadow-2xs hover:border-[#d4af37]/60 hover:text-foreground cursor-pointer"
                    onClick={() => onInspect(event)}
                  >
                    <T source="View details" />
                    <ArrowUpRight className="size-3.5 text-muted-foreground" aria-hidden="true" />
                  </Button>
                </div>
              </div>

              {/* Event Title */}
              <h3 className="mt-2.5 text-base sm:text-lg font-bold text-foreground leading-snug break-words">
                {t(auditTitle(event))}
              </h3>

              {/* Actor & Target Context Line */}
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span className="font-semibold text-foreground inline-flex items-center gap-1.5">
                  {event.actorKind === "SYSTEM" ? (
                    <Sparkles className="size-3.5 text-[#d4af37]" aria-hidden="true" />
                  ) : (
                    <User className="size-3.5 text-muted-foreground" aria-hidden="true" />
                  )}
                  <span>
                    {event.actorName ??
                      (event.actorKind === "SYSTEM"
                        ? t("System Automation")
                        : t("Actor unavailable"))}
                  </span>
                </span>
                {event.actorRole && (
                  <span className="px-1.5 py-0.5 rounded border border-border/80 text-[10px] font-bold bg-muted/50 text-foreground">
                    {localizedCode(event.actorRole, t)}
                  </span>
                )}
                {event.partnerName && (
                  <span>
                    • <span className="font-medium text-foreground">{event.partnerName}</span>
                  </span>
                )}
                {event.productName && !event.bookingReference && (
                  <span>
                    • <span className="font-medium text-foreground">{event.productName}</span>
                  </span>
                )}
              </div>

              {/* Requested Alert */}
              {event.outcome === "REQUESTED" && (
                <p className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-950 dark:text-amber-100">
                  <T source="Requested values only. These changes were not applied by this request." />
                </p>
              )}

              {/* Guide Schedule Summary */}
              <ScheduleSummary event={event} />

              {/* WHAT CHANGED: Visual comparison block */}
              {changes.length > 0 && (
                <div className="mt-3.5 rounded-xl border border-border/70 bg-card/60 p-3.5 shadow-2xs">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
                      <GitCompare className="size-3.5 text-[#d4af37]" aria-hidden="true" />
                      <T source="What Changed" />
                    </span>
                    <span className="text-[11px] font-semibold text-muted-foreground">
                      {t("{count} fields updated", { count: changes.length })}
                    </span>
                  </div>
                  <Changes event={event} changes={changes} limit={2} />
                  {changes.length > 2 && (
                    <span
                      onClick={() => onInspect(event)}
                      className="mt-2.5 inline-flex text-xs font-semibold text-primary hover:underline items-center gap-1 cursor-pointer"
                    >
                      <span>{t("{count} more changes", { count: changes.length - 2 })}</span>
                      <ArrowUpRight className="size-3" aria-hidden="true" />
                    </span>
                  )}
                </div>
              )}

              {/* Reason / Admin note */}
              {event.reason && (
                <div className="mt-3 rounded-xl border-s-3 border-[#d4af37] bg-muted/20 p-3 text-xs leading-relaxed">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-0.5">
                    <T source="Reason or note" />
                  </span>
                  <p className="text-foreground whitespace-pre-wrap break-words" dir="auto">
                    {event.reason}
                  </p>
                </div>
              )}

              {/* Clean status note if no field changes recorded */}
              {changes.length === 0 && !event.reason && (
                <div className="mt-2.5 flex items-center gap-2 text-xs text-muted-foreground">
                  <CheckCircle2 className="size-3.5 text-emerald-500 shrink-0" aria-hidden="true" />
                  <span>
                    {t(auditTitle(event))} — {t("Recorded successfully.")}
                  </span>
                </div>
              )}
              </article>
            );
          })}
        </div>
      </section>
    ))}
  </div>
);
});

function FilterForm({
  filter,
  hasSeedEvents,
  onApply,
}: {
  filter: Filter;
  hasSeedEvents: boolean;
  onApply: (filter: Filter) => void;
}) {
  const hasAdvancedFilters = Boolean(
    filter.partnerCompanyId || filter.productId || filter.bookingId || filter.action || filter.entityType
  );
  const { t } = useLocalization(),
    form = useRef<HTMLFormElement>(null),
    [partnerSearch, setPartnerSearch] = useState(""),
    [productSearch, setProductSearch] = useState(""),
    [openedAdvanced, setOpenedAdvanced] = useState(false);
  const lookupsEnabled = hasAdvancedFilters || openedAdvanced;
  const partners = usePagedLookup<{ id: string; legalName: string; displayName: string | null }>(
    "/api/platform/partners/lookup",
    partnerSearch,
    filter.partnerCompanyId,
    lookupsEnabled,
  );
  const products = usePagedLookup<{ id: string; name: string }>(
    "/api/platform/catalog/products/lookup",
    productSearch,
    filter.productId,
    lookupsEnabled,
  );

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget),
      next = { ...filter };
    for (const key of Object.keys(next) as (keyof Filter)[]) {
      next[key] = String(data.get(key) ?? "").trim();
    }
    onApply(next);
  }

  return (
    <form
      ref={form}
      onSubmit={submit}
      className="rounded-2xl border border-border/80 bg-card/80 backdrop-blur-xs p-5 shadow-xs space-y-4"
      aria-label={t("Audit filters")}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-3.5">
        <div className="flex items-center gap-2">
          <FilterIcon className="size-4 text-primary" aria-hidden="true" />
          <h2 className="text-sm font-bold text-foreground">
            <T source="Find activity" />
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground me-1 hidden sm:inline">
            <T source="Quick range:" />
          </span>
          {[7, 30, 90].map((days) => (
            <Button
              key={days}
              type="button"
              size="sm"
              variant="outline"
              className="h-7.5 px-3 rounded-full text-xs font-semibold cursor-pointer border-border/80 hover:bg-muted"
              onClick={() => {
                const range = auditDateRange(days);
                if (form.current) {
                  (form.current.elements.namedItem("from") as HTMLInputElement).value = range.from;
                  (form.current.elements.namedItem("to") as HTMLInputElement).value = range.to;
                }
              }}
            >
              {t("Last {days} days", { days })}
            </Button>
          ))}
        </div>
      </div>

      {/* Search activity full-width bar */}
      <div className="space-y-1.5">
        <label htmlFor="audit-search" className="block text-xs font-semibold text-foreground">
          <T source="Search activity" />
        </label>
        <div className="relative">
          <Search
            className="absolute start-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            id="audit-search"
            name="actor"
            defaultValue={filter.actor}
            maxLength={100}
            placeholder={t("Booking, tour, partner, person, action or reason")}
            className="h-10 ps-9.5 text-xs rounded-xl"
          />
        </div>
      </div>

      {/* 4-column filter grid */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <label className="space-y-1.5 text-xs font-semibold text-foreground">
          <T source="From (UTC)" />
          <Input
            name="from"
            type="date"
            required
            defaultValue={filter.from}
            className="h-9.5 text-xs rounded-xl"
          />
        </label>
        <label className="space-y-1.5 text-xs font-semibold text-foreground">
          <T source="To (UTC)" />
          <Input
            name="to"
            type="date"
            required
            defaultValue={filter.to}
            className="h-9.5 text-xs rounded-xl"
          />
        </label>
        <label className="space-y-1.5 text-xs font-semibold text-foreground">
          <T source="Category" />
          <Select
            name="category"
            defaultValue={filter.category}
            className="h-9.5 text-xs rounded-xl"
          >
            <option value="">{t("All categories")}</option>
            {Object.entries(auditCategories).filter(([value]) => value !== "SEED" || hasSeedEvents).map(([value, label]) => (
              <option key={value} value={value}>
                {t(label)}
              </option>
            ))}
          </Select>
        </label>
        <label className="space-y-1.5 text-xs font-semibold text-foreground">
          <T source="Outcome" />
          <Select
            name="outcome"
            defaultValue={filter.outcome}
            className="h-9.5 text-xs rounded-xl"
          >
            <option value="">{t("All outcomes")}</option>
            {Object.entries(auditOutcomes).map(([value, label]) => (
              <option key={value} value={value}>
                {t(label)}
              </option>
            ))}
          </Select>
        </label>
      </div>

      {/* Expandable Advanced Filters */}
      <details
        open={hasAdvancedFilters}
        onToggle={event => { if (event.currentTarget.open) setOpenedAdvanced(true); }}
        className="rounded-xl border border-border/60 bg-muted/20 p-3.5 transition-all"
      >
        <summary className="w-fit cursor-pointer text-xs font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring flex items-center gap-1.5">
          <SlidersHorizontal className="size-3.5" />
          <span>
            <T source="More filters" />
          </span>
          {hasAdvancedFilters && (
            <span className="ms-1 rounded-full bg-primary/10 px-2 py-0.2 text-[10px] font-bold text-primary">
              <T source="Active" />
            </span>
          )}
        </summary>
        <div className="mt-3.5 grid gap-4 sm:grid-cols-2 pt-2 border-t border-border/40">
          <div className="space-y-2">
            <label htmlFor="audit-partner" className="text-xs font-semibold text-foreground">
              <T source="Partner" />
            </label>
            <SearchInput
              aria-label={t("Search partners")}
              value={partnerSearch}
              onValueChange={setPartnerSearch}
              placeholder={t("Search partners")}
            />
            <Select
              id="audit-partner"
              name="partnerCompanyId"
              defaultValue={filter.partnerCompanyId}
              aria-busy={partners.loading}
              className="h-9 text-xs rounded-xl"
            >
              <option value="">{t("All partners")}</option>
              {filter.partnerCompanyId && !partners.items.some(partner => partner.id === filter.partnerCompanyId) &&
                <option value={filter.partnerCompanyId}>{filter.partnerCompanyId}</option>}
              {partners.items.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.displayName ?? p.legalName}
                </option>
              ))}
            </Select>
            {partners.loading && <span className="sr-only" role="status"><T source="Loading partners…" /></span>}
            {partners.error && (
              <p role="alert" className="text-xs text-destructive">
                {t(partners.error)}{" "}
                <button
                  type="button"
                  onClick={partners.retry}
                  className="underline font-semibold"
                >
                  {t("Retry")}
                </button>
              </p>
            )}
            {partners.nextCursor && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="text-xs"
                onClick={() => partners.pagination.next(partners.nextCursor!)}
              >
                <T source="More partners" />
              </Button>
            )}
          </div>
          <div className="space-y-2">
            <label htmlFor="audit-tour" className="text-xs font-semibold text-foreground">
              <T source="Tour" />
            </label>
            <SearchInput
              aria-label={t("Search tours")}
              value={productSearch}
              onValueChange={setProductSearch}
              placeholder={t("Search tours")}
            />
            <Select
              id="audit-tour"
              name="productId"
              defaultValue={filter.productId}
              aria-busy={products.loading}
              className="h-9 text-xs rounded-xl"
            >
              <option value="">{t("All tours")}</option>
              {filter.productId && !products.items.some(product => product.id === filter.productId) &&
                <option value={filter.productId}>{filter.productId}</option>}
              {products.items.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
            {products.loading && <span className="sr-only" role="status"><T source="Loading tours…" /></span>}
            {products.error && (
              <p role="alert" className="text-xs text-destructive">
                {t(products.error)}{" "}
                <button
                  type="button"
                  onClick={products.retry}
                  className="underline font-semibold"
                >
                  {t("Retry")}
                </button>
              </p>
            )}
            {products.nextCursor && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="text-xs"
                onClick={() => products.pagination.next(products.nextCursor!)}
              >
                <T source="More tours" />
              </Button>
            )}
          </div>
          <label className="space-y-1.5 text-xs font-semibold text-foreground">
            <T source="Booking ID" />
            <Input
              name="bookingId"
              defaultValue={filter.bookingId}
              placeholder={t("Optional booking filter")}
              className="h-9 text-xs rounded-xl"
            />
          </label>
          <label className="space-y-1.5 text-xs font-semibold text-foreground">
            <T source="Action" />
            <Input
              name="action"
              defaultValue={filter.action}
              maxLength={100}
              className="h-9 text-xs rounded-xl"
            />
          </label>
          <label className="space-y-1.5 text-xs font-semibold text-foreground sm:col-span-2">
            <T source="Record type" />
            <Select
              name="entityType"
              defaultValue={filter.entityType}
              className="h-9 text-xs rounded-xl"
            >
              <option value="">{t("All record types")}</option>
              {Object.entries(auditRecordTypes).map(([value, label]) => (
                <option key={value} value={value}>
                  {t(label)}
                </option>
              ))}
            </Select>
          </label>
        </div>
      </details>

      {/* Footer with Hint & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <p className="text-xs text-muted-foreground">
          <T source="Date filters use UTC calendar days. Event times can be viewed in Cairo or UTC." />
        </p>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5 text-xs font-semibold cursor-pointer border-border/80 hover:bg-muted"
            onClick={() => onApply(emptyFilter())}
          >
            <RotateCcw className="size-3.5" />
            <T source="Reset filters" />
          </Button>
          <Button
            type="submit"
            size="sm"
            className="gap-1.5 text-xs font-bold shadow-xs cursor-pointer"
          >
            <Check className="size-3.5" />
            <T source="Apply filters" />
          </Button>
        </div>
      </div>
    </form>
  );
}

export function AuditCenterWorkspace() {
  const translateUi = useT();
  const { locale, t } = useLocalization(),
    [filter, setFilter] = useState<Filter>(emptyFilter),
    [formKey, setFormKey] = useState(0),
    [ready, setReady] = useState(false),
    [cursors, setCursors] = useState<(string | null)[]>([null]),
    [page, setPage] = useState(1),
    [refresh, setRefresh] = useState(0),
    [result, setResult] = useState<AuditResult | null>(null),
    [hasSeedEvents, setHasSeedEvents] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState<string | null>(null),
    [selected, setSelected] = useState<AuditEvent | null>(null),
    [zone, setZone] = useState("Africa/Cairo"),
    [exporting, setExporting] = useState(false),
    [exportError, setExportError] = useState<string | null>(null),
    [copyMessage, setCopyMessage] = useState("");
  const inspectOrigin = useRef<HTMLElement | null>(null);
  const inspect = useRef((event: AuditEvent) => {
    inspectOrigin.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSelected(event);
    setCopyMessage("");
  }).current;

  function apply(next: Filter, writeUrl = true) {
    setFilter(next);
    setCursors([null]);
    setPage(1);
    setResult(null);
    setSelected(null);
    setFormKey((k) => k + 1);
    setExportError(null);
    if (writeUrl)
      window.history.replaceState(null, "", window.location.pathname + "?" + query(next));
  }

  useEffect(() => {
    apply(fromUrl(), false);
    setReady(true);
    const pop = () => apply(fromUrl(), false);
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    const p = query(filter);
    p.set("page", String(page));
    p.set("cursorPage", "1");
    if (cursors[page - 1]) p.set("cursor", cursors[page - 1]!);
    void fetchApiResponse("/api/platform/audit/events?" + p, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then((response) => readApiData<unknown>(response))
      .then((data) => {
        if (!validateAuditResult(data))
          throw new Error("The audit service returned invalid data. Retry to reload the history.");
        if (!controller.signal.aborted) {
          setResult(data);
          setHasSeedEvents(data.hasSeedEvents ?? Boolean(data.stats["SEED"]));
        }
      })
      .catch((cause) => {
        if (!controller.signal.aborted) {
          const msg = requestErrorMessage(cause, "Audit history could not be loaded. Please try again.");
          setError(msg);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [filter, page, cursors, refresh, ready]);

  function reload() {
    setSelected(null);
    setPage(1);
    setCursors([null]);
    setRefresh((n) => n + 1);
  }

  useEffect(() => {
    const handleRefresh = () => reload();
    window.addEventListener("audit:refresh", handleRefresh);
    return () => window.removeEventListener("audit:refresh", handleRefresh);
  }, []);

  async function download() {
    setExporting(true);
    setExportError(null);
    try {
      const p = query(filter);
      p.set("format", "csv");
      const response = await fetchApiResponse("/api/platform/audit/events?" + p, {}, 120000);
      if (!response.ok) await readApiData(response);
      if (!response.headers.get("content-type")?.includes("text/csv"))
        throw Error("The export service returned an unexpected response. Please try again.");
      const url = URL.createObjectURL(await response.blob()),
        a = document.createElement("a");
      a.href = url;
      a.download = `audit-events-${filter.from}-${filter.to}.csv`;
      a.click();
      toast.success(t("Audit log exported successfully."));
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) {
      const msg = requestErrorMessage(cause, "Audit export failed. Please try again.");
      setExportError(msg);
      toast.error(t(msg));
    } finally {
      setExporting(false);
    }
  }

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopyMessage("copied");
      toast.success(t("Reference copied to clipboard."));
    } catch {
      setCopyMessage("failed");
      toast.error(t("Copy failed. Select and copy the reference manually."));
    }
  }

  const totals = result?.stats ?? {},
    stats = [
      ["Recorded events", result?.total ?? 0, History],
      [
        "Bookings and operations",
        (totals["BOOKING"] ?? 0) + (totals["CAPACITY"] ?? 0) + (totals["PICKUP"] ?? 0),
        Ticket,
      ],
      [
        "Finance and statements",
        (totals["FINANCE"] ?? 0) + (totals["STATEMENT"] ?? 0),
        Receipt,
      ],
      [
        "Other activity",
        Object.entries(totals)
          .filter(([k]) => !["BOOKING", "CAPACITY", "PICKUP", "FINANCE", "STATEMENT"].includes(k))
          .reduce((sum, [, n]) => sum + n, 0),
        Layers,
      ],
    ] as const;

  // Modern Category Navigation Tabs
  const quickCategories = [
    { id: "", label: "All Activity", icon: Activity },
    { id: "BOOKING", label: "Bookings", icon: Ticket },
    { id: "SECURITY", label: "Users & Security", icon: Lock },
    { id: "PARTNER", label: "Partners", icon: Building2 },
    { id: "FINANCE", label: "Finance", icon: Receipt },
    { id: "CATALOG", label: "Catalog", icon: Compass },
  ] as const;

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader
        eyebrow={translateUi("Platform Activity")}
        title={translateUi("Audit Center")}
        description={translateUi(
          "A clear history of recorded changes, decisions and system activity across the platform."
        )}
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={reload}
              disabled={loading}
              className="rounded-xl border-border/80 shadow-2xs font-semibold cursor-pointer h-9 px-3"
            >
              <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
              <span className="hidden sm:inline"><T source="Refresh" /></span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void download()}
              disabled={exporting || loading || !result || !!error || result.total > 10000}
              className="rounded-xl border-border/80 shadow-2xs font-semibold cursor-pointer h-9 gap-1.5"
            >
              <Download className="size-3.5" aria-hidden="true" />
              <T source={exporting ? "Preparing export…" : "Export CSV"} />
            </Button>
          </div>
        }
      />

      {/* Assurance and Timezone Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground bg-muted/30 rounded-xl px-4 py-2.5 border border-border/60">
        <p className="flex items-center gap-2 font-medium">
          <ShieldCheck className="size-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
          <T source="Read-only history. Recorded financial and booking evidence stays unchanged." />
        </p>
        <label className="flex items-center gap-2 font-semibold text-foreground">
          <Clock3 className="size-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
          <T source="Event timezone" />
          <Select
            aria-label={t("Event timezone")}
            value={zone}
            onChange={(e) => setZone(e.target.value)}
            className="h-8 text-xs rounded-lg bg-background"
          >
            <option value="Africa/Cairo">{t("Cairo")}</option>
            <option value="UTC">{t("UTC")}</option>
          </Select>
        </label>
      </div>

      {/* Quick Category Tabs Bar */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
        {quickCategories.map((cat) => {
          const Icon = cat.icon;
          const isActive = filter.category === cat.id;
          const catCount =
            cat.id === ""
              ? result?.total
              : totals[cat.id] ?? 0;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => {
                apply({
                  ...filter,
                  category: cat.id,
                });
              }}
              className={cn(
                "inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition-all cursor-pointer border",
                isActive
                  ? "fp-selected-control border-primary shadow-2xs font-bold"
                  : "bg-card text-muted-foreground border-border/80 hover:bg-muted/70 hover:text-foreground"
              )}
            >
              <Icon className="size-3.5" />
              <span>{t(cat.label)}</span>
              {typeof catCount === "number" && (
                <span
                  data-slot="tab-badge"
                  className="rounded-full bg-muted px-1.5 py-0.2 text-[10px] font-bold font-mono text-foreground"
                >
                  {catCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Main Filter Form */}
      <FilterForm key={formKey} filter={filter} hasSeedEvents={hasSeedEvents} onApply={apply} />

      {/* Metric Stat Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map(([label, count, Icon]) => (
          <div
            key={label}
            className="rounded-2xl border border-border/80 bg-card p-4 sm:p-5 shadow-xs transition hover:border-[#d4af37]/40 flex flex-col justify-between"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-muted-foreground">{t(label)}</p>
              <div className="grid size-8 place-items-center rounded-xl bg-muted/60 text-muted-foreground">
                <Icon className="size-4 text-[#d4af37]" aria-hidden="true" />
              </div>
            </div>
            <p className="mt-2 text-2xl sm:text-3xl font-black tracking-tight text-[#0b1329] dark:text-white tabular-nums">
              {result ? new Intl.NumberFormat(locale).format(count) : "—"}
            </p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
        <p>
          <T source="Totals match the applied filters across every page." />
        </p>
        {result && (
          <p>
            {t("History snapshot: {time}", {
              time: uiDateTimeFormat(locale, {
                dateStyle: "medium",
                timeStyle: "short",
                timeZone: zone,
              }).format(new Date(result.asOf)),
            })}{" "}
            · {t(zone === "UTC" ? "UTC" : "Cairo")}
          </p>
        )}
      </div>

      {result && result.total > 10000 && (
        <p className="text-sm">
          <T source="Narrow the filters to export at most 10,000 events." />
        </p>
      )}

      {exportError && (
        <p
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-950 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-100"
        >
          {t(exportError)}
        </p>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-950 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100"
        >
          <p className="font-semibold">
            <T source="History could not be refreshed" />
          </p>
          <p className="mt-1 text-sm">{t(error)}</p>
          {result && (
            <p className="mt-2 text-xs">
              <T source="Showing the previous history snapshot. It may be out of date." />
            </p>
          )}
          <Button variant="outline" size="sm" className="mt-3 cursor-pointer" onClick={reload}>
            <T source="Retry" />
          </Button>
        </div>
      )}

      {loading && !result && (
        <div
          className="rounded-2xl border border-border/80 bg-card p-1 shadow-xs divide-y divide-border/60"
          aria-label={t("Loading history…")}
          role="status"
        >
          {[0, 1, 2, 3, 4].map((idx) => (
            <div key={idx} className="flex items-center justify-between gap-4 p-4">
              <div className="flex items-center gap-3.5 min-w-0 flex-1">
                <Skeleton className="size-9 rounded-xl shrink-0" />
                <div className="space-y-1.5 flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <Skeleton className="h-4 w-28 rounded-md" />
                    <Skeleton className="h-4 w-16 rounded-full" />
                  </div>
                  <Skeleton className="h-3 w-64 max-w-full rounded-md" />
                </div>
              </div>
              <Skeleton className="h-4 w-24 rounded-md shrink-0" />
            </div>
          ))}
        </div>
      )}

      {result && (
        <section
          aria-label={t("Recorded activity")}
          aria-busy={loading}
          className={`min-w-0 ${loading ? "opacity-60" : ""}`}
        >
          <div className="min-w-0 rounded-2xl border border-border/80 bg-card shadow-xs">
            {/* Table Header Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/80 bg-muted/30 px-5 py-3.5 rounded-t-2xl">
              <div className="flex items-center gap-2.5">
                <History className="size-4 text-primary" aria-hidden="true" />
                <h2 className="text-sm font-bold text-foreground">
                  <T source="Recorded Audit Log" />
                </h2>
                <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-bold text-primary font-mono">
                  {result.total}
                </span>
              </div>
              {filter.category && (
                <span className="text-xs text-muted-foreground font-medium">
                  <T source="Showing:" /> <strong className="text-foreground">{t(auditCategories[filter.category] ?? filter.category)}</strong>
                </span>
              )}
            </div>

            {/* Table Rows Body */}
            <div>
              {result.items.length ? (
                <AuditRows items={result.items} zone={zone} onInspect={inspect} />
              ) : (
                <div className="p-12 text-center">
                  <History className="mx-auto mb-3 size-8 text-muted-foreground" aria-hidden="true" />
                  <h2 className="font-semibold text-foreground">
                    <T source="No recorded activity matches these filters" />
                  </h2>
                  <p className="mt-2 text-sm text-muted-foreground">
                    <T source="Try a wider date range or fewer filters." />
                  </p>
                </div>
              )}
            </div>

            {/* Integrated Table Pagination Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 bg-muted/20 px-5 py-3.5 rounded-b-2xl">
              <Button
                variant="outline"
                size="sm"
                disabled={page === 1 || loading || !!error}
                onClick={() => {
                  smoothScrollToTop();
                  setPage((n) => n - 1);
                }}
                className="h-9 min-w-24 gap-1.5 rounded-xl border-border/80 bg-background/80 text-foreground hover:bg-muted text-xs font-semibold shadow-2xs transition-all active:scale-[0.98] disabled:opacity-35 disabled:pointer-events-none cursor-pointer"
              >
                <ChevronLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
                <T source="Previous" />
              </Button>
              <p className="text-xs font-semibold text-muted-foreground tabular-nums select-none">
                {t("Page {page}", { page: result.page })}
              </p>
              <Button
                variant="outline"
                size="sm"
                disabled={!result.nextCursor || loading || !!error}
                onClick={() => {
                  smoothScrollToTop();
                  setCursors((current) => [...current.slice(0, page), result.nextCursor]);
                  setPage((n) => n + 1);
                }}
                className="h-9 min-w-24 gap-1.5 rounded-xl border-border/80 bg-background/80 text-foreground hover:bg-muted text-xs font-semibold shadow-2xs transition-all active:scale-[0.98] disabled:opacity-35 disabled:pointer-events-none cursor-pointer"
              >
                <T source="Next" />
                <ChevronRight className="size-4 rtl:rotate-180" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </section>
      )}

      {/* Modern Event Details Modal */}
      <DialogRoot
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      >
        <DialogContent
          className="max-w-3xl"
          onCloseAutoFocus={(event) => {
            if (inspectOrigin.current?.isConnected) {
              event.preventDefault();
              inspectOrigin.current.focus();
            }
          }}
        >
          {selected && (
            <>
              <DialogHeader>
                <div className="flex flex-wrap items-center gap-2 mb-1.5">
                  <span className="inline-flex items-center rounded-lg border border-border/80 bg-muted/80 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-foreground">
                    {t(auditCategories[selected.category] ?? "Platform activity")}
                  </span>
                  <Outcome event={selected} />
                </div>
                <DialogTitle className="text-xl font-bold tracking-tight text-foreground">
                  {t(auditTitle(selected))}
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground">
                  {uiDateTimeFormat(locale, {
                    dateStyle: "full",
                    timeStyle: "medium",
                    timeZone: zone,
                  }).format(new Date(selected.occurredAt))}{" "}
                  · {t(zone === "UTC" ? "UTC" : "Cairo")}
                </DialogDescription>
              </DialogHeader>

              <DialogBody className="min-w-0 space-y-5 [overflow-wrap:anywhere]">
                {/* Clear 3-Pillar Context Grid in Modal */}
                <div className="grid gap-3 sm:grid-cols-3 rounded-2xl border border-border/70 bg-card p-4 shadow-2xs text-xs">
                  {/* WHEN */}
                  <div className="space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                      <Clock3 className="size-3 text-[#d4af37]" />
                      <T source="When" />
                    </span>
                    <p className="font-semibold text-foreground text-sm">
                      {uiDateTimeFormat(locale, {
                        hour: "numeric",
                        minute: "2-digit",
                        second: "2-digit",
                        timeZone: "Africa/Cairo",
                      }).format(new Date(selected.occurredAt))}{" "}
                      <span className="text-xs font-normal text-muted-foreground">{t("Cairo")}</span>
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {uiDateTimeFormat(locale, {
                        dateStyle: "medium",
                        timeZone: "Africa/Cairo",
                      }).format(new Date(selected.occurredAt))}
                    </p>
                    <p className="text-[10px] font-mono text-muted-foreground">
                      {uiDateTimeFormat(locale, {
                        hour: "numeric",
                        minute: "2-digit",
                        timeZone: "UTC",
                      }).format(new Date(selected.occurredAt))}{" "}
                      {t("UTC")}
                    </p>
                  </div>

                  {/* WHO */}
                  <div className="space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                      <User className="size-3 text-[#d4af37]" />
                      <T source="Who Changed" />
                    </span>
                    <p className="font-semibold text-foreground text-sm truncate">
                      {selected.actorName ??
                        t(selected.actorKind === "SYSTEM" ? "System Automation" : "Actor unavailable")}
                    </p>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {selected.actorRole && (
                        <span className="px-1.5 py-0.5 rounded border border-border/80 text-[10px] font-bold bg-muted/50 text-foreground">
                          {localizedCode(selected.actorRole, t)}
                        </span>
                      )}
                      {selected.partnerName && (
                        <span className="text-[11px] text-muted-foreground truncate">
                          {selected.partnerName}
                        </span>
                      )}
                    </div>
                    {selected.actorEmail && (
                      <p className="text-[11px] text-muted-foreground font-mono truncate">
                        {selected.actorEmail}
                      </p>
                    )}
                  </div>

                  {/* WHERE */}
                  <div className="space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                      <Ticket className="size-3 text-[#d4af37]" />
                      <T source="Where (Target)" />
                    </span>
                    {selected.bookingReference ? (
                      <div>
                        <span className="font-mono font-bold text-xs px-2 py-0.5 rounded bg-[#d4af37]/15 text-amber-950 dark:text-[#f3d982] border border-[#d4af37]/40 inline-block mb-0.5">
                          {selected.bookingReference}
                        </span>
                        {selected.productName && (
                          <p className="text-xs font-medium text-foreground truncate">
                            {selected.productName}
                          </p>
                        )}
                      </div>
                    ) : selected.productName ? (
                      <p className="font-semibold text-foreground text-sm truncate">
                        {selected.productName}
                      </p>
                    ) : selected.partnerName ? (
                      <p className="font-semibold text-foreground text-sm truncate">
                        {selected.partnerName}
                      </p>
                    ) : (
                      <p className="font-mono text-xs text-foreground truncate">
                        {t(auditRecordTypes[selected.entityType] ?? selected.entityType)} #
                        {selected.entityId.slice(0, 8)}
                      </p>
                    )}
                    <p className="text-[11px] text-muted-foreground">
                      {t(auditRecordTypes[selected.entityType] ?? selected.entityType)}
                    </p>
                  </div>
                </div>

                {selected.outcome === "REQUESTED" && (
                  <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-950 dark:text-amber-100">
                    <T source="Requested values only. These changes were not applied by this request." />
                  </p>
                )}

                {/* WHAT CHANGED IN MODAL */}
                {auditChanges(selected).length > 0 && (
                  <section className="min-w-0 space-y-2.5">
                    <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                      <GitCompare className="size-4 text-[#d4af37]" />
                      <T source="Recorded Changes & Comparisons" />
                      <span className="text-xs font-normal text-muted-foreground">
                        ({auditChanges(selected).length}{" "}
                        {auditChanges(selected).length === 1 ? t("field") : t("fields")})
                      </span>
                    </h3>
                    <Changes event={selected} limit={Infinity} />
                  </section>
                )}

                {selected.reason && (
                  <section className="rounded-xl border-s-3 border-[#d4af37] bg-muted/20 p-3.5">
                    <h3 className="mb-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      <T source="Reason or note" />
                    </h3>
                    <p
                      className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground"
                      dir="auto"
                    >
                      {selected.reason}
                    </p>
                  </section>
                )}

                {!selected.detailsAvailable && (
                  <p className="text-sm text-muted-foreground">
                    <T source="Before and after values were not recorded for this event." />
                  </p>
                )}

                {selected.context && (
                  <details className="min-w-0 rounded-xl border border-border/80 bg-card p-3.5">
                    <summary className="cursor-pointer rounded-md text-xs font-bold uppercase tracking-wider text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
                      <T source="Additional recorded context" />
                    </summary>
                    <dl className="mt-3 space-y-3">
                      {Object.entries(selected.context).map(([key, value]) => (
                        <div key={key}>
                          <dt className="text-xs font-semibold text-muted-foreground">
                            {fieldLabel(key, t)}
                          </dt>
                          <dd
                            className="mt-1 whitespace-pre-wrap break-words text-sm text-foreground [overflow-wrap:anywhere]"
                            dir="auto"
                          >
                            {formatValue(key, value, selected, locale, t)}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </details>
                )}

                <details className="min-w-0 rounded-xl border border-border/80 bg-card p-3.5">
                  <summary className="cursor-pointer rounded-md text-xs font-bold uppercase tracking-wider text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
                    <T source="Technical references" />
                  </summary>
                  <dl className="mt-3 grid gap-2.5 sm:grid-cols-2 text-xs">
                    {[
                      ["Event ID", selected.id],
                      ["Source", selected.source],
                      ["Action", selected.action],
                      ["Record type", selected.entityType],
                      ["Entity ID", selected.entityId],
                      ["Request ID", selected.requestId],
                    ].map(
                      ([label, value]) =>
                        value && (
                          <div
                            key={label}
                            className="rounded-lg bg-muted/30 p-2.5 border border-border/50"
                          >
                            <dt className="text-[10px] uppercase font-bold text-muted-foreground">
                              {t(label!)}
                            </dt>
                            <dd className="mt-0.5 break-all font-mono text-foreground" dir="ltr">
                              {value}
                            </dd>
                          </div>
                        )
                    )}
                  </dl>
                  <Button
                    className="mt-3 cursor-pointer"
                    size="sm"
                    variant="outline"
                    aria-label={t("Copy event ID")}
                    onClick={() => void copy(selected.id)}
                  >
                    <Copy className="size-3.5" aria-hidden="true" />
                    <T source="Copy event ID" />
                  </Button>
                  <p role="status" className="mt-2 text-xs">
                    {copyMessage && (
                      <T
                        source={
                          copyMessage === "copied"
                            ? "Copied"
                            : "Copy failed. Select and copy the reference manually."
                        }
                      />
                    )}
                  </p>
                </details>
              </DialogBody>

              <DialogFooter>
                {selected.bookingId && (
                  <>
                    <Button
                      variant="outline"
                      className="cursor-pointer"
                      onClick={() =>
                        apply({
                          ...filter,
                          bookingId: selected.bookingId!,
                          actor: "",
                          category: "",
                          entityType: "",
                          action: "",
                          outcome: "",
                        })
                      }
                    >
                      <T source="View this booking’s history" />
                    </Button>
                    <Button asChild className="cursor-pointer">
                      <Link href={"/bookings?bookingId=" + selected.bookingId}>
                        <T source="View booking" />
                      </Link>
                    </Button>
                  </>
                )}
                {selected.entityType === "STATEMENT" && (
                  <Button asChild className="cursor-pointer">
                    <Link href={"/statements?statementId=" + selected.entityId}>
                      <T source="View statement" />
                    </Link>
                  </Button>
                )}
                {selected.entityType === "DISPUTE" && (
                  <Button asChild className="cursor-pointer">
                    <Link href={"/disputes?disputeId=" + selected.entityId}>
                      <T source="View dispute" />
                    </Link>
                  </Button>
                )}
                {selected.entityType === "LANGUAGE" && (
                  <Button asChild className="cursor-pointer">
                    <Link href="/settings?tab=localization">
                      <T source="View language settings" />
                    </Link>
                  </Button>
                )}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </DialogRoot>
    </div>
  );
}
