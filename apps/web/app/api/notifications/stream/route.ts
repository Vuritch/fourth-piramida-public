import type { NextRequest } from "next/server";
import { proxyRequest } from "@/lib/internal-api-proxy";
export const runtime = "nodejs";
export const GET = (request: NextRequest) => proxyRequest(request, "/api/notifications/stream", { stream: true });
