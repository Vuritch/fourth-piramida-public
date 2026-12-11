"use client";
import dynamic from "next/dynamic";
import { liveNotificationsConnected } from "@/components/live-notifications";
import { DocumentDownload } from "@/components/document-download";
import type { SavedPickup } from "@/components/booking-pickup-dialog";
import { BookingMonthCalendar } from "@/components/booking-month-calendar";
import { Can } from "@/components/access-provider";
import { useCommittedCallback } from "@/lib/use-committed-callback";
import { useMediaQuery } from "@/lib/use-media-query";
import { MemoizedListItem } from "@/components/ui/memoized-list-item";
import { useStableRecords } from "@/lib/use-stable-records";
import { uiDateTimeFormat } from "@/lib/locale-format";
import { Pagination, useCursorPagination } from "@/components/ui/pagination";
import { EditorDialog } from "@/components/editor-dialog";
import { useConfirm } from "@/components/confirmation-provider";
import { requestErrorMessage, ApiRequestError, readApiData, fetchApiResponse as fetch } from "@/lib/api-fetch";
import { BookingRefreshScheduler } from "@/lib/booking-refresh-coordinator";
import { T, useLocalization, useT } from "@/components/localization-provider";
import { localizedCode, localizedTravelerLabel } from "@/components/localized-code";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { BookingChangeRequestPanel, type BookingChangeRequest } from "@/components/booking-change-request";
import { PageHeader } from "@/components/page-header";

import {
  AlertCircle,
  AlertTriangle,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Coins,
  DollarSign,
  DoorClosed,
  FileText,
  Filter,
  ChevronDown,
  ArrowUpRight,
  LoaderCircle,
  MapPin,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Send,
  Truck,
  User,
  Users,
  X,
  XCircle,
} from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";

function format24HourTime(timeStr: string | null | undefined): string {
  if (!timeStr) return "";
  const match = /^(\d{1,2}):(\d{2})/.exec(timeStr.trim());
  if (!match) return timeStr;
  const hour = parseInt(match[1]!, 10);
  const min = match[2]!;
  return `${String(hour).padStart(2, "0")}:${min}`;
}

function formatTime(timeStr: string | null | undefined): string {
  return format24HourTime(timeStr);
}

import { BookingManifestPanel } from "@/components/booking-manifest-dialog-content";
import type { BookingManifestDetail } from "@/components/booking-manifest-panel";
import { ActionMenu, ActionMenuItem, ActionMenuSeparator } from "@/components/ui/action-menu";
import { AnimatedTabs } from "@/components/ui/animated-tabs";
import { StatusBeacon } from "@/components/ui/status-beacon";
import { AppTooltip } from "@/components/ui/tooltip";
import { Button } from "@/components/access-button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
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
import { toast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { PendingEditorDialog } from "@/components/pending-editor-dialog";

function BookingPanelSkeleton() {
  return (
    <div className="space-y-3" role="status">
      <span className="sr-only"><T source="Loading booking details…" /></span>
      <Skeleton className="h-10 w-2/3 rounded-lg" />
      <Skeleton className="h-28 w-full rounded-xl" />
    </div>
  );
}

const BookingCollectionPanel = dynamic(() => import("./booking-collection-panel").then(m => m.BookingCollectionPanel), { loading: BookingPanelSkeleton });
const BookingExceptionPanel = dynamic(() => import("./booking-exception-panel").then(m => m.BookingExceptionPanel), { loading: BookingPanelSkeleton });
const BookingCorrectionPanel = dynamic(() => import("./booking-correction-panel").then(m => m.BookingCorrectionPanel), { loading: BookingPanelSkeleton });
const BusinessMessagePanel = dynamic(() => import("./business-message-panel").then(m => m.BusinessMessagePanel), { loading: BookingPanelSkeleton });
const BookingPickupDialog = lazy(() => import("./booking-pickup-dialog").then(m => ({ default: m.BookingPickupDialog })));
const BookingStatusCorrectionDialog = lazy(() => import("./booking-status-correction-dialog").then(m => ({ default: m.BookingStatusCorrectionDialog })));

export type Mode = "partner" | "platform";

type BookingFinancialPreview = { currencyCode: string; b2bEntitlement: string; fpCollections: string;
  settlementBeforeTransfers: string; expectedFpCollection: string | null; customerCurrencyCode: string | null;
  version: number; reviewToken: string };
export type SubmittedBooking = Readonly<{
  id: string;
  version?: number;
  officialReference: string;
  partnerCompanyId: string;
  productId: string | null;
  partnerReference?: string | null | undefined;
  approvalStatus: string;
  editedByPartner?: boolean;
  displayStatus?: string;
  completionStatus: string;
  financeStatus?: "PENDING" | "REVIEW_REQUIRED" | "POSTED";
  financialPostedAt?: string | null | undefined;
  exceptionStatus: string;
  exceptionCase: {
    status: string;
    kind: string;
    proposedAmount: string;
    currencyCode: string;
  } | null;
  cancelledEntitlementAmount?: string | null | undefined;
  isPartiallyCancelled?: boolean | undefined;
  pickupHotelName?: string | null | undefined;
  roomNumber?: string | null | undefined;
  unreadMessageCount?: number;
  rejectionReason?: string | null;
  withdrawalReason?: string | null;
  readinessStatus?: string | null | undefined;
  readinessFreshness?: { status: string } | undefined;
  requirementsSummary?: { state: "CURRENT" | "UNAVAILABLE"; missing: readonly { key: string; kind: string; title: string; passengerSlotLabel?: string | null }[] } | undefined;
  missingRequirements?: readonly { key: string; kind: string; title: string; passengerSlotLabel?: string | null; passengerOrdinal?: number | null }[] | null | undefined;
  serviceStartsAt?: string | null | undefined;
  departureLocalTime?: string | null | undefined;
  pickupArranged?: boolean;
  canArrangePickup?: boolean;
  pickupEditClosesAt?: string | null;
  pickupLocalTime: string | null;
  pickupPartnerNote: string | null;
  serviceDate: string;
  leadGuestName: string | null;
  leadGuestPhone?: string | null | undefined;
  adultCount?: number;
  childCount?: number;
  infantCount?: number;
  commercialSnapshot: {
    settlementCurrencyCode: string;
    settlementAmount: string;
    finalUsdAmount?: string;
    unitsPerUsd?: string;
  } | null;
  customerCurrencyCode?: string | null;
  customerSellingAmount?: string | null;
  declaredPartnerCollectionAmount?: string | null;
  customerCollectionMode?: "PARTNER" | "FOURTH_PIRAMIDA" | string | null;
  expectedFpCollectionAmount?: string | null;
  actualCollectedAmount?: string | null;
  actualCollectionUnconverted?: boolean;
  pendingCollectionRequest?: { id: string; amount: string; currencyCode: string; kind?: string } | null;
  isPartnerSettled?: boolean;
}>;

type PartnerWalletStatus = Readonly<{
  warningEnabled: boolean;
  warningActive: boolean;
  positiveActive: boolean;
}>;

/** Styles partner pill red/green only when wallet warnings are enabled; others remain neutral. */
function partnerWalletPillClass(status?: PartnerWalletStatus): string {
  if (status?.warningActive) {
    return "bg-rose-500/12 border-rose-500/40 text-rose-700 dark:bg-rose-500/15 dark:border-rose-400/40 dark:text-rose-400";
  }
  if (status?.positiveActive) {
    return "bg-emerald-500/12 border-emerald-500/40 text-emerald-700 dark:bg-emerald-500/15 dark:border-emerald-400/40 dark:text-emerald-400";
  }
  return "bg-muted/75 border-border text-foreground";
}

function PartnerAgencyPill({
  partnerName,
  status,
  title,
}: Readonly<{ partnerName: string; status?: PartnerWalletStatus | undefined; title?: string }>) {
  const pill = (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold leading-5 max-w-full shadow-2xs",
        partnerWalletPillClass(status),
        (status?.warningActive || status?.positiveActive) && "cursor-help"
      )}
    >
      {status?.warningActive ? (
        <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" />
      ) : status?.positiveActive ? (
        <CheckCircle2 aria-hidden="true" className="size-3.5 shrink-0" />
      ) : (
        <Building2 aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground/80" />
      )}
      <span className="truncate">{partnerName}</span>
    </span>
  );
  if (title && title !== partnerName) {
    return <AppTooltip content={title}>{pill}</AppTooltip>;
  }
  return pill;
}

function partnerWalletTitle(
  name: string,
  status: PartnerWalletStatus | undefined,
  translateUi: (source: string) => string,
): string {
  if (status?.warningActive) return translateUi("Agency wallet is negative — check payment standing before confirming upcoming bookings.");
  if (status?.positiveActive) return translateUi("Wallet warning alert is active on this agency despite a positive balance.");
  return name;
}

function GuestPhoneLink({ phone, title }: Readonly<{ phone: string; title: string }>) {
  return (
    <AppTooltip content={title}>
      <a
        href={`https://wa.me/${phone.replace(/[^\d+]/g, "").replace(/^\+/, "")}`}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex min-h-9 items-center gap-1 font-mono text-[11px] font-medium text-muted-foreground hover:text-foreground hover:underline transition-colors shrink-0 md:min-h-0"
      >
        <MessageSquare aria-hidden="true" className="size-3 shrink-0" />
        <bdi dir="ltr">{phone}</bdi>
      </a>
    </AppTooltip>
  );
}

function LeadGuestMeta({
  guest,
  phoneTitle,
}: Readonly<{ guest: { leadGuestName?: string | null | undefined; leadGuestPhone?: string | null | undefined }; phoneTitle: string }>) {
  if (!guest.leadGuestName && !guest.leadGuestPhone) return null;
  return (
    <div className="flex flex-col items-start gap-0.5 pt-0.5 text-xs min-w-0">
      {guest.leadGuestName && (
        <span className="inline-flex items-center gap-1 font-semibold text-foreground truncate max-w-full">
          <User aria-hidden="true" className="size-3 text-muted-foreground shrink-0" />
          <span className="truncate">{guest.leadGuestName}</span>
        </span>
      )}
      {guest.leadGuestPhone && <GuestPhoneLink phone={guest.leadGuestPhone} title={phoneTitle} />}
    </div>
  );
}

export type Draft = Readonly<{
  id: string;
  partnerCompanyId: string;
  version: number;
  updatedAt: string;
  approvalStatus: "DRAFT" | "CHANGES_REQUESTED";
  changeRequest?: BookingChangeRequest | null;
  officialReference: string | null;
  productId: string | null;
  serviceDate: string | null;
  departureLocalTime: string | null;
  pickupHotelName?: string | null;
  roomNumber: string | null;
  adultCount: number;
  childCount: number;
  infantCount: number;
  leadGuestName: string | null;
  leadGuestPhone: string | null;
  leadGuestEmail: string | null;
  partnerReference: string | null;
  notes: string | null;
  customerCollectionMode?: "PARTNER" | "FOURTH_PIRAMIDA" | string | null;
  customerCurrencyCode: string | null;
  customerSellingAmount: string | null;
  declaredPartnerCollectionAmount: string | null;
  expectedFpCollectionAmount: string | null;
  settlementCurrencyCode: string | null;
  requestedCapacityUnits: number | null;
  selectedOptionChoiceIds: readonly string[];
  promotionCode: string | null;
  unreadMessageCount?: number;
  rejectionReason?: string | null;
  withdrawalReason?: string | null;
}>;

export type Partner = Readonly<{
  id: string;
  legalName: string;
  displayName: string | null;
  status: string;
}>;

export type Product = Readonly<{
  id: string;
  name: string;
  status?: string;
}>;

export type UnifiedBookingRow = {
  isDraft: boolean;
  id: string;
  officialReference: string;
  partnerCompanyId: string;
  productId: string | null;
  leadGuestName: string | null;
  leadGuestPhone?: string | null | undefined;
  adultCount?: number | undefined;
  childCount?: number | undefined;
  infantCount?: number | undefined;
  serviceDate: string | null;
  departureTime: string | null;
  pickupArranged?: boolean;
  canArrangePickup?: boolean;
  pickupEditClosesAt?: string | null;
  pickupTime: string | null;
  pickupSummary: string | null;
  approvalStatus: string;
  editedByPartner?: boolean;
  displayStatus?: string;
  completionStatus?: string | undefined;
  financeStatus?: SubmittedBooking["financeStatus"] | undefined;
  financialPostedAt?: string | null | undefined;
  exceptionStatus?: string | undefined;
  exceptionCase?: SubmittedBooking["exceptionCase"] | undefined;
  cancelledEntitlementAmount?: string | null | undefined;
  isPartiallyCancelled?: boolean | undefined;
  commercialSummary: string | null;
  hasCommercialSnapshot: boolean;
  customerCollectionMode?: string | null;
  expectedFpCollectionAmount?: string | null;
  declaredPartnerCollectionAmount?: string | null;
  customerSellingAmount?: string | null;
  customerCurrencyCode?: string | null;
  hasCollection?: boolean;
  collectionFormatted?: string;
  hasActualCollection?: boolean;
  hasExpectedCollection?: boolean;
  collectedFormatted?: string;
  expectedFormatted?: string;
  actualCollectedAmount?: string | null;
  remainingAmount?: string;
  remainingNum?: number;
  isFullyCollected?: boolean;
  collectionCurrency?: string;
  pickupHotelName?: string | null | undefined;
  roomNumber?: string | null | undefined;
  pickupPartnerNote?: string | null | undefined;
  readinessStatus?: string | null | undefined;
  readinessFreshness?: { status: string } | undefined;
  requirementsSummary?: SubmittedBooking["requirementsSummary"] | undefined;
  missingRequirements?: readonly { key: string; kind: string; title: string; passengerSlotLabel?: string | null; passengerOrdinal?: number | null }[] | null | undefined;
  serviceStartsAt?: string | null | undefined;
  unreadMessageCount?: number;
  rejectionReason?: string | null;
  withdrawalReason?: string | null;
  hasPendingRestoration?: boolean;
  pendingCollectionRequest?: { id: string; amount: string; currencyCode: string; kind?: string } | null;
  pendingRestorationRequest?: {
    id: string;
    status: string;
    expiresAt: string | Date;
    reason?: string | null;
    createdAt?: string | Date;
  } | null;
  canRequestRestoration?: boolean;
  rawDraft?: Draft | undefined;
  rawSubmitted?: SubmittedBooking | undefined;
};

const readData = readApiData;

type BookingTableProps = Readonly<{
  mode: Mode;
  onNewReservation: () => void;
  onEditDraft: (draftId: string) => void;
  refreshKey?: number;
}>;

type StatusFilter =
  | "ALL"
  | "CONFIRMED"
  | "PICKUP_NEEDED"
  | "PICKUP_ASSIGNED"
  | "REVIEW"
  | "CHANGES_REQUESTED"
  | "DRAFTS"
  | "COMPLETED"
  | "EXCEPTIONS"
  | "NO_SHOW"
  | "CANCELLED"
  | "REJECTED";

export function BookingStatus({
  row,
  mode = "platform",
  onOpenCancellation,
  onOpenDetails,
  onOpenRestoration,
}: {
  row: UnifiedBookingRow;
  mode?: "platform" | "partner";
  onOpenCancellation?: (id: string) => void;
  onOpenDetails?: (id: string, targetSection?: string) => void;
  onOpenRestoration?: (id: string) => void;
}) {
  const router = useRouter();
  const t = useT();
  const isCancelled = row.exceptionStatus === "CANCELLED";
  const isNoShow = row.exceptionStatus === "NO_SHOW";
  const exception = isCancelled || isNoShow || ["REJECTED", "WITHDRAWN"].includes(row.approvalStatus);
  const pendingCancellation = row.exceptionCase?.status === "PENDING";
  const changes = row.approvalStatus === "CHANGES_REQUESTED";
  const complete = row.completionStatus === "COMPLETED";
  const confirmed = row.approvalStatus === "CONFIRMED" && !row.editedByPartner;
  const isPartiallyCancelled = Boolean(
    row.isPartiallyCancelled ||
    (row.cancelledEntitlementAmount && Number(row.cancelledEntitlementAmount) > 0 && !isCancelled)
  );
  const tone = exception ? "border-rose-500/20 bg-rose-500/10 text-rose-700 dark:text-rose-300" :
    pendingCancellation ? "border-amber-500/30 bg-amber-500/15 text-amber-800 dark:text-amber-200" :
    changes ? "border-amber-500/25 bg-amber-500/15 text-amber-800 dark:text-amber-300" :
    complete ? "border-border bg-muted text-muted-foreground" :
    confirmed ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" :
    row.isDraft ? "border-border bg-muted/60 text-muted-foreground" :
    "border-sky-500/25 bg-sky-500/10 text-sky-700 dark:text-sky-300";
  const beaconStatus = exception ? "rose" :
    pendingCancellation ? "amber" :
    changes ? "amber" :
    confirmed ? "emerald" :
    row.isDraft ? undefined : "sky";

  const isCancellationOrNoShow = isCancelled || isNoShow || pendingCancellation;

  const handleMainClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (pendingCancellation && mode === "platform") {
      router.push(`/approvals?tab=CANCELLATIONS&bookingId=${row.id}`);
      return;
    }
    if (isCancellationOrNoShow) {
      if (onOpenCancellation) {
        onOpenCancellation(row.id);
      } else if (onOpenDetails) {
        onOpenDetails(row.id, "cancellation");
      }
    } else if (onOpenDetails) {
      onOpenDetails(row.id);
    }
  };

  const handlePartialCancellationClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (pendingCancellation && mode === "platform") {
      router.push(`/approvals?tab=CANCELLATIONS&bookingId=${row.id}`);
      return;
    }
    if (onOpenCancellation) {
      onOpenCancellation(row.id);
    } else if (onOpenDetails) {
      onOpenDetails(row.id, "cancellation");
    }
  };

  return (
    <div className="inline-flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        onClick={handleMainClick}
        className={cn(
          "inline-flex max-w-full items-center gap-1.5 whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-semibold tracking-tight shadow-2xs transition-all cursor-pointer",
          tone,
          "hover:opacity-85 hover:shadow-xs active:scale-[0.98]"
        )}
      >
        {beaconStatus ? (
          <StatusBeacon status={beaconStatus} size="sm" ping={pendingCancellation || changes} />
        ) : (
          <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-current opacity-60" />
        )}
        <span>
          {isCancelled ? t("Cancelled") :
          isNoShow ? t("No show") :
          pendingCancellation ? t("Cancellation Pending") :
          complete ? t("Completed") :
          row.editedByPartner ? t("Awaiting review") : confirmed ? t("Confirmed") :
          changes ? t("Changes requested") :
          row.isDraft ? t("Draft") : localizedCode(row.approvalStatus, t)}
        </span>
      </button>

      {row.editedByPartner && <span className="text-xs font-semibold text-amber-700"><T source="Edited by partner" /></span>}
      {isPartiallyCancelled && (
        <AppTooltip content={t("Some guests cancelled on this booking. Click to view cancelled travelers, price difference, and fee.")}>
          <button
            type="button"
            onClick={handlePartialCancellationClick}
            className="inline-flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 dark:text-rose-300 shadow-2xs hover:bg-rose-500/20 hover:border-rose-500/50 transition-all cursor-pointer active:scale-[0.98]"
          >
            <span className="size-1 rounded-full bg-rose-500" />
            <T source="Partial cancellation" />
          </button>
        </AppTooltip>
      )}
      {row.hasPendingRestoration && (
        <AppTooltip
          content={
            mode === "platform"
              ? t("Partner requested to restore cancelled guests or booking. Click to review in Approvals.")
              : t("Your request to reinstate cancelled travelers is waiting for review. Click to view status.")
          }
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (mode === "platform") {
                router.push(`/approvals?tab=RESTORATIONS&bookingId=${row.id}`);
              } else if (onOpenRestoration) {
                onOpenRestoration(row.id);
              } else if (onOpenDetails) {
                onOpenDetails(row.id, "restoration");
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 dark:bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-200 shadow-2xs hover:bg-amber-500/20 hover:border-amber-500/60 transition-all cursor-pointer active:scale-[0.98]"
          >
            <StatusBeacon status="amber" size="sm" ping={true} />
            <RotateCcw className="size-3 text-amber-600 dark:text-amber-400 shrink-0" />
            <span><T source="Restoration pending" /></span>
          </button>
        </AppTooltip>
      )}
    </div>
  );
}


function DepartureReadinessBadges({ row, onClick }: { row: UnifiedBookingRow; onClick?: () => void }) {
  const t = useT();
  if (row.isDraft || row.approvalStatus !== "CONFIRMED" || row.exceptionStatus === "CANCELLED") return null;
  const summary = row.requirementsSummary;
  const missing = summary?.state === "CURRENT" ? summary.missing : Array.isArray(row.missingRequirements) ? row.missingRequirements : [];
  if (summary?.state === "UNAVAILABLE" || !summary && row.readinessFreshness?.status !== "CURRENT") return <button type="button" onClick={onClick} className="text-xs text-muted-foreground"><T source="Requirements need Admin review" /></button>;
  return <div className="flex flex-wrap gap-1.5">{missing.map(item => <button key={item.key} type="button" onClick={onClick} className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-200">
    {t("{item} missing", { item: t(item.title) })}{item.passengerSlotLabel ? " — " + localizedTravelerLabel(item.passengerSlotLabel, t) : ""}
  </button>)}</div>;
}

function FinanceStatus({
  status,
  onReview,
}: {
  status: SubmittedBooking["financeStatus"];
  onReview?: () => void;
}) {
  const t = useT();
  if (!status) return null;

  if (status === "REVIEW_REQUIRED" && onReview) {
    return (
      <AppTooltip content={t("Amount mismatch flagged before posting to statement. Click to review and fix.")}>
        <button
          type="button"
          onClick={onReview}
          className="mt-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-bold text-amber-900 bg-amber-500/20 border border-amber-500/40 hover:bg-amber-500/30 dark:text-amber-200 dark:bg-amber-500/25 transition shadow-2xs cursor-pointer"
        >
          <AlertTriangle className="size-3 text-amber-600 dark:text-amber-400 shrink-0" />
          <T source="Review blocked posting" />
        </button>
      </AppTooltip>
    );
  }

  return (
    <AppTooltip
      content={
        status === "POSTED"
          ? t("Charges and collections are posted to the partner statement.")
          : status === "REVIEW_REQUIRED"
          ? t("Flagged for admin accounting review before statement posting.")
          : t("Will post to the partner statement after the tour completes.")
      }
    >
      <p
        className={`mt-1.5 text-xs cursor-help inline-block ${
          status === "REVIEW_REQUIRED"
            ? "text-amber-800 dark:text-amber-300 font-semibold"
            : "text-muted-foreground"
        }`}
      >
        {status === "POSTED" ? (
          <T source="Finance posted" />
        ) : status === "REVIEW_REQUIRED" ? (
          <T source="Finance needs review" />
        ) : (
          <T source="Finance pending" />
        )}
      </p>
    </AppTooltip>
  );
}

function scrollToElementInDialog(elementId: string, extraOffset = 56) {
  if (typeof document === "undefined") return;
  const el = document.getElementById(elementId);
  if (!el) return;
  const scrollContainer =
    el.closest<HTMLElement>('[data-slot="dialog-body"]') ??
    el.closest<HTMLElement>(".overflow-y-auto");
  if (!scrollContainer) {
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }

  const containerRect = scrollContainer.getBoundingClientRect();
  const elRect = el.getBoundingClientRect();
  const currentScrollTop = scrollContainer.scrollTop;
  const targetScrollTop = currentScrollTop + (elRect.top - containerRect.top) - extraOffset;

  scrollContainer.scrollTo({
    top: Math.max(0, targetScrollTop),
    behavior: "smooth",
  });
}

function GuestBreakdown({ adultCount = 0, childCount = 0, infantCount = 0 }: { adultCount?: number | undefined; childCount?: number | undefined; infantCount?: number | undefined }) {
  const t = useT();
  const total = adultCount + childCount + infantCount;
  return <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs" aria-label={t("{adults} adults, {children} children, {infants} infants", { adults: adultCount, children: childCount, infants: infantCount })}>
    <span className="inline-flex items-center gap-1.5 font-semibold tabular-nums text-foreground"><Users aria-hidden="true" className="size-3.5 text-muted-foreground" />{total} <T source="pax" /></span>
    <span aria-hidden="true" className="text-[11px] tabular-nums text-muted-foreground">{[[adultCount, "AD"], [childCount, "CH"], [infantCount, "INF"]].filter(([count]) => Number(count) > 0).map(([count, label]) => count + " " + label).join(" · ")}</span>
  </div>;
}

function RowPickupAction({ mode, row, onOpen }: { mode: Mode; row: UnifiedBookingRow; onOpen: (id: string) => void }) {
  const t = useT();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!row.pickupEditClosesAt) return;
    const delay = Date.parse(row.pickupEditClosesAt) - Date.now();
    if (delay <= 0) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(delay + 10, 2147483647));
    return () => clearTimeout(timer);
  }, [row.pickupEditClosesAt]);
  const arranged = row.pickupArranged === true;
  const style = "gap-1.5 rounded-xl border-emerald-500/25 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300";
  if (mode === "partner") {
    return arranged ? (
      <AppTooltip content={t("View pickup time, hotel, and meeting instructions")}>
        <Button
          type="button"
          data-pickup-action
          size="sm"
          variant="outline"
          onClick={() => onOpen(row.id)}
          className={cn("h-8 gap-1.5 rounded-xl px-2.5 text-xs font-semibold cursor-pointer transition-all hover:scale-[1.02] active:scale-[0.98]", style)}
        >
          <Check className="size-3.5" aria-hidden="true" />
          <T source="Pickup arranged" />
        </Button>
      </AppTooltip>
    ) : null;
  }
  if (!row.canArrangePickup || !row.pickupEditClosesAt || Date.parse(row.pickupEditClosesAt) <= now) return null;
  return <Can permission="pickups.edit"><Button type="button" data-pickup-action size="sm" variant="outline" onClick={() => onOpen(row.id)} className={cn("h-8 gap-1.5 rounded-xl px-2 text-xs", arranged && style)}>{arranged ? <Check className="size-3.5" aria-hidden="true" /> : <Clock className="size-3.5" aria-hidden="true" />}<T source={arranged ? "Pickup arranged" : "Pickup"} /></Button></Can>;
}

export function BookingTable({ mode, onNewReservation, onEditDraft, refreshKey = 0 }: BookingTableProps) {
  const confirm = useConfirm();
  const translateUi = useT();
  const { locale, ready: languageReady } = useLocalization();
  const base = mode === "partner" ? "/api/partner/bookings" : "/api/platform/bookings";
  const router = useRouter();
  const params = useSearchParams();
  const linkedDraftId = params.get("draftId");
  const linkedBookingId = params.get("bookingId");
  const linkedSection = params.get("section");
  const linkedPickupId = params.get("pickupBookingId");
  const linkedRestorationId = params.get("restorationBookingId");
  useEffect(()=>{
    if(linkedRestorationId) {
      if (mode === "platform") {
        router.replace(`/approvals?tab=RESTORATIONS&bookingId=${linkedRestorationId}`);
      } else {
        setStatusBookingId(linkedRestorationId);
      }
    }
  },[linkedRestorationId, mode, router]);
  const linkedAction = params.get("action");
  const linkedCancellationId = params.get("cancellationBookingId") || (linkedAction === "cancellation" ? linkedBookingId : null);
  useEffect(() => {
    if (linkedCancellationId) setExceptionBookingId(linkedCancellationId);
  }, [linkedCancellationId]);
  const cancellationInteraction = useRef({busy:false,dirty:false});
  const [cancellationState,setCancellationState] = useState({busy:false,dirty:false});
  const cancellationClosePending = useRef(false);
  const handleCancellationInteraction = useCallback((value: {busy:boolean;dirty:boolean}) => {
    cancellationInteraction.current=value;
    setCancellationState(current=>current.busy===value.busy&&current.dirty===value.dirty?current:value);
  },[]);
  const closeCancellation = useCallback(async () => {
    if(cancellationInteraction.current.busy || cancellationClosePending.current)return;
    cancellationClosePending.current=true;
    try {
      if(cancellationInteraction.current.dirty && !await confirm({message:translateUi("Discard unsaved cancellation changes?")}))return;
      if(cancellationInteraction.current.busy)return;
    setExceptionBookingId("");
    if (params.get("action") === "cancellation" || params.get("cancellationBookingId")) {
      const query = new URLSearchParams(params.toString());
      query.delete("action");
      query.delete("cancellationBookingId");
      const currentPath = typeof window !== "undefined" ? window.location.pathname : (mode === "partner" ? "/partner/bookings" : "/bookings");
      router.replace(`${currentPath}${query.size ? `?${query}` : ""}`, { scroll: false });
    }
    } finally {cancellationClosePending.current=false;}
  }, [params, router, mode, confirm, translateUi]);
  const [pickupBookingId, setPickupBookingId] = useState("");
  const [statusBookingId, setStatusBookingId] = useState("");
  useEffect(() => { if (mode === "platform" && linkedPickupId) setPickupBookingId(linkedPickupId); }, [linkedPickupId, mode]);
  function closePickup() {
    setPickupBookingId("");
    if (linkedPickupId) { const query = new URLSearchParams(params.toString()); query.delete("pickupBookingId"); router.replace(`/bookings${query.size ? `?${query}` : ""}`, { scroll: false }); }
  }
  const linkedCollectionId = params.get("collectionBookingId");
  const linkedMessageId = params.get("messageBookingId");
  const previousLinkedBookingId = useRef<string | null>(null);
  const dismissedBookingId = useRef<string | null>(null);

  // Data State
  const [drafts, setDrafts] = useState<readonly Draft[]>([]);
  const [submitted, setSubmitted] = useState<readonly SubmittedBooking[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  const [rowOrder, setRowOrder] = useState<string[]>([]);
  const [partnerWarnings, setPartnerWarnings] = useState<Record<string, PartnerWalletStatus>>({});
  const [partners, setPartners] = useState<readonly Partner[]>([]);
  const [products, setProducts] = useState<readonly Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const hasLoaded = useRef(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Search & Filter
  const [search, setSearch] = useState("");
  const searchTerm = search.trim();
  const [searchReset, setSearchReset] = useState(0);
  function resetSearch() { setSearch(""); setSearchReset((value) => value + 1); }
  const getCairoDateOffset = useCallback((days = 0) => {
    const date = new Date(Date.now() + days * 86400000);
    const parts = uiDateTimeFormat("en-US", {
      timeZone: "Africa/Cairo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
    return `${part("year")}-${part("month")}-${part("day")}`;
  }, []);
  const applyServicePreset = useCallback((fromDays: number, toDays: number) => {
    setDateFilters((cur) => ({
      ...cur,
      serviceFrom: getCairoDateOffset(fromDays),
      serviceTo: getCairoDateOffset(toDays),
    }));
  }, [getCairoDateOffset]);
  const pickupQuery = params.get("pickup");
  const statusQuery = params.get("status") === "NO_SHOW" ? "CANCELLED" : params.get("status");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>(() => {
    if (pickupQuery === "assigned" || statusQuery === "PICKUP_ASSIGNED") {
      return "PICKUP_ASSIGNED";
    }
    if (mode === "platform" && (pickupQuery === "needed" || pickupQuery === "unassigned" || statusQuery === "PICKUP_NEEDED")) {
      return "PICKUP_NEEDED";
    }
    const validStatuses: StatusFilter[] = mode === "partner"
      ? ["ALL", "CONFIRMED", "PICKUP_ASSIGNED", "REVIEW", "CHANGES_REQUESTED", "DRAFTS", "COMPLETED", "EXCEPTIONS", "NO_SHOW", "CANCELLED", "REJECTED"]
      : ["ALL", "CONFIRMED", "PICKUP_NEEDED", "PICKUP_ASSIGNED", "REVIEW", "CHANGES_REQUESTED", "COMPLETED", "EXCEPTIONS", "NO_SHOW", "CANCELLED", "REJECTED"];
    return statusQuery && validStatuses.includes(statusQuery as StatusFilter) ? (statusQuery as StatusFilter) : "ALL";
  });
  useEffect(() => {
    if (pickupQuery === "assigned" || statusQuery === "PICKUP_ASSIGNED") {
      setStatusFilter("PICKUP_ASSIGNED");
      return;
    }
    if (mode === "platform" && (pickupQuery === "needed" || pickupQuery === "unassigned" || statusQuery === "PICKUP_NEEDED")) {
      setStatusFilter("PICKUP_NEEDED");
      return;
    }
    const validStatuses: StatusFilter[] = mode === "partner"
      ? ["ALL", "CONFIRMED", "PICKUP_ASSIGNED", "REVIEW", "CHANGES_REQUESTED", "DRAFTS", "COMPLETED", "EXCEPTIONS", "NO_SHOW", "CANCELLED", "REJECTED"]
      : ["ALL", "CONFIRMED", "PICKUP_NEEDED", "PICKUP_ASSIGNED", "REVIEW", "CHANGES_REQUESTED", "COMPLETED", "EXCEPTIONS", "NO_SHOW", "CANCELLED", "REJECTED"];
    if (statusQuery && validStatuses.includes(statusQuery as StatusFilter)) {
      setStatusFilter(statusQuery as StatusFilter);
    }
  }, [pickupQuery, statusQuery, mode]);
  const serviceFromQuery = params.get("serviceFrom") ?? params.get("serviceDateFrom") ?? "";
  const serviceToQuery = params.get("serviceTo") ?? params.get("serviceDateTo") ?? "";
  const validServiceDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
  const hasServiceRange = validServiceDate(serviceFromQuery) && validServiceDate(serviceToQuery) && serviceFromQuery <= serviceToQuery;
  const [dateFilters, setDateFilters] = useState(() => ({
    serviceFrom: hasServiceRange ? serviceFromQuery : "",
    serviceTo: hasServiceRange ? serviceToQuery : "",
    createdFrom: "",
    createdTo: "",
  }));
  useEffect(() => {
    if (hasServiceRange) {
      setDateFilters((current) => ({ ...current, serviceFrom: serviceFromQuery, serviceTo: serviceToQuery })); setFiltersOpen(true);
    }
  }, [hasServiceRange, serviceFromQuery, serviceToQuery]);
  const partnerCompanyQuery = mode === "platform" ? params.get("partnerCompanyId") ?? "" : "";
  const partnerCompanyFilter = /^[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(partnerCompanyQuery)
    ? partnerCompanyQuery : "";
  const summaryUrl = `${base}/summary${partnerCompanyFilter ? `?${new URLSearchParams({ partnerCompanyId: partnerCompanyFilter })}` : ""}`;
  const requestSequence = useRef(0);
  type BookingStats = { total: number; confirmed: number; pickupsNeeded?: number; pickupsAssigned?: number; review: number; changesRequested: number; draftCount: number; completed: number; cancelled: number; rejected: number };
  const [stats, setStats] = useState<BookingStats>({ total: 0, confirmed: 0, pickupsNeeded: 0, pickupsAssigned: 0, review: 0, changesRequested: 0, draftCount: 0, completed: 0, cancelled: 0, rejected: 0 });
  const [loadedSummaryUrl, setLoadedSummaryUrl] = useState<string | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const hasCurrentSummary = loadedSummaryUrl === summaryUrl;
  const displayCount = (count: number) => hasCurrentSummary ? count
    : summaryError === summaryUrl ? "—" : <span data-slot="skeleton" aria-hidden="true" className="inline-block h-2.5 w-3 rounded-full bg-muted" />;
  const pagination = useCursorPagination(JSON.stringify([base, statusFilter, searchTerm, dateFilters, partnerCompanyFilter]));
  const listUrl = useCallback(() =>
    `${base}/list?${new URLSearchParams({ pageSize: String(pagination.size), status: statusFilter,
      ...Object.fromEntries(Object.entries(dateFilters).filter(([, value]) => value)),
      ...(partnerCompanyFilter ? { partnerCompanyId: partnerCompanyFilter } : {}),
      ...(searchTerm ? { search: searchTerm } : {}), ...(pagination.cursor ? { cursor: pagination.cursor } : {}) })}`,
  [base, statusFilter, searchTerm, dateFilters, partnerCompanyFilter, pagination.cursor, pagination.size]);

  // Admin Decisions Modal State
  const [decisionBookingId, setDecisionBookingId] = useState("");
  const [decisionReviewedVersion, setDecisionReviewedVersion] = useState<number | undefined>();
  const [decisionKind, setDecisionKind] = useState<"request-changes" | "reject">("request-changes");
  const [decisionReason, setDecisionReason] = useState("");
  const [decisionSections, setDecisionSections] = useState<string[]>([]);
  const [decisionBusy, setDecisionBusy] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);

  // Completion Review State
  const [completionReview, setCompletionReview] = useState<{
    bookingId: string;
    reasons: string[];
    canApprove: boolean;
    financialPreview?: BookingFinancialPreview;
    loadRequired?: boolean;
  } | null>(null);
  const [completionReason, setCompletionReason] = useState("");
  const [completionBusy, setCompletionBusy] = useState(false);
  const linkedFinancialReviewId = params.get("financialReviewBookingId");
  useEffect(() => {
    if (mode === "platform" && linkedFinancialReviewId) {
      setCompletionReason("");
      setCompletionReview({ bookingId: linkedFinancialReviewId, reasons: [], canApprove: false, loadRequired: true });
    }
  }, [linkedFinancialReviewId, mode]);

  // Sub-Panels Modal State
  const [collectionBookingId, setCollectionBookingId] = useState("");
  const [voucherBookingId, setVoucherBookingId] = useState("");
  const [exceptionBookingId, setExceptionBookingId] = useState("");
  const [messageBookingId, setMessageBookingId] = useState("");
  const [messageBookingRef, setMessageBookingRef] = useState<string | null>(null);

  // Withdrawal Modal State
  const [withdrawTarget, setWithdrawTarget] = useState<{
    id: string;
    reference: string | null;
    tourName: string | null;
    leadGuestName: string | null;
    isDraft: boolean;
  } | null>(null);
  const [withdrawReason, setWithdrawReason] = useState("");
  const [withdrawBusy, setWithdrawBusy] = useState(false);
  const [withdrawError, setWithdrawError] = useState<string | null>(null);
  useEffect(() => {
    if (!messageBookingId) return;
    setSubmitted((prev) =>
      prev.map((b) => (b.id === messageBookingId ? { ...b, unreadMessageCount: 0 } : b))
    );
    setDrafts((prev) =>
      prev.map((d) => (d.id === messageBookingId ? { ...d, unreadMessageCount: 0 } : d))
    );
  }, [messageBookingId]);
  useEffect(() => {
    if (!messageBookingId) {
      setMessageBookingRef(null);
      return;
    }
    const local = submitted.find((item) => item.id === messageBookingId);
    if (local?.officialReference) {
      setMessageBookingRef(local.officialReference);
      return;
    }
    const controller = new AbortController();
    fetch(`${base}/submitted/${encodeURIComponent(messageBookingId)}`, { signal: controller.signal })
      .then(readData<{ officialReference?: string | null }>)
      .then((data) => {
        if (data?.officialReference) setMessageBookingRef(data.officialReference);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [messageBookingId, submitted, base]);
  const [correctionBookingId, setCorrectionBookingId] = useState("");
  const [correctionDirty, setCorrectionDirty] = useState(false), [correctionBusy, setCorrectionBusy] = useState(false);
  useEffect(() => { setCorrectionDirty(false); setCorrectionBusy(false); }, [correctionBookingId]);
  const [manifestBookingId, setManifestBookingId] = useState("");
  const [manifestTargetSection, setManifestTargetSection] = useState<string | null>(null);
  const [manifestCanEdit, setManifestCanEdit] = useState(false);
  const [manifestReviewedVersion, setManifestReviewedVersion] = useState<number | undefined>();
  useEffect(() => { setManifestCanEdit(false); setManifestReviewedVersion(undefined); }, [manifestBookingId]);
  const [linkedManifest, setLinkedManifest] = useState<{ row: UnifiedBookingRow; productName: string | null; partnerName: string | null; detail: BookingManifestDetail } | null>(null);
  const [selectedSnapshot, setSelectedSnapshot] = useState<UnifiedBookingRow | null>(null);
  const openedFromList = useRef<string | null>(null);
  const [dataRevision, setDataRevision] = useState(0);
  const schedulerRef = useRef<BookingRefreshScheduler | null>(null);
  const loadedQuery = useRef<string | null>(null);
  const requestRef = useRef<(signal: AbortSignal) => Promise<void>>(async () => {});
  const lastCursorReset = useRef<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    if (linkedBookingId !== previousLinkedBookingId.current) {
      dismissedBookingId.current = null;
    }

    if (linkedDraftId) {
      onEditDraft(linkedDraftId);
    } else if (linkedBookingId && !linkedMessageId && linkedAction !== "cancellation" && !linkedRestorationId && !linkedPickupId) {
      if (dismissedBookingId.current !== linkedBookingId && openedFromList.current !== linkedBookingId) {
        const isKnownDraft = drafts.some(
          (d) => d.id === linkedBookingId && ["DRAFT", "CHANGES_REQUESTED"].includes(d.approvalStatus)
        );
        if (isKnownDraft) {
          onEditDraft(linkedBookingId);
        } else {
          // A notification can target a Booking excluded by the current filter.
          // Resolve its authorized lifecycle before choosing the editor/detail.
          void fetch(`${base}/submitted/${encodeURIComponent(linkedBookingId)}`, { signal: controller.signal }).then(readData<BookingManifestDetail & SubmittedBooking & { hasConfirmedCommitment: boolean; product?: { name: string } | null; partnerCompany?: { legalName: string; displayName: string | null } }>).then(value => {
            if (!value || value.id !== linkedBookingId || typeof value.approvalStatus !== "string" || typeof value.hasConfirmedCommitment !== "boolean") throw new Error("The service returned an unexpected response. Please try again.");
            if (controller.signal.aborted || dismissedBookingId.current === linkedBookingId) return;
            if (!value.hasConfirmedCommitment && ["DRAFT", "CHANGES_REQUESTED"].includes(value.approvalStatus)) onEditDraft(linkedBookingId);
            else {
              const fpNum = value.expectedFpCollectionAmount ? parseFloat(value.expectedFpCollectionAmount) : 0;
              const hasColl = Number.isFinite(fpNum) && fpNum > 0;
              const fmtAmount = Number.isInteger(fpNum) ? fpNum.toString() : fpNum.toFixed(2);
              setLinkedManifest({ row: { id: value.id, isDraft: false, officialReference: value.officialReference ?? value.id,
                approvalStatus: value.approvalStatus, completionStatus: value.completionStatus, exceptionStatus: value.exceptionStatus,
                partnerCompanyId: value.partnerCompanyId, productId: value.productId, leadGuestName: value.leadGuestName,
                leadGuestPhone: value.leadGuestPhone ?? null,
                serviceDate: value.serviceDate?.slice(0, 10) ?? null, departureTime: value.departureLocalTime ?? null,
                pickupTime: value.pickupLocalTime ?? null, pickupSummary: null, commercialSummary: null,
                hasCommercialSnapshot: Boolean(value.hasConfirmedCommitment),
                customerCollectionMode: value.customerCollectionMode ?? null,
                expectedFpCollectionAmount: value.expectedFpCollectionAmount ?? null,
                customerCurrencyCode: value.customerCurrencyCode ?? null,
                hasCollection: hasColl,
                collectionFormatted: hasColl ? `${fmtAmount} ${value.customerCurrencyCode || "USD"}` : "0" },
                productName: value.product?.name ?? null, partnerName: value.partnerCompany?.displayName ?? value.partnerCompany?.legalName ?? null, detail: value });
              openedFromList.current = linkedBookingId;
              if (linkedSection) setManifestTargetSection(linkedSection);
              setManifestBookingId(linkedBookingId);
            }
          }).catch(cause => { if (!controller.signal.aborted) setError(requestErrorMessage(cause, "Unable to open booking details.")); });
        }
      }
    } else if (previousLinkedBookingId.current && !linkedBookingId) {
      openedFromList.current = null;
      setLinkedManifest(null);
      setManifestBookingId("");
    }
    previousLinkedBookingId.current = linkedBookingId;

    if (linkedCollectionId) {
      setCollectionBookingId(linkedCollectionId);
    }
    if (linkedMessageId) {
      setMessageBookingId(linkedMessageId);
    }
    return () => controller.abort();
  }, [base, drafts, linkedAction, linkedBookingId, linkedCollectionId, linkedDraftId, linkedMessageId, linkedPickupId, linkedRestorationId, linkedSection, onEditDraft]);

  useEffect(() => {
    if (linkedSection) {
      setManifestTargetSection(linkedSection);
    }
  }, [linkedSection]);

  useEffect(() => {
    function handleScrollSection(e: Event) {
      const sec = (e as CustomEvent<{ section: string }>).detail?.section;
      if (sec) {
        setManifestTargetSection(sec);
      }
    }
    window.addEventListener("booking:scroll-section", handleScrollSection);
    return () => window.removeEventListener("booking:scroll-section", handleScrollSection);
  }, []);

  const loadData = useCallback(
    async (signal: AbortSignal) => {
      if (!languageReady) return;
      const sequence = ++requestSequence.current;
      if (hasLoaded.current) setRefreshing(true);
      if (!hasLoaded.current) setLoading(true);
      const isCurrent = () => !signal.aborted && sequence === requestSequence.current;

      const summaryRequest = fetch(summaryUrl, { cache: "no-store", signal }).then(readData<BookingStats>).then(summary => {
        if (!isCurrent()) return;
        if (!summary || (["total", "confirmed", "review", "changesRequested", "draftCount", "completed", "cancelled"] as const).some(key => {
          const value = summary[key];
          return !Number.isInteger(value) || value < 0;
        })) throw new Error("The service returned an unexpected response. Please try again.");
        setStats({ ...summary, rejected: summary.rejected ?? 0 });
        setLoadedSummaryUrl(summaryUrl);
        setSummaryError(null);
      }).catch(() => {
        if (isCurrent()) setSummaryError(summaryUrl);
      });

      try {
        const page = await fetch(listUrl(), { cache: "no-store", signal }).then(readData<{ drafts: Draft[]; submitted: SubmittedBooking[];
          order: string[]; products: Product[]; partners: Partner[]; total: number; nextCursor: string | null }>);
        if (!isCurrent()) return;
        const identity = (row: unknown) => row && typeof row === "object" && "id" in row && typeof row.id === "string";
        if (!page || !Array.isArray(page.drafts) || !Array.isArray(page.submitted) || ![...page.drafts, ...page.submitted].every(row => identity(row) && typeof row.approvalStatus === "string") ||
          !Array.isArray(page.order) || !page.order.every(id => typeof id === "string") || !Array.isArray(page.products) || !page.products.every(identity) || !Array.isArray(page.partners) || !page.partners.every(identity) ||
          !Number.isInteger(page.total) || page.total < 0 || !(page.nextCursor === null || typeof page.nextCursor === "string")) {
          throw new Error("The service returned an unexpected response. Please try again.");
        }
        hasLoaded.current = true;
        setDrafts(page.drafts); setSubmitted(page.submitted); setRowOrder(page.order);
        setNextCursor(page.nextCursor); setTotal(page.total); setProducts(page.products); setPartners(page.partners);
        setError(null);
        setDataRevision((value) => value + 1);
        return true;
      } catch (err) {
        if (!isCurrent()) return;
        if (err instanceof ApiRequestError && err.status === 409 && pagination.cursor && lastCursorReset.current !== pagination.cursor) {
          lastCursorReset.current = pagination.cursor;
          setNotice("This page changed. Showing the first page.");
          pagination.reset({ scroll: false });
          return;
        }
        setError(requestErrorMessage(err, "Unable to load reservations."));
        return false;
      } finally {
        if (isCurrent()) { setLoading(false); setRefreshing(false); }
        await summaryRequest;
      }
    },
    [summaryUrl, languageReady, listUrl, pagination.cursor, pagination.reset, translateUi],
  );
  requestRef.current = async signal => { await loadData(signal); };

  useEffect(() => {
    const scheduler = new BookingRefreshScheduler({ request: (signal) => requestRef.current(signal) });
    schedulerRef.current = scheduler;
    // React development replay creates a new scheduler after disposing the
    // first one. Its query must load even if the previous timer never ran.
    loadedQuery.current = null;
    scheduler.setVisible(document.visibilityState === "visible");
    let lastForegroundAt = 0;

    const handleNotificationsChanged = () => scheduler.invalidate("remote");
    const handleBookingRefresh = (event: Event) => {
      const remote = (event as CustomEvent<{ remote?: boolean }>).detail?.remote !== false;
      if (remote) scheduler.invalidate("remote");
      else scheduler.refreshNow("local");
    };
    const handleVisibilityChange = () => {
      const visible = document.visibilityState === "visible";
      scheduler.setVisible(visible);
      if (visible) lastForegroundAt = Date.now();
    };
    const handleFocus = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      // visibilitychange and focus arrive together; one foreground snapshot is enough.
      if (now - lastForegroundAt < 1000) return;
      lastForegroundAt = now;
      scheduler.invalidate("foreground");
    };
    // Disconnected visible screens reconcile quickly; healthy streams retain
    // the slower safety refresh. The scheduler still bounds/coalesces reads.
    const fallback = setInterval(() => {
      if (!liveNotificationsConnected() && document.visibilityState === "visible") scheduler.invalidate("fallback");
    }, 10000);
    const safetyRefresh = setInterval(() => scheduler.invalidate("fallback"), 60000);

    const handleFinanceUpdated = () => scheduler.invalidate("remote");
    window.addEventListener("notifications:changed", handleNotificationsChanged);
    window.addEventListener("bookings:refresh", handleBookingRefresh);
    window.addEventListener("finance:updated", handleFinanceUpdated);
    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        channel = new BroadcastChannel("fp_finance_sync");
        channel.onmessage = () => handleFinanceUpdated();
      }
    } catch {}

    return () => {
      clearInterval(fallback);
      clearInterval(safetyRefresh);
      window.removeEventListener("notifications:changed", handleNotificationsChanged);
      window.removeEventListener("bookings:refresh", handleBookingRefresh);
      window.removeEventListener("finance:updated", handleFinanceUpdated);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (channel) channel.close();
      scheduler.dispose();
      if (schedulerRef.current === scheduler) schedulerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!languageReady) return;
    const query = JSON.stringify([listUrl(), locale]);
    if (loadedQuery.current === query) return;
    loadedQuery.current = query;
    schedulerRef.current?.queryChanged();
  }, [languageReady, listUrl, locale]);

  const previousRefreshKey = useRef(refreshKey);
  useEffect(() => {
    if (previousRefreshKey.current === refreshKey) return;
    previousRefreshKey.current = refreshKey;
    schedulerRef.current?.refreshNow("local");
  }, [refreshKey]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 8000);
    return () => clearTimeout(timer);
  }, [notice]);

  const requestRefreshNow = useCallback(() => { schedulerRef.current?.refreshNow("local"); }, []);



  const pickupSaved = useCommittedCallback(async (saved: SavedPickup) => {
    ++requestSequence.current;
    setSubmitted(rows => rows.map(row => row.id === saved.id ? { ...row, ...saved } : row));
    const refreshed = await loadData(new AbortController().signal);
    if (!refreshed) throw new Error("Pickup was saved, but booking data could not refresh.");
  });

  // Partners & Products maps
  const warningPartnerIds = [...new Set([...submitted.map(row=>row.partnerCompanyId),...drafts.map(row=>row.partnerCompanyId)])].sort().join(",");
  useEffect(()=>{
    if(mode!=="platform" || !warningPartnerIds)return;let alive=true;const abort=new AbortController();
    const load=()=>fetch(`${base}/partner-wallet-warnings?ids=${encodeURIComponent(warningPartnerIds)}`,{cache:"no-store",signal:abort.signal}).then(readApiData<readonly {partnerId:string;warningEnabled?:boolean;warningActive:boolean;positiveActive:boolean}[]>).then(rows=>{if(alive)setPartnerWarnings(Object.fromEntries(rows.map(row=>[row.partnerId,{warningEnabled:Boolean(row.warningEnabled),warningActive:row.warningActive,positiveActive:Boolean(row.positiveActive)}])));}).catch(()=>{});
    void load();const timer=setInterval(()=>{if(document.visibilityState==="visible")void load();},15000);window.addEventListener("finance:updated",load);window.addEventListener("wallet:updated",load);
    return ()=>{alive=false;abort.abort();clearInterval(timer);window.removeEventListener("finance:updated",load);window.removeEventListener("wallet:updated",load);};
  },[mode,base,warningPartnerIds]);
  const stablePartners = useStableRecords(partners);
  const stableProducts = useStableRecords(products);
  const partnerMap = useMemo(() => {
    return new Map(stablePartners.map((p) => [p.id, p.displayName || p.legalName]));
  }, [stablePartners]);

  const productMap = useMemo(() => {
    return new Map(stableProducts.map((p) => [p.id, p.name]));
  }, [stableProducts]);

  // Unified Rows for presentation
  const unifiedRows = useMemo(() => {
    const list: UnifiedBookingRow[] = [];

    // Drafts
    for (const d of drafts) {
      const fpNum = d.expectedFpCollectionAmount ? parseFloat(d.expectedFpCollectionAmount) : 0;
      const hasCollection = Number.isFinite(fpNum) && fpNum > 0;
      const formattedAmount = Number.isInteger(fpNum) ? fpNum.toString() : fpNum.toFixed(2);
      const collectionFormatted = hasCollection
        ? `${formattedAmount} ${d.customerCurrencyCode || "USD"}`
        : "0";

      list.push({
        isDraft: true,
        id: d.id,
        officialReference: d.officialReference ?? `Draft #${d.id.slice(0, 6)}`,
        partnerCompanyId: d.partnerCompanyId,
        productId: d.productId,
        leadGuestName: d.leadGuestName,
        leadGuestPhone: d.leadGuestPhone ?? null,
        adultCount: d.adultCount,
        childCount: d.childCount,
        infantCount: d.infantCount,
        serviceDate: d.serviceDate,
        departureTime: d.departureLocalTime,
        pickupTime: null,
        pickupHotelName: d.pickupHotelName ?? null,
        roomNumber: d.roomNumber ?? null,
        pickupPartnerNote: null,
        pickupSummary: translateUi("Hotel pickup"),
        approvalStatus: d.approvalStatus,
        unreadMessageCount: d.unreadMessageCount ?? 0,
        rejectionReason: (d as any).rejectionReason ?? null,
        withdrawalReason: (d as any).withdrawalReason ?? null,
        hasCommercialSnapshot: false,
        commercialSummary: d.customerSellingAmount
          ? `${d.customerSellingAmount} ${d.customerCurrencyCode ?? "USD"}`
          : null,
        customerCollectionMode: d.customerCollectionMode ?? null,
        expectedFpCollectionAmount: d.expectedFpCollectionAmount ?? null,
        declaredPartnerCollectionAmount: d.declaredPartnerCollectionAmount ?? null,
        customerSellingAmount: d.customerSellingAmount ?? null,
        customerCurrencyCode: d.customerCurrencyCode ?? null,
        hasCollection: false,
        hasActualCollection: false,
        hasExpectedCollection: false,
        collectedFormatted: "0",
        expectedFormatted: "0",
        collectionFormatted: "0",
        actualCollectedAmount: null,
        remainingAmount: "0",
        remainingNum: 0,
        collectionCurrency: d.customerCurrencyCode || "USD",
        rawDraft: d,
      });
    }

    // Submitted Bookings
    for (const s of submitted) {
      const isCancelledOrWithdrawn = s.approvalStatus === "CANCELLED" || s.approvalStatus === "WITHDRAWN" || s.exceptionStatus === "CANCELLED" || s.exceptionStatus === "NO_SHOW";
      const currency = s.customerCurrencyCode || s.commercialSnapshot?.settlementCurrencyCode || "USD";
      const collectedNum = s.actualCollectedAmount ? parseFloat(s.actualCollectedAmount) : 0;
      const hasActualCollection = s.actualCollectedAmount != null && Number.isFinite(collectedNum);

      const declaredNum = s.declaredPartnerCollectionAmount ? parseFloat(s.declaredPartnerCollectionAmount) : 0;
      const expectedFpNum = s.expectedFpCollectionAmount ? parseFloat(s.expectedFpCollectionAmount) : 0;
      const targetCollectionNum = expectedFpNum > 0 ? expectedFpNum : declaredNum;
      const hasExpectedCollection = !isCancelledOrWithdrawn && Number.isFinite(targetCollectionNum) && targetCollectionNum > 0;
      const expectedFormatted = hasExpectedCollection
        ? `${Number.isInteger(targetCollectionNum) ? targetCollectionNum.toString() : targetCollectionNum.toFixed(2)} ${currency}`
        : "0";

      // If the admin didn't record any manual collection, but the tour is completed (and not cancelled),
      // it was automatically collected upon tour finish.
      const isAutoCollectedOnFinish = !isCancelledOrWithdrawn && !hasActualCollection && !s.actualCollectionUnconverted && !s.pendingCollectionRequest && hasExpectedCollection && s.completionStatus === "COMPLETED" && Boolean(s.financialPostedAt);
      const effectiveCollectedNum = isAutoCollectedOnFinish ? targetCollectionNum : collectedNum;
      const effectiveHasActualCollection = hasActualCollection || isAutoCollectedOnFinish;
      const collectedFormatted = effectiveHasActualCollection
        ? `${Number.isInteger(effectiveCollectedNum) ? effectiveCollectedNum.toString() : effectiveCollectedNum.toFixed(2)} ${currency}`
        : "0";

      const totalTourAmount = s.commercialSnapshot
        ? parseFloat(s.commercialSnapshot.settlementAmount)
        : (s.customerSellingAmount ? parseFloat(s.customerSellingAmount) : (hasExpectedCollection ? targetCollectionNum : 0));

      const targetCollectionTarget = hasExpectedCollection ? targetCollectionNum : totalTourAmount;
      const remainingNum = isAutoCollectedOnFinish
        ? 0
        : hasActualCollection
        ? Math.max(0, targetCollectionTarget - collectedNum)
        : hasExpectedCollection
        ? targetCollectionNum
        : 0;
      const remainingFormatted = Number.isInteger(remainingNum) ? remainingNum.toString() : remainingNum.toFixed(2);

      const isFullyCollected = !isCancelledOrWithdrawn && effectiveHasActualCollection && remainingNum === 0 && effectiveCollectedNum > 0;

      list.push({
        isDraft: false,
        id: s.id,
        officialReference: s.officialReference,
        partnerCompanyId: s.partnerCompanyId,
        productId: s.productId,
        leadGuestName: s.leadGuestName,
        leadGuestPhone: s.leadGuestPhone ?? null,
        adultCount: s.adultCount,
        childCount: s.childCount,
        infantCount: s.infantCount,
        serviceDate: s.serviceDate ? s.serviceDate.slice(0, 10) : null,
        departureTime: s.departureLocalTime ?? (s.serviceStartsAt ? s.serviceStartsAt.slice(11, 16) : null),
        pickupTime: s.pickupLocalTime,
        pickupArranged: s.pickupArranged ?? false, canArrangePickup: s.canArrangePickup ?? false, pickupEditClosesAt: s.pickupEditClosesAt ?? null,
        pickupHotelName: s.pickupHotelName ?? null,
        roomNumber: s.roomNumber ?? null,
        pickupPartnerNote: s.pickupPartnerNote ?? null,
        pickupSummary: translateUi("Hotel pickup"),
        approvalStatus: s.approvalStatus, editedByPartner: s.editedByPartner ?? false, displayStatus: s.displayStatus ?? s.approvalStatus,
        completionStatus: s.completionStatus,
        financeStatus: s.financeStatus,
        financialPostedAt: s.financialPostedAt,
        exceptionStatus: s.exceptionStatus,
        exceptionCase: s.exceptionCase,
        cancelledEntitlementAmount: s.cancelledEntitlementAmount,
        isPartiallyCancelled: s.isPartiallyCancelled,
        readinessStatus: s.readinessStatus, readinessFreshness: s.readinessFreshness,
        requirementsSummary: s.requirementsSummary,
        missingRequirements: s.missingRequirements,
        serviceStartsAt: s.serviceStartsAt,
        unreadMessageCount: s.unreadMessageCount ?? 0,
        rejectionReason: (s as any).rejectionReason ?? null,
        withdrawalReason: (s as any).withdrawalReason ?? null,
        hasCommercialSnapshot: Boolean(s.commercialSnapshot),
        commercialSummary: s.commercialSnapshot
          ? `${s.commercialSnapshot.settlementAmount} ${s.commercialSnapshot.settlementCurrencyCode}`
          : s.customerSellingAmount
          ? `${s.customerSellingAmount} ${s.customerCurrencyCode ?? "USD"}`
          : null,
        customerCollectionMode: s.customerCollectionMode ?? null,
        expectedFpCollectionAmount: s.expectedFpCollectionAmount ?? null,
        declaredPartnerCollectionAmount: s.declaredPartnerCollectionAmount ?? null,
        customerSellingAmount: s.customerSellingAmount ?? null,
        customerCurrencyCode: s.customerCurrencyCode ?? null,
        hasCollection: effectiveHasActualCollection || hasExpectedCollection,
        hasActualCollection: effectiveHasActualCollection,
        hasExpectedCollection,
        collectedFormatted,
        expectedFormatted,
        collectionFormatted: effectiveHasActualCollection ? collectedFormatted : expectedFormatted,
        actualCollectedAmount: s.actualCollectedAmount ?? (isAutoCollectedOnFinish ? String(targetCollectionNum) : null),
        isFullyCollected,
        remainingAmount: remainingFormatted,
        remainingNum,
        collectionCurrency: currency,
        pendingCollectionRequest: s.pendingCollectionRequest ?? null,
        hasPendingRestoration: Boolean((s as any).pendingRestorationRequest || (s as any).hasPendingRestoration),
        pendingRestorationRequest: (s as any).pendingRestorationRequest ?? null,
        canRequestRestoration: (s as any).canRequestRestoration ?? false,
        rawSubmitted: s,
      });
    }

    const positions = new Map(rowOrder.map((id, index) => [id, index]));
    return list.sort((a, b) => {
      // Ranking and cursor ordering are authoritative across all server pages.
      return (positions.get(a.id) ?? 0) - (positions.get(b.id) ?? 0);
    });
  }, [drafts, submitted, translateUi, rowOrder, searchTerm]);

  const filteredRows = useStableRecords(unifiedRows);

  // Admin Actions (Confirm, Review, Request Changes, Reject)
  const handleAdminAction = useCommittedCallback(async function handleAdminAction(
    bookingId: string,
    action: "review" | "confirm" | "request-changes" | "reject",
    reviewedVersion?: number,
  ) {
    setDecisionBusy(true);
    setDecisionError(null);
    setError(null);
    setNotice(null);

    try {
      const response = await fetch(`${base}/submitted/${encodeURIComponent(bookingId)}/${action}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          action === "request-changes"
            ? { expectedVersion: reviewedVersion, reason: decisionReason.trim(), affectedSections: decisionSections }
            : action === "reject"
              ? { expectedVersion: reviewedVersion, reason: decisionReason.trim() }
              : { expectedVersion: reviewedVersion },
        ),
      });

      await readData<unknown>(response);
      setDecisionBookingId("");
      setDecisionReason("");
      setDecisionSections([]);
      const noticeText =
        action === "confirm"
          ? "ðŸŽ‰ Booking confirmed! Commercial terms and capacity are locked."
          : action === "review"
            ? "Booking moved to review."
            : action === "request-changes"
              ? "Changes requested from partner; reservation hold released."
              : "Booking rejected; reservation hold released.";
      if (action === "confirm") {
        toast.success(noticeText, { title: translateUi("Booking Confirmed") });
      } else if (action === "reject") {
        toast.error(noticeText, { title: translateUi("Booking Rejected") });
      } else if (action === "request-changes") {
        toast.warning(noticeText, { title: translateUi("Changes Requested") });
      } else {
        toast.info(noticeText, { title: translateUi("Under Review") });
      }
      setNotice(null);
      requestRefreshNow();
    } catch (cause) {
      const message = requestErrorMessage(cause, `Unable to ${action} booking.`);
      setError(message); setDecisionError(message);
    } finally {
      setDecisionBusy(false);
    }
  });

  // Completion Action
  const handleCompletionAction = useCommittedCallback(async function handleCompletionAction(
    bookingId: string,
    action: "ready-to-complete" | "complete",
    approveReviewReason: string | null = null,
  ) {
    setError(null);
    setNotice(null);
    setCompletionBusy(true);
    try {
      const result = await fetch(
        `${base}/submitted/${encodeURIComponent(bookingId)}/${action}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(action === "complete" ? { approveReviewReason,
            ...(approveReviewReason && completionReview?.financialPreview ? { expectedVersion: completionReview.financialPreview.version, reviewToken: completionReview.financialPreview.reviewToken } : {}) } : {}),
        },
      ).then(readData<{ status?: string; reasons?: string[]; canApprove?: boolean; financialPreview?: BookingFinancialPreview }>);

      if (result.status === "REVIEW_REQUIRED") {
        setCompletionReview({
          bookingId,
          reasons: result.reasons ?? [],
          canApprove: result.canApprove ?? false,
          ...(result.financialPreview ? { financialPreview: result.financialPreview } : {}),
        });
        setCompletionReason("");
        toast.warning("The tour is Completed. Review the finances before posting to the partner ledger.", {
          title: translateUi("Financial Review Required"),
        });
      } else {
        setCompletionReview(null);
        setCompletionReason("");
        toast.success(
          action === "complete"
            ? "Financial settlement posted to partner ledger."
            : "Tour marked Completed. Finance can be handled separately.",
          { title: translateUi("Tour Completed") },
        );
      }
      setNotice(null);
      requestRefreshNow();
    } catch (cause) {
      const message = requestErrorMessage(cause, "Unable to complete booking.");
      toast.error(message, { title: translateUi("Completion Error") });
    } finally {
      setCompletionBusy(false);
    }
  });

  const handleWithdrawClick = useCallback(function handleWithdrawClick(row: UnifiedBookingRow) {
    const tourName = row.productId ? (productMap.get(row.productId) ?? null) : null;
    setWithdrawTarget({
      id: row.id,
      reference: row.officialReference,
      tourName,
      leadGuestName: row.leadGuestName,
      isDraft: row.isDraft,
    });
    setWithdrawReason("");
    setWithdrawError(null);
    setWithdrawBusy(false);
  }, [productMap]);

  const executeWithdraw = useCommittedCallback(async function executeWithdraw() {
    if (!withdrawTarget || withdrawBusy) return;
    setWithdrawBusy(true);
    setWithdrawError(null);
    try {
      const endpoint = `${base}/${withdrawTarget.isDraft ? "drafts" : "submitted"}/${encodeURIComponent(withdrawTarget.id)}/withdraw`;
      const fallbackReason = mode === "partner" ? "Withdrawn by Partner" : "Withdrawn by Platform Admin";
      const customReason = withdrawReason.trim();
      const reason = customReason ? customReason : fallbackReason;
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      await readData<unknown>(response);
      toast.info("Booking withdrawn.", { title: translateUi("Booking Withdrawn") });
      setWithdrawTarget(null);
      setWithdrawReason("");
      setNotice(null);
      requestRefreshNow();
    } catch (cause) {
      const message = requestErrorMessage(cause, "Unable to withdraw booking.");
      setWithdrawError(message);
      toast.error(message, { title: translateUi("Withdrawal Failed") });
    } finally {
      setWithdrawBusy(false);
    }
  });

  const activeDateCount = Object.values(dateFilters).filter(Boolean).length;
  const activeFilterCount = activeDateCount + (statusFilter !== "ALL" ? 1 : 0) + (partnerCompanyFilter ? 1 : 0);
  const hasActiveFilters = Boolean(search.trim() || activeDateCount || statusFilter !== "ALL" || partnerCompanyFilter);
  const hasFilters = hasActiveFilters;
  const selectedLinkedManifest = linkedManifest?.row.id === manifestBookingId ? linkedManifest : null;
  useEffect(() => {
    if (!manifestBookingId) { setSelectedSnapshot(null); return; }
    const current = linkedManifest?.row.id === manifestBookingId ? linkedManifest.row : unifiedRows.find((row) => row.id === manifestBookingId);
    if (current) setSelectedSnapshot(current);
  }, [linkedManifest, manifestBookingId, unifiedRows]);
  const selectedBooking = selectedSnapshot?.id === manifestBookingId ? selectedSnapshot
    : selectedLinkedManifest?.row ?? unifiedRows.find((row) => row.id === manifestBookingId);
  type StatusOption = { value: StatusFilter; label: string; count: number; color?: "amber" | "rose" };
  const statusOptions: readonly StatusOption[] = [
    { value: "ALL", label: translateUi("All bookings"), count: stats.total },
    { value: "CONFIRMED", label: translateUi("Confirmed"), count: stats.confirmed },
    ...(mode === "platform" ? [{
      value: "PICKUP_NEEDED" as const,
      label: translateUi("Pickups needed"),
      count: stats.pickupsNeeded ?? 0,
      ...((stats.pickupsNeeded ?? 0) > 0 ? { color: "amber" as const } : {}),
    }] : []),
    ...(mode === "partner" ? [{
      value: "PICKUP_ASSIGNED" as const,
      label: translateUi("Pickup assigned"),
      count: stats.pickupsAssigned ?? 0,
    }] : []),
    { value: "REVIEW", label: translateUi("Awaiting review"), count: stats.review },
    { value: "CHANGES_REQUESTED", label: translateUi("Changes requested"), count: stats.changesRequested, color: "amber" },
    { value: "COMPLETED", label: translateUi("Completed"), count: stats.completed },
    ...(mode === "partner" ? [{ value: "DRAFTS" as const, label: translateUi("Drafts"), count: stats.draftCount }] : []),
    { value: "REJECTED", label: translateUi("Rejected"), count: stats.rejected, color: "rose" },
    { value: "CANCELLED", label: translateUi("Cancelled"), count: stats.cancelled, color: "rose" },
  ];
  function clearLinkedFilters(includeDates: boolean) {
    const query = new URLSearchParams(params.toString());
    query.delete("partnerCompanyId");
    if (includeDates) {
      for (const key of ["serviceFrom", "serviceTo", "serviceDateFrom", "serviceDateTo"]) query.delete(key);
    }
    const pathname = mode === "platform" ? "/bookings" : "/partner/bookings";
    router.replace(query.size ? `${pathname}?${query}` : pathname, { scroll: false });
  }
  function clearFilters() {
    resetSearch(); setStatusFilter("ALL");
    setDateFilters({ serviceFrom: "", serviceTo: "", createdFrom: "", createdTo: "" });
    if (partnerCompanyFilter || hasServiceRange) clearLinkedFilters(true);
  }
  const formatDate = useCallback(function formatDate(value: string | null) {
    if (!value) return translateUi("Date pending");
    const date = new Date(`${value}T00:00:00Z`);
    return Number.isNaN(date.getTime()) ? value : uiDateTimeFormat(locale === "und" ? "en" : locale,
      { dateStyle: "medium", timeZone: "UTC" }).format(date);
  }, [translateUi, locale]);
  const closeManifest = useCommittedCallback(function closeManifest() {
    dismissedBookingId.current = manifestBookingId;
    openedFromList.current = null;
    setLinkedManifest(null);
    setManifestBookingId("");
    setManifestTargetSection(null);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      let changed = false;
      if (url.searchParams.has("bookingId")) {
        url.searchParams.delete("bookingId");
        changed = true;
      }
      if (url.searchParams.has("section")) {
        url.searchParams.delete("section");
        changed = true;
      }
      if (changed) {
        window.history.replaceState(null, "", url);
      }
    }
  });
  const handleManifestAccessLost = useCommittedCallback(function handleManifestAccessLost() {
    closeManifest();
    setSelectedSnapshot(null);
    setNotice("Booking access changed. The protected record was closed.");
    requestRefreshNow();
  });
  function closeCollection() {
    setCollectionBookingId("");
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (url.searchParams.has("collectionBookingId")) {
        url.searchParams.delete("collectionBookingId");
        router.replace(`${url.pathname}${url.search}`, { scroll: false });
      }
    }
  }
  function closeStatusCorrection() {
    setStatusBookingId("");
    if (!linkedRestorationId) return;
    const query = new URLSearchParams(params.toString());
    query.delete("restorationBookingId");
    router.replace(`${mode === "platform" ? "/bookings" : "/partner/bookings"}${query.size ? `?${query}` : ""}`, { scroll: false });
  }
  function closeMessage() {
    setMessageBookingId("");
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (url.searchParams.has("messageBookingId")) {
        url.searchParams.delete("messageBookingId");
        router.replace(`${url.pathname}${url.search}`, { scroll: false });
      }
    }
  }
  const openDecision = useCallback(function openDecision(row: UnifiedBookingRow, kind: "request-changes" | "reject", reviewedVersion = row.rawSubmitted?.version) {
    closeManifest(); setDecisionReason(""); setDecisionSections([]); setDecisionError(null);
    setDecisionKind(kind); setDecisionBookingId(row.id); setDecisionReviewedVersion(reviewedVersion);
  }, [closeManifest, setDecisionReason, setDecisionSections, setDecisionError, setDecisionKind, setDecisionBookingId]);
  const viewBooking = useCommittedCallback(function viewBooking(bookingId: string, section?: string) {
    dismissedBookingId.current = null;
    openedFromList.current = bookingId;
    setLinkedManifest(null);
    setDecisionError(null);
    const row = unifiedRows.find((item) => item.id === bookingId);
    if (row) setSelectedSnapshot(row);
    setManifestTargetSection(section ?? null);
    setManifestBookingId(bookingId);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (url.searchParams.get("bookingId") !== bookingId) {
        url.searchParams.set("bookingId", bookingId);
        window.history.replaceState(null, "", url);
      }
    }
    if (section === "cancellation") {
      setTimeout(() => {
        scrollToElementInDialog("booking-cancellation-notice", 56);
        const el = document.getElementById("booking-cancellation-notice");
        if (el) {
          el.classList.add("ring-2", "ring-rose-500/60", "ring-offset-2", "transition-all", "duration-500");
          setTimeout(() => {
            el.classList.remove("ring-2", "ring-rose-500/60", "ring-offset-2");
          }, 2500);
        }
      }, 200);
    }
  });

  const handleOpenManifest = useCommittedCallback((event: Event) => {
    const detail = (event as CustomEvent<{ bookingId?: string; section?: string }>).detail;
    const row = unifiedRows.find(item => item.id === detail?.bookingId);
    // Notification URLs resolve unknown records through the authorized deep-link read.
    if (!row) return;
    if (row.isDraft) onEditDraft(row.id);
    else viewBooking(row.id, detail.section);
  });
  useEffect(() => {
    window.addEventListener("booking:open-manifest", handleOpenManifest);
    return () => window.removeEventListener("booking:open-manifest", handleOpenManifest);
  }, [handleOpenManifest]);

  const rowActions = useCallback(function rowActions(row: UnifiedBookingRow) {
    const reviewable = mode === "platform" && ["SUBMITTED", "UNDER_REVIEW", "RESUBMITTED"].includes(row.approvalStatus);
    const isCancelled = row.exceptionStatus === "CANCELLED" || row.approvalStatus === "CANCELLED";
    const actionsLabel = translateUi("More booking actions");
    return <ActionMenu triggerTooltip={actionsLabel} trigger={<Button type="button" size="icon" variant="ghost" className="size-8 shrink-0 rounded-xl hover:bg-muted text-muted-foreground hover:text-foreground"
      aria-label={actionsLabel}><MoreHorizontal className="size-4" /></Button>}>
      {mode === "platform" && !row.isDraft && row.approvalStatus === "CONFIRMED" && row.completionStatus === "COMPLETED" && !row.financialPostedAt && (!row.exceptionStatus || row.exceptionStatus === "NONE") &&
        <ActionMenuItem permission="bookings.complete" disabled={completionBusy} onSelect={() => void handleCompletionAction(row.id, "complete")}><CheckCircle2 /><T source="Review and post finances" /></ActionMenuItem>}
      {!row.isDraft && row.approvalStatus === "CONFIRMED" && <>{mode === "platform" ? <Can ownerOnly><ActionMenuItem onSelect={() => setStatusBookingId(row.id)}><RotateCcw /><T source="Change booking status" /></ActionMenuItem></Can> : (row.hasPendingRestoration ? <ActionMenuItem permission="bookings.cancel" onSelect={() => setStatusBookingId(row.id)} className="text-amber-800 dark:text-amber-300 font-semibold"><RotateCcw className="text-amber-600 dark:text-amber-400" /><T source="View restoration request" /></ActionMenuItem> : (row.canRequestRestoration || row.isPartiallyCancelled || ["CANCELLED", "NO_SHOW"].includes(row.exceptionStatus ?? "")) && <ActionMenuItem permission="bookings.cancel" onSelect={() => setStatusBookingId(row.id)}><RotateCcw /><T source="Request guest restoration" /></ActionMenuItem>)}</>}
      {row.isDraft ? <>
        <ActionMenuItem onSelect={() => onEditDraft(row.id)}><Pencil />{row.approvalStatus === "CHANGES_REQUESTED" ? <T source="Review & update" /> : <T source="Resume Draft" />}</ActionMenuItem>
        <ActionMenuSeparator />
        <ActionMenuItem permission="bookings.cancel" className="text-destructive" onSelect={() => handleWithdrawClick(row)}><XCircle /><T source="Withdraw Booking" /></ActionMenuItem>
      </> : <>
        <ActionMenuItem permission="collections.view" onSelect={() => setCollectionBookingId(row.id)}><DollarSign /><T source="Collections" /></ActionMenuItem>
        <ActionMenuItem onSelect={() => setMessageBookingId(row.id)}>
          <MessageSquare />
          <span className="flex-1"><T source="Messages" /></span>
          {Boolean(row.unreadMessageCount && row.unreadMessageCount > 0) && (
            <span className="ml-auto inline-flex items-center justify-center rounded-full bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold text-white min-w-4 text-center leading-none">
              {row.unreadMessageCount}
            </span>
          )}
        </ActionMenuItem>
        {!row.isDraft && row.approvalStatus === "CONFIRMED" && (
          <ActionMenuItem permission="bookings.documents" onSelect={() => setVoucherBookingId(row.id)}>
              <FileText />
              <T source="Download voucher" />
          </ActionMenuItem>
        )}
        {!isCancelled && row.exceptionStatus !== "NO_SHOW" && row.exceptionCase?.status !== "PENDING" &&
          (row.approvalStatus === "CONFIRMED" || (mode === "partner" && ["SUBMITTED", "UNDER_REVIEW", "RESUBMITTED"].includes(row.approvalStatus))) && (
            <ActionMenuItem permission={mode === "platform" ? "bookings.correct" : "bookings.edit"} onSelect={() => setCorrectionBookingId(row.id)}>
              <Pencil />
              <T source="Edit booking" />
            </ActionMenuItem>
          )}
        {reviewable && <>
          <ActionMenuSeparator />
          <ActionMenuItem asChild>
            <Link href={`/approvals?bookingId=${row.id}`}>
              <CheckCircle2 />
              <T source="Confirm booking" />
            </Link>
          </ActionMenuItem>
          <ActionMenuItem asChild>
            <Link href={`/approvals?bookingId=${row.id}&action=request-changes`}>
              <MessageSquare />
              <T source="Request changes" />
            </Link>
          </ActionMenuItem>
          <ActionMenuItem permission="bookings.approve" className="text-destructive" onSelect={() => openDecision(row, "reject")}><XCircle /><T source="Reject Booking" /></ActionMenuItem>
        </>}
        {(row.approvalStatus === "CONFIRMED" || isCancelled) && (mode === "platform" || row.completionStatus !== "COMPLETED") && <>
          <ActionMenuSeparator />
          <ActionMenuItem className="text-destructive" onSelect={() => setExceptionBookingId(row.id)}>
            <XCircle />
            {isCancelled ? <T source="View cancellation" /> : <T source="Cancellation" />}
          </ActionMenuItem>
        </>}
        {mode === "partner" && ["SUBMITTED", "UNDER_REVIEW", "CHANGES_REQUESTED", "RESUBMITTED"].includes(row.approvalStatus) && <>
          <ActionMenuSeparator />
          <ActionMenuItem permission="bookings.cancel" className="text-destructive" onSelect={() => handleWithdrawClick(row)}><XCircle /><T source="Withdraw Booking" /></ActionMenuItem>
        </>}
      </>}
    </ActionMenu>;
  }, [base, mode, translateUi, onEditDraft, handleWithdrawClick, viewBooking, setCollectionBookingId, setMessageBookingId, setCorrectionBookingId, decisionBusy, handleAdminAction, openDecision, setExceptionBookingId, completionBusy, handleCompletionAction]);

  const desktop = useMediaQuery("(min-width: 768px)");
    const renderDesktopRow = useCallback((row: UnifiedBookingRow) => {
                      const totalPax = (row.adultCount ?? 0) + (row.childCount ?? 0) + (row.infantCount ?? 0);
                      return (
                        <tr
                          key={row.id}
                          data-booking-id={row.id}
                          className="group transition-all hover:bg-[#f8f6f0] focus-within:bg-[#f8f6f0] dark:hover:bg-white/5 dark:focus-within:bg-white/5 [&>td:first-child]:border-s-4 [&>td:first-child]:border-s-transparent group-hover:[&>td:first-child]:border-s-[#d4af37] [&>td:first-child]:transition-all"
                        >
                          {/* 1. Reservation & Tour */}
                          <td className="w-[25%] min-w-0 px-4 py-3.5 align-top">
                            <div className="space-y-1.5 min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                <button
                                  type="button"
                                  onClick={() => (row.isDraft ? onEditDraft(row.id) : viewBooking(row.id))}
                                  className="font-mono text-xs font-bold text-[#8a6d1f] hover:text-[#0b1329] transition-colors focus-visible:outline-none focus-visible:underline text-start truncate dark:text-[#e6c55a] dark:hover:text-white"
                                >
                                  {row.officialReference}
                                </button>
                              </div>
                              {mode === "platform" && (() => {
                                const walletStatus = partnerWarnings[row.partnerCompanyId];
                                const partnerDisplayName = partnerMap.get(row.partnerCompanyId) ?? translateUi("Partner Agency");
                                return (
                                  <div className="min-w-0">
                                    <PartnerAgencyPill
                                      partnerName={partnerDisplayName}
                                      status={walletStatus}
                                      title={partnerWalletTitle(partnerDisplayName, walletStatus, translateUi)}
                                    />
                                  </div>
                                );
                              })()}

                              <div className="text-sm font-bold leading-snug text-[#0b1329] dark:text-white">
                                <button
                                  type="button"
                                  onClick={() => (row.isDraft ? onEditDraft(row.id) : viewBooking(row.id))}
                                  className="text-start hover:text-primary transition-colors focus-visible:outline-none focus-visible:underline block max-w-full font-semibold"
                                >
                                  {row.productId ? translateUi(productMap.get(row.productId) ?? "Tour") : <T source="Tour not selected" />}
                                </button>
                              </div>

                              <LeadGuestMeta
                                guest={row}
                                phoneTitle={translateUi("Open WhatsApp chat")}
                              />

                              <GuestBreakdown
                                adultCount={row.adultCount}
                                childCount={row.childCount}
                                infantCount={row.infantCount}
                              />
                            </div>
                          </td>

                          {/* 2. Schedule & Pickup */}
                          <td className="w-[18%] min-w-0 px-4 py-3.5 align-top">
                            <div className="space-y-2 min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-foreground">
                                <Calendar aria-hidden="true" className="size-3.5 shrink-0 text-[#8a6d1f] dark:text-[#d4af37]" />
                                <span className="tabular-nums">{formatDate(row.serviceDate)}</span>
                                {row.departureTime && (
                                  <span className="inline-flex items-center gap-1 rounded bg-muted/60 border border-border/50 px-1.5 py-0.5 text-[11px] font-normal text-muted-foreground shadow-2xs shrink-0">
                                    <Clock className="size-3 text-primary shrink-0" aria-hidden="true" />
                                    <span><T source="Tour Time Slot" />:</span>
                                    <strong className="font-semibold text-foreground tabular-nums">{format24HourTime(row.departureTime)}</strong>
                                  </span>
                                )}
                              </div>

                              {/* Hotel Pickup (Complete Name, never truncated!) */}
                              <div className="space-y-0.5">
                                <div className="flex items-start gap-1.5 text-xs leading-snug">
                                  <MapPin aria-hidden="true" className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
                                  <div className="min-w-0 flex-1">
                                    {row.pickupHotelName ? (
                                      <span className="font-semibold text-foreground break-words block">
                                        {row.pickupHotelName}
                                      </span>
                                    ) : (
                                      <span className="text-[11px] text-muted-foreground italic block">
                                        <T source="Pickup unassigned" />
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              {/* Room Number Badge or "Room not filled yet" */}
                              <div className="flex items-center gap-1.5 pt-0.5">
                                <DoorClosed className="size-3 text-muted-foreground shrink-0" aria-hidden="true" />
                                {row.roomNumber?.trim() ? (
                                  <span className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-muted/40 px-2 py-0.5 font-mono text-xs font-bold tabular-nums text-foreground shadow-2xs">
                                    <span><T source="Room" /></span>
                                    <bdi dir="ltr">{row.roomNumber}</bdi>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                                    <AlertCircle className="size-2.5 shrink-0" aria-hidden="true" />
                                    <T source="Room not filled yet" />
                                  </span>
                                )}
                              </div>


                            </div>
                          </td>

                          {/* 3. Status */}
                          <td className="w-[19%] min-w-0 overflow-hidden px-4 py-3.5 align-top">
                            <div className="space-y-1.5 min-w-0">
                              <div>
                                <BookingStatus
                                  row={row}
                                  mode={mode}
                                  onOpenCancellation={(id) => setExceptionBookingId(id)}
                                  onOpenDetails={(id, section) => (row.isDraft ? onEditDraft(id) : viewBooking(id, section))}
                                  onOpenRestoration={(id) => setStatusBookingId(id)}
                                />
                              </div>
                              {row.approvalStatus === "REJECTED" && row.rejectionReason && (
                                <AppTooltip content={row.rejectionReason}>
                                  <p className="text-[10px] text-rose-700 dark:text-rose-300 font-medium line-clamp-2 leading-tight">
                                    {row.rejectionReason}
                                  </p>
                                </AppTooltip>
                              )}
                              {row.approvalStatus === "WITHDRAWN" && row.withdrawalReason && (
                                <AppTooltip content={row.withdrawalReason}>
                                  <p className="text-[10px] text-muted-foreground font-medium line-clamp-2 leading-tight">
                                    {row.withdrawalReason}
                                  </p>
                                </AppTooltip>
                              )}
                              {row.approvalStatus === "CHANGES_REQUESTED" && row.rawDraft?.changeRequest && (
                                <BookingChangeRequestPanel
                                  request={row.rawDraft.changeRequest}
                                  compact
                                  onClick={() => (row.isDraft ? onEditDraft(row.id) : viewBooking(row.id))}
                                />
                              )}
                              <div className="whitespace-nowrap">
                                <DepartureReadinessBadges row={row} onClick={() => (row.isDraft ? onEditDraft(row.id) : viewBooking(row.id))} />
                              </div>
                            </div>
                          </td>

                          {/* 4. Collection */}
                          <td className="w-[13%] min-w-0 overflow-hidden px-4 py-3.5 align-top">
                            <div className="space-y-1.5 min-w-0">
                              {row.isFullyCollected ? (
                                <div className="space-y-1">
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => setCollectionBookingId(row.id)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-mono font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/25 transition shadow-2xs cursor-pointer text-start"
                                    >
                                      <Coins className="size-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                      <span>{row.collectedFormatted}</span>
                                    </button>
                                  </div>
                                </div>
                              ) : row.hasActualCollection ? (
                                <div className="space-y-1">
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => setCollectionBookingId(row.id)}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-mono font-bold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 hover:bg-amber-500/25 transition shadow-2xs cursor-pointer text-start"
                                    >
                                      <Coins className="size-3 text-amber-600 dark:text-amber-400 shrink-0" />
                                      <span>{row.collectedFormatted}</span>
                                    </button>
                                  </div>
                                  <div
                                    onClick={() => setCollectionBookingId(row.id)}
                                    className="space-y-0.5 text-[11px] leading-tight cursor-pointer hover:opacity-80 transition"
                                  >
                                    <p className="text-muted-foreground flex items-center justify-between gap-1 font-medium">
                                      <span><T source="Collected" />:</span>
                                      <span className="font-mono font-semibold text-foreground">{row.collectedFormatted}</span>
                                    </p>
                                    <p className="flex items-center justify-between gap-1 font-medium">
                                      <span className="text-muted-foreground"><T source="Left" />:</span>
                                      <span className="font-mono font-bold text-amber-600 dark:text-amber-400">
                                        {row.remainingAmount} {row.collectionCurrency}
                                      </span>
                                    </p>
                                  </div>
                                </div>
                              ) : row.pendingCollectionRequest ? (
                                <div className="space-y-1">
                                  <AppTooltip content={translateUi("Cash collection submitted for verification. Click to approve or decline.")}>
                                    <button
                                      type="button"
                                      onClick={() => setCollectionBookingId(row.id)}
                                      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg text-xs font-mono font-bold bg-amber-500/20 text-amber-900 dark:text-amber-200 border border-amber-500/40 hover:bg-amber-500/30 transition shadow-2xs cursor-pointer animate-pulse"
                                    >
                                      <Coins className="size-3 text-amber-600 dark:text-amber-400 shrink-0" />
                                      <span>+{row.pendingCollectionRequest.amount} {row.pendingCollectionRequest.currencyCode}</span>
                                    </button>
                                  </AppTooltip>
                                  <div className="space-y-0.5 text-[10px] leading-tight text-amber-800 dark:text-amber-300 font-semibold">
                                    <T source="Awaiting Partner Approval" />
                                  </div>
                                </div>
                              ) : row.hasExpectedCollection ? (
                                <div className="space-y-1">
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => setCollectionBookingId(row.id)}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-mono font-bold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 hover:bg-amber-500/25 transition shadow-2xs cursor-pointer text-start"
                                    >
                                      <Clock className="size-3 text-amber-600 dark:text-amber-400 shrink-0" />
                                      <span>{row.expectedFormatted}</span>
                                    </button>
                                  </div>
                                  <div
                                    onClick={() => setCollectionBookingId(row.id)}
                                    className="space-y-0.5 text-[11px] leading-tight cursor-pointer hover:opacity-80 transition"
                                  >
                                    <p className="text-muted-foreground flex items-center justify-between gap-1 font-medium">
                                      <span><T source="Collected" />:</span>
                                      <span className="font-mono font-semibold text-muted-foreground">0.00 {row.collectionCurrency}</span>
                                    </p>
                                    <p className="flex items-center justify-between gap-1 font-medium">
                                      <span className="text-muted-foreground"><T source="To Collect" />:</span>
                                      <span className="font-mono font-bold text-amber-600 dark:text-amber-400">
                                        {row.expectedFormatted}
                                      </span>
                                    </p>
                                  </div>
                                </div>
                              ) : (
                                <div
                                  onClick={() => !row.isDraft && setCollectionBookingId(row.id)}
                                  className={cn("space-y-0.5", !row.isDraft && "cursor-pointer rounded-sm hover:bg-muted/40 transition-colors")}
                                >
                                  <p className="font-mono text-xs font-semibold text-muted-foreground tabular-nums truncate">
                                    $0.00
                                  </p>
                                  <p className="text-[10px] text-muted-foreground font-medium truncate">
                                    <T source="No cash collection" />
                                  </p>
                                </div>
                              )}
                              {mode === "platform" && row.completionStatus === "COMPLETED" && (
                                <FinanceStatus
                                  status={row.financeStatus}
                                  onReview={() => void handleCompletionAction(row.id, "complete")}
                                />
                              )}
                            </div>
                          </td>

                          {/* 5. Actions */}
                          <td className="w-[25%] min-w-[210px] px-4 py-3.5 align-top text-end">
                            <div className="flex min-w-0 flex-wrap items-start justify-end gap-1 sm:gap-1.5">
                              {Boolean(row.unreadMessageCount && row.unreadMessageCount > 0) && (
                                <AppTooltip content={translateUi("View booking messages")}>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => setMessageBookingId(row.id)}
                                    className="h-8 gap-1.5 rounded-xl px-2 text-xs border-indigo-500/40 bg-indigo-50/70 hover:bg-indigo-100 text-indigo-700 dark:bg-indigo-950/40 dark:hover:bg-indigo-900/60 dark:text-indigo-300 font-semibold"
                                  >
                                    <MessageSquare className="size-3.5 text-indigo-600 dark:text-indigo-400" />
                                    <span>{row.unreadMessageCount}</span>
                                  </Button>
                                </AppTooltip>
                              )}

                              {/* Review as a round icon right before View booking */}
                              {mode === "platform" && ["SUBMITTED", "UNDER_REVIEW", "RESUBMITTED"].includes(row.approvalStatus) && (
                                <AppTooltip content={translateUi("Review booking in Approvals")}>
                                  <Button asChild size="icon" variant="outline"
                                    className="size-8 shrink-0 rounded-full border-primary/30 p-0 text-primary hover:bg-primary/5">
                                    <Link href={`/approvals?bookingId=${row.id}`} aria-label={translateUi("Review booking in Approvals")}>
                                      <ClipboardCheck className="size-4" />
                                    </Link>
                                  </Button>
                                </AppTooltip>
                              )}

                              <div className="inline-flex flex-col items-stretch gap-1.5">
                              {row.pendingCollectionRequest && (
                                <AppTooltip content={translateUi(row.pendingCollectionRequest.kind === "REVERSAL" ? "Request to reverse a recorded collection. Click to review." : "Cash collection submitted for verification. Click to approve or decline.")}>
                                  <Button
                                    type="button"
                                    size="sm"
                                    onClick={() => setCollectionBookingId(row.id)}
                                    className={cn(
                                      "h-8 gap-1.5 px-2.5 text-xs font-bold rounded-xl shadow-xs transition-all hover:scale-[1.02] cursor-pointer",
                                      row.pendingCollectionRequest.kind === "REVERSAL"
                                        ? "border border-rose-500/60 bg-rose-500/20 text-rose-950 hover:bg-rose-500/30 dark:text-rose-200 dark:bg-rose-500/25"
                                        : "border border-amber-500/60 bg-amber-500/20 text-amber-950 hover:bg-amber-500/30 dark:text-amber-200 dark:bg-amber-500/25"
                                    )}
                                  >
                                    {row.pendingCollectionRequest.kind === "REVERSAL" ? (
                                      <RotateCcw className="size-3.5 text-rose-600 dark:text-rose-400 animate-pulse" />
                                    ) : (
                                      <Coins className="size-3.5 text-amber-600 dark:text-amber-400 animate-pulse" />
                                    )}
                                    <span>
                                      {mode === "partner"
                                        ? row.pendingCollectionRequest.kind === "REVERSAL"
                                          ? <T source="Confirm Reversal" />
                                          : <T source="Confirm Collection" />
                                        : row.pendingCollectionRequest.kind === "REVERSAL"
                                        ? <T source="Review Reversal" />
                                        : <T source="Review Collection" />}
                                    </span>
                                  <span className="text-[10px] font-mono font-black tabular-nums">
                                    {row.pendingCollectionRequest.kind === "REVERSAL" || row.pendingCollectionRequest.kind === "REFUND" ? "−" : "+"}
                                    {row.pendingCollectionRequest.amount}
                                  </span>
                                </Button>
                                </AppTooltip>
                              )}
                              <Button
                                type="button"
                                size="sm"
                                variant={row.isDraft ? "selected" : "outline"}
                                onClick={() => (row.isDraft ? onEditDraft(row.id) : viewBooking(row.id))}
                                className={`h-8 gap-1 px-2 sm:px-2.5 text-xs shadow-2xs font-medium ${row.isDraft ? "rounded-full" : "rounded-xl"}`}
                              >
                                {row.isDraft ? (
                                  <Pencil className="size-3" />
                                ) : (
                                  <ArrowUpRight className="size-3" />
                                )}
                                <span>
                                  {row.isDraft ? (
                                    row.approvalStatus === "CHANGES_REQUESTED" ? (
                                      <T source="Review & update" />
                                    ) : (
                                      <T source="Resume Draft" />
                                    )
                                  ) : (
                                    <>
                                      <span className="hidden xl:inline"><T source="View booking" /></span>
                                      <span className="inline xl:hidden"><T source="View" /></span>
                                    </>
                                  )}
                                </span>
                              </Button>
                              <RowPickupAction mode={mode} row={row} onOpen={setPickupBookingId} />
                              </div>

                              {rowActions(row)}
                            </div>
                          </td>
                        </tr>
                      );
                    }, [mode, translateUi, onEditDraft, viewBooking, partnerMap, partnerWarnings, productMap, formatDate, base, handleCompletionAction, rowActions]);

  const renderMobileRow = useCallback((row: UnifiedBookingRow) => {
                const totalPax = (row.adultCount ?? 0) + (row.childCount ?? 0) + (row.infantCount ?? 0);
                return (
                  <div
                    key={row.id}
                    data-booking-id={row.id}
                    className="rounded-2xl border border-[#e5e0d2] border-s-4 border-s-[#d4af37] bg-card p-4 shadow-sm space-y-3 transition-colors hover:border-[#d4af37]/60 dark:border-white/10 dark:border-s-[#d4af37]"
                  >
                    {/* Top Header: Reference + Status + Dropdown Menu */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => (row.isDraft ? onEditDraft(row.id) : viewBooking(row.id))}
                          className="inline-flex min-h-9 items-center font-mono text-xs font-bold text-[#8a6d1f] hover:text-[#0b1329] transition-colors focus-visible:underline text-start dark:text-[#e6c55a]"
                        >
                          {row.officialReference}
                        </button>
                        <BookingStatus
                          row={row}
                          mode={mode}
                          onOpenCancellation={(id) => setExceptionBookingId(id)}
                          onOpenDetails={(id, section) => (row.isDraft ? onEditDraft(id) : viewBooking(id, section))}
                          onOpenRestoration={(id) => setStatusBookingId(id)}
                        />
                      </div>
                      <div className="shrink-0 flex items-center gap-1.5">
                        {Boolean(row.unreadMessageCount && row.unreadMessageCount > 0) && (
                          <AppTooltip content={translateUi("View booking messages")}>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => setMessageBookingId(row.id)}
                              className="h-8 gap-1.5 rounded-xl px-2 text-xs border-indigo-500/40 bg-indigo-50/70 hover:bg-indigo-100 text-indigo-700 dark:bg-indigo-950/40 dark:hover:bg-indigo-900/60 dark:text-indigo-300 font-semibold"
                            >
                              <MessageSquare className="size-3.5 text-indigo-600 dark:text-indigo-400" />
                              <span>{row.unreadMessageCount}</span>
                            </Button>
                          </AppTooltip>
                        )}
                        {rowActions(row)}
                      </div>
                    </div>

                    {/* Tour Title & Guest Details */}
                    <div className="space-y-1">
                      <div className="text-sm font-semibold text-foreground leading-snug">
                        <button
                          type="button"
                          onClick={() => (row.isDraft ? onEditDraft(row.id) : viewBooking(row.id))}
                          className="text-start hover:text-primary transition-colors"
                        >
                          {row.productId ? translateUi(productMap.get(row.productId) ?? "Tour") : <T source="Tour not selected" />}
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <GuestBreakdown
                          adultCount={row.adultCount}
                          childCount={row.childCount}
                          infantCount={row.infantCount}
                        />
                        {mode === "platform" && (() => {
                          const walletStatus = partnerWarnings[row.partnerCompanyId];
                          const partnerDisplayName = partnerMap.get(row.partnerCompanyId) ?? translateUi("Partner Agency");
                          return (
                            <PartnerAgencyPill
                              partnerName={partnerDisplayName}
                              status={walletStatus}
                              title={partnerWalletTitle(partnerDisplayName, walletStatus, translateUi)}
                            />
                          );
                        })()}
                      </div>
                      <LeadGuestMeta
                        guest={row}
                        phoneTitle={translateUi("Chat with guest on WhatsApp")}
                      />
                    </div>

                    {/* Clean Info Grid: Schedule & Rate */}
                    <div className="grid grid-cols-2 gap-2.5 rounded-xl bg-[#f8f6f0] p-2.5 text-xs dark:bg-white/5">
                      <div>
                        <p className="text-[10px] uppercase font-semibold text-muted-foreground"><T source="Date & Tour Time Slot" /></p>
                        <p className="font-semibold text-foreground mt-0.5">{formatDate(row.serviceDate)}</p>
                        {row.departureTime && (
                          <p className="text-muted-foreground text-[11px]">{format24HourTime(row.departureTime)}</p>
                        )}
                      </div>
                      <div>
                        <p className="text-[10px] uppercase font-semibold text-muted-foreground">
                          <T source="Collection" />
                        </p>
                        {row.isFullyCollected ? (
                          <div className="space-y-1 mt-0.5">
                            <button
                              type="button"
                              onClick={() => setCollectionBookingId(row.id)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-mono font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/25 transition cursor-pointer text-start"
                            >
                              <Coins className="size-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                              <span>{row.collectedFormatted}</span>
                            </button>
                          </div>
                        ) : row.hasActualCollection ? (
                          <div className="space-y-1 mt-0.5">
                            <button
                              type="button"
                              onClick={() => setCollectionBookingId(row.id)}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs font-mono font-bold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 hover:bg-amber-500/25 transition cursor-pointer text-start"
                            >
                              <Coins className="size-3 text-amber-600 dark:text-amber-400 shrink-0" />
                              <span>{row.collectedFormatted}</span>
                            </button>
                            <div
                              onClick={() => setCollectionBookingId(row.id)}
                              className="space-y-0.5 text-[10px] leading-tight font-medium cursor-pointer hover:opacity-80 transition"
                            >
                              <p className="text-muted-foreground flex items-center justify-between gap-1">
                                <span><T source="Collected" />:</span>
                                <span className="font-mono font-semibold text-foreground">{row.collectedFormatted}</span>
                              </p>
                              <p className="flex items-center justify-between gap-1">
                                <span className="text-muted-foreground"><T source="Left" />:</span>
                                <span className="font-mono font-bold text-amber-600 dark:text-amber-400">
                                  {row.remainingAmount} {row.collectionCurrency}
                                </span>
                              </p>
                            </div>
                          </div>
                        ) : row.hasExpectedCollection ? (
                          <div className="space-y-1 mt-0.5">
                            <button
                              type="button"
                              onClick={() => setCollectionBookingId(row.id)}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs font-mono font-bold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 hover:bg-amber-500/25 transition cursor-pointer text-start"
                            >
                              <Clock className="size-3 text-amber-600 dark:text-amber-400 shrink-0" />
                              <span>{row.expectedFormatted}</span>
                            </button>
                            <div
                              onClick={() => setCollectionBookingId(row.id)}
                              className="space-y-0.5 text-[10px] leading-tight font-medium cursor-pointer hover:opacity-80 transition"
                            >
                              <p className="text-muted-foreground flex items-center justify-between gap-1">
                                <span><T source="Collected" />:</span>
                                <span className="font-mono font-semibold text-muted-foreground">0.00 {row.collectionCurrency}</span>
                              </p>
                              <p className="flex items-center justify-between gap-1">
                                <span className="text-muted-foreground"><T source="To Collect" />:</span>
                                <span className="font-mono font-bold text-amber-600 dark:text-amber-400">
                                  {row.expectedFormatted}
                                </span>
                              </p>
                            </div>
                          </div>
                        ) : (
                          <div
                            onClick={() => !row.isDraft && setCollectionBookingId(row.id)}
                            className={cn(!row.isDraft && "cursor-pointer rounded-sm hover:bg-muted/40 transition-colors")}
                          >
                            <p className="font-mono font-bold mt-0.5 text-muted-foreground">
                              $0.00
                            </p>
                            <p className="text-[10px] text-muted-foreground font-medium">
                              <T source="No cash collection" />
                            </p>
                          </div>
                        )}
                        {mode === "platform" && row.completionStatus === "COMPLETED" && (
                          <div className="mt-1">
                            <FinanceStatus
                              status={row.financeStatus}
                              onReview={() => void handleCompletionAction(row.id, "complete")}
                            />
                          </div>
                        )}
                      </div>
                      <div className="col-span-2 pt-1.5 border-t border-border/40 space-y-1.5">
                        <p className="text-[10px] uppercase font-semibold text-muted-foreground"><T source="Pickup Location" /></p>
                        <p className="text-foreground font-semibold text-xs break-words">
                          {row.pickupHotelName ?? <span className="font-normal italic text-muted-foreground"><T source="Pickup unassigned" /></span>}
                        </p>
                        <div className="flex items-center gap-1.5">
                          <DoorClosed className="size-3 text-muted-foreground shrink-0" aria-hidden="true" />
                          {row.roomNumber?.trim() ? (
                            <span className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-muted/40 px-2 py-0.5 font-mono text-xs font-bold tabular-nums text-foreground shadow-2xs">
                              <span><T source="Room" /></span>
                              <bdi dir="ltr">{row.roomNumber}</bdi>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                              <AlertCircle className="size-2.5 shrink-0" aria-hidden="true" />
                              <T source="Room not filled yet" />
                            </span>
                          )}
                        </div>
                        
                      </div>
                    </div>

                    {/* Readiness and exception alerts */}
                    <div>
                      {row.approvalStatus === "CHANGES_REQUESTED" && row.rawDraft?.changeRequest && (
                        <BookingChangeRequestPanel
                          request={row.rawDraft.changeRequest}
                          compact
                          onClick={() => (row.isDraft ? onEditDraft(row.id) : viewBooking(row.id))}
                        />
                      )}
                      {row.approvalStatus === "REJECTED" && row.rejectionReason && (
                        <AppTooltip content={row.rejectionReason}>
                          <p className="text-xs text-rose-700 dark:text-rose-300 font-medium line-clamp-2 mt-1">
                            {row.rejectionReason}
                          </p>
                        </AppTooltip>
                      )}
                      {row.approvalStatus === "WITHDRAWN" && row.withdrawalReason && (
                        <AppTooltip content={row.withdrawalReason}>
                          <p className="text-xs text-muted-foreground font-medium line-clamp-2 mt-1">
                            {row.withdrawalReason}
                          </p>
                        </AppTooltip>
                      )}
                      <DepartureReadinessBadges row={row} onClick={() => (row.isDraft ? onEditDraft(row.id) : viewBooking(row.id))} />
                    </div>

                    {/* Card Action Buttons */}
                    <div className="flex flex-wrap items-start gap-2 pt-1">
                      {mode === "platform" && ["SUBMITTED", "UNDER_REVIEW", "RESUBMITTED"].includes(row.approvalStatus) && (
                        <AppTooltip content={translateUi("Review booking in Approvals")}>
                          <Button asChild size="icon" variant="outline"
                            className="size-9 shrink-0 rounded-full border-primary/30 p-0 text-primary">
                            <Link href={`/approvals?bookingId=${row.id}`} aria-label={translateUi("Review booking in Approvals")}>
                              <ClipboardCheck className="size-4" />
                            </Link>
                          </Button>
                        </AppTooltip>
                      )}
                      <div className="flex flex-1 flex-col items-stretch gap-1.5">
                      {row.pendingCollectionRequest && (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => setCollectionBookingId(row.id)}
                          className={cn(
                            "w-full h-9 gap-1.5 text-xs font-bold rounded-xl shadow-xs cursor-pointer",
                            row.pendingCollectionRequest.kind === "REVERSAL"
                              ? "border border-rose-500/60 bg-rose-500/20 text-rose-950 hover:bg-rose-500/30 dark:text-rose-200"
                              : "border border-amber-500/60 bg-amber-500/20 text-amber-950 hover:bg-amber-500/30 dark:text-amber-200"
                          )}
                        >
                          {row.pendingCollectionRequest.kind === "REVERSAL" ? (
                            <RotateCcw className="size-3.5 text-rose-600 dark:text-rose-400 animate-pulse" />
                          ) : (
                            <Coins className="size-3.5 text-amber-600 dark:text-amber-400 animate-pulse" />
                          )}
                          <span>
                            {mode === "partner"
                              ? row.pendingCollectionRequest.kind === "REVERSAL"
                                ? <T source="Confirm Reversal" />
                                : <T source="Confirm Collection" />
                              : row.pendingCollectionRequest.kind === "REVERSAL"
                              ? <T source="Review Reversal" />
                              : <T source="Review Collection" />}
                          </span>
                          <span className="text-[10px] font-mono font-black tabular-nums">
                            {row.pendingCollectionRequest.kind === "REVERSAL" || row.pendingCollectionRequest.kind === "REFUND" ? "−" : "+"}
                            {row.pendingCollectionRequest.amount}
                          </span>
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant={row.isDraft ? "selected" : "outline"}
                        onClick={() => (row.isDraft ? onEditDraft(row.id) : viewBooking(row.id))}
                        className={`flex-1 min-h-11 text-xs gap-1.5 font-semibold ${row.isDraft ? "rounded-full" : "rounded-xl"}`}
                      >
                        {row.isDraft ? <Pencil className="size-3.5" /> : <ArrowUpRight className="size-3.5" />}
                        <span>
                          {row.isDraft
                            ? row.approvalStatus === "CHANGES_REQUESTED"
                              ? <T source="Review & update" />
                              : <T source="Resume Draft" />
                            : <T source="View booking" />}
                        </span>
                      </Button>
                      <RowPickupAction mode={mode} row={row} onOpen={setPickupBookingId} />
                      </div>
                    </div>
                  </div>
                );
              }, [mode, translateUi, onEditDraft, viewBooking, rowActions, productMap, partnerMap, partnerWarnings, formatDate, base, handleCompletionAction]);

  return (
    <section aria-label={translateUi("Bookings")} data-testid="bookings-workspace" className="min-w-0 space-y-5 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300">
      {voucherBookingId && <DocumentDownload key={voucherBookingId} kind="voucher" url={`${base}/submitted/${voucherBookingId}/voucher.pdf`} hideTrigger open onOpenChange={open => { if (!open) setVoucherBookingId(""); }} />}
      {pickupBookingId && (
        <Suspense fallback={<PendingEditorDialog title={<T source="Pickup arrangement" />} onClose={closePickup} />}>
          <BookingPickupDialog key={pickupBookingId} mode={mode} bookingId={pickupBookingId} onClose={closePickup} onSaved={pickupSaved} />
        </Suspense>
      )}
      {statusBookingId && (
        <Suspense fallback={<PendingEditorDialog title={<T source="Booking status" />} onClose={closeStatusCorrection} />}>
          <BookingStatusCorrectionDialog key={statusBookingId} bookingId={statusBookingId} mode={mode} onClose={closeStatusCorrection}
            onChanged={async () => { const refreshed = await loadData(new AbortController().signal); if (!refreshed) throw new Error("Booking refresh failed."); }} />
        </Suspense>
      )}
      <PageHeader
        eyebrow={mode === "partner" ? translateUi("Partner Portal") : translateUi("Reservations & Operations")}
        title={translateUi("Bookings")}
        description={mode === "partner" ? translateUi("Your tours, guests and reservations.") : translateUi("Reservations, guests and approvals.")}
        actions={
          <Button permission="bookings.create" type="button" onClick={onNewReservation} className="gap-2 rounded-xl bg-[#d4af37] px-4 font-bold text-[#0b1329] shadow-sm transition hover:bg-[#e6c55a]">
            <Plus className="size-4" /><T source="New Reservation" />
          </Button>
        }
      />

      <div className="min-w-0 rounded-2xl border border-border bg-card shadow-xs">
        <div role="group" aria-label={translateUi("Booking status filters")} className="overflow-x-auto border-b border-border/70 bg-muted/15 p-2 sm:px-3">
          <AnimatedTabs
            activeId={statusFilter}
            className="flex gap-1.5 min-w-max"
            gliderClassName="rounded-xl shadow-xs"
          >
            {statusOptions.map((option) => (
              <button
                key={option.value}
                data-tab-id={option.value}
                type="button"
                aria-pressed={statusFilter === option.value}
                onClick={() => setStatusFilter(option.value)}
                className={`flex min-h-9 shrink-0 items-center gap-2 rounded-xl px-3.5 text-xs font-semibold transition-colors cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  statusFilter === option.value
                    ? "text-white dark:text-[#0b1329] font-bold"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {option.color === "amber" && (
                  <span data-slot="tab-dot" className={cn("size-1.5 rounded-full bg-amber-500", statusFilter === option.value && "bg-white dark:bg-[#0b1329]")} />
                )}
                {option.color === "rose" && (
                  <span data-slot="tab-dot" className={cn("size-1.5 rounded-full bg-rose-500", statusFilter === option.value && "bg-white dark:bg-[#0b1329]")} />
                )}
                <span>{translateUi(option.label)}</span>
                <span data-slot="tab-badge"
                  className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold tabular-nums transition-colors inline-flex items-center justify-center min-w-7 ${
                    statusFilter === option.value
                      ? "bg-white/20 text-white dark:bg-[#0b1329]/20 dark:text-[#0b1329]"
                      : "bg-muted text-muted-foreground"
                  }`}
                >
                  {displayCount(option.count)}
                </span>
              </button>
            ))}
          </AnimatedTabs>
        </div>
        <div className="flex items-center gap-2 p-3 sm:p-4">
          <div className="relative min-w-0 flex-1">
            <Search aria-hidden="true" className="pointer-events-none absolute start-4 top-1/2 size-4 -translate-y-1/2 text-[#8a6d1f] dark:text-[#d4af37]" />
            <SearchInput value={search} resetKey={searchReset} maxLength={100} onValueChange={setSearch}
              aria-label={translateUi("Search bookings")} placeholder={translateUi("Search by reference, guest name, partner, or tour…")}
              className="h-11 rounded-xl bg-background ps-9 pe-10 text-base sm:text-sm" />
            {search ? (
              <button
                type="button"
                aria-label={translateUi("Clear search")}
                onClick={resetSearch}
                className="absolute end-1.5 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:bg-[#d4af37]/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-4" />
              </button>
            ) : (
              <kbd className="pointer-events-none absolute end-3 top-1/2 hidden -translate-y-1/2 select-none items-center gap-1 rounded border border-border bg-muted/60 px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground sm:flex">
                /
              </kbd>
            )}
          </div>
          <BookingMonthCalendar
            base={base}
            refreshKey={refreshKey}
            selectedDate={dateFilters.serviceFrom && dateFilters.serviceFrom === dateFilters.serviceTo ? dateFilters.serviceFrom : null}
            onSelectDate={(day) => {
              setDateFilters((cur) => {
                if (cur.serviceFrom === day && cur.serviceTo === day) {
                  return { ...cur, serviceFrom: "", serviceTo: "" };
                }
                return { ...cur, serviceFrom: day, serviceTo: day };
              });
            }}
          />
          <Button type="button" variant="outline" aria-expanded={filtersOpen} aria-controls="booking-filters"
            onClick={() => setFiltersOpen((value) => !value)} className={`h-11 shrink-0 gap-2 rounded-xl px-3 ${filtersOpen ? "fp-selected-control border-[#d4af37] dark:border-[#d4af37]" : "hover:border-[#d4af37]/70 hover:bg-[#d4af37]/15"}`}>
            <Filter className="size-4" /><T source="Filters" />
            {activeFilterCount > 0 && <span className={`rounded-full px-1.5 text-xs font-black ${filtersOpen ? "bg-[#0b1329] text-white" : "bg-[#d4af37] text-[#0b1329]"}`}>{activeFilterCount}</span>}
            <ChevronDown className={`hidden size-3.5 transition-transform sm:block ${filtersOpen ? "rotate-180" : ""}`} />
          </Button>
        </div>
        {dateFilters.serviceFrom && dateFilters.serviceFrom === dateFilters.serviceTo && (
          <div className="flex items-center gap-2 border-t border-border/50 bg-[#d4af37]/5 px-3 py-2 sm:px-4">
            <span className="text-xs font-medium text-muted-foreground"><T source="Date" />:</span>
            <div className="inline-flex items-center gap-1.5 rounded-lg border border-[#d4af37]/40 bg-[#d4af37]/15 px-2.5 py-0.5 text-xs font-semibold text-[#8a6d1f] dark:text-[#e6c55a]">
              <Calendar className="size-3 text-[#8a6d1f] dark:text-[#d4af37]" />
              <span>{formatDate(dateFilters.serviceFrom)}</span>
              <button
                type="button"
                aria-label={translateUi("Clear filters")}
                onClick={() => setDateFilters((cur) => ({ ...cur, serviceFrom: "", serviceTo: "" }))}
                className="ms-1 rounded-full p-0.5 hover:bg-[#d4af37]/25 cursor-pointer"
              >
                <X className="size-3" />
              </button>
            </div>
          </div>
        )}
        <div id="booking-filters" hidden={!filtersOpen} className="space-y-3.5 border-t border-border/70 bg-muted/20 p-3.5 sm:p-4 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-150">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {/* Column 1: Tour Service Date */}
            <div className="rounded-xl border border-border/50 bg-background/60 p-3 space-y-2.5 shadow-2xs">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                  <Calendar className="size-3.5 text-[#8a6d1f] dark:text-[#d4af37]" />
                  <T source="Tour Service Date" />
                </label>
                {(dateFilters.serviceFrom || dateFilters.serviceTo) && (
                  <button
                    type="button"
                    onClick={() => setDateFilters((cur) => ({ ...cur, serviceFrom: "", serviceTo: "" }))}
                    className="text-[11px] font-medium text-muted-foreground hover:text-foreground cursor-pointer flex items-center gap-1 hover:underline"
                  >
                    <X className="size-3" />
                    <T source="Clear" />
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <Input
                  type="date"
                  aria-label={translateUi("Tour date from")}
                  value={dateFilters.serviceFrom}
                  className="h-8 text-xs rounded-lg bg-background border-border/60 px-2"
                  onChange={(event) => setDateFilters((cur) => {
                    const next = { ...cur, serviceFrom: event.target.value };
                    if (next.serviceTo && next.serviceTo < next.serviceFrom) next.serviceTo = "";
                    return next;
                  })}
                />
                <Input
                  type="date"
                  aria-label={translateUi("Tour date to")}
                  value={dateFilters.serviceTo}
                  min={dateFilters.serviceFrom || undefined}
                  className="h-8 text-xs rounded-lg bg-background border-border/60 px-2"
                  onChange={(event) => setDateFilters((cur) => {
                    const next = { ...cur, serviceTo: event.target.value };
                    if (next.serviceFrom && next.serviceTo < next.serviceFrom) next.serviceFrom = "";
                    return next;
                  })}
                />
              </div>

              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                <button
                  type="button"
                  onClick={() => applyServicePreset(0, 0)}
                  className={cn(
                    "rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer",
                    dateFilters.serviceFrom === getCairoDateOffset(0) && dateFilters.serviceTo === getCairoDateOffset(0)
                      ? "fp-selected-control font-semibold shadow-2xs"
                      : "bg-muted/70 hover:bg-muted text-muted-foreground hover:text-foreground"
                  )}
                >
                  <T source="Today" />
                </button>
                <button
                  type="button"
                  onClick={() => applyServicePreset(1, 1)}
                  className={cn(
                    "rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer",
                    dateFilters.serviceFrom === getCairoDateOffset(1) && dateFilters.serviceTo === getCairoDateOffset(1)
                      ? "fp-selected-control font-semibold shadow-2xs"
                      : "bg-muted/70 hover:bg-muted text-muted-foreground hover:text-foreground"
                  )}
                >
                  <T source="Tomorrow" />
                </button>
                <button
                  type="button"
                  onClick={() => applyServicePreset(0, 7)}
                  className={cn(
                    "rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer",
                    dateFilters.serviceFrom === getCairoDateOffset(0) && dateFilters.serviceTo === getCairoDateOffset(7)
                      ? "fp-selected-control font-semibold shadow-2xs"
                      : "bg-muted/70 hover:bg-muted text-muted-foreground hover:text-foreground"
                  )}
                >
                  <T source="Next 7 days" />
                </button>
              </div>
            </div>

            {/* Column 2: Creation Date (Cairo) */}
            <div className="rounded-xl border border-border/50 bg-background/60 p-3 space-y-2.5 shadow-2xs">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                  <Clock className="size-3.5 text-muted-foreground" />
                  <T source="Creation Date" />
                  <span className="text-[10px] text-muted-foreground font-normal"><T source="(Cairo)" /></span>
                </label>
                {(dateFilters.createdFrom || dateFilters.createdTo) && (
                  <button
                    type="button"
                    onClick={() => setDateFilters((cur) => ({ ...cur, createdFrom: "", createdTo: "" }))}
                    className="text-[11px] font-medium text-muted-foreground hover:text-foreground cursor-pointer flex items-center gap-1 hover:underline"
                  >
                    <X className="size-3" />
                    <T source="Clear" />
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <Input
                  type="date"
                  aria-label={translateUi("Created date from (Cairo)")}
                  value={dateFilters.createdFrom}
                  className="h-8 text-xs rounded-lg bg-background border-border/60 px-2"
                  onChange={(event) => setDateFilters((cur) => {
                    const next = { ...cur, createdFrom: event.target.value };
                    if (next.createdTo && next.createdTo < next.createdFrom) next.createdTo = "";
                    return next;
                  })}
                />
                <Input
                  type="date"
                  aria-label={translateUi("Created date to (Cairo)")}
                  value={dateFilters.createdTo}
                  min={dateFilters.createdFrom || undefined}
                  className="h-8 text-xs rounded-lg bg-background border-border/60 px-2"
                  onChange={(event) => setDateFilters((cur) => {
                    const next = { ...cur, createdTo: event.target.value };
                    if (next.createdFrom && next.createdTo < next.createdFrom) next.createdTo = "";
                    return next;
                  })}
                />
              </div>

              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                <button
                  type="button"
                  onClick={() => setDateFilters((cur) => ({ ...cur, createdFrom: getCairoDateOffset(0), createdTo: getCairoDateOffset(0) }))}
                  className={cn(
                    "rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer",
                    dateFilters.createdFrom === getCairoDateOffset(0) && dateFilters.createdTo === getCairoDateOffset(0)
                      ? "fp-selected-control font-semibold shadow-2xs"
                      : "bg-muted/70 hover:bg-muted text-muted-foreground hover:text-foreground"
                  )}
                >
                  <T source="Today" />
                </button>
                <button
                  type="button"
                  onClick={() => setDateFilters((cur) => ({ ...cur, createdFrom: getCairoDateOffset(-7), createdTo: getCairoDateOffset(0) }))}
                  className={cn(
                    "rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer",
                    dateFilters.createdFrom === getCairoDateOffset(-7) && dateFilters.createdTo === getCairoDateOffset(0)
                      ? "fp-selected-control font-semibold shadow-2xs"
                      : "bg-muted/70 hover:bg-muted text-muted-foreground hover:text-foreground"
                  )}
                >
                  <T source="Past 7 days" />
                </button>
                <button
                  type="button"
                  onClick={() => setDateFilters((cur) => ({ ...cur, createdFrom: getCairoDateOffset(-30), createdTo: getCairoDateOffset(0) }))}
                  className={cn(
                    "rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer",
                    dateFilters.createdFrom === getCairoDateOffset(-30) && dateFilters.createdTo === getCairoDateOffset(0)
                      ? "fp-selected-control font-semibold shadow-2xs"
                      : "bg-muted/70 hover:bg-muted text-muted-foreground hover:text-foreground"
                  )}
                >
                  <T source="Past 30 days" />
                </button>
              </div>
            </div>

            {/* Column 3: Pickup Logistics */}
            <div className="rounded-xl border border-border/50 bg-background/60 p-3 space-y-2.5 shadow-2xs">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                  <Truck className="size-3.5 text-primary" />
                  <T source={mode === "platform" ? "Pickup & Dispatch Logistics" : "Pickup Logistics"} />
                </label>
                {(statusFilter === "PICKUP_NEEDED" || statusFilter === "PICKUP_ASSIGNED") && (
                  <button
                    type="button"
                    onClick={() => setStatusFilter("ALL")}
                    className="text-[11px] font-medium text-muted-foreground hover:text-foreground cursor-pointer flex items-center gap-1 hover:underline"
                  >
                    <X className="size-3" />
                    <T source="Clear" />
                  </button>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                {mode === "platform" && (
                  <button
                    type="button"
                    onClick={() => setStatusFilter("PICKUP_NEEDED")}
                    className={cn(
                      "flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer text-start",
                      statusFilter === "PICKUP_NEEDED"
                        ? "bg-amber-500/15 border border-amber-500/30 text-amber-900 dark:text-amber-200 font-semibold"
                        : "bg-muted/50 hover:bg-muted text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <span className="flex items-center gap-1.5">
                      <span className="size-1.5 rounded-full bg-amber-500" />
                      <T source="Pickups needed" />
                    </span>
                    <span className="rounded-full bg-amber-500/20 px-1.5 py-0.2 text-[10px] font-bold text-amber-800 dark:text-amber-300 tabular-nums">
                      {displayCount(stats.pickupsNeeded ?? 0)}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setStatusFilter("PICKUP_ASSIGNED")}
                  className={cn(
                    "flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer text-start",
                    statusFilter === "PICKUP_ASSIGNED"
                      ? "bg-emerald-500/15 border border-emerald-500/30 text-emerald-900 dark:text-emerald-200 font-semibold"
                      : "bg-muted/50 hover:bg-muted text-muted-foreground hover:text-foreground"
                  )}
                >
                  <span className="flex items-center gap-1.5">
                    <span className="size-1.5 rounded-full bg-emerald-500" />
                    <T source="Pickup assigned" />
                  </span>
                  <span className="rounded-full bg-emerald-500/20 px-1.5 py-0.2 text-[10px] font-bold text-emerald-800 dark:text-emerald-300 tabular-nums">
                    {displayCount(stats.pickupsAssigned ?? 0)}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter("CONFIRMED")}
                  className={cn(
                    "flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer text-start",
                    statusFilter === "CONFIRMED"
                      ? "fp-selected-control font-semibold"
                      : "bg-muted/50 hover:bg-muted text-muted-foreground hover:text-foreground"
                  )}
                >
                  <T source="All confirmed tours" />
                  <span className="rounded-full bg-muted px-1.5 py-0.2 text-[10px] font-bold text-muted-foreground tabular-nums">
                    {displayCount(stats.confirmed)}
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* Drawer Bottom Bar */}
          <div className="flex items-center justify-between pt-2.5 border-t border-border/50 text-xs">
            <div className="text-muted-foreground">
              {activeFilterCount > 0 ? (
                <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                  <span className="size-1.5 rounded-full bg-[#d4af37]" />
                  {activeFilterCount} {activeFilterCount === 1 ? translateUi("filter active") : translateUi("filters active")}
                </span>
              ) : (
                <span><T source="No custom filters applied" /></span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="text-xs text-muted-foreground hover:text-foreground cursor-pointer flex items-center gap-1 hover:underline px-2 py-1"
                >
                  <RotateCcw className="size-3" />
                  <T source="Reset all filters" />
                </button>
              )}
              <Button
                type="button"
                size="sm"
                onClick={() => setFiltersOpen(false)}
                className="h-8 rounded-xl px-4 text-xs font-medium"
              >
                <T source="Done" />
              </Button>
            </div>
          </div>
        </div>
      </div>


      {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/20 bg-destructive/5 p-3 text-sm text-destructive">
        <span>{translateUi(error)}</span><Button type="button" variant="outline" size="sm" disabled={refreshing || loading} onClick={requestRefreshNow}><T source="Try again" /></Button>
      </div>}
      {summaryError === summaryUrl && <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-3 text-sm">
        <T source="Booking totals could not be refreshed." />
        <Button type="button" variant="outline" size="sm" disabled={refreshing || loading} onClick={requestRefreshNow}><T source="Try again" /></Button>
      </div>}
      {notice && <div role="status" className="rounded-xl border border-border/70 bg-muted/40 p-3 text-sm text-muted-foreground">{translateUi(notice)}</div>}

      {hasActiveFilters && (
        <div className="flex flex-wrap items-center gap-2 py-1 text-xs text-muted-foreground" aria-live="polite" aria-atomic="true">
          <span className="font-medium text-xs text-muted-foreground"><T source="Active filters" />:</span>
          {search.trim() && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-border/70 bg-card px-2.5 py-1 text-xs font-medium text-foreground shadow-2xs">
              <span className="text-muted-foreground"><T source="Search" />:</span>
              <span>"{search.trim()}"</span>
              <button
                type="button"
                onClick={resetSearch}
                className="cursor-pointer rounded-full p-0.5 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                aria-label={translateUi("Clear search")}
              >
                <X className="size-3" />
              </button>
            </span>
          )}
          {partnerCompanyFilter && (
            <span className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-border/70 bg-card px-2.5 py-1 text-xs font-medium text-foreground shadow-2xs">
              <Building2 className="size-3 shrink-0 text-primary" aria-hidden="true" />
              <span className="truncate">{partnerMap.get(partnerCompanyFilter) ?? translateUi("Partner Agency")}</span>
              <button type="button" onClick={() => clearLinkedFilters(false)} aria-label={translateUi("Clear filters")}
                className="grid size-7 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground">
                <X className="size-3" aria-hidden="true" />
              </button>
            </span>
          )}
          {activeDateCount > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-border/70 bg-card px-2.5 py-1 text-xs font-medium text-foreground shadow-2xs">
              <Calendar className="size-3 text-[#8a6d1f] dark:text-[#d4af37]" />
              <span><T source="Date filters active" /></span>
              <button
                type="button"
                onClick={() => setDateFilters({ serviceFrom: "", serviceTo: "", createdFrom: "", createdTo: "" })}
                className="cursor-pointer rounded-full p-0.5 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                aria-label={translateUi("Clear date filters")}
              >
                <X className="size-3" />
              </button>
            </span>
          )}
          {statusFilter === "PICKUP_NEEDED" && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-800 dark:text-amber-300 shadow-2xs">
              <Truck className="size-3 text-amber-600 dark:text-amber-400 shrink-0" />
              <span><T source="Pickups needed" /> <span className="inline-flex min-w-3 justify-center">{displayCount(stats.pickupsNeeded ?? 0)}</span></span>
              <button
                type="button"
                onClick={() => setStatusFilter("ALL")}
                className="cursor-pointer rounded-full p-0.5 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 transition-colors"
                aria-label={translateUi("Clear status filter")}
              >
                <X className="size-3" />
              </button>
            </span>
          )}
          {statusFilter === "PICKUP_ASSIGNED" && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-800 dark:text-emerald-300 shadow-2xs">
              <Truck className="size-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span><T source="Pickup assigned" /> <span className="inline-flex min-w-3 justify-center">{displayCount(stats.pickupsAssigned ?? 0)}</span></span>
              <button
                type="button"
                onClick={() => setStatusFilter("ALL")}
                className="cursor-pointer rounded-full p-0.5 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 transition-colors"
                aria-label={translateUi("Clear status filter")}
              >
                <X className="size-3" />
              </button>
            </span>
          )}
          {statusFilter !== "ALL" && statusFilter !== "PICKUP_NEEDED" && statusFilter !== "PICKUP_ASSIGNED" && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-border/70 bg-card px-2.5 py-1 text-xs font-medium text-foreground shadow-2xs">
              <span className="text-muted-foreground"><T source="Status" />:</span>
              <span className="font-semibold text-foreground">
                {statusOptions.find(option => option.value === statusFilter)?.label ?? translateUi("All bookings")}
              </span>
              <span className="text-[11px] text-muted-foreground font-semibold">
                ({statusOptions.find(option => option.value === statusFilter)?.count ?? 0})
              </span>
              <button
                type="button"
                onClick={() => setStatusFilter("ALL")}
                className="cursor-pointer rounded-full p-0.5 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                aria-label={translateUi("Clear status filter")}
              >
                <X className="size-3" />
              </button>
            </span>
          )}
          <button
            type="button"
            onClick={clearFilters}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-primary hover:bg-primary/10 transition-colors cursor-pointer"
          >
            <X className="size-3" />
            <T source="Clear all" />
          </button>
        </div>
      )}

      <p role="status" className="sr-only">
        {loading ? <T source="Loading bookings…" /> : refreshing && <T source="Updating bookings…" />}
      </p>
      <div aria-busy={loading || refreshing} className="relative">
        {loading ? (
          <div aria-hidden="true" className="space-y-4">
            {/* Desktop Table Skeleton */}
            <div className="hidden md:block rounded-2xl border border-[#e5e0d2] bg-card shadow-sm dark:border-white/10 overflow-hidden">
              <table className="w-full table-fixed border-separate border-spacing-0 text-start text-sm">
                <thead>
                  <tr>
                    <th className="w-[25%] px-4 py-3.5 border-b border-[#e5e0d2] dark:border-white/10 bg-muted/20">
                      <Skeleton className="h-4 w-32" />
                    </th>
                    <th className="w-[18%] px-4 py-3.5 border-b border-[#e5e0d2] dark:border-white/10 bg-muted/20">
                      <Skeleton className="h-4 w-28" />
                    </th>
                    <th className="w-[19%] px-4 py-3.5 border-b border-[#e5e0d2] dark:border-white/10 bg-muted/20">
                      <Skeleton className="h-4 w-20" />
                    </th>
                    <th className="w-[13%] px-4 py-3.5 border-b border-[#e5e0d2] dark:border-white/10 bg-muted/20">
                      <Skeleton className="h-4 w-24" />
                    </th>
                    <th className="w-[25%] min-w-[210px] px-4 py-3.5 border-b border-[#e5e0d2] dark:border-white/10 bg-muted/20">
                      <Skeleton className="h-4 w-16 ms-auto" />
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5e0d2] dark:divide-white/10">
                  {[0, 1, 2, 3, 4].map((i) => (
                    <tr key={i}>
                      <td className="w-[25%] px-4 py-4 space-y-2">
                        <Skeleton className="h-4 w-28 rounded" />
                        <Skeleton className="h-5 w-48 rounded" />
                        <Skeleton className="h-3 w-36 rounded" />
                      </td>
                      <td className="w-[18%] px-4 py-4 space-y-2">
                        <Skeleton className="h-4 w-24 rounded" />
                        <Skeleton className="h-3 w-32 rounded" />
                      </td>
                      <td className="w-[19%] px-4 py-4 space-y-2">
                        <Skeleton className="h-5 w-20 rounded-full" />
                        <Skeleton className="h-3 w-28 rounded" />
                      </td>
                      <td className="w-[13%] px-4 py-4 space-y-2">
                        <Skeleton className="h-5 w-24 rounded" />
                        <Skeleton className="h-3 w-16 rounded" />
                      </td>
                      <td className="w-[25%] min-w-[210px] px-4 py-4">
                        <div className="flex justify-end gap-2">
                          <Skeleton className="h-8 w-24 rounded-xl" />
                          <Skeleton className="size-8 rounded-xl" />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards Skeleton */}
            <div className="space-y-3 md:hidden">
              {[0, 1, 2, 3].map((key) => (
                <div key={key} className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-2xs">
                  <div className="flex justify-between items-center">
                    <Skeleton className="h-4 w-32" />
                    <Skeleton className="h-5 w-20 rounded-full" />
                  </div>
                  <Skeleton className="h-5 w-3/4" />
                  <Skeleton className="h-4 w-1/2" />
                  <div className="flex justify-between items-center pt-2 border-t border-border/50">
                    <Skeleton className="h-4 w-24" />
                    <Skeleton className="h-8 w-24 rounded-xl" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : filteredRows.length === 0 ? (
          refreshing ? (
            <Card className="shadow-none">
              <CardContent className="flex min-h-64 flex-col items-center justify-center gap-3 p-6 text-center">
                <LoaderCircle className="size-8 motion-safe:animate-spin text-[#d4af37]" aria-hidden="true" />
                <p className="text-sm font-medium text-muted-foreground"><T source="Loading filtered bookings…" /></p>
              </CardContent>
            </Card>
          ) : (
            <Card className="shadow-none"><CardContent className="flex min-h-64 flex-col items-center justify-center gap-3 p-6 text-center">
              <span className="flex size-12 items-center justify-center rounded-2xl bg-muted"><Calendar className="size-6 text-muted-foreground" /></span>
              <p className="text-lg font-semibold">{error ? <T source="Bookings could not be loaded" /> : hasFilters ? <T source="No matching bookings" /> : <T source="No bookings yet" />}</p>
              <p className="max-w-sm text-sm text-muted-foreground">{error ? <T source="Please try loading your bookings again." /> : hasFilters ? <T source="Try another search or clear your filters." /> : <T source="Create a reservation to get started." />}</p>
              {!error && <Button type="button" variant={hasFilters ? "outline" : "default"} onClick={hasFilters ? clearFilters : onNewReservation}>{hasFilters ? <T source="Clear Filters" /> : <T source="New Reservation" />}</Button>}
            </CardContent></Card>
          )
        ) : (
          <div className="space-y-4">
            {/* Desktop Table View (>= md) */}
            <div className="hidden md:block rounded-2xl border border-[#e5e0d2] bg-card shadow-sm dark:border-white/10 overflow-x-clip">
              <table className="w-full table-fixed border-separate border-spacing-0 text-start text-sm" aria-label={translateUi("Booking list")}>
                <thead className="sticky top-16 sm:top-[4.5rem] z-20">
                  <tr className="select-none">
                    <th scope="col" className="sticky top-16 sm:top-[4.5rem] z-20 w-[25%] px-4 py-3.5 text-start border-b-2 border-[#d4af37]/60 bg-[#f8f6f0]/95 backdrop-blur-md shadow-xs text-[11px] font-bold uppercase tracking-wider text-[#0b1329] first:rounded-tl-2xl dark:border-[#d4af37] dark:bg-[#0b1329]/95 dark:text-[#e6c55a]">
                      <T source="Reservation & Tour" />
                    </th>
                    <th scope="col" className="sticky top-16 sm:top-[4.5rem] z-20 w-[18%] px-4 py-3.5 text-start border-b-2 border-[#d4af37]/60 bg-[#f8f6f0]/95 backdrop-blur-md shadow-xs text-[11px] font-bold uppercase tracking-wider text-[#0b1329] dark:border-[#d4af37] dark:bg-[#0b1329]/95 dark:text-[#e6c55a]">
                      <T source="Schedule & Pickup" />
                    </th>
                    <th scope="col" className="sticky top-16 sm:top-[4.5rem] z-20 w-[19%] px-4 py-3.5 text-start border-b-2 border-[#d4af37]/60 bg-[#f8f6f0]/95 backdrop-blur-md shadow-xs text-[11px] font-bold uppercase tracking-wider text-[#0b1329] dark:border-[#d4af37] dark:bg-[#0b1329]/95 dark:text-[#e6c55a]">
                      <T source="Status" />
                    </th>
                    <th scope="col" className="sticky top-16 sm:top-[4.5rem] z-20 w-[13%] px-4 py-3.5 text-start border-b-2 border-[#d4af37]/60 bg-[#f8f6f0]/95 backdrop-blur-md shadow-xs text-[11px] font-bold uppercase tracking-wider text-[#0b1329] dark:border-[#d4af37] dark:bg-[#0b1329]/95 dark:text-[#e6c55a]">
                      <T source="Collection" />
                    </th>
                    <th scope="col" className="sticky top-16 sm:top-[4.5rem] z-20 w-[25%] min-w-[210px] px-4 py-3.5 text-end border-b-2 border-[#d4af37]/60 bg-[#f8f6f0]/95 backdrop-blur-md shadow-xs text-[11px] font-bold uppercase tracking-wider text-[#0b1329] last:rounded-tr-2xl dark:border-[#d4af37] dark:bg-[#0b1329]/95 dark:text-[#e6c55a]">
                      <T source="Actions" />
                    </th>
                  </tr>
                </thead>
                <tbody className="[&_td]:border-b [&_td]:border-[#e5e0d2] dark:[&_td]:border-white/10 [&_tr:last-child_td]:border-b-0 [&_tr:last-child_td:first-child]:rounded-bl-2xl [&_tr:last-child_td:last-child]:rounded-br-2xl">
                  {desktop && filteredRows.map((row) => <MemoizedListItem key={row.id} item={row} render={renderDesktopRow} />)}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards View (< md) */}
            <div className="space-y-3 md:hidden">
              {!desktop && filteredRows.map((row) => <MemoizedListItem key={row.id} item={row} render={renderMobileRow} />)}
            </div>
          </div>
        )}
      </div>
      <Pagination navigation={pagination} nextCursor={nextCursor} count={filteredRows.length}
        total={hasLoaded.current ? total : undefined} busy={loading || refreshing} countPending={loading && !hasLoaded.current} />

      <DialogRoot open={Boolean(completionReview)} onOpenChange={(open) => !open && setCompletionReview(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle><T source="Review booking finances" /></DialogTitle>
            <DialogDescription><T source="The tour is Completed. This review affects financial posting only." /></DialogDescription></DialogHeader>
          <DialogBody className="space-y-3">
            {completionReview?.financialPreview && <div className="rounded-xl border p-3 text-sm tabular-nums"><dl className="grid grid-cols-2 gap-2">
              <dt><T source="B2B entitlement" /></dt><dd>{completionReview.financialPreview.b2bEntitlement} {completionReview.financialPreview.currencyCode}</dd>
              <dt><T source="Recorded FP collections" /></dt><dd>{completionReview.financialPreview.fpCollections} {completionReview.financialPreview.currencyCode}</dd>
              <dt><T source="Expected FP collection" /></dt><dd>{completionReview.financialPreview.expectedFpCollection ?? "—"} {completionReview.financialPreview.customerCurrencyCode}</dd>
              <dt><T source="Settlement before transfers" /></dt><dd>{completionReview.financialPreview.settlementBeforeTransfers} {completionReview.financialPreview.currencyCode}</dd>
            </dl><p className="mt-2 text-xs text-muted-foreground"><T source="A positive settlement is owed by the partner. A negative settlement is owed to the partner before Wallet transfers." /></p></div>}
            <ul className="list-disc ps-5 text-sm">{completionReview?.reasons.map((reason) =>
              <li key={reason}>{localizedCode(reason, translateUi)}</li>)}</ul>
            {completionReview?.canApprove ? <label className="block space-y-2 text-sm">
              <T source="Approval reason" />
              <textarea value={completionReason} onChange={(event) => setCompletionReason(event.target.value)}
                maxLength={1000} className="w-full rounded-lg border bg-background p-3" />
            </label> : completionReview?.loadRequired ? <p className="text-sm"><T source="Load the current financial checks. Clean bookings will be posted; exceptions require a separate approval reason." /></p> : <p className="text-sm"><T source="Correct the listed financial records before posting." /></p>}
          </DialogBody>
          <DialogFooter><DialogClose asChild><Button variant="outline"><T source="Close" /></Button></DialogClose>
            {completionReview?.loadRequired && <Button permission="bookings.complete" disabled={completionBusy} onClick={() => void handleCompletionAction(completionReview.bookingId, "complete")}><T source="Review and post finances" /></Button>}
            {completionReview?.canApprove && <Button permission="bookings.complete" disabled={completionBusy || completionReason.trim().length < 10 || !completionReview.financialPreview}
              onClick={() => void handleCompletionAction(completionReview.bookingId, "complete", completionReason.trim())}>
              <T source="Approve and post finances" /></Button>}
          </DialogFooter>
        </DialogContent>
      </DialogRoot>
      <DialogRoot open={Boolean(decisionBookingId)} onOpenChange={(open) => !open && setDecisionBookingId("")}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {decisionKind === "request-changes" ? <T source={"Request Changes on Booking"} /> : <T source={"Reject Booking"} />}
            </DialogTitle>
            <DialogDescription>
              {decisionKind === "request-changes"
                ? <T source={"Specify what details the partner needs to fix before this booking can be confirmed."} />
                : <T source={"Provide a clear operational or capacity reason for rejecting this reservation hold."} />}
            </DialogDescription>
          </DialogHeader>

          <DialogBody className="space-y-4 pt-2">
            {decisionError && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{translateUi(decisionError)}</p>}
            {decisionKind === "request-changes" && (
              <div className="space-y-2">
                <label className="text-xs font-semibold"><T source={"Affected Sections"} /></label>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      "CONTEXT",
                      "SERVICE",
                      "GUESTS",
                      "PICKUP",
                      "OPTIONS",
                      "DOCUMENTS",
                      "COMMERCIAL",
                    ] as const
                  ).map((section) => {
                    const isChecked = decisionSections.includes(section);
                    return (
                      <button
                        key={section}
                        type="button"
                        onClick={() =>
                          setDecisionSections((curr) =>
                            isChecked ? curr.filter((s) => s !== section) : [...curr, section],
                          )
                        }
                        className={[
                          "rounded-full px-3 py-1 text-xs font-medium border transition",
                          isChecked
                            ? "bg-[#0b1329] dark:bg-[#d4af37] text-white dark:text-[#0b1329] font-bold border-[#0b1329] dark:border-[#d4af37]"
                            : "bg-white border-[#e5e0d2] text-[#0b1329] hover:border-[#d4af37] dark:bg-white/5 dark:text-white",
                        ].join(" ")}
                      >
                        {section === "CONTEXT" ? translateUi("Tour") : section === "SERVICE" ? translateUi("Date & time") :
                          section === "GUESTS" ? translateUi("Guests") : section === "PICKUP" ? translateUi("Pickup") :
                          section === "OPTIONS" ? translateUi("Extras") : section === "DOCUMENTS" ? translateUi("Documents") : translateUi("Payment")}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-semibold" htmlFor="decision-reason"><T source={"Clear Explanation *"} /></label>
              <textarea
                id="decision-reason"
                value={decisionReason}
                onChange={(e) => setDecisionReason(e.target.value)}
                placeholder={translateUi("Enter at least 10 characters explaining the decision…")}
                maxLength={1000}
                className="h-28 w-full rounded-xl border border-input bg-background p-3 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
          </DialogBody>

          <DialogFooter className="pt-4">
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={decisionBusy}><T source={"Cancel"} /></Button>
            </DialogClose>
            <Button permission="bookings.edit"
              type="button"
              disabled={
                decisionBusy ||
                decisionReason.trim().length < 10 ||
                (decisionKind === "request-changes" && !decisionSections.length)
              }
              onClick={() => void handleAdminAction(decisionBookingId, decisionKind, decisionReviewedVersion)}
              className="gap-2 font-semibold"
            >
              <Send className="size-4" />
              <span>{decisionBusy ? <T source={"Saving…"} /> : <T source={"Save Decision"} />}</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </DialogRoot>

      {/* Withdraw Booking Modal */}
      <DialogRoot open={Boolean(withdrawTarget)} onOpenChange={(open) => !open && !withdrawBusy && setWithdrawTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl border border-rose-500/25 bg-rose-500/10 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400">
                <XCircle className="size-5" aria-hidden="true" />
              </div>
              <div>
                <DialogTitle><T source="Withdraw Booking Reservation" /></DialogTitle>
                <DialogDescription>
                  <T source="Withdraw this reservation request. You can provide an optional note for records." />
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <DialogBody className="space-y-4 pt-2">
            {withdrawTarget && (
              <div className="rounded-xl border border-border/80 bg-muted/40 p-3 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-foreground truncate">
                    {withdrawTarget.tourName || translateUi("Tour Reservation")}
                  </span>
                  {withdrawTarget.reference && (
                    <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-background border border-border/70 text-foreground shrink-0">
                      {withdrawTarget.reference}
                    </span>
                  )}
                </div>
                {withdrawTarget.leadGuestName && (
                  <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                    <User className="size-3 text-muted-foreground" />
                    <span>{withdrawTarget.leadGuestName}</span>
                  </p>
                )}
              </div>
            )}

            {withdrawError && (
              <div role="alert" className="rounded-xl border border-destructive/20 bg-destructive/10 p-3 text-xs text-destructive flex items-center gap-2">
                <AlertCircle className="size-4 shrink-0" />
                <span>{translateUi(withdrawError)}</span>
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-foreground flex items-center gap-1.5" htmlFor="withdraw-reason">
                  <FileText className="size-3.5 text-muted-foreground" />
                  <span><T source="Reason or note (optional)" /></span>
                </label>
                <span className="text-[10px] text-muted-foreground tabular-nums">
                  {withdrawReason.length}/500
                </span>
              </div>

              {/* Quick Suggestion Chips */}
              <div className="flex flex-wrap gap-1.5">
                {[
                  "Guest requested cancellation",
                  "Duplicate reservation",
                  "Schedule or date changed",
                  "Incorrect guest details",
                ].map((preset) => {
                  const isSelected = withdrawReason === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setWithdrawReason(preset)}
                      className={cn(
                        "rounded-lg px-2.5 py-1 text-[11px] font-medium border transition-colors cursor-pointer",
                        isSelected
                          ? "bg-[#d4af37]/20 border-[#d4af37] text-foreground font-semibold"
                          : "bg-muted/40 border-border/70 text-muted-foreground hover:bg-muted hover:text-foreground"
                      )}
                    >
                      <T source={preset} />
                    </button>
                  );
                })}
              </div>

              <textarea
                id="withdraw-reason"
                value={withdrawReason}
                onChange={(e) => setWithdrawReason(e.target.value)}
                placeholder={translateUi("Type an optional note or reason for operations and audit records…")}
                maxLength={500}
                rows={3}
                disabled={withdrawBusy}
                className="w-full rounded-xl border border-input bg-background p-3 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring resize-none leading-relaxed"
              />
            </div>
          </DialogBody>

          <DialogFooter className="pt-3">
            <DialogClose asChild>
              <Button
                type="button"
                variant="outline"
                disabled={withdrawBusy}
                onClick={() => setWithdrawTarget(null)}
              >
                <T source="Cancel" />
              </Button>
            </DialogClose>
            <Button
              type="button"
              variant="destructive"
              disabled={withdrawBusy}
              onClick={() => void executeWithdraw()}
              className="gap-1.5 bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white font-bold shadow-xs cursor-pointer"
            >
              {withdrawBusy ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <XCircle className="size-4" />
              )}
              <span>{withdrawBusy ? <T source="Withdrawing…" /> : <T source="Withdraw Booking" />}</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </DialogRoot>

      {/* ================================================================== */}
      {/* 6. SUB-PANEL MODALS: COLLECTIONS, EXCEPTIONS, MESSAGES             */}
      {/* ================================================================== */}
      {/* Collections Modal */}
      <DialogRoot
        open={Boolean(collectionBookingId)}
        onOpenChange={(open) => !open && closeCollection()}
      >
        <DialogContent className="fp-themed-dialog max-w-2xl sm:max-w-3xl max-h-[92vh] overflow-y-auto">
          {(() => {
            const b = submitted.find((item) => item.id === collectionBookingId);
            return (
              <>
                <DialogHeader className="p-4 sm:px-6 sm:py-4 border-b border-border/60">
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="inline-flex items-center gap-1.5 text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-muted-foreground shrink-0">
                          <Coins className="size-3.5 text-primary" />
                          <T source="Customer Collections" />
                        </span>
                        {b?.officialReference && (
                          <span className="rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 font-mono text-[11px] font-bold text-primary shrink-0">
                            {b.officialReference}
                          </span>
                        )}
                      </div>
                      {collectionBookingId && (
                        <a
                          className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline shrink-0"
                          href={`${mode === "partner" ? "/partner/disputes" : "/disputes"}?targetType=BOOKING&targetId=${encodeURIComponent(collectionBookingId)}`}
                        >
                          <AlertCircle className="size-3.5" />
                          <T source="Open a booking dispute" />
                        </a>
                      )}
                    </div>
                    <DialogTitle className="text-base sm:text-lg font-bold tracking-tight text-foreground">
                      <T source="Customer Collections & Settlement" />
                    </DialogTitle>
                    <DialogDescription className="text-xs text-muted-foreground">
                      <T source="Record on-tour guest payments, track partner settlement balance, and review payment receipts." />
                    </DialogDescription>
                  </div>
                </DialogHeader>
                <DialogBody className="p-4 sm:px-6 sm:py-5 pt-3">
                  {collectionBookingId && (
                    <Can permission="collections.view"><BookingCollectionPanel
                      key={collectionBookingId}
                      base={base}
                      bookingId={collectionBookingId}
                      bookingReference={b?.officialReference ?? b?.partnerReference ?? b?.id}
                      mode={mode}
                      onChanged={requestRefreshNow}
                    /></Can>
                  )}
                </DialogBody>
              </>
            );
          })()}
        </DialogContent>
      </DialogRoot>

      {/* Exceptions Modal */}
      <DialogRoot
        open={Boolean(exceptionBookingId)}
        onOpenChange={(open) => !open && closeCancellation()}
      >
        <DialogContent className="max-w-2xl" showClose={!cancellationState.busy}
          onEscapeKeyDown={event=>{if(cancellationInteraction.current.busy)event.preventDefault();}}
          onInteractOutside={event=>{if(cancellationInteraction.current.busy)event.preventDefault();}}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <T source={"Cancellation"} />
              {(() => {
                const row = submitted.find((item) => item.id === exceptionBookingId);
                return row?.officialReference ? (
                  <span className="font-mono text-xs font-normal text-muted-foreground">
                    · {row.officialReference}
                  </span>
                ) : null;
              })()}
            </DialogTitle>
            <DialogDescription><T source={"Process booking cancellations and evaluate penalty policies."} /></DialogDescription>
          </DialogHeader>
          <DialogBody className="pt-2">
            {exceptionBookingId && (
              <BookingExceptionPanel
                key={exceptionBookingId}
                base={base}
                bookingId={exceptionBookingId}
                mode={mode}
                onClose={closeCancellation}
                onChanged={requestRefreshNow}
                onInteractionChange={handleCancellationInteraction}
              />
            )}
          </DialogBody>
          <DialogFooter className="p-3 sm:px-6 sm:py-3 border-t border-border/60">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={closeCancellation}
              disabled={cancellationState.busy}
              className="text-xs h-8 ml-auto cursor-pointer"
            >
              <T source="Close" />
            </Button>
          </DialogFooter>
        </DialogContent>
      </DialogRoot>

      {/* Booking Details / Manifest Modal */}
      <DialogRoot open={Boolean(manifestBookingId)} onOpenChange={(open) => !open && closeManifest()}>
        <DialogContent className="fp-themed-dialog fp-booking-details h-[min(92vh,calc(100dvh-2rem))] max-w-4xl max-h-[calc(100dvh-2rem)]">
          <DialogHeader className="p-3.5 sm:px-6 sm:py-4 border-b border-border/60">
            <div className="flex min-w-0 flex-col gap-1.5">
              {/* Row 1: Eyebrow + Reference + Status Badge */}
              <div className="flex min-w-0 flex-wrap items-start justify-between gap-2 pe-10">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                  <span className="text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-muted-foreground shrink-0">
                    <T source="Booking Details" />
                  </span>
                  {selectedBooking?.officialReference && (
                    <span className="min-w-0 max-w-full break-all rounded-xl border border-primary/30 bg-primary/10 px-2 sm:px-2.5 py-0.5 font-mono text-[11px] sm:text-xs font-bold text-primary">
                      {selectedBooking.officialReference}
                    </span>
                  )}
                </div>
                {selectedBooking && (
                  <div className="shrink-0">
                    <BookingStatus
                      row={selectedBooking}
                      mode={mode}
                      onOpenCancellation={(id) => {
                        closeManifest();
                        setExceptionBookingId(id);
                      }}
                      onOpenDetails={(id, section) => {
                        if (section === "cancellation") {
                          scrollToElementInDialog("booking-cancellation-notice", 56);
                          const el = document.getElementById("booking-cancellation-notice");
                          if (el) {
                            el.classList.add("ring-2", "ring-rose-500/60", "ring-offset-2", "transition-all", "duration-500");
                            setTimeout(() => {
                              el.classList.remove("ring-2", "ring-rose-500/60", "ring-offset-2");
                            }, 2500);
                          }
                        } else {
                          viewBooking(id);
                        }
                      }}
                    />
                  </div>
                )}
              </div>

              {/* Row 2: Hero Tour Title */}
              <DialogTitle className="text-base sm:text-lg font-bold tracking-tight text-foreground truncate">
                {selectedBooking?.productId
                  ? selectedLinkedManifest?.productName ?? productMap.get(selectedBooking.productId) ?? translateUi("Tour")
                  : translateUi("Tour experience details and passenger manifest")}
              </DialogTitle>

              {/* Row 3: Meta details strip */}
              <DialogDescription asChild>
                <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[11px] sm:text-xs text-muted-foreground pt-0.5 [&>span]:max-w-full [&>span]:min-w-0 [&>span>span]:min-w-0 [&>span>span]:[overflow-wrap:anywhere]">
                  {selectedBooking?.serviceDate && (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-muted/80 px-2 sm:px-2.5 py-0.5 sm:py-1 font-medium text-foreground border border-border/60">
                      <Calendar className="size-3 text-muted-foreground shrink-0" />
                      <span>{formatDate(selectedBooking.serviceDate)}</span>
                    </span>
                  )}
                  {selectedBooking?.departureTime && (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-muted/80 px-2 sm:px-2.5 py-0.5 sm:py-1 font-medium text-foreground border border-border/60">
                      <Clock className="size-3 text-muted-foreground shrink-0" />
                      <span><T source="Tour Time Slot" />: {format24HourTime(selectedBooking.departureTime)}</span>
                    </span>
                  )}
                  {selectedBooking?.pickupTime && (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-primary/10 border border-primary/20 px-2 py-0.5 font-medium text-primary">
                      <Clock className="size-3 text-primary shrink-0" />
                      <span><T source="Pickup" /> {formatTime(selectedBooking.pickupTime)}</span>
                    </span>
                  )}
                  {selectedBooking?.leadGuestName && (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-muted/80 px-2 sm:px-2.5 py-0.5 sm:py-1 font-medium text-foreground border border-border/60">
                      <User className="size-3 text-muted-foreground shrink-0" />
                      <span className="font-semibold">{selectedBooking.leadGuestName}</span>
                    </span>
                  )}
                  {selectedBooking?.leadGuestPhone && (
                    <AppTooltip content={translateUi("Chat with guest on WhatsApp")}>
                      <a
                        href={`https://wa.me/${selectedBooking.leadGuestPhone.replace(/[^\d+]/g, "").replace(/^\+/, "")}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-2 sm:px-2.5 py-0.5 sm:py-1 font-medium text-emerald-800 dark:text-emerald-300 hover:bg-emerald-500/20 transition-colors"
                      >
                        <MessageSquare className="size-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span className="font-mono text-xs">{selectedBooking.leadGuestPhone}</span>
                      </a>
                    </AppTooltip>
                  )}
                  {mode === "platform" && selectedBooking?.partnerCompanyId && (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-muted/80 px-2 py-0.5 font-medium text-foreground border border-border/60">
                      <Building2 className="size-3 text-muted-foreground shrink-0" />
                      <span>{selectedLinkedManifest?.partnerName ?? partnerMap.get(selectedBooking.partnerCompanyId) ?? translateUi("Partner Agency")}</span>
                    </span>
                  )}
                </div>
              </DialogDescription>
            </div>
          </DialogHeader>
          <DialogBody className="space-y-3 sm:space-y-4 p-3.5 sm:px-6 sm:py-5 pt-2 sm:pt-2">
            {manifestBookingId && (
              <BookingManifestPanel
                key={manifestBookingId}
                base={base}
                bookingId={manifestBookingId}
                initialDetail={selectedLinkedManifest?.detail}
                refreshSignal={dataRevision}
                onAccessLost={handleManifestAccessLost}
                onChanged={requestRefreshNow}
                onOpenCancellation={() => {
                  const id = manifestBookingId;
                  closeManifest();
                  setExceptionBookingId(id);
                }}
                onOpenRestoration={() => {
                  const id = manifestBookingId;
                  closeManifest();
                  setStatusBookingId(id);
                }}
                onEditAvailabilityChange={setManifestCanEdit}
                onReviewedVersionChange={setManifestReviewedVersion}
                targetSection={manifestTargetSection}
                onOpenChanges={() => { const id = manifestBookingId; closeManifest(); if (mode === "partner") setCorrectionBookingId(id); else router.push(`/approvals?bookingId=${encodeURIComponent(id)}`); }}
              />
            )}
          </DialogBody>
          <DialogFooter className="p-3 sm:px-6 sm:py-4 not-has-[button,a,[role=alert]]:hidden">
            {mode === "platform" && decisionError && (
              <p role="alert" className="w-full rounded-xl border border-destructive/30 bg-destructive/5 p-2.5 text-xs text-destructive">
                {translateUi(decisionError)}
              </p>
            )}
            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 w-full">
              <DialogClose asChild>
                <Button type="button" variant="outline" className="w-full sm:w-auto h-9 rounded-full! px-4 text-xs">
                  <T source="Close" />
                </Button>
              </DialogClose>
              {selectedBooking?.approvalStatus === "CONFIRMED" && mode === "platform" && <Can ownerOnly><Button type="button" variant="outline" className="gap-1.5 h-9 text-xs" onClick={()=>{const id=selectedBooking.id;closeManifest();setStatusBookingId(id);}}><RotateCcw className="size-3.5"/><T source="Change booking status"/></Button></Can>}
              {selectedBooking && (selectedBooking.approvalStatus === "CONFIRMED" || mode === "partner" && ["SUBMITTED", "UNDER_REVIEW", "RESUBMITTED"].includes(selectedBooking.approvalStatus)) && manifestCanEdit && selectedBooking.exceptionStatus === "NONE" && selectedBooking.exceptionCase?.status !== "PENDING" && (
                <Button permission={mode === "platform" ? "bookings.correct" : "bookings.edit"}
                  type="button"
                  variant="outline"
                  className="w-full sm:w-auto gap-1.5 text-xs h-9 rounded-full! border-transparent bg-[#d4af37] px-4 font-semibold text-[#0b1329] shadow-sm hover:bg-[#e6c55a] hover:text-[#0b1329] dark:border-transparent dark:bg-[#d4af37] dark:text-[#0b1329] dark:hover:bg-[#e6c55a]"
                  onClick={() => {
                    const id = selectedBooking.id;
                    closeManifest();
                    setCorrectionBookingId(id);
                  }}
                >
                  <Pencil className="size-3.5" />
                  <span><T source="Edit booking" /></span>
                </Button>
              )}
              {selectedBooking && mode === "platform" && ["SUBMITTED", "UNDER_REVIEW", "RESUBMITTED"].includes(selectedBooking.approvalStatus) && (
                <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 w-full sm:w-auto">
                  <Button
                    asChild
                    variant="outline"
                    className="text-xs h-9 px-3 gap-1.5"
                    disabled={decisionBusy}
                  >
                    <Link href={`/approvals?bookingId=${selectedBooking.id}&action=request-changes`}>
                      <MessageSquare className="size-3.5" />
                      <T source="Request changes" />
                    </Link>
                  </Button>
                  <Button asChild className="w-full sm:w-auto text-xs h-9 font-semibold gap-1.5">
                    <Link href={`/approvals?bookingId=${selectedBooking.id}`}>
                      <CheckCircle2 className="size-4" />
                      <T source="Confirm booking" />
                    </Link>
                  </Button>
                </div>
              )}
            </div>
          </DialogFooter>
        </DialogContent>
      </DialogRoot>

      {(() => {
        const correctionRow = submitted.find((b) => b.id === correctionBookingId);
        const isCancelled = correctionRow?.exceptionStatus === "CANCELLED" || correctionRow?.approvalStatus === "CANCELLED";
        const isDeparturePassed = Boolean(
          correctionRow?.serviceStartsAt &&
          new Date(correctionRow.serviceStartsAt).getTime() <= Date.now()
        );
        return correctionBookingId ? (
          <EditorDialog
            wide
            contentClassName="fp-themed-dialog"
            title={
              isCancelled ? (
                <T source="Reservation Cancelled" />
              ) : isDeparturePassed ? (
                <T source="Booking Details (Tour Time Slot Passed)" />
              ) : (
                <T source="Edit booking" />
              )
            }
            description={
              isCancelled ? (
                <T source="This reservation was cancelled. Booking details are read-only; the owner can use Change booking status for an audited correction." />
              ) : isDeparturePassed ? (
                <T source="Operational modifications are closed because this tour has already departed." />
              ) : (
                <T source="Review and save your corrections. Admin approves the latest submitted details or amendment." />
              )
            }
            dirty={correctionDirty} busy={correctionBusy} onClose={() => { setCorrectionDirty(false); setCorrectionBookingId(""); }}>
              {<BookingCorrectionPanel mode={mode}
                key={correctionBookingId}
                bookingId={correctionBookingId}
                onClose={() => { setCorrectionDirty(false); setCorrectionBookingId(""); }}
                onDirtyChange={setCorrectionDirty} onBusyChange={setCorrectionBusy}
                onChanged={requestRefreshNow}
                onOpenCancellation={() => {
                  const id = correctionBookingId;
                  setCorrectionBookingId("");
                  setExceptionBookingId(id);
                }}
              />}
          </EditorDialog>
        ) : null;
      })()}

      <DialogRoot
        open={Boolean(messageBookingId)}
        onOpenChange={(open) => !open && closeMessage()}
      >
        <DialogContent className="fp-themed-dialog max-w-2xl sm:max-w-3xl max-h-[92vh] overflow-y-auto">
          {(() => {
            const b = submitted.find((item) => item.id === messageBookingId);
            const ref = messageBookingRef ?? b?.officialReference;
            return (
              <DialogHeader className="p-4 sm:px-6 sm:py-4 border-b border-border/60">
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="inline-flex items-center gap-1.5 text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-muted-foreground shrink-0">
                        <MessageSquare className="size-3.5 text-primary" />
                        <T source="Booking Conversation" />
                      </span>
                      {ref && (
                        <span className="rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 font-mono text-[11px] font-bold text-primary shrink-0">
                          {ref}
                        </span>
                      )}
                    </div>
                  </div>
                  <DialogTitle className="text-base sm:text-lg font-bold tracking-tight text-foreground">
                    <T source="Operational Messages" />
                  </DialogTitle>
                  <DialogDescription className="text-xs text-muted-foreground">
                    <T source="Threaded communication between Platform operators and Partner agency." />
                  </DialogDescription>
                </div>
              </DialogHeader>
            );
          })()}
          <DialogBody className="p-4 sm:px-6 sm:py-5 pt-3">
            {messageBookingId && (
              <BusinessMessagePanel mode={mode} bookingId={messageBookingId} />
            )}
          </DialogBody>
        </DialogContent>
      </DialogRoot>
    </section>
  );
}
