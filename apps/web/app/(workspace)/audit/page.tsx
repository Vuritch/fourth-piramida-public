import { localizedMetadata } from "@/lib/localization-server";
import { AuditCenterWorkspace } from "@/components/audit-center-workspace";

export const generateMetadata = () => localizedMetadata(
  "Audit Center",
  "Immutable platform event logging and compliance audit trails."
);

export default function AuditPage() {
  return <AuditCenterWorkspace />;
}
