"use client";

import { useEffect, useState } from "react";
import { Lock, LogIn, RotateCcw, ShieldAlert } from "lucide-react";
import { T } from "@/components/localization-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { accessProblemCode, showAccessProblem, type AccessProblem } from "@/lib/access-problem";

function isSessionExempt(input: RequestInfo | URL | undefined): boolean {
  if (!input) return false;
  try {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : "url" in input ? input.url : "";
    const pathname = new URL(raw, "http://local.invalid").pathname;
    return pathname === "/api/localization/preference" || pathname.startsWith("/api/auth/") || pathname === "/api/auth";
  } catch {
    return false;
  }
}

export function SessionExpiryNotice() {
  const [expired, setExpired] = useState(false);
  const [reason, setReason] = useState<AccessProblem | "SESSION_EXPIRED">("SESSION_EXPIRED");
  const [isReloading, setIsReloading] = useState(false);

  useEffect(() => {
    const show = () => setExpired(true);
    const blocked = (event: Event) => {
      const next = (event as CustomEvent<{ reason: AccessProblem }>).detail.reason;
      setReason(current => next === "ACCESS_CHANGED" && current !== "SESSION_EXPIRED" ? current : next);
      setExpired(true);
    };
    window.addEventListener("session:expired", show);
    window.addEventListener("access:blocked", blocked);

    // Global fetch 401 interceptor for any client requests
    const originalFetch = window.fetch;
    window.fetch = async (...args) => {
      const response = await originalFetch(...args);
      if (response.status === 401 && !isSessionExempt(args[0])) {
        show();
      }
      if (response.status === 403 && !isSessionExempt(args[0])) {
        const payload = await response.clone().json().catch(() => null);
        const problem = accessProblemCode(payload?.error);
        if (problem) showAccessProblem(problem);
      }
      return response;
    };

    return () => {
      window.removeEventListener("session:expired", show);
      window.removeEventListener("access:blocked", blocked);
      window.fetch = originalFetch;
    };
  }, []);

  useEffect(() => {
    if (!expired) return;

    // Lock body scroll
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    // Focus primary action
    const timer = setTimeout(() => {
      const btn = document.querySelector<HTMLButtonElement>("[data-session-refresh]");
      btn?.focus();
    }, 50);

    // Block any background navigation clicks
    const handleCaptureClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target?.closest("[data-session-dialog]")) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    document.addEventListener("click", handleCaptureClick, true);

    // Prevent navigation via back/forward
    const handlePopState = () => {
      window.history.pushState(null, "", window.location.href);
    };
    window.history.pushState(null, "", window.location.href);
    window.addEventListener("popstate", handlePopState);

    return () => {
      clearTimeout(timer);
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("click", handleCaptureClick, true);
      window.removeEventListener("popstate", handlePopState);
    };
  }, [expired]);

  // Trap focus inside the dialog when Tab / Shift+Tab is pressed
  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      return;
    }
    if (event.key === "Tab") {
      const dialog = event.currentTarget;
      const focusableElements = dialog.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (focusableElements.length === 0) return;

      const firstElement = focusableElements[0];
      const lastElement = focusableElements[focusableElements.length - 1];
      if (!firstElement || !lastElement) return;

      if (event.shiftKey) {
        if (document.activeElement === firstElement) {
          event.preventDefault();
          lastElement.focus();
        }
      } else {
        if (document.activeElement === lastElement) {
          event.preventDefault();
          firstElement.focus();
        }
      }
    }
  };

  if (!expired) return null;

  return (
    <div
      role="presentation"
      className="fixed inset-0 z-[200] flex items-center justify-center p-4 sm:p-6 bg-black/60 backdrop-blur-md animate-in fade-in-0 duration-200 select-none"
    >
      <div
        data-session-dialog
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="session-expired-title"
        aria-describedby="session-expired-description"
        onKeyDown={handleKeyDown}
        className="relative w-full max-w-md overflow-hidden rounded-3xl border border-border/80 bg-card/95 backdrop-blur-xl p-6 sm:p-8 shadow-2xl text-center space-y-5 animate-in fade-in-50 zoom-in-95 duration-200 select-auto"
      >
        {/* Subtle ambient gold/amber glow */}
        <div className="absolute -top-16 start-1/2 -translate-x-1/2 size-48 bg-amber-500/15 blur-3xl rounded-full pointer-events-none" />

        {/* Pulsing Status Icon */}
        <div className="relative mx-auto flex size-16 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 shadow-inner">
          <ShieldAlert className="size-8 stroke-[1.75]" />
          <span className="absolute -top-1 -end-1 flex size-3">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-75" />
            <span className="relative inline-flex size-3 rounded-full bg-amber-500" />
          </span>
        </div>

        {/* Status Badge & Header */}
        <div className="space-y-2">
          <Badge
            variant="outline"
            className="border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 font-semibold text-[11px] px-2.5 py-0.5 tracking-wider uppercase"
          >
            {reason === "SESSION_EXPIRED" ? <T source="Session Inactive" /> : <T source="Access is limited" />}
          </Badge>
          <h3 id="session-expired-title" className="text-xl font-bold tracking-tight text-foreground">
            {reason === "ACCOUNT_SUSPENDED" ? <T source="Account suspended" /> : reason === "ACCESS_EXPIRED" ? <T source="Staff access expired" /> : reason === "ACCESS_CHANGED" ? <T source="Access changed" /> : <T source="Session Expired" />}
          </h3>
          <p id="session-expired-description" className="text-xs sm:text-sm text-muted-foreground leading-relaxed max-w-sm mx-auto">
            {reason === "ACCOUNT_SUSPENDED" ? <T source="This account is suspended. Contact your workspace owner. Your entered details remain on this page." /> : reason === "ACCESS_EXPIRED" ? <T source="Your staff access has expired. Contact your workspace owner. Your entered details remain on this page." /> : reason === "ACCESS_CHANGED" ? <T source="Your workspace access has changed. Contact your workspace owner or check your access again. Your entered details remain on this page." /> : <T source="Your session has expired. Your entered details are still on this page." />}
          </p>
        </div>

        {/* Security Guidance Box */}
        <div className="rounded-2xl border border-border/80 bg-muted/40 p-3.5 text-xs text-muted-foreground text-start space-y-1.5 shadow-2xs">
          <div className="flex items-center gap-1.5 font-semibold text-foreground">
            <Lock className="size-3.5 text-amber-500" />
            <span><T source="Navigation Protected" /></span>
          </div>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {reason === "SESSION_EXPIRED" ? <T source="To prevent unauthorized actions and data loss, browsing other pages is paused until you refresh or sign back in." /> : <T source="Actions are paused while access is limited. Signing in again will not remove a suspension or extend staff access." />}
          </p>
        </div>

        {/* Action Controls */}
        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          <Button
            data-session-refresh
            type="button"
            onClick={() => {
              setIsReloading(true);
              window.location.reload();
            }}
            disabled={isReloading}
            className="flex-1 h-10 text-xs font-semibold gap-2 shadow-sm rounded-xl cursor-pointer"
          >
            <RotateCcw className={cn("size-3.5", isReloading && "animate-spin")} />
            <span>{isReloading ? <T source="Refreshing..." /> : reason === "SESSION_EXPIRED" ? <T source="Refresh page" /> : <T source="Check access again" />}</span>
          </Button>

          {reason === "SESSION_EXPIRED" && <a
            href="/login"
            className="flex-1 inline-flex items-center justify-center rounded-xl border border-border/80 bg-background hover:bg-muted/60 h-10 px-4 text-xs font-semibold text-foreground transition-colors gap-2 shadow-2xs cursor-pointer"
          >
            <LogIn className="size-3.5" />
            <span><T source="Sign in again" /></span>
          </a>}
        </div>
      </div>
    </div>
  );
}
