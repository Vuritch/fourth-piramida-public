"use client";
import { requestErrorMessage, fetchApiResponse as fetch } from "@/lib/api-fetch";

import { T, useT } from "@/components/localization-provider";


import Image from "next/image";
import Link from "next/link";
import {
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import {
  useEffect,
  useState,
  type FormEvent,
} from "react";

import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";

type InvitationDetails = Readonly<{
  email: string;
  name: string;
  expiresAt: string;
  partnerCompany: Readonly<{
    id: string;
    legalName: string;
    displayName: string | null;
    status: string;
  }>;
}>;

type InvitationResponse = Readonly<{
  data: InvitationDetails;
}>;

type AcceptanceResponse = Readonly<{
  data: Readonly<{
    id: string;
    email: string;
    name: string;
    role: "PARTNER_ADMIN";
    partnerCompanyId: string;
    verificationEmailSent: boolean;
  }>;
}>;

async function readError(
  response: Response,
  fallback: string,
): Promise<string> {
  const payload = (await response.json().catch(() => null)) as
    | { message?: string }
    | null;

  return payload?.message ?? fallback;
}

export function InvitationAcceptance({
  token,
}: Readonly<{
  token: string;
}>) {
  const translateUi = useT();
  const [details, setDetails] =
    useState<InvitationDetails | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [accepted, setAccepted] =
    useState<AcceptanceResponse["data"] | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function loadInvitation() {
      if (!token) {
        setLoadError("The invitation link is incomplete.");
        setIsLoading(false);
        return;
      }

      try {
        const response = await fetch(
          `/api/partner-invitations/acceptance?token=${encodeURIComponent(token)}`,
          {
            method: "GET",
            cache: "no-store",
          },
        );

        if (!response.ok) {
          throw new Error(
            await readError(
              response,
              "This invitation could not be loaded.",
            ),
          );
        }

        const payload = (await response.json()) as InvitationResponse;

        if (!cancelled) {
          setDetails(payload.data);
        }
      } catch (error) {
        if (!cancelled) {
          setLoadError(
            requestErrorMessage(error, "This invitation could not be loaded."),
          );
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    void loadInvitation();

    return () => {
      cancelled = true;
    };
  }, [token]);

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    if (isSubmitting || !details) {
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);

    const formData = new FormData(event.currentTarget);
    const password = String(formData.get("password") ?? "");
    const passwordConfirmation = String(
      formData.get("passwordConfirmation") ?? "",
    );

    if (password !== passwordConfirmation) {
      setSubmitError("Passwords do not match.");
      setIsSubmitting(false);
      return;
    }

    try {
      const response = await fetch(
        "/api/partner-invitations/accept",
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
          },
          body: JSON.stringify({
            token,
            password,
            passwordConfirmation,
          }),
        },
      );

      if (!response.ok) {
        throw new Error(
          await readError(
            response,
            "The invitation could not be accepted.",
          ),
        );
      }

      const payload =
        (await response.json()) as AcceptanceResponse;

      setAccepted(payload.data);
    } catch (error) {
      setSubmitError(
        requestErrorMessage(error, "The invitation could not be accepted."),
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  const partnerName =
    details?.partnerCompany.displayName ??
    details?.partnerCompany.legalName ??
    "Fourth Piramida partner";

  return (
    <main className="relative flex min-h-screen items-center justify-center bg-background px-4 py-10 text-foreground sm:px-6">
      <div className="absolute end-4 top-4 sm:end-6 sm:top-6">
        <ThemeToggle />
      </div>

      <div className="w-full max-w-lg">
        <div className="mx-auto mb-7 w-fit rounded-2xl border border-border bg-white p-2 shadow-sm">
          <Image
            src="/brand/fourth-piramida-mark.png"
            alt={translateUi("Fourth Piramida")}
            width={512}
            height={512}
            priority
            className="size-20 object-contain"
          />
        </div>

        {isLoading ? (
          <Card>
            <CardContent className="flex min-h-72 flex-col items-center justify-center gap-3 p-8 text-center">
              <LoaderCircle
                className="size-7 animate-spin text-primary"
                aria-hidden="true"
              />
              <p className="font-medium"><T source={"Checking invitation"} /></p>
              <p className="text-sm text-muted-foreground"><T source={"Verifying that this invitation is still available."} /></p>
            </CardContent>
          </Card>
        ) : loadError ? (
          <Card>
            <CardHeader className="items-center text-center">
              <div className="grid size-12 place-items-center rounded-2xl bg-destructive/10 text-destructive">
                <TriangleAlert className="size-5" aria-hidden="true" />
              </div>
              <div>
                <h1 className="text-xl font-semibold"><T source={"Invitation unavailable"} /></h1>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">
                  {translateUi(String(loadError ?? ""))}
                </p>
              </div>
            </CardHeader>
            <CardContent className="text-center">
              <Button asChild variant="outline">
                <Link href="/login"><T source={"Go to sign in"} /></Link>
              </Button>
            </CardContent>
          </Card>
        ) : accepted ? (
          <Card>
            <CardHeader className="items-center text-center">
              <div className="grid size-12 place-items-center rounded-2xl bg-success/12 text-success">
                <CheckCircle2 className="size-6" aria-hidden="true" />
              </div>
              <div>
                <h1 className="text-2xl font-semibold tracking-tight"><T source={"Account created"} /></h1>
                <p className="mt-2 text-sm leading-6 text-muted-foreground"><T source={"Your Partner Admin account for"} />{partnerName}<T source={"has been created."} />{accepted.verificationEmailSent
                    ? <T source={"Check your email and verify the address before signing in."} />
                    : <T source={"Email delivery is not configured yet. Ask the platform team to enable it, then request a verification link from the sign-in page."} />}
                </p>
              </div>
            </CardHeader>
            <CardContent className="grid gap-4">
              <div className="rounded-xl border border-border bg-muted/35 p-4">
                <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase"><T source={"Sign-in email"} /></p>
                <p className="mt-1.5 break-all text-sm font-medium">
                  {accepted.email}
                </p>
              </div>
              <Button asChild size="lg">
                <Link href="/login"><T source={"Go to sign in"} /></Link>
              </Button>
            </CardContent>
          </Card>
        ) : details ? (
          <Card>
            <CardHeader className="gap-4 border-b border-border">
              <div className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary">
                <KeyRound className="size-5" aria-hidden="true" />
              </div>
              <div>
                <h1 className="text-2xl font-semibold tracking-tight"><T source={"Accept your invitation"} /></h1>
                <p className="mt-1.5 text-sm leading-6 text-muted-foreground"><T source={"Create your Partner Admin account for"} />{partnerName}.
                </p>
              </div>
            </CardHeader>

            <CardContent className="space-y-5 p-6">
              <div className="grid gap-3 rounded-xl border border-border bg-muted/35 p-4 sm:grid-cols-2">
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground"><T source={"Name"} /></p>
                  <p className="mt-1 truncate text-sm font-medium">
                    {details.name}
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground"><T source={"Email"} /></p>
                  <p className="mt-1 truncate text-sm font-medium">
                    {details.email}
                  </p>
                </div>
                <div className="sm:col-span-2">
                  <p className="text-xs text-muted-foreground"><T source={"Company"} /></p>
                  <div className="mt-1 flex items-center gap-2 text-sm font-medium">
                    <Building2 className="size-4 text-primary" aria-hidden="true" />
                    {partnerName}
                  </div>
                </div>
              </div>

              <form className="grid gap-5" onSubmit={handleSubmit}>
                <div className="grid gap-2">
                  <label
                    className="text-sm font-medium"
                    htmlFor="invitation-password"
                  ><T source={"Password"} /></label>
                  <div className="relative">
                    <Input
                      id="invitation-password"
                      name="password"
                      type={showPassword ? "text" : "password"}
                      minLength={12}
                      maxLength={128}
                      autoComplete="new-password"
                      className="pe-11"
                      required
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="absolute end-0 top-1/2 -translate-y-1/2 shadow-none"
                      aria-label={
                        showPassword ? translateUi("Hide password") : translateUi("Show password")
                      }
                      onClick={() =>
                        setShowPassword((current) => !current)
                      }
                    >
                      {showPassword ? (
                        <EyeOff className="size-4" aria-hidden="true" />
                      ) : (
                        <Eye className="size-4" aria-hidden="true" />
                      )}
                    </Button>
                  </div>
                  <p className="text-xs leading-5 text-muted-foreground"><T source={"Use 12–128 characters."} /></p>
                </div>

                <div className="grid gap-2">
                  <label
                    className="text-sm font-medium"
                    htmlFor="invitation-password-confirmation"
                  ><T source={"Confirm password"} /></label>
                  <Input
                    id="invitation-password-confirmation"
                    name="passwordConfirmation"
                    type={showPassword ? "text" : "password"}
                    minLength={12}
                    maxLength={128}
                    autoComplete="new-password"
                    required
                  />
                </div>

                {submitError ? (
                  <div
                    role="alert"
                    className="rounded-lg border border-destructive/25 bg-destructive/8 px-3 py-2.5 text-sm text-destructive"
                  >
                    {translateUi(String(submitError ?? ""))}
                  </div>
                ) : null}

                <Button
                  type="submit"
                  size="lg"
                  disabled={isSubmitting}
                >
                  {isSubmitting ? (
                    <LoaderCircle
                      className="size-4 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <ShieldCheck className="size-4" aria-hidden="true" />
                  )}
                  {isSubmitting
                    ? <T source={"Creating account..."} />
                    : <T source={"Create Partner Admin account"} />}
                </Button>
              </form>
            </CardContent>
          </Card>
        ) : null}

        <p className="mt-5 text-center text-xs leading-5 text-muted-foreground"><T source={"Invitation links are single-use and expire automatically."} /></p>
      </div>
    </main>
  );
}
