import { getCurrentAccess } from "@/lib/access-server";
import { AccessProvider } from "@/components/access-provider";
import { Suspense, type ReactNode } from "react";

import { redirect } from "next/navigation";

import { PartnerAppShell } from "@/components/partner-app-shell";
import { PartnerRestrictedAccess } from "@/components/partner-restricted-access";
import { getCurrentSession } from "@/lib/auth-server";
import { getPartnerAccessState } from "@/lib/partner-access-server";
import RootLoading from "../../loading";

type PartnerWorkspaceLayoutProps = Readonly<{
  children: ReactNode;
}>;

export default function PartnerWorkspaceLayout({ children }: PartnerWorkspaceLayoutProps) {
  return <Suspense fallback={<RootLoading />}><AuthorizedWorkspace>{children}</AuthorizedWorkspace></Suspense>;
}

async function AuthorizedWorkspace({
  children,
}: PartnerWorkspaceLayoutProps) {
  const session = await getCurrentSession();

  if (!session) {
    redirect("/login");
  }

  if (["PLATFORM_ADMIN", "PLATFORM_STAFF"].includes(session.user.role ?? "")) {
    redirect("/");
  }

  if (
    !["PARTNER_ADMIN", "PARTNER_STAFF"].includes(session.user.role ?? "") ||
    !session.user.partnerCompanyId
  ) {
    redirect("/access-denied");
  }

  const staffAccess = await getCurrentAccess();
  if (staffAccess.suspended || staffAccess.expired) redirect("/access-denied");
  if (staffAccess.mustChangePassword && !staffAccess.suspended && !staffAccess.expired) redirect("/account-setup");
  const access = await getPartnerAccessState();

  if (
    !access ||
    access.partnerCompanyId !== session.user.partnerCompanyId
  ) {
    redirect("/access-denied");
  }

  if (!access.workspaceAllowed) {
    return (
      <PartnerRestrictedAccess
        user={{
          name: session.user.name,
          email: session.user.email,
        }}
        company={{
          legalName: access.legalName,
          displayName: access.displayName,
          status: access.status,
        }}
      />
    );
  }

  return (
    <AccessProvider initialAccess={staffAccess}><PartnerAppShell
      chatEnabled={access.operationalAllowed}
      user={{
        id: session.user.id,
        name: session.user.name,
        email: session.user.email,
        role: session.user.role as "PARTNER_ADMIN" | "PARTNER_STAFF",
      }}
    >
      {children}
    </PartnerAppShell></AccessProvider>
  );
}
