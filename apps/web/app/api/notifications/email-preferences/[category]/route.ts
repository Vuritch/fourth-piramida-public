import type { NextRequest } from "next/server";
import { proxyRequest } from "@/lib/internal-api-proxy";

type Context = { params: Promise<{ category: string }> };

export async function PUT(request: NextRequest, context: Context): Promise<Response> {
  const { category } = await context.params;
  return proxyRequest(request, `/api/notifications/email-preferences/${encodeURIComponent(category)}`);
}
