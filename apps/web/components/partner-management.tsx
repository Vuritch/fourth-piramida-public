"use client";
import { Can } from "@/components/access-provider";
import { MemoizedListItem } from "@/components/ui/memoized-list-item";
import { useStableRecords } from "@/lib/use-stable-records";
import { useCommittedCallback } from "@/lib/use-committed-callback";
import { useMediaQuery } from "@/lib/use-media-query";
import { Pagination, useCursorPagination } from "@/components/ui/pagination";
import { requestErrorMessage, readApiData, fetchApiResponse as fetch } from "@/lib/api-fetch";

import { LocalizedCode, localizedCode } from "@/components/localized-code";
import { T, useT } from "@/components/localization-provider";
import { currentUiLocale, uiDateTimeFormat } from "@/lib/locale-format";

import Link from "next/link";
import {
  AlertTriangle,
  Archive,
  ArrowUpRight,
  Ban,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Coins,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  KeyRound,
  Layers,
  LayoutGrid,
  List,
  LoaderCircle,
  MailPlus,
  MapPin,
  MessageCircle,
  MoreHorizontal,
  Phone,
  Plus,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";

import { PageHeader } from "@/components/page-header";
import { PartnerDialog } from "@/components/partner-dialog";
import { Button } from "@/components/access-button";
import { AnimatedTabs } from "@/components/ui/animated-tabs";
import { NumberTicker } from "@/components/ui/number-ticker";
import { StatusBeacon } from "@/components/ui/status-beacon";
import { toast } from "@/components/ui/toast";
import {
  ActionMenu,
  ActionMenuItem,
  ActionMenuSeparator,
} from "@/components/ui/action-menu";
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
import { cn } from "@/lib/utils";

const partnerStatuses = [
  "DRAFT",
  "PENDING_REVIEW",
  "CHANGES_REQUESTED",
  "ACTIVE",
  "SUSPENDED",
  "REJECTED",
  "ARCHIVED",
] as const;

export type PartnerStatus = (typeof partnerStatuses)[number];

export type PartnerCompany = Readonly<{
  id: string;
  legalName: string;
  displayName: string | null;
  status: PartnerStatus;
  createdAt: string;
  updatedAt: string;
  country?: string | null;
  city?: string | null;
  businessType?: string | null;
  website?: string | null;
  contactName?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  preferredSettlementCurrency?: string | null;
  negativeWalletWarningEnabled?: boolean;
  estimatedMonthlyVolume?: string | null;
  applicationNotes?: string | null;
}>;

type PartnerPage = Readonly<{
  items: readonly PartnerCompany[];
  nextCursor: string | null;
  total: number;
  stats: {
    total: number;
    active: number;
    pending: number;
    changesRequested: number;
    drafts: number;
    inactive: number;
    archived: number;
  };
}>;
type PartnerListResponse = Readonly<{ data: PartnerPage }>;

function formatStatus(status: PartnerStatus): string {
  return status
    .toLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function formatDate(value: string): string {
  try {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return uiDateTimeFormat(currentUiLocale(), { dateStyle: "medium" }).format(date);
  } catch {
    return value;
  }
}

function getPartnerInitials(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "P"
  );
}

function getWhatsAppHref(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/[^0-9]/g, "");
  return digits ? `https://wa.me/${digits}` : null;
}

function getPhoneHref(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const cleaned = phone.replace(/[^0-9+]/g, "");
  return cleaned ? `tel:${cleaned}` : null;
}

function redirectToLogin(): never {
  window.location.assign("/login");
  throw new Error("Session expired.");
}

async function loadPartners(
  cursor: string | null,
  status: string,
  search: string,
  size: number
): Promise<PartnerPage> {
  const params = new URLSearchParams({
    paged: "1",
    limit: String(size),
    ...(cursor ? { cursor } : {}),
    ...(status !== "ALL" ? { status } : {}),
    ...(search ? { search } : {}),
  });
  const response = await fetch(`/api/platform/partners?${params}`, {
    method: "GET",
    cache: "no-store",
  });

  if (response.status === 401) {
    return redirectToLogin();
  }

  if (!response.ok) {
    throw new Error("Unable to load partner companies.");
  }

  const payload = (await response.json()) as PartnerListResponse;
  const page = payload.data;
  if (!page || !Array.isArray(page.items) || !page.items.every(item => item && typeof item.id === "string" && typeof item.legalName === "string" && (partnerStatuses as readonly string[]).includes(item.status)) ||
    !Number.isInteger(page.total) || page.total < 0 || !(page.nextCursor === null || typeof page.nextCursor === "string") || !page.stats || ["total", "active", "pending", "changesRequested", "drafts", "inactive", "archived"].some(key => !Number.isInteger(page.stats[key as keyof typeof page.stats]) || page.stats[key as keyof typeof page.stats] < 0))
    throw new Error("The service returned invalid Partners. Retry before continuing.");
  return payload.data;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function exportPartnersCsv(items: readonly PartnerCompany[], filename?: string) {
  const headers = [
    "Partner ID",
    "Display Name",
    "Legal Name",
    "Status",
    "Country",
    "City",
    "Business Type",
    "Currency",
    "Contact Name",
    "Contact Email",
    "Contact Phone",
    "Registered Date",
  ];
  const rows = items.map((p) => [
    p.id,
    p.displayName ?? "",
    p.legalName,
    p.status,
    p.country ?? "",
    p.city ?? "",
    p.businessType ?? "",
    p.preferredSettlementCurrency ?? "",
    p.contactName ?? "",
    p.contactEmail ?? "",
    p.contactPhone ?? "",
    p.createdAt ? p.createdAt.slice(0, 10) : "",
  ]);

  const escapeCsv = (val: string) => {
    let str = String(val);
    if (/^[\s]*[=+\-@]/.test(str)) str = `'${str}`;
    return `"${str.replaceAll('"', '""')}"`;
  };
  const csvContent = [
    headers.map(escapeCsv).join(","),
    ...rows.map((r) => r.map(escapeCsv).join(",")),
  ].join("\r\n");

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  downloadBlob(blob, filename ?? `partners-export-${new Date().toISOString().slice(0, 10)}.csv`);
}

export function PartnerManagement() {
  const translateUi = useT();
  const [partners, setPartners] = useState<readonly PartnerCompany[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [filteredTotal, setFilteredTotal] = useState(0);
  const [stats, setStats] = useState({
    total: 0,
    active: 0,
    pending: 0,
    changesRequested: 0,
    drafts: 0,
    inactive: 0,
    archived: 0,
  });
  const [isExporting, setIsExporting] = useState(false);
  const [exportDialogOpen, setExportDialogOpen] = useState(false);

  async function handleExportAllMatching() {
    setIsExporting(true);
    try {
      const params = new URLSearchParams();
      params.set("format", "csv");
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      if (searchTerm) params.set("search", searchTerm);
      const res = await fetch(`/api/platform/partners?${params.toString()}`);
      if (!res.ok) await readApiData(res, "Unable to export partners. Please try again.");
      const returnedCount = res.headers.get("x-total-count");
      const actualCount = returnedCount === null ? filteredTotal : Number(returnedCount);
      const blob = await res.blob();
      const dateStr = new Date().toISOString().slice(0, 10);
      downloadBlob(blob, `partners-export-all-${actualCount}-${dateStr}.csv`);
      toast.success(translateUi("Export completed ({count} partners).", { count: actualCount }));
      setExportDialogOpen(false);
    } catch (err) {
      toast.error(translateUi(requestErrorMessage(err, "Export failed.")));
    } finally {
      setIsExporting(false);
    }
  }

  function handleExportVisible() {
    const dateStr = new Date().toISOString().slice(0, 10);
    exportPartnersCsv(filteredPartners, `partners-export-visible-${filteredPartners.length}-${dateStr}.csv`);
    toast.success(translateUi("Export completed ({count} partners).", { count: filteredPartners.length }));
  }

  async function handleExportSelected() {
    if (selectedIds.length > 500) {
      toast.error(translateUi("Select up to {limit} agencies per export.", { limit: 500 }));
      return;
    }
    try {
      setIsExporting(true);
      const res = await fetch("/api/platform/partners/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: selectedIds }),
      });
      if (!res.ok) await readApiData(res, "Unable to export partners. Please try again.");
      const countHeader = res.headers.get("x-total-count");
      const actualCount = countHeader ? parseInt(countHeader, 10) : selectedIds.length;
      const blob = await res.blob();
      const dateStr = new Date().toISOString().slice(0, 10);
      downloadBlob(blob, `partners-export-selected-${actualCount}-${dateStr}.csv`);
      toast.success(translateUi("Export completed ({count} partners).", { count: actualCount }));
      setExportDialogOpen(false);
    } catch (err) {
      toast.error(translateUi(requestErrorMessage(err, "Export failed.")));
    } finally {
      setIsExporting(false);
    }
  }

  function handleClickExport() {
    if (filteredTotal > filteredPartners.length) {
      setExportDialogOpen(true);
    } else {
      void handleExportAllMatching();
    }
  }

  const requestSequence = useRef(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // View Mode: Table vs Grid Cards
  const [viewMode, setViewMode] = useState<"table" | "grid">("table");

  // Multi-Selection State
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Search & Filter
  const [searchQuery, setSearchQuery] = useState("");
  const searchTerm = searchQuery.trim();
  const [searchReset, setSearchReset] = useState(0);
  function resetSearch() { setSearchQuery(""); setSearchReset((value) => value + 1); }
  const [statusFilter, setStatusFilter] = useState<"ALL" | PartnerStatus>("ALL");


  const pagination = useCursorPagination(JSON.stringify([statusFilter, searchTerm]));

  // Onboarding Dialog Overlay State
  const [dialogOpen, setDialogOpen] = useState(false);

  // Quick Invite Modal State
  const [invitePartner, setInvitePartner] = useState<PartnerCompany | null>(null);
  const [inviteName, setInviteName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [generatedInviteUrl, setGeneratedInviteUrl] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Quick Status Transition Modal State
  const [statusModalPartner, setStatusModalPartner] = useState<PartnerCompany | null>(null);
  const [targetStatus, setTargetStatus] = useState<PartnerStatus | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusReason, setStatusReason] = useState("");
  const [statusWarningEnabled, setStatusWarningEnabled] = useState(false);
  const [togglingWarningId, setTogglingWarningId] = useState<string | null>(null);


  // Copied Partner ID state
  const [copiedPartnerId, setCopiedPartnerId] = useState<string | null>(null);

  // Password Reset Link State
  const [resetResult, setResetResult] = useState<{ resetUrl: string; email: string; name: string; expiresAt: string } | null>(null);
  const [isGeneratingReset, setIsGeneratingReset] = useState(false);
  const [resetPartnerId, setResetPartnerId] = useState<string | null>(null);
  const [copiedResetUrl, setCopiedResetUrl] = useState(false);

  const refreshPartners = useCallback(
    async (showRefreshState = false) => {
      const sequence = ++requestSequence.current;
      if (showRefreshState) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }

      setLoadError(null);

      try {
        const page = await loadPartners(pagination.cursor, statusFilter, searchTerm, pagination.size);
        if (sequence !== requestSequence.current) return;
        if (Array.isArray(page)) {
          const partnerList = page as readonly PartnerCompany[];
          const active = partnerList.filter((p) => p.status === "ACTIVE").length;
          const pending = partnerList.filter((p) => p.status === "PENDING_REVIEW").length;
          const changesRequested = partnerList.filter((p) => p.status === "CHANGES_REQUESTED").length;
          const drafts = partnerList.filter((p) => p.status === "DRAFT").length;
          const archived = partnerList.filter((p) => p.status === "ARCHIVED").length;
          const total = partnerList.length;
          setPartners(partnerList);
          setNextCursor(null);
          setFilteredTotal(total);
          setStats({ total, active, pending, changesRequested, drafts, archived, inactive: total - active - pending - changesRequested - drafts });
        } else if (page && typeof page === "object") {
          const items = Array.isArray(page.items) ? page.items : [];
          setPartners(items);
          setNextCursor(page.nextCursor ?? null);
          setFilteredTotal(typeof page.total === "number" ? page.total : items.length);
          const defaultStats = {
            total: typeof page.total === "number" ? page.total : items.length,
            active: items.filter((p) => p.status === "ACTIVE").length,
            pending: items.filter((p) => p.status === "PENDING_REVIEW").length,
            changesRequested: items.filter((p) => p.status === "CHANGES_REQUESTED").length,
            drafts: items.filter((p) => p.status === "DRAFT").length,
            archived: items.filter((p) => p.status === "ARCHIVED").length,
            inactive: 0,
          };
          setStats(
            page.stats
              ? {
                  total: page.stats.total ?? defaultStats.total,
                  active: page.stats.active ?? defaultStats.active,
                  pending: page.stats.pending ?? defaultStats.pending,
                  changesRequested: page.stats.changesRequested ?? defaultStats.changesRequested,
                  drafts: page.stats.drafts ?? defaultStats.drafts,
                  archived: page.stats.archived ?? defaultStats.archived,
                  inactive: page.stats.inactive ?? defaultStats.inactive,
                }
              : defaultStats
          );
        }
      } catch (error) {
        if (sequence !== requestSequence.current) return;
        setLoadError(requestErrorMessage(error, "Unable to load partner companies."));
      } finally {
        if (sequence === requestSequence.current) { setIsLoading(false); setIsRefreshing(false); }
      }
    },
    [statusFilter, searchTerm, pagination.cursor, pagination.size]
  );

  useEffect(() => {
    void refreshPartners();
    const handleRefresh = () => void refreshPartners(true);
    window.addEventListener("partners:refresh", handleRefresh);
    return () => {
      requestSequence.current++;
      window.removeEventListener("partners:refresh", handleRefresh);
    };
  }, [refreshPartners]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const urlStatus = params.get("status");
      if (urlStatus && (partnerStatuses as readonly string[]).includes(urlStatus)) {
        setStatusFilter(urlStatus as PartnerStatus);
      }
    }
  }, []);

  const filteredPartners = useStableRecords(partners);
  const desktop = useMediaQuery("(min-width: 768px)");
  const selectedSet = new Set(selectedIds);
  const selectedOnPage = filteredPartners.filter(partner => selectedSet.has(partner.id)).length;
  const allOnPageSelected = filteredPartners.length > 0 && selectedOnPage === filteredPartners.length;

  // Selection handlers
  const handleToggleSelectAll = () => {
    const pageIds = new Set(filteredPartners.map(partner => partner.id));
    setSelectedIds(previous => allOnPageSelected
      ? previous.filter(id => !pageIds.has(id))
      : [...new Set([...previous, ...pageIds])]);
  };

  const handleToggleSelectOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  // Copy partner ID
  function handleCopyId(id: string) {
    void navigator.clipboard.writeText(id);
    setCopiedPartnerId(id);
    setTimeout(() => setCopiedPartnerId(null), 2000);
  }

  // Open Quick Invite Modal
  function handleOpenInvite(partner: PartnerCompany) {
    setInvitePartner(partner);
    setInviteName("");
    setInviteEmail(partner.contactEmail ?? "");
    setInviteBusy(false);
    setInviteError(null);
    setGeneratedInviteUrl(null);
    setCopiedLink(false);
  }

  // Send Quick Invitation
  async function handleSendInvite(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!invitePartner) return;

    setInviteBusy(true);
    setInviteError(null);

    try {
      const response = await fetch(`/api/platform/partners/${invitePartner.id}/invitations`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: inviteName.trim(),
          email: inviteEmail.trim().toLowerCase(),
        }),
      });

      if (!response.ok) {
        const errJson = (await response.json().catch(() => null)) as { message?: string } | null;
        throw new Error(errJson?.message ?? "Unable to create operator invitation.");
      }

      const payload = (await response.json()) as { inviteUrl: string };
      setGeneratedInviteUrl(payload.inviteUrl);
      toast.success(`Invitation generated for ${inviteEmail.trim()}`, {
        title: translateUi("Invitation Created"),
      });
      setNotice(null);
    } catch (err) {
      const message = requestErrorMessage(err, "Invitation failed.");
      setInviteError(message);
      toast.error(message, { title: translateUi("Invitation Failed") });
    } finally {
      setInviteBusy(false);
    }
  }

  // Copy generated invitation link
  function handleCopyGeneratedLink() {
    if (!generatedInviteUrl) return;
    void navigator.clipboard.writeText(generatedInviteUrl);
    setCopiedLink(true);
    toast.info(translateUi("Invitation link copied to clipboard!"), {
      title: translateUi("Copied"),
    });
    setTimeout(() => setCopiedLink(false), 2500);
  }

  // Trigger quick status change
  async function handleConfirmStatusChange() {
    if (!statusModalPartner || !targetStatus) return;

    setStatusBusy(true);
    setStatusError(null);

    try {
      const res = await fetch(`/api/platform/partners/${statusModalPartner.id}/status`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          status: targetStatus,

          ...(statusReason.trim() ? { reason: statusReason.trim() } : {}),
        }),
      });

      if (!res.ok) {
        const errJson = (await res.json().catch(() => null)) as { message?: string } | null;
        throw new Error(errJson?.message ?? "Failed to update partner status.");
      }

      if (targetStatus === "ACTIVE" && statusWarningEnabled !== Boolean(statusModalPartner.negativeWalletWarningEnabled)) {
        await fetch(`/api/platform/partners/${encodeURIComponent(statusModalPartner.id)}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            legalName: statusModalPartner.legalName,
            displayName: statusModalPartner.displayName,
            negativeWalletWarningEnabled: statusWarningEnabled,
          }),
        }).catch(() => {});
      }

      toast.success(
        `Partner "${statusModalPartner.displayName || statusModalPartner.legalName}" is now ${formatStatus(targetStatus)}.`,
        { title: translateUi("Status Updated") }
      );
      setNotice(null);
      setStatusModalPartner(null);
      setStatusReason("");
      setTargetStatus(null);
      void refreshPartners(true);
    } catch (err) {
      const message = requestErrorMessage(err, "Status transition failed.");
      setStatusError(message);
      toast.error(message, { title: translateUi("Update Failed") });
    } finally {
      setStatusBusy(false);
    }
  }

  const toggleSelectOne = useCommittedCallback(handleToggleSelectOne);
  const copyPartnerId = useCommittedCallback(handleCopyId);
  const openInvite = useCommittedCallback(handleOpenInvite);

  async function handleGeneratePartnerReset(partner: PartnerCompany) {
    setResetPartnerId(partner.id);
    setIsGeneratingReset(true);
    try {
      const response = await fetch(`/api/platform/partners/${encodeURIComponent(partner.id)}/reset-password`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      const payload = await response.json();
      if (!response.ok) {
        if (response.status === 404 && payload.error === "NO_OPERATOR_FOUND") {
          toast.error(translateUi("No operator account found for this partner. Please invite an operator first."), {
            title: translateUi("No Operator Account"),
          });
          handleOpenInvite(partner);
          return;
        }
        throw new Error(payload.message || "Failed to generate password reset link.");
      }
      setResetResult({
        resetUrl: payload.data.resetUrl,
        email: payload.data.email,
        name: payload.data.name || partner.displayName || partner.legalName,
        expiresAt: payload.data.expiresAt,
      });
      toast.success(translateUi("Password reset link generated successfully."));
    } catch (error) {
      const message = requestErrorMessage(error, "Unable to generate password reset link.");
      toast.error(message, { title: translateUi("Password Reset Failed") });
    } finally {
      setIsGeneratingReset(false);
      setResetPartnerId(null);
    }
  }

  async function handleToggleNegativeWalletWarning(partner: PartnerCompany) {
    if (togglingWarningId) return;
    setTogglingWarningId(partner.id);
    const nextState = !partner.negativeWalletWarningEnabled;
    try {
      const response = await fetch(`/api/platform/partners/${encodeURIComponent(partner.id)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          legalName: partner.legalName,
          displayName: partner.displayName,
          negativeWalletWarningEnabled: nextState,
        }),
      });

      if (response.status === 401) {
        redirectToLogin();
        return;
      }

      if (!response.ok) {
        const errJson = (await response.json().catch(() => null)) as { message?: string } | null;
        throw new Error(errJson?.message ?? "Unable to update partner profile");
      }

      setPartners((prev) =>
        prev.map((p) => (p.id === partner.id ? { ...p, negativeWalletWarningEnabled: nextState } : p))
      );

      toast.success(translateUi("Partner corporate profile updated successfully."));
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : translateUi("Unable to update partner profile"),
        { title: translateUi("Update Failed") }
      );
    } finally {
      setTogglingWarningId(null);
    }
  }

  const toggleNegativeWalletWarning = useCommittedCallback(handleToggleNegativeWalletWarning);
  const generatePartnerReset = useCommittedCallback(handleGeneratePartnerReset);
  const renderTablePartner = useCallback((partner: PartnerCompany) => {
    const isDraft = partner.status === "DRAFT";
    const isPending = partner.status === "PENDING_REVIEW";
    const isActive = partner.status === "ACTIVE";
    const isSuspended = partner.status === "SUSPENDED";
    const isArchived = partner.status === "ARCHIVED";
    const isSelected = selectedIds.includes(partner.id);
    const whatsappHref = getWhatsAppHref(partner.contactPhone);
    const phoneHref = getPhoneHref(partner.contactPhone);

    return (
      <tr
        key={partner.id}
        className={`group transition-colors ${
          isSelected ? "bg-primary/5" : "hover:bg-muted/30"
        }`}
      >
        {/* Checkbox */}
        <td className="py-3.5 px-4 text-center">
          <input
            type="checkbox"
            checked={isSelected}
            onChange={() => toggleSelectOne(partner.id)}
            className="size-4 rounded accent-primary cursor-pointer"
            aria-label={translateUi("Select {name}", {
              name: partner.displayName || partner.legalName,
            })}
          />
        </td>

        {/* Company Name & Legal Subtext */}
        <td className="py-3.5 px-4 font-semibold text-foreground">
          <div className="flex items-center gap-3">
            <span className="grid size-9.5 place-items-center rounded-xl bg-primary/10 text-primary shrink-0 shadow-2xs font-bold text-xs border border-primary/15">
              {getPartnerInitials(partner.displayName || partner.legalName)}
            </span>
            <div className="min-w-0">
              <Link
                href={`/partners/${partner.id}`}
                className="font-bold text-sm text-foreground hover:text-primary transition-colors block truncate"
              >
                {partner.displayName ?? partner.legalName}
              </Link>
              {partner.displayName && (
                <p className="text-xs text-muted-foreground truncate font-normal mt-0.5">
                  {partner.legalName}
                </p>
              )}
              <div className="flex items-center gap-2 mt-1">
                {partner.businessType && (
                  <span className="inline-block text-[10px] font-medium text-muted-foreground rounded-md bg-muted px-1.5 py-0.5 border border-border/50">
                    {partner.businessType.replace(/_/g, " ")}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => copyPartnerId(partner.id)}
                  className="inline-flex items-center gap-1 font-mono text-[10px] text-muted-foreground hover:text-foreground transition-colors group/copy"
                  title={translateUi("Click to copy Partner ID")}
                >
                  <span>#{partner.id.slice(0, 8)}</span>
                  {copiedPartnerId === partner.id ? (
                    <Check className="size-2.5 text-emerald-500" />
                  ) : (
                    <Copy className="size-2.5 opacity-60 group-hover/copy:opacity-100" />
                  )}
                </button>
              </div>
            </div>
          </div>
        </td>

        {/* Location & Contact */}
        <td className="py-3.5 px-4 text-xs">
          <div className="space-y-1">
            {(partner.city || partner.country) ? (
              <p className="flex items-center gap-1.5 font-medium text-foreground">
                <MapPin className="size-3 text-muted-foreground shrink-0" />
                <span className="truncate max-w-[180px]">{[partner.city, partner.country].filter(Boolean).join(", ")}</span>
              </p>
            ) : (
              <span className="text-muted-foreground">—</span>
            )}
            {partner.contactEmail && (
              <p className="text-muted-foreground truncate max-w-[200px]">
                {partner.contactEmail}
              </p>
            )}
            {partner.contactPhone && (
              <div className="flex items-center gap-1.5 pt-0.5">
                {whatsappHref && (
                  <a
                    href={whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-emerald-600 hover:text-emerald-700"
                    title={translateUi("WhatsApp")}
                  >
                    <MessageCircle className="size-3.5" />
                  </a>
                )}
                {phoneHref && (
                  <a
                    href={phoneHref}
                    className="text-blue-600 hover:text-blue-700"
                    title={translateUi("Call")}
                  >
                    <Phone className="size-3.5" />
                  </a>
                )}
                <span className="text-muted-foreground text-[11px]">
                  {partner.contactPhone}
                </span>
              </div>
            )}
          </div>
        </td>

        {/* Currency */}
        <td className="py-3.5 px-4 text-xs whitespace-nowrap">
          {partner.preferredSettlementCurrency ? (
            <span className="font-semibold px-2 py-0.5 rounded-md bg-muted text-foreground border border-border/80">
              {partner.preferredSettlementCurrency}
            </span>
          ) : (
            <span className="text-muted-foreground">—</span>
          )}
        </td>

        {/* Status Badge */}
        <td className="py-3.5 px-4 whitespace-nowrap">
          <div className="flex items-center gap-1.5">
            {isActive ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                <span className="size-1.5 rounded-full bg-emerald-500" />
                <T source={"Active"} />
              </span>
            ) : isPending ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-500/10 px-2.5 py-0.5 text-xs font-semibold text-sky-700 dark:text-sky-400 border border-sky-500/20">
                <span className="size-1.5 rounded-full bg-sky-500 animate-pulse" />
                <T source={"Pending Review"} />
              </span>
            ) : partner.status === "CHANGES_REQUESTED" ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-2.5 py-0.5 text-xs font-semibold text-amber-700 dark:text-amber-400 border border-amber-500/20">
                <span className="size-1.5 rounded-full bg-amber-500" />
                <T source={"Changes Req."} />
              </span>
            ) : isDraft ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground border border-border">
                <span className="size-1.5 rounded-full bg-muted-foreground/60" />
                <T source={"Draft"} />
              </span>
            ) : isSuspended ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-destructive/10 px-2.5 py-0.5 text-xs font-semibold text-destructive border border-destructive/20">
                <span className="size-1.5 rounded-full bg-destructive" />
                <T source={"Suspended"} />
              </span>
            ) : isArchived ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground border border-border">
                <Archive className="size-3 text-muted-foreground" aria-hidden="true" />
                <span><T source={"Archived"} /></span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">
                {<LocalizedCode value={partner.status} />}
              </span>
            )}
            {partner.negativeWalletWarningEnabled && (
              <span
                className="inline-flex items-center gap-1 rounded-full bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300"
                title={translateUi("Apply Negative Wallet Warning")}
              >
                <AlertTriangle className="size-3 text-rose-600 dark:text-rose-400 shrink-0" />
                <T source={"Warning"} />
              </span>
            )}
          </div>
        </td>

        {/* Actions */}
        <td className="sticky end-0 z-10 whitespace-nowrap border-s border-border/70 bg-card px-4 py-3.5 text-end">
          <div className="flex items-center justify-end gap-1.5">
            {/* Primary Action Button: Manage */}
            <Button
              asChild
              size="sm"
              className="h-8 gap-1.5 px-3 text-xs font-semibold shadow-2xs"
            >
              <Link href={`/partners/${partner.id}`}>
                <span>
                  <T source={"Manage"} />
                </span>
                <ArrowUpRight className="size-3.5" />
              </Link>
            </Button>

            {/* Direct Password Reset Link Button */}
            {!isArchived && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void generatePartnerReset(partner)}
                disabled={isGeneratingReset && resetPartnerId === partner.id}
                className="h-8 gap-1.5 px-2.5 text-xs font-semibold text-amber-700 dark:text-amber-300 border-amber-500/30 hover:bg-amber-500/10 hover:border-amber-500/50 shadow-2xs"
                title={translateUi("Generate one-time password reset link for this partner")}
              >
                {isGeneratingReset && resetPartnerId === partner.id ? (
                  <LoaderCircle className="size-3.5 animate-spin text-amber-600" />
                ) : (
                  <KeyRound className="size-3.5 text-amber-600 dark:text-amber-400" />
                )}
                <span>
                  <T source={"Password Link"} />
                </span>
              </Button>
            )}

            {/* 3-Dot ActionMenu */}
            <ActionMenu
              trigger={
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-8 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
                  aria-label={translateUi("More actions for {name}", {
                    name: partner.displayName || partner.legalName,
                  })}
                >
                  <MoreHorizontal className="size-4" />
                </Button>
              }
            >
              {!isArchived && (
                <ActionMenuItem onSelect={() => openInvite(partner)}>
                  <MailPlus className="size-4 text-primary" />
                  <span>
                    <T source={"Invite Operator"} />
                  </span>
                </ActionMenuItem>
              )}

              {isPending && (
                <>
                  <ActionMenuItem
                    className="text-emerald-600 focus:text-emerald-700 font-medium"
                    onSelect={() => {
                      setStatusModalPartner(partner);
                      setStatusWarningEnabled(partner.negativeWalletWarningEnabled ?? false);
                      setTargetStatus("ACTIVE");
                    }}
                  >
                    <Check className="size-4 text-emerald-600" />
                    <span>
                      <T source={"Accept & Activate"} />
                    </span>
                  </ActionMenuItem>
                  <ActionMenuItem permission="partners.approve"
                    className="text-destructive focus:text-destructive font-medium"
                    onSelect={() => {
                      setStatusModalPartner(partner);
                      setTargetStatus("REJECTED");
                    }}
                  >
                    <X className="size-4 text-destructive" />
                    <span>
                      <T source={"Decline Application"} />
                    </span>
                  </ActionMenuItem>
                </>
              )}

              {isDraft && (
                <ActionMenuItem permission="partners.approve"
                  onSelect={() => {
                    setStatusModalPartner(partner);
                    setTargetStatus("PENDING_REVIEW");
                  }}
                >
                  <Send className="size-4 text-sky-600" />
                  <span>
                    <T source={"Submit for Review"} />
                  </span>
                </ActionMenuItem>
              )}

              {isActive && (
                <ActionMenuItem
                  className="text-destructive focus:text-destructive"
                  onSelect={() => {
                    setStatusModalPartner(partner);
                    setTargetStatus("SUSPENDED");
                  }}
                >
                  <Ban className="size-4 text-destructive" />
                  <span>
                    <T source={"Suspend Partner"} />
                  </span>
                </ActionMenuItem>
              )}

              {isSuspended && (
                <ActionMenuItem
                  className="text-emerald-600 focus:text-emerald-700"
                  onSelect={() => {
                    setStatusModalPartner(partner);
                    setTargetStatus("ACTIVE");
                  }}
                >
                  <RotateCcw className="size-4 text-emerald-600" />
                  <span>
                    <T source={"Reactivate Partner"} />
                  </span>
                </ActionMenuItem>
              )}

              <ActionMenuItem
                permission="partners.approve"
                onSelect={() => {
                  setStatusModalPartner(partner);
                  setStatusWarningEnabled(partner.negativeWalletWarningEnabled ?? false);
                  setTargetStatus(partner.status);
                }}
              >
                <SlidersHorizontal className="size-4 text-primary" />
                <span>
                  <T source={"Change Status..."} />
                </span>
              </ActionMenuItem>

              <ActionMenuSeparator />

              {!isArchived && (
                <ActionMenuItem
                  permission="partners.edit"
                  disabled={togglingWarningId === partner.id}
                  onSelect={() => void toggleNegativeWalletWarning(partner)}
                >
                  <AlertTriangle
                    className={cn(
                      "size-4",
                      partner.negativeWalletWarningEnabled ? "text-rose-600 dark:text-rose-400" : "text-muted-foreground",
                    )}
                  />
                  <span className="flex-1">
                    <T source={"Apply Negative Wallet Warning"} />
                  </span>
                  <span
                    className={cn(
                      "text-[10px] font-semibold px-1.5 py-0.5 rounded",
                      partner.negativeWalletWarningEnabled
                        ? "bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                        : "bg-muted text-muted-foreground",
                    )}
                  >
                    {partner.negativeWalletWarningEnabled ? <T source={"On"} /> : <T source={"Off"} />}
                  </span>
                </ActionMenuItem>
              )}

              <ActionMenuItem onSelect={() => copyPartnerId(partner.id)}>
                <Copy className="size-4 text-muted-foreground" />
                <span>
                  <T source={"Copy Partner ID"} />
                </span>
              </ActionMenuItem>

              <ActionMenuItem asChild>
                <Link href={`/bookings`}>
                  <FileSpreadsheet className="size-4 text-muted-foreground" />
                  <span>
                    <T source={"View Tour Bookings"} />
                  </span>
                </Link>
              </ActionMenuItem>
            </ActionMenu>
          </div>
        </td>
      </tr>
    );
  }, [selectedIds, copiedPartnerId, translateUi, toggleSelectOne, copyPartnerId, openInvite, generatePartnerReset, isGeneratingReset, resetPartnerId, toggleNegativeWalletWarning, togglingWarningId]);

  const renderGridPartner = useCallback((partner: PartnerCompany) => {
    const isArchived = partner.status === "ARCHIVED";
    const isSelected = selectedIds.includes(partner.id);
    const whatsappHref = getWhatsAppHref(partner.contactPhone);
    const phoneHref = getPhoneHref(partner.contactPhone);

    return (
      <Card
        key={partner.id}
        className={`transition-all hover:border-border/80 ${
          isSelected ? "border-primary ring-1 ring-primary/20 bg-primary/5" : ""
        }`}
      >
        <CardContent className="p-5 space-y-4">
          {/* Header */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary font-bold text-sm shrink-0 border border-primary/15">
                {getPartnerInitials(partner.displayName || partner.legalName)}
              </span>
              <div className="min-w-0">
                <Link
                  href={`/partners/${partner.id}`}
                  className="font-bold text-base text-foreground leading-snug hover:text-primary transition-colors block truncate"
                >
                  {partner.displayName ?? partner.legalName}
                </Link>
                {partner.displayName && (
                  <p className="text-xs text-muted-foreground truncate">{partner.legalName}</p>
                )}
              </div>
            </div>

            {partner.status === "ACTIVE" ? (
              <span className="shrink-0 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-bold text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                <T source={"Active"} />
              </span>
            ) : isArchived ? (
              <span className="shrink-0 rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground border border-border">
                <T source={"Archived"} />
              </span>
            ) : (
              <span className="shrink-0 rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">
                {<LocalizedCode value={partner.status} />}
              </span>
            )}
          </div>

          {/* Details Chips */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {partner.negativeWalletWarningEnabled && (
              <span
                className="inline-flex items-center gap-1 rounded-full bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300"
                title={translateUi("Apply Negative Wallet Warning")}
              >
                <AlertTriangle className="size-3 text-rose-600 dark:text-rose-400 shrink-0" />
                <T source={"Warning"} />
              </span>
            )}
            {(partner.city || partner.country) && (
              <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-muted-foreground">
                <MapPin className="size-3" />
                <span>{[partner.city, partner.country].filter(Boolean).join(", ")}</span>
              </span>
            )}
            {partner.preferredSettlementCurrency && (
              <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 font-medium text-foreground">
                <Coins className="size-3 text-muted-foreground" />
                <span>{partner.preferredSettlementCurrency}</span>
              </span>
            )}
            {partner.businessType && (
              <span className="rounded-md bg-muted px-2 py-0.5 text-muted-foreground">
                {partner.businessType.replace(/_/g, " ")}
              </span>
            )}
          </div>

          {/* Contact Info & Shortcuts */}
          {(partner.contactEmail || partner.contactPhone) && (
            <div className="border-t pt-3 space-y-1.5 text-xs text-muted-foreground">
              {partner.contactEmail && (
                <p className="truncate">{partner.contactEmail}</p>
              )}
              {partner.contactPhone && (
                <div className="flex items-center justify-between">
                  <span>{partner.contactPhone}</span>
                  <div className="flex items-center gap-1">
                    {whatsappHref && (
                      <a
                        href={whatsappHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-emerald-600 hover:text-emerald-700 p-1 rounded hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                        title={translateUi("WhatsApp")}
                      >
                        <MessageCircle className="size-3.5" />
                      </a>
                    )}
                    {phoneHref && (
                      <a
                        href={phoneHref}
                        className="text-blue-600 hover:text-blue-700 p-1 rounded hover:bg-blue-50 dark:hover:bg-blue-950/40"
                        title={translateUi("Call")}
                      >
                        <Phone className="size-3.5" />
                      </a>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Actions Footer */}
          <div className="border-t pt-3 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => copyPartnerId(partner.id)}
              className="font-mono text-[11px] text-muted-foreground hover:text-foreground"
              title={translateUi("Click to copy ID")}
            >
              #{partner.id.slice(0, 8)}
            </button>

            <div className="flex items-center gap-1.5">
              <Button asChild size="sm" className="h-8 gap-1 px-3 text-xs font-semibold shadow-2xs">
                <Link href={`/partners/${partner.id}`}>
                  <span>
                    <T source={"Manage"} />
                  </span>
                  <ArrowUpRight className="size-3.5" />
                </Link>
              </Button>

              {!isArchived && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void generatePartnerReset(partner)}
                  disabled={isGeneratingReset && resetPartnerId === partner.id}
                  className="h-8 gap-1 px-2 text-xs font-semibold text-amber-700 dark:text-amber-300 border-amber-500/30 hover:bg-amber-500/10 hover:border-amber-500/50 shadow-2xs"
                  title={translateUi("Generate one-time password reset link for this partner")}
                >
                  {isGeneratingReset && resetPartnerId === partner.id ? (
                    <LoaderCircle className="size-3.5 animate-spin text-amber-600" />
                  ) : (
                    <KeyRound className="size-3.5 text-amber-600 dark:text-amber-400" />
                  )}
                  <span>
                    <T source={"Password Link"} />
                  </span>
                </Button>
              )}

              <ActionMenu
                trigger={
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="size-8 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
                    aria-label={translateUi("More actions for {name}", {
                      name: partner.displayName || partner.legalName,
                    })}
                  >
                    <MoreHorizontal className="size-4" />
                  </Button>
                }
              >
                {!isArchived && (
                  <ActionMenuItem onSelect={() => openInvite(partner)}>
                    <MailPlus className="size-4 text-primary" />
                    <span>
                      <T source={"Invite Operator"} />
                    </span>
                  </ActionMenuItem>
                )}

                {partner.status === "PENDING_REVIEW" && (
                  <>
                    <ActionMenuItem
                      className="text-emerald-600 focus:text-emerald-700 font-medium"
                      onSelect={() => {
                        setStatusModalPartner(partner);
                        setStatusWarningEnabled(partner.negativeWalletWarningEnabled ?? false);
                        setTargetStatus("ACTIVE");
                      }}
                    >
                      <Check className="size-4 text-emerald-600" />
                      <span>
                        <T source={"Accept & Activate"} />
                      </span>
                    </ActionMenuItem>
                    <ActionMenuItem permission="partners.approve"
                      className="text-destructive focus:text-destructive font-medium"
                      onSelect={() => {
                        setStatusModalPartner(partner);
                        setTargetStatus("REJECTED");
                      }}
                    >
                      <X className="size-4 text-destructive" />
                      <span>
                        <T source={"Decline Application"} />
                      </span>
                    </ActionMenuItem>
                  </>
                )}

                <ActionMenuItem
                  permission="partners.approve"
                  onSelect={() => {
                    setStatusModalPartner(partner);
                    setStatusWarningEnabled(partner.negativeWalletWarningEnabled ?? false);
                    setTargetStatus(partner.status);
                  }}
                >
                  <SlidersHorizontal className="size-4 text-primary" />
                  <span>
                    <T source={"Change Status..."} />
                  </span>
                </ActionMenuItem>

                <ActionMenuSeparator />

                {!isArchived && (
                  <ActionMenuItem
                    permission="partners.edit"
                    disabled={togglingWarningId === partner.id}
                    onSelect={() => void toggleNegativeWalletWarning(partner)}
                  >
                    <AlertTriangle
                      className={cn(
                        "size-4",
                        partner.negativeWalletWarningEnabled ? "text-rose-600 dark:text-rose-400" : "text-muted-foreground",
                      )}
                    />
                    <span className="flex-1">
                      <T source={"Apply Negative Wallet Warning"} />
                    </span>
                    <span
                      className={cn(
                        "text-[10px] font-semibold px-1.5 py-0.5 rounded",
                        partner.negativeWalletWarningEnabled
                          ? "bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                          : "bg-muted text-muted-foreground",
                      )}
                    >
                      {partner.negativeWalletWarningEnabled ? <T source={"On"} /> : <T source={"Off"} />}
                    </span>
                  </ActionMenuItem>
                )}

                <ActionMenuItem onSelect={() => copyPartnerId(partner.id)}>
                  <Copy className="size-4 text-muted-foreground" />
                  <span>
                    <T source={"Copy Partner ID"} />
                  </span>
                </ActionMenuItem>

                <ActionMenuItem asChild>
                  <Link href={`/bookings`}>
                    <FileSpreadsheet className="size-4 text-muted-foreground" />
                    <span>
                      <T source={"View Tour Bookings"} />
                    </span>
                  </Link>
                </ActionMenuItem>
              </ActionMenu>
            </div>
          </div>
        </CardContent>
      </Card>
    );
  }, [selectedIds, translateUi, copyPartnerId, openInvite, generatePartnerReset, isGeneratingReset, resetPartnerId, toggleNegativeWalletWarning, togglingWarningId]);

  const renderMobilePartner = useCallback((partner: PartnerCompany) => {
    const isArchived = partner.status === "ARCHIVED";
    return (
      <Card key={partner.id} className="min-w-0">
        <CardContent className="p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              <Link
                href={`/partners/${partner.id}`}
                className="font-bold text-base text-foreground leading-snug hover:text-primary transition-colors block"
              >
                {partner.displayName ?? partner.legalName}
              </Link>
              {partner.displayName && (
                <p className="text-xs text-muted-foreground mt-0.5">{partner.legalName}</p>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {partner.status === "ACTIVE" ? (
                <span className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-bold text-emerald-700">
                  <T source={"Active"} />
                </span>
              ) : isArchived ? (
                <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">
                  <T source={"Archived"} />
                </span>
              ) : (
                <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">
                  {<LocalizedCode value={partner.status} />}
                </span>
              )}
              {partner.negativeWalletWarningEnabled && (
                <span
                  className="inline-flex items-center gap-1 rounded-full bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300"
                  title={translateUi("Apply Negative Wallet Warning")}
                >
                  <AlertTriangle className="size-3 text-rose-600 dark:text-rose-400 shrink-0" />
                  <T source={"Warning"} />
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between text-xs text-muted-foreground pt-1 border-t border-border">
            <span>
              <T source={"Registered:"} />
            </span>
            <span className="font-medium text-foreground">{formatDate(partner.createdAt)}</span>
          </div>

          <div className="pt-2 flex items-center gap-2">
            <Button
              asChild
              size="sm"
              className="flex-1 h-9.5 gap-1.5 text-xs font-semibold shadow-2xs"
            >
              <Link href={`/partners/${partner.id}`}>
                <span>
                  <T source={"Manage"} />
                </span>
                <ArrowUpRight className="size-3.5" />
              </Link>
            </Button>

            {!isArchived && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void generatePartnerReset(partner)}
                disabled={isGeneratingReset && resetPartnerId === partner.id}
                className="h-9.5 gap-1.5 px-2.5 text-xs font-semibold text-amber-700 dark:text-amber-300 border-amber-500/30 hover:bg-amber-500/10 hover:border-amber-500/50 shadow-2xs"
                title={translateUi("Generate one-time password reset link for this partner")}
              >
                {isGeneratingReset && resetPartnerId === partner.id ? (
                  <LoaderCircle className="size-3.5 animate-spin text-amber-600" />
                ) : (
                  <KeyRound className="size-3.5 text-amber-600 dark:text-amber-400" />
                )}
                <span>
                  <T source={"Password Link"} />
                </span>
              </Button>
            )}

            <ActionMenu
              trigger={
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  className="size-9.5 rounded-lg text-muted-foreground shrink-0"
                  aria-label={translateUi("More actions for {name}", {
                    name: partner.displayName || partner.legalName,
                  })}
                >
                  <MoreHorizontal className="size-4" />
                </Button>
              }
            >
              {!isArchived && (
                <ActionMenuItem onSelect={() => openInvite(partner)}>
                  <MailPlus className="size-4 text-primary" />
                  <span>
                    <T source={"Invite Operator"} />
                  </span>
                </ActionMenuItem>
              )}

              {partner.status === "PENDING_REVIEW" && (
                <>
                  <ActionMenuItem
                    className="text-emerald-600 focus:text-emerald-700 font-medium"
                    onSelect={() => {
                      setStatusModalPartner(partner);
                      setStatusWarningEnabled(partner.negativeWalletWarningEnabled ?? false);
                      setTargetStatus("ACTIVE");
                    }}
                  >
                    <Check className="size-4 text-emerald-600" />
                    <span>
                      <T source={"Accept & Activate"} />
                    </span>
                  </ActionMenuItem>
                  <ActionMenuItem permission="partners.approve"
                    className="text-destructive focus:text-destructive font-medium"
                    onSelect={() => {
                      setStatusModalPartner(partner);
                      setTargetStatus("REJECTED");
                    }}
                  >
                    <X className="size-4 text-destructive" />
                    <span>
                      <T source={"Decline Application"} />
                    </span>
                  </ActionMenuItem>
                </>
              )}

              <ActionMenuItem
                permission="partners.approve"
                onSelect={() => {
                  setStatusModalPartner(partner);
                  setStatusWarningEnabled(partner.negativeWalletWarningEnabled ?? false);
                  setTargetStatus(partner.status);
                }}
              >
                <SlidersHorizontal className="size-4 text-primary" />
                <span>
                  <T source={"Change Status..."} />
                </span>
              </ActionMenuItem>

              <ActionMenuSeparator />

              {!isArchived && (
                <ActionMenuItem
                  permission="partners.edit"
                  disabled={togglingWarningId === partner.id}
                  onSelect={() => void toggleNegativeWalletWarning(partner)}
                >
                  <AlertTriangle
                    className={cn(
                      "size-4",
                      partner.negativeWalletWarningEnabled ? "text-rose-600 dark:text-rose-400" : "text-muted-foreground",
                    )}
                  />
                  <span className="flex-1">
                    <T source={"Apply Negative Wallet Warning"} />
                  </span>
                  <span
                    className={cn(
                      "text-[10px] font-semibold px-1.5 py-0.5 rounded",
                      partner.negativeWalletWarningEnabled
                        ? "bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                        : "bg-muted text-muted-foreground",
                    )}
                  >
                    {partner.negativeWalletWarningEnabled ? <T source={"On"} /> : <T source={"Off"} />}
                  </span>
                </ActionMenuItem>
              )}

              <ActionMenuItem onSelect={() => copyPartnerId(partner.id)}>
                <Copy className="size-4 text-muted-foreground" />
                <span>
                  <T source={"Copy Partner ID"} />
                </span>
              </ActionMenuItem>

              <ActionMenuItem asChild>
                <Link href={`/bookings`}>
                  <FileSpreadsheet className="size-4 text-muted-foreground" />
                  <span>
                    <T source={"View Tour Bookings"} />
                  </span>
                </Link>
              </ActionMenuItem>
            </ActionMenu>
          </div>
        </CardContent>
      </Card>
    );
  }, [translateUi, openInvite, copyPartnerId, generatePartnerReset, isGeneratingReset, resetPartnerId, toggleNegativeWalletWarning, togglingWarningId]);

  if (isLoading && partners.length === 0) {
    return (
      <Card className="min-h-80">
        <CardContent className="flex min-h-80 flex-col items-center justify-center gap-3 p-8 text-center">
          <LoaderCircle className="size-8 animate-spin text-primary" aria-hidden="true" />
          <p className="font-semibold text-lg">
            <T source={"Loading Partner Network"} />
          </p>
          <p className="text-sm text-muted-foreground">
            <T source={"Synchronizing partner agencies, commercial contracts, and operator access…"} />
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Header & Actions */}
      <PageHeader
        eyebrow={translateUi("Network & Agencies")}
        title={translateUi("Partner Companies")}
        description={translateUi(
          "Manage B2B travel agency accounts, operator invitations, and activation workflows."
        )}
        actions={
          <>
            <Button permission="partners.export"
              type="button"
              variant="outline"
              size="sm"
              onClick={handleClickExport}
              disabled={filteredTotal === 0 || isExporting}
              className="gap-1.5 px-3 text-xs"
              title={filteredTotal > filteredPartners.length ? translateUi("Export all {total} matching or current page to CSV", { total: filteredTotal }) : translateUi("Export all {total} matching partners to CSV", { total: filteredTotal })}
            >
              {isExporting ? <LoaderCircle className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
              <span>
                {isExporting ? <T source={"Exporting…"} /> : filteredTotal > filteredPartners.length ? <T source={"Export CSV ({count} of {total})"} values={{ count: filteredPartners.length, total: filteredTotal }} /> : <T source={"Export CSV ({total})"} values={{ total: filteredTotal }} />}
              </span>
            </Button>

            <Button
              type="button"
              size="sm"
              onClick={() => setDialogOpen(true)}
              className="gap-2 px-4 font-semibold shadow-xs text-xs"
            >
              <Plus className="size-4" />
              <span>
                <T source={"Onboard New Partner"} />
              </span>
            </Button>
          </>
        }
      />

      {/* KPI Metric Summary Badges (Interactive quick filters) */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {/* Card 1: Total */}
        <button
          type="button"
          onClick={() => setStatusFilter("ALL")}
          className={cn(
            "group relative flex flex-col justify-between overflow-hidden rounded-2xl border p-4 text-start transition-all cursor-pointer shadow-2xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
            statusFilter === "ALL"
              ? "border-accent/80 bg-accent/10 shadow-sm ring-1 ring-accent/30 dark:bg-accent/15"
              : "border-border/80 bg-card hover:border-accent/40 hover:bg-muted/40"
          )}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground group-hover:text-foreground transition-colors">
              <T source={"Total Partner Network"} />
            </span>
            <div className={cn(
              "flex size-8.5 items-center justify-center rounded-xl transition-colors",
              statusFilter === "ALL" ? "bg-accent text-accent-foreground" : "bg-muted text-muted-foreground group-hover:text-foreground"
            )}>
              <Building2 className="size-4" />
            </div>
          </div>
          <p className="mt-2.5 text-2xl font-bold tracking-tight text-foreground">
            <NumberTicker value={stats?.total ?? 0} />
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            <T source={"All registered agencies"} />
          </p>
        </button>

        {/* Card 2: Active */}
        <button
          type="button"
          onClick={() => setStatusFilter("ACTIVE")}
          className={cn(
            "group relative flex flex-col justify-between overflow-hidden rounded-2xl border p-4 text-start transition-all cursor-pointer shadow-2xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
            statusFilter === "ACTIVE"
              ? "border-emerald-500/80 bg-emerald-500/10 shadow-sm ring-1 ring-emerald-500/30 dark:bg-emerald-500/15"
              : "border-border/80 bg-card hover:border-emerald-500/40 hover:bg-muted/40"
          )}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground group-hover:text-foreground transition-colors">
              <T source={"Active Booking Partners"} />
            </span>
            <div className={cn(
              "flex size-8.5 items-center justify-center rounded-xl transition-colors",
              statusFilter === "ACTIVE" ? "bg-emerald-600 text-white" : "bg-emerald-500/10 text-emerald-600 group-hover:bg-emerald-500/20"
            )}>
              <ShieldCheck className="size-4" />
            </div>
          </div>
          <p className="mt-2.5 text-2xl font-bold tracking-tight text-foreground">
            <NumberTicker value={stats?.active ?? 0} />
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            <T source={"Live B2B booking access"} />
          </p>
        </button>

        {/* Card 3: Pending */}
        <Can permission="partners.approve">
          <button
            type="button"
            onClick={() => setStatusFilter("PENDING_REVIEW")}
            className={cn(
              "group relative flex flex-col justify-between overflow-hidden rounded-2xl border p-4 text-start transition-all cursor-pointer shadow-2xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
              statusFilter === "PENDING_REVIEW"
                ? "border-sky-500/80 bg-sky-500/10 shadow-sm ring-1 ring-sky-500/30 dark:bg-sky-500/15"
                : "border-border/80 bg-card hover:border-sky-500/40 hover:bg-muted/40"
            )}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                {(stats?.pending ?? 0) > 0 && <StatusBeacon status="sky" size="sm" ping />}
                <span className="text-xs font-semibold text-muted-foreground group-hover:text-foreground transition-colors">
                  <T source={"Pending Action / Review"} />
                </span>
              </div>
              <div className={cn(
                "flex size-8.5 items-center justify-center rounded-xl transition-colors",
                statusFilter === "PENDING_REVIEW" ? "bg-sky-600 text-white" : "bg-sky-500/10 text-sky-600 group-hover:bg-sky-500/20"
              )}>
                <Clock className="size-4" />
              </div>
            </div>
            <p className="mt-2.5 text-2xl font-bold tracking-tight text-foreground">
              <NumberTicker value={stats?.pending ?? 0} />
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              <T source={"Awaiting admin approval"} />
            </p>
          </button>
        </Can>

        {/* Card 4: Drafts & Inactive */}
        <button
          type="button"
          onClick={() => setStatusFilter("DRAFT")}
          className={cn(
            "group relative flex flex-col justify-between overflow-hidden rounded-2xl border p-4 text-start transition-all cursor-pointer shadow-2xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
            statusFilter === "DRAFT"
              ? "border-border/90 bg-muted/60 shadow-sm ring-1 ring-border dark:bg-muted/30"
              : "border-border/80 bg-card hover:border-border hover:bg-muted/40"
          )}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground group-hover:text-foreground transition-colors">
              <T source={"Drafts & Inactive"} />
            </span>
            <div className={cn(
              "flex size-8.5 items-center justify-center rounded-xl transition-colors",
              statusFilter === "DRAFT" ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground group-hover:text-foreground"
            )}>
              <Layers className="size-4" />
            </div>
          </div>
          <p className="mt-2.5 text-2xl font-bold tracking-tight text-foreground">
            <NumberTicker value={(stats?.drafts ?? 0) + (stats?.inactive ?? 0)} />
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            <T source={"Draft profiles & paused"} />
          </p>
        </button>
      </div>

      {/* Pending Applications Callout */}
      {(stats?.pending ?? 0) > 0 && statusFilter !== "PENDING_REVIEW" && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-sky-500/25 bg-sky-500/5 p-4 shadow-2xs">
          <div className="flex items-center gap-3">
            <div className="grid size-9 place-items-center rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-400 shrink-0">
              <Sparkles className="size-4.5" />
            </div>
            <div>
              <p className="font-bold text-sm text-foreground flex items-center gap-2">
                <span>
                  {stats?.pending ?? 0} <T source={"Partner Application"} />
                  {(stats?.pending ?? 0) > 1 ? <T source={"s"} /> : ""} <T source={"Pending Review"} />
                </span>
                <span className="size-2 rounded-full bg-sky-500 animate-pulse" />
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                <T
                  source={
                    "New travel agencies have submitted onboarding registration. Inspect their details, then Accept or Decline."
                  }
                />
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              onClick={() => setStatusFilter("PENDING_REVIEW")}
              className="h-8 text-xs font-semibold bg-sky-600 hover:bg-sky-700 text-white shadow-2xs"
            >
              <T source={"Review Applications"} /> ({stats?.pending ?? 0})
            </Button>
          </div>
        </div>
      )}



      {loadError && (
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive"
        >
          {translateUi(String(loadError ?? ""))}
          <Button type="button" variant="outline" className="mt-2" disabled={isRefreshing} onClick={() => void refreshPartners(true)}><T source="Retry Partners" /></Button>
        </div>
      )}

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-3.5 shadow-xs">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <SearchInput
              value={searchQuery}
              resetKey={searchReset} onValueChange={setSearchQuery}
              placeholder={translateUi("Search partners by name, email, or ID…")}
              className="ps-9 pe-8 h-10 w-full"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => resetSearch()}
                aria-label={translateUi("Clear Partner search")}
                className="absolute end-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            )}
          </div>

          {/* View Mode Toggle (Table vs Grid) on Desktop */}
          <div className="hidden sm:flex items-center rounded-xl border bg-muted/30 p-1 shrink-0">
            <button
              type="button"
              onClick={() => setViewMode("table")}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                viewMode === "table"
                  ? "bg-background text-foreground shadow-xs font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <List className="size-3.5" />
              <span>
                <T source={"Table"} />
              </span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                viewMode === "grid"
                  ? "bg-background text-foreground shadow-xs font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <LayoutGrid className="size-3.5" />
              <span>
                <T source={"Cards"} />
              </span>
            </button>
          </div>
        </div>

        {/* Status Filter Pills */}
        <div className="overflow-x-auto border-t border-border/60 pt-2.5">
          <AnimatedTabs
            activeId={statusFilter}
            className="flex gap-1.5 min-w-max"
            gliderClassName="rounded-xl shadow-xs"
          >
            <button
              type="button"
              data-tab-id="ALL"
              onClick={() => setStatusFilter("ALL")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer shadow-2xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                statusFilter === "ALL"
                  ? "bg-accent text-accent-foreground border border-accent shadow-xs font-bold hover:bg-accent/90"
                  : "bg-background text-muted-foreground border border-border/80 hover:border-accent/60 hover:text-foreground hover:bg-accent/10 dark:hover:bg-accent/15"
              )}
            >
              <span><T source={"All"} /></span>
              <span className="opacity-80">({stats?.total ?? 0})</span>
            </button>
            <button
              type="button"
              data-tab-id="ACTIVE"
              onClick={() => setStatusFilter("ACTIVE")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer shadow-2xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                statusFilter === "ACTIVE"
                  ? "bg-accent text-accent-foreground border border-accent shadow-xs font-bold hover:bg-accent/90"
                  : "bg-background text-muted-foreground border border-border/80 hover:border-accent/60 hover:text-foreground hover:bg-accent/10 dark:hover:bg-accent/15"
              )}
            >
              <span><T source={"Active"} /></span>
              <span className="opacity-80">({stats?.active ?? 0})</span>
            </button>
            <button
              type="button"
              data-tab-id="PENDING_REVIEW"
              onClick={() => setStatusFilter("PENDING_REVIEW")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer shadow-2xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                statusFilter === "PENDING_REVIEW"
                  ? "bg-accent text-accent-foreground border border-accent shadow-xs font-bold hover:bg-accent/90"
                  : "bg-background text-muted-foreground border border-border/80 hover:border-accent/60 hover:text-foreground hover:bg-accent/10 dark:hover:bg-accent/15"
              )}
            >
              <span><T source={"Pending Review"} /></span>
              <span className="opacity-80">({stats?.pending ?? 0})</span>
            </button>
            <button
              type="button"
              data-tab-id="CHANGES_REQUESTED"
              onClick={() => setStatusFilter("CHANGES_REQUESTED")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer shadow-2xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                statusFilter === "CHANGES_REQUESTED"
                  ? "bg-accent text-accent-foreground border border-accent shadow-xs font-bold hover:bg-accent/90"
                  : "bg-background text-muted-foreground border border-border/80 hover:border-accent/60 hover:text-foreground hover:bg-accent/10 dark:hover:bg-accent/15"
              )}
            >
              <span><T source={"Changes Req."} /></span>
              <span className="opacity-80">({stats?.changesRequested ?? 0})</span>
            </button>
            <button
              type="button"
              data-tab-id="DRAFT"
              onClick={() => setStatusFilter("DRAFT")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer shadow-2xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                statusFilter === "DRAFT"
                  ? "bg-accent text-accent-foreground border border-accent shadow-xs font-bold hover:bg-accent/90"
                  : "bg-background text-muted-foreground border border-border/80 hover:border-accent/60 hover:text-foreground hover:bg-accent/10 dark:hover:bg-accent/15"
              )}
            >
              <span><T source={"Drafts"} /></span>
              <span className="opacity-80">({stats?.drafts ?? 0})</span>
            </button>
            <button
              type="button"
              data-tab-id="ARCHIVED"
              onClick={() => setStatusFilter("ARCHIVED")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer shadow-2xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                statusFilter === "ARCHIVED"
                  ? "bg-accent text-accent-foreground border border-accent shadow-xs font-bold hover:bg-accent/90"
                  : "bg-background text-muted-foreground border border-border/80 hover:border-accent/60 hover:text-foreground hover:bg-accent/10 dark:hover:bg-accent/15"
              )}
            >
              <span><T source={"Archived"} /></span>
              <span className="opacity-80">({stats?.archived ?? 0})</span>
            </button>
          </AnimatedTabs>
        </div>
      </div>

      {/* Directory Table / Cards */}
      {loadError ? null : filteredPartners.length === 0 ? (
        <Card className="min-h-64">
          <CardContent className="flex min-h-64 flex-col items-center justify-center gap-3 p-8 text-center">
            <Building2 className="size-10 text-muted-foreground/60" />
            <p className="font-semibold text-lg">
              <T source={"No Partners Found"} />
            </p>
            <p className="text-sm text-muted-foreground max-w-md">
              {stats.total === 0 ? (
                <T
                  source={
                    "No partner companies registered yet. Launch the dialog to onboard your first agency."
                  }
                />
              ) : (
                <T
                  source={"No partner companies match your current search query or status filter."}
                />
              )}
            </p>
            {stats.total === 0 ? (
              <Button onClick={() => setDialogOpen(true)} className="mt-2 gap-2 font-semibold">
                <Plus className="size-4" />
                <span>
                  <T source={"Onboard First Partner"} />
                </span>
              </Button>
            ) : (
              <Button
                variant="outline"
                onClick={() => {
                  resetSearch();
                  setStatusFilter("ALL");
                }}
                className="mt-2"
              >
                <T source={"Clear Filters"} />
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <>
          <p role="status" className={isRefreshing ? "text-xs text-muted-foreground" : "sr-only"}>
            {isRefreshing && <T source="Updating partners…" />}
          </p>
          {/* Desktop Table View */}
          <div role="region" tabIndex={0} aria-label={translateUi("Partner Companies")} aria-busy={isLoading || isRefreshing}
            className={`hidden ${viewMode === "table" ? "md:block" : "hidden"} max-w-full overflow-x-auto rounded-2xl border border-border bg-card shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring`}>
            <table className="w-full border-separate border-spacing-0 text-start text-sm">
              <thead className="sticky top-0 z-20">
                <tr className="select-none">
                  <th scope="col" className="py-3 px-4 w-10 text-center border-b border-border/80 bg-card/95 backdrop-blur-md first:rounded-tl-2xl">
                    <input
                      type="checkbox"
                      checked={allOnPageSelected}
                      ref={input => { if (input) input.indeterminate = selectedOnPage > 0 && !allOnPageSelected; }}
                      onChange={handleToggleSelectAll}
                      className="size-4 rounded accent-primary cursor-pointer"
                      aria-label={translateUi("Select all partners")}
                    />
                  </th>
                  <th scope="col" className="py-3 px-4 text-start border-b border-border/80 bg-card/95 backdrop-blur-md text-[11px] uppercase tracking-wider font-bold text-muted-foreground">
                    <T source={"Company & Brand"} />
                  </th>
                  <th scope="col" className="py-3 px-4 text-start border-b border-border/80 bg-card/95 backdrop-blur-md text-[11px] uppercase tracking-wider font-bold text-muted-foreground">
                    <T source={"Location & Contact"} />
                  </th>
                  <th scope="col" className="py-3 px-4 text-start border-b border-border/80 bg-card/95 backdrop-blur-md text-[11px] uppercase tracking-wider font-bold text-muted-foreground">
                    <T source={"Currency"} />
                  </th>
                  <th scope="col" className="py-3 px-4 text-start border-b border-border/80 bg-card/95 backdrop-blur-md text-[11px] uppercase tracking-wider font-bold text-muted-foreground">
                    <T source={"Status"} />
                  </th>
                  <th scope="col" className="sticky end-0 z-30 border-s border-b border-border/80 bg-card px-4 py-3 text-end text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    <T source={"Actions"} />
                  </th>
                </tr>
              </thead>
              <tbody className="[&_td]:border-b [&_td]:border-border/60 [&_tr:last-child_td]:border-b-0 [&_tr:last-child_td:first-child]:rounded-bl-2xl [&_tr:last-child_td:last-child]:rounded-br-2xl">
                {desktop && viewMode === "table" && filteredPartners.map((partner) => <MemoizedListItem key={partner.id} item={partner} render={renderTablePartner} />)}
              </tbody>
            </table>
          </div>

          {/* Desktop Visual Grid / Cards View */}
          <div
            aria-busy={isLoading || isRefreshing}
            className={`hidden ${
              viewMode === "grid" ? "md:grid md:grid-cols-2 lg:grid-cols-3" : "hidden"
            } gap-4`}
          >
            {desktop && viewMode === "grid" && filteredPartners.map((partner) => <MemoizedListItem key={partner.id} item={partner} render={renderGridPartner} />)}
          </div>

          {/* Mobile Card View (< 768px) */}
          <div aria-busy={isLoading || isRefreshing} className="grid gap-3 md:hidden">
            {!desktop && filteredPartners.map((partner) => <MemoizedListItem key={partner.id} item={partner} render={renderMobilePartner} />)}
          </div>
        </>
      )}

      {/* Floating Batch Actions Bar */}
      {selectedIds.length > 0 && (
        <div className="fixed bottom-6 start-1/2 -translate-x-1/2 z-30 flex items-center gap-3 rounded-2xl border bg-background/95 px-5 py-3 shadow-xl backdrop-blur-md">
          <span className="text-xs font-bold text-foreground">
            {translateUi("{count} agencies selected", { count: selectedIds.length })}
          </span>
          <div className="h-4 w-px bg-border" />
          <Button permission="partners.export"
            type="button"
            variant="outline"
            size="sm"
            disabled={isExporting}
            onClick={() => handleExportSelected()}
            className="h-8 gap-1.5 text-xs"
          >
            {isExporting ? <LoaderCircle className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
            <span>
              <T source={"Export selected ({count})"} values={{ count: selectedIds.length }} />
            </span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setSelectedIds([])}
            className="h-8 text-xs text-muted-foreground hover:text-foreground"
          >
            <T source={"Deselect all"} />
          </Button>
        </div>
      )}

      {/* Smart Pagination */}
      <Pagination
        navigation={pagination}
        nextCursor={nextCursor}
        count={partners.length}
        total={filteredTotal}
        busy={isLoading || isRefreshing}
      />

      {/* Compact Onboarding Dialog */}
      {dialogOpen && (
        <PartnerDialog
          onExit={() => setDialogOpen(false)}
          onCreated={() => {
            void refreshPartners(true);
          }}
        />
      )}

      {/* Export Options Dialog */}
      <DialogRoot open={exportDialogOpen} onOpenChange={setExportDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Download className="size-5 text-primary" />
              <span><T source={"Export Partner Directory"} /></span>
            </DialogTitle>
            <DialogDescription>
              <T source={"Choose whether to export all records matching your filter or only the partners loaded on the current page."} />
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3 py-3">
            <button
              type="button"
              disabled={isExporting}
              onClick={() => void handleExportAllMatching()}
              className="w-full flex items-center justify-between p-3.5 rounded-xl border border-border hover:border-primary/50 hover:bg-primary/5 transition-all text-start cursor-pointer group"
            >
              <div>
                <p className="text-sm font-semibold text-foreground group-hover:text-primary transition-colors">
                  <T source={"Export all matching partners"} />
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  <T source={"All {count} partners matching status and search filters"} values={{ count: filteredTotal }} />
                </p>
              </div>
              <Download className="size-4 text-primary shrink-0" />
            </button>

            <button
              type="button"
              disabled={isExporting}
              onClick={() => { handleExportVisible(); setExportDialogOpen(false); }}
              className="w-full flex items-center justify-between p-3.5 rounded-xl border border-border hover:border-accent/50 hover:bg-muted/40 transition-all text-start cursor-pointer group"
            >
              <div>
                <p className="text-sm font-semibold text-foreground group-hover:text-accent transition-colors">
                  <T source={"Export current page only"} />
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  <T source={"Only the {count} partners currently loaded in view"} values={{ count: filteredPartners.length }} />
                </p>
              </div>
              <Download className="size-4 text-muted-foreground shrink-0" />
            </button>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => setExportDialogOpen(false)}>
              <T source={"Cancel"} />
            </Button>
          </DialogFooter>
        </DialogContent>
      </DialogRoot>

      {/* Quick Invitation Modal */}
      <DialogRoot open={Boolean(invitePartner)} onOpenChange={(open) => !open && setInvitePartner(null)}>
        <DialogContent>
          <form onSubmit={handleSendInvite}>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <MailPlus className="size-5 text-primary" />
                <span>
                  <T source={"Invite Operator to Partner Portal"} />
                </span>
              </DialogTitle>
              <DialogDescription>
                <T source={"Send a secure portal invitation for"} />{" "}
                <strong>{invitePartner?.displayName || invitePartner?.legalName}</strong>.
              </DialogDescription>
            </DialogHeader>

            <DialogBody className="space-y-4 pt-2">
              {inviteError && (
                <div className="rounded-lg bg-destructive/10 p-3 text-xs text-destructive">
                  {translateUi(String(inviteError ?? ""))}
                </div>
              )}

              {generatedInviteUrl ? (
                <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 space-y-3">
                  <div className="flex items-center gap-2 text-primary font-bold text-xs">
                    <CheckCircle2 className="size-4" />
                    <span>
                      <T source={"Invitation Link Ready!"} />
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    <T source={"Copy and share this secure link with"} /> <strong>{inviteEmail}</strong>:
                  </p>
                  <div className="flex items-center gap-2">
                    <Input readOnly value={generatedInviteUrl} className="font-mono text-xs h-9 bg-background" />
                    <Button
                      type="button"
                      onClick={handleCopyGeneratedLink}
                      className="gap-1.5 px-3 h-9 text-xs font-semibold shrink-0"
                    >
                      {copiedLink ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
                      <span>{copiedLink ? <T source={"Copied"} /> : <T source={"Copy"} />}</span>
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold" htmlFor="inv-name">
                      <T source={"Operator Full Name *"} />
                    </label>
                    <Input
                      id="inv-name"
                      value={inviteName}
                      onChange={(e) => setInviteName(e.target.value)}
                      placeholder={translateUi("e.g. Sara Ahmed")}
                      maxLength={100}
                      required
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold" htmlFor="inv-email">
                      <T source={"Operator Email Address *"} />
                    </label>
                    <Input
                      id="inv-email"
                      type="email"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder={translateUi("e.g. sara@agency.com")}
                      maxLength={320}
                      required
                    />
                  </div>
                </>
              )}
            </DialogBody>

            <DialogFooter className="pt-4">
              <DialogClose asChild>
                <Button type="button" variant="outline">
                  {generatedInviteUrl ? <T source={"Close"} /> : <T source={"Cancel"} />}
                </Button>
              </DialogClose>
              {!generatedInviteUrl && (
                <Button permission="partners.edit" type="submit" disabled={inviteBusy} className="gap-2 font-semibold">
                  <Send className="size-4" />
                  <span>{inviteBusy ? <T source={"Generating…"} /> : <T source={"Generate Invitation"} />}</span>
                </Button>
              )}
            </DialogFooter>
          </form>
        </DialogContent>
      </DialogRoot>

      {/* Quick Status Transition Modal */}
      <DialogRoot
        open={Boolean(statusModalPartner && targetStatus)}
        onOpenChange={(open) => {
          if (!open) {
            setStatusModalPartner(null);
            setTargetStatus(null);
            setStatusReason("");
            setStatusWarningEnabled(false);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {targetStatus === "ACTIVE" ? (
                <T source={"Accept & Activate Partner Agency"} />
              ) : targetStatus === "REJECTED" ? (
                <T source={"Decline Partner Application"} />
              ) : targetStatus === "SUSPENDED" ? (
                <T source={"Suspend Partner Agency"} />
              ) : targetStatus === "ARCHIVED" ? (
                <T source={"Archive Partner Record"} />
              ) : (
                <T source={"Change Partner Agency Status"} />
              )}
            </DialogTitle>
            <DialogDescription>
              {targetStatus === "ACTIVE" ? (
                <>
                  <T source={"Approve and activate"} />{" "}
                  <strong>{statusModalPartner?.displayName || statusModalPartner?.legalName}</strong>
                  <T
                    source={
                      ". This agency will be granted immediate access to confidential wholesale B2B rates and live reservations."
                    }
                  />
                </>
              ) : targetStatus === "REJECTED" ? (
                <>
                  <T source={"Decline onboarding application for"} />{" "}
                  <strong>{statusModalPartner?.displayName || statusModalPartner?.legalName}</strong>
                  <T
                    source={
                      ". This company will be marked as Rejected and barred from operational reservations."
                    }
                  />
                </>
              ) : (
                <>
                  <T source={"Are you sure you want to transition"} />{" "}
                  <strong>{statusModalPartner?.displayName || statusModalPartner?.legalName}</strong>{" "}
                  <T source={"to"} />{" "}
                  <span className="font-semibold text-foreground">
                    {targetStatus && <LocalizedCode value={targetStatus} />}
                  </span>
                  ?
                </>
              )}
            </DialogDescription>
          </DialogHeader>

          <DialogBody className="pt-2">
            <label className="mb-4 grid gap-1.5 text-sm font-medium">
              <span><T source="Target Partner Status" /></span>
              <select
                value={targetStatus ?? ""}
                onChange={(e) => setTargetStatus(e.target.value as PartnerStatus)}
                disabled={statusBusy}
                className="h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm shadow-sm transition-colors focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50"
              >
                {partnerStatuses.map((st) => (
                  <option key={st} value={st}>
                    {localizedCode(st, translateUi)}
                  </option>
                ))}
              </select>
            </label>

            {targetStatus === "ACTIVE" && (
              <label className="mb-4 flex items-center justify-between gap-4 rounded-xl border bg-muted/20 p-3 text-sm font-semibold">
                <span><T source="Apply Negative Wallet Warning" /></span>
                <input
                  type="checkbox"
                  role="switch"
                  checked={statusWarningEnabled}
                  onChange={(e) => setStatusWarningEnabled(e.target.checked)}
                  aria-label={translateUi("Apply Negative Wallet Warning")}
                  className="size-5 accent-rose-600"
                />
              </label>
            )}
            <label className="mb-4 grid gap-2 text-sm">
              <T source="Reason for this status change (optional)" />
              <Input
                value={statusReason}
                onChange={(event) => setStatusReason(event.target.value)}
                maxLength={500}
                disabled={statusBusy}
                placeholder={translateUi("Optional note")}
              />
            </label>
            {statusError && (
              <div className="rounded-lg bg-destructive/10 p-3 text-xs text-destructive mb-3">
                {translateUi(String(statusError ?? ""))}
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              {targetStatus === "ACTIVE" ? (
                <T
                  source={
                    "Active partners gain full access to search catalog, make live bookings, and access API integrations."
                  }
                />
              ) : targetStatus === "REJECTED" ? (
                <T
                  source={
                    "Declines onboarding application. The company is barred from operational reservations."
                  }
                />
              ) : targetStatus === "PENDING_REVIEW" ? (
                <T source={"Moves the company into the review queue for legal compliance checks."} />
              ) : targetStatus === "CHANGES_REQUESTED" ? (
                <T source={"Returns the company profile for required revisions before approval."} />
              ) : targetStatus === "DRAFT" ? (
                <T source={"Sets company record to draft state for ongoing editing."} />
              ) : targetStatus === "ARCHIVED" ? (
                <T source={"Archiving marks the company inactive while preserving historical bookings and accounting records."} />
              ) : targetStatus === "SUSPENDED" ? (
                <T source={"Suspended partners are immediately logged out of all active sessions and blocked from new reservations. Past bookings and financial balances remain safe."} />
              ) : (
                <T source={"Update will take effect immediately."} />
              )}
            </p>
          </DialogBody>

          <DialogFooter className="pt-4">
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={statusBusy}>
                <T source={"Cancel"} />
              </Button>
            </DialogClose>
            <Button permission="partners.approve"
              type="button"
              disabled={statusBusy || statusModalPartner?.status === targetStatus || Boolean(statusReason.trim() && statusReason.trim().length < 10)}
              onClick={() => void handleConfirmStatusChange()}
              className={`gap-2 font-semibold ${
                targetStatus === "REJECTED" || targetStatus === "SUSPENDED" || targetStatus === "ARCHIVED"
                  ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  : targetStatus === "ACTIVE"
                  ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                  : "bg-primary text-primary-foreground hover:bg-primary/90"
              }`}
            >
              {targetStatus === "REJECTED" || targetStatus === "SUSPENDED" || targetStatus === "ARCHIVED" ? (
                <X className="size-4" />
              ) : (
                <Check className="size-4" />
              )}
              <span>
                {statusBusy ? (
                  <T source={"Updating…"} />
                ) : statusModalPartner?.status === targetStatus ? (
                  <T source={"Select Different Status"} />
                ) : targetStatus === "ACTIVE" ? (
                  <T source={"Accept & Activate"} />
                ) : targetStatus === "REJECTED" ? (
                  <T source={"Decline Application"} />
                ) : targetStatus === "SUSPENDED" ? (
                  <T source={"Suspend Partner"} />
                ) : targetStatus === "ARCHIVED" ? (
                  <T source={"Archive Partner"} />
                ) : (
                  <T source={"Confirm & Apply"} />
                )}
              </span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </DialogRoot>

      {/* Password Reset Link Generated Dialog */}
      <DialogRoot open={Boolean(resetResult)} onOpenChange={(open) => {
        if (!open) {
          setResetResult(null);
          setCopiedResetUrl(false);
        }
      }}>
        <DialogContent>
          <div className="space-y-4 py-2">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <KeyRound className="size-5 text-amber-600" />
                <T source={"Password Reset Link Generated"} />
              </DialogTitle>
              <DialogDescription>
                {resetResult ? translateUi("A secure one-time password reset link has been created for {name} ({email}).", {
                  name: resetResult.name,
                  email: resetResult.email,
                }) : ""}
              </DialogDescription>
            </DialogHeader>

            <DialogBody className="space-y-3">
              <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3.5 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2.5">
                <ShieldCheck className="size-4 shrink-0 text-emerald-600" />
                <span><T source={"Single-use cryptographic token. Valid for 60 minutes."} /></span>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground"><T source={"Password Reset Link"} /></label>
                <div className="flex items-center gap-2">
                  <Input
                    readOnly
                    value={resetResult?.resetUrl ?? ""}
                    className="font-mono text-xs h-10 bg-background selection:bg-primary/20"
                  />
                  <Button
                    type="button"
                    onClick={() => {
                      if (resetResult?.resetUrl) {
                        void navigator.clipboard.writeText(resetResult.resetUrl);
                        setCopiedResetUrl(true);
                        setTimeout(() => setCopiedResetUrl(false), 2000);
                      }
                    }}
                    className="gap-1.5 px-3 h-10 text-xs font-semibold shrink-0"
                  >
                    {copiedResetUrl ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
                    <span>{copiedResetUrl ? <T source={"Copied!"} /> : <T source={"Copy Link"} />}</span>
                  </Button>
                </div>
              </div>

              <div className="rounded-lg bg-muted/60 p-3 text-xs text-muted-foreground space-y-1">
                <p>• <T source={"Share this link directly with the partner so they can create or update their password."} /></p>
                <p>• <T source={"For security, all existing active login sessions for this account have been terminated."} /></p>
              </div>
            </DialogBody>

            <DialogFooter className="flex items-center justify-between sm:justify-between pt-2">
              {resetResult?.resetUrl ? (
                <Button asChild variant="outline" size="sm" className="gap-1.5 text-xs">
                  <a href={resetResult.resetUrl} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="size-3.5" />
                    <span><T source={"Open in new tab"} /></span>
                  </a>
                </Button>
              ) : <div />}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setResetResult(null);
                  setCopiedResetUrl(false);
                }}
              >
                <T source={"Done"} />
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </DialogRoot>
    </div>
  );
}
