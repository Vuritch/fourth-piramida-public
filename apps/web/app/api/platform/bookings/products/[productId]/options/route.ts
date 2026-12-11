import type { NextRequest } from "next/server";
import { proxyRequest } from "@/lib/internal-api-proxy";

type Context = { params: Promise<{ productId: string }> };
export async function GET(request: NextRequest, context: Context): Promise<Response> {
  const { productId } = await context.params;
  return proxyRequest(request, `/api/platform/bookings/products/${encodeURIComponent(productId)}/options${request.nextUrl.search}`);
}
