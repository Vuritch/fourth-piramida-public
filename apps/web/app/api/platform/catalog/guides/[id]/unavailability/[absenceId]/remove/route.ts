import type { NextRequest } from "next/server";
import { proxyRequest } from "@/lib/internal-api-proxy";

export function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string; absenceId: string }> },
) {
  return context.params.then(({ id, absenceId }) =>
    proxyRequest(
      request,
      `/api/platform/catalog/guides/${encodeURIComponent(id)}/unavailability/${encodeURIComponent(absenceId)}/remove`,
    ),
  );
}
