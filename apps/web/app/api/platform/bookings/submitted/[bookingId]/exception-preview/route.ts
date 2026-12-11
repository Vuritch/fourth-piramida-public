import type { NextRequest } from "next/server";
import { proxyRequest } from "@/lib/internal-api-proxy";
type Context = { params: Promise<{ bookingId: string }> };
export async function GET(request: NextRequest, context: Context): Promise<Response> {
  const { bookingId } = await context.params;
  return proxyRequest(request, `/api/platform/bookings/submitted/${encodeURIComponent(bookingId)}/exception-preview${request.nextUrl.search}`);
}
