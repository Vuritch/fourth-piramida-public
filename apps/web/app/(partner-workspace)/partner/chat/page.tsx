import { localizedMetadata } from "@/lib/localization-server";
import { getCurrentSession } from "@/lib/auth-server";
import { getPartnerAccessState } from "@/lib/partner-access-server";
import { PartnerPendingApprovalState } from "@/components/partner-pending-approval-state";
import { ChatWorkspacePage } from "@/components/chat-provider";

export const generateMetadata = () => localizedMetadata(
  "Operations Chat",
  "Direct communication with Fourth Piramida dispatch operations."
);

export default async function PartnerChatPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getCurrentSession();
  const access = await getPartnerAccessState();

  if (access && !access.operationalAllowed) {
    return (
      <PartnerPendingApprovalState
        feature="chat"
        company={access}
        user={session?.user ? { name: session.user.name, email: session.user.email } : undefined}
      />
    );
  }

  const params = await searchParams;
  return (
    <ChatWorkspacePage
      conversationId={typeof params["conversationId"] === "string" ? params["conversationId"] : ""}
      messageId={typeof params["messageId"] === "string" ? params["messageId"] : ""}
    />
  );
}
