import { localizedMetadata } from "@/lib/localization-server";

import { InvitationAcceptance } from "@/components/invitation-acceptance";

export const generateMetadata = () => localizedMetadata("Accept invitation");

type AcceptInvitationPageProps = Readonly<{
  searchParams: Promise<{
    token?: string | string[];
  }>;
}>;

export default async function AcceptInvitationPage({
  searchParams,
}: AcceptInvitationPageProps) {
  const query = await searchParams;
  const rawToken = query.token;
  const token = Array.isArray(rawToken)
    ? (rawToken[0] ?? "")
    : (rawToken ?? "");

  return <InvitationAcceptance token={token} />;
}
