import type { RequestHandler } from "express";
import { env } from "./env.js";

export function mutationOriginAllowed(method: string, origin: string | undefined,
  fetchSite: string | undefined, allowedOrigin = env.WEB_ORIGIN): boolean {
  if (["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase())) return true;
  if (fetchSite === "cross-site") return false;
  if (origin !== undefined) return origin === new URL(allowedOrigin).origin;
  // Browsers send Origin or Fetch Metadata on cookie mutations. CLI/server
  // calls without browser metadata remain usable; browser mutations fail closed.
  return fetchSite === undefined;
}
export const enforceMutationOrigin: RequestHandler = (request, response, next) => {
  if (!mutationOriginAllowed(request.method, request.get("origin"), request.get("sec-fetch-site"))) {
    response.status(403).json({ error: "UNTRUSTED_ORIGIN", message: "This request did not originate from the trusted website." });
    return;
  }
  next();
};
