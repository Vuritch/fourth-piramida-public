import { Suspense } from "react";
import { localizedMetadata } from "@/lib/localization-server";
import { StatementWorkspace } from "@/components/statement-workspace";
import { TablePageSkeleton } from "@/components/ui/page-skeletons";

export const generateMetadata = () => localizedMetadata(
  "Statements",
  "Partner periodic statements, billing closures, and formal invoicing."
);

export default function StatementsPage() {
  return (
    <Suspense fallback={<TablePageSkeleton />}>
      <StatementWorkspace mode="platform" />
    </Suspense>
  );
}
