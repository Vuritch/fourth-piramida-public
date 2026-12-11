import { StaffInvitationForm } from "@/components/staff-invitation-form";

export default async function StaffInvitationPage({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  const { token } = await searchParams;
  return <StaffInvitationForm token={typeof token === "string" ? token : ""} />;
}
