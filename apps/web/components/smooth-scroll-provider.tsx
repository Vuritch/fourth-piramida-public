"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ReactLenis, type LenisRef } from "lenis/react";
import "lenis/dist/lenis.css";

interface SmoothScrollProviderProps {
  children: ReactNode;
}

export function SmoothScrollProvider({ children }: SmoothScrollProviderProps) {
  const lenisRef = useRef<LenisRef>(null);
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    const query = window.matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)");
    const update = () => setEnabled(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    // Automatically pause Lenis when a modal or dialog locks body scrolling
    const bodyObserver = new MutationObserver(() => {
      const isScrollLocked =
        document.body.hasAttribute("data-scroll-locked") ||
        document.body.style.overflow === "hidden";

      const lenis = lenisRef.current?.lenis;
      if (!lenis) return;

      if (isScrollLocked) {
        lenis.stop();
      } else {
        lenis.start();
      }
    });

    bodyObserver.observe(document.body, {
      attributes: true,
      attributeFilter: ["data-scroll-locked", "style"],
    });

    return () => bodyObserver.disconnect();
  }, [enabled]);

  return (
    <>
    {enabled && <ReactLenis
      ref={lenisRef}
      root
      options={{
        lerp: 0.1,
        duration: 1.1,
        smoothWheel: true,
        wheelMultiplier: 1.0,
        syncTouch: false,
        touchInertiaExponent: 1,
        autoRaf: true,
        allowNestedScroll: true,
        prevent: (node: HTMLElement) => {
          return (
            node.hasAttribute?.("data-lenis-prevent") ||
            Boolean(
              node.closest?.(
                '[data-lenis-prevent], [role="dialog"], [data-slot="dialog-content"], [data-slot="dialog-body"], [data-slot="sheet-content"], [data-radix-portal], .overflow-y-auto'
              )
            )
          );
        },
      }}
    />}
      {children}
    </>
  );
}
