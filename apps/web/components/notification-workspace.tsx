"use client";
import { refreshAfterSave } from "@/lib/saved-refresh";
import { MemoizedListItem } from "@/components/ui/memoized-list-item";
import { useStableRecords } from "@/lib/use-stable-records";
import { useCommittedCallback } from "@/lib/use-committed-callback";
import { Pagination, useCursorPagination } from "@/components/ui/pagination";
import { safeApplicationLink } from "@/lib/safe-navigation";

function resolveNotificationLink(deepLink: string, category: string, title?: string, body?: string): string | null {
  const safe = safeApplicationLink(deepLink);
  if (!safe) return null;
  if (category === "MESSAGE") {
    return safe.replace(/([?&])bookingId=([^&#]+)/, "$1messageBookingId=$2");
  }
  if (safe.includes("action=cancellation") && safe.startsWith("/bookings") && title?.toLowerCase().includes("cancellation request")) {
    return safe.replace("/bookings", "/approvals").replace("action=cancellation", "tab=CANCELLATIONS");
  }
  const isRestoration =
    safe.includes("restorationRequestId=") ||
    safe.includes("restorationBookingId=") ||
    (Boolean(title) && title!.toLowerCase().includes("restoration"));
  if (isRestoration && !safe.startsWith("/partner")) {
    try {
      const dummyBase = "http://localhost";
      const url = new URL(safe, dummyBase);
      const bookingId = url.searchParams.get("bookingId") ?? url.searchParams.get("restorationBookingId") ?? "";
      const requestId = url.searchParams.get("restorationRequestId");
      const query = new URLSearchParams();
      query.set("tab", "RESTORATIONS");
      if (bookingId) query.set("bookingId", bookingId);
      if (requestId) query.set("restorationRequestId", requestId);
      return `/approvals?${query.toString()}`;
    } catch {
      return "/approvals?tab=RESTORATIONS";
    }
  }
  const isDocument =
    safe.includes("section=documents") ||
    (Boolean(title) && title!.toLowerCase().includes("document")) ||
    (Boolean(body) && body!.toLowerCase().includes("document"));
  if (isDocument && (safe.startsWith("/bookings") || safe.startsWith("/partner/bookings"))) {
    try {
      const dummyBase = "http://localhost";
      const url = new URL(safe, dummyBase);
      if (!url.searchParams.has("section")) {
        url.searchParams.set("section", "documents");
      }
      return `${url.pathname}?${url.searchParams.toString()}`;
    } catch {
      return safe.includes("?") ? `${safe}&section=documents` : `${safe}?section=documents`;
    }
  }
  return safe;
}
import { liveNotificationsConnected } from "@/components/live-notifications";
import { requestErrorMessage, readApiData, fetchApiResponse as fetch } from "@/lib/api-fetch";
import { validateNotificationFeed, validateNotificationPreferences } from "@/lib/workspace-response";
import { toast } from "@/components/ui/toast";
import { T, useT } from "@/components/localization-provider";
import { localizedNotificationBody, localizedNotificationTitle } from "@/components/localized-notification";
import { relativeUiTime, currentUiLocale, uiDateTimeFormat } from "@/lib/locale-format";


import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  Bell,
  Calendar,
  Check,
  CheckCheck,
  Clock,
  DollarSign,
  ExternalLink,
  FileText,
  Inbox,
  MessageSquare,
  Search,
  Settings2,
  ShieldAlert,
  Truck,
  X,
} from "lucide-react";

import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SearchInput } from "@/components/ui/search-input";
import { Skeleton } from "@/components/ui/skeleton";
import { NumberTicker } from "@/components/ui/number-ticker";
import { BorderBeam } from "@/components/ui/border-beam";
import { StatusBeacon } from "@/components/ui/status-beacon";
import { cn } from "@/lib/utils";

type Category = "BOOKING" | "PICKUP" | "STATEMENT" | "FINANCE" | "EXCEPTION" | "HOTEL" | "MESSAGE" | "DISPUTE" | "CHAT";

type Notification = Readonly<{
  id: string;
  category: Category;
  priority: "LOW" | "NORMAL" | "HIGH";
  title: string;
  body: string;
  deepLink: string;
  readAt: string | null;
  archivedAt: string | null;
  createdAt: string;
}>;

type Feed = Readonly<{ rows: readonly Notification[]; unreadCount: number;
  total?: number; highCount?: number; nextCursor?: string | null }>;
type Preference = Readonly<{ category: Category; enabled: boolean }>;

const CATEGORIES: readonly {
  id: Category;
  label: string;
  description: string;
  icon: typeof Bell;
  color: string;
}[] = [
  {
    id: "BOOKING",
    label: "Bookings",
    description: "Submissions, confirmations, cancellations, and resubmissions",
    icon: Calendar,
    color: "text-blue-600 bg-blue-500/10 border-blue-500/20",
  },
  {
    id: "PICKUP",
    label: "Booking Pickups",
    description: "Driver dispatch assignments, pickup manifests, and schedule updates",
    icon: Truck,
    color: "text-amber-600 bg-amber-500/10 border-amber-500/20",
  },
  {
    id: "STATEMENT",
    label: "Statements",
    description: "Periodic settlement invoices, closures, acceptance, and disputes",
    icon: FileText,
    color: "text-purple-600 bg-purple-500/10 border-purple-500/20",
  },
  {
    id: "FINANCE",
    label: "Finance & Ledger",
    description: "Balance threshold alerts, ledger adjustments, and bank transfers",
    icon: DollarSign,
    color: "text-emerald-600 bg-emerald-500/10 border-emerald-500/20",
  },
  {
    id: "EXCEPTION",
    label: "Exceptions",
    description: "Commercial pricing exceptions, tour time slot date blocks, and waivers",
    icon: AlertTriangle,
    color: "text-rose-600 bg-rose-500/10 border-rose-500/20",
  },
  {
    id: "MESSAGE",
    label: "Messages",
    description: "Contextual operational chat threads and partner inquiries",
    icon: MessageSquare,
    color: "text-indigo-600 bg-indigo-500/10 border-indigo-500/20",
  },
  {
    id: "DISPUTE",
    label: "Disputes",
    description: "Independent record disputes, responses, and decisions",
    icon: ShieldAlert,
    color: "text-orange-600 bg-orange-500/10 border-orange-500/20",
  },
] as const;

const data = readApiData;

export function NotificationWorkspace() {
  const translateUi = useT();
  const [feed, setFeed] = useState<Feed>({ rows: [], unreadCount: 0 });
  const [preferences, setPreferences] = useState<readonly Preference[]>([]);
  const [category, setCategory] = useState<Category | "ALL">("ALL");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [archived, setArchived] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const query = searchQuery.trim();
  const [searchReset, setSearchReset] = useState(0);
  function resetSearch() { setSearchQuery(""); setSearchReset((value) => value + 1); }
  const pagination = useCursorPagination(JSON.stringify([category, unreadOnly, archived, query]));
  const feedKey = JSON.stringify([category, unreadOnly, archived, query, pagination.cursor, pagination.size]);
  const activeFeedKey = useRef(feedKey); activeFeedKey.current = feedKey;
  const [viewMode, setViewMode] = useState<"inbox" | "preferences">("inbox");

  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadingMoreRef = useRef(false);
  const requestSequence = useRef(0);
  const visibleRows = useRef(50);
  const refreshRunning = useRef(false);
  const refreshAgain = useRef(false);
  const refreshFailures = useRef(0);
  useEffect(() => { visibleRows.current = Math.max(50, feed.rows.length); }, [feed.rows.length]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [preferenceError, setPreferenceError] = useState<string | null>(null);
  const [preferenceRetry, setPreferenceRetry] = useState(0);



  function feedQuery(cursor = pagination.cursor) {
    const params = new URLSearchParams({ unreadOnly: String(unreadOnly),
      archived: String(archived), limit: String(pagination.size) });
    if (category !== "ALL") params.set("category", category);
    if (query) params.set("search", query);
    if (cursor) params.set("cursor", cursor);
    return params;
  }

  async function loadFeed(quiet = false) {
    if (activeFeedKey.current !== feedKey) return;
    if (quiet && (refreshRunning.current || loadingMoreRef.current)) { refreshAgain.current = true; return; }
    const sequence = ++requestSequence.current;
    refreshRunning.current = true;
    if (!quiet) setLoading(true);
    try {
      const result = await fetch(`/api/notifications?${feedQuery()}`,
        { cache: "no-store" }).then(data<unknown>).then(validateNotificationFeed<Feed>);
      if (sequence === requestSequence.current && activeFeedKey.current === feedKey) { setFeed(result); setFeedError(null); }
      refreshFailures.current = 0;
      return true;
    } catch (cause) {
      refreshFailures.current++;
      if (sequence === requestSequence.current && activeFeedKey.current === feedKey) setFeedError(requestErrorMessage(cause, "Unable to load notifications."));
      return false;
    } finally {
      if (activeFeedKey.current !== feedKey || sequence !== requestSequence.current) return;
      refreshRunning.current = false;
      if (sequence === requestSequence.current) setLoading(false);
      if (refreshAgain.current) { refreshAgain.current = false; void loadFeed(true); }
    }
  }



  useEffect(() => {
    let active = true;
    refreshAgain.current = false;
    refreshRunning.current = false;
    const sequence = ++requestSequence.current;
    setLoading(true);
    setLoadingMore(false);
    fetch(`/api/notifications?${feedQuery()}`, { cache: "no-store" })
      .then(data<unknown>).then(validateNotificationFeed<Feed>)
      .then((value) => {
        if (active && sequence === requestSequence.current) { setFeed(value); setFeedError(null); refreshFailures.current = 0; }
      })
      .catch((cause: unknown) => {
        if (active && sequence === requestSequence.current) { refreshFailures.current++; setFeedError(requestErrorMessage(cause, "Unable to load notifications.")); }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [category, unreadOnly, archived, query, pagination.cursor, pagination.size]);

  useEffect(() => {
    if (!loadingMore && refreshAgain.current && !refreshRunning.current) {
      refreshAgain.current = false; void loadFeed(true);
    }
  }, [loadingMore]);

  useEffect(() => {
    function handleSync() {
      if (document.visibilityState === "visible") void loadFeed(true);
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    function schedule() {
      timer = setTimeout(async () => {
        if ((!liveNotificationsConnected() || refreshFailures.current > 0) && document.visibilityState === "visible") await loadFeed(true);
        if (!cancelled) schedule();
      }, Math.min(300000, 35000 * 2 ** Math.min(refreshFailures.current, 3)));
    }
    schedule();
    function visible() { if (document.visibilityState === "visible") handleSync(); }
    window.addEventListener("notifications:changed", handleSync);
    document.addEventListener("visibilitychange", visible);
    return () => { cancelled = true; clearTimeout(timer); requestSequence.current++;
      window.removeEventListener("notifications:changed", handleSync);
      document.removeEventListener("visibilitychange", visible); };
  }, [category, unreadOnly, archived, query, pagination.cursor, pagination.size]);

  useEffect(() => {
    let active = true;
    fetch("/api/notifications/preferences", { cache: "no-store" })
      .then(data<unknown>).then(validateNotificationPreferences<readonly Preference[]>)
      .then(value => { if (active) { setPreferences(value); setPreferenceError(null); } })
      .catch((cause: unknown) =>
        { if (active) setPreferenceError(requestErrorMessage(cause, "Unable to load notification preferences.")); }
      );
    return () => { active = false; };
  }, [preferenceRetry]);

  useEffect(() => {
    if (viewMode !== "preferences" || busy) return;
    let active = true;
    const refresh = () => {
      void fetch("/api/notifications/preferences", { cache: "no-store" }).then(data<unknown>).then(validateNotificationPreferences<readonly Preference[]>)
        .then((value) => { if (active) { setPreferences(value); setPreferenceError(null); } }).catch(() => {});
    };
    refresh(); window.addEventListener("notifications:changed", refresh);
    return () => { active = false; window.removeEventListener("notifications:changed", refresh); };
  }, [viewMode, busy]);

  async function mutate(url: string, message: string) {
    setBusy(true);
    setError(null);
    try {
      await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }).then(data<unknown>);
      await refreshAfterSave(() => loadFeed(true));
      toast.success(translateUi(message));
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("notifications:changed"));
      }
    } catch (cause) {
      setError(requestErrorMessage(cause, "Unable to update notification."));
    } finally {
      setBusy(false);
    }
  }

  async function togglePreference(item: Preference) {
    setBusy(true);
    setError(null);
    try {
      const updated = await fetch(`/api/notifications/preferences/${item.category}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled: !item.enabled }),
      }).then(data<unknown>).then(value => validateNotificationPreferences<readonly Preference[]>([value])[0]!);
      setPreferences((current) => current.map((row) => (row.category === updated.category ? updated : row)));
      toast.success(
        translateUi(
          updated.enabled
            ? "Notification channel enabled."
            : "Notification channel muted."
        )
      );
    } catch (cause) {
      setError(requestErrorMessage(cause, "Unable to change preference."));
    } finally {
      setBusy(false);
    }
  }

  const highPriorityCount = feed.highCount ?? feed.rows.filter((item) => item.priority === "HIGH").length;

  const enabledPreferencesCount = useMemo(
    () => preferences.filter((p) => p.enabled).length,
    [preferences]
  );

  const filteredRows = useStableRecords(feed.rows);
  const relativeTimeBucket = Math.floor(Date.now() / 30000);

  const getCategoryMeta = (cat: Category) => {
    return CATEGORIES.find((c) => c.id === cat) ?? {
      id: cat,
      label: cat,
      description: "",
      icon: Bell,
      color: "text-muted-foreground bg-muted border-border",
    };
  };

  const mutateNotification = useCommittedCallback(mutate);
  const renderNotification = useCallback((item: Notification) => {
                const meta = getCategoryMeta(item.category);
                const Icon = meta.icon;
                const isUnread = !item.readAt;
                const isHigh = item.priority === "HIGH";

                return (
                  <div
                    key={item.id}
                    data-notification-id={item.id}
                    className={`group relative rounded-2xl border p-4 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-xs ${
                      isUnread
                        ? "border-[#d4af37]/30 bg-[#d4af37]/[0.06] shadow-2xs hover:border-[#d4af37]/60 dark:bg-[#d4af37]/[0.08]"
                        : "border-border/80 bg-card hover:border-border hover:bg-muted/30"
                    }`}
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="flex items-start gap-3">
                        {/* Category Icon Badge */}
                        <div
                          className={`grid size-9 shrink-0 place-items-center rounded-lg border mt-0.5 ${meta.color}`}
                        >
                          <Icon className="size-4" />
                        </div>

                        {/* Text Content */}
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {resolveNotificationLink(item.deepLink, item.category, item.title, item.body) ? (
                              <Link
                                href={resolveNotificationLink(item.deepLink, item.category, item.title, item.body)!}
                                className={`text-sm tracking-tight transition-colors hover:text-primary hover:underline ${
                                  isUnread ? "font-bold text-foreground" : "font-medium text-foreground/90"
                                }`}
                              >
                                {localizedNotificationTitle(item.title, translateUi)}
                              </Link>
                            ) : (
                              <h4
                                className={`text-sm tracking-tight ${
                                  isUnread ? "font-bold text-foreground" : "font-medium text-foreground/90"
                                }`}
                              >
                                {localizedNotificationTitle(item.title, translateUi)}
                              </h4>
                            )}

                            {isHigh && (
                              <Badge
                                variant="destructive"
                                className="px-1.5 py-0 text-[10px] uppercase font-bold tracking-wider"
                              ><T source={"Important"} /></Badge>
                            )}

                            {isUnread && (
                              <StatusBeacon status="amber" size="sm" ping />
                            )}
                          </div>

                          <p className="text-xs leading-relaxed text-muted-foreground whitespace-pre-wrap">
                            {localizedNotificationBody(item.body, translateUi)}
                          </p>

                          <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] text-muted-foreground">
                            <Badge variant="outline" className="rounded-full border-border/80 px-2 py-0 text-[10px] font-semibold text-muted-foreground">
                              {translateUi(meta.label)}
                            </Badge>
                            <span>·</span>
                            <span className="flex items-center gap-1">
                              <Clock className="size-3" />
                              <span>{relativeUiTime(item.createdAt)}</span>
                            </span>
                            <span className="hidden text-foreground/80 sm:inline">
                              ({uiDateTimeFormat(currentUiLocale(), { year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }).format(new Date(item.createdAt))})
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Action Buttons */}
                      <div className="flex flex-wrap items-center gap-2 shrink-0 self-end sm:self-start">
                        {resolveNotificationLink(item.deepLink, item.category, item.title, item.body) && (
                          <Button asChild size="sm" variant="default" className="h-8 gap-1.5 rounded-full px-3.5 text-xs font-semibold shadow-xs">
                            <Link href={resolveNotificationLink(item.deepLink, item.category, item.title, item.body)!}>
                              <span><T source={"Open Record"} /></span>
                              <ExternalLink className="size-3" />
                            </Link>
                          </Button>
                        )}

                        {!item.readAt && !item.archivedAt && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() =>
                              void mutateNotification(`/api/notifications/${item.id}/read`, "Notification marked as read.")
                            }
                            className="h-8 gap-1 rounded-full px-3 text-xs font-semibold"
                            title={translateUi("Mark as read")}
                          >
                            <Check className="size-3.5" />
                            <span className="hidden sm:inline"><T source={"Mark read"} /></span>
                          </Button>
                        )}

                        {!item.archivedAt && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            onClick={() =>
                              void mutateNotification(`/api/notifications/${item.id}/archive`, "Notification archived.")
                            }
                            className="h-8 rounded-full text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                            title={translateUi("Archive notification")}
                          >
                            <Archive className="size-3.5" />
                            <span className="hidden sm:inline"><T source={"Archive"} /></span>
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              }, [busy, translateUi, relativeTimeBucket, mutateNotification]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={translateUi("Activity Center")}
        title={translateUi("Notifications")}
        description={translateUi("Real-time operational alerts for bookings, dispatches, statement settlements, and exceptions with 1-click navigation to relevant records.")}
        actions={
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant={viewMode === "preferences" ? "secondary" : "outline"}
              size="sm"
              onClick={() => setViewMode((prev) => (prev === "preferences" ? "inbox" : "preferences"))}
              className="h-9 gap-2 px-3.5 rounded-xl border-border/80 text-xs sm:text-sm font-semibold shadow-2xs hover:bg-muted/80 transition-colors"
            >
              <Settings2 className="size-3.5" />
              <span><T source={"Channel Settings"} /></span>
            </Button>
          </div>
        }
      />

      {[{kind:"feed",message:feedError},{kind:"preferences",message:preferenceError},{kind:"action",message:error}].filter(item => item.message).map(item => (
        <div key={item.kind} role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          <div className="flex items-center gap-2">
            <AlertCircle className="size-4 shrink-0" />
            <span>{translateUi(item.message!)}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {item.kind === "feed" && <Button type="button" variant="outline" size="sm" disabled={loading} onClick={() => void loadFeed()}><T source="Retry notifications" /></Button>}
            {item.kind === "preferences" && <Button type="button" variant="outline" size="sm" onClick={() => setPreferenceRetry(value => value + 1)}><T source="Retry preferences" /></Button>}
            <Button type="button" variant="ghost" size="sm" onClick={() => item.kind === "feed" ? setFeedError(null) : item.kind === "preferences" ? setPreferenceError(null) : setError(null)}><T source={"Dismiss"} /></Button>
          </div>
        </div>
      ))}



      {/* KPI Cards Bar */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="relative overflow-hidden border-border/80 shadow-sm transition-all hover:shadow-md">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"><T source={"Unread Alerts"} /></CardTitle>
            <div className="grid size-9 place-items-center rounded-full bg-[#d4af37]/15 text-[#8a6d1f] dark:text-[#d4af37]">
              <Bell className="size-4" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tracking-tight text-foreground">
              <NumberTicker value={feed.unreadCount} />
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {feed.unreadCount === 0 ? <T source={"All caught up"} /> : <T source={"Awaiting your review"} />}
            </p>
          </CardContent>
        </Card>

        <Card className={cn(
          "relative overflow-hidden border-border/80 shadow-sm transition-all hover:shadow-md",
          highPriorityCount > 0 && "border-rose-500/40"
        )}>
          {highPriorityCount > 0 && (
            <BorderBeam size={80} duration={8} colorFrom="#f43f5e" colorTo="#e11d48" />
          )}
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              {highPriorityCount > 0 && <StatusBeacon status="rose" size="sm" ping />}
              <T source={"High Priority"} />
            </CardTitle>
            <div className="grid size-9 place-items-center rounded-full bg-rose-500/15 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300">
              <AlertTriangle className="size-4" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-black tracking-tight text-rose-700 dark:text-rose-300">
              <NumberTicker value={highPriorityCount} />
            </div>
            <p className="mt-1 text-xs text-muted-foreground"><T source={"Urgent operational notices"} /></p>
          </CardContent>
        </Card>

        <Card className="relative overflow-hidden border-border/80 shadow-sm transition-all hover:shadow-md">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"><T source={"Feed Volume"} /></CardTitle>
            <div className="grid size-9 place-items-center rounded-full bg-primary/10 text-primary">
              <Inbox className="size-4" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tracking-tight text-foreground">
              <NumberTicker value={feed.total ?? feed.rows.length} />
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {archived ? <T source={"Archived items"} /> : <T source={"Active inbox notifications"} />}
            </p>
          </CardContent>
        </Card>

        <Card className="relative overflow-hidden border-border/80 shadow-sm transition-all hover:shadow-md">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"><T source={"Subscribed Channels"} /></CardTitle>
            <div className="grid size-9 place-items-center rounded-full bg-primary/10 text-primary">
              <CheckCheck className="size-4" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-black tracking-tight text-emerald-700 dark:text-emerald-300">
              <NumberTicker value={enabledPreferencesCount} /> / <NumberTicker value={preferences.length || CATEGORIES.length} />
            </div>
            <p className="mt-1 text-xs text-muted-foreground"><T source={"Active event categories"} /></p>
          </CardContent>
        </Card>
      </section>

      {/* Preferences Slide-down / Panel */}
      {viewMode === "preferences" && (
        <Card className="border-border/80 bg-card shadow-sm">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <Settings2 className="size-4 text-primary" />
                  <span><T source={"Notification Channel Subscriptions"} /></span>
                </CardTitle>
                <CardDescription className="text-xs mt-1"><T source={"Configure which domain events trigger in-app notifications. Muted categories will not produce new alerts, but past notifications remain visible in your inbox."} /></CardDescription>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setViewMode("inbox")}
                className="text-xs"
              ><T source={"Close Settings"} /></Button>
            </div>
          </CardHeader>
          <CardContent>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {preferences.map((item) => {
                const meta = getCategoryMeta(item.category);
                const Icon = meta.icon;
                return (
                  <div
                    key={item.category}
                    className={`flex items-start justify-between gap-3 rounded-xl border p-3.5 transition-all ${
                      item.enabled
                        ? "border-border bg-card shadow-xs"
                        : "border-dashed border-border/70 bg-card/60 opacity-70"
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <div className={`grid size-8 shrink-0 place-items-center rounded-lg border ${meta.color}`}>
                        <Icon className="size-4" />
                      </div>
                      <div className="space-y-0.5">
                        <p className="text-xs font-semibold text-foreground">{translateUi(meta.label)}</p>
                        <p className="text-[11px] text-muted-foreground line-clamp-2 leading-relaxed">
                          {translateUi(meta.description)}
                        </p>
                      </div>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer shrink-0 mt-0.5">
                      <input
                        type="checkbox"
                        checked={item.enabled}
                        disabled={busy}
                        onChange={() => void togglePreference(item)}
                        className="sr-only peer"
                      />
                      <div className="w-9 h-5 bg-muted peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-primary-foreground after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-card after:border-border after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-primary peer-checked:after:bg-primary-foreground peer-checked:after:border-primary-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-primary/40" />
                    </label>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Main Inbox Card */}
      <Card className="overflow-hidden border-border/80 shadow-sm">
        <CardHeader className="space-y-4 border-b border-border/70 bg-card pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <div className="flex rounded-full border border-border/80 bg-muted/40 p-1 text-xs font-medium">
                <button
                  type="button"
                  onClick={() => setArchived(false)}
                  className={`flex items-center gap-1.5 rounded-full px-4 py-1.5 font-semibold transition-colors ${
                    !archived
                      ? "fp-selected-control shadow-xs font-bold"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Inbox className="size-3.5" />
                  <span><T source={"Active Inbox"} /></span>
                  {feed.unreadCount > 0 && !archived && (
                    <Badge variant="secondary" className="ms-1 bg-[#0b1329]/15 text-[#0b1329] dark:bg-black/20 dark:text-[#0b1329] px-1.5 py-0 text-[10px] font-bold">
                      {feed.unreadCount}
                    </Badge>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setArchived(true)}
                  className={`flex items-center gap-1.5 rounded-full px-4 py-1.5 font-semibold transition-colors ${
                    archived
                      ? "fp-selected-control shadow-xs font-bold"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Archive className="size-3.5" />
                  <span><T source={"Archived"} /></span>
                </button>
              </div>

              {!archived && feed.unreadCount > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void mutate("/api/notifications/read-all", "All notifications marked as read.")}
                  className="h-9 gap-1.5 rounded-full px-4 text-xs font-semibold"
                >
                  <CheckCheck className="size-3.5 text-[#8a6d1f] dark:text-[#d4af37]" />
                  <span><T source={"Mark all as read"} /></span>
                </Button>
              )}
            </div>

            {/* Search Input */}
            <div className="relative w-full sm:w-72">
              <Search className="absolute start-4 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <SearchInput
                type="search"
                placeholder={translateUi("Search alerts by title or content...")}
                value={searchQuery}
                resetKey={searchReset} onValueChange={setSearchQuery}
                className="h-9 ps-9 text-xs"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => resetSearch()}
                  className="absolute end-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Category Filter Pills & Unread Toggle */}
          <div className="grid gap-2 border-t border-border/70 pt-3">
            <div className="grid auto-rows-[minmax(2.75rem,auto)] grid-cols-2 gap-1.5 text-xs sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
              <button
                type="button"
                onClick={() => setCategory("ALL")}
                className={`min-w-0 rounded-xl border px-3 py-1.5 text-start text-xs font-semibold transition-colors ${
                  category === "ALL"
                    ? "fp-selected-control border-[#d4af37]/60 font-bold shadow-2xs"
                    : "border-border/80 bg-card text-foreground hover:border-border hover:bg-muted/40"
                }`}
              ><T source={"All Categories"} /></button>
              {CATEGORIES.map((cat) => {
                const Icon = cat.icon;
                const isSelected = category === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategory(cat.id)}
                    className={`flex min-w-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-start text-xs font-semibold transition-colors ${
                      isSelected
                        ? "fp-selected-control border-[#d4af37]/60 font-bold shadow-2xs"
                        : "border-border/80 bg-card text-foreground hover:border-border hover:bg-muted/40"
                    }`}
                  >
                    <Icon className="size-3 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 break-words">{translateUi(cat.label)}</span>
                  </button>
                );
              })}
            </div>

            <label className="flex cursor-pointer select-none items-center gap-2 justify-self-end text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={unreadOnly}
                onChange={(e) => setUnreadOnly(e.target.checked)}
                className="size-3.5 rounded border-input accent-primary"
              />
              <span><T source={"Unread only"} /></span>
            </label>
          </div>
        </CardHeader>

        <CardContent className="p-4 pt-2">
          {loading && feed.rows.length === 0 ? (
            <div className="min-h-56 space-y-2" role="status" aria-label={translateUi("Loading records…")}>
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex items-start gap-3 rounded-xl border border-border/50 p-3.5">
                  <Skeleton className="size-8 rounded-full shrink-0" />
                  <div className="flex-1 space-y-1.5 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <Skeleton className="h-4 w-36 rounded-md" />
                      <Skeleton className="h-3 w-16 rounded-md" />
                    </div>
                    <Skeleton className="h-3.5 w-full rounded-md" />
                    <Skeleton className="h-3.5 w-3/4 rounded-md" />
                  </div>
                </div>
              ))}
            </div>
          ) : filteredRows.length === 0 ? (
            !feedError && <div className="flex min-h-56 flex-col items-center justify-center rounded-xl border border-dashed border-border px-6 py-8 text-center text-sm text-muted-foreground">
              <Inbox className="size-10 text-muted-foreground/40" />
              <h4 className="mt-3 text-base font-semibold text-foreground">
                {archived ? <T source={"No archived notifications"} /> : <T source={"Inbox is empty"} />}
              </h4>
              <p className="mt-1 text-xs text-muted-foreground max-w-sm">
                {searchQuery || category !== "ALL" || unreadOnly
                  ? <T source={"No notifications match the active filter criteria."} />
                  : archived
                  ? <T source={"Archived notifications will be stored here for future reference."} />
                  : <T source={"You're all caught up! When bookings, dispatches, or statements change state, they will appear here."} />}
              </p>
              {(searchQuery || category !== "ALL" || unreadOnly) && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    resetSearch();
                    setCategory("ALL");
                    setUnreadOnly(false);
                  }}
                  className="mt-3 text-xs"
                ><T source={"Clear active filters"} /></Button>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredRows.map((item) => <MemoizedListItem key={item.id} item={item} render={renderNotification} />)}
              <Pagination navigation={pagination} nextCursor={feed.nextCursor} count={feed.rows.length} total={feed.total} busy={loading || busy} />
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
