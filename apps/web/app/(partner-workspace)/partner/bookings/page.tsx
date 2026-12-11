import { localizedMetadata } from "@/lib/localization-server";
import { getCurrentSession } from "@/lib/auth-server";
import { getPartnerAccessState } from "@/lib/partner-access-server";
import { PartnerPendingApprovalState } from "@/components/partner-pending-approval-state";
import { BookingDraftWorkspace } from "@/components/booking-draft-workspace";

export const generateMetadata = () => localizedMetadata(
  "Bookings",
  "Agency reservations, passenger vouchers, and real-time tour booking."
);

export default async function PartnerBookingsPage() {
  const session = await getCurrentSession();
  const access = await getPartnerAccessState();

  if (access && !access.operationalAllowed) {
    return (
      <PartnerPendingApprovalState
        feature="bookings"
        company={access}
        user={session?.user ? { name: session.user.name, email: session.user.email } : undefined}
      />
    );
  }

  return (
    <BookingDraftWorkspace mode="partner" />
  );
}
