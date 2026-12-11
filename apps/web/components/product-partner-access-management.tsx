"use client";
import { completeSavedCallback } from "@/lib/saved-refresh";


import { useEffect, useMemo, useRef, useState } from "react";
import {
  partnerRuleFingerprint,
  detectRuleConflicts,
  detectDraftConflicts,
  type PartnerDateRule,
  type PartnerDateTarget,
  type BookingDateDay,
  type RuleConflict
} from "@fourth-piramida/access";
import { T, useT, useLocalization } from "@/components/localization-provider";
import { requestErrorMessage, fetchApiResponse as fetch, readApiData } from "@/lib/api-fetch";
import { usePagedLookup } from "@/lib/use-paged-lookup";
import { LookupPages } from "@/components/ui/lookup-pages";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/access-button";
import { PartnerDateCalendar, calendarRange } from "@/components/partner-date-calendar";
import { displayDate } from "@/lib/date-display";
import { useCommittedCallback } from "@/lib/use-committed-callback";
import {
  Plus,
  Pencil,
  Copy,
  Trash2,
  X,
  Search,
  ShieldCheck,
  ShieldAlert,
  Globe,
  Users,
  Building2,
  Calendar,
  CalendarRange,
  Eye,
  Check,
  Info,
  Sparkles,
  ChevronDown,
  Zap,
  Clock,
  SlidersHorizontal,
  RotateCcw,
  CheckCircle2,
  AlertTriangle
} from "lucide-react";

type Props = {
  productId: string;
  initialGroupId?: string | undefined;
  embedded?: boolean | undefined;
  onDirtyChange?: ((dirty: boolean) => void) | undefined;
  onSaved?: (() => void) | undefined;
  onBusyChange?: ((busy: boolean) => void) | undefined;
};

type Partner = {
  id: string;
  legalName: string;
  displayName: string | null;
};

const emptyRule = (): PartnerDateRule => ({
  effect: "ALLOW",
  targets: [],
  scheduleType: "EVERY_DAY",
  weekdays: [],
  dates: [],
  extraDates: [],
  departures: [],
  startDate: null,
  endDate: null
});

const cleanRule = (rule: PartnerDateRule): PartnerDateRule => ({
  effect: rule.effect,
  targets: rule.targets.map(({ target, groupId, partnerCompanyId, name }) => ({
    target,
    groupId: target === "GROUP" ? (groupId || null) : null,
    partnerCompanyId: target === "PARTNER" ? (partnerCompanyId || null) : null,
    ...(name ? { name } : {})
  })),
  scheduleType: rule.scheduleType,
  weekdays: rule.scheduleType === "WEEKLY" ? [...rule.weekdays].sort() : [],
  dates: rule.scheduleType === "SPECIFIC_DATES" ? [...rule.dates].sort() : [],
  extraDates: rule.scheduleType === "WEEKLY" ? [...rule.extraDates].sort() : [],
  departures: rule.departures && rule.departures.length > 0 ? [...rule.departures].sort() : [],
  startDate: rule.startDate || null,
  endDate: rule.endDate || null,
  ...(rule.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rule.id) ? { id: rule.id } : {})
});

const targetKey = (target: PartnerDateTarget) =>
  target.target + (target.groupId ?? target.partnerCompanyId ?? "");

function validRule(rule: PartnerDateRule) {
  return (
    rule.targets.length > 0 &&
    (!rule.startDate || !rule.endDate || rule.startDate <= rule.endDate) &&
    (rule.scheduleType !== "WEEKLY" || rule.weekdays.length > 0) &&
    (rule.scheduleType !== "SPECIFIC_DATES" || rule.dates.length > 0) &&
    [...rule.dates, ...rule.extraDates].every(
      date =>
        (!rule.startDate || date >= rule.startDate) &&
        (!rule.endDate || date <= rule.endDate)
    )
  );
}

function DateSet({
  label,
  value,
  onChange
}: {
  label: string;
  value: string[];
  onChange: (dates: string[]) => void;
}) {
  const t = useT();
  const [date, setDate] = useState("");

  return (
    <div className="space-y-2">
      <span className="text-xs font-semibold text-foreground">{t(label)}</span>
      <div className="flex items-center gap-2">
        <Input
          type="date"
          aria-label={label}
          value={date}
          onChange={event => setDate(event.target.value)}
          className="h-8 text-xs rounded-xl"
        />
        <Button
          permission="tours.edit"
          type="button"
          variant="outline"
          size="sm"
          disabled={!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)}
          onClick={() => {
            onChange([...new Set([...value, date])].sort());
            setDate("");
          }}
          className="h-8 shrink-0 text-xs rounded-xl"
        >
          <Plus className="mr-1 size-3.5" />
          {t("Add date")}
        </Button>
      </div>
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {value.map(day => (
            <button
              key={day}
              type="button"
              onClick={() => onChange(value.filter(item => item !== day))}
              className="inline-flex items-center gap-1 rounded-lg border border-border/70 bg-muted/50 px-2 py-0.5 text-xs text-foreground transition-colors hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive"
              aria-label={t("Remove {date}", {
                date: displayDate(day)
              })}
            >
              <span>{displayDate(day)}</span>
              <X className="size-3" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function ProductPartnerAccessManagement(props: Props) {
  return <AccessPanel key={props.productId} {...props} />;
}

function AccessPanel({
  productId,
  initialGroupId,
  embedded,
  onDirtyChange,
  onSaved,
  onBusyChange
}: Props) {
  const t = useT();
  const { locale } = useLocalization();

  // Core access data
  const [mode, setMode] = useState<"PUBLIC" | "RESTRICTED">("PUBLIC");
  const [rules, setRules] = useState<PartnerDateRule[]>([]);
  const [departureOptions, setDepartureOptions] = useState<string[]>([]);
  const [version, setVersion] = useState("");

  // Loading & status
  const [baseline, setBaseline] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reason, setReason] = useState("");
  const [saved, setSaved] = useState(false);
  const [reload, setReload] = useState(0);

  // Top level quick filter & search
  const [filterType, setFilterType] = useState<"ALL" | "ALLOW" | "DENY">("ALL");
  const [topSearchQuery, setTopSearchQuery] = useState("");

  // Rule Builder (Progressive Disclosure)
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [draft, setDraft] = useState<PartnerDateRule>(emptyRule);
  const [audienceType, setAudienceType] = useState<"PUBLIC" | "GROUP" | "PARTNER">("PUBLIC");
  const [builderAudienceQuery, setBuilderAudienceQuery] = useState("");
  const [hasDepartureFilter, setHasDepartureFilter] = useState(false);
  const [customDeparture, setCustomDeparture] = useState("");
  const [hasDateLimits, setHasDateLimits] = useState(false);
  const [blockedDates, setBlockedDates] = useState<string[]>([]);

  // Access Simulator / Preview
  const [simulatorOpen, setSimulatorOpen] = useState(false);
  const [previewPartner, setPreviewPartner] = useState("");
  const [previewQuery, setPreviewQuery] = useState("");
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [previewDays, setPreviewDays] = useState<BookingDateDay[]>([]);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const [inspect, setInspect] = useState("");
  const [inspectedDay, setInspectedDay] = useState<BookingDateDay | null>(null);
  const [previewRetry, setPreviewRetry] = useState(0);

  const editorRef = useRef<HTMLDivElement>(null);

  // Group & Partner Lookups
  const builderGroups = usePagedLookup<{ id: string; name: string }>(
    "/api/platform/partner-groups",
    builderAudienceQuery,
    initialGroupId ?? "",
    editorOpen && audienceType === "GROUP"
  );

  const builderPartners = usePagedLookup<Partner>(
    "/api/platform/partners/lookup",
    builderAudienceQuery,
    "",
    editorOpen && audienceType === "PARTNER"
  );

  // Top quick search lookups
  const topGroups = usePagedLookup<{ id: string; name: string }>(
    "/api/platform/partner-groups",
    topSearchQuery,
    "",
    topSearchQuery.trim().length > 0
  );

  const topPartners = usePagedLookup<Partner>(
    "/api/platform/partners/lookup",
    topSearchQuery,
    "",
    topSearchQuery.trim().length > 0
  );

  // Simulator Lookups
  const previewPartners = usePagedLookup<Partner>(
    "/api/platform/partners/lookup",
    previewQuery,
    previewPartner,
    simulatorOpen
  );

  const signature = JSON.stringify({
    mode,
    rules: rules.map(cleanRule)
  });

  const reportDirty = useCommittedCallback((dirty: boolean) => onDirtyChange?.(dirty));
  const reportBusy = useCommittedCallback((value: boolean) => onBusyChange?.(value));

  useEffect(() => {
    reportDirty(loaded && (signature !== baseline || editorOpen || !!reason));
  }, [signature, baseline, loaded, editorOpen, reason, reportDirty]);

  useEffect(() => {
    reportBusy(busy);
    return () => reportBusy(false);
  }, [busy, reportBusy]);

  // Load access configuration
  useEffect(() => {
    const controller = new AbortController();
    setLoaded(false);
    setError("");
    void fetch(`/api/platform/catalog/products/${productId}/access`, {
      signal: controller.signal,
      cache: "no-store"
    })
      .then(response =>
        readApiData<{
          mode: string;
          version: string;
          rules: PartnerDateRule[];
          departureOptions?: string[];
        }>(response)
      )
      .then(data => {
        if (controller.signal.aborted) return;
        if (
          !data ||
          !["PUBLIC", "RESTRICTED"].includes(data.mode) ||
          !Array.isArray(data.rules) ||
          !data.rules.every(validRule) ||
          typeof data.version !== "string"
        ) {
          throw new Error("The service returned invalid access rules. Retry before continuing.");
        }
        setMode(data.mode as "PUBLIC" | "RESTRICTED");
        setRules(data.rules);
        setDepartureOptions(data.departureOptions ?? []);
        setVersion(data.version);
        setBaseline(
          JSON.stringify({
            mode: data.mode,
            rules: data.rules.map(cleanRule)
          })
        );
        setLoaded(true);
        setEditorOpen(!!initialGroupId);
        setDraft(emptyRule());
        setEditingIndex(null);
        setBlockedDates([]);
        setCustomDeparture("");
        setHasDepartureFilter(false);
        setHasDateLimits(false);
        setReason("");
      })
      .catch(cause => {
        if (!controller.signal.aborted) {
          setError(
            requestErrorMessage(cause, "Tour access could not be loaded.")
          );
        }
      });
    return () => controller.abort();
  }, [productId, reload, initialGroupId]);

  // If initialGroupId is supplied, auto-configure group rule
  useEffect(() => {
    if (!initialGroupId || !loaded || !editorOpen) return;
    const group = builderGroups.items.find(item => item.id === initialGroupId);
    if (group) {
      setAudienceType("GROUP");
      setDraft(current =>
        current.targets.length
          ? current
          : {
              ...current,
              targets: [
                {
                  target: "GROUP",
                  groupId: group.id,
                  partnerCompanyId: null,
                  name: group.name
                }
              ]
            }
      );
    }
  }, [builderGroups.items, initialGroupId, loaded, editorOpen]);

  const weekdays = useMemo(
    () =>
      Array.from({ length: 7 }, (_, index) =>
        new Date(Date.UTC(2026, 9, 4 + index)).toLocaleDateString(
          locale === "und" ? "en" : locale,
          {
            weekday: "long",
            timeZone: "UTC"
          }
        )
      ),
    [locale]
  );

  const weekdayShort = useMemo(
    () =>
      Array.from({ length: 7 }, (_, index) =>
        new Date(Date.UTC(2026, 9, 4 + index)).toLocaleDateString(
          locale === "und" ? "en" : locale,
          {
            weekday: "short",
            timeZone: "UTC"
          }
        )
      ),
    [locale]
  );

  // Calculate assigned weekdays (days covered by any ALLOW rule)
  const assignedWeekdays = useMemo(() => {
    const set = new Set<number>();
    for (const rule of rules) {
      if (rule.effect === "ALLOW") {
        if (rule.scheduleType === "EVERY_DAY") {
          for (let i = 0; i < 7; i++) set.add(i);
        } else if (rule.scheduleType === "WEEKLY") {
          for (const day of rule.weekdays) set.add(day);
        }
      }
    }
    return set;
  }, [rules]);

  const unassignedWeekdays = useMemo(() => {
    return [0, 1, 2, 3, 4, 5, 6].filter(day => !assignedWeekdays.has(day));
  }, [assignedWeekdays]);

  const summary = (rule: PartnerDateRule) =>
    [
      rule.scheduleType === "EVERY_DAY"
        ? t("Every day")
        : rule.scheduleType === "WEEKLY"
          ? t("Every {days}", {
              days: [...rule.weekdays].sort().map(day => weekdayShort[day]).join(", ")
            })
          : rule.dates.map(date => displayDate(date)).join(", "),
      rule.departures && rule.departures.length > 0
        ? t("Tour Time Slots: {times}", { times: [...rule.departures].sort().join(", ") })
        : t("All tour time slots"),
      rule.extraDates.length
        ? t("{count} extra dates", {
            count: rule.extraDates.length
          })
        : "",
      rule.startDate
        ? t("From {date}", {
            date: displayDate(rule.startDate)
          })
        : "",
      rule.endDate
        ? t("Until {date}", {
            date: displayDate(rule.endDate)
          })
        : ""
    ]
      .filter(Boolean)
      .join(" · ");

  function proposedRules() {
    if (!editorOpen) return rules;
    if (
      !validRule(draft) ||
      blockedDates.some(
        date =>
          (draft.startDate && date < draft.startDate) ||
          (draft.endDate && date > draft.endDate)
      )
    ) {
      return null;
    }
    const next = rules.filter((_, index) => index !== editingIndex);
    next.splice(editingIndex ?? next.length, 0, {
      ...draft
    });
    if (blockedDates.length) {
      next.push({
        ...emptyRule(),
        effect: "DENY",
        targets: [...draft.targets],
        scheduleType: "SPECIFIC_DATES",
        dates: [...blockedDates]
      });
    }
    return next;
  }

  const previewRules = proposedRules() ?? rules;
  const previewBody = JSON.stringify({
    access: {
      mode,
      rules: previewRules.map(cleanRule)
    },
    partnerCompanyId: previewPartner,
    ...calendarRange(month)
  });

  // Preview simulator query
  useEffect(() => {
    const controller = new AbortController();
    setPreviewDays([]);
    setInspect("");
    setInspectedDay(null);
    setPreviewError("");
    if (!previewPartner || !loaded || !simulatorOpen) {
      setPreviewLoading(false);
      return;
    }
    setPreviewLoading(true);
    const timer = setTimeout(() => {
      void fetch(`/api/platform/catalog/products/${productId}/access/preview`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: previewBody,
        signal: controller.signal
      })
        .then(response =>
          readApiData<{
            days: BookingDateDay[];
          }>(response)
        )
        .then(data => {
          if (!controller.signal.aborted) setPreviewDays(data.days);
        })
        .catch(cause => {
          if (!controller.signal.aborted) {
            setPreviewError(
              requestErrorMessage(cause, "Preview could not be loaded.")
            );
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setPreviewLoading(false);
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [productId, previewPartner, loaded, previewBody, previewRetry, simulatorOpen]);

  function startEdit(rule = emptyRule(), index: number | null = null) {
    const isPublic = rule.targets.some(t => t.target === "PUBLIC");
    const isGroup = rule.targets.some(t => t.target === "GROUP");
    const audType: "PUBLIC" | "GROUP" | "PARTNER" = isPublic ? "PUBLIC" : isGroup ? "GROUP" : "PARTNER";

    setAudienceType(audType);
    setDraft({
      ...rule,
      departures: rule.departures ?? [],
      targets: [...rule.targets]
    });
    setHasDepartureFilter(Boolean(rule.departures && rule.departures.length > 0));
    setHasDateLimits(Boolean(rule.startDate || rule.endDate || (rule.extraDates && rule.extraDates.length > 0)));
    setEditingIndex(index);
    setBlockedDates([]);
    setCustomDeparture("");
    setBuilderAudienceQuery("");
    setEditorOpen(true);
    setSaved(false);
    setError("");

    requestAnimationFrame(() =>
      editorRef.current?.scrollIntoView({
        block: "nearest",
        behavior: "smooth"
      })
    );
  }

  function startEditForTarget(target: PartnerDateTarget) {
    const audType: "PUBLIC" | "GROUP" | "PARTNER" = target.target;
    setAudienceType(audType);
    setDraft({
      ...emptyRule(),
      effect: "ALLOW",
      targets: [target],
      departures: []
    });
    setHasDepartureFilter(false);
    setHasDateLimits(false);
    setEditingIndex(null);
    setBlockedDates([]);
    setCustomDeparture("");
    setBuilderAudienceQuery("");
    setEditorOpen(true);
    setSaved(false);
    setError("");
    setTopSearchQuery("");

    requestAnimationFrame(() =>
      editorRef.current?.scrollIntoView({
        block: "nearest",
        behavior: "smooth"
      })
    );
  }

  function finishRule() {
    const next = proposedRules();
    if (!next) {
      setError(
        t(
          "Select partners and complete the schedule. Check that all dates are within the date limits."
        )
      );
      return false;
    }
    setRules(next);
    setEditorOpen(false);
    setSaved(false);
    setError("");
    return true;
  }

  async function save() {
    const next = proposedRules();
    if (!next) {
      setError(
        t(
          "Select partners and complete the schedule. Check that all dates are within the date limits."
        )
      );
      return false;
    }
    if (!loaded || busy) return false;
    setBusy(true);
    setError("");
    try {
      const data = await readApiData<{
        version: string;
      }>(
        await fetch(`/api/platform/catalog/products/${productId}/access`, {
          method: "PUT",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            mode,
            rules: next.map(cleanRule),
            reason,
            expectedVersion: version
          })
        })
      );
      setRules(next);
      setEditorOpen(false);
      setVersion(data.version);
      setBaseline(
        JSON.stringify({
          mode,
          rules: next.map(cleanRule)
        })
      );
      setReason("");
      setSaved(true);
      await completeSavedCallback(() => onSaved?.());
      return true;
    } catch (cause) {
      setError(requestErrorMessage(cause, "Tour access could not be saved."));
      return false;
    } finally {
      setBusy(false);
    }
  }

  const duplicateCount = rules
    .map(partnerRuleFingerprint)
    .filter((key, index, all) => all.indexOf(key) !== index).length;

  const conflicts = useMemo(() => detectRuleConflicts(rules), [rules]);

  const conflictsByRuleIndex = useMemo(() => {
    const map = new Map<number, RuleConflict[]>();
    for (const c of conflicts) {
      const listA = map.get(c.ruleIndexA) ?? [];
      listA.push(c);
      map.set(c.ruleIndexA, listA);

      const listB = map.get(c.ruleIndexB) ?? [];
      listB.push(c);
      map.set(c.ruleIndexB, listB);
    }
    return map;
  }, [conflicts]);

  const draftConflicts = useMemo(() => {
    if (!editorOpen) return [];
    return detectDraftConflicts(draft, rules, editingIndex);
  }, [editorOpen, draft, rules, editingIndex]);

  const filteredRules = useMemo(() => {
    if (filterType === "ALLOW") return rules.filter(r => r.effect === "ALLOW");
    if (filterType === "DENY") return rules.filter(r => r.effect === "DENY");
    return rules;
  }, [rules, filterType]);

  const allowCount = rules.filter(r => r.effect === "ALLOW").length;
  const denyCount = rules.filter(r => r.effect === "DENY").length;

  const hasCustomRules = useMemo(
    () => rules.some(r => r.targets.some(t => t.target !== "PUBLIC")),
    [rules]
  );

  const hasPublicRule = useMemo(
    () => rules.some(r => r.targets.some(t => t.target === "PUBLIC")),
    [rules]
  );

  const customPartnerNames = useMemo(() => {
    const names = new Set<string>();
    for (const rule of rules) {
      for (const target of rule.targets) {
        if (target.target !== "PUBLIC" && target.name) {
          names.add(target.name);
        }
      }
    }
    return [...names];
  }, [rules]);

  const rulePartners = useMemo(() => {
    const map = new Map<string, string>();
    for (const rule of rules) {
      for (const target of rule.targets) {
        if (target.target === "PARTNER" && target.partnerCompanyId) {
          map.set(target.partnerCompanyId, target.name || t("Partner"));
        }
      }
    }
    return [...map.entries()].map(([id, name]) => ({ id, name }));
  }, [rules, t]);

  const selectedPartnerName = useMemo(() => {
    if (!previewPartner) return "";
    const foundInLookup = previewPartners.items.find(p => p.id === previewPartner);
    if (foundInLookup) return foundInLookup.displayName || foundInLookup.legalName;
    const foundInRules = rulePartners.find(p => p.id === previewPartner);
    if (foundInRules) return foundInRules.name;
    return t("Selected partner");
  }, [previewPartner, previewPartners.items, rulePartners, t]);

  const selectedPartnerHasCustomRule = useMemo(() => {
    if (!previewPartner) return false;
    return rules.some(r =>
      r.effect === "ALLOW" &&
      r.targets.some(t => t.target === "PARTNER" && t.partnerCompanyId === previewPartner)
    );
  }, [previewPartner, rules]);

  const selectedPartnerMatchingRules = useMemo(() => {
    if (!previewPartner) return [];
    if (selectedPartnerHasCustomRule) {
      return rules.filter(r =>
        r.targets.some(t => t.target === "PARTNER" && t.partnerCompanyId === previewPartner)
      );
    }
    return rules.filter(r => r.targets.some(t => t.target === "PUBLIC"));
  }, [previewPartner, selectedPartnerHasCustomRule, rules]);

  const monthBookableCount = useMemo(() => {
    return previewDays.filter(day => day.date.startsWith(month) && day.bookable).length;
  }, [previewDays, month]);

  // Builder audience lookup items
  const builderLookup = audienceType === "GROUP" ? builderGroups : builderPartners;
  const builderOptions =
    audienceType === "GROUP"
      ? builderGroups.items
      : builderPartners.items.map(item => ({
          id: item.id,
          name: item.displayName || item.legalName
        }));

  return (
    <div className="space-y-5 min-w-0 max-w-full overflow-x-hidden" aria-busy={busy}>
      {!loaded && !error && (
        <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground animate-pulse">
          <CalendarRange className="size-4 animate-spin text-primary" />
          <p role="status">{t("Loading partner access…")}</p>
        </div>
      )}

      {loaded && (
        <>
          {/* ========================================================= */}
          {/* CARD 1: WHO MAY BOOK THIS TOUR (TOUR ACCESS POLICY)       */}
          {/* ========================================================= */}
          <fieldset
            disabled={busy}
            className="rounded-2xl border border-border/70 bg-card p-4 sm:p-5 shadow-2xs space-y-3.5 min-w-0 max-w-full"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-3">
              <div>
                <legend className="px-0 text-sm font-bold text-foreground flex items-center gap-2">
                  <Globe className="size-4 text-primary" />
                  <span>{t("Who may book this tour?")}</span>
                </legend>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {t("Determine whether all partners or only specified groups can book this experience.")}
                </p>
              </div>
              <span
                className={
                  "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold " +
                  (mode === "PUBLIC"
                    ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20"
                    : "bg-primary/10 text-primary border border-primary/20")
                }
              >
                {mode === "PUBLIC" ? t("Open booking") : t("Restricted booking")}
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 min-w-0">
              {/* Option 1: PUBLIC */}
              <label
                className={
                  "relative flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-all min-w-0 " +
                  (mode === "PUBLIC"
                    ? "border-primary bg-primary/[0.04] ring-1 ring-primary/30 shadow-2xs"
                    : "border-border/70 bg-background hover:bg-muted/40 hover:border-border")
                }
              >
                <div
                  className={
                    "mt-0.5 rounded-lg p-2 shrink-0 " +
                    (mode === "PUBLIC"
                      ? "bg-primary/15 text-primary"
                      : "bg-muted text-muted-foreground")
                  }
                >
                  <Globe className="size-4 shrink-0" />
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="partner-access-mode"
                      value="PUBLIC"
                      checked={mode === "PUBLIC"}
                      onChange={() => {
                        setMode("PUBLIC");
                        setSaved(false);
                      }}
                      className="size-4 text-primary focus:ring-primary/30"
                    />
                    <span className="text-xs sm:text-sm font-bold text-foreground">
                      {t("All partners")}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {t(
                      "All eligible partners can book available dates. Allow rules do not limit this access; block rules still apply."
                    )}
                  </p>
                </div>
              </label>

              {/* Option 2: RESTRICTED */}
              <label
                className={
                  "relative flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-all min-w-0 " +
                  (mode === "RESTRICTED"
                    ? "border-primary bg-primary/[0.04] ring-1 ring-primary/30 shadow-2xs"
                    : "border-border/70 bg-background hover:bg-muted/40 hover:border-border")
                }
              >
                <div
                  className={
                    "mt-0.5 rounded-lg p-2 shrink-0 " +
                    (mode === "RESTRICTED"
                      ? "bg-primary/15 text-primary"
                      : "bg-muted text-muted-foreground")
                  }
                >
                  <Users className="size-4 shrink-0" />
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="partner-access-mode"
                      value="RESTRICTED"
                      checked={mode === "RESTRICTED"}
                      onChange={() => {
                        setMode("RESTRICTED");
                        setSaved(false);
                      }}
                      className="size-4 text-primary focus:ring-primary/30"
                    />
                    <span className="text-xs sm:text-sm font-bold text-foreground">
                      {t("Only selected groups and partners")}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {t(
                      "Partners can book only dates covered by their allow rules. Matching block rules always take priority."
                    )}
                  </p>
                </div>
              </label>
            </div>

            {/* Quiet reassurance message in PUBLIC mode */}
            {mode === "PUBLIC" && (
              <div className="flex items-center gap-2 rounded-xl bg-muted/40 border border-border/50 px-3.5 py-2.5 text-xs text-muted-foreground">
                <Info className="size-4 text-primary shrink-0" />
                <span>
                  {t(
                    "Open booking active: Any verified B2B partner can book this tour. You only need to add rules if you want to block certain dates."
                  )}
                </span>
              </div>
            )}
          </fieldset>

          {/* ========================================================= */}
          {/* CARD 2: RULES MANAGEMENT & SEARCH BAR                    */}
          {/* ========================================================= */}
          <div className="rounded-2xl border border-border/70 bg-card p-4 sm:p-5 shadow-2xs space-y-4 min-w-0 max-w-full">
            {/* Header with Title, Count, Filter Tabs, Add Rule Button */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/50 pb-3.5">
              <div className="flex items-center gap-2.5">
                <div className="rounded-lg bg-primary/10 p-1.5 text-primary">
                  <CalendarRange className="size-4" />
                </div>
                <div>
                  <h4 className="text-xs sm:text-sm font-bold text-foreground flex items-center gap-2">
                    <span>{t("Booking date rules")}</span>
                    <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground border border-border/60">
                      {rules.length}
                    </span>
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    {mode === "RESTRICTED"
                      ? t("Rules specify permitted booking dates for groups or partners.")
                      : t("Block rules restrict specific dates or partners from booking.")}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {/* Filter Pills if rules > 1 */}
                {rules.length > 1 && (
                  <div
                    role="tablist"
                    aria-label={t("Filter rules")}
                    className="hidden sm:inline-flex rounded-xl border border-border/60 bg-muted/40 p-0.5 text-xs font-medium"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={filterType === "ALL"}
                      onClick={() => setFilterType("ALL")}
                      className={
                        "rounded-lg px-2.5 py-1 transition-all " +
                        (filterType === "ALL"
                          ? "bg-background text-foreground shadow-2xs font-bold"
                          : "text-muted-foreground hover:text-foreground")
                      }
                    >
                      {t("All")} ({rules.length})
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={filterType === "ALLOW"}
                      onClick={() => setFilterType("ALLOW")}
                      className={
                        "rounded-lg px-2.5 py-1 transition-all " +
                        (filterType === "ALLOW"
                          ? "bg-background text-emerald-700 dark:text-emerald-400 shadow-2xs font-bold"
                          : "text-muted-foreground hover:text-foreground")
                      }
                    >
                      {t("Allowed")} ({allowCount})
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={filterType === "DENY"}
                      onClick={() => setFilterType("DENY")}
                      className={
                        "rounded-lg px-2.5 py-1 transition-all " +
                        (filterType === "DENY"
                          ? "bg-background text-rose-700 dark:text-rose-400 shadow-2xs font-bold"
                          : "text-muted-foreground hover:text-foreground")
                      }
                    >
                      {t("Blocked")} ({denyCount})
                    </button>
                  </div>
                )}

                <Button
                  permission="tours.edit"
                  type="button"
                  variant="default"
                  size="sm"
                  disabled={busy || editorOpen}
                  onClick={() => startEdit()}
                  className="fp-primary-action h-8 gap-1.5 text-xs font-semibold rounded-xl hover:bg-primary/90 shadow-2xs"
                >
                  <Plus className="size-3.5" />
                  <span>{t("Add rule")}</span>
                </Button>
              </div>
            </div>

            {/* Quick Search & Lookup for Groups and Partners */}
            <div className="relative min-w-0">
              <div className="relative">
                <Search className="absolute start-3 top-2.5 size-3.5 text-muted-foreground pointer-events-none" />
                <Input
                  aria-label={t("Search groups or partners")}
                  placeholder={t("Search groups or partners")}
                  value={topSearchQuery}
                  onChange={event => setTopSearchQuery(event.target.value)}
                  className="h-9 ps-8 pe-8 text-xs rounded-xl bg-background"
                />
                {topSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setTopSearchQuery("")}
                    className="absolute end-2.5 top-2.5 text-muted-foreground hover:text-foreground transition-colors"
                    aria-label={t("Clear search")}
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>

              {/* Instant Search Results Drawer */}
              {topSearchQuery.trim().length > 0 && (
                <div className="mt-2 rounded-xl border border-primary/30 bg-card p-3 shadow-md space-y-2.5 animate-in fade-in-0 duration-150">
                  <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground pb-1 border-b border-border/50">
                    <span>{t("Matching Groups & Partners")}</span>
                    <span>
                      {(topGroups.items.length || 0) + (topPartners.items.length || 0)} {t("results")}
                    </span>
                  </div>

                  {topGroups.loading || topPartners.loading ? (
                    <p className="text-xs text-muted-foreground p-2">{t("Loading options…")}</p>
                  ) : (
                    <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
                      {topGroups.items.map(option => (
                        <div
                          key={`top-group-${option.id}`}
                          className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/20 p-2 text-xs transition-colors hover:bg-muted/40"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="inline-flex items-center gap-1 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-bold text-primary">
                              <Users className="size-3" />
                              {t("Group")}
                            </span>
                            <span className="font-semibold text-foreground truncate">{option.name}</span>
                          </div>
                          <Button
                            permission="tours.edit"
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              startEditForTarget({
                                target: "GROUP",
                                groupId: option.id,
                                partnerCompanyId: null,
                                name: option.name
                              })
                            }
                            className="h-6 text-[11px] px-2 rounded-md font-medium"
                          >
                            <Plus className="size-3 mr-1" />
                            {t("Add rule")}
                          </Button>
                        </div>
                      ))}

                      {topPartners.items.map(partner => (
                        <div
                          key={`top-partner-${partner.id}`}
                          className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/20 p-2 text-xs transition-colors hover:bg-muted/40"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="inline-flex items-center gap-1 rounded bg-indigo-500/10 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-400">
                              <Building2 className="size-3" />
                              {t("Partner")}
                            </span>
                            <span className="font-semibold text-foreground truncate">
                              {partner.displayName || partner.legalName}
                            </span>
                          </div>
                          <Button
                            permission="tours.edit"
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              startEditForTarget({
                                target: "PARTNER",
                                groupId: null,
                                partnerCompanyId: partner.id,
                                name: partner.displayName || partner.legalName
                              })
                            }
                            className="h-6 text-[11px] px-2 rounded-md font-medium"
                          >
                            <Plus className="size-3 mr-1" />
                            {t("Add rule")}
                          </Button>
                        </div>
                      ))}

                      {!topGroups.items.length && !topPartners.items.length && (
                        <p className="text-xs text-muted-foreground p-3 text-center">
                          {t("No matching groups or partners found.")}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Proactive Helper: Configure Other Partners when Custom Rules Exist */}
            {hasCustomRules && !hasPublicRule && mode === "RESTRICTED" && !editorOpen && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/25 bg-primary/[0.04] p-3.5 text-xs min-w-0">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="rounded-lg bg-primary/10 p-2 text-primary shrink-0 mt-0.5">
                    <Users className="size-4" />
                  </div>
                  <div className="min-w-0">
                    <span className="font-bold text-foreground text-xs sm:text-sm block">
                      {t("Configure booking for other partners")}
                    </span>
                    <span className="text-muted-foreground text-[11px] sm:text-xs leading-relaxed block mt-0.5">
                      {t("You have customized schedules for specific partners. Add an access rule for the other partners without overriding existing restrictions.")}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Button
                    permission="tours.edit"
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy || editorOpen}
                    onClick={() => {
                      startEdit({
                        ...emptyRule(),
                        effect: "ALLOW",
                        targets: [
                          {
                            target: "PUBLIC",
                            groupId: null,
                            partnerCompanyId: null,
                            name: t("All other partners")
                          }
                        ],
                        scheduleType: "EVERY_DAY",
                        weekdays: [],
                        dates: [],
                        extraDates: []
                      });
                    }}
                    className="h-7 text-xs font-semibold border-primary/30 text-primary hover:bg-primary/10 rounded-lg"
                  >
                    <Zap className="size-3 mr-1" />
                    {t("Allow other partners every day")}
                  </Button>
                  <Button
                    permission="tours.edit"
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy || editorOpen}
                    onClick={() => {
                      startEdit({
                        ...emptyRule(),
                        effect: "ALLOW",
                        targets: [
                          {
                            target: "PUBLIC",
                            groupId: null,
                            partnerCompanyId: null,
                            name: t("All other partners")
                          }
                        ],
                        scheduleType: "WEEKLY",
                        weekdays: [0, 1, 2, 3, 4, 5, 6]
                      });
                    }}
                    className="h-7 text-xs font-semibold border-border/70 text-foreground hover:bg-muted rounded-lg"
                  >
                    <SlidersHorizontal className="size-3 mr-1" />
                    {t("Customize for other partners")}
                  </Button>
                </div>
              </div>
            )}

            {/* Unassigned Days Helper in RESTRICTED mode */}
            {rules.length > 0 && unassignedWeekdays.length > 0 && mode === "RESTRICTED" && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/25 bg-primary/[0.03] p-3 text-xs min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <Calendar className="size-4 text-primary shrink-0" />
                  <div className="min-w-0">
                    <span className="font-semibold text-foreground">
                      {t("Days without allow rules:")}{" "}
                    </span>
                    <span className="text-muted-foreground break-words">
                      {unassignedWeekdays.map(day => weekdays[day]).join(", ")}
                    </span>
                  </div>
                </div>
                <Button
                  permission="tours.edit"
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy || editorOpen}
                  onClick={() => {
                    startEdit({
                      ...emptyRule(),
                      effect: "ALLOW",
                      targets: [
                        {
                          target: "PUBLIC",
                          groupId: null,
                          partnerCompanyId: null,
                          name: hasCustomRules ? t("All other partners") : t("All partners")
                        }
                      ],
                      scheduleType: "WEEKLY",
                      weekdays: [...unassignedWeekdays]
                    });
                  }}
                  className="h-7 text-xs font-medium border-primary/30 text-primary hover:bg-primary/10 shrink-0 rounded-lg"
                >
                  <Zap className="size-3 mr-1" />
                  {hasCustomRules ? t("Open unassigned days to other partners") : t("Open unassigned days to All Partners")}
                </Button>
              </div>
            )}

            {/* Conflict Alert Center (Overwrites, Contradictions, Duplicates, Overlaps) */}
            {conflicts.length > 0 && (
              <div
                role="status"
                className="rounded-2xl border border-amber-500/35 bg-amber-50/60 dark:bg-amber-950/20 p-4 space-y-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/20 pb-2.5">
                  <div className="flex items-center gap-2 font-bold text-amber-900 dark:text-amber-200">
                    <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400 shrink-0" />
                    <span>{t("Rule Conflicts & Overwrites Detected")} ({conflicts.length})</span>
                  </div>
                  <span className="text-[11px] font-medium text-amber-800 dark:text-amber-300">
                    {t("Review Competing Schedules")}
                  </span>
                </div>
                <div className="space-y-2">
                  {conflicts.map((conflict, idx) => {
                    const isDuplicate = conflict.type === "EXACT_DUPLICATE";
                    const isContradiction = conflict.type === "CONTRADICTION";
                    const isOverwrite = conflict.type === "SUPERSEDES";
                    return (
                      <div
                        key={idx}
                        className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-amber-500/25 bg-background/90 p-3 text-xs shadow-2xs"
                      >
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          <span
                            className={
                              "inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider shrink-0 mt-0.5 " +
                              (isContradiction
                                ? "bg-rose-500/15 text-rose-800 dark:text-rose-300 border border-rose-500/25"
                                : isOverwrite
                                ? "bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/25"
                                : "bg-muted text-muted-foreground border border-border/60")
                            }
                          >
                            {isContradiction
                              ? t("Contradiction")
                              : isOverwrite
                              ? t("Rule Overwrite")
                              : isDuplicate
                              ? t("Duplicate")
                              : t("Overlap")}
                          </span>
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <span className="font-semibold text-foreground block">
                              {t(conflict.title)}
                            </span>
                            <p className="text-muted-foreground leading-relaxed break-words">
                              {t(conflict.message)}
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <Button
                            permission="tours.edit"
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busy || editorOpen}
                            onClick={() => startEdit(rules[conflict.ruleIndexA], conflict.ruleIndexA)}
                            className="h-7 text-xs px-2.5 rounded-lg border-border/80"
                          >
                            <Pencil className="size-3 mr-1 text-muted-foreground" />
                            {t("Edit Rule #{num}", { num: conflict.ruleIndexA + 1 })}
                          </Button>
                          <Button
                            permission="tours.edit"
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busy || editorOpen}
                            onClick={() => startEdit(rules[conflict.ruleIndexB], conflict.ruleIndexB)}
                            className="h-7 text-xs px-2.5 rounded-lg border-border/80"
                          >
                            <Pencil className="size-3 mr-1 text-muted-foreground" />
                            {t("Edit Rule #{num}", { num: conflict.ruleIndexB + 1 })}
                          </Button>
                          {isDuplicate && (
                            <Button
                              permission="tours.edit"
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={busy || editorOpen}
                              onClick={() => {
                                setRules(current =>
                                  current.filter((_, position) => position !== conflict.ruleIndexB)
                                );
                                setSaved(false);
                              }}
                              className="h-7 text-xs px-2.5 rounded-lg text-destructive hover:bg-destructive/10 border-destructive/20"
                            >
                              <Trash2 className="size-3 mr-1" />
                              {t("Remove Rule #{num}", { num: conflict.ruleIndexB + 1 })}
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Empty State */}
            {!rules.length && !editorOpen && (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/80 bg-muted/15 p-8 text-center min-w-0">
                <div className="rounded-2xl bg-muted/60 p-3 text-muted-foreground mb-3">
                  <CalendarRange className="size-6 text-muted-foreground" />
                </div>
                <p className="text-xs sm:text-sm font-semibold text-foreground max-w-md">
                  {mode === "RESTRICTED"
                    ? t("No partner can book until you add an allow rule.")
                    : t(
                        "All eligible partners can book available dates. Add a block rule to restrict specific dates."
                      )}
                </p>
                <Button
                  permission="tours.edit"
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy || editorOpen}
                  onClick={() => startEdit()}
                  className="mt-4 h-8 gap-1.5 text-xs font-semibold rounded-xl"
                >
                  <Plus className="size-3.5" />
                  {t("Add rule")}
                </Button>
              </div>
            )}

            {/* Rules Cards List */}
            {filteredRules.length > 0 && (
              <div className="space-y-2.5 min-w-0 max-w-full">
                {filteredRules.map((rule, index) => {
                  const originalIndex = rules.indexOf(rule);
                  const isAllow = rule.effect === "ALLOW";
                  const hasDepartures = rule.departures && rule.departures.length > 0;
                  const ruleConflicts = conflictsByRuleIndex.get(originalIndex) ?? [];
                  const hasConflict = ruleConflicts.length > 0;
                  const hasContradiction = ruleConflicts.some(c => c.type === "CONTRADICTION");
                  const hasOverwrite = ruleConflicts.some(c => c.type === "SUPERSEDES");
                  return (
                    <div
                      key={originalIndex}
                      className={
                        "group flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 shadow-2xs transition-all min-w-0 max-w-full " +
                        (hasContradiction
                          ? "border-rose-500/40 bg-rose-500/[0.02]"
                          : hasOverwrite
                          ? "border-amber-500/40 bg-amber-500/[0.02]"
                          : hasConflict
                          ? "border-amber-400/30 bg-muted/10"
                          : "border-border/70 bg-card hover:border-border hover:shadow-xs")
                      }
                    >
                      <div className="flex min-w-0 flex-1 basis-full items-start gap-3 sm:basis-0">
                        <div
                          className={
                            "mt-0.5 rounded-lg p-2 shrink-0 " +
                            (isAllow
                              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400"
                              : "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400")
                          }
                        >
                          {isAllow ? (
                            <ShieldCheck className="size-4" />
                          ) : (
                            <ShieldAlert className="size-4" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={
                                "inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider " +
                                (isAllow
                                  ? "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300"
                                  : "bg-rose-500/15 text-rose-800 dark:text-rose-300")
                              }
                            >
                              {isAllow ? t("Allow booking") : t("Block booking")}
                            </span>
                            <span className="text-xs sm:text-sm font-semibold text-foreground break-words">
                              {rule.targets
                                .map(target =>
                                  target.target === "PUBLIC"
                                    ? (hasCustomRules ? t("All other partners") : t("All partners"))
                                    : target.name ?? t("Unavailable")
                                )
                                .join(" + ")}
                            </span>
                            {rule.targets.some(t => t.target === "PUBLIC") && hasCustomRules && (
                              <span className="inline-flex items-center rounded-md bg-primary/10 text-primary px-1.5 py-0.5 text-[10px] font-semibold border border-primary/20">
                                {t("Excludes customized partners")}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2.5 text-xs text-muted-foreground">
                            <div className="flex items-center gap-1.5">
                              <Calendar className="size-3.5 shrink-0 text-muted-foreground" />
                              <span className="break-words font-medium">{summary(rule)}</span>
                            </div>
                            {hasDepartures ? (
                              <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300 border border-indigo-200/50">
                                <Clock className="size-3" />
                                {rule.departures!.join(", ")}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>
                      <div className="flex w-full justify-end gap-1 sm:w-auto border-t sm:border-t-0 pt-2 sm:pt-0">
                        <Button
                          permission="tours.edit"
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={busy || editorOpen}
                          onClick={() => startEdit(rule, originalIndex)}
                          aria-label={t("Edit rule")}
                          className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground font-medium rounded-lg"
                        >
                          <Pencil className="size-3" />
                          <span>{t("Edit")}</span>
                        </Button>
                        <Button
                          permission="tours.edit"
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={busy || editorOpen}
                          onClick={() => {
                            const copy = { ...rule };
                            delete copy.id;
                            startEdit(copy);
                          }}
                          aria-label={t("Duplicate rule")}
                          className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground font-medium rounded-lg"
                        >
                          <Copy className="size-3" />
                          <span>{t("Duplicate")}</span>
                        </Button>
                        <Button
                          permission="tours.edit"
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={busy || editorOpen}
                          onClick={() => {
                            setRules(current =>
                              current.filter((_, position) => position !== originalIndex)
                            );
                            setSaved(false);
                          }}
                          aria-label={t("Remove rule")}
                          className="h-7 px-2 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg"
                        >
                          <Trash2 className="size-3 text-destructive" />
                        </Button>
                      </div>

                      {/* Conflict Notification Badge on Rule Card */}
                      {ruleConflicts.length > 0 && (
                        <div className="w-full pt-2.5 border-t border-border/50 flex flex-col gap-1.5">
                          {ruleConflicts.map((c, cIdx) => {
                            const otherIdx = c.ruleIndexA === originalIndex ? c.ruleIndexB : c.ruleIndexA;
                            const isOverwritten = c.type === "SUPERSEDES" && c.ruleIndexA === originalIndex;
                            const isOverwriting = c.type === "SUPERSEDES" && c.ruleIndexB === originalIndex;
                            const isContradiction = c.type === "CONTRADICTION";
                            return (
                              <div
                                key={cIdx}
                                className={
                                  "flex flex-wrap items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs " +
                                  (isContradiction
                                    ? "bg-rose-500/10 text-rose-800 dark:text-rose-300 border border-rose-500/20"
                                    : isOverwritten
                                    ? "bg-amber-500/10 text-amber-800 dark:text-amber-300 border border-amber-500/20"
                                    : "bg-muted/60 text-muted-foreground border border-border/60")
                                }
                              >
                                <span className="flex items-center gap-1.5 font-semibold">
                                  <AlertTriangle className="size-3.5 shrink-0" />
                                  {isOverwritten
                                    ? t("Overwritten by Rule #{num}", { num: otherIdx + 1 })
                                    : isOverwriting
                                    ? t("Overwrites Rule #{num}", { num: otherIdx + 1 })
                                    : isContradiction
                                    ? t("Contradicts Rule #{num}", { num: otherIdx + 1 })
                                    : t("Duplicate of Rule #{num}", { num: otherIdx + 1 })}
                                </span>
                                <span className="text-[11px] truncate max-w-sm">
                                  {c.targetName}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* ========================================================= */}
          {/* CARD 3: RECONSTRUCTED PROGRESSIVE RULE BUILDER            */}
          {/* ========================================================= */}
          {editorOpen && (
            <div
              ref={editorRef}
              className="rounded-2xl border-2 border-primary/35 bg-card p-4 sm:p-5 shadow-sm space-y-4 min-w-0 max-w-full animate-in fade-in-0 duration-200"
            >
              {/* Header */}
              <div className="flex items-center justify-between border-b border-border/60 pb-3 min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="rounded-lg bg-primary/10 p-1.5 text-primary shrink-0">
                    <Sparkles className="size-4" />
                  </div>
                  <div>
                    <h4 className="text-xs sm:text-sm font-bold text-foreground">
                      {editingIndex === null
                        ? t("New booking date rule")
                        : t("Edit booking date rule")}
                    </h4>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {t("Configure rule action, target audience, schedule recurrence, and options")}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEditorOpen(false);
                    setError("");
                  }}
                  className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors shrink-0"
                  aria-label={t("Cancel")}
                >
                  <X className="size-4" />
                </button>
              </div>

              {/* Form Content */}
              <div className="space-y-4 min-w-0">
                {/* 1. Rule Action: Allow vs Block */}
                <div className="space-y-2">
                  <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <ShieldCheck className="size-3.5 text-primary" />
                    <span>{t("Rule Action")}</span>
                  </span>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setDraft(current => ({ ...current, effect: "ALLOW" }));
                      }}
                      className={
                        "flex items-center justify-center gap-2 rounded-xl border p-2.5 text-xs font-bold transition-all cursor-pointer " +
                        (draft.effect === "ALLOW"
                          ? "border-emerald-500 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 ring-1 ring-emerald-500/30"
                          : "border-border/70 bg-background text-muted-foreground hover:bg-muted")
                      }
                    >
                      <ShieldCheck className="size-4 shrink-0" />
                      <span>{t("Allow booking")}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setBlockedDates([]);
                        setDraft(current => ({ ...current, effect: "DENY" }));
                      }}
                      className={
                        "flex items-center justify-center gap-2 rounded-xl border p-2.5 text-xs font-bold transition-all cursor-pointer " +
                        (draft.effect === "DENY"
                          ? "border-rose-500 bg-rose-500/10 text-rose-800 dark:text-rose-300 ring-1 ring-rose-500/30"
                          : "border-border/70 bg-background text-muted-foreground hover:bg-muted")
                      }
                    >
                      <ShieldAlert className="size-4 shrink-0" />
                      <span>{t("Block booking")}</span>
                    </button>
                  </div>
                </div>

                {/* 2. Audience Selection (Progressive: Hides search/checkboxes when All Partners) */}
                <div className="space-y-2.5 rounded-xl border border-border/70 bg-muted/15 p-3.5 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                      <Users className="size-3.5 text-primary" />
                      <span>{t("Target Audience")}</span>
                    </span>
                    <span className="text-[11px] font-semibold text-primary">
                      {draft.targets.length} {t("selected")}
                    </span>
                  </div>

                  {/* Selected Target Badges */}
                  {draft.targets.length > 0 && audienceType !== "PUBLIC" && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {draft.targets.map(target => (
                        <button
                          type="button"
                          key={targetKey(target)}
                          onClick={() =>
                            setDraft(current => ({
                              ...current,
                              targets: current.targets.filter(
                                item => targetKey(item) !== targetKey(target)
                              )
                            }))
                          }
                          className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-primary/25 bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary hover:bg-primary/20 transition-colors"
                        >
                          <span className="truncate">{target.name}</span>
                          <X className="size-3 shrink-0" />
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Audience Type Segmented Tabs */}
                  <div role="tablist" className="grid grid-cols-3 gap-1.5 rounded-xl border bg-muted/30 p-1 text-xs">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={audienceType === "PUBLIC"}
                      onClick={() => {
                        setAudienceType("PUBLIC");
                        setDraft(current => ({
                          ...current,
                          targets: [
                            {
                              target: "PUBLIC",
                              groupId: null,
                              partnerCompanyId: null,
                              name: hasCustomRules ? t("All other partners") : t("All partners")
                            }
                          ]
                        }));
                      }}
                      className={
                        "flex items-center justify-center gap-1.5 py-1.5 rounded-lg font-semibold transition-all " +
                        (audienceType === "PUBLIC"
                          ? "bg-background text-foreground shadow-2xs"
                          : "text-muted-foreground hover:text-foreground")
                      }
                    >
                      <Globe className="size-3.5" />
                      <span>{hasCustomRules ? t("All other partners") : t("All partners")}</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={audienceType === "GROUP"}
                      onClick={() => {
                        setAudienceType("GROUP");
                        setBuilderAudienceQuery("");
                        setDraft(current => ({
                          ...current,
                          targets: current.targets.filter(t => t.target !== "PUBLIC")
                        }));
                      }}
                      className={
                        "flex items-center justify-center gap-1.5 py-1.5 rounded-lg font-semibold transition-all " +
                        (audienceType === "GROUP"
                          ? "bg-background text-foreground shadow-2xs"
                          : "text-muted-foreground hover:text-foreground")
                      }
                    >
                      <Users className="size-3.5" />
                      <span>{t("Groups")}</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={audienceType === "PARTNER"}
                      onClick={() => {
                        setAudienceType("PARTNER");
                        setBuilderAudienceQuery("");
                        setDraft(current => ({
                          ...current,
                          targets: current.targets.filter(t => t.target !== "PUBLIC")
                        }));
                      }}
                      className={
                        "flex items-center justify-center gap-1.5 py-1.5 rounded-lg font-semibold transition-all " +
                        (audienceType === "PARTNER"
                          ? "bg-background text-foreground shadow-2xs"
                          : "text-muted-foreground hover:text-foreground")
                      }
                    >
                      <Building2 className="size-3.5" />
                      <span>{t("Partners")}</span>
                    </button>
                  </div>

                  {/* Progressive Audience Content */}
                  {audienceType === "PUBLIC" ? (
                    <div className="space-y-2 rounded-xl bg-primary/[0.04] border border-primary/15 p-3 text-xs text-foreground">
                      <div className="flex items-start gap-2">
                        <CheckCircle2 className="size-4 text-primary shrink-0 mt-0.5" />
                        <div>
                          <p className="font-semibold text-foreground">
                            {hasCustomRules ? t("All other partners") : t("All partners")}
                          </p>
                          <p className="text-[11px] text-muted-foreground mt-0.5 leading-relaxed">
                            {hasCustomRules
                              ? t("Applies to all other partners without custom rules. Existing custom partner and group schedules are preserved and not overridden.")
                              : t("Applies universally to all eligible B2B partners.")}
                          </p>
                        </div>
                      </div>
                      {hasCustomRules && customPartnerNames.length > 0 && (
                        <div className="pt-2 border-t border-primary/10 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                          <span className="font-semibold text-foreground">{t("Protected custom schedules:")}</span>
                          {customPartnerNames.map(name => (
                            <span key={name} className="inline-flex items-center rounded-md bg-background px-1.5 py-0.5 font-medium border border-border/60 text-foreground">
                              {name}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2 pt-1 animate-in fade-in-0 duration-150">
                      <div className="relative">
                        <Search className="absolute start-3 top-2.5 size-3.5 text-muted-foreground" />
                        <Input
                          aria-label={t("Search groups or partners")}
                          placeholder={
                            audienceType === "GROUP"
                              ? t("Search partner groups…")
                              : t("Search individual partners…")
                          }
                          value={builderAudienceQuery}
                          onChange={event => setBuilderAudienceQuery(event.target.value)}
                          className="h-8 ps-8 text-xs rounded-xl bg-background"
                        />
                      </div>

                      <div className="max-h-36 space-y-1 overflow-y-auto rounded-xl border bg-background p-1.5">
                        {builderLookup.loading ? (
                          <p role="status" className="p-2 text-xs text-muted-foreground">
                            {t("Loading options…")}
                          </p>
                        ) : (
                          builderOptions.map(option => {
                            const target: PartnerDateTarget = {
                              target: audienceType as "GROUP" | "PARTNER",
                              groupId: audienceType === "GROUP" ? option.id : null,
                              partnerCompanyId: audienceType === "PARTNER" ? option.id : null,
                              name: option.name
                            };
                            const checked = draft.targets.some(
                              item => targetKey(item) === targetKey(target)
                            );
                            return (
                              <label
                                key={option.id}
                                className={
                                  "flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs transition-colors " +
                                  (checked
                                    ? "bg-primary/10 font-semibold text-primary"
                                    : "hover:bg-muted text-foreground")
                                }
                              >
                                <input
                                  type="checkbox"
                                  aria-label={option.name}
                                  checked={checked}
                                  onChange={() =>
                                    setDraft(current => ({
                                      ...current,
                                      targets: checked
                                        ? current.targets.filter(
                                            item => targetKey(item) !== targetKey(target)
                                          )
                                        : [
                                            ...current.targets.filter(
                                              item => item.target !== "PUBLIC"
                                            ),
                                            target
                                          ]
                                    }))
                                  }
                                  className="rounded border-border text-primary focus:ring-primary/30"
                                />
                                <span className="truncate">{option.name}</span>
                              </label>
                            );
                          })
                        )}
                        {!builderLookup.loading && !builderLookup.error && !builderOptions.length && (
                          <p className="p-2 text-xs text-muted-foreground">
                            {t("No matching groups or partners.")}
                          </p>
                        )}
                      </div>
                      <LookupPages lookup={builderLookup} />
                    </div>
                  )}
                </div>

                {/* 3. Schedule & Recurrence (Progressive: Hides weekdays/dates depending on choice) */}
                <div className="space-y-2.5 rounded-xl border border-border/70 bg-muted/15 p-3.5 min-w-0">
                  <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <Calendar className="size-3.5 text-primary" />
                    <span>{t("Schedule Recurrence")}</span>
                  </span>

                  <div className="grid grid-cols-3 gap-1.5 rounded-xl border bg-muted/30 p-1 text-xs">
                    <button
                      type="button"
                      onClick={() =>
                        setDraft(current => ({
                          ...current,
                          scheduleType: "EVERY_DAY",
                          weekdays: [],
                          dates: [],
                          extraDates: []
                        }))
                      }
                      className={
                        "flex items-center justify-center gap-1.5 py-1.5 rounded-lg font-semibold transition-all " +
                        (draft.scheduleType === "EVERY_DAY"
                          ? "bg-background text-foreground shadow-2xs"
                          : "text-muted-foreground hover:text-foreground")
                      }
                    >
                      <Calendar className="size-3.5" />
                      <span>{t("Every day")}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft(current => ({
                          ...current,
                          scheduleType: "WEEKLY",
                          weekdays: current.weekdays.length > 0 ? current.weekdays : [0, 1, 2, 3, 4, 5, 6],
                          dates: []
                        }))
                      }
                      className={
                        "flex items-center justify-center gap-1.5 py-1.5 rounded-lg font-semibold transition-all " +
                        (draft.scheduleType === "WEEKLY"
                          ? "bg-background text-foreground shadow-2xs"
                          : "text-muted-foreground hover:text-foreground")
                      }
                    >
                      <CalendarRange className="size-3.5" />
                      <span>{t("Days of week")}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft(current => ({
                          ...current,
                          scheduleType: "SPECIFIC_DATES",
                          weekdays: [],
                          extraDates: []
                        }))
                      }
                      className={
                        "flex items-center justify-center gap-1.5 py-1.5 rounded-lg font-semibold transition-all " +
                        (draft.scheduleType === "SPECIFIC_DATES"
                          ? "bg-background text-foreground shadow-2xs"
                          : "text-muted-foreground hover:text-foreground")
                      }
                    >
                      <Clock className="size-3.5" />
                      <span>{t("Specific dates")}</span>
                    </button>
                  </div>

                  {/* Weekly: 7 Day Toggle Pills (Only appears when WEEKLY is selected) */}
                  {draft.scheduleType === "WEEKLY" && (
                    <div className="space-y-2 pt-1 animate-in fade-in-0 duration-150">
                      <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
                        <span className="font-semibold text-foreground text-[11px]">
                          {t("Select days:")}
                        </span>
                        <div className="flex flex-wrap items-center gap-1 text-[11px]">
                          <button
                            type="button"
                            onClick={() =>
                              setDraft(current => ({
                                ...current,
                                weekdays: [0, 1, 2, 3, 4, 5, 6]
                              }))
                            }
                            className="rounded-md border bg-muted/60 px-2 py-0.5 text-muted-foreground hover:bg-muted hover:text-foreground text-[11px]"
                          >
                            {t("All 7 days")}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDraft(current => ({
                                ...current,
                                weekdays: [1, 2, 3, 4, 5]
                              }))
                            }
                            className="rounded-md border bg-muted/60 px-2 py-0.5 text-muted-foreground hover:bg-muted hover:text-foreground text-[11px]"
                          >
                            {t("Mon–Fri")}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDraft(current => ({ ...current, weekdays: [0, 6] }))
                            }
                            className="rounded-md border bg-muted/60 px-2 py-0.5 text-muted-foreground hover:bg-muted hover:text-foreground text-[11px]"
                          >
                            {t("Weekends")}
                          </button>
                          {draft.weekdays.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setDraft(current => ({ ...current, weekdays: [] }))
                              }
                              className="rounded-md border bg-muted/60 px-2 py-0.5 text-muted-foreground hover:text-destructive text-[11px]"
                            >
                              {t("Clear")}
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-7 gap-1 pt-0.5">
                        {weekdays.map((day, index) => {
                          const isSelected = draft.weekdays.includes(index);
                          return (
                            <button
                              type="button"
                              key={day}
                              aria-pressed={isSelected}
                              aria-label={day}
                              onClick={() =>
                                setDraft(current => ({
                                  ...current,
                                  weekdays: isSelected
                                    ? current.weekdays.filter(item => item !== index)
                                    : [...current.weekdays, index].sort()
                                }))
                              }
                              className={
                                "rounded-xl border py-2 text-center text-xs font-bold transition-all cursor-pointer " +
                                (isSelected
                                  ? "fp-selected-control border-primary shadow-2xs"
                                  : "border-border/80 bg-background hover:bg-muted text-muted-foreground hover:text-foreground")
                              }
                              title={day}
                            >
                              <span className="hidden sm:inline">{day}</span>
                              <span className="sm:hidden">{weekdayShort[index]}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Specific Dates (Only appears when SPECIFIC_DATES is selected) */}
                  {draft.scheduleType === "SPECIFIC_DATES" && (
                    <div className="pt-1 animate-in fade-in-0 duration-150">
                      <DateSet
                        label={t("Specific dates")}
                        value={draft.dates}
                        onChange={dates => setDraft(current => ({ ...current, dates }))}
                      />
                    </div>
                  )}
                </div>

                {/* 4. Departure Restrictions (Progressive: Hidden until user toggles on) */}
                <div className="rounded-xl border border-border/70 bg-muted/15 p-3.5 min-w-0 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                      <Clock className="size-3.5 text-primary" />
                      <span>{t("Tour time slots")}</span>
                    </span>
                    {!hasDepartureFilter ? (
                      <button
                        type="button"
                        onClick={() => {
                          setHasDepartureFilter(true);
                          if (!draft.departures || draft.departures.length === 0) {
                            setDraft(current => ({
                              ...current,
                              departures: departureOptions.length > 0 ? [departureOptions[0]!] : []
                            }));
                          }
                        }}
                        className="text-xs font-semibold text-primary hover:underline"
                      >
                        + {t("Limit to specific tour time slots")}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setHasDepartureFilter(false);
                          setDraft(current => ({ ...current, departures: [] }));
                        }}
                        className="text-xs font-semibold text-muted-foreground hover:text-destructive"
                      >
                        {t("Reset to all tour time slots")}
                      </button>
                    )}
                  </div>

                  {!hasDepartureFilter ? (
                    <div className="flex items-center gap-2 text-xs text-muted-foreground bg-background rounded-lg border border-border/60 p-2">
                      <Clock className="size-3.5 text-muted-foreground" />
                      <span>{t("All tour time slots are allowed for this rule.")}</span>
                    </div>
                  ) : (
                    <div className="space-y-2 pt-1 animate-in fade-in-0 duration-150">
                      <div className="flex flex-wrap gap-1.5">
                        {[...new Set([...departureOptions, ...(draft.departures ?? [])])]
                          .sort()
                          .map(time => {
                            const isSelected = draft.departures?.includes(time);
                            return (
                              <button
                                type="button"
                                key={time}
                                onClick={() =>
                                  setDraft(current => {
                                    const currentDeps = current.departures ?? [];
                                    const nextDeps = isSelected
                                      ? currentDeps.filter(item => item !== time)
                                      : [...currentDeps, time].sort();
                                    return { ...current, departures: nextDeps };
                                  })
                                }
                                className={
                                  "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-all cursor-pointer " +
                                  (isSelected
                                    ? "fp-selected-control border-primary font-semibold shadow-2xs"
                                    : "border-border bg-background text-foreground hover:bg-muted")
                                }
                              >
                                <Clock className="size-3" />
                                <span>{time}</span>
                              </button>
                            );
                          })}
                      </div>

                      {/* Custom departure time input */}
                      <div className="flex items-center gap-2 pt-1">
                        <Input
                          type="time"
                          aria-label={t("Add tour time slot")}
                          value={customDeparture}
                          onChange={event => setCustomDeparture(event.target.value)}
                          className="h-8 w-28 text-xs rounded-xl"
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={!customDeparture || !/^\d{2}:\d{2}$/.test(customDeparture)}
                          onClick={() => {
                            if (customDeparture && /^\d{2}:\d{2}$/.test(customDeparture)) {
                              setDraft(current => ({
                                ...current,
                                departures: [
                                  ...new Set([...(current.departures ?? []), customDeparture])
                                ].sort()
                              }));
                              setCustomDeparture("");
                            }
                          }}
                          className="h-8 text-xs shrink-0 rounded-xl"
                        >
                          <Plus className="mr-1 size-3" />
                          {t("Add tour time slot")}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>

                {/* 5. Date Range & Exceptions (Collapsible details) */}
                <details
                  className="group rounded-xl border border-border/70 bg-muted/15 p-3.5"
                  open={hasDateLimits}
                  onToggle={e => setHasDateLimits((e.target as HTMLDetailsElement).open)}
                >
                  <summary className="flex cursor-pointer items-center justify-between font-semibold text-xs text-foreground select-none">
                    <span className="flex items-center gap-1.5">
                      <Calendar className="size-3.5 text-muted-foreground" />
                      <T source="Date limits and exceptions (optional)" />
                    </span>
                    <ChevronDown className="size-4 text-muted-foreground transition-transform group-open:rotate-180" />
                  </summary>

                  <div className="space-y-3 pt-3 border-t border-border/50 mt-2.5 animate-in fade-in-0 duration-150">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="space-y-1 text-xs">
                        <span className="font-semibold text-muted-foreground">
                          {t("From tour date (optional)")}
                        </span>
                        <Input
                          type="date"
                          value={draft.startDate ?? ""}
                          onChange={event =>
                            setDraft(current => ({
                              ...current,
                              startDate: event.target.value || null
                            }))
                          }
                          className="h-8 text-xs rounded-xl"
                        />
                      </label>
                      <label className="space-y-1 text-xs">
                        <span className="font-semibold text-muted-foreground">
                          {t("Until tour date (optional)")}
                        </span>
                        <Input
                          type="date"
                          value={draft.endDate ?? ""}
                          onChange={event =>
                            setDraft(current => ({
                              ...current,
                              endDate: event.target.value || null
                            }))
                          }
                          className="h-8 text-xs rounded-xl"
                        />
                      </label>
                    </div>

                    {draft.scheduleType === "WEEKLY" && (
                      <DateSet
                        label={
                          draft.effect === "ALLOW"
                            ? t("Extra allowed dates")
                            : t("Extra blocked dates")
                        }
                        value={draft.extraDates}
                        onChange={extraDates =>
                          setDraft(current => ({ ...current, extraDates }))
                        }
                      />
                    )}

                    {draft.effect === "ALLOW" && (
                      <div className="space-y-1.5 pt-1">
                        <DateSet
                          label={t("Blocked dates")}
                          value={blockedDates}
                          onChange={setBlockedDates}
                        />
                        <p className="text-[11px] text-muted-foreground">
                          {t(
                            "Blocked dates create a separate Block rule for this audience and override every allow rule."
                          )}
                        </p>
                      </div>
                    )}
                  </div>
                </details>
              </div>

              {/* Live Rule Summary Banner & Footer */}
              <div className="border-t border-border/60 pt-3 space-y-3 min-w-0">
                <div className="flex items-start gap-2.5 rounded-xl bg-primary/[0.05] border border-primary/15 p-2.5 text-xs text-foreground min-w-0">
                  <Sparkles className="size-4 shrink-0 text-primary mt-0.5" />
                  <p className="break-words font-medium">
                    <span className="font-bold">
                      {draft.effect === "ALLOW" ? t("Allow booking") : t("Block booking")}
                    </span>{" "}
                    ·{" "}
                    <span className="font-semibold text-primary">
                      {draft.targets
                        .map(target =>
                          target.target === "PUBLIC" ? t("All partners") : target.name ?? t("Unavailable")
                        )
                        .join(" + ") || t("Select groups or partners")}
                    </span>{" "}
                    · {summary(draft)}
                  </p>
                </div>

                {/* Live Real-Time Draft Conflicts Warning */}
                {draftConflicts.length > 0 && (
                  <div
                    role="alert"
                    className="rounded-xl border border-amber-500/40 bg-amber-50/70 dark:bg-amber-950/30 p-3.5 space-y-2 text-xs"
                  >
                    <div className="flex items-center gap-2 font-bold text-amber-900 dark:text-amber-200">
                      <AlertTriangle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                      <span>{t("Warning: This rule conflicts with existing rules")} ({draftConflicts.length})</span>
                    </div>
                    <div className="space-y-1.5 pl-6">
                      {draftConflicts.map((c, idx) => (
                        <div key={idx} className="flex items-start gap-1.5 text-amber-900/90 dark:text-amber-200/90">
                          <span className="font-semibold shrink-0">
                            {c.type === "SUPERSEDES"
                              ? <T source={"⚠️ {value0}:"} values={{ value0: (t("Rule Overwrite Conflict")) }} />
                              : c.type === "CONTRADICTION"
                              ? t("{icon} {label}:", { icon: "🛑", label: t("Contradiction Conflict") })
                              : c.type === "EXACT_DUPLICATE"
                              ? t("{icon} {label}:", { icon: "ℹ️", label: t("Duplicate Rule") })
                              : t("{icon} {label}:", { icon: "ℹ️", label: t("Schedule Overlap") })}
                          </span>
                          <span className="leading-relaxed">{t(c.message)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setEditorOpen(false);
                      setError("");
                    }}
                    className="h-8 text-xs rounded-xl"
                  >
                    {t("Cancel")}
                  </Button>
                  <Button
                    permission="tours.edit"
                    type="button"
                    size="sm"
                    onClick={finishRule}
                    className="fp-primary-action h-8 text-xs font-semibold px-4 rounded-xl hover:bg-primary/90"
                  >
                    {editingIndex === null ? t("Add rule") : t("Done editing")}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* CARD 4: SIMULATOR / PREVIEW AS PARTNER (COLLAPSIBLE)      */}
          {/* ========================================================= */}
          <details
            open={simulatorOpen}
            onToggle={e => setSimulatorOpen((e.target as HTMLDetailsElement).open)}
            className="group rounded-2xl border border-border/70 bg-card p-4 sm:p-5 shadow-2xs space-y-4 min-w-0 max-w-full"
          >
            <summary className="flex cursor-pointer items-center justify-between font-semibold text-xs text-foreground select-none">
              <div className="flex items-center gap-2.5">
                <div className="rounded-xl bg-primary/10 p-2 text-primary">
                  <Eye className="size-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h4 className="text-xs sm:text-sm font-bold text-foreground">
                      <T source="Preview as partner" />
                    </h4>
                    {previewPartner && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 px-2 py-0.5 text-[10px] font-bold">
                        <CheckCircle2 className="size-3" />
                        {selectedPartnerName}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground font-normal mt-0.5">
                    {t("Simulate tour booking availability for any partner in real time.")}
                  </p>
                </div>
              </div>
              <ChevronDown className="size-4 text-muted-foreground transition-transform group-open:rotate-180" />
            </summary>

            {/* Expanded Simulator Body */}
            {simulatorOpen && (
              <div className="space-y-4 pt-3 border-t border-border/60 animate-in fade-in-0 duration-150">
                {/* 1. Partner Selection Box */}
                <div className="rounded-xl border border-border/70 bg-muted/20 p-3.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="preview-partner-select"
                      className="text-xs font-bold text-foreground flex items-center gap-1.5"
                    >
                      <Building2 className="size-3.5 text-primary" />
                      <span>{t("Choose partner from list:")}</span>
                    </label>
                    {previewPartner && (
                      <button
                        type="button"
                        onClick={() => {
                          setPreviewPartner("");
                          setInspectedDay(null);
                          setInspect("");
                        }}
                        className="text-[11px] font-semibold text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                      >
                        {t("Clear selection")}
                      </button>
                    )}
                  </div>

                  <Select
                    id="preview-partner-select"
                    aria-label={t("Preview partner")}
                    value={previewPartner}
                    onChange={event => {
                      setPreviewPartner(event.target.value);
                      setInspectedDay(null);
                      setInspect("");
                    }}
                    className="h-9 rounded-xl border border-border bg-background px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 w-full"
                  >
                    <option value="">{t("Select a partner…")}</option>
                    {previewPartners.items.map(partner => (
                      <option key={partner.id} value={partner.id}>
                        {partner.displayName || partner.legalName}
                      </option>
                    ))}
                  </Select>

                  <LookupPages lookup={previewPartners} />
                </div>

                {editorOpen && !validRule(draft) && (
                  <p className="text-xs text-amber-700 dark:text-amber-400">
                    {t("Complete the rule editor to include it in the preview.")}
                  </p>
                )}

                {/* 2. Simulation Results Section */}
                {previewPartner ? (
                  <div className="space-y-3.5 pt-1">
                    {/* Active Partner Info Card */}
                    <div className="rounded-xl border border-border/80 bg-background p-3.5 shadow-2xs space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="rounded-lg bg-primary/10 p-2 text-primary shrink-0">
                            <Building2 className="size-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-xs sm:text-sm font-bold text-foreground truncate">
                                {selectedPartnerName}
                              </span>
                              <span
                                className={
                                  "inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-bold " +
                                  (selectedPartnerHasCustomRule
                                    ? "bg-indigo-500/15 text-indigo-700 dark:text-indigo-400 border border-indigo-200/50"
                                    : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-200/50")
                                }
                              >
                                {selectedPartnerHasCustomRule
                                  ? t("Custom partner rule")
                                  : t("Other partners rule")}
                              </span>
                            </div>
                            <p className="text-[11px] text-muted-foreground mt-0.5">
                              {selectedPartnerHasCustomRule
                                ? t("This partner has dedicated custom access rules. General rules for other partners do not override this schedule.")
                                : t("This partner is governed by general fallback access rules.")}
                            </p>
                          </div>
                        </div>

                        {/* Month Stats */}
                        <div className="flex items-center gap-2 rounded-lg bg-muted/40 px-2.5 py-1 text-xs">
                          <Calendar className="size-3.5 text-primary shrink-0" />
                          <span className="font-semibold text-foreground">
                            {monthBookableCount} {t("available days")}
                          </span>
                        </div>
                      </div>

                      {/* Matching rules summary pills */}
                      {selectedPartnerMatchingRules.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-border/50 text-[11px]">
                          <span className="text-muted-foreground font-medium">{t("Active rules:")}</span>
                          {selectedPartnerMatchingRules.map((rule, idx) => (
                            <span
                              key={idx}
                              className="inline-flex items-center gap-1.5 rounded-md bg-muted/60 px-2 py-0.5 text-[11px] font-medium text-foreground"
                            >
                              <span
                                className={
                                  "size-1.5 rounded-full " +
                                  (rule.effect === "ALLOW" ? "bg-emerald-500" : "bg-rose-500")
                                }
                              />
                              {summary(rule)}
                              {rule.departures && rule.departures.length > 0 && (
                                <span className="text-muted-foreground font-normal">
                                  ({rule.departures.join(", ")})
                                </span>
                              )}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Preview Error */}
                    {previewError ? (
                      <div
                        role="alert"
                        className="rounded-2xl border border-destructive/30 bg-destructive/[0.04] p-4 text-xs space-y-3 max-w-sm"
                      >
                        <div className="flex items-start gap-2.5 text-destructive">
                          <AlertTriangle className="size-4 shrink-0 mt-0.5" />
                          <div>
                            <p className="font-semibold text-foreground text-xs">
                              {t("Preview could not be loaded.")}
                            </p>
                            <p className="text-muted-foreground mt-0.5 text-xs">
                              {t(previewError)}
                            </p>
                            <p className="text-muted-foreground/80 mt-1 text-[11px]">
                              {t("Select partners and complete the schedule. Check that all dates are within the date limits.")}
                            </p>
                          </div>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setPreviewRetry(value => value + 1)}
                          className="h-7 text-xs rounded-lg gap-1.5"
                        >
                          <RotateCcw className="size-3" />
                          {t("Retry preview")}
                        </Button>
                      </div>
                    ) : (
                      /* Interactive Calendar & Live Date Inspector Grid */
                      <div className="grid gap-4 md:grid-cols-12 items-start">
                        {/* Calendar Column */}
                        <div className="md:col-span-7 rounded-2xl border border-border/80 bg-background p-3.5 shadow-2xs space-y-3">
                          {/* Visual Legend */}
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-2 text-[11px] text-muted-foreground">
                            <span className="font-semibold text-foreground">{t("Calendar view")}</span>
                            <div className="flex items-center gap-3">
                              <span className="flex items-center gap-1.5">
                                <span className="size-2.5 rounded-full bg-primary/25 border border-primary/50" />
                                {t("Bookable")}
                              </span>
                              <span className="flex items-center gap-1.5">
                                <span className="size-2.5 rounded-full bg-muted border border-border" />
                                {t("Unavailable")}
                              </span>
                            </div>
                          </div>

                          <PartnerDateCalendar
                            month={month}
                            onMonthChange={setMonth}
                            days={previewDays}
                            loading={previewLoading}
                            onInspect={day => {
                              setInspectedDay(day);
                              setInspect(displayDate(day.date) + ": " + t(day.reason));
                            }}
                          />
                        </div>

                        {/* Live Date Inspector Column */}
                        <div className="md:col-span-5 rounded-2xl border border-border/80 bg-background p-3.5 shadow-2xs space-y-3">
                          <div className="flex items-center justify-between border-b border-border/50 pb-2">
                            <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                              <Calendar className="size-3.5 text-primary" />
                              <span>{t("Date Inspector")}</span>
                            </span>
                            {inspectedDay && (
                              <button
                                type="button"
                                onClick={() => {
                                  setInspectedDay(null);
                                  setInspect("");
                                }}
                                className="text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
                              >
                                {t("Clear")}
                              </button>
                            )}
                          </div>

                          {inspectedDay ? (
                            <div className="space-y-3 animate-in fade-in-0 duration-150">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-bold text-foreground">
                                  {displayDate(inspectedDay.date)}
                                </span>
                                <span
                                  className={
                                    "inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-bold " +
                                    (inspectedDay.bookable
                                      ? "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300"
                                      : "bg-rose-500/15 text-rose-800 dark:text-rose-300")
                                  }
                                >
                                  {inspectedDay.bookable ? t("Bookable") : t("Unavailable")}
                                </span>
                              </div>

                              <div className="rounded-xl bg-muted/40 p-2.5 text-xs text-foreground space-y-1">
                                <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
                                  {t("Evaluation Result")}
                                </span>
                                <p className="leading-relaxed font-medium">
                                  {t(inspectedDay.reason)}
                                </p>
                              </div>

                              <p className="text-[11px] text-muted-foreground leading-relaxed">
                                {inspectedDay.bookable
                                  ? t("This partner can select this date on checkout.")
                                  : t("This partner cannot book this date based on the active access rules.")}
                              </p>
                            </div>
                          ) : (
                            <div className="flex flex-col items-center justify-center p-6 text-center text-xs text-muted-foreground space-y-2 rounded-xl bg-muted/15 border border-dashed border-border/60">
                              <Calendar className="size-6 text-muted-foreground/50" />
                              <p className="font-semibold text-foreground text-xs">
                                {t("Click any date to inspect")}
                              </p>
                              <p className="text-[11px] text-muted-foreground max-w-[200px]">
                                {t("Select a day in the calendar to view its exact access status and reason for this partner.")}
                              </p>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/70 bg-muted/15 p-6 text-center space-y-2">
                    <Building2 className="size-6 text-muted-foreground/60" />
                    <p className="text-xs sm:text-sm font-semibold text-foreground">
                      {t("Select a partner to simulate their view")}
                    </p>
                    <p className="text-xs text-muted-foreground max-w-sm">
                      {t("Choose a partner above to verify that your rules and restrictions apply correctly.")}
                    </p>
                  </div>
                )}
              </div>
            )}
          </details>
        </>
      )}

      {/* ========================================================= */}
      {/* 5. AUDIT REASON AND SUBMIT FORM                           */}
      {/* ========================================================= */}
      <form
        id="product-partner-access-form"
        ref={node => {
          if (node) {
            (
              node as unknown as {
                __submitAsync: () => Promise<boolean>;
              }
            ).__submitAsync = save;
          }
        }}
        onSubmit={event => {
          event.preventDefault();
          void save();
        }}
        className="space-y-3 pt-1"
      >
        <Input
          aria-label={t("Reason for access change")}
          placeholder={t("Reason for access change (optional)")}
          value={reason}
          disabled={busy || !loaded}
          onChange={event => {
            setReason(event.target.value);
            setSaved(false);
          }}
          className="h-9 text-xs rounded-xl"
        />
        {!embedded && (
          <Button
            permission="tours.edit"
            type="submit"
            disabled={busy || !loaded}
            className="h-9 text-xs font-semibold px-4 rounded-xl"
          >
            {busy ? t("Saving…") : t("Save tour access")}
          </Button>
        )}
      </form>

      {/* Modern Error Banner */}
      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-destructive/30 bg-destructive/[0.04] p-4 text-xs space-y-2.5"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 text-destructive">
              <AlertTriangle className="size-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-foreground text-xs">
                  {t("Tour access could not be saved.")}
                </p>
                <p className="text-muted-foreground mt-0.5 text-xs">
                  {t(error)}
                </p>
                <p className="text-muted-foreground/80 mt-1 text-[11px]">
                  {t("Select partners and complete the schedule. Check that all dates are within the date limits.")}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => setReload(value => value + 1)}
                className="h-7 text-xs rounded-lg gap-1.5"
              >
                <RotateCcw className="size-3" />
                {t("Reload saved rules")}
              </Button>
              <button
                type="button"
                onClick={() => setError("")}
                aria-label={t("Dismiss error")}
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
              >
                <X className="size-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Success Banner */}
      {saved && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-50/60 p-3 text-xs text-emerald-800 dark:bg-emerald-950/20 dark:text-emerald-300"
        >
          <Check className="size-4 shrink-0 text-emerald-600" />
          <span>{t("Tour access saved.")}</span>
        </div>
      )}
    </div>
  );
}
