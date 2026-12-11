import { redirect } from "next/navigation";
import { getCurrentSession } from "@/lib/auth-server";
import { getCurrentAccess } from "@/lib/access-server";
import { StaffAccountSetup } from "@/components/staff-account-setup";
export default async function AccountSetupPage() {
  const session = await getCurrentSession(); if (!session) redirect("/login");
  const access = await getCurrentAccess();
  if (access.suspended || access.expired) redirect("/access-denied");
  if (!access.mustChangePassword) redirect(access.workspace === "PARTNER" ? "/partner" : "/");
  return <StaffAccountSetup />;
}
