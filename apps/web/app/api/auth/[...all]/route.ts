import type { NextRequest } from "next/server";
import { proxyRequest } from "@/lib/internal-api-proxy";
type Context = { params: Promise<{ all: string[] }> };
async function proxyAuthRequest(request: NextRequest, context: Context) {
  const { all } = await context.params;
  return proxyRequest(request, `/api/auth/${all.map(encodeURIComponent).join("/")}`, { timeoutMs: 15000 });
}
export const GET = proxyAuthRequest;
export const POST = proxyAuthRequest;
export const PUT = proxyAuthRequest;
export const PATCH = proxyAuthRequest;
export const DELETE = proxyAuthRequest;
export const OPTIONS = proxyAuthRequest;
