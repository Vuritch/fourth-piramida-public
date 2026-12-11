import { getCurrentAccess } from "@/lib/access-server";
import { AccessProvider } from "@/components/access-provider";
import { Suspense, type ReactNode } from "react";

import { redirect } from "next/navigation";

import { AppShell } from "@/components/app-shell";
import { getCurrentSession, platformMfaRequired } from "@/lib/auth-server";
import RootLoading from "../loading";

export default function WorkspaceLayout({ children }: Readonly<{ children: ReactNode }>) {
  return <Suspense fallback={<RootLoading />}><AuthorizedWorkspace>{children}</AuthorizedWorkspace></Suspense>;
}

async function AuthorizedWorkspace({
  children,
}: Readonly<{ children: ReactNode }>) {
  const session = await getCurrentSession();

  if (!session) {
    redirect("/login");
  }

  if (["PARTNER_ADMIN", "PARTNER_STAFF"].includes(session.user.role ?? "")) {
    redirect("/partner");
  }

  if (!["PLATFORM_ADMIN", "PLATFORM_STAFF"].includes(session.user.role ?? "")) {
    redirect("/access-denied");
  }
  const staffAccess = await getCurrentAccess();
  if (staffAccess.suspended || staffAccess.expired) redirect("/access-denied");
  if (staffAccess.mustChangePassword && !staffAccess.suspended && !staffAccess.expired) redirect("/account-setup");
  if (!session.user.twoFactorEnabled && await platformMfaRequired()) redirect("/security-setup");

  return (
    <AccessProvider initialAccess={staffAccess}><AppShell
      user={{
        id: session.user.id,
        name: session.user.name,
        email: session.user.email,
        role: session.user.role as "PLATFORM_ADMIN" | "PLATFORM_STAFF",
      }}
    >
      {children}
    </AppShell></AccessProvider>
  );
}
