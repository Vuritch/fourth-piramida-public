import { Suspense } from "react";
import { localizedMetadata } from "@/lib/localization-server";
import { DisputePageContent } from "@/components/dispute-page-content";
import { TablePageSkeleton } from "@/components/ui/page-skeletons";

export const generateMetadata = () => localizedMetadata(
  "Disputes",
  "Commercial booking dispute management and evidence adjudication."
);

export default function DisputesPage({ searchParams }: PageProps<"/disputes">) {
  return (
    <Suspense fallback={<TablePageSkeleton />}>
      <DisputePageContent mode="platform" searchParams={searchParams} />
    </Suspense>
  );
}
