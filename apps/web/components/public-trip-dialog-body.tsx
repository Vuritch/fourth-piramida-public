"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, BadgeCheck, CalendarCheck, Check, CheckCircle2, Clock, FileText, Headphones, Layers, LogIn, MapPin, Maximize2, ShieldCheck, Sparkles, X } from "lucide-react";
import { T, useLocalization, useT } from "@/components/localization-provider";
import { localizedCode } from "@/components/localized-code";
import { Button } from "@/components/ui/button";
import { BorderBeam } from "@/components/ui/border-beam";
import { StatusBeacon } from "@/components/ui/status-beacon";
import { formatTourHours } from "@/lib/tour-hours";
import { cn } from "@/lib/utils";
import type { PublicTrip } from "@/lib/public-catalog";
import { TourGallery, TourLightbox, type TourGalleryPhoto } from "./tour-gallery";
import { publicPriceUnit, formatRate, signInHref, TripCover, TripGuideLanguages } from "./public-trip-details";

export function TripDetails({ trip, isPartner, isPlatformAdmin, isSignedIn }: Readonly<{
  trip: PublicTrip;
  isPartner: boolean;
  isPlatformAdmin: boolean;
  isSignedIn: boolean;
}>) {
  const t = useT();
  const { locale, direction } = useLocalization();
  const formattedHours = trip.durationMinutes ? formatTourHours(trip.durationMinutes, locale) : null;
  const priceDisplay = trip.fromPrice
    ? formatRate(trip.fromPrice.amount, trip.fromPrice.currencyCode, locale)
    : null;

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

  const sectionHeadingClass =
    "text-sm font-black uppercase tracking-[0.14em] text-foreground dark:text-white flex items-center gap-2";

  const hasSpecificInclusions = trip.included && trip.included.length > 0;
  const hasSpecificExclusions = trip.notIncluded && trip.notIncluded.length > 0;

  return (
    <>
      <div className="space-y-6">
        {/* Cinematic Header Cover with Badges */}
        <div
          className={cn(
            "relative overflow-hidden rounded-2xl shadow-md border border-border/80 group/cover select-none",
            allPhotos.length > 0 && "cursor-pointer"
          )}
          onClick={allPhotos.length > 0 ? () => setLightbox({ index: 0, opener: photoButton.current }) : undefined}
        >
          <div className="w-full h-56 sm:h-64 lg:h-72 relative overflow-hidden bg-muted dark:bg-[#070c1a]">
            <TripCover detail trip={trip} eager className="size-full" />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-transparent"
            />

            {/* Top Left Tag Strip */}
            <div className="absolute start-4 top-4 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-black/70 px-3.5 py-1 text-xs font-black uppercase tracking-wider text-[#f3d982] shadow-md backdrop-blur-md border border-white/20">
                <Sparkles className="size-3 text-[#d4af37]" />
                {trip.category.name}
              </span>
              <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-emerald-950/80 px-3 py-1 text-xs font-bold text-emerald-300 shadow-md backdrop-blur-md border border-emerald-500/30">
                <StatusBeacon status="emerald" size="sm" />
                <T source="Request seats online" />
              </span>
            </div>

            {/* View Tour Photos Expand Pill Button */}
            {allPhotos.length > 0 && (
              <button
                ref={photoButton}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightbox({ index: 0, opener: e.currentTarget });
                }}
                className="absolute top-4 end-4 z-20 inline-flex items-center gap-1.5 rounded-full bg-black/65 px-3 py-1.5 text-xs font-bold text-white backdrop-blur-md border border-white/20 hover:bg-[#d4af37] hover:text-[#0b1329] hover:border-[#d4af37] active:scale-95 transition-all cursor-pointer shadow-lg select-none group/expand"
                aria-label={t("View tour photos")}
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

            {/* Bottom Meta Overlay */}
            <div className="absolute inset-x-0 bottom-0 p-4 sm:p-6 text-white flex flex-wrap items-end justify-between gap-4">
              <div className="max-w-2xl">
                <h2 className="text-xl sm:text-2xl lg:text-3xl font-extrabold uppercase tracking-tight text-white !text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">
                  {trip.name}
                </h2>
                <div className="mt-2.5 flex flex-wrap items-center gap-3 sm:gap-5 text-xs sm:text-sm font-medium text-white/90">
                  <span className="flex items-center gap-1.5 drop-shadow-sm">
                    <MapPin className="size-4 text-[#d4af37]" aria-hidden="true" />
                    <span>{trip.serviceLocation}</span>
                  </span>
                  {formattedHours && (
                    <span className="flex items-center gap-1.5 drop-shadow-sm">
                      <Clock className="size-4 text-[#d4af37]" aria-hidden="true" />
                      <T source="{hours} h duration" values={{ hours: formattedHours }} />
                    </span>
                  )}
                </div>
              </div>

              {priceDisplay && (
                <div className="rounded-2xl border border-white/20 bg-black/60 px-4 py-2.5 backdrop-blur-md shadow-lg text-end">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-white/70 block">
                    <T source="Wholesale From" />
                  </span>
                  <span className="text-2xl font-black text-[#f3d982] tabular-nums">
                    {priceDisplay}
                  </span>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-white/70 block">
                    / {publicPriceUnit(trip.fromPrice?.basis)}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>


        {/* Two-Column Layout: Left Rich Content & Right Sticky Pricing Aside */}
        <div className="grid gap-7 lg:grid-cols-[minmax(0,1.65fr)_minmax(19rem,1fr)]">
          {/* Left Column */}
          <div className="min-w-0 space-y-6">
            {/* Gallery Thumbnail Strip */}
            {trip.gallery && trip.gallery.length > 0 && (
              <TourGallery
                photos={trip.gallery}
                onOpenLightbox={(galleryIndex, opener) => {
                  const index = allPhotos.findIndex(photo => photo.url === trip.gallery?.[galleryIndex]?.url);
                  setLightbox({ index: Math.max(0, index), opener });
                }}
                tourName={trip.name}
              />
            )}
            <TripGuideLanguages trip={trip} headingClassName={sectionHeadingClass}
              className="rounded-2xl border border-border/80 bg-card p-5 sm:p-6 shadow-xs space-y-3" />

            {/* Overview / Description */}
            {trip.shortDescription && (
              <section className="rounded-2xl border border-border/80 bg-card p-5 sm:p-6 shadow-xs">
                <h3 className={sectionHeadingClass}>
                  <FileText className="size-4 text-[#6f5716] dark:text-[#d4af37]" />
                  <T source="Experience Overview" />
                </h3>
                <p
                  className="mt-3.5 text-[15px] leading-relaxed text-foreground/85 whitespace-pre-line"
                  dir={direction}
                >
                  {trip.shortDescription}
                </p>
              </section>
            )}

            {/* Highlights */}
            {trip.highlights.length > 0 && (
              <section className="rounded-2xl border border-border/80 bg-card p-5 sm:p-6 shadow-xs">
                <div className="flex items-center gap-2 mb-4">
                  <Sparkles className="size-4 text-[#6f5716] dark:text-[#d4af37]" />
                  <h3 className={sectionHeadingClass}><T source="Trip Highlights" /></h3>
                </div>
                <ul className="grid gap-3 sm:grid-cols-2" dir={direction}>
                  {trip.highlights.map((highlight, index) => (
                    <li
                      key={index}
                      className="flex items-start gap-3 rounded-xl border border-border/60 bg-muted/20 p-3.5 text-sm leading-relaxed text-foreground transition-all hover:bg-muted/40 hover:border-[#d4af37]/40"
                    >
                      <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-[#d4af37]/20 text-[#6f5716] dark:text-[#f3d982]">
                        <Check className="size-3 stroke-[2.5]" aria-hidden="true" />
                      </span>
                      <span>{highlight}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* Included & Not Included */}
            {hasSpecificInclusions || hasSpecificExclusions ? (
              <div className="grid gap-4 sm:grid-cols-2">
                {hasSpecificInclusions && (
                  <section className="rounded-2xl border border-emerald-500/25 bg-emerald-500/5 p-5 dark:bg-emerald-500/10 shadow-xs">
                    <h3 className="flex items-center gap-2 text-sm font-bold text-emerald-800 dark:text-emerald-300">
                      <Check className="size-4" aria-hidden="true" />
                      <T source="Included" />
                    </h3>
                    <ul className="mt-3 space-y-2 text-sm leading-6 text-foreground/85" dir={direction}>
                      {trip.included.map((item, index) => (
                        <li key={index} className="flex items-start gap-2.5">
                          <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-emerald-600 dark:bg-emerald-400" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                {hasSpecificExclusions && (
                  <section className="rounded-2xl border border-border/80 bg-muted/30 p-5 dark:bg-white/5 shadow-xs">
                    <h3 className="flex items-center gap-2 text-sm font-bold text-muted-foreground">
                      <X className="size-4" aria-hidden="true" />
                      <T source="Not included" />
                    </h3>
                    <ul className="mt-3 space-y-2 text-sm leading-6 text-muted-foreground" dir={direction}>
                      {trip.notIncluded.map((item, index) => (
                        <li key={index} className="flex items-start gap-2.5">
                          <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-muted-foreground/60" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </div>
            ) : (
              /* Fallback standard partner booking perks */
              <section className="rounded-2xl border border-border/80 bg-card p-5 sm:p-6 shadow-xs">
                <h3 className={sectionHeadingClass}>
                  <BadgeCheck className="size-4 text-[#6f5716] dark:text-[#d4af37]" />
                  <T source="Included With Partner Bookings" />
                </h3>
                <ul className="mt-3.5 space-y-2.5 text-sm text-foreground/85">
                  {[
                    t("Licensed Egyptologist or expert local guide on all tour time slots"),
                    t("Air-conditioned luxury ground transfer with professional driver"),
                    t("Booking requests reviewed and confirmed by Admin"),
                    t("Consolidated US dollar invoicing under your company account"),
                    t("24/7 on-ground dispatch and passenger assistance"),
                  ].map((item, idx) => (
                    <li key={idx} className="flex items-center gap-2.5">
                      <CheckCircle2 className="size-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* Options & Extras */}
            {trip.options && trip.options.length > 0 && (
              <section className="rounded-2xl border border-border/80 bg-card p-5 sm:p-6 shadow-xs space-y-4">
                <div className="flex items-center gap-2">
                  <Layers className="size-4 text-[#6f5716] dark:text-[#d4af37]" />
                  <h3 className={sectionHeadingClass}><T source="Options & extras" /></h3>
                </div>
                <div className="space-y-3">
                  {trip.options.map((option) => (
                    <div
                      key={option.code}
                      className="rounded-xl border border-border/70 p-4 bg-muted/20 dark:bg-white/5"
                    >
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
                          <li
                            key={choice.code}
                            className="flex flex-wrap items-center justify-between gap-2 py-2"
                          >
                            <span className="text-foreground/80">{choice.label}</span>
                            {(choice.isIncluded || (!trip.hidePriceOnLanding && choice.prices.length > 0)) && (
                              <span className="font-semibold text-foreground">
                                {choice.isIncluded
                                  ? t("Included")
                                  : choice.prices.map((p) => formatRate(p.amount, p.currencyCode, locale) + " · " + localizedCode(p.unit, t)).join(" / ")}
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Pickup Information */}
            {trip.pickupInformation && (
              <section className="rounded-2xl border border-border/80 bg-card p-5 sm:p-6 shadow-xs space-y-2">
                <div className="flex items-center gap-2">
                  <MapPin className="size-4 text-[#6f5716] dark:text-[#d4af37]" />
                  <h3 className={sectionHeadingClass}><T source="Pickup information" /></h3>
                </div>
                <p
                  className="whitespace-pre-line text-sm leading-relaxed text-foreground/85"
                  dir={direction}
                >
                  {trip.pickupInformation}
                </p>
              </section>
            )}

            {/* Cancellation Policy */}
            {trip.cancellationCopy && (
              <section className="rounded-2xl border border-border/80 bg-card p-5 sm:p-6 shadow-xs space-y-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="size-4 text-[#6f5716] dark:text-[#d4af37]" />
                  <h3 className={sectionHeadingClass}><T source="Cancellation policy" /></h3>
                </div>
                <p
                  className="whitespace-pre-line text-sm leading-relaxed text-foreground/85"
                  dir={direction}
                >
                  {trip.cancellationCopy}
                </p>
              </section>
            )}
          </div>

          {/* Right Column: Sticky Pricing & Action Aside */}
          <aside className="min-w-0 space-y-5 lg:sticky lg:top-4 lg:self-start">
            {/* Price Card */}
            <section
              className="relative overflow-hidden rounded-2xl border border-border/80 bg-card p-6 text-foreground shadow-sm dark:border-white/15 dark:bg-card dark:text-foreground dark:shadow-xl"
              aria-label={t("Price")}
            >
              <BorderBeam size={260} duration={8} borderWidth={1.5} colorFrom="#d4af37" colorTo="transparent" />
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

              {!trip.hidePriceOnLanding && trip.fromPrice ? (
                <div className="mt-3 pb-3 border-b border-border/70 dark:border-white/10">
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                        <T source="From" />
                      </span>
                      <p className="text-3xl font-black tabular-nums text-[#6f5716] dark:text-[#f3d982]">
                        {formatRate(trip.fromPrice.amount, trip.fromPrice.currencyCode, locale)}
                      </p>
                    </div>
                    <span className="text-xs font-bold text-muted-foreground">
                      / {publicPriceUnit(trip.fromPrice?.basis)}
                    </span>
                  </div>
                </div>
              ) : trip.hidePriceOnLanding ? null : (
                <p className="mt-3 text-sm font-semibold text-muted-foreground pb-3 border-b border-border/70 dark:border-white/10">
                  <T source="Price on request" />
                </p>
              )}

              {/* Base Prices Breakdown if multiple age bands/tiers exist */}
              {!trip.hidePriceOnLanding && displayPrices.length > 0 && (
                <div className="mt-3.5 space-y-2 border-b border-border/70 pb-3.5 dark:border-white/10">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    <T source="Rates by traveler type" />
                  </p>
                  <dl className="divide-y divide-border/60 text-xs dark:divide-white/10">
                    {displayPrices.map((p, idx) => (
                      <div key={idx} className="flex items-center justify-between py-1.5">
                        <dt className="text-muted-foreground font-medium">
                          {localizedCode(p.chargeUnit === "UNIT" ? "ADULT" : p.chargeUnit, t)}
                        </dt>
                        <dd className="font-bold tabular-nums text-[#6f5716] dark:text-[#f3d982]">
                          {formatRate(p.amount, p.currencyCode, locale)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}

              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                <T source="Registered travel partners receive tier discounts and real-time seat inventory upon signing in." />
              </p>

              <div className="mt-5 space-y-2.5">
                {isPartner ? (
                  <Button
                    asChild
                    className="fp-primary-action w-full h-11 rounded-xl font-bold text-xs uppercase tracking-wider shadow-md active:scale-95 transition-all cursor-pointer"
                  >
                    <Link href={`/partner/products?tour=${encodeURIComponent(trip.code)}`}>
                      <Sparkles className="size-4" aria-hidden="true" />
                      <span><T source="Book in Partner Portal" /></span>
                      <ArrowRight className="size-4 rtl:rotate-180" aria-hidden="true" />
                    </Link>
                  </Button>
                ) : isPlatformAdmin ? (
                  <Button
                    asChild
                    className="fp-primary-action w-full h-11 rounded-xl font-bold text-xs uppercase tracking-wider shadow-md active:scale-95 transition-all cursor-pointer"
                  >
                    <Link href="/products">
                      <Sparkles className="size-4" aria-hidden="true" />
                      <span><T source="Manage in Catalog" /></span>
                      <ArrowRight className="size-4 rtl:rotate-180" aria-hidden="true" />
                    </Link>
                  </Button>
                ) : (
                  <Button
                    asChild
                    className="fp-primary-action w-full h-11 rounded-xl font-bold text-xs uppercase tracking-wider shadow-md active:scale-95 transition-all cursor-pointer"
                  >
                    <Link href={signInHref(trip)}>
                      <LogIn className="size-4" aria-hidden="true" />
                      <span><T source="Sign in to book" /></span>
                      <ArrowRight className="size-4 rtl:rotate-180" aria-hidden="true" />
                    </Link>
                  </Button>
                )}

                {!isSignedIn && (
                  <Button
                    asChild
                    variant="ghost"
                    className="w-full h-9 rounded-xl text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <Link href="/register">
                      <T source="Become a partner" />
                    </Link>
                  </Button>
                )}
              </div>

              {/* Trust Badges */}
              <div className="mt-5 pt-4 border-t border-[#e5decb] dark:border-white/10 space-y-2">
                <div className="flex items-center gap-2 text-[11px] font-medium text-[#4a4538] dark:text-white/80">
                  <CalendarCheck className="size-3.5 text-[#6f5716] dark:text-[#d4af37]" />
                  <span><T source="Submit online and track Admin confirmation" /></span>
                </div>
                <div className="flex items-center gap-2 text-[11px] font-medium text-[#4a4538] dark:text-white/80">
                  <Headphones className="size-3.5 text-[#6f5716] dark:text-[#d4af37]" />
                  <span><T source="24/7 Cairo operations support" /></span>
                </div>
              </div>
              </div>
            </section>

            {/* Booking Specifications Card */}
            <section className="rounded-2xl border border-border/80 bg-card p-5 shadow-xs">
              <h3 className={sectionHeadingClass}><T source="Booking information" /></h3>
              <dl className="mt-3 divide-y divide-border/60 text-sm dark:divide-white/10">
                <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <dt className="text-muted-foreground"><T source="Tour code" /></dt>
                  <dd className="break-all font-mono text-xs font-bold text-foreground bg-muted px-2 py-0.5 rounded-md">
                    {trip.code}
                  </dd>
                </div>
                {trip.bookingCutoffMinutes !== null && (
                  <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <dt className="text-muted-foreground"><T source="Booking cutoff" /></dt>
                    <dd className="font-semibold text-foreground">
                      <T
                        source="{hours} h before the tour time slot"
                        values={{ hours: formatTourHours(trip.bookingCutoffMinutes, locale) }}
                      />
                    </dd>
                  </div>
                )}
                {trip.ageBands && trip.ageBands.map((band) => (
                  <div key={band.code} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <dt className="text-muted-foreground">{localizedCode(band.code, t)}</dt>
                    <dd className="font-semibold text-foreground">
                      {band.maxAgeYears === null
                        ? t("{age}+ years", { age: band.minAgeYears ?? 0 })
                        : t("{min}–{max} years", { min: band.minAgeYears ?? 0, max: band.maxAgeYears })}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          </aside>
        </div>
      </div>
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
    </>
  );
}
