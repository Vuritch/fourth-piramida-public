"use client";
import { usePublicCatalog } from "@/lib/use-public-catalog";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, use, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { useLenis } from "lenis/react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BadgeCheck,
  CalendarCheck,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  FileText,
  Handshake,
  Headphones,
  Layers,
  Link2,
  LogIn,
  MapPin,
  Maximize2,
  Menu,
  Search,
  Share2,
  ShieldCheck,
  Sparkles,
  Ticket,
  Users,
  Wallet,
  X,
} from "lucide-react";

import { authClient } from "@/lib/auth-client";
import { BrandLogo } from "@/components/brand-logo";
import { TourGallery, TourLightbox, type TourGalleryPhoto } from "@/components/tour-gallery";
import { formatTourHours } from "@/lib/tour-hours";
import { PublicCoverImage } from "@/components/public-cover-image";
import { Skeleton } from "@/components/ui/skeleton";
import { Reveal, RevealGroup, useInViewReveal } from "@/components/reveal";
import { ThemeToggle } from "@/components/theme-toggle";
import { HeroVideo } from "@/components/hero-video";
import { PublicTripDialogController, type PublicTripDialogHandle } from "@/components/public-trip-dialog";
import { SpotlightCard, TiltCard } from "@/components/mouse-spotlight";
import {
  formatRate,
  TripGuideLanguages,
  publicPriceUnit,
  signInHref,
  tripUrl,
} from "@/components/public-trip-details";
import { localizedCode } from "@/components/localized-code";
import { LanguageSwitcher, T, useLocalization, useT } from "@/components/localization-provider";
import { AnimatedTabs } from "@/components/ui/animated-tabs";
import { BorderBeam } from "@/components/ui/border-beam";
import { cn } from "@/lib/utils";
import type { PublicCatalogPage, PublicTrip } from "@/lib/public-catalog";

/**
 * React may briefly retain an offscreen copy of the previous route during
 * streaming or client navigation. Prefer the visible copy so hash links never
 * scroll the hidden tree and duplicate ids cannot hijack navigation.
 */
function findVisibleSection(id: string): HTMLElement | null {
  const matches = document.querySelectorAll<HTMLElement>(`#${id}`);
  for (const element of matches) {
    if (!element.closest("[hidden]")) return element;
  }
  return null;
}

// Navy & gold palette
const gold = "bg-[#d4af37] text-[#0b1329] hover:bg-[#e6c55a]";

function useTripFormatters() {
  const { locale } = useLocalization();
  const translateUi = useT();
  const uiLocale = locale === "und" ? "en" : locale;
  return {
    price(trip: PublicTrip): string | null {
      if (!trip.fromPrice) return null;
      const amount = Number(trip.fromPrice.amount);
      return new Intl.NumberFormat(uiLocale, {
        style: "currency",
        currency: trip.fromPrice.currencyCode,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(amount);
    },
    unit(trip: PublicTrip): string {
      return trip.fromPrice ? translateUi("Adult") : "";
    },
    duration(trip: PublicTrip): string | null {
      if (!trip.durationMinutes) return null;
      const hours = trip.durationMinutes / 60;
      const count = new Intl.NumberFormat(uiLocale, { maximumFractionDigits: 1 }).format(hours);
      return hours === 1 ? translateUi("1 hour") : translateUi("{count} hours", { count });
    },
  };
}

/* ---------------------------------------------------------------- header */

export function PublicHeader({
  showLanguageSwitcher = true,
  showThemeToggle = true,
}: Readonly<{ showLanguageSwitcher?: boolean; showThemeToggle?: boolean }>) {
  const translateUi = useT();
  const pathname = usePathname();
  const lenis = useLenis();
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeSection, setActiveSection] = useState<string | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const progressRef = useRef<HTMLSpanElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  const links = [
    { href: "/explore#trips", label: translateUi("Trips") },
    { href: "/explore#destinations", label: translateUi("Destinations") },
    { href: "/explore#why-us", label: translateUi("Why partner with us") },
    { href: "/explore#how-it-works", label: translateUi("How it works") },
  ];

  const scrollToHash = useCallback(
    (hash: string) => {
      const targetEl = findVisibleSection(hash);
      if (!targetEl) return;

      if (lenis) {
        lenis.scrollTo(targetEl, {
          duration: 1.2,
          easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
        });
      } else {
        targetEl.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    },
    [lenis]
  );

  const handleNavClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    href: string
  ) => {
    const [targetPath, hash] = href.split("#");
    const isCurrentPage = pathname === (targetPath || "/explore");

    if (isCurrentPage && hash) {
      e.preventDefault();
      scrollToHash(hash);
      window.history.pushState(null, "", href);
      setActiveSection(hash);
      setMenuOpen(false);
    } else {
      setMenuOpen(false);
    }
  };

  // Compact the header once the page starts moving and expose a quiet reading
  // progress line. The visual update is transform-only so it never triggers
  // layout on scroll.
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      setScrolled(window.scrollY > 12);
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const progress = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      if (progressRef.current) {
        progressRef.current.style.transform = `scaleX(${progress})`;
      }
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };

    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  // Smooth scroll to target section if arriving at /explore with a hash in URL
  useEffect(() => {
    if (typeof window === "undefined" || pathname !== "/explore") return;
    const initialHash = window.location.hash.replace("#", "");
    if (!initialHash) return;

    const timer = setTimeout(() => {
      scrollToHash(initialHash);
      setActiveSection(initialHash);
    }, 150);

    return () => clearTimeout(timer);
  }, [pathname, scrollToHash]);

  // Handle browser back/forward buttons with hash
  useEffect(() => {
    if (pathname !== "/explore") return;

    const onHashChange = () => {
      const hash = window.location.hash.replace("#", "");
      if (hash) {
        scrollToHash(hash);
        setActiveSection(hash);
      }
    };

    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [pathname, scrollToHash]);

  // Track the section under the sticky header. A scroll-position check is more
  // reliable than IntersectionObserver entries here: sections that were already
  // intersecting do not emit a new entry when the next section enters, which can
  // leave the previous link highlighted after a long smooth scroll.
  useEffect(() => {
    if (pathname !== "/explore") {
      setActiveSection(null);
      return;
    }

    const sectionIds = ["trips", "destinations", "why-us", "how-it-works"];
    let frame = 0;

    const updateActiveSection = () => {
      frame = 0;
      if (window.scrollY < 200) {
        setActiveSection(null);
        return;
      }

      let current: string | null = null;
      for (const id of sectionIds) {
        const section = findVisibleSection(id);
        if (section && section.getBoundingClientRect().top <= 120) {
          current = id;
        }
      }
      setActiveSection(current);
    };

    const scheduleUpdate = () => {
      if (!frame) frame = window.requestAnimationFrame(updateActiveSection);
    };

    updateActiveSection();
    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", scheduleUpdate);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
    };
  }, [pathname]);

  return (
    <header
      data-scrolled={scrolled ? "true" : "false"}
      className={cn(
        "sticky top-0 z-40 border-b border-transparent bg-white/88 text-foreground backdrop-blur-xl transition-[background-color,border-color,box-shadow] duration-300 dark:bg-[#070c1a]/88 dark:text-white",
        scrolled &&
          "border-border/60 bg-white/96 shadow-[0_18px_45px_-38px_rgba(11,19,41,0.65)] dark:border-white/10 dark:bg-[#070c1a]/96"
      )}
    >
      <span
        ref={progressRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] origin-left scale-x-0 bg-gradient-to-r from-[#b8932a] via-[#d4af37] to-[#f3d982] rtl:origin-right"
      />
      <div className="mx-auto flex h-16 max-w-7xl xl:max-w-[88rem] 2xl:max-w-[94rem] items-center justify-between gap-4 px-4 sm:px-6 lg:h-20 lg:px-8">
        {/* Left: Brand Logo (xl:flex-1 ensures equal balance for center alignment) */}
        <div className="flex items-center min-w-0 xl:flex-1">
          <BrandLogo
            href="/explore"
            size="sm"
            variant="default"
            showStatus={false}
            portalName={translateUi("Partner Network")}
            onClick={(e) => {
              if (pathname === "/explore") {
                e.preventDefault();
                if (lenis) {
                  lenis.scrollTo(0, {
                    duration: 1.2,
                    easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
                  });
                } else {
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }
                window.history.pushState(null, "", "/explore");
                setActiveSection(null);
              }
            }}
          />
        </div>

        {/* Center: Clean, Minimalist Text Navigation with Footer-style Animated Underline */}
        <nav
          aria-label={translateUi("Main navigation")}
          className="hidden xl:flex items-center justify-center gap-6 2xl:gap-8"
        >
          {links.map((link) => {
            const isSectionLink = link.href.includes("#");
            const linkHash = isSectionLink ? link.href.split("#")[1] : null;
            const isActive =
              pathname === "/explore" && linkHash
                ? activeSection === linkHash
                : pathname === link.href;

            return (
              <Link
                key={link.href}
                href={link.href}
                onClick={(e) => handleNavClick(e, link.href)}
                aria-current={isActive ? "location" : undefined}
                className={cn(
                  "relative py-1 text-sm font-medium whitespace-nowrap transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37] focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                  "after:absolute after:inset-x-0 after:bottom-0 after:h-px after:origin-left after:transition-transform after:duration-300 rtl:after:origin-right",
                  isActive
                    ? "font-semibold text-[#8a6d1f] dark:text-[#f3d982] after:scale-x-100 after:bg-[#d4af37] dark:after:bg-[#f3d982]"
                    : "text-foreground/75 hover:text-[#8a6d1f] dark:text-white/75 dark:hover:text-[#f3d982] after:scale-x-0 after:bg-[#d4af37] dark:after:bg-[#f3d982] hover:after:scale-x-100"
                )}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>

        {/* Right: Actions & Controls (xl:flex-1 with justify-end) */}
        <div className="flex items-center justify-end gap-3 xl:flex-1">
          {showLanguageSwitcher && (
            <LanguageSwitcher
              compact
              triggerClassName="border border-transparent bg-transparent shadow-none rounded-full px-2.5 py-1.5 h-9 text-xs font-semibold text-foreground/75 hover:text-[#8a6d1f] dark:text-white/75 dark:hover:text-[#f3d982] hover:bg-black/5 dark:hover:bg-white/5 transition-all duration-200"
            />
          )}
          {showThemeToggle && (
            <ThemeToggle
              className="border border-transparent bg-transparent shadow-none rounded-full size-9 text-foreground/75 hover:text-[#8a6d1f] dark:text-white/75 dark:hover:text-[#f3d982] hover:bg-black/5 dark:hover:bg-white/5 transition-all duration-200"
            />
          )}
          <Link
            href="/login"
            className="relative hidden whitespace-nowrap py-1 text-sm font-medium text-foreground/75 transition-colors duration-200 hover:text-[#8a6d1f] dark:text-white/75 dark:hover:text-[#f3d982] sm:inline-flex after:absolute after:inset-x-0 after:bottom-0 after:h-px after:origin-left after:scale-x-0 after:bg-[#d4af37] dark:after:bg-[#f3d982] after:transition-transform after:duration-300 hover:after:scale-x-100 rtl:after:origin-right focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37]"
          >
            <T source={"Sign in"} />
          </Link>
          <Link
            href="/register"
            className={cn(
              "hidden whitespace-nowrap rounded-full px-4 py-2 text-sm font-bold uppercase tracking-wide transition-all duration-200 hover:scale-105 active:scale-95 shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0b1329] focus-visible:ring-offset-2 dark:focus-visible:ring-[#f3d982] dark:focus-visible:ring-offset-[#070c1a] md:inline-flex",
              gold
            )}
          >
            <T source={"Become a partner"} />
          </Link>
          <button
            ref={menuButtonRef}
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            aria-expanded={menuOpen}
            aria-controls="mobile-navigation"
            aria-label={menuOpen ? translateUi("Close menu") : translateUi("Open menu")}
            className="grid size-10 place-items-center rounded-full text-foreground/80 hover:text-[#6f5716] hover:bg-[#d4af37]/10 dark:text-white/80 dark:hover:text-[#f3d982] dark:hover:bg-[#d4af37]/15 transition-all duration-200 active:scale-95 xl:hidden cursor-pointer"
          >
            {menuOpen ? <X className="size-5" aria-hidden="true" /> : <Menu className="size-5" aria-hidden="true" />}
          </button>
        </div>
      </div>

      {menuOpen && (
        <nav
          id="mobile-navigation"
          aria-label={translateUi("Mobile navigation")}
          className="origin-top border-t border-border/40 bg-white/98 px-4 pb-5 pt-2 shadow-2xl dark:border-white/10 dark:bg-[#070c1a] motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-2 motion-safe:duration-200 xl:hidden"
        >
          {links.map((link) => {
            const isSectionLink = link.href.includes("#");
            const linkHash = isSectionLink ? link.href.split("#")[1] : null;
            const isActive =
              pathname === "/explore" && linkHash
                ? activeSection === linkHash
                : pathname === link.href;

            return (
              <Link
                key={link.href}
                href={link.href}
                onClick={(e) => handleNavClick(e, link.href)}
                aria-current={isActive ? "location" : undefined}
                className={cn(
                  "block rounded-xl px-3.5 py-3 text-base font-medium transition-all duration-200 cursor-pointer",
                  isActive
                    ? "font-semibold text-[#6f5716] bg-[#d4af37]/15 dark:text-[#f3d982] dark:bg-[#d4af37]/20"
                    : "text-foreground/80 hover:text-[#6f5716] hover:bg-[#d4af37]/10 dark:text-white/80 dark:hover:text-[#f3d982] dark:hover:bg-[#d4af37]/15"
                )}
              >
                {link.label}
              </Link>
            );
          })}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Link
              href="/login"
              className="rounded-full py-2.5 text-center text-sm font-semibold text-foreground/80 hover:text-[#6f5716] hover:bg-[#d4af37]/10 dark:text-white/80 dark:hover:text-[#f3d982] dark:hover:bg-[#d4af37]/15 transition-all duration-200"
            >
              <T source={"Sign in"} />
            </Link>
            <Link href="/register" className={cn("rounded-full py-2.5 text-center text-sm font-bold", gold)}>
              <T source={"Become a partner"} />
            </Link>
          </div>
        </nav>
      )}
    </header>
  );
}

/* ---------------------------------------------------------------- footer */

export function PublicFooter() {
  const translateUi = useT();
  const pathname = usePathname();
  const lenis = useLenis();
  const year = new Date().getFullYear();
  const columns = [
    {
      title: translateUi("Explore"),
      links: [
        { href: "/explore/trips", label: translateUi("All trips") },
        { href: "/explore#destinations", label: translateUi("Destinations") },
        { href: "/explore#how-it-works", label: translateUi("How it works") },
        { href: "/photo-credits", label: translateUi("Tour photo credits") },
      ],
    },
    {
      title: translateUi("Partners"),
      links: [
        { href: "/register", label: translateUi("Become a partner") },
        { href: "/login", label: translateUi("Sign in") },
        { href: "/forgot-password", label: translateUi("Reset your password") },
      ],
    },
  ];

  const scrollToTop = () => {
    if (lenis) {
      lenis.scrollTo(0, {
        duration: 1.2,
        easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      });
    } else {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  return (
    <footer className="relative overflow-hidden border-t border-[#d4af37]/35 bg-[#060a17] text-white transition-colors duration-200">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-64 bg-[radial-gradient(ellipse_at_50%_0%,rgba(212,175,55,0.12),transparent_65%)]"
      />
      <div className="relative mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid gap-10 md:grid-cols-[1.5fr_1fr_1fr] md:gap-12">
          {/* Brand Info */}
          <div className="space-y-4">
            <BrandLogo
              href="/explore"
              size="md"
              variant="on-dark"
              showStatus={false}
              portalName={translateUi("Partner Network")}
              onClick={(e) => {
                if (pathname === "/explore") {
                  e.preventDefault();
                  scrollToTop();
                  window.history.pushState(null, "", "/explore");
                }
              }}
            />
            <p className="max-w-sm text-xs sm:text-sm leading-relaxed text-white/70">
              <T source={"Guided tours and day trips across Egypt, created by our team and booked by travel businesses."} />
            </p>
          </div>

          {/* Navigation Columns - 2 columns side-by-side on mobile, direct columns on desktop */}
          <div className="grid grid-cols-2 gap-8 sm:gap-10 md:contents">
            {columns.map((column) => (
              <div key={column.title}>
                <h3 className="text-xs font-bold uppercase tracking-[0.2em] text-[#d4af37] rtl:tracking-normal">
                  {column.title}
                </h3>
                <ul className="mt-4 space-y-2.5">
                  {column.links.map((link) => (
                    <li key={link.href}>
                      <Link
                        href={link.href}
                        onClick={(e) => {
                          const [targetPath, hash] = link.href.split("#");
                          if (hash && pathname === (targetPath || "/explore")) {
                            e.preventDefault();
                            const targetEl = findVisibleSection(hash);
                            if (targetEl) {
                              if (lenis) {
                                lenis.scrollTo(targetEl, {
                                  duration: 1.2,
                                  easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
                                });
                              } else {
                                targetEl.scrollIntoView({ behavior: "smooth", block: "start" });
                              }
                              window.history.pushState(null, "", link.href);
                            }
                          }
                        }}
                        className="relative inline-block py-0.5 text-sm text-white/75 transition-colors after:absolute after:inset-x-0 after:bottom-0 after:h-px after:origin-left after:scale-x-0 after:bg-[#f3d982] after:transition-transform after:duration-300 hover:text-[#f3d982] hover:after:scale-x-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37] focus-visible:ring-offset-2 focus-visible:ring-offset-[#060a17] active:text-[#d4af37] rtl:after:origin-right"
                      >
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Modern Bottom Bar */}
      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-7xl flex-col-reverse items-center justify-between gap-4 px-4 py-5 text-xs text-white/65 sm:flex-row sm:px-6 lg:px-8">
          <p>
            <T source={"© {year} Fourth Piramida. All rights reserved."} values={{ year }} />
          </p>
          <div className="flex items-center gap-6">
            <span className="hidden text-[11px] text-white/60 sm:inline">
              <T source="Partner Network" />
            </span>
            <button
              type="button"
              onClick={scrollToTop}
              className="inline-flex items-center gap-1.5 rounded-full text-xs font-medium text-white/75 transition-colors hover:text-[#f3d982] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37] focus-visible:ring-offset-2 focus-visible:ring-offset-[#060a17] cursor-pointer active:scale-95"
            >
              <ArrowUp className="size-3.5 text-[#d4af37]" aria-hidden="true" />
              <T source="Back" />
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}

/* ---------------------------------------------------------------- trip card + row */

const publicTripHref = (trip: PublicTrip) => `/explore/trips/${encodeURIComponent(trip.code)}`;

function OpenTrip({
  trip,
  href,
  onOpen,
  className,
  children,
}: Readonly<{
  trip: PublicTrip;
  href: string;
  onOpen?: ((trip: PublicTrip, trigger: HTMLElement) => boolean) | undefined;
  className: string;
  children: ReactNode;
}>) {
  return (
    <Link href={href} prefetch={false} className={className} onClick={event => {
      if (!event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey &&
        !event.altKey && onOpen?.(trip, event.currentTarget)) event.preventDefault();
    }}>
      {children}
    </Link>
  );
}

function TripCard({
  trip,
  hrefFor = publicTripHref,
  onOpen,
}: Readonly<{
  trip: PublicTrip;
  hrefFor?: (trip: PublicTrip) => string;
  onOpen?: (trip: PublicTrip, trigger: HTMLElement) => boolean;
}>) {
  const translateUi = useT();
  const format = useTripFormatters();
  const href = hrefFor(trip);
  const price = format.price(trip);
  const duration = format.duration(trip);
  const [copied, setCopied] = useState(false);

  function copyLink(e: React.MouseEvent) {
    e.stopPropagation();
    e.preventDefault();
    const url = typeof window !== "undefined"
      ? `${window.location.origin}${tripUrl(trip)}`
      : tripUrl(trip);
    if (typeof navigator?.clipboard?.writeText === "function") {
      navigator.clipboard.writeText(url).catch(() => {});
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2500);
  }

  return (
    <TiltCard className="h-full">
      <SpotlightCard className="group relative flex h-full w-[18.5rem] shrink-0 snap-start flex-col overflow-hidden rounded-2xl border border-border/80 bg-card shadow-[0_16px_40px_-36px_rgba(11,19,41,0.55)] transition-all duration-300 ease-out hover:-translate-y-1 hover:border-[#d4af37]/70 hover:shadow-xl hover:shadow-[#d4af37]/15 focus-within:border-[#d4af37]/80 focus-within:shadow-xl sm:w-[20rem] lg:w-[21.5rem]">
        {/* 1-Click Copy Link Button placed over card cover with hover tooltip */}
        <div className="absolute end-3 top-3 z-20 group/cardcopy">
          <button
            type="button"
            onClick={copyLink}
            aria-label={translateUi("Copy link for {name}", { name: trip.name })}
            className="inline-flex size-9 items-center justify-center rounded-full border border-white/15 bg-black/60 text-white/90 shadow-xs backdrop-blur-md transition-all hover:bg-black/90 hover:text-[#f3d982] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37] focus-visible:ring-offset-2 focus-visible:ring-offset-[#070c1a] active:scale-90 cursor-pointer"
          >
            {copied ? (
              <Check className="size-4 text-emerald-400 stroke-[3]" />
            ) : (
              <Link2 className="size-4" />
            )}
          </button>
          <span className="sr-only" role="status" aria-live="polite">
            {copied ? translateUi("Link copied!") : ""}
          </span>
          <div className="pointer-events-none absolute end-0 top-full z-30 mt-1.5 hidden flex-col items-end group-hover/cardcopy:flex motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95 motion-safe:duration-150">
            <span className="whitespace-nowrap rounded-md border border-white/20 bg-[#070c1a]/95 px-2.5 py-1 text-[10px] font-semibold text-white shadow-xl backdrop-blur-md">
              {copied ? translateUi("Link copied!") : translateUi("Copy trip link")}
            </span>
          </div>
        </div>

        <OpenTrip
          trip={trip}
          href={href}
          onOpen={onOpen}
          className="relative block aspect-[16/10] w-full overflow-hidden bg-[#070c1a] text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#d4af37]"
        >
          {trip.coverImage && (
            <PublicCoverImage
              src={trip.coverImage.url}
              alt={trip.coverImage.altText || trip.name}
              sizes="(max-width: 639px) 296px, (max-width: 1023px) 320px, 344px"
              className="size-full object-cover transition-transform duration-700 ease-out group-hover:scale-110 group-data-[spot=on]:scale-110 group-focus-within:scale-105"
            />
          )}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent transition-opacity group-hover:opacity-95"
          />
          <span dir="auto" className="absolute start-3 top-3 inline-flex max-w-[calc(100%-4rem)] items-center truncate rounded-full border border-white/15 bg-black/60 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#f3d982] shadow-xs backdrop-blur-md rtl:tracking-normal">
            {trip.category.name}
          </span>
          <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-center justify-between gap-2 p-3 text-xs text-white">
            <span className="flex min-w-0 items-center gap-1.5 font-medium drop-shadow-sm">
              <MapPin className="size-3.5 shrink-0 text-[#d4af37]" aria-hidden="true" />
              <span dir="auto" className="truncate">{trip.serviceLocation}</span>
            </span>
            {duration && (
              <span className="inline-flex shrink-0 items-center gap-1 font-medium drop-shadow-sm">
                <Clock className="size-3.5 text-[#d4af37]" aria-hidden="true" />
                {duration}
              </span>
            )}
          </div>
        </OpenTrip>
        <div className="flex flex-1 flex-col p-5">
          <h3 dir="auto" className="line-clamp-2 text-lg font-bold leading-snug text-foreground transition-colors group-hover:text-[#6f5716] group-focus-within:text-[#6f5716] dark:group-hover:text-[#e6c55a] dark:group-focus-within:text-[#e6c55a]">
            <OpenTrip
              trip={trip}
              href={href}
              onOpen={onOpen}
              className="rounded-sm text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37] focus-visible:ring-offset-2 focus-visible:ring-offset-card"
            >
              {trip.name}
            </OpenTrip>
          </h3>
          {trip.shortDescription && (
            <p dir="auto" className="mt-2 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
              {trip.shortDescription}
            </p>
          )}
          <div className="mt-auto flex items-end justify-between gap-3 border-t border-border/60 pt-5 dark:border-white/10">
            <div>
              {!trip.hidePriceOnLanding && price ? (
                <>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    <T source={"From"} />
                  </p>
                  <p className="text-xl font-black tabular-nums text-foreground dark:text-[#e6c55a]">
                    <bdi dir="ltr">{price}</bdi>
                  </p>
                  <p className="text-[11px] font-medium text-muted-foreground">/ {publicPriceUnit(trip.fromPrice?.basis)}</p>
                </>
              ) : trip.hidePriceOnLanding ? null : (
                <p className="text-sm font-semibold text-muted-foreground">
                  <T source={"Price on request"} />
                </p>
              )}
            </div>
            <OpenTrip
              trip={trip}
              href={href}
              onOpen={onOpen}
              className="rounded-full bg-[#0b1329] px-4 py-2.5 text-xs font-bold uppercase tracking-wide text-white shadow-xs transition-all duration-200 hover:scale-105 hover:bg-[#13254d] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37] focus-visible:ring-offset-2 focus-visible:ring-offset-card active:scale-95 dark:bg-[#d4af37] dark:text-[#0b1329] dark:hover:bg-[#e6c55a] cursor-pointer"
            >
              <T source={"View trip"} />
            </OpenTrip>
          </div>
        </div>
      </SpotlightCard>
    </TiltCard>
  );
}

function useCarouselScroll(scroller: RefObject<HTMLDivElement | null>, itemCount: number, isRtl: boolean) {
  const [position, setPosition] = useState({ canGoBack: false, canGoForward: false });

  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const update = () => {
      const offset = isRtl ? -element.scrollLeft : element.scrollLeft;
      const canGoBack = offset > 2;
      const canGoForward = element.scrollWidth - element.clientWidth - offset > 2;
      setPosition(previous => previous.canGoBack === canGoBack && previous.canGoForward === canGoForward
        ? previous : { canGoBack, canGoForward });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    if (element.firstElementChild) observer.observe(element.firstElementChild);
    element.addEventListener("scroll", update, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener("scroll", update);
    };
  }, [scroller, itemCount, isRtl]);

  function scroll(forward: boolean) {
    const element = scroller.current;
    const firstCard = element?.firstElementChild;
    if (!element || !firstCard || !(forward ? position.canGoForward : position.canGoBack)) return;
    const gap = parseFloat(getComputedStyle(element).columnGap) || 0;
    const step = firstCard.getBoundingClientRect().width + gap;
    element.scrollBy({
      left: step * (forward ? 1 : -1) * (isRtl ? -1 : 1),
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }

  return { ...position, hasOverflow: position.canGoBack || position.canGoForward, scroll };
}

const carouselArrowClass = "hidden sm:grid absolute top-1/2 -translate-y-1/2 z-20 size-11 place-items-center rounded-full border border-border/80 bg-card/95 text-foreground shadow-xl backdrop-blur-md transition-colors duration-200 hover:bg-[#d4af37] hover:text-[#0b1329] hover:border-[#d4af37] dark:bg-[#070c1a]/95 dark:border-white/20 dark:text-white dark:hover:bg-[#d4af37] dark:hover:text-[#0b1329] cursor-pointer aria-disabled:opacity-40 aria-disabled:cursor-default aria-disabled:pointer-events-none";

export function TripRow({
  trips,
  label,
  hrefFor,
  onOpen,
}: Readonly<{
  trips: readonly PublicTrip[];
  label: string;
  hrefFor?: (trip: PublicTrip) => string;
  onOpen?: (trip: PublicTrip, trigger: HTMLElement) => boolean;
}>) {
  const translateUi = useT();
  const { direction } = useLocalization();
  const scroller = useRef<HTMLDivElement>(null);
  const { scroll, hasOverflow, canGoBack, canGoForward } = useCarouselScroll(scroller, trips.length, direction === "RTL");

  return (
    <div className="relative group/triprow">
      {/* Side Left Navigation Button (placed in gutter outside the cards) */}
      {hasOverflow && (
        <button
          type="button"
          onClick={() => scroll(false)}
          aria-label={translateUi("Previous trips")}
          aria-disabled={!canGoBack}
          className={carouselArrowClass + " -start-4 sm:-start-6 lg:-start-8 xl:-start-10"}
        >
          <ChevronLeft className="size-5 rtl:rotate-180" aria-hidden="true" />
        </button>
      )}

      <div
        ref={scroller}
        role="list"
        aria-label={label}
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === "ArrowRight") {
            event.preventDefault();
            scroll(direction === "RTL" ? false : true);
          } else if (event.key === "ArrowLeft") {
            event.preventDefault();
            scroll(direction === "RTL" ? true : false);
          }
        }}
        className="w-full flex snap-x snap-mandatory gap-5 overflow-x-auto scroll-smooth py-1 pb-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37]/70 focus-visible:ring-offset-4 focus-visible:ring-offset-background"
      >
        {trips.map((trip) => (
          <div role="listitem" key={trip.id} className="shrink-0">
            <TripCard trip={trip} {...(hrefFor ? { hrefFor } : {})} {...(onOpen ? { onOpen } : {})} />
          </div>
        ))}
      </div>

      {/* Side Right Navigation Button (placed in gutter outside the cards) */}
      {hasOverflow && (
        <button
          type="button"
          onClick={() => scroll(true)}
          aria-label={translateUi("Next trips")}
          aria-disabled={!canGoForward}
          className={carouselArrowClass + " -end-4 sm:-end-6 lg:-end-8 xl:-end-10"}
        >
          <ChevronRight className="size-5 rtl:rotate-180" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export function DestinationsSlider({
  destinations,
  onSelectPlace,
}: Readonly<{
  destinations: readonly { place: string; image: PublicTrip["coverImage"]; count: number }[];
  onSelectPlace: (place: string) => void;
}>) {
  const translateUi = useT();
  const { direction } = useLocalization();
  const { ref: scroller, revealed } = useInViewReveal<HTMLDivElement>();
  const { scroll, hasOverflow, canGoBack, canGoForward } = useCarouselScroll(scroller, destinations.length, direction === "RTL");

  return (
    <div className="relative group/destslider">
      {/* Side Left Navigation Button (placed in gutter outside the cards) */}
      {hasOverflow && (
        <button
          type="button"
          onClick={() => scroll(false)}
          aria-label={translateUi("Previous destinations")}
          aria-disabled={!canGoBack}
          className={carouselArrowClass + " -start-4 sm:-start-6 lg:-start-8 xl:-start-10"}
        >
          <ChevronLeft className="size-5 rtl:rotate-180" aria-hidden="true" />
        </button>
      )}

      {/* Horizontal Scroller with Large Responsive Destination Cards */}
      <div
        ref={scroller}
        role="list"
        aria-label={translateUi("Travel destinations")}
        data-reveal={revealed ? "in" : "out"}
        className="fp-reveal-group w-full flex snap-x snap-mandatory gap-6 overflow-x-auto scroll-smooth py-1 pb-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {destinations.map((destination) => (
          <div
            role="listitem"
            key={destination.place}
            className="w-[20rem] shrink-0 snap-start sm:w-[24rem] lg:w-[27rem]"
          >
            <TiltCard>
              <SpotlightCard
                className="group relative isolate aspect-[4/3] w-full overflow-hidden rounded-2xl border-white/10 text-start text-white shadow-[0_20px_50px_-40px_rgba(11,19,41,0.8)] transition-all duration-500 ease-out hover:shadow-2xl focus-within:ring-2 focus-within:ring-[#d4af37]"
                size={550}
              >
                <button
                  type="button"
                  onClick={() => onSelectPlace(destination.place)}
                  className="relative size-full text-start text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#d4af37] cursor-pointer"
                >
                  {destination.image && (
                    <PublicCoverImage
                      src={destination.image.url}
                      alt={destination.place}
                      sizes="(max-width: 639px) 320px, (max-width: 1023px) 384px, 432px"
                      className="absolute inset-0 -z-20 size-full object-cover transition-transform duration-700 ease-out group-hover:scale-110 group-data-[spot=on]:scale-110 group-focus-within:scale-105"
                    />
                  )}
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 -z-10 bg-gradient-to-t from-[#070c1a]/95 via-[#070c1a]/35 to-transparent transition-opacity duration-500 group-hover:opacity-95 group-data-[spot=on]:opacity-95"
                  />
                  <span className="absolute inset-x-0 bottom-0 p-6">
                    <span className="mb-2 block h-px w-10 bg-gradient-to-r from-[#d4af37] to-transparent" aria-hidden="true" />
                    <span dir="auto" className="block text-2xl font-extrabold uppercase tracking-tight drop-shadow-sm">
                      {destination.place}
                    </span>
                    <span className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-bold text-[#f3d982]">
                      {destination.count === 1 ? (
                        <T source={"1 trip available"} />
                      ) : (
                        <T source={"{count} trips available"} values={{ count: destination.count }} />
                      )}
                      <ArrowRight
                        className="size-3.5 transition-transform duration-300 group-hover:translate-x-1.5 group-data-[spot=on]:translate-x-1.5 rtl:rotate-180 rtl:group-hover:-translate-x-1.5 rtl:group-data-[spot=on]:-translate-x-1.5"
                        aria-hidden="true"
                      />
                    </span>
                  </span>
                </button>
              </SpotlightCard>
            </TiltCard>
          </div>
        ))}
      </div>

      {/* Side Right Navigation Button (placed in gutter outside the cards) */}
      {hasOverflow && (
        <button
          type="button"
          onClick={() => scroll(true)}
          aria-label={translateUi("Next destinations")}
          aria-disabled={!canGoForward}
          className={carouselArrowClass + " -end-4 sm:-end-6 lg:-end-8 xl:-end-10"}
        >
          <ChevronRight className="size-5 rtl:rotate-180" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

function SectionHeading({
  eyebrow,
  title,
  subtitle,
  action,
}: Readonly<{
  eyebrow: string;
  title: string;
  subtitle?: string;
  action?: ReactNode;
}>) {
  return (
    <Reveal className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="max-w-2xl">
        <p className="flex items-center gap-2.5 text-[11px] font-extrabold uppercase tracking-[0.26em] text-[#6f5716] dark:text-[#d4af37] rtl:tracking-normal">
          <span aria-hidden="true" className="h-px w-7 bg-gradient-to-r from-[#d4af37] to-transparent rtl:bg-gradient-to-l" />
          {eyebrow}
        </p>
        <h2 dir="auto" className="mt-3 text-balance text-3xl font-extrabold uppercase leading-[1.08] tracking-[-0.02em] text-foreground sm:text-4xl lg:text-[2.75rem] rtl:leading-[1.18] rtl:tracking-normal">
          {title}
        </h2>
        {subtitle && <p dir="auto" className="mt-3 max-w-2xl text-pretty text-sm leading-relaxed text-muted-foreground sm:text-base">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </Reveal>
  );
}

/* ---------------------------------------------------------------- category filter strip */

export function CategoryFilterStrip({
  categories,
  selectedCategory,
  onSelectCategory,
  query,
  onClearQuery,
}: Readonly<{
  categories: readonly PublicTrip["category"][];
  selectedCategory: string | null;
  onSelectCategory: (code: string | null) => void;
  query?: string | undefined;
  onClearQuery?: (() => void) | undefined;
}>) {
  const translateUi = useT();
  const { direction } = useLocalization();
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [canScrollStart, setCanScrollStart] = useState(false);
  const [canScrollEnd, setCanScrollEnd] = useState(false);

  const checkScroll = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;

    const { scrollLeft, scrollWidth, clientWidth } = el;
    const maxScroll = scrollWidth - clientWidth;

    if (maxScroll <= 4) {
      setCanScrollStart(false);
      setCanScrollEnd(false);
      return;
    }

    if (direction === "RTL") {
      const currentScroll = Math.abs(scrollLeft);
      setCanScrollStart(currentScroll > 4);
      setCanScrollEnd(currentScroll < maxScroll - 4);
    } else {
      setCanScrollStart(scrollLeft > 4);
      setCanScrollEnd(scrollLeft < maxScroll - 4);
    }
  }, [direction]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;

    checkScroll();
    el.addEventListener("scroll", checkScroll, { passive: true });
    window.addEventListener("resize", checkScroll);

    const observer = new ResizeObserver(checkScroll);
    observer.observe(el);

    return () => {
      el.removeEventListener("scroll", checkScroll);
      window.removeEventListener("resize", checkScroll);
      observer.disconnect();
    };
  }, [checkScroll, categories]);

  const scroll = (forward: boolean) => {
    const el = scrollerRef.current;
    if (!el) return;
    const step = Math.max(el.clientWidth * 0.5, 200) * (forward ? 1 : -1) * (direction === "RTL" ? -1 : 1);
    el.scrollBy({ left: step, behavior: "smooth" });
  };

  const handlePillClick = (code: string | null, e: React.MouseEvent<HTMLButtonElement>) => {
    onSelectCategory(code);
    const container = scrollerRef.current;
    const button = e.currentTarget;
    if (container && button) {
      const containerRect = container.getBoundingClientRect();
      const buttonRect = button.getBoundingClientRect();
      const offset = buttonRect.left + buttonRect.width / 2 - (containerRect.left + containerRect.width / 2);
      container.scrollBy({ left: offset, behavior: "smooth" });
    }
  };

  return (
    <div className="relative mb-8 flex flex-wrap items-center gap-2 max-w-full group/catstrip">
      <div className="relative flex items-center min-w-0 max-w-full">
        {/* Start Chevron & Gradient Mask */}
        {canScrollStart && (
          <div className="absolute start-0 z-10 flex h-full items-center pe-3 bg-gradient-to-r rtl:bg-gradient-to-l from-background via-background/90 to-transparent pointer-events-none">
            <button
              type="button"
              onClick={() => scroll(false)}
              aria-label={translateUi("Previous")}
              className="pointer-events-auto grid size-7 place-items-center rounded-full border border-border/80 bg-card text-foreground shadow-md backdrop-blur-md transition-all duration-200 hover:scale-110 active:scale-95 hover:bg-[#d4af37] hover:text-[#0b1329] hover:border-[#d4af37] dark:bg-[#070c1a] dark:border-white/20 dark:text-white dark:hover:bg-[#d4af37] dark:hover:text-[#0b1329] cursor-pointer"
            >
              <ChevronLeft className="size-3.5 rtl:rotate-180" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Scrollable Track */}
        <div
          ref={scrollerRef}
          role="group"
          aria-label={translateUi("Filter by category")}
          className="relative flex items-center gap-1 overflow-x-auto p-1.5 rounded-full bg-black/[0.04] dark:bg-white/[0.06] border border-border/50 dark:border-white/10 backdrop-blur-xs [scrollbar-width:none] [&::-webkit-scrollbar]:hidden max-w-full scroll-smooth"
        >
          <AnimatedTabs
            activeId={selectedCategory ?? "all"}
            className="flex items-center gap-1"
            gliderClassName=""
          >
            <button
              type="button"
              data-tab-id="all"
              onClick={(e) => handlePillClick(null, e)}
              aria-pressed={selectedCategory === null}
              className={cn(
                "inline-flex shrink-0 items-center rounded-full px-4 py-2 text-xs transition-colors duration-200 cursor-pointer whitespace-nowrap",
                selectedCategory === null
                  ? "text-[#f3d982] font-bold dark:text-[#0b1329]"
                  : "text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/10 font-medium"
              )}
            >
              <T source="All categories" />
            </button>
            {categories.map((item) => {
              const isSelected = selectedCategory === item.code;
              return (
                <button
                  key={item.code}
                  type="button"
                  data-tab-id={item.code}
                  onClick={(e) => handlePillClick(item.code, e)}
                  aria-pressed={isSelected}
                  className={cn(
                    "inline-flex shrink-0 items-center rounded-full px-4 py-2 text-xs transition-colors duration-200 cursor-pointer whitespace-nowrap",
                    isSelected
                      ? "text-[#f3d982] font-bold dark:text-[#0b1329]"
                      : "text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/10 font-medium"
                  )}
                >
                  {item.name}
                </button>
              );
            })}
          </AnimatedTabs>
        </div>

        {/* End Chevron & Gradient Mask */}
        {canScrollEnd && (
          <div className="absolute end-0 z-10 flex h-full items-center ps-3 bg-gradient-to-l rtl:bg-gradient-to-r from-background via-background/90 to-transparent pointer-events-none">
            <button
              type="button"
              onClick={() => scroll(true)}
              aria-label={translateUi("Next")}
              className="pointer-events-auto grid size-7 place-items-center rounded-full border border-border/80 bg-card text-foreground shadow-md backdrop-blur-md transition-all duration-200 hover:scale-110 active:scale-95 hover:bg-[#d4af37] hover:text-[#0b1329] hover:border-[#d4af37] dark:bg-[#070c1a] dark:border-white/20 dark:text-white dark:hover:bg-[#d4af37] dark:hover:text-[#0b1329] cursor-pointer"
            >
              <ChevronRight className="size-3.5 rtl:rotate-180" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {/* Query reset pill */}
      {query && onClearQuery && (
        <button
          type="button"
          onClick={onClearQuery}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-rose-300/80 bg-rose-50/80 px-3.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300 cursor-pointer transition-all"
        >
          <X className="size-3.5" aria-hidden="true" />
          <T source={"Clear search: {query}"} values={{ query }} />
        </button>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- landing page */

type LandingCatalog = Promise<{ page: PublicCatalogPage; error: string | null }>;

function LandingSubtitle() {
  return <T source="Browse every trip and its price. Become a partner to book for your clients with live availability." />;
}

function LandingPrice({ catalog }: { catalog: LandingCatalog }) {
  const { page } = use(catalog);
  const format = useTripFormatters();
  const price = page.cheapest ? format.price(page.cheapest) : null;
  return price
    ? <T source="Browse every trip and its price, from {price}. Become a partner to book for your clients with live availability."
        values={{ price: `\u2068${price}\u2069` }} />
    : <LandingSubtitle />;
}

function LandingTripCount({ catalog }: { catalog: LandingCatalog }) {
  const { page } = use(catalog);
  return <T source="Browse {count} trips" values={{ count: `\u2068${page.catalogTotal}\u2069` }} />;
}

function LandingMetric({ catalog, metric }: { catalog: LandingCatalog; metric: "trips" | "destinations" }) {
  const { page } = use(catalog);
  const { locale } = useLocalization();
  return <bdi>{new Intl.NumberFormat(locale === "und" ? "en" : locale).format(metric === "trips" ? page.catalogTotal : page.cities.length)}</bdi>;
}

function LandingTripRowSkeleton() {
  return (
    <div aria-hidden="true" className="flex gap-5 overflow-hidden">
      {[0, 1, 2, 3].map(index => (
        <div key={index} className="w-[18.5rem] shrink-0 overflow-hidden rounded-2xl border border-border/80 bg-card sm:w-[20rem] lg:w-[21.5rem]">
          <Skeleton className="aspect-[16/10] w-full rounded-none" />
          <div className="space-y-3 p-5">
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-3/4" />
            <Skeleton className="h-9 w-24" />
          </div>
        </div>
      ))}
    </div>
  );
}

function LandingCatalogLoading() {
  const t = useT();
  return (
    <section id="trips" className="scroll-mt-24 py-16 sm:py-24">
      <div className="mx-auto max-w-7xl px-5 sm:px-8 lg:px-12 xl:max-w-[88rem] 2xl:max-w-[94rem]">
        <SectionHeading eyebrow={t("Best sellers")} title={t("Trips your clients will love")} />
        <p className="sr-only" role="status"><T source="Loading trips…" /></p>
        <div aria-busy="true"><LandingTripRowSkeleton /></div>
      </div>
    </section>
  );
}

function LandingCatalogSections({ data }: { data: LandingCatalog }) {
  const { page, error } = use(data);
  const translateUi = useT();
  const { locale } = useLocalization();
  const lenis = useLenis();
  const [category, setCategory] = useState<string | null>(null);
  const [place, setPlace] = useState<string | null>(null);
  const tripDialog = useRef<PublicTripDialogHandle>(null);
  const catalog = usePublicCatalog(page, { category: category ?? "ALL", city: place ?? "", limit: "12" }, locale, error);
  const { items: trips, categories, cities } = catalog.page;
  const destinations = cities.map(city => ({ place: city.name, count: city.count, image: city.image }));
  const openTripDetails = useCallback((trip: PublicTrip, opener: HTMLElement) => {
    if (!tripDialog.current) return false;
    tripDialog.current.open(trip, opener);
    return true;
  }, []);

  return (
    <>
      <PublicTripDialogController ref={tripDialog} />
      {/* Featured Trips / Bestsellers */}
      <section id="trips" className="relative scroll-mt-24 py-16 sm:py-24">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-[radial-gradient(ellipse_at_50%_0%,rgba(212,175,55,0.08),transparent_65%)]"
        />
        <div className="relative mx-auto max-w-7xl px-5 sm:px-8 lg:px-12 xl:max-w-[88rem] xl:px-14 2xl:max-w-[94rem]">
          <SectionHeading
            eyebrow={translateUi("Best sellers")}
            title={translateUi("Trips your clients will love")}
            subtitle={translateUi("Every trip with live wholesale pricing. Sign in to request seats for Admin confirmation.")}
            action={
              <Link
                href={"/explore/trips?" + new URLSearchParams({ category: category ?? "ALL", city: place ?? "" }).toString()}
                className="group inline-flex items-center gap-2 rounded-full border border-[#d4af37]/45 bg-[#d4af37]/10 px-5 py-3 text-xs font-bold uppercase tracking-wider text-[#6f5716] shadow-xs transition-all duration-300 hover:-translate-y-0.5 hover:border-[#d4af37] hover:bg-[#d4af37] hover:text-[#0b1329] hover:shadow-lg hover:shadow-[#d4af37]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37] focus-visible:ring-offset-2 focus-visible:ring-offset-background active:translate-y-0 active:scale-95 dark:border-[#d4af37]/40 dark:bg-[#d4af37]/15 dark:text-[#f3d982] dark:hover:bg-[#d4af37] dark:hover:text-[#0b1329]"
              >
                <Compass className="size-4 text-[#6f5716] transition-transform duration-500 group-hover:rotate-45 group-hover:text-[#0b1329] dark:text-[#f3d982]" aria-hidden="true" />
                <span><T source="View all {count} trips" values={{ count: catalog.page.catalogTotal }} /></span>
                <ArrowRight className="size-3.5 transition-transform duration-300 group-hover:translate-x-1 rtl:rotate-180 rtl:group-hover:-translate-x-1" aria-hidden="true" />
              </Link>
            }
          />

          <CategoryFilterStrip
            categories={categories}
            selectedCategory={category}
            onSelectCategory={setCategory}
            query={place ?? undefined}
            onClearQuery={() => setPlace(null)}
          />

          <p className={catalog.busy ? "mb-2 text-xs text-muted-foreground" : "sr-only"} role="status">
            {catalog.busy ? <T source={trips.length ? "Updating trips…" : "Loading trips…"} />
              : !catalog.error && <T source="{count} trips available" values={{ count: catalog.page.total }} />}
          </p>

          {catalog.error && <p role="alert" className="text-sm text-destructive">{catalog.error}</p>}
          <div aria-busy={catalog.busy}>
            {trips.length > 0 ? (
              <TripRow trips={trips} label={translateUi("Trips")} onOpen={openTripDetails} />
            ) : catalog.busy ? <LandingTripRowSkeleton /> : !catalog.error && (
              <Reveal className="rounded-3xl border border-dashed border-border/80 p-12 text-center text-muted-foreground">
                <Compass className="mx-auto mb-3 size-10 stroke-[1.3] text-muted-foreground/60" />
                <p className="text-base font-semibold">
                  {catalog.page.catalogTotal === 0
                    ? translateUi("New trips are coming soon. Check back shortly.")
                    : translateUi("No trips match your search yet.")}
                </p>
                {place && (
                  <button
                    type="button"
                    onClick={() => {
                      setPlace(null);
                      setCategory(null);
                    }}
                    className="fp-primary-action mt-4 rounded-full px-5 py-2.5 text-xs font-bold transition-colors hover:bg-[#13254d] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37] focus-visible:ring-offset-2 focus-visible:ring-offset-background cursor-pointer"
                  >
                    <T source="Show all trips" />
                  </button>
                )}
              </Reveal>
            )}
          </div>
        </div>
      </section>

      {/* Curated Egyptian Destinations */}
      {destinations.length > 0 && (
        <section
          id="destinations"
          className="relative scroll-mt-24 border-y border-[#d4af37]/12 bg-[#f4efdd]/55 py-16 dark:border-white/8 dark:bg-white/[0.025] sm:py-24"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_90%_15%,rgba(212,175,55,0.09),transparent_55%)]"
          />
          <div className="relative mx-auto max-w-7xl px-5 sm:px-8 lg:px-12 xl:max-w-[88rem] xl:px-14 2xl:max-w-[94rem]">
            <SectionHeading
              eyebrow={translateUi("Travel destinations")}
              title={translateUi("Where to next?")}
              subtitle={translateUi("From the Giza plateau to the coral reefs of the Red Sea.")}
            />
            <Reveal delay={35}>
              <DestinationsSlider
                destinations={destinations}
                onSelectPlace={(selectedPlace) => {
                  setCategory(null);
                  setPlace(selectedPlace);
                  const targetEl = findVisibleSection("trips");
                  if (targetEl) {
                    if (lenis) {
                      lenis.scrollTo(targetEl, { duration: 1.2 });
                    } else {
                      targetEl.scrollIntoView({ block: "start" });
                    }
                  }
                }}
              />
            </Reveal>
          </div>
        </section>
      )}
    </>
  );
}

export function PublicLanding({ catalog }: Readonly<{ catalog: LandingCatalog }>) {
  const translateUi = useT();
  const lenis = useLenis();
  const scrollToTrips = useCallback(
    (event?: React.MouseEvent<HTMLAnchorElement>) => {
      event?.preventDefault();
      const target = findVisibleSection("trips");
      if (!target) return;
      if (lenis) {
        lenis.scrollTo(target, { duration: 1.2 });
      } else {
        target.scrollIntoView({ block: "start" });
      }
      window.history.replaceState(null, "", "#trips");
    },
    [lenis]
  );

  return (
    <div className="min-h-screen bg-background text-foreground">
      <a
        href="#landing-main"
        className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-[60] focus:rounded-full focus:bg-[#d4af37] focus:px-5 focus:py-3 focus:text-sm focus:font-bold focus:text-[#0b1329] focus:shadow-xl focus:outline-none"
      >
        <T source="Skip to content" />
      </a>
      <PublicHeader />


      <main id="landing-main">
        {/* Hero with a responsive poster and background video */}
        <section className="relative isolate flex min-h-[calc(100svh-4rem)] flex-col justify-center overflow-hidden bg-[#070c1a] text-white lg:min-h-[calc(100svh-5rem)]">
          <HeroVideo />
          <div
            aria-hidden="true"
            className="absolute inset-0 -z-10 bg-gradient-to-r from-[#070c1a]/95 via-[#070c1a]/80 to-[#070c1a]/25 rtl:bg-gradient-to-l"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 -z-10 bg-gradient-to-t from-[#070c1a] via-transparent to-[#070c1a]/35"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute end-0 top-1/4 -z-10 h-[34rem] w-2/5 bg-[radial-gradient(ellipse_at_right,rgba(212,175,55,0.13),transparent_70%)]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-20 start-0 -z-10 size-64 rounded-full border border-[#d4af37]/10"
          />

          <div className="relative mx-auto flex w-full max-w-7xl flex-1 flex-col justify-center px-4 pb-24 pt-14 sm:px-6 sm:pb-28 sm:pt-20 lg:px-8 lg:pb-32">
            <div className="max-w-[58rem]">
              <span className="inline-flex w-fit items-center gap-2 rounded-full border border-[#d4af37]/40 bg-[#d4af37]/15 px-3.5 py-1 text-xs font-bold uppercase tracking-wider text-[#f3d982]">
                <Compass className="size-3.5" aria-hidden="true" />
                <T source="B2B tours & experiences across Egypt" />
              </span>

              {/* Headline */}
              <h1 dir="auto" className="mt-6 max-w-4xl text-balance text-4xl font-black uppercase leading-[0.98] tracking-[-0.035em] sm:text-6xl lg:text-7xl rtl:leading-[1.18] rtl:tracking-normal">
                <span className="block overflow-hidden pb-1">
                  <span className="block">
                    <T source={"Egypt's best tours."} />
                  </span>
                </span>
                <span className="mt-1 block overflow-hidden pb-2 text-[#d4af37] drop-shadow-[0_10px_35px_rgba(212,175,55,0.16)]">
                  <span className="block">
                    <T source={"Ready for your clients."} />
                  </span>
                </span>
              </h1>

              {/* Subtitle */}
              <p className="mt-5 max-w-2xl text-pretty text-base leading-relaxed text-white/80 sm:text-lg">
                <Suspense fallback={<LandingSubtitle />}>
                  <LandingPrice catalog={catalog} />
                </Suspense>
              </p>

              {/* Conversion-first hero actions */}
              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
                <Link
                  href="/register"
                  className="fp-primary-action group inline-flex min-h-12 items-center justify-center gap-2.5 rounded-full px-6 py-3.5 text-sm font-bold uppercase tracking-[0.08em] shadow-[0_18px_45px_-18px_rgba(212,175,55,0.9)] transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_22px_50px_-18px_rgba(212,175,55,0.95)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3d982] focus-visible:ring-offset-2 focus-visible:ring-offset-[#070c1a] active:translate-y-0 active:scale-[0.98]"
                >
                  <T source={"Become a partner"} />
                  <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1 rtl:rotate-180 rtl:group-hover:-translate-x-1" aria-hidden="true" />
                </Link>
                <a
                  href="#trips"
                  onClick={scrollToTrips}
                  className="group inline-flex min-h-12 items-center justify-center gap-2.5 rounded-full border border-white/25 bg-white/8 px-6 py-3.5 text-sm font-bold uppercase tracking-[0.08em] text-white backdrop-blur-md transition-all duration-300 hover:border-[#d4af37]/60 hover:bg-white/14 hover:text-[#f3d982] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3d982] focus-visible:ring-offset-2 focus-visible:ring-offset-[#070c1a] active:scale-[0.98]"
                >
                  <Suspense fallback={<T source="All trips" />}>
                    <LandingTripCount catalog={catalog} />
                  </Suspense>
                  <ArrowDown className="size-4 transition-transform duration-300 group-hover:translate-y-0.5" aria-hidden="true" />
                </a>
              </div>

              {/* Quiet trust row */}
              <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-[10px] font-bold uppercase tracking-[0.15em] text-white/75 sm:text-[11px]">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="size-3.5 text-[#d4af37]" aria-hidden="true" />
                  <T source="Wholesale rates" />
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="size-3.5 text-[#d4af37]" aria-hidden="true" />
                  <T source="Live availability" />
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="size-3.5 text-[#d4af37]" aria-hidden="true" />
                  <T source="24/7 Cairo operations support" />
                </span>
              </div>

              {/* Key Catalog Stats */}
              <dl className="relative z-10 mt-8 flex max-w-lg flex-wrap items-center gap-x-10 gap-y-4 border-t border-white/15 pt-6 sm:gap-x-14">
                <div>
                  <dt className="text-[10px] font-bold uppercase tracking-[0.2em] text-white/55">
                    <T source={"Trips"} />
                  </dt>
                  <dd className="mt-1 inline-block text-2xl font-extrabold tabular-nums text-[#f3d982] sm:text-3xl">
                    <Suspense fallback={<span aria-hidden="true">–</span>}><LandingMetric catalog={catalog} metric="trips" /></Suspense>
                  </dd>
                </div>
                <div className="h-8 w-px bg-white/15" aria-hidden="true" />
                <div>
                  <dt className="text-[10px] font-bold uppercase tracking-[0.2em] text-white/55">
                    <T source={"Destinations"} />
                  </dt>
                  <dd className="mt-1 inline-block text-2xl font-extrabold tabular-nums text-[#f3d982] sm:text-3xl">
                    <Suspense fallback={<span aria-hidden="true">–</span>}><LandingMetric catalog={catalog} metric="destinations" /></Suspense>
                  </dd>
                </div>
              </dl>
            </div>
          </div>

          <div className="pointer-events-none absolute inset-x-0 bottom-5 z-10 hidden justify-center sm:flex">
            <a
              href="#trips"
              onClick={scrollToTrips}
              className="pointer-events-auto group inline-flex flex-col items-center gap-2 rounded-full text-[9px] font-bold uppercase tracking-[0.28em] text-white/65 transition-colors hover:text-[#f3d982] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3d982] focus-visible:ring-offset-4 focus-visible:ring-offset-[#070c1a]"
            >
              <span><T source="Scroll to explore" /></span>
              <span className="grid size-8 place-items-center rounded-full border border-white/15 bg-white/5 backdrop-blur-sm transition-colors group-hover:border-[#d4af37]/60 group-hover:bg-[#d4af37]/10">
                <ArrowDown className="size-3.5" aria-hidden="true" />
              </span>
            </a>
          </div>
        </section>

        <Suspense fallback={<LandingCatalogLoading />}>
          <LandingCatalogSections data={catalog} />
        </Suspense>

        {/* Why Partner With Us */}
        <section
          id="why-us"
          className="relative scroll-mt-24 overflow-hidden bg-[#f8f6f0] py-16 text-foreground dark:bg-[#070c1a] dark:text-white sm:py-24"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_15%_45%,rgba(212,175,55,0.10),transparent_55%)]"
          />
          <div className="relative mx-auto grid max-w-7xl gap-10 px-4 sm:px-6 lg:grid-cols-[0.92fr_1.08fr] lg:items-center lg:gap-16 lg:px-8">
            <Reveal>
              <p className="flex items-center gap-2.5 text-[11px] font-extrabold uppercase tracking-[0.26em] text-[#6f5716] dark:text-[#d4af37] rtl:tracking-normal">
                <span aria-hidden="true" className="h-px w-7 bg-gradient-to-r from-[#d4af37] to-transparent rtl:bg-gradient-to-l" />
                <T source={"Why partner with us"} />
              </p>
              <h2 dir="auto" className="mt-3 max-w-xl text-balance text-3xl font-extrabold uppercase leading-[1.05] tracking-[-0.025em] text-foreground sm:text-5xl dark:text-white rtl:leading-[1.18] rtl:tracking-normal">
                <T source={"Everything you need to sell Egypt"} />
              </h2>
              <p dir="auto" className="mt-4 max-w-lg text-pretty text-base leading-relaxed text-muted-foreground dark:text-white/75 sm:text-lg">
                <T source={"We plan and run every trip with guaranteed operations. You book directly for your clients."} />
              </p>
              <div className="mt-6 inline-flex items-center gap-2.5 rounded-full border border-[#d4af37]/25 bg-card/75 px-4 py-2 text-[11px] font-bold uppercase tracking-[0.12em] text-[#6f5716] shadow-xs backdrop-blur dark:border-white/10 dark:bg-white/5 dark:text-[#f3d982]">
                <Sparkles className="size-3.5 text-[#d4af37]" aria-hidden="true" />
                <T source="Built for travel businesses" />
              </div>
              <div className="mt-7">
                <Link
                  href="/register"
                  className={cn(
                    "group inline-flex min-h-12 items-center gap-2 rounded-full px-6 py-3.5 text-sm font-bold uppercase tracking-wide shadow-[0_16px_35px_-20px_rgba(212,175,55,0.9)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_20px_40px_-18px_rgba(212,175,55,0.8)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0b1329] focus-visible:ring-offset-2 focus-visible:ring-offset-background dark:focus-visible:ring-[#f3d982] dark:focus-visible:ring-offset-[#070c1a] active:translate-y-0 active:scale-[0.98]",
                    gold
                  )}
                >
                  <T source={"Become a partner"} />
                  <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1 rtl:rotate-180 rtl:group-hover:-translate-x-1" aria-hidden="true" />
                </Link>
              </div>
            </Reveal>

            <RevealGroup as="ul" className="grid gap-4 sm:grid-cols-2" stagger={35}>
              {[
                {
                  icon: BadgeCheck,
                  title: translateUi("Licensed local guides"),
                  text: translateUi("Egyptologists and certified expert guides on every tour time slot."),
                },
                {
                  icon: Ticket,
                  title: translateUi("Simple booking requests"),
                  text: translateUi("Check tour time slot availability and submit booking requests in one place."),
                },
                {
                  icon: CalendarCheck,
                  title: translateUi("One monthly statement"),
                  text: translateUi("All your company bookings consolidated in one clear US dollar statement."),
                },
                {
                  icon: Wallet,
                  title: translateUi("Accounts for your team"),
                  text: translateUi("Multi-user logins and dedicated 24/7 Cairo operations support."),
                },
              ].map(({ icon: Icon, title, text }) => (
                <li
                  key={title}
                  className="group relative flex items-start gap-4 overflow-hidden rounded-2xl border border-[#d4af37]/25 bg-card p-5 shadow-[0_16px_40px_-36px_rgba(11,19,41,0.5)] transition-all duration-300 ease-out hover:-translate-y-1 hover:border-[#d4af37]/60 hover:shadow-xl hover:shadow-[#d4af37]/10 dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/8 sm:block sm:p-6"
                >
                  <span className="relative grid size-11 shrink-0 place-items-center rounded-xl bg-[#d4af37]/15 text-[#6f5716] transition-all duration-300 group-hover:scale-110 group-hover:bg-[#d4af37]/28 group-hover:shadow-md dark:text-[#d4af37]">
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <div className="relative min-w-0 sm:mt-4">
                    <h3 className="text-base font-bold text-foreground transition-colors group-hover:text-[#6f5716] dark:text-white dark:group-hover:text-[#e6c55a]">
                      {title}
                    </h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground dark:text-white/70 sm:text-sm">
                      {text}
                    </p>
                  </div>
                </li>
              ))}
            </RevealGroup>
          </div>
        </section>

        {/* How It Works (3 Clear Visual Milestones) */}
        <section id="how-it-works" className="relative scroll-mt-24 bg-[#f4f0e5] py-16 dark:bg-[#0d1730] sm:py-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <SectionHeading
              eyebrow={translateUi("Simple 3-step workflow")}
              title={translateUi("How it works")}
              subtitle={translateUi("Start booking handcrafted Egypt experiences in three straightforward steps.")}
            />
            <RevealGroup as="ol" className="relative mt-10 grid gap-5 md:grid-cols-3 md:gap-6" stagger={35}>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute start-7 top-10 bottom-10 w-px bg-gradient-to-b from-[#d4af37] via-[#d4af37]/35 to-transparent md:hidden"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute start-[16.666%] end-[16.666%] top-7 hidden h-px bg-border/80 md:block"
              >
                <span className="fp-step-line block h-full bg-gradient-to-r from-[#d4af37] via-[#d4af37]/70 to-[#d4af37] rtl:bg-gradient-to-l" />
              </span>
              {[
                {
                  icon: Search,
                  step: "01",
                  title: translateUi("Explore Live Catalog"),
                  text: translateUi("Review verified tours, tour time slots, and transparent wholesale rates with no obligation."),
                },
                {
                  icon: Handshake,
                  step: "02",
                  title: translateUi("Clear Booking Confirmation"),
                  text: translateUi("Submit a booking request and receive a voucher after Admin confirms it."),
                },
                {
                  icon: ShieldCheck,
                  step: "03",
                  title: translateUi("Consolidated Settlement"),
                  text: translateUi("Reconcile all reservations effortlessly under one monthly US dollar company statement."),
                },
              ].map(({ icon: Icon, step, title, text }, index) => (
                <li
                  key={step}
                  className="group relative flex gap-4 md:block"
                  style={{ "--step-index": index } as CSSProperties}
                >
                  <span className="relative z-10 grid size-14 shrink-0 place-items-center rounded-2xl bg-[#0b1329] text-[#d4af37] shadow-[0_14px_30px_-20px_rgba(11,19,41,0.9)] ring-8 ring-[#f4f0e5] transition-all duration-300 group-hover:scale-105 group-hover:bg-[#d4af37] group-hover:text-[#0b1329] dark:bg-[#d4af37]/12 dark:text-[#d4af37] dark:ring-[#0d1730]">
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1 rounded-2xl border border-border/80 bg-card p-5 shadow-[0_18px_45px_-38px_rgba(11,19,41,0.55)] transition-all duration-300 ease-out group-hover:-translate-y-1 group-hover:border-[#d4af37]/50 group-hover:shadow-xl md:p-6">
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="text-lg font-bold leading-snug text-foreground transition-colors group-hover:text-[#6f5716] dark:group-hover:text-[#e6c55a]">
                        {title}
                      </h3>
                      <span
                        aria-hidden="true"
                        className="shrink-0 text-2xl font-black tabular-nums leading-none text-[#a3852d] transition-colors duration-300 group-hover:text-[#8b7325] dark:text-[#d4af37]/70 dark:group-hover:text-[#e6c55a]"
                      >
                        {step}
                      </span>
                    </div>
                    <p className="mt-2.5 text-xs leading-relaxed text-muted-foreground sm:text-sm">{text}</p>
                  </div>
                </li>
              ))}
            </RevealGroup>
          </div>
        </section>

        {/* Partner CTA Band */}
        <section className="relative isolate overflow-hidden bg-gradient-to-br from-[#b8932a] via-[#d4af37] to-[#e6c55a] text-[#0b1329]">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_15%_20%,rgba(255,255,255,0.28),transparent_36%),radial-gradient(circle_at_85%_80%,rgba(11,19,41,0.12),transparent_40%)]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -end-16 -top-20 size-72 rounded-full border border-[#0b1329]/10"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -end-4 top-1/2 hidden size-56 -translate-y-1/2 text-[#0b1329]/8 lg:block"
          >
            <Compass className="size-full stroke-[0.6]" />
          </div>
          <div className="relative mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
            <Reveal className="flex flex-col gap-8 md:flex-row md:items-end md:justify-between">
              <div className="max-w-2xl">
                <p className="text-[11px] font-extrabold uppercase tracking-[0.28em] text-[#0b1329]/65 rtl:tracking-normal">
                  <T source="Partner with us" />
                </p>
                <h2 dir="auto" className="mt-2 text-balance text-3xl font-black uppercase leading-[1.02] tracking-[-0.025em] sm:text-4xl lg:text-5xl rtl:leading-[1.18] rtl:tracking-normal">
                  <T source={"Ready to sell these trips?"} />
                </h2>
                <p dir="auto" className="mt-3 max-w-xl text-pretty text-sm font-semibold leading-relaxed text-[#0b1329]/80 sm:text-base">
                  <T source={"Become a partner to book these trips for your clients, or sign in if you already have an account."} />
                </p>
                <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-[10px] font-bold uppercase tracking-[0.14em] text-[#0b1329]/70 sm:text-[11px]">
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="size-3.5" aria-hidden="true" />
                    <T source="No setup fees" />
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Headphones className="size-3.5" aria-hidden="true" />
                    <T source="Dedicated support" />
                  </span>
                </div>
              </div>
              <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
                <Link
                  href="/register"
                  className="inline-flex min-h-12 items-center justify-center rounded-full bg-[#0b1329] px-6 py-3.5 text-center text-sm font-bold uppercase tracking-wide text-white shadow-[0_18px_40px_-18px_rgba(11,19,41,0.8)] transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#13254d] hover:shadow-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0b1329] focus-visible:ring-offset-2 focus-visible:ring-offset-[#d4af37] active:translate-y-0 active:scale-[0.98]"
                >
                  <T source={"Become a partner"} />
                </Link>
                <Link
                  href="/login"
                  className="inline-flex min-h-12 items-center justify-center rounded-full px-6 py-3.5 text-center text-sm font-bold uppercase tracking-wide text-[#0b1329] ring-2 ring-[#0b1329] transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#0b1329]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0b1329] focus-visible:ring-offset-2 focus-visible:ring-offset-[#d4af37] active:translate-y-0 active:scale-[0.98]"
                >
                  <T source={"Sign in"} />
                </Link>
              </div>
            </Reveal>
          </div>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}

/* ---------------------------------------------------------------- trip detail page */

export function PublicTripDetail({
  trip,
  related,
}: Readonly<{ trip: PublicTrip; related: ReactNode }>) {
  const translateUi = useT();
  const { locale, direction } = useLocalization();
  const { data: session } = authClient.useSession();
  const [copiedLink, setCopiedLink] = useState(false);
  const format = useTripFormatters();
  const price = format.price(trip);
  const duration = format.duration(trip);

  const role = (session?.user as { role?: string } | undefined)?.role;
  const isPartner = ["PARTNER_ADMIN", "PARTNER_STAFF"].includes(role ?? "");
  const isPlatformAdmin = ["PLATFORM_ADMIN", "PLATFORM_STAFF"].includes(role ?? "");
  const canonicalUrl = typeof window !== "undefined"
    ? `${window.location.origin}${tripUrl(trip)}`
    : tripUrl(trip);

  const displayPrices = useMemo(() => {
    if (!trip.prices || trip.prices.length === 0) return [];
    const hasAdult = trip.prices.some((p) => p.chargeUnit?.toUpperCase() === "ADULT");
    const filtered = trip.prices.filter((p) => {
      const u = p.chargeUnit?.toUpperCase() || "";
      if (hasAdult && u === "UNIT") return false;
      if (u.includes("VEHICLE") || u.includes("GROUP")) return false;
      return true;
    });
    const seen = new Set<string>();
    return filtered.filter((p) => {
      const key = p.chargeUnit?.toUpperCase() || "";
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [trip.prices]);

  function copyTripLink() {
    if (typeof navigator?.clipboard?.writeText === "function") {
      navigator.clipboard.writeText(canonicalUrl).catch(() => {});
    }
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 2500);
  }

  const sectionHeadingClass =
    "text-sm font-black uppercase tracking-[0.15em] text-foreground dark:text-white flex items-center gap-2";

  // Lightbox State
  const [lightbox, setLightbox] = useState<{ index: number; opener: HTMLElement | null } | null>(null);
  const photoButton = useRef<HTMLButtonElement>(null);

  // Combine cover image + gallery photos into a unified photo list for the lightbox modal
  const allPhotos = useMemo<TourGalleryPhoto[]>(() => {
    const list: TourGalleryPhoto[] = [];
    if (trip.coverImage?.url) {
      list.push({
        id: "cover-photo",
        url: trip.coverImage.url,
        altText: trip.coverImage.altText || trip.name,
        isCover: true,
      });
    }
    if (trip.gallery?.length) {
      for (const p of trip.gallery) {
        if (p.url !== trip.coverImage?.url) {
          list.push(p);
        }
      }
    }
    return list;
  }, [trip.coverImage, trip.name, trip.gallery]);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <PublicHeader />
      <main className="pb-20 lg:pb-0">
        {/* Banner with Cover Image */}
        <section
          className={cn(
            "relative isolate overflow-hidden text-white bg-[#070c1a] select-none",
            allPhotos.length > 0 && "cursor-pointer group/hero"
          )}
          onClick={allPhotos.length > 0 ? () => setLightbox({ index: 0, opener: photoButton.current }) : undefined}
        >
          {trip.coverImage && (
            <PublicCoverImage
              src={trip.coverImage.url}
              alt={trip.coverImage.altText || trip.name}
              sizes="100vw"
              priority
              className="absolute inset-0 -z-20 size-full object-cover transition-transform duration-700 group-hover/hero:scale-102"
            />
          )}
          <div
            aria-hidden="true"
            className="absolute inset-0 -z-10 bg-gradient-to-t from-[#070c1a] via-[#070c1a]/60 to-[#070c1a]/20"
          />
          <div className="mx-auto flex min-h-[26rem] max-w-7xl flex-col justify-end px-4 pb-12 pt-24 sm:px-6 lg:min-h-[32rem] lg:px-8">
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
              <Link
                href="/explore/trips"
                onClick={(e) => e.stopPropagation()}
                className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-white/80 hover:text-[#e6c55a] transition-colors"
              >
                <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
                <T source={"All trips"} />
              </Link>

              {/* Action Buttons: View photos pill + Share Trip Link */}
              <div className="flex items-center gap-2">
                {allPhotos.length > 0 && (
                  <button
                    ref={photoButton}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setLightbox({ index: 0, opener: e.currentTarget });
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-black/65 px-3.5 py-1.5 text-xs font-bold text-white shadow-md backdrop-blur-md border border-white/20 hover:bg-[#d4af37] hover:text-[#0b1329] hover:border-[#d4af37] active:scale-95 transition-all cursor-pointer select-none group/expand"
                    aria-label={translateUi("View tour photos")}
                  >
                    <Maximize2 className="size-3.5 group-hover/expand:scale-110 transition-transform" />
                    <span><T source="View tour photos" /></span>
                    {allPhotos.length > 1 && (
                      <span className="rounded-full bg-white/20 px-1.5 py-0.2 text-[10px] font-mono tabular-nums">
                        {allPhotos.length}
                      </span>
                    )}
                  </button>
                )}

                {/* Share Trip Link Button with Hover Tooltip */}
                <div className="relative group/topcopy" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    onClick={copyTripLink}
                    className="inline-flex items-center gap-1.5 rounded-full bg-black/65 px-3.5 py-1.5 text-xs font-bold text-white shadow-md backdrop-blur-md border border-white/20 hover:bg-black/85 hover:border-[#d4af37]/70 active:scale-95 transition-all cursor-pointer"
                    aria-label={translateUi("Copy shareable trip link")}
                  >
                    {copiedLink ? (
                      <>
                        <Check className="size-3.5 text-emerald-400 stroke-[3]" />
                        <span className="text-emerald-300 font-bold"><T source="Link Copied!" /></span>
                      </>
                    ) : (
                      <>
                        <Share2 className="size-3.5 text-[#f3d982]" />
                        <span><T source="Share Trip Link" /></span>
                      </>
                    )}
                  </button>
                  <div className="pointer-events-none absolute end-0 top-full mt-1.5 hidden group-hover/topcopy:flex flex-col items-end z-30 animate-in fade-in zoom-in-95 duration-150">
                    <span className="rounded-lg bg-[#070c1a]/95 px-3 py-1.5 text-[11px] font-medium text-white shadow-2xl border border-white/20 whitespace-nowrap backdrop-blur-md">
                      {copiedLink ? <T source="Link copied to clipboard!" /> : <T source="Copy shareable link to send to partners or clients" />}
                    </span>
                  </div>
                </div>
              </div>
            </div>
            <span className={cn("w-fit rounded-full px-3.5 py-1 text-xs font-bold uppercase tracking-wider", gold)}>
              {trip.category.name}
            </span>
            <h1 className="mt-4 max-w-4xl text-3xl font-black uppercase leading-tight tracking-tight sm:text-5xl lg:text-6xl">
              {trip.name}
            </h1>
            <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm font-medium text-white/90">
              {duration && (
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="size-4 text-[#d4af37]" aria-hidden="true" />
                  {duration}
                </span>
              )}
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="size-4 text-[#d4af37]" aria-hidden="true" />
                {trip.serviceLocation}
              </span>
            </div>
          </div>
        </section>


        {/* Details & Sticky Price Aside */}
        <section className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 lg:grid-cols-[minmax(0,1.65fr)_22rem] lg:px-8">
          {/* Master Unified Luxury Itinerary Dossier */}
          <div className="rounded-3xl border border-border/80 bg-card shadow-sm dark:border-white/10 dark:bg-[#070c1a] divide-y divide-border/70 dark:divide-white/10 overflow-hidden">
            {Boolean(trip.gallery?.length) && (
              <div className="p-6 sm:p-8 lg:p-10">
                <TourGallery
                  photos={trip.gallery}
                  tourName={trip.name}
                  onOpenLightbox={(galleryIndex, opener) => {
                    const index = allPhotos.findIndex(photo => photo.url === trip.gallery?.[galleryIndex]?.url);
                    setLightbox({ index: Math.max(0, index), opener });
                  }}
                />
              </div>
            )}
            {/* 1. Experience Overview & Story */}
            {trip.shortDescription && (
              <div className="p-6 sm:p-8 lg:p-10">
                <div className="flex items-center gap-2 mb-3">
                  <FileText className="size-4 text-[#6f5716] dark:text-[#d4af37]" />
                  <h3 className={sectionHeadingClass}><T source="Experience Overview" /></h3>
                </div>
                <p className="text-base sm:text-lg leading-relaxed text-foreground/85 whitespace-pre-line" dir={direction}>
                  {trip.shortDescription}
                </p>
              </div>
            )}

            <TripGuideLanguages trip={trip} headingClassName={sectionHeadingClass} className="p-6 sm:p-8 lg:p-10 space-y-3" />

            {/* 3. Trip Highlights */}
            {trip.highlights.length > 0 && (
              <div className="p-6 sm:p-8 lg:p-10">
                <div className="flex items-center gap-2 mb-5">
                  <Sparkles className="size-4 text-[#6f5716] dark:text-[#d4af37]" />
                  <h3 className={sectionHeadingClass}><T source={"Trip highlights"} /></h3>
                </div>
                <ul className="grid gap-3.5 sm:grid-cols-2" dir={direction}>
                  {trip.highlights.map((highlight) => (
                    <li
                      key={highlight}
                      className="flex items-start gap-3 rounded-2xl border border-border/60 bg-muted/25 p-4 text-sm leading-relaxed"
                    >
                      <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-[#d4af37]/20 text-[#6f5716] dark:text-[#f3d982]">
                        <Check className="size-3.5 stroke-[2.5]" aria-hidden="true" />
                      </span>
                      <span className="font-medium text-foreground">{highlight}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* 4. Included & Not Included */}
            {trip.included?.length > 0 || trip.notIncluded?.length > 0 ? (
              <div className="p-6 sm:p-8 lg:p-10">
                <div className="grid gap-6 sm:grid-cols-2">
                  {trip.included?.length > 0 && (
                    <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/5 p-6 dark:bg-emerald-500/10">
                      <h4 className="flex items-center gap-2 text-sm font-bold text-emerald-800 dark:text-emerald-300">
                        <Check className="size-4" aria-hidden="true" />
                        <T source="Included" />
                      </h4>
                      <ul className="mt-3.5 space-y-2.5 text-sm leading-6 text-foreground/85" dir={direction}>
                        {trip.included.map((item, index) => (
                          <li key={index} className="flex items-start gap-2.5">
                            <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-emerald-600 dark:bg-emerald-400" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {trip.notIncluded?.length > 0 && (
                    <div className="rounded-2xl border border-border/80 bg-muted/30 p-6 dark:bg-white/5">
                      <h4 className="flex items-center gap-2 text-sm font-bold text-muted-foreground">
                        <X className="size-4" aria-hidden="true" />
                        <T source="Not included" />
                      </h4>
                      <ul className="mt-3.5 space-y-2.5 text-sm leading-6 text-muted-foreground" dir={direction}>
                        {trip.notIncluded.map((item, index) => (
                          <li key={index} className="flex items-start gap-2.5">
                            <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-muted-foreground/60" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              /* Included Partner Specifications Fallback */
              <div className="p-6 sm:p-8 lg:p-10">
                <div className="flex items-center gap-2 mb-4">
                  <BadgeCheck className="size-4 text-[#6f5716] dark:text-[#d4af37]" />
                  <h3 className={sectionHeadingClass}><T source="Included With Partner Bookings" /></h3>
                </div>
                <ul className="space-y-3 text-sm text-foreground/85">
                  {[
                    translateUi("Licensed Egyptologist or expert local guide on all tour time slots"),
                    translateUi("Air-conditioned luxury ground transfer with professional driver"),
                    translateUi("Booking requests reviewed and confirmed by Admin"),
                    translateUi("Consolidated US dollar invoicing under your company account"),
                    translateUi("24/7 on-ground dispatch and passenger assistance"),
                  ].map((item, idx) => (
                    <li key={idx} className="flex items-center gap-3">
                      <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* 5. Options & Tailored Extras */}
            {trip.options && trip.options.length > 0 && (
              <div className="p-6 sm:p-8 lg:p-10 space-y-4">
                <div className="flex items-center gap-2">
                  <Layers className="size-4 text-[#6f5716] dark:text-[#d4af37]" />
                  <h3 className={sectionHeadingClass}><T source="Options & extras" /></h3>
                </div>
                <div className="space-y-3">
                  {trip.options.map((option) => (
                    <div
                      key={option.code}
                      className="rounded-2xl border border-border/70 p-4.5 bg-muted/20 dark:bg-white/5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-sm font-bold text-foreground">{translateUi(option.label)}</h4>
                        <span
                          className={cn(
                            "rounded-full px-2.5 py-0.5 text-xs font-bold uppercase",
                            option.isRequired
                              ? "bg-[#d4af37] text-[#0b1329]"
                              : "bg-muted text-muted-foreground"
                          )}
                        >
                          {translateUi(option.isRequired ? "Required" : "Optional")}
                        </span>
                      </div>
                      <ul className="mt-3 divide-y divide-border/60 text-sm dark:divide-white/10">
                        {option.choices.map((choice) => (
                          <li
                            key={choice.code}
                            className="flex flex-wrap items-center justify-between gap-2 py-2"
                          >
                            <span className="text-foreground/80">{translateUi(choice.label)}</span>
                            {(choice.isIncluded || (!trip.hidePriceOnLanding && choice.prices.length > 0)) && (
                              <span className="font-semibold text-foreground">
                                {choice.isIncluded
                                  ? translateUi("Included")
                                  : choice.prices.map((p) => formatRate(p.amount, p.currencyCode, locale) + " · " + localizedCode(p.unit, translateUi)).join(" / ")}
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 6. Pickup & Logistics */}
            {trip.pickupInformation && (
              <div className="p-6 sm:p-8 lg:p-10 space-y-2">
                <div className="flex items-center gap-2">
                  <MapPin className="size-4 text-[#6f5716] dark:text-[#d4af37]" />
                  <h3 className={sectionHeadingClass}><T source="Pickup information" /></h3>
                </div>
                <p className="whitespace-pre-line text-sm leading-relaxed text-foreground/85" dir={direction}>
                  {trip.pickupInformation}
                </p>
              </div>
            )}

            {/* 7. Cancellation & Guarantee Policy */}
            {trip.cancellationCopy && (
              <div className="p-6 sm:p-8 lg:p-10 space-y-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="size-4 text-[#6f5716] dark:text-[#d4af37]" />
                  <h3 className={sectionHeadingClass}><T source="Cancellation policy" /></h3>
                </div>
                <p className="whitespace-pre-line text-sm leading-relaxed text-foreground/85" dir={direction}>
                  {trip.cancellationCopy}
                </p>
              </div>
            )}
          </div>

          <aside className="relative overflow-hidden h-fit rounded-2xl border border-border/80 border-t-4 border-t-[#d4af37] bg-card p-6 text-foreground shadow-xl dark:border-white/15 dark:bg-card dark:text-foreground lg:sticky lg:top-28">
            <BorderBeam size={280} duration={8} borderWidth={1.5} colorFrom="#d4af37" colorTo="transparent" />
            <div className="relative z-10">
              {!trip.hidePriceOnLanding && (
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black uppercase tracking-[0.18em] text-[#6f5716] dark:text-[#d4af37]">
                    <T source="Wholesale Rate" />
                  </span>
                  <span className="rounded-full bg-[#d4af37]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#6f5716] dark:text-[#f3d982]">
                    <T source="B2B Pricing" />
                  </span>
                </div>
              )}

            {!trip.hidePriceOnLanding && price ? (
              <div className="mt-3 pb-4 border-b border-border/70 dark:border-white/10">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <T source={"From"} />
                </p>
                <p className="text-4xl font-black text-[#6f5716] dark:text-[#f3d982] tabular-nums mt-1">
                  {price}
                </p>
                <p className="text-xs font-medium text-muted-foreground mt-1">
                  / {publicPriceUnit(trip.fromPrice?.basis)}
                </p>
              </div>
            ) : trip.hidePriceOnLanding ? null : (
              <p className="mt-3 text-lg font-bold pb-4 border-b border-border/70 dark:border-white/10">
                <T source={"Price on request"} />
              </p>
            )}

            {/* Base Prices Breakdown */}
            {!trip.hidePriceOnLanding && displayPrices.length > 0 && (
              <div className="mt-3.5 space-y-2 border-b border-border/70 pb-3.5 dark:border-white/10">
                <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  <T source="Rates by traveler type" />
                </p>
                <dl className="divide-y divide-border/60 text-xs dark:divide-white/10">
                  {displayPrices.map((p, idx) => (
                    <div key={idx} className="flex items-center justify-between py-1.5">
                      <dt className="text-muted-foreground font-medium">
                        {localizedCode(p.chargeUnit === "UNIT" ? "ADULT" : p.chargeUnit, translateUi)}
                      </dt>
                      <dd className="font-bold tabular-nums text-[#6f5716] dark:text-[#f3d982]">
                        {formatRate(p.amount, p.currencyCode, locale)}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}

            <p className="mt-4 text-xs sm:text-sm leading-relaxed text-muted-foreground">
              <T source={"Request this trip for your clients with live availability, Admin confirmation, and wholesale net rates."} />
            </p>

            <div className="mt-6 space-y-2.5">
              {isPartner ? (
                <Link
                  href={`/partner/products?tour=${encodeURIComponent(trip.code)}`}
                  className={cn(
                    "flex items-center justify-center gap-2 rounded-xl py-3 text-center text-xs font-bold uppercase tracking-wider transition shadow-md hover:shadow-lg",
                    gold
                  )}
                >
                  <Sparkles className="size-4" />
                  <T source={"Book in Partner Portal"} />
                  <ArrowRight className="size-4 rtl:rotate-180" aria-hidden="true" />
                </Link>
              ) : isPlatformAdmin ? (
                <Link
                  href="/products"
                  className={cn(
                    "flex items-center justify-center gap-2 rounded-xl py-3 text-center text-xs font-bold uppercase tracking-wider transition shadow-md hover:shadow-lg",
                    gold
                  )}
                >
                  <Sparkles className="size-4" />
                  <T source={"Manage in Catalog"} />
                  <ArrowRight className="size-4 rtl:rotate-180" aria-hidden="true" />
                </Link>
              ) : (
                <Link
                  href={signInHref(trip)}
                  className={cn(
                    "flex items-center justify-center gap-2 rounded-xl py-3 text-center text-xs font-bold uppercase tracking-wider transition shadow-md hover:shadow-lg",
                    gold
                  )}
                >
                  <LogIn className="size-4" />
                  <T source={"Sign in to book"} />
                  <ArrowRight className="size-4 rtl:rotate-180" aria-hidden="true" />
                </Link>
              )}

              <button
                type="button"
                onClick={copyTripLink}
                className="w-full flex items-center justify-center gap-2 rounded-xl py-2.5 text-center text-xs font-bold uppercase tracking-wider border border-border bg-card text-foreground hover:bg-muted hover:border-[#d4af37] dark:border-white/20 dark:bg-white/5 dark:text-white dark:hover:bg-white/10 transition cursor-pointer"
              >
                {copiedLink ? (
                  <>
                    <Check className="size-4 text-emerald-600 stroke-[3]" />
                    <span className="text-emerald-700 dark:text-emerald-300 font-bold"><T source="Link Copied!" /></span>
                  </>
                ) : (
                  <>
                    <Link2 className="size-4 text-[#6f5716] dark:text-[#d4af37]" />
                    <span><T source="Copy Trip Link" /></span>
                  </>
                )}
              </button>

              {!session?.user && (
                <Link
                  href="/register"
                  className="block rounded-xl py-2 text-center text-xs font-semibold text-muted-foreground hover:text-foreground transition"
                >
                  <T source={"Become a partner"} />
                </Link>
              )}
            </div>

            <div className="mt-6 pt-4 border-t border-border/70 dark:border-white/10 space-y-2 text-[11px] font-medium text-muted-foreground dark:text-white/80">
              <div className="flex items-center gap-2">
                <CalendarCheck className="size-3.5 text-[#6f5716] dark:text-[#d4af37]" />
                <span><T source="Submit online and track Admin confirmation" /></span>
              </div>
              <div className="flex items-center gap-2">
                <Headphones className="size-3.5 text-[#6f5716] dark:text-[#d4af37]" />
                <span><T source="24/7 Cairo operations support" /></span>
              </div>
            </div>
            </div>

            {/* Booking Information Specifications Card */}
            {(trip.code || trip.bookingCutoffMinutes !== null || (trip.ageBands && trip.ageBands.length > 0)) && (
              <div className="mt-5 rounded-2xl border border-border/80 bg-card p-5 text-foreground shadow-sm dark:border-white/10 dark:bg-[#070c1a] space-y-3">
                <div className="flex items-center gap-2 border-b border-border/70 pb-3 dark:border-white/10">
                  <ShieldCheck className="size-4 text-[#6f5716] dark:text-[#d4af37]" />
                  <h4 className="text-xs font-black uppercase tracking-wider text-foreground dark:text-white">
                    <T source="Booking information" />
                  </h4>
                </div>
                <dl className="divide-y divide-border/60 text-xs dark:divide-white/10">
                  {trip.code && (
                    <div className="flex items-center justify-between py-2">
                      <dt className="text-muted-foreground font-medium"><T source="Tour code" /></dt>
                      <dd className="break-all font-mono text-xs font-bold text-foreground bg-muted px-2 py-0.5 rounded-md">{trip.code}</dd>
                    </div>
                  )}
                  {trip.bookingCutoffMinutes !== undefined && trip.bookingCutoffMinutes !== null && (
                    <div className="flex items-center justify-between py-2">
                      <dt className="text-muted-foreground font-medium"><T source="Booking cutoff" /></dt>
                      <dd className="font-semibold text-foreground">
                        <T
                          source="{hours} h before the tour time slot"
                          values={{ hours: formatTourHours(trip.bookingCutoffMinutes, locale) }}
                        />
                      </dd>
                    </div>
                  )}
                  {trip.ageBands && trip.ageBands.map((band) => (
                    <div key={band.code} className="flex items-center justify-between py-2">
                      <dt className="text-muted-foreground font-medium">{localizedCode(band.code, translateUi)}</dt>
                      <dd className="font-semibold text-foreground">
                        {band.maxAgeYears === null
                          ? translateUi("{age}+ years", { age: band.minAgeYears ?? 0 })
                          : translateUi("{min}–{max} years", { min: band.minAgeYears ?? 0, max: band.maxAgeYears })}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
          </aside>
        </section>

        {/* Mobile Sticky Booking Bar */}
        <div className="fixed bottom-0 inset-x-0 z-40 border-t border-border/80 bg-background/95 backdrop-blur-md px-4 py-3 shadow-[0_-8px_30px_rgba(0,0,0,0.12)] lg:hidden">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3">
            <div>
              {price ? (
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block leading-none">
                    <T source="From" />
                  </span>
                  <div className="flex items-baseline gap-1 mt-0.5">
                    <span className="text-lg font-black text-[#6f5716] dark:text-[#f3d982] tabular-nums leading-tight">
                      {price}
                    </span>
                    <span className="text-[10px] font-medium text-muted-foreground">
                      / {publicPriceUnit(trip.fromPrice?.basis)}
                    </span>
                  </div>
                </div>
              ) : (
                <span className="text-xs font-bold text-foreground">
                  <T source="Price on request" />
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={copyTripLink}
                className="flex items-center justify-center size-10 rounded-xl border border-border bg-card text-foreground hover:bg-muted hover:border-[#d4af37] transition cursor-pointer"
                aria-label={translateUi("Copy shareable trip link")}
              >
                {copiedLink ? (
                  <Check className="size-4 text-emerald-600 stroke-[3]" />
                ) : (
                  <Link2 className="size-4 text-[#6f5716] dark:text-[#d4af37]" />
                )}
              </button>

              {isPartner ? (
                <Link
                  href={`/partner/products?tour=${encodeURIComponent(trip.code)}`}
                  className={cn(
                    "flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold uppercase tracking-wider transition shadow-md",
                    gold
                  )}
                >
                  <Sparkles className="size-3.5" />
                  <T source={"Book in Partner Portal"} />
                </Link>
              ) : isPlatformAdmin ? (
                <Link
                  href="/products"
                  className={cn(
                    "flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold uppercase tracking-wider transition shadow-md",
                    gold
                  )}
                >
                  <Sparkles className="size-3.5" />
                  <T source={"Manage in Catalog"} />
                </Link>
              ) : (
                <Link
                  href={signInHref(trip)}
                  className={cn(
                    "flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold uppercase tracking-wider transition shadow-md",
                    gold
                  )}
                >
                  <LogIn className="size-3.5" />
                  <T source={"Sign in to book"} />
                </Link>
              )}
            </div>
          </div>
        </div>

        {related}
        {lightbox && (
          <TourLightbox
            photos={allPhotos}
            initialIndex={lightbox.index}
            opener={lightbox.opener}
            open
            onClose={() => setLightbox(null)}
            tourName={trip.name}
          />
        )}
      </main>
      <PublicFooter />
    </div>
  );
}

export function RelatedPublicTrips({ trips }: Readonly<{ trips: readonly PublicTrip[] }>) {
  const t = useT();
  if (!trips.length) return null;
  return (
    <section className="bg-muted/30 py-16">
      <div className="mx-auto max-w-7xl xl:max-w-[88rem] 2xl:max-w-[94rem] px-5 sm:px-8 lg:px-12 xl:px-14">
        <SectionHeading eyebrow={t("Keep exploring")} title={t("You might also like")} />
        <TripRow trips={trips} label={t("Related trips")} />
      </div>
    </section>
  );
}
