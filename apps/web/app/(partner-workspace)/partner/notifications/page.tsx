import { localizedMetadata } from "@/lib/localization-server";
import { NotificationWorkspace } from "@/components/notification-workspace";

export const generateMetadata = () => localizedMetadata(
  "Notifications",
  "Booking confirmations, status changes, and operational alerts."
);

export default function PartnerNotificationsPage() {
  return <NotificationWorkspace />;
}
