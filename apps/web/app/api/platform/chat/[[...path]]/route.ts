import type { NextRequest } from "next/server";
import { proxyRequest } from "@/lib/internal-api-proxy";

async function handle(request: NextRequest, context: { params: Promise<{ path?: string[] }> }) {
  const { path = [] } = await context.params;
  if (path.some(segment => !segment || /[\\/]/.test(segment))) return Response.json({ error: "INVALID_PATH" }, { status: 400 });
  return proxyRequest(request, `/api/platform/chat/${path.map(encodeURIComponent).join("/")}`, { timeoutMs: 90000 });
}
export { handle as GET, handle as POST, handle as DELETE };
