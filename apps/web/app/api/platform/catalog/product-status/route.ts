import { forwardPricingRequest } from "@/lib/pricing-api-proxy";
import type { NextRequest } from "next/server";

type StatusRequestBody = Readonly<{
  productId?: unknown;
  status?: unknown;
  reason?: unknown;
}>;



export async function POST(
  request: NextRequest,
): Promise<Response> {
  let payload: StatusRequestBody;

  try {
    payload = (await request.json()) as StatusRequestBody;
  } catch {
    return Response.json(
      {
        error: "VALIDATION_ERROR",
        message: "The product status request body is invalid.",
      },
      {
        status: 400,
      },
    );
  }

  if (
    typeof payload.productId !== "string" ||
    payload.productId.length === 0 ||
    typeof payload.status !== "string" ||
    payload.status.length === 0
  ) {
    return Response.json(
      {
        error: "VALIDATION_ERROR",
        message: "Product id and target status are required.",
      },
      {
        status: 400,
      },
    );
  }

  return forwardPricingRequest(request, `/api/platform/catalog/products/${encodeURIComponent(payload.productId)}/status`, { method: "POST", body: { status: payload.status, ...(payload.reason !== undefined ? { reason: payload.reason } : {}) } });
}
