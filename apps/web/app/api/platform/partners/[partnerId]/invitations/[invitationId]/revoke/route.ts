import type { NextRequest } from "next/server";
import { proxyRequest } from "@/lib/internal-api-proxy";

type PartnerInvitationRevokeRouteContext = Readonly<{
  params: Promise<{
    partnerId: string;
    invitationId: string;
  }>;
}>;

export async function POST(
  request: NextRequest,
  context: PartnerInvitationRevokeRouteContext,
): Promise<Response> {
  const { partnerId, invitationId } = await context.params;
  return proxyRequest(
    request,
    `/api/platform/partners/${encodeURIComponent(partnerId)}/invitations/${encodeURIComponent(invitationId)}/revoke`,
  );
}
