"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MapPin, Pause, Play } from "lucide-react";

import { T, useT } from "@/components/localization-provider";
import { cn } from "@/lib/utils";

const heroVideos = {
  desktop: "/media/hero/video/egypt-desktop-e6b50bc0833b.mp4",
  mobile: "/media/hero/video/egypt-mobile-69488b84277b.mp4",
};
const portraitPoster = "/media/hero/giza-pyramids-portrait-9b9e79449af1.avif";
const portraitMedia = "(max-width: 639px) and (orientation: portrait)";
const posterSources = "/media/hero/giza-pyramids-640.webp 640w, /media/hero/giza-pyramids.webp 1280w";

const scenes = [
  { label: "Giza Pyramids" },
  { label: "Luxor" },
  { label: "Red Sea" },
] as const;

type BrowserConnection = EventTarget & { saveData?: boolean; effectiveType?: string };
type PlaybackMode = "auto" | "manual" | "paused";

export function HeroVideo() {
  const containerRef = useRef<HTMLDivElement>(null);
  const posterRef = useRef<HTMLImageElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const t = useT();
  const [mode, setMode] = useState<PlaybackMode>("auto");
  const [allowAutoplay, setAllowAutoplay] = useState(false);
  const [posterReady, setPosterReady] = useState(false);
  const [inView, setInView] = useState(false);
  const [tabVisible, setTabVisible] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [hasFrame, setHasFrame] = useState(false);
  const [scene, setScene] = useState(0);

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const connection = (navigator as Navigator & { connection?: BrowserConnection }).connection;
    const update = () => {
      const slow = ["slow-2g", "2g", "3g"].includes(connection?.effectiveType ?? "");
      setAllowAutoplay(!motion.matches && !connection?.saveData && !slow);
    };
    update();
    motion.addEventListener("change", update);
    connection?.addEventListener?.("change", update);
    return () => {
      motion.removeEventListener("change", update);
      connection?.removeEventListener?.("change", update);
    };
  }, []);

  useEffect(() => {
    const poster = posterRef.current;
    if (!poster) return;
    let active = true;
    const settle = () => {
      void poster.decode().catch(() => {}).then(() => {
        if (active) setPosterReady(true);
      });
    };
    if (poster.complete) settle();
    else {
      poster.addEventListener("load", settle, { once: true });
      poster.addEventListener("error", settle, { once: true });
    }
    return () => {
      active = false;
      poster.removeEventListener("load", settle);
      poster.removeEventListener("error", settle);
    };
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    if (typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      setInView(Boolean(entry?.isIntersecting && entry.intersectionRatio >= 0.05));
    }, { threshold: 0.05 });
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const update = () => setTabVisible(!document.hidden);
    update();
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);

  const stopOnError = useCallback(() => {
    setHasFrame(false);
    setPlaying(false);
    setMode("paused");
  }, []);

  const startPlayback = useCallback(() => {
    const video = videoRef.current;
    if (!video || !video.paused) return;
    // Select one version per visit and keep the buffered clip for resume and loop.
    if (!video.hasAttribute("src")) {
      video.src = window.matchMedia("(max-width: 767px)").matches ? heroVideos.mobile : heroVideos.desktop;
    } else if (video.error) {
      video.load();
    }
    video.muted = true;
    void video.play().catch((error: unknown) => {
      if (!(error instanceof DOMException && error.name === "AbortError")) stopOnError();
    });
  }, [stopOnError]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const shouldPlay = inView && tabVisible && (mode === "manual" || (mode === "auto" && allowAutoplay && posterReady));
    if (!shouldPlay) {
      video.pause();
      return;
    }
    if (mode === "manual" || video.hasAttribute("src")) {
      startPlayback();
      return;
    }

    let idle: number | undefined;
    let timer: number | undefined;
    const schedulePlayback = () => {
      if (typeof window.requestIdleCallback === "function") {
        idle = window.requestIdleCallback(startPlayback, { timeout: 1200 });
      } else {
        timer = window.setTimeout(startPlayback, 160);
      }
    };
    const frame = window.requestAnimationFrame(() => {
      if (window.matchMedia("(max-width: 767px)").matches) {
        // Give the poster and initial controls a chance to paint before decoding video.
        timer = window.setTimeout(schedulePlayback, 450);
      } else {
        schedulePlayback();
      }
    });
    return () => {
      window.cancelAnimationFrame(frame);
      if (idle !== undefined) window.cancelIdleCallback(idle);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [allowAutoplay, inView, mode, posterReady, startPlayback, tabVisible]);

  function togglePlayback() {
    const video = videoRef.current;
    if (!video) return;
    if (!video.paused) {
      setMode("paused");
      video.pause();
    } else {
      setMode("manual");
      // Start inside the gesture so browsers with stricter autoplay policies can play it.
      startPlayback();
    }
  }

  const mediaLayer = "pointer-events-none absolute inset-0 size-full object-cover";
  return (
    <>
      <link rel="preload" as="image" media={portraitMedia} type="image/avif" href={portraitPoster} fetchPriority="high" />
      <link rel="preload" as="image" media="(min-width: 640px)" imageSrcSet={posterSources} imageSizes="100vw" fetchPriority="high" />
      <div ref={containerRef} aria-hidden="true" className="absolute inset-0 -z-20 overflow-hidden bg-[#070c1a]">
        <picture>
          <source media={portraitMedia} type="image/avif" srcSet={portraitPoster} />
          <source media="(max-width: 639px)" sizes="100vw"
            srcSet="/media/hero/giza-pyramids-640.webp 640w, /media/hero/giza-pyramids-960-a4dd9b260c54.webp 960w" />
        {/* eslint-disable-next-line @next/next/no-img-element -- eager responsive poster for the hero */}
        <img
          ref={posterRef}
          src="/media/hero/giza-pyramids.webp"
          srcSet={posterSources}
          sizes="100vw"
          alt=""
          loading="eager"
          fetchPriority="high"
          decoding="async"
          className={cn(mediaLayer, "scale-105")}
        />
        </picture>
        <video
          ref={videoRef}
          className={cn(mediaLayer, "motion-safe:transition-opacity motion-safe:duration-500", hasFrame ? "opacity-100" : "opacity-0")}
          muted
          playsInline
          loop
          preload="none"
          disablePictureInPicture
          disableRemotePlayback
          onPlay={() => setPlaying(true)}
          onPlaying={() => setHasFrame(true)}
          onPause={() => setPlaying(false)}
          onError={stopOnError}
          onTimeUpdate={({ currentTarget }) => {
            // Change the label halfway through each fade baked into the nine-second cut.
            const time = currentTarget.currentTime;
            const next = time < 3.75 || time >= 8.75 ? 0 : time < 5.75 ? 1 : 2;
            if (scene !== next) setScene(next);
          }}
        />
        {hasFrame && (
          <span className="absolute bottom-6 end-6 z-10 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#0b1329]/70 px-3.5 py-1.5 text-[11px] font-bold uppercase tracking-[0.2em] text-[#e6c55a] shadow-lg backdrop-blur-md sm:bottom-8 sm:end-8">
            <MapPin className="size-3.5 text-[#d4af37]" aria-hidden="true" />
            <T source={scenes[scene]!.label} />
          </span>
        )}
      </div>

      <button
        type="button"
        onClick={togglePlayback}
        aria-label={playing ? t("Pause video") : t("Play video")}
        className="fp-selected-control absolute bottom-6 start-6 z-10 flex min-h-11 items-center gap-2 rounded-full border border-white/30 bg-[#0b1329]/80 px-3.5 text-xs font-semibold text-white/90 shadow-lg backdrop-blur-md transition-all hover:border-[#d4af37] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37] focus-visible:ring-offset-2 focus-visible:ring-offset-[#070c1a] active:scale-95 cursor-pointer"
      >
        {playing ? <Pause className="size-3.5 text-[#d4af37]" aria-hidden="true" /> : <Play className="size-3.5 text-[#d4af37]" aria-hidden="true" />}
        <T source={playing ? "Pause video" : "Play video"} />
      </button>
    </>
  );
}
