"use client";

import { useEffect, useRef, useState, type ImgHTMLAttributes, type ReactNode } from "react";
import { LoaderCircle, ImageOff } from "lucide-react";
import { cn } from "@/lib/utils";
import { T, useT } from "@/components/localization-provider";
import { getImageProps } from "next/image";

export interface ModernImageProps
  extends Omit<ImgHTMLAttributes<HTMLImageElement>, "onLoad" | "onError" | "src"> {
  src?: string | null | undefined;
  alt?: string | undefined;
  containerClassName?: string | undefined;
  loadingLabel?: string | undefined;
  showShimmer?: boolean | undefined;
  showLoader?: boolean | undefined;
  fallbackIcon?: ReactNode | undefined;
  fallbackText?: string | undefined;
  priority?: boolean | undefined;
  optimizePublic?: boolean | undefined;
  onLoaded?: (() => void) | undefined;
  onError?: (() => void) | undefined;
  children?: ReactNode | undefined;
}

/**
 * ModernImage provides an ultra-modern, luxury loading state (shimmer + spinner + smooth fade-in)
 * while images are being fetched or rendered by the browser. It handles browser cache instantly,
 * prevents Cumulative Layout Shift, and gracefully falls back on error.
 */
export function ModernImage({
  src,
  alt = "",
  className,
  containerClassName,
  loadingLabel,
  showShimmer = true,
  showLoader = true,
  fallbackIcon,
  fallbackText,
  priority = false,
  optimizePublic = false,
  onLoaded,
  onError,
  children,
  ...imageProps
}: Readonly<ModernImageProps>) {
  const translateUi = useT();
  const [status, setStatus] = useState<"loading" | "loaded" | "error">(() => (src ? "loading" : "error"));
  const imgRef = useRef<HTMLImageElement | null>(null);
  const optimized = optimizePublic && src && src.startsWith("/uploads/products/")
    ? getImageProps({ src, alt, width: Number(imageProps.width) || 400, height: Number(imageProps.height) || 300,
      ...(imageProps.sizes ? { sizes: imageProps.sizes } : {}), quality: 75 }).props : {};

  useEffect(() => {
    if (!src) {
      setStatus("error");
      return;
    }

    // If image is already fully loaded in memory/cache, transition immediately
    if (imgRef.current?.complete && imgRef.current.naturalWidth > 0) {
      setStatus("loaded");
    } else {
      setStatus("loading");
    }
  }, [src]);

  const handleLoad = () => {
    setStatus("loaded");
    onLoaded?.();
  };

  const handleError = () => {
    setStatus("error");
    onError?.();
  };

  return (
    <div
      className={cn(
        "relative overflow-hidden bg-muted/60 dark:bg-muted/30",
        containerClassName,
      )}
    >
      {src ? (
        <img
          ref={imgRef}
          src={src}
          {...optimized}
          alt={alt}
          loading={priority ? "eager" : (imageProps.loading ?? "lazy")}
          decoding={imageProps.decoding ?? "async"}
          onLoad={handleLoad}
          onError={handleError}
          className={cn(
            "h-full w-full object-cover transition-all duration-700 ease-out",
            status === "loaded" ? "opacity-100 blur-0 scale-100" : "opacity-0 blur-xs scale-[1.02]",
            className,
          )}
          {...imageProps}
        />
      ) : null}

      {/* Modern Luxury Loading State */}
      {status === "loading" && (
        <div
          role="status"
          aria-label={loadingLabel || translateUi("Loading image…")}
          className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2.5 bg-muted/70 backdrop-blur-[2px] transition-opacity duration-500 pointer-events-none select-none dark:bg-black/50"
        >
          {showShimmer && (
            <div
              className="absolute inset-0 -translate-x-full animate-skeleton-shimmer bg-linear-to-r from-transparent via-white/25 dark:via-white/10 to-transparent pointer-events-none"
              aria-hidden="true"
            />
          )}
          {showLoader && (
            <div className="relative flex flex-col items-center gap-2">
              <div className="flex size-10 items-center justify-center rounded-2xl bg-[#0b1329]/80 backdrop-blur-md border border-[#d4af37]/40 text-[#e6c55a] shadow-xl shadow-black/20">
                <LoaderCircle className="size-5 animate-spin text-[#d4af37]" />
              </div>
              {loadingLabel && (
                <span className="rounded-full bg-[#0b1329]/85 backdrop-blur-xs px-2.5 py-0.5 text-[11px] font-semibold text-white/95 border border-white/10 shadow-xs tracking-wide">
                  {loadingLabel}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* Modern Error Fallback */}
      {status === "error" && (
        <div
          role="alert"
          className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-muted/80 p-4 text-center select-none dark:bg-muted/40"
        >
          <div className="flex size-9 items-center justify-center rounded-xl bg-destructive/10 text-destructive border border-destructive/20">
            {fallbackIcon || <ImageOff className="size-4" />}
          </div>
          <p className="text-xs font-semibold text-foreground/80">
            {fallbackText || <T source="Image unavailable" />}
          </p>
          {alt ? (
            <p className="text-[10px] text-muted-foreground line-clamp-1 max-w-[200px]">
              {alt}
            </p>
          ) : null}
        </div>
      )}

      {/* Children Overlays (e.g., badges, action buttons, gradient overlays) */}
      {children}
    </div>
  );
}
