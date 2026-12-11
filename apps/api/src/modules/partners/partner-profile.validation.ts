import * as z from "zod";

export const websiteSchema = z.string().trim().max(255).refine((value) => {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password;
  } catch { return false; }
}, "Use a complete http:// or https:// website URL.");

export class PartnerProfileValidationError extends Error {
  constructor(message: string) { super(message); this.name = "PartnerProfileValidationError"; }
}

export async function assertPreferredCurrency(code: string | null | undefined, previous?: string | null) {
  if (code == null) return;
  const { database } = await import("../../database.js");
  const currency = await database.settlementCurrency.findUnique({ where: { code }, select: { isEnabled: true } });
  if (!currency || !currency.isEnabled && code !== previous) {
    throw new PartnerProfileValidationError("Choose an enabled, configured settlement currency.");
  }
}
