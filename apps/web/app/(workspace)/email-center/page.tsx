import { localizedMetadata } from "@/lib/localization-server";
import { getCurrentSession } from "@/lib/auth-server";
import { EmailCenterWorkspace } from "@/components/email-center-workspace";

export const generateMetadata = () =>
  localizedMetadata(
    "Email & Dispatch Desk",
    "Monitor transactional email queues, SMTP worker heartbeats, delivery status, and test dispatch."
  );

export default async function EmailCenterPage() {
  const session = await getCurrentSession();

  return (
    <EmailCenterWorkspace
      currentUser={{
        email: session?.user.email ?? "admin@fourthpiramida.com",
        name: session?.user.name ?? "Platform Administrator",
        role: session?.user.role ?? "PLATFORM_ADMIN",
      }}
    />
  );
}
