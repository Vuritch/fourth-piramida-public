import { localizedMetadata } from "@/lib/localization-server";
import { ReportWorkspace } from "@/components/report-workspace";

export const generateMetadata = () => localizedMetadata(
  "Reports",
  "Financial settlement summaries, tour time slot metrics, and sales analysis."
);

export default function ReportsPage() {
  return <ReportWorkspace mode="platform" />;
}
