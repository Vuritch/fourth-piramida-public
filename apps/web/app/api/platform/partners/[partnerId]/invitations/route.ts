import type { NextRequest } from "next/server";
import { proxyRequest } from "@/lib/internal-api-proxy";

type PartnerInvitationRouteContext = Readonly<{
  params: Promise<{
    partnerId: string;
  }>;
}>;

export async function GET(
  request: NextRequest,
  context: PartnerInvitationRouteContext,
): Promise<Response> {
  const { partnerId } = await context.params;
  return proxyRequest(
    request,
    `/api/platform/partners/${encodeURIComponent(partnerId)}/invitations`,
  );
}

export async function POST(
  request: NextRequest,
  context: PartnerInvitationRouteContext,
): Promise<Response> {
  const { partnerId } = await context.params;
  return proxyRequest(
    request,
    `/api/platform/partners/${encodeURIComponent(partnerId)}/invitations`,
  );
}
