import { Suspense } from "react";
import { localizedMetadata } from "@/lib/localization-server";
import { getCurrentSession } from "@/lib/auth-server";
import { getPartnerAccessState } from "@/lib/partner-access-server";
import { PartnerPendingApprovalState } from "@/components/partner-pending-approval-state";
import { DisputePageContent } from "@/components/dispute-page-content";
import { TablePageSkeleton } from "@/components/ui/page-skeletons";

export const generateMetadata = () => localizedMetadata(
  "Disputes",
  "Partner booking disputes, evidence submission, and claim resolution."
);

export default async function PartnerDisputesPage({ searchParams }: PageProps<"/partner/disputes">) {
  const session = await getCurrentSession();
  const access = await getPartnerAccessState();

  if (access && !access.operationalAllowed) {
    return (
      <PartnerPendingApprovalState
        feature="disputes"
        company={access}
        user={session?.user ? { name: session.user.name, email: session.user.email } : undefined}
      />
    );
  }

  return (
    <Suspense fallback={<TablePageSkeleton />}>
      <DisputePageContent mode="partner" searchParams={searchParams} />
    </Suspense>
  );
}
