"use client";
import { MonthlyPaymentTerms } from "./monthly-finance-panel";
import type { ActivityItem } from "./finance-workspace";
export type Due = Readonly<{
  currencyCode: string;
  signedBalance: string;
  amountDue: string;
  overdueAmount: string;
  dueSoonAmount: string;
  unbilledAmount: string;
  oldestDueDate: string | null;
  items: readonly Readonly<{
    ledgerEntryId: string;
    bookingId: string | null;
    remainingAmount: string;
    dueDate: string | null;
    status: string;
    daysOverdue: number;
    bookingReference?: string | null;
    productName?: string | null;
    paxSummary?: string | null;
    serviceDate?: string | null;
    timeSlot?: string | null;
  }>[];
}>;


export function PaymentTermsPanel({
  base,
  mode,
  refreshKey,
}: {
  base: string;
  mode?: "platform" | "partner" | undefined;
  refreshKey: number;
  activities?: readonly ActivityItem[] | undefined;
}) {
  return <MonthlyPaymentTerms base={base} mode={mode} revision={refreshKey} />;
}
