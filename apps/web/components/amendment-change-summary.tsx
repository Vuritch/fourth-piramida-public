"use client";
import { AlertCircle, CalendarDays, ChevronDown, FileText, Languages, ReceiptText, Users } from "lucide-react";
import { T, useLocalization, useT } from "./localization-provider";
import { localizedCode } from "./localized-code";
import { BookingChangeRow } from "./booking-change-row";
import { changedImpactRows, changedPriceLines, travelerField } from "@/lib/booking-change-display";
import { uiDateTimeFormat, languageDisplayName } from "@/lib/locale-format";
import type { AmendmentImpact } from "./amendment-impact-panel";

export function AmendmentImpactPanel({ impact }: Readonly<{ impact: AmendmentImpact }>) {
  const t = useT(), { locale } = useLocalization();
  const labels: Record<string, string> = {
    product: t("Tour"),
    adults: t("Adults"),
    children: t("Children"),
    infants: t("Infants"),
    date: t("Service date"),
    departure: t("Tour Time Slot"),
    start: t("Tour starts"),
    end: t("Tour ends"),
    timezone: t("Tour timezone"),
    duration: t("Tour duration"),
    capacityUnits: t("Capacity used by this booking"),
    targetCapacity: t("Seats remaining after this change"),
    dailyCapacity: t("Daily remaining capacity"),
    currentSlot: t("Tour and Tour Time Slot"),
    capacityMode: t("Capacity type"),
    scheduleState: t("Tour Time Slot availability"),
    currentSlotCapacity: t("Seats remaining at the original tour time slot"),
    language: t("Guide language"),
    scheduledLanguages: t("Available guide languages"),
    addonTotal: t("Extra-service total"),
    consumedExtras: t("Consumed extra services"),
    options: t("Selected extra services"),
    b2bUsd: t("Total Partner price (USD)"),
    settlement: t("Total Partner price in settlement currency"),
    fx: t("Commercial exchange rate"),
    cancellationPolicy: t("Cancellation policy"),
    collector: t("Customer collected by"),
    expectedCollection: t("Expected FP Collection"),
    requiredDocs: t("Required documents"),
    uploadedDocs: t("Uploaded required documents"),
    waivedDocs: t("Waived required documents"),
    outstandingDocs: t("Documents still needed"),
    pickupHotelName: t("Pickup hotel"),
    roomNumber: t("Room number"),
    leadGuestName: t("Lead traveler"),
    leadGuestPhone: t("WhatsApp number"),
    partnerReference: t("Partner reference"),
    notes: t("Booking notes"),
    tagIds: t("Booking tags"),
    customTags: t("Custom tags"),
  };

  const rawRows = changedImpactRows(impact.rows);
  const hasAddonSpecifics = rawRows.some((r) => r.key.startsWith("addon:"));
  const isUsdSettlement =
    impact.before.price.settlementCurrencyCode === "USD" &&
    impact.after.price.settlementCurrencyCode === "USD";
  const hasDateOrTime = rawRows.some((r) => r.key === "date" || r.key === "departure");

  // Suppress duplicate and internal operational clutter so the admin sees only clear, actionable changes
  const rows = rawRows.filter((row) => {
    // 1. Suppress duplicate permutations of date & time when individual date/departure are present
    if (hasDateOrTime && (row.key === "start" || row.key === "end" || row.key === "currentSlot")) {
      return false;
    }
    // 2. Suppress generic addon totals when specific itemized addon rows are present
    if (hasAddonSpecifics && (row.key === "options" || row.key === "addonTotal")) {
      return false;
    }
    // 3. Suppress duplicate settlement currency row when settlement is USD (b2bUsd already displays USD)
    if (isUsdSettlement && row.key === "settlement") {
      return false;
    }
    // 4. Suppress internal catalog metadata, inventory mechanics, and generic policy strings that confuse review
    if (
      [
        "scheduledLanguages",
        "scheduleState",
        "capacityUnits",
        "targetCapacity",
        "dailyCapacity",
        "currentSlotCapacity",
        "capacityMode",
        "cancellationPolicy",
        "duration",
        "timezone",
        "requiredDocs",
        "uploadedDocs",
        "waivedDocs",
      ].includes(row.key)
    ) {
      return false;
    }

    return true;
  });

  const traveler = travelerField;
  const label = (key: string) => {
    const match = traveler(key);
    return match
      ? t(match.field === "name" ? "{traveler} · Name" : "{traveler} · Age", {
          traveler: t(
            match.kind === "adult"
              ? "Adult {number}"
              : match.kind === "child"
              ? "Child {number}"
              : match.kind === "infant"
              ? "Infant {number}"
              : "Traveler {number}",
            { number: match.number }
          ),
        })
      : key.startsWith("addon:")
      ? impact.extraServiceLabels?.[key.slice(6)] ?? t("Extra service")
      : labels[key] ?? t("Booking detail");
  };

  const clock = (value: string) =>
    /^\d{2}:\d{2}$/.test(value)
      ? uiDateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hour12: false, hourCycle: "h23", timeZone: "UTC" }).format(
          new Date(`2023-01-01T${value}:00Z`)
        )
      : value;

  const format = (key: string, value: string, side: "before" | "after"): string => {
    if (["Not applicable", "None", "Not selected", "Unlimited", "Unavailable"].includes(value))
      return t(value);
    if (key === "date")
      return uiDateTimeFormat(locale, {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(value + "T00:00:00Z"));
    if (key === "departure") return clock(value);
    if (key === "start" || key === "end") {
      const timeZone = impact.rows.find((row) => row.key === "timezone")?.[side] ?? "UTC";
      return uiDateTimeFormat(locale, {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
        hourCycle: "h23",
        timeZone,
      }).format(new Date(value));
    }
    if (key === "duration") return t("{count} min", { count: value });
    if (key === "language") {
      const [code, state] = value.split(": ");
      return `${languageDisplayName(code!, locale, code!)} · ${t(state ?? "Available")}`;
    }
    if (key === "scheduledLanguages")
      return value
        .split(", ")
        .map((code) => languageDisplayName(code, locale, code))
        .join(", ");
    if (key === "cancellationPolicy")
      return side === "before" ? t("Current cancellation terms") : t("Updated cancellation terms");
    if (key === "fx") return t("{rate} per USD", { rate: value.split(" (")[0]! });
    if (key === "currentSlot")
      return value
        .split(" · ")
        .map((part) => (/^\d{4}-\d{2}-\d{2}$/.test(part) ? format("date", part, side) : clock(part)))
        .join(" · ");
    return ["collector", "capacityMode", "scheduleState"].includes(key)
      ? localizedCode(value, t)
      : value;
  };

  const groups = [
    {
      title: t("Tour & Schedule"),
      icon: CalendarDays,
      match: (key: string) =>
        ["product", "date", "departure", "language", "pickupHotelName", "roomNumber"].includes(key),
    },
    {
      title: t("Travelers & Contact"),
      icon: Users,
      match: (key: string) =>
        [
          "adults",
          "children",
          "infants",
          "leadGuestName",
          "leadGuestPhone",
          "partnerReference",
          "notes",
          "tagIds",
          "customTags",
        ].includes(key) || Boolean(traveler(key)),
    },
    {
      title: t("Extra Services"),
      icon: ReceiptText,
      match: (key: string) =>
        key.startsWith("addon:") || ["options", "addonTotal", "consumedExtras"].includes(key),
    },
    {
      title: t("Price Impact"),
      icon: ReceiptText,
      match: (key: string) =>
        ["b2bUsd", "settlement", "fx", "collector", "expectedCollection"].includes(key),
    },
    {
      title: t("Availability & Documents"),
      icon: Languages,
      match: (key: string) => ["outstandingDocs"].includes(key),
    },
  ];

  const allGroups = [
    ...groups,
    { title: t("Other changes"), icon: FileText, match: (key: string) => !groups.some((group) => group.match(key)) },
  ];

  const extraLabels = new Set(Object.values(impact.extraServiceLabels ?? {}));
  const priceLines = changedPriceLines(impact.before.price.lines, impact.after.price.lines).filter(
    (line) => !extraLabels.has(line.label)
  );
  const oldSlots = new Map(impact.before.requirements.slots.map((slot) => [slot.key, slot]));
  const newSlots = new Map(impact.after.requirements.slots.map((slot) => [slot.key, slot]));
  const documentChanges = [...new Set([...oldSlots.keys(), ...newSlots.keys()])].flatMap((key) => {
    const before = oldSlots.get(key),
      after = newSlots.get(key);
    return JSON.stringify(before) === JSON.stringify(after) ? [] : [{ key, before, after }];
  });
  const docStatus = (value: string | undefined) =>
    t(
      value === "UPLOADED"
        ? "Uploaded"
        : value === "WAIVED"
        ? "Waived"
        : value === "OUTSTANDING"
        ? "Document needed"
        : "Not required"
    );


  return (
    <section aria-label={t("Changes and impact")} data-testid="amendment-impact" className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
        <div>
          <h4 className="text-sm font-bold text-foreground tracking-tight">
            <T source="Changes and impact" />
          </h4>
          <p className="text-xs text-muted-foreground mt-0.5">
            <T source="Only requested modifications are highlighted below." />
          </p>
        </div>
        <span className="rounded-full border border-[#d4af37]/40 bg-[#d4af37]/10 px-2.5 py-0.5 text-xs font-bold text-[#8a6d1f] dark:text-[#e6c55a]">
          <T source="{count} changed details" values={{ count: rows.length }} />
        </span>
      </div>


      {!rows.length && (
        <p className="rounded-xl border bg-background p-3 text-sm">
          <T source="No changed details in this comparison." />
        </p>
      )}

      {allGroups.map((group) => {
        const changed = rows.filter((row) => group.match(row.key));
        if (!changed.length) return null;
        return (
          <section key={group.title} aria-label={group.title} className="space-y-2.5">
            <h5 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
              <group.icon className="size-3.5 text-[#8a6d1f] dark:text-[#d4af37]" aria-hidden="true" />
              <span>{t(group.title)}</span>
            </h5>
            <dl className="grid min-w-0 gap-2.5 sm:grid-cols-2">
              {changed.map((row) => (
                <BookingChangeRow
                  key={row.key}
                  testId={`impact-${row.key}`}
                  label={label(row.key)}
                  before={format(row.key, row.before, "before")}
                  after={format(row.key, row.after, "after")}
                  delta={
                    /^-?\d+(\.\d+)?$/.test(row.difference) && Number(row.difference) !== 0
                      ? (Number(row.difference) > 0 ? "+" : "") + row.difference
                      : undefined
                  }
                />
              ))}
            </dl>
          </section>
        );
      })}

      {priceLines.length > 0 && (
        <details className="group rounded-xl border border-border/70 bg-card p-3 transition-colors">
          <summary className="cursor-pointer rounded-md text-xs font-semibold text-foreground flex items-center justify-between select-none focus-visible:outline-none focus-visible:underline">
            <span className="flex items-center gap-2">
              <ReceiptText className="size-3.5 text-muted-foreground" />
              <T source="Tour price details that changed" />
            </span>
            <ChevronDown className="size-3.5 text-muted-foreground transition-transform group-open:rotate-180" />
          </summary>
          <dl className="mt-3 grid gap-2 sm:grid-cols-2">
            {priceLines.map((line) => {
              const show = (value: typeof line.before) =>
                value
                  ? t("{quantity} × {unitAmount} USD = {totalAmount} USD", {
                      quantity: value.quantity,
                      unitAmount: value.amountUsd,
                      totalAmount: value.totalUsd,
                    })
                  : t("Not selected");
              return (
                <BookingChangeRow
                  key={line.key}
                  label={localizedCode(line.label, t)}
                  before={show(line.before)}
                  after={show(line.after)}
                />
              );
            })}
          </dl>
        </details>
      )}

      {documentChanges.length > 0 && (
        <details className="group rounded-xl border border-border/70 bg-card p-3 transition-colors">
          <summary className="flex cursor-pointer items-center justify-between rounded-md text-xs font-semibold text-foreground select-none focus-visible:outline-none focus-visible:underline">
            <span className="flex items-center gap-2">
              <FileText className="size-3.5 text-muted-foreground" aria-hidden="true" />
              <T source="Document requirements that changed" />
            </span>
            <ChevronDown className="size-3.5 text-muted-foreground transition-transform group-open:rotate-180" />
          </summary>
          <dl className="mt-3 grid gap-2 sm:grid-cols-2">
            {documentChanges.map((change) => {
              const slot = change.after ?? change.before!;
              return (
                <BookingChangeRow
                  key={change.key}
                  label={
                    slot.title +
                    (slot.passengerOrdinal === null
                      ? ""
                      : " · " + t("Traveler {number}", { number: slot.passengerOrdinal + 1 }))
                  }
                  before={docStatus(change.before?.fulfilledBy)}
                  after={docStatus(change.after?.fulfilledBy)}
                />
              );
            })}
          </dl>
        </details>
      )}

      {impact.blockers.length > 0 && (
        <div className="space-y-2" role="alert">
          {impact.blockers.map((message) => (
            <p
              key={message}
              className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{t(message)}</span>
            </p>
          ))}
        </div>
      )}

      {impact.warnings.map((message) => (
        <p
          key={message}
          className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200"
        >
          {t(message)}
        </p>
      ))}
    </section>
  );
}
