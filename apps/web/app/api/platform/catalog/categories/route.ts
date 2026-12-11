import type { NextRequest } from "next/server";

import { proxyRequest } from "@/lib/internal-api-proxy";

const path = "/api/platform/catalog/categories";

export async function GET(
  request: NextRequest,
): Promise<Response> {
  return proxyRequest(request, path);
}

export async function POST(
  request: NextRequest,
): Promise<Response> {
  return proxyRequest(request, path);
}
