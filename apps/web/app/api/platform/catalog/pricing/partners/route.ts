import type { NextRequest } from "next/server";

import { forwardPricingRequest } from "@/lib/pricing-api-proxy";

export async function GET(
  request: NextRequest,
): Promise<Response> {
  return forwardPricingRequest(
    request,
    "/api/platform/partners",
  );
}
