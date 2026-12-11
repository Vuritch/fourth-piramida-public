"use client";
import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  History,
  Lock,
  LoaderCircle,
  MessageSquare,
  RotateCcw,
  Sparkles,
  User,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/access-button";
import { useChat } from "@/components/chat-provider";
import {
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogRoot,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { T, useT } from "@/components/localization-provider";
import { localizedCode } from "@/components/localized-code";
import { requestErrorMessage, ApiRequestError, apiFetch } from "@/lib/api-fetch";
import { displayDate } from "@/lib/date-display";
import { CancellationFinancialStrip } from "./cancellation-financial-strip";
import { StatusBeacon } from "@/components/ui/status-beacon";
import { CancellationFeeControls, type FeeMode } from "./cancellation-fee-controls";
import { cn } from "@/lib/utils";

type Counts = { adultCount: number; childCount: number; infantCount: number };
const ages = ["adultCount", "childCount", "infantCount"] as const;
const labels = { adultCount: "Adults", childCount: "Children", infantCount: "Infants" };
const singularLabels = { adultCount: "Adult", childCount: "Child", infantCount: "Infant" };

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
type Selection = { caseId: string; travelerKeys: string[]; extraQuantities?: Record<string, Counts> };
type Reopening = {
  id: string;
  status: string;
  version: number;
  reason: string;
  decisionReason: string | null;
  expiresAt: string;
  selection: { restorations: Selection[] };
  events: { id: string; status: string; reason: string }[];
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
    travelers: { key: string; age: keyof Counts; name?: string }[];
  }[];
  requests: Reopening[];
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
  cancellationEntitlement?: string;
  cancellationPolicyFee?: string;
  currencyCode: string;
  blockers: string[];
  canCommit: boolean;
  missing: { key: string; kind: string; title: string; passengerSlotLabel?: string }[];
  requiredWaivers: string[];
  extraOptions: { id: string; caseId: string; label: string; min: Counts; max: Counts; quantities: Counts }[];
  balanceAdjustment?: string;
  projectedBalance?: string;
  settlementReviewRequired?: boolean;
  supersededAmendments?: number;
  pendingRestorationRequests?: number;
  capacity: { required: number; remaining: number | null } | null;
  wallet: { requiredUsd: string; availableUsd: string | null } | null;
  fundingSource?: "WALLET" | "COMMERCIAL_CREDIT" | string | null;
};

export function BookingStatusCorrectionDialog({
  bookingId,
  mode,
  onClose,
  onCloseAll,
  onChanged,
  restorationRequestId,
}: {
  bookingId: string;
  mode: "platform" | "partner";
  onClose: () => void;
  onCloseAll?: () => void;
  onChanged?: (() => void | Promise<void>) | undefined;
  restorationRequestId?: string | undefined;
}) {
  const translateUi = useT();
  const chat = useChat();
  const t = useT(),
    base = `/api/${mode}/bookings/submitted/${encodeURIComponent(bookingId)}`;
  const [context, setContext] = useState<Context | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false);
  const [operation, setOperation] = useState("CHANGE_STATUS"),
    [target, setTarget] = useState("CANCELLED"),
    [selections, setSelections] = useState<Selection[]>([]);
  const [reason, setReason] = useState(""),
    [feeMode, setFeeMode] = useState<FeeMode>("POLICY"),
    [feeValue, setFeeValue] = useState("");
  const [ageFees, setAgeFees] = useState({ adultFeeUsd: "0.00", childFeeUsd: "0.00", infantFeeUsd: "0.00" });
  const [waivers, setWaivers] = useState<string[]>([]),
    [preview, setPreview] = useState<Preview | null>(null),
    [previewKey, setPreviewKey] = useState("");
  const [error, setError] = useState(""),
    [previewError, setPreviewError] = useState(""),
    [notice, setNotice] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const reasonInputRef = useRef<HTMLTextAreaElement | null>(null);
  const [reloadKey, setReloadKey] = useState(0),
    [retry, setRetry] = useState(0),
    [needsReload, setNeedsReload] = useState(false);
  const [requestId, setRequestId] = useState(restorationRequestId ?? ""),
    [now, setNow] = useState(Date.now());
  const saving = useRef(false),
    mounted = useRef(true),
    returnFocus = useRef(typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null));
  const commandId = useRef({ key: "", id: "" }),
    savedRefresh = useRef(false);

  useEffect(() => {
    mounted.current = true;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      mounted.current = false;
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void apiFetch<Context>(`${base}/status-context`, { signal: controller.signal })
      .then((value) => {
        if (
          !value ||
          value.bookingId !== bookingId ||
          !Number.isInteger(value.bookingVersion) ||
          !Array.isArray(value.cases) ||
          !value.cases.every(
            (row) =>
              row &&
              typeof row.id === "string" &&
              Array.isArray(row.travelers) &&
              row.travelers.every((g) => typeof g.key === "string" && ages.includes(g.age))
          ) ||
          !Array.isArray(value.requests) ||
          !Array.isArray(value.allowedStatusTargets) ||
          !Array.isArray(value.corrections)
        )
          throw new Error("The correction context is invalid. Reload before continuing.");
        if (controller.signal.aborted) return;
        setContext(value);
        setNeedsReload(false);
        setWaivers([]);
        setPreview(null);
        setPreviewKey("");
        const request = value.requests.find(
          (row) => row.status === "PENDING" && (mode === "partner" || row.id === (restorationRequestId ?? requestId))
        );
        const restore = mode === "partner" || value.currentStatus === "CANCELLED" || Boolean(request);
        setOperation(restore ? "RESTORE_GUESTS" : "CHANGE_STATUS");
        const validChangeTargets = value.allowedStatusTargets.filter((s) => s !== value.currentStatus);
        const defaultChangeTarget =
          validChangeTargets[0] ??
          (value.currentStatus === "CANCELLED"
            ? Date.now() >= Date.parse(value.serviceEndsAt)
              ? "COMPLETED"
              : "CONFIRMED"
            : "CANCELLED");
        setTarget(
          restore
            ? Date.now() >= Date.parse(value.serviceEndsAt)
              ? "COMPLETED"
              : "CONFIRMED"
            : defaultChangeTarget
        );
        const closing = value.cases.filter((row) => row.full).at(-1);
        let initialSelections: Selection[] = [];
        if (request?.selection?.restorations?.length) {
          const validCaseIds = new Set(value.cases.map((c) => c.id));
          initialSelections = request.selection.restorations
            .filter((r) => validCaseIds.has(r.caseId))
            .map((r) => {
              const matchingCase = value.cases.find((c) => c.id === r.caseId)!;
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
        if (!initialSelections.length) {
          initialSelections = value.cases
            .filter((row) => !closing || value.currentStatus !== "CANCELLED" || row.id === closing.id)
            .map((row) => ({ caseId: row.id, travelerKeys: row.travelers.map((g) => g.key) }));
        }
        setSelections(initialSelections);
        if (request) setRequestId(request.id);
      })
      .catch((cause) => {
        if (!controller.signal.aborted)
          setError(requestErrorMessage(cause, "Unable to load status correction details."));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [base, bookingId, mode, reloadKey, restorationRequestId]);

  const request = context?.requests.find((row) => row.id === requestId && row.status === "PENDING");
  const closedRequest = context?.requests.find((row) => row.id === requestId && row.status !== "PENDING");
  const partnerClosed = mode === "partner" && Boolean(context && now >= Date.parse(context.serviceStartsAt));
  const requestExpired = Boolean(request && now >= Date.parse(request.expiresAt));
  const owner = mode === "platform" && context?.canCorrectStatus;
  const restorationNeeded = operation === "RESTORE_GUESTS" || (context?.currentStatus === "CANCELLED" && target !== "CANCELLED");
  const fee = {
    mode: feeMode,
    ...(["FIXED", "PERCENTAGE", "CUSTOM", "REDUCTION"].includes(feeMode) ? { value: feeValue } : {}),
    ...(feeMode === "AGE_FEES" ? ageFees : {}),
  };
  const fields = {
    operation: restorationNeeded ? "RESTORE_GUESTS" : "CHANGE_STATUS",
    targetStatus: target,
    expectedVersion: context?.bookingVersion,
    ...(restorationNeeded ? { restorations: selections.filter((row) => row.travelerKeys.length) } : {}),
    ...(waivers.length ? { waiverKeys: waivers } : {}),
    ...(target === "CANCELLED" ? { fee } : {}),
  };
  const key = JSON.stringify(fields);

  useEffect(() => {
    if (context && operation === "CHANGE_STATUS" && target === context.currentStatus) {
      const validTarget = context.allowedStatusTargets.find((s) => s !== context.currentStatus);
      if (validTarget) {
        setTarget(validTarget);
      }
    }
  }, [context, operation, target]);

  useEffect(() => {
    setPreviewKey("");
    setPreviewError("");
    if (
      !context ||
      loading ||
      needsReload ||
      partnerClosed ||
      requestExpired ||
      closedRequest ||
      (operation === "CHANGE_STATUS" && target === context.currentStatus) ||
      (restorationNeeded && !selections.some((row) => row.travelerKeys.length)) ||
      (mode === "platform" && !owner) ||
      (mode === "partner" && !context.canRequestRestoration) ||
      (request && mode === "partner")
    )
      return;
    const controller = new AbortController(),
      timer = setTimeout(() => {
        void apiFetch<Preview>(`${base}/status-preview`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: key,
          signal: controller.signal,
        })
          .then((value) => {
            if (
              !value ||
              value.bookingId !== bookingId ||
              value.bookingVersion !== context.bookingVersion ||
              typeof value.previewToken !== "string" ||
              !Array.isArray(value.blockers) ||
              typeof value.canCommit !== "boolean" ||
              !Array.isArray(value.extraOptions) ||
              !Array.isArray(value.missing) ||
              !Array.isArray(value.requiredWaivers) ||
              ![value.restoredEntitlement, value.reversedCancellationFee, value.cancellationFee, value.resultingTourAmount].every(
                (amount) => typeof amount === "string" && /^\d+\.\d{2}$/.test(amount)
              )
            )
              throw new Error("The correction preview is invalid. Retry before saving.");
            if (!controller.signal.aborted) {
              setPreview(value);
              setPreviewKey(key);
            }
          })
          .catch((cause) => {
            if (!controller.signal.aborted)
              setPreviewError(requestErrorMessage(cause, "Unable to calculate correction impact."));
          });
      }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    key,
    base,
    bookingId,
    context,
    loading,
    needsReload,
    partnerClosed,
    requestExpired,
    closedRequest,
    restorationNeeded,
    mode,
    owner,
    retry,
  ]);

  async function refreshAfterSave() {
    try {
      await onChanged?.();
      if (mounted.current) {
        savedRefresh.current = false;
        setError("");
        setReloadKey((n) => n + 1);
      }
    } catch {
      savedRefresh.current = true;
      if (mounted.current) {
        setNeedsReload(true);
        setError("The change was saved, but booking data could not refresh. Retry refresh.");
      }
    }
  }

  async function save(action: "SAVE" | "REJECT" | "WITHDRAW" = "SAVE", item = request) {
    setValidationError(null);
    if (saving.current || loading || needsReload || !context) return;
    if (action !== "WITHDRAW" && (reason.trim().length < 10 || reason.length > 1000)) {
      setValidationError(t("Provide a clear reason of at least 10 characters."));
      reasonInputRef.current?.focus();
      reasonInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (action === "SAVE" && (!preview || previewKey !== key || !preview.canCommit || partnerClosed || requestExpired))
      return;
    saving.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const identity = JSON.stringify([fields, reason, action, item?.id]);
      if (commandId.current.key !== identity) commandId.current = { key: identity, id: crypto.randomUUID() };
      const command = {
        ...fields,
        requestId: commandId.current.id,
        reason: reason.trim(),
        previewToken: preview?.previewToken,
      };
      let suffix = mode === "partner" ? "restoration-requests" : "status-corrections",
        body: unknown = command;
      if (item) {
        suffix = `restoration-requests/${encodeURIComponent(item.id)}/${action === "WITHDRAW" ? "withdraw" : "decision"}`;
        body =
          action === "WITHDRAW"
            ? { expectedVersion: item.version }
            : {
                decision: action === "REJECT" ? "REJECT" : "APPROVE",
                expectedVersion: item.version,
                reason: reason.trim(),
                ...(action === "SAVE" ? { command } : {}),
              };
      }
      const result = await apiFetch<{ id: string; status?: string; operation?: string }>(`${base}/${suffix}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (
        !result ||
        typeof result.id !== "string" ||
        !(typeof result.operation === "string" || ["PENDING", "WITHDRAWN", "REJECTED"].includes(result.status ?? ""))
      ) {
        setNeedsReload(true);
        throw new Error("The service returned an unexpected response. Reload to check whether the change was saved.");
      }
      if (!mounted.current) return;
      setNotice("Booking change saved.");
      setReason("");
      setRequestId("");
      await refreshAfterSave();
    } catch (cause) {
      if (mounted.current) {
        const msg = requestErrorMessage(cause, "Unable to save booking correction.");
        const lower = msg.toLowerCase();
        if (lower.includes("reason") || lower.includes("character") || lower.includes("explain") || lower.includes("waiver")) {
          setValidationError(msg);
          reasonInputRef.current?.focus();
          reasonInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
        } else {
          if (cause instanceof ApiRequestError && cause.status === 409) setNeedsReload(true);
          setError(msg);
        }
      }
    } finally {
      saving.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  function toggle(caseId: string, travelerKey: string, checked: boolean) {
    setWaivers([]);
    setSelections((old) => {
      const existing = old.find((row) => row.caseId === caseId) ?? { caseId, travelerKeys: [] };
      return [
        ...old.filter((row) => row.caseId !== caseId),
        {
          caseId,
          travelerKeys: checked
            ? [...existing.travelerKeys, travelerKey]
            : existing.travelerKeys.filter((k) => k !== travelerKey),
        },
      ];
    });
  }

  const actionable = Boolean(owner || context?.canRequestRestoration) && !partnerClosed && !requestExpired && !closedRequest;

  const handleOpenChat = () => {
    const reference = context?.officialReference ?? bookingId;
    const dateStr = displayDate(context?.serviceDate ?? "");
    const message = `Hello Support, I need an administrative correction for booking ${reference} (${dateStr}). Self-service restoration closed at tour departure. Please assist with reviewing passenger capacity and restoring cancelled guests.`;

    if (chat) {
      const closeTarget = onCloseAll ?? onClose;
      closeTarget();
      void chat.openWithDraft(message);
    } else {
      const subject = encodeURIComponent(`Restoration request for ${reference}`);
      const body = encodeURIComponent(message);
      window.location.href = `mailto:admin@example.com?subject=${subject}&body=${body}`;
    }
  };


  return (
    <DialogRoot
      open
      onOpenChange={(open) => {
        if (!open && !saving.current) onClose();
      }}
    >
      <DialogContent
        className="max-w-2xl"
        showClose={!busy}
        onEscapeKeyDown={(event) => {
          if (busy) event.preventDefault();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          requestAnimationFrame(() => {
            if (returnFocus.current?.isConnected) returnFocus.current.focus();
          });
        }}
      >
        <DialogHeader className="pe-14">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <DialogTitle>
              <T
                source={
                  mode === "partner"
                    ? partnerClosed
                      ? "Cancelled guests & restoration status"
                      : "Request guest restoration"
                    : "Booking status & restoration"
                }
              />
            </DialogTitle>
            {context && (
              <div className="flex items-center gap-1.5 text-xs">
                <span className="text-muted-foreground text-[11px] font-medium">
                  <T source="Current status" />:
                </span>
                <span
                  className={cn(
                    "inline-flex items-center px-2 py-0.5 rounded-full font-semibold text-[11px] tracking-wide",
                    context.currentStatus === "CANCELLED"
                      ? "bg-rose-500/10 text-rose-800 dark:text-rose-200 border border-rose-200 dark:border-rose-900/50"
                      : context.currentStatus === "COMPLETED"
                      ? "bg-indigo-500/10 text-indigo-800 dark:text-indigo-200 border border-indigo-200 dark:border-indigo-900/50"
                      : "bg-emerald-500/10 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-900/50"
                  )}
                >
                  {localizedCode(context.currentStatus, t)}
                </span>
              </div>
            )}
          </div>
          <DialogDescription>
            {context?.officialReference ?? bookingId}
            {context?.serviceDate && (
              <>
                {" "}· <bdi dir="ltr">{displayDate(context.serviceDate)}</bdi>
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-3.5">
          {loading && (
            <div role="status" className="flex items-center gap-2.5 text-xs text-muted-foreground py-2">
              <LoaderCircle className="size-4 animate-spin text-primary" />
              <T source="Loading correction details…" />
            </div>
          )}

          {/* Alerts & Notifications */}
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive"
            >
              <AlertCircle className="size-4 shrink-0 mt-0.5" />
              <div className="flex-1 space-y-1.5">
                <p>{t(error)}</p>
                {savedRefresh.current ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      void refreshAfterSave();
                    }}
                    className="h-7 text-xs rounded-lg"
                  >
                    <T source="Retry refresh" />
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      setRequestId("");
                      setReloadKey((n) => n + 1);
                    }}
                    className="h-7 text-xs rounded-lg gap-1.5"
                  >
                    <RotateCcw className="size-3" />
                    <T source="Reload current values" />
                  </Button>
                )}
              </div>
            </div>
          )}

          {notice && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-xl border border-emerald-200 dark:border-emerald-900/40 bg-emerald-50/50 dark:bg-emerald-950/20 p-3 text-xs text-emerald-700 dark:text-emerald-300"
            >
              <Check className="size-4 shrink-0" />
              <span>{t(notice)}</span>
            </div>
          )}

          {partnerClosed && (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200"
            >
              <Clock className="size-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <div className="space-y-1">
                <p className="font-semibold">
                  <T source="Restoration requests close when the tour time slot starts. Contact Admin for a correction." />
                </p>
                <p className="text-[11px] text-amber-700/90 dark:text-amber-300/90">
                  <T source="Self-service restoration is no longer available because the tour start time has passed. Please contact platform administration to request an override." />
                </p>
              </div>
            </div>
          )}

          {requestExpired && (
            <div
              role="alert"
              className="flex items-center gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive"
            >
              <AlertCircle className="size-4 shrink-0" />
              <T source="This request expired when the tour time slot started. Admin must initiate a separate correction." />
            </div>
          )}

          {closedRequest && (
            <div role="status" className="rounded-xl border border-border/70 bg-card p-3 text-xs space-y-2">
              <p className="font-semibold">
                {localizedCode(closedRequest.status, t)} · {closedRequest.decisionReason}
              </p>
              {owner && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setRequestId("")}
                  className="h-7 text-xs rounded-lg"
                >
                  <T source="Start separate correction" />
                </Button>
              )}
            </div>
          )}

          {request && (
            <div className="rounded-2xl border-2 border-amber-500/40 bg-amber-500/[0.04] p-4 sm:p-4.5 space-y-3 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/20 pb-2.5">
                <div className="flex items-center gap-2">
                  <span className="flex size-7 items-center justify-center rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300">
                    <RotateCcw className="size-3.5" />
                  </span>
                  <div>
                    <h4 className="text-xs font-bold text-foreground">
                      <T source="Restoration awaiting review" />
                    </h4>
                    <p className="text-[11px] text-muted-foreground">
                      <T source="Submitted for Platform Admin review and capacity verification." />
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-900 dark:text-amber-200 border border-amber-500/30">
                  <StatusBeacon status="amber" size="sm" ping={true} />
                  <T source="Pending Review" />
                </span>
              </div>

              {request.reason && (
                <div className="rounded-xl border border-amber-500/30 bg-card p-3 text-xs space-y-1 shadow-2xs">
                  <div className="flex items-center gap-1.5 font-bold text-amber-800 dark:text-amber-300 uppercase tracking-wider text-[10px]">
                    <MessageSquare className="size-3 text-amber-600 dark:text-amber-400" />
                    <T source="Partner reason for restoration:" />
                  </div>
                  <p className="italic text-foreground leading-relaxed text-xs">"{request.reason}"</p>
                </div>
              )}

              {mode === "partner" && now < Date.parse(request.expiresAt) && (
                <div className="pt-1 border-t border-amber-500/20">
                  <p className="text-[11px] text-muted-foreground">
                    <T source="You can withdraw this request anytime before the tour starts using the request history below." />
                  </p>
                </div>
              )}
            </div>
          )}

          <fieldset
            disabled={busy || loading || needsReload || !actionable || (mode === "partner" && Boolean(request))}
            className="space-y-4 disabled:opacity-60"
          >
            {/* Owner: Action Selection & New Status */}
            {owner && !request && (
              <div
                className={cn(
                  "grid gap-3",
                  operation === "CHANGE_STATUS" ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1"
                )}
              >
                <label className="space-y-1 text-xs">
                  <span className="text-xs font-semibold text-foreground">
                    <T source="Action" />
                  </span>
                  <Select
                    aria-label={t("Correction action")}
                    value={operation}
                    onChange={(event) => {
                      const op = event.target.value;
                      setOperation(op);
                      setWaivers([]);
                      if (op === "RESTORE_GUESTS") {
                        setTarget(now >= Date.parse(context!.serviceEndsAt) ? "COMPLETED" : "CONFIRMED");
                      } else if (op === "CHANGE_STATUS") {
                        const validTargets = context?.allowedStatusTargets.filter((s) => s !== context.currentStatus) ?? [];
                        setTarget(validTargets[0] ?? (context?.currentStatus === "CANCELLED" ? (now >= Date.parse(context.serviceEndsAt) ? "COMPLETED" : "CONFIRMED") : "CANCELLED"));
                      }
                    }}
                    className="h-9 text-xs rounded-lg"
                  >
                    <option value="CHANGE_STATUS">{t("Change booking status")}</option>
                    {Boolean(context?.cases.length) && (
                      <option value="RESTORE_GUESTS">{t("Restore cancelled guests")}</option>
                    )}
                  </Select>
                </label>

                {operation === "CHANGE_STATUS" && (
                  <label className="space-y-1 text-xs">
                    <span className="text-xs font-semibold text-foreground">
                      <T source="New status" />
                    </span>
                    <Select
                      aria-label={t("New status")}
                      value={target}
                      onChange={(event) => {
                        setTarget(event.target.value);
                        setWaivers([]);
                      }}
                      className="h-9 text-xs rounded-lg"
                    >
                      {context?.allowedStatusTargets
                        .filter((value) => operation !== "CHANGE_STATUS" || value !== context.currentStatus)
                        .map((value) => (
                          <option key={value} value={value}>
                            {localizedCode(value, t)}
                          </option>
                        ))}
                    </Select>
                  </label>
                )}
              </div>
            )}

            {/* Cancelled Guests to Restore */}
            {restorationNeeded && (
              <div className="space-y-2.5">
                {context?.cases.map((item) => {
                  const caseSelection = selections.find((r) => r.caseId === item.id);
                  const allSelected = item.travelers.every((g) => caseSelection?.travelerKeys.includes(g.key));

                  return (
                    <div key={item.id} className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                            <T source="Cancelled guests to restore" />
                          </p>
                          <span className="text-xs font-medium text-muted-foreground">
                            · <T source="Original value" />: <span className="font-mono">{item.remainingEntitlement} {context.currencyCode}</span>
                          </span>
                        </div>
                        {!request && actionable && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={busy}
                            onClick={() => {
                              setWaivers([]);
                              setSelections((old) => [
                                ...old.filter((r) => r.caseId !== item.id),
                                { caseId: item.id, travelerKeys: allSelected ? [] : item.travelers.map((g) => g.key) },
                              ]);
                            }}
                            className="h-6 px-2 text-[11px] font-medium text-primary hover:text-primary hover:bg-primary/10"
                          >
                            {allSelected ? <T source="Deselect all" /> : <T source="Select all" />}
                          </Button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {item.travelers.map((guest, index) => {
                          const isChecked = selections.some(
                            (row) => row.caseId === item.id && row.travelerKeys.includes(guest.key)
                          );
                          const isAdult = guest.age === "adultCount";
                          const isChild = guest.age === "childCount";

                          return (
                            <label
                              key={guest.key}
                              className={cn(
                                "flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl border transition-all cursor-pointer select-none text-xs",
                                !actionable
                                  ? "border-border/70 bg-muted/25 cursor-default opacity-85 select-none"
                                  : isChecked
                                  ? "border-primary/40 bg-primary/5 shadow-2xs cursor-pointer select-none"
                                  : "border-border/60 bg-muted/10 hover:border-border hover:bg-muted/20 cursor-pointer select-none",
                                Boolean(request) && "cursor-default opacity-85"
                              )}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div
                                  className={cn(
                                    "size-7 rounded-lg flex items-center justify-center shrink-0 transition-colors",
                                    isChecked
                                      ? "bg-primary/15 text-primary"
                                      : "bg-muted text-muted-foreground"
                                  )}
                                  aria-hidden="true"
                                >
                                  {isAdult ? (
                                    <User className="size-3.5" aria-hidden="true" />
                                  ) : isChild ? (
                                    <UserCheck className="size-3.5" aria-hidden="true" />
                                  ) : (
                                    <Users className="size-3.5" aria-hidden="true" />
                                  )}
                                </div>
                                <div className="min-w-0 truncate">
                                  <span className="font-medium truncate block leading-tight">
                                    {guest.name ?? <T source={"{value0} {value1}"} values={{ value0: (t(singularLabels[guest.age])), value1: (index + 1) }} />}
                                  </span>
                                  {guest.name && (
                                    <span
                                      className="text-[11px] text-muted-foreground leading-tight block"
                                      aria-hidden="true"
                                    >
                                      {t(singularLabels[guest.age])}
                                    </span>
                                  )}
                                </div>
                              </div>
                              {actionable ? (
                                <input
                                  type="checkbox"
                                  disabled={Boolean(request)}
                                  checked={isChecked}
                                  onChange={(event) => toggle(item.id, guest.key, event.target.checked)}
                                  className="size-4 rounded border-border text-primary focus:ring-primary shrink-0 cursor-pointer"
                                />
                              ) : (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold bg-rose-500/10 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-900/40 shrink-0">
                                  <T source="Cancelled" />
                                </span>
                              )}
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}

                {!context?.cases.length && (
                  <p className="text-xs text-muted-foreground py-2 text-center">
                    <T source="No cancelled guests remain available for restoration." />
                  </p>
                )}
              </div>
            )}

            {/* Owner: Fee Method when changing to Cancelled */}
            {target === "CANCELLED" && owner && (
              <div className="space-y-2 rounded-xl border border-border/60 bg-muted/10 p-3">
                <CancellationFeeControls
                  feeMode={feeMode}
                  onChangeFeeMode={setFeeMode}
                  feeValue={feeValue}
                  onChangeFeeValue={setFeeValue}
                  ageFees={ageFees}
                  onChangeAgeFees={setAgeFees}
                  entitlement={Number(preview?.cancellationEntitlement ?? 0)}
                  policyFee={Number(preview?.cancellationPolicyFee ?? 0)}
                  reviewedFee={previewKey === key ? preview?.cancellationFee ?? null : null}
                  reviewError={previewError}
                  isReviewLoading={previewKey !== key}
                  currencyCode={preview?.currencyCode ?? context?.currencyCode ?? "USD"}
                  travelerCounts={preview?.afterCounts}
                  disabled={busy}
                  selectAriaLabel={t("Cancellation fee method")}
                  inputAriaLabel={t("Fee value")}
                />
              </div>
            )}

            {/* Extra Options Selection */}
            {preview?.extraOptions && preview.extraOptions.length > 0 && (
              <div className="space-y-3 rounded-2xl border border-border/70 bg-muted/20 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="size-3.5 text-[#d4af37]" />
                    <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      <T source="Extras to cancel" />
                    </span>
                  </div>
                  {preview.extraOptions.every((opt) => ages.every((a) => opt.min[a] === opt.max[a])) ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                      <Lock className="size-3" />
                      <T source="Auto-allocated with travelers" />
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300 border border-amber-500/20">
                      <AlertCircle className="size-3" />
                      <T source="Selection required" />
                    </span>
                  )}
                </div>

                <div className="space-y-2.5">
                  {preview.extraOptions.map((option) => {
                    const isOptionLocked = ages.every((a) => option.min[a] === option.max[a]);
                    if (isOptionLocked) {
                      return (
                        <div
                          key={option.caseId + option.id}
                          className="rounded-xl border border-border/70 bg-background/90 p-3 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-foreground">{option.label}</span>
                            <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                              <Lock className="size-2.5" />
                              <T source="Auto-allocated" />
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {ages
                              .filter((age) => option.quantities[age] > 0)
                              .map((age) => (
                                <div
                                  key={age}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-border/80 bg-muted/40 px-2.5 py-1 text-xs font-medium text-foreground"
                                >
                                  <span className="size-1.5 rounded-full bg-emerald-500 shrink-0" />
                                  <span className="font-bold">{option.quantities[age]}</span>
                                  <span>{t(labels[age])}</span>
                                </div>
                              ))}
                          </div>
                        </div>
                      );
                    }

                    return (
                      <fieldset
                        key={option.caseId + option.id}
                        className="rounded-xl border border-amber-500/30 bg-amber-500/[0.03] p-3 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <legend className="text-xs font-bold text-foreground">{option.label}</legend>
                          <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                            <T source="Adjustment needed" />
                          </span>
                        </div>

                        <div className="grid gap-2.5 sm:grid-cols-3">
                          {ages
                            .filter((age) => option.max[age] > 0)
                            .map((age) => {
                              const isAgeFixed = option.min[age] === option.max[age];
                              const currentVal =
                                selections.find((row) => row.caseId === option.caseId)?.extraQuantities?.[option.id]?.[age] ??
                                option.quantities[age];

                              if (isAgeFixed) {
                                return (
                                  <div key={age} className="space-y-1 text-xs">
                                    <span className="text-muted-foreground text-[11px] block">
                                      {t(labels[age])} · <T source="Auto-allocated" />
                                    </span>
                                    <div className="h-8 rounded-lg border border-border/70 bg-muted/50 px-2.5 flex items-center justify-between text-xs font-mono text-muted-foreground">
                                      <span>{currentVal}</span>
                                      <Lock className="size-3 text-muted-foreground/60" />
                                    </div>
                                  </div>
                                );
                              }

                              return (
                                <label key={age} className="space-y-1 text-xs block">
                                  <span className="text-muted-foreground text-[11px] flex items-center justify-between">
                                    <span>{t(labels[age])}</span>
                                    <span className="font-mono text-[10px] text-amber-700 dark:text-amber-400">
                                      {option.min[age]}–{option.max[age]}
                                    </span>
                                  </span>
                                  <Input
                                    type="number"
                                    min={option.min[age]}
                                    max={option.max[age]}
                                    step={1}
                                    aria-label={translateUi("{value0} {value1}", { value0: String(option.label), value1: String(t(labels[age])) })}
                                    disabled={Boolean(request)}
                                    value={currentVal}
                                    onChange={(event) => {
                                      const count = event.target.valueAsNumber;
                                      setSelections((old) =>
                                        old.map((row) =>
                                          row.caseId === option.caseId
                                            ? {
                                                ...row,
                                                extraQuantities: {
                                                  ...row.extraQuantities,
                                                  [option.id]: {
                                                    ...(row.extraQuantities?.[option.id] ?? option.quantities),
                                                    [age]: count,
                                                  },
                                                },
                                              }
                                            : row
                                        )
                                      );
                                    }}
                                    className="h-8 text-xs font-mono rounded-lg border-amber-500/40 focus-visible:ring-amber-500/30"
                                  />
                                </label>
                              );
                            })}
                        </div>
                      </fieldset>
                    );
                  })}
                </div>
              </div>
            )}
          </fieldset>

          {partnerClosed && mode === "partner" && (
            <div className="rounded-xl border border-border/70 bg-muted/20 p-3.5 text-xs space-y-1.5 text-muted-foreground animate-in fade-in">
              <div className="flex items-center gap-1.5 font-semibold text-foreground">
                <MessageSquare className="size-3.5 text-primary" />
                <T source="Need an administrative correction?" />
              </div>
              <p className="text-[11px] leading-relaxed">
                <T source="Platform administrators can review passenger capacity and manually restore cancelled travelers after departure. Use the Chat with Admin button below to open a direct support thread." />
              </p>
            </div>
          )}

          {/* Preview Error Banner */}
          {previewError && (
            <div
              role="alert"
              className="flex items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive"
            >
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="size-4 shrink-0" />
                <span className="truncate">{t(previewError)}</span>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setRetry((n) => n + 1)}
                className="h-7 text-xs rounded-lg shrink-0"
              >
                <T source="Retry preview" />
              </Button>
            </div>
          )}

          {/* Reviewed Impact Financial Card */}
          {preview && previewKey === key && (
            <div
              className="rounded-xl border border-border/70 bg-card p-3 space-y-2.5 shadow-2xs"
              aria-label={t("Correction impact")}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <Sparkles className="size-3.5 text-[#d4af37]" aria-hidden="true" />
                  <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    <T source="Reviewed impact" />
                  </p>
                </div>
                {preview.canCommit && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-800 dark:text-emerald-300">
                    <Check className="size-3" aria-hidden="true" />
                    <T source="Reconciled" />
                  </span>
                )}
              </div>

              {/* Restoration Strip (when cancelling, CancellationFeeControls above already renders the Live Price Preview strip) */}
              {target !== "CANCELLED" && (
                <CancellationFinancialStrip
                  mode="RESTORATION"
                  tourAmount={preview.restoredEntitlement}
                  feeAmount={preview.reversedCancellationFee}
                  refundAmount={preview.resultingTourAmount}
                  currency={preview.currencyCode}
                  fundingSource={preview.fundingSource}
                  className="bg-muted/20 border-border/60"
                />
              )}

              {/* Modern Prerequisite & Capacity Breakdown */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 border-t border-border/50">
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
                      {formatGuests(preview.afterCounts, t)}
                    </span>
                  </div>
                </div>

                {/* 2. Verification: Seat Capacity & Wallet Funds */}
                <div className="rounded-xl border border-border/60 bg-muted/20 p-2.5 flex items-center gap-2.5">
                  <div className="size-7 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                    <CheckCircle2 className="size-3.5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                      <T source="Verification & Capacity" />
                    </span>
                    <div className="text-xs font-semibold text-foreground flex items-center gap-1.5 flex-wrap">
                      <span>
                        {preview.capacity
                          ? <T source={"{value0} {value1}"} values={{ value0: (preview.capacity.required), value1: (t("seats confirmed available")) }} />
                          : t("Capacity verified")}
                      </span>
                      {preview.fundingSource === "WALLET" && preview.wallet?.availableUsd && (
                        <>
                          <span className="text-muted-foreground font-normal">·</span>
                          <span className="text-emerald-700 dark:text-emerald-400 font-medium text-[11px]">
                            {preview.wallet.availableUsd} <T source="USD" /> <T source="ready" />
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {preview.missing.map((item) => (
                <div key={item.key} className="rounded-xl border border-amber-300 dark:border-amber-900 bg-amber-50/50 dark:bg-amber-950/20 p-2.5 text-xs text-amber-800 dark:text-amber-200">
                  <p className="font-semibold">
                    {t(item.title)} {item.passengerSlotLabel ? t(item.passengerSlotLabel) : ""}
                  </p>
                  {preview.requiredWaivers.includes(item.key) && (
                    <label className="mt-1 flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        disabled={busy || needsReload}
                        checked={waivers.includes(item.key)}
                        onChange={(event) =>
                          setWaivers((old) =>
                            event.target.checked ? [...old, item.key] : old.filter((key) => key !== item.key)
                          )
                        }
                        className="size-4 rounded border-border text-amber-600 focus:ring-amber-500"
                      />
                      <span className="font-medium"><T source="Explicitly waive this required document" /></span>
                    </label>
                  )}
                </div>
              ))}

              {preview.settlementReviewRequired && (
                <p className="text-xs text-muted-foreground italic">
                  <T source="Operational completion will be saved. The restored tour settlement must be reviewed and posted separately." />
                </p>
              )}

              {Boolean(preview.supersededAmendments) && (
                <p className="text-xs text-amber-800 dark:text-amber-300">
                  <T source="Pending booking changes will be closed by this correction." />
                </p>
              )}

              {Boolean(preview.pendingRestorationRequests) && !request && (
                <p className="text-xs text-amber-800 dark:text-amber-300">
                  <T source="Pending restoration requests will be superseded by this correction." />
                </p>
              )}

              {preview.blockers.length > 0 && (
                <div role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs space-y-1">
                  <div className="flex items-center gap-1.5 text-amber-800 dark:text-amber-300 font-semibold mb-1">
                    <AlertTriangle className="size-3.5" aria-hidden="true" />
                    <span><T source="Action required before confirmation:" /></span>
                  </div>
                  {preview.blockers.map((message) => (
                    <p key={message} className="text-amber-800 dark:text-amber-200 pl-5">
                      • {t(message)}
                    </p>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Reason Input */}
          {(actionable || (owner && request)) && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  <T source="Reason" />
                </p>
                <span
                  className={cn(
                    "text-[11px] font-mono",
                    reason.trim().length >= 10
                      ? "text-emerald-700 dark:text-emerald-400 font-medium"
                      : "text-muted-foreground"
                  )}
                >
                  {reason.length} / 1000
                </span>
              </div>
              <textarea
                ref={reasonInputRef}
                aria-label={t("Correction reason")}
                dir="auto"
                maxLength={1000}
                rows={2}
                disabled={busy || needsReload}
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value);
                  if (validationError) setValidationError(null);
                }}
                placeholder={t("Reason (minimum 10 characters)...")}
                className={cn(
                  "w-full rounded-xl border bg-background px-3 py-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring resize-none leading-relaxed transition-colors placeholder:text-muted-foreground/60",
                  validationError ? "border-rose-500 ring-2 ring-rose-500/20" : "border-input"
                )}
              />
            </div>
          )}

          {/* Inline Validation Alert (right near the input, no scrolling up!) */}
          {validationError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-800 dark:text-rose-200 animate-in fade-in"
            >
              <AlertCircle className="size-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
              <div className="flex-1 font-semibold">{t(validationError)}</div>
            </div>
          )}

          {/* Restoration Request History */}
          {Boolean(context?.requests.length) && (
            <div className="space-y-2.5 border-t border-border/60 pt-3">
              <div className="flex items-center gap-1.5">
                <History className="size-3.5 text-muted-foreground" aria-hidden="true" />
                <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  <T source="Restoration request history" />
                </p>
              </div>
              {context!.requests.map((item) => (
                <article key={item.id} className="rounded-xl border border-border/60 bg-muted/10 p-3 text-xs space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-foreground">{localizedCode(item.status, t)}</span>
                  </div>
                  <p className="text-muted-foreground leading-relaxed">{item.reason}</p>
                  {item.decisionReason && (
                    <p className="text-muted-foreground italic text-xs">
                      {t("Decision note")}: {item.decisionReason}
                    </p>
                  )}
                  {item.status === "PENDING" && now < Date.parse(item.expiresAt) && (
                    <div className="pt-1">
                      {owner ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => {
                            setRequestId(item.id);
                            setOperation("RESTORE_GUESTS");
                            setTarget("CONFIRMED");
                            setSelections(item.selection.restorations);
                            setReason("");
                            setWaivers([]);
                          }}
                          className="h-7 text-xs rounded-lg"
                        >
                          <T source="Review restoration request" />
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => {
                            void save("WITHDRAW", item);
                          }}
                          className="h-7 text-xs rounded-lg"
                        >
                          <T source="Withdraw restoration request" />
                        </Button>
                      )}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}

          {/* Status Correction History */}
          {Boolean(context?.corrections.length) && (
            <div className="space-y-2.5 border-t border-border/60 pt-3">
              <div className="flex items-center gap-1.5">
                <History className="size-3.5 text-muted-foreground" aria-hidden="true" />
                <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  <T source="Status correction history" />
                </p>
              </div>
              {context!.corrections.map((item) => (
                <article key={item.id} className="rounded-xl border border-border/60 bg-muted/10 p-3 text-xs space-y-1">
                  <p className="font-semibold text-foreground">
                    {localizedCode(item.before.status, t)} → {localizedCode(item.targetStatus, t)}
                  </p>
                  <p className="text-muted-foreground leading-relaxed">{item.reason}</p>
                  {item.actor && <p className="text-[11px] text-muted-foreground/75">— {item.actor.name}</p>}
                </article>
              ))}
            </div>
          )}
        </DialogBody>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" size="sm" disabled={busy} onClick={onClose} className="h-9 rounded-xl text-xs">
            <T source="Close" />
          </Button>
          {partnerClosed && mode === "partner" && (
            <Button
              type="button"
              size="sm"
              onClick={handleOpenChat}
              className="h-9 rounded-xl text-xs font-bold gap-1.5 fp-primary-action hover:bg-[#c29d2b] cursor-pointer"
            >
              <MessageSquare className="size-3.5" />
              <T source="Chat with Admin" />
            </Button>
          )}
          {owner && request && !requestExpired && (
            <Button
              variant="outline"
              size="sm"
              disabled={busy || needsReload || reason.trim().length < 10}
              onClick={() => {
                void save("REJECT");
              }}
              className="h-9 rounded-xl text-xs text-rose-600 hover:text-rose-700 border-rose-200 dark:border-rose-900/50"
            >
              <X className="size-3.5 mr-1" />
              <T source="Reject request" />
            </Button>
          )}
          {actionable && !(mode === "partner" && request) && (
            <Button
              size="sm"
              disabled={
                busy ||
                needsReload ||
                !preview ||
                previewKey !== key ||
                !preview.canCommit
              }
              onClick={() => {
                if (reason.trim().length < 10) {
                  setValidationError(t("Provide a clear reason of at least 10 characters."));
                  reasonInputRef.current?.focus();
                  reasonInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
                  return;
                }
                void save();
              }}
              className={cn(
                "h-9 rounded-xl text-xs font-bold gap-1.5 transition-all shadow-xs cursor-pointer",
                mode === "partner"
                  ? "fp-primary-action hover:bg-[#c29d2b]"
                  : "bg-emerald-700 hover:bg-emerald-800 text-white"
              )}
            >
              {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
              <T
                source={
                  mode === "partner"
                    ? "Send restoration request"
                    : request
                    ? "Approve restoration"
                    : "Confirm booking correction"
                }
              />
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </DialogRoot>
  );
}
