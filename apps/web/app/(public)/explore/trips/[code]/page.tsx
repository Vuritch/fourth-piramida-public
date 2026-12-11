import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { Suspense } from "react";

import { PublicTripDetail, RelatedPublicTrips } from "@/components/public-site";
import { getCurrentSession } from "@/lib/auth-server";
import { getPublicTripByCode, getPublicCatalog } from "@/lib/public-catalog";

import Link from "next/link";
import { AlertCircle, RotateCcw } from "lucide-react";
import { T } from "@/components/localization-provider";

type TripPageProps = Readonly<{ params: Promise<{ code: string }> }>;

async function RelatedTrips({ code }: { code: string }) {
  const { trips } = await getPublicCatalog({ relatedTo: code, limit: "8" });
  return <RelatedPublicTrips trips={trips} />;
}

export async function generateMetadata({ params }: TripPageProps): Promise<Metadata> {
  const code = decodeURIComponent((await params).code);
  const result = await getPublicTripByCode(code);
  const trip = result.status === "SUCCESS" ? result.data : null;
  return trip ? { title: trip.name, ...(trip.shortDescription ? { description: trip.shortDescription } : {}) } : {};
}

export default async function TripPage({ params }: TripPageProps) {
  const { code: rawCode } = await params;
  const code = decodeURIComponent(rawCode);
  const session = await getCurrentSession();
  if (["PARTNER_ADMIN", "PARTNER_STAFF"].includes(session?.user.role ?? "")) {
    redirect(`/partner/products?tour=${encodeURIComponent(code)}`);
  }

  const tripResult = await getPublicTripByCode(code);

  if (tripResult.status === "ERROR") {
    return (
      <div className="min-h-[60vh] flex items-center justify-center px-4 py-16">
        <div className="w-full max-w-md rounded-3xl border border-destructive/20 bg-destructive/5 p-8 text-center space-y-4 shadow-sm">
          <div className="mx-auto grid size-12 place-items-center rounded-2xl bg-destructive/10 text-destructive">
            <AlertCircle className="size-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-base sm:text-lg font-bold text-foreground">
              <T source="Tour Temporarily Unavailable" />
            </h2>
            <p className="text-xs sm:text-sm text-muted-foreground">
              <T source="We are having trouble loading this tour right now. Please refresh or try again in a moment." />
            </p>
          </div>
          <div className="pt-2 flex items-center justify-center gap-3">
            <Link
              href={`/explore/trips/${encodeURIComponent(code)}`}
              className="fp-primary-action inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold hover:bg-primary/90 transition"
            >
              <RotateCcw className="size-3.5" />
              <span><T source="Retry" /></span>
            </Link>
            <Link
              href="/explore/trips"
              className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted transition"
            >
              <span><T source="All Tours" /></span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (tripResult.status === "NOT_FOUND" || !tripResult.data) {
    notFound();
  }

  return <PublicTripDetail trip={tripResult.data} related={
    <Suspense fallback={null}><RelatedTrips code={code} /></Suspense>
  } />;
}
