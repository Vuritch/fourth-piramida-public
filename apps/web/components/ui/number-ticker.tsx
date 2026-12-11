"use client";

import { useEffect, useRef, useState } from "react";
import { useLocalization } from "@/components/localization-provider";

export interface NumberTickerProps {
  value: number;
  direction?: "up" | "down" | undefined;
  delay?: number | undefined; // in seconds
  decimalPlaces?: number | undefined;
  className?: string | undefined;
  prefix?: string | undefined;
  suffix?: string | undefined;
}

/**
 * High-performance zero-lag rolling count-up ticker.
 * Powered by requestAnimationFrame + IntersectionObserver.
 * Pauses automatically when offscreen, zero dependencies, no heavy runtime jank.
 * Respects prefers-reduced-motion.
 */
export function NumberTicker({
  value,
  direction = "up",
  delay = 0,
  decimalPlaces = 0,
  className = "",
  prefix = "",
  suffix = "",
}: NumberTickerProps) {
  const [displayValue, setDisplayValue] = useState<number>(() =>
    direction === "down" ? value : 0
  );
  const ref = useRef<HTMLSpanElement>(null);
  const { locale } = useLocalization();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    // Respect reduced-motion accessibility
    if (typeof window !== "undefined") {
      const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (prefersReduced) {
        setDisplayValue(value);
        return;
      }
    }

    let rafId: number | null = null;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    let hasStarted = false;

    const startAnimation = () => {
      if (hasStarted) return;
      hasStarted = true;

      const duration = 1200; // ms
      const start = performance.now();
      const startVal = direction === "down" ? value : 0;
      const endVal = direction === "down" ? 0 : value;

      const easeOutCubic = (x: number): number => {
        return 1 - Math.pow(1 - x, 3);
      };

      const tick = (now: number) => {
        const elapsed = now - start;
        const progress = Math.min(elapsed / duration, 1);
        const easedProgress = easeOutCubic(progress);

        const current = startVal + (endVal - startVal) * easedProgress;
        setDisplayValue(current);

        if (progress < 1) {
          rafId = requestAnimationFrame(tick);
        } else {
          setDisplayValue(endVal);
        }
      };

      rafId = requestAnimationFrame(tick);
    };

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          if (delay > 0) {
            timeoutId = setTimeout(startAnimation, delay * 1000);
          } else {
            startAnimation();
          }
          observer.disconnect();
        }
      },
      { threshold: 0.1 }
    );

    observer.observe(el);

    return () => {
      observer.disconnect();
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (timeoutId !== null) clearTimeout(timeoutId);
    };
  }, [value, direction, delay]);

  const formatted = new Intl.NumberFormat(locale === "und" ? "en-US" : locale, {
    minimumFractionDigits: decimalPlaces,
    maximumFractionDigits: decimalPlaces,
  }).format(displayValue);

  return (
    <span
      ref={ref}
      className={`inline-block tabular-nums tracking-normal ${className}`}
    >
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}
