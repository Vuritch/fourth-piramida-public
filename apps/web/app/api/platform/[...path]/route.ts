import type { NextRequest } from "next/server";
import { proxyRequest } from "@/lib/internal-api-proxy";

async function forward(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  if (!path.length || path.some((part) => !part || part === "." || part === ".." || /[\\/]/.test(part)))
    return Response.json({ message: "The API path is invalid." }, { status: 400 });
  return proxyRequest(request, "/api/platform/" + path.map(encodeURIComponent).join("/"),
    ["pdf", "voucher.pdf", "pdf-download", "voucher-download"].includes(path.at(-1) ?? "") ? { timeoutMs: 90000 } : {});
}
export { forward as GET, forward as POST, forward as PUT, forward as PATCH, forward as DELETE };
