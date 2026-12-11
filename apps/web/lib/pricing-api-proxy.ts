import type { NextRequest } from "next/server";

import { proxyRequest } from "@/lib/internal-api-proxy";

export async function forwardPricingRequest(
  request: NextRequest,
  pathname: string,
  options: Readonly<{
    method?: string;
    body?: unknown;
  }> = {},
): Promise<Response> {
  return proxyRequest(request, pathname, { ...options, preserveQuery: false });
}

export function readRequiredSearchParam(
  request: NextRequest,
  key: string,
): string | null {
  const value = request.nextUrl.searchParams.get(key)?.trim();

  return value ? value : null;
}

export async function readJsonBody(
  request: NextRequest,
): Promise<Record<string, unknown> | null> {
  try {
    const body = (await request.json()) as unknown;

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return null;
    }

    return body as Record<string, unknown>;
  } catch {
    return null;
  }
}
