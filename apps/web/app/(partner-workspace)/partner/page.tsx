import { StaffHome } from "@/components/staff-home";
import { localizedMetadata } from "@/lib/localization-server";
import { PartnerCompanyOverview } from "@/components/partner-company-overview";
import { getPartnerAccessState } from "@/lib/partner-access-server";

export const generateMetadata = () => localizedMetadata(
  "Partner Overview",
  "Partner operations dashboard, active tour time slots, and financial health."
);

export default async function PartnerWorkspacePage() {
  const access = await getPartnerAccessState();
  const company = access?.workspaceAllowed ? {
    id: access.partnerCompanyId,
    legalName: access.legalName,
    displayName: access.displayName,
    status: access.status,
  } : null;
  return <StaffHome><PartnerCompanyOverview key={company?.id} initialCompany={company} /></StaffHome>;
}
