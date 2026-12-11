import { database } from "../../database.js";

/** Only published company receiving accounts, never partner payout destinations. */
export async function paymentInstructions(currency: string) {
  const methods = await database.walletPaymentMethod.findMany({ where: { status: "PUBLISHED", kind: "BANK_TRANSFER" },
    include: { revisions: { orderBy: { version: "desc" }, take: 1 } }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }], take: 100 });
  return { methods: methods.flatMap(method => {
    const revision = method.revisions[0];
    if (!revision || !revision.currencies.includes(currency) || !revision.details || typeof revision.details !== "object" || Array.isArray(revision.details)) return [];
    const details = Object.fromEntries(Object.entries(revision.details).filter((entry): entry is [string, string] => typeof entry[1] === "string" && Boolean(entry[1].trim())));
    return Object.keys(details).length ? [{ id: revision.id, name: revision.name, details }] : [];
  }) };
}
