import type { NextRequest } from "next/server";

import {
  forwardPricingRequest,
  readRequiredSearchParam,
} from "@/lib/pricing-api-proxy";

export async function GET(
  request: NextRequest,
): Promise<Response> {
  const productId = readRequiredSearchParam(
    request,
    "productId",
  );

  const partnerCompanyId = readRequiredSearchParam(
    request,
    "partnerCompanyId",
  );

  if (!productId || !partnerCompanyId) {
    return Response.json(
      {
        error: "VALIDATION_ERROR",
        message:
          "Product id and partner company id are required.",
      },
      {
        status: 400,
      },
    );
  }

  return forwardPricingRequest(
    request,
    `/api/platform/catalog/products/${encodeURIComponent(productId)}/effective-prices/${encodeURIComponent(partnerCompanyId)}`,
  );
}
