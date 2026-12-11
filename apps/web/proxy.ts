import { NextResponse, type NextRequest } from "next/server";
import { sessionCookieNames } from "./lib/session-cookie-names";

export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const development = process.env.NODE_ENV !== "production";
  const secureOrigin = process.env["WEB_ORIGIN"]?.startsWith("https://") === true;
  const csp = `default-src 'self'; script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${development ? " 'unsafe-eval'" : ""}; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self'; font-src 'self'; connect-src 'self'${development ? " ws: wss:" : ""}; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'${secureOrigin && !development ? "; upgrade-insecure-requests" : ""}`;
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", csp);

  // Visitors without a session see the public landing page at the site root;
  // signed-in users keep their workspace there.
  const isAnonymousRoot = request.nextUrl.pathname === "/" && !sessionCookieNames.some((name) => request.cookies.has(name));
  headers.set("x-fp-page-path", isAnonymousRoot ? "/explore" : request.nextUrl.pathname);
  const response = isAnonymousRoot
    ? NextResponse.rewrite(new URL("/explore", request.url), { request: { headers } })
    : NextResponse.next({ request: { headers } });

  if (!development && process.env["HSTS_INCLUDE_SUBDOMAINS"] === "true") {
    response.headers.set("strict-transport-security", "max-age=31536000; includeSubDomains");
  }
  response.headers.set(development || process.env["CSP_REPORT_ONLY"] === "true" ? "content-security-policy-report-only" : "content-security-policy", csp);
  if (!request.nextUrl.pathname.startsWith("/api/") || ["GET", "HEAD", "OPTIONS"].includes(request.method)) return response;
  // Better Auth applies its own origin/CSRF checks to authentication routes.
  // Business routes share this guard.
  if (request.nextUrl.pathname.startsWith("/api/auth/")) return response;
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  const trustedOrigin = process.env["WEB_ORIGIN"] ? new URL(process.env["WEB_ORIGIN"]).origin : request.nextUrl.origin;
  if (fetchSite === "cross-site" || origin !== null && origin !== trustedOrigin || origin === null && fetchSite !== null) {
    return NextResponse.json({ error: "UNTRUSTED_ORIGIN", message: "This request did not originate from the trusted website." }, { status: 403 });
  }
  return response;
}
export const config = { matcher: "/((?!_next/static|_next/image|favicon.ico|uploads/).*)" };
