/** Only root-relative application destinations; never schemes or authority URLs. */
export function safeApplicationLink(value: unknown): string | null {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || /[\\\u0000-\u0020]/.test(value)) return null;
  try {
    const decoded = decodeURIComponent(value);
    if (decoded.startsWith("//") || /[\\\u0000-\u001f]/.test(decoded)) return null;
    const url = new URL(value, "https://application.invalid");
    if (url.origin !== "https://application.invalid") return null;
    const legacyStatement = /^\/(partner|platform)\/finance\/statements\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})\/?$/i.exec(url.pathname);
    if (legacyStatement) {
      url.pathname = legacyStatement[1] === "partner" ? "/partner/statements" : "/statements";
      url.searchParams.set("statementId", legacyStatement[2]!);
      return url.pathname + url.search + url.hash;
    }
    return value;
  } catch { return null; }
}

export function extractSafeRedirect(params: Record<string, unknown> | URLSearchParams | null | undefined): string | null {
  if (!params) return null;
  const values: string[] = [];
  const keys = ["redirect", "returnTo", "next"];

  if (params instanceof URLSearchParams) {
    for (const key of keys) {
      const all = params.getAll(key);
      if (all.length > 1) return null;
      if (all.length === 1) values.push(all[0]!);
    }
  } else if (typeof params === "object") {
    const obj = params as Record<string, unknown>;
    for (const key of keys) {
      const val = obj[key];
      if (val === undefined || val === null) continue;
      if (Array.isArray(val)) {
        if (val.length > 1) return null;
        if (val.length === 1 && typeof val[0] === "string") values.push(val[0]);
      } else if (typeof val === "string") {
        values.push(val);
      }
    }
  }

  if (values.length !== 1) return null;
  return safeApplicationLink(values[0]);
}

export function resolvePostLoginDestination(target: string | null | undefined, userRole?: string | null): string {
  const safe = safeApplicationLink(target);
  const isPartner = ["PARTNER_ADMIN", "PARTNER_STAFF"].includes(userRole ?? "");
  if (isPartner) {
    if (safe && safe.startsWith("/explore/trips/")) {
      const rawCode = safe.replace("/explore/trips/", "").split(/[?#]/)[0] || "";
      try {
        const decoded = decodeURIComponent(rawCode).trim();
        if (/^[a-zA-Z0-9_-]{1,100}$/.test(decoded)) {
          return `/partner/products?tour=${encodeURIComponent(decoded)}`;
        }
      } catch {
        // Fallback on malformed decode
      }
      return "/partner";
    }
    return safe || "/partner";
  }
  return safe || "/";
}
