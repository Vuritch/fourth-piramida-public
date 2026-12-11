import { localizedMetadata } from "@/lib/localization-server";
import { ResetPasswordForm } from "@/components/reset-password-form";

export const generateMetadata = () => localizedMetadata(
  "Reset password",
  "Set a new password for your account."
);

export default async function ResetPasswordPage({ searchParams }:
  Readonly<{ searchParams: Promise<{ token?: string }> }>) {
  const { token } = await searchParams;
  return <ResetPasswordForm token={token ?? ""} />;
}
