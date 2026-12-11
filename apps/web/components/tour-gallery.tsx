"use client";

import { useEffect, useRef, useState } from "react";
import { Images, LoaderCircle, Maximize2, Star, X } from "lucide-react";
import { Dialog } from "radix-ui";

import { T, useLocalization, useT } from "@/components/localization-provider";
import { PublicCoverImage } from "@/components/public-cover-image";
import { cn } from "@/lib/utils";

export type TourGalleryPhoto = Readonly<{
  id: string;
  url: string;
  altText: string;
  isCover?: boolean | undefined;
}>;

type LightboxPhotos = typeof import("./tour-lightbox-photos").TourLightboxPhotos;
let photosModule: Promise<LightboxPhotos> | undefined;

function loadLightboxPhotos() {
  return photosModule ??= import("./tour-lightbox-photos").then(module => module.TourLightboxPhotos).catch(error => {
    photosModule = undefined;
    throw error;
  });
}

export function TourLightbox({
  photos,
  initialIndex = 0,
  open,
  onClose,
  tourName,
  opener,
}: Readonly<{
  photos: readonly TourGalleryPhoto[];
  initialIndex?: number;
  open: boolean;
  onClose: () => void;
  tourName?: string | undefined;
  opener?: HTMLElement | null;
}>) {
  const [index, setIndex] = useState(initialIndex);
  const activeIndex = index < photos.length ? index : 0;
  const { direction } = useLocalization();
  const t = useT();
  const previousFocus = useRef<HTMLElement | null>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [Photos, setPhotos] = useState<LightboxPhotos | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!open) return;
    let active = true;
    loadLightboxPhotos().then(component => { if (active) setPhotos(() => component); })
      .catch(() => { if (active) setLoadFailed(true); });
    return () => { active = false; };
  }, [open, attempt]);

  const current = photos[activeIndex];
  if (!current) return null;

  const previous = () => setIndex((activeIndex - 1 + photos.length) % photos.length);
  const next = () => setIndex((activeIndex + 1) % photos.length);

  return (
    <Dialog.Root open={open} onOpenChange={show => { if (!show) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-70 bg-black/95" />
        <Dialog.Content
          aria-describedby={undefined}
          data-lenis-prevent=""
          className="fixed inset-0 z-70 flex flex-col justify-between p-3 text-white outline-none select-none motion-safe:animate-in motion-safe:fade-in motion-safe:duration-150 sm:p-6"
          onOpenAutoFocus={event => {
            previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            event.preventDefault();
            closeButton.current?.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={event => {
            const target = opener?.isConnected ? opener : previousFocus.current;
            if (target?.isConnected) {
              event.preventDefault();
              target.focus({ preventScroll: true });
            }
          }}
          onClick={event => { if (event.target === event.currentTarget) onClose(); }}
          onKeyDown={event => {
            if (photos.length < 2 || event.altKey || event.ctrlKey || event.metaKey) return;
            if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
              event.preventDefault();
              if ((event.key === "ArrowLeft") === (direction !== "RTL")) previous();
              else next();
            }
          }}
        >
          <div className="flex items-center justify-between gap-3 text-white shrink-0">
            <div className="flex min-w-0 items-center gap-2.5">
              <Dialog.Title className={tourName ? "truncate text-sm font-bold text-white sm:max-w-md sm:text-base" : "sr-only"}>
                {tourName || t("Gallery")}
              </Dialog.Title>
              <span className="shrink-0 rounded-full bg-white/15 px-2.5 py-0.5 font-mono text-[10px] font-bold tabular-nums text-[#e6c55a]">
                {activeIndex + 1} / {photos.length}
              </span>
              {current.isCover && <span className="hidden shrink-0 items-center gap-1 rounded-full border border-[#d4af37]/40 bg-[#d4af37]/20 px-2.5 py-0.5 text-[10px] font-bold text-[#e6c55a] sm:inline-flex">
                <Star className="size-3" /><T source="Cover photo" />
              </span>}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {current.url.startsWith("/uploads/products/") && <a href={current.url} download
                className="rounded-full bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20">
                <T source="Download image" />
              </a>}
              <Dialog.Close ref={closeButton} aria-label={t("Close preview")}
                className="flex size-9 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-white/10 text-white hover:bg-white/20">
                <X className="size-5" />
              </Dialog.Close>
            </div>
          </div>
          {Photos ? <Photos photos={photos} index={activeIndex} onSelect={setIndex} handlePrev={previous} handleNext={next} tourName={tourName} />
            : loadFailed ? <div className="grid flex-1 place-items-center">
              <button type="button" className="rounded-full bg-white/10 px-4 py-2 text-sm text-white" onClick={() => {
                setLoadFailed(false);
                setAttempt(value => value + 1);
              }}><T source="Retry" /></button>
            </div> : <div role="status" aria-label={t("Loading image…")} className="grid flex-1 place-items-center">
            <LoaderCircle className="size-6 text-[#d4af37] motion-safe:animate-spin" />
            </div>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function TourGallery({
  photos,
  onOpenLightbox,
  tourName,
  maxVisible = 4,
}: Readonly<{
  photos?: readonly TourGalleryPhoto[] | undefined;
  onOpenLightbox?: ((index: number, opener: HTMLElement) => void) | undefined;
  tourName?: string | undefined;
  maxVisible?: number | undefined;
}>) {
  const [internalLightbox, setInternalLightbox] = useState<{ index: number; opener: HTMLElement } | null>(null);
  const t = useT();

  if (!photos?.length) return null;

  const handleOpen = (index: number, opener: HTMLElement) => {
    if (onOpenLightbox) {
      onOpenLightbox(index, opener);
    } else {
      setInternalLightbox({ index, opener });
    }
  };

  const visiblePhotos = photos.slice(0, maxVisible);
  const remainingCount = photos.length - maxVisible;

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm sm:text-base font-bold text-foreground flex items-center gap-2">
          <T source="Gallery" />
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground tabular-nums">
            {photos.length}
          </span>
        </h2>
        {photos.length > 1 && (
          <button
            type="button"
            onClick={event => handleOpen(0, event.currentTarget)}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#8a6d1f] hover:text-[#0b1329] dark:text-[#d4af37] dark:hover:text-white hover:underline transition-colors cursor-pointer"
          >
            <Maximize2 className="size-3" />
            <T source="View tour photos" />
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {visiblePhotos.map((photo, index) => {
          const isLastSlot = index === maxVisible - 1 && remainingCount > 0;

          if (isLastSlot) {
            return (
              <button
                key={photo.id}
                type="button"
                onClick={event => handleOpen(index, event.currentTarget)}
                className="group relative aspect-4/3 overflow-hidden rounded-2xl border border-border/80 bg-muted transition-all cursor-pointer hover:border-[#d4af37] hover:shadow-md select-none text-start"
              >
                <PublicCoverImage
                  src={photo.url}
                  alt={photo.altText}
                  sizes="(max-width: 639px) 45vw, (max-width: 1023px) 25vw, 240px"
                  className="size-full object-cover group-hover:scale-105 transition-transform duration-500 brightness-50"
                />
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-white p-2 text-center bg-black/40 backdrop-blur-2xs">
                  <Images className="size-5 text-[#d4af37] group-hover:scale-110 transition-transform" />
                  <span className="text-xs sm:text-sm font-bold tracking-tight">
                    +{remainingCount + 1}
                  </span>
                  <span className="text-[10px] font-bold text-white/90">
                    <T source="Tour photos" />
                  </span>
                </div>
              </button>
            );
          }

          return (
            <button
              key={photo.id}
              type="button"
              onClick={event => handleOpen(index, event.currentTarget)}
              className="group relative aspect-4/3 overflow-hidden rounded-2xl border border-border/80 bg-muted transition-all cursor-pointer hover:border-[#d4af37]/70 hover:shadow-xs text-start"
            >
              <PublicCoverImage
                src={photo.url}
                alt={photo.altText}
                sizes="(max-width: 639px) 45vw, (max-width: 1023px) 25vw, 240px"
                className="size-full object-cover group-hover:scale-105 transition-transform duration-500"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
              <div className="absolute bottom-2 end-2 opacity-0 group-hover:opacity-100 transition-opacity">
                <span
                  title={t("View tour photos")}
                  className="size-6 rounded-lg bg-black/70 backdrop-blur-xs text-white hover:text-[#e6c55a] flex items-center justify-center transition-colors pointer-events-none"
                >
                  <Maximize2 className="size-3" />
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {internalLightbox !== null && (
        <TourLightbox
          photos={photos}
          initialIndex={internalLightbox.index}
          opener={internalLightbox.opener}
          open={true}
          onClose={() => setInternalLightbox(null)}
          tourName={tourName}
        />
      )}
    </section>
  );
}
