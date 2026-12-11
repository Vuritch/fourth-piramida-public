import type { RequestHandler } from "express";
import { resolveRequestSession, type RequestSession } from "./authorization.js";
import { consumeRateLimit } from "./auth-rate-limit.js";

/**
 * Shared, atomic user quotas for general API traffic.
 * Authenticated users behind the same NAT are tracked independently by user ID,
 * preventing unfair quota exhaustion. All replicas use the same quota window.
 */
export function requestRateLimit(namespace: string, max: number, window = 60): RequestHandler {
  return async (request, response, next) => {
    try {
      let actorId = (response.locals["authSession"] as RequestSession | undefined)?.user?.id;
      if (!actorId) {
        const session = await resolveRequestSession(request).catch(() => null);
        if (session) {
          response.locals["authSession"] = session;
          actorId = session.user.id;
        }
      }
      const key = actorId ? `user:${actorId}` : `ip:${request.ip ?? "unknown"}`;
      const result = await consumeRateLimit(namespace, key, { max, window });
      if (!result.allowed) {
        response.setHeader("retry-after", String(result.retryAfter ?? 60));
        response.status(429).json({ error: "RATE_LIMITED", message: "Too many requests. Please try again later." });
        return;
      }
      next();
    } catch {
      response.setHeader("retry-after", "5");
      response.status(503).json({ error: "RATE_LIMIT_UNAVAILABLE", message: "Request limits are temporarily unavailable. Please try again shortly." });
    }
  };
}
