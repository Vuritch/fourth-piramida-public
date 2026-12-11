import { Suspense } from "react";
import { localizedMetadata } from "@/lib/localization-server";
import { getCurrentSession } from "@/lib/auth-server";
import { getPartnerAccessState } from "@/lib/partner-access-server";
import { PartnerPendingApprovalState } from "@/components/partner-pending-approval-state";
import { StatementWorkspace } from "@/components/statement-workspace";
import { TablePageSkeleton } from "@/components/ui/page-skeletons";

export const generateMetadata = () => localizedMetadata(
  "Statements",
  "Agency accounting statements, invoice downloads, and reconciliation."
);

export default async function PartnerStatementsPage() {
  const session = await getCurrentSession();
  const access = await getPartnerAccessState();

  if (access && !access.operationalAllowed) {
    return (
      <PartnerPendingApprovalState
        feature="statements"
        company={access}
        user={session?.user ? { name: session.user.name, email: session.user.email } : undefined}
      />
    );
  }

  return (
    <Suspense fallback={<TablePageSkeleton />}>
      <StatementWorkspace mode="partner" />
    </Suspense>
  );
}
