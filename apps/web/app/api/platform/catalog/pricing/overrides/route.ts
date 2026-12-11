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

  const query = new URLSearchParams({ ...(request.nextUrl.searchParams.get("currentOnly") === "1" ? { currentOnly: "1" } : {}), ...(readRequiredSearchParam(request, "partnerCompanyId") ? { partnerCompanyId: readRequiredSearchParam(request, "partnerCompanyId")! } : {}) });
  return forwardPricingRequest(
    request,
    `/api/platform/catalog/products/${encodeURIComponent(productId)}/partner-price-overrides?${query}`,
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

  const partnerCompanyId =
    typeof body?.["partnerCompanyId"] === "string"
      ? body["partnerCompanyId"].trim()
      : "";

  const chargeUnit =
    typeof body?.["chargeUnit"] === "string"
      ? body["chargeUnit"]
      : null;

  const amount =
    typeof body?.["amount"] === "string"
      ? body["amount"]
      : null;

  if (
    !productId ||
    !partnerCompanyId ||
    !chargeUnit ||
    amount === null
  ) {
    return Response.json(
      {
        error: "VALIDATION_ERROR",
        message:
          "Product id, partner company id, charge unit, and amount are required.",
      },
      {
        status: 400,
      },
    );
  }

  return forwardPricingRequest(
    request,
    `/api/platform/catalog/products/${encodeURIComponent(productId)}/partner-price-overrides`,
    {
      method: "POST",
      body: {
        partnerCompanyId,
        chargeUnit,
        amount,
      },
    },
  );
}

export async function DELETE(
  request: NextRequest,
): Promise<Response> {
  const body = await readJsonBody(request);

  const productId =
    typeof body?.["productId"] === "string"
      ? body["productId"].trim()
      : "";

  const partnerCompanyId =
    typeof body?.["partnerCompanyId"] === "string"
      ? body["partnerCompanyId"].trim()
      : "";

  const chargeUnit =
    typeof body?.["chargeUnit"] === "string"
      ? body["chargeUnit"]
      : "";

  if (!productId || !partnerCompanyId || !chargeUnit) {
    return Response.json(
      {
        error: "VALIDATION_ERROR",
        message:
          "Product id, partner company id, and charge unit are required.",
      },
      {
        status: 400,
      },
    );
  }

  return forwardPricingRequest(
    request,
    `/api/platform/catalog/products/${encodeURIComponent(productId)}/partner-price-overrides/${encodeURIComponent(partnerCompanyId)}/${encodeURIComponent(chargeUnit)}`,
    {
      method: "DELETE",
      body: {},
    },
  );
}
