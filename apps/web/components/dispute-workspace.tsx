"use client";
import { PageHeader } from "@/components/page-header";
import { PrivateFileLink } from "./private-file";
import { UploadPhotoTools } from "@/components/upload-photo-tools";
import { PendingFinancialRequest } from "@/lib/pending-financial-request";
import { Can, useCan } from "@/components/access-provider";
import type { DisputeAction } from "@/components/dispute-case-controls";
import { disputeListUrl, disputePageSize, type DisputePage, type InitialDisputeList } from "@/lib/dispute-list";

import { refreshAfterSave } from "@/lib/saved-refresh";
import { useStableRecords } from "@/lib/use-stable-records";
import { Pagination, useCursorPagination } from "@/components/ui/pagination";
import { usePagedLookup } from "@/lib/use-paged-lookup";
import { Select } from "@/components/ui/select";

import {
  requestErrorMessage,
  readApiData,
  fetchApiResponse as fetch,
} from "@/lib/api-fetch";
import { toast } from "@/components/ui/toast";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Building2,
  CalendarCheck,
  Check,
  CheckCircle2,
  ChevronsUpDown,
  Clock,
  Coins,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  File,
  FileCheck,
  FileSpreadsheet,
  FileText,
  Globe,
  History,
  ImageIcon,
  Inbox,
  Landmark,
  Layers,
  LoaderCircle,
  Lock,
  MessageSquare,
  Paperclip,
  Plus,
  RotateCcw,
  Scale,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Ticket,
  Undo2,
  Upload,
  UploadCloud,
  User,
  Users,
  Wallet,
  X,
  XCircle,
} from "lucide-react";
import { Popover } from "radix-ui";

import { BookingManifestPanel } from "@/components/booking-manifest-dialog-content";
import type { ReceiptPreviewInfo } from "@/components/receipt-preview-dialog";
import { T, useLocalization, useT } from "@/components/localization-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/access-button";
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
import { SearchInput } from "@/components/ui/search-input";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBeacon } from "@/components/ui/status-beacon";
import { AnimatedTabs } from "@/components/ui/animated-tabs";
import { FormAlert } from "@/components/ui/form-alert";
import { localizedCode, LocalizedCode } from "@/components/localized-code";
import { currentUiLocale, uiDateTimeFormat, uiNumberFormat } from "@/lib/locale-format";
import { cn } from "@/lib/utils";

const detailsLoading = () => <p role="status" className="p-3 text-sm text-muted-foreground"><T source="Loading dispute details…" /></p>;
const DisputeCaseControls = dynamic(() => import("@/components/dispute-case-controls").then(module => module.DisputeCaseControls), { loading: detailsLoading });
const BusinessMessagePanel = dynamic(() => import("@/components/business-message-panel").then(module => module.BusinessMessagePanel), { loading: detailsLoading });
const BookingCollectionPanel = dynamic(() => import("@/components/booking-collection-panel").then(module => module.BookingCollectionPanel), { loading: detailsLoading });
const ReceiptPreviewDialog = dynamic(() => import("@/components/receipt-preview-dialog").then(module => module.ReceiptPreviewDialog));

export type TargetType =
  | "BOOKING"
  | "COLLECTION"
  | "PAYMENT"
  | "PAYOUT"
  | "ADJUSTMENT"
  | "STATEMENT"
  | "STATEMENT_LINE" | "WALLET_TOP_UP" | "WALLET_OPERATION" | "WALLET_PAYOUT";

export type Status =
  | "OPEN"
  | "UNDER_REVIEW"
  | "WAITING_FOR_PARTNER"
  | "RESOLVED"
  | "REJECTED";

export type Action = DisputeAction;

export type PartnerCompany = Readonly<{
  id: string;
  legalName: string;
  displayName: string | null;
  status: string;
  contactName?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  country?: string | null;
  city?: string | null;
  businessType?: string | null;
}>;

export type Row = Readonly<{
  id: string;
  bookingId: string | null;
  partnerCompanyId: string;
  targetType: TargetType;
  targetId: string;
  subject: string;
  reason: string;
  status: Status;
  createdAt: string;
  updatedAt: string;
  assignedTo?: { name: string } | null;
  assignedToUserId?: string | null;
  openedBy: { name: string; role: string | null };
  partnerCompany?: PartnerCompany | null;
}>;

export type TargetContextDetails = Readonly<{
  targetType: TargetType;
  id?: string;
  kind?: "PAYMENT" | "PAYOUT";
  amount?: string;
  currencyCode?: string;
  methodCode?: string;
  methodName?: string;
  occurredAt?: string;
  createdAt?: string;
  reference?: string | null;
  note?: string | null;
  receiptStorageKey?: string | null;
  partnerCompanyName?: string | null;
  recordedByName?: string | null;
  bookingOfficialReference?: string | null;
  bookingLeadGuestName?: string | null;
  memo?: string | null;
  signedAmount?: string;
  postedAt?: string;
  origin?: string;
  isReversed?: boolean;
  reversalId?: string | null;
  createdByName?: string | null;
  statementId?: string;
  periodStart?: string;
  periodEnd?: string;
  openingBalance?: string;
  closingBalance?: string;
  status?: string;
  preparedAt?: string;
  issuedAt?: string | null;
  acceptedAt?: string | null;
  closedAt?: string | null;
  preparedByName?: string | null;
  lineCount?: number;
  line?: {
    id: string;
    signedAmount: string;
    type: string;
    postedAt: string;
    memo?: string | null;
    bookingId?: string | null;
    bookingOfficialReference?: string | null;
    bookingLeadGuestName?: string | null;
  } | null;
  paymentDate?: string | null;
  creditedUsd?: string | null;
  methodKind?: string | null;
  receipt?: {
    id: string;
    originalFileName: string;
    mimeType: string;
    byteSize: number;
  } | null;
  payoutAmount?: string;
  payoutCurrency?: string;
  sourceAmount?: string;
  sourceCurrency?: string;
  feeAmount?: string;
  fundingSource?: string;
  destinationLabel?: string | null;
  destinationMasked?: string | null;
  attempt?: {
    id: string;
    status: string;
    externalReference?: string | null;
    occurredAt?: string | null;
    paidAmount?: string | null;
    paidCurrency?: string | null;
    receipt?: {
      id: string;
      originalFileName: string;
      mimeType: string;
      byteSize: number;
    } | null;
  } | null;
  action?: string;
  reason?: string;
  businessKey?: string;
  sourceType?: string;
  sourceId?: string;
  operationDetails?: Record<string, unknown> | null;
}>;

export type Detail = Row &
  Readonly<{
    targetContext?: {
      label: string;
      path: string;
      bookingId?: string | null;
      details?: TargetContextDetails | null;
    } | null;
    assignedToUserId?: string | null;
    correctionLedgerEntryId?: string | null;
    events: readonly Readonly<{
      id: string;
      action: string;
      fromStatus: Status | null;
      toStatus: Status;
      note: string | null;
      createdAt: string;
      actor: { name: string; role?: string | null };
    }>[];
    attachments: readonly Readonly<{
      id: string;
      originalFileName: string;
      mimeType: string;
      byteSize: number;
      visibility: "SHARED" | "INTERNAL";
      createdAt: string;
      uploadedBy: { name: string };
    }>[];
  }>;

const data = readApiData;

const targetTypes: readonly {
  type: TargetType;
  label: string;
  description: string;
  icon: typeof CalendarCheck;
}[] = [
  {
    type: "BOOKING",
    label: "Tour Booking",
    description: "Tour reservation, service date, passenger count, or tour charge",
    icon: CalendarCheck,
  },
  {
    type: "STATEMENT",
    label: "Monthly Statement",
    description: "Monthly settlement statement or closing balance",
    icon: FileSpreadsheet,
  },
  {
    type: "STATEMENT_LINE",
    label: "Statement Line Item",
    description: "Specific transaction item or charge on a monthly statement",
    icon: FileText,
  },
  {
    type: "COLLECTION",
    label: "Customer Collection",
    description: "On-site cash collection received from tour guests",
    icon: CreditCard,
  },
  {
    type: "PAYMENT",
    label: "Bank Wire Payment",
    description: "Direct bank transfer or settlement payment",
    icon: CreditCard,
  },
  {
    type: "PAYOUT",
    label: "Settlement Payout",
    description: "Direct bank wire payout to partner",
    icon: CreditCard,
  },
  {
    type: "WALLET_TOP_UP",
    label: "Wallet Deposit",
    description: "Wallet deposit request or top-up confirmation",
    icon: CreditCard,
  },
  {
    type: "WALLET_OPERATION",
    label: "Wallet Transaction",
    description: "Wallet balance transfer, credit, or debit movement",
    icon: CreditCard,
  },
  {
    type: "WALLET_PAYOUT",
    label: "Wallet Withdrawal",
    description: "Wallet payout request to verified bank account",
    icon: CreditCard,
  },
  {
    type: "ADJUSTMENT",
    label: "Ledger Adjustment",
    description: "Manual financial credit, debit, or correction",
    icon: Layers,
  },
];



function statusBadge(status: Status, mode: "platform" | "partner" = "platform") {
  switch (status) {
    case "OPEN":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-2.5 py-0.5 text-xs font-semibold text-amber-700 dark:text-amber-400 border border-amber-500/20">
          <StatusBeacon status="amber" size="sm" ping />
          <T source={"Open"} />
        </span>
      );
    case "UNDER_REVIEW":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-500/10 px-2.5 py-0.5 text-xs font-semibold text-blue-700 dark:text-blue-400 border border-blue-500/20">
          <Clock className="size-3 text-blue-500" />
          <T source={"Under Review"} />
        </span>
      );
    case "WAITING_FOR_PARTNER":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-purple-500/10 px-2.5 py-0.5 text-xs font-semibold text-purple-700 dark:text-purple-400 border border-purple-500/20">
          <Send className="size-3 text-purple-500" />
          <T source={mode === "partner" ? "Action Required" : "Awaiting Partner"} />
        </span>
      );
    case "RESOLVED":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
          <CheckCircle2 className="size-3 text-emerald-500" />
          <T source={"Resolved"} />
        </span>
      );
    case "REJECTED":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/10 px-2.5 py-0.5 text-xs font-semibold text-rose-700 dark:text-rose-400 border border-rose-500/20">
          <XCircle className="size-3 text-rose-500" />
          <T source={"Declined"} />
        </span>
      );
  }
}

function targetTypeIcon(type: TargetType) {
  switch (type) {
    case "BOOKING":
      return <CalendarCheck className="size-3.5 text-blue-500" />;
    case "STATEMENT":
    case "STATEMENT_LINE":
      return <FileSpreadsheet className="size-3.5 text-purple-500" />;
    case "COLLECTION":
    case "PAYMENT":
    case "PAYOUT":
      return <CreditCard className="size-3.5 text-emerald-500" />;
    case "WALLET_TOP_UP":
    case "WALLET_OPERATION":
    case "WALLET_PAYOUT":
      return <Wallet className="size-3.5 text-teal-500" />;
    case "ADJUSTMENT":
      return <Layers className="size-3.5 text-amber-500" />;
    default:
      return <Ticket className="size-3.5 text-muted-foreground" />;
  }
}

function formatShortDate(value: string, locale = currentUiLocale()): string {
  try {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return "—";
    return uiDateTimeFormat(locale, { day: "2-digit", month: "short", timeZone: "UTC" }).format(d);
  } catch {
    return "—";
  }
}

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDisputeMoney(locale: string, amount: string | number | null | undefined, currency = "USD"): string {
  if (amount === null || amount === undefined || amount === "") return "—";
  const num = typeof amount === "number" ? amount : parseFloat(amount);
  if (isNaN(num)) return `${amount} ${currency}`;
  return `${uiNumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(num)} ${currency}`;
}

function formatTargetDate(value: string | null | undefined, includeTime = false): string {
  if (!value) return "—";
  try {
    const d = new Date(value);
    if (isNaN(d.getTime())) return value;
    return uiDateTimeFormat(currentUiLocale(), includeTime ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium" }).format(d);
  } catch {
    return value;
  }
}

export function DisputeWorkspace({
  mode, initialList,
}: Readonly<{
  mode: "platform" | "partner";
  initialList?: InitialDisputeList | null;
}>) {
  const translateUi = useT();
  const { locale } = useLocalization();
  const formatMoneyValue = (amount: string | number | null | undefined, currency?: string) => formatDisputeMoney(locale, amount, currency);
  const base = `/api/${mode}/disputes`;
  const searchParams = useSearchParams();
  const queryDisputeId = searchParams.get("id") || searchParams.get("disputeId");
  const queryPartnerId = searchParams.get("partnerId") || searchParams.get("partnerCompanyId");

  const initialListRef = useRef(initialList);
  const [rows, setRows] = useState<readonly Row[]>(initialList?.page.items ?? []);
  const [nextCursor, setNextCursor] = useState<string | null>(initialList?.page.nextCursor ?? null);
  const [totalRows, setTotalRows] = useState(initialList?.page.total ?? 0);
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>(initialList?.page.byStatus ?? {});
  const [selectedId, setSelectedId] = useState<string | null>(queryDisputeId || null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loadingList, setLoadingList] = useState(!initialList);
  const [listFailure, setListFailure] = useState<{ url: string; message: string } | null>(null);
  const [loadedListUrl, setLoadedListUrl] = useState(initialList?.url ?? "");
  const [listRevision, setListRevision] = useState(0);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Platform Partner Scope
  const [partnerId, setPartnerId] = useState(queryPartnerId ?? "");
  const [partnerSearchQuery, setPartnerSearchQuery] = useState("");
  const [partnerSelectorOpen, setPartnerSelectorOpen] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [partnerStatusFilter, setPartnerStatusFilter] = useState<
    "ALL" | "ACTIVE" | "PENDING_REVIEW" | "SUSPENDED"
  >("ALL");

  const partnerLookup = usePagedLookup<PartnerCompany>(
    `/api/platform/partners/lookup?status=${partnerStatusFilter}`,
    partnerSearchQuery,
    partnerId,
    mode === "platform" && Boolean(partnerId || partnerSelectorOpen || isCreateOpen), 50, false
  );

  // Filters & Search
  const [searchQuery, setSearchQuery] = useState("");
  const searchTerm = searchQuery.trim();
  const [searchReset, setSearchReset] = useState(0);
  function resetSearch() {
    setSearchQuery("");
    setSearchReset((value) => value + 1);
  }
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [typeFilter, setTypeFilter] = useState<string>("ALL");
  const requestSequence = useRef(0);
  const detailSequence = useRef(0);
  const initialUrlHandled = useRef(false);

  // Detail Sub-Tab: "claim" | "evidence" | "timeline" | "chat"
  const [detailTab, setDetailTab] = useState<"claim" | "evidence" | "timeline" | "chat">("claim");
  useEffect(()=>{if(searchParams.get("messageId"))setDetailTab("chat");},[searchParams]);

  useEffect(() => {
    if (queryDisputeId && queryDisputeId !== selectedId) {
      const sequence = ++detailSequence.current;
      let active = true;
      setSelectedId(queryDisputeId);
      setDetail(null);
      setLoadingDetail(true);
      void fetch(`${base}/${encodeURIComponent(queryDisputeId)}`, {
        cache: "no-store",
      })
        .then(data<Detail>)
        .then((item) => {
          if (!active || sequence !== detailSequence.current) return;
          setDetail(item);
          setRows((prev) => (prev.some((r) => r.id === item.id) ? prev : [item, ...prev]));
        })
        .catch((cause: unknown) => {
          if (active && sequence === detailSequence.current)
            setError(requestErrorMessage(cause, "Unable to load dispute details."));
        })
        .finally(() => {
          if (active && sequence === detailSequence.current) setLoadingDetail(false);
        });
      return () => {
        active = false;
      };
    }
  }, [base, queryDisputeId]);

  const filterKey = `${partnerId}:${statusFilter}:${typeFilter}:${searchTerm}`;

  // Create Modal State
  const [targetType, setTargetType] = useState<TargetType>("BOOKING");
  const canResolveCases = useCan("disputes.resolve"), canEditCases = useCan("disputes.edit");
  const openRequest = useRef(new PendingFinancialRequest());
  const actionRequest = useRef(new PendingFinancialRequest());
  const [targetId, setTargetId] = useState("");
  const [targetOptions, setTargetOptions] = useState<{ id: string; label: string }[]>([]);
  const [targetsLoading, setTargetsLoading] = useState(false);
  const uploadIdentity = useRef<{ file: File; id: string; caseId: string; visibility: string } | null>(null);
  const [subject, setSubject] = useState("");
  const [reason, setReason] = useState("");

  // Transition & Upload
  const [attachment, setAttachment] = useState<File | null>(null);
  const [preparingAttachment, setPreparingAttachment] = useState(false);
  const [attachmentProgress, setAttachmentProgress] = useState<number | null>(null);
  const [attachmentVisibility, setAttachmentVisibility] = useState<"SHARED" | "INTERNAL">("SHARED");
  const [attachmentInputKey, setAttachmentInputKey] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [viewingRecordModal, setViewingRecordModal] = useState(false);
  const [previewReceipt, setPreviewReceipt] = useState<ReceiptPreviewInfo | null>(null);
  const [showLinkedBookingManifest, setShowLinkedBookingManifest] = useState(false);

  const pagination = useCursorPagination(JSON.stringify([base, filterKey]), disputePageSize);
  const listRequestUrl = disputeListUrl(mode, { limit: pagination.size, cursor: pagination.cursor,
    partnerId, status: statusFilter, type: typeFilter, search: searchTerm });
  const currentListUrl = useRef(listRequestUrl);
  currentListUrl.current = listRequestUrl;
  const listError = listFailure?.url === listRequestUrl ? listFailure.message : null;

  async function reload(preferredId?: string) {
    setError(null);
    const url = listRequestUrl;
    const priorDetailSequence = detailSequence.current;
    try {
      const loaded = await fetch(url, { cache: "no-store" }).then(data<DisputePage>);
      if (currentListUrl.current !== url) return false;
      setRows(loaded.items);
      setLoadedListUrl(url);
      setListFailure(null);
      setNextCursor(loaded.nextCursor);
      setTotalRows(loaded.total);
      setStatusCounts(loaded.byStatus);
      const nextId = preferredId ?? selectedId;
      if (nextId) {
        const next = await fetch(`${base}/${encodeURIComponent(nextId)}`, {
            cache: "no-store",
          }).then(data<Detail>);
        if (detailSequence.current === priorDetailSequence) setDetail(next);
      }
      return true;
    } catch (cause) {
      setError(requestErrorMessage(cause, "Unable to reload disputes."));
      setDetail(null);
      return false;
    }
  }

  // Silent Smart-Sync: periodic background reconciliation without UI flashing or input disruption
  const isSyncingRef = useRef(false);
  const [isSyncing, setIsSyncing] = useState(false);

  const silentReconcile = useCallback(async () => {
    if (typeof document === "undefined" || document.visibilityState !== "visible") return;
    if (isCreateOpen || busy || loadingList) return;
    if (mode === "platform" && !partnerId) return;
    if (isSyncingRef.current) return;

    isSyncingRef.current = true;
    setIsSyncing(true);
    const url = listRequestUrl;
    const sequence = requestSequence.current;
    const selectedSequence = detailSequence.current;

    try {
      const loaded = await fetch(url, { cache: "no-store" }).then(data<DisputePage>);
      if (currentListUrl.current !== url || requestSequence.current !== sequence) return;
      setLoadedListUrl(url);
      setListFailure(null);
      setRows((prev) => {
        const prevStr = JSON.stringify(prev);
        const nextStr = JSON.stringify(loaded.items);
        return prevStr !== nextStr ? loaded.items : prev;
      });
      setNextCursor(loaded.nextCursor);
      setTotalRows(loaded.total);
      setStatusCounts(loaded.byStatus);
      if (selectedId) {
        const nextDetail = await fetch(`${base}/${encodeURIComponent(selectedId)}`, {
          cache: "no-store",
        }).then(data<Detail>).catch(() => null);
        if (nextDetail && selectedSequence === detailSequence.current) {
          setDetail((prev) => {
            const prevStr = JSON.stringify(prev);
            const nextStr = JSON.stringify(nextDetail);
            return prevStr !== nextStr ? nextDetail : prev;
          });
        }
      }
    } catch (cause) {
      if (currentListUrl.current === url && requestSequence.current === sequence)
        setListFailure({ url, message: requestErrorMessage(cause, "Unable to load disputes.") });
    } finally {
      isSyncingRef.current = false;
      setIsSyncing(false);
    }
  }, [base, mode, partnerId, isCreateOpen, busy, loadingList, selectedId, listRequestUrl]);

  useEffect(() => {
    const handleFocus = () => {
      void silentReconcile();
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void silentReconcile();
      }
    };
    const handleSync = () => {
      void silentReconcile();
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("finance:updated", handleSync);

    return () => {
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("finance:updated", handleSync);
    };
  }, [silentReconcile]);

  useEffect(() => {
    let active = true;
    const sequence = ++requestSequence.current;
    const selectedSequence = ++detailSequence.current;
    const firstRun = !initialUrlHandled.current;
    initialUrlHandled.current = true;
    const query = new URLSearchParams(window.location.search);
    const hintedType = firstRun ? searchParams.get("targetType") || query.get("targetType") : null;
    const hintedId = firstRun ? searchParams.get("targetId") || query.get("targetId") : null;
    const hintedDisputeId = firstRun
      ? queryDisputeId || query.get("id") || query.get("disputeId")
      : null;

    if (hintedType && targetTypes.some((t) => t.type === hintedType)) {
      setTargetType(hintedType as TargetType);
    }
    if (hintedId) {
      setTargetId(hintedId);
      setIsCreateOpen(true);
    }

    const url = listRequestUrl;
    const initial = initialListRef.current;
    const seeded = listRevision === 0 && initial?.url === url ? initial.page : null;
    if (!seeded) initialListRef.current = null;
    setLoadingList(!seeded);
    const controller = new AbortController();
    setListFailure(null);
    const request = seeded ? Promise.resolve(seeded) : fetch(url, { cache: "no-store", signal: controller.signal }).then(data<DisputePage>);
    request
      .then(async (loaded) => {
        if (!active || sequence !== requestSequence.current) return;
        setRows(loaded.items);
        setLoadedListUrl(url);
        setNextCursor(loaded.nextCursor);
        setTotalRows(loaded.total);
        setStatusCounts(loaded.byStatus);
        const toSelect = queryDisputeId ?? hintedDisputeId ?? null;
        if (toSelect && selectedSequence === detailSequence.current) {
          setSelectedId(toSelect);
          setLoadingDetail(true);
          const selected = await fetch(`${base}/${encodeURIComponent(toSelect)}`, {
            cache: "no-store", signal: controller.signal,
          }).then(data<Detail>).catch((cause: unknown) => {
            if (active && selectedSequence === detailSequence.current)
              setError(requestErrorMessage(cause, "Unable to load dispute details."));
            return null;
          });
          if (
            selected &&
            active &&
            sequence === requestSequence.current &&
            selectedSequence === detailSequence.current
          ) {
            setDetail(selected);
            setRows((prev) => (prev.some((r) => r.id === selected.id) ? prev : [selected, ...prev]));
          }
        }
      })
      .catch((cause: unknown) => {
        if (active && sequence === requestSequence.current) {
          setListFailure({ url, message: requestErrorMessage(cause, "Unable to load disputes.") });
        }
      })
      .finally(() => {
        if (active && sequence === requestSequence.current) {
          setLoadingList(false);
          if (selectedSequence === detailSequence.current) setLoadingDetail(false);
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [base, listRequestUrl, listRevision]);

  async function select(id: string, pushHistory = true) {
    if (busy) return;
    const sequence = ++detailSequence.current;
    setSelectedId(id);
    setDetail(null);
    setLoadingDetail(true);
    setError(null);
    if (pushHistory && typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("disputeId", id);
      window.history.pushState({ disputeId: id }, "", url.toString());
    }
    try {
      const result = await fetch(`${base}/${encodeURIComponent(id)}`, {
        cache: "no-store",
      }).then(data<Detail>);
      if (sequence === detailSequence.current) setDetail(result);
    } catch (cause) {
      if (sequence === detailSequence.current)
        setError(requestErrorMessage(cause, "Unable to load dispute details."));
    } finally {
      if (sequence === detailSequence.current) setLoadingDetail(false);
    }
  }

  const handleBackToList = useCallback(() => {
    setSelectedId(null);
    setDetail(null);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.delete("disputeId");
      url.searchParams.delete("id");
      window.history.pushState({ disputeId: null }, "", url.toString());
    }
  }, []);

  const handleSelectPartner = useCallback((id: string) => {
    setPartnerId(id);
    setSelectedId(null);
    setDetail(null);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (id) {
        url.searchParams.set("partnerCompanyId", id);
      } else {
        url.searchParams.delete("partnerCompanyId");
        url.searchParams.delete("partnerId");
      }
      url.searchParams.delete("disputeId");
      url.searchParams.delete("id");
      window.history.pushState({ partnerId: id }, "", url.toString());
    }
  }, []);

  const handleClearPartner = useCallback(() => {
    handleSelectPartner("");
  }, [handleSelectPartner]);

  useEffect(() => {
    const handlePopState = () => {
      if (typeof window === "undefined") return;
      const currentParams = new URLSearchParams(window.location.search);
      const pId = currentParams.get("partnerCompanyId") || currentParams.get("partnerId") || "";
      const dId = currentParams.get("disputeId") || currentParams.get("id");

      if (mode === "platform") {
        setPartnerId(pId);
      }

      if (dId) {
        if (selectedId !== dId) {
          void select(dId, false);
        }
      } else {
        setSelectedId(null);
        setDetail(null);
      }
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [mode, selectedId]);

  async function handleOpenDispute(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!targetId.trim() || subject.trim().length < 3 || reason.trim().length < 10) return;

    setBusy(true);
    setError(null);
    try {
      const created = await fetch(base, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(openRequest.current.prepare(base, {
          targetType, targetId: targetId.trim(), subject: subject.trim(), reason: reason.trim(),
        })),
      }).then(data<Row>);

      openRequest.current.clear();
      setSubject("");
      setReason("");
      setIsCreateOpen(false);
      await refreshAfterSave(() => reload(created.id));
      setSelectedId(created.id);
      toast.success(
        translateUi("Dispute registered successfully and linked to the target record.")
      );
    } catch (cause) {
      const msg = requestErrorMessage(cause, "Unable to open dispute.");
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  async function transition(action: Action, actionNote: string, metadata?: { resolutionType?: "NO_CORRECTION_NEEDED" | "CORRECTION_LINKED" | "EXTERNAL_ACTION_PENDING" | undefined; correctionLedgerEntryId?: string | undefined }) {
    if (!selectedId) return;
    const selectedAction = allowedActions.includes(action) ? action : allowedActions[0];
    if (!selectedAction) return;

    setBusy(true);
    setError(null);
    try {
      await fetch(`${base}/${encodeURIComponent(selectedId)}/actions`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(actionRequest.current.prepare(`${base}/${selectedId}`, {
          action: selectedAction,
          note: actionNote.trim(),
          ...(metadata?.resolutionType ? { resolutionType: metadata.resolutionType } : {}),
          ...(metadata?.correctionLedgerEntryId ? { correctionLedgerEntryId: metadata.correctionLedgerEntryId } : {}),
        })),
      }).then(data<unknown>);

      actionRequest.current.clear();
      await refreshAfterSave(() => reload(selectedId));
      toast.success(translateUi("Dispute status updated with an audited timeline event."));
      return true;
    } catch (cause) {
      const msg = requestErrorMessage(cause, "Unable to update dispute status.");
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  useEffect(()=>{ if(!isCreateOpen || !targetId || partnerId || mode!=="platform")return; const abort=new AbortController();void fetch(`${base}/target-context?type=${targetType}&id=${targetId}`,{signal:abort.signal}).then(data<{partnerCompanyId:string}>).then(c=>setPartnerId(c.partnerCompanyId)).catch(cause=>{if(!abort.signal.aborted)setError(requestErrorMessage(cause,"Target records could not be loaded."));});return()=>abort.abort(); },[base,isCreateOpen,targetId,targetType,partnerId,mode]);
  useEffect(() => {
    if (!isCreateOpen || mode === "platform" && !partnerId) { setTargetOptions([]); return; }
    const abort = new AbortController(); setTargetsLoading(true);
    const query = new URLSearchParams({ type: targetType, search: targetId }); if (partnerId) query.set("partnerCompanyId",partnerId);
    void fetch(`${base}/targets?${query}`, { signal: abort.signal }).then(data<{ id: string; label: string }[]>).then(setTargetOptions).catch(cause=>{ if(!abort.signal.aborted) setError(requestErrorMessage(cause,"Target records could not be loaded.")); }).finally(()=>{if(!abort.signal.aborted)setTargetsLoading(false);});
    return ()=>abort.abort();
  }, [base,isCreateOpen,mode,partnerId,targetType,targetId]);

  async function upload() {
    if (!selectedId || !attachment || preparingAttachment || busy) return;
    setBusy(true);
    setError(null);
    setAttachmentProgress(0);
    try {
      const visibility = mode === "partner" ? "SHARED" : attachmentVisibility;
      if (!uploadIdentity.current || uploadIdentity.current.file !== attachment || uploadIdentity.current.caseId !== selectedId || uploadIdentity.current.visibility !== visibility) uploadIdentity.current = { file: attachment, id: crypto.randomUUID(), caseId: selectedId, visibility };
      await fetch(`${base}/${encodeURIComponent(selectedId)}/attachments`, {
        method: "POST",
        headers: {
          "content-type": attachment.type,
          "x-file-name": encodeURIComponent(attachment.name),
          "x-visibility": visibility,
          "x-upload-request-id": uploadIdentity.current.id,
        },
        body: attachment,
        onUploadProgress: setAttachmentProgress,
      }).then(data<unknown>);

      setAttachment(null); uploadIdentity.current = null;
      if (fileInputRef.current) fileInputRef.current.value = "";
      setAttachmentInputKey((value) => value + 1);
      await refreshAfterSave(() => reload(selectedId));
      toast.success(translateUi("Document uploaded successfully."));
    } catch (cause) {
      const msg = requestErrorMessage(cause, "Unable to upload attachment.");
      toast.error(msg);
    } finally {
      setAttachmentProgress(null);
      setBusy(false);
    }
  }


  const actionsForState: readonly Action[] = !detail
    ? []
    : mode === "partner"
    ? detail.status === "WAITING_FOR_PARTNER"
      ? ["RESPOND", "ESCALATE"]
      : ["ESCALATE"]
    : detail.status === "OPEN"
    ? ["REVIEW", "REQUEST_PARTNER", "RESOLVE", "REJECT", "ESCALATE"]
    : detail.status === "UNDER_REVIEW"
    ? ["REQUEST_PARTNER", "RESOLVE", "REJECT", "ESCALATE"]
    : ["RESOLVED", "REJECTED"].includes(detail.status) ? ["REOPEN", "ESCALATE"] : ["ESCALATE"];

  const allowedActions = actionsForState.filter(action => ["ESCALATE","RESPOND"].includes(action) ? (mode === "platform" && action === "ESCALATE" ? canResolveCases : canEditCases) : canResolveCases);

  // Filtered partners in combobox
  const filteredPartners = partnerLookup.items;

  // Selected partner info
  const selectedPartner = useMemo(
    () => (partnerLookup.selected?.id === partnerId ? partnerLookup.selected : partnerLookup.items.find((p) => p.id === partnerId)) ?? null,
    [partnerLookup.items, partnerId, partnerLookup.selected]
  );

  // Filtered rows
  const filteredRows = useStableRecords(loadedListUrl === listRequestUrl ? rows : []);

  const counts = useMemo(() => {
    return {
      all: totalRows,
      open: statusCounts["OPEN"] ?? 0,
      review: statusCounts["UNDER_REVIEW"] ?? 0,
      waiting: statusCounts["WAITING_FOR_PARTNER"] ?? 0,
      resolved: statusCounts["RESOLVED"] ?? 0,
      rejected: statusCounts["REJECTED"] ?? 0,
    };
  }, [totalRows, statusCounts]);

  return (
    <div className="dispute-workspace min-w-0 max-w-full space-y-6 pb-12">
      {(mode === "platform" || selectedId) && (
        <h1 className="sr-only">{mode === "platform" ? <T source="Disputes" /> : <T source="Inquiries & Disputes" />}</h1>
      )}
      {/* 1. Partner view: the shared page header, with New Inquiry on the right (List View Only) */}
      {!selectedId && mode === "partner" && (
        <PageHeader
          eyebrow={translateUi("Partner Portal")}
          title={translateUi("Inquiries & Disputes")}
          description={translateUi("Track and resolve booking issues, charges, and payment questions")}
          actions={
            <Button
              permission="disputes.create"
              type="button"
              onClick={() => setIsCreateOpen(true)}
              className="h-9 px-4 gap-1.5 text-xs font-bold"
            >
              <Plus className="size-3.5" />
              <span><T source={"New Inquiry"} /></span>
            </Button>
          }
        />
      )}

      {/* 1. Unified Scope & Actions Header Card (Admin, List View Only) */}
      {!selectedId && mode === "platform" && (
        <div className="rounded-2xl sm:rounded-3xl border border-border/80 bg-card p-4 sm:p-5 shadow-2xs">
        {/* Top Control Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            {mode === "platform" ? (
              <>
                <div className="flex items-center gap-2">
                  <div className="grid size-8 place-items-center rounded-xl bg-primary/10 text-primary font-bold">
                    <ShieldAlert className="size-4" />
                  </div>
                  <span className="text-xs font-bold text-foreground">
                    <T source="Partner Scope:" />
                  </span>
                </div>

            {/* Scope Combobox Popover */}
            <Popover.Root
              open={partnerSelectorOpen}
              onOpenChange={setPartnerSelectorOpen}
            >
              <Popover.Trigger asChild>
                <button
                  type="button"
                  className={cn(
                    "inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold transition cursor-pointer shadow-2xs select-none",
                    partnerId && selectedPartner
                      ? "border-primary/40 bg-primary/5 hover:bg-primary/10 text-foreground"
                      : "border-border bg-background hover:bg-muted text-foreground"
                  )}
                >
                  {partnerId && selectedPartner ? (
                    <>
                      <div className="grid size-5 place-items-center rounded-md bg-primary/10 text-primary font-bold text-[11px] shrink-0">
                        {selectedPartner.displayName
                          ? selectedPartner.displayName[0]?.toUpperCase()
                          : selectedPartner.legalName[0]?.toUpperCase()}
                      </div>
                      <span className="font-bold max-w-[180px] sm:max-w-[240px] truncate">
                        {selectedPartner.displayName || selectedPartner.legalName}
                      </span>
                      {selectedPartner.status && (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                          <LocalizedCode value={selectedPartner.status} />
                        </span>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="grid size-5 place-items-center rounded-md bg-muted text-muted-foreground font-bold shrink-0">
                        <Globe className="size-3" />
                      </div>
                      <span className="font-bold text-muted-foreground">
                        <T source="All Agency Partners" />
                      </span>
                    </>
                  )}
                  <ChevronsUpDown className="size-3.5 text-muted-foreground ms-1 shrink-0" />
                </button>
              </Popover.Trigger>

              <Popover.Portal>
                <Popover.Content
                  align="start"
                  sideOffset={6}
                  collisionPadding={12}
                  className="z-50 w-[350px] sm:w-[430px] max-w-[calc(100vw-1.5rem)] rounded-2xl border border-border bg-popover p-2.5 text-popover-foreground shadow-2xl outline-none motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0 motion-safe:data-[state=open]:zoom-in-95"
                >
                  <div className="space-y-2">
                    {/* Search Input */}
                    <div className="relative">
                      <Search className="absolute start-3 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
                      <Input
                        value={partnerSearchQuery}
                        onChange={(e) => setPartnerSearchQuery(e.target.value)}
                        placeholder={translateUi(
                          "Search partner by name or ID…"
                        )}
                        className="ps-8.5 h-8.5 text-xs bg-background"
                        autoFocus
                      />
                      {partnerSearchQuery && (
                        <button
                          type="button"
                          onClick={() => setPartnerSearchQuery("")}
                          className="absolute end-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                        >
                          <X className="size-3" />
                        </button>
                      )}
                    </div>

                    {/* Filter Chips */}
                    <div className="flex items-center gap-1.5 px-0.5">
                      {(
                        ["ALL", "ACTIVE", "PENDING_REVIEW", "SUSPENDED"] as const
                      ).map((filter) => (
                        <button
                          key={filter}
                          type="button"
                          onClick={() => setPartnerStatusFilter(filter)}
                          className={cn(
                            "px-2 py-0.5 rounded-lg text-[10px] font-semibold transition cursor-pointer",
                            partnerStatusFilter === filter
                              ? "fp-selected-control font-bold shadow-xs"
                              : "bg-muted/70 text-muted-foreground hover:text-foreground hover:bg-muted"
                          )}
                        >
                          {filter === "ALL" && <T source="All" />}
                          {filter === "ACTIVE" && <T source="Active" />}
                          {filter === "PENDING_REVIEW" && <T source="Review" />}
                          {filter === "SUSPENDED" && <T source="Suspended" />}
                        </button>
                      ))}
                    </div>

                    {/* Partner List */}
                    <div className="max-h-60 overflow-y-auto space-y-1 pe-1">
                      {/* Option to clear filter and show all partners */}
                      <button
                        type="button"
                        onClick={() => {
                          handleClearPartner();
                          setPartnerSelectorOpen(false);
                        }}
                        className={cn(
                          "w-full flex items-center justify-between p-2 rounded-xl text-start transition cursor-pointer",
                          !partnerId
                            ? "bg-primary/10 border border-primary/20 text-primary font-bold"
                            : "hover:bg-muted text-foreground"
                        )}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="grid size-7 place-items-center rounded-lg bg-muted text-muted-foreground shrink-0 font-bold text-[11px]">
                            <Globe className="size-3.5" />
                          </div>
                          <div>
                            <p className="text-xs font-semibold">
                              <T source="All Travel Agency Partners" />
                            </p>
                            <p className="text-[10px] text-muted-foreground">
                              <T source="Platform-wide dispute queue" />
                            </p>
                          </div>
                        </div>
                        {!partnerId && (
                          <Check className="size-3.5 text-primary ms-1" />
                        )}
                      </button>

                      {filteredPartners.length === 0 ? (
                        <div className="py-6 text-center text-xs text-muted-foreground">
                          <T source="No travel agencies match your search." />
                        </div>
                      ) : (
                        filteredPartners.map((p) => {
                          const isSelected = p.id === partnerId;
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => {
                                handleSelectPartner(p.id);
                                setPartnerSelectorOpen(false);
                              }}
                              className={cn(
                                "w-full flex items-center justify-between p-2 rounded-xl text-start transition cursor-pointer",
                                isSelected
                                  ? "bg-primary/10 border border-primary/20 text-primary font-bold"
                                  : "hover:bg-muted text-foreground"
                              )}
                            >
                              <div className="flex items-center gap-2.5 min-w-0 pe-2">
                                <div className="grid size-7 place-items-center rounded-lg bg-muted text-muted-foreground shrink-0 font-bold text-[11px]">
                                  {p.displayName
                                    ? p.displayName[0]?.toUpperCase()
                                    : p.legalName[0]?.toUpperCase()}
                                </div>
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold truncate">
                                    {p.displayName || p.legalName}
                                  </p>
                                  <p className="text-[10px] text-muted-foreground truncate">
                                    {p.legalName}
                                  </p>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                {p.status && (
                                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                                    <LocalizedCode value={p.status} />
                                  </span>
                                )}
                                {isSelected && (
                                  <Check className="size-3.5 text-primary ms-1" />
                                )}
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>

            {/* Quick Actions if Partner is Selected */}
            {partnerId && selectedPartner && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(partnerId);
                    setCopiedId(true);
                    setTimeout(() => setCopiedId(false), 2000);
                  }}
                  className="inline-flex items-center gap-1 font-mono text-[11px] bg-background px-2 py-1 rounded-lg border border-border hover:bg-muted text-muted-foreground transition cursor-pointer"
                  title={translateUi("Copy Partner ID")}
                >
                  <span>{partnerId.slice(0, 8)}…</span>
                  {copiedId ? (
                    <Check className="size-3 text-emerald-600" />
                  ) : (
                    <Copy className="size-3" />
                  )}
                </button>

                <Button
                  asChild
                  variant="outline"
                  size="sm"
                  className="h-7 text-[11px] px-2 gap-1 text-muted-foreground hover:text-foreground"
                >
                  <Link href={`/finance`}>
                    <CreditCard className="size-3" />
                    <span>
                      <T source="Ledger" />
                    </span>
                  </Link>
                </Button>

                <Button
                  asChild
                  variant="outline"
                  size="sm"
                  className="h-7 text-[11px] px-2 gap-1 text-muted-foreground hover:text-foreground"
                >
                  <Link href={`/statements`}>
                    <FileSpreadsheet className="size-3" />
                    <span>
                      <T source="Statements" />
                    </span>
                  </Link>
                </Button>

                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleClearPartner}
                  className="h-7 text-[11px] px-2 gap-1 text-muted-foreground hover:text-foreground"
                >
                  <Undo2 className="size-3" />
                  <span>
                    <T source="Show All Partners" />
                  </span>
                </Button>
              </div>
            )}
              </>
            ) : (
              <div className="flex items-center gap-3">
                <div className="grid size-9 place-items-center rounded-xl bg-[#d4af37]/15 text-[#856313] dark:text-[#e6c55a] font-bold">
                  <ShieldAlert className="size-4.5" />
                </div>
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-foreground">
                    {mode === "partner" ? (
                      <T source="Inquiries & Disputes" />
                    ) : (
                      <T source="Disputes & Inquiries" />
                    )}
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    <T source="Track and resolve booking issues, charges, and payment questions" />
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Right Action: Open New Dispute */}
          <div className="flex items-center gap-2 shrink-0">
            <Button
              permission="disputes.create"
              type="button"
              size="sm"
              onClick={() => setIsCreateOpen(true)}
              className="h-8.5 px-3.5 gap-1.5 text-xs font-bold shadow-xs bg-[#d4af37] text-[#0b1329] hover:bg-[#e6c55a] border-0 cursor-pointer"
            >
              <Plus className="size-3.5" />
              <span>
                <T source={"New Case"} />
              </span>
            </Button>
          </div>
        </div>
      </div>
    )}

      {/* Alerts */}
      {error && (
        <FormAlert
          variant="error"
          message={error}
          onDismiss={() => setError(null)}
        />
      )}

      {/* 2. Dispute Workspace: Modern Detail View or Modern List Table */}
      {Boolean(selectedId) ? (
        <div className="space-y-4">
          {/* Back to All Disputes Button (shown during loading or when no partner card) */}
          {(loadingDetail || !detail || !detail.partnerCompany) && (
            <div className="flex items-center justify-between pb-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleBackToList}
                className="h-8.5 px-3 text-xs font-semibold gap-1.5 rounded-xl border-border/80 hover:bg-muted shadow-2xs transition cursor-pointer"
              >
                <ArrowLeft className="size-3.5" />
                <span><T source="Back" /></span>
              </Button>
            </div>
          )}

          {loadingDetail ? (
            <div className="space-y-4 animate-in fade-in duration-300" role="status" aria-label={translateUi("Loading dispute details…")}>
              <Card className="rounded-2xl sm:rounded-3xl border-border/80 shadow-2xs overflow-hidden">
                <div className="p-4 sm:p-6 space-y-3 border-b border-border/60">
                  <div className="flex items-center gap-2">
                    <Skeleton className="h-5 w-24 rounded-md" />
                    <Skeleton className="h-5 w-16 rounded-full" />
                  </div>
                  <Skeleton className="h-5 w-60 rounded-md" />
                </div>
                <div className="p-4 sm:p-6 space-y-4">
                  <Skeleton className="h-16 w-full rounded-2xl" />
                  <Skeleton className="h-28 w-full rounded-2xl" />
                </div>
              </Card>
            </div>
          ) : !detail ? (
            <Card className="rounded-2xl sm:rounded-3xl border-border/80 py-12 text-center text-xs text-muted-foreground">
              <CardContent>
                <p>
                  <T source={"Dispute file could not be retrieved."} />
                </p>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-4 sm:space-y-5">
              {/* 1. Partner Card: Back Button, Name (clickable) & Quick Links */}
              {detail.partnerCompany && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 sm:p-4 rounded-2xl border border-border/80 bg-card shadow-2xs">
                  <div className="flex items-center justify-between gap-2.5 sm:gap-3 min-w-0 w-full sm:w-auto">
                    <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleBackToList}
                        className="h-8.5 px-3 text-xs font-semibold gap-1.5 rounded-xl border-border/80 hover:bg-muted shadow-2xs transition cursor-pointer shrink-0"
                      >
                        <ArrowLeft className="size-3.5" />
                        <span><T source="Back" /></span>
                      </Button>

                      <div className="h-5 w-px bg-border/70 shrink-0 hidden sm:block" />

                      <div className="grid size-9 sm:size-10 place-items-center rounded-xl bg-primary/10 text-primary font-bold text-sm border border-primary/20 shrink-0 shadow-2xs">
                        {detail.partnerCompany.displayName?.[0]?.toUpperCase() ||
                          detail.partnerCompany.legalName?.[0]?.toUpperCase() ||
                          translateUi("P")}
                      </div>
                      <Link
                        href={mode === "partner" ? "/partner" : `/partners/${encodeURIComponent(detail.partnerCompanyId)}`}
                        className="text-sm sm:text-base font-bold text-foreground hover:text-primary transition-colors flex items-center gap-1.5 group/partner truncate"
                        title={translateUi("View partner details")}
                      >
                        <span className="truncate">{detail.partnerCompany.displayName || detail.partnerCompany.legalName}</span>
                        <ArrowUpRight className="size-3.5 opacity-60 group-hover/partner:opacity-100 group-hover/partner:translate-x-0.5 group-hover/partner:-translate-y-0.5 transition-all text-primary shrink-0" />
                      </Link>
                    </div>

                    {/* Mobile-only: New Case / Inquiry placed at top row right */}
                    <Button
                      permission="disputes.create"
                      type="button"
                      size="sm"
                      onClick={() => setIsCreateOpen(true)}
                      className="sm:hidden h-8 px-2.5 gap-1.5 text-xs font-bold shadow-xs bg-[#d4af37] text-[#0b1329] hover:bg-[#e6c55a] border-0 cursor-pointer rounded-xl shrink-0"
                    >
                      <Plus className="size-3.5" />
                      <span>
                        {mode === "partner" ? (
                          <T source={"New Inquiry"} />
                        ) : (
                          <T source={"New Case"} />
                        )}
                      </span>
                    </Button>
                  </div>

                  {/* Quick Navigation to Partner Ledger, Statements & Wallet */}
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1 w-full sm:w-auto shrink-0">
                    <Button
                      asChild
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs font-semibold gap-1.5 rounded-xl bg-background"
                    >
                      <Link href={mode === "partner" ? "/partner/financial-ledger" : `/finance?partnerId=${encodeURIComponent(detail.partnerCompanyId)}`}>
                        <CreditCard className="size-3.5" />
                        <span><T source="Ledger" /></span>
                        <ArrowRight className="size-3" />
                      </Link>
                    </Button>
                    <Button
                      asChild
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs font-semibold gap-1.5 rounded-xl bg-background"
                    >
                      <Link href={mode === "partner" ? "/partner/statements" : `/statements?partnerId=${encodeURIComponent(detail.partnerCompanyId)}`}>
                        <FileSpreadsheet className="size-3.5" />
                        <span><T source="Statements" /></span>
                      </Link>
                    </Button>
                    <Button
                      asChild
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs font-semibold gap-1.5 rounded-xl bg-background"
                    >
                      <Link href={mode === "partner" ? "/partner/wallet" : `/wallets?view=partner&partnerId=${encodeURIComponent(detail.partnerCompanyId)}`}>
                        <Wallet className="size-3.5" />
                        <span><T source="Wallet" /></span>
                      </Link>
                    </Button>

                    {/* Desktop-only: New Case / Inquiry alongside actions */}
                    <Button
                      permission="disputes.create"
                      type="button"
                      size="sm"
                      onClick={() => setIsCreateOpen(true)}
                      className="hidden sm:inline-flex h-8 px-3 gap-1.5 text-xs font-bold shadow-xs bg-[#d4af37] text-[#0b1329] hover:bg-[#e6c55a] border-0 cursor-pointer rounded-xl shrink-0"
                    >
                      <Plus className="size-3.5" />
                      <span>
                        {mode === "partner" ? (
                          <T source={"New Inquiry"} />
                        ) : (
                          <T source={"New Case"} />
                        )}
                      </span>
                    </Button>
                  </div>
                </div>
              )}

              {/* 2. Detail Navigation Tabs */}
              <nav
                aria-label={translateUi("Dispute Detail Navigation")}
                className="flex items-center justify-between gap-2 p-1 rounded-2xl border border-border bg-card shadow-2xs overflow-x-auto"
              >
                <div className="flex items-center gap-1 min-w-max">
                  <button
                    type="button"
                    onClick={() => setDetailTab("claim")}
                    className={cn(
                      "flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap cursor-pointer",
                      detailTab === "claim"
                        ? "fp-selected-control shadow-xs"
                        : "text-muted-foreground hover:bg-muted"
                    )}
                  >
                    <FileText className="size-3.5" />
                    <span>
                      <T source={"Overview"} />
                    </span>
                  </button>

                  <button
                    type="button"
                    aria-label={translateUi("Supporting Documents")}
                    onClick={() => setDetailTab("evidence")}
                    className={cn(
                      "flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap cursor-pointer",
                      detailTab === "evidence"
                        ? "fp-selected-control shadow-xs"
                        : "text-muted-foreground hover:bg-muted"
                    )}
                  >
                    <Paperclip className="size-3.5" />
                    <span>
                      <T source={"Documents"} />
                    </span>
                    {detail.attachments.length > 0 && (
                      <span className={cn(
                        "px-1.5 py-0.2 rounded-full text-[10px] font-mono",
                        detailTab === "evidence" ? "bg-background/20 text-inherit" : "bg-muted text-muted-foreground"
                      )}>
                        {detail.attachments.length}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setDetailTab("timeline")}
                    className={cn(
                      "flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap cursor-pointer",
                      detailTab === "timeline"
                        ? "fp-selected-control shadow-xs"
                        : "text-muted-foreground hover:bg-muted"
                    )}
                  >
                    <History className="size-3.5" />
                    <span>
                      <T source={"Timeline"} />
                    </span>
                    {detail.events.length > 0 && (
                      <span className={cn(
                        "px-1.5 py-0.2 rounded-full text-[10px] font-mono",
                        detailTab === "timeline" ? "bg-background/20 text-inherit" : "bg-muted text-muted-foreground"
                      )}>
                        {detail.events.length}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setDetailTab("chat")}
                    className={cn(
                      "flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap cursor-pointer",
                      detailTab === "chat"
                        ? "fp-selected-control shadow-xs"
                        : "text-muted-foreground hover:bg-muted"
                    )}
                  >
                    <MessageSquare className="size-3.5" />
                    <span>
                      <T source={"Messages"} />
                    </span>
                  </button>
                </div>

                <div className="hidden sm:flex items-center gap-2 pe-2 shrink-0">
                  <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-md bg-muted text-muted-foreground border border-border/60">
                    <T source="Case:" /> {detail.id.slice(0, 8).toUpperCase()}
                  </span>
                </div>
              </nav>

              {/* Tab 1: Overview & Resolution Action */}
              {detailTab === "claim" && (
                <div className="space-y-4 sm:space-y-5">
                  {/* Unified Dispute Details Card */}
                  <div className="rounded-2xl border border-border/80 bg-card p-4 sm:p-5 shadow-2xs space-y-4">
                    {/* Header: Badges, Title, Author & Copy Action */}
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3.5 border-b border-border/60">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge
                            variant="outline"
                            className="text-xs font-bold uppercase gap-1.5 border-border/80 bg-background px-2.5 py-0.5"
                          >
                            {targetTypeIcon(detail.targetType)}
                            <span>{localizedCode(detail.targetType, translateUi)}</span>
                          </Badge>
                          {statusBadge(detail.status, mode)}
                          <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-lg bg-primary/10 text-primary border border-primary/20">
                            <T source="Case:" /> {detail.id.slice(0, 8).toUpperCase()}
                          </span>
                        </div>

                        <h3 className="text-base sm:text-xl font-bold text-foreground leading-snug break-words">
                          {detail.subject}
                        </h3>

                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
                          <span className="inline-flex items-center gap-1 font-mono text-[11px]">
                            <Clock className="size-3 text-muted-foreground/70 shrink-0" />
                            <span>
                              {uiDateTimeFormat(currentUiLocale(), {
                                dateStyle: "medium",
                                timeStyle: "short",
                              }).format(new Date(detail.createdAt))}
                            </span>
                          </span>
                        </div>
                      </div>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          void navigator.clipboard.writeText(detail.id);
                          setCopiedId(true);
                          toast.success(translateUi("Dispute ID copied"));
                          setTimeout(() => setCopiedId(false), 2000);
                        }}
                        className="h-8 text-xs font-semibold gap-1.5 rounded-xl shrink-0 self-start sm:self-auto bg-background"
                        title={translateUi("Copy Dispute ID")}
                      >
                        {copiedId ? (
                          <Check className="size-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="size-3.5" />
                        )}
                        <span>
                          {copiedId ? <T source="Copied" /> : <T source="Copy ID" />}
                        </span>
                      </Button>
                    </div>

                    {/* Claim Statement / Details */}
                    <div className="space-y-1.5">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block">
                        <T source="Issue Description" />
                      </span>
                      <div className="text-xs sm:text-sm text-foreground leading-relaxed whitespace-pre-wrap font-normal p-3.5 rounded-xl bg-muted/20 border border-border/50">
                        {detail.reason}
                      </div>
                    </div>

                    {/* Target Record Reference Box */}
                    <div className="rounded-xl border border-border/70 bg-muted/20 p-3 sm:p-3.5 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary border border-primary/20 shrink-0">
                            {targetTypeIcon(detail.targetType)}
                          </span>
                          <div className="min-w-0">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                              <T source="Related Booking / Record" />
                            </span>
                            <button
                              type="button"
                              onClick={() => setViewingRecordModal(true)}
                              className="text-xs sm:text-sm font-bold text-foreground hover:text-primary transition-colors truncate block text-start cursor-pointer group"
                              title={translateUi("View details")}
                            >
                              <span className="group-hover:underline inline-flex flex-wrap items-center gap-1.5">
                                {detail.targetContext?.label ? (
                                  detail.targetContext.label.split(" · ").map((part, i) => (
                                    <span key={i} className="inline-flex items-center gap-1.5">
                                      {i > 0 && <span className="text-muted-foreground/60">·</span>}
                                      <bdi className="font-mono text-foreground">{part}</bdi>
                                    </span>
                                  ))
                                ) : (
                                  <span>{detail.targetType}</span>
                                )}
                              </span>
                            </button>
                          </div>
                        </div>

                        {detail.targetContext && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => setViewingRecordModal(true)}
                              className="h-8 text-xs font-semibold gap-1.5 shrink-0 rounded-xl bg-background hover:bg-muted shadow-2xs cursor-pointer"
                            >
                              <Eye className="size-3.5 text-primary" />
                              <span><T source="View details" /></span>
                            </Button>

                            <Button
                              permission={
                                detail.targetType === "BOOKING" || detail.targetType === "COLLECTION"
                                  ? "bookings.view"
                                  : detail.targetType === "STATEMENT" || detail.targetType === "STATEMENT_LINE"
                                  ? "statements.view"
                                  : detail.targetType.startsWith("WALLET_")
                                  ? "wallet.view"
                                  : "finance.view"
                              }
                              asChild
                              size="sm"
                              variant="outline"
                              className="h-8 text-xs font-semibold gap-1.5 shrink-0 rounded-xl bg-background"
                            >
                              <Link
                                href={
                                  mode === "partner" && detail.targetContext.path.startsWith("/bookings")
                                    ? `/partner${detail.targetContext.path}`
                                    : mode === "partner" && detail.targetContext.path.startsWith("/statements")
                                    ? `/partner${detail.targetContext.path}`
                                    : mode === "partner" && detail.targetContext.path.startsWith("/wallets")
                                    ? "/partner/wallet"
                                    : detail.targetContext.path
                                }
                              >
                                <ExternalLink className="size-3.5" />
                                <span><T source="Inspect target record" /></span>
                              </Link>
                            </Button>
                          </div>
                        )}
                      </div>

                      {/* Metadata Grid */}
                      <div className="pt-2.5 border-t border-border/50 grid grid-cols-2 gap-2.5 text-[11px]">
                        <div>
                          <span className="text-muted-foreground block"><T source="Status" /></span>
                          <span className="font-semibold text-foreground">
                            {detail.status === "OPEN" ? (
                              <T source="Open" />
                            ) : detail.status === "UNDER_REVIEW" ? (
                              <T source="Under Team Review" />
                            ) : detail.status === "WAITING_FOR_PARTNER" ? (
                              <T source={mode === "partner" ? "Action Required" : "Awaiting Partner"} />
                            ) : detail.status === "RESOLVED" ? (
                              <T source="Resolved" />
                            ) : detail.status === "REJECTED" ? (
                              <T source="Rejected" />
                            ) : (
                              <T source="Case Concluded" />
                            )}
                          </span>
                        </div>
                        <div>
                          <span className="text-muted-foreground block"><T source="Last Updated" /></span>
                          <span className="font-semibold text-foreground font-mono">
                            {uiDateTimeFormat(currentUiLocale(), {
                              dateStyle: "medium",
                              timeStyle: "short",
                            }).format(
                              new Date(detail.events.at(-1)?.createdAt ?? detail.createdAt)
                            )}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                      {/* 3. Closed Case Decision Banner */}
                      {["RESOLVED", "REJECTED"].includes(detail.status) && (
                        <div
                          className={cn(
                            "rounded-2xl p-4 sm:p-5 border space-y-2 text-xs",
                            detail.status === "RESOLVED"
                              ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-900 dark:text-emerald-300"
                              : "bg-rose-500/10 border-rose-500/20 text-rose-900 dark:text-rose-300"
                          )}
                        >
                          <div className="flex items-center gap-2 font-bold text-sm">
                            {detail.status === "RESOLVED" ? (
                              <CheckCircle2 className="size-4.5 text-emerald-600" />
                            ) : (
                              <XCircle className="size-4.5 text-rose-600" />
                            )}
                            <span>
                              {detail.status === "RESOLVED" ? (
                                <T source={"Case Concluded: Dispute Accepted & Resolved"} />
                              ) : (
                                <T source={"Case Concluded: Dispute Claim Rejected"} />
                              )}
                            </span>
                          </div>
                          <p className="text-xs leading-relaxed opacity-90">
                            {detail.events[detail.events.length - 1]?.note || (
                              <T source={"Case decision recorded. Check any linked financial correction."} />
                            )}
                          </p>
                        </div>
                      )}

                      {/* 4. Unified Case Management (Actions, Assignment & Financial Correction) */}
                      {(allowedActions.length > 0 || (mode === "platform" && canResolveCases)) && (
                        <DisputeCaseControls
                          key={`${detail.id}:${detail.updatedAt}:${detail.status}`}
                          base={base}
                          id={detail.id}
                          partnerId={detail.partnerCompanyId}
                          status={detail.status}
                          assignedToUserId={detail.assignedToUserId ?? null}
                          correctionLedgerEntryId={detail.correctionLedgerEntryId ?? null}
                          allowedActions={allowedActions}
                          mode={mode}
                          busy={busy}
                          onAction={transition}
                          onSaved={() => refreshAfterSave(() => reload(detail.id))}
                        />
                      )}
                    </div>
                  )}

                  {/* Tab 2: Evidence & Documents */}
                  {detailTab === "evidence" && (
                    <div className="space-y-4">
                      {/* Attached Documents List (if any exist) */}
                      {detail.attachments.length > 0 && (
                        <div className="space-y-2.5">
                          <div className="flex items-center justify-between">
                            <h4 className="text-xs font-bold text-foreground flex items-center gap-2">
                              <Paperclip className="size-3.5 text-primary" />
                              <span><T source="Attached Documents" /></span>
                              <span className="rounded-full bg-primary/10 text-primary font-mono text-[10px] px-2 py-0.5 font-bold">
                                {detail.attachments.length}
                              </span>
                            </h4>
                          </div>

                          <div className="grid gap-2.5 sm:grid-cols-2">
                            {detail.attachments.map((item) => {
                              const downloadUrl = `${base}/${encodeURIComponent(detail.id)}/attachments/${encodeURIComponent(item.id)}`;
                              const isImage = item.mimeType?.startsWith("image/");
                              const isPdf = item.mimeType === "application/pdf";

                              return (
                                <div
                                  key={item.id}
                                  className="flex items-center justify-between gap-3 rounded-2xl border border-border/80 bg-card p-3.5 text-xs shadow-2xs hover:border-primary/40 hover:shadow-xs transition group"
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <div className={cn(
                                      "grid size-9 place-items-center rounded-xl shrink-0 transition-colors",
                                      isPdf ? "bg-rose-500/10 text-rose-600 dark:text-rose-400" :
                                      isImage ? "bg-blue-500/10 text-blue-600 dark:text-blue-400" :
                                      "bg-primary/10 text-primary"
                                    )}>
                                      {isPdf ? (
                                        <FileText className="size-4" />
                                      ) : isImage ? (
                                        <ImageIcon className="size-4" />
                                      ) : (
                                        <File className="size-4" />
                                      )}
                                    </div>
                                    <div className="min-w-0">
                                      <PrivateFileLink
                                        href={downloadUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="font-bold text-foreground hover:text-primary transition-colors truncate block"
                                        title={item.originalFileName}
                                      >
                                        {item.originalFileName}
                                      </PrivateFileLink>
                                      <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground mt-0.5">
                                        <span>{formatByteSize(item.byteSize)}</span>
                                        <span>•</span>
                                        <span>{item.uploadedBy.name}</span>
                                        <span>•</span>
                                        <span>{formatShortDate(item.createdAt)}</span>
                                      </div>
                                    </div>
                                  </div>

                                  <div className="shrink-0 flex items-center gap-1.5">
                                    {item.visibility === "INTERNAL" ? (
                                      <Badge
                                        variant="outline"
                                        className="text-[9px] border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 gap-1 px-1.5 py-0.5"
                                      >
                                        <Lock className="size-2.5" />
                                        <T source="Internal" />
                                      </Badge>
                                    ) : (
                                      <Badge
                                        variant="outline"
                                        className="text-[9px] border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 gap-1 px-1.5 py-0.5"
                                      >
                                        <Users className="size-2.5" />
                                        <T source="Shared" />
                                      </Badge>
                                    )}

                                    <Button
                                      asChild
                                      variant="ghost"
                                      size="icon"
                                      className="size-7 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10 transition"
                                    >
                                      <PrivateFileLink
                                        href={downloadUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        download={item.originalFileName}
                                        title={translateUi("Download Evidence File")}
                                      >
                                        <Download className="size-3.5" />
                                      </PrivateFileLink>
                                    </Button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Upload Supporting Document Section */}
                      {!["RESOLVED", "REJECTED"].includes(detail.status) ? (
                        <div className="rounded-2xl border border-border/80 bg-card p-4 sm:p-5 shadow-2xs space-y-3.5">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <div className="grid size-7 place-items-center rounded-lg bg-primary/10 text-primary">
                                <UploadCloud className="size-4" />
                              </div>
                              <div>
                                <h4 className="text-xs sm:text-sm font-bold text-foreground">
                                  <T source="Upload Document" />
                                </h4>
                                <p className="text-[11px] text-muted-foreground">
                                  <T source="Attach receipts, payment proofs, or booking vouchers." />
                                </p>
                              </div>
                            </div>
                          </div>

                          {/* Hidden File Input */}
                          <input
                            ref={fileInputRef}
                            type="file"
                            accept="application/pdf,image/jpeg,image/png,image/webp"
                            className="hidden"
                            disabled={busy || preparingAttachment}
                            onChange={(e) => {
                              const file = e.target.files?.[0] ?? null;
                              setAttachment(file);
                            }}
                          />

                          {!attachment ? (
                            /* Modern Drag & Drop Zone */
                            <div
                              onDragOver={(e) => {
                                e.preventDefault();
                                setIsDragging(true);
                              }}
                              onDragLeave={() => setIsDragging(false)}
                              onDrop={(e) => {
                                e.preventDefault();
                                setIsDragging(false);
                                const file = e.dataTransfer.files?.[0];
                                if (file) setAttachment(file);
                              }}
                              onClick={() => fileInputRef.current?.click()}
                              className={cn(
                                "flex flex-col items-center justify-center p-6 sm:p-8 rounded-2xl border-2 border-dashed transition-all cursor-pointer text-center group select-none",
                                isDragging
                                  ? "border-primary bg-primary/5 scale-[0.99]"
                                  : "border-border/80 hover:border-primary/50 bg-muted/20 hover:bg-muted/40"
                              )}
                            >
                              <div className="grid size-12 place-items-center rounded-2xl bg-background border border-border/70 group-hover:border-primary/40 group-hover:bg-primary/5 shadow-2xs text-muted-foreground group-hover:text-primary transition-all mb-3">
                                <UploadCloud className="size-6 transition-transform group-hover:-translate-y-0.5" />
                              </div>
                              <p className="text-xs font-bold text-foreground">
                                <T source="Drag & drop files here, or click to browse" />
                              </p>
                              <p className="text-[11px] text-muted-foreground mt-1">
                                <T source="PDF, JPG, PNG, or WEBP (Max 5MB)" />
                              </p>
                            </div>
                          ) : (
                            /* Selected File Preview Card & Action Bar */
                            <div className="space-y-3 rounded-2xl border border-primary/20 bg-primary/5 p-3.5 sm:p-4">
                              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                                <div className="flex items-center gap-3 min-w-0">
                                  <div className="grid size-10 place-items-center rounded-xl bg-background border border-border/80 text-primary shadow-2xs shrink-0">
                                    {attachment.type === "application/pdf" ? (
                                      <FileText className="size-5 text-rose-500" />
                                    ) : attachment.type.startsWith("image/") ? (
                                      <ImageIcon className="size-5 text-blue-500" />
                                    ) : (
                                      <File className="size-5" />
                                    )}
                                  </div>
                                  <div className="min-w-0">
                                    <p className="text-xs font-bold text-foreground truncate" title={attachment.name}>
                                      {attachment.name}
                                    </p>
                                    <p className="text-[10px] text-muted-foreground mt-0.5">
                                      {formatByteSize(attachment.size)} • {attachment.type || <T source={"Document"} />}
                                    </p>
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-2 justify-end">
                                  {mode === "platform" && (
                                    <Select
                                      aria-label={translateUi("Visibility")}
                                      className="h-9 rounded-xl border border-input/80 bg-background px-3 text-xs font-semibold text-foreground shadow-2xs w-auto min-w-[170px]"
                                      value={attachmentVisibility}
                                      onChange={(e) =>
                                        setAttachmentVisibility(
                                          e.target.value as "SHARED" | "INTERNAL"
                                        )
                                      }
                                      disabled={busy}
                                    >
                                      <option value="SHARED">
                                        {translateUi("Shared with Partner")}
                                      </option>
                                      <option value="INTERNAL">
                                        {translateUi("Internal Admin Evidence")}
                                      </option>
                                    </Select>
                                  )}

                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={busy}
                                    onClick={() => {
                                      setAttachment(null);
                                      if (fileInputRef.current) fileInputRef.current.value = "";
                                    }}
                                    className="h-9 text-xs font-semibold rounded-xl"
                                  >
                                    <X className="size-3.5" />
                                    <span><T source="Remove" /></span>
                                  </Button>

                                  <Button
                                    aria-label={translateUi("Upload Evidence")}
                                    type="button"
                                    size="sm"
                                    disabled={busy || preparingAttachment}
                                    onClick={() => void upload()}
                                    className="h-9 text-xs font-semibold gap-1.5 rounded-xl shadow-xs"
                                  >
                                    {busy ? (
                                      <LoaderCircle className="size-3.5 animate-spin" />
                                    ) : (
                                      <Upload className="size-3.5" />
                                    )}
                                    <span><T source="Upload Document" /></span>
                                  </Button>
                                </div>
                              </div>
                              <UploadPhotoTools file={attachment} onChange={setAttachment} onBusyChange={setPreparingAttachment} disabled={busy} />
                              {attachmentProgress !== null && <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
                                <progress className="h-2 w-36" max={100} value={attachmentProgress} aria-label={translateUi("Uploading")} />
                                {attachmentProgress === 100 ? <T source="Uploading document…" /> : <span>{attachmentProgress}%</span>}
                              </div>}
                            </div>
                          )}
                        </div>
                      ) : detail.attachments.length === 0 ? (
                        /* Closed Case Empty Notice */
                        <div className="p-8 text-center border rounded-2xl border-dashed border-border/80 text-xs text-muted-foreground bg-muted/10">
                          <Paperclip className="size-6 mx-auto mb-1.5 text-muted-foreground/40" />
                          <p className="font-semibold text-foreground">
                            <T source="No attachments submitted for this case." />
                          </p>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            <T source="This case is closed. New documents cannot be added." />
                          </p>
                        </div>
                      ) : null}
                    </div>
                  )}

                  {/* Tab 3: Decision & Lifecycle Timeline */}
                  {detailTab === "timeline" && (
                    <div className="space-y-4">
                      {detail.events.length === 0 ? (
                        <div className="p-6 text-center border rounded-2xl border-dashed border-border/80 text-xs text-muted-foreground bg-muted/10">
                          <History className="size-6 mx-auto mb-1.5 text-muted-foreground/50" />
                          <p className="font-semibold text-foreground">
                            <T source={"No timeline events logged."} />
                          </p>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            <T source={"Lifecycle status changes and formal audit actions will be recorded here."} />
                          </p>
                        </div>
                      ) : (
                        <div className="relative ps-6 space-y-4 before:absolute before:start-2.5 before:top-3 before:bottom-3 before:w-0.5 before:bg-border/80">
                          {detail.events.map((event) => {
                            const actionNorm = event.action.toUpperCase();
                            const isResolve = actionNorm.includes("RESOLV");
                            const isReject = actionNorm.includes("REJECT");
                            const isEscalate = actionNorm.includes("ESCALAT");
                            const isReopen = actionNorm.includes("REOPEN");
                            const isRequest = actionNorm.includes("REQUEST");
                            const isRespond = actionNorm.includes("RESPOND");
                            const isReview = actionNorm.includes("REVIEW");

                            const nodeColor = isResolve
                              ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/30"
                              : isReject
                              ? "bg-rose-500/10 text-rose-600 border-rose-500/30"
                              : isEscalate
                              ? "bg-amber-500/10 text-amber-600 border-amber-500/30"
                              : isReopen
                              ? "bg-purple-500/10 text-purple-600 border-purple-500/30"
                              : isRequest || isRespond
                              ? "bg-sky-500/10 text-sky-600 border-sky-500/30"
                              : isReview
                              ? "bg-indigo-500/10 text-indigo-600 border-indigo-500/30"
                              : "bg-primary/10 text-primary border-primary/30";

                            const ActionIcon = isResolve
                              ? CheckCircle2
                              : isReject
                              ? XCircle
                              : isEscalate
                              ? ShieldAlert
                              : isReopen
                              ? RotateCcw
                              : isRequest || isRespond
                              ? Send
                              : isReview
                              ? Eye
                              : ShieldCheck;

                            return (
                              <div key={event.id} className="relative group">
                                {/* Timeline Node Icon */}
                                <div
                                  className={cn(
                                    "absolute -start-6 top-1.5 grid size-6 place-items-center rounded-full border bg-background shadow-2xs ring-4 ring-background transition",
                                    nodeColor
                                  )}
                                >
                                  <ActionIcon className="size-3" />
                                </div>

                                {/* Event Card */}
                                <div className="p-3.5 sm:p-4 rounded-2xl border border-border/80 bg-card space-y-2 text-xs shadow-2xs transition group-hover:border-primary/40">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                      <span
                                        className={cn(
                                          "text-xs font-bold px-2.5 py-0.5 rounded-lg border",
                                          nodeColor
                                        )}
                                      >
                                        {localizedCode(event.action, translateUi)}
                                      </span>
                                      {event.fromStatus && event.toStatus && event.fromStatus !== event.toStatus && (
                                        <span className="text-[11px] font-medium text-muted-foreground flex items-center gap-1">
                                          <span>{localizedCode(event.fromStatus, translateUi)}</span>
                                          <ArrowRight className="size-3 opacity-60" />
                                          <span className="font-bold text-foreground">{localizedCode(event.toStatus, translateUi)}</span>
                                        </span>
                                      )}
                                    </div>
                                    <span className="text-[11px] font-mono text-muted-foreground flex items-center gap-1">
                                      <Clock className="size-3 text-muted-foreground/70" />
                                      <span>
                                        {uiDateTimeFormat(currentUiLocale(), {
                                          dateStyle: "medium",
                                          timeStyle: "short",
                                        }).format(new Date(event.createdAt))}
                                      </span>
                                    </span>
                                  </div>

                                  <div className="flex items-center gap-2 text-muted-foreground">
                                    <div className="grid size-5 place-items-center rounded-full bg-muted text-muted-foreground font-bold text-[10px]">
                                      {event.actor.name?.[0]?.toUpperCase() || translateUi("A")}
                                    </div>
                                    <p>
                                      <T source="Action recorded by" />{" "}
                                      <strong className="text-foreground font-semibold">
                                        {event.actor.name}
                                      </strong>{" "}
                                      {event.actor.role && (
                                        <span className="inline-block text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-muted text-muted-foreground border border-border/60">
                                          {event.actor.role}
                                        </span>
                                      )}
                                    </p>
                                  </div>

                                  {event.note && (
                                    <div className="mt-2 p-2.5 rounded-xl bg-muted/30 border border-border/60 text-foreground font-medium text-xs leading-relaxed italic whitespace-pre-wrap">
                                      “{event.note}”
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Tab 4: Real-time Contextual Case Discussion */}
                  {detailTab === "chat" && (
                    <div className="rounded-2xl border border-border/80 bg-card p-4 sm:p-5 shadow-2xs">
                      <BusinessMessagePanel
                        key={detail.id}
                        mode={mode}
                        disputeId={detail.id}
                        highlightMessageId={
                          searchParams.get("messageId") ?? undefined
                        }
                      />
                    </div>
                  )}
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-2xl sm:rounded-3xl border border-border/80 bg-card shadow-2xs">
          {/* Tabs & Search Bar (Scrolls with page) */}
          <div className="rounded-t-2xl sm:rounded-t-3xl border-b border-border/70 bg-card px-4 py-3 sm:px-5 flex flex-wrap items-center justify-between gap-3 transition-colors duration-200">
            <div className="w-full sm:w-auto max-w-full overflow-x-auto no-scrollbar scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <div className="inline-flex min-w-max p-1 bg-muted/60 dark:bg-muted/40 rounded-xl border border-border/60 shadow-2xs">
                <AnimatedTabs
                  activeId={statusFilter}
                  className="flex items-center gap-1 min-w-max"
                  gliderClassName="shadow-xs rounded-lg"
                >
                  {[
                    { id: "ALL", label: "All", count: counts.all },
                    { id: "OPEN", label: "Open", count: counts.open },
                    { id: "UNDER_REVIEW", label: "In Review", count: counts.review },
                    { id: "WAITING_FOR_PARTNER", label: "Action Needed", count: counts.waiting },
                    { id: "RESOLVED", label: "Resolved", count: counts.resolved },
                    { id: "REJECTED", label: "Declined", count: counts.rejected },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      data-tab-id={tab.id}
                      onClick={() => setStatusFilter(tab.id)}
                      className={cn(
                        "shrink-0 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5",
                        statusFilter === tab.id
                          ? "text-primary-foreground font-bold"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {tab.id === "ALL" ? (
                        <T source={"All"} />
                      ) : tab.id === "OPEN" ? (
                        <T source={"Open"} />
                      ) : tab.id === "UNDER_REVIEW" ? (
                        <T source={"In Review"} />
                      ) : tab.id === "WAITING_FOR_PARTNER" ? (
                        <T source={"Action Needed"} />
                      ) : tab.id === "RESOLVED" ? (
                        <T source={"Resolved"} />
                      ) : (
                        <T source={"Declined"} />
                      )}
                      <span
                        className={cn(
                          "shrink-0 text-[10px] font-bold px-1.5 py-0.2 rounded-full tabular-nums",
                          statusFilter === tab.id
                            ? "bg-primary-foreground/20 text-primary-foreground"
                            : tab.id === "OPEN" && tab.count > 0
                            ? "bg-amber-500/20 text-amber-700 dark:text-amber-400"
                            : "bg-muted text-muted-foreground"
                        )}
                      >
                        {tab.count}
                      </span>
                    </button>
                  ))}
                </AnimatedTabs>
              </div>
            </div>

            {/* Search Input */}
            <div className="relative w-full sm:w-64 min-w-[200px]">
              <Search className="absolute start-3 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
              <SearchInput
                type="search"
                value={searchQuery}
                resetKey={searchReset}
                onValueChange={setSearchQuery}
                placeholder={translateUi("Search subject, ID, user…")}
                className="ps-8 pe-8 h-8.5 text-xs bg-background rounded-xl"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => resetSearch()}
                  className="absolute end-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                  aria-label={translateUi("Clear search")}
                >
                  <X className="size-3" />
                </button>
              )}
            </div>
          </div>

          {/* Table Content */}
          {listError && <FormAlert variant="error" message={listError}
            action={{ label: <T source="Retry" />, onClick: () => setListRevision(value => value + 1) }}>
            {filteredRows.length > 0 && <T source="Showing the last loaded results." />}
          </FormAlert>}
          {(loadingList || loadedListUrl !== listRequestUrl) && !listError && filteredRows.length === 0 ? (
            <div className="min-h-64">
              <p role="status" className="sr-only"><T source="Loading records…" /></p>
              {/* Desktop Table Skeleton */}
              <div className="hidden md:block divide-y divide-border/60">
                <div className="border-b border-border/80 bg-card/95 p-4 flex items-center justify-between">
                  <Skeleton className="h-4 w-32 rounded-md" />
                  <Skeleton className="h-4 w-40 rounded-md" />
                  {mode === "platform" && <Skeleton className="h-4 w-32 rounded-md" />}
                  <Skeleton className="h-4 w-24 rounded-md" />
                  <Skeleton className="h-4 w-24 rounded-md" />
                  <Skeleton className="h-4 w-20 rounded-md ml-auto" />
                </div>
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="p-4 flex items-center justify-between gap-4">
                    <div className="space-y-1.5 w-40">
                      <Skeleton className="h-4 w-28 rounded-md" />
                      <Skeleton className="h-3 w-20 rounded-md opacity-60" />
                    </div>
                    <Skeleton className="h-4 w-48 rounded-md" />
                    {mode === "platform" && (
                      <div className="flex items-center gap-2 w-36">
                        <Skeleton className="size-6 rounded-md shrink-0" />
                        <Skeleton className="h-4 w-24 rounded-md" />
                      </div>
                    )}
                    <Skeleton className="h-4 w-24 rounded-md" />
                    <Skeleton className="h-6 w-24 rounded-full" />
                    <Skeleton className="h-8 w-24 rounded-xl ml-auto" />
                  </div>
                ))}
              </div>

              {/* Mobile Card Skeleton */}
              <div className="space-y-3 p-3 md:hidden">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="rounded-2xl border border-border/80 bg-card p-4 space-y-3 shadow-2xs">
                    <div className="flex items-center justify-between">
                      <Skeleton className="h-5 w-24 rounded-full" />
                      <Skeleton className="h-5 w-20 rounded-full" />
                    </div>
                    <div className="space-y-1.5">
                      <Skeleton className="h-5 w-3/4 rounded-md" />
                      <Skeleton className="h-3.5 w-1/3 rounded-md opacity-70" />
                    </div>
                    {mode === "platform" && (
                      <div className="flex items-center gap-2 pt-0.5">
                        <Skeleton className="size-6 rounded-md shrink-0" />
                        <Skeleton className="h-4 w-32 rounded-md" />
                      </div>
                    )}
                    <div className="flex items-center justify-between pt-2.5 border-t border-border/50">
                      <Skeleton className="h-4 w-20 rounded-md" />
                      <Skeleton className="h-8 w-24 rounded-xl" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : filteredRows.length === 0 ? (
            !listError && <div className="flex min-h-64 flex-col items-center justify-center gap-3 p-8 text-center">
              <div className="grid size-12 place-items-center rounded-2xl bg-muted/50 text-muted-foreground mx-auto">
                <Inbox className="size-6" />
              </div>
              <p className="text-xs font-semibold text-foreground">
                <T source={"No disputes found"} />
              </p>
              <p className="text-[11px] text-muted-foreground">
                <T source={"Try clearing search or filters."} />
              </p>
            </div>
          ) : (
            <>
            <div role="region" tabIndex={0} aria-label={translateUi("Disputes")}
              className="hidden md:block max-w-full overflow-x-auto outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
              <table className="w-full text-xs text-start border-separate border-spacing-0">
                <thead className="sticky top-0 z-20 select-none">
                  <tr className="border-b border-border/70">
                    <th scope="col" className="py-3.5 px-4 text-start font-bold uppercase tracking-wider text-[11px] text-muted-foreground border-b border-border/80 bg-card/95 backdrop-blur-md shadow-xs first:rounded-tl-none whitespace-nowrap">
                      <T source={"Dispute ID & Date"} />
                    </th>
                    <th scope="col" className="py-3.5 px-4 text-start font-bold uppercase tracking-wider text-[11px] text-muted-foreground border-b border-border/80 bg-card/95 backdrop-blur-md shadow-xs w-full">
                      <T source={"Subject & Target"} />
                    </th>
                    {mode === "platform" && (
                      <th scope="col" className="py-3.5 px-4 text-start font-bold uppercase tracking-wider text-[11px] text-muted-foreground border-b border-border/80 bg-card/95 backdrop-blur-md shadow-xs whitespace-nowrap">
                        <T source={"Partner"} />
                      </th>
                    )}
                    <th scope="col" className="py-3.5 px-4 text-start font-bold uppercase tracking-wider text-[11px] text-muted-foreground border-b border-border/80 bg-card/95 backdrop-blur-md shadow-xs whitespace-nowrap">
                      <T source={"Opened By"} />
                    </th>
                    <th scope="col" className="py-3.5 px-4 text-center font-bold uppercase tracking-wider text-[11px] text-muted-foreground border-b border-border/80 bg-card/95 backdrop-blur-md shadow-xs whitespace-nowrap">
                      <T source={"Status"} />
                    </th>
                    <th scope="col" className="py-3.5 px-4 text-end text-[11px] font-bold uppercase tracking-wider text-muted-foreground border-b border-border/80 bg-card/95 backdrop-blur-md shadow-xs whitespace-nowrap">
                      <T source={"Actions"} />
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {filteredRows.map((row) => {
                    const isSelected = selectedId === row.id;
                    const agencyName =
                      row.partnerCompany?.displayName ||
                      row.partnerCompany?.legalName ||
                      selectedPartner?.displayName ||
                      selectedPartner?.legalName;

                    return (
                      <tr
                        key={row.id}
                        onClick={() => void select(row.id)}
                        className={cn(
                          "hover:bg-muted/40 transition-colors cursor-pointer group",
                          isSelected && "bg-muted/30"
                        )}
                      >
                        {/* Dispute ID & Date */}
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="flex flex-col gap-0.5">
                            <span className="font-mono text-xs font-bold text-primary group-hover:underline">
                              <T source="Case:" /> {row.id.slice(0, 8).toUpperCase()}
                            </span>
                            <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                              <Clock className="size-3 text-muted-foreground/70" />
                              <span>{formatShortDate(row.createdAt, locale)}</span>
                            </span>
                          </div>
                        </td>

                        {/* Subject & Target */}
                        <td className="py-3.5 px-4">
                          <div className="flex flex-col gap-1">
                            <span className="font-bold text-xs text-foreground line-clamp-1">
                              {row.subject}
                            </span>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-muted/60 text-[10px] font-bold text-muted-foreground uppercase tracking-wider border border-border/50">
                                {targetTypeIcon(row.targetType)}
                                <span>{localizedCode(row.targetType, translateUi)}</span>
                              </span>
                              {row.bookingId && (
                                <span className="font-mono text-[10px] text-muted-foreground">
                                  <T source="BK:" /> {row.bookingId.slice(0, 8)}
                                </span>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* Partner (platform only) */}
                        {mode === "platform" && (
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <div className="flex items-center gap-2 min-w-0">
                              <div className="grid size-6 place-items-center rounded-md bg-primary/10 text-primary font-bold text-[11px] shrink-0">
                                {agencyName?.[0]?.toUpperCase() || translateUi("P")}
                              </div>
                              <span className="font-semibold text-xs text-foreground truncate max-w-[160px]">
                                {agencyName || row.partnerCompanyId.slice(0, 8)}
                              </span>
                            </div>
                          </td>
                        )}

                        {/* Opened By */}
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            <User className="size-3 text-muted-foreground/70 shrink-0" />
                            <span className="font-medium text-foreground">{row.openedBy.name}</span>
                          </div>
                        </td>

                        {/* Status */}
                        <td className="py-3.5 px-4 text-center whitespace-nowrap">
                          {statusBadge(row.status, mode)}
                        </td>

                        {/* Actions */}
                        <td className="py-3.5 px-4 whitespace-nowrap text-end">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={(e) => {
                              e.stopPropagation();
                              void select(row.id);
                            }}
                            className="h-8 px-2.5 text-xs font-semibold gap-1 rounded-xl border-border/80 hover:bg-muted shadow-2xs transition cursor-pointer"
                          >
                            <span><T source="View details" /></span>
                            <ArrowRight className="size-3" />
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card Flow View (< md) */}
            <div className="space-y-3 p-3 md:hidden">
              {filteredRows.map((row) => {
                const isSelected = selectedId === row.id;
                const agencyName =
                  row.partnerCompany?.displayName ||
                  row.partnerCompany?.legalName ||
                  selectedPartner?.displayName ||
                  selectedPartner?.legalName;

                return (
                  <div
                    key={row.id}
                    onClick={() => void select(row.id)}
                    className={cn(
                      "rounded-2xl border border-border/80 bg-card p-4 space-y-3 shadow-2xs hover:border-primary/40 transition-all cursor-pointer",
                      isSelected && "ring-2 ring-primary/40 bg-muted/20"
                    )}
                  >
                    {/* Header: Case ID, Date, and Status */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-col gap-0.5">
                        <span className="font-mono text-xs font-bold text-primary">
                          <T source="Case:" /> {row.id.slice(0, 8).toUpperCase()}
                        </span>
                        <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                          <Clock className="size-3 text-muted-foreground/70" />
                          <span>{formatShortDate(row.createdAt, locale)}</span>
                        </span>
                      </div>
                      <div className="shrink-0">
                        {statusBadge(row.status, mode)}
                      </div>
                    </div>

                    {/* Subject & Target */}
                    <div className="space-y-1.5">
                      <p className="font-bold text-sm text-foreground leading-snug">
                        {row.subject}
                      </p>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-muted text-[10px] font-bold text-muted-foreground uppercase tracking-wider border border-border/50">
                          {targetTypeIcon(row.targetType)}
                          <span>{localizedCode(row.targetType, translateUi)}</span>
                        </span>
                        {row.bookingId && (
                          <span className="font-mono text-[11px] font-semibold text-muted-foreground bg-muted/50 px-2 py-0.5 rounded-md">
                            <T source="BK:" /> {row.bookingId.slice(0, 8)}
                          </span>
                        )}
                        {mode === "platform" && (
                          <span className="text-xs text-muted-foreground flex items-center gap-1">
                            <Building2 className="size-3 text-primary shrink-0" />
                            <span className="truncate max-w-[140px] font-medium text-foreground">{agencyName || row.partnerCompanyId.slice(0, 8)}</span>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Footer: Opened By & Action */}
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/60">
                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground min-w-0">
                        <User className="size-3.5 text-muted-foreground/70 shrink-0" />
                        <span className="font-medium text-foreground truncate">{row.openedBy.name}</span>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={(e) => {
                          e.stopPropagation();
                          void select(row.id);
                        }}
                        className="h-8 px-3 text-xs font-semibold gap-1.5 rounded-xl border-border/80 hover:bg-muted shadow-2xs"
                      >
                        <span><T source="View details" /></span>
                        <ArrowRight className="size-3.5 rtl:rotate-180" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
            </>
          )}

          {/* Embedded Pagination */}
          {(totalRows > 25 || Boolean(nextCursor) || pagination.page > 1) && (
            <div className="border-t border-border/70 px-4 py-2.5 bg-muted/10 rounded-b-2xl sm:rounded-b-3xl">
              <Pagination
                navigation={pagination}
                nextCursor={nextCursor}
                count={rows.length}
                total={totalRows}
                busy={loadingList || busy}
              />
            </div>
          )}
        </div>
      )}

      {/* 5. Modal: Open New Dispute */}
      <DialogRoot open={isCreateOpen} onOpenChange={setIsCreateOpen}>
        <DialogContent className="sm:max-w-xl max-h-[90vh] flex flex-col p-0 overflow-hidden rounded-3xl">
          <form
            onSubmit={handleOpenDispute}
            className="flex flex-col min-h-0 flex-1"
          >
            <DialogHeader className="px-6 py-4 bg-muted/30 border-b border-border shrink-0">
              <div className="flex items-center gap-3">
                <div className="grid size-10 place-items-center rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                  <ShieldAlert className="size-5" />
                </div>
                <div>
                  <DialogTitle className="text-base font-bold text-foreground">
                    {mode === "partner" ? (
                      <T source={"New Inquiry"} />
                    ) : (
                      <T source={"New Dispute Case"} />
                    )}
                  </DialogTitle>
                  <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                    <T
                      source={
                        "Report an issue or ask a question regarding a booking, payment, or statement."
                      }
                    />
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>

            <DialogBody className="space-y-4 px-6 py-5 overflow-y-auto flex-1">
              {error && <FormAlert message={error} />}
              {mode === "platform" && (
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Building2 className="size-3.5 text-primary" />
                      <T source="Partner Agency" />
                    </span>
                    <span className="text-destructive">*</span>
                  </label>
                  <Select
                    aria-label={translateUi("Case agency")}
                    value={partnerId}
                    onChange={(e) => {
                      setPartnerId(e.target.value);
                      setTargetId("");
                    }}
                    required
                    className="w-full h-10 rounded-xl border border-input/80 bg-background px-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring shadow-2xs font-medium"
                  >
                    <option value="">{translateUi("Select an agency")}</option>
                    {partnerLookup.selected && !partnerLookup.items.some((p) => p.id === partnerLookup.selected?.id) && (
                      <option value={partnerLookup.selected.id}>
                        {partnerLookup.selected.displayName ?? partnerLookup.selected.legalName}
                      </option>
                    )}
                    {partnerLookup.items.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.displayName ?? p.legalName}
                      </option>
                    ))}
                  </Select>
                </div>
              )}
              <div className="grid gap-3.5 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground">
                    <T source={"Related Category"} />
                  </label>
                  <Select
                    value={targetType}
                    onChange={(e) => { setTargetType(e.target.value as TargetType); setTargetId(""); }}
                    disabled={busy}
                    className="w-full h-10 rounded-xl border border-input/80 bg-background px-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring shadow-2xs font-medium"
                  >
                    {targetTypes.map((t) => (
                      <option key={t.type} value={t.type}>
                        {translateUi(t.label)}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground flex items-center justify-between">
                    <span>
                      <T source={"Select Booking / Item"} />
                    </span>
                    <span className="text-destructive">*</span>
                  </label>
                  <Select
                    aria-label={translateUi("Target record")}
                    value={targetId}
                    onChange={(e) => setTargetId(e.target.value)}
                    required
                    disabled={busy || targetsLoading}
                    className="w-full h-10 rounded-xl border border-input/80 bg-background px-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring shadow-2xs font-medium"
                  >
                    <option value="">{translateUi(targetsLoading ? "Loading records…" : "Select a target record")}</option>
                    {targetId && !targetOptions.some((t) => t.id === targetId) && (
                      <option value={targetId}>{translateUi("Selected linked record")}</option>
                    )}
                    {targetOptions.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-foreground">
                    <T source={"Subject"} />
                    <span className="text-destructive ms-0.5">*</span>
                  </label>
                  <span className={cn(
                    "text-[10px] font-mono",
                    subject.trim().length >= 3
                      ? "text-emerald-600 dark:text-emerald-400 font-bold"
                      : "text-amber-600 dark:text-amber-400"
                  )}>
                    {subject.trim().length}<T source="/3 min" />
                  </span>
                </div>
                <Input
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  maxLength={200}
                  required
                  placeholder={translateUi(
                    "e.g. Overcharged excursion transfer fee on BK-2026-0089"
                  )}
                  disabled={busy}
                  className="h-9.5 text-xs font-medium rounded-xl bg-background"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-foreground">
                    <T source={"Description & Details"} />
                    <span className="text-destructive ms-0.5">*</span>
                  </label>
                  <span className={cn(
                    "text-[10px] font-mono",
                    reason.trim().length >= 10
                      ? "text-emerald-600 dark:text-emerald-400 font-bold"
                      : "text-amber-600 dark:text-amber-400"
                  )}>
                    {reason.trim().length}<T source="/10 min" />
                  </span>
                </div>
                <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  maxLength={2000}
                  required
                  rows={4}
                  placeholder={translateUi(
                    "Describe the contractual or financial discrepancy with specific figures and dates..."
                  )}
                  disabled={busy}
                  className="w-full rounded-2xl border border-input bg-background p-3.5 text-xs text-foreground leading-relaxed focus:outline-none focus:ring-2 focus:ring-ring resize-none"
                />
              </div>
            </DialogBody>

            <DialogFooter className="px-6 py-3.5 bg-muted/20 border-t border-border shrink-0">
              <DialogClose asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-9 text-xs rounded-xl"
                >
                  <T source={"Cancel"} />
                </Button>
              </DialogClose>
              <Button
                permission="disputes.create"
                type="submit"
                size="sm"
                aria-label={translateUi("Open Dispute")}
                disabled={
                  busy ||
                  subject.trim().length < 3 ||
                  reason.trim().length < 10 ||
                  !targetId.trim()
                }
                className="h-9 px-4 text-xs font-semibold gap-1.5 shadow-xs rounded-xl"
              >
                {busy ? (
                  <LoaderCircle className="size-3.5 animate-spin" />
                ) : (
                  <ShieldAlert className="size-3.5" />
                )}
                <span>
                  {busy ? (
                    <T source={"Submitting..."} />
                  ) : mode === "partner" ? (
                    <T source={"Submit Inquiry"} />
                  ) : (
                    <T source={"Create Case"} />
                  )}
                </span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </DialogRoot>

      {/* 6. Target Record Inspection Modal */}
      <DialogRoot
        open={viewingRecordModal}
        onOpenChange={(open) => {
          if (!open) {
            setViewingRecordModal(false);
            setShowLinkedBookingManifest(false);
          }
        }}
      >
        <DialogContent
          className={cn(
            "fp-themed-dialog max-h-[92vh] flex flex-col p-0 overflow-hidden rounded-3xl",
            detail?.targetType === "COLLECTION"
              ? "max-w-2xl"
              : detail?.targetType === "BOOKING" || showLinkedBookingManifest
              ? "fp-booking-details max-w-4xl"
              : "max-w-3xl"
          )}
        >
          {(() => {
            const targetDetails = detail?.targetContext?.details;

            if (detail?.targetType === "COLLECTION") {
              return (
                <>
                  <DialogHeader className="p-4 sm:px-6 sm:py-4 border-b border-border/60">
                    <div className="flex min-w-0 flex-col gap-1.5">
                      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 pe-10">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-muted-foreground shrink-0 flex items-center gap-1.5">
                            <Coins className="size-3.5 text-primary" />
                            <T source="Customer Collections" />
                          </span>
                          {(detail?.targetContext?.label?.split(" · ")[0] || detail?.targetContext?.bookingId || detail?.bookingId) && (
                            <span className="rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 font-mono text-[11px] font-bold text-primary shrink-0">
                              {detail?.targetContext?.label?.split(" · ")[0] || detail?.targetContext?.bookingId || detail?.bookingId}
                            </span>
                          )}
                        </div>
                      </div>

                      <DialogTitle className="text-base sm:text-lg font-bold tracking-tight text-foreground">
                        <T source="Customer Collections & Settlement" />
                      </DialogTitle>
                      <DialogDescription className="text-xs text-muted-foreground">
                        <T source="Record on-tour guest payments, track partner settlement balance, and review payment receipts." />
                      </DialogDescription>
                    </div>
                  </DialogHeader>

                  <DialogBody className="p-4 sm:px-6 sm:py-5 pt-3 overflow-y-auto flex-1">
                    {(detail?.targetContext?.bookingId || detail?.bookingId) ? (
                      <Can permission="collections.view">
                        <BookingCollectionPanel
                          key={detail.targetContext?.bookingId || detail.bookingId || "collection"}
                          base={mode === "partner" ? "/api/partner/bookings" : "/api/platform/bookings"}
                          bookingId={detail.targetContext?.bookingId || detail.bookingId || ""}
                          bookingReference={
                            detail?.targetContext?.label?.split(" · ")[0] ??
                            detail?.targetContext?.bookingId ??
                            detail?.id
                          }
                          mode={mode}
                          onChanged={() => {
                            if (detail?.id) void reload(detail.id);
                          }}
                        />
                      </Can>
                    ) : (
                      <div className="p-6 rounded-2xl border border-border/80 bg-muted/20 space-y-4">
                        <div className="space-y-1">
                          <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
                            <T source="Target record" />
                          </span>
                          <p className="font-mono text-sm font-semibold text-foreground">
                            {detail?.targetContext?.label || detail?.targetId}
                          </p>
                        </div>
                      </div>
                    )}
                  </DialogBody>
                </>
              );
            }

            if (detail?.targetType === "BOOKING" || showLinkedBookingManifest) {
              return (
                <>
                  <DialogHeader className="p-3.5 sm:px-6 sm:py-4 border-b border-border/60">
                    <div className="flex min-w-0 flex-col gap-1.5">
                      <div className="flex min-w-0 flex-wrap items-start justify-between gap-2 pe-10">
                        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                          <span className="text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-muted-foreground shrink-0">
                            <T source="Booking Details" />
                          </span>
                          {detail?.targetType && (
                            <span className="rounded-lg border border-border/80 bg-muted/60 px-2 py-0.5 text-[10px] font-bold text-foreground uppercase">
                              {localizedCode(detail.targetType, translateUi)}
                            </span>
                          )}
                          {detail?.targetContext?.label && (
                            <span className="min-w-0 max-w-full break-all rounded-xl border border-primary/30 bg-primary/10 px-2 sm:px-2.5 py-0.5 font-mono text-[11px] sm:text-xs font-bold text-primary">
                              {detail.targetContext.label}
                            </span>
                          )}
                          {showLinkedBookingManifest && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setShowLinkedBookingManifest(false)}
                              className="h-6 text-[11px] font-semibold gap-1 px-2 rounded-lg border-primary/30 text-primary hover:bg-primary/10"
                            >
                              <ArrowLeft className="size-3" />
                              <span><T source="Return to Target Record" /></span>
                            </Button>
                          )}
                        </div>
                      </div>

                      <DialogTitle className="text-base sm:text-lg font-bold tracking-tight text-foreground truncate">
                        <T source="Tour experience details and passenger manifest" />
                      </DialogTitle>
                    </div>
                  </DialogHeader>

                  <DialogBody className="space-y-3 sm:space-y-4 p-3.5 sm:px-6 sm:py-5 pt-2 sm:pt-2 overflow-y-auto flex-1">
                    {(detail?.targetContext?.bookingId || detail?.bookingId) ? (
                      <BookingManifestPanel
                        key={detail.targetContext?.bookingId || detail.bookingId || "manifest"}
                        base={mode === "partner" ? "/api/partner/bookings" : "/api/platform/bookings"}
                        bookingId={detail.targetContext?.bookingId || detail.bookingId || ""}
                        targetSection={null}
                        onAccessLost={() => {
                          toast.error(translateUi("The booking was not found."));
                          setViewingRecordModal(false);
                        }}
                      />
                    ) : (
                      <div className="p-6 rounded-2xl border border-border/80 bg-muted/20 space-y-4">
                        <div className="space-y-1">
                          <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
                            <T source="Target record" />
                          </span>
                          <p className="font-mono text-sm font-semibold text-foreground">
                            {detail?.targetContext?.label || detail?.targetId}
                          </p>
                        </div>
                      </div>
                    )}
                  </DialogBody>
                </>
              );
            }

            if (detail?.targetType === "PAYMENT" || detail?.targetType === "PAYOUT") {
              const transferReceiptUrl = mode === "partner"
                ? `/api/partner/bookings/partner-transfers/${encodeURIComponent(targetDetails?.id || detail.targetId)}/receipt`
                : `/api/platform/bookings/partner-transfers/${encodeURIComponent(targetDetails?.id || detail.targetId)}/receipt?partnerCompanyId=${encodeURIComponent(detail.partnerCompanyId)}`;

              return (
                <>
                  <DialogHeader className="p-4 sm:px-6 sm:py-4 border-b border-border/60">
                    <div className="flex min-w-0 flex-col gap-1.5">
                      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 pe-10">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-muted-foreground shrink-0 flex items-center gap-1.5">
                            <Landmark className="size-3.5 text-primary" />
                            <T source="Bank Wire & Settlement Transfer" />
                          </span>
                          <span className={cn(
                            "rounded-lg px-2 py-0.5 text-[10px] font-bold uppercase",
                            targetDetails?.kind === "PAYOUT"
                              ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20"
                              : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
                          )}>
                            {targetDetails?.kind === "PAYOUT" ? <T source="Bank Payout (Outflow)" /> : <T source="Bank Payment (Inflow)" />}
                          </span>
                          {targetDetails?.reference && (
                            <span className="rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 font-mono text-[11px] font-bold text-primary shrink-0">
                              {targetDetails.reference}
                            </span>
                          )}
                        </div>
                      </div>

                      <DialogTitle className="text-base sm:text-lg font-bold tracking-tight text-foreground">
                        <T source="Verified Bank Wire & Transfer Record" />
                      </DialogTitle>
                      <DialogDescription className="text-xs text-muted-foreground">
                        <T source="Audited financial remittance, settlement method, and verified bank slip proof." />
                      </DialogDescription>
                    </div>
                  </DialogHeader>

                  <DialogBody className="p-4 sm:px-6 sm:py-5 space-y-4 overflow-y-auto flex-1">
                    {/* Hero Amount Card */}
                    <div className="p-4 sm:p-5 rounded-2xl border border-border/80 bg-linear-to-br from-card via-card to-muted/30 shadow-2xs space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block">
                            <T source="Settlement Amount" />
                          </span>
                          <span className="text-2xl sm:text-3xl font-black tracking-tight text-foreground">
                            {formatMoneyValue(targetDetails?.amount, targetDetails?.currencyCode)}
                          </span>
                        </div>
                        <div className="flex flex-col items-end gap-1">
                          <span className="rounded-full border border-border/80 bg-muted/60 px-2.5 py-0.5 text-xs font-semibold text-foreground">
                            {targetDetails?.methodName || targetDetails?.methodCode || <T source="Bank Wire" />}
                          </span>
                          {(targetDetails?.partnerCompanyName || detail.partnerCompany?.legalName) && (
                            <span className="text-xs text-muted-foreground font-medium">
                              {targetDetails?.partnerCompanyName || detail.partnerCompany?.legalName}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Metadata Grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="p-3 sm:p-3.5 rounded-xl border border-border/70 bg-card/60 space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                          <T source="Transfer Reference" />
                        </span>
                        <p className="font-mono font-bold text-foreground truncate">
                          {targetDetails?.reference || "—"}
                        </p>
                      </div>
                      <div className="p-3 sm:p-3.5 rounded-xl border border-border/70 bg-card/60 space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                          <T source="Transfer Date" />
                        </span>
                        <p className="font-semibold text-foreground">
                          {formatTargetDate(targetDetails?.occurredAt)}
                        </p>
                      </div>
                      <div className="p-3 sm:p-3.5 rounded-xl border border-border/70 bg-card/60 space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                          <T source="Recorded By" />
                        </span>
                        <p className="font-semibold text-foreground truncate">
                          {targetDetails?.recordedByName || <T source="Platform System" />}
                        </p>
                      </div>
                      <div className="p-3 sm:p-3.5 rounded-xl border border-border/70 bg-card/60 space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                          <T source="Record Logged At" />
                        </span>
                        <p className="font-semibold text-foreground">
                          {formatTargetDate(targetDetails?.createdAt, true)}
                        </p>
                      </div>
                    </div>

                    {/* Linked Booking If Any */}
                    {targetDetails?.bookingOfficialReference && (
                      <div className="p-3 sm:p-4 rounded-xl border border-border/70 bg-card/60 flex items-center justify-between gap-3">
                        <div className="space-y-0.5 min-w-0">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                            <T source="Linked Tour Booking" />
                          </span>
                          <p className="text-xs font-bold text-foreground truncate">
                            {targetDetails.bookingOfficialReference}
                            {targetDetails.bookingLeadGuestName ? <T source={"· {value0}"} values={{ value0: (targetDetails.bookingLeadGuestName) }} /> : ""}
                          </p>
                        </div>
                        {(detail.targetContext?.bookingId || detail.bookingId) && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setShowLinkedBookingManifest(true)}
                            className="h-7 text-xs font-semibold px-2.5 rounded-lg border-primary/30 text-primary hover:bg-primary/10 shrink-0 gap-1"
                          >
                            <Eye className="size-3" />
                            <span><T source="View Tour Manifest" /></span>
                          </Button>
                        )}
                      </div>
                    )}

                    {/* Memo Note */}
                    <div className="p-3.5 sm:p-4 rounded-xl border border-border/70 bg-card/60 space-y-1.5">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                        <T source="Remittance Memo / Note" />
                      </span>
                      <p className="text-xs text-foreground/90 whitespace-pre-wrap leading-relaxed">
                        {targetDetails?.note || <span className="text-muted-foreground italic"><T source="No memo was attached to this transfer." /></span>}
                      </p>
                    </div>

                    {/* Receipt Proof Card */}
                    {targetDetails?.receiptStorageKey ? (
                      <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 sm:p-4 rounded-2xl border border-primary/20 bg-primary/5">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="size-10 rounded-xl bg-primary/10 grid place-items-center text-primary shrink-0">
                            <FileCheck className="size-5" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs sm:text-sm font-bold text-foreground">
                              <T source="Verified Bank Transfer Receipt" />
                            </p>
                            <p className="text-[11px] text-muted-foreground truncate">
                              <T source="Official remittance proof attached to this transfer record." />
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setPreviewReceipt({
                              url: transferReceiptUrl,
                              title: translateUi("Transfer Receipt Proof"),
                              amount: targetDetails?.amount,
                              currencyCode: targetDetails?.currencyCode,
                              reference: targetDetails?.reference ?? undefined,
                            })}
                            className="h-8 text-xs font-semibold px-2.5 rounded-xl border-primary/30 text-primary hover:bg-primary/10 gap-1.5"
                          >
                            <Eye className="size-3.5" />
                            <span><T source="Preview Slip" /></span>
                          </Button>
                          <a
                            href={transferReceiptUrl}
                            download
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center justify-center size-8 rounded-xl border border-border/80 bg-background hover:bg-muted text-foreground transition shadow-2xs"
                            title={translateUi("Download Receipt File")}
                          >
                            <Download className="size-3.5" />
                          </a>
                        </div>
                      </div>
                    ) : (
                      <div className="p-3 sm:p-3.5 rounded-xl border border-dashed border-border/80 bg-muted/20 text-center">
                        <span className="text-xs text-muted-foreground">
                          <T source="No digital bank receipt file is attached to this transfer." />
                        </span>
                      </div>
                    )}
                  </DialogBody>
                </>
              );
            }

            if (detail?.targetType === "ADJUSTMENT") {
              const signedNum = parseFloat(targetDetails?.signedAmount ?? "0");
              const isCredit = signedNum >= 0;

              return (
                <>
                  <DialogHeader className="p-4 sm:px-6 sm:py-4 border-b border-border/60">
                    <div className="flex min-w-0 flex-col gap-1.5">
                      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 pe-10">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-muted-foreground shrink-0 flex items-center gap-1.5">
                            <Scale className="size-3.5 text-primary" />
                            <T source="Manual Ledger Adjustment" />
                          </span>
                          <span className={cn(
                            "rounded-lg px-2 py-0.5 text-[10px] font-bold uppercase",
                            targetDetails?.isReversed
                              ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20"
                              : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
                          )}>
                            {targetDetails?.isReversed ? <T source="Reversed Adjustment" /> : <T source="Active Posting" />}
                          </span>
                        </div>
                      </div>

                      <DialogTitle className="text-base sm:text-lg font-bold tracking-tight text-foreground">
                        <T source="Ledger Balance Adjustment" />
                      </DialogTitle>
                      <DialogDescription className="text-xs text-muted-foreground">
                        <T source="Manual financial credit or charge applied directly to partner account." />
                      </DialogDescription>
                    </div>
                  </DialogHeader>

                  <DialogBody className="p-4 sm:px-6 sm:py-5 space-y-4 overflow-y-auto flex-1">
                    {/* Amount Banner */}
                    <div className={cn(
                      "p-4 sm:p-5 rounded-2xl border shadow-2xs space-y-2",
                      isCredit
                        ? "border-emerald-500/30 bg-emerald-500/5"
                        : "border-rose-500/30 bg-rose-500/5"
                    )}>
                      <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block">
                        <T source="Adjustment Balance Impact" />
                      </span>
                      <div className="flex flex-wrap items-baseline gap-2">
                        <span className={cn(
                          "text-2xl sm:text-3xl font-black tracking-tight",
                          isCredit ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                        )}>
                          {isCredit ? <T source={"+{value0}"} values={{ value0: (formatMoneyValue(signedNum, targetDetails?.currencyCode)) }} /> : formatMoneyValue(signedNum, targetDetails?.currencyCode)}
                        </span>
                        <span className="text-xs font-semibold text-muted-foreground">
                          {isCredit
                            ? <T source="Credit applied to partner balance statement" />
                            : <T source="Debit / charge deducted from partner balance statement" />}
                        </span>
                      </div>
                    </div>

                    {/* Metadata Grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="p-3 sm:p-3.5 rounded-xl border border-border/70 bg-card/60 space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                          <T source="Posting Date" />
                        </span>
                        <p className="font-semibold text-foreground">
                          {formatTargetDate(targetDetails?.postedAt, true)}
                        </p>
                      </div>
                      <div className="p-3 sm:p-3.5 rounded-xl border border-border/70 bg-card/60 space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                          <T source="Created By" />
                        </span>
                        <p className="font-semibold text-foreground truncate">
                          {targetDetails?.createdByName || <T source="Finance Auditor" />}
                        </p>
                      </div>
                      <div className="p-3 sm:p-3.5 rounded-xl border border-border/70 bg-card/60 space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                          <T source="Adjustment Origin" />
                        </span>
                        <p className="font-semibold text-foreground">
                          {targetDetails?.origin || <T source={"MANUAL"} />}
                        </p>
                      </div>
                      <div className="p-3 sm:p-3.5 rounded-xl border border-border/70 bg-card/60 space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                          <T source="Partner Agency" />
                        </span>
                        <p className="font-semibold text-foreground truncate">
                          {targetDetails?.partnerCompanyName || detail.partnerCompany?.legalName || "—"}
                        </p>
                      </div>
                    </div>

                    {/* Linked Booking If Any */}
                    {targetDetails?.bookingOfficialReference && (
                      <div className="p-3 sm:p-4 rounded-xl border border-border/70 bg-card/60 flex items-center justify-between gap-3">
                        <div className="space-y-0.5 min-w-0">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                            <T source="Linked Tour Booking" />
                          </span>
                          <p className="text-xs font-bold text-foreground truncate">
                            {targetDetails.bookingOfficialReference}
                            {targetDetails.bookingLeadGuestName ? <T source={"· {value0}"} values={{ value0: (targetDetails.bookingLeadGuestName) }} /> : ""}
                          </p>
                        </div>
                        {(detail.targetContext?.bookingId || detail.bookingId) && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setShowLinkedBookingManifest(true)}
                            className="h-7 text-xs font-semibold px-2.5 rounded-lg border-primary/30 text-primary hover:bg-primary/10 shrink-0 gap-1"
                          >
                            <Eye className="size-3" />
                            <span><T source="View Tour Manifest" /></span>
                          </Button>
                        )}
                      </div>
                    )}

                    {/* Memo */}
                    <div className="p-3.5 sm:p-4 rounded-xl border border-border/70 bg-card/60 space-y-1.5">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                        <T source="Audit Memo / Reason" />
                      </span>
                      <p className="text-xs text-foreground/90 whitespace-pre-wrap leading-relaxed">
                        {targetDetails?.memo || <span className="text-muted-foreground italic"><T source="No memo recorded." /></span>}
                      </p>
                    </div>

                    {/* Reversal Notice */}
                    {targetDetails?.isReversed && (
                      <div className="p-3 sm:p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/10 flex items-center gap-2.5 text-xs text-amber-800 dark:text-amber-200">
                        <AlertTriangle className="size-4 text-amber-500 shrink-0" />
                        <span><T source="This manual adjustment has been reversed in the ledger." /></span>
                      </div>
                    )}
                  </DialogBody>
                </>
              );
            }

            if (detail?.targetType === "STATEMENT" || detail?.targetType === "STATEMENT_LINE") {
              const stmtId = targetDetails?.statementId || detail.targetId;
              const statementPdfUrl = mode === "partner"
                ? `/api/partner/statements/${encodeURIComponent(stmtId)}/pdf`
                : `/api/platform/statements/${encodeURIComponent(stmtId)}/pdf`;

              return (
                <>
                  <DialogHeader className="p-4 sm:px-6 sm:py-4 border-b border-border/60">
                    <div className="flex min-w-0 flex-col gap-1.5">
                      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 pe-10">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-muted-foreground shrink-0 flex items-center gap-1.5">
                            <FileText className="size-3.5 text-primary" />
                            <T source="Monthly Statement of Account" />
                          </span>
                          <span className="rounded-lg border border-border/80 bg-muted/60 px-2 py-0.5 text-[10px] font-bold text-foreground uppercase">
                            {localizedCode(targetDetails?.status ?? "PREPARED", translateUi)}
                          </span>
                          {targetDetails?.statementId && (
                            <span className="rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 font-mono text-[11px] font-bold text-primary shrink-0">
                              {targetDetails.statementId.slice(0, 8)}...
                            </span>
                          )}
                        </div>
                      </div>

                      <DialogTitle className="text-base sm:text-lg font-bold tracking-tight text-foreground">
                        <T source="Partner Statement & Balance Reconciliation" />
                      </DialogTitle>
                      <DialogDescription className="text-xs text-muted-foreground">
                        <T source="Audited billing period statement with full balance calculation." />
                      </DialogDescription>
                    </div>
                  </DialogHeader>

                  <DialogBody className="p-4 sm:px-6 sm:py-5 space-y-4 overflow-y-auto flex-1">
                    {/* Disputed Line Callout */}
                    {detail.targetType === "STATEMENT_LINE" && targetDetails?.line && (
                      <div className="p-3.5 sm:p-4 rounded-2xl border border-amber-500/30 bg-amber-500/10 space-y-2">
                        <div className="flex items-center gap-2">
                          <AlertCircle className="size-4 text-amber-500 shrink-0" />
                          <span className="text-xs font-bold text-foreground">
                            <T source="Disputed Statement Line Item" />
                          </span>
                        </div>
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <span className="text-lg sm:text-xl font-black text-foreground">
                            {formatMoneyValue(targetDetails.line.signedAmount, targetDetails.currencyCode)}
                          </span>
                          <span className="text-xs text-muted-foreground font-medium">
                            {localizedCode(targetDetails.line.type, translateUi)} · {formatTargetDate(targetDetails.line.postedAt)}
                          </span>
                        </div>
                        {targetDetails.line.memo && (
                          <p className="text-xs text-foreground/80 font-mono">
                            {targetDetails.line.memo}
                          </p>
                        )}
                        {targetDetails.line.bookingOfficialReference && (
                          <div className="pt-1 flex items-center justify-between gap-2 border-t border-amber-500/20">
                            <span className="text-xs text-muted-foreground">
                              {targetDetails.line.bookingOfficialReference}
                              {targetDetails.line.bookingLeadGuestName ? <T source={"· {value0}"} values={{ value0: (targetDetails.line.bookingLeadGuestName) }} /> : ""}
                            </span>
                            {(detail.targetContext?.bookingId || detail.bookingId) && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => setShowLinkedBookingManifest(true)}
                                className="h-6 text-[11px] font-semibold px-2 rounded-lg border-primary/30 text-primary hover:bg-primary/10 gap-1"
                              >
                                <Eye className="size-3" />
                                <span><T source="View Tour Manifest" /></span>
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Statement Balances Snapshot */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="p-3 sm:p-4 rounded-xl border border-border/80 bg-card/60 space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                          <T source="Opening Balance" />
                        </span>
                        <p className="text-base sm:text-lg font-black text-foreground">
                          {formatMoneyValue(targetDetails?.openingBalance, targetDetails?.currencyCode)}
                        </p>
                      </div>
                      <div className="p-3 sm:p-4 rounded-xl border border-border/80 bg-card/60 space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                          <T source="Closing Balance" />
                        </span>
                        <p className="text-base sm:text-lg font-black text-primary">
                          {formatMoneyValue(targetDetails?.closingBalance, targetDetails?.currencyCode)}
                        </p>
                      </div>
                      <div className="p-3 sm:p-4 rounded-xl border border-border/80 bg-card/60 space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                          <T source="Reconciled Items" />
                        </span>
                        <p className="text-base sm:text-lg font-black text-foreground">
                          {targetDetails?.lineCount ?? "—"} <span className="text-xs font-normal text-muted-foreground"><T source="lines" /></span>
                        </p>
                      </div>
                    </div>

                    {/* Metadata Grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="p-3 sm:p-3.5 rounded-xl border border-border/70 bg-card/60 space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                          <T source="Billing Period" />
                        </span>
                        <p className="font-semibold text-foreground">
                          {formatTargetDate(targetDetails?.periodStart)} – {formatTargetDate(targetDetails?.periodEnd)}
                        </p>
                      </div>
                      <div className="p-3 sm:p-3.5 rounded-xl border border-border/70 bg-card/60 space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                          <T source="Issued Date" />
                        </span>
                        <p className="font-semibold text-foreground">
                          {targetDetails?.issuedAt ? formatTargetDate(targetDetails.issuedAt) : <T source="Draft / Unissued" />}
                        </p>
                      </div>
                      <div className="p-3 sm:p-3.5 rounded-xl border border-border/70 bg-card/60 space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                          <T source="Prepared By" />
                        </span>
                        <p className="font-semibold text-foreground truncate">
                          {targetDetails?.preparedByName || <T source="System" />}
                        </p>
                      </div>
                      <div className="p-3 sm:p-3.5 rounded-xl border border-border/70 bg-card/60 space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                          <T source="Partner Agency" />
                        </span>
                        <p className="font-semibold text-foreground truncate">
                          {targetDetails?.partnerCompanyName || detail.partnerCompany?.legalName || "—"}
                        </p>
                      </div>
                    </div>

                    {/* Actions Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 sm:p-4 rounded-2xl border border-border/80 bg-muted/20">
                      <div className="space-y-0.5">
                        <p className="text-xs font-bold text-foreground">
                          <T source="Official Statement Document" />
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          <T source="Download or view the official signed statement PDF." />
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button asChild size="sm" className="h-8 rounded-xl text-xs font-semibold gap-1.5 shadow-2xs">
                          <a href={statementPdfUrl} target="_blank" rel="noreferrer">
                            <Download className="size-3.5" />
                            <span><T source="Download Official Statement PDF" /></span>
                          </a>
                        </Button>
                      </div>
                    </div>
                  </DialogBody>
                </>
              );
            }

            if (detail?.targetType === "WALLET_TOP_UP") {
              const topUpReceiptUrl = targetDetails?.receipt?.id ? (
                mode === "partner"
                  ? `/api/partner/wallet/accounts/${encodeURIComponent(detail.partnerCompanyId)}/receipts/${encodeURIComponent(targetDetails.receipt.id)}`
                  : `/api/platform/wallet/accounts/${encodeURIComponent(detail.partnerCompanyId)}/receipts/${encodeURIComponent(targetDetails.receipt.id)}`
              ) : null;

              return (
                <>
                  <DialogHeader className="p-4 sm:px-6 sm:py-4 border-b border-border/60">
                    <div className="flex min-w-0 flex-col gap-1.5">
                      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 pe-10">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-muted-foreground shrink-0 flex items-center gap-1.5">
                            <Wallet className="size-3.5 text-primary" />
                            <T source="Partner Wallet Top-Up" />
                          </span>
                          <span className="rounded-lg border border-border/80 bg-muted/60 px-2 py-0.5 text-[10px] font-bold text-foreground uppercase">
                            {localizedCode(targetDetails?.status ?? "PENDING_REVIEW", translateUi)}
                          </span>
                          {targetDetails?.reference && (
                            <span className="rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 font-mono text-[11px] font-bold text-primary shrink-0">
                              {targetDetails.reference}
                            </span>
                          )}
                        </div>
                      </div>

                      <DialogTitle className="text-base sm:text-lg font-bold tracking-tight text-foreground">
                        <T source="Wallet Balance Top-Up Request" />
                      </DialogTitle>
                      <DialogDescription className="text-xs text-muted-foreground">
                        <T source="Funds deposit request, payment evidence, and commercial ledger credit status." />
                      </DialogDescription>
                    </div>
                  </DialogHeader>

                  <DialogBody className="p-4 sm:px-6 sm:py-5 space-y-4 overflow-y-auto flex-1">
                    {/* Hero Amount */}
                    <div className="p-4 sm:p-5 rounded-2xl border border-border/80 bg-linear-to-br from-card via-card to-muted/30 shadow-2xs space-y-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block">
                        <T source="Deposit Request Amount" />
                      </span>
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="text-2xl sm:text-3xl font-black tracking-tight text-foreground">
                          {formatMoneyValue(targetDetails?.amount, targetDetails?.currencyCode)}
                        </span>
                        {targetDetails?.creditedUsd && (
                          <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                            <T source="Credited" />: {formatMoneyValue(targetDetails.creditedUsd, "USD")}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Metadata Grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="p-3 sm:p-3.5 rounded-xl border border-border/70 bg-card/60 space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                          <T source="Payment Method" />
                        </span>
                        <p className="font-semibold text-foreground truncate">
                          {targetDetails?.methodName || targetDetails?.methodKind || <T source="Bank Transfer" />}
                        </p>
                      </div>
                      <div className="p-3 sm:p-3.5 rounded-xl border border-border/70 bg-card/60 space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                          <T source="Wire Reference" />
                        </span>
                        <p className="font-mono font-bold text-foreground truncate">
                          {targetDetails?.reference || "—"}
                        </p>
                      </div>
                      <div className="p-3 sm:p-3.5 rounded-xl border border-border/70 bg-card/60 space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                          <T source="Payment Date" />
                        </span>
                        <p className="font-semibold text-foreground">
                          {targetDetails?.paymentDate ? formatTargetDate(targetDetails.paymentDate) : "—"}
                        </p>
                      </div>
                      <div className="p-3 sm:p-3.5 rounded-xl border border-border/70 bg-card/60 space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                          <T source="Submitted At" />
                        </span>
                        <p className="font-semibold text-foreground">
                          {formatTargetDate(targetDetails?.createdAt, true)}
                        </p>
                      </div>
                    </div>

                    {/* Memo Note */}
                    <div className="p-3.5 sm:p-4 rounded-xl border border-border/70 bg-card/60 space-y-1.5">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                        <T source="Partner Note / Memo" />
                      </span>
                      <p className="text-xs text-foreground/90 whitespace-pre-wrap leading-relaxed">
                        {targetDetails?.note || <span className="text-muted-foreground italic"><T source="No memo provided." /></span>}
                      </p>
                    </div>

                    {/* Deposit Proof Receipt */}
                    {targetDetails?.receipt && topUpReceiptUrl ? (
                      <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 sm:p-4 rounded-2xl border border-primary/20 bg-primary/5">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="size-10 rounded-xl bg-primary/10 grid place-items-center text-primary shrink-0">
                            <FileCheck className="size-5" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs sm:text-sm font-bold text-foreground truncate">
                              {targetDetails.receipt.originalFileName}
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                              {formatByteSize(targetDetails.receipt.byteSize)} · <T source="Attached Bank Slip Proof" />
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setPreviewReceipt({
                              url: topUpReceiptUrl,
                              title: translateUi("Deposit Slip Proof"),
                              originalFileName: targetDetails.receipt?.originalFileName,
                              amount: targetDetails?.amount,
                              currencyCode: targetDetails?.currencyCode,
                              reference: targetDetails?.reference ?? undefined,
                            })}
                            className="h-8 text-xs font-semibold px-2.5 rounded-xl border-primary/30 text-primary hover:bg-primary/10 gap-1.5"
                          >
                            <Eye className="size-3.5" />
                            <span><T source="Preview Proof" /></span>
                          </Button>
                          <a
                            href={topUpReceiptUrl}
                            download
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center justify-center size-8 rounded-xl border border-border/80 bg-background hover:bg-muted text-foreground transition shadow-2xs"
                            title={translateUi("Download Receipt File")}
                          >
                            <Download className="size-3.5" />
                          </a>
                        </div>
                      </div>
                    ) : (
                      <div className="p-3 sm:p-3.5 rounded-xl border border-dashed border-border/80 bg-muted/20 text-center">
                        <span className="text-xs text-muted-foreground">
                          <T source="No payment receipt proof attached." />
                        </span>
                      </div>
                    )}
                  </DialogBody>
                </>
              );
            }

            if (detail?.targetType === "WALLET_PAYOUT") {
              const payoutReceiptUrl = targetDetails?.attempt?.receipt?.id ? (
                mode === "partner"
                  ? `/api/partner/wallet/accounts/${encodeURIComponent(detail.partnerCompanyId)}/receipts/${encodeURIComponent(targetDetails.attempt.receipt.id)}`
                  : `/api/platform/wallet/accounts/${encodeURIComponent(detail.partnerCompanyId)}/receipts/${encodeURIComponent(targetDetails.attempt.receipt.id)}`
              ) : null;

              return (
                <>
                  <DialogHeader className="p-4 sm:px-6 sm:py-4 border-b border-border/60">
                    <div className="flex min-w-0 flex-col gap-1.5">
                      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 pe-10">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-muted-foreground shrink-0 flex items-center gap-1.5">
                            <ArrowUpRight className="size-3.5 text-primary" />
                            <T source="Partner Wallet Payout & Withdrawal" />
                          </span>
                          <span className="rounded-lg border border-border/80 bg-muted/60 px-2 py-0.5 text-[10px] font-bold text-foreground uppercase">
                            {localizedCode(targetDetails?.status ?? "PENDING_REVIEW", translateUi)}
                          </span>
                        </div>
                      </div>

                      <DialogTitle className="text-base sm:text-lg font-bold tracking-tight text-foreground">
                        <T source="Commercial Wallet Payout Request" />
                      </DialogTitle>
                      <DialogDescription className="text-xs text-muted-foreground">
                        <T source="Direct bank transfer withdrawal from commercial wallet balance." />
                      </DialogDescription>
                    </div>
                  </DialogHeader>

                  <DialogBody className="p-4 sm:px-6 sm:py-5 space-y-4 overflow-y-auto flex-1">
                    {/* Hero Amount */}
                    <div className="p-4 sm:p-5 rounded-2xl border border-border/80 bg-linear-to-br from-card via-card to-muted/30 shadow-2xs space-y-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block">
                        <T source="Payout Withdrawal Amount" />
                      </span>
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="text-2xl sm:text-3xl font-black tracking-tight text-foreground">
                          {formatMoneyValue(targetDetails?.payoutAmount, targetDetails?.payoutCurrency)}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          <T source="Source" />: {formatMoneyValue(targetDetails?.sourceAmount, targetDetails?.sourceCurrency)} · <T source="Fee" />: {formatMoneyValue(targetDetails?.feeAmount, targetDetails?.sourceCurrency)}
                        </span>
                      </div>
                    </div>

                    {/* Destination Bank Account */}
                    <div className="p-3.5 sm:p-4 rounded-xl border border-border/70 bg-card/60 space-y-1">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                        <T source="Destination Bank Account" />
                      </span>
                      <p className="text-xs font-bold text-foreground">
                        {targetDetails?.destinationLabel || <T source="Commercial Bank Account" />}
                      </p>
                      {targetDetails?.destinationMasked && (
                        <p className="font-mono text-xs text-muted-foreground">
                          {targetDetails.destinationMasked}
                        </p>
                      )}
                    </div>

                    {/* Metadata Grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="p-3 sm:p-3.5 rounded-xl border border-border/70 bg-card/60 space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                          <T source="Funding Source" />
                        </span>
                        <p className="font-semibold text-foreground">
                          {targetDetails?.fundingSource || <T source={"WALLET"} />}
                        </p>
                      </div>
                      <div className="p-3 sm:p-3.5 rounded-xl border border-border/70 bg-card/60 space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                          <T source="Requested At" />
                        </span>
                        <p className="font-semibold text-foreground">
                          {formatTargetDate(targetDetails?.createdAt, true)}
                        </p>
                      </div>
                    </div>

                    {/* Execution Attempt & Remittance Proof */}
                    {targetDetails?.attempt && (
                      <div className="p-3.5 sm:p-4 rounded-xl border border-border/70 bg-card/60 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                            <T source="Bank Transfer Execution" />
                          </span>
                          <span className="rounded-md border border-border/80 bg-muted/60 px-2 py-0.5 text-[10px] font-bold text-foreground">
                            {localizedCode(targetDetails.attempt.status, translateUi)}
                          </span>
                        </div>
                        <p className="text-xs font-mono text-foreground truncate">
                          <T source="External Reference" />: {targetDetails.attempt.externalReference || "—"}
                        </p>
                        {targetDetails.attempt.occurredAt && (
                          <p className="text-xs text-muted-foreground">
                            <T source="Executed Date" />: {formatTargetDate(targetDetails.attempt.occurredAt)}
                          </p>
                        )}
                        {payoutReceiptUrl && (
                          <div className="pt-2 flex items-center justify-between gap-2 border-t border-border/60">
                            <span className="text-xs font-semibold text-foreground">
                              <T source="Bank Wire Remittance Slip" />
                            </span>
                            <div className="flex items-center gap-1.5">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => setPreviewReceipt({
                                  url: payoutReceiptUrl,
                                  title: translateUi("Remittance Slip Proof"),
                                  amount: targetDetails?.payoutAmount,
                                  currencyCode: targetDetails?.payoutCurrency,
                                  reference: targetDetails?.attempt?.externalReference ?? undefined,
                                })}
                                className="h-7 text-xs font-semibold px-2 rounded-lg border-primary/30 text-primary hover:bg-primary/10 gap-1"
                              >
                                <Eye className="size-3" />
                                <span><T source="Preview Slip" /></span>
                              </Button>
                              <a
                                href={payoutReceiptUrl}
                                download
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center justify-center size-7 rounded-lg border border-border/80 bg-background hover:bg-muted text-foreground transition shadow-2xs"
                                title={translateUi("Download Receipt File")}
                              >
                                <Download className="size-3" />
                              </a>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </DialogBody>
                </>
              );
            }

            if (detail?.targetType === "WALLET_OPERATION") {
              return (
                <>
                  <DialogHeader className="p-4 sm:px-6 sm:py-4 border-b border-border/60">
                    <div className="flex min-w-0 flex-col gap-1.5">
                      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 pe-10">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-muted-foreground shrink-0 flex items-center gap-1.5">
                            <Activity className="size-3.5 text-primary" />
                            <T source="Wallet Ledger Operation" />
                          </span>
                          <span className="rounded-lg border border-border/80 bg-muted/60 px-2 py-0.5 font-mono text-[10px] font-bold text-foreground uppercase">
                            {targetDetails?.action || <T source={"FINANCIAL_OPERATION"} />}
                          </span>
                        </div>
                      </div>

                      <DialogTitle className="text-base sm:text-lg font-bold tracking-tight text-foreground">
                        <T source="Immutable Wallet Operation" />
                      </DialogTitle>
                      <DialogDescription className="text-xs text-muted-foreground">
                        <T source="Financial ledger transaction logged directly to partner wallet balance." />
                      </DialogDescription>
                    </div>
                  </DialogHeader>

                  <DialogBody className="p-4 sm:px-6 sm:py-5 space-y-4 overflow-y-auto flex-1">
                    {/* Reason */}
                    <div className="p-4 rounded-xl border border-border/70 bg-card/60 space-y-1">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                        <T source="Operation Rationale / Reason" />
                      </span>
                      <p className="text-xs font-semibold text-foreground whitespace-pre-wrap leading-relaxed">
                        {targetDetails?.reason || <span className="text-muted-foreground italic"><T source="No rationale recorded." /></span>}
                      </p>
                    </div>

                    {/* Metadata Grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="p-3 sm:p-3.5 rounded-xl border border-border/70 bg-card/60 space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                          <T source="Business Key" />
                        </span>
                        <p className="font-mono text-xs font-semibold text-foreground truncate">
                          {targetDetails?.businessKey || "—"}
                        </p>
                      </div>
                      <div className="p-3 sm:p-3.5 rounded-xl border border-border/70 bg-card/60 space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                          <T source="Logged At" />
                        </span>
                        <p className="font-semibold text-foreground">
                          {formatTargetDate(targetDetails?.createdAt, true)}
                        </p>
                      </div>
                      <div className="p-3 sm:p-3.5 rounded-xl border border-border/70 bg-card/60 space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                          <T source="Source Entity" />
                        </span>
                        <p className="font-mono text-xs text-foreground truncate">
                          {targetDetails?.sourceType}: {targetDetails?.sourceId}
                        </p>
                      </div>
                      <div className="p-3 sm:p-3.5 rounded-xl border border-border/70 bg-card/60 space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                          <T source="Partner Agency" />
                        </span>
                        <p className="font-semibold text-foreground truncate">
                          {targetDetails?.partnerCompanyName || detail.partnerCompany?.legalName || "—"}
                        </p>
                      </div>
                    </div>
                  </DialogBody>
                </>
              );
            }

            // Fallback for any other record or unhandled target
            return (
              <>
                <DialogHeader className="p-3.5 sm:px-6 sm:py-4 border-b border-border/60">
                  <div className="flex min-w-0 flex-col gap-1.5">
                    <div className="flex min-w-0 flex-wrap items-start justify-between gap-2 pe-10">
                      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                        <span className="text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-muted-foreground shrink-0">
                          <T source="Target record" />
                        </span>
                        {detail?.targetType && (
                          <span className="rounded-lg border border-border/80 bg-muted/60 px-2 py-0.5 text-[10px] font-bold text-foreground uppercase">
                            {localizedCode(detail.targetType, translateUi)}
                          </span>
                        )}
                        {detail?.targetContext?.label && (
                          <span className="min-w-0 max-w-full break-all rounded-xl border border-primary/30 bg-primary/10 px-2 sm:px-2.5 py-0.5 font-mono text-[11px] sm:text-xs font-bold text-primary">
                            {detail.targetContext.label}
                          </span>
                        )}
                      </div>
                    </div>

                    <DialogTitle className="text-base sm:text-lg font-bold tracking-tight text-foreground truncate">
                      <T source="Target Record Details" />
                    </DialogTitle>
                  </div>
                </DialogHeader>

                <DialogBody className="space-y-3 sm:space-y-4 p-3.5 sm:px-6 sm:py-5 pt-2 sm:pt-2 overflow-y-auto flex-1">
                  {(detail?.targetContext?.bookingId || detail?.bookingId) ? (
                    <BookingManifestPanel
                      key={detail.targetContext?.bookingId || detail.bookingId || "manifest"}
                      base={mode === "partner" ? "/api/partner/bookings" : "/api/platform/bookings"}
                      bookingId={detail.targetContext?.bookingId || detail.bookingId || ""}
                      targetSection={null}
                      onAccessLost={() => {
                        toast.error(translateUi("The booking was not found."));
                        setViewingRecordModal(false);
                      }}
                    />
                  ) : (
                    <div className="p-6 rounded-2xl border border-border/80 bg-muted/20 space-y-4">
                      <div className="space-y-1">
                        <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
                          <T source="Target record" />
                        </span>
                        <p className="font-mono text-sm font-semibold text-foreground">
                          {detail?.targetContext?.label || detail?.targetId}
                        </p>
                      </div>
                    </div>
                  )}
                </DialogBody>
              </>
            );
          })()}

          <DialogFooter className="p-3 sm:px-6 sm:py-4 flex items-center justify-between gap-2 border-t border-border/60 bg-muted/20 shrink-0">
            {detail?.targetContext?.path ? (
              <Button asChild variant="outline" size="sm" className="h-9 rounded-xl text-xs font-semibold gap-1.5">
                <Link
                  href={
                    mode === "partner" && detail.targetContext.path.startsWith("/bookings")
                      ? `/partner${detail.targetContext.path}`
                      : mode === "partner" && detail.targetContext.path.startsWith("/statements")
                      ? `/partner${detail.targetContext.path}`
                      : mode === "partner" && detail.targetContext.path.startsWith("/wallets")
                      ? "/partner/wallet"
                      : detail.targetContext.path
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLink className="size-3.5" />
                  <span><T source="Open in New Tab" /></span>
                </Link>
              </Button>
            ) : <div />}
            <DialogClose asChild>
              <Button
                type="button"
                variant="outline"
                className="w-full sm:w-auto h-9 rounded-full! px-4 text-xs font-semibold"
              >
                <T source="Close" />
              </Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </DialogRoot>

      {/* Modern High-Resolution Receipt Preview Lightbox for Transfers & Proofs */}
      {previewReceipt && <ReceiptPreviewDialog
        open={Boolean(previewReceipt)}
        onOpenChange={(open) => !open && setPreviewReceipt(null)}
        info={previewReceipt}
      />}
    </div>
  );
}
