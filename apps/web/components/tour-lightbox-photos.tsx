import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, LoaderCircle } from "lucide-react";
import { getImageProps } from "next/image";

import { useT } from "@/components/localization-provider";
import { PublicCoverImage } from "@/components/public-cover-image";
import type { TourGalleryPhoto } from "@/components/tour-gallery";
import { cn } from "@/lib/utils";

export function TourLightboxPhotos({ photos, index, onSelect, handlePrev, handleNext, tourName }: Readonly<{
  photos: readonly TourGalleryPhoto[];
  index: number;
  onSelect: (index: number) => void;
  handlePrev: () => void;
  handleNext: () => void;
  tourName?: string | undefined;
}>): ReactNode {
  const current = photos[index] ?? photos[0]!;
  const [settledUrl, setSettledUrl] = useState<string | null>(null);
  const [activeThumbnails, setActiveThumbnails] = useState<ReadonlySet<number>>(() => new Set());
  const imgRef = useRef<HTMLImageElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const t = useT();
  const imageLoading = settledUrl !== current.url;

  useEffect(() => {
    if (imgRef.current?.complete && imgRef.current.naturalWidth > 0) setSettledUrl(current.url);
  }, [current.url]);

  useEffect(() => {
    const strip = stripRef.current;
    if (!strip || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(entries => {
      const shown = entries.filter(entry => entry.isIntersecting);
      if (!shown.length) return;
      setActiveThumbnails(previous => {
        const visible = new Set(previous);
        for (const entry of shown) visible.add(Number((entry.target as HTMLElement).dataset["thumbnail"]));
        return visible;
      });
      for (const entry of shown) observer.unobserve(entry.target);
    }, { root: strip, threshold: 0.15 });
    for (const button of strip.querySelectorAll("[data-thumbnail]")) observer.observe(button);
    return () => observer.disconnect();
  }, [photos]);

  useEffect(() => {
    const strip = stripRef.current;
    const selected = strip?.querySelector('[aria-current="true"]');
    if (!strip || !selected) return;
    const bounds = strip.getBoundingClientRect();
    const photo = selected.getBoundingClientRect();
    if (photo.right > bounds.right) strip.scrollBy({ left: photo.right - bounds.right + 8 });
    else if (photo.left < bounds.left) strip.scrollBy({ left: photo.left - bounds.left - 8 });
  }, [index]);

  const responsive = current.url.startsWith("/uploads/products/")
    ? getImageProps({ src: current.url, alt: "", width: 1280, height: 960, sizes: "(max-width: 640px) 90vw, (max-width: 1280px) 85vw, 1100px" }).props
    : null;

  return (
    <>
      {/* Center Viewport */}
      <div className="relative flex flex-1 items-center justify-center min-h-0 my-3">
        {photos.length > 1 && (
          <button
            type="button"
            onClick={handlePrev}
            className="absolute start-2 sm:start-4 z-20 size-10 sm:size-12 rounded-full bg-black/60 hover:bg-[#d4af37] text-white hover:text-[#0b1329] border border-white/20 hover:border-[#d4af37] flex items-center justify-center transition-all cursor-pointer shadow-xl backdrop-blur-xs group"
            aria-label={t("Previous")}
          >
            <ChevronLeft className="size-6 group-hover:scale-110 transition-transform rtl:rotate-180" />
          </button>
        )}

        <div className="relative flex items-center justify-center max-w-full max-h-full">
          {imageLoading && (
            <div
              role="status"
              aria-label={t("Loading image…")}
              className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 select-none pointer-events-none"
            >
              <div className="size-12 rounded-full bg-black/70 backdrop-blur-md border border-white/20 flex items-center justify-center shadow-2xl">
                <LoaderCircle className="size-6 text-[#d4af37] motion-safe:animate-spin" />
              </div>
            </div>
          )}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            ref={imgRef}
            fetchPriority="high"
            key={current.url}
            src={responsive?.src ?? current.url}
            srcSet={responsive?.srcSet}
            sizes={responsive?.sizes}
            decoding="async"
            alt={current.altText || tourName || "Tour photo"}
            onLoad={() => setSettledUrl(current.url)}
            onError={() => setSettledUrl(current.url)}
            className={cn(
              "max-h-[68vh] sm:max-h-[75vh] w-auto max-w-[90vw] object-contain rounded-2xl shadow-2xl select-none motion-safe:transition-opacity motion-safe:duration-150",
              imageLoading ? "opacity-0" : "opacity-100"
            )}
          />
        </div>

        {photos.length > 1 && (
          <button
            type="button"
            onClick={handleNext}
            className="absolute end-2 sm:end-4 z-20 size-10 sm:size-12 rounded-full bg-black/60 hover:bg-[#d4af37] text-white hover:text-[#0b1329] border border-white/20 hover:border-[#d4af37] flex items-center justify-center transition-all cursor-pointer shadow-xl backdrop-blur-xs group"
            aria-label={t("Next")}
          >
            <ChevronRight className="size-6 group-hover:scale-110 transition-transform rtl:rotate-180" />
          </button>
        )}
      </div>

      {/* Bottom Footer: Caption + Filmstrip */}
      <div className="flex flex-col items-center gap-2.5 text-center z-10 shrink-0">
        {current.altText && (
          <p className="text-xs text-white/85 max-w-xl truncate px-3 py-1 rounded-full bg-black/50 backdrop-blur-xs border border-white/10">
            {current.altText}
          </p>
        )}

        {photos.length > 1 && (
          <div ref={stripRef} className="flex items-center gap-2 overflow-x-auto max-w-full py-1 px-2 [scrollbar-width:none]">
            {photos.map((p, i) => {
              const isActive = i === index;
              return (
                <button
                  key={p.id}
                  data-thumbnail={i}
                  aria-current={isActive ? "true" : undefined}
                  type="button"
                  onClick={() => onSelect(i)}
                  className={cn(
                    "relative size-12 sm:size-14 shrink-0 overflow-hidden rounded-xl border-2 transition-all cursor-pointer bg-white/5",
                    isActive
                      ? "border-[#d4af37] scale-105 shadow-md shadow-[#d4af37]/30 ring-2 ring-[#d4af37]/50"
                      : "border-white/20 opacity-50 hover:opacity-100 hover:border-white/60"
                  )}
                  aria-label={`${p.altText || t("Tour photos")} ${i + 1}`}
                >
                  {(Math.abs(i - index) <= 1 || activeThumbnails.has(i)) && <PublicCoverImage
                    src={p.url}
                    alt=""
                    sizes="(max-width: 639px) 48px, 56px"
                    className="size-full object-cover"
                  />}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
