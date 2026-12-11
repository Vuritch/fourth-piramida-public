"use client";
import { T, useT } from "@/components/localization-provider";


import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Archive,
  Ban,
  Building2,
  LoaderCircle,
  LogOut,
  ShieldAlert,
} from "lucide-react";

import { BrandLogo } from "@/components/brand-logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { authClient } from "@/lib/auth-client";
import { localizedCode } from "@/components/localized-code";
import { AuthLoadingOverlay } from "@/components/auth-loading-overlay";

type RestrictedStatus =
  | "SUSPENDED"
  | "REJECTED"
  | "ARCHIVED";

type PartnerRestrictedAccessProps = Readonly<{
  user: Readonly<{
    name: string;
    email: string;
  }>;
  company: Readonly<{
    legalName: string;
    displayName: string | null;
    status:
      | "DRAFT"
      | "PENDING_REVIEW"
      | "CHANGES_REQUESTED"
      | "ACTIVE"
      | "SUSPENDED"
      | "REJECTED"
      | "ARCHIVED";
  }>;
}>;

function statusContent(status: RestrictedStatus) {
  switch (status) {
    case "SUSPENDED":
      return {
        title: "Partner access suspended",
        description:
          "Operational access for this partner company is temporarily suspended. Products, bookings, finance, statements, and settings are unavailable until the Platform Admin reactivates the company.",
        icon: Ban,
      };
    case "REJECTED":
      return {
        title: "Partner access unavailable",
        description:
          "This partner company is currently rejected. The Partner Admin workspace is unavailable unless the Platform Admin returns the company to an eligible lifecycle state.",
        icon: ShieldAlert,
      };
    case "ARCHIVED":
      return {
        title: "Partner company archived",
        description:
          "This company has been archived and its Partner Admin workspace is closed. Contact the Platform Admin if this company should be restored.",
        icon: Archive,
      };
  }
}

export function PartnerRestrictedAccess({
  user,
  company,
}: PartnerRestrictedAccessProps) {
  const translateUi = useT();
  const router = useRouter();

  const restrictedStatus =
    company.status === "SUSPENDED" ||
    company.status === "REJECTED" ||
    company.status === "ARCHIVED"
      ? company.status
      : "SUSPENDED";

  const content = statusContent(restrictedStatus);
  const Icon = content.icon;
  const companyName =
    company.displayName ?? company.legalName;

  const [isSigningOut, setIsSigningOut] = useState(false);

  async function handleSignOut() {
    if (isSigningOut) return;
    setIsSigningOut(true);
    try {
      await authClient.signOut();
      router.replace("/login");
      router.refresh();
    } catch {
      setIsSigningOut(false);
    }
  }

  return (
    <main className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-card/85 backdrop-blur">
        <div className="mx-auto flex h-18 w-full max-w-5xl items-center gap-4 px-4 sm:px-6">
          <BrandLogo href="/partner" portalName={translateUi("Partner Access")} size="sm" />

          <div className="ms-auto flex items-center gap-2">
            <ThemeToggle />
            <Button
              type="button"
              variant="outline"
              disabled={isSigningOut}
              onClick={handleSignOut}
            >
              {isSigningOut ? (
                <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <LogOut className="size-4" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">
                {isSigningOut ? <T source={"Signing out..."} /> : <T source={"Sign out"} />}
              </span>
            </Button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex min-h-[calc(100vh-4.5rem)] w-full max-w-5xl items-center px-4 py-10 sm:px-6">
        <div className="mx-auto w-full max-w-2xl">
          <Card>
            <CardHeader className="items-center border-b border-border text-center">
              <div className="mb-2 grid size-14 place-items-center rounded-2xl bg-destructive/10 text-destructive">
                <Icon className="size-6" aria-hidden="true" />
              </div>
              <CardTitle className="text-2xl">
                {<T source={content.title} />}
              </CardTitle>
              <p className="max-w-xl text-sm leading-6 text-muted-foreground">
                {<T source={content.description} />}
              </p>
            </CardHeader>

            <CardContent className="grid gap-5 p-6">
              <div className="rounded-xl border border-border bg-muted/35 p-4">
                <div className="flex items-start gap-3">
                  <Building2
                    className="mt-0.5 size-5 shrink-0 text-primary"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase"><T source={"Partner company"} /></p>
                    <p className="mt-1 font-semibold">
                      {companyName}
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground"><T source={"Current status:"} />{" "}
                      <span className="font-medium text-destructive">
                        {localizedCode(restrictedStatus, translateUi)}
                      </span>
                    </p>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-border p-4">
                <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase"><T source={"Signed in as"} /></p>
                <p className="mt-1 font-medium">{user.name}</p>
                <p className="mt-1 break-all text-sm text-muted-foreground">
                  {user.email}
                </p>
              </div>

              <p className="text-center text-xs leading-5 text-muted-foreground"><T source={"Access is enforced from the company status stored in the Fourth Piramida database, not from browser navigation state."} /></p>
            </CardContent>
          </Card>
        </div>
      </div>

      <AuthLoadingOverlay open={isSigningOut} mode="signing-out" />
    </main>
  );
}
