import type { NextRequest } from "next/server";
import { proxyRequest } from "@/lib/internal-api-proxy";

export function GET(request: NextRequest, context: { params: Promise<{ productId: string }> }) {
  return context.params.then(({ productId }) =>
    proxyRequest(request, `/api/platform/catalog/products/${encodeURIComponent(productId)}/guest-languages`),
  );
}

export function PUT(request: NextRequest, context: { params: Promise<{ productId: string }> }) {
  return context.params.then(({ productId }) =>
    proxyRequest(request, `/api/platform/catalog/products/${encodeURIComponent(productId)}/guest-languages`),
  );
}
