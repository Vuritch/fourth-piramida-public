import type { NextRequest } from "next/server";
import { proxyRequest } from "@/lib/internal-api-proxy";

type PartnerRouteContext = Readonly<{
  params: Promise<{
    partnerId: string;
  }>;
}>;

export async function GET(
  request: NextRequest,
  context: PartnerRouteContext,
): Promise<Response> {
  const { partnerId } = await context.params;
  return proxyRequest(
    request,
    `/api/platform/partners/${encodeURIComponent(partnerId)}`,
  );
}

export async function PATCH(
  request: NextRequest,
  context: PartnerRouteContext,
): Promise<Response> {
  const { partnerId } = await context.params;
  return proxyRequest(
    request,
    `/api/platform/partners/${encodeURIComponent(partnerId)}`,
  );
}
