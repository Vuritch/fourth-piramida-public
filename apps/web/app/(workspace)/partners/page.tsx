import { localizedMetadata } from "@/lib/localization-server";

import { PartnerManagement } from "@/components/partner-management";

export const generateMetadata = () => localizedMetadata("Partners");

export default function PartnersPage() {
  return <PartnerManagement />;
}
