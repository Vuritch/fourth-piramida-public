import { fetchApiResponse, readApiData } from "./api-fetch";

export async function readBookingCalendar(base: string, from: string, to: string, signal: AbortSignal, partnerCompanyId?: string) {
  const params = new URLSearchParams({ serviceFrom: from, serviceTo: to, ...(partnerCompanyId ? { partnerCompanyId } : {}) });
  const result = await readApiData<{ days?: unknown; total?: unknown; serviceFrom?: unknown; serviceTo?: unknown }>(
    await fetchApiResponse(`${base}/calendar?${params}`, { signal }));
  if (result.serviceFrom !== from || result.serviceTo !== to || !result.days || typeof result.days !== "object" || Array.isArray(result.days) ||
    typeof result.total !== "number" || !Number.isSafeInteger(result.total) || result.total < 0) throw new Error("Unable to load booking counts. Please try again.");
  const days = result.days as Record<string, unknown>;
  if (Object.entries(days).some(([date, count]) => !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < from || date > to ||
    typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) ||
    Object.values(days).reduce<number>((sum, count) => sum + Number(count), 0) !== result.total) throw new Error("Unable to load booking counts. Please try again.");
  return { days: days as Record<string, number>, total: result.total };
}
