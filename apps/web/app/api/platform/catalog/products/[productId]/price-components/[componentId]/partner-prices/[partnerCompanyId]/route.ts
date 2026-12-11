import type { NextRequest } from "next/server";
import { proxyRequest } from "@/lib/internal-api-proxy";

type Context = Readonly<{ params: Promise<{
  productId: string;
  componentId: string;
  partnerCompanyId: string;
}> }>;

async function proxy(request: NextRequest, context: Context): Promise<Response> {
  const { productId, componentId, partnerCompanyId } = await context.params;
  return proxyRequest(
    request,
    `/api/platform/catalog/products/${encodeURIComponent(productId)}/price-components/${encodeURIComponent(componentId)}/partner-prices/${encodeURIComponent(partnerCompanyId)}`,
  );
}

export const POST = proxy;
export const DELETE = proxy;
