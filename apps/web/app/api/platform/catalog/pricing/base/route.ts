import type { NextRequest } from "next/server";

import {
  forwardPricingRequest,
  readJsonBody,
  readRequiredSearchParam,
} from "@/lib/pricing-api-proxy";

export async function GET(
  request: NextRequest,
): Promise<Response> {
  const productId = readRequiredSearchParam(
    request,
    "productId",
  );

  if (!productId) {
    return Response.json(
      {
        error: "VALIDATION_ERROR",
        message: "Product id is required.",
      },
      {
        status: 400,
      },
    );
  }

  const query = new URLSearchParams({ ...(request.nextUrl.searchParams.get("currentOnly") === "1" ? { currentOnly: "1" } : {}) });
  return forwardPricingRequest(
    request,
    `/api/platform/catalog/products/${encodeURIComponent(productId)}/base-prices?${query}`,
  );
}

export async function POST(
  request: NextRequest,
): Promise<Response> {
  const body = await readJsonBody(request);

  const productId =
    typeof body?.["productId"] === "string"
      ? body["productId"].trim()
      : "";

  const chargeUnit =
    typeof body?.["chargeUnit"] === "string"
      ? body["chargeUnit"]
      : null;

  const amount =
    typeof body?.["amount"] === "string"
      ? body["amount"]
      : null;

  if (!productId || !chargeUnit || amount === null) {
    return Response.json(
      {
        error: "VALIDATION_ERROR",
        message: "Product id, charge unit, and amount are required.",
      },
      {
        status: 400,
      },
    );
  }

  return forwardPricingRequest(
    request,
    `/api/platform/catalog/products/${encodeURIComponent(productId)}/base-prices`,
    {
      method: "POST",
      body: {
        chargeUnit,
        amount,
      },
    },
  );
}
