"use client";
import { uiDateTimeFormat } from "@/lib/locale-format";
import { requestErrorMessage, fetchApiResponse as fetch } from "@/lib/api-fetch";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { T, useT, useLocalization } from "@/components/localization-provider";
import { Button } from "@/components/access-button";
import { Input } from "@/components/ui/input";
import { SearchInput } from "@/components/ui/search-input";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/ui/toast";
import { StorageMonitor } from "@/components/storage-monitor";
import { useAccess } from "@/components/access-provider";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CalendarCheck2,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Copy,
  Cpu,
  Gauge,
  HardDrive,
  LoaderCircle,
  Mail,
  PackageOpen,
  Play,
  RefreshCw,
  RotateCcw,
  Server,
  ShieldCheck,
  WalletCards,
  Workflow,
} from "lucide-react";
import { cn } from "@/lib/utils";

type Job = {
  name: string;
  status: string;
  startedAt: string;
  finishedAt: string | null;
  durationMs?: number | null;
  consecutiveFailures: number;
  lastError: string | null;
  diagnostic?: Record<string, unknown> | null;
};

type Ops = {
  environment: string;
  nodeVersion: string;
  databaseVersion: string;
  checkedAt: string;
  jobs: Job[];
  platformMfaRequired: boolean;
  privateStorageConfigured: boolean;
  encryptionConfigured: boolean;
  metrics?: {
    requests: number;
    statusCounts: { "5xx": number };
    totalDurationMs: number;
    totalDbOperations: number;
    memoryBytes: { rss: number };
  };
};

type TimingReview = {
  id: string;
  officialReference: string | null;
  serviceDate: string | null;
  serviceTimingReviewReason: string;
  serviceStartsAt: string | null;
  version: number;
  product: { name: string } | null;
};

function TimingResolution({
  booking,
  onResolved,
}: Readonly<{
  booking: TimingReview;
  onResolved: () => void;
}>) {
  const saved = booking.serviceStartsAt ? new Date(booking.serviceStartsAt) : null;
  const t = useT(),
    [start, setStart] = useState(
      saved ? new Date(saved.getTime() - saved.getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ""
    ),
    [hours, setHours] = useState(""),
    [reason, setReason] = useState(""),
    [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      const response = await fetch(`/api/platform/operations/booking-timing-review/${booking.id}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          expectedVersion: booking.version,
          start: booking.serviceStartsAt ?? new Date(start).toISOString(),
          durationMinutes: Math.round(Number(hours) * 60),
          reason,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message ?? t("Timing review could not be saved."));
      toast.success(t("Timing review saved successfully."));
      onResolved();
    } catch (failure) {
      const msg = requestErrorMessage(failure, t("Timing review could not be saved."));
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="w-full mt-2 group">
      <summary className="cursor-pointer text-xs font-semibold text-primary hover:underline list-none flex items-center gap-1.5 select-none">
        <Clock className="size-3.5" />
        <span><T source="Resolve using verified booking history" /></span>
      </summary>
      <div className="mt-3 p-3.5 rounded-xl border border-border/70 bg-muted/20 space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="space-y-1 text-xs">
            <span className="font-semibold text-foreground"><T source="Verified tour time slot" /></span>
            <Input
              type="datetime-local"
              value={start}
              disabled={busy || Boolean(booking.serviceStartsAt)}
              onChange={(event) => setStart(event.target.value)}
              className="h-9 text-xs rounded-xl"
            />
            <span className="text-[10px] text-muted-foreground block">
              <T source="Displayed in your device timezone; the saved tour time slot remains fixed." />
            </span>
          </label>
          <label className="space-y-1 text-xs">
            <span className="font-semibold text-foreground"><T source="Verified duration in hours" /></span>
            <Input
              type="number"
              min={0.0167}
              max={720}
              step="any"
              value={hours}
              onChange={(event) => setHours(event.target.value)}
              disabled={busy}
              className="h-9 text-xs rounded-xl"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="font-semibold text-foreground"><T source="History source and review reason" /></span>
            <Input
              value={reason}
              maxLength={1000}
              onChange={(event) => setReason(event.target.value)}
              disabled={busy}
              className="h-9 text-xs rounded-xl"
            />
          </label>
        </div>

        <Button
          permission="operations.edit"
          disabled={busy || !Number.isFinite(Date.parse(start)) || Number(hours) <= 0 || reason.trim().length < 10}
          onClick={() => void save()}
          size="sm"
          className="h-8 text-xs font-bold rounded-xl shadow-xs"
        >
          {busy ? <LoaderCircle className="size-3.5 animate-spin me-1.5" /> : null}
          <span><T source="Save verified timing" /></span>
        </Button>
      </div>
    </details>
  );
}

export function OperationsMonitor() {
  const access = useAccess();
  const t = useT();
  const { locale } = useLocalization();

  const [ops, setOps] = useState<Ops | null>(null);
  const [timingReview, setTimingReview] = useState<TimingReview[]>([]);
  const [revision, setRevision] = useState(0),
    [busy, setBusy] = useState(true),
    [error, setError] = useState<string | null>(null);

  // Background Jobs Filtering & Pagination
  const [jobSearch, setJobSearch] = useState("");
  const [jobStatusFilter, setJobStatusFilter] = useState<"ALL" | "COMPLETED" | "RUNNING" | "FAILED">("ALL");
  const [jobPage, setJobPage] = useState(1);
  const jobPageSize = 5;
  const [runningJob, setRunningJob] = useState<string | null>(null);
  const [retryingAll, setRetryingAll] = useState(false);

  async function handleRunJob(jobName: string) {
    const friendlyName = getJobMeta(jobName).title;
    setRunningJob(jobName);
    toast.info(t("Started background job: {name}…", { name: friendlyName }));
    try {
      const res = await fetch(`/api/platform/operations/jobs/${jobName}/run`, { method: "POST" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message ?? t("Job execution failed"));
      }
      setRevision((v) => v + 1);
      toast.success(t("Job '{name}' ran successfully.", { name: friendlyName }));
    } catch (err) {
      console.error(err);
      toast.error(requestErrorMessage(err, t("Job execution failed")));
    } finally {
      setRunningJob(null);
    }
  }

  async function handleResetJob(jobName: string) {
    const friendlyName = getJobMeta(jobName).title;
    try {
      const res = await fetch(`/api/platform/operations/jobs/${jobName}/reset`, { method: "POST" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message ?? t("Reset failed"));
      }
      setRevision((v) => v + 1);
      toast.success(t("Reset job failure status for '{name}'.", { name: friendlyName }));
    } catch (err) {
      console.error(err);
      toast.error(requestErrorMessage(err, t("Reset failed")));
    }
  }

  async function handleRetryAllFailed() {
    setRetryingAll(true);
    try {
      const res = await fetch("/api/platform/operations/jobs/retry-failed", { method: "POST" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message ?? t("Retry failed"));
      }
      setRevision((v) => v + 1);
      toast.success(t("Retrying all failed background jobs…"));
    } catch (err) {
      console.error(err);
      toast.error(requestErrorMessage(err, t("Retry failed")));
    } finally {
      setRetryingAll(false);
    }
  }

  const [expandedTechnical, setExpandedTechnical] = useState<Record<string, boolean>>({});
  function toggleTechnicalDetails(jobName: string) {
    setExpandedTechnical((prev) => ({ ...prev, [jobName]: !prev[jobName] }));
  }

  function handleCopyDiagnostic(diagnostic: JobDiagnosticDetails, job: Job, meta: JobMeta) {
    const trace = [
      `=== Fourth Piramida Operational Job Diagnostic ===`,
      `Worker: ${job.name} (${meta.title})`,
      `Domain: ${meta.domainLabel}`,
      `Status: ${job.status} (${job.consecutiveFailures} consecutive failures)`,
      `Reference ID: ${diagnostic.errorRef}`,
      diagnostic.errorCode ? `Error Code: ${diagnostic.errorCode}` : null,
      `Headline: ${diagnostic.headline}`,
      `Root Cause: ${diagnostic.rootCause}`,
      diagnostic.failureMessage ? `Failure Output: ${diagnostic.failureMessage}` : null,
      diagnostic.hint ? `Diagnostic Hint: ${diagnostic.hint}` : null,
      `Last Run: ${job.startedAt} (${job.durationMs ?? 0} ms)`,
      `Raw Stored Error: ${job.lastError ?? "None"}`,
      `Timestamp: ${new Date().toISOString()}`,
    ].filter(Boolean).join("\n");

    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(trace)
        .then(() => toast.success(t("Diagnostic trace copied to clipboard.")))
        .catch(() => toast.error(t("Failed to copy trace to clipboard.")));
    }
  }

  // Timing Review Pagination
  const [timingPage, setTimingPage] = useState(1);
  const timingPageSize = 3;

  const statusLabels: Record<string, string> = {
    PENDING: t("Queued"),
    SENDING: t("Sending"),
    SENT: t("SMTP accepted"),
    FAILED: t("Failed"),
    EXPIRED: t("Expired"),
    RUNNING: t("Running"),
    COMPLETED: t("Completed"),
  };

  type JobDomain = "BOOKINGS" | "FINANCE" | "SECURITY" | "STORAGE" | "NOTIFICATIONS" | "CATALOG";

  type JobMeta = {
    title: string;
    domain: JobDomain;
    domainLabel: string;
    description: string;
    cadence: string;
    targetUrl?: string;
    targetLabel?: string;
  };

  const jobMetaMap: Record<string, JobMeta> = {
    auth_rate_cleanup: {
      title: t("Expired authentication limits"),
      domain: "SECURITY",
      domainLabel: t("Security & Auth"),
      description: t("Purges expired login attempt windows to release rate limits for legitimate users."),
      cadence: t("Every 1 hour"),
      targetUrl: "/settings?tab=security",
      targetLabel: t("Security Settings"),
    },
    booking_document_cleanup: {
      title: t("Booking document cleanup"),
      domain: "STORAGE",
      domainLabel: t("Storage & Documents"),
      description: t("Purges expired temporary document uploads and physical blobs from rejected requests."),
      cadence: t("Every 1 minute"),
      targetUrl: "/settings?tab=system",
      targetLabel: t("Storage Explorer"),
    },
    booking_operational_completion: {
      title: t("Automatic tour completion"),
      domain: "BOOKINGS",
      domainLabel: t("Bookings & Operations"),
      description: t("Automatically marks departed bookings as completed once their service window concludes."),
      cadence: t("Every 1 minute"),
      targetUrl: "/bookings",
      targetLabel: t("Bookings Desk"),
    },
    booking_operational_notifications: {
      title: t("Booking operational notifications"),
      domain: "NOTIFICATIONS",
      domainLabel: t("Notifications & Dispatch"),
      description: t("Dispatches critical operational notices for impending pickups, assignments, and schedule adjustments."),
      cadence: t("Every 15 seconds"),
      targetUrl: "/notifications",
      targetLabel: t("Notifications Desk"),
    },
    booking_readiness_deadlines: {
      title: t("Booking readiness deadlines"),
      domain: "BOOKINGS",
      domainLabel: t("Bookings & Operations"),
      description: t("Monitors cutoff countdowns for guest documents, passport uploads, and passenger manifests."),
      cadence: t("Every 15 seconds"),
      targetUrl: "/approvals",
      targetLabel: t("Approval Queue"),
    },
    payment_reminders: {
      title: t("Payment reminders"),
      domain: "FINANCE",
      domainLabel: t("Finance & Ledger"),
      description: t("Scans pending payment requests and sends automated reminder alerts to overdue partner agencies."),
      cadence: t("Every 1 hour"),
      targetUrl: "/finance",
      targetLabel: t("Financial Ledger"),
    },
    receipt_cleanup: {
      title: t("Unused finance receipt cleanup"),
      domain: "FINANCE",
      domainLabel: t("Finance & Storage"),
      description: t("Removes orphan or expired temporary receipt blobs that were never linked to settled payments."),
      cadence: t("Every 1 hour"),
      targetUrl: "/wallets",
      targetLabel: t("Partner Wallets"),
    },
    financial_integrity: {
      title: t("Financial integrity verification"),
      domain: "FINANCE",
      domainLabel: t("Finance & Ledger"),
      description: t("Audits double-entry ledger symmetry, unreserved holds, statement consistency, and unposted tour earnings aging."),
      cadence: t("Every 24 hours"),
      targetUrl: "/statements",
      targetLabel: t("Statements"),
    },
    scheduled_currency_sweeper: {
      title: t("Scheduled currency transitions"),
      domain: "FINANCE",
      domainLabel: t("Finance & Multi-Currency"),
      description: t("Applies approved partner settlement currency changes on their scheduled effective date."),
      cadence: t("Every 1 minute"),
      targetUrl: "/partners",
      targetLabel: t("Partner Management"),
    },
    product_image_cleanup: {
      title: t("Unused tour photo cleanup"),
      domain: "CATALOG",
      domainLabel: t("Catalog & Media"),
      description: t("Scans media stores for deleted tour cover photos and gallery items to release storage."),
      cadence: t("Every 1 hour"),
      targetUrl: "/products",
      targetLabel: t("Tour Catalog"),
    },
    storage_maintenance: {
      title: t("Storage recovery and capacity checks"),
      domain: "STORAGE",
      domainLabel: t("System & Storage"),
      description: t("Purges transactional deletion intents, cleans up unreferenced files, and verifies encrypted storage quotas."),
      cadence: t("Every 1 hour"),
      targetUrl: "/settings?tab=system",
      targetLabel: t("Storage Explorer"),
    },
    smtp_outbox: {
      title: t("Queued email delivery"),
      domain: "NOTIFICATIONS",
      domainLabel: t("Email & Dispatch"),
      description: t("Transmits pending transactional emails, dispatch notifications, and PDF attachments via SMTP."),
      cadence: t("Every 15 seconds"),
      targetUrl: "/email-center",
      targetLabel: t("Email Center"),
    },
    monthly_finance: {
      title: t("Monthly finance closing"),
      domain: "FINANCE",
      domainLabel: t("Finance & Ledger"),
      description: t("Executes monthly financial reconciliations, statement generation, and closing balances."),
      cadence: t("Every 1 minute"),
      targetUrl: "/statements",
      targetLabel: t("Monthly Statements"),
    },
    daily_live_fx: {
      title: t("Daily exchange rates"),
      domain: "FINANCE",
      domainLabel: t("Finance & FX"),
      description: t("Pulls live market foreign exchange rates and updates commercial conversion tiers."),
      cadence: t("Daily at 00:00"),
      targetUrl: "/settings?tab=finance",
      targetLabel: t("Finance & Rates"),
    },
  };

  function getJobMeta(name: string): JobMeta {
    return (
      jobMetaMap[name] ?? {
        title: name.replaceAll("_", " "),
        domain: "BOOKINGS",
        domainLabel: t("Operations"),
        description: t("Automated background operational process running on scheduled timer."),
        cadence: t("Scheduled"),
      }
    );
  }

  function getDomainBadge(domain: JobDomain) {
    switch (domain) {
      case "BOOKINGS":
        return {
          icon: CalendarCheck2,
          className: "border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-400",
        };
      case "FINANCE":
        return {
          icon: WalletCards,
          className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
        };
      case "SECURITY":
        return {
          icon: ShieldCheck,
          className: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400",
        };
      case "STORAGE":
        return {
          icon: HardDrive,
          className: "border-cyan-500/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-400",
        };
      case "NOTIFICATIONS":
        return {
          icon: Mail,
          className: "border-purple-500/30 bg-purple-500/10 text-purple-700 dark:text-purple-400",
        };
      case "CATALOG":
        return {
          icon: PackageOpen,
          className: "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-400",
        };
      default:
        return {
          icon: Workflow,
          className: "border-border text-muted-foreground bg-muted/40",
        };
    }
  }

  type JobDiagnosticDetails = {
    headline: string;
    errorRef: string;
    errorCode: string | null;
    errorName: string;
    rootCause: string;
    hint: string;
    failureMessage: string | null;
    troubleshootingSteps: string[];
    actionLink?: { href: string; label: string } | undefined;
  };

  function getJobDiagnostic(job: Job, _meta: JobMeta): JobDiagnosticDetails | null {
    const isFailed = job.status === "FAILED" || job.consecutiveFailures > 0;
    if (!job.lastError && !isFailed) return null;

    let parsedJson: Record<string, unknown> | null = null;
    if (job.diagnostic && typeof job.diagnostic === "object") {
      parsedJson = job.diagnostic;
    } else if (job.lastError) {
      try {
        const parsed = JSON.parse(job.lastError);
        if (parsed && typeof parsed === "object") parsedJson = parsed;
      } catch {
        // Not JSON
      }
    }

    const rawRef = parsedJson ? parsedJson["ref"] : undefined;
    const rawCode = parsedJson ? parsedJson["code"] : undefined;
    const rawName = parsedJson ? parsedJson["name"] : undefined;
    const rawHint = parsedJson ? parsedJson["hint"] : undefined;
    const rawMessage = parsedJson ? parsedJson["message"] : undefined;

    let errorRef = typeof rawRef === "string" ? rawRef : "";
    let errorCode = typeof rawCode === "string" ? rawCode : null;
    let errorName = typeof rawName === "string" ? rawName : "OperationError";
    let hint = typeof rawHint === "string" ? rawHint : "";
    let explicitMessage = typeof rawMessage === "string" ? rawMessage : null;

    if (!parsedJson && job.lastError) {
      const raw = job.lastError.trim();
      const refMatch = raw.match(/^\[([A-Fa-f0-9-]{8,36})\]/);
      if (refMatch && refMatch[1]) {
        errorRef = refMatch[1];
      }
      const patternMatch = raw.match(/^([A-Za-z0-9_]+)(?:\s*\[([A-Z0-9_]+)\])?:\s*(.+)$/);
      if (patternMatch) {
        errorName = patternMatch[1] ?? "OperationError";
        errorCode = patternMatch[2] ?? null;
        hint = patternMatch[3] ?? "";
      } else {
        hint = raw;
      }
    }

    if (!errorRef) {
      const hash = Math.abs(
        job.name.split("").reduce((acc, char) => (acc << 5) - acc + char.charCodeAt(0), 0)
      ).toString(16).slice(0, 8);
      errorRef = `ERR-${job.name.slice(0, 6).toUpperCase()}-${hash}`;
    }

    const workerDiagnostics: Record<
      string,
      {
        headline: string;
        rootCause: string;
        defaultHint: string;
        steps: string[];
        actionLink?: { href: string; label: string };
      }
    > = {
      booking_operational_completion: {
        headline: t("Automatic tour completion attention required"),
        rootCause: t(
          "Departure completion encountered an issue during batch transition, requirements validation, or financial posting retry. Departed tours may be waiting on timing verification or disputed states."
        ),
        defaultHint: t("Review bookings needing timing review or partner ledger accounts for interrupted completion transitions."),
        steps: [
          t("Check the 'Older Bookings Needing Timing Review' queue below for departed bookings without verified end times."),
          t("Verify that departing bookings on the Bookings Desk have confirmed passenger and supplier details."),
          t("Trigger 'Run on demand' to re-execute completion with fresh transaction isolation."),
        ],
        actionLink: { href: "#timing-review-queue", label: t("Review Booking Timing Queue") },
      },
      booking_document_cleanup: {
        headline: t("Booking document cleanup failure"),
        rootCause: t(
          "Temporary booking documents or physical storage blobs could not be safely purged due to active retention rules or storage driver locks."
        ),
        defaultHint: t("Verify storage driver accessibility and disk retention thresholds."),
        steps: [
          t("Review the Upload Storage explorer below for unlinked or locked booking documents."),
          t("Verify file storage disk permissions and S3 retention policies."),
          t("Run on demand to retry pruning eligible documents."),
        ],
        actionLink: { href: "#storage-explorer", label: t("Open Storage Explorer") },
      },
      booking_readiness_deadlines: {
        headline: t("Booking readiness deadlines evaluation failed"),
        rootCause: t(
          "Evaluating passport, guest details, or document deadline thresholds failed or encountered database lock contention."
        ),
        defaultHint: t("Check database transaction locks and pending departure deadlines."),
        steps: [
          t("Review bookings approaching departure deadlines in the Bookings Desk."),
          t("Check database transaction locks if concurrent updates are occurring."),
        ],
        actionLink: { href: "/bookings", label: t("Open Bookings Desk") },
      },
      booking_operational_notifications: {
        headline: t("Booking operational notifications dispatch failed"),
        rootCause: t(
          "Generating or queueing operational departure notifications and completion notices failed."
        ),
        defaultHint: t("Inspect pending messages and outbox queues in Email Center."),
        steps: [
          t("Verify outbound email and dispatch queues in Email Center."),
          t("Check if partner operational contact emails are valid."),
        ],
        actionLink: { href: "/email", label: t("Open Email Center") },
      },
      financial_integrity: {
        headline: t("Financial integrity discrepancy detected"),
        rootCause: t(
          "Discrepancies detected between source ledger journal movements and daily balance projections or partner statement snapshots."
        ),
        defaultHint: t("Financial balances need reconciliation. Run the integrity diagnostic."),
        steps: [
          t("Open Financial Ledger to inspect unresolved statement integrity events."),
          t("Run reconciliation tools to balance ledger daily totals with posted journals."),
        ],
        actionLink: { href: "/ledger", label: t("Open Financial Ledger") },
      },
      monthly_finance: {
        headline: t("Monthly financial ledger close failed"),
        rootCause: t(
          "Monthly ledger accounting close failed during partner statement consolidation or currency revaluation."
        ),
        defaultHint: t("Verify partner balances and FX conversion rates in Financial Ledger."),
        steps: [
          t("Check partner balances and statement periods in Financial Ledger."),
          t("Ensure all active currencies have verified exchange rates."),
        ],
        actionLink: { href: "/ledger", label: t("Open Financial Ledger") },
      },
      daily_live_fx: {
        headline: t("Live FX currency sync failed"),
        rootCause: t(
          "Upstream foreign exchange rate provider failed to respond, returned invalid data, or rate limits were exceeded."
        ),
        defaultHint: t("Check upstream currency exchange provider connectivity and API quotas."),
        steps: [
          t("Verify FX provider configuration in Finance & Rates settings."),
          t("Check network connectivity to external currency rate APIs."),
        ],
        actionLink: { href: "/settings?tab=finance", label: t("Finance & Rates Settings") },
      },
      auth_rate_cleanup: {
        headline: t("Authentication rate limits cleanup failed"),
        rootCause: t(
          "Purging expired authentication attempt rate limits encountered a database or lock timeout."
        ),
        defaultHint: t("Retry worker execution to release expired authentication windows."),
        steps: [
          t("Run on demand to purge expired authentication records."),
          t("Check database load and active connections."),
        ],
        actionLink: { href: "/settings?tab=security", label: t("Security Settings") },
      },
      smtp_outbox: {
        headline: t("Outbound SMTP dispatch failed"),
        rootCause: t(
          "Outbound SMTP dispatch failed. The SMTP relay server may be unreachable, authentication failed, or delivery timed out."
        ),
        defaultHint: t("Inspect pending messages in Email Center and test SMTP server connection."),
        steps: [
          t("Inspect pending messages in Email Center."),
          t("Verify SMTP credentials, port, and TLS settings in Alert Preferences."),
        ],
        actionLink: { href: "/email", label: t("Open Email Center") },
      },
      storage_maintenance: {
        headline: t("Storage system maintenance failed"),
        rootCause: t(
          "Storage accounting synchronization failed while indexing uploaded blobs and partner directories."
        ),
        defaultHint: t("Inspect storage disk capacity and file system permissions."),
        steps: [
          t("Inspect Upload Storage metrics and storage health below."),
          t("Verify private storage driver and file system disk permissions."),
        ],
        actionLink: { href: "#storage-explorer", label: t("Upload Storage") },
      },
      product_image_cleanup: {
        headline: t("Product image cleanup failed"),
        rootCause: t(
          "Pruning unreferenced tour photos and orphaned media derivatives encountered file system or database errors."
        ),
        defaultHint: t("Check media directory permissions and active catalog references."),
        steps: [
          t("Check Tour Catalog media assets and active product photos."),
          t("Ensure photo upload directory has write/delete permissions."),
        ],
        actionLink: { href: "/products", label: t("Tour Catalog") },
      },
      payment_reminders: {
        headline: t("Payment due reminders worker failed"),
        rootCause: t(
          "Scanning bookings with upcoming payment deadlines failed or encountered notification queueing errors."
        ),
        defaultHint: t("Check payment schedules in Partner Wallets and email queues."),
        steps: [
          t("Check Partner Wallets and booking payment terms."),
          t("Verify notification queue in Email Center."),
        ],
        actionLink: { href: "/wallets", label: t("Partner Wallets") },
      },
      receipt_cleanup: {
        headline: t("Payment receipt retention cleanup failed"),
        rootCause: t(
          "Pruning expired financial payment receipts encountered an unfulfilled retention period or locked blob."
        ),
        defaultHint: t("Check financial receipts and document retention policy."),
        steps: [
          t("Review Finance Receipts in Upload Storage."),
          t("Ensure receipt retention window policy is properly configured."),
        ],
        actionLink: { href: "#storage-explorer", label: t("Upload Storage") },
      },
    };

    const diag = workerDiagnostics[job.name];
    const headline = diag?.headline ?? t("Worker execution failed");
    const rootCause = diag?.rootCause ?? t("An unhandled exception occurred during background worker processing.");
    const finalHint = hint || (diag?.defaultHint ?? t("Inspect technical output and retry on demand."));
    const troubleshootingSteps = diag?.steps ?? [
      t("Inspect technical diagnostics and error codes below."),
      t("Click 'Run on demand' to re-execute with a dedicated transaction."),
    ];

    const isGenericFallback = hint.includes("An operation failed. Run dependency and worker diagnostics");
    const failureMessage = explicitMessage || (!isGenericFallback && hint ? hint : null);

    return {
      headline,
      errorRef,
      errorCode,
      errorName,
      rootCause,
      hint: finalHint,
      failureMessage,
      troubleshootingSteps,
      actionLink: diag?.actionLink,
    };
  }

  const environmentLabels: Record<string, string> = {
    production: t("Production"),
    development: t("Development"),
    test: t("Test"),
  };

  const format = (value: string) =>
    uiDateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" }).format(
      new Date(value)
    );

  useEffect(() => {
    const controller = new AbortController();
    setBusy(true);
    setError(null);
    void (async () => {
      try {
        const responses = await Promise.all([
          fetch("/api/platform/operations", { signal: controller.signal }),
          fetch("/api/platform/operations/booking-timing-review", { signal: controller.signal }),
        ]);
        if (responses.some((response) => !response.ok)) throw new Error("Operational status could not be loaded.");
        const [runtime, timing] = (await Promise.all(responses.map((response) => response.json()))) as [
          { data: Ops },
          { data: TimingReview[] },
        ];
        if (!controller.signal.aborted) {
          setOps(runtime.data);
          setTimingReview(timing.data);
        }
      } catch (failure) {
        if (!controller.signal.aborted) {
          const msg = requestErrorMessage(failure, "Operational status could not be loaded.");
          setError(msg);
        }
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    })();
    return () => controller.abort();
  }, [revision]);

  // Derived telemetry metrics
  const hasJobFailures = useMemo(() => {
    return (ops?.jobs ?? []).some((j) => j.status === "FAILED" || j.consecutiveFailures > 0);
  }, [ops?.jobs]);

  const healthyJobsCount = useMemo(() => {
    return (ops?.jobs ?? []).filter((j) => j.status === "COMPLETED" && j.consecutiveFailures === 0).length;
  }, [ops?.jobs]);

  const securityGuardsCount = useMemo(() => {
    if (!ops) return 0;
    return [
      ops.platformMfaRequired,
      ops.privateStorageConfigured,
      ops.encryptionConfigured,
    ].filter(Boolean).length;
  }, [ops]);

  // Filtered and Paginated Jobs
  const filteredJobs = useMemo(() => {
    if (!ops?.jobs) return [];
    return ops.jobs.filter((job) => {
      if (jobStatusFilter === "COMPLETED" && job.status !== "COMPLETED") return false;
      if (jobStatusFilter === "RUNNING" && job.status !== "RUNNING") return false;
      if (jobStatusFilter === "FAILED" && job.status !== "FAILED" && job.consecutiveFailures === 0) return false;

      if (jobSearch.trim()) {
        const q = jobSearch.toLowerCase();
        const meta = getJobMeta(job.name);
        const friendlyName = meta.title.toLowerCase();
        const rawName = job.name.toLowerCase();
        const domain = meta.domainLabel.toLowerCase();
        const desc = meta.description.toLowerCase();
        if (!friendlyName.includes(q) && !rawName.includes(q) && !domain.includes(q) && !desc.includes(q)) return false;
      }
      return true;
    });
  }, [ops?.jobs, jobStatusFilter, jobSearch]);

  const totalJobPages = Math.max(1, Math.ceil(filteredJobs.length / jobPageSize));
  const pagedJobs = useMemo(() => {
    const start = (jobPage - 1) * jobPageSize;
    return filteredJobs.slice(start, start + jobPageSize);
  }, [filteredJobs, jobPage]);

  // Reset job page when filters change
  useEffect(() => {
    setJobPage(1);
  }, [jobSearch, jobStatusFilter]);

  // Paginated Timing Reviews
  const totalTimingPages = Math.max(1, Math.ceil(timingReview.length / timingPageSize));
  const pagedTimingReview = useMemo(() => {
    const start = (timingPage - 1) * timingPageSize;
    return timingReview.slice(start, start + timingPageSize);
  }, [timingReview, timingPage]);

  return (
    <div className="space-y-6">
      {/* Top Header & Refresh Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-border/70">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-xl font-bold tracking-tight text-foreground">
              <T source="System Health" />
            </h2>
            {ops && (
              <Badge
                variant="outline"
                className={cn(
                  "font-semibold text-xs px-2.5 py-0.5",
                  hasJobFailures
                    ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400"
                    : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                )}
              >
                <span
                  className={cn(
                    "size-1.5 rounded-full me-1.5 inline-block",
                    hasJobFailures ? "bg-amber-500" : "bg-emerald-500 animate-pulse"
                  )}
                />
                {hasJobFailures ? <T source="Degraded Performance" /> : <T source="All Systems Operational" />}
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            <T source="Real-time platform telemetry, database engine status, automated worker tasks, and storage health." />
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {ops?.checkedAt && (
            <span className="text-[11px] text-muted-foreground hidden md:inline">
              {t("Checked at {time}", { time: format(ops.checkedAt) })}
            </span>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => setRevision((value) => value + 1)}
            className="h-9 px-3.5 text-xs font-semibold gap-1.5 rounded-xl shadow-xs"
          >
            <RefreshCw className={cn("size-3.5", busy && "animate-spin")} />
            <span><T source="Refresh" /></span>
          </Button>
        </div>
      </div>

      {/* Error state */}
      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-destructive/30 bg-destructive/10 p-4 text-xs font-medium text-destructive flex items-center gap-2 shadow-xs"
        >
          <AlertCircle className="size-4 shrink-0" />
          <span>{t(error)}</span>
        </div>
      )}

      {/* Loading Skeleton */}
      {busy && !ops && (
        <Card className="border-border/80 rounded-2xl shadow-xs">
          <CardHeader className="pb-3 border-b border-border/70">
            <Skeleton className="h-5 w-40 rounded" />
          </CardHeader>
          <CardContent className="space-y-4 pt-4">
            <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="p-3.5 rounded-2xl border border-border/60 bg-muted/20 space-y-2">
                  <Skeleton className="h-3 w-20 rounded" />
                  <Skeleton className="h-6 w-28 rounded-lg" />
                  <Skeleton className="h-2.5 w-16 rounded" />
                </div>
              ))}
            </div>
            <div className="space-y-2 pt-2">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-12 w-full rounded-xl" />
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Main Content Dashboard */}
      {ops && (
        <div className="space-y-6">
          {/* Top Telemetry KPI Row (4 Cards) */}
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="border-border/80 bg-card rounded-2xl shadow-xs transition hover:border-blue-500/40">
              <CardContent className="p-4 sm:p-5 flex items-center justify-between">
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                    <Server className="size-3 text-blue-500" />
                    <T source="Environment" />
                  </p>
                  <h3 className="text-xl font-black tracking-tight text-foreground">
                    {environmentLabels[ops.environment] ?? ops.environment}
                  </h3>
                  <code className="text-[11px] text-muted-foreground font-mono block" dir="ltr">
                    Node {ops.nodeVersion} · PG {ops.databaseVersion}
                  </code>
                </div>
                <div className="grid size-11 place-items-center rounded-xl bg-blue-500/10 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400 border border-blue-500/20 shrink-0">
                  <Server className="size-5" />
                </div>
              </CardContent>
            </Card>

            <Card className="border-border/80 bg-card rounded-2xl shadow-xs transition hover:border-emerald-500/40">
              <CardContent className="p-4 sm:p-5 flex items-center justify-between">
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                    <ShieldCheck className="size-3 text-emerald-500" />
                    <T source="Security Posture" />
                  </p>
                  <h3 className="text-xl font-black tracking-tight text-foreground tabular-nums">
                    {securityGuardsCount} / 3 <T source="Active" />
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    <T source="MFA, Storage, Encryption" />
                  </p>
                </div>
                <div className="grid size-11 place-items-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                  <ShieldCheck className="size-5" />
                </div>
              </CardContent>
            </Card>

            <Card className="border-border/80 bg-card rounded-2xl shadow-xs transition hover:border-purple-500/40">
              <CardContent className="p-4 sm:p-5 flex items-center justify-between">
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                    <Workflow className="size-3 text-purple-500" />
                    <T source="Background Workers" />
                  </p>
                  <h3 className="text-xl font-black tracking-tight text-foreground tabular-nums">
                    {healthyJobsCount} / {ops.jobs.length} <T source="Healthy" />
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    {hasJobFailures ? (
                      <span className="text-amber-600 dark:text-amber-400 font-semibold"><T source="Review worker exceptions" /></span>
                    ) : (
                      <T source="All cron jobs running on schedule" />
                    )}
                  </p>
                </div>
                <div className="grid size-11 place-items-center rounded-xl bg-purple-500/10 text-purple-600 dark:bg-purple-500/20 dark:text-purple-400 border border-purple-500/20 shrink-0">
                  <Workflow className="size-5" />
                </div>
              </CardContent>
            </Card>

            <Card className="border-border/80 bg-card rounded-2xl shadow-xs transition hover:border-amber-500/40">
              <CardContent className="p-4 sm:p-5 flex items-center justify-between">
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                    <Cpu className="size-3 text-amber-500" />
                    <T source="API Throughput" />
                  </p>
                  <h3 className="text-xl font-black tracking-tight text-foreground tabular-nums">
                    {ops.metrics?.requests ?? 0} <T source="Requests" />
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    {ops.metrics ? (
                      <span className="tabular-nums">
                        {Math.round(ops.metrics.totalDurationMs / Math.max(1, ops.metrics.requests))} <T source="ms" /> · {ops.metrics.statusCounts["5xx"]} <T source="errors" />
                      </span>
                    ) : (
                      <T source="Telemetry active" />
                    )}
                  </p>
                </div>
                <div className="grid size-11 place-items-center rounded-xl bg-amber-500/10 text-amber-600 dark:bg-amber-500/20 dark:text-amber-400 border border-amber-500/20 shrink-0">
                  <Gauge className="size-5" />
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Security Hardening & Guardrails Card */}
          <Card className="border-border/80 rounded-2xl shadow-xs">
            <CardHeader className="bg-muted/20 border-b border-border/70 p-4 sm:p-5 rounded-t-2xl">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="size-4 text-emerald-500" />
                  <div>
                    <CardTitle className="text-sm font-bold text-foreground">
                      <T source="Runtime status" />
                    </CardTitle>
                    <CardDescription className="text-[11px] text-muted-foreground mt-0.5">
                      <T source="At-rest encryption, private storage, and live API telemetry." />
                    </CardDescription>
                  </div>
                </div>
                <Badge variant="outline" className="text-xs font-semibold px-2.5 py-0.5 border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                  <T source="Verified Security Profile" />
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="p-4 sm:p-5 space-y-4 text-xs">
              {/* Security Guardrails Grid */}
              <div className="space-y-2.5">
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {[
                    [t("Platform MFA required"), ops.platformMfaRequired, t("Two-factor authentication enforcement for staff and administrators.")],
                    [t("Private upload storage configured"), ops.privateStorageConfigured, t("Secured, unlisted cloud bucket or isolated local directory.")],
                    [t("Protected-data encryption configured"), ops.encryptionConfigured, t("High-entropy at-rest symmetric encryption keys.")],
                  ].map(([label, enabled, hint]) => (
                    <div
                      key={String(label)}
                      className="flex items-center justify-between p-3 rounded-xl border border-border/60 bg-muted/20 hover:bg-muted/30 transition-colors"
                    >
                      <div className="space-y-0.5">
                        <span className="font-semibold text-foreground text-xs">{String(label)}</span>
                        <span className="text-[11px] text-muted-foreground block">{String(hint)}</span>
                      </div>
                      <Badge
                        variant="outline"
                        className={cn(
                          "text-[10px] font-bold px-2 py-0.5 shrink-0 ms-2",
                          enabled
                            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                            : "border-muted text-muted-foreground bg-muted/40"
                        )}
                      >
                        {enabled ? <T source="Yes" /> : <T source="No" />}
                      </Badge>
                    </div>
                  ))}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  <T source="Configured services still need production connectivity and recovery checks." />
                </p>
              </div>

              {/* API Metrics Accordion */}
              {ops.metrics && (
                <details className="pt-2 border-t border-border/60 group">
                  <summary className="cursor-pointer font-bold text-xs text-primary hover:underline list-none flex items-center gap-1.5 select-none">
                    <Activity className="size-3.5" />
                    <span><T source="API metrics since startup" /></span>
                  </summary>
                  <dl className="mt-3 grid gap-3 sm:grid-cols-4 p-3 rounded-xl border border-border/60 bg-card">
                    <div>
                      <dt className="text-muted-foreground text-[11px]"><T source="Requests" /></dt>
                      <dd className="font-bold text-sm text-foreground tabular-nums">{ops.metrics.requests}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground text-[11px]"><T source="Server errors" /></dt>
                      <dd className="font-bold text-sm text-foreground tabular-nums">{ops.metrics.statusCounts["5xx"]}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground text-[11px]"><T source="Average response time" /></dt>
                      <dd className="font-bold text-sm text-foreground tabular-nums">
                        {Math.round(ops.metrics.totalDurationMs / Math.max(1, ops.metrics.requests))} <T source="ms" />
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground text-[11px]"><T source="Memory RSS" /></dt>
                      <dd className="font-bold text-sm text-foreground tabular-nums">
                        {Math.round(ops.metrics.memoryBytes.rss / 1024 / 1024)} <T source="MB" />
                      </dd>
                    </div>
                  </dl>
                </details>
              )}
            </CardContent>
          </Card>

          {/* Background Jobs Card with Filter & Pagination (Prevents Long Scrolling) */}
          <Card className="border-border/80 rounded-2xl shadow-xs">
            <CardHeader className="bg-muted/20 border-b border-border/70 p-4 sm:p-5 rounded-t-2xl">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Workflow className="size-4 text-primary" />
                  <div>
                    <CardTitle className="text-sm font-bold text-foreground">
                      <T source="Background jobs" />
                    </CardTitle>
                    <CardDescription className="text-[11px] text-muted-foreground mt-0.5">
                      <T source="Workers run automatically on scheduled intervals. You can trigger an on-demand run at any time." />
                    </CardDescription>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {hasJobFailures && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={retryingAll}
                      onClick={() => void handleRetryAllFailed()}
                      className="h-8 px-2.5 text-xs font-semibold gap-1.5 rounded-xl border-amber-500/30 text-amber-700 bg-amber-500/10 hover:bg-amber-500/20 dark:text-amber-400"
                    >
                      <RotateCcw className={cn("size-3", retryingAll && "animate-spin")} />
                      <span><T source="Retry All Failed" /></span>
                    </Button>
                  )}
                  <div className="w-full sm:w-52">
                    <SearchInput
                      aria-label={t("Search jobs…")}
                      placeholder={t("Search jobs…")}
                      value={jobSearch}
                      onValueChange={setJobSearch}
                      className="h-8 text-xs rounded-xl"
                    />
                  </div>
                </div>
              </div>

              {/* Status Filter Buttons */}
              <div className="flex flex-wrap items-center gap-1.5 pt-3 border-t border-border/50">
                {(
                  [
                    { id: "ALL", count: ops.jobs.length },
                    { id: "COMPLETED", count: ops.jobs.filter((j) => j.status === "COMPLETED" && j.consecutiveFailures === 0).length },
                    { id: "RUNNING", count: ops.jobs.filter((j) => j.status === "RUNNING").length },
                    { id: "FAILED", count: ops.jobs.filter((j) => j.status === "FAILED" || j.consecutiveFailures > 0).length },
                  ] as const
                ).map((tab) => {
                  const isSelected = jobStatusFilter === tab.id;
                  const isFailedTab = tab.id === "FAILED";
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setJobStatusFilter(tab.id)}
                      className={cn(
                        "rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer border flex items-center gap-1.5",
                        isSelected
                          ? isFailedTab && tab.count > 0
                            ? "bg-rose-600 text-white border-rose-600 shadow-2xs font-bold"
                            : "bg-primary text-primary-foreground border-primary shadow-2xs font-bold"
                          : isFailedTab && tab.count > 0
                          ? "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-400 hover:bg-rose-500/20"
                          : "border-border/70 bg-card text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                      )}
                    >
                      {isFailedTab && tab.count > 0 && (
                        <span className="size-1.5 rounded-full bg-rose-600 animate-pulse" />
                      )}
                      {tab.id === "ALL" && <T source="All jobs" />}
                      {tab.id === "COMPLETED" && <T source="Healthy" />}
                      {tab.id === "RUNNING" && <T source="Running" />}
                      {tab.id === "FAILED" && <T source="Failed" />}{" "}
                      <span className="tabular-nums">({tab.count})</span>
                    </button>
                  );
                })}
              </div>
            </CardHeader>

            <CardContent className="p-4 sm:p-5 space-y-4">
              {jobStatusFilter === "FAILED" && ops.jobs.filter((j) => j.status === "FAILED" || j.consecutiveFailures > 0).length > 0 && (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-3.5 sm:p-4 flex items-start gap-3">
                  <div className="size-8 rounded-lg bg-rose-500/15 border border-rose-500/25 flex items-center justify-center shrink-0 text-rose-700 dark:text-rose-400">
                    <AlertTriangle className="size-4" />
                  </div>
                  <div className="space-y-1 min-w-0 flex-1 text-start">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <h4 className="text-xs font-bold text-rose-900 dark:text-rose-200">
                        <T source="Background worker failure diagnostics" />
                      </h4>
                      <span className="text-[10px] font-semibold text-rose-700 dark:text-rose-300 bg-rose-500/10 px-2 py-0.5 rounded-full border border-rose-500/20">
                        <T source="{value0} worker(s) need attention" values={{ value0: ops.jobs.filter((j) => j.status === "FAILED" || j.consecutiveFailures > 0).length }} />
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                      <T source="Each failed worker below displays its exact technical failure cause, diagnostic reference ID, and step-by-step resolution guidance. You can re-run individual workers on demand or trigger a batch retry." />
                    </p>
                  </div>
                </div>
              )}
              <div className="overflow-x-auto min-h-[220px] rounded-xl border border-border/60">
                <table className="w-full min-w-[750px] border-separate border-spacing-0 text-start text-xs">
                  <thead className="bg-muted/50 select-none">
                    <tr className="border-b border-border/70 select-none">
                      <th className="bg-muted/50 px-4 py-3 text-start text-xs font-semibold text-muted-foreground border-b border-border/80 first:rounded-tl-xl"><T source="Worker & Domain" /></th>
                      <th className="bg-muted/50 px-3 py-3 text-start text-xs font-semibold text-muted-foreground border-b border-border/80"><T source="Schedule" /></th>
                      <th className="bg-muted/50 px-3 py-3 text-start text-xs font-semibold text-muted-foreground border-b border-border/80"><T source="Health" /></th>
                      <th className="bg-muted/50 px-3 py-3 text-start text-xs font-semibold text-muted-foreground border-b border-border/80"><T source="Last run" /></th>
                      <th className="bg-muted/50 px-4 py-3 text-end text-xs font-semibold text-muted-foreground border-b border-border/80 last:rounded-tr-xl"><T source="Action" /></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40">
                    {pagedJobs.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-xs text-muted-foreground">
                          <T source="No job execution has been recorded yet." />
                        </td>
                      </tr>
                    ) : (
                      pagedJobs.map((job) => {
                        const isFailed = job.status === "FAILED" || job.consecutiveFailures > 0;
                        const isRunning = job.status === "RUNNING";
                        const isCompleted = job.status === "COMPLETED" && !isFailed;
                        const meta = getJobMeta(job.name);
                        const domainBadge = getDomainBadge(meta.domain);
                        const DomainIcon = domainBadge.icon;
                        const diagnostic = getJobDiagnostic(job, meta);

                        return (
                          <tr key={job.name} className="hover:bg-muted/20 transition-colors">
                            <td className="py-3.5 px-4 border-b border-border/40">
                              <div className={cn("space-y-1.5", isFailed ? "max-w-xl sm:max-w-2xl" : "max-w-md sm:max-w-lg")}>
                                <div className="flex items-center gap-2 flex-wrap">
                                  <Badge
                                    variant="outline"
                                    className={cn("text-[9px] font-bold px-2 py-0.5 gap-1 uppercase tracking-wider", domainBadge.className)}
                                  >
                                    <DomainIcon className="size-2.5" />
                                    <span>{meta.domainLabel}</span>
                                  </Badge>
                                  <span className="font-bold text-foreground text-xs">
                                    {meta.title}
                                  </span>
                                  <code className="font-mono text-[10px] text-muted-foreground/80 px-1 py-0.5 rounded bg-muted/60 border border-border/40" dir="ltr">
                                    {job.name}
                                  </code>
                                </div>
                                <p className="text-[11px] text-muted-foreground leading-relaxed">
                                  {meta.description}
                                </p>
                                {meta.targetUrl && (
                                  <Link
                                    href={meta.targetUrl}
                                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline group"
                                  >
                                    <span>{meta.targetLabel}</span>
                                    <ArrowRight className="size-2.5 opacity-70 group-hover:opacity-100 transition-opacity" />
                                  </Link>
                                )}
                                {diagnostic && isFailed && (
                                  <div className="mt-2.5 p-3.5 rounded-xl border border-rose-500/25 bg-rose-500/5 dark:bg-rose-950/20 space-y-3 text-start">
                                    {/* Header with headline & error reference */}
                                    <div className="flex items-start justify-between gap-2 flex-wrap">
                                      <div className="flex items-center gap-1.5">
                                        <AlertCircle className="size-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                                        <span className="text-xs font-bold text-rose-900 dark:text-rose-200">
                                          {diagnostic.headline}
                                        </span>
                                      </div>
                                      <div className="flex items-center gap-1.5">
                                        <code className="text-[10px] font-mono text-rose-700/80 dark:text-rose-300/80 bg-rose-500/10 px-1.5 py-0.5 rounded border border-rose-500/20" dir="ltr">
                                          {diagnostic.errorRef.length > 16 ? diagnostic.errorRef.slice(0, 16) + "…" : diagnostic.errorRef}
                                        </code>
                                        <button
                                          type="button"
                                          onClick={() => handleCopyDiagnostic(diagnostic, job, meta)}
                                          className="inline-flex items-center gap-1 text-[10px] font-semibold text-rose-700 dark:text-rose-300 hover:text-rose-900 dark:hover:text-rose-100 px-1.5 py-0.5 rounded hover:bg-rose-500/10 transition-colors cursor-pointer"
                                          title={t("Copy diagnostic trace to clipboard")}
                                        >
                                          <Copy className="size-2.5" />
                                          <span><T source="Copy Ref" /></span>
                                        </button>
                                      </div>
                                    </div>

                                    {/* Root cause breakdown */}
                                    <div className="space-y-1">
                                      <span className="text-[9px] font-bold uppercase tracking-wider text-rose-700/70 dark:text-rose-400/70 block">
                                        <T source="Root cause & diagnosis" />
                                      </span>
                                      <p className="text-[11px] text-foreground/90 leading-relaxed">
                                        {diagnostic.rootCause}
                                      </p>
                                    </div>

                                    {/* Specific Failure Output (if any) */}
                                    {diagnostic.failureMessage && (
                                      <div className="p-2 rounded-lg bg-background/80 border border-rose-500/20 text-[11px] font-mono text-rose-800 dark:text-rose-300">
                                        <span className="font-semibold font-sans text-[10px] text-muted-foreground block mb-0.5"><T source="Failure output" />:</span>
                                        <span className="break-all">{diagnostic.failureMessage}</span>
                                      </div>
                                    )}

                                    {/* Troubleshooting & Action Steps */}
                                    <div className="space-y-1.5 pt-1 border-t border-rose-500/15">
                                      <span className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground block">
                                        <T source="Recommended resolution" />
                                      </span>
                                      <ul className="text-[11px] text-muted-foreground space-y-1 list-disc list-inside">
                                        {diagnostic.troubleshootingSteps.map((step, idx) => (
                                          <li key={idx} className="leading-relaxed">
                                            <span className="text-foreground/80">{step}</span>
                                          </li>
                                        ))}
                                      </ul>
                                    </div>

                                    {/* Actions inside the diagnostic card */}
                                    <div className="flex items-center gap-2 pt-1 flex-wrap">
                                      {diagnostic.actionLink && (
                                        <a
                                          href={diagnostic.actionLink.href}
                                          onClick={(e) => {
                                            if (diagnostic.actionLink?.href.startsWith("#")) {
                                              e.preventDefault();
                                              const target = document.querySelector(diagnostic.actionLink.href);
                                              target?.scrollIntoView({ behavior: "smooth" });
                                            }
                                          }}
                                          className="inline-flex items-center gap-1 text-[11px] font-bold text-primary hover:underline bg-primary/10 px-2.5 py-1 rounded-lg border border-primary/20 hover:bg-primary/15 transition-colors cursor-pointer"
                                        >
                                          <span>{diagnostic.actionLink.label}</span>
                                          <ArrowRight className="size-2.5" />
                                        </a>
                                      )}
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        disabled={runningJob === job.name}
                                        onClick={() => void handleRunJob(job.name)}
                                        className="h-7 px-2.5 text-[10px] font-bold rounded-lg gap-1 border-rose-500/30 text-rose-700 bg-rose-500/10 hover:bg-rose-500/20 dark:text-rose-400 cursor-pointer"
                                      >
                                        {runningJob === job.name ? (
                                          <LoaderCircle className="size-2.5 animate-spin" />
                                        ) : (
                                          <Play className="size-2.5" />
                                        )}
                                        <span><T source="Retry now" /></span>
                                      </Button>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => void handleResetJob(job.name)}
                                        className="h-7 px-2 text-[10px] font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
                                      >
                                        <RotateCcw className="size-2.5 me-1" />
                                        <span><T source="Dismiss / Reset" /></span>
                                      </Button>
                                      <button
                                        type="button"
                                        onClick={() => toggleTechnicalDetails(job.name)}
                                        className="inline-flex items-center gap-1 text-[10px] font-medium text-muted-foreground hover:text-foreground ms-auto cursor-pointer"
                                      >
                                        <span>{expandedTechnical[job.name] ? t("Hide technical trace") : t("View technical trace")}</span>
                                        {expandedTechnical[job.name] ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
                                      </button>
                                    </div>

                                    {/* Expandable Technical Trace */}
                                    {expandedTechnical[job.name] && (
                                      <div className="p-2.5 rounded-lg bg-muted/50 border border-border/60 text-[10px] font-mono space-y-1 text-muted-foreground overflow-x-auto" dir="ltr">
                                        <div><strong className="font-semibold"><T source="Worker" />:</strong> <span dir="ltr">{job.name}</span></div>
                                        <div><strong className="font-semibold"><T source="Status" />:</strong> <span>{statusLabels[job.status] ?? job.status}</span> (<span className="tabular-nums">{job.consecutiveFailures}</span> <T source="failures" />)</div>
                                        <div><strong className="font-semibold"><T source="Last run" />:</strong> <span>{job.startedAt}</span> ({job.durationMs ?? 0} <T source="ms" />)</div>
                                        {diagnostic.errorCode && <div><strong className="font-semibold"><T source="Error Code" />:</strong> <span>{diagnostic.errorCode}</span></div>}
                                        {diagnostic.errorRef && <div><strong className="font-semibold"><T source="Error Ref" />:</strong> <span>{diagnostic.errorRef}</span></div>}
                                        <div className="pt-1 border-t border-border/40 text-foreground/80 break-all whitespace-pre-wrap">
                                          <strong className="font-semibold"><T source="Raw output" />:</strong> {job.lastError ? <span>{job.lastError}</span> : <T source="No raw output recorded." />}
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            </td>
                            <td className="py-3.5 px-3 border-b border-border/40 whitespace-nowrap">
                              <Badge variant="outline" className="text-[10px] font-medium border-border/70 bg-muted/30 text-muted-foreground">
                                <Clock className="size-2.5 me-1 opacity-70" />
                                {meta.cadence}
                              </Badge>
                            </td>
                            <td className="py-3.5 px-3 border-b border-border/40 whitespace-nowrap">
                              <div className="space-y-1">
                                <Badge
                                  variant="outline"
                                  className={cn(
                                    "text-[10px] font-bold px-2 py-0.5 gap-1",
                                    isCompleted && "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
                                    isRunning && "border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-400",
                                    isFailed && "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-400",
                                    !isCompleted && !isRunning && !isFailed && "border-border text-muted-foreground bg-muted"
                                  )}
                                >
                                  {isRunning && <LoaderCircle className="size-3 animate-spin me-0.5" />}
                                  {isCompleted && <CheckCircle2 className="size-3 me-0.5" />}
                                  {isFailed && <AlertTriangle className="size-3 me-0.5" />}
                                  {isCompleted ? <T source="Healthy" /> : isRunning ? <T source="Running" /> : isFailed ? <T source="Failed" /> : statusLabels[job.status] ?? job.status}
                                </Badge>
                                <span className="text-[10px] text-muted-foreground block font-medium">
                                  {isCompleted && <T source="On schedule" />}
                                  {isRunning && <T source="Executing now" />}
                                  {isFailed && <T source="Needs review" />}
                                </span>
                                {job.consecutiveFailures > 0 && (
                                  <Badge variant="outline" className="border-rose-500/30 text-rose-600 bg-rose-500/10 text-[10px] font-bold">
                                    <T source={"({value0} failures)"} values={{ value0: job.consecutiveFailures }} />
                                  </Badge>
                                )}
                              </div>
                            </td>
                            <td className="py-3.5 px-3 text-muted-foreground tabular-nums border-b border-border/40 whitespace-nowrap">
                              <div className="text-xs text-foreground font-medium">{format(job.startedAt)}</div>
                              {job.durationMs !== null && job.durationMs !== undefined && (
                                <span className="text-[10px] text-muted-foreground font-mono block">
                                  {job.durationMs} <T source="ms" />
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-4 text-end border-b border-border/40 whitespace-nowrap">
                              <div className="flex items-center justify-end gap-1.5">
                                {isFailed && (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => void handleResetJob(job.name)}
                                    className="h-8 px-2.5 text-[11px] font-semibold rounded-xl gap-1 border-rose-500/30 text-rose-700 bg-rose-500/10 hover:bg-rose-500/20 dark:text-rose-400"
                                    title={t("Clear failure status")}
                                  >
                                    <RotateCcw className="size-3" />
                                    <span><T source="Reset" /></span>
                                  </Button>
                                )}
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={isRunning || runningJob === job.name}
                                  onClick={() => void handleRunJob(job.name)}
                                  className="h-8 px-3 text-xs font-semibold rounded-xl gap-1.5 shadow-2xs hover:bg-primary/5 hover:text-primary hover:border-primary/40 transition-colors"
                                >
                                  {runningJob === job.name || isRunning ? (
                                    <>
                                      <LoaderCircle className="size-3.5 animate-spin" />
                                      <span><T source="Running…" /></span>
                                    </>
                                  ) : (
                                    <>
                                      <Play className="size-3 fill-current" />
                                      <span><T source="Run on demand" /></span>
                                    </>
                                  )}
                                </Button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Compact Pagination for Background Jobs */}
              {filteredJobs.length > jobPageSize && (
                <div className="flex items-center justify-between pt-3 border-t border-border/60 text-xs">
                  <span className="text-muted-foreground text-[11px]">
                    {t("Showing {from}-{to} of {total}", {
                      from: (jobPage - 1) * jobPageSize + 1,
                      to: Math.min(jobPage * jobPageSize, filteredJobs.length),
                      total: filteredJobs.length,
                    })}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={jobPage <= 1}
                      onClick={() => setJobPage((p) => Math.max(1, p - 1))}
                      className="h-8 w-8 p-0 rounded-xl"
                      aria-label={t("Previous")}
                    >
                      <ChevronLeft className="size-4" />
                    </Button>
                    <span className="px-2 text-xs font-semibold text-foreground">
                      {jobPage} / {totalJobPages}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={jobPage >= totalJobPages}
                      onClick={() => setJobPage((p) => Math.min(totalJobPages, p + 1))}
                      className="h-8 w-8 p-0 rounded-xl"
                      aria-label={t("Next")}
                    >
                      <ChevronRight className="size-4" />
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Storage Monitor (Enhanced & Paginated) */}
          {access?.owner && access.workspace === "PLATFORM" && <StorageMonitor />}

          {/* Older Bookings Needing Timing Review (Paginated) */}
          <Card id="timing-review-queue" className="border-border/80 rounded-2xl shadow-xs">
            <CardHeader className="bg-muted/20 border-b border-border/70 p-4 sm:p-5 rounded-t-2xl">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Clock className="size-4 text-primary" />
                  <div>
                    <CardTitle className="text-sm font-bold text-foreground">
                      <T source="Older bookings needing timing review" />
                    </CardTitle>
                    <CardDescription className="text-[11px] text-muted-foreground mt-0.5">
                      <T source="These bookings have no reliable saved end time. Review their original tour information before assigning a duration." />
                    </CardDescription>
                  </div>
                </div>
                <Badge variant="outline" className="text-xs font-bold px-2 py-0.5">
                  {timingReview.length}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="p-4 sm:p-5 space-y-3 text-xs">
              {timingReview.length === 0 ? (
                <div className="flex items-center gap-2.5 p-4 rounded-xl border border-emerald-500/20 bg-emerald-500/5 text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span className="font-semibold"><T source="No bookings need timing review." /></span>
                </div>
              ) : (
                <>
                  <div className="space-y-3">
                    {pagedTimingReview.map((booking) => (
                      <div
                        key={booking.id}
                        className="rounded-xl border border-border/70 bg-card p-3.5 space-y-2 hover:border-primary/30 transition-colors shadow-2xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="space-y-0.5">
                            <Link
                              className="font-bold text-primary hover:underline text-xs"
                              href={`/bookings?bookingId=${booking.id}`}
                            >
                              {booking.officialReference ?? t("Booking")}
                            </Link>
                            <p className="text-[11px] text-muted-foreground">
                              {booking.product ? t(booking.product.name) : t("Tour unavailable")}
                            </p>
                          </div>
                          <Badge variant="outline" className="text-[10px] font-semibold text-amber-700 dark:text-amber-300 border-amber-500/30 bg-amber-500/10">
                            {t(booking.serviceTimingReviewReason)}
                          </Badge>
                        </div>
                        <TimingResolution booking={booking} onResolved={() => setRevision((value) => value + 1)} />
                      </div>
                    ))}
                  </div>

                  {/* Compact Pagination for Timing Reviews */}
                  {timingReview.length > timingPageSize && (
                    <div className="flex items-center justify-between pt-2 border-t border-border/60 text-xs">
                      <span className="text-muted-foreground text-[11px]">
                        {t("Showing {from}-{to} of {total}", {
                          from: (timingPage - 1) * timingPageSize + 1,
                          to: Math.min(timingPage * timingPageSize, timingReview.length),
                          total: timingReview.length,
                        })}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={timingPage <= 1}
                          onClick={() => setTimingPage((p) => Math.max(1, p - 1))}
                          className="h-7 w-7 p-0 rounded-lg"
                          aria-label={t("Previous")}
                        >
                          <ChevronLeft className="size-3.5" />
                        </Button>
                        <span className="px-2 text-[11px] font-semibold text-foreground">
                          {timingPage} / {totalTimingPages}
                        </span>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={timingPage >= totalTimingPages}
                          onClick={() => setTimingPage((p) => Math.min(totalTimingPages, p + 1))}
                          className="h-7 w-7 p-0 rounded-lg"
                          aria-label={t("Next")}
                        >
                          <ChevronRight className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
