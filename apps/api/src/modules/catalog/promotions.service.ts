import { usdToCents, type PromotionRule } from "./promotion-rule.js";

export type PromotionInput = Readonly<Omit<PromotionRule,
  "currencyCode" | "isEnabled" | "productIds" | "categoryIds" | "code" | "validFrom" | "validTo"
> & {
  code: string;
  name: string;
  validFrom: Date;
  validTo: Date;
  isEnabled: boolean;
  productIds: readonly string[];
  categoryIds: readonly string[];
}>;

export type PromotionRecord = PromotionInput & Readonly<{
  id: string;
  currencyCode: "USD";
  createdByUserId: string;
  createdAt: Date;
  updatedAt: Date;
}>;

export interface PromotionRepository {
  list(): Promise<readonly PromotionRecord[]>;
  findById(id: string): Promise<PromotionRecord | null>;
  findByCode(code: string): Promise<PromotionRecord | null>;
  targetsExist(productIds: readonly string[], categoryIds: readonly string[]): Promise<boolean>;
  create(input: PromotionInput, actorId: string): Promise<PromotionRecord>;
  update(id: string, input: PromotionInput): Promise<PromotionRecord>;
}

export class PromotionNotFoundError extends Error {
  constructor() {
    super("The promotion was not found.");
    this.name = "PromotionNotFoundError";
  }
}

export class PromotionConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PromotionConflictError";
  }
}

export function validatePromotionInput(input: PromotionInput): void {
  if (!Number.isFinite(input.validFrom.getTime()) || !Number.isFinite(input.validTo.getTime()) ||
    input.validTo <= input.validFrom) {
    throw new PromotionConflictError("Promotion end time must be after its start time.");
  }
  if (input.serviceFrom && input.serviceTo && input.serviceTo < input.serviceFrom) {
    throw new PromotionConflictError("Service end date must not precede its start date.");
  }
  const valueCents = usdToCents(input.discountValue);
  if (valueCents <= 0 || (input.discountKind === "PERCENTAGE" && valueCents > 10000)) {
    throw new PromotionConflictError("Promotion discount must be positive and percentages cannot exceed 100.");
  }
  if (input.minB2BAmount !== null) usdToCents(input.minB2BAmount);
  for (const count of [input.minPassengerCount, input.usageLimit, input.partnerUsageLimit]) {
    if (count !== null && (!Number.isInteger(count) || count < 1)) {
      throw new PromotionConflictError("Passenger and usage limits must be positive integers.");
    }
  }
  if (input.earlyBookingMinDays !== null &&
    (!Number.isInteger(input.earlyBookingMinDays) || input.earlyBookingMinDays < 0)) {
    throw new PromotionConflictError("Early booking days must be a nonnegative integer.");
  }
}

export class PromotionService {
  constructor(private readonly repository: PromotionRepository) {}

  async list() {
    return this.repository.list();
  }

  async create(input: PromotionInput, actorId: string) {
    const normalized = { ...input, code: input.code.trim().toUpperCase(), name: input.name.trim() };
    validatePromotionInput(normalized);
    if (await this.repository.findByCode(normalized.code)) {
      throw new PromotionConflictError("A promotion with this code already exists.");
    }
    if (!await this.repository.targetsExist(normalized.productIds, normalized.categoryIds)) {
      throw new PromotionConflictError("One or more product or category targets were not found.");
    }
    return this.repository.create(normalized, actorId);
  }

  async update(id: string, input: PromotionInput) {
    const existing = await this.repository.findById(id);
    if (!existing) throw new PromotionNotFoundError();
    const normalized = { ...input, code: input.code.trim().toUpperCase(), name: input.name.trim() };
    validatePromotionInput(normalized);
    const codeOwner = await this.repository.findByCode(normalized.code);
    if (codeOwner && codeOwner.id !== id) {
      throw new PromotionConflictError("A promotion with this code already exists.");
    }
    if (!await this.repository.targetsExist(normalized.productIds, normalized.categoryIds)) {
      throw new PromotionConflictError("One or more product or category targets were not found.");
    }
    return this.repository.update(id, normalized);
  }
}
