"use client";
import { uiDateTimeFormat } from "@/lib/locale-format";


import { useEffect, useState, useTransition, useRef, useCallback } from "react";
import { Select } from "@/components/ui/select";
import { requestErrorMessage, fetchApiResponse as fetch } from "@/lib/api-fetch";
import { T, useT, useLocalization } from "@/components/localization-provider";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/ui/form-alert";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { StatusBeacon } from "@/components/ui/status-beacon";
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
import {
  Mail,
  Send,
  Clock,
  CheckCircle2,
  AlertCircle,
  XCircle,
  ShieldCheck,
  FileCheck2,
  Paperclip,
  Eye,
  RotateCw,
  Search,
  Server,
  Zap,
  Copy,
  Check,
  Smartphone,
  Monitor,
  Forward,
  Code2,
  FileText,
  X,
  ExternalLink,
  Download,
  Trash2,
  Sparkles,
  Layers,
} from "lucide-react";

export interface EmailCenterWorkspaceProps {
  currentUser?: {
    email: string;
    name?: string;
    role?: string;
  };
}

type MailItem = {
  id: string;
  status: "PENDING" | "SENDING" | "SENT" | "FAILED" | "EXPIRED";
  attempts: number;
  createdAt: string;
  sentAt: string | null;
  nextAttemptAt: string;
  lastError: string | null;
  recipient: string | null;
  subject: string | null;
  category?: string | null;
  hasAttachments: boolean;
  attachmentsAvailable?: boolean;
  hasPayload: boolean;
};

type SmtpStatus = {
  configured: boolean;
  host: string | null;
  from: string | null;
  port: number;
  secure: boolean;
  testScenariosEnabled?: boolean;
  workerJob: {
    name: string;
    status: string;
    startedAt: string;
    finishedAt: string | null;
    consecutiveFailures: number;
    lastError: string | null;
  } | null;
};

type MailSensitivity = {
  containsGuestData: boolean;
  hasAttachments: boolean;
  attachmentCount: number;
  hasVoucher: boolean;
  requiresOwnerForExternalForward: boolean;
};

type MailPreviewData = {
  id: string;
  status: string;
  attempts: number;
  createdAt: string;
  sentAt: string | null;
  lastError: string | null;
  purged: boolean;
  to: string | null;
  originalRecipient?: string | null;
  sensitivity?: MailSensitivity | null;
  subject: string | null;
  body: string | null;
  html: string | null;
  attachments: Array<{ filename: string; contentType: string; available?: boolean }>;
  attachmentsAvailable?: boolean;
};

type StatusSummary = {
  PENDING?: number;
  SENDING?: number;
  SENT?: number;
  FAILED?: number;
  EXPIRED?: number;
};

type TestScenario =
  | "booking_confirmed"
  | "pickup_scheduled"
  | "partner_invite"
  | "statement_issued"
  | "password_reset"
  | "custom";

function preparePreviewHtml(rawHtml: string | null | undefined): string {
  if (!rawHtml) return "";

  const injectedStyle = `
<style type="text/css">
  html, body {
    width: 100% !important;
    max-width: 100% !important;
    margin: 0 !important;
    padding: 0 !important;
    overflow-x: hidden !important;
    -webkit-text-size-adjust: 100% !important;
  }
  body {
    padding: 8px 0 !important;
    background-color: transparent !important;
  }
  .fp-container {
    width: 100% !important;
    max-width: 100% !important;
    border-radius: 12px !important;
    box-shadow: none !important;
  }
  .fp-header-pad {
    padding: 14px 12px 12px !important;
  }
  .fp-content-pad {
    padding: 16px 12px !important;
  }
  .fp-footer-pad {
    padding: 14px 12px !important;
  }
  @media (max-width: 520px) {
    .fp-container table {
      max-width: 100% !important;
    }
    .fp-header-badge,
    td[style*="width: 100px"],
    td[style*="width:100px"] {
      display: none !important;
    }
    .fp-header-pad img {
      height: 24px !important;
      width: auto !important;
    }
    .fp-header-pad table table {
      padding: 3px 8px !important;
    }
    div[style*="font-size: 17px"],
    div[style*="font-size:17px"] {
      font-size: 13.5px !important;
      letter-spacing: 0.8px !important;
      line-height: 1.15 !important;
    }
    div[style*="font-size: 10.5px"],
    div[style*="font-size:10.5px"] {
      font-size: 9px !important;
      letter-spacing: 0.4px !important;
      line-height: 1.15 !important;
    }
    h1 {
      font-size: 16px !important;
      line-height: 1.35 !important;
      margin: 0 0 14px 0 !important;
    }
    p {
      font-size: 13px !important;
      line-height: 1.55 !important;
      margin-bottom: 12px !important;
    }
    .fp-qr-column {
      display: block !important;
      width: 100% !important;
      padding-top: 12px !important;
      text-align: center !important;
    }
    .fp-details-column {
      display: block !important;
      width: 100% !important;
    }
  }
</style>
`;

  if (rawHtml.includes("</head>")) {
    return rawHtml.replace("</head>", `${injectedStyle}</head>`);
  }
  return `${injectedStyle}${rawHtml}`;
}

export function EmailCenterWorkspace({ currentUser }: Readonly<EmailCenterWorkspaceProps>) {
  const translateUi = useT();
  const t = useT();
  const { locale } = useLocalization();

  const [items, setItems] = useState<MailItem[]>([]);
  const [summary, setSummary] = useState<StatusSummary>({});
  const [smtpStatus, setSmtpStatus] = useState<SmtpStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [queueFailure, setQueueFailure] = useState<{ key: string; message: string } | null>(null);
  const [loadedQueueKey, setLoadedQueueKey] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);

  // Preview dialog state
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewData, setPreviewData] = useState<MailPreviewData | null>(null);
  const [previewTab, setPreviewTab] = useState<"html" | "text" | "source">("html");
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "mobile">("desktop");
  const previewSequenceRef = useRef(0);
  const previewIdRef = useRef<string | null>(null);
  const previewAbortRef = useRef<AbortController | null>(null);

  // Forward / Resend modal state (Decision B21)
  const [forwardOpen, setForwardOpen] = useState(false);
  const [forwardMode, setForwardMode] = useState<"resend" | "external">("resend");
  const [forwardOriginalRecipient, setForwardOriginalRecipient] = useState<string>("");
  const [forwardTargetEmail, setForwardTargetEmail] = useState("");
  const [forwardReason, setForwardReason] = useState("");
  const [forwardSensitivity, setForwardSensitivity] = useState<MailSensitivity | null>(null);
  const [forwardingId, setForwardingId] = useState<string | null>(null);
  const [forwardSending, setForwardSending] = useState(false);

  const isPlatformOwner = currentUser?.role === "PLATFORM_ADMIN";

  // Test email & scenario dispatcher modal state
  const [testEmailOpen, setTestEmailOpen] = useState(false);
  const [testEmailTo, setTestEmailTo] = useState(currentUser?.email ?? "");
  const [testEmailSubject, setTestEmailSubject] = useState("");
  const [testScenario, setTestScenario] = useState<TestScenario>("custom");
  const [testEmailSending, setTestEmailSending] = useState(false);

  // Clipboard copy state
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Async action flags
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [retryingAll, setRetryingAll] = useState(false);
  const [bulkRetryCursor, setBulkRetryCursor] = useState<string | null>(null);
  const [clearingExpired, setClearingExpired] = useState(false);
  const [flushing, setFlushing] = useState(false);
  const [, startTransition] = useTransition();

  const currentCursor = cursors.at(-1);

  const statusLabels: Record<string, string> = {
    PENDING: t("Queued"),
    SENDING: t("Sending"),
    SENT: t("Sent via SMTP"),
    FAILED: t("Failed"),
    EXPIRED: t("Expired"),
  };

  const formatDate = (dateStr: string) => {
    try {
      return uiDateTimeFormat(locale, {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Africa/Cairo",
      }).format(new Date(dateStr));
    } catch {
      return dateStr;
    }
  };

  const copyToClipboard = (text: string, id: string) => {
    try {
      void navigator.clipboard.writeText(text);
      setCopiedId(id);
      toast.success(t("Reference copied to clipboard."));
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      toast.error(t("Copy failed. Select and copy manually."));
    }
  };

  const detectCategory = (subject: string | null, category?: string | null): string => {
    if (category) {
      const c = category.toUpperCase().trim();
      if (c === "SECURITY") return "SECURITY";
      if (c === "VOUCHER") return "VOUCHER";
      if (c === "PICKUP") return "PICKUP";
      if (c === "BOOKING") return "BOOKING";
      if (c === "PARTNER") return "PARTNER";
      if (c === "FINANCE") return "FINANCE";
      if (c === "OPERATIONS") return "OPERATIONS";
      if (c === "SYSTEM") return "SYSTEM";
    }
    if (!subject) return "SYSTEM";
    const s = subject.toLowerCase();
    if (s.includes("voucher") || s.includes("ticket") || s.includes("قسيمة") || s.includes("تذكرة") || s.includes("bilet") || s.includes("gutschein")) return "VOUCHER";
    if (s.includes("pickup") || s.includes("الاستقبال") || s.includes("التوصيل") || s.includes("abholung") || s.includes("odbiór") || s.includes("odbior")) return "PICKUP";
    if (s.includes("booking") || s.includes("tour") || s.includes("amendment") || s.includes("حجز") || s.includes("جولة") || s.includes("تعديل") || s.includes("rezerwac") || s.includes("buchung")) return "BOOKING";
    if (s.includes("partner") || s.includes("invitation") || s.includes("شريك") || s.includes("دعوة") || s.includes("einladung") || s.includes("zaproszen")) return "PARTNER";
    if (s.includes("statement") || s.includes("balance") || s.includes("dispute") || s.includes("كشف حساب") || s.includes("رصيد") || s.includes("نزاع") || s.includes("abrechnung") || s.includes("rozliczen")) return "FINANCE";
    if (
      s.includes("password") || s.includes("verification") || s.includes("reset") || s.includes("security") ||
      s.includes("passwort") || s.includes("zurücksetzen") || s.includes("sicherheit") ||
      s.includes("hasł") || s.includes("hasla") || s.includes("zresetuj") || s.includes("zmiana hasła") || s.includes("zmiana hasla") || s.includes("bezpieczeństw") || s.includes("bezpieczenstw") ||
      s.includes("كلمة المرور") || s.includes("إعادة تعيين") || s.includes("التحقق") || s.includes("أمان") || s.includes("رمز")
    ) return "SECURITY";
    return "OPERATIONS";
  };

  const renderCategoryBadge = (subject: string | null, category?: string | null) => {
    const cat = detectCategory(subject, category);
    switch (cat) {
      case "VOUCHER":
        return (
          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20">
            <T source="Voucher" />
          </span>
        );
      case "PICKUP":
        return (
          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20">
            <T source="Pickup" />
          </span>
        );
      case "BOOKING":
        return (
          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/20">
            <T source="Booking" />
          </span>
        );
      case "PARTNER":
        return (
          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/20">
            <T source="Partner" />
          </span>
        );
      case "FINANCE":
        return (
          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/20">
            <T source="Finance" />
          </span>
        );
      case "SECURITY":
        return (
          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/20">
            <T source="Security" />
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/20">
            <T source="Operations" />
          </span>
        );
    }
  };

  // Fetch status and queue items
  const queueKey = JSON.stringify([currentCursor, statusFilter]);
  const queueError = queueFailure?.key === queueKey ? queueFailure.message : null;
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setQueueFailure(null);

    void (async () => {
      try {
        const queryParams = new URLSearchParams();
        if (currentCursor) queryParams.set("cursor", currentCursor);
        if (statusFilter !== "ALL") queryParams.set("status", statusFilter);

        void fetch("/api/platform/mail-delivery/status", { signal: controller.signal }).then(async (statusRes) => {
          if (!statusRes.ok) throw new Error("Mail delivery status is unavailable.");
          const statusJson = await statusRes.json();
          if (!controller.signal.aborted) setSmtpStatus(statusJson.data);
        }).catch(() => { if (!controller.signal.aborted) setSmtpStatus(null); });
        const listRes = await fetch(`/api/platform/mail-delivery?${queryParams.toString()}`, { signal: controller.signal });
        if (!listRes.ok) throw new Error("Failed to load email delivery queue.");
        const listJson = await listRes.json();
        if (controller.signal.aborted) return;
        setItems(listJson.data.items);
        setNextCursor(listJson.data.nextCursor);
        setSummary(listJson.data.summary ?? {});
        setLoadedQueueKey(queueKey);
      } catch (err) {
        if (!controller.signal.aborted) {
          setQueueFailure({ key: queueKey, message: requestErrorMessage(err, t("Failed to load email delivery queue.")) });
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    })();

    return () => controller.abort();
  }, [currentCursor, statusFilter, refreshKey, queueKey]);

  // Optional background auto-refresh every 15 seconds
  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(() => {
      if (!document.hidden) setRefreshKey((k) => k + 1);
    }, 15000);
    return () => clearInterval(interval);
  }, [autoRefresh]);

  const handlePreviewOpenChange = useCallback((open: boolean) => {
    if (!open) {
      previewSequenceRef.current++;
      previewIdRef.current = null;
      previewAbortRef.current?.abort();
      setPreviewData(null);
    }
    setPreviewOpen(open);
  }, []);

  // Open Preview Dialog
  async function handleOpenPreview(id: string) {
    const seq = ++previewSequenceRef.current;
    previewIdRef.current = id;
    previewAbortRef.current?.abort();
    const controller = new AbortController();
    previewAbortRef.current = controller;

    setPreviewOpen(true);
    setPreviewLoading(true);
    setPreviewData(null);
    setPreviewTab("html");
    setPreviewDevice("desktop");

    try {
      const res = await fetch(`/api/platform/mail-delivery/${encodeURIComponent(id)}/preview`, { signal: controller.signal });
      if (!res.ok) throw new Error("Could not load email preview.");
      const json = await res.json();
      if (seq !== previewSequenceRef.current || previewIdRef.current !== id || controller.signal.aborted) return;
      setPreviewData(json.data);
    } catch (err) {
      if (seq !== previewSequenceRef.current || previewIdRef.current !== id || controller.signal.aborted) return;
      toast.error(requestErrorMessage(err, t("Could not load preview.")));
      setPreviewOpen(false);
    } finally {
      if (seq === previewSequenceRef.current && previewIdRef.current === id && !controller.signal.aborted) {
        setPreviewLoading(false);
      }
    }
  }

  // Open Forward Modal (Decision B21)
  function handleOpenForward(id: string, defaultRecipient?: string | null, sensitivity?: MailSensitivity | null) {
    setForwardingId(id);
    const orig = defaultRecipient ?? "";
    setForwardOriginalRecipient(orig);
    setForwardTargetEmail(orig || currentUser?.email || "");
    setForwardReason("");
    setForwardMode("resend");
    setForwardSensitivity(sensitivity ?? null);
    setForwardOpen(true);
  }

  // Submit Forward / Resend (Decision B21)
  async function handleSendForward(e: React.FormEvent) {
    e.preventDefault();
    if (!forwardingId) return;

    if (forwardMode === "external") {
      if (!forwardTargetEmail.trim()) {
        toast.error(t("Please enter a valid recipient email."));
        return;
      }
      if (forwardReason.trim().length < 10) {
        toast.error(t("Please provide a business justification (minimum 10 characters) for external forwarding."));
        return;
      }
    }

    setForwardSending(true);
    try {
      const isResend = forwardMode === "resend";
      const targetTo = isResend ? forwardOriginalRecipient.trim() : forwardTargetEmail.trim();

      const res = await fetch(`/api/platform/mail-delivery/${encodeURIComponent(forwardingId)}/forward`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          to: targetTo,
          reason: isResend ? (forwardReason.trim() || undefined) : forwardReason.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message ?? t("Forward failed."));

      if (isResend) {
        toast.success(t("Email re-queued for delivery to original recipient ({email}).", { email: targetTo }));
      } else {
        toast.success(t("Operational email forwarded to external recipient ({email}).", { email: targetTo }));
      }
      setForwardOpen(false);
      setRefreshKey((k) => k + 1);
    } catch (err) {
      toast.error(requestErrorMessage(err, t("Failed to forward email.")));
    } finally {
      setForwardSending(false);
    }
  }

  // Handle Retry Single Failed Mail
  async function handleRetry(id: string) {
    setRetryingId(id);

    try {
      const res = await fetch(`/api/platform/mail-delivery/${encodeURIComponent(id)}/retry`, {
        method: "POST",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message ?? t("Retry failed."));

      toast.success(t("Email re-queued for delivery."));
      setRefreshKey((k) => k + 1);
    } catch (err) {
      toast.error(requestErrorMessage(err, t("Failed to retry email delivery.")));
    } finally {
      setRetryingId(null);
    }
  }

  // Handle Retry All Failed Mail
  async function handleRetryAllFailed(overrideCursor?: string | null) {
    setRetryingAll(true);

    const activeCursor = overrideCursor !== undefined ? overrideCursor : bulkRetryCursor;

    try {
      const res = await fetch("/api/platform/mail-delivery/retry-all-failed", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(activeCursor ? { cursor: activeCursor } : {}),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message ?? t("Bulk retry failed."));

      const count = json.data?.count ?? 0;
      const skippedSec = json.data?.skippedSecurity ?? 0;
      const skippedInv = json.data?.skippedInvalid ?? 0;
      const nextCursor = json.data?.nextCursor ?? null;

      setBulkRetryCursor(nextCursor);

      let message = "";
      if (nextCursor) {
        message =
          skippedSec > 0 || skippedInv > 0
            ? t(
                "Re-queued {count} failed message(s) ({skippedSecurity} stale security, {skippedInvalid} invalid skipped). More failed messages remain; retry again to continue.",
                {
                  count: String(count),
                  skippedSecurity: String(skippedSec),
                  skippedInvalid: String(skippedInv),
                }
              )
            : t(
                "Re-queued {count} failed message(s). More failed messages remain; retry again to continue.",
                { count: String(count) }
              );
      } else {
        message =
          skippedSec > 0 || skippedInv > 0
            ? t(
                "Re-queued {count} failed message(s) for delivery ({skippedSecurity} stale security, {skippedInvalid} invalid skipped).",
                {
                  count: String(count),
                  skippedSecurity: String(skippedSec),
                  skippedInvalid: String(skippedInv),
                }
              )
            : t("Re-queued {count} failed message(s) for delivery.", {
                count: String(count),
              });
      }

      toast.success(message);
      setRefreshKey((k) => k + 1);
    } catch (err) {
      toast.error(requestErrorMessage(err, t("Failed to retry all messages.")));
    } finally {
      setRetryingAll(false);
    }
  }

  // Handle Clear Expired
  async function handleClearExpired() {
    setClearingExpired(true);

    try {
      const res = await fetch("/api/platform/mail-delivery/clear-expired", { method: "POST" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message ?? t("Clear expired failed."));

      const deleted = json.data?.deleted ?? 0;
      toast.success(t("Purged {count} expired queue records.", { count: String(deleted) }));
      setRefreshKey((k) => k + 1);
    } catch (err) {
      toast.error(requestErrorMessage(err, t("Failed to clear expired records.")));
    } finally {
      setClearingExpired(false);
    }
  }

  // Handle Flush / Deliver Queue Now
  async function handleFlushQueue() {
    setFlushing(true);

    try {
      const res = await fetch("/api/platform/mail-delivery/flush", { method: "POST" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message ?? t("Flush failed."));

      toast.success(t("Queue flush initiated. Outbound deliveries are processing in background."));
      setRefreshKey((k) => k + 1);
    } catch (err) {
      toast.error(requestErrorMessage(err, t("Failed to flush queue.")));
    } finally {
      setFlushing(false);
    }
  }

  // Handle Send Scenario Test Email
  async function handleSendTestEmail(e: React.FormEvent) {
    e.preventDefault();
    if (!testEmailTo.trim()) return;

    setTestEmailSending(true);
    try {
      const res = await fetch("/api/platform/mail-delivery/test-email", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          to: testEmailTo.trim(),
          scenario: smtpStatus?.testScenariosEnabled ? testScenario : "custom",
          ...(testEmailSubject.trim() ? { subject: testEmailSubject.trim() } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message ?? t("Test email dispatch failed."));

      toast.success(t("Test email queued for delivery."));
      setTestEmailOpen(false);
      setRefreshKey((k) => k + 1);
    } catch (err) {
      toast.error(requestErrorMessage(err, t("Failed to dispatch test email.")));
    } finally {
      setTestEmailSending(false);
    }
  }

  // Client-side search and category filtering
  const filteredItems = (loadedQueueKey === queueKey ? items : []).filter((item) => {
    if (categoryFilter !== "ALL" && detectCategory(item.subject, item.category) !== categoryFilter) {
      return false;
    }
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase().trim();
    return (
      item.recipient?.toLowerCase().includes(q) ||
      item.subject?.toLowerCase().includes(q) ||
      item.id.toLowerCase().includes(q)
    );
  });

  const totalTracked =
    (summary.PENDING ?? 0) +
    (summary.SENDING ?? 0) +
    (summary.SENT ?? 0) +
    (summary.FAILED ?? 0) +
    (summary.EXPIRED ?? 0);

  const deliveryRate = totalTracked > 0
    ? Math.round(((summary.SENT ?? 0) / totalTracked) * 100)
    : 100;

  const isLocalMail = smtpStatus?.host === "127.0.0.1" || smtpStatus?.host === "localhost";

  return (
    <div className="space-y-5">
      {/* Modern Page Header */}
      <PageHeader
        variant="banner"
        eyebrow={translateUi("Platform Governance")}
        title={translateUi("Email & Dispatch Desk")}
        description={translateUi(
          "Monitor outbound mail queues, worker health, recipient delivery audits, and live scenario dispatch."
        )}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={flushing || loading}
              onClick={() => void handleFlushQueue()}
              className="gap-1.5 h-8 text-xs font-semibold"
            >
              <Zap className={`size-3 text-amber-500 ${flushing ? "animate-pulse" : ""}`} />
              <T source="Deliver Queue" />
            </Button>

            <Button
              size="sm"
              onClick={() => {
                setTestEmailTo(currentUser?.email ?? "");
                setTestEmailSubject("");
                setTestScenario("booking_confirmed");
                setTestEmailOpen(true);
              }}
              className="gap-1.5 h-8 text-xs font-semibold shadow-xs"
            >
              <Sparkles className="size-3.5" />
              <T source="Send test email" />
            </Button>
          </div>
        }
      />

      {/* Streamlined Executive SMTP & Worker Status Bar */}
      <Card className="border-border/60 bg-card/60 shadow-2xs">
        <CardContent className="p-3.5">
          <div className="grid min-w-0 grid-cols-1 items-center gap-x-3 gap-y-2 text-xs sm:grid-cols-2 xl:flex xl:flex-wrap">
              <div className="flex items-center gap-2">
                <StatusBeacon status="emerald" size="sm" />
                <span className="font-semibold text-foreground">
                  <T source="Worker Active" />
                </span>
                <span className="text-muted-foreground font-mono text-[11px]"><T source={"(15s ticker)"} /></span>
              </div>

              <div className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
                <Server className="size-3.5 text-primary shrink-0" />
                <span className="truncate font-medium text-foreground" title={smtpStatus?.host ?? undefined}>{smtpStatus?.host ?? "—"}</span>
                <span className="shrink-0">{smtpStatus ? <T source={":{value0}"} values={{ value0: (smtpStatus.port) }} /> : ""}</span>
                <Badge variant="outline" className="shrink-0 px-1.5 py-0 text-[10px] font-normal">
                  {smtpStatus ? smtpStatus.secure ? t("SSL") : t("TLS") : "—"}
                </Badge>
              </div>

              <div className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
                <Mail className="size-3.5 text-amber-500 shrink-0" />
                <span className="max-w-[200px] truncate" title={smtpStatus?.from ?? undefined}>
                  {smtpStatus?.from ?? "—"}
                </span>
              </div>

              <div className="flex items-center gap-2 xl:ms-auto">
                <span className="text-muted-foreground font-medium"><T source="Dispatched (SMTP):" /></span>
                <span className="font-bold text-foreground">{deliveryRate}%</span>
                <div className="w-16 h-1.5 rounded-full bg-muted overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-500"
                    style={{ width: `${deliveryRate}%` }}
                  />
                </div>
              </div>

              <div className="flex min-h-7 min-w-0 items-center">
              {isLocalMail && (
                <a
                  href="http://localhost:8025"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-primary/10 text-primary font-semibold hover:bg-primary/15 transition-colors"
                >
                  <ExternalLink className="size-3" />
                  <T source="Open Local Mailpit (:8025)" />
                </a>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Metric Cards as Unified Status Filters (No Duplicate Tabs!) */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        <Card
          className={`cursor-pointer transition-all hover:border-primary/50 shadow-2xs ${
            statusFilter === "ALL" ? "border-primary bg-primary/5 ring-1 ring-primary/20" : ""
          }`}
          onClick={() => {
            setStatusFilter("ALL");
            setCursors([null]);
          }}
        >
          <CardContent className="p-3.5">
            <div className="text-[11px] font-medium text-muted-foreground flex items-center justify-between">
              <T source="All Messages" />
              <Layers className="size-3.5 text-muted-foreground" />
            </div>
            <div className="mt-1 text-xl font-bold">{totalTracked}</div>
            <div className="mt-0.5 text-[10px] text-muted-foreground">
              <T source="Total logged" />
            </div>
          </CardContent>
        </Card>

        <Card
          className={`cursor-pointer transition-all hover:border-emerald-500/50 shadow-2xs ${
            statusFilter === "SENT" ? "border-emerald-500 bg-emerald-500/5 ring-1 ring-emerald-500/20" : ""
          }`}
          onClick={() => {
            setStatusFilter("SENT");
            setCursors([null]);
          }}
        >
          <CardContent className="p-3.5">
            <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 flex items-center justify-between">
              <T source="Sent (SMTP)" />
              <CheckCircle2 className="size-3.5 text-emerald-500" />
            </div>
            <div className="mt-1 text-xl font-bold text-emerald-950 dark:text-emerald-200">
              {summary.SENT ?? 0}
            </div>
            <div className="mt-0.5 text-[10px] text-muted-foreground">
              <T source="SMTP accepted" />
            </div>
          </CardContent>
        </Card>

        <Card
          className={`cursor-pointer transition-all hover:border-amber-500/50 shadow-2xs ${
            statusFilter === "PENDING" ? "border-amber-500 bg-amber-500/5 ring-1 ring-amber-500/20" : ""
          }`}
          onClick={() => {
            setStatusFilter("PENDING");
            setCursors([null]);
          }}
        >
          <CardContent className="p-3.5">
            <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 flex items-center justify-between">
              <T source="Queued" />
              <Clock className="size-3.5 text-amber-500" />
            </div>
            <div className="mt-1 text-xl font-bold text-amber-950 dark:text-amber-200">
              {summary.PENDING ?? 0}
            </div>
            <div className="mt-0.5 text-[10px] text-muted-foreground">
              <T source="Awaiting dispatch" />
            </div>
          </CardContent>
        </Card>

        <Card
          className={`cursor-pointer transition-all hover:border-blue-500/50 shadow-2xs ${
            statusFilter === "SENDING" ? "border-blue-500 bg-blue-500/5 ring-1 ring-blue-500/20" : ""
          }`}
          onClick={() => {
            setStatusFilter("SENDING");
            setCursors([null]);
          }}
        >
          <CardContent className="p-3.5">
            <div className="text-[11px] font-semibold text-blue-700 dark:text-blue-400 flex items-center justify-between">
              <T source="Sending" />
              <RotateCw className="size-3.5 text-blue-500 animate-spin" />
            </div>
            <div className="mt-1 text-xl font-bold text-blue-950 dark:text-blue-200">
              {summary.SENDING ?? 0}
            </div>
            <div className="mt-0.5 text-[10px] text-muted-foreground">
              <T source="Leased by worker" />
            </div>
          </CardContent>
        </Card>

        <Card
          className={`cursor-pointer transition-all hover:border-rose-500/50 shadow-2xs ${
            statusFilter === "FAILED" ? "border-rose-500 bg-rose-500/5 ring-1 ring-rose-500/20" : ""
          }`}
          onClick={() => {
            setStatusFilter("FAILED");
            setCursors([null]);
          }}
        >
          <CardContent className="p-3.5">
            <div className="text-[11px] font-semibold text-rose-700 dark:text-rose-400 flex items-center justify-between">
              <T source="Failed" />
              <XCircle className="size-3.5 text-rose-500" />
            </div>
            <div className="mt-1 text-xl font-bold text-rose-950 dark:text-rose-200">
              {summary.FAILED ?? 0}
            </div>
            <div className="mt-0.5 text-[10px] text-muted-foreground">
              <T source="Needs attention" />
            </div>
          </CardContent>
        </Card>

        <Card
          className={`cursor-pointer transition-all hover:border-slate-500/50 shadow-2xs ${
            statusFilter === "EXPIRED" ? "border-slate-500 bg-slate-500/5 ring-1 ring-slate-500/20" : ""
          }`}
          onClick={() => {
            setStatusFilter("EXPIRED");
            setCursors([null]);
          }}
        >
          <CardContent className="p-3.5">
            <div className="text-[11px] font-medium text-muted-foreground flex items-center justify-between">
              <T source="Expired" />
              <Trash2 className="size-3.5 text-muted-foreground" />
            </div>
            <div className="mt-1 text-xl font-bold">
              {summary.EXPIRED ?? 0}
            </div>
            <div className="mt-0.5 text-[10px] text-muted-foreground">
              <T source="Timed out" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Main Queue Card with Clean Controls */}
      <Card className="shadow-xs border-border/70 overflow-x-clip">
        <CardHeader className="border-b border-border/40 py-3.5 px-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <CardTitle className="text-sm font-semibold">
                <T source="Outbound Dispatch Queue" />
              </CardTitle>
              <Badge variant="secondary" className="text-xs font-normal">
                {filteredItems.length} <T source="in view" />
              </Badge>
              {statusFilter !== "ALL" && (
                <Badge variant="outline" className="text-xs font-semibold">
                  {statusLabels[statusFilter] ?? ""}
                </Badge>
              )}
            </div>

            {/* Clean Controls (Search, Category Filter & Bulk Action Buttons) */}
            <div className="flex flex-wrap items-center gap-2">
              {/* Category Filter Dropdown */}
              <Select
                aria-label={t("Filter by category")}
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="h-9 w-40 rounded-xl border border-input/80 bg-background px-2.5 text-xs font-medium shadow-2xs"
              >
                <option value="ALL">{t("All Categories")}</option>
                <option value="VOUCHER">{t("Vouchers")}</option>
                <option value="BOOKING">{t("Bookings")}</option>
                <option value="PICKUP">{t("Pickups")}</option>
                <option value="PARTNER">{t("Partners")}</option>
                <option value="FINANCE">{t("Finance")}</option>
                <option value="SECURITY">{t("Security")}</option>
              </Select>

              {/* Search Box */}
              <div className="relative w-full sm:w-64">
                <Search className="absolute start-2.5 top-2.5 size-3.5 text-muted-foreground" />
                <Input
                  type="search"
                  placeholder={translateUi("Filter recipient or subject…")}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="ps-8 pe-8 h-8 text-xs"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    className="absolute end-2.5 top-2.5 text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3" />
                  </button>
                )}
              </div>

              {/* Bulk Actions: Retry All Failed */}
              {(summary.FAILED ?? 0) > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={retryingAll}
                  onClick={() => void handleRetryAllFailed()}
                  className="h-8 text-xs gap-1.5 text-rose-600 border-rose-300 dark:border-rose-800 hover:bg-rose-50 dark:hover:bg-rose-950/20"
                >
                  <RotateCw className={`size-3 ${retryingAll ? "animate-spin" : ""}`} />
                  <T source="Retry All Failed" /> ({summary.FAILED})
                </Button>
              )}

              {/* Bulk Actions: Clear Expired */}
              {(summary.EXPIRED ?? 0) > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={clearingExpired}
                  onClick={() => void handleClearExpired()}
                  className="h-8 text-xs gap-1.5 text-muted-foreground hover:text-foreground"
                >
                  <Trash2 className="size-3" />
                  <T source="Clear Expired" />
                </Button>
              )}
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {loading && !filteredItems.length ? (
            <div className="min-h-64" role="status" aria-busy="true" aria-label={translateUi("Loading email dispatch log…")}>
              {/* Desktop Table Skeleton */}
              <div className="hidden md:block">
                <table className="w-full border-separate border-spacing-0 text-start text-xs">
                  <thead className="select-none bg-muted/30">
                    <tr className="text-muted-foreground font-semibold">
                      <th scope="col" className="py-2.5 ps-5 pe-3 text-start font-semibold border-b border-border/80">
                        <T source="Dispatched (Cairo)" />
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-start font-semibold border-b border-border/80">
                        <T source="Recipient" />
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-start font-semibold border-b border-border/80">
                        <T source="Subject & Type" />
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-start font-semibold border-b border-border/80">
                        <T source="Status" />
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-center font-semibold border-b border-border/80">
                        <T source="Attempts" />
                      </th>
                      <th scope="col" className="py-2.5 pe-5 ps-3 text-end font-semibold border-b border-border/80">
                        <T source="Actions" />
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40">
                    {[0, 1, 2, 3, 4].map((i) => (
                      <tr key={i} className="hover:bg-muted/10 transition">
                        <td className="py-3 ps-5 pe-3">
                          <Skeleton className="h-4 w-28 rounded-md" />
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-2">
                            <Skeleton className="size-6 rounded-full shrink-0" />
                            <Skeleton className="h-4 w-32 rounded-md" />
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <div className="space-y-1">
                            <Skeleton className="h-4 w-48 rounded-md" />
                            <Skeleton className="h-3 w-20 rounded" />
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <Skeleton className="h-5 w-20 rounded-full" />
                        </td>
                        <td className="px-3 py-3 text-center">
                          <Skeleton className="h-4 w-8 rounded-md mx-auto" />
                        </td>
                        <td className="py-3 pe-5 ps-3 text-end">
                          <Skeleton className="h-7 w-16 rounded-xl ml-auto" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card Skeleton */}
              <div className="space-y-3 p-3 md:hidden">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="rounded-2xl border border-border/80 bg-card p-4 space-y-3 shadow-2xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Skeleton className="size-7 rounded-full shrink-0" />
                        <div className="space-y-1">
                          <Skeleton className="h-4 w-32 rounded-md" />
                          <Skeleton className="h-3 w-20 rounded font-mono" />
                        </div>
                      </div>
                      <Skeleton className="h-5 w-18 rounded-full shrink-0" />
                    </div>
                    <div className="space-y-1 pt-1">
                      <Skeleton className="h-4 w-4/5 rounded-md" />
                      <Skeleton className="h-3 w-1/3 rounded opacity-70" />
                    </div>
                    <div className="flex items-center justify-between pt-2.5 border-t border-border/50">
                      <Skeleton className="h-3.5 w-24 rounded" />
                      <Skeleton className="h-7 w-20 rounded-xl" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <>
              {/* Desktop Table View (>= md) */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full border-separate border-spacing-0 text-start text-xs">
              <thead className="select-none bg-muted/30">
                <tr className="text-muted-foreground font-semibold">
                  <th scope="col" className="py-2.5 ps-5 pe-3 text-start font-semibold border-b border-border/80">
                    <T source="Dispatched (Cairo)" />
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-start font-semibold border-b border-border/80">
                    <T source="Recipient" />
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-start font-semibold border-b border-border/80">
                    <T source="Subject & Type" />
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-start font-semibold border-b border-border/80">
                    <T source="Status" />
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-center font-semibold border-b border-border/80">
                    <T source="Attempts" />
                  </th>
                  <th scope="col" className="py-2.5 pe-5 ps-3 text-end font-semibold border-b border-border/80">
                    <T source="Actions" />
                  </th>
                </tr>
              </thead>
              <tbody className="[&_td]:border-b [&_td]:border-border/30 [&_tr:last-child_td]:border-b-0">
                {filteredItems.map((item) => (
                  <tr
                    key={item.id}
                    className="group transition-colors hover:bg-muted/30"
                  >
                    <td className="py-2.5 ps-5 pe-3 whitespace-nowrap text-muted-foreground">
                      <div className="font-mono text-[11px] text-foreground">
                        {formatDate(item.createdAt)}
                      </div>
                      {item.sentAt && (
                        <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium">
                          {t("Accepted {time}", { time: formatDate(item.sentAt) })}
                        </div>
                      )}
                    </td>

                    <td className="px-3 py-2.5 max-w-[230px]">
                      {item.recipient ? (
                        <div className="flex items-center gap-2">
                          <span className="flex size-5.5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[10px] font-semibold text-primary">
                            {item.recipient.slice(0, 1).toUpperCase()}
                          </span>
                          <span
                            className="font-medium text-foreground truncate block max-w-[160px]"
                            title={item.recipient}
                          >
                            {item.recipient}
                          </span>
                          <button
                            type="button"
                            onClick={() => copyToClipboard(item.recipient!, `rec-${item.id}`)}
                            className="opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-foreground shrink-0"
                            title={t("Copy email")}
                          >
                            {copiedId === `rec-${item.id}` ? (
                              <Check className="size-3 text-emerald-500" />
                            ) : (
                              <Copy className="size-3" />
                            )}
                          </button>
                        </div>
                      ) : (
                        <span className="italic text-muted-foreground">
                          {item.status === "SENT" ? t("Dispatched Recipient") : t("Protected Payload")}
                        </span>
                      )}
                    </td>

                    <td className="px-3 py-2.5 max-w-[360px]">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {renderCategoryBadge(item.subject, item.category)}
                          {item.hasAttachments && (
                            item.attachmentsAvailable ? (
                              <Badge variant="secondary" className="gap-1 px-1.5 py-0 text-[10px] font-medium bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20" title={t("Attachment file is available to download")}>
                                <Paperclip className="size-2.5" />
                                <T source="PDF Attached" />
                              </Badge>
                            ) : (
                              <Badge variant="secondary" className="gap-1 px-1.5 py-0 text-[10px] font-medium bg-muted text-muted-foreground border-border/50" title={t("Attachment was sent; payload content purged")}>
                                <Paperclip className="size-2.5" />
                                <T source="PDF Sent (Purged)" />
                              </Badge>
                            )
                          )}
                        </div>
                        {item.subject ? (
                          <span
                            className="font-medium text-foreground truncate block max-w-[330px]"
                            title={item.subject}
                          >
                            {item.subject}
                          </span>
                        ) : (
                          <span className="text-muted-foreground font-mono text-[11px]">
                            {item.id.slice(0, 8)}…
                          </span>
                        )}
                      </div>
                      {item.lastError && (
                        <p className="mt-0.5 text-[10px] text-destructive truncate max-w-[330px]" title={item.lastError}>
                          {item.lastError}
                        </p>
                      )}
                    </td>

                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          item.status === "SENT"
                            ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                            : item.status === "SENDING"
                            ? "bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300"
                            : item.status === "PENDING"
                            ? "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300"
                            : item.status === "FAILED"
                            ? "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300"
                            : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {item.status === "SENT" && <CheckCircle2 className="size-3" />}
                        {item.status === "SENDING" && <RotateCw className="size-3 animate-spin" />}
                        {item.status === "PENDING" && <Clock className="size-3" />}
                        {item.status === "FAILED" && <XCircle className="size-3" />}
                        {statusLabels[item.status] ?? t(item.status)}
                      </span>
                    </td>

                    <td className="px-3 py-2.5 text-center whitespace-nowrap">
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {item.attempts} / 8
                      </span>
                    </td>

                    <td className="py-2.5 pe-5 ps-3 text-end whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => void handleOpenPreview(item.id)}
                          className="h-7 px-2 text-xs gap-1 hover:bg-muted"
                          title={t("Preview email")}
                        >
                          <Eye className="size-3.5" />
                          <T source="Preview" />
                        </Button>

                        {/* Forward / Resend button */}
                        {item.hasPayload && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleOpenForward(item.id, item.recipient)}
                            className="h-7 px-2 text-xs gap-1 text-muted-foreground hover:text-foreground"
                            title={t("Forward or resend to another email")}
                          >
                            <Forward className="size-3.5" />
                            <T source="Forward" />
                          </Button>
                        )}

                        {(item.status === "FAILED" || item.status === "EXPIRED") && item.hasPayload && (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={retryingId === item.id}
                            onClick={() => void handleRetry(item.id)}
                            className="h-7 px-2 text-xs gap-1 text-primary border-primary/30 hover:bg-primary/5"
                            title={t("Retry delivery")}
                          >
                            <RotateCw className={`size-3.5 ${retryingId === item.id ? "animate-spin" : ""}`} />
                            <T source="Retry" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Card Flow View (< md) */}
          <div className="space-y-3 p-3 md:hidden">
            {filteredItems.map((item) => (
              <div
                key={item.id}
                className="rounded-2xl border border-border/80 bg-card p-4 space-y-3 shadow-2xs"
              >
                {/* Header: Recipient & Delivery Status */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                      {item.recipient ? item.recipient.slice(0, 1).toUpperCase() : translateUi("P")}
                    </span>
                    <div className="min-w-0">
                      <p className="font-semibold text-xs text-foreground truncate max-w-[170px]" title={item.recipient ?? ""}>
                        {item.recipient ?? (item.status === "SENT" ? t("Dispatched Recipient") : t("Protected Payload"))}
                      </p>
                      <p className="text-[10px] font-mono text-muted-foreground">
                        {formatDate(item.createdAt)}
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 flex items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        item.status === "SENT"
                          ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                          : item.status === "SENDING"
                          ? "bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300"
                          : item.status === "PENDING"
                          ? "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300"
                          : item.status === "FAILED"
                          ? "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300"
                          : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {item.status === "SENT" && <CheckCircle2 className="size-2.5" />}
                      {item.status === "SENDING" && <RotateCw className="size-2.5 animate-spin" />}
                      {item.status === "PENDING" && <Clock className="size-2.5" />}
                      {item.status === "FAILED" && <XCircle className="size-2.5" />}
                      {statusLabels[item.status] ?? t(item.status)}
                    </span>
                    <span className="font-mono text-[10px] text-muted-foreground bg-muted/60 px-1.5 py-0.5 rounded">
                      {item.attempts}/8
                    </span>
                  </div>
                </div>

                {/* Body: Subject & Category */}
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {renderCategoryBadge(item.subject, item.category)}
                    {item.hasAttachments && (
                      <Badge variant="secondary" className="gap-1 px-1.5 py-0 text-[10px] font-medium bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20">
                        <Paperclip className="size-2.5" />
                        <T source="PDF" />
                      </Badge>
                    )}
                  </div>
                  <p className="font-medium text-xs text-foreground leading-snug line-clamp-2">
                    {item.subject || item.id}
                  </p>
                  {item.lastError && (
                    <p className="text-[10px] text-destructive leading-tight line-clamp-2">
                      {item.lastError}
                    </p>
                  )}
                </div>

                {/* Footer: Actions */}
                <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/60">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void handleOpenPreview(item.id)}
                    className="h-7.5 px-2.5 text-xs gap-1 rounded-xl"
                  >
                    <Eye className="size-3" />
                    <T source="Preview" />
                  </Button>
                  {item.hasPayload && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleOpenForward(item.id, item.recipient)}
                      className="h-7.5 px-2.5 text-xs gap-1 rounded-xl"
                    >
                      <Forward className="size-3" />
                      <T source="Forward" />
                    </Button>
                  )}
                  {(item.status === "FAILED" || item.status === "EXPIRED") && item.hasPayload && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={retryingId === item.id}
                      onClick={() => void handleRetry(item.id)}
                      className="h-7.5 px-2.5 text-xs gap-1 rounded-xl text-primary border-primary/30"
                    >
                      <RotateCw className={`size-3 ${retryingId === item.id ? "animate-spin" : ""}`} />
                      <T source="Retry" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
          </>
          )}

          {queueError && <FormAlert variant="error" message={queueError} className="m-4"
            action={{ label: <T source="Retry" />, onClick: () => setRefreshKey(key => key + 1) }}>
            {filteredItems.length > 0 && <T source="Showing the last loaded results." />}
          </FormAlert>}
          {!filteredItems.length && !loading && !queueError && loadedQueueKey === queueKey && (
            <div className="flex flex-col items-center justify-center p-12 text-center text-sm text-muted-foreground">
              <Mail className="size-9 text-muted-foreground/30 mb-2.5" />
              <p className="font-medium text-foreground">
                <T source="No messages match current criteria." />
              </p>
              <p className="mt-1 text-xs">
                <T source="Try clearing filters or send a test scenario email to verify." />
              </p>
            </div>
          )}

          {/* Pagination */}
          <div className="flex items-center justify-between border-t border-border/40 px-5 py-2.5">
            <div className="text-xs text-muted-foreground">
              <T source="Showing {count} items" values={{ count: String(filteredItems.length) }} />
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={loading || cursors.length <= 1}
                onClick={() => setCursors((c) => c.slice(0, -1))}
                className="h-7 text-xs"
              >
                <T source="Previous" />
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={loading || !nextCursor}
                onClick={() => setCursors((c) => [...c, nextCursor])}
                className="h-7 text-xs"
              >
                <T source="Next" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Rich Email Preview Modal with Device Toggle & Attachment Downloader */}
      <DialogRoot open={previewOpen} onOpenChange={handlePreviewOpenChange}>
        <DialogContent className="w-[calc(100vw-1rem)] sm:w-full sm:max-w-3xl max-h-[92vh] flex flex-col p-0">
          <DialogHeader className="px-4 py-2.5 sm:px-6 sm:py-3.5">
            <div className="flex items-center justify-between pe-6 sm:pe-8 gap-2">
              <DialogTitle className="flex items-center gap-2 text-base font-bold truncate">
                <Eye className="size-4.5 text-primary shrink-0" />
                <span className="truncate"><T source="Email Preview" /></span>
              </DialogTitle>
              {previewData?.to && (
                <Badge variant="outline" className="text-[11px] sm:text-xs font-normal shrink-0">
                  {statusLabels[previewData.status] ?? t(previewData.status)}
                </Badge>
              )}
            </div>
            <DialogDescription asChild>
              <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                {previewData?.id ? (
                  <div className="flex items-center gap-1.5 max-w-full">
                    <span className="shrink-0 font-medium"><T source="ID:" /></span>
                    <span className="font-mono text-[11px] truncate select-all">{previewData.id}</span>
                    <button
                      type="button"
                      onClick={() => copyToClipboard(previewData.id, "preview-id")}
                      className="text-muted-foreground hover:text-foreground p-0.5 rounded transition-colors shrink-0"
                      title={t("Copy ID")}
                    >
                      {copiedId === "preview-id" ? <Check className="size-3 text-emerald-500" /> : <Copy className="size-3" />}
                    </button>
                  </div>
                ) : (
                  <span><T source="Loading message payload…" /></span>
                )}
              </div>
            </DialogDescription>
          </DialogHeader>

          <DialogBody className="space-y-2.5 px-3.5 py-2.5 sm:px-6 sm:py-3.5">
            {previewLoading && (
              <div className="flex flex-col items-center justify-center py-14 gap-2.5">
                <RotateCw className="size-7 animate-spin text-primary" />
                <span className="text-xs text-muted-foreground"><T source="Loading message payload…" /></span>
              </div>
            )}

            {!previewLoading && previewData && (
              <>
                {previewData.purged ? (
                  <div className="rounded-xl border border-sky-500/20 bg-sky-50/50 p-4 text-start dark:bg-sky-950/20">
                    <div className="flex items-start gap-3">
                      <ShieldCheck className="size-4.5 text-sky-600 dark:text-sky-400 mt-0.5 shrink-0" />
                      <div>
                        <h4 className="font-semibold text-xs text-sky-950 dark:text-sky-200">
                          <T source="Email Payload Securely Purged" />
                        </h4>
                        <p className="mt-1 text-xs text-sky-900/80 dark:text-sky-300 leading-relaxed">
                          <T source="In compliance with minimal-retention security policies, raw payload contents and credentials were encrypted and purged from storage after SMTP server acceptance." />
                        </p>
                        <div className="mt-2.5 flex items-center gap-4 text-xs font-mono text-muted-foreground">
                          <span>{t("Status: {status}", { status: statusLabels[previewData.status] ?? previewData.status })}</span>
                          <span>•</span>
                          <span>{t("Attempts: {count}", { count: String(previewData.attempts) })}</span>
                          {previewData.sentAt && (
                            <>
                              <span>•</span>
                              <span>{t("Sent: {time}", { time: formatDate(previewData.sentAt) })}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Clean & Compact Message Header Information */}
                    <div className="rounded-xl border border-border/70 bg-muted/20 p-2.5 sm:p-3 space-y-2 text-xs">
                      {/* Subject as Headline */}
                      <div className="flex items-start gap-2">
                        <div className="flex items-center gap-2 flex-wrap min-w-0 flex-1">
                          {renderCategoryBadge(previewData.subject)}
                          <span className="font-bold text-foreground text-xs sm:text-sm leading-snug">
                            {previewData.subject}
                          </span>
                        </div>
                      </div>

                      {/* Recipient & Dispatched in Single Balanced Row */}
                      <div className="flex items-center justify-between flex-wrap gap-x-4 gap-y-1.5 text-xs pt-2 border-t border-border/40">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-muted-foreground font-medium shrink-0"><T source="To:" /></span>
                          <span className="font-semibold text-foreground truncate select-all">{previewData.to}</span>
                          <button
                            type="button"
                            onClick={() => previewData.to && copyToClipboard(previewData.to, "preview-to")}
                            className="text-muted-foreground hover:text-foreground shrink-0 p-0.5 rounded transition-colors"
                            title={t("Copy email")}
                          >
                            {copiedId === "preview-to" ? <Check className="size-3 text-emerald-500" /> : <Copy className="size-3" />}
                          </button>
                        </div>

                        <div className="flex items-center gap-1.5 text-[11px] font-mono text-muted-foreground shrink-0">
                          <Clock className="size-3 text-muted-foreground/70 shrink-0" />
                          <span>{formatDate(previewData.createdAt)}</span>
                        </div>
                      </div>

                      {/* Direct Attachment Downloader Badges */}
                      {previewData.attachments.length > 0 && (
                        <div className="pt-2 border-t border-border/40 flex items-center gap-1.5 flex-wrap">
                          <Paperclip className="size-3 text-muted-foreground shrink-0" />
                          <span className="text-muted-foreground font-medium shrink-0"><T source="Attachments:" /></span>
                          {previewData.attachments.map((att, idx) => (
                            att.available !== false ? (
                              <a
                                key={idx}
                                href={`/api/platform/mail-delivery/${encodeURIComponent(previewData.id)}/attachment/${encodeURIComponent(att.filename)}`}
                                target="_blank"
                                rel="noreferrer"
                                download={att.filename}
                                className="inline-flex items-center gap-1 py-0.5 px-2 rounded-lg border bg-card hover:bg-muted text-[11px] font-medium text-foreground transition-colors"
                              >
                                <FileCheck2 className="size-3 text-emerald-500 shrink-0" />
                                <span className="truncate max-w-[130px] sm:max-w-none">{att.filename}</span>
                                <Download className="size-2.5 text-primary ml-0.5 shrink-0" />
                              </a>
                            ) : (
                              <span
                                key={idx}
                                className="inline-flex items-center gap-1 py-0.5 px-2 rounded-lg border bg-muted/50 text-[11px] font-medium text-muted-foreground"
                                title={t("Attachment was delivered with original email, but payload bytes are purged.")}
                              >
                                <FileCheck2 className="size-3 text-muted-foreground shrink-0" />
                                <span className="truncate max-w-[130px] sm:max-w-none">{att.filename}</span>
                                <span className="text-[10px] italic">({t("Purged")})</span>
                              </span>
                            )
                          ))}
                        </div>
                      )}
                    </div>

                    {/* View Mode & Device Controls */}
                    <div className="flex items-center justify-between border-b border-border/60 pb-2 pt-0.5 gap-2">
                      <div className="flex items-center gap-1">
                        <Button
                          variant={previewTab === "html" ? "secondary" : "ghost"}
                          size="sm"
                          onClick={() => setPreviewTab("html")}
                          className="h-7 text-xs px-2 sm:px-3 gap-1 sm:gap-1.5"
                        >
                          <Monitor className="size-3" />
                          <span className="hidden sm:inline"><T source="Branded HTML Preview" /></span>
                          <span className="sm:hidden"><T source="Preview" /></span>
                        </Button>
                        <Button
                          variant={previewTab === "text" ? "secondary" : "ghost"}
                          size="sm"
                          onClick={() => setPreviewTab("text")}
                          className="h-7 text-xs px-2 sm:px-3 gap-1 sm:gap-1.5"
                        >
                          <FileText className="size-3" />
                          <span className="hidden sm:inline"><T source="Plain Text Body" /></span>
                          <span className="sm:hidden"><T source="Text" /></span>
                        </Button>
                        <Button
                          variant={previewTab === "source" ? "secondary" : "ghost"}
                          size="sm"
                          onClick={() => setPreviewTab("source")}
                          className="h-7 text-xs px-2 sm:px-3 gap-1 sm:gap-1.5"
                        >
                          <Code2 className="size-3" />
                          <span className="hidden sm:inline"><T source="HTML Source" /></span>
                          <span className="sm:hidden"><T source="Source" /></span>
                        </Button>
                      </div>

                      {previewTab === "html" && (
                        <div className="hidden sm:flex items-center gap-0.5 rounded-md border p-0.5 bg-muted/30 shrink-0">
                          <button
                            type="button"
                            onClick={() => setPreviewDevice("desktop")}
                            className={`p-1 rounded text-xs transition-colors ${
                              previewDevice === "desktop" ? "bg-background shadow-2xs text-foreground" : "text-muted-foreground"
                            }`}
                            title={t("Desktop View")}
                          >
                            <Monitor className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setPreviewDevice("mobile")}
                            className={`p-1 rounded text-xs transition-colors ${
                              previewDevice === "mobile" ? "bg-background shadow-2xs text-foreground" : "text-muted-foreground"
                            }`}
                            title={t("Mobile View (375px)")}
                          >
                            <Smartphone className="size-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Preview Viewport */}
                    {previewTab === "html" && previewData.html && (
                      <div className="flex justify-center bg-muted/30 p-1 sm:p-2.5 rounded-xl border">
                        <div
                          className={`rounded-lg border overflow-hidden bg-white shadow-xs transition-all duration-300 ${
                            previewDevice === "mobile" ? "w-full max-w-[375px]" : "w-full"
                          }`}
                        >
                          <iframe
                            title={t("Email HTML Preview")}
                            srcDoc={preparePreviewHtml(previewData.html)}
                            className="w-full h-[390px] sm:h-[480px] border-none"
                            sandbox="allow-same-origin"
                          />
                        </div>
                      </div>
                    )}

                    {previewTab === "text" && (
                      <div className="rounded-xl border bg-muted/30 p-3 sm:p-4 font-mono text-xs whitespace-pre-wrap max-h-[390px] sm:max-h-[480px] overflow-y-auto leading-relaxed select-all">
                        {previewData.body}
                      </div>
                    )}

                    {previewTab === "source" && (
                      <div className="rounded-xl border bg-slate-950 text-slate-100 p-3 sm:p-4 font-mono text-[11px] whitespace-pre-wrap max-h-[390px] sm:max-h-[480px] overflow-y-auto leading-relaxed select-all">
                        {previewData.html}
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </DialogBody>

          <DialogFooter className="flex flex-row items-center justify-end gap-2 px-3.5 py-2.5 sm:px-6 sm:py-3.5 border-t border-border/60 bg-muted/20 w-full">
            <DialogClose asChild>
              <Button variant="outline" size="sm" className="h-8 text-xs">
                <T source="Close" />
              </Button>
            </DialogClose>
            {previewData?.to && !previewData.purged ? (
              <Button
                variant="default"
                size="sm"
                onClick={() => {
                  setPreviewOpen(false);
                  handleOpenForward(previewData.id, previewData.to, previewData.sensitivity);
                }}
                className="gap-1.5 text-xs h-8"
              >
                <Forward className="size-3.5" />
                <T source="Forward or Resend" />
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </DialogRoot>

      {/* Forward / Resend Email Modal (Decision B21) */}
      <DialogRoot open={forwardOpen} onOpenChange={setForwardOpen}>
        <DialogContent className="max-w-lg">
          <form onSubmit={(e) => void handleSendForward(e)}>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Forward className="size-4.5 text-primary" />
                <T source="Resend or Forward Message" />
              </DialogTitle>
              <DialogDescription>
                <T source="Safely resend to the verified original recipient or authorize external forwarding under Decision B21 traveler privacy controls." />
              </DialogDescription>
            </DialogHeader>

            <DialogBody className="space-y-4">
              {/* Mode Selection */}
              <div className="grid grid-cols-2 gap-2 p-1 bg-muted/40 rounded-lg border text-xs font-medium">
                <button
                  type="button"
                  onClick={() => setForwardMode("resend")}
                  className={`py-1.5 px-3 rounded-md transition-colors flex items-center justify-center gap-1.5 ${
                    forwardMode === "resend"
                      ? "bg-background shadow-xs text-foreground font-semibold"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <ShieldCheck className="size-3.5 text-emerald-600" />
                  <T source="Resend to Recipient" />
                </button>
                <button
                  type="button"
                  onClick={() => setForwardMode("external")}
                  className={`py-1.5 px-3 rounded-md transition-colors flex items-center justify-center gap-1.5 ${
                    forwardMode === "external"
                      ? "bg-background shadow-xs text-foreground font-semibold"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <ExternalLink className="size-3.5 text-amber-600" />
                  <T source="Forward Externally" />
                  {!isPlatformOwner && (
                    <Badge variant="outline" className="text-[10px] py-0 px-1 border-amber-400 text-amber-700 bg-amber-50 dark:bg-amber-950/40">
                      <T source="Owner" />
                    </Badge>
                  )}
                </button>
              </div>

              {/* Sensitivity Banner */}
              {forwardSensitivity?.containsGuestData && (
                <div className="p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg text-xs space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-300">
                    <AlertCircle className="size-4 shrink-0 text-amber-600" />
                    <T source="Traveler Privacy & Operational Data Notice" />
                  </div>
                  <p className="text-amber-700 dark:text-amber-400 text-[11px] leading-relaxed">
                    <T source="This communication contains traveler documents (vouchers, passenger identities, or booking details). Decision B21 requires all external forwarding to be authorized by a Platform Owner with an audit reason." />
                  </p>
                </div>
              )}

              {forwardMode === "resend" ? (
                /* Mode 1: Safe Resend */
                <div className="space-y-3">
                  <div className="p-3 bg-muted/30 border rounded-lg space-y-1">
                    <span className="text-[11px] font-medium text-muted-foreground block">
                      <T source="Verified Original Recipient" />
                    </span>
                    <div className="flex items-center gap-2">
                      <Mail className="size-4 text-emerald-600" />
                      <span className="text-xs font-semibold text-foreground font-mono">
                        {forwardOriginalRecipient || <T source="Original recipient address" />}
                      </span>
                    </div>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    <T source="Dispatches an exact copy with branded HTML and PDF attachments directly to the original agency address. Operational staff are permitted to execute safe resends." />
                  </p>
                </div>
              ) : (
                /* Mode 2: External Forward (Decision B21) */
                <div className="space-y-3">
                  {!isPlatformOwner ? (
                    <div className="p-3 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-lg text-xs space-y-1.5">
                      <div className="flex items-center gap-1.5 font-semibold text-red-800 dark:text-red-300">
                        <AlertCircle className="size-4 shrink-0 text-red-600" />
                        <T source="Platform Owner Authorization Required" />
                      </div>
                      <p className="text-red-700 dark:text-red-400 text-[11px] leading-relaxed">
                        <T source="Per Decision B21, operational emails containing guest documents may only be forwarded outside verified agency channels by Platform Owners. Please use Resend to Verified Recipient or request an owner to authorize." />
                      </p>
                    </div>
                  ) : (
                    <>
                      <div>
                        <label className="text-xs font-semibold text-foreground block mb-1.5">
                          <T source="External Recipient Address" />
                        </label>
                        <Input
                          type="email"
                          required
                          placeholder={translateUi("external-recipient@example.com")}
                          value={forwardTargetEmail}
                          onChange={(e) => setForwardTargetEmail(e.target.value)}
                          disabled={forwardSending}
                          className="text-xs"
                        />
                      </div>

                      <div>
                        <label className="text-xs font-semibold text-foreground block mb-1.5">
                          <T source="Documented Business Justification (minimum 10 characters)" />
                        </label>
                        <Input
                          type="text"
                          required
                          placeholder={translateUi("e.g. Forwarded to partner operations backup desk upon agency request")}
                          value={forwardReason}
                          onChange={(e) => setForwardReason(e.target.value)}
                          disabled={forwardSending}
                          className="text-xs"
                        />
                        <span className="text-[11px] text-muted-foreground mt-1 block">
                          <T source="Permanent audit trail event will be recorded under Decision B21." />
                        </span>
                      </div>
                    </>
                  )}
                </div>
              )}
            </DialogBody>

            <DialogFooter>
              <DialogClose asChild>
                <Button variant="outline" size="sm" disabled={forwardSending}>
                  <T source="Cancel" />
                </Button>
              </DialogClose>
              <Button
                type="submit"
                size="sm"
                disabled={
                  forwardSending ||
                  (forwardMode === "resend" && !forwardOriginalRecipient.trim()) ||
                  (forwardMode === "external" && (!isPlatformOwner || !forwardTargetEmail.trim() || forwardReason.trim().length < 10))
                }
                className="gap-2"
              >
                <Send className={`size-3.5 ${forwardSending ? "animate-spin" : ""}`} />
                {forwardMode === "resend" ? <T source="Resend to Recipient" /> : <T source="Authorize External Forward" />}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </DialogRoot>

      {/* Advanced Scenario Dispatcher Modal */}
      <DialogRoot open={testEmailOpen} onOpenChange={setTestEmailOpen}>
        <DialogContent className="max-w-xl">
          <form onSubmit={(e) => void handleSendTestEmail(e)}>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Sparkles className="size-4.5 text-primary" />
                <T source="Send test email" />
              </DialogTitle>
              <DialogDescription>
                <T source="Send a clearly marked test message to verify SMTP delivery." />
              </DialogDescription>
            </DialogHeader>

            <DialogBody className="space-y-4">
              {smtpStatus?.testScenariosEnabled && (
                <div className="space-y-1.5">
                  <label htmlFor="mail-test-scenario" className="block text-xs font-semibold">
                    <T source="Staging test scenario" />
                  </label>
                  <Select id="mail-test-scenario" value={testScenario} disabled={testEmailSending}
                    onChange={event => setTestScenario(event.target.value as TestScenario)}>
                    <option value="custom">{t("SMTP delivery check")}</option>
                    <option value="booking_confirmed">{t("Booking confirmation preview")}</option>
                    <option value="pickup_scheduled">{t("Pickup notification preview")}</option>
                    <option value="partner_invite">{t("Partner invitation preview")}</option>
                    <option value="statement_issued">{t("Statement notification preview")}</option>
                    <option value="password_reset">{t("Password reset preview")}</option>
                  </Select>
                </div>
              )}

              {/* Target Recipient Input */}
              <div>
                <label htmlFor="mail-test-recipient" className="text-xs font-semibold text-foreground block mb-1.5">
                  <T source="Recipient Email Address" />
                </label>
                <Input
                  id="mail-test-recipient"
                  type="email"
                  required
                  placeholder={translateUi("admin@example.com")}
                  value={testEmailTo}
                  onChange={(e) => setTestEmailTo(e.target.value)}
                  disabled={testEmailSending}
                  className="text-xs"
                />
              </div>

              {/* Subject Input (Optional Custom Override) */}
              <div>
                <label htmlFor="mail-test-subject" className="text-xs font-semibold text-foreground block mb-1.5">
                  <T source="Subject (optional)" />
                </label>
                <Input
                  id="mail-test-subject"
                  type="text"
                  maxLength={193}
                  placeholder={translateUi("SMTP delivery check")}
                  value={testEmailSubject}
                  onChange={(e) => setTestEmailSubject(e.target.value)}
                  disabled={testEmailSending}
                  className="text-xs"
                />
              </div>
            </DialogBody>

            <DialogFooter>
              <DialogClose asChild>
                <Button variant="outline" size="sm" disabled={testEmailSending}>
                  <T source="Cancel" />
                </Button>
              </DialogClose>
              <Button type="submit" size="sm" disabled={testEmailSending || !testEmailTo.trim()} className="gap-2">
                <Send className={`size-3.5 ${testEmailSending ? "animate-spin" : ""}`} />
                <T source="Send test email" />
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </DialogRoot>
    </div>
  );
}
