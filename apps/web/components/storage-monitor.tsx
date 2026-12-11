"use client";
import { useEffect, useMemo, useState } from "react";
import { fetchApiResponse as fetch, requestErrorMessage } from "@/lib/api-fetch";
import { useT, T, useLocalization } from "@/components/localization-provider";
import { toast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { SearchInput } from "@/components/ui/search-input";
import { uiDateTimeFormat } from "@/lib/locale-format";
import {
  AlertOctagon,
  AlertTriangle,
  ArrowUpRight,
  Building2,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  FolderArchive,
  HardDrive,
  ImageIcon,
  Layers,
  LoaderCircle,
  MessageSquare,
  Receipt,
  RefreshCw,
  Server,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { cn } from "@/lib/utils";

type Usage = { usedBytes: number; files: number };
type Summary = Usage & {
  driver: string;
  encryptedFiles: boolean;
  warning: boolean;
  checkedAt: string;
  draftRetentionDays: number;
  disk: null | { totalBytes: number; freeBytes: number };
  limits: {
    maxBytes: number;
    companyMaxBytes: number;
    maxFiles: number;
    companyMaxFiles: number;
    minFreeBytes: number;
  };
  families: (Usage & { namespace: string })[];
  companies: (Usage & { id: string; name: string })[];
};

type ConnectedEntity = {
  kind: "BOOKING" | "TOUR" | "DISPUTE" | "CHAT" | "FINANCE" | "WALLET";
  id: string;
  title: string;
  subtitle?: string | null;
  url: string;
  originalFileName?: string | null;
  status?: string | null;
};

type StoredFile = {
  namespace: string;
  storageKey: string;
  byteSize: number;
  state: string;
  canRequestDeletion: boolean;
  createdAt: string;
  checkedAt: string;
  partnerCompanyId: string | null;
  partnerName: string | null;
  connected?: ConnectedEntity | null;
};

type Reconciliation = {
  checkedAt: string;
  families: Array<{ namespace: string; status: "COMPLETE" | "LIMIT" | "REMOTE"; pending?: number; missing?: number; untracked?: number; files?: number }>;
};

export function StorageMonitor() {
  const t = useT(),
    { locale } = useLocalization();
  const [data, setData] = useState<Summary | null>(null),
    [error, setError] = useState("");
  const [revision, setRevision] = useState(0),
    [busy, setBusy] = useState(true);

  // Search & Pagination for company upload stores
  const [companySearch, setCompanySearch] = useState("");
  const [companyPage, setCompanyPage] = useState(1);
  const companyPageSize = 5;

  // Stored Files Explorer state
  const [report, setReport] = useState<Reconciliation | null>(null);
  const [checkingFiles, setCheckingFiles] = useState(false);
  const [reconciliationError, setReconciliationError] = useState("");
  const [files, setFiles] = useState<StoredFile[]>([]);
  const [filesTotal, setFilesTotal] = useState(0);
  const [filesPage, setFilesPage] = useState(1);
  const filesPageSize = 10;
  const [filesNamespace, setFilesNamespace] = useState<string>("ALL");
  const [filesSearch, setFilesSearch] = useState("");
  const [filesBusy, setFilesBusy] = useState(false);
  const [filesError, setFilesError] = useState("");
  const [filesRevision, setFilesRevision] = useState(0);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);

  const formatDateTime = useMemo(() => {
    const formatter = uiDateTimeFormat(locale, { timeZone: "Africa/Cairo" });
    return (value: string) => {
      try {
        return formatter.format(new Date(value));
      } catch {
        return value;
      }
    };
  }, [locale]);

  const formatFileBytes = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  };

  const number = useMemo(
    () => new Intl.NumberFormat(locale === "und" ? "en" : locale, { maximumFractionDigits: 2 }),
    [locale]
  );
  const size = (n: number) => `${number.format(n / 1024 ** 3)} GiB`;
  const limit = (n: number) => (n ? size(n) : t("Unlimited"));
  const labels: Record<string, string> = {
    "product-images": t("Tour photos"),
    "booking-documents": t("Booking documents"),
    "finance-receipts": t("Finance receipts"),
    "dispute-attachments": t("Dispute attachments"),
    "chat-attachments": t("Chat attachments"),
  };

  function getCategoryBadge(namespace: string) {
    switch (namespace) {
      case "booking-documents":
        return {
          label: labels["booking-documents"] ?? t("Booking documents"),
          icon: FileText,
          className: "border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-400",
        };
      case "finance-receipts":
        return {
          label: labels["finance-receipts"] ?? t("Finance receipts"),
          icon: Receipt,
          className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
        };
      case "dispute-attachments":
        return {
          label: labels["dispute-attachments"] ?? t("Dispute attachments"),
          icon: AlertOctagon,
          className: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400",
        };
      case "chat-attachments":
        return {
          label: labels["chat-attachments"] ?? t("Chat attachments"),
          icon: MessageSquare,
          className: "border-purple-500/30 bg-purple-500/10 text-purple-700 dark:text-purple-400",
        };
      case "product-images":
        return {
          label: labels["product-images"] ?? t("Tour photos"),
          icon: ImageIcon,
          className: "border-cyan-500/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-400",
        };
      default:
        return {
          label: namespace,
          icon: Layers,
          className: "border-border text-muted-foreground bg-muted/40",
        };
    }
  }

  // Load Stored Files Inventory
  useEffect(() => {
    const controller = new AbortController();
    setFilesBusy(true);
    setFilesError("");
    const params = new URLSearchParams({
      page: String(filesPage),
      pageSize: String(filesPageSize),
    });
    if (filesNamespace !== "ALL") params.set("namespace", filesNamespace);
    if (filesSearch.trim()) params.set("search", filesSearch.trim());

    void fetch(`/api/platform/operations/storage/files?${params.toString()}`, { signal: controller.signal })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.message ?? "Files list could not be loaded.");
        if (!controller.signal.aborted) {
          setFiles(body.data.items);
          setFilesTotal(body.data.total);
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          const msg = requestErrorMessage(e, "Files list could not be loaded.");
          setFilesError(msg);
          toast.error(t(msg));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setFilesBusy(false);
      });
    return () => controller.abort();
  }, [filesPage, filesNamespace, filesSearch, filesRevision]);

  useEffect(() => {
    setFilesPage(1);
  }, [filesNamespace, filesSearch]);

  async function checkStoredFiles() {
    setCheckingFiles(true);
    setReconciliationError("");
    try {
      const response = await fetch("/api/platform/operations/storage/reconciliation");
      const body = await response.json() as { data?: Reconciliation; message?: string };
      if (!response.ok || !body.data) throw new Error(body.message ?? t("Storage comparison failed."));
      setReport(body.data);
    } catch (error) { setReconciliationError(requestErrorMessage(error, t("Storage comparison failed."))); }
    finally { setCheckingFiles(false); }
  }

  function requestDeleteFile(namespace: string, storageKey: string) {
    toast.warning(
      t("Queue file '{key}' for permanent deletion?", {
        key: storageKey,
      }),
      {
        title: t("Confirm Permanent Delete"),
        duration: 10000,
        action: {
          label: t("Confirm Delete"),
          variant: "destructive",
          onClick: () => {
            void handleDeleteFile(namespace, storageKey);
          },
        },
        secondaryAction: {
          label: t("Cancel"),
          onClick: () => toast.dismiss(),
        },
      }
    );
  }

  function requestBulkDelete() {
    if (selectedKeys.size === 0) return;
    toast.warning(
      t("Queue {count} selected files for permanent deletion?", {
        count: selectedKeys.size,
      }),
      {
        title: t("Confirm Bulk Deletion"),
        duration: 10000,
        action: {
          label: t("Confirm Delete"),
          variant: "destructive",
          onClick: () => {
            void handleBulkDelete();
          },
        },
        secondaryAction: {
          label: t("Cancel"),
          onClick: () => toast.dismiss(),
        },
      }
    );
  }

  async function handleDeleteFile(namespace: string, storageKey: string) {
    setDeletingKey(storageKey);
    try {
      const res = await fetch("/api/platform/operations/storage/files", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ namespace, storageKey }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message ?? t("File deletion failed"));
      }
      setFilesRevision((v) => v + 1);
      setRevision((v) => v + 1);
      setSelectedKeys((prev) => {
        const next = new Set(prev);
        next.delete(storageKey);
        return next;
      });
      toast.success(
        t("File '{key}' queued for deletion.", {
          key: storageKey,
        })
      );
    } catch (err) {
      console.error(err);
      toast.error(requestErrorMessage(err, t("File deletion failed")));
    } finally {
      setDeletingKey(null);
    }
  }

  async function handleBulkDelete() {
    if (selectedKeys.size === 0) return;
    setIsBulkDeleting(true);
    try {
      const filesToDelete = files
        .filter((f) => f.canRequestDeletion && selectedKeys.has(f.storageKey))
        .map((f) => ({ namespace: f.namespace, storageKey: f.storageKey }));

      const res = await fetch("/api/platform/operations/storage/files/bulk-delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ files: filesToDelete }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message ?? t("Bulk deletion failed"));
      }
      setFilesRevision((v) => v + 1);
      setRevision((v) => v + 1);
      const { data: { queuedCount, skippedCount } } = await res.json() as { data: { queuedCount: number; skippedCount: number } };
      setSelectedKeys(new Set());
      toast.success(
        t("{queued} queued for deletion. {skipped} skipped.", {
          queued: queuedCount, skipped: skippedCount,
        })
      );
    } catch (err) {
      console.error(err);
      toast.error(requestErrorMessage(err, t("Bulk deletion failed")));
    } finally {
      setIsBulkDeleting(false);
    }
  }

  const eligibleFiles = files.filter(file => file.canRequestDeletion);
  const allEligibleSelected = eligibleFiles.length > 0 && eligibleFiles.every(file => selectedKeys.has(file.storageKey));
  const toggleSelectAll = () => {
    if (allEligibleSelected) {
      setSelectedKeys(new Set());
    } else {
      setSelectedKeys(new Set(eligibleFiles.map((f) => f.storageKey)));
    }
  };

  const toggleSelectOne = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const totalFilesPages = Math.max(1, Math.ceil(filesTotal / filesPageSize));

  useEffect(() => {
    const controller = new AbortController();
    setBusy(true);
    setError("");
    void fetch("/api/platform/operations/storage", { signal: controller.signal })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.message ?? "Storage usage could not be loaded.");
        if (!controller.signal.aborted) setData(body.data);
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          const msg = requestErrorMessage(e, "Storage usage could not be loaded.");
          setError(msg);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [revision]);

  const filteredCompanies = useMemo(() => {
    if (!data?.companies) return [];
    if (!companySearch.trim()) return data.companies;
    const q = companySearch.toLowerCase();
    return data.companies.filter((c) => c.name.toLowerCase().includes(q));
  }, [data?.companies, companySearch]);

  const totalCompanyPages = Math.max(1, Math.ceil(filteredCompanies.length / companyPageSize));
  const pagedCompanies = useMemo(() => {
    const start = (companyPage - 1) * companyPageSize;
    return filteredCompanies.slice(start, start + companyPageSize);
  }, [filteredCompanies, companyPage]);

  // Reset page when search changes
  useEffect(() => {
    setCompanyPage(1);
  }, [companySearch]);

  return (
    <Card id="storage-explorer" className="border-border/80 rounded-2xl shadow-xs">
      <CardHeader className="bg-muted/20 border-b border-border/70 p-4 sm:p-5 flex flex-row flex-wrap items-center justify-between gap-3 rounded-t-2xl">
        <div className="flex items-center gap-2.5">
          <div className="grid size-9 place-items-center rounded-xl bg-primary/10 text-primary border border-primary/20 shrink-0">
            <HardDrive className="size-4.5" />
          </div>
          <div>
            <CardTitle className="text-base font-bold text-foreground">
              <T source="Upload storage" />
            </CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">
              <T source="Metered file quotas, disk utilization, and partner asset storage." />
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {data && (
            <Badge
              variant="outline"
              className={cn(
                "text-xs font-semibold px-2.5 py-0.5",
                data.warning
                  ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400"
                  : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
              )}
            >
              {data.warning ? <T source="Storage Approaching Limit" /> : <T source="Storage Healthy" />}
            </Badge>
          )}

          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => setRevision((n) => n + 1)}
            className="h-8 text-xs font-semibold gap-1.5 rounded-xl shadow-2xs"
          >
            <RefreshCw className={cn("size-3.5", busy && "animate-spin")} />
            <span><T source="Refresh storage usage" /></span>
          </Button>
        </div>
      </CardHeader>

      <CardContent className="p-4 sm:p-5 space-y-5 text-sm" aria-busy={busy}>
        {error && (
          <p role="alert" className="text-xs font-semibold text-destructive p-3 rounded-xl bg-destructive/10 border border-destructive/20">
            {t(error)}
          </p>
        )}

        {busy && !data && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-24 rounded-2xl bg-muted/30 border border-border/60 animate-pulse" />
              ))}
            </div>
            <p role="status" className="text-xs text-muted-foreground text-center py-2">
              <T source="Loading storage usage…" />
            </p>
          </div>
        )}

        {data && (
          <>
            {data.warning && (
              <p
                role="alert"
                className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300 font-medium flex items-center gap-2"
              >
                <AlertTriangle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>
                  <T source="Storage is approaching its limit. Review disk space and backups before increasing upload limits." />
                </span>
              </p>
            )}

            {/* 4 Summary Metric Cards */}
            <dl className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
              <div className="p-3.5 rounded-2xl border border-border/70 bg-card space-y-1.5 shadow-2xs">
                <dt className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                  <HardDrive className="size-3.5 text-primary" />
                  <T source="Metered uploads" />
                </dt>
                <dd className="font-bold text-lg text-foreground tabular-nums">
                  {size(data.usedBytes)} / {limit(data.limits.maxBytes)}
                </dd>
                <dd className="text-xs text-muted-foreground">
                  {t("{count} files", { count: number.format(data.files) })}
                </dd>
                {data.limits.maxBytes > 0 && (
                  <div className="h-1.5 rounded-full bg-muted/60 overflow-hidden mt-2">
                    <div
                      className="h-full rounded-full bg-primary transition-all duration-300"
                      style={{ width: `${Math.min(100, (data.usedBytes / data.limits.maxBytes) * 100)}%` }}
                    />
                  </div>
                )}
              </div>

              <div className="p-3.5 rounded-2xl border border-border/70 bg-card space-y-1.5 shadow-2xs">
                <dt className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                  <ShieldCheck className="size-3.5 text-emerald-500" />
                  <T source="Private file storage" />
                </dt>
                <dd className="font-bold text-lg text-foreground">
                  {data.encryptedFiles
                    ? t("Encrypted VPS filesystem")
                    : data.driver === "s3"
                    ? t("Private S3 storage")
                    : t("Development filesystem")}
                </dd>
                <dd className="text-xs text-muted-foreground font-mono">
                  {data.encryptedFiles ? t("Encrypted at rest") : t("Driver: {driver}", { driver: data.driver.toUpperCase() })}
                </dd>
              </div>

              {data.disk && (
                <div className="p-3.5 rounded-2xl border border-border/70 bg-card space-y-1.5 shadow-2xs">
                  <dt className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                    <Server className="size-3.5 text-blue-500" />
                    <T source="Server disk free" />
                  </dt>
                  <dd className="font-bold text-lg text-foreground tabular-nums">
                    {size(data.disk.freeBytes)} / {size(data.disk.totalBytes)}
                  </dd>
                  <dd className="text-xs text-muted-foreground truncate">
                    {t("Reserved free space: {size}", { size: size(data.limits.minFreeBytes) })}
                  </dd>
                  {data.disk.totalBytes > 0 && (
                    <div className="h-1.5 rounded-full bg-muted/60 overflow-hidden mt-2">
                      <div
                        className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                        style={{ width: `${Math.min(100, (data.disk.freeBytes / data.disk.totalBytes) * 100)}%` }}
                      />
                    </div>
                  )}
                </div>
              )}

              <div className="p-3.5 rounded-2xl border border-border/70 bg-card space-y-1.5 shadow-2xs">
                <dt className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                  <Building2 className="size-3.5 text-amber-500" />
                  <T source="Per-company upload limit" />
                </dt>
                <dd className="font-bold text-lg text-foreground tabular-nums">
                  {limit(data.limits.companyMaxBytes)}
                </dd>
                <dd className="text-xs text-muted-foreground">
                  {data.limits.companyMaxFiles
                    ? t("{count} files", { count: number.format(data.limits.companyMaxFiles) })
                    : t("Unlimited files")}
                </dd>
                <p className="text-[11px] text-muted-foreground pt-1 border-t border-border/50">
                  <span className="font-medium text-foreground"><T source="Abandoned draft document expiry" />:</span>{" "}
                  {data.draftRetentionDays
                    ? t("After {days} inactive days", { days: data.draftRetentionDays })
                    : t("Off — draft documents are preserved")}
                </p>
              </div>
            </dl>

            <p className="text-xs text-muted-foreground">
              <T source="Usage includes reserved uploads. Existing files from before metering need a separate inventory. Disk space also includes databases, logs, caches and backups. Limits are configured on the server." />
            </p>

            {/* Split Section: Upload Types Breakdown & Paginated Company Storage */}
            <div className="grid gap-5 lg:grid-cols-12">
              {/* Upload Type Distribution */}
              <div className="lg:col-span-5 p-4 rounded-2xl border border-border/70 bg-card space-y-3 shadow-2xs">
                <div className="overflow-x-auto">
                  <table className="w-full text-start text-xs">
                    <caption className="mb-3 text-start font-bold text-foreground text-xs flex items-center gap-1.5">
                      <Layers className="size-3.5 text-primary" />
                      <T source="Storage by upload type" />
                    </caption>
                    <thead>
                      <tr className="border-b border-border/60 text-muted-foreground">
                        <th className="text-start pb-2 font-semibold"><T source="Type" /></th>
                        <th className="text-start pb-2 font-semibold"><T source="Files" /></th>
                        <th className="text-start pb-2 font-semibold"><T source="Size" /></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/40">
                      {data.families.map((row) => (
                        <tr key={row.namespace} className="hover:bg-muted/30 transition-colors">
                          <td className="py-2.5 font-semibold text-foreground">
                            {labels[row.namespace] ?? row.namespace}
                          </td>
                          <td className="py-2.5 text-muted-foreground tabular-nums">
                            {number.format(row.files)}
                          </td>
                          <td className="py-2.5 font-mono font-bold text-foreground tabular-nums" dir="ltr">
                            {size(row.usedBytes)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Company Upload Stores with Search and Pagination */}
              <div className="lg:col-span-7 p-4 rounded-2xl border border-border/70 bg-card space-y-3 shadow-2xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-2 border-b border-border/60">
                  <caption className="text-start font-bold text-foreground text-xs flex items-center gap-1.5">
                    <Building2 className="size-3.5 text-primary" />
                    <T source="Largest company upload stores (up to 100)" />
                  </caption>
                  <div className="w-full sm:w-48">
                    <SearchInput
                      aria-label={t("Filter agencies…")}
                      placeholder={t("Filter agencies…")}
                      value={companySearch}
                      onValueChange={setCompanySearch}
                      className="h-8 text-xs rounded-xl"
                    />
                  </div>
                </div>

                <div className="overflow-x-auto min-h-[190px]">
                  <table className="w-full text-start text-xs">
                    <thead>
                      <tr className="border-b border-border/60 text-muted-foreground">
                        <th className="text-start pb-2 font-semibold"><T source="Partner" /></th>
                        <th className="text-start pb-2 font-semibold"><T source="Files" /></th>
                        <th className="text-start pb-2 font-semibold"><T source="Size" /></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/40">
                      {pagedCompanies.length === 0 ? (
                        <tr>
                          <td colSpan={3} className="py-6 text-center text-xs text-muted-foreground">
                            <T source="No partner agencies match your search." />
                          </td>
                        </tr>
                      ) : (
                        pagedCompanies.map((row) => (
                          <tr key={row.id} className="hover:bg-muted/30 transition-colors">
                            <td className="py-2.5 font-semibold text-foreground truncate max-w-[200px]">
                              {row.name}
                            </td>
                            <td className="py-2.5 text-muted-foreground tabular-nums">
                              {number.format(row.files)}
                            </td>
                            <td className="py-2.5 font-mono font-bold text-foreground tabular-nums" dir="ltr">
                              {size(row.usedBytes)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Compact Pagination Controls */}
                {filteredCompanies.length > companyPageSize && (
                  <div className="flex items-center justify-between pt-2.5 border-t border-border/60 text-xs">
                    <span className="text-muted-foreground text-[11px]">
                      {t("Showing {from}-{to} of {total}", {
                        from: (companyPage - 1) * companyPageSize + 1,
                        to: Math.min(companyPage * companyPageSize, filteredCompanies.length),
                        total: filteredCompanies.length,
                      })}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={companyPage <= 1}
                        onClick={() => setCompanyPage((p) => Math.max(1, p - 1))}
                        className="h-7 w-7 p-0 rounded-lg"
                        aria-label={t("Previous")}
                      >
                        <ChevronLeft className="size-3.5" />
                      </Button>
                      <span className="px-2 text-[11px] font-semibold text-foreground">
                        {companyPage} / {totalCompanyPages}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={companyPage >= totalCompanyPages}
                        onClick={() => setCompanyPage((p) => Math.min(totalCompanyPages, p + 1))}
                        className="h-7 w-7 p-0 rounded-lg"
                        aria-label={t("Next")}
                      >
                        <ChevronRight className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Stored Files & Documents Explorer */}
            <Card className="border-border/80 rounded-2xl shadow-xs mt-6">
              <CardHeader className="bg-muted/20 border-b border-border/70 p-4 sm:p-5 rounded-t-2xl">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="grid size-8 place-items-center rounded-xl bg-primary/10 text-primary border border-primary/20 shrink-0">
                      <FolderArchive className="size-4" />
                    </div>
                    <div>
                      <CardTitle className="text-sm font-bold text-foreground">
                        <T source="Stored Files & Documents Explorer" />
                      </CardTitle>
                      <CardDescription className="text-[11px] text-muted-foreground mt-0.5">
                        <T source="Browse upload records and compare them with the files on disk." />
                      </CardDescription>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="w-full sm:w-56">
                      <SearchInput
                        aria-label={t("Search storage key or file name…")}
                        placeholder={t("Search storage key or file name…")}
                        value={filesSearch}
                        onValueChange={setFilesSearch}
                        className="h-8 text-xs rounded-xl"
                      />
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={filesBusy}
                      onClick={() => setFilesRevision((v) => v + 1)}
                      className="h-8 w-8 p-0 rounded-xl"
                      aria-label={t("Refresh files inventory")}
                    >
                      <RefreshCw className={cn("size-3.5", filesBusy && "animate-spin")} />
                    </Button>
                  </div>
                </div>

                <div className="space-y-3 border-t border-border/50 pt-3">
                  <Button type="button" variant="outline" size="sm" disabled={checkingFiles} onClick={() => void checkStoredFiles()}>
                    {checkingFiles ? <T source="Comparing storage files…" /> : <T source="Compare files with database" />}
                  </Button>
                  {reconciliationError && <p role="alert" className="text-xs text-destructive">{reconciliationError}</p>}
                  {report && <div aria-live="polite" className="space-y-2 text-xs">
                    <p className="text-muted-foreground">{formatDateTime(report.checkedAt)} · <T source="Current database and configured storage only" /></p>
                    <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {report.families.map(family => (
                        <li key={family.namespace} className="rounded-lg border border-border p-2">
                          <p className="font-semibold">{getCategoryBadge(family.namespace).label}</p>
                          {family.status === "COMPLETE" && <p className="text-muted-foreground">
                            <T source="{files} files · {missing} missing · {untracked} untracked · {pending} pending deletion"
                              values={{ files: family.files ?? 0, missing: family.missing ?? 0, untracked: family.untracked ?? 0, pending: family.pending ?? 0 }} />
                          </p>}
                          {family.status === "REMOTE" && <p><T source="Remote storage · {pending} pending deletion" values={{ pending: family.pending ?? 0 }} /></p>}
                          {family.status === "LIMIT" && <p><T source="This file category exceeded the comparison limit." /></p>}
                        </li>
                      ))}
                    </ul>
                  </div>}
                </div>

                {/* Namespace Filter Pills */}
                <div className="flex flex-wrap items-center gap-1.5 pt-3 border-t border-border/50">
                  {(
                    [
                      "ALL",
                      "booking-documents",
                      "chat-attachments",
                      "dispute-attachments",
                      "finance-receipts",
                      "product-images",
                    ] as const
                  ).map((ns) => {
                    const isSelected = filesNamespace === ns;
                    return (
                      <button
                        key={ns}
                        type="button"
                        onClick={() => setFilesNamespace(ns)}
                        className={cn(
                          "rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer border",
                          isSelected
                            ? "bg-primary text-primary-foreground border-primary shadow-2xs font-bold"
                            : "border-border/70 bg-card text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                        )}
                      >
                        {ns === "ALL" && <T source="All Files" />}
                        {ns === "booking-documents" && <T source="Booking documents" />}
                        {ns === "chat-attachments" && <T source="Chat attachments" />}
                        {ns === "dispute-attachments" && <T source="Dispute attachments" />}
                        {ns === "finance-receipts" && <T source="Finance receipts" />}
                        {ns === "product-images" && <T source="Tour photos" />}
                      </button>
                    );
                  })}
                </div>
              </CardHeader>

              <CardContent className="p-4 sm:p-5 space-y-4">
                {/* Bulk Action Toolbar */}
                {selectedKeys.size > 0 && (
                  <div className="p-2.5 rounded-xl border border-primary/30 bg-primary/5 flex items-center justify-between gap-3 text-xs">
                    <span className="font-semibold text-foreground">
                      <T
                        source="{count} file(s) selected"
                        values={{ count: selectedKeys.size }}
                      />
                    </span>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setSelectedKeys(new Set())}
                        className="h-7 text-xs px-2.5 rounded-lg text-muted-foreground hover:text-foreground"
                      >
                        <T source="Deselect All" />
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        disabled={isBulkDeleting}
                        onClick={requestBulkDelete}
                        className="h-7 text-xs px-3 font-bold rounded-lg gap-1.5 shadow-2xs"
                      >
                        {isBulkDeleting ? (
                          <LoaderCircle className="size-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="size-3.5" />
                        )}
                        <span>
                          <T
                            source="Delete Selected ({count})"
                            values={{ count: selectedKeys.size }}
                          />
                        </span>
                      </Button>
                    </div>
                  </div>
                )}

                {/* Files Table */}
                <div className="overflow-x-auto min-h-[260px] rounded-xl border border-border/60">
                  <table className="w-full min-w-[980px] border-separate border-spacing-0 text-start text-xs">
                    <thead className="bg-muted/50 select-none">
                      <tr className="select-none">
                        <th className="w-9 min-w-9 px-3 py-3 text-center border-b border-border/80 bg-muted/50 first:rounded-tl-xl">
                          <input
                            type="checkbox"
                            checked={allEligibleSelected}
                            disabled={!eligibleFiles.length}
                            onChange={toggleSelectAll}
                            aria-label={t("Select all files on this page")}
                            className="size-3.5 rounded border-border text-primary accent-primary cursor-pointer"
                          />
                        </th>
                        <th className="min-w-[130px] px-3 py-3 text-start font-semibold text-muted-foreground border-b border-border/80 bg-muted/50"><T source="Category" /></th>
                        <th className="min-w-[220px] px-3 py-3 text-start font-semibold text-muted-foreground border-b border-border/80 bg-muted/50"><T source="Storage key & file" /></th>
                        <th className="min-w-[200px] px-3 py-3 text-start font-semibold text-muted-foreground border-b border-border/80 bg-muted/50"><T source="Connected entity" /></th>
                        <th className="min-w-[120px] px-3 py-3 text-start font-semibold text-muted-foreground border-b border-border/80 bg-muted/50"><T source="Partner" /></th>
                        <th className="min-w-[80px] px-3 py-3 text-start font-semibold text-muted-foreground border-b border-border/80 bg-muted/50"><T source="Size" /></th>
                        <th className="min-w-[110px] px-3 py-3 text-start font-semibold text-muted-foreground border-b border-border/80 bg-muted/50"><T source="Uploaded" /></th>
                        <th className="min-w-[100px] px-3 py-3 text-end font-semibold text-muted-foreground border-b border-border/80 bg-muted/50 last:rounded-tr-xl"><T source="Actions" /></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/40">
                      {filesBusy && files.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-12 text-center text-xs text-muted-foreground">
                            <LoaderCircle className="size-5 animate-spin mx-auto mb-2 text-primary" />
                            <T source="Loading files inventory…" />
                          </td>
                        </tr>
                      ) : files.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-10 text-center text-xs text-muted-foreground">
                            <T source="No stored files match the selected filter." />
                          </td>
                        </tr>
                      ) : (
                        files.map((file) => {
                          const isSelected = file.canRequestDeletion && selectedKeys.has(file.storageKey);
                          const isDeletingThis = deletingKey === file.storageKey;
                          const badge = getCategoryBadge(file.namespace);
                          const BadgeIcon = badge.icon;

                          return (
                            <tr
                              key={file.storageKey}
                              className={cn(
                                "hover:bg-muted/30 transition-colors",
                                isSelected && "bg-primary/5"
                              )}
                            >
                              <td className="px-3 py-2.5 text-center border-b border-border/40">
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  disabled={!file.canRequestDeletion}
                                  onChange={() => toggleSelectOne(file.storageKey)}
                                  aria-label={file.storageKey}
                                  className="size-3.5 rounded border-border text-primary accent-primary cursor-pointer"
                                />
                              </td>
                              <td className="px-3 py-2.5 border-b border-border/40">
                                <Badge variant="outline" className={cn("text-[10px] font-bold px-2 py-0.5 gap-1", badge.className)}>
                                  <BadgeIcon className="size-3" />
                                  <span>
                                    {file.namespace === "booking-documents" && <T source="Booking documents" />}
                                    {file.namespace === "finance-receipts" && <T source="Finance receipts" />}
                                    {file.namespace === "dispute-attachments" && <T source="Dispute attachments" />}
                                    {file.namespace === "chat-attachments" && <T source="Chat attachments" />}
                                    {file.namespace === "product-images" && <T source="Tour photos" />}
                                  </span>
                                </Badge>
                              </td>
                              <td className="px-3 py-2.5 border-b border-border/40">
                                <div className="space-y-0.5 max-w-xs sm:max-w-sm truncate">
                                  {file.connected?.originalFileName && (
                                    <div className="font-semibold text-xs text-foreground truncate" title={file.connected.originalFileName}>
                                      {file.connected.originalFileName}
                                    </div>
                                  )}
                                  <a
                                    href={`/api/platform/operations/storage/files/download?namespace=${encodeURIComponent(file.namespace)}&storageKey=${encodeURIComponent(file.storageKey)}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="font-mono text-[11px] text-muted-foreground hover:text-primary flex items-center gap-1 truncate"
                                    title={file.storageKey}
                                  >
                                    <span className="truncate">{file.storageKey}</span>
                                    <ExternalLink className="size-2.5 shrink-0 opacity-60" />
                                  </a>
                                </div>
                              </td>
                              <td className="px-3 py-2.5 border-b border-border/40">
                                {file.connected ? (
                                  <div className="flex flex-col gap-0.5 max-w-[220px]">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <Badge
                                        variant="outline"
                                        className={cn(
                                          "text-[9px] font-bold px-1.5 py-0 leading-tight uppercase tracking-wider",
                                          file.connected.kind === "BOOKING" && "border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-400",
                                          file.connected.kind === "TOUR" && "border-cyan-500/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-400",
                                          file.connected.kind === "DISPUTE" && "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-400",
                                          file.connected.kind === "CHAT" && "border-purple-500/30 bg-purple-500/10 text-purple-700 dark:text-purple-400",
                                          file.connected.kind === "FINANCE" && "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
                                          file.connected.kind === "WALLET" && "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400"
                                        )}
                                      >
                                        {file.connected.kind === "BOOKING" && <T source="Booking" />}
                                        {file.connected.kind === "TOUR" && <T source="Tour" />}
                                        {file.connected.kind === "DISPUTE" && <T source="Dispute" />}
                                        {file.connected.kind === "CHAT" && <T source="Chat" />}
                                        {file.connected.kind === "FINANCE" && <T source="Finance" />}
                                        {file.connected.kind === "WALLET" && <T source="Wallet" />}
                                      </Badge>
                                      <a
                                        href={file.connected.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-0.5 font-semibold text-xs text-primary hover:underline hover:text-primary/80 transition-colors group truncate"
                                        title={file.connected.title}
                                      >
                                        <span className="truncate">{file.connected.title}</span>
                                        <ArrowUpRight className="size-3 shrink-0 opacity-70 group-hover:opacity-100" />
                                      </a>
                                    </div>
                                    {file.connected.subtitle && (
                                      <span className="text-[11px] text-muted-foreground truncate" title={file.connected.subtitle}>
                                        {file.connected.subtitle}
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <div className="flex flex-col gap-0.5">
                                    <Badge
                                      variant="outline"
                                      className="border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300 text-[10px] font-medium w-fit gap-1"
                                    >
                                      <AlertTriangle className="size-2.5 shrink-0" />
                                      <T source="Unlinked / Orphaned" />
                                    </Badge>
                                    <span className="text-[10px] text-muted-foreground">
                                      {file.state === "PENDING_RM" ? <T source="Pending deletion" /> : <T source="No linked record displayed" />}
                                    </span>
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-2.5 text-muted-foreground truncate max-w-[140px] border-b border-border/40">
                                {file.partnerName ?? <span className="text-muted-foreground/60">—</span>}
                              </td>
                              <td className="px-3 py-2.5 font-mono text-foreground tabular-nums border-b border-border/40 whitespace-nowrap" dir="ltr">
                                {formatFileBytes(file.byteSize)}
                              </td>
                              <td className="px-3 py-2.5 text-muted-foreground tabular-nums text-[11px] border-b border-border/40 whitespace-nowrap">
                                {formatDateTime(file.createdAt)}
                              </td>
                              <td className="px-3 py-2.5 text-end border-b border-border/40 whitespace-nowrap">
                                <div className="flex items-center justify-end gap-1">
                                  {file.connected?.url && (
                                    <Button
                                      asChild
                                      variant="ghost"
                                      size="sm"
                                      className="h-7 w-7 p-0 rounded-lg text-muted-foreground hover:text-primary"
                                      title={t("Open connected details")}
                                    >
                                      <a
                                        href={file.connected.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        aria-label={t("Open connected details")}
                                      >
                                        <ArrowUpRight className="size-3.5" />
                                      </a>
                                    </Button>
                                  )}
                                  <Button
                                    asChild
                                    variant="ghost"
                                    size="sm"
                                    className="h-7 w-7 p-0 rounded-lg text-muted-foreground hover:text-foreground"
                                    title={t("Download file")}
                                  >
                                    <a
                                      href={`/api/platform/operations/storage/files/download?namespace=${encodeURIComponent(file.namespace)}&storageKey=${encodeURIComponent(file.storageKey)}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      download
                                      aria-label={t("Download file")}
                                    >
                                      <Download className="size-3.5" />
                                    </a>
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    disabled={!file.canRequestDeletion || isDeletingThis || isBulkDeleting}
                                    onClick={() => requestDeleteFile(file.namespace, file.storageKey)}
                                    className="h-7 w-7 p-0 rounded-lg text-rose-600 hover:text-rose-700 hover:bg-rose-500/10 dark:text-rose-400"
                                    title={t("Permanently delete")}
                                    aria-label={t("Permanently delete")}
                                  >
                                    {isDeletingThis ? (
                                      <LoaderCircle className="size-3.5 animate-spin" />
                                    ) : (
                                      <Trash2 className="size-3.5" />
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

                {/* Files Pagination */}
                {filesTotal > filesPageSize && (
                  <div className="flex items-center justify-between pt-3 border-t border-border/60 text-xs">
                    <span className="text-muted-foreground text-[11px]">
                      {t("Showing {from}-{to} of {total}", {
                        from: (filesPage - 1) * filesPageSize + 1,
                        to: Math.min(filesPage * filesPageSize, filesTotal),
                        total: filesTotal,
                      })}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={filesPage <= 1}
                        onClick={() => setFilesPage((p) => Math.max(1, p - 1))}
                        className="h-7 w-7 p-0 rounded-lg"
                        aria-label={t("Previous")}
                      >
                        <ChevronLeft className="size-3.5" />
                      </Button>
                      <span className="px-2 text-[11px] font-semibold text-foreground">
                        {filesPage} / {totalFilesPages}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={filesPage >= totalFilesPages}
                        onClick={() => setFilesPage((p) => Math.min(totalFilesPages, p + 1))}
                        className="h-7 w-7 p-0 rounded-lg"
                        aria-label={t("Next")}
                      >
                        <ChevronRight className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {!data.files && (
              <p className="text-xs text-muted-foreground py-2">
                <T source="No metered uploads yet." />
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
