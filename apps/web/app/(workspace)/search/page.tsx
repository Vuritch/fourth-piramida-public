import { localizedMetadata } from "@/lib/localization-server";
import { SearchWorkspace } from "@/components/search-workspace";

export const generateMetadata = () => localizedMetadata(
  "Search",
  "Live cross-entity query engine across bookings, partners, and catalog."
);

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string; kind?: string }> }) {
  const { q, kind } = await searchParams;
  return <SearchWorkspace mode="platform" initialQuery={typeof q === "string" ? q : ""} initialKind={typeof kind === "string" ? kind : "ALL"} />;
}
