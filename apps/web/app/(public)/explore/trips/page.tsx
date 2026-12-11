import { PublicTripsCatalog } from "@/components/public-trips-catalog";
import { localizedMetadata } from "@/lib/localization-server";
import { getPublicCatalog } from "@/lib/public-catalog";

export const generateMetadata = () => localizedMetadata(
  "Trips | Egypt Tours & Day Trips",
  "Browse every Egypt trip with its details and price. Sign in as a partner to book.");

type SearchParams = Record<string, string | string[] | undefined>;

export default async function PublicTripsPage({ searchParams }: Readonly<{ searchParams: Promise<SearchParams> }>) {
  const params = await searchParams;
  const first = (name: string) => {
    const value = params[name];
    return (Array.isArray(value) ? value[0] : value) ?? "";
  };
  const filters = {
    query: first("query").trim().slice(0, 200),
    category: first("category").slice(0, 100) || "ALL",
    city: first("city").slice(0, 200),
  };
  const tripCode = (first("trip") || first("tour")).trim().slice(0, 100);
  const { page, error } = await getPublicCatalog(filters);
  return <PublicTripsCatalog key={JSON.stringify([filters, tripCode])} initialPage={page} initialFilters={filters} initialTripCode={tripCode} errorMessage={error} />;
}
