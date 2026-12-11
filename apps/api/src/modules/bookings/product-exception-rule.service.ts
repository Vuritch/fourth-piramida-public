import { database } from "../../database.js";

export class ProductExceptionRuleConflictError extends Error {
  constructor(message: string) { super(message); this.name = "ProductExceptionRuleConflictError"; }
}
export class ProductExceptionRuleNotFoundError extends Error {
  constructor() { super("The product was not found."); this.name = "ProductExceptionRuleNotFoundError"; }
}

export type ExceptionRuleInput = Readonly<{ kind: "CANCELLATION" | "NO_SHOW";
  minimumHoursBeforeService: number; chargeKind: "NONE" | "PERCENTAGE" | "FIXED_USD" | "FULL";
  chargeValue: string; adultFeeUsd?: string | null | undefined; childFeeUsd?: string | null | undefined; infantFeeUsd?: string | null | undefined }>;

function cents(value: string): bigint {
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(value)) throw new ProductExceptionRuleConflictError("Charge value must be a nonnegative amount with at most two decimals.");
  const [whole = "0", fraction = ""] = value.split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}

export function validateExceptionRules(rules: readonly ExceptionRuleInput[]) {
  if (rules.some(rule => rule.kind !== "CANCELLATION")) throw new ProductExceptionRuleConflictError("Use cancellation rules for non-attendance.");
  if (rules.length > 30) {
    throw new ProductExceptionRuleConflictError("Configure at most 30 cancellation rules.");
  }
  const keys = new Set<string>();
  for (const [index, rule] of rules.entries()) {
    const label = `Cancellation rule ${index + 1}`;
    const key = `${rule.kind}:${rule.minimumHoursBeforeService}`;
    const amount = cents(rule.chargeValue);
    for (const fee of [rule.adultFeeUsd, rule.childFeeUsd, rule.infantFeeUsd]) if (fee != null) cents(fee);
    if (!Number.isInteger(rule.minimumHoursBeforeService) || rule.minimumHoursBeforeService < 0 || rule.minimumHoursBeforeService > 87600)
      throw new ProductExceptionRuleConflictError(`${label}: Enter a whole number of hours from 0 to 87,600.`);
    if (keys.has(key)) throw new ProductExceptionRuleConflictError(`${label}: A cancellation window for ${rule.minimumHoursBeforeService} hours already exists. Choose a different cutoff.`);
    if (["NONE", "FULL"].includes(rule.chargeKind) && amount !== 0n)
      throw new ProductExceptionRuleConflictError(`${label}: No fee and full-charge rules must have a charge value of 0.`);
    if (rule.chargeKind === "PERCENTAGE" && (amount < 1n || amount > 10000n))
      throw new ProductExceptionRuleConflictError(`${label}: Enter a percentage greater than 0 and no more than 100.`);
    if (rule.chargeKind === "FIXED_USD" && amount < 1n)
      throw new ProductExceptionRuleConflictError(`${label}: Enter a fixed USD amount greater than 0.`);
    keys.add(key);
  }
  if (rules.some((rule) => rule.kind === "CANCELLATION") && !keys.has("CANCELLATION:0")) {
    throw new ProductExceptionRuleConflictError("Cancellation rules need a zero-hour fallback window.");
  }
}

export class ProductExceptionRuleService {
  async history(productId: string) {
    return database.productExceptionRuleRevision.findMany({ where: { productId },
      orderBy: { createdAt: "desc" }, take: 50 });
  }

  async historyPage(productId: string, cursor: string | null) {
    if (!await database.product.findUnique({ where: { id: productId }, select: { id: true } })) throw new ProductExceptionRuleNotFoundError();
    const anchor = cursor ? await database.productExceptionRuleRevision.findFirst({ where: { id: cursor, productId },
      select: { id: true, createdAt: true } }) : null;
    if (cursor && !anchor) throw new ProductExceptionRuleNotFoundError();
    const rows = await database.productExceptionRuleRevision.findMany({ where: { productId, ...(anchor ? { OR: [
      { createdAt: { lt: anchor.createdAt } }, { createdAt: anchor.createdAt, id: { lt: anchor.id } },
    ] } : {}) }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 21 });
    const items = rows.slice(0, 20);
    return { items, nextCursor: rows.length > 20 ? items.at(-1)!.id : null };
  }

  async list(productId: string) {
    const product = await database.product.findUnique({ where: { id: productId }, select: { id: true } });
    if (!product) throw new ProductExceptionRuleNotFoundError();
    return database.productExceptionRule.findMany({ where: { productId },
      orderBy: [{ kind: "asc" }, { minimumHoursBeforeService: "desc" }] });
  }

  async replace(productId: string, rules: readonly ExceptionRuleInput[], actorId: string) {
    validateExceptionRules(rules);
    return database.$transaction(async (tx) => {
      const locked = await tx.product.updateMany({ where: { id: productId, status: { not: "ARCHIVED" } },
        data: { updatedAt: new Date() } });
      if (locked.count !== 1) throw new ProductExceptionRuleNotFoundError();
      await tx.productExceptionRule.deleteMany({ where: { productId } });
      if (rules.length) await tx.productExceptionRule.createMany({ data: rules.map((rule) => ({ productId,
        kind: rule.kind, minimumHoursBeforeService: rule.minimumHoursBeforeService, chargeKind: rule.chargeKind, chargeValue: rule.chargeValue,
        adultFeeUsd: rule.adultFeeUsd ?? null, childFeeUsd: rule.childFeeUsd ?? null, infantFeeUsd: rule.infantFeeUsd ?? null })) });
      await tx.productExceptionRuleRevision.create({ data: { productId, actorId,
        rules: JSON.parse(JSON.stringify(rules)) as object } });
      return tx.productExceptionRule.findMany({ where: { productId },
        orderBy: [{ kind: "asc" }, { minimumHoursBeforeService: "desc" }] });
    });
  }
}
