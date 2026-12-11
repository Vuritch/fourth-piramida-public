import { currentUiLocale, uiDateTimeFormat } from "@/lib/locale-format";

export type Mode = "partner" | "platform";

export type Partner = Readonly<{
  id: string;
  legalName: string;
  displayName: string | null;
  status: string;
}>;

export type Balance = Readonly<{
  unavailableNetCredit?: string | null;
  availabilityReasons?: string[];
  eligibleCredit?: string | null;
  reservedCredit?: string;
  currencyCode: string;
  signedBalance: string;
  displayAmount: string;
  direction: "PARTNER_OWES_FP" | "FP_OWES_PARTNER" | "SETTLED";
}>;

export type Method = Readonly<{
  code: string;
  name: string;
  localizedName?: string;
  isActive: boolean;
  forPartnerPayment: boolean;
  forPartnerPayout: boolean;
  requiresReference: boolean;
  requiresReceipt: boolean;
}>;

export type Transfer = Readonly<{
  walletCredited?: boolean;
  walletCreditUsd?: string | null;
  id: string;
  kind: "PAYMENT" | "PAYOUT";
  amount: string;
  currencyCode: string;
  methodCode: string;
  methodName?: string | null;
  localizedMethodName?: string | null;
  bookingId: string | null;
  occurredAt: string;
  reference: string | null;
  note: string | null;
  receiptStorageKey: string | null;
  isReversed: boolean;
}>;

export type Ledger = Readonly<{
  id: string;
  signedAmount: string;
  currencyCode: string;
  type: string;
  postedAt: string;
  bookingId: string | null;
  sourceEntityId: string;
  reversalOfId: string | null;
  isReversed: boolean;
  memo: string | null;
  booking?: {
    officialReference: string | null;
    leadGuestName: string | null;
    adultCount?: number;
    childCount?: number;
    infantCount?: number;
    departureLocalTime?: string | null;
    serviceDate: string | null;
    serviceStartsAt?: string | null;
    product?: { name: string } | null;
  } | null;
}>;

export type Booking = Readonly<{
  id: string;
  officialReference: string;
  approvalStatus: string;
  commercialSnapshot: { settlementCurrencyCode: string } | null;
}>;

export type FinancialReview = Readonly<{
  bookingId: string;
  reasonCodes: readonly string[];
  booking: { officialReference: string | null; partnerCompanyId: string };
}>;

export async function data<T>(response: Response): Promise<T> {
  if (response.status === 401) {
    window.location.assign("/login");
  }
  let payload: { data?: T; message?: string; error?: string } | null = null;
  try {
    payload = (await response.json()) as { data?: T; message?: string; error?: string };
  } catch {
    // Response body is empty or not valid JSON (e.g. 502/500 proxy error)
  }
  if (!response.ok || !payload || payload.data === undefined) {
    const message = payload?.message || payload?.error || (response.status ? `Request failed (${response.status}).` : "Request failed.");
    throw new Error(message);
  }
  return payload.data;
}

export function formatDate(value: string): string {
  try {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return uiDateTimeFormat(currentUiLocale(), { dateStyle: "medium" }).format(date);
  } catch {
    return "—";
  }
}

export function formatDateTime(value: string): string {
  try {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return uiDateTimeFormat(currentUiLocale(), {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(date);
  } catch {
    return "—";
  }
}

export function formatTime(value: string): string {
  try {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return uiDateTimeFormat(currentUiLocale(), {
      timeStyle: "short",
    }).format(date);
  } catch {
    return "—";
  }
}

export function formatLedgerType(type: string): string {
  const walletLabels: Record<string, string> = {
    MONTHLY_WALLET_TRANSFER: "Month-End Wallet Consolidation",
    FINANCE_TO_WALLET: "Tour Earnings Moved to Wallet",
    FINANCE_WITHDRAWAL: "Bank Wire Payout",
    PAYOUT_FEE: "Payout Withdrawal Fee",
    WALLET_SETTLEMENT: "Booking Paid via Wallet",
    WALLET_SETTLEMENT_CORRECTION: "Wallet Booking Payment Corrected",
    WALLET_RECOVERY_DEBT: "Wallet Deficit Recovery",
    WALLET_RECOVERY_PAYMENT: "Recovery Debt Payment",
    FINANCE_RETURN_CREDIT: "Returned Bank Payout Re-Credited",
    BOOKING_B2B_CHARGE: "Tour Wholesale Charge",
    FP_COLLECTION_APPLIED_TO_B2B: "Cash Collected by Driver",
    FP_COLLECTION_APPLIED_TO_EXCEPTION: "Guest Collection Adjustment",
    PARTNER_CREDIT: "Partner Account Credit",
    COLLECTION_RECONCILIATION: "Cash Collection Reconciliation",
    MANUAL_ADJUSTMENT: "Manual Account Adjustment",
    CANCELLATION_CHARGE: "Booking Cancellation Fee",
    NO_SHOW_CHARGE: "Booking No-Show Fee",
    REVERSAL: "Transaction Reversal",
  };
  if (walletLabels[type]) return walletLabels[type];
  return type
    .toLowerCase()
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export function formatMethodCode(code: string, name?: string | null): string {
  if (name?.trim()) return name;
  const methodLabels: Record<string, string> = {
    BANK_TRANSFER: "Bank Transfer",
    CASH_DEPOSIT: "Cash Deposit",
    CREDIT_CARD: "Credit Card",
    WIRE: "International Wire",
    ONLINE_PAYMENT: "Online Payment",
  };
  if (methodLabels[code]) return methodLabels[code];
  return code
    .toLowerCase()
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}
