import { localizedMetadata } from "@/lib/localization-server";
import { getCurrentSession } from "@/lib/auth-server";
import { getPartnerAccessState } from "@/lib/partner-access-server";
import { PartnerPendingApprovalState } from "@/components/partner-pending-approval-state";
import { ReportWorkspace } from "@/components/report-workspace";

export const generateMetadata = () => localizedMetadata(
  "Reports",
  "Partner settlement reports, monthly tour time slots, and booking turnover."
);

export default async function PartnerReportsPage() {
  const session = await getCurrentSession();
  const access = await getPartnerAccessState();

  if (access && !access.operationalAllowed) {
    return (
      <PartnerPendingApprovalState
        feature="reports"
        company={access}
        user={session?.user ? { name: session.user.name, email: session.user.email } : undefined}
      />
    );
  }

  return <ReportWorkspace mode="partner" />;
}
