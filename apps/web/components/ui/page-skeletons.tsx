import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { T } from "@/components/localization-provider";

export function DashboardSkeleton() {
  return (
    <div className="space-y-6 sm:space-y-8 animate-in fade-in duration-300" role="status">
      <span className="sr-only"><T source="Loading page…" /></span>
      {/* Hero Banner Skeleton */}
      <div className="relative overflow-hidden rounded-3xl border border-border/70 bg-card/60 p-6 sm:p-8 backdrop-blur-xs">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-4 sm:gap-5">
            <Skeleton className="size-14 shrink-0 rounded-2xl" />
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <Skeleton className="h-8 w-60 sm:w-72 rounded-xl" />
                <Skeleton className="h-6 w-24 rounded-full" />
              </div>
              <Skeleton className="h-4 w-72 sm:w-96 max-w-full rounded-lg" />
              <div className="flex items-center gap-3 pt-1">
                <Skeleton className="h-6 w-36 rounded-full" />
                <Skeleton className="hidden sm:block h-4 w-28 rounded-lg" />
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 self-start lg:self-center">
            <Skeleton className="h-9.5 w-24 rounded-xl" />
            <Skeleton className="h-9.5 w-32 rounded-xl" />
            <Skeleton className="h-9.5 w-32 rounded-xl" />
          </div>
        </div>
      </div>

      {/* 4 KPI Metric Cards Skeleton */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="rounded-2xl border border-border/70 bg-card/60 p-5 shadow-xs space-y-3"
          >
            <div className="flex items-center justify-between">
              <Skeleton className="h-3.5 w-24 rounded-md" />
              <Skeleton className="size-9 rounded-xl" />
            </div>
            <div className="space-y-2">
              <Skeleton className="h-8 w-20 rounded-xl" />
              <div className="flex items-center justify-between">
                <Skeleton className="h-3.5 w-32 rounded-md" />
                <Skeleton className="size-4 rounded-full" />
              </div>
            </div>
          </div>
        ))}
      </section>

      {/* Main Dual Grid Skeleton */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(320px,1fr)]">
        {/* Left Column: Stream Skeleton */}
        <div className="space-y-6">
          <Card className="border-border/80 shadow-sm rounded-2xl overflow-hidden bg-card/60">
            <CardHeader className="p-4 sm:p-5 pb-3 border-b border-border/60 bg-muted/20">
              <div className="flex items-center justify-between gap-3">
                <Skeleton className="h-8 w-56 rounded-xl" />
                <Skeleton className="h-8 w-24 rounded-xl" />
              </div>
            </CardHeader>
            <CardContent className="p-4 sm:p-5 space-y-3">
              {[0, 1, 2, 3, 4].map((idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-border/60 p-3.5 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1.5 flex-1">
                    <div className="flex items-center gap-2">
                      <Skeleton className="h-4 w-28 rounded-md" />
                      <Skeleton className="h-4 w-16 rounded-full" />
                    </div>
                    <Skeleton className="h-4 w-48 rounded-md" />
                    <Skeleton className="h-3 w-36 rounded-md" />
                  </div>
                  <div className="flex items-center gap-2 self-end sm:self-center">
                    <Skeleton className="h-6 w-20 rounded-md" />
                    <Skeleton className="size-7 rounded-lg" />
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Workspaces Directory Skeleton */}
        <div className="space-y-6">
          <Card className="border-border/80 shadow-sm rounded-2xl overflow-hidden bg-card/60">
            <CardHeader className="p-4 sm:p-5 pb-3 border-b border-border/60 bg-muted/20 space-y-1">
              <Skeleton className="h-5 w-40 rounded-lg" />
              <Skeleton className="h-3.5 w-60 rounded-md" />
            </CardHeader>
            <CardContent className="space-y-2 p-3 sm:p-4">
              {[0, 1, 2, 3, 4, 5].map((idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-border/60 p-3 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 flex-1">
                    <Skeleton className="size-8.5 shrink-0 rounded-xl" />
                    <div className="space-y-1 flex-1">
                      <Skeleton className="h-4 w-32 rounded-md" />
                      <Skeleton className="h-3 w-48 max-w-full rounded-md" />
                    </div>
                  </div>
                  <Skeleton className="h-5 w-16 rounded-full" />
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

export function TablePageSkeleton({
  rowCount = 6,
}: Readonly<{ rowCount?: number }>) {
  return (
    <div className="space-y-6 animate-in fade-in duration-300" role="status">
      <span className="sr-only"><T source="Loading page…" /></span>
      {/* Page Header Skeleton */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1.5">
          <Skeleton className="h-8 w-52 rounded-xl" />
          <Skeleton className="h-4 w-80 max-w-full rounded-lg" />
        </div>
        <div className="flex items-center gap-2.5">
          <Skeleton className="h-9.5 w-24 rounded-xl" />
          <Skeleton className="h-9.5 w-32 rounded-xl" />
        </div>
      </div>

      {/* Filter Toolbar Skeleton */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/70 bg-card/60 p-3.5 shadow-xs">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <Skeleton className="h-9 w-64 max-w-full rounded-xl" />
          <Skeleton className="h-9 w-32 rounded-xl" />
          <Skeleton className="h-9 w-32 rounded-xl" />
        </div>
        <Skeleton className="h-9 w-24 rounded-xl" />
      </div>

      {/* Table Card Skeleton */}
      <Card className="border-border/80 shadow-sm rounded-2xl overflow-hidden bg-card/60">
        {/* Desktop View: Multi-column table skeleton */}
        <div className="hidden md:block">
          <div className="border-b border-border/60 bg-muted/30 p-3.5">
            <div className="grid grid-cols-5 gap-4">
              <Skeleton className="h-4 w-24 rounded-md" />
              <Skeleton className="h-4 w-32 rounded-md" />
              <Skeleton className="h-4 w-28 rounded-md" />
              <Skeleton className="h-4 w-20 rounded-md" />
              <Skeleton className="h-4 w-16 rounded-md ml-auto" />
            </div>
          </div>
          <div className="divide-y divide-border/50 p-1">
            {Array.from({ length: rowCount }).map((_, idx) => (
              <div key={idx} className="grid grid-cols-5 items-center gap-4 p-3.5">
                <Skeleton className="h-4 w-28 rounded-md" />
                <div className="space-y-1">
                  <Skeleton className="h-4 w-36 rounded-md" />
                  <Skeleton className="h-3 w-24 rounded-md" />
                </div>
                <Skeleton className="h-4 w-24 rounded-md" />
                <Skeleton className="h-5 w-20 rounded-full" />
                <Skeleton className="h-8 w-20 rounded-xl ml-auto" />
              </div>
            ))}
          </div>
        </div>

        {/* Mobile View: High-density stacked card skeletons */}
        <div className="space-y-3 p-3 md:hidden">
          {Array.from({ length: Math.min(rowCount, 4) }).map((_, idx) => (
            <div
              key={idx}
              className="rounded-2xl border border-border/80 bg-background/80 p-3.5 shadow-2xs space-y-3"
            >
              {/* Header row: ID / status pill */}
              <div className="flex items-center justify-between">
                <Skeleton className="h-4 w-24 rounded-md" />
                <Skeleton className="h-5 w-20 rounded-full" />
              </div>

              {/* Main title & subtitle */}
              <div className="space-y-1.5">
                <Skeleton className="h-5 w-3/4 rounded-md" />
                <Skeleton className="h-3.5 w-1/2 rounded-md opacity-70" />
              </div>

              {/* Meta row */}
              <div className="flex items-center gap-3 pt-0.5">
                <Skeleton className="h-3.5 w-24 rounded-md opacity-60" />
                <Skeleton className="h-3.5 w-20 rounded-md opacity-60" />
              </div>

              {/* Footer row: price/info on left, action button on right */}
              <div className="flex items-center justify-between pt-2.5 border-t border-border/50">
                <Skeleton className="h-4 w-24 rounded-md" />
                <Skeleton className="h-7 w-20 rounded-xl" />
              </div>
            </div>
          ))}
        </div>

        <div className="border-t border-border/60 p-3.5 flex items-center justify-between">
          <Skeleton className="h-4 w-36 rounded-md" />
          <div className="flex items-center gap-1.5">
            <Skeleton className="size-8 rounded-lg" />
            <Skeleton className="size-8 rounded-lg" />
          </div>
        </div>
      </Card>
    </div>
  );
}

export function FormPageSkeleton() {
  return (
    <div className="space-y-6 animate-in fade-in duration-300" role="status">
      <span className="sr-only"><T source="Loading page…" /></span>
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1.5">
          <Skeleton className="h-8 w-48 rounded-xl" />
          <Skeleton className="h-4 w-72 rounded-lg" />
        </div>
        <Skeleton className="h-9.5 w-28 rounded-xl" />
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-border/60 pb-2">
        <Skeleton className="h-9 w-28 rounded-xl" />
        <Skeleton className="h-9 w-28 rounded-xl" />
        <Skeleton className="h-9 w-28 rounded-xl" />
      </div>

      {/* Form Card */}
      <Card className="border-border/80 shadow-sm rounded-2xl overflow-hidden bg-card/60 p-6 space-y-6">
        <div className="space-y-2">
          <Skeleton className="h-5 w-40 rounded-lg" />
          <Skeleton className="h-3.5 w-64 rounded-md" />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Skeleton className="h-4 w-24 rounded-md" />
            <Skeleton className="h-10 w-full rounded-xl" />
          </div>
          <div className="space-y-2">
            <Skeleton className="h-4 w-28 rounded-md" />
            <Skeleton className="h-10 w-full rounded-xl" />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Skeleton className="h-4 w-32 rounded-md" />
            <Skeleton className="h-24 w-full rounded-xl" />
          </div>
        </div>

        <div className="border-t border-border/60 pt-4 flex justify-end">
          <Skeleton className="h-9.5 w-32 rounded-xl" />
        </div>
      </Card>
    </div>
  );
}

export function GeneralPageSkeleton() {
  return (
    <div className="space-y-6 animate-in fade-in duration-300" role="status">
      <span className="sr-only"><T source="Loading page…" /></span>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1.5">
          <Skeleton className="h-8 w-48 rounded-xl" />
          <Skeleton className="h-4 w-64 rounded-lg" />
        </div>
        <Skeleton className="h-9.5 w-28 rounded-xl" />
      </div>

      <Card className="border-border/80 shadow-sm rounded-2xl overflow-hidden bg-card/60 p-6 space-y-4">
        <Skeleton className="h-6 w-52 rounded-xl" />
        <Skeleton className="h-4 w-full max-w-xl rounded-md" />
        <Skeleton className="h-4 w-full max-w-md rounded-md" />
        <div className="pt-4 grid gap-4 sm:grid-cols-3">
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
        </div>
      </Card>
    </div>
  );
}
