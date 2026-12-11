import "server-only";
import { cache } from "react";
import { getInternalApiUrl } from "./internal-api-url";

const services = {
  accessContext: { path: "/api/access-context", label: "Workspace access", unavailable: "Workspace access is unavailable.", invalid: "Workspace access returned an invalid payload." },
  session: { path: "/api/auth/get-session", label: "Authentication service", unavailable: "Authentication service is unavailable. Ensure the API service is running.", invalid: "Authentication service returned an invalid session payload." },
  partnerAccess: { path: "/api/partner/access", label: "Partner access service", unavailable: "Partner access service is unavailable. Ensure the API service is running.", invalid: "Partner access service returned an invalid access payload." },
  securityPolicy: { path: "/api/security-policy", label: "Security policy", unavailable: "Security policy is unavailable.", invalid: "Security policy returned an invalid payload." },
} as const;
type Service = keyof typeof services;
type Failure = "network" | "timeout" | "http" | "invalid_json" | "invalid_payload";
// A development API restart can outlast five seconds. Use the existing 15-second
// deadline without extending it, caching authorization, or retrying access denials.
const retryDelays = [500, 1500, 3000, 3000, 3000, 3000] as const;
const retryStatuses = new Set([408, 500, 502, 503, 504]);
const connectionCodes = new Set(["ECONNREFUSED", "ECONNRESET", "ECONNABORTED", "ETIMEDOUT", "EHOSTUNREACH", "ENETUNREACH", "ENOTFOUND", "EAI_AGAIN", "UND_ERR_SOCKET", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT"]);

export class InternalApiReadError extends Error {
  constructor(service: Service, readonly kind: Failure, readonly status: number | null = null, readonly requestId: string | null = null) {
    super(kind === "http" ? `${services[service].label} returned HTTP ${status}.`
      : kind === "invalid_payload" ? services[service].invalid
      : kind === "invalid_json" ? `${services[service].label} returned invalid JSON.` : services[service].unavailable);
    this.name = "InternalApiReadError";
  }
}

// Keep raw exception messages, URLs, cookies and response bodies out of diagnostics.
function connectionDiagnostic(error: unknown): { errorName: string; errorCode: string | null } {
  const names = new Set(["Error", "TypeError", "AbortError", "TimeoutError", "SyntaxError"]);
  const errorName = error instanceof Error && names.has(error.name) ? error.name : "Error";
  const seen = new Set<object>();
  const code = (value: unknown, depth = 0): string | null => {
    if (!value || typeof value !== "object" || seen.has(value) || depth > 4) return null;
    seen.add(value);
    const row = value as Record<string, unknown>;
    if (typeof row["code"] === "string" && connectionCodes.has(row["code"])) return row["code"];
    const nested = code(row["cause"], depth + 1);
    if (nested) return nested;
    for (const item of Array.isArray(row["errors"]) ? row["errors"] : []) {
      const found = code(item, depth + 1); if (found) return found;
    }
    return null;
  };
  return { errorName, errorCode: code(error) };
}

export function invalidInternalApiPayload(service: Service): InternalApiReadError {
  console.error(JSON.stringify({ event: "workspace_dependency_failed", service, kind: "invalid_payload" }));
  return new InternalApiReadError(service, "invalid_payload");
}

/** Share reads only within a React server render, keyed by service and cookie. Never persist authorization between requests. */
export const readInternalApiJson = cache(async (service: Service, cookie: string): Promise<unknown> => {
  const started = Date.now(), deadline = started + 15000;
  let attempts = 0;
  while (true) {
    attempts++;
    let failure: InternalApiReadError, diagnostic: ReturnType<typeof connectionDiagnostic> | null = null;
    const remaining = deadline - Date.now();
    try {
      if (remaining <= 0) throw new DOMException("Request deadline reached", "TimeoutError");
      const signal = AbortSignal.timeout(remaining);
      const response = await fetch(`${getInternalApiUrl()}${services[service].path}`, {
        method: "GET", headers: { cookie }, cache: "no-store", redirect: "manual", signal,
      });
      if (!response.ok) {
        // Discard transient error bodies before another connection is attempted.
        if (retryStatuses.has(response.status)) await response.body?.cancel();
        const reference = response.headers.get("x-request-id");
        throw new InternalApiReadError(service, "http", response.status, reference && /^[A-Za-z0-9._:-]{1,128}$/.test(reference) ? reference : null);
      }
      const payload: unknown = await response.json();
      if (signal.aborted || Date.now() >= deadline) throw new DOMException("Request deadline reached", "TimeoutError");
      if (attempts > 1) console.info(JSON.stringify({ event: "workspace_dependency_recovered", service, attempts, elapsedMs: Date.now() - started }));
      return payload;
    } catch (cause) {
      if (cause instanceof InternalApiReadError) failure = cause;
      else {
        diagnostic = connectionDiagnostic(cause);
        failure = new InternalApiReadError(service, cause instanceof SyntaxError ? "invalid_json" : diagnostic.errorName === "TimeoutError" || diagnostic.errorName === "AbortError" ? "timeout" : "network");
      }
    }
    const delay = retryDelays[attempts - 1];
    const transient = failure.kind === "network" || failure.kind === "timeout" || failure.kind === "http" && retryStatuses.has(failure.status!);
    if (!transient || delay === undefined || Date.now() + delay >= deadline) {
      // A Partner 401 is an ordinary unauthenticated result handled by its caller.
      if (!(service === "partnerAccess" && failure.status === 401)) console.error(JSON.stringify({
        event: "workspace_dependency_failed", service, attempts, elapsedMs: Date.now() - started,
        kind: failure.kind, status: failure.status, upstreamRequestId: failure.requestId, ...diagnostic,
      }));
      throw failure;
    }
    console.warn(JSON.stringify({ event: "workspace_dependency_retry", service, attempt: attempts, delayMs: delay,
      kind: failure.kind, status: failure.status, ...diagnostic }));
    await new Promise<void>(resolve => setTimeout(resolve, delay));
  }
});
