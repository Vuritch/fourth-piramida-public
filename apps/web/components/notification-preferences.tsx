"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Bell,
  CalendarCheck2,
  Check,
  Coins,
  FileSpreadsheet,
  Mail,
  MessageSquare,
  Navigation,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { requestErrorMessage, fetchApiResponse as fetch } from "@/lib/api-fetch";
import { toast } from "@/components/ui/toast";
import { T, useT } from "@/components/localization-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  isNotificationPreference,
  isNotificationPreferenceList,
} from "@/lib/notification-preference-data";

type Preference = { category: string; enabled: boolean };

const CATEGORIES = [
  "BOOKING",
  "PICKUP",
  "STATEMENT",
  "FINANCE",
  "WALLET",
  "EXCEPTION",
  "HOTEL",
  "MESSAGE",
  "DISPUTE",
  "CHAT",
] as const;

export function NotificationPreferences() {
  const t = useT();

  // In-App preferences state
  const [rows, setRows] = useState<Preference[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  // Email delivery preferences state
  const [emailRows, setEmailRows] = useState<Preference[] | null>(null);
  const [emailLoadError, setEmailLoadError] = useState<string | null>(null);
  const [savingEmail, setSavingEmail] = useState<string | null>(null);

  const labels: Record<string, string> = {
    CHAT: t("Chat"),
    BOOKING: t("Booking updates"),
    PICKUP: t("Pickup assignments"),
    STATEMENT: t("Statement updates"),
    FINANCE: t("Financial updates"),
    WALLET: t("Wallet & Settlement updates"),
    EXCEPTION: t("Booking exceptions"),
    HOTEL: t("Hotel suggestions"),
    MESSAGE: t("Business messages"),
    DISPUTE: t("Dispute updates"),
  };

  const categoryIcons: Record<string, React.ComponentType<{ className?: string }>> = {
    CHAT: MessageSquare,
    BOOKING: CalendarCheck2,
    PICKUP: Navigation,
    STATEMENT: FileSpreadsheet,
    FINANCE: Coins,
    WALLET: Wallet,
    EXCEPTION: AlertTriangle,
    MESSAGE: MessageSquare,
    DISPUTE: ShieldAlert,
  };

  useEffect(() => {
    const controller = new AbortController();
    setRows(null);
    setLoadError(null);
    setEmailRows(null);
    setEmailLoadError(null);

    // Fetch in-app preferences
    void (async () => {
      try {
        const response = await fetch("/api/notifications/preferences", { signal: controller.signal });
        if (!response.ok) throw new Error("Notification preferences could not be loaded.");
        const result = (await response.json()) as { data: unknown };
        if (!isNotificationPreferenceList(result.data, CATEGORIES)) {
          throw new Error("Notification preferences could not be loaded.");
        }
        if (!controller.signal.aborted) {
          setRows(result.data);
        }
      } catch (failure) {
        if (!controller.signal.aborted) {
          setLoadError(requestErrorMessage(failure, "Notification preferences could not be loaded."));
        }
      }
    })();

    // Fetch email preferences
    void (async () => {
      try {
        const response = await fetch("/api/notifications/email-preferences", { signal: controller.signal });
        if (!response.ok) throw new Error("Email preferences could not be loaded.");
        const result = (await response.json()) as { data: unknown };
        if (!isNotificationPreferenceList(result.data, CATEGORIES.filter(category => category !== "CHAT"))) {
          throw new Error("Email preferences could not be loaded.");
        }
        if (!controller.signal.aborted) {
          setEmailRows(result.data);
        }
      } catch (failure) {
        if (!controller.signal.aborted) {
          setEmailLoadError(requestErrorMessage(failure, "Email preferences could not be loaded."));
        }
      }
    })();

    return () => controller.abort();
  }, [revision]);

  async function toggleInApp(row: Preference) {
    if (saving) return;
    setSaving(row.category);
    try {
      const response = await fetch(`/api/notifications/preferences/${encodeURIComponent(row.category)}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled: !row.enabled }),
      });
      if (!response.ok) throw new Error("Notification preferences could not be saved.");
      const result = (await response.json()) as { data: Preference };
      if (!isNotificationPreference(result.data) || result.data.category !== row.category) {
        throw new Error("Notification preferences could not be saved.");
      }
      setRows((current) => current?.map((item) => (item.category === row.category ? result.data : item)) ?? null);
      toast.success(t("Notification preferences saved."));
    } catch (failure) {
      setLoadError(requestErrorMessage(failure, "Notification preferences could not be saved."));
    } finally {
      setSaving(null);
    }
  }

  async function toggleEmail(row: Preference) {
    if (savingEmail) return;
    setSavingEmail(row.category);
    try {
      const response = await fetch(`/api/notifications/email-preferences/${encodeURIComponent(row.category)}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled: !row.enabled }),
      });
      if (!response.ok) throw new Error("Email notification preferences could not be saved.");
      const result = (await response.json()) as { data: Preference };
      if (!isNotificationPreference(result.data) || result.data.category !== row.category) {
        throw new Error("Email notification preferences could not be saved.");
      }
      setEmailRows((current) => current?.map((item) => (item.category === row.category ? result.data : item)) ?? null);
      toast.success(t("Email preferences saved."));
    } catch (failure) {
      toast.error(requestErrorMessage(failure, t("Email notification preferences could not be saved.")));
    } finally {
      setSavingEmail(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Loading Skeletons */}
      {!rows && !loadError && (
        <Card className="border-border/80 shadow-xs">
          <CardHeader className="pb-3 border-b border-border/70">
            <div className="flex items-center gap-3">
              <Skeleton className="size-10 rounded-xl" />
              <div className="space-y-1.5">
                <Skeleton className="h-5 w-48 rounded" />
                <Skeleton className="h-3.5 w-72 rounded" />
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-3 pt-4">
            <div className="flex items-center justify-center py-8 text-muted-foreground gap-2">
              <RefreshCw className="size-4 animate-spin" />
              <span className="text-xs"><T source="Loading…" /></span>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Primary Load Error Alert */}
      {loadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-destructive/30 bg-destructive/10 p-4 text-xs text-destructive animate-in fade-in-50"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="size-4 shrink-0" />
            <span className="font-medium">{t(loadError)}</span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setRevision((current) => current + 1)}
            className="h-8 rounded-xl border-destructive/30 hover:bg-destructive/20 text-xs font-semibold"
          >
            <T source="Try again" />
          </Button>
        </div>
      )}

      {/* CARD 1: IN-APP NOTIFICATION FEED */}
      {rows && (
        <Card className="border-border/80 shadow-xs overflow-hidden">
          <CardHeader className="pb-4 border-b border-border/70 bg-card/60">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="grid size-10 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-primary">
                  <Bell className="size-5" />
                </div>
                <div>
                  <CardTitle className="text-base font-bold text-foreground">
                    <T source="Notification preferences" />
                  </CardTitle>
                  <CardDescription className="text-xs text-muted-foreground mt-0.5">
                    <T source="Choose which in-app updates you receive. Preferences are saved to your account." />
                  </CardDescription>
                </div>
              </div>

              <Badge variant="outline" className="text-xs font-semibold text-muted-foreground rounded-full px-3 py-1">
                <T source="In-App Feed" />
              </Badge>
            </div>
          </CardHeader>

          <CardContent className="space-y-4 pt-4">
            <div className="rounded-xl border border-border/70 bg-muted/30 p-3 text-xs text-muted-foreground leading-relaxed flex items-start gap-2.5">
              <AlertCircle className="size-4 text-primary shrink-0 mt-0.5" />
              <span>
                <T source="Critical operational warnings are always delivered. Platform Admins also always receive booking-review events, even when general booking alerts are muted." />
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {rows
                .filter((r) => r.category !== "HOTEL")
                .map((row) => {
                  const Icon = categoryIcons[row.category] ?? Bell;
                  return (
                    <div
                      key={row.category}
                      className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 transition-all ${
                        row.enabled
                          ? "border-border/80 bg-card shadow-2xs hover:border-border"
                          : "border-border/60 bg-muted/20 opacity-80"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`grid size-9 place-items-center rounded-xl border shrink-0 ${
                            row.enabled
                              ? "border-primary/20 bg-primary/10 text-primary"
                              : "border-border bg-muted/60 text-muted-foreground"
                          }`}
                        >
                          <Icon className="size-4.5" />
                        </div>
                        <div className="space-y-0.5 min-w-0">
                          <p className="text-xs font-bold text-foreground truncate">
                            {labels[row.category] ?? row.category}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            {row.enabled ? (
                              <T source="Active in notification feed" />
                            ) : (
                              <T source="Muted in notification feed" />
                            )}
                          </p>
                        </div>
                      </div>

                      <Button
                        size="sm"
                        variant={row.enabled ? "selected" : "outline"}
                        aria-pressed={row.enabled}
                        aria-label={t("Toggle notifications for {category}", {
                          category: labels[row.category] ?? row.category,
                        })}
                        disabled={saving !== null}
                        onClick={() => void toggleInApp(row)}
                        className={`h-8 px-3.5 text-xs font-semibold gap-1.5 rounded-xl shrink-0 transition-all ${
                          row.enabled
                            ? "shadow-2xs"
                            : "border-border text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {saving === row.category ? (
                          <>
                            <RefreshCw className="size-3 animate-spin" />
                            <span><T source="Saving…" /></span>
                          </>
                        ) : row.enabled ? (
                          <>
                            <Check className="size-3" />
                            <span><T source="Active" /></span>
                          </>
                        ) : (
                          <span><T source="Muted" /></span>
                        )}
                      </Button>
                    </div>
                  );
                })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* CARD 2: EMAIL DELIVERY NOTIFICATION PREFERENCES */}
      {rows && (
        <Card className="border-border/80 shadow-xs overflow-hidden">
          <CardHeader className="pb-4 border-b border-border/70 bg-card/60">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="grid size-10 place-items-center rounded-xl border border-blue-500/20 bg-blue-500/10 text-blue-600 dark:text-blue-400">
                  <Mail className="size-5" />
                </div>
                <div>
                  <CardTitle className="text-base font-bold text-foreground">
                    <T source="Email notification preferences" />
                  </CardTitle>
                  <CardDescription className="text-xs text-muted-foreground mt-0.5">
                    <T source="Choose which operational updates are dispatched directly to your registered email address." />
                  </CardDescription>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Badge variant="outline" className="text-xs font-semibold border-blue-500/30 text-blue-600 dark:text-blue-400 bg-blue-500/5 rounded-full px-3 py-1 gap-1">
                  <Mail className="size-3" />
                  <span><T source="Email Delivery" /></span>
                </Badge>
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-4 pt-4">
            <div className="rounded-xl border border-border/70 bg-muted/30 p-3 text-xs text-muted-foreground leading-relaxed flex items-start gap-2.5">
              <ShieldCheck className="size-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <span>
                <T source="Transactional security emails (such as password changes, 2FA codes, session revocations, and critical compliance rulings) are always delivered and cannot be muted." />
              </span>
            </div>

            {emailLoadError && !emailRows && (
              <div className="flex items-center justify-between rounded-xl border border-destructive/20 bg-destructive/5 p-3 text-xs text-destructive">
                <span>{t(emailLoadError)}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setRevision((v) => v + 1)}
                  className="h-7 text-xs"
                >
                  <T source="Retry" />
                </Button>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              {(emailRows ?? rows)
                .filter((r) => r.category !== "HOTEL" && r.category !== "CHAT")
                .map((row) => {
                  const Icon = categoryIcons[row.category] ?? Mail;
                  return (
                    <div
                      key={`email-${row.category}`}
                      className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 transition-all ${
                        row.enabled
                          ? "border-border/80 bg-card shadow-2xs hover:border-border"
                          : "border-border/60 bg-muted/20 opacity-80"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`grid size-9 place-items-center rounded-xl border shrink-0 ${
                            row.enabled
                              ? "border-blue-500/20 bg-blue-500/10 text-blue-600 dark:text-blue-400"
                              : "border-border bg-muted/60 text-muted-foreground"
                          }`}
                        >
                          <Icon className="size-4.5" />
                        </div>
                        <div className="space-y-0.5 min-w-0">
                          <p className="text-xs font-bold text-foreground truncate">
                            {labels[row.category] ?? row.category}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            {row.enabled ? (
                              <T source="Dispatched to your registered email" />
                            ) : (
                              <T source="Muted from email delivery" />
                            )}
                          </p>
                        </div>
                      </div>

                      <Button
                        size="sm"
                        variant={row.enabled ? "selected" : "outline"}
                        aria-pressed={row.enabled}
                        aria-label={t("Toggle email alerts for {category}", {
                          category: labels[row.category] ?? row.category,
                        })}
                        disabled={savingEmail !== null}
                        onClick={() => void toggleEmail(row)}
                        className={`h-8 px-3.5 text-xs font-semibold gap-1.5 rounded-xl shrink-0 transition-all ${
                          row.enabled
                            ? "shadow-2xs"
                            : "border-border text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {savingEmail === row.category ? (
                          <>
                            <RefreshCw className="size-3 animate-spin" />
                            <span><T source="Saving…" /></span>
                          </>
                        ) : row.enabled ? (
                          <>
                            <Check className="size-3" />
                            <span><T source="Active" /></span>
                          </>
                        ) : (
                          <span><T source="Muted" /></span>
                        )}
                      </Button>
                    </div>
                  );
                })}
            </div>

            {/* Email Center Link Footer */}
            <div className="mt-2 rounded-xl border border-border/70 bg-muted/30 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="space-y-0.5">
                <p className="font-semibold text-foreground flex items-center gap-1.5">
                  <Mail className="size-3.5 text-primary" />
                  <span><T source="Outbound Email Center & SMTP Gateway" /></span>
                </p>
                <p className="text-[11px] text-muted-foreground">
                  <T source="Inspect outbound delivery queues, SMTP health, worker logs, and dispatch audit history." />
                </p>
              </div>
              <Button asChild variant="outline" size="sm" className="h-8 text-xs font-semibold gap-1.5 shrink-0 self-start sm:self-auto">
                <Link href="/email-center">
                  <span><T source="Open Email Center" /></span>
                  <ArrowRight className="size-3" />
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
