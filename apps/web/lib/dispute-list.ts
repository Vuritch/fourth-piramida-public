import type { Row } from "@/components/dispute-workspace";

export type DisputePage = {
  items: readonly Row[];
  total: number;
  nextCursor: string | null;
  byStatus: Record<string, number>;
};

export type InitialDisputeList = { url: string; page: DisputePage };
export const disputePageSize = 25;

export function disputeListUrl(mode: "platform" | "partner", options: {
  limit?: number; partnerId?: string; cursor?: string | null; status?: string; type?: string; search?: string;
} = {}) {
  const { limit = disputePageSize, partnerId, cursor, status, type, search } = options;
  const params = new URLSearchParams({ paged: "1", limit: String(limit) });
  if (mode === "platform" && partnerId) params.set("partnerCompanyId", partnerId);
  if (cursor) params.set("cursor", cursor);
  if (status && status !== "ALL") params.set("status", status);
  if (type && type !== "ALL") params.set("targetType", type);
  if (search) params.set("search", search);
  return `/api/${mode}/disputes?${params}`;
}
