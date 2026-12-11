import { Suspense } from "react";
import { localizedMetadata } from "@/lib/localization-server";

import { PartnerDetail } from "@/components/partner-detail";

export const generateMetadata = () => localizedMetadata("Partner details");

type PartnerDetailPageProps = Readonly<{
  params: Promise<{
    partnerId: string;
  }>;
}>;

export default async function PartnerDetailPage({
  params,
}: PartnerDetailPageProps) {
  const { partnerId } = await params;

  return (
    <Suspense fallback={null}>
      <PartnerDetail partnerId={partnerId} />
    </Suspense>
  );
}
