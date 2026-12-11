import type { NextRequest } from "next/server";

import { proxyRequest } from "@/lib/internal-api-proxy";

type ProductStatusRouteContext = Readonly<{
  params: Promise<{
    productId: string;
  }>;
}>;

export async function POST(
  request: NextRequest,
  context: ProductStatusRouteContext,
): Promise<Response> {
  const { productId } = await context.params;

  return proxyRequest(
    request,
    `/api/platform/catalog/products/${encodeURIComponent(productId)}/status`,
  );
}
