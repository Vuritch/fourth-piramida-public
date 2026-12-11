import type { NextRequest } from "next/server";

import { proxyRequest } from "@/lib/internal-api-proxy";

type CategoryRouteContext = Readonly<{
  params: Promise<{
    categoryId: string;
  }>;
}>;

export async function PATCH(
  request: NextRequest,
  context: CategoryRouteContext,
): Promise<Response> {
  const { categoryId } = await context.params;

  return proxyRequest(
    request,
    `/api/platform/catalog/categories/${encodeURIComponent(categoryId)}`,
  );
}
