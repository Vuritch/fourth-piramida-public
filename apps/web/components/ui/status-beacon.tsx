"use client";

import { cn } from "@/lib/utils";

export interface StatusBeaconProps {
  status?: "emerald" | "amber" | "rose" | "sky" | "gold" | undefined;
  size?: "sm" | "md" | "lg" | undefined;
  ping?: boolean | undefined;
  className?: string | undefined;
}

/**
 * Modern Pulsing Status Beacon Dot.
 * Renders an accessible, hardware-accelerated glowing indicator with subtle radar-ping ripple.
 */
export function StatusBeacon({
  status = "emerald",
  size = "md",
  ping = true,
  className,
}: StatusBeaconProps) {
  const sizeMap = {
    sm: "size-1.5",
    md: "size-2",
    lg: "size-2.5",
  };

  const colorMap = {
    emerald: {
      ping: "bg-emerald-400",
      dot: "bg-emerald-500",
      glow: "shadow-[0_0_8px_rgba(16,185,129,0.5)]",
    },
    amber: {
      ping: "bg-amber-400",
      dot: "bg-amber-500",
      glow: "shadow-[0_0_8px_rgba(245,158,11,0.5)]",
    },
    rose: {
      ping: "bg-rose-400",
      dot: "bg-rose-500",
      glow: "shadow-[0_0_8px_rgba(244,63,94,0.5)]",
    },
    sky: {
      ping: "bg-sky-400",
      dot: "bg-sky-500",
      glow: "shadow-[0_0_8px_rgba(14,165,233,0.5)]",
    },
    gold: {
      ping: "bg-[#d4af37]",
      dot: "bg-[#d4af37]",
      glow: "shadow-[0_0_8px_rgba(212,175,55,0.6)]",
    },
  };

  const selectedSize = sizeMap[size];
  const selectedColor = colorMap[status];

  return (
    <span className={cn("relative inline-flex shrink-0 items-center justify-center", selectedSize, className)}>
      {ping && (
        <span
          aria-hidden="true"
          className={cn(
            "absolute inset-0 inline-flex h-full w-full animate-ping rounded-full opacity-75 motion-reduce:hidden",
            selectedColor.ping
          )}
        />
      )}
      <span
        className={cn(
          "relative inline-flex rounded-full",
          selectedSize,
          selectedColor.dot,
          selectedColor.glow
        )}
      />
    </span>
  );
}
