import "server-only";
import { headers } from "next/headers";
import { DisputeWorkspace } from "@/components/dispute-workspace";
import { disputeListUrl, type DisputePage, type InitialDisputeList } from "@/lib/dispute-list";
import { getInternalApiUrl } from "@/lib/internal-api-url";

type SearchParams = Record<string, string | string[] | undefined>;

export async function DisputePageContent({ mode, searchParams }: {
  mode: "platform" | "partner"; searchParams: Promise<SearchParams>;
}) {
  const [requestHeaders, params] = await Promise.all([headers(), searchParams]);
  const cookie = requestHeaders.get("cookie");
  const first = (value: SearchParams[string]) => Array.isArray(value) ? value[0] : value;
  const partnerId = first(params["partnerId"]) || first(params["partnerCompanyId"]) || "";
  const url = disputeListUrl(mode, { partnerId });
  let initialList: InitialDisputeList | null = null;
  if (cookie) {
    try {
      // Use the same access-gated endpoint and authenticated scope as the browser.
      const response = await fetch(new URL(url, getInternalApiUrl()), {
        headers: { cookie }, cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(1500),
      });
      if (response.ok) {
        const { data } = await response.json() as { data?: DisputePage };
        if (data && Array.isArray(data.items) && Number.isInteger(data.total) && data.byStatus &&
          (data.nextCursor === null || typeof data.nextCursor === "string")) initialList = { url, page: data };
      }
    } catch {
      // The workspace's regular request handles transient failures and retry feedback.
    }
  }
  return <DisputeWorkspace mode={mode} initialList={initialList} />;
}
