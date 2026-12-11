"use client";
import { useState } from "react";
import { Clock3, FileText, History, MessageSquareText, PencilLine, ReceiptText, RefreshCw, ShieldCheck } from "lucide-react";
import { PagedHistory } from "./paged-history";
import { T, useLocalization, useT } from "./localization-provider";
import { localizedCode } from "./localized-code";
import { BookingChangeRow } from "./booking-change-row";
import { Button } from "./ui/button";
import { uiDateTimeFormat, languageDisplayName } from "@/lib/locale-format";
import { recordedFieldChanges, travelerField, type RecordedValue, type RecordedValues } from "@/lib/booking-change-display";
import { cn } from "@/lib/utils";

type Event = {
  id: string;
  bookingId: string;
  occurredAt: string;
  summary: string;
  source: string;
  type: string;
  actor: { id: string | null; name: string | null; role: string | null; kind: string };
  before: RecordedValues | null;
  after: RecordedValues | null;
  reason: string | null;
  detailsAvailable: boolean;
  valueLabels?: Record<string, string>;
};

function validateEvent(value: unknown): value is Event {
  if (!value || typeof value !== "object") return false;
  const item = value as Event;
  const scalar = (val: unknown) =>
    val === null ||
    typeof val === "string" ||
    typeof val === "boolean" ||
    (typeof val === "number" && Number.isFinite(val));
  const valuesValid = (values: unknown) =>
    values === null ||
    (values &&
      typeof values === "object" &&
      !Array.isArray(values) &&
      Object.keys(values).length <= 400 &&
      Object.values(values).every(
        (val) =>
          scalar(val) ||
          (Array.isArray(val) && val.length <= 100 && val.every((it) => typeof it === "string")) ||
          (val &&
            typeof val === "object" &&
            !Array.isArray(val) &&
            Object.keys(val).length <= 100 &&
            Object.values(val).every((it) => typeof it === "number" && Number.isFinite(it)))
      ));
  const labelsValid =
    item.valueLabels === undefined ||
    (item.valueLabels &&
      typeof item.valueLabels === "object" &&
      !Array.isArray(item.valueLabels) &&
      Object.keys(item.valueLabels).length <= 1000 &&
      Object.values(item.valueLabels).every((val) => typeof val === "string" && val.length <= 2000));
  return (
    typeof item.id === "string" &&
    typeof item.bookingId === "string" &&
    typeof item.summary === "string" &&
    typeof item.type === "string" &&
    typeof item.source === "string" &&
    typeof item.occurredAt === "string" &&
    Number.isFinite(Date.parse(item.occurredAt)) &&
    Boolean(item.actor) &&
    ["USER", "SYSTEM", "UNKNOWN"].includes(item.actor.kind) &&
    [item.actor.id, item.actor.name, item.actor.role, item.reason].every(
      (field) => field === null || typeof field === "string"
    ) &&
    Boolean(valuesValid(item.before)) &&
    Boolean(valuesValid(item.after)) &&
    Boolean(labelsValid) &&
    typeof item.detailsAvailable === "boolean"
  );
}



const fieldLabels: Record<string, string> = {
  approvalStatus: "Approval status",
  readinessStatus: "Readiness",
  completionStatus: "Tour status",
  status: "Status",
  adultCount: "Adults",
  childCount: "Children",
  infantCount: "Infants",
  serviceDate: "Service date",
  departureLocalTime: "Tour Time Slot",
  serviceStartsAt: "Tour starts",
  serviceEndsAt: "Tour ends",
  serviceTimeZone: "Tour timezone",
  productId: "Tour",
  roomNumber: "Room number",
  pickupHotelName: "Hotel name",
  guestLanguageCode: "Guide language",
  leadGuestName: "Lead traveler",
  leadGuestPhone: "WhatsApp number",
  leadGuestEmail: "Email address",
  requestedCapacityUnits: "Capacity units",
  promotionCode: "Promotion code",
  partnerReference: "Partner reference",
  customerCollectionMode: "Customer collected by",
  expectedFpCollectionAmount: "Expected FP Collection",
  customerCurrencyCode: "Collection currency",
  settlementAmount: "Partner price",
  settlementCurrencyCode: "Settlement currency",
  amount: "Amount",
  currencyCode: "Currency",
  reviewStatus: "Document status",
  documentType: "Document type",
  documentTitle: "Document",
  passengerOrdinal: "Traveler",
  requirementKey: "Requirement",
  selectedOptionChoiceIds: "Selected extra services",
  consumedOptionChoiceIds: "Consumed extra services",
  selectedOptionQuantities: "Extra-service quantities",
  selectedOptionPassengerQuantities: "Extra-service participants",
  pickupLocalTime: "Pickup time",
  pickupPartnerNote: "Partner pickup note",
  pickupInternalNote: "Internal pickup note",
  notes: "Booking notes",
  tagIds: "Booking tags",
  customTags: "Custom tags",
  affectedAdultCount: "Affected adults",
  affectedChildCount: "Affected children",
  affectedInfantCount: "Affected infants",
  priceAdjustmentKind: "Price adjustment",
  priceAdjustmentValue: "Adjustment value",
};

const INTERNAL_TECHNICAL_KEYS = new Set([
  "bookingVersion",
  "reviewVersion",
  "appliedAmendmentId",
  "amendmentId",
  "storageKey",
  "readinessStatus",
  "documentType",
  "status",
  "reviewStatus",
  "completionStatus",
]);

function formatSummary(summary: string, t: (s: string) => string): string {
  if (!summary) return t("Activity recorded");
  if (/^[A-Z0-9_]+$/.test(summary)) {
    const formatted = summary
      .toLowerCase()
      .split("_")
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ");
    return t(formatted);
  }
  return t(summary);
}

const INTERNAL_STATUS_EVENTS = new Set([
  "BOOKING_UNDER_REVIEW",
  "AMENDMENT_REVIEW_STARTED",
  "BOOKING_READINESS_UPDATED",
  "BOOKING_MISSING_REQUIREMENTS_WARNED",
  "CAPACITY_HELD",
  "CAPACITY_RELEASED",
  "CAPACITY_CONFIRMED",
]);

const sources: Record<string, string> = {
  BOOKING: "Booking",
  LIFECYCLE: "Booking status",
  AMENDMENT_REQUEST: "Requested change",
  AMENDMENT_DECISION: "Amendment decision",
  AMENDMENT_REVIEW: "Amendment review",
  CORRECTION: "Booking update",
  CAPACITY: "Capacity",
  DOCUMENT: "Document",
  WAIVER: "Requirement waiver",
  OPERATIONAL: "Operations",
  EXCEPTION_REQUEST: "Cancellation",
  EXCEPTION_DECISION: "Cancellation",
  COMMERCIAL_SNAPSHOT: "Commercial terms",
  COMMERCIAL_REVISION: "Commercial terms",
  PICKUP: "Pickup",
  LEDGER: "Finance",
  COLLECTION: "Finance",
  PARTNER_TRANSFER: "Finance",
};

export function BookingActivityPanel({
  base,
  bookingId,
  title,
  hideHeader = false,
}: Readonly<{
  base: string;
  bookingId: string;
  title?: React.ReactNode;
  hideHeader?: boolean;
}>) {
  const t = useT(),
    { locale } = useLocalization();
  const [refresh, setRefresh] = useState(0);

  const fieldLabel = (key: string) => {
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
      : t(fieldLabels[key] ?? "Booking detail");
  };

  const format = (
    key: string,
    value: RecordedValue | undefined,
    event: Event,
    values: RecordedValues | null
  ): string => {
    if (value === undefined) return t("Not recorded");
    if (value === null || value === "") return t("Not provided");
    if (key === "productId") return event.valueLabels?.[String(value)] ?? t("Tour unavailable");
    if (Array.isArray(value))
      return (
        value
          .map((item) =>
            event.valueLabels?.[item] ??
            (key === "tagIds"
              ? t("Booking tag")
              : key === "customTags"
              ? item
              : t("Extra service unavailable"))
          )
          .join(", ") || t("None")
      );
    if (key === "selectedOptionPassengerQuantities" && typeof value === "object")
      return Object.entries(value).map(([id, counts]) => {
        if (!counts || typeof counts !== "object") return "";
        const q = counts as { adultCount: number; childCount: number; infantCount: number };
        return `${event.valueLabels?.[id] ?? t("Extra service unavailable")}: ${q.adultCount} ${t("Adults")} · ${q.childCount} ${t("Children")} · ${q.infantCount} ${t("Infants")}`;
      }).filter(Boolean).join("\n") || t("None");
    if (typeof value === "object")
      return (
        Object.entries(value)
          .filter(([, quantity]) => typeof quantity === "number" && quantity > 0)
          .map(([id, quantity]) =>
            t("{quantity} × {service}", {
              quantity: Number(quantity),
              service: event.valueLabels?.[id] ?? t("Extra service unavailable"),
            })
          )
          .join("\n") || t("None")
      );
    if (key === "serviceDate" && typeof value === "string" && Number.isFinite(Date.parse(value)))
      return uiDateTimeFormat(locale, {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(value));
    if (
      ["serviceStartsAt", "serviceEndsAt"].includes(key) &&
      typeof value === "string" &&
      Number.isFinite(Date.parse(value))
    )
      return uiDateTimeFormat(locale, {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
        hourCycle: "h23",
        ...(typeof values?.["serviceTimeZone"] === "string" ? { timeZone: values["serviceTimeZone"] } : {}),
      }).format(new Date(value));
    if (
      ["departureLocalTime", "pickupLocalTime"].includes(key) &&
      typeof value === "string" &&
      /^\d{2}:\d{2}$/.test(value)
    )
      return uiDateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hour12: false, hourCycle: "h23", timeZone: "UTC" }).format(
        new Date(`2023-01-01T${value}:00Z`)
      );
    if (key === "guestLanguageCode") return languageDisplayName(String(value), locale, String(value));
    if (key === "passengerOrdinal") return t("Traveler {number}", { number: Number(value) + 1 });
    if (key === "requirementKey")
      return t(value === "room-number" ? "Room number" : value === "hotel-name" ? "Hotel name" : "Document requirement");
    if (["amount", "settlementAmount", "expectedFpCollectionAmount"].includes(key)) {
      const currency =
        values?.[
          key === "settlementAmount"
            ? "settlementCurrencyCode"
            : key === "expectedFpCollectionAmount"
            ? "customerCurrencyCode"
            : "currencyCode"
        ];
      return String(value) + (typeof currency === "string" ? " " + currency : "");
    }
    if (key === "priceAdjustmentKind")
      return t(
        value === "PERCENT_DISCOUNT"
          ? "Percentage discount"
          : value === "FIXED_DISCOUNT"
          ? "Fixed discount"
          : value === "FIXED_SURCHARGE"
          ? "Surcharge"
          : "Price override"
      );
    if (
      ["approvalStatus", "readinessStatus", "completionStatus", "status", "reviewStatus", "customerCollectionMode"].includes(
        key
      )
    )
      return localizedCode(String(value), t);
    return typeof value === "boolean" ? t(value ? "Yes" : "No") : String(value);
  };

  return (
    <section data-booking-activity className="min-w-0 space-y-3.5" aria-label={t("Booking activity")}>
      {!hideHeader ? (
        <div className="flex flex-wrap items-center justify-between gap-3 pb-2.5 border-b border-border/50">
          <div className="space-y-0.5">
            <h3 className="flex items-center gap-2 font-bold text-sm tracking-tight text-foreground">
              <History className="size-4 text-primary" aria-hidden="true" />
              {title ?? <T source="Booking activity" />}
            </h3>
            <p className="text-xs text-muted-foreground">
              <T source="Every recorded change and decision, newest first." />
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            type="button"
            onClick={() => setRefresh((value) => value + 1)}
            className="h-8 px-2.5 text-xs font-semibold gap-1.5 rounded-lg shadow-2xs hover:bg-muted/60 cursor-pointer"
          >
            <RefreshCw className="size-3 text-muted-foreground" aria-hidden="true" />
            <T source="Refresh history" />
          </Button>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2 pb-1.5 text-xs text-muted-foreground">
          <p><T source="Every recorded change and decision, newest first." /></p>
          <Button
            variant="ghost"
            size="sm"
            type="button"
            onClick={() => setRefresh((v) => v + 1)}
            className="size-7 p-0 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/60 shrink-0 cursor-pointer"
            title={t("Refresh history")}
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
          </Button>
        </div>
      )}

      <PagedHistory<Event>
        key={`${bookingId}/${refresh}`}
        endpoint={`${base}/${bookingId}/activity?category=ALL`}
        validateRow={validateEvent}
        emptyMessage={t("No activity recorded.")}
        groupLabel={(event) =>
          uiDateTimeFormat(locale, {
            weekday: "long",
            day: "numeric",
            month: "short",
            year: "numeric",
          }).format(new Date(event.occurredAt))
        }
        renderItem={(event) => {
          const rawChanges = recordedFieldChanges(event.before, event.after);
          const proposed = event.source === "AMENDMENT_REQUEST";

          const isAdminActor = ["PLATFORM_ADMIN", "PLATFORM_STAFF"].includes(event.actor.role ?? "");
          const isPartnerActor =
            ["PARTNER_ADMIN", "PARTNER_STAFF"].includes(event.actor.role ?? "") ||
            event.actor.role === "PARTNER_OPERATOR" ||
            (!isAdminActor && (event.actor.kind === "USER" || Boolean(event.actor.role?.includes("PARTNER"))));

          const hasReason = Boolean(event.reason && event.reason.trim().length > 0);

          // Skip routine internal background telemetry pings completely (readiness recalculations, capacity reservation pings)
          if (INTERNAL_STATUS_EVENTS.has(event.type) && !hasReason) {
            return null;
          }

          // Filter out internal technical keys, raw codes, and empty/unprovided non-changes
          const meaningfulChanges = rawChanges.filter((change) => {
            if (INTERNAL_TECHNICAL_KEYS.has(change.key)) return false;

            // On recorded values (no before state), ignore null/undefined/empty values
            // e.g. traveler ordinal null on per-booking documents should NOT show "Traveler: Not provided"
            if (!change.hasBefore && (change.after === null || change.after === undefined || change.after === "")) {
              return false;
            }

            // Specifically for passengerOrdinal: if null or empty, never show "Traveler: Not provided"
            if (change.key === "passengerOrdinal" && (change.after === null || change.after === undefined || change.after === "")) {
              return false;
            }

            // If both before and after are identical, skip
            if (change.hasBefore && change.before === change.after) {
              return false;
            }

            return true;
          });

          const isModification = ["CORRECTION", "AMENDMENT_REQUEST", "AMENDMENT_DECISION", "AMENDMENT_REVIEW"].includes(
            event.source
          );

          const BadgeIcon = isModification
            ? isAdminActor
              ? ShieldCheck
              : PencilLine
            : ["DOCUMENT", "WAIVER"].includes(event.source)
            ? FileText
            : ["LEDGER", "COLLECTION", "PARTNER_TRANSFER", "COMMERCIAL_REVISION", "COMMERCIAL_SNAPSHOT"].includes(
                event.source
              )
            ? ReceiptText
            : Clock3;

          const badgeKey = isModification
            ? isAdminActor
              ? "Admin booking update"
              : isPartnerActor
              ? "Partner booking update"
              : "Booking update"
            : sources[event.source] ?? "Operations";

          const badgeClass = proposed
            ? "bg-amber-500/10 text-amber-800 dark:text-amber-200 border-amber-500/25"
            : isModification && isPartnerActor
            ? "bg-sky-500/10 text-sky-800 dark:text-sky-200 border-sky-500/25"
            : isModification && isAdminActor
            ? "bg-indigo-500/10 text-indigo-800 dark:text-indigo-200 border-indigo-500/25"
            : ["DOCUMENT", "WAIVER"].includes(event.source)
            ? "bg-blue-500/10 text-blue-800 dark:text-blue-200 border-blue-500/25"
            : ["LEDGER", "COLLECTION", "PARTNER_TRANSFER", "COMMERCIAL_REVISION", "COMMERCIAL_SNAPSHOT"].includes(
                event.source
              )
            ? "bg-violet-500/10 text-violet-800 dark:text-violet-200 border-violet-500/25"
            : "bg-emerald-500/10 text-emerald-800 dark:text-emerald-200 border-emerald-500/25";

          const displayChanges = meaningfulChanges;
          const renderChange = (change: (typeof rawChanges)[number]) => (
            <BookingChangeRow
              key={change.key}
              label={fieldLabel(change.key)}
              hasBefore={change.hasBefore}
              before={format(change.key, change.before, event, event.before)}
              after={format(change.key, change.after, event, event.after)}
              afterLabel={proposed ? "Requested" : change.hasBefore ? "After" : "Recorded"}
            />
          );

          return (
            <article
              className="relative min-w-0 border-s-2 border-border/80 ms-3 ps-4 pb-4 last:pb-1"
              data-activity-id={event.id}
              {...(event.source.startsWith("AMENDMENT") ? { "data-amendment-id": event.id.replace(/^[^:]+:/, "") } : {})}
            >
              <span
                className={cn(
                  "absolute -start-[7px] top-3.5 flex size-3 items-center justify-center rounded-full border-2 border-background ring-2",
                  isAdminActor
                    ? "bg-indigo-600 ring-indigo-500/20"
                    : isPartnerActor
                    ? "bg-sky-600 ring-sky-500/20"
                    : "bg-primary ring-primary/20"
                )}
                aria-hidden="true"
              />
              <div className="min-w-0 rounded-xl border border-border/70 bg-card p-3.5 sm:p-4 shadow-2xs space-y-2.5 hover:border-border transition-colors">
                {/* Event Header */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/40 pb-2">
                  <div className="min-w-0 flex items-center gap-2 flex-wrap">
                    <span
                      className={cn("inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-semibold border", badgeClass)}
                    >
                      <BadgeIcon className="size-3" aria-hidden="true" />
                      {t(badgeKey)}
                    </span>
                    <h4 className="break-words text-xs sm:text-sm font-bold text-foreground tracking-tight">
                      {formatSummary(event.summary, t)}
                    </h4>
                  </div>
                  <time
                    dateTime={event.occurredAt}
                    title={uiDateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(event.occurredAt))}
                    className="text-[11px] tabular-nums text-muted-foreground font-medium shrink-0 flex items-center gap-1"
                  >
                    <Clock3 className="size-3 text-muted-foreground/60" />
                    {new Date(event.occurredAt).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", hour12: false })}
                  </time>
                </div>

                {/* Actor & Role */}
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <div className="flex items-center gap-1.5 font-semibold text-foreground">
                    <div
                      className={cn(
                        "size-5 rounded-full grid place-items-center text-[10px] font-bold",
                        isAdminActor
                          ? "bg-indigo-500/20 text-indigo-700 dark:text-indigo-300"
                          : "bg-primary/15 text-primary"
                      )}
                    >
                      {(event.actor.name ?? "U").charAt(0).toUpperCase()}
                    </div>
                    <span>
                      {event.actor.name ?? t("System")}
                    </span>
                  </div>
                  {event.actor.role && (
                    <span className="rounded-md bg-muted/60 px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground border border-border/50">
                      {localizedCode(event.actor.role, t)}
                    </span>
                  )}
                </div>

                {/* Proposed notice */}
                {proposed && (
                  <div className="rounded-lg bg-amber-500/10 border border-amber-500/20 px-2.5 py-1.5 text-xs text-amber-900 dark:text-amber-200 font-medium">
                    <T source="Requested values only. This event did not change the confirmed booking." />
                  </div>
                )}

                {/* Reason / note */}
                {event.reason && (
                  <div className="rounded-lg border border-border/50 bg-muted/30 p-2.5 text-xs space-y-1">
                    <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      <MessageSquareText className="size-3 text-primary" aria-hidden="true" />
                      <T source={proposed ? "Request reason" : event.source === "AMENDMENT_DECISION" ? "Decision note" : "Reason or note"} />
                    </p>
                    <p
                      className="whitespace-pre-wrap break-words leading-relaxed text-foreground [overflow-wrap:anywhere]"
                      dir="auto"
                    >
                      {event.reason}
                    </p>
                  </div>
                )}

                {/* Changed fields */}
                {displayChanges.length > 0 && (
                  <div className="space-y-1.5 pt-0.5">
                    <dl className="grid min-w-0 gap-1.5">{displayChanges.slice(0, 5).map(renderChange)}</dl>
                    {displayChanges.length > 5 && (
                      <details className="rounded-lg border border-border/60 bg-muted/10 p-2 text-xs">
                        <summary className="cursor-pointer font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring py-0.5">
                          <T source="View {count} more changes" values={{ count: displayChanges.length - 5 }} />
                        </summary>
                        <dl className="mt-2 grid min-w-0 gap-1.5">{displayChanges.slice(5).map(renderChange)}</dl>
                      </details>
                    )}
                  </div>
                )}

                {!event.detailsAvailable && (
                  <p className="text-xs text-muted-foreground italic">
                    <T source="Only the recorded event is available; detailed changes were not stored." />
                  </p>
                )}
              </div>
            </article>
          );
        }}
      />
    </section>
  );
}
