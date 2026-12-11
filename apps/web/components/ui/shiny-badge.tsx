"use client";

import { type ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface ShinyBadgeProps {
  children: ReactNode;
  className?: string | undefined;
  variant?: "gold" | "emerald" | "default" | undefined;
}

/**
 * 21st.dev / React Bits inspired Luxury Shimmer Badge.
 * Hardware-accelerated CSS shimmer reflection gliding across the surface.
 * Ultra-crisp, zero runtime overhead, respects prefers-reduced-motion.
 */
export function ShinyBadge({
  children,
  className,
  variant = "gold",
}: ShinyBadgeProps) {
  const variantStyles = {
    gold: "border-[#d4af37]/40 bg-[#d4af37]/15 text-[#735914] dark:text-[#f3d982] dark:border-[#d4af37]/35 dark:bg-[#d4af37]/10",
    emerald: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 dark:border-emerald-500/25",
    default: "border-border/80 bg-muted/60 text-foreground dark:border-white/15 dark:bg-white/10",
  }[variant];

  return (
    <span
      className={cn(
        "relative inline-flex items-center gap-2 overflow-hidden rounded-full border px-3.5 py-1 text-xs font-bold uppercase tracking-wider backdrop-blur-md shadow-xs transition-all",
        variantStyles,
        className
      )}
    >
      {/* Moving Shimmer Light Bar */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/35 to-transparent dark:via-white/20 animate-shimmer-sweep"
      />
      <span className="relative z-10 inline-flex items-center gap-2">
        {children}
      </span>
    </span>
  );
}
