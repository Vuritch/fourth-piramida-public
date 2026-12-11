import type { NextRequest } from "next/server";
import { proxyRequest } from "@/lib/internal-api-proxy";
export async function GET(request: NextRequest): Promise<Response> {
  return proxyRequest(request, "/api/localization/metadata");
}
