import { StaffHome } from "@/components/staff-home";
import { localizedMetadata } from "@/lib/localization-server";
import { PlatformOverview, type OverviewInitialData } from "@/components/platform-overview";
import { getCurrentAccess } from "@/lib/access-server";
import { getCurrentSession } from "@/lib/auth-server";
import { platformOverviewQueries } from "@/lib/platform-overview-queries";
import { readWorkspaceInitialData } from "@/lib/workspace-initial-data";

export const generateMetadata = () => localizedMetadata(
  "Platform Overview",
  "Real-time operational command, live tour time slots, and agency intelligence."
);

export default async function WorkspacePage() {
  const session = await getCurrentSession();
  if (!session || !["PLATFORM_ADMIN", "PLATFORM_STAFF"].includes(session.user.role ?? "")) {
    return <StaffHome><PlatformOverview /></StaffHome>;
  }
  const access = await getCurrentAccess();
  if (!access.owner || access.suspended || access.expired) return <StaffHome><PlatformOverview /></StaffHome>;
  const [approvals, pickups, notifications, stats] = await Promise.all([
    readWorkspaceInitialData<OverviewInitialData["approvals"]>(platformOverviewQueries.approvals),
    readWorkspaceInitialData<OverviewInitialData["pickups"]>(platformOverviewQueries.pickups),
    readWorkspaceInitialData<OverviewInitialData["notifications"]>(platformOverviewQueries.notifications),
    readWorkspaceInitialData<OverviewInitialData["stats"]>(platformOverviewQueries.stats),
  ]);
  const initialData = approvals && pickups && Array.isArray(approvals.items) && Array.isArray(pickups.items) &&
    notifications && Number.isInteger(notifications.unreadCount) && stats && Number.isInteger(stats.partners)
    ? { approvals, pickups, notifications, stats } : undefined;
  return <StaffHome><PlatformOverview initialData={initialData} /></StaffHome>;
}
