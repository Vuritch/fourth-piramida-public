"use client";
import { PageHeader } from "@/components/page-header";
import { usePagedLookup } from "@/lib/use-paged-lookup";
import { LookupPages } from "@/components/ui/lookup-pages";
import { Pagination, useCursorPagination } from "@/components/ui/pagination";
import { DocumentDownload } from "@/components/document-download";
import { requestErrorMessage, readApiData, fetchApiResponse as fetch } from "@/lib/api-fetch";
import { toast } from "@/components/ui/toast";
import { T, useT } from "@/components/localization-provider";
import { effectiveStatementBalance, formatStatementAmount, frozenStatementBalance, formatStatementBalanceDisplay, statementChargeParts, statementCollectionMovement } from "@/lib/statement-balance";
import { statementStatistics } from "@fourth-piramida/access";
import { resolveStatementKpis, formatCents, formatAbsCents } from "@/lib/statement-kpi";
import { Can } from "@/components/access-provider";
import { StatementReconciliationPanel } from "@/components/statement-reconciliation-panel";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Building2,
  Calendar,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronsUpDown,
  Clock,
  Compass,
  Copy,
  CreditCard,
  DollarSign,
  Download,
  ExternalLink,
  Eye,
  FileEdit,
  FileSpreadsheet,
  FileText,
  HelpCircle,
  History,
  Hotel,
  Info,
  LayoutGrid,
  List,
  LoaderCircle,
  MessageSquare,
  Plus,
  RotateCcw,
  Scale,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Undo2,
  Users,
  Wallet,
  X,
  XCircle,
} from "lucide-react";
import { Popover } from "radix-ui";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";

import { BusinessMessagePanel } from "@/components/business-message-panel";
import { BookingManifestPanel } from "@/components/booking-manifest-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/access-button";
import { AnimatedTabs } from "@/components/ui/animated-tabs";
import { StatusBeacon } from "@/components/ui/status-beacon";
import { Skeleton } from "@/components/ui/skeleton";
import { AppTooltip } from "@/components/ui/tooltip";
import { FormAlert } from "@/components/ui/form-alert";
import { cn } from "@/lib/utils";
import { LocalizedCode, localizedCode } from "@/components/localized-code";
import {
  Card,
  CardContent,
  CardHeader,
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

export type Mode = "platform" | "partner";

export type Partner = Readonly<{
  id: string;
  legalName: string;
  displayName: string | null;
  status: string;
}>;

export type StatementStatus =
  | "PREPARED"
  | "VOIDED"
  | "AWAITING_PARTNER_REVIEW"
  | "DISPUTED"
  | "RESOLVED"
  | "CLOSED";

export type Statement = Readonly<{
  id: string;
  partnerCompanyId: string;
  currencyCode: string;
  periodStart: string;
  periodEnd: string;
  openingBalance: string;
  closingBalance: string;
  status: StatementStatus;
  preparedAt: string;
  issuedAt: string | null;
  acceptedAt: string | null;
  closedAt: string | null;
  partnerCompany?: Readonly<{
    id: string;
    legalName: string;
    displayName: string | null;
    contactName?: string | null;
    contactEmail?: string | null;
    contactPhone?: string | null;
    country?: string | null;
    city?: string | null;
    businessType?: string | null;
  }> | null;
  reconciliation?: Readonly<{
    id: string;
    originalOpeningBalance: string;
    originalClosingBalance: string;
    frozenLinesTotal: string;
    frozenLineCount: number;
    correctedClosingBalance: string;
    reason: string;
    createdAt: string;
    actor: { name: string; role: string | null };
  }> | null;
}>;

export type StatementBooking = Readonly<{
  actualCollectionAmount?: string;
  actualFpCollectionAmount?: string;
  actualPartnerCollectionAmount?: string;
  unconvertedCollectionCount?: number;
  id: string;
  officialReference: string | null;
  serviceDate: string | null;
  departureLocalTime: string | null;
  leadGuestName: string | null;
  pickupHotelName: string | null;
  roomNumber: string | null;
  adultCount: number;
  childCount: number;
  infantCount: number;
  customerSellingAmount: string | null;
  expectedFpCollectionAmount: string | null;
  declaredPartnerCollectionAmount: string | null;
  notes: string | null;
  pickupPartnerNote: string | null;
  product: { id: string; name: string; code: string } | null;
  commercialSnapshot?: { baseUsdAmount?: string | null; addonUsdAmount?: string | null } | null | undefined;
  extraServices?: readonly { label: string; quantity: number; amountUsd: string; totalUsd: string }[] | undefined;
  costCurrencyCode?: string | null;
  tourCost?: string | null;
  extraCost?: string | null;
}>;

export type StatementLine = Readonly<{
  id: string;
  ledgerEntryId: string;
  signedAmount: string;
  type: string;
  bookingId: string | null;
  postedAt: string;
  memo: string | null;
  booking?: StatementBooking | null;
  bookingChargeAmount?: string;
}>;

export type StatementEvent = Readonly<{
  id: string;
  action: string;
  note: string | null;
  createdAt: string;
  actor: { name: string; role: string | null };
}>;

export type Detail = Statement &
  Readonly<{
    currentFinanceBalance?: string | null;
    relatedCaseCount?: number | null;
    relatedCases?: { id: string; subject: string; status: string }[] | null;
    contextMode?: "FROZEN_AT_PREPARATION" | "LIVE_HISTORICAL_CONTEXT";
    frozenNetMovement?: string;
    linePage?: { total: number; nextPage: number | null; view: string };
    summary?: { stats: ReturnType<typeof statementStatistics>; kpiLines: { type: string; signedAmount: string; count: number }[]; walletTotal: number; walletCount: number; lineCount: number };
    lines: readonly StatementLine[];
    events: readonly StatementEvent[];
  }>;

const data = async <Value,>(response: Response): Promise<Value> => {
  const value = await readApiData<Value>(response);
  const record = (item: unknown): item is Record<string, unknown> =>
    Boolean(item && typeof item === "object" && !Array.isArray(item));
  const statement = (item: unknown) =>
    record(item) &&
    [
      "id",
      "partnerCompanyId",
      "currencyCode",
      "periodStart",
      "periodEnd",
      "status",
      "openingBalance",
      "closingBalance",
    ].every((key) => typeof item[key] === "string") &&
    [
      "PREPARED",
      "VOIDED",
      "AWAITING_PARTNER_REVIEW",
      "DISPUTED",
      "RESOLVED",
      "CLOSED",
    ].includes(String(item["status"])) &&
    ["openingBalance", "closingBalance"].every((key) =>
      /^-?\d+(\.\d+)?$/.test(String(item[key]))
    ) &&
    ["periodStart", "periodEnd"].every((key) =>
      Number.isFinite(Date.parse(String(item[key])))
    );
  if (!record(value))
    throw new Error(
      "The service returned invalid statement data. Retry before continuing."
    );
  if ("items" in value) {
    if (
      !Array.isArray(value["items"]) ||
      !value["items"].every(statement) ||
      !(value["nextCursor"] === null || typeof value["nextCursor"] === "string") ||
      !record(value["byStatus"]) ||
      Object.values(value["byStatus"]).some(
        (count) => typeof count !== "number" || !Number.isInteger(count) || count < 0
      )
    )
      throw new Error(
        "The service returned invalid statement data. Retry before continuing."
      );
  } else if (
    !statement(value) ||
    ("lines" in value &&
      (!Array.isArray(value["lines"]) ||
        !value["lines"].every(
          (line) =>
            record(line) &&
            ["id", "signedAmount", "ledgerEntryId", "type", "postedAt"].every(
              (key) => typeof line[key] === "string"
            ) &&
            /^-?\d+(\.\d+)?$/.test(String(line["signedAmount"]))
        ))) ||
    ("events" in value &&
      (!Array.isArray(value["events"]) ||
        !value["events"].every(
          (event) =>
            record(event) &&
            typeof event["id"] === "string" &&
            typeof event["action"] === "string" &&
            typeof event["createdAt"] === "string" &&
            record(event["actor"]) &&
            typeof event["actor"]["name"] === "string"
        )))
  )
    throw new Error(
      "The service returned invalid statement data. Retry before continuing."
    );
  return value;
};

const detailData = async (response: Response): Promise<Detail> => {
  const value = await data<Detail>(response);
  if (!Array.isArray(value.lines) || !Array.isArray(value.events))
    throw new Error(
      "The service returned invalid statement data. Retry before continuing."
    );
  return value;
};

function formatStatementReference(id: string, length?: number): string {
  return `ST-${id.replaceAll("-", "").slice(0, length).toUpperCase()}`;
}

function formatDate(value: string): string {
  try {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    const day = String(date.getUTCDate()).padStart(2, "0");
    const month = String(date.getUTCMonth() + 1).padStart(2, "0");
    const year = date.getUTCFullYear();
    return `${day}/${month}/${year}`;
  } catch {
    return "—";
  }
}

function formatShortDate(value: string): string {
  try {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    const day = String(date.getUTCDate()).padStart(2, "0");
    const month = String(date.getUTCMonth() + 1).padStart(2, "0");
    const year = date.getUTCFullYear();
    return `${day}/${month}/${year}`;
  } catch {
    return "—";
  }
}

function toExclusivePeriodEnd(inclusiveDateStr: string): string {
  const d = new Date(`${inclusiveDateStr}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function formatShortPeriodEnd(value: string): string {
  try {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    if (date.getUTCHours() === 0 && date.getUTCMinutes() === 0 && date.getUTCSeconds() === 0 && date.getUTCMilliseconds() === 0) {
      date.setUTCDate(date.getUTCDate() - 1);
    }
    const day = String(date.getUTCDate()).padStart(2, "0");
    const month = String(date.getUTCMonth() + 1).padStart(2, "0");
    const year = date.getUTCFullYear();
    return `${day}/${month}/${year}`;
  } catch {
    return "—";
  }
}

function formatPeriodEndDate(value: string): string {
  try {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    if (date.getUTCHours() === 0 && date.getUTCMinutes() === 0 && date.getUTCSeconds() === 0 && date.getUTCMilliseconds() === 0) {
      date.setUTCDate(date.getUTCDate() - 1);
    }
    return formatDate(date.toISOString());
  } catch {
    return "—";
  }
}

function formatPeriodEndIso(value: string): string {
  try {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value.slice(0, 10);
    if (date.getUTCHours() === 0 && date.getUTCMinutes() === 0 && date.getUTCSeconds() === 0 && date.getUTCMilliseconds() === 0) {
      date.setUTCDate(date.getUTCDate() - 1);
    }
    return date.toISOString().slice(0, 10);
  } catch {
    return value.slice(0, 10);
  }
}

function formatDateTime(value: string): string {
  try {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    const day = String(date.getUTCDate()).padStart(2, "0");
    const month = String(date.getUTCMonth() + 1).padStart(2, "0");
    const year = date.getUTCFullYear();
    const hours = String(date.getUTCHours()).padStart(2, "0");
    const mins = String(date.getUTCMinutes()).padStart(2, "0");
    return `${day}/${month}/${year} · ${hours}:${mins}`;
  } catch {
    return "—";
  }
}

function format24HourTime(timeStr: string | null | undefined): string {
  if (!timeStr) return "";
  const parts = timeStr.split(":");
  if (parts.length >= 2) {
    return `${parts[0]}:${parts[1]}`;
  }
  return timeStr;
}

function csvCell(value: string): string {
  const safe =
    /^[=+@\t\r]/.test(value) ||
    (value.startsWith("-") && !/^-\d+(\.\d+)?$/.test(value))
      ? `'${value}`
      : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

function StatusBadge({ status, closingBalance }: Readonly<{ status: StatementStatus; closingBalance?: string | number | null }>) {
  switch (status) {
    case "CLOSED": {
      const hasOpenBalance = closingBalance != null && Math.abs(Number(closingBalance)) > 0.005;
      if (hasOpenBalance) {
        return (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-500/10 px-2.5 py-0.5 text-xs font-semibold text-blue-700 dark:text-blue-400 border border-blue-500/20">
            <CheckCircle2 className="size-3 text-blue-500" />
            <T source={"Closed (Acknowledged)"} />
          </span>
        );
      }
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
          <CheckCircle2 className="size-3 text-emerald-500" />
          <T source={"Settled & Closed"} />
        </span>
      );
    }
    case "RESOLVED":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
          <Check className="size-3 text-emerald-500" />
          <T source={"Resolved"} />
        </span>
      );
    case "AWAITING_PARTNER_REVIEW":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-2.5 py-0.5 text-xs font-semibold text-amber-700 dark:text-amber-400 border border-amber-500/20">
          <StatusBeacon status="amber" size="sm" ping />
          <T source={"Awaiting Review"} />
        </span>
      );
    case "PREPARED":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-500/10 px-2.5 py-0.5 text-xs font-semibold text-blue-700 dark:text-blue-400 border border-blue-500/20">
          <Sparkles className="size-3 text-blue-500" />
          <T source={"Draft"} />
        </span>
      );
    case "DISPUTED":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/10 px-2.5 py-0.5 text-xs font-semibold text-rose-700 dark:text-rose-400 border border-rose-500/20">
          <StatusBeacon status="rose" size="sm" ping />
          <T source={"Disputed"} />
        </span>
      );
    case "VOIDED":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground border border-border">
          <XCircle className="size-3 text-muted-foreground" />
          <T source={"Voided"} />
        </span>
      );
  }
}

function DisputeCaseBadge({ status, mode = "platform" }: Readonly<{ status: string; mode?: "platform" | "partner" }>) {
  switch (status) {
    case "OPEN":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-400 border border-amber-500/20">
          <StatusBeacon status="amber" size="sm" ping />
          <T source={"Open"} />
        </span>
      );
    case "UNDER_REVIEW":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-blue-500/10 px-2 py-0.5 text-[10px] font-semibold text-blue-700 dark:text-blue-400 border border-blue-500/20">
          <Clock className="size-2.5 text-blue-500" />
          <T source={"Under Review"} />
        </span>
      );
    case "WAITING_FOR_PARTNER":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-purple-500/10 px-2 py-0.5 text-[10px] font-semibold text-purple-700 dark:text-purple-400 border border-purple-500/20">
          <Send className="size-2.5 text-purple-500" />
          <T source={mode === "partner" ? "Action Required" : "Awaiting Partner"} />
        </span>
      );
    case "RESOLVED":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
          <CheckCircle2 className="size-2.5 text-emerald-500" />
          <T source={"Resolved"} />
        </span>
      );
    case "REJECTED":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/10 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:text-rose-400 border border-rose-500/20">
          <XCircle className="size-2.5 text-rose-500" />
          <T source={"Rejected"} />
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground border border-border">
          <LocalizedCode value={status} />
        </span>
      );
  }
}


function getCategoryIcon(category: string) {
  switch (category) {
    case "TOUR_CHARGES":
      return {
        icon: Compass,
        color: "text-amber-800 dark:text-amber-300 bg-amber-500/10 border-amber-500/20",
      };
    case "CANCELLATIONS":
      return {
        icon: RotateCcw,
        color: "text-rose-700 dark:text-rose-400 bg-rose-500/10 border-rose-500/20",
      };
    case "GUEST_COLLECTIONS":
      return {
        icon: Users,
        color: "text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/20",
      };
    case "PARTNER_PAYMENTS":
      return {
        icon: Building2,
        color: "text-blue-700 dark:text-blue-400 bg-blue-500/10 border-blue-500/20",
      };
    case "WALLET_TRANSFERS":
      return {
        icon: Wallet,
        color: "text-purple-700 dark:text-purple-400 bg-purple-500/10 border-purple-500/20",
      };
    case "ADJUSTMENTS":
      return {
        icon: Scale,
        color: "text-indigo-700 dark:text-indigo-400 bg-indigo-500/10 border-indigo-500/20",
      };
    case "REVERSALS":
      return {
        icon: Undo2,
        color: "text-zinc-700 dark:text-zinc-400 bg-zinc-500/10 border-zinc-500/20",
      };
    case "AUDIT_CORRECTION":
    default:
      return {
        icon: ShieldCheck,
        color: "text-teal-700 dark:text-teal-400 bg-teal-500/10 border-teal-500/20",
      };
  }
}

const PARTNER_AVATAR_THEMES = [
  { bg: "bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/25", hover: "group-hover:bg-blue-600 group-hover:text-white" },
  { bg: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25", hover: "group-hover:bg-emerald-600 group-hover:text-white" },
  { bg: "bg-purple-500/10 text-purple-700 dark:text-purple-400 border-purple-500/25", hover: "group-hover:bg-purple-600 group-hover:text-white" },
  { bg: "bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/25", hover: "group-hover:bg-amber-600 group-hover:text-white" },
  { bg: "bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/25", hover: "group-hover:bg-rose-600 group-hover:text-white" },
  { bg: "bg-cyan-500/10 text-cyan-700 dark:text-cyan-400 border-cyan-500/25", hover: "group-hover:bg-cyan-600 group-hover:text-white" },
  { bg: "bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 border-indigo-500/25", hover: "group-hover:bg-indigo-600 group-hover:text-white" },
  { bg: "bg-teal-500/10 text-teal-700 dark:text-teal-400 border-teal-500/25", hover: "group-hover:bg-teal-600 group-hover:text-white" },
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

function ExcursionsTableSkeleton() {
  return (
    <div className="animate-in fade-in-50 duration-200">
      {/* Desktop Table Skeleton */}
      <div className="hidden md:block overflow-hidden min-h-[580px] max-h-[76vh] rounded-2xl border border-border shadow-2xs bg-card">
        <table className="w-full text-start text-xs border-separate border-spacing-0">
          <thead className="sticky top-0 z-30 select-none bg-card shadow-xs">
            <tr className="border-b border-border/80">
              <th scope="col" className="sticky top-0 z-30 w-[108px] py-2.5 px-2 text-start whitespace-nowrap font-bold text-muted-foreground border-b border-border/80 bg-card shadow-xs first:rounded-tl-2xl">
                <T source={"Service Date"} />
              </th>
              <th scope="col" className="sticky top-0 z-30 min-w-[105px] py-2.5 px-2 text-start font-bold text-muted-foreground border-b border-border/80 bg-card shadow-xs">
                <T source={"Excursion / Tour"} />
              </th>
              <th scope="col" className="sticky top-0 z-30 min-w-[95px] max-w-[165px] py-2.5 px-2 text-start font-bold text-muted-foreground border-b border-border/80 bg-card shadow-xs">
                <T source={"Hotel & Room"} />
              </th>
              <th scope="col" className="sticky top-0 z-30 w-[74px] py-2.5 px-1.5 text-center whitespace-nowrap font-bold text-muted-foreground border-b border-border/80 bg-card shadow-xs">
                <T source={"Guests"} />
              </th>
              <th scope="col" className="sticky top-0 z-30 w-[88px] py-2.5 px-1.5 text-end whitespace-nowrap font-bold text-muted-foreground border-b border-border/80 bg-card shadow-xs">
                <T source={"Tour Cost"} />
              </th>
              <th scope="col" className="sticky top-0 z-30 w-[78px] py-2 px-1.5 text-end leading-tight font-bold text-muted-foreground border-b border-border/80 bg-card shadow-xs">
                <T source={"Extras & Add-ons"} />
              </th>
              <th scope="col" className="sticky top-0 z-30 w-[86px] py-2.5 px-1.5 text-end whitespace-nowrap font-bold text-muted-foreground border-b border-border/80 bg-card shadow-xs">
                <T source={"Collections"} />
              </th>
              <th scope="col" className="sticky top-0 z-30 w-[90px] py-2.5 px-1.5 text-end whitespace-nowrap font-bold text-muted-foreground border-b border-border/80 bg-card shadow-xs">
                <T source={"Net Total"} />
              </th>
              <th scope="col" className="sticky top-0 z-30 w-[56px] py-2.5 px-1 text-center font-bold text-muted-foreground border-b border-border/80 bg-card shadow-xs last:rounded-tr-2xl">
                <T source={"Actions"} />
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/50">
            {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
              <tr key={idx} className="hover:bg-muted/10 transition">
                <td className="py-3 px-2">
                  <div className="space-y-1.5">
                    <Skeleton className="h-4 w-18 rounded-md" />
                    <Skeleton className="h-3 w-14 rounded opacity-70" />
                  </div>
                </td>
                <td className="py-3 px-2">
                  <div className="space-y-1.5">
                    <Skeleton className="h-4 w-36 sm:w-44 rounded-md" />
                    <Skeleton className="h-3 w-20 rounded opacity-60" />
                  </div>
                </td>
                <td className="py-3 px-2">
                  <div className="space-y-1.5">
                    <Skeleton className="h-4 w-28 sm:w-32 rounded-md" />
                    <Skeleton className="h-3 w-14 rounded opacity-60" />
                  </div>
                </td>
                <td className="py-3 px-1.5 text-center">
                  <div className="flex flex-col items-center justify-center space-y-1">
                    <Skeleton className="h-5 w-14 rounded-full" />
                    <Skeleton className="h-3 w-12 rounded opacity-60" />
                  </div>
                </td>
                <td className="py-3 px-1.5 text-end">
                  <div className="flex justify-end">
                    <Skeleton className="h-4 w-18 rounded-md" />
                  </div>
                </td>
                <td className="py-3 px-1.5 text-end">
                  <div className="flex justify-end">
                    <Skeleton className="h-4 w-14 rounded-md" />
                  </div>
                </td>
                <td className="py-3 px-1.5 text-end">
                  <div className="flex justify-end">
                    <Skeleton className="h-4 w-16 rounded-md" />
                  </div>
                </td>
                <td className="py-3 px-1.5 text-end">
                  <div className="flex justify-end">
                    <Skeleton className="h-4 w-18 rounded-md" />
                  </div>
                </td>
                <td className="py-3 px-1 text-center">
                  <div className="flex justify-center">
                    <Skeleton className="size-6 rounded-md" />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile Card Skeleton */}
      <div className="space-y-3 md:hidden">
        {[0, 1, 2, 3].map((idx) => (
          <div key={idx} className="p-4 rounded-2xl border border-border/80 bg-card space-y-3 shadow-2xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Skeleton className="h-4 w-20 rounded" />
                <Skeleton className="h-3.5 w-14 rounded" />
              </div>
              <Skeleton className="size-6 rounded-lg" />
            </div>
            <Skeleton className="h-4 w-48 rounded" />
            <div className="grid grid-cols-4 gap-2 pt-2 border-t border-border/50">
              <Skeleton className="h-10 rounded-xl" />
              <Skeleton className="h-10 rounded-xl" />
              <Skeleton className="h-10 rounded-xl" />
              <Skeleton className="h-10 rounded-xl" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function WalletTableSkeleton() {
  return (
    <div className="overflow-hidden min-h-[580px] max-h-[76vh] rounded-2xl border border-border shadow-2xs bg-card animate-in fade-in-50 duration-200">
      {/* Desktop Table Skeleton */}
      <div className="hidden md:block">
        <table className="w-full text-start text-xs border-separate border-spacing-0">
          <thead className="sticky top-0 z-30 select-none bg-card shadow-xs">
            <tr className="border-b border-border/80">
              <th scope="col" className="sticky top-0 z-30 w-[108px] py-2.5 px-2.5 text-start whitespace-nowrap font-bold text-muted-foreground border-b border-border/80 bg-card shadow-xs first:rounded-tl-2xl">
                <T source={"Date"} />
              </th>
              <th scope="col" className="sticky top-0 z-30 w-[135px] py-2.5 px-2.5 text-start font-bold text-muted-foreground border-b border-border/80 bg-card shadow-xs">
                <T source={"Booking Ref"} />
              </th>
              <th scope="col" className="sticky top-0 z-30 min-w-[140px] py-2.5 px-2.5 text-start font-bold text-muted-foreground border-b border-border/80 bg-card shadow-xs">
                <T source={"Excursion / Description"} />
              </th>
              <th scope="col" className="sticky top-0 z-30 min-w-[110px] max-w-[165px] py-2.5 px-2.5 text-start font-bold text-muted-foreground border-b border-border/80 bg-card shadow-xs">
                <T source={"Hotel & Room"} />
              </th>
              <th scope="col" className="sticky top-0 z-30 w-[115px] py-2.5 px-2.5 text-end whitespace-nowrap font-bold text-muted-foreground border-b border-border/80 bg-card shadow-xs">
                <T source={"Transferred Amount"} />
              </th>
              <th scope="col" className="sticky top-0 z-30 w-[52px] py-2.5 px-1.5 text-center font-bold text-muted-foreground border-b border-border/80 bg-card shadow-xs last:rounded-tr-2xl">
                <T source={"Actions"} />
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/50">
            {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
              <tr key={idx} className="hover:bg-muted/10 transition">
                <td className="py-3 px-3">
                  <Skeleton className="h-4 w-20 rounded-md" />
                </td>
                <td className="py-3 px-3">
                  <Skeleton className="h-4 w-28 rounded-md" />
                </td>
                <td className="py-3 px-3">
                  <div className="space-y-1.5">
                    <Skeleton className="h-4 w-40 sm:w-56 rounded-md" />
                    <Skeleton className="h-3 w-28 rounded opacity-60" />
                  </div>
                </td>
                <td className="py-3 px-3">
                  <div className="space-y-1">
                    <Skeleton className="h-4 w-28 sm:w-36 rounded-md" />
                    <Skeleton className="h-3 w-16 rounded opacity-60" />
                  </div>
                </td>
                <td className="py-3 px-3 text-end">
                  <div className="flex justify-end">
                    <Skeleton className="h-5 w-24 rounded-lg" />
                  </div>
                </td>
                <td className="py-3 px-1.5 text-center">
                  <div className="flex justify-center">
                    <Skeleton className="size-7 rounded-lg" />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile Card Skeleton */}
      <div className="space-y-3 p-3 md:hidden">
        {[0, 1, 2, 3].map((idx) => (
          <div key={idx} className="p-4 rounded-2xl border border-border/80 bg-card space-y-3 shadow-2xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Skeleton className="h-4 w-20 rounded" />
                <Skeleton className="h-4 w-24 rounded font-mono" />
              </div>
              <Skeleton className="size-7 rounded-lg" />
            </div>
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-48 rounded" />
              <Skeleton className="h-3 w-32 rounded opacity-60" />
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-border/50">
              <Skeleton className="h-3.5 w-24 rounded" />
              <Skeleton className="h-5 w-20 rounded-md" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function EventsTimelineSkeleton() {
  return (
    <div className="relative ps-6 space-y-4 before:absolute before:start-2.5 before:top-3 before:bottom-3 before:w-0.5 before:bg-border/60 animate-in fade-in-50 duration-200">
      {[0, 1, 2].map((i) => (
        <div key={i} className="relative flex items-start gap-3">
          <Skeleton className="absolute -start-6 top-1 size-3.5 rounded-full" />
          <div className="flex-1 p-3.5 rounded-xl border border-border/70 bg-card/60 space-y-2">
            <div className="flex items-center justify-between">
              <Skeleton className="h-4 w-32 rounded-md" />
              <Skeleton className="h-3 w-20 rounded-md" />
            </div>
            <Skeleton className="h-3.5 w-64 rounded-md" />
          </div>
        </div>
      ))}
    </div>
  );
}

function StatementsTableSkeleton({ mode }: { mode: Mode }) {
  const translateUi = useT();
  return (
    <div className="overflow-auto max-h-[72vh] rounded-b-2xl bg-card [scrollbar-width:thin] animate-in fade-in-50 duration-200" role="status" aria-label={translateUi("Loading statements…")}>
      {/* Desktop Table Skeleton */}
      <div className="hidden md:block">
        <table className="w-full text-xs text-start border-separate border-spacing-0">
          <thead className="sticky top-0 z-20 select-none bg-card">
            <tr className="border-b border-border/70">
              <th scope="col" className="py-3.5 px-4 text-start font-bold uppercase tracking-wider text-[11px] text-muted-foreground border-b border-border/80 bg-card shadow-xs">
                <T source="Dates" />
              </th>
              {mode === "platform" && (
                <th scope="col" className="py-3.5 px-4 text-start font-bold uppercase tracking-wider text-[11px] text-muted-foreground border-b border-border/80 bg-card shadow-xs">
                  <T source="Partner" />
                </th>
              )}
              <th scope="col" className="py-3.5 px-4 text-start font-bold uppercase tracking-wider text-[11px] text-muted-foreground border-b border-border/80 bg-card shadow-xs">
                <T source="Currency" />
              </th>
              <th scope="col" className="py-3.5 px-4 text-end font-bold uppercase tracking-wider text-[11px] text-muted-foreground border-b border-border/80 bg-card shadow-xs">
                <T source="Closing Balance" />
              </th>
              <th scope="col" className="py-3.5 px-4 text-center font-bold uppercase tracking-wider text-[11px] text-muted-foreground border-b border-border/80 bg-card shadow-xs">
                <T source="Status" />
              </th>
              <th scope="col" className="py-3.5 px-4 text-end font-bold uppercase tracking-wider text-[11px] text-muted-foreground border-b border-border/80 bg-card shadow-xs">
                <T source="Actions" />
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {[0, 1, 2, 3, 4, 5].map((idx) => (
              <tr key={idx} className="hover:bg-muted/10 transition">
                <td className="py-3 px-4">
                  <div className="flex items-center gap-2.5">
                    <Skeleton className="size-8 rounded-lg shrink-0" />
                    <div className="space-y-1.5">
                      <Skeleton className="h-4 w-32 rounded-md" />
                      <Skeleton className="h-3 w-20 rounded" />
                    </div>
                  </div>
                </td>
                {mode === "platform" && (
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-2">
                      <Skeleton className="size-6 rounded-md shrink-0" />
                      <Skeleton className="h-4 w-28 rounded-md" />
                    </div>
                  </td>
                )}
                <td className="py-3 px-4">
                  <Skeleton className="h-5 w-12 rounded-md" />
                </td>
                <td className="py-3 px-4 text-end">
                  <div className="flex flex-col items-end gap-1">
                    <Skeleton className="h-4 w-20 rounded-md" />
                    <Skeleton className="h-3 w-14 rounded" />
                  </div>
                </td>
                <td className="py-3 px-4 text-center">
                  <div className="flex justify-center">
                    <Skeleton className="h-5 w-24 rounded-full" />
                  </div>
                </td>
                <td className="py-3 px-4 text-end">
                  <div className="flex justify-end">
                    <Skeleton className="size-7 rounded-lg" />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile Card Skeleton */}
      <div className="space-y-3 p-3 md:hidden">
        {[0, 1, 2, 3].map((idx) => (
          <div key={idx} className="p-4 rounded-2xl border border-border/80 bg-card space-y-3 shadow-2xs">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <Skeleton className="size-8 rounded-xl shrink-0" />
                <div className="space-y-1 min-w-0">
                  <Skeleton className="h-4 w-36 rounded" />
                  <Skeleton className="h-3 w-20 rounded font-mono" />
                </div>
              </div>
              <Skeleton className="h-5 w-20 rounded-full shrink-0" />
            </div>
            <div className="flex items-center justify-between gap-3 pt-1 border-t border-border/50">
              <div className="space-y-1">
                {mode === "platform" && <Skeleton className="h-3.5 w-28 rounded" />}
                <Skeleton className="h-3 w-14 rounded" />
              </div>
              <div className="flex flex-col items-end gap-1">
                <Skeleton className="h-5 w-24 rounded-md font-mono" />
                <Skeleton className="h-3 w-12 rounded" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function PartnerDirectoryTableSkeleton() {
  const translateUi = useT();
  return (
    <div className="animate-in fade-in-50 duration-200" role="status" aria-label={translateUi("Loading travel partners…")}>
      {/* Desktop Table Skeleton */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-xs text-left border-collapse">
          <thead>
            <tr className="border-b border-border/70 bg-muted/30 text-muted-foreground font-semibold">
              <th className="py-3 px-4"><T source="Partner Agency" /></th>
              <th className="py-3 px-4"><T source="Account Status" /></th>
              <th className="py-3 px-4"><T source="Quick Links" /></th>
              <th className="py-3 px-4 text-end"><T source="Action" /></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {[0, 1, 2, 3, 4].map((idx) => (
              <tr key={idx} className="hover:bg-muted/10 transition">
                <td className="py-3 px-4">
                  <div className="flex items-center gap-3">
                    <Skeleton className="size-8 rounded-lg shrink-0" />
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex items-center gap-2">
                        <Skeleton className="h-4 w-36 rounded-md" />
                        <Skeleton className="h-3 w-16 rounded" />
                      </div>
                      <Skeleton className="h-3 w-28 rounded" />
                    </div>
                  </div>
                </td>
                <td className="py-3 px-4">
                  <Skeleton className="h-5 w-16 rounded-full" />
                </td>
                <td className="py-3 px-4">
                  <Skeleton className="h-6 w-20 rounded-lg" />
                </td>
                <td className="py-3 px-4 text-end">
                  <div className="flex justify-end">
                    <Skeleton className="h-7 w-28 rounded-xl" />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile Card Skeleton */}
      <div className="space-y-3 p-3 md:hidden">
        {[0, 1, 2, 3].map((idx) => (
          <div key={idx} className="p-4 rounded-2xl border border-border/80 bg-card space-y-3 shadow-2xs">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <Skeleton className="size-10 rounded-xl shrink-0" />
                <div className="space-y-1.5 min-w-0">
                  <Skeleton className="h-4 w-32 rounded" />
                  <Skeleton className="h-3 w-24 rounded" />
                </div>
              </div>
              <Skeleton className="h-5 w-16 rounded-full shrink-0" />
            </div>
            <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-border/60">
              <div className="flex items-center gap-2">
                <Skeleton className="h-6 w-16 rounded-lg" />
                <Skeleton className="h-6 w-16 rounded-lg" />
              </div>
              <Skeleton className="h-6 w-24 rounded-lg" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function PartnerDirectoryGridSkeleton() {
  const translateUi = useT();
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 animate-in fade-in-50 duration-200" role="status" aria-label={translateUi("Loading travel partners…")}>
      {[0, 1, 2, 3, 4, 5].map((idx) => (
        <div key={idx} className="p-4 rounded-2xl border border-border/80 bg-card space-y-3.5 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Skeleton className="size-9 rounded-xl shrink-0" />
              <div className="space-y-1">
                <Skeleton className="h-4 w-28 rounded-md" />
                <Skeleton className="h-3 w-20 rounded" />
              </div>
            </div>
            <Skeleton className="h-5 w-14 rounded-full" />
          </div>
          <div className="pt-2 border-t border-border/50 flex items-center justify-between">
            <Skeleton className="h-3.5 w-24 rounded" />
            <Skeleton className="h-6 w-18 rounded-lg" />
          </div>
        </div>
      ))}
    </div>
  );
}

function PartnerDropdownSkeleton() {
  const translateUi = useT();
  return (
    <div className="p-2 space-y-1.5 animate-in fade-in-50 duration-200" role="status" aria-label={translateUi("Loading partners…")}>
      {[0, 1, 2, 3].map((idx) => (
        <div key={idx} className="flex items-center justify-between p-2 rounded-xl border border-border/40 bg-muted/20">
          <div className="flex items-center gap-2.5 min-w-0">
            <Skeleton className="size-7 rounded-lg shrink-0" />
            <div className="space-y-1 min-w-0">
              <Skeleton className="h-3.5 w-28 rounded" />
              <Skeleton className="h-2.5 w-20 rounded" />
            </div>
          </div>
          <Skeleton className="h-4 w-12 rounded" />
        </div>
      ))}
    </div>
  );
}

function StatementDetailSkeleton({ onBack }: { onBack?: () => void }) {
  const translateUi = useT();
  return (
    <div className="space-y-4 animate-in fade-in-50 duration-200" role="status" aria-label={translateUi("Loading statement details…")}>
      <Card className="shadow-2xs border-border/80">
        <CardHeader className="p-4 sm:p-6 pb-5 border-b border-border/60 space-y-4">
          {/* Partner Corporate Identity Bar Skeleton */}
          <div className="p-3.5 sm:p-4 rounded-2xl border border-border/80 bg-muted/20">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onBack}
                  disabled={!onBack}
                  className="h-8.5 px-3 text-xs font-semibold gap-1.5 rounded-xl border-border/80"
                >
                  <ArrowLeft className="size-3.5" />
                  <span><T source="Back" /></span>
                </Button>
                <div className="h-5 w-px bg-border/70 shrink-0 hidden sm:block" />
                <Skeleton className="size-9 sm:size-10 rounded-xl shrink-0" />
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Skeleton className="h-4.5 w-36 rounded-md" />
                    <Skeleton className="h-4.5 w-24 rounded-full" />
                  </div>
                  <Skeleton className="h-3 w-28 rounded opacity-70" />
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Skeleton className="h-8 w-20 rounded-xl" />
                <Skeleton className="h-8 w-20 rounded-xl" />
              </div>
            </div>
          </div>

          {/* Statement Metadata & Action Buttons Skeleton */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2.5">
                <Skeleton className="h-6 w-14 rounded-lg" />
                <Skeleton className="h-6 w-64 rounded-lg" />
              </div>
              <Skeleton className="h-3.5 w-52 rounded-md opacity-70" />
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Skeleton className="h-8 w-28 rounded-xl" />
              <Skeleton className="h-8 w-24 rounded-xl" />
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-4 sm:p-6 space-y-4">
          {/* 4 Executive KPI Cards Skeleton */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="p-3.5 sm:p-4 rounded-2xl border border-border/80 bg-card/60 shadow-2xs space-y-2">
                <Skeleton className="h-3 w-24 rounded" />
                <Skeleton className="h-7 w-32 rounded-lg" />
                <Skeleton className="h-3 w-40 rounded opacity-70" />
              </div>
            ))}
          </div>

          {/* Financial Bridge Equation Strip Skeleton */}
          <div className="p-3 sm:px-4 rounded-xl border border-border/70 bg-card/70 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Skeleton className="h-5 w-32 rounded-full" />
              <Skeleton className="h-4 w-60 rounded-md" />
            </div>
            <Skeleton className="h-4 w-44 rounded-md" />
          </div>

          {/* Sub-Tabs Bar Skeleton */}
          <div className="flex items-center gap-1.5 p-1 rounded-2xl border border-border bg-card shadow-2xs">
            <Skeleton className="h-7.5 w-36 rounded-xl" />
            <Skeleton className="h-7.5 w-36 rounded-xl" />
            <Skeleton className="h-7.5 w-32 rounded-xl" />
            <Skeleton className="h-7.5 w-24 rounded-xl" />
          </div>

          {/* Embedded Excursions Table Skeleton */}
          <ExcursionsTableSkeleton />
        </CardContent>
      </Card>
    </div>
  );
}

export function StatementWorkspace({ mode }: Readonly<{ mode: Mode }>) {
  const translateUi = useT();
  const base =
    mode === "platform" ? "/api/platform/statements" : "/api/partner/statements";

  const [partners, setPartners] = useState<readonly Partner[]>([]);
  const [partnerId, setPartnerId] = useState("");
  const [partnerSearchQuery, setPartnerSearchQuery] = useState("");
  const [partnerSelectorOpen, setPartnerSelectorOpen] = useState(false);
  const [partnerStatusFilter, setPartnerStatusFilter] = useState<
    "ALL" | "ACTIVE" | "PENDING_REVIEW" | "SUSPENDED"
  >("ALL");

  const [rows, setRows] = useState<readonly Statement[]>([]);
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({});
  type StatementPage = {
    items: readonly Statement[];
    nextCursor: string | null;
    byStatus: Record<string, number>;
  };
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState<Detail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [statementSearch, setStatementSearch] = useState("");
  const searchTerm = statementSearch.trim();
  const [searchReset, setSearchReset] = useState(0);
  function resetSearch() {
    setStatementSearch("");
    setSearchReset((value) => value + 1);
  }
  const listSequence = useRef(0);
  const detailSequence = useRef(0),
    detailReadId = useRef<string | null>(null);
  const initialUrlHandled = useRef(false);

  const pagination = useCursorPagination(
    JSON.stringify([base, partnerId, statusFilter, searchTerm])
  );
  function listUrl(cursor = pagination.cursor) {
    const params = new URLSearchParams({
      paged: "1",
      limit: String(pagination.size),
    });
    if (mode === "platform") params.set("partnerCompanyId", partnerId);
    if (cursor) params.set("cursor", cursor);
    if (statusFilter !== "ALL") params.set("status", statusFilter);
    if (searchTerm) params.set("search", searchTerm);
    return `${base}?${params}`;
  }
  const activeListUrl = useRef(listUrl());
  activeListUrl.current = listUrl();

  const partnerLookup = usePagedLookup<Partner>(
    `/api/platform/partners/lookup?status=${partnerStatusFilter}`,
    partnerSearchQuery,
    partnerId,
    mode === "platform", 50, false
  );

  // Prepare Statement Modal State
  const [prepareModalOpen, setPrepareModalOpen] = useState(false);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [activePreset, setActivePreset] = useState<
    "PREVIOUS_MONTH" | "CURRENT_MONTH_MTD" | null
  >("PREVIOUS_MONTH");

  // Action Dialog Modal State
  const [actionTarget, setActionTarget] = useState<
    "ISSUE" | "VOID" | "ACCEPT" | "DISPUTE" | "RESOLVE" | "RECONCILE" | null
  >(null);
  const [note, setNote] = useState("");

  // Booking Details Modal State
  const [viewingBookingId, setViewingBookingId] = useState<string | null>(null);

  // Booking Note Modal State
  const [viewingNote, setViewingNote] = useState<{ tourHeadline: string; memoContent: string; reference?: string | null | undefined } | null>(null);


  // Partner Directory View Mode: "table" (list) vs "grid" (cards)
  const [directoryView, setDirectoryView] = useState<"table" | "grid">("table");

  // Detail Sub-Tab State: "excursions" | "wallet" | "events" | "messages"
  const [detailTab, setDetailTab] = useState<
    "excursions" | "wallet" | "events" | "messages"
  >("excursions");

  // Excursion breakdown filter & search
  const [lineSearch, setLineSearch] = useState("");
  const [walletSearch, setWalletSearch] = useState("");
  const [lineTypeFilter, setLineTypeFilter] = useState<
    "ALL" | "EXCURSIONS" | "COLLECTIONS" | "OTHER"
  >("ALL");
  const [walletTypeFilter, setWalletTypeFilter] = useState<
    "ALL" | "CREDITS" | "DEBTS"
  >("ALL");

  const lineView = detailTab === "wallet" ? "WALLET" : lineTypeFilter === "COLLECTIONS" ? "COLLECTIONS" : lineTypeFilter === "OTHER" ? "OTHER" : "EXCURSIONS";
  const lineQuery = detailTab === "wallet" ? walletSearch : lineSearch;
  const linePagination = useCursorPagination(JSON.stringify([selected?.id, lineView, lineQuery]), 25);
  const [linePageBusy, setLinePageBusy] = useState(false);
  const isLinesLoading = linePageBusy || (Boolean(selected?.linePage) && selected?.linePage?.view !== lineView);

  // Status & Notification State
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const searchParams = useSearchParams();
  const queryStatementId = searchParams.get("statementId");
  const queryPartnerId =
    searchParams.get("partnerId") || searchParams.get("partnerCompanyId");

  useEffect(() => {
    if (mode !== "platform") return;
    const partner =
      queryPartnerId ||
      new URLSearchParams(window.location.search).get("partnerCompanyId") ||
      new URLSearchParams(window.location.search).get("partnerId");
    if (partner) setPartnerId(partner);
  }, [mode, queryPartnerId]);

  useEffect(() => {
    if (searchParams.get("messageId")) {
      setDetailTab("messages");
    }
  }, [searchParams]);

  // If statementId is present in URL params, automatically fetch it and select it
  useEffect(() => {
    const targetStatementId =
      queryStatementId ||
      new URLSearchParams(window.location.search).get("statementId");
    if (!targetStatementId) return;
    let active = true;
    const sequence = ++detailSequence.current;
    detailReadId.current = targetStatementId;
    setDetailLoading(true);
    void fetch(`${base}/${encodeURIComponent(targetStatementId)}?pagedLines=1`, {
      cache: "no-store",
    })
      .then(detailData)
      .then((detail) => {
        if (!active || sequence !== detailSequence.current) return;
        if (mode === "platform" && detail.partnerCompanyId) {
          setPartnerId(detail.partnerCompanyId);
        }
        setSelected(detail);
        setRows((prev) =>
          prev.some((r) => r.id === detail.id) ? prev : [detail, ...prev]
        );
      })
      .catch((cause: unknown) => {
        if (active && sequence === detailSequence.current) {
          setSelected(null);
          setError(requestErrorMessage(cause, "Unable to load statement details."));
        }
      })
      .finally(() => {
        if (active && sequence === detailSequence.current) setDetailLoading(false);
      });
    return () => {
      active = false;
    };
  }, [base, mode, queryStatementId]);

  // Load Partners (Platform Mode)
  useEffect(() => {
    setPartners(partnerLookup.items);
  }, [partnerLookup.items]);

  const [listLoading, setListLoading] = useState(false);
  const [listFailure, setListFailure] = useState<{ url: string; message: string } | null>(null);
  const [loadedListUrl, setLoadedListUrl] = useState("");
  const [listRevision, setListRevision] = useState(0);
  const listError = listFailure?.url === activeListUrl.current ? listFailure.message : null;
  // Load Statements List
  useEffect(() => {
    if (mode === "platform" && !partnerId) {
      setRows([]);
      setStatusCounts({});
      return;
    }
    let active = true;
    const controller = new AbortController();
    const url = listUrl();
    const sequence = ++listSequence.current;
    setListLoading(true);
    setListFailure(null);
    if (
      selected &&
      mode === "platform" &&
      selected.partnerCompanyId !== partnerId
    ) {
      detailSequence.current++;
      detailReadId.current = null;
      setSelected(null);
      setDetailLoading(false);
    }
    fetch(url, { cache: "no-store", signal: controller.signal })
      .then(data<StatementPage>)
      .then(async (value) => {
        if (!active || sequence !== listSequence.current) return;
        setRows(value.items);
        setLoadedListUrl(url);
        setNextCursor(value.nextCursor);
        setStatusCounts(value.byStatus);
        initialUrlHandled.current = true;
      })
      .catch((cause: unknown) => {
        if (active && sequence === listSequence.current) {
          setListFailure({ url, message: requestErrorMessage(cause, "Unable to load statements.") });
        }
      })
      .finally(() => {
        if (active && sequence === listSequence.current) setListLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [
    base,
    mode,
    partnerId,
    statusFilter,
    searchTerm,
    pagination.cursor,
    pagination.size,
    listRevision,
  ]);

  // Reload Statement Data
  const reload = useCallback(
    async (statementId?: string, committed = false) => {
      const url = listUrl();
      if (url !== activeListUrl.current) return;
      const sequence = ++listSequence.current;
      const detailRequest = ++detailSequence.current;
      setError(null);
      setListLoading(true);
      try {
        const [list, detail] = await Promise.all([
          fetch(url, { cache: "no-store" }).then(data<StatementPage>),
          statementId
            ? fetch(`${base}/${encodeURIComponent(statementId)}?pagedLines=1`, {
                cache: "no-store",
              }).then(detailData)
            : Promise.resolve(null),
        ]);
        if (sequence !== listSequence.current || url !== activeListUrl.current)
          return;
        setRows(list.items);
        setLoadedListUrl(url);
        setListFailure(null);
        setNextCursor(list.nextCursor);
        setStatusCounts(list.byStatus);
        if (statementId && detail && detailRequest === detailSequence.current) {
          detailReadId.current = statementId;
          setSelected(detail);
        } else if (!statementId) {
          setSelected(null);
        }
        return true;
      } catch (cause) {
        if (
          sequence === listSequence.current &&
          url === activeListUrl.current
        ) {
          if (statementId) detailReadId.current = statementId;
          setSelected(null);
          setError(
            committed
              ? "Statement change saved. Refresh failed; reload statement details before making another change."
              : requestErrorMessage(cause, "Unable to refresh statements.")
          );
        }
        return false;
      } finally {
        if (
          sequence === listSequence.current &&
          url === activeListUrl.current
        )
          setListLoading(false);
      }
    },
    [
      base,
      mode,
      partnerId,
      statusFilter,
      searchTerm,
      pagination.cursor,
      pagination.size,
    ]
  );

  // Silent Smart-Sync: periodic background reconciliation without UI flashing or input disruption
  const isSyncingRef = useRef(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const activeStatementId = selected?.id;
  const lineReadKey = useRef("");
  lineReadKey.current = JSON.stringify([activeStatementId, detailTab, lineView, lineQuery, linePagination.page, linePagination.size]);
  useEffect(() => {
    if (!activeStatementId || ["events", "messages"].includes(detailTab)) return;
    const controller = new AbortController();
    setLinePageBusy(true);
    const query = new URLSearchParams({ pagedLines: "1", view: lineView, search: lineQuery, page: String(linePagination.page), limit: String(linePagination.size) });
    const timer = setTimeout(() => {
      fetch(base + "/" + encodeURIComponent(activeStatementId) + "?" + query, { signal: controller.signal }).then(detailData)
        .then(detail => { if (!controller.signal.aborted) setSelected(previous => previous?.id === activeStatementId ? detail : previous); })
        .catch(cause => { if (!controller.signal.aborted) setError(requestErrorMessage(cause)); })
        .finally(() => { if (!controller.signal.aborted) setLinePageBusy(false); });
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [activeStatementId, base, detailTab, lineView, lineQuery, linePagination.page, linePagination.size]);


  const loadStatementDetail = useCallback(
    (id: string) => {
      const sequence = ++detailSequence.current;
      detailReadId.current = id;
      setSelected(null);
      setDetailLoading(true);
      setError(null);
      fetch(`${base}/${encodeURIComponent(id)}?pagedLines=1`, {
        cache: "no-store",
      })
        .then(detailData)
        .then((value) => {
          if (sequence === detailSequence.current) {
            setSelected(value);
          }
        })
        .catch((cause: unknown) => {
          if (sequence === detailSequence.current) {
            setError(
              requestErrorMessage(cause, "Unable to load statement details.")
            );
          }
        })
        .finally(() => {
          if (sequence === detailSequence.current) {
            setDetailLoading(false);
          }
        });
    },
    [base]
  );

  const handleSelectPartner = useCallback((id: string) => {
    setPartnerId(id);
    detailSequence.current++;
    detailReadId.current = null;
    setSelected(null);
    setDetailLoading(false);
    setError(null);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (id) {
        url.searchParams.set("partnerId", id);
      } else {
        url.searchParams.delete("partnerId");
      }
      url.searchParams.delete("statementId");
      window.history.pushState({ partnerId: id }, "", url.toString());
    }
  }, []);

  const handleClearPartner = useCallback(() => {
    setPartnerId("");
    detailSequence.current++;
    detailReadId.current = null;
    setSelected(null);
    setDetailLoading(false);
    setError(null);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.delete("partnerId");
      url.searchParams.delete("statementId");
      window.history.pushState({ partnerId: "" }, "", url.toString());
    }
  }, []);

  const handleSelectStatement = useCallback(
    (id: string) => {
      loadStatementDetail(id);
      if (typeof window !== "undefined") {
        const url = new URL(window.location.href);
        url.searchParams.set("statementId", id);
        window.history.pushState({ statementId: id }, "", url.toString());
      }
    },
    [loadStatementDetail]
  );

  const handleBackFromStatement = useCallback(() => {
    setSelected(null);
    detailReadId.current = null;
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.delete("statementId");
      window.history.pushState({ statementId: null }, "", url.toString());
    }
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      if (typeof window === "undefined") return;
      const currentParams = new URLSearchParams(window.location.search);
      const pId =
        currentParams.get("partnerId") ||
        currentParams.get("partnerCompanyId") ||
        "";
      const sId = currentParams.get("statementId");

      if (mode === "platform") {
        setPartnerId(pId);
      }

      if (sId) {
        if (detailReadId.current !== sId) {
          loadStatementDetail(sId);
        }
      } else {
        setSelected(null);
        detailReadId.current = null;
      }
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [mode, loadStatementDetail]);

  const silentReconcile = useCallback(async () => {
    if (typeof document === "undefined" || document.visibilityState !== "visible") return;
    if (prepareModalOpen || actionTarget !== null || busy || listLoading) return;
    if (mode === "platform" && !partnerId) return;
    if (isSyncingRef.current) return;

    isSyncingRef.current = true;
    setIsSyncing(true);
    const url = listUrl();
    const targetDetailId = detailReadId.current;
    const targetDetailSequence = detailSequence.current;
    const targetLineKey = lineReadKey.current;
    const detailQuery = new URLSearchParams({ pagedLines: "1", view: lineView, search: lineQuery, page: String(linePagination.page), limit: String(linePagination.size) });
    const sequence = ++listSequence.current;

    try {
      const [list, detail] = await Promise.all([
        fetch(url, { cache: "no-store" }).then(data<StatementPage>),
        targetDetailId
          ? fetch(`${base}/${encodeURIComponent(targetDetailId)}?${detailQuery}`, {
              cache: "no-store",
            })
              .then(detailData)
              .catch(() => null)
          : Promise.resolve(null),
      ]);

      if (sequence !== listSequence.current || activeListUrl.current !== url) return;
      setLoadedListUrl(url);
      setListFailure(null);

      setRows((prev) => {
        const prevStr = JSON.stringify(prev);
        const nextStr = JSON.stringify(list.items);
        return prevStr !== nextStr ? list.items : prev;
      });
      setNextCursor(list.nextCursor);
      setStatusCounts(list.byStatus);
      if (detail) {
        setSelected((prev) => {
          if (prev?.id !== targetDetailId || detailReadId.current !== targetDetailId || detailSequence.current !== targetDetailSequence || lineReadKey.current !== targetLineKey) return prev;
          const prevStr = JSON.stringify(prev);
          const nextStr = JSON.stringify(detail);
          return prevStr !== nextStr ? detail : prev;
        });
      }
    } catch (cause) {
      if (sequence === listSequence.current && activeListUrl.current === url)
        setListFailure({ url, message: requestErrorMessage(cause, "Unable to load statements.") });
    } finally {
      isSyncingRef.current = false;
      setIsSyncing(false);
    }
  }, [base, mode, partnerId, prepareModalOpen, actionTarget, busy, listLoading, statusFilter, searchTerm, pagination.cursor, pagination.size, lineView, lineQuery, linePagination.page, linePagination.size]);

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

  // Selected Partner Info
  const selectedPartner = useMemo(
    () => (partnerLookup.selected?.id === partnerId ? partnerLookup.selected : partners.find((p) => p.id === partnerId)) ?? null,
    [partners, partnerId, partnerLookup.selected]
  );

  // Filtered Partners
  const filteredPartners = partnerLookup.items;

  // Filtered Statements
  const filteredStatements = loadedListUrl === activeListUrl.current ? rows : [];

  // Prepare Statement
  async function handlePrepare(e: FormEvent) {
    e.preventDefault();
    if (mode !== "platform" || !partnerId) return;
    setBusy(true);
    setError(null);

    let committed = false;
    try {
      const response = await fetch(base, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          partnerCompanyId: partnerId,
          currencyCode: currency.trim().toUpperCase(),
          periodStart: start,
          periodEnd: toExclusivePeriodEnd(end),
        }),
      });
      committed = response.ok;
      if (committed) setPrepareModalOpen(false);
      const created = await data<Statement>(response);

      setPrepareModalOpen(false);
      if (!(await reload(created.id, true))) {
        toast.warning(
          translateUi(
            "Statement change saved. Refresh failed; reload statement details before making another change."
          )
        );
        return;
      }
      toast.success(
        translateUi(
          "Statement prepared from immutable ledger movements. Review it before issuing to partner."
        )
      );
    } catch (cause) {
      if (committed) {
        setSelected(null);
        detailReadId.current = null;
        setError(
          "The update response could not be verified. Reload details before making another change."
        );
        return;
      }
      const msg = requestErrorMessage(cause, "Unable to prepare statement.");
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  // Execute Statement Action
  async function handleAction() {
    if (!selected || !actionTarget) return;
    setBusy(true);
    setError(null);

    let committed = false;
    const savedId = selected.id;
    try {
      const response = await fetch(
        `${base}/${encodeURIComponent(selected.id)}/actions/${actionTarget}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ note: note.trim() || null }),
        }
      );
      committed = response.ok;
      if (committed) setActionTarget(null);
      await data<Statement>(response);
      if (detailReadId.current !== savedId) return;

      const executedAction = actionTarget;
      setActionTarget(null);
      setNote("");
      if (!(await reload(selected.id, true))) {
        toast.warning(
          translateUi(
            "Statement change saved. Refresh failed; reload statement details before making another change."
          )
        );
        return;
      }

      toast.success(
        translateUi(
          executedAction === "RECONCILE"
            ? "Balance reconciled with an immutable audit record. Original balances and ledger preserved."
            : executedAction === "ISSUE"
            ? "Statement issued to Partner for formal review."
            : executedAction === "VOID"
            ? "Statement voided with audit reason. The accounting period can now be re-prepared."
            : executedAction === "ACCEPT"
            ? "Statement accepted and permanently closed."
            : executedAction === "DISPUTE"
            ? "Dispute registered for Platform Admin investigation."
            : "Resolution note recorded. Partner can now review again."
        )
      );
    } catch (cause) {
      if (committed) {
        if (detailReadId.current !== savedId) return;
        setSelected(null);
        setError(
          "The update response could not be verified. Reload details before making another change."
        );
        return;
      }
      const msg = requestErrorMessage(cause, "Unable to update statement.");
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  // Download CSV (Enriched with full Excel columns matching admin manual sheet)
  async function downloadCsv() {
    if (!selected) return;
    try {
    const full = await fetch(`${base}/${encodeURIComponent(selected.id)}`).then(detailData);
    const columns = ["Posted Date UTC", "Movement Type", "Signed Movement", "Currency", "Ledger Entry ID", "Booking Reference", "Guest", "Adults (once per booking)", "Children (once per booking)", "Infants (once per booking)", "Recorded FP Collections (once per booking)", "Recorded Partner Collections (once per booking)", "Unconverted Collection Records", "Memo"].map(label=>translateUi(label));
    const seen = new Set<string>();
    const lines = full.lines.map(line => {
      const b = line.booking, first = Boolean(b && !seen.has(b.id));
      if (b) seen.add(b.id);
      return [line.postedAt, line.type, Number(line.signedAmount).toFixed(2), full.currencyCode, line.ledgerEntryId,
        b?.officialReference ?? line.bookingId ?? "", b?.leadGuestName ?? "",
        first ? String(b?.adultCount ?? 0) : "", first ? String(b?.childCount ?? 0) : "", first ? String(b?.infantCount ?? 0) : "",
        first ? b?.actualFpCollectionAmount ?? "0.00" : "", first ? b?.actualPartnerCollectionAmount ?? "0.00" : "",
        first ? String(b?.unconvertedCollectionCount ?? 0) : "", line.memo ?? ""];
    });

    const content = [
      [translateUi("Period Start UTC"), full.periodStart.slice(0, 10)],
      [translateUi("Period End UTC (Inclusive)"), formatPeriodEndIso(full.periodEnd)],
      [translateUi("Opening Balance"), full.openingBalance],
      [translateUi("Original Closing Balance"),
        formatStatementAmount(full.closingBalance),
      ],
      [translateUi("Closing Balance"),
        formatStatementAmount(effectiveStatementBalance(selected)),
      ],
      ...(full.reconciliation
        ? [
            [translateUi("Correction ID"), full.reconciliation.id],
            [translateUi("Correction Reason"), full.reconciliation.reason],
            [translateUi("Corrected By"), full.reconciliation.actor.name],
            [translateUi("Corrected At"), full.reconciliation.createdAt],
            [translateUi("Frozen Lines Total"), full.reconciliation.frozenLinesTotal],
            [translateUi("Frozen Line Count"), String(full.reconciliation.frozenLineCount)],
          ]
        : []),
      [translateUi("Statement Status"), full.status],
      [translateUi("Data Origin"), full.contextMode === "FROZEN_AT_PREPARATION" ? translateUi("Frozen Snapshot at Preparation (Immutable)") : translateUi("Live Historical Context (Reconstructed)")],
      [translateUi("Collections"), "Recorded period collections; unconverted amounts are excluded from currency totals"],
      [],
      columns,
      ...lines,
    ]
      .map((row) => row.map(csvCell).join(","))
      .join("\r\n");

    const objectUrl = URL.createObjectURL(
      new Blob(["\uFEFF", content], { type: "text/csv;charset=utf-8" })
    );
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = `monthly-statement-${full.currencyCode}-${full.periodStart.slice(0, 10)}-${formatPeriodEndIso(full.periodEnd)}.csv`;
    link.click();
    URL.revokeObjectURL(objectUrl);
    } catch (cause) { setError(requestErrorMessage(cause)); }
  }

  // Quick Preset Range Chips
  function applyPreset(
    preset: "PREVIOUS_MONTH" | "CURRENT_MONTH_MTD" | "YTD"
  ) {
    if (preset !== "YTD") {
      setActivePreset(preset);
    } else {
      setActivePreset(null);
    }
    const now = new Date();
    if (preset === "PREVIOUS_MONTH") {
      const firstDayPrev = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)
      );
      const lastDayPrev = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0)
      );
      setStart(firstDayPrev.toISOString().slice(0, 10));
      setEnd(lastDayPrev.toISOString().slice(0, 10));
    } else if (preset === "CURRENT_MONTH_MTD") {
      const firstDayCurr = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
      );
      const yesterday = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1)
      );
      setStart(firstDayCurr.toISOString().slice(0, 10));
      setEnd(yesterday.toISOString().slice(0, 10));
    } else if (preset === "YTD") {
      const firstDayYear = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
      const yesterday = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1)
      );
      setStart(firstDayYear.toISOString().slice(0, 10));
      setEnd(yesterday.toISOString().slice(0, 10));
    }
  }

  // Summary statistics for selected statement
  const statementStats = useMemo(() => {
    if (!selected) return null;
    return selected.summary?.stats ?? statementStatistics(selected);
  }, [selected]);

  // Resolved statement KPIs & signed breakdown according to strict accounting identity
  const statementKpis = useMemo(() => {
    if (!selected) return null;
    return resolveStatementKpis({
      openingBalance: selected.openingBalance,
      closingBalance: selected.closingBalance,
      currencyCode: selected.currencyCode,
      role: mode === "partner" ? "partner" : "admin",
      lines: selected.summary?.kpiLines ?? selected.lines ?? [],
      reconciliation: selected.reconciliation,
      periodStart: selected.periodStart,
      periodEnd: selected.periodEnd,
    });
  }, [selected, mode]);

  const isWallet = useCallback((type: string) => {
    const norm = (type ?? "").toUpperCase();
    return norm.includes("WALLET") || norm === "FINANCE_TO_WALLET" || norm === "FINANCE_WITHDRAWAL";
  }, []);

  // Dedicated wallet transfers for clean separation
  const walletTransferLines = useMemo(() => {
    if (!selected) return [];
    if (selected.linePage && selected.linePage.view === "WALLET") return selected.lines;
    return selected.lines.filter((l) => isWallet(l.type));
  }, [selected, isWallet]);

  const walletBreakdown = useMemo(() => {
    let credits = 0;
    let debts = 0;
    let net = 0;
    const lines = (selected?.lines ?? []).filter((l) => isWallet(l.type));
    for (const l of lines) {
      const amt = Number(l.signedAmount) || 0;
      net += amt;
      const type = (l.type ?? "").toUpperCase();
      if (type === "MONTHLY_WALLET_TRANSFER") {
        if (amt < 0) debts += Math.abs(amt);
        else credits += amt;
      } else if (amt > 0) {
        credits += amt;
      } else {
        debts += Math.abs(amt);
      }
    }
    const summaryStats = selected?.summary?.stats as any;
    if (summaryStats?.walletCreditsTotal != null && summaryStats.walletCreditsTotal > 0) {
      credits = summaryStats.walletCreditsTotal;
    }
    if (summaryStats?.walletDebtsTotal != null && summaryStats.walletDebtsTotal > 0) {
      debts = summaryStats.walletDebtsTotal;
    }
    return { credits, debts, net, count: lines.length };
  }, [selected, isWallet]);

  const totalWalletTransferAmount = useMemo(() => {
    if (selected?.summary?.walletTotal != null && selected.summary.walletTotal > 0) return selected.summary.walletTotal;
    return (selected?.lines ?? []).filter((l) => isWallet(l.type)).reduce((sum, l) => sum + Math.abs(Number(l.signedAmount) || 0), 0);
  }, [selected, isWallet]);

  const walletLineCount = useMemo(() => {
    if (selected?.summary?.walletCount != null && selected.summary.walletCount > 0) return selected.summary.walletCount;
    return (selected?.lines ?? []).filter((l) => isWallet(l.type)).length;
  }, [selected, isWallet]);

  const getWalletLineMeta = useCallback((line: { type: string; signedAmount: string; memo?: string | null }) => {
    const type = (line.type ?? "").toUpperCase();
    const amt = Number(line.signedAmount) || 0;
    if (type === "MONTHLY_WALLET_TRANSFER") {
      if (amt < 0) {
        return {
          title: "Monthly Debt Cleared to Wallet",
          badge: "Debt Transfer",
          badgeClass: "border-amber-500/30 bg-amber-500/15 text-amber-800 dark:text-amber-300",
          amountClass: "text-amber-700 dark:text-amber-400 font-bold",
          formattedAmount: `-${Math.abs(amt).toFixed(2)}`,
          description: "Unpaid monthly statement balance transferred to wallet obligation",
          isCredit: false,
        };
      }
      return {
        title: "Monthly Surplus Transferred to Wallet",
        badge: "Surplus Credit",
        badgeClass: "border-emerald-500/30 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300",
        amountClass: "text-emerald-700 dark:text-emerald-400 font-bold",
        formattedAmount: `+${Math.abs(amt).toFixed(2)}`,
        description: "Statement credit surplus transferred to business wallet",
        isCredit: true,
      };
    }
    if (type === "FINANCE_WITHDRAWAL" || type.includes("PAYOUT")) {
      return {
        title: "Finance Bank Withdrawal",
        badge: "Bank Payout",
        badgeClass: "border-sky-500/30 bg-sky-500/15 text-sky-800 dark:text-sky-300",
        amountClass: "text-sky-700 dark:text-sky-400 font-bold",
        formattedAmount: `${amt < 0 ? "-" : "+"}${Math.abs(amt).toFixed(2)}`,
        description: "Bank withdrawal paid from finance balance",
        isCredit: false,
      };
    }
    if (type === "FINANCE_TO_WALLET") {
      return {
        title: "Finance Credit Transferred to Wallet",
        badge: "Credit Transfer",
        badgeClass: "border-emerald-500/30 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300",
        amountClass: "text-emerald-700 dark:text-emerald-400 font-bold",
        formattedAmount: `+${Math.abs(amt).toFixed(2)}`,
        description: "Commercial credit surplus moved to wallet balance",
        isCredit: true,
      };
    }
    if (amt > 0) {
      return {
        title: "Tour Profit Settlement",
        badge: "Earnings Credit",
        badgeClass: "border-emerald-500/30 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300",
        amountClass: "text-emerald-700 dark:text-emerald-400 font-bold",
        formattedAmount: `+${amt.toFixed(2)}`,
        description: "Tour booking profit credited to wallet",
        isCredit: true,
      };
    }
    return {
      title: "Wallet Settlement Movement",
      badge: "Adjustment",
      badgeClass: "border-border bg-muted text-muted-foreground",
      amountClass: amt < 0 ? "text-amber-700 dark:text-amber-400 font-bold" : "text-emerald-700 dark:text-emerald-400 font-bold",
      formattedAmount: `${amt < 0 ? "-" : "+"}${Math.abs(amt).toFixed(2)}`,
      description: "Wallet settlement adjustment",
      isCredit: amt >= 0,
    };
  }, []);

  const walletFilterCounts = useMemo(() => {
    let credits = 0;
    let debts = 0;
    for (const l of walletTransferLines) {
      const amt = Number(l.signedAmount) || 0;
      if (amt > 0) credits++;
      else if (amt < 0) debts++;
    }
    return {
      all: walletTransferLines.length,
      credits,
      debts,
    };
  }, [walletTransferLines]);

  const filteredWalletLines = useMemo(() => {
    if (!walletTransferLines.length) return [];
    let list = walletTransferLines;
    if (walletTypeFilter === "CREDITS") {
      list = list.filter((l) => (Number(l.signedAmount) || 0) > 0);
    } else if (walletTypeFilter === "DEBTS") {
      list = list.filter((l) => (Number(l.signedAmount) || 0) < 0);
    }
    if (!walletSearch.trim()) return list;
    const q = walletSearch.trim().toLowerCase();
    return list.filter((l) => {
      const b = l.booking;
      return (
        b?.officialReference?.toLowerCase().includes(q) ||
        b?.product?.name?.toLowerCase().includes(q) ||
        b?.pickupHotelName?.toLowerCase().includes(q) ||
        b?.roomNumber?.toLowerCase().includes(q) ||
        l.memo?.toLowerCase().includes(q) ||
        l.type.toLowerCase().includes(q)
      );
    });
  }, [walletTransferLines, walletTypeFilter, walletSearch]);

  const filteredWalletTotal = useMemo(() => {
    return filteredWalletLines.reduce((sum, l) => sum + (Number(l.signedAmount) || 0), 0);
  }, [filteredWalletLines]);

  // Filtered lines inside the selected statement detail
  const filteredLines = useMemo(() => {
    if (!selected) return [];
    if (selected.linePage) {
      if (!["EXCURSIONS", "COLLECTIONS", "OTHER"].includes(selected.linePage.view)) return [];
      return selected.lines.filter((l) => !isWallet(l.type));
    }

    const bookings = new Map<string, StatementLine & { cancellationChargeAmount?: string; isCancelled?: boolean; hasCancellationCharge?: boolean }>();
    for (const line of selected.lines) if (line.bookingId) {
      if (isWallet(line.type)) continue;
      const previous = bookings.get(line.bookingId);
      const isCancellation = line.type === "CANCELLATION_CHARGE" || line.type === "NO_SHOW_CHARGE";
      bookings.set(line.bookingId, { ...line,
        signedAmount: (Number(previous?.signedAmount ?? 0) + Number(line.signedAmount)).toFixed(2),
        bookingChargeAmount: (Number(previous?.bookingChargeAmount ?? 0) + (line.type === "BOOKING_B2B_CHARGE" ? Number(line.signedAmount) : 0)).toFixed(2),
        cancellationChargeAmount: (Number((previous as any)?.cancellationChargeAmount ?? 0) + (isCancellation ? Number(line.signedAmount) : 0)).toFixed(2),
        hasCancellationCharge: Boolean((previous as any)?.hasCancellationCharge || isCancellation),
        isCancelled: Boolean((previous as any)?.isCancelled || isCancellation || (line.booking as any)?.status === "CANCELLED" || (line.booking as any)?.exceptionStatus === "CANCELLED"),
      });
    }
    let list = lineTypeFilter === "OTHER" ? selected.lines.filter(l => !l.bookingId && !isWallet(l.type)) : [...bookings.values()];

    if (lineTypeFilter === "EXCURSIONS") {
      list = list.filter((l) => Boolean(l.bookingId || l.booking) && !isWallet(l.type));
    } else if (lineTypeFilter === "COLLECTIONS") {
      list = list.filter(
        (l) => !isWallet(l.type) && Number(l.booking?.actualCollectionAmount ?? 0) !== 0
      );
    } else if (lineTypeFilter === "OTHER") {
      list = list.filter((l) => !l.bookingId && !l.booking && !isWallet(l.type));
    }

    if (lineSearch.trim()) {
      const q = lineSearch.trim().toLowerCase();
      list = list.filter((l) => {
        const b = l.booking;
        return (
          b?.pickupHotelName?.toLowerCase().includes(q) ||
          b?.roomNumber?.toLowerCase().includes(q) ||
          b?.product?.name?.toLowerCase().includes(q) ||
          b?.officialReference?.toLowerCase().includes(q) ||
          b?.leadGuestName?.toLowerCase().includes(q) ||
          l.memo?.toLowerCase().includes(q) ||
          l.bookingId?.toLowerCase().includes(q) ||
          l.type.toLowerCase().includes(q)
        );
      });
    }

    return list;
  }, [selected, lineTypeFilter, lineSearch, isWallet]);

  const activeBookingLine = useMemo(() => {
    if (!viewingBookingId || !selected) return null;
    return selected.lines.find(
      (l) => (l.booking?.id || l.bookingId) === viewingBookingId
    );
  }, [viewingBookingId, selected]);
  const activeBooking = activeBookingLine?.booking;

  return (
    <div className="statement-workspace min-w-0 max-w-full space-y-6 pb-12">
      {/* Global Alerts & Notices */}
      {error && (
        <FormAlert
          variant="error"
          message={error}
          action={{
            label: <T source="Retry statement data" />,
            onClick: () =>
              void reload(
                detailReadId.current ??
                  selected?.id ??
                  queryStatementId ??
                  undefined,
              ),
          }}
          onDismiss={() => setError(null)}
        />
      )}

      {/* 3. Partner Directory Section (Platform Mode when no partner is selected) */}
      {mode === "platform" && !partnerId && (
        <div className="space-y-6">
          <PageHeader
            eyebrow={translateUi("Commercial Settlements")}
            title={translateUi("Partner Statements")}
            description={translateUi("Audit monthly billing closures, excursion charges, collections, and settlement records.")}
          />
          <section className="rounded-3xl border border-border/80 bg-card p-4 sm:p-6 lg:p-8 space-y-5 sm:space-y-6 shadow-2xs">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border/60 pb-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary shrink-0">
                  <Building2 className="size-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-foreground">
                    <T source="Travel Partners" />
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    <T source="Select a travel partner to view their monthly statements and balances." />
                  </p>
                </div>
              </div>

              {/* Filter Chips & View Mode Switcher on Same Row */}
              <div className="flex items-center gap-2 shrink-0 self-start md:self-auto flex-wrap sm:flex-nowrap">
                <div className="flex items-center gap-1 overflow-x-auto bg-muted/60 p-1 rounded-xl border border-border/70 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden shrink-0">
                  {(
                    ["ALL", "ACTIVE", "PENDING_REVIEW", "SUSPENDED"] as const
                  ).map((filter) => (
                    <button
                      key={filter}
                      type="button"
                      onClick={() => setPartnerStatusFilter(filter)}
                      className={cn(
                        "shrink-0 whitespace-nowrap rounded-lg px-2.5 sm:px-3 py-1 text-xs font-bold transition-all cursor-pointer",
                        partnerStatusFilter === filter
                          ? "fp-selected-control font-bold shadow-xs"
                          : "text-muted-foreground hover:text-foreground hover:bg-muted"
                      )}
                    >
                      {filter === "ALL" && <T source="All Partners" />}
                      {filter === "ACTIVE" && <T source="Active" />}
                      {filter === "PENDING_REVIEW" && (
                        <>
                          <span className="hidden sm:inline"><T source="Pending Review" /></span>
                          <span className="sm:hidden"><T source="Review" /></span>
                        </>
                      )}
                      {filter === "SUSPENDED" && <T source="Suspended" />}
                    </button>
                  ))}
                </div>

                {/* View Switcher: Table vs Grid (Desktop Only) */}
                <div className="hidden md:flex items-center p-1 bg-muted/60 rounded-xl border border-border/60 shrink-0">
                  <AppTooltip content={translateUi("Table view")}>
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
                  </AppTooltip>
                  <AppTooltip content={translateUi("Grid view")}>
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
                  </AppTooltip>
                </div>
              </div>
            </div>

            {/* Search Box */}
            <div className="relative">
              <Search className="absolute start-3.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
              <SearchInput
                value={partnerSearchQuery}
                onValueChange={setPartnerSearchQuery}
                placeholder={translateUi(
                  "Search travel agencies by brand name, legal entity, or ID…"
                )}
                className="ps-10 pe-10 h-11 text-xs bg-background/80 rounded-xl"
              />
              {partnerSearchQuery && (
                <button
                  type="button"
                  onClick={() => setPartnerSearchQuery("")}
                  className="absolute end-3.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>

            {/* Partner Directory Content: Table vs Grid */}
            {directoryView === "table" ? (
              <div className="rounded-2xl border border-border/80 bg-card overflow-hidden shadow-2xs">
                {partnerLookup.loading && filteredPartners.length === 0 ? (
                  <PartnerDirectoryTableSkeleton />
                ) : filteredPartners.length === 0 ? (
                  <div className="py-12 text-center text-xs text-muted-foreground">
                    <T source="No travel agency partners found matching your search." />
                  </div>
                ) : (
                  <>
                    {/* Desktop Table View */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead>
                          <tr className="border-b border-border/70 bg-muted/30 text-muted-foreground font-semibold">
                            <th className="py-3 px-4"><T source={"Partner Agency"} /></th>
                            <th className="py-3 px-4"><T source={"Account Status"} /></th>
                            <th className="py-3 px-4"><T source={"Quick Links"} /></th>
                            <th className="py-3 px-4 text-end"><T source={"Action"} /></th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {filteredPartners.map((p) => {
                            const theme = getPartnerAvatarTheme(p.id, p.displayName || p.legalName);
                            const initial = p.displayName ? p.displayName[0]?.toUpperCase() : p.legalName[0]?.toUpperCase();
                            return (
                              <tr
                                key={p.id}
                                tabIndex={0}
                                role="button"
                                onClick={() => handleSelectPartner(p.id)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    handleSelectPartner(p.id);
                                  }
                                }}
                                className="group hover:bg-[#d4af37]/[0.05] transition-colors cursor-pointer"
                              >
                                <td className="py-3 px-4">
                                  <div className="flex items-center gap-3">
                                    <div className={cn("grid size-8 place-items-center rounded-lg font-bold text-xs shrink-0 border transition-all duration-200", theme.bg, theme.hover)}>
                                      {initial}
                                    </div>
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-2">
                                        <p className="font-bold text-xs text-foreground group-hover:text-amber-700 dark:group-hover:text-amber-400 transition-colors truncate">
                                          {p.displayName || p.legalName}
                                        </p>
                                        <span className="font-mono text-[10px] text-muted-foreground/70">
                                          ({p.id.slice(0, 8)}…)
                                        </span>
                                      </div>
                                      <p className="text-[11px] text-muted-foreground truncate">{p.legalName}</p>
                                    </div>
                                  </div>
                                </td>
                                <td className="py-3 px-4 whitespace-nowrap">
                                  <span className={cn(
                                    "text-[10px] font-semibold px-2 py-0.5 rounded-full border",
                                    p.status === "ACTIVE"
                                      ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20"
                                      : "bg-muted text-muted-foreground border-border"
                                  )}>
                                    <LocalizedCode value={p.status} />
                                  </span>
                                </td>
                                <td className="py-3 px-4 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                                  <div className="flex items-center gap-2">
                                    <Link
                                      href={`/finance?partnerId=${encodeURIComponent(p.id)}`}
                                      className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-lg border border-border/80 hover:bg-muted text-muted-foreground hover:text-foreground transition"
                                    >
                                      <CreditCard className="size-3 text-primary" />
                                      <span><T source="Ledger" /></span>
                                      <ArrowUpRight className="size-2.5 opacity-60" />
                                    </Link>
                                    <Link
                                      href={`/wallets?view=partner&partnerId=${encodeURIComponent(p.id)}`}
                                      className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-lg border border-border/80 hover:bg-muted text-muted-foreground hover:text-foreground transition"
                                    >
                                      <Wallet className="size-3 text-emerald-600 dark:text-emerald-400" />
                                      <span><T source="Wallet" /></span>
                                      <ArrowUpRight className="size-2.5 opacity-60" />
                                    </Link>
                                  </div>
                                </td>
                                <td className="py-3 px-4 text-end whitespace-nowrap">
                                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-400 group-hover:translate-x-0.5 transition-transform">
                                    <T source="Statements" />
                                    <ArrowRight className="size-3.5" />
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile Card Flow View (< md) */}
                    <div className="space-y-3 p-3 md:hidden">
                      {filteredPartners.map((p) => {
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
                            className="rounded-2xl border border-border/80 bg-card p-4 space-y-3 shadow-2xs hover:border-[#d4af37]/60 hover:bg-[#d4af37]/[0.03] transition-all cursor-pointer group"
                          >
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

                            <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-border/60 text-xs">
                              <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                                <Link
                                  href={`/finance?partnerId=${encodeURIComponent(p.id)}`}
                                  className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-lg border border-border/80 hover:bg-muted text-muted-foreground hover:text-foreground transition"
                                >
                                  <CreditCard className="size-3 text-primary" />
                                  <span><T source="Ledger" /></span>
                                </Link>
                                <Link
                                  href={`/wallets?view=partner&partnerId=${encodeURIComponent(p.id)}`}
                                  className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-lg border border-border/80 hover:bg-muted text-muted-foreground hover:text-foreground transition"
                                >
                                  <Wallet className="size-3 text-emerald-600 dark:text-emerald-400" />
                                  <span><T source="Wallet" /></span>
                                </Link>
                              </div>

                              <span className="inline-flex items-center gap-1 text-xs font-bold text-[#8a6d1f] dark:text-[#d4af37] group-hover:translate-x-0.5 transition-transform">
                                <T source="Statements" />
                                <ArrowRight className="size-3.5" />
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            ) : partnerLookup.loading && filteredPartners.length === 0 ? (
              <PartnerDirectoryGridSkeleton />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {filteredPartners.length === 0 ? (
                  <div className="col-span-full py-12 text-center text-xs text-muted-foreground">
                    <T source="No travel agency partners found matching your search." />
                  </div>
                ) : (
                  filteredPartners.map((p) => {
                    const theme = getPartnerAvatarTheme(p.id, p.displayName || p.legalName);
                    const initial = p.displayName ? p.displayName[0]?.toUpperCase() : p.legalName[0]?.toUpperCase();
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleSelectPartner(p.id)}
                        className="flex flex-col justify-between p-4 rounded-2xl border border-border/80 bg-background hover:border-[#d4af37]/60 hover:bg-[#d4af37]/[0.04] text-start transition group shadow-2xs cursor-pointer"
                      >
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className={cn("grid size-8 place-items-center rounded-xl font-bold text-xs shrink-0 border transition-all duration-200", theme.bg, theme.hover)}>
                                {initial}
                              </div>
                              <p className="font-bold text-xs text-foreground group-hover:text-amber-700 dark:group-hover:text-amber-400 transition truncate">
                                {p.displayName || p.legalName}
                              </p>
                            </div>
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                              <LocalizedCode value={p.status} />
                            </span>
                          </div>
                          <p className="text-[11px] text-muted-foreground truncate ps-10">
                            {p.legalName}
                          </p>
                        </div>

                        <div className="mt-3 pt-3 border-t border-border/50 flex items-center justify-between text-[11px] text-muted-foreground w-full">
                          <span className="font-mono text-[10px]">
                            {p.id.slice(0, 10)}…
                          </span>
                          <span className="font-semibold text-amber-700 dark:text-amber-400 inline-flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
                            <T source="View Statements" />
                            <ArrowRight className="size-3" />
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            )}
            <LookupPages lookup={partnerLookup} />
          </section>
        </div>
      )}

      {/* Main Workspace (Visible when Partner mode OR partner is selected in Platform mode) */}
      {(mode === "partner" || Boolean(partnerId)) && (
        <>
          {/* Card 1: Header & Integrated KPI Metric Strip (Only shown in statement list view) */}
          {!selected && !detailLoading && (
            <div className={mode === "platform" ? "rounded-2xl sm:rounded-3xl border border-border/80 bg-card p-4 sm:p-5 shadow-2xs space-y-4" : undefined}>
            {mode === "platform" ? (
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                {/* Left: Back button + Title & Partner Scope */}
                <div className="flex items-center gap-3 min-w-0">
                  <AppTooltip content={translateUi("Back to all statements")}>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleClearPartner}
                      className="h-9 w-9 p-0 rounded-xl border-border/80 hover:bg-muted transition cursor-pointer shadow-2xs shrink-0"
                      aria-label={translateUi("Back to all statements")}
                    >
                      <ArrowLeft className="size-4" />
                    </Button>
                  </AppTooltip>

                  {/* Scope Combobox Popover */}
                  <Popover.Root
                        open={partnerSelectorOpen}
                        onOpenChange={setPartnerSelectorOpen}
                      >
                        <Popover.Trigger asChild>
                          <button
                            type="button"
                            className={cn(
                              "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-xs font-semibold transition cursor-pointer shadow-2xs select-none h-7 sm:h-7.5",
                              "border-primary/40 bg-primary/5 hover:bg-primary/10 text-foreground"
                            )}
                          >
                            <div className="grid size-4.5 place-items-center rounded-md bg-primary/10 text-primary font-bold text-[10px] shrink-0">
                              {selectedPartner?.displayName
                                ? selectedPartner.displayName[0]?.toUpperCase()
                                : selectedPartner?.legalName[0]?.toUpperCase() ?? translateUi("P")}
                            </div>
                            <span className="font-bold max-w-[160px] sm:max-w-[220px] truncate text-xs">
                              {selectedPartner?.displayName || selectedPartner?.legalName || partnerId}
                            </span>
                            {selectedPartner?.status && (
                              <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                                <LocalizedCode value={selectedPartner.status} />
                              </span>
                            )}
                            <ChevronsUpDown className="size-3 text-muted-foreground ms-0.5 shrink-0" />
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
                                <SearchInput
                                  value={partnerSearchQuery}
                                  onValueChange={setPartnerSearchQuery}
                                  placeholder={translateUi(
                                    "Search partner by name or ID…"
                                  )}
                                  className="ps-8.5 pe-8 h-8.5 text-xs bg-background"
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
                                    aria-pressed={partnerStatusFilter === filter}
                                    onClick={() => setPartnerStatusFilter(filter)}
                                    className={cn(
                                      "px-2 py-0.5 rounded-lg text-[10px] font-semibold transition cursor-pointer",
                                      partnerStatusFilter === filter
                                        ? "fp-selected-control shadow-xs"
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
                                {partnerLookup.loading && filteredPartners.length === 0 ? (
                                  <PartnerDropdownSkeleton />
                                ) : filteredPartners.length === 0 ? (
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
                </div>

                {/* Right: Fast Specific Partner Links & Action Controls */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Button
                    asChild
                    variant="outline"
                    size="sm"
                    className="h-8.5 text-xs font-semibold px-3 gap-1.5 rounded-xl border-border/80 hover:bg-muted transition shadow-2xs"
                  >
                    <Link href={`/finance?partnerId=${encodeURIComponent(partnerId)}`}>
                      <CreditCard className="size-3.5 text-primary" />
                      <span>
                        <T source="Financial Ledger" />
                      </span>
                      <ArrowUpRight className="size-3 text-muted-foreground" />
                    </Link>
                  </Button>

                  <Button
                    asChild
                    variant="outline"
                    size="sm"
                    className="h-8.5 text-xs font-semibold px-3 gap-1.5 rounded-xl border-border/80 hover:bg-muted transition shadow-2xs"
                  >
                    <Link href={`/wallets?view=partner&partnerId=${encodeURIComponent(partnerId)}`}>
                      <Wallet className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>
                        <T source="Partner Wallets" />
                      </span>
                      <ArrowUpRight className="size-3 text-muted-foreground" />
                    </Link>
                  </Button>

                  <Button
                    permission="statements.prepare"
                    type="button"
                    size="sm"
                    aria-label={translateUi("Prepare Statement")}
                    onClick={() => {
                      applyPreset("PREVIOUS_MONTH");
                      setCurrency("USD");
                      setPrepareModalOpen(true);
                    }}
                    className="gap-1.5 h-8.5 text-xs font-bold shadow-xs bg-[#d4af37] text-[#0b1329] hover:bg-[#e6c55a] border-0 cursor-pointer"
                  >
                    <Plus className="size-3.5" />
                    <span>
                      <T source="New Statement" />
                    </span>
                  </Button>
                </div>
              </div>
            ) : (
              <PageHeader
                eyebrow={translateUi("Commercial Settlements")}
                title={translateUi("Monthly Statements")}
                description={translateUi("Review monthly billing records, excursion charges, guest collections, and settlements.")}
              />
            )}
          </div>
        )}

          {/* 5. Statement Workspace: Modern Detail or Modern Statements Table */}
          {detailLoading ? (
            <StatementDetailSkeleton onBack={handleBackFromStatement} />
          ) : selected ? (
            <div className="space-y-4">
              <Card className="shadow-2xs border-border/80">
                  <CardHeader className="p-4 sm:p-6 pb-5 border-b border-border/60 space-y-4">
                    {/* 1. Partner Corporate Identity Bar: Back Button, Name & Fast Links */}
                    <div className="p-3.5 sm:p-4 rounded-2xl border border-border/80 bg-muted/20">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={handleBackFromStatement}
                            className="h-8.5 px-3 text-xs font-semibold gap-1.5 rounded-xl border-border/80 hover:bg-muted shadow-2xs transition cursor-pointer shrink-0"
                          >
                            <ArrowLeft className="size-3.5" />
                            <span><T source="Back" /></span>
                          </Button>

                          <div className="h-5 w-px bg-border/70 shrink-0 hidden sm:block" />

                          <div className="grid size-9 sm:size-10 place-items-center rounded-xl bg-primary/10 text-primary font-black text-sm border border-primary/20 shrink-0 shadow-2xs">
                            {selected.partnerCompany?.displayName?.[0]?.toUpperCase() ||
                              selected.partnerCompany?.legalName?.[0]?.toUpperCase() ||
                              selectedPartner?.displayName?.[0]?.toUpperCase() ||
                              selectedPartner?.legalName?.[0]?.toUpperCase() ||
                              translateUi("P")}
                          </div>

                          <Link
                            href={mode === "partner" ? "/partner" : `/partners/${encodeURIComponent(selected.partnerCompanyId)}`}
                            className="text-sm sm:text-base font-bold text-foreground hover:text-primary transition-colors flex items-center gap-1.5 group/partner truncate"
                          >
                            <span className="truncate">
                              {selected.partnerCompany?.displayName ||
                                selectedPartner?.displayName ||
                                selected.partnerCompany?.legalName ||
                                selectedPartner?.legalName ||
                                translateUi("Partner Agency")}
                            </span>
                            {selected.partnerCompany?.legalName && selected.partnerCompany.displayName && (
                              <span className="text-xs text-muted-foreground hidden md:inline truncate max-w-xs font-normal">
                                ({selected.partnerCompany.legalName})
                              </span>
                            )}
                            <ArrowUpRight className="size-3.5 opacity-60 group-hover/partner:opacity-100 group-hover/partner:translate-x-0.5 group-hover/partner:-translate-y-0.5 transition-all text-primary shrink-0" />
                          </Link>

                          <StatusBadge
                            status={selected.status}
                            closingBalance={selected.reconciliation?.correctedClosingBalance ?? selected.closingBalance}
                          />
                        </div>

                        {/* Fast Links to Partner Wallets & Ledger */}
                        <div className="flex flex-wrap items-center gap-1.5 self-start sm:self-auto shrink-0">
                          <Button
                            asChild
                            variant="outline"
                            size="sm"
                            className="h-8 text-xs font-semibold gap-1.5 rounded-xl bg-background"
                          >
                            <Link href={mode === "partner" ? "/partner/financial-ledger" : `/finance?partnerId=${encodeURIComponent(selected.partnerCompanyId)}`}>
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
                            <Link href={mode === "partner" ? "/partner/wallet" : `/wallets?view=partner&partnerId=${encodeURIComponent(selected.partnerCompanyId)}`}>
                              <Wallet className="size-3.5" />
                              <span><T source="Wallet" /></span>
                            </Link>
                          </Button>
                        </div>
                      </div>
                    </div>

                    {/* 2. Statement Metadata & Primary Actions */}
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="font-mono text-sm font-black px-2.5 py-0.5 rounded-lg bg-primary/10 text-primary border border-primary/20">
                            {selected.currencyCode}
                          </span>
                          <span className="font-mono text-xs font-bold text-muted-foreground bg-muted/60 border border-border/80 px-2 py-0.5 rounded-md">
                            {formatStatementReference(selected.id, 8)}
                          </span>
                          <h3 className="text-base sm:text-lg font-bold text-foreground">
                            <T source="Statement Period:" />{" "}
                            <bdi dir="ltr">
                              {formatShortDate(selected.periodStart)} —{" "}
                              {formatShortPeriodEnd(selected.periodEnd)}
                            </bdi>
                          </h3>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          <span>
                            <T source={"Prepared on"} /> <bdi dir="ltr">{formatDate(selected.preparedAt)}</bdi>
                          </span>
                          {selected.issuedAt && (
                            <>
                              <span>•</span>
                              <span><T source={"Issued on"} /> <bdi dir="ltr">{formatDate(selected.issuedAt)}</bdi></span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0">
                        {mode === "partner" &&
                          selected.status === "AWAITING_PARTNER_REVIEW" && (
                            <>
                              <Button
                                permission="statements.respond"
                                type="button"
                                size="sm"
                                onClick={() => {
                                  setActionTarget("ACCEPT");
                                  setNote("");
                                }}
                                className="gap-1.5 h-8 px-2.5 sm:px-3 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl shadow-xs shrink-0"
                              >
                                <CheckCircle2 className="size-3.5" />
                                <span>
                                  <T source={"Accept Statement"} />
                                </span>
                              </Button>
                              <Button
                                permission="statements.respond"
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setActionTarget("DISPUTE");
                                  setNote("");
                                }}
                                className="gap-1.5 h-8 px-2.5 sm:px-3 text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-500/10 border-rose-500/20 rounded-xl shrink-0"
                              >
                                <AlertTriangle className="size-3.5" />
                                <span>
                                  <T source={"Dispute Statement"} />
                                </span>
                              </Button>
                            </>
                          )}

                        {mode === "partner" &&
                          selected.status === "RESOLVED" && (
                            <>
                              <Button
                                permission="statements.respond"
                                type="button"
                                size="sm"
                                onClick={() => {
                                  setActionTarget("ACCEPT");
                                  setNote("");
                                }}
                                className="gap-1.5 h-8 px-2.5 sm:px-3 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl shadow-xs shrink-0"
                              >
                                <CheckCircle2 className="size-3.5" />
                                <span>
                                  <T source={"Accept Statement"} />
                                </span>
                              </Button>
                              <Link
                                href={`/partner/disputes?targetType=STATEMENT&targetId=${encodeURIComponent(selected.id)}&partnerId=${encodeURIComponent(selected.partnerCompanyId)}&appeal=true`}
                                className="inline-flex items-center gap-1.5 h-8 px-2.5 sm:px-3 text-xs font-semibold text-amber-700 dark:text-amber-400 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 rounded-xl shrink-0 transition-colors"
                              >
                                <Scale className="size-3.5" />
                                <span>
                                  <T source={"Escalate Appeal"} />
                                </span>
                                <ExternalLink className="size-3 opacity-70" />
                              </Link>
                            </>
                          )}

                        {mode === "platform" &&
                          selected.status === "PREPARED" && (
                            <>
                              <Button
                                permission="statements.issue"
                                type="button"
                                size="sm"
                                aria-label={translateUi("Issue for Partner Review")}
                                onClick={() => {
                                  setActionTarget("ISSUE");
                                  setNote("");
                                }}
                                className="gap-1.5 h-8 rounded-xl px-2.5 sm:px-3 text-xs font-semibold shrink-0"
                              >
                                <Send className="size-3.5" />
                                <span>
                                  <T source={"Send to Partner"} />
                                </span>
                              </Button>
                              <Button
                                permission="statements.issue"
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setActionTarget("VOID");
                                  setNote("");
                                }}
                                className="gap-1.5 h-8 px-2.5 sm:px-3 text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-500/10 border-rose-500/20 rounded-xl shrink-0"
                              >
                                <XCircle className="size-3.5" />
                                <span>
                                  <T source={"Void Statement"} />
                                </span>
                              </Button>
                            </>
                          )}

                        {mode === "platform" &&
                          selected.status === "DISPUTED" && (
                            <Button
                              permission="statements.resolve"
                              type="button"
                              size="sm"
                              onClick={() => {
                                setActionTarget("RESOLVE");
                                setNote("");
                              }}
                              className="gap-1.5 h-8 px-2.5 sm:px-3 text-xs font-semibold rounded-xl shrink-0"
                            >
                              <CheckCircle2 className="size-3.5" />
                              <span>
                                <T source={"Resolve Dispute"} />
                              </span>
                            </Button>
                          )}

                        <DocumentDownload
                          kind="statement"
                          url={`${base}/${selected.id}/pdf`}
                          className="rounded-xl h-8 px-2.5 sm:px-3 text-xs shrink-0"
                        />
                        <Button
                          permission="statements.export"
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={translateUi("Export Excel / CSV")}
                          onClick={downloadCsv}
                          className="gap-1.5 h-8 px-2.5 sm:px-3 text-xs font-semibold rounded-xl shrink-0"
                        >
                          <Download className="size-3.5" />
                          <span>
                            <T source={"Export CSV"} />
                          </span>
                        </Button>
                      </div>
                    </div>
                  </CardHeader>

                  <CardContent className="p-4 sm:p-6 space-y-6">

                    {mode === "platform" &&
                      selected.status === "DISPUTED" && (
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/20">
                          <div className="flex items-center gap-2.5">
                            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-rose-500/20 text-rose-700 dark:text-rose-400">
                              <AlertTriangle className="size-3.5" />
                            </span>
                            <div className="space-y-0.5">
                              <p className="text-xs font-bold text-foreground">
                                <T source={"Statement Disputed by Partner"} />
                              </p>
                              <p className="text-[11px] text-muted-foreground">
                                <T
                                  source={
                                    "Resolve the dispute to allow the partner to review again."
                                  }
                                />
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
                            <Button
                              permission="statements.resolve"
                              type="button"
                              size="sm"
                              onClick={() => {
                                setActionTarget("RESOLVE");
                                setNote("");
                              }}
                              className="gap-1.5 h-8 text-xs font-semibold rounded-xl"
                            >
                              <CheckCircle2 className="size-3.5" />
                              <span>
                                <T source={"Resolve Dispute"} />
                              </span>
                            </Button>
                          </div>
                        </div>
                      )}

                    {mode === "partner" &&
                      selected.status === "RESOLVED" && (
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-2xl bg-blue-500/10 border border-blue-500/25">
                          <div className="flex items-center gap-2.5">
                            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-blue-500/20 text-blue-700 dark:text-blue-400">
                              <Scale className="size-3.5" />
                            </span>
                            <div className="space-y-0.5">
                              <p className="text-xs font-bold text-foreground">
                                <T source={"Dispute Resolution Provided"} />
                              </p>
                              <p className="text-[11px] text-muted-foreground">
                                <T
                                  source={
                                    "Fourth Piramida reviewed and resolved the dispute on this statement. Review the resolution note below. You can accept the statement to close review, or escalate an appeal to management."
                                  }
                                />
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
                            <Button
                              permission="statements.respond"
                              type="button"
                              size="sm"
                              onClick={() => {
                                setActionTarget("ACCEPT");
                                setNote("");
                              }}
                              className="gap-1.5 h-8 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl shadow-xs"
                            >
                              <CheckCircle2 className="size-3.5" />
                              <span>
                                <T source={"Accept Statement"} />
                              </span>
                            </Button>
                            <Link
                              href={`/partner/disputes?targetType=STATEMENT&targetId=${encodeURIComponent(selected.id)}&partnerId=${encodeURIComponent(selected.partnerCompanyId)}&appeal=true`}
                              className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold text-amber-700 dark:text-amber-400 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 rounded-xl transition-colors"
                            >
                              <Scale className="size-3.5" />
                              <span>
                                <T source={"Escalate Appeal"} />
                              </span>
                              <ExternalLink className="size-3 opacity-70" />
                            </Link>
                          </div>
                        </div>
                      )}
                    {/* Financial Bridge: 4 Executive KPI Cards */}
                    {statementKpis && (() => {
                      const totalChargesCents = statementKpis.breakdown
                        .filter((i) => i.signedCents > 0n)
                        .reduce((sum, i) => sum + i.signedCents, 0n);

                      const totalDeductionsCents = statementKpis.breakdown
                        .filter((i) => i.signedCents < 0n)
                        .reduce((sum, i) => sum + i.signedCents, 0n);

                      const netActivityCents = totalChargesCents + totalDeductionsCents;
                      const currency = selected.currencyCode;
                      const absDeductions = totalDeductionsCents < 0n ? -totalDeductionsCents : totalDeductionsCents;

                      return (
                        <div className="space-y-3">
                          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                            {/* CARD 1: Starting Balance */}
                            <div className="p-3.5 sm:p-4 rounded-2xl border border-border/80 bg-card/60 shadow-2xs space-y-1.5">
                              <div>
                                <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block">
                                  <T source="Starting Balance" />
                                </span>
                              </div>
                              <p className="text-xl sm:text-2xl font-black font-mono text-foreground">
                                {statementKpis.startCard.value}{" "}
                                <span className="text-xs font-normal text-muted-foreground">
                                  {currency}
                                </span>
                              </p>
                              <p className="text-[11px] text-muted-foreground leading-relaxed">
                                <T source="Balance at period start" />
                              </p>
                            </div>

                            {/* CARD 2: Total Charges Added */}
                            <div className="p-3.5 sm:p-4 rounded-2xl border border-border/80 bg-card/60 shadow-2xs space-y-1.5">
                              <div>
                                <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block">
                                  <T source="Charges Added" />
                                </span>
                              </div>
                              <p className="text-xl sm:text-2xl font-black font-mono text-amber-700 dark:text-amber-400">
                                +{formatAbsCents(totalChargesCents, currency)}
                              </p>
                              <p className="text-[11px] text-muted-foreground leading-relaxed">
                                <T source="Tour charges, extras & fees" />
                              </p>
                            </div>

                            {/* CARD 3: Total Deductions & Credits */}
                            <div className="p-3.5 sm:p-4 rounded-2xl border border-border/80 bg-card/60 shadow-2xs space-y-1.5">
                              <div>
                                <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block">
                                  <T source="Deductions & Credits" />
                                </span>
                              </div>
                              <p className="text-xl sm:text-2xl font-black font-mono text-emerald-700 dark:text-emerald-400">
                                −{formatAbsCents(absDeductions, currency)}
                              </p>
                              <p className="text-[11px] text-muted-foreground leading-relaxed">
                                <T source="Cash collections & wallet transfers" />
                              </p>
                            </div>

                            {/* CARD 4: Statement Ending Balance */}
                            <div
                              className={cn(
                                "p-3.5 sm:p-4 rounded-2xl border shadow-2xs space-y-1.5",
                                statementKpis.endCard.badgeVariant === "ready"
                                  ? "border-emerald-500/30 bg-emerald-500/5"
                                  : statementKpis.endCard.badgeVariant === "action" || statementKpis.endCard.rawCents > 0n
                                  ? "border-amber-500/30 bg-amber-500/5"
                                  : "border-primary/30 bg-primary/5"
                              )}
                            >
                              <div className="flex items-center justify-between gap-1.5">
                                <span className="text-[10px] font-bold uppercase tracking-wider block text-muted-foreground">
                                  <T source="Statement Ending Balance" />
                                </span>
                                <span
                                  className={cn(
                                    "text-[9px] font-bold px-2 py-0.5 rounded-full border font-sans",
                                    statementKpis.endCard.rawCents > 0n
                                      ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400"
                                      : statementKpis.endCard.rawCents < 0n
                                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                                      : "border-border/80 bg-muted/60 text-muted-foreground"
                                  )}
                                >
                                  {statementKpis.endCard.rawCents > 0n ? (
                                    <T source="Amount Due" />
                                  ) : statementKpis.endCard.rawCents < 0n ? (
                                    <T source="Partner Credit" />
                                  ) : (
                                    <T source="Fully Settled" />
                                  )}
                                </span>
                              </div>
                              <p
                                className={cn(
                                  "text-xl sm:text-2xl font-black font-mono",
                                  statementKpis.endCard.rawCents > 0n
                                    ? "text-amber-700 dark:text-amber-400"
                                    : statementKpis.endCard.rawCents < 0n
                                    ? "text-emerald-700 dark:text-emerald-400"
                                    : "text-foreground"
                                )}
                              >
                                {statementKpis.endCard.value}{" "}
                                <span className="text-xs font-normal text-muted-foreground">
                                  {currency}
                                </span>
                              </p>
                              <p className="text-[11px] text-muted-foreground leading-relaxed">
                                <T source="Net balance for settlement" />
                              </p>
                            </div>
                          </div>

                          {/* Unified Financial Bridge & Breakdown Summary */}
                          <div className="p-3 sm:px-4 rounded-xl border border-border/70 bg-card/70 space-y-2.5 text-xs shadow-2xs">
                            <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
                              <div className="flex flex-wrap items-center gap-2">
                                {statementKpis.equation.isReconciled ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 shadow-2xs">
                                    <CheckCircle2 className="size-3 text-emerald-600" />
                                    <T source="Balanced & Verified" />
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-bold bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/20 shadow-2xs">
                                    <AlertTriangle className="size-3 text-rose-600" />
                                    <T source="Needs Reconciliation" />
                                  </span>
                                )}
                                <span className="text-muted-foreground font-medium">
                                  <T source="Financial Bridge:" />
                                </span>
                                <span className="font-mono font-bold text-foreground">
                                  {statementKpis.startCard.value}
                                  <span className="text-muted-foreground font-sans font-normal mx-1">+</span>
                                  <span className="text-amber-700 dark:text-amber-400">{formatAbsCents(totalChargesCents)}</span>
                                  <span className="text-muted-foreground font-sans font-normal mx-1">−</span>
                                  <span className="text-emerald-700 dark:text-emerald-400">{formatAbsCents(absDeductions)}</span>
                                  <span className="text-muted-foreground font-sans font-normal mx-1">=</span>
                                  <span className="text-primary font-black">{statementKpis.endCard.value} {currency}</span>
                                </span>
                              </div>

                              <div className="flex items-center gap-3 text-[11px] text-muted-foreground shrink-0">
                                <span>
                                  <T source="Net Period Activity:" />{" "}
                                  <strong className={cn("font-mono font-bold", netActivityCents >= 0n ? "text-amber-700 dark:text-amber-400" : "text-emerald-700 dark:text-emerald-400")}>
                                    {formatCents(netActivityCents, currency)}
                                  </strong>
                                </span>
                              </div>
                            </div>

                            {statementKpis.breakdown.length > 0 && (
                              <div className="pt-2.5 border-t border-border/50 flex flex-wrap items-center gap-2">
                                {statementKpis.breakdown.map((item) => {
                                  const isPos = item.signedCents > 0n;
                                  const isNeg = item.signedCents < 0n;
                                  const meta = getCategoryIcon(item.category);
                                  const Icon = meta.icon;
                                  return (
                                    <div
                                      key={item.category}
                                      className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-border/60 bg-background/70"
                                    >
                                      <span className={cn("grid size-5 place-items-center rounded-md border shrink-0", meta.color)}>
                                        <Icon className="size-3" />
                                      </span>
                                      <span className="text-[11px] font-semibold text-muted-foreground">
                                        <T source={item.titleKey} />:
                                      </span>
                                      <span
                                        className={cn(
                                          "font-mono font-bold text-[11.5px] tabular-nums",
                                          isPos
                                            ? "text-amber-700 dark:text-amber-400"
                                            : isNeg
                                            ? "text-emerald-700 dark:text-emerald-400"
                                            : "text-muted-foreground"
                                        )}
                                      >
                                        {item.formattedSigned}
                                      </span>
                                      <span className="text-[10px] text-muted-foreground/80 hidden sm:inline">
                                        ({item.hintValues ? <T source={item.hintKey} values={item.hintValues} /> : <T source={item.hintKey} />})
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })()}

                    {(() => {
                      const finDisp = selected.currentFinanceBalance != null
                        ? formatStatementBalanceDisplay(selected.currentFinanceBalance, selected.currencyCode)
                        : null;
                      return (
                        <div className="space-y-3">
                          {/* Live Balance & Frozen Notice Card */}
                          <div className="p-4 sm:p-4.5 rounded-2xl border border-amber-500/25 bg-amber-500/[0.03] dark:bg-amber-500/[0.05] shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                            <div className="flex items-center gap-3">
                              <div className="grid size-8 place-items-center rounded-xl bg-amber-500/10 text-amber-800 dark:text-amber-300 border border-amber-500/20 shrink-0 shadow-2xs">
                                <Wallet className="size-4" />
                              </div>
                              <div className="space-y-0.5">
                                <span className="text-[11px] font-semibold text-muted-foreground block">
                                  <T source="Current Account Balance" />
                                </span>
                                {finDisp && (
                                  <span className={cn("text-sm font-mono font-bold px-2.5 py-0.5 rounded-lg inline-flex items-center gap-1.5 border shadow-2xs", finDisp.badgeClass)}>
                                    <span>{finDisp.formattedAmount}</span>
                                    {finDisp.label && <span className="text-[10px] font-sans font-semibold">({finDisp.label})</span>}
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className="flex items-center gap-2 text-[11px] text-muted-foreground/90 max-w-md bg-background/60 p-2 sm:px-2.5 rounded-xl border border-border/50">
                              <Info className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                              <span className="leading-snug">
                                <T source="Statements remain frozen historical records of their period. Activity outside this statement period is reflected only in today's live balance." />
                              </span>
                            </div>
                          </div>

                          {/* Related Active Cases Card (Styled identical to Disputes Page) */}
                          {selected.relatedCases && selected.relatedCases.length > 0 && (
                            <div className="p-4 sm:p-5 rounded-2xl border border-border/80 bg-card shadow-2xs space-y-3">
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-border/60">
                                <div className="flex items-center gap-2.5">
                                  <span className="grid size-7 place-items-center rounded-lg bg-primary/10 text-primary border border-primary/20 shrink-0">
                                    <Scale className="size-3.5" />
                                  </span>
                                  <div>
                                    <div className="flex items-center gap-2">
                                      <h4 className="text-xs sm:text-sm font-bold text-foreground">
                                        <T source="Active Cases Linked to this Statement" />
                                      </h4>
                                      <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-primary/10 text-primary border border-primary/20">
                                        {selected.relatedCaseCount ?? selected.relatedCases.length}
                                      </span>
                                    </div>
                                    <p className="text-[11px] text-muted-foreground">
                                      <T source="Open partner inquiries or disputes referencing this statement or its bookings." />
                                    </p>
                                  </div>
                                </div>
                                <Button
                                  asChild
                                  variant="outline"
                                  size="sm"
                                  className="h-7.5 px-2.5 text-xs font-semibold gap-1.5 rounded-xl border-border/80 hover:bg-muted bg-background shadow-2xs self-start sm:self-auto cursor-pointer"
                                >
                                  <Link href={mode === "platform" ? `/disputes?partnerId=${encodeURIComponent(selected.partnerCompanyId)}` : "/partner/disputes"}>
                                    <span><T source="Open Disputes" /></span>
                                    <ArrowUpRight className="size-3 text-muted-foreground" />
                                  </Link>
                                </Button>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                                {selected.relatedCases.map((c) => (
                                  <Link
                                    key={c.id}
                                    href={`${mode === "platform" ? "/disputes" : "/partner/disputes"}?id=${c.id}`}
                                    className="group flex flex-col justify-between gap-2.5 p-3 rounded-xl border border-border/70 bg-background hover:bg-muted/30 hover:border-primary/50 transition-all shadow-2xs"
                                  >
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="flex items-start gap-2 min-w-0">
                                        <span className="grid size-6 place-items-center rounded-md bg-muted text-muted-foreground border border-border/60 shrink-0 mt-0.5">
                                          <AlertCircle className="size-3 text-primary" />
                                        </span>
                                        <span className="text-xs font-semibold text-foreground group-hover:text-primary transition-colors line-clamp-2 leading-snug">
                                          {c.subject}
                                        </span>
                                      </div>
                                      <ArrowUpRight className="size-3.5 text-muted-foreground group-hover:text-primary group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all shrink-0 mt-0.5" />
                                    </div>
                                    <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-border/40 text-[10px]">
                                      <span className="font-mono text-muted-foreground">
                                        {c.id.slice(0, 8).toUpperCase()}
                                      </span>
                                      <DisputeCaseBadge status={c.status} mode={mode} />
                                    </div>
                                  </Link>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                    <StatementReconciliationPanel
                      statement={selected}
                      mode={mode}
                      onReconcile={() => {
                        setActionTarget("RECONCILE");
                        setNote("");
                      }}
                    />

                    {/* Sub-Tabs: Excursion Breakdown / Accounting Ledger / Events / Messages */}
                    <div className="space-y-4">
                      <nav
                        aria-label={translateUi("Statement Detail Navigation")}
                        className="flex items-center gap-1 p-1 rounded-2xl border border-border bg-card shadow-2xs overflow-x-auto"
                      >
                        <button
                          type="button"
                          onClick={() => setDetailTab("excursions")}
                          className={[
                            "flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap cursor-pointer",
                            detailTab === "excursions"
                              ? "fp-selected-control shadow-xs"
                              : "text-muted-foreground hover:bg-muted",
                          ].join(" ")}
                        >
                          <FileSpreadsheet className="size-3.5" />
                          <span>
                            <T source={"Tours & Bookings ("} />
                            {statementStats?.excursionCount ?? 0})
                          </span>
                        </button>

                        {walletLineCount > 0 && (
                          <AppTooltip content={translateUi("View all transfers between this statement and the Partner Wallet for this period.")}>
                            <button
                              type="button"
                              onClick={() => setDetailTab("wallet")}
                              className={[
                                "flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap cursor-pointer",
                                detailTab === "wallet"
                                  ? "fp-selected-control shadow-xs"
                                  : "text-muted-foreground hover:bg-muted",
                              ].join(" ")}
                            >
                              <Wallet className="size-3.5 text-purple-600 dark:text-purple-400" />
                              <span>
                                <T source={"Wallet Settlements ("} />
                                {walletLineCount})
                              </span>
                            </button>
                          </AppTooltip>
                        )}

                        <button
                          type="button"
                          onClick={() => setDetailTab("events")}
                          className={[
                            "flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap cursor-pointer",
                            detailTab === "events"
                              ? "fp-selected-control shadow-xs"
                              : "text-muted-foreground hover:bg-muted",
                          ].join(" ")}
                        >
                          <History className="size-3.5" />
                          <span>
                            <T source={"History & Timeline ("} />
                            {selected.events.length})
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setDetailTab("messages")}
                          className={[
                            "flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap cursor-pointer",
                            detailTab === "messages"
                              ? "fp-selected-control shadow-xs"
                              : "text-muted-foreground hover:bg-muted",
                          ].join(" ")}
                        >
                          <MessageSquare className="size-3.5" />
                          <span>
                            <T source={"Messages"} />
                          </span>
                        </button>
                      </nav>

                      {/* Sub-Tab 1: Enriched Excursion Breakdown */}
                      {detailTab === "excursions" && (
                        <div className="space-y-3">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-muted-foreground px-1 py-0.5">
                            <span className="flex items-center gap-1.5">
                              <ShieldCheck className="size-3.5 text-muted-foreground/70 shrink-0" />
                              <T source={selected.contextMode === "FROZEN_AT_PREPARATION" ? "Statement snapshot saved. Amounts reflect verified transactions for this period." : "Historical bookings reflect live context; financial amounts remain frozen."} />
                            </span>
                            <Can permission="disputes.create">
                              <Link className="font-semibold text-primary hover:underline inline-flex items-center gap-1 shrink-0" href={`${mode === "platform" ? "/disputes" : "/partner/disputes"}?targetType=STATEMENT&targetId=${selected.id}&partnerId=${selected.partnerCompanyId}`}>
                                <T source="Open independent case" />
                                <ArrowRight className="size-3" />
                              </Link>
                            </Can>
                          </div>

                          {/* Search & Sub-Filter Bar */}
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-2 rounded-xl border border-border/80 bg-muted/20">
                            <div className="relative flex-1">
                              <Search className="absolute start-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
                              <SearchInput
                                value={lineSearch}
                                onValueChange={setLineSearch}
                                placeholder={translateUi(
                                  "Filter by hotel, excursion, room #, ref…"
                                )}
                                className="ps-8 pe-8 h-8 text-xs bg-background"
                              />
                              {lineSearch && (
                                <button
                                  type="button"
                                  onClick={() => setLineSearch("")}
                                  className="absolute end-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                                >
                                  <X className="size-3" />
                                </button>
                              )}
                            </div>

                            <div className="flex items-center gap-1">
                              {(
                                [
                                  "ALL",
                                  "EXCURSIONS",
                                  "COLLECTIONS",
                                  "OTHER",
                                ] as const
                              ).map((f) => (
                                <button
                                  key={f}
                                  type="button"
                                  onClick={() => setLineTypeFilter(f)}
                                  className={cn(
                                    "px-2.5 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer whitespace-nowrap",
                                    lineTypeFilter === f
                                      ? "fp-selected-control shadow-xs"
                                      : "bg-background text-muted-foreground hover:text-foreground border border-border/60"
                                  )}
                                >
                                  {f === "ALL" && <T source="All" />}
                                  {f === "EXCURSIONS" && <T source="Tours" />}
                                  {f === "COLLECTIONS" && (
                                    <T source="Collections" />
                                  )}
                                  {f === "OTHER" && <T source="Adjustments" />}
                                </button>
                              ))}
                            </div>
                          </div>

                          {isLinesLoading ? (
                            <ExcursionsTableSkeleton />
                          ) : filteredLines.length === 0 ? (
                            <div className="p-8 text-center border rounded-2xl border-dashed text-xs text-muted-foreground">
                              <T
                                source={
                                  "No booking records found matching your filter."
                                }
                              />
                            </div>
                          ) : (
                            <>
                              {/* Desktop Table View (>= md) */}
                              <div className="hidden md:block overflow-y-auto overflow-x-auto min-h-[580px] max-h-[76vh] rounded-2xl border border-border shadow-2xs bg-card [scrollbar-width:thin]">
                                <table className="w-full text-start text-xs border-separate border-spacing-0">
                                  <thead className="sticky top-0 z-30 select-none bg-card/95 backdrop-blur-xs shadow-xs">
                                    <tr className="border-b border-border/80">
                                      <th scope="col" className="sticky top-0 z-30 w-[108px] py-2.5 px-2 text-start whitespace-nowrap font-bold text-muted-foreground border-b border-border/80 bg-card/95 shadow-xs first:rounded-tl-2xl">
                                        <T source={"Service Date"} />
                                      </th>
                                      <th scope="col" className="sticky top-0 z-30 min-w-[105px] py-2.5 px-2 text-start font-bold text-muted-foreground border-b border-border/80 bg-card/95 shadow-xs">
                                        <T source={"Excursion / Tour"} />
                                      </th>
                                      <th scope="col" className="sticky top-0 z-30 min-w-[95px] max-w-[165px] py-2.5 px-2 text-start font-bold text-muted-foreground border-b border-border/80 bg-card/95 shadow-xs">
                                        <T source={"Hotel & Room"} />
                                      </th>
                                      <th scope="col" className="sticky top-0 z-30 w-[74px] py-2.5 px-1.5 text-center whitespace-nowrap font-bold text-muted-foreground border-b border-border/80 bg-card/95 shadow-xs">
                                        <T source={"Guests"} />
                                      </th>
                                      <th scope="col" className="sticky top-0 z-30 w-[88px] py-2.5 px-1.5 text-end whitespace-nowrap font-bold text-muted-foreground border-b border-border/80 bg-card/95 shadow-xs">
                                        <T source={"Tour Cost"} />
                                      </th>
                                      <th scope="col" className="sticky top-0 z-30 w-[78px] py-2 px-1.5 text-end leading-tight font-bold text-muted-foreground border-b border-border/80 bg-card/95 shadow-xs">
                                        <T source={"Extras & Add-ons"} />
                                      </th>
                                      <th scope="col" className="sticky top-0 z-30 w-[86px] py-2.5 px-1.5 text-end whitespace-nowrap font-bold text-muted-foreground border-b border-border/80 bg-card/95 shadow-xs">
                                        <T source={"Collections"} />
                                      </th>
                                    <th scope="col" className="sticky top-0 z-30 w-[90px] py-2.5 px-1.5 text-end whitespace-nowrap font-bold text-muted-foreground border-b border-border/80 bg-card/95 shadow-xs">
                                      <T source={"Net Total"} />
                                    </th>
                                    <th scope="col" className="sticky top-0 z-30 w-[56px] py-2.5 px-1 text-center font-bold text-muted-foreground border-b border-border/80 bg-card/95 shadow-xs last:rounded-tr-2xl">
                                      <T source={"Actions"} />
                                    </th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-border/60">
                                  {filteredLines.map((line) => {
                                    const b = line.booking;
                                    const amt = Number(line.signedAmount) || 0;
                                    const isCredit = amt < 0;
                                    const tourDate =
                                      b?.serviceDate || line.postedAt.slice(0, 10);
                                    const excursionName =
                                      b?.product?.name || line.memo || line.type;
                                    const hotelName = b?.pickupHotelName;
                                    const roomNum = b?.roomNumber;
                                    const collectionMovement = Number(statementCollectionMovement(b?.actualCollectionAmount ?? "0"));
                                    const isBookingPartiallyCancelled = Boolean(
                                      (b as any)?.isPartiallyCancelled ||
                                      (Number((b as any)?.cancelledEntitlementAmount ?? 0) > 0 && !["CANCELLED", "NO_SHOW"].includes((b as any)?.exceptionStatus ?? ""))
                                    );
                                    const parts = statementChargeParts(line.bookingChargeAmount ?? "0.00", selected.currencyCode, {
                                      ...b,
                                      isPartiallyCancelled: isBookingPartiallyCancelled,
                                    });
                                    const activeTourCost = (b as any)?.activeTourCost != null ? Number((b as any).activeTourCost) : null;
                                    const rawLineFee = Number((line as any).cancellationChargeAmount ?? 0);
                                    const rawSnapFee = (b as any)?.cancellationFee != null ? Number((b as any).cancellationFee) : null;
                                    const cancellationFee = rawLineFee > 0 ? rawLineFee : (rawSnapFee != null && rawSnapFee > 0 ? rawSnapFee : 0);
                                    const hasExplicitZeroFee = (rawLineFee === 0 && rawSnapFee === 0) || (b as any)?.cancellationFee === "0.00";
                                    const feeStatus = (b as any)?.cancellationFeeStatus;
                                    const cancelledEntitlement = (b as any)?.cancelledEntitlementAmount ? Number((b as any).cancelledEntitlementAmount) : 0;
                                    const isWalletTransfer = line.type === "MONTHLY_WALLET_TRANSFER" || line.type.includes("WALLET");
                                    const tourCharges = isBookingPartiallyCancelled && activeTourCost != null ? activeTourCost : Number(parts.tour) > 0 ? Number(parts.tour) : (b?.tourCost != null && Number(b.tourCost) > 0 ? Number(b.tourCost) : 0);
                                    const hasCancellationLine = Boolean((line as any).hasCancellationCharge || cancellationFee > 0);
                                    const isFullyCancelled = Boolean(
                                      !isBookingPartiallyCancelled &&
                                      ((line as any).isCancelled || hasCancellationLine || (b as any)?.status === "CANCELLED" || (b as any)?.exceptionStatus === "CANCELLED") &&
                                      tourCharges === 0
                                    );
                                    const cancelledPaxBreakdown = (b as any)?.cancelledPaxBreakdown as string | undefined;
                                    const adultCount = b?.adultCount ?? 0;
                                    const childCount = b?.childCount ?? 0;
                                    const infantCount = b?.infantCount ?? 0;
                                    const totalTravelers = adultCount + childCount + infantCount;
                                    const hasPax = totalTravelers > 0;
                                    const extraList = b?.extraServices ?? [];
                                    const finalExtra = Number(parts.extra) > 0 ? Number(parts.extra) : (b?.extraCost != null && Number(b.extraCost) > 0 ? Number(b.extraCost) : 0);
                                    const extraAddonsFormatted = extraList.map((e) => `${translateUi(e.label)}${e.quantity > 1 ? ` (${e.quantity}×)` : ""}`).join(", ");

                                    return (
                                      <tr
                                        key={line.id}
                                        className="hover:bg-muted/30 transition group"
                                      >
                                        {/* Date */}
                                        <td className="py-2.5 px-2 whitespace-nowrap font-medium text-foreground">
                                          <div className="flex items-center gap-1.5">
                                            <bdi dir="ltr">{formatShortDate(tourDate)}</bdi>
                                            {b?.departureLocalTime ? (
                                              <span
                                                className="inline-flex items-center gap-0.5 rounded bg-muted/60 border border-border/50 px-1 py-0.5 text-[10px] font-semibold text-foreground tabular-nums font-mono"
                                              >
                                                <Clock className="size-2.5 text-primary shrink-0" aria-hidden="true" />
                                                {format24HourTime(b.departureLocalTime)}
                                              </span>
                                            ) : null}
                                          </div>
                                          {b?.officialReference ? (
                                            <div className="mt-1 flex items-center gap-1">
                                              <span className="inline-flex items-center font-mono text-[9.5px] font-bold text-primary bg-primary/10 px-1 py-0.2 rounded border border-primary/20">
                                                {b.officialReference}
                                              </span>
                                              <AppTooltip content={translateUi("Copy booking reference")}>
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    void navigator.clipboard.writeText(b.officialReference!);
                                                    toast.success(translateUi("Reference copied"));
                                                  }}
                                                  className="text-muted-foreground hover:text-foreground cursor-pointer p-0.5"
                                                  aria-label={translateUi("Copy booking reference")}
                                                >
                                                  <Copy className="size-2.5" />
                                                </button>
                                              </AppTooltip>
                                            </div>
                                          ) : null}
                                        </td>

                                        {/* Excursion */}
                                        <td className="py-2.5 px-2 min-w-[105px]">
                                          <div className="space-y-0.5">
                                            {(b?.id || line.bookingId) ? (
                                              <button
                                                type="button"
                                                onClick={() => setViewingBookingId(b?.id || line.bookingId!)}
                                                className="font-semibold text-foreground text-start hover:text-primary transition cursor-pointer hover:underline block leading-snug line-clamp-2"
                                              >
                                                {excursionName}
                                              </button>
                                            ) : (
                                              <p className="font-semibold text-foreground leading-snug line-clamp-2">
                                                {excursionName}
                                              </p>
                                            )}
                                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                              {isWalletTransfer && (
                                                <AppTooltip content={translateUi("Moved to your Wallet during monthly settlement so the statement balance and wallet stay in sync.")}>
                                                  <span className="inline-flex items-center gap-1 rounded bg-blue-500/10 border border-blue-500/25 px-1.5 py-0.2 text-[10px] font-bold text-blue-700 dark:text-blue-400 shadow-2xs cursor-help">
                                                    <Wallet className="size-2.5" />
                                                    <T source="Wallet Transfer" />
                                                  </span>
                                                </AppTooltip>
                                              )}
                                              {isBookingPartiallyCancelled ? (
                                                <AppTooltip content={translateUi("Some travelers cancelled while the rest stayed active. Tour cost reflects the remaining guests plus any cancellation fee.")}>
                                                  <span className="inline-flex items-center gap-1 rounded bg-amber-500/10 border border-amber-500/25 px-1.5 py-0.2 text-[10px] font-bold text-amber-700 dark:text-amber-400 shadow-2xs cursor-help">
                                                    <RotateCcw className="size-2.5" />
                                                    <T source="Partial Cancel" />
                                                  </span>
                                                </AppTooltip>
                                              ) : isFullyCancelled ? (
                                                <span className="inline-flex items-center gap-1 rounded bg-rose-500/10 border border-rose-500/25 px-1.5 py-0.2 text-[10px] font-bold text-rose-700 dark:text-rose-400 shadow-2xs">
                                                  <RotateCcw className="size-2.5" />
                                                  <T source="Cancelled" />
                                                </span>
                                              ) : null}
                                            </div>
                                          </div>
                                        </td>

                                        {/* Hotel & Room */}
                                        <td className="py-2.5 px-2 min-w-[95px] max-w-[165px]">
                                          {hotelName ? (
                                            <div className="space-y-0.5 min-w-0">
                                              <div className="flex items-center gap-1 text-foreground font-semibold min-w-0">
                                                <Hotel className="size-3 text-muted-foreground shrink-0" />
                                                <span className="truncate">
                                                  {hotelName}
                                                </span>
                                              </div>
                                              {roomNum && (
                                                <span className="inline-block text-[10px] text-foreground font-mono font-bold bg-background/90 px-1.5 py-0.2 rounded border border-border/80 shadow-2xs">
                                                  <T source="Room" /> {roomNum}
                                                </span>
                                              )}
                                            </div>
                                          ) : (
                                            <span className="text-muted-foreground">
                                              —
                                            </span>
                                          )}
                                        </td>

                                        {/* Pax */}
                                        <td className="py-2.5 px-1.5 text-center whitespace-nowrap">
                                          {hasPax ? (
                                            <AppTooltip
                                              content={translateUi("{adults} Adults, {children} Children, {infants} Infants", {
                                                adults: adultCount,
                                                children: childCount,
                                                infants: infantCount,
                                              })}
                                            >
                                              <div className="inline-flex flex-col items-center justify-center space-y-0.5 cursor-default">
                                              {/* Primary Pill: Total Pax */}
                                              <span className={cn(
                                                "inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-bold text-[11px] tabular-nums border shadow-2xs",
                                                isFullyCancelled
                                                  ? "bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/20 line-through opacity-75"
                                                  : isBookingPartiallyCancelled
                                                  ? "bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/25"
                                                  : "bg-muted/80 text-foreground border-border/60"
                                              )}>
                                                <Users className="size-2.5 text-muted-foreground" />
                                                <span>
                                                  {totalTravelers} <T source="Pax" />
                                                </span>
                                              </span>

                                              {/* Modern Sub-Line: AD / CH / INF */}
                                              <span className="text-[9.5px] tabular-nums font-semibold text-muted-foreground flex items-center justify-center gap-1">
                                                {isFullyCancelled ? (
                                                  <span className="text-rose-600 dark:text-rose-400 font-bold"><T source="Cancelled" /></span>
                                                ) : (
                                                  <>
                                                    <span className="text-foreground/85 font-bold">
                                                      {adultCount} <T source="AD" />
                                                    </span>
                                                    {childCount > 0 && (
                                                      <>
                                                        <span className="opacity-30">•</span>
                                                        <span className="text-sky-700 dark:text-sky-300 font-bold">
                                                          {childCount} <T source="CH" />
                                                        </span>
                                                      </>
                                                    )}
                                                    {infantCount > 0 && (
                                                      <>
                                                        <span className="opacity-30">•</span>
                                                        <span className="text-purple-700 dark:text-purple-300 font-bold">
                                                          {infantCount} <T source="INF" />
                                                        </span>
                                                      </>
                                                    )}
                                                    {isBookingPartiallyCancelled && (
                                                      <>
                                                        <span className="opacity-30">•</span>
                                                        <span className="text-amber-700 dark:text-amber-400 font-extrabold text-[9px] uppercase tracking-wide">
                                                          <T source="Active" />
                                                        </span>
                                                      </>
                                                    )}
                                                  </>
                                                )}
                                              </span>
                                              {isBookingPartiallyCancelled && cancelledPaxBreakdown ? (
                                                <span className="inline-flex items-center gap-0.5 font-bold text-[9px] text-amber-700 dark:text-amber-400 bg-amber-500/10 px-1 py-0.2 rounded border border-amber-500/20 shadow-2xs">
                                                  −{cancelledPaxBreakdown} <T source="Cancelled" />
                                                </span>
                                              ) : null}
                                              {isBookingPartiallyCancelled && cancelledEntitlement > 0 ? (
                                                <span className="block text-[8.5px] font-mono text-muted-foreground leading-tight text-center mt-0.5">
                                                  (−{cancelledEntitlement.toFixed(2)} {selected.currencyCode} <T source="Price Reduction" />)
                                                </span>
                                              ) : null}
                                              </div>
                                            </AppTooltip>
                                          ) : (
                                            <span className="text-muted-foreground">
                                              —
                                            </span>
                                          )}
                                        </td>

                                        {/* Tour Cost */}
                                        <td className="py-2.5 px-1.5 text-end font-mono tabular-nums text-[11.5px]">
                                          {tourCharges > 0 && cancellationFee > 0 ? (
                                            <div className="space-y-0.5">
                                              <div className="font-bold text-foreground whitespace-nowrap">
                                                +{tourCharges.toFixed(2)}{" "}
                                                <span className="text-[9.5px] text-muted-foreground font-sans font-medium">{selected.currencyCode}</span>
                                              </div>
                                              <AppTooltip content={translateUi("Tour cost for active travelers plus the approved cancellation fee.")}>
                                                <div className="text-[9px] font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap cursor-help">
                                                  +{cancellationFee.toFixed(2)} <span className="opacity-70"><T source="fee" /></span>
                                                </div>
                                              </AppTooltip>
                                            </div>
                                          ) : tourCharges > 0 && hasExplicitZeroFee ? (
                                            <div className="space-y-0.5">
                                              <div className="font-bold text-foreground whitespace-nowrap">
                                                +{tourCharges.toFixed(2)}{" "}
                                                <span className="text-[9.5px] text-muted-foreground font-sans font-medium">{selected.currencyCode}</span>
                                              </div>
                                              <div className="text-[9px] font-medium text-muted-foreground whitespace-nowrap">
                                                0.00 <span className="opacity-70"><T source={feeStatus === "WAIVED" ? "Waived fee" : "fee"} /></span>
                                              </div>
                                            </div>
                                          ) : tourCharges > 0 ? (
                                            <div className="whitespace-nowrap">
                                              <span className="font-bold text-foreground">
                                                +{tourCharges.toFixed(2)}{" "}
                                                <span className="text-[9.5px] text-muted-foreground font-sans font-medium">{selected.currencyCode}</span>
                                              </span>
                                            </div>
                                          ) : cancellationFee > 0 ? (
                                            <div className="space-y-0.5">
                                              <span className="font-bold text-rose-700 dark:text-rose-400 whitespace-nowrap">
                                                +{cancellationFee.toFixed(2)}{" "}
                                                <span className="text-[9.5px] text-muted-foreground font-sans font-medium">{selected.currencyCode}</span>
                                              </span>
                                              <span className="block text-[9px] font-semibold text-rose-600/80 dark:text-rose-400/80 whitespace-nowrap">
                                                <T source="Cancellation Fee" />
                                              </span>
                                            </div>
                                          ) : hasExplicitZeroFee || isFullyCancelled ? (
                                            <div className="space-y-0.5">
                                              <span className="font-bold text-muted-foreground whitespace-nowrap">
                                                0.00{" "}
                                                <span className="text-[9.5px] text-muted-foreground font-sans font-medium">{selected.currencyCode}</span>
                                              </span>
                                              <span className="block text-[9px] font-semibold text-muted-foreground whitespace-nowrap">
                                                <T source={feeStatus === "WAIVED" ? "Waived Fee" : "Zero Policy Fee"} />
                                              </span>
                                            </div>
                                          ) : (
                                            <span className="text-muted-foreground">
                                              —
                                            </span>
                                          )}
                                        </td>

                                        {/* Extra */}
                                        <td className="py-2.5 px-1.5 text-end whitespace-nowrap font-mono tabular-nums text-[11.5px]">
                                          {finalExtra > 0 ? (
                                            <div>
                                              <span className="font-bold text-sky-700 dark:text-sky-400">
                                                +{finalExtra.toFixed(2)}{" "}
                                                <span className="text-[9.5px] text-muted-foreground font-sans font-medium">{selected.currencyCode}</span>
                                              </span>

                                            </div>
                                          ) : (
                                            <span className="text-muted-foreground">
                                              —
                                            </span>
                                          )}
                                        </td>

                                        {/* Guest USD Collected: FP Applied vs Agency Cash */}
                                        <td className="py-2.5 px-1.5 text-end whitespace-nowrap font-mono tabular-nums text-[11.5px]">
                                          {(() => {
                                            const fpAmt = Number(b?.actualFpCollectionAmount ?? 0);
                                            const partnerAmt = Number(b?.actualPartnerCollectionAmount ?? 0);
                                            if (fpAmt > 0 && partnerAmt > 0) {
                                              return (
                                                <div className="space-y-0.5">
                                                  <AppTooltip content={translateUi("Collected directly from guests by Fourth Piramida — already deducted from what your agency owes.")}>
                                                    <span className="block font-bold text-emerald-600 dark:text-emerald-400 text-[11.5px] cursor-help">
                                                      -{fpAmt.toFixed(2)} <span className="text-[9px] font-sans font-semibold opacity-90"><T source="FP Applied" /></span>
                                                    </span>
                                                  </AppTooltip>
                                                  <AppTooltip content={translateUi("Cash your agency collected directly from guests — shown for reference only and does not reduce this statement balance.")}>
                                                    <span className="block text-[10px] text-muted-foreground font-medium cursor-help">
                                                      +{partnerAmt.toFixed(2)} <span className="text-[9px] font-sans font-normal opacity-80"><T source="Office Cash (Info)" /></span>
                                                    </span>
                                                  </AppTooltip>
                                                </div>
                                              );
                                            }
                                            if (fpAmt > 0) {
                                              return (
                                                <AppTooltip content={translateUi("Collected directly from guests by Fourth Piramida — already deducted from what your agency owes.")}>
                                                  <div className="inline-flex flex-col items-end cursor-help">
                                                    <span className="font-bold px-1 py-0.5 rounded-md border whitespace-nowrap text-[11.5px] text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/20">
                                                      -{fpAmt.toFixed(2)}{" "}
                                                      <span className="text-[9.5px] font-sans font-medium">{selected.currencyCode}</span>
                                                    </span>
                                                    <span className="text-[8.5px] text-emerald-700/80 dark:text-emerald-400/80 font-sans font-semibold">
                                                      <T source="FP Applied" />
                                                    </span>
                                                  </div>
                                                </AppTooltip>
                                              );
                                            }
                                            if (partnerAmt > 0) {
                                              return (
                                                <AppTooltip content={translateUi("Cash your agency collected directly from guests — shown for reference only and does not reduce this statement balance.")}>
                                                  <div className="inline-flex flex-col items-end cursor-help">
                                                    <span className="font-semibold text-foreground/80 text-[11px]">
                                                      +{partnerAmt.toFixed(2)}{" "}
                                                      <span className="text-[9px] font-sans font-normal text-muted-foreground">{selected.currencyCode}</span>
                                                    </span>
                                                    <span className="text-[8.5px] text-muted-foreground font-sans font-medium">
                                                      <T source="Office Cash (Info)" />
                                                    </span>
                                                  </div>
                                                </AppTooltip>
                                              );
                                            }
                                            if (collectionMovement !== 0) {
                                              return (
                                                <span className={cn("font-bold px-1 py-0.5 rounded-md border whitespace-nowrap text-[11.5px]", collectionMovement > 0 ? "text-amber-700 dark:text-amber-400 bg-amber-500/10 border-amber-500/20" : "text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/20")}>
                                                  {collectionMovement > 0 ? "+" : ""}{collectionMovement.toFixed(2)}{" "}
                                                  <span className="text-[9.5px] font-sans font-medium">{selected.currencyCode}</span>
                                                </span>
                                              );
                                            }
                                            return <span className="text-muted-foreground">—</span>;
                                          })()}
                                        </td>

                                        {/* Net Amount */}
                                        <td className="py-2.5 px-1.5 text-end whitespace-nowrap font-mono tabular-nums font-bold text-[11.5px]">
                                          <span
                                            className={
                                              isCredit
                                                ? "text-emerald-600 dark:text-emerald-400"
                                                : "text-amber-600 dark:text-amber-400"
                                            }
                                          >
                                            {!isCredit && amt > 0 ? "+" : ""}
                                            {line.signedAmount}{" "}
                                            <span className="text-[9.5px] font-sans font-medium">{selected.currencyCode}</span>
                                          </span>
                                        </td>

                                        {/* Actions */}
                                        <td className="py-2 px-1 text-center whitespace-nowrap">
                                          {(() => {
                                            const rawNote = b?.notes || line.memo || "";
                                            const isAutoTourNote = /^Tour booking (for|\:)?/i.test(rawNote.trim());
                                            const cleanCustomNote = isAutoTourNote ? "" : rawNote
                                              .replace(/\|\s*Booking:\s*[0-9a-f-]{32,36}/gi, "")
                                              .replace(/Booking:\s*[0-9a-f-]{32,36}/gi, "")
                                              .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "")
                                              .trim();

                                            return (
                                              <div className="flex items-center justify-center gap-1">
                                                {cleanCustomNote ? (
                                                  <AppTooltip content={cleanCustomNote}>
                                                    <button
                                                      type="button"
                                                      onClick={() =>
                                                        setViewingNote({
                                                          tourHeadline: excursionName,
                                                          memoContent: cleanCustomNote,
                                                          reference: b?.officialReference ?? null,
                                                        })
                                                      }
                                                      className="inline-flex items-center justify-center size-7 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted bg-muted/80 border border-border/70 transition-all shadow-2xs cursor-pointer select-none"
                                                      aria-label={translateUi("View Note")}
                                                    >
                                                      <FileText className="size-3.5" />
                                                    </button>
                                                  </AppTooltip>
                                                ) : null}
                                                {(b?.id || line.bookingId) ? (
                                                  <AppTooltip content={translateUi("View booking details & guests")}>
                                                    <button
                                                      type="button"
                                                      onClick={() => setViewingBookingId(b?.id || line.bookingId!)}
                                                      className="inline-flex items-center justify-center size-7 rounded-lg text-primary hover:bg-primary/20 bg-primary/10 border border-primary/25 hover:border-primary/40 transition-all shadow-2xs cursor-pointer select-none"
                                                      aria-label={translateUi("View manifest")}
                                                    >
                                                      <Eye className="size-3.5" />
                                                    </button>
                                                  </AppTooltip>
                                                ) : null}
                                              </div>
                                            );
                                          })()}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                                <tfoot>
                                  <tr className="border-t-2 border-border/90 bg-muted/25 font-bold text-foreground">
                                    <td colSpan={3} className="py-2.5 px-2 text-start">
                                      <div className="inline-flex items-center gap-2">
                                        <span className="font-bold text-xs uppercase tracking-wider text-muted-foreground">
                                          <T source="Total Bookings" />
                                        </span>
                                        <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-full text-xs font-bold bg-primary/10 text-primary border border-primary/20 tabular-nums shadow-2xs">
                                          {statementStats?.excursionCount ?? filteredLines.length}
                                        </span>
                                      </div>
                                    </td>
                                    <td className="py-2.5 px-1 text-center whitespace-nowrap font-mono tabular-nums">
                                      <div className="inline-flex flex-col items-center justify-center space-y-0.5">
                                        <span className="font-bold text-xs text-foreground bg-background/80 px-1.5 py-0.2 rounded-md border border-border/60 shadow-2xs">
                                          {statementStats?.totalPax ?? 0} <T source="Pax" />
                                        </span>
                                        <span className="text-[9.5px] font-semibold text-muted-foreground flex items-center justify-center gap-1 pt-0.5">
                                          <span className="text-foreground/85 font-bold">
                                            {statementStats?.totalAd ?? 0} <T source="AD" />
                                          </span>
                                          {(statementStats?.totalChd ?? 0) > 0 && (
                                            <>
                                              <span className="opacity-30">•</span>
                                              <span className="text-sky-700 dark:text-sky-300 font-bold">
                                                {statementStats?.totalChd} <T source="CH" />
                                              </span>
                                            </>
                                          )}
                                          {(statementStats?.totalInf ?? 0) > 0 && (
                                            <>
                                              <span className="opacity-30">•</span>
                                              <span className="text-purple-700 dark:text-purple-300 font-bold">
                                                {statementStats?.totalInf} <T source="INF" />
                                              </span>
                                            </>
                                          )}
                                        </span>
                                      </div>
                                    </td>
                                    <td className="py-2.5 px-1.5 text-end font-mono tabular-nums font-bold text-[11.5px]">
                                      <div className="whitespace-nowrap">
                                        +{((statementStats?.totalTourCharges ?? 0) + (statementStats?.totalCancellationCharges ?? 0)).toFixed(2)}{" "}
                                        <span className="text-[9.5px] text-muted-foreground font-sans font-medium">{selected.currencyCode}</span>
                                      </div>
                                      <div className="text-[9px] font-normal text-muted-foreground pt-0.5 flex flex-wrap items-center justify-end gap-x-1 leading-tight">
                                        <span className="whitespace-nowrap">
                                          <span className="text-foreground font-semibold">+{statementStats?.totalTourCharges.toFixed(2)}</span>{" "}
                                          <span className="opacity-70 font-sans"><T source="tours" /></span>
                                        </span>
                                        <span className={cn(
                                          "whitespace-nowrap",
                                          (statementStats?.totalCancellationCharges ?? 0) > 0
                                            ? "text-rose-600 dark:text-rose-400 font-semibold"
                                            : "text-muted-foreground font-normal"
                                        )}>
                                          {(statementStats?.totalCancellationCharges ?? 0) > 0 ? "+" : ""}{(statementStats?.totalCancellationCharges ?? 0).toFixed(2)}{" "}
                                          <span className="opacity-70 font-sans"><T source="fees" /></span>
                                        </span>
                                        {Math.abs(statementStats?.ledgerAdjustmentDelta ?? 0) > 0.01 && (
                                          <AppTooltip content={translateUi("Difference between the original ledger charges saved before cancellation and the active post-cancellation total.")}>
                                            <span className="whitespace-nowrap text-amber-700 dark:text-amber-400 font-semibold cursor-help">
                                              · {(statementStats?.ledgerAdjustmentDelta ?? 0) > 0 ? "+" : ""}{(statementStats?.ledgerAdjustmentDelta ?? 0).toFixed(2)}{" "}
                                              <span className="opacity-80 font-sans"><T source="ledger adj." /></span>
                                            </span>
                                          </AppTooltip>
                                        )}
                                      </div>
                                    </td>
                                    <td className="py-2.5 px-1.5 text-end whitespace-nowrap font-mono tabular-nums font-bold text-sky-700 dark:text-sky-400 text-[11.5px]">
                                      {statementStats?.totalExtra && statementStats.totalExtra > 0 ? (
                                        <T source={"+{value0} {value1}"} values={{ value0: (statementStats.totalExtra.toFixed(2)), value1: (selected.currencyCode) }} />
                                      ) : (
                                        "—"
                                      )}
                                    </td>
                                    <td className="py-2.5 px-1.5 text-end whitespace-nowrap font-mono tabular-nums text-[11.5px]">
                                      <div className="inline-flex flex-col items-end">
                                        {(statementStats?.totalFpCashCollected ?? 0) > 0 ? (
                                          <AppTooltip content={translateUi("Collected directly from guests by Fourth Piramida — already deducted from what your agency owes.")}>
                                            <span className="font-bold text-emerald-600 dark:text-emerald-400 text-[11.5px] cursor-help">
                                              -{(statementStats?.totalFpCashCollected ?? 0).toFixed(2)}{" "}
                                              <span className="text-[9.5px] font-sans font-medium">{selected.currencyCode}</span>
                                            </span>
                                          </AppTooltip>
                                        ) : (statementStats?.totalCashCollected ?? 0) !== 0 ? (
                                          <span className={cn("font-bold text-[11.5px]", (statementStats?.totalCashCollected ?? 0) < 0 ? "text-amber-700 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400")}>
                                            {(statementStats?.totalCashCollected ?? 0) < 0 ? "+" : ""}
                                            {statementCollectionMovement(statementStats?.totalCashCollected.toFixed(2) ?? "0")}{" "}
                                            <span className="text-[9.5px] font-sans font-medium">{selected.currencyCode}</span>
                                          </span>
                                        ) : (
                                          <span className="text-muted-foreground font-medium">—</span>
                                        )}
                                        {(statementStats?.totalPartnerCashCollected ?? 0) > 0 && (
                                          <AppTooltip content={translateUi("Cash your agency collected directly from guests — shown for reference only and does not reduce this statement balance.")}>
                                            <span className="text-[9px] font-medium text-muted-foreground pt-0.5 cursor-help">
                                              +{(statementStats?.totalPartnerCashCollected ?? 0).toFixed(2)} <span className="opacity-70"><T source="agency cash" /></span>
                                            </span>
                                          </AppTooltip>
                                        )}
                                      </div>
                                    </td>
                                    <td className="py-2.5 px-1.5 text-end whitespace-nowrap font-mono tabular-nums text-[11.5px]">
                                      <div className="inline-flex flex-col items-end">
                                        <span
                                          className={cn(
                                            "inline-flex items-center px-1.5 py-0.2 rounded-lg border text-[11.5px] font-black",
                                            (statementStats?.totalBookingsNet ?? 0) < 0
                                              ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20"
                                              : (statementStats?.totalBookingsNet ?? 0) > 0
                                              ? "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20"
                                              : "bg-muted text-muted-foreground border-border"
                                          )}
                                        >
                                          {(statementStats?.totalBookingsNet ?? 0) > 0 ? "+" : ""}
                                          {(statementStats?.totalBookingsNet ?? 0).toFixed(2)}{" "}
                                          <span className="text-[9.5px] font-sans font-medium ms-0.5">{selected.currencyCode}</span>
                                        </span>
                                        <span className="text-[8.5px] text-muted-foreground font-sans font-semibold tracking-tight mt-0.5">
                                          <T source="Bookings Subtotal" />
                                        </span>
                                      </div>
                                    </td>
                                    <td className="py-2.5 px-1 text-center" />
                                  </tr>
                                  {/* Statement Balance Reconciliation Strip */}
                                  <tr className="bg-card text-xs border-t border-border/80">
                                    <td colSpan={9} className="py-3 px-3 sm:px-4">
                                      <div className="flex flex-col xl:flex-row xl:items-center gap-3 sm:gap-4">
                                        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
                                          <span className="font-bold text-xs uppercase tracking-wider text-muted-foreground flex items-center gap-1.5 shrink-0">
                                            <Scale className="size-3.5 text-primary" />
                                            <T source="Reconciliation:" />
                                            <AppTooltip content={translateUi("How Period Activity works: Bookings Net ± Bank Payments, Wallet Transfers & Adjustments = Period Activity (+ means due, − means credit).")}>
                                              <span className="inline-flex items-center text-muted-foreground/75 hover:text-foreground cursor-help">
                                                <HelpCircle className="size-3.5" />
                                              </span>
                                            </AppTooltip>
                                          </span>
                                          <AppTooltip content={translateUi("Total tours, extras, and cancellation fees minus cash collected by Fourth Piramida.")}>
                                            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-background border border-border/80 shadow-2xs font-mono text-xs cursor-help">
                                              <span className="text-[11px] font-sans font-medium text-muted-foreground">
                                                <T source="Bookings Net" />:
                                              </span>
                                              <strong className="font-bold text-foreground tabular-nums">
                                                {(statementStats?.totalBookingsNet ?? 0) >= 0 ? "+" : ""}{(statementStats?.totalBookingsNet ?? 0).toFixed(2)}{" "}
                                                <span className="text-[10px] text-muted-foreground font-sans">{selected.currencyCode}</span>
                                              </strong>
                                            </div>
                                          </AppTooltip>

                                          {(statementStats?.totalPaymentsReceived ?? 0) !== 0 && (
                                            <AppTooltip content={translateUi("Direct bank wire payments applied to this statement.")}>
                                              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-400 font-mono text-xs cursor-help">
                                                <span className="text-[11px] font-sans font-medium text-muted-foreground">
                                                  <T source="Bank Paid" />:
                                                </span>
                                                <strong className="font-bold tabular-nums">
                                                  -{(statementStats?.totalPaymentsReceived ?? 0).toFixed(2)}{" "}
                                                  <span className="text-[10px] font-sans">{selected.currencyCode}</span>
                                                </strong>
                                              </div>
                                            </AppTooltip>
                                          )}

                                          {(statementStats?.totalWalletTransfers ?? 0) !== 0 && (
                                            <AppTooltip content={translateUi("Net amount moved between this statement and the Partner Wallet.")}>
                                              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-purple-500/10 border border-purple-500/25 text-purple-700 dark:text-purple-400 font-mono text-xs cursor-help">
                                                <span className="text-[11px] font-sans font-medium text-muted-foreground">
                                                  <T source="Wallet" />:
                                                </span>
                                                <strong className="font-bold tabular-nums">
                                                  {(statementStats?.totalWalletTransfers ?? 0) > 0 ? "+" : ""}{(statementStats?.totalWalletTransfers ?? 0).toFixed(2)}{" "}
                                                  <span className="text-[10px] font-sans">{selected.currencyCode}</span>
                                                </strong>
                                              </div>
                                            </AppTooltip>
                                          )}

                                          {(statementStats?.totalAdjustments ?? 0) !== 0 && (
                                            <AppTooltip content={translateUi("Manual accounting corrections added by an administrator.")}>
                                              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-blue-500/10 border border-blue-500/25 text-blue-700 dark:text-blue-400 font-mono text-xs cursor-help">
                                                <span className="text-[11px] font-sans font-medium text-muted-foreground">
                                                  <T source="Adjustments" />:
                                                </span>
                                                <strong className="font-bold tabular-nums">
                                                  {(statementStats?.totalAdjustments ?? 0) > 0 ? "+" : ""}{(statementStats?.totalAdjustments ?? 0).toFixed(2)}{" "}
                                                  <span className="text-[10px] font-sans">{selected.currencyCode}</span>
                                                </strong>
                                              </div>
                                            </AppTooltip>
                                          )}

                                          <span className="text-muted-foreground font-bold font-mono text-sm select-none">=</span>

                                          <div
                                            className={cn(
                                              "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border shadow-2xs font-mono text-xs",
                                              (statementStats?.totalNetMovement ?? 0) > 0
                                                ? "bg-amber-500/10 border-amber-500/25 text-amber-700 dark:text-amber-400"
                                                : (statementStats?.totalNetMovement ?? 0) < 0
                                                ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-400"
                                                : "bg-background border-border/80 text-muted-foreground"
                                            )}
                                          >
                                            <span className="text-[11px] font-sans font-medium text-muted-foreground">
                                              <T source="Period Activity" />:
                                            </span>
                                            <strong className="font-bold tabular-nums">
                                              {(statementStats?.totalNetMovement ?? 0) > 0 ? "+" : ""}{(statementStats?.totalNetMovement ?? 0).toFixed(2)}{" "}
                                              <span className="text-[10px] font-sans font-medium">{selected.currencyCode}</span>
                                            </strong>
                                            <span
                                              className={cn(
                                                "inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-sans font-semibold tracking-tight",
                                                (statementStats?.totalNetMovement ?? 0) > 0
                                                  ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                                                  : (statementStats?.totalNetMovement ?? 0) < 0
                                                  ? "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300"
                                                  : "bg-muted text-muted-foreground"
                                              )}
                                            >
                                              {(statementStats?.totalNetMovement ?? 0) > 0 ? (
                                                <>
                                                  <ArrowUpRight className="size-3 shrink-0" />
                                                  <T source="Amount Due" />
                                                </>
                                              ) : (statementStats?.totalNetMovement ?? 0) < 0 ? (
                                                <>
                                                  <ArrowDownLeft className="size-3 shrink-0" />
                                                  <T source="Credit Balance" />
                                                </>
                                              ) : (
                                                <>
                                                  <CheckCircle2 className="size-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                                  <T source="Fully Settled" />
                                                </>
                                              )}
                                            </span>
                                          </div>
                                        </div>


                                      </div>
                                    </td>
                                  </tr>
                                </tfoot>
                              </table>
                            </div>

                            {/* Mobile Card Flow View (< md) */}
                            <div className="space-y-3 md:hidden">
                              {filteredLines.map((line) => {
                                const b = line.booking;
                                const amt = Number(line.signedAmount) || 0;
                                const tourDate = b?.serviceDate || line.postedAt.slice(0, 10);
                                const excursionName = b?.product?.name || line.memo || line.type;
                                const hotelName = b?.pickupHotelName;
                                const roomNum = b?.roomNumber;
                                const adultCount = b?.adultCount ?? 0;
                                const childCount = b?.childCount ?? 0;
                                const infantCount = b?.infantCount ?? 0;
                                const totalTravelers = adultCount + childCount + infantCount;
                                const isBookingPartiallyCancelled = Boolean(
                                  (b as any)?.isPartiallyCancelled ||
                                  (Number((b as any)?.cancelledEntitlementAmount ?? 0) > 0 && !["CANCELLED", "NO_SHOW"].includes((b as any)?.exceptionStatus ?? ""))
                                );
                                const rawLineFee = Number((line as any).cancellationChargeAmount ?? 0);
                                const rawSnapFee = (b as any)?.cancellationFee != null ? Number((b as any).cancellationFee) : null;
                                const cancellationFee = rawLineFee > 0 ? rawLineFee : (rawSnapFee != null && rawSnapFee > 0 ? rawSnapFee : 0);
                                const hasExplicitZeroFee = (rawLineFee === 0 && rawSnapFee === 0) || (b as any)?.cancellationFee === "0.00";
                                const feeStatus = (b as any)?.cancellationFeeStatus;
                                const cancelledEntitlement = (b as any)?.cancelledEntitlementAmount ? Number((b as any).cancelledEntitlementAmount) : 0;
                                const parts = statementChargeParts(line.bookingChargeAmount ?? "0.00", selected.currencyCode, {
                                  ...b,
                                  isPartiallyCancelled: isBookingPartiallyCancelled,
                                });
                                const activeTourCost = (b as any)?.activeTourCost != null ? Number((b as any).activeTourCost) : null;
                                const tourCharges = isBookingPartiallyCancelled && activeTourCost != null ? activeTourCost : Number(parts.tour) > 0 ? Number(parts.tour) : (b?.tourCost != null && Number(b.tourCost) > 0 ? Number(b.tourCost) : 0);
                                const hasCancellationLine = Boolean((line as any).hasCancellationCharge || cancellationFee > 0);
                                const isFullyCancelled = Boolean(
                                  !isBookingPartiallyCancelled &&
                                  ((line as any).isCancelled || hasCancellationLine || (b as any)?.status === "CANCELLED" || (b as any)?.exceptionStatus === "CANCELLED") &&
                                  tourCharges === 0
                                );
                                const finalExtra = Number(parts.extra) > 0 ? Number(parts.extra) : (b?.extraCost != null && Number(b.extraCost) > 0 ? Number(b.extraCost) : 0);
                                const fpAmt = Number(b?.actualFpCollectionAmount ?? 0);
                                const isWalletTransfer = line.type === "MONTHLY_WALLET_TRANSFER" || line.type.includes("WALLET");

                                return (
                                  <div
                                    key={line.id}
                                    className="rounded-2xl border border-border/80 bg-card p-4 space-y-3 shadow-2xs hover:border-primary/40 transition-all"
                                  >
                                    {/* Header: Date, Time slot & Booking Ref */}
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="font-bold text-xs text-foreground">
                                          <bdi dir="ltr">{formatShortDate(tourDate)}</bdi>
                                        </span>
                                        {b?.departureLocalTime && (
                                          <span className="inline-flex items-center gap-1 rounded bg-muted/60 border border-border/50 px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground">
                                            <Clock className="size-2.5 text-primary" />
                                            <span>{format24HourTime(b.departureLocalTime)}</span>
                                          </span>
                                        )}
                                        {b?.officialReference && (
                                          <span className="font-mono text-[10px] font-bold text-primary bg-primary/10 px-1.5 py-0.5 rounded border border-primary/20">
                                            {b.officialReference}
                                          </span>
                                        )}
                                      </div>
                                      {(b?.id || line.bookingId) && (
                                        <AppTooltip content={translateUi("View booking details & guests")}>
                                          <button
                                            type="button"
                                            onClick={() => setViewingBookingId(b?.id || line.bookingId!)}
                                            className="inline-flex items-center justify-center size-7 rounded-lg text-primary hover:bg-primary/20 bg-primary/10 border border-primary/25 transition cursor-pointer shrink-0"
                                            aria-label={translateUi("View booking details")}
                                          >
                                            <Eye className="size-3.5" />
                                          </button>
                                        </AppTooltip>
                                      )}
                                    </div>

                                    {/* Excursion Name & Badges */}
                                    <div>
                                      {(b?.id || line.bookingId) ? (
                                        <button
                                          type="button"
                                          onClick={() => setViewingBookingId(b?.id || line.bookingId!)}
                                          className="font-bold text-xs sm:text-sm text-foreground text-start hover:text-primary transition cursor-pointer hover:underline block leading-snug line-clamp-2"
                                        >
                                          {excursionName}
                                        </button>
                                      ) : (
                                        <p className="font-bold text-xs sm:text-sm text-foreground leading-snug line-clamp-2">
                                          {excursionName}
                                        </p>
                                      )}

                                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                                        {hotelName && (
                                          <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground bg-muted/50 px-1.5 py-0.5 rounded border border-border/50">
                                            <Hotel className="size-2.5 text-muted-foreground" />
                                            <span className="truncate max-w-[130px]">{hotelName}</span>
                                            {roomNum && <span className="font-mono font-bold text-foreground"><T source="Room {number}" values={{ number: roomNum }} /></span>}
                                          </span>
                                        )}
                                        {totalTravelers > 0 && (
                                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-muted-foreground bg-muted/50 px-1.5 py-0.5 rounded border border-border/50">
                                            <Users className="size-2.5 text-muted-foreground" />
                                            <span>{totalTravelers} <T source="Pax" /></span>
                                          </span>
                                        )}
                                        {isWalletTransfer && (
                                          <span className="text-[10px] font-bold text-blue-700 dark:text-blue-400 bg-blue-500/10 px-1.5 py-0.5 rounded border border-blue-500/25">
                                            <T source="Wallet Transfer" />
                                          </span>
                                        )}
                                        {isBookingPartiallyCancelled && (
                                          <span className="text-[10px] font-bold text-amber-700 dark:text-amber-400 bg-amber-500/10 px-1.5 py-0.5 rounded border border-amber-500/25">
                                            <T source="Partial Cancel" />
                                          </span>
                                        )}
                                        {isBookingPartiallyCancelled && cancelledEntitlement > 0 && (
                                          <span className="text-[9px] font-mono text-muted-foreground">
                                            (−{cancelledEntitlement.toFixed(2)} {selected.currencyCode} <T source="Price Reduction" />)
                                          </span>
                                        )}
                                        {isFullyCancelled && (
                                          <span className="text-[10px] font-bold text-rose-700 dark:text-rose-400 bg-rose-500/10 px-1.5 py-0.5 rounded border border-rose-500/25">
                                            <T source="Cancelled" />
                                          </span>
                                        )}
                                      </div>
                                    </div>

                                    {/* 4-Item Financial Breakdown Grid */}
                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-border/60 text-xs font-mono">
                                      <div className="bg-muted/30 p-2 rounded-xl border border-border/40">
                                        <span className="text-[9.5px] font-sans font-medium text-muted-foreground block"><T source="Tour Cost" /></span>
                                        <span className="font-bold text-foreground">
                                          {tourCharges > 0 ? (
                                            <>
                                              +{tourCharges.toFixed(2)}
                                              {cancellationFee > 0 && (
                                                <span className="block text-[9px] font-medium text-amber-700 dark:text-amber-400">
                                                  +{cancellationFee.toFixed(2)} <T source="fee" />
                                                </span>
                                              )}
                                              {hasExplicitZeroFee && cancellationFee === 0 && (
                                                <span className="block text-[8.5px] font-medium text-muted-foreground">
                                                  0.00 <T source={feeStatus === "WAIVED" ? "Waived fee" : "fee"} />
                                                </span>
                                              )}
                                            </>
                                          ) : cancellationFee > 0 ? (
                                            <span className="text-rose-700 dark:text-rose-400">
                                              +{cancellationFee.toFixed(2)}
                                              <span className="block text-[8.5px] font-semibold"><T source="Cancellation Fee" /></span>
                                            </span>
                                          ) : hasExplicitZeroFee || isFullyCancelled ? (
                                            <span className="text-muted-foreground">
                                              0.00
                                              <span className="block text-[8.5px] font-medium"><T source={feeStatus === "WAIVED" ? "Waived Fee" : "Zero Policy Fee"} /></span>
                                            </span>
                                          ) : "—"}
                                        </span>
                                      </div>
                                      <div className="bg-muted/30 p-2 rounded-xl border border-border/40">
                                        <span className="text-[9.5px] font-sans font-medium text-muted-foreground block"><T source="Extras" /></span>
                                        <span className="font-bold text-sky-700 dark:text-sky-400">
                                          {finalExtra > 0 ? <T source={"+{value0}"} values={{ value0: (finalExtra.toFixed(2)) }} /> : "—"}
                                        </span>
                                      </div>
                                      <div className="bg-muted/30 p-2 rounded-xl border border-border/40">
                                        <span className="text-[9.5px] font-sans font-medium text-muted-foreground block"><T source="Collections" /></span>
                                        <span className="font-bold text-emerald-600 dark:text-emerald-400">
                                          {fpAmt > 0 ? <T source={"-{value0}"} values={{ value0: (fpAmt.toFixed(2)) }} /> : "—"}
                                        </span>
                                      </div>
                                      <div className="bg-primary/5 p-2 rounded-xl border border-primary/20">
                                        <span className="text-[9.5px] font-sans font-bold text-primary block"><T source="Net Total" /></span>
                                        <span className={cn("font-black", amt >= 0 ? "text-amber-700 dark:text-amber-400" : "text-emerald-700 dark:text-emerald-400")}>
                                          {amt >= 0 ? "+" : ""}{amt.toFixed(2)} {selected.currencyCode}
                                        </span>
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </>
                        )}

                          {mode === "partner" &&
                            selected.status === "AWAITING_PARTNER_REVIEW" && (
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-2xl border border-border/80 bg-muted/20">
                                <div className="space-y-0.5">
                                  <p className="text-xs font-bold text-foreground">
                                    <T source={"Finished reviewing bookings?"} />
                                  </p>
                                  <p className="text-[11px] text-muted-foreground">
                                    <T
                                      source={
                                        "Accept to finalize the statement or dispute if any line item needs adjustment."
                                      }
                                    />
                                  </p>
                                </div>
                                <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
                                  <Button
                                    permission="statements.respond"
                                    type="button"
                                    size="sm"
                                    onClick={() => {
                                      setActionTarget("ACCEPT");
                                      setNote("");
                                    }}
                                    className="gap-1.5 h-8 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl shadow-xs"
                                  >
                                    <CheckCircle2 className="size-3.5" />
                                    <span>
                                      <T source={"Accept Statement"} />
                                    </span>
                                  </Button>
                                  <Button
                                    permission="statements.respond"
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => {
                                      setActionTarget("DISPUTE");
                                      setNote("");
                                    }}
                                    className="gap-1.5 h-8 text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-500/10 border-rose-500/20 rounded-xl"
                                  >
                                    <AlertTriangle className="size-3.5" />
                                    <span>
                                      <T source={"Dispute Statement"} />
                                    </span>
                                  </Button>
                                </div>
                              </div>
                            )}

                          {mode === "partner" &&
                            selected.status === "RESOLVED" && (
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-2xl border border-blue-500/30 bg-blue-500/10">
                                <div className="space-y-0.5">
                                  <p className="text-xs font-bold text-foreground flex items-center gap-1.5">
                                    <Scale className="size-3.5 text-blue-600 dark:text-blue-400" />
                                    <T source={"Dispute Resolution Provided"} />
                                  </p>
                                  <p className="text-[11px] text-muted-foreground">
                                    <T
                                      source={
                                        "Fourth Piramida reviewed and resolved your dispute. Accept to finalize this statement, or escalate an appeal to executive management."
                                      }
                                    />
                                  </p>
                                </div>
                                <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
                                  <Button
                                    permission="statements.respond"
                                    type="button"
                                    size="sm"
                                    onClick={() => {
                                      setActionTarget("ACCEPT");
                                      setNote("");
                                    }}
                                    className="gap-1.5 h-8 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl shadow-xs"
                                  >
                                    <CheckCircle2 className="size-3.5" />
                                    <span>
                                      <T source={"Accept Statement"} />
                                    </span>
                                  </Button>
                                  <Link
                                    href={`/partner/disputes?targetType=STATEMENT&targetId=${encodeURIComponent(selected.id)}&partnerId=${encodeURIComponent(selected.partnerCompanyId)}&appeal=true`}
                                    className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold text-amber-700 dark:text-amber-400 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 rounded-xl transition-colors"
                                  >
                                    <Scale className="size-3.5" />
                                    <span>
                                      <T source={"Escalate Appeal"} />
                                    </span>
                                    <ExternalLink className="size-3 opacity-70" />
                                  </Link>
                                </div>
                              </div>
                            )}
                        </div>
                      )}

                      {/* Sub-Tab 2: Technical Double-Entry Accounting Ledger */}
                      {/* Sub-Tab: Transfers to Wallet (Dedicated Clean Card & Table) */}
                      {detailTab === "wallet" && (
                        <div className="space-y-4">
                          {/* Top Info Bar */}
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-muted-foreground px-1 py-0.5">
                            <span className="flex items-center gap-1.5">
                              <Wallet className="size-3.5 text-muted-foreground/70 shrink-0" />
                              <T source="Transfers between Partner Wallet and monthly statement." />
                            </span>
                            {walletBreakdown.net !== 0 && (
                              <div className="flex items-center gap-2 font-mono text-xs">
                                <span className="text-muted-foreground text-[11px] font-sans"><T source="Net Wallet Activity:" /></span>
                                <span className={cn(
                                  "px-2 py-0.5 rounded-md border font-bold tabular-nums",
                                  walletBreakdown.net >= 0
                                    ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20"
                                    : "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20"
                                )}>
                                  {walletBreakdown.net >= 0 ? "+" : ""}{walletBreakdown.net.toFixed(2)} {selected.currencyCode}
                                </span>
                              </div>
                            )}
                          </div>

                          {/* Search bar & Filter Chips toolbar */}
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-2 rounded-xl border border-border/80 bg-muted/20">
                            <div className="relative flex-1">
                              <Search className="absolute start-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
                              <SearchInput
                                value={walletSearch}
                                onValueChange={setWalletSearch}
                                placeholder={translateUi("Filter transfers by ref, excursion, room…")}
                                className="ps-8 pe-8 h-8 text-xs bg-background"
                              />
                              {walletSearch && (
                                <button
                                  type="button"
                                  onClick={() => setWalletSearch("")}
                                  className="absolute end-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                                >
                                  <X className="size-3" />
                                </button>
                              )}
                            </div>

                            {/* Clean, Non-noisy Filter Chips */}
                            <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                              <button
                                type="button"
                                onClick={() => setWalletTypeFilter("ALL")}
                                className={cn(
                                  "px-2.5 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer whitespace-nowrap",
                                  walletTypeFilter === "ALL"
                                    ? "fp-selected-control shadow-xs"
                                    : "bg-background text-muted-foreground hover:text-foreground border border-border/60"
                                )}
                              >
                                <T source="All" />
                              </button>

                              {walletBreakdown.credits > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setWalletTypeFilter("CREDITS")}
                                  className={cn(
                                    "px-2.5 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer whitespace-nowrap inline-flex items-center gap-1",
                                    walletTypeFilter === "CREDITS"
                                      ? "bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border border-emerald-500/40 shadow-xs font-bold"
                                      : "bg-background text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 border border-border/60"
                                  )}
                                >
                                  <TrendingUp className="size-3 text-emerald-600 dark:text-emerald-400" />
                                  <T source="Earnings & Profits" />
                                  <span className="ms-1 font-mono text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                                    (+{walletBreakdown.credits.toFixed(2)})
                                  </span>
                                </button>
                              )}

                              {walletBreakdown.debts > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setWalletTypeFilter("DEBTS")}
                                  className={cn(
                                    "px-2.5 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer whitespace-nowrap inline-flex items-center gap-1",
                                    walletTypeFilter === "DEBTS"
                                      ? "bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/40 shadow-xs font-bold"
                                      : "bg-background text-amber-700 dark:text-amber-400 hover:text-amber-800 border border-border/60"
                                  )}
                                >
                                  <TrendingDown className="size-3 text-amber-600 dark:text-amber-400" />
                                  <T source="Debts Cleared" />
                                  <span className="ms-1 font-mono text-[10px] font-bold text-amber-700 dark:text-amber-400">
                                    (-{walletBreakdown.debts.toFixed(2)})
                                  </span>
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Detailed Transactions Table */}
                          {isLinesLoading ? (
                            <WalletTableSkeleton />
                          ) : filteredWalletLines.length === 0 ? (
                            <div className="p-8 text-center border rounded-2xl border-dashed text-xs text-muted-foreground">
                              {walletTypeFilter === "CREDITS" ? (
                                <T source="No tour profit earnings or credit transfers found." />
                              ) : walletTypeFilter === "DEBTS" ? (
                                <T source="No debt clearing transfers found." />
                              ) : (
                                <T source="No wallet transfer records found matching your search." />
                              )}
                            </div>
                          ) : (
                            <div className="overflow-y-auto overflow-x-auto min-h-[580px] max-h-[76vh] rounded-2xl border border-border shadow-2xs bg-card [scrollbar-width:thin]">
                              <table className="w-full text-start text-xs border-separate border-spacing-0">
                                <thead className="sticky top-0 z-30 select-none bg-card/95 backdrop-blur-xs shadow-xs">
                                  <tr className="border-b border-border/80">
                                    <th scope="col" className="sticky top-0 z-30 w-[108px] py-2.5 px-2.5 text-start whitespace-nowrap font-bold text-muted-foreground border-b border-border/80 bg-card/95 shadow-xs first:rounded-tl-2xl">
                                      <T source={"Date"} />
                                    </th>
                                    <th scope="col" className="sticky top-0 z-30 w-[135px] py-2.5 px-2.5 text-start font-bold text-muted-foreground border-b border-border/80 bg-card/95 shadow-xs">
                                      <T source={"Booking Ref"} />
                                    </th>
                                    <th scope="col" className="sticky top-0 z-30 min-w-[140px] py-2.5 px-2.5 text-start font-bold text-muted-foreground border-b border-border/80 bg-card/95 shadow-xs">
                                      <T source={"Excursion / Description"} />
                                    </th>
                                    <th scope="col" className="sticky top-0 z-30 min-w-[110px] max-w-[165px] py-2.5 px-2.5 text-start font-bold text-muted-foreground border-b border-border/80 bg-card/95 shadow-xs">
                                      <T source={"Hotel & Room"} />
                                    </th>
                                    <th scope="col" className="sticky top-0 z-30 w-[115px] py-2.5 px-2.5 text-end whitespace-nowrap font-bold text-muted-foreground border-b border-border/80 bg-card/95 shadow-xs">
                                      <T source={"Transferred Amount"} />
                                    </th>
                                    <th scope="col" className="sticky top-0 z-30 w-[52px] py-2.5 px-1.5 text-center font-bold text-muted-foreground border-b border-border/80 bg-card/95 shadow-xs last:rounded-tr-2xl">
                                      <T source={"Actions"} />
                                    </th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-border/60">
                                  {filteredWalletLines.map((line) => {
                                    const b = line.booking;
                                    const dateStr = b?.serviceDate || line.postedAt.slice(0, 10);
                                    const meta = getWalletLineMeta(line);
                                    const tourName = b?.product?.name || line.memo || translateUi(meta.title);
                                    const hotelName = b?.pickupHotelName;
                                    const roomNum = b?.roomNumber;
                                    const targetBookingId = b?.id || line.bookingId || (() => {
                                      const ref = b?.officialReference || (line.memo && line.memo.match(/DM-\d{6}-\d{2}-\d{4}/)?.[0]);
                                      if (!ref) return null;
                                      const match = selected?.lines.find((l) => l.booking?.officialReference === ref || l.memo?.includes(ref));
                                      return match?.booking?.id || match?.bookingId || null;
                                    })();

                                    return (
                                      <tr key={line.id} className="hover:bg-muted/30 transition group">
                                        <td className="py-2.5 px-3 whitespace-nowrap font-medium text-foreground">
                                          <div><bdi dir="ltr">{formatShortDate(dateStr)}</bdi></div>
                                          {b?.departureLocalTime && (
                                            <div className="text-[10px] text-muted-foreground font-mono mt-0.5">
                                              {format24HourTime(b.departureLocalTime)}
                                            </div>
                                          )}
                                        </td>
                                        <td className="py-2.5 px-3 whitespace-nowrap font-mono text-xs">
                                          {b?.officialReference ? (
                                            <div className="flex items-center gap-1">
                                              {targetBookingId ? (
                                                <AppTooltip content={translateUi("View booking details & guests")}>
                                                  <button
                                                    type="button"
                                                    onClick={() => setViewingBookingId(targetBookingId)}
                                                    className="inline-flex items-center font-bold text-primary bg-primary/10 hover:bg-primary/20 px-1.5 py-0.2 rounded border border-primary/20 hover:border-primary/40 transition cursor-pointer"
                                                  >
                                                    {b.officialReference}
                                                  </button>
                                                </AppTooltip>
                                              ) : (
                                                <span className="inline-flex items-center font-bold text-primary bg-primary/10 px-1.5 py-0.2 rounded border border-primary/20">
                                                  {b.officialReference}
                                                </span>
                                              )}
                                              <AppTooltip content={translateUi("Copy booking reference")}>
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    void navigator.clipboard.writeText(b.officialReference!);
                                                    toast.success(translateUi("Reference copied"));
                                                  }}
                                                  className="text-muted-foreground hover:text-foreground cursor-pointer p-0.5"
                                                  aria-label={translateUi("Copy booking reference")}
                                                >
                                                  <Copy className="size-2.5" />
                                                </button>
                                              </AppTooltip>
                                            </div>
                                          ) : (
                                            <span className="text-muted-foreground">—</span>
                                          )}
                                        </td>
                                        <td className="py-2.5 px-2.5 min-w-[140px]">
                                          {targetBookingId ? (
                                            <button
                                              type="button"
                                              onClick={() => setViewingBookingId(targetBookingId)}
                                              className="font-semibold text-foreground text-start hover:text-primary transition cursor-pointer hover:underline block leading-snug line-clamp-1"
                                            >
                                              {tourName}
                                            </button>
                                          ) : (
                                            <div className="font-semibold text-foreground line-clamp-1">{tourName}</div>
                                          )}
                                          <div className="flex items-center gap-1.5 mt-0.5">
                                            <Badge variant="outline" className={cn("text-[9.5px] font-bold px-1.5 py-0", meta.badgeClass)}>
                                              <T source={meta.badge} />
                                            </Badge>
                                            <span className="text-[10px] text-muted-foreground font-normal">
                                              <T source={meta.description} />
                                            </span>
                                          </div>
                                        </td>
                                        <td className="py-2.5 px-2.5 min-w-[110px] max-w-[165px]">
                                          {hotelName ? (
                                            <div className="space-y-0.5 min-w-0">
                                              <div className="font-medium text-foreground text-xs truncate">
                                                {hotelName}
                                              </div>
                                              {roomNum && (
                                                <span className="inline-block text-[10px] font-mono font-bold bg-background px-1.5 py-0.2 rounded border border-border/80">
                                                  <T source="Room" /> {roomNum}
                                                </span>
                                              )}
                                            </div>
                                          ) : (
                                            <span className="text-muted-foreground">—</span>
                                          )}
                                        </td>
                                        <td className="py-2.5 px-3 text-end whitespace-nowrap font-mono font-bold text-xs">
                                          <span className={meta.amountClass}>
                                            {meta.formattedAmount}{" "}
                                            <span className="text-[10px] font-sans font-medium text-muted-foreground">{selected.currencyCode}</span>
                                          </span>
                                        </td>
                                        <td className="py-2.5 px-1.5 text-center">
                                          {targetBookingId ? (
                                            <AppTooltip content={translateUi("View booking details & guests")}>
                                              <button
                                                type="button"
                                                onClick={() => setViewingBookingId(targetBookingId)}
                                                className="inline-flex items-center justify-center size-7 rounded-lg text-primary hover:bg-primary/20 bg-primary/10 border border-primary/25 hover:border-primary/40 transition-all shadow-2xs cursor-pointer select-none"
                                                aria-label={translateUi("View booking details")}
                                              >
                                                <Eye className="size-3.5" />
                                              </button>
                                            </AppTooltip>
                                          ) : (
                                            <span className="text-muted-foreground/30 text-xs select-none">—</span>
                                          )}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                                <tfoot>
                                  <tr className="bg-muted/40 font-bold border-t-2 border-border">
                                    <td colSpan={4} className="py-3 px-3 text-start text-xs text-foreground">
                                      {walletTypeFilter === "CREDITS" ? (
                                        <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                                          <TrendingUp className="size-3.5" />
                                          <T source="Total Earnings & Profits" /> ({filteredWalletLines.length}{" "}
                                          <T source="movements" />)
                                        </span>
                                      ) : walletTypeFilter === "DEBTS" ? (
                                        <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-400">
                                          <TrendingDown className="size-3.5" />
                                          <T source="Total Debts Cleared" /> ({filteredWalletLines.length}{" "}
                                          <T source="movements" />)
                                        </span>
                                      ) : (
                                        <span>
                                          <T source="Total Wallet Movements" /> ({filteredWalletLines.length}{" "}
                                          <T source="movements" />)
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-3 px-3 text-end whitespace-nowrap font-mono font-black text-xs">
                                      <span className={cn(filteredWalletTotal >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400")}>
                                        {filteredWalletTotal >= 0 ? "+" : ""}{filteredWalletTotal.toFixed(2)}{" "}
                                        <span className="text-[10px] font-sans font-medium text-muted-foreground">{selected.currencyCode}</span>
                                      </span>
                                    </td>
                                    <td className="py-3 px-1.5 text-center" />
                                  </tr>
                                </tfoot>
                              </table>
                            </div>
                          )}
                        </div>
                      )}

                      {["excursions", "wallet"].includes(detailTab) && selected.linePage && (
                        <Pagination navigation={linePagination} nextCursor={selected.linePage.nextPage ? String(selected.linePage.nextPage) : null}
                          count={selected.lines.length} total={selected.linePage.total} busy={linePageBusy} pageSizes={[25, 50, 100]} />
                      )}

                      {/* Sub-Tab 3: Events Timeline */}
                      {detailTab === "events" && (
                        <div className="space-y-4">
                          {busy ? (
                            <EventsTimelineSkeleton />
                          ) : selected.events.length === 0 ? (
                            <div className="p-8 text-center border rounded-2xl border-dashed text-xs text-muted-foreground">
                              <T
                                source={
                                  "No workflow review events recorded yet."
                                }
                              />
                            </div>
                          ) : (
                            <div className="relative ps-6 space-y-4 before:absolute before:start-2.5 before:top-3 before:bottom-3 before:w-0.5 before:bg-border/80">
                              {selected.events.map((event) => {
                                const actionNorm = event.action.toUpperCase();
                                const isDispute = actionNorm.includes("DISPUT");
                                const isAccept = actionNorm.includes("ACCEPT");
                                const isResolve = actionNorm.includes("RESOLV");
                                const isIssue = actionNorm.includes("ISSUE");
                                const isVoid = actionNorm.includes("VOID");

                                const nodeColor = isDispute
                                  ? "bg-rose-500/10 text-rose-600 border-rose-500/30"
                                  : isAccept || isResolve
                                  ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/30"
                                  : isIssue
                                  ? "bg-purple-500/10 text-purple-600 border-purple-500/30"
                                  : isVoid
                                  ? "bg-muted text-muted-foreground border-border"
                                  : "bg-primary/10 text-primary border-primary/30";

                                const ActionIcon = isDispute
                                  ? AlertTriangle
                                  : isAccept
                                  ? CheckCircle2
                                  : isResolve
                                  ? ShieldCheck
                                  : isIssue
                                  ? Send
                                  : isVoid
                                  ? XCircle
                                  : FileEdit;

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
                                    <div className="p-4 rounded-2xl border border-border/80 bg-card space-y-2 text-xs shadow-2xs transition group-hover:border-primary/40">
                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div className="flex items-center gap-2">
                                          <span className="font-bold text-foreground text-sm">
                                            {localizedCode(event.action, translateUi)}
                                          </span>
                                          <span
                                            className={cn(
                                              "text-[10px] font-bold px-2 py-0.2 rounded-full uppercase tracking-wider",
                                              nodeColor
                                            )}
                                          >
                                            <T source={event.action} />
                                          </span>
                                        </div>
                                        <span className="text-[11px] font-mono text-muted-foreground flex items-center gap-1">
                                          <Clock className="size-3 text-muted-foreground/70" />
                                          <span>{formatDateTime(event.createdAt)}</span>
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
                                            <span className="inline-block text-[10px] font-mono font-semibold px-1.5 py-0.2 rounded bg-muted text-muted-foreground border border-border/60">
                                              {event.actor.role}
                                            </span>
                                          )}
                                        </p>
                                      </div>

                                      {event.note && (
                                        <div className="mt-2 p-2.5 rounded-xl bg-muted/30 border border-border/60 text-foreground font-medium text-xs leading-relaxed italic">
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

                      {/* Sub-Tab 4: Contextual Messages */}
                      {detailTab === "messages" && (
                        <div className="rounded-2xl border border-border/80 bg-card p-4 sm:p-5 shadow-2xs">
                          <BusinessMessagePanel
                            key={selected.id}
                            mode={mode}
                            statementId={selected.id}
                            highlightMessageId={
                              searchParams.get("messageId") ?? undefined
                            }
                          />
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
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
                        { id: "ALL", label: "All", count: Object.values(statusCounts).reduce((s, c) => s + c, 0) },
                        { id: "AWAITING_PARTNER_REVIEW", label: "Review", count: statusCounts["AWAITING_PARTNER_REVIEW"] ?? 0 },
                        { id: "PREPARED", label: "Prepared", count: statusCounts["PREPARED"] ?? 0 },
                        { id: "CLOSED", label: "Closed", count: statusCounts["CLOSED"] ?? 0 },
                        { id: "DISPUTED", label: "Disputed", count: statusCounts["DISPUTED"] ?? 0 },
                        { id: "VOIDED", label: "Voided", count: statusCounts["VOIDED"] ?? 0 },
                      ].map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          data-tab-id={item.id}
                          onClick={() => setStatusFilter(item.id)}
                          className={cn(
                            "shrink-0 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5",
                            statusFilter === item.id
                              ? "text-primary-foreground font-bold"
                              : "text-muted-foreground hover:text-foreground"
                          )}
                        >
                          {item.id === "ALL" ? (
                            <T source={"All"} />
                          ) : item.id === "AWAITING_PARTNER_REVIEW" ? (
                            <T source={"Review"} />
                          ) : (
                            <LocalizedCode value={item.id as StatementStatus} />
                          )}
                          <span
                            className={cn(
                              "shrink-0 text-[10px] font-bold px-1.5 py-0.2 rounded-full tabular-nums",
                              statusFilter === item.id
                                ? "bg-primary-foreground/20 text-primary-foreground"
                                : item.id === "AWAITING_PARTNER_REVIEW" && item.count > 0
                                ? "bg-amber-500/20 text-amber-700 dark:text-amber-400"
                                : "bg-muted text-muted-foreground"
                            )}
                          >
                            {item.count}
                          </span>
                        </button>
                      ))}
                    </AnimatedTabs>
                  </div>
                </div>

                  {/* Search Input */}
                  <div className="relative w-full sm:w-64">
                    <Search className="absolute start-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
                    <SearchInput
                      value={statementSearch}
                      resetKey={searchReset}
                      onValueChange={setStatementSearch}
                      placeholder={translateUi("Search by currency, dates...")}
                      className="ps-8 h-8.5 text-xs bg-background rounded-xl"
                    />
                    {statementSearch && (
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
                  action={{ label: <T source="Retry statement data" />, onClick: () => setListRevision(value => value + 1) }}>
                  {filteredStatements.length > 0 && <T source="Showing the last loaded results." />}
                </FormAlert>}
                {(listLoading || loadedListUrl !== activeListUrl.current) && !listError && filteredStatements.length === 0 ? (
                  <StatementsTableSkeleton mode={mode} />
                ) : filteredStatements.length === 0 ? (
                  !listError && <div className="p-12 text-center space-y-3">
                    <div className="grid size-12 place-items-center rounded-2xl bg-muted/50 text-muted-foreground mx-auto">
                      <FileText className="size-6" />
                    </div>
                    <p className="text-xs text-muted-foreground font-medium">
                      <T source={"No statements found matching the criteria."} />
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Desktop Table View (>= md) */}
                    <div className="hidden md:block overflow-auto max-h-[72vh] rounded-b-2xl bg-card [scrollbar-width:thin]">
                      <table className="w-full text-xs text-start border-separate border-spacing-0">
                        <thead className="sticky top-0 z-20 select-none bg-card">
                          <tr className="border-b border-border/70">
                            <th scope="col" className="sticky top-0 z-20 py-3.5 px-4 text-start font-bold uppercase tracking-wider text-[11px] text-muted-foreground border-b border-border/80 bg-card shadow-xs first:rounded-tl-none">
                              <T source={"Dates"} />
                            </th>
                            {mode === "platform" && (
                              <th scope="col" className="sticky top-0 z-20 py-3.5 px-4 text-start font-bold uppercase tracking-wider text-[11px] text-muted-foreground border-b border-border/80 bg-card shadow-xs">
                                <T source={"Partner"} />
                              </th>
                            )}
                            <th scope="col" className="sticky top-0 z-20 py-3.5 px-4 text-start font-bold uppercase tracking-wider text-[11px] text-muted-foreground border-b border-border/80 bg-card shadow-xs">
                              <T source={"Currency"} />
                            </th>
                            <th scope="col" className="sticky top-0 z-20 py-3.5 px-4 text-end font-bold uppercase tracking-wider text-[11px] text-muted-foreground border-b border-border/80 bg-card shadow-xs">
                              <T source={"Closing Balance"} />
                            </th>
                            <th scope="col" className="sticky top-0 z-20 py-3.5 px-4 text-center font-bold uppercase tracking-wider text-[11px] text-muted-foreground border-b border-border/80 bg-card shadow-xs">
                              <T source={"Status"} />
                            </th>
                            <th scope="col" className="sticky top-0 z-20 py-3.5 px-4 text-end font-bold uppercase tracking-wider text-[11px] text-muted-foreground border-b border-border/80 bg-card shadow-xs last:rounded-tr-none">
                              <T source={"Actions"} />
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {filteredStatements.map((row) => {
                            const partnerInfo =
                              row.partnerCompany ||
                              partners.find((p) => p.id === row.partnerCompanyId) ||
                              selectedPartner;
                            return (
                              <tr
                                key={row.id}
                                tabIndex={0}
                                role="button"
                                onClick={() => handleSelectStatement(row.id)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    handleSelectStatement(row.id);
                                  }
                                }}
                                className="group hover:bg-[#d4af37]/[0.05] transition-colors cursor-pointer"
                              >
                                {/* Dates */}
                                <td className="py-3 px-4 whitespace-nowrap">
                                  <div className="flex items-center gap-2.5">
                                    <div className="grid size-8 place-items-center rounded-lg bg-muted/60 text-muted-foreground shrink-0 group-hover:bg-[#d4af37]/15 group-hover:text-amber-800 dark:group-hover:text-amber-300 transition-colors">
                                      <CalendarDays className="size-4" />
                                    </div>
                                    <div>
                                      <p className="font-bold text-xs text-foreground group-hover:text-amber-700 dark:group-hover:text-amber-400 transition-colors">
                                        <bdi dir="ltr">{formatShortDate(row.periodStart)} — {formatShortPeriodEnd(row.periodEnd)}</bdi>
                                      </p>
                                      <p className="text-[10px] font-mono text-muted-foreground">
                                        {formatStatementReference(row.id)}
                                      </p>
                                    </div>
                                  </div>
                                </td>

                                {/* Partner (platform only) */}
                                {mode === "platform" && (
                                  <td className="py-3 px-4">
                                    <div className="flex items-center gap-2 min-w-0">
                                      <div className="grid size-6 place-items-center rounded-md bg-primary/10 text-primary font-bold text-[11px] shrink-0">
                                        {partnerInfo?.displayName?.[0]?.toUpperCase() ||
                                          partnerInfo?.legalName?.[0]?.toUpperCase() ||
                                          translateUi("P")}
                                      </div>
                                      <div className="min-w-0">
                                        <p className="font-semibold text-xs text-foreground truncate max-w-[180px]">
                                          {partnerInfo?.displayName || partnerInfo?.legalName || row.partnerCompanyId.slice(0, 8)}
                                        </p>
                                      </div>
                                    </div>
                                  </td>
                                )}

                                {/* Currency */}
                                <td className="py-3 px-4 whitespace-nowrap">
                                  <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-md bg-muted/50 border border-border/60 text-foreground">
                                    {row.currencyCode}
                                  </span>
                                </td>

                                {/* Closing Balance */}
                                <td className="py-3 px-4 text-end whitespace-nowrap">
                                  {(() => {
                                    const disp = formatStatementBalanceDisplay(
                                      effectiveStatementBalance(row),
                                      row.currencyCode
                                    );
                                    return (
                                      <div className="inline-flex flex-col items-end gap-0.5">
                                        <span className={cn("font-mono font-bold text-xs flex items-center gap-1", disp.textClass)}>
                                          {disp.isDue && <ArrowUpRight className="size-3 text-amber-600 shrink-0" />}
                                          {disp.isCredit && <ArrowDownLeft className="size-3 text-emerald-600 shrink-0" />}
                                          <span>{disp.formattedAmount}</span>
                                        </span>
                                        {disp.label && (
                                          <span className={cn("text-[9px] px-1.5 py-0.2 rounded font-sans font-semibold", disp.badgeClass)}>
                                            {disp.label}
                                          </span>
                                        )}
                                      </div>
                                    );
                                  })()}
                                </td>

                                {/* Status */}
                                <td className="py-3 px-4 text-center whitespace-nowrap">
                                  <StatusBadge status={row.status} closingBalance={effectiveStatementBalance(row)} />
                                </td>

                                {/* Actions */}
                                <td className="py-3 px-4 text-end whitespace-nowrap">
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleSelectStatement(row.id);
                                    }}
                                    className="h-8 px-2.5 text-xs font-semibold gap-1 rounded-xl border-border/80 hover:bg-muted shadow-2xs transition cursor-pointer"
                                  >
                                    <span><T source="View statement" /></span>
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
                      {filteredStatements.map((row) => {
                        const partnerInfo =
                          row.partnerCompany ||
                          partners.find((p) => p.id === row.partnerCompanyId) ||
                          selectedPartner;
                        const disp = formatStatementBalanceDisplay(
                          effectiveStatementBalance(row),
                          row.currencyCode
                        );

                        return (
                          <div
                            key={row.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => handleSelectStatement(row.id)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") handleSelectStatement(row.id);
                            }}
                            className="rounded-2xl border border-border/80 bg-card p-4 space-y-3 shadow-2xs hover:border-primary/40 transition-all cursor-pointer"
                          >
                            {/* Card Header: Dates & Status */}
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className="grid size-8 place-items-center rounded-xl bg-primary/10 text-primary shrink-0">
                                  <CalendarDays className="size-4" />
                                </div>
                                <div className="min-w-0">
                                  <p className="font-bold text-xs text-foreground truncate">
                                    <bdi dir="ltr">{formatShortDate(row.periodStart)} — {formatShortPeriodEnd(row.periodEnd)}</bdi>
                                  </p>
                                  <p className="text-[10px] font-mono text-muted-foreground">
                                    {formatStatementReference(row.id)}
                                  </p>
                                </div>
                              </div>
                              <div className="shrink-0">
                                <StatusBadge status={row.status} closingBalance={effectiveStatementBalance(row)} />
                              </div>
                            </div>

                            {/* Card Body: Partner & Balance */}
                            <div className="flex items-center justify-between gap-3 pt-1">
                              <div className="min-w-0">
                                {mode === "platform" && (
                                  <p className="text-xs font-semibold text-foreground truncate">
                                    {partnerInfo?.displayName || partnerInfo?.legalName || row.partnerCompanyId.slice(0, 8)}
                                  </p>
                                )}
                                <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-muted/60 border border-border/60 text-muted-foreground inline-block mt-0.5">
                                  {row.currencyCode}
                                </span>
                              </div>

                              <div className="flex flex-col items-end gap-0.5 shrink-0">
                                <span className="text-[10px] text-muted-foreground uppercase font-semibold">
                                  <T source="Closing Balance" />
                                </span>
                                <span className={cn("font-mono font-bold text-sm flex items-center gap-1", disp.textClass)}>
                                  {disp.isDue && <ArrowUpRight className="size-3 text-amber-600 shrink-0" />}
                                  {disp.isCredit && <ArrowDownLeft className="size-3 text-emerald-600 shrink-0" />}
                                  <span>{disp.formattedAmount}</span>
                                </span>
                                {disp.label && (
                                  <span className={cn("text-[9px] px-1.5 py-0.2 rounded font-sans font-semibold", disp.badgeClass)}>
                                    {disp.label}
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Card Footer: Action */}
                            <div className="flex items-center justify-end pt-2 border-t border-border/60">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleSelectStatement(row.id);
                                }}
                                className="h-8 px-3 text-xs font-semibold gap-1.5 rounded-xl border-border/80 hover:bg-muted shadow-2xs"
                              >
                                <span><T source="View statement" /></span>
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
                {(Boolean(nextCursor) || pagination.page > 1 || rows.length > 25) && (
                  <div className="border-t border-border/70 px-4 py-2.5 bg-muted/10 rounded-b-2xl sm:rounded-b-3xl">
                    <Pagination
                      navigation={pagination}
                      nextCursor={nextCursor}
                      count={rows.length}
                      busy={busy || listLoading}
                    />
                  </div>
                )}
              </div>
            )}
        </>
      )}

      {/* 6. Prepare Statement Modal */}
      <DialogRoot
        open={prepareModalOpen}
        onOpenChange={(open) => {
          setPrepareModalOpen(open);
          if (!open) setError(null);
        }}
      >
        <DialogContent className="fp-themed-dialog max-w-lg">
          <form onSubmit={handlePrepare}>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <FileSpreadsheet className="size-5 text-primary shrink-0" />
                <T source={"Generate Monthly Statement"} />
              </DialogTitle>
              <DialogDescription>
                <T
                  source={
                    "Generate an official monthly statement covering all bookings, collections, and settlements."
                  }
                />
              </DialogDescription>
            </DialogHeader>

            <DialogBody className="space-y-4 py-4">

              {/* Quick Period Presets */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-foreground flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <CalendarDays className="size-3.5 text-primary" />
                    <T source={"Select Period"} />
                  </span>
                  <span className="text-[11px] font-normal text-muted-foreground">
                    <T source={"Presets"} />
                  </span>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => applyPreset("PREVIOUS_MONTH")}
                    className={cn(
                      "h-9 px-2.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer flex items-center justify-center text-center shadow-2xs select-none",
                      activePreset === "PREVIOUS_MONTH"
                        ? "bg-primary text-primary-foreground border-primary font-bold shadow-xs"
                        : "bg-background text-foreground/80 border-border/80 hover:bg-muted"
                    )}
                  >
                    <T source={"Previous Month"} />
                  </button>
                  <button
                    type="button"
                    disabled={new Date().getUTCDate() === 1}
                    onClick={() => applyPreset("CURRENT_MONTH_MTD")}
                    className={cn(
                      "h-9 px-2.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer flex items-center justify-center text-center shadow-2xs select-none",
                      activePreset === "CURRENT_MONTH_MTD"
                        ? "bg-primary text-primary-foreground border-primary font-bold shadow-xs"
                        : "bg-background text-foreground/80 border-border/80 hover:bg-muted disabled:opacity-50 disabled:cursor-not-allowed"
                    )}
                  >
                    <T source={"Month to Date"} />
                  </button>
                </div>
              </div>

              {/* Currency */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-foreground flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <DollarSign className="size-3.5 text-primary" />
                    <T source={"Currency"} />
                  </span>
                  <span className="text-destructive">*</span>
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {(["USD", "EUR", "GBP", "EGP"] as const).map((curr) => (
                    <button
                      key={curr}
                      type="button"
                      onClick={() => setCurrency(curr)}
                      className={cn(
                        "h-10 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1 shadow-2xs select-none",
                        currency === curr
                          ? "bg-[#0b1329] text-white border-[#0b1329] dark:bg-primary dark:text-primary-foreground dark:border-primary font-black shadow-xs ring-1 ring-primary/20"
                          : "bg-background text-foreground/80 border-border/80 hover:bg-muted"
                      )}
                    >
                      {curr}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  <T source={"Each statement covers exactly one currency."} />
                </p>
              </div>

              {/* Start & End Dates */}
              <div className="grid gap-3.5 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Calendar className="size-3.5 text-muted-foreground" />
                      <T source={"Start Date"} />
                    </span>
                    <span className="text-destructive">*</span>
                  </label>
                  <Input
                    aria-label={translateUi("Period Start Date")}
                    type="date"
                    value={start}
                    onChange={(e) => {
                      setStart(e.target.value);
                      setActivePreset(null);
                    }}
                    required
                    className="h-10 rounded-xl border-input/80 text-xs font-medium shadow-2xs bg-background"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Calendar className="size-3.5 text-muted-foreground" />
                      <T source={"End Date"} />
                    </span>
                    <span className="text-destructive">*</span>
                  </label>
                  <Input
                    aria-label={translateUi("Period End Date")}
                    type="date"
                    value={end}
                    onChange={(e) => {
                      setEnd(e.target.value);
                      setActivePreset(null);
                    }}
                    required
                    className="h-10 rounded-xl border-input/80 text-xs font-medium shadow-2xs bg-background"
                  />
                </div>
              </div>

              {/* Cutoff Guidance Note */}
              <div className="flex items-start gap-2.5 p-3 rounded-2xl border border-border/80 bg-muted/40 text-xs text-muted-foreground leading-relaxed">
                <Info className="size-4 text-primary shrink-0 mt-0.5" />
                <p className="text-[11.5px]">
                  <T
                    source={
                      "Statements use actual posting dates in UTC. The selected end date is inclusive through 23:59:59 UTC; all ledger movements, bookings, and settlements on that date are fully included."
                    }
                  />
                </p>
              </div>
            </DialogBody>

            <DialogFooter className="gap-2 sm:gap-2.5">
              <DialogClose asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-9.5 px-4 rounded-xl text-xs font-medium hover:bg-muted cursor-pointer"
                >
                  <T source={"Cancel"} />
                </Button>
              </DialogClose>
              <Button
                permission="statements.prepare"
                type="submit"
                size="sm"
                aria-label={translateUi("Prepare Statement")}
                disabled={
                  busy ||
                  !partnerId ||
                  !/^[A-Z]{3}$/.test(currency) ||
                  !start ||
                  !end ||
                  start >= end || end > new Date().toISOString().slice(0, 10)
                }
                className="gap-2 h-9.5 px-5 rounded-xl text-xs font-bold shadow-xs bg-[#d4af37] text-[#0b1329] hover:bg-[#e6c55a] border-0 cursor-pointer disabled:opacity-50"
              >
                {busy ? (
                  <LoaderCircle className="size-3.5 animate-spin" />
                ) : (
                  <FileSpreadsheet className="size-3.5" />
                )}
                <span>
                  <T source={"Generate Statement"} />
                </span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </DialogRoot>

      {/* 7. Statement Action Confirmation Modal */}
      <DialogRoot
        open={actionTarget !== null}
        onOpenChange={(open) => {
          if (!open && !busy) {
            setActionTarget(null);
            setNote("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {actionTarget === "RECONCILE" ? (
                <T source="Reconcile Statement Balance" />
              ) : actionTarget === "ISSUE" ? (
                <T source={"Send Statement to Partner"} />
              ) : actionTarget === "VOID" ? (
                <T source={"Confirm Statement Void"} />
              ) : actionTarget === "ACCEPT" ? (
                <T source={"Accept Statement"} />
              ) : actionTarget === "DISPUTE" ? (
                <T source={"Dispute Statement"} />
              ) : (
                <T source={"Resolve Statement Dispute"} />
              )}
            </DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-1">
                {actionTarget === "ISSUE" && (
                  <p>
                    <T
                      source={
                        "The partner will be notified to review their bookings, collections, and ending balance."
                      }
                    />
                  </p>
                )}
                {actionTarget === "VOID" && (
                  <p>
                    <T
                      source={
                        "Voiding this statement unlocks the accounting period so it can be re-generated."
                      }
                    />
                  </p>
                )}
                {actionTarget === "ACCEPT" && (
                  <>
                    <p>
                      <T
                        source={
                          "Accepting acknowledges the statement. Financial entries stay immutable; outstanding money and independent cases remain separate."
                        }
                      />
                    </p>
                    <p className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                      <T
                        source={
                          "By accepting, you agree with the amounts shown. This does not make a payment."
                        }
                      />
                    </p>
                  </>
                )}
                {actionTarget === "DISPUTE" && (
                  <p>
                    <T
                      source={
                        "Disputing this statement notifies Fourth Piramida administrators to review and resolve the discrepancy."
                      }
                    />
                  </p>
                )}
                {actionTarget === "RESOLVE" && (
                  <p>
                    <T
                      source={
                        "Record the agreed resolution note so the partner can review and accept the statement."
                      }
                    />
                  </p>
                )}
                {actionTarget === "RECONCILE" && (
                  <p>
                    <T
                      source={
                        "Preserve the original statement and record the corrected ending balance from its starting balance and frozen lines. A reason is required."
                      }
                    />
                  </p>
                )}
              </div>
            </DialogDescription>
          </DialogHeader>

          <DialogBody className="space-y-4 py-3">
            {selected && (() => {
              const modalBalDisp = formatStatementBalanceDisplay(effectiveStatementBalance(selected), selected.currencyCode);
              return (
                <div className="rounded-2xl border border-border/80 bg-muted/20 p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between font-bold text-foreground">
                    <span className="px-2 py-0.5 rounded-lg bg-background border border-border font-mono text-[11px]">
                      {selected.currencyCode} <T source={"Statement"} />
                    </span>
                    <span className="text-muted-foreground font-mono text-[11px]">
                      <bdi dir="ltr">{formatDate(selected.periodStart)} → {formatPeriodEndDate(selected.periodEnd)}</bdi>
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-1 border-t border-border/50">
                    <span className="text-[11px] text-muted-foreground">
                      <T source={"Ending Balance:"} />
                    </span>
                    <span className={cn("font-mono font-bold inline-flex items-center gap-1", modalBalDisp.textClass)}>
                      <span>{modalBalDisp.formattedAmount}</span>
                      {modalBalDisp.label && (
                        <span className={cn("text-[9px] px-1.5 py-0.2 rounded font-sans", modalBalDisp.badgeClass)}>
                          {modalBalDisp.label}
                        </span>
                      )}
                    </span>
                  </div>
                  {actionTarget === "RECONCILE" && (
                    <div className="flex items-center justify-between pt-1 border-t border-border/50">
                      <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold">
                        <T source="Corrected Ending Balance" />:
                      </span>
                      <strong className="font-mono text-foreground">
                        {frozenStatementBalance(selected)} {selected.currencyCode}
                      </strong>
                    </div>
                  )}
                </div>
              );
            })()}

            {["VOID", "DISPUTE", "RESOLVE", "RECONCILE"].includes(
              actionTarget ?? ""
            ) && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-foreground">
                    {actionTarget === "DISPUTE" ? (
                      <T source={"Reason for Dispute"} />
                    ) : actionTarget === "RESOLVE" ? (
                      <T source={"Resolution Details"} />
                    ) : (
                      <T source={"Explanation / Note"} />
                    )}
                    <span className="text-rose-500">*</span>
                  </label>
                  <span className={cn(
                    "text-[10px] font-mono",
                    note.trim().length >= 10
                      ? "text-emerald-600 dark:text-emerald-400 font-bold"
                      : "text-amber-600 dark:text-amber-400"
                  )}>
                    {note.trim().length}<T source="/10 chars min" />
                  </span>
                </div>
                <Input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={translateUi(
                    "Provide an explanation for this workflow action..."
                  )}
                  maxLength={1000}
                  required
                  className="h-10 text-xs"
                />
              </div>
            )}
          </DialogBody>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => {
                setActionTarget(null);
                setNote("");
              }}
              className="h-9 text-xs"
            >
              <T source={"Cancel"} />
            </Button>
            <Button
              permission={actionTarget === "ISSUE" || actionTarget === "VOID" ? "statements.issue" : actionTarget === "RESOLVE" || actionTarget === "RECONCILE" ? "statements.resolve" : "statements.respond"}
              type="button"
              aria-label={
                actionTarget === "ISSUE"
                  ? translateUi("Issue Statement")
                  : actionTarget === "ACCEPT"
                  ? translateUi("Accept & Close")
                  : undefined
              }
              variant={
                actionTarget === "VOID" || actionTarget === "DISPUTE"
                  ? "destructive"
                  : "default"
              }
              size="sm"
              disabled={
                busy ||
                ([
                  "VOID",
                  "DISPUTE",
                  "RESOLVE",
                  "RECONCILE",
                ].includes(actionTarget ?? "") &&
                  note.trim().length < 10)
              }
              onClick={() => void handleAction()}
              className={cn(
                "gap-1.5 h-9 text-xs font-semibold",
                actionTarget === "ACCEPT" && "bg-emerald-600 hover:bg-emerald-700 text-white border-0",
                actionTarget === "ISSUE" && "fp-primary-action"
              )}
            >
              {busy ? (
                <LoaderCircle className="size-3.5 animate-spin" />
              ) : actionTarget === "ISSUE" ? (
                <Send className="size-3.5" />
              ) : actionTarget === "VOID" ? (
                <XCircle className="size-3.5" />
              ) : actionTarget === "ACCEPT" ? (
                <CheckCircle2 className="size-3.5" />
              ) : actionTarget === "DISPUTE" ? (
                <AlertTriangle className="size-3.5" />
              ) : (
                <Check className="size-3.5" />
              )}
              <span>
                {actionTarget === "RECONCILE" ? (
                  <T source="Save Correction" />
                ) : actionTarget === "ISSUE" ? (
                  <T source={"Send to Partner"} />
                ) : actionTarget === "VOID" ? (
                  <T source={"Void Statement"} />
                ) : actionTarget === "ACCEPT" ? (
                  <T source={"Accept Statement"} />
                ) : actionTarget === "DISPUTE" ? (
                  <T source={"Submit Dispute"} />
                ) : (
                  <T source={"Confirm Resolution"} />
                )}
              </span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </DialogRoot>

      {/* 8. Booking Details Modal */}
      <DialogRoot
        open={Boolean(viewingBookingId)}
        onOpenChange={(open) => !open && setViewingBookingId(null)}
      >
        <DialogContent className="fp-themed-dialog fp-booking-details max-w-4xl max-h-[92vh]">
          <DialogHeader className="p-3.5 sm:px-6 sm:py-4 border-b border-border/60">
            <div className="flex min-w-0 flex-col gap-1.5">
              <div className="flex min-w-0 flex-wrap items-start justify-between gap-2 pe-10">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                  <span className="text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-muted-foreground shrink-0">
                    <T source="Booking Details" />
                  </span>
                  {activeBooking?.officialReference && (
                    <span className="min-w-0 max-w-full break-all rounded-xl border border-primary/30 bg-primary/10 px-2 sm:px-2.5 py-0.5 font-mono text-[11px] sm:text-xs font-bold text-primary">
                      {activeBooking.officialReference}
                    </span>
                  )}
                </div>
              </div>

              <DialogTitle className="text-base sm:text-lg font-bold tracking-tight text-foreground truncate">
                {activeBooking?.product?.name || (
                  <T source="Tour experience details and passenger manifest" />
                )}
              </DialogTitle>

              <DialogDescription asChild>
                <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[11px] sm:text-xs text-muted-foreground pt-0.5">
                  {activeBooking?.serviceDate && (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-muted/80 px-2 sm:px-2.5 py-0.5 sm:py-1 font-medium text-foreground border border-border/60">
                      <Calendar className="size-3 text-muted-foreground shrink-0" />
                      <span><bdi dir="ltr">{formatDate(activeBooking.serviceDate)}</bdi></span>
                    </span>
                  )}
                  {activeBooking?.pickupHotelName && (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-muted/80 px-2 sm:px-2.5 py-0.5 sm:py-1 font-medium text-foreground border border-border/60">
                      <Hotel className="size-3 text-muted-foreground shrink-0" />
                      <span>{activeBooking.pickupHotelName}</span>
                      {activeBooking.roomNumber && (
                        <span className="font-mono text-[10px] text-muted-foreground">
                          (<T source="Room" /> {activeBooking.roomNumber})
                        </span>
                      )}
                    </span>
                  )}
                  {activeBooking?.leadGuestName && (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-muted/80 px-2 sm:px-2.5 py-0.5 sm:py-1 font-medium text-foreground border border-border/60">
                      <Users className="size-3 text-muted-foreground shrink-0" />
                      <span className="font-semibold">
                        {activeBooking.leadGuestName}
                      </span>
                    </span>
                  )}
                </div>
              </DialogDescription>
            </div>
          </DialogHeader>

          <DialogBody className="space-y-3 sm:space-y-4 p-3.5 sm:px-6 sm:py-5 pt-2 sm:pt-2">
            {viewingBookingId && (
              <BookingManifestPanel
                key={viewingBookingId}
                base={mode === "partner" ? "/api/partner/bookings" : "/api/platform/bookings"}
                bookingId={viewingBookingId}
                onAccessLost={() => {
                  toast.error(translateUi("The booking was not found."));
                  setViewingBookingId(null);
                }}
              />
            )}
          </DialogBody>

          <DialogFooter className="p-3 sm:px-6 sm:py-4">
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

      {/* 9. Booking Note Modal */}
      <DialogRoot
        open={Boolean(viewingNote)}
        onOpenChange={(open) => !open && setViewingNote(null)}
      >
        <DialogContent className="fp-themed-dialog max-w-md">
          <DialogHeader className="p-4 sm:p-5 border-b border-border/60">
            <div className="flex items-center gap-2.5">
              <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary border border-primary/20">
                <FileText className="size-4" />
              </div>
              <div className="min-w-0 flex-1">
                <DialogTitle className="text-sm sm:text-base font-bold text-foreground">
                  <T source="Booking notes" />
                </DialogTitle>
                <div className="flex items-center gap-2 mt-0.5">
                  {viewingNote?.reference && (
                    <span className="font-mono text-xs font-semibold text-primary">
                      {viewingNote.reference}
                    </span>
                  )}
                  {viewingNote?.tourHeadline && (
                    <span className="text-xs text-muted-foreground truncate">
                      {viewingNote.tourHeadline}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </DialogHeader>

          <DialogBody className="p-4 sm:p-5">
            <div className="rounded-xl border border-border/70 bg-muted/30 p-4 text-xs sm:text-sm text-foreground whitespace-pre-wrap leading-relaxed max-h-[60vh] overflow-y-auto">
              {viewingNote?.memoContent}
            </div>
          </DialogBody>

          <DialogFooter className="p-3 sm:px-5 sm:py-3.5 border-t border-border/60">
            <DialogClose asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full sm:w-auto h-9 rounded-full! px-4 text-xs font-semibold"
                onClick={() => setViewingNote(null)}
              >
                <T source="Close" />
              </Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </DialogRoot>
    </div>
  );
}
