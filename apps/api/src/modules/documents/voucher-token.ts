import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "../../env.js";

function getVoucherSecrets(): { current: string; ring: string[] } {
  const dedicated = process.env["VOUCHER_SIGNING_SECRET"]?.trim();
  const authFallback = (env.BETTER_AUTH_SECRET || process.env["BETTER_AUTH_SECRET"])?.trim();
  const previousRaw = process.env["VOUCHER_PREVIOUS_SIGNING_SECRETS"]?.trim() || "";
  const previousList = previousRaw ? previousRaw.split(",").map((s) => s.trim()).filter(Boolean) : [];

  const current = dedicated || authFallback || "voucher-signing-key-fallback";
  const ring = [current];

  // If dedicated secret is configured, keep auth secret and previous secrets in the key ring during rotation
  if (dedicated && authFallback && dedicated !== authFallback && !ring.includes(authFallback)) {
    ring.push(authFallback);
  }
  for (const prev of previousList) {
    if (!ring.includes(prev)) ring.push(prev);
  }

  return { current, ring };
}

function computeToken(secret: string, bookingId: string, reference: string): string {
  return createHmac("sha256", secret)
    .update(`voucher-verification:${bookingId}:${reference}`)
    .digest("hex")
    .slice(0, 24);
}

export function generateVoucherVerificationToken(bookingId: string, reference: string): string {
  const { current } = getVoucherSecrets();
  return computeToken(current, bookingId, reference);
}

export function verifyVoucherVerificationToken(token: string | null | undefined, bookingId: string, reference: string): boolean {
  if (!token || typeof token !== "string") return false;
  try {
    const { ring } = getVoucherSecrets();
    const tokenBuf = Buffer.from(token);

    for (const secret of ring) {
      const expected = computeToken(secret, bookingId, reference);
      const expectedBuf = Buffer.from(expected);
      if (tokenBuf.length === expectedBuf.length && timingSafeEqual(tokenBuf, expectedBuf)) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

export function maskTravelerName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "—";
  const parts = trimmed.split(/\s+/);
  return parts
    .map((part) => {
      if (part.length <= 1) return part;
      return `${part[0]}${"*".repeat(Math.min(part.length - 1, 4))}`;
    })
    .join(" ");
}

