"use client";

import type { ReactNode } from "react";
import { useT } from "@/components/localization-provider";
import { cn } from "@/lib/utils";

type PageHeaderProps = Readonly<{
  eyebrow?: string | undefined;
  title: string;
  description?: string | undefined;
  actions?: ReactNode | undefined;
  /** "banner": the navy & gold page banner used across the themed pages. */
  variant?: "plain" | "banner" | undefined;
  compact?: boolean | undefined;
}>;

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  variant = "banner",
  compact = false,
}: PageHeaderProps) {
  const t = useT();
  if (variant === "banner") return (
    <header
      data-page-banner
      className={cn(
        "relative isolate flex w-full flex-wrap items-center justify-between gap-4 overflow-hidden rounded-2xl border border-border/80 bg-white/95 text-[#0b1329] shadow-xs backdrop-blur-md transition-all duration-300 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-1.5 dark:border-white/10 dark:bg-[#0b1329] dark:text-white",
        compact ? "px-4 py-3 sm:px-6 sm:py-3.5" : "px-5 py-4 sm:px-7 sm:py-5"
      )}
    >
      <div className="min-w-0 max-w-2xl">
        {eyebrow ? (
          <p
            className={cn(
              "mb-1 font-bold uppercase tracking-[0.18em] text-[#8a6d1f] dark:text-[#e6c55a]",
              compact ? "text-[10px]" : "text-[11px]"
            )}
          >
            {t(eyebrow)}
          </p>
        ) : null}
        <h1
          className={cn(
            "font-bold leading-tight tracking-tight text-[#0b1329] dark:text-white",
            compact ? "text-xl sm:text-2xl" : "text-2xl sm:text-3xl lg:text-[2.2rem]"
          )}
        >
          {t(title)}
        </h1>
        {description ? (
          <p
            className={cn(
              "leading-relaxed text-[#5a6378] dark:text-white/70",
              compact ? "mt-0.5 text-xs sm:text-sm" : "mt-1.5 text-xs sm:text-sm lg:text-base max-w-2xl"
            )}
          >
            {t(description)}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2 sm:ms-auto sm:justify-end">
          {actions}
        </div>
      ) : null}
    </header>
  );
  return (
    <header className={cn(
      "flex flex-col gap-3 border-b border-border motion-safe:animate-in motion-safe:fade-in sm:flex-row sm:items-end sm:justify-between",
      compact ? "pb-3.5" : "pb-5"
    )}>
      <div className="min-w-0 max-w-3xl">
        {eyebrow ? (
          <p className={cn(
            "mb-1 font-semibold uppercase tracking-[0.14em] text-muted-foreground",
            compact ? "text-[10px]" : "text-xs"
          )}>
            {t(eyebrow)}
          </p>
        ) : null}
        <h1 className={cn(
          "font-bold leading-tight tracking-tight text-foreground",
          compact ? "text-xl sm:text-2xl" : "text-2xl sm:text-3xl lg:text-[2.2rem]"
        )}>
          {t(title)}
        </h1>
        {description ? (
          <p className={cn(
            "leading-relaxed text-muted-foreground",
            compact ? "mt-0.5 max-w-2xl text-xs sm:text-sm" : "mt-1.5 max-w-2xl text-xs sm:text-sm lg:text-base"
          )}>
            {t(description)}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 self-end sm:self-auto">{actions}</div>
      ) : null}
    </header>
  );
}
