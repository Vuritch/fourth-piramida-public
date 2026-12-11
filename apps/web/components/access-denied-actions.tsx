"use client";

import { useState } from "react";
import { LoaderCircle, LogOut } from "lucide-react";
import { useRouter } from "next/navigation";

import { T } from "@/components/localization-provider";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { AuthLoadingOverlay } from "@/components/auth-loading-overlay";

export function AccessDeniedActions() {
  const router = useRouter();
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
    <>
      <Button type="button" onClick={handleSignOut} disabled={isSigningOut}>
        {isSigningOut ? (
          <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
        ) : (
          <LogOut className="size-4" aria-hidden="true" />
        )}
        <span><T source={"Sign out"} /></span>
      </Button>
      <AuthLoadingOverlay open={isSigningOut} mode="signing-out" />
    </>
  );
}
