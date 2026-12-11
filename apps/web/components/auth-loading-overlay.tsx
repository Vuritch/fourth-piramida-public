"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { T, useT } from "@/components/localization-provider";
import { cn } from "@/lib/utils";

export interface AuthLoadingOverlayProps {
  open: boolean;
  mode?: "signing-in" | "signing-out";
  title?: ReactNode;
  subtitle?: ReactNode;
}

export function AuthLoadingOverlay({
  open,
  mode = "signing-in",
  title,
  subtitle,
}: Readonly<AuthLoadingOverlayProps>) {
  const translateUi = useT();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Lock body scroll while overlay is active to provide a smooth, focused experience
  useEffect(() => {
    if (!open) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, [open]);

  if (!mounted || !open || typeof document === "undefined") {
    return null;
  }

  const isSignOut = mode === "signing-out";

  const overlayContent = (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 select-none backdrop-blur-md bg-background/80 dark:bg-[#0b1329]/85 motion-safe:transition-opacity motion-safe:duration-300 motion-safe:animate-in motion-safe:fade-in-0"
    >
      {/* Ambient background gold glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-[#d4af37]/15 via-transparent to-transparent opacity-80"
      />

      {/* Floating Card */}
      <div className="relative flex w-full max-w-sm flex-col items-center justify-center overflow-hidden rounded-3xl border border-border/80 bg-card/95 p-8 text-center shadow-2xl shadow-black/25 backdrop-blur-xl dark:border-white/15 dark:bg-[#111c36]/95 sm:p-10 motion-safe:animate-in motion-safe:zoom-in-95 motion-safe:duration-200">
        {/* Top Gold Gradient Accent Line */}
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-transparent via-[#d4af37] to-transparent"
        />

        {/* Central Graphic Animation */}
        <div className="relative mb-5 flex size-20 items-center justify-center">
          {/* Subtle breathing ambient aura */}
          <div
            aria-hidden="true"
            className="absolute inset-0 rounded-full bg-[#d4af37]/10 motion-safe:animate-ping opacity-25"
          />

          {/* Static track ring */}
          <div
            aria-hidden="true"
            className="absolute inset-0 rounded-full border-2 border-primary/15 dark:border-[#d4af37]/20"
          />

          {/* Rotating orbital spinner ring */}
          <div
            aria-hidden="true"
            className={cn(
              "absolute inset-0 rounded-full border-2 border-transparent motion-safe:animate-spin",
              isSignOut
                ? "border-t-rose-500 border-e-rose-500/60"
                : "border-t-[#d4af37] border-e-[#d4af37]/60"
            )}
          />

          {/* Central Logo / Emblem */}
          <div className="relative flex size-13 items-center justify-center rounded-2xl bg-white p-1.5 shadow-md shadow-black/10 dark:bg-white/95">
            <Image
              src="/brand/fourth-piramida-mark.png"
              alt={translateUi("Fourth Piramida")}
              width={48}
              height={48}
              className="size-8 object-contain"
              priority
            />
          </div>
        </div>

        {/* Heading */}
        <h3 className="text-xl font-black uppercase tracking-wider text-[#0b1329] dark:text-white">
          {title ? (
            <span>{title}</span>
          ) : isSignOut ? (
            <T source={"Signing out..."} />
          ) : (
            <T source={"Signing in..."} />
          )}
        </h3>

        {/* Description Subtext */}
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          {subtitle ? (
            <span>{subtitle}</span>
          ) : isSignOut ? (
            <T source={"Safely ending your session and redirecting..."} />
          ) : (
            <T source={"Securing your session & preparing your workspace..."} />
          )}
        </p>

        {/* Modern Indeterminate Progress Bar */}
        <div
          aria-hidden="true"
          className="relative mt-6 h-1 w-44 overflow-hidden rounded-full bg-muted dark:bg-white/10"
        >
          <div
            className={cn(
              "animate-indeterminate-bar absolute inset-y-0 w-24 rounded-full",
              isSignOut
                ? "bg-gradient-to-r from-transparent via-rose-500 to-transparent"
                : "bg-gradient-to-r from-transparent via-[#d4af37] to-transparent"
            )}
          />
        </div>

        {/* Live Status Badge */}
        <div className="mt-5 inline-flex items-center gap-2 rounded-full border border-border/60 bg-muted/40 px-3.5 py-1 text-[11px] font-semibold text-muted-foreground dark:border-white/10 dark:bg-white/5">
          <span
            className={cn(
              "size-1.5 rounded-full animate-pulse",
              isSignOut ? "bg-rose-500" : "bg-emerald-500"
            )}
            aria-hidden="true"
          />
          <span>
            {isSignOut ? (
              <T source={"Closing active session"} />
            ) : (
              <T source={"Authenticating credentials"} />
            )}
          </span>
        </div>
      </div>
    </div>
  );

  return createPortal(overlayContent, document.body);
}
