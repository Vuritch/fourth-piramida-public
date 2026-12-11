import { redirect } from "next/navigation";
import { legacyPickupUrl } from "@/lib/legacy-pickup-url";

export default async function PickupsPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  redirect(legacyPickupUrl(await searchParams));
}
