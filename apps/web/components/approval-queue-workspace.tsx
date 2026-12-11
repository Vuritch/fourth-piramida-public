"use client";
import dynamic from "next/dynamic";
import { displayDate } from "@/lib/date-display";

import { Can, useAccess, useCan } from "@/components/access-provider";
import { useCommittedCallback } from "@/lib/use-committed-callback";
import { MemoizedListItem } from "@/components/ui/memoized-list-item";
import { useStableRecords } from "@/lib/use-stable-records";

import { usePagedLookup } from "@/lib/use-paged-lookup";
import { Select } from "@/components/ui/select";

import { requestErrorMessage, ApiRequestError, readApiData, fetchApiResponse as fetch } from "@/lib/api-fetch";
import { refreshAfterSave } from "@/lib/saved-refresh";
import { T, useLocalization, useT } from "@/components/localization-provider";
import { AmendmentImpactPanel, amendmentImpactSchema, type AmendmentImpact } from "./amendment-impact-panel";
import { uiDateTimeFormat, uiNumberFormat } from "@/lib/locale-format";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  ArrowRightLeft,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Coins,
  Copy,
  DollarSign,
  DoorClosed,
  Download,
  ExternalLink,
  Eye,
  FileCheck,
  FileText,
  History,
  Image as ImageIcon,
  Info,
  Layers,
  LoaderCircle,
  Lock,
  MapPin,
  MessageSquare,
  PencilLine,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Tag,
  User,
  Users,
  Wallet,
  X,
  XCircle,
  Zap,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/access-button";
import { AnimatedTabs } from "@/components/ui/animated-tabs";
import { StatusBeacon } from "@/components/ui/status-beacon";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import { SearchInput } from "@/components/ui/search-input";
import { getBookingSearchRank, compareBookingReferencesAscending } from "@/lib/booking-change-display";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { localizedCode } from "@/components/localized-code";
import { cn } from "@/lib/utils";

function ApprovalPanelSkeleton() {
  return <div role="status"><span className="sr-only"><T source="Loading…" /></span><Skeleton className="h-24 w-full rounded-xl" /></div>;
}

const BookingCancellationPanel = dynamic(() => import("./booking-cancellation-workspace").then(module => module.BookingCancellationPanel), { loading: ApprovalPanelSkeleton });
const BookingRestorationReviewPanel = dynamic(() => import("./booking-restoration-review-panel").then(module => module.BookingRestorationReviewPanel), { loading: ApprovalPanelSkeleton });
const BookingActivityPanel = dynamic(() => import("./booking-activity-panel").then(module => module.BookingActivityPanel), { loading: ApprovalPanelSkeleton });
const BookingDocumentsWorkspace = dynamic(() => import("./booking-document-panel").then(module => module.BookingDocumentsWorkspace), { loading: ApprovalPanelSkeleton });
const BookingRequirementsPanel = dynamic(() => import("./booking-requirements-panel").then(module => module.BookingRequirementsPanel), { loading: ApprovalPanelSkeleton });
const ReceiptPreviewDialog = dynamic(() => import("./receipt-preview-dialog").then(module => module.ReceiptPreviewDialog));

type Booking = Readonly<{
  id: string;
  officialReference: string;
  partnerCompanyId: string;
  productId: string;
  product?: { id: string; name: string } | null;
  partnerCompany?: { id: string; legalName: string; displayName: string | null };

  approvalStatus: string;
  serviceDate: string;
  departureLocalTime: string | null;
  leadGuestName: string | null;
  adultCount: number;
  childCount: number;
  infantCount: number;
  submittedAt: string | null;
  hasPendingAmendment?: boolean;
  pendingAmendmentCount?: number;
  hasPendingCancellation?: boolean;
  pendingCancellation?: {
    id: string;
    proposedAmount: string;
    currencyCode: string;
    requestNote?: string;
    requestedAt?: string;
  } | null;
  hasConfirmedCommitment?: boolean;
  exceptionStatus?: string;
  completionStatus?: string;
  customerCurrencyCode?: string | null;
  customerSellingAmount?: string | null;
  declaredPartnerCollectionAmount?: string | null;
  expectedFpCollectionAmount?: string | null;
  commercialSnapshot?: {
    settlementCurrencyCode: string;
    settlementAmount: string;
    finalUsdAmount?: string;
    unitsPerUsd?: string;
    fxOverride?: { unitsPerUsd: string; reason?: string } | null;
  } | null;
}>;

type PendingAmendment = Readonly<{
  id: string;
  bookingId: string;
  bookingVersion: number;
  status: "PENDING" | "APPLIED" | "REJECTED" | "INVALIDATED";
  proposedFields: Record<string, unknown>;
  proposedQuote?: {
    finalUsdAmount?: string;
    settlementAmount: string;
    settlementCurrencyCode: string;
  } | null;
  requestedById: string;
  requestedByName: string;
  requestReason: string;
  requestedAt: string;
  decidedById?: string | null;
  decisionReason?: string | null;
  decidedAt?: string | null;
}>;

type AdminCorrection = Readonly<{
  id: string;
  reason: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  createdAt: string;
  actor: { name: string };
}>;


type Detail = Booking &
  Readonly<{
    version: number;
    restorationRequests?: readonly { id: string; status: string; reason?: string }[];
    updatedAt?: string | null;
    leadGuestPhone: string | null;
    leadGuestEmail: string | null;
    partnerReference: string | null;
    notes: string | null;
    tags?: readonly { id: string; label: string }[];
    customTags?: readonly string[];
    customerSellingAmount: string | null;
    customerCurrencyCode: string | null;
    declaredPartnerCollectionAmount: string | null;
    expectedFpCollectionAmount: string | null;
    customerCollectionMode?: string | null;
    pickupHotelName?: string | null;
    roomNumber?: string | null;
    pickupLocalTime?: string | null;
    pickupPartnerNote?: string | null;
    guestLanguageCode?: string | null;
    passengers: readonly {
      ordinal?: number;
      name: string | null;
      nationality: string | null;
      birthDate: string | null;
      identityNumber: string | null;
      passportNumber?: string | null;
      identityExpiry: string | null;
    }[];
    capacityReservation: { status: string; units: number } | null;
    commercialSnapshot?: { settlementAmount: string; settlementCurrencyCode: string; finalUsdAmount?: string; unitsPerUsd?: string; fxOverride?: { unitsPerUsd: string; reason?: string } | null } | null;
    extraServices?: readonly {
      id: string;
      label: string;
      extraPricingUnit?: string;
      prices?: readonly { unit: string; amount: string }[];
    }[];
    latestPartnerUpdate?: {
      id: string;
      createdAt: string;
      actorName: string | null;
      reason: string | null;
      before: Record<string, unknown> | null;
      after: Record<string, unknown> | null;
    } | null;
    walletFunding?: {
      source: string;
      capturedUsd: string;
      refundedUsd: string;
      appliedUsd: string;
      currentlyReservedUsd: string;
    } | null;
    lifecycleEvents: readonly {
      toStatus: string;
      reason: string | null;
      affectedSections: readonly string[];
      duplicateAcknowledged: boolean;
      createdAt?: string;
    }[];
  }>;

type ProductDocRequirement = Readonly<{
  id?: string;
  code: string;
  title: string;
  scope: "BOOKING" | "PASSENGER";
  isRequired: boolean;
  adultRequirement?: string;
  childRequirement?: string;
  infantRequirement?: string;
  allowMultiple?: boolean;
  allowedMimeTypes?: readonly string[];
  maxSizeBytes?: number;
}>;

type BookingDocumentItem = Readonly<{
  id: string;
  requirementId?: string;
  passengerOrdinal?: number | null;
  originalFileName: string;
  mimeType: string;
  byteSize: number;
  reviewStatus?: "PENDING" | "APPROVED" | "REJECTED";
  createdAt?: string;
  requirement?: { code: string; title: string };
}>;

type Quote = Readonly<{
  quoteToken?: string;
  lines: readonly {
    label: string;
    totalUsd: string;
    source: string;
    kind?: "BASE" | "ADDON"; chargeUnit?: string; pricingUnit?: string;
    code?: string;
    quantity?: number;
    amountUsd?: string;
  }[];
  baseUsdAmount?: string;
  addonUsdAmount?: string;
  discountUsdAmount?: string;
  finalUsdAmount: string;
  settlementAmount: string;
  settlementCurrencyCode: string;
  fx: { rateVersionId: string | null; unitsPerUsd: string };
  promotion?: { id?: string; code: string; discountUsdAmount: string } | null;
}>;

type AdjustmentKind = "NONE" | "PERCENT_DISCOUNT" | "FIXED_DISCOUNT" | "FIXED_SURCHARGE" | "FULL_OVERRIDE";

type AdjustmentPreview = Quote &
  Readonly<{
    adjustment: {
      originalUsdAmount: string;
      adjustmentUsdAmount: string;
      finalUsdAmount: string;
    };
  }>;

type Named = Readonly<{ id: string; name?: string; legalName?: string; displayName?: string | null }>;
type Decision = "request-changes" | "reject";
type ApprovalResource = "quote" | "amendments" | "corrections" | "requirements" | "documents" | "impact";
type ResourceState = { status: "idle" | "loading" | "success" | "error"; message?: string; requestId?: string | null };
const approvalResources: readonly ApprovalResource[] = ["quote", "amendments", "corrections", "requirements", "documents", "impact"];
const initialResources = (): Record<ApprovalResource, ResourceState> => ({
  quote: { status: "idle" }, amendments: { status: "idle" }, corrections: { status: "idle" },
  requirements: { status: "idle" }, documents: { status: "idle" }, impact: { status: "idle" },
});

const SECTIONS = [
  { id: "CONTEXT", label: "Context & General", icon: FileText },
  { id: "SERVICE", label: "Service Date & Tour Time Slot", icon: Calendar },
  { id: "GUESTS", label: "Guest Manifest & Counts", icon: Users },
  { id: "PICKUP", label: "Pickup Details & Location", icon: MapPin },
  { id: "OPTIONS", label: "Options & Add-ons", icon: Layers },
  { id: "DOCUMENTS", label: "Traveler Documents & Passports", icon: ShieldAlert },
  { id: "COMMERCIAL", label: "Commercial Terms & Pricing", icon: DollarSign },
  { id: "NO_AVAILABILITY", label: "No availability", icon: Calendar },
] as const;

const readData = readApiData;

type QueuePage = { items: readonly Booking[]; total: number; nextCursor: string | null };
type QueueStats = {
  pendingApprovals: number;
  urgentApprovals: number;
  revisedApprovals: number;
  reviewingApprovals: number;
  newApprovals: number;
  cancellationApprovals?: number;
  restorationApprovals?: number;
};

type RestorationQueueItem = {
  id: string;
  bookingId: string;
  reason: string;
  booking: {
    id: string;
    officialReference: string;
    leadGuestName?: string | null;
    serviceDate: string;
    departureLocalTime: string | null;
    product: { name: string } | null;
    partnerCompany: { legalName: string; displayName: string | null };
  };
};

type RestorationPage = { items: readonly RestorationQueueItem[]; totalCount: number; nextCursor: string | null };
const emptyRestorationPage: RestorationPage = { items: [], totalCount: 0, nextCursor: null };

async function fetchRestorations(params: URLSearchParams, signal: AbortSignal): Promise<RestorationPage> {
  const query = params.toString();
  const page = await fetch(`/api/platform/bookings/restoration-requests${query ? `?${query}` : ""}`, { cache: "no-store", signal })
    .then(readData<RestorationPage>);
  if (!Array.isArray(page?.items) || !Number.isSafeInteger(page.totalCount) || page.totalCount < 0 ||
      page.items.some(item => !item?.id || !item.bookingId || !item.booking?.officialReference || !item.booking.partnerCompany) ||
      !(page.nextCursor === null || typeof page.nextCursor === "string" && page.nextCursor.length > 0 && page.nextCursor !== params.get("cursor"))) {
    throw new Error("The restoration queue response is invalid. Retry loading requests.");
  }
  return page;
}

async function fetchPendingBookings(
  cursor?: string,
  filter?: { tab: string; search: string; partner: string },
  size = 25,
  signal?: AbortSignal,
): Promise<QueuePage> {
  const params = new URLSearchParams({ cursorPage: "1", pageSize: String(size), queue: "1" });
  if (cursor) params.set("cursor", cursor);
  if (filter?.tab && filter.tab !== "ALL" && filter.tab !== "RESTORATIONS") params.set("tab", filter.tab);
  if (filter?.search) params.set("search", filter.search);
  if (filter?.partner && filter.partner !== "ALL") params.set("partnerCompanyId", filter.partner);
  return fetch(`/api/platform/bookings/submitted?${params}`, { cache: "no-store", ...(signal ? { signal } : {}) }).then(readData<QueuePage>);
}

const dateOnly = (value: string | null) => value?.slice(0, 10) ?? "";

function cairoToday() {
  const parts = uiDateTimeFormat(undefined, {
    calendar: "gregory",
    numberingSystem: "latn",
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function cairoTomorrow(todayStr: string) {
  const d = new Date(Date.parse(`${todayStr}T00:00:00Z`) + 86400000);
  return d.toISOString().slice(0, 10);
}

function priority(item: Booking, today: string, tomorrow: string) {
  const date = dateOnly(item.serviceDate);
  return (
    (item.hasPendingCancellation ? 6 : 0) +
    (item.hasPendingAmendment ? 5 : 0) +
    (item.approvalStatus === "RESUBMITTED" ? 4 : 0) +
    (date && date <= today ? 3 : date === tomorrow ? 2 : 0)
  );
}

function formatApprovalCurrency(locale: string, amount: string | number | null | undefined, currency = "USD") {
  if (amount === null || amount === undefined || amount === "") return "—";
  const num = typeof amount === "string" ? parseFloat(amount) : amount;
  if (isNaN(num)) return `${amount} ${currency}`;
  return `${uiNumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(num)} ${currency}`;
}

function formatApprovalUsdConversion(
  locale: string,
  amount: string | number | null | undefined,
  currencyCode?: string | null,
  quoteRef?: Quote | null,
  snapshotRef?: { settlementCurrencyCode?: string; settlementAmount?: string; finalUsdAmount?: string; unitsPerUsd?: string } | null,
  currencyMap?: Record<string, { unitsPerUsd: string }>
): string | null {
  if (!amount || !currencyCode) return null;
  const num = typeof amount === "string" ? parseFloat(amount) : amount;
  if (isNaN(num) || num <= 0) return null;
  const normalized = currencyCode.trim().toUpperCase();
  if (normalized === "USD") return null;

  let unitsPerUsd: number | null = null;
  if (quoteRef?.settlementCurrencyCode?.trim().toUpperCase() === normalized && quoteRef.fx?.unitsPerUsd) {
    unitsPerUsd = parseFloat(quoteRef.fx.unitsPerUsd);
  } else if (snapshotRef?.settlementCurrencyCode?.trim().toUpperCase() === normalized && snapshotRef.unitsPerUsd) {
    unitsPerUsd = parseFloat(snapshotRef.unitsPerUsd);
  } else if (currencyMap?.[normalized]?.unitsPerUsd) {
    unitsPerUsd = parseFloat(currencyMap[normalized].unitsPerUsd);
  }

  if (unitsPerUsd && !isNaN(unitsPerUsd) && unitsPerUsd > 0) {
    const usd = num / unitsPerUsd;
    return `$${uiNumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(usd)} USD`;
  }
  return "FX unavailable";
}

const partnerFieldLabels: Record<string, string> = {
  productId: "Tour",
  serviceDate: "Tour Date",
  departureLocalTime: "Tour Time Slot",
  adultCount: "Adults",
  childCount: "Children",
  infantCount: "Infants",
  leadGuestName: "Lead Guest",
  leadGuestPhone: "WhatsApp Number",
  leadGuestEmail: "Lead Guest Email",
  guestLanguageCode: "Guide Language",
  pickupHotelName: "Hotel Name",
  roomNumber: "Room Number",
  customerCollectionMode: "Customer Collection",
  expectedFpCollectionAmount: "Amount to Collect",
  customerCurrencyCode: "Collection Currency",
  notes: "Booking Notes",
  partnerReference: "Partner Reference",
  passengers: "Travelers",
  extraServices: "Extra Services",
  requestedCapacityUnits: "Capacity units",
};

function getPartnerFieldLabel(key: string): string {
  if (partnerFieldLabels[key]) return partnerFieldLabels[key]!;
  if (key.startsWith("traveler:")) {
    const parts = key.split(":");
    if (parts.length >= 4 && parts[3] === "name") {
      const type = parts[1] === "adult" ? "Adult" : parts[1] === "child" ? "Child" : "Infant";
      return `Traveler Name (${type} ${parts[2]})`;
    }
    return "Traveler Name";
  }
  return key;
}

function formatPartnerFieldDisplay(key: string, value: unknown, t: (k: string) => string): string {
  if (value === null || value === undefined || value === "") return t("Not provided");
  if (key === "serviceDate" && typeof value === "string") return displayDate(value);
  if (key === "customerCollectionMode") {
    return value === "FOURTH_PIRAMIDA" ? t("Fourth Piramida") : t("Partner Agency");
  }
  if (key === "passengers" && Array.isArray(value)) {
    return `${value.length} ${t("travelers")}`;
  }
  if (key === "extraServices" && (value === "None" || value === "none")) {
    return t("None");
  }
  return String(value);
}

function isImageDocument(doc: { mimeType?: string; originalFileName: string }): boolean {
  if (doc.mimeType?.startsWith("image/")) return true;
  const ext = doc.originalFileName.split(".").pop()?.toLowerCase() ?? "";
  return ["png", "jpg", "jpeg", "webp", "gif", "svg"].includes(ext);
}

export function ApprovalQueueWorkspace() {
  const { locale } = useLocalization();
  const formatCurrency = formatApprovalCurrency.bind(null, locale);
  const formatUsdConversion = formatApprovalUsdConversion.bind(null, locale);
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryBookingId = searchParams.get("bookingId");
  const queryAction = searchParams.get("action");
  const queryTab = searchParams.get("tab");
  const access = useAccess();
  const canReviewRestorations = !access || access.workspace === "PLATFORM" && access.owner;
  const validFilterTabs = ["ALL", "ACTION_REQUIRED", "RESUBMITTED", "CANCELLATIONS", "RESTORATIONS", "URGENT"] as const;
  type FilterTab = (typeof validFilterTabs)[number];
  const translateUi = useT();

  const [bookings, setBookings] = useState<readonly Booking[]>([]);
  const [currencies, setCurrencies] = useState<Record<string, { unitsPerUsd: string }>>({});
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [queueStats, setQueueStats] = useState<QueueStats | null>(null);
  const [partners, setPartners] = useState<readonly Named[]>([]);
  const [selectedId, setSelectedId] = useState(queryBookingId ?? "");

  const [restorationPage, setRestorationPage] = useState(emptyRestorationPage);
  const restorations = restorationPage.items;
  const [loadingRestorations, setLoadingRestorations] = useState(false);
  const [restorationReadFailed, setRestorationReadFailed] = useState(false);
  const restorationRequest = useRef<AbortController | null>(null);
  const restorationCursors = useRef(new Set<string>());

  useEffect(() => {
    const linkedBooking = searchParams.get("bookingId");
    if (linkedBooking && linkedBooking !== selectedId) {
      setSelectedId(linkedBooking);
      setMobileTab("workstation");
    }
  }, [searchParams, selectedId]);

  const [mobileTab, setMobileTab] = useState<"queue" | "workstation">(queryBookingId ? "workstation" : "queue");

  useEffect(() => {
    const nextId = queryBookingId ?? "";
    if (currentSelection.current !== nextId) {
      currentSelection.current = nextId;
      detailSequence.current++;
      adjustmentSequence.current++;
      setSelectedId(nextId);
      if (nextId) setMobileTab("workstation");
    }
  }, [queryBookingId]);

  const queryRestorationId = searchParams.get("restorationRequestId");
  const initialFilterTab: FilterTab = queryTab && validFilterTabs.includes(queryTab as FilterTab) && (queryTab !== "RESTORATIONS" || canReviewRestorations)
    ? (queryTab as FilterTab)
    : canReviewRestorations && queryRestorationId
      ? "RESTORATIONS"
      : "ALL";
  const [filterTab, setFilterTab] = useState<FilterTab>(initialFilterTab);

  useEffect(() => {
    if (!canReviewRestorations && (queryTab === "RESTORATIONS" || queryRestorationId)) {
      setFilterTab("ALL");
    } else if (queryTab && validFilterTabs.includes(queryTab as FilterTab)) {
      setFilterTab(queryTab as FilterTab);
    } else if (queryRestorationId) {
      setFilterTab("RESTORATIONS");
    }
  }, [queryTab, queryRestorationId, canReviewRestorations]);

  useEffect(() => {
    if (!canReviewRestorations || !queryRestorationId || queryBookingId) return;
    const controller = new AbortController();
    void fetchRestorations(new URLSearchParams({ requestId: queryRestorationId }), controller.signal)
      .then(page => {
        const match = page.items[0];
        if (!controller.signal.aborted && match) {
          setSelectedId(match.bookingId);
          setMobileTab("workstation");
        }
      })
      .catch(cause => {
        if (!controller.signal.aborted) toast.error(translateUi(requestErrorMessage(cause, "Unable to load restoration requests.")));
      });
    return () => controller.abort();
  }, [canReviewRestorations, queryRestorationId, queryBookingId, translateUi]);

  const [detail, setDetail] = useState<Detail | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [documentRequirements, setDocumentRequirements] = useState<readonly ProductDocRequirement[]>([]);
  const [bookingDocuments, setBookingDocuments] = useState<readonly BookingDocumentItem[]>([]);
  const [previewDoc, setPreviewDoc] = useState<BookingDocumentItem | null>(null);
  const [resources, setResources] = useState(initialResources);
  const detailSequence = useRef(0);
  const loadedBookingId = useRef("");
  const currentSelection = useRef(selectedId);
  currentSelection.current = selectedId;
  const resourceSequence = useRef<Record<ApprovalResource, number>>({ quote: 0, amendments: 0, corrections: 0, requirements: 0, documents: 0, impact: 0 });
  const [amendmentImpact, setAmendmentImpact] = useState<AmendmentImpact | null>(null);
  const impactAmendment = useRef<{ id: string; version: number } | null>(null);
  const [partnerUpdatedConcurrently, setPartnerUpdatedConcurrently] = useState(false);
  const baselineSnapshot = useRef<{
    id: string;
    version: number;
    updatedAt: string | null;
    approvalStatus: string;
    pendingAmendmentId: string | null;
    pendingAmendmentUpdatedAt: string | null;
  } | null>(null);
  const checkingRemote = useRef(false);
  const adjustmentSequence = useRef(0);
  const selectBooking = useCommittedCallback(function selectBooking(id: string) {
    if (id && (loadingQueue || queueReadError)) return;
    currentSelection.current = id;
    detailSequence.current++;
    adjustmentSequence.current++;
    baselineSnapshot.current = null;
    setPartnerUpdatedConcurrently(false);
    setSelectedId(id);
    if (id) {
      setMobileTab("workstation");
    } else setMobileTab("queue");
    const url = new URL(window.location.href);
    url.searchParams.delete("restorationRequestId");
    if (id) {
      url.searchParams.set("bookingId", id);
    } else {
      url.searchParams.delete("bookingId");
    }
    if (typeof window !== "undefined") {
      window.history.pushState({ bookingId: id }, "", url.toString());
    } else {
      router.replace(`${url.pathname}${url.search}`, { scroll: false });
    }
  });

  useEffect(() => {
    const handlePopState = () => {
      if (typeof window === "undefined") return;
      const currentParams = new URLSearchParams(window.location.search);
      const bId = currentParams.get("bookingId") ?? "";
      currentSelection.current = bId;
      setSelectedId(bId);
      if (bId) {
        setMobileTab("workstation");
      } else {
        setMobileTab("queue");
      }
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const [activeTab, setActiveTab] = useState<"overview" | "quote" | "history">("overview");
  const selectFilterTab = useCommittedCallback((tab: FilterTab) => {
    setFilterTab(tab);
    const url = new URL(window.location.href);
    if (tab === "ALL") {
      url.searchParams.delete("tab");
    } else {
      url.searchParams.set("tab", tab);
    }
    router.replace(`${url.pathname}${url.search}`, { scroll: false });
  });
  const canApprove = useCan("bookings.approve");
  const canDownloadDocuments = useCan("bookings.documents");
  const [searchQuery, setSearchQuery] = useState("");
  const searchTerm = searchQuery.trim();
  const [searchReset, setSearchReset] = useState(0);
  function resetSearch() { setSearchQuery(""); setSearchReset((value) => value + 1); }
  const [partnerFilter, setPartnerFilter] = useState("ALL");
  const restorationSearch = searchTerm.slice(0, 200);
  const loadRestorations = useCallback(async (cursor: string | null = null) => {
    if (!canReviewRestorations || cursor && restorationRequest.current) return;
    restorationRequest.current?.abort();
    const controller = new AbortController();
    restorationRequest.current = controller;
    if (!cursor) {
      restorationCursors.current.clear();
      setRestorationPage(emptyRestorationPage);
    }
    setLoadingRestorations(true);
    setRestorationReadFailed(false);
    const params = new URLSearchParams();
    if (cursor) params.set("cursor", cursor);
    if (restorationSearch) params.set("search", restorationSearch);
    if (partnerFilter !== "ALL") params.set("partnerCompanyId", partnerFilter);
    try {
      const page = await fetchRestorations(params, controller.signal);
      if (controller.signal.aborted) return;
      if (page.nextCursor && restorationCursors.current.has(page.nextCursor)) {
        throw new Error("The restoration queue response is invalid. Retry loading requests.");
      }
      if (cursor) restorationCursors.current.add(cursor);
      setRestorationPage(previous => ({
        ...page,
        items: cursor ? [...new Map([...previous.items, ...page.items].map(item => [item.id, item])).values()] : page.items,
      }));
    } catch (cause) {
      if (!controller.signal.aborted) {
        setRestorationReadFailed(true);
        toast.error(translateUi(requestErrorMessage(cause, "Unable to load restoration requests.")));
      }
    } finally {
      if (restorationRequest.current === controller) {
        restorationRequest.current = null;
        setLoadingRestorations(false);
      }
    }
  }, [canReviewRestorations, restorationSearch, partnerFilter, translateUi]);
  useEffect(() => {
    if (canReviewRestorations) void loadRestorations();
    else setRestorationPage(emptyRestorationPage);
    return () => {
      restorationRequest.current?.abort();
      restorationRequest.current = null;
    };
  }, [canReviewRestorations, loadRestorations]);
  const [partnerSearch, setPartnerSearch] = useState("");
  const partnerLookup = usePagedLookup<Named>("/api/platform/partners/lookup", partnerSearch, partnerFilter === "ALL" ? "" : partnerFilter, true, 100);
  useEffect(() => setPartners(partnerLookup.items), [partnerLookup.items]);

  const queueSequence = useRef(0);
  const queueRequest = useRef<AbortController | null>(null);
  const statsRequest = useRef<AbortController | null>(null);
  const bookingList = useRef<HTMLDivElement | null>(null);
  const moreSentinel = useRef<HTMLDivElement | null>(null);
  const workstationRef = useRef<HTMLDivElement | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  const moreRequest = useRef<AbortController | null>(null);
  const loadedCursors = useRef(new Set<string>());

  // Modals & form state
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [adjustmentKind, setAdjustmentKind] = useState<AdjustmentKind>("NONE");
  const [adjustmentValue, setAdjustmentValue] = useState("");
  const [adjustmentReason, setAdjustmentReason] = useState("");
  const [adjustmentPreview, setAdjustmentPreview] = useState<AdjustmentPreview | null>(null);
  const [previewingAdjustment, setPreviewingAdjustment] = useState(false);
  const [requestChangesOpen, setRequestChangesOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [affectedSections, setAffectedSections] = useState<string[]>([]);
  const [fxOverrideActive, setFxOverrideActive] = useState(false);
  const [customFxRate, setCustomFxRate] = useState("");
  const [customFxReason, setCustomFxReason] = useState("");
  const adjustmentIdentity = useRef("");
  adjustmentIdentity.current = JSON.stringify([selectedId, adjustmentKind, adjustmentValue, adjustmentReason, fxOverrideActive, customFxRate, customFxReason]);

  const handledActionRef = useRef<string | null>(null);
  useEffect(() => {
    if (queryAction === "request-changes" && detail && detail.id === (queryBookingId ?? selectedId)) {
      const actionKey = `${detail.id}:request-changes`;
      if (handledActionRef.current !== actionKey) {
        handledActionRef.current = actionKey;
        setReason("");
        setAffectedSections([]);
        setRequestChangesOpen(true);
        if (typeof window !== "undefined") {
          const url = new URL(window.location.href);
          url.searchParams.delete("action");
          router.replace(`${url.pathname}${url.search}`, { scroll: false });
        }
      }
    }
  }, [queryAction, detail, queryBookingId, selectedId, router]);

  const adjustmentValidation = useMemo(() => {
    if (adjustmentKind === "NONE") return { valid: true, error: null };
    const val = adjustmentValue.trim();
    const rsn = adjustmentReason.trim();
    if (!val) {
      return {
        valid: false,
        error: adjustmentKind === "PERCENT_DISCOUNT" ? "Enter discount percentage (e.g. 10.00)" : "Enter adjustment amount in USD (e.g. 25.00)"
      };
    }
    const num = Number(val);
    if (Number.isNaN(num)) {
      return { valid: false, error: "Please enter a valid numeric value." };
    }
    if (adjustmentKind === "PERCENT_DISCOUNT") {
      if (num <= 0 || num > 100) {
        return { valid: false, error: "Discount percentage must be greater than 0% and at most 100%." };
      }
      if (!/^\d{1,3}(\.\d{1,2})?$/.test(val)) {
        return { valid: false, error: "Percentage can have at most two decimal places (e.g. 15.50)." };
      }
    } else {
      if (adjustmentKind !== "FULL_OVERRIDE" && num <= 0) {
        return { valid: false, error: "Amount must be greater than 0.00 USD." };
      }
      if (num < 0) {
        return { valid: false, error: "Amount cannot be negative." };
      }
      if (!/^\d{1,12}(\.\d{1,2})?$/.test(val)) {
        return { valid: false, error: "Enter a valid USD amount with at most two decimal places (e.g. 25.00)." };
      }
    }
    if (rsn.length < 10) {
      return { valid: false, error: `Audit reason must be at least 10 characters (${rsn.length}/10 entered).` };
    }
    return { valid: true, error: null };
  }, [adjustmentKind, adjustmentValue, adjustmentReason]);

  const [busy, setBusy] = useState(false);
  const [loadingQueue, setLoadingQueue] = useState(false);
  const [queueReadError, setQueueReadError] = useState<string | null>(null);
  const [statsReadError, setStatsReadError] = useState<string | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedRef, setCopiedRef] = useState<string | null>(null);

  const [amendments, setAmendments] = useState<readonly PendingAmendment[]>([]);
  const [corrections, setCorrections] = useState<readonly AdminCorrection[]>([]);
  const [amendmentBusy, setAmendmentBusy] = useState(false);
  const [amendmentRejectOpen, setAmendmentRejectOpen] = useState(false);
  const [amendmentRejectReason, setAmendmentRejectReason] = useState("");
  const [selectedAmendment, setSelectedAmendment] = useState<PendingAmendment | null>(null);

  const today = useMemo(() => cairoToday(), []);
  const tomorrow = useMemo(() => cairoTomorrow(today), [today]);

  const stableBookings = useStableRecords(bookings);
  const active = useMemo(() => {
    return stableBookings
      .filter((item) => ["SUBMITTED", "UNDER_REVIEW", "RESUBMITTED"].includes(item.approvalStatus) || Boolean(item.hasPendingAmendment) || Boolean(item.hasPendingCancellation))
      .sort((a, b) => {
        if (searchTerm) {
          const rankA = getBookingSearchRank(a, searchTerm);
          const rankB = getBookingSearchRank(b, searchTerm);
          if (rankA !== rankB) return rankA - rankB;
          return compareBookingReferencesAscending(a, b);
        }
        return (
          priority(b, today, tomorrow) - priority(a, today, tomorrow) ||
          (b.submittedAt ?? "").localeCompare(a.submittedAt ?? "")
        );
      });
  }, [stableBookings, today, tomorrow, searchTerm]);

  // Key metrics
  const cancellationCount = queueStats?.cancellationApprovals ?? active.filter((b) => b.hasPendingCancellation).length;
  const resubmittedCount = queueStats?.revisedApprovals ?? active.filter((b) => b.approvalStatus === "RESUBMITTED" || b.hasPendingAmendment).length;
  const underReviewCount = queueStats?.reviewingApprovals ?? active.filter((b) => b.approvalStatus === "UNDER_REVIEW").length;
  const urgentCount = queueStats?.urgentApprovals ?? active.filter((b) => dateOnly(b.serviceDate) <= tomorrow).length;
  const heldCapacityCount = queueStats?.pendingApprovals ?? active.length;
  const restorationCount = canReviewRestorations ? queueStats?.restorationApprovals ?? restorationPage.totalCount : 0;
  const currentRestoration = useMemo(() => {
    if (!canReviewRestorations || !detail?.id) return null;
    const matchRequest = (id: string) => !queryRestorationId || queryRestorationId === id;
    const fromList = restorations.find((r) => r.bookingId === detail.id && matchRequest(r.id));
    if (fromList) return fromList;
    const fromDetail = detail.restorationRequests?.find(request => request.status === "PENDING" && matchRequest(request.id));
    if (fromDetail) {
      return {
        id: fromDetail.id,
        bookingId: detail.id,
        reason: fromDetail.reason ?? "",
        booking: {
          id: detail.id,
          officialReference: detail.officialReference,
          leadGuestName: detail.leadGuestName,
          serviceDate: detail.serviceDate,
          departureLocalTime: detail.departureLocalTime,
          product: detail.product ? { name: detail.product.name } : null,
          partnerCompany: detail.partnerCompany ?? { legalName: "", displayName: null },
        },
      };
    }
    return null;
  }, [canReviewRestorations, detail, restorations, queryRestorationId]);
  const totalQueue = (queueStats?.pendingApprovals ?? active.length) + restorationCount;

  const showRestorations = canReviewRestorations && (filterTab === "ALL" || filterTab === "RESTORATIONS");

  const partnerName = useCallback((id: string) => {
    const partner = (detail?.partnerCompanyId === id ? detail : stableBookings.find((item) => item.partnerCompanyId === id))?.partnerCompany;
    return partner?.displayName || partner?.legalName || id;
  }, [detail, stableBookings]);

  const productName = useCallback((id: string) => (detail?.productId === id ? detail : stableBookings.find((item) => item.productId === id))?.product?.name ?? id, [detail, stableBookings]);

  const loadImpact = useCallback(async (id: string, amendment: { id: string; version: number } | null) => {
    if (currentSelection.current !== id || !amendment) return;
    const generation = detailSequence.current, sequence = ++resourceSequence.current.impact;
    const isCurrent = () => currentSelection.current === id && detailSequence.current === generation &&
      resourceSequence.current.impact === sequence && impactAmendment.current?.id === amendment.id;
    setAmendmentImpact(null);
    setResources((value) => ({ ...value, impact: { status: "loading" } }));
    try {
      const data = await fetch(`/api/platform/bookings/submitted/${encodeURIComponent(id)}/amendments/${encodeURIComponent(amendment.id)}/impact`, { cache: "no-store" }).then(readData<unknown>);
      if (!isCurrent()) return;
      const parsed = amendmentImpactSchema.safeParse(data);
      if (!parsed.success || parsed.data.bookingId !== id || parsed.data.amendmentId !== amendment.id || parsed.data.bookingVersion !== amendment.version)
        throw new Error("The service returned an unexpected response. Please try again.");
      setAmendmentImpact(parsed.data);
      setResources((value) => ({ ...value, impact: { status: "success" } }));
    } catch (cause) {
      if (!isCurrent()) return;
      setResources((value) => ({ ...value, impact: { status: "error", message: requestErrorMessage(cause, "Unable to complete the request."),
        requestId: cause instanceof ApiRequestError ? cause.requestId : null } }));
    }
  }, []);

  const loadResource = useCallback(async (id: string, resource: ApprovalResource, productId?: string) => {
    if (resource === "impact") return loadImpact(id, impactAmendment.current);
    if (currentSelection.current !== id) return;
    const generation = detailSequence.current;
    const sequence = ++resourceSequence.current[resource];
    const isCurrent = () => currentSelection.current === id && detailSequence.current === generation && resourceSequence.current[resource] === sequence;
    setResources((value) => ({ ...value, [resource]: { status: "loading" } }));
    if (resource === "quote") { setQuote(null); setQuoteError(null); }
    const encoded = encodeURIComponent(id);
    const urls: Record<Exclude<ApprovalResource, "impact">, string> = {
      quote: `/api/platform/bookings/drafts/${encoded}/quote`,
      amendments: `/api/platform/bookings/submitted/${encoded}/amendments`,
      corrections: `/api/platform/bookings/submitted/${encoded}/admin-corrections`,
      requirements: `/api/platform/bookings/products/${encodeURIComponent(productId ?? "")}/document-requirements`,
      documents: `/api/platform/bookings/drafts/${encoded}/documents`,
    };
    try {
      const data = await fetch(urls[resource], { cache: "no-store" }).then(readData<unknown>);
      if (!isCurrent()) return;
      if (resource === "quote") {
        // Confirmed bookings return their immutable snapshot, whose details
        // contain the quote. Never replace that with today's pricing formula.
        const raw = data as Quote & { details?: Quote };
        const value = raw && Array.isArray(raw.lines) ? raw : raw?.details;
        if (!value || !Array.isArray(value.lines) || !value.fx || typeof value.settlementAmount !== "string") {
          throw new Error("The service returned an unexpected response. Please try again.");
        }
        setQuote(value);
      } else {
        if (!Array.isArray(data) || data.some((item) => {
          if (!item || typeof item !== "object") return true;
          if (resource !== "requirements") return typeof (item as { id?: unknown }).id !== "string";
          // This endpoint deliberately identifies requirements by code, not id.
          const requirement = item as Partial<ProductDocRequirement>;
          return typeof requirement.code !== "string" || !requirement.code || typeof requirement.title !== "string" ||
            !["BOOKING", "PASSENGER"].includes(requirement.scope ?? "") || typeof requirement.isRequired !== "boolean" ||
            !Array.isArray(requirement.allowedMimeTypes) || requirement.allowedMimeTypes.some((mime) => typeof mime !== "string") ||
            typeof requirement.maxSizeBytes !== "number" || !Number.isInteger(requirement.maxSizeBytes) || requirement.maxSizeBytes <= 0;
        })) {
          throw new Error("The service returned an unexpected response. Please try again.");
        }
        if (resource === "amendments") {
          const list = data as PendingAmendment[];
          setAmendments(list);
          const pending = list.find((row) => row.status === "PENDING");
          impactAmendment.current = pending ? { id: pending.id, version: pending.bookingVersion } : null;
          setAmendmentImpact(null);
          if (!pending) { resourceSequence.current.impact++; setResources((value) => ({ ...value, impact: { status: "idle" } })); }
          if (baselineSnapshot.current && baselineSnapshot.current.id === id) {
            baselineSnapshot.current.pendingAmendmentId = pending?.id ?? null;
            baselineSnapshot.current.pendingAmendmentUpdatedAt = pending?.requestedAt ?? null;
          }
        }
        if (resource === "corrections") setCorrections(data as AdminCorrection[]);
        if (resource === "requirements") setDocumentRequirements(data as ProductDocRequirement[]);
        if (resource === "documents") setBookingDocuments(data as BookingDocumentItem[]);
      }
      setResources((value) => ({ ...value, [resource]: { status: "success" } }));
      if (resource === "amendments") await loadImpact(id, impactAmendment.current);
    } catch (cause) {
      if (!isCurrent()) return;
      const message = requestErrorMessage(cause, "Unable to complete the request.");
      setResources((value) => ({ ...value, [resource]: { status: "error", message,
        requestId: cause instanceof ApiRequestError ? cause.requestId : null } }));
      if (resource === "quote") setQuoteError(message);
    }
  }, [loadImpact]);

  const loadDetailForId = useCallback(async (id: string) => {
    if (currentSelection.current !== id) return;
    const generation = ++detailSequence.current;
    const isCurrent = () => generation === detailSequence.current && currentSelection.current === id;
    setError(null);
    setResources(initialResources());
    setAmendmentImpact(null); impactAmendment.current = null; resourceSequence.current.impact++;
    setQuote(null);
    setQuoteError(null);
    setAdjustmentPreview(null);
    setPreviewingAdjustment(false);
    adjustmentSequence.current++;
    if (loadedBookingId.current !== id || !id) {
      setDetail(null); setAmendments([]); setCorrections([]);
      setDocumentRequirements([]); setBookingDocuments([]); setPreviewDoc(null);
      setConfirmOpen(false); setRequestChangesOpen(false); setRejectOpen(false);
      setAmendmentRejectOpen(false); setSelectedAmendment(null);
      loadedBookingId.current = id;
    }
    if (!id) { setLoadingDetail(false); return; }
    setLoadingDetail(true);
    const independent = Promise.all([
      loadResource(id, "quote"), loadResource(id, "amendments"), loadResource(id, "corrections"),
    ]);
    try {
      const loadedDetail = await fetch(`/api/platform/bookings/submitted/${encodeURIComponent(id)}`, { cache: "no-store" }).then(readData<Detail>);
      if (!isCurrent()) return;
      if (!loadedDetail || loadedDetail.id !== id) throw new Error("The service returned an unexpected response. Please try again.");
      setDetail(loadedDetail);
      setBookings((prev) => prev.some((b) => b.id === id) ? prev.map((b) => b.id === id ? { ...b, ...loadedDetail } : b) : [loadedDetail, ...prev]);
      baselineSnapshot.current = {
        id: loadedDetail.id,
        version: loadedDetail.version,
        updatedAt: loadedDetail.updatedAt ?? null,
        approvalStatus: loadedDetail.approvalStatus,
        pendingAmendmentId: null,
        pendingAmendmentUpdatedAt: null,
      };
      setPartnerUpdatedConcurrently(false);
      setLoadingDetail(false);
      await Promise.all([independent, loadResource(id, "documents"), loadResource(id, "requirements", loadedDetail.productId)]);
      if (isCurrent()) {
        setPartnerUpdatedConcurrently(false);
      }
    } catch (cause) {
      if (isCurrent()) { setDetail(null); setError(requestErrorMessage(cause, "Unable to load booking details.")); }
    } finally {
      if (isCurrent()) setLoadingDetail(false);
    }
  }, [loadResource]);

  async function handleApproveAmendment(requestId: string) {
    if (!detail || !canApproveAmendment || detail.id !== currentSelection.current || pendingAmendment?.id !== requestId) return;
    setAmendmentBusy(true);
    try {
      await fetch(
        `/api/platform/bookings/submitted/${encodeURIComponent(detail.id)}/amendments/${encodeURIComponent(requestId)}/decision`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ approve: true, reason: "Approved by Platform Admin", impactToken: amendmentImpact?.previewToken }),
        }
      ).then(readData<unknown>);

      toast.success(translateUi("Booking changes confirmed and applied!"), {
        title: translateUi("Changes Approved"),
        action: {
          label: translateUi("Open Reservations Desk"),
          href: `/bookings?bookingId=${encodeURIComponent(detail.id)}`,
        },
      });
      await refreshAfterSave(async () => { await loadDetailForId(detail.id); return refresh(); });
    } catch (cause) {
      toast.error(requestErrorMessage(cause, translateUi("Failed to approve amendment.")));
      if (cause instanceof ApiRequestError && cause.status === 409 && currentSelection.current === detail.id) {
        setPartnerUpdatedConcurrently(true);
        setAmendmentImpact(null);
        setResources((value) => ({ ...value, impact: { status: "error", message: translateUi("The amendment impact changed. Refresh and review the current values before approving.") } }));
      }
    } finally {
      setAmendmentBusy(false);
    }
  }

  async function handleRejectAmendment() {
    if (!detail || !selectedAmendment || !canRejectAmendment || detail.id !== currentSelection.current || pendingAmendment?.id !== selectedAmendment.id) return;
    if (amendmentRejectReason.trim().length < 10) {
      toast.error(translateUi("Please provide a rejection reason (min 10 characters)."));
      return;
    }
    setAmendmentBusy(true);
    try {
      await fetch(
        `/api/platform/bookings/submitted/${encodeURIComponent(detail.id)}/amendments/${encodeURIComponent(selectedAmendment.id)}/decision`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ approve: false, reason: amendmentRejectReason.trim() }),
        }
      ).then(readData<unknown>);

      toast.info(translateUi("Booking change request rejected."), {
        title: translateUi("Changes Rejected"),
      });
      setAmendmentRejectOpen(false);
      setAmendmentRejectReason("");
      setSelectedAmendment(null);
      await refreshAfterSave(async () => { await loadDetailForId(detail.id); return refresh(); });
    } catch (cause) {
      toast.error(requestErrorMessage(cause, translateUi("Failed to reject amendment.")));
    } finally {
      setAmendmentBusy(false);
    }
  }


  const queueFilter = useMemo(
    () => ({ tab: filterTab, search: searchTerm, partner: partnerFilter }),
    [filterTab, searchTerm, partnerFilter]
  );

  function dedupeBookings(items: readonly Booking[]): readonly Booking[] {
    const seen = new Set<string>();
    const result: Booking[] = [];
    for (const b of items) {
      if (b?.id && !seen.has(b.id)) {
        seen.add(b.id);
        result.push(b);
      }
    }
    return result;
  }

  const loadMore = useCallback(async () => {
    if (!nextCursor || busy || loadingQueue || loadingMore || moreRequest.current) return;
    const cursor = nextCursor;
    const sequence = queueSequence.current;
    const controller = new AbortController();
    moreRequest.current = controller;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const page = await fetchPendingBookings(cursor, queueFilter, 25, controller.signal);
      if (controller.signal.aborted || sequence !== queueSequence.current) return;
      if (
        page.nextCursor &&
        (!page.items.length ||
          page.nextCursor === cursor ||
          loadedCursors.current.has(page.nextCursor))
      ) {
        throw new Error("More bookings could not be verified. Retry loading more or refresh the queue.");
      }
      loadedCursors.current.add(cursor);
      setBookings((previous) => dedupeBookings([...previous, ...page.items]));
      setNextCursor(page.nextCursor);
    } catch (cause) {
      if (!controller.signal.aborted && sequence === queueSequence.current) {
        setMoreError(requestErrorMessage(cause, "Unable to load more approval bookings."));
      }
    } finally {
      if (moreRequest.current === controller) {
        moreRequest.current = null;
        setLoadingMore(false);
      }
    }
  }, [nextCursor, busy, loadingQueue, loadingMore, queueFilter]);

  useEffect(() => {
    if (!nextCursor || busy || loadingQueue || loadingMore || moreError || !bookingList.current || !moreSentinel.current)
      return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void loadMore();
      },
      { root: bookingList.current, rootMargin: "100px" },
    );
    observer.observe(moreSentinel.current);
    return () => observer.disconnect();
  }, [nextCursor, busy, loadingQueue, loadingMore, moreError, loadMore]);

  async function refreshStats() {
    statsRequest.current?.abort();
    const controller = new AbortController(); statsRequest.current = controller;
    setStatsReadError(null);
    try {
      const stats = await fetch("/api/platform/overview", { cache: "no-store", signal: controller.signal }).then(readData<QueueStats>);
      if (!controller.signal.aborted) setQueueStats(stats);
    } catch (cause) {
      if (!controller.signal.aborted) setStatsReadError(requestErrorMessage(cause, "Unable to refresh dashboard counts."));
    }
  }

  async function refresh() {
    const sequence = ++queueSequence.current;
    queueRequest.current?.abort();
    const controller = new AbortController(); queueRequest.current = controller;
    moreRequest.current?.abort();
    moreRequest.current = null;
    loadedCursors.current.clear();
    setLoadingMore(false);
    setMoreError(null);
    setLoadingQueue(true);
    setQueueReadError(null);
    try {
      // Counts can recover independently; they must not invalidate a good list.
      void refreshStats();
      void loadRestorations();
      if (queueFilter.tab === "RESTORATIONS") {
        setLoadingQueue(false);
        return true;
      }
      const page = await fetchPendingBookings(undefined, queueFilter, 25, controller.signal);
      if (sequence !== queueSequence.current) return;
      setBookings(dedupeBookings(page.items));
      setNextCursor(page.nextCursor);
      bookingList.current?.scrollTo({ top: 0 });
      return true;
    } catch (cause) {
      if (!controller.signal.aborted && sequence === queueSequence.current) setQueueReadError(requestErrorMessage(cause, "Unable to refresh approvals."));
      return false;
    } finally {
      if (sequence === queueSequence.current) setLoadingQueue(false);
    }
  }

  useEffect(() => {
    let mounted = true;
    const controller = new AbortController();
    void refreshStats();
    void fetch("/api/platform/finance/currencies", { cache: "no-store", signal: controller.signal })
        .then(readData<Array<{ code: string; currentRate?: { unitsPerUsd: string } | null }>>)
        .catch(() => null)
      .then((currencyList) => {
        if (!mounted) return;
        if (Array.isArray(currencyList)) {
          const map: Record<string, { unitsPerUsd: string }> = {};
          for (const item of currencyList) {
            if (item?.code && item?.currentRate?.unitsPerUsd) {
              map[item.code.trim().toUpperCase()] = { unitsPerUsd: item.currentRate.unitsPerUsd };
            }
          }
          setCurrencies(map);
        }
      });
    return () => {
      mounted = false;
      controller.abort(); statsRequest.current?.abort(); queueRequest.current?.abort();
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    const sequence = ++queueSequence.current;
    queueRequest.current?.abort();
    const controller = new AbortController(); queueRequest.current = controller;
    moreRequest.current?.abort();
    moreRequest.current = null;
    loadedCursors.current.clear();
    setLoadingMore(false);
    setMoreError(null);
    setQueueReadError(null);
    setNextCursor(null);

    if (queueFilter.tab === "RESTORATIONS") {
      setLoadingQueue(false);
      return () => {
        mounted = false;
        controller.abort();
      };
    }

    setLoadingQueue(true);
    void fetchPendingBookings(undefined, queueFilter, 25, controller.signal)
      .then((page) => {
        if (mounted && sequence === queueSequence.current) {
          setBookings(dedupeBookings(page.items));
          setNextCursor(page.nextCursor);
          bookingList.current?.scrollTo({ top: 0 });
        }
      })
      .catch((cause: unknown) => {
        if (mounted && sequence === queueSequence.current)
          setQueueReadError(requestErrorMessage(cause, "Unable to load approvals."));
      })
      .finally(() => {
        if (mounted && sequence === queueSequence.current) setLoadingQueue(false);
      });
    return () => {
      mounted = false;
      controller.abort();
    };
  }, [queueFilter]);

  useEffect(() => {
    if (selectedId && workstationRef.current) {
      const header = typeof document !== "undefined" ? document.querySelector("[data-workspace-header]") : null;
      const headerHeight = header ? header.getBoundingClientRect().height : 80;
      const rect = workstationRef.current.getBoundingClientRect();
      const targetTop = window.scrollY + rect.top - headerHeight - 20;
      window.scrollTo({ top: Math.max(0, targetTop), behavior: "smooth" });
      if (typeof workstationRef.current?.scrollTo === "function") {
        workstationRef.current.scrollTo({ top: 0, behavior: "smooth" });
      }
    }
  }, [selectedId, detail?.id]);

  useEffect(() => {
    void loadDetailForId(selectedId);
  }, [selectedId, loadDetailForId]);

  const checkForPartnerUpdates = useCallback(async () => {
    const baseline = baselineSnapshot.current;
    if (!baseline || !selectedId || baseline.id !== selectedId || checkingRemote.current) {
      return;
    }
    checkingRemote.current = true;
    try {
      const detailRes = await fetch(`/api/platform/bookings/submitted/${encodeURIComponent(baseline.id)}`, {
        cache: "no-store",
        headers: { "x-live-check": "1" },
      });
      if (!detailRes.ok) return;
      const detailPayload = await detailRes.json();
      const remoteBooking = detailPayload?.data;
      if (!remoteBooking || remoteBooking.id !== baseline.id) return;

      const amendRes = await fetch(`/api/platform/bookings/${encodeURIComponent(baseline.id)}/amendments`, {
        cache: "no-store",
        headers: { "x-live-check": "1" },
      });
      const amendPayload = amendRes.ok ? await amendRes.json() : null;
      const remoteAmendments: readonly PendingAmendment[] = Array.isArray(amendPayload?.data) ? amendPayload.data : [];
      const remotePending = remoteAmendments.find((a) => a.status === "PENDING");

      const hasBookingChanged =
        remoteBooking.version !== baseline.version ||
        remoteBooking.updatedAt !== baseline.updatedAt ||
        remoteBooking.approvalStatus !== baseline.approvalStatus;

      const hasAmendmentChanged =
        (remotePending?.id ?? null) !== baseline.pendingAmendmentId ||
        (remotePending?.requestedAt ?? null) !== baseline.pendingAmendmentUpdatedAt;

      if (hasBookingChanged || hasAmendmentChanged) {
        if (currentSelection.current === baseline.id) {
          setPartnerUpdatedConcurrently(true);
        }
      }
    } catch {
      // Non-fatal background check
    } finally {
      checkingRemote.current = false;
    }
  }, [selectedId]);

  const handleRefreshPartnerUpdate = useCallback(async () => {
    setPartnerUpdatedConcurrently(false);
    if (selectedId) {
      await loadDetailForId(selectedId);
    }
    void refresh();
  }, [selectedId, loadDetailForId, refresh]);

  useEffect(() => {
    function onBookingRefresh() {
      if (selectedId) {
        if (!partnerUpdatedConcurrently) {
          void checkForPartnerUpdates();
        }
        if (impactAmendment.current) {
          void loadImpact(selectedId, impactAmendment.current);
        }
      }
    }
    window.addEventListener("bookings:refresh", onBookingRefresh);
    return () => {
      window.removeEventListener("bookings:refresh", onBookingRefresh);
    };
  }, [selectedId, partnerUpdatedConcurrently, checkForPartnerUpdates, loadImpact]);

  useEffect(() => {
    if (!selectedId || partnerUpdatedConcurrently) return;
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        void checkForPartnerUpdates();
      }
    }, 10000);
    return () => clearInterval(interval);
  }, [selectedId, partnerUpdatedConcurrently, checkForPartnerUpdates]);

  async function previewConfirmationAdjustment(signal?: AbortSignal) {
    if (!detail || adjustmentKind === "NONE" || !adjustmentValidation.valid) return null;
    const sequence = ++adjustmentSequence.current;
    const identity = adjustmentIdentity.current;
    const generation = detailSequence.current;
    const bookingId = detail.id;
    const isCurrent = () => adjustmentSequence.current === sequence && adjustmentIdentity.current === identity &&
      detailSequence.current === generation && currentSelection.current === bookingId && !signal?.aborted;
    setPreviewingAdjustment(true);
    setError(null);
    try {
      const preview = await fetch(
        `/api/platform/bookings/submitted/${encodeURIComponent(detail.id)}/adjustment-preview`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          signal: signal ?? null,
          body: JSON.stringify({
            adjustment: {
              kind: adjustmentKind,
              value: adjustmentValue.trim(),
              reason: adjustmentReason.trim(),
            },
            fxRateOverride:
              fxOverrideActive && customFxRate.trim() && customFxReason.trim().length >= 10
                ? { unitsPerUsd: customFxRate.trim(), reason: customFxReason.trim() }
                : undefined,
          }),
        }
      ).then(readData<AdjustmentPreview>);
      if (!isCurrent()) return null;
      if (!preview || !Array.isArray(preview.lines) || !preview.fx || !preview.adjustment) throw new Error("The service returned an unexpected response. Please try again.");
      setAdjustmentPreview(preview);
      return preview;
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") {
        return null;
      }
      if (isCurrent()) { setAdjustmentPreview(null); setError(requestErrorMessage(cause, "Unable to preview the price change.")); }
      return null;
    } finally {
      if (isCurrent()) setPreviewingAdjustment(false);
    }
  }

  useEffect(() => {
    if (!confirmOpen || adjustmentKind === "NONE") {
      adjustmentSequence.current++;
      setPreviewingAdjustment(false);
      setAdjustmentPreview(null);
      return;
    }
    if (!adjustmentValidation.valid || !detail) {
      adjustmentSequence.current++;
      setPreviewingAdjustment(false);
      setAdjustmentPreview(null);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void previewConfirmationAdjustment(controller.signal);
    }, 400);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [adjustmentKind, adjustmentValue, adjustmentReason, confirmOpen, adjustmentValidation.valid, detail?.id]);

  function closeConfirmation() {
    if (busy) return;
    setConfirmOpen(false);
    setAdjustmentPreview(null);
    setFxOverrideActive(false);
    setCustomFxRate("");
    setCustomFxReason("");
  }

  function selectStandardQuote() {
    setAdjustmentKind("NONE");
    setAdjustmentValue("");
    setAdjustmentReason("");
    setAdjustmentPreview(null);
    setError(null);
  }

  function startPriceAdjustment() {
    if (adjustmentKind === "NONE") setAdjustmentKind("PERCENT_DISCOUNT");
    setAdjustmentPreview(null);
  }

  async function act(action: "confirm" | Decision, customReason?: string, customSections?: string[]) {
    if (!detail || detail.id !== currentSelection.current || (action === "confirm" ? !canConfirmInitial : !canInitialDecision)) return;
    if (action === "confirm" && (resources.quote.status !== "success" || !quote)) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const finalReason = (customReason ?? reason).trim();
      const finalSections = customSections ?? affectedSections;

      let currentAdjustmentPreview = adjustmentPreview;
      if (action === "confirm" && adjustmentKind !== "NONE" && !currentAdjustmentPreview) {
        if (!adjustmentValidation.valid) {
          toast.error(translateUi(adjustmentValidation.error || "Please provide valid adjustment details."));
          setBusy(false);
          return;
        }
        currentAdjustmentPreview = await previewConfirmationAdjustment();
      }
      if (action === "confirm" && adjustmentKind !== "NONE" && !currentAdjustmentPreview) return;

      const fxOverridePayload =
        fxOverrideActive && customFxRate.trim() && customFxReason.trim().length >= 10
          ? { unitsPerUsd: customFxRate.trim(), reason: customFxReason.trim() }
          : undefined;

      await fetch(`/api/platform/bookings/submitted/${encodeURIComponent(detail.id)}/${action}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          action === "request-changes"
            ? { expectedVersion: detail.version, reason: finalReason, affectedSections: finalSections }
            : action === "reject"
            ? { expectedVersion: detail.version, reason: finalReason }
            : {
                expectedVersion: detail.version,
                adjustment:
                  adjustmentKind === "NONE"
                    ? null
                    : {
                        kind: adjustmentKind,
                        value: adjustmentValue.trim(),
                        reason: adjustmentReason.trim(),
                      },
                expected:
                  adjustmentKind === "NONE"
                    ? quote
                      ? {
                          finalUsdAmount: quote.finalUsdAmount,
                          settlementAmount: fxOverridePayload
                            ? (Number(quote.finalUsdAmount) * Number(fxOverridePayload.unitsPerUsd)).toFixed(2)
                            : quote.settlementAmount,
                          fxRateVersionId: fxOverridePayload ? null : quote.fx.rateVersionId,
                          quoteToken: quote.quoteToken,
                        }
                      : null
                    : currentAdjustmentPreview
                    ? {
                        finalUsdAmount: currentAdjustmentPreview.finalUsdAmount,
                        settlementAmount: fxOverridePayload
                          ? (Number(currentAdjustmentPreview.finalUsdAmount) * Number(fxOverridePayload.unitsPerUsd)).toFixed(2)
                          : currentAdjustmentPreview.settlementAmount,
                        fxRateVersionId: fxOverridePayload ? null : currentAdjustmentPreview.fx.rateVersionId,
                        quoteToken: currentAdjustmentPreview.quoteToken,
                      }
                    : null,
                fxRateOverride: fxOverridePayload,
              }
        ),
      }).then(readData<unknown>);

      await refreshAfterSave(refresh);
      if (currentSelection.current !== detail.id) return;
      setConfirmOpen(false);
      setRequestChangesOpen(false);
      setRejectOpen(false);
      setReason("");
      setAffectedSections([]);
      setAdjustmentKind("NONE");
      setAdjustmentValue("");
      setAdjustmentReason("");
      setAdjustmentPreview(null);
      setFxOverrideActive(false);
      setCustomFxRate("");
      setCustomFxReason("");

      if (action === "confirm") {
        toast.success(
          `Booking ${detail.officialReference} confirmed and locked! Commercial terms are active on Reservations Desk.`,
          {
            title: translateUi("Booking Confirmed & Locked"),
            action: {
              label: translateUi("Open Reservations Desk"),
              href: `/bookings?bookingId=${encodeURIComponent(detail.id)}`,
            },
          }
        );
        selectBooking("");
      } else if (action === "reject") {
        toast.error(`Booking ${detail.officialReference} rejected; held inventory capacity was released.`, {
          title: translateUi("Booking Rejected"),
        });
        selectBooking("");
      } else {
        toast.warning(`Changes requested for ${detail.officialReference}; booking returned to partner draft.`, {
          title: translateUi("Changes Requested"),
        });
        selectBooking("");
      }
    } catch (cause) {
      const message = requestErrorMessage(cause, "Unable to update booking decision.");
      toast.error(message, { title: translateUi("Decision Error") });
    } finally {
      setBusy(false);
    }
  }

  const filteredQueue = useStableRecords(active);

  function handleCopy(text: string) {
    void navigator.clipboard.writeText(text);
    setCopiedRef(text);
    setTimeout(() => setCopiedRef(null), 2000);
  }

  const previousRequest = detail?.lifecycleEvents.filter((event) => event.toStatus === "CHANGES_REQUESTED").at(-1);
  const partnerChanges = useMemo(() => {
    if (!detail?.latestPartnerUpdate?.after) return [];
    const after = { ...detail.latestPartnerUpdate.after };
    const before = { ...(detail.latestPartnerUpdate.before ?? {}) };

    if (!("extraServices" in after) && ("selectedOptionChoiceIds" in after || "selectedOptionQuantities" in after)) {
      const choiceIds = (Array.isArray(after["selectedOptionChoiceIds"]) ? after["selectedOptionChoiceIds"] : []) as string[];
      const bChoiceIds = (Array.isArray(before["selectedOptionChoiceIds"]) ? before["selectedOptionChoiceIds"] : []) as string[];
      const qMap = (after["selectedOptionQuantities"] && typeof after["selectedOptionQuantities"] === "object" ? after["selectedOptionQuantities"] : {}) as Record<string, number>;
      const bQMap = (before["selectedOptionQuantities"] && typeof before["selectedOptionQuantities"] === "object" ? before["selectedOptionQuantities"] : {}) as Record<string, number>;

      const knownChoices = new Map<string, string>();
      if (Array.isArray(detail?.extraServices)) {
        for (const es of detail.extraServices) {
          if (es?.id && es?.label) knownChoices.set(es.id, es.label);
        }
      }
      if (Array.isArray(quote?.lines)) {
        for (const l of quote.lines) {
          if (l?.choiceId && l?.label) knownChoices.set(l.choiceId, l.label);
        }
      }

      const formatList = (ids: string[], q: Record<string, number>) => {
        if (!ids.length) return "None";
        return ids.map((id) => `${q[id] ?? 1}x ${knownChoices.get(id) ?? "Extra Service"}`).join(", ");
      };

      before["extraServices"] = formatList(bChoiceIds, bQMap);
      after["extraServices"] = formatList(choiceIds, qMap);
    }

    const ignoredKeys = new Set([
      "selectedOptionChoiceIds",
      "selectedOptionQuantities",
      "selectedOptionPassengerQuantities",
      "consumedOptionChoiceIds",
      "promotionCode",
      "id",
      "version",
      "businessRulesVersion",
      "productId",
      "partnerCompanyId",
      "createdAt",
      "updatedAt",
    ]);
    const allKeys = Object.keys(after);
    return allKeys
      .filter((key) => {
        if (ignoredKeys.has(key)) return false;
        const bVal = JSON.stringify(before[key] ?? null);
        const aVal = JSON.stringify(after[key] ?? null);
        return bVal !== aVal;
      })
      .map((key) => ({
        key,
        label: getPartnerFieldLabel(key),
        before: before[key],
        after: after[key],
      }));
  }, [detail?.latestPartnerUpdate, detail?.extraServices, quote?.lines]);
  const pendingAmendment = resources.amendments.status === "success" ? amendments.find((a) => a.status === "PENDING") : undefined;
  const currentDetail = detail?.id === selectedId && !loadingDetail;
  const activeConfirmed = currentDetail && detail?.approvalStatus === "CONFIRMED" && detail.exceptionStatus === "NONE" && detail.completionStatus !== "COMPLETED";
  const canInitialDecision = Boolean(currentDetail && detail && !detail.hasConfirmedCommitment && !detail.commercialSnapshot &&
    ["SUBMITTED", "UNDER_REVIEW", "RESUBMITTED"].includes(detail.approvalStatus) && resources.amendments.status === "success" && !pendingAmendment);
  const canRejectAmendment = Boolean(activeConfirmed && pendingAmendment);
  const canApproveAmendment = Boolean(canRejectAmendment && resources.quote.status === "success" && quote &&
    resources.documents.status === "success" && resources.requirements.status === "success" && resources.impact.status === "success" &&
    amendmentImpact?.bookingId === detail?.id && amendmentImpact?.amendmentId === pendingAmendment?.id && amendmentImpact?.canApprove && !amendmentImpact.blockers.length);
  const canConfirmInitial = Boolean(canInitialDecision && resources.quote.status === "success" && quote &&
    detail?.capacityReservation?.status === "HELD" && resources.documents.status === "success" && resources.requirements.status === "success");
  const confirmationQuote = adjustmentKind !== "NONE" && adjustmentPreview ? adjustmentPreview : quote;
  const effectiveSettlementRate = fxOverrideActive && Number(customFxRate) > 0 ? Number(customFxRate) : null;
  const effectiveSettlementAmount =
    effectiveSettlementRate && confirmationQuote
      ? (Number(confirmationQuote.finalUsdAmount) * effectiveSettlementRate).toFixed(2)
      : confirmationQuote?.settlementAmount;
  const confirmationPriceAdjusted = adjustmentKind !== "NONE" && Boolean(adjustmentPreview);
  const confirmationUnits = detail?.capacityReservation?.units ?? 0;
  const confirmationGuests = detail
    ? [
        detail.adultCount > 0 ? `${detail.adultCount} ${translateUi(detail.adultCount === 1 ? "Adult" : "Adults")}` : null,
        detail.childCount > 0 ? `${detail.childCount} ${translateUi(detail.childCount === 1 ? "Child" : "Children")}` : null,
        detail.infantCount > 0 ? `${detail.infantCount} ${translateUi(detail.infantCount === 1 ? "Infant" : "Infants")}` : null,
      ].filter((value): value is string => Boolean(value)).join(" · ")
    : "";
  const resourceLabels: Record<ApprovalResource, { error: string; retry: string }> = {
    quote: { error: translateUi("Could not load the current quote."), retry: translateUi("Retry quote") },
    amendments: { error: translateUi("Could not load amendments."), retry: translateUi("Retry amendments") },
    corrections: { error: translateUi("Could not load correction history."), retry: translateUi("Retry correction history") },
    requirements: { error: translateUi("Could not load document requirements."), retry: translateUi("Retry document requirements") },
    documents: { error: translateUi("Could not load documents."), retry: translateUi("Retry documents") },
    impact: { error: translateUi("Could not load amendment impact."), retry: translateUi("Refresh amendment impact") },
  };
  const duplicateAcknowledged = detail?.lifecycleEvents.some(
    (event) => ["SUBMITTED", "RESUBMITTED"].includes(event.toStatus) && event.duplicateAcknowledged
  );

    const renderDesktopRow = useCallback((item: Booking, itemIdx: number) => {
      const isSelected = selectedId === item.id;
      const sDate = dateOnly(item.serviceDate);
      const isToday = sDate === today;
      const isPast = sDate < today;
      const isTomorrow = sDate === tomorrow;
      const isResubmitted = item.approvalStatus === "RESUBMITTED";
      const isUnderReview = item.approvalStatus === "UNDER_REVIEW";
      const totalGuests = (item.adultCount || 0) + (item.childCount || 0) + (item.infantCount || 0);

      return (
        <Can permission="bookings.approve">
          <button
            key={item.id ? `queue-booking-${item.id}` : `queue-item-idx-${itemIdx}`}
            type="button"
            onClick={() => selectBooking(item.id)}
            className={cn(
              "group w-full rounded-xl border p-3 text-left text-xs transition-all relative cursor-pointer min-w-0 max-w-full overflow-hidden",
              isSelected
                ? "border-[#d4af37] bg-[#d4af37]/[0.08] shadow-sm ring-1 ring-[#d4af37]/60 border-s-[3px] border-s-[#d4af37] dark:bg-[#d4af37]/15 dark:border-[#d4af37]"
                : isToday || item.hasPendingCancellation
                ? "border-border/70 bg-card hover:border-[#d4af37]/50 hover:bg-muted/20 border-s-[3px] border-s-rose-500 shadow-2xs"
                : isTomorrow
                ? "border-border/70 bg-card hover:border-[#d4af37]/50 hover:bg-muted/20 border-s-[3px] border-s-amber-500 shadow-2xs"
                : isResubmitted || item.hasPendingAmendment
                ? "border-border/70 bg-card hover:border-[#d4af37]/50 hover:bg-muted/20 border-s-[3px] border-s-purple-500 shadow-2xs"
                : isPast
                ? "border-border/70 bg-card hover:border-[#d4af37]/50 hover:bg-muted/20 border-s-[3px] border-s-muted-foreground/30 shadow-2xs"
                : "border-border/70 bg-card hover:border-[#d4af37]/50 hover:bg-muted/20 border-s-[3px] border-s-transparent shadow-2xs"
            )}
          >
            <div className="space-y-1.5 min-w-0">
              {/* Top Row: Ref, Partner name, Single prioritized badge */}
              <div className="flex items-center justify-between gap-2 min-w-0">
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  <span className="font-mono font-bold text-xs text-[#8a6d1f] dark:text-[#e6c55a] shrink-0">
                    {item.officialReference}
                  </span>
                  <span className="text-[11px] text-muted-foreground truncate" dir="auto">
                    · {partnerName(item.partnerCompanyId)}
                  </span>
                </div>

                <div className="shrink-0">
                  {item.hasPendingCancellation ? (
                    <Badge className="border border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300 px-1.5 py-0.5 text-[10px] font-semibold rounded-full shrink-0 flex items-center gap-1">
                      <XCircle className="size-2.5 text-rose-600 dark:text-rose-400" />
                      <T source={"Cancellation"} />
                    </Badge>
                  ) : item.hasPendingAmendment ? (
                    <Badge className="border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 px-1.5 py-0.5 text-[10px] font-semibold rounded-full shrink-0 flex items-center gap-1">
                      <PencilLine className="size-2.5 text-amber-600 dark:text-amber-400" />
                      <T source={"Amendment"} />
                    </Badge>
                  ) : isResubmitted ? (
                    <Badge className="border border-purple-500/30 bg-purple-500/10 text-purple-700 dark:text-purple-300 px-1.5 py-0.5 text-[10px] font-semibold rounded-full shrink-0 flex items-center gap-1">
                      <RotateCcw className="size-2.5 text-purple-600 dark:text-purple-400" />
                      <T source={"Resubmitted"} />
                    </Badge>
                  ) : isToday ? (
                    <Badge className="border border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300 px-1.5 py-0.5 text-[10px] font-semibold flex items-center gap-1 rounded-full shrink-0">
                      <span className="size-1.5 rounded-full bg-rose-500 animate-pulse" />
                      <T source={"Departs Today"} />
                    </Badge>
                  ) : isTomorrow ? (
                    <Badge className="border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400 px-1.5 py-0.5 text-[10px] font-semibold flex items-center gap-1 rounded-full shrink-0">
                      <span className="size-1.5 rounded-full bg-amber-500" />
                      <T source={"Departs Tomorrow"} />
                    </Badge>
                  ) : isUnderReview ? (
                    <Badge className="border border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300 px-1.5 py-0.5 text-[10px] font-semibold rounded-full shrink-0 flex items-center gap-1">
                      <Clock className="size-2.5 text-sky-600 dark:text-sky-400" />
                      <T source={"Under Review"} />
                    </Badge>
                  ) : isPast ? (
                    <Badge variant="outline" className="border-border/70 bg-muted/60 text-muted-foreground px-1.5 py-0.5 text-[10px] font-medium rounded-full shrink-0">
                      <T source={"Past Date"} />
                    </Badge>
                  ) : (
                    <Badge className="border border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300 px-1.5 py-0.5 text-[10px] font-semibold rounded-full shrink-0">
                      <T source={"New"} />
                    </Badge>
                  )}
                </div>
              </div>

              {/* Tour Title */}
              <p className="line-clamp-1 text-xs font-bold text-foreground group-hover:text-primary transition-colors">
                {productName(item.productId)}
              </p>

              {/* Bottom Row: Service Date & Compact Guests */}
              <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-1.5 text-[11px] text-muted-foreground">
                <div className="flex items-center gap-1 font-medium text-foreground/80 shrink-0">
                  <Calendar className="size-3 shrink-0 text-primary" />
                  <span>{displayDate(sDate)}</span>
                  {item.departureLocalTime && (
                    <span className="text-muted-foreground font-mono">@{item.departureLocalTime}</span>
                  )}
                </div>
                <div className="flex items-center gap-1 font-medium text-muted-foreground shrink-0">
                  <Users className="size-3 shrink-0 text-[#8a6d1f] dark:text-[#d4af37]" />
                  <span>
                    {totalGuests === 1 ? <T source="1 guest" /> : <T source="{count} guests" values={{ count: totalGuests }} />}
                  </span>
                </div>
              </div>
            </div>
          </button>
        </Can>
      );
    }, [selectedId, today, tomorrow, selectBooking, partnerName, productName]);

  const renderRestorationRow = useCallback((item: RestorationQueueItem) => {
    const isSelected = selectedId === item.bookingId;
    const sDate = dateOnly(item.booking.serviceDate);
    const isToday = sDate === today;
    const isPast = sDate < today;
    const isTomorrow = sDate === tomorrow;

    return (
      <Can permission="bookings.approve" key={`restoration-item-${item.id}`}>
        <div
          role="button"
          tabIndex={0}
          onClick={() => {
            selectBooking(item.bookingId);
            if (mobileTab === "queue") setMobileTab("workstation");
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              selectBooking(item.bookingId);
              if (mobileTab === "queue") setMobileTab("workstation");
            }
          }}
          className={cn(
            "group w-full rounded-xl border p-3 text-left text-xs transition-all relative cursor-pointer min-w-0 max-w-full overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            isSelected
              ? "border-[#d4af37] bg-[#d4af37]/[0.08] shadow-sm ring-1 ring-[#d4af37]/60 border-s-[3px] border-s-[#d4af37] dark:bg-[#d4af37]/15 dark:border-[#d4af37]"
              : isToday
              ? "border-border/70 bg-card hover:border-[#d4af37]/50 hover:bg-muted/20 border-s-[3px] border-s-rose-500 shadow-2xs"
              : isTomorrow
              ? "border-border/70 bg-card hover:border-[#d4af37]/50 hover:bg-muted/20 border-s-[3px] border-s-amber-500 shadow-2xs"
              : isPast
              ? "border-border/70 bg-card hover:border-amber-500/50 hover:bg-muted/20 border-s-[3px] border-s-muted-foreground/30 shadow-2xs"
              : "border-border/70 bg-card hover:border-amber-500/50 hover:bg-muted/20 border-s-[3px] border-s-amber-500/60 shadow-2xs"
          )}
        >
          <div className="space-y-1.5 min-w-0">
            {/* Top Row: Ref, Partner name, Restoration badge */}
            <div className="flex items-center justify-between gap-2 min-w-0">
              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                <span className="font-mono font-bold text-xs text-[#8a6d1f] dark:text-[#e6c55a] shrink-0">
                  {item.booking.officialReference}
                </span>
                <span className="text-[11px] text-muted-foreground truncate" dir="auto">
                  · {item.booking.partnerCompany.displayName ?? item.booking.partnerCompany.legalName}
                </span>
              </div>

              <div className="shrink-0">
                {isToday ? (
                  <Badge className="border border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300 px-1.5 py-0.5 text-[10px] font-semibold flex items-center gap-1 rounded-full shrink-0">
                    <span className="size-1.5 rounded-full bg-rose-500 animate-pulse" />
                    <T source={"Departs Today"} />
                  </Badge>
                ) : (
                  <Badge className="border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 px-1.5 py-0.5 text-[10px] font-semibold rounded-full shrink-0 flex items-center gap-1">
                    <History className="size-2.5 text-amber-600 dark:text-amber-400" />
                    <T source={"Restoration"} />
                  </Badge>
                )}
              </div>
            </div>

            {/* Tour Title */}
            <p className="line-clamp-1 text-xs font-bold text-foreground group-hover:text-primary transition-colors">
              {item.booking.product?.name}
            </p>

            {/* Service Date & Lead Guest */}
            <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-1.5 text-[11px] text-muted-foreground">
              <div className="flex items-center gap-1 font-medium text-foreground/80 shrink-0">
                <Calendar className="size-3 shrink-0 text-primary" />
                <span>{displayDate(sDate)}</span>
                {item.booking.departureLocalTime && (
                  <span className="text-muted-foreground font-mono">@{item.booking.departureLocalTime}</span>
                )}
              </div>
              {item.booking.leadGuestName && (
                <div className="flex items-center gap-1 font-medium text-muted-foreground text-[11px] min-w-0">
                  <User className="size-3 shrink-0 text-[#8a6d1f] dark:text-[#d4af37]" />
                  <span className="truncate max-w-[120px] font-semibold text-foreground">{item.booking.leadGuestName}</span>
                </div>
              )}
            </div>

            {/* Partner reason quote */}
            {item.reason && (
              <div className="mt-1 rounded-lg border-l-2 border-amber-500 bg-amber-500/[0.06] dark:bg-amber-500/10 px-2 py-1 text-xs text-foreground/90 space-y-0.5">
                <p className="italic text-[11px] leading-relaxed break-words line-clamp-1">
                  "{item.reason}"
                </p>
              </div>
            )}
          </div>
        </div>
      </Can>
    );
  }, [selectedId, today, tomorrow, selectBooking, mobileTab]);

  return (
    <div className="space-y-4 sm:space-y-6 min-w-0 max-w-full overflow-x-clip">
      {/* Unified Approval Dashboard Card */}
      <section
        aria-label={translateUi("Approval overview")}
        className="relative isolate overflow-hidden rounded-2xl border border-border/80 bg-card p-4 sm:p-5 shadow-xs space-y-4 sm:space-y-5 min-w-0 max-w-full"
      >
        {/* Top Header Row */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          {/* Same type scale as the shared page header (components/page-header.tsx) */}
          <div className="min-w-0 max-w-2xl py-0.5">
            <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.18em] text-[#8a6d1f] dark:text-[#e6c55a]">
              <T source="Commercial Operations" />
            </p>
            <h1 className="text-2xl sm:text-3xl lg:text-[2.2rem] font-bold leading-tight tracking-tight text-[#0b1329] dark:text-white">
              <T source="Approval Queue" />
            </h1>
            <p className="mt-1.5 text-xs sm:text-sm lg:text-base leading-relaxed text-[#5a6378] dark:text-white/70">
              <T source="Audit incoming partner reservations, verify held capacity & B2B quotes, and confirm commercial terms." />
            </p>
          </div>
          <Button
            asChild
            variant="outline"
            size="sm"
            className="h-10 gap-2 px-5 text-sm font-semibold shadow-xs rounded-xl border-border/80 hover:border-accent/50 hover:bg-accent/10 transition-colors"
          >
            <Link href="/bookings">
              <span><T source="Go to Reservations Desk" /></span>
              <ArrowRight className="size-3.5 rtl:rotate-180" />
            </Link>
          </Button>
        </div>

        {/* Hairline Divider */}
        <div className="border-t border-border/60" />

        {/* Streamlined Filter Tabs Strip (disputes-style) */}
        <div className="overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden -mx-1 px-1 py-0.5">
          <AnimatedTabs
            activeId={filterTab}
            className="flex items-center gap-1 min-w-max"
            gliderClassName="shadow-xs rounded-lg"
          >
            {[
              { id: "ALL" as const, label: "All", count: totalQueue, tone: null },
              { id: "ACTION_REQUIRED" as const, label: "New", count: queueStats?.newApprovals ?? active.filter((b) => b.approvalStatus === "SUBMITTED").length, tone: null },
              { id: "RESUBMITTED" as const, label: "Resubmitted", count: resubmittedCount, tone: null },
              { id: "CANCELLATIONS" as const, label: "Cancellations", count: cancellationCount, tone: "rose" as const },
              { id: "RESTORATIONS" as const, label: "Restorations", count: restorationCount, tone: "amber" as const },
              { id: "URGENT" as const, label: "Urgent", count: urgentCount, tone: "rose" as const },
            ]
              .filter((tab) => (tab.id !== "RESUBMITTED" || canApprove) && (tab.id !== "RESTORATIONS" || canReviewRestorations))
              .map((tab) => {
                const selected = filterTab === tab.id;
                const alert = tab.tone !== null && tab.count > 0 ? tab.tone : null;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    data-tab-id={tab.id}
                    onClick={() => selectFilterTab(tab.id)}
                    className={cn(
                      "px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5",
                      selected ? "text-primary-foreground font-bold" : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <T source={tab.label} />
                    <span
                      data-slot="tab-badge"
                      className={cn(
                        "px-1.5 py-0.5 rounded-full text-[10px] tabular-nums font-semibold",
                        selected
                          ? "bg-background/25 text-primary-foreground"
                          : alert === "rose"
                          ? "bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                          : alert === "amber"
                          ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                          : "bg-muted text-muted-foreground"
                      )}
                    >
                      {loadingQueue ? "…" : tab.count}
                    </span>
                  </button>
                );
              })}
          </AnimatedTabs>
        </div>
      </section>

      {/* Mobile Mode Switcher (lg:hidden) */}
      <div className="lg:hidden p-1 rounded-xl bg-muted/40 border border-border/80 shadow-2xs">
        <AnimatedTabs
          activeId={mobileTab}
          className="grid grid-cols-2 w-full gap-1"
          gliderClassName="shadow-xs rounded-lg"
        >
          <button
            type="button"
            data-tab-id="queue"
            onClick={() => setMobileTab("queue")}
            className={cn(
              "flex min-w-0 flex-1 basis-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-2 py-2 text-center text-xs font-bold transition-colors cursor-pointer",
              mobileTab === "queue" ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Clock className="size-3.5 shrink-0" />
            <span><T source="Queue Backlog" /></span>
            <span data-slot="tab-badge" className="text-[10px] px-1.5 py-0.2 rounded-full bg-background/20 tabular-nums">
              {filterTab === "RESTORATIONS" ? restorations.length : filterTab === "ALL" ? (filteredQueue.length + restorations.length) : filteredQueue.length}
            </span>
          </button>
          <button
            type="button"
            data-tab-id="workstation"
            onClick={() => setMobileTab("workstation")}
            className={cn(
              "flex min-w-0 flex-1 basis-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-2 py-2 text-center text-xs font-bold transition-colors cursor-pointer",
              mobileTab === "workstation" ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground"
            )}
          >
            <ClipboardCheck className="size-3.5 shrink-0" />
            <span className="sm:hidden"><T source="Workstation" /></span>
            <span className="hidden sm:inline"><T source="Inspection Workstation" /></span>
            {selectedId && (
              <span data-slot="tab-badge" className="hidden min-[430px]:inline text-[10px] px-1.5 py-0.2 rounded-full bg-background/20 font-mono truncate max-w-[90px]">
                {detail?.officialReference || "1"}
              </span>
            )}
          </button>
        </AnimatedTabs>
      </div>

      {/* Main Split Layout: Backlog Queue (Left) & Command Center Workstation (Right) */}
      <div className="grid gap-4 sm:gap-6 lg:grid-cols-[minmax(330px,410px)_minmax(0,1fr)] xl:grid-cols-[430px_minmax(0,1fr)] min-w-0 max-w-full">
        {/* Left Column: Queue Backlog */}
        <div className={cn("space-y-4 min-w-0 max-w-full", mobileTab !== "queue" && "hidden md:block")}>
          <Card className="border-border/80 shadow-2xs overflow-hidden min-w-0 max-w-full">
            <CardHeader className="p-3 sm:p-4 pb-2.5 sm:pb-3 border-b border-border/70 bg-muted/20 space-y-2.5 sm:space-y-3 min-w-0 max-w-full">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <CardTitle className="text-sm sm:text-base font-semibold text-foreground truncate">
                    <T source={"Queue Backlog"} />
                  </CardTitle>
                  <CardDescription className="text-[11px] sm:text-xs truncate">
                    {filterTab === "RESTORATIONS" ? restorations.length : filteredQueue.length} <T source={"of"} /> {filterTab === "RESTORATIONS" ? restorationPage.totalCount : totalQueue} <T source={"waiting decisions"} />
                  </CardDescription>
                </div>
                <div className="flex items-center gap-1.5 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-lg border border-border/80 bg-background text-[10px] sm:text-[11px] font-mono text-muted-foreground shrink-0">
                  <Clock className="size-3 text-primary shrink-0" />
                  <span><T source={"Cairo:"} /> {today}</span>
                </div>
              </div>

              {/* Consolidated Search & Partner Filter Controls */}
              <div className="space-y-2 min-w-0 max-w-full">
                <div className="relative min-w-0">
                  <Search className="absolute start-3 top-1/2 size-3.5 -translate-y-1/2 text-[#8a6d1f] dark:text-[#d4af37] pointer-events-none" />
                  <SearchInput
                    type="search"
                    placeholder={translateUi("Search reference, tour, partner, guest...")}
                    value={searchQuery}
                    resetKey={searchReset}
                    onValueChange={setSearchQuery}
                    className="h-9 ps-9 pe-8 text-xs bg-background rounded-xl border border-input focus-visible:ring-1 focus-visible:ring-ring"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={resetSearch}
                      className="absolute end-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                      title={translateUi("Clear search")}
                      aria-label={translateUi("Clear search")}
                    >
                      <X className="size-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5 min-w-0">
                  <div className="relative flex-1 min-w-0">
                    <Select
                      aria-label={translateUi("Partner filter")}
                      value={partnerFilter}
                      onChange={(e) => setPartnerFilter(e.target.value)}
                      className={cn(
                        "h-9 w-full rounded-xl border bg-background px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring transition-colors",
                        partnerFilter !== "ALL" ? "border-primary/50 font-medium pe-7" : "border-input"
                      )}
                    >
                      <option value="ALL">{translateUi("All Partners")}</option>
                      {partners.map((p, pIdx) => (
                        <option key={`partner-opt-${p.id || pIdx}-${pIdx}`} value={p.id}>
                          {p.displayName || p.legalName || p.id}
                        </option>
                      ))}
                    </Select>
                    {partnerFilter !== "ALL" && (
                      <button
                        type="button"
                        onClick={() => setPartnerFilter("ALL")}
                        className="absolute end-7 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                        title={translateUi("Reset partner filter")}
                        aria-label={translateUi("Reset partner filter")}
                      >
                        <X className="size-3.5" />
                      </button>
                    )}
                  </div>
                  {(searchQuery || partnerFilter !== "ALL") && (
                    <button
                      type="button"
                      onClick={() => {
                        resetSearch();
                        setPartnerFilter("ALL");
                      }}
                      className="h-9 shrink-0 px-2 rounded-xl border border-border/80 bg-background text-[11px] text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors flex items-center gap-1"
                      title={translateUi("Reset all filters")}
                    >
                      <RotateCcw className="size-3 text-[#8a6d1f] dark:text-[#d4af37]" />
                      <span className="hidden sm:inline"><T source={"Reset"} /></span>
                    </button>
                  )}
                </div>
              </div>


            </CardHeader>

            <CardContent className="p-3">
              {statsReadError && <div role="alert" className="mb-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-xs">
                <p><T source="Dashboard counts could not be refreshed. Booking results can still be used." /></p>
                <p className="mt-1 text-muted-foreground">{translateUi(statsReadError)}</p>
                <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => void refreshStats()}><T source="Retry counts" /></Button>
              </div>}
              {queueReadError && <div role="alert" className="mb-3 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm">
                <p>{translateUi(queueReadError)}</p>
                <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => void refresh()} disabled={loadingQueue}><T source="Try again" /></Button>
              </div>}
              {loadingQueue && filteredQueue.length > 0 && (
                <p role="status" className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
                  <LoaderCircle className="size-3.5 animate-spin" />
                  <T source="Updating results..." />
                </p>
              )}
              {((filterTab === "RESTORATIONS" && loadingRestorations && restorations.length === 0) || (filterTab !== "RESTORATIONS" && loadingQueue && active.length === 0)) ? (
                <div className="space-y-2.5 p-1">
                  <p role="status" className="sr-only"><T source={filterTab === "RESTORATIONS" ? "Loading restoration requests…" : "Loading approval requests…"} /></p>
                  {[0, 1, 2, 3].map((i) => (
                    <div key={`queue-skeleton-${i}`} className="rounded-xl border border-border/60 p-3.5 space-y-2">
                      <div className="flex items-center gap-2">
                        <Skeleton className="h-4 w-28 rounded-md" />
                        <Skeleton className="h-4 w-16 rounded-full" />
                      </div>
                      <Skeleton className="h-4 w-40 rounded-md" />
                      <Skeleton className="h-3.5 w-32 rounded-md" />
                    </div>
                  ))}
                </div>
              ) : !queueReadError && !(showRestorations && (restorationReadFailed || loadingRestorations || restorationPage.nextCursor)) &&
                (filterTab === "RESTORATIONS" ? restorations.length === 0 : (filteredQueue.length === 0 && (!showRestorations || restorations.length === 0))) ? (
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border/80 p-8 text-center text-sm text-muted-foreground">
                  <CheckCircle2 className="size-9 text-emerald-500/80" />
                  <p className="mt-2.5 font-semibold text-foreground text-sm">
                    {filterTab === "RESTORATIONS"
                      ? <T source={"No restoration requests awaiting review"} />
                      : <T source={"No bookings in queue"} />}
                  </p>
                  <p className="text-xs text-muted-foreground max-w-xs mt-1">
                    {filterTab === "RESTORATIONS"
                      ? (searchQuery || partnerFilter !== "ALL"
                        ? <T source={"No restoration requests match your active search."} />
                        : <T source={"All partner restoration requests have been reviewed!"} />)
                      : (searchQuery || filterTab !== "ALL" || partnerFilter !== "ALL"
                        ? <T source={"No items match your active search or filter criteria."} />
                        : <T source={"All submitted reservations have been reviewed and decided!"} />)}
                  </p>
                  {(searchQuery || filterTab !== "ALL" || partnerFilter !== "ALL") && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        resetSearch();
                        setFilterTab("ALL");
                        setPartnerFilter("ALL");
                      }}
                      className="mt-3.5 text-xs"
                    >
                      <T source={"Clear all filters"} />
                    </Button>
                  )}
                </div>
              ) : (
                <div
                  ref={bookingList}
                  aria-busy={filterTab === "RESTORATIONS" ? loadingRestorations : loadingQueue}
                  inert={filterTab !== "RESTORATIONS" && Boolean(queueReadError)}
                  tabIndex={0}
                  aria-label={filterTab === "RESTORATIONS" ? translateUi("Restoration requests") : translateUi("Approval bookings")}
                  className="space-y-2 max-h-[calc(100vh-27rem)] min-h-[380px] overflow-y-auto pe-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {showRestorations &&
                    restorations.map((item) => renderRestorationRow(item))}
                  {showRestorations && (restorationPage.nextCursor || restorationReadFailed) && (
                    <Button type="button" variant="outline" size="sm" className="w-full"
                      disabled={loadingRestorations} onClick={() => void loadRestorations(restorationPage.nextCursor)}>
                      {restorationReadFailed ? <T source="Retry loading restoration requests" /> : <T source="Load more restoration requests" />}
                    </Button>
                  )}
                  {filterTab !== "RESTORATIONS" &&
                    filteredQueue.map((item, index) => <MemoizedListItem key={item.id} item={item} index={index} render={renderDesktopRow} />)}
                  {loadingMore && (
                    <div
                      role="status"
                      aria-live="polite"
                      className="flex items-center justify-center gap-2 rounded-xl border border-dashed p-3 text-xs text-muted-foreground"
                    >
                      <LoaderCircle className="size-4 animate-spin text-primary" aria-hidden="true" />
                      <T source="Loading more bookings…" />
                    </div>
                  )}
                  {moreError && (
                    <div
                      role="alert"
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive"
                    >
                      <span>{translateUi(moreError)}</span>
                      <Button type="button" variant="outline" size="sm" onClick={() => void loadMore()} className="h-7 text-xs">
                        <T source="Retry" />
                      </Button>
                    </div>
                  )}
                  <div ref={moreSentinel} className="h-1 w-full" aria-hidden="true" />
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Decision Command Center Workstation */}
        <div
          ref={workstationRef}
          className={cn(
            "space-y-4 scroll-mt-28 lg:scroll-mt-32 min-w-0 max-w-full",
            mobileTab !== "workstation" && "hidden md:block",
          )}
        >
          {!selectedId ? (
            <Card className="flex flex-col items-center justify-center border-dashed border-border/80 p-8 sm:p-12 text-center shadow-2xs bg-muted/10">
              <div className="grid size-16 place-items-center rounded-2xl bg-primary/10 text-primary border border-primary/20">
                <ClipboardCheck className="size-8" />
              </div>
              <h3 className="mt-4 text-lg font-bold text-foreground">
                <T source={"Commercial Approval Workstation"} />
              </h3>
              <p className="mt-1.5 max-w-md text-xs leading-relaxed text-muted-foreground">
                <T source={"Select an incoming reservation from the backlog to audit quote line items, verify passenger identity documents, and confirm commercial lock."} />
              </p>

              {/* 3-Step Guided Audit Flow Cards */}
              <div className="mt-8 grid grid-cols-1 sm:grid-cols-3 gap-3.5 text-left w-full max-w-xl">
                <div className="rounded-xl border border-border/80 bg-card p-3.5 space-y-1.5 shadow-2xs">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-bold text-primary uppercase tracking-wider">
                      <T source={"Step 1"} />
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-foreground">
                    <T source={"Inspect Logistics & Guests"} />
                  </p>
                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    <T source={"Verify lead guest contacts, hotel pickup, and tour documents."} />
                  </p>
                </div>

                <div className="rounded-xl border border-border/80 bg-card p-3.5 space-y-1.5 shadow-2xs">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-bold text-primary uppercase tracking-wider">
                      <T source={"Step 2"} />
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-foreground">
                    <T source={"Audit B2B Quote"} />
                  </p>
                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    <T source={"Apply optional discounts, surcharges, or full overrides."} />
                  </p>
                </div>

                <div className="rounded-xl border border-border/80 bg-card p-3.5 space-y-1.5 shadow-2xs">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-bold text-primary uppercase tracking-wider">
                      <T source={"Step 3"} />
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-foreground">
                    <T source={"Lock & Advance"} />
                  </p>
                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    <T source={"Locks terms and advances booking to Reservations Desk."} />
                  </p>
                </div>
              </div>

              <div className="mt-6 flex items-center gap-2 rounded-lg bg-muted/40 px-3 py-2 text-xs text-muted-foreground border border-border/60">
                <Info className="size-3.5 text-primary" />
                <span><T source={"Stage 1 Workflow: Confirmed bookings leave this queue and become active on the Reservations Desk."} /></span>
              </div>
            </Card>
          ) : loadingDetail ? (
            <Card className="border-border/80 shadow-sm overflow-hidden p-6 space-y-4">
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <Skeleton className="h-6 w-36 rounded-lg" />
                  <Skeleton className="h-5 w-24 rounded-full" />
                </div>
                <Skeleton className="h-5 w-64 rounded-md" />
                <div className="flex gap-2 pt-2">
                  <Skeleton className="h-9 w-28 rounded-lg" />
                  <Skeleton className="h-9 w-28 rounded-lg" />
                  <Skeleton className="h-9 w-36 rounded-lg" />
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4">
                <Skeleton className="h-16 rounded-xl" />
                <Skeleton className="h-16 rounded-xl" />
                <Skeleton className="h-16 rounded-xl" />
                <Skeleton className="h-16 rounded-xl" />
              </div>
              <Skeleton className="h-36 w-full rounded-xl" />
            </Card>
          ) : !detail || detail.id !== selectedId ? (
            <Card className="flex flex-col items-center justify-center p-12 text-center shadow-sm">
              <AlertCircle className="size-8 text-destructive" />
              <p className="mt-2 text-sm font-semibold text-destructive">
                <T source={"Failed to load booking details."} />
              </p>
              <Button type="button" variant="outline" size="sm" onClick={() => selectBooking("")} className="mt-3">
                <T source={"Return to queue"} />
              </Button>
            </Card>
          ) : (
            <div className="space-y-4">
              {partnerUpdatedConcurrently && (
                <div
                  role="alert"
                  aria-live="polite"
                  className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-950 dark:text-amber-200 shadow-sm backdrop-blur-xs animate-in fade-in-50 slide-in-from-top-1.5 duration-200"
                >
                  <div className="flex items-start sm:items-center gap-3 min-w-0">
                    <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                      <AlertTriangle className="size-4.5 animate-pulse" />
                    </div>
                    <div className="space-y-0.5 min-w-0">
                      <p className="font-bold text-sm tracking-tight text-amber-950 dark:text-amber-100">
                        <T source="Partner updated this booking request" />
                      </p>
                      <p className="text-[12px] font-medium text-amber-900/90 dark:text-amber-300/90 leading-relaxed">
                        <T source="The partner modified this reservation while you were reviewing. Please refresh the page to inspect the latest changes." />
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleRefreshPartnerUpdate}
                    className="shrink-0 h-9 px-4 text-xs font-bold gap-2 bg-amber-600 hover:bg-amber-700 text-white shadow-xs rounded-xl cursor-pointer"
                  >
                    <RefreshCw className="size-3.5" />
                    <span><T source="Refresh request" /></span>
                  </Button>
                </div>
              )}
              {/* Hero Workstation Card */}
              <Card className="border-border/80 shadow-2xs overflow-hidden">
                <div className="border-b border-border/70 bg-muted/30 p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      {/* Top Badges Row */}
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xl font-bold tracking-tight text-foreground">
                          {detail.officialReference}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopy(detail.officialReference)}
                          className="inline-flex size-7 items-center justify-center rounded-md border border-border/60 bg-background text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                          title={translateUi("Copy Official Reference")}
                        >
                          {copiedRef === detail.officialReference ? (
                            <Check className="size-3.5 text-[#e6c55a]" />
                          ) : (
                            <Copy className="size-3.5" />
                          )}
                        </button>
                        {/* Primary Queue Lifecycle Status */}
                        {detail.hasPendingCancellation ? (
                          <Badge className="border border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300 gap-1.5 px-2.5 py-0.5 text-xs font-semibold rounded-full flex items-center shrink-0">
                            <XCircle className="size-3 text-rose-600 dark:text-rose-400" />
                            <T source={"Cancellation Request"} />
                          </Badge>
                        ) : detail.hasPendingAmendment ? (
                          <Badge className="border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 gap-1.5 px-2.5 py-0.5 text-xs font-semibold rounded-full flex items-center shrink-0">
                            <PencilLine className="size-3 text-amber-600 dark:text-amber-400" />
                            <T source={"Amendment Pending"} />
                          </Badge>
                        ) : currentRestoration ? (
                          <Badge className="border border-purple-500/30 bg-purple-500/10 text-purple-700 dark:text-purple-300 px-2.5 py-0.5 text-xs font-semibold rounded-full gap-1.5 flex items-center shrink-0">
                            <History className="size-3 text-purple-600 dark:text-purple-400" />
                            <T source="Restoration Request" />
                          </Badge>
                        ) : (
                          <Badge
                            className={cn(
                              "gap-1.5 px-2.5 py-0.5 text-xs font-semibold rounded-full flex items-center shrink-0",
                              detail.approvalStatus === "RESUBMITTED"
                                ? "border border-purple-500/30 bg-purple-500/10 text-purple-700 dark:text-purple-300"
                                : detail.approvalStatus === "UNDER_REVIEW"
                                ? "border border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300"
                                : detail.approvalStatus === "CONFIRMED"
                                ? "border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                                : "border border-sky-500/25 bg-sky-500/10 text-sky-700 dark:text-sky-300"
                            )}
                          >
                            {detail.approvalStatus === "RESUBMITTED" ? (
                              <RotateCcw className="size-3 text-purple-600 dark:text-purple-400" />
                            ) : detail.approvalStatus === "UNDER_REVIEW" ? (
                              <Clock className="size-3 text-sky-600 dark:text-sky-400" />
                            ) : detail.approvalStatus === "CONFIRMED" ? (
                              <Check className="size-3 text-emerald-600" />
                            ) : (
                              <Sparkles className="size-3 text-sky-600 dark:text-sky-400" />
                            )}
                            <span>{localizedCode(detail.approvalStatus, translateUi)}</span>
                          </Badge>
                        )}

                        {/* Capacity hold alert (only if hold missing) */}
                        {!currentRestoration && detail.capacityReservation?.status !== "HELD" && detail.capacityReservation?.status !== "CONFIRMED" && (
                          <Badge className="border border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300 gap-1 px-2.5 py-0.5 font-semibold text-xs rounded-full flex items-center shrink-0">
                            <AlertCircle className="size-3 text-rose-600 dark:text-rose-400" />
                            <span><T source={"Hold Expired"} /></span>
                          </Badge>
                        )}

                        {/* Departure Timing */}
                        {dateOnly(detail.serviceDate) === today ? (
                          <Badge className="border border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300 gap-1.5 px-2.5 py-0.5 text-[11px] font-semibold flex items-center rounded-full shrink-0">
                            <span className="size-1.5 rounded-full bg-rose-500 animate-pulse" />
                            <T source={"Departs Today"} />
                          </Badge>
                        ) : dateOnly(detail.serviceDate) === tomorrow ? (
                          <Badge variant="outline" className="border-amber-500/40 text-amber-700 dark:text-amber-300 gap-1.5 px-2.5 py-0.5 text-[11px] font-semibold bg-amber-500/10 flex items-center rounded-full shrink-0">
                            <span className="size-1.5 rounded-full bg-amber-500" />
                            <T source={"Departs Tomorrow"} />
                          </Badge>
                        ) : null}
                      </div>

                      {/* Product Title with Link */}
                      <h2 className="mt-2 text-xl font-bold tracking-tight text-foreground">
                        <Link
                          href={`/products?productId=${encodeURIComponent(detail.productId)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hover:underline inline-flex items-center gap-1.5 group"
                        >
                          <span>{productName(detail.productId)}</span>
                          <ExternalLink className="size-3.5 text-muted-foreground group-hover:text-primary transition-colors" />
                        </Link>
                      </h2>

                      {/* Partner & Timestamp */}
                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <Link
                          href={`/partners/${detail.partnerCompanyId}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hover:underline flex items-center gap-1 font-medium text-foreground"
                        >
                          <Building2 className="size-3.5 text-muted-foreground" />
                          <span>{partnerName(detail.partnerCompanyId)}</span>
                          <ExternalLink className="size-2.5 text-muted-foreground" />
                        </Link>
                        {detail.partnerReference && (
                          <span>
                            <T source={"Partner Ref:"} /> <strong className="font-mono text-foreground">{detail.partnerReference}</strong>
                          </span>
                        )}
                        <span>
                          <T source={"Submitted:"} />{" "}
                          {detail.submittedAt ? uiDateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(detail.submittedAt)) : <T source={"Recently"} />}
                        </span>
                        {detail.customerSellingAmount && (
                          <span className="font-medium text-foreground">
                            <T source={"Retail Total:"} />{" "}
                            <strong>{formatCurrency(detail.customerSellingAmount, detail.customerCurrencyCode ?? "USD")}</strong>
                            {(() => {
                              const usd = formatUsdConversion(detail.customerSellingAmount, detail.customerCurrencyCode, quote, detail.commercialSnapshot, currencies);
                              return usd ? (
                                <span className="ms-1 text-xs text-[#8a6d1f] dark:text-[#d4af37] font-semibold">
                                  {usd === "FX unavailable" ? <T source="(FX unavailable)" /> : <T source={"(≈ {value0})"} values={{ value0: (usd) }} />}
                                </span>
                              ) : null;
                            })()}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Quick Top Decision Action Bar */}
                    <div className="w-full sm:w-auto flex flex-wrap sm:flex-nowrap items-center gap-2 pt-1 sm:pt-0 shrink-0">
                      {canInitialDecision && !detail.hasPendingCancellation && !detail.hasPendingAmendment && (
                        <>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={busy}
                            onClick={() => {
                              setReason("");
                              setAffectedSections([]);
                              setRequestChangesOpen(true);
                            }}
                            className="h-9 px-3.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs font-semibold text-amber-700 hover:bg-amber-500/20 dark:border-amber-500/40 dark:text-amber-300 transition-colors gap-1.5 cursor-pointer shadow-2xs"
                          >
                            <RotateCcw className="size-3.5" />
                            <span><T source={"Request Changes"} /></span>
                          </Button>

                          <Button
                            permission="bookings.approve"
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={busy}
                            onClick={() => {
                              setReason("");
                              setRejectOpen(true);
                            }}
                            className="h-9 px-3.5 rounded-xl border border-rose-500/30 bg-rose-500/10 text-xs font-semibold text-rose-700 hover:bg-rose-500/20 dark:border-rose-500/40 dark:text-rose-300 transition-colors gap-1.5 cursor-pointer shadow-2xs"
                          >
                            <XCircle className="size-3.5" />
                            <span><T source={"Reject"} /></span>
                          </Button>

                          <Button
                            permission="bookings.approve"
                            type="button"
                            size="sm"
                            disabled={busy || !canConfirmInitial || partnerUpdatedConcurrently}
                            title={partnerUpdatedConcurrently ? translateUi("Refresh required: Partner updated this booking") : undefined}
                            onClick={() => setConfirmOpen(true)}
                            className="h-9 px-4 rounded-xl border border-emerald-600 bg-emerald-600 hover:bg-emerald-700 text-white dark:bg-emerald-600 dark:hover:bg-emerald-500 text-xs font-bold shadow-xs gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />}
                            <span><T source={"Confirm & lock booking"} /></span>
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                  {canInitialDecision && !canConfirmInitial && !busy && (
                    <div className="flex items-center justify-end text-[11px] text-muted-foreground gap-1.5 font-medium pt-2">
                      {resources.quote.status === "loading" ? (
                        <span className="inline-flex items-center gap-1.5"><LoaderCircle className="size-3 animate-spin text-primary" /><T source="Calculating quote…" /></span>
                      ) : detail?.capacityReservation?.status !== "HELD" ? (
                        <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs font-semibold text-amber-800 dark:text-amber-300 shadow-2xs">
                          <AlertTriangle className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                          <T source="Confirmation Blocked: Tour spots are not held" />
                        </span>
                      ) : null}
                    </div>
                  )}
                </div>

                {/* Contextual Advisory Banners */}
                <div className="p-4 sm:p-5 space-y-3 pt-4">
                  {approvalResources.some((resource) => resources[resource].status === "loading") && (
                    <p role="status" className="text-xs text-muted-foreground"><T source={"Loading booking sections..."} /></p>
                  )}
                  {approvalResources.map((resource) => resources[resource].status === "error" && (
                    <div key={resource} role="alert" data-testid={`approval-${resource}-error`} className="flex flex-wrap items-center gap-3 rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm">
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold">{resourceLabels[resource].error}</p>
                        <p className="text-xs text-muted-foreground">{translateUi(resources[resource].message ?? "Unable to complete the request.")}</p>
                        {resources[resource].requestId && <p className="text-xs"><T source={"Support reference: {id}"} values={{ id: resources[resource].requestId! }} /></p>}
                      </div>
                      <Button size="sm" variant="outline" onClick={() => void loadResource(detail.id, resource, detail.productId)}>{resourceLabels[resource].retry}</Button>
                    </div>
                  ))}
                  {dateOnly(detail.serviceDate) <= tomorrow && (() => {
                    const isPast = dateOnly(detail.serviceDate) < today;
                    const isToday = dateOnly(detail.serviceDate) === today;
                    const isTomorrow = dateOnly(detail.serviceDate) === tomorrow;

                    return (
                      <div
                        className={cn(
                          "group relative flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2 sm:py-2.5 text-xs transition-all shadow-2xs",
                          isToday
                            ? "border-rose-500/25 bg-rose-500/[0.03] dark:bg-rose-500/[0.06] text-foreground dark:border-rose-500/35"
                            : isTomorrow
                            ? "border-amber-500/25 bg-amber-500/[0.03] dark:bg-amber-500/[0.06] text-foreground dark:border-amber-500/35"
                            : "border-border/70 bg-muted/20 text-muted-foreground"
                        )}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={cn(
                              "flex size-6 items-center justify-center rounded-lg shrink-0",
                              isToday
                                ? "bg-rose-500/12 text-rose-600 dark:text-rose-400"
                                : isTomorrow
                                ? "bg-amber-500/12 text-amber-700 dark:text-amber-400"
                                : "bg-muted text-muted-foreground"
                            )}
                          >
                            {isPast ? <History className="size-3.5" /> : <Clock className="size-3.5" />}
                          </span>
                          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs leading-normal">
                            <span
                              className={cn(
                                "font-semibold tracking-tight",
                                isToday
                                  ? "text-rose-700 dark:text-rose-300"
                                  : isTomorrow
                                  ? "text-amber-800 dark:text-amber-300"
                                  : "text-foreground font-medium"
                              )}
                            >
                              {isPast ? (
                                <T source="Historical Tour Schedule:" />
                              ) : isToday ? (
                                <T source="Urgent Departure (Today):" />
                              ) : (
                                <T source="Upcoming Departure (Tomorrow):" />
                              )}
                            </span>
                            <span>
                              {isPast ? (
                                <>
                                  <T source="Service was on" />{" "}
                                  <strong className="font-semibold text-foreground">{displayDate(dateOnly(detail.serviceDate))}</strong>
                                  <T source=" · Decision applies to historical settlement." />
                                </>
                              ) : (
                                <>
                                  <T source="Service is scheduled for" />{" "}
                                  <strong className="font-semibold text-foreground">{displayDate(dateOnly(detail.serviceDate))}</strong>
                                  {detail.departureLocalTime ? <T source={"@ {value0}"} values={{ value0: (detail.departureLocalTime) }} /> : ""}
                                  <T source=". Expedite decision to safeguard pickup dispatch." />
                                </>
                              )}
                            </span>
                          </div>
                        </div>

                        {isToday && (
                          <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-rose-500/10 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300 border border-rose-500/20 shrink-0">
                            <StatusBeacon status="rose" size="sm" ping />
                            <T source="Action required" />
                          </span>
                        )}
                        {isTomorrow && (
                          <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300 border border-amber-500/20 shrink-0">
                            <Clock className="size-2.5" />
                            <T source="Tomorrow" />
                          </span>
                        )}
                      </div>
                    );
                  })()}

                  {duplicateAcknowledged && (
                    <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/25 bg-amber-500/[0.03] dark:bg-amber-500/[0.06] px-3.5 py-2 sm:py-2.5 text-xs text-foreground shadow-2xs">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="flex size-6 items-center justify-center rounded-lg bg-amber-500/12 text-[#8a6d1f] dark:text-[#d4af37] shrink-0">
                          <AlertCircle className="size-3.5" />
                        </span>
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs leading-normal">
                          <strong className="font-semibold text-[#8a6d1f] dark:text-[#e6c55a]">
                            <T source={"Duplicate Signal Notice:"} />
                          </strong>{" "}
                          <span className="text-muted-foreground">
                            <T source={"The partner acknowledged a potential duplicate warning when submitting this reservation."} />
                          </span>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Previous Admin Change Request Banner */}
                  {previousRequest && (
                    <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/25 bg-amber-500/[0.03] dark:bg-amber-500/[0.06] p-3.5 text-xs text-foreground shadow-2xs">
                      <History className="size-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
                      <div className="space-y-1.5 w-full">
                        <div className="flex items-center justify-between gap-2">
                          <strong className="font-semibold text-foreground text-xs"><T source="Previous Admin Change Request:" /></strong>
                          {previousRequest.createdAt && (
                            <span className="text-[11px] text-muted-foreground font-mono">
                              {uiDateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(previousRequest.createdAt))}
                            </span>
                          )}
                        </div>
                        <p className="rounded-xl border border-border/70 bg-card/90 p-2.5 font-mono text-[11px] text-foreground leading-relaxed">
                          {previousRequest.reason}
                        </p>
                        {previousRequest.affectedSections.length > 0 && <div className="flex flex-wrap gap-1 pt-0.5">
                          <span className="text-[10px] text-muted-foreground"><T source="Targeted sections:" /></span>
                          {previousRequest.affectedSections.map((sec, secIdx) => (
                            <Badge key={`prev-affected-sec-${sec}-${secIdx}`} variant="outline" className="px-1.5 py-0 text-[10px] bg-muted/30">
                              {localizedCode(sec, translateUi)}
                            </Badge>
                          ))}
                        </div>}
                      </div>
                    </div>
                  )}

                  {/* Dedicated Partner Submitted Revisions Card */}
                  {detail.latestPartnerUpdate && (
                    <div className="rounded-2xl border border-[#d4af37]/40 bg-[#d4af37]/[0.04] p-4 sm:p-5 text-xs space-y-3.5 shadow-2xs">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#d4af37]/20 pb-2.5">
                        <div className="flex items-center gap-2">
                          <div className="grid size-7 place-items-center rounded-lg bg-[#d4af37]/20 text-[#8a6d1f] dark:text-[#d4af37]">
                            <PencilLine className="size-4" />
                          </div>
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <h4 className="font-bold text-sm text-foreground">
                                <T source="Partner Submitted Revisions" />
                              </h4>
                              <Badge className="rounded-full px-2 py-0 text-[10px] font-bold border-[#d4af37]/40 bg-[#d4af37]/15 text-[#856313] dark:text-[#e6c55a]">
                                <T source="Pending Audit" />
                              </Badge>
                              {partnerChanges.some((c) => c.key === "extraServices") && (
                                <Badge className="rounded-full px-2 py-0 text-[10px] font-bold border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 gap-1">
                                  <Sparkles className="size-3" />
                                  <T source="Extra service added" />
                                </Badge>
                              )}
                            </div>
                            <p className="text-[11px] text-muted-foreground">
                              {detail.latestPartnerUpdate.actorName
                                ? translateUi("Updated by {name} · {date}", {
                                    name: detail.latestPartnerUpdate.actorName,
                                    date: uiDateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(detail.latestPartnerUpdate.createdAt)),
                                  })
                                : uiDateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(detail.latestPartnerUpdate.createdAt))}
                            </p>
                          </div>
                        </div>
                      </div>

                      {detail.latestPartnerUpdate.reason && (
                        <div className="rounded-xl border border-[#d4af37]/30 bg-card p-3 space-y-1">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-[#8a6d1f] dark:text-[#d4af37]">
                            <T source="Partner Note / Explanation" />:
                          </span>
                          <p className="font-medium text-foreground text-xs leading-relaxed whitespace-pre-wrap">
                            {detail.latestPartnerUpdate.reason}
                          </p>
                        </div>
                      )}

                      {partnerChanges.length > 0 && (
                        <div className="space-y-2">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                            <T source="Changed Booking Fields ({count})" values={{ count: partnerChanges.length }} />
                          </span>
                          <div className="grid gap-2 sm:grid-cols-2">
                            {partnerChanges.map((change) => {
                              const isExtraService = change.key === "extraServices";
                              return (
                                <div
                                  key={change.key}
                                  className={cn(
                                    "rounded-xl border p-2.5 space-y-1.5 shadow-2xs transition-colors",
                                    isExtraService
                                      ? "sm:col-span-2 border-emerald-500/40 bg-emerald-500/[0.04]"
                                      : "border-border/80 bg-background/80"
                                  )}
                                >
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="font-semibold text-foreground text-xs block truncate">
                                      {translateUi(change.label)}
                                    </span>
                                    {isExtraService && (
                                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded-md">
                                        <Sparkles className="size-2.5" />
                                        <T source="Extra service" />
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                                    <span className="text-muted-foreground line-through bg-muted/60 px-2 py-0.5 rounded max-w-[200px] sm:max-w-[260px] truncate">
                                      {formatPartnerFieldDisplay(change.key, change.before, translateUi)}
                                    </span>
                                    <ArrowRight className="size-3 text-primary shrink-0" />
                                    <span
                                      className={cn(
                                        "font-bold px-2 py-0.5 rounded max-w-[200px] sm:max-w-[260px] truncate border",
                                        isExtraService
                                          ? "text-emerald-700 dark:text-emerald-300 bg-emerald-500/15 border-emerald-500/30"
                                          : "text-primary bg-primary/10 border-primary/20"
                                      )}
                                    >
                                      {formatPartnerFieldDisplay(change.key, change.after, translateUi)}
                                    </span>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {currentRestoration && (
                    <div id="restoration-review-panel">
                      <BookingRestorationReviewPanel
                        bookingId={detail.id}
                        restorationRequestId={currentRestoration.id}
                        onChanged={async () => {
                          await refresh();
                        }}
                      />
                    </div>
                  )}

                  {detail.hasPendingCancellation && (
                    <div className="rounded-2xl border-2 border-rose-500/40 bg-rose-500/[0.03] p-4 sm:p-5 space-y-4 shadow-2xs min-w-0">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rose-500/20 pb-3">
                        <div className="flex items-center gap-2">
                          <span className="flex size-7 items-center justify-center rounded-xl bg-rose-500/15 text-rose-700 dark:text-rose-300">
                            <XCircle className="size-4" />
                          </span>
                          <div>
                            <h4 className="text-sm font-bold text-foreground">
                              <T source="Cancellation Request Awaiting Review" />
                            </h4>
                            <p className="text-xs text-muted-foreground">
                              <T source="Review fee calculation, guest selection, and confirm decision." />
                            </p>
                          </div>
                        </div>
                        <Badge className="border border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300 font-semibold px-2.5 py-0.5 text-xs rounded-full flex items-center gap-1">
                          <AlertCircle className="size-3 text-rose-600 dark:text-rose-400" />
                          <T source="Action Required" />
                        </Badge>
                      </div>

                      <BookingCancellationPanel
                        base="/api/platform/bookings"
                        bookingId={detail.id}
                        mode="platform"
                        onClose={() => {
                          selectBooking("");
                        }}
                        onChanged={async () => {
                          await refresh();
                        }}
                      />
                    </div>
                  )}

                  {pendingAmendment && (
                    <div className="rounded-2xl border-2 border-amber-500/50 bg-amber-500/5 p-4 sm:p-5 text-xs space-y-4 min-w-0">
                      <div className="space-y-1">
                        <h4 className="font-bold text-sm"><T source="Requested amendment awaiting approval" /></h4>
                        <Badge><T source="Review Required" /></Badge>
                        <p className="text-muted-foreground"><T source="Requested by {name} on {date}" values={{ name: pendingAmendment.requestedByName, date: uiDateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(pendingAmendment.requestedAt)) }} /></p>
                      </div>
                      {pendingAmendment.requestReason && (
                        <div className="rounded-xl border border-border/80 bg-background/80 p-3 text-xs space-y-1">
                          <strong className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                            <T source={"Partner Reason / Notes:"} />
                          </strong>
                          <p className="font-medium text-foreground leading-relaxed">{pendingAmendment.requestReason}</p>
                        </div>
                      )}

                      {resources.impact.status === "loading" && <p role="status"><T source="Calculating amendment impact..." /></p>}
                      {resources.impact.status === "success" && amendmentImpact && <AmendmentImpactPanel impact={amendmentImpact} />}
                      {partnerUpdatedConcurrently && (
                        <div
                          role="alert"
                          aria-live="polite"
                          className="rounded-2xl border border-amber-500/40 bg-amber-500/15 p-4 text-xs text-amber-950 dark:text-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs"
                        >
                          <div className="flex items-center gap-3">
                            <div className="grid size-8 shrink-0 place-items-center rounded-xl bg-amber-500/25 text-amber-700 dark:text-amber-300 border border-amber-500/40">
                              <AlertTriangle className="size-4 animate-pulse" />
                            </div>
                            <div>
                              <p className="font-bold text-xs"><T source="Partner updated this booking request" /></p>
                              <p className="text-[11px] text-amber-900/90 dark:text-amber-300/90 leading-relaxed"><T source="The partner modified this reservation while you were reviewing. Please refresh the page to inspect the latest changes." /></p>
                            </div>
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            onClick={handleRefreshPartnerUpdate}
                            className="h-8 px-3.5 text-xs font-bold gap-1.5 bg-amber-600 hover:bg-amber-700 text-white shrink-0 rounded-xl cursor-pointer shadow-xs"
                          >
                            <RefreshCw className="size-3.5" />
                            <span><T source="Refresh request" /></span>
                          </Button>
                        </div>
                      )}
                        <div className="flex items-center gap-2">
                          <Button permission="bookings.approve"
                            size="sm"
                            disabled={amendmentBusy || busy || !canApproveAmendment || partnerUpdatedConcurrently}
                            title={partnerUpdatedConcurrently ? translateUi("Refresh required: Partner updated this booking") : undefined}
                            onClick={() => void handleApproveAmendment(pendingAmendment.id)}
                            className="h-8 px-3.5 text-xs font-semibold gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs disabled:opacity-50"
                          >
                            {amendmentBusy ? <LoaderCircle className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />}
                            <span><T source={"Confirm & Apply Changes"} /></span>
                          </Button>
                          <Button permission="bookings.approve"
                            size="sm"
                            variant="outline"
                            disabled={amendmentBusy || busy || !canRejectAmendment}
                            onClick={() => {
                              setSelectedAmendment(pendingAmendment);
                              setAmendmentRejectOpen(true);
                            }}
                            className="h-8 px-3 text-xs font-semibold gap-1 text-destructive border-destructive/30 hover:bg-destructive/10"
                          >
                            <XCircle className="size-3.5" />
                            <span><T source={"Reject"} /></span>
                          </Button>
                        </div>
                    </div>
                  )}

                  {/* Sub-tab Navigation */}
                  <div className="overflow-x-auto scrollbar-none p-1 rounded-xl bg-muted/40 border border-border/60 min-w-0 max-w-full">
                    <AnimatedTabs
                      activeId={activeTab}
                      className="flex items-center gap-1 min-w-max"
                      gliderClassName="shadow-xs rounded-lg"
                    >
                      <button
                        type="button"
                        data-tab-id="overview"
                        onClick={() => setActiveTab("overview")}
                        className={cn(
                          "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer",
                          activeTab === "overview"
                            ? "text-white dark:text-[#0b1329] font-bold"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        <Users className="size-3.5" />
                        <span><T source={"Service & Guests"} /></span>
                      </button>
                      <button
                        type="button"
                        data-tab-id="quote"
                        onClick={() => setActiveTab("quote")}
                        className={cn(
                          "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer",
                          activeTab === "quote"
                            ? "text-white dark:text-[#0b1329] font-bold"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        <DollarSign className="size-3.5" />
                        <span><T source={"B2B Commercial Quote"} /></span>
                      </button>
                      <button
                        type="button"
                        data-tab-id="history"
                        onClick={() => setActiveTab("history")}
                        className={cn(
                          "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer",
                          activeTab === "history"
                            ? "text-white dark:text-[#0b1329] font-bold"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        <History className="size-3.5" />
                        <span><T source={"Audit History"} /></span>
                      </button>
                    </AnimatedTabs>
                  </div>

                  {/* Tab 1: Service & Guests Overview */}
                  {activeTab === "overview" && (
                    <div className="space-y-4 pt-2">
                      <div className="grid gap-3 sm:grid-cols-2">
                        {/* Merged Card 1: Service & Pickup Logistics */}
                        <div className="rounded-xl border border-border/80 p-3.5 space-y-2.5 bg-card">
                          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                            <Calendar className="size-3.5 text-[#8a6d1f] dark:text-[#d4af37]" />
                            <span><T source={"Service & Logistics"} /></span>
                          </p>
                          <div className="space-y-2 text-xs">
                            <div className="flex justify-between items-center">
                              <span className="text-muted-foreground"><T source={"Service Date:"} /></span>
                              <span className="font-semibold text-foreground">{displayDate(dateOnly(detail.serviceDate))}</span>
                            </div>
                            <div className="flex justify-between items-center">
                              <span className="text-muted-foreground"><T source={"Tour Time Slot:"} /></span>
                              <span className="font-semibold text-foreground font-mono">
                                {detail.departureLocalTime ?? <T source={"Standard Tour Time Slot"} />}
                              </span>
                            </div>
                            {detail.pickupLocalTime && (
                              <div className="flex justify-between items-center">
                                <span className="text-muted-foreground"><T source={"Pickup Time:"} /></span>
                                <span className="font-semibold text-foreground font-mono">
                                  {detail.pickupLocalTime}
                                </span>
                              </div>
                            )}
                            <div className="flex justify-between items-start gap-2 pt-1.5 border-t border-border/50">
                              <span className="text-muted-foreground shrink-0 flex items-center gap-1 pt-0.5">
                                <Building2 className="size-3 text-muted-foreground/70" />
                                <T source={"Hotel Pickup:"} />
                              </span>
                              <div className="text-end font-semibold text-foreground break-words max-w-[65%]">
                                {detail.pickupHotelName?.trim() ? (
                                  <span>{detail.pickupHotelName}</span>
                                ) : (
                                  <span className="text-muted-foreground italic font-normal">
                                    <T source={"Hotel name not specified yet"} />
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className="flex justify-between items-center pt-1.5 border-t border-border/50">
                              <span className="text-muted-foreground shrink-0 flex items-center gap-1">
                                <DoorClosed className="size-3 text-muted-foreground/70" />
                                <T source={"Room Number:"} />
                              </span>
                              <div>
                                {detail.roomNumber?.trim() ? (
                                  <span className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-muted/40 px-2 py-0.5 font-mono text-xs font-bold tabular-nums text-foreground shadow-2xs">
                                    <bdi dir="ltr">{detail.roomNumber}</bdi>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                                    <AlertTriangle className="size-2.5 shrink-0" aria-hidden="true" />
                                    <T source={"Room not filled yet"} />
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Card 2: Guest Party & Lead Contact */}
                        <div className="rounded-xl border border-border/80 p-3.5 space-y-2.5 bg-card">
                          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                            <Users className="size-3.5 text-[#8a6d1f] dark:text-[#d4af37]" />
                            <span><T source={"Guest Party & Dispatch"} /></span>
                          </p>
                          <div className="space-y-2 text-xs">
                            <div className="flex justify-between items-center">
                              <span className="text-muted-foreground"><T source={"Lead Guest:"} /></span>
                              <span className="font-semibold text-foreground">
                                {detail.leadGuestName ?? <T source={"Pending passenger name"} />}
                              </span>
                            </div>
                            <div className="flex justify-between items-center gap-2">
                              <span className="text-muted-foreground shrink-0"><T source={"WhatsApp:"} /></span>
                              {detail.leadGuestPhone ? (
                                <a
                                  href={`https://wa.me/${detail.leadGuestPhone.replace(/[^\d+]/g, "").replace(/^\+/, "")}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border border-emerald-500/30 px-2.5 py-1 font-mono text-xs font-semibold transition-colors"
                                  title={translateUi("Open WhatsApp chat")}
                                >
                                  <MessageSquare className="size-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                  <bdi dir="ltr">{detail.leadGuestPhone}</bdi>
                                </a>
                              ) : (
                                <span className="text-muted-foreground italic"><T source={"None provided"} /></span>
                              )}
                            </div>
                            <div className="flex justify-between items-center">
                              <span className="text-muted-foreground"><T source={"Breakdown:"} /></span>
                              <span className="font-medium text-foreground">
                                {detail.adultCount} <T source={"Adults ·"} /> {detail.childCount} <T source={"Children ·"} /> {detail.infantCount} <T source={"Infants"} />
                              </span>
                            </div>
                            <div className="flex justify-between items-center pt-1.5 border-t border-border/50">
                              <span className="text-muted-foreground"><T source={"Capacity Hold:"} /></span>
                              <div className="flex items-center gap-1.5">
                                <span className="font-semibold text-foreground font-mono">
                                  {detail.capacityReservation?.units ?? (detail.adultCount + detail.childCount)} <T source={"passenger units"} />
                                </span>
                                <Badge
                                  variant={detail.capacityReservation?.status === "HELD" ? "default" : "secondary"}
                                  className={cn(
                                    "text-[10px] px-1.5 py-0 font-semibold",
                                    detail.capacityReservation?.status === "HELD"
                                      ? "bg-[#d4af37] text-[#0b1329]"
                                      : "bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/20"
                                  )}
                                >
                                  {detail.capacityReservation?.status === "HELD" ? (
                                    <T source={"HELD"} />
                                  ) : (
                                    <T source={"NOT HELD"} />
                                  )}
                                </Badge>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>

                      {detail.approvalStatus === "CONFIRMED" && <div className="space-y-4">
                        <BookingRequirementsPanel key={`requirements:${detail.id}`} base="/api/platform/bookings" bookingId={detail.id} onChanged={() => void loadDetailForId(detail.id)} />
                        <BookingDocumentsWorkspace key={`documents:${detail.id}`} base="/api/platform/bookings" bookingId={detail.id}
                          onChanged={() => void loadDetailForId(detail.id)} />
                      </div>}
                      {resources.documents.status === "success" && bookingDocuments.length === 0 && (
                        <div className="rounded-xl border border-dashed border-border/80 bg-muted/15 px-3.5 py-2.5 text-xs text-muted-foreground flex items-center gap-2" data-testid="approval-documents-empty">
                          <Info className="size-3.5 text-muted-foreground shrink-0" />
                          <span><T source={"No documents uploaded"} /></span>
                        </div>
                      )}
                      {/* A failed requirements/documents request is not an empty success. */}
                      {detail.approvalStatus !== "CONFIRMED" && resources.requirements.status === "success" && resources.documents.status === "success" && documentRequirements.length > 0 && (
                        <div className="rounded-xl border border-border/80 p-3.5 bg-card space-y-3 min-w-0 max-w-full">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                              <FileCheck className="size-3.5 shrink-0 text-[#8a6d1f] dark:text-[#d4af37]" />
                              <span className="whitespace-nowrap"><T source={"Required Tour Documents"} /></span>
                              <Badge variant="outline" className="text-[10px] ms-1 shrink-0 whitespace-nowrap">
                                {bookingDocuments.length} / {documentRequirements.length} <T source={"uploaded"} />
                              </Badge>
                            </div>
                            <div className="shrink-0">
                              {bookingDocuments.length >= documentRequirements.length ? (
                                <Badge variant="outline" className="text-[10px] border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 gap-1 font-semibold">
                                  <Check className="size-3 text-emerald-600" />
                                  <T source={"Documents Complete"} />
                                </Badge>
                              ) : (
                                <Badge variant="outline" className="text-[10px] border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400 gap-1 font-semibold">
                                  <Clock className="size-3 text-amber-500" />
                                  <T source={"Documents Pending"} />
                                </Badge>
                              )}
                            </div>
                          </div>

                          <div className="space-y-2.5">
                            {documentRequirements.map((req) => {
                              const matchingDocs = bookingDocuments.filter(
                                (doc) => doc.requirementId === req.code || doc.requirementId === req.id || doc.requirement?.code === req.code
                              );
                              const isUploaded = matchingDocs.length > 0;
                              return (
                                <div
                                  key={req.code}
                                  className="rounded-xl border border-border/60 bg-muted/30 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs min-w-0 max-w-full"
                                >
                                  <div className="space-y-1 min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="font-semibold text-foreground break-words">
                                        {translateUi(req.title)}
                                      </span>
                                      <Badge variant="outline" className="text-[10px] py-0 shrink-0">
                                        {req.scope === "PASSENGER" ? <T source={"Per Guest"} /> : <T source={"Per Booking"} />}
                                      </Badge>
                                      {req.isRequired && (
                                        <Badge variant="destructive" className="text-[9px] py-0 h-4 shrink-0">
                                          <T source={"Required"} />
                                        </Badge>
                                      )}
                                    </div>
                                    {isUploaded ? (
                                      <div className="grid gap-3 sm:grid-cols-2 pt-1 w-full">
                                        {matchingDocs.map((doc) => {
                                          const isImg = isImageDocument(doc);
                                          return canDownloadDocuments ? (
                                            isImg ? (
                                              <div
                                                key={doc.id}
                                                className="rounded-2xl border border-border/80 bg-background/80 p-3 space-y-2.5 shadow-2xs text-xs"
                                              >
                                                <div className="flex items-center justify-between gap-2">
                                                  <div className="flex items-center gap-2 min-w-0">
                                                    <div className="size-7 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 grid place-items-center shrink-0 border border-emerald-500/20">
                                                      <ImageIcon className="size-3.5" />
                                                    </div>
                                                    <div className="min-w-0">
                                                      <p className="font-semibold text-xs text-foreground truncate max-w-[200px]" title={doc.originalFileName}>
                                                        {doc.originalFileName}
                                                      </p>
                                                      <p className="text-[10px] text-muted-foreground">
                                                        {(doc.byteSize / 1048576).toFixed(2)} <T source="MB" />
                                                      </p>
                                                    </div>
                                                  </div>
                                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                                                    <T source="Image Evidence" />
                                                  </span>
                                                </div>

                                                {/* Interactive Image Preview Box (Matches Deposit Proof UI) */}
                                                <div
                                                  role="button"
                                                  tabIndex={0}
                                                  onClick={() => setPreviewDoc(doc)}
                                                  onKeyDown={(e) => {
                                                    if (e.key === "Enter" || e.key === " ") {
                                                      e.preventDefault();
                                                      setPreviewDoc(doc);
                                                    }
                                                  }}
                                                  className="group relative cursor-pointer overflow-hidden rounded-xl border border-border/80 bg-black/5 dark:bg-black/40 flex items-center justify-center min-h-[120px] max-h-[180px] transition hover:border-primary/50 shadow-2xs"
                                                >
                                                  <img
                                                    src={`/api/platform/bookings/drafts/${encodeURIComponent(detail.id)}/documents/${encodeURIComponent(doc.id)}`}
                                                    alt={doc.originalFileName}
                                                    className="max-h-[160px] max-w-full object-contain rounded-lg transition duration-200 group-hover:scale-105"
                                                  />
                                                  <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                                                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-background text-foreground text-xs font-bold shadow-md">
                                                      <Eye className="size-3.5 text-primary" />
                                                      <T source="Click to Preview Image" />
                                                    </span>
                                                  </div>
                                                </div>

                                                {/* Quick Action Buttons */}
                                                <div className="flex items-center justify-between pt-0.5">
                                                  <Button
                                                    type="button"
                                                    variant="outline"
                                                    size="sm"
                                                    onClick={() => setPreviewDoc(doc)}
                                                    className="h-8 text-xs font-semibold gap-1.5 shadow-2xs text-primary hover:bg-primary/10"
                                                  >
                                                    <Eye className="size-3.5" />
                                                    <span><T source="Preview Image" /></span>
                                                  </Button>

                                                  <Button
                                                    type="button"
                                                    variant="outline"
                                                    size="sm"
                                                    className="h-8 text-xs font-semibold gap-1.5 shadow-2xs"
                                                    asChild
                                                  >
                                                    <a
                                                      href={`/api/platform/bookings/drafts/${encodeURIComponent(detail.id)}/documents/${encodeURIComponent(doc.id)}`}
                                                      download={doc.originalFileName}
                                                      title={translateUi("Download document")}
                                                    >
                                                      <Download className="size-3.5 text-muted-foreground" />
                                                      <span><T source="Download Receipt" /></span>
                                                    </a>
                                                  </Button>
                                                </div>
                                              </div>
                                            ) : (
                                              <div
                                                key={doc.id}
                                                className="rounded-2xl border border-border/80 bg-background/80 p-3 space-y-2 shadow-2xs text-xs"
                                              >
                                                <div className="flex items-center justify-between gap-2">
                                                  <div className="flex items-center gap-2 min-w-0">
                                                    <div className="size-7 rounded-lg bg-blue-500/10 text-blue-700 dark:text-blue-400 grid place-items-center shrink-0 border border-blue-500/20">
                                                      <FileText className="size-3.5" />
                                                    </div>
                                                    <div className="min-w-0">
                                                      <p className="font-semibold text-xs text-foreground truncate max-w-[200px]" title={doc.originalFileName}>
                                                        {doc.originalFileName}
                                                      </p>
                                                      <p className="text-[10px] text-muted-foreground">
                                                        {(doc.byteSize / 1048576).toFixed(2)} <T source="MB" />
                                                      </p>
                                                    </div>
                                                  </div>
                                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-700 dark:text-blue-400 border border-blue-500/20 shrink-0">
                                                    <T source="PDF Document" />
                                                  </span>
                                                </div>
                                                <div className="flex justify-end pt-1">
                                                  <Button
                                                    type="button"
                                                    variant="outline"
                                                    size="sm"
                                                    className="h-8 text-xs font-semibold gap-1.5 shadow-2xs"
                                                    asChild
                                                  >
                                                    <a
                                                      href={`/api/platform/bookings/drafts/${encodeURIComponent(detail.id)}/documents/${encodeURIComponent(doc.id)}`}
                                                      download={doc.originalFileName}
                                                      title={translateUi("Download document")}
                                                    >
                                                      <Download className="size-3.5 text-muted-foreground" />
                                                      <span><T source="Download Receipt" /></span>
                                                    </a>
                                                  </Button>
                                                </div>
                                              </div>
                                            )
                                          ) : (
                                            <span key={doc.id}>{doc.originalFileName}</span>
                                          );
                                        })}
                                      </div>
                                    ) : (
                                      <p className="text-muted-foreground text-[11px]">
                                        <T source={"Pending traveler document upload from partner."} />
                                      </p>
                                    )}
                                  </div>

                                  <div className="shrink-0">
                                    {isUploaded ? (
                                      <Badge variant="outline" className="border-[#d4af37]/50 bg-[#d4af37]/10 text-[#6b5414] dark:text-[#e6c55a] gap-1 text-[11px] font-medium">
                                        <Check className="size-3 text-emerald-600" />
                                        <T source={"Uploaded"} />
                                      </Badge>
                                    ) : (
                                      <Badge variant="outline" className="border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400 gap-1 text-[11px] font-medium">
                                        <Clock className="size-3 text-amber-500" />
                                        <T source={"Document not uploaded yet"} />
                                      </Badge>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Notes / Special Instructions */}
                      {(detail.notes || detail.tags?.length || detail.customTags?.length) ? (
                        <div className="rounded-2xl border border-border/80 p-4 shadow-2xs bg-card">
                          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                            <FileText className="size-3.5 text-[#8a6d1f] dark:text-[#d4af37]" />
                            <span><T source={"Booking notes & tags"} /></span>
                          </p>
                          {detail.notes && (
                            <div className="mt-2 text-sm text-foreground leading-relaxed whitespace-pre-wrap">
                              {detail.notes}
                            </div>
                          )}
                          <div className="mt-2 flex flex-wrap gap-1.5">{[...(detail.tags ?? []).map(tag => tag.label), ...(detail.customTags ?? [])].filter((label, index, labels) => label.trim() && labels.findIndex(item => item.trim().toLowerCase() === label.trim().toLowerCase()) === index).map(label => <Badge key={label} variant="outline" className="bg-muted/30 font-medium">{label}</Badge>)}</div>
                        </div>
                      ) : null}
                    </div>
                  )}

                  {/* Tab 2: B2B Commercial Quote & Settlement */}
                  {activeTab === "quote" && (() => {
                    const isFpCollection = detail.customerCollectionMode === "FOURTH_PIRAMIDA";
                    const guestCurrency = detail.customerCurrencyCode ?? "USD";
                    const guestCollectionAmt = parseFloat(detail.expectedFpCollectionAmount || "0");
                    let guestCollectionUsd = guestCollectionAmt;
                    if (guestCurrency !== "USD") {
                      const rateVal = parseFloat(currencies[guestCurrency]?.unitsPerUsd || quote?.fx.unitsPerUsd || "1");
                      if (rateVal > 0) guestCollectionUsd = guestCollectionAmt / rateVal;
                    }
                    const wholesaleUsd = parseFloat(quote?.finalUsdAmount || "0");
                    const partnerMarginUsd = guestCollectionUsd > 0 && wholesaleUsd > 0 ? guestCollectionUsd - wholesaleUsd : null;

                    return (
                    <div className="space-y-4 pt-2">
                      {/* Cash-Flow & Remittance Reconciliation */}
                      {isFpCollection ? (
                        <div className="rounded-2xl border border-primary/25 bg-card p-4 sm:p-5 shadow-2xs space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <Coins className="size-4 text-primary" />
                              <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
                                <T source={"Cash-Flow & Remittance Reconciliation"} />
                              </h4>
                            </div>
                            <Badge variant="outline" className="text-[10px] font-semibold bg-primary/10 text-primary border-primary/30">
                              <T source={"Fourth Piramida On-Site Collection"} />
                            </Badge>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                            {/* Step 1: Guest Pays */}
                            <div className="rounded-xl border border-border/80 bg-muted/20 p-3.5 space-y-1">
                              <p className="text-[11px] font-semibold text-muted-foreground uppercase flex items-center gap-1.5">
                                <span className="flex size-4 items-center justify-center rounded-full bg-primary/20 text-primary text-[10px] font-bold">1</span>
                                <T source={"Guest Cash on Arrival"} />
                              </p>
                              <p className="text-lg font-black text-foreground font-mono">
                                {formatCurrency(detail.expectedFpCollectionAmount, guestCurrency)}
                              </p>
                              <p className="text-[11px] text-muted-foreground">
                                <T source={"Collected by FP guide on tour day"} />
                              </p>
                            </div>

                            {/* Step 2: Less FP Wholesale */}
                            <div className="rounded-xl border border-border/80 bg-muted/20 p-3.5 space-y-1">
                              <p className="text-[11px] font-semibold text-muted-foreground uppercase flex items-center gap-1.5">
                                <span className="flex size-4 items-center justify-center rounded-full bg-primary/20 text-primary text-[10px] font-bold">2</span>
                                <T source={"Less FP Wholesale Cost"} />
                              </p>
                              <p className="text-lg font-black text-foreground font-mono">
                                −{formatCurrency(quote?.finalUsdAmount, "USD")}
                                {quote && quote.settlementCurrencyCode !== "USD" && (
                                  <span className="text-xs text-muted-foreground font-normal ms-1">
                                    ({formatCurrency(quote.settlementAmount, quote.settlementCurrencyCode)})
                                  </span>
                                )}
                              </p>
                              <p className="text-[11px] text-muted-foreground">
                                <T source={"Fourth Piramida net tour revenue"} />
                              </p>
                            </div>

                            {/* Step 3: Partner Margin */}
                            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3.5 space-y-1">
                              <p className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 uppercase flex items-center gap-1.5">
                                <span className="flex size-4 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">3</span>
                                <T source={"Partner Profit Margin"} />
                              </p>
                              <p className="text-lg font-black text-emerald-700 dark:text-emerald-300 font-mono">
                                {partnerMarginUsd !== null
                                  ? <T source={"+{value0}"} values={{ value0: (formatCurrency(partnerMarginUsd.toFixed(2), "USD")) }} />
                                  : "—"}
                              </p>
                              <p className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80">
                                <T source={"Credited to partner wallet upon collection"} />
                              </p>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="rounded-2xl border border-border/80 bg-card p-4 sm:p-5 shadow-2xs space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <Wallet className="size-4 text-primary" />
                              <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
                                <T source={"B2B Account Settlement"} />
                              </h4>
                            </div>
                            <Badge variant="outline" className="text-[10px] font-semibold bg-primary/10 text-primary border-primary/30">
                              <T source={"Direct Partner Collection"} />
                            </Badge>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                            <div className="rounded-xl border border-border/80 bg-muted/20 p-3.5 space-y-1">
                              <p className="text-[11px] font-semibold text-muted-foreground uppercase">
                                <T source={"Customer Retail Price"} />
                              </p>
                              <p className="text-lg font-black text-foreground font-mono">
                                {formatCurrency(detail.customerSellingAmount || detail.declaredPartnerCollectionAmount || "0", guestCurrency)}
                              </p>
                              <p className="text-[11px] text-muted-foreground">
                                <T source={"Collected and retained directly by partner"} />
                              </p>
                            </div>

                            <div className="rounded-xl border border-primary/30 bg-primary/5 p-3.5 space-y-1">
                              <p className="text-[11px] font-semibold text-primary uppercase">
                                <T source={"FP Wholesale Entitlement (B2B Statement)"} />
                              </p>
                              <p className="text-lg font-black text-foreground font-mono">
                                {formatCurrency(quote?.settlementAmount, quote?.settlementCurrencyCode ?? "USD")}
                                {quote && quote.settlementCurrencyCode !== "USD" && (
                                  <span className="text-xs text-muted-foreground font-normal ms-1">
                                    (≈ {formatCurrency(quote.finalUsdAmount, "USD")})
                                  </span>
                                )}
                              </p>
                              <p className="text-[11px] text-muted-foreground">
                                <T source={"Invoiced to partner on monthly B2B statement"} />
                              </p>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Wholesale Cost Breakdown Card */}
                      <div className="rounded-2xl border border-border/80 bg-card shadow-xs overflow-hidden">
                        {/* Receipt Top Header */}
                        <div className="border-b border-border/70 bg-muted/25 px-4 py-3 sm:px-5">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="size-8 rounded-lg bg-primary/10 flex items-center justify-center text-primary shrink-0">
                                <ReceiptText className="size-4" />
                              </div>
                              <div>
                                <h4 className="text-sm font-bold text-foreground tracking-tight">
                                  <T source={"Wholesale Cost Breakdown"} />
                                </h4>
                                <p className="text-[11px] text-muted-foreground">
                                  <T source={"Contract wholesale rates (Base Currency: USD)"} />
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              {detail.approvalStatus === "CONFIRMED" ? (
                                <Badge variant="outline" className="text-[10px] gap-1 py-0.5 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 font-semibold">
                                  <CheckCircle2 className="size-3" />
                                  <T source={"Contract Confirmed & Sealed"} />
                                </Badge>
                              ) : (
                                <Badge variant="outline" className="text-[10px] gap-1 py-0.5 bg-primary/10 text-primary border-primary/20 font-semibold">
                                  <Clock className="size-3" />
                                  <T source={"Pending Approval Quote"} />
                                </Badge>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="p-4 sm:p-5 space-y-4">
                          {quoteError ? (
                            <div className="flex items-center gap-2 text-xs text-destructive">
                              <AlertCircle className="size-4 shrink-0" />
                              <span>{translateUi(String(quoteError ?? ""))}</span>
                            </div>
                          ) : !quote ? (
                            <div className="flex items-center gap-2 text-xs text-muted-foreground py-4">
                              <RefreshCw className="size-4 animate-spin text-primary" />
                              <span><T source={"Calculating commercial entitlement quote..."} /></span>
                            </div>
                          ) : (() => {
                            const getLineKind = (line: Quote["lines"][number]) => {
                              if (line.kind) return line.kind;
                              const c = (line.code || line.label || "").toLowerCase();
                              if (c.includes("adult") || c.includes("child") || c.includes("infant")) return "BASE";
                              return "ADDON";
                            };

                            const getLineQty = (line: Quote["lines"][number]) => {
                              if (typeof line.quantity === "number" && line.quantity > 0) return line.quantity;
                              const c = (line.code || line.label || "").toLowerCase();
                              if (c.includes("adult")) return detail.adultCount || 1;
                              if (c.includes("child")) return detail.childCount || 1;
                              if (c.includes("infant")) return detail.infantCount || 1;
                              return 1;
                            };

                            const getLineUnitPrice = (line: Quote["lines"][number], qty: number) => {
                              if (line.amountUsd && parseFloat(line.amountUsd) > 0) return line.amountUsd;
                              const total = parseFloat(line.totalUsd || "0");
                              if (qty > 0 && !isNaN(total)) return (total / qty).toFixed(2);
                              return line.totalUsd;
                            };

                            const renderLineLabel = (line: Quote["lines"][number]) => {
                              if (line.pricingUnit === "PER_PASSENGER" && line.chargeUnit) return <>{translateUi(line.label)} · {translateUi(line.chargeUnit === "ADULT" ? "Adults" : line.chargeUnit === "CHILD" ? "Children" : "Infants")}</>;
                              const c = (line.code || line.label || "").toLowerCase();
                              if (c === "adult" || c.startsWith("adult ")) return <T source={"Adults"} />;
                              if (c === "child" || c.startsWith("child ")) return <T source={"Children"} />;
                              if (c === "infant" || c.startsWith("infant ")) return <T source={"Infants"} />;
                              return <T source={line.label} />;
                            };

                            const baseLines = quote.lines.filter((l) => getLineKind(l) === "BASE");
                            const addonLines = quote.lines.filter((l) => getLineKind(l) === "ADDON");

                            const baseSubtotal = quote.baseUsdAmount ?? baseLines.reduce((sum, l) => sum + parseFloat(l.totalUsd || "0"), 0).toFixed(2);
                            const addonSubtotal = quote.addonUsdAmount ?? addonLines.reduce((sum, l) => sum + parseFloat(l.totalUsd || "0"), 0).toFixed(2);
                            const discountAmount = quote.discountUsdAmount ?? quote.promotion?.discountUsdAmount ?? "0.00";

                            return (
                              <div className="space-y-4">
                                {/* Base Admissions Table Card */}
                                <div className="rounded-xl border border-border/70 bg-muted/[0.12] overflow-hidden">
                                  <div className="flex items-center justify-between border-b border-border/60 bg-muted/30 px-4 py-2.5 text-xs">
                                    <span className="font-bold text-foreground flex items-center gap-1.5">
                                      <Users className="size-3.5 text-primary" />
                                      <T source={"Tour Admissions"} />
                                    </span>
                                    <span className="font-mono font-bold text-foreground tabular-nums">
                                      {formatCurrency(baseSubtotal, "USD")}
                                    </span>
                                  </div>

                                  <div className="divide-y divide-border/40 text-xs">
                                    {baseLines.map((line, index) => {
                                      const qty = getLineQty(line);
                                      const unitPrice = getLineUnitPrice(line, qty);
                                      const isOverride = line.source === "PARTNER_OVERRIDE";
                                      const isZero = parseFloat(line.totalUsd || "0") === 0;
                                      return (
                                        <div
                                          key={`quote-base-${line.label}-${line.source}-${index}`}
                                          className="flex items-center justify-between gap-4 px-4 py-2.5 hover:bg-muted/20 transition-colors"
                                        >
                                          <div className="flex items-center gap-2 min-w-0">
                                            <span className="font-semibold text-foreground text-xs">
                                              {renderLineLabel(line)}
                                            </span>
                                            {isOverride && (
                                              <span className="inline-flex items-center rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                                <T source={"Custom partner price"} />
                                              </span>
                                            )}
                                          </div>
                                          <div className="flex items-center gap-4 shrink-0 text-right font-mono">
                                            <span dir="ltr" className="text-[11px] text-muted-foreground">
                                              {qty} × {formatCurrency(unitPrice, "USD")}
                                            </span>
                                            <span dir="ltr" className={`font-bold text-xs sm:text-sm tabular-nums min-w-[75px] ${isZero ? "text-muted-foreground font-normal" : "text-foreground"}`}>
                                              {isZero ? <T source={"0.00 USD"} /> : formatCurrency(line.totalUsd, "USD")}
                                            </span>
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>

                                {/* Extra Services / Add-ons Table Card */}
                                {addonLines.length > 0 && (
                                  <div className="rounded-xl border border-border/70 bg-muted/[0.12] overflow-hidden">
                                    <div className="flex items-center justify-between border-b border-border/60 bg-muted/30 px-4 py-2.5 text-xs">
                                      <span className="font-bold text-foreground flex items-center gap-1.5">
                                        <Tag className="size-3.5 text-primary" />
                                        <T source={"Extra Services & Add-ons"} />
                                      </span>
                                      <span className="font-mono font-bold text-foreground tabular-nums">
                                        +{formatCurrency(addonSubtotal, "USD")}
                                      </span>
                                    </div>

                                    <div className="divide-y divide-border/40 text-xs">
                                      {addonLines.map((line, index) => {
                                        const qty = getLineQty(line);
                                        const unitPrice = getLineUnitPrice(line, qty);
                                        const isOverride = line.source === "PARTNER_OVERRIDE";
                                        const isZero = parseFloat(line.totalUsd || "0") === 0;
                                        const unitTypeLabel =
                                          line.pricingUnit === "PER_PASSENGER"
                                            ? translateUi("Per Person")
                                            : line.pricingUnit === "PER_BOOKING"
                                              ? translateUi("Per Booking")
                                              : translateUi("Per Unit");

                                        return (
                                          <div
                                            key={`quote-addon-${line.label}-${line.source}-${index}`}
                                            className="flex items-center justify-between gap-4 px-4 py-2.5 hover:bg-muted/20 transition-colors"
                                          >
                                            <div className="flex items-center gap-2 min-w-0">
                                              <span className="font-semibold text-foreground text-xs">
                                                {renderLineLabel(line)}
                                              </span>
                                              <span className="text-[10px] rounded px-1.5 py-0.5 bg-muted text-muted-foreground font-medium">
                                                {unitTypeLabel}
                                              </span>
                                              {isOverride && (
                                                <span className="inline-flex items-center rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                                  <T source={"Custom partner price"} />
                                                </span>
                                              )}
                                            </div>
                                            <div className="flex items-center gap-4 shrink-0 text-right font-mono">
                                              <span dir="ltr" className="text-[11px] text-muted-foreground">
                                                {qty} × {formatCurrency(unitPrice, "USD")}
                                              </span>
                                              <span dir="ltr" className={`font-bold text-xs sm:text-sm tabular-nums min-w-[75px] ${isZero ? "text-muted-foreground font-normal" : "text-foreground"}`}>
                                                {isZero ? <T source={"0.00 USD"} /> : formatCurrency(line.totalUsd, "USD")}
                                              </span>
                                            </div>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}

                                {/* Promotion / Discount */}
                                {parseFloat(discountAmount) > 0 && (
                                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-4 py-2.5 flex justify-between items-center text-xs text-emerald-700 dark:text-emerald-400">
                                    <span className="flex items-center gap-1.5 font-semibold">
                                      <Sparkles className="size-3.5" />
                                      <T source={"Promotion discount"} />
                                      {quote.promotion?.code ? <T source={"({value0})"} values={{ value0: (quote.promotion.code) }} /> : ""}
                                    </span>
                                    <span dir="ltr" className="font-mono font-bold tabular-nums">
                                      −{formatCurrency(discountAmount, "USD")}
                                    </span>
                                  </div>
                                )}

                                {/* Wholesale Subtotal Summary Bar */}
                                <div className="flex items-center justify-between px-2 pt-1 text-xs">
                                  <span className="text-muted-foreground font-medium">
                                    <T source={"Wholesale Subtotal (Admissions + Extras)"} />
                                  </span>
                                  <span className="font-mono font-bold text-foreground">
                                    {formatCurrency(quote.finalUsdAmount, "USD")}
                                  </span>
                                </div>

                                {/* Partner Contract Settlement Hero Card */}
                                <div className="rounded-xl border border-primary/30 bg-gradient-to-br from-primary/[0.08] via-card to-primary/[0.03] p-4 sm:p-5 shadow-xs">
                                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                                    <div className="space-y-1">
                                      <div className="flex items-center gap-2">
                                        <ClipboardCheck className="size-4 text-primary shrink-0" />
                                        <p className="text-xs font-bold uppercase tracking-wider text-primary">
                                          {quote.settlementCurrencyCode !== "USD" ? (
                                            <><T source={"Partner Contract Settlement"} /> ({quote.settlementCurrencyCode})</>
                                          ) : (
                                            <T source={"Direct USD Settlement"} />
                                          )}
                                        </p>
                                        {detail.commercialSnapshot?.fxOverride && (
                                          <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                                            <Zap className="size-3" />
                                            <T source={"Custom FX Override"} />
                                          </span>
                                        )}
                                      </div>
                                      <div className="flex items-baseline gap-2.5 pt-0.5">
                                        <p className="text-2xl sm:text-3xl font-black tracking-tight text-foreground tabular-nums font-mono">
                                          {formatCurrency(quote.settlementAmount, quote.settlementCurrencyCode)}
                                        </p>
                                        {quote.settlementCurrencyCode !== "USD" && (
                                          <span className="text-xs font-semibold text-muted-foreground font-mono">
                                            (≈ {formatCurrency(quote.finalUsdAmount, "USD")})
                                          </span>
                                        )}
                                      </div>
                                      <p className="text-[11px] text-muted-foreground">
                                        {detail.approvalStatus === "CONFIRMED" ? (
                                          <T source={"Locked into the immutable partner ledger."} />
                                        ) : (
                                          <T source={"Confirming permanently locks this amount into the immutable partner ledger."} />
                                        )}
                                      </p>
                                    </div>

                                    {quote.settlementCurrencyCode !== "USD" ? (
                                      <div className="flex flex-col sm:items-end text-xs font-mono text-muted-foreground pt-3 sm:pt-0 border-t sm:border-t-0 border-border/50 space-y-1">
                                        <div className="flex items-center gap-1.5 text-foreground font-semibold">
                                          <Clock className="size-3.5 text-primary shrink-0" />
                                          <span>
                                            <T source={"1 USD = {rate} {currency}"} values={{ rate: quote.fx.unitsPerUsd, currency: quote.settlementCurrencyCode }} />
                                          </span>
                                        </div>
                                        <div className="text-[11px] text-muted-foreground">
                                          {formatCurrency(quote.finalUsdAmount, "USD")} × {quote.fx.unitsPerUsd} = {formatCurrency(quote.settlementAmount, quote.settlementCurrencyCode)}
                                        </div>
                                      </div>
                                    ) : (
                                      <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                                        <CheckCircle2 className="size-4" />
                                        <T source={"Direct USD charge to Partner Ledger"} />
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </div>
                            );
                          })()}
                        </div>

                        {/* Sticky Decision Bar */}
                        {canInitialDecision && !detail.hasPendingCancellation && !detail.hasPendingAmendment && quote && (
                          <div className="sticky bottom-0 z-10 -mx-px -mb-px p-3.5 sm:p-4 bg-background/95 backdrop-blur-md border-t border-border/80 flex flex-wrap items-center justify-between gap-3 shadow-lg">
                            <div className="flex items-center gap-2">
                              <span className="text-xs text-muted-foreground font-medium"><T source={"Final Settlement:"} /></span>
                              <span className="text-sm font-bold font-mono text-foreground">
                                {formatCurrency(quote.settlementAmount, quote.settlementCurrencyCode)}
                              </span>
                              {quote.settlementCurrencyCode !== "USD" && (
                                <span className="text-xs text-muted-foreground font-mono">({formatCurrency(quote.finalUsdAmount, "USD")})</span>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={busy}
                                onClick={() => {
                                  setReason("");
                                  setAffectedSections([]);
                                  setRequestChangesOpen(true);
                                }}
                                className="h-8.5 px-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs font-semibold text-amber-700 hover:bg-amber-500/20 dark:border-amber-500/40 dark:text-amber-300 transition-colors gap-1.5 cursor-pointer shadow-2xs"
                              >
                                <RotateCcw className="size-3.5" />
                                <span><T source={"Request Changes"} /></span>
                              </Button>
                              <Button
                                permission="bookings.approve"
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={busy}
                                onClick={() => {
                                  setReason("");
                                  setRejectOpen(true);
                                }}
                                className="h-8.5 px-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-xs font-semibold text-rose-700 hover:bg-rose-500/20 dark:border-rose-500/40 dark:text-rose-300 transition-colors gap-1.5 cursor-pointer shadow-2xs"
                              >
                                <XCircle className="size-3.5" />
                                <span><T source={"Reject"} /></span>
                              </Button>
                              <Button
                                permission="bookings.approve"
                                type="button"
                                size="sm"
                                disabled={busy || !canConfirmInitial || partnerUpdatedConcurrently}
                                title={partnerUpdatedConcurrently ? translateUi("Refresh required: Partner updated this booking") : undefined}
                                onClick={() => setConfirmOpen(true)}
                                className="h-8.5 px-4 rounded-xl border border-emerald-600 bg-emerald-600 hover:bg-emerald-700 text-white dark:bg-emerald-600 dark:hover:bg-emerald-500 text-xs font-bold shadow-xs gap-1.5 cursor-pointer disabled:opacity-50"
                              >
                                {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />}
                                <span><T source={"Confirm & lock booking"} /></span>
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                  })()}



                  {/* Booking-scoped persisted activity, with complete pagination. */}
                  {activeTab === "history" && (
                    <BookingActivityPanel key={selectedId} base="/api/platform/bookings/submitted" bookingId={detail.id} />
                  )}
                </div>
              </Card>
            </div>
          )}
        </div>
      </div>

      {/* Confirmation Modal */}
      <DialogRoot open={confirmOpen} onOpenChange={(open) => { if (open) setConfirmOpen(true); else closeConfirmation(); }}>
        <DialogContent className="max-w-lg p-0 overflow-hidden rounded-2xl border border-border/80 shadow-2xl" showClose={!busy}>
          <DialogHeader className="bg-gradient-to-br from-[#d4af37]/12 via-background to-background px-5 pt-4 pb-3 pe-12 border-b border-border/50">
            <div className="flex items-center gap-3">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-[#d4af37]/35 bg-[#d4af37]/15 text-[#8a6d1f] dark:text-[#f3d98a]">
                <Lock className="size-4.5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <DialogTitle className="text-base sm:text-lg font-bold tracking-tight text-foreground">
                  <T source={"Confirm & lock this booking?"} />
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                  <T source={"This locks the final B2B price and capacity. It cannot be undone."} />
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
          <DialogBody className="p-4 sm:p-5 space-y-3 text-xs">
            {error && (
              <div
                role="alert"
                data-testid={adjustmentKind !== "NONE" ? "approval-adjustment-error" : undefined}
                className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-destructive"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <p className="break-words text-xs">{translateUi(error)}</p>
                </div>
                {adjustmentKind !== "NONE" && !adjustmentPreview && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="mt-2 text-xs"
                    disabled={busy || previewingAdjustment}
                    onClick={() => void previewConfirmationAdjustment()}
                  >
                    <RefreshCw className={cn("size-3.5", previewingAdjustment && "animate-spin")} aria-hidden="true" />
                    <T source={"Retry price preview"} />
                  </Button>
                )}
              </div>
            )}

            {detail && quote && (
              <>
                {/* Unified Executive Commercial Card */}
                <section
                  className="rounded-xl border border-border/70 bg-card p-3.5 sm:p-4 shadow-2xs space-y-3"
                  aria-labelledby="confirmation-booking-summary"
                >
                  {/* Top Bar: Tour & Partner with Reference Badge & Units Badge */}
                  <div className="flex items-start justify-between gap-3 border-b border-border/50 pb-2.5">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider truncate">
                          {partnerName(detail.partnerCompanyId)}
                        </span>
                        <span className="text-muted-foreground/30">·</span>
                        <Badge variant="outline" className="font-mono text-[10px] font-bold text-[#8a6d1f] dark:text-[#e6c55a] border-[#d4af37]/40 bg-[#d4af37]/10">
                          {detail.officialReference}
                        </Badge>
                      </div>
                      <h3 id="confirmation-booking-summary" className="text-sm sm:text-base font-bold text-foreground truncate mt-1">
                        {detail.product?.name ?? productName(detail.productId)}
                      </h3>
                    </div>
                    <Badge
                      variant="outline"
                      className="border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 text-[11px] font-bold px-2.5 py-0.5 shrink-0 flex items-center gap-1"
                    >
                      <Users className="size-3" aria-hidden="true" />
                      <T source="{value0} units" values={{ value0: confirmationUnits }} />
                    </Badge>
                  </div>

                  {/* Spotlight: Final B2B Settlement Price Strip */}
                  <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-[#d4af37]/35 bg-[#d4af37]/[0.07] px-3.5 py-2.5">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#8a6d1f] dark:text-[#f3d98a] block leading-none mb-1">
                        {confirmationPriceAdjusted
                          ? <T source={"Adjusted B2B amount"} />
                          : adjustmentKind !== "NONE"
                          ? <T source={"B2B amount"} />
                          : <T source={"Final B2B amount"} />}
                      </span>
                      <div className="flex items-baseline gap-2">
                        <p className="text-2xl sm:text-3xl font-black tracking-tight text-foreground tabular-nums font-mono leading-none">
                          {formatCurrency(effectiveSettlementAmount ?? (confirmationQuote ?? quote).settlementAmount, (confirmationQuote ?? quote).settlementCurrencyCode)}
                        </p>
                        {(confirmationQuote ?? quote).settlementCurrencyCode !== "USD" && (
                          <span className="text-xs font-medium text-muted-foreground">
                            ≈ {formatCurrency((confirmationQuote ?? quote).finalUsdAmount, "USD")}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1 text-end">
                      <Badge variant="outline" className="text-[10px] font-semibold border-border/80 bg-background/80">
                        {confirmationPriceAdjusted && adjustmentPreview
                          ? <T source={"Adjusted from {value0}"} values={{ value0: formatCurrency(adjustmentPreview.adjustment.originalUsdAmount, "USD") }} />
                          : <T source={"Standard FP quote"} />}
                      </Badge>
                      {fxOverrideActive && (
                        <Badge variant="outline" className="text-[10px] font-bold border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300">
                          <T source={"Custom FX Override"} />
                        </Badge>
                      )}
                      {detail.customerSellingAmount && (
                        <p className="text-[10px] text-muted-foreground mt-1">
                          <T source={"Customer retail total"} />:{" "}
                          <strong className="text-foreground">
                            {formatCurrency(detail.customerSellingAmount, detail.customerCurrencyCode ?? "USD")}
                          </strong>
                          {(() => {
                            const usdEquiv = formatUsdConversion(detail.customerSellingAmount, detail.customerCurrencyCode, quote, detail.commercialSnapshot, currencies);
                            return usdEquiv ? (
                              <span className="ms-1 font-semibold text-[#8a6d1f] dark:text-[#d4af37]">
                                {usdEquiv === "FX unavailable" ? <T source="(FX unavailable)" /> : <T source={"(≈ {value0})"} values={{ value0: usdEquiv }} />}
                              </span>
                            ) : null;
                          })()}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Wallet Funding Impact Card */}
                  {detail.walletFunding?.source === "WALLET" ? (
                    <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/[0.04] p-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-1.5">
                          <Wallet className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                          <h4 className="font-bold text-xs uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                            <T source={"Wallet Funding Impact"} />
                          </h4>
                        </div>
                        <Badge variant="outline" className="text-[10px] font-bold border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                          <T source={"Payment Source: Wallet"} />
                        </Badge>
                      </div>

                      {(() => {
                        const currentlyReserved = Number(detail.walletFunding.currentlyReservedUsd || (confirmationQuote ?? quote).finalUsdAmount);
                        const amountToCapture = Number((confirmationQuote ?? quote).finalUsdAmount);
                        const excessHoldReleased = Math.max(0, currentlyReserved - amountToCapture);
                        const isDiscounted = excessHoldReleased > 0.009;

                        return (
                          <div className="grid grid-cols-3 gap-2 text-center text-xs">
                            <div className="rounded-lg border border-border/60 bg-background/80 p-2">
                              <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                                <T source={"Currently Reserved"} />
                              </span>
                              <span className="font-mono font-bold text-foreground block pt-0.5">
                                {formatCurrency(String(currentlyReserved.toFixed(2)), "USD")}
                              </span>
                            </div>

                            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2">
                              <span className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-400 block">
                                <T source={"Amount to Capture"} />
                              </span>
                              <span className="font-mono font-extrabold text-emerald-700 dark:text-emerald-400 block pt-0.5">
                                {formatCurrency(String(amountToCapture.toFixed(2)), "USD")}
                              </span>
                            </div>

                            <div
                              className={cn(
                                "rounded-lg p-2 transition-colors",
                                isDiscounted
                                  ? "border border-emerald-500/40 bg-emerald-500/15"
                                  : "border border-border/60 bg-background/80"
                              )}
                            >
                              <span
                                className={cn(
                                  "text-[10px] font-bold uppercase block truncate",
                                  isDiscounted
                                    ? "text-emerald-800 dark:text-emerald-300"
                                    : "text-muted-foreground"
                                )}
                              >
                                {isDiscounted ? (
                                  <T source={"Excess Hold Released"} />
                                ) : (
                                  <T source={"Remaining Hold"} />
                                )}
                              </span>
                              <span
                                className={cn(
                                  "font-mono font-bold block pt-0.5",
                                  isDiscounted
                                    ? "text-emerald-700 dark:text-emerald-400"
                                    : "text-muted-foreground"
                                )}
                              >
                                {isDiscounted ? "+" : ""}
                                {formatCurrency(String(isDiscounted ? excessHoldReleased.toFixed(2) : "0.00"), "USD")}
                              </span>
                            </div>
                          </div>
                        );
                      })()}

                      <p className="text-[11px] leading-relaxed text-muted-foreground flex items-start gap-1.5 pt-0.5">
                        <Info className="size-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                        <span>
                          <T source={"Confirming will convert the booking's reserved Wallet funds into a final charge. Later cancellation and financial corrections follow their own rules."} />
                        </span>
                      </p>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-border/70 bg-muted/20 p-2.5 flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        <Building2 className="size-3.5 text-muted-foreground shrink-0" />
                        <span className="text-[11px] text-muted-foreground">
                          <T source={"Payment Source:"} /> <strong className="text-foreground"><T source={"Existing Finance Terms"} /></strong>
                        </span>
                      </div>
                      <span className="text-[10px] text-muted-foreground font-medium">
                        <T source={"Standard B2B invoice settlement (no Wallet hold)"} />
                      </span>
                    </div>
                  )}

                  {/* Clean 2-Column Meta Strip (Date & Guests) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-0.5 text-xs">
                    <div className="flex items-center gap-2.5 rounded-lg border border-border/50 bg-muted/20 px-3 py-2">
                      <Calendar className="size-4 text-[#8a6d1f] dark:text-[#d4af37] shrink-0" aria-hidden="true" />
                      <div className="min-w-0">
                        <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block leading-none mb-0.5">
                          <T source={"Service Date"} />
                        </span>
                        <p className="font-semibold text-foreground truncate">
                          {displayDate(dateOnly(detail.serviceDate))}
                          {detail.departureLocalTime && (
                            <span className="ms-1.5 font-mono text-[11px] font-normal text-muted-foreground">
                              @{detail.departureLocalTime}
                            </span>
                          )}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5 rounded-lg border border-border/50 bg-muted/20 px-3 py-2">
                      <Users className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
                      <div className="min-w-0">
                        <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block leading-none mb-0.5">
                          <T source={"Guests"} />
                        </span>
                        <p className="font-semibold text-foreground truncate">
                          {confirmationGuests || "—"}
                        </p>
                      </div>
                    </div>
                  </div>
                </section>

                {/* Streamlined Price Adjustment Bar */}
                <section className="rounded-xl border border-border/70 bg-muted/15 p-3 space-y-2.5" aria-labelledby="confirmation-price-adjustment">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <h4 id="confirmation-price-adjustment" className="font-bold text-foreground text-xs">
                        <T source={"Price adjustment"} />
                      </h4>
                      <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                        <T source={"(Optional)"} />
                      </span>
                    </div>

                    {/* Compact Segmented Switcher */}
                    <div className="inline-flex items-center rounded-lg bg-muted/60 p-0.5 border border-border/50">
                      <button
                        type="button"
                        aria-label={translateUi("Use standard quote")}
                        aria-pressed={adjustmentKind === "NONE"}
                        disabled={busy}
                        onClick={selectStandardQuote}
                        className={cn(
                          "rounded-md px-2.5 py-1 text-[11px] font-semibold transition-all cursor-pointer flex items-center gap-1",
                          adjustmentKind === "NONE"
                            ? "bg-background text-foreground shadow-2xs font-bold border border-border/60"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        <Check className={cn("size-3", adjustmentKind === "NONE" ? "text-emerald-600 dark:text-emerald-400 opacity-100" : "opacity-0")} />
                        <span><T source={"Use standard quote"} /></span>
                      </button>
                      <button
                        type="button"
                        aria-label={translateUi("Adjust price")}
                        aria-pressed={adjustmentKind !== "NONE"}
                        disabled={busy}
                        onClick={startPriceAdjustment}
                        className={cn(
                          "rounded-md px-2.5 py-1 text-[11px] font-semibold transition-all cursor-pointer flex items-center gap-1",
                          adjustmentKind !== "NONE"
                            ? "bg-background text-foreground shadow-2xs font-bold border border-border/60 text-[#8a6d1f] dark:text-[#f3d98a]"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        <PencilLine className={cn("size-3", adjustmentKind !== "NONE" ? "opacity-100" : "opacity-40")} />
                        <span><T source={"Adjust price"} /></span>
                      </button>
                    </div>
                  </div>

                  {adjustmentKind !== "NONE" && (
                    <div className="space-y-3 border-t border-border/60 pt-2.5">
                      <label className="grid gap-1">
                        <span className="text-[11px] font-medium text-foreground"><T source={"Change type"} /></span>
                        <Select
                          className="h-9 rounded-xl border border-input/80 bg-background px-2.5 text-xs font-medium shadow-2xs"
                          value={adjustmentKind}
                          disabled={busy}
                          onChange={(event) => {
                            setAdjustmentKind(event.target.value as AdjustmentKind);
                            setAdjustmentPreview(null);
                          }}
                        >
                          <option value="PERCENT_DISCOUNT">{translateUi("Percentage discount")}</option>
                          <option value="FIXED_DISCOUNT">{translateUi("Fixed USD discount")}</option>
                          <option value="FIXED_SURCHARGE">{translateUi("Fixed USD surcharge")}</option>
                          <option value="FULL_OVERRIDE">{translateUi("Full B2B override in USD")}</option>
                        </Select>
                      </label>

                      <label className="grid gap-1">
                        <span className="text-[11px] font-medium text-foreground">
                          {adjustmentKind === "PERCENT_DISCOUNT" && <T source={"Discount percentage (%)"} />}
                          {adjustmentKind === "FIXED_DISCOUNT" && <T source={"Fixed discount amount (USD)"} />}
                          {adjustmentKind === "FIXED_SURCHARGE" && <T source={"Fixed surcharge amount (USD)"} />}
                          {adjustmentKind === "FULL_OVERRIDE" && <T source={"New Total B2B Price (USD)"} />}
                        </span>
                        <Input
                          inputMode="decimal"
                          value={adjustmentValue}
                          disabled={busy}
                          onChange={(event) => {
                            setAdjustmentValue(event.target.value);
                            setAdjustmentPreview(null);
                          }}
                          placeholder={
                            adjustmentKind === "PERCENT_DISCOUNT"
                              ? translateUi("e.g. 10.00 (max 100%)")
                              : adjustmentKind === "FULL_OVERRIDE"
                              ? translateUi("e.g. 250.00")
                              : translateUi("e.g. 25.00")
                          }
                          className="h-8.5 text-xs rounded-lg"
                        />
                      </label>

                      <label className="grid gap-1">
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-[11px] font-medium text-foreground"><T source={"Audit Reason (Mandatory)"} /></span>
                          <span
                            className={cn(
                              "font-mono text-[10px]",
                              adjustmentReason.trim().length < 10
                                ? "font-semibold text-rose-600 dark:text-rose-400"
                                : "text-[#8a6d1f] dark:text-[#d4af37]"
                            )}
                          >
                            {adjustmentReason.trim().length} / 10 <T source={"chars min"} />
                          </span>
                        </div>
                        <Input
                          value={adjustmentReason}
                          maxLength={1000}
                          disabled={busy}
                          onChange={(event) => {
                            setAdjustmentReason(event.target.value);
                            setAdjustmentPreview(null);
                          }}
                          placeholder={translateUi("Explain the authorized price change (min 10 characters)")}
                          className="h-8.5 text-xs rounded-lg"
                        />
                      </label>

                      {!adjustmentValidation.valid && (adjustmentValue.trim().length > 0 || adjustmentReason.trim().length > 0) && (
                        <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-foreground">
                          <AlertCircle className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                          <span>{adjustmentValidation.error}</span>
                        </div>
                      )}

                      {previewingAdjustment && (
                        <div role="status" className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 p-2.5 text-xs text-muted-foreground">
                          <RefreshCw className="size-3.5 animate-spin text-primary" aria-hidden="true" />
                          <span><T source={"Calculating adjusted B2B pricing..."} /></span>
                        </div>
                      )}

                      {adjustmentPreview && !previewingAdjustment && (
                        <div role="status" className="space-y-1.5 rounded-lg border border-[#d4af37]/50 bg-[#d4af37]/10 p-2.5 text-xs">
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-[#6b5414] dark:text-[#e6c55a]"><T source={"Standard quote"} /></span>
                            <span className="font-medium text-muted-foreground line-through">
                              {formatCurrency(adjustmentPreview.adjustment.originalUsdAmount, "USD")}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-[#6b5414] dark:text-[#e6c55a]"><T source={"Adjustment"} /></span>
                            <span className="font-semibold tabular-nums text-[#0b1329] dark:text-white">
                              {formatCurrency(adjustmentPreview.adjustment.adjustmentUsdAmount, "USD")}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </section>

                {/* Commercial FX Rate Override Section (for non-USD settlement) */}
                {quote.settlementCurrencyCode !== "USD" && (
                  <section className="rounded-xl border border-border/70 bg-muted/15 p-3 space-y-2.5" aria-labelledby="confirmation-fx-override">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <ArrowRightLeft className="size-3.5 text-primary shrink-0" />
                        <h4 id="confirmation-fx-override" className="font-bold text-foreground text-xs">
                          <T source={"Commercial FX Rate"} />
                        </h4>
                        <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                          (<T source={"{currency} / USD"} values={{ currency: quote.settlementCurrencyCode }} />)
                        </span>
                      </div>

                      <div className="inline-flex items-center rounded-lg bg-muted/60 p-0.5 border border-border/50">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setFxOverrideActive(false);
                            setCustomFxRate(quote.fx.unitsPerUsd);
                            setCustomFxReason("");
                          }}
                          className={cn(
                            "rounded-md px-2.5 py-1 text-[11px] font-semibold transition-all cursor-pointer flex items-center gap-1",
                            !fxOverrideActive
                              ? "bg-background text-foreground shadow-2xs font-bold border border-border/60"
                              : "text-muted-foreground hover:text-foreground"
                          )}
                        >
                          <Check className={cn("size-3", !fxOverrideActive ? "text-emerald-600 dark:text-emerald-400 opacity-100" : "opacity-0")} />
                          <span><T source={"Standard FX"} /></span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setFxOverrideActive(true);
                            if (!customFxRate) setCustomFxRate(quote.fx.unitsPerUsd);
                          }}
                          className={cn(
                            "rounded-md px-2.5 py-1 text-[11px] font-semibold transition-all cursor-pointer flex items-center gap-1",
                            fxOverrideActive
                              ? "bg-background text-foreground shadow-2xs font-bold border border-border/60 text-[#8a6d1f] dark:text-[#f3d98a]"
                              : "text-muted-foreground hover:text-foreground"
                          )}
                        >
                          <PencilLine className={cn("size-3", fxOverrideActive ? "opacity-100" : "opacity-40")} />
                          <span><T source={"Override FX"} /></span>
                        </button>
                      </div>
                    </div>

                    {!fxOverrideActive ? (
                      <div className="flex items-center justify-between text-[11px] p-2 rounded-lg bg-background/80 border border-border/50 font-mono">
                        <span className="text-muted-foreground">
                          <T source={"1 USD = {rate} {currency}"} values={{ rate: quote.fx.unitsPerUsd, currency: quote.settlementCurrencyCode }} />
                        </span>
                        <span className="text-muted-foreground">
                          (<T source={"1 {currency} ≈ ${approx} USD"} values={{ currency: quote.settlementCurrencyCode, approx: Number(quote.fx.unitsPerUsd) > 0 ? (1 / Number(quote.fx.unitsPerUsd)).toFixed(4) : "0.0000" }} />)
                        </span>
                      </div>
                    ) : (
                      <div className="space-y-2.5 border-t border-border/60 pt-2.5">
                        <div className="grid gap-2 sm:grid-cols-2">
                          <label className="grid gap-1">
                            <span className="font-semibold text-[11px] text-foreground flex items-center justify-between">
                              <span><T source={"Custom FX Rate"} /> (<T source={"{currency} / USD"} values={{ currency: quote.settlementCurrencyCode }} />)</span>
                              <span className="text-destructive">*</span>
                            </span>
                            <Input
                              type="number"
                              step="0.00000001"
                              min="0.00000001"
                              value={customFxRate}
                              onChange={(e) => setCustomFxRate(e.target.value)}
                              placeholder={quote.fx.unitsPerUsd}
                              className="h-8 text-xs font-mono font-bold bg-background"
                            />
                          </label>
                          <label className="grid gap-1">
                            <span className="font-semibold text-[11px] text-foreground flex items-center justify-between">
                              <span><T source={"Override Reason"} /></span>
                              <span className="text-destructive">*</span>
                            </span>
                            <Input
                              type="text"
                              value={customFxReason}
                              onChange={(e) => setCustomFxReason(e.target.value)}
                              placeholder={translateUi("e.g. Agreed contract rate or exchange fixing")}
                              className="h-8 text-xs bg-background"
                            />
                          </label>
                        </div>
                        {Number(customFxRate) > 0 && (
                          <div className="flex items-center justify-between text-[11px] p-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-900 dark:text-amber-200 font-mono">
                            <span>
                              <T source={"Recalculated:"} />{" "}{formatCurrency((confirmationQuote ?? quote).finalUsdAmount, "USD")} × {customFxRate} = <strong>{formatCurrency(((Number((confirmationQuote ?? quote).finalUsdAmount) * Number(customFxRate))).toFixed(2), quote.settlementCurrencyCode)}</strong>
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </section>
                )}

                {/* Compact Reassurance Notice */}
                <div className="flex items-center gap-2 rounded-lg border border-amber-500/20 bg-amber-500/[0.05] px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
                  <ShieldCheck className="size-4 shrink-0 text-[#8a6d1f] dark:text-[#d4af37]" />
                  <p className="leading-snug text-[11px] font-medium">
                    <T source={"{value0} units become permanently reserved"} values={{ value0: confirmationUnits }} />.{" "}
                    <T source={"This action cannot be reversed from this screen."} />
                  </p>
                </div>
              </>
            )}
          </DialogBody>
          <DialogFooter className="px-5 py-3 border-t border-border/40 sm:justify-between bg-muted/10">
            <div className="hidden min-w-0 items-center gap-2 text-xs text-muted-foreground sm:flex">
              <Lock className="size-3.5 shrink-0 text-[#8a6d1f] dark:text-[#e6c55a]" aria-hidden="true" />
              {quote && (
                <span className="truncate">
                  <T
                    source={"Locks {value0} and {value1} units."}
                    values={{
                      value0: formatCurrency(effectiveSettlementAmount ?? (confirmationQuote ?? quote).settlementAmount, (confirmationQuote ?? quote).settlementCurrencyCode),
                      value1: confirmationUnits,
                    }}
                  />
                </span>
              )}
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={closeConfirmation} className="rounded-xl h-9 text-xs">
                <T source={"Cancel"} />
              </Button>
              <Button
                type="button"
                size="sm"
                aria-busy={busy}
                disabled={busy || !canConfirmInitial || previewingAdjustment || !quote ||
                  (adjustmentKind !== "NONE" && (!adjustmentValidation.valid || !adjustmentPreview)) ||
                  (fxOverrideActive && (!customFxRate.trim() || Number(customFxRate) <= 0 || customFxReason.trim().length < 10))}
                onClick={() => void act("confirm")}
                className="fp-primary-action font-bold sm:min-w-44 rounded-xl shadow-xs h-9 text-xs"
              >
                {busy ? (
                  <>
                    <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                    <T source={"Confirming..."} />
                  </>
                ) : <T source={"Confirm & lock booking"} />}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </DialogRoot>

      {/* Request Changes Modal */}
      <DialogRoot open={requestChangesOpen} onOpenChange={setRequestChangesOpen}>
        <DialogContent className="fp-themed-dialog max-w-lg">
          <DialogHeader>
            <DialogTitle><T source={"Request Changes from Partner"} /></DialogTitle>
            <DialogDescription>
              <T source={"Return this booking to draft status so the partner operator can make necessary corrections."} />
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4 text-xs">
            <div>
              <label className="font-semibold text-foreground block mb-2">
                <T source={"Affected sections (optional)"} />
              </label>
              <div className="grid grid-cols-2 gap-2">
                {SECTIONS.map((sec) => {
                  const Icon = sec.icon;
                  const isChecked = affectedSections.includes(sec.id);
                  return (
                    <button
                      key={`modal-sec-${sec.id}`}
                      type="button"
                      aria-pressed={isChecked}
                      onClick={() =>
                        setAffectedSections((current) =>
                          isChecked ? current.filter((id) => id !== sec.id) : [...current, sec.id]
                        )
                      }
                      className={cn(
                        "flex items-center gap-2 rounded-lg border p-2.5 text-left text-xs transition-colors",
                        isChecked
                          ? "border-primary bg-primary/10 text-primary font-medium"
                          : "border-border/80 bg-background text-muted-foreground hover:bg-muted/50"
                      )}
                    >
                      <Icon className="size-3.5 shrink-0" />
                      <span className="line-clamp-1">{<T source={sec.label} />}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="reason" className="font-semibold text-foreground">
                  <T source={"Instructions / Reason for Partner (at least 10 characters required):"} />
                </label>
                <span className="text-[10px] text-muted-foreground">
                  {reason.length} <T source={"/ 1000 (min 10 characters)"} />
                </span>
              </div>
              <textarea
                id="reason"
                rows={4}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={translateUi(
                  "Explain precisely what requires adjustment (e.g., flight number mismatch, invalid pickup hotel, missing passenger passport copy)..."
                )}
                className="w-full rounded-lg border border-input bg-background p-3 text-xs leading-relaxed text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                maxLength={1000}
              />
              {reason.trim().length > 0 && reason.trim().length < 10 && (
                <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                  <T source={"At least 10 characters required ({count}/10 entered)."} values={{ count: reason.trim().length }} />
                </p>
              )}
            </div>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => setRequestChangesOpen(false)}>
              <T source={"Cancel"} />
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={busy || reason.trim().length < 10}
              onClick={() => void act("request-changes")}
              className="fp-primary-action font-bold border-0 shadow-xs"
            >
              {busy ? <T source={"Sending..."} /> : <T source={"Send Change Request"} />}
            </Button>
          </DialogFooter>
        </DialogContent>
      </DialogRoot>

      {/* Rejection Modal */}
      <DialogRoot open={rejectOpen} onOpenChange={setRejectOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-destructive flex items-center gap-2">
              <XCircle className="size-5" />
              <span><T source={"Reject Booking Reservation"} /></span>
            </DialogTitle>
            <DialogDescription>
              <T source={"Permanently decline this booking reservation and release held capacity units."} />
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3 text-xs">
            <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-destructive">
              <strong><T source={"Warning:"} /></strong>{" "}
              <T source={"Rejection is irreversible. Any held inventory capacity units will be released back to the general pool immediately."} />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="reject-reason" className="font-semibold text-foreground">
                  <T source={"Rejection Reason (at least 10 characters required):"} />
                </label>
                <span className="text-[10px] text-muted-foreground">
                  {reason.length} <T source={"/ 1000 (min 10 characters)"} />
                </span>
              </div>
              <textarea
                id="reject-reason"
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={translateUi("Provide a clear operational or commercial reason for rejecting this booking...")}
                className="w-full rounded-lg border border-input bg-background p-3 text-xs leading-relaxed text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                maxLength={1000}
              />
              {reason.trim().length > 0 && reason.trim().length < 10 && (
                <p className="mt-1 text-[11px] text-destructive font-medium">
                  <T source={"At least 10 characters required ({count}/10 entered)."} values={{ count: reason.trim().length }} />
                </p>
              )}
            </div>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => setRejectOpen(false)}>
              <T source={"Cancel"} />
            </Button>
            <Button permission="bookings.approve"
              type="button"
              variant="destructive"
              size="sm"
              disabled={busy || reason.trim().length < 10}
              onClick={() => void act("reject")}
            >
              {busy ? <T source={"Rejecting..."} /> : <T source={"Reject Booking & Release Hold"} />}
            </Button>
          </DialogFooter>
        </DialogContent>
      </DialogRoot>

      {/* Reject Partner Amendment Modal */}
      <DialogRoot open={amendmentRejectOpen} onOpenChange={setAmendmentRejectOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle><T source={"Reject Partner Change Request"} /></DialogTitle>
            <DialogDescription>
              <T source={"Decline this requested booking update and provide clear feedback to the partner."} />
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3.5 text-xs">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="amendment-reject-reason" className="font-semibold text-foreground">
                  <T source={"Rejection Reason (at least 10 characters required):"} />
                </label>
                <span className="text-[10px] text-muted-foreground">
                  {amendmentRejectReason.length} <T source={"/ 1000 (min 10 characters)"} />
                </span>
              </div>
              <textarea
                id="amendment-reject-reason"
                rows={3}
                value={amendmentRejectReason}
                onChange={(e) => setAmendmentRejectReason(e.target.value)}
                placeholder={translateUi("Provide a clear reason why these proposed changes cannot be accepted...")}
                className="w-full rounded-lg border border-input bg-background p-3 text-xs leading-relaxed text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                maxLength={1000}
              />
              {amendmentRejectReason.trim().length > 0 && amendmentRejectReason.trim().length < 10 && (
                <p className="mt-1 text-[11px] text-destructive font-medium">
                  <T source={"At least 10 characters required ({count}/10 entered)."} values={{ count: amendmentRejectReason.trim().length }} />
                </p>
              )}
            </div>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => setAmendmentRejectOpen(false)}>
              <T source={"Cancel"} />
            </Button>
            <Button permission="bookings.approve"
              type="button"
              variant="destructive"
              size="sm"
              disabled={amendmentBusy || !canRejectAmendment || amendmentRejectReason.trim().length < 10}
              onClick={() => void handleRejectAmendment()}
            >
              {amendmentBusy ? <T source={"Rejecting..."} /> : <T source={"Reject Change Request"} />}
            </Button>
          </DialogFooter>
        </DialogContent>
      </DialogRoot>
      {/* Modern High-Resolution Image Preview Lightbox for Admin (Matches Deposit Proof Preview) */}
      {previewDoc && <ReceiptPreviewDialog
        open={Boolean(previewDoc)}
        onOpenChange={(open) => !open && setPreviewDoc(null)}
        info={
          previewDoc && detail
            ? {
                url: `/api/platform/bookings/drafts/${encodeURIComponent(
                  detail.id
                )}/documents/${encodeURIComponent(previewDoc.id)}`,
                title: previewDoc.originalFileName,
                originalFileName: previewDoc.originalFileName,
                mimeType: previewDoc.mimeType,
                reference: detail.officialReference || detail.partnerReference || undefined,
                subtitle: previewDoc.requirement?.title,
                badge:
                  previewDoc.reviewStatus === "APPROVED"
                    ? translateUi("Approved")
                    : previewDoc.reviewStatus === "REJECTED"
                    ? translateUi("Rejected")
                    : translateUi("Pending Review"),
                badgeVariant:
                  previewDoc.reviewStatus === "APPROVED"
                    ? "success"
                    : previewDoc.reviewStatus === "REJECTED"
                    ? "destructive"
                    : "warning",
                byteSize: previewDoc.byteSize,
              }
            : null
        }
      />}
    </div>
  );
}
