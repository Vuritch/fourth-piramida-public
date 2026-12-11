"use client";
import { NegativeWalletWarning } from "./negative-wallet-warning";
import { TourGallery, TourLightbox, type TourGalleryPhoto } from "./tour-gallery";
import { PublicCoverImage } from "./public-cover-image";
import { toast } from "@/components/ui/toast";

import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { PendingEditorDialog } from "@/components/pending-editor-dialog";
import type { Product as BookingProduct } from "@/components/booking-dialog";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  Check,
  Clock,
  Compass,
  LayoutGrid,
  Link2,
  List,
  MapPin,
  Maximize2,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
  X,
} from "lucide-react";

import { MemoizedListItem } from "@/components/ui/memoized-list-item";
import { useStableRecords } from "@/lib/use-stable-records";
import { useCommittedCallback } from "@/lib/use-committed-callback";
import { uiNumberFormat } from "@/lib/locale-format";
import { Pagination, useCursorPagination } from "@/components/ui/pagination";
import { Select } from "@/components/ui/select";
import { apiFetch, requestErrorMessage, fetchApiPageResponse as fetch } from "@/lib/api-fetch";
import { T, useLocalization, useT } from "@/components/localization-provider";
import { EditorDialog } from "@/components/editor-dialog";
import { localizedCode } from "@/components/localized-code";
import { formatTourHours } from "@/lib/tour-hours";
import type { TourGuideSchedule } from "@/components/tour-guide-availability";
import { Button } from "@/components/ui/button";
import { useCan } from "@/components/access-provider";
import { Card } from "@/components/ui/card";
import { SearchInput } from "@/components/ui/search-input";
import { Skeleton } from "@/components/ui/skeleton";
import { AnimatedTabs } from "@/components/ui/animated-tabs";
import { NumberTicker } from "@/components/ui/number-ticker";
import { BorderBeam } from "@/components/ui/border-beam";
import { ShinyBadge } from "@/components/ui/shiny-badge";
import { cn } from "@/lib/utils";
import { partnerCatalogPageSize, partnerCatalogPath } from "@/lib/partner-catalog-query";
import styles from "./partner-product-catalog.module.css";

const BookingDialog = lazy(() => import("@/components/booking-dialog").then(module => ({ default: module.BookingDialog })));
const TourGuideAvailability = dynamic(() => import("./tour-guide-availability").then(module => module.TourGuideAvailability));

type CatalogProduct = Readonly<{
  id: string;
  code: string;
  bookingUnit: string;
  serviceLocation: string;
  durationMinutes: number | null;
  bookingCutoffMinutes: number | null;
  guideLanguages: readonly string[];
  guideSchedules: readonly TourGuideSchedule[];
  category: Readonly<{ code: string; name: string }>;
  content: Readonly<{
    name: string;
    shortDescription: string | null;
    highlights: readonly string[];
    included: readonly string[];
    notIncluded: readonly string[];
    pickupInformation: string | null;
    cancellationCopy: string | null;
  }>;
  coverImage: Readonly<{ sourceUrl: string; altText: string }> | null;
  ageBands: readonly Readonly<{ code: string; minAgeYears: number; maxAgeYears: number | null }>[];
  prices: readonly Readonly<{ chargeUnit: string; amount: string | null; currencyCode: string }>[];
  componentPrices: readonly Readonly<{
    id: string;
    code: string;
    label: string;
    kind: string;
    minGuests: number | null;
    maxGuests: number | null;
    amount: string | null;
    currencyCode: string;
  }>[];
  options: readonly Readonly<{
    code: string;
    label: string;
    isRequired: boolean;
    selectionMode: "SINGLE" | "MULTI";
    choices: readonly Readonly<{
      code: string;
      label: string;
      isIncluded: boolean;
      prices: readonly Readonly<{ unit: string; amount: string; currencyCode: string }>[];
    }>[];
  }>[];
}>;

export type CatalogPage = { items: readonly CatalogProduct[]; total: number; nextCursor: string | null };
type Category = { code: string; name: string };
type Rate = { id: string; label: string; amount: string | null; currencyCode: string };
type Translate = ReturnType<typeof useT>;

function ratesFor(product: CatalogProduct, t: Translate): Rate[] {
  const rawRates: readonly Rate[] = product.componentPrices.length
    ? product.componentPrices
    : product.prices.map((rate) => ({
        ...rate,
        id: rate.chargeUnit,
        label: rate.chargeUnit === "UNIT" ? t("Adult") : localizedCode(rate.chargeUnit, t),
      }));

  const hasAdult = rawRates.some((r) => r.id?.toUpperCase() === "ADULT");
  const filtered = rawRates.filter((r) => {
    const id = r.id?.toUpperCase() || "";
    if (hasAdult && id === "UNIT") return false;
    if (id.includes("VEHICLE") || id.includes("GROUP")) return false;
    return true;
  });
  const seen = new Set<string>();
  return filtered.filter((r) => {
    const key = r.id?.toUpperCase() || r.label;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function formatRate(amount: string, currency: string, locale: string) {
  try {
    return uiNumberFormat(locale, {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(Number(amount));
  } catch {
    return amount + " " + currency;
  }
}

function TourCover({
  product,
  eager = false,
  showMeta = false,
  variant = "card",
  className,
  onOpenLightbox,
  totalPhotos,
}: Readonly<{
  product: CatalogProduct;
  eager?: boolean | undefined;
  showMeta?: boolean | undefined;
  variant?: "card" | "detail" | undefined;
  className?: string | undefined;
  onOpenLightbox?: (() => void) | undefined;
  totalPhotos?: number | undefined;
}>) {
  const t = useT();
  const { locale } = useLocalization();
  const [failedSource, setFailedSource] = useState<string | null>(null);
  const source = product.coverImage?.sourceUrl;
  const altText = product.coverImage?.altText || product.content.name;

  return (
    <div
      className={cn(
        styles["cover"],
        "w-full relative group/cover select-none",
        variant === "detail" && onOpenLightbox && "cursor-pointer",
        className
      )}
      onClick={variant === "detail" && onOpenLightbox ? onOpenLightbox : undefined}
    >
      {source && failedSource !== source ? (
        <PublicCoverImage
          src={source}
          alt={altText}
          priority={eager}
          sizes={variant === "detail" ? "(max-width: 1024px) 100vw, 1100px" : "(max-width: 640px) calc(100vw - 32px), (max-width: 1024px) 45vw, 360px"}
          onError={() => setFailedSource(source)}
          className={styles["coverImage"]}
        />
      ) : (
        <div className={styles["coverFallback"]} aria-hidden="true">
          <Compass className="size-12 stroke-[1]" />
        </div>
      )}
      <span className={styles["coverShade"]} aria-hidden="true" />
      <span className={styles["categoryChip"]}>{product.category.name}</span>

      {showMeta && (
        <div className={styles["detailsMeta"]}>
          <span className="flex min-w-0 items-center gap-1.5 rounded-full bg-black/60 px-3 py-1 text-xs font-semibold backdrop-blur-md border border-white/15">
            <MapPin className="size-3.5 shrink-0 text-[#d4af37]" aria-hidden="true" />
            <span className="break-words font-medium">{product.serviceLocation}</span>
          </span>
          {product.durationMinutes !== null && (
            <span className="flex items-center gap-1.5 rounded-full bg-black/60 px-3 py-1 text-xs font-semibold backdrop-blur-md border border-white/15">
              <Clock className="size-3.5 text-[#d4af37]" aria-hidden="true" />
              <T source="{hours} h" values={{ hours: formatTourHours(product.durationMinutes, locale) }} />
            </span>
          )}
        </div>
      )}

      {/* Expand / View Photos Pill Button */}
      {variant === "detail" && onOpenLightbox && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpenLightbox();
          }}
          className="absolute bottom-3 end-3 sm:bottom-4 sm:end-4 z-20 inline-flex items-center gap-1.5 rounded-full bg-black/65 px-3.5 py-1.5 text-xs font-bold text-white backdrop-blur-md border border-white/20 hover:bg-[#d4af37] hover:text-[#0b1329] hover:border-[#d4af37] active:scale-95 transition-all cursor-pointer shadow-lg select-none group/expand"
          aria-label={t("View tour photos")}
        >
          <Maximize2 className="size-3.5 group-hover/expand:scale-110 transition-transform" />
          <span><T source="View tour photos" /></span>
          {totalPhotos && totalPhotos > 1 && (
            <span className="rounded-full bg-white/20 px-1.5 py-0.2 text-[10px] font-mono tabular-nums">
              {totalPhotos}
            </span>
          )}
        </button>
      )}
    </div>
  );
}

function TourDetails({
  product,
  contentDirection,
  onClose,
  onBook,
}: Readonly<{
  product: CatalogProduct;
  contentDirection: "ltr" | "rtl";
  onClose: () => void;
  onBook: () => void;
}>) {
  const t = useT();
  const canBook = useCan("bookings.create");
  const { locale } = useLocalization();
  const rates = ratesFor(product, t);
  const sectionTitle = "text-sm font-black uppercase tracking-[0.12em] text-foreground dark:text-white";

  const [gallery, setGallery] = useState<{ key: string; photos?: TourGalleryPhoto[]; failed?: boolean }>();
  const [galleryAttempt, setGalleryAttempt] = useState(0);
  const galleryKey = product.id + "/" + locale + "/" + galleryAttempt;
  useEffect(() => {
    const controller = new AbortController();
    const path = "/api/partner/catalog/" + encodeURIComponent(product.id) + "/gallery?" + new URLSearchParams({ locale });
    void apiFetch<TourGalleryPhoto[]>(path, { signal: controller.signal })
      .then(photos => { if (!controller.signal.aborted) setGallery({ key: galleryKey, photos }); })
      .catch(() => { if (!controller.signal.aborted) setGallery({ key: galleryKey, failed: true }); });
    return () => controller.abort();
  }, [product.id, locale, galleryKey]);

  // Lightbox State
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(0);

  // Combine cover image + gallery photos into a unified photo list for the lightbox modal
  const allPhotos = useMemo<TourGalleryPhoto[]>(() => {
    const list: TourGalleryPhoto[] = [];
    if (product.coverImage?.sourceUrl) {
      list.push({
        id: "cover-photo",
        url: product.coverImage.sourceUrl,
        altText: product.coverImage.altText || product.content.name,
        isCover: true,
      });
    }
    if (gallery?.photos?.length) {
      for (const p of gallery.photos) {
        if (p.url !== product.coverImage?.sourceUrl) {
          list.push(p);
        }
      }
    }
    return list;
  }, [product.coverImage, product.content.name, gallery?.photos]);

  const handleOpenLightbox = (index = 0) => {
    setLightboxIndex(index);
    setLightboxOpen(true);
  };

  const [copiedLink, setCopiedLink] = useState(false);
  function copyTourLink() {
    if (typeof window === "undefined") return;
    const url = `${window.location.origin}/partner/products?tour=${encodeURIComponent(product.code)}`;
    if (typeof navigator?.clipboard?.writeText === "function") {
      navigator.clipboard.writeText(url).catch(() => {});
    }
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 2500);
  }

  return (
    <EditorDialog
      plain
      bodyFocusable
      wide
      contentClassName={cn(
        styles["detailsDialog"],
        "max-w-6xl border-border bg-background shadow-2xl dark:border-white/15 dark:bg-[#070c1a]"
      )}
      title={product.content.name}
      description={t("Review tour details before booking.")}
      headerAction={
        <div className="relative group/modalcopy shrink-0">
          <button
            type="button"
            onClick={copyTourLink}
            className="inline-flex items-center gap-2 rounded-full border border-border/80 bg-muted/80 px-3.5 py-1.5 text-xs font-bold text-foreground shadow-2xs hover:bg-[#d4af37] hover:text-[#0b1329] hover:border-[#d4af37] active:scale-95 transition-all cursor-pointer dark:bg-white/10 dark:hover:bg-[#d4af37] dark:hover:text-[#0b1329] dark:border-white/15 whitespace-nowrap"
            aria-label={t("Copy shareable tour link")}
          >
            {copiedLink ? (
              <>
                <Check className="size-3.5 text-emerald-600 dark:text-emerald-400 stroke-[3]" />
                <span className="font-bold whitespace-nowrap"><T source="Link Copied!" /></span>
              </>
            ) : (
              <>
                <Link2 className="size-3.5 text-[#8a6d1f] dark:text-[#d4af37]" />
                <span className="font-semibold whitespace-nowrap"><T source="Copy Tour Link" /></span>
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
      }
      onClose={onClose}
      footerClassName="lg:hidden"
      footer={
        <>
          <Button variant="outline" onClick={onClose} className={styles["detailsClose"]}>
            <T source="Close" />
          </Button>
          <Button disabled={!canBook} onClick={onBook} className={styles["detailsBook"]}>
            <span><T source="Book Experience" /></span>
            <ArrowRight className="size-4 rtl:rotate-180" aria-hidden="true" />
          </Button>
        </>
      }
    >
      <div className="space-y-6">
        {/* Photo banner with category, place, duration and booking unit */}
        <div className={cn(styles["detailsCover"], "w-full overflow-hidden")}>
          <TourCover
            product={product}
            eager
            showMeta
            variant="detail"
            className="w-full"
            onOpenLightbox={() => handleOpenLightbox(0)}
            totalPhotos={allPhotos.length}
          />
        </div>

        <div className="grid gap-7 lg:grid-cols-[minmax(0,1.6fr)_minmax(19rem,1fr)]">
          <div className="min-w-0 space-y-6">
            {gallery?.key !== galleryKey ? (
              <div
                className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3"
                role="status"
                aria-label={t("Loading gallery")}
              >
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton
                    key={i}
                    className="aspect-4/3 w-full rounded-2xl bg-muted/60 dark:bg-white/5 animate-pulse"
                  />
                ))}
              </div>
            ) : gallery.failed
                ? <Button variant="outline" size="sm" onClick={() => setGalleryAttempt(value => value + 1)}><T source="Retry loading gallery" /></Button>
                : gallery.photos && gallery.photos.length > 0 ? (
                  <TourGallery
                    photos={gallery.photos}
                    onOpenLightbox={(galleryIndex) => {
                      const targetIdx = product.coverImage?.sourceUrl ? galleryIndex + 1 : galleryIndex;
                      handleOpenLightbox(targetIdx);
                    }}
                    tourName={product.content.name}
                  />
                ) : null}
            {/* Guide Schedule & Availability */}
            <TourGuideAvailability schedules={product.guideSchedules ?? []} />

            {/* Overview / Description */}
            {product.content.shortDescription && (
              <div className="rounded-2xl border border-border/80 bg-card p-5 sm:p-6 shadow-xs">
                <h3 className={sectionTitle}><T source="Overview" /></h3>
                <p className="mt-3 text-[15px] leading-relaxed text-foreground/85 whitespace-pre-line" dir={contentDirection}>
                  {product.content.shortDescription}
                </p>
              </div>
            )}

            {/* Highlights */}
            {product.content.highlights.length > 0 && (
              <div className="rounded-2xl border border-border/80 bg-card p-5 sm:p-6 shadow-xs">
                <div className="flex items-center gap-2 mb-4">
                  <Sparkles className="size-4 text-[#d4af37]" />
                  <h3 className={sectionTitle}><T source="Highlights" /></h3>
                </div>
                <ul className="grid gap-3 sm:grid-cols-2" dir={contentDirection}>
                  {product.content.highlights.map((highlight, index) => (
                    <li
                      key={index}
                      className="flex items-start gap-3 rounded-xl border border-border/60 bg-muted/30 p-3.5 text-sm leading-6 dark:bg-white/5"
                    >
                      <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-[#d4af37] text-[#0b1329]">
                        <Check className="size-3 stroke-[2.5]" aria-hidden="true" />
                      </span>
                      <span className="font-medium text-foreground">{highlight}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Included & Not Included */}
            {(product.content.included.length > 0 || product.content.notIncluded.length > 0) && (
              <div className="grid gap-4 sm:grid-cols-2">
                {product.content.included.length > 0 && (
                  <section className="rounded-2xl border border-emerald-500/25 bg-emerald-500/5 p-5 dark:bg-emerald-500/10">
                    <h3 className="flex items-center gap-2 text-sm font-bold text-emerald-800 dark:text-emerald-300">
                      <Check className="size-4" aria-hidden="true" />
                      <T source="Included" />
                    </h3>
                    <ul className="mt-3 space-y-2 text-sm leading-6 text-foreground/85" dir={contentDirection}>
                      {product.content.included.map((item, index) => (
                        <li key={index} className="flex items-start gap-2.5">
                          <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-emerald-600" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                {product.content.notIncluded.length > 0 && (
                  <section className="rounded-2xl border border-border/80 bg-muted/30 p-5 dark:bg-white/5">
                    <h3 className="flex items-center gap-2 text-sm font-bold text-muted-foreground">
                      <X className="size-4" aria-hidden="true" />
                      <T source="Not included" />
                    </h3>
                    <ul className="mt-3 space-y-2 text-sm leading-6 text-muted-foreground" dir={contentDirection}>
                      {product.content.notIncluded.map((item, index) => (
                        <li key={index} className="flex items-start gap-2.5">
                          <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-muted-foreground/60" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </div>
            )}

            {/* Options & Extras */}
            {product.options.length > 0 && (
              <section className="rounded-2xl border border-border/80 bg-card p-5 sm:p-6 shadow-xs space-y-4">
                <h3 className={sectionTitle}><T source="Options & extras" /></h3>
                <div className="space-y-3">
                  {product.options.map((option) => (
                    <div key={option.code} className="rounded-xl border border-border/70 p-4 bg-muted/20 dark:bg-white/5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-sm font-bold text-foreground">{option.label}</h4>
                        <span
                          className={cn(
                            "rounded-full px-2.5 py-0.5 text-xs font-bold uppercase",
                            option.isRequired
                              ? "bg-[#d4af37] text-[#0b1329]"
                              : "bg-muted text-muted-foreground"
                          )}
                        >
                          {t(option.isRequired ? "Required" : "Optional")}
                        </span>
                      </div>
                      <ul className="mt-3 divide-y divide-border/60 text-sm dark:divide-white/10">
                        {option.choices.map((choice) => (
                          <li key={choice.code} className="flex flex-wrap items-center justify-between gap-2 py-2">
                            <span className="text-foreground/80">{choice.label}</span>
                            <span className="font-semibold text-foreground">
                              {choice.isIncluded
                                ? t("Included")
                                : choice.prices.map((price) => formatRate(price.amount, price.currencyCode, locale) + " · " + localizedCode(price.unit, t)).join(" / ")}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Pickup Information */}
            {product.content.pickupInformation && (
              <section className="rounded-2xl border border-border/80 bg-card p-5 sm:p-6 shadow-xs space-y-2">
                <h3 className={sectionTitle}><T source="Pickup information" /></h3>
                <p className="whitespace-pre-line text-sm leading-relaxed text-foreground/85" dir={contentDirection}>
                  {product.content.pickupInformation}
                </p>
              </section>
            )}

            {/* Cancellation Policy */}
            {product.content.cancellationCopy && (
              <section className="rounded-2xl border border-border/80 bg-card p-5 sm:p-6 shadow-xs space-y-2">
                <h3 className={sectionTitle}><T source="Cancellation policy" /></h3>
                <p className="whitespace-pre-line text-sm leading-relaxed text-foreground/85" dir={contentDirection}>
                  {product.content.cancellationCopy}
                </p>
              </section>
            )}
          </div>

          {/* Side column: partner rates and booking information */}
          <aside className="min-w-0 space-y-5 lg:sticky lg:top-4 lg:self-start">
            {/* Rates Card */}
            <section
              role="region"
              aria-label={t("Your partner rates")}
              className="relative overflow-hidden rounded-3xl border border-border/80 bg-card p-6 text-foreground shadow-sm dark:border-white/15 dark:bg-card dark:text-foreground dark:shadow-xl"
            >
              <BorderBeam size={100} duration={10} colorFrom="#d4af37" colorTo="#8a6d1f" />
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2">
                  <div className="grid size-7 place-items-center rounded-lg bg-[#d4af37]/20 text-[#8a6d1f] dark:text-[#d4af37]">
                    <Compass className="size-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black uppercase tracking-[0.12em] text-foreground dark:text-[#d4af37]">
                      <T source="Your partner rates" />
                    </h3>
                    <p className="text-[11px] text-muted-foreground">
                      <T source="Exclusive wholesale contract pricing" />
                    </p>
                  </div>
                </div>
                <ShinyBadge variant="gold" className="text-[10px] px-2.5 py-0.5">{t("B2B Wholesale")}</ShinyBadge>
              </div>

              {rates.length ? (
                <dl className="mt-3 divide-y divide-border/60 dark:divide-white/10">
                  {rates.map((rate) => (
                    <div key={rate.id} className="flex flex-wrap items-baseline justify-between gap-2 py-3 text-sm">
                      <dt className="min-w-0 font-medium text-muted-foreground">{rate.label}</dt>
                      <dd className="text-xl font-black tabular-nums text-[#8a6d1f] dark:text-[#e6c55a]">
                        {rate.amount === null ? t("Not configured") : formatRate(rate.amount, rate.currencyCode, locale)}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="mt-3 text-sm text-muted-foreground">
                  <T source="Rates unavailable" />
                </p>
              )}

              <Button
                type="button"
                onClick={onBook}
                disabled={!canBook}
                className="fp-primary-action w-full h-12 rounded-xl font-bold text-sm uppercase tracking-wider shadow-md transition-all gap-2 mt-5 cursor-pointer"
              >
                <span><T source="Book Experience" /></span>
                <ArrowRight className="size-4 rtl:rotate-180" aria-hidden="true" />
              </Button>

              <p className="mt-3 text-center text-[11px] leading-5 text-muted-foreground">
                <T source="The final quote depends on your date, guests and selected extras." />
              </p>
            </section>

            {/* Booking Specifications Card */}
            <section className="rounded-2xl border border-border/80 bg-card p-5 shadow-xs">
              <h3 className={sectionTitle}><T source="Booking information" /></h3>
              <dl className="mt-3 divide-y divide-border/60 text-sm dark:divide-white/10">
                <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <dt className="text-muted-foreground"><T source="Tour code" /></dt>
                  <dd className="break-all font-mono text-xs font-bold text-foreground bg-muted px-2 py-0.5 rounded-md">{product.code}</dd>
                </div>
                {product.bookingCutoffMinutes !== null && (
                  <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <dt className="text-muted-foreground"><T source="Booking cutoff" /></dt>
                    <dd className="font-semibold text-foreground">
                      <T source="{hours} h before the tour time slot" values={{ hours: formatTourHours(product.bookingCutoffMinutes, locale) }} />
                    </dd>
                  </div>
                )}
                {product.ageBands.map((band) => (
                  <div key={band.code} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <dt className="text-muted-foreground">{localizedCode(band.code, t)}</dt>
                    <dd className="font-semibold text-foreground">
                      {band.maxAgeYears === null
                        ? t("{age}+ years", { age: band.minAgeYears })
                        : t("{min}–{max} years", { min: band.minAgeYears, max: band.maxAgeYears })}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          </aside>
        </div>
      </div>
      {lightboxOpen && (
        <TourLightbox
          photos={allPhotos}
          initialIndex={lightboxIndex}
          open={lightboxOpen}
          onClose={() => setLightboxOpen(false)}
          tourName={product.content.name}
        />
      )}
    </EditorDialog>
  );
}

export function PartnerProductCatalog({ initialPage }: Readonly<{
  initialPage?: { locale: string; page: CatalogPage } | undefined;
}>) {
  const t = useT();
  const canBook = useCan("bookings.create");
  const { locale: uiLocale, languages, ready: languageReady } = useLocalization();
  const [localeOverride, setLocale] = useState<string | null>(null);
  const locale = localeOverride && languages.some((item) => item.code === localeOverride) ? localeOverride : uiLocale;
  const contentDirection = languages.find((item) => item.code === locale)?.direction === "RTL" ? "rtl" : "ltr";
  const matchingInitial = initialPage?.locale === locale ? initialPage.page : undefined;
  const initialLocale = useRef(matchingInitial ? locale : null);
  const [products, setProducts] = useState<readonly CatalogProduct[]>(matchingInitial?.items ?? []);
  const [categories, setCategories] = useState<readonly Category[]>([]);
  const [categoryError, setCategoryError] = useState(false);
  const [total, setTotal] = useState(matchingInitial?.total ?? 0);
  const [nextCursor, setNextCursor] = useState<string | null>(matchingInitial?.nextCursor ?? null);
  const [, setLoadingMore] = useState(false);
  const requestSequence = useRef(0);
  const moreRequest = useRef<AbortController | null>(null);
  const [search, setSearch] = useState("");
  const query = search.trim();
  const [searchReset, setSearchReset] = useState(0);

  function resetSearch() {
    setSearch("");
    setSearchReset((value) => value + 1);
  }

  const [selectedCategory, setSelectedCategory] = useState("ALL");
  const [city, setCity] = useState("");
  const [cityReset, setCityReset] = useState(0);
  const [duration, setDuration] = useState("");
  const pagination = useCursorPagination(JSON.stringify([locale, query, selectedCategory, city, duration]), partnerCatalogPageSize);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterPanelId = useId();
  const [view, setView] = useState<"grid" | "list">("grid");
  const searchParams = useSearchParams();
  const tourParam = searchParams.get("tour");
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const [bookingProduct, setBookingProduct] = useState<BookingProduct | null>(null);
  const [loading, setLoading] = useState(!matchingInitial);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const handleRefresh = () => setReload((v) => v + 1);
    window.addEventListener("catalog:refresh", handleRefresh);
    return () => window.removeEventListener("catalog:refresh", handleRefresh);
  }, []);

  useEffect(() => {
    if (!languageReady) return;
    const controller = new AbortController();
    setCategoryError(false);
    void fetch("/api/partner/catalog/categories?locale=" + encodeURIComponent(locale), {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const payload = (await response.json()) as { data?: readonly Category[] };
        if (!response.ok || !payload.data) throw new Error();
        return payload.data;
      })
      .then((rows) => {
        if (!controller.signal.aborted) setCategories(rows);
      })
      .catch(() => {
        if (!controller.signal.aborted) setCategoryError(true);
      });
    return () => controller.abort();
  }, [locale, languageReady, reload]);

  useEffect(() => {
    if (!languageReady) return;
    if (initialLocale.current === locale && !query && selectedCategory === "ALL" && !city && !duration && !pagination.cursor && !reload) return;
    initialLocale.current = null;
    const controller = new AbortController();
    ++requestSequence.current;
    moreRequest.current?.abort();
    setLoading(true);
    setLoadingMore(false);
    setError(null);
    if (!tourParam) setDetailsId(null);
    setNextCursor(null);
    const params = new URLSearchParams({
      locale,
      paged: "1",
      pageSize: String(pagination.size),
      search: query,
      category: selectedCategory === "ALL" ? "" : selectedCategory,
      ...(city.trim() ? { city: city.trim() } : {}),
      ...(duration ? { duration } : {}),
      ...(pagination.cursor ? { cursor: pagination.cursor } : {}),
    });
    void fetch(partnerCatalogPath + "?" + params, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const payload = (await response.json()) as { data?: CatalogPage; message?: string };
        if (!response.ok || !payload.data) throw new Error(payload.message ?? "Unable to load products.");
        return payload.data;
      })
      .then((page) => {
        if (!controller.signal.aborted) {
          setProducts(page.items);
          setTotal(page.total);
          setNextCursor(page.nextCursor);

          if (tourParam) {
            const lowerTour = tourParam.trim().toLowerCase();
            const matched = page.items.find(
              (p) =>
                p.code.toLowerCase() === lowerTour ||
                p.id.toLowerCase() === lowerTour
            );
            if (matched) {
              setDetailsId(matched.id);
            } else {
              void fetch(`/api/partner/catalog?paged=1&pageSize=10&search=${encodeURIComponent(tourParam)}&locale=${encodeURIComponent(locale)}`, {
                cache: "no-store",
              })
                .then((res) => res.json())
                .then((lookupPayload: { data?: CatalogPage }) => {
                  if (!controller.signal.aborted && lookupPayload.data?.items?.length) {
                    const found = lookupPayload.data.items.find(
                      (p) =>
                        p.code.toLowerCase() === lowerTour ||
                        p.id.toLowerCase() === lowerTour
                    );
                    if (found) {
                      setProducts((prev) => (prev.some((p) => p.id === found.id) ? prev : [found, ...prev]));
                      setDetailsId(found.id);
                    } else {
                      toast.warning(t("Tour '{code}' is not available or not permitted for your account.", { code: tourParam }), {
                        title: t("Tour Not Available"),
                      });
                    }
                  } else if (!controller.signal.aborted) {
                    toast.warning(t("Tour '{code}' is not available or not permitted for your account.", { code: tourParam }), {
                      title: t("Tour Not Available"),
                    });
                  }
                })
                .catch(() => {});
            }
          }
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setProducts([]);
          setTotal(0);
          setError(requestErrorMessage(cause, "Unable to load products."));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      controller.abort();
      moreRequest.current?.abort();
    };
  }, [locale, languageReady, query, selectedCategory, city, duration, reload, pagination.cursor, pagination.size, tourParam]);

  useEffect(() => {
    if (!tourParam || !languageReady) return;
    const lowerTour = tourParam.trim().toLowerCase();
    const existing = products.find(
      (p) =>
        p.code.toLowerCase() === lowerTour ||
        p.id.toLowerCase() === lowerTour
    );
    if (existing) {
      setDetailsId(existing.id);
      return;
    }
    const controller = new AbortController();
    fetch(`/api/partner/catalog?paged=1&pageSize=10&search=${encodeURIComponent(tourParam)}&locale=${encodeURIComponent(locale)}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then((res) => res.json())
      .then((lookupPayload: { data?: CatalogPage }) => {
        if (!controller.signal.aborted && lookupPayload.data?.items?.length) {
          const found = lookupPayload.data.items.find(
            (p) =>
              p.code.toLowerCase() === lowerTour ||
              p.id.toLowerCase() === lowerTour
          );
          if (found) {
            setProducts((prev) => (prev.some((p) => p.id === found.id) ? prev : [found, ...prev]));
            setDetailsId(found.id);
          } else {
            toast.warning(t("Tour '{code}' is not available or not permitted for your account.", { code: tourParam }), {
              title: t("Tour Not Available"),
            });
          }
        } else if (!controller.signal.aborted) {
          toast.warning(t("Tour '{code}' is not available or not permitted for your account.", { code: tourParam }), {
            title: t("Tour Not Available"),
          });
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [tourParam, languageReady, locale, products, t]);

  function clearFilters() {
    resetSearch();
    setSelectedCategory("ALL");
    setCity("");
    setCityReset((value) => value + 1);
    setDuration("");
  }

  function book(product: CatalogProduct) {
    if (!canBook) return;
    setDetailsId(null);
    setBookingProduct({ id: product.id, name: product.content.name, code: product.code, bookingUnit: product.bookingUnit });
  }

  const detailsProduct = products.find((product) => product.id === detailsId);
  const filtered = !!search || selectedCategory !== "ALL" || !!city || !!duration;

  const stableProducts = useStableRecords(products);
  const bookTour = useCommittedCallback(book);

  const renderTourCard = useCallback(
    (product: CatalogProduct, index: number) => {
      const rates = ratesFor(product, t);
      const preview = rates.find((rate) => rate.amount !== null);

      return (
        <Card
          key={product.id}
          className={cn(
            styles["tourCard"],
            view === "list" ? styles["listCard"] : ""
          )}
          style={{ animationDelay: Math.min(index, 7) * 45 + "ms" }}
        >
          {/* Card Top Cover Image */}
          <button
            type="button"
            onClick={() => setDetailsId(product.id)}
            aria-label={t("View details for {name}", { name: product.content.name })}
            className={styles["coverButton"]}
          >
            <TourCover product={product} eager={index < 2} showMeta />
          </button>

          {/* Card Body */}
          <div className={styles["cardBody"]}>
            <div>
              <button
                type="button"
                onClick={() => setDetailsId(product.id)}
                className="text-start w-full cursor-pointer group"
              >
                <h3 className={styles["tourName"]} dir={contentDirection}>
                  {product.content.name}
                </h3>
              </button>

              {product.content.shortDescription ? (
                <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-muted-foreground" dir={contentDirection}>
                  {product.content.shortDescription}
                </p>
              ) : (
                <p className="mt-2 line-clamp-1 text-xs text-muted-foreground">
                  <T source="Verified partner wholesale tour time slot with instant confirmation." />
                </p>
              )}
            </div>

            {/* Actions & Pricing */}
            <div className={styles["cardActions"]}>
              {/* Rate Row */}
              <div className={styles["priceRow"]}>
                <div className="min-w-0">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    <T source="Wholesale Rate" />
                  </span>
                  <div className="flex items-baseline gap-1 mt-0.5">
                    <span className={styles["price"]}>
                      {preview?.amount != null ? formatRate(preview.amount, preview.currencyCode, uiLocale) : t("Rates unavailable")}
                    </span>
                    {preview?.amount != null && (
                      <span className={styles["priceUnit"]}>
                        / <T source="Adult" />
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Symmetrical Dual-Action Button Bar */}
              <div className={styles["actionRow"]}>
                <button
                  type="button"
                  onClick={() => setDetailsId(product.id)}
                  className={styles["detailsButton"]}
                >
                  <T source="View details" />
                </button>

                <Button
                  className={styles["bookButton"]}
                  disabled={!canBook}
                  onClick={() => bookTour(product)}
                >
                  <span><T source="Book Experience" /></span>
                  <ArrowRight className="size-3.5 rtl:rotate-180" aria-hidden="true" />
                </Button>
              </div>
            </div>
          </div>
        </Card>
      );
    },
    [t, view, contentDirection, uiLocale, bookTour, canBook]
  );

  return (
    <div className={styles["catalog"]}>
      <NegativeWalletWarning mode="partner" />
      {/* Hero Header */}
      <header className={styles["hero"]}>
        <div className={styles["heroContent"]}>
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <span className="grid size-6 place-items-center rounded-lg bg-[#d4af37]/20 text-[#8a6d1f] dark:text-[#d4af37]">
                <Compass className="size-3.5" />
              </span>
              <span className="text-[11px] font-black uppercase tracking-[0.2em] text-[#8a6d1f] dark:text-[#d4af37]">
                <T source="Partner Experiences" />
              </span>
            </div>
            <h1 className={styles["headline"]}>
              <T source="Tours & Experiences" />
            </h1>
          </div>
          <div className="flex items-center gap-3">
            <p role="status" className={styles["count"]}>
              {loading ? (
                t("Finding tours…")
              ) : (
                <span className="inline-flex items-center gap-1">
                  <NumberTicker value={total} className="font-bold tabular-nums" />
                  <span>{t("{count} tours", { count: total }).replace(String(total), "").trim()}</span>
                </span>
              )}
            </p>
          </div>
        </div>
      </header>

      

      {bookingProduct && (
        <Suspense fallback={<PendingEditorDialog wide contentClassName="h-[min(90vh,calc(100dvh-2rem))]"
          title={bookingProduct.name} onClose={() => setBookingProduct(null)} />}>
          <BookingDialog
            mode="partner"
            initialDraftId={null}
            initialProductId={bookingProduct.id}
            initialProduct={bookingProduct}
            initialProductName={bookingProduct.name}
            onExit={() => setBookingProduct(null)}
            onSubmitted={() => setBookingProduct(null)}
          />
        </Suspense>
      )}

      {detailsProduct && (
        <TourDetails
          product={detailsProduct}
          contentDirection={contentDirection}
          onClose={() => setDetailsId(null)}
          onBook={() => book(detailsProduct)}
        />
      )}

      {/* Search and Filters */}
      <section
        aria-label={t("Find a tour")}
        className={styles["finder"]}
      >
        {/* Main Search Row */}
        <div className={styles["searchRow"]}>
          <div className="relative min-w-0">
            <Search
              className="pointer-events-none absolute start-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <SearchInput
              aria-label={t("Search tours")}
              maxLength={100}
              value={search}
              resetKey={searchReset}
              onValueChange={setSearch}
              placeholder={t("Search tours…")}
              className={styles["searchInput"]}
            />
            {search && (
              <button
                type="button"
                aria-label={t("Clear search")}
                onClick={() => resetSearch()}
                className="absolute end-1 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            )}
          </div>
          <Button
            variant="outline"
            aria-expanded={filtersOpen}
            aria-controls={filterPanelId}
            onClick={() => setFiltersOpen((value) => !value)}
            className={styles["filterToggle"]}
          >
            <SlidersHorizontal className="size-4" aria-hidden="true" />
            <T source="Filters" />
            {selectedCategory !== "ALL" && (
              <span className={`size-2 rounded-full ${filtersOpen ? "bg-[#0b1329]" : "bg-[#d4af37]"}`} aria-hidden="true" />
            )}
          </Button>
        </div>

        {/* Quick Category Filter Strip */}
        <div className="overflow-x-auto py-1" role="tablist" aria-label={t("Filter by category")}>
          <AnimatedTabs
            activeId={selectedCategory}
            className="flex items-center gap-2 min-w-max"
            gliderClassName="shadow-md rounded-full"
          >
            <button
              type="button"
              role="tab"
              data-tab-id="ALL"
              aria-selected={selectedCategory === "ALL"}
              onClick={() => setSelectedCategory("ALL")}
              className={cn(
                styles["categoryPill"],
                selectedCategory === "ALL" && "text-white font-bold dark:text-[#0b1329]"
              )}
            >
              <span><T source="All tours" /></span>
            </button>
            {categories.map((category) => (
              <button
                key={category.code}
                type="button"
                role="tab"
                data-tab-id={category.code}
                aria-selected={selectedCategory === category.code}
                onClick={() => setSelectedCategory(category.code)}
                className={cn(
                  styles["categoryPill"],
                  selectedCategory === category.code && "text-white font-bold dark:text-[#0b1329]"
                )}
              >
                <span>{category.name}</span>
              </button>
            ))}
          </AnimatedTabs>
        </div>

        {/* Filter Drawer Panel */}
        <div id={filterPanelId} hidden={!filtersOpen}>
          <div className={styles["filterPanel"]}>
            <div className={styles["filterFields"]}>
              <label className="grid min-w-0 gap-2 text-xs font-medium">
                <T source="Category" />
                <Select
                  value={selectedCategory}
                  onChange={(event) => setSelectedCategory(event.target.value)}
                  className={styles["select"]}
                >
                  <option value="ALL">{t("All tours")}</option>
                  {categories.map((category) => (
                    <option key={category.code} value={category.code}>
                      {category.name}
                    </option>
                  ))}
                </Select>
              </label>

              <label className={styles["fieldLabel"]}>
                <T source="City" />
                <SearchInput
                  maxLength={100}
                  value={city}
                  resetKey={cityReset}
                  onValueChange={setCity}
                  placeholder={t("Filter by city")}
                  className={styles["select"]}
                />
              </label>

              <label className={styles["fieldLabel"]}>
                <T source="Duration" />
                <Select
                  value={duration}
                  onChange={(event) => setDuration(event.target.value)}
                  className={styles["select"]}
                >
                  <option value="">{t("Any duration")}</option>
                  <option value="UP_TO_2H">{t("Up to 2 h")}</option>
                  <option value="2_TO_4H">{t("2–4 h")}</option>
                  <option value="4H_PLUS">{t("4 h or more")}</option>
                </Select>
              </label>

              <label className="grid min-w-0 gap-2 text-xs font-medium">
                <T source="Tour content language" />
                <Select
                  value={locale}
                  onChange={(event) => setLocale(event.target.value)}
                  className={styles["select"]}
                >
                  {languages.map((language) => (
                    <option key={language.code} value={language.code}>
                      {language.nativeName}
                    </option>
                  ))}
                </Select>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-3">
              <AnimatedTabs
                activeId={view}
                className="flex items-center gap-1 rounded-xl bg-muted/60 p-1"
                gliderClassName="bg-background text-foreground shadow-xs rounded-lg"
              >
                <button
                  type="button"
                  data-tab-id="grid"
                  aria-label={t("Grid view")}
                  aria-pressed={view === "grid"}
                  onClick={() => setView("grid")}
                  className={cn(
                    styles["viewButton"],
                    "cursor-pointer transition-colors",
                    view === "grid" ? "text-foreground" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <LayoutGrid className="size-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  data-tab-id="list"
                  aria-label={t("List view")}
                  aria-pressed={view === "list"}
                  onClick={() => setView("list")}
                  className={cn(
                    styles["viewButton"],
                    "cursor-pointer transition-colors",
                    view === "list" ? "text-foreground" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <List className="size-4" aria-hidden="true" />
                </button>
              </AnimatedTabs>

              {filtered && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className={styles["clearFilters"]}
                >
                  <X className="size-3.5" aria-hidden="true" />
                  <T source="Clear all filters" />
                </button>
              )}
            </div>

            {categoryError && (
              <p role="alert" className="flex flex-wrap items-center gap-2 text-xs text-destructive">
                <T source="Categories could not be loaded." />
                <Button size="sm" variant="outline" onClick={() => setReload((value) => value + 1)}>
                  <T source="Retry" />
                </Button>
              </p>
            )}
          </div>
        </div>

        {/* Active Filter Chips */}
        {filtered && !filtersOpen && (
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {selectedCategory !== "ALL" && (
              <span className="max-w-full truncate rounded-full border border-border/80 bg-muted px-3 py-1 font-semibold text-foreground">
                {categories.find((category) => category.code === selectedCategory)?.name ?? selectedCategory}
              </span>
            )}
            <button type="button" onClick={clearFilters} className={styles["clearFilters"]}>
              <X className="size-3.5" aria-hidden="true" />
              <T source="Clear all filters" />
            </button>
          </div>
        )}
      </section>

      {/* Error Alert */}
      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-sm"
        >
          <span className="flex min-w-0 items-center gap-2 text-destructive font-medium">
            <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
            {t(error)}
          </span>
          <Button variant="outline" size="sm" onClick={() => setReload((value) => value + 1)}>
            <RefreshCw className="size-3.5" aria-hidden="true" />
            <T source="Retry" />
          </Button>
        </div>
      )}

      {/* Tour Results Section */}
      <section aria-label={t("Tour results")} aria-busy={loading} className="min-w-0">
        {loading && products.length === 0 ? (
          <div className={styles["grid"]} aria-hidden="true">
            {[0, 1, 2, 3, 4, 5].map((index) => (
              <div key={index} className="overflow-hidden rounded-2xl border border-border/80 bg-card">
                <Skeleton className="aspect-[16/10] w-full rounded-none motion-reduce:animate-none" />
                <div className="space-y-4 p-5">
                  <Skeleton className="h-5 w-3/4 motion-reduce:animate-none" />
                  <Skeleton className="h-4 w-full motion-reduce:animate-none" />
                  <Skeleton className="h-4 w-2/3 motion-reduce:animate-none" />
                  <Skeleton className="mt-6 h-10 w-full motion-reduce:animate-none" />
                </div>
              </div>
            ))}
          </div>
        ) : !products.length ? (
          !error && (
            <div className="flex flex-col items-center rounded-2xl border border-dashed border-border p-8 text-center sm:py-16 bg-muted/10">
              <div className="grid size-14 place-items-center rounded-2xl bg-[#d4af37]/15 text-[#8a6d1f] dark:text-[#d4af37]">
                <Compass className="size-7 stroke-[1.5]" aria-hidden="true" />
              </div>
              <h3 className="mt-4 text-lg font-bold text-foreground">
                <T source="No experiences found" />
              </h3>
              <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">
                {t(
                  filtered
                    ? "Try another search or category to find your next tour."
                    : "New experiences will appear here when they become available."
                )}
              </p>
            </div>
          )
        ) : (
          <div className={view === "grid" ? styles["grid"] : styles["list"]} inert={loading}>
            {stableProducts.map((product, index) => (
              <MemoizedListItem
                key={product.id}
                item={product}
                index={index}
                render={renderTourCard}
              />
            ))}
          </div>
        )}

        {!error && (
          <div className="mt-8">
            <Pagination
              pageSizes={[12, 24, 25, 50]}
              navigation={pagination}
              nextCursor={nextCursor}
              count={products.length}
              total={total}
              busy={loading}
            />
          </div>
        )}
      </section>
    </div>
  );
}
