import { PublicLanding } from "@/components/public-site";
import { localizedMetadata } from "@/lib/localization-server";
import { getPublicCatalog } from "@/lib/public-catalog";

export const generateMetadata = () => localizedMetadata(
  "Partner Network | Egypt Tours & Day Trips for Travel Businesses",
  "Browse every Egypt tour and its price, then become a partner to book for your clients.");

export default function ExplorePage() {
  const catalog = getPublicCatalog().then(({ page, error }) => ({ page, error }));
  return <PublicLanding catalog={catalog} />;
}
