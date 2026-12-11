import { Suspense } from "react";
import { localizedMetadata } from "@/lib/localization-server";
import { ApprovalQueueWorkspace } from "@/components/approval-queue-workspace";
import { TablePageSkeleton } from "@/components/ui/page-skeletons";

export const generateMetadata = () => localizedMetadata(
  "Approvals",
  "Operator partner onboarding applications and booking modification approvals."
);

export default function ApprovalsPage() {
  return (
    <Suspense fallback={<TablePageSkeleton />}>
      <ApprovalQueueWorkspace />
    </Suspense>
  );
}
