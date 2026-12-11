import type { NextRequest } from "next/server";
import { getInternalApiUrl } from "./internal-api-url";
export { getInternalApiUrl } from "./internal-api-url";

const forwarded = ["accept", "accept-language", "content-type", "cookie", "origin", "sec-fetch-site", "user-agent", "range", "if-none-match", "if-modified-since", "last-event-id", "x-csrf-token", "x-document-code", "x-passenger-ordinal", "x-file-name", "x-collector", "x-visibility", "x-upload-request-id", "x-reply-to-id"];
export function forwardedApiHeaders(source: Headers): Headers {
  const headers = new Headers();
  for (const name of forwarded) { const value = source.get(name); if (value !== null) headers.set(name, value); }
  // Enable only when the web service is reachable exclusively through a trusted edge that overwrites this header.
  if (process.env["WEB_TRUST_PROXY"] === "true" && source.has("x-forwarded-for")) headers.set("x-forwarded-for", source.get("x-forwarded-for")!);
  return headers;
}
const secretRoutePrefixes = [
  "/api/auth/reset-password",
  "/api/auth/verify-email",
  "/api/auth/invitation",
  "/api/auth/accept-invitation",
  "/api/auth/magic-link",
  "/api/auth/verify",
  "/api/partner-invitations/accept",
  "/api/partner-invitations/acceptance",
];

const connectionCodes = new Set([
  "ECONNREFUSED", "ECONNRESET", "ECONNABORTED", "ETIMEDOUT",
  "EHOSTUNREACH", "ENETUNREACH", "ENOTFOUND", "EAI_AGAIN",
  "UND_ERR_SOCKET", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT"
]);

if (typeof process !== "undefined" && typeof process.on === "function") {
  const globalAny = globalThis as Record<string, unknown>;
  if (!globalAny["__fp_abort_guard_installed"]) {
    globalAny["__fp_abort_guard_installed"] = true;
    const isAbortError = (error: any): boolean => {
      const code = error?.code || error?.cause?.code;
      const message = error?.message || error?.cause?.message || "";
      return (
        code === "ECONNRESET" ||
        code === "EPIPE" ||
        code === "ERR_STREAM_PREMATURE_CLOSE" ||
        code === "UND_ERR_SOCKET" ||
        message === "aborted" ||
        error?.name === "AbortError"
      );
    };
    if (typeof process.emit === "function") {
      const originalEmit = process.emit;
      // @ts-expect-error override process.emit
      process.emit = function (name: string, ...args: any[]) {
        if (name === "uncaughtException" && isAbortError(args[0])) {
          return true;
        }
        return originalEmit.apply(this, [name, ...args] as any);
      };
    }
    process.on("uncaughtException", (error: any) => {
      if (isAbortError(error)) {
        return;
      }
      console.error("[Uncaught Exception]", error);
    });
  }
}

export function sanitizeProxyPath(pathname: string): string {
  const cleanPath = pathname.split("?")[0] ?? "";
  for (const prefix of secretRoutePrefixes) {
    if (cleanPath === prefix || cleanPath.startsWith(prefix + "/")) {
      return `${prefix}/[redacted]`;
    }
  }
  const segments = cleanPath.split("/").filter(Boolean);
  const safe = segments.map((seg, i, arr) => {
    const prev = arr[i - 1]?.toLowerCase();
    if (prev && ["reset-password", "verify-email", "invitation", "invitations", "acceptance", "token"].includes(prev)) {
      return "[redacted]";
    }
    return seg;
  });
  return "/" + safe.join("/");
}

function extractSafeCode(error: unknown, depth = 0, seen = new Set<object>()): string | null {
  if (!error || typeof error !== "object" || seen.has(error) || depth > 5) return null;
  seen.add(error);
  const rec = error as Record<string, unknown>;
  if (typeof rec["code"] === "string") {
    const code = rec["code"].toUpperCase();
    if (connectionCodes.has(code) || /^[A-Z0-9_]{3,32}$/.test(code)) return code;
  }
  const fromCause = extractSafeCode(rec["cause"], depth + 1, seen);
  if (fromCause) return fromCause;
  if (Array.isArray(rec["errors"])) {
    for (const item of rec["errors"]) {
      const fromSub = extractSafeCode(item, depth + 1, seen);
      if (fromSub) return fromSub;
    }
  }
  return null;
}

function fileTransferTimeout(pathname: string) {
  const fileRoute = /\/(?:media\/upload|documents(?:\/[^/]+)?|[^/]*receipts(?:\/[^/]+)?|receipt|receipt-file|attachments(?:\/[^/]+)?|storage\/files\/download)$/.test(pathname);
  return fileRoute ? 125000 : 30000;
}

export async function proxyRequest(request: NextRequest, pathname: string, options: { timeoutMs?: number; method?: string; body?: unknown; preserveQuery?: boolean; stream?: boolean } = {}): Promise<Response> {
  try {
    const target = new URL(pathname, getInternalApiUrl());
    if (options.preserveQuery !== false) for (const name of new Set(request.nextUrl.searchParams.keys())) {
      // Older callers already include the query in pathname. Copy each group
      // once, retaining deliberate target values and legitimate repeated values.
      if (!target.searchParams.has(name)) for (const value of request.nextUrl.searchParams.getAll(name)) target.searchParams.append(name, value);
    }
    const method = (options.method ?? request.method).toUpperCase(), body = method === "GET" || method === "HEAD" ? undefined : options.body !== undefined ? JSON.stringify(options.body) : request.body ?? undefined;
    const forwardedHeaders = forwardedApiHeaders(request.headers);
    if (options.body !== undefined) forwardedHeaders.set("content-type", "application/json");
    // A stream needs a bounded handshake, not a timer that aborts its body later.
    const handshake = new AbortController();
    const onAbort = () => handshake.abort();
    if (options.stream) {
      request.signal.addEventListener("abort", onAbort, { once: true });
    }
    const timer = options.stream ? setTimeout(() => handshake.abort(), options.timeoutMs ?? 10000) : null;
    let upstream: Response;
    try {
      upstream = await fetch(target, { method, headers: forwardedHeaders, ...(body ? { body, duplex: "half" } : {}), cache: "no-store", redirect: "manual",
        signal: options.stream ? handshake.signal : AbortSignal.any([request.signal, AbortSignal.timeout(options.timeoutMs ?? fileTransferTimeout(pathname))]) } as RequestInit);
    } finally {
      if (options.stream) request.signal.removeEventListener("abort", onAbort);
      if (timer) clearTimeout(timer);
    }
    const headers = new Headers(upstream.headers);
    for (const name of ["connection", "transfer-encoding", "content-length", "content-encoding"]) headers.delete(name);
    if (typeof upstream.headers.getSetCookie === "function") {
      const cookies = upstream.headers.getSetCookie();
      if (cookies.length) { headers.delete("set-cookie"); for (const cookie of cookies) headers.append("set-cookie", cookie); }
    }
    if (method === "HEAD" || [204, 205, 304].includes(upstream.status)) {
      return new Response(null, { status: upstream.status, statusText: upstream.statusText, headers });
    }
    if (options.stream && upstream.ok && upstream.body) {
      if (typeof (upstream.body as any)?.on === "function") {
        (upstream.body as any).on("error", () => {});
      }
      const reader = upstream.body.getReader();
      let cancelled = false;

      const cancelStream = async () => {
        if (cancelled) return;
        cancelled = true;
        try {
          await reader.cancel();
        } catch {
          // Quietly ignore reader cancel errors
        }
      };

      if (request.signal.aborted) {
        void cancelStream();
      } else {
        request.signal.addEventListener("abort", () => { void cancelStream(); }, { once: true });
      }

      const body = new ReadableStream<Uint8Array>({
        async pull(controller) {
          if (cancelled) return;
          try {
            const result = await reader.read();
            if (cancelled) return;
            if (result.done) {
              controller.close();
            } else {
              controller.enqueue(result.value);
            }
          } catch {
            if (!cancelled) {
              cancelled = true;
              try { controller.close(); } catch {}
            }
          }
        },
        async cancel() {
          await cancelStream();
        },
      });
      return new Response(body, { status: upstream.status, statusText: upstream.statusText, headers });
    }
    if (upstream.body && typeof (upstream.body as any)?.on === "function") {
      (upstream.body as any).on("error", () => {});
    }
    return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers });
  } catch (error) {
    const requestId = crypto.randomUUID();
    const method = (options.method ?? request.method).toUpperCase();
    const safePath = sanitizeProxyPath(pathname);
    const code = extractSafeCode(error);
    const isClientAbort = request.signal.aborted;
    const isTimeout = !isClientAbort && ((error instanceof Error && error.name === "TimeoutError") || code === "ETIMEDOUT");

    if (isClientAbort) {
      console.warn(`[BFF Proxy Client Abort] requestId=${requestId} method=${method} path=${safePath} kind=CLIENT_ABORTED`);
      return Response.json(
        { error: "CLIENT_ABORTED", message: "Request was cancelled by the client.", requestId },
        { status: 408, headers: { "x-request-id": requestId } }
      );
    }

    if (isTimeout) {
      console.error(`[BFF Proxy Error] requestId=${requestId} method=${method} path=${safePath} kind=TIMEOUT code=${code ?? "ETIMEDOUT"}`);
      return Response.json(
        { error: "GATEWAY_TIMEOUT", message: "The service request timed out. Please try again.", requestId },
        { status: 504, headers: { "x-request-id": requestId } }
      );
    }

    const kind = code === "ECONNREFUSED" ? "CONNECTION_REFUSED" : code ? "CONNECTION_FAILED" : "UPSTREAM_ERROR";
    console.error(`[BFF Proxy Error] requestId=${requestId} method=${method} path=${safePath} kind=${kind}${code ? ` code=${code}` : ""}`);
    return Response.json(
      { error: "INTERNAL_PROXY_ERROR", message: "The service is temporarily unavailable. Please try again.", requestId },
      { status: 502, headers: { "x-request-id": requestId } }
    );
  }
}
