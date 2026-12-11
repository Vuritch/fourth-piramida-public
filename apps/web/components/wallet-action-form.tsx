"use client";
import { PrivateImage, PrivateFileLink } from "./private-file";
import { UploadPhotoTools } from "@/components/upload-photo-tools";
import { currentUiLocale, uiDateTimeFormat, uiNumberFormat } from "@/lib/locale-format";

import { walletActionCapabilities, apiPermissions, hasPermission } from "@fourth-piramida/access";
import { useAccess } from "@/components/access-provider";

import { useEffect, useRef, useState, useCallback, useMemo, type FormEvent } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownLeft,
  ArrowRightLeft,
  Building2,
  CheckCircle2,
  ChevronDown,
  Clock,
  Coins,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  FileUp,
  Info,
  Landmark,
  LoaderCircle,
  Plus,
  Receipt,
  RotateCcw,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Split,
  Wallet,
  X,
} from "lucide-react";
import { requestErrorMessage, fetchApiResponse as fetch } from "@/lib/api-fetch";
import { T, useLocalization } from "@/components/localization-provider";
import { Button } from "@/components/access-button";
import { useConfirm } from "@/components/confirmation-provider";
import {
  DialogRoot,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogBody,
  DialogFooter,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { toast } from "@/components/ui/toast";
import { isPdfReceipt, ReceiptPreviewDialog, type ReceiptPreviewInfo } from "@/components/receipt-preview-dialog";
import { FormAlert } from "@/components/ui/form-alert";
import { Select } from "@/components/ui/select";
import { DateInput } from "@/components/ui/date-input";
import { BankPaymentEvidenceFields, type BankEvidenceSelection } from "@/components/bank-payment-evidence-fields";
import { WalletFinanceEntrySelect } from "@/components/wallet-finance-entry-select";

export type DuplicateMatchItem = {
  id: string;
  partnerCompanyId?: string;
  status?: string;
  reference?: string | null;
  amount?: string | number | null;
  currencyCode?: string | null;
  createdAt?: string | Date | null;
  partnerName?: string | null;
};

type Method = {
  sortOrder?: number;
  id: string;
  name: string;
  kind: string;
  status: string;
  version: number;
  draft?: { currencies: string[]; details: Record<string, string> };
  revisions: { id: string; name: string; currencies: string[]; details: Record<string, string>; version?: number }[];
};

type Destination = {
  id: string;
  label: string;
  isActive: boolean;
  safetyRevoked: boolean;
  version: number;
  revisions: { id: string; maskedLabel: string; currencies: string[]; status: string; detailsReadable?: boolean }[];
};

type Route = {
  id: string;
  name: string;
  version: number;
  isActive: boolean;
  revisions: {
    id: string;
    sourceCurrency: string;
    payoutCurrency: string;
    fixedFee: string;
    percentFee: string;
    zeroFeesConfirmed: boolean;
  }[];
};

export type WalletConfiguration = {
  currencies?: { code: string; displayName: string }[];
  admins?: { id: string; name: string; email: string }[];
  methods: Method[];
  destinations: Destination[];
  routes: Route[];
  policy?: { mode: string; globalId?: string | null; overrideId?: string | null; override: string };
};

export type WalletItem = {
  id?: string;
  version?: number;
  status?: string;
  reference?: string;
  action?: string;
  partnerCompanyId?: string;
  createdAt?: string;
  reason?: string;
  details?: Record<string, unknown>;
  note?: string;
  amount?: string;
  currencyCode?: string;
  creditedUsd?: string;
  sourceAmount?: string;
  sourceCurrency?: string;
  fundingSource?: string;
  terms?: Record<string, string>;
  destinationRevisionId?: string;
  payoutAmount?: string;
  payoutCurrency?: string;
  feeAmount?: string;
  sourceType?: string;
  sourceId?: string;
  bookingId?: string;
  section?: string;
  notes?: string;
  paymentReference?: string;
  outstandingUsd?: string;
  label?: string;
  paymentDate?: string;
  mode?: "CREDIT" | "DEBIT";
  receiptId?: string;
  revisionId?: string;
  method?: Method;
  route?: Route;
  review?: Record<string, unknown>;
  proposedTerms?: Record<string, unknown>;
  destinationRevision?: { maskedLabel: string; status?: string };
  methodRevision?: { name: string; currencies?: string[] };
  bookingOfficialReference?: string | null;
  tourTitle?: string | null;
  serviceDate?: string | null;
  departureLocalTime?: string | null;
  pickupLocalTime?: string | null;
  adultCount?: number;
  childCount?: number;
  infantCount?: number;
  originalAdults?: number;
  originalChildren?: number;
  originalInfants?: number;
  isCancelledBooking?: boolean;
  cancellationFee?: string | null;
  cancellationFeeCurrency?: string | null;
  cancellationReason?: string | null;
  cancellationStatus?: string | null;
  leadGuestName?: string | null;
  pickupHotelName?: string | null;
  roomNumber?: string | null;
  wholesaleAmount?: string | null;
  wholesaleCurrency?: string | null;
  guestCollectionAmount?: string | null;
  guestCollectionCurrency?: string | null;
  fxRate?: string | null;
  commercialSettlementAmount?: string | null;
  amendmentReason?: string | null;
  amendmentStatus?: string | null;
  payoutDestination?: string | null;
  releasedAt?: string | null;
  releaseReason?: string | null;
  releaseActorName?: string | null;
  reservedAt?: string | null;
  capturedAt?: string | null;
  originalReservedAmount?: string | null;
  events?: Array<{
    id: string;
    action: string;
    beforeAmount: string;
    afterAmount: string;
    actorId?: string | null;
    actorName?: string | null;
    reason?: string;
    createdAt: string;
  }>;
  customerName?: string;
  actorName?: string;
  receipt?: {
    id: string;
    originalFileName?: string;
    contentType?: string;
    mimeType?: string;
    byteSize?: number;
  };
  attempt?: {
    id: string;
    paidAmount?: string;
    paidCurrency?: string;
    feeDeducted?: string | null;
    feeReason?: string | null;
    occurredAt?: string;
    ownerId?: string;
    receiptId?: string;
    externalReference?: string;
    receipt?: {
      id: string;
      originalFileName?: string;
      contentType?: string;
      mimeType?: string;
      byteSize?: number;
    };
  };
  postings?: { id: string; account: string; signedAmount: string; currencyCode: string }[];
  declineReason?: string | null;
  partnerConfirmedAt?: string | null;
};

export function isImageReceipt(
  target?: string | { originalFileName?: string; contentType?: string; mimeType?: string } | null,
  mimeType?: string
): boolean {
  if (!target) return false;
  if (typeof target === "object") {
    const mime = (target.mimeType || target.contentType || "").toLowerCase();
    if (mime.startsWith("image/")) return true;
    const name = (target.originalFileName || "").toLowerCase();
    if (/\.(png|jpe?g|webp|gif|svg|avif|bmp)$/i.test(name)) return true;
    return false;
  }
  const str = String(target).toLowerCase();
  const mime = (mimeType || "").toLowerCase();
  if (mime.startsWith("image/")) return true;
  return /\.(png|jpe?g|webp|gif|svg|avif|bmp)$/i.test(str);
}

export type WalletAction =
  | "top-up"
  | "top-up-decision"
  | "top-up-withdraw"
  | "transfer"
  | "payout"
  | "destination"
  | "destination-review"
  | "destination-archive"
  | "destination-reveal"
  | "method"
  | "route"
  | "policy"
  | "payout-transition"
  | "payout-paid"
  | "payout-cancel"
  | "payout-consent"
  | "payout-revise"
  | "payout-return"
  | "credit-verification"
  | "credit-recovery"
  | "offset"
  | "suspend"
  | "top-up-recovery"
  | "recovery-apply"
  | "admin-adjustment";

const TITLES: Record<WalletAction, string> = {
  "top-up": "Top up Wallet",
  "top-up-decision": "Verify Bank Deposit",
  "top-up-withdraw": "Cancel Deposit Request",
  transfer: "Move Finance credit to Wallet",
  payout: "Request a bank withdrawal",
  destination: "Payout destination",
  "destination-review": "Verify payout destination",
  "destination-archive": "Archive destination",
  "destination-reveal": "Partner Bank Details",
  method: "Receiving method",
  route: "Payout route and fees",
  policy: "Booking Payment Policy",
  "payout-transition": "Review Partner Withdrawal Request",
  "payout-paid": "Complete Bank Payout",
  "payout-cancel": "Cancel Withdrawal Request",
  "payout-consent": "Review revised withdrawal terms",
  "payout-return": "Record returned bank funds",
  "payout-revise": "Propose revised withdrawal terms",
  "credit-verification": "Verify Finance credit",
  "credit-recovery": "Correct allocated Finance credit",
  offset: "Allocate credit to a debt",
  suspend: "Partner Wallet Access",
  "top-up-recovery": "Correct an approved top-up",
  "recovery-apply": "Apply funds to recovery debt",
  "admin-adjustment": "Manual Account Adjustment",
};

type Field = {
  name: string;
  label: string;
  value?: string | undefined;
  type?: string;
  options?: { value: string; label: string }[];
  required?: boolean;
  help?: string;
  step?: string;
  placeholder?: string | undefined;
};

const DETAIL_LABELS: Record<string, string> = {
  BANKNAME: "Bank Name",
  "SWIFT/BIC": "SWIFT / BIC",
  SWIFTBIC: "SWIFT / BIC",
  SWIFT: "SWIFT / BIC",
  BIC: "SWIFT / BIC",
  BENEFICIARY: "Account Beneficiary",
  ACCOUNTHOLDER: "Account Holder",
  ACCOUNTNUMBER: "Account Number / IBAN",
  IBAN: "IBAN",
  INSTRUCTIONS: "Transfer Memo / Reference",
};

function formatDetailLabel(key: string): string {
  const norm = key.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (norm === "swiftbic" || norm === "swift" || norm === "bic" || norm === "swiftcode") {
    return "SWIFT / BIC";
  }
  const upper = key.toUpperCase().replace(/[\s_]/g, "");
  const match = DETAIL_LABELS[upper] ?? DETAIL_LABELS[key.toUpperCase()];
  if (match) return match;
  return key
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export type WalletActionSummary = {
  partner?: { id: string; legalName: string; displayName?: string | null } | undefined;
  available?: string | undefined;
  total?: string | undefined;
  reserved?: string | undefined;
  finance?: Array<{
    currency: string;
    enabled?: boolean | undefined;
    eligible: string;
    blockingDebt: string;
  }> | undefined;
};

function toSafeIsoDate(raw: string): string | undefined {
  if (!raw || !raw.trim()) return undefined;
  const clean = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    const d = new Date(`${clean}T12:00:00Z`);
    return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
  }
  const parts = clean.split(/[-/]/);
  if (parts.length === 3) {
    if (parts[0]!.length === 4) {
      const d = new Date(`${parts[0]}-${parts[1]?.padStart(2, "0")}-${parts[2]?.padStart(2, "0")}T12:00:00Z`);
      if (!Number.isNaN(d.getTime())) return d.toISOString();
    } else if (parts[2]!.length === 4) {
      const day = parts[0]!.padStart(2, "0");
      const month = parts[1]!.padStart(2, "0");
      const year = parts[2]!;
      const d = new Date(`${year}-${month}-${day}T12:00:00Z`);
      if (!Number.isNaN(d.getTime())) return d.toISOString();
    }
  }
  const fallback = new Date(clean);
  return Number.isNaN(fallback.getTime()) ? undefined : fallback.toISOString();
}

export function WalletActionForm({
  action,
  item,
  admin,
  base,
  config,
  currencies,
  summary,
  scope = "partner",
  onClose,
  onSuccess,
}: {
  summary?: WalletActionSummary | undefined;
  scope?: "partner" | "global";
  action: WalletAction;
  item?: WalletItem | undefined;
  admin: boolean;
  base: string;
  config: WalletConfiguration;
  currencies: { code: string; displayName: string }[];
  onClose: () => void;
  onSuccess: () => void;
}) {
  const access = useAccess();
  const { t, locale } = useLocalization();
  const confirm = useConfirm();

  const currency = (n: string | number | undefined, code?: string) => {
    if (n === undefined || n === null || n === "") return "";
    const num = typeof n === "string" ? parseFloat(n) : n;
    if (Number.isNaN(num)) return String(n);
    const resolvedCode = code || "USD";
    try {
      return uiNumberFormat(currentUiLocale(), {
        style: "currency",
        currency: resolvedCode,
      }).format(num);
    } catch {
      return `${resolvedCode} ${num.toFixed(2)}`;
    }
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<{ id: string; payload: Record<string, string>; expiresAt: string } | null>(
    null
  );
  const previewRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (preview && previewRef.current) {
      const timer = setTimeout(() => {
        previewRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [preview]);
  const [revealed, setRevealed] = useState<Record<string, string> | null>(null);
  const [dirty, setDirty] = useState(false);
  const [previewReceipt, setPreviewReceipt] = useState<ReceiptPreviewInfo | null>(null);
  const [localFilePreview, setLocalFilePreview] = useState<{ name: string; size: string; url: string } | null>(null);
  useEffect(() => () => { if (localFilePreview?.url) URL.revokeObjectURL(localFilePreview.url); }, [localFilePreview?.url]);
  const [selectedCurrency, setSelectedCurrency] = useState("USD");
  const [selectedFundingSource, setSelectedFundingSource] = useState(item?.fundingSource ?? "WALLET");
  const availableRoutes = config.routes.filter(r => r.isActive && (selectedFundingSource === "FINANCE" || r.revisions[0]?.sourceCurrency === "USD"));
  const verifiedDestinations = config.destinations
    .filter((d) => d.isActive && !d.safetyRevoked)
    .flatMap((d) =>
      d.revisions
        .filter((r) => r.status === "VERIFIED" && r.detailsReadable !== false)
        .map((r) => ({ ...r, label: d.label }))
    );

  const [selectedDestinationRevisionId, setSelectedDestinationRevisionId] = useState(
    verifiedDestinations[0]?.id ?? ""
  );
  const selectedDestRev = verifiedDestinations.find((r) => r.id === selectedDestinationRevisionId);

  const compatibleRoutes = useMemo(() => {
    if (!action.startsWith("payout") || !selectedDestRev) {
      return availableRoutes;
    }
    const destCurrencies = selectedDestRev.currencies ?? [];
    if (destCurrencies.length === 0) return availableRoutes;
    return availableRoutes.filter((r) => {
      const payoutCurr = r.revisions?.[0]?.payoutCurrency ?? "USD";
      return destCurrencies.includes(payoutCurr);
    });
  }, [action, availableRoutes, selectedDestRev]);

  const [payoutRouteId, setPayoutRouteId] = useState(
    () => config.routes.find(r => r.isActive && r.revisions[0]?.sourceCurrency === "USD")?.id ?? ""
  );

  const [livePayoutItem, setLivePayoutItem] = useState<WalletItem | undefined>(item);
  const [paidBankFee, setPaidBankFee] = useState(String(item?.attempt?.feeDeducted ?? "0"));
  const [paidFeeReason, setPaidFeeReason] = useState(item?.attempt?.feeReason ?? "");

  useEffect(() => {
    setLivePayoutItem(item);
    if (item?.payoutAmount) {
      const initialFee = Number(item.attempt?.feeDeducted ?? 0);
      const gross = Number(item.payoutAmount);
      const net = Math.max(0, gross - initialFee);
      setPaidAmount(String(item.attempt?.paidAmount ?? (initialFee > 0 ? net.toFixed(2) : item.payoutAmount)));
      setPaidBankFee(initialFee > 0 ? String(item.attempt?.feeDeducted) : "0");
    }
    if (item?.payoutCurrency) setPaidCurrency(item.payoutCurrency);
    if (item?.attempt?.externalReference) setPaidBankRef(item.attempt.externalReference);
    if (item?.attempt?.feeReason) setPaidFeeReason(item.attempt.feeReason);
  }, [item]);

  const handleFeeChange = (val: string) => {
    setPaidBankFee(val);
    const gross = Number(livePayoutItem?.payoutAmount ?? item?.payoutAmount ?? 0);
    const feeNum = parseFloat(val);
    if (!isNaN(feeNum) && feeNum >= 0 && gross > 0) {
      const net = Math.max(0, gross - feeNum);
      setPaidAmount(net.toFixed(2));
    } else if (val === "" && gross > 0) {
      setPaidAmount(gross.toFixed(2));
    }
  };

  const handlePaidAmountChange = (val: string) => {
    setPaidAmount(val);
    const gross = Number(livePayoutItem?.payoutAmount ?? item?.payoutAmount ?? 0);
    const netNum = parseFloat(val);
    if (!isNaN(netNum) && netNum >= 0 && gross > 0) {
      const diff = gross - netNum;
      if (diff > 0) {
        setPaidBankFee(diff.toFixed(2));
      } else {
        setPaidBankFee("0");
      }
    }
  };

  const [payoutDecision, setPayoutDecision] = useState<"ACCEPT" | "REJECT" | null>(null);
  const [payoutAuditReason, setPayoutAuditReason] = useState("");
  const [paidBankRef, setPaidBankRef] = useState(item?.attempt?.externalReference ?? "");
  const [paidAmount, setPaidAmount] = useState(String(item?.payoutAmount ?? ""));
  const [paidCurrency, setPaidCurrency] = useState(item?.payoutCurrency ?? "USD");
  const [paidOccurredAt, setPaidOccurredAt] = useState(() => new Date().toISOString().slice(0, 16));
  const [paidFile, setPaidFile] = useState<File | null>(null);
  const [paidReason, setPaidReason] = useState("");
  const [payoutVarianceConfirmed, setPayoutVarianceConfirmed] = useState(false);
  const [payoutOverpaymentApproved, setPayoutOverpaymentApproved] = useState(false);
  const [showPayoutExceptions, setShowPayoutExceptions] = useState(false);
  const [payoutVerifiedNoPayment, setPayoutVerifiedNoPayment] = useState(false);
  const [payoutHandoffOwnerId, setPayoutHandoffOwnerId] = useState("");
  const [copiedBankField, setCopiedBankField] = useState<string | null>(null);

  const copyToClipboard = (text: string, fieldName: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedBankField(fieldName);
    setTimeout(() => setCopiedBankField(null), 1800);
  };

  const selectedRoute = config.routes.find((r) => r.id === payoutRouteId);
  const targetPayoutCurrency = selectedRoute?.revisions[0]?.payoutCurrency ?? "USD";
  const isCurrencySupported = !action.startsWith("payout") || (action === "payout" && (verifiedDestinations.length === 0 || (compatibleRoutes.length > 0 && Boolean(selectedDestRev?.currencies?.includes(targetPayoutCurrency)))));

  useEffect(() => {
    if (action === "payout") {
      if (compatibleRoutes.length > 0) {
        if (!compatibleRoutes.some((r) => r.id === payoutRouteId)) {
          setPayoutRouteId(compatibleRoutes[0]!.id);
          setPreview(null);
        }
      } else if (availableRoutes.length > 0 && payoutRouteId) {
        setPayoutRouteId("");
        setPreview(null);
      }
    }
  }, [action, compatibleRoutes, availableRoutes, payoutRouteId]);
  const fundingCurrency = action === "payout" ? config.routes.find(r => r.id === payoutRouteId)?.revisions[0]?.sourceCurrency ?? "USD" : selectedCurrency;

  const financeContext = summary?.finance?.find((f) => f.currency === fundingCurrency);
  const eligibleCredit = Number(financeContext?.eligible ?? 0);
  const blockingDebt = Number(financeContext?.blockingDebt ?? 0);


  const [methodId, setMethodId] = useState(
    config.methods.find((m) => m.status === "PUBLISHED")?.revisions[0]?.id ?? ""
  );
  const [detailCount, setDetailCount] = useState(
    Math.max(2, Object.keys(item?.method?.draft?.details ?? {}).length)
  );

  const identity = useRef({ hash: "", id: "" });
  const uploaded = useRef<{ fingerprint: string; purpose: string; id: string } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const amountInputRef = useRef<HTMLInputElement>(null);
  const referenceInputRef = useRef<HTMLInputElement>(null);
  const [selectedFileName, setSelectedFileName] = useState("");
  const [fileError, setFileError] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [isDragging, setIsDragging] = useState(false);

  const clearFieldError = (name: string) => {
    if (fieldErrors[name]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[name];
        return next;
      });
    }
  };
  const [reviewNote, setReviewNote] = useState("");
  const [decision, setDecision] = useState<"APPROVE" | "REJECT">("APPROVE");
  const [grossInput, setGrossInput] = useState(item?.amount ?? "1000");
  const [feeInput, setFeeInput] = useState("0");
  const [zeroFeesConfirmed, setZeroFeesConfirmed] = useState(false);
  const [rateInput, setRateInput] = useState(item?.currencyCode === "USD" ? "1.00000000" : "");
  const [fxSourceInput, setFxSourceInput] = useState("");
  const [duplicateChecked, setDuplicateChecked] = useState(false);

  const [adjType, setAdjType] = useState<"CREDIT" | "DEBIT">(
    (item as Record<string, unknown> | undefined)?.["mode"] === "DEBIT" ? "DEBIT" : "CREDIT"
  );
  const [adjAmount, setAdjAmount] = useState("");
  const [adjReference, setAdjReference] = useState("");
  const [adjReason, setAdjReason] = useState("");
  const [adjProofConfirmed, setAdjProofConfirmed] = useState(false);
  const [adjDirectDebit, setAdjDirectDebit] = useState(false);
  const [adjFile, setAdjFile] = useState<File | null>(null);
  const adjFileInputRef = useRef<HTMLInputElement>(null);

  const availableBalance = Number(summary?.available ?? 0);
  const isExcessiveDebit = adjType === "DEBIT" && Number(adjAmount) > availableBalance;
  const projectedBalance =
    adjType === "CREDIT"
      ? availableBalance + (Number(adjAmount) || 0)
      : availableBalance - (Number(adjAmount) || 0);

  const [reviewContext, setReviewContext] = useState<{ unitsPerUsd: string; duplicates: DuplicateMatchItem[] } | null>(null);
  const [showEvidenceFields, setShowEvidenceFields] = useState(false);
  const [bankEvidence, setBankEvidence] = useState<BankEvidenceSelection>({});

  const isFxOverridden = Boolean(
    item?.currencyCode !== "USD" &&
    reviewContext?.unitsPerUsd &&
    rateInput &&
    Number(rateInput) !== Number(reviewContext.unitsPerUsd)
  );
  const numRate = Number(rateInput);
  const fxToUsdRate = numRate > 0 ? (1 / numRate).toFixed(4) : "0.0000";

  const acceptPreviousCheckboxRef = useRef<HTMLInputElement>(null);
  const acceptPreviousContainerRef = useRef<HTMLDivElement>(null);
  const [acceptPreviousInstructions, setAcceptPreviousInstructions] = useState(false);

  const zeroFeesContainerRef = useRef<HTMLLabelElement>(null);
  const zeroFeesCheckboxRef = useRef<HTMLInputElement>(null);
  const duplicatesContainerRef = useRef<HTMLDivElement>(null);
  const duplicatesCheckboxRef = useRef<HTMLInputElement>(null);

  const effectiveMethodId = methodId || config.methods.find((m) => m.status === "PUBLISHED")?.revisions[0]?.id || "";
  const instructions = config.methods.flatMap((m) => m.revisions).find((r) => r.id === effectiveMethodId);
  const selectedPaymentMethod = config.methods.find((m) => m.revisions.some((r) => r.id === effectiveMethodId));
  const instructionsChanged = Boolean(
    selectedPaymentMethod && (
      selectedPaymentMethod.status !== "PUBLISHED" ||
      (instructions?.version !== undefined && instructions.version !== selectedPaymentMethod.version)
    )
  );
  useEffect(() => {
    if (!methodId && config.methods.length > 0) {
      const firstPub = config.methods.find((m) => m.status === "PUBLISHED")?.revisions[0]?.id;
      if (firstPub) setMethodId(firstPub);
    }
  }, [config.methods, methodId]);
  const [refreshingRate, setRefreshingRate] = useState(false);

  const fetchReviewContext = useCallback(
    async (forceRefresh = false) => {
      if (action !== "top-up-decision" || !item?.id) return;
      setRefreshingRate(true);
      try {
        const url = `${base}/top-ups/${item.id}/review?_t=${Date.now()}${forceRefresh ? "&refresh=true" : ""}`;
        const r = await fetch(url, { cache: "no-store" });
        const p = await r.json();
        if (!r.ok) throw new Error(p.message ?? t("Wallet could not be loaded."));
        setReviewContext(p.data);
        const rateInputEl = formRef.current?.elements.namedItem("unitsPerUsd") as HTMLInputElement | null;
        if (rateInputEl && !rateInputEl.value) rateInputEl.value = p.data.unitsPerUsd;
        if (item?.currencyCode !== "USD" && p.data?.unitsPerUsd) {
          setRateInput(p.data.unitsPerUsd);
        }
        if (forceRefresh) {
          toast.success(
            t("Latest live rate fetched: {rate} {curr}/USD", {
              rate: p.data.unitsPerUsd,
              curr: item?.currencyCode ?? "",
            })
          );
        }
      } catch (e: unknown) {
        const err = e as { name?: string; message?: string };
        if (err.name !== "AbortError") setError(err.message ?? t("Failed to refresh live rate"));
      } finally {
        setRefreshingRate(false);
      }
    },
    [action, item?.id, item?.currencyCode, base, t]
  );

  useEffect(() => {
    if (action !== "top-up-decision" || !item?.id) return;
    setShowEvidenceFields(false);
    setBankEvidence({});
    void fetchReviewContext(true);
  }, [action, item?.id, fetchReviewContext]);

  const acceptedMethodCurrencies = instructions?.currencies && instructions.currencies.length > 0
    ? instructions.currencies
    : ["USD"];
  const currencyOptions = (config.currencies ?? currencies).map((c) => ({
    value: c.code,
    label: `${c.code} · ${c.displayName}`,
  }));
  const topUpCurrencyOptions = currencyOptions.filter((opt) =>
    acceptedMethodCurrencies.includes(opt.value)
  );

  const [topUpCurrency, setTopUpCurrency] = useState(
    acceptedMethodCurrencies.includes("USD") ? "USD" : acceptedMethodCurrencies[0] ?? "USD"
  );

  useEffect(() => {
    if (acceptedMethodCurrencies.length > 0 && !acceptedMethodCurrencies.includes(topUpCurrency)) {
      setTopUpCurrency(acceptedMethodCurrencies.includes("USD") ? "USD" : acceptedMethodCurrencies[0]!);
    }
  }, [acceptedMethodCurrencies, topUpCurrency]);

  const [financeDues, setFinanceDues] = useState<{
    overdueUsd: number;
    currentDueUsd: number;
    loaded: boolean;
  }>(() => {
    const deficit = summary?.total && Number(summary.total) < 0 ? Math.abs(Number(summary.total)) : 0;
    const debt = (summary?.finance ?? []).reduce((acc, f) => acc + (Number(f.blockingDebt) || 0), 0);
    return {
      overdueUsd: deficit,
      currentDueUsd: debt,
      loaded: false,
    };
  });

  useEffect(() => {
    if (action !== "top-up") return;
    let active = true;
    const abort = new AbortController();

    const targetUrl = admin && summary?.partner?.id
      ? `/api/platform/finance/partners/${summary.partner.id}/monthly-summary`
      : `/api/partner/bookings/monthly-summary`;

    void fetch(targetUrl, { signal: abort.signal, cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((res) => {
        if (!active || !res?.data) return;
        const ov = Number(res.data.overdueUsd) || 0;
        const cur = Number(res.data.current?.amountUsd ?? res.data.selected?.amountUsd) || 0;
        setFinanceDues({
          overdueUsd: ov,
          currentDueUsd: cur,
          loaded: true,
        });
      })
      .catch(() => {
        // Keep initial state from summary
      });

    return () => {
      active = false;
      abort.abort();
    };
  }, [action, admin, summary?.partner?.id]);

  const changeFundingSource = (source: string) => {
    setSelectedFundingSource(source);
    const route = config.routes.find(r => r.id === payoutRouteId && r.isActive && (source === "FINANCE" || r.revisions[0]?.sourceCurrency === "USD"))
      ?? config.routes.find(r => r.isActive && (source === "FINANCE" || r.revisions[0]?.sourceCurrency === "USD"));
    setPayoutRouteId(route?.id ?? "");
    setPreview(null);
    setDirty(true);
  };

  const reasonField: Field = {
    name: "reason",
    label: admin ? "Optional action note" : action === "top-up-withdraw" ? "Reason for withdrawal" : "Reason or review note",
    type: "textarea",
    required: !admin,
    placeholder: action === "top-up-withdraw" ? "State why you are withdrawing this deposit request..." : undefined,
    help: admin
      ? "Recorded in audit history and may appear in partner notifications."
      : action === "top-up-withdraw"
      ? "State why you are withdrawing this deposit request (minimum 5 characters). Recorded permanently in the audit trail."
      : "State the operational or compliance reason. Recorded permanently in the audit trail.",
  };

  let fields: Field[] = [];
  switch (action) {
    case "top-up":
      fields = [
        { name: "amount", label: "Amount you transferred (Gross)", type: "number", step: "0.01", help: "Enter the full gross amount sent from your bank. Intermediary fees and net credited balance are confirmed by admin during review." },
        { name: "currency", label: "Payment currency", value: topUpCurrency, options: topUpCurrencyOptions, help: "The currency of the bank transfer." },
        { name: "reference", label: "Bank wire reference / transaction ID", help: "Provide the reference shown on your payment receipt." },
        { name: "paymentDate", label: "Payment date", type: "date", required: false, help: "The date funds left your bank account." },
        { name: "file", label: "Bank deposit slip / receipt", type: "file", help: "Official wire receipt or deposit slip." },
        { name: "note", label: "Note to operations (optional)", type: "textarea", required: false, help: "Optional deposit notes for treasury verification." },
      ];
      break;
    case "top-up-decision":
    case "admin-adjustment":
      fields = [];
      break;
    case "transfer":
      fields = [
        { name: "currency", label: "Finance credit currency", value: "USD", options: currencyOptions, help: "Currency of the verified credit in your Finance ledger." },
        { name: "amount", label: "Amount to move", type: "number", step: "0.01", help: "Amount of verified Finance credit to move into Wallet with zero internal fees." },
      ];
      break;
    case "payout-revise":
    case "payout":
      fields = [
        {
          name: "fundingSource",
          label: "Withdraw from",
          value: item?.fundingSource ?? "WALLET",
          help: "Choose Wallet funds or verified Finance credit as the withdrawal source.",
          options: [
            { value: "WALLET", label: "Wallet balance" },
            { value: "FINANCE", label: "Eligible Finance credit" },
          ].filter(o => action !== "payout-revise" || o.value === item?.fundingSource),
        },
        {
          name: "routeId",
          label: "Payout route",
          value: config.routes.find(r => r.revisions.some(v => v.id === item?.terms?.["routeRevisionId"]))?.id,
          help: "Select the banking clearing rail and target currency for this wire transfer.",
          options: config.routes
            .filter((r) => r.isActive)
            .map((r) => ({
              value: r.id,
              label: `${r.name} · ${r.revisions[0]?.sourceCurrency} → ${r.revisions[0]?.payoutCurrency}`,
            })),
        },
        { name: "amount", label: "Source amount, including fees", type: "number", step: "0.01", value: item?.sourceAmount, help: "Net amount to transfer to your verified corporate bank account." },
        ...(action === "payout-revise" ? [reasonField] : []),
        {
          name: "destinationRevisionId",
          label: "Verified bank destination",
          value: item?.destinationRevisionId,
          help: "Your registered corporate bank account to receive the wired payout.",
          options: [...(action === "payout-revise" && item?.destinationRevisionId && !config.destinations.some(d => d.revisions.some(r => r.id === item.destinationRevisionId)) ? [{ value: item.destinationRevisionId, label: item.terms?.["destinationMasked"] ?? t("Original verified bank destination") }] : []), ...config.destinations
            .filter((d) => d.isActive && !d.safetyRevoked && d.revisions[0]?.status === "VERIFIED" && d.revisions[0]?.detailsReadable !== false)
            .flatMap((d) => d.revisions.map((r) => ({ value: r.id, label: `${d.label} · ${r.maskedLabel}` })))],
        },
        { name: "note", label: "Note to admin", type: "textarea", required: false, help: "Optional payout memo or instructions for platform treasury." },
      ];
      break;
    case "destination":
      fields = [
        { name: "label", label: "Destination label", value: item?.label, help: "Friendly nickname for this bank account (e.g. HSBC Corporate USD)." },
        { name: "accountName", label: "Account holder name", help: "Full legal account holder or company name as registered with the bank." },
        { name: "bankName", label: "Bank or receiving institution", help: "Official registered name of the receiving bank." },
        { name: "accountNumber", label: "Account number or IBAN", help: "International Bank Account Number (IBAN) or account number." },
        {
          name: "currencies",
          label: "Supported payout currencies",
          value: "USD",
          help: "Enter currency codes separated by commas, such as USD, EUR.",
        },
        { name: "instructions", label: "Bank transfer instructions", type: "textarea", required: false, help: "SWIFT/BIC code, routing number, or correspondent bank clearing details." },
        reasonField,
      ];
      break;
    case "destination-review":
      fields = [
        {
          name: "action",
          label: "Decision",
          help: "Approve this destination for payouts or revoke it for security.",
          options: [
            { value: "VERIFY", label: "Verify ownership and bank details" },
            { value: "REVOKE", label: "Safety revoke this destination" },
          ],
        },
        reasonField,
      ];
      break;
    case "method":
      fields = [
        { name: "name", label: "Receiving method name", value: item?.label, help: "Public name displayed to partners (e.g. National Bank of Egypt)." },
        {
          name: "kind",
          label: "Method type",
          value: item?.method?.kind ?? "BANK_TRANSFER",
          help: "Select the payment channel type for this receiving account.",
          options: [
            { value: "BANK_TRANSFER", label: "Bank transfer" },
            { value: "INSTAPAY", label: "InstaPay" },
            { value: "MOBILE_WALLET", label: "Mobile wallet" },
            { value: "OTHER", label: "Other offline method" },
          ],
        },
        {
          name: "sortOrder",
          label: "Display order",
          value: String(item?.method?.sortOrder ?? 0),
          type: "number",
          step: "1",
          help: "Display priority among receiving accounts (lower numbers appear first).",
        },
        {
          name: "currencies",
          label: "Accepted payment currencies",
          value: item?.method?.draft?.currencies.join(", ") ?? "USD",
          help: "Accepted currency codes separated by commas (e.g. USD, EUR, GBP).",
        },
        {
          name: "status",
          label: "Visibility",
          value: item?.method?.status ?? "DRAFT",
          help: "Draft is admin-only; Published is visible to all partners.",
          options: [
            { value: "DRAFT", label: "Draft — Admin only" },
            { value: "PUBLISHED", label: "Published to Partners" },
            { value: "DISABLED", label: "Disabled for new payments" },
          ],
        },
        {
          name: "reason",
          label: "Audit reason for bank account configuration",
          type: "textarea",
          required: true,
          placeholder: "Explain the verification and operational reason for configuring this receiving account...",
          help: "Required for Platform Owner verification (minimum 10 characters). Stored in the permanent audit trail.",
        },
      ];
      break;
    case "route": {
      const r = item?.route?.revisions[0];
      fields = [
        { name: "name", label: "Payout route name", value: item?.label, help: "Descriptive name for this payout rail (e.g. Standard USD Wire)." },
        { name: "sourceCurrency", label: "Source currency", value: r?.sourceCurrency ?? "USD", options: currencyOptions, help: "Currency deducted from partner wallet balance." },
        { name: "payoutCurrency", label: "Bank payout currency", value: r?.payoutCurrency ?? "USD", options: currencyOptions, help: "Currency delivered to the partner bank account." },
        { name: "fixedFee", label: "Fixed fee in source currency", value: r?.fixedFee ?? "0", type: "number", step: "0.01", help: "Fixed clearing fee charged per payout transfer." },
        { name: "percentFee", label: "Percentage fee", value: r?.percentFee ?? "0", type: "number", step: "0.0001", help: "Percentage clearing fee charged on the payout amount." },
        {
          name: "zeroFeesConfirmed",
          label: "I explicitly confirm zero payout fees",
          type: "checkbox",
          required: false,
        },
        {
          name: "isActive",
          label: "Route enabled for new withdrawals",
          type: "checkbox",
          value: item?.route?.isActive === false ? "false" : "true",
          required: false,
        },
        reasonField,
      ];
      break;
    }
    case "policy":
      fields = [
        {
          name: "global",
          label: "Apply policy to",
          value: scope === "global" ? "true" : "false",
          options: scope === "global" ? [{ value: "true", label: "Global default for all Partners" }] : [{ value: "false", label: "This Partner only" }],
        },
        {
          name: "mode",
          label: "Wallet Payment Rule",
          value: scope === "global" ? config.policy?.mode ?? "OPTIONAL" : config.policy?.override ?? "INHERIT",
          options: [
            { value: "INHERIT", label: "Inherit Global Policy (Default)" },
            { value: "OPTIONAL", label: "Monthly Statement Terms (Active Standard — Commercial Credit)" },
            { value: "REQUIRED", label: "Legacy Prepaid Wallet (Archived — Not for new bookings)" },
          ].filter(option => scope !== "global" || option.value !== "INHERIT"),
        },
      ];
      if (!admin) {
        fields.push(reasonField);
      }
      break;
    case "payout-transition": {
      const choices =
        item?.status === "PENDING_REVIEW"
          ? [
              { value: "APPROVE", label: "Approve withdrawal" },
              { value: "REJECT", label: "Reject and release funds" },
              { value: "CANCEL", label: "Cancel before payment" },
            ]
          : item?.status === "APPROVED"
          ? [
              { value: "START", label: "Take ownership and start offline payment" },
              { value: "CANCEL", label: "Cancel before payment" },
            ]
          : item?.status === "AWAITING_PARTNER_CONFIRMATION"
          ? [
              { value: "REJECT", label: "Reject and release funds" },
              { value: "CANCEL", label: "Cancel before payment" },
            ]
          : [
              { value: "UNKNOWN", label: "Bank outcome unknown — keep funds reserved" },
              { value: "FAIL", label: "Verified failed payment — release funds" },
              { value: "HANDOFF", label: "Hand over payment ownership" },
            ];
      fields = [
        { name: "action", label: "Next action", options: choices.filter(choice =>
          (choice.value !== "UNKNOWN" || item?.status === "PROCESSING") &&
          (!["UNKNOWN","FAIL"].includes(choice.value) || !access || item?.attempt?.ownerId === access.userId) &&
          (!access || apiPermissions("POST", "/api/platform/wallet/actions/payout-transition", { action: choice.value }).some(permission => hasPermission(access, permission)))) },
        { name: "ownerId", label: "New payment owner, for handover only", required: false, options: [{ value: "", label: "Choose an option" }, ...(config.admins ?? []).map(a => ({ value: a.id, label: `${a.name} · ${a.email}` }))] },
        {
          name: "verifiedNoPayment",
          label: "I verified with the bank that no payment was made",
          type: "checkbox",
          required: false,
        },
        reasonField,
      ];
      break;
    }
    case "payout-paid":
      fields = [
        { name: "externalReference", label: "Verified bank transaction reference" },
        { name: "paidAmount", label: "Actual amount paid", type: "number", step: "0.01", value: item?.payoutAmount },
        { name: "paidCurrency", label: "Actual payout currency", value: item?.payoutCurrency },
        { name: "occurredAt", label: "Actual bank payment time", type: "datetime-local" },
        { name: "file", label: "Bank payment receipt", type: "file" },
        {
          name: "varianceConfirmed",
          label: "I verified and explained any difference from the agreed payout",
          type: "checkbox",
          required: false,
        },
        {
          name: "overpaymentApproved",
          label: "As Platform Owner, I authorize this bank payout overpayment reconciliation",
          type: "checkbox",
          required: false,
        },
        reasonField,
      ];
      break;
    case "payout-cancel":
      fields = [
        {
          name: "reason",
          label: "Cancellation reason",
          type: "textarea",
          required: false,
          help: "Optional reason for cancellation (defaults to 'Cancelled by partner').",
        },
      ];
      break;
    case "payout-return":
      fields = [
        { name: "amount", label: "Verified amount returned", type: "number", step: "0.01" },
        { name: "currency", label: "Returned bank currency", value: item?.payoutCurrency },
        { name: "externalReference", label: "Bank return reference" },
        { name: "occurredAt", label: "Actual return time", type: "datetime-local" },
        { name: "file", label: "Return payment receipt", type: "file" },
        reasonField,
      ];
      break;
    case "credit-recovery":
    case "credit-verification":
      fields = [
        {
          name: "entryId",
          label: "Finance credit entry ID",
          help: "Open the Finance ledger and copy the credit's record reference.",
        },
        reasonField,
      ];
      break;
    case "offset":
      fields = [
        { name: "targetId", label: "Outstanding debt entry ID" },
        { name: "amount", label: "Credit to allocate", type: "number", step: "0.01" },
        reasonField,
      ];
      break;
    case "recovery-apply":
      fields = [
        {
          name: "amount",
          label: "Unreserved wallet funds to apply",
          type: "number",
          step: "0.01",
          value: item?.outstandingUsd,
        },
        reasonField,
      ];
      break;
    case "suspend":
      fields = [
        {
          name: "suspended",
          label: "Wallet Spending Access",
          value: item?.status === "SUSPENDED" ? "false" : "true",
          options: [
            { value: "true", label: "Suspend spending & withdrawals (Restricted)" },
            { value: "false", label: "Allow normal spending & withdrawals (Active)" },
          ],
        },
      ];
      if (!admin) {
        fields.push(reasonField);
      }
      break;
    default:
      fields = [reasonField];
  }

  const requestIdentity = (flds: unknown) => {
    const hash = JSON.stringify(flds);
    if (identity.current.hash !== hash) identity.current = { hash, id: crypto.randomUUID() };
    return identity.current.id;
  };

  async function call(endpoint: string, body: Record<string, unknown>, signal?: AbortSignal) {
    const response = await fetch(`${base}/actions/${endpoint}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      ...(signal ? { signal } : {}),
    });
    const result = await response.json();
    if (!response.ok)
      throw new Error(
        result.message ?? t("The wallet action could not be completed. Your entered details are retained.")
      );
    return result.data;
  }

  async function upload(file: File, purpose: string) {
    if (!file.size || file.size > 5242880 || !["application/pdf", "image/png", "image/jpeg"].includes(file.type))
      throw new Error(t("Upload a PDF, JPEG or PNG receipt up to 5 MB."));
    const fingerprint = [...new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()))]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    if (uploaded.current?.fingerprint === fingerprint && uploaded.current.purpose === purpose)
      return uploaded.current.id;
    const r = await fetch(`${base}/receipts/${purpose}`, {
      method: "POST",
      headers: { "content-type": file.type, "x-file-name": encodeURIComponent(file.name) },
      body: file,
    });
    const p = await r.json();
    if (!r.ok) throw new Error(p.message ?? t("The receipt could not be uploaded."));
    uploaded.current = { fingerprint, purpose, id: p.data.id };
    return p.data.id;
  }

  useEffect(() => {
    if (action === "destination-reveal" && item?.revisionId) {
      const abort = new AbortController();
      setBusy(true);
      setError("");
      setRevealed(null);
      void call("destination-reveal", { revisionId: item.revisionId, reason: admin ? "Viewed by platform administrator" : "Viewed by authorized partner user" }, abort.signal)
        .then((res) => {
          if (res && !abort.signal.aborted) setRevealed(res as Record<string, string>);
        })
        .catch((e) => { if (!abort.signal.aborted) setError(requestErrorMessage(e, t("Could not load bank details."))); })
        .finally(() => { if (!abort.signal.aborted) setBusy(false); });
      return () => abort.abort();
    }
  }, [action, item?.revisionId, admin, base]);

  async function handlePayoutException(act: "UNKNOWN" | "FAIL" | "HANDOFF") {
    if (act === "FAIL" && !payoutVerifiedNoPayment) {
      setError(t("You must confirm that no bank payment was made."));
      return;
    }
    if (act === "HANDOFF" && !payoutHandoffOwnerId) {
      setError(t("Please select a new treasury payment owner."));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const updated = await call("payout-transition", {
        id: livePayoutItem?.id ?? item?.id,
        expectedVersion: livePayoutItem?.version ?? item?.version ?? 0,
        action: act,
        reason: paidReason.trim() || (act === "UNKNOWN" ? "Bank payment outcome unknown" : act === "FAIL" ? "Bank payment failed" : "Treasury ownership handover"),
        ...(act === "HANDOFF" ? { ownerId: payoutHandoffOwnerId } : {}),
        ...(act === "FAIL" ? { verifiedNoPayment: true } : {}),
      });
      if (act === "UNKNOWN") {
        toast.success(t("Marked as uncertain. Funds remain strictly reserved pending bank inquiry."));
        setLivePayoutItem(updated ?? { ...(livePayoutItem ?? item!), status: "RECONCILIATION_REQUIRED", version: ((livePayoutItem?.version ?? item?.version ?? 0) + 1) });
        onSuccess();
      } else if (act === "FAIL") {
        toast.success(t("Verified failed payment. Reserved funds released to partner."));
        onSuccess();
        void close();
      } else if (act === "HANDOFF") {
        toast.success(t("Payment ownership successfully transferred."));
        setLivePayoutItem(updated ?? { ...(livePayoutItem ?? item!), version: ((livePayoutItem?.version ?? item?.version ?? 0) + 1) });
        onSuccess();
      }
    } catch (err) {
      setError(requestErrorMessage(err, t("Could not execute treasury action.")));
    } finally {
      setBusy(false);
    }
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const f = new FormData(e.currentTarget);
    const text = (key: string) => String(f.get(key) ?? "").trim();
    const checked = (key: string) => f.get(key) === "on" || f.get(key) === "true";
    const optional = (key: string) => (text(key) ? { [key]: text(key) } : {});
    const baseItem = { id: item?.id, expectedVersion: item?.version ?? 0 };
    const note = text("reason") || (admin ? "Direct update by platform administrator" : "");

    try {
      let endpoint: string = action;
      let body: Record<string, unknown> = {};

      if (action === "transfer" || action === "payout" || action === "payout-revise" || action === "payout-consent") {
        if (!preview) {
          if (action === "transfer") {
            const amtStr = text("amount");
            const amtNum = Number(amtStr);
            if (!amtStr || isNaN(amtNum) || amtNum <= 0) {
              const msg = t("Please enter a valid transfer amount greater than 0.");
              setFieldErrors({ amount: msg });
              const el = formRef.current?.elements.namedItem("amount") as HTMLInputElement | null;
              el?.focus();
              el?.select();
              toast.error(msg);
              setBusy(false);
              return;
            }
          } else if (action === "payout") {
            const amtStr = text("amount");
            const amtNum = Number(amtStr);
            if (!amtStr || isNaN(amtNum) || amtNum <= 0) {
              const msg = t("Please enter a withdrawal amount greater than 0.");
              setFieldErrors({ amount: msg });
              const el = formRef.current?.elements.namedItem("amount") as HTMLInputElement | null;
              el?.focus();
              el?.select();
              toast.error(msg);
              setBusy(false);
              return;
            }
            const dest = text("destinationRevisionId") || selectedDestinationRevisionId;
            if (!dest) {
              const msg = t("Please select a verified bank account destination.");
              setFieldErrors({ destinationRevisionId: msg });
              toast.error(msg);
              setBusy(false);
              return;
            }
            const currentDest = verifiedDestinations.find((r) => r.id === dest);
            const routeRev = config.routes.find((r) => r.id === text("routeId"))?.revisions[0];
            const payoutCurr = routeRev?.payoutCurrency ?? "USD";
            if (currentDest && !currentDest.currencies?.includes(payoutCurr)) {
              const msg = t("The selected bank account does not support {currency}. Please choose an account that supports {currency} or select a different corridor.", { currency: payoutCurr });
              setFieldErrors({ destinationRevisionId: msg, routeId: msg });
              toast.error(msg);
              setBusy(false);
              return;
            }
          }
          const route = config.routes.find((r) => r.id === text("routeId"))?.revisions[0];
          if (action === "payout-consent") {
            setPreview(await call("payout-revision-preview", baseItem));
            return;
          }
          const p = await call(
            action === "transfer" ? "transfer-preview" : "payout-preview",
            action === "transfer"
              ? { currency: text("currency"), amount: text("amount") }
              : {
                  fundingSource: text("fundingSource"),
                  amount: text("amount"),
                  sourceCurrency: route?.sourceCurrency ?? "USD",
                  routeId: text("routeId"),
                  destinationRevisionId: text("destinationRevisionId"),
                  ...(action === "payout-revise" ? { existingPayoutId: item?.id } : {}),
                }
          );
          setPreview(p);
          return;
        }
        if (action === "payout-revise" || action === "payout-consent") {
          endpoint = "payout-revise";
          body = { ...baseItem, quoteId: preview.id, consent: action === "payout-consent", reason: note };
        } else {
          body = { quoteId: preview.id, ...(action === "payout" ? optional("note") : {}) };
        }
        if (action === "transfer" || action === "payout") body["requestId"] = requestIdentity(body);
      } else if (action === "top-up" || action === "admin-adjustment") {
        if (admin) {
          endpoint = "admin-adjustment";
          const amtVal = text("amount") || adjAmount;
          const amtNum = Number(amtVal);
          if (!amtVal || isNaN(amtNum) || amtNum <= 0) {
            const msg = t("Please enter a valid adjustment amount greater than 0.");
            setFieldErrors({ amount: msg });
            const el = formRef.current?.elements.namedItem("amount") as HTMLInputElement | null;
            el?.focus();
            el?.select();
            toast.error(msg);
            setBusy(false);
            return;
          }

          const refVal = text("reference") || adjReference;
          if (!refVal || refVal.trim().length < 3) {
            const msg = t("Please enter a transaction reference (at least 3 characters).");
            setFieldErrors({ reference: msg });
            const el = formRef.current?.elements.namedItem("reference") as HTMLInputElement | null;
            el?.focus();
            el?.select();
            toast.error(msg);
            setBusy(false);
            return;
          }

          const confirmed = checked("proofConfirmed") || adjProofConfirmed;
          if (!confirmed) {
            const msg = t("You must confirm that you verified payment proof for this transaction.");
            setFieldErrors({ proofConfirmed: msg });
            const el = formRef.current?.elements.namedItem("proofConfirmed") as HTMLInputElement | null;
            el?.focus();
            toast.error(msg);
            setBusy(false);
            return;
          }

          let receiptId: string | null = null;
          const fileToUpload = adjFile ?? (f.get("file") as File | null);
          if (fileToUpload && fileToUpload.size > 0) {
            receiptId = await upload(fileToUpload, "WALLET_TOP_UP");
          }
          const reasonVal = text("reason") || adjReason.trim() || (adjType === "CREDIT" ? "Direct top-up by platform administrator" : "Manual deduction by platform administrator");
          body = {
            type: adjType,
            amount: amtVal,
            currency: text("currency") || "USD",
            reference: refVal,
            reason: reasonVal,
            proofConfirmed: confirmed,
            directDebit: adjType === "DEBIT" ? adjDirectDebit : undefined,
            ...(receiptId ? { receiptId } : {}),
          };
          body["requestId"] = requestIdentity(body);
        } else {
          // Explicit partner top-up validation with immediate friendly user feedback and auto-focus
          const amtStr = text("amount");
          const amtNum = Number(amtStr);
          if (!amtStr || isNaN(amtNum) || amtNum <= 0) {
            const msg = t("Please enter a valid transfer amount greater than 0.");
            setFieldErrors({ amount: msg });
            amountInputRef.current?.focus();
            amountInputRef.current?.select();
            toast.error(msg);
            setBusy(false);
            return;
          }

          const refStr = text("reference");
          if (!refStr || refStr.trim().length < 2) {
            const msg = t("Please provide your bank wire reference or transaction ID.");
            setFieldErrors({ reference: msg });
            referenceInputRef.current?.focus();
            referenceInputRef.current?.select();
            toast.error(msg);
            setBusy(false);
            return;
          }

          const fileInput = fileInputRef.current?.files?.[0];
          const fileFromForm = f.get("file") as File | null;
          const fileToUpload = (fileInput && fileInput.size > 0) ? fileInput : (fileFromForm && fileFromForm.size > 0 ? fileFromForm : null);

          if (!fileToUpload) {
            const msg = t("Bank deposit slip / receipt is required. Please upload your payment receipt.");
            setFileError(true);
            setFieldErrors({ file: msg });
            toast.error(msg);
            setBusy(false);
            return;
          }

          const isAccepted = checked("acceptPreviousInstructions") || acceptPreviousInstructions;
          if (instructionsChanged && !isAccepted) {
            const errorMsg = t("These receiving instructions changed. Confirm that you already paid using the previous instructions.");
            setFieldErrors((prev) => ({
              ...prev,
              acceptPreviousInstructions: errorMsg,
            }));
            acceptPreviousCheckboxRef.current?.focus();
            acceptPreviousContainerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
            toast.error(errorMsg);
            setBusy(false);
            return;
          }

          const receiptId = await upload(fileToUpload, "WALLET_TOP_UP");
          const safePaymentDate = text("paymentDate") ? toSafeIsoDate(text("paymentDate")) : undefined;
          body = {
            methodRevisionId: text("methodRevisionId") || effectiveMethodId,
            receiptId,
            amount: amtStr,
            currency: text("currency") || topUpCurrency || "USD",
            reference: refStr,
            ...(safePaymentDate ? { paymentDate: safePaymentDate } : {}),
            ...optional("note"),
            acceptPreviousInstructions: isAccepted,
          };
          body["requestId"] = requestIdentity(body);
        }
      } else if (action === "top-up-decision") {
        if (text("decision") === "REJECT" || decision === "REJECT") {
          const rejectReason = (text("reason") || reviewNote).trim();
          if (!rejectReason) {
            const msg = t("Please state the reason for rejecting this deposit proof.");
            setFieldErrors({ reason: msg });
            const el = formRef.current?.elements.namedItem("reason") as HTMLTextAreaElement | null;
            el?.focus();
            el?.scrollIntoView({ behavior: "smooth", block: "center" });
            toast.error(msg);
            setBusy(false);
            return;
          }

          const partnerCompanyName =
            summary?.partner?.displayName ||
            summary?.partner?.legalName ||
            (item as unknown as { partnerName?: string })?.partnerName ||
            "";

          const confirmed = await confirm({
            title: t("Reject deposit proof?"),
            message: t(
              "Are you sure you want to reject this deposit proof of {amount} {currency} (Ref: {reference}){partner}? Reason: \"{reason}\". This decision will be permanently recorded in the audit log, and the partner will be notified immediately.",
              {
                amount: item?.amount ?? "",
                currency: item?.currencyCode ?? "USD",
                reference: item?.reference ?? "",
                partner: partnerCompanyName ? ` for ${partnerCompanyName}` : "",
                reason: rejectReason,
              }
            ),
            confirmLabel: t("Reject Deposit Proof"),
            destructive: true,
          });
          if (!confirmed) {
            setBusy(false);
            return;
          }

          body = {
            ...baseItem,
            decision: "REJECT",
            reason: rejectReason,
          };
        } else if (preview) {
          // Send the EXACT confirmed calculation parameters from preview quote payload
          const p = preview.payload as Record<string, unknown>;
          const finalSeparateNote = String(p["separatePaymentNote"] ?? bankEvidence.separatePaymentNote ?? (reviewNote.trim().length >= 10 ? reviewNote.trim() : duplicateChecked ? "Distinct bank transfer verified by administrator" : "")).trim();
          body = {
            ...baseItem,
            decision: "APPROVE",
            quoteId: preview.id,
            gross: String(p["gross"] ?? grossInput),
            fee: String(p["fee"] ?? feeInput ?? "0"),
            zeroFeesConfirmed: Boolean(p["zeroFeesConfirmed"] ?? zeroFeesConfirmed),
            unitsPerUsd: String(p["unitsPerUsd"] ?? (item?.currencyCode === "USD" ? "1.00000000" : rateInput)),
            fxSource: String(p["fxSource"] ?? (item?.currencyCode === "USD" ? "Standard USD" : fxSourceInput)),
            duplicatesVerified: Boolean(p["duplicatesVerified"] ?? duplicateChecked),
            reason: String(p["reason"] ?? (text("reason") || reviewNote)),
            ...(p["paymentEvidenceId"] || bankEvidence.paymentEvidenceId ? { paymentEvidenceId: String(p["paymentEvidenceId"] ?? bankEvidence.paymentEvidenceId) } : {}),
            ...(p["bankReceivedAmount"] || bankEvidence.bankReceivedAmount ? { bankReceivedAmount: String(p["bankReceivedAmount"] ?? bankEvidence.bankReceivedAmount) } : {}),
            ...(finalSeparateNote.length >= 10 ? { separatePaymentNote: finalSeparateNote } : {}),
          };
        } else {
          // Generate fresh preview quote
          const grossVal = text("gross") || grossInput;
          const feeVal = text("fee") || feeInput || "0";
          const unitsVal = text("unitsPerUsd") || (item?.currencyCode === "USD" ? "1.00000000" : rateInput);
          const fxVal = text("fxSource") || (item?.currencyCode === "USD" ? "Standard USD" : fxSourceInput);
          const noteVal = text("reason") || reviewNote;
          const isZeroFees = checked("zeroFeesConfirmed") || zeroFeesConfirmed;
          const isDuplicates = checked("duplicatesVerified") || duplicateChecked;

          if (!grossVal || isNaN(Number(grossVal)) || Number(grossVal) <= 0) {
            const msg = t("Please enter a verified gross amount greater than 0.");
            setFieldErrors({ gross: msg });
            const el = formRef.current?.elements.namedItem("gross") as HTMLInputElement | null;
            el?.focus();
            el?.scrollIntoView({ behavior: "smooth", block: "center" });
            toast.error(msg);
            setBusy(false);
            return;
          }

          if (Number(feeVal) >= Number(grossVal)) {
            const msg = t("Bank wire fees cannot equal or exceed the gross deposit amount.");
            setFieldErrors({ fee: msg });
            const el = formRef.current?.elements.namedItem("fee") as HTMLInputElement | null;
            el?.focus();
            el?.scrollIntoView({ behavior: "smooth", block: "center" });
            toast.error(msg);
            setBusy(false);
            return;
          }

          if (Number(feeVal) === 0 && !isZeroFees) {
            const msg = t("Record the incoming fee or explicitly confirm zero fees.");
            setFieldErrors({ zeroFeesConfirmed: msg });
            setTimeout(() => {
              zeroFeesCheckboxRef.current?.focus();
              zeroFeesContainerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
            }, 60);
            toast.error(msg);
            setBusy(false);
            return;
          }

          if (reviewContext && reviewContext.duplicates.length > 0 && !bankEvidence.paymentEvidenceId) {
            if (!isDuplicates) {
              const msg = t("A matching payment reference or receipt exists. Verify that this is a separate bank payment.");
              setFieldErrors({ duplicatesVerified: msg });
              setTimeout(() => {
                duplicatesCheckboxRef.current?.focus();
                duplicatesContainerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
              }, 60);
              toast.error(msg);
              setBusy(false);
              return;
            }
          }

          const verifiedSeparateNote = (bankEvidence.separatePaymentNote || (noteVal.trim().length >= 10 ? noteVal.trim() : "") || (isDuplicates ? "Distinct bank transfer verified by administrator" : "")).trim();
          const calculation = {
            ...baseItem,
            gross: grossVal,
            fee: feeVal,
            zeroFeesConfirmed: isZeroFees,
            ...(unitsVal ? { unitsPerUsd: unitsVal } : {}),
            ...(fxVal ? { fxSource: fxVal } : {}),
            duplicatesVerified: isDuplicates,
            reason: noteVal,
            ...(bankEvidence.paymentEvidenceId ? { paymentEvidenceId: bankEvidence.paymentEvidenceId } : {}),
            ...(bankEvidence.bankReceivedAmount ? { bankReceivedAmount: bankEvidence.bankReceivedAmount } : {}),
            ...(verifiedSeparateNote.length >= 10 ? { separatePaymentNote: verifiedSeparateNote } : {}),
          };
          setPreview(await call("top-up-preview", calculation));
          return;
        }
        body["requestId"] = requestIdentity(body);
      } else if (action === "top-up-withdraw") {
        const withdrawReason = text("reason").trim();
        if (!admin) {
          if (!withdrawReason) {
            const msg = t("Please state the reason for withdrawing this top-up request.");
            setFieldErrors({ reason: msg });
            const el = formRef.current?.elements.namedItem("reason") as HTMLTextAreaElement | null;
            el?.focus();
            el?.scrollIntoView({ behavior: "smooth", block: "center" });
            toast.error(msg);
            setBusy(false);
            return;
          }
          if (withdrawReason.length < 5) {
            const msg = t("Please explain the reason for withdrawal using at least 5 characters.");
            setFieldErrors({ reason: msg });
            const el = formRef.current?.elements.namedItem("reason") as HTMLTextAreaElement | null;
            el?.focus();
            el?.scrollIntoView({ behavior: "smooth", block: "center" });
            toast.error(msg);
            setBusy(false);
            return;
          }
        }
        endpoint = "top-up-decision";
        body = { ...baseItem, decision: "WITHDRAW", reason: withdrawReason || note };
        body["requestId"] = requestIdentity(body);
      } else if (action === "destination") {
        const accName = text("accountName");
        if (!accName) {
          const msg = t("Please provide the beneficiary account holder name.");
          setFieldErrors({ accountName: msg });
          const el = formRef.current?.elements.namedItem("accountName") as HTMLInputElement | null;
          el?.focus();
          el?.select();
          toast.error(msg);
          setBusy(false);
          return;
        }
        const bankName = text("bankName");
        if (!bankName) {
          const msg = t("Please provide the bank or institution name.");
          setFieldErrors({ bankName: msg });
          const el = formRef.current?.elements.namedItem("bankName") as HTMLInputElement | null;
          el?.focus();
          el?.select();
          toast.error(msg);
          setBusy(false);
          return;
        }
        const accNum = text("accountNumber");
        if (!accNum) {
          const msg = t("Please provide the bank account number or IBAN.");
          setFieldErrors({ accountNumber: msg });
          const el = formRef.current?.elements.namedItem("accountNumber") as HTMLInputElement | null;
          el?.focus();
          el?.select();
          toast.error(msg);
          setBusy(false);
          return;
        }
        body = {
          ...(item ? baseItem : {}),
          label: text("label"),
          currencies: text("currencies")
            .split(",")
            .map((c) => c.trim().toUpperCase())
            .filter(Boolean),
          accountName: accName,
          bankName: bankName,
          accountNumber: accNum,
          ...optional("instructions"),
          reason: note,
        };
      } else if (action === "destination-review") {
        body = { revisionId: item?.revisionId, action: text("action"), reason: note };
      } else if (action === "destination-archive") {
        body = { ...baseItem, reason: note };
      } else if (action === "destination-reveal") {
        const p = await call(action, { revisionId: item?.revisionId, reason: note });
        setRevealed(p);
        return;
      } else if (action === "method") {
        const details: Record<string, string> = {};
        for (let i = 0; i < detailCount; i++) {
          const k = text(`detailKey${i}`);
          const v = text(`detailValue${i}`);
          if (k && v) details[k] = v;
        }
        if (!note || note.trim().length < 10) {
          setFieldErrors((prev) => ({
            ...prev,
            reason: t("Please provide a detailed audit reason (at least 10 characters)."),
          }));
          setBusy(false);
          return;
        }
        body = {
          ...(item ? baseItem : {}),
          name: text("name"),
          kind: text("kind"),
          currencies: text("currencies")
            .split(",")
            .map((c) => c.trim().toUpperCase())
            .filter(Boolean),
          details,
          status: text("status"),
          sortOrder: Number(text("sortOrder")),
          reason: note,
        };
      } else if (action === "route") {
        body = {
          ...(item ? baseItem : {}),
          name: text("name"),
          sourceCurrency: text("sourceCurrency"),
          payoutCurrency: text("payoutCurrency"),
          fixedFee: text("fixedFee"),
          percentFee: text("percentFee"),
          isActive: checked("isActive"),
          zeroFeesConfirmed: checked("zeroFeesConfirmed"),
          reason: note,
        };
      } else if (action === "policy") {
        body = { global: text("global") === "true", mode: text("mode"), reason: note };
      } else if (action === "payout-cancel") {
        endpoint = "payout-transition";
        body = {
          ...baseItem,
          action: "CANCEL",
          reason: note?.trim() || "Cancelled by partner",
        };
      } else if (action === "payout-transition" || action === "payout-paid") {
        const curStatus = livePayoutItem?.status ?? item?.status ?? "PENDING_REVIEW";
        if (action === "payout-transition" && (curStatus === "PENDING_REVIEW" || curStatus === "APPROVED")) {
          if (payoutDecision === "ACCEPT") {
            const currentPayoutId = livePayoutItem?.id ?? item?.id;
            let currentVersion = livePayoutItem?.version ?? item?.version ?? 0;
            if (curStatus === "PENDING_REVIEW") {
              const approveRes = await call("payout-transition", {
                id: currentPayoutId,
                expectedVersion: currentVersion,
                action: "APPROVE",
                reason: payoutAuditReason.trim() || note || t("Admin accepted withdrawal request"),
              });
              currentVersion = approveRes?.version ?? (currentVersion + 1);
            }
            const startRes = await call("payout-transition", {
              id: currentPayoutId,
              expectedVersion: currentVersion,
              action: "START",
              reason: payoutAuditReason.trim() || note || t("Admin started offline payment processing"),
            });
            toast.success(t("Withdrawal accepted. Bank transfer is now in progress."));
            const updated = startRes ?? {
              ...(livePayoutItem ?? item!),
              status: "PROCESSING",
              version: currentVersion + 1,
              attempt: startRes?.attempt ?? livePayoutItem?.attempt ?? item?.attempt,
            };
            setLivePayoutItem(updated);
            setPaidAmount(String(updated.payoutAmount ?? ""));
            setPaidCurrency(updated.payoutCurrency ?? "USD");
            onSuccess();
            setBusy(false);
            return;
          } else if (payoutDecision === "REJECT") {
            const rejectReason = payoutAuditReason.trim() || note;
            if (!rejectReason) {
              setError(t("Please provide a reason for rejecting this withdrawal."));
              setBusy(false);
              return;
            }
            await call("payout-transition", {
              id: livePayoutItem?.id ?? item?.id,
              expectedVersion: livePayoutItem?.version ?? item?.version ?? 0,
              action: "REJECT",
              reason: rejectReason,
            });
            toast.success(t("Withdrawal rejected. Reserved funds released."));
            onSuccess();
            void close();
            setBusy(false);
            return;
          }
        } else {
          const fileToUpload = paidFile ?? (f.get("file") as File);
          if (!fileToUpload || !fileToUpload.size) {
            setError(t("Please upload the bank payment receipt."));
            setBusy(false);
            return;
          }
          const refToUse = paidBankRef.trim() || text("externalReference");
          if (!refToUse) {
            setError(t("Please provide a verified bank transaction reference."));
            setBusy(false);
            return;
          }
          let currentAttemptId = livePayoutItem?.attempt?.id ?? item?.attempt?.id;
          let currentVersion = livePayoutItem?.version ?? item?.version ?? 0;
          if (livePayoutItem?.status === "APPROVED" || !currentAttemptId) {
            const startRes = await call("payout-transition", {
              id: livePayoutItem?.id ?? item?.id,
              expectedVersion: currentVersion,
              action: "START",
              reason: t("Admin initialized offline payment attempt"),
            });
            currentAttemptId = startRes?.attempt?.id;
            currentVersion = startRes?.version ?? (currentVersion + 1);
          }
          const receiptId = await upload(fileToUpload, "WALLET_PAYOUT");
          const amtToUse = paidAmount || text("paidAmount") || String(livePayoutItem?.payoutAmount ?? item?.payoutAmount ?? "");
          const agreedAmount = Number(livePayoutItem?.payoutAmount ?? item?.payoutAmount ?? 0);
          const actualAmount = Number(amtToUse);
          const feeAmount = Number(paidBankFee) || 0;
          const isFeeVariance = feeAmount > 0 && Math.abs(actualAmount + feeAmount - agreedAmount) < 0.01;
          const hasVariance = actualAmount !== agreedAmount && !isFeeVariance;
          const hasOverpayment = actualAmount > agreedAmount;
          if (hasVariance && !payoutVarianceConfirmed && !checked("varianceConfirmed")) {
            setError(t("The actual payment differs from the agreed amount. Please confirm the variance verification checkbox."));
            setBusy(false);
            return;
          }
          if (hasOverpayment && !payoutOverpaymentApproved && !checked("overpaymentApproved")) {
            setError(t("Actual payout exceeds agreed amount. Platform Owner overpayment authorization is required."));
            setBusy(false);
            return;
          }
          endpoint = "payout-paid";
          body = {
            id: livePayoutItem?.id ?? item?.id,
            expectedVersion: currentVersion,
            attemptId: currentAttemptId,
            receiptId,
            externalReference: refToUse,
            occurredAt: new Date(paidOccurredAt || text("occurredAt") || Date.now()).toISOString(),
            paidAmount: amtToUse,
            paidCurrency: paidCurrency || text("paidCurrency") || livePayoutItem?.payoutCurrency || item?.payoutCurrency || "USD",
            ...(feeAmount > 0 ? {
              feeDeducted: feeAmount.toFixed(2),
              feeReason: paidFeeReason.trim() || t("Intermediary bank wire fee"),
            } : {}),
            reason: paidReason.trim() || (feeAmount > 0 ? t("Offline bank transfer completed with {fee} fee deducted", { fee: feeAmount.toFixed(2) }) : note || t("Offline bank transfer completed")),
            varianceConfirmed: isFeeVariance ? true : (hasVariance ? (payoutVarianceConfirmed || checked("varianceConfirmed")) : false),
            overpaymentApproved: hasOverpayment ? (payoutOverpaymentApproved || checked("overpaymentApproved")) : false,
          };
          body["requestId"] = requestIdentity(body);
        }
      } else if (action === "credit-verification" || action === "credit-recovery") {
        body = { entryId: text("entryId"), reason: note };
        if (action === "credit-recovery") body["requestId"] = requestIdentity(body);
      } else if (action === "offset") {
        body = { targetId: text("targetId"), amount: text("amount"), reason: note };
        body["requestId"] = requestIdentity(body);
      } else if (action === "suspend") {
        const { id: _id, ...v } = baseItem;
        body = { ...v, suspended: text("suspended") === "true", reason: note };
      } else if (action === "top-up-recovery") {
        body = { id: item?.id, reason: note };
        body["requestId"] = requestIdentity(body);
      } else if (action === "recovery-apply") {
        body = { ...baseItem, amount: text("amount"), reason: note };
        body["requestId"] = requestIdentity(body);
      } else if (action === "payout-return") {
        const receiptId = await upload(f.get("file") as File, "WALLET_PAYOUT");
        body = {
          id: item?.id,
          receiptId,
          amount: text("amount"),
          currency: text("currency"),
          externalReference: text("externalReference"),
          occurredAt: new Date(text("occurredAt")).toISOString(),
          reason: note,
        };
        body["requestId"] = requestIdentity(body);
      } else {
        throw new Error(t("This action needs a verified Admin review."));
      }

      await call(endpoint, body);
      const successMessages: Partial<Record<WalletAction, string>> = {
        "top-up": admin
          ? (adjType === "CREDIT"
              ? t("Partner wallet credited successfully.")
              : t("Partner wallet balance reduced successfully."))
          : t("Deposit proof submitted successfully. It will be reviewed by platform admins."),
        "admin-adjustment":
          adjType === "CREDIT"
            ? t("Partner wallet credited successfully.")
            : adjDirectDebit
            ? t("Partner wallet balance reduced successfully.")
            : t("Wallet deduction request sent to partner for confirmation."),
        "top-up-decision": decision === "REJECT" ? t("Deposit request rejected.") : t("Top-up approved and funds credited successfully."),
        "top-up-withdraw": t("Deposit request withdrawn successfully."),
        "payout": t("Bank payout request submitted successfully."),
        "payout-transition": t("Payout status updated successfully."),
        "payout-revise": t("Payout terms revised successfully."),
        "payout-consent": t("Payout terms confirmed successfully."),
        "transfer": t("Commercial credit moved to wallet balance successfully."),
        "destination": t("Bank destination account saved successfully."),
        "destination-review": t("Bank account status updated."),
        "destination-reveal": t("Bank details retrieved."),
        "policy": t("Wallet policy updated successfully."),
        "method": t("Payment method saved successfully."),
      };
      toast.success(successMessages[action] ?? t("Wallet updated successfully."));
      onSuccess();
    } catch (err) {
      const msg = requestErrorMessage(err, t("The wallet action could not be completed. Your entered details are retained."));
      if (
        msg.toLowerCase().includes("instructions changed") ||
        msg.includes("INSTRUCTIONS_CHANGED") ||
        (err instanceof Error && err.message.toLowerCase().includes("instructions changed"))
      ) {
        const errorMsg = t("These receiving instructions changed. Confirm that you already paid using the previous instructions.");
        setFieldErrors((prev) => ({
          ...prev,
          acceptPreviousInstructions: errorMsg,
        }));
        setTimeout(() => {
          acceptPreviousCheckboxRef.current?.focus();
          acceptPreviousContainerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 80);
      } else if (
        msg.toLowerCase().includes("zero fees") ||
        msg.toLowerCase().includes("incoming fee") ||
        msg.includes("FEE_CONFIRMATION_REQUIRED")
      ) {
        setFieldErrors((prev) => ({
          ...prev,
          zeroFeesConfirmed: msg,
        }));
        setTimeout(() => {
          zeroFeesCheckboxRef.current?.focus();
          zeroFeesContainerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 80);
      } else if (
        msg.toLowerCase().includes("matching payment reference") ||
        msg.includes("DUPLICATE_EVIDENCE") ||
        msg.toLowerCase().includes("duplicate transfer") ||
        msg.toLowerCase().includes("matching payment evidence")
      ) {
        if (preview) setPreview(null);
        setFieldErrors((prev) => ({
          ...prev,
          duplicatesVerified: msg,
        }));
        setTimeout(() => {
          duplicatesCheckboxRef.current?.focus();
          duplicatesContainerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 80);
      }
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  const close = async () => {
    if (busy) return;
    if (dirty && !revealed) {
      const confirmed = await confirm({
        title: t("Discard unsaved changes?"),
        message: t("Discard the unsaved wallet form? Your entered details will not be saved."),
        confirmLabel: t("Discard"),
        destructive: true,
      });
      if (!confirmed) return;
    }
    onClose();
  };

  return (
  <>
    <DialogRoot
      open
      onOpenChange={(v) => {
        if (!v) void close();
      }}
    >
      <DialogContent
        className={cn(
          "max-w-xl",
          action === "top-up" && !admin && "max-w-4xl",
          (action === "admin-adjustment" || (action === "top-up" && admin)) && "max-w-2xl"
        )}
        onEscapeKeyDown={(e) => {
          e.preventDefault();
          void close();
        }}
        onPointerDownOutside={(e) => {
          if (dirty || busy) e.preventDefault();
        }}
      >
        <DialogHeader className={cn(action === "top-up" && !admin && "py-3 px-5 sm:py-3.5 sm:px-6")}>
          <DialogTitle>
            {admin && (action === "top-up" || action === "admin-adjustment")
              ? (adjType === "CREDIT" ? t("Direct Wallet Top-Up") : t("Manual Account Adjustment"))
              : (action === "payout-transition" || action === "payout-paid")
              ? ((livePayoutItem?.status ?? item?.status) === "PENDING_REVIEW"
                  ? t("Review Partner Withdrawal Request")
                  : t("Complete Bank Payout"))
              : t(TITLES[action])}
          </DialogTitle>
          <DialogDescription className="leading-relaxed">
            {admin && (action === "top-up" || action === "admin-adjustment")
              ? t(
                  "Directly credit or adjust partner wallet balance. All transactions are logged in the audit trail and the partner is notified immediately."
                )
              : (action === "payout-transition" || action === "payout-paid")
              ? ((livePayoutItem?.status ?? item?.status) === "PENDING_REVIEW"
                  ? t("Review the requested withdrawal amount, reserved balance, and beneficiary bank destination before accepting.")
                  : t("Execute the bank transfer to the partner's account, then record the bank reference and proof."))
              : action === "top-up"
              ? t(
                  "Pay using the bank or transfer details below, then attach your payment proof. Platform admin reviews and credits your balance."
                )
              : action === "top-up-decision"
              ? t(
                  "Verify bank transfer evidence and approve credit to partner wallet."
                )
              : action === "transfer"
              ? t(
                  "Move verified finance credit immediately with zero internal fees. Moved funds cannot be withdrawn twice."
                )
              : action === "payout"
              ? t(
                  "Withdraw your available wallet balance directly to your verified bank account via wire transfer."
                )
              : action === "destination-reveal"
              ? t("Company bank account details for wire payouts. Check the destination verification status before use.")
              : action === "destination-review"
              ? t("Review partner bank account ownership and verify or revoke payout eligibility.")
              : action === "destination"
              ? t("Register or update a verified partner bank account for automated or manual wire payouts.")
              : action === "method"
              ? t("Configure company receiving bank details shown to partners for offline wire top-ups.")
              : action === "route"
              ? t("Configure payout corridor rules, currency pair conversion, and bank processing fees.")
              : action === "payout-cancel"
              ? t("Cancel this withdrawal request and release any held balance back to the partner.")
              : action === "payout-return"
              ? t("Record returned bank funds from a failed or rejected wire transfer back to the wallet.")
              : action === "payout-revise"
              ? t("Propose adjusted payout exchange terms or revised amounts for partner confirmation.")
              : action === "payout-consent"
              ? t("Review revised withdrawal terms and confirm or dispute the new payout parameters.")
              : action === "suspend"
              ? t("Control whether this partner agency is permitted to spend from their wallet on bookings and request bank withdrawals.")
              : action === "policy"
              ? t("Configure whether this partner operates under standard monthly billing terms or a legacy prepaid policy.")
              : admin
              ? t("Configure and update partner financial parameters.")
              : t("Review the entered financial parameters carefully. All actions are logged in the audit trail.")}
          </DialogDescription>
        </DialogHeader>

        <form
          ref={formRef}
          noValidate
          onSubmit={submit}
          className="flex flex-col flex-1 min-h-0 overflow-hidden"
          onChange={(e) => {
            setDirty(true);
            if (preview) setPreview(null);
            const target = e.target as unknown as HTMLInputElement;
            if (target.name === "methodRevisionId") setMethodId(target.value);
            if (target.name === "currency") setSelectedCurrency(target.value);
            if (target.name === "fundingSource") setSelectedFundingSource(target.value);
          }}
        >
          <DialogBody className={cn("overflow-y-auto max-h-[78vh]", action === "top-up" && "py-3 px-5 sm:py-3.5 sm:px-6")}>
            <div className={cn("space-y-4", action === "top-up" && "space-y-2.5")}>

              {action === "method" && (
                <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs space-y-1.5">
                  <div className="flex items-center gap-2 font-bold text-amber-900 dark:text-amber-200">
                    <ShieldCheck className="size-4 text-amber-600 dark:text-amber-400" />
                    <span><T source="Platform Receiving Bank Account (Decision B18)" /></span>
                  </div>
                  <p className="text-muted-foreground leading-relaxed">
                    <T source="Only the Platform Owner can create, modify, or publish official receiving bank accounts. Publishing creates an immutable revision and dispatches an immediate notification to all active partners." />
                  </p>
                </div>
              )}


              {(item?.reference || item?.receiptId || item?.attempt?.receiptId) && (() => {
                const activeReceiptId = item?.receiptId || item?.attempt?.receiptId;
                const activeReceipt = item?.receipt || item?.attempt?.receipt;
                const isPdf = isPdfReceipt(activeReceipt);
                const receiptBase = item?.partnerCompanyId
                  ? `/api/${admin ? "platform" : "partner"}/wallet/accounts/${encodeURIComponent(item.partnerCompanyId)}`
                  : base;

                return (
                  <div className="rounded-2xl border border-border/80 bg-muted/30 p-4 text-xs space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      {item?.reference ? (
                        <div className="space-y-0.5">
                          <p className="font-bold uppercase tracking-wider text-muted-foreground text-[10px]">
                            <T source="Partner Payment Reference" />
                          </p>
                          <p className="font-mono font-bold text-foreground text-sm break-all">{item.reference}</p>
                        </div>
                      ) : (
                        <div className="space-y-0.5">
                          <p className="font-bold uppercase tracking-wider text-muted-foreground text-[10px]">
                            <T source="Payment Record" />
                          </p>
                          <p className="font-mono font-bold text-foreground text-xs">{item?.id}</p>
                        </div>
                      )}

                      {item?.amount && (
                        <div className="text-end shrink-0">
                          <p className="font-bold uppercase tracking-wider text-muted-foreground text-[10px]">
                            <T source="Amount" />
                          </p>
                          <span className="font-mono font-bold text-sm text-foreground tabular-nums">
                            {currency(item.amount, item.currencyCode)}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Uploaded Receipt Evidence Section */}
                    {activeReceiptId && (
                      <div className="pt-2 border-t border-border/60">
                        {isPdf ? (
                          <div className="rounded-xl border border-border/80 bg-card p-3 space-y-2.5">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2 min-w-0">
                                <div className="grid size-7 place-items-center rounded-lg bg-rose-500/10 text-rose-600 shrink-0">
                                  <FileText className="size-4" />
                                </div>
                                <div className="min-w-0">
                                  <p className="text-xs font-bold text-foreground truncate">
                                    {activeReceipt?.originalFileName || t("Payment Deposit Receipt.pdf")}
                                  </p>
                                  <p className="text-[10px] text-muted-foreground">
                                    <T source="PDF Document Evidence" />
                                  </p>
                                </div>
                              </div>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-600 border border-rose-500/20 shrink-0">
                                <T source="PDF" />
                              </span>
                            </div>

                            <div className="flex items-center justify-end gap-2 pt-1 border-t border-border/40">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                asChild
                                className="h-7.5 px-3 text-xs font-semibold gap-1.5 shadow-2xs"
                              >
                                <PrivateFileLink
                                  href={`${receiptBase}/receipts/${activeReceiptId}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  download={activeReceipt?.originalFileName || "deposit-receipt.pdf"}
                                >
                                  <Download className="size-3.5 text-muted-foreground" />
                                  <span><T source="Download Receipt" /></span>
                                </PrivateFileLink>
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <div className="rounded-xl border border-border/80 bg-card p-3 space-y-2.5">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2 min-w-0">
                                <div className="grid size-7 place-items-center rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 shrink-0">
                                  <Receipt className="size-4" />
                                </div>
                                <div className="min-w-0">
                                  <p className="text-xs font-bold text-foreground">
                                    <T source="Payment Proof Evidence" />
                                  </p>
                                  <p className="text-[10px] text-muted-foreground truncate">
                                    {activeReceipt?.originalFileName || t("Bank wire deposit slip image")}
                                  </p>
                                </div>
                              </div>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                                <T source="Image Evidence" />
                              </span>
                            </div>

                            {/* Interactive Thumbnail Box */}
                            <div
                              role="button"
                              tabIndex={0}
                              onClick={() =>
                                setPreviewReceipt({
                                  url: `${receiptBase}/receipts/${activeReceiptId}`,
                                  previewEdge: 480,
                                  title: t("Top-up Deposit Proof"),
                                  reference: item.reference,
                                  amount: item.amount,
                                  currencyCode: item.currencyCode,
                                  originalFileName: activeReceipt?.originalFileName,
                                  mimeType: activeReceipt?.mimeType || activeReceipt?.contentType,
                                })
                              }
                              className="group relative cursor-pointer overflow-hidden rounded-xl border border-border/80 bg-black/5 dark:bg-black/40 flex items-center justify-center min-h-[120px] max-h-[190px] transition hover:border-primary/50"
                            >
                              <PrivateImage
                                src={`${receiptBase}/receipts/${activeReceiptId}?preview=1&edge=480`}
                                loading="lazy"
                                alt={t("Payment Proof Receipt")}
                                className="max-h-[170px] max-w-full object-contain rounded-lg transition duration-200 group-hover:scale-105"
                              />
                              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-background text-foreground text-xs font-bold shadow-md">
                                  <Eye className="size-3.5 text-primary" />
                                  <T source="Click to Preview Image" />
                                </span>
                              </div>
                            </div>

                            {/* Action Buttons */}
                            <div className="flex items-center justify-between pt-1">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                  setPreviewReceipt({
                                    url: `${receiptBase}/receipts/${activeReceiptId}`,
                                    previewEdge: 480,
                                    title: t("Top-up Deposit Proof"),
                                    reference: item.reference,
                                    amount: item.amount,
                                    currencyCode: item.currencyCode,
                                    originalFileName: activeReceipt?.originalFileName,
                                    mimeType: activeReceipt?.mimeType || activeReceipt?.contentType,
                                  })
                                }
                                className="h-8 text-xs font-semibold gap-1.5 shadow-2xs text-primary hover:bg-primary/10"
                              >
                                <Eye className="size-3.5" />
                                <span><T source="Preview Image" /></span>
                              </Button>

                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                asChild
                                className="h-8 text-xs font-semibold gap-1.5 shadow-2xs"
                              >
                                <PrivateFileLink
                                  href={`${receiptBase}/receipts/${activeReceiptId}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  download={activeReceipt?.originalFileName || "deposit-receipt"}
                                >
                                  <Download className="size-3.5 text-muted-foreground" />
                                  <span><T source="Download Receipt" /></span>
                                </PrivateFileLink>
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Optional Collapsible Bank Payment Evidence & Multi-Split */}
              {action === "top-up-decision" && (
                <div className="rounded-2xl border border-border/80 bg-muted/20 overflow-hidden shadow-2xs">
                  <button
                    type="button"
                    onClick={() => setShowEvidenceFields((prev) => !prev)}
                    className="w-full flex items-center justify-between p-3 text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-muted/40 transition cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <Split className="size-3.5 text-primary" />
                      <span><T source="Link Existing Payment Evidence or Split Receipt (Optional)" /></span>
                    </div>
                    <div className="flex items-center gap-2">
                      {bankEvidence.paymentEvidenceId || bankEvidence.bankReceivedAmount ? (
                        <span className="text-[10px] font-bold text-primary bg-primary/10 px-2 py-0.5 rounded-full border border-primary/20">
                          <T source="Active Split Configured" />
                        </span>
                      ) : (
                        <span className="text-[10px] font-semibold text-muted-foreground bg-background px-2 py-0.5 rounded-full border border-border/70">
                          <T source="Default: Single payment" />
                        </span>
                      )}
                      <ChevronDown className={cn("size-3.5 transition-transform duration-200", showEvidenceFields && "rotate-180")} />
                    </div>
                  </button>
                  {showEvidenceFields && (
                    <div className="p-3 border-t border-border/60 bg-background/50">
                      <BankPaymentEvidenceFields
                        base={base}
                        currency={item?.currencyCode}
                        reference={item?.reference}
                        onChange={setBankEvidence}
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Revealed Bank Details Card */}
              {revealed && (
                <dl className="space-y-2.5 rounded-2xl border border-border/80 bg-muted/20 p-4 text-xs">
                  {[
                    ["Account holder name", revealed["accountName"]],
                    ["Bank or receiving institution", revealed["bankName"]],
                    ["Account number or IBAN", revealed["accountNumber"]],
                    ["Bank transfer instructions", revealed["instructions"]],
                  ].map(([k, v]) => (
                    <div key={k} className="border-b border-border/60 pb-2.5 last:border-0 last:pb-0 flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <dt className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                          {t(k!)}
                        </dt>
                        <dd className="mt-0.5 font-mono text-xs font-bold text-foreground break-all" dir="auto">
                          {v || "—"}
                        </dd>
                      </div>
                      {v && (
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(v);
                            toast.success(t("Copied to clipboard"));
                          }}
                          title={t("Copy to clipboard")}
                          className="text-muted-foreground hover:text-foreground p-1 rounded-md hover:bg-muted transition cursor-pointer shrink-0 mt-1"
                        >
                          <Copy className="size-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </dl>
              )}

              {/* 1. Dedicated Modern Top Up Wallet Desk (Side-by-Side on Desktop) */}
              {action === "top-up" && !admin && (
                <div className="space-y-3">
                  {/* Clean, Simple Dues Summary */}
                  {(financeDues.overdueUsd > 0 || financeDues.currentDueUsd > 0) && (
                    <div className="rounded-xl border border-border/80 bg-muted/30 px-3.5 py-2 flex flex-wrap items-center gap-3 sm:gap-4 text-xs">
                      <div className="flex items-center gap-3 sm:gap-4 flex-wrap">
                        {financeDues.overdueUsd > 0 && (
                          <div className="flex items-center gap-1.5">
                            <span className="size-2 rounded-full bg-rose-500 shrink-0" />
                            <span className="text-muted-foreground"><T source="Overdue Debt" />:</span>
                            <strong className="font-mono font-bold text-rose-700 dark:text-rose-400">
                              {currency(financeDues.overdueUsd, "USD")}
                            </strong>
                          </div>
                        )}

                        {financeDues.overdueUsd > 0 && financeDues.currentDueUsd > 0 && (
                          <span className="text-border/80 hidden sm:inline">|</span>
                        )}

                        {financeDues.currentDueUsd > 0 && (
                          <div className="flex items-center gap-1.5">
                            <span className="size-2 rounded-full bg-amber-500 shrink-0" />
                            <span className="text-muted-foreground"><T source="Current Month Due" />:</span>
                            <strong className="font-mono font-bold text-amber-700 dark:text-amber-400">
                              {currency(financeDues.currentDueUsd, "USD")}
                            </strong>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Multi-bank Receiving Account Selector if multiple published accounts */}
                  {config.methods.filter((m) => m.status === "PUBLISHED").length > 1 && (
                    <div className="space-y-1.5 pb-0.5">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                          <T source="Select Receiving Company Bank" />
                        </label>
                        <span className="text-[10px] text-muted-foreground font-medium">
                          {config.methods.filter((m) => m.status === "PUBLISHED").length}{" "}
                          <T source="Banks Available" />
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {config.methods
                          .filter((m) => m.status === "PUBLISHED")
                          .map((m) => {
                            const rev = m.revisions[0];
                            const isSelected = effectiveMethodId === rev?.id;
                            return (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() => {
                                  if (rev?.id) {
                                    setMethodId(rev.id);
                                    setAcceptPreviousInstructions(false);
                                    clearFieldError("acceptPreviousInstructions");
                                    if (rev.currencies && rev.currencies.length > 0 && !rev.currencies.includes(topUpCurrency)) {
                                      setTopUpCurrency(rev.currencies.includes("USD") ? "USD" : rev.currencies[0]!);
                                    }
                                  }
                                }}
                                className={cn(
                                  "flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-bold transition border cursor-pointer",
                                  isSelected
                                    ? "border-primary bg-primary/10 text-primary shadow-2xs ring-1 ring-primary/20"
                                    : "border-border/80 bg-background/80 hover:bg-muted text-muted-foreground hover:text-foreground"
                                )}
                              >
                                <Landmark className="size-3.5 shrink-0" />
                                <span>{t(m.name)}</span>
                                {isSelected && (
                                  <span className="size-1.5 rounded-full bg-emerald-500 shrink-0" />
                                )}
                              </button>
                            );
                          })}
                      </div>
                    </div>
                  )}

                  <input type="hidden" name="methodRevisionId" value={effectiveMethodId} />

                  <div className="grid gap-3.5 md:grid-cols-12 items-start">
                    {/* Left: Official Company Bank Account Card */}
                    <div className="md:col-span-5 rounded-2xl border border-border/80 bg-muted/20 p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 min-w-0">
                          <Landmark className="size-4 text-primary shrink-0" />
                          <span className="text-xs font-bold text-foreground truncate">
                            {config.methods.find((m) => m.revisions.some((r) => r.id === effectiveMethodId))?.name ? (
                              t(config.methods.find((m) => m.revisions.some((r) => r.id === effectiveMethodId))!.name)
                            ) : (
                              <T source="Official Company Bank Account" />
                            )}
                          </span>
                        </div>
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                          <T source="Verified Channel" />
                        </span>
                      </div>

                      {instructions ? (
                        <div className="space-y-1.5 pt-0.5">
                          {Object.entries(instructions.details).map(([k, displayVal]) => {
                            const normKey = k.toLowerCase().replace(/[^a-z0-9]/g, "");
                            const isMemo = normKey.includes("memo") || normKey.includes("instruction") || normKey.includes("reference");

                            if (isMemo) {
                              return (
                                <div
                                  key={k}
                                  className="p-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 dark:bg-amber-500/15 flex flex-col justify-between space-y-1"
                                >
                                  <div className="flex items-center justify-between">
                                    <span className="text-[9px] uppercase font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1">
                                      <FileText className="size-3" />
                                      {t("Transfer Memo / Reference (Mandatory)")}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        void navigator.clipboard.writeText(displayVal);
                                        toast.success(t("Memo copied to clipboard"));
                                      }}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/20 hover:bg-amber-500/30 text-amber-900 dark:text-amber-200 text-[10px] font-bold cursor-pointer transition-colors"
                                      title={t("Copy Memo")}
                                    >
                                      <Copy className="size-2.5" />
                                      <span><T source="Copy Memo" /></span>
                                    </button>
                                  </div>
                                  <span className="font-mono text-xs font-bold text-foreground select-all break-words leading-relaxed">
                                    {displayVal}
                                  </span>
                                </div>
                              );
                            }

                            return (
                              <div
                                key={k}
                                className="p-2 rounded-xl border border-border/60 bg-background/90 flex flex-col justify-between"
                              >
                                <span className="text-[9px] uppercase font-bold text-muted-foreground">
                                  {t(formatDetailLabel(k))}
                                </span>
                                <div className="flex items-center justify-between gap-1 mt-0.5">
                                  <span className="font-mono text-xs font-bold text-foreground select-all break-all">
                                    {displayVal}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void navigator.clipboard.writeText(displayVal);
                                      toast.success(t("Copied to clipboard"));
                                    }}
                                    className="p-1 hover:bg-muted rounded text-muted-foreground hover:text-foreground shrink-0 transition cursor-pointer"
                                    title={t("Copy")}
                                  >
                                    <Copy className="size-3" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}

                          <p className="text-[10px] text-muted-foreground flex items-center gap-1.5 pt-0.5">
                            <Info className="size-3 text-muted-foreground/80 shrink-0" />
                            <span>
                              {t("Accepted currencies: {currencies}", {
                                currencies: instructions.currencies.join(", "),
                              })}
                            </span>
                          </p>
                        </div>
                      ) : (
                        <p className="rounded-xl border border-border/80 bg-muted/50 p-3 text-xs text-muted-foreground">
                          <T source="No receiving method is published yet. Please contact admin before transferring funds." />
                        </p>
                      )}
                    </div>

                    {/* Right: Payment Proof Submission Form */}
                    <div className="md:col-span-7 space-y-2">
                      {/* Helpful Notice about Gross Amount & Bank Fees */}
                      <div className="flex items-start gap-2 p-2.5 rounded-xl bg-blue-500/10 border border-blue-500/20 text-xs text-blue-900 dark:text-blue-200">
                        <Info className="size-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                        <div className="space-y-0.5 leading-relaxed text-[11px]">
                          <span className="font-bold text-foreground"><T source="Gross Transfer Notice:" /></span>{" "}
                          <T source="Enter the actual amount sent by your bank in your transfer currency. Do not deduct bank wire charges yourself; platform admin verifies received funds and intermediary fees during review." />
                        </div>
                      </div>

                      <div className="grid gap-2.5 sm:grid-cols-2">
                        <label className="block text-xs font-semibold text-foreground space-y-1">
                          <span><T source="Amount you transferred (Gross)" /> <span className="text-destructive">*</span></span>
                          <input
                            ref={amountInputRef}
                            name="amount"
                            type="number"
                            step="0.01"
                            min="0.01"
                            required
                            placeholder="0.00"
                            onChange={() => clearFieldError("amount")}
                            className={cn(
                              "w-full h-9 rounded-xl border bg-background px-3 text-xs font-mono font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 transition-colors",
                              fieldErrors["amount"]
                                ? "border-destructive ring-2 ring-destructive/30 focus-visible:ring-destructive/50"
                                : "border-border focus-visible:ring-primary/30"
                            )}
                          />
                          {fieldErrors["amount"] ? (
                            <span className="block text-[11px] font-semibold text-destructive mt-1 animate-in fade-in slide-in-from-top-1 duration-150">
                              {fieldErrors["amount"]}
                            </span>
                          ) : (
                            <div className="space-y-1">
                              <span className="block text-[10px] font-normal text-muted-foreground leading-normal">
                                <T source="Enter the full gross amount sent from your bank. Intermediary fees and net credited balance are confirmed by admin during review." />
                              </span>
                              {(financeDues.overdueUsd > 0 || financeDues.currentDueUsd > 0) && (
                                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                  {financeDues.overdueUsd > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (amountInputRef.current) {
                                          amountInputRef.current.value = financeDues.overdueUsd.toFixed(2);
                                          clearFieldError("amount");
                                        }
                                        toast.success(t("Filled overdue amount: {amount}", { amount: currency(financeDues.overdueUsd, "USD") }));
                                      }}
                                      className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                                    >
                                      <span className="size-1.5 rounded-full bg-rose-500 shrink-0" />
                                      <T source="Fill Overdue ({amount})" values={{ amount: currency(financeDues.overdueUsd, "USD") }} />
                                    </button>
                                  )}
                                  {financeDues.currentDueUsd > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (amountInputRef.current) {
                                          amountInputRef.current.value = financeDues.currentDueUsd.toFixed(2);
                                          clearFieldError("amount");
                                        }
                                        toast.success(t("Filled month due: {amount}", { amount: currency(financeDues.currentDueUsd, "USD") }));
                                      }}
                                      className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                                    >
                                      <span className="size-1.5 rounded-full bg-amber-500 shrink-0" />
                                      <T source="Fill Month Due ({amount})" values={{ amount: currency(financeDues.currentDueUsd, "USD") }} />
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </label>

                        <label className="block text-xs font-semibold text-foreground space-y-1">
                          <span><T source="Payment currency" /> <span className="text-destructive">*</span></span>
                          <Select
                            name="currency"
                            value={topUpCurrency}
                            onChange={(e) => setTopUpCurrency(e.target.value)}
                            className="w-full h-9 rounded-xl border border-border bg-background px-3 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                          >
                            {topUpCurrencyOptions.map((o) => (
                              <option key={o.value} value={o.value}>
                                {t(o.label)}
                              </option>
                            ))}
                          </Select>
                          <span className="block text-[10px] font-normal text-muted-foreground">
                            <T source="The currency of the bank transfer." />
                          </span>
                        </label>
                      </div>

                      <div className="grid gap-2.5 sm:grid-cols-2">
                        <label className="block text-xs font-semibold text-foreground space-y-1">
                          <span><T source="Bank wire reference / transaction ID" /> <span className="text-destructive">*</span></span>
                          <input
                            ref={referenceInputRef}
                            name="reference"
                            type="text"
                            required
                            placeholder={t("e.g. SWIFT/REF-849204")}
                            onChange={() => clearFieldError("reference")}
                            className={cn(
                              "w-full h-9 rounded-xl border bg-background px-3 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 transition-colors",
                              fieldErrors["reference"]
                                ? "border-destructive ring-2 ring-destructive/30 focus-visible:ring-destructive/50"
                                : "border-border focus-visible:ring-primary/30"
                            )}
                          />
                          {fieldErrors["reference"] ? (
                            <span className="block text-[11px] font-semibold text-destructive mt-1 animate-in fade-in slide-in-from-top-1 duration-150">
                              {fieldErrors["reference"]}
                            </span>
                          ) : (
                            <span className="block text-[10px] font-normal text-muted-foreground">
                              <T source="Provide the reference shown on your payment receipt." />
                            </span>
                          )}
                        </label>

                        <label className="block text-xs font-semibold text-foreground space-y-1">
                          <span><T source="Payment date" /></span>
                          <DateInput
                            name="paymentDate"
                            defaultValue={new Date().toISOString().split("T")[0]}
                            className="h-9 rounded-xl border-border text-xs"
                          />
                          <span className="block text-[10px] font-normal text-muted-foreground">
                            <T source="The date funds left your bank account (Day-Month-Year)." />
                          </span>
                        </label>
                      </div>

                      {/* Modern Receipt Upload Dropzone */}
                      <div className="space-y-1">
                        <label className="block text-xs font-semibold text-foreground">
                          <span><T source="Bank deposit slip / receipt" /> <span className="text-destructive">*</span></span>
                        </label>
                        <div
                          onClick={() => fileInputRef.current?.click()}
                          onDragOver={(e) => {
                            e.preventDefault();
                            setIsDragging(true);
                          }}
                          onDragLeave={() => setIsDragging(false)}
                          onDrop={(e) => {
                            e.preventDefault();
                            setIsDragging(false);
                            const file = e.dataTransfer.files?.[0];
                            if (file) {
                              if (fileInputRef.current) {
                                const dt = new DataTransfer();
                                dt.items.add(file);
                                fileInputRef.current.files = dt.files;
                              }
                              setSelectedFileName(file.name);
                              setFileError(false);
                              if (file.type.startsWith("image/")) {
                                setLocalFilePreview({
                                  name: file.name,
                                  size: (file.size / 1024).toFixed(1) + " KB",
                                  url: URL.createObjectURL(file),
                                });
                              } else {
                                setLocalFilePreview({
                                  name: file.name,
                                  size: (file.size / 1024).toFixed(1) + " KB",
                                  url: "",
                                });
                              }
                            }
                          }}
                          className={cn(
                            "group relative flex items-center justify-between rounded-xl border-2 border-dashed px-3 py-2 transition cursor-pointer",
                            (fileError || fieldErrors["file"])
                              ? "border-destructive bg-destructive/5 ring-1 ring-destructive/30"
                              : isDragging
                              ? "border-primary bg-primary/10 ring-2 ring-primary/30"
                              : "border-border/80 hover:border-primary/50 bg-muted/20 hover:bg-muted/40"
                          )}
                        >
                          <input
                            ref={fileInputRef}
                            name="file"
                            type="file"
                            accept="application/pdf,image/png,image/jpeg"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) {
                                setSelectedFileName(file.name);
                                setFileError(false);
                                if (file.type.startsWith("image/")) {
                                  setLocalFilePreview({
                                    name: file.name,
                                    size: (file.size / 1024).toFixed(1) + " KB",
                                    url: URL.createObjectURL(file),
                                  });
                                } else {
                                  setLocalFilePreview({
                                    name: file.name,
                                    size: (file.size / 1024).toFixed(1) + " KB",
                                    url: "",
                                  });
                                }
                              } else {
                                setSelectedFileName("");
                                setLocalFilePreview(null);
                              }
                            }}
                            className="hidden"
                          />
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className={cn(
                              "grid size-7 place-items-center rounded-lg transition shrink-0",
                              fileError ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-primary group-hover:scale-105"
                            )}>
                              <FileUp className="size-3.5" />
                            </div>
                            <div className="min-w-0">
                              <p className={cn("text-xs font-bold truncate", fileError ? "text-destructive" : "text-foreground")}>
                                {selectedFileName ? (
                                  <code className="font-sans font-bold text-foreground text-xs block truncate">{selectedFileName}</code>
                                ) : (
                                  <T source="Upload bank transfer slip or receipt" />
                                )}
                              </p>
                              <p className="text-[10px] text-muted-foreground">
                                <T source="Choose a file or drag & drop · PDF, PNG, JPG up to 5 MB" />
                              </p>
                            </div>
                          </div>
                          <span className={cn(
                            "text-[11px] font-semibold px-2 py-0.5 rounded-md border shrink-0 transition hidden sm:inline",
                            fileError
                              ? "border-destructive text-destructive bg-destructive/10"
                              : "border-border/80 text-primary bg-background/80 group-hover:bg-primary group-hover:text-primary-foreground group-hover:border-primary"
                          )}>
                            <T source="Browse" />
                          </span>
                        </div>

                        {(fileError || fieldErrors["file"]) && !selectedFileName && (
                          <p className="text-[11px] font-semibold text-destructive flex items-center gap-1.5 pt-0.5 animate-in fade-in">
                            <AlertCircle className="size-3.5 shrink-0" />
                            <span>{fieldErrors["file"] || <T source="Bank deposit slip / receipt is required. Please upload your payment receipt." />}</span>
                          </p>
                        )}

                        {localFilePreview && (
                          <div className="flex items-center justify-between p-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-xs">
                            <div
                              className={cn("flex items-center gap-2 min-w-0", localFilePreview.url && "cursor-pointer hover:opacity-90")}
                              onClick={() => {
                                if (localFilePreview.url) {
                                  setPreviewReceipt({
                                    url: localFilePreview.url,
                                    title: localFilePreview.name,
                                    originalFileName: localFilePreview.name,
                                    mimeType: "image/png",
                                  });
                                }
                              }}
                            >
                              {localFilePreview.url ? (
                                <PrivateImage
                                  src={localFilePreview.url}
                                  alt={localFilePreview.name}
                                  className="size-7 object-cover rounded-md border border-border shrink-0"
                                />
                              ) : (
                                <div className="grid size-7 place-items-center rounded-md bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 shrink-0 font-bold text-[9px]">
                                  <T source="PDF" />
                                </div>
                              )}
                              <div className="min-w-0">
                                <code className="font-sans font-bold text-foreground truncate text-xs block">{localFilePreview.name}</code>
                                <p className="text-[10px] text-muted-foreground">{localFilePreview.size} · <T source="Ready to submit" /></p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                if (fileInputRef.current) fileInputRef.current.value = "";
                                setSelectedFileName("");
                                setLocalFilePreview(null);
                              }}
                              className="p-1 hover:bg-emerald-500/20 rounded text-muted-foreground hover:text-foreground shrink-0 transition cursor-pointer"
                              title={t("Remove file")}
                            >
                              <X className="size-3.5" />
                            </button>
                          </div>
                        )}

                        {/* Quiet, contextual instructions confirmation directly under receipt (only shown when bank instructions changed) */}
                        {(instructionsChanged || fieldErrors["acceptPreviousInstructions"]) && (
                          <div
                            ref={acceptPreviousContainerRef}
                            className={cn(
                              "rounded-xl border p-2.5 transition-all text-xs",
                              fieldErrors["acceptPreviousInstructions"]
                                ? "border-destructive/60 bg-destructive/10 ring-1 ring-destructive/30"
                                : acceptPreviousInstructions
                                  ? "border-emerald-500/30 bg-emerald-500/5"
                                  : "border-amber-500/30 bg-amber-500/10"
                            )}
                          >
                            <label
                              htmlFor="accept-previous-instructions"
                              className="flex items-start gap-2.5 cursor-pointer select-none"
                            >
                              <input
                                ref={acceptPreviousCheckboxRef}
                                id="accept-previous-instructions"
                                type="checkbox"
                                name="acceptPreviousInstructions"
                                checked={acceptPreviousInstructions}
                                onChange={(e) => {
                                  setAcceptPreviousInstructions(e.target.checked);
                                  clearFieldError("acceptPreviousInstructions");
                                }}
                                className={cn(
                                  "mt-0.5 size-4 rounded border transition-colors cursor-pointer shrink-0",
                                  fieldErrors["acceptPreviousInstructions"]
                                    ? "border-destructive text-destructive accent-destructive"
                                    : "border-input text-primary accent-primary"
                                )}
                              />
                              <div className="space-y-0.5 min-w-0 flex-1">
                                <p className={cn(
                                  "text-xs font-semibold leading-snug",
                                  fieldErrors["acceptPreviousInstructions"] ? "text-destructive" : "text-foreground"
                                )}>
                                  <T source="I already paid using these instructions." />
                                </p>
                                <p className="text-[10px] text-muted-foreground leading-normal">
                                  <T source="If company wire details were recently updated, submit this proof against the instructions shown here." />
                                </p>
                                {fieldErrors["acceptPreviousInstructions"] && (
                                  <p role="alert" className="text-[11px] font-bold text-destructive pt-0.5 flex items-center gap-1 animate-in fade-in-50">
                                    <AlertTriangle className="size-3 shrink-0" />
                                    <span>{fieldErrors["acceptPreviousInstructions"]}</span>
                                  </p>
                                )}
                              </div>
                            </label>
                          </div>
                        )}
                      </div>

                      <label className="block text-xs font-semibold text-foreground space-y-1">
                        <span><T source="Note to operations (optional)" /></span>
                        <textarea
                          name="note"
                          rows={1}
                          maxLength={500}
                          placeholder={t("Optional wire reference or notes for treasury verification...")}
                          className="w-full h-10 rounded-xl border border-border bg-background p-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 resize-none"
                        />
                        <span className="block text-[10px] font-normal text-muted-foreground">
                          <T source="Optional instructions or deposit memo for treasury officers." />
                        </span>
                      </label>
                    </div>
                  </div>
                </div>
              )}

              {/* 1b. Executive Admin Direct Balance Top-Up & Adjustment Desk */}
              {(action === "admin-adjustment" || (action === "top-up" && admin)) && (
                <div className="space-y-4">
                  {/* Partner Context Banner */}
                  <div className="rounded-2xl border border-border/80 bg-muted/30 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className="grid size-7 place-items-center rounded-lg bg-primary/10 text-primary">
                          <Building2 className="size-4" />
                        </div>
                        <div>
                          <p className="text-xs font-bold text-foreground">
                            {summary?.partner?.legalName ?? t("Partner Company")}
                          </p>
                          <p className="text-[10px] text-muted-foreground font-mono">
                            {summary?.partner?.id ?? ""}
                          </p>
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                        <T source="Audited balance adjustment" />
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-1 border-t border-border/60 text-center">
                      <div className="p-2 rounded-xl bg-background/60 border border-border/60">
                        <p className="text-[10px] text-muted-foreground font-medium"><T source="Total Balance" /></p>
                        <p className="text-xs font-bold font-mono text-foreground">${summary?.total ?? "0.00"}</p>
                      </div>
                      <div className="p-2 rounded-xl bg-background/60 border border-border/60">
                        <p className="text-[10px] text-muted-foreground font-medium"><T source="Reserved Funds" /></p>
                        <p className="text-xs font-bold font-mono text-foreground">${summary?.reserved ?? "0.00"}</p>
                      </div>
                      <div className="p-2 rounded-xl bg-background/60 border border-emerald-500/30">
                        <p className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold"><T source="Available" /></p>
                        <p className="text-xs font-extrabold font-mono text-emerald-700 dark:text-emerald-300">${summary?.available ?? "0.00"}</p>
                      </div>
                    </div>
                  </div>

                  {/* Segmented Mode Switcher */}
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                      <T source="Adjustment Operation" />
                    </label>
                    <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-muted/60 border border-border/70">
                      <button
                        type="button"
                        onClick={() => setAdjType("CREDIT")}
                        className={cn(
                          "flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-bold transition cursor-pointer",
                          adjType === "CREDIT"
                            ? "bg-emerald-600 text-white shadow-sm ring-1 ring-emerald-500/20"
                            : "text-muted-foreground hover:text-foreground hover:bg-background/60"
                        )}
                      >
                        <Plus className="size-4 shrink-0" />
                        <span><T source="Add Funds (Top-Up)" /></span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setAdjType("DEBIT")}
                        className={cn(
                          "flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-bold transition cursor-pointer",
                          adjType === "DEBIT"
                            ? "bg-rose-600 text-white shadow-sm ring-1 ring-rose-500/20"
                            : "text-muted-foreground hover:text-foreground hover:bg-background/60"
                        )}
                      >
                        <ArrowDownLeft className="size-4 shrink-0" />
                        <span><T source="Deduct Funds (Balance Adjustment)" /></span>
                      </button>
                    </div>
                  </div>

                  {/* Amount & Real-Time Balance Projection */}
                  <div className="space-y-2.5 p-4 rounded-2xl border border-border/80 bg-muted/20">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-bold text-foreground uppercase tracking-wider">
                        {adjType === "CREDIT" ? <T source="Credit Amount" /> : <T source="Deduction Amount" />}
                        <span className="text-destructive ms-1">*</span>
                      </label>
                      <span className="text-[11px] font-semibold text-muted-foreground">
                        <T source="Currency:" /> <span className="font-bold text-foreground font-mono"><T source="USD" /></span>
                      </span>
                    </div>

                    <div className="relative">
                      <span className="absolute start-3.5 top-1/2 -translate-y-1/2 font-bold text-muted-foreground text-sm">$</span>
                      <input
                        name="amount"
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        value={adjAmount}
                        onChange={(e) => {
                          setAdjAmount(e.target.value);
                          clearFieldError("amount");
                        }}
                        placeholder="0.00"
                        className={cn(
                          "w-full ps-8 pe-14 py-2.5 rounded-xl border bg-background text-base font-bold font-mono text-foreground focus-visible:outline-none focus-visible:ring-2 transition-colors",
                          fieldErrors["amount"]
                            ? "border-destructive ring-2 ring-destructive/30 focus-visible:ring-destructive/50"
                            : "border-border focus-visible:ring-primary/30"
                        )}
                      />
                      {fieldErrors["amount"] && (
                        <span className="block text-[11px] font-semibold text-destructive mt-1 animate-in fade-in slide-in-from-top-1 duration-150">
                          {fieldErrors["amount"]}
                        </span>
                      )}
                      <span className="absolute end-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground font-mono"><T source="USD" /></span>
                    </div>

                    {/* Quick Amount Presets */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {(adjType === "CREDIT" ? ["50", "100", "500", "1000", "5000"] : ["25", "50", "100", "250", "500"]).map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setAdjAmount(`${preset}.00`)}
                          className={cn(
                            "px-2.5 py-1 rounded-lg text-[11px] font-bold font-mono transition border cursor-pointer",
                            adjAmount === `${preset}.00`
                              ? "fp-selected-control border-primary shadow-2xs"
                              : "bg-background hover:bg-muted border-border/70 text-muted-foreground hover:text-foreground"
                          )}
                        >
                          {adjType === "CREDIT" ? <T source={"+${value0}"} values={{ value0: (preset) }} /> : <T source={"-${value0}"} values={{ value0: (preset) }} />}
                        </button>
                      ))}
                    </div>

                    {/* Real-Time Balance Projection Banner */}
                    <div className={cn(
                      "flex items-center justify-between p-2.5 rounded-xl border text-xs",
                      isExcessiveDebit
                        ? "bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-400"
                        : "bg-background border-border/70 text-foreground"
                    )}>
                      <span className="font-semibold text-muted-foreground">
                        <T source="Projected Available Balance" />:
                      </span>
                      <span className="font-bold font-mono">
                        {isExcessiveDebit ? (
                          <span className="flex items-center gap-1 text-rose-600 font-extrabold">
                            <AlertTriangle className="size-3.5 shrink-0" />
                            <T source="Deduction exceeds available balance." />
                          </span>
                        ) : (
                          <span>${projectedBalance.toFixed(2)} <T source="USD" /></span>
                        )}
                      </span>
                    </div>
                  </div>

                  {/* Transaction Reference / Memo */}
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-foreground uppercase tracking-wider">
                      <T source="Transaction Reference / Memo" />
                      <span className="text-destructive ms-1">*</span>
                    </label>
                    <input
                      name="reference"
                      type="text"
                      required
                      minLength={3}
                      maxLength={160}
                      value={adjReference}
                      onChange={(e) => {
                        setAdjReference(e.target.value);
                        clearFieldError("reference");
                      }}
                      placeholder={adjType === "CREDIT" ? t("e.g. WIRE-2026-NOV-001 or CASH-REC-042") : t("e.g. ADJ-CANCEL-FEE or REFUND-OFFSET")}
                      className={cn(
                        "w-full px-3 py-2.5 rounded-xl border bg-background text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 transition-colors",
                        fieldErrors["reference"]
                          ? "border-destructive ring-2 ring-destructive/30 focus-visible:ring-destructive/50"
                          : "border-border focus-visible:ring-primary/30"
                      )}
                    />
                    {fieldErrors["reference"] && (
                      <span className="block text-[11px] font-semibold text-destructive mt-1 animate-in fade-in slide-in-from-top-1 duration-150">
                        {fieldErrors["reference"]}
                      </span>
                    )}
                  </div>

                  {/* Reason / Review Note */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-bold text-foreground uppercase tracking-wider">
                        {adjType === "DEBIT" ? (
                          <span><T source="Reason for deduction (Sent to partner)" /> <span className="text-destructive">*</span></span>
                        ) : (
                          <T source="Optional note (Sent to partner)" />
                        )}
                      </label>
                    </div>
                    <textarea
                      name="reason"
                      maxLength={500}
                      rows={2}
                      required={adjType === "DEBIT"}
                      value={adjReason}
                      minLength={adjType === "DEBIT" ? 5 : undefined}
                      onChange={(e) => {
                        setAdjReason(e.target.value);
                        clearFieldError("reason");
                      }}
                      placeholder={adjType === "CREDIT" ? t("Optional note for credit (defaults to Direct top-up)") : t("State why this deduction is being requested (visible to partner)...")}
                      className={cn(
                        "w-full p-2.5 rounded-xl border bg-background text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 resize-none font-medium transition-colors",
                        fieldErrors["reason"] ? "border-destructive ring-2 ring-destructive/30" : "border-border"
                      )}
                    />
                    {fieldErrors["reason"] && (
                      <span className="block text-[11px] font-semibold text-destructive mt-1 animate-in fade-in slide-in-from-top-1 duration-150">
                        {fieldErrors["reason"]}
                      </span>
                    )}
                  </div>

                  {/* Deduction Confirmation Mode Checkbox (Only for DEBIT) */}
                  {adjType === "DEBIT" && (
                    <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-3.5 space-y-1.5 transition-colors">
                      <label className="flex items-start gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          name="directDebit"
                          checked={adjDirectDebit}
                          onChange={(e) => setAdjDirectDebit(e.target.checked)}
                          className="mt-0.5 size-4 rounded border-border text-amber-600 focus:ring-amber-500 cursor-pointer"
                        />
                        <div className="space-y-0.5 select-none">
                          <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                            <AlertTriangle className="size-4 text-amber-600 shrink-0" />
                            <T source="Direct deduction without partner confirmation" />
                          </span>
                          <p className="text-[11px] text-muted-foreground leading-relaxed">
                            <T source="When checked, funds are deducted immediately and the partner is notified with the reason. When unchecked (default), a deduction request is sent for the partner to review and approve or decline with a reason." />
                          </p>
                        </div>
                      </label>
                    </div>
                  )}

                  {/* Required Confirmation Checkbox */}
                  <div className={cn(
                    "rounded-2xl border p-3.5 space-y-1.5 transition-colors",
                    fieldErrors["proofConfirmed"]
                      ? "border-destructive bg-destructive/5 ring-1 ring-destructive/30"
                      : "border-emerald-500/30 bg-emerald-500/5"
                  )}>
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        name="proofConfirmed"
                        required
                        checked={adjProofConfirmed}
                        onChange={(e) => {
                          setAdjProofConfirmed(e.target.checked);
                          clearFieldError("proofConfirmed");
                        }}
                        className="mt-0.5 size-4 rounded border-border text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                      />
                      <div className="space-y-0.5 select-none">
                        <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                          <ShieldCheck className="size-4 text-emerald-600 shrink-0" />
                          <T source="I confirm that I verified the transaction and evidence for this balance adjustment" />
                        </span>
                        <p className="text-[11px] text-muted-foreground">
                          <T source="Confirms that payment proof, bank statement entry, or administrative authorization was reviewed." />
                        </p>
                      </div>
                    </label>
                    {fieldErrors["proofConfirmed"] && (
                      <span className="block text-[11px] font-semibold text-destructive mt-1 animate-in fade-in slide-in-from-top-1 duration-150">
                        {fieldErrors["proofConfirmed"]}
                      </span>
                    )}
                  </div>

                  {/* Optional File Upload (Slip / Receipt) */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                        <T source="Attach payment proof or bank slip (Optional)" />
                      </label>
                      {adjFile && (
                        <button
                          type="button"
                          onClick={() => { setAdjFile(null); if (adjFileInputRef.current) adjFileInputRef.current.value = ""; }}
                          className="text-[10px] text-rose-600 hover:underline cursor-pointer"
                        >
                          <T source="Remove file" />
                        </button>
                      )}
                    </div>
                    <input
                      ref={adjFileInputRef}
                      type="file"
                      accept="application/pdf,image/png,image/jpeg"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        setAdjFile(f ?? null);
                      }}
                      className="w-full text-xs file:me-3 file:rounded-lg file:border-0 file:bg-muted file:text-foreground file:px-3 file:py-1.5 file:font-bold file:cursor-pointer rounded-xl border border-border/80 bg-background/50 p-1.5"
                    />
                  </div>
                </div>
              )}

              {/* 2. Dedicated Move Finance Credit to Wallet Layout */}
              {action === "transfer" && (
                <div className="space-y-3.5">
                  {/* Educational Hero Card */}
                  <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 text-xs space-y-1">
                    <div className="flex items-center gap-1.5 font-bold text-foreground">
                      <Sparkles className="size-3.5 text-primary" />
                      <span><T source="What is Finance Credit?" /></span>
                    </div>
                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                      <T source="Finance credit is verified money owed to your company in the Finance ledger, including booking settlements, verified adjustments and returned payouts. Moving it consumes that credit and adds USD to Wallet." />
                    </p>
                  </div>

                  {/* Available Finance Credit Hero Card */}
                  {blockingDebt > 0 ? (
                    <FormAlert
                      variant="error"
                      title={<T source="Unsettled Tour Negative Balances" />}
                      message={t("You have {amount} {currency} in unsettled tour debt. Clear outstanding negative balances before moving credit.", {
                        amount: financeContext?.blockingDebt ?? "0.00",
                        currency: selectedCurrency,
                      })}
                    />
                  ) : eligibleCredit > 0 ? (
                    <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5 font-bold text-emerald-800 dark:text-emerald-300">
                          <Coins className="size-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span><T source="Available Finance Credit" /></span>
                        </div>
                        <div className="text-2xl font-bold font-mono text-foreground tabular-nums">
                          ${financeContext?.eligible} <span className="text-xs font-sans font-semibold text-muted-foreground uppercase">{selectedCurrency}</span>
                        </div>
                        <p className="text-[10px] text-muted-foreground">
                          <T source="Verified Finance credit available for transfer" />
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const amtInput = formRef.current?.elements.namedItem("amount") as HTMLInputElement | null;
                          if (amtInput && financeContext) {
                            amtInput.value = financeContext.eligible;
                            amtInput.dispatchEvent(new Event("input", { bubbles: true }));
                            setDirty(true);
                          }
                        }}
                        className="self-start sm:self-center px-3 py-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-900 dark:text-emerald-200 text-xs font-bold transition cursor-pointer shrink-0 shadow-2xs"
                      >
                        <T source="Use Maximum" />
                      </button>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-border/80 bg-muted/40 p-3.5 space-y-1 text-xs">
                      <div className="flex items-center gap-2 font-bold text-foreground">
                        <Info className="size-4 shrink-0 text-muted-foreground" />
                        <span><T source="No Finance Credit Available" /></span>
                      </div>
                      <p className="text-muted-foreground leading-relaxed text-[11px]">
                        <T source="There is no eligible Finance credit in this currency. Check verification, existing allocations, debts and unresolved reviews." />
                      </p>
                    </div>
                  )}

                  {/* Clean Form Fields */}
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block text-xs font-semibold text-foreground space-y-1">
                      <span><T source="Finance credit currency" /> <span className="text-destructive">*</span></span>
                      <Select
                        name="currency"
                        value={selectedCurrency}
                        onChange={(e) => setSelectedCurrency(e.target.value)}
                        className="w-full h-9 rounded-xl border border-border bg-background px-3 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                      >
                        {currencyOptions.map((o) => (
                          <option key={o.value} value={o.value}>
                            {t(o.label)}
                          </option>
                        ))}
                      </Select>
                      <span className="block text-[10px] font-normal text-muted-foreground">
                        <T source="Currency of the verified credit in your Finance ledger." />
                      </span>
                    </label>

                    <label className="block text-xs font-semibold text-foreground space-y-1">
                      <span><T source="Amount to move" /> <span className="text-destructive">*</span></span>
                      <div className="relative">
                        <input
                          name="amount"
                          type="number"
                          step="0.01"
                          min="0.01"
                          max={eligibleCredit > 0 ? eligibleCredit : undefined}
                          required
                          placeholder="0.00"
                          onChange={() => clearFieldError("amount")}
                          className={cn(
                            "w-full h-9 rounded-xl border bg-background ps-3 pe-14 text-xs font-mono font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 transition-colors",
                            fieldErrors["amount"]
                              ? "border-destructive ring-2 ring-destructive/30 focus-visible:ring-destructive/50"
                              : "border-border focus-visible:ring-primary/30"
                          )}
                        />
                        {fieldErrors["amount"] && (
                          <span className="block text-[11px] font-semibold text-destructive mt-1 animate-in fade-in slide-in-from-top-1 duration-150">
                            {fieldErrors["amount"]}
                          </span>
                        )}
                        <span className="absolute end-3 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">
                          {selectedCurrency}
                        </span>
                      </div>
                      <span className="block text-[10px] font-normal text-muted-foreground">
                        <T source="Amount of verified Finance credit to move into Wallet with zero internal fees." />
                      </span>
                    </label>
                  </div>

                  {/* Zero Fee Guarantee Note */}
                  <div className="rounded-xl border border-border/70 bg-muted/20 p-2.5 text-[11px] text-muted-foreground flex items-center gap-2">
                    <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span><T source="0% internal transfer fee · Funds appear immediately in your available wallet balance." /></span>
                  </div>
                </div>
              )}

              {/* 3. Dedicated Request Bank Withdrawal Layout */}
              {action === "payout" && (
                <div className="space-y-3.5">
                  {/* Funding Source Switcher */}
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-foreground block">
                      <T source="Withdrawal Source" />
                    </label>
                    <div className="grid grid-cols-2 gap-2 p-1 bg-muted/50 rounded-xl border border-border/80 text-xs">
                      <button
                        type="button"
                        onClick={() => changeFundingSource("WALLET")}
                        className={cn(
                          "flex items-center justify-center gap-2 py-1.5 px-3 rounded-lg font-bold transition cursor-pointer",
                          selectedFundingSource === "WALLET"
                            ? "bg-card text-foreground shadow-2xs border border-border"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        <Wallet className="size-3.5" />
                        <span><T source="Wallet Balance" /></span>
                      </button>
                      <button
                        type="button"
                        onClick={() => changeFundingSource("FINANCE")}
                        className={cn(
                          "flex items-center justify-center gap-2 py-1.5 px-3 rounded-lg font-bold transition cursor-pointer",
                          selectedFundingSource === "FINANCE"
                            ? "bg-card text-foreground shadow-2xs border border-border"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        <Coins className="size-3.5" />
                        <span><T source="Finance Credit" /></span>
                      </button>
                    </div>
                    <span className="block text-[11px] font-normal text-muted-foreground leading-normal">
                      {selectedFundingSource === "FINANCE" ? (
                        <T source="Withdraw eligible Finance credit directly without first moving it to Wallet." />
                      ) : (
                        <T source="Withdraw liquid Wallet funds directly to your verified bank account." />
                      )}
                    </span>
                    <input type="hidden" name="fundingSource" value={selectedFundingSource} />
                  </div>


                  {/* Available Wallet Balance Card */}
                  <div className="rounded-2xl border border-border/80 bg-muted/30 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-1.5 font-bold text-foreground">
                        <Wallet className="size-4 text-primary shrink-0" />
                        <span>
                          {selectedFundingSource === "WALLET" ? <T source="Available Wallet Balance" /> : <T source="Available Finance Credit" />}
                        </span>
                      </div>
                      <div className="text-2xl font-bold font-mono text-foreground tabular-nums">
                        {selectedFundingSource === "WALLET" ? (summary?.available ?? "0.00") : (financeContext?.eligible ?? "0.00")}{" "}
                        <span className="text-xs font-sans font-semibold text-muted-foreground uppercase">
                          {selectedFundingSource === "WALLET" ? t("USD") : fundingCurrency}
                        </span>
                      </div>
                      <p className="text-[10px] text-muted-foreground">
                        <T source="Maximum amount eligible for verified bank withdrawal" />
                      </p>
                    </div>
                    {Number(selectedFundingSource === "WALLET" ? (summary?.available ?? 0) : (financeContext?.eligible ?? 0)) > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const amtInput = formRef.current?.elements.namedItem("amount") as HTMLInputElement | null;
                          const maxVal = selectedFundingSource === "WALLET" ? summary?.available : financeContext?.eligible;
                          if (amtInput && maxVal) {
                            amtInput.value = maxVal;
                            amtInput.dispatchEvent(new Event("input", { bubbles: true }));
                            setDirty(true);
                          }
                        }}
                        className="self-start sm:self-center px-3 py-1.5 rounded-xl border border-border bg-background hover:bg-muted text-foreground text-xs font-bold transition cursor-pointer shrink-0 shadow-2xs"
                      >
                        <T source="Use Maximum" />
                      </button>
                    )}
                  </div>

                  {/* Bank Account Selection */}
                  {config.destinations.filter((d) => d.isActive && !d.safetyRevoked && d.revisions[0]?.status === "VERIFIED" && d.revisions[0]?.detailsReadable !== false).length === 0 ? (
                    <FormAlert
                      variant="warning"
                      title={<T source="Verified Bank Destination Required" />}
                      message={<T source="You don't have any verified bank accounts yet. Please add and verify a bank account under Bank Accounts first." />}
                    />
                  ) : (
                    <label className="block text-xs font-semibold text-foreground space-y-1">
                      <span><T source="Verified Bank Account Destination" /> <span className="text-destructive">*</span></span>
                      <Select
                        name="destinationRevisionId"
                        required
                        value={selectedDestinationRevisionId}
                        onChange={(e) => {
                          setSelectedDestinationRevisionId(e.target.value);
                          clearFieldError("destinationRevisionId");
                          clearFieldError("routeId");
                          setPreview(null);
                          setDirty(true);
                        }}
                        className={cn(
                          "w-full h-9 rounded-xl border bg-background px-3 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 transition-colors",
                          fieldErrors["destinationRevisionId"]
                            ? "border-destructive ring-2 ring-destructive/30 focus-visible:ring-destructive/50"
                            : "border-border focus-visible:ring-primary/30"
                        )}
                      >
                        {verifiedDestinations.map((r) => {
                          const hasCompatibleRoute = availableRoutes.some((route) => {
                            const payoutCurr = route.revisions?.[0]?.payoutCurrency ?? "USD";
                            return r.currencies?.includes(payoutCurr);
                          });
                          return (
                            <option key={r.id} value={r.id}>
                              {t(r.label)} · {r.maskedLabel} [{r.currencies?.join(", ")}]{hasCompatibleRoute ? "" : <T source={"— ({value0})"} values={{ value0: (t("No corridor available")) }} />}
                            </option>
                          );
                        })}
                      </Select>
                      {fieldErrors["destinationRevisionId"] && (
                        <span className="block text-[11px] font-semibold text-destructive mt-1 animate-in fade-in slide-in-from-top-1 duration-150">
                          {fieldErrors["destinationRevisionId"]}
                        </span>
                      )}
                      <span className="block text-[10px] font-normal text-muted-foreground">
                        <T source="Your registered corporate bank account to receive the wired payout." />
                      </span>
                    </label>
                  )}

                  {/* Amount & Route Grid */}
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block text-xs font-semibold text-foreground space-y-1">
                      <span><T source="Amount to Deduct (Including Fees)" /> <span className="text-destructive">*</span></span>
                      <div className="relative">
                        <input
                          name="amount"
                          type="number"
                          step="0.01"
                          min="0.01"
                          required
                          placeholder="0.00"
                          onChange={() => clearFieldError("amount")}
                          className={cn(
                            "w-full h-9 rounded-xl border bg-background ps-3 pe-14 text-xs font-mono font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 transition-colors",
                            fieldErrors["amount"]
                              ? "border-destructive ring-2 ring-destructive/30 focus-visible:ring-destructive/50"
                              : "border-border focus-visible:ring-primary/30"
                          )}
                        />
                        {fieldErrors["amount"] && (
                          <span className="block text-[11px] font-semibold text-destructive mt-1 animate-in fade-in slide-in-from-top-1 duration-150">
                            {fieldErrors["amount"]}
                          </span>
                        )}
                        <span className="absolute end-3 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">
                          {selectedFundingSource === "WALLET" ? t("USD") : fundingCurrency}
                        </span>
                      </div>
                      <span className="block text-[10px] font-normal text-muted-foreground">
                        <T source="Source amount including fees. Review the final bank payout in the preview." />
                      </span>
                    </label>

                    <label className="block text-xs font-semibold text-foreground space-y-1">
                      <span><T source="Payout Corridor" /> <span className="text-destructive">*</span></span>
                      {compatibleRoutes.length > 0 ? (
                        <Select
                          name="routeId"
                          required
                          value={payoutRouteId}
                          onChange={(e) => {
                            setPayoutRouteId(e.target.value);
                            setPreview(null);
                            setDirty(true);
                            clearFieldError("routeId");
                            clearFieldError("destinationRevisionId");
                          }}
                          className={cn(
                            "w-full h-9 rounded-xl border bg-background px-3 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
                            fieldErrors["routeId"] ? "border-destructive ring-2 ring-destructive/30" : "border-border"
                          )}
                        >
                          {compatibleRoutes.map((r) => {
                            const rev = r.revisions?.[0];
                            const src = rev?.sourceCurrency ?? "USD";
                            const dst = rev?.payoutCurrency ?? "USD";
                            return (
                              <option key={r.id} value={r.id}>
                                {t(r.name)} ({src} → {dst})
                              </option>
                            );
                          })}
                        </Select>
                      ) : (
                        <Select
                          name="routeId"
                          disabled
                          className="w-full h-9 rounded-xl border border-destructive/40 bg-destructive/5 px-3 text-xs font-medium text-destructive opacity-80"
                        >
                          <option value="">
                            {selectedDestRev
                              ? t("No payout corridor available for {currencies} bank accounts", { currencies: selectedDestRev.currencies?.join(", ") ?? "USD" })
                              : t("No enabled route for this funding source")}
                          </option>
                        </Select>
                      )}
                      <span className="block text-[10px] font-normal text-muted-foreground">
                        <T source="The bank clearing network, wire transfer rail, and payout currency route." />
                      </span>
                    </label>
                  </div>

                  {action === "payout" && (!isCurrencySupported || compatibleRoutes.length === 0) && selectedDestRev && (
                    <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-950 dark:text-amber-200 flex items-start gap-2.5">
                      <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        <span className="font-bold block">
                          <T source="No Compatible Payout Corridor" />
                        </span>
                        <span className="text-[11px] text-muted-foreground block leading-relaxed">
                          <T
                            source="There is currently no configured payout corridor that pays out to {bank} ({accountCurrencies}). Please choose another bank account or contact treasury operations."
                            values={{
                              bank: selectedDestRev.maskedLabel,
                              accountCurrencies: selectedDestRev.currencies?.join(", ") ?? "USD",
                            }}
                          />
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Optional Note */}
                  <label className="block text-xs font-semibold text-foreground space-y-1">
                    <span><T source="Note to Operations (Optional)" /></span>
                    <textarea
                      name="note"
                      rows={1}
                      maxLength={500}
                      placeholder={t("Optional wire reference or instructions for platform treasury...")}
                      className="w-full h-11 rounded-xl border border-border bg-background p-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 resize-none"
                    />
                    <span className="block text-[10px] font-normal text-muted-foreground">
                      <T source="Optional payout memo, invoice reference, or instructions for treasury." />
                    </span>
                  </label>
                </div>
              )}

              {/* 4. Dedicated View Protected Bank Details */}
              {action === "destination-reveal" && error && (
                <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive break-words">
                  {t(error)}
                </p>
              )}
              {action === "destination-reveal" && !revealed && busy && (
                <div className="py-8 flex flex-col items-center justify-center gap-3 text-muted-foreground">
                  <LoaderCircle className="size-6 animate-spin text-primary" />
                  <span className="text-xs font-semibold"><T source="Loading bank details…" /></span>
                </div>
              )}

              {/* Dedicated Review Offline Payment (Admin Verification Desk) */}
              {action === "top-up-decision" && preview && (
                <>
                  <input type="hidden" name="decision" value="APPROVE" />
                  <input type="hidden" name="gross" value={preview.payload["gross"] ?? grossInput} />
                  <input type="hidden" name="fee" value={preview.payload["fee"] ?? feeInput} />
                  <input type="hidden" name="unitsPerUsd" value={preview.payload["unitsPerUsd"] ?? (item?.currencyCode === "USD" ? "1.00000000" : rateInput)} />
                  <input type="hidden" name="fxSource" value={preview.payload["fxSource"] ?? (item?.currencyCode === "USD" ? "Standard USD" : fxSourceInput)} />
                  <input type="hidden" name="reason" value={preview.payload["reason"] ?? reviewNote} />
                  <input type="hidden" name="zeroFeesConfirmed" value={String(Boolean(preview.payload["zeroFeesConfirmed"] ?? zeroFeesConfirmed))} />
                  <input type="hidden" name="duplicatesVerified" value={String(Boolean(preview.payload["duplicatesVerified"] ?? duplicateChecked))} />
                  {preview.payload["separatePaymentNote"] && (
                    <input type="hidden" name="separatePaymentNote" value={String(preview.payload["separatePaymentNote"])} />
                  )}
                  {preview.payload["paymentEvidenceId"] && (
                    <input type="hidden" name="paymentEvidenceId" value={String(preview.payload["paymentEvidenceId"])} />
                  )}
                  {preview.payload["bankReceivedAmount"] && (
                    <input type="hidden" name="bankReceivedAmount" value={String(preview.payload["bankReceivedAmount"])} />
                  )}
                </>
              )}
              {action === "top-up-decision" && !preview && (
                <div className="space-y-4">
                  {/* A. Decision Mode Switcher */}
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                      <T source="Verification Decision" />
                    </label>
                    <input type="hidden" name="decision" value={decision} />
                    <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-muted/60 border border-border/70">
                      <button
                        type="button"
                        onClick={() => setDecision("APPROVE")}
                        className={cn(
                          "flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-bold transition cursor-pointer",
                          decision === "APPROVE"
                            ? "bg-emerald-600 text-white shadow-sm ring-1 ring-emerald-500/20"
                            : "text-muted-foreground hover:text-foreground hover:bg-background/60"
                        )}
                      >
                        <CheckCircle2 className="size-4 shrink-0" />
                        <span><T source="Approve & Credit Wallet" /></span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDecision("REJECT")}
                        className={cn(
                          "flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-bold transition cursor-pointer",
                          decision === "REJECT"
                            ? "bg-rose-600 text-white shadow-sm ring-1 ring-rose-500/20"
                            : "text-muted-foreground hover:text-foreground hover:bg-background/60"
                        )}
                      >
                        <X className="size-4 shrink-0" />
                        <span><T source="Decline Deposit Request" /></span>
                      </button>
                    </div>
                  </div>

                  {/* B. When Decision is REJECT */}
                  {decision === "REJECT" ? (
                    <div className="space-y-3 p-3.5 rounded-2xl border border-rose-500/30 bg-rose-500/5">
                      <div className="flex items-center gap-2 text-rose-700 dark:text-rose-400 font-bold text-xs">
                        <AlertCircle className="size-4 shrink-0" />
                        <span><T source="Decline Deposit Request" /></span>
                      </div>
                      <p className="text-[11px] text-muted-foreground leading-relaxed">
                        <T source="Declining this deposit will notify the partner agency. No funds will be credited to the partner wallet." />
                      </p>

                      <label className="block text-xs font-semibold text-foreground space-y-1.5 pt-1">
                        <div className="flex items-center justify-between">
                          <span><T source="Reason for Declining (Visible to Partner)" /> <span className="text-destructive">*</span></span>
                        </div>
                        <textarea
                          name="reason"
                          required
                          rows={3}
                          maxLength={500}
                          defaultValue={reviewNote}
                          onChange={(e) => {
                            setReviewNote(e.target.value);
                            clearFieldError("reason");
                          }}
                          placeholder={t("e.g. Wire transfer not received in corporate bank statement, or illegible receipt document...")}
                          className={cn(
                            "w-full rounded-xl border bg-background p-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 resize-none font-medium transition-colors",
                            fieldErrors["reason"]
                              ? "border-destructive ring-2 ring-destructive/20 focus-visible:ring-destructive"
                              : "border-border focus-visible:ring-primary/30"
                          )}
                        />
                        {fieldErrors["reason"] && (
                          <span className="block text-[11px] font-bold text-destructive pt-1 animate-in fade-in slide-in-from-top-1">
                            {fieldErrors["reason"]}
                          </span>
                        )}
                      </label>
                    </div>
                  ) : (
                    /* C. When Decision is APPROVE */
                    <div className="space-y-3.5">
                      {/* Row 1: Gross Amount & Intermediary Fees */}
                      <div className="grid gap-3 sm:grid-cols-2">
                        {/* Verified Gross Amount */}
                        <div className="space-y-1">
                          <label htmlFor="wallet-verified-gross" className="text-xs font-semibold text-foreground flex items-center justify-between">
                            <span><T source="Bank Amount Received" /> <span className="text-destructive">*</span></span>
                            <span className="font-mono text-[10px] text-muted-foreground uppercase">{item?.currencyCode}</span>
                          </label>
                          <div className="relative">
                            <input
                              id="wallet-verified-gross"
                              name="gross"
                              type="number"
                              step="0.01"
                              min="0.01"
                              required
                              value={grossInput}
                              onChange={(e) => {
                                setGrossInput(e.target.value);
                                clearFieldError("gross");
                              }}
                              className={cn(
                                "w-full h-10 rounded-xl border bg-background ps-3 pe-12 text-xs font-bold tabular-nums focus-visible:outline-none focus-visible:ring-2 transition-colors",
                                fieldErrors["gross"]
                                  ? "border-destructive ring-2 ring-destructive/30 focus-visible:ring-destructive/50"
                                  : "border-border focus-visible:ring-primary/30"
                              )}
                            />
                            <span className="absolute end-3 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">
                              {item?.currencyCode}
                            </span>
                          </div>
                          {fieldErrors["gross"] ? (
                            <span className="block text-[11px] font-semibold text-destructive mt-1 animate-in fade-in slide-in-from-top-1">
                              {fieldErrors["gross"]}
                            </span>
                          ) : (
                            <p className="text-[10px] text-muted-foreground">
                              <T source="Actual amount confirmed on corporate bank statement." />
                            </p>
                          )}
                        </div>

                        {/* Incoming Bank Fees */}
                        <div className="space-y-1">
                          <label htmlFor="wallet-incoming-fee" className="text-xs font-semibold text-foreground flex items-center justify-between">
                            <span><T source="Incoming Bank Fee" /></span>
                            <span className="font-mono text-[10px] text-muted-foreground uppercase">{item?.currencyCode}</span>
                          </label>
                          <div className="relative">
                            <input
                              id="wallet-incoming-fee"
                              name="fee"
                              type="number"
                              step="0.01"
                              min="0"
                              value={feeInput}
                              onChange={(e) => {
                                setFeeInput(e.target.value);
                                setZeroFeesConfirmed(false);
                                clearFieldError("fee");
                                clearFieldError("zeroFeesConfirmed");
                              }}
                              className={cn(
                                "w-full h-10 rounded-xl border bg-background ps-3 pe-12 text-xs font-bold tabular-nums focus-visible:outline-none focus-visible:ring-2 transition-colors",
                                fieldErrors["fee"]
                                  ? "border-destructive ring-2 ring-destructive/30 focus-visible:ring-destructive/50"
                                  : "border-border focus-visible:ring-primary/30"
                              )}
                            />
                            <span className="absolute end-3 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">
                              {item?.currencyCode}
                            </span>
                          </div>
                          {fieldErrors["fee"] ? (
                            <span className="block text-[11px] font-semibold text-destructive mt-1 animate-in fade-in slide-in-from-top-1">
                              {fieldErrors["fee"]}
                            </span>
                          ) : (
                            <p className="text-[10px] text-muted-foreground">
                              <T source="Bank charges deducted before receipt (0 if full amount received)." />
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Zero Fee Confirmation Pill */}
                      {Number(feeInput) === 0 && (
                        <div className="space-y-1">
                          <label
                            ref={zeroFeesContainerRef}
                            className={cn(
                              "flex items-center gap-2.5 p-2.5 rounded-xl border cursor-pointer text-xs transition duration-200",
                              fieldErrors["zeroFeesConfirmed"]
                                ? "border-destructive bg-destructive/10 ring-2 ring-destructive/30 shadow-xs"
                                : zeroFeesConfirmed
                                ? "border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/15"
                                : "border-amber-500/40 bg-amber-500/5 hover:bg-amber-500/10"
                            )}
                          >
                            <input
                              ref={zeroFeesCheckboxRef}
                              type="checkbox"
                              name="zeroFeesConfirmed"
                              checked={zeroFeesConfirmed}
                              onChange={(e) => {
                                setZeroFeesConfirmed(e.target.checked);
                                clearFieldError("zeroFeesConfirmed");
                              }}
                              className={cn(
                                "size-4 rounded focus:ring-2",
                                fieldErrors["zeroFeesConfirmed"]
                                  ? "border-destructive text-destructive focus:ring-destructive/50"
                                  : "border-amber-500/40 text-emerald-600 focus:ring-emerald-500"
                              )}
                            />
                            <div className="flex-1">
                              <p className={cn(
                                "font-bold flex items-center gap-1.5",
                                fieldErrors["zeroFeesConfirmed"] ? "text-destructive" : "text-foreground"
                              )}>
                                <CheckCircle2 className={cn("size-3.5", zeroFeesConfirmed ? "text-emerald-600" : "text-muted-foreground")} />
                                <T source="Confirmed: Zero bank fees deducted" />
                              </p>
                              <p className="text-[10px] text-muted-foreground">
                                <T source="100% of received gross funds will be credited to partner." />
                              </p>
                            </div>
                          </label>
                          {fieldErrors["zeroFeesConfirmed"] && (
                            <span className="block text-[11px] font-bold text-destructive ps-1 animate-in fade-in slide-in-from-top-1">
                              {fieldErrors["zeroFeesConfirmed"]}
                            </span>
                          )}
                        </div>
                      )}

                      {/* Currency & Exchange Rate Section */}
                      {item?.currencyCode === "USD" ? (
                        /* Fixed 1:1 USD - No foreign exchange needed */
                        <div className="flex items-center justify-between p-3 rounded-xl border border-border/80 bg-muted/20 text-xs">
                          <div className="flex items-center gap-2.5">
                            <div className="grid size-7 place-items-center rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-bold font-mono text-xs">
                              $
                            </div>
                            <div>
                              <p className="font-bold text-foreground">
                                <T source="Standard USD Deposit" />
                              </p>
                              <p className="text-[10px] text-muted-foreground">
                                <T source="1:1 Fixed parity. No foreign exchange or conversion fees applied." />
                              </p>
                            </div>
                          </div>
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 font-mono font-bold text-[11px]">
                            <T source="1 USD = 1.00 USD" />
                          </span>
                          <input type="hidden" name="unitsPerUsd" value="1.00000000" />
                          <input type="hidden" name="fxSource" value="Standard USD" />
                        </div>
                      ) : (
                        /* Foreign Currency Conversion */
                        <div className="space-y-3 p-3.5 rounded-2xl border border-border/80 bg-muted/20">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <ArrowRightLeft className="size-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                              <span className="text-xs font-bold text-foreground">
                                <T source="Foreign Currency Conversion" />
                              </span>
                              <code className="text-[10px] font-mono font-semibold text-muted-foreground">
                                ({item?.currencyCode} → USD)
                              </code>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={refreshingRate}
                                onClick={() => void fetchReviewContext(true)}
                                className="flex items-center gap-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 hover:bg-emerald-500/15 cursor-pointer bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/25 transition-all active:scale-95 disabled:opacity-50"
                                title={t("Force refresh live FX rate from market")}
                              >
                                <RefreshCw className={cn("size-2.5", refreshingRate && "animate-spin")} />
                                <span>{refreshingRate ? t("Fetching...") : t("Live Refresh")}</span>
                              </button>
                              {isFxOverridden ? (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/30">
                                  <T source="Custom Override Active" />
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30">
                                  <T source="Live System Rate" />
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Dual Rate Indicator & Reset Action */}
                          <div className="flex items-center justify-between text-[11px] p-2 rounded-xl bg-background border border-border/60">
                            <div className="flex items-center gap-1.5 font-mono">
                              <code className="font-semibold text-foreground">
                                1 USD = {rateInput || "0"} {item?.currencyCode}
                              </code>
                              <span className="text-muted-foreground">·</span>
                              <code className="text-muted-foreground">
                                (1 {item?.currencyCode} ≈ ${fxToUsdRate} USD)
                              </code>
                            </div>
                            {isFxOverridden && reviewContext?.unitsPerUsd && (
                              <button
                                type="button"
                                onClick={() => {
                                  setRateInput(reviewContext.unitsPerUsd);
                                  setFxSourceInput("");
                                }}
                                className="flex items-center gap-1 text-[10px] font-bold text-primary hover:underline cursor-pointer"
                              >
                                <RotateCcw className="size-3" />
                                <span><T source="Reset to System Rate" /></span>
                              </button>
                            )}
                          </div>

                          <div className="grid gap-3 sm:grid-cols-2">
                            <label className="space-y-1 text-xs">
                              <span className="text-foreground font-semibold flex items-center justify-between">
                                <span><T source="Exchange rate" /> ({item?.currencyCode} <T source="per 1 USD" />)</span>
                                <span className="text-destructive">*</span>
                              </span>
                              <input
                                name="unitsPerUsd"
                                type="number"
                                step="0.00000001"
                                min="0.00000001"
                                required
                                value={rateInput}
                                onChange={(e) => setRateInput(e.target.value)}
                                className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-mono font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                              />
                              <span className="block text-[10px] text-muted-foreground leading-normal">
                                <T source="Pre-filled with live rate. Edit directly if market rate or bank slip changed." />
                              </span>
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="text-foreground font-semibold flex items-center justify-between">
                                <span><T source="Rate Source / Override Note" /></span>
                                {isFxOverridden ? (
                                  <span className="text-amber-600 dark:text-amber-400 font-bold text-[10px]">
                                    * <T source="Required" />
                                  </span>
                                ) : (
                                  <span className="text-muted-foreground font-normal text-[10px]">
                                    (<T source="Optional" />)
                                  </span>
                                )}
                              </span>
                              <input
                                name="fxSource"
                                type="text"
                                required={isFxOverridden}
                                value={fxSourceInput}
                                onChange={(e) => setFxSourceInput(e.target.value)}
                                placeholder={isFxOverridden ? t("e.g. Bank slip executed rate or Central Bank fixing") : t("Official Commercial Rate")}
                                className={cn(
                                  "w-full h-10 rounded-xl border bg-background px-3 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 transition",
                                  isFxOverridden ? "border-amber-500/50 ring-1 ring-amber-500/20" : "border-border"
                                )}
                              />
                              <span className="block text-[10px] text-muted-foreground leading-normal">
                                <T source="Source documentation for financial audit (e.g. bank slip rate)." />
                              </span>
                            </label>
                          </div>
                        </div>
                      )}

                      {/* Duplicate Transfer Alert & Checkbox (Only if duplicates detected!) */}
                      {reviewContext && reviewContext.duplicates.length > 0 ? (
                        <div
                          ref={duplicatesContainerRef}
                          className={cn(
                            "p-3.5 rounded-xl border space-y-2.5 text-xs transition duration-200",
                            fieldErrors["duplicatesVerified"]
                              ? "border-destructive bg-destructive/10 ring-2 ring-destructive/30 shadow-xs"
                              : "border-amber-500/30 bg-amber-500/10"
                          )}
                        >
                          <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400 font-bold">
                            <AlertTriangle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                            <span><T source="Possible Duplicate Transfer Warning" /></span>
                          </div>
                          <p className="text-muted-foreground text-[11px] leading-relaxed">
                            <T source="A matching payment reference or receipt exists. Verify that this is a separate bank payment." />
                          </p>

                          {/* Existing Matching Operations for Admin Review */}
                          <div className="space-y-1.5 pt-0.5">
                            <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                              <T source="Matching Historical Transactions" /> ({reviewContext.duplicates.length})
                            </div>
                            <div className="divide-y divide-border/60 rounded-xl border border-border/70 bg-background/90 dark:bg-background/60 overflow-hidden shadow-2xs">
                              {reviewContext.duplicates.map((dup, idx) => (
                                <div
                                  key={dup.id || idx}
                                  className="p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]"
                                >
                                  <div className="space-y-0.5 min-w-0">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span className="font-mono font-bold text-foreground">
                                        {dup.reference ? <T source={"#{value0}"} values={{ value0: (dup.reference) }} /> : t("Matching Receipt Image")}
                                      </span>
                                      {dup.status && (
                                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-muted text-muted-foreground uppercase">
                                          {dup.status.replace(/_/g, " ")}
                                        </span>
                                      )}
                                    </div>
                                    {dup.partnerName && (
                                      <p className="text-muted-foreground truncate font-medium text-[10px]">
                                        {dup.partnerName}
                                      </p>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-3 shrink-0 self-start sm:self-center font-mono">
                                    {dup.amount && (
                                      <span className="font-bold text-foreground">
                                        {Number(dup.amount).toFixed(2)} {dup.currencyCode || t("USD")}
                                      </span>
                                    )}
                                    {dup.createdAt && (
                                      <span className="text-[10px] text-muted-foreground font-sans">
                                        {new Date(dup.createdAt).toLocaleDateString(undefined, {
                                          month: "short",
                                          day: "numeric",
                                          year: "numeric",
                                        })}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>

                          <label className="flex items-center gap-2 pt-1 font-semibold text-foreground cursor-pointer">
                            <input
                              ref={duplicatesCheckboxRef}
                              type="checkbox"
                              name="duplicatesVerified"
                              checked={duplicateChecked}
                              onChange={(e) => {
                                setDuplicateChecked(e.target.checked);
                                clearFieldError("duplicatesVerified");
                              }}
                              className="size-4 rounded border-amber-500/40 text-amber-600 focus:ring-amber-500"
                            />
                            <span><T source="I verified this is a distinct, genuine bank transfer." /></span>
                          </label>
                          {fieldErrors["duplicatesVerified"] && (
                            <span className="block text-[11px] font-bold text-destructive pt-1 animate-in fade-in slide-in-from-top-1">
                              {fieldErrors["duplicatesVerified"]}
                            </span>
                          )}
                        </div>
                      ) : (
                        <input type="hidden" name="duplicatesVerified" value="true" />
                      )}

                      {/* Live Net Credit Calculation Box */}
                      <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3.5 space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-muted-foreground font-medium">
                            <T source="Net Wallet Credit (USD)" />
                          </span>
                          <span className="font-mono text-base font-extrabold text-emerald-700 dark:text-emerald-400">
                            ${(Math.max(0, (Number(grossInput) || 0) - (Number(feeInput) || 0)) / (Number(rateInput) || 1)).toFixed(2)}{" "}<T source="USD" />
                          </span>
                        </div>
                        {item?.currencyCode !== "USD" && (
                          <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-1 border-t border-emerald-500/10 font-mono">
                            <code>
                              ({grossInput || 0} - {feeInput || 0}) {item?.currencyCode} ÷ {rateInput || 1}
                            </code>
                            <code className="font-bold text-foreground">
                              = ${(Math.max(0, (Number(grossInput) || 0) - (Number(feeInput) || 0)) / (Number(rateInput) || 1)).toFixed(2)} USD
                            </code>
                          </div>
                        )}
                        <p className="text-[10px] text-muted-foreground">
                          <T source="Calculated: (Gross - Bank Fees) ÷ Exchange Rate. Credited upon confirmation." />
                        </p>
                      </div>

                      {/* Reason / Audit Note */}
                      <label className="block text-xs font-semibold text-foreground space-y-1 pt-1">
                        <div className="flex items-center justify-between">
                          <span><T source="Reason or review note" /> <span className="text-destructive">*</span></span>
                        </div>
                        <textarea
                          name="reason"
                          required
                          rows={2}
                          maxLength={500}
                          defaultValue={reviewNote}
                          onChange={(e) => setReviewNote(e.target.value)}
                          placeholder={t("e.g. Verified in corporate bank account")}
                          className="w-full rounded-xl border border-border bg-background p-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 resize-none font-medium"
                        />
                        <span className="block text-[10px] text-muted-foreground">
                          <T source="State the operational or compliance reason. Recorded permanently in the audit trail." />
                        </span>
                      </label>
                    </div>
                  )}
                </div>
              )}

{!revealed && (action === "payout-transition" || action === "payout-paid") && (livePayoutItem || item) && (() => {
  const payoutData = livePayoutItem ?? item!;
  const isPending = (payoutData.status ?? "PENDING_REVIEW") === "PENDING_REVIEW";
  return (
    <div className="space-y-4">
      {/* Status & Reference Header Card */}
      <div className="rounded-2xl border border-border/80 bg-gradient-to-br from-card to-muted/20 p-4 space-y-3 shadow-2xs">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
            <Landmark className="size-3.5 text-primary" />
            <T source="Withdrawal Request" />
          </span>
          <span className={cn(
            "inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border",
            isPending
              ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
              : payoutData.status === "RECONCILIATION_REQUIRED"
              ? "border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-200"
              : "border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300"
          )}>
            {isPending ? <Clock className="size-3" /> : <ArrowRightLeft className="size-3" />}
            <span>{isPending ? t("Pending Review") : payoutData.status === "RECONCILIATION_REQUIRED" ? t("Needs bank reconciliation") : t("Processing")}</span>
          </span>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 pt-1 border-t border-border/60">
          <div>
            <p className="text-2xl font-extrabold font-mono text-foreground tabular-nums">
              {currency(payoutData.payoutAmount ?? payoutData.sourceAmount ?? "0", payoutData.payoutCurrency ?? payoutData.sourceCurrency ?? "USD")}
            </p>
            {payoutData.destinationRevision?.maskedLabel && (
              <p className="text-xs text-muted-foreground font-medium mt-0.5 flex items-center gap-1.5">
                <Building2 className="size-3 shrink-0 text-muted-foreground" />
                <span>{payoutData.destinationRevision.maskedLabel}</span>
              </p>
            )}
          </div>
          {payoutData.reference && (
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-xs bg-muted/80 px-2.5 py-1 rounded-lg border border-border/60 text-muted-foreground">
                <T source="Ref:" /> {payoutData.reference}
              </span>
              <button
                type="button"
                onClick={() => copyToClipboard(payoutData.reference!, "ref")}
                className="p-1 rounded-md text-muted-foreground hover:text-foreground transition cursor-pointer"
                title={t("Copy reference")}
              >
                <Copy className="size-3.5" />
              </button>
              {copiedBankField === "ref" && <span className="text-[10px] text-emerald-600 font-bold"><T source="Copied" /></span>}
            </div>
          )}
        </div>
      </div>

      {isPending ? (
        /* VIEW 1: Pending Review -> Accept or Reject */
        <div className="space-y-4">
          {/* Decision Switcher */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
              <T source="Verification Decision" />
            </label>
            <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-muted/60 border border-border/70">
              <button
                type="button"
                onClick={() => setPayoutDecision("ACCEPT")}
                className={cn(
                  "flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-bold transition cursor-pointer",
                  payoutDecision === "ACCEPT"
                    ? "bg-emerald-600 text-white shadow-sm ring-1 ring-emerald-500/20"
                    : "text-muted-foreground hover:text-foreground hover:bg-background/60"
                )}
              >
                <CheckCircle2 className="size-4 shrink-0" />
                <span><T source="Accept & Start Bank Transfer" /></span>
              </button>
              <button
                type="button"
                onClick={() => setPayoutDecision("REJECT")}
                className={cn(
                  "flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-bold transition cursor-pointer",
                  payoutDecision === "REJECT"
                    ? "bg-rose-600 text-white shadow-sm ring-1 ring-rose-500/20"
                    : "text-muted-foreground hover:text-foreground hover:bg-background/60"
                )}
              >
                <X className="size-4 shrink-0" />
                <span><T source="Decline Request" /></span>
              </button>
            </div>
          </div>

          {payoutDecision === null ? (
            <div className="space-y-2 p-4 rounded-2xl border border-dashed border-border/80 bg-muted/20 text-center">
              <p className="text-xs text-muted-foreground leading-relaxed">
                <T source="Please select whether to accept and begin processing this withdrawal, or reject it and release the reserved funds." />
              </p>
            </div>
          ) : payoutDecision === "REJECT" ? (
            <div className="space-y-3 p-3.5 rounded-2xl border border-rose-500/30 bg-rose-500/5">
              <div className="flex items-center gap-2 text-rose-700 dark:text-rose-400 font-bold text-xs">
                <AlertCircle className="size-4 shrink-0" />
                <span><T source="Decline Withdrawal Request" /></span>
              </div>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                <T source="Declining will immediately release the reserved funds back to the partner's spendable wallet balance. An audit reason is required." />
              </p>
              <label className="block text-xs font-semibold text-foreground space-y-1.5">
                <span><T source="Decline Reason (Mandatory)" /> <span className="text-destructive">*</span></span>
                <textarea
                  required
                  name="reason"
                  rows={2}
                  value={payoutAuditReason}
                  onChange={(e) => setPayoutAuditReason(e.target.value)}
                  placeholder={t("State why this withdrawal is being rejected...")}
                  className="w-full rounded-xl border border-rose-300 dark:border-rose-900 bg-background p-2.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/30"
                />
              </label>
            </div>
          ) : (
            <div className="space-y-3 p-3.5 rounded-2xl border border-emerald-500/30 bg-emerald-500/5">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-bold text-xs">
                <CheckCircle2 className="size-4 shrink-0" />
                <span><T source="Ready to Accept Withdrawal" /></span>
              </div>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                <T source="Accepting will move this withdrawal to Processing and prepare bank transfer details. Reserved funds remain safely locked." />
              </p>
              {payoutData.destinationRevision?.status && payoutData.destinationRevision.status !== "VERIFIED" && (
                <div className="p-3 rounded-xl border border-destructive/30 bg-destructive/10 text-destructive text-xs space-y-1">
                  <div className="flex items-center gap-1.5 font-bold">
                    <AlertCircle className="size-4 shrink-0" />
                    <span><T source="Destination Not Verified" /></span>
                  </div>
                  <p className="text-[11px] leading-relaxed">
                    <T source="This partner bank destination has status '{status}'. Offline payouts can only be processed to verified accounts. Please reject this withdrawal or request the partner verify their destination first." values={{ status: String(payoutData.destinationRevision.status) }} />
                  </p>
                </div>
              )}
              <label className="block text-xs font-semibold text-foreground space-y-1.5">
                <span><T source="Audit Note (Optional)" /></span>
                <input
                  type="text"
                  name="reason"
                  value={payoutAuditReason}
                  onChange={(e) => setPayoutAuditReason(e.target.value)}
                  placeholder={t("Optional acceptance memo for audit log...")}
                  className="w-full h-9 rounded-xl border border-border bg-background px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                />
              </label>
            </div>
          )}
        </div>
      ) : (
        /* VIEW 2: Processing -> Bank Details & Mark as Paid */
        <div className="space-y-4">
          {/* Wire Transfer Details Card */}
          <div className="rounded-2xl border border-blue-500/30 bg-blue-500/5 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-blue-900 dark:text-blue-200 flex items-center gap-1.5">
                <Building2 className="size-3.5 text-blue-600 dark:text-blue-400" />
                <T source="Bank Wire Transfer Instructions" />
              </span>
              <span className="text-[10px] text-muted-foreground font-mono">
                <T source="Source:" /> {payoutData.fundingSource === "FINANCE" ? t("Finance Credit") : t("Wallet Balance")}
              </span>
            </div>

            <div className="p-3 rounded-xl bg-background border border-blue-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-[10px] uppercase font-bold text-muted-foreground"><T source="Amount to Wire" /></p>
                <div className="flex items-center gap-2">
                  <p className="text-xl font-black font-mono text-foreground">
                    {currency(payoutData.payoutAmount ?? payoutData.sourceAmount ?? "0", payoutData.payoutCurrency ?? payoutData.sourceCurrency ?? "USD")}
                  </p>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(String(payoutData.payoutAmount ?? payoutData.sourceAmount ?? "0"), "amt")}
                    className="p-1 rounded-md text-muted-foreground hover:text-foreground transition cursor-pointer"
                    title={t("Copy amount")}
                  >
                    <Copy className="size-3.5" />
                  </button>
                  {copiedBankField === "amt" && <span className="text-[10px] text-emerald-600 font-bold"><T source="Copied" /></span>}
                </div>
              </div>
              <div className="text-right sm:border-s sm:border-border/60 sm:ps-4">
                <p className="text-[10px] uppercase font-bold text-muted-foreground"><T source="Beneficiary Bank Account" /></p>
                <p className="text-xs font-bold font-mono text-foreground">
                  {payoutData.destinationRevision?.maskedLabel || t("Partner Bank Account")}
                </p>
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              <T source="Execute this bank transfer via your corporate banking portal. Once sent, record the transaction reference and upload payment receipt below." />
            </p>
          </div>

          {/* Mark as Paid Form Fields */}
          <div className="grid gap-3 sm:grid-cols-2 pt-1">
            <label className="sm:col-span-2 block text-xs font-semibold text-foreground space-y-1.5">
              <span><T source="Bank Wire Reference / Transaction ID" /> <span className="text-destructive">*</span></span>
              <input
                type="text"
                required
                name="externalReference"
                value={paidBankRef}
                onChange={(e) => setPaidBankRef(e.target.value)}
                placeholder={t("e.g. NBE-WIRE-99281244 or bank confirmation reference")}
                className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-mono font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
              />
            </label>

            {/* Calculation & Deduction Block */}
            <div className="sm:col-span-2 p-3.5 rounded-2xl border border-border/80 bg-muted/20 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Coins className="size-3.5 text-primary" />
                  <T source="Wire Payment & Bank Fee Deductions" />
                </span>
                <span className="text-xs font-mono font-bold text-foreground">
                  <T source="Requested:" /> {currency(payoutData.payoutAmount ?? "0", payoutData.payoutCurrency ?? "USD")}
                </span>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-xs font-semibold text-foreground space-y-1.5">
                  <span className="flex items-center justify-between">
                    <span><T source="Wire Transfer Fee Deducted by Bank" /></span>
                    <span className="text-[10px] text-muted-foreground font-mono">({paidCurrency})</span>
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    name="paidBankFee"
                    value={paidBankFee}
                    onChange={(e) => handleFeeChange(e.target.value)}
                    placeholder="0.00"
                    className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-mono font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                  />
                  <span className="text-[10px] text-muted-foreground block">
                    <T source="Typing a fee automatically minuses from the requested amount." />
                  </span>
                </label>

                <label className="block text-xs font-semibold text-foreground space-y-1.5">
                  <span className="flex items-center justify-between">
                    <span><T source="Net Amount Sent from Bank" /> <span className="text-destructive">*</span></span>
                    <span className="text-[10px] text-muted-foreground font-mono">({paidCurrency})</span>
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    required
                    name="paidAmount"
                    value={paidAmount}
                    onChange={(e) => handlePaidAmountChange(e.target.value)}
                    className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-mono font-bold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                  />
                  <span className="text-[10px] text-muted-foreground block">
                    <T source="Net funds sent to partner bank account." />
                  </span>
                </label>
              </div>

              {Number(paidBankFee) > 0 && (
                <div className="space-y-2 pt-2 border-t border-border/60">
                  <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-900 dark:text-amber-200 text-xs">
                    <div className="flex items-center gap-1.5 font-bold">
                      <Sparkles className="size-3.5 text-amber-600 shrink-0" />
                      <span>
                        <T source="Net Calculation: {gross} − {fee} bank fee = {net} paid" values={{
                          gross: currency(payoutData.payoutAmount ?? "0", paidCurrency),
                          fee: currency(paidBankFee, paidCurrency),
                          net: currency(paidAmount, paidCurrency),
                        }} />
                      </span>
                    </div>
                    <span className="text-[10px] font-semibold opacity-80">
                      <T source="Partner will be notified of this fee" />
                    </span>
                  </div>

                  <label className="block text-xs font-semibold text-foreground space-y-1">
                    <span><T source="Fee Deduction Memo (Sent to Partner)" /></span>
                    <input
                      type="text"
                      name="paidFeeReason"
                      value={paidFeeReason}
                      onChange={(e) => setPaidFeeReason(e.target.value)}
                      placeholder={t("e.g. Intermediary SWIFT wire transfer fee deducted by bank")}
                      className="w-full h-8.5 rounded-lg border border-border bg-background px-2.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                    />
                  </label>
                </div>
              )}
            </div>

            <label className="block text-xs font-semibold text-foreground space-y-1.5">
              <span><T source="Actual Bank Payment Time" /> <span className="text-destructive">*</span></span>
              <DateInput
                type="datetime-local"
                required
                name="occurredAt"
                value={paidOccurredAt}
                onChange={(e) => setPaidOccurredAt(e.target.value)}
                className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
              />
            </label>

            <label className="block text-xs font-semibold text-foreground space-y-1.5">
              <span><T source="Bank Payment Receipt / Evidence" /> <span className="text-destructive">*</span></span>
              <input
                type="file"
                required={!paidFile}
                name="file"
                accept="application/pdf,image/jpeg,image/png"
                onChange={(e) => setPaidFile(e.target.files?.[0] ?? null)}
                className="w-full h-10 rounded-xl border border-border bg-background px-2 py-1.5 text-xs font-medium file:me-2 file:py-1 file:px-2.5 file:rounded-lg file:border-0 file:text-[11px] file:font-semibold file:bg-primary/10 file:text-primary hover:file:bg-primary/20 cursor-pointer"
              />
            </label>

            <label className="sm:col-span-2 block text-xs font-semibold text-foreground space-y-1.5">
              <span><T source="Payment Audit Reason / Memo" /></span>
              <input
                type="text"
                name="reason"
                value={paidReason}
                onChange={(e) => setPaidReason(e.target.value)}
                placeholder={t("State payment notes for audit trail...")}
                className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
              />
            </label>

            {/* Variance Warnings if Amount Differs beyond the declared bank fee */}
            {paidAmount && Number(paidAmount) !== Number(payoutData.payoutAmount ?? 0) && Math.abs(Number(paidAmount) + Number(paidBankFee) - Number(payoutData.payoutAmount ?? 0)) >= 0.01 && (
              <div className="sm:col-span-2 p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 space-y-2 text-xs text-amber-900 dark:text-amber-200">
                <p className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="size-4 shrink-0 text-amber-600" />
                  <T source="Amount Variance Detected" />
                </p>
                <label className="flex items-start gap-2 cursor-pointer font-medium text-[11px]">
                  <input
                    type="checkbox"
                    name="varianceConfirmed"
                    checked={payoutVarianceConfirmed}
                    onChange={(e) => setPayoutVarianceConfirmed(e.target.checked)}
                    className="mt-0.5 size-4 rounded border-border accent-primary"
                  />
                  <span><T source="I verified and explained any difference from the agreed payout quote." /></span>
                </label>

                {Number(paidAmount) > Number(payoutData.payoutAmount ?? 0) && (
                  <label className="flex items-start gap-2 cursor-pointer font-medium text-[11px]">
                    <input
                      type="checkbox"
                      name="overpaymentApproved"
                      checked={payoutOverpaymentApproved}
                      onChange={(e) => setPayoutOverpaymentApproved(e.target.checked)}
                      className="mt-0.5 size-4 rounded border-border accent-primary"
                    />
                    <span><T source="As Platform Owner, I authorize this bank payout overpayment reconciliation." /></span>
                  </label>
                )}
              </div>
            )}
          </div>

          {/* Exceptional Outcomes Drawer */}
          <div className="pt-2 border-t border-border/60">
            <button
              type="button"
              onClick={() => setShowPayoutExceptions(!showPayoutExceptions)}
              className="flex items-center justify-between w-full text-xs font-bold text-muted-foreground hover:text-foreground transition cursor-pointer py-1"
            >
              <span><T source="Treasury Exceptions & Issues (Unknown Bank Status / Failed Wire)" /></span>
              <ChevronDown className={cn("size-4 transition-transform", showPayoutExceptions && "rotate-180")} />
            </button>

            {showPayoutExceptions && (
              <div className="mt-3 p-3.5 rounded-2xl border border-border bg-muted/30 space-y-3">
                <div className="space-y-1">
                  <p className="text-xs font-bold text-foreground"><T source="Bank Outcome Unknown" /></p>
                  <p className="text-[11px] text-muted-foreground">
                    <T source="If the bank wire status is uncertain or pending investigation, flag as unknown. Reserved funds remain strictly held." />
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handlePayoutException("UNKNOWN")}
                    className="mt-1 px-3 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-800 dark:text-amber-200 text-xs font-bold transition cursor-pointer"
                  >
                    <T source="Flag Bank Outcome as Unknown (Keep Reserved)" />
                  </button>
                </div>

                <div className="space-y-1 pt-2 border-t border-border/60">
                  <p className="text-xs font-bold text-rose-700 dark:text-rose-400"><T source="Verified Bank Wire Failure" /></p>
                  <p className="text-[11px] text-muted-foreground">
                    <T source="Only if confirmed with the bank that no wire or debit occurred. Releases held funds back to the partner." />
                  </p>
                  <label className="flex items-start gap-2 cursor-pointer font-medium text-xs">
                    <input
                      type="checkbox"
                      checked={payoutVerifiedNoPayment}
                      onChange={(e) => setPayoutVerifiedNoPayment(e.target.checked)}
                      className="mt-0.5 size-4 rounded border-border accent-primary"
                    />
                    <span><T source="I verified with the bank that no payment was made." /></span>
                  </label>
                  <button
                    type="button"
                    disabled={busy || !payoutVerifiedNoPayment}
                    onClick={() => handlePayoutException("FAIL")}
                    className="mt-1 px-3 py-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 text-xs font-bold transition cursor-pointer disabled:opacity-50"
                  >
                    <T source="Confirm Failed Wire & Release Funds" />
                  </button>
                </div>

                {config.admins && config.admins.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-border/60">
                    <p className="text-xs font-bold text-foreground"><T source="Hand Over Payment Ownership" /></p>
                    <div className="flex gap-2">
                      <select
                        value={payoutHandoffOwnerId}
                        onChange={(e) => setPayoutHandoffOwnerId(e.target.value)}
                        className="h-8 rounded-lg border border-border bg-background px-2 text-xs font-medium focus-visible:outline-none"
                      >
                        <option value="">{t("Select new owner")}</option>
                        {config.admins.map((a) => (
                          <option key={a.id} value={a.id}>{a.name} · {a.email}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={busy || !payoutHandoffOwnerId}
                        onClick={() => handlePayoutException("HANDOFF")}
                        className="px-3 py-1 rounded-lg border border-border bg-muted hover:bg-muted/80 text-xs font-bold transition cursor-pointer disabled:opacity-50"
                      >
                        <T source="Transfer Ownership" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
})()}

{!revealed && action !== "top-up" && action !== "admin-adjustment" && action !== "transfer" && action !== "payout" && action !== "destination-reveal" && action !== "top-up-decision" && action !== "payout-transition" && action !== "payout-paid" && (
                <div className="grid gap-3.5 sm:grid-cols-2">

                  {action === "destination-review" && item && (
                    <div className="sm:col-span-2 rounded-2xl border border-border/80 bg-gradient-to-br from-card to-muted/20 p-4 space-y-1.5 shadow-2xs">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                        <Landmark className="size-3.5 text-primary" />
                        <T source="Bank Destination Under Review" />
                      </span>
                      <p className="text-sm font-bold text-foreground">
                        {item.label || item.destinationRevision?.maskedLabel || t("Partner Bank Destination")}
                      </p>
                      {item.destinationRevision?.maskedLabel && item.destinationRevision.maskedLabel !== item.label && (
                        <p className="text-xs font-mono text-muted-foreground">
                          {item.destinationRevision.maskedLabel}
                        </p>
                      )}
                    </div>
                  )}

                  {action === "suspend" && (
                    <div className="sm:col-span-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 flex items-start gap-3 text-xs text-amber-900 dark:text-amber-200">
                      <ShieldAlert className="size-4.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                      <div className="space-y-1">
                        <p className="font-bold">
                          <T source="Security & Compliance Notice" />
                        </p>
                        <p className="text-[11px] leading-relaxed text-amber-800/90 dark:text-amber-300">
                          <T source="Restricting spending prevents this partner from using wallet balance for new tour reservations or requesting bank payouts. Existing balances and transaction history remain safe." />
                        </p>
                      </div>
                    </div>
                  )}

                  {fields.map((field) => field.name === "entryId" || field.name === "targetId" ? (
                    <WalletFinanceEntrySelect key={field.name} base={base} name={field.name} label={field.label} recoverable={action === "credit-recovery"} />
                  ) : (
                    <label
                      key={field.name}
                      className={cn(
                        "block text-xs font-semibold text-foreground space-y-1.5",
                        (field.type === "textarea" ||
                          field.type === "checkbox" ||
                          field.type === "file" ||
                          field.options) &&
                          "sm:col-span-2"
                      )}
                    >
                      <span className={field.type === "checkbox" ? "flex items-start gap-2.5 cursor-pointer" : ""}>
                        {field.type === "checkbox" && (
                          <input
                            name={field.name}
                            type="checkbox"
                            defaultChecked={field.value === "true"}
                            className="mt-0.5 size-4 rounded border-border accent-primary"
                          />
                        )}
                        <span>{t(field.label)}</span>
                        {field.required !== false && field.type !== "checkbox" && (
                          <span className="text-destructive ms-0.5" aria-hidden="true">
                            *
                          </span>
                        )}
                      </span>

                      {field.options ? (
                        <>
                          <Select
                            name={field.name}
                            id={`input-${field.name}`}
                            required={field.required !== false}
                            defaultValue={field.value ?? field.options[0]?.value ?? ""}
                            onChange={() => clearFieldError(field.name)}
                            className={cn(
                              "w-full h-10 rounded-xl border bg-background px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 transition-colors",
                              fieldErrors[field.name]
                                ? "border-destructive ring-2 ring-destructive/30 focus-visible:ring-destructive/50"
                                : "border-border focus-visible:ring-primary/30"
                            )}
                          >
                            {field.options.map((o) => (
                              <option key={o.value} value={o.value}>
                                {t(o.label)}
                              </option>
                            ))}
                          </Select>
                          {fieldErrors[field.name] && (
                            <span className="block text-[11px] font-semibold text-destructive mt-1 animate-in fade-in slide-in-from-top-1 duration-150">
                              {fieldErrors[field.name]}
                            </span>
                          )}
                        </>
                      ) : field.type === "textarea" ? (
                        <>
                          <textarea
                            name={field.name}
                            id={`input-${field.name}`}
                            required={field.required !== false}
                            defaultValue={field.value}
                            placeholder={field.placeholder ? t(field.placeholder) : undefined}
                            rows={3}
                            minLength={field.name === "reason" ? 5 : undefined}
                            maxLength={1000}
                            onChange={() => clearFieldError(field.name)}
                            className={cn(
                              "w-full rounded-xl border bg-background p-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 transition-colors",
                              fieldErrors[field.name]
                                ? "border-destructive ring-2 ring-destructive/30 focus-visible:ring-destructive/50"
                                : "border-border focus-visible:ring-primary/30"
                            )}
                          />
                          {fieldErrors[field.name] && (
                            <span className="block text-[11px] font-semibold text-destructive mt-1 animate-in fade-in slide-in-from-top-1 duration-150">
                              {fieldErrors[field.name]}
                            </span>
                          )}
                        </>
                      ) : field.type === "file" ? (
                        <>
                          <input
                            name={field.name}
                            id={`input-${field.name}`}
                            type="file"
                            required={field.required !== false}
                            onChange={() => clearFieldError(field.name)}
                            className="w-full text-xs file:me-3 file:rounded-lg file:border-0 file:bg-primary file:text-primary-foreground file:px-3 file:py-1.5 file:font-bold file:cursor-pointer"
                          />
                          {fieldErrors[field.name] && (
                            <span className="block text-[11px] font-semibold text-destructive mt-1 animate-in fade-in slide-in-from-top-1 duration-150">
                              {fieldErrors[field.name]}
                            </span>
                          )}
                        </>
                      ) : field.name === "currencies" ? (
                        <div className="space-y-2">
                          <input
                            name={field.name}
                            id={`input-${field.name}`}
                            type="text"
                            required={field.required !== false}
                            defaultValue={field.value}
                            maxLength={1000}
                            autoComplete="off"
                            className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-mono font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                          />
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider me-1">
                              <T source="Quick select:" />
                            </span>
                            {["USD", "EUR", "GBP", "EGP", "AED", "SAR", "PLN"].map((c) => (
                              <button
                                key={c}
                                type="button"
                                onClick={() => {
                                  const el = document.getElementById(`input-${field.name}`) as HTMLInputElement;
                                  if (!el) return;
                                  const current = el.value.split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
                                  const next = current.includes(c) ? current.filter((x) => x !== c) : [...current, c];
                                  el.value = next.join(", ");
                                  setDirty(true);
                                }}
                                className="px-2 py-0.5 rounded-md text-[11px] font-mono font-bold border border-border/80 bg-muted/60 hover:bg-muted text-muted-foreground hover:text-foreground transition cursor-pointer"
                              >
                                +{c}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : field.type !== "checkbox" ? (
                        <>
                          <input
                            name={field.name}
                            type={field.type ?? "text"}
                            required={field.required !== false}
                            defaultValue={field.value}
                            maxLength={1000}
                            min={field.type === "number" ? "0" : undefined}
                            step={field.step}
                            autoComplete="off"
                            onChange={() => clearFieldError(field.name)}
                            className={cn(
                              "w-full h-10 rounded-xl border bg-background px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 transition-colors",
                              fieldErrors[field.name]
                                ? "border-destructive ring-2 ring-destructive/30 focus-visible:ring-destructive/50"
                                : "border-border focus-visible:ring-primary/30"
                            )}
                          />
                          {fieldErrors[field.name] && (
                            <span className="block text-[11px] font-semibold text-destructive mt-1 animate-in fade-in slide-in-from-top-1 duration-150">
                              {fieldErrors[field.name]}
                            </span>
                          )}
                        </>
                      ) : null}

                      {field.help && (
                        <span className="block text-[11px] font-normal text-muted-foreground leading-relaxed">
                          {t(field.help)}
                        </span>
                      )}
                    </label>
                  ))}
                </div>
              )}

              {/* Receiving Method Dynamic Details */}
              {action === "method" && (
                <section className="space-y-3 rounded-2xl border border-border/80 bg-muted/20 p-4">
                  <h4 className="text-xs font-bold text-foreground uppercase tracking-wider">
                    <T source="Partner-Facing Account Fields" />
                  </h4>
                  {Array.from({ length: detailCount }, (_, i) => {
                    const pair = Object.entries(item?.method?.draft?.details ?? {})[i];
                    return (
                      <div key={i} className="grid gap-2 sm:grid-cols-2">
                        <label className="text-xs space-y-1">
                          <span className="text-muted-foreground font-semibold">{t("Field Label")}</span>
                          <input
                            name={`detailKey${i}`}
                            defaultValue={
                              pair?.[0] ?? (i === 0 ? "Account Holder" : i === 1 ? "IBAN / Instructions" : "")
                            }
                            maxLength={80}
                            className="w-full h-9 rounded-lg border border-border bg-background px-2.5 text-xs"
                          />
                        </label>
                        <label className="text-xs space-y-1">
                          <span className="text-muted-foreground font-semibold">{t("Field Value")}</span>
                          <textarea
                            name={`detailValue${i}`}
                            defaultValue={pair?.[1]}
                            maxLength={1000}
                            rows={1}
                            className="w-full rounded-lg border border-border bg-background p-2 text-xs"
                          />
                        </label>
                      </div>
                    );
                  })}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={detailCount >= 12}
                    onClick={() => setDetailCount((n) => n + 1)}
                    className="h-8 text-xs font-semibold"
                  >
                    <T source="Add Field" />
                  </Button>
                </section>
              )}

              {/* Preview Frozen Calculation Card */}
              {preview && (
                <div
                  ref={previewRef}
                  role="status"
                  className="rounded-2xl border border-border/80 bg-muted/20 p-4 text-xs space-y-2.5 scroll-mt-3"
                >
                  <h4 className="flex items-center gap-1.5 font-bold text-foreground">
                    <ShieldCheck className="size-4 text-primary" />
                    <T source="Confirmed Quote & Calculation Preview" />
                  </h4>
                  <dl className="space-y-1.5 pt-1">
                    {action === "top-up-decision" ? (
                      <>
                        <div className="flex justify-between">
                          <dt className="text-muted-foreground"><T source="Verified Gross Payment" /></dt>
                          <dd className="font-bold tabular-nums">
                            {preview.payload["gross"]} {preview.payload["currency"]}
                          </dd>
                        </div>
                        <div className="flex justify-between">
                          <dt className="text-muted-foreground"><T source="Incoming Bank Fees" /></dt>
                          <dd className="font-bold tabular-nums">
                            {preview.payload["fee"]} {preview.payload["currency"]}
                          </dd>
                        </div>
                        <div className="flex justify-between">
                          <dt className="text-muted-foreground"><T source="Applied Exchange Rate" /></dt>
                          <dd className="font-bold tabular-nums">{preview.payload["unitsPerUsd"]}</dd>
                        </div>
                        <div className="flex justify-between border-t border-border/50 pt-1.5">
                          <dt className="font-bold"><T source="Wallet Balance Credit" /></dt>
                          <dd className="font-extrabold text-sm tabular-nums text-foreground">
                            {preview.payload["creditUsd"]} <T source="USD" />
                          </dd>
                        </div>
                      </>
                    ) : action === "transfer" ? (
                      <>
                        <div className="flex justify-between">
                          <dt className="text-muted-foreground"><T source="Finance Credit Transferred" /></dt>
                          <dd className="font-bold tabular-nums">
                            {preview.payload["amount"]} {preview.payload["currency"]}
                          </dd>
                        </div>
                        <div className="flex justify-between border-t border-border/50 pt-1.5">
                          <dt className="font-bold"><T source="Wallet Receives" /></dt>
                          <dd className="font-extrabold text-sm tabular-nums text-foreground">
                            {preview.payload["usd"]} <T source="USD" />
                          </dd>
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          <T source="Internal transfer fee: 0% ($0.00)" />
                        </p>
                      </>
                    ) : (
                      <div className="space-y-2.5 pt-1">
                        {/* 3-Step Flow: Source Amount → Fees → Expected Bank Payout */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                          {/* 1. Source Amount */}
                          <div className="rounded-xl border border-border/70 bg-background/80 p-2.5 space-y-0.5">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                              <T source="Source Amount" />
                            </span>
                            <span className="font-mono font-bold text-foreground block text-sm">
                              {preview.payload["sourceAmount"]} {preview.payload["sourceCurrency"]}
                            </span>
                            <span className="text-[10px] text-muted-foreground block">
                              <T source="Deducted from balance" />
                            </span>
                          </div>

                          {/* 2. Fees */}
                          <div className="rounded-xl border border-border/70 bg-background/80 p-2.5 space-y-0.5">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                              <T source="Fees" />
                            </span>
                            <span className="font-mono font-bold text-muted-foreground block text-sm">
                              −{preview.payload["feeAmount"]} {preview.payload["sourceCurrency"]}
                            </span>
                            <span className="text-[10px] text-muted-foreground block">
                              <T source="Processing fees" />
                            </span>
                          </div>

                          {/* 3. Expected Bank Payout */}
                          <div className="rounded-xl border border-primary/30 bg-primary/5 p-2.5 space-y-0.5 shadow-2xs">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-primary block">
                              <T source="Expected Bank Payout" />
                            </span>
                            <span className="font-mono font-extrabold text-foreground block text-sm">
                              {preview.payload["payoutAmount"]} {preview.payload["payoutCurrency"]}
                            </span>
                            <span className="text-[10px] text-muted-foreground block">
                              <T source="Wired to your bank" />
                            </span>
                          </div>
                        </div>

                        {/* Funds reservation notice */}
                        <div className="rounded-xl border border-border/70 bg-background/80 px-3 py-2 text-[11px] text-muted-foreground leading-relaxed flex items-start gap-2">
                          <Info className="size-3.5 text-muted-foreground shrink-0 mt-0.5" />
                          <span>
                            <T source="Funds will be reserved after submitting your request. Bank transfer will be processed separately after Admin review." />
                          </span>
                        </div>

                        {/* Destination Bank Account */}
                        {preview.payload["destinationMasked"] && (
                          <div className="flex items-center justify-between text-[11px] px-2.5 py-1.5 rounded-lg bg-background/60 border border-border/50 text-muted-foreground">
                            <span><T source="Destination Account:" /></span>
                            <span className="font-mono font-semibold text-foreground">{preview.payload["destinationMasked"]}</span>
                          </div>
                        )}
                      </div>
                    )}
                  </dl>
                  <p className="text-[11px] text-muted-foreground border-t border-border/50 pt-1.5">
                    {t("Calculation valid until {time}", {
                      time: uiDateTimeFormat(locale === "und" ? "en" : locale, {
                        timeStyle: "short",
                      }).format(new Date(preview.expiresAt)),
                    })}
                  </p>
                </div>
              )}
            </div>
            <UploadPhotoTools file={paidFile ?? fileInputRef.current?.files?.[0] ?? null} disabled={busy} onBusyChange={setBusy} onChange={file => {
              const input = formRef.current?.querySelector<HTMLInputElement>('input[type="file"][name="file"]');
              if (input) { const transfer = new DataTransfer(); transfer.items.add(file); input.files = transfer.files; }
              if (paidFile) setPaidFile(file);
              setSelectedFileName(file.name);
              setLocalFilePreview({ name: file.name, size: (file.size / 1024).toFixed(1) + " KB", url: URL.createObjectURL(file) });
            }} />
          </DialogBody>

          <DialogFooter className={cn("gap-2", action === "top-up" && "py-2.5 px-5 sm:py-3 sm:px-6")}>
            {action === "payout-consent" && <Button type="button" variant="destructive" size="sm" disabled={busy} onClick={async()=>{
              const accepted=await confirm({title:t("Cancel withdrawal?"),message:t("Cancel this unpaid withdrawal and release its reserved funds?"),confirmLabel:t("Cancel withdrawal"),destructive:true});
              if(!accepted)return;setBusy(true);setError("");
              try{await call("payout-transition",{id:item?.id,expectedVersion:item?.version??0,action:"CANCEL",reason:"Partner cancelled the proposed withdrawal terms"});toast.success(t("Withdrawal cancelled and funds released."));onSuccess();}
              catch(error){setError(requestErrorMessage(error,t("Wallet could not be loaded.")));}
              finally{setBusy(false);}
            }}><T source="Cancel withdrawal" /></Button>}
            {action === "destination-reveal" ? (
              <Button type="button" variant="outline" size="sm" onClick={() => void close()} className="h-9 text-xs font-semibold">
                <T source="Close" />
              </Button>
            ) : preview ? (
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setPreview(null)} className="h-9 text-xs">
                <T source="Edit" />
              </Button>
            ) : (
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void close()} className="h-9 text-xs">
                <T source="Cancel" />
              </Button>
            )}
            {!revealed && (action === "payout-transition" || action === "payout-paid") ? (
              (livePayoutItem?.status ?? item?.status ?? "PENDING_REVIEW") === "PENDING_REVIEW" ? (
                payoutDecision === "ACCEPT" ? (
                  <Button
                    type="submit"
                    disabled={busy || (Boolean((livePayoutItem ?? item)?.destinationRevision?.status) && (livePayoutItem ?? item)?.destinationRevision?.status !== "VERIFIED")}
                    className="h-9 text-xs font-bold gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer disabled:opacity-50"
                  >
                    {busy && <LoaderCircle className="size-3.5 animate-spin" />}
                    <CheckCircle2 className="size-3.5" />
                    <span><T source="Accept & Start Bank Transfer" /></span>
                  </Button>
                ) : payoutDecision === "REJECT" ? (
                  <Button
                    type="submit"
                    disabled={busy || !payoutAuditReason.trim()}
                    variant="destructive"
                    className="h-9 text-xs font-bold gap-1.5 bg-rose-600 hover:bg-rose-700 text-white cursor-pointer"
                  >
                    {busy && <LoaderCircle className="size-3.5 animate-spin" />}
                    <X className="size-3.5" />
                    <span><T source="Decline Request" /></span>
                  </Button>
                ) : (
                  <Button
                    type="button"
                    disabled
                    className="h-9 text-xs font-bold gap-1.5 opacity-50 cursor-not-allowed bg-muted text-muted-foreground"
                  >
                    <span><T source="Select a Decision" /></span>
                  </Button>
                )
              ) : (
                <Button
                  type="submit"
                  disabled={busy || (!paidBankRef.trim() && !livePayoutItem?.attempt?.externalReference)}
                  className="fp-primary-action h-9 text-xs font-bold gap-1.5 cursor-pointer"
                >
                  {busy && <LoaderCircle className="size-3.5 animate-spin" />}
                  <CheckCircle2 className="size-3.5" />
                  <span><T source="Confirm Bank Transfer" /></span>
                </Button>
              )
            ) : !revealed && action !== "destination-reveal" && (
              <Button permissions={walletActionCapabilities(admin && action === "top-up" ? "admin-adjustment" : action)}
                type="submit"
                disabled={
                  busy ||
                  (action === "top-up" && !admin && !instructions) ||
                  (admin &&
                    (action === "top-up" || action === "admin-adjustment") &&
                    (!adjProofConfirmed ||
                      !adjAmount ||
                      Number(adjAmount) <= 0 ||
                      isExcessiveDebit ||
                      adjReference.trim().length < 3)) ||
                  (action === "transfer" && (eligibleCredit <= 0 || blockingDebt > 0)) ||
                  (action === "payout" && (
                    (selectedFundingSource === "WALLET" && Number(summary?.available ?? 0) <= 0) ||
                    (selectedFundingSource === "FINANCE" && (eligibleCredit <= 0 || blockingDebt > 0)) ||
                    !availableRoutes.length ||
                    !compatibleRoutes.length ||
                    !config.destinations.some((d) => d.isActive && !d.safetyRevoked && d.revisions[0]?.status === "VERIFIED" && d.revisions[0]?.detailsReadable !== false) ||
                    !isCurrencySupported
                  ))
                }
                className={cn(
                  "h-9 text-xs font-bold gap-1.5 text-white transition",
                  (action === "top-up-decision" && decision === "REJECT")
                    ? "bg-rose-600 hover:bg-rose-700"
                    : (admin && (action === "top-up" || action === "admin-adjustment") && adjType === "DEBIT")
                    ? (adjDirectDebit ? "bg-rose-600 hover:bg-rose-700" : "bg-amber-600 hover:bg-amber-700")
                    : admin && (action === "top-up" || action === "admin-adjustment") && adjType === "CREDIT"
                    ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                    : "fp-primary-action"
                )}
              >
                {busy && <LoaderCircle className="size-3.5 animate-spin" />}
                <span>
                  {busy
                    ? (action === "top-up" && !admin ? t("Uploading Receipt & Submitting…") : t("Saving…"))
                    : preview
                    ? (action === "transfer"
                        ? t("Confirm & Move Credit")
                        : action === "payout"
                        ? t("Submit Withdrawal Request")
                        : action === "top-up-decision"
                        ? t("Confirm & Credit Wallet")
                        : t("Confirm Calculation"))
                    : admin && (action === "top-up" || action === "admin-adjustment")
                    ? (adjType === "CREDIT"
                        ? t("Credit Partner Wallet")
                        : adjDirectDebit
                        ? t("Deduct Directly from Partner Wallet")
                        : t("Send Deduction Request to Partner"))
                    : action === "top-up-decision"
                    ? (decision === "REJECT"
                        ? t("Reject Payment Proof")
                        : t("Calculate & Preview"))
                    : action === "top-up-withdraw"
                    ? t("Withdraw Request")
                    : action === "transfer" && (eligibleCredit <= 0 || blockingDebt > 0)
                    ? t("No Credit Available")
                    : action === "payout" && selectedFundingSource === "WALLET" && Number(summary?.available ?? 0) <= 0
                    ? t("Insufficient Wallet Balance")
                    : action === "payout" && selectedFundingSource === "FINANCE" && (eligibleCredit <= 0 || blockingDebt > 0)
                    ? t("No Finance Credit Available")
                    : action === "payout" && !config.destinations.some((d) => d.isActive && !d.safetyRevoked && d.revisions[0]?.status === "VERIFIED" && d.revisions[0]?.detailsReadable !== false)
                    ? t("No Verified Bank Account")
                    : action === "payout" && (!compatibleRoutes.length || !isCurrencySupported)
                    ? t("No Compatible Corridor for Selected Bank")
                    : ["payout", "transfer", "payout-revise", "payout-consent"].includes(action)
                    ? t("Calculate & Preview")
                    : action === "suspend"
                    ? t("Save Spending Access")
                    : action === "policy"
                    ? t("Save Policy")
                    : action === "destination-review"
                    ? t("Save Verification")
                    : admin
                    ? t("Save Changes")
                    : t("Submit Request")}
                </span>
              </Button>
            )}
          </DialogFooter>
    </form>
      </DialogContent>
    </DialogRoot>

    <ReceiptPreviewDialog
      open={Boolean(previewReceipt)}
      onOpenChange={(open) => !open && setPreviewReceipt(null)}
      info={previewReceipt}
    />
  </>
  );
}

export default WalletActionForm;
