import type { NextRequest } from "next/server";

import { proxyRequest } from "@/lib/internal-api-proxy";

type Context = Readonly<{ params: Promise<{ productId: string; locale: string }> }>;

export async function PUT(request: NextRequest, context: Context): Promise<Response> {
  const { productId, locale } = await context.params;
  return proxyRequest(
    request,
    `/api/platform/catalog/products/${encodeURIComponent(productId)}/translations/${encodeURIComponent(locale)}`,
  );
}
