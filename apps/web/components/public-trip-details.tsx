"use client";

import { useId, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, Check, Compass, Languages, Link2, LogIn } from "lucide-react";

import { authClient } from "@/lib/auth-client";
import { T, useLocalization, useT } from "@/components/localization-provider";
import { localizedCode } from "@/components/localized-code";
import { EditorDialog } from "@/components/editor-dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { PublicTrip } from "@/lib/public-catalog";
import styles from "./partner-product-catalog.module.css";
import { PublicCoverImage } from "./public-cover-image";
import { Skeleton } from "./ui/skeleton";

export function publicPriceUnit(basis?: string) {
  switch (basis) {
    case "VEHICLE":
      return <T source="Vehicle" />;
    case "GROUP":
      return <T source="Group" />;
    case "BOOKING":
      return <T source="Booking" />;
    default:
      return <T source="Adult" />;
  }
}

/* Format rate safely with currency and locale */
export function formatRate(amount: string, currency: string, locale: string) {
  try {
    return new Intl.NumberFormat(locale === "und" ? "en" : locale, {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(Number(amount));
  } catch {
    return amount + " " + currency;
  }
}

function languageDisplayName(code: string, locale: string) {
  try {
    return new Intl.DisplayNames([locale === "und" ? "en" : locale], { type: "language" }).of(code) ?? code.toUpperCase();
  } catch {
    return code.toUpperCase();
  }
}

export function TripGuideLanguages({ trip, className, headingClassName }: Readonly<{
  trip: Pick<PublicTrip, "guestLanguageCodes" | "guideLanguageMode">;
  className: string;
  headingClassName: string;
}>) {
  const headingId = useId();
  const { locale, t } = useLocalization();
  const languages = trip.guestLanguageCodes ?? [];
  const hasLanguages = languages.length > 0;
  const mode = hasLanguages && trip.guideLanguageMode !== "NONE" ? trip.guideLanguageMode : null;

  return (
    <section aria-labelledby={headingId} className={className}>
      <div className="flex items-center gap-2">
        <Languages aria-hidden="true" className="size-4 text-[#6f5716] dark:text-[#d4af37]" />
        <h3 id={headingId} className={headingClassName}><T source="Guide Languages & Service" /></h3>
      </div>
      {hasLanguages && (
        <p className="text-xs text-muted-foreground">
          <T source="Guided experiences are available in the following verified language tracks:" />
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {languages.map(code => (
          <span key={code} className="inline-flex items-center gap-1.5 rounded-full border border-[#d4af37]/35 bg-[#d4af37]/10 px-3 py-1 text-xs font-bold text-[#6f5716] dark:bg-[#d4af37]/15 dark:text-[#f3d982]">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-[#d4af37]" />
            {languageDisplayName(code, locale)} ({code.toUpperCase()})
          </span>
        ))}
        {(mode || !hasLanguages) && (
          <span className="inline-flex items-center gap-1 rounded-full border border-border/80 bg-muted px-2.5 py-1 text-xs font-semibold text-muted-foreground">
            {mode ? localizedCode(mode, t) : <T source="None" />}
          </span>
        )}
      </div>
    </section>
  );
}

export function TripCover({
  trip,
  eager = false,
  className,
  detail = false,
  list = false,
}: Readonly<{
  trip: Pick<PublicTrip, "name" | "coverImage">;
  eager?: boolean;
  className?: string;
  detail?: boolean;
  list?: boolean;
}>) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const cover = trip.coverImage;
  const sizes = detail
    ? "(max-width: 639px) calc(100vw - 4rem), (max-width: 1023px) calc(100vw - 5rem), 960px"
    : list
      ? "(max-width: 639px) calc(100vw - 2rem), (max-width: 767px) calc(100vw - 3rem), 320px"
      : "(max-width: 639px) calc(100vw - 2rem), (max-width: 1023px) calc(50vw - 2.25rem), (max-width: 1279px) calc(33.33vw - 2.33rem), 390px";
  return (
    <div className={cn(styles["cover"], className)}>
      {cover && failedUrl !== cover.url ? (
        <PublicCoverImage
          src={cover.url}
          alt={cover.altText || trip.name}
          priority={eager}
          fade={false}
          sizes={sizes}
          onError={() => setFailedUrl(cover.url)}
          className={styles["coverImage"]}
        />
      ) : (
        <div className={styles["coverFallback"]} aria-hidden="true">
          <Compass className="size-12 stroke-[1]" />
        </div>
      )}
    </div>
  );
}

// Canonical URL for sharing any trip
export const tripUrl = (trip: PublicTrip) => `/explore/trips/${encodeURIComponent(trip.code)}`;

// Booking requires a partner account; redirect directly to partner tour modal after sign-in.
export const signInHref = (trip: PublicTrip) =>
  `/login?redirect=${encodeURIComponent(`/partner/products?tour=${encodeURIComponent(trip.code)}`)}`;

export type TripDetailsBody = typeof import("./public-trip-dialog-body").TripDetails;
let detailsModule: Promise<TripDetailsBody> | undefined;

export function loadTripDetails() {
  return detailsModule ??= import("./public-trip-dialog-body").then(module => module.TripDetails).catch(error => {
    detailsModule = undefined;
    throw error;
  });
}

export function TripDetailsDialog({ trip, Body, loadingTitle, pending, opener, onClose, children }: Readonly<{
  trip: PublicTrip | null;
  Body: TripDetailsBody | null;
  loadingTitle: string;
  pending: boolean;
  opener: HTMLElement | null;
  onClose: () => void;
  children: ReactNode;
}>) {
  const t = useT();
  const { data: session } = authClient.useSession();
  const role = (session?.user as { role?: string } | undefined)?.role;
  const isPartner = ["PARTNER_ADMIN", "PARTNER_STAFF"].includes(role ?? "");
  const isPlatformAdmin = ["PLATFORM_ADMIN", "PLATFORM_STAFF"].includes(role ?? "");
  const [copiedLink, setCopiedLink] = useState(false);

  function copyTripLink() {
    if (!trip) return;
    const canonicalUrl = `${window.location.origin}/explore/trips/${encodeURIComponent(trip.code)}`;
    if (typeof navigator?.clipboard?.writeText === "function") {
      navigator.clipboard.writeText(canonicalUrl).catch(() => {});
    }
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 2500);
  }

  return (
    <EditorDialog
      closeOnBackdrop
      plain
      bodyFocusable
      wide
      closePosition="end"
      overlayClassName="backdrop-blur-none sm:backdrop-blur-sm motion-reduce:animate-none"
      contentClassName={cn(
        styles["detailsDialog"],
        "h-[min(90vh,calc(100dvh-2rem))] max-w-5xl border-border bg-background shadow-2xl dark:border-white/15 dark:bg-[#070c1a] max-sm:data-[state=open]:zoom-in-100 max-sm:data-[state=closed]:zoom-out-100 motion-reduce:animate-none"
      )}
      title={trip ? (
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
          <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-[#d4af37]/15 px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider text-[#6f5716] dark:text-[#f3d982] shrink-0">
            <Compass className="size-3 text-[#d4af37]" aria-hidden="true" />
            {trip.category.name}
          </span>
          <span className="text-muted-foreground/40 hidden sm:inline" aria-hidden="true">•</span>
          <span className="text-xs sm:text-sm font-bold text-foreground truncate min-w-0">
            {trip.name}
          </span>
        </div>
      ) : loadingTitle}
      description={t("Review complete tour details, itinerary highlights, and wholesale partner rates.")}
      descriptionVisuallyHidden
      headerAction={trip ? (
        <div className="relative group/modalcopy shrink-0">
          <button
            type="button"
            onClick={copyTripLink}
            className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-muted/60 px-3 py-1.5 text-xs font-semibold text-foreground shadow-2xs hover:bg-[#d4af37] hover:text-[#0b1329] hover:border-[#d4af37] active:scale-95 transition-all cursor-pointer dark:bg-white/10 dark:hover:bg-[#d4af37] dark:hover:text-[#0b1329] dark:border-white/15"
            aria-label={t("Copy shareable trip link")}
          >
            {copiedLink ? (
              <>
                <Check className="size-3.5 text-emerald-700 dark:text-emerald-400 stroke-[3]" />
                <span className="font-bold text-emerald-700 dark:text-emerald-300"><T source="Link Copied!" /></span>
              </>
            ) : (
              <>
                <Link2 className="size-3.5 text-[#6f5716] dark:text-[#d4af37]" />
                <span className="hidden sm:inline font-semibold"><T source="Copy Trip Link" /></span>
                <span className="sm:hidden font-semibold"><T source="Copy Link" /></span>
              </>
            )}
          </button>
          {/* Tooltip on hover explaining what the button does */}
          <div className="pointer-events-none absolute end-0 top-full mt-2 hidden group-hover/modalcopy:flex flex-col items-end z-50 animate-in fade-in zoom-in-95 duration-150">
            <div className="rounded-xl bg-[#070c1a] px-3 py-1.5 text-[11px] font-medium text-white shadow-xl border border-white/20 whitespace-nowrap backdrop-blur-md">
              {copiedLink ? <T source="Link copied to clipboard!" /> : <T source="Copy shareable link to send to partners or clients" />}
            </div>
          </div>
        </div>
      ) : undefined}
      onClose={onClose}
      onCloseAutoFocus={event => {
        if (!opener?.isConnected) return;
        event.preventDefault();
        opener.focus({ preventScroll: true });
      }}
      footerClassName="lg:hidden border-t border-border/80 bg-background/95 backdrop-blur-md shadow-lg"
      footer={(
        <div className="flex w-full items-center justify-between gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            className="h-10 px-5 rounded-xl border-border/80 text-foreground hover:bg-muted font-bold text-xs uppercase tracking-wider cursor-pointer active:scale-95 transition-all"
          >
            <T source="Close" />
          </Button>

          {trip ? <div className="flex items-center gap-2">
            {isPartner ? (
              <Button asChild className={styles["detailsBook"]}>
                <Link href={`/partner/products?tour=${encodeURIComponent(trip.code)}`}>
                  <span><T source="Book Experience" /></span>
                  <ArrowRight className="size-4 rtl:rotate-180" aria-hidden="true" />
                </Link>
              </Button>
            ) : isPlatformAdmin ? (
              <Button asChild className={styles["detailsBook"]}>
                <Link href="/products">
                  <span><T source="Manage in Catalog" /></span>
                  <ArrowRight className="size-4 rtl:rotate-180" aria-hidden="true" />
                </Link>
              </Button>
            ) : (
              <Button asChild className={styles["detailsBook"]}>
                <Link href={signInHref(trip)}>
                  <LogIn className="size-4" aria-hidden="true" />
                  <span><T source="Sign in to book" /></span>
                  <ArrowRight className="size-4 rtl:rotate-180" aria-hidden="true" />
                </Link>
              </Button>
            )}
          </div> : pending && <Skeleton className="h-10 w-40 max-w-full" />}
        </div>
      )}
    >
      {trip && Body ? (
        <Body key={trip.code} trip={trip} isPartner={isPartner} isPlatformAdmin={isPlatformAdmin} isSignedIn={Boolean(session?.user)} />
      ) : children}
    </EditorDialog>
  );
}
