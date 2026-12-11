import { localizedMetadata } from "@/lib/localization-server";
import { BookingDraftWorkspace } from "@/components/booking-draft-workspace";

export const generateMetadata = () => localizedMetadata(
  "Bookings",
  "Live reservation lifecycle, passenger vouchers, and Tour Time Slot desk."
);

export default function PlatformBookingsPage() {
  return <BookingDraftWorkspace mode="platform" />;
}
