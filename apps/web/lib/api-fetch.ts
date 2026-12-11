import { accessProblemCode, showAccessProblem } from "./access-problem";
import { isFileTransfer, transferFetch, type TransferRequest } from "./file-transfer";
export class ApiRequestError extends Error {
  constructor(message: string, readonly status: number, readonly requestId: string | null, readonly retryAfter: string | null,
    readonly issues: readonly { path: string; message: string }[] = [], readonly code: string | null = null) { super(message); this.name = "ApiRequestError"; }
}

/** Keep support references when a screen stores only an error message. */
export function requestErrorMessage(error: unknown, fallback = "Unable to complete the request."): string {
  const message = error instanceof Error ? error.message : fallback;
  return error instanceof ApiRequestError && error.requestId && /^[A-Za-z0-9._:-]{1,128}$/.test(error.requestId)
    && !message.includes(`Support reference: ${error.requestId}`)
    ? `${message} Support reference: ${error.requestId}` : message;
}

const transientReadStatuses = new Set([0, 408, 500, 502, 503, 504]);
function safeRead(url: string | URL | Request, init: RequestInit): boolean {
  const method = (init.method ?? (url instanceof Request ? url.method : "GET")).toUpperCase();
  if (["GET", "HEAD"].includes(method)) return true;
  // Search uses POST to keep personal search terms out of browser/proxy URLs.
  // No other POST, PUT, PATCH or DELETE may be replayed by this client.
  const origin = typeof window !== "undefined" && window.location?.origin || "http://local.invalid";
  const target = new URL(typeof url === "string" ? url : url instanceof URL ? url.href : url.url, origin);
  return target.origin === origin && method === "POST" && typeof init.body === "string" && /^\/api\/(?:platform|partner)\/search\/?$/.test(target.pathname);
}
function waitForReadRetry(delay: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const abort = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener("abort", abort); resolve(); }, delay);
    signal.addEventListener("abort", abort, { once: true });
  });
}

function isSessionExempt(url: string | URL | Request | undefined): boolean {
  if (!url) return false;
  try {
    const raw = typeof url === "string" ? url : url instanceof URL ? url.href : "url" in url ? url.url : "";
    const pathname = new URL(raw, "http://local.invalid").pathname;
    return pathname === "/api/localization/preference" || pathname.startsWith("/api/auth/") || pathname === "/api/auth"
      || pathname.startsWith("/api/auth-recovery/") || pathname === "/api/partner-registration";
  } catch {
    return false;
  }
}

export async function readApiData<T>(response: Response, fallback = "Unable to complete the request.", dispatchExpiry = true, exempt = isSessionExempt(response.url)): Promise<T> {
  const decoded: unknown = response.headers.get("content-type")?.includes("json") ? await response.json().catch(() => null) : null;
  const payload = decoded !== null && typeof decoded === "object" && !Array.isArray(decoded) ? decoded as { data?: T; error?: string; message?: string; requestId?: string; issues?: { path: string; message: string }[] } : null;
  const requestId = response.headers.get("x-request-id") ?? payload?.requestId ?? null;
  if (!response.ok) {
    const problem = response.status === 403 ? accessProblemCode(payload?.error) : null;
    if (problem) showAccessProblem(problem);
    if (response.status === 401 && dispatchExpiry && !exempt && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("session:expired"));
    }
    const supplied = payload?.message === "An unexpected error occurred." ? undefined : payload?.message;
    const message = response.status === 401 ? exempt ? supplied ?? "Authentication failed. Please check your details and try again." : "Your session has expired. Sign in again to continue." : response.status === 403 ? supplied ?? "You do not have permission to perform this action." : response.status === 429 ? supplied ?? "Too many requests. Please try again later." : supplied ?? (response.status >= 500 ? "The service is temporarily unavailable. Please try again." : fallback);
    const code = typeof payload?.error === "string" ? payload.error : typeof (payload as Record<string, unknown> | null)?.["code"] === "string" ? (payload as Record<string, unknown>)["code"] as string : null;
    throw new ApiRequestError(message, response.status, requestId, response.headers.get("retry-after"), Array.isArray(payload?.issues) ? payload.issues.filter(issue => typeof issue?.path === "string" && typeof issue.message === "string") : [], code);
  }
  if (!payload || !("data" in payload)) throw new ApiRequestError("The service returned an unexpected response. Please try again.", response.status, requestId, null);
  return payload.data as T;
}
export async function apiFetch<T>(url: string, init: TransferRequest = {}, timeoutMs?: number): Promise<T> {
  return readApiData<T>(await fetchApiResponse(url, init, timeoutMs));
}
/** Page reads navigate on denied scope. Mutations keep errors and form state inline. */
export async function fetchApiPageResponse(url: string | URL | Request, init: TransferRequest = {}, timeoutMs?: number): Promise<Response> {
  try { return await fetchApiResponse(url, init, timeoutMs); }
  catch (error) {
    if (error instanceof ApiRequestError && error.status === 403 && !init.signal?.aborted && typeof window !== "undefined") {
      window.location.assign("/access-denied");
    }
    throw error;
  }
}
export async function fetchApiResponse(url: string | URL | Request, init: TransferRequest = {}, timeoutMs?: number): Promise<Response> {
  const fileTransfer = typeof window !== "undefined" && isFileTransfer(url, init);
  const signals = [AbortSignal.timeout(timeoutMs ?? (fileTransfer ? 130000 : 30000)), ...(init.signal ? [init.signal] : [])];
  const signal = AbortSignal.any(signals), retryable = safeRead(url, init);
  for (let attempt = 0; ; attempt++) {
   try {
    // Preserve Next's explicit public-catalog revalidation policy on server reads.
    const response = await (fileTransfer ? transferFetch : fetch)(url, { ...("next" in init ? {} : { cache: "no-store" as const }), ...init, signal });
    // This exact rejection happens before the upload parser/handler. Replaying
    // its Blob is safe; ambiguous failures and financial mutations stay manual.
    if (fileTransfer && !retryable && response.status === 503 && attempt < 2 && init.body instanceof Blob) {
      const rejected = await response.clone().json().catch(() => null);
      if (rejected?.error === "DOCUMENTS_BUSY") {
        await response.body?.cancel();
        await waitForReadRetry(2000 + Math.floor(Math.random() * 250), signal);
        continue;
      }
    }
    if (response.status === 401 && !isSessionExempt(url) && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("session:expired"));
    }
    if ([401, 403, 408, 429].includes(response.status) || response.status >= 500) await readApiData(response, undefined, false, isSessionExempt(url));
    // Keep validation/conflict response contracts available to the caller, while
    // making malformed successful API replies fail before they enter form state.
    const readJson = response.json.bind(response);
    const pathname = new URL(typeof url === "string" ? url : url instanceof URL ? url.href : url.url, "http://local.invalid").pathname;
    const envelope = /^\/api\/(platform|partner|notifications|search)(\/|$)/.test(pathname);
    response.json = async () => {
      let payload: unknown;
      try { payload = await readJson(); }
      catch { throw new ApiRequestError("The service returned an unexpected response. Please try again.", response.status, response.headers.get("x-request-id"), null); }
      if (response.ok && envelope && (!payload || typeof payload !== "object" || Array.isArray(payload) || !("data" in payload))) {
        throw new ApiRequestError("The service returned an unexpected response. Please try again.", response.status, response.headers.get("x-request-id"), null);
      }
      return payload;
    };
    return response;
  }
   catch (cause) {
    if (init.signal?.aborted) throw cause;
    const error = cause instanceof ApiRequestError ? cause : new ApiRequestError(signal.aborted || cause instanceof Error && cause.name === "TimeoutError" ? "The request took too long. Please try again." : "Unable to connect. Check your connection and try again.", 0, null, null);
    if (!retryable || attempt >= 2 || signal.aborted || !transientReadStatuses.has(error.status)) throw error;
    const requestedDelay = error.retryAfter === null ? 0 : /^\d+(?:\.\d+)?$/.test(error.retryAfter)
      ? Number(error.retryAfter) * 1000 : Math.max(0, Date.parse(error.retryAfter) - Date.now());
    // Long retry windows remain visible to the user rather than tying up a page.
    if (!Number.isFinite(requestedDelay) || requestedDelay > 2000) throw error;
    try { await waitForReadRetry(Math.max(requestedDelay, [200, 600][attempt]!) + Math.floor(Math.random() * 100), signal); }
    catch (aborted) { if (init.signal?.aborted) throw aborted; throw error; }
   }
  }
}
