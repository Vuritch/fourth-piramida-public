"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Armchair,
  Check,
  LoaderCircle,
  MessageSquare,
  RotateCcw,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { T, useT } from "@/components/localization-provider";
import { fetchApiResponse as fetch, readApiData, requestErrorMessage } from "@/lib/api-fetch";
import { completeSavedCallback } from "@/lib/saved-refresh";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/access-button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { CancellationFinancialStrip } from "./cancellation-financial-strip";

type Counts = { adultCount: number; childCount: number; infantCount: number };
const ages = ["adultCount", "childCount", "infantCount"] as const;
const labels: Record<keyof Counts, string> = {
  adultCount: "Adults",
  childCount: "Children",
  infantCount: "Infants",
};

type Selection = {
  caseId: string;
  travelerKeys: string[];
  extraQuantities?: Record<string, Counts>;
};

type Context = {
  bookingId: string;
  bookingVersion: number;
  currentStatus: string;
  officialReference: string;
  serviceDate: string;
  serviceStartsAt: string;
  serviceEndsAt: string;
  canCorrectStatus: boolean;
  canRequestRestoration: boolean;
  allowedStatusTargets: string[];
  currencyCode: string;
  cases: {
    id: string;
    full: boolean;
    remainingEntitlement: string;
    remainingFee: string;
    travelers: { key: string; age: keyof Counts; ordinal: number; name?: string; ageYears?: number }[];
  }[];
  requests: {
    id: string;
    status: string;
    version: number;
    reason: string;
    decisionReason: string | null;
    expiresAt: string;
    selection: { restorations: Selection[] };
    events: { id: string; status: string; reason: string }[];
  }[];
  corrections: {
    id: string;
    reason: string;
    targetStatus: string;
    actor?: { name: string };
    before: { status: string };
    after: { restoredEntitlement?: string };
  }[];
};

type Preview = {
  bookingId: string;
  bookingVersion: number;
  previewToken: string;
  fromStatus: string;
  targetStatus: string;
  currentCounts: Counts;
  restoredCounts: Counts;
  afterCounts: Counts;
  restoredEntitlement: string;
  reversedCancellationFee: string;
  resultingTourAmount: string;
  cancellationFee: string;
  currencyCode: string;
  blockers: string[];
  canCommit: boolean;
  missing: { key: string; kind: string; title: string; passengerSlotLabel?: string }[];
  requiredWaivers: string[];
  extraOptions: { id: string; caseId: string; label: string; min: Counts; max: Counts; quantities: Counts }[];
  balanceAdjustment?: string;
  capacity?: { required: number; remaining: number | null } | null;
  settlementReviewRequired?: boolean;
  fundingSource?: "WALLET" | "COMMERCIAL_CREDIT" | string | null;
  wallet?: { requiredUsd: string; availableUsd: string | null } | null;
};

function formatGuests(counts: Counts, t: (key: string, values?: Record<string, any>) => string) {
  const parts: string[] = [];
  if (counts.adultCount > 0) {
    parts.push(`${counts.adultCount} ${counts.adultCount === 1 ? t("Adult") : t("Adults")}`);
  }
  if (counts.childCount > 0) {
    parts.push(`${counts.childCount} ${counts.childCount === 1 ? t("Child") : t("Children")}`);
  }
  if (counts.infantCount > 0) {
    parts.push(`${counts.infantCount} ${counts.infantCount === 1 ? t("Infant") : t("Infants")}`);
  }
  return parts.length > 0 ? parts.join(" · ") : t("0 Guests");
}

export function BookingRestorationReviewPanel({
  bookingId,
  restorationRequestId,
  onChanged,
}: {
  bookingId: string;
  restorationRequestId: string;
  onChanged?: () => void | Promise<void>;
}) {
  const t = useT();
  const reasonInputId = useId();
  const reasonInputRef = useRef<HTMLTextAreaElement | null>(null);
  const commandId = useRef<{ key: string; id: string }>({ key: "", id: "" });

  const [context, setContext] = useState<Context | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selections, setSelections] = useState<Selection[]>([]);
  const [waivers, setWaivers] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [invalidReason, setInvalidReason] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewKey, setPreviewKey] = useState("");
  const [retry, setRetry] = useState(0);

  // 1. Fetch Status Context
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    fetch(`/api/platform/bookings/submitted/${encodeURIComponent(bookingId)}/status-context`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(readApiData<Context>)
      .then((val) => {
        if (controller.signal.aborted) return;
        setContext(val);

        const req = val.requests.find((r) => r.id === restorationRequestId && r.status === "PENDING");
        const closing = val.cases.filter((row) => row.full).at(-1);

        let initial: Selection[] = [];
        if (req?.selection?.restorations?.length) {
          const validCaseIds = new Set(val.cases.map((c) => c.id));
          initial = req.selection.restorations
            .filter((r) => validCaseIds.has(r.caseId))
            .map((r) => {
              const matchingCase = val.cases.find((c) => c.id === r.caseId)!;
              const validKeys = new Set(matchingCase.travelers.map((t) => t.key));
              const exactMatches = r.travelerKeys.filter((k) => validKeys.has(k));
              if (exactMatches.length > 0) return { ...r, travelerKeys: exactMatches };
              const mappedByOrdinal = r.travelerKeys
                .map((k) => {
                  const m = k.match(/(\d+)$/);
                  if (m) {
                    const idx = parseInt(m[1]!, 10);
                    return matchingCase.travelers[idx]?.key;
                  }
                  return undefined;
                })
                .filter((k): k is string => Boolean(k));
              return {
                ...r,
                travelerKeys: mappedByOrdinal.length > 0 ? mappedByOrdinal : matchingCase.travelers.map((t) => t.key),
              };
            });
        }
        if (!initial.length || initial.every((s) => s.travelerKeys.length === 0)) {
          initial = val.cases
            .filter((row) => !closing || val.currentStatus !== "CANCELLED" || row.id === closing.id)
            .map((row) => ({ caseId: row.id, travelerKeys: row.travelers.map((g) => g.key) }));
        }
        if (!initial.length || initial.every((s) => s.travelerKeys.length === 0)) {
          initial = val.cases.map((row) => ({ caseId: row.id, travelerKeys: row.travelers.map((g) => g.key) }));
        }
        setSelections(initial);
      })
      .catch((cause) => {
        if (!controller.signal.aborted) {
          setError(requestErrorMessage(cause, "Unable to load restoration context."));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [bookingId, restorationRequestId]);

  const request = context?.requests.find((r) => r.id === restorationRequestId && r.status === "PENDING");
  const requestExpired = Boolean(request && Date.now() >= Date.parse(request.expiresAt));

  // 2. Fetch Status Preview
  const currentKey = JSON.stringify({
    version: context?.bookingVersion,
    selections: selections.filter((s) => s.travelerKeys.length > 0),
    waivers,
    retry,
  });

  useEffect(() => {
    if (!context || !request) return;
    const activeRestorations = selections.filter((s) => s.travelerKeys.length > 0);
    if (!activeRestorations.length) {
      setPreview(null);
      setPreviewError(null);
      return;
    }

    const controller = new AbortController();
    setPreviewLoading(true);
    setPreviewError(null);

    const payload = {
      operation: "RESTORE_GUESTS",
      targetStatus: "CONFIRMED",
      expectedVersion: context.bookingVersion,
      restorations: activeRestorations,
      waiverKeys: waivers,
    };

    fetch(`/api/platform/bookings/submitted/${encodeURIComponent(bookingId)}/status-preview`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    })
      .then(readApiData<Preview>)
      .then((data) => {
        if (controller.signal.aborted) return;
        setPreview(data);
        setPreviewKey(currentKey);
      })
      .catch((cause) => {
        if (!controller.signal.aborted) {
          setPreview(null);
          setPreviewError(requestErrorMessage(cause, "Preview calculation failed."));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setPreviewLoading(false);
      });

    return () => controller.abort();
  }, [bookingId, context, request, currentKey, selections, waivers, retry]);

  // 3. Submit Decision (APPROVE / REJECT)
  const handleDecision = useCallback(
    async (decision: "APPROVE" | "REJECT") => {
      if (!context || !request) return;

      const trimmedReason = reason.trim();
      if (trimmedReason.length < 10) {
        setInvalidReason(true);
        toast.error(t("Provide a clear reason of at least 10 characters."));
        reasonInputRef.current?.focus();
        reasonInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
      setInvalidReason(false);

      if (decision === "APPROVE" && (!preview || previewKey !== currentKey || !preview.canCommit)) {
        toast.error(t("The correction preview is invalid. Retry before saving."));
        return;
      }

      setBusy(true);
      try {
        const identity = JSON.stringify([selections, trimmedReason, decision, request.id]);
        if (commandId.current.key !== identity) {
          commandId.current = { key: identity, id: crypto.randomUUID() };
        }

        const body: Record<string, unknown> = {
          decision,
          expectedVersion: request.version,
          reason: trimmedReason,
        };

        if (decision === "APPROVE") {
          body["command"] = {
            operation: "RESTORE_GUESTS",
            targetStatus: "CONFIRMED",
            expectedVersion: context.bookingVersion,
            restorations: selections.filter((s) => s.travelerKeys.length > 0),
            previewToken: preview!.previewToken,
            waiverKeys: waivers,
            requestId: commandId.current.id,
            reason: trimmedReason,
          };
        }

        const res = await fetch(
          `/api/platform/bookings/submitted/${encodeURIComponent(bookingId)}/restoration-requests/${encodeURIComponent(
            request.id
          )}/decision`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          }
        );

        if (!res.ok) {
          const json = await res.json().catch(() => ({}));
          throw new Error(json.message || "Failed to submit restoration decision.");
        }

        toast.success(
          decision === "APPROVE"
            ? t("Restoration approved and booking reinstated.")
            : t("Restoration request rejected."),
          { title: t("Booking change saved.") }
        );

        setContext(current => current ? { ...current, requests: current.requests.filter(item => item.id !== request.id) } : current);
        if (onChanged) await completeSavedCallback(onChanged);
      } catch (err: unknown) {
        toast.error(t(requestErrorMessage(err, "Unable to record decision.")));
      } finally {
        setBusy(false);
      }
    },
    [context, request, reason, preview, previewKey, currentKey, selections, waivers, bookingId, restorationRequestId, t, onChanged]
  );

  if (loading) {
    return (
      <div className="rounded-2xl border-2 border-amber-500/40 bg-amber-500/[0.03] p-5 space-y-3 min-w-0 animate-pulse">
        <div className="flex items-center gap-2">
          <LoaderCircle className="size-4 animate-spin text-amber-600 dark:text-amber-400" />
          <p className="text-xs font-semibold text-muted-foreground"><T source="Loading restoration review details..." /></p>
        </div>
      </div>
    );
  }

  if (error && !context) {
    return (
      <div className="rounded-2xl border-2 border-destructive/30 bg-destructive/5 p-4 space-y-3 min-w-0">
        <div className="flex items-center gap-2 text-destructive text-xs font-semibold">
          <AlertCircle className="size-4 shrink-0" />
          <span>{t(error)}</span>
        </div>
      </div>
    );
  }

  if (!request) {
    return (
      <div className="rounded-2xl border border-border/60 bg-muted/10 p-4 text-xs text-muted-foreground">
        <p><T source="No pending restoration request found for this booking." /></p>
      </div>
    );
  }

  const hasBlockers = Boolean(preview?.blockers && preview.blockers.length > 0);
  const reasonValid = reason.trim().length >= 10;
  const canApprove = Boolean(preview && previewKey === currentKey && preview.canCommit && !hasBlockers);

  return (
    <div className="rounded-2xl border-2 border-amber-500/40 bg-amber-500/[0.03] p-4 sm:p-5 space-y-4 shadow-2xs min-w-0">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/20 pb-3">
        <div className="flex items-center gap-2 min-w-0">
          <span className="flex size-7 items-center justify-center rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300 shrink-0">
            <RotateCcw className="size-4" />
          </span>
          <div className="min-w-0">
            <h4 className="text-sm font-bold text-foreground truncate">
              <T source="Restoration awaiting review" />
            </h4>
            <p className="text-xs text-muted-foreground leading-snug">
              <T source="When partners request to reinstate cancelled bookings or travelers, they will appear here for commercial and capacity review." />
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Badge className="bg-amber-500/15 text-amber-900 dark:text-amber-200 border border-amber-500/30 font-bold px-2.5 py-0.5 text-xs">
            <T source="Restoration" />
          </Badge>
        </div>
      </div>

      {/* Partner Reason Quote Box */}
      {request.reason && (
        <div className="rounded-xl border border-amber-500/30 bg-card p-3.5 text-xs space-y-1.5 shadow-2xs">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-800 dark:text-amber-300 uppercase tracking-wider">
            <MessageSquare className="size-3 text-amber-600 dark:text-amber-400" />
            <T source="Partner reason for restoration:" />
          </div>
          <p className="font-medium text-foreground leading-relaxed text-xs sm:text-sm italic">
            "{request.reason}"
          </p>
        </div>
      )}

      {/* Cancelled Guests Selection Checkboxes */}
      <div className="rounded-xl border border-amber-500/30 bg-card p-3.5 space-y-3 shadow-2xs">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Users className="size-3.5 text-amber-600 dark:text-amber-400" />
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              <T source="Cancelled guests to restore" />
            </span>
          </div>
          {context && (
            <span className="text-xs font-semibold text-muted-foreground">
              {selections.reduce((sum, s) => sum + s.travelerKeys.length, 0)} <T source="selected" />
            </span>
          )}
        </div>

        <div className="space-y-2">
          {context?.cases.map((caseRow) => (
            <div key={caseRow.id} className="space-y-1.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {caseRow.travelers.map((traveler) => {
                  const isChecked = Boolean(
                    selections.find((s) => s.caseId === caseRow.id)?.travelerKeys.includes(traveler.key)
                  );
                  return (
                    <label
                      key={traveler.key}
                      className={cn(
                        "flex items-center justify-between gap-2.5 rounded-xl border p-2.5 text-xs cursor-pointer transition-colors select-none",
                        isChecked
                          ? "border-amber-500/50 bg-amber-500/10 text-foreground"
                          : "border-border/60 bg-muted/20 text-muted-foreground hover:bg-muted/40"
                      )}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          disabled={busy}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setSelections((prev) =>
                              prev.map((s) => {
                                if (s.caseId !== caseRow.id) return s;
                                return {
                                  ...s,
                                  travelerKeys: checked
                                    ? [...s.travelerKeys, traveler.key]
                                    : s.travelerKeys.filter((k) => k !== traveler.key),
                                };
                              })
                            );
                          }}
                          className="size-4 rounded accent-amber-500 cursor-pointer"
                        />
                        <span className="font-semibold truncate">
                          {traveler.name || <T source={"{value0} {value1}"} values={{ value0: (t(labels[traveler.age])), value1: (traveler.ordinal + 1) }} />}
                        </span>
                      </div>
                      <Badge variant="outline" className="text-[10px] font-mono shrink-0">
                        {t(labels[traveler.age])}
                      </Badge>
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Extra Services Quantities (if ambiguous extras require age assignment) */}
      {preview?.extraOptions && preview.extraOptions.length > 0 && (
        <div className="rounded-xl border border-amber-500/30 bg-card p-3 space-y-2.5 shadow-2xs">
          <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            <T source="Extra services quantities" />
          </p>
          <div className="space-y-2">
            {preview.extraOptions.map((opt) => (
              <div key={opt.id} className="flex flex-wrap items-center justify-between gap-2 text-xs border rounded-lg p-2">
                <span className="font-semibold">{t(opt.label)}</span>
                <div className="flex items-center gap-2">
                  {ages.map((age) => (
                    <label key={age} className="flex items-center gap-1 text-[11px]">
                      <span className="text-muted-foreground">{t(labels[age])}:</span>
                      <Input
                        type="number"
                        min={opt.min[age]}
                        max={opt.max[age]}
                        defaultValue={opt.quantities[age]}
                        disabled={busy}
                        className="h-6 w-14 text-center text-xs p-0 font-mono"
                        onChange={(e) => {
                          const val = e.target.valueAsNumber || 0;
                          setSelections((prev) =>
                            prev.map((s) =>
                              s.caseId === opt.caseId
                                ? {
                                    ...s,
                                    extraQuantities: {
                                      ...s.extraQuantities,
                                      [opt.id]: {
                                        ...(s.extraQuantities?.[opt.id] ?? opt.quantities),
                                        [age]: val,
                                      },
                                    },
                                  }
                                : s
                            )
                          );
                        }}
                      />
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Required Document Waivers (if departed booking requires explicit waiver) */}
      {preview?.requiredWaivers && preview.requiredWaivers.length > 0 && (
        <div className="rounded-xl border border-amber-500/30 bg-card p-3 space-y-2 shadow-2xs">
          <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            <T source="Document requirement waivers" />
          </p>
          {preview.requiredWaivers.map((waiverKey) => {
            const waived = waivers.includes(waiverKey);
            return (
              <label
                key={waiverKey}
                className="flex items-center gap-2 text-xs font-semibold p-2 border rounded-lg bg-amber-500/5 cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={waived}
                  disabled={busy}
                  onChange={(e) => {
                    setWaivers((old) =>
                      e.target.checked ? [...old, waiverKey] : old.filter((k) => k !== waiverKey)
                    );
                  }}
                  className="size-4 rounded accent-amber-500 cursor-pointer"
                />
                <span><T source="Explicitly waive this required document" /></span>
              </label>
            );
          })}
        </div>
      )}

      {/* Operational Completion Settlement Notice */}
      {preview?.settlementReviewRequired && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-900 dark:text-amber-200 leading-relaxed shadow-2xs">
          <T source="Operational completion will be saved. The restored tour settlement must be reviewed and posted separately." />
        </div>
      )}

      {/* Preview Error Alert */}
      {previewError && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="size-4 shrink-0" />
            <span className="truncate">{t(previewError)}</span>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setRetry((n) => n + 1)}
            className="h-7 text-xs rounded-lg shrink-0 cursor-pointer"
          >
            <T source="Retry preview" />
          </Button>
        </div>
      )}

      {/* Action Required Blockers Alert (Validation UX) */}
      {hasBlockers && (
        <div role="alert" className="rounded-xl border-2 border-amber-500/50 bg-amber-500/10 p-3.5 text-xs space-y-1.5 shadow-2xs">
          <div className="flex items-center gap-1.5 font-bold text-amber-900 dark:text-amber-200">
            <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span><T source="Action required before confirmation:" /></span>
          </div>
          <ul className="space-y-1 pl-5 list-disc text-amber-950 dark:text-amber-100 font-medium">
            {preview!.blockers.map((blocker, idx) => (
              <li key={`blocker-${idx}`}>{t(blocker)}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Live Financial Review Impact */}
      {preview && previewKey === currentKey && (
        <div className="rounded-xl border border-border/70 bg-card p-3.5 space-y-3 shadow-2xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <Sparkles className="size-3.5 text-[#d4af37]" />
              <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <T source="Reviewed impact" />
              </p>
            </div>
            {preview.canCommit && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-800 dark:text-emerald-300">
                <Check className="size-3" />
                <T source="Reconciled" />
              </span>
            )}
          </div>

          <CancellationFinancialStrip
            mode="RESTORATION"
            tourAmount={preview.restoredEntitlement}
            feeAmount={preview.reversedCancellationFee}
            refundAmount={preview.resultingTourAmount}
            currency={preview.currencyCode}
            fundingSource={preview.fundingSource ?? (preview.wallet ? "WALLET" : "COMMERCIAL_CREDIT")}
            className="bg-muted/20 border-border/60"
          />

          {/* Party and Capacity Details */}
          <div
            className={cn(
              "grid gap-2 pt-2 border-t border-border/50",
              preview.capacity ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1"
            )}
          >
            {/* 1. Resulting Guests */}
            <div className="rounded-xl border border-border/60 bg-muted/20 p-2.5 flex items-center gap-2.5">
              <div className="size-7 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <Users className="size-3.5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                  <T source="Resulting Guests" />
                </span>
                <span className="font-semibold text-xs text-foreground block">
                  {formatGuests(preview.restoredCounts, t)}
                </span>
              </div>
            </div>

            {/* 2. Seat Capacity */}
            {preview.capacity && (
              <div className="rounded-xl border border-border/60 bg-muted/20 p-2.5 flex items-center gap-2.5">
                <div className="size-7 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <Armchair className="size-3.5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                    <T source="Seat Capacity" />
                  </span>
                  <div className="flex items-center gap-1.5 text-xs">
                    <span className="font-semibold text-foreground">
                      {preview.capacity.required} {preview.capacity.required === 1 ? t("Seat") : t("Seats")}
                    </span>
                    <span className="text-muted-foreground font-normal">·</span>
                    <span className="text-emerald-700 dark:text-emerald-400 font-medium text-[11px] truncate">
                      {preview.capacity.remaining === null
                        ? t("Unlimited")
                        : t("{count} available", { count: preview.capacity.remaining })}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Projected Balance Change */}
          {preview.balanceAdjustment && (
            <div className="flex items-center justify-between text-xs text-muted-foreground border-t border-border/40 pt-1">
              <span><T source="Projected change in booking balance:" /></span>
              <span className="font-mono font-bold text-foreground">
                {preview.balanceAdjustment} {preview.currencyCode}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Admin Decision Justification Note */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <label htmlFor={reasonInputId} className="font-bold text-foreground flex items-center gap-1">
            <T source="Correction reason" /> <span className="text-destructive">*</span>
            {!reasonValid && (
              <span className="text-[11px] font-normal text-muted-foreground">
                (<T source="min 10 characters" />)
              </span>
            )}
          </label>
          <span
            className={cn(
              "font-mono text-[10px]",
              reasonValid
                ? "text-emerald-600 dark:text-emerald-400 font-semibold"
                : "text-muted-foreground"
            )}
          >
            {reason.trim().length} / 1000
          </span>
        </div>
        <textarea
          id={reasonInputId}
          ref={reasonInputRef}
          rows={2}
          maxLength={1000}
          value={reason}
          disabled={busy}
          aria-invalid={invalidReason}
          placeholder={t("Enter decision justification (required, minimum 10 characters)...")}
          onChange={(e) => {
            setReason(e.target.value);
            if (invalidReason && e.target.value.trim().length >= 10) setInvalidReason(false);
          }}
          className={cn(
            "w-full rounded-xl border bg-card p-2.5 text-xs font-medium placeholder:text-muted-foreground/60 focus:outline-none resize-none shadow-2xs transition-colors",
            invalidReason
              ? "border-destructive focus:ring-2 focus:ring-destructive/30"
              : "border-border/70 focus:ring-2 focus:ring-amber-500/30"
          )}
        />
      </div>

      {/* Action Buttons & Feedback */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1 border-t border-border/40">
        <div className="text-xs">
          {!canApprove && preview && !previewLoading && (
            <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400 flex items-center gap-1">
              <AlertCircle className="size-3" />
              {hasBlockers ? <T source="Resolve action items above to enable approval." /> : <T source="Preview reconciliation required." />}
            </span>
          )}
          {canApprove && !reasonValid && (
            <span className="text-[11px] font-medium text-muted-foreground">
              <T source="Type at least 10 characters in the reason to approve." />
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy || requestExpired}
            onClick={() => void handleDecision("REJECT")}
            className="h-8.5 px-3.5 text-xs font-semibold gap-1 text-rose-600 hover:text-rose-700 hover:bg-rose-500/10 border-rose-300 dark:border-rose-900/50 cursor-pointer"
          >
            {busy ? <LoaderCircle className="size-3 animate-spin mr-1" /> : <X className="size-3.5 mr-0.5" />}
            <T source="Reject request" />
          </Button>

          <Button
            type="button"
            size="sm"
            disabled={busy || requestExpired || !preview || previewLoading || !preview.canCommit || hasBlockers}
            onClick={() => void handleDecision("APPROVE")}
            className={cn(
              "h-8.5 px-4 text-xs font-bold gap-1 transition-all shadow-xs cursor-pointer",
              canApprove && reasonValid
                ? "bg-emerald-700 hover:bg-emerald-800 text-white"
                : "bg-emerald-700/60 text-white/90 cursor-pointer"
            )}
          >
            {busy ? <LoaderCircle className="size-3 animate-spin mr-1" /> : <Check className="size-3.5 mr-0.5" />}
            <T source="Approve restoration" />
          </Button>
        </div>
      </div>
    </div>
  );
}
