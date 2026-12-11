import type { NextRequest } from "next/server";
import { proxyRequest } from "./internal-api-proxy";

/** Generated named routes retain their method contracts and share one proxy implementation. */
export function createApiProxyRoute(pattern: string) {
  return async (request: NextRequest, context: { params: Promise<Record<string, string>> }) => {
    const params = pattern.includes("[") ? await context.params : {};
    const parts = pattern.split("/");
    for (let index = 0; index < parts.length; index++) {
      const part = parts[index]!;
      if (!part.startsWith("[") || !part.endsWith("]")) continue;
      const value = params[part.slice(1, -1)];
      if (typeof value !== "string" || !value || /[\\/]/.test(value)) {
        return Response.json({ message: "The API path is invalid." }, { status: 400 });
      }
      parts[index] = encodeURIComponent(value);
    }
    return proxyRequest(request, parts.join("/"), pattern.endsWith("/monthly-export") ? { timeoutMs: 120000 } : {});
  };
}
