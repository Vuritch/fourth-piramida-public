import { ApiRequestError, apiFetch } from "./api-fetch";

/** Prepare through JSON; let the browser/download manager handle the authenticated file request. */
export async function preparePdfDownload(url: string, locale: string, kind: "voucher" | "statement") {
  const expected = new URL(url, "http://local.invalid");
  const prepareUrl = kind === "voucher" ? url.replace(/\/voucher\.pdf$/, "/voucher-download") : url.replace(/\/pdf$/, "/pdf-download");
  if (prepareUrl === url) throw new Error("The PDF download address is invalid.");
  const data = await apiFetch<unknown>(prepareUrl, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ locale }) }, 90000);
  const document = data !== null && typeof data === "object" ? data as Record<string, unknown> : {};
  let target: URL | null = null;
  try { if (typeof document["downloadUrl"] === "string") target = new URL(document["downloadUrl"], expected.origin); } catch { /* Treat malformed URLs as invalid preparation metadata. */ }
  if (!target || target.origin !== expected.origin || target.pathname !== expected.pathname || !/^[a-f0-9]{64}$/.test(target.searchParams.get("download") ?? "") ||
    document["locale"] !== locale || typeof document["filename"] !== "string" || !document["filename"].endsWith(".pdf")) {
    throw new ApiRequestError("The PDF could not be prepared. Please try again shortly.", 502, null, null);
  }
  return { downloadUrl: target.pathname + target.search, filename: document["filename"].replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_") };
}
