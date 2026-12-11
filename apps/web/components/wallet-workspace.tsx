"use client";
import { PrivateImage, PrivateFileLink } from "./private-file";

import { FinancePeriodSelect, financePeriodParams } from "./finance-period-select";
import { NegativeWalletWarning } from "./negative-wallet-warning";

import { displayDate } from "@/lib/date-display";
import { uiDateTimeFormat } from "@/lib/locale-format";
import { useCommittedCallback } from "@/lib/use-committed-callback";
import { walletActionCapabilities, hasPermission, type FinancePeriodInput } from "@fourth-piramida/access";
import { useAccess } from "@/components/access-provider";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowDownLeft,
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  ArrowUpRight,
  Building2,
  CalendarRange,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Clock3,
  Coins,
  Compass,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Globe,
  History,
  Info,
  Landmark,
  LoaderCircle,
  Lock,
  Plus,
  Receipt,
  ReceiptText,
  RotateCcw,
  Scale,
  Search,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
  WalletCards,
  X,
} from "lucide-react";
import { fetchApiResponse as fetch } from "@/lib/api-fetch";
import { broadcastWalletUpdated } from "@/lib/wallet-events";
import { resolveWalletKpis } from "@/lib/wallet-kpi";
import { useT, useLocalization, T } from "@/components/localization-provider";
import { LocalizedCode } from "@/components/localized-code";
import { PageHeader } from "@/components/page-header";
import { Pagination, useCursorPagination } from "@/components/ui/pagination";
import { ActionMenu, ActionMenuItem, ActionMenuSeparator } from "@/components/ui/action-menu";
import { Button } from "@/components/access-button";
import { Badge } from "@/components/ui/badge";
import { SearchInput } from "@/components/ui/search-input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DialogRoot,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogBody,
  DialogFooter,
} from "@/components/ui/dialog";
import type { WalletAction, WalletItem, WalletConfiguration } from "@/components/wallet-action-form";
import { WalletActionForm } from "@/components/lazy-wallet-action-form";
import { isPdfReceipt, ReceiptPreviewDialog, type ReceiptPreviewInfo } from "@/components/receipt-preview-dialog";
import { WalletReviewQueue } from "@/components/wallet-review-queue";
import { FormAlert } from "@/components/ui/form-alert";
import { PartnerPendingApprovalState } from "@/components/partner-pending-approval-state";
import { toast } from "@/components/ui/toast";
import { AnimatedTabs } from "@/components/ui/animated-tabs";
import { AppTooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export type WalletSummary = {
  installed: boolean;
  partner?: { id: string; legalName: string };
  status?: string;
  version?: number;
  outgoingRestricted?: boolean;
  total?: string;
  reserved?: string;
  available?: string;
  policy?: { mode: string; override: string };
  pendingTopUps?: number;
  pendingDeductions?: number;
  pendingUsd?: string;
  finance?: { currency: string; eligible: string; blockingDebt: string }[];
  currencies?: { code: string; displayName: string }[];
  tourProfitsTotal?: string;
  tourProfitsCount?: number;
};
type Summary = WalletSummary;

type PartnerItem = {
  id: string;
  legalName: string;
  displayName?: string;
  status?: string;
};


const STATUS_LABELS: Record<string, string> = {
  PENDING_REVIEW: "Pending Review",
  APPROVED: "Processing",
  REJECTED: "Rejected",
  WITHDRAWN: "Withdrawn",
  PAID: "Paid",
  REVERSED: "Reversed",
  SETTLED: "Settled",
  TRANSFERRED: "Transferred",
  CANCELLED: "Cancelled",
  FAILED: "Failed — funds released",
  PROCESSING: "Processing",
  RECONCILIATION_REQUIRED: "Needs bank reconciliation",
  AWAITING_PARTNER_CONFIRMATION: "Your confirmation required",
  ACTIVE: "Reserved",
  CAPTURED: "Payment applied",
  RELEASED: "Reservation released",
  VERIFIED: "Verified",
  PENDING: "Awaiting verification",
  REVOKED: "Safety revoked",
  OPEN: "Open case",
  RESOLVED: "Resolved",
  LOGGED: "Logged",
  AUDITED: "Audited",
};

const ACTION_LABELS: Record<string, string> = {
  ADMIN_ADJUSTMENT_CREDIT: "Direct Top-Up / Credit",
  ADMIN_ADJUSTMENT_DEBIT: "Manual Balance Deduction",
  TOP_UP_APPROVED: "Deposit verified & credited",
  TOP_UP_DEPOSIT: "Direct Top-Up / Credit",
  FINANCE_TRANSFER: "Finance Credit Moved to Wallet",
  BOOKING_CAPTURE: "Booking Paid from Wallet",
  BOOKING_RECONCILED: "Cancellation Refund to Wallet",
  PAYOUT_PAID: "Bank Withdrawal Paid",
  PAYOUT_APPROVED: "Withdrawal Processing",
  PAYOUT_START: "Withdrawal Processing",
  PAYOUT_RETURN: "Bank Withdrawal Returned",
  PAYOUT_CANCELLED: "Withdrawal Cancelled",
  PAYOUT_REJECTED: "Withdrawal Rejected",
  PAYOUT_UNKNOWN: "Bank Reconciliation Required",
  POLICY_UPDATED: "Booking Payment Policy Updated",
  POLICY_CHANGED: "Booking Payment Policy Updated",
  CREDIT_VERIFIED: "Finance Credit Verification Updated",
  CREDIT_OFFSET: "Credit allocated to debt",
  CREDIT_RECOVERY: "Credit correction applied",
  TOP_UP_RECOVERY: "Reversed top-up corrected",
  RECOVERY_COLLECTED: "Financial recovery applied",
  RECOVERY_OPENED: "Recovery case opened",
  BOOKING_RESERVED: "Booking funds reserved for tour",
  BOOKING_RELEASED: "Reserved funds released",
  SAFETY_RESTRICTION_ENABLED: "Wallet Spending Access Restricted",
  SAFETY_RESTRICTION_REMOVED: "Wallet Spending Access Restored",
  BOOKING_NET_COLLECTION_SETTLED: "Tour collection delta settled",
  WALLET_PROOF_UPLOADED: "Bank Deposit Proof Uploaded",
  WALLET_PROOF_VIEWED: "Bank Proof Verified & Viewed",
  DESTINATION_SUBMITTED: "Bank Destination Account Added",
  DESTINATION_VERIFIED: "Bank Destination Account Verified",
  DESTINATION_REVOKED: "Bank Destination Account Revoked",
  DESTINATION_ARCHIVED: "Bank Destination Account Archived",
  WALLET_METHOD_CHANGED: "Payment Method Updated",
};

export function WalletStatus({ value }: { value: string }) {
  const t=useT();
  const good = ["APPROVED", "PAID", "VERIFIED", "RESOLVED", "CAPTURED", "SETTLED"].includes(value);
  const bad = ["REJECTED", "REVOKED", "OPEN", "RECONCILIATION_REQUIRED", "FAILED", "REVERSED"].includes(value);
  const pending = ["PENDING_REVIEW", "PROCESSING", "PENDING", "AWAITING_PARTNER_CONFIRMATION"].includes(value);
  const withdrawn = ["WITHDRAWN", "CANCELLED"].includes(value);
  const transferred = value === "TRANSFERRED";
  const logged = value === "LOGGED" || value === "AUDITED";

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border transition-colors",
        good && !logged && "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20",
        bad && "bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/20",
        pending && "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20",
        withdrawn && "bg-slate-500/10 text-slate-600 dark:text-slate-400 border-slate-500/20",
        transferred && "bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/20",
        logged && "bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/20",
        !good && !bad && !pending && !withdrawn && !transferred && !logged && "bg-muted text-muted-foreground border-border"
      )}
    >
      <span
        className={cn(
          "size-1.5 rounded-full shrink-0",
          good && !logged && "bg-emerald-500",
          bad && "bg-rose-500",
          pending && "bg-amber-500 animate-pulse",
          withdrawn && "bg-slate-400 dark:bg-slate-500",
          transferred && "bg-blue-500",
          logged && "bg-slate-400 dark:bg-slate-500",
          !good && !bad && !pending && !withdrawn && !transferred && !logged && "bg-muted-foreground"
        )}
      />
      <span className="truncate">
        {t(STATUS_LABELS[value] ?? value)}
      </span>
    </span>
  );
}

const BANK_FIELD_LABELS: Record<string, string> = {
  bankName: "Bank Name",
  accountName: "Beneficiary / Account Name",
  accountHolder: "Beneficiary / Account Name",
  beneficiary: "Beneficiary Name",
  accountNumber: "Account Number",
  iban: "IBAN",
  accountIban: "Account / IBAN",
  swift: "SWIFT / BIC",
  swiftBic: "SWIFT / BIC",
  swiftbic: "SWIFT / BIC",
  bic: "SWIFT / BIC",
  branch: "Branch Name / Code",
  routingNumber: "Routing Number",
  sortCode: "Sort Code",
  transferMemo: "Transfer Memo",
  transferRail: "Transfer Rail",
  transferInstructions: "Transfer Instructions",
  instructions: "Transfer Instructions",
  notes: "Payment Notes",
  memo: "Remittance Memo",
};

function formatBankFieldLabel(key: string, t: (s: string) => string): string {
  const normKey = key.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (normKey === "swiftbic" || normKey === "swift" || normKey === "bic" || normKey === "swiftcode") {
    return t("SWIFT / BIC");
  }
  if (normKey === "transfermemo" || normKey === "memo") {
    return t("Transfer Memo");
  }
  if (normKey === "transferrail" || normKey === "rail") {
    return t("Transfer Rail");
  }
  if (normKey === "transferinstructions" || normKey === "instructions") {
    return t("Transfer Instructions");
  }
  if (BANK_FIELD_LABELS[key]) return t(BANK_FIELD_LABELS[key]);
  for (const [k, v] of Object.entries(BANK_FIELD_LABELS)) {
    if (k.toLowerCase() === normKey) return t(v);
  }
  const spaced = key.replace(/([A-Z])/g, " $1");
  return t(spaced.charAt(0).toUpperCase() + spaced.slice(1).trim());
}

function humanizeNoteText(text: string | undefined | null, t: (s: string) => string): string | undefined {
  if (!text) return undefined;
  const trimmed = text.replace(/^["'“]|["'”^]$/g, "").trim();
  if (!trimmed) return undefined;

  // Suppress pure administrative boilerplate
  if (
    /^(administrative action|direct update|action by platform admin|administrative update|system update)/i.test(trimmed) ||
    /by platform administrator/i.test(trimmed) ||
    /direct update by platform/i.test(trimmed)
  ) {
    return undefined;
  }

  // Humanize dense accounting strings into easy, understandable phrasing
  if (/historical commercial credit|swept to partner wallet|swept from finance/i.test(trimmed)) {
    return t("Transferred from finance credit balance");
  }
  if (/payment reversal after a bank return/i.test(trimmed)) {
    return t("Transfer returned by recipient bank · Funds debited from Wallet");
  }
  if (/finance for (.*) transferred to wallet/i.test(trimmed)) {
    const match = trimmed.match(/finance for (.*) transferred to wallet/i);
    const month = match?.[1] || "";
    return month
      ? `${t("Unpaid monthly tour debt transferred to Wallet")} (${month})`
      : t("Unpaid monthly tour debt transferred to Wallet");
  }
  if (/wallet funding reconciled against/i.test(trimmed)) {
    return t("Reconciled booking collections & adjustments");
  }
  if (/completed tour earnings/i.test(trimmed)) {
    return t("Tour completed · Profit from guest collection credited to wallet");
  }
  if (/collection correction for/i.test(trimmed)) {
    return t("Collection correction for tour booking");
  }
  if (/restored collection credit/i.test(trimmed)) {
    return t("Restored collection credit");
  }
  if (/partner transferred eligible finance credit/i.test(trimmed)) {
    return t("Transferred from eligible finance credit");
  }
  if (/ledger integrity|security audit|balance audit|audit check/i.test(trimmed)) {
    return t("Routine ledger integrity & security verification");
  }
  if (/wallet spending access has been restored/i.test(trimmed) || /spending access restored/i.test(trimmed)) {
    return t("Wallet spending access restored to normal active status");
  }
  if (/wallet spending has been restricted/i.test(trimmed) || /spending access restricted/i.test(trimmed)) {
    return t("Wallet spending access restricted by administration");
  }
  if (/wallet access changed|spending access/i.test(trimmed)) {
    return t("Wallet spending authorization status update");
  }
  if (/hold placed|reserved for booking/i.test(trimmed)) {
    return t("Temporary funds hold for tour booking");
  }
  if (/hold released|reservation released/i.test(trimmed)) {
    return t("Hold released back to available balance");
  }
  if (/recovery case|negative balance recovery|debt recovery/i.test(trimmed)) {
    return t("Negative balance recovery from wallet activity");
  }

  return trimmed;
}

function isFinancePaymentCredit(action: string | undefined): boolean {
  return action === "VERIFIED_PARTNER_WALLET_PAYMENT" || action === "FINANCE_PAYMENT";
}

function getMovementBadge(
  row: { section?: string; action?: string; reference?: string; sourceType?: string; reason?: string; status?: string },
  t: (s: string) => string
): { type: string; label: string; badgeClass: string } | null {
  const isAudit =
    row.section === "audit" ||
    row.section === "activity" ||
    row.sourceType === "WALLET_EVENT" ||
    row.action?.includes("AUDIT") ||
    row.action === "LEDGER_AUDIT" ||
    row.action === "WALLET_ACCESS_CHANGED" ||
    row.action === "NOTICE_QUEUED" ||
    row.action === "MONTHLY_BILLING_CUTOVER" ||
    row.action === "WALLET_PROOF_UPLOADED" ||
    row.action === "WALLET_PROOF_VIEWED" ||
    row.action === "DESTINATION_SUBMITTED" ||
    row.action === "DESTINATION_VERIFIED" ||
    row.action === "DESTINATION_REVOKED" ||
    row.action === "DESTINATION_ARCHIVED" ||
    row.action === "WALLET_METHOD_CHANGED";

  if (isAudit) {
    return {
      type: "audit",
      label: t("Audit"),
      badgeClass: "bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/25",
    };
  }
  if (isFinancePaymentCredit(row.action)) {
    return {
      type: "credit",
      label: t("Credit"),
      badgeClass: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25",
    };
  }
  if (row.section === "top-ups" || row.action?.includes("TOP_UP") || row.reference?.startsWith("TOP-")) {
    return {
      type: "deposit",
      label: t("Deposit"),
      badgeClass: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25",
    };
  }
  if (row.section === "deductions" || row.reference?.startsWith("DED-")) {
    return {
      type: "deduction",
      label: t("Deduction"),
      badgeClass: "bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/25",
    };
  }
  if (row.section === "payouts" || row.action?.includes("PAYOUT") || row.reference?.startsWith("PAY-")) {
    return {
      type: "withdrawal",
      label: t("Withdrawal"),
      badgeClass: "bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/25",
    };
  }
  if (row.section === "reservations" || row.action?.includes("HOLD") || row.action?.includes("RESERVED") || row.reference?.startsWith("RES-")) {
    const label = row.status === "RELEASED" ? t("Hold Released") : row.status === "CAPTURED" ? t("Hold Applied") : t("Hold Active");
    const badgeClass = row.status === "RELEASED"
      ? "bg-slate-500/10 text-slate-700 dark:text-slate-400 border-slate-500/25"
      : row.status === "CAPTURED"
      ? "bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/25"
      : "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/25";
    return {
      type: "reservation",
      label,
      badgeClass,
    };
  }
  if (row.action === "BOOKING_RECONCILED" || row.action === "BOOKING_CANCEL_REFUND") {
    return {
      type: "refund",
      label: t("Refund"),
      badgeClass: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25",
    };
  }
  if (row.action === "FINANCE_TRANSFER" || (row.reason && /swept|credit transferred|finance credit/i.test(row.reason))) {
    return {
      type: "transfer",
      label: t("Transfer"),
      badgeClass: "bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/25",
    };
  }
  if (
    row.action?.includes("REVERSAL") ||
    (row.reason && /reversal|bank return|returned payment|payment reversal/i.test(row.reason))
  ) {
    return {
      type: "reversal",
      label: t("Reversal"),
      badgeClass: "bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/25",
    };
  }
  if (
    row.action === "MONTHLY_FINANCE_TRANSFER" ||
    (row.reason && /finance for .* transferred to wallet|monthly finance transfer/i.test(row.reason))
  ) {
    return {
      type: "settlement",
      label: t("Settlement"),
      badgeClass: "bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/25",
    };
  }
  if (row.action?.includes("PAYMENT")) {
    return {
      type: "payment",
      label: t("Payment"),
      badgeClass: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25",
    };
  }
  if (row.action?.includes("RECONCILIATION") || (row.reason && /reconciliation/i.test(row.reason))) {
    return {
      type: "reconciliation",
      label: t("Reconciliation"),
      badgeClass: "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/25",
    };
  }
  if (row.reference?.includes("IMPORTED") || (row.reason && /legacy proof|historical import|imported/i.test(row.reason))) {
    return {
      type: "import",
      label: t("Imported"),
      badgeClass: "bg-sky-500/10 text-sky-700 dark:text-sky-400 border-sky-500/25",
    };
  }
  if (row.reason && /completed tour earnings|tour earnings|completed tour profit|tour completed/i.test(row.reason)) {
    return {
      type: "earnings",
      label: t("Profit"),
      badgeClass: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25",
    };
  }
  if (row.action?.includes("ADJUSTMENT") || row.reference?.startsWith("ADJ-")) {
    return {
      type: "adjustment",
      label: t("Adjustment"),
      badgeClass: "bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/25",
    };
  }
  if (row.section === "recoveries" || row.action?.includes("RECOVERY") || row.reference?.startsWith("REC-")) {
    return {
      type: "recovery",
      label: t("Recovery"),
      badgeClass: "bg-purple-500/10 text-purple-700 dark:text-purple-400 border-purple-500/25",
    };
  }
  if (row.sourceType === "BOOKING" || row.action?.includes("BOOKING") || row.action?.includes("CAPTURE")) {
    return {
      type: "booking",
      label: t("Booking"),
      badgeClass: "bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 border-indigo-500/25",
    };
  }
  return null;
}

function getMovementTitle(
  row: { section?: string; action?: string; reference?: string; status?: string; reason?: string; note?: string; fundingSource?: string; details?: Record<string, unknown> },
  t: (s: string) => string
) {
  if (row.section === "audit" || row.action?.includes("AUDIT") || row.action === "LEDGER_AUDIT") {
    return t("Security & System Audit Log");
  }
  if (row.action === "POLICY_CHANGED" || row.action === "POLICY_UPDATED") {
    return t("Booking Payment Policy Updated");
  }
  if (row.action === "SAFETY_RESTRICTION_ENABLED" || (row.action === "WALLET_ACCESS_CHANGED" && (row.details?.["status"] === "SUSPENDED" || row.details?.["status"] === "RESTRICTED"))) {
    return t("Wallet Spending Access Restricted");
  }
  if (row.action === "SAFETY_RESTRICTION_REMOVED" || (row.action === "WALLET_ACCESS_CHANGED" && (row.details?.["status"] === "ACTIVE" || row.details?.["status"] === "UNRESTRICTED"))) {
    return t("Wallet Spending Access Restored");
  }
  if (row.action === "WALLET_ACCESS_CHANGED") {
    return t("Wallet Access Status Updated");
  }
  if (row.action === "NOTICE_QUEUED") {
    const detailsTitle = (row.details as Record<string, unknown> | undefined)?.["title"];
    if (detailsTitle === "Wallet spending access restored" || row.reason === "Wallet spending access restored") {
      return t("Wallet Spending Access Restored");
    }
    if (detailsTitle === "Wallet spending access restricted" || row.reason === "Wallet spending access restricted") {
      return t("Wallet Spending Access Restricted");
    }
    if (detailsTitle === "Money added to wallet" || row.reason === "Money added to wallet") {
      return t("System Notification: Wallet Credited");
    }
    if (detailsTitle) {
      return t(String(detailsTitle));
    }
    if (row.reason) {
      return t(row.reason);
    }
    return t("System Notification Logged");
  }
  if (row.action === "MONTHLY_BILLING_CUTOVER") {
    return t("Monthly Billing Cycle Cutover");
  }
  if (row.action === "COMMERCIAL_SETTLEMENT_CREDIT") {
    return t("Tour Booking Profit Settlement");
  }
  if (row.action === "CREDIT_VERIFIED") {
    return t("Finance Credit Verification Updated");
  }
  if (isFinancePaymentCredit(row.action)) {
    return t("Monthly Settlement Credit");
  }
  const actionLabel = row.action ? ACTION_LABELS[row.action] : undefined;
  if (actionLabel) {
    return t(actionLabel);
  }
  if (row.section === "deductions" || row.reference?.startsWith("DED-")) {
    if (row.status === "AWAITING_PARTNER_CONFIRMATION") return t("Deduction awaiting partner confirmation");
    if (row.status === "APPROVED") return t("Deduction confirmed & processed");
    if (row.status === "REJECTED") return t("Deduction declined by partner");
    return t("Wallet Balance Deduction");
  }
  if (row.section === "top-ups" || row.reference?.startsWith("TOP-")) {
    if (row.status === "APPROVED") return t("Bank Deposit Verified & Credited");
    if (row.status === "PENDING_REVIEW") return t("Deposit awaiting review");
    if (row.status === "REJECTED") return t("Deposit rejected");
    if (row.status === "WITHDRAWN") return t("Deposit request withdrawn");
    return t("Bank Wire Deposit");
  }
  if (row.section === "payouts" || row.reference?.startsWith("PAY-")) {
    if (row.status === "PAID") return t("Bank Withdrawal Paid");
    if (row.status === "PENDING_REVIEW") return t("Withdrawal Awaiting Review");
    if (row.status === "PROCESSING" || row.status === "APPROVED") return t("Withdrawal Processing");
    if (row.status === "REJECTED") return t("Withdrawal Rejected");
    if (row.status === "CANCELLED" || row.status === "WITHDRAWN") return t("Withdrawal Cancelled");
    if (row.status === "RECONCILIATION_REQUIRED") return t("Bank Reconciliation Required");
    return t("Bank Withdrawal Paid");
  }
  if (row.section === "reservations" || row.reference?.startsWith("RES-")) {
    if (row.status === "ACTIVE") return t("Booking funds reserved for tour");
    if (row.status === "RELEASED") return t("Booking Funds Released");
    if (row.status === "CAPTURED") return t("Funds Hold Applied");
    return t("Booking Funds Reservation");
  }
  if (row.section === "recoveries" || row.reference?.startsWith("REC-")) {
    return t("Negative Balance Recovery");
  }
  if (row.action === "FINANCE_TRANSFER" || (row.reason && /swept|credit transferred|historical commercial credit/i.test(row.reason))) {
    return t("Commercial Credit Moved to Wallet");
  }
  if (row.reason && /completed tour earnings|tour earnings|completed tour profit|tour completed/i.test(row.reason)) {
    return t("Tour Booking Profit");
  }
  if (row.reason && /collection correction|collection adjustment/i.test(row.reason)) {
    return t("Tour Collection Adjustment");
  }
  if (row.reason && /reversal|bank return|returned payment|payment reversal/i.test(row.reason)) {
    return t("Payment Reversal (Bank Return)");
  }
  if (
    row.action === "MONTHLY_FINANCE_TRANSFER" ||
    (row.reason && /finance for .* transferred to wallet|monthly finance transfer/i.test(row.reason))
  ) {
    const details = row.details as Record<string, unknown> | undefined;
    const month = (details?.["billingMonth"] as string | undefined) || (row.reason?.match(/finance for ([\d-]+)/i)?.[1]);
    const curr = (details?.["currencyCode"] as string | undefined) || (row as { postings?: Array<{ currencyCode?: string }> }).postings?.find(p => p.currencyCode !== "USD")?.currencyCode;
    if (month && curr && curr !== "USD") {
      return `${t("Monthly Finance Settlement")} (${curr} · ${month})`;
    }
    if (month) {
      return `${t("Monthly Finance Settlement")} (${month})`;
    }
    return t("Monthly Finance Settlement");
  }
  if (row.section === "activity" || row.section === "audit") {
    return row.reference || row.reason || t("Security & System Audit Log");
  }
  return row.reference || t("Balance Reconciliation");
}

export function WalletWorkspace({
  mode,
  initialPartnerId = "",
  initialSummary = null,
}: {
  mode: "platform" | "partner";
  initialPartnerId?: string;
  initialSummary?: WalletSummary | null;
}) {
  const translateUi = useT();
  const { t, locale } = useLocalization();
  const params = useSearchParams();
  const admin = mode === "platform";
  const access = useAccess();
  const isPlatformOwner = Boolean(admin && access?.owner && access.workspace === "PLATFORM");

  // Selected partner
  const [partnerId, setPartnerId] = useState(
    initialPartnerId || (admin ? params.get("partnerId") ?? "" : "")
  );

  // Admin Scope: "partner" (individual partner wallet) | "global" (platform-wide company accounts & routes)
  const [adminScope, setAdminScope] = useState<"partner" | "global">("partner");
  const [scopeLoading, setScopeLoading] = useState(false);
  const [partnersLoading, setPartnersLoading] = useState(false);

  // Admin Partner Selector & Search State
  const [partners, setPartners] = useState<PartnerItem[]>([]);
  const [partnerSearch, setPartnerSearch] = useState("");
  const [partnerStatusFilter, setPartnerStatusFilter] = useState<"ALL" | "ACTIVE" | "PENDING_REVIEW" | "SUSPENDED">("ALL");
  const partnerPagination = useCursorPagination(JSON.stringify([partnerSearch, partnerStatusFilter]), 10);
  const [partnerTotal, setPartnerTotal] = useState<number | undefined>(undefined);
  const [partnerSelectorOpen, setPartnerSelectorOpen] = useState(false);
  const [partnerCursor, setPartnerCursor] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [globalTab, setGlobalTab] = useState<"all" | "methods" | "routes" | "policy">("all");
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const handleCopyField = (val: string, key: string) => {
    void navigator.clipboard.writeText(val);
    setCopiedField(key);
    setTimeout(() => setCopiedField(null), 2000);
  };

  // Pending Review Queue & Negative Balances (for Admin Action Center)
  const [pendingQueueTotal, setPendingQueueTotal] = useState(0);

  // Wallet Data State
  const [summary, setSummary] = useState<Summary | null>(initialSummary);
  const initialSummaryRef = useRef(initialSummary);
  const [config, setConfig] = useState<WalletConfiguration>({
    methods: [],
    destinations: [],
    routes: [],
  });

  // 3 Streamlined Executive Desk Tabs: "activity" | "destinations" | "finance"
  const [mainTab, setMainTab] = useState<"activity" | "destinations" | "finance">("activity");

  // Activity search & category filter: "all" | "top-ups" | "payouts" | "reservations" | "recoveries"
  const [activityFilter, setActivityFilter] = useState<string>("all");
  const [financialPeriod, setFinancialPeriod] = useState<FinancePeriodInput>({ period: "THIS_MONTH" });
  const financialPeriodQuery = financePeriodParams(financialPeriod);
  const [activitySearch, setActivitySearch] = useState("");
  const [activityQuery, setActivityQuery] = useState("");
  const [recordTotal, setRecordTotal] = useState(0);
  useEffect(() => { const timer = setTimeout(() => setActivityQuery(activitySearch.trim()), 250); return () => clearTimeout(timer); }, [activitySearch]);

  const activityPagination = useCursorPagination(
    JSON.stringify([partnerId, mainTab, activityFilter, activityQuery,financialPeriodQuery]),
    15
  );

  const [rows, setRows] = useState<WalletItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(!admin && !initialSummary);
  const [error, setError] = useState("");
  const [modal, setModal] = useState<{ action: WalletAction; item?: WalletItem } | null>(null);
  const [detail, setDetail] = useState<WalletItem | null>(null);
  const detailTitleRef = useRef<HTMLHeadingElement>(null);
  const [declineReason, setDeclineReason] = useState("");
  const [showDeclineForm, setShowDeclineForm] = useState(false);
  const [confirmingDeduction, setConfirmingDeduction] = useState(false);
  const [previewReceipt, setPreviewReceipt] = useState<ReceiptPreviewInfo | null>(null);
  const [refresh, setRefresh] = useState(0);

  const generation = useRef(0);
  const partnerLookupGeneration = useRef(0);
  const topActionsRef = useRef<HTMLDivElement>(null);
  const [isScrolledPastTop, setIsScrolledPastTop] = useState(false);

  useEffect(() => {
    const checkVisibility = () => {
      const el = topActionsRef.current;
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
  const base = `/api/${admin ? "platform" : "partner"}/wallet/accounts/${encodeURIComponent(admin && adminScope === "global" ? "global" : partnerId || "self")}`;
  const translateWalletLoadError = useCommittedCallback(t);

  // Currency helper
  const currency = useCallback(
    (amount: string | undefined, code = "USD") =>
      new Intl.NumberFormat(locale === "und" ? "en" : locale, {
        style: "currency",
        currency: code,
      }).format(Number(amount ?? 0)),
    [locale]
  );

  // Date helper
  const date = (value?: string) =>
    value
      ? uiDateTimeFormat(locale === "und" ? "en" : locale, {
          dateStyle: "medium",
          timeStyle: "short",
        }).format(new Date(value))
      : "—";

  // Listen for browser back / forward navigation (popstate) to keep partner selection in sync
  useEffect(() => {
    const handlePopState = () => {
      if (typeof window === "undefined") return;
      const currentParams = new URLSearchParams(window.location.search);
      const pId = currentParams.get("partnerId") ?? "";
      const view = currentParams.get("view");
      if (admin) {
        if (view === "global") {
          setAdminScope("global");
        } else {
          setAdminScope("partner");
        }
        setPartnerId(pId);
        if (!pId) {
          setSummary(null);
          setRows([]);
          setDetail(null);
        }
      }
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [admin]);

  // Check URL searchParams for automatic action popup, view mode or partner selection
  useEffect(() => {
    const requestedAction = params.get("action") as WalletAction | null;
    if (requestedAction && ["top-up", "transfer", "payout", "destination"].includes(requestedAction)) {
      setModal({ action: requestedAction });
      const url=new URL(window.location.href);url.searchParams.delete("action");window.history.replaceState({},"",url.toString());
    }

    const requestedTab = params.get("tab");
    if (requestedTab === "destinations" || requestedTab === "activity" || requestedTab === "finance") {
      setMainTab(requestedTab);
    }

    const destId = params.get("destinationId");
    const revId = params.get("revisionId");
    const actionParam = params.get("action");
    if (admin && destId && actionParam === "verify") {
      setMainTab("destinations");
      open("destination-review", { id: destId, revisionId: revId ?? "" });
    }

    const view = params.get("view");
    if (view === "global") {
      setAdminScope("global");
    } else if (view === "partner" || params.get("partnerId") || params.get("queue")) {
      setAdminScope("partner");
    }

    const pId = params.get("partnerId");
    if (admin && (pId ?? "") !== partnerId) {
      setPartnerId(pId ?? "");
      setSummary(null);
      setRows([]);
    }
  }, [params]);

  // Deep-link specific wallet record inspection
  useEffect(() => {
    const itemId = params.get("itemId");
    if (!itemId || (admin && !partnerId) || (params.get("partnerId") && params.get("partnerId") !== partnerId)) return;
    const abort = new AbortController();
    void fetch(`${base}/records/${encodeURIComponent(itemId)}`, { signal: abort.signal }).then(async (r) => {
      const p = await r.json();
      if (!r.ok) throw new Error(p.message ?? t("Wallet could not be loaded."));
      if (admin && p.data.section === "top-ups" && p.data.item.status === "PENDING_REVIEW") {
        setMainTab("activity");
        setActivityFilter("top-ups");
        open("top-up-decision", p.data.item);
      } else if (admin && p.data.section === "payouts" && p.data.item.status === "PENDING_REVIEW") {
        setMainTab("activity");
        setActivityFilter("payouts");
        open("payout-transition", p.data.item);
      } else if (admin && p.data.section === "destinations" && (p.data.item.status === "PENDING_REVIEW" || p.data.item.status === "PENDING")) {
        setMainTab("destinations");
        open("destination-review", p.data.item);
      } else if (p.data.section === "destinations") {
        setMainTab("destinations");
        setDetail({ ...p.data.item, section: p.data.section });
      } else {
        setMainTab("activity");
        setActivityFilter(p.data.section === "transactions" ? "all" : p.data.section);
        setDetail({ ...p.data.item, section: p.data.section });
      }
      // Clear itemId from URL so refreshing does NOT re-trigger auto-opening!
      if (typeof window !== "undefined") {
        const url = new URL(window.location.href);
        url.searchParams.delete("itemId");
        window.history.replaceState({}, "", url.pathname + (url.search ? url.search : ""));
      }
    }).catch((e) => {
      if (e.name !== "AbortError") setError(e.message);
    });
    return () => abort.abort();
  }, [params, base, admin, partnerId, t]);

  // Listen for global wallet updates and navbar popover events
  useEffect(() => {
    const handleUpdate = () => reload();
    const handleSetScope = (e: Event) => {
      const custom = e as CustomEvent<"partner" | "global">;
      if (custom.detail === "partner" || custom.detail === "global") {
        setAdminScope(custom.detail);
      }
    };
    const handleSelectPartnerQueue = (e: Event) => {
      const custom = e as CustomEvent<{ partnerId: string; tab: string }>;
      if (custom.detail?.partnerId) {
        setAdminScope("partner");
        setPartnerId(custom.detail.partnerId);
        setMainTab("activity");
        setActivityFilter(custom.detail.tab || "all");
        setSummary(null);
        setRows([]);
      }
    };

    window.addEventListener("wallet:updated", handleUpdate);
    window.addEventListener("finance:updated", handleUpdate);
    window.addEventListener("wallet:set-scope", handleSetScope);
    window.addEventListener("wallet:select-partner-queue", handleSelectPartnerQueue);

    let channel: BroadcastChannel | null = null;
    let finChannel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        channel = new BroadcastChannel("wallet-channel");
        channel.onmessage = () => handleUpdate();
      } catch {
        channel = null;
      }
      try {
        finChannel = new BroadcastChannel("fp_finance_sync");
        finChannel.onmessage = () => handleUpdate();
      } catch {
        finChannel = null;
      }
    }

    return () => {
      window.removeEventListener("wallet:updated", handleUpdate);
      window.removeEventListener("finance:updated", handleUpdate);
      window.removeEventListener("wallet:set-scope", handleSetScope);
      window.removeEventListener("wallet:select-partner-queue", handleSelectPartnerQueue);
      if (channel) {
        channel.close();
      }
      if (finChannel) {
        finChannel.close();
      }
    };
  }, []);

  // Partner search for Platform Admin with modern pagination
  useEffect(() => {
    if (!admin) return;
    const lookupGeneration=++partnerLookupGeneration.current;
    const abort = new AbortController();
    setPartnersLoading(true);
    const timer = setTimeout(() => {
      const cursorParam = partnerPagination.cursor ? `&cursor=${encodeURIComponent(partnerPagination.cursor)}` : "";
      void fetch(`/api/platform/wallet/partners?search=${encodeURIComponent(partnerSearch)}&status=${partnerStatusFilter}${cursorParam}&limit=${partnerPagination.size}`, {
        signal: abort.signal,
      })
        .then(async (r) => {
          const p = await r.json();
          if (!r.ok) throw new Error(p.message ?? t("Partners could not be loaded."));
          const items: PartnerItem[] = p.data.items ?? [];
          if(lookupGeneration!==partnerLookupGeneration.current)return;
          setPartners(items);
          setPartnerTotal(p.data.total ?? items.length);
          setPartnerCursor(p.data.nextCursor ?? null);
          const fromUrl = params.get("partnerId");
          if (fromUrl && !partnerId) {
            setPartnerId(fromUrl);
          }
        })
        .catch((e) => {
          if (e.name !== "AbortError") setError(e.message);
        })
        .finally(() => {
          setPartnersLoading(false);
        });
    }, 200);

    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [admin, partnerSearch, partnerStatusFilter, partnerPagination.cursor, partnerPagination.size, t, params]);

  // Main data loader
  useEffect(() => {
    if (admin && !partnerId && adminScope !== "global") {
      setSummary(null);
      setRows([]);
      setScopeLoading(false);
      return;
    }
    const abort = new AbortController();
    const current = ++generation.current;
    setBusy(true);
    setError("");

    if (admin && adminScope === "global") {
      setScopeLoading(true);
      void fetch(`${base}/configuration`, { signal: abort.signal })
        .then(async (r) => {
          const c = await r.json();
          if (!r.ok) throw new Error(c.message ?? t("Global configuration could not be loaded."));
          if (current === generation.current) {
            setConfig(c.data);
          }
        })
        .catch((e) => {
          if (e.name !== "AbortError" && current === generation.current) setError(e.message);
        })
        .finally(() => {
          if (current === generation.current) {
            setBusy(false);
            setScopeLoading(false);
          }
        });
      return () => abort.abort();
    }

    const sectionResource =
      mainTab === "activity"
        ? activityFilter === "all"
          ? "all"
          : activityFilter
        : mainTab;

    void (async () => {
      let account = initialSummaryRef.current;
      initialSummaryRef.current = null;
      if (!account) {
        const response = await fetch(base, { signal: abort.signal });
        const payload = await response.json() as { data: Summary; message?: string };
        if (!response.ok) throw new Error(payload.message ?? translateWalletLoadError("Wallet could not be loaded."));
        account = payload.data;
      }
      if (abort.signal.aborted || current !== generation.current) return;
      setSummary(account);

      if (!account.installed) {
        setRows([]);
        return;
      }

      const activityCursorParam = activityPagination.cursor ? `&cursor=${encodeURIComponent(activityPagination.cursor)}` : "";
      const [configuration, page] = await Promise.all([
        fetch(`${base}/configuration`, { signal: abort.signal }),
        mainTab === "destinations" || mainTab === "finance"
          ? Promise.resolve(null)
          : fetch(`${base}/pages/${sectionResource}?${financialPeriodQuery}&search=${encodeURIComponent(activityQuery)}${activityCursorParam}&limit=${activityPagination.size}`, { signal: abort.signal }),
      ]);

      const c = await configuration.json();
      if (!configuration.ok) throw new Error(c.message ?? translateWalletLoadError("Wallet could not be loaded."));
      const list = page ? await page.json() : null;
      if (page && !page.ok) throw new Error(list?.message ?? translateWalletLoadError("Wallet could not be loaded."));

      if (current === generation.current) {
        setConfig(c.data);
        setRows(list?.data.items ?? []);
        setRecordTotal(list?.data.total ?? 0);
        setNextCursor(list?.data.nextCursor ?? null);
      }
    })()
      .catch((e) => {
        if (e.name !== "AbortError" && current === generation.current) setError(e.message);
      })
      .finally(() => {
        if (current === generation.current) {
          setBusy(false);
          setScopeLoading(false);
        }
      });

    return () => abort.abort();
  }, [base, partnerId, adminScope, mainTab, activityFilter, activityQuery, activityPagination.cursor, activityPagination.size, financialPeriodQuery, refresh, admin, translateWalletLoadError]);

  const open = (action: WalletAction, item?: WalletItem) => {
    if (access && !walletActionCapabilities(action).some((permission) => hasPermission(access, permission))) {
      const msg = t("Your role does not include this action. Your workspace owner can update your access.");
      toast.error(msg);
      return;
    }
    setModal({ action, ...(item ? { item } : {}) });
  };

  const reload = () => setRefresh((v) => v + 1);

  const handleConfirmDeduction = async (action: "APPROVE" | "DECLINE", declineReasonText?: string) => {
    if (!detail?.id) return;
    setConfirmingDeduction(true);
    try {
      const res = await fetch(`${base}/actions/deduction-confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deductionId: detail.id,
          action,
          ...(declineReasonText ? { reason: declineReasonText.trim() } : {}),
        }),
      });
      const result = await res.json();
      if (!res.ok) {
        throw new Error(result.message || t("Failed to process deduction confirmation"));
      }
      toast.success(
        action === "APPROVE"
          ? t("Wallet deduction approved and applied successfully.")
          : t("Wallet deduction request declined.")
      );
      setShowDeclineForm(false);
      setDeclineReason("");
      setDetail(null);
      broadcastWalletUpdated();
      reload();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : t("Failed to process deduction confirmation");
      toast.error(message);
    } finally {
      setConfirmingDeduction(false);
    }
  };

  // Silent Smart-Sync: periodic background reconciliation without UI flashing or input disruption
  const isSyncingRef = useRef(false);
  const silentReconcile = useCallback(async () => {
    // Safety checks: do not sync if tab is hidden, dialog is open, user is typing search, or currently busy
    if (typeof document === "undefined" || document.visibilityState !== "visible") return;
    if (modal !== null || detail !== null || previewReceipt !== null || busy) return;
    if (activitySearch.trim() !== activityQuery.trim()) return;
    if (admin && !partnerId && adminScope !== "global") return;
    if (isSyncingRef.current) return;

    isSyncingRef.current = true;
    try {
      const sectionResource =
        mainTab === "activity"
          ? activityFilter === "all"
            ? "all"
            : activityFilter
          : mainTab;

      const activityCursorParam = activityPagination.cursor ? `&cursor=${encodeURIComponent(activityPagination.cursor)}` : "";

      const [summaryRes, pageRes] = await Promise.all([
        fetch(base),
        mainTab === "destinations" || mainTab === "finance"
          ? Promise.resolve(null)
          : fetch(`${base}/pages/${sectionResource}?${financialPeriodQuery}&search=${encodeURIComponent(activityQuery)}${activityCursorParam}&limit=${activityPagination.size}`),
      ]);

      if (summaryRes.ok) {
        const sumJson = await summaryRes.json();
        if (sumJson?.data) {
          const nextSum = sumJson.data;
          let summaryChanged = false;
          setSummary((prev) => {
            const prevFinance = JSON.stringify(prev?.finance);
            const nextFinance = JSON.stringify(nextSum?.finance);
            if (
              !prev ||
              prev.available !== nextSum.available ||
              prev.reserved !== nextSum.reserved ||
              prev.total !== nextSum.total ||
              prev.status !== nextSum.status ||
              prevFinance !== nextFinance
            ) {
              summaryChanged = true;
              return nextSum;
            }
            return prev;
          });

          if (summaryChanged) {
            broadcastWalletUpdated();
          }
        }
      }

      if (pageRes && pageRes.ok) {
        const pageJson = await pageRes.json();
        if (pageJson?.data) {
          const newItems: WalletItem[] = pageJson.data.items ?? [];
          const newTotal: number = pageJson.data.total ?? 0;
          const newNextCursor: string | null = pageJson.data.nextCursor ?? null;

          setRows((prevRows) => {
            const isChanged =
              prevRows.length !== newItems.length ||
              prevRows.some((oldItem, idx) => {
                const newItem = newItems[idx];
                return (
                  !newItem ||
                  newItem.id !== oldItem.id ||
                  newItem.status !== oldItem.status ||
                  newItem.amount !== oldItem.amount
                );
              });

            return isChanged ? newItems : prevRows;
          });

          setRecordTotal((prev) => (prev !== newTotal ? newTotal : prev));
          setNextCursor((prev) => (prev !== newNextCursor ? newNextCursor : prev));
        }
      }
    } catch {
      // Silently ignore background polling blips to never disturb the user
    } finally {
      isSyncingRef.current = false;
    }
  }, [base, partnerId, admin, adminScope, modal, detail, previewReceipt, busy, activitySearch, activityQuery, mainTab, activityFilter, activityPagination.cursor, activityPagination.size,financialPeriodQuery,financialPeriodQuery]);

  // Set up smart polling timer and focus/visibility listeners
  useEffect(() => {
    // 10-second polling interval while visible
    const interval = setInterval(() => {
      void silentReconcile();
    }, 10000);

    const handleFocus = () => {
      void silentReconcile();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void silentReconcile();
      }
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [silentReconcile]);


  const handleCopyPartnerId = () => {
    if (!partnerId) return;
    void navigator.clipboard.writeText(partnerId);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  };

  // Selected partner object
  const selectedPartner = useMemo(() => {
    return partners.find((p) => p.id === partnerId) ?? (summary?.partner ? { id: summary.partner.id, legalName: summary.partner.legalName } : null);
  }, [partners, partnerId, summary?.partner]);

  // Filtered partners by status
  const filteredPartners = useMemo(() => {
    let list = partners;
    if (partnerStatusFilter === "ACTIVE") {
      list = list.filter((p) => p.status === "ACTIVE");
    } else if (partnerStatusFilter === "PENDING_REVIEW") {
      list = list.filter((p) => p.status === "PENDING_REVIEW" || p.status === "PENDING");
    } else if (partnerStatusFilter === "SUSPENDED") {
      list = list.filter((p) => p.status === "SUSPENDED");
    }
    return list;
  }, [partners, partnerStatusFilter]);

  // Client-side search filtered rows for activity
  const filteredRows = useMemo(() => {
    const list = rows.filter((row) => {
      if (activityFilter === "all") {
        if (
          row.section === "recoveries" &&
          (row.status === "RESOLVED" || row.outstandingUsd === "0" || row.outstandingUsd === "0.00")
        ) {
          return false;
        }
        if (row.section === "top-ups" && (row.status === "WITHDRAWN" || row.status === "CANCELLED")) {
          return false;
        }
        if (row.section === "reservations" && (row.status !== "ACTIVE" || row.sourceType === "PAYOUT")) {
          return false;
        }
        if (
          row.section === "audit" ||
          row.section === "activity" ||
          row.sourceType === "WALLET_EVENT" ||
          row.action?.includes("AUDIT") ||
          row.action === "LEDGER_AUDIT" ||
          row.action === "WALLET_ACCESS_CHANGED" ||
          row.action === "NOTICE_QUEUED" ||
          row.action === "MONTHLY_BILLING_CUTOVER" ||
          row.action?.includes("POLICY") ||
          row.action?.includes("SAFETY_RESTRICTION") ||
          row.action === "CREDIT_VERIFIED"
        ) {
          return false;
        }
      }
      return true;
    });

    if (activityFilter === "activity") {
      const deduped: typeof list = [];
      for (let i = 0; i < list.length; i++) {
        const current = list[i]!;
        if (current.action === "NOTICE_QUEUED") {
          // Check if there is an adjacent companion WALLET_ACCESS_CHANGED
          const companion = list.find((other, otherIdx) =>
            Math.abs(otherIdx - i) <= 2 &&
            other.id !== current.id &&
            other.action === "WALLET_ACCESS_CHANGED" &&
            Math.abs(new Date(other.createdAt ?? 0).getTime() - new Date(current.createdAt ?? 0).getTime()) < 3000
          );
          if (companion) {
            continue;
          }

          // Check if this is an identical duplicate NOTICE_QUEUED right next to another one
          const prev = deduped[deduped.length - 1];
          if (
            prev &&
            prev.action === "NOTICE_QUEUED" &&
            prev.reason === current.reason &&
            (prev.details as Record<string, unknown> | undefined)?.["body"] === (current.details as Record<string, unknown> | undefined)?.["body"] &&
            Math.abs(new Date(prev.createdAt ?? 0).getTime() - new Date(current.createdAt ?? 0).getTime()) < 2000
          ) {
            continue;
          }
        }
        deduped.push(current);
      }
      return deduped;
    }

    return list;
  }, [rows, activityFilter]);

  const handleScopeChange = useCallback((scope: "partner" | "global") => {
    if (adminScope === scope && !scopeLoading) return;
    setError("");
    setScopeLoading(true);
    setAdminScope(scope);
    const url=new URL(window.location.href);url.searchParams.set("view",scope);url.searchParams.delete("itemId");window.history.pushState({},"",url.toString());
    if (scope === "global") {
      setBusy(true);
    } else {
      setTimeout(() => {
        setScopeLoading(false);
      }, 250);
    }
  }, [adminScope, scopeLoading]);

  const handlePartnerStatusFilter = (filter: "ALL" | "ACTIVE" | "PENDING_REVIEW" | "SUSPENDED") => {
    if (partnerStatusFilter === filter) return;
    setPartnersLoading(true);
    setPartnerStatusFilter(filter);
    setTimeout(() => {
      setPartnersLoading(false);
    }, 200);
  };

  const handleSelectPartner = (id: string) => {
    setBusy(true);
    setPartnerId(id);
    setSummary(null);
    setRows([]);
    setDetail(null);
    setPartnerSelectorOpen(false);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (id) {
        url.searchParams.set("partnerId", id);
      } else {
        url.searchParams.delete("partnerId");
      }
      url.searchParams.set("view","partner");url.searchParams.delete("itemId");url.searchParams.delete("queue");
      window.history.pushState({ partnerId: id }, "", url.toString());
    }
  };

  const handleClearPartner = () => {
    setPartnerId("");
    setSummary(null);
    setRows([]);
    setDetail(null);
    setPartnerSelectorOpen(false);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.delete("partnerId");
      url.searchParams.set("view","partner");url.searchParams.delete("itemId");url.searchParams.delete("queue");
      window.history.pushState({ partnerId: "" }, "", url.toString());
    }
  };



  return (
    <div className="space-y-6 pb-12 max-w-7xl mx-auto">
      {(!admin || adminScope === "partner") && <NegativeWalletWarning mode={admin?"platform":"partner"} partnerId={partnerId} />}
      {/* 1. Header with Eyebrow, Title & Actions (Platform Directory & Global Settings only) */}
      {admin && (!partnerId || adminScope === "global") && (
        <PageHeader
          eyebrow={admin ? undefined : translateUi("Commercial Settlements")}
          title={admin ? translateUi("Partner Wallets") : translateUi("Business Wallet")}
          description={
            admin
              ? translateUi("Manage partner account balances, reservations, and settlements.")
              : translateUi("Fund bookings with dedicated wallet balance, track all balance movements, and request verified bank withdrawals.")
          }
          actions={
            admin ? (
              <div className="flex items-center gap-2.5 flex-wrap">
                <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-background/80 dark:bg-card/80 border border-border/80 shadow-2xs backdrop-blur-xs text-xs font-bold text-foreground">
                  <Users className="size-4 text-primary" />
                  {partnersLoading && partnerTotal === undefined ? (
                    <span className="inline-flex items-center gap-1.5 text-muted-foreground font-medium">
                      <LoaderCircle className="size-3.5 animate-spin text-primary" />
                      <T source="Loading accounts…" />
                    </span>
                  ) : (
                    <span><T source="{count} Partner Accounts" values={{ count: partnerTotal ?? 0 }} /></span>
                  )}
                </div>
                {pendingQueueTotal > 0 && (
                  <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-500/10 dark:bg-amber-500/15 border border-amber-500/30 shadow-2xs text-xs font-bold text-amber-700 dark:text-amber-300">
                    <Clock className="size-4 text-amber-600 dark:text-amber-400" />
                    <span><T source="{count} Pending Reviews" values={{ count: pendingQueueTotal }} /></span>
                  </div>
                )}
              </div>
            ) : undefined
          }
        />
      )}

      {/* Global Alerts */}
      {error && (
        error.includes("Partner operational access requires an ACTIVE company") || error.includes("PENDING_REVIEW") ? (
          <PartnerPendingApprovalState
            feature="wallet"
            company={{
              legalName: summary?.partner?.legalName || "Partner Agency",
              displayName: null,
              status: "PENDING_REVIEW",
              partnerCompanyId: partnerId,
            }}
            onRefresh={reload}
          />
        ) : (
          <FormAlert
            variant="error"
            message={error}
            action={{
              label: <T source="Try again" />,
              onClick: reload,
            }}
            onDismiss={() => setError("")}
          />
        )
      )}

      {/* 2. Platform Admin Scope Navigation Strip (Shown only on Directory & Global Settings) */}
      {admin && (!partnerId || adminScope === "global") && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-2.5 sm:p-3 rounded-2xl border border-border/80 bg-card shadow-2xs">
          {/* Directory Scope Tabs */}
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-muted/60 border border-border/70" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={adminScope === "partner"}
              onClick={() => handleScopeChange("partner")}
              className={cn(
                "flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-bold transition-all cursor-pointer",
                adminScope === "partner"
                  ? "fp-selected-control shadow-xs"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
            >
              {scopeLoading && adminScope === "partner" ? (
                <LoaderCircle className="size-3.5 animate-spin text-current" />
              ) : (
                <Building2 className="size-3.5" />
              )}
              <span><T source="Partner Accounts" /></span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={adminScope === "global"}
              onClick={() => handleScopeChange("global")}
              className={cn(
                "flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-bold transition-all cursor-pointer",
                adminScope === "global"
                  ? "fp-selected-control shadow-xs"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
            >
              {scopeLoading && adminScope === "global" ? (
                <LoaderCircle className="size-3.5 animate-spin text-current" />
              ) : (
                <Globe className="size-3.5" />
              )}
              <span><T source="Platform Global Settings" /></span>
            </button>
          </div>

          {adminScope === "partner" ? (
            <div className="text-xs text-muted-foreground font-medium hidden sm:flex items-center gap-1.5 pe-1">
              <Building2 className="size-3.5 text-muted-foreground" />
              <span><T source="{count} partner accounts" values={{ count: partnerTotal ?? filteredPartners.length }} /></span>
            </div>
          ) : (
            <div className="text-xs text-muted-foreground font-medium hidden sm:flex items-center gap-1.5">
              <Globe className="size-3.5 text-[#8a6d1f] dark:text-[#d4af37]" />
              <span><T source="Platform receiving bank accounts & withdrawal routes" /></span>
            </div>
          )}
        </div>
      )}

      {/* 3. VERIFICATION & APPROVAL QUEUE (Action center at the top) */}
      {admin && adminScope === "partner" && !partnerId && (
        <WalletReviewQueue refreshKey={refresh} onTopUpCount={setPendingQueueTotal} onSelect={(id, section, itemId) => {
          setPartnerId(id); setMainTab("activity"); setActivityFilter(section); setSummary(null); setRows([]); setDetail(null);
          const url = new URL(window.location.href); url.searchParams.set("partnerId",id); url.searchParams.set("view","partner"); url.searchParams.set("queue",section);
          if (itemId) url.searchParams.set("itemId",itemId); else url.searchParams.delete("itemId");
          window.history.pushState({},"",url.toString());
        }} />
      )}

      {/* 4. PARTNER ACCOUNTS DIRECTORY */}
      {admin && adminScope === "partner" && !partnerId && (
        <section className="rounded-2xl border border-border bg-card overflow-hidden shadow-xs">
          {/* Integrated Search & Filter Bar */}
          <div className="p-3 sm:p-4 border-b border-border/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-muted/20">
            {/* Search Input */}
            <div className="relative flex-1 max-w-md">
              <Search className="absolute start-3 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
              <SearchInput
                value={partnerSearch}
                onValueChange={setPartnerSearch}
                placeholder={t("Search partner agencies by name…")}
                className="ps-8.5 pe-8 h-9 text-xs bg-background rounded-lg border-border"
              />
              {partnerSearch && (
                <AppTooltip content={t("Clear search")}>
                  <button
                    type="button"
                    onClick={() => setPartnerSearch("")}
                    className="absolute end-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                    aria-label={t("Clear search")}
                  >
                    <X className="size-3.5" />
                  </button>
                </AppTooltip>
              )}
            </div>

            {/* Filter Tabs */}
            <div className="flex max-w-full items-center gap-1.5 overflow-x-auto bg-muted/60 p-1 rounded-full border border-border/70 self-start sm:self-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {(["ALL", "ACTIVE", "PENDING_REVIEW", "SUSPENDED"] as const).map((filter) => (
                <button
                  key={filter}
                  type="button"
                  aria-pressed={partnerStatusFilter === filter}
                  onClick={() => handlePartnerStatusFilter(filter)}
                  className={cn(
                    "shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-bold transition-all cursor-pointer",
                    partnerStatusFilter === filter
                      ? "fp-selected-control shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {filter === "ALL" ? (
                    <T source="All" />
                  ) : filter === "ACTIVE" ? (
                    <T source="Active" />
                  ) : filter === "PENDING_REVIEW" ? (
                    <T source="Pending review" />
                  ) : (
                    <T source="Suspended" />
                  )}
                </button>
              ))}
            </div>
          </div>

          {/* Partner Rows */}
          <div className="divide-y divide-border/60">
            {partnersLoading || scopeLoading ? (
              <div className="divide-y divide-border/60 animate-in fade-in duration-200" role="status" aria-label={t("Loading partner agencies…")}>
                {[0, 1, 2, 3, 4].map((idx) => (
                  <div key={idx} className="flex items-center justify-between p-4 px-5">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <Skeleton className="size-9 rounded-xl shrink-0" />
                      <div className="space-y-1.5 min-w-0">
                        <Skeleton className="h-4 w-36 rounded-md" />
                        <Skeleton className="h-3 w-28 rounded-md" />
                      </div>
                    </div>
                    <Skeleton className="h-5 w-24 rounded-md" />
                  </div>
                ))}
              </div>
            ) : filteredPartners.length > 0 ? (
              filteredPartners.map((p) => {
                const name = p.displayName || p.legalName;
                const hasDistinctLegal = p.displayName && p.legalName && p.legalName.trim().toLowerCase() !== p.displayName.trim().toLowerCase();
                const initial = (p.displayName || p.legalName || "P")[0]?.toUpperCase();

                return (
                  <div
                    key={p.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleSelectPartner(p.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handleSelectPartner(p.id);
                      }
                    }}
                    className="group flex items-center justify-between gap-4 p-4 sm:px-6 hover:bg-[#8a6d1f]/[0.03] dark:hover:bg-[#d4af37]/[0.04] transition-all cursor-pointer border-s-2 border-s-transparent hover:border-s-[#8a6d1f] dark:hover:border-s-[#d4af37]"
                  >
                    <div className="flex items-center gap-4 min-w-0">
                      {/* Modern Gold Avatar Icon (hover is gold) */}
                      <div className="grid size-10 place-items-center rounded-2xl bg-[#8a6d1f]/10 text-[#8a6d1f] dark:bg-[#d4af37]/15 dark:text-[#f3d982] border border-[#8a6d1f]/20 font-bold text-sm shrink-0 group-hover:bg-[#8a6d1f] group-hover:text-white dark:group-hover:bg-[#d4af37] dark:group-hover:text-[#0b1329] group-hover:border-[#8a6d1f] dark:group-hover:border-[#d4af37] group-hover:scale-105 group-hover:shadow-md transition-all duration-200">
                        {initial}
                      </div>
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <span className="font-bold text-xs sm:text-sm text-foreground group-hover:text-[#8a6d1f] dark:group-hover:text-[#d4af37] transition-colors truncate">
                            {name}
                          </span>
                          {p.status && (
                            <span
                              className={cn(
                                "inline-flex items-center gap-1.5 text-[10px] font-semibold px-2 py-0.5 rounded-full border shadow-2xs",
                                p.status === "ACTIVE"
                                  ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20"
                                  : p.status === "SUSPENDED"
                                  ? "bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/20"
                                  : "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20"
                              )}
                            >
                              <span
                                className={cn(
                                  "size-1.5 rounded-full",
                                  p.status === "ACTIVE"
                                    ? "bg-emerald-500"
                                    : p.status === "SUSPENDED"
                                    ? "bg-rose-500"
                                    : "bg-amber-500"
                                )}
                              />
                              <LocalizedCode value={p.status} />
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-xs text-muted-foreground truncate">
                          {hasDistinctLegal ? (
                            <span className="truncate">{p.legalName}</span>
                          ) : (
                            <span className="font-mono text-[11px] text-muted-foreground/70"><T source="ID:" /> {p.id.slice(0, 8)}…</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-[#8a6d1f] dark:text-[#d4af37] bg-[#8a6d1f]/10 dark:bg-[#d4af37]/15 border border-[#8a6d1f]/20 group-hover:bg-[#8a6d1f] group-hover:text-white dark:group-hover:bg-[#d4af37] dark:group-hover:text-[#0b1329] group-hover:border-[#8a6d1f] dark:group-hover:border-[#d4af37] group-hover:shadow-xs transition-all duration-200">
                        <span><T source="Open Wallet" /></span>
                        <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5" />
                      </span>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="p-10 text-center space-y-2">
                <Building2 className="size-7 text-muted-foreground/60 mx-auto" />
                <p className="text-xs font-semibold text-foreground">
                  <T source="No partner agencies match your search query." />
                </p>
                <p className="text-xs text-muted-foreground max-w-xs mx-auto">
                  <T source="Try clearing filters or search for another agency brand name or legal name." />
                </p>
                {partnerSearch && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setPartnerSearch("")}
                    className="h-7 text-xs mt-2"
                  >
                    <T source="Clear Search" />
                  </Button>
                )}
              </div>
            )}
          </div>

          {/* Modern Pagination */}
          {filteredPartners.length > 0 && (
            <div className="border-t border-border/70 p-2 sm:p-3 bg-muted/10">
              <Pagination
                navigation={partnerPagination}
                nextCursor={partnerCursor}
                count={filteredPartners.length}
                total={partnerTotal}
                busy={partnersLoading}
                pageSizes={[10, 25, 50]}
                embedded
              />
            </div>
          )}
        </section>
      )}



      {/* Executive Loading Skeleton for Wallet */}
      {(!admin || (adminScope === "partner" && partnerId)) && busy && !summary && (
        <div className="space-y-6 animate-in fade-in duration-300" role="status" aria-label={t("Loading wallet…")}>
          {/* Header Skeleton */}
          <div className="p-4 rounded-2xl border border-border/80 bg-card shadow-2xs flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Skeleton className="size-10 rounded-xl" />
              <div className="space-y-2">
                <Skeleton className="h-4 w-40 rounded-md" />
                <Skeleton className="h-3 w-28 rounded-md" />
              </div>
            </div>
            <Skeleton className="h-9 w-32 rounded-xl" />
          </div>

          {/* 3 Balance KPI Cards Skeleton */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {[0, 1, 2].map((i) => (
              <div key={i} className="p-5 rounded-2xl border border-border/80 bg-card shadow-2xs space-y-3">
                <div className="flex justify-between items-center">
                  <Skeleton className="h-3 w-24 rounded-md" />
                  <Skeleton className="size-2 rounded-full" />
                </div>
                <Skeleton className="h-8 w-36 rounded-lg" />
                <Skeleton className="h-3 w-48 rounded-md" />
              </div>
            ))}
          </div>

          {/* Activity Desk Skeleton */}
          <div className="rounded-2xl border border-border/80 bg-card p-6 space-y-4">
            <div className="flex gap-2 border-b border-border/80 pb-3">
              <Skeleton className="h-8 w-28 rounded-xl" />
              <Skeleton className="h-8 w-36 rounded-xl" />
            </div>
            <div className="space-y-3 pt-2">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="flex justify-between items-center py-3">
                  <div className="flex items-center gap-3">
                    <Skeleton className="size-10 rounded-xl" />
                    <div className="space-y-1.5">
                      <Skeleton className="h-4 w-32 rounded-md" />
                      <Skeleton className="h-3 w-48 rounded-md" />
                    </div>
                  </div>
                  <Skeleton className="h-4 w-20 rounded-md" />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 4. Not Activated State */}
      {(!admin || (adminScope === "partner" && partnerId)) && summary && !summary.installed && (
        <div className="rounded-3xl border border-border/80 bg-card p-8 sm:p-12 text-center shadow-2xs max-w-lg mx-auto space-y-3">
          <div className="grid size-14 place-items-center rounded-2xl bg-muted/60 text-muted-foreground mx-auto border border-border/60">
            <WalletCards className="size-7" />
          </div>
          <h2 className="text-base font-bold text-foreground">
            <T source="Wallet is awaiting activation" />
          </h2>
          <p className="text-xs text-muted-foreground leading-relaxed">
            <T source="This business wallet is not active yet. Standard bookings and credit ledger remain available. Platform administration will confirm when activation is complete." />
          </p>
        </div>
      )}

      {/* 5. ACTIVATED UNIFIED EXECUTIVE DESK (Option 1) */}
      {(!admin || (adminScope === "partner" && partnerId)) && summary?.installed && (
        <div className="space-y-6">
          {/* Outgoing Restriction Pill Alert */}
          {summary.outgoingRestricted && (
            <FormAlert
              variant="warning"
              title={<T source="Outgoing Wallet Restrictions" />}
              message={
                <span>
                  <T source="Outgoing wallet funds are restricted. Existing booking reservations remain safe." />{" "}
                  {Number(summary.available ?? 0) > 0 && (
                    <span className="opacity-80 hidden sm:inline">
                      {t("{amount} available but locked until review.", {
                        amount: currency(summary.available),
                      })}
                    </span>
                  )}
                </span>
              }
              action={
                admin
                  ? {
                      label: <T source="Manage Safety Freeze" />,
                      onClick: () =>
                        open("suspend", {
                          id: partnerId,
                          version: summary.version ?? 0,
                          status: summary.status ?? "ACTIVE",
                        }),
                    }
                  : undefined
              }
            />
          )}

          {/* Pending Deduction Alert Banner for Partners */}
          {!admin && summary.pendingDeductions != null && summary.pendingDeductions > 0 && (
            <FormAlert
              variant="warning"
              title={t("Action Required: Balance Deduction Request")}
              message={t("Platform administration has submitted a balance deduction request that requires your confirmation. Please review the reason and confirm or decline.")}
              action={{
                label: t("Review Deduction Request"),
                onClick: () => {
                  setMainTab("activity");
                  setActivityFilter("deductions");
                },
              }}
            />
          )}

          {/* 3 HERO BALANCE CARDS + TOP ACTIONS: Unified Executive Desk Card */}
          <div data-wallet-balances className="rounded-2xl border border-border/80 bg-card shadow-2xs p-4.5 sm:p-5 space-y-4">
            {/* Sleek Top Navigation Bar: Back link on left, Refresh on right */}
            {admin && (
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b border-border/60">
                <button
                  type="button"
                  onClick={handleClearPartner}
                  className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-bold text-muted-foreground hover:text-foreground hover:bg-muted/80 transition-colors cursor-pointer -ms-1"
                >
                  <ArrowLeft className="size-3.5" />
                  <span><T source="Back to Partner Accounts" /></span>
                </button>
              </div>
            )}

            {/* Main Row: Identity & Primary Actions */}
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
              <div className="flex min-w-0 items-start sm:items-center gap-3.5">
                <div className="grid size-11 place-items-center rounded-2xl bg-amber-500/10 text-[#8a6d1f] dark:text-[#f3d982] border border-amber-500/20 font-bold shrink-0 shadow-2xs">
                  <Wallet className="size-5" />
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="break-words text-base sm:text-lg font-bold text-foreground">
                      {(selectedPartner?.displayName || summary.partner?.legalName || t("Business Settlement Account")).replace(/^Prartner\b/i, "Partner")}
                    </h2>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    {summary.partner?.legalName && selectedPartner?.displayName && summary.partner.legalName !== selectedPartner.displayName && (
                      <>
                        <span className="font-medium text-foreground/80">{summary.partner.legalName.replace(/^Prartner\b/i, "Partner")}</span>
                        <span>·</span>
                      </>
                    )}
                    <span className="inline-flex items-center gap-1 font-mono text-[11px] bg-muted/60 px-2 py-0.5 rounded-md border border-border/60">
                      <T source="ID:" /> {partnerId.slice(0, 8)}…
                      <AppTooltip content={t("Copy Partner ID")}>
                        <button
                          type="button"
                          onClick={handleCopyPartnerId}
                          className="hover:text-foreground cursor-pointer"
                          aria-label={t("Copy Partner ID")}
                        >
                          {copiedId ? <Check className="size-3 text-emerald-600" /> : <Copy className="size-3" />}
                        </button>
                      </AppTooltip>
                    </span>
                    <span>·</span>
                    <span>
                      {summary.policy?.mode === "REQUIRED"
                        ? t("Monthly Statement Billing (Legacy Prepaid Override)")
                        : t("Monthly Statement Billing (Commercial Credit)")}
                    </span>
                  </div>
                </div>
              </div>

              {/* Primary Actions Strip */}
              <div ref={topActionsRef} className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
                <FinancePeriodSelect value={financialPeriod} onChange={setFinancialPeriod} />
                <div className="h-5 w-px bg-border/60 hidden sm:block mx-0.5" />
                {admin ? (
                  <>
                    <Button
                      permissions={walletActionCapabilities("admin-adjustment")}
                      onClick={() => open("admin-adjustment", { id: partnerId, mode: "CREDIT" })}
                      className="h-9 px-3.5 text-xs font-bold gap-1.5 rounded-xl bg-[#d4af37] text-slate-950 hover:bg-[#c29d28] active:scale-[0.98] shadow-xs cursor-pointer transition-all inline-flex items-center font-sans tracking-tight shrink-0"
                    >
                      <Plus className="size-3.5 stroke-[2.5]" />
                      <span><T source="Top Up" /></span>
                    </Button>

                    <AppTooltip content={summary.outgoingRestricted ? t("Withdrawals are paused while an active safety freeze or restriction is placed on this wallet.") : undefined}>
                      <span className="inline-flex">
                        <Button
                          permissions={walletActionCapabilities("payout")}
                          variant="outline"
                          disabled={summary.outgoingRestricted}
                          onClick={() => open("payout")}
                          className={cn(
                            "h-9 px-3.5 text-xs font-bold gap-1.5 rounded-xl border transition-all inline-flex items-center shadow-2xs active:scale-[0.98] shrink-0",
                            summary.outgoingRestricted
                              ? "border-dashed border-border/80 bg-muted/40 text-muted-foreground/60 cursor-not-allowed opacity-60 hover:bg-muted/40"
                              : "border-border/80 bg-background/95 hover:bg-muted/70 hover:border-foreground/20 text-foreground cursor-pointer"
                          )}
                        >
                          <ArrowUpRight className={cn("size-3.5 stroke-[2.5]", summary.outgoingRestricted ? "text-muted-foreground/60" : "text-rose-600 dark:text-rose-400")} />
                          <span><T source="Withdraw to Bank" /></span>
                        </Button>
                      </span>
                    </AppTooltip>

                    {/* Compact Governance & Settings Action Menu */}
                    <ActionMenu
                      trigger={
                        <Button
                          variant="outline"
                          className="h-9 px-3 text-xs font-bold gap-1.5 rounded-xl border border-border/80 bg-background/95 hover:bg-muted/70 hover:border-foreground/20 text-foreground shadow-2xs cursor-pointer transition-all active:scale-[0.98] inline-flex items-center shrink-0"
                        >
                          <Settings2 className="size-3.5 text-muted-foreground" />
                          <span><T source="Manage" /></span>
                          <ChevronDown className="size-3 text-muted-foreground transition-transform duration-200" />
                        </Button>
                      }
                      heading={<T source="Partner Governance" />}
                    >
                    <ActionMenuItem
                      permission={walletActionCapabilities("admin-adjustment")[0]}
                      onClick={() => open("admin-adjustment", { id: partnerId, mode: "DEBIT" })}
                    >
                      <ArrowDownLeft className="size-4 text-rose-600 dark:text-rose-400" />
                      <span><T source="Manual Balance Deduction" /></span>
                    </ActionMenuItem>

                    <ActionMenuItem
                      permission={walletActionCapabilities("suspend")[0]}
                      onClick={() =>
                        open("suspend", {
                          id: partnerId,
                          version: summary.version ?? 0,
                          status: summary.status ?? "ACTIVE",
                        })
                      }
                    >
                      <ShieldAlert className="size-4 text-amber-600 dark:text-amber-400" />
                      <span><T source="Safety Freeze & Access" /></span>
                    </ActionMenuItem>

                    <ActionMenuItem
                      permission={walletActionCapabilities("policy")[0]}
                      onClick={() => open("policy")}
                    >
                      <Settings2 className="size-4 text-muted-foreground" />
                      <span><T source="Policy Overrides" /></span>
                    </ActionMenuItem>

                    <ActionMenuSeparator />

                    <ActionMenuItem asChild>
                      <Link href={`/partners/${partnerId}`} className="flex items-center gap-2.5 w-full">
                        <ExternalLink className="size-4 text-muted-foreground" />
                        <span><T source="Partner Profile & Center" /></span>
                      </Link>
                    </ActionMenuItem>
                  </ActionMenu>
                </>
              ) : (
                <>
                  <Button
                    permissions={walletActionCapabilities("top-up")}
                    onClick={() => open("top-up")}
                    className="h-9 px-4 text-xs font-bold gap-1.5 rounded-xl bg-[#d4af37] text-slate-950 hover:bg-[#c29d28] active:scale-[0.98] shadow-xs cursor-pointer transition-all inline-flex items-center shrink-0"
                  >
                    <Plus className="size-3.5 stroke-[2.5]" />
                    <span><T source="Add Funds (Top up)" /></span>
                  </Button>

                  <AppTooltip content={summary.outgoingRestricted ? t("Withdrawals are paused while an active safety freeze or restriction is placed on this wallet.") : undefined}>
                    <span className="inline-flex">
                      <Button
                        permissions={walletActionCapabilities("payout")}
                        variant="outline"
                        disabled={summary.outgoingRestricted}
                        onClick={() => open("payout")}
                        className={cn(
                          "h-9 px-3.5 text-xs font-bold gap-1.5 rounded-xl border transition-all inline-flex items-center shadow-2xs active:scale-[0.98] shrink-0",
                          summary.outgoingRestricted
                            ? "border-dashed border-border/80 bg-muted/40 text-muted-foreground/60 cursor-not-allowed opacity-60 hover:bg-muted/40"
                            : "border-border/80 bg-background/95 hover:bg-muted/70 hover:border-foreground/20 text-foreground cursor-pointer"
                        )}
                  >
                    <ArrowUpRight className={cn("size-3.5 stroke-[2.5]", summary.outgoingRestricted ? "text-muted-foreground/60" : "text-rose-600 dark:text-rose-400")} />
                    <span><T source="Withdraw to Bank" /></span>
                  </Button>
                    </span>
                  </AppTooltip>
                </>
              )}
            </div>
          </div>

          {/* Integrated Balance KPI Section inside the Same Card */}
          <div className="pt-4 border-t border-border/60">
            {(() => {
              const tourProfitsTotal = (() => {
                const fromRows = rows.reduce((acc, r) => {
                  if (r.reason && /completed tour earnings|tour earnings|completed tour profit|tour completed/i.test(r.reason)) {
                    const amt = Number(
                      (r.amount && Number(r.amount) > 0 ? r.amount : null) ??
                      r.postings?.find((p) => p.account === "WALLET" && Number(p.signedAmount) > 0)?.signedAmount ??
                      0
                    );
                    return acc + amt;
                  }
                  return acc;
                }, 0);
                if (fromRows > 0) return fromRows;
                if (summary?.tourProfitsTotal) {
                  const fromSum = Number(summary.tourProfitsTotal);
                  if (!Number.isNaN(fromSum) && fromSum > 0) return fromSum;
                }
                return 0;
              })();

              const kpis = resolveWalletKpis(
                {
                  total: summary.total ?? "0",
                  reserved: summary.reserved ?? "0",
                  available: summary.available ?? "0",
                  outgoingRestricted: summary.outgoingRestricted,
                  status: summary.status,
                  admin,
                  tourProfits: tourProfitsTotal,
                },
                (val) => currency(String(val))
              );

              // Determine grid columns based on active visible cards
              const visibleCardsCount =
                1 +
                (kpis.secondaryAlertCard ? 1 : 0) +
                (kpis.holdsCard ? 1 : 0) +
                (kpis.totalCard ? 1 : 0) +
                (kpis.tourProfitsCard ? 1 : 0);

              if (visibleCardsCount === 1) {
                if (kpis.state === "CASH_DEFICIT") {
                  return (
                    <div className="relative overflow-hidden rounded-2xl border border-rose-500/30 bg-gradient-to-br from-rose-500/[0.08] via-rose-500/[0.03] to-card/50 p-5 sm:p-6 shadow-sm transition-all space-y-4">
                      {/* Ambient background glow */}
                      <div className="absolute -end-16 -top-16 size-48 rounded-full bg-rose-500/10 blur-3xl pointer-events-none" />

                      <div className="relative flex flex-col md:flex-row md:items-start justify-between gap-5">
                        {/* Left Column: Title & Status, Large Numbers, Explanatory Hint */}
                        <div className="space-y-3 min-w-0 flex-1">
                          {/* Header Status & Badge */}
                          <div className="flex items-center gap-2.5 flex-wrap">
                            <div className="grid size-8 place-items-center rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/25 shrink-0 shadow-2xs">
                              <AlertTriangle className="size-4" />
                            </div>
                            <span className="text-sm font-bold text-rose-950 dark:text-rose-100 tracking-tight">
                              <T source={kpis.primaryCard.titleKey} />
                            </span>

                          </div>

                          {/* Large Tabular Deficit Figure */}
                          <div className="flex items-baseline gap-2 pt-0.5">
                            <span className="text-3xl sm:text-4xl lg:text-5xl font-black tracking-tight tabular-nums text-rose-600 dark:text-rose-400 font-mono">
                              {kpis.primaryCard.value}
                            </span>
                            <span className="font-mono text-sm sm:text-base font-bold text-rose-600/70 dark:text-rose-400/70 uppercase">
                              <T source="USD" />
                            </span>
                          </div>



                          {/* Hint text & footnote */}
                          <div className="pt-2 border-t border-rose-500/15 max-w-2xl space-y-1">
                            <p className="text-xs sm:text-sm text-rose-900/90 dark:text-rose-200/90 leading-relaxed font-medium" dir="auto">
                              {t(kpis.primaryCard.hintKey, kpis.primaryCard.hintValues)}
                            </p>
                            {kpis.primaryCard.footnoteKey && (
                              <p className="text-[11px] text-rose-800/70 dark:text-rose-300/70 leading-tight">
                                <T source={kpis.primaryCard.footnoteKey} />
                              </p>
                            )}
                          </div>
                        </div>

                      </div>
                    </div>
                  );
                }

                return (
                  <div className="relative overflow-hidden rounded-2xl border border-emerald-500/25 bg-gradient-to-br from-emerald-500/[0.06] via-emerald-500/[0.02] to-card/50 p-5 sm:p-6 shadow-sm transition-all space-y-4">
                    <div className="space-y-3 min-w-0 flex-1">
                      {/* Header Status & Icon */}
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <div className="grid size-8 place-items-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 shrink-0 shadow-2xs">
                          {kpis.state === "SAFETY_PAUSED" ? (
                            <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400" />
                          ) : kpis.numSpendable > 0 ? (
                            <Wallet className="size-4 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <Coins className="size-4 text-muted-foreground" />
                          )}
                        </div>
                        <span className="text-sm font-bold text-foreground tracking-tight">
                          <T source={kpis.primaryCard.titleKey} />
                        </span>
                        {kpis.primaryCard.badgeKey && kpis.state === "SAFETY_PAUSED" && (
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wide bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/30">
                            <T source={kpis.primaryCard.badgeKey} />
                          </span>
                        )}
                      </div>

                      {/* Tabular Spendable Figure */}
                      <div className="flex items-baseline gap-2 pt-0.5">
                        <span
                          className={cn(
                            "text-3xl sm:text-4xl lg:text-5xl font-black tracking-tight tabular-nums font-mono",
                            kpis.numSpendable > 0
                              ? "text-emerald-700 dark:text-emerald-300"
                              : "text-foreground"
                          )}
                        >
                          {kpis.primaryCard.value}
                        </span>
                        <span
                          className={cn(
                            "font-mono text-sm sm:text-base font-bold uppercase",
                            kpis.numSpendable > 0
                              ? "text-emerald-700/70 dark:text-emerald-300/70"
                              : "text-muted-foreground"
                          )}
                        >
                          <T source="USD" />
                        </span>
                      </div>

                      {/* Explanatory hint & footnote */}
                      <div className="pt-2 border-t border-emerald-500/15 max-w-2xl space-y-1">
                        <p
                          className={cn(
                            "text-xs sm:text-sm leading-relaxed font-medium",
                            kpis.numSpendable > 0
                              ? "text-emerald-950/85 dark:text-emerald-200/85"
                              : "text-muted-foreground"
                          )}
                          dir="auto"
                        >
                          {t(kpis.primaryCard.hintKey, kpis.primaryCard.hintValues)}
                        </p>
                        {kpis.primaryCard.footnoteKey && (
                          <p className="text-[11px] text-muted-foreground/75 leading-tight">
                            <T source={kpis.primaryCard.footnoteKey} />
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                );
              }

              return (
                <div className="space-y-2.5">
                  <div
                    className={cn(
                      "grid gap-3 pt-1",
                      visibleCardsCount === 2
                        ? "grid-cols-1 sm:grid-cols-2"
                        : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3"
                    )}
                  >
                    {/* Primary Card: Spendable Money or Cash Deficit */}
                    <div
                      className={cn(
                        "p-4 sm:p-4.5 rounded-xl border shadow-2xs space-y-2 transition-all relative overflow-hidden",
                        kpis.state === "CASH_DEFICIT"
                          ? "border-rose-500/25 dark:border-rose-500/30 bg-gradient-to-br from-rose-500/[0.08] via-rose-500/[0.03] to-card/50 dark:from-rose-500/[0.12] dark:via-rose-500/[0.04] dark:to-card/50"
                          : kpis.state === "SAFETY_PAUSED"
                          ? "border-amber-500/40 bg-amber-500/[0.05]"
                          : kpis.state === "HOLD_SHORTAGE"
                          ? "border-border/80 bg-muted/30"
                          : kpis.numSpendable > 0
                          ? "border-emerald-500/30 bg-emerald-500/[0.05] hover:border-emerald-500/50"
                          : "border-border/80 bg-card"
                      )}
                    >
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span
                          className={cn(
                            "flex items-center gap-2",
                            kpis.state === "CASH_DEFICIT"
                              ? "text-rose-950 dark:text-rose-100 font-bold"
                              : kpis.state === "SAFETY_PAUSED"
                              ? "text-amber-800 dark:text-amber-300"
                              : kpis.numSpendable > 0
                              ? "text-emerald-800 dark:text-emerald-300"
                              : "text-muted-foreground"
                          )}
                        >
                          {kpis.state === "CASH_DEFICIT" ? (
                            <div className="grid size-6 place-items-center rounded-lg bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/25 shrink-0">
                              <AlertTriangle className="size-3.5" />
                            </div>
                          ) : kpis.state === "SAFETY_PAUSED" ? (
                            <AlertTriangle className="size-3.5 text-amber-600 dark:text-amber-400" />
                          ) : kpis.numSpendable > 0 ? (
                            <Wallet className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <Coins className="size-3.5 text-muted-foreground" />
                          )}
                          <T source={kpis.primaryCard.titleKey} />
                        </span>
                        {kpis.primaryCard.badgeKey && (
                          <span
                            className={cn(
                              "px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase",
                              kpis.primaryCard.badgeVariant === "action" || kpis.state === "CASH_DEFICIT"
                                ? "inline-flex items-center gap-1.5 bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/25"
                                : kpis.primaryCard.badgeVariant === "ready"
                                ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                                : kpis.primaryCard.badgeVariant === "paused"
                                ? "bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/30"
                                : kpis.primaryCard.badgeVariant === "warning"
                                ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                                : "bg-muted text-muted-foreground"
                            )}
                          >
                            {(kpis.primaryCard.badgeVariant === "action" || kpis.state === "CASH_DEFICIT") && (
                              <span className="size-1.5 rounded-full bg-rose-500 animate-pulse" />
                            )}
                            <T source={kpis.primaryCard.badgeKey} />
                          </span>
                        )}
                      </div>
                      <div
                        className={cn(
                          "text-2xl sm:text-3xl font-black tracking-tight tabular-nums",
                          kpis.state === "CASH_DEFICIT"
                            ? "text-rose-600 dark:text-rose-400 font-mono"
                            : kpis.numSpendable > 0
                            ? "text-emerald-700 dark:text-emerald-300"
                            : "text-foreground"
                        )}
                      >
                        {kpis.primaryCard.value}{" "}
                        <span
                          className={cn(
                            "text-xs font-bold uppercase",
                            kpis.state === "CASH_DEFICIT"
                              ? "text-rose-600/70 dark:text-rose-400/70 font-mono"
                              : "opacity-75"
                          )}
                        >
                          <T source="USD" />
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        <p
                          className={cn(
                            "text-xs leading-relaxed",
                            kpis.state === "CASH_DEFICIT"
                              ? "text-rose-900/90 dark:text-rose-200/90 font-medium"
                              : "text-muted-foreground"
                          )}
                          dir="auto"
                        >
                          {t(kpis.primaryCard.hintKey, kpis.primaryCard.hintValues)}
                        </p>
                        {kpis.state === "CASH_DEFICIT" && !kpis.tourProfitsCard && (
                          <div className="pt-2 border-t border-rose-500/15">
                            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/[0.08] p-2 text-[11px] text-emerald-950 dark:text-emerald-200 flex items-start gap-1.5 font-medium">
                              <Sparkles className="size-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                              <span><T source="Tour profits credit instantly to offset this deficit." /></span>
                            </div>
                          </div>
                        )}


                      </div>
                    </div>

                    {/* Secondary Alert Card (Cash Deficit or Hold Shortage) */}
                    {kpis.secondaryAlertCard && (
                      <div
                        className={cn(
                          "p-4 rounded-xl border shadow-2xs space-y-1.5 transition-all",
                          kpis.state === "CASH_DEFICIT"
                            ? "border-rose-500/40 bg-gradient-to-br from-rose-500/[0.08] via-rose-500/[0.04] to-amber-500/[0.06] hover:border-rose-500/60"
                            : "border-amber-500/40 bg-amber-500/[0.06] hover:border-amber-500/60"
                        )}
                      >
                        <div
                          className={cn(
                            "flex items-center justify-between text-xs font-semibold",
                            kpis.state === "CASH_DEFICIT"
                              ? "text-rose-800 dark:text-rose-300"
                              : "text-amber-800 dark:text-amber-300"
                          )}
                        >
                          <span className="flex items-center gap-1.5">
                            <AlertTriangle
                              className={cn(
                                "size-3.5",
                                kpis.state === "CASH_DEFICIT"
                                  ? "text-rose-600 dark:text-rose-400"
                                  : "text-amber-600 dark:text-amber-400"
                              )}
                            />
                            <T source={kpis.secondaryAlertCard.titleKey} />
                          </span>
                          {kpis.secondaryAlertCard.badgeKey && (
                            <span
                              className={cn(
                                "px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase",
                                kpis.state === "CASH_DEFICIT"
                                  ? "bg-rose-500/20 text-rose-800 dark:text-rose-200 border border-rose-500/30"
                                  : "bg-amber-500/20 text-amber-800 dark:text-amber-200 border border-amber-500/30"
                              )}
                            >
                              <T source={kpis.secondaryAlertCard.badgeKey} />
                            </span>
                          )}
                        </div>
                        <div
                          className={cn(
                            "text-2xl sm:text-3xl font-black tracking-tight tabular-nums",
                            kpis.state === "CASH_DEFICIT"
                              ? "text-rose-700 dark:text-rose-400"
                              : "text-amber-700 dark:text-amber-400"
                          )}
                        >
                          {kpis.secondaryAlertCard.value}{" "}
                          <span className="text-xs font-bold opacity-75 uppercase">
                            <T source="USD" />
                          </span>
                        </div>
                        <p
                          className={cn(
                            "text-xs leading-relaxed",
                            kpis.state === "CASH_DEFICIT"
                              ? "text-rose-800/90 dark:text-rose-300/90 font-medium"
                              : "text-amber-800/90 dark:text-amber-300/90 font-medium"
                          )}
                          dir="auto"
                        >
                          {t(kpis.secondaryAlertCard.hintKey, kpis.secondaryAlertCard.hintValues)}
                        </p>
                      </div>
                    )}

                    {/* Holds Card (shown when active holds > 0) */}
                    {kpis.holdsCard && (
                      <div className="p-4 rounded-xl border border-amber-500/25 bg-amber-500/[0.04] shadow-2xs space-y-1.5 transition-all hover:border-amber-500/40">
                        <div className="flex items-center justify-between text-xs font-semibold text-amber-800 dark:text-amber-300">
                          <span className="flex items-center gap-1.5">
                            <Lock className="size-3.5" />
                            <T source={kpis.holdsCard.titleKey} />
                          </span>
                          <span className="size-2 rounded-full bg-amber-500" />
                        </div>
                        <div className="text-2xl sm:text-3xl font-black tracking-tight tabular-nums text-amber-900 dark:text-amber-300">
                          {kpis.holdsCard.value}{" "}
                          <span className="text-xs font-bold opacity-75 uppercase">
                            <T source="USD" />
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          <T source={kpis.holdsCard.hintKey} />
                        </p>
                      </div>
                    )}

                    {/* Total Balance Card (shown when positive with holds or safety paused) */}
                    {kpis.totalCard && (
                      <div className="p-4 rounded-xl border border-border/80 bg-card shadow-2xs space-y-1.5 transition-all hover:border-border">
                        <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
                          <span className="flex items-center gap-1.5">
                            <Wallet className="size-3.5 text-muted-foreground" />
                            <T source={kpis.totalCard.titleKey} />
                          </span>
                          <span className="size-2 rounded-full bg-blue-500" />
                        </div>
                        <div className="text-2xl sm:text-3xl font-black tracking-tight tabular-nums text-foreground">
                          {kpis.totalCard.value}{" "}
                          <span className="text-xs font-bold text-muted-foreground uppercase">
                            <T source="USD" />
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          <T source={kpis.totalCard.hintKey} />
                        </p>
                      </div>
                    )}

                    {/* Tour Profits Credited Card (shown when wallet is below zero and tour profits > 0) */}
                    {kpis.tourProfitsCard && (
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => {
                          setMainTab("activity");
                          setActivityFilter("profits");
                          setBusy(true);
                          setRows([]);
                          setNextCursor(null);
                          setTimeout(() => {
                            const el = document.getElementById("wallet-activity-desk");
                            if (el) {
                              el.scrollIntoView({ behavior: "smooth", block: "start" });
                            }
                          }, 60);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setMainTab("activity");
                            setActivityFilter("profits");
                            setBusy(true);
                            setRows([]);
                            setNextCursor(null);
                            setTimeout(() => {
                              const el = document.getElementById("wallet-activity-desk");
                              if (el) {
                                el.scrollIntoView({ behavior: "smooth", block: "start" });
                              }
                            }, 60);
                          }
                        }}
                        className="p-4 sm:p-4.5 rounded-xl border border-emerald-500/30 bg-gradient-to-br from-emerald-500/[0.08] via-emerald-500/[0.03] to-card/50 dark:from-emerald-500/[0.12] dark:via-emerald-500/[0.04] dark:to-card/50 shadow-2xs space-y-2 transition-all relative overflow-hidden cursor-pointer hover:border-emerald-500/60 hover:shadow-md hover:scale-[1.005] group"
                      >
                        <div className="flex items-center justify-between text-xs font-semibold">
                          <span className="flex items-center gap-2 text-emerald-950 dark:text-emerald-100 font-bold">
                            <div className="grid size-6 place-items-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 shrink-0 group-hover:scale-110 transition-transform">
                              <TrendingUp className="size-3.5" />
                            </div>
                            <T source={kpis.tourProfitsCard.titleKey} />
                          </span>
                          {kpis.tourProfitsCard.badgeKey && (
                            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
                              <span className="size-1.5 rounded-full bg-emerald-500" />
                              <T source={kpis.tourProfitsCard.badgeKey} />
                            </span>
                          )}
                        </div>

                        <div className="text-2xl sm:text-3xl font-black tracking-tight tabular-nums text-emerald-700 dark:text-emerald-300 font-mono">
                          {kpis.tourProfitsCard.value}{" "}
                          <span className="text-xs font-bold uppercase font-mono text-emerald-700/70 dark:text-emerald-300/70">
                            <T source="USD" />
                          </span>
                        </div>

                        <div className="space-y-1.5">
                          <p className="text-xs leading-relaxed text-emerald-900/90 dark:text-emerald-200/90 font-medium">
                            <T source={kpis.tourProfitsCard.hintKey} />
                          </p>
                        </div>

                        <div className="flex items-center justify-between pt-1 border-t border-emerald-500/20 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 group-hover:underline">
                          <span><T source="View profit settlements" /></span>
                          <ArrowDown className="size-3 transition-transform group-hover:translate-y-0.5" />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Sub-detail hint (e.g. Total Wallet Balance note when holds are 0) */}
                  {kpis.subDetail && (
                    <div className="flex items-center gap-2 text-xs text-muted-foreground px-1 pt-0.5">
                      <Wallet className="size-3.5 text-muted-foreground/70 shrink-0" />
                      <span>
                        {t(kpis.subDetail.textKey, kpis.subDetail.textValues)}
                      </span>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        </div>

          {/* 6. UNIFIED EXECUTIVE WALLET DESK CARD */}
          <div className="rounded-2xl border border-border/80 bg-card shadow-2xs">
            {/* Card Header: Sticky Tabs Navigation Bar */}
            <div className="sticky top-16 sm:top-[4.5rem] z-30 rounded-t-2xl border-b border-border/70 bg-card/95 backdrop-blur-md px-3 py-2 sm:px-4 sm:py-2.5 shadow-2xs transition-colors duration-200">
              {/* Tabs on the left, the month picker on the right, in one row */}
              <div className="flex items-center justify-between gap-3">
                <nav aria-label={t("Wallet views")} className="min-w-0 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  <div role="tablist" aria-label={t("Wallet views")} className="inline-flex p-1 bg-muted/60 dark:bg-muted/40 rounded-xl border border-border/60 shadow-2xs"
                    onKeyDown={event => {
                      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
                      const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button[role="tab"]'));
                      const current = tabs.indexOf(document.activeElement as HTMLButtonElement);
                      if (current < 0 || !tabs.length) return;
                      event.preventDefault();
                      const forward = (event.key === "ArrowRight") !== (document.documentElement.dir === "rtl");
                      const index = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (current + (forward ? 1 : -1) + tabs.length) % tabs.length;
                      tabs[index]?.focus(); tabs[index]?.click();
                    }}>
                    <AnimatedTabs
                      activeId={mainTab}
                      className="flex items-center gap-1 min-w-max"
                      gliderClassName="shadow-xs rounded-lg"
                    >
                      {/* Tab 1: Activity & Ledger */}
                      <button
                        type="button"
                        data-tab-id="activity"
                        role="tab" id="wallet-tab-activity" aria-controls="wallet-activity-desk" tabIndex={mainTab === "activity" ? 0 : -1}
                        onClick={() => { if (mainTab !== "activity") { setMainTab("activity"); setBusy(true); } }}
                        className={cn(
                          "flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
                          mainTab === "activity"
                            ? "text-primary-foreground font-bold"
                            : "text-muted-foreground hover:text-foreground hover:bg-muted/40"
                        )}
                      >
                        <ReceiptText className="size-3.5" />
                        <span><T source="Activity & Ledger" /></span>
                      </button>

                      {/* Tab 2: Bank Accounts */}
                      <button
                        type="button"
                        data-tab-id="destinations"
                        role="tab" id="wallet-tab-destinations" aria-controls="wallet-destinations-panel" tabIndex={mainTab === "destinations" ? 0 : -1}
                        onClick={() => { if (mainTab !== "destinations") { setMainTab("destinations"); setBusy(true); } }}
                        className={cn(
                          "flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
                          mainTab === "destinations"
                            ? "text-primary-foreground font-bold"
                            : "text-muted-foreground hover:text-foreground hover:bg-muted/40"
                        )}
                      >
                        <Landmark className="size-3.5" />
                        <span><T source="Bank Accounts" /></span>
                        {config.destinations.length > 0 && (
                          <span
                            className={cn(
                              "ms-0.5 rounded-full px-2 py-0.5 text-xs font-bold transition-colors",
                              mainTab === "destinations"
                                ? "bg-primary-foreground/20 text-primary-foreground"
                                : "bg-primary/10 text-primary"
                            )}
                          >
                            {config.destinations.length}
                          </span>
                        )}
                      </button>

                      {/* Tab 3: Partner Policies & Rules (Platform Admin Only) */}
                      {admin && (
                        <button
                          type="button"
                          data-tab-id="finance"
                          role="tab" id="wallet-tab-finance" aria-controls="wallet-finance-panel" tabIndex={mainTab === "finance" ? 0 : -1}
                          onClick={() => { if (mainTab !== "finance") { setMainTab("finance"); setBusy(true); } }}
                          className={cn(
                            "flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
                            mainTab === "finance"
                              ? "text-primary-foreground font-bold"
                              : "text-muted-foreground hover:text-foreground hover:bg-muted/40"
                          )}
                        >
                          <Settings2 className="size-3.5" />
                          <span><T source="Partner Policies & Rules" /></span>
                        </button>
                      )}
                    </AnimatedTabs>
                  </div>
                </nav>

                {/* Sticky Month Selector: Reveals when scrolled down so the active month is always visible */}
                {isScrolledPastTop && (
                  <div className="ms-auto flex items-center gap-2 shrink-0 animate-in fade-in duration-200">
                    <FinancePeriodSelect value={financialPeriod} onChange={setFinancialPeriod} />
                  </div>
                )}
              </div>
            </div>

            {/* ======================================================== */}
            {/* TAB VIEW 1: ACTIVITY & LEDGER (FULL-WIDTH FINANCIAL DESK) */}
            {/* ======================================================== */}
            {mainTab === "activity" && (
              <div id="wallet-activity-desk" role="tabpanel" aria-labelledby="wallet-tab-activity" tabIndex={0}>
                {/* Search and Category Filter Sub-Bar */}
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 p-3 sm:p-3.5 border-b border-border/70 bg-background/50">
                  {/* Left: Search Input */}
                  <div className="relative flex-1 min-w-[220px] max-w-md">
                    <Search className="absolute start-3 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
                    <SearchInput
                      value={activitySearch}
                      onValueChange={setActivitySearch}
                      placeholder={t("Search all movements by reference, tour, or note…")}
                      className="ps-8.5 pe-8 h-9 text-xs bg-background rounded-xl"
                    />
                    {activitySearch && (
                      <button
                        type="button"
                        onClick={() => setActivitySearch("")}
                        className="absolute end-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        <X className="size-3" />
                      </button>
                    )}
                  </div>

                  {/* Category Filter Pills (clean horizontal row, no awkward multiline wrapping) */}
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 shrink-0">
                    {[
                      { id: "all", label: "All Movements" },
                      { id: "profits", label: "Tour Profits" },
                      { id: "top-ups", label: "Deposits" },
                      { id: "payouts", label: "Withdrawals" },
                      { id: "deductions", label: "Deductions" },
                      { id: "reservations", label: "Reservations" },
                      { id: "recoveries", label: "Recovery Cases" },
                      { id: "activity", label: "Audit Events" },
                    ].map((f) => {
                      const active = activityFilter === f.id;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            if (active) return;
                            setActivityFilter(f.id);
                            setBusy(true);
                            setRows([]);
                            setNextCursor(null);
                          }}
                          className={cn(
                            "rounded-xl px-3 py-1.5 font-bold transition-all cursor-pointer text-xs shrink-0 whitespace-nowrap",
                            active
                              ? "fp-selected-control shadow-xs"
                              : "bg-muted/60 text-muted-foreground hover:text-foreground hover:bg-muted border border-border/60"
                          )}
                        >
                          {t(f.label)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Subheader status bar: matching records */}
                <div className="flex items-center justify-between px-3.5 py-2 border-b border-border/60 bg-muted/20 text-xs text-muted-foreground">
                  <p className="font-medium">
                    {activityFilter === "activity"
                      ? t("{count} system audit records", { count: recordTotal })
                      : activityFilter === "profits"
                      ? t("{count} tour profit settlements", { count: recordTotal })
                      : t("{count} matching movements", { count: recordTotal })}
                  </p>
                </div>

                {/* Transaction Rows Container */}
                <div>
                    {busy ? (
                      <div className="divide-y divide-border/60 p-1" aria-label={t("Loading activity…")} role="status">
                        {[0, 1, 2, 3].map((idx) => (
                          <div key={idx} className="flex items-center justify-between gap-4 p-4">
                            <div className="flex items-center gap-3.5 min-w-0 flex-1">
                              <Skeleton className="size-10 rounded-xl shrink-0" />
                              <div className="space-y-1.5 flex-1 min-w-0">
                                <Skeleton className="h-4 w-36 rounded-md" />
                                <Skeleton className="h-3 w-48 max-w-full rounded-md" />
                              </div>
                            </div>
                            <div className="flex flex-col items-end gap-1.5 shrink-0">
                              <Skeleton className="h-4 w-20 rounded-md" />
                              <Skeleton className="h-3 w-16 rounded-md" />
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : filteredRows.length === 0 ? (
                      <div className="p-12 text-center space-y-3">
                        <div className="grid size-12 place-items-center rounded-2xl bg-muted/60 text-muted-foreground mx-auto border border-border/60">
                          {activityQuery.trim() ? <Search className="size-5 text-muted-foreground" /> : <Clock3 className="size-5 text-muted-foreground" />}
                        </div>
                        <div className="space-y-1">
                          <p className="text-sm font-bold text-foreground">
                            {activityQuery.trim()
                              ? t("No records matching \"{query}\"", { query: activityQuery.trim() })
                              : t("No activity records found under this filter.")}
                          </p>
                          <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                            {activityQuery.trim()
                              ? t("Try adjusting your search query or clear the filter to view all movements.")
                              : t("No transactions or events have been logged for this filter yet.")}
                          </p>
                        </div>
                        {activityQuery.trim() && (
                          <div className="pt-1">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setActivityQuery("")}
                              className="h-8 text-xs font-semibold gap-1.5 shadow-2xs"
                            >
                              <RotateCcw className="size-3.5" />
                              <span><T source="Clear Search" /></span>
                            </Button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="divide-y divide-border/60">
                        {filteredRows.map((row) => {
                          const walletPostings = row.postings?.filter((p) => p.account === "WALLET") ?? [];
                          const walletMovement = walletPostings.reduce((n, p) => n + Number(p.signedAmount), 0);
                          const otherMovement = row.postings?.find((p) => Number(p.signedAmount) !== 0 && ["FINANCE_CLEARING", "BOOKING_FUNDING"].includes(p.account));

                          const isApproved = (row.section === "top-ups" && row.status === "APPROVED") || Boolean(row.creditedUsd);
                          const isPending =
                            row.status === "PENDING_REVIEW" ||
                            row.status === "PENDING" ||
                            row.status === "PROCESSING" ||
                            row.status === "AWAITING_PARTNER_CONFIRMATION" ||
                            (row.section === "payouts" && row.status === "APPROVED") ||
                            (row.section === "reservations" && row.status === "ACTIVE");
                          const isWithdrawn = row.status === "WITHDRAWN" || row.status === "CANCELLED";
                          const isRejected = row.status === "REJECTED" || row.status === "FAILED" || row.status === "REVOKED";

                          const isCredit = row.postings
                            ? walletPostings.length ? walletMovement > 0 : Number(otherMovement?.signedAmount ?? 0) > 0
                            : (row.section === "top-ups" || isApproved) && !isWithdrawn && !isRejected;
                          const isDebit = !isCredit && (row.postings
                            ? walletPostings.length ? walletMovement < 0 : Number(otherMovement?.signedAmount ?? 0) < 0
                            : row.section === "payouts" || row.section === "deductions" || activityFilter === "payouts" || activityFilter === "deductions");
                          const isReservation =
                            row.section === "reservations" || row.action?.includes("HOLD") || activityFilter === "reservations";
                          const isAudit =
                            row.section === "audit" ||
                            row.section === "activity" ||
                            row.sourceType === "WALLET_EVENT" ||
                            activityFilter === "activity" ||
                            Boolean(row.action?.includes("AUDIT") || row.action === "LEDGER_AUDIT") ||
                            row.action === "WALLET_ACCESS_CHANGED" ||
                            row.action === "NOTICE_QUEUED" ||
                            row.action === "MONTHLY_BILLING_CUTOVER" ||
                            Boolean(row.action?.includes("POLICY")) ||
                            Boolean(row.action?.includes("SAFETY_RESTRICTION")) ||
                            row.action === "CREDIT_VERIFIED" ||
                            row.action === "WALLET_PROOF_UPLOADED" ||
                            row.action === "WALLET_PROOF_VIEWED" ||
                            row.action === "DESTINATION_SUBMITTED" ||
                            row.action === "DESTINATION_VERIFIED" ||
                            row.action === "DESTINATION_REVOKED" ||
                            row.action === "DESTINATION_ARCHIVED" ||
                            row.action === "WALLET_METHOD_CHANGED";

                          const badge = getMovementBadge(row, t);
                          const title = getMovementTitle(row, t);

                          const isTopUpRow = row.section === "top-ups" || row.action?.includes("TOP_UP");
                          const topUpCreditedUsd =
                            (row.creditedUsd && Number(row.creditedUsd) > 0 ? row.creditedUsd : null) ??
                            ((row.review as Record<string, unknown> | undefined)?.["creditUsd"] &&
                            Number((row.review as Record<string, unknown>)["creditUsd"]) > 0
                              ? String((row.review as Record<string, unknown>)["creditUsd"])
                              : null) ??
                            ((row.details as Record<string, unknown> | undefined)?.["creditUsd"] &&
                            Number((row.details as Record<string, unknown>)["creditUsd"]) > 0
                              ? String((row.details as Record<string, unknown>)["creditUsd"])
                              : null) ??
                            ((row.review as Record<string, unknown> | undefined)?.["credit"] &&
                            Number((row.review as Record<string, unknown>)["credit"]) > 0
                              ? String((row.review as Record<string, unknown>)["credit"])
                              : null) ??
                            (walletMovement > 0 ? String(walletMovement) : null);

                          const rowCurrency =
                            row.currencyCode ||
                            (row.details as Record<string, unknown> | undefined)?.["currency"] as string ||
                            walletPostings[0]?.currencyCode ||
                            "USD";
                          const rowAmount =
                            row.amount ||
                            (row.details as Record<string, unknown> | undefined)?.["gross"] as string ||
                            (walletMovement !== 0 ? String(Math.abs(walletMovement)) : "0");

                          const isTopUpApproved = isApproved || row.status === "APPROVED" || row.action === "TOP_UP_APPROVED";

                          const displayAmount = isAudit
                            ? "$0.00"
                            : isTopUpRow
                            ? topUpCreditedUsd
                              ? `+ ${currency(topUpCreditedUsd, "USD")}`
                              : rowCurrency === "USD" || !rowCurrency
                              ? `${isTopUpApproved ? "+ " : ""}${currency(rowAmount, "USD")}`
                              : `+ ${currency(rowAmount, rowCurrency)} (${rowCurrency})`
                            : row.creditedUsd
                            ? `+ ${currency(row.creditedUsd, "USD")}`
                            : row.section === "deductions"
                            ? `${row.status === "REJECTED" ? "" : "- "}${currency(row.amount, row.currencyCode ?? "USD")}`
                            : row.amount
                            ? `${isApproved ? "+ " : !isWithdrawn && !isRejected && isDebit ? "- " : ""}${currency(
                                row.amount,
                                row.currencyCode ?? "USD"
                              )}`
                            : row.sourceAmount
                            ? `${row.status === "PAID" || isDebit ? "- " : ""}${currency(row.sourceAmount, row.sourceCurrency ?? "USD")}`
                            : row.outstandingUsd
                            ? currency(row.outstandingUsd, "USD")
                            : row.postings
                            ? walletPostings.length
                              ? `${walletMovement > 0 ? "+ " : walletMovement < 0 ? "- " : ""}${currency(String(Math.abs(walletMovement)), "USD")}`
                              : otherMovement
                              ? `${Number(otherMovement.signedAmount) > 0 ? "+ " : "- "}${currency(String(Math.abs(Number(otherMovement.signedAmount))), otherMovement.currencyCode)}`
                              : "—"
                            : "";

                          const detailsBody = (row.details as Record<string, unknown> | undefined)?.["body"];
                          const cleanNote = humanizeNoteText(
                            (typeof detailsBody === "string" && detailsBody ? detailsBody : undefined) ||
                            row.reason ||
                            row.notes ||
                            row.note ||
                            row.paymentReference,
                            t
                          );

                          const specificBank =
                            row.destinationRevision?.maskedLabel ||
                            (row.methodRevision?.name && !row.methodRevision.name.toLowerCase().includes("wire transfer (swift")
                              ? row.methodRevision.name
                              : undefined);

                          const wireFee = row.attempt?.feeDeducted ?? (row.details as Record<string, unknown> | undefined)?.["feeDeducted"] as string | undefined;
                          const detailsFee = (row.details as Record<string, unknown> | undefined)?.["fee"] as string | undefined;
                          const feeText =
                            wireFee && wireFee !== "0" && wireFee !== "0.00"
                              ? `${t("Wire Fee")}: ${currency(wireFee, row.attempt?.paidCurrency ?? row.payoutCurrency ?? "USD")}${row.attempt?.paidAmount ? ` (${t("Net")}: ${currency(row.attempt.paidAmount, row.attempt?.paidCurrency ?? row.payoutCurrency ?? "USD")})` : ""}`
                              : row.feeAmount && row.feeAmount !== "0" && row.feeAmount !== "0.00"
                              ? `${t("Fee")}: ${currency(row.feeAmount, row.sourceCurrency ?? "USD")}`
                              : detailsFee && detailsFee !== "0" && detailsFee !== "0.00"
                              ? `${t("Fee")}: ${currency(detailsFee, row.currencyCode ?? "USD")}`
                              : undefined;

                          return (
                            <article
                              key={row.id}
                              role="button"
                              tabIndex={0}
                              onClick={() => setDetail(row)}
                              onKeyDown={(e) => {
                                if (e.target !== e.currentTarget) return;
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  setDetail(row);
                                }
                              }}
                              className={cn(
                                "group flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 p-3.5 sm:p-4 transition-all cursor-pointer border-b border-border/40 last:border-0",
                                isPending
                                  ? "bg-amber-500/[0.03] dark:bg-amber-500/[0.04] hover:bg-amber-500/[0.08]"
                                  : "hover:bg-muted/40"
                              )}
                            >
                              {/* Left Column: Title + Meta */}
                              <div className="space-y-1 min-w-0 flex-1">
                                {/* Line 1: Category Badge + Title + Reference */}
                                <div className="flex items-center gap-2 flex-wrap min-w-0">
                                    {badge && (
                                      <span
                                        className={cn(
                                          "text-[10px] font-bold px-2 py-0.5 rounded-md uppercase tracking-wider border shrink-0",
                                          badge.badgeClass
                                        )}
                                      >
                                        {badge.label}
                                      </span>
                                    )}

                                    <h4 className="font-semibold text-xs sm:text-sm text-foreground truncate group-hover:text-primary transition-colors">
                                      {title}
                                    </h4>

                                    {row.reference && (
                                      <span className="max-w-full break-all font-mono text-[11px] font-medium text-muted-foreground bg-muted/60 px-1.5 py-0.5 rounded border border-border/50">
                                        <T source="Ref:" /> {row.reference}
                                      </span>
                                    )}

                                    {row.currencyCode && row.currencyCode !== "USD" && (
                                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-muted text-muted-foreground border border-border/70 uppercase font-mono shrink-0">
                                        {row.currencyCode}
                                      </span>
                                    )}
                                  </div>

                                  {/* Line 2: Date + Bank (if specific) + Booking + Clean Memo */}
                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                                    <span className="font-medium text-muted-foreground/90">{date(row.createdAt)}</span>

                                    {specificBank && (
                                      <>
                                        <span>·</span>
                                        <span className="font-medium text-foreground/85">{specificBank}</span>
                                      </>
                                    )}

                                    {row.paymentDate && (
                                      <>
                                        <span>·</span>
                                        <span className="text-foreground/80">
                                          <T source="Paid:" /> {date(row.paymentDate)}
                                        </span>
                                      </>
                                    )}

                                    {((row.sourceType === "BOOKING" && row.sourceId) || row.bookingId || row.bookingOfficialReference) && (
                                      <>
                                        <span>·</span>
                                        <Link
                                          href={`${admin ? "/bookings" : "/partner/bookings"}?bookingId=${row.bookingId || row.sourceId || ""}`}
                                          onClick={(e) => e.stopPropagation()}
                                          className="inline-flex items-center gap-1 font-semibold text-[#8a6d1f] dark:text-[#d4af37] hover:underline"
                                        >
                                          <span>
                                            {row.tourTitle
                                              ? <T source={"{value0} ({value1})"} values={{ value0: (row.tourTitle || ""), value1: (row.bookingOfficialReference || t("Booking")) }} />
                                              : row.bookingOfficialReference
                                              ? t("Booking {reference}", { reference: row.bookingOfficialReference })
                                              : t("View Booking")}
                                          </span>
                                          <ArrowUpRight className="size-3" />
                                        </Link>
                                      </>
                                    )}

                                    {row.guestCollectionAmount && row.wholesaleAmount && row.reason && /completed tour earnings|tour earnings|completed tour profit|tour completed/i.test(row.reason) ? (
                                      <>
                                        <span>·</span>
                                        <span className="text-emerald-700/95 dark:text-emerald-400 font-medium inline-flex items-center gap-1">
                                          <TrendingUp className="size-3 shrink-0" />
                                          <span>
                                            {currency(row.guestCollectionAmount, row.guestCollectionCurrency || row.currencyCode || "USD")} <T source="collected" /> − {currency(row.wholesaleAmount, row.wholesaleCurrency || row.currencyCode || "USD")} <T source="wholesale" />
                                          </span>
                                        </span>
                                      </>
                                    ) : cleanNote && cleanNote.toLowerCase() !== title.toLowerCase() ? (
                                      <>
                                        <span>·</span>
                                        <span className="text-muted-foreground/80 leading-relaxed font-normal">
                                          {cleanNote}
                                        </span>
                                      </>
                                    ) : null}
                                </div>
                              </div>

                              {/* Middle Column: Financial Impact (Fixed Width, Consistently Right-Aligned) */}
                              <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-center gap-0.5 shrink-0 sm:w-36 text-end pe-4">
                                <span
                                  className={cn(
                                    "text-sm sm:text-base font-extrabold tabular-nums tracking-tight font-mono",
                                    isAudit && "text-muted-foreground font-semibold text-sm",
                                    !isAudit && (isApproved || isCredit) && "text-emerald-700 dark:text-emerald-400 font-extrabold",
                                    !isAudit && isPending && "text-amber-600 dark:text-amber-400 font-bold",
                                    !isAudit && isWithdrawn && "text-muted-foreground line-through opacity-75 font-normal",
                                    !isAudit && isRejected && "text-rose-600/80 line-through opacity-75 font-normal",
                                    !isAudit && !isApproved && !isCredit && !isPending && !isWithdrawn && !isRejected && isDebit && "text-rose-600 dark:text-rose-400 font-bold",
                                    !isAudit && !isApproved && !isCredit && !isPending && !isWithdrawn && !isRejected && isReservation && "text-amber-700 dark:text-amber-400 font-bold"
                                  )}
                                >
                                  {displayAmount}
                                </span>
                                {isAudit ? (
                                  <span className="text-[10px] text-muted-foreground/80 font-medium">
                                    <T source="Audit Record" />
                                  </span>
                                ) : feeText ? (
                                  <span className="text-[10px] text-muted-foreground font-medium truncate max-w-[130px]">
                                    {feeText}
                                  </span>
                                ) : null}
                              </div>

                              {/* Right Column: Status / Action Zone (Fixed Width, Standardized Alignment) */}
                              <div className="flex items-center justify-end gap-2 shrink-0 sm:w-48 pt-2 sm:pt-0 border-t sm:border-0 border-border/60">
                                {/* Contextual Action Buttons */}
                                {(row.section === "top-ups" || activityFilter === "top-ups") && row.status === "PENDING_REVIEW" ? (
                                  admin ? (
                                    <Button
                                      permissions={walletActionCapabilities("top-up-decision")}
                                      size="sm"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        open("top-up-decision", row);
                                      }}
                                      className="fp-primary-action h-8 rounded-xl text-xs font-bold px-3.5 hover:bg-[#0b1329]/90 dark:hover:bg-[#d4af37]/90 shadow-2xs gap-1.5 shrink-0"
                                    >
                                      <Check className="size-3.5" />
                                      <T source="Review Payment" />
                                    </Button>
                                  ) : (
                                    <Button
                                      permissions={walletActionCapabilities("top-up-withdraw")}
                                      variant="outline"
                                      size="sm"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        open("top-up-withdraw", row);
                                      }}
                                      className="h-8 rounded-xl text-xs font-semibold px-3 text-muted-foreground hover:text-rose-600 hover:border-rose-500/40 hover:bg-rose-500/10 border-border/80 shadow-2xs gap-1.5 shrink-0"
                                    >
                                      <RotateCcw className="size-3.5" />
                                      <T source="Withdraw Request" />
                                    </Button>
                                  )
                                ) : (row.section === "payouts" || activityFilter === "payouts") &&
                                  !["PAID", "REJECTED", "CANCELLED", "FAILED"].includes(row.status ?? "") &&
                                  (admin ||
                                    ["PENDING_REVIEW", "AWAITING_PARTNER_CONFIRMATION"].includes(
                                      row.status ?? ""
                                    )) ? (
                                  <Button
                                    permissions={walletActionCapabilities(
                                      admin
                                        ? "payout-transition"
                                        : row.status === "AWAITING_PARTNER_CONFIRMATION"
                                        ? "payout-consent"
                                        : "payout-cancel"
                                    )}
                                    size="sm"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      open(
                                        admin
                                          ? "payout-transition"
                                          : row.status === "AWAITING_PARTNER_CONFIRMATION"
                                          ? "payout-consent"
                                          : "payout-cancel",
                                        row
                                      );
                                    }}
                                    className="h-8 rounded-xl text-xs font-bold shrink-0"
                                  >
                                    {admin
                                      ? (row.status === "PENDING_REVIEW" ? t("Review Request") : t("Complete Payout"))
                                      : row.status === "AWAITING_PARTNER_CONFIRMATION"
                                      ? t("Review Terms")
                                      : t("Cancel")}
                                  </Button>
                                ) : (row.section === "deductions" || activityFilter === "deductions") &&
                                  row.status === "AWAITING_PARTNER_CONFIRMATION" ? (
                                  admin ? (
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setDetail(row);
                                      }}
                                      className="h-8 rounded-xl text-xs font-semibold px-3 text-amber-600 dark:text-amber-400 border-amber-500/40 hover:bg-amber-500/10 shadow-2xs gap-1.5 shrink-0"
                                    >
                                      <Clock className="size-3.5" />
                                      <T source="Awaiting Partner" />
                                    </Button>
                                  ) : (
                                    <Button
                                      size="sm"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setDetail(row);
                                      }}
                                      className="fp-primary-action h-8 rounded-xl text-xs font-bold px-3.5 shadow-2xs gap-1.5 shrink-0"
                                    >
                                      <Check className="size-3.5" />
                                      <T source="Review & Confirm" />
                                    </Button>
                                  )
                                ) : (
                                  (() => {
                                    const isReversal = Boolean((row.reason && /reversal|bank return/i.test(row.reason)) || (row.action && /reversal/i.test(row.action)));
                                    const isMonthlyCredit = isFinancePaymentCredit(row.action);
                                    const isMonthlyTransfer = Boolean(row.action === "MONTHLY_FINANCE_TRANSFER" || (row.reason && /finance for .* transferred to wallet/i.test(row.reason)));
                                    const effectiveStatus = isAudit ? "LOGGED" : isReversal ? "REVERSED" : isMonthlyCredit ? "SETTLED" : isMonthlyTransfer ? "TRANSFERRED" : (row.status ?? "PAID");
                                    return <WalletStatus value={effectiveStatus} />;
                                  })()
                                )}

                                {/* Quiet Row Details Chevron Indicator */}
                                <ChevronRight className="size-4 text-muted-foreground/30 group-hover:text-foreground group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5 transition-all shrink-0 ms-1" />
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    )}

                    {/* Modern Ledger Cursor Pagination */}
                    {recordTotal > 0 && (
                      <div className="border-t border-border/70 p-3 bg-muted/10">
                        <Pagination
                          navigation={activityPagination}
                          nextCursor={nextCursor}
                          count={filteredRows.length}
                          total={recordTotal}
                          busy={busy}
                          pageSizes={[10, 15, 25, 50]}
                          embedded
                        />
                      </div>
                    )}
                  </div>
              </div>
            )}

            {/* ======================================================== */}
            {/* TAB VIEW 2: BANK ACCOUNTS & PAYOUTS                     */}
            {/* ======================================================== */}
            {mainTab === "destinations" && (
              <div id="wallet-destinations-panel" role="tabpanel" aria-labelledby="wallet-tab-destinations" tabIndex={0} className="p-4 sm:p-5 space-y-6">
                {/* 1. Partner / Personal Payout Accounts Header */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-foreground">
                      {admin ? <T source="Partner Payout Accounts" /> : <T source="Your Payout Bank Accounts" />}
                    </h3>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      <T source="Verified bank accounts where wallet withdrawals and payouts are sent." />
                    </p>
                  </div>

                  <Button
                    permissions={walletActionCapabilities("destination")}
                    onClick={() => open("destination")}
                    className="fp-primary-action h-8.5 px-3.5 text-xs font-bold gap-1.5"
                  >
                    <Plus className="size-3.5" />
                    <span><T source="Add Bank Account" /></span>
                  </Button>
                </div>

                {/* 2. Destination Cards / Empty State */}
                {config.destinations.length > 0 ? (
                  <div className="grid gap-4 sm:grid-cols-2">
                    {config.destinations.map((d) => {
                      const r = d.revisions[0];
                      return (
                        <article
                          key={d.id}
                          className="flex flex-col justify-between rounded-2xl border border-border/80 bg-card p-5 shadow-2xs space-y-4"
                        >
                          <div>
                            <div className="flex items-start justify-between gap-3">
                              <h4 className="flex items-center gap-2 text-sm font-bold text-foreground">
                                <Landmark className="size-4 text-muted-foreground" />
                                {d.label}
                              </h4>
                              <WalletStatus
                                value={d.safetyRevoked ? "REVOKED" : r?.detailsReadable === false ? "PENDING" : r?.status ?? "PENDING"}
                              />
                            </div>
                            <p className="mt-2 text-xs font-mono font-bold text-foreground">
                              {r?.maskedLabel}
                            </p>
                            <p className="mt-1 text-xs text-muted-foreground">
                              {t("Currencies: {currencies}", {
                                currencies: r?.currencies.join(" / ") ?? "USD",
                              })}
                            </p>
                            {r?.detailsReadable === false && (
                              <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
                                <T source="Bank details need investigation or replacement. This destination cannot receive new withdrawals until readable details are verified." />
                              </p>
                            )}
                          </div>

                          <div className="flex flex-wrap gap-2 pt-3 border-t border-border/60">
                            <Button
                              permissions={walletActionCapabilities("destination-reveal")}
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                open("destination-reveal", { id: d.id, revisionId: r?.id ?? "" })
                              }
                              className="h-7.5 text-xs font-semibold"
                            >
                              <T source="View details" />
                            </Button>
                            {d.isActive && !d.safetyRevoked && (
                              <>
                                <Button
                                  permissions={walletActionCapabilities("destination")}
                                  variant="outline"
                                  size="sm"
                                  onClick={() =>
                                    open("destination", { id: d.id, version: d.version, label: d.label })
                                  }
                                  className="h-7.5 text-xs font-semibold"
                                >
                                  <T source="Edit" />
                                </Button>
                                <Button
                                  permissions={walletActionCapabilities("destination-archive")}
                                  variant="outline"
                                  size="sm"
                                  onClick={() =>
                                    open("destination-archive", { id: d.id, version: d.version })
                                  }
                                  className="h-7.5 text-xs font-semibold text-destructive hover:bg-destructive/10"
                                >
                                  <T source="Archive" />
                                </Button>
                              </>
                            )}
                            {admin && r && !d.safetyRevoked && (
                              <Button
                                permissions={walletActionCapabilities("destination-review")}
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                  open("destination-review", { id: d.id, revisionId: r.id })
                                }
                                className="h-7.5 text-xs font-semibold"
                              >
                                <T source="Verify or Revoke" />
                              </Button>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-2xl border border-dashed border-border/80 bg-muted/15 p-8 sm:p-10 text-center space-y-3">
                    <div className="grid size-12 place-items-center rounded-2xl bg-muted/70 text-muted-foreground mx-auto border border-border/60">
                      <Landmark className="size-6 text-muted-foreground" />
                    </div>
                    <div className="space-y-1">
                      <h4 className="text-sm font-bold text-foreground">
                        <T source="No Payout Accounts Added" />
                      </h4>
                      <p className="text-xs text-muted-foreground max-w-sm mx-auto leading-relaxed">
                        <T source="Add your verified bank account to receive withdrawals and payouts from your wallet." />
                      </p>
                    </div>
                  </div>
                )}

                {/* 3. Platform Receiving Bank Accounts for Top-Ups */}
                <div className="space-y-4 pt-6 border-t border-border/70">
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-foreground">
                      <T source="Platform Deposit Bank Accounts" />
                    </h3>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      <T source="Transfer funds to these official bank accounts to top up your wallet balance." />
                    </p>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    {config.methods
                      .filter((m) => m.status === "PUBLISHED" && m.revisions[0])
                      .map((m) => {
                        const entries = Object.entries(m.revisions[0]?.details ?? {});
                        const isMemoOrInstruction = (k: string) => {
                          const norm = k.toLowerCase().replace(/[^a-z0-9]/g, "");
                          return norm.includes("memo") || norm.includes("instruction") || norm.includes("notes");
                        };
                        const standardFields = entries.filter(([k]) => !isMemoOrInstruction(k));
                        const specialFields = entries.filter(([k]) => isMemoOrInstruction(k));

                        return (
                          <article
                            key={m.id}
                            className="rounded-2xl border border-border/80 bg-card p-5 shadow-2xs space-y-3.5"
                          >
                            <div className="flex items-center justify-between">
                              <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                                <Landmark className="size-4 text-primary" />
                                {m.name}
                              </h4>
                              <Badge variant="outline" className="text-[10px] font-bold border-primary/20 bg-primary/5 text-primary">
                                {m.revisions[0]?.currencies.join(", ") ?? t("USD")}
                              </Badge>
                            </div>

                            {/* Standard Bank Coordinates */}
                            <div className="space-y-2 pt-2 border-t border-border/60 text-xs">
                              {standardFields.map(([key, value]) => (
                                <div key={key} className="flex items-start justify-between gap-2">
                                  <span className="text-muted-foreground font-medium">{formatBankFieldLabel(key, t)}</span>
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="font-mono text-xs font-bold text-foreground break-all" dir="auto">
                                      {value}
                                    </span>
                                    <AppTooltip content={t("Copy value")}>
                                      <button
                                        type="button"
                                        onClick={() => handleCopyField(value, m.id + key)}
                                        className="p-1 text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
                                        aria-label={t("Copy value")}
                                      >
                                        {copiedField === m.id + key ? (
                                          <Check className="size-3 text-emerald-600" />
                                        ) : (
                                          <Copy className="size-3" />
                                        )}
                                      </button>
                                    </AppTooltip>
                                  </div>
                                </div>
                              ))}
                            </div>

                            {/* Highlighted Memo & Wire Instructions Callout Box */}
                            {specialFields.map(([key, value]) => (
                              <div
                                key={key}
                                className="rounded-xl border border-amber-500/35 bg-amber-500/10 dark:bg-amber-500/15 p-3 space-y-1.5 text-xs"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-bold text-[10px] uppercase tracking-wider text-amber-800 dark:text-amber-300 flex items-center gap-1">
                                    <FileText className="size-3" />
                                    {formatBankFieldLabel(key, t)}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleCopyField(value, m.id + key)}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/20 hover:bg-amber-500/30 text-amber-900 dark:text-amber-200 text-[11px] font-bold cursor-pointer transition-colors"
                                  >
                                    {copiedField === m.id + key ? (
                                      <>
                                        <Check className="size-3 text-emerald-600 dark:text-emerald-400" />
                                        <span><T source="Copied" /></span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="size-3" />
                                        <span><T source="Copy Memo" /></span>
                                      </>
                                    )}
                                  </button>
                                </div>
                                <p className="font-mono text-xs font-bold text-foreground break-words leading-relaxed">
                                  {value}
                                </p>
                              </div>
                            ))}
                          </article>
                        );
                      })}
                    {!config.methods.some((m) => m.status === "PUBLISHED" && m.revisions[0]) && (
                      <p className="text-xs text-muted-foreground col-span-2 p-4 text-center">
                        <T source="No receiving method is published yet. Please contact admin before transferring funds." />
                      </p>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* ======================================================== */}
            {/* TAB VIEW 3: PARTNER POLICIES & CONTROLS (ADMIN ONLY)     */}
            {/* ======================================================== */}
            {admin && mainTab === "finance" && (
              <div id="wallet-finance-panel" role="tabpanel" aria-labelledby="wallet-tab-finance" tabIndex={0} className="p-4 sm:p-5 space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-muted/30 border border-border/70">
                  <div>
                    <h3 className="text-sm font-bold text-foreground">
                      <T source="Partner Operational Policies" />
                    </h3>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      <T source="Manage booking wallet requirements, spending freezes, and view accounting ledgers." />
                    </p>
                  </div>
                  <Link
                    href={`/finance?partnerId=${partnerId}`}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-[#8a6d1f] dark:text-[#d4af37] hover:underline"
                  >
                    <span><T source="Open Full Finance Ledger →" /></span>
                  </Link>
                </div>

                {/* Platform Admin Partner Policies & Controls */}
                <div className="space-y-4">
                    <div className="grid gap-4 lg:grid-cols-2">
                      {/* Booking Policy Override */}
                      <section className="rounded-2xl border border-border/80 bg-card p-5 space-y-3 shadow-2xs">
                        <div className="flex items-center justify-between">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">
                            <T source="Booking Payment Rule" />
                          </h3>
                          <Badge
                            variant="outline"
                            className={cn(
                              "text-xs font-bold uppercase",
                              summary.policy?.override === "REQUIRED"
                                ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                                : summary.policy?.override === "OPTIONAL"
                                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                : "border-border bg-muted/60 text-muted-foreground"
                            )}
                          >
                            {summary.policy?.override === "INHERIT"
                              ? t("Monthly Billing (Global Terms)")
                              : summary.policy?.override === "REQUIRED"
                              ? t("Legacy Prepaid Policy (Partner Override)")
                              : t("Monthly Billing (Partner Override)")}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground leading-relaxed">
                          <T source="Configures billing terms for this partner. By platform standard (Decision B14), bookings confirm on agreed Monthly Statement terms without requiring upfront wallet deposits." />
                        </p>
                        <div className="rounded-xl bg-muted/40 p-3 text-xs space-y-1">
                          <div className="flex justify-between">
                            <span className="text-muted-foreground font-semibold"><T source="Effective Booking Rule:" /></span>
                            <span className="font-bold text-foreground">
                              {summary.policy?.mode === "REQUIRED" ? t("Legacy Prepaid Override") : t("Monthly Statement Terms")}
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-muted-foreground font-semibold"><T source="Partner Specific Override:" /></span>
                            <span className="font-bold text-foreground">
                              {summary.policy?.override === "INHERIT"
                                ? t("Inherit Global")
                                : summary.policy?.override ?? t("None")}
                            </span>
                          </div>
                        </div>
                        <div className="pt-1">
                          <Button
                            permissions={walletActionCapabilities("policy")}
                            variant="outline"
                            size="sm"
                            onClick={() => open("policy")}
                            className="h-8 text-xs font-semibold gap-1.5"
                          >
                            <Settings2 className="size-3.5 text-amber-600 dark:text-amber-300" />
                            <T source="Change Partner Policy Override" />
                          </Button>
                        </div>
                      </section>

                      {/* Wallet Safety & Freeze */}
                      <section className="rounded-2xl border border-border/80 bg-card p-5 space-y-3 shadow-2xs">
                        <div className="flex items-center justify-between">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">
                            <T source="Wallet Spending Access" />
                          </h3>
                          <Badge
                            variant="outline"
                            className={cn(
                              "text-xs font-bold uppercase",
                              summary.outgoingRestricted
                                ? "border-destructive/30 bg-destructive/10 text-destructive"
                                : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                            )}
                          >
                            {summary.outgoingRestricted ? t("Spending Restricted") : t("Spending Active")}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground leading-relaxed">
                          <T source="Freeze outgoing wallet spending and withdrawals for safety investigations, or restore active operational status." />
                        </p>
                        <div className="rounded-xl bg-muted/40 p-3 text-xs space-y-1">
                          <div className="flex justify-between">
                            <span className="text-muted-foreground font-semibold"><T source="Outgoing Withdrawals:" /></span>
                            <span className="font-bold text-foreground">
                              {summary.outgoingRestricted ? t("Blocked") : t("Allowed")}
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-muted-foreground font-semibold"><T source="Tour Booking Checkout:" /></span>
                            <span className="font-bold text-foreground">
                              {summary.outgoingRestricted ? t("Restricted") : t("Allowed")}
                            </span>
                          </div>
                        </div>
                        <div className="pt-1">
                          <Button
                            permissions={walletActionCapabilities("suspend")}
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              open("suspend", {
                                id: partnerId,
                                version: summary.version ?? 0,
                                status: summary.status ?? "ACTIVE",
                              })
                            }
                            className="h-8 text-xs font-semibold gap-1.5"
                          >
                            <ShieldAlert className="size-3.5 text-rose-600 dark:text-rose-300" />
                            <T source="Manage Safety & Access" />
                          </Button>
                        </div>
                      </section>
                    </div>

                    {/* Audited Adjustments & Offsets Card */}
                    <section className="rounded-2xl border border-border/80 bg-card p-5 space-y-3 shadow-2xs">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">
                          <T source="Finance verification and offsets" />
                        </h3>
                        <Badge variant="outline" className="text-xs font-bold">
                          <T source="Strict Audit Trail" />
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        <T source="These audited controls require identified Finance entries and supporting evidence. They do not erase financial history." />
                      </p>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <Button
                          permissions={walletActionCapabilities("credit-verification")}
                          variant="outline"
                          size="sm"
                          onClick={() => open("credit-verification")}
                          className="h-8 text-xs font-semibold"
                        >
                          <T source="Verify legacy Finance credit" />
                        </Button>
                        <Button
                          permissions={walletActionCapabilities("offset")}
                          variant="outline"
                          size="sm"
                          onClick={() => open("offset")}
                          className="h-8 text-xs font-semibold"
                        >
                          <T source="Allocate credit to a debt" />
                        </Button>
                        <Button
                          permissions={walletActionCapabilities("credit-recovery")}
                          variant="outline"
                          size="sm"
                          onClick={() => open("credit-recovery")}
                          className="h-8 text-xs font-semibold"
                        >
                          <T source="Correct consumed Finance credit" />
                        </Button>
                      </div>
                    </section>
                  </div>
                </div>
            )}
          </div>
        </div>
      )}

      {/* 7. PLATFORM GLOBAL SETTINGS (Platform Admins Only) */}
      {admin && adminScope === "global" && (
        scopeLoading || (busy && config.methods.length === 0) ? (
          <div className="space-y-6 animate-in fade-in duration-300" role="status" aria-label={t("Loading global settings…")}>
            {/* KPI Ribbon Skeleton */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              {[0, 1, 2].map((i) => (
                <div key={i} className="rounded-2xl border border-border/80 bg-card p-4 sm:p-5 shadow-2xs space-y-3">
                  <div className="flex items-center justify-between">
                    <Skeleton className="size-9 rounded-xl" />
                    <Skeleton className="h-5 w-20 rounded-full" />
                  </div>
                  <div className="space-y-1.5">
                    <Skeleton className="h-3 w-28 rounded-md" />
                    <Skeleton className="h-6 w-16 rounded-md" />
                    <Skeleton className="h-2.5 w-44 rounded-md" />
                  </div>
                </div>
              ))}
            </div>

            {/* Filter Pill Skeleton */}
            <div className="flex items-center gap-2 border-b border-border/60 pb-3">
              <Skeleton className="h-9 w-64 rounded-xl" />
            </div>

            {/* Content Cards Skeleton */}
            <div className="grid gap-4 md:grid-cols-2">
              {[0, 1].map((i) => (
                <div key={i} className="rounded-2xl border border-border/80 bg-card p-5 space-y-4 shadow-2xs">
                  <div className="flex justify-between items-start">
                    <div className="flex gap-3 items-center">
                      <Skeleton className="size-10 rounded-xl" />
                      <div className="space-y-1">
                        <Skeleton className="h-4 w-36 rounded-md" />
                        <Skeleton className="h-3 w-24 rounded-md" />
                      </div>
                    </div>
                    <Skeleton className="h-5 w-16 rounded-full" />
                  </div>
                  <Skeleton className="h-24 w-full rounded-xl" />
                  <Skeleton className="h-8 w-28 rounded-xl ms-auto" />
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-6 motion-safe:animate-in motion-safe:fade-in-50 motion-safe:duration-300">
            {/* A. Executive KPI Summary Bar */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              {/* Metric 1: Receiving Accounts */}
              <div className="rounded-2xl border border-border/80 bg-card p-4 sm:p-5 shadow-2xs flex flex-col justify-between space-y-3">
                <div className="flex items-center justify-between">
                  <div className="grid size-9 place-items-center rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400">
                    <Landmark className="size-4.5" />
                  </div>
                  <Badge variant="outline" className="text-xs font-semibold border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                    {config.methods.filter((m) => m.status === "PUBLISHED").length} <T source="Published" />
                  </Badge>
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground"><T source="Bank Accounts for Deposits" /></p>
                  <p className="text-xl font-bold text-foreground mt-0.5 tabular-nums">
                    {config.methods.length} <span className="text-xs font-normal text-muted-foreground"><T source="Configured" /></span>
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-1 line-clamp-1">
                    <T source="Bank details shown to partners for offline wire deposits" />
                  </p>
                </div>
              </div>

              {/* Metric 2: Payout Corridors */}
              <div className="rounded-2xl border border-border/80 bg-card p-4 sm:p-5 shadow-2xs flex flex-col justify-between space-y-3">
                <div className="flex items-center justify-between">
                  <div className="grid size-9 place-items-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                    <ArrowUpRight className="size-4.5" />
                  </div>
                  <Badge variant="outline" className="text-xs font-semibold border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                    {config.routes.filter((r) => r.isActive).length} <T source="Active" />
                  </Badge>
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground"><T source="Bank Payout Methods" /></p>
                  <p className="text-xl font-bold text-foreground mt-0.5 tabular-nums">
                    {config.routes.length} <span className="text-xs font-normal text-muted-foreground"><T source="Corridors" /></span>
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-1 line-clamp-1">
                    <T source="Fee rules and destination channels for partner bank withdrawals" />
                  </p>
                </div>
              </div>

              {/* Metric 3: Default Booking Policy */}
              <div className="rounded-2xl border border-border/80 bg-card p-4 sm:p-5 shadow-2xs flex flex-col justify-between space-y-3">
                <div className="flex items-center justify-between">
                  <div className="grid size-9 place-items-center rounded-xl bg-primary/10 text-primary">
                    <ShieldCheck className="size-4.5" />
                  </div>
                  <Badge
                    variant="outline"
                    className={cn(
                      "text-xs font-bold",
                      (config.policy?.mode ?? summary?.policy?.mode) === "REQUIRED"
                        ? "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                        : "border-border bg-background text-foreground"
                    )}
                  >
                    {(config.policy?.mode ?? summary?.policy?.mode) === "REQUIRED" ? t("Legacy Prepaid Rule") : t("Monthly Statement Terms")}
                  </Badge>
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground"><T source="Global Payment Policy" /></p>
                  <p className="text-sm font-bold text-foreground mt-0.5">
                    {(config.policy?.mode ?? summary?.policy?.mode) === "REQUIRED"
                      ? t("Legacy prepaid wallet policy (Archived)")
                      : t("Monthly statement commercial terms")}
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-1 line-clamp-1">
                    <T source="Bookings settle via monthly billing statements without pre-funding requirements" />
                  </p>
                </div>
              </div>
            </div>

            {/* B. Clean Segmented Navigation Filter */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-3">
              <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-muted/60 border border-border/70" role="tablist">
                <button
                  type="button"
                  onClick={() => setGlobalTab("all")}
                  className={cn(
                    "shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-bold transition-all cursor-pointer",
                    globalTab === "all" ? "bg-background text-foreground font-bold shadow-2xs" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <T source="All Global Settings" />
                </button>
                <button
                  type="button"
                  onClick={() => setGlobalTab("methods")}
                  className={cn(
                    "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer",
                    globalTab === "methods" ? "bg-background text-foreground font-bold shadow-2xs" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <Landmark className="size-3.5" />
                  <span><T source="Receiving Accounts" /></span>
                  <span className="rounded-full bg-muted px-1.5 py-0.2 text-[10px] font-bold">{config.methods.length}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setGlobalTab("routes")}
                  className={cn(
                    "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer",
                    globalTab === "routes" ? "bg-background text-foreground font-bold shadow-2xs" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <ArrowUpRight className="size-3.5" />
                  <span><T source="Payout Corridors" /></span>
                  <span className="rounded-full bg-muted px-1.5 py-0.2 text-[10px] font-bold">{config.routes.length}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setGlobalTab("policy")}
                  className={cn(
                    "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer",
                    globalTab === "policy" ? "bg-background text-foreground font-bold shadow-2xs" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <Settings2 className="size-3.5" />
                  <span><T source="Platform Policy" /></span>
                </button>
              </div>
            </div>

            {/* C. Section 1: Platform Receiving Accounts (Company Bank Accounts for Top-ups) */}
            {(globalTab === "all" || globalTab === "methods") && (
              <section className="rounded-3xl border border-border/80 bg-card p-6 space-y-5 shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <Landmark className="size-4.5 text-[#8a6d1f] dark:text-[#d4af37]" />
                      <h3 className="text-sm font-bold text-foreground">
                        <T source="Company Receiving Banks" />
                      </h3>
                      <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">
                        {config.methods.length}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                        <ShieldCheck className="size-3 text-amber-600 dark:text-amber-400" />
                        <T source="Platform Owner Only" />
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      <T source="Bank details shown to partners for offline wire deposits" />
                    </p>
                  </div>

                  <AppTooltip content={!isPlatformOwner ? t("Only the Platform Owner can add or edit official company receiving bank accounts.") : undefined}>
                    <span className="inline-flex">
                      <Button
                        permissions={walletActionCapabilities("method")}
                        disabled={!isPlatformOwner}
                        onClick={() => open("method")}
                        className="fp-primary-action h-8.5 px-3.5 text-xs font-bold gap-1.5 hover:bg-[#1a2544] rounded-xl disabled:opacity-50"
                      >
                        <Plus className="size-3.5" />
                        <span><T source="Add Receiving Method" /></span>
                      </Button>
                    </span>
                  </AppTooltip>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  {config.methods.length > 0 ? (
                    config.methods.map((m) => {
                      const revision = m.revisions[0];
                      const details = revision?.details ?? m.draft?.details ?? {};
                      const currencies = revision?.currencies ?? m.draft?.currencies ?? [];
                      return (
                        <div
                          key={m.id}
                          className="rounded-2xl border border-border/80 bg-card p-5 shadow-2xs hover:border-primary/30 transition-all flex flex-col justify-between space-y-4"
                        >
                          <div className="space-y-3.5">
                            {/* Card Top: Bank Icon + Name + Kind + Status */}
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex items-start gap-3 min-w-0">
                                <div className="grid size-10 place-items-center rounded-xl bg-muted/80 text-foreground shrink-0 border border-border/60">
                                  <Landmark className="size-5 text-primary" />
                                </div>
                                <div className="min-w-0">
                                  <h4 className="font-bold text-sm text-foreground truncate">{m.name}</h4>
                                  <div className="flex flex-wrap items-center gap-2 mt-1">
                                    <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
                                      {m.kind.replaceAll("_", " ")}
                                    </span>
                                    {currencies.length > 0 && (
                                      <div className="flex items-center gap-1">
                                        {currencies.map((c) => (
                                          <span key={c} className="rounded-md bg-muted px-1.5 py-0.2 text-[10px] font-bold text-muted-foreground">
                                            {c}
                                          </span>
                                        ))}
                                      </div>
                                    )}
                                </div>
                              </div>
                              </div>
                              <Badge
                                variant="outline"
                                className={cn(
                                  "text-xs font-bold shrink-0",
                                  m.status === "PUBLISHED"
                                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                    : m.status === "DISABLED"
                                    ? "border-muted-foreground/30 bg-muted text-muted-foreground"
                                    : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                                )}
                              >
                                {m.status === "PUBLISHED" ? (
                                  <span className="inline-flex items-center gap-1">
                                    <span className="size-1.5 rounded-full bg-emerald-500" />
                                    <T source="Published" />
                                  </span>
                                ) : m.status === "DISABLED" ? (
                                  t("Disabled")
                                ) : (
                                  t("Draft")
                                )}
                              </Badge>
                            </div>

                            {/* Structured Bank Fields with 1-click Copy */}
                            <div className="rounded-xl border border-border/60 bg-muted/30 p-3.5 space-y-2 text-xs">
                              {/* Account Number / IBAN */}
                              {(details["accountNumber"] || details["iban"]) && (
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-muted-foreground font-medium shrink-0">
                                    <T source="Account / IBAN" />:
                                  </span>
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="font-mono font-bold text-foreground truncate select-all">
                                      {details["iban"] || details["accountNumber"]}
                                    </span>
                                    <AppTooltip content={t("Copy IBAN / account number")}>
                                      <button
                                        type="button"
                                        onClick={() => handleCopyField((details["iban"] || details["accountNumber"]) ?? "", `${m.id}-acct`)}
                                        className="text-muted-foreground hover:text-foreground p-1 rounded hover:bg-muted transition cursor-pointer shrink-0"
                                        aria-label={t("Copy IBAN / account number")}
                                      >
                                        {copiedField === `${m.id}-acct` ? (
                                          <Check className="size-3 text-emerald-600" />
                                        ) : (
                                          <Copy className="size-3" />
                                        )}
                                      </button>
                                    </AppTooltip>
                                </div>
                              </div>
                              )}

                              {/* SWIFT / BIC */}
                              {(details["swiftBic"] || details["swift"]) && (
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-muted-foreground font-medium shrink-0"><T source="SWIFT / BIC" />:</span>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <span className="font-mono font-bold text-foreground">
                                      {details["swiftBic"] || details["swift"]}
                                    </span>
                                    <AppTooltip content={t("Copy SWIFT / BIC")}>
                                      <button
                                        type="button"
                                        onClick={() => handleCopyField((details["swiftBic"] || details["swift"]) ?? "", `${m.id}-swift`)}
                                        className="text-muted-foreground hover:text-foreground p-1 rounded hover:bg-muted transition cursor-pointer"
                                        aria-label={t("Copy SWIFT / BIC")}
                                      >
                                        {copiedField === `${m.id}-swift` ? (
                                          <Check className="size-3 text-emerald-600" />
                                        ) : (
                                          <Copy className="size-3" />
                                        )}
                                      </button>
                                    </AppTooltip>
                                </div>
                              </div>
                              )}

                              {/* Beneficiary */}
                              {details["beneficiary"] && (
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-muted-foreground font-medium shrink-0"><T source="Beneficiary" />:</span>
                                  <span className="font-semibold text-foreground truncate text-end">
                                    {details["beneficiary"]}
                                  </span>
                                </div>
                              )}

                              {/* Bank Legal Entity */}
                              {details["bankName"] && (
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-muted-foreground font-medium shrink-0"><T source="Bank Name" />:</span>
                                  <span className="font-semibold text-foreground truncate text-end">
                                    {details["bankName"]}
                                  </span>
                                </div>
                              )}

                              {/* Transfer Memo / Instructions */}
                              {details["instructions"] && (
                                <div className="pt-1.5 border-t border-border/50 text-[11px] text-muted-foreground leading-relaxed">
                                  <span className="font-semibold text-foreground"><T source="Remittance Memo" />: </span>
                                  {details["instructions"]}
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Card Footer Action */}
                          <div className="pt-2 border-t border-border/60 flex items-center justify-between">
                            <span className="text-[11px] font-mono text-muted-foreground">
                              <bdi dir="ltr"><T source={"v"} />{m.version}</bdi>
                            </span>
                            <AppTooltip content={!isPlatformOwner ? t("Only the Platform Owner can add or edit official company receiving bank accounts.") : undefined}>
                              <span className="inline-flex">
                                <Button
                                  permissions={walletActionCapabilities("method")}
                                  variant="outline"
                                  size="sm"
                                  disabled={!isPlatformOwner}
                                  onClick={() =>
                                    open("method", { id: m.id, version: m.version, label: m.name, method: m })
                                  }
                                  className="h-8 text-xs font-semibold gap-1.5 rounded-xl disabled:opacity-50"
                                >
                                  <Settings2 className="size-3.5" />
                                  <span><T source="Manage Method" /></span>
                                </Button>
                              </span>
                            </AppTooltip>
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className="col-span-full rounded-2xl border border-dashed border-border/80 p-8 text-center space-y-2">
                      <Landmark className="size-8 text-muted-foreground mx-auto" />
                      <p className="text-xs font-semibold text-muted-foreground">
                        <T source="No platform receiving methods configured yet. Add your first receiving account." />
                      </p>
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* D. Section 2: Payout Corridors & Fees */}
            {(globalTab === "all" || globalTab === "routes") && (
              <section className="rounded-3xl border border-border/80 bg-card p-6 space-y-5 shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <ArrowUpRight className="size-4.5 text-emerald-600 dark:text-emerald-400" />
                      <h3 className="text-sm font-bold text-foreground">
                        <T source="Payout Corridors & Fees" />
                      </h3>
                      <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">
                        {config.routes.length}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      <T source="Fee rules and destination channels for partner bank withdrawals" />
                    </p>
                  </div>

                  <Button
                    permissions={walletActionCapabilities("route")}
                    onClick={() => open("route")}
                    className="fp-primary-action h-8.5 px-3.5 text-xs font-bold gap-1.5 hover:bg-[#1a2544] rounded-xl"
                  >
                    <Plus className="size-3.5" />
                    <span><T source="Add Payout Route" /></span>
                  </Button>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  {config.routes.length > 0 ? (
                    config.routes.map((r) => {
                      const rev = r.revisions[0];
                      return (
                        <div
                          key={r.id}
                          className="rounded-2xl border border-border/80 bg-card p-5 shadow-2xs hover:border-primary/30 transition-all flex flex-col justify-between space-y-4"
                        >
                          <div className="space-y-3.5">
                            <div className="flex items-start justify-between gap-2">
                              <div className="space-y-1">
                                <div className="flex items-center gap-2">
                                  <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-muted font-mono font-bold text-xs text-foreground">
                                    <span>{rev?.sourceCurrency ?? "—"}</span>
                                    <ArrowRight className="size-3 text-muted-foreground" />
                                    <span>{rev?.payoutCurrency ?? "—"}</span>
                                  </div>
                                  <h4 className="font-bold text-sm text-foreground truncate">{r.name}</h4>
                                </div>
                              </div>
                              <Badge
                                variant="outline"
                                className={cn(
                                  "text-xs font-bold uppercase shrink-0",
                                  r.isActive
                                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                    : "border-muted-foreground/30 bg-muted text-muted-foreground"
                                )}
                              >
                                {r.isActive ? (
                                  <span className="inline-flex items-center gap-1">
                                    <span className="size-1.5 rounded-full bg-emerald-500" />
                                    <T source="Active" />
                                  </span>
                                ) : (
                                  t("Disabled")
                                )}
                              </Badge>
                            </div>

                            {/* Fee Structure Display */}
                            <div className="rounded-xl border border-border/60 bg-muted/30 p-3.5 space-y-2 text-xs">
                              {rev?.zeroFeesConfirmed || (Number(rev?.fixedFee ?? 0) === 0 && Number(rev?.percentFee ?? 0) === 0) ? (
                                <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-semibold py-1">
                                  <CheckCircle2 className="size-4 shrink-0" />
                                  <span><T source="Zero Fees (100% Net Payout to Partner)" /></span>
                                </div>
                              ) : (
                                <div className="grid grid-cols-2 gap-2">
                                  <div className="p-2.5 rounded-lg bg-background/80 border border-border/40">
                                    <span className="text-muted-foreground text-[11px] block"><T source="Fixed Bank Fee" /></span>
                                    <span className="font-bold text-foreground text-sm tabular-nums">
                                      {rev?.fixedFee ? currency(rev.fixedFee, rev.sourceCurrency) : "0.00"}
                                    </span>
                                  </div>
                                  <div className="p-2.5 rounded-lg bg-background/80 border border-border/40">
                                    <span className="text-muted-foreground text-[11px] block"><T source="Percent Processing Fee" /></span>
                                    <span className="font-bold text-foreground text-sm tabular-nums">
                                      {rev?.percentFee ? <T source={"{value0}%"} values={{ value0: (rev.percentFee) }} /> : "0%"}
                                    </span>
                                </div>
                              </div>
                              )}
                            </div>
                          </div>

                          {/* Card Footer Action */}
                          <div className="pt-2 border-t border-border/60 flex items-center justify-between">
                            <span className="text-[11px] font-mono text-muted-foreground">
                              <bdi dir="ltr"><T source={"v"} />{r.version}</bdi>
                            </span>
                            <Button
                              permissions={walletActionCapabilities("route")}
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                open("route", { id: r.id, version: r.version, label: r.name, route: r })
                              }
                              className="h-8 text-xs font-semibold gap-1.5 rounded-xl"
                            >
                              <SlidersHorizontal className="size-3.5" />
                              <span><T source="Manage Corridor" /></span>
                            </Button>
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className="col-span-full rounded-2xl border border-dashed border-border/80 p-8 text-center space-y-2">
                      <ArrowUpRight className="size-8 text-muted-foreground mx-auto" />
                      <p className="text-xs font-semibold text-muted-foreground">
                        <T source="No payout routes configured. Add a route to enable partner bank payouts." />
                      </p>
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* E. Section 3: Default Platform Booking Policy */}
            {(globalTab === "all" || globalTab === "policy") && (
              <section className="rounded-3xl border border-border/80 bg-card p-6 space-y-5 shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="size-4.5 text-[#8a6d1f] dark:text-[#d4af37]" />
                      <h3 className="text-sm font-bold text-foreground">
                        <T source="Default Platform Booking Policy" />
                      </h3>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      <T source="The platform-wide default payment policy applied to tour reservations unless specifically overridden for a partner." />
                    </p>
                  </div>

                  <Button
                    permissions={walletActionCapabilities("policy")}
                    onClick={() => open("policy")}
                    className="fp-primary-action h-8.5 px-3.5 text-xs font-bold gap-1.5 hover:bg-[#1a2544] rounded-xl"
                  >
                    <Settings2 className="size-3.5" />
                    <span><T source="Configure Global Policy" /></span>
                  </Button>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  {/* Policy Mode Option 1: OPTIONAL */}
                  <div
                    className={cn(
                      "p-5 rounded-2xl border transition-all flex flex-col justify-between space-y-3",
                      (config.policy?.mode ?? summary?.policy?.mode) !== "REQUIRED"
                        ? "border-emerald-500/40 bg-emerald-500/5 shadow-2xs ring-1 ring-emerald-500/30"
                        : "border-border/70 bg-muted/20 opacity-70"
                    )}
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-xs text-foreground flex items-center gap-2">
                          <Coins className="size-4 text-emerald-600 dark:text-emerald-400" />
                          <T source="Optional for Bookings (Credit Allowed)" />
                        </span>
                        {(config.policy?.mode ?? summary?.policy?.mode) !== "REQUIRED" && (
                          <Badge variant="outline" className="text-[10px] font-bold border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                            <T source="Active Global Rule" />
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        <T source="Partners can confirm tour bookings on commercial credit lines or opt to pay from wallet cash. Overdue balances follow standard credit terms." />
                      </p>
                    </div>
                  </div>

                  {/* Policy Mode Option 2: REQUIRED */}
                  <div
                    className={cn(
                      "p-5 rounded-2xl border transition-all flex flex-col justify-between space-y-3",
                      (config.policy?.mode ?? summary?.policy?.mode) === "REQUIRED"
                        ? "border-amber-500/40 bg-amber-500/10 shadow-2xs ring-1 ring-amber-500/30"
                        : "border-border/70 bg-muted/20 opacity-70"
                    )}
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-xs text-foreground flex items-center gap-2">
                          <Lock className="size-4 text-amber-700 dark:text-amber-400" />
                          <T source="Legacy Policy: Mandatory Pre-funding (Archived — Decision B14)" />
                        </span>
                        <Badge variant="outline" className="text-[10px] font-bold border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300">
                          <T source="Archived / Legacy Only" />
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        <T source="Legacy rule requiring partners to hold wallet balance before confirming bookings. Under Decision B14, this is archived and new bookings use standard Monthly Statement Terms." />
                      </p>
                    </div>
                  </div>
                </div>
              </section>
            )}
          </div>
        )
      )}

      {/* 8. Action Dialog Form */}
      {modal && (
        <WalletActionForm
          key={`${partnerId}:${modal.action}:${modal.item?.id ?? "new"}`}
          action={modal.action}
          item={modal.item}
          admin={admin}
          base={base}
          config={config}
          scope={adminScope}
          currencies={config.currencies ?? summary?.currencies ?? []}
          summary={summary ?? undefined}
          onClose={() => setModal(null)}
          onSuccess={() => {
            setModal(null);
            broadcastWalletUpdated();
          }}
        />
      )}

      {/* 9. Record Details Dialog */}
      <DialogRoot
        open={detail !== null}
        onOpenChange={(value) => {
          if (!value) {
            setDetail(null);
            setShowDeclineForm(false);
            setDeclineReason("");
          }
        }}
      >
        <DialogContent className="max-w-xl" onOpenAutoFocus={event => {
          if (!detailTitleRef.current) return;
          event.preventDefault();
          detailTitleRef.current.focus({ preventScroll: true });
        }}>
          {(() => {
            const isDetailAudit =
              detail?.section === "audit" ||
              detail?.section === "activity" ||
              detail?.sourceType === "WALLET_EVENT" ||
              Boolean(detail?.action?.includes("AUDIT") || detail?.action === "LEDGER_AUDIT") ||
              detail?.action === "WALLET_ACCESS_CHANGED" ||
              detail?.action === "NOTICE_QUEUED" ||
              detail?.action === "MONTHLY_BILLING_CUTOVER" ||
              Boolean(detail?.action?.includes("POLICY")) ||
              Boolean(detail?.action?.includes("SAFETY_RESTRICTION")) ||
              detail?.action === "CREDIT_VERIFIED" ||
              detail?.action === "WALLET_PROOF_UPLOADED" ||
              detail?.action === "WALLET_PROOF_VIEWED" ||
              detail?.action === "DESTINATION_SUBMITTED" ||
              detail?.action === "DESTINATION_VERIFIED" ||
              detail?.action === "DESTINATION_REVOKED" ||
              detail?.action === "DESTINATION_ARCHIVED" ||
              detail?.action === "WALLET_METHOD_CHANGED";

            return (
              <>
                <DialogHeader>
                  <DialogTitle ref={detailTitleRef} tabIndex={-1}>
                    {detail?.section === "deductions" ? <T source="Wallet Deduction Request" /> : isDetailAudit ? <T source="System Audit Log Details" /> : <T source="Wallet Record Details" />}
                  </DialogTitle>
                  <DialogDescription>
                    {detail?.section === "reservations" && detail.status === "RELEASED" && detail.releasedAt ? (
                      <span>
                        <T source="Released:" /> {date(detail.releasedAt)}{" "}
                        <span className="text-muted-foreground/70">
                          (<T source="Hold placed:" /> {date(detail.reservedAt || detail.createdAt)})
                        </span>
                      </span>
                    ) : (
                      date(detail?.createdAt)
                    )}
                  </DialogDescription>
                  {!isDetailAudit && detail?.id && (detail.action || detail.section === "top-ups" || detail.section === "payouts") && <Button asChild permission="disputes.create" size="sm" variant="outline"><Link href={`${admin ? "/disputes" : "/partner/disputes"}?partnerId=${encodeURIComponent(partnerId)}&targetType=${detail.action ? "WALLET_OPERATION" : detail.section === "top-ups" ? "WALLET_TOP_UP" : "WALLET_PAYOUT"}&targetId=${encodeURIComponent(detail.id)}`}><T source="Open independent case" /></Link></Button>}
                </DialogHeader>

                <DialogBody>
                  {detail && (() => {
                    const badge = getMovementBadge(detail, t);
                    const title = getMovementTitle(detail, t);

                    // Financial calculations
                    const walletPostings = detail.postings?.filter((p) => p.account === "WALLET") ?? [];
                    const walletMovement = walletPostings.reduce((n, p) => n + Number(p.signedAmount), 0);
                    const otherMovement = detail.postings?.find((p) => Number(p.signedAmount) !== 0 && ["FINANCE_CLEARING", "BOOKING_FUNDING"].includes(p.account));

                    const isApproved =
                      (detail.section === "top-ups" && detail.status === "APPROVED") ||
                      detail.action === "TOP_UP_APPROVED" ||
                      Boolean(detail.creditedUsd);
                    const isPending =
                      detail.status === "PENDING_REVIEW" ||
                      detail.status === "PENDING" ||
                      detail.status === "PROCESSING" ||
                      detail.status === "AWAITING_PARTNER_CONFIRMATION" ||
                      (detail.section === "payouts" && detail.status === "APPROVED") ||
                      (detail.section === "reservations" && detail.status === "ACTIVE");
                    const isWithdrawn = detail.status === "WITHDRAWN" || detail.status === "CANCELLED";
                    const isRejected = detail.status === "REJECTED" || detail.status === "FAILED" || detail.status === "REVOKED";

                    const isAudit = isDetailAudit;

              const isFinanceWithdrawal = detail.fundingSource === "FINANCE";
              const isPayout = detail.section === "payouts" || badge?.type === "withdrawal";
              const isRejectedOrCancelled = isPayout && (isWithdrawn || isRejected);

              const isCredit =
                !isAudit &&
                !isRejectedOrCancelled &&
                !isFinanceWithdrawal &&
                ((walletPostings.length > 0 && walletMovement > 0) ||
                (walletPostings.length === 0 && Boolean(otherMovement) && Number(otherMovement?.signedAmount ?? 0) > 0) ||
                ((detail.section === "top-ups" || isApproved) && !isWithdrawn && !isRejected));
              const isDebit =
                !isAudit &&
                !isCredit &&
                !isRejectedOrCancelled &&
                !isFinanceWithdrawal &&
                ((walletPostings.length > 0 && walletMovement < 0) ||
                (walletPostings.length === 0 && Boolean(otherMovement) && Number(otherMovement?.signedAmount ?? 0) < 0) ||
                (isPayout && detail.status === "PAID") ||
                detail.section === "deductions" ||
                detail.section === "recoveries" ||
                badge?.type === "recovery");

              const isTopUp = detail.section === "top-ups" || detail.action?.includes("TOP_UP");
              const isTourProfit = Boolean(detail.reason && /completed tour earnings|tour earnings|completed tour profit|tour completed/i.test(detail.reason));
              const isMonthlyTransfer = Boolean(detail.action === "MONTHLY_FINANCE_TRANSFER" || (detail.reason && /finance for .* transferred to wallet/i.test(detail.reason)));
              const isReversal = Boolean((detail.reason && /reversal|bank return/i.test(detail.reason)) || (detail.action && /reversal/i.test(detail.action)));
              const isMonthlyCredit = isFinancePaymentCredit(detail.action);
              const isDeduction = detail.section === "deductions" || detail.reference?.startsWith("DED-") || detail.action === "ADMIN_DEDUCTION";
              const isReservation = detail.section === "reservations" || detail.reference?.startsWith("RES-") || detail.action?.includes("HOLD") || detail.action?.includes("RESERVED");
              const isRecovery = detail.section === "recoveries" || detail.reference?.startsWith("REC-") || badge?.type === "recovery";
              const fallbackStatus = isAudit ? "LOGGED" : isReversal ? "REVERSED" : isMonthlyCredit ? "SETTLED" : isMonthlyTransfer ? "TRANSFERRED" : isReservation ? (detail.status ?? "ACTIVE") : (detail.status ?? "PAID");
              const topUpCreditedUsd =
                (detail.creditedUsd && Number(detail.creditedUsd) > 0 ? detail.creditedUsd : null) ??
                ((detail.review as Record<string, unknown> | undefined)?.["creditUsd"] &&
                Number((detail.review as Record<string, unknown>)["creditUsd"]) > 0
                  ? String((detail.review as Record<string, unknown>)["creditUsd"])
                  : null) ??
                ((detail.details as Record<string, unknown> | undefined)?.["creditUsd"] &&
                Number((detail.details as Record<string, unknown>)["creditUsd"]) > 0
                  ? String((detail.details as Record<string, unknown>)["creditUsd"])
                  : null) ??
                ((detail.review as Record<string, unknown> | undefined)?.["credit"] &&
                Number((detail.review as Record<string, unknown>)["credit"]) > 0
                  ? String((detail.review as Record<string, unknown>)["credit"])
                  : null) ??
                (detail.currencyCode === "USD" && detail.amount && Number(detail.amount) > 0 ? detail.amount : null) ??
                (walletMovement > 0 ? String(walletMovement) : null);

              const detailCurrency =
                detail.currencyCode ||
                (detail.details as Record<string, unknown> | undefined)?.["currency"] as string ||
                detail.sourceCurrency ||
                detail.payoutCurrency ||
                walletPostings[0]?.currencyCode ||
                otherMovement?.currencyCode ||
                "USD";

              // For top-ups: the wallet credit currency is strictly USD. Foreign currency is the bank evidence currency.
              const currencyCode = isTopUp ? "USD" : detailCurrency;

              const rawAmount = isTopUp
                ? (topUpCreditedUsd ?? (detail.amount && Number(detail.amount) > 0 ? detail.amount : walletMovement > 0 ? String(walletMovement) : "0"))
                : (detail.creditedUsd && Number(detail.creditedUsd) > 0 ? detail.creditedUsd : null) ??
                  (detail.amount && Number(detail.amount) > 0 ? detail.amount : null) ??
                  (detail.sourceAmount && Number(detail.sourceAmount) > 0 ? detail.sourceAmount : null) ??
                  (detail.payoutAmount && Number(detail.payoutAmount) > 0 ? detail.payoutAmount : null) ??
                  (detail.outstandingUsd && Number(detail.outstandingUsd) > 0 ? detail.outstandingUsd : null) ??
                  (walletPostings.length > 0 && walletMovement !== 0 ? String(Math.abs(walletMovement)) : null) ??
                  (otherMovement && Number(otherMovement.signedAmount) !== 0 ? String(Math.abs(Number(otherMovement.signedAmount))) : null) ??
                  "0";

              const hasForeignCurrency = Boolean(
                detailCurrency &&
                detailCurrency !== "USD" &&
                detailCurrency !== "undefined"
              );
              const formattedAmount = isTopUp
                ? topUpCreditedUsd
                  ? currency(topUpCreditedUsd, "USD")
                  : hasForeignCurrency
                  ? `${currency(detail.amount || rawAmount, detailCurrency)} (${detailCurrency})`
                  : currency(rawAmount, "USD")
                : currency(rawAmount, currencyCode);

              const hasPositiveAmount = Number(rawAmount) > 0 || Number(topUpCreditedUsd || 0) > 0;
              const displaySignedAmount = isAudit || (rawAmount === "0" && !walletMovement && !otherMovement && !topUpCreditedUsd && !isTopUp)
                ? t("No Wallet Balance Change")
                : isRejectedOrCancelled
                ? formattedAmount
                : (detail.section === "deductions" || (detail.status === "AWAITING_PARTNER_CONFIRMATION" && isDebit))
                ? "- " + formattedAmount
                : isTopUp
                ? (hasPositiveAmount && (topUpCreditedUsd || isApproved) ? "+ " : "") + formattedAmount
                : isPending
                ? formattedAmount
                : (isCredit && hasPositiveAmount ? "+ " : isDebit && hasPositiveAmount ? "- " : "") + formattedAmount;

              // Destination / Bank label
              const destinationBank: string | undefined =
                detail.destinationRevision?.maskedLabel ??
                (detail.terms as Record<string, string> | undefined)?.["destinationMasked"] ??
                (detail.method ? detail.method.name : undefined) ??
                ((detail.details as Record<string, unknown> | undefined)?.["bankName"] as string | undefined);

              // Fee calculation
              const detailsFee = (detail.details as Record<string, unknown> | undefined)?.["fee"] as string | undefined;
              const feeAmount = detail.feeAmount && detail.feeAmount !== "0" && detail.feeAmount !== "0.00"
                ? detail.feeAmount
                : detailsFee && detailsFee !== "0" && detailsFee !== "0.00"
                ? detailsFee
                : null;

              const snapshot = ((detail.details as Record<string, unknown> | undefined)?.["balanceSnapshot"] ??
                (detail as Record<string, unknown>)?.["balanceSnapshot"]) as {
                before?: { available?: string; reserved?: string; total?: string };
                impact?: { available?: string; reserved?: string; total?: string };
                after?: { available?: string; reserved?: string; total?: string };
                historicalFallback?: boolean;
                readReconciliation?: string;
              } | undefined;

              return (
                <div className="space-y-4 text-xs">
                  {/* 1. Hero Summary Card */}
                  <div className="rounded-2xl border border-border/80 bg-gradient-to-br from-card to-muted/20 p-4 sm:p-5 shadow-2xs space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        {badge && (
                          <span className={cn("text-[10px] font-bold px-2 py-0.5 rounded-md uppercase tracking-wider border", badge.badgeClass)}>
                            {badge.label}
                          </span>
                        )}
                        <WalletStatus value={fallbackStatus} />
                      </div>
                      <span className="text-[11px] font-medium text-muted-foreground">{date(detail.createdAt)}</span>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1 pt-1">
                      <div>
                        <h3 className="text-sm sm:text-base font-bold text-foreground">{title}</h3>
                        {detail.reference && (
                          <div className="flex items-center gap-1.5 mt-1">
                            <span className="font-mono text-[11px] text-muted-foreground bg-muted/60 px-2 py-0.5 rounded-md border border-border/50">
                              <T source="Ref:" /> {detail.reference}
                            </span>
                            <AppTooltip content={t("Copy reference")} hoverOnly>
                              <button
                                type="button"
                                onClick={() => {
                                  if (detail.reference) {
                                    navigator.clipboard.writeText(detail.reference);
                                    toast.success(t("Reference copied to clipboard"));
                                  }
                                }}
                                aria-label={t("Copy reference")}
                                className="text-muted-foreground hover:text-foreground p-1 rounded hover:bg-muted transition-colors cursor-pointer"
                              >
                                <Copy className="size-3" />
                              </button>
                            </AppTooltip>
                          </div>
                        )}
                      </div>

                      <div className="text-start sm:text-end pt-2 sm:pt-0">
                        <span
                          className={cn(
                            "text-2xl sm:text-3xl font-extrabold font-mono tracking-tight tabular-nums block",
                            isAudit && "text-muted-foreground font-bold",
                            !isAudit && (isApproved || isCredit) && "text-emerald-700 dark:text-emerald-400",
                            !isAudit && isPending && "text-amber-600 dark:text-amber-400",
                            !isAudit && isWithdrawn && "text-muted-foreground line-through opacity-75 font-normal",
                            !isAudit && isRejected && "text-rose-600/80 line-through opacity-75 font-normal",
                            !isAudit && !isApproved && !isCredit && !isPending && !isWithdrawn && !isRejected && isDebit && "text-rose-600 dark:text-rose-400",
                            !isAudit && !isApproved && !isCredit && !isPending && !isWithdrawn && !isRejected && !isDebit && "text-foreground"
                          )}
                        >
                          {isAudit ? "$0.00" : displaySignedAmount}
                        </span>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                          {isTopUp
                            ? topUpCreditedUsd
                              ? isPending
                                ? t("Pending Wallet Credit (USD)")
                                : t("Wallet Credit (USD)")
                              : isPending
                              ? t("Requested Deposit ({currency})", { currency: detailCurrency || "USD" })
                              : t("Wallet Credit (USD)")
                            : isAudit || (rawAmount === "0" && !walletMovement && !otherMovement)
                            ? t("No Wallet Balance Change")
                            : isRejectedOrCancelled
                            ? t("Requested Amount")
                            : isFinanceWithdrawal
                            ? t("Finance Credit Used")
                            : isPending && isCredit
                            ? t("Requested Deposit")
                            : isPending && isPayout
                            ? t("Pending Withdrawal")
                            : isCredit
                            ? t("Wallet Credit")
                            : isDebit
                            ? t("Wallet Debit")
                            : t("Wallet Movement")}
                        </span>
                        {isTopUp && hasForeignCurrency && (
                          <span className="text-[11px] font-mono text-muted-foreground block pt-0.5">
                            {t("Bank transfer received: {amount}", {
                              amount: currency(detail.amount || rawAmount, detailCurrency),
                            })}
                          </span>
                        )}
                        {isRejectedOrCancelled && !isTopUp && (
                          <span className="text-[11px] font-mono text-muted-foreground block pt-0.5">
                            {t("Posted Wallet Debit: {amount}", { amount: currency("0", currencyCode) })}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* 2. Linked Tour Booking Details Card */}
                  {(detail.bookingOfficialReference || detail.bookingId || detail.tourTitle) && (
                    <div className="rounded-2xl border border-border/80 bg-card p-4 space-y-3 shadow-2xs">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Compass className="size-4 text-primary" />
                          <h4 className="font-bold text-xs uppercase tracking-wider text-foreground">
                            <T source="Linked Tour Booking" />
                          </h4>
                          {detail.bookingOfficialReference && (
                            <div className="flex items-center gap-1 font-mono text-xs font-semibold px-2 py-0.5 rounded-md bg-muted/60 border border-border/60 text-foreground">
                              <span>{detail.bookingOfficialReference}</span>
                              <AppTooltip content={t("Copy reference")} hoverOnly>
                                <button
                                  type="button"
                                  onClick={() => {
                                    navigator.clipboard.writeText(detail.bookingOfficialReference!);
                                    toast.success(t("Reference copied to clipboard"));
                                  }}
                                  aria-label={t("Copy reference")}
                                  className="text-muted-foreground hover:text-foreground p-0.5 rounded cursor-pointer"
                                >
                                  <Copy className="size-3" />
                                </button>
                              </AppTooltip>
                            </div>
                          )}
                          {detail.isCancelledBooking && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md uppercase tracking-wider border bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/25">
                              <T source="Cancelled" />
                            </span>
                          )}
                        </div>
                        {detail.bookingId && (
                          <Button asChild size="sm" variant="outline" className="h-7 text-xs font-semibold gap-1.5">
                            <Link
                              href={`${admin ? "/bookings" : "/partner/bookings"}?bookingId=${encodeURIComponent(detail.bookingId)}`}
                              onClick={() => setDetail(null)}
                            >
                              <span><T source="View Booking" /></span>
                              <ArrowUpRight className="size-3" />
                            </Link>
                          </Button>
                        )}
                      </div>

                      {/* Tour Package & Schedule Banner */}
                      {(detail.tourTitle || detail.serviceDate || detail.departureLocalTime) && (
                        <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 flex items-center justify-between gap-3 flex-wrap">
                          <div>
                            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                              <T source="Tour Package" />
                            </span>
                            <span className="font-bold text-sm text-foreground block">
                              {detail.tourTitle || t("Tour")}
                            </span>
                          </div>
                          {(detail.serviceDate || detail.departureLocalTime) && (
                            <div className="flex items-center gap-4 text-start sm:text-end">
                              {detail.serviceDate && (
                                <div>
                                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                                    <T source="Tour Date" />
                                  </span>
                                  <span className="font-bold font-mono text-xs text-foreground block">
                                    {displayDate(detail.serviceDate)}
                                  </span>
                                </div>
                              )}
                              {detail.departureLocalTime && (
                                <div>
                                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                                    <T source="Tour Time Slot" />
                                  </span>
                                  <span className="font-bold font-mono text-xs text-foreground block">
                                    {detail.departureLocalTime}
                                  </span>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Amendment Context if applicable */}
                      {detail.amendmentReason && (
                        <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-2.5 text-xs space-y-1">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400 block">
                            <T source="Booking Amendment Context" />
                          </span>
                          <p className="text-foreground">{detail.amendmentReason}</p>
                        </div>
                      )}

                      {/* Booking Details at Time of Cancellation */}
                      {detail.isCancelledBooking && (
                        <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-3 space-y-2 text-xs">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-400 block">
                              <T source="Booking Details at Time of Cancellation" />
                            </span>
                            {detail.cancellationFee && (
                              <span className="font-mono font-bold text-rose-700 dark:text-rose-400">
                                <T source="Cancellation Fee" />: {currency(detail.cancellationFee, detail.cancellationFeeCurrency || detail.wholesaleCurrency || "USD")}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-0.5 border-t border-rose-500/20">
                            <span><T source="Original Party" />:</span>
                            <span className="font-medium text-foreground">
                              {t("{adults} Adults · {children} Children · {infants} Infants", {
                                adults: detail.originalAdults ?? detail.adultCount ?? 0,
                                children: detail.originalChildren ?? detail.childCount ?? 0,
                                infants: detail.originalInfants ?? detail.infantCount ?? 0,
                              })}
                            </span>
                          </div>
                          {detail.cancellationReason && (
                            <div className="flex items-start justify-between gap-2 text-[11px] text-muted-foreground pt-0.5 border-t border-rose-500/20">
                              <span className="shrink-0"><T source="Reason" />:</span>
                              <span className="font-medium text-foreground text-end">{detail.cancellationReason}</span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* 3. Primary Financial Breakdown (Dedicated Cards per Transaction Type) */}
                  {isTourProfit ? (() => {
                    const tourNetProfit =
                      Number(rawAmount) > 0
                        ? rawAmount
                        : Number(detail.amount) > 0
                        ? detail.amount
                        : detail.guestCollectionAmount && detail.wholesaleAmount
                        ? String(Math.max(0, Number(detail.guestCollectionAmount) - Number(detail.wholesaleAmount)))
                        : "0.00";
                    const guestAmount = detail.guestCollectionAmount || String(Number(tourNetProfit) + Number(detail.wholesaleAmount || 0));
                    const wholesaleAmount = detail.wholesaleAmount || (Number(guestAmount) > Number(tourNetProfit) ? String(Number(guestAmount) - Number(tourNetProfit)) : null);

                    return (
                      <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/[0.04] dark:bg-emerald-500/[0.07] p-4 sm:p-5 space-y-3.5 shadow-2xs">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2.5">
                            <div className="grid size-8 place-items-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                              <TrendingUp className="size-4" />
                            </div>
                            <div>
                              <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-900 dark:text-emerald-300">
                                <T source="Tour Profit Breakdown" />
                              </h4>
                              <p className="text-[11px] text-muted-foreground">
                                <T source="How this earning was calculated for your agency" />
                              </p>
                            </div>
                          </div>
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/25 px-2.5 py-0.5 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                            <CheckCircle2 className="size-3" />
                            <T source="Paid to Wallet" />
                          </span>
                        </div>

                        {/* Formula Table */}
                        <div className="rounded-xl border border-border/70 bg-card p-3.5 space-y-2.5 text-xs">
                          <div className="flex items-center justify-between text-muted-foreground">
                            <span className="flex items-center gap-2">
                              <span className="size-2 rounded-full bg-emerald-500 shrink-0" />
                              <T source="Guest Payment (Collected by Fourth Piramida)" />
                            </span>
                            <span className="font-mono font-bold text-foreground">
                              {currency(guestAmount, detail.guestCollectionCurrency || detailCurrency || currencyCode)}
                            </span>
                          </div>

                          {wholesaleAmount && (
                            <div className="flex items-center justify-between text-muted-foreground">
                              <span className="flex items-center gap-2">
                                <span className="size-2 rounded-full bg-amber-500 shrink-0" />
                                <T source="Wholesale Tour Cost (Due to Fourth Piramida)" />
                              </span>
                              <span className="font-mono font-bold text-muted-foreground">
                                - {currency(wholesaleAmount, detail.wholesaleCurrency || detailCurrency || currencyCode)}
                              </span>
                            </div>
                          )}

                          {Boolean(detail.commercialSettlementAmount && detail.wholesaleCurrency && detail.wholesaleCurrency !== currencyCode) && (
                            <div className="flex items-center justify-between text-muted-foreground pt-1 border-t border-border/40 text-[11px]">
                              <span className="flex items-center gap-2">
                                <span className="size-1.5 rounded-full bg-primary/70 shrink-0" />
                                <T source="Net Profit in Billing Currency" />
                              </span>
                              <span className="font-mono font-bold text-foreground">
                                {currency(detail.commercialSettlementAmount || "0", detail.wholesaleCurrency || "USD")}
                              </span>
                            </div>
                          )}

                          {Boolean(detail.fxRate && detail.wholesaleCurrency && detail.wholesaleCurrency !== currencyCode) && (
                            <div className="flex items-center justify-between text-muted-foreground text-[11px]">
                              <span className="flex items-center gap-2">
                                <span className="size-1.5 rounded-full bg-muted-foreground/60 shrink-0" />
                                <T source="Platform FX Conversion" />
                              </span>
                              <span className="font-mono text-muted-foreground">
                                {currency(detail.commercialSettlementAmount || "0", detail.wholesaleCurrency || "USD")} ÷ {Number(detail.fxRate).toFixed(2)} → {currency(tourNetProfit, currencyCode)}
                              </span>
                            </div>
                          )}

                          <div className="h-px bg-border/80 my-1" />

                          <div className="flex items-center justify-between pt-0.5">
                            <span className="font-bold text-foreground flex items-center gap-1.5">
                              <Sparkles className="size-3.5 text-amber-500" />
                              <T source="Net Agency Profit Deposited" />
                            </span>
                            <span className="font-mono font-bold text-base text-emerald-600 dark:text-emerald-400">
                              + {currency(tourNetProfit, currencyCode)}
                            </span>
                          </div>
                        </div>

                        {/* Explanatory callout */}
                        <div className="rounded-xl bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground flex items-start gap-2.5 border border-border/50">
                          <Info className="size-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                          <span>
                            <T source="Fourth Piramida collected the tour payment directly from the guest. After deducting your wholesale rate, your net profit margin was credited directly to your Wallet." />
                          </span>
                        </div>

                        {/* Associated Booking if applicable */}
                        {((detail.sourceType === "BOOKING" && detail.sourceId) || detail.bookingId || detail.bookingOfficialReference) && (
                          <div className="pt-1 flex items-center justify-between flex-wrap gap-2">
                            <span className="text-muted-foreground text-[11px] font-medium">
                              {detail.tourTitle
                                ? <T source={"{value0} ({value1})"} values={{ value0: (detail.tourTitle), value1: (detail.bookingOfficialReference || t("Booking")) }} />
                                : detail.bookingOfficialReference
                                ? t("Booking {reference}", { reference: detail.bookingOfficialReference })
                                : ""}
                            </span>
                            <Link
                              href={`${admin ? "/bookings" : "/partner/bookings"}?bookingId=${detail.sourceId || detail.bookingId || ""}`}
                              onClick={() => setDetail(null)}
                              className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline"
                            >
                              <span><T source="View Booking, Travelers & Official Receipt" /></span>
                              <ArrowRight className="size-3.5 rtl:rotate-180" />
                            </Link>
                          </div>
                        )}

                        {/* Collapsible raw double-entry accounting ledger for audits (admin only) */}
                        {admin && detail.postings && detail.postings.length > 0 && (
                          <details className="pt-2 border-t border-border/50 text-[11px] group">
                            <summary className="cursor-pointer text-muted-foreground/80 hover:text-foreground font-medium select-none flex items-center justify-between">
                              <span><T source="View double-entry journal postings (audit)" /></span>
                              <span className="text-[10px] text-muted-foreground/60 group-open:rotate-180 transition-transform">▼</span>
                            </summary>
                            <div className="mt-2 space-y-1.5 p-2.5 rounded-xl bg-muted/40 border border-border/60">
                              {detail.postings.map((p) => (
                                <div key={p.id} className="flex justify-between items-center text-muted-foreground">
                                  <span className="font-mono text-[10px] uppercase">
                                    {t(
                                      ({
                                        WALLET: "Wallet Balance",
                                        BOOKING_FUNDING: "Booking Funding",
                                        FINANCE_CLEARING: "Finance Clearing",
                                        OFFLINE_CLEARING: "Offline Wire Clearing",
                                        FEE_CLEARING: "Fee Clearing",
                                        FX_CLEARING: "FX Clearing",
                                        RECOVERY: "Recovery Clearing",
                                      } as Record<string, string>)[p.account] ?? p.account
                                    )}
                                  </span>
                                  <span className={cn(
                                    "font-mono font-semibold tabular-nums",
                                    Number(p.signedAmount) < 0 ? "text-rose-600 dark:text-rose-400" : "text-foreground"
                                  )}>
                                    {currency(p.signedAmount, p.currencyCode)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </details>
                        )}
                      </div>
                    );
                  })() : isMonthlyTransfer ? (() => {
                    const transferDetails = (detail.details as Record<string, unknown> | undefined) || {};
                    const billingMonth = (transferDetails["billingMonth"] as string | undefined) || (detail.reason?.match(/finance for ([\d-]+)/i)?.[1]) || "";
                    const originalCurrency = (transferDetails["currencyCode"] as string | undefined) || (detail.postings?.find(p => p.currencyCode !== "USD")?.currencyCode) || detailCurrency || "USD";
                    const originalAmount = (transferDetails["amount"] as string | undefined) || (detail.postings?.find(p => p.currencyCode !== "USD")?.signedAmount ? String(Math.abs(Number(detail.postings.find(p => p.currencyCode !== "USD")?.signedAmount))) : rawAmount);
                    const transferFxRate = ((transferDetails["fx"] as Record<string, unknown> | undefined)?.["unitsPerUsd"] as string | undefined) || detail.fxRate;
                    const isForeignTransfer = Boolean(originalCurrency && originalCurrency !== "USD");

                    return (
                      <div className="rounded-2xl border border-blue-500/30 bg-blue-500/[0.04] dark:bg-blue-500/[0.07] p-4 sm:p-5 space-y-3.5 shadow-2xs">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2.5">
                            <div className="grid size-8 place-items-center rounded-xl bg-blue-500/15 text-blue-600 dark:text-blue-400">
                              <CalendarRange className="size-4" />
                            </div>
                            <div>
                              <h4 className="text-xs font-bold uppercase tracking-wider text-blue-900 dark:text-blue-300">
                                <T source="Monthly Settlement Transfer" />
                              </h4>
                              <p className="text-[11px] text-muted-foreground">
                                <T source="Month-end consolidation of unpaid tour debt into Wallet" />
                              </p>
                            </div>
                          </div>
                          <span className="inline-flex items-center gap-1 rounded-full bg-blue-500/15 border border-blue-500/25 px-2.5 py-0.5 text-xs font-bold text-blue-700 dark:text-blue-300">
                            <ArrowRightLeft className="size-3" />
                            <T source="Transferred" />
                          </span>
                        </div>

                        {/* Summary breakdown table */}
                        <div className="rounded-xl border border-border/70 bg-card p-3.5 space-y-2.5 text-xs">
                          {billingMonth && (
                            <div className="flex items-center justify-between text-muted-foreground">
                              <span className="flex items-center gap-2">
                                <span className="size-2 rounded-full bg-blue-500 shrink-0" />
                                <T source="Billing Month" />
                              </span>
                              <span className="font-mono font-bold text-foreground">
                                {billingMonth}
                              </span>
                            </div>
                          )}

                          {isForeignTransfer && (
                            <div className="flex items-center justify-between text-muted-foreground">
                              <span className="flex items-center gap-2">
                                <span className="size-2 rounded-full bg-muted-foreground/60 shrink-0" />
                                <T source="Original Billing Debt" />
                              </span>
                              <span className="font-mono font-bold text-foreground">
                                {currency(originalAmount, originalCurrency)}
                              </span>
                            </div>
                          )}

                          {isForeignTransfer && transferFxRate && (
                            <div className="flex items-center justify-between text-muted-foreground text-[11px]">
                              <span className="flex items-center gap-2">
                                <span className="size-1.5 rounded-full bg-muted-foreground/50 shrink-0" />
                                <T source="Platform FX Conversion" />
                              </span>
                              <span className="font-mono text-muted-foreground">
                                {currency(originalAmount, originalCurrency)} ÷ {Number(transferFxRate).toFixed(2)} → {currency(rawAmount, "USD")}
                              </span>
                            </div>
                          )}

                          <div className="h-px bg-border/80 my-1" />

                          <div className="flex items-center justify-between pt-0.5">
                            <span className="font-bold text-foreground flex items-center gap-1.5">
                              <Wallet className="size-3.5 text-rose-500" />
                              <T source="Consolidated Wallet Debt" />
                            </span>
                            <span className="font-mono font-extrabold text-base text-rose-600 dark:text-rose-400">
                              - {currency(rawAmount, "USD")}
                            </span>
                          </div>
                        </div>

                        {/* Reassuring Explanatory Callout */}
                        <div className="rounded-xl bg-blue-500/10 border border-blue-500/20 p-3.5 text-xs leading-relaxed text-foreground flex items-start gap-3">
                          <Info className="size-4.5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                          <div className="space-y-1">
                            <p className="font-bold text-foreground">
                              <T source="Consolidated Monthly Balance — Not a Double Debt" />
                            </p>
                            <p className="text-muted-foreground text-[11px] leading-relaxed">
                              <T
                                source="This reflects your unpaid {month} monthly statement balance transferred to your wallet at month-end cutover. This is the exact same obligation, not an additional or duplicate charge. Payments and tour earnings offset this single balance."
                                values={{ month: billingMonth || t("the billing month") }}
                              />
                            </p>
                          </div>
                        </div>

                        {/* Navigation link to finance ledger */}
                        {(() => {
                          const p = new URLSearchParams();
                          const effectivePartnerId = admin ? (partnerId || detail.partnerCompanyId || "") : "";
                          if (effectivePartnerId) {
                            p.set("partnerId", effectivePartnerId);
                          }
                          if (billingMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(billingMonth)) {
                            p.set("period", "MONTH");
                            p.set("month", billingMonth);
                          }
                          const qs = p.toString();
                          const path = admin ? "/finance" : "/partner/finance";
                          const targetUrl = qs ? `${path}?${qs}` : path;

                          return (
                            <div className="pt-1 flex items-center justify-end">
                              <Link
                                href={targetUrl}
                                onClick={() => setDetail(null)}
                                className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline"
                              >
                                <FileText className="size-3.5" />
                                <span>
                                  <T source="View Monthly Billing Statement" />
                                  {billingMonth && <span className="ms-1 font-mono font-normal opacity-80">({billingMonth})</span>}
                                </span>
                                <ArrowRight className="size-3.5 rtl:rotate-180" />
                              </Link>
                            </div>
                          );
                        })()}

                        {/* Collapsible raw double-entry accounting ledger for audits (admin only) */}
                        {admin && detail.postings && detail.postings.length > 0 && (
                          <details className="pt-2 border-t border-border/50 text-[11px] group">
                            <summary className="cursor-pointer text-muted-foreground/80 hover:text-foreground font-medium select-none flex items-center justify-between">
                              <span><T source="View double-entry journal postings (audit)" /></span>
                              <span className="text-[10px] text-muted-foreground/60 group-open:rotate-180 transition-transform">▼</span>
                            </summary>
                            <div className="mt-2 space-y-1.5 p-2.5 rounded-xl bg-muted/40 border border-border/60">
                              {detail.postings.map((p) => (
                                <div key={p.id} className="flex justify-between items-center text-muted-foreground">
                                  <span className="font-mono text-[10px] uppercase">
                                    {t(
                                      ({
                                        WALLET: "Wallet Balance",
                                        BOOKING_FUNDING: "Booking Funding",
                                        FINANCE_CLEARING: "Finance Clearing",
                                        OFFLINE_CLEARING: "Offline Wire Clearing",
                                        FEE_CLEARING: "Fee Clearing",
                                        FX_CLEARING: "FX Clearing",
                                        RECOVERY: "Recovery Clearing",
                                      } as Record<string, string>)[p.account] ?? p.account
                                    )}
                                  </span>
                                  <span className={cn(
                                    "font-mono font-semibold tabular-nums",
                                    Number(p.signedAmount) < 0 ? "text-rose-600 dark:text-rose-400" : "text-foreground"
                                  )}>
                                    {currency(p.signedAmount, p.currencyCode)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </details>
                        )}
                      </div>
                    );
                  })() : isReversal ? (() => {
                    const originalRef = detail.reference;
                    const originalDate = (detail as Record<string, unknown>)["originalPaymentDate"] as string | undefined;

                    return (
                      <div className="rounded-2xl border border-rose-500/30 bg-rose-500/[0.04] dark:bg-rose-500/[0.07] p-4 sm:p-5 space-y-3.5 shadow-2xs">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2.5">
                            <div className="grid size-8 place-items-center rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400">
                              <RotateCcw className="size-4" />
                            </div>
                            <div>
                              <h4 className="text-xs font-bold uppercase tracking-wider text-rose-900 dark:text-rose-300">
                                <T source="Payment Reversal Notice" />
                              </h4>
                              <p className="text-[11px] text-muted-foreground">
                                <T source="Bank transfer returned by institution · Funds debited from Wallet" />
                              </p>
                            </div>
                          </div>
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 border border-rose-500/25 px-2.5 py-0.5 text-xs font-bold text-rose-700 dark:text-rose-400">
                            <RotateCcw className="size-3" />
                            <T source="Reversed" />
                          </span>
                        </div>

                        {/* Breakdown Table */}
                        <div className="rounded-xl border border-border/70 bg-card p-3.5 space-y-2.5 text-xs">
                          {originalRef && (
                            <div className="flex items-center justify-between text-muted-foreground">
                              <span className="flex items-center gap-2">
                                <span className="size-2 rounded-full bg-rose-500 shrink-0" />
                                <T source="Original Payment Reference" />
                              </span>
                              <span className="font-mono font-bold text-foreground">
                                {originalRef}
                              </span>
                            </div>
                          )}

                          {originalDate && (
                            <div className="flex items-center justify-between text-muted-foreground">
                              <span className="flex items-center gap-2">
                                <span className="size-2 rounded-full bg-muted-foreground/60 shrink-0" />
                                <T source="Original Payment Date" />
                              </span>
                              <span className="font-medium text-foreground">
                                {date(originalDate)}
                              </span>
                            </div>
                          )}

                          <div className="flex items-center justify-between text-muted-foreground">
                            <span className="flex items-center gap-2">
                              <span className="size-2 rounded-full bg-muted-foreground/60 shrink-0" />
                              <T source="Adjustment Reason" />
                            </span>
                            <span className="font-medium text-foreground text-end max-w-[260px]">
                              <T source="Bank return / Recipient institution rejection" />
                            </span>
                          </div>

                          <div className="h-px bg-border/80 my-1" />

                          <div className="flex items-center justify-between pt-0.5">
                            <span className="font-bold text-foreground flex items-center gap-1.5">
                              <Wallet className="size-3.5 text-rose-500" />
                              <T source="Total Debited from Wallet" />
                            </span>
                            <span className="font-mono font-extrabold text-base text-rose-600 dark:text-rose-400">
                              - {currency(rawAmount, currencyCode)}
                            </span>
                          </div>
                        </div>

                        {/* Reassuring Explanatory Callout */}
                        <div className="rounded-xl bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground flex items-start gap-2.5 border border-border/50">
                          <AlertCircle className="size-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                          <span>
                            <T source="A previously credited bank payment was returned by the banking network or receiving institution. The returned funds were debited back from your Wallet balance to maintain ledger integrity. Please review your bank destination details or contact support if you believe this was processed in error." />
                          </span>
                        </div>

                        {/* Collapsible raw double-entry accounting ledger for audits (admin only) */}
                        {admin && detail.postings && detail.postings.length > 0 && (
                          <details className="pt-2 border-t border-border/50 text-[11px] group">
                            <summary className="cursor-pointer text-muted-foreground/80 hover:text-foreground font-medium select-none flex items-center justify-between">
                              <span><T source="View double-entry journal postings (audit)" /></span>
                              <span className="text-[10px] text-muted-foreground/60 group-open:rotate-180 transition-transform">▼</span>
                            </summary>
                            <div className="mt-2 space-y-1.5 p-2.5 rounded-xl bg-muted/40 border border-border/60">
                              {detail.postings.map((p) => (
                                <div key={p.id} className="flex justify-between items-center text-muted-foreground">
                                  <span className="font-mono text-[10px] uppercase">
                                    {t(
                                      ({
                                        WALLET: "Wallet Balance",
                                        BOOKING_FUNDING: "Booking Funding",
                                        FINANCE_CLEARING: "Finance Clearing",
                                        OFFLINE_CLEARING: "Offline Wire Clearing",
                                        FEE_CLEARING: "Fee Clearing",
                                        FX_CLEARING: "FX Clearing",
                                        RECOVERY: "Recovery Clearing",
                                      } as Record<string, string>)[p.account] ?? p.account
                                    )}
                                  </span>
                                  <span className={cn(
                                    "font-mono font-semibold tabular-nums",
                                    Number(p.signedAmount) < 0 ? "text-rose-600 dark:text-rose-400" : "text-foreground"
                                  )}>
                                    {currency(p.signedAmount, p.currencyCode)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </details>
                        )}
                      </div>
                    );
                  })() : isMonthlyCredit ? (() => {
                    const paymentRef = detail.reference;
                    const method = ((detail as Record<string, unknown>)["transferMethod"] as string | undefined) || destinationBank;

                    return (
                      <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/[0.04] dark:bg-emerald-500/[0.07] p-4 sm:p-5 space-y-3.5 shadow-2xs">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2.5">
                            <div className="grid size-8 place-items-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                              <Coins className="size-4" />
                            </div>
                            <div>
                              <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-900 dark:text-emerald-300">
                                <T source="Settlement Payment Receipt" />
                              </h4>
                              <p className="text-[11px] text-muted-foreground">
                                <T source="Verified financial settlement payment credited to Wallet" />
                              </p>
                            </div>
                          </div>
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/25 px-2.5 py-0.5 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="size-3" />
                            <T source="Settled" />
                          </span>
                        </div>

                        {/* Breakdown Table */}
                        <div className="rounded-xl border border-border/70 bg-card p-3.5 space-y-2.5 text-xs">
                          {paymentRef && (
                            <div className="flex items-center justify-between text-muted-foreground">
                              <span className="flex items-center gap-2">
                                <span className="size-2 rounded-full bg-emerald-500 shrink-0" />
                                <T source="Clearing Reference" />
                              </span>
                              <span className="font-mono font-bold text-foreground">
                                {paymentRef}
                              </span>
                            </div>
                          )}

                          <div className="flex items-center justify-between text-muted-foreground">
                            <span className="flex items-center gap-2">
                              <span className="size-2 rounded-full bg-muted-foreground/60 shrink-0" />
                              <T source="Settlement Channel" />
                            </span>
                            <span className="font-medium text-foreground">
                              {method || <T source="Platform Direct Settlement / Bank Wire" />}
                            </span>
                          </div>

                          <div className="flex items-center justify-between text-muted-foreground">
                            <span className="flex items-center gap-2">
                              <span className="size-2 rounded-full bg-muted-foreground/60 shrink-0" />
                              <T source="Settlement Status" />
                            </span>
                            <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                              <T source="Verified & Cleared" />
                            </span>
                          </div>

                          <div className="h-px bg-border/80 my-1" />

                          <div className="flex items-center justify-between pt-0.5">
                            <span className="font-bold text-foreground flex items-center gap-1.5">
                              <Wallet className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                              <T source="Net Credited to Wallet" />
                            </span>
                            <span className="font-mono font-extrabold text-base text-emerald-600 dark:text-emerald-400">
                              + {currency(rawAmount, currencyCode)}
                            </span>
                          </div>
                        </div>

                        {/* Reassuring Explanatory Callout */}
                        <div className="rounded-xl bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground flex items-start gap-2.5 border border-border/50">
                          <Info className="size-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                          <span>
                            <T source="This verified payment was deposited into your Wallet via the monthly financial settlement cycle. The balance is fully available immediately for new bookings, fees, or payouts." />
                          </span>
                        </div>

                        {/* Quick Navigation Link to Finance Ledger */}
                        {(() => {
                          const p = new URLSearchParams();
                          const effectivePartnerId = admin ? (partnerId || detail.partnerCompanyId || "") : "";
                          if (effectivePartnerId) {
                            p.set("partnerId", effectivePartnerId);
                          }
                          const paymentDateStr = typeof (detail as Record<string, unknown>)["paymentDate"] === "string" ? String((detail as Record<string, unknown>)["paymentDate"]) : null;
                          const creditMonth = (paymentDateStr ? paymentDateStr.slice(0, 7) : null) || (detail.createdAt ? detail.createdAt.slice(0, 7) : "");
                          if (creditMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(creditMonth)) {
                            p.set("period", "MONTH");
                            p.set("month", creditMonth);
                          }
                          const qs = p.toString();
                          const path = admin ? "/finance" : "/partner/finance";
                          const targetUrl = qs ? `${path}?${qs}` : path;

                          return (
                            <div className="pt-1 flex items-center justify-end">
                              <Link
                                href={targetUrl}
                                onClick={() => setDetail(null)}
                                className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline"
                              >
                                <span>
                                  <T source="View Monthly Financial Ledger & Statements" />
                                  {creditMonth && <span className="ms-1 font-mono font-normal opacity-80">({creditMonth})</span>}
                                </span>
                                <ArrowRight className="size-3.5 rtl:rotate-180" />
                              </Link>
                            </div>
                          );
                        })()}

                        {/* Collapsible raw double-entry accounting ledger for audits (admin only) */}
                        {admin && detail.postings && detail.postings.length > 0 && (
                          <details className="pt-2 border-t border-border/50 text-[11px] group">
                            <summary className="cursor-pointer text-muted-foreground/80 hover:text-foreground font-medium select-none flex items-center justify-between">
                              <span><T source="View double-entry journal postings (audit)" /></span>
                              <span className="text-[10px] text-muted-foreground/60 group-open:rotate-180 transition-transform">▼</span>
                            </summary>
                            <div className="mt-2 space-y-1.5 p-2.5 rounded-xl bg-muted/40 border border-border/60">
                              {detail.postings.map((p) => (
                                <div key={p.id} className="flex justify-between items-center text-muted-foreground">
                                  <span className="font-mono text-[10px] uppercase">
                                    {t(
                                      ({
                                        WALLET: "Wallet Balance",
                                        BOOKING_FUNDING: "Booking Funding",
                                        FINANCE_CLEARING: "Finance Clearing",
                                        OFFLINE_CLEARING: "Offline Wire Clearing",
                                        FEE_CLEARING: "Fee Clearing",
                                        FX_CLEARING: "FX Clearing",
                                        RECOVERY: "Recovery Clearing",
                                      } as Record<string, string>)[p.account] ?? p.account
                                    )}
                                  </span>
                                  <span className={cn(
                                    "font-mono font-semibold tabular-nums",
                                    Number(p.signedAmount) < 0 ? "text-rose-600 dark:text-rose-400" : "text-foreground"
                                  )}>
                                    {currency(p.signedAmount, p.currencyCode)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </details>
                        )}
                      </div>
                    );
                  })() : isTopUp ? (() => {
                    const rev = ((detail.review || detail.details) as Record<string, unknown> | undefined) || {};
                    const fee = rev['fee'] ? String(rev['fee']) : feeAmount;
                    const grossForeign = (detail.amount && Number(detail.amount) > 0 && detailCurrency !== 'USD') ? detail.amount : (rev['gross'] ? String(rev['gross']) : null);
                    const unitsPerUsd = (typeof rev['unitsPerUsd'] === 'string' ? (rev['unitsPerUsd'] as string) : null) ?? ((detail.details as Record<string, unknown> | undefined)?.['rate'] as string | undefined);
                    const creditedUsd = topUpCreditedUsd || rawAmount;
                    const paymentMethod = detail.method?.name || ((detail.details as Record<string, unknown> | undefined)?.['bankName'] as string | undefined) || t('Bank Wire Transfer');

                    return (
                      <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/[0.04] dark:bg-emerald-500/[0.07] p-4 sm:p-5 space-y-3.5 shadow-2xs">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2.5">
                            <div className="grid size-8 place-items-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                              <Landmark className="size-4" />
                            </div>
                            <div>
                              <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-900 dark:text-emerald-300">
                                <T source="Bank Deposit Confirmation" />
                              </h4>
                              <p className="text-[11px] text-muted-foreground">
                                <T source="Verified funds deposited into your Wallet balance" />
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 text-xs">
                            <span className="size-2 rounded-full bg-emerald-500 shrink-0" />
                            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                              {isApproved ? t('Verified & Credited') : isPending ? t('Pending Review') : t('Deposit Logged')}
                            </span>
                          </div>
                        </div>

                        <div className="rounded-xl bg-card/90 border border-border/80 p-3.5 space-y-2.5 text-xs">
                          <div className="flex items-center justify-between text-muted-foreground">
                            <span><T source="Deposit Method" /></span>
                            <span className="font-semibold text-foreground">{paymentMethod}</span>
                          </div>

                          {grossForeign && detailCurrency && detailCurrency !== 'USD' && (
                            <div className="flex items-center justify-between text-muted-foreground pt-1.5 border-t border-border/40">
                              <span><T source="Foreign Currency Received" /></span>
                              <span className="font-mono font-bold text-foreground">
                                {currency(grossForeign, detailCurrency)}
                              </span>
                            </div>
                          )}

                          {unitsPerUsd && (
                            <div className="flex items-center justify-between text-muted-foreground pt-1.5 border-t border-border/40">
                              <span><T source="Exchange Rate Applied" /></span>
                              <span className="font-mono font-medium text-foreground">
                                <T source={"1 USD = {rate} {currency}"} values={{ rate: unitsPerUsd, currency: detailCurrency || "USD" }} />
                              </span>
                            </div>
                          )}

                          {fee && Number(fee) > 0 ? (
                            <div className="flex items-center justify-between text-muted-foreground pt-1.5 border-t border-border/40">
                              <span><T source="Processing / Gateway Fee" /></span>
                              <span className="font-mono font-medium text-rose-600 dark:text-rose-400">
                                - {currency(fee, 'USD')}
                              </span>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between text-muted-foreground pt-1.5 border-t border-border/40">
                              <span><T source="Processing / Gateway Fee" /></span>
                              <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                                <T source="Zero Gateway Fee" />
                              </span>
                            </div>
                          )}

                          <div className="h-px bg-border/80 my-1" />

                          <div className="flex items-center justify-between pt-0.5">
                            <span className="font-bold text-foreground flex items-center gap-1.5">
                              <Wallet className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                              <T source="Net Deposited to Wallet" />
                            </span>
                            <span className="font-mono font-extrabold text-base text-emerald-600 dark:text-emerald-400">
                              + {currency(creditedUsd, 'USD')}
                            </span>
                          </div>
                        </div>

                        {/* Explanatory Callout */}
                        <div className="rounded-xl bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground flex items-start gap-2.5 border border-border/50">
                          <Info className="size-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                          <span>
                            {isApproved
                              ? t('These funds have been verified and added to your active Wallet balance. They are immediately available for tour booking payments, fees, or withdrawals.')
                              : isPending
                              ? t('Your bank deposit proof is being verified by platform accounting. Funds will be credited to your available balance upon approval.')
                              : t('Deposit record on file.')}
                          </span>
                        </div>

                        {/* Admin Journal Postings */}
                        {admin && detail.postings && detail.postings.length > 0 && (
                          <details className="pt-2 border-t border-border/50 text-[11px] group">
                            <summary className="cursor-pointer text-muted-foreground/80 hover:text-foreground font-medium select-none flex items-center justify-between">
                              <span><T source="View double-entry journal postings (audit)" /></span>
                              <span className="text-[10px] text-muted-foreground/60 group-open:rotate-180 transition-transform">▼</span>
                            </summary>
                            <div className="mt-2 space-y-1.5 p-2.5 rounded-xl bg-muted/40 border border-border/60">
                              {detail.postings.map((p) => (
                                <div key={p.id} className="flex justify-between items-center text-muted-foreground">
                                  <span className="font-mono text-[10px] uppercase">
                                    {t(
                                      ({
                                        WALLET: 'Wallet Balance',
                                        BOOKING_FUNDING: 'Booking Funding',
                                        FINANCE_CLEARING: 'Finance Clearing',
                                        OFFLINE_CLEARING: 'Offline Wire Clearing',
                                        FEE_CLEARING: 'Fee Clearing',
                                        FX_CLEARING: 'FX Clearing',
                                        RECOVERY: 'Recovery Clearing',
                                      } as Record<string, string>)[p.account] ?? p.account
                                    )}
                                  </span>
                                  <span className={cn(
                                    'font-mono font-semibold tabular-nums',
                                    Number(p.signedAmount) < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'
                                  )}>
                                    {currency(p.signedAmount, p.currencyCode)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </details>
                        )}
                      </div>
                    );
                  })() : isPayout ? (() => {
                    const wireFeeDeducted = detail.attempt?.feeDeducted ?? (typeof (detail.details as Record<string, unknown> | undefined)?.['feeDeducted'] === 'string' ? ((detail.details as Record<string, unknown> | undefined)?.['feeDeducted'] as string) : null);
                    const wireFeeReason = detail.attempt?.feeReason ?? (typeof (detail.details as Record<string, unknown> | undefined)?.['feeReason'] === 'string' ? ((detail.details as Record<string, unknown> | undefined)?.['feeReason'] as string) : null);
                    const grossDebited = detail.sourceAmount || rawAmount;
                    const netPaidToBank = detail.attempt?.paidAmount || detail.payoutAmount || rawAmount;
                    const paidCurrency = detail.attempt?.paidCurrency || detail.payoutCurrency || detail.sourceCurrency || 'USD';
                    const sourceCurrency = detail.sourceCurrency || 'USD';
                    const extRef = detail.attempt?.externalReference;

                    return (
                      <div className="rounded-2xl border border-rose-500/30 bg-rose-500/[0.03] dark:bg-rose-500/[0.06] p-4 sm:p-5 space-y-3.5 shadow-2xs">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2.5">
                            <div className="grid size-8 place-items-center rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400">
                              <Landmark className="size-4" />
                            </div>
                            <div>
                              <h4 className="text-xs font-bold uppercase tracking-wider text-rose-900 dark:text-rose-300">
                                <T source="Bank Withdrawal Summary" />
                              </h4>
                              <p className="text-[11px] text-muted-foreground">
                                <T source="Funds transferred from Wallet to partner bank account" />
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 text-xs">
                            <span className={cn(
                              'size-2 rounded-full shrink-0',
                              detail.status === 'PAID' ? 'bg-emerald-500' : isPending ? 'bg-amber-500' : 'bg-rose-500'
                            )} />
                            <span className={cn(
                              'font-semibold',
                              detail.status === 'PAID' ? 'text-emerald-700 dark:text-emerald-400' : isPending ? 'text-amber-700 dark:text-amber-400' : 'text-rose-700 dark:text-rose-400'
                            )}>
                              {detail.status === 'PAID' ? t('Paid & Transferred') : isPending ? t('Processing Payout') : t('Withdrawal Status')}
                            </span>
                          </div>
                        </div>

                        <div className="rounded-xl bg-card/90 border border-border/80 p-3.5 space-y-2.5 text-xs">
                          {destinationBank && (
                            <div className="flex items-center justify-between text-muted-foreground">
                              <span><T source="Bank Destination / Rail" /></span>
                              <span className="font-semibold text-foreground">{destinationBank}</span>
                            </div>
                          )}

                          {extRef && (
                            <div className="flex items-center justify-between text-muted-foreground pt-1.5 border-t border-border/40">
                              <span><T source="Bank Wire Reference" /></span>
                              <span className="font-mono font-medium text-foreground">{extRef}</span>
                            </div>
                          )}

                          <div className="flex items-center justify-between text-muted-foreground pt-1.5 border-t border-border/40">
                            <span><T source="Funding Source" /></span>
                            <span className="font-medium text-foreground">
                              {detail.fundingSource === 'WALLET' ? t('Wallet balance') : t('Eligible Finance credit')}
                            </span>
                          </div>

                          <div className="flex items-center justify-between text-muted-foreground pt-1.5 border-t border-border/40">
                            <span><T source="Gross Debited" /></span>
                            <span className="font-mono font-bold text-rose-600 dark:text-rose-400">
                              - {currency(grossDebited, sourceCurrency)}
                            </span>
                          </div>

                          {((wireFeeDeducted && Number(wireFeeDeducted) > 0) || (detail.feeAmount && Number(detail.feeAmount) > 0)) && (
                            <div className="flex items-center justify-between text-muted-foreground pt-1.5 border-t border-border/40">
                              <span className="flex items-center gap-1">
                                <T source="Deducted Bank Wire Fee" />
                                {wireFeeReason && <span className="text-[10px] text-muted-foreground/75">({wireFeeReason})</span>}
                              </span>
                              <span className="font-mono font-semibold text-rose-600 dark:text-rose-400">
                                - {currency(wireFeeDeducted || detail.feeAmount || '0', paidCurrency)}
                              </span>
                            </div>
                          )}

                          <div className="h-px bg-border/80 my-1" />

                          <div className="flex items-center justify-between pt-0.5">
                            <span className="font-bold text-foreground flex items-center gap-1.5">
                              <Landmark className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                              <T source="Net Transferred to Bank" />
                            </span>
                            <span className="font-mono font-extrabold text-base text-emerald-700 dark:text-emerald-400">
                              {currency(netPaidToBank, paidCurrency)}
                            </span>
                          </div>
                        </div>

                        {/* Explanatory Callout */}
                        <div className="rounded-xl bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground flex items-start gap-2.5 border border-border/50">
                          <Info className="size-4 text-primary shrink-0 mt-0.5" />
                          <span>
                            {detail.status === 'PAID'
                              ? t('Funds have been sent via bank wire to your registered banking destination. Bank clearing typically completes within 1–3 business days depending on interbank rails.')
                              : t('This withdrawal request has been received and is currently being processed by the platform treasury team.')}
                          </span>
                        </div>

                        {/* Admin Journal Postings */}
                        {admin && detail.postings && detail.postings.length > 0 && (
                          <details className="pt-2 border-t border-border/50 text-[11px] group">
                            <summary className="cursor-pointer text-muted-foreground/80 hover:text-foreground font-medium select-none flex items-center justify-between">
                              <span><T source="View double-entry journal postings (audit)" /></span>
                              <span className="text-[10px] text-muted-foreground/60 group-open:rotate-180 transition-transform">▼</span>
                            </summary>
                            <div className="mt-2 space-y-1.5 p-2.5 rounded-xl bg-muted/40 border border-border/60">
                              {detail.postings.map((p) => (
                                <div key={p.id} className="flex justify-between items-center text-muted-foreground">
                                  <span className="font-mono text-[10px] uppercase">
                                    {t(
                                      ({
                                        WALLET: 'Wallet Balance',
                                        BOOKING_FUNDING: 'Booking Funding',
                                        FINANCE_CLEARING: 'Finance Clearing',
                                        OFFLINE_CLEARING: 'Offline Wire Clearing',
                                        FEE_CLEARING: 'Fee Clearing',
                                        FX_CLEARING: 'FX Clearing',
                                        RECOVERY: 'Recovery Clearing',
                                      } as Record<string, string>)[p.account] ?? p.account
                                    )}
                                  </span>
                                  <span className={cn(
                                    'font-mono font-semibold tabular-nums',
                                    Number(p.signedAmount) < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'
                                  )}>
                                    {currency(p.signedAmount, p.currencyCode)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </details>
                        )}
                      </div>
                    );
                  })() : isDeduction ? (() => {
                    return (
                      <div className={cn(
                        'rounded-2xl border p-4 sm:p-5 space-y-3.5 shadow-2xs',
                        detail.status === 'AWAITING_PARTNER_CONFIRMATION'
                          ? 'border-amber-500/35 bg-amber-500/[0.04]'
                          : detail.status === 'REJECTED'
                          ? 'border-rose-500/35 bg-rose-500/[0.04]'
                          : 'border-border/80 bg-card'
                      )}>
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2.5">
                            <div className={cn(
                              'grid size-8 place-items-center rounded-xl',
                              detail.status === 'AWAITING_PARTNER_CONFIRMATION'
                                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                                : detail.status === 'REJECTED'
                                ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                : 'bg-primary/10 text-primary'
                            )}>
                              <ShieldAlert className="size-4" />
                            </div>
                            <div>
                              <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
                                <T source="Administrative Balance Deduction" />
                              </h4>
                              <p className="text-[11px] text-muted-foreground">
                                <T source="Balance adjustment by platform administration" />
                              </p>
                            </div>
                          </div>
                          <span className={cn(
                            'text-[10px] font-bold px-2 py-0.5 rounded-full border',
                            detail.status === 'AWAITING_PARTNER_CONFIRMATION'
                              ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/25'
                              : detail.status === 'REJECTED'
                              ? 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/25'
                              : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'
                          )}>
                            {detail.status === 'AWAITING_PARTNER_CONFIRMATION'
                              ? t('Awaiting Partner Confirmation')
                              : detail.status === 'REJECTED'
                              ? t('Declined by Partner')
                              : t('Approved & Deducted')}
                          </span>
                        </div>

                        <div className="rounded-xl bg-background/80 border border-border/80 p-3.5 space-y-2.5 text-xs">
                          <div className="flex items-center justify-between text-muted-foreground">
                            <span><T source="Requested Amount" /></span>
                            <span className="font-mono font-bold text-rose-600 dark:text-rose-400">
                              - {currency(rawAmount, currencyCode)}
                            </span>
                          </div>

                          {detail.createdAt && (
                            <div className="flex items-center justify-between text-muted-foreground pt-1.5 border-t border-border/40">
                              <span><T source="Request Date" /></span>
                              <span className="font-medium text-foreground">{date(detail.createdAt)}</span>
                            </div>
                          )}

                          {/* Administration Reason Box */}
                          <div className="flex flex-col gap-1 rounded-xl bg-muted/40 p-3 border border-border/60 mt-1">
                            <span className="text-muted-foreground font-semibold flex items-center gap-1.5 text-[11px] uppercase tracking-wider">
                              <FileText className="size-3.5 text-primary" />
                              <T source="Reason Provided by Administration" />
                            </span>
                            <p className="font-medium text-foreground text-xs leading-relaxed">
                              {detail.reason || <span className="italic text-muted-foreground"><T source="No reason provided" /></span>}
                            </p>
                          </div>

                          {/* Partner Decline Reason Box if rejected */}
                          {detail.declineReason && (
                            <div className="flex flex-col gap-1 rounded-xl bg-rose-500/10 p-3 border border-rose-500/25 text-rose-800 dark:text-rose-300">
                              <span className="font-semibold flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-rose-600 dark:text-rose-400">
                                <X className="size-3.5" />
                                <T source="Partner Decline Reason:" />
                              </span>
                              <p className="font-medium text-xs leading-relaxed">
                                {detail.declineReason}
                              </p>
                            </div>
                          )}

                          {detail.partnerConfirmedAt && (
                            <div className="flex justify-between items-center text-xs text-muted-foreground pt-1.5 border-t border-border/40">
                              <span><T source="Partner Confirmed At:" /></span>
                              <span className="font-medium text-foreground">{date(detail.partnerConfirmedAt)}</span>
                            </div>
                          )}
                        </div>

                        {/* Decline Form inline if partner clicked Decline */}
                        {showDeclineForm && (
                          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 space-y-2.5">
                            <div className="flex items-center gap-1.5 text-rose-600 dark:text-rose-400 font-bold text-xs uppercase tracking-wider">
                              <AlertTriangle className="size-3.5" />
                              <T source="Provide Reason for Declining Deduction" />
                            </div>
                            <p className="text-[11px] text-muted-foreground">
                              <T source="State clearly why this balance deduction is not accepted. This will be sent directly to platform administration." />
                            </p>
                            <div className="space-y-1">
                              <textarea
                                rows={3}
                                value={declineReason}
                                onChange={(e) => setDeclineReason(e.target.value)}
                                placeholder={t('Enter mandatory reason for declining (e.g. Booking fee already credited or dispute in progress)...')}
                                className="w-full text-xs rounded-lg border border-border/80 bg-background p-2.5 focus:outline-hidden focus:ring-2 focus:ring-rose-500/40 resize-none font-sans"
                              />
                              <p className="text-[10px] text-muted-foreground">
                                <T source="Minimum 3 characters required." />
                              </p>
                            </div>
                          </div>
                        )}

                        {/* Explanatory Callout */}
                        <div className="rounded-xl bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground flex items-start gap-2.5 border border-border/50">
                          <Info className="size-4 text-primary shrink-0 mt-0.5" />
                          <span>
                            {detail.status === 'AWAITING_PARTNER_CONFIRMATION'
                              ? t('Platform administration has requested this balance deduction. You can review the reason above and either approve or decline this adjustment.')
                              : detail.status === 'REJECTED'
                              ? t('You declined this balance deduction. The funds were not debited from your wallet, and administration has been notified.')
                              : t('This balance deduction was approved and deducted from your available Wallet balance.')}
                          </span>
                        </div>
                      </div>
                    );
                  })() : isReservation ? (() => {
                    const isReleased = detail.status === 'RELEASED';
                    const isCaptured = detail.status === 'CAPTURED';
                    const originalAmount = detail.originalReservedAmount || rawAmount;
                    const releasedAmount = detail.amount || rawAmount;

                    return (
                      <div className="rounded-2xl border border-amber-500/30 bg-amber-500/[0.04] dark:bg-amber-500/[0.07] p-4 sm:p-5 space-y-3.5 shadow-2xs">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2.5">
                            <div className="grid size-8 place-items-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
                              <Lock className="size-4" />
                            </div>
                            <div>
                              <h4 className="text-xs font-bold uppercase tracking-wider text-amber-900 dark:text-amber-300">
                                <T source="Booking Funds Reservation" />
                              </h4>
                              <p className="text-[11px] text-muted-foreground">
                                <T source="Temporary balance hold to secure tour booking" />
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 text-xs">
                            <span className={cn(
                              'size-2 rounded-full shrink-0',
                              isReleased ? 'bg-slate-400' : isCaptured ? 'bg-blue-500' : 'bg-amber-500'
                            )} />
                            <span className={cn(
                              'font-semibold',
                              isReleased ? 'text-slate-600 dark:text-slate-400' : isCaptured ? 'text-blue-700 dark:text-blue-400' : 'text-amber-700 dark:text-amber-400'
                            )}>
                              {isReleased ? t('Hold Released') : isCaptured ? t('Hold Applied') : t('Hold Active')}
                            </span>
                          </div>
                        </div>

                        <div className="rounded-xl bg-card/90 border border-border/80 p-3.5 space-y-2.5 text-xs">
                          <div className="flex items-center justify-between text-muted-foreground">
                            <span><T source="Originally Reserved" /></span>
                            <span className="font-mono font-bold text-foreground">
                              {currency(originalAmount, currencyCode)}
                            </span>
                          </div>

                          {isReleased && (
                            <>
                              <div className="flex items-center justify-between text-muted-foreground pt-1.5 border-t border-border/40">
                                <span><T source="Released Back to Wallet" /></span>
                                <span className="font-mono font-extrabold text-emerald-700 dark:text-emerald-400">
                                  + {currency(releasedAmount, currencyCode)}
                                </span>
                              </div>
                              {detail.releaseReason && (
                                <div className="flex items-center justify-between text-muted-foreground pt-1.5 border-t border-border/40">
                                  <span><T source="Release Reason" /></span>
                                  <span className="font-medium text-foreground text-end max-w-[240px]">
                                    {detail.releaseReason}
                                  </span>
                                </div>
                              )}
                              {detail.releasedAt && (
                                <div className="flex items-center justify-between text-muted-foreground pt-1.5 border-t border-border/40">
                                  <span><T source="Released At" /></span>
                                  <span className="font-mono text-muted-foreground">{date(detail.releasedAt)}</span>
                                </div>
                              )}
                            </>
                          )}

                          {isCaptured && (
                            <div className="flex items-center justify-between text-muted-foreground pt-1.5 border-t border-border/40">
                              <span><T source="Captured for Tour Settlement" /></span>
                              <span className="font-mono font-semibold text-blue-700 dark:text-blue-400">
                                {currency(rawAmount, currencyCode)}
                              </span>
                            </div>
                          )}

                          <div className="h-px bg-border/80 my-1" />

                          <div className="flex items-center justify-between pt-0.5">
                            <span className="font-bold text-foreground flex items-center gap-1.5">
                              <Lock className="size-3.5 text-amber-600 dark:text-amber-400" />
                              <T source="Current Hold Impact" />
                            </span>
                            <span className={cn(
                              'font-mono font-extrabold text-base',
                              isReleased ? 'text-muted-foreground line-through opacity-75' : 'text-amber-700 dark:text-amber-400'
                            )}>
                              {isReleased ? currency('0', currencyCode) : currency(originalAmount, currencyCode)}
                            </span>
                          </div>
                        </div>

                        {/* Explanatory Callout */}
                        <div className="rounded-xl bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground flex items-start gap-2.5 border border-border/50">
                          <Info className="size-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                          <span>
                            {isReleased
                              ? t('This hold has been released in full back to your available Wallet balance. The funds are immediately accessible.')
                              : isCaptured
                              ? t('This hold was captured and applied towards the wholesale settlement of the completed tour.')
                              : t('Reserved funds are temporarily held from your available balance to secure confirmed tour bookings. If a booking is cancelled or amended, the held amount is automatically released back to your available balance.')}
                          </span>
                        </div>

                        {/* Reservation Timeline if events exist */}
                        {detail.events && detail.events.length > 0 && (
                          <details className="pt-2 border-t border-border/50 text-[11px] group">
                            <summary className="cursor-pointer text-muted-foreground/80 hover:text-foreground font-medium select-none flex items-center justify-between">
                              <span><T source="View reservation history timeline" /> ({detail.events.length})</span>
                              <span className="text-[10px] text-muted-foreground/60 group-open:rotate-180 transition-transform">▼</span>
                            </summary>
                            <div className="mt-2 space-y-2 p-2.5 rounded-xl bg-muted/40 border border-border/60">
                              {detail.events.map((e) => (
                                <div key={e.id} className="flex flex-col gap-0.5 border-b border-border/30 last:border-0 pb-1.5 last:pb-0">
                                  <div className="flex justify-between items-center text-xs">
                                    <span className="font-bold text-foreground">
                                      {e.action === 'RESERVE'
                                        ? t('Hold Placed')
                                        : e.action === 'RELEASE'
                                        ? t('Hold Released')
                                        : e.action === 'CAPTURE'
                                        ? t('Hold Captured')
                                        : t('Hold Adjusted')}
                                    </span>
                                    <span className="font-mono text-[10px] text-muted-foreground">{date(e.createdAt)}</span>
                                  </div>
                                  <div className="flex justify-between items-center text-muted-foreground text-[11px]">
                                    <span>{e.reason}</span>
                                    <span className="font-mono font-semibold">
                                      {currency(e.beforeAmount, currencyCode)} → {currency(e.afterAmount, currencyCode)}
                                    </span>
                                  </div>
                                  {e.actorName && (
                                    <span className="text-[10px] text-muted-foreground/70">
                                      <T source="Actor:" /> {e.actorName}
                                    </span>
                                  )}
                                </div>
                              ))}
                            </div>
                          </details>
                        )}
                      </div>
                    );
                  })() : isRecovery ? (() => {
                    return (
                      <div className="rounded-2xl border border-blue-500/30 bg-blue-500/[0.04] dark:bg-blue-500/[0.07] p-4 sm:p-5 space-y-3.5 shadow-2xs">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2.5">
                            <div className="grid size-8 place-items-center rounded-xl bg-blue-500/15 text-blue-600 dark:text-blue-400">
                              <RotateCcw className="size-4" />
                            </div>
                            <div>
                              <h4 className="text-xs font-bold uppercase tracking-wider text-blue-900 dark:text-blue-300">
                                <T source="Negative Balance Recovery" />
                              </h4>
                              <p className="text-[11px] text-muted-foreground">
                                <T source="Automatic settlement of past account deficit" />
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 text-xs">
                            <span className="size-2 rounded-full bg-blue-500 shrink-0" />
                            <span className="font-semibold text-blue-700 dark:text-blue-400">
                              <T source="Deficit Recovery" />
                            </span>
                          </div>
                        </div>

                        <div className="rounded-xl bg-card/90 border border-border/80 p-3.5 space-y-2.5 text-xs">
                          <div className="flex items-center justify-between text-muted-foreground">
                            <span><T source="Recovery Source" /></span>
                            <span className="font-medium text-foreground">
                              {detail.fundingSource || t('Incoming Tour Profits & Deposits')}
                            </span>
                          </div>

                          <div className="flex items-center justify-between text-muted-foreground pt-1.5 border-t border-border/40">
                            <span><T source="Effective Date" /></span>
                            <span className="font-medium text-foreground">{date(detail.createdAt)}</span>
                          </div>

                          <div className="h-px bg-border/80 my-1" />

                          <div className="flex items-center justify-between pt-0.5">
                            <span className="font-bold text-foreground flex items-center gap-1.5">
                              <RotateCcw className="size-3.5 text-blue-600 dark:text-blue-400" />
                              <T source="Amount Settled" />
                            </span>
                            <span className="font-mono font-extrabold text-base text-blue-700 dark:text-blue-400">
                              - {currency(rawAmount, currencyCode)}
                            </span>
                          </div>
                        </div>

                        {/* Explanatory Callout */}
                        <div className="rounded-xl bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground flex items-start gap-2.5 border border-border/50">
                          <Info className="size-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                          <span>
                            <T source="When an account balance enters negative territory, incoming earnings and top-ups are automatically allocated to offset the deficit until the balance is fully restored to positive." />
                          </span>
                        </div>
                      </div>
                    );
                  })() : isAudit ? (() => {
                    const auditDetails = (detail.details as Record<string, unknown> | undefined) || {};
                    const bodyText = (auditDetails["body"] as string | undefined) || detail.reason || "";
                    const statusText = (auditDetails["status"] as string | undefined);
                    const cleanDetailNote = bodyText ? humanizeNoteText(bodyText, t) : "";

                    return (
                      <div className="rounded-2xl border border-slate-500/30 bg-slate-500/[0.04] dark:bg-slate-500/[0.07] p-4 sm:p-5 space-y-3.5 shadow-2xs">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2.5">
                            <div className="grid size-8 place-items-center rounded-xl bg-slate-500/15 text-slate-700 dark:text-slate-300">
                              <ShieldCheck className="size-4" />
                            </div>
                            <div>
                              <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
                                <T source="Security & System Audit Log" />
                              </h4>
                              <p className="text-[11px] text-muted-foreground">
                                <T source="Non-financial platform verification & compliance record" />
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 text-xs">
                            <span className="size-2 rounded-full bg-slate-500 shrink-0" />
                            <span className="font-semibold text-slate-700 dark:text-slate-300">
                              <T source="Verified Audit" />
                            </span>
                          </div>
                        </div>

                        <div className="rounded-xl bg-card/90 border border-border/80 p-3.5 space-y-2.5 text-xs">
                          <div className="flex items-center justify-between text-muted-foreground">
                            <span><T source="Event Type" /></span>
                            <span className="font-medium text-foreground">{title}</span>
                          </div>

                          {statusText && (
                            <div className="flex items-center justify-between text-muted-foreground pt-1.5 border-t border-border/40">
                              <span><T source="New Authorization Status" /></span>
                              <span className="font-mono font-bold text-foreground">
                                {statusText}
                              </span>
                            </div>
                          )}

                          <div className="flex items-center justify-between text-muted-foreground pt-1.5 border-t border-border/40">
                            <span><T source="Logged At" /></span>
                            <span className="font-medium text-foreground">{date(detail.createdAt)}</span>
                          </div>

                          {cleanDetailNote && (
                            <div className="flex flex-col gap-1 rounded-xl bg-muted/40 p-3 border border-border/60 mt-1">
                              <span className="text-muted-foreground font-semibold flex items-center gap-1.5 text-[11px] uppercase tracking-wider">
                                <FileText className="size-3.5 text-primary" />
                                <T source="Audit Log Details" />
                              </span>
                              <p className="font-medium text-foreground text-xs leading-relaxed">
                                {cleanDetailNote}
                              </p>
                            </div>
                          )}

                          <div className="h-px bg-border/80 my-1" />

                          <div className="flex items-center justify-between pt-0.5">
                            <span className="font-bold text-foreground flex items-center gap-1.5">
                              <Wallet className="size-3.5 text-slate-500" />
                              <T source="Wallet Balance Movement" />
                            </span>
                            <span className="font-mono font-bold text-sm text-muted-foreground">
                              $0.00
                            </span>
                          </div>
                        </div>

                        {/* Explanatory Callout */}
                        <div className="rounded-xl bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground flex items-start gap-2.5 border border-border/50">
                          <Info className="size-4 text-slate-600 dark:text-slate-400 shrink-0 mt-0.5" />
                          <span>
                            <T source="This is an automated compliance and audit verification record. It does not affect your available wallet funds or financial ledger." />
                          </span>
                        </div>
                      </div>
                    );
                  })() : (
                    <div className="rounded-2xl border border-border/80 bg-card p-4 space-y-2.5">
                      <p className="font-bold text-xs uppercase tracking-wider text-muted-foreground">
                        <T source="Financial Impact" />
                      </p>

                      <div className="space-y-2">
                        {/* Net Wallet Movement */}
                        <div className="flex items-center justify-between">
                          <span className="text-muted-foreground flex items-center gap-1.5 font-medium">
                            <Wallet className="size-3.5 text-primary" />
                            {isPending && isCredit
                              ? t("Amount to be Credited Upon Approval")
                              : isPending && isDebit
                              ? t("Amount to be Deducted Upon Completion")
                              : isCredit
                              ? t("Net Credited to Wallet")
                              : isDebit
                              ? t("Net Debited from Wallet")
                              : t("Net Impact")}
                          </span>
                          <span className={cn(
                            "font-bold font-mono text-sm tabular-nums",
                            isPending
                              ? "text-amber-600 dark:text-amber-400"
                              : isCredit
                              ? "text-emerald-700 dark:text-emerald-400"
                              : isDebit
                              ? "text-rose-600 dark:text-rose-400"
                              : "text-foreground"
                          )}>
                            {displaySignedAmount}
                          </span>
                        </div>

                        {/* Explicit Posted Balance Status when Pending */}
                        {isPending && (
                          <div className="flex items-center justify-between pt-1.5 border-t border-border/40 text-[11px]">
                            <span className="text-muted-foreground flex items-center gap-1.5">
                              <Clock className="size-3 text-amber-500" />
                              <T source="Posted Ledger Balance Impact" />
                            </span>
                            <span className="font-mono text-muted-foreground font-semibold">
                              <LocalizedCode value={currency("0", "USD")} />{" "}
                              <span className="text-[10px] opacity-80">(<T source="Awaiting Approval" />)</span>
                            </span>
                          </div>
                        )}

                        {/* Top-Up Bank Deposit Received when foreign currency */}
                        {isTopUp && detail.currencyCode && detail.currencyCode !== "USD" && (
                          <div className="flex items-center justify-between pt-1.5 border-t border-border/40 text-[11px]">
                            <span className="text-muted-foreground flex items-center gap-1.5">
                              <Landmark className="size-3.5 text-muted-foreground" />
                              <T source="Verified Bank Deposit Received" />
                            </span>
                            <span className="font-mono font-semibold text-foreground">
                              {currency(detail.amount, detail.currencyCode)}
                            </span>
                          </div>
                        )}

                        {/* Fee if applicable */}
                        {feeAmount && (
                          <div className="flex items-center justify-between pt-1.5 border-t border-border/40">
                            <span className="text-muted-foreground">{t("Processing / Gateway Fee")}</span>
                            <span className="font-mono text-muted-foreground font-semibold tabular-nums">
                              {currency(feeAmount, currencyCode)}
                            </span>
                          </div>
                        )}

                        {/* Bank / Destination */}
                        {destinationBank && (
                          <div className="flex items-center justify-between pt-1.5 border-t border-border/40">
                            <span className="text-muted-foreground flex items-center gap-1.5">
                              <Landmark className="size-3.5 text-muted-foreground" />
                              {t("Bank Destination / Rail")}
                            </span>
                            <span className="font-medium text-foreground">{destinationBank}</span>
                          </div>
                        )}

                        {/* Associated Booking if applicable */}
                        {((detail.sourceType === "BOOKING" && detail.sourceId) || detail.bookingId || detail.bookingOfficialReference) && (
                          <div className="flex items-center justify-between pt-1.5 border-t border-border/40">
                            <span className="text-muted-foreground">{t("Booking Reference")}</span>
                            <Link
                              href={`${admin ? "/bookings" : "/partner/bookings"}?bookingId=${detail.sourceId || detail.bookingId || ""}`}
                              onClick={() => setDetail(null)}
                              className="inline-flex items-center gap-1 font-semibold text-[#8a6d1f] dark:text-[#d4af37] hover:underline"
                            >
                              <span>
                                {detail.tourTitle
                                  ? <T source="{value0} ({value1})" values={{ value0: (detail.tourTitle || ""), value1: (detail.bookingOfficialReference || t("Booking")) }} />
                                  : detail.bookingOfficialReference
                                  ? t("Booking {reference}", { reference: detail.bookingOfficialReference })
                                  : t("View Booking")}
                              </span>
                              <ArrowUpRight className="size-3" />
                            </Link>
                          </div>
                        )}
                      </div>

                      {/* Collapsible raw double-entry accounting ledger for audits (Platform Admin Only) */}
                      {admin && detail.postings && detail.postings.length > 0 && (
                        <details className="pt-2 border-t border-border/50 text-[11px] group">
                          <summary className="cursor-pointer text-muted-foreground/80 hover:text-foreground font-medium select-none flex items-center justify-between">
                            <span><T source="View double-entry journal postings (audit)" /></span>
                            <span className="text-[10px] text-muted-foreground/60 group-open:rotate-180 transition-transform">▼</span>
                          </summary>
                          <div className="mt-2 space-y-1.5 p-2.5 rounded-xl bg-muted/40 border border-border/60">
                            {detail.postings.map((p) => (
                              <div key={p.id} className="flex justify-between items-center text-muted-foreground">
                                <span className="font-mono text-[10px] uppercase">
                                  {t(
                                    ({
                                      WALLET: "Wallet Balance",
                                      BOOKING_FUNDING: "Booking Funding",
                                      FINANCE_CLEARING: "Finance Clearing",
                                      OFFLINE_CLEARING: "Offline Wire Clearing",
                                      FEE_CLEARING: "Fee Clearing",
                                      FX_CLEARING: "FX Clearing",
                                      RECOVERY: "Recovery Clearing",
                                    } as Record<string, string>)[p.account] ?? p.account
                                  )}
                                </span>
                                <span className="font-mono font-semibold tabular-nums text-foreground">
                                  {currency(p.signedAmount, p.currencyCode)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </details>
                      )}
                    </div>
                  )}

                  {/* 4. Notes: Audit Note & Partner Note (Genuine user memos only) */}
                  {!isTourProfit && !isMonthlyTransfer && !isReversal && !isMonthlyCredit && !isTopUp && !isPayout && !isDeduction && !isReservation && !isRecovery && !isAudit && (() => {
                    const displayReason = humanizeNoteText(detail.reason || (detail.notes as string | undefined), t);
                    const displayNote = humanizeNoteText(detail.note, t);

                    const showReason = Boolean(
                      displayReason &&
                      displayReason !== title &&
                      !displayReason.toLowerCase().includes("tour completed") &&
                      !displayReason.toLowerCase().includes("monthly settlement")
                    );
                    const showNote = Boolean(displayNote && displayNote !== displayReason);

                    if (!showReason && !showNote) return null;
                    return (
                      <div className="grid gap-3 sm:grid-cols-2">
                        {showReason && (
                          <div className="rounded-2xl border border-border/70 bg-muted/30 p-3.5 space-y-1">
                            <p className="font-bold text-[10px] text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                              <ShieldCheck className="size-3.5 text-primary" />
                              <T source="Transaction Note" />
                            </p>
                            <p className="text-xs text-foreground leading-relaxed font-medium">
                              <LocalizedCode value={displayReason} />
                            </p>
                          </div>
                        )}
                        {showNote && (
                          <div className="rounded-2xl border border-border/70 bg-muted/30 p-3.5 space-y-1">
                            <p className="font-bold text-[10px] text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                              <FileText className="size-3.5 text-[#8a6d1f] dark:text-[#d4af37]" />
                              <T source="Partner Note" />
                            </p>
                            <p className="text-xs text-foreground leading-relaxed font-medium">
                              <LocalizedCode value={displayNote} />
                            </p>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* 7. Receipts & Evidence Documents */}
                  <div className="space-y-2">
                    {detail.receiptId && (
                      isPdfReceipt(detail.receipt) ? (
                        <div className="rounded-2xl border border-border/80 bg-muted/30 p-4 space-y-3">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="grid size-10 place-items-center rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 shrink-0">
                                <FileText className="size-5" />
                              </div>
                              <div className="min-w-0">
                                <code className="font-sans font-bold text-xs text-foreground block truncate">
                                  {detail.receipt?.originalFileName || <T source="Bank Deposit Slip (PDF)" />}
                                </code>
                                <p className="text-[11px] text-muted-foreground">
                                  <T source="PDF Document Evidence" />
                                </p>
                              </div>
                            </div>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/20 shrink-0">
                              <T source="PDF Document" />
                            </span>
                          </div>

                          <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/50">
                            <PrivateFileLink
                              className="inline-flex items-center gap-1.5 rounded-xl border border-border/80 bg-background px-3 py-1.5 text-xs font-semibold hover:bg-muted transition-colors h-8 shadow-2xs"
                              href={`${base}/receipts/${detail.receiptId}`}
                              target="_blank"
                              rel="noreferrer"
                              download={detail.receipt?.originalFileName || "deposit-receipt.pdf"}
                            >
                              <Download className="size-3.5 text-muted-foreground" />
                              <span><T source="Download Receipt" /></span>
                            </PrivateFileLink>
                          </div>
                        </div>
                      ) : (
                        <div className="rounded-2xl border border-border/80 bg-muted/30 p-3.5 space-y-2.5">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <div className="grid size-7 place-items-center rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                                <Receipt className="size-4" />
                              </div>
                              <div>
                                <p className="text-xs font-bold text-foreground">
                                  <T source="Payment Proof Evidence" />
                                </p>
                                <p className="text-[11px] text-muted-foreground">
                                  <T source="Bank transfer deposit proof image" />
                                </p>
                              </div>
                            </div>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                              <T source="Image Evidence" />
                            </span>
                          </div>

                          {/* Interactive Thumbnail Box */}
                          <div
                            role="button"
                            tabIndex={0}
                            onClick={() =>
                              setPreviewReceipt({
                                url: `${base}/receipts/${detail.receiptId}`,
                                previewEdge: 480,
                                title: t("Top-up Deposit Proof"),
                                reference: detail.reference,
                                amount: detail.amount,
                                currencyCode: detail.currencyCode,
                              })
                            }
                            className="group relative cursor-pointer overflow-hidden rounded-xl border border-border/80 bg-black/5 dark:bg-black/40 flex items-center justify-center min-h-[140px] max-h-[220px] transition hover:border-primary/50"
                          >
                            <PrivateImage
                              src={`${base}/receipts/${detail.receiptId}?preview=1&edge=480`}
                              loading="lazy"
                              alt={t("Payment Proof Receipt")}
                              className="max-h-[180px] max-w-full object-contain rounded-lg transition duration-200 group-hover:scale-105"
                            />
                            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-background text-foreground text-xs font-bold shadow-md">
                                <Eye className="size-3.5 text-primary" />
                                <T source="Click to Preview Image" />
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center justify-between pt-1">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                setPreviewReceipt({
                                  url: `${base}/receipts/${detail.receiptId}`,
                                  previewEdge: 480,
                                  title: t("Top-up Deposit Proof"),
                                  reference: detail.reference,
                                  amount: detail.amount,
                                  currencyCode: detail.currencyCode,
                                  originalFileName: detail.receipt?.originalFileName,
                                  mimeType: detail.receipt?.mimeType,
                                  byteSize: detail.receipt?.byteSize,
                                })
                              }
                              className="h-8 text-xs font-semibold gap-1.5 shadow-2xs"
                            >
                              <Eye className="size-3.5 text-primary" />
                              <span><T source="Preview Image" /></span>
                            </Button>

                            <PrivateFileLink
                              className="inline-flex items-center gap-1.5 rounded-xl border border-border/80 bg-background px-3 py-1.5 text-xs font-semibold hover:bg-muted transition-colors h-8"
                              href={`${base}/receipts/${detail.receiptId}`}
                              target="_blank"
                              rel="noreferrer"
                              download={detail.receipt?.originalFileName || "deposit-receipt"}
                            >
                              <Download className="size-3.5 text-muted-foreground" />
                              <span><T source="Download Receipt" /></span>
                            </PrivateFileLink>
                          </div>
                        </div>
                      )
                    )}

                    {detail.attempt?.receiptId && (
                      isPdfReceipt(detail.attempt.receipt) ? (
                        <div className="rounded-2xl border border-border/80 bg-muted/30 p-4 space-y-3">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="grid size-10 place-items-center rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 shrink-0">
                                <FileText className="size-5" />
                              </div>
                              <div className="min-w-0">
                                <code className="font-sans font-bold text-xs text-foreground block truncate">
                                  {detail.attempt.receipt?.originalFileName || <T source="Bank Payout Receipt (PDF)" />}
                                </code>
                                <p className="text-[11px] text-muted-foreground">
                                  <T source="Official wire transfer receipt (PDF)" />
                                </p>
                              </div>
                            </div>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-700 dark:text-blue-400 border border-blue-500/20 shrink-0">
                              <T source="PDF Document" />
                            </span>
                          </div>

                          <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/50">
                            <PrivateFileLink
                              className="inline-flex items-center gap-1.5 rounded-xl border border-border/80 bg-background px-3 py-1.5 text-xs font-semibold hover:bg-muted transition-colors h-8 shadow-2xs"
                              href={`${base}/receipts/${detail.attempt.receiptId}`}
                              target="_blank"
                              rel="noreferrer"
                              download={detail.attempt.receipt?.originalFileName || "payout-receipt.pdf"}
                            >
                              <Download className="size-3.5 text-muted-foreground" />
                              <span><T source="Download Receipt" /></span>
                            </PrivateFileLink>
                          </div>
                        </div>
                      ) : (
                        <div className="rounded-2xl border border-border/80 bg-muted/30 p-3.5 space-y-2.5">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <div className="grid size-7 place-items-center rounded-lg bg-blue-500/10 text-blue-700 dark:text-blue-400">
                                <Receipt className="size-4" />
                              </div>
                              <div>
                                <p className="text-xs font-bold text-foreground">
                                  <T source="Bank Payout Receipt" />
                                </p>
                                <p className="text-[11px] text-muted-foreground">
                                  <T source="Official wire transfer receipt" />
                                </p>
                              </div>
                            </div>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-700 dark:text-blue-400 border border-blue-500/20">
                              <T source="Payout Proof" />
                            </span>
                          </div>

                          <div className="flex items-center justify-between pt-1">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                setPreviewReceipt({
                                  url: `${base}/receipts/${detail.attempt?.receiptId}`,
                                  title: t("Bank Payout Receipt"),
                                  reference: detail.attempt?.externalReference,
                                  originalFileName: detail.attempt?.receipt?.originalFileName,
                                  mimeType: detail.attempt?.receipt?.mimeType,
                                  byteSize: detail.attempt?.receipt?.byteSize,
                                })
                              }
                              className="h-8 text-xs font-semibold gap-1.5 shadow-2xs"
                            >
                              <Eye className="size-3.5 text-primary" />
                              <span><T source="Preview Image" /></span>
                            </Button>

                            <PrivateFileLink
                              className="inline-flex items-center gap-1.5 rounded-xl border border-border/80 bg-background px-3 py-1.5 text-xs font-semibold hover:bg-muted transition-colors h-8"
                              href={`${base}/receipts/${detail.attempt.receiptId}`}
                              target="_blank"
                              rel="noreferrer"
                              download={detail.attempt.receipt?.originalFileName || "payout-receipt"}
                            >
                              <Download className="size-3.5 text-muted-foreground" />
                              <span><T source="Download Receipt" /></span>
                            </PrivateFileLink>
                          </div>
                        </div>
                      )
                    )}
                  </div>

                  {/* Accountant & Ledger Audit Details (Platform Admin Only - Hidden for Partners) */}
                  {admin && !isAudit && (
                    <details className="rounded-2xl border border-border/80 bg-muted/20 p-3.5 group">
                    <summary className="cursor-pointer text-xs font-bold text-muted-foreground hover:text-foreground flex items-center justify-between select-none">
                      <div className="flex items-center gap-2">
                        <Scale className="size-4 text-primary" />
                        <span><T source="Accountant & Ledger Audit Details (Optional)" /></span>
                      </div>
                      <span className="text-[10px] text-muted-foreground/60 group-open:rotate-180 transition-transform">▼</span>
                    </summary>
                    <div className="pt-3 space-y-3">
                      {/* 4. Running Balance Progression Breakdown */}
                  <div className="rounded-2xl border border-border/80 bg-card p-4 space-y-3 shadow-2xs">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-2">
                        <Scale className="size-4 text-primary" />
                        <h4 className="font-bold text-xs uppercase tracking-wider text-foreground">
                          <T source="Wallet Balance Progression" />
                        </h4>
                      </div>
                      {snapshot?.readReconciliation && <p className="text-xs text-muted-foreground"><T source="This historical payout display includes the consumed withdrawal hold. The original journal is unchanged." /></p>}
                      {snapshot?.historicalFallback && (
                        <span className="text-[10px] font-medium text-muted-foreground bg-muted/60 px-2 py-0.5 rounded border border-border/50">
                          <T source="Historical Calculation" />
                        </span>
                      )}
                      {isPending && (
                        <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
                          <T source="Projected / Pending Review" />
                        </span>
                      )}
                    </div>

                    {/* 1. Active Booking Hold Case */}
                    {detail.section === "reservations" && (detail.status === "ACTIVE" || (!detail.status && !detail.releasedAt && !detail.capturedAt)) ? (
                      <div className="space-y-2">
                        <div className="grid grid-cols-3 gap-2 text-center text-xs">
                          <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-2.5">
                            <span className="text-[10px] font-bold uppercase text-amber-600 dark:text-amber-400 block">
                              <T source="Funds Reserved" />
                            </span>
                            <span className="font-mono font-extrabold text-amber-700 dark:text-amber-400 block pt-1">
                              +{currency(rawAmount, "USD")}
                            </span>
                            <span className="text-[9px] text-muted-foreground block pt-0.5">
                              <T source="Active hold" />
                            </span>
                          </div>
                          <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-2.5">
                            <span className="text-[10px] font-bold uppercase text-rose-600 dark:text-rose-400 block">
                              <T source="Available Balance Change" />
                            </span>
                            <span className="font-mono font-extrabold text-rose-600 dark:text-rose-400 block pt-1">
                              -{currency(rawAmount, "USD")}
                            </span>
                            <span className="text-[9px] text-muted-foreground block pt-0.5">
                              <T source="Held from spendable" />
                            </span>
                          </div>
                          <div className="rounded-xl border border-border/60 bg-muted/20 p-2.5">
                            <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                              <T source="Total Balance Change" />
                            </span>
                            <span className="font-mono font-bold text-muted-foreground block pt-1">
                              $0.00 <T source="change" />
                            </span>
                            <span className="text-[9px] text-muted-foreground block pt-0.5">
                              <T source="Retained in wallet" />
                            </span>
                          </div>
                        </div>
                        <p className="text-[11px] text-muted-foreground flex items-center gap-1.5 pt-1">
                          <Clock className="size-3 text-amber-500 shrink-0" />
                          <T source="Funds are already reserved. The final Wallet charge will be posted when Admin confirms the booking." />
                        </p>
                      </div>
                    ) : detail.section === "reservations" && detail.status === "RELEASED" ? (
                      /* 2. Released Reservation Case */
                      <div className="space-y-2">
                        <div className="grid grid-cols-3 gap-2 text-center text-xs">
                          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-2.5">
                            <span className="text-[10px] font-bold uppercase text-emerald-600 dark:text-emerald-400 block">
                              <T source="Available Balance" />
                            </span>
                            <span className="font-mono font-extrabold text-emerald-700 dark:text-emerald-400 block pt-1">
                              +{currency(rawAmount, "USD")}
                            </span>
                            <span className="text-[9px] text-muted-foreground block pt-0.5">
                              <T source="Funds returned" />
                            </span>
                          </div>
                          <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-2.5">
                            <span className="text-[10px] font-bold uppercase text-sky-600 dark:text-sky-400 block">
                              <T source="Reserved Balance" />
                            </span>
                            <span className="font-mono font-extrabold text-sky-600 dark:text-sky-400 block pt-1">
                              -{currency(rawAmount, "USD")}
                            </span>
                            <span className="text-[9px] text-muted-foreground block pt-0.5">
                              <T source="Hold released" />
                            </span>
                          </div>
                          <div className="rounded-xl border border-border/60 bg-muted/20 p-2.5">
                            <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                              <T source="Total Balance Change" />
                            </span>
                            <span className="font-mono font-bold text-muted-foreground block pt-1">
                              $0.00 <T source="change" />
                            </span>
                            <span className="text-[9px] text-muted-foreground block pt-0.5">
                              <T source="No net change" />
                            </span>
                          </div>
                        </div>
                        <p className="text-[11px] text-muted-foreground flex items-center gap-1.5 pt-1">
                          <CheckCircle2 className="size-3 text-emerald-500 shrink-0" />
                          <T source="Reserved funds released back to Available balance because the booking was cancelled or unconfirmed." />
                        </p>
                      </div>
                    ) : detail.section === "reservations" && detail.status === "CAPTURED" ? (
                      /* 3. Captured Reservation Case */
                      <div className="space-y-2">
                        <div className="grid grid-cols-3 gap-2 text-center text-xs">
                          <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-2.5">
                            <span className="text-[10px] font-bold uppercase text-rose-600 dark:text-rose-400 block">
                              <T source="Total Wallet Charge" />
                            </span>
                            <span className="font-mono font-extrabold text-rose-600 dark:text-rose-400 block pt-1">
                              -{currency(rawAmount, "USD")}
                            </span>
                            <span className="text-[9px] text-muted-foreground block pt-0.5">
                              <T source="Settled on ledger" />
                            </span>
                          </div>
                          <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-2.5">
                            <span className="text-[10px] font-bold uppercase text-sky-600 dark:text-sky-400 block">
                              <T source="Reserved Balance" />
                            </span>
                            <span className="font-mono font-extrabold text-sky-600 dark:text-sky-400 block pt-1">
                              -{currency(rawAmount, "USD")}
                            </span>
                            <span className="text-[9px] text-muted-foreground block pt-0.5">
                              <T source="Hold consumed" />
                            </span>
                          </div>
                          <div className="rounded-xl border border-border/60 bg-muted/20 p-2.5">
                            <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                              <T source="Available Balance" />
                            </span>
                            <span className="font-mono font-bold text-muted-foreground block pt-1">
                              $0.00 <T source="change" />
                            </span>
                            <span className="text-[9px] text-muted-foreground block pt-0.5">
                              <T source="Already deducted at hold" />
                            </span>
                          </div>
                        </div>
                        <p className="text-[11px] text-muted-foreground flex items-center gap-1.5 pt-1">
                          <CheckCircle2 className="size-3 text-primary shrink-0" />
                          <T source="Booking confirmed. Reserved funds converted to completed ledger charge." />
                        </p>
                      </div>
                    ) : snapshot && snapshot.before?.available && snapshot.before.available !== "—" ? (
                      /* 4. Complete Balance Snapshot Case (Before / Impact / After) */
                      <div className="grid grid-cols-3 gap-2 sm:gap-3 text-center">
                        {/* 1. Balance Before */}
                        <div className="rounded-xl border border-border/60 bg-muted/20 p-2.5 space-y-1">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                            <T source="Balance Before" />
                          </span>
                          <div className="space-y-1 text-[11px] pt-1">
                            <div>
                              <span className="text-[9px] uppercase text-muted-foreground block"><T source="Available" /></span>
                              <span className="font-mono font-bold text-foreground">
                                {currency(snapshot.before?.available ?? "0.00", "USD")}
                              </span>
                            </div>
                            <div className="pt-0.5 border-t border-border/40">
                              <span className="text-[9px] uppercase text-muted-foreground block"><T source="Reserved" /></span>
                              <span className="font-mono font-semibold text-muted-foreground">
                                {currency(snapshot.before?.reserved ?? "0.00", "USD")}
                              </span>
                            </div>
                            <div className="pt-0.5 border-t border-border/40">
                              <span className="text-[9px] uppercase text-muted-foreground block"><T source="Total" /></span>
                              <span className="font-mono font-bold text-foreground">
                                {currency(snapshot.before?.total ?? "0.00", "USD")}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* 2. Transaction Impact */}
                        <div className="rounded-xl border border-primary/30 bg-primary/5 p-2.5 space-y-1">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-primary block">
                            <T source="Transaction Impact" />
                          </span>
                          <div className="space-y-1 text-[11px] pt-1">
                            <div>
                              <span className="text-[9px] uppercase text-muted-foreground block"><T source="Available" /></span>
                              <span className={cn(
                                "font-mono font-extrabold",
                                Number(snapshot.impact?.available ?? 0) > 0 && "text-emerald-700 dark:text-emerald-400",
                                Number(snapshot.impact?.available ?? 0) < 0 && "text-rose-600 dark:text-rose-400",
                                Number(snapshot.impact?.available ?? 0) === 0 && "text-muted-foreground"
                              )}>
                                {Number(snapshot.impact?.available ?? 0) > 0 ? "+" : ""}
                                {currency(snapshot.impact?.available ?? "0.00", "USD")}
                              </span>
                            </div>
                            <div className="pt-0.5 border-t border-border/40">
                              <span className="text-[9px] uppercase text-muted-foreground block"><T source="Reserved" /></span>
                              <span className={cn(
                                "font-mono font-semibold",
                                Number(snapshot.impact?.reserved ?? 0) > 0 && "text-amber-600 dark:text-amber-400",
                                Number(snapshot.impact?.reserved ?? 0) < 0 && "text-sky-600 dark:text-sky-400",
                                Number(snapshot.impact?.reserved ?? 0) === 0 && "text-muted-foreground"
                              )}>
                                {Number(snapshot.impact?.reserved ?? 0) > 0 ? "+" : ""}
                                {currency(snapshot.impact?.reserved ?? "0.00", "USD")}
                              </span>
                            </div>
                            <div className="pt-0.5 border-t border-border/40">
                              <span className="text-[9px] uppercase text-muted-foreground block"><T source="Total" /></span>
                              <span className={cn(
                                "font-mono font-bold",
                                Number(snapshot.impact?.total ?? 0) > 0 && "text-emerald-700 dark:text-emerald-400",
                                Number(snapshot.impact?.total ?? 0) < 0 && "text-rose-600 dark:text-rose-400",
                                Number(snapshot.impact?.total ?? 0) === 0 && "text-muted-foreground"
                              )}>
                                {Number(snapshot.impact?.total ?? 0) > 0 ? "+" : ""}
                                {currency(snapshot.impact?.total ?? "0.00", "USD")}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* 3. Balance After */}
                        <div className="rounded-xl border border-border/60 bg-muted/20 p-2.5 space-y-1">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                            <T source="Balance After" />
                          </span>
                          <div className="space-y-1 text-[11px] pt-1">
                            <div>
                              <span className="text-[9px] uppercase text-muted-foreground block"><T source="Available" /></span>
                              <span className="font-mono font-bold text-foreground">
                                {currency(snapshot.after?.available ?? "0.00", "USD")}
                              </span>
                            </div>
                            <div className="pt-0.5 border-t border-border/40">
                              <span className="text-[9px] uppercase text-muted-foreground block"><T source="Reserved" /></span>
                              <span className="font-mono font-semibold text-muted-foreground">
                                {currency(snapshot.after?.reserved ?? "0.00", "USD")}
                              </span>
                            </div>
                            <div className="pt-0.5 border-t border-border/40">
                              <span className="text-[9px] uppercase text-muted-foreground block"><T source="Total" /></span>
                              <span className="font-mono font-bold text-foreground">
                                {currency(snapshot.after?.total ?? "0.00", "USD")}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    ) : (detail.section === "payouts" || detail.action?.includes("PAYOUT") || isPayout) && (!snapshot || !snapshot.before?.available || snapshot.before.available === "—") ? (
                      /* 4b. Withdrawal Lifecycle Cases (PAID, REJECTED/CANCELLED, PENDING/PROCESSING) */
                      detail.status === "PAID" ? (
                        <div className="space-y-2">
                          <div className="grid grid-cols-3 gap-2 text-center text-xs">
                            <div className="rounded-xl border border-border/60 bg-muted/20 p-2.5">
                              <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                                <T source="Available Balance" />
                              </span>
                              <span className="font-mono font-bold text-muted-foreground block pt-1">
                                $0.00 <T source="change" />
                              </span>
                              <span className="text-[9px] text-muted-foreground block pt-0.5">
                                <T source="Already deducted at reservation" />
                              </span>
                            </div>
                            <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-2.5">
                              <span className="text-[10px] font-bold uppercase text-sky-600 dark:text-sky-400 block">
                                <T source="Reserved Balance" />
                              </span>
                              <span className="font-mono font-extrabold text-sky-600 dark:text-sky-400 block pt-1">
                                -{currency(detail.sourceAmount ?? rawAmount, "USD")}
                              </span>
                              <span className="text-[9px] text-muted-foreground block pt-0.5">
                                <T source="Hold consumed" />
                              </span>
                            </div>
                            <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-2.5">
                              <span className="text-[10px] font-bold uppercase text-rose-600 dark:text-rose-400 block">
                                <T source="Total Balance Impact" />
                              </span>
                              <span className="font-mono font-extrabold text-rose-600 dark:text-rose-400 block pt-1">
                                -{currency(detail.sourceAmount ?? rawAmount, "USD")}
                              </span>
                              <span className="text-[9px] text-muted-foreground block pt-0.5">
                                <T source="Posted Wallet debit" />
                              </span>
                            </div>
                          </div>
                          <p className="text-[11px] text-muted-foreground flex items-center gap-1.5 pt-1">
                            <CheckCircle2 className="size-3 text-emerald-500 shrink-0" />
                            <T source="Bank payout completed and verified. Reserved funds consumed and ledger debit posted." />
                          </p>
                        </div>
                      ) : isRejectedOrCancelled ? (
                        <div className="space-y-2">
                          <div className="grid grid-cols-3 gap-2 text-center text-xs">
                            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-2.5">
                              <span className="text-[10px] font-bold uppercase text-emerald-600 dark:text-emerald-400 block">
                                <T source="Available Balance" />
                              </span>
                              <span className="font-mono font-extrabold text-emerald-700 dark:text-emerald-400 block pt-1">
                                +{currency(detail.sourceAmount ?? rawAmount, "USD")}
                              </span>
                              <span className="text-[9px] text-muted-foreground block pt-0.5">
                                <T source="Hold released back to spendable" />
                              </span>
                            </div>
                            <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-2.5">
                              <span className="text-[10px] font-bold uppercase text-sky-600 dark:text-sky-400 block">
                                <T source="Reserved Balance" />
                              </span>
                              <span className="font-mono font-extrabold text-sky-600 dark:text-sky-400 block pt-1">
                                -{currency(detail.sourceAmount ?? rawAmount, "USD")}
                              </span>
                              <span className="text-[9px] text-muted-foreground block pt-0.5">
                                <T source="Hold released" />
                              </span>
                            </div>
                            <div className="rounded-xl border border-border/60 bg-muted/20 p-2.5">
                              <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                                <T source="Total Balance Impact" />
                              </span>
                              <span className="font-mono font-bold text-muted-foreground block pt-1">
                                $0.00 <T source="change" />
                              </span>
                              <span className="text-[9px] text-muted-foreground block pt-0.5">
                                <T source="No net change" />
                              </span>
                            </div>
                          </div>
                          <p className="text-[11px] text-muted-foreground flex items-center gap-1.5 pt-1">
                            <CheckCircle2 className="size-3 text-emerald-500 shrink-0" />
                            <T source="Reserved funds released back to Available balance because the withdrawal was cancelled or rejected." />
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <div className="grid grid-cols-3 gap-2 text-center text-xs">
                            <div className="rounded-xl border border-border/60 bg-muted/20 p-2.5">
                              <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                                <T source="Available Balance" />
                              </span>
                              <span className="font-mono font-bold text-muted-foreground block pt-1">
                                $0.00 <T source="change" />
                              </span>
                              <span className="text-[9px] text-muted-foreground block pt-0.5">
                                <T source="Hold already applied from available" />
                              </span>
                            </div>
                            <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-2.5">
                              <span className="text-[10px] font-bold uppercase text-sky-600 dark:text-sky-400 block">
                                <T source="Reserved Balance" />
                              </span>
                              <span className="font-mono font-extrabold text-sky-600 dark:text-sky-400 block pt-1">
                                +{currency(detail.sourceAmount ?? rawAmount, "USD")}
                              </span>
                              <span className="text-[9px] text-muted-foreground block pt-0.5">
                                <T source="Currently held" />
                              </span>
                            </div>
                            <div className="rounded-xl border border-border/60 bg-muted/20 p-2.5">
                              <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                                <T source="Total Balance Impact" />
                              </span>
                              <span className="font-mono font-bold text-muted-foreground block pt-1">
                                $0.00 <T source="change" />
                              </span>
                              <span className="text-[9px] text-muted-foreground block pt-0.5">
                                <T source="Funds safely reserved" />
                              </span>
                            </div>
                          </div>
                          <p className="text-[11px] text-muted-foreground flex items-center gap-1.5 pt-1">
                            <Clock className="size-3 text-amber-500 shrink-0" />
                            <T source="Funds are already reserved from Available Balance. Awaiting verified offline bank payment." />
                          </p>
                        </div>
                      )
                    ) : isAudit || (rawAmount === "0" && !walletMovement && !otherMovement && !topUpCreditedUsd) ? (
                      <div className="p-3.5 rounded-xl border border-border/60 bg-muted/20 text-center">
                        <p className="text-xs text-muted-foreground">
                          <T source="No Wallet Balance Change — This is an administrative governance/audit record." />
                        </p>
                      </div>
                    ) : (
                      /* 5. Pending Top-Up / Pending Unposted Operations */
                      <div className="space-y-2">
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-center text-xs">
                          <div className="rounded-xl border border-border/60 bg-muted/20 p-2.5">
                            <span className="text-[10px] font-bold uppercase text-muted-foreground block"><T source="Current Available" /></span>
                            <span className="font-mono font-bold text-foreground block pt-1">
                              {currency(summary?.available ?? "0.00", "USD")}
                            </span>
                          </div>
                          <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-2.5">
                            <span className="text-[10px] font-bold uppercase text-amber-600 dark:text-amber-400 block">
                              {detail.section === "reservations" || detail.action?.includes("HOLD")
                                ? <T source="Funds Reserved" />
                                : isCredit ? <T source="Pending Credit" /> : <T source="Projected Debit" />}
                            </span>
                            <span className={cn(
                              "font-mono font-extrabold block pt-1",
                              isCredit ? "text-emerald-700 dark:text-emerald-400" : isDebit ? "text-rose-600 dark:text-rose-400" : "text-foreground"
                            )}>
                              {isCredit ? "+ " : isDebit ? "- " : ""}
                              {isTopUp
                                ? topUpCreditedUsd
                                  ? currency(topUpCreditedUsd, "USD")
                                  : detail.currencyCode && detail.currencyCode !== "USD"
                                  ? (
                                    <>
                                      {currency(detail.amount, detail.currencyCode)}{" "}
                                      <span className="text-xs font-normal opacity-80">
                                        (<T source="Pending FX" />)
                                      </span>
                                    </>
                                  )
                                  : currency(rawAmount, "USD")
                                : formattedAmount}
                            </span>
                          </div>
                          <div className="rounded-xl border border-border/60 bg-muted/20 p-2.5 col-span-2 sm:col-span-1">
                            <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                              {detail.section === "reservations" || detail.action?.includes("HOLD")
                                ? <T source="Available After Confirmation" />
                                : <T source="Projected Available" />}
                            </span>
                            <span className="font-mono font-bold text-foreground block pt-1">
                              {isTopUp && !topUpCreditedUsd && detail.currencyCode && detail.currencyCode !== "USD"
                                ? t("Awaiting FX conversion")
                                : currency(
                                    String(
                                      Math.max(
                                        0,
                                        Number(summary?.available || 0) +
                                          (isCredit
                                            ? Number(topUpCreditedUsd ?? rawAmount)
                                            : isDebit
                                            ? -Number(rawAmount)
                                            : 0)
                                      )
                                    ),
                                    "USD"
                                  )}
                            </span>
                          </div>
                        </div>
                        <p className="text-[11px] text-muted-foreground flex items-center gap-1.5 pt-1">
                          <Clock className="size-3 text-amber-500 shrink-0" />
                          {detail.section === "reservations" || detail.action?.includes("HOLD") ? (
                            <T source="Funds are already reserved. The final Wallet charge will be posted when Admin confirms the booking." />
                          ) : isCredit ? (
                            <T source="Funds will be credited to Available Balance upon Admin operational approval." />
                          ) : isDebit ? (
                            <T source="Funds will be debited upon completion." />
                          ) : (
                            <T source="No balance change for this operation." />
                          )}
                        </p>
                      </div>
                    )}

                    <div className="flex items-center justify-between pt-2.5 border-t border-border/50 text-xs">
                      <div className="flex items-center gap-1.5 text-muted-foreground">
                        <History className="size-3.5 text-muted-foreground shrink-0" />
                        <span className="font-medium"><T source="Other balance changes:" /></span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const targetDate = detail.createdAt ? detail.createdAt.slice(0, 10) : "";
                          setDetail(null);
                          setMainTab("activity");
                          setActivityFilter("all");
                          setActivitySearch(targetDate);
                        }}
                        className="inline-flex items-center gap-1 font-semibold text-primary hover:underline cursor-pointer"
                      >
                        <span><T source="View related movements on this date" /></span>
                        <ArrowRight className="size-3" />
                      </button>
                    </div>
                  </div>

                      {/* Collapsible raw double-entry accounting ledger for audits */}
                    {detail.postings && detail.postings.length > 0 && (
                      <details className="pt-2 border-t border-border/50 text-[11px] group">
                        <summary className="cursor-pointer text-muted-foreground/80 hover:text-foreground font-medium select-none flex items-center justify-between">
                          <span><T source="View double-entry journal postings (audit)" /></span>
                          <span className="text-[10px] text-muted-foreground/60 group-open:rotate-180 transition-transform">▼</span>
                        </summary>
                        <div className="mt-2 space-y-1.5 p-2.5 rounded-xl bg-muted/40 border border-border/60">
                          {detail.postings.map((p) => (
                            <div key={p.id} className="flex justify-between items-center text-muted-foreground">
                              <span className="font-mono text-[10px] uppercase">
                                {t(
                                  ({
                                    WALLET: "Wallet Balance",
                                    BOOKING_FUNDING: "Booking Funding",
                                    FINANCE_CLEARING: "Finance Clearing",
                                    OFFLINE_CLEARING: "Offline Wire Clearing",
                                    FEE_CLEARING: "Fee Clearing",
                                    FX_CLEARING: "FX Clearing",
                                    RECOVERY: "Recovery Clearing",
                                  } as Record<string, string>)[p.account] ?? p.account
                                )}
                              </span>
                              <span className="font-mono font-semibold tabular-nums text-foreground">
                                {currency(p.signedAmount, p.currencyCode)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </details>
                    )}

                      {/* 5. Operational Details (ONLY rendered if matching entries exist - No empty box!) */}
                  {(() => {
                    if (!detail.details) return null;
                    const items = [
                      ["Available before adjustment", "beforeAvailableUsd"],
                      ["Available after adjustment", "afterAvailableUsd"],
                      ["Returned amount", "returnedAmount"],
                      ["Returned currency", "returnedCurrency"],
                      ["Restored amount", "restoredAmount"],
                      ["Restored currency", "sourceCurrency"],
                      ["Actual payment", "actualPaid"],
                      ["Bank reference", "externalReference"],
                      ["Bank event time", "occurredAt"],
                    ].map(([label, key]) => {
                      const val = detail.details?.[key!];
                      return typeof val === "string" || typeof val === "number"
                        ? { label: t(label!), value: String(val) }
                        : null;
                    }).filter(Boolean) as { label: string; value: string }[];

                    if (items.length === 0) return null;

                    return (
                      <div className="space-y-2 rounded-2xl border border-border/80 bg-card p-4">
                        <p className="font-bold text-xs uppercase tracking-wider text-muted-foreground">
                          <T source="Operational Details" />
                        </p>
                        <dl className="space-y-1.5 text-xs">
                          {items.map((it) => (
                            <div key={it.label} className="flex justify-between gap-2">
                              <dt className="text-muted-foreground">{t(it.label)}</dt>
                              <dd className="font-mono font-medium text-foreground">{it.value}</dd>
                            </div>
                          ))}
                        </dl>
                      </div>
                    );
                  })()}

                      {/* Ledger Action Reason / Database Tag if present */}
                      {detail.reason && (
                        <div className="rounded-xl border border-border/60 bg-background/80 p-3 text-xs space-y-1">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                            <T source="Ledger Action Reason / Database Tag" />
                          </span>
                          <p className="font-mono text-[11px] text-foreground leading-relaxed">
                            <LocalizedCode value={detail.reason} />
                          </p>
                        </div>
                      )}
                    </div>
                  </details>
                  )}

                </div>
              );
            })()}
          </DialogBody>

          <DialogFooter className="flex-wrap">
            {detail && detail.section === "deductions" && detail.status === "AWAITING_PARTNER_CONFIRMATION" && (
              !admin ? (
                showDeclineForm ? (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={confirmingDeduction}
                      onClick={() => {
                        setShowDeclineForm(false);
                        setDeclineReason("");
                      }}
                      className="h-8 text-xs"
                    >
                      <T source="Back" />
                    </Button>
                    <Button
                      variant="destructive"
                      size="sm"
                      disabled={confirmingDeduction || declineReason.trim().length < 3}
                      onClick={() => void handleConfirmDeduction("DECLINE", declineReason)}
                      className="h-8 text-xs font-bold gap-1.5"
                    >
                      <X className="size-3.5" />
                      <T source="Confirm Decline" />
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={confirmingDeduction}
                      onClick={() => setShowDeclineForm(true)}
                      className="h-8 text-xs font-semibold text-rose-600 dark:text-rose-400 border-rose-500/40 hover:bg-rose-500/10 gap-1.5"
                    >
                      <X className="size-3.5" />
                      <T source="Decline Request" />
                    </Button>
                    <Button
                      size="sm"
                      disabled={confirmingDeduction}
                      onClick={() => void handleConfirmDeduction("APPROVE")}
                      className="h-8 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5 shadow-2xs"
                    >
                      <Check className="size-3.5" />
                      <T source="Approve Deduction" />
                    </Button>
                  </>
                )
              ) : null
            )}
            {detail && admin && (
              <>
                {detail.currencyCode && (detail.status === "PENDING_REVIEW" || detail.status === "PENDING") && (
                  <Button
                    permissions={walletActionCapabilities("top-up-decision")}
                    size="sm"
                    onClick={() => {
                      open("top-up-decision", detail);
                      setDetail(null);
                    }}
                  >
                    <T source="Verify Bank Deposit" />
                  </Button>
                )}
                {detail.sourceAmount && ["PROCESSING", "RECONCILIATION_REQUIRED", "APPROVED"].includes(detail.status ?? "") && (
                  <Button
                    permissions={walletActionCapabilities("payout-paid")}
                    disabled={Boolean(access && detail.attempt?.ownerId && detail.attempt?.ownerId !== access.userId)}
                    size="sm"
                    onClick={() => {
                      open("payout-transition", detail);
                      setDetail(null);
                    }}
                  >
                    <T source="Complete Bank Payout" />
                  </Button>
                )}
                {detail.sourceAmount && detail.status === "PENDING_REVIEW" && (
                  <Button
                    permissions={walletActionCapabilities("payout-transition")}
                    size="sm"
                    onClick={() => {
                      open("payout-transition", detail);
                      setDetail(null);
                    }}
                  >
                    <T source="Review Withdrawal Request" />
                  </Button>
                )}
                {detail.sourceAmount && ["PENDING_REVIEW", "APPROVED"].includes(detail.status ?? "") && (
                  <Button
                    permissions={walletActionCapabilities("payout-revise")}
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      open("payout-revise", detail);
                      setDetail(null);
                    }}
                  >
                    <T source="Propose revised withdrawal terms" />
                  </Button>
                )}
                {detail.sourceAmount && detail.status === "PAID" && (
                  <Button
                    permissions={walletActionCapabilities("payout-return")}
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      open("payout-return", detail);
                      setDetail(null);
                    }}
                  >
                    <T source="Record verified bank return" />
                  </Button>
                )}
                {detail.creditedUsd && detail.status === "APPROVED" && (
                  <Button
                    permissions={walletActionCapabilities("top-up-recovery")}
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      open("top-up-recovery", detail);
                      setDetail(null);
                    }}
                  >
                    <T source="Correct a reversed top-up" />
                  </Button>
                )}
                {detail.outstandingUsd && detail.status === "OPEN" && (
                  <Button
                    permissions={walletActionCapabilities("recovery-apply")}
                    size="sm"
                    onClick={() => {
                      open("recovery-apply", detail);
                      setDetail(null);
                    }}
                  >
                    <T source="Apply funds to recovery debt" />
                  </Button>
                )}
              </>
            )}
            <Button variant="outline" size="sm" onClick={() => setDetail(null)} className="h-8 text-xs">
              <T source="Close" />
            </Button>
          </DialogFooter>
        </>
      );
    })()}
  </DialogContent>
</DialogRoot>

      <ReceiptPreviewDialog
        open={Boolean(previewReceipt)}
        onOpenChange={(open) => !open && setPreviewReceipt(null)}
        info={previewReceipt}
      />
    </div>
  );
}

export default WalletWorkspace;
