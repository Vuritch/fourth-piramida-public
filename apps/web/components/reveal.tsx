"use client";

import {
  createElement,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

import { cn } from "@/lib/utils";

type RevealVariant = "up" | "fade" | "scale";

export function useInViewReveal<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reducedMotion || typeof IntersectionObserver === "undefined") {
      setRevealed(true);
      return;
    }

    // Reveal content that is already in view or above the viewport on mount
    // (for example after a deep-link scroll restore). This also keeps the page
    // readable if an observer callback is delayed.
    if (element.getBoundingClientRect().top < window.innerHeight) {
      setRevealed(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setRevealed(true);
          observer.disconnect();
        }
      },
      { rootMargin: "0px 0px -10% 0px", threshold: 0.12 }
    );

    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return { ref, revealed };
}

export function Reveal({
  children,
  className,
  delay = 0,
  variant = "up",
}: Readonly<{
  children: ReactNode;
  className?: string;
  delay?: number;
  variant?: RevealVariant;
}>) {
  const { ref, revealed } = useInViewReveal<HTMLDivElement>();

  return (
    <div
      ref={ref}
      data-reveal={revealed ? "in" : "out"}
      data-reveal-variant={variant}
      className={cn("fp-reveal", className)}
      style={{ "--fp-reveal-delay": `${delay}ms` } as CSSProperties}
    >
      {children}
    </div>
  );
}

export function RevealGroup({
  children,
  className,
  as = "div",
  stagger = 70,
}: Readonly<{
  children: ReactNode;
  className?: string;
  as?: "div" | "ul" | "ol";
  stagger?: number;
}>) {
  const { ref, revealed } = useInViewReveal<HTMLElement>();

  return createElement(
    as,
    {
      ref,
      "data-reveal": revealed ? "in" : "out",
      className: cn("fp-reveal-group", className),
      style: { "--fp-reveal-stagger": `${stagger}ms` } as CSSProperties,
    },
    children
  );
}
