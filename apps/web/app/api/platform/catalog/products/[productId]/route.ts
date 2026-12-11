import type { NextRequest } from "next/server";

import { proxyRequest } from "@/lib/internal-api-proxy";

type ProductRouteContext = Readonly<{
  params: Promise<{
    productId: string;
  }>;
}>;

async function proxyProduct(
  request: NextRequest,
  context: ProductRouteContext,
): Promise<Response> {
  const { productId } = await context.params;

  return proxyRequest(
    request,
    `/api/platform/catalog/products/${encodeURIComponent(productId)}`,
  );
}

export const GET = proxyProduct;
export const PATCH = proxyProduct;
export const DELETE = proxyProduct;
