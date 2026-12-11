import type { NextRequest } from "next/server";
import { proxyRequest } from "@/lib/internal-api-proxy";

export const POST = (request: NextRequest) =>
  proxyRequest(request, "/api/auth-recovery/request-password-reset", { timeoutMs: 15000 });
