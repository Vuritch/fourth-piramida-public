import type { NextRequest } from "next/server";

import { proxyRequest } from "@/lib/internal-api-proxy";

type Context = Readonly<{ params: Promise<{ categoryId: string; locale: string }> }>;

export async function PUT(request: NextRequest, context: Context): Promise<Response> {
  const { categoryId, locale } = await context.params;
  return proxyRequest(
    request,
    `/api/platform/catalog/categories/${encodeURIComponent(categoryId)}/translations/${encodeURIComponent(locale)}`,
  );
}
