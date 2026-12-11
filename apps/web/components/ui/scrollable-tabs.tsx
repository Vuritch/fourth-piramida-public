"use client";
import { T, useT, useLocalization } from "@/components/localization-provider";


import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

export type TabItem<T extends string> = {
  id: T;
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  badge?: string;
};

export function ScrollableTabs<T extends string>({
  tabs,
  activeTab,
  onTabChange,
  className,
  variant = "card",
}: {
  tabs: readonly TabItem<T>[];
  activeTab: T;
  onTabChange: (id: T) => void;
  className?: string;
  variant?: "card" | "plain";
}) {
  const translateUi = useT();
  const { direction } = useLocalization();
  const rtl = direction === "RTL";
  const plain = variant === "plain";
  const scrollRef = useRef<HTMLDivElement>(null);
  const activeTabRef = useRef<HTMLButtonElement>(null);
  const keyboardFocus = useRef<T | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const checkScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const offset = Math.abs(el.scrollLeft);
    const remaining = el.scrollWidth - el.clientWidth - offset;
    setCanScrollLeft(offset > 6);
    setCanScrollRight(remaining > 6);
  };

  useEffect(() => {
    checkScroll();
    const el = scrollRef.current;
    if (!el) return;
    el.addEventListener("scroll", checkScroll, { passive: true });
    window.addEventListener("resize", checkScroll);
    return () => {
      el.removeEventListener("scroll", checkScroll);
      window.removeEventListener("resize", checkScroll);
    };
  }, [tabs, direction]);

  // Center active tab when it changes
  useEffect(() => {
    if (activeTabRef.current) {
      if (keyboardFocus.current === activeTab) {
        activeTabRef.current.focus({ preventScroll: true });
        keyboardFocus.current = null;
      }
      activeTabRef.current.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
        inline: "center",
        block: "nearest",
      });
    }
    const t = setTimeout(checkScroll, 250);
    return () => clearTimeout(t);
  }, [activeTab]);

  const scroll = (direction: "left" | "right") => {
    const el = scrollRef.current;
    if (!el) return;
    const amount = el.clientWidth * 0.7;
    el.scrollBy({
      left: (direction === "left" ? -amount : amount) * (rtl ? -1 : 1),
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  };

  const currentIndex = tabs.findIndex((t) => t.id === activeTab);

  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="relative group">
        {/* Left scroll button & gradient */}
        {canScrollLeft && (
          <>
            <div className="pointer-events-none absolute inset-y-0 start-0 w-12 bg-gradient-to-r rtl:bg-gradient-to-l from-card via-card/80 to-transparent z-10 rounded-s-2xl" />
            <button
              type="button"
              onClick={() => scroll("left")}
              aria-label={translateUi(rtl ? "Scroll right" : "Scroll left")}
              className="absolute start-1.5 top-1/2 -translate-y-1/2 z-20 size-7 rounded-xl bg-background/90 hover:bg-background border border-border/80 shadow-md text-foreground flex items-center justify-center transition-all cursor-pointer backdrop-blur-xs active:scale-95"
            >
              <ChevronLeft className="size-4 rtl:rotate-180" />
            </button>
          </>
        )}

        {/* Right scroll button & gradient */}
        {canScrollRight && (
          <>
            <div className="pointer-events-none absolute inset-y-0 end-0 w-12 bg-gradient-to-l rtl:bg-gradient-to-r from-card via-card/80 to-transparent z-10 rounded-e-2xl" />
            <button
              type="button"
              onClick={() => scroll("right")}
              aria-label={translateUi(rtl ? "Scroll left" : "Scroll right")}
              className="absolute end-1.5 top-1/2 -translate-y-1/2 z-20 size-7 rounded-xl bg-background/90 hover:bg-background border border-border/80 shadow-md text-foreground flex items-center justify-center transition-all cursor-pointer backdrop-blur-xs active:scale-95 animate-pulse sm:animate-none"
            >
              <ChevronRight className="size-4 rtl:rotate-180" />
            </button>
          </>
        )}

        {/* Horizontal scroll container */}
          <div
            role="tablist"
            aria-label={translateUi("Sections")}
          ref={scrollRef}
          className={cn(
            "flex overflow-x-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden scroll-smooth",
            plain
              ? "rounded-none border-0 bg-transparent p-0 shadow-none"
              : "rounded-2xl border border-border/80 bg-card/60 p-1.5 shadow-2xs backdrop-blur-sm",
          )}
        >
          <div className="flex items-center gap-1.5 min-w-max">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  role="tab"
                  aria-selected={isActive}
                  tabIndex={isActive ? 0 : -1}
                  onKeyDown={(event) => {
                    const current = tabs.findIndex((item) => item.id === tab.id);
                    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
                    const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : event.key === "ArrowRight" ? (current + (rtl ? -1 : 1) + tabs.length) % tabs.length : event.key === "ArrowLeft" ? (current + (rtl ? 1 : -1) + tabs.length) % tabs.length : -1;
                    if (next < 0) return;
                    event.preventDefault();
                    keyboardFocus.current = tabs[next]!.id;
                    onTabChange(tabs[next]!.id);
                  }}
                  key={tab.id}
                  ref={isActive ? activeTabRef : undefined}
                  type="button"
                  onClick={() => onTabChange(tab.id)}
                  className={cn(
                    "fp-tab-trigger flex items-center gap-2 px-3.5 sm:px-4 py-2 text-xs font-semibold transition-all duration-200 cursor-pointer select-none whitespace-nowrap active:scale-95",
                    plain ? "rounded-lg" : "rounded-xl",
                    isActive
                      ? "fp-selected-control shadow-xs"
                      : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"
                  )}
                >
                  {Icon && (
                    <Icon
                      className={cn(
                        "size-4 shrink-0",
                        isActive ? "text-selection-foreground" : "text-muted-foreground"
                      )}
                    />
                  )}
                  <span>{<T source={tab.label} />}</span>
                  {tab.badge && (
                    <span
                      aria-hidden="true"
                      className={cn(
                        "rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase",
                        isActive
                          ? "fp-selected-badge"
                          : "bg-muted text-muted-foreground"
                      )}
                    >
                      {<T source={tab.badge} />}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Mobile view swipe affordance indicator */}
      <div className="sm:hidden flex items-center justify-between px-2 pt-0.5 text-[11px] text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="font-medium text-foreground">{<T source={tabs[currentIndex]?.label ?? ""} />}</span>
          <span className="text-muted-foreground/50">•</span>
          <bdi
            dir="ltr"
            className="text-[10px] font-mono text-muted-foreground"
          >
            {currentIndex + 1} / {tabs.length}
          </bdi>
        </span>
        <div className="flex items-center gap-1">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className={cn(
                "h-1.5 rounded-full transition-all duration-200 cursor-pointer",
                activeTab === tab.id
                  ? "fp-selection-indicator w-5"
                  : "w-1.5 bg-muted-foreground/30 hover:bg-muted-foreground/50"
              )}
              aria-label={translateUi("Go to {tab}", { tab: translateUi(tab.label) })}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
