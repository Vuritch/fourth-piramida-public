import type { NextRequest } from "next/server";
import { proxyRequest } from "@/lib/internal-api-proxy";
export async function GET(request: NextRequest, context: { params: Promise<{ path?: string[] }> }) {
  const { path = [] } = await context.params;
  if (!(path.length === 1 && path[0] === "browse" || path.length === 2 && path[0] === "trips")) return new Response(null, { status: 404 });
  return proxyRequest(request, "/api/public/catalog/" + path.map(encodeURIComponent).join("/"));
}
