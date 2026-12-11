"use client";

import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronFirst, ChevronLeft, ChevronRight } from "lucide-react";
import { useT } from "@/components/localization-provider";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { cn } from "@/lib/utils";

/** Smoothly scrolls the window and any enclosing scrollable container to the top on page change. */
export function smoothScrollToTop(target?: HTMLElement | null) {
  if (typeof window === "undefined") return;

  // 1. Scroll target's closest scrollable parent (e.g. dialog body, overflow container)
  if (target && typeof target.closest === "function") {
    try {
      const scrollable = target.closest<HTMLElement>(
        '[data-slot="dialog-body"], .overflow-y-auto, [data-scroll-container]'
      );
      if (scrollable && scrollable.scrollHeight > scrollable.clientHeight) {
        scrollable.scrollTo({ top: 0, behavior: "smooth" });
      }
    } catch {
      // ignore
    }
  }

  // 2. Scroll main workspace container if present
  try {
    const mainEl = document.querySelector("main");
    if (mainEl && mainEl.scrollTop > 0 && typeof mainEl.scrollTo === "function") {
      mainEl.scrollTo({ top: 0, behavior: "smooth" });
    }
  } catch {
    // ignore
  }

  // 3. Scroll window / documentElement to top
  try {
    if (typeof window.scrollTo === "function") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  } catch {
    try {
      window.scrollTo(0, 0);
    } catch {
      // ignore
    }
  }

  try {
    if (document.scrollingElement && typeof document.scrollingElement.scrollTo === "function") {
      document.scrollingElement.scrollTo({ top: 0, behavior: "smooth" });
    }
  } catch {
    // ignore
  }
}

/** Scrolls to the start of the list a pagination bar belongs to (the nearest large block above it), not the page top. */
export function scrollToListStart(nav: HTMLElement | null) {
  if (typeof window === "undefined" || !nav) return;
  let list: Element | null = nav.previousElementSibling;
  while (list && list.getBoundingClientRect().height < 120) list = list.previousElementSibling;
  const target = (list ?? nav) as HTMLElement;
  // A list with its own scroll (e.g. the tour picker) starts the new page at its first item too.
  for (const element of [target, ...target.querySelectorAll<HTMLElement>("*")]) {
    if (element.scrollTop > 0 && element.scrollHeight > element.clientHeight) element.scrollTo({ top: 0, behavior: "smooth" });
  }
  const container = nav.closest<HTMLElement>('[data-slot="dialog-body"], .overflow-y-auto, [data-scroll-container]');
  if (container && container.scrollHeight > container.clientHeight) {
    const offset = target.getBoundingClientRect().top - container.getBoundingClientRect().top;
    container.scrollTo({ top: Math.max(0, container.scrollTop + offset - 12), behavior: "smooth" });
    return;
  }
  // Leave room for the sticky top bar so the table heading stays visible.
  const top = target.getBoundingClientRect().top + window.scrollY - 96;
  window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
}

/** Retains only cursor strings, never previously rendered rows. Filter changes restart at page one. */
export function useCursorPagination(queryKey: string, initialSize = 25) {
  const [state, setState] = useState({ key: queryKey, cursors: [null] as (string | null)[], index: 0, size: initialSize });
  const current = state.key === queryKey ? state : { ...state, key: queryKey, cursors: [null], index: 0 };
  if (state.key !== queryKey) setState(current);

  const previous = useCallback(() => {
    setState((value) => ({ ...value, index: Math.max(0, value.index - 1) }));
  }, []);

  const next = useCallback((cursor: string | null | undefined) => {
    if (!cursor) return;
    setState((value) => cursor === value.cursors[value.index] ? value : ({ ...value, cursors: [...value.cursors.slice(0, value.index + 1), cursor], index: value.index + 1 }));
  }, []);

  const setSize = useCallback((size: number) => {
    setState((value) => ({ ...value, size, cursors: [null], index: 0 }));
  }, []);

  const reset = useCallback((options?: { scroll?: boolean }) => {
    if (options?.scroll !== false) smoothScrollToTop();
    setState((value) => ({ ...value, cursors: [null], index: 0 }));
  }, []);

  const cursor = current.cursors[current.index] ?? null;
  const page = current.index + 1;
  return useMemo(() => ({ cursor, page, size: current.size, previous, next, setSize, reset }),
    [cursor, page, current.size, previous, next, setSize, reset]);
}

export function Pagination({ navigation, nextCursor, count, total, busy = false, countPending = false, label, pageSizes, embedded = false }: {
  navigation: ReturnType<typeof useCursorPagination>; nextCursor: string | null | undefined; count: number;
  total?: number | undefined; busy?: boolean; countPending?: boolean; label?: string; pageSizes?: readonly number[]; embedded?: boolean;
}) {
  const t = useT();
  const navRef = useRef<HTMLElement | null>(null);

  const handlePrevious = useCallback(() => {
    scrollToListStart(navRef.current);
    navigation.previous();
  }, [navigation]);

  const handleNext = useCallback(() => {
    scrollToListStart(navRef.current);
    navigation.next(nextCursor);
  }, [navigation, nextCursor]);

  const handleFirst = useCallback(() => {
    scrollToListStart(navRef.current);
    navigation.reset({ scroll: false });
  }, [navigation]);

  const handleSizeChange = useCallback((event: React.ChangeEvent<HTMLSelectElement>) => {
    scrollToListStart(navRef.current);
    navigation.setSize(Number(event.target.value));
  }, [navigation]);

  // Attach the bar to the list right above it: a card gets the bar as its footer, a loose list of cards gets one frame around it and the bar.
  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav || embedded) return;
    nav.style.marginTop = "";
    const navBox = nav.getBoundingClientRect();
    const spans = (box: DOMRect) => box.height > 0 && Math.abs(box.left - navBox.left) < 2 && Math.abs(box.width - navBox.width) < 2;
    const isCard = (element: HTMLElement) => {
      const style = getComputedStyle(element);
      return parseFloat(style.borderBottomWidth) > 0 && parseFloat(style.borderBottomLeftRadius) > 0;
    };
    // Look through plain wrappers that hold a single visible block; a stack of separate cards stays a loose list.
    let first = nav.previousElementSibling as HTMLElement | null;
    while (first && first.getBoundingClientRect().height === 0) first = first.previousElementSibling as HTMLElement | null;
    let above = first;
    while (above && spans(above.getBoundingClientRect()) && !isCard(above)) {
      const visible = [...above.children].filter((child): child is HTMLElement => child instanceof HTMLElement && child.getBoundingClientRect().height > 0);
      above = visible.length === 1 ? visible[0]! : null;
    }
    const box = above?.getBoundingClientRect();
    const card = above && box && spans(box) && box.bottom <= navBox.top + 1 && isCard(above) ? above : null;
    const firstBox = first?.getBoundingClientRect();
    const list = !card && first && firstBox && spans(firstBox) && firstBox.bottom <= navBox.top + 1 ? first : null;
    const target = card ?? list;
    nav.dataset["joined"] = card ? "card" : list ? "panel" : "list";
    if (!target) return;
    const marker = card ? "data-fp-pager-above" : "data-fp-pager-list";
    target.setAttribute(marker, "");
    // A search/filter card right above a framed list becomes the top of the same box.
    let head = list?.previousElementSibling as HTMLElement | null;
    while (head && head.getBoundingClientRect().height === 0) head = head.previousElementSibling as HTMLElement | null;
    if (!list || !head || !spans(head.getBoundingClientRect()) || !isCard(head)) head = null;
    if (list && head) {
      head.setAttribute("data-fp-pager-head", "");
      list.setAttribute("data-fp-pager-joined-top", "");
      list.style.marginTop = "";
      list.style.marginTop = `${parseFloat(getComputedStyle(list).marginTop) - (list.getBoundingClientRect().top - head.getBoundingClientRect().bottom)}px`;
    }
    nav.style.marginTop = `${parseFloat(getComputedStyle(nav).marginTop) - (nav.getBoundingClientRect().top - target.getBoundingClientRect().bottom)}px`;
    return () => {
      target.removeAttribute(marker);
      if (list && head) {
        head.removeAttribute("data-fp-pager-head");
        list.removeAttribute("data-fp-pager-joined-top");
        list.style.marginTop = "";
      }
    };
  });

  const pageButton = "h-9 min-w-9 gap-1.5 rounded-xl border border-border/80 bg-background/80 px-3 text-xs font-semibold text-foreground shadow-2xs transition-all hover:border-border hover:bg-muted active:scale-[0.98] disabled:opacity-35 disabled:pointer-events-none cursor-pointer @2xl:min-w-24";

  return (
    <nav
      ref={navRef}
      aria-label={label ?? t("Pagination")}
      className={cn("@container relative min-w-0 px-4 py-3 transition-all sm:px-5", embedded ? "bg-transparent" : "rounded-2xl border border-border/70 bg-card/90 shadow-2xs backdrop-blur-sm data-[joined=card]:rounded-t-none data-[joined=card]:border-t-0 data-[joined=panel]:rounded-t-none data-[joined=panel]:border-t-0 data-[joined=list]:border-transparent data-[joined=list]:bg-transparent data-[joined=list]:px-1 data-[joined=list]:py-2 data-[joined=list]:shadow-none data-[joined=list]:backdrop-blur-none")}
    >
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] @min-[320px]:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 @md:gap-4">
        {/* Range */}
        <div className="flex min-w-0 items-center gap-2">
          <span className={cn("size-1.5 shrink-0 rounded-full bg-primary/70", busy && "motion-safe:animate-pulse")} aria-hidden="true" />
          <span
            role="status"
            className="min-w-0 truncate text-xs font-semibold text-muted-foreground tabular-nums"
          >
            <bdi dir="auto">
              {countPending ? <span className="inline-block h-3 w-16 rounded bg-muted" aria-hidden="true" /> : total === undefined
                ? t("Page {number}", { number: navigation.page })
                : t("{start}–{end} of {total}", {
                    // Keep the numeric range intact inside RTL translations.
                    start: count
                      ? `\u2066${(navigation.page - 1) * navigation.size + 1}`
                      : "\u20660",
                    end: count
                      ? `${(navigation.page - 1) * navigation.size + count}\u2069`
                      : "0\u2069",
                    total,
                  })}
            </bdi>
          </span>
        </div>

        {/* Page controls (symmetrical, modern buttons and pill) */}
        <div className="order-3 col-span-2 flex shrink-0 items-center justify-center gap-1.5 @min-[320px]:order-2 @min-[320px]:col-span-1">
          {navigation.page > 1 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={handleFirst}
              className="hidden h-9 rounded-xl px-2.5 text-xs font-semibold text-muted-foreground hover:bg-muted/80 hover:text-foreground transition-all cursor-pointer @md:inline-flex"
            >
              <ChevronFirst className="size-4 rtl:rotate-180" aria-hidden="true" />
              <span className="sr-only @2xl:not-sr-only">{t("First")}</span>
            </Button>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy || navigation.page === 1}
            onClick={handlePrevious}
            className={pageButton}
          >
            <ChevronLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
            <span className="sr-only @2xl:not-sr-only">{t("Previous")}</span>
          </Button>

          <span
            className="flex h-9 min-w-9 items-center justify-center rounded-xl border border-border/80 bg-background/90 px-3 text-xs font-black tabular-nums text-foreground shadow-2xs select-none"
            aria-label={t("Page {number}", { number: navigation.page })}
          >
            {navigation.page}
          </span>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy || !nextCursor}
            onClick={handleNext}
            className={pageButton}
          >
            <span className="sr-only @2xl:not-sr-only">{t("Next")}</span>
            <ChevronRight className="size-4 rtl:rotate-180" aria-hidden="true" />
          </Button>
        </div>

        {/* Rows per page */}
        <label
          className="order-2 flex shrink-0 items-center gap-2 justify-self-end @min-[320px]:order-3"
          title={t("Rows per page")}
        >
          <span className="sr-only text-[11px] font-semibold uppercase tracking-wider text-muted-foreground @2xl:not-sr-only">
            {t("Rows per page")}
          </span>
          <Select
            value={navigation.size}
            disabled={busy}
            className="h-9 w-16 rounded-xl @md:w-20 border-border/80 bg-background/90 px-2.5 text-xs font-semibold shadow-2xs transition-all hover:border-primary/50 focus:ring-1 focus:ring-primary cursor-pointer"
            onChange={handleSizeChange}
          >
            {[...new Set(pageSizes ?? [12, 25, 50, 100, navigation.size])]
              .sort((a, b) => a - b)
              .map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
          </Select>
        </label>
      </div>
    </nav>
  );
}
