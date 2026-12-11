import { localizedMetadata } from "@/lib/localization-server";
import { PartnerGroupManagement } from "@/components/partner-group-management";
export const generateMetadata = () => localizedMetadata("Partner groups");
export default function PartnerGroupsPage() { return <PartnerGroupManagement />; }
