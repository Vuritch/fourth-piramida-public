import type { NextRequest } from "next/server";
import { proxyRequest } from "@/lib/internal-api-proxy";
type Context = { params: Promise<{ notificationId: string }> };
export async function POST(request: NextRequest, context: Context): Promise<Response> {
  const { notificationId } = await context.params;
  return proxyRequest(request, `/api/notifications/${encodeURIComponent(notificationId)}/archive`);
}
