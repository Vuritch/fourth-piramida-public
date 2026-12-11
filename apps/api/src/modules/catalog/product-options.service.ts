import type { ProductStatus } from "./product-catalog.repository.js";
import { normalizeUsdAmount } from "../../money.js";

export const optionPriceUnits = ["ADULT", "CHILD", "INFANT", "PERSON", "VEHICLE", "BOOKING", "FLAT"] as const;
export type OptionPriceUnit = (typeof optionPriceUnits)[number];
export type OptionSelectionMode = "SINGLE" | "MULTI";

export type OptionChoiceView = Readonly<{
  id: string;
  groupId: string;
  code: string;
  label: string;
  isIncluded: boolean;
  isActive: boolean;
  sortOrder: number;
  extraPricingUnit?: string | null; description?: string | null; partnerSelectable?: boolean;
  eligibleAdults?: boolean; eligibleChildren?: boolean; eligibleInfants?: boolean;
  minQuantity?: number; maxQuantity?: number; extraConfigVersion?: number;
  prices: readonly Readonly<{
    unit: OptionPriceUnit;
    baseAmount: string;
    partnerAmount: string | null;
    effectiveAmount: string;
    currencyCode: "USD";
  }>[];
}>;

export type OptionGroupView = Readonly<{
  id: string;
  productId: string;
  code: string;
  label: string;
  isRequired: boolean;
  selectionMode: OptionSelectionMode;
  isActive: boolean;
  sortOrder: number;
  choices: readonly OptionChoiceView[];
}>;

export type OptionPriceVersion = Readonly<{
  id: string;
  unit: OptionPriceUnit;
  amount: string;
  currencyCode: "USD";
  effectiveFrom: Date;
  effectiveTo: Date | null;
  createdByUserId: string;
}>;

export interface ProductOptionRepository {
  productStatus(productId: string): Promise<ProductStatus | null>;
  partnerStatus(partnerCompanyId: string): Promise<string | null>;
  list(productId: string, partnerCompanyId?: string): Promise<readonly OptionGroupView[]>;
  findGroup(groupId: string): Promise<OptionGroupView | null>;
  findChoice(choiceId: string): Promise<OptionChoiceView & Readonly<{ productId: string }> | null>;
  createGroup(productId: string, input: Readonly<{
    code: string; label: string; isRequired: boolean;
    selectionMode: OptionSelectionMode; sortOrder: number;
  }>): Promise<OptionGroupView>;
  updateGroup(groupId: string, input: Readonly<{
    label?: string; isRequired?: boolean; selectionMode?: OptionSelectionMode;
    isActive?: boolean; sortOrder?: number;
  }>): Promise<OptionGroupView>;
  deleteGroup(groupId: string): Promise<boolean>;
  createChoice(groupId: string, input: Readonly<{
    code: string; label: string; isIncluded: boolean; sortOrder: number;
  }>): Promise<OptionChoiceView>;
  updateChoice(choiceId: string, input: Readonly<{
    label?: string; isActive?: boolean; sortOrder?: number;
  }>): Promise<OptionChoiceView>;
  deleteChoice(choiceId: string): Promise<boolean>;
  setBasePrice(choiceId: string, unit: OptionPriceUnit, amount: string, actorId: string): Promise<OptionPriceVersion>;
  setPartnerPrice(choiceId: string, partnerCompanyId: string, unit: OptionPriceUnit, amount: string, actorId: string): Promise<OptionPriceVersion>;
  clearPartnerPrice(choiceId: string, partnerCompanyId: string, unit: OptionPriceUnit): Promise<boolean>;
  history(choiceId: string, partnerCompanyId?: string): Promise<Readonly<{
    basePrices: readonly OptionPriceVersion[];
    partnerPrices: readonly OptionPriceVersion[];
  }>>;
}

export class ProductOptionNotFoundError extends Error {
  constructor() {
    super("The product, option, choice, or Partner company was not found.");
    this.name = "ProductOptionNotFoundError";
  }
}

export class ProductOptionConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProductOptionConflictError";
  }
}

export class ProductOptionService {
  constructor(private readonly repository: ProductOptionRepository) {}

  private async requireProduct(productId: string, mode: "read" | "price" | "structure" = "read"): Promise<void> {
    const status = await this.repository.productStatus(productId);
    if (!status) throw new ProductOptionNotFoundError();
    // Archived products can change options
  }

  private async requirePartner(partnerCompanyId: string): Promise<void> {
    const status = await this.repository.partnerStatus(partnerCompanyId);
    if (!status) throw new ProductOptionNotFoundError();
    if (status === "REJECTED" || status === "ARCHIVED") {
      throw new ProductOptionConflictError("Partner option pricing is unavailable for this company.");
    }
  }

  private async requireGroup(productId: string, groupId: string): Promise<OptionGroupView> {
    const group = await this.repository.findGroup(groupId);
    if (!group || group.productId !== productId) throw new ProductOptionNotFoundError();
    return group;
  }

  private async requireChoice(productId: string, choiceId: string) {
    const choice = await this.repository.findChoice(choiceId);
    if (!choice || choice.productId !== productId) throw new ProductOptionNotFoundError();
    return choice;
  }

  async list(productId: string, partnerCompanyId?: string) {
    await this.requireProduct(productId);
    if (partnerCompanyId) await this.requirePartner(partnerCompanyId);
    return this.repository.list(productId, partnerCompanyId);
  }

  async createGroup(productId: string, input: Readonly<{
    code: string; label: string; isRequired: boolean;
    selectionMode: OptionSelectionMode; sortOrder: number;
  }>) {
    await this.requireProduct(productId, "structure");
    if (input.code.trim().toUpperCase() === "PAID_EXTRA_SERVICES") throw new ProductOptionConflictError("Use the Extra Services editor for paid extra services.");
    return this.repository.createGroup(productId, {
      ...input, code: input.code.trim().toUpperCase(), label: input.label.trim(),
    });
  }

  async updateGroup(productId: string, groupId: string, input: Readonly<{
    label?: string; isRequired?: boolean; selectionMode?: OptionSelectionMode;
    isActive?: boolean; sortOrder?: number;
  }>) {
    await this.requireProduct(productId, "structure");
    const group = await this.requireGroup(productId, groupId);
    if (group.code === "PAID_EXTRA_SERVICES") throw new ProductOptionConflictError("Use the Extra Services editor for paid extra services.");
    return this.repository.updateGroup(groupId, {
      ...input,
      ...(input.label !== undefined ? { label: input.label.trim() } : {}),
    });
  }

  async deleteGroup(productId: string, groupId: string) {
    await this.requireProduct(productId, "structure");
    const group = await this.requireGroup(productId, groupId);
    if (group.code === "PAID_EXTRA_SERVICES") throw new ProductOptionConflictError("Use the Extra Services editor for paid extra services.");
    return this.repository.deleteGroup(groupId);
  }

  async createChoice(productId: string, groupId: string, input: Readonly<{
    code: string; label: string; isIncluded: boolean; sortOrder: number;
  }>) {
    await this.requireProduct(productId, "structure");
    const group = await this.requireGroup(productId, groupId);
    if (group.code === "PAID_EXTRA_SERVICES") throw new ProductOptionConflictError("Use the Extra Services editor for paid extra services.");
    return this.repository.createChoice(groupId, {
      ...input, code: input.code.trim().toUpperCase(), label: input.label.trim(),
    });
  }

  async updateChoice(productId: string, choiceId: string, input: Readonly<{
    label?: string; isActive?: boolean; sortOrder?: number;
  }>) {
    await this.requireProduct(productId, "structure");
    const choice = await this.requireChoice(productId, choiceId);
    if (choice.extraPricingUnit) throw new ProductOptionConflictError("Use the Extra Services editor for paid extra services.");
    return this.repository.updateChoice(choiceId, {
      ...input,
      ...(input.label !== undefined ? { label: input.label.trim() } : {}),
    });
  }

  async deleteChoice(productId: string, choiceId: string) {
    await this.requireProduct(productId, "structure");
    const choice = await this.requireChoice(productId, choiceId);
    if (choice.extraPricingUnit) throw new ProductOptionConflictError("Use the Extra Services editor for paid extra services.");
    return this.repository.deleteChoice(choiceId);
  }

  async setBasePrice(productId: string, choiceId: string, unit: OptionPriceUnit, amount: string, actorId: string) {
    await this.requireProduct(productId, "price");
    const choice = await this.requireChoice(productId, choiceId);
    if (choice.isIncluded || !choice.isActive) {
      throw new ProductOptionConflictError("Only active paid choices can have prices.");
    }
    return this.repository.setBasePrice(choiceId, unit, normalizeUsdAmount(amount), actorId);
  }

  async setPartnerPrice(productId: string, choiceId: string, partnerCompanyId: string, unit: OptionPriceUnit, amount: string, actorId: string) {
    await this.requireProduct(productId, "price");
    const choice = await this.requireChoice(productId, choiceId);
    await this.requirePartner(partnerCompanyId);
    if (choice.isIncluded || !choice.isActive || !choice.prices.some((price) => price.unit === unit)) {
      throw new ProductOptionConflictError("Set an active global choice price before a Partner override.");
    }
    return this.repository.setPartnerPrice(choiceId, partnerCompanyId, unit, normalizeUsdAmount(amount), actorId);
  }

  async clearPartnerPrice(productId: string, choiceId: string, partnerCompanyId: string, unit: OptionPriceUnit) {
    await this.requireProduct(productId, "price");
    await this.requireChoice(productId, choiceId);
    await this.requirePartner(partnerCompanyId);
    if (!await this.repository.clearPartnerPrice(choiceId, partnerCompanyId, unit)) {
      throw new ProductOptionNotFoundError();
    }
  }

  async history(productId: string, choiceId: string, partnerCompanyId?: string) {
    await this.requireProduct(productId);
    await this.requireChoice(productId, choiceId);
    if (partnerCompanyId) await this.requirePartner(partnerCompanyId);
    const rows = await this.repository.history(choiceId, partnerCompanyId);
    const map = (row: OptionPriceVersion) => ({
      ...row,
      effectiveFrom: row.effectiveFrom.toISOString(),
      effectiveTo: row.effectiveTo?.toISOString() ?? null,
    });
    return {
      basePrices: rows.basePrices.map(map),
      partnerPrices: rows.partnerPrices.map(map),
    };
  }
}
