"use client";

import { BookingStatusCorrectionDialog } from "./booking-status-correction-dialog";
import { StatusBeacon } from "@/components/ui/status-beacon";
import { Can, useAccess } from "./access-provider";
import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { requestErrorMessage, ApiRequestError, readApiData, fetchApiResponse as fetch } from "@/lib/api-fetch";
import { Button } from "@/components/access-button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { T, useT } from "@/components/localization-provider";
import { useConfirm } from "@/components/confirmation-provider";
import { toast } from "@/components/ui/toast";
import { extraAgeTypes, type ExtraPassengerQuantities } from "./extra-service-selection";
import { localizedCode } from "@/components/localized-code";
import { CancellationFeeControls, type FeeMode } from "./cancellation-fee-controls";
import { CancellationFinancialStrip } from "./cancellation-financial-strip";
import { cancellationFeeError } from "@/lib/booking-cancellation-fee";
import { useCancellationReview } from "@/lib/use-cancellation-review";
import { displayDate } from "@/lib/date-display";
import { cn } from "@/lib/utils";
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  History,
  Info,
  LoaderCircle,
  Lock,
  MessageSquare,
  Pencil,
  RotateCcw,
  Sparkles,
  Trash2,
  User,
  UserCheck,
  Users,
  XCircle,
} from "lucide-react";

type Counts = { adultCount: number; childCount: number; infantCount: number };
type Booking = Counts & {
  version: number;
  approvalStatus: string;
  exceptionStatus: string;
  completionStatus: string;
  serviceStartsAt: string | null;
  serviceEndsAt: string | null;
  reference?: string | null;
  officialReference?: string | null;
  serviceDate?: string | null;
  departureLocalTime?: string | null;
  leadGuestName?: string | null;
  isPartiallyCancelled?: boolean;
  cancelledEntitlementAmount?: string | number | null;
  product?: { id: string; name: string } | null;
  passengers?: { ordinal: number; name?: string }[];
  canRequestRestoration?: boolean;
  hasPendingRestoration?: boolean;
  pendingRestorationRequest?: {
    id: string;
    status: string;
    expiresAt: string;
    reason?: string | null;
    createdAt?: string | null;
  } | null;
};
type Case = {
  id: string;
  status: string;
  finalAmount: string | null;
  proposedAmount: string;
  currencyCode: string;
  requestNote: string;
  decisionReason: string | null;
  requestedAt: string;
  automatic: boolean;
  affectedAdultCount?: number;
  affectedChildCount?: number;
  affectedInfantCount?: number;
  affectedEntitlementAmount?: string | null;
  policySnapshot?: {
    extraServiceCancellations?: ExtraPassengerQuantities;
    remainingExtraServiceQuantities?: ExtraPassengerQuantities;
    extraServiceOptions?: { id: string; label: string }[];
    selectedTravelerOrdinals?: number[];
    counts?: Counts;
    beforeCounts?: Counts;
  };
};
type ExtraCancellationOption = {
  id: string;
  label: string;
  min: Counts;
  max: Counts;
  quantities: Counts;
  needsSelection: boolean;
};
type Preview = {
  extraServiceOptions?: ExtraCancellationOption[];
  needsExtraServiceSelection?: boolean;
  extraServiceCancellations?: ExtraPassengerQuantities;
  proposedCharge: string;
  confirmedB2bEntitlement: string;
  currencyCode: string;
  automaticallyFree: boolean;
  counts: Counts;
  bookingVersion: number;
  collectionRevision?: { suggestedRevisedAmount: string; currency: string } | null;
};
type Revision = {
  id: string;
  caseId: string;
  action: string;
  reason: string;
  createdAt: string;
  actor: { name: string };
  before?: { cancellation?: { finalAmount: string | null; decisionReason?: string | null; currencyCode?: string } };
  after?: { cancellation?: { finalAmount: string | null } };
};

export function BookingCancellationPanel({
  base,
  bookingId,
  mode,
  onChanged,
  onClose,
  onInteractionChange,
}: Readonly<{
  base: string;
  bookingId: string;
  mode: "partner" | "platform";
  onChanged?: () => void | Promise<void>;
  onClose?: () => void;
  onInteractionChange?: (state: { busy: boolean; dirty: boolean }) => void;
}>) {
  const translateUi = useT();
  const access = useAccess(),
    isOwner = mode === "platform" && (!access || access.owner);
  const t = useT(),
    confirm = useConfirm(),
    path = `${base}/submitted/${encodeURIComponent(bookingId)}`;
  const [booking, setBooking] = useState<Booking | null>(null),
    [history, setHistory] = useState<Case[]>([]);
  const [revisions, setRevisions] = useState<Revision[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null),
    [previewError, setPreviewError] = useState("");
  const [extraSelection, setExtraSelection] = useState<{ key: string; values: ExtraPassengerQuantities } | null>(null);
  const previewParty = useRef("");
  const [previewKey, setPreviewKey] = useState("");
  const [previewBusy, setPreviewBusy] = useState(false),
    [retry, setRetry] = useState(0);
  const [feeMode, setFeeMode] = useState<FeeMode>("POLICY"),
    [feeValue, setFeeValue] = useState("");
  const [ageFees, setAgeFees] = useState({ adultFeeUsd: "0.00", childFeeUsd: "0.00", infantFeeUsd: "0.00" });
  const [reason, setReason] = useState(""),
    [revisedCollection, setRevisedCollection] = useState("");
  const [caseId, setCaseId] = useState(""),
    [error, setError] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  const [statusOpen, setStatusOpen] = useState(false);
  const [editingCancellation, setEditingCancellation] = useState(false);

  const [dirty,setDirty] = useState(false), [needsReload,setNeedsReload] = useState(false);
  const saving = useRef(false), savedRefresh = useRef(false), mutationId = useRef({ key: "", id: "" });
  useEffect(() => { onInteractionChange?.({busy,dirty}); },[busy,dirty,onInteractionChange]);
  useEffect(() => () => onInteractionChange?.({busy:false,dirty:false}),[onInteractionChange]);

  const reasonInputRef = useRef<HTMLTextAreaElement | null>(null);
  const validationAlertRef = useRef<HTMLDivElement | null>(null);

  const pending = history.find((item) => item.status === "PENDING");
  const approved = history.filter((item) => ["APPLIED", "WAIVED", "OVERRIDDEN"].includes(item.status));
  const pastHistory = useMemo(
    () => history.filter((item) => item.id !== pending?.id),
    [history, pending]
  );
  const active =
    booking?.approvalStatus === "CONFIRMED" &&
    booking.exceptionStatus === "NONE" &&
    booking.completionStatus !== "COMPLETED" &&
    (!booking.serviceEndsAt || Date.now() < Date.parse(booking.serviceEndsAt));
  const fee = useMemo(
    () => ({
      mode: feeMode,
      ...(["FIXED", "PERCENTAGE", "CUSTOM", "REDUCTION"].includes(feeMode) ? { value: feeValue } : {}),
      ...(feeMode === "AGE_FEES" ? ageFees : {}),
    }),
    [feeMode, feeValue, ageFees]
  );

  const reload = useCallback(async () => {
    const [value, cases, changes] = await Promise.all([
      fetch(path, { cache: "no-store" }).then(readApiData<Booking>),
      fetch(`${path}/exception-history`, { cache: "no-store" }).then(readApiData<Case[]>),
      mode === "platform"
        ? fetch(`${path}/cancellation-revisions`, { cache: "no-store" }).then(readApiData<Revision[]>)
        : Promise.resolve([]),
    ]);
    if (
      !value ||
      !Number.isInteger(value.version) ||
      typeof value.approvalStatus !== "string" ||
      ![value.adultCount, value.childCount, value.infantCount].every((n) => Number.isInteger(n) && n >= 0) ||
      !Array.isArray(cases) ||
      cases.some((item) => !item || typeof item.id !== "string" || typeof item.status !== "string") ||
      !Array.isArray(changes)
    )
      throw new Error("The cancellation details are invalid. Reload before continuing.");
    setExtraSelection(null);
    setBooking(value);
    setHistory(cases);
    setRevisions(changes);
    setEditingCancellation(value.exceptionStatus === "CANCELLED");
    if (value.exceptionStatus !== "CANCELLED") {
      setFeeMode("POLICY");
      setFeeValue("");
    }
    setCaseId(cases.find((item) => ["APPLIED", "WAIVED", "OVERRIDDEN"].includes(item.status))?.id ?? "");
    setSelected(Array.from({ length: value.adultCount + value.childCount + value.infantCount }, (_, ordinal) => ordinal));
  }, [path, mode]);

  useEffect(() => {
    if (!editingCancellation) return;
    const selectedCase = history.find((item) => item.id === caseId);
    if (selectedCase) {
      setFeeMode("CUSTOM");
      setFeeValue(selectedCase.finalAmount ?? selectedCase.proposedAmount);
      setReason(current => current || selectedCase.decisionReason || "");
    }
  }, [editingCancellation, caseId, history]);

  useEffect(() => {
    void reload().catch((cause) =>
      setError(requestErrorMessage(cause, "Unable to load cancellation details."))
    );
  }, [reload]);

  const selectedKey = selected.join(",");
  const requestedExtras = extraSelection?.key === selectedKey ? extraSelection.values : undefined;
  const extrasKey = JSON.stringify(requestedExtras ?? null);
  const partyKey = JSON.stringify([booking?.version, selectedKey]);
  const reviewKey = JSON.stringify([booking?.version, selectedKey, extrasKey]);

  useEffect(() => {
    if (previewParty.current !== partyKey) setPreview(null);
    setPreviewError("");
    if (!booking || !active || pending || editingCancellation || !selected.length) return;
    const controller = new AbortController();
    setPreviewBusy(true);
    const timer = setTimeout(() => {
      const selection = { travelerOrdinals: selectedKey.split(",").map(Number), expectedVersion: booking.version };
      const query = new URLSearchParams({
        kind: "CANCELLATION",
        selection: JSON.stringify(selection),
        ...(requestedExtras ? { extraServiceCancellations: extrasKey } : {}),
      }).toString();
      const large = query.length > 6000;
      void fetch(large ? `${path}/cancellation-preview` : `${path}/exception-preview?${query}`, {
        signal: controller.signal,
        cache: "no-store",
        ...(large
          ? {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ selection, extraServiceCancellations: requestedExtras }),
            }
          : {}),
      })
        .then(readApiData<Preview>)
        .then((value) => {
          if (controller.signal.aborted) return;
          if (
            !value ||
            value.bookingVersion !== booking.version ||
            !/^\d+\.\d{2}$/.test(value.proposedCharge) ||
            !/^[A-Z]{3}$/.test(value.currencyCode)
          )
            throw new Error("The cancellation preview is invalid. Reload before continuing.");
          if (
            value.extraServiceOptions &&
            (!Array.isArray(value.extraServiceOptions) ||
              value.extraServiceOptions.some(
                (option) => !option || typeof option.id !== "string" || !option.min || !option.max || !option.quantities
              ))
          )
            throw new Error("The cancellation preview is invalid. Reload before continuing.");
          previewParty.current = partyKey;
          setPreviewKey(reviewKey);
          setPreview(value);
          setRevisedCollection(value.collectionRevision?.suggestedRevisedAmount ?? "");
        })
        .catch((cause) => {
          if (!controller.signal.aborted)
            setPreviewError(requestErrorMessage(cause, "Unable to calculate cancellation fees."));
        })
        .finally(() => {
          if (!controller.signal.aborted) setPreviewBusy(false);
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [path, booking, active, pending, editingCancellation, selectedKey, extrasKey, retry]);


  const selectedCase = history.find((item) => item.id === caseId);
  const fallbackEntitlement = Number(pending?.affectedEntitlementAmount ?? selectedCase?.affectedEntitlementAmount ?? preview?.confirmedB2bEntitlement ?? 0);
  const fallbackPolicyFee = Number(pending?.proposedAmount ?? selectedCase?.proposedAmount ?? preview?.proposedCharge ?? 0);
  const fallbackCounts = pending?.policySnapshot?.counts ?? preview?.counts ?? (booking ? { adultCount: booking.adultCount, childCount: booking.childCount, infantCount: booking.infantCount } : { adultCount: 0, childCount: 0, infantCount: 0 });
  const totalCandidateTravelers = fallbackCounts.adultCount + fallbackCounts.childCount + fallbackCounts.infantCount || (booking ? booking.adultCount + booking.childCount + booking.infantCount : 1);

  const feeInputError =
    mode === "platform"
      ? cancellationFeeError(fee, {
          entitlement: fallbackEntitlement,
          policyFee: fallbackPolicyFee,
          travelerCount: totalCandidateTravelers,
        })
      : null;
  const reviewInput = booking && (mode === "platform" || active && !pending && !editingCancellation) && !needsReload && !feeInputError && (
    editingCancellation ? Boolean(caseId) : pending ? mode === "platform" : active && preview && previewKey === reviewKey && !preview.needsExtraServiceSelection
  ) ? { mode: editingCancellation ? "REVISE" : pending ? "DECIDE" : "REQUEST", expectedVersion: booking.version,
    fee: mode === "partner" ? {mode:"POLICY"} : fee,
    ...(editingCancellation || pending ? {caseId: editingCancellation ? caseId : pending?.id} : {
      selection:{travelerOrdinals:selected,expectedVersion:booking.version},extraServiceCancellations:preview?.extraServiceCancellations??{},
    }) } : null;
  const feeReviewState = useCancellationReview(path,reviewInput,retry), feeReview = feeReviewState.review;
  const reviewedActionDisabled = busy || needsReload || Boolean(feeInputError) || !feeReview;

  const currentCurrency = feeReview?.currencyCode ?? pending?.currencyCode ?? selectedCase?.currencyCode ?? preview?.currencyCode ?? "USD";
  const currentEntitlement = Number(feeReview?.entitlement ?? fallbackEntitlement);
  const currentPolicyFee = Number(feeReview?.policyFee ?? fallbackPolicyFee);
  const currentPreviousApprovedFee = feeReview?.previousFee == null ? null : Number(feeReview.previousFee);
  const currentTravelerCounts = feeReview?.counts ?? fallbackCounts;

  async function refreshDetails() {
    setBusy(true);
    try {
      await reload();
      await onChanged?.();
      setError("");
      setNeedsReload(false);
      setRetry((n) => n + 1);
      if (savedRefresh.current) {
        setDirty(false);
        savedRefresh.current = false;
      }
    } catch (cause) {
      setError(
        savedRefresh.current
          ? "The change was saved, but booking data could not refresh. Retry refresh."
          : requestErrorMessage(cause, "Unable to reload cancellation details.")
      );
    } finally {
      setBusy(false);
    }
  }

  async function act(action: "CANCEL" | "APPLY" | "WAIVE" | "OVERRIDE" | "REJECT" | "WITHDRAW" | "FEE_EDIT") {
    if (!booking || saving.current || busy || needsReload) return;
    const monetary = !["REJECT","WITHDRAW"].includes(action);
    setValidationError(null);
    if (monetary && (feeInputError || !feeReview)) {
      setValidationError(feeInputError ?? (feeReviewState.error || "Review the cancellation fee before confirming."));
      return;
    }
    if (action === "CANCEL" && (!preview || previewKey !== reviewKey || !selected.length || preview.needsExtraServiceSelection)) return;
    const reasonRequired = action !== "WITHDRAW" && (mode === "platform" || !preview?.automaticallyFree);
    if (reasonRequired && reason.trim().length < 10) {
      setValidationError("Provide a clear reason of at least 10 characters."); reasonInputRef.current?.focus(); return;
    }
    saving.current = true; setBusy(true);
    let committed = false;
    try {
      const accepted = await confirm({ message: t(action === "WITHDRAW" ? "Withdraw this cancellation request?" : action === "REJECT" ? "Reject this cancellation request?" : "Confirm the reviewed cancellation fee and guest selection?") });
      if (!accepted) return;
      setError(""); setNotice("");
      const suffix = action === "CANCEL" ? "cancellation-request" : action === "WITHDRAW" ? "cancellation-withdraw" : action === "FEE_EDIT" ? "cancellation-revisions" : "exception-decision";
      let body: Record<string,unknown> = action === "CANCEL" ? {
        note:reason,expectedVersion:booking.version,selection:{travelerOrdinals:selected,expectedVersion:booking.version},
        extraServiceCancellations:preview?.extraServiceCancellations??{},reviewToken:feeReview?.reviewToken,
        ...(preview?.collectionRevision ? {revisedExpectedFpCollection:revisedCollection}:{}),...(mode==="platform"?{fee,decisionReason:reason}:{}),
      } : action === "WITHDRAW" ? {reason,caseId:pending?.id,expectedVersion:booking.version} : action === "FEE_EDIT" ? {
        caseId,expectedVersion:booking.version,reason,fee,reviewToken:feeReview?.reviewToken,
      } : {decision:action,caseId:pending?.id,expectedVersion:booking.version,reason:reason.trim()||null,overrideAmount:null,
        ...(action!=="REJECT"?{reviewToken:feeReview?.reviewToken}:{}),...(["APPLY","OVERRIDE"].includes(action)?{fee}:{}),};
      if(action==="FEE_EDIT") { const key=JSON.stringify(body);if(mutationId.current.key!==key)mutationId.current={key,id:crypto.randomUUID()};body={...body,requestId:mutationId.current.id}; }
      const result = await fetch(path + "/" + suffix, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }).then(readApiData<{ id: string }>);
      if (!result || typeof result.id !== "string") {
        throw new Error("The request could not be verified. Reload the current booking before trying again.");
      }
      committed = true;
      savedRefresh.current = true;
      setDirty(false);

      if (action === "FEE_EDIT") {
        toast.success(t("Cancellation change saved."), {
          title: t("Cancellation Updated"),
        });
      } else if (action === "CANCEL") {
        toast.success(t("Booking cancellation confirmed and processed."), {
          title: t("Cancellation Confirmed"),
        });
      } else if (action === "REJECT") {
        toast.error(t("Cancellation request rejected."), {
          title: t("Cancellation Rejected"),
        });
      } else if (action === "WITHDRAW") {
        toast.success(t("Cancellation change saved."), {
          title: t("Request Withdrawn"),
        });
      } else {
        toast.success(t("Cancellation change saved."), {
          title: t("Cancellation Approved"),
        });
      }

      await onChanged?.();
      await reload();
      if (action === "FEE_EDIT") {
        setEditingCancellation(false);
      }
      savedRefresh.current = false;
      setReason("");
      setRetry((n) => n + 1);
      onClose?.();
    } catch(cause) {
      if(committed){setNeedsReload(true);setError("The change was saved, but booking data could not refresh. Retry refresh.");}
      else if(cause instanceof ApiRequestError && cause.status===400){setValidationError(cause.message);}
      else {setNeedsReload(true);setError(requestErrorMessage(cause, "Unable to save cancellation. Reload the current booking before retrying."));}
    } finally { saving.current=false;setBusy(false); }
  }

  const canceledExtras = (item: Case) => {
    const list = Object.entries(item.policySnapshot?.extraServiceCancellations ?? {}).filter(
      ([, q]) => (q.adultCount ?? 0) + (q.childCount ?? 0) + (q.infantCount ?? 0) > 0
    );
    if (!list.length) return null;

    const remainingExtras = item.policySnapshot?.remainingExtraServiceQuantities;
    const beforeCounts = item.policySnapshot?.beforeCounts;
    const beforeTotal = beforeCounts
      ? beforeCounts.adultCount + beforeCounts.childCount + beforeCounts.infantCount
      : booking
      ? booking.adultCount + booking.childCount + booking.infantCount
      : 0;
    const affectedTotal =
      (item.affectedAdultCount ?? item.policySnapshot?.counts?.adultCount ?? 0) +
      (item.affectedChildCount ?? item.policySnapshot?.counts?.childCount ?? 0) +
      (item.affectedInfantCount ?? item.policySnapshot?.counts?.infantCount ?? 0);
    const isCaseFull = beforeTotal > 0 && affectedTotal >= beforeTotal;

    const formatTravelerBreakdown = (counts: { adultCount?: number; childCount?: number; infantCount?: number }) => {
      const parts: string[] = [];
      const adults = counts.adultCount ?? 0;
      const children = counts.childCount ?? 0;
      const infants = counts.infantCount ?? 0;
      if (adults > 0) parts.push(`${adults} ${adults === 1 ? t("Adult") : t("Adults")}`);
      if (children > 0) parts.push(`${children} ${children === 1 ? t("Child") : t("Children")}`);
      if (infants > 0) parts.push(`${infants} ${infants === 1 ? t("Infant") : t("Infants")}`);
      return parts.length ? parts.join(", ") : t("0");
    };

    return (
      <div className="space-y-2 pt-1">
        <div className="flex items-center justify-between px-0.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
            <Sparkles className="size-3 text-[#d4af37]" />
            <T source="Add-on service changes" />
          </p>
          <span className="text-[10px] text-muted-foreground font-medium">
            <T source="Cancelled → Remaining active" />
          </span>
        </div>

        <div className="grid gap-2">
          {list.map(([id, q]) => {
            const label =
              item.policySnapshot?.extraServiceOptions?.find((option) => option.id === id)?.label ??
              t("Extra service");
            const rem = remainingExtras?.[id];
            const remainingCount =
              rem !== undefined
                ? (rem.adultCount ?? 0) + (rem.childCount ?? 0) + (rem.infantCount ?? 0)
                : isCaseFull
                ? 0
                : null;

            return (
              <div
                key={id}
                className="rounded-xl border border-border/70 bg-card p-2.5 sm:p-3 shadow-2xs space-y-2"
              >
                {/* Header: Service Name + Status Badge */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="flex size-6 items-center justify-center rounded-lg bg-[#d4af37]/15 text-[#d4af37] shrink-0">
                      <Sparkles className="size-3.5" />
                    </span>
                    <span className="font-semibold text-xs text-foreground truncate">{label}</span>
                  </div>
                  {remainingCount === 0 ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-500/10 text-rose-800 dark:text-rose-300 border border-rose-500/20 shrink-0">
                      <XCircle className="size-3 text-rose-600 dark:text-rose-400" />
                      <T source="Fully cancelled" />
                    </span>
                  ) : remainingCount !== null && remainingCount > 0 ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border border-emerald-500/20 shrink-0">
                      <CheckCircle2 className="size-3 text-emerald-600 dark:text-emerald-400" />
                      <T source="{count} active" values={{ count: remainingCount }} />
                    </span>
                  ) : null}
                </div>

                {/* Transition Flow: [ Cancelled ] -> [ Now Active ] */}
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {/* Cancelled badge */}
                  <div className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-rose-900 dark:text-rose-200">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-400">
                      <T source="Cancelled" />:
                    </span>
                    <span className="font-semibold">{formatTravelerBreakdown(q)}</span>
                  </div>

                  {/* Visual transition arrow */}
                  <span className="text-muted-foreground/70 font-bold select-none">→</span>

                  {/* Now active badge */}
                  <div
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1",
                      remainingCount === 0
                        ? "border-border/60 bg-muted/40 text-muted-foreground"
                        : "border-emerald-500/30 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200"
                    )}
                  >
                    <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      <T source="Now" />:
                    </span>
                    <span className="font-semibold">
                      {rem !== undefined && remainingCount !== null && remainingCount > 0
                        ? formatTravelerBreakdown(rem)
                        : remainingCount === 0
                        ? t("0 remaining")
                        : t("Active on booking")}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const canceledTravelers = (item: Case) => {
    const snapshot = item.policySnapshot;
    const ordinals = snapshot?.selectedTravelerOrdinals ?? [];
    const affAdults = item.affectedAdultCount ?? snapshot?.counts?.adultCount ?? 0;
    const affChildren = item.affectedChildCount ?? snapshot?.counts?.childCount ?? 0;
    const affInfants = item.affectedInfantCount ?? snapshot?.counts?.infantCount ?? 0;
    const totalAffected = affAdults + affChildren + affInfants;

    const currentRemaining = booking
      ? booking.adultCount + booking.childCount + booking.infantCount
      : 0;
    const isBookingFullyCancelled = booking?.exceptionStatus === "CANCELLED";
    const beforeCounts = snapshot?.beforeCounts;
    const beforeAdults =
      beforeCounts?.adultCount ??
      (booking && !isBookingFullyCancelled ? booking.adultCount + affAdults : affAdults);
    const beforeChildren =
      beforeCounts?.childCount ??
      (booking && !isBookingFullyCancelled ? booking.childCount + affChildren : affChildren);
    const beforeInfants =
      beforeCounts?.infantCount ??
      (booking && !isBookingFullyCancelled ? booking.infantCount + affInfants : affInfants);

    const adultLimit = beforeAdults;
    const childLimit = adultLimit + beforeChildren;
    const beforeTotal = beforeAdults + beforeChildren + beforeInfants;
    const isFull =
      isBookingFullyCancelled ||
      (currentRemaining === 0 && beforeTotal > 0 && totalAffected >= beforeTotal);

    const cancAdults = ordinals.length > 0
      ? ordinals.filter((ord) => ord < adultLimit).length
      : affAdults;
    const cancChildren = ordinals.length > 0
      ? ordinals.filter((ord) => ord >= adultLimit && ord < childLimit).length
      : affChildren;
    const cancInfants = ordinals.length > 0
      ? ordinals.filter((ord) => ord >= childLimit).length
      : affInfants;

    const remAdults = Math.max(0, beforeAdults - cancAdults);
    const remChildren = Math.max(0, beforeChildren - cancChildren);
    const remInfants = Math.max(0, beforeInfants - cancInfants);
    const remTotal = remAdults + remChildren + remInfants;

    const namedCanceled = ordinals
      .map((ord) => booking?.passengers?.find((p) => p.ordinal === ord)?.name?.trim())
      .filter((n): n is string => Boolean(n && !/^Adult \d+|^Child \d+|^Infant \d+$/i.test(n)));

    const remainingOrdinals = beforeTotal > 0
      ? Array.from({ length: beforeTotal }, (_, i) => i).filter((ord) => !ordinals.includes(ord))
      : [];
    const namedRemaining = remainingOrdinals
      .map((ord) => booking?.passengers?.find((p) => p.ordinal === ord)?.name?.trim())
      .filter((n): n is string => Boolean(n && !/^Adult \d+|^Child \d+|^Infant \d+$/i.test(n)));

    if (totalAffected === 0 && ordinals.length === 0) return null;

    return (
      <div className="space-y-1.5 pt-1.5">
        <div className="flex items-center justify-between">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
            <User className="size-3 text-rose-600 dark:text-rose-400" />
            <T source="Travelers being cancelled" />
          </p>
          <span className="text-[10px] font-semibold text-muted-foreground">
            {isFull ? (
              <T source="Full cancellation ({count} guests)" values={{ count: totalAffected }} />
            ) : (
              <T
                source="Partial cancellation ({count} of {total} guests)"
                values={{ count: totalAffected, total: beforeTotal }}
              />
            )}
          </span>
        </div>

        {/* Cancelled Travelers Badges (Clean counts) */}
        <div className="flex flex-wrap gap-1.5 text-xs font-semibold">
          {cancAdults > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-rose-900 dark:text-rose-200">
              <User className="size-3 text-rose-600 dark:text-rose-400 shrink-0" />
              <span>
                {cancAdults} {cancAdults === 1 ? t("Adult") : t("Adults")}
              </span>
            </span>
          )}
          {cancChildren > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-rose-900 dark:text-rose-200">
              <UserCheck className="size-3 text-rose-600 dark:text-rose-400 shrink-0" />
              <span>
                {cancChildren} {cancChildren === 1 ? t("Child") : t("Children")}
              </span>
            </span>
          )}
          {cancInfants > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-rose-900 dark:text-rose-200">
              <Users className="size-3 text-rose-600 dark:text-rose-400 shrink-0" />
              <span>
                {cancInfants} {cancInfants === 1 ? t("Infant") : t("Infants")}
              </span>
            </span>
          )}
        </div>
        {namedCanceled.length > 0 && (
          <p className="text-[11px] text-muted-foreground">
            <span className="font-semibold text-foreground"><T source="Guest names" />:</span> {namedCanceled.join(", ")}
          </p>
        )}

        {/* Remaining Active Travelers if partial (Clean counts) */}
        {!isFull && beforeTotal > 0 && remTotal > 0 && (
          <div className="pt-1 space-y-1">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              <T source="Remaining active travelers" />
            </p>
            <div className="flex flex-wrap gap-1.5 text-xs font-semibold">
              {remAdults > 0 && (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-emerald-900 dark:text-emerald-200">
                  <CheckCircle2 className="size-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>
                    {remAdults} {remAdults === 1 ? t("Adult") : t("Adults")}
                  </span>
                </span>
              )}
              {remChildren > 0 && (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-emerald-900 dark:text-emerald-200">
                  <CheckCircle2 className="size-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>
                    {remChildren} {remChildren === 1 ? t("Child") : t("Children")}
                  </span>
                </span>
              )}
              {remInfants > 0 && (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-emerald-900 dark:text-emerald-200">
                  <CheckCircle2 className="size-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>
                    {remInfants} {remInfants === 1 ? t("Infant") : t("Infants")}
                  </span>
                </span>
              )}
            </div>
            {namedRemaining.length > 0 && (
              <p className="text-[11px] text-muted-foreground">
                <span className="font-semibold text-foreground"><T source="Guest names" />:</span> {namedRemaining.join(", ")}
              </p>
            )}
          </div>
        )}
      </div>
    );
  };

  const totalCount = booking ? booking.adultCount + booking.childCount + booking.infantCount : 0;
  const selectedAdults = selected.filter((ord) => ord < (booking?.adultCount ?? 0)).length;
  const selectedChildren = selected.filter(
    (ord) => ord >= (booking?.adultCount ?? 0) && ord < (booking?.adultCount ?? 0) + (booking?.childCount ?? 0)
  ).length;
  const selectedInfants = selected.filter(
    (ord) => ord >= (booking?.adultCount ?? 0) + (booking?.childCount ?? 0)
  ).length;



  return (
    <section className="space-y-4" aria-label={t("Cancellation")} onChangeCapture={() => setDirty(true)}>
      {/* Fatal System Error Alert (network/sync failures with Reload) */}
      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive animate-in fade-in"
        >
          <AlertCircle className="size-4 shrink-0 mt-0.5" />
          <div className="flex-1 space-y-1.5">
            <p>{t(error)}</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() =>
                void refreshDetails()
              }
              className="h-7 text-xs rounded-lg"
            >
              <RotateCcw className="size-3 mr-1" />
              {savedRefresh.current ? <T source="Retry refresh" /> : <T source="Reload current values" />}
            </Button>
          </div>
        </div>
      )}

      {!booking && !error && (
        <div className="flex items-center justify-center p-8 gap-2 text-xs text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin text-primary" />
          <span>
            <T source="Loading cancellation details…" />
          </span>
        </div>
      )}

      {/* Booking Context Header */}
      {booking && (
        <div className="rounded-2xl border border-border/80 bg-muted/20 p-3.5 space-y-2.5 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-md bg-background border border-border/80 text-foreground">
                {booking.officialReference ?? booking.reference ?? bookingId.slice(0, 8)}
              </span>
              <h3 className="text-xs sm:text-sm font-bold text-foreground">
                {booking.product?.name ? <T source={booking.product.name} /> : <T source="Booking" />}
              </h3>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {booking.completionStatus === "COMPLETED" && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border border-emerald-500/20">
                  <CheckCircle2 className="size-3 text-emerald-600 dark:text-emerald-400" />
                  <T source="Completed" />
                </span>
              )}
              {booking.exceptionStatus === "CANCELLED" && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-500/10 text-rose-800 dark:text-rose-300 border border-rose-500/20">
                  <XCircle className="size-3 text-rose-600 dark:text-rose-400" />
                  <T source="Booking Cancelled" />
                </span>
              )}
              {booking.isPartiallyCancelled && booking.exceptionStatus !== "CANCELLED" && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-900 dark:text-amber-200 border border-amber-500/30">
                  <Users className="size-3 text-amber-600 dark:text-amber-400" />
                  <T source="Partial cancellation" />
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground pt-1.5 border-t border-border/40">
            {booking.serviceDate && (
              <span className="flex items-center gap-1">
                <Calendar className="size-3 text-muted-foreground/70" />
                <span>{displayDate(booking.serviceDate)}</span>
                {booking.departureLocalTime && <span className="font-mono">({booking.departureLocalTime})</span>}
              </span>
            )}
            {booking.leadGuestName && (
              <span className="flex items-center gap-1">
                <User className="size-3 text-muted-foreground/70" />
                <span className="text-foreground font-medium">{booking.leadGuestName}</span>
              </span>
            )}
            <span className="flex items-center gap-1">
              <Users className="size-3 text-muted-foreground/70" />
              <span>
                {booking.adultCount} {booking.adultCount === 1 ? t("Adult") : t("Adults")}
                {booking.childCount > 0 && `, ${booking.childCount} ${booking.childCount === 1 ? t("Child") : t("Children")}`}
                {booking.infantCount > 0 && `, ${booking.infantCount} ${booking.infantCount === 1 ? t("Infant") : t("Infants")}`}
              </span>
            </span>
          </div>
        </div>
      )}

      {/* Inactive or Completed Tour Information Banner */}
      {booking && !active && !pending && !editingCancellation && booking.exceptionStatus !== "CANCELLED" && (
        <div className="rounded-2xl border border-border/80 bg-card p-4 space-y-3 shadow-2xs">
          <div className="flex items-start gap-3">
            <span className="flex size-8 items-center justify-center rounded-xl bg-muted text-muted-foreground shrink-0 mt-0.5">
              <Info className="size-4" />
            </span>
            <div className="space-y-1">
              <h4 className="text-xs font-bold text-foreground">
                {booking.completionStatus === "COMPLETED" ? (
                  <T source="Tour Service Completed" />
                ) : (
                  <T source="Standard Cancellation Closed" />
                )}
              </h4>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {booking.completionStatus === "COMPLETED" ? (
                  <T source="This tour has already been completed. Regular cancellation and penalty evaluations only apply prior to tour execution." />
                ) : (
                  <T source="The tour departure slot has passed or the booking is not active for standard passenger cancellations." />
                )}
              </p>
            </div>
          </div>

          {booking.isPartiallyCancelled && (
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.04] p-3 text-xs space-y-1 text-amber-900 dark:text-amber-200">
              <p className="font-semibold flex items-center gap-1.5">
                <Users className="size-3.5 text-amber-600 dark:text-amber-400" />
                <T source="Partial cancellation was previously applied to this booking." />
              </p>
              <p className="text-[11px] text-muted-foreground">
                <T source="See the recorded decisions and affected guest counts in Cancellation History below." />
              </p>
            </div>
          )}

          {mode === "platform" ? (
            <div className="flex items-center justify-between gap-3 pt-2 border-t border-border/50">
              <p className="text-[11px] text-muted-foreground">
                <T source="As Platform Admin, you can manually correct or update the booking status if required." />
              </p>
              <Can ownerOnly>
                <Button
                  variant="outline"
                  onClick={() => setStatusOpen(true)}
                  className="h-8 px-3 rounded-xl text-xs gap-1.5 border-primary/30 hover:border-primary/60 text-foreground font-semibold shrink-0 cursor-pointer"
                >
                  <RotateCcw className="size-3.5 text-primary" />
                  <T source="Change booking status" />
                </Button>
              </Can>
            </div>
          ) : (
            approved.length > 0 && (
              <div className="flex items-center justify-between gap-3 pt-2 border-t border-border/50">
                <p className="text-[11px] text-muted-foreground">
                  {booking.completionStatus === "COMPLETED" ? (
                    <T source="Self-service restoration closed at departure. Contact Admin in chat for post-tour passenger adjustments." />
                  ) : (
                    <T source="You can submit a request to reinstate previously cancelled travelers." />
                  )}
                </p>
                <Button
                  permission="bookings.cancel"
                  variant="outline"
                  onClick={() => setStatusOpen(true)}
                  className="h-8 px-3 rounded-xl text-xs gap-1.5 font-semibold shrink-0 cursor-pointer"
                >
                  <RotateCcw className="size-3.5 text-primary" />
                  <T source={booking.completionStatus === "COMPLETED" ? "Restoration details" : "Request guest restoration"} />
                </Button>
              </div>
            )
          )}
        </div>
      )}

      {feeReviewState.error && <div role="alert" className="rounded-xl border border-destructive/30 p-3 text-xs text-destructive"><p>{t(feeReviewState.error)}</p><Button variant="outline" size="sm" disabled={busy} onClick={()=>setRetry(n=>n+1)}><T source="Retry fee review" /></Button></div>}
      {/* 1. Cancelled Booking Summary Header with Action */}
      {booking?.exceptionStatus === "CANCELLED" && (
        <div className="rounded-2xl border border-rose-500/20 bg-rose-500/[0.03] p-4 space-y-2.5 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-rose-500/10 text-rose-800 dark:text-rose-300 border border-rose-500/20">
                <XCircle className="size-3.5 text-rose-600 dark:text-rose-400" />
                <T source="Booking Cancelled" />
              </span>
              {approved[0] && (
                <span className="font-mono text-sm font-bold text-foreground">
                  {approved[0].finalAmount ?? approved[0].proposedAmount} {approved[0].currencyCode}
                  <span className="text-xs font-normal text-muted-foreground ml-1.5">
                    (<T source="Cancellation fee" />)
                  </span>
                </span>
              )}
            </div>

            {/* Quick status action right in the header */}
            {mode === "platform" ? (
              <Can ownerOnly>
                <Button
                  variant="outline"
                  onClick={() => setStatusOpen(true)}
                  className="h-8 px-3 rounded-xl text-xs gap-1.5 border-primary/30 hover:border-primary/60 text-foreground font-semibold"
                >
                  <RotateCcw className="size-3.5 text-primary" />
                  <T source="Change booking status" />
                </Button>
              </Can>
            ) : (
              booking?.hasPendingRestoration ? (
                <Button
                  permission="bookings.cancel"
                  variant="outline"
                  onClick={() => setStatusOpen(true)}
                  className="h-8 px-3 rounded-xl text-xs gap-1.5 font-semibold border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-800 dark:text-amber-200 cursor-pointer"
                >
                  <StatusBeacon status="amber" size="sm" ping={true} />
                  <RotateCcw className="size-3.5 text-amber-600 dark:text-amber-400" />
                  <T source="Restoration request pending" />
                </Button>
              ) : approved.length > 0 && (
                <Button
                  permission="bookings.cancel"
                  variant="outline"
                  onClick={() => setStatusOpen(true)}
                  className="h-8 px-3 rounded-xl text-xs gap-1.5 font-semibold cursor-pointer"
                >
                  <RotateCcw className="size-3.5 text-primary" />
                  <T source={booking?.completionStatus === "COMPLETED" ? "Restoration details" : "Request guest restoration"} />
                </Button>
              )
            )}
          </div>

          {approved[0]?.decisionReason && (
            <p className="text-xs text-muted-foreground italic pl-0.5">
              "{approved[0].decisionReason}"
            </p>
          )}
        </div>
      )}

      {/* 1.5 Active Restoration Request Card (Clean Modern Card for Partner & Admin) */}
      {booking?.hasPendingRestoration && (
        <div
          data-testid="cancellation-restoration-pending-card"
          className="rounded-2xl border-2 border-amber-500/40 bg-amber-500/[0.04] p-4.5 space-y-3.5 shadow-2xs motion-safe:animate-in motion-safe:fade-in-0"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/20 pb-3">
            <div className="flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300">
                <RotateCcw className="size-4" />
              </span>
              <div>
                <h4 className="text-xs font-bold text-foreground">
                  <T source="Restoration request awaiting review" />
                </h4>
                <p className="text-[11px] text-muted-foreground">
                  <T source="A request to reinstate cancelled guests has been submitted for platform review." />
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-900 dark:text-amber-200 border border-amber-500/30">
              <StatusBeacon status="amber" size="sm" ping={true} />
              <T source="Pending Review" />
            </span>
          </div>

          {booking.pendingRestorationRequest?.reason && (
            <div className="rounded-xl border border-amber-500/30 bg-card p-3 text-xs space-y-1 shadow-2xs">
              <div className="flex items-center gap-1.5 font-bold text-amber-800 dark:text-amber-300 uppercase tracking-wider text-[10px]">
                <MessageSquare className="size-3 text-amber-600 dark:text-amber-400" />
                <T source="Partner reason for restoration:" />
              </div>
              <p className="italic text-foreground leading-relaxed text-xs">
                "{booking.pendingRestorationRequest.reason}"
              </p>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs text-muted-foreground">
            <div className="flex items-center gap-1.5">
              <Clock className="size-3.5 text-primary shrink-0" />
              <span>
                <T source="Restoration requests close when the tour time slot starts." />
              </span>
            </div>

            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setStatusOpen(true)}
              className="h-8 px-3 text-xs font-semibold rounded-xl border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-800 dark:text-amber-200 gap-1.5 cursor-pointer"
            >
              <RotateCcw className="size-3.5 text-amber-600 dark:text-amber-400" />
              <T source="Manage restoration request" />
            </Button>
          </div>
        </div>
      )}

      {/* 2. Enhanced Pending Cancellation Card (Clean & Comprehensive) */}
      {pending && (() => {
        const snapshot = pending.policySnapshot;
        const ordinals = snapshot?.selectedTravelerOrdinals ?? [];
        const affAdults = pending.affectedAdultCount ?? snapshot?.counts?.adultCount ?? 0;
        const affChildren = pending.affectedChildCount ?? snapshot?.counts?.childCount ?? 0;
        const affInfants = pending.affectedInfantCount ?? snapshot?.counts?.infantCount ?? 0;
        const totalAffected = affAdults + affChildren + affInfants;
        const totalBooking = booking ? (booking.adultCount + booking.childCount + booking.infantCount) : totalAffected;
        const isFull = totalBooking > 0 && totalAffected >= totalBooking;
        const entitlementNum = Number(pending.affectedEntitlementAmount ?? 0);
        const reviewedPending = mode === "platform" ? feeReview : null;
        const shownFee = mode === "platform" ? reviewedPending?.finalFee : pending.proposedAmount;
        const releasedValue = mode === "platform" ? reviewedPending?.valueReleased : Math.max(0, entitlementNum - Number(pending.proposedAmount ?? 0)).toFixed(2);

        return (
          <div className="rounded-2xl border border-amber-500/35 bg-amber-500/[0.04] p-4.5 space-y-4 shadow-2xs">
            {/* Header: Title + Requested timestamp */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/20 pb-3">
              <div className="flex items-center gap-2">
                <span className="flex size-7 items-center justify-center rounded-xl bg-amber-500/15 text-amber-800 dark:text-amber-300">
                  <Clock className="size-4 animate-pulse" />
                </span>
                <div>
                  <h4 className="text-xs font-bold text-foreground">
                    <T source="Cancellation awaiting review" />
                  </h4>
                  <p className="text-[11px] text-muted-foreground">
                    <T source="Submitted" />: {displayDate(pending.requestedAt)}
                  </p>
                  <p className="text-[11px] text-muted-foreground flex items-center gap-1.5 mt-0.5">
                    <span className="font-semibold text-foreground"><T source="Reviewed cancellation fee" /></span>:
                    <bdi dir="ltr" className="font-mono font-bold text-foreground">
                      {shownFee ?? pending.proposedAmount} {pending.currencyCode}
                    </bdi>
                  </p>
                </div>
              </div>
              <span className={cn(
                "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold",
                isFull
                  ? "bg-rose-500/10 text-rose-800 dark:text-rose-300 border border-rose-500/20"
                  : "bg-amber-500/15 text-amber-900 dark:text-amber-200 border border-amber-500/30"
              )}>
                {isFull ? <XCircle className="size-3.5" /> : <Users className="size-3.5" />}
                {isFull ? (
                  <T source="Full cancellation ({count} guests)" values={{ count: totalAffected }} />
                ) : (
                  <T source="Partial cancellation ({count} of {total} guests)" values={{ count: totalAffected, total: totalBooking }} />
                )}
              </span>
            </div>

            {/* Travelers being cancelled (Clean counts) */}
            <div className="space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                <T source="Travelers being cancelled" />
              </p>
              {(() => {
                const cancAdults = ordinals.length > 0 && booking
                  ? ordinals.filter((ord) => ord < booking.adultCount).length
                  : affAdults;
                const cancChildren = ordinals.length > 0 && booking
                  ? ordinals.filter((ord) => ord >= booking.adultCount && ord < booking.adultCount + booking.childCount).length
                  : affChildren;
                const cancInfants = ordinals.length > 0 && booking
                  ? ordinals.filter((ord) => ord >= booking.adultCount + booking.childCount).length
                  : affInfants;

                const namedCanceled = ordinals
                  .map((ord) => booking?.passengers?.find((p) => p.ordinal === ord)?.name?.trim())
                  .filter((n): n is string => Boolean(n && !/^Adult \d+|^Child \d+|^Infant \d+$/i.test(n)));

                const remAdults = booking ? Math.max(0, booking.adultCount - cancAdults) : 0;
                const remChildren = booking ? Math.max(0, booking.childCount - cancChildren) : 0;
                const remInfants = booking ? Math.max(0, booking.infantCount - cancInfants) : 0;
                const remTotal = remAdults + remChildren + remInfants;

                const remainingOrdinals = booking
                  ? Array.from({ length: totalBooking }, (_, i) => i).filter((ord) => !ordinals.includes(ord))
                  : [];
                const namedRemaining = remainingOrdinals
                  .map((ord) => booking?.passengers?.find((p) => p.ordinal === ord)?.name?.trim())
                  .filter((n): n is string => Boolean(n && !/^Adult \d+|^Child \d+|^Infant \d+$/i.test(n)));

                return (
                  <div className="space-y-2">
                    <div className="flex flex-wrap gap-2 text-xs font-semibold">
                      {cancAdults > 0 && (
                        <span className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-rose-900 dark:text-rose-200 shadow-2xs">
                          <User className="size-3.5 text-rose-600 dark:text-rose-400" />
                          <span>{cancAdults} {cancAdults === 1 ? t("Adult") : t("Adults")}</span>
                        </span>
                      )}
                      {cancChildren > 0 && (
                        <span className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-rose-900 dark:text-rose-200 shadow-2xs">
                          <UserCheck className="size-3.5 text-rose-600 dark:text-rose-400" />
                          <span>{cancChildren} {cancChildren === 1 ? t("Child") : t("Children")}</span>
                        </span>
                      )}
                      {cancInfants > 0 && (
                        <span className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-rose-900 dark:text-rose-200 shadow-2xs">
                          <Users className="size-3.5 text-rose-600 dark:text-rose-400" />
                          <span>{cancInfants} {cancInfants === 1 ? t("Infant") : t("Infants")}</span>
                        </span>
                      )}
                    </div>
                    {namedCanceled.length > 0 && (
                      <p className="text-[11px] text-muted-foreground">
                        <span className="font-semibold text-foreground"><T source="Guest names" />:</span> {namedCanceled.join(", ")}
                      </p>
                    )}

                    {/* Remaining active travelers if partial */}
                    {booking && !isFull && remTotal > 0 && (
                      <div className="pt-1.5">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1.5">
                          <T source="Remaining active travelers" />
                        </p>
                        <div className="flex flex-wrap gap-2 text-xs font-semibold">
                          {remAdults > 0 && (
                            <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-emerald-900 dark:text-emerald-200 shadow-2xs">
                              <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                              <span>{remAdults} {remAdults === 1 ? t("Adult") : t("Adults")}</span>
                            </span>
                          )}
                          {remChildren > 0 && (
                            <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-emerald-900 dark:text-emerald-200 shadow-2xs">
                              <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                              <span>{remChildren} {remChildren === 1 ? t("Child") : t("Children")}</span>
                            </span>
                          )}
                          {remInfants > 0 && (
                            <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-emerald-900 dark:text-emerald-200 shadow-2xs">
                              <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                              <span>{remInfants} {remInfants === 1 ? t("Infant") : t("Infants")}</span>
                            </span>
                          )}
                        </div>
                        {namedRemaining.length > 0 && (
                          <p className="text-[11px] text-muted-foreground mt-1">
                            <span className="font-semibold text-foreground"><T source="Guest names" />:</span> {namedRemaining.join(", ")}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* Extras cancelled */}
            {canceledExtras(pending)}

            {/* Modern Financial Impact Equation: Tour Value − Fee = Refund (Partner only - Platform admin sees interactive fee controls & Live Price Preview) */}
            {mode === "partner" && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground px-0.5">
                  <T source="Financial Impact Breakdown" />
                </p>
                <CancellationFinancialStrip
                  tourAmount={pending.affectedEntitlementAmount ?? "0.00"}
                  feeAmount={shownFee ?? "0.00"}
                  refundAmount={releasedValue ?? "0.00"}
                  currency={pending.currencyCode}
                  isPending={true}
                  isPartial={totalAffected > 0 && totalAffected < totalBooking}
                />
              </div>
            )}

            {/* Partner's Request Note */}
            {pending.requestNote && (
              <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3 text-xs space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-amber-900 dark:text-amber-200">
                  <Info className="size-3.5 text-amber-600 dark:text-amber-400" />
                  <T source="Partner note" />
                </div>
                <p className="italic text-foreground leading-relaxed pl-5">"{pending.requestNote}"</p>
              </div>
            )}

            {/* Partner View: ONLY Withdraw button + clear explanation */}
            {mode === "partner" && !pending.automatic && (
              <div className="pt-2 border-t border-amber-500/20 space-y-2">
                <p className="text-xs text-muted-foreground">
                  <T source="This request is waiting for Admin review. You can withdraw it while it remains pending." />
                </p>
                <Button
                  permission="bookings.cancel"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void act("WITHDRAW")}
                  className="h-9 px-4 text-xs font-semibold rounded-xl border-border/80 hover:bg-muted/50 cursor-pointer"
                >
                  <RotateCcw className="size-3.5 mr-1.5" />
                  <T source="Withdraw cancellation request" />
                </Button>
              </div>
            )}

            {/* Platform Admin Review Controls (Cancellation Fee Method + Notes + Actions) */}
            {mode === "platform" && (
              <div className="space-y-3.5 pt-3 border-t border-amber-500/20">
                <div className="space-y-1">
                  <h5 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    <T source="Cancellation Fee Method" />
                  </h5>
                </div>

                <CancellationFeeControls
                  feeMode={feeMode}
                  onChangeFeeMode={(value) => {
                    setDirty(true);
                    setFeeMode(value);
                  }}
                  feeValue={feeValue}
                  onChangeFeeValue={(value) => {
                    setDirty(true);
                    setFeeValue(value);
                  }}
                  ageFees={ageFees}
                  onChangeAgeFees={(value) => {
                    setDirty(true);
                    setAgeFees(value);
                  }}
                  entitlement={currentEntitlement}
                  policyFee={currentPolicyFee}
                  currencyCode={currentCurrency}
                  travelerCounts={currentTravelerCounts}
                  reviewedFee={feeReview?.finalFee ?? null}
                  reviewError={feeReviewState.error}
                  isReviewLoading={feeReviewState.loading}
                  disabled={busy}
                  selectAriaLabel={t("Cancellation fee")}
                  inputAriaLabel={t("Fee value")}
                />

                {preview?.collectionRevision && (
                  <div className="pt-2 border-t border-border/50">
                    <label className="block space-y-1 text-xs">
                      <span className="font-semibold text-muted-foreground">
                        <T source="Revised expected FP collection" /> ({preview.collectionRevision.currency})
                      </span>
                      <Input
                        aria-label={t("Revised expected FP collection")}
                        inputMode="decimal"
                        value={revisedCollection}
                        onChange={(event) => setRevisedCollection(event.target.value)}
                        className="h-8 font-mono text-xs rounded-lg"
                      />
                    </label>
                  </div>
                )}

                {/* Decision reason / notes */}
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="cancellation-decision-note"
                      className="text-xs font-bold uppercase tracking-wider text-muted-foreground"
                    >
                      <T source="Decision reason / notes" />
                    </label>
                    <span
                      className={cn(
                        "text-[11px] font-mono",
                        reason.trim().length >= 10
                          ? "text-emerald-700 dark:text-emerald-300 font-semibold"
                          : "text-muted-foreground"
                      )}
                    >
                      {reason.length} / 1000
                    </span>
                  </div>
                  <textarea
                    ref={reasonInputRef}
                    id="cancellation-decision-note"
                    aria-label={t("Decision reason / notes")}
                    maxLength={1000}
                    value={reason}
                    disabled={busy}
                    onChange={(event) => {
                      setReason(event.target.value);
                      if (validationError) setValidationError(null);
                    }}
                    placeholder={t(
                      "Decision reason (min 10 characters for waiver, override, or rejection)..."
                    )}
                    className={cn(
                      "h-16 w-full rounded-xl border bg-background p-2.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring resize-none font-sans transition-colors",
                      validationError ? "border-rose-500 ring-2 ring-rose-500/20" : "border-input"
                    )}
                  />
                </div>

                {/* Validation Error Alert if any */}
                {validationError && (
                  <div
                    ref={validationAlertRef}
                    role="alert"
                    className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-800 dark:text-rose-200 animate-in fade-in"
                  >
                    <AlertCircle className="size-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                    <div className="flex-1 font-semibold">{t(validationError)}</div>
                  </div>
                )}

                {/* Action Buttons */}
                <div className="flex flex-wrap gap-2 pt-1 border-t border-amber-500/20">
                  <Button
                    permission="bookings.exceptions"
                    disabled={reviewedActionDisabled}
                    onClick={() =>
                      void act(feeMode === "POLICY" ? "APPLY" : feeMode === "FREE" ? "WAIVE" : "OVERRIDE")
                    }
                    className="h-9 px-4 text-xs rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer shadow-2xs"
                  >
                    <Check className="size-3.5 mr-1" />
                    <T source="Approve cancellation" />
                  </Button>
                  {!pending.automatic && (
                    <Button
                      permission="bookings.exceptions"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void act("REJECT")}
                      className="h-9 px-4 text-xs rounded-xl border-rose-500/40 text-rose-700 hover:bg-rose-500/10 cursor-pointer"
                    >
                      <XCircle className="size-3.5 mr-1" />
                      <T source="Reject request" />
                    </Button>
                  )}
                  {!pending.automatic && (
                    <Button
                      permission="bookings.cancel"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void act("WITHDRAW")}
                      className="h-9 px-4 text-xs rounded-xl border-border/80 hover:bg-muted/50 cursor-pointer"
                    >
                      <RotateCcw className="size-3.5 mr-1.5" />
                      <T source="Withdraw cancellation request" />
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* 3. Active Cancellation Builder */}
      {active && !pending && !editingCancellation && booking && (
        <div className="space-y-4 rounded-2xl border border-border/70 bg-card p-4 shadow-2xs">
          {/* Header & Entire Booking Button */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              <T source="Travelers to Cancel" />
            </h4>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() =>
                setSelected(selected.length === totalCount ? [] : Array.from({ length: totalCount }, (_, i) => i))
              }
              className="h-8 text-xs rounded-xl font-medium shrink-0 cursor-pointer"
            >
              {selected.length === totalCount ? <T source="Deselect all" /> : <T source="Entire booking" />}
            </Button>
          </div>

          {/* Traveler Cards Grid */}
          <div className="grid gap-2 sm:grid-cols-2">
            {Array.from({ length: totalCount }, (_, ordinal) => {
              const isAdult = ordinal < booking.adultCount;
              const isChild = ordinal >= booking.adultCount && ordinal < booking.adultCount + booking.childCount;
              const label = isAdult
                ? `${t("Adult")} ${ordinal + 1}`
                : isChild
                ? `${t("Child")} ${ordinal - booking.adultCount + 1}`
                : `${t("Infant")} ${ordinal - booking.adultCount - booking.childCount + 1}`;
              const name = booking.passengers?.find((item) => item.ordinal === ordinal)?.name;
              const isChecked = selected.includes(ordinal);
              return (
                <label
                  key={ordinal}
                  className={cn(
                    "flex items-center justify-between gap-2.5 rounded-xl border p-2.5 text-xs transition-all cursor-pointer select-none",
                    isChecked
                      ? "border-rose-500/40 bg-rose-500/[0.06] text-rose-950 dark:text-rose-100 shadow-2xs"
                      : "border-border/60 bg-muted/20 hover:bg-muted/40 text-foreground"
                  )}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <div
                      className={cn(
                        "size-6 rounded-lg flex items-center justify-center shrink-0",
                        isChecked ? "bg-rose-500/20 text-rose-700 dark:text-rose-300" : "bg-muted text-muted-foreground"
                      )}
                    >
                      {isAdult ? (
                        <User className="size-3.5" />
                      ) : isChild ? (
                        <UserCheck className="size-3.5" />
                      ) : (
                        <Users className="size-3.5" />
                      )}
                    </div>
                    <div className="min-w-0 truncate">
                      <p className="font-semibold truncate">{name || label}</p>
                      {name && <p className="text-[10px] text-muted-foreground">{label}</p>}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    disabled={busy}
                    checked={isChecked}
                    onChange={(event) => {
                      if (validationError) setValidationError(null);
                      setSelected((old) =>
                        event.target.checked ? [...old, ordinal].sort((a, b) => a - b) : old.filter((i) => i !== ordinal)
                      );
                    }}
                    className="size-4 rounded border-border text-rose-600 focus:ring-rose-500 shrink-0 cursor-pointer"
                  />
                </label>
              );
            })}
          </div>

          {selected.length === 0 && (
            <p className="text-xs text-amber-700 dark:text-amber-300 flex items-center gap-1.5 pt-0.5">
              <AlertTriangle className="size-3.5 shrink-0" />
              <T source="Select at least one traveler to calculate cancellation fees." />
            </p>
          )}

          {/* Extras to cancel if available */}
          {preview?.extraServiceOptions &&
            preview.extraServiceOptions.some((option) => extraAgeTypes.some((age) => option.max[age.key] > 0)) && (() => {
              const activeOptions = preview.extraServiceOptions.filter((option) =>
                extraAgeTypes.some((age) => option.max[age.key] > 0)
              );
              const allExtrasAutoAllocated = activeOptions.every((option) =>
                extraAgeTypes.every((age) => option.min[age.key] === option.max[age.key])
              );

              return (
                <div className="space-y-3.5 rounded-2xl border border-border/70 bg-muted/20 p-4">
                  {/* Section Title & Status Badge */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-2.5">
                    <div className="flex items-center gap-2">
                      <Sparkles className="size-3.5 text-[#d4af37]" />
                      <h5 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        <T source="Extras to cancel" />
                      </h5>
                    </div>
                    {allExtrasAutoAllocated ? (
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

                  {/* Context Note explaining why it is locked or what to do */}
                  {allExtrasAutoAllocated ? (
                    <div className="flex items-start gap-2.5 rounded-xl border border-border/60 bg-background/80 p-3 text-xs text-muted-foreground">
                      <Info className="size-4 shrink-0 mt-0.5 text-[#d4af37]" />
                      <div className="space-y-0.5">
                        <p className="font-semibold text-foreground text-xs">
                          <T source="Why are these quantities locked?" />
                        </p>
                        <p className="text-[11px] leading-relaxed text-muted-foreground">
                          <T source="These add-ons are locked because all selected travelers hold these services. When canceling these travelers, their associated extras are automatically canceled in full." />
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
                      <AlertCircle className="size-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                      <div className="space-y-0.5">
                        <p className="font-semibold text-xs">
                          <T source="Choose quantities to cancel" />
                        </p>
                        <p className="text-[11px] leading-relaxed">
                          <T source="Choose how many extras belong to the guests being canceled. Delivered services remain protected." />
                        </p>
                      </div>
                    </div>
                  )}

                  {/* List of Extra Services */}
                  <div className="space-y-2.5">
                    {activeOptions.map((option) => {
                      const isOptionLocked = extraAgeTypes.every(
                        (age) => option.min[age.key] === option.max[age.key]
                      );

                      if (isOptionLocked) {
                        return (
                          <div
                            key={option.id}
                            className="rounded-xl border border-border/70 bg-background/90 p-3 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-foreground">{t(option.label)}</span>
                              <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                                <Lock className="size-2.5" />
                                <T source="Auto-allocated" />
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              {extraAgeTypes
                                .filter((age) => option.quantities[age.key] > 0)
                                .map((age) => (
                                  <div
                                    key={age.unit}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-border/80 bg-muted/40 px-2.5 py-1 text-xs font-medium text-foreground"
                                  >
                                    <span className="size-1.5 rounded-full bg-emerald-500 shrink-0" />
                                    <span className="font-bold">{option.quantities[age.key]}</span>
                                    <span>{t(age.label)}</span>
                                  </div>
                                ))}
                            </div>
                          </div>
                        );
                      }

                      return (
                        <fieldset
                          key={option.id}
                          className="rounded-xl border border-amber-500/30 bg-amber-500/[0.03] p-3 space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <legend className="text-xs font-bold text-foreground">{t(option.label)}</legend>
                            <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                              <T source="Adjustment needed" />
                            </span>
                          </div>

                          <div className="grid gap-2.5 sm:grid-cols-3">
                            {extraAgeTypes
                              .filter((age) => option.max[age.key] > 0)
                              .map((age) => {
                                const isAgeFixed = option.min[age.key] === option.max[age.key];
                                const currentVal =
                                  requestedExtras?.[option.id]?.[age.key] ?? option.quantities[age.key];

                                if (isAgeFixed) {
                                  return (
                                    <div key={age.unit} className="space-y-1 text-xs">
                                      <span className="text-muted-foreground text-[11px] block">
                                        {t(age.label)} · <T source="Auto-allocated" />
                                      </span>
                                      <div className="h-8 rounded-lg border border-border/70 bg-muted/50 px-2.5 flex items-center justify-between text-xs font-mono text-muted-foreground">
                                        <span>{currentVal}</span>
                                        <Lock className="size-3 text-muted-foreground/60" />
                                      </div>
                                    </div>
                                  );
                                }

                                return (
                                  <div key={age.unit} className="space-y-1 text-xs">
                                    <div className="font-semibold text-foreground text-[11px] flex items-center justify-between">
                                      <label htmlFor={`extra-${option.id}-${age.key}`}>
                                        {t(age.label)} ({option.min[age.key]}–{option.max[age.key]})
                                      </label>
                                      <span className="text-[10px] text-amber-700 dark:text-amber-400 font-medium">
                                        <T
                                          source="Choose {min}–{max}"
                                          values={{ min: option.min[age.key], max: option.max[age.key] }}
                                        />
                                      </span>
                                    </div>
                                    <Input
                                      id={`extra-${option.id}-${age.key}`}
                                      type="number"
                                      min={option.min[age.key]}
                                      max={option.max[age.key]}
                                      step={1}
                                      value={currentVal}
                                      disabled={busy}
                                      onChange={(event) => {
                                        const values = Object.fromEntries(
                                          preview.extraServiceOptions!.map((row) => [
                                            row.id,
                                            { ...(requestedExtras?.[row.id] ?? row.quantities) },
                                          ])
                                        );
                                        values[option.id]![age.key] = Number(event.target.value);
                                        setExtraSelection({ key: selectedKey, values });
                                      }}
                                      className="h-8 text-xs font-mono rounded-lg border-primary/40 focus:border-primary"
                                    />
                                  </div>
                                );
                              })}
                          </div>
                        </fieldset>
                      );
                    })}
                  </div>

                  {preview.needsExtraServiceSelection && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setExtraSelection({
                          key: selectedKey,
                          values: Object.fromEntries(preview.extraServiceOptions!.map((row) => [row.id, row.quantities])),
                        })
                      }
                      className="h-8 text-xs font-medium cursor-pointer"
                    >
                      <T source="Confirm extra quantities" />
                    </Button>
                  )}
                </div>
              );
            })()}

          {/* Calculating Preview Loading */}
          {previewBusy && (
            <div
              role="status"
              className="rounded-xl border border-border/60 bg-muted/15 p-3 flex items-center justify-center gap-2 text-xs text-muted-foreground"
            >
              <LoaderCircle className="size-4 animate-spin text-primary" />
              <T source="Calculating cancellation fee…" />
            </div>
          )}

          {/* Preview Error */}
          {previewError && (
            <div
              role="alert"
              className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 flex items-center justify-between text-xs text-destructive"
            >
              <span>{t(previewError)}</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setRetry((value) => value + 1)}
                className="h-7 text-xs rounded-lg cursor-pointer"
              >
                <T source="Retry" />
              </Button>
            </div>
          )}

          {/* Reviewed Financial Preview Card (Partner view only; Platform Admin sees interactive Live Price Preview in fee controls below) */}
          {mode === "partner" && preview && !previewBusy && (
            <div className="rounded-xl border border-primary/20 bg-primary/[0.03] p-3.5 space-y-2.5 shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  <T source="Financial Preview" />
                </span>
                {preview.automaticallyFree && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                    <CheckCircle2 className="size-3" />
                    <T source="Free cancellation under policy" />
                  </span>
                )}
              </div>
              <CancellationFinancialStrip
                tourAmount={preview.confirmedB2bEntitlement}
                feeAmount={feeReview?.finalFee ?? preview.proposedCharge}
                refundAmount={feeReview?.valueReleased ?? "0.00"}
                currency={preview.currencyCode}
                policyFee={preview.proposedCharge}
                isPartial={Boolean(
                  preview.counts &&
                  booking &&
                  (preview.counts.adultCount + preview.counts.childCount + preview.counts.infantCount) <
                  (booking.adultCount + booking.childCount + booking.infantCount)
                )}
                feeCustomInfo={feeMode !== "POLICY" ? `${feeReview?.finalFee ?? "—"} ${preview.currencyCode} (${feeMode === "FREE" ? t("Waived") : feeMode === "PERCENTAGE" ? `${feeValue || 0}%` : t(feeMode)})` : null}
              />
            </div>
          )}
        </div>
      )}

      {/* 4. Revise Cancellation Fee & Reason (Owner) */}
      {isOwner && approved.length > 0 && editingCancellation && (
        <div className="space-y-3.5 rounded-2xl border border-border/70 bg-card p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Pencil className="size-3 text-muted-foreground" />
              <T source="Revise fee" />
            </p>
            {active && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => {
                  setEditingCancellation(false);
                  setFeeMode("POLICY");
                  setFeeValue("");
                  setReason("");
                  setValidationError(null);
                }}
                className="h-6 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <T source="Cancel" />
              </Button>
            )}
          </div>

          {approved.length > 1 && (
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground">
                <T source="Approved cancellation" />
              </label>
              <Select
                aria-label={t("Approved cancellation")}
                disabled={busy}
                value={caseId}
                onChange={(event) => setCaseId(event.target.value)}
                className="h-9 text-xs rounded-xl"
              >
                {approved.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.finalAmount} {item.currencyCode} — {item.decisionReason || item.requestNote}
                  </option>
                ))}
              </Select>
            </div>
          )}

          <CancellationFeeControls
            feeMode={feeMode}
            onChangeFeeMode={value => {setDirty(true);setFeeMode(value);}}
            feeValue={feeValue}
            onChangeFeeValue={value => {setDirty(true);setFeeValue(value);}}
            ageFees={ageFees}
            onChangeAgeFees={value => {setDirty(true);setAgeFees(value);}}
            entitlement={currentEntitlement}
            policyFee={currentPolicyFee}
            previousApprovedFee={currentPreviousApprovedFee}
            currencyCode={currentCurrency}
            travelerCounts={currentTravelerCounts}
            reviewedFee={feeReview?.finalFee ?? null}
            reviewError={feeReviewState.error}
            isReviewLoading={feeReviewState.loading}
            disabled={busy}
            selectAriaLabel={t("Cancellation fee")}
            inputAriaLabel={t("Fee value")}
          />

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="cancellation-note"
                className="text-xs text-muted-foreground font-medium"
              >
                <T source="Reason" />
              </label>
              <span
                className={cn(
                  "text-[11px] font-mono",
                  reason.trim().length >= 10
                    ? "text-emerald-700 dark:text-emerald-300 font-semibold"
                    : "text-muted-foreground"
                )}
              >
                {reason.length} / 1000
              </span>
            </div>
            <textarea
              ref={reasonInputRef}
              id="cancellation-note"
              aria-label={t("Reason")}
              maxLength={1000}
              value={reason}
              disabled={busy}
              onChange={(event) => {
                setReason(event.target.value);
                if (validationError) setValidationError(null);
              }}
              placeholder={t("Reason for change (min 10 characters)...")}
              className={cn(
                "h-16 w-full rounded-xl border bg-background p-2.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring resize-none font-sans transition-colors",
                validationError ? "border-rose-500 ring-2 ring-rose-500/20" : "border-input"
              )}
            />
          </div>

          {/* Validation Alert Right Above Action */}
          {validationError && (
            <div
              ref={validationAlertRef}
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-800 dark:text-rose-200 animate-in fade-in"
            >
              <AlertCircle className="size-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
              <div className="flex-1 font-semibold">{t(validationError)}</div>
            </div>
          )}

          <Button
            permission="bookings.exceptions"
            disabled={reviewedActionDisabled || !caseId}
            onClick={() => void act("FEE_EDIT")}
            className="fp-primary-action h-9 px-4 rounded-xl text-xs font-bold gap-1.5 hover:bg-[#121c38] shadow-2xs cursor-pointer transition-all"
          >
            {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
            <T source="Save cancellation fee and reason" />
          </Button>
        </div>
      )}

      {/* 5. Admin Fee Controls & Overrides (for Active new cancellation) */}
      {mode === "platform" && active && !pending && !editingCancellation && (
        <div className="rounded-2xl border border-border/70 bg-card p-4 space-y-3 shadow-2xs">
          <CancellationFeeControls
            feeMode={feeMode}
            onChangeFeeMode={value => {setDirty(true);setFeeMode(value);}}
            feeValue={feeValue}
            onChangeFeeValue={value => {setDirty(true);setFeeValue(value);}}
            ageFees={ageFees}
            onChangeAgeFees={value => {setDirty(true);setAgeFees(value);}}
            entitlement={currentEntitlement}
            policyFee={currentPolicyFee}
            currencyCode={currentCurrency}
            travelerCounts={currentTravelerCounts}
            reviewedFee={feeReview?.finalFee ?? null}
            reviewError={feeReviewState.error}
            isReviewLoading={feeReviewState.loading}
            disabled={busy}
            selectAriaLabel={t("Cancellation fee")}
            inputAriaLabel={t("Fee value")}
          />
          {preview?.collectionRevision && (
            <div className="pt-2 border-t border-border/50">
              <label className="block space-y-1 text-xs">
                <span className="font-semibold text-muted-foreground">
                  <T source="Revised expected FP collection" /> ({preview.collectionRevision.currency})
                </span>
                <Input
                  aria-label={t("Revised expected FP collection")}
                  inputMode="decimal"
                  value={revisedCollection}
                  onChange={(event) => setRevisedCollection(event.target.value)}
                  className="h-8 font-mono text-xs rounded-lg"
                />
              </label>
            </div>
          )}
        </div>
      )}

      {/* 6. Reason & Operational Note (Shown for Active new cancellation) */}
      {booking && active && !pending && !editingCancellation && (
        <div className="rounded-2xl border border-border/70 bg-card p-4 space-y-2 shadow-2xs">
          <div className="flex items-center justify-between">
            <label
              htmlFor="cancellation-note"
              className="text-xs font-bold uppercase tracking-wider text-muted-foreground"
            >
              <T source="Reason" />
            </label>
            <span
              className={cn(
                "text-[11px] font-mono",
                reason.trim().length >= 10
                  ? "text-emerald-700 dark:text-emerald-300 font-semibold"
                  : "text-muted-foreground"
              )}
            >
              {reason.length} / 1000
            </span>
          </div>
          <textarea
            ref={reasonInputRef}
            id="cancellation-note"
            aria-label={t("Reason")}
            maxLength={1000}
            value={reason}
            disabled={busy}
            onChange={(event) => {
              setReason(event.target.value);
              if (validationError) setValidationError(null);
            }}
            placeholder={t(
              mode === "partner" && !preview?.automaticallyFree
                ? "Explain the late cancellation request (min 10 characters)..."
                : "Reason (min 10 characters)..."
            )}
            className={cn(
              "h-18 w-full rounded-xl border bg-background p-2.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring resize-none font-sans transition-colors",
              validationError ? "border-rose-500 ring-2 ring-rose-500/20" : "border-input"
            )}
          />
        </div>
      )}

      {/* Modern Validation Alert displayed right before Action Buttons (no scrolling up!) */}
      {validationError && active && !pending && !editingCancellation && (
        <div
          ref={validationAlertRef}
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-800 dark:text-rose-200 animate-in fade-in"
        >
          <AlertCircle className="size-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
          <div className="flex-1 font-semibold">{t(validationError)}</div>
        </div>
      )}

      {/* 7. Primary Action Button (for Active) */}
      {active && !pending && !editingCancellation && (
        <Button
          permission="bookings.cancel"
          size="lg"
          disabled={
            busy ||
            previewBusy ||
            reviewedActionDisabled ||
            !preview ||
            !selected.length ||
            previewKey !== reviewKey ||
            Boolean(preview.needsExtraServiceSelection)
          }
          onClick={() => void act("CANCEL")}
          className={cn(
            "w-full h-11 rounded-xl text-xs font-bold shadow-xs gap-2 cursor-pointer transition-all",
            mode === "platform"
              ? "bg-rose-600 hover:bg-rose-700 text-white"
              : preview?.automaticallyFree
              ? "bg-emerald-700 hover:bg-emerald-800 text-white"
              : "fp-primary-action hover:bg-[#c29d2b]"
          )}
        >
          {busy ? <LoaderCircle className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
          <T
            source={
              mode === "platform"
                ? "Confirm and Cancel Booking"
                : preview?.automaticallyFree
                ? "Confirm free cancellation"
                : "Send cancellation request"
            }
          />
        </Button>
      )}

      {/* 8. Edit Approved Cancellation Trigger (when not currently editing) */}
      {isOwner && approved.length > 0 && !editingCancellation && (
        <div className="rounded-xl border border-border/60 bg-muted/20 p-3 flex items-center justify-between gap-3">
          <p className="text-xs font-semibold text-foreground">
            <T source="Existing cancellation records" />
          </p>
          <Button
            permission="bookings.exceptions"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => setEditingCancellation(true)}
            className="h-7 text-xs gap-1.5 font-medium shrink-0 cursor-pointer"
          >
            <Pencil className="size-3 text-muted-foreground" />
            <T source="Edit an approved cancellation" />
          </Button>
        </div>
      )}

      {/* 9. Status Correction & Restoration Button for Active Bookings */}
      {active && booking?.exceptionStatus !== "CANCELLED" && (
        <div className="flex items-center gap-2 pt-1">
          {mode === "platform" ? (
            <Can ownerOnly>
              <Button
                variant="outline"
                onClick={() => setStatusOpen(true)}
                className="h-8 px-3 rounded-xl text-xs gap-1.5 border-primary/30 hover:border-primary/60 text-foreground font-semibold cursor-pointer"
              >
                <RotateCcw className="size-3.5 text-primary" />
                <T source="Change booking status" />
              </Button>
            </Can>
          ) : (
            approved.length > 0 && (
              <Button
                permission="bookings.cancel"
                variant="outline"
                onClick={() => setStatusOpen(true)}
                className="h-8 px-3 rounded-xl text-xs gap-1.5 font-semibold cursor-pointer"
              >
                <RotateCcw className="size-3.5 text-primary" />
                <T source="Request guest restoration" />
              </Button>
            )
          )}
        </div>
      )}

      {statusOpen && (
        <BookingStatusCorrectionDialog
          bookingId={bookingId}
          mode={mode}
          onClose={() => setStatusOpen(false)}
          onCloseAll={() => {
            setStatusOpen(false);
            onClose?.();
          }}
          onChanged={async () => {
            await reload();
            onChanged?.();
          }}
        />
      )}

      {/* 10. Cancellation & Revision History (Modern Collapsible) */}
      {(pastHistory.length > 0 || revisions.length > 0) && (
        <details
          open={!active || pastHistory.length === 1}
          className="group rounded-xl border border-border/70 bg-card/60 p-3 shadow-2xs transition-colors"
        >
          <summary className="flex cursor-pointer list-none items-center justify-between rounded-md text-xs font-semibold text-foreground select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
            <span className="flex items-center gap-2">
              <History className="size-3.5 text-muted-foreground group-hover:text-foreground transition-colors" />
              <span className="font-bold uppercase tracking-wider text-muted-foreground group-hover:text-foreground transition-colors">
                <T source="Cancellation history" />
              </span>
              <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-muted text-muted-foreground border border-border/50">
                {pastHistory.length + revisions.length}
              </span>
            </span>
            <ChevronDown className="size-3.5 text-muted-foreground transition-transform duration-200 group-open:rotate-180" />
          </summary>

          <div className="mt-3 pt-2.5 border-t border-border/50 space-y-1.5">
            {pastHistory.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-border/60 bg-muted/15 p-2.5 text-xs space-y-1.5"
              >
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                    <span className="size-1.5 rounded-full bg-rose-500" />
                    {item.status === "RESTORED" ? t("Booking restored") : localizedCode(item.status, t)}
                    {item.requestedAt && (
                      <span className="text-[11px] text-muted-foreground ml-1">
                        · {displayDate(item.requestedAt)}
                      </span>
                    )}
                  </span>
                  <span className="font-mono font-bold text-foreground">
                    {item.finalAmount ?? item.proposedAmount} {item.currencyCode}
                  </span>
                </div>
                {item.decisionReason && (
                  <p className="text-muted-foreground italic text-[11px] pl-1">
                    "{item.decisionReason}"
                  </p>
                )}
                {item.requestNote && item.requestNote !== item.decisionReason && (
                  <p className="text-[11px] text-muted-foreground pl-1">
                    <span className="font-medium text-foreground"><T source="Note" />:</span> {item.requestNote}
                  </p>
                )}
                {canceledTravelers(item)}
                {canceledExtras(item)}
              </div>
            ))}

            {revisions.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-border/60 bg-muted/15 p-2.5 text-xs space-y-1"
              >
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                    <RotateCcw className="size-3 text-primary" />
                    {t(item.action === "RESTORE" ? "Booking restored" : "Cancellation fee updated")}
                  </span>
                  <span className="text-[11px] text-muted-foreground">{item.actor.name}</span>
                </div>
                {item.before?.cancellation && item.after?.cancellation && (
                  <p className="font-mono text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                    <T
                      source="Fee: {before} → {after}"
                      values={{
                        before: `${item.before.cancellation.finalAmount ?? "0.00"} ${
                          item.before.cancellation.currencyCode ?? ""
                        }`,
                        after: `${item.after.cancellation.finalAmount ?? "0.00"} ${
                          item.before.cancellation.currencyCode ?? ""
                        }`,
                      }}
                    />
                  </p>
                )}
                {item.before?.cancellation?.decisionReason && (
                  <p className="text-muted-foreground text-[11px]">
                    <T source="Previous decision" />: {item.before.cancellation.decisionReason}
                  </p>
                )}
                {item.reason && (
                  <p className="text-[11px] text-foreground pl-1">{item.reason}</p>
                )}
              </div>
            ))}
          </div>
        </details>
      )}
    </section>
  );
}
