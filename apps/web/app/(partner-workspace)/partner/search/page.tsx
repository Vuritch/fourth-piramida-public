import { localizedMetadata } from "@/lib/localization-server";
import { SearchWorkspace } from "@/components/search-workspace";

export const generateMetadata = () => localizedMetadata(
  "Search",
  "Search bookings, vouchers, and statements for your agency."
);

export default async function PartnerSearchPage({ searchParams }: { searchParams: Promise<{ q?: string; kind?: string }> }) {
  const { q, kind } = await searchParams;
  return <SearchWorkspace mode="partner" initialQuery={typeof q === "string" ? q : ""} initialKind={typeof kind === "string" ? kind : "ALL"} />;
}
