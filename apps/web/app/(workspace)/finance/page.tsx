import { Suspense } from "react";
import { localizedMetadata } from "@/lib/localization-server";
import { FinanceWorkspace } from "@/components/finance-workspace";
import { TablePageSkeleton } from "@/components/ui/page-skeletons";

export const generateMetadata = () => localizedMetadata(
  "Finance",
  "Partner settlement accounts, multi-currency balances, and ledger adjustments."
);

export default function FinancePage() {
  return (
    <Suspense fallback={<TablePageSkeleton />}>
      <FinanceWorkspace mode="platform" />
    </Suspense>
  );
}
