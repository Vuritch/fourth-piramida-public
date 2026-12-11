import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentSession } from "@/lib/auth-server";
import { TwoFactorSettings } from "@/components/two-factor-settings";
import { T } from "@/components/localization-provider";
export default async function SecuritySetupPage() {
  const session = await getCurrentSession(); if (!session) redirect("/login");
  return <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center gap-6 p-6">
    <h1 className="text-2xl font-bold"><T source="Secure your account" /></h1><TwoFactorSettings />
    <Link href="/" className="text-sm font-semibold text-primary"><T source="Continue to workspace" /></Link></main>;
}
