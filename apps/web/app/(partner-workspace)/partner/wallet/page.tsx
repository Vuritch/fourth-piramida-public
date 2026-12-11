import { Suspense } from "react";
import { localizedMetadata } from "@/lib/localization-server";
import { getCurrentSession } from "@/lib/auth-server";
import { getPartnerAccessState } from "@/lib/partner-access-server";
import { PartnerPendingApprovalState } from "@/components/partner-pending-approval-state";
import { WalletWorkspace, type WalletSummary } from "@/components/wallet-workspace";
import { TablePageSkeleton } from "@/components/ui/page-skeletons";
import { readWorkspaceInitialData } from "@/lib/workspace-initial-data";

export const generateMetadata = () =>
  localizedMetadata("Wallet", "Fund bookings, track wallet movements and request offline withdrawals.");

async function WalletPageContent({ partnerId }: { partnerId: string }) {
  const summary = await readWorkspaceInitialData<WalletSummary>("/api/partner/wallet/accounts/self");
  return <WalletWorkspace mode="partner" initialPartnerId={partnerId}
    initialSummary={summary && typeof summary.installed === "boolean" ? summary : null} />;
}

export default async function PartnerWalletPage() {
  const session = await getCurrentSession();
  const access = await getPartnerAccessState();

  if (access && !access.operationalAllowed) {
    return (
      <PartnerPendingApprovalState
        feature="wallet"
        company={access}
        user={session?.user ? { name: session.user.name, email: session.user.email } : undefined}
      />
    );
  }

  return (
    <Suspense fallback={<TablePageSkeleton />}>
      <WalletPageContent partnerId={session?.user.partnerCompanyId ?? ""} />
    </Suspense>
  );
}
