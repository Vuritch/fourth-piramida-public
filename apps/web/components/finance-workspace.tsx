"use client";
import { financeMonth, shiftMonth, type FinancePeriodInput } from "@fourth-piramida/access";
import { NegativeWalletWarning } from "./negative-wallet-warning";
import { MonthlyFinanceOverview, type InitialMonthlyFinance } from "./monthly-finance-panel";
import { FinancePeriodSelect, financePeriodParams, monthLabel } from "./finance-period-select";
import { UploadPhotoTools } from "@/components/upload-photo-tools";
import { useStableRecords } from "@/lib/use-stable-records";
import { usePagedLookup } from "@/lib/use-paged-lookup";
import { LookupPages } from "@/components/ui/lookup-pages";
import { Pagination, useCursorPagination } from "@/components/ui/pagination";
import { Select } from "@/components/ui/select";
import { cn } from "@/lib/utils";

import { requestErrorMessage, fetchApiResponse as fetch } from "@/lib/api-fetch";
import { toast } from "@/components/ui/toast";
import { BookingManifestPanel } from "@/components/booking-manifest-dialog-content";

import { T, useLocalization, useT } from "@/components/localization-provider";
import { uiNumberFormat } from "@/lib/locale-format";
import { broadcastFinanceUpdated } from "@/lib/finance-events";



import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeft,
  RefreshCw,
  ArrowRight,
  ArrowUpRight,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coins,
  Copy,
  Download,
  Eye,
  FileText,
  Info,
  Layers,
  LayoutGrid,
  List,
  LoaderCircle,
  Plus,
  Receipt,
  RotateCcw,
  Scale,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Ticket,
  TrendingUp,
  Upload,
  Users,
  Wallet,
  WalletCards,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";

import { BankPaymentEvidenceFields, type BankEvidenceSelection } from "@/components/bank-payment-evidence-fields";
import { BookingAllocationPicker } from "@/components/booking-allocation-picker";
import type { Due } from "@/components/payment-terms-panel";
import dynamic from "next/dynamic";

import { PendingFinancialRequest } from "@/lib/pending-financial-request";
import { Button } from "@/components/access-button";
import { AnimatedTabs } from "@/components/ui/animated-tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { AppTooltip } from "@/components/ui/tooltip";
import { NumberTicker } from "@/components/ui/number-ticker";
import { FormAlert } from "@/components/ui/form-alert";
import { LocalizedCode,  localizedCode  } from "@/components/localized-code";
import {
  Card,
  CardContent,
} from "@/components/ui/card";
import {
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogRoot,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SearchInput } from "@/components/ui/search-input";

import { data, formatDate, formatDateTime, formatTime, formatLedgerType, formatMethodCode, type Mode, type Partner, type Balance, type Method, type Transfer, type Ledger, type FinancialReview } from "@/components/finance-workspace-data";
export type { Mode, Partner, Balance, Method, Transfer, Ledger, Booking, FinancialReview } from "@/components/finance-workspace-data";

type FinanceOverview = {
  debtorCount: number;
  debtors: { partnerId: string; balances: { currencyCode: string; signedBalance: string }[] }[];
  creditorCount?: number;
  creditors?: { partnerId: string; balances: { currencyCode: string; signedBalance: string }[] }[];
  completedUnpostedCount?: number;
  pendingReviewCount?: number;
  currencies: { currencyCode: string; receivable: string; payable: string }[];
};

type TabType = "all" | "transfers" | "ledger" | "terms" | "activity" | "history" | "requests";

export type ActivityItem = {
  id: string;
  sourceType: "TRANSFER" | "LEDGER";
  date: string;
  title: string;
  category: "PAYMENT" | "PAYOUT" | "ACCRUAL" | "ADJUSTMENT" | "REVERSAL" | "WALLET_SYNC";
  amount: string;
  signedAmount: string;
  currencyCode: string;
  isDebtIncrease: boolean;
  bookingId: string | null;
  bookingRef: string | null;
  productName: string | null;
  leadGuestName: string | null;
  adultCount?: number | null;
  childCount?: number | null;
  infantCount?: number | null;
  paxSummary?: string | null;
  timeSlot?: string | null;
  serviceDate: string | null;
  memo: string | null;
  reference: string | null;
  methodCode: string | null;
  receiptStorageKey: string | null;
  isReversed: boolean;
  reversalOfId: string | null;
  sourceEntityId: string | null;
  rawTransfer?: Transfer;
  rawLedger?: Ledger;
};

const PARTNER_AVATAR_THEMES = [
  { bg: "bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/20", hover: "group-hover:bg-blue-600 group-hover:text-white" },
  { bg: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20", hover: "group-hover:bg-emerald-600 group-hover:text-white" },
  { bg: "bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/20", hover: "group-hover:bg-purple-600 group-hover:text-white" },
  { bg: "bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/20", hover: "group-hover:bg-amber-600 group-hover:text-white" },
  { bg: "bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/20", hover: "group-hover:bg-rose-600 group-hover:text-white" },
  { bg: "bg-teal-500/10 text-teal-700 dark:text-teal-300 border-teal-500/20", hover: "group-hover:bg-teal-600 group-hover:text-white" },
  { bg: "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/20", hover: "group-hover:bg-indigo-600 group-hover:text-white" },
  { bg: "bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 border-cyan-500/20", hover: "group-hover:bg-cyan-600 group-hover:text-white" },
];

function getPartnerAvatarTheme(id: string, name?: string | null) {
  const str = id || name || "P";
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  const index = Math.abs(hash) % PARTNER_AVATAR_THEMES.length;
  return PARTNER_AVATAR_THEMES[index]!;
}

function isCollectionActivity(item: ActivityItem) {
  return item.rawLedger?.type === "FP_COLLECTION_APPLIED_TO_B2B" ||
    item.rawLedger?.type === "FP_COLLECTION_APPLIED_TO_EXCEPTION" ||
    item.rawLedger?.type === "COLLECTION_RECONCILIATION";
}

function createTransferActivityItem(t: Transfer, translateUi: (text: string) => string): ActivityItem {
  return {
    id: t.id,
    sourceType: "TRANSFER",
    date: t.occurredAt,
    title: t.walletCredited ? translateUi("Payment Added to Wallet") : t.kind === "PAYMENT" ? translateUi("Settlement Payment Received") : translateUi("Bank Wire Payout"),
    category: t.walletCredited ? "WALLET_SYNC" : t.kind === "PAYMENT" ? "PAYMENT" : "PAYOUT",
    amount: t.walletCredited ? t.walletCreditUsd ?? t.amount : t.amount,
    signedAmount: t.walletCredited ? `+${t.walletCreditUsd ?? t.amount}` : t.kind === "PAYMENT" ? `-${t.amount}` : `+${t.amount}`,
    currencyCode: t.walletCredited ? "USD" : t.currencyCode,
    isDebtIncrease: t.kind === "PAYOUT",
    bookingId: t.bookingId,
    bookingRef: null,
    productName: null,
    leadGuestName: null,
    adultCount: null,
    childCount: null,
    infantCount: null,
    paxSummary: null,
    timeSlot: null,
    serviceDate: null,
    memo: t.note,
    reference: t.reference,
    methodCode: t.methodCode,
    receiptStorageKey: t.receiptStorageKey,
    isReversed: t.isReversed,
    reversalOfId: null,
    sourceEntityId: null,
    rawTransfer: t,
  };
}

function createLedgerActivityItem(l: Ledger, translateUi: (text: string) => string): ActivityItem {
  const bookingRefMatch = l.memo?.match(/FP-\d{4}-\d+/i) || l.memo?.match(/FP-[A-Z0-9-]+/i);
  const bookingRef = l.booking?.officialReference || (bookingRefMatch ? bookingRefMatch[0] : null);
  const productName = l.booking?.product?.name || null;
  const leadGuestName = l.booking?.leadGuestName || null;
  const adultCount = l.booking?.adultCount ?? null;
  const childCount = l.booking?.childCount ?? null;
  const infantCount = l.booking?.infantCount ?? null;
  const timeSlot = l.booking?.departureLocalTime || (l.booking?.serviceStartsAt ? formatTime(l.booking.serviceStartsAt) : null);
  const paxSummary = (adultCount !== null || childCount !== null || infantCount !== null)
    ? `${adultCount ?? 0} Ad · ${childCount ?? 0} Ch · ${infantCount ?? 0} Inf`
    : null;
  const serviceDate = l.booking?.serviceDate || null;

  let category: ActivityItem["category"] = "ACCRUAL";
  let title = translateUi("Ledger Entry");
  let isDebtIncrease = Number(l.signedAmount) > 0;

  if (l.type === "BOOKING_B2B_CHARGE") {
    category = "ACCRUAL";
    title = translateUi("Tour Wholesale Charge");
    isDebtIncrease = true;
  } else if (l.type === "FP_COLLECTION_APPLIED_TO_B2B") {
    category = "ACCRUAL";
    title = translateUi("Cash Collected by Driver");
    isDebtIncrease = false;
  } else if (l.type === "MONTHLY_WALLET_TRANSFER") {
    category = "WALLET_SYNC";
    title = translateUi("Month-End Wallet Consolidation");
    isDebtIncrease = false;
  } else if (l.type === "WALLET_SETTLEMENT") {
    category = "WALLET_SYNC";
    title = translateUi("Booking Paid from Wallet");
    isDebtIncrease = false;
  } else if (l.type === "WALLET_SETTLEMENT_CORRECTION") {
    category = "WALLET_SYNC";
    title = translateUi("Wallet Payment Correction");
    isDebtIncrease = Number(l.signedAmount) > 0;
  } else if (l.type === "FINANCE_TO_WALLET") {
    category = "WALLET_SYNC";
    title = translateUi("Earnings Transferred to Wallet");
    isDebtIncrease = true;
  } else if (l.type === "FINANCE_WITHDRAWAL") {
    category = "WALLET_SYNC";
    title = translateUi("Bank Wire Payout");
    isDebtIncrease = true;
  } else if (l.type === "FINANCE_RETURN_CREDIT") {
    category = "WALLET_SYNC";
    title = translateUi("Returned Payout Re-Credited");
    isDebtIncrease = false;
  } else if (l.type === "WALLET_RECOVERY_DEBT") {
    category = "WALLET_SYNC";
    title = translateUi("Wallet Deficit Recovery");
    isDebtIncrease = true;
  } else if (l.type === "WALLET_RECOVERY_PAYMENT") {
    category = "WALLET_SYNC";
    title = translateUi("Recovery Debt Payment");
    isDebtIncrease = false;
  } else if (l.type === "FP_COLLECTION_APPLIED_TO_EXCEPTION") {
    category = "ACCRUAL";
    title = translateUi("Guest Collection Adjustment");
    isDebtIncrease = Number(l.signedAmount) > 0;
  } else if (l.type === "PARTNER_CREDIT") {
    category = "ADJUSTMENT";
    title = translateUi("Partner Account Credit");
    isDebtIncrease = false;
  } else if (l.type === "PARTNER_PAYMENT" || l.type === "PARTNER_PAYOUT") {
    category = l.type === "PARTNER_PAYMENT" ? "PAYMENT" : "PAYOUT";
    title = formatLedgerType(l.type);
  } else if (l.type === "CANCELLATION_CHARGE") {
    category = "ACCRUAL";
    title = translateUi("Booking Cancellation Fee");
    isDebtIncrease = true;
  } else if (l.type === "NO_SHOW_CHARGE") {
    category = "ACCRUAL";
    title = translateUi("Booking No-Show Fee");
    isDebtIncrease = true;
  } else if (l.type === "MANUAL_ADJUSTMENT") {
    category = "ADJUSTMENT";
    title = Number(l.signedAmount) > 0 ? translateUi("Manual Account Debit") : translateUi("Manual Account Credit");
    isDebtIncrease = Number(l.signedAmount) > 0;
  } else if (l.type === "REVERSAL") {
    category = "REVERSAL";
    title = translateUi("Transaction Reversal");
    isDebtIncrease = Number(l.signedAmount) > 0;
  } else if (l.type === "COLLECTION_RECONCILIATION") {
    category = "ADJUSTMENT";
    title = Number(l.signedAmount) > 0 ? translateUi("Cash Collection Reversal") : translateUi("Cash Collection Reconciliation");
    isDebtIncrease = Number(l.signedAmount) > 0;
  } else {
    category = "ACCRUAL";
    title = formatLedgerType(l.type);
    isDebtIncrease = Number(l.signedAmount) > 0;
  }

  return {
    id: l.id,
    sourceType: "LEDGER",
    date: l.postedAt,
    title,
    category,
    amount: Math.abs(Number(l.signedAmount)).toFixed(2),
    signedAmount: `${Number(l.signedAmount) >= 0 ? "+" : ""}${l.signedAmount}`,
    currencyCode: l.currencyCode,
    isDebtIncrease,
    bookingId: l.bookingId,
    bookingRef,
    productName,
    leadGuestName,
    adultCount,
    childCount,
    infantCount,
    paxSummary,
    timeSlot,
    serviceDate,
    memo: l.memo,
    reference: null,
    methodCode: null,
    receiptStorageKey: null,
    isReversed: l.isReversed,
    reversalOfId: l.reversalOfId,
    sourceEntityId: l.sourceEntityId,
    rawLedger: l,
  };
}

import { DailyNegativeBalancesDesk } from "@/components/daily-negative-balances-desk";
import { ReceiptPreviewDialog, type ReceiptPreviewInfo } from "@/components/receipt-preview-dialog";
import { resolveFinanceBalanceKpis, resolvePlatformOverviewKpis } from "@/lib/finance-kpi";

const PaymentTermsPanel = dynamic(() => import("@/components/payment-terms-panel").then(module => module.PaymentTermsPanel), {
  loading: () => (
    <div className="space-y-4" role="status">
      <span className="sr-only"><T source="Loading…" /></span>
      <Skeleton className="h-10 w-2/3" />
      <Skeleton className="h-32 w-full" />
    </div>
  ),
});

export function FinanceWorkspace({ mode, initialMonthly }: Readonly<{ mode: Mode; initialMonthly?: InitialMonthlyFinance | undefined }>) {
  const translateUi = useT();
  const { locale } = useLocalization();
  const amountFormat = uiNumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const searchParams = useSearchParams();
  const queryPartnerId = searchParams.get("partnerId") || searchParams.get("partnerCompanyId");
  const transferRequest = useRef(new PendingFinancialRequest());
  const sweepRequest = useRef(new PendingFinancialRequest());
  const adjustmentRequest = useRef(new PendingFinancialRequest());
  const posting = useRef(false);
  const [partners, setPartners] = useState<readonly Partner[]>([]);
  const [partnerId, setPartnerId] = useState(mode === "platform" ? (queryPartnerId ?? "") : "");
  const [partnerSearchQuery, setPartnerSearchQuery] = useState("");
  const [directoryView, setDirectoryView] = useState<"table" | "grid">("table");

  const [balancesReady, setBalancesReady] = useState(false);
  const [balanceError, setBalanceError] = useState<string | null>(null);
  const [balanceRevision, setBalanceRevision] = useState(0);
  const currentBase = useRef("");
  const [balances, setBalances] = useState<readonly Balance[]>([]);
  const [partnerDues, setPartnerDues] = useState<readonly Due[]>([]);
  const [transfers, setTransfers] = useState<readonly Transfer[]>([]);
  const [ledger, setLedger] = useState<readonly Ledger[]>([]);
  const [transferCursor, setTransferCursor] = useState<string | null>(null);
  const [ledgerCursor, setLedgerCursor] = useState<string | null>(null);
  const [transferCounts, setTransferCounts] = useState<Record<string, number>>({});
  const [ledgerCounts, setLedgerCounts] = useState<Record<string, number>>({});
  const historySequence = useRef(0);
  const [loadingMore, setLoadingMore] = useState<"transfers" | "ledger" | null>(null);
  const [methods, setMethods] = useState<readonly Method[]>([]);
  function paymentMethodName(code: string, transfer?: Transfer | null) {
    const method = methods.find(item => item.code === code);
    const name = transfer?.methodName ?? method?.name;
    const localized = transfer?.localizedMethodName ?? (method?.name === name ? method?.localizedName : undefined);
    if (localized && localized !== name) return localized;
    const label = formatMethodCode(code);
    return !name || name === label ? translateUi(label) : name;
  }
  const [reviews, setReviews] = useState<readonly FinancialReview[]>([]);
  const [reviewCursor, setReviewCursor] = useState<string | null>(null);
  const [reviewTotal, setReviewTotal] = useState(0);
  const [reviewError, setReviewError] = useState("");
  const [financialProcessing, setFinancialProcessing] = useState<{ unposted: number; missingSnapshot: number; missingEndTime: number } | null>(null);
  const [loadingMoreReviews, setLoadingMoreReviews] = useState(false);
  const reviewSequence = useRef(0);
  type ReviewPage = { items: readonly FinancialReview[]; total: number; nextCursor: string | null; processing?: { unposted: number; missingSnapshot: number; missingEndTime: number } };

  const queryTab = searchParams.get("tab");
  const queryBookingId = searchParams.get("bookingId");
  const queryTransferId = searchParams.get("transferId") ?? "";
  const queryEntryId = searchParams.get("entryId") ?? "";
  const queryPeriod = searchParams.get("period");
  const queryMonth = searchParams.get("month");
  const queryFrom = searchParams.get("from");
  const queryTo = searchParams.get("to");

  // Single-Tier Flat Navigation State
  const [activeTab, setActiveTab] = useState<TabType>(
    queryTab === "terms" ? "terms" : "all"
  );
  const [allActivitySearch, setAllActivitySearch] = useState("");
  const [activityTypeFilter, setActivityTypeFilter] = useState<"ALL" | "CHARGES" | "COLLECTIONS" | "PAYMENTS" | "ADJUSTMENTS">(
    queryTab === "transfers" ? "PAYMENTS" : "ALL"
  );
  const [selectedRecord, setSelectedRecord] = useState<ActivityItem | null>(null);
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const handleCopy = useCallback((text: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(text);
      setCopiedText(text);
      setTimeout(() => setCopiedText(null), 2000);
    }
  }, []);

  const initialFinancialPeriod = useMemo<FinancePeriodInput>(() => {
    if (queryPeriod === "MONTH" && queryMonth) {
      return { period: "MONTH", month: queryMonth };
    }
    if (queryMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(queryMonth)) {
      return { period: "MONTH", month: queryMonth };
    }
    if (queryPeriod && ["THIS_MONTH", "PREVIOUS_MONTH", "ALL"].includes(queryPeriod)) {
      return { period: queryPeriod };
    }
    if (queryPeriod === "CUSTOM" && queryFrom && queryTo) {
      return { period: "CUSTOM", from: queryFrom, to: queryTo };
    }
    if (queryEntryId || queryTransferId) {
      return { period: "ALL" };
    }
    return { period: "THIS_MONTH" };
  }, [queryPeriod, queryMonth, queryFrom, queryTo, queryEntryId, queryTransferId]);

  const [financialPeriod, setFinancialPeriodState] = useState<FinancePeriodInput>(initialFinancialPeriod);

  const setFinancialPeriod = useCallback((next: FinancePeriodInput) => {
    setFinancialPeriodState(next);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (next.period === "MONTH" && next.month) {
        url.searchParams.set("period", "MONTH");
        url.searchParams.set("month", next.month);
        url.searchParams.delete("from");
        url.searchParams.delete("to");
      } else if (next.period === "CUSTOM" && next.from && next.to) {
        url.searchParams.set("period", "CUSTOM");
        url.searchParams.set("from", next.from);
        url.searchParams.set("to", next.to);
        url.searchParams.delete("month");
      } else if (next.period && next.period !== "THIS_MONTH") {
        url.searchParams.set("period", next.period);
        url.searchParams.delete("month");
        url.searchParams.delete("from");
        url.searchParams.delete("to");
      } else {
        url.searchParams.delete("period");
        url.searchParams.delete("month");
        url.searchParams.delete("from");
        url.searchParams.delete("to");
      }
      window.history.pushState({}, "", url.toString());
    }
  }, []);

  useEffect(() => {
    setFinancialPeriodState((prev) => {
      if (
        prev.period === initialFinancialPeriod.period &&
        prev.month === initialFinancialPeriod.month &&
        prev.from === initialFinancialPeriod.from &&
        prev.to === initialFinancialPeriod.to
      ) {
        return prev;
      }
      return initialFinancialPeriod;
    });
  }, [initialFinancialPeriod]);

  const financialPeriodQuery = financePeriodParams(financialPeriod);

  const activePeriodLabel = useMemo(() => {
    const current = financeMonth();
    const active = financialPeriod.period ?? "THIS_MONTH";
    if (active === "PREVIOUS_MONTH") {
      return `${translateUi("Previous Month")} · ${monthLabel(shiftMonth(current, -1), true)}`;
    }
    if (active === "MONTH" && financialPeriod.month) {
      return monthLabel(financialPeriod.month, true);
    }
    if (active === "ALL") {
      return translateUi("All Time");
    }
    if (active === "CUSTOM" && financialPeriod.from && financialPeriod.to) {
      return `${financialPeriod.from} → ${financialPeriod.to}`;
    }
    return `${translateUi("This Month")} · ${monthLabel(current, true)}`;
  }, [financialPeriod, translateUi]);

  const topHeroRef = useRef<HTMLDivElement>(null);
  const [isScrolledPastTop, setIsScrolledPastTop] = useState(false);

  useEffect(() => {
    const checkVisibility = () => {
      const el = topHeroRef.current;
      if (!el) {
        setIsScrolledPastTop(window.scrollY > 150);
        return;
      }
      const rect = el.getBoundingClientRect();
      setIsScrolledPastTop(rect.bottom < 80);
    };

    checkVisibility();
    window.addEventListener("scroll", checkVisibility, { passive: true });
    window.addEventListener("resize", checkVisibility, { passive: true });
    return () => {
      window.removeEventListener("scroll", checkVisibility);
      window.removeEventListener("resize", checkVisibility);
    };
  }, []);
  const [activityDatePreset, setActivityDatePreset] = useState<"ALL" | "THIS_MONTH" | "LAST_30" | "LAST_90" | "CUSTOM">("ALL");
  const [activityDateFrom, setActivityDateFrom] = useState("");
  const [activityDateTo, setActivityDateTo] = useState("");
  const [activityPage, setActivityPage] = useState(1);
  const activityPageSize = 10;

  const [financeRevision, setFinanceRevision] = useState(0);
  useEffect(() => {
    if (activeTab === "terms") {
      setFinanceRevision((r) => r + 1);
    }
  }, [activeTab]);

  const scrollToActivityTop = useCallback(() => {
    if (typeof document === "undefined") return;
    const el = document.getElementById("all-activity-desk");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, []);

  const handleSelectPartner = useCallback((id: string) => {
    setPartnerId(id);
    setActiveTab("activity");
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (id) {
        url.searchParams.set("partnerId", id);
      } else {
        url.searchParams.delete("partnerId");
      }
      window.history.pushState({ partnerId: id }, "", url.toString());
    }
  }, []);

  const handleClearPartner = useCallback(() => {
    setPartnerId("");
    setBookingId("");
    setCurrencyCode("");
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.delete("partnerId");
      window.history.pushState({ partnerId: "" }, "", url.toString());
    }
  }, []);

  useEffect(() => {
    setActivityPage(1);
  }, [allActivitySearch, activityTypeFilter, activityDatePreset, activityDateFrom, activityDateTo, partnerId,financialPeriodQuery]);

  useEffect(() => {
    if (queryTab === "reviews") {
      setPartnerId("");
      setOverviewTab("reviews");
    } else if (queryTab === "transfers") {
      setActiveTab("all");
      setActivityTypeFilter("PAYMENTS");
    } else if (queryTab === "terms") {
      setActiveTab("terms");
    } else if (queryTab === "balances" || queryTab === "history" || queryTab === "activity" || queryTab === "all" || queryTab === "ledger" || queryTab === "adjustments") {
      setActiveTab("all");
    }
  }, [queryTab]);

  useEffect(() => {
    if (mode === "platform") {
      setPartnerId(queryPartnerId ?? "");
      if (!queryPartnerId) {
        setBookingId("");
        setCurrencyCode("");
      }
    }
  }, [mode, queryPartnerId]);

  useEffect(() => {
    const handlePopState = () => {
      if (typeof window === "undefined") return;
      const currentParams = new URLSearchParams(window.location.search);
      const pId = currentParams.get("partnerId") ?? "";
      if (mode === "platform") {
        setPartnerId(pId);
        if (!pId) {
          setBookingId("");
          setCurrencyCode("");
        }
      }
      const pPeriod = currentParams.get("period");
      const pMonth = currentParams.get("month");
      if (pPeriod === "MONTH" && pMonth) {
        setFinancialPeriodState({ period: "MONTH", month: pMonth });
      } else if (pMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(pMonth)) {
        setFinancialPeriodState({ period: "MONTH", month: pMonth });
      } else if (pPeriod && ["THIS_MONTH", "PREVIOUS_MONTH", "ALL"].includes(pPeriod)) {
        setFinancialPeriodState({ period: pPeriod });
      }
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [mode]);

  // Transfer Filter & Search
  const [transferKindFilter, setTransferKindFilter] = useState<"ALL" | "PAYMENT" | "PAYOUT">("ALL");
  const [transferSearch, setTransferSearch] = useState(queryTransferId);
  const transferSearchTerm = transferSearch.trim();
  const [transferSearchReset, setTransferSearchReset] = useState(0);

  // Ledger Filter & Search
  const [ledgerTypeFilter, setLedgerTypeFilter] = useState<string>("ALL");
  const [ledgerSearch, setLedgerSearch] = useState(queryEntryId);
  const ledgerSearchTerm = ledgerSearch.trim();
  const [ledgerSearchReset, setLedgerSearchReset] = useState(0);

  const [scopeFilter, setScopeFilter] = useState<"ALL" | "UNSETTLED" | "WALLETS">("ALL");
  const partnerLookup = usePagedLookup<Partner>(`/api/platform/partners/lookup?${scopeFilter === "UNSETTLED" ? "debtors=1" : ""}`, partnerSearchQuery, partnerId, mode === "platform", 50, false, 150);
  useEffect(() => { setPartners(partnerLookup.items); }, [partnerLookup.items]);

  const [allPartnersTotal, setAllPartnersTotal] = useState<number>(108);
  useEffect(() => {
    if (scopeFilter === "ALL" && partnerLookup.total) {
      setAllPartnersTotal(partnerLookup.total);
    }
  }, [scopeFilter, partnerLookup.total]);

  const [walletDeficitCount, setWalletDeficitCount] = useState<number>(28);
  useEffect(() => {
    if (mode !== "platform" || partnerId) return;
    fetch("/api/platform/wallet/negative-balances")
      .then((r) => r.json())
      .then((res: { data?: { debtorCount?: number } }) => {
        if (typeof res?.data?.debtorCount === "number") {
          setWalletDeficitCount(res.data.debtorCount);
        }
      })
      .catch(() => {});
  }, [mode, partnerId, financeRevision]);

  useEffect(() => { setTransferSearch(queryTransferId); setLedgerSearch(queryEntryId); }, [queryTransferId, queryEntryId]);

  // Dialog States: Record Transfer Modal
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [kind, setKind] = useState<"PAYMENT" | "PAYOUT">("PAYMENT");
  const [bankEvidence, setBankEvidence] = useState<BankEvidenceSelection>({});
  const [amount, setAmount] = useState("");
  const [currencyCode, setCurrencyCode] = useState("");
  const [bookingId, setBookingId] = useState("");
  const [methodCode, setMethodCode] = useState("");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [transferReceiptFile, setTransferReceiptFile] = useState<File | null>(null);
  const [transferReceiptId, setTransferReceiptId] = useState<string | null>(null);
  const [showEvidenceFields, setShowEvidenceFields] = useState(false);
  const [transferAttempted, setTransferAttempted] = useState(false);
  const [duplicateConflict, setDuplicateConflict] = useState(false);
  const [duplicatesVerified, setDuplicatesVerified] = useState(false);
  const [transferDragOver, setTransferDragOver] = useState(false);
  const transferFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDuplicateConflict(false);
    setDuplicatesVerified(false);
  }, [transferModalOpen, reference]);

  // Dialog States: Reverse Transfer Modal
  const [reverseTransferTarget, setReverseTransferTarget] = useState<Transfer | null>(null);
  const [reverseReason, setReverseReason] = useState("");

  // Dialog States: Manual Adjustment Modal
  const [adjustmentModalOpen, setAdjustmentModalOpen] = useState(false);
  const [adjustmentDirection, setAdjustmentDirection] = useState<"DEBIT_PARTNER" | "CREDIT_PARTNER">("DEBIT_PARTNER");
  const [adjustmentAmount, setAdjustmentAmount] = useState("");
  const [adjustmentCurrency, setAdjustmentCurrency] = useState("USD");
  const [adjustmentBookingId, setAdjustmentBookingId] = useState("");
  const [adjustmentReason, setAdjustmentReason] = useState("");
  useEffect(() => { setBookingId(""); setAdjustmentBookingId(""); }, [partnerId]);
  useEffect(() => { setBookingId(""); setBankEvidence({}); }, [currencyCode]);
  useEffect(() => { setAdjustmentBookingId(""); }, [adjustmentCurrency]);

  // Dialog States: Reverse Adjustment Modal
  const [reverseAdjustmentTarget, setReverseAdjustmentTarget] = useState<Ledger | null>(null);
  const [reverseAdjustmentReason, setReverseAdjustmentReason] = useState("");

  // Global Status & Notification
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Scope Popover State & Filters
  const [partnerSelectorOpen, setPartnerSelectorOpen] = useState(false);

  const [previewReceipt, setPreviewReceipt] = useState<ReceiptPreviewInfo | null>(null);
  const [viewingBooking, setViewingBooking] = useState<{
    id: string;
    ref?: string | null;
    title?: string | null;
    serviceDate?: string | null;
    leadGuest?: string | null;
    pax?: string | null;
  } | null>(null);
  // Platform Overview top navigation tabs
  const [overviewTab, setOverviewTab] = useState<"agencies" | "reviews">("agencies");

  // Negative balances & debtors payload (Platform Overview)
  const [overviewResult, setOverviewResult] = useState<{ period: string; data: FinanceOverview } | null>(null);
  const negativeBalancesData = overviewResult?.period === financialPeriodQuery ? overviewResult.data : null;
  const [negativeBalancesLoading, setNegativeBalancesLoading] = useState(false);
  const overviewRequest = useRef<AbortController | null>(null);

  const [overviewError, setOverviewError] = useState<string | null>(null);
  const overviewBalancesPending = !negativeBalancesData && !overviewError;
  const loadNegativeBalances = useCallback(async () => {
    if (mode !== "platform" || partnerId) return;
    overviewRequest.current?.abort();
    const controller = new AbortController();
    overviewRequest.current = controller;
    setOverviewError(null);
    try {
      setNegativeBalancesLoading(true);
      const res = await fetch(`/api/platform/finance/overview?${financialPeriodQuery}`, { cache: "no-store", signal: controller.signal });
      const payload = await data<FinanceOverview>(res);
      if (!controller.signal.aborted) {
        setOverviewResult({ period: financialPeriodQuery, data: payload });
        setOverviewError(null);
      }
    } catch (cause) {
      if (!controller.signal.aborted) setOverviewError(requestErrorMessage(cause, "Finance overview unavailable."));
    } finally {
      if (overviewRequest.current === controller) {
        overviewRequest.current = null;
        setNegativeBalancesLoading(false);
      }
    }
  }, [mode, partnerId, financialPeriodQuery]);

  useEffect(() => {
    setOverviewError(null);
    void loadNegativeBalances();
    return () => overviewRequest.current?.abort();
  }, [loadNegativeBalances, financeRevision]);

  const debtorPartnerIds = useMemo(() => {
    if (!negativeBalancesData?.debtors) return new Set<string>();
    return new Set(negativeBalancesData.debtors.map((d) => d.partnerId));
  }, [negativeBalancesData]);

  const debtorLiabilityMap = useMemo(() => {
    const map = new Map<string, string>();
    if (negativeBalancesData?.debtors) {
      for (const d of negativeBalancesData.debtors) {
        map.set(
          d.partnerId,
          d.balances
            .filter((b) => Number(b.signedBalance) > 0)
            .map((b) => {
              const num = parseFloat(b.signedBalance);
              const formatted = isNaN(num) ? b.signedBalance : amountFormat.format(num);
              return `${b.currencyCode === "USD" ? "$" : ""}${formatted} ${b.currencyCode}`;
            })
            .join(" · ")
        );
      }
    }
    return map;
  }, [negativeBalancesData]);

  const creditorLiabilityMap = useMemo(() => {
    const map = new Map<string, string>();
    if (negativeBalancesData?.creditors) {
      for (const d of negativeBalancesData.creditors) {
        map.set(
          d.partnerId,
          d.balances
            .filter((b) => Number(b.signedBalance) < 0)
            .map((b) => {
              const num = Math.abs(parseFloat(b.signedBalance));
              const formatted = isNaN(num) ? b.signedBalance : amountFormat.format(num);
              return `${b.currencyCode === "USD" ? "$" : ""}${formatted} ${b.currencyCode}`;
            })
            .join(" · ")
        );
      }
    }
    return map;
  }, [negativeBalancesData]);

  const allLoadedPartnersRef = useRef<readonly Partner[]>([]);
  useEffect(() => {
    if (!partnerSearchQuery.trim() && partnerLookup.items.length > 0) {
      allLoadedPartnersRef.current = partnerLookup.items;
    }
  }, [partnerLookup.items, partnerSearchQuery]);

  const displayedPartners = useMemo(() => {
    const q = partnerSearchQuery.trim().toLowerCase();
    if (!q) {
      return partnerLookup.items;
    }
    const pool = allLoadedPartnersRef.current.length > 0 ? allLoadedPartnersRef.current : partnerLookup.items;
    const localMatches = pool.filter((p) => {
      const legal = p.legalName?.toLowerCase() ?? "";
      const display = p.displayName?.toLowerCase() ?? "";
      const id = p.id?.toLowerCase() ?? "";
      return legal.includes(q) || display.includes(q) || id.includes(q);
    });

    if (!partnerLookup.loading) {
      if (partnerLookup.items.length > 0) {
        return partnerLookup.items;
      }
      return localMatches;
    }
    return localMatches.length > 0 ? localMatches : partnerLookup.items;
  }, [partnerSearchQuery, partnerLookup.items, partnerLookup.loading]);

  const partnerOwedBalances = useMemo(
    () => balances.filter((b) => b.direction === "PARTNER_OWES_FP"),
    [balances],
  );
  const partnerHasDebt = partnerOwedBalances.length > 0;

  // Primary balance and secondary currency selector
  const [selectedCurrencyOverride, setSelectedCurrencyOverride] = useState<string | null>(null);

  const primaryBalance = useMemo<Balance>(() => {
    if (selectedCurrencyOverride) {
      const match = balances.find((b) => b.currencyCode === selectedCurrencyOverride);
      if (match) return match;
    }
    // 1. Prioritize debt if present
    const debt = balances.find((b) => b.direction === "PARTNER_OWES_FP");
    if (debt) return debt;
    // 2. Prioritize USD if present
    const usd = balances.find((b) => b.currencyCode === "USD");
    if (usd) return usd;
    // 3. Prioritize non-settled currency
    const active = balances.find((b) => b.direction !== "SETTLED");
    if (active) return active;
    // 4. Default fallback
    return (
      balances[0] ?? {
        currencyCode: "USD",
        signedBalance: "0.00",
        displayAmount: "0.00",
        direction: "SETTLED" as const,
      }
    );
  }, [balances, selectedCurrencyOverride]);

  const secondaryBalances = useMemo<Balance[]>(() => {
    return balances.filter((b) => b.currencyCode !== primaryBalance.currencyCode);
  }, [balances, primaryBalance]);

  const [showAdvancedAccounting, setShowAdvancedAccounting] = useState(queryTab === "ledger" || queryTab === "adjustments" || Boolean(queryEntryId));
  useEffect(()=>{if(queryTab === "ledger" || queryTab === "adjustments" || queryEntryId)setShowAdvancedAccounting(true);},[queryTab,queryEntryId]);


  const base =
    mode === "partner"
      ? "/api/partner/bookings"
      : partnerId
        ? `/api/platform/finance/partners/${encodeURIComponent(partnerId)}`
        : "";

  currentBase.current = base;
  type HistoryPage<T> = { items: readonly T[]; nextCursor: string | null; total: number };
  type TransferHistoryPage = HistoryPage<Transfer> & { byKind: Record<string, number> };
  type LedgerHistoryPage = HistoryPage<Ledger> & { byType: Record<string, number> };
  type OlderActivity = { scope: string; transfers: readonly Transfer[]; ledger: readonly Ledger[]; transferCursor: string | null; ledgerCursor: string | null };
  const [olderActivity, setOlderActivity] = useState<OlderActivity | null>(null);
  const [loadingOlderActivity, setLoadingOlderActivity] = useState(false);
  const olderActivityRequest = useRef<AbortController | null>(null);
  const transferPages = useCursorPagination(JSON.stringify([base, transferKindFilter, transferSearchTerm,financialPeriodQuery]));
  const ledgerPages = useCursorPagination(JSON.stringify([base, ledgerTypeFilter, ledgerSearchTerm,financialPeriodQuery]));
  const reviewPages = useCursorPagination(JSON.stringify([mode, partnerId]));
  const [historiesLoading, setHistoriesLoading] = useState(false);
  const [historyFailure, setHistoryFailure] = useState<{ key: string; message: string } | null>(null);
  const [loadedHistoryKey, setLoadedHistoryKey] = useState("");
  const [historyRevision, setHistoryRevision] = useState(0);
  const [reviewsLoading, setReviewsLoading] = useState(mode === "platform");
  const historyUrl = (kind: "transfers" | "ledger", cursor?: string) => {
    const endpoint = mode === "partner" ? `${base}/partner-${kind}` : `${base}/${kind}`;
    const pages = kind === "transfers" ? transferPages : ledgerPages;
    cursor ??= pages.cursor ?? undefined;
    const params = new URLSearchParams(financialPeriodQuery);
    params.set("paged","1"); params.set("limit",String(pages.size));
    if (cursor) params.set("cursor", cursor);
    if (kind === "transfers") {
      params.set("locale", locale);
      if (transferKindFilter !== "ALL") params.set("kind", transferKindFilter);
      if (transferSearchTerm) params.set("search", transferSearchTerm);
    } else {
      if (ledgerTypeFilter !== "ALL") params.set("kind", ledgerTypeFilter);
      if (ledgerSearchTerm) params.set("search", ledgerSearchTerm);
    }
    return `${endpoint}?${params}`;
  };

  const transferUrl = historyUrl("transfers");
  const ledgerUrl = historyUrl("ledger");
  const historyKey = `${transferUrl}\n${ledgerUrl}`;
  const currentHistoryKey = useRef(historyKey);
  currentHistoryKey.current = historyKey;
  const historyError = historyFailure?.key === historyKey ? historyFailure.message : null;
  const needsHistory = (activeTab !== "terms" && activeTab !== "requests") || Boolean(queryEntryId || queryTransferId || queryBookingId);

  const activityScope = JSON.stringify([base, financialPeriodQuery, ledgerTypeFilter, ledgerSearchTerm, transferKindFilter, transferSearchTerm]);
  const loadedOlder = olderActivity?.scope === activityScope ? olderActivity : null;
  const nextLedger = loadedHistoryKey === historyKey ? loadedOlder ? loadedOlder.ledgerCursor : ledgerCursor : null;
  const nextTransfer = loadedHistoryKey === historyKey ? loadedOlder ? loadedOlder.transferCursor : transferCursor : null;
  const hasOlderActivity = Boolean(nextLedger || nextTransfer);

  useEffect(() => {
    setOlderActivity(null);
    setLoadingOlderActivity(false);
    return () => {
      olderActivityRequest.current?.abort();
      olderActivityRequest.current = null;
    };
  }, [activityScope]);

  async function loadOlderActivity() {
    if (!base || !hasOlderActivity || historiesLoading || olderActivityRequest.current) return;
    const controller = new AbortController();
    olderActivityRequest.current = controller;
    setLoadingOlderActivity(true);
    try {
      const [nextLedgers, nextTransfers] = await Promise.all([
        nextLedger ? fetch(historyUrl("ledger", nextLedger), { cache: "no-store", signal: controller.signal }).then(data<LedgerHistoryPage>) : null,
        nextTransfer ? fetch(historyUrl("transfers", nextTransfer), { cache: "no-store", signal: controller.signal }).then(data<TransferHistoryPage>) : null,
      ]);
      if (controller.signal.aborted) return;
      const nextLedgerCursor = nextLedgers?.nextCursor ?? null;
      const nextTransferCursor = nextTransfers?.nextCursor ?? null;
      if (nextLedgerCursor && nextLedgerCursor === nextLedger || nextTransferCursor && nextTransferCursor === nextTransfer) {
        throw new Error("The activity history could not be loaded.");
      }
      setOlderActivity({
        scope: activityScope,
        ledger: [...(loadedOlder?.ledger ?? []), ...(nextLedgers?.items ?? [])],
        transfers: [...(loadedOlder?.transfers ?? []), ...(nextTransfers?.items ?? [])],
        ledgerCursor: nextLedgerCursor,
        transferCursor: nextTransferCursor,
      });
    } catch (cause) {
      if (!controller.signal.aborted) toast.error(translateUi(requestErrorMessage(cause, "The activity history could not be loaded.")));
    } finally {
      if (olderActivityRequest.current === controller) {
        olderActivityRequest.current = null;
        setLoadingOlderActivity(false);
      }
    }
  }


  // Load Initial Settings
  useEffect(() => {
    const methodsEndpoint =
      mode === "partner"
        ? "/api/partner/bookings/payment-methods"
        : "/api/platform/finance/payment-methods";

    const controller = new AbortController();
    fetch(`${methodsEndpoint}?${new URLSearchParams({ locale })}`, { cache: "no-store", signal: controller.signal })
      .then(data<readonly Method[]>)
      .then((loadedMethods) => {
        setMethods(loadedMethods);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(requestErrorMessage(cause, "Unable to load finance settings."));
      });
    return () => controller.abort();
  }, [mode, locale]);

  useEffect(() => {
    const sequence = ++reviewSequence.current;
    setReviews([]); setReviewCursor(null); setReviewTotal(0); setFinancialProcessing(null); setReviewError("");
    if (mode !== "platform") { setReviewsLoading(false); return; }
    setReviewsLoading(true);
    const query = new URLSearchParams({ paged: "1", limit: String(reviewPages.size) });
    if (partnerId) query.set("partnerCompanyId", partnerId);
    if (queryBookingId) query.set("bookingId", queryBookingId);
    if (reviewPages.cursor) query.set("cursor", reviewPages.cursor);
    void fetch(`/api/platform/bookings/financial-reviews?${query.toString()}`,
      { cache: "no-store" }).then(data<ReviewPage>).then((page) => {
        if (sequence !== reviewSequence.current) return;
        setReviews(page.items); setReviewCursor(page.nextCursor); setReviewTotal(page.total);
        setFinancialProcessing(page.processing ?? null);
      }).catch((cause: unknown) => { if (sequence === reviewSequence.current)
        setReviewError(requestErrorMessage(cause, "Unable to load financial reviews.")); }).finally(() => { if (sequence === reviewSequence.current) setReviewsLoading(false); });
    return () => { reviewSequence.current++; };
  }, [mode, partnerId, queryBookingId, financeRevision, reviewPages.cursor, reviewPages.size]);



  // Reload Partner Finance Data
  const reload = useCallback(async () => {
    if (!base) return;
    olderActivityRequest.current?.abort();
    setOlderActivity(null);
    const sequence = ++historySequence.current;
    const isCurrent = () => sequence === historySequence.current && currentBase.current === base && currentHistoryKey.current === historyKey;
    const balancesRequest = fetch(mode === "partner" ? `${base}/partner-balances` : `${base}/balances`, { cache: "no-store" })
      .then(data<readonly Balance[]>).then(balances => {
        if (isCurrent()) { setBalances(balances); setBalancesReady(true); setBalanceError(null); }
      }).catch(cause => {
        if (isCurrent()) setBalanceError(requestErrorMessage(cause, "Unable to load Partner finance."));
      });
    const duesRequest = fetch(`${base}/dues`, { cache: "no-store" }).then(data<readonly Due[]>).then(dues => {
      if (isCurrent()) setPartnerDues(dues);
    }).catch(() => {});
    try {
      const [loadedTransfers, loadedLedger] = await Promise.all([
        fetch(historyUrl("transfers"), {
          cache: "no-store",
        }).then(data<TransferHistoryPage>),
        fetch(historyUrl("ledger"), {
          cache: "no-store",
        }).then(data<LedgerHistoryPage>),
      ]);
      if (!isCurrent()) return;
      setTransfers(loadedTransfers.items); setTransferCursor(loadedTransfers.nextCursor);
      setTransferCounts(loadedTransfers.byKind);
      setLedger(loadedLedger.items); setLedgerCursor(loadedLedger.nextCursor);
      setLedgerCounts(loadedLedger.byType);
      setLoadedHistoryKey(historyKey); setHistoryFailure(null);
      setFinanceRevision((value) => value + 1);
    } catch (cause: unknown) {
      if (sequence === historySequence.current && currentBase.current === base && currentHistoryKey.current === historyKey) {
        setError(requestErrorMessage(cause, "Saved operation may already exist. Reload Finance before retrying."));
      }
    } finally {
      await Promise.all([balancesRequest, duesRequest]);
    }
  }, [base, mode, partnerId, transferKindFilter, transferSearchTerm,
    ledgerTypeFilter, ledgerSearchTerm, transferPages.cursor, transferPages.size, ledgerPages.cursor, ledgerPages.size, financialPeriodQuery, historyKey]);

  // Silent Smart-Sync: background reconciliation without UI flashing or input disruption
  const isSyncingRef = useRef(false);
  const [isSyncing, setIsSyncing] = useState(false);

  const silentReconcile = useCallback(async () => {
    if (typeof document === "undefined" || document.visibilityState !== "visible") return;
    if (transferModalOpen || adjustmentModalOpen || reverseTransferTarget || reverseAdjustmentTarget || posting.current || historiesLoading) return;
    if (!base) { void loadNegativeBalances(); return; }
    if (isSyncingRef.current) return;

    isSyncingRef.current = true;
    setIsSyncing(true);
    const sequence = historySequence.current;

    try {
      const [loadedBalances, loadedTransfers, loadedLedger] = await Promise.allSettled([
        fetch(mode === "partner" ? `${base}/partner-balances` : `${base}/balances`, {
          cache: "no-store",
        }).then(data<readonly Balance[]>),
        needsHistory ? fetch(transferUrl, {
          cache: "no-store",
        }).then(data<TransferHistoryPage>) : null,
        needsHistory ? fetch(ledgerUrl, {
          cache: "no-store",
        }).then(data<LedgerHistoryPage>) : null,
      ]);

      if (sequence !== historySequence.current || currentBase.current !== base || currentHistoryKey.current !== historyKey) return;

      if (loadedBalances.status === "fulfilled") {
        setBalances(prev => JSON.stringify(prev) === JSON.stringify(loadedBalances.value) ? prev : loadedBalances.value);
        setBalancesReady(true);
        setBalanceError(null);
      } else {
        setBalanceError(requestErrorMessage(loadedBalances.reason, "Unable to load Partner finance."));
      }

      if (loadedTransfers.status === "fulfilled" && loadedLedger.status === "fulfilled") {
        const transferPage = loadedTransfers.value, ledgerPage = loadedLedger.value;
        if (!transferPage || !ledgerPage) return;
        setTransfers(prev => JSON.stringify(prev) === JSON.stringify(transferPage.items) ? prev : transferPage.items);
        setTransferCursor(transferPage.nextCursor);
        setTransferCounts(transferPage.byKind);
        setLedger(prev => JSON.stringify(prev) === JSON.stringify(ledgerPage.items) ? prev : ledgerPage.items);
        setLedgerCursor(ledgerPage.nextCursor);
        setLedgerCounts(ledgerPage.byType);
        setLoadedHistoryKey(historyKey);
        setHistoryFailure(null);
      } else {
        const failure = loadedTransfers.status === "rejected" ? loadedTransfers.reason : loadedLedger.status === "rejected" ? loadedLedger.reason : null;
        setHistoryFailure({ key: historyKey, message: requestErrorMessage(failure, "Unable to load finance history.") });
      }
    } finally {
      isSyncingRef.current = false;
      setIsSyncing(false);
    }
  }, [
    base,
    mode,
    transferModalOpen,
    adjustmentModalOpen,
    reverseTransferTarget,
    reverseAdjustmentTarget,
    loadNegativeBalances,
    historiesLoading, needsHistory, historyKey, transferUrl, ledgerUrl,
  ]);

  // Hook up event listeners: focus, visibilitychange, BroadcastChannel, and in-window events
  useEffect(() => {
    let scheduled: number;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      window.clearTimeout(scheduled);
      scheduled = window.setTimeout(() => void silentReconcile(), 150);
    };
    const interval = window.setInterval(refresh, 60000);
    const events = ["focus", "online", "finance:updated", "wallet:updated", "booking:updated"];
    for (const event of events) window.addEventListener(event, refresh);
    document.addEventListener("visibilitychange", refresh);

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        channel = new BroadcastChannel("fp_finance_sync");
        channel.onmessage = refresh;
      } catch {
        channel = null;
      }
    }

    return () => {
      clearInterval(interval);
      window.clearTimeout(scheduled);
      for (const event of events) window.removeEventListener(event, refresh);
      document.removeEventListener("visibilitychange", refresh);
      if (channel) {
        channel.close();
      }
    };
  }, [silentReconcile]);

  useEffect(() => {
    setBalances([]); setBalancesReady(false); setBalanceError(null);
    setTransferModalOpen(false); setAdjustmentModalOpen(false);
    if (!base) {
      setBalances([]);
      setTransfers([]);
      setLedger([]);
      setTransferCursor(null); setLedgerCursor(null);
      setTransferCounts({}); setLedgerCounts({});
      return;
    }
  }, [base]);

  useEffect(() => {
    if (!base) return;
    const controller = new AbortController();
    void fetch(mode === "partner" ? `${base}/partner-balances` : `${base}/balances`, {
      cache: "no-store", signal: controller.signal,
    }).then(data<readonly Balance[]>).then((balances) => {
      if (!controller.signal.aborted) {
        setBalances(balances); setBalancesReady(true); setBalanceError(null);
      }
    })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setBalanceError(requestErrorMessage(cause, "Unable to load Partner finance."));
      });
    return () => controller.abort();
  }, [base, mode, balanceRevision]);

  useEffect(() => {
    if (!base || !needsHistory) {
      setHistoriesLoading(false);
      return;
    }
    let active = true;
    const controller = new AbortController();
    const sequence = ++historySequence.current;
    setHistoriesLoading(true);
    setHistoryFailure(null);
    void Promise.all([
      fetch(transferUrl, { cache: "no-store", signal: controller.signal }).then(data<TransferHistoryPage>),
      fetch(ledgerUrl, { cache: "no-store", signal: controller.signal }).then(data<LedgerHistoryPage>),
    ]).then(([transferPage, ledgerPage]) => {
      if (!active || sequence !== historySequence.current) return;
      setTransfers(transferPage.items); setTransferCursor(transferPage.nextCursor);
      setTransferCounts(transferPage.byKind);
      setLedger(ledgerPage.items); setLedgerCursor(ledgerPage.nextCursor);
      setLedgerCounts(ledgerPage.byType);
      setLoadedHistoryKey(historyKey);
    }).catch((cause: unknown) => {
      if (active && sequence === historySequence.current)
        setHistoryFailure({ key: historyKey, message: requestErrorMessage(cause, "Unable to load finance history.") });
    }).finally(() => { if (active && sequence === historySequence.current) setHistoriesLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [base, needsHistory, transferUrl, ledgerUrl, historyKey, historyRevision]);

  // Selected Partner Info
  const selectedPartner = useMemo(
    () => (partnerLookup.selected?.id === partnerId ? partnerLookup.selected : partners.find((p) => p.id === partnerId)) ?? null,
    [partners, partnerId, partnerLookup.selected],
  );

  // Filtered Partners for Selector
  const filteredPartners = partnerLookup.selected && !partnerLookup.items.some(p => p.id === partnerLookup.selected?.id) ? [partnerLookup.selected, ...partnerLookup.items] : partnerLookup.items;

  // Available Methods based on Kind
  const availableMethods = useMemo(
    () =>
      methods.filter(
        (method) =>
          method.isActive &&
          (kind === "PAYMENT" ? method.forPartnerPayment : method.forPartnerPayout),
      ),
    [methods, kind],
  );
  const chosenMethod = useMemo(
    () => availableMethods.find((method) => method.code === methodCode),
    [availableMethods, methodCode],
  );

  // Currencies eligible for selected kind (prioritizing active balances, with standard fallbacks)
  const eligibleCurrencies = useMemo(() => {
    const list: Balance[] = [...balances];
    const standardCodes = ["USD", "EUR", "GBP", "EGP"];
    for (const code of standardCodes) {
      if (!list.some((b) => b.currencyCode === code)) {
        list.push({
          currencyCode: code,
          signedBalance: "0.00",
          displayAmount: "0.00",
          direction: "SETTLED",
        });
      }
    }
    return list.sort((a, b) => {
      const aMatches = kind === "PAYMENT" ? a.direction === "PARTNER_OWES_FP" : a.direction === "FP_OWES_PARTNER";
      const bMatches = kind === "PAYMENT" ? b.direction === "PARTNER_OWES_FP" : b.direction === "FP_OWES_PARTNER";
      if (aMatches && !bMatches) return -1;
      if (!aMatches && bMatches) return 1;
      return a.currencyCode.localeCompare(b.currencyCode);
    });
  }, [balances, kind]);

  // Partner specific reviews (or all reviews when in platform overview)
  const partnerReviews = useMemo(
    () => (partnerId ? reviews.filter((review) => review.booking.partnerCompanyId === partnerId) : reviews),
    [reviews, partnerId],
  );

  const matchingDue = useMemo(() => {
    return partnerDues.find((d) => d.currencyCode === primaryBalance.currencyCode);
  }, [partnerDues, primaryBalance.currencyCode]);

  const heroKpis = useMemo(() => {
    const overdueDays = matchingDue?.items?.find((i) => i.daysOverdue > 0)?.daysOverdue ?? 0;
    return resolveFinanceBalanceKpis({
      direction: primaryBalance.direction,
      displayAmount: primaryBalance.displayAmount,
      currencyCode: primaryBalance.currencyCode,
      role: mode === "partner" ? "partner" : "admin",
      eligibleCredit: primaryBalance.eligibleCredit,
      unavailableNetCredit: primaryBalance.unavailableNetCredit,
      reviewCount: partnerReviews.length,
      termsSummary: "Monthly Wallet settlement",
      overdueAmount: matchingDue?.overdueAmount,
      dueNowAmount: matchingDue?.amountDue,
      daysOverdue: overdueDays,
    });
  }, [primaryBalance, mode, partnerReviews.length, matchingDue]);

  // Stable reference records for activity feed
  const stableTransfers = useStableRecords(transfers);
  const stableLedger = useStableRecords(ledger);

  // Deduplicated combined activities for "All Activity"
  const allActivities = useMemo<ActivityItem[]>(() => {
    const transferRecords = new Map([...(loadedOlder?.transfers ?? []), ...stableTransfers].map(record => [record.id, record]));
    const ledgerRecords = new Map([...(loadedOlder?.ledger ?? []), ...stableLedger].map(record => [record.id, record]));
    const transferItems: ActivityItem[] = Array.from(transferRecords.values(), (t) =>
      createTransferActivityItem(t, translateUi)
    );

    const ledgerItems: ActivityItem[] = [];
    for (const l of ledgerRecords.values()) {
      if (l.sourceEntityId && transferRecords.has(l.sourceEntityId)) continue;
      ledgerItems.push(createLedgerActivityItem(l, translateUi));
    }

    return [...transferItems, ...ledgerItems].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    );
  }, [stableTransfers, stableLedger, translateUi, loadedOlder]);

  const filteredAllActivities = useMemo(() => {
    let result = allActivities;

    // 1. Text Search Filter
    const term = allActivitySearch.trim().toLowerCase();
    if (term) {
      result = result.filter((a) =>
        a.title.toLowerCase().includes(term) ||
        (a.productName && a.productName.toLowerCase().includes(term)) ||
        (a.paxSummary && a.paxSummary.toLowerCase().includes(term)) ||
        (a.timeSlot && a.timeSlot.toLowerCase().includes(term)) ||
        (a.leadGuestName && a.leadGuestName.toLowerCase().includes(term)) ||
        (a.memo && a.memo.toLowerCase().includes(term)) ||
        (a.reference && a.reference.toLowerCase().includes(term)) ||
        (a.bookingRef && a.bookingRef.toLowerCase().includes(term)) ||
        a.id.toLowerCase().includes(term) ||
        a.currencyCode.toLowerCase().includes(term)
      );
    }

    // 2. Activity / Event Type Filter
    if (activityTypeFilter === "CHARGES") {
      result = result.filter(item => item.category === "ACCRUAL" && item.isDebtIncrease && !item.isReversed && !isCollectionActivity(item));
    } else if (activityTypeFilter === "COLLECTIONS") {
      result = result.filter(isCollectionActivity);
    } else if (activityTypeFilter === "PAYMENTS") {
      result = result.filter((a) => a.sourceType === "TRANSFER" || a.category === "PAYMENT" || a.category === "PAYOUT" || Boolean(a.rawTransfer) || (a.category === "WALLET_SYNC" && (a.rawLedger?.type === "WALLET_SETTLEMENT" || a.rawLedger?.type === "FINANCE_WITHDRAWAL")));
    } else if (activityTypeFilter === "ADJUSTMENTS") {
      result = result.filter((a) => a.category === "ADJUSTMENT" || a.category === "REVERSAL" || a.isReversed || a.category === "WALLET_SYNC");
    }

    // Dates are filtered by the server before pagination.
    return result;
  }, [allActivities, allActivitySearch, activityTypeFilter, activityDatePreset, activityDateFrom, activityDateTo]);

  const totalActivityPages = Math.max(1, Math.ceil(filteredAllActivities.length / activityPageSize));
  const paginatedActivities = useMemo(() => {
    const start = (activityPage - 1) * activityPageSize;
    return filteredAllActivities.slice(start, start + activityPageSize);
  }, [filteredAllActivities, activityPage, activityPageSize]);

  // Deep-link auto-selection: open matching drawer when queryEntryId or queryTransferId is present
  const deepLinkHandled = useRef<string | null>(null);
  useEffect(() => {
    const targetId = queryEntryId || queryTransferId;
    if (!targetId || selectedRecord || deepLinkHandled.current === targetId) return;

    if (queryEntryId) {
      const match = allActivities.find((a) => a.id === queryEntryId || a.rawLedger?.id === queryEntryId);
      if (match) {
        deepLinkHandled.current = targetId;
        setSelectedRecord(match);
        return;
      }
      const rawMatch = ledger.find((l) => l.id === queryEntryId);
      if (rawMatch) {
        deepLinkHandled.current = targetId;
        setSelectedRecord(createLedgerActivityItem(rawMatch, translateUi));
        return;
      }
    } else if (queryTransferId) {
      const match = allActivities.find((a) => a.id === queryTransferId || a.rawTransfer?.id === queryTransferId);
      if (match) {
        deepLinkHandled.current = targetId;
        setSelectedRecord(match);
        return;
      }
      const rawMatch = transfers.find((t) => t.id === queryTransferId);
      if (rawMatch) {
        deepLinkHandled.current = targetId;
        setSelectedRecord(createTransferActivityItem(rawMatch, translateUi));
        return;
      }
    }

    if (!base) return;

    let cancelled = false;
    const fetchTargetRecord = async () => {
      try {
        if (queryEntryId) {
          const endpoint = mode === "partner" ? `${base}/partner-ledger` : `${base}/ledger`;
          const singleRes = await fetch(`${endpoint}/${encodeURIComponent(queryEntryId)}`, { cache: "no-store" });
          if (singleRes.ok) {
            const raw = (await singleRes.json()) as Ledger;
            if (!cancelled && raw?.id) {
              deepLinkHandled.current = targetId;
              setSelectedRecord(createLedgerActivityItem(raw, translateUi));
              return;
            }
          }
          const res = await fetch(`${endpoint}?paged=1&limit=1&search=${encodeURIComponent(queryEntryId)}`, { cache: "no-store" });
          if (!res.ok) return;
          const data = (await res.json()) as { items?: readonly Ledger[] };
          if (!cancelled && data.items && data.items.length > 0) {
            deepLinkHandled.current = targetId;
            setSelectedRecord(createLedgerActivityItem(data.items[0]!, translateUi));
          }
        } else if (queryTransferId) {
          const endpoint = mode === "partner" ? `${base}/partner-transfers` : `${base}/transfers`;
          const singleRes = await fetch(`${endpoint}/${encodeURIComponent(queryTransferId)}`, { cache: "no-store" });
          if (singleRes.ok) {
            const raw = (await singleRes.json()) as Transfer;
            if (!cancelled && raw?.id) {
              deepLinkHandled.current = targetId;
              setSelectedRecord(createTransferActivityItem(raw, translateUi));
              return;
            }
          }
          const res = await fetch(`${endpoint}?paged=1&limit=1&search=${encodeURIComponent(queryTransferId)}`, { cache: "no-store" });
          if (!res.ok) return;
          const data = (await res.json()) as { items?: readonly Transfer[] };
          if (!cancelled && data.items && data.items.length > 0) {
            deepLinkHandled.current = targetId;
            setSelectedRecord(createTransferActivityItem(data.items[0]!, translateUi));
          }
        }
      } catch {
        // Silently ignore network failures on deep link lookup
      }
    };

    void fetchTargetRecord();
    return () => {
      cancelled = true;
    };
  }, [queryEntryId, queryTransferId, allActivities, ledger, transfers, selectedRecord, translateUi]);

  // Post Money Transfer
  async function handleRecordTransfer(e?: FormEvent, overrideDuplicates?: boolean) {
    if (e && typeof e.preventDefault === "function") e.preventDefault();
    if (mode !== "platform" || !base || posting.current) return;

    setTransferAttempted(true);

    const chosen = methods.find((method) => method.code === methodCode);
    const parsedAmount = Number(amount);
    const isAmountValid = Boolean(amount.trim() && !isNaN(parsedAmount) && parsedAmount > 0);
    const isCurrencyValid = Boolean(currencyCode);
    const isMethodValid = Boolean(methodCode);
    const isRefValid = !chosen?.requiresReference || Boolean(reference.trim());
    const isReceiptValid = !chosen?.requiresReceipt || Boolean(transferReceiptFile);

    if (!isCurrencyValid || !isAmountValid || !isMethodValid || !isRefValid || !isReceiptValid) {
      if (!isCurrencyValid) {
        toast.error(translateUi("Please select a currency."));
      } else if (!isAmountValid) {
        toast.error(translateUi("Please enter an amount greater than 0.00."));
      } else if (!isMethodValid) {
        toast.error(translateUi("Please choose a payment method."));
      } else if (!isRefValid) {
        toast.error(translateUi("Payment reference is required for this method."));
      } else if (!isReceiptValid) {
        toast.error(translateUi("Receipt proof (bank slip/document) is mandatory."));
      }
      return;
    }

    posting.current = true;
    setBusy(true);

    const isVerified = overrideDuplicates ?? duplicatesVerified;
    const finalSeparateNote = isVerified
      ? (bankEvidence.separatePaymentNote || (note.trim().length >= 10 ? note.trim() : "Distinct bank transfer verified by administrator"))
      : (bankEvidence.separatePaymentNote || (note.trim().length >= 10 ? note.trim() : undefined));

    try {
      let uploadedId = transferReceiptId;
      if (transferReceiptFile && !uploadedId) {
        const uploaded = await fetch(`${base}/receipts`, { method: "POST",
          headers: { "content-type": transferReceiptFile.type,
            "x-file-name": encodeURIComponent(transferReceiptFile.name) },
          body: transferReceiptFile }).then(data<{ id: string }>);
        uploadedId = uploaded.id; setTransferReceiptId(uploaded.id);
      }
      await fetch(`${base}/transfers`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(transferRequest.current.prepare(base, {
          bookingId: bookingId || null,
          kind,
          amount: amount.trim(),
          currencyCode,
          methodCode,
          reference: reference.trim() || null,
          note: note.trim() || null,
          receiptId: uploadedId,
          ...(bankEvidence.paymentEvidenceId ? { paymentEvidenceId: bankEvidence.paymentEvidenceId } : {}),
          ...(bankEvidence.bankReceivedAmount ? { bankReceivedAmount: bankEvidence.bankReceivedAmount } : {}),
          ...(finalSeparateNote ? { separatePaymentNote: finalSeparateNote } : {}),
          ...(isVerified ? { duplicatesVerified: true } : {}),
        }, true)),
      }).then(data<Transfer>);

      transferRequest.current.clear();
      if (currentBase.current !== base) return;

      setAmount("");
      setReference("");
      setNote("");
      setTransferReceiptFile(null); setTransferReceiptId(null);
      setDuplicateConflict(false);
      setDuplicatesVerified(false);
      setTransferModalOpen(false);
      await reload();
      broadcastFinanceUpdated();
      toast.success(
        translateUi(
          kind === "PAYMENT"
            ? "Partner payment posted successfully to the immutable ledger."
            : "Partner payout posted successfully to the immutable ledger."
        )
      );
    } catch (cause) {
      const msg = requestErrorMessage(cause, "Unable to record transfer.");
      toast.error(msg);
      if (
        msg.includes("Matching payment evidence already exists") ||
        msg.includes("separate bank payment") ||
        msg.includes("same receipt twice") ||
        msg.includes("PARTNER_TRANSFER_CONFLICT")
      ) {
        setDuplicateConflict(true);
      }
    } finally {
      posting.current = false;
      setBusy(false);
    }
  }

  // Reverse Transfer
  async function handleReverseTransfer() {
    if (!reverseTransferTarget || !reverseReason.trim()) return;
    setBusy(true);
    setError(null);

    try {
      await fetch(
        `/api/platform/finance/transfers/${encodeURIComponent(reverseTransferTarget.id)}/reverse`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ reason: reverseReason.trim() }),
        },
      ).then(data<Ledger>);

      setReverseTransferTarget(null);
      setReverseReason("");
      await reload();
      broadcastFinanceUpdated();
      toast.success(
        reverseTransferTarget.kind === "PAYMENT"
          ? translateUi("Payment reversed and deducted from wallet.")
          : translateUi("Payout reversed by a compensating ledger entry.")
      );
    } catch (cause) {
      const msg = requestErrorMessage(cause, "Unable to reverse transfer.");
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  // Post Manual Adjustment
  async function handleRecordAdjustment(e: FormEvent) {
    e.preventDefault();
    if (mode !== "platform" || !base || posting.current) return;
    posting.current = true;
    setBusy(true);
    setError(null);

    try {
      await fetch(`${base}/adjustments`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(adjustmentRequest.current.prepare(base, {
          bookingId: adjustmentBookingId || null,
          currencyCode: adjustmentCurrency.trim().toUpperCase(),
          direction: adjustmentDirection,
          amount: adjustmentAmount.trim(),
          reason: adjustmentReason.trim(),
        })),
      }).then(data<Ledger>);

      adjustmentRequest.current.clear();
      if (currentBase.current !== base) return;

      setAdjustmentAmount("");
      setAdjustmentReason("");
      setAdjustmentModalOpen(false);
      await reload();
      broadcastFinanceUpdated();
      toast.success(translateUi("Manual financial adjustment posted as an immutable ledger entry."));
    } catch (cause) {
      const msg = requestErrorMessage(cause, "Unable to post adjustment.");
      toast.error(msg);
    } finally {
      posting.current = false;
      setBusy(false);
    }
  }

  // Reverse Adjustment
  async function handleReverseAdjustment() {
    if (!reverseAdjustmentTarget || !reverseAdjustmentReason.trim()) return;
    setBusy(true);
    setError(null);

    try {
      await fetch(
        `/api/platform/finance/adjustments/${encodeURIComponent(reverseAdjustmentTarget.id)}/reverse`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ reason: reverseAdjustmentReason.trim() }),
        },
      ).then(data<Ledger>);

      setReverseAdjustmentTarget(null);
      setReverseAdjustmentReason("");
      await reload();
      broadcastFinanceUpdated();
      toast.success(translateUi("Manual adjustment reversed by a separate balancing ledger entry."));
    } catch (cause) {
      const msg = requestErrorMessage(cause, "Unable to reverse adjustment.");
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  const [isSweeping, setIsSweeping] = useState(false);

  const handleSweepAllCredits = useCallback(async () => {
    setIsSweeping(true);
    try {
      const res = await fetch("/api/platform/finance/sweep-credits", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(sweepRequest.current.prepare("all-credits", {})),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || translateUi("Failed to sweep commercial credits."));
      }
      const json = await res.json();
      sweepRequest.current.clear();
      const count = json.data?.partnersSweptCount ?? 0;
      const total = json.data?.totalSweptUsd ?? "0.00";
      toast.success(translateUi("Successfully swept credits: {count} partner(s) settled, ${total} USD transferred to liquid wallets.", { count, total }));
      if (json.data?.failures?.length || json.data?.details?.some((row: { skipped?: unknown[] }) => row.skipped?.length)) toast.warning(translateUi("Some credits were not eligible to transfer. Reserved, disputed, unverified or restricted funds remain unchanged."));
      await Promise.all([loadNegativeBalances(), reload()]);
      broadcastFinanceUpdated();
    } catch (cause) {
      toast.error(requestErrorMessage(cause, "Failed to sweep commercial credits."));
    } finally {
      setIsSweeping(false);
    }
  }, [loadNegativeBalances, reload]);

  const handleSweepPartnerCredits = useCallback(async (targetPartnerId: string) => {
    setIsSweeping(true);
    try {
      const res = await fetch(`/api/platform/finance/partners/${encodeURIComponent(targetPartnerId)}/sweep-credits`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(sweepRequest.current.prepare(`partner-credits:${targetPartnerId}`, {})),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || translateUi("Failed to sweep partner commercial credit."));
      }
      const json = await res.json();
      const total = json.data?.totalSweptUsd ?? "0.00";
      toast.success(translateUi("Commercial credit of ${total} USD successfully transferred to partner wallet.", { total }));
      if (json.data?.skipped?.length) toast.warning(translateUi("Some credits were not eligible to transfer. Reserved, disputed, unverified or restricted funds remain unchanged."));
      sweepRequest.current.clear();
      await Promise.all([loadNegativeBalances(), reload()]);
      broadcastFinanceUpdated();
    } catch (cause) {
      toast.error(requestErrorMessage(cause, "Failed to sweep partner commercial credit."));
    } finally {
      setIsSweeping(false);
    }
  }, [loadNegativeBalances, reload]);

  function openTransfer(balance?: Balance) {
    setBankEvidence({});
    if (!balancesReady || busy) return;
    const transferKind = "PAYMENT" as const;
    setKind(transferKind);
    setCurrencyCode(balance?.currencyCode ?? balances.find((item) => item.direction === "PARTNER_OWES_FP")?.currencyCode ?? "USD");
    setAmount(balance?.direction === "PARTNER_OWES_FP" ? balance.displayAmount : ""); setReference(""); setNote(""); setBookingId("");
    setTransferAttempted(false); setTransferDragOver(false);
    setMethodCode(methods.find((method) => method.isActive && (transferKind === "PAYMENT" ? method.forPartnerPayment : method.forPartnerPayout))?.code ?? "");
    setTransferModalOpen(true);
  }

  function openAdjustment(currency = "USD") {
    if (!balancesReady || busy) return;
    setAdjustmentAmount("");
    setAdjustmentReason("");
    setAdjustmentCurrency(currency);
    setAdjustmentModalOpen(true);
  }

  const renderAllActivityRow = useCallback((item: ActivityItem) => {
    const isReversed = item.isReversed;

    const displayMemo = (() => {
      if (item.rawTransfer?.walletCredited) return item.memo || translateUi("Verified payment added to Wallet. Monthly Finance settles at month-end.");
      if (item.rawLedger?.type === "MONTHLY_WALLET_TRANSFER") {
        return translateUi("Unpaid tour debt automatically consolidated into Wallet at month close.");
      }
      if (!item.memo) {
        if (item.category === "WALLET_SYNC") {
          if (item.title.toLowerCase().includes("bank") || item.rawLedger?.type === "FINANCE_WITHDRAWAL") {
            return translateUi("Funds sent to partner bank account via wire transfer.");
          }
          if ((!item.rawTransfer?.walletCredited && item.title.toLowerCase().includes("payment")) || item.rawLedger?.type === "WALLET_SETTLEMENT") {
            return translateUi("Booking fee settled using partner wallet balance.");
          }
          return translateUi("Tour revenue automatically moved to your spendable wallet.");
        }
        return null;
      }
      let m = item.memo.trim();
      const lower = m.toLowerCase();

      // Technical boilerplates that are noisy/redundant
      if (lower.startsWith("b2b entitlement for")) return null;
      if (lower.startsWith("actual fp customer collection applied")) return null;
      if (lower.startsWith("fp customer collection above")) return null;
      if (lower.startsWith("finance for ") && lower.includes("transferred to wallet")) {
        return translateUi("Consolidated monthly debt transferred to Wallet.");
      }

      // Clean up robotic sweep / payout strings
      if (lower.startsWith("1-click sweep") || lower.includes("commercial credit transferred")) {
        return translateUi("Tour revenue automatically moved to your spendable wallet.");
      }
      if (lower === "finance credit allocated to wallet or offline payout") {
        return item.title.toLowerCase().includes("bank")
          ? translateUi("Funds sent to partner bank account via wire transfer.")
          : translateUi("Tour revenue automatically moved to your spendable wallet.");
      }
      if (lower.startsWith("wallet-funded portion of the recognized")) {
        return translateUi("Booking fee settled using partner wallet balance.");
      }
      if (lower.startsWith("settlement balance correction for")) {
        return translateUi("Previous booking fee cancelled and credited back.");
      }

      // Filter out test spam memos (e.g. "approveddd", "asdf", "test 1")
      if (/^(approved+|asdf+|test\d*|qwer+|zxcv+|none|ok+)$/i.test(m)) {
        return null;
      }

      // Strip redundant product name when it repeats what is shown in Column 3
      if (item.productName) {
        const prodLower = item.productName.toLowerCase().trim();
        if (lower === prodLower) return null;
        if (lower.startsWith(prodLower)) {
          m = m.slice(item.productName.length).replace(/^[\s|\-:]+/, "").trim();
        }
      }

      // Remove redundant pax segments (e.g. "| 6 Pax" or "6 Pax") since pax summary is in Column 3
      m = m.replace(/\|\s*\d+\s*(?:Pax|pax)\b/gi, "").trim();
      m = m.replace(/^[|\s-]+|[|\s-]+$/g, "").trim();

      // Remove redundant booking reference since it's already shown as a badge
      if (item.bookingRef) {
        m = m.replace(new RegExp(item.bookingRef, "gi"), "").trim();
        m = m.replace(/^[|\s-]+|[|\s-]+$/g, "").trim();
      }

      return m.length > 0 ? m : null;
    })();

    const rowType = (() => {
      if (item.category === "WALLET_SYNC") {
        return "WALLET_SYNC" as const;
      }
      if (item.sourceType === "TRANSFER" || item.category === "PAYMENT" || item.category === "PAYOUT" || Boolean(item.rawTransfer)) {
        return "PAYMENT" as const;
      }
      if (item.rawLedger?.type === "COLLECTION_RECONCILIATION") {
        return "ADJUSTMENT" as const;
      }
      if (item.category === "REVERSAL" || item.category === "ADJUSTMENT" || item.isReversed) {
        return "ADJUSTMENT" as const;
      }
      if (
        (!item.isDebtIncrease && item.category === "ACCRUAL") ||
        item.title.toLowerCase().includes("collection") ||
        item.memo?.toLowerCase().includes("cash collection") ||
        item.memo?.toLowerCase().includes("driver cash")
      ) {
        return "COLLECTION" as const;
      }
      return "CHARGE" as const;
    })();

    return (
      <tr
        key={`${item.sourceType}-${item.id}`}
        tabIndex={0}
        role="button"
        onClick={() => setSelectedRecord(item)}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setSelectedRecord(item);
          }
        }}
        className="hover:bg-muted/40 transition-colors group cursor-pointer focus:outline-hidden focus:bg-muted/50"
      >
          {/* Col 1: Date & Time */}
          <td className="py-3 px-4 whitespace-nowrap align-top">
            <div className="font-mono text-xs font-semibold text-foreground">
              {formatDate(item.date)}
            </div>
            <div className="font-mono text-[11px] text-muted-foreground">
              {formatTime(item.date)}
            </div>
          </td>

          {/* Col 2: Event / Title & Type */}
          <td className="py-3 px-4 align-top">
            <div className="flex items-start gap-2.5">
              <div className={cn(
                "grid size-8 place-items-center rounded-lg shrink-0 mt-0.5 shadow-2xs font-bold",
                rowType === "CHARGE" && "bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20",
                rowType === "COLLECTION" && (
                  item.isDebtIncrease
                    ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20"
                    : "bg-teal-500/10 text-teal-600 dark:text-teal-400 border border-teal-500/20"
                ),
                rowType === "PAYMENT" && "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20",
                rowType === "ADJUSTMENT" && "bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20",
                rowType === "WALLET_SYNC" && "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20"
              )}>
                {rowType === "CHARGE" && <Ticket className="size-4" />}
                {rowType === "COLLECTION" && (item.isDebtIncrease ? <RotateCcw className="size-4" /> : <Coins className="size-4" />)}
                {rowType === "PAYMENT" && (item.category === "PAYOUT" ? <ArrowUpRight className="size-4" /> : <Building2 className="size-4" />)}
                {rowType === "ADJUSTMENT" && (item.category === "REVERSAL" ? <RotateCcw className="size-4" /> : <Scale className="size-4" />)}
                {rowType === "WALLET_SYNC" && <Wallet className="size-4" />}
              </div>

              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-bold text-xs text-foreground">
                    {item.title}
                  </span>

                  {item.bookingRef && (
                    <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold text-foreground bg-muted px-1.5 py-0.5 rounded border border-border/70">
                      <Ticket className="size-2.5 text-primary" />
                      {item.bookingRef}
                    </span>
                  )}
                  {isReversed && (
                    <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-rose-500/10 text-rose-600 border border-rose-500/20">
                      <T source="Reversed" />
                    </span>
                  )}
                </div>

                {displayMemo && (
                  <AppTooltip content={displayMemo}>
                    <p className="text-[11px] text-muted-foreground truncate max-w-xs">
                      {displayMemo}
                    </p>
                  </AppTooltip>
                )}
              </div>
            </div>
          </td>

          {/* Col 3: Tour & Service Details */}
          <td className="py-3 px-4 align-top">
            {item.productName || item.paxSummary || item.serviceDate || item.timeSlot ? (
              <div className="space-y-1">
                {item.productName && (
                  <div className="font-semibold text-xs text-foreground">
                    {item.productName}
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                  {item.paxSummary && (
                    <span className="inline-flex items-center gap-1 text-foreground/90 font-medium">
                      <Users className="size-3 text-muted-foreground/80 shrink-0" />
                      <span>{item.paxSummary}</span>
                    </span>
                  )}
                  {item.serviceDate && (
                    <span className="inline-flex items-center gap-1">
                      {item.paxSummary && <span className="text-muted-foreground/40">•</span>}
                      <Calendar className="size-3 text-muted-foreground/80 shrink-0" />
                      <span>{formatDate(item.serviceDate)}</span>
                    </span>
                  )}
                  {item.timeSlot && (
                    <span className="inline-flex items-center gap-1 font-mono">
                      {(item.paxSummary || item.serviceDate) && <span className="text-muted-foreground/40">•</span>}
                      <Clock className="size-3 text-muted-foreground/80 shrink-0" />
                      <span>{item.timeSlot}</span>
                    </span>
                  )}
                </div>
              </div>
            ) : item.category === "WALLET_SYNC" ? (
              <div className="space-y-0.5">
                <div className="inline-flex items-center gap-1.5 font-semibold text-xs text-foreground">
                  {item.rawLedger?.type === "MONTHLY_WALLET_TRANSFER" ? (
                    <>
                      <Wallet className="size-3.5 text-indigo-500 shrink-0" />
                      <span><T source="Month-End Wallet Cutover" /></span>
                    </>
                  ) : item.rawLedger?.type === "FINANCE_WITHDRAWAL" || item.title.toLowerCase().includes("bank") ? (
                    <>
                      <Building2 className="size-3.5 text-muted-foreground shrink-0" />
                      <span><T source="Partner Bank Wire" /></span>
                    </>
                  ) : item.rawLedger?.type === "WALLET_SETTLEMENT" ? (
                    <>
                      <Wallet className="size-3.5 text-muted-foreground shrink-0" />
                      <span><T source="Wallet Settlement" /></span>
                    </>
                  ) : (
                    <>
                      <Wallet className="size-3.5 text-indigo-500 shrink-0" />
                      <span><T source="Spendable Partner Wallet" /></span>
                    </>
                  )}
                </div>
                {item.rawLedger?.type === "MONTHLY_WALLET_TRANSFER" ? (
                  <p className="text-[10px] text-muted-foreground">
                    <T source="Monthly debt transferred to spendable wallet" />
                  </p>
                ) : item.reference ? (
                  <div className="font-mono text-[10px] text-muted-foreground">
                    <T source="Ref:" /> {item.reference}
                  </div>
                ) : (
                  <p className="text-[10px] text-muted-foreground">
                    {item.rawLedger?.type === "FINANCE_WITHDRAWAL" || item.title.toLowerCase().includes("bank")
                      ? <T source="Direct wire transfer" />
                      : <T source="Instant wallet balance sync" />}
                  </p>
                )}
              </div>
            ) : item.methodCode || item.reference ? (
              <div className="space-y-0.5">
                <div className="inline-flex items-center gap-1.5 font-semibold text-xs text-foreground">
                  <Building2 className="size-3.5 text-muted-foreground shrink-0" />
                  <span>{item.methodCode ? paymentMethodName(item.methodCode, item.rawTransfer) : <T source="Bank Transfer" />}</span>
                </div>
                {item.reference && (
                  <div className="font-mono text-[11px] text-muted-foreground">
                    <T source="Ref:" /> {item.reference}
                  </div>
                )}
              </div>
            ) : item.category === "ADJUSTMENT" ? (
              <div className="space-y-0.5">
                <div className="inline-flex items-center gap-1.5 font-semibold text-xs text-foreground">
                  <Scale className="size-3.5 text-purple-600 dark:text-purple-400 shrink-0" />
                  <span><T source="Manual Account Adjustment" /></span>
                </div>
                <p className="text-[10px] text-muted-foreground">
                  <T source="Staff recorded ledger correction" />
                </p>
              </div>
            ) : (
              <span className="text-muted-foreground/60">—</span>
            )}
          </td>

          {/* Col 4: Amount / Financial Impact */}
          <td className="py-3 px-4 text-end whitespace-nowrap align-top">
            {(() => {
              const numericAmount = Math.abs(Number(item.amount) || 0);
              const formattedNumber = amountFormat.format(numericAmount);
              const currencyPrefix = item.currencyCode === "USD" ? "$" : item.currencyCode === "EUR" ? "€" : item.currencyCode === "GBP" ? "£" : "";

              let signPrefix = "";
              if (rowType === "CHARGE") {
                signPrefix = "+";
              } else if (rowType === "COLLECTION") {
                signPrefix = item.isDebtIncrease ? "+" : "-";
              } else if (rowType === "PAYMENT") {
                signPrefix = item.category === "PAYOUT" ? "" : "-";
              } else if (rowType === "ADJUSTMENT") {
                signPrefix = item.isDebtIncrease ? "+" : "-";
              } else if (rowType === "WALLET_SYNC") {
                signPrefix = item.rawLedger?.type === "MONTHLY_WALLET_TRANSFER" ? "-" : item.rawTransfer?.walletCredited ? "+" : item.rawLedger?.type === "WALLET_SETTLEMENT" || (!item.rawTransfer?.walletCredited && item.title.toLowerCase().includes("payment")) ? "-" : "";
              }

              return (
                <div className="flex flex-col items-end">
                  <div className="flex items-baseline justify-end gap-1">
                    <span className={cn(
                      "font-mono text-sm font-bold tabular-nums tracking-tight",
                      rowType === "CHARGE" && "text-amber-600 dark:text-amber-400 font-extrabold",
                      rowType === "COLLECTION" && (
                        item.isDebtIncrease
                          ? "text-amber-600 dark:text-amber-400 font-extrabold"
                          : "text-teal-600 dark:text-teal-400 font-extrabold"
                      ),
                      rowType === "PAYMENT" && "text-emerald-600 dark:text-emerald-400 font-extrabold",
                      rowType === "ADJUSTMENT" && (item.isDebtIncrease ? "text-amber-600 dark:text-amber-400 font-extrabold" : "text-purple-600 dark:text-purple-400 font-extrabold"),
                      rowType === "WALLET_SYNC" && "text-indigo-600 dark:text-indigo-400 font-extrabold"
                    )}>
                      {signPrefix}{currencyPrefix}{formattedNumber}
                    </span>
                    <span className="font-mono text-[10px] font-bold text-muted-foreground">
                      {item.currencyCode}
                    </span>
                  </div>
                  <p className="text-[10px] text-muted-foreground font-medium mt-0.5">
                    {rowType === "CHARGE" && (
                      mode === "partner" ? <T source="Charged to your balance" /> : <T source="Charged to partner balance" />
                    )}
                    {rowType === "COLLECTION" && (
                      item.isDebtIncrease
                        ? <T source="Uncollected cash recharged" />
                        : <T source="Paid toward balance (Cash collection)" />
                    )}
                    {rowType === "PAYMENT" && (
                      item.category === "PAYOUT"
                        ? (mode === "partner" ? <T source="Sent to your bank account" /> : <T source="Paid out to partner bank" />)
                        : <T source="Paid toward balance (Bank wire)" />
                    )}
                    {rowType === "ADJUSTMENT" && (
                      item.isDebtIncrease
                        ? (item.rawLedger?.type === "COLLECTION_RECONCILIATION"
                            ? <T source="Uncollected cash recharged" />
                            : (mode === "partner" ? <T source="Debit charged to your balance" /> : <T source="Debit charged to balance" />))
                        : (mode === "partner" ? <T source="Credit applied to your balance" /> : <T source="Credit applied to balance" />)
                    )}
                    {rowType === "WALLET_SYNC" && (
                      item.rawLedger?.type === "MONTHLY_WALLET_TRANSFER"
                        ? (mode === "partner" ? <T source="Transferred to your Wallet balance" /> : <T source="Transferred to partner Wallet balance" />)
                        : item.rawLedger?.type === "FINANCE_WITHDRAWAL" || item.title.toLowerCase().includes("withdrawal") || item.title.toLowerCase().includes("bank")
                        ? (mode === "partner" ? <T source="Sent to your bank account" /> : <T source="Paid out to partner bank" />)
                        : item.rawLedger?.type === "WALLET_SETTLEMENT" || (!item.rawTransfer?.walletCredited && item.title.toLowerCase().includes("payment"))
                          ? (mode === "partner" ? <T source="Paid from your Wallet" /> : <T source="Paid via Wallet balance" />)
                          : (mode === "partner" ? <T source="Added to your spendable wallet" /> : <T source="Transferred to partner wallet" />)
                    )}
                  </p>
                </div>
              );
            })()}
          </td>

          {/* Col 5: Actions */}
          <td className="py-3 px-4 text-end whitespace-nowrap align-top">
            <div className="flex items-center justify-end gap-1.5">
              {item.bookingId && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    setViewingBooking({
                      id: item.bookingId!,
                      ref: item.bookingRef,
                      title: item.productName || item.title,
                      serviceDate: item.serviceDate,
                      leadGuest: item.leadGuestName,
                      pax: item.paxSummary ?? null,
                    });
                  }}
                  className="h-7 text-[11px] px-2 gap-1 shadow-2xs hover:bg-muted font-medium cursor-pointer"
                >
                  <Eye className="size-3" />
                  <span className="hidden sm:inline"><T source="View Booking" /></span>
                </Button>
              )}

              {item.receiptStorageKey && item.rawTransfer && (
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      const receiptUrl = mode === "partner"
                        ? `/api/partner/bookings/partner-transfers/${encodeURIComponent(item.rawTransfer!.id)}/receipt`
                        : `${base}/transfers/${encodeURIComponent(item.rawTransfer!.id)}/receipt`;
                      setPreviewReceipt({
                        url: receiptUrl,
                        title: translateUi("Transfer Receipt Proof"),
                        amount: item.rawTransfer!.amount,
                        currencyCode: item.rawTransfer!.currencyCode,
                        reference: item.rawTransfer!.reference ?? undefined,
                      });
                    }}
                    className="h-7 text-[11px] px-2 gap-1 text-primary shadow-2xs hover:bg-primary/10 font-semibold cursor-pointer"
                  >
                    <Eye className="size-3" />
                    <span><T source="Receipt" /></span>
                  </Button>

                  <AppTooltip content={translateUi("Download receipt attachment")}>
                    <a
                      className="inline-flex items-center gap-1 h-7 px-2 text-[11px] text-muted-foreground hover:text-foreground border border-border/70 rounded-md bg-background hover:bg-muted font-medium transition cursor-pointer shadow-2xs"
                      onClick={(e) => e.stopPropagation()}
                      href={mode === "partner"
                        ? `/api/partner/bookings/partner-transfers/${encodeURIComponent(item.rawTransfer.id)}/receipt`
                        : `${base}/transfers/${encodeURIComponent(item.rawTransfer.id)}/receipt`}
                      target="_blank"
                      rel="noreferrer"
                      download
                      aria-label={translateUi("Download receipt attachment")}
                    >
                      <Download className="size-3" />
                    </a>
                  </AppTooltip>
                </div>
              )}

              {mode === "partner" && item.rawTransfer && !item.isReversed && (
                <Button
                  asChild
                  variant="outline"
                  size="sm"
                  onClick={(e) => e.stopPropagation()}
                  className="h-7 text-[11px] px-2 gap-1 text-muted-foreground hover:text-foreground shadow-2xs font-semibold cursor-pointer"
                >
                  <Link href={`/partner/disputes?targetType=${item.rawTransfer.kind}&targetId=${encodeURIComponent(item.rawTransfer.id)}&partnerId=${encodeURIComponent(partnerId)}`}>
                    <ShieldAlert className="size-3 text-amber-500" />
                    <span className="hidden sm:inline"><T source="Dispute" /></span>
                  </Link>
                </Button>
              )}

              {mode === "platform" && item.rawTransfer && !item.isReversed && (
                <AppTooltip content={translateUi("Undo this transfer entry and restore the partner balance")}>
                  <Button
                    permission="finance.reverse"
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      setReverseTransferTarget(item.rawTransfer!);
                      setReverseReason("");
                    }}
                    className="h-7 text-[11px] px-2 text-rose-600 hover:text-rose-700 hover:bg-rose-500/10 border-rose-500/20 shadow-2xs gap-1 font-semibold cursor-pointer"
                  >
                    <RotateCcw className="size-3" />
                    <span className="hidden sm:inline"><T source="Reverse" /></span>
                  </Button>
                </AppTooltip>
              )}

              {mode === "platform" && item.rawLedger?.type === "MANUAL_ADJUSTMENT" && !item.isReversed && (
                <AppTooltip content={translateUi("Undo this manual adjustment")}>
                  <Button
                    permission="finance.reverse"
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      setReverseAdjustmentTarget(item.rawLedger!);
                      setReverseAdjustmentReason("");
                    }}
                    className="h-7 text-[11px] px-2 text-rose-600 hover:text-rose-700 hover:bg-rose-500/10 border-rose-500/20 shadow-2xs gap-1 font-semibold cursor-pointer"
                  >
                    <RotateCcw className="size-3" />
                    <span className="hidden sm:inline"><T source="Reverse" /></span>
                  </Button>
                </AppTooltip>
              )}

              <ChevronRight className="size-4 text-muted-foreground/30 group-hover:text-foreground transition-colors shrink-0 ms-1" />
            </div>
          </td>
        </tr>
    );
  }, [mode, base, partnerId, translateUi, setReverseAdjustmentTarget, setReverseAdjustmentReason, setReverseTransferTarget, setReverseReason, setSelectedRecord]);

  const renderAllActivityCard = useCallback((item: ActivityItem) => {
    const rowType = (() => {
      if (item.category === "WALLET_SYNC") return "WALLET_SYNC" as const;
      if (item.sourceType === "TRANSFER" || item.category === "PAYMENT" || item.category === "PAYOUT" || Boolean(item.rawTransfer)) return "PAYMENT" as const;
      if (item.rawLedger?.type === "COLLECTION_RECONCILIATION" || item.category === "REVERSAL" || item.category === "ADJUSTMENT" || item.isReversed) return "ADJUSTMENT" as const;
      if ((!item.isDebtIncrease && item.category === "ACCRUAL") || item.title.toLowerCase().includes("collection") || item.memo?.toLowerCase().includes("cash collection") || item.memo?.toLowerCase().includes("driver cash")) return "COLLECTION" as const;
      return "CHARGE" as const;
    })();

    const numericAmount = Math.abs(Number(item.amount) || 0);
    const formattedNumber = amountFormat.format(numericAmount);
    const currencyPrefix = item.currencyCode === "USD" ? "$" : item.currencyCode === "EUR" ? "€" : item.currencyCode === "GBP" ? "£" : "";
    let signPrefix = "";
    if (rowType === "CHARGE") signPrefix = "+";
    else if (rowType === "COLLECTION") signPrefix = item.isDebtIncrease ? "+" : "-";
    else if (rowType === "PAYMENT") signPrefix = item.category === "PAYOUT" ? "" : "-";
    else if (rowType === "ADJUSTMENT") signPrefix = item.isDebtIncrease ? "+" : "-";
    else if (rowType === "WALLET_SYNC") signPrefix = item.rawLedger?.type === "MONTHLY_WALLET_TRANSFER" ? "-" : item.rawTransfer?.walletCredited ? "+" : item.rawLedger?.type === "WALLET_SETTLEMENT" || (!item.rawTransfer?.walletCredited && item.title.toLowerCase().includes("payment")) ? "-" : "";

    return (
      <div
        key={`card-${item.sourceType}-${item.id}`}
        role="button"
        tabIndex={0}
        onClick={() => setSelectedRecord(item)}
        className="rounded-2xl border border-border/80 bg-card p-4 space-y-3 shadow-2xs hover:border-primary/40 transition-all cursor-pointer"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className={cn(
              "grid size-8 place-items-center rounded-lg shrink-0 shadow-2xs font-bold",
              rowType === "CHARGE" && "bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20",
              rowType === "COLLECTION" && (item.isDebtIncrease ? "bg-amber-500/10 text-amber-600 border border-amber-500/20" : "bg-teal-500/10 text-teal-600 border border-teal-500/20"),
              rowType === "PAYMENT" && "bg-emerald-500/10 text-emerald-600 border border-emerald-500/20",
              rowType === "ADJUSTMENT" && "bg-purple-500/10 text-purple-600 border border-purple-500/20",
              rowType === "WALLET_SYNC" && "bg-indigo-500/10 text-indigo-600 border border-indigo-500/20"
            )}>
              {rowType === "CHARGE" && <Ticket className="size-4" />}
              {rowType === "COLLECTION" && (item.isDebtIncrease ? <RotateCcw className="size-4" /> : <Coins className="size-4" />)}
              {rowType === "PAYMENT" && (item.category === "PAYOUT" ? <ArrowUpRight className="size-4" /> : <Building2 className="size-4" />)}
              {rowType === "ADJUSTMENT" && (item.category === "REVERSAL" ? <RotateCcw className="size-4" /> : <Scale className="size-4" />)}
              {rowType === "WALLET_SYNC" && <Wallet className="size-4" />}
            </div>
            <div className="min-w-0">
              <p className="font-bold text-xs text-foreground truncate">{item.title}</p>
              <p className="font-mono text-[10px] text-muted-foreground">{formatDate(item.date)} · {formatTime(item.date)}</p>
            </div>
          </div>

          <div className="flex flex-col items-end shrink-0">
            <span className={cn(
              "font-mono text-sm font-extrabold tabular-nums",
              rowType === "CHARGE" && "text-amber-600 dark:text-amber-400",
              rowType === "COLLECTION" && (item.isDebtIncrease ? "text-amber-600 dark:text-amber-400" : "text-teal-600 dark:text-teal-400"),
              rowType === "PAYMENT" && "text-emerald-600 dark:text-emerald-400",
              rowType === "ADJUSTMENT" && (item.isDebtIncrease ? "text-amber-600" : "text-purple-600"),
              rowType === "WALLET_SYNC" && "text-indigo-600"
            )}>
              {signPrefix}{currencyPrefix}{formattedNumber} {item.currencyCode}
            </span>
          </div>
        </div>

        {(item.productName || item.bookingRef || item.reference) && (
          <div className="flex items-center gap-1.5 flex-wrap text-xs text-muted-foreground">
            {item.bookingRef && (
              <span className="font-mono text-[10px] font-bold text-foreground bg-muted px-1.5 py-0.5 rounded border border-border/70 flex items-center gap-1">
                <Ticket className="size-2.5 text-primary" />
                {item.bookingRef}
              </span>
            )}
            {item.productName && <span className="font-medium truncate max-w-[200px]">{item.productName}</span>}
            {item.reference && <span className="font-mono text-[10px] text-muted-foreground"><T source="Ref:" /> {item.reference}</span>}
          </div>
        )}

        <div className="flex items-center justify-between pt-2 border-t border-border/60 text-xs">
          <span className="text-[11px] text-muted-foreground">{item.paxSummary || translateUi("Transaction")}</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={(e) => {
              e.stopPropagation();
              setSelectedRecord(item);
            }}
            className="h-7 px-2.5 text-xs gap-1 rounded-xl"
          >
            <span><T source="View details" /></span>
            <ArrowRight className="size-3 rtl:rotate-180" />
          </Button>
        </div>
      </div>
    );
  }, [formatDate, formatTime, setSelectedRecord]);

  const parsedTransferAmount = Number(amount);
  const isTransferAmountValid = Boolean(
    amount.trim() && !isNaN(parsedTransferAmount) && parsedTransferAmount > 0
  );
  const isTransferMethodValid = Boolean(methodCode);
  const isTransferReferenceValid =
    !chosenMethod?.requiresReference || Boolean(reference.trim());
  const isTransferReceiptValid =
    !chosenMethod?.requiresReceipt || Boolean(transferReceiptFile);

  const transferAmountError =
    transferAttempted && !isTransferAmountValid
      ? translateUi("Please enter a valid amount greater than 0.00")
      : null;
  const transferMethodError =
    transferAttempted && !isTransferMethodValid
      ? translateUi("Please select a payment method")
      : null;
  const transferReferenceError =
    transferAttempted && !isTransferReferenceValid
      ? translateUi("Reference code or invoice # is required")
      : null;
  const transferReceiptError =
    transferAttempted && !isTransferReceiptValid
      ? translateUi("Receipt proof (bank slip/document) is mandatory")
      : null;

  const waitingForActivity = !historyError && (loadedHistoryKey !== historyKey || historiesLoading && allActivities.length === 0);

  return (
    <div className="finance-workspace min-w-0 max-w-full space-y-6 pb-12">
      <h1 className="sr-only">{mode === "platform" ? <T source="Financial Ledger" /> : <T source="Finance" />}</h1>
      {/* Global Alerts & Notices */}
      {error && (
        <FormAlert
          variant="error"
          message={error}
          onDismiss={() => setError(null)}
        />
      )}


      {base && <NegativeWalletWarning mode={mode} partnerId={partnerId} />}
      {/* Main Workspace (Visible when base is ready) */}
      {base ? (
        <>
          {/* 1. EXECUTIVE HERO POSITION CARD (Option 1 - Stripe/Apple 3-Second Model) */}
          <div ref={topHeroRef} className="relative overflow-hidden rounded-3xl border border-border/80 bg-gradient-to-br from-card via-card to-muted/20 p-5 sm:p-6 shadow-2xs space-y-4">
            {/* Top Navigation Bar: Return back to all partners on left, Partner Profile on right */}
            {mode === "platform" && partnerId && selectedPartner && (
              <div className="flex items-center justify-between gap-2 pb-3.5 border-b border-border/60">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleClearPartner}
                  className="h-8 px-3 gap-2 text-xs font-semibold text-foreground hover:bg-muted shadow-2xs rounded-xl cursor-pointer"
                >
                  <ArrowLeft className="size-3.5" />
                  <span><T source={"All Partner Accounts"} /></span>
                </Button>

                <Button asChild variant="ghost" size="sm" className="h-8 text-xs px-2.5 gap-1.5 text-muted-foreground hover:text-foreground">
                  <Link href={`/partners/${selectedPartner.id}`}>
                    <span><T source={"Partner Profile"} /></span>
                    <ArrowUpRight className="size-3.5" />
                  </Link>
                </Button>
              </div>
            )}

            {/* Header: Identity, Standing Badge & Authoritative Actions */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border/60 pb-4">
              <div className="flex items-center gap-3">
                <div
                  className={cn(
                    "grid size-11 place-items-center rounded-2xl shrink-0 font-bold shadow-2xs",
                    primaryBalance.direction === "PARTNER_OWES_FP"
                      ? "bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30"
                      : primaryBalance.direction === "FP_OWES_PARTNER"
                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30"
                        : "bg-primary/10 text-primary border border-primary/20"
                  )}
                >
                  <Wallet className="size-5.5" />
                </div>
                <div className="space-y-0.5">
                  <h2 className="text-base font-bold text-foreground">
                    {mode === "partner"
                      ? <T source={"Financial Overview"} />
                      : (selectedPartner?.displayName || selectedPartner?.legalName || <T source={"Partner Settlement Account"} />)}
                  </h2>
                </div>
              </div>

              {/* Authoritative Action Buttons */}
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {mode === "platform" && (
                  <>
                    <Button
                      permission="finance.record"
                      type="button"
                      size="sm"
                      disabled={!balancesReady || Boolean(balanceError) || busy}
                      onClick={() => openTransfer(primaryBalance)}
                      className="fp-primary-action h-8.5 px-3.5 text-xs font-bold gap-1.5 shadow-2xs hover:bg-primary/90"
                    >
                      <Plus className="size-3.5" />
                      <span><T source={"Record Money Transfer"} /></span>
                    </Button>
                    <Button
                      permission="finance.adjust"
                      disabled={!balancesReady || Boolean(balanceError) || busy}
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => openAdjustment(primaryBalance.currencyCode)}
                      className="h-8.5 px-3 text-xs font-semibold gap-1.5 shadow-2xs"
                    >
                      <Scale className="size-3.5 text-purple-600 dark:text-purple-400" />
                      <span><T source={"Manual Adjustment"} /></span>
                    </Button>
                  </>
                )}
              </div>
            </div>

            {balanceError && <FormAlert variant="error" message={balanceError}
              action={{ label: <T source="Retry" />, onClick: () => setBalanceRevision(value => value + 1) }} />}
            <MonthlyFinanceOverview base={base} mode={mode} partnerId={partnerId} value={financialPeriod}
              onChange={setFinancialPeriod} revision={financeRevision} initial={initialMonthly} />

            {/* Flagged Audit Alert Banner */}
            {partnerReviews.length > 0 && (
              <div className="flex items-center justify-between p-2.5 rounded-xl border border-amber-500/25 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-300">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="size-4 shrink-0 text-amber-600" />
                  <span>
                    {partnerReviews.length}{" "}<T source={"booking(s) flagged for audit review"} />
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAdvancedAccounting(true)}
                  className="underline font-bold cursor-pointer text-amber-900 dark:text-amber-200 text-xs"
                >
                  <T source={"Inspect →"} />
                </button>
              </div>
            )}

          </div>

          {/* 2. UNIFIED FINANCIAL LEDGER & BILLING CARD */}
          <div className="rounded-2xl border border-border/80 bg-card shadow-2xs">
            {/* Card Header: Integrated Sticky Tab Navigation & Fixed Period Selector */}
            <div className="sticky top-16 sm:top-[4.5rem] z-30 rounded-t-2xl border-b border-border/70 bg-card/95 backdrop-blur-md px-3 py-2 sm:px-4 sm:py-2.5 shadow-2xs transition-colors duration-200">
              <div className="flex items-center justify-between gap-3">
                <nav aria-label={translateUi("Partner Finance Navigation")} className="min-w-0 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  <div className="inline-flex p-1 bg-muted/60 dark:bg-muted/40 rounded-xl border border-border/60 shadow-2xs">
                    <AnimatedTabs
                      activeId={activeTab === "terms" ? "terms" : "all"}
                      className="flex items-center gap-1 min-w-max"
                      gliderClassName="shadow-xs rounded-lg"
                    >
                      <button
                        type="button"
                        data-tab-id="all"
                        onClick={() => setActiveTab("all")}
                        className={cn(
                          "flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer",
                          activeTab !== "terms" && activeTab !== "requests"
                            ? "text-primary-foreground font-bold"
                            : "text-muted-foreground hover:text-foreground hover:bg-muted/40"
                        )}
                      >
                        <Layers className="size-3.5" />
                        <span><T source={"All Activity"} /></span>
                        <span data-slot="tab-badge"
                          className={cn(
                            "text-[10px] px-1.5 py-0.5 rounded-full font-bold transition-colors",
                            activeTab !== "terms" && activeTab !== "requests"
                              ? "bg-primary-foreground/20 text-primary-foreground"
                              : "bg-muted text-muted-foreground"
                          )}
                        >
                          {allActivities.length}
                        </span>
                      </button>

                      <button
                        type="button"
                        data-tab-id="terms"
                        onClick={() => setActiveTab("terms")}
                        className={cn(
                          "flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer",
                          activeTab === "terms"
                            ? "text-primary-foreground font-bold"
                            : "text-muted-foreground hover:text-foreground hover:bg-muted/40"
                        )}
                      >
                        <Calendar className="size-3.5" />
                        <span><T source={"Payment Terms"} /></span>
                      </button>
                    </AnimatedTabs>
                  </div>
                </nav>

                <div className="flex items-center gap-3 ms-auto shrink-0">
                  {(activeTab === "all" || activeTab === "activity" || activeTab === "history") && (
                    <div className="text-xs text-muted-foreground px-1 hidden md:flex items-center gap-1.5 font-medium shrink-0">
                      {allActivitySearch.trim() || activityTypeFilter !== "ALL" || activityDatePreset !== "ALL" || activityDateFrom || activityDateTo ? (
                        <span>
                          <T source="Showing" />{" "}
                          <strong className="text-foreground">{filteredAllActivities.length}</strong>{" "}
                          <T source="of" />{" "}
                          <strong className="text-foreground">{allActivities.length}</strong>
                        </span>
                      ) : (
                        <span className="text-[11px] text-muted-foreground/80">
                          {allActivities.length} {allActivities.length === 1 ? translateUi("event") : translateUi("events")}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Sticky Month Selector (Reveals only when scrolled past top to prevent duplication) */}
                  {isScrolledPastTop && (
                    <div className="motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-top-1 duration-200">
                      <FinancePeriodSelect value={financialPeriod} onChange={setFinancialPeriod} />
                    </div>
                  )}
                </div>
              </div>
            </div>

{/* TAB 1: ALL ACTIVITY */}
            {(activeTab === "all" || activeTab === "activity" || activeTab === "history") && (
              <div id="all-activity-desk" className="scroll-mt-24">
                {/* Enhanced Search & Filter Toolbar: Seamless Sub-bar */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 p-3 sm:p-3.5 border-b border-border/70 bg-background/50">
                  <div className="flex flex-wrap lg:flex-nowrap items-center gap-2 flex-1 min-w-0">
                    {/* Search Input */}
                    <div className="relative w-full sm:w-64 min-w-[200px]">
                      <Search className="absolute start-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                      <SearchInput
                        delay={0}
                        value={allActivitySearch}
                        onValueChange={setAllActivitySearch}
                        placeholder={translateUi("Search activity by reference, memo, or ID...")}
                        className="ps-9 pe-9 h-9.5 text-xs rounded-xl bg-background/80 border-border/70 focus:border-primary/50 shadow-2xs"
                      />
                      {allActivitySearch && (
                        <AppTooltip content={translateUi("Clear search")}>
                          <button
                            type="button"
                            onClick={() => setAllActivitySearch("")}
                            className="absolute end-2.5 top-1/2 -translate-y-1/2 size-5 grid place-items-center rounded-md text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer transition"
                            aria-label={translateUi("Clear search")}
                          >
                            <X className="size-3.5" />
                          </button>
                        </AppTooltip>
                      )}
                    </div>

                    {/* 4 Core Financial Event Type Filter Pills */}
                    <div className="flex min-w-0 items-center gap-1 p-1 bg-muted/30 rounded-xl border border-border/60 overflow-x-auto max-w-full">
                      <button
                        type="button"
                        onClick={() => setActivityTypeFilter("ALL")}
                        className={cn(
                          "px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap",
                          activityTypeFilter === "ALL"
                            ? "fp-selected-control shadow-2xs font-bold"
                            : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                        )}
                      >
                        <T source="All" /> ({allActivities.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setActivityTypeFilter("CHARGES")}
                        className={cn(
                          "px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap",
                          activityTypeFilter === "CHARGES"
                            ? "fp-selected-control shadow-2xs font-bold"
                            : "text-blue-700 dark:text-blue-400 hover:bg-blue-500/10"
                        )}
                      >
                        <span className="size-1.5 rounded-full bg-blue-500" />
                        <T source="Charges" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setActivityTypeFilter("COLLECTIONS")}
                        className={cn(
                          "px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap",
                          activityTypeFilter === "COLLECTIONS"
                            ? "fp-selected-control shadow-2xs font-bold"
                            : "text-teal-700 dark:text-teal-400 hover:bg-teal-500/10"
                        )}
                      >
                        <span className="size-1.5 rounded-full bg-teal-500" />
                        <T source="Collections" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setActivityTypeFilter("PAYMENTS")}
                        className={cn(
                          "px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap",
                          activityTypeFilter === "PAYMENTS"
                            ? "fp-selected-control shadow-2xs font-bold"
                            : "text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10"
                        )}
                      >
                        <span className="size-1.5 rounded-full bg-emerald-500" />
                        <T source="Payments" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setActivityTypeFilter("ADJUSTMENTS")}
                        className={cn(
                          "px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap",
                          activityTypeFilter === "ADJUSTMENTS"
                            ? "fp-selected-control shadow-2xs font-bold"
                            : "text-purple-700 dark:text-purple-400 hover:bg-purple-500/10"
                        )}
                      >
                        <span className="size-1.5 rounded-full bg-purple-500" />
                        <T source="Adjustments" />
                      </button>
                    </div>

                    {/* Reset Filters Button */}
                    {(allActivitySearch || activityTypeFilter !== "ALL" || activityDatePreset !== "ALL" || activityDateFrom || activityDateTo) && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setAllActivitySearch("");
                          setActivityTypeFilter("ALL");
                          setActivityDatePreset("ALL");
                          setFinancialPeriod({period:"THIS_MONTH"});
                          setActivityDateFrom("");
                          setActivityDateTo("");
                          setActivityPage(1);
                        }}
                        className="h-9 px-2.5 text-xs text-muted-foreground hover:text-foreground gap-1.5 cursor-pointer rounded-xl"
                      >
                        <RotateCcw className="size-3" />
                        <span><T source="Reset" /></span>
                      </Button>
                    )}
                  </div>
                </div>

                {/* Activity Table with Pagination */}
                {historyError && <FormAlert variant="error" message={historyError}
                  action={{ label: <T source="Retry" />, onClick: () => setHistoryRevision(value => value + 1) }}>
                  {loadedHistoryKey === historyKey && allActivities.length > 0 && <T source="Showing the last loaded results." />}
                </FormAlert>}
                <p role="status" className="sr-only">{waitingForActivity && <T source="Loading records…" />}</p>
                {waitingForActivity ? (
                  <div aria-busy="true" className="space-y-3 px-4 py-4 sm:px-6">
                    {[0, 1, 2].map(index => (
                      <div key={index} className="flex items-center gap-3 rounded-xl border border-border/80 p-3">
                        <Skeleton className="size-9 shrink-0 rounded-xl" />
                        <div className="min-w-0 flex-1 space-y-2">
                          <Skeleton className="h-4 w-40 max-w-full" />
                          <Skeleton className="h-3 w-24 max-w-full" />
                        </div>
                        <Skeleton className="h-4 w-16 shrink-0" />
                      </div>
                    ))}
                  </div>
                ) : loadedHistoryKey !== historyKey || filteredAllActivities.length === 0 ? (
                  !historyError && <div className="flex min-h-52 flex-col items-center justify-center gap-3 px-6 py-8 text-center">
                    <div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-muted text-muted-foreground">
                      <Receipt className="size-6" aria-hidden="true" />
                    </div>
                    <div className="min-h-13 w-full max-w-sm space-y-1">
                      <p className="text-sm font-bold text-foreground">
                        <T source={hasOlderActivity ? "No matching activity in loaded records." : allActivities.length > 0 ? "No items match your active search or filter criteria." : "No financial activity recorded yet"} />
                      </p>
                      <p className="text-xs text-muted-foreground">
                        <T source={"Completed bookings, cash collections, money transfers, and balance adjustments will appear here in chronological order."} />
                      </p>
                    </div>
                  </div>
                ) : (
                  <div>
                    <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-xs text-start border-separate border-spacing-0">
                      <thead className="select-none bg-muted/40">
                        <tr className="border-b border-border/80">
                          <th scope="col" className="py-3.5 px-4 text-start font-bold uppercase tracking-wider text-[11px] text-muted-foreground first:rounded-tl-none"><T source={"Date & Time"} /></th>
                          <th scope="col" className="py-3.5 px-4 text-start font-bold uppercase tracking-wider text-[11px] text-muted-foreground"><T source={"Event / Type"} /></th>
                          <th scope="col" className="py-3.5 px-4 text-start font-bold uppercase tracking-wider text-[11px] text-muted-foreground"><T source={"Tour & Service Details"} /></th>
                          <th scope="col" className="py-3.5 px-4 text-end font-bold uppercase tracking-wider text-[11px] text-muted-foreground"><T source={"Financial Impact"} /></th>
                          <th scope="col" className="py-3.5 px-4 text-end font-bold uppercase tracking-wider text-[11px] text-muted-foreground last:rounded-tr-none"><T source={"Actions"} /></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/60">
                        {paginatedActivities.map(renderAllActivityRow)}
                      </tbody>
                    </table>
                    </div>

                    {/* Mobile Card Flow View (< md) */}
                    <div className="space-y-3 p-3 md:hidden">
                      {paginatedActivities.map(renderAllActivityCard)}
                    </div>

                    {/* Clean Pagination Bar */}
                    {filteredAllActivities.length > 0 && (
                      <div className="p-3 border-t border-border/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-muted-foreground bg-muted/10 rounded-b-2xl">
                        <div className="flex items-center gap-1.5 font-medium">
                          <span>
                            <T source="Showing" />{" "}
                            <strong className="text-foreground">
                              {(activityPage - 1) * activityPageSize + 1}–{Math.min(activityPage * activityPageSize, filteredAllActivities.length)}
                            </strong>{" "}
                            <T source="of" />{" "}
                            <strong className="text-foreground">{filteredAllActivities.length}</strong>{" "}
                            <T source={hasOlderActivity ? "loaded activities" : "activities"} />
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 self-center sm:self-auto">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={activityPage <= 1}
                            onClick={() => {
                              setActivityPage((p) => Math.max(1, p - 1));
                              scrollToActivityTop();
                            }}
                            className="h-7.5 px-2.5 text-xs gap-1 font-medium cursor-pointer disabled:opacity-40"
                          >
                            <ChevronLeft className="size-3.5 rtl:rotate-180" />
                            <span><T source="Previous" /></span>
                          </Button>

                          <span className="text-xs px-2 font-medium text-foreground">
                            <T source="Page" /> {activityPage} <T source="of" /> {totalActivityPages}
                          </span>

                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={activityPage >= totalActivityPages}
                            onClick={() => {
                              setActivityPage((p) => Math.min(totalActivityPages, p + 1));
                              scrollToActivityTop();
                            }}
                            className="h-7.5 px-2.5 text-xs gap-1 font-medium cursor-pointer disabled:opacity-40"
                          >
                            <span><T source="Next" /></span>
                            <ChevronRight className="size-3.5 rtl:rotate-180" />
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
                {hasOlderActivity && (
                  <div className="flex justify-center border-t border-border/60 p-3">
                    <Button type="button" variant="outline" size="sm" disabled={loadingOlderActivity || historiesLoading}
                      aria-busy={loadingOlderActivity} onClick={() => void loadOlderActivity()}>
                      <T source={loadingOlderActivity ? "Loading…" : "Load older activity"} />
                    </Button>
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: BILLING TERMS & SCHEDULE */}
            {base && activeTab === "terms" && (
              <div className="p-4 sm:p-5 space-y-4 rounded-b-2xl">
                <PaymentTermsPanel
                  base={base}
                  mode={mode}
                  refreshKey={financeRevision}
                  activities={allActivities}
                />
              </div>
            )}


          </div>
        </>
      ) : (
        /* When no Partner is selected (Platform Mode Overview) */
        mode === "platform" ? (
          <div className="finance-workspace min-w-0 max-w-full space-y-6">
            <p role="status" className={negativeBalancesLoading && negativeBalancesData ? "text-xs text-muted-foreground" : "sr-only"}>
              {overviewBalancesPending ? <T source="Loading balances…" /> : negativeBalancesLoading && <T source="Updating balances…" />}
            </p>
            {overviewError && <FormAlert variant="error" message={overviewError}
              action={{ label: <T source="Retry" />, onClick: () => void loadNegativeBalances() }}>
              {negativeBalancesData && <T source="Showing the last loaded results." />}
            </FormAlert>}
            {/* Consolidated Platform Receivables Executive Card (Takes Whole Row) */}
            {(() => {
              const overviewKpis = resolvePlatformOverviewKpis({
                currencies: negativeBalancesData?.currencies ?? [],
                debtorCount: negativeBalancesData?.debtorCount ?? 0,
                totalPartners: partnerLookup.total || partners.length,
                reviewCount: reviewTotal,
              });

              const openCurrencies = (negativeBalancesData?.currencies ?? []).filter(
                (c) => (parseFloat(c.receivable) || 0) > 0
              );

              return (
                <div aria-busy={overviewBalancesPending || negativeBalancesLoading} className="relative overflow-hidden rounded-3xl border border-border/80 bg-gradient-to-br from-card via-card to-muted/20 p-5 sm:p-6 shadow-2xs space-y-5">
                  {/* Top Bar: Title, Badges & Period Filter */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border/60 pb-4">
                    <div className="space-y-1">
                      <div className="flex flex-col items-start gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                        <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                          <T source={overviewKpis.unpaidBalancesTitle} />
                        </span>
                        {overviewKpis.openAgenciesCount > 0 ? (
                          <AppTooltip content={translateUi("Show only agencies with an unpaid tour balance")}>
                            <button
                              type="button"
                              onClick={() => {
                                setOverviewTab("agencies");
                                setScopeFilter("UNSETTLED");
                              }}
                              className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/20 hover:bg-rose-500/20 cursor-pointer transition"
                            >
                              <span className="size-1.5 rounded-full bg-rose-500" />
                              <span>{overviewKpis.openAgenciesCount} <T source={overviewKpis.openAgenciesTitle} /></span>
                            </button>
                          </AppTooltip>
                        ) : negativeBalancesData ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                            <CheckCircle2 className="size-3" />
                            <T source={"No Open Receivables"} />
                          </span>
                        ) : overviewBalancesPending ? <Skeleton className="h-5 w-32 rounded-full" /> : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-muted text-muted-foreground border border-border">
                            <AlertCircle className="size-3 text-amber-500" />
                            <T source="Balance unavailable" />
                          </span>
                        )}
                        {reviewTotal > 0 && (
                          <AppTooltip content={translateUi("Open completed tours flagged for accounting review")}>
                            <button
                              type="button"
                              onClick={() => setOverviewTab("reviews")}
                              className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20 hover:bg-amber-500/20 cursor-pointer transition"
                            >
                              <ShieldAlert className="size-3 text-amber-600" />
                              <span>{reviewTotal} <T source={"Review Required"} /></span>
                            </button>
                          </AppTooltip>
                        )}
                        {Boolean((negativeBalancesData?.completedUnpostedCount ?? 0) > 0) && (
                          <AppTooltip content={translateUi("Completed tours waiting to be posted to partner ledgers")}>
                            <button
                              type="button"
                              onClick={() => setOverviewTab("reviews")}
                              className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/20 hover:bg-rose-500/20 cursor-pointer transition"
                            >
                              <AlertTriangle className="size-3 text-rose-600" />
                              <span>{negativeBalancesData?.completedUnpostedCount} <T source={"Unposted Completed"} /></span>
                            </button>
                          </AppTooltip>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap self-start sm:self-center">
                      <FinancePeriodSelect value={financialPeriod} onChange={setFinancialPeriod} />
                    </div>
                  </div>

                  {/* Main Currencies Grid */}
                  <div className="space-y-2">
                    <span className="sr-only">{negativeBalancesData ? overviewKpis.unpaidCurrenciesSummary : "—"}</span>
                    {overviewBalancesPending ? (
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3" aria-hidden="true">
                        {[0, 1, 2].map(index => <div key={index} className="space-y-3 rounded-2xl border bg-card p-3.5">
                          <Skeleton className="h-4 w-16 max-w-full" />
                          <Skeleton className="h-6 w-24 max-w-full" />
                        </div>)}
                      </div>
                    ) : openCurrencies.length > 0 ? (
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                        {openCurrencies.map((c) => {
                          const num = parseFloat(c.receivable) || 0;
                          return (
                            <div
                              key={c.currencyCode}
                              className="flex flex-col justify-between rounded-2xl border border-border/70 bg-card/85 backdrop-blur-xs p-3.5 shadow-2xs hover:border-amber-400/50 hover:shadow-xs transition-all"
                            >
                              <div className="flex items-center justify-between gap-1 mb-1.5">
                                <span className="inline-flex items-center rounded-lg bg-muted px-2 py-0.5 font-mono text-xs font-bold text-foreground">
                                  {c.currencyCode}
                                </span>
                                <span className="text-[10px] font-medium text-muted-foreground uppercase">
                                  <T source="Receivable" />
                                </span>
                              </div>
                              <p className="text-lg sm:text-xl font-bold tabular-nums tracking-tight text-foreground">
                                {c.currencyCode === "USD" ? "$" : ""}
                                {num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="rounded-2xl border border-dashed border-border/70 bg-muted/20 p-6 text-center">
                        <p className="text-xl font-bold text-foreground">
                          {negativeBalancesData ? <>$0.00 <T source="USD" /></> : "—"}
                        </p>
                        <p className="mt-1 min-h-8 text-xs leading-4 text-muted-foreground">
                          <T source={negativeBalancesData ? "No open commercial tour balances across agencies." : "Balance unavailable"} />
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Credits Sweep Action if any */}
                  {overviewKpis.hasPayableCredits && (
                    <div className="flex items-center gap-2.5 pt-1 flex-wrap rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3 text-xs">
                      <p className="text-muted-foreground">
                        <T source={overviewKpis.payableCreditsTitle} />:{" "}
                        <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                          {overviewKpis.payableCurrenciesSummary}
                        </span>
                      </p>
                      <Button
                        type="button"
                        size="sm"
                        permission="wallet.payout"
                        disabled={isSweeping}
                        onClick={handleSweepAllCredits}
                        className="ms-auto h-7 px-3 text-xs font-bold gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs cursor-pointer transition active:scale-95 disabled:opacity-50"
                      >
                        <Wallet className="size-3.5" />
                        <span>{isSweeping ? <T source="Sweeping to Wallets..." /> : <T source="Sweep Credits to Wallets" />}</span>
                      </Button>
                    </div>
                  )}

                  {/* Bottom Navigation & Context Indicators */}
                  <div className="pt-3 border-t border-border/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-muted-foreground">
                    <p className="text-xs text-muted-foreground leading-relaxed max-w-xl">
                      <T source={overviewKpis.unpaidBalancesHint} />
                    </p>

                    <div className="flex items-center gap-2.5 sm:gap-3 flex-wrap shrink-0">
                      <AppTooltip content={translateUi("Show only agencies with open tour balances")}>
                        <button
                          type="button"
                          onClick={() => {
                            setOverviewTab("agencies");
                            setScopeFilter("UNSETTLED");
                          }}
                          className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-muted/40 border border-border/60 hover:bg-muted/70 transition cursor-pointer text-start"
                        >
                          <Building2 className="size-3.5 text-muted-foreground shrink-0" />
                          <div className="text-xs">
                            <span className="font-bold text-foreground">
                              <NumberTicker value={overviewKpis.openAgenciesCount} />
                            </span>
                            <span className="text-muted-foreground"> <T source="of" /> </span>
                            <span className="font-semibold text-foreground">
                              <NumberTicker value={allPartnersTotal} />
                            </span>{" "}
                            <span className="text-muted-foreground"><T source={"agencies have open balances"} /></span>
                          </div>
                        </button>
                      </AppTooltip>

                      <AppTooltip content={translateUi("Open the audit queue to resolve flagged bookings and unposted tours")}>
                        <button
                          type="button"
                          onClick={() => setOverviewTab("reviews")}
                          className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-500/15 transition cursor-pointer"
                        >
                          <ShieldAlert className="size-3.5 text-amber-600 shrink-0" />
                          <span>
                            <strong className="font-bold">{reviewsLoading || reviewError ? "—" : reviewTotal}</strong>{" "}
                            <T source="Financial reviews" />
                            {financialProcessing && <span className="ms-1.5 font-normal"><T source="Awaiting posting" />: {financialProcessing.unposted}</span>}
                          </span>
                        </button>
                      </AppTooltip>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Platform Overview Navigation Switcher (Only shown when there are review flags) */}
            {reviewTotal > 0 && (
              <nav
                aria-label={translateUi("Platform Overview Navigation")}
                className="p-1 rounded-xl border border-border bg-card shadow-2xs overflow-x-auto"
              >
                <AnimatedTabs
                  activeId={overviewTab}
                  className="flex items-center gap-1.5 min-w-max"
                  gliderClassName="shadow-xs rounded-lg"
                >
                  <button
                    type="button"
                    data-tab-id="agencies"
                    onClick={() => setOverviewTab("agencies")}
                    className={cn(
                      "flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer",
                      overviewTab === "agencies"
                        ? "text-primary-foreground font-bold"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <Building2 className="size-3.5" />
                    <span><T source={"Partner Accounts"} /></span>
                    <span data-slot="tab-badge" className={cn(
                      "text-[10px] px-1.5 py-0.5 rounded-full font-bold",
                      overviewTab === "agencies"
                        ? "bg-primary-foreground/20 text-primary-foreground"
                        : "bg-muted text-muted-foreground"
                    )}>
                      {partnerLookup.total || partners.length}
                    </span>
                    {(negativeBalancesData?.debtorCount ?? 0) > 0 && (
                      <span data-slot="tab-badge" className={cn(
                        "text-[10px] px-1.5 py-0.5 rounded-full font-bold",
                        overviewTab === "agencies"
                          ? "bg-rose-500/30 text-white dark:text-rose-200"
                          : "bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/20"
                      )}>
                        {negativeBalancesData?.debtorCount} <T source={"due"} />
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    data-tab-id="reviews"
                    onClick={() => setOverviewTab("reviews")}
                    className={cn(
                      "flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer",
                      overviewTab === "reviews"
                        ? "text-primary-foreground font-bold"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <ShieldAlert className="size-3.5" />
                    <span><T source={"Platform Audit Queue"} /></span>
                    <span data-slot="tab-badge" className={cn(
                      "text-[10px] px-1.5 py-0.5 rounded-full font-bold",
                      overviewTab === "reviews"
                        ? "bg-primary-foreground/20 text-primary-foreground"
                        : "bg-muted text-muted-foreground"
                    )}>
                      {reviewTotal}
                    </span>
                  </button>
                </AnimatedTabs>
              </nav>
            )}

            {/* Overview Tab Content */}
            {overviewTab === "agencies" && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-2xl border border-border/80 bg-card shadow-2xs">
                  {/* Search Input on the LEFT */}
                  <div className="relative w-full sm:w-80">
                    {partnerLookup.loading && partnerSearchQuery ? (
                      <LoaderCircle className="absolute start-3 top-1/2 -translate-y-1/2 size-3.5 text-primary animate-spin" />
                    ) : (
                      <Search className="absolute start-3 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
                    )}
                    <SearchInput
                      delay={0}
                      value={partnerSearchQuery}
                      onValueChange={setPartnerSearchQuery}
                      placeholder={translateUi("Search partner by name or ID...")}
                      className="ps-9 pe-8 h-9 text-xs rounded-xl"
                    />
                    {partnerSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setPartnerSearchQuery("")}
                        className="absolute end-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                        aria-label={translateUi("Clear search")}
                      >
                        <X className="size-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Filter Chips & View Mode Switcher on the RIGHT */}
                  <div className="flex items-center justify-between gap-2 w-full sm:w-auto">
                    {/* Status Filter Chips */}
                    <div className="flex items-center gap-1 p-1 bg-muted/40 rounded-xl border border-border/60 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                      <button
                        type="button"
                        onClick={() => setScopeFilter("ALL")}
                        className={cn(
                          "px-2.5 sm:px-3 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap",
                          scopeFilter === "ALL"
                            ? "fp-selected-control shadow-2xs"
                            : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                        )}
                      >
                        <T source={"All Partners"} /> ({partnerSearchQuery.trim() ? displayedPartners.length : allPartnersTotal})
                      </button>
                      <AppTooltip content={translateUi("Show only agencies with open tour balances")}>
                        <button
                          type="button"
                          onClick={() => setScopeFilter("UNSETTLED")}
                          className={cn(
                            "px-2.5 sm:px-3 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap",
                            scopeFilter === "UNSETTLED"
                              ? "bg-amber-600 text-white shadow-2xs font-bold"
                              : "text-amber-700 dark:text-amber-400 hover:bg-amber-500/10"
                          )}
                        >
                          <span className={cn("size-1.5 rounded-full", scopeFilter === "UNSETTLED" ? "bg-white" : "bg-amber-500")} />
                          <T source={"Unsettled Tours"} />
                          {overviewBalancesPending ? <Skeleton className="size-3 rounded-full" /> : <span>({negativeBalancesData?.debtorCount ?? "—"})</span>}
                        </button>
                      </AppTooltip>
                      <AppTooltip content={translateUi("Show agencies with negative wallet balances to review or send payment reminders")}>
                        <button
                          type="button"
                          onClick={() => setScopeFilter("WALLETS")}
                          className={cn(
                            "px-2.5 sm:px-3 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap",
                            scopeFilter === "WALLETS"
                              ? "bg-rose-600 text-white shadow-2xs font-bold"
                              : "text-rose-700 dark:text-rose-400 hover:bg-rose-500/10"
                          )}
                        >
                          <span className={cn("size-1.5 rounded-full", scopeFilter === "WALLETS" ? "bg-white" : "bg-rose-500")} />
                          <T source={"Negative Wallets"} /> ({walletDeficitCount})
                        </button>
                      </AppTooltip>
                    </div>

                    {/* View Switcher: Table vs Cards (Desktop Only) */}
                    {scopeFilter !== "WALLETS" && (
                      <div className="hidden md:flex items-center p-1 bg-muted/40 rounded-xl border border-border/60 shrink-0">
                        <button
                          type="button"
                          onClick={() => setDirectoryView("table")}
                          className={cn(
                            "p-1.5 rounded-lg transition-colors cursor-pointer",
                            directoryView === "table"
                              ? "fp-selected-control shadow-2xs"
                              : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                          )}
                          aria-label={translateUi("Table view")}
                        >
                          <List className="size-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDirectoryView("grid")}
                          className={cn(
                            "p-1.5 rounded-lg transition-colors cursor-pointer",
                            directoryView === "grid"
                              ? "fp-selected-control shadow-2xs"
                              : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                          )}
                          aria-label={translateUi("Grid view")}
                        >
                          <LayoutGrid className="size-4" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {scopeFilter === "WALLETS" ? (
                  <DailyNegativeBalancesDesk
                    onSelectPartner={(selectedId) => {
                      handleSelectPartner(selectedId);
                    }}
                    onRefresh={() => {
                      void loadNegativeBalances();
                      setFinanceRevision((r) => r + 1);
                    }}
                    searchQuery={partnerSearchQuery}
                    onSearchChange={setPartnerSearchQuery}
                  />
                ) : (
                  <>
                    {partnerLookup.loading && !partnerSearchQuery && displayedPartners.length === 0 ? (
                      <div className="space-y-3 animate-in fade-in-50 duration-200">
                        {/* Desktop Table Skeleton */}
                        <div className="hidden md:block rounded-2xl border border-border/80 bg-card shadow-2xs overflow-hidden">
                          <div className="p-4 space-y-3">
                            {[1, 2, 3, 4, 5].map((i) => (
                              <div key={i} className="flex items-center justify-between gap-4 py-2 animate-pulse">
                                <div className="flex items-center gap-3">
                                  <div className="size-8 rounded-lg bg-muted" />
                                  <div className="space-y-1.5">
                                    <div className="h-3.5 w-36 rounded bg-muted" />
                                    <div className="h-2.5 w-24 rounded bg-muted/60" />
                                  </div>
                                </div>
                                <div className="h-5 w-16 rounded-full bg-muted" />
                                <div className="h-5 w-28 rounded-md bg-muted" />
                                <div className="h-8 w-24 rounded-xl bg-muted" />
                              </div>
                            ))}
                          </div>
                        </div>
                        {/* Mobile Cards Skeleton */}
                        <div className="md:hidden space-y-3">
                          {[1, 2, 3, 4].map((i) => (
                            <div key={i} className="rounded-2xl border border-border/80 bg-card p-3.5 space-y-3 shadow-2xs animate-pulse">
                              <div className="flex items-start justify-between">
                                <div className="flex items-center gap-3">
                                  <div className="size-10 rounded-xl bg-muted" />
                                  <div className="space-y-1.5">
                                    <div className="h-3.5 w-32 rounded bg-muted" />
                                    <div className="h-2.5 w-20 rounded bg-muted/60" />
                                  </div>
                                </div>
                                <div className="h-5 w-14 rounded-full bg-muted" />
                              </div>
                              <div className="h-9 w-full rounded-xl bg-muted/50" />
                              <div className="flex items-center justify-between pt-1">
                                <div className="flex gap-1.5">
                                  <div className="h-6 w-20 rounded-lg bg-muted" />
                                  <div className="h-6 w-16 rounded-lg bg-muted" />
                                </div>
                                <div className="h-7 w-24 rounded-lg bg-muted" />
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : displayedPartners.length === 0 ? (
                      <Card className="border-dashed border-2 border-border/80">
                        <CardContent className="flex flex-col items-center justify-center p-12 text-center space-y-2">
                          <Building2 className="size-8 text-muted-foreground" />
                          <h4 className="text-sm font-bold text-foreground"><T source={"No Partner Agencies Found"} /></h4>
                          <p className="text-xs text-muted-foreground max-w-sm"><T source={"No partner travel agencies match the current filter or search query."} /></p>
                        </CardContent>
                      </Card>
                    ) : directoryView === "table" ? (
                      /* Clean, compact, professional Table view */
                      <>
                        {/* Desktop Table View */}
                        <div className="hidden md:block rounded-2xl border border-border/80 bg-card shadow-2xs overflow-hidden">
                          <div className="w-full">
                            <table className="w-full text-xs text-start border-collapse table-auto">
                              <thead className="select-none bg-muted/40">
                                <tr className="border-b border-border/70">
                                  <th scope="col" className="py-3.5 px-4 text-start font-bold uppercase tracking-wider text-[11px] text-muted-foreground first:rounded-tl-2xl w-[26%] lg:w-[24%]">
                                    <T source={"Partner Agency"} />
                                  </th>
                                  <th scope="col" className="py-3.5 px-3 text-start font-bold uppercase tracking-wider text-[11px] text-muted-foreground w-[12%] lg:w-[10%]">
                                    <T source={"Account Status"} />
                                  </th>
                                  <th scope="col" className="py-3.5 px-4 text-start font-bold uppercase tracking-wider text-[11px] text-muted-foreground">
                                    <div className="inline-flex items-center gap-1.5 flex-wrap">
                                      <span><T source={"Settlement Position"} /></span>
                                      <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded-full tracking-normal normal-case">
                                        ({activePeriodLabel})
                                      </span>
                                    </div>
                                  </th>
                                  <th scope="col" className="py-3.5 px-4 text-end font-bold uppercase tracking-wider text-[11px] text-muted-foreground last:rounded-tr-2xl w-[190px] xl:w-[220px]">
                                    <T source={"Action"} />
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-border/60">
                                {displayedPartners.map((p) => {
                                  const owesAmount = debtorLiabilityMap.get(p.id);
                                  const theme = getPartnerAvatarTheme(p.id, p.displayName || p.legalName);
                                  const initial = p.displayName ? p.displayName[0]?.toUpperCase() : p.legalName[0]?.toUpperCase();
                                  return (
                                    <tr
                                      key={p.id}
                                      tabIndex={0}
                                      role="button"
                                      onClick={() => {
                                        handleSelectPartner(p.id);
                                      }}
                                      onKeyDown={(e) => {
                                        if (e.key === "Enter" || e.key === " ") {
                                          handleSelectPartner(p.id);
                                        }
                                      }}
                                      className="group hover:bg-[#d4af37]/[0.05] transition-colors cursor-pointer"
                                    >
                                      <td className="py-3 px-4">
                                        <div className="flex items-center gap-3 min-w-0">
                                          <div className={cn("grid size-8 place-items-center rounded-lg font-bold text-xs shrink-0 border transition-all duration-200", theme.bg, theme.hover)}>
                                            {initial}
                                          </div>
                                          <div className="min-w-0 flex-1">
                                            <p className="font-bold text-xs text-foreground group-hover:text-amber-700 dark:group-hover:text-amber-400 transition-colors truncate">
                                              {p.displayName || p.legalName}
                                            </p>
                                            <p className="text-[11px] text-muted-foreground truncate">{p.legalName}</p>
                                          </div>
                                        </div>
                                      </td>
                                      <td className="py-3 px-3 whitespace-nowrap">
                                        <span className={cn(
                                          "text-[10px] font-semibold px-2 py-0.5 rounded-full border inline-flex items-center",
                                          p.status === "ACTIVE"
                                            ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20"
                                            : "bg-muted text-muted-foreground border-border"
                                        )}>
                                          <LocalizedCode value={p.status} />
                                        </span>
                                      </td>
                                      <td className="py-3 px-4">
                                        {overviewBalancesPending ? <Skeleton className="h-4 w-20 max-w-full" />
                                          : !negativeBalancesData ? <span className="text-muted-foreground">—</span> : owesAmount ? (
                                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono font-bold text-rose-600 dark:text-rose-400">
                                            <div className="inline-flex items-center gap-1 shrink-0">
                                              <AlertTriangle className="size-3.5 shrink-0 text-rose-500" />
                                              <span className="text-[10px] font-sans font-medium text-rose-600/90 dark:text-rose-400/90 px-1.5 py-0.5 rounded-md bg-rose-500/10 border border-rose-500/20">
                                                <T source={"Due"} />
                                              </span>
                                            </div>
                                            <div className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                                              {owesAmount.split(" · ").map((item, idx, arr) => (
                                                <span key={idx} className="inline-flex items-center whitespace-nowrap">
                                                  {item}
                                                  {idx < arr.length - 1 && (
                                                    <span className="ms-1.5 text-muted-foreground/40 font-normal">·</span>
                                                  )}
                                                </span>
                                              ))}
                                            </div>
                                          </div>
                                        ) : creditorLiabilityMap.has(p.id) ? (
                                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                                            <div className="inline-flex items-center gap-1 shrink-0">
                                              <TrendingUp className="size-3.5 shrink-0 text-emerald-500" />
                                              <span className="text-[10px] font-sans font-medium text-emerald-600/90 dark:text-emerald-400/90 px-1.5 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/20">
                                                <T source={"Credit"} />
                                              </span>
                                            </div>
                                            <div className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                                              {creditorLiabilityMap.get(p.id)?.split(" · ").map((item, idx, arr) => (
                                                <span key={idx} className="inline-flex items-center whitespace-nowrap">
                                                  {item}
                                                  {idx < arr.length - 1 && (
                                                    <span className="ms-1.5 text-muted-foreground/40 font-normal">·</span>
                                                  )}
                                                </span>
                                              ))}
                                            </div>
                                          </div>
                                        ) : negativeBalancesData ? (
                                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                                            <CheckCircle2 className="size-3.5 shrink-0 text-emerald-500/80" />
                                            <span><T source={"Settled ($0.00)"} /></span>
                                          </span>
                                        ) : (
                                          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                                            <span>—</span>
                                          </span>
                                        )}
                                      </td>
                                      <td className="py-3 px-4 text-end whitespace-nowrap">
                                        <div className="flex items-center justify-end gap-1.5">
                                          <AppTooltip content={translateUi("Open agency statements")}>
                                            <Link
                                              href={`/statements?partnerId=${encodeURIComponent(p.id)}`}
                                              onClick={(e) => e.stopPropagation()}
                                              className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-1.5 rounded-lg border border-border/80 hover:bg-muted text-muted-foreground hover:text-foreground transition shrink-0"
                                              aria-label={translateUi("Open agency statements")}
                                            >
                                              <FileText className="size-3 shrink-0" />
                                              <span className="hidden 2xl:inline"><T source="Statements" /></span>
                                            </Link>
                                          </AppTooltip>
                                          <AppTooltip content={translateUi("Open agency wallet")}>
                                            <Link
                                              href={`/wallets?view=partner&partnerId=${encodeURIComponent(p.id)}`}
                                              onClick={(e) => e.stopPropagation()}
                                              className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-1.5 rounded-lg border border-border/80 hover:bg-muted text-muted-foreground hover:text-foreground transition shrink-0"
                                              aria-label={translateUi("Open agency wallet")}
                                            >
                                              <Wallet className="size-3 shrink-0" />
                                              <span className="hidden 2xl:inline"><T source="Wallet" /></span>
                                            </Link>
                                          </AppTooltip>
                                          <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              handleSelectPartner(p.id);
                                            }}
                                            className="h-8 text-xs font-semibold px-2.5 sm:px-3 gap-1.5 rounded-xl cursor-pointer group-hover:bg-[#d4af37] group-hover:text-[#0b1329] group-hover:border-[#d4af37] hover:bg-[#e6c55a] hover:text-[#0b1329] hover:border-[#e6c55a] transition-all shadow-2xs shrink-0"
                                          >
                                            <span><T source={"Open Ledger"} /></span>
                                            <ArrowRight className="size-3 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 shrink-0" />
                                          </Button>
                                        </div>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>

                        {/* Mobile Responsive Cards View */}
                        <div className="md:hidden space-y-3">
                          {displayedPartners.map((p) => {
                            const owesAmount = debtorLiabilityMap.get(p.id);
                            const theme = getPartnerAvatarTheme(p.id, p.displayName || p.legalName);
                            const initial = p.displayName ? p.displayName[0]?.toUpperCase() : p.legalName[0]?.toUpperCase();

                            return (
                              <div
                                key={p.id}
                                role="button"
                                tabIndex={0}
                                onClick={() => handleSelectPartner(p.id)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") handleSelectPartner(p.id);
                                }}
                                className="rounded-2xl border border-border/80 bg-card p-3.5 space-y-3 shadow-2xs hover:border-[#d4af37]/60 hover:bg-[#d4af37]/[0.03] transition-all cursor-pointer group"
                              >
                                {/* Top: Avatar, Name, Status */}
                                <div className="flex items-start justify-between gap-2.5">
                                  <div className="flex items-center gap-3 min-w-0">
                                    <div className={cn("grid size-10 place-items-center rounded-xl font-bold text-sm border shrink-0 transition-transform group-hover:scale-105 shadow-2xs", theme.bg)}>
                                      {initial}
                                    </div>
                                    <div className="min-w-0 space-y-0.5">
                                      <p className="font-bold text-xs text-foreground group-hover:text-amber-700 dark:group-hover:text-amber-400 transition-colors truncate">
                                        {p.displayName || p.legalName}
                                      </p>
                                      <p className="text-[11px] text-muted-foreground truncate">{p.legalName}</p>
                                    </div>
                                  </div>
                                  <span className={cn(
                                    "text-[10px] font-semibold px-2 py-0.5 rounded-full border shrink-0",
                                    p.status === "ACTIVE"
                                      ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20"
                                      : "bg-muted text-muted-foreground border-border"
                                  )}>
                                    <LocalizedCode value={p.status} />
                                  </span>
                                </div>

                                {/* Middle: Settlement Position */}
                                <div className="space-y-1.5 p-2.5 rounded-xl bg-muted/40 border border-border/60 text-xs">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
                                      <T source={"Settlement Position"} />
                                    </span>
                                    <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded-full">
                                      {activePeriodLabel}
                                    </span>
                                  </div>
                                  <div>
                                    {overviewBalancesPending ? <Skeleton className="h-4 w-20 max-w-full" />
                                      : !negativeBalancesData ? <span className="text-muted-foreground">—</span> : owesAmount ? (
                                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono font-bold text-rose-600 dark:text-rose-400">
                                        <div className="inline-flex items-center gap-1 shrink-0">
                                          <AlertTriangle className="size-3.5 shrink-0 text-rose-500" />
                                          <span className="text-[10px] font-sans font-medium text-rose-600/90 dark:text-rose-400/90 px-1.5 py-0.5 rounded-md bg-rose-500/10 border border-rose-500/20">
                                            <T source={"Due"} />
                                          </span>
                                        </div>
                                        <div className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                                          {owesAmount.split(" · ").map((item, idx, arr) => (
                                            <span key={idx} className="inline-flex items-center whitespace-nowrap">
                                              {item}
                                              {idx < arr.length - 1 && (
                                                <span className="ms-1.5 text-muted-foreground/40 font-normal">·</span>
                                              )}
                                            </span>
                                          ))}
                                        </div>
                                      </div>
                                    ) : creditorLiabilityMap.has(p.id) ? (
                                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                                        <div className="inline-flex items-center gap-1 shrink-0">
                                          <TrendingUp className="size-3.5 shrink-0 text-emerald-500" />
                                          <span className="text-[10px] font-sans font-medium text-emerald-600/90 dark:text-emerald-400/90 px-1.5 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/20">
                                            <T source={"Credit"} />
                                          </span>
                                        </div>
                                        <div className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                                          {creditorLiabilityMap.get(p.id)?.split(" · ").map((item, idx, arr) => (
                                            <span key={idx} className="inline-flex items-center whitespace-nowrap">
                                              {item}
                                              {idx < arr.length - 1 && (
                                                <span className="ms-1.5 text-muted-foreground/40 font-normal">·</span>
                                              )}
                                            </span>
                                          ))}
                                        </div>
                                      </div>
                                    ) : negativeBalancesData ? (
                                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                                        <CheckCircle2 className="size-3.5 shrink-0 text-emerald-500/80" />
                                        <span><T source={"Settled ($0.00)"} /></span>
                                      </span>
                                    ) : (
                                      <span className="text-xs text-muted-foreground">—</span>
                                    )}
                                  </div>
                                </div>

                                {/* Bottom: Quick Links & Open Ledger Button */}
                                <div className="pt-1 flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5">
                                    <Link
                                      href={`/statements?partnerId=${encodeURIComponent(p.id)}`}
                                      onClick={(e) => e.stopPropagation()}
                                      className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-lg border border-border/80 hover:bg-muted text-muted-foreground hover:text-foreground transition"
                                    >
                                      <FileText className="size-3" />
                                      <span><T source="Statements" /></span>
                                    </Link>
                                    <Link
                                      href={`/wallets?view=partner&partnerId=${encodeURIComponent(p.id)}`}
                                      onClick={(e) => e.stopPropagation()}
                                      className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-lg border border-border/80 hover:bg-muted text-muted-foreground hover:text-foreground transition"
                                    >
                                      <Wallet className="size-3" />
                                      <span><T source="Wallet" /></span>
                                    </Link>
                                  </div>

                                  <Button
                                    type="button"
                                    variant="default"
                                    size="sm"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleSelectPartner(p.id);
                                    }}
                                    className="h-7 text-xs font-semibold gap-1 px-3 rounded-lg bg-[#0b1329] text-white hover:bg-[#162347] dark:bg-[#d4af37] dark:text-[#0b1329] dark:hover:bg-[#e6c55a]"
                                  >
                                    <span><T source={"Open Ledger"} /></span>
                                    <ArrowRight className="size-3 transition-transform group-hover:translate-x-0.5 rtl:rotate-180" />
                                  </Button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </>
                    ) : (
                      /* Refined Grid view */
                      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {displayedPartners.map((p) => {
                          const owesAmount = debtorLiabilityMap.get(p.id);
                          const theme = getPartnerAvatarTheme(p.id, p.displayName || p.legalName);
                          const initial = p.displayName ? p.displayName[0]?.toUpperCase() : p.legalName[0]?.toUpperCase();
                          return (
                            <div
                              key={p.id}
                              role="button"
                              tabIndex={0}
                              onClick={() => {
                                handleSelectPartner(p.id);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  handleSelectPartner(p.id);
                                }
                              }}
                              className="group relative text-start p-4 rounded-2xl border border-border/80 bg-card hover:border-[#d4af37]/60 hover:bg-[#d4af37]/[0.04] transition-all shadow-2xs cursor-pointer flex flex-col justify-between space-y-3"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-3 min-w-0">
                                  <div className={cn("grid size-9.5 place-items-center rounded-xl font-bold text-xs shrink-0 border transition-all duration-200", theme.bg, theme.hover)}>
                                    {initial}
                                  </div>
                                  <div className="min-w-0">
                                    <p className="font-bold text-xs text-foreground group-hover:text-amber-700 dark:group-hover:text-amber-400 transition-colors truncate">
                                      {p.displayName || p.legalName}
                                    </p>
                                    <p className="text-[11px] text-muted-foreground truncate">{p.legalName}</p>
                                  </div>
                                </div>
                                <span className={cn(
                                  "text-[10px] font-semibold px-2 py-0.5 rounded-full border shrink-0",
                                  p.status === "ACTIVE"
                                    ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20"
                                    : "bg-muted text-muted-foreground border-border"
                                )}>
                                  <LocalizedCode value={p.status} />
                                </span>
                              </div>

                              <div className="pt-2 border-t border-border/60 flex items-center justify-between text-xs">
                                <div>
                                  {overviewBalancesPending ? <Skeleton className="h-4 w-20 max-w-full" />
                                    : !negativeBalancesData ? <span className="text-muted-foreground">—</span> : owesAmount ? (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-mono font-bold px-2.5 py-0.5 rounded-full bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/20">
                                      <AlertTriangle className="size-3 text-rose-600 shrink-0" />
                                      <span><T source={"Due:"} /> {owesAmount}</span>
                                    </span>
                                  ) : creditorLiabilityMap.has(p.id) ? (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                                      <TrendingUp className="size-3 text-emerald-600 shrink-0" />
                                      <span><T source={"Credit:"} /> {creditorLiabilityMap.get(p.id)}</span>
                                    </span>
                                  ) : negativeBalancesData ? (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-muted text-muted-foreground border border-border">
                                      <CheckCircle2 className="size-3 text-emerald-500/80" />
                                      <T source={"Settled ($0.00)"} />
                                    </span>
                                  ) : (
                                    <span className="text-[11px] text-muted-foreground">—</span>
                                  )}
                                </div>

                                <div className="flex items-center gap-2">
                                  <AppTooltip content={translateUi("Open agency statements")}>
                                    <Link
                                      href={`/statements?partnerId=${encodeURIComponent(p.id)}`}
                                      onClick={(e) => e.stopPropagation()}
                                      className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition"
                                      aria-label={translateUi("Open agency statements")}
                                    >
                                      <FileText className="size-3.5" />
                                    </Link>
                                  </AppTooltip>
                                  <AppTooltip content={translateUi("Open agency wallet")}>
                                    <Link
                                      href={`/wallets?view=partner&partnerId=${encodeURIComponent(p.id)}`}
                                      onClick={(e) => e.stopPropagation()}
                                      className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition"
                                      aria-label={translateUi("Open agency wallet")}
                                    >
                                      <Wallet className="size-3.5" />
                                    </Link>
                                  </AppTooltip>
                                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-400 group-hover:underline">
                                    <span><T source={"Open Ledger"} /></span>
                                    <ArrowRight className="size-3 transition-transform group-hover:translate-x-0.5 rtl:rotate-180" />
                                  </span>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    <div className="flex flex-col items-stretch gap-2 text-xs text-muted-foreground px-1 sm:flex-row sm:items-center sm:justify-between">
                      <span>{partnerLookup.total} <T source={"agencies registered"} /></span>
                      <LookupPages lookup={partnerLookup} />
                    </div>
                  </>
                )}
              </div>
            )}

            {overviewTab === "reviews" && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-4 rounded-2xl border border-border/80 bg-card shadow-2xs">
                  <div>
                    <div className="flex items-center gap-2">
                      <ShieldAlert className="size-4 text-amber-600 shrink-0" />
                      <h2 className="text-sm font-bold text-foreground">
                        <T source={"Platform Audit & Financial Reviews Queue"} />
                      </h2>
                      {reviews.length > 0 && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/20">
                          {reviews.length} <T source={"Flagged"} />
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      <T source={"Completed bookings across all partner agencies with collection variances or audit holds."} />
                    </p>
                  </div>
                </div>

                {financialProcessing && financialProcessing.unposted > 0 && <div role="status" className="rounded-xl border border-amber-400/40 bg-amber-500/10 p-4 text-sm">
                  <p className="font-semibold"><T source="Completed bookings awaiting financial posting" />: {financialProcessing.unposted}</p>
                  <p className="mt-1 text-xs"><T source="Missing commercial snapshot" />: {financialProcessing.missingSnapshot} · <T source="Missing service end time" />: {financialProcessing.missingEndTime}</p>
                  <p className="mt-1 text-xs text-muted-foreground"><T source="This count includes reviews and background retries. An empty review queue does not prove that every booking has posted." /></p>
                </div>}
                {reviews.length === 0 ? (
                  <Card className="border-dashed border-2 border-border/80 shadow-2xs">
                    <CardContent className="flex flex-col items-center justify-center p-12 text-center space-y-3">
                      <div className="grid size-12 place-items-center rounded-2xl bg-emerald-500/10 text-emerald-600">
                        <ShieldCheck className="size-6" />
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-foreground">
                          <T source={reviewError ? "Financial reviews unavailable" : reviewsLoading ? "Loading financial reviews…" : "No Financial Reviews Pending"} />
                        </h3>
                        <p className="text-xs text-muted-foreground max-w-sm mt-1">
                          {reviewError ? <span role="alert"><T source={reviewError} /></span> : reviewsLoading ? null : <T source={queryBookingId ? "No pending review remains for this booking, or it is unavailable to your role." : "No pending financial review records. Check unposted completions separately."} />}
                        </p>
                        {reviewError && <Button className="mt-3" variant="outline" onClick={() => setFinanceRevision(n => n + 1)}><T source="Retry" /></Button>}
                      </div>
                    </CardContent>
                  </Card>
                ) : (
                  <div className="space-y-3">
                    {reviews.map((review) => (
                      <div
                        key={review.bookingId}
                        className="p-4 rounded-2xl border border-border/80 bg-card hover:border-amber-500/40 transition-colors shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="grid size-9 place-items-center rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 shrink-0 border border-amber-500/20">
                            <ShieldAlert className="size-4.5" />
                          </div>
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono font-bold text-xs text-foreground">
                                {review.booking.officialReference || review.bookingId}
                              </span>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/20">
                                <T source={"Audit Hold"} />
                              </span>
                            </div>
                            <p className="text-xs text-muted-foreground">
                              <span className="font-semibold text-foreground/80"><T source={"Trigger Reason:"} /></span>{" "}
                              {review.reasonCodes.map((r) => localizedCode(r, translateUi)).join(", ")}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 self-start sm:self-auto shrink-0 flex-wrap">
                          {review.booking.partnerCompanyId && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                handleSelectPartner(review.booking.partnerCompanyId!);
                              }}
                              className="h-8 text-xs gap-1.5 rounded-xl cursor-pointer"
                            >
                              <Building2 className="size-3.5" />
                              <span><T source={"View Partner"} /></span>
                            </Button>
                          )}
                          <Button asChild permission="bookings.complete" variant="default" size="sm" className="h-8 text-xs gap-1.5 rounded-xl font-semibold shadow-2xs">
                            <Link href={`/bookings?financialReviewBookingId=${encodeURIComponent(review.bookingId)}`}>
                              <span><T source="Review booking finances" /></span>
                              <ArrowUpRight className="size-3" />
                            </Link>
                          </Button>
                        </div>
                      </div>
                    ))}

                    {/* Only render pagination when there are actually multiple pages of reviews */}
                    {(reviews.length > 25 || reviewPages.cursor || reviewCursor) && (
                      <Pagination navigation={reviewPages} nextCursor={reviewCursor} count={reviews.length} busy={busy || reviewsLoading} />
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <Card className="border-dashed border-2 border-border/80">
            <CardContent className="flex flex-col items-center justify-center p-12 text-center space-y-3">
              <div className="grid size-14 place-items-center rounded-2xl bg-primary/10 text-primary">
                <WalletCards className="size-7" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-bold text-foreground"><T source={"Select a Partner to View Finance"} /></h3>
                <p className="text-xs text-muted-foreground max-w-md"><T source={"Choose an agency from the partner scope selector above to inspect currency balances, verify payments, or post double-entry ledger adjustments."} /></p>
              </div>
            </CardContent>
          </Card>
        )
      )}

      {/* 7. Dialog Modals */}

      {/* Modal 1: Record Money Transfer */}
      <DialogRoot
        open={transferModalOpen}
        onOpenChange={(open) => {
          setTransferModalOpen(open);
          if (!open) {
            setError(null);
            setTransferReceiptFile(null);
            setTransferReceiptId(null);
            setTransferAttempted(false);
            setTransferDragOver(false);
          }
        }}
      >
        <DialogContent className="max-w-lg sm:max-w-xl p-0 overflow-hidden rounded-3xl">
          <form onSubmit={(e) => handleRecordTransfer(e, duplicateConflict ? true : undefined)} className="flex flex-col flex-1 min-h-0 overflow-hidden">
            <DialogHeader className="px-6 py-4 bg-muted/20 border-b border-border/70">
              <div className="flex items-center gap-3">
                <div className="grid size-10 place-items-center rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 shrink-0">
                  <ArrowDownLeft className="size-5" />
                </div>
                <div>
                  <DialogTitle className="text-base font-bold text-foreground">
                    <T source={"Record Money Transfer"} />
                  </DialogTitle>
                  <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                    <T source={"Post verified settlement funds to reduce partner debt on the immutable ledger."} />
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>

            <DialogBody className="space-y-4 px-6 py-5 overflow-y-auto max-h-[75vh]">
              {/* Settlement Target Banner */}
              <div className="flex items-center justify-between p-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 text-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="grid size-7 place-items-center rounded-lg bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-bold text-xs shrink-0">
                    <ArrowDownLeft className="size-4" />
                  </div>
                  <div className="min-w-0">
                    <span className="font-bold text-emerald-950 dark:text-emerald-100 block truncate">
                      <T source={"Incoming Partner Settlement"} />
                      {selectedPartner && (
                        <span className="font-medium text-emerald-800/80 dark:text-emerald-300/80 ms-1.5">
                          ({selectedPartner.displayName || selectedPartner.legalName})
                        </span>
                      )}
                    </span>
                    <p className="text-[10px] text-emerald-800/70 dark:text-emerald-300/70">
                      <T source={"Reduces partner's outstanding receivable balance on the platform"} />
                    </p>
                  </div>
                </div>
                {primaryBalance && (
                  <div className="text-end font-mono text-xs font-bold text-rose-600 dark:text-rose-400 shrink-0">
                    <span className="text-[10px] font-sans font-normal text-muted-foreground block">
                      <T source={"Current Due"} />
                    </span>
                    {primaryBalance.displayAmount} {primaryBalance.currencyCode}
                  </div>
                )}
              </div>

              {/* Core Payment Details Grid */}
              <div className="grid gap-3 sm:grid-cols-2">
                {/* Currency */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground">
                    <T source={"Currency"} /><span className="text-rose-500 ms-0.5">*</span>
                  </label>
                  <Select
                    value={currencyCode}
                    onChange={(e) => setCurrencyCode(e.target.value)}
                    className="h-9.5 w-full rounded-xl border border-input/80 bg-background px-3 text-xs font-mono shadow-2xs"
                    required
                  >
                    <option value=""><T source={"Select currency"} /></option>
                    {eligibleCurrencies.map((item) => (
                      <option key={item.currencyCode} value={item.currencyCode}>
                        {item.currencyCode} ({item.displayAmount} <T source={"balance"} />)
                      </option>
                    ))}
                  </Select>
                </div>

                {/* Amount */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-foreground">
                      <T source={"Amount"} /><span className="text-rose-500 ms-0.5">*</span>
                    </label>
                    {currencyCode && (
                      <button
                        type="button"
                        onClick={() => {
                          const targetBal = eligibleCurrencies.find((b) => b.currencyCode === currencyCode);
                          if (targetBal && targetBal.displayAmount !== "0.00") setAmount(targetBal.displayAmount);
                        }}
                        className="text-[11px] text-[#b8932a] dark:text-[#e6c55a] hover:underline font-semibold cursor-pointer"
                      >
                        <T source={"Fill balance"} />
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Input
                      inputMode="decimal"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      placeholder="0.00"
                      required
                      className={cn(
                        "h-9.5 text-xs font-mono font-bold ps-3 pe-12 rounded-xl",
                        transferAmountError && "border-rose-500 ring-1 ring-rose-500/40"
                      )}
                    />
                    <span className="absolute end-3 top-1/2 -translate-y-1/2 text-[10px] font-mono font-bold text-muted-foreground pointer-events-none">
                      {currencyCode || translateUi("USD")}
                    </span>
                  </div>
                  {transferAmountError && (
                    <p className="text-[10px] text-rose-600 dark:text-rose-400 font-medium animate-in fade-in duration-150">
                      <T source={transferAmountError} />
                    </p>
                  )}
                </div>

                {/* Payment Method */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-foreground">
                      <T source={"Payment Method"} /><span className="text-rose-500 ms-0.5">*</span>
                    </label>
                    {chosenMethod?.requiresReceipt && (
                      <span className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold">
                        <T source={"Receipt required"} />
                      </span>
                    )}
                  </div>
                  <Select
                    value={methodCode}
                    onChange={(e) => setMethodCode(e.target.value)}
                    className={cn(
                      "h-9.5 w-full rounded-xl border border-input/80 bg-background px-3 text-xs shadow-2xs",
                      transferMethodError && "border-rose-500 ring-1 ring-rose-500/40"
                    )}
                    required
                  >
                    {availableMethods.length === 0 ? (
                      <option value="" disabled><T source={"No payment methods available"} /></option>
                    ) : (
                      availableMethods.map((m) => (
                        <option key={m.code} value={m.code}>
                          {paymentMethodName(m.code)}
                        </option>
                      ))
                    )}
                  </Select>
                  {transferMethodError && (
                    <p className="text-[10px] text-rose-600 dark:text-rose-400 font-medium animate-in fade-in duration-150">
                      <T source={transferMethodError} />
                    </p>
                  )}
                </div>

                {/* Reference */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-foreground">
                      <T source={"Reference / Slip #"} />
                      {chosenMethod?.requiresReference && <span className="text-rose-500 ms-0.5">*</span>}
                    </label>
                    {!chosenMethod?.requiresReference && (
                      <span className="text-[10px] text-muted-foreground"><T source={"(Optional)"} /></span>
                    )}
                  </div>
                  <Input
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    placeholder={translateUi("Bank wire / invoice ref")}
                    maxLength={160}
                    required={Boolean(chosenMethod?.requiresReference)}
                    className={cn(
                      "h-9.5 text-xs font-mono rounded-xl",
                      transferReferenceError && "border-rose-500 ring-1 ring-rose-500/40"
                    )}
                  />
                  {transferReferenceError && (
                    <p className="text-[10px] text-rose-600 dark:text-rose-400 font-medium animate-in fade-in duration-150">
                      <T source={transferReferenceError} />
                    </p>
                  )}
                </div>
              </div>

              {/* Modern Receipt Proof Upload Zone */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                    <Receipt className="size-3.5 text-primary" />
                    <span><T source={"Receipt Proof Document"} /></span>
                  </label>
                  <span className="text-[10px] font-semibold">
                    {chosenMethod?.requiresReceipt ? (
                      <span className="text-rose-600 dark:text-rose-400 font-bold"><T source={"Mandatory for Bank Wire"} /></span>
                    ) : (
                      <span className="text-muted-foreground"><T source={"(Optional bank slip)"} /></span>
                    )}
                  </span>
                </div>

                {transferReceiptFile ? (
                  <div className="flex items-center justify-between p-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 text-xs shadow-2xs">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="grid size-9 place-items-center rounded-xl bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-bold text-xs shrink-0">
                        {transferReceiptFile.name.endsWith('.pdf') ? translateUi("PDF") : translateUi("IMG")}
                      </div>
                      <div className="min-w-0">
                        <code className="font-sans font-bold block truncate text-foreground text-xs">{transferReceiptFile.name}</code>
                        <p className="text-[10px] text-muted-foreground font-mono">
                          <code>{(transferReceiptFile.size / 1024).toFixed(1)} KB</code> · <span className="text-emerald-700 dark:text-emerald-300 font-sans font-semibold"><T source={"Attached & ready to post"} /></span>
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setTransferReceiptFile(null);
                        setTransferReceiptId(null);
                      }}
                      className="h-7 text-xs text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer gap-1 rounded-lg"
                    >
                      <X className="size-3" />
                      <span className="text-[11px]"><T source={"Remove"} /></span>
                    </Button>
                  </div>
                ) : (
                  <label
                    onDragOver={(e) => { e.preventDefault(); setTransferDragOver(true); }}
                    onDragLeave={() => setTransferDragOver(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setTransferDragOver(false);
                      const file = e.dataTransfer.files?.[0];
                      if (file) { setTransferReceiptFile(file); setTransferReceiptId(null); }
                    }}
                    className={cn(
                      "p-3.5 rounded-2xl border-2 border-dashed text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-1",
                      transferDragOver
                        ? "border-primary bg-primary/10"
                        : transferReceiptError
                        ? "border-rose-500/60 bg-rose-500/[0.04]"
                        : chosenMethod?.requiresReceipt
                        ? "border-amber-500/40 bg-amber-500/[0.03] hover:border-amber-500/70"
                        : "border-border/80 bg-muted/20 hover:border-primary/50 hover:bg-muted/30"
                    )}
                  >
                    <div className="grid size-8 place-items-center rounded-xl bg-background border border-border/80 text-primary shadow-2xs">
                      <Upload className="size-3.5" />
                    </div>
                    <div className="space-y-0.5">
                      <p className="text-xs font-semibold text-foreground">
                        <span className="text-primary hover:underline"><T source={"Click to browse"} /></span>{" "}
                        <T source={"or drag and drop receipt proof"} />
                      </p>
                      <p className="text-[10px] text-muted-foreground">
                        <T source={"Accepted: PDF, JPG, PNG, WEBP (Max 5MB)"} />
                      </p>
                    </div>
                    <input
                      ref={transferFileInputRef}
                      type="file"
                      accept="application/pdf,image/jpeg,image/png,image/webp"
                      disabled={busy}
                      onChange={(event) => {
                        setTransferReceiptFile(event.target.files?.[0] ?? null);
                        setTransferReceiptId(null);
                      }}
                      className="hidden"
                    />
                  </label>
                )}
                <UploadPhotoTools file={transferReceiptFile} disabled={busy} onBusyChange={setBusy} onChange={file => { setTransferReceiptFile(file); setTransferReceiptId(null); }} />
                {transferReceiptError && (
                  <p className="text-[10px] text-rose-600 dark:text-rose-400 font-medium animate-in fade-in duration-150">
                    <T source={transferReceiptError} />
                  </p>
                )}
              </div>

              {/* Payment Destination (Monthly Settlement Model) */}
              <div className="p-3.5 rounded-2xl border border-border/70 bg-muted/20 space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <Coins className="size-3.5 text-primary" />
                  <span><T source="Account Settlement (Monthly Billing)" /></span>
                </div>
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  <T source="Incoming bank payments credit the partner's account to settle monthly tour statements. All bookings for the month settle together at month-end." />
                </p>
              </div>

              {/* Audit Note */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-foreground">
                    <T source={"Audit Note"} />
                  </label>
                  <span className="text-[10px] text-muted-foreground"><T source={"(Optional memo / booking ref)"} /></span>
                </div>
                <Input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={translateUi("Optional memo or booking reference for audit traceability...")}
                  maxLength={1000}
                  className="h-9.5 text-xs rounded-xl"
                />
              </div>

              {/* Optional Collapsible Bank Payment Evidence & Multi-Split */}
              <div className="rounded-xl border border-border/80 bg-muted/20 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowEvidenceFields((prev) => !prev)}
                  className="w-full flex items-center justify-between p-2.5 text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-muted/40 transition cursor-pointer"
                >
                  <div className="flex items-center gap-1.5">
                    <Sliders className="size-3.5 text-primary" />
                    <span><T source={"Link Existing Payment Evidence or Split Receipt (Optional)"} /></span>
                  </div>
                  <ChevronDown className={cn("size-3.5 transition-transform duration-200", showEvidenceFields && "rotate-180")} />
                </button>
                {showEvidenceFields && (
                  <div className="p-3 border-t border-border/60 bg-background/50">
                    <BankPaymentEvidenceFields
                      key={`${base}:${currencyCode}`}
                      base={base}
                      currency={currencyCode}
                      onChange={(value) => {
                        setBankEvidence(value);
                        if (value.reference) setReference(value.reference);
                      }}
                    />
                  </div>
                )}
              </div>

              {/* Duplicate / Matching Evidence Resolution Alert */}
              {duplicateConflict && (
                <div className="p-3.5 rounded-2xl border border-amber-500/40 bg-amber-500/10 text-xs space-y-2.5 animate-in fade-in duration-200">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <span className="font-bold text-amber-900 dark:text-amber-200 block">
                        <T source="Matching Reference Found in Records" />
                      </span>
                      <p className="text-[11px] text-amber-800/90 dark:text-amber-300/90 leading-relaxed">
                        <T source="A previous payment or receipt matches reference" />{" "}
                        <span className="font-mono font-semibold">"{reference}"</span>.{" "}
                        <T source="To record this as an independent, separate bank payment, verify below:" />
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 pt-1">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={duplicatesVerified}
                        onChange={(e) => setDuplicatesVerified(e.target.checked)}
                        className="size-4 rounded border-amber-400 text-[#d4af37] focus:ring-[#d4af37]"
                      />
                      <span className="text-xs font-semibold text-foreground">
                        <T source="I verify this is a distinct, separate bank payment" />
                      </span>
                    </label>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => handleRecordTransfer(undefined, true)}
                      disabled={busy}
                      className="h-8 px-3.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs transition cursor-pointer shrink-0 shadow-xs"
                    >
                      <T source="Verify & Post Now" />
                    </Button>
                  </div>
                </div>
              )}

              {/* Validation Warning Alert (shown if attempted submit while incomplete) */}
              {transferAttempted && (!isTransferAmountValid || !isTransferMethodValid || !isTransferReferenceValid || !isTransferReceiptValid) && (
                <div className="p-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200 text-xs flex items-center gap-2 animate-in fade-in duration-150">
                  <AlertTriangle className="size-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span className="text-[11px] font-medium leading-snug">
                    <T source="Please resolve the required fields marked above before posting payment." />
                  </span>
                </div>
              )}
            </DialogBody>

            <DialogFooter className="px-6 py-3.5 bg-muted/20 border-t border-border/70 flex items-center justify-end gap-2">
              <Button permission="wallet.view" asChild type="button" variant="outline" size="sm" className="h-9 text-xs rounded-xl">
                <Link href={`/wallets?partnerId=${encodeURIComponent(partnerId)}`}>
                  <Wallet className="size-3.5" />
                  <T source="Open Wallet withdrawals" />
                </Link>
              </Button>
              <DialogClose asChild>
                <Button type="button" variant="outline" size="sm" className="h-9 text-xs rounded-xl cursor-pointer">
                  <T source={"Cancel"} />
                </Button>
              </DialogClose>
              <Button
                permission="finance.record"
                type="submit"
                size="sm"
                disabled={busy}
                className="fp-primary-action gap-1.5 h-9.5 px-5 text-xs font-bold border border-[#d4af37] shadow-xs cursor-pointer rounded-xl transition-all"
              >
                {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <Receipt className="size-3.5" />}
                <span>
                  {duplicateConflict && !duplicatesVerified ? (
                    <T source={"Verify & Post Payment"} />
                  ) : (
                    <>
                      <T source={"Post"} />{" "}{kind === "PAYMENT" ? <T source={"Payment"} /> : <T source={"Payout"} />}
                      {isTransferAmountValid && <T source={"({value0} {value1})"} values={{ value0: (Number(amount).toFixed(2)), value1: (currencyCode) }} />}
                    </>
                  )}
                </span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </DialogRoot>

      {/* Modal 2: Manual Adjustment */}
      <DialogRoot
        open={adjustmentModalOpen}
        onOpenChange={(open) => {
          setAdjustmentModalOpen(open);
          if (!open) setError(null);
        }}
      >
        <DialogContent className="max-w-lg sm:max-w-xl">
          <form onSubmit={handleRecordAdjustment} className="flex flex-col flex-1 min-h-0 overflow-hidden">
            <DialogHeader>
              <DialogTitle><T source={"Post Manual Adjustment"} /></DialogTitle>
              <DialogDescription><T source={"Create a reasoned debit or credit entry on the partner account."} /></DialogDescription>
            </DialogHeader>

            <DialogBody className="space-y-4 py-3">
              {/* Direction Guidance Banner */}
              <div className={cn(
                "flex items-center justify-between p-2.5 rounded-xl border text-xs",
                adjustmentDirection === "DEBIT_PARTNER"
                  ? "border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200"
                  : "border-emerald-500/30 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200"
              )}>
                <div className="flex items-center gap-2">
                  <Scale className="size-4 shrink-0" />
                  <span className="font-bold">
                    {adjustmentDirection === "DEBIT_PARTNER" ? <T source={"Debit Partner Adjustment"} /> : <T source={"Credit Partner Adjustment"} />}
                  </span>
                </div>
                <span className="text-[11px] opacity-85 hidden sm:inline">
                  {adjustmentDirection === "DEBIT_PARTNER"
                    ? <T source={"Increases partner liability (due to FP)"} />
                    : <T source={"Increases partner ledger credit"} />}
                </span>
              </div>

              {/* Direction Segmented Switcher */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground"><T source={"Adjustment Direction"} /></label>
                <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-muted/40 border border-border/70">
                  <button
                    type="button"
                    onClick={() => setAdjustmentDirection("DEBIT_PARTNER")}
                    className={cn(
                      "flex flex-col items-start p-2.5 rounded-xl border transition cursor-pointer text-start",
                      adjustmentDirection === "DEBIT_PARTNER"
                        ? "border-amber-500/50 bg-amber-500/15 text-amber-900 dark:text-amber-200 shadow-2xs font-bold"
                        : "border-transparent bg-transparent text-muted-foreground hover:text-foreground hover:bg-background/60"
                    )}
                  >
                    <span className="text-xs font-bold"><T source={"Debit Partner"} /></span>
                    <span className="text-[10px] font-normal opacity-80"><T source={"Partner owes more (liability)"} /></span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setAdjustmentDirection("CREDIT_PARTNER")}
                    className={cn(
                      "flex flex-col items-start p-2.5 rounded-xl border transition cursor-pointer text-start",
                      adjustmentDirection === "CREDIT_PARTNER"
                        ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-900 dark:text-emerald-200 shadow-2xs font-bold"
                        : "border-transparent bg-transparent text-muted-foreground hover:text-foreground hover:bg-background/60"
                    )}
                  >
                    <span className="text-xs font-bold"><T source={"Credit Partner"} /></span>
                    <span className="text-[10px] font-normal opacity-80"><T source={"FP owes partner (credit)"} /></span>
                  </button>
                </div>
              </div>

              {/* Currency & Amount */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground"><T source={"Currency"} /><span className="text-rose-500">*</span>
                  </label>
                  <Select
                    value={adjustmentCurrency}
                    onChange={(e) => setAdjustmentCurrency(e.target.value.toUpperCase())}
                    className="h-10 w-full rounded-xl border border-input/80 bg-background px-3 text-xs font-mono shadow-2xs"
                    required
                  >
                    <option value="USD"><T source={"USD"} /></option>
                    <option value="EUR"><T source={"EUR"} /></option>
                    <option value="GBP"><T source={"GBP"} /></option>
                    <option value="EGP"><T source={"EGP"} /></option>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground"><T source={"Amount"} /><span className="text-rose-500">*</span>
                  </label>
                  <Input
                    inputMode="decimal"
                    value={adjustmentAmount}
                    onChange={(e) => setAdjustmentAmount(e.target.value)}
                    placeholder="0.00"
                    required
                    className="h-10 text-xs font-mono"
                  />
                </div>
              </div>

              {/* Booking Allocation */}
              <BookingAllocationPicker partnerId={partnerId} currencyCode={adjustmentCurrency}
                value={adjustmentBookingId} onChange={setAdjustmentBookingId} />

              {/* Reason */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-foreground"><T source={"Audit Reason"} /><span className="text-rose-500">*</span>
                  </label>
                  <span className={cn(
                    "text-[10px] font-mono",
                    adjustmentReason.trim().length >= 10 ? "text-emerald-600 font-semibold" : "text-muted-foreground"
                  )}>
                    {adjustmentReason.trim().length}/10 <T source={"chars min"} />
                  </span>
                </div>
                <Input
                  value={adjustmentReason}
                  onChange={(e) => setAdjustmentReason(e.target.value)}
                  placeholder={translateUi("Explain why this adjustment is being made...")}
                  maxLength={500}
                  required
                  className="h-10 text-xs"
                />
              </div>
            </DialogBody>

            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="outline" size="sm" className="h-9 text-xs"><T source={"Cancel"} /></Button>
              </DialogClose>
              <Button permission="finance.adjust"
                type="submit"
                size="sm"
                disabled={
                  busy ||
                  !/^\d+(\.\d{1,2})?$/.test(adjustmentAmount) ||
                  !/^[A-Z]{3}$/.test(adjustmentCurrency) ||
                  adjustmentReason.trim().length < 10
                }
                className="gap-1.5 h-9 text-xs font-semibold"
              >
                {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <Scale className="size-3.5" />}
                <span><T source={"Post Adjustment"} /></span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </DialogRoot>

      {/* Modal 3: Reverse Transfer Confirmation */}
      <DialogRoot
        open={reverseTransferTarget !== null}
        onOpenChange={(open) => {
          if (!open && !busy) {
            setReverseTransferTarget(null);
            setReverseReason("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle><T source={"Confirm Transfer Reversal"} /></DialogTitle>
            <DialogDescription><T source={"This will create a balancing reversal entry on the immutable ledger."} /></DialogDescription>
          </DialogHeader>

          <DialogBody className="space-y-4 py-3">
            {/* Immutability Guidance */}
            <div className="rounded-xl border border-blue-500/20 bg-blue-500/10 p-3 text-xs text-blue-900 dark:text-blue-200 flex items-start gap-2">
              <Info className="size-4 shrink-0 text-blue-600 mt-0.5" />
              <p className="leading-relaxed text-[11px]">
                <T source={"Ledger records are immutable. Reversing this transfer will create an exact opposite balancing posting to neutralize its financial impact."} />
              </p>
            </div>

            {reverseTransferTarget && (
              <div className="rounded-xl border border-border bg-muted/40 p-4 space-y-1.5 text-xs">
                <div className="flex justify-between font-bold text-foreground">
                  <span>
                    {reverseTransferTarget.kind === "PAYMENT" ? <T source={"Partner Payment"} /> : <T source={"Partner Payout"} />}
                  </span>
                  <span>
                    {reverseTransferTarget.amount} {reverseTransferTarget.currencyCode}
                  </span>
                </div>
                <p className="text-[11px] text-muted-foreground"><T source={"Method:"} />{" "}<span className="font-semibold text-foreground">{paymentMethodName(reverseTransferTarget.methodCode, reverseTransferTarget)}</span> • {formatDateTime(reverseTransferTarget.occurredAt)}
                </p>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-foreground"><T source={"Reversal Audit Reason"} /><span className="text-rose-500">*</span>
                </label>
                <span className={cn(
                  "text-[10px] font-mono",
                  reverseReason.trim().length >= 10 ? "text-emerald-600 font-semibold" : "text-muted-foreground"
                )}>
                  {reverseReason.trim().length}/10 <T source={"chars min"} />
                </span>
              </div>
              <Input
                value={reverseReason}
                onChange={(e) => setReverseReason(e.target.value)}
                placeholder={translateUi("Reason for reversing this transfer (min 10 characters)...")}
                maxLength={500}
                required
                className="h-10 text-xs"
              />
            </div>
          </DialogBody>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => setReverseTransferTarget(null)}
              className="h-9 text-xs"
            ><T source={"Cancel"} /></Button>
            <Button permission="finance.reverse"
              type="button"
              variant="destructive"
              size="sm"
              disabled={busy || reverseReason.trim().length < 10}
              onClick={() => void handleReverseTransfer()}
              className="gap-1.5 h-9 text-xs font-semibold"
            >
              {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <RotateCcw className="size-3.5" />}
              <span><T source={"Post Reversal"} /></span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </DialogRoot>

      {/* Modal 4: Reverse Adjustment Confirmation */}
      <DialogRoot
        open={reverseAdjustmentTarget !== null}
        onOpenChange={(open) => {
          if (!open && !busy) {
            setReverseAdjustmentTarget(null);
            setReverseAdjustmentReason("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle><T source={"Confirm Adjustment Reversal"} /></DialogTitle>
            <DialogDescription><T source={"This will create a negative balancing entry to nullify the manual adjustment."} /></DialogDescription>
          </DialogHeader>

          <DialogBody className="space-y-4 py-3">
            {/* Immutability Guidance */}
            <div className="rounded-xl border border-blue-500/20 bg-blue-500/10 p-3 text-xs text-blue-900 dark:text-blue-200 flex items-start gap-2">
              <Info className="size-4 shrink-0 text-blue-600 mt-0.5" />
              <p className="leading-relaxed text-[11px]">
                <T source={"Ledger records are immutable. Reversing this manual adjustment will create an equal and opposite entry that restores the previous balance."} />
              </p>
            </div>

            {reverseAdjustmentTarget && (
              <div className="rounded-xl border border-border bg-muted/40 p-4 space-y-1.5 text-xs">
                <div className="flex justify-between font-bold text-foreground">
                  <span><T source={"Manual Adjustment"} /></span>
                  <span>
                    {reverseAdjustmentTarget.signedAmount} {reverseAdjustmentTarget.currencyCode}
                  </span>
                </div>
                <p className="text-[11px] text-muted-foreground"><T source={"Memo:"} />{reverseAdjustmentTarget.memo} • {formatDateTime(reverseAdjustmentTarget.postedAt)}
                </p>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-foreground"><T source={"Reversal Audit Reason"} /><span className="text-rose-500">*</span>
                </label>
                <span className={cn(
                  "text-[10px] font-mono",
                  reverseAdjustmentReason.trim().length >= 10 ? "text-emerald-600 font-semibold" : "text-muted-foreground"
                )}>
                  {reverseAdjustmentReason.trim().length}/10 <T source={"chars min"} />
                </span>
              </div>
              <Input
                value={reverseAdjustmentReason}
                onChange={(e) => setReverseAdjustmentReason(e.target.value)}
                placeholder={translateUi("Reason for adjustment reversal (min 10 characters)...")}
                maxLength={500}
                required
                className="h-10 text-xs"
              />
            </div>
          </DialogBody>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => setReverseAdjustmentTarget(null)}
              className="h-9 text-xs"
            ><T source={"Cancel"} /></Button>
            <Button permission="finance.reverse"
              type="button"
              variant="destructive"
              size="sm"
              disabled={busy || reverseAdjustmentReason.trim().length < 10}
              onClick={() => void handleReverseAdjustment()}
              className="gap-1.5 h-9 text-xs font-semibold"
            >
              {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <RotateCcw className="size-3.5" />}
              <span><T source={"Post Adjustment Reversal"} /></span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </DialogRoot>

      <ReceiptPreviewDialog
        open={Boolean(previewReceipt)}
        onOpenChange={(open) => !open && setPreviewReceipt(null)}
        info={previewReceipt}
      />

      {/* Inline Booking Manifest & Details Dialog */}
      <DialogRoot
        open={Boolean(viewingBooking)}
        onOpenChange={(isOpen) => {
          if (!isOpen) setViewingBooking(null);
        }}
      >
        <DialogContent
          className="max-w-4xl max-h-[92vh] flex flex-col p-0 overflow-hidden"
        >
          <DialogHeader className="p-4 sm:px-6 sm:py-5 border-b border-border/70 bg-muted/20">
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-background px-2.5 py-0.5 text-[11px] font-bold text-foreground">
                    <FileText className="size-3 text-primary" />
                    <T source="Booking Details" />
                  </span>
                  {viewingBooking?.ref && (
                    <span className="min-w-0 max-w-full break-all rounded-xl border border-primary/30 bg-primary/10 px-2 sm:px-2.5 py-0.5 font-mono text-[11px] sm:text-xs font-bold text-primary">
                      {viewingBooking.ref}
                    </span>
                  )}
                </div>
              </div>

              <DialogTitle className="text-base sm:text-lg font-bold tracking-tight text-foreground truncate">
                {viewingBooking?.title || (
                  <T source="Tour experience details and passenger manifest" />
                )}
              </DialogTitle>

              {(viewingBooking?.serviceDate || viewingBooking?.leadGuest || viewingBooking?.pax) && (
                <DialogDescription asChild>
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[11px] sm:text-xs text-muted-foreground pt-0.5">
                    {viewingBooking.serviceDate && (
                      <span className="inline-flex items-center gap-1 rounded-lg bg-muted/80 px-2 sm:px-2.5 py-0.5 sm:py-1 font-medium text-foreground border border-border/60">
                        <Calendar className="size-3 text-muted-foreground shrink-0" />
                        <span>{formatDate(viewingBooking.serviceDate)}</span>
                      </span>
                    )}
                    {viewingBooking.leadGuest && (
                      <span className="inline-flex items-center gap-1 rounded-lg bg-muted/80 px-2 sm:px-2.5 py-0.5 sm:py-1 font-medium text-foreground border border-border/60">
                        <Users className="size-3 text-muted-foreground shrink-0" />
                        <span className="font-semibold">{viewingBooking.leadGuest}</span>
                      </span>
                    )}
                    {viewingBooking.pax && (
                      <span className="inline-flex items-center gap-1 rounded-lg bg-muted/80 px-2 sm:px-2.5 py-0.5 sm:py-1 font-medium text-foreground border border-border/60">
                        <span className="font-medium text-muted-foreground">{viewingBooking.pax}</span>
                      </span>
                    )}
                  </div>
                </DialogDescription>
              )}
            </div>
          </DialogHeader>

          <DialogBody className="space-y-3 sm:space-y-4 p-3.5 sm:px-6 sm:py-5 pt-2 sm:pt-2 overflow-y-auto flex-1">
            {viewingBooking && (
              <BookingManifestPanel
                key={viewingBooking.id}
                base={mode === "partner" ? "/api/partner/bookings" : "/api/platform/bookings"}
                bookingId={viewingBooking.id}
                onAccessLost={() => {
                  toast.error(translateUi("The booking was not found."));
                  setViewingBooking(null);
                }}
              />
            )}
          </DialogBody>

          <DialogFooter className="p-3 sm:px-6 sm:py-4 border-t border-border/60 bg-muted/20">
            <DialogClose asChild>
              <Button
                type="button"
                variant="outline"
                className="w-full sm:w-auto h-9 rounded-full! px-4 text-xs font-semibold cursor-pointer"
              >
                <T source="Close" />
              </Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </DialogRoot>

      {/* Interactive Finance Record Details Dialog */}
      <DialogRoot
        open={Boolean(selectedRecord)}
        onOpenChange={(isOpen) => {
          if (!isOpen) setSelectedRecord(null);
        }}
      >
        <DialogContent className="max-w-lg sm:max-w-xl max-h-[90vh] flex flex-col p-0 overflow-hidden rounded-3xl">
          {selectedRecord && (() => {
            const rowType = (() => {
              if (selectedRecord.category === "WALLET_SYNC") return "WALLET_SYNC" as const;
              if (selectedRecord.sourceType === "TRANSFER" || selectedRecord.category === "PAYMENT" || selectedRecord.category === "PAYOUT" || Boolean(selectedRecord.rawTransfer)) return "PAYMENT" as const;
              if (selectedRecord.rawLedger?.type === "COLLECTION_RECONCILIATION") return "ADJUSTMENT" as const;
              if (selectedRecord.category === "REVERSAL" || selectedRecord.category === "ADJUSTMENT" || selectedRecord.isReversed) return "ADJUSTMENT" as const;
              if ((!selectedRecord.isDebtIncrease && selectedRecord.category === "ACCRUAL") || selectedRecord.title.toLowerCase().includes("collection") || selectedRecord.memo?.toLowerCase().includes("collection")) return "COLLECTION" as const;
              return "CHARGE" as const;
            })();

            const numericAmount = Math.abs(Number(selectedRecord.amount) || 0);
            const formattedAmount = amountFormat.format(numericAmount);
            const currencyPrefix = selectedRecord.currencyCode === "USD" ? "$" : selectedRecord.currencyCode === "EUR" ? "€" : selectedRecord.currencyCode === "GBP" ? "£" : "";

            let signPrefix = "";
            let impactLabel = "";
            if (rowType === "CHARGE") {
              signPrefix = "+";
              impactLabel = translateUi("ACCOUNT CHARGE");
            } else if (rowType === "COLLECTION") {
              signPrefix = selectedRecord.isDebtIncrease ? "+" : "-";
              impactLabel = selectedRecord.isDebtIncrease ? translateUi("UNCOLLECTED RECHARGE") : translateUi("CASH COLLECTION");
            } else if (rowType === "PAYMENT") {
              signPrefix = selectedRecord.category === "PAYOUT" ? "" : "-";
              impactLabel = selectedRecord.category === "PAYOUT" ? translateUi("BANK PAYOUT") : translateUi("PAYMENT SETTLEMENT");
            } else if (rowType === "ADJUSTMENT") {
              signPrefix = selectedRecord.isDebtIncrease ? "+" : "-";
              impactLabel = selectedRecord.isDebtIncrease ? translateUi("ACCOUNT DEBIT") : translateUi("ACCOUNT CREDIT");
            } else if (rowType === "WALLET_SYNC") {
              signPrefix = selectedRecord.rawLedger?.type === "MONTHLY_WALLET_TRANSFER" ? "-" : selectedRecord.rawTransfer?.walletCredited ? "+" : selectedRecord.rawLedger?.type === "WALLET_SETTLEMENT" ? "-" : "";
              impactLabel = selectedRecord.rawLedger?.type === "MONTHLY_WALLET_TRANSFER" ? translateUi("WALLET CONSOLIDATION") : translateUi("WALLET SYNC");
            }

            return (
              <>
                <DialogHeader className="p-4 sm:px-6 sm:py-5 border-b border-border/70 bg-muted/20">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-background px-2.5 py-0.5 text-[11px] font-bold text-foreground">
                        <Receipt className="size-3 text-primary" />
                        <T source="Finance Record Details" />
                      </span>
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {formatDateTime(selectedRecord.date)}
                      </span>
                    </div>
                  </div>
                </DialogHeader>

                <DialogBody className="space-y-4 p-4 sm:p-6 overflow-y-auto flex-1">
                  {/* Hero Amount & Movement Card */}
                  <div className="rounded-2xl border border-border/80 bg-card p-4 sm:p-5 shadow-2xs space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={cn(
                            "inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold tracking-wide uppercase border",
                            rowType === "CHARGE" && "bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/20",
                            rowType === "COLLECTION" && "bg-teal-500/10 text-teal-700 dark:text-teal-400 border-teal-500/20",
                            rowType === "PAYMENT" && "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20",
                            rowType === "ADJUSTMENT" && "bg-purple-500/10 text-purple-700 dark:text-purple-400 border-purple-500/20",
                            rowType === "WALLET_SYNC" && "bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 border-indigo-500/20"
                          )}>
                            {impactLabel}
                          </span>
                          {selectedRecord.isReversed && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/20">
                              <RotateCcw className="size-2.5" />
                              <T source="Reversed" />
                            </span>
                          )}
                        </div>
                        <h3 className="text-base sm:text-lg font-bold text-foreground">
                          {selectedRecord.title}
                        </h3>
                      </div>

                      <div className="text-end shrink-0">
                        <div className={cn(
                          "font-mono text-xl sm:text-2xl font-black tabular-nums tracking-tight",
                          rowType === "CHARGE" && "text-amber-600 dark:text-amber-400",
                          rowType === "COLLECTION" && (selectedRecord.isDebtIncrease ? "text-amber-600 dark:text-amber-400" : "text-teal-600 dark:text-teal-400"),
                          rowType === "PAYMENT" && "text-emerald-600 dark:text-emerald-400",
                          rowType === "ADJUSTMENT" && (selectedRecord.isDebtIncrease ? "text-amber-600 dark:text-amber-400" : "text-purple-600 dark:text-purple-400"),
                          rowType === "WALLET_SYNC" && "text-indigo-600 dark:text-indigo-400"
                        )}>
                          {signPrefix}{currencyPrefix}{formattedAmount}
                        </div>
                        <span className="font-mono text-[11px] font-bold text-muted-foreground uppercase">
                          {selectedRecord.currencyCode}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Linked Tour Booking Card (if linked) */}
                  {(selectedRecord.bookingRef || selectedRecord.productName) && (
                    <div className="rounded-2xl border border-border/80 bg-muted/20 p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-2.5">
                        <div className="flex items-center gap-2">
                          <Ticket className="size-4 text-primary shrink-0" />
                          <span className="text-xs font-bold text-foreground uppercase tracking-wide">
                            <T source="Linked Tour Booking" />
                          </span>
                        </div>
                        {selectedRecord.bookingRef && (
                          <div className="flex items-center gap-1">
                            <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-lg bg-background border border-border text-foreground">
                              {selectedRecord.bookingRef}
                            </span>
                            <AppTooltip content={translateUi("Copy booking reference")}>
                              <button
                                type="button"
                                onClick={() => handleCopy(selectedRecord.bookingRef!)}
                                className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-background transition cursor-pointer"
                                aria-label={translateUi("Copy booking reference")}
                              >
                                {copiedText === selectedRecord.bookingRef ? <Check className="size-3 text-emerald-600" /> : <Copy className="size-3" />}
                              </button>
                            </AppTooltip>
                          </div>
                        )}
                      </div>

                      <div className="space-y-1.5 text-xs">
                        {selectedRecord.productName && (
                          <p className="font-semibold text-foreground text-sm">
                            {selectedRecord.productName}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-[11px]">
                          {selectedRecord.serviceDate && (
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="size-3 text-muted-foreground" />
                              <span>{formatDate(selectedRecord.serviceDate)}</span>
                            </span>
                          )}
                          {selectedRecord.timeSlot && (
                            <span className="inline-flex items-center gap-1 font-mono">
                              <Clock className="size-3 text-muted-foreground" />
                              <span>{selectedRecord.timeSlot}</span>
                            </span>
                          )}
                          {selectedRecord.paxSummary && (
                            <span className="inline-flex items-center gap-1">
                              <Users className="size-3 text-muted-foreground" />
                              <span>{selectedRecord.paxSummary}</span>
                            </span>
                          )}
                        </div>
                      </div>

                      {selectedRecord.bookingId && (
                        <div className="pt-1">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              const bId = selectedRecord.bookingId!;
                              const bRef = selectedRecord.bookingRef;
                              const bTitle = selectedRecord.productName || selectedRecord.title;
                              const bDate = selectedRecord.serviceDate;
                              const bLead = selectedRecord.leadGuestName;
                              const bPax = selectedRecord.paxSummary ?? null;
                              setSelectedRecord(null);
                              setViewingBooking({ id: bId, ref: bRef, title: bTitle, serviceDate: bDate, leadGuest: bLead, pax: bPax });
                            }}
                            className="h-8 text-xs font-semibold px-3 gap-1.5 rounded-xl cursor-pointer w-full sm:w-auto"
                          >
                            <Eye className="size-3.5 text-primary" />
                            <span><T source="View Passenger Manifest & Documents" /></span>
                          </Button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Month-End Consolidation Card (if cutover) */}
                  {selectedRecord.rawLedger?.type === "MONTHLY_WALLET_TRANSFER" && (
                    <div className="rounded-2xl border border-indigo-500/30 bg-indigo-500/5 p-4 space-y-2.5 text-xs">
                      <div className="flex items-center gap-2 text-indigo-950 dark:text-indigo-200 font-bold">
                        <Wallet className="size-4 text-indigo-600 dark:text-indigo-400" />
                        <span><T source="Month-End Wallet Consolidation" /></span>
                      </div>
                      <p className="text-[11px] text-muted-foreground leading-relaxed">
                        <T source="At the end of the billing month, unpaid commercial tour debt is automatically transferred from this monthly finance ledger into your spendable Wallet balance. Future tour profits and wallet top-ups will automatically offset this balance." />
                      </p>
                      <div className="pt-1">
                        <Button
                          asChild
                          variant="outline"
                          size="sm"
                          className="h-8 text-xs font-semibold px-3 gap-1.5 rounded-xl cursor-pointer"
                        >
                          <Link href={mode === "partner" ? "/partner/wallet" : `/wallets?partnerId=${encodeURIComponent(partnerId)}`}>
                            <Wallet className="size-3.5 text-indigo-600" />
                            <span><T source="Open Partner Wallet Desk" /></span>
                            <ArrowUpRight className="size-3" />
                          </Link>
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Payment & Receipt Information Card (if transfer) */}
                  {(selectedRecord.methodCode || selectedRecord.reference || selectedRecord.receiptStorageKey) && (
                    <div className="rounded-2xl border border-border/80 bg-card p-4 space-y-3 text-xs shadow-2xs">
                      <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-2.5">
                        <span className="font-bold text-foreground uppercase tracking-wide text-[11px] flex items-center gap-1.5">
                          <Building2 className="size-3.5 text-primary" />
                          <T source="Payment & Bank Settlement Details" />
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        {selectedRecord.methodCode && (
                          <div>
                            <span className="text-[10px] text-muted-foreground block"><T source="Payment Method" /></span>
                            <span className="font-semibold text-foreground">{paymentMethodName(selectedRecord.methodCode, selectedRecord.rawTransfer)}</span>
                          </div>
                        )}
                        {selectedRecord.reference && (
                          <div>
                            <span className="text-[10px] text-muted-foreground block"><T source="Reference / Slip #" /></span>
                            <span className="font-mono font-semibold text-foreground">{selectedRecord.reference}</span>
                          </div>
                        )}
                      </div>

                      {selectedRecord.receiptStorageKey && selectedRecord.rawTransfer && (
                        <div className="pt-2 border-t border-border/60 flex items-center gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              const receiptUrl = mode === "partner"
                                ? `/api/partner/bookings/partner-transfers/${encodeURIComponent(selectedRecord.rawTransfer!.id)}/receipt`
                                : `${base}/transfers/${encodeURIComponent(selectedRecord.rawTransfer!.id)}/receipt`;
                              setSelectedRecord(null);
                              setPreviewReceipt({
                                url: receiptUrl,
                                title: translateUi("Transfer Receipt Proof"),
                                amount: selectedRecord.rawTransfer!.amount,
                                currencyCode: selectedRecord.rawTransfer!.currencyCode,
                                reference: selectedRecord.rawTransfer!.reference ?? undefined,
                              });
                            }}
                            className="h-8 text-xs font-semibold px-3 gap-1.5 text-primary rounded-xl cursor-pointer"
                          >
                            <Eye className="size-3.5" />
                            <span><T source="Preview Receipt Proof" /></span>
                          </Button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Financial Balance Impact Note */}
                  <div className="rounded-2xl border border-border/80 bg-muted/15 p-4 space-y-1.5 text-xs">
                    <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider block">
                      <T source="Balance Impact" />
                    </span>
                    <p className="text-foreground font-medium text-xs leading-relaxed">
                      {rowType === "CHARGE" && (
                        mode === "partner"
                          ? <T source="This wholesale charge has been debited to your commercial account balance." />
                          : <T source="This wholesale charge has been debited to the partner commercial account balance." />
                      )}
                      {rowType === "COLLECTION" && (
                        selectedRecord.isDebtIncrease
                          ? <T source="Uncollected cash from the guest was recharged to the partner account balance." />
                          : <T source="Guest cash collected by the driver was credited toward reducing your commercial balance." />
                      )}
                      {rowType === "PAYMENT" && (
                        selectedRecord.category === "PAYOUT"
                          ? (mode === "partner" ? <T source="Funds were paid out from your account to your registered bank account." /> : <T source="Funds were paid out to the partner's registered bank account." />)
                          : <T source="Verified settlement payment received and credited toward reducing outstanding commercial debt." />
                      )}
                      {rowType === "ADJUSTMENT" && (
                        selectedRecord.isDebtIncrease
                          ? <T source="A reasoned manual adjustment was posted that debited this account balance." />
                          : <T source="A reasoned manual adjustment was posted that credited this account balance." />
                      )}
                      {rowType === "WALLET_SYNC" && (
                        selectedRecord.rawLedger?.type === "MONTHLY_WALLET_TRANSFER"
                          ? <T source="Monthly debt was transferred out of this commercial ledger into the spendable Wallet." />
                          : <T source="Balance synchronized between the commercial ledger and spendable wallet." />
                      )}
                    </p>
                    {selectedRecord.memo && (
                      <div className="pt-2 border-t border-border/50 text-[11px] text-muted-foreground">
                        <span className="font-semibold text-foreground me-1"><T source="Note:" /></span>
                        {selectedRecord.memo}
                      </div>
                    )}
                  </div>

                  {/* Platform Admin Audit Details (Hidden from partners) */}
                  {mode === "platform" && (
                    <details className="rounded-xl border border-border/60 bg-muted/20 p-3 text-xs group">
                      <summary className="cursor-pointer font-semibold text-muted-foreground hover:text-foreground flex items-center justify-between select-none">
                        <span><T source="Internal System & Audit Records" /></span>
                        <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" />
                      </summary>
                      <div className="pt-2.5 mt-2 border-t border-border/50 space-y-1 font-mono text-[11px] text-muted-foreground">
                        <div><span className="font-sans font-medium text-foreground"><T source="Record ID:" /></span> {selectedRecord.id}</div>
                        <div><span className="font-sans font-medium text-foreground"><T source="Source Type:" /></span> {selectedRecord.sourceType}</div>
                        {selectedRecord.rawLedger && (
                          <div><span className="font-sans font-medium text-foreground"><T source="Ledger Entry Type:" /></span> {selectedRecord.rawLedger.type}</div>
                        )}
                        {selectedRecord.rawTransfer && (
                          <div><span className="font-sans font-medium text-foreground"><T source="Transfer Kind:" /></span> {selectedRecord.rawTransfer.kind}</div>
                        )}
                      </div>
                    </details>
                  )}
                </DialogBody>

                <DialogFooter className="p-3 sm:px-6 sm:py-4 border-t border-border/60 bg-muted/20 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    {mode === "partner" && selectedRecord.rawTransfer && !selectedRecord.isReversed && (
                      <Button asChild variant="outline" size="sm" className="h-8 text-xs font-semibold px-3 gap-1 rounded-xl">
                        <Link href={`/partner/disputes?targetType=${selectedRecord.rawTransfer.kind}&targetId=${encodeURIComponent(selectedRecord.rawTransfer.id)}&partnerId=${encodeURIComponent(partnerId)}`}>
                          <ShieldAlert className="size-3 text-amber-500" />
                          <span><T source="Open Inquiry / Dispute" /></span>
                        </Link>
                      </Button>
                    )}
                  </div>
                  <DialogClose asChild>
                    <Button type="button" variant="outline" className="h-9 px-4 text-xs font-semibold rounded-full! cursor-pointer">
                      <T source="Close" />
                    </Button>
                  </DialogClose>
                </DialogFooter>
              </>
            );
          })()}
        </DialogContent>
      </DialogRoot>
    </div>
  );
}
