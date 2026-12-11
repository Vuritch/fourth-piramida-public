"use client";
import { requestErrorMessage, fetchApiResponse as fetch } from "@/lib/api-fetch";


import { useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useT, T } from "@/components/localization-provider";
import { authClient } from "@/lib/auth-client";
import { AuthLoadingOverlay } from "@/components/auth-loading-overlay";

export type SocialAuthButtonsProps = Readonly<{
  callbackUrl?: string;
  context?: "login" | "register";
}>;

export function GoogleIcon({ className }: { className?: string }) {
  return (
    <svg className={className ?? "size-4"} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.27a7.17 7.17 0 0 1 0-4.54V6.58H1.25a11.96 11.96 0 0 0 0 10.84l4.03-3.15Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98Z"
      />
    </svg>
  );
}

export function SocialAuthButtons({
  callbackUrl = "/complete-profile",
  context = "login",
}: SocialAuthButtonsProps) {
  const translateUi = useT();
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/auth-capabilities", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return;
        const payload = await response.json() as { data?: { providers?: unknown } };
        if (Array.isArray(payload.data?.providers)) setGoogleEnabled(payload.data.providers.includes("google"));
      }).catch(() => {});
    return () => controller.abort();
  }, []);

  async function handleGoogleSignIn() {
    setIsSigningIn(true);
    setErrorMessage(null);

    try {
      const result = await authClient.signIn.social({
        provider: "google",
        callbackURL: callbackUrl,
      });

      if (result.error) {
        throw new Error(result.error.message || "Unable to authenticate with Google.");
      }
    } catch (error) {
      const message = requestErrorMessage(error, "Social authentication failed.");
      setErrorMessage(message);
      setIsSigningIn(false);
    }
  }

  if (!googleEnabled) return null;
  return (
    <div className="space-y-3.5">
      <div className="grid grid-cols-1 gap-2.5">
        <Button
          type="button"
          variant="outline"
          disabled={isSigningIn}
          onClick={() => void handleGoogleSignIn()}
          className="h-10 text-xs font-semibold gap-2 border-border/80 hover:bg-muted/70 hover:border-border transition-all shadow-xs"
        >
          {isSigningIn ? (
            <LoaderCircle className="size-4 animate-spin text-amber-500" />
          ) : (
            <GoogleIcon />
          )}
          <span>
            {context === "register" ? (
              <T source={"Sign up with Google"} />
            ) : (
              <T source={"Sign in with Google"} />
            )}
          </span>
        </Button>
      </div>

      {errorMessage && (
        <p role="alert" className="text-xs text-destructive font-medium">
          {translateUi(String(errorMessage ?? ""))}
        </p>
      )}

      {/* Modern Divider */}
      <div className="relative my-2">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-border/80" />
        </div>
        <div className="relative flex justify-center text-[11px] uppercase tracking-wider">
          <span className="bg-card px-2.5 text-muted-foreground font-medium">
            <T source={"or continue with email"} />
          </span>
        </div>
      </div>

      <AuthLoadingOverlay open={isSigningIn} mode="signing-in" />
    </div>
  );
}
