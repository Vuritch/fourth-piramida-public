"use client";
import { pagePermission, hasPermission, isPartner } from "@fourth-piramida/access";
import { useAccess, WorkspaceAccessBoundary } from "@/components/access-provider";
import { T, useT, LanguageSwitcher } from "@/components/localization-provider";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ChevronDown, ChevronRight, LoaderCircle, LogOut, Menu, PanelLeftClose, PanelLeftOpen, type LucideIcon } from "lucide-react";

import { BrandLogo } from "@/components/brand-logo";
import { AuthLoadingOverlay } from "@/components/auth-loading-overlay";
import { NotificationDropdown } from "@/components/notification-dropdown";
import { LiveNotifications } from "@/components/live-notifications";
import { ChatProvider, useChat } from "@/components/chat-provider";
import {
  DesktopNavbarSearchBar, MobileNavbarSearchButton,
  QuickSearchDialog,
} from "@/components/quick-search-dialog";
import { ThemeToggle } from "@/components/theme-toggle";
import { ProfileDialog } from "@/components/profile-dialog";
import { NavbarWalletButton } from "@/components/navbar-wallet-button";
import { Button } from "@/components/ui/button";
import {
  TooltipContent,
  TooltipProvider,
  TooltipRoot,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/utils";
type NavigationSections = readonly {
  title: string;
  items: readonly {
    href: string;
    label: string;
    icon: LucideIcon;
    badge?: string;
    badgeTone?: BadgeTone;
  }[];
}[];

export type BadgeTone = "warning" | "danger" | "info" | "default";

const toneClasses: Record<BadgeTone, { badgeCls: string; dotCls: string; tooltipCls: string }> = {
  warning: {
    badgeCls: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30",
    dotCls: "bg-amber-500",
    tooltipCls: "bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30",
  },
  danger: {
    badgeCls: "bg-rose-500/15 text-rose-700 dark:text-rose-400 border border-rose-500/30",
    dotCls: "bg-rose-500",
    tooltipCls: "bg-rose-500/20 text-rose-700 dark:text-rose-400 border border-rose-500/30",
  },
  info: {
    badgeCls: "bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/30",
    dotCls: "bg-blue-500",
    tooltipCls: "bg-blue-500/20 text-blue-700 dark:text-blue-300 border border-blue-500/30",
  },
  default: {
    badgeCls: "bg-slate-500/15 text-slate-700 dark:text-slate-300 border border-slate-500/30",
    dotCls: "bg-slate-400 dark:bg-slate-300",
    tooltipCls: "bg-slate-500/20 text-slate-700 dark:text-slate-300 border border-slate-500/30",
  },
};

type NavigationSummary = { notifications: number; approvals: number; disputes: number; topUps: number; payouts: number };
const emptySummary: NavigationSummary = { notifications: 0, approvals: 0, disputes: 0, topUps: 0, payouts: 0 };

function useNavigationSummary(mode: "platform" | "partner", userId: string, access: ReturnType<typeof useAccess>) {
  const authority = JSON.stringify([userId, access?.permissions, access?.owner, access?.bookingScope, access?.partnerCompanyId]);
  const [result, setResult] = useState<{ authority: string; data: NavigationSummary }>();

  useEffect(() => {
    const controller = new AbortController();
    let pending: ReturnType<typeof setTimeout>;
    let inFlight = false;
    let queued = false;
    async function load() {
      if (controller.signal.aborted || document.visibilityState !== "visible") return;
      if (inFlight) { queued = true; return; }
      inFlight = true;
      try {
        const response = await fetch(`/api/${mode}/navigation-summary`, { cache: "no-store", signal: controller.signal });
        if (!response.ok) return;
        const { data } = await response.json() as { data?: NavigationSummary };
        if (!controller.signal.aborted && data && Object.keys(emptySummary).every(key => {
          const count = data[key as keyof NavigationSummary];
          return Number.isSafeInteger(count) && count >= 0;
        })) setResult({ authority, data });
      } catch {
        // Badges are advisory. Preserve the last successful values for this access context.
      } finally {
        inFlight = false;
        if (queued) { queued = false; schedule(); }
      }
    }
    function schedule() {
      if (controller.signal.aborted) return;
      clearTimeout(pending);
      pending = setTimeout(() => void load(), 150);
    }

    void load();
    const events = ["focus", "online", "notifications:changed", "bookings:refresh", "finance:updated", "wallet:updated"];
    for (const event of events) window.addEventListener(event, schedule);
    document.addEventListener("visibilitychange", schedule);
    let walletChannel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      try { walletChannel = new BroadcastChannel("wallet-channel"); } catch { /* Window events still refresh the summary. */ }
    }
    walletChannel?.addEventListener("message", schedule);
    const timer = setInterval(schedule, 60000);
    return () => {
      controller.abort();
      clearTimeout(pending);
      clearInterval(timer);
      walletChannel?.close();
      for (const event of events) window.removeEventListener(event, schedule);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [authority, mode]);

  return result?.authority === authority ? result.data : emptySummary;
}

type WorkspaceUser = Readonly<{
  id: string;
  name: string;
  email: string;
  role: "PLATFORM_ADMIN" | "PARTNER_ADMIN" | "PLATFORM_STAFF" | "PARTNER_STAFF";
}>;

function getInitials(name: string): string {
  const initials = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");

  return initials || "PA";
}

function NavigationLinks({
  onNavigate,
  isCollapsed = false,
  sections, homeHref, partnerMode, summary,
}: {
  sections: NavigationSections; homeHref: string; partnerMode: boolean;
  summary: NavigationSummary;
  onNavigate?: (() => void) | undefined;
  isCollapsed?: boolean;
}) {
  const translateUi = useT();
  const access = useAccess();
  const chat = useChat();
  const counters = { ...summary, chat: chat?.inbox?.totalUnread ?? 0 };
  sections = sections.map(section => ({ ...section, items: section.items.filter(item => {
    const permission = pagePermission(item.href);
    return !access || access.owner || permission !== "OWNER" && (!permission || hasPermission(access, permission));
  }) })).filter(section => section.items.length);
  const pathname = usePathname();
  const router = useRouter();
  const prefetchedRoutes = useRef(new Set<string>());
  function prefetchRoute(href: string) {
    if (prefetchedRoutes.current.has(href)) return;
    prefetchedRoutes.current.add(href);
    router.prefetch(href);
  }

  return (
    <TooltipProvider delayDuration={50}>
      <nav className="space-y-3.5" aria-label={partnerMode ? translateUi("Partner workspace navigation") : translateUi("Primary platform navigation")}>
        {sections.map((section, secIdx) => (
          <div key={section.title} className={cn("space-y-1", secIdx > 0 && "pt-2")}>
            {!isCollapsed ? (
              <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-[#596274] dark:text-[#b5bdca]">
                {translateUi(section.title)}
              </p>
            ) : (
              secIdx > 0 && <div className="h-px bg-border/40 my-2 mx-2" />
            )}

            <div className="space-y-0.5">
              {section.items.map((item) => {
                const Icon = item.icon;
                const active =
                  item.href === homeHref
                    ? pathname === homeHref
                    : pathname === item.href || pathname.startsWith(`${item.href}/`);

                let badge: string | undefined = "badge" in item ? item.badge : undefined;
                let effectiveTone: BadgeTone | undefined = "badgeTone" in item ? item.badgeTone : undefined;

                if (item.href === "/approvals") {
                  if (counters.approvals > 0) {
                    badge = counters.approvals > 99 ? "99+" : String(counters.approvals);
                    effectiveTone = "warning";
                  } else {
                    badge = undefined;
                  }
                } else if (item.href === "/disputes" || item.href === "/partner/disputes") {
                  if (counters.disputes > 0) {
                    badge = counters.disputes > 99 ? "99+" : String(counters.disputes);
                    effectiveTone = "danger";
                  } else {
                    badge = undefined;
                  }
                } else if (item.href === "/chat" || item.href === "/partner/chat") {
                  if (counters.chat > 0) {
                    badge = counters.chat > 99 ? "99+" : String(counters.chat);
                    effectiveTone = "info";
                  } else {
                    badge = undefined;
                  }
                } else if (item.href === "/notifications" || item.href === "/partner/notifications") {
                  if (counters.notifications > 0) {
                    badge = counters.notifications > 99 ? "99+" : String(counters.notifications);
                    effectiveTone = "default";
                  } else {
                    badge = undefined;
                  }
                }

                const navLink = (
                  <Link
                    key={item.href}
                    href={item.href}
                    data-nav-link=""
                    prefetch={false}
                    onMouseEnter={() => prefetchRoute(item.href)}
                    onFocus={() => prefetchRoute(item.href)}
                    {...(onNavigate ? { onClick: onNavigate } : {})}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "group relative flex min-h-10 items-center rounded-xl transition-all duration-150",
                      isCollapsed
                        ? "justify-center p-2.5"
                        : "justify-between px-3 py-2 text-xs",
                      active
                        ? isCollapsed
                          ? "bg-[#0b1329]/10 text-[#0b1329] ring-1 ring-[#0b1329]/20 shadow-[inset_0_1px_0_rgb(255_255_255/0.6),0_4px_12px_-4px_rgb(11_19_41/0.25)] backdrop-blur-md dark:bg-primary/20 dark:text-[#f3d982] dark:ring-primary/40 dark:shadow-xs"
                          : "bg-[#0b1329]/10 text-[#0b1329] font-semibold ring-1 ring-[#0b1329]/20 shadow-[inset_0_1px_0_rgb(255_255_255/0.6),0_4px_12px_-4px_rgb(11_19_41/0.25)] backdrop-blur-md dark:bg-primary/20 dark:text-[#f3d982] dark:ring-primary/30 dark:shadow-2xs"
                        : "text-muted-foreground hover:bg-muted/60 hover:text-foreground font-medium"
                    )}
                  >
                    <div className={cn("flex items-center gap-2.5 min-w-0", isCollapsed && "justify-center")}>
                      <Icon
                        className={cn(
                          "size-4 shrink-0 transition-transform duration-150 group-hover:scale-110",
                          active
                            ? "text-[#0b1329] dark:text-[#f3d982]"
                            : "text-muted-foreground group-hover:text-foreground"
                        )}
                        aria-hidden="true"
                      />
                      {!isCollapsed && <span className="truncate">{translateUi(item.label)}</span>}
                    </div>

                    {!isCollapsed && (
                      <div className="flex items-center gap-1.5 shrink-0 ms-2">
                        {badge && (
                          <span
                            className={cn(
                              "rounded-full px-2 py-0.5 text-[10px] font-bold tracking-tight transition-colors",
                              effectiveTone
                                ? toneClasses[effectiveTone].badgeCls
                                : active
                                ? "bg-amber-500/20 text-[#8a6d1f] dark:text-[#f3d982]"
                                : "bg-muted text-muted-foreground"
                            )}
                          >
                            {badge}
                          </span>
                        )}
                      </div>
                    )}

                    {isCollapsed && badge && (
                      <span
                        className={cn(
                          "absolute top-1.5 end-1.5 size-2 rounded-full ring-2 ring-card",
                          effectiveTone ? toneClasses[effectiveTone].dotCls : "bg-primary"
                        )}
                      />
                    )}
                  </Link>
                );

                if (isCollapsed) {
                  return (
                    <TooltipRoot key={item.href} delayDuration={50}>
                      <TooltipTrigger asChild>{navLink}</TooltipTrigger>
                      <TooltipContent side="right" sideOffset={14}>
                        <div className="flex items-center gap-2">
                          <span>{translateUi(item.label)}</span>
                          {badge && (
                            <span
                              className={cn(
                                "rounded px-1.5 py-0.5 text-[10px] font-bold",
                                effectiveTone
                                  ? toneClasses[effectiveTone].tooltipCls
                                  : "bg-primary/15 text-primary"
                              )}
                            >
                              {badge}
                            </span>
                          )}
                        </div>
                      </TooltipContent>
                    </TooltipRoot>
                  );
                }

                return navLink;
              })}
            </div>
          </div>
        ))}
      </nav>
    </TooltipProvider>
  );
}

function SidebarContent({
  user,
  onNavigate,
  isCollapsed = false,
  sections, summary,
  isSigningOut = false,
  onSignOut,
}: {
  user: WorkspaceUser;
  onNavigate?: (() => void) | undefined;
  isCollapsed?: boolean;
  sections: NavigationSections;
  summary: NavigationSummary;
  isSigningOut?: boolean;
  onSignOut?: () => void;
}) {
  const translateUi = useT();
  const access = useAccess();
  const router = useRouter();

  const partnerMode = isPartner(user.role);
  const homeHref = partnerMode ? "/partner" : "/";

  async function handleSignOut() {
    if (onSignOut) {
      onSignOut();
      return;
    }
    await authClient.signOut();
    router.replace("/login");
    router.refresh();
  }

  return (
    <TooltipProvider delayDuration={50}>
      <div className="flex h-full flex-col bg-card">
      {/* Brand Header */}
      <div
        className={cn(
          "border-b border-border/70 py-4 transition-all duration-200",
          isCollapsed ? "px-2 flex items-center justify-center" : "px-4 sm:px-5 pe-14 flex items-center justify-between"
        )}
      >
        <BrandLogo href={homeHref} portalName={partnerMode ? translateUi("Partner Agency Portal") : translateUi("Platform Admin")} size="md" compact={isCollapsed} />
      </div>

      {/* Navigation Scroll Area */}
      <div
        className={cn(
          "flex-1 overflow-y-auto py-3 space-y-3.5 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden",
          isCollapsed ? "px-2" : "px-3"
        )}
      >
        <NavigationLinks sections={sections} homeHref={homeHref} partnerMode={partnerMode} summary={summary} onNavigate={onNavigate} isCollapsed={isCollapsed} />
      </div>

      {/* Footer: User Identity & Sign Out */}
      <div className={cn("border-t border-border/70 bg-muted/15 dark:bg-black/20 shrink-0", isCollapsed ? "p-2" : "p-3")}>
        {!isCollapsed ? (
          <div className="flex items-center justify-between gap-2.5 rounded-2xl bg-card/90 border border-border/70 p-2.5 shadow-2xs dark:border-white/10 dark:bg-white/[0.04]">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-[#d4af37]/15 font-bold text-xs text-[#755b17] dark:text-[#f3d982] border border-[#d4af37]/30 shadow-2xs">
                {getInitials(user.name)}
              </span>
              <div className="min-w-0">
                <p className="truncate text-xs font-bold text-foreground leading-tight" title={user.name}>
                  {user.name}
                </p>
                <p className="truncate text-[10px] text-muted-foreground font-medium">
                  {access?.role?.name ?? (access && !access.owner ? translateUi(partnerMode ? "Partner staff" : "Platform staff") : partnerMode ? translateUi("Partner Admin") : translateUi("Platform Admin"))}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              disabled={isSigningOut}
              className="grid size-8 shrink-0 place-items-center rounded-xl text-muted-foreground hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer disabled:opacity-50"
              title={translateUi("Sign out")}
              aria-label={translateUi("Sign out")}
            >
              {isSigningOut ? (
                <LoaderCircle className="size-4 animate-spin text-rose-500" />
              ) : (
                <LogOut className="size-4" />
              )}
            </button>
          </div>
        ) : (
          <div className="flex justify-center">
            <TooltipRoot delayDuration={50}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  disabled={isSigningOut}
                  onClick={handleSignOut}
                  className="grid size-9 place-items-center rounded-xl text-muted-foreground hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer disabled:opacity-50"
                  aria-label={translateUi("Sign out")}
                >
                  {isSigningOut ? (
                    <LoaderCircle className="size-4 animate-spin text-rose-500" />
                  ) : (
                    <LogOut className="size-4" />
                  )}
                </button>
              </TooltipTrigger>
              <TooltipContent side="right" sideOffset={14}>
                <span>{translateUi("Sign out")}</span>
              </TooltipContent>
            </TooltipRoot>
          </div>
        )}
      </div>
    </div>
    </TooltipProvider>
  );
}

export function WorkspaceShell({
  children,
  user, sections,
  chatEnabled = true,
}: Readonly<{
  sections: NavigationSections;
  children: ReactNode;
  user: WorkspaceUser;
  chatEnabled?: boolean;
}>) {
  const translateUi = useT();
  const access = useAccess();
  const router = useRouter();
  const pathname = usePathname();
  // compute isChatPage inside WorkspaceShell
  const isChatPage = pathname === "/chat" || pathname.startsWith("/chat/") || pathname === "/partner/chat" || pathname.startsWith("/partner/chat/");
  if (!chatEnabled) sections = sections.map(section => ({ ...section, items: section.items.filter(item => !item.href.endsWith("/chat")) }));
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);

  const partnerMode = isPartner(user.role);
  const mode = partnerMode ? "partner" : "platform";
  const summary = useNavigationSummary(mode, user.id, access);
  const homeHref = partnerMode ? "/partner" : "/";
  const roleLabel = access?.role?.name ?? (partnerMode ? translateUi("Partner Admin") : translateUi("Platform Admin"));
  const preferenceKey = partnerMode ? "fp_partner_sidebar_collapsed" : "fp_admin_sidebar_collapsed";

  // Initialize collapse preference from localStorage
  useEffect(() => {
    const saved = localStorage.getItem(preferenceKey);
    if (saved === "true") {
      setIsCollapsed(true);
    }
  }, [preferenceKey]);

  function toggleCollapse() {
    setIsCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem(preferenceKey, String(next));
      return next;
    });
  }

  const [isSigningOut, setIsSigningOut] = useState(false);

  async function handleSignOut() {
    if (isSigningOut) return;
    setIsSigningOut(true);
    try {
      await authClient.signOut();
      router.replace("/login");
      router.refresh();
    } catch {
      setIsSigningOut(false);
    }
  }

  const firstName = useMemo(() => {
    const trimmed = user.name.trim();
    const parts = trimmed.split(/\s+/);
    return parts[0] || trimmed || "User";
  }, [user.name]);
  const initials = useMemo(() => getInitials(user.name), [user.name]);

  // Compute active page title
  const activeLabel = useMemo(() => {
    for (const section of sections) {
      for (const item of section.items) {
        if (item.href === homeHref && pathname === homeHref) {
          return item.label;
        }
        if (item.href !== homeHref && (pathname === item.href || pathname.startsWith(`${item.href}/`))) {
          return item.label;
        }
      }
    }
    return partnerMode ? "Partner Workspace" : "Workspace";
  }, [pathname, sections, homeHref, partnerMode]);

  return (
    <ChatProvider mode={mode} userId={user.id} enabled={chatEnabled}><div
      className={cn(
        "min-h-screen bg-background text-foreground transition-all duration-200",
        isCollapsed
          ? "lg:grid lg:grid-cols-[4.75rem_minmax(0,1fr)]"
          : "lg:grid lg:grid-cols-[17.5rem_minmax(0,1fr)]"
      )}
    >
      {/* Desktop Fixed Sidebar */}
      <aside className="theme-navy hidden min-h-screen border-e border-border/80 bg-card lg:block transition-all duration-200">
        <div className="sticky top-0 h-screen">
          <SidebarContent
            user={user}
            isCollapsed={isCollapsed}
            sections={sections}
            summary={summary}
            isSigningOut={isSigningOut}
            onSignOut={handleSignOut}
          />
        </div>
      </aside>

      {/* Main Content Viewport */}
      <div className={cn("min-w-0 max-w-full flex-1 flex flex-col overflow-x-clip", isChatPage && "h-dvh overflow-hidden")}>
        {/* Sticky Frosted Header */}
        <header data-workspace-header className="sticky top-0 z-40 border-b-2 border-[#d4af37]/40 bg-[#f8f6f0]/90 shadow-sm backdrop-blur-md dark:bg-[#0b1329]/90">
          <div className="flex min-h-[4rem] sm:min-h-[4.5rem] min-w-0 items-center justify-between gap-2 px-3 sm:px-6 lg:px-8">
            {/* Left: Mobile trigger, Desktop collapse toggle & Page breadcrumb */}
            <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
              {/* Mobile Menu Drawer Trigger */}
              <div className="lg:hidden">
                <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
                  <SheetTrigger asChild>
                    <Button variant="outline" size="icon" aria-label={translateUi("Open navigation menu")}>
                      <Menu className="size-4" aria-hidden="true" />
                    </Button>
                  </SheetTrigger>
                  <SheetContent side="start" className="theme-navy p-0 w-[18.5rem] sm:w-[20rem]">
                    <SheetTitle className="sr-only">{partnerMode ? <T source="Partner Portal Navigation" /> : <T source="Platform Navigation" />}</SheetTitle>
                    <SheetDescription className="sr-only">{partnerMode ? <T source="Access all partner reservation and finance workflows." /> : <T source="Access all administrative domain workspaces." />}</SheetDescription>
                    <SidebarContent
                      sections={sections}
                      summary={summary}
                      user={user}
                      onNavigate={() => setMobileOpen(false)}
                      isSigningOut={isSigningOut}
                      onSignOut={handleSignOut}
                    />
                  </SheetContent>
                </Sheet>
              </div>

              {/* Desktop Sidebar Collapse Toggle Button in Header */}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={toggleCollapse}
                className="hidden lg:inline-flex size-9 text-muted-foreground hover:text-foreground"
                title={isCollapsed ? translateUi("Expand sidebar") : translateUi("Collapse sidebar")}
                aria-label={isCollapsed ? translateUi("Expand sidebar") : translateUi("Collapse sidebar")}
              >
                {isCollapsed ? (
                  <PanelLeftOpen className="size-4" />
                ) : (
                  <PanelLeftClose className="size-4" />
                )}
              </Button>

              {/* Breadcrumb Indicator */}
              <div className="ms-1 hidden min-w-0 flex-col min-[440px]:flex">
                <span className="hidden items-center gap-1 text-[10px] font-bold uppercase tracking-[0.2em] text-[#8a6d1f] sm:inline-flex dark:text-[#d4af37]">
                  {partnerMode ? <T source="Partner Portal" /> : <T source="Platform" />}<ChevronRight className="size-3 rtl:rotate-180" />
                </span>
                <span className="truncate text-base sm:text-lg font-black leading-tight text-[#0b1329] dark:text-white max-w-[120px] min-[520px]:max-w-[200px] sm:max-w-none">{translateUi(activeLabel)}</span>
              </div>
            </div>

            {/* Center: Modern Desktop Live Search Bar */}
            <div className="mx-2 hidden min-w-0 flex-1 justify-center 2xl:mx-6 2xl:flex 2xl:max-w-md">
              <DesktopNavbarSearchBar mode={mode} />
            </div>

            {/* Right: Activity alerts, Search, Wallet, Theme toggle, User pill */}
            <div className="flex min-w-0 items-center justify-end gap-1.5 sm:gap-2 flex-nowrap shrink-0">
              <QuickSearchDialog mode={mode} trigger="none" />
              <MobileNavbarSearchButton className="2xl:hidden" />

              {/* Modern quiet wallet button */}
              <WalletNavigation mode={mode} topUps={summary.topUps} payouts={summary.payouts} />

              <LiveNotifications userId={user.id} />
              <NotificationDropdown fullPageHref={partnerMode ? "/partner/notifications" : "/notifications"} summaryCount={summary.notifications} />

              {/* Desktop/Tablet secondary quick controls: hidden on mobile (< 640px) */}
              <div className="hidden sm:inline-flex items-center gap-1.5">
                <LanguageSwitcher compact />
                <ThemeToggle />
                <div className="h-4 w-px bg-border/60 shrink-0 mx-0.5" aria-hidden="true" />
              </div>

              <ProfileDialog
                user={user}
                isSigningOut={isSigningOut}
                onSignOut={handleSignOut}
                trigger={(openProfile, isOpen) => (
                  <button
                    type="button"
                    onClick={openProfile}
                    aria-label={translateUi("Profile")}
                    aria-expanded={isOpen}
                    className={cn(
                          "group relative inline-flex h-9 items-center gap-1.5 rounded-xl border border-border/70 bg-card/60 p-1 pe-2 text-xs transition-all hover:bg-muted hover:border-border active:scale-95 focus-visible:ring-2 focus-visible:ring-primary/40 cursor-pointer shadow-none shrink-0",
                      isOpen && "border-primary/60 bg-muted/90 ring-2 ring-primary/20"
                    )}
                    title={translateUi("{value0} ({value1})", {
                      value0: String(user.name),
                      value1: String(roleLabel),
                    })}
                  >
                    <div className="grid size-7 shrink-0 place-items-center rounded-lg bg-primary/15 text-primary text-xs font-bold ring-1 ring-primary/25">
                      {initials}
                    </div>
                    {/* Icon-only trigger: the name stays for screen readers and in the hover title */}
                    <span className="sr-only">{firstName}</span>
                    <ChevronDown
                      className={cn(
                        "size-3 text-muted-foreground transition-transform duration-200 group-hover:text-foreground shrink-0",
                        isOpen && "rotate-180"
                      )}
                      aria-hidden="true"
                    />
                  </button>
                )}
              />
            </div>
          </div>
        </header>

        {/* Workspace Body */}
        <main
          data-admin-theme={!partnerMode ? true : undefined}
          data-partner-theme={partnerMode ? true : undefined}
          className={cn(
            "flex-1 min-h-0 flex flex-col min-w-0 max-w-full",
            isChatPage ? "p-0 overflow-hidden" : "px-4 py-6 sm:px-6 lg:px-8 lg:py-8"
          )}
        >
          <div className={cn(isChatPage ? "flex-1 min-h-0 w-full flex flex-col h-full overflow-hidden" : "mx-auto w-full max-w-[96rem] min-w-0")}>
            <TooltipProvider delayDuration={150}>
              <WorkspaceAccessBoundary>{children}</WorkspaceAccessBoundary>
            </TooltipProvider>
          </div>
        </main>
      </div>

      {/* Modern High-End Sign-Out Loading Overlay */}
      <AuthLoadingOverlay open={isSigningOut} mode="signing-out" />
    </div></ChatProvider>
  );
}

function WalletNavigation({ mode, topUps, payouts }: { mode: "platform" | "partner"; topUps: number; payouts: number }) {
  const access = useAccess();
  return !access || hasPermission(access, "wallet.view") ? <NavbarWalletButton mode={mode} topUps={topUps} payouts={payouts} /> : null;
}
