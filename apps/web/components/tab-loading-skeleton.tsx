"use client";

import { LoaderCircle } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { T, useT } from "@/components/localization-provider";
import { cn } from "@/lib/utils";

export type SkeletonType =
  | "schedule"
  | "pricing"
  | "options"
  | "policies"
  | "publish"
  | "security"
  | "localization"
  | "system"
  | "general";

export function TabLoadingSkeleton({
  type = "general",
  title,
  description,
  className,
}: {
  type?: SkeletonType;
  title?: string;
  description?: string;
  className?: string;
}) {
  const translateUi = useT();

  const defaultTitles: Record<SkeletonType, string> = {
    schedule: "Tour Time Slot schedule & operating calendar",
    pricing: "Commercial rates & partner pricing",
    options: "Tour options & choices",
    policies: "Policies, access rules & passenger requirements",
    publish: "Review & publish readiness checks",
    security: "Security credentials & active sessions",
    localization: "Languages & system translations",
    system: "System telemetry & operational health",
    general: "Loading tour details",
  };

  const defaultDescriptions: Record<SkeletonType, string> = {
    schedule:
      "Loading operating seasons, tour time slot hours, and real-time operational capacity…",
    pricing:
      "Loading global USD rates, currency settings, and partner-specific overrides…",
    options:
      "Loading customizable guest choices, selection modes, and pricing tiers…",
    policies:
      "Loading age classifications, cancellation rules, and partner permissions…",
    publish:
      "Verifying catalog requirements across details, photos, rates, and schedule…",
    security:
      "Loading 2FA verification status, active user sessions, and credentials…",
    localization:
      "Loading supported locales, translation progress, and glossary namespaces…",
    system:
      "Loading database latency, queue backlogs, and background worker status…",
    general: "Preparing section data, please wait a moment…",
  };

  const displayTitle = title ?? defaultTitles[type];
  const displayDescription = description ?? defaultDescriptions[type];

  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className={cn("space-y-4 animate-in fade-in duration-200", className)}
    >
      {/* Modern Floating Loading Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl border border-[#d4af37]/30 bg-amber-500/[0.04] dark:bg-amber-500/[0.06] shadow-2xs">
        <div className="flex items-center gap-3">
          <div className="size-8 rounded-xl bg-[#d4af37]/20 text-[#8a6d1f] dark:text-[#d4af37] grid place-items-center shrink-0">
            <LoaderCircle className="size-4 animate-spin text-[#8a6d1f] dark:text-[#d4af37]" />
          </div>
          <div>
            <h4 className="text-xs sm:text-sm font-bold text-foreground flex items-center gap-2">
              <span><T source={displayTitle} /></span>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#d4af37]/20 text-[#8a6d1f] dark:text-[#d4af37]">
                <T source="Loading…" />
              </span>
            </h4>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              <T source={displayDescription} />
            </p>
          </div>
        </div>
      </div>

      {/* Specific Skeleton Layouts */}
      {type === "schedule" && (
        <div className="space-y-4">
          {/* Subtabs bar skeleton */}
          <div className="flex items-center gap-2 pb-1">
            <Skeleton className="h-8 w-44 rounded-xl" />
            <Skeleton className="h-8 w-40 rounded-xl" />
            <Skeleton className="h-8 w-36 rounded-xl" />
          </div>

          {/* 4 KPI Cards skeleton */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="rounded-xl border border-border bg-card p-3 space-y-2"
              >
                <Skeleton className="h-3 w-20" />
                <Skeleton className="h-5 w-28" />
                <Skeleton className="h-2.5 w-16" />
              </div>
            ))}
          </div>

          {/* Main Content card skeleton */}
          <div className="rounded-2xl border border-border bg-card p-5 space-y-4 shadow-xs">
            <div className="flex items-center justify-between border-b border-border/80 pb-3">
              <div className="space-y-1">
                <Skeleton className="h-4 w-36" />
                <Skeleton className="h-3 w-56" />
              </div>
              <Skeleton className="h-8 w-24 rounded-lg" />
            </div>
            <div className="space-y-3 pt-1">
              <Skeleton className="h-20 w-full rounded-xl" />
              <Skeleton className="h-20 w-full rounded-xl" />
            </div>
          </div>
        </div>
      )}

      {type === "pricing" && (
        <div className="space-y-4">
          <div className="flex items-center gap-2 pb-1">
            <Skeleton className="h-8 w-40 rounded-xl" />
            <Skeleton className="h-8 w-44 rounded-xl" />
            <Skeleton className="h-8 w-36 rounded-xl" />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-9 w-full rounded-lg" />
            </div>
            <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-9 w-full rounded-lg" />
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-border/80 pb-3">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-8 w-24 rounded-lg" />
            </div>
            <div className="space-y-2.5">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="flex items-center justify-between p-3 rounded-xl border border-border/70"
                >
                  <div className="flex items-center gap-2">
                    <Skeleton className="size-6 rounded-md" />
                    <Skeleton className="h-4 w-24" />
                  </div>
                  <Skeleton className="h-7 w-28 rounded-lg" />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {type === "options" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <Skeleton className="h-8 w-32 rounded-lg" />
            <Skeleton className="h-8 w-36 rounded-lg" />
          </div>
          {[1, 2].map((i) => (
            <div
              key={i}
              className="rounded-2xl border border-border bg-card p-5 space-y-4 shadow-xs"
            >
              <div className="flex items-center justify-between border-b border-border/70 pb-3">
                <div className="flex items-center gap-2">
                  <Skeleton className="h-5 w-16 rounded-md" />
                  <Skeleton className="h-4 w-36" />
                  <Skeleton className="h-4 w-20 rounded-full" />
                </div>
                <div className="flex items-center gap-1.5">
                  <Skeleton className="h-7 w-16 rounded-md" />
                  <Skeleton className="h-7 w-7 rounded-md" />
                </div>
              </div>
              <div className="space-y-2">
                <Skeleton className="h-14 w-full rounded-xl" />
                <Skeleton className="h-14 w-full rounded-xl" />
              </div>
            </div>
          ))}
        </div>
      )}

      {type === "policies" && (
        <div className="space-y-4">
          <div className="flex items-center gap-2 pb-1">
            <Skeleton className="h-8 w-36 rounded-xl" />
            <Skeleton className="h-8 w-32 rounded-xl" />
            <Skeleton className="h-8 w-32 rounded-xl" />
            <Skeleton className="h-8 w-40 rounded-xl" />
          </div>

          <div className="rounded-2xl border border-border bg-card p-5 space-y-4 shadow-xs">
            <div className="flex items-center justify-between border-b border-border/70 pb-3">
              <div className="space-y-1">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-3 w-56" />
              </div>
              <Skeleton className="h-6 w-28 rounded-full" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="rounded-xl border border-border p-3.5 space-y-2"
                >
                  <Skeleton className="h-3 w-16" />
                  <Skeleton className="h-6 w-24" />
                  <Skeleton className="h-2.5 w-32" />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {type === "publish" && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-border bg-card p-5 space-y-4 shadow-xs">
            <div className="flex items-center justify-between border-b border-border/80 pb-3">
              <Skeleton className="h-5 w-48" />
              <Skeleton className="h-6 w-24 rounded-full" />
            </div>
            <div className="space-y-2.5">
              {[1, 2, 3, 4, 5].map((i) => (
                <div
                  key={i}
                  className="flex items-center justify-between p-3 rounded-xl border border-border/60"
                >
                  <div className="flex items-center gap-3">
                    <Skeleton className="size-5 rounded-md" />
                    <Skeleton className="h-4 w-36" />
                  </div>
                  <Skeleton className="h-6 w-20 rounded-lg" />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {type === "security" && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-border bg-card p-5 space-y-4 shadow-xs">
            <div className="flex items-center justify-between border-b border-border/80 pb-3">
              <Skeleton className="h-4 w-44 rounded" />
              <Skeleton className="h-5 w-20 rounded-full" />
            </div>
            <div className="space-y-3">
              <Skeleton className="h-4 w-72 rounded" />
              <Skeleton className="h-9 w-40 rounded-lg" />
            </div>
          </div>
          <div className="rounded-2xl border border-border bg-card p-5 space-y-4 shadow-xs">
            <div className="flex items-center justify-between border-b border-border/80 pb-3">
              <Skeleton className="h-4 w-36 rounded" />
            </div>
            <div className="space-y-3">
              {[1, 2].map((i) => (
                <div key={i} className="flex items-center justify-between gap-3 py-2 border-b border-border/50">
                  <div className="flex items-center gap-3">
                    <Skeleton className="size-9 rounded-xl" />
                    <div className="space-y-1.5">
                      <Skeleton className="h-4 w-28 rounded" />
                      <Skeleton className="h-3 w-40 rounded" />
                    </div>
                  </div>
                  <Skeleton className="h-8 w-24 rounded-lg" />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {type === "localization" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <Skeleton className="h-9 w-48 rounded-xl" />
            <Skeleton className="h-9 w-32 rounded-xl" />
          </div>
          <div className="rounded-2xl border border-border bg-card p-5 space-y-4 shadow-xs">
            <div className="flex items-center justify-between border-b border-border/80 pb-3">
              <div className="space-y-1">
                <Skeleton className="h-4 w-36 rounded" />
                <Skeleton className="h-3 w-56 rounded" />
              </div>
              <Skeleton className="h-7 w-24 rounded-lg" />
            </div>
            <Skeleton className="h-2 w-full rounded-full" />
            <div className="space-y-2.5 pt-1">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="flex items-center justify-between p-3 rounded-xl border border-border/70 bg-muted/10">
                  <div className="space-y-1">
                    <Skeleton className="h-4 w-44 rounded" />
                    <Skeleton className="h-3 w-64 rounded" />
                  </div>
                  <Skeleton className="h-8 w-28 rounded-lg" />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {type === "system" && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-border bg-card p-5 space-y-4 shadow-xs">
            <div className="flex items-center justify-between border-b border-border/80 pb-3">
              <Skeleton className="h-4 w-36 rounded" />
              <Skeleton className="h-8 w-20 rounded-lg" />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="space-y-1.5 p-3 rounded-xl border border-border/60 bg-muted/20">
                  <Skeleton className="h-3 w-20 rounded" />
                  <Skeleton className="h-5 w-28 rounded" />
                </div>
              ))}
            </div>
            <div className="space-y-2 pt-2">
              {[1, 2, 3, 4].map((i) => (
                <Skeleton key={i} className="h-10 w-full rounded-xl" />
              ))}
            </div>
          </div>
        </div>
      )}

      {type === "general" && (
        <div className="rounded-2xl border border-border bg-card p-5 space-y-4 shadow-xs">
          <div className="flex items-center justify-between border-b border-border/80 pb-3">
            <div className="space-y-1">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3 w-60" />
            </div>
            <Skeleton className="h-8 w-24 rounded-lg" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-9 w-full rounded-lg" />
            </div>
            <div className="space-y-1.5">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-9 w-full rounded-lg" />
            </div>
          </div>
          <div className="space-y-2 pt-2">
            <Skeleton className="h-16 w-full rounded-xl" />
            <Skeleton className="h-16 w-full rounded-xl" />
          </div>
        </div>
      )}
    </div>
  );
}
