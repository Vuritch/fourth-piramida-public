"use client";
import { UploadPhotoTools } from "@/components/upload-photo-tools";

import { Fragment, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowRightLeft,
  ArrowUpRight,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Coins,
  Download,
  History,
  LoaderCircle,
  Pencil,
  Plus,
  Receipt,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import { requestErrorMessage, readApiData, fetchApiResponse as fetch } from "@/lib/api-fetch";
import { broadcastFinanceUpdated } from "@/lib/finance-events";
import { uiDateTimeFormat, currentUiLocale  } from "@/lib/locale-format";
import { T, useT } from "@/components/localization-provider";
import { localizedCode } from "@/components/localized-code";
import { PendingFinancialRequest } from "@/lib/pending-financial-request";
import { Button } from "@/components/access-button";
import { useCan } from "@/components/access-provider";
import {
  DialogRoot,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogBody,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { toast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import {
  reportFormError,
  type FieldErrorRule,
} from "@/lib/form-error-feedback";

const collectionFieldRules: readonly FieldErrorRule[] = [
  { pattern: /amount|currency/i, selector: "#collection-amount" },
  { pattern: /method/i, selector: "#collection-method" },
  { pattern: /receipt/i, selector: "#collection-receipt" },
  { pattern: /reference/i, selector: "#collection-reference" },
  { pattern: /note|refund/i, selector: "#collection-note" },
  { pattern: /reconcile/i, selector: "#collection-reconcile-reason" },
  { pattern: /rate/i, selector: "#collection-fx-rate" },
  { pattern: /fx.*reason|conversion/i, selector: "#collection-fx-reason" },
  { pattern: /reverse.*reason|correction/i, selector: "#collection-reverse-reason" },
];

type Method = Readonly<{ code: string; name: string; requiresReference: boolean; requiresReceipt: boolean }>;
type Collection = Readonly<{
  id: string;
  recordingSource?: string;
  collector: "PARTNER" | "FOURTH_PIRAMIDA";
  kind: "PAYMENT" | "REFUND" | "REVERSAL";
  signedAmount: string;
  currencyCode: string;
  methodCode: string;
  occurredAt: string;
  reference: string | null;
  note: string | null;
  receiptStorageKey: string | null;
  reversedBy: { id: string } | null;
  reversalOfId?: string | null;
  conversion: {
    settlementSignedAmount: string;
    settlementCurrencyCode: string;
    unitsPerSource: string;
    approvedAt: string;
    reason: string;
  } | null;
}>;

type CollectionConfirmationRequest = Readonly<{
  id: string;
  bookingId: string;
  partnerCompanyId: string;
  requestId: string;
  collector: "PARTNER" | "FOURTH_PIRAMIDA";
  kind: "PAYMENT" | "REFUND" | "REVERSAL";
  amount: string;
  currencyCode: string;
  methodCode: string;
  occurredAt: string;
  reference: string | null;
  note: string | null;
  receiptId: string | null;
  receiptStorageKey: string | null;
  status: "PENDING" | "APPROVED" | "CANCELLED";
  collectionId: string | null;
  requestedByUserId: string;
  approvedByUserId: string | null;
  approvedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  method?: { code: string; name: string } | null;
  requestedByUser?: { id: string; name: string; email: string } | null;
  approvedByUser?: { id: string; name: string; email: string } | null;
}>;

type Summary = Readonly<{
  completionStatus?: string;
  financialPostedAt?: string | null;
  businessRulesVersion: number;
  customerCollectionMode: string;
  customerSellingAmount: string | null;
  customerCurrencyCode: string | null;
  declaredPartnerCollectionAmount: string | null;
  expectedFpCollectionAmount: string | null;
  actualCollections: readonly Readonly<{ collector: string; currencyCode: string; amount: string }>[];
  customerOutstanding: string | null;
  confirmedB2bEntitlement: string | null;
  fpCollectionInSettlementCurrency: string | null;
  pendingFxConversionIds: readonly string[];
  exceptionStatus: string;
  exceptionChargeAmount: string | null;
  settlementCurrencyCode: string | null;
  bookingSettlementBeforeTransfers: string | null;
  isFullySettled?: boolean;
  netRemainingSettlement?: string | null;
  companyLedgerBalance?: string | null;
  direction: "PARTNER_OWES_FP" | "FP_OWES_PARTNER" | "SETTLED" | null;
  financialReviewStatus: "PENDING" | "RESOLVED" | null;
  financialReviewReasons: readonly string[];
}>;

const data = readApiData;

export function BookingCollectionPanel({
  base,
  bookingId,
  bookingReference,
  mode,
  onChanged,
}: Readonly<{
  base: string;
  bookingId: string;
  bookingReference?: string | null | undefined;
  mode: "partner" | "platform";
  onChanged?: () => void;
}>) {
  const translateUi = useT();
  const collectionRequest = useRef(new PendingFinancialRequest());
  const correctionRequest = useRef(new PendingFinancialRequest());
  const canRecord = useCan("collections.record"), canReverse = useCan("collections.reverse");
  const [correctionTarget, setCorrectionTarget] = useState<Collection | null>(null);
  const [correctedAmount, setCorrectedAmount] = useState("");
  const [correctionReason, setCorrectionReason] = useState("");
  const [correctionError, setCorrectionError] = useState<string | null>(null);
  const [bypassCorrectionConfirmation, setBypassCorrectionConfirmation] = useState(false);
  const posting = useRef(false);

  const [methods, setMethods] = useState<readonly Method[]>([]);
  const [records, setRecords] = useState<readonly Collection[]>([]);
  const [confirmationRequests, setConfirmationRequests] = useState<readonly CollectionConfirmationRequest[]>([]);
  const [confirmationError, setConfirmationError] = useState<string | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);

  const [showAddForm, setShowAddForm] = useState(false);
  const [bypassPartnerConfirmation, setBypassPartnerConfirmation] = useState(false);
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);
  const [collector, setCollector] = useState<"PARTNER" | "FOURTH_PIRAMIDA">(
    mode === "partner" ? "PARTNER" : "FOURTH_PIRAMIDA"
  );
  const [kind, setKind] = useState<"PAYMENT" | "REFUND">("PAYMENT");
  const [amount, setAmount] = useState("");
  const [methodCode, setMethodCode] = useState("");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptId, setReceiptId] = useState<string | null>(null);
  const [receiptInputKey, setReceiptInputKey] = useState(0);

  const [reverseId, setReverseId] = useState("");
  const [reverseReason, setReverseReason] = useState("");
  const [bypassReverseConfirmation, setBypassReverseConfirmation] = useState(false);
  const [reconcileReason, setReconcileReason] = useState("");
  const [fxTargetId, setFxTargetId] = useState("");
  const [fxRate, setFxRate] = useState("");
  const [fxReason, setFxReason] = useState("");
  const [customCollectionFxActive, setCustomCollectionFxActive] = useState(false);
  const [customCollectionFxRate, setCustomCollectionFxRate] = useState("");
  const [customCollectionFxReason, setCustomCollectionFxReason] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const path = `${base}/submitted/${encodeURIComponent(bookingId)}`;

  async function reload() {
    const [loadedMethods, loadedRecords, loadedSummary, loadedRequests] = await Promise.all([
      fetch(`${base}/payment-methods`, { cache: "no-store" }).then(data<readonly Method[]>),
      fetch(`${path}/collections`, { cache: "no-store" }).then(data<readonly Collection[]>),
      fetch(`${path}/collection-summary`, { cache: "no-store" }).then(data<Summary>),
      fetch(`${path}/collection-requests`, { cache: "no-store" }).then(data<readonly CollectionConfirmationRequest[]>).then(rows => { setConfirmationError(null); return rows; }).catch(cause => { setConfirmationError(requestErrorMessage(cause, "Unable to load collection confirmations.")); return null; }),
    ]);
    setMethods(loadedMethods);
    if (loadedMethods.length > 0) {
      setMethodCode((prev) => (prev && loadedMethods.some((m) => m.code === prev) ? prev : loadedMethods[0]!.code));
    }
    setRecords(loadedRecords);
    setSummary(loadedSummary);
    if (loadedRequests) setConfirmationRequests(loadedRequests);
  }

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      fetch(`${base}/payment-methods`, { cache: "no-store" }).then(data<readonly Method[]>),
      fetch(`${path}/collections`, { cache: "no-store" }).then(data<readonly Collection[]>),
      fetch(`${path}/collection-summary`, { cache: "no-store" }).then(data<Summary>),
      fetch(`${path}/collection-requests`, { cache: "no-store" }).then(data<readonly CollectionConfirmationRequest[]>).catch(cause => { if (active) setConfirmationError(requestErrorMessage(cause, "Unable to load collection confirmations.")); return null; }),
    ])
      .then(([loadedMethods, loadedRecords, loadedSummary, loadedRequests]) => {
        if (active) {
          setMethods(loadedMethods);
          if (loadedMethods.length > 0) {
            setMethodCode((prev) => (prev && loadedMethods.some((m) => m.code === prev) ? prev : loadedMethods[0]!.code));
          }
          setRecords(loadedRecords);
          setSummary(loadedSummary);
          if (loadedRequests) { setConfirmationRequests(loadedRequests); setConfirmationError(null); }
          setLoading(false);
        }
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(requestErrorMessage(cause, "Unable to load collections."));
          setLoading(false);
        }
      });

    // Auto-update real-time listener for financial events and incoming notifications
    let channel: BroadcastChannel | null = null;
    const handleSync = () => {
      if (!active || posting.current) return;
      void reload().catch(() => {});
    };

    window.addEventListener("finance:updated", handleSync);
    window.addEventListener("notifications:changed", handleSync);

    try {
      if (typeof BroadcastChannel !== "undefined") {
        channel = new BroadcastChannel("fp_finance_sync");
        channel.onmessage = () => handleSync();
      }
    } catch {}

    // Polling fallback while this dialog is mounted (every 3.5s)
    const pollTimer = setInterval(() => {
      if (active && !posting.current && typeof document !== "undefined" && document.visibilityState === "visible") {
        void reload().catch(() => {});
      }
    }, 3500);

    return () => {
      active = false;
      clearInterval(pollTimer);
      window.removeEventListener("finance:updated", handleSync);
      window.removeEventListener("notifications:changed", handleSync);
      if (channel) {
        channel.close();
      }
    };
  }, [base, path]);

  async function retryCancellationFinance() {
    setBusy(true);
    setError(null);
    try {
      await data(await fetch(`${path}/retry-cancellation-finance`, { method: "POST" }));
      await reload();
      onChanged?.();
      toast.success(translateUi("Cancellation finance posted successfully."), {
        title: translateUi("Finance Posted"),
      });
    } catch (failure) {
      const msg = requestErrorMessage(failure, "Cancellation finance could not be posted.");
      toast.error(msg, { title: translateUi("Finance Error") });
    } finally {
      setBusy(false);
    }
  }

  async function record() {
    if (posting.current) return;
    const effectiveCurrency = summary?.customerCurrencyCode || summary?.settlementCurrencyCode || "USD";
    if (!effectiveCurrency) {
      reportFormError({
        error: "Set the customer selling currency on the booking first.",
        translate: translateUi,
        title: translateUi("Currency required"),
        fieldRules: collectionFieldRules,
      });
      setError("Set the customer selling currency on the booking first.");
      return;
    }
    if (!amount || Number(amount) <= 0) {
      reportFormError({
        error: "Please enter a valid collection amount greater than 0.",
        translate: translateUi,
        title: translateUi("Amount required"),
        targetSelector: "#collection-amount",
        fieldRules: collectionFieldRules,
      });
      return;
    }
    if (!methodCode) {
      reportFormError({
        error: "Please choose a payment method.",
        translate: translateUi,
        title: translateUi("Method required"),
        targetSelector: "#collection-method",
        fieldRules: collectionFieldRules,
      });
      return;
    }
    if (chosenMethod?.requiresReceipt && !receiptFile) {
      reportFormError({
        error: "Select a receipt for this payment method.",
        translate: translateUi,
        title: translateUi("Receipt required"),
        targetSelector: "#collection-receipt",
        fieldRules: collectionFieldRules,
      });
      setError("Select a receipt for this payment method.");
      return;
    }
    if (chosenMethod?.requiresReference && !reference.trim()) {
      reportFormError({
        error: "Provide a payment reference.",
        translate: translateUi,
        title: translateUi("Reference required"),
        targetSelector: "#collection-reference",
        fieldRules: collectionFieldRules,
      });
      return;
    }

    setBusy(true);
    posting.current = true;
    setError(null);
    try {
      let finalReceiptId = receiptId;
      if (receiptFile && !finalReceiptId) {
        const uploadRes = await fetch(`${path}/collection-receipts`, {
          method: "POST",
          headers: {
            "content-type": receiptFile.type || "application/octet-stream",
            "x-collector": collector,
            "x-file-name": encodeURIComponent(receiptFile.name),
          },
          body: receiptFile,
        });
        const uploadJson = await data<{ id: string }>(uploadRes);
        finalReceiptId = uploadJson.id;
        setReceiptId(finalReceiptId);
      }

      const fxRateOverride =
        customCollectionFxActive && customCollectionFxRate.trim() && customCollectionFxReason.trim().length >= 10
          ? { unitsPerSource: customCollectionFxRate.trim(), reason: customCollectionFxReason.trim() }
          : undefined;

      const payload = collectionRequest.current.prepare(
        path,
        {
          collector,
          kind,
          amount,
          currencyCode: effectiveCurrency,
          methodCode,
          reference: reference.trim() || null,
          note: note.trim() || null,
          receiptId: finalReceiptId,
          bypassPartnerConfirmation,
          ...(fxRateOverride ? { fxRateOverride } : {}),
        },
        true
      );

      const res = await fetch(`${path}/collections`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const responseData = await data<{ pendingConfirmation?: boolean }>(res);
      collectionRequest.current.clear();

      setAmount("");
      setReference("");
      setNote("");
      setReceiptFile(null);
      setReceiptId(null);
      setBypassPartnerConfirmation(false);
      setReceiptInputKey((k) => k + 1);
      setCustomCollectionFxActive(false);
      setCustomCollectionFxRate("");
      setCustomCollectionFxReason("");
      setShowAddForm(false);
      await reload();
      onChanged?.();
      broadcastFinanceUpdated();
      if (responseData?.pendingConfirmation) {
        toast.success(translateUi("Collection confirmation request sent to partner."), {
          title: translateUi("Request Sent"),
        });
      } else {
        toast.success(translateUi("Customer collection recorded successfully."), {
          title: translateUi("Collection Recorded"),
        });
      }
    } catch (cause) {
      reportFormError({
        error: cause,
        translate: translateUi,
        title: translateUi("Collection failed"),
        fieldRules: collectionFieldRules,
        fallbackMessage: "Unable to record collection.",
      });
      setError(requestErrorMessage(cause, "Unable to record collection."));
    } finally {
      posting.current = false;
      setBusy(false);
    }
  }

  async function approveRequest(requestId: string) {
    if (posting.current) return;
    posting.current = true;
    setActionLoadingId(requestId);
    setBusy(true);
    setError(null);
    try {
      await data(
        await fetch(`${path}/collection-requests/${encodeURIComponent(requestId)}/approve`, {
          method: "POST",
          headers: { "content-type": "application/json" },
        })
      );
      await reload();
      onChanged?.();
      broadcastFinanceUpdated();
      toast.success(translateUi("Customer collection confirmed and applied to booking."), {
        title: translateUi("Collection Approved"),
      });
    } catch (cause) {
      toast.error(requestErrorMessage(cause, "Unable to approve collection request."), {
        title: translateUi("Approval Failed"),
      });
    } finally {
      setActionLoadingId(null);
      posting.current = false;
      setBusy(false);
    }
  }

  async function cancelRequest(requestId: string) {
    if (posting.current) return;
    posting.current = true;
    setActionLoadingId(requestId);
    setBusy(true);
    setError(null);
    try {
      await data(
        await fetch(`${path}/collection-requests/${encodeURIComponent(requestId)}/cancel`, {
          method: "POST",
          headers: { "content-type": "application/json" },
        })
      );
      await reload();
      onChanged?.();
      broadcastFinanceUpdated();
      toast.success(translateUi("Collection request cancelled."));
    } catch (cause) {
      toast.error(requestErrorMessage(cause, "Unable to cancel collection request."));
    } finally {
      setActionLoadingId(null);
      posting.current = false;
      setBusy(false);
    }
  }

  async function correctAmount() {
    if (!correctionTarget || posting.current) return;
    posting.current = true;
    setBusy(true);
    setCorrectionError(null);
    try {
      const isBypassed = bypassCorrectionConfirmation;
      const body = {
        ...correctionRequest.current.prepare(correctionTarget.id, { amount: correctedAmount, reason: correctionReason.trim() }),
        bypassPartnerConfirmation: isBypassed,
      };
      await data(await fetch(`${path}/collections/${encodeURIComponent(correctionTarget.id)}/correct`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
      }));
      setCorrectionTarget(null);
      setBypassCorrectionConfirmation(false);
      correctionRequest.current.clear();
      broadcastFinanceUpdated();
      onChanged?.();
      try { await reload(); }
      catch {
        toast.error(translateUi("Your change was saved, but the latest details could not be loaded. Reload the latest details before making another change."));
        return;
      }
      if (isBypassed) {
        toast.success(translateUi("Collection amount corrected."));
      } else {
        toast.success(translateUi("Correction confirmation request sent to partner."));
      }
    } catch (cause) {
      setCorrectionError(requestErrorMessage(cause, "Unable to correct collection."));
    } finally {
      posting.current = false;
      setBusy(false);
    }
  }

  async function reverse() {
    if (!reverseId || !reverseReason.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${path}/collections/${encodeURIComponent(reverseId)}/reverse`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          reason: reverseReason.trim(),
          bypassPartnerConfirmation: mode === "platform" ? bypassReverseConfirmation : true,
        }),
      });
      const responseData = await data<{ pendingConfirmation?: boolean }>(res);
      setReverseId("");
      setReverseReason("");
      setBypassReverseConfirmation(false);
      await reload();
      onChanged?.();
      broadcastFinanceUpdated();
      if (responseData?.pendingConfirmation) {
        toast.info(translateUi("Reversal confirmation request sent to partner. The partner has been notified to confirm before it takes effect on the ledger."), {
          title: translateUi("Confirmation Requested"),
        });
      } else {
        toast.success(translateUi("Collection reversal posted successfully."), {
          title: translateUi("Reversal Posted"),
        });
      }
    } catch (cause) {
      reportFormError({
        error: cause,
        translate: translateUi,
        title: translateUi("Reversal failed"),
        fieldRules: collectionFieldRules,
        fallbackMessage: "Unable to reverse collection.",
      });
    } finally {
      setBusy(false);
    }
  }


  async function approveFx() {
    if (!fxTargetId || !fxRate.trim() || !fxReason.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await data(
        await fetch(`${path}/collections/${encodeURIComponent(fxTargetId)}/approve-fx`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ rate: fxRate.trim(), reason: fxReason.trim() }),
        })
      );
      setFxTargetId("");
      setFxRate("");
      setFxReason("");
      await reload();
      onChanged?.();
      broadcastFinanceUpdated();
      toast.success(translateUi("Collection exchange rate conversion approved."), {
        title: translateUi("FX Approved"),
      });
    } catch (cause) {
      reportFormError({
        error: cause,
        translate: translateUi,
        title: translateUi("Conversion failed"),
        fieldRules: collectionFieldRules,
        fallbackMessage: "Unable to approve conversion.",
      });
    } finally {
      setBusy(false);
    }
  }

  const chosenMethod = methods.find((m) => m.code === methodCode);

  // =========================================================================
  // 1. MODERN SKELETON LOADING STATE
  // =========================================================================
  if (loading) {
    return (
      <div className="space-y-4 text-sm animate-pulse">
        {/* Metric Cards Skeleton */}
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="h-24 rounded-2xl bg-muted/60 border border-border/60 p-3.5 space-y-2">
            <div className="h-3 w-24 bg-muted-foreground/20 rounded" />
            <div className="h-6 w-32 bg-muted-foreground/20 rounded" />
            <div className="h-2.5 w-40 bg-muted-foreground/15 rounded" />
          </div>
          <div className="h-24 rounded-2xl bg-muted/60 border border-border/60 p-3.5 space-y-2">
            <div className="h-3 w-28 bg-muted-foreground/20 rounded" />
            <div className="h-6 w-28 bg-muted-foreground/20 rounded" />
            <div className="h-2.5 w-36 bg-muted-foreground/15 rounded" />
          </div>
          <div className="h-24 rounded-2xl bg-muted/60 border border-border/60 p-3.5 space-y-2">
            <div className="h-3 w-32 bg-muted-foreground/20 rounded" />
            <div className="h-6 w-36 bg-muted-foreground/20 rounded" />
            <div className="h-2.5 w-44 bg-muted-foreground/15 rounded" />
          </div>
        </div>

        {/* History List Skeleton */}
        <div className="space-y-2 pt-2">
          <div className="h-4 w-36 bg-muted-foreground/20 rounded" />
          <div className="space-y-2">
            <div className="h-16 rounded-xl bg-muted/50 border border-border/50" />
            <div className="h-16 rounded-xl bg-muted/50 border border-border/50" />
          </div>
        </div>
      </div>
    );
  }

  // Calculate total actual collection
  const totalCollected = summary?.actualCollections.reduce((acc, item) => {
    return acc + Number(item.amount);
  }, 0) ?? 0;
  const displayCurrency = summary?.settlementCurrencyCode ?? "";
  const displayCustomerCurrency = summary?.customerCurrencyCode ?? displayCurrency;

  return (
    <div className="space-y-5 text-sm">
      {/* Error Alert */}
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-destructive/25 bg-destructive/10 p-3 text-xs text-destructive font-medium flex items-center justify-between gap-2 shadow-2xs"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="size-4 shrink-0 text-destructive" />
            <p className="leading-relaxed break-words">{translateUi(String(error ?? ""))}</p>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="rounded p-0.5 hover:bg-destructive/20 text-destructive/80 hover:text-destructive transition-colors shrink-0"
            aria-label={translateUi("Dismiss error")}
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}

      {/* Financial Review Pending Banner */}
      {summary?.financialReviewStatus === "PENDING" && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5 shadow-2xs">
          <Clock className="size-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
          <div className="space-y-1 min-w-0">
            <p className="font-semibold">
              <T source="Financial review pending" />:{" "}
              {summary.financialReviewReasons.map((r) => localizedCode(r, translateUi)).join(", ")}
            </p>
            <p className="text-[11px] opacity-90 leading-relaxed">
              <T source="The displayed calculation may differ from posted ledger entries until reviewed." />
            </p>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 2. MODERN STATS CARDS SECTION                                             */}
      {/* ========================================================================= */}
      {summary && (
        <div className="grid gap-3 sm:grid-cols-3">
          {/* Card 1: Tour Price */}
          <div className="rounded-2xl border border-border/80 bg-card p-4 space-y-1.5 shadow-2xs">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="font-semibold inline-flex items-center gap-1.5 text-foreground/85">
                <Coins className="size-3.5 text-primary" />
                <T source="Tour Price" />
              </span>
              {summary.settlementCurrencyCode && (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-muted text-muted-foreground border border-border/60">
                  {summary.settlementCurrencyCode}
                </span>
              )}
            </div>
            <p className="text-xl font-black tracking-tight text-foreground tabular-nums">
              {summary.confirmedB2bEntitlement ? <T source={"{value0} {value1}"} values={{ value0: (summary.confirmedB2bEntitlement), value1: (displayCurrency) }} /> : "—"}
            </p>
            <p className="text-[11px] text-muted-foreground">
              <T source="Agreed B2B tour rate" />
            </p>
          </div>

          {/* Card 2: Total Collected */}
          <div className="rounded-2xl border border-border/80 bg-card p-4 space-y-1.5 shadow-2xs">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="font-semibold inline-flex items-center gap-1.5 text-foreground/85">
                <Receipt className="size-3.5 text-sky-500" />
                <T source="Total Collected" />
              </span>
              {summary.customerCurrencyCode && (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-sky-500/10 text-sky-700 dark:text-sky-300 border border-sky-500/20">
                  {summary.customerCurrencyCode}
                </span>
              )}
            </div>
            <p className="text-xl font-black tracking-tight text-foreground tabular-nums">
              {summary.actualCollections.length > 0
                ? summary.actualCollections.map((c) => `${c.amount} ${c.currencyCode}`).join(" + ")
                : <T source={"0.00 {value0}"} values={{ value0: (displayCustomerCurrency) }} />}
            </p>
            <div className="text-[11px] leading-tight">
              {summary.actualCollections.length > 0 ? (
                <p className="text-muted-foreground">
                  {summary.customerCollectionMode === "FOURTH_PIRAMIDA" ? (
                    <T source="Collected by Fourth Piramida" />
                  ) : (
                    <T source="Collected by Partner" />
                  )}
                  {summary.fpCollectionInSettlementCurrency && summary.customerCurrencyCode !== summary.settlementCurrencyCode && (
                    <span> ({summary.fpCollectionInSettlementCurrency} {summary.settlementCurrencyCode})</span>
                  )}
                </p>
              ) : summary.expectedFpCollectionAmount && Number(summary.expectedFpCollectionAmount) > 0 ? (
                <div className="space-y-0.5">
                  <p className="text-amber-700 dark:text-amber-400 font-semibold">
                    <T source="Expected:" />{" "}
                    <span className="font-mono">{summary.expectedFpCollectionAmount} {displayCustomerCurrency}</span>
                  </p>
                  <p className="text-[10px] text-muted-foreground font-normal">
                    <T source="Pending on-tour collection" />
                  </p>
                </div>
              ) : (
                <p className="text-muted-foreground">
                  <T source="No collections recorded yet" />
                </p>
              )}
            </div>
          </div>

          {/* Card 3: Interparty Settlement Balance (Hero Card) */}
          <div
            className={cn(
              "rounded-2xl border p-4 space-y-1.5 shadow-2xs transition-colors",
              summary.direction === "SETTLED" || summary.isFullySettled
                ? "border-emerald-500/35 bg-emerald-500/[0.07] text-emerald-950 dark:text-emerald-100"
                : summary.direction === "FP_OWES_PARTNER"
                ? "border-emerald-500/35 bg-emerald-500/[0.07] text-emerald-950 dark:text-emerald-100"
                : summary.direction === "PARTNER_OWES_FP"
                ? "border-amber-500/35 bg-amber-500/[0.07] text-amber-950 dark:text-amber-100"
                : "border-border/80 bg-card text-foreground"
            )}
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold inline-flex items-center gap-1.5">
                {summary.direction === "SETTLED" || summary.isFullySettled ? (
                  <>
                    <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                    <T source="Fully Settled" />
                  </>
                ) : summary.direction === "FP_OWES_PARTNER" ? (
                  <>
                    <ArrowDownLeft className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                    <T source="Partner Credit" />
                  </>
                ) : summary.direction === "PARTNER_OWES_FP" ? (
                  <>
                    <ArrowUpRight className="size-3.5 text-amber-600 dark:text-amber-400" />
                    <T source="Balance Due" />
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="size-3.5 text-primary" />
                    <T source="Net Balance" />
                  </>
                )}
              </span>
              {summary.settlementCurrencyCode && (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-background/80 border border-border/60">
                  {summary.settlementCurrencyCode}
                </span>
              )}
            </div>

            <p className="text-xl font-black tracking-tight tabular-nums">
              {summary.direction === "SETTLED" || summary.isFullySettled
                ? <T source={"0.00 {value0}"} values={{ value0: (displayCurrency) }} />
                : summary.bookingSettlementBeforeTransfers === null
                ? <T source="Pending" />
                : summary.direction === "FP_OWES_PARTNER"
                ? summary.bookingSettlementBeforeTransfers.startsWith("-")
                  ? <T source={"{value0} {value1}"} values={{ value0: (summary.bookingSettlementBeforeTransfers.slice(1)), value1: (displayCurrency) }} />
                  : <T source={"{value0} {value1}"} values={{ value0: (summary.bookingSettlementBeforeTransfers), value1: (displayCurrency) }} />
                : <T source={"{value0} {value1}"} values={{ value0: (summary.netRemainingSettlement ?? summary.bookingSettlementBeforeTransfers), value1: (displayCurrency) }} />}
            </p>

            <p className="text-[11px] opacity-80 leading-tight">
              {summary.direction === "SETTLED" || summary.isFullySettled ? (
                <T source="All balances cleared" />
              ) : summary.bookingSettlementBeforeTransfers === null ? (
                <T source="Awaiting confirmed amounts or conversion" />
              ) : summary.direction === "FP_OWES_PARTNER" ? (
                <T source="Surplus guest collection credited to partner" />
              ) : summary.direction === "PARTNER_OWES_FP" ? (
                mode === "partner"
                  ? <T source="Billed via Monthly Statement (payable to Fourth Piramida)" />
                  : <T source="Billed via Monthly Statement (payable by partner to Fourth Piramida)" />
              ) : (
                <T source="Fully balanced, neither owes the other" />
              )}
            </p>
            {summary.companyLedgerBalance && (
              <div className="pt-2 mt-2 border-t border-border/40 flex items-center justify-between text-[11px] opacity-90">
                <span><T source="Agency Overall Account Balance:" /></span>
                <span className="font-semibold tabular-nums">
                  {summary.companyLedgerBalance.startsWith("-")
                    ? <T source={"{value0} {value1} ({value2})"} values={{ value0: (summary.companyLedgerBalance.slice(1)), value1: (displayCurrency), value2: (translateUi("Credit")) }} />
                    : summary.companyLedgerBalance === "0.00"
                    ? <T source={"0.00 {value0}"} values={{ value0: (displayCurrency) }} />
                    : <T source={"{value0} {value1} ({value2})"} values={{ value0: (summary.companyLedgerBalance), value1: (displayCurrency), value2: (translateUi("Due")) }} />}
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Legacy rules details if present */}
      {summary && summary.businessRulesVersion < 2 && (
        <div className="grid gap-2 rounded-xl border border-border/60 bg-muted/20 p-3 text-xs sm:grid-cols-2 text-muted-foreground">
          {summary.customerSellingAmount && (
            <p>
              <T source="Customer selling price:" />{" "}
              <strong className="text-foreground">{summary.customerSellingAmount} {summary.customerCurrencyCode}</strong>
            </p>
          )}
          {summary.customerOutstanding !== null && (
            <p>
              <T source="Customer outstanding:" />{" "}
              <strong className="text-foreground">{summary.customerOutstanding} {summary.customerCurrencyCode}</strong>
            </p>
          )}
          {summary.exceptionChargeAmount !== null && (
            <p className="sm:col-span-2">
              {summary.exceptionStatus === "NO_SHOW" ? <T source="Cancellation" /> : <T source="Cancellation" />}{" "}
              <T source="charge:" />{" "}
              <strong className="text-foreground">{summary.exceptionChargeAmount} {summary.settlementCurrencyCode}</strong>
            </p>
          )}
        </div>
      )}


      {/* Pending Cancellation Finance Retry (Admin) */}
      {mode === "platform" && summary?.financialReviewReasons.includes("AUTOMATIC_CANCELLATION_FINANCE_PENDING") && (
        <div className="space-y-2.5 rounded-2xl border border-border bg-card p-4 shadow-2xs">
          <p className="text-xs text-muted-foreground leading-relaxed">
            <T source="The booking is cancelled and its seats are released. Resolve collection conversions or accounting-period issues, then retry its financial posting." />
          </p>
          <Button
            size="sm"
            disabled={busy}
            onClick={() => void retryCancellationFinance()}
            className="text-xs font-semibold gap-1.5"
          >
            {busy && <LoaderCircle className="size-3.5 animate-spin" />}
            <T source="Retry cancellation finance" />
          </Button>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 2.5. PENDING COLLECTION CONFIRMATION REQUESTS                             */}
      {/* ========================================================================= */}
      {confirmationError && <div role="alert" className="rounded-xl border border-destructive/30 p-3 text-sm text-destructive">{translateUi(confirmationError)} <Button type="button" variant="outline" disabled={busy} onClick={() => { void reload().catch(cause => setError(requestErrorMessage(cause, "Unable to load collections."))); }}><T source="Retry" /></Button></div>}
      {confirmationRequests.some((r) => r.status === "PENDING") && (
        <div className="space-y-3 pt-1">
          {confirmationRequests
            .filter((r) => r.status === "PENDING")
            .map((req) => (
              mode === "partner" ? (
                <div
                  key={req.id}
                  className={cn(
                    "rounded-2xl border p-4 space-y-3 transition-colors shadow-2xs",
                    req.kind === "REVERSAL"
                      ? "border-rose-500/35 bg-gradient-to-br from-rose-500/[0.08] via-rose-500/[0.03] to-transparent dark:from-rose-500/[0.12]"
                      : "border-amber-500/35 bg-gradient-to-br from-amber-500/[0.08] via-amber-500/[0.03] to-transparent dark:from-amber-500/[0.12]"
                  )}
                >
                  {/* Top Header Pill & Date */}
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border",
                        req.kind === "REVERSAL"
                          ? "bg-rose-500/15 text-rose-800 dark:text-rose-300 border-rose-500/25"
                          : "bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/25"
                      )}
                    >
                      {req.kind === "REVERSAL" ? (
                        <>
                          <RotateCcw className="size-3 text-rose-600 dark:text-rose-400" />
                          <T source="Confirm Collection Reversal" />
                        </>
                      ) : req.collectionId ? (
                        <>
                          <Coins className="size-3 text-amber-600 dark:text-amber-400" />
                          <T source="Confirm Collection Correction" />
                        </>
                      ) : (
                        <>
                          <Coins className="size-3 text-amber-600 dark:text-amber-400" />
                          <T source="Confirm Payment Collection" />
                        </>
                      )}
                    </span>
                    <span className="text-[11px] text-muted-foreground font-mono">
                      {req.occurredAt ? uiDateTimeFormat(currentUiLocale(), { dateStyle: "medium", timeStyle: "short" }).format(new Date(req.occurredAt)) : ""}
                    </span>
                  </div>

                  {/* Main Action Row */}
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-0.5">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-baseline gap-2 flex-wrap">
                        <span
                          className={cn(
                            "text-2xl font-black tracking-tight tabular-nums",
                            req.kind === "REVERSAL" || req.kind === "REFUND"
                              ? "text-rose-600 dark:text-rose-400"
                              : "text-foreground"
                          )}
                        >
                          {req.kind === "REFUND" || req.kind === "REVERSAL" ? "−" : "+"}
                          {req.amount} {req.currencyCode}
                        </span>
                        <span className="text-xs text-muted-foreground font-medium">
                          • {req.method?.name ? translateUi(req.method.name) : req.methodCode}
                          {req.reference ? <T source={"({value0})"} values={{ value0: (req.reference) }} /> : ""}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        {req.kind === "REVERSAL" ? (
                          <T source="Fourth Piramida requested to reverse this collection. Confirm to update your settlement balance." />
                        ) : req.collectionId ? (
                          <T source="Fourth Piramida requested to correct this collection amount. Confirm to update your settlement balance." />
                        ) : (
                          <T source="Recorded on tour by Fourth Piramida. Confirm to apply this payment to your settlement balance." />
                        )}
                      </p>
                    </div>

                    <Button
                      permission="collections.record"
                      type="button"
                      size="sm"
                      disabled={busy}
                      onClick={() => void approveRequest(req.id)}
                      className={cn(
                        "h-10 px-5 text-xs font-bold rounded-xl gap-2 shadow-xs cursor-pointer shrink-0 transition-all",
                        req.kind === "REVERSAL"
                          ? "bg-rose-600 text-white hover:bg-rose-700 border border-rose-700 shadow-rose-600/20"
                          : "fp-primary-action border border-[#d4af37] shadow-amber-500/20"
                      )}
                    >
                      {actionLoadingId === req.id ? (
                        <LoaderCircle className="size-4 animate-spin" />
                      ) : req.kind === "REVERSAL" ? (
                        <RotateCcw className="size-4" />
                      ) : (
                        <CheckCircle2 className="size-4" />
                      )}
                      <span>
                        {req.kind === "REVERSAL" ? (
                          <T source="Approve Reversal" />
                        ) : req.collectionId ? (
                          <T source="Approve Correction" />
                        ) : (
                          <T source="Approve Collection" />
                        )}
                      </span>
                    </Button>
                  </div>

                  {/* Admin Note if present */}
                  {req.note && (
                    <div className="rounded-xl bg-background/60 dark:bg-background/40 border border-border/50 px-3 py-2 text-[11px] text-muted-foreground flex items-start gap-2">
                      <span className="font-semibold text-foreground/90 shrink-0">
                        <T source="Note:" />
                      </span>
                      <span className="italic leading-relaxed">{translateUi(req.note)}</span>
                    </div>
                  )}
                </div>
              ) : (
                <div
                  key={req.id}
                  className={cn(
                    "rounded-2xl border p-4 space-y-2.5 shadow-2xs transition-colors",
                    req.kind === "REVERSAL"
                      ? "border-rose-500/35 bg-gradient-to-br from-rose-500/[0.06] via-rose-500/[0.02] to-transparent dark:from-rose-500/[0.1]"
                      : "border-sky-500/35 bg-gradient-to-br from-sky-500/[0.06] via-sky-500/[0.02] to-transparent dark:from-sky-500/[0.1]"
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border",
                        req.kind === "REVERSAL"
                          ? "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/25"
                          : req.collectionId
                            ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/25"
                            : "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/25"
                      )}
                    >
                      <Clock className="size-3" />
                      {req.kind === "REVERSAL" ? (
                        <T source="Reversal Pending Partner Confirmation" />
                      ) : req.collectionId ? (
                        <T source="Correction Pending Partner Confirmation" />
                      ) : (
                        <T source="Awaiting Partner Confirmation" />
                      )}
                    </span>
                    <Button
                      permission="collections.record"
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      onClick={() => void cancelRequest(req.id)}
                      className="h-7 text-xs px-2.5 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg cursor-pointer"
                    >
                      {actionLoadingId === req.id ? (
                        <LoaderCircle className="size-3 animate-spin mr-1" />
                      ) : (
                        <X className="size-3 mr-1" />
                      )}
                      <T source="Cancel Request" />
                    </Button>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <span
                        className={cn(
                          "text-xl font-black tracking-tight tabular-nums",
                          req.kind === "REVERSAL" || req.kind === "REFUND"
                            ? "text-rose-600 dark:text-rose-400"
                            : "text-foreground"
                        )}
                      >
                        {req.kind === "REFUND" || req.kind === "REVERSAL" ? "−" : "+"}
                        {req.amount} {req.currencyCode}
                      </span>
                      <span className="text-xs text-muted-foreground font-medium">
                        • {req.method?.name ? translateUi(req.method.name) : req.methodCode}
                        {req.reference ? <T source={"({value0})"} values={{ value0: (req.reference) }} /> : ""}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      {req.kind === "REVERSAL" ? (
                        <T source="Reversal request sent to partner. Offset posts to ledger once approved." />
                      ) : req.collectionId ? (
                        <T source="Correction request sent to partner. Posts to ledger once approved." />
                      ) : (
                        <T source="Collection request sent to partner. Posts to ledger once approved." />
                      )}
                    </p>
                  </div>

                  {req.note && (
                    <div className="rounded-xl bg-background/60 dark:bg-background/40 border border-border/50 px-3 py-1.5 text-[11px] text-muted-foreground flex items-start gap-1.5">
                      <span className="font-semibold text-foreground/90 shrink-0">
                        <T source="Note:" />
                      </span>
                      <span className="italic leading-relaxed">{translateUi(req.note)}</span>
                    </div>
                  )}
                </div>
              )
            ))}
        </div>
      )}

      {/* ========================================================================= */}
      {/* 3. ACTUAL COLLECTION HISTORY SECTION (BOTH PARTNER & PLATFORM)            */}
      {/* ========================================================================= */}
      {(() => {
        const reversalByTargetMap = new Map<string, Collection>();
        for (const item of records) {
          if (item.kind === "REVERSAL" && item.reversalOfId) {
            reversalByTargetMap.set(item.reversalOfId, item);
          }
        }
        const visibleRecords = records.filter((item) => {
          // If this is a reversal and its original collection is present,
          // consolidate it inside the original collection card to eliminate confusing duplicates.
          if (item.kind === "REVERSAL" && item.reversalOfId && records.some((r) => r.id === item.reversalOfId)) {
            return false;
          }
          return true;
        });

        return (
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <History className="size-4 text-primary" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">
                  <T source="Actual Collection History" />
                </h3>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                  {visibleRecords.length}
                </span>
              </div>

              {mode === "platform" && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    if (!methodCode && methods.length > 0) {
                      setMethodCode(methods[0]!.code);
                    }
                    if (!amount && summary?.expectedFpCollectionAmount && Number(summary.expectedFpCollectionAmount) > 0) {
                      setAmount(summary.expectedFpCollectionAmount);
                    }
                    setShowAddForm(true);
                  }}
                  className="h-8 text-xs font-bold gap-1.5 rounded-xl px-3 border-border/80 hover:bg-muted/50 shadow-2xs cursor-pointer"
                >
                  <Plus className="size-3.5 text-primary" />
                  <span><T source="Record Payment" /></span>
                </Button>
              )}
            </div>

            {visibleRecords.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-10 px-4 rounded-2xl border border-dashed border-border/80 bg-muted/10 text-center space-y-2">
                <div className="size-11 rounded-2xl bg-muted/80 grid place-items-center text-muted-foreground">
                  <Receipt className="size-5" />
                </div>
                <p className="text-xs font-semibold text-foreground">
                  <T source="No actual collections recorded." />
                </p>
                <p className="text-[11px] text-muted-foreground max-w-sm leading-relaxed">
                  {summary?.expectedFpCollectionAmount && Number(summary.expectedFpCollectionAmount) > 0 ? (
                    <span>
                      <T source="Expected on-tour collection is" />{" "}
                      <strong className="text-foreground font-mono">{summary.expectedFpCollectionAmount} {displayCustomerCurrency}</strong>.{" "}
                      <T source="Click '+ Record Payment' above once cash is collected from the guest." />
                    </span>
                  ) : mode === "platform"
                    ? translateUi("Record on-tour guest payments or refunds using the button above.")
                    : translateUi("Any on-tour cash or card payments collected from guests will appear here once recorded.")}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-border/80 bg-card shadow-2xs">
                <table className="w-full text-xs text-start border-collapse min-w-[560px]">
                  <thead>
                    <tr className="border-b border-border/70 bg-muted/40 text-muted-foreground font-semibold">
                      <th className="py-2.5 px-3.5 text-start font-semibold whitespace-nowrap">
                        <T source="Date & Time" />
                      </th>
                      <th className="py-2.5 px-3.5 text-start font-semibold whitespace-nowrap">
                        <T source="Type" />
                      </th>
                      <th className="py-2.5 px-3.5 text-start font-semibold whitespace-nowrap">
                        <T source="Method" /> & <T source="Reference" />
                      </th>
                      <th className="py-2.5 px-3.5 text-end font-semibold whitespace-nowrap">
                        <T source="Amount" />
                      </th>
                      <th className="py-2.5 px-3.5 text-end font-semibold whitespace-nowrap">
                        <T source="Actions" />
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {visibleRecords.map((item) => {
                      const reversalRecord = reversalByTargetMap.get(item.id);
                      const isPartnerCollector = item.collector === "PARTNER";
                      const isRefund = item.kind === "REFUND";
                      const isReversal = item.kind === "REVERSAL";
                      const isItemReversed = Boolean(item.reversedBy) || Boolean(reversalRecord);

                      return (
                        <Fragment key={item.id}>
                          <tr
                            className={cn(
                              "transition-colors",
                              isItemReversed
                                ? "bg-muted/15 opacity-75 hover:bg-muted/25"
                                : isReversal
                                ? "bg-destructive/[0.04] hover:bg-destructive/[0.07]"
                                : isRefund
                                ? "bg-amber-500/[0.04] hover:bg-amber-500/[0.07]"
                                : "hover:bg-muted/30"
                            )}
                          >
                            {/* 1. Date & Time */}
                            <td className="py-3 px-3.5 whitespace-nowrap align-top">
                              <div className="space-y-0.5">
                                <div className="flex items-center gap-1.5 font-bold text-foreground">
                                  <Calendar className="size-3.5 text-primary/70 shrink-0" />
                                  <span>
                                    {uiDateTimeFormat(currentUiLocale(), {
                                      dateStyle: "medium",
                                    }).format(new Date(item.occurredAt))}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1 text-[11px] font-mono text-muted-foreground ps-5">
                                  <Clock className="size-3 text-muted-foreground/60 shrink-0" />
                                  <span>
                                    {uiDateTimeFormat(currentUiLocale(), {
                                      timeStyle: "short",
                                    }).format(new Date(item.occurredAt))}
                                  </span>
                                </div>
                                {reversalRecord && (
                                  <div className="flex items-center gap-1 text-[10px] text-muted-foreground font-mono pt-1 ps-5">
                                    <RotateCcw className="size-2.5 shrink-0" />
                                    <span>
                                      {uiDateTimeFormat(currentUiLocale(), {
                                        dateStyle: "short",
                                        timeStyle: "short",
                                      }).format(new Date(reversalRecord.occurredAt))}
                                    </span>
                                  </div>
                                )}
                              </div>
                            </td>

                            {/* 2. Type */}
                            <td className="py-3 px-3.5 whitespace-nowrap align-top">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span
                                  className={cn(
                                    "text-[10px] font-bold px-2 py-0.5 rounded-full border uppercase tracking-wider",
                                    isReversal
                                      ? "bg-destructive/15 text-destructive border-destructive/25"
                                      : isRefund
                                      ? "bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/25"
                                      : "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/25"
                                  )}
                                >
                                  {localizedCode(item.kind, translateUi)}
                                </span>

                                {isItemReversed && (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border bg-muted text-muted-foreground border-border/70">
                                    <RotateCcw className="size-2.5" />
                                    <T source="Reversed" />
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* 3. Method, Collector, Reference, Note, FX */}
                            <td className="py-3 px-3.5 align-top">
                              <div className="space-y-1">
                                <div className="flex items-center gap-1.5 flex-wrap text-xs">
                                  <span className="font-semibold text-foreground">
                                    {methods.find((m) => m.code === item.methodCode)?.name
                                      ? translateUi(methods.find((m) => m.code === item.methodCode)!.name)
                                      : item.methodCode}
                                  </span>
                                  <span className="text-muted-foreground/60">•</span>
                                  <span
                                    className={cn(
                                      "font-medium text-[11px]",
                                      isPartnerCollector
                                        ? "text-purple-700 dark:text-purple-300"
                                        : "text-blue-700 dark:text-blue-300"
                                    )}
                                  >
                                    {isPartnerCollector ? <T source="Collected by partner" /> : <T source="Collected on tour" />}
                                  </span>
                                  {item.reference && (
                                    <>
                                      <span className="text-muted-foreground/60">•</span>
                                      <span className="font-mono text-[11px] px-1.5 py-0.5 bg-muted rounded border border-border/60 text-muted-foreground">
                                        {item.reference}
                                      </span>
                                    </>
                                  )}
                                  {mode === "platform" && item.recordingSource === "AUTO_COMPLETION" && (
                                    <span
                                      className="inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded bg-muted/80 text-muted-foreground border border-border/50"
                                      title={translateUi("Automatically recorded on tour completion based on booking schedule")}
                                    >
                                      <Clock className="size-2.5" />
                                      <T source="Auto" />
                                    </span>
                                  )}
                                </div>
                                {item.note && (
                                  <p className="text-[11px] text-muted-foreground italic leading-snug">
                                    {translateUi(item.note)}
                                  </p>
                                )}
                                {reversalRecord?.note && (
                                  <p className="text-[11px] text-muted-foreground leading-snug">
                                    <span className="font-medium text-foreground/80"><T source="Reason:" /></span>{" "}
                                    <span className="italic">{translateUi(reversalRecord.note)}</span>
                                  </p>
                                )}
                                {item.conversion && (
                                  <div className="inline-flex items-center gap-1 text-[10px] font-medium text-sky-800 dark:text-sky-300 bg-sky-500/10 px-2 py-0.5 rounded border border-sky-500/20">
                                    <Sparkles className="size-2.5 text-sky-500 shrink-0" />
                                    <span>
                                      <T source="Settlement FX" />: 1 {item.currencyCode} = {item.conversion.unitsPerSource}{" "}
                                      {item.conversion.settlementCurrencyCode} →{" "}
                                      <strong>
                                        {item.conversion.settlementSignedAmount} {item.conversion.settlementCurrencyCode}
                                      </strong>
                                    </span>
                                  </div>
                                )}
                              </div>
                            </td>

                            {/* 4. Amount */}
                            <td className="py-3 px-3.5 text-end whitespace-nowrap align-top">
                              <div className="flex flex-col items-end gap-0.5">
                                <p
                                  className={cn(
                                    "text-sm font-black tracking-tight tabular-nums",
                                    isItemReversed && "line-through text-muted-foreground/60 text-xs font-semibold",
                                    !isItemReversed && (isReversal || isRefund ? "text-amber-700 dark:text-amber-400" : "text-foreground")
                                  )}
                                >
                                  {item.signedAmount} {item.currencyCode}
                                </p>
                                {isItemReversed && reversalRecord && (
                                  <span className="text-xs font-mono font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                                    {reversalRecord.signedAmount} {reversalRecord.currencyCode}
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* 5. Actions */}
                            <td className="py-3 px-3.5 text-end whitespace-nowrap align-top">
                              <div className="flex items-center justify-end gap-1.5 flex-wrap">
                                {item.receiptStorageKey && (
                                  <a
                                    className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline px-2 py-1 rounded-md hover:bg-primary/5 transition"
                                    href={`${path}/collections/${encodeURIComponent(item.id)}/receipt`}
                                    target="_blank"
                                    rel="noreferrer"
                                    title={translateUi("Receipt")}
                                  >
                                    <Download className="size-3" />
                                    <T source="Receipt" />
                                  </a>
                                )}
                                {reversalRecord && (
                                  <a
                                    className="inline-flex items-center rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 shadow-2xs transition"
                                    href={`${mode === "partner" ? "/partner/disputes" : "/disputes"}?targetType=COLLECTION&targetId=${encodeURIComponent(reversalRecord.id)}`}
                                  >
                                    <T source="Dispute Reversal" />
                                  </a>
                                )}
                                {!isItemReversed && (
                                  <a
                                    className="inline-flex items-center rounded-lg border border-border/60 bg-background/60 px-2.5 py-1 text-xs font-medium text-muted-foreground transition hover:bg-accent hover:text-foreground shadow-2xs"
                                    href={`${mode === "partner" ? "/partner/disputes" : "/disputes"}?targetType=COLLECTION&targetId=${encodeURIComponent(item.id)}`}
                                  >
                                    <T source="Dispute" />
                                  </a>
                                )}
                                {mode === "platform" && summary?.pendingFxConversionIds.includes(item.id) && (
                                  <Button
                                    permission="collections.convert"
                                    size="sm"
                                    type="button"
                                    variant="outline"
                                    disabled={busy}
                                    onClick={() => {
                                      setFxTargetId(item.id);
                                      setFxRate("");
                                      setFxReason("");
                                    }}
                                    className="h-7 text-xs px-2.5 font-semibold rounded-lg border-sky-500/30 text-sky-700 dark:text-sky-300 hover:bg-sky-500/10 shadow-2xs cursor-pointer"
                                  >
                                    <T source="Approve FX" />
                                  </Button>
                                )}
                                {mode === "platform" && canRecord && canReverse && summary?.completionStatus === "COMPLETED" && summary.financialPostedAt && item.collector === "FOURTH_PIRAMIDA" && item.kind === "PAYMENT" && !isItemReversed && (
                                  <Button
                                    permission="collections.record"
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={busy}
                                    onClick={() => {
                                      setCorrectionTarget(item);
                                      setCorrectedAmount(item.signedAmount);
                                      setCorrectionReason("");
                                      setCorrectionError(null);
                                      setBypassCorrectionConfirmation(false);
                                    }}
                                    className="h-7 text-xs px-2.5 font-semibold rounded-lg border-primary/40 text-primary hover:bg-primary/10 shadow-2xs cursor-pointer gap-1 inline-flex items-center"
                                  >
                                    <Pencil className="size-3" />
                                    <T source="Correct amount" />
                                  </Button>
                                )}
                                {item.kind !== "REVERSAL" && !isItemReversed && (mode === "platform" || item.collector === "PARTNER") && (
                                  <Button
                                    permission="collections.reverse"
                                    size="sm"
                                    type="button"
                                    variant="ghost"
                                    disabled={busy}
                                    onClick={() => {
                                      setReverseId(item.id);
                                      setReverseReason("");
                                    }}
                                    className="h-7 text-xs px-2 text-destructive hover:bg-destructive/10 rounded-lg cursor-pointer"
                                  >
                                    <RotateCcw className="size-3 mr-1" />
                                    <T source="Reverse" />
                                  </Button>
                                )}
                                {isItemReversed && !reversalRecord && (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground px-2 py-0.5 rounded-md bg-muted/60">
                                    <RotateCcw className="size-3 text-muted-foreground" />
                                    <T source="Reversed" />
                                  </span>
                                )}
                              </div>
                            </td>
                          </tr>
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })()}

      {/* FX Approval Sub-Panel */}
      {fxTargetId && (
        <div className="space-y-3 rounded-2xl border border-sky-500/40 bg-sky-500/10 p-4 shadow-2xs">
          <div className="space-y-1">
            <p className="font-bold text-xs text-sky-950 dark:text-sky-100">
              <T source="Approve collection conversion" />
            </p>
            <p className="text-[11px] text-sky-800 dark:text-sky-300">
              <T source="Enter settlement currency units for one customer currency unit. The approved rate and converted amount are permanent; a later reversal keeps this record for audit." />
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-xs font-semibold">
              <span>
                <T source="Rate:" /> {summary?.settlementCurrencyCode} <T source="per" /> {summary?.customerCurrencyCode}
              </span>
              <Input
                id="collection-fx-rate"
                inputMode="decimal"
                value={fxRate}
                onChange={(e) => setFxRate(e.target.value)}
                placeholder="1.00000000"
                className="text-xs h-9 bg-background"
              />
            </label>
            <label className="grid gap-1 text-xs font-semibold">
              <T source="Rate source and reason" />
              <Input
                id="collection-fx-reason"
                value={fxReason}
                onChange={(e) => setFxReason(e.target.value)}
                maxLength={1000}
                placeholder={translateUi("State the rate source and approval")}
                className="text-xs h-9 bg-background"
              />
            </label>
          </div>
          <div className="flex gap-2">
            <Button permission="collections.convert"
              type="button"
              size="sm"
              disabled={busy || !fxRate.trim() || !fxReason.trim()}
              onClick={() => void approveFx()}
              className="text-xs font-semibold"
            >
              {busy && <LoaderCircle className="size-3.5 animate-spin" />}
              <T source="Approve conversion" />
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setFxTargetId("")}
              className="text-xs"
            >
              <T source="Cancel" />
            </Button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 5. MODERN REVERSE COLLECTION MODAL                                        */}
      {/* ========================================================================= */}
      <DialogRoot open={Boolean(correctionTarget)} onOpenChange={(open) => { if (!open && !busy) setCorrectionTarget(null); }}>
        <DialogContent className="max-w-md">
          <form onSubmit={(event) => { event.preventDefault(); void correctAmount(); }}>
            <DialogHeader>
              <DialogTitle><T source="Correct collected amount" /></DialogTitle>
              <DialogDescription><T source="The original record is retained. Finance and Wallet are reconciled automatically." /></DialogDescription>
            </DialogHeader>
            <DialogBody className="space-y-4">
              <div className="space-y-2">
                <label htmlFor="collection-corrected-amount" className="text-sm font-semibold">
                  <T source="Actual collected amount" /> ({correctionTarget?.currencyCode})
                </label>
                <Input
                  id="collection-corrected-amount"
                  type="number"
                  min="0"
                  max="999999999999.99"
                  step="0.01"
                  required
                  value={correctedAmount}
                  onChange={(event) => setCorrectedAmount(event.target.value)}
                  disabled={busy}
                  className="font-mono text-base font-bold"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label htmlFor="collection-correction-reason" className="text-sm font-semibold">
                    <T source="Correction reason" />
                  </label>
                  <span
                    className={`text-[11px] font-medium tabular-nums ${
                      correctionReason.trim().length >= 10
                        ? "text-emerald-600 dark:text-emerald-400 font-semibold"
                        : "text-amber-600 dark:text-amber-400"
                    }`}
                  >
                    {correctionReason.trim().length >= 10 ? (
                      <span className="inline-flex items-center gap-1">
                        <Check className="size-3" />
                        <T source="Valid reason" />
                      </span>
                    ) : (
                      <span>
                        <T
                          source="{count} more characters needed (10 min)"
                          values={{ count: Math.max(0, 10 - correctionReason.trim().length) }}
                        />
                      </span>
                    )}
                  </span>
                </div>

                <Input
                  id="collection-correction-reason"
                  required
                  minLength={10}
                  maxLength={1000}
                  placeholder={translateUi("e.g. Actual cash received from guest was $55")}
                  value={correctionReason}
                  onChange={(event) => setCorrectionReason(event.target.value)}
                  disabled={busy}
                />
              </div>

              {/* Bypass Partner Confirmation Checkbox for Platform Admin */}
              {mode === "platform" && (
                <div className="flex items-start gap-3 p-3.5 rounded-2xl border border-border/80 bg-muted/20 hover:bg-muted/30 transition-colors">
                  <input
                    id="bypass-correction-partner-confirmation"
                    type="checkbox"
                    checked={bypassCorrectionConfirmation}
                    onChange={(e) => setBypassCorrectionConfirmation(e.target.checked)}
                    className="mt-0.5 size-4 rounded border-input text-primary focus:ring-primary cursor-pointer"
                    disabled={busy}
                  />
                  <label htmlFor="bypass-correction-partner-confirmation" className="grid gap-0.5 text-xs cursor-pointer select-none">
                    <span className="font-semibold text-foreground">
                      <T source="Bypass partner confirmation" />
                    </span>
                    <span className="text-[11px] text-muted-foreground leading-relaxed">
                      <T source="Check this box to apply the correction immediately without sending a confirmation request to the partner." />
                    </span>
                  </label>
                </div>
              )}

              {correctionError && (
                <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs font-semibold text-destructive">
                  {translateUi(correctionError)}
                </div>
              )}
            </DialogBody>
            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="outline" disabled={busy} onClick={() => setCorrectionTarget(null)}>
                <T source="Cancel" />
              </Button>
              <Button
                type="submit"
                permission="collections.record"
                disabled={busy || correctionReason.trim().length < 10 || correctedAmount === ""}
                className="fp-primary-action min-w-[140px]"
              >
                {mode === "platform" && !bypassCorrectionConfirmation ? (
                  <T source="Send Request to Partner" />
                ) : (
                  <T source="Save correction" />
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </DialogRoot>

      <DialogRoot open={Boolean(reverseId)} onOpenChange={(open) => !open && setReverseId("")}>
        <DialogContent
          overlayClassName="z-[60] bg-black/60 backdrop-blur-xs"
          className="z-[60] max-w-lg p-0 overflow-hidden"
        >
          {(() => {
            const targetItem = records.find((item) => item.id === reverseId);
            return (
              <form onSubmit={(e) => { e.preventDefault(); void reverse(); }} className="flex flex-col">
                <DialogHeader className="px-6 py-4 bg-rose-500/10 border-b border-destructive/20">
                  <div className="flex items-center gap-3">
                    <div className="grid size-10 place-items-center rounded-2xl bg-destructive/15 text-destructive border border-destructive/30 shrink-0">
                      <RotateCcw className="size-5" />
                    </div>
                    <div>
                      <DialogTitle className="text-base font-bold text-foreground">
                        <T source="Reverse Collection" />
                      </DialogTitle>
                      <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                        <T source="Post an offsetting ledger reversal for this recorded collection." />
                      </DialogDescription>
                    </div>
                  </div>
                </DialogHeader>

                <DialogBody className="space-y-4 px-6 py-5">
                  {targetItem && (
                    <div className="p-3.5 rounded-2xl border border-border/80 bg-muted/30 space-y-2 text-xs">
                      <div className="flex items-center justify-between font-bold">
                        <span className="text-foreground">
                          {targetItem.kind === "PAYMENT" ? <T source="Customer Payment" /> : <T source="Customer Refund" />}
                        </span>
                        <span className="font-mono text-sm text-foreground">
                          {targetItem.signedAmount} {targetItem.currencyCode}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                        <span><T source="Method" />: <strong className="text-foreground">{targetItem.methodCode}</strong></span>
                        {targetItem.reference && (
                          <>
                            <span>•</span>
                            <span><T source="Ref" />: <strong className="text-foreground font-mono">{targetItem.reference}</strong></span>
                          </>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="rounded-xl border border-destructive/20 bg-destructive/5 p-3 text-xs text-destructive flex items-start gap-2">
                    <AlertCircle className="size-4 shrink-0 mt-0.5" />
                    <p className="leading-relaxed text-[11px]">
                      {mode === "platform" && !bypassReverseConfirmation ? (
                        <T source="A reversal confirmation request will be sent to the partner. Once approved, the offsetting entry will post to the ledger." />
                      ) : (
                        <T source="This will immediately post an offsetting reversal entry to the ledger and recalculate the partner financial position." />
                      )}
                    </p>
                  </div>

                  {/* Bypass Confirmation Checkbox */}
                  {mode === "platform" && (
                    <div className="flex items-start gap-3 p-3.5 rounded-2xl border border-border/80 bg-muted/20 hover:bg-muted/30 transition-colors">
                      <input
                        id="bypass-reverse-partner-confirmation"
                        type="checkbox"
                        checked={bypassReverseConfirmation}
                        onChange={(e) => setBypassReverseConfirmation(e.target.checked)}
                        className="mt-0.5 size-4 rounded border-input text-primary focus:ring-primary cursor-pointer"
                        disabled={busy}
                      />
                      <label htmlFor="bypass-reverse-partner-confirmation" className="grid gap-0.5 text-xs cursor-pointer select-none">
                        <span className="font-semibold text-foreground">
                          <T source="Bypass partner confirmation" />
                        </span>
                        <span className="text-[11px] text-muted-foreground leading-relaxed">
                          <T source="Check this box to apply the reversal immediately to the ledger without sending a confirmation request to the partner." />
                        </span>
                      </label>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-foreground">
                        <T source="Reversal Audit Reason" /><span className="text-rose-500 ms-0.5">*</span>
                      </label>
                      <span className={cn(
                        "text-[10px] font-mono",
                        reverseReason.trim().length >= 10 ? "text-emerald-600 font-semibold" : "text-muted-foreground"
                      )}>
                        {reverseReason.trim().length}/10 <T source="chars min" />
                      </span>
                    </div>
                    <Input
                      id="collection-reverse-reason"
                      value={reverseReason}
                      onChange={(e) => setReverseReason(e.target.value)}
                      placeholder={translateUi("Explain reason for reversal (min 10 characters)...")}
                      maxLength={1000}
                      required
                      disabled={busy}
                      className="text-xs h-10 bg-background"
                    />
                  </div>
                </DialogBody>

                <DialogFooter className="px-6 py-3.5 bg-muted/20 border-t border-border/70 flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => setReverseId("")}
                    className="h-9 px-4 text-xs font-semibold rounded-xl cursor-pointer"
                  >
                    <T source="Cancel" />
                  </Button>
                  <Button
                    permission="collections.reverse"
                    type="submit"
                    variant="destructive"
                    size="sm"
                    disabled={busy || reverseReason.trim().length < 10}
                    className="h-9.5 px-5 text-xs font-bold rounded-xl gap-1.5 shadow-xs cursor-pointer"
                  >
                    {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <RotateCcw className="size-3.5" />}
                    <span>
                      {mode === "platform" && !bypassReverseConfirmation
                        ? <T source="Request Reversal Approval" />
                        : <T source="Confirm Reversal" />}
                    </span>
                  </Button>
                </DialogFooter>
              </form>
            );
          })()}
        </DialogContent>
      </DialogRoot>

      {/* ========================================================================= */}
      {/* 4. MODERN RECORD COLLECTION FORM (ADMIN OR TOGGLED)                       */}
      {/* ========================================================================= */}
      {mode === "platform" && (
        <DialogRoot open={showAddForm} onOpenChange={setShowAddForm}>
          <DialogContent
            overlayClassName="z-[60] bg-black/60 backdrop-blur-xs"
            className="z-[60] max-w-xl p-0 overflow-hidden"
          >
            <form onSubmit={(e) => { e.preventDefault(); void record(); }} className="flex flex-col flex-1 min-h-0 overflow-hidden">
              <DialogHeader className="px-6 py-4 bg-muted/20 border-b border-border/70">
                <div className="flex items-center gap-3">
                  <div className="grid size-10 place-items-center rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 shrink-0">
                    <ArrowDownLeft className="size-5" />
                  </div>
                  <div>
                    <DialogTitle className="text-base font-bold text-foreground">
                      <T source="Record Guest Collection" />
                    </DialogTitle>
                    <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                      <T source="Record cash or card payment received from the guest during the tour." />
                    </DialogDescription>
                  </div>
                </div>
              </DialogHeader>

              <DialogBody className="space-y-4 px-6 py-5 overflow-y-auto max-h-[75vh]">
                {error && (
                  <div className="p-3 rounded-xl border border-destructive/30 bg-destructive/10 text-xs text-destructive flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <AlertCircle className="size-4 shrink-0" />
                      <span><T source={error} /></span>
                    </div>
                    <button type="button" onClick={() => setError(null)} className="p-1 hover:bg-destructive/20 rounded">
                      <X className="size-3" />
                    </button>
                  </div>
                )}

                {/* Booking Target Banner */}
                <div className="flex items-center justify-between p-3 rounded-2xl border border-border/80 bg-muted/30 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-muted-foreground"><T source="Booking Reference" />:</span>
                    <span className="font-mono font-bold text-foreground px-2 py-0.5 rounded-lg bg-background border border-border/60">
                      {bookingReference || bookingId}
                    </span>
                  </div>
                  {summary?.customerSellingAmount && (
                    <div className="text-end text-[11px] text-muted-foreground">
                      <span><T source="Selling Price" />: </span>
                      <strong className="text-foreground font-mono">{summary.customerSellingAmount} {summary.customerCurrencyCode}</strong>
                    </div>
                  )}
                </div>

                {/* Form Inputs Grid */}
                <div className="grid gap-3 sm:grid-cols-2">
                  {summary?.businessRulesVersion === 1 && (
                    <div className="space-y-1.5 sm:col-span-2">
                      <label className="text-xs font-semibold text-foreground">
                        <T source="Collected by" /><span className="text-rose-500 ms-0.5">*</span>
                      </label>
                      <Select
                        className="h-10 w-full rounded-xl border border-input bg-background px-3 text-xs"
                        value={collector}
                        onChange={(e) => {
                          setCollector(e.target.value as typeof collector);
                          setReceiptId(null);
                        }}
                        disabled={busy}
                      >
                        <option value="FOURTH_PIRAMIDA"><T source="Fourth Piramida" /></option>
                        <option value="PARTNER"><T source="Partner" /></option>
                      </Select>
                    </div>
                  )}

                  {/* Type */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground">
                      <T source="Movement Type" /><span className="text-rose-500 ms-0.5">*</span>
                    </label>
                    <Select
                      className="h-10 w-full rounded-xl border border-input bg-background px-3 text-xs font-medium"
                      value={kind}
                      onChange={(e) => setKind(e.target.value as typeof kind)}
                      disabled={busy}
                    >
                      <option value="PAYMENT">{translateUi("Customer Payment (+)")}</option>
                      <option value="REFUND">{translateUi("Customer Refund (-)")}</option>
                    </Select>
                  </div>

                  {/* Amount */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-foreground">
                        <T source="Amount" /><span className="text-rose-500 ms-0.5">*</span>
                      </label>
                      <span className="text-[10px] font-mono text-muted-foreground">
                        {summary?.customerCurrencyCode || summary?.settlementCurrencyCode || <T source="USD" />}
                      </span>
                    </div>
                    <div className="relative">
                      <Input
                        id="collection-amount"
                        inputMode="decimal"
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        placeholder="0.00"
                        disabled={busy}
                        className="h-10 text-xs font-semibold bg-background pe-14"
                      />
                      <span className="absolute end-3 top-1/2 -translate-y-1/2 text-xs font-mono font-bold text-muted-foreground pointer-events-none">
                        {summary?.customerCurrencyCode || summary?.settlementCurrencyCode || <T source="USD" />}
                      </span>
                    </div>
                  </div>

                  {/* Cross-Currency Conversion Notice & Custom Override */}
                  {summary?.customerCurrencyCode && summary?.settlementCurrencyCode && summary.customerCurrencyCode !== summary.settlementCurrencyCode && (
                    <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-3 space-y-2.5 col-span-full">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5">
                          <ArrowRightLeft className="size-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                          <span className="text-xs font-bold text-foreground">
                            <T source="Cross-Currency Collection" />
                          </span>
                          <code className="text-[10px] font-mono text-muted-foreground">
                            ({summary.customerCurrencyCode} → {summary.settlementCurrencyCode})
                          </code>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setCustomCollectionFxActive(!customCollectionFxActive);
                            if (!customCollectionFxRate) setCustomCollectionFxRate("");
                          }}
                          className="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                        >
                          {customCollectionFxActive ? <T source="Use Live FX" /> : <T source="Custom FX Rate" />}
                        </button>
                      </div>

                      {customCollectionFxActive ? (
                        <div className="grid gap-2.5 sm:grid-cols-2 pt-1 border-t border-sky-500/20">
                          <label className="space-y-1 text-xs font-semibold">
                            <span className="flex items-center justify-between">
                              <span><T source="Exchange Rate" /> ({summary.settlementCurrencyCode} <T source="per" /> 1 {summary.customerCurrencyCode})</span>
                              <span className="text-rose-500">*</span>
                            </span>
                            <Input
                              id="custom-collection-fx-rate"
                              type="number"
                              step="0.00000001"
                              min="0.00000001"
                              value={customCollectionFxRate}
                              onChange={(e) => setCustomCollectionFxRate(e.target.value)}
                              placeholder="1.00000000"
                              disabled={busy}
                              className="h-8 text-xs font-mono font-bold bg-background"
                            />
                          </label>
                          <label className="space-y-1 text-xs font-semibold">
                            <span className="flex items-center justify-between">
                              <span><T source="Override Reason / Slip Note" /></span>
                              <span className="text-rose-500">*</span>
                            </span>
                            <Input
                              id="custom-collection-fx-reason"
                              value={customCollectionFxReason}
                              onChange={(e) => setCustomCollectionFxReason(e.target.value)}
                              maxLength={1000}
                              placeholder={translateUi("e.g. Cash exchange rate agreed with guest")}
                              disabled={busy}
                              className="h-8 text-xs bg-background"
                            />
                          </label>
                        </div>
                      ) : (
                        <p className="text-[11px] text-sky-800 dark:text-sky-300">
                          <T source="Payment in {value0} will be converted to {value1} using the live market exchange rate." values={{ value0: summary.customerCurrencyCode, value1: summary.settlementCurrencyCode }} />
                        </p>
                      )}
                    </div>
                  )}

                  {/* Method */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground">
                      <T source="Payment Method" /><span className="text-rose-500 ms-0.5">*</span>
                    </label>
                    <Select
                      id="collection-method"
                      className="h-10 w-full rounded-xl border border-input bg-background px-3 text-xs"
                      value={methodCode}
                      onChange={(e) => setMethodCode(e.target.value)}
                      disabled={busy}
                    >
                      {methods.length === 0 ? (
                        <option value="" disabled><T source="No payment methods available" /></option>
                      ) : (
                        methods.map((method) => (
                          <option key={method.code} value={method.code}>
                            {translateUi(method.name)}
                          </option>
                        ))
                      )}
                    </Select>
                  </div>

                  {/* Reference */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground">
                      <T source="Reference / Slip #" />
                      {chosenMethod?.requiresReference && <span className="text-rose-500 ms-0.5">*</span>}
                    </label>
                    <Input
                      id="collection-reference"
                      value={reference}
                      onChange={(e) => setReference(e.target.value)}
                      maxLength={160}
                      placeholder={translateUi("Bank or cash receipt reference")}
                      disabled={busy}
                      className="h-10 text-xs bg-background"
                    />
                  </div>
                </div>

                {/* Note */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground">
                    <T source="Internal Audit Note" />
                    {kind === "REFUND" && <span className="text-rose-500 ms-0.5">*</span>}
                  </label>
                  <Input
                    id="collection-note"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    maxLength={1000}
                    placeholder={translateUi("Optional memo or collection notes...")}
                    disabled={busy}
                    className="h-10 text-xs bg-background"
                  />
                </div>

                {/* Receipt Upload Zone */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground flex items-center justify-between">
                    <span>
                      <T source="Receipt Proof Document" />
                      {chosenMethod?.requiresReceipt && (
                        <span className="text-rose-500 ms-0.5">* (<T source="required" />)</span>
                      )}
                    </span>
                    <span className="text-[10px] text-muted-foreground font-normal">
                      <T source="PDF, JPG, PNG, WEBP (Max 5MB)" />
                    </span>
                  </label>
                  <div className="flex items-center gap-2">
                    <Input
                      id="collection-receipt"
                      key={receiptInputKey}
                      type="file"
                      accept="application/pdf,image/jpeg,image/png,image/webp"
                      disabled={busy}
                      onChange={(e) => {
                        setReceiptFile(e.target.files?.[0] ?? null);
                        setReceiptId(null);
                      }}
                      className="text-xs h-10 bg-background file:mr-2 file:py-1 file:px-2.5 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-primary/10 file:text-primary hover:file:bg-primary/20 cursor-pointer"
                    />
                    <UploadPhotoTools file={receiptFile} disabled={busy} onBusyChange={setBusy} onChange={file => { setReceiptFile(file); setReceiptId(null); }} />
                    {receiptFile && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setReceiptFile(null);
                          setReceiptId(null);
                          setReceiptInputKey((k) => k + 1);
                        }}
                        className="h-9 px-2 text-xs text-muted-foreground hover:text-destructive"
                      >
                        <X className="size-4" />
                      </Button>
                    )}
                  </div>
                </div>

                {/* Bypass Confirmation Checkbox */}
                <div className="flex items-start gap-3 p-3.5 rounded-2xl border border-border/80 bg-muted/20 hover:bg-muted/30 transition-colors">
                  <input
                    id="bypass-partner-confirmation"
                    type="checkbox"
                    checked={bypassPartnerConfirmation}
                    onChange={(e) => setBypassPartnerConfirmation(e.target.checked)}
                    className="mt-0.5 size-4 rounded border-input text-primary focus:ring-primary cursor-pointer"
                    disabled={busy}
                  />
                  <label htmlFor="bypass-partner-confirmation" className="grid gap-0.5 text-xs cursor-pointer select-none">
                    <span className="font-semibold text-foreground">
                      <T source="Bypass partner confirmation" />
                    </span>
                    <span className="text-[11px] text-muted-foreground leading-relaxed">
                      <T source="Check this box to apply the collection immediately to the ledger without sending a confirmation request to the partner." />
                    </span>
                  </label>
                </div>
              </DialogBody>

              <DialogFooter className="px-6 py-3.5 bg-muted/20 border-t border-border/70 flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => setShowAddForm(false)}
                  className="h-9 px-4 text-xs font-semibold rounded-xl cursor-pointer"
                >
                  <T source="Cancel" />
                </Button>
                <Button
                  permission="collections.record"
                  type="submit"
                  size="sm"
                  disabled={busy || !amount.trim() || !methodCode}
                  className="fp-primary-action h-9.5 px-5 text-xs font-bold rounded-xl gap-1.5 border border-[#d4af37] shadow-xs cursor-pointer transition-all"
                >
                  {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
                  <span>
                    {bypassPartnerConfirmation ? (
                      <T source="Record Collection Directly" />
                    ) : (
                      <T source="Send Request to Partner" />
                    )}
                  </span>
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </DialogRoot>
      )}
    </div>
  );
}
