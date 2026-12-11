import { localizedMetadata } from "@/lib/localization-server";
import { NotificationWorkspace } from "@/components/notification-workspace";

export const generateMetadata = () => localizedMetadata(
  "Notifications",
  "Operational event notices, booking alerts, and system broadcasts."
);

export default function NotificationsPage() {
  return <NotificationWorkspace />;
}
