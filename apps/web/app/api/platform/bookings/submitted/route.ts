import type { NextRequest } from "next/server";
import { proxyRequest } from "@/lib/internal-api-proxy";

export const GET = (request: NextRequest) => proxyRequest(request, `/api/platform/bookings/submitted${request.nextUrl.search}`);
