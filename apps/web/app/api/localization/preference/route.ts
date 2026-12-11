import type { NextRequest } from "next/server";
import { proxyRequest } from "@/lib/internal-api-proxy";
export const PUT = (request: NextRequest) => proxyRequest(request, "/api/localization/preference");
