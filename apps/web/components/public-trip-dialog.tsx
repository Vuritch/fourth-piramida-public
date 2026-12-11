"use client";
import { useEffect, useImperativeHandle, useState, type Ref } from "react";
import { apiFetch, requestErrorMessage } from "@/lib/api-fetch";
import type { PublicTrip } from "@/lib/public-catalog";
import { useLocalization, T } from "./localization-provider";
import { loadTripDetails, TripCover, TripDetailsDialog, type TripDetailsBody } from "./public-trip-details";
import { Button } from "./ui/button";
import { Skeleton } from "./ui/skeleton";

type PublicTripSelection = Readonly<{
  code: string;
  name?: string;
  coverImage?: PublicTrip["coverImage"];
  opener: HTMLElement | null;
  read?: PublicTripRead;
}>;

type PublicTripRead = Readonly<{ key: string; controller: AbortController; promise: Promise<PublicTrip> }>;
const recentTrips = new Map<string, { trip: PublicTrip; expires: number }>();
const recentTripLifetimeMs = 15_000;

function readPublicTrip(code: string, locale: string): PublicTripRead {
  const key = JSON.stringify([locale, code]);
  const controller = new AbortController();
  const cached = recentTrips.get(key);
  recentTrips.delete(key);
  if (cached && cached.expires > Date.now()) {
    recentTrips.set(key, cached);
    return { key, controller, promise: Promise.resolve(cached.trip) };
  }
  const promise = apiFetch<PublicTrip>(`/api/public/catalog/trips/${encodeURIComponent(code)}?locale=${encodeURIComponent(locale)}`, { signal: controller.signal }, 8000)
    .then(trip => {
      if (!controller.signal.aborted) {
        recentTrips.set(key, { trip, expires: Date.now() + recentTripLifetimeMs });
        const oldest = recentTrips.keys().next().value;
        if (recentTrips.size > 20 && oldest !== undefined) recentTrips.delete(oldest);
      }
      return trip;
    });
  return { key, controller, promise };
}

function selectPublicTrip(trip: PublicTrip, opener: HTMLElement, locale: string): PublicTripSelection {
  const read = readPublicTrip(trip.code, locale);
  void read.promise.catch(() => {});
  void loadTripDetails().catch(() => {});
  return { code: trip.code, name: trip.name, coverImage: trip.coverImage, opener, read };
}

export type PublicTripDialogHandle = Readonly<{ open: (trip: PublicTrip, opener: HTMLElement) => void }>;

export function PublicTripDialogController({ ref, initialTripCode }: Readonly<{
  ref: Ref<PublicTripDialogHandle>;
  initialTripCode?: string;
}>) {
  const { locale } = useLocalization();
  const [selection, setSelection] = useState<PublicTripSelection | null>(
    initialTripCode ? { code: initialTripCode, opener: null } : null,
  );
  useImperativeHandle(ref, () => ({
    open(trip, opener) {
      setSelection(selectPublicTrip(trip, opener, locale));
    },
  }), [locale]);

  return selection && <PublicTripDialog selection={selection} onClose={() => setSelection(null)} />;
}

function PublicTripDialog({ selection, onClose }: Readonly<{ selection: PublicTripSelection; onClose: () => void }>) {
  const { code, name, coverImage, opener, read } = selection;
  const { locale, t } = useLocalization();
  const [result, setResult] = useState<{ key: string; trip: PublicTrip; Body: TripDetailsBody } | { key: string; error: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([locale, code]);
  useEffect(() => {
    const { promise, controller } = attempt === 0 && read?.key === key && !read.controller.signal.aborted
      ? read : readPublicTrip(code, locale);
    Promise.all([promise, loadTripDetails()])
      .then(([trip, Body]) => {
        if (!controller.signal.aborted) setResult({ key, trip, Body });
      })
      .catch(cause => {
        if (!controller.signal.aborted) setResult({ key, error: requestErrorMessage(cause) });
      });
    return () => controller.abort();
  }, [code, locale, key, attempt, read]);

  const visible = result?.key === key ? result : null;
  const loaded = visible && "trip" in visible ? visible : null;
  const preview = { name: name ?? "", coverImage: coverImage ?? null };
  const error = visible && "error" in visible ? visible.error : null;
  return <TripDetailsDialog trip={loaded?.trip ?? null} Body={loaded?.Body ?? null} loadingTitle={name ?? t("Tour details")} pending={!loaded && !error} opener={opener} onClose={onClose}>
    {preview.coverImage ? <TripCover detail trip={preview} eager className="h-56 w-full overflow-hidden rounded-2xl sm:h-64 lg:h-72" />
      : !error && <Skeleton className="h-56 w-full rounded-2xl sm:h-64 lg:h-72" />}
    {error ? <div role="alert" className="space-y-3 rounded-2xl border border-destructive/25 bg-destructive/5 p-5">
      <p>{t(error)}</p>
      <Button onClick={() => { setResult(null); setAttempt(value => value + 1); }}><T source="Retry" /></Button>
    </div> : <div className="space-y-5">
      <p role="status" className="sr-only"><T source="Loading tour details" /></p>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.65fr)_minmax(19rem,1fr)]" aria-hidden="true">
        <div className="space-y-4">
          <div className="space-y-3 rounded-2xl border bg-card p-5">
            <Skeleton shimmer className="h-4 w-44 max-w-full" />
            <div className="flex flex-wrap gap-2">
              <Skeleton className="h-6 w-16 rounded-full" />
              <Skeleton className="h-6 w-20 rounded-full" />
              <Skeleton className="h-6 w-14 rounded-full" />
            </div>
          </div>
          <div className="space-y-3 rounded-2xl border bg-card p-5">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-4/5" />
          </div>
        </div>
        <div className="space-y-3 self-start rounded-2xl border bg-card p-5">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-7 w-24" />
          <Skeleton className="h-3 w-4/5" />
        </div>
      </div>
    </div>}
  </TripDetailsDialog>;
}
