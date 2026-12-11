import type { NextRequest } from "next/server";
import { proxyRequest } from "@/lib/internal-api-proxy";

type PartnerStatusRouteContext = Readonly<{
  params: Promise<{
    partnerId: string;
  }>;
}>;

export async function POST(
  request: NextRequest,
  context: PartnerStatusRouteContext,
): Promise<Response> {
  const { partnerId } = await context.params;
  return proxyRequest(
    request,
    `/api/platform/partners/${encodeURIComponent(partnerId)}/status`,
  );
}
