"use client";

import dynamic from "next/dynamic";
import { T } from "@/components/localization-provider";
import { Skeleton } from "@/components/ui/skeleton";

export const BookingManifestPanel = dynamic(
  () => import("@/components/booking-manifest-panel").then(module => module.BookingManifestPanel),
  { loading: () => (
    <div role="status" className="space-y-3 p-4">
      <p className="text-sm text-muted-foreground"><T source="Loading booking details…" /></p>
      <Skeleton className="h-8 w-2/3 rounded-md" />
      <Skeleton className="h-24 w-full rounded-md" />
    </div>
  ) },
);
