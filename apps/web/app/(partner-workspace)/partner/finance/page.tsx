import { Suspense } from "react";
import { localizedMetadata } from "@/lib/localization-server";
import { getCurrentSession } from "@/lib/auth-server";
import { getPartnerAccessState } from "@/lib/partner-access-server";
import { PartnerPendingApprovalState } from "@/components/partner-pending-approval-state";
import { FinanceWorkspace } from "@/components/finance-workspace";
import { TablePageSkeleton } from "@/components/ui/page-skeletons";
import type { MonthlyFinanceSummary } from "@/components/monthly-finance-panel";
import { readWorkspaceInitialData } from "@/lib/workspace-initial-data";

export const generateMetadata = () => localizedMetadata(
  "Finance",
  "Settlement balances, incoming payments, and ledger transactions."
);

async function PartnerFinanceContent({ searchParams }: { searchParams: PageProps<"/partner/finance">["searchParams"] }) {
  const { period, entryId, transferId } = await searchParams;
  const query = "period=THIS_MONTH";
  const data = (period == null || period === "THIS_MONTH") && !entryId && !transferId
    ? await readWorkspaceInitialData<MonthlyFinanceSummary>(`/api/partner/bookings/monthly-summary?${query}`)
    : null;
  const initialMonthly = data?.selected && data.period && Array.isArray(data.selected.currencies) &&
    Array.isArray(data.settlements) && Array.isArray(data.pendingClose) ? { query, data } : undefined;
  return <FinanceWorkspace mode="partner" initialMonthly={initialMonthly} />;
}

export default async function PartnerFinancePage({ searchParams }: PageProps<"/partner/finance">) {
  const session = await getCurrentSession();
  const access = await getPartnerAccessState();

  if (access && !access.operationalAllowed) {
    return (
      <PartnerPendingApprovalState
        feature="finance"
        company={access}
        user={session?.user ? { name: session.user.name, email: session.user.email } : undefined}
      />
    );
  }

  return (
    <Suspense fallback={<TablePageSkeleton />}>
      <PartnerFinanceContent searchParams={searchParams} />
    </Suspense>
  );
}
