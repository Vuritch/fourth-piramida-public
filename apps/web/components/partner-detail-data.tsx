"use client";
import { T } from "@/components/localization-provider";
import { uiDateTimeFormat, currentUiLocale  } from "@/lib/locale-format";
import { Send, CheckCircle2, AlertTriangle, XCircle, Ban, RotateCcw, Archive, Clock } from "lucide-react";
export const partnerStatuses = [
  "DRAFT",
  "PENDING_REVIEW",
  "CHANGES_REQUESTED",
  "ACTIVE",
  "SUSPENDED",
  "REJECTED",
  "ARCHIVED",
] as const;

export type PartnerStatus = (typeof partnerStatuses)[number];

export const businessCategories = [
  "Tour Operator / Wholesaler",
  "Destination Management Company (DMC)",
  "Online Travel Agency (OTA)",
  "Corporate & Incentive Travel Desk",
  "Hotel Concierge / Guest Services",
  "Independent Travel Agency",
  "Other Travel Services Provider",
] as const;

export const supportedCurrencies = [
  { code: "USD", label: "US Dollar ($)" },
  { code: "EUR", label: "Euro (€)" },
  { code: "GBP", label: "British Pound (£)" },
  { code: "EGP", label: "Egyptian Pound (EGP)" },
] as const;

export const volumeTiers = [
  "Under 50 guests / month",
  "50 - 200 guests / month",
  "200 - 500 guests / month",
  "500+ guests / month",
] as const;

export type PartnerCompany = Readonly<{
  negativeWalletWarningEnabled?: boolean;
  id: string;
  legalName: string;
  displayName: string | null;
  country: string | null;
  city: string | null;
  businessType: string | null;
  website: string | null;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  preferredSettlementCurrency: string | null;
  scheduledSettlementCurrency?: string | null;
  scheduledSettlementCurrencyEffectiveAt?: string | null;
  estimatedMonthlyVolume: string | null;
  applicationNotes: string | null;
  status: PartnerStatus;
  createdAt: string;
  updatedAt: string;
}>;

export type CurrencyChangeRequest = Readonly<{
  id: string;
  partnerCompanyId: string;
  currentCurrency: string;
  requestedCurrency: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
  effectiveDate: string | null;
  appliedAt: string | null;
  partnerNotes: string | null;
  adminNotes: string | null;
  createdAt: string;
  updatedAt: string;
  requestedBy: { id: string; name: string; email: string };
  reviewedBy?: { id: string; name: string; email: string } | null;
}>;

export type PartnerResponse = Readonly<{
  data: PartnerCompany;
}>;

export type InvitationStatus =
  | "PENDING"
  | "ACCEPTED"
  | "REVOKED"
  | "EXPIRED";

export type Invitation = Readonly<{
  id: string;
  partnerCompanyId: string;
  email: string;
  name: string;
  status: InvitationStatus;
  expiresAt: string;
  createdByUserId: string;
  acceptedByUserId: string | null;
  acceptedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
}>;

export type InvitationListResponse = Readonly<{
  data: readonly Invitation[];
}>;

export type Operator = Readonly<{ id: string; name: string; email: string; createdAt: string; role?: string }>;

export type TeamEntry = Readonly<{ id: string; name: string; email: string; operator: Operator | null; invitation: Invitation | null }>;

export type InvitationCreateResponse = Readonly<{
  data: Invitation;
  inviteUrl: string;
}>;

export type InvitationMutationResponse = Readonly<{
  data: Invitation;
}>;

export type WorkflowAction = Readonly<{
  target: PartnerStatus;
  label: string;
  description: string;
  isDestructive: boolean;
  icon:
    | typeof Send
    | typeof CheckCircle2
    | typeof AlertTriangle
    | typeof XCircle
    | typeof Ban
    | typeof RotateCcw
    | typeof Archive;
}>;

export const workflowActions: Record<PartnerStatus, readonly WorkflowAction[]> = {
  DRAFT: [
    {
      target: "PENDING_REVIEW",
      label: "Submit for review",
      description: "Move this company into the review queue for compliance verification.",
      isDestructive: false,
      icon: Send,
    },
    {
      target: "ARCHIVED",
      label: "Archive partner record",
      description: "Archive this draft. Archived company records become read-only.",
      isDestructive: true,
      icon: Archive,
    },
  ],
  PENDING_REVIEW: [
    {
      target: "ACTIVE",
      label: "Accept & Activate partner",
      description: "Approve the company and enable active B2B tour reservations.",
      isDestructive: false,
      icon: CheckCircle2,
    },
    {
      target: "CHANGES_REQUESTED",
      label: "Request changes",
      description: "Return the company for corrections before another review.",
      isDestructive: false,
      icon: AlertTriangle,
    },
    {
      target: "REJECTED",
      label: "Decline application",
      description: "Decline this onboarding application. It can later be returned to Draft if resolved.",
      isDestructive: true,
      icon: XCircle,
    },
    {
      target: "ARCHIVED",
      label: "Archive partner record",
      description: "Archive this company record and make it read-only.",
      isDestructive: true,
      icon: Archive,
    },
  ],
  CHANGES_REQUESTED: [
    {
      target: "PENDING_REVIEW",
      label: "Resubmit for review",
      description: "Send the corrected company record back into review.",
      isDestructive: false,
      icon: Send,
    },
    {
      target: "REJECTED",
      label: "Reject application",
      description: "Reject the onboarding attempt instead of reviewing again.",
      isDestructive: true,
      icon: XCircle,
    },
    {
      target: "ARCHIVED",
      label: "Archive partner record",
      description: "Archive this company record and make it read-only.",
      isDestructive: true,
      icon: Archive,
    },
  ],
  ACTIVE: [
    {
      target: "SUSPENDED",
      label: "Suspend partner operations",
      description: "Temporarily block the partner from booking tours or signing into the portal.",
      isDestructive: true,
      icon: Ban,
    },
    {
      target: "ARCHIVED",
      label: "Archive partner record",
      description: "Archive this company record and make it read-only.",
      isDestructive: true,
      icon: Archive,
    },
  ],
  SUSPENDED: [
    {
      target: "ACTIVE",
      label: "Reactivate partner",
      description: "Restore the partner to active status and reinstate booking capability.",
      isDestructive: false,
      icon: RotateCcw,
    },
    {
      target: "ARCHIVED",
      label: "Archive partner record",
      description: "Archive this company record and make it read-only.",
      isDestructive: true,
      icon: Archive,
    },
  ],
  REJECTED: [
    {
      target: "DRAFT",
      label: "Return to draft",
      description: "Reopen this company record for another onboarding attempt.",
      isDestructive: false,
      icon: RotateCcw,
    },
    {
      target: "ARCHIVED",
      label: "Archive partner record",
      description: "Archive this company record and make it read-only.",
      isDestructive: true,
      icon: Archive,
    },
  ],
  ARCHIVED: [
    {
      target: "ACTIVE",
      label: "Restore and activate partner",
      description: "Restore this archived company and enable its partner workspace and booking access.",
      isDestructive: false,
      icon: RotateCcw,
    },
    {
      target: "DRAFT",
      label: "Restore to draft",
      description: "Restore this company to Draft for another onboarding review.",
      isDestructive: false,
      icon: RotateCcw,
    },
  ],
};

export const inviteableStatuses: ReadonlySet<PartnerStatus> = new Set([
  "DRAFT",
  "PENDING_REVIEW",
  "CHANGES_REQUESTED",
  "ACTIVE",
]);

export function formatStatus(status: PartnerStatus): string {
  return status
    .toLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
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

export function StatusBadge({ status }: Readonly<{ status: PartnerStatus }>) {
  switch (status) {
    case "ACTIVE":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
          <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" /><T source={"Active Partner"} /></span>
      );
    case "PENDING_REVIEW":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-2.5 py-1 text-xs font-semibold text-amber-700 dark:text-amber-400 border border-amber-500/20">
          <span className="size-1.5 rounded-full bg-amber-500" /><T source={"Pending Review"} /></span>
      );
    case "CHANGES_REQUESTED":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-2.5 py-1 text-xs font-semibold text-amber-700 dark:text-amber-400 border border-amber-500/20">
          <span className="size-1.5 rounded-full bg-amber-500" /><T source={"Changes Requested"} /></span>
      );
    case "SUSPENDED":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/10 px-2.5 py-1 text-xs font-semibold text-rose-700 dark:text-rose-400 border border-rose-500/20">
          <span className="size-1.5 rounded-full bg-rose-500" /><T source={"Suspended"} /></span>
      );
    case "REJECTED":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/10 px-2.5 py-1 text-xs font-semibold text-rose-700 dark:text-rose-400 border border-rose-500/20">
          <span className="size-1.5 rounded-full bg-rose-500" /><T source={"Rejected"} /></span>
      );
    case "ARCHIVED":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-xs font-semibold text-muted-foreground border border-border">
          <span className="size-1.5 rounded-full bg-muted-foreground" /><T source={"Archived"} /></span>
      );
    case "DRAFT":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-muted/80 px-2.5 py-1 text-xs font-semibold text-foreground/80 border border-border">
          <span className="size-1.5 rounded-full bg-foreground/40" /><T source={"Draft"} /></span>
      );
  }
}

export function InvitationBadge({ status }: Readonly<{ status: InvitationStatus }>) {
  switch (status) {
    case "ACCEPTED":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
          <CheckCircle2 className="size-3 text-emerald-500" /><T source={"Accepted"} /></span>
      );
    case "PENDING":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-400 border border-amber-500/20">
          <Clock className="size-3 text-amber-500" /><T source={"Pending"} /></span>
      );
    case "REVOKED":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/10 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:text-rose-400 border border-rose-500/20">
          <XCircle className="size-3 text-rose-500" /><T source={"Revoked"} /></span>
      );
    case "EXPIRED":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground border border-border">
          <Clock className="size-3 text-muted-foreground" /><T source={"Expired"} /></span>
      );
  }
}

