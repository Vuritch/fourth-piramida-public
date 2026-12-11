"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { ImageOff } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Catalog covers can come from same-origin uploads or arbitrary HTTPS hosts.
 * Same-origin files go through the Next image optimizer; remote URLs keep the
 * plain image fallback so a partner-controlled host can never break rendering.
 */
export function PublicCoverImage({
  src,
  alt,
  sizes,
  className,
  priority = false,
  fade = true,
  onError,
}: Readonly<{
  src: string;
  alt: string;
  sizes: string;
  className?: string | undefined;
  priority?: boolean;
  fade?: boolean;
  onError?: () => void;
}>) {
  const [settled, setSettled] = useState<{ source: string; failed: boolean } | null>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const shouldFade = fade && !priority;
  const loaded = settled?.source === src && !settled.failed;
  const failed = settled?.source === src && settled.failed;

  useEffect(() => {
    if (shouldFade && imgRef.current?.complete && imgRef.current.naturalWidth > 0) {
      setSettled({ source: src, failed: false });
    }
  }, [src, shouldFade]);

  const canOptimize = src.startsWith("/") && !src.startsWith("//");
  const handleLoad = () => setSettled({ source: src, failed: false });
  const handleError = () => { setSettled({ source: src, failed: true }); onError?.(); };

  return (
    <>
      {failed && <span role={alt ? "img" : undefined} aria-label={alt || undefined}
        className={cn("absolute inset-0 grid place-items-center bg-muted text-muted-foreground", className)}>
        <ImageOff size={20} aria-hidden="true" />
      </span>}
      {shouldFade && !loaded && !failed && (
        <span
          className="absolute inset-0 bg-muted/70 dark:bg-white/5 pointer-events-none"
          aria-hidden="true"
        />
      )}
      {failed ? null : canOptimize ? (
        <Image
          ref={imgRef}
          src={src}
          alt={alt}
          fill
          sizes={sizes}
          quality={75}
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : undefined}
          className={cn(
            className,
            shouldFade && (loaded ? "opacity-100" : "opacity-0"),
            shouldFade && "motion-safe:transition-opacity motion-safe:duration-200"
          )}
          onLoad={shouldFade ? handleLoad : undefined}
          onError={handleError}
        />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- external catalog images are arbitrary HTTPS hosts
        <img
          ref={imgRef}
          src={src}
          alt={alt}
          sizes={sizes}
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : undefined}
          decoding="async"
          className={cn(
            className,
            shouldFade && (loaded ? "opacity-100" : "opacity-0"),
            shouldFade && "motion-safe:transition-opacity motion-safe:duration-200"
          )}
          onLoad={shouldFade ? handleLoad : undefined}
          onError={handleError}
        />
      )}
    </>
  );
}
