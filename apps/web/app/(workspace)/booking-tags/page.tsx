import { localizedMetadata } from "@/lib/localization-server";
import { BookingTagManagement } from "@/components/booking-tag-management";
export const generateMetadata=()=>localizedMetadata("Booking tags");
export default function BookingTagsPage(){return <BookingTagManagement />;}
