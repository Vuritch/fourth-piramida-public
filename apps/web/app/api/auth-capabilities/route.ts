import type { NextRequest } from "next/server";
import { proxyRequest } from "@/lib/internal-api-proxy";

export function GET(request: NextRequest) {
  return proxyRequest(request, "/api/auth-capabilities");
}
