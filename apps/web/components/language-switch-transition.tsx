"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { T } from "@/components/localization-provider";
import { cn } from "@/lib/utils";

export type LanguageTransitionState = Readonly<{
  targetLocale: string;
  targetName: string;
  targetNativeName: string;
  targetFlag: string;
  targetDirection: "LTR" | "RTL";
  isExiting: boolean;
}>;

export interface LanguageSwitchTransitionProps {
  transition: LanguageTransitionState | null;
}

export function LanguageSwitchTransition({
  transition,
}: Readonly<LanguageSwitchTransitionProps>) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!transition || transition.isExiting) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, [transition]);

  if (!mounted || !transition || typeof document === "undefined") {
    return null;
  }

  const isExiting = transition.isExiting;

  const content = (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={cn(
        "fixed inset-0 z-[100] flex items-center justify-center p-4 select-none backdrop-blur-md transition-all duration-300",
        "bg-background/80 dark:bg-[#070e1e]/85",
        isExiting
          ? "opacity-0 pointer-events-none scale-[0.99]"
          : "opacity-100 animate-in fade-in-0 duration-200"
      )}
    >
      {/* Viewport Ceiling Gold Glow Progress Bar */}
      <div
        aria-hidden="true"
        className="fixed inset-x-0 top-0 z-[101] h-1 overflow-hidden bg-[#d4af37]/20"
      >
        <div className="animate-indeterminate-bar absolute inset-y-0 w-36 rounded-full bg-gradient-to-r from-transparent via-[#d4af37] to-transparent shadow-[0_0_12px_rgba(212,175,55,0.7)]" />
      </div>

      {/* Ambient background radial gold glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-[#d4af37]/15 via-transparent to-transparent opacity-80"
      />

      {/* Floating Card */}
      <div
        className={cn(
          "relative flex w-full max-w-sm flex-col items-center justify-center overflow-hidden rounded-3xl border border-[#d4af37]/35 bg-card/95 p-8 text-center shadow-2xl backdrop-blur-xl dark:border-[#d4af37]/30 dark:bg-[#0c1427]/95 sm:p-9 transition-all duration-300",
          isExiting ? "scale-95" : "animate-in zoom-in-95 duration-200"
        )}
      >
        {/* Top Gold Gradient Accent Line */}
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-transparent via-[#d4af37] to-transparent"
        />

        {/* Central Graphic Animation with Flag */}
        <div className="relative mb-4 flex size-20 items-center justify-center">
          {/* Subtle breathing ambient aura */}
          <div
            aria-hidden="true"
            className="absolute inset-0 rounded-full bg-[#d4af37]/15 animate-ping opacity-25"
          />

          {/* Static track ring */}
          <div
            aria-hidden="true"
            className="absolute inset-0 rounded-full border-2 border-primary/15 dark:border-[#d4af37]/20"
          />

          {/* Rotating orbital spinner ring */}
          <div
            aria-hidden="true"
            className="absolute inset-0 rounded-full border-2 border-transparent border-t-[#d4af37] border-e-[#d4af37]/60 animate-spin"
          />

          {/* Central Flag / Emblem Container */}
          <div className="relative flex size-13 items-center justify-center rounded-2xl bg-white/90 p-1.5 shadow-md shadow-black/10 dark:bg-white/10 dark:border dark:border-white/10">
            <span className="text-3xl select-none leading-none">
              {transition.targetFlag}
            </span>
          </div>
        </div>

        {/* Target Language Native Heading */}
        <h3 className="text-2xl font-black uppercase tracking-wide text-foreground dark:text-white">
          {transition.targetNativeName}
        </h3>

        {/* Secondary Display Name if different */}
        {transition.targetName && transition.targetName !== transition.targetNativeName && (
          <p className="mt-1 text-xs font-semibold uppercase tracking-wider text-[#8a6d1f] dark:text-[#f3d982]">
            {transition.targetName}
          </p>
        )}

        {/* Status Message */}
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          <T source="Switching language..." />
        </p>

        {/* Indeterminate Gold Shimmer Progress Bar */}
        <div
          aria-hidden="true"
          className="relative mt-6 h-1 w-44 overflow-hidden rounded-full bg-muted dark:bg-white/10"
        >
          <div className="animate-indeterminate-bar absolute inset-y-0 w-24 rounded-full bg-gradient-to-r from-transparent via-[#d4af37] to-transparent" />
        </div>

        {/* Live Status Badge */}
        <div className="mt-5 inline-flex items-center gap-2 rounded-full border border-[#d4af37]/30 bg-[#d4af37]/10 px-3.5 py-1 text-[11px] font-semibold text-[#8a6d1f] dark:text-[#f3d982]">
          <span
            className="size-1.5 rounded-full bg-[#d4af37] animate-pulse"
            aria-hidden="true"
          />
          <span>
            <T source="Applying regional settings..." />
          </span>
        </div>
      </div>
    </div>
  );

  return createPortal(content, document.body);
}
