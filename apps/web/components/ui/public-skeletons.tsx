import { Skeleton } from "@/components/ui/skeleton";
import { T } from "@/components/localization-provider";

export function PublicTripResultsSkeleton({ list = false }: { list?: boolean }) {
  return (
    <div className={list ? "space-y-4" : "grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3"} aria-hidden="true">
      {[0, 1, 2].map(index => (
        <div key={index} className={list
          ? "overflow-hidden rounded-2xl border bg-card md:grid md:grid-cols-[minmax(12rem,28%)_1fr]"
          : "overflow-hidden rounded-2xl border bg-card"}>
          <Skeleton className="aspect-[16/10] w-full rounded-none" />
          <div className="space-y-3 p-4">
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-3/4" />
            <Skeleton className="mt-5 h-8 w-28" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function PublicSupportSkeleton({ voucher = false }: { voucher?: boolean }) {
  return (
    <>
      <PublicHeaderSkeleton />
      <main className={voucher ? "mx-auto max-w-3xl space-y-6 px-6 py-12" : "mx-auto max-w-5xl space-y-6 px-6 py-12"}>
        <p role="status" className="sr-only"><T source={voucher ? "Verifying voucher…" : "Loading page…"} /></p>
        <Skeleton className="h-9 w-60 max-w-full" />
        <Skeleton className="h-4 w-96 max-w-full" />
        <div className={voucher ? "space-y-4 rounded-3xl border bg-card p-6" : "grid gap-4 sm:grid-cols-2 lg:grid-cols-3"}>
          {voucher ? (
            <>
              <Skeleton className="h-12 w-2/3" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-9 w-36" />
            </>
          ) : [0, 1, 2].map(index => <div key={index} className="space-y-2 rounded-xl border bg-card p-4">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-3 w-1/2" />
            <Skeleton className="h-3 w-2/3" />
          </div>)}
        </div>
      </main>
    </>
  );
}

/**
 * Shared public top navbar skeleton matching the public header.
 */
export function PublicHeaderSkeleton() {
  return (
    <header className="sticky top-0 z-40 border-b border-border/60 bg-white/96 text-foreground backdrop-blur-xl dark:border-white/10 dark:bg-[#070c1a]/96">
      <div className="mx-auto flex h-16 max-w-7xl xl:max-w-[88rem] 2xl:max-w-[94rem] items-center justify-between gap-4 px-4 sm:px-6 lg:h-20 lg:px-8">
        {/* Left: Brand Logo */}
        <div className="flex items-center xl:flex-1">
          <div className="flex items-center gap-3">
            <Skeleton className="size-9 rounded-xl" />
            <div className="hidden sm:block space-y-1">
              <Skeleton className="h-4 w-32 rounded-md" />
              <Skeleton className="h-2.5 w-24 rounded-md" />
            </div>
          </div>
        </div>

        {/* Center: Navigation tabs with animated shimmer underline spacing */}
        <nav className="hidden xl:flex items-center justify-center gap-6 2xl:gap-8">
          <Skeleton className="h-4 w-12 rounded-md" />
          <Skeleton className="h-4 w-24 rounded-md" />
          <Skeleton className="h-4 w-36 rounded-md" />
          <Skeleton className="h-4 w-24 rounded-md" />
        </nav>

        {/* Right: Controls & CTA */}
        <div className="flex items-center justify-end gap-3 xl:flex-1">
          <Skeleton className="size-9 rounded-full" />
          <Skeleton className="size-9 rounded-full" />
          <Skeleton className="hidden sm:block h-4 w-14 rounded-md" />
          <Skeleton className="hidden md:block h-10 w-40 rounded-full" />
        </div>
      </div>
    </header>
  );
}

/**
 * Public Landing Page Skeleton (/explore)
 */
export function PublicLandingSkeleton() {
  return (
    <div className="min-h-screen bg-background text-foreground motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300">
      <PublicHeaderSkeleton />
      <p role="status" className="sr-only"><T source="Loading page…" /></p>

      <main className="space-y-12 sm:space-y-16 pb-16">
        {/* Cinematic Hero Skeleton */}
        <section className="mx-auto max-w-7xl xl:max-w-[88rem] 2xl:max-w-[94rem] px-4 sm:px-6 lg:px-8 pt-4 sm:pt-6">
          <div className="relative flex min-h-[60vh] sm:min-h-[70vh] flex-col items-center justify-center overflow-hidden rounded-3xl border border-border/60 bg-gradient-to-b from-[#0b1329]/95 via-[#0b1329]/90 to-[#070c1a]/95 p-6 sm:p-12 lg:p-16 text-center shadow-2xl">
            <div className="relative z-10 mx-auto max-w-3xl space-y-5 flex flex-col items-center">
              {/* Category Eyebrow Pill */}
              <Skeleton className="h-7 w-56 rounded-full bg-white/10" />

              {/* Huge Bold Headline */}
              <div className="space-y-2.5 w-full flex flex-col items-center">
                <Skeleton className="h-10 sm:h-14 w-full max-w-2xl rounded-2xl bg-white/15" />
                <Skeleton className="h-8 sm:h-12 w-4/5 max-w-xl rounded-2xl bg-white/15" />
              </div>

              {/* Narrative Subtitle */}
              <Skeleton className="h-4 sm:h-5 w-3/4 max-w-lg rounded-lg bg-white/10" />

              {/* 2 CTA Buttons */}
              <div className="flex flex-wrap items-center justify-center gap-3.5 pt-4">
                <Skeleton className="h-12 w-44 rounded-full bg-[#d4af37]/30" />
                <Skeleton className="h-12 w-36 rounded-full bg-white/10" />
              </div>

              {/* Metric stats row */}
              <div className="flex flex-wrap items-center justify-center gap-6 pt-6 border-t border-white/10 mt-6 w-full max-w-md">
                <Skeleton className="h-4 w-28 rounded-md bg-white/10" />
                <Skeleton className="h-4 w-32 rounded-md bg-white/10" />
              </div>
            </div>
          </div>
        </section>

        {/* Featured Experiences Carousel Skeleton */}
        <section className="mx-auto max-w-7xl xl:max-w-[88rem] 2xl:max-w-[94rem] px-4 sm:px-6 lg:px-8 space-y-6">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div className="space-y-2">
              <Skeleton className="h-4 w-28 rounded-md" />
              <Skeleton className="h-8 w-64 rounded-xl" />
            </div>
            <Skeleton className="h-9 w-28 rounded-full" />
          </div>

          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="overflow-hidden rounded-2xl border border-border/70 bg-card/60 p-3 shadow-xs space-y-3"
              >
                <Skeleton className="aspect-[4/3] w-full rounded-xl" />
                <div className="space-y-2 p-1">
                  <div className="flex items-center justify-between">
                    <Skeleton className="h-4 w-20 rounded-md" />
                    <Skeleton className="h-4 w-16 rounded-md" />
                  </div>
                  <Skeleton className="h-5 w-44 rounded-md" />
                  <div className="flex items-center justify-between pt-2 border-t border-border/50">
                    <Skeleton className="h-4 w-24 rounded-md" />
                    <Skeleton className="h-7 w-20 rounded-full" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}

/**
 * Public Trips Catalog Page Skeleton (/explore/trips)
 */
export function PublicTripsCatalogSkeleton() {
  return (
    <div className="min-h-screen bg-background text-foreground motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300">
      <PublicHeaderSkeleton />
      <p role="status" className="sr-only"><T source="Loading page…" /></p>

      <main className="mx-auto max-w-7xl xl:max-w-[88rem] 2xl:max-w-[94rem] px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8">
        {/* Page Header */}
        <div className="space-y-3">
          <div className="inline-flex items-center gap-2">
            <Skeleton className="h-6 w-32 rounded-full" />
          </div>
          <Skeleton className="h-9 sm:h-12 w-80 max-w-full rounded-2xl" />
          <Skeleton className="h-4 w-full max-w-xl rounded-lg" />
        </div>

        {/* Filter Toolbar Skeleton */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/80 bg-card/60 p-3.5 shadow-xs">
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <Skeleton className="h-11 w-64 sm:w-72 max-w-full rounded-2xl" />
            <Skeleton className="h-11 w-36 rounded-2xl" />
            <Skeleton className="h-11 w-36 rounded-2xl" />
            <Skeleton className="h-11 w-24 rounded-2xl" />
          </div>
          <Skeleton className="h-11 w-20 rounded-2xl" />
        </div>

        {/* Tour Grid (8 cards) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5 sm:gap-6">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
            <div
              key={idx}
              className="overflow-hidden rounded-2xl border border-border/70 bg-card/60 p-3 shadow-xs space-y-3"
            >
              <Skeleton className="aspect-[4/3] w-full rounded-xl" />
              <div className="space-y-2 p-1">
                <div className="flex items-center justify-between">
                  <Skeleton className="h-3.5 w-20 rounded-md" />
                  <Skeleton className="h-3.5 w-16 rounded-md" />
                </div>
                <Skeleton className="h-5 w-44 rounded-md" />
                <Skeleton className="h-3.5 w-32 rounded-md" />
                <div className="flex items-center justify-between pt-2 border-t border-border/50">
                  <Skeleton className="h-4 w-20 rounded-md" />
                  <Skeleton className="h-7 w-20 rounded-full" />
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Centered Pagination Placeholder */}
        <div className="flex items-center justify-center pt-4">
          <Skeleton className="h-11 w-60 rounded-2xl" />
        </div>
      </main>
    </div>
  );
}

/**
 * Public Trip Detail Page Skeleton (/explore/trips/[code])
 */
export function PublicTripDetailSkeleton() {
  return (
    <div className="min-h-screen bg-background text-foreground motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300">
      <PublicHeaderSkeleton />
      <p role="status" className="sr-only"><T source="Loading tour details" /></p>

      <main className="mx-auto max-w-7xl xl:max-w-[88rem] px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8">
        {/* Back Link / Breadcrumb */}
        <div className="flex items-center gap-2">
          <Skeleton className="h-4 w-28 rounded-md" />
        </div>

        {/* 2-Column Detail Layout */}
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1.4fr)_minmax(320px,0.85fr)]">
          {/* Left Column: Media & Information */}
          <div className="space-y-6">
            <Skeleton className="aspect-[16/9] w-full rounded-3xl" />

            {/* Quick Specs Chips */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 rounded-2xl border border-border/70 bg-card/60">
              {[0, 1, 2, 3].map((idx) => (
                <div key={idx} className="space-y-1">
                  <Skeleton className="h-3 w-16 rounded-md" />
                  <Skeleton className="h-4 w-24 rounded-md" />
                </div>
              ))}
            </div>

            {/* Title & Description */}
            <div className="space-y-3 pt-2">
              <Skeleton className="h-8 sm:h-10 w-3/4 rounded-2xl" />
              <div className="space-y-2 pt-2">
                <Skeleton className="h-4 w-full rounded-md" />
                <Skeleton className="h-4 w-full rounded-md" />
                <Skeleton className="h-4 w-4/5 rounded-md" />
              </div>
            </div>

            {/* Inclusions / Highlights */}
            <div className="rounded-2xl border border-border/70 bg-card/60 p-6 space-y-4">
              <Skeleton className="h-6 w-36 rounded-xl" />
              <div className="grid sm:grid-cols-2 gap-3">
                {[0, 1, 2, 3].map((idx) => (
                  <div key={idx} className="flex items-center gap-2.5">
                    <Skeleton className="size-4 rounded-full" />
                    <Skeleton className="h-4 w-40 rounded-md" />
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right Column: Sticky Wholesale Rate Card */}
          <div className="space-y-6">
            <div className="sticky top-24 rounded-3xl border border-border/80 bg-card/90 p-6 sm:p-8 space-y-6 shadow-xl backdrop-blur-md">
              <div className="flex items-center justify-between">
                <Skeleton className="h-4 w-28 rounded-md" />
                <Skeleton className="h-6 w-24 rounded-full" />
              </div>

              <div className="space-y-2">
                <Skeleton className="h-3.5 w-16 rounded-md" />
                <Skeleton className="h-10 w-44 rounded-xl" />
                <Skeleton className="h-3 w-32 rounded-md" />
              </div>

              <div className="space-y-3 border-t border-border/60 pt-4">
                {[0, 1].map((idx) => (
                  <div key={idx} className="flex items-center justify-between">
                    <Skeleton className="h-4 w-20 rounded-md" />
                    <Skeleton className="h-4 w-24 rounded-md" />
                  </div>
                ))}
              </div>

              <Skeleton className="h-12 w-full rounded-full" />

              <div className="space-y-2 border-t border-border/60 pt-4">
                <div className="flex items-center gap-2">
                  <Skeleton className="size-4 rounded-full" />
                  <Skeleton className="h-3.5 w-48 rounded-md" />
                </div>
                <div className="flex items-center gap-2">
                  <Skeleton className="size-4 rounded-full" />
                  <Skeleton className="h-3.5 w-44 rounded-md" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
