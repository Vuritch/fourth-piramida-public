"use client";
import { validateNotificationFeed } from "@/lib/workspace-response";
import { safeApplicationLink } from "@/lib/safe-navigation";
import { liveNotificationsConnected } from "@/components/live-notifications";
import { fetchApiResponse as fetch } from "@/lib/api-fetch";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Building2,
  CalendarCheck,
  Check,
  CheckCheck,
  DollarSign,
  FileSpreadsheet,
  Inbox,
  LoaderCircle,
  MessageSquare,
  ShieldAlert,
  Truck,
  X,
} from "lucide-react";

import { T, useT } from "@/components/localization-provider";
import { localizedNotificationBody, localizedNotificationTitle } from "@/components/localized-notification";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { relativeUiTime } from "@/lib/locale-format";
import { cn } from "@/lib/utils";

export type Category =
  | "BOOKING"
  | "PICKUP"
  | "STATEMENT"
  | "FINANCE"
  | "EXCEPTION"
  | "HOTEL"
  | "MESSAGE"
  | "DISPUTE" | "CHAT";

export type DropdownNotification = Readonly<{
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

type FeedResponse = Readonly<{
  rows: readonly DropdownNotification[];
  unreadCount: number;
}>;

const CATEGORY_MAP: Record<
  Category,
  { label: string; icon: React.ComponentType<{ className?: string }>; color: string }
> = {
  CHAT: { label: "Chat", icon: MessageSquare, color: "text-primary bg-primary/10 border-primary/20" },
  BOOKING: {
    label: "Bookings",
    icon: CalendarCheck,
    color: "text-blue-600 dark:text-blue-400 bg-blue-500/10 border-blue-500/20",
  },
  PICKUP: {
    label: "Booking Pickups",
    icon: Truck,
    color: "text-amber-600 dark:text-amber-400 bg-amber-500/10 border-amber-500/20",
  },
  STATEMENT: {
    label: "Statements",
    icon: FileSpreadsheet,
    color: "text-purple-600 dark:text-purple-400 bg-purple-500/10 border-purple-500/20",
  },
  FINANCE: {
    label: "Finance & Ledger",
    icon: DollarSign,
    color: "text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/20",
  },
  EXCEPTION: {
    label: "Exceptions",
    icon: AlertTriangle,
    color: "text-rose-600 dark:text-rose-400 bg-rose-500/10 border-rose-500/20",
  },
  HOTEL: {
    label: "Accommodations",
    icon: Building2,
    color: "text-cyan-600 dark:text-cyan-400 bg-cyan-500/10 border-cyan-500/20",
  },
  MESSAGE: {
    label: "Messages",
    icon: MessageSquare,
    color: "text-indigo-600 dark:text-indigo-400 bg-indigo-500/10 border-indigo-500/20",
  },
  DISPUTE: {
    label: "Disputes",
    icon: ShieldAlert,
    color: "text-orange-600 dark:text-orange-400 bg-orange-500/10 border-orange-500/20",
  },
};

function NotificationSkeleton() {
  return (
    <div role="status" className="divide-y divide-border/50 animate-in fade-in-0 duration-200">
      <span className="sr-only"><T source="Loading notifications…" /></span>
      {[1, 2, 3, 4].map((i) => (
        <div
          key={i}
          className="w-full px-4 py-3 flex items-start gap-3 animate-pulse"
        >
          {/* Skeleton Category Icon */}
          <div className="size-8 shrink-0 rounded-xl bg-muted/70 mt-0.5" />

          {/* Skeleton Content */}
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-center gap-2">
              <div
                className="h-3.5 rounded-md bg-muted/80"
                style={{ width: i === 1 ? "45%" : i === 2 ? "60%" : i === 3 ? "35%" : "50%" }}
              />
              {i % 2 === 1 && (
                <div className="h-3.5 w-12 rounded-full bg-muted/50" />
              )}
            </div>

            <div className="space-y-1.5">
              <div
                className="h-3 rounded-md bg-muted/60"
                style={{ width: i % 2 === 0 ? "90%" : "75%" }}
              />
              <div
                className="h-2.5 rounded-md bg-muted/40"
                style={{ width: i % 2 === 0 ? "55%" : "40%" }}
              />
            </div>

            <div className="flex items-center gap-2 pt-0.5">
              <div className="h-3 w-14 rounded-md bg-muted/50" />
              <div className="size-1 rounded-full bg-muted/30" />
              <div className="h-2.5 w-16 rounded-md bg-muted/40" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function NotificationDropdown({
  fullPageHref, summaryCount,
}: Readonly<{
  fullPageHref: string;
  summaryCount: number;
}>) {
  const translateUi = useT();
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [items, setItems] = useState<readonly DropdownNotification[]>([]);
  const [panelUnreadCount, setUnreadCount] = useState<number | null>(null);
  const unreadCount = isOpen ? panelUnreadCount ?? summaryCount : summaryCount;
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [feedLoaded, setFeedLoaded] = useState(false);
  const [feedFailed, setFeedFailed] = useState(false);
  const [isFetching, setIsFetching] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const mobilePanelRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  const inFlight = useRef(false);
  const refreshQueued = useRef(false);
  const failures = useRef(0);
  const lastFetch = useRef(0);

  useEffect(() => {
    setMounted(true);
  }, []);

  const fetchNotifications = useCallback(async (showLoading = false, force = false): Promise<void> => {
    if (inFlight.current) { if (force) refreshQueued.current = true; return; }
    if (document.visibilityState !== "visible" && !showLoading ||
      !force && Date.now() - lastFetch.current < 5000) return;
    inFlight.current = true;
    lastFetch.current = Date.now();
    setIsFetching(true);
    try {
      const response = await fetch("/api/notifications?unreadOnly=false&archived=false&limit=8", { cache: "no-store" });
      if (!response.ok) throw new Error();
      const payload = await response.json() as { data?: FeedResponse } | FeedResponse;
      const feed = validateNotificationFeed<FeedResponse>("data" in payload && payload.data ? payload.data : payload);
      if (!feed) throw new Error();
      failures.current = 0;
      setFeedLoaded(true);
      setFeedFailed(false);
      setItems(feed.rows.filter(row => row.category !== "CHAT").slice(0, 8));
      setUnreadCount(feed.unreadCount);
    } catch {
      failures.current++;
      setFeedFailed(true);
    } finally {
      inFlight.current = false;
      setIsFetching(false);
      if (refreshQueued.current) { refreshQueued.current = false; void fetchNotifications(false, true); }
    }
  }, []);

  // The shared summary owns the closed badge. Read notification details only while open.
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    function schedule() {
      const delay = Math.min(300000, 30000 * 2 ** Math.min(failures.current, 4)) + Math.random() * 10000;
      timer = setTimeout(async () => {
        if (document.visibilityState === "visible" && (!liveNotificationsConnected() || failures.current > 0)) await fetchNotifications(false);
        if (!cancelled) schedule();
      }, delay);
    }
    schedule();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [fetchNotifications, isOpen]);

  // Synchronize when window gains focus or visibility returns
  useEffect(() => {
    if (!isOpen) return;
    function handleSync() {
      void fetchNotifications(false);
    }
    function handleChanged() { void fetchNotifications(false, true); }
    function handleVisibility() {
      if (document.visibilityState === "visible") {
        void fetchNotifications(false);
      }
    }
    window.addEventListener("notifications:changed", handleChanged);
    window.addEventListener("focus", handleSync);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("notifications:changed", handleChanged);
      window.removeEventListener("focus", handleSync);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [fetchNotifications, isOpen]);

  // When dropdown opens, fetch latest items smoothly
  useEffect(() => {
    if (isOpen) {
      void fetchNotifications(lastFetch.current === 0, true);
    }
  }, [isOpen, fetchNotifications]);

  // Click outside and escape key listeners
  useEffect(() => {
    if (!isOpen) return;

    function handlePointerDown(e: MouseEvent | TouchEvent) {
      const target = e.target as Node;
      const inTrigger = containerRef.current?.contains(target);
      const inMobilePanel = mobilePanelRef.current?.contains(target);
      if (!inTrigger && !inMobilePanel) {
        setIsOpen(false);
      }
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setIsOpen(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  async function handleMarkAllRead() {
    try {
      await fetch("/api/notifications/read-all", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      setUnreadCount(0);
      setItems((prev) =>
        prev.map((item) => ({ ...item, readAt: item.readAt ?? new Date().toISOString() }))
      );
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("notifications:changed"));
      }
    } catch {
      // Ignore
    }
  }

  async function handleMarkSingleRead(
    event: React.MouseEvent,
    notificationId: string
  ) {
    event.stopPropagation();
    try {
      await fetch(`/api/notifications/${notificationId}/read`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      setUnreadCount((c) => Math.max(0, (c ?? summaryCount) - 1));
      setItems((prev) =>
        prev.map((i) =>
          i.id === notificationId ? { ...i, readAt: new Date().toISOString() } : i
        )
      );
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("notifications:changed"));
      }
    } catch {
      // Ignore
    }
  }

  async function handleItemClick(item: DropdownNotification) {
    if (!item.readAt) {
      try {
        await fetch(`/api/notifications/${item.id}/read`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{}",
        });
        setUnreadCount((c) => Math.max(0, (c ?? summaryCount) - 1));
        setItems((prev) =>
          prev.map((i) =>
            i.id === item.id ? { ...i, readAt: new Date().toISOString() } : i
          )
        );
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("notifications:changed"));
        }
      } catch {
        // Ignore
      }
    }

    setIsOpen(false);

    const rawLink = safeApplicationLink(item.deepLink) ?? fullPageHref;
    let dest = item.category === "MESSAGE"
      ? rawLink.replace(/([?&])bookingId=([^&#]+)/, "$1messageBookingId=$2")
      : rawLink;
    if (dest.includes("action=cancellation") && dest.startsWith("/bookings") && item.title.toLowerCase().includes("cancellation request")) {
      dest = dest.replace("/bookings", "/approvals").replace("action=cancellation", "tab=CANCELLATIONS");
    }
    const isRestoration =
      dest.includes("restorationRequestId=") ||
      dest.includes("restorationBookingId=") ||
      item.title.toLowerCase().includes("restoration");
    if (isRestoration && !dest.startsWith("/partner")) {
      try {
        const dummyBase = "http://localhost";
        const url = new URL(dest, dummyBase);
        const bookingId = url.searchParams.get("bookingId") ?? url.searchParams.get("restorationBookingId") ?? "";
        const requestId = url.searchParams.get("restorationRequestId");
        const query = new URLSearchParams();
        query.set("tab", "RESTORATIONS");
        if (bookingId) query.set("bookingId", bookingId);
        if (requestId) query.set("restorationRequestId", requestId);
        dest = `/approvals?${query.toString()}`;
      } catch {
        dest = "/approvals?tab=RESTORATIONS";
      }
    }

    const isDocument =
      dest.includes("section=documents") ||
      item.title.toLowerCase().includes("document") ||
      item.body.toLowerCase().includes("document");
    if (isDocument && (dest.startsWith("/bookings") || dest.startsWith("/partner/bookings"))) {
      try {
        const dummyBase = "http://localhost";
        const url = new URL(dest, dummyBase);
        if (!url.searchParams.has("section")) {
          url.searchParams.set("section", "documents");
        }
        dest = `${url.pathname}?${url.searchParams.toString()}`;
      } catch {
        dest = dest.includes("?") ? `${dest}&section=documents` : `${dest}?section=documents`;
      }
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("booking:scroll-section", { detail: { section: "documents" } }));
      }
    }

    const targetBookingId = (() => {
      try {
        const u = new URL(dest, "http://localhost");
        return u.searchParams.get("bookingId");
      } catch {
        return null;
      }
    })();
    if (typeof window !== "undefined" && targetBookingId && (dest.startsWith("/bookings") || dest.startsWith("/partner/bookings"))) {
      window.dispatchEvent(
        new CustomEvent("booking:open-manifest", {
          detail: { bookingId: targetBookingId, section: isDocument ? "documents" : undefined },
        })
      );
    }
    router.push(dest);
  }

  function renderCardContent(isMobile: boolean) {
    const displayedItems = filter === "unread" ? items.filter((item) => !item.readAt) : items;

    return (
      <>
        {/* Header */}
        <div className="flex flex-col gap-2.5 border-b border-border/80 bg-card px-4 py-3 shrink-0">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="size-7 rounded-lg bg-[#d4af37]/15 text-[#8a6d1f] dark:text-[#d4af37] ring-1 ring-[#d4af37]/25 grid place-items-center">
                <Bell className="size-3.5" />
              </div>
              <h2 className="text-sm font-bold tracking-tight text-foreground flex items-center gap-1.5">
                <span><T source="Notifications" /></span>
                {isFetching && (
                  <LoaderCircle className="size-3 animate-spin text-[#8a6d1f] dark:text-[#d4af37] shrink-0" aria-hidden="true" />
                )}
              </h2>
              {unreadCount > 0 ? (
                <Badge
                  variant="outline"
                  className="h-5 rounded-full px-2 text-[10px] font-bold border-[#d4af37]/40 bg-[#d4af37]/15 text-[#8a6d1f] dark:text-[#e6c55a]"
                >
                  {unreadCount} <T source="new" />
                </Badge>
              ) : (
                <span className="text-[11px] text-muted-foreground font-medium">
                  <T source="All caught up" />
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {unreadCount > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleMarkAllRead}
                  className="h-7 rounded-lg px-2 text-[11px] font-semibold text-muted-foreground hover:text-foreground hover:bg-muted gap-1"
                  title={translateUi("Mark all notifications as read")}
                >
                  <CheckCheck className="size-3.5 text-[#8a6d1f] dark:text-[#d4af37]" />
                  <span className="hidden xs:inline"><T source="Mark all read" /></span>
                </Button>
              )}

              {/* Close button */}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="size-7 grid place-items-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
                aria-label={translateUi("Close notifications")}
                title={translateUi("Close")}
              >
                <X className="size-4" />
              </button>
            </div>
          </div>

          {/* Quick Filter Segmented Pills */}
          <div className="flex items-center gap-1 bg-muted/60 p-0.5 rounded-lg text-xs">
            <button
              type="button"
              onClick={() => setFilter("all")}
              className={cn(
                "flex-1 py-1 px-2.5 rounded-md font-semibold text-[11px] transition-all cursor-pointer text-center",
                filter === "all"
                  ? "bg-card text-foreground shadow-2xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <T source="All" />
            </button>
            <button
              type="button"
              onClick={() => setFilter("unread")}
              className={cn(
                "flex-1 py-1 px-2.5 rounded-md font-semibold text-[11px] transition-all cursor-pointer text-center flex items-center justify-center gap-1.5",
                filter === "unread"
                  ? "bg-card text-foreground shadow-2xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <T source="Unread" />
              {unreadCount > 0 && (
                <>
                  <span className="size-1.5 rounded-full bg-[#8a6d1f] dark:bg-[#d4af37]" />
                  <span>({unreadCount})</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Indeterminate Gold Live Refresh Bar */}
        {isFetching && (
          <div className="relative h-0.5 w-full overflow-hidden bg-muted/40 shrink-0">
            <div className="h-full w-2/5 bg-gradient-to-r from-transparent via-[#d4af37] to-transparent animate-indeterminate-bar" />
          </div>
        )}

        {/* Body: Notifications List */}
        <div className="max-h-[62vh] sm:max-h-[27rem] overflow-y-auto divide-y divide-border/60 [scrollbar-width:thin] [scrollbar-color:theme(colors.muted.foreground/25)_transparent] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-border hover:[&::-webkit-scrollbar-thumb]:bg-muted-foreground/30 [&::-webkit-scrollbar-track]:bg-transparent">
          {feedFailed && (
            <div role="alert" className="space-y-2 p-3 text-xs text-destructive">
              <p><T source="Unable to load notifications." /></p>
              {displayedItems.length > 0 && <p><T source="Showing the last loaded results." /></p>}
              <Button type="button" variant="outline" size="sm" disabled={isFetching} onClick={() => void fetchNotifications(true, true)}>
                <T source="Retry" />
              </Button>
            </div>
          )}
          {!feedLoaded && !feedFailed ? (
            <NotificationSkeleton />
          ) : displayedItems.length === 0 ? (
            !feedFailed && <div className="flex flex-col items-center justify-center p-8 text-center animate-in fade-in-50 duration-200">
              <div className="grid size-12 place-items-center rounded-2xl bg-muted/60 text-muted-foreground mb-2">
                <Inbox className="size-6" />
              </div>
              <p className="text-xs font-semibold text-foreground">
                {filter === "unread" ? <T source="No unread notifications" /> : <T source="No Notifications" />}
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5 max-w-[15rem]">
                {filter === "unread"
                  ? <T source="You're all caught up on your operational alerts." />
                  : <T source="Operational events, approvals, and dispatch alerts will appear here." />}
              </p>
            </div>
          ) : (
            displayedItems.map((item) => {
              const isUnread = !item.readAt;
              const isHigh = item.priority === "HIGH";
              const categoryConfig = CATEGORY_MAP[item.category] ?? {
                label: item.category,
                icon: Bell,
                color: "text-muted-foreground bg-muted border-border",
              };
              const Icon = categoryConfig.icon;
              const rawBody = localizedNotificationBody(item.body, translateUi);
              const cleanBody = rawBody.replace(/:\s*$/, "").trim();

              return (
                <div
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => void handleItemClick(item)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      void handleItemClick(item);
                    }
                  }}
                  className={cn(
                    "group relative w-full text-start px-4 py-3.5 sm:px-4.5 sm:py-3.5 transition-colors duration-150 flex items-start gap-3.5 cursor-pointer",
                    isUnread
                      ? "bg-[#d4af37]/[0.06] hover:bg-[#d4af37]/[0.12] dark:bg-[#d4af37]/[0.08] dark:hover:bg-[#d4af37]/[0.14]"
                      : "bg-transparent hover:bg-muted/50 dark:hover:bg-white/5"
                  )}
                >
                  {/* Category Icon */}
                  <div
                    className={cn(
                      "grid size-8 shrink-0 place-items-center rounded-xl border mt-0.5 transition-transform duration-200 group-hover:scale-105",
                      categoryConfig.color
                    )}
                  >
                    <Icon className="size-4" />
                  </div>

                  {/* Content */}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p
                        className={cn(
                          "text-xs tracking-tight line-clamp-1",
                          isUnread
                            ? "font-bold text-foreground"
                            : "font-medium text-foreground/85"
                        )}
                      >
                        {localizedNotificationTitle(item.title, translateUi)}
                      </p>

                      {isHigh && (
                        <span
                          className="h-4 px-1.5 py-0 text-[9px] uppercase font-bold tracking-wider rounded-md bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30 flex items-center"
                        >
                          <T source="Action required" />
                        </span>
                      )}

                      {isUnread && (
                        <span
                          className="size-2 rounded-full bg-[#d4af37] ring-2 ring-background shrink-0 animate-pulse ml-auto"
                          title={translateUi("Unread")}
                        />
                      )}
                    </div>

                    {cleanBody ? (
                      <p className="text-[11px] text-muted-foreground/90 whitespace-pre-line line-clamp-2 leading-relaxed">
                        {cleanBody}
                      </p>
                    ) : null}

                    <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground pt-0.5">
                      <span className="font-semibold text-foreground/70">
                        {translateUi(categoryConfig.label)}
                      </span>
                      <span className="text-muted-foreground/40">·</span>
                      <span>{relativeUiTime(item.createdAt)}</span>
                    </div>
                  </div>

                  {/* Mark as read quick button */}
                  {isUnread && (
                    <button
                      type="button"
                      onClick={(e) => void handleMarkSingleRead(e, item.id)}
                      className="size-6 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-all shrink-0 rounded-lg bg-card/90 hover:bg-card border border-border/70 text-muted-foreground hover:text-foreground grid place-items-center shadow-2xs hover:scale-110 cursor-pointer ml-0.5"
                      title={translateUi("Mark as read")}
                    >
                      <Check className="size-3 text-[#8a6d1f] dark:text-[#d4af37]" />
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer: See All Notifications Button */}
        <div className="border-t border-border/80 p-2.5 bg-muted/20 shrink-0">
          <Button
            asChild
            variant="outline"
            size="sm"
            onClick={() => setIsOpen(false)}
            className="group w-full h-8.5 rounded-xl font-bold text-xs gap-1.5 justify-center shadow-2xs cursor-pointer border-[#d4af37]/35 bg-card hover:bg-[#d4af37]/10 hover:border-[#d4af37]/60 text-foreground transition-all duration-200"
          >
            <Link href={fullPageHref}>
              <span><T source="See all notifications" /></span>
              <ArrowRight className="size-3.5 text-[#8a6d1f] dark:text-[#d4af37] transition-transform group-hover:translate-x-1 rtl:rotate-180 rtl:group-hover:-translate-x-1" />
            </Link>
          </Button>
        </div>
      </>
    );
  }

  return (
    <div className="relative" ref={containerRef}>
      {/* Bell Navbar Trigger Button */}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-label={translateUi("Toggle notifications menu")}
        aria-expanded={isOpen}
        className={cn(
          "relative size-9 shrink-0 rounded-xl border border-border/70 bg-card/60 text-muted-foreground shadow-none transition-all hover:bg-muted hover:text-foreground hover:border-border active:scale-95 focus-visible:ring-2 focus-visible:ring-[#d4af37]/40 cursor-pointer select-none",
          isOpen && "border-[#d4af37]/60 bg-[#d4af37]/10 ring-2 ring-[#d4af37]/20 text-foreground"
        )}
      >
        <Bell className="size-4" aria-hidden="true" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -end-1 flex min-w-4 h-4 px-1 items-center justify-center rounded-full bg-[#d4af37] text-[#0b1329] dark:bg-[#d4af37] dark:text-[#0b1329] text-[10px] font-bold ring-2 ring-card shadow-xs animate-in zoom-in-50">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </Button>

      {/* Desktop Dropdown Popover (Inline relative to bell button) */}
      {isOpen && (
        <div
          role="dialog"
          aria-label={translateUi("Notifications panel")}
          className="fp-themed-popover hidden sm:flex absolute end-0 top-full mt-2 w-[410px] max-h-[34rem] flex-col rounded-2xl bg-card border border-border shadow-2xl ring-1 ring-black/5 dark:ring-white/10 overflow-hidden animate-in fade-in-0 zoom-in-95 slide-in-from-top-1 duration-150 z-50"
        >
          {renderCardContent(false)}
        </div>
      )}

      {/* Mobile Popover via Portal: with backdrop overlay */}
      {mounted && typeof document !== "undefined" && isOpen && createPortal(
        <>
          <div
            className="sm:hidden fixed inset-0 bg-black/40 backdrop-blur-2xs z-50 animate-in fade-in-0 duration-150"
            onClick={() => setIsOpen(false)}
            aria-hidden="true"
          />
          <div
            ref={mobilePanelRef}
            role="dialog"
            aria-label={translateUi("Notifications panel")}
            className="fp-themed-popover sm:hidden fixed top-[4.25rem] inset-x-3 z-50 max-h-[calc(100dvh-5.5rem)] flex flex-col rounded-2xl bg-card border border-border shadow-2xl overflow-hidden animate-in fade-in-0 zoom-in-95 slide-in-from-top-2 duration-150"
          >
            {renderCardContent(true)}
          </div>
        </>,
        document.body
      )}
    </div>
  );
}
