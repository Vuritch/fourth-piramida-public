import type { ProductStatus } from "./product-catalog.repository.js";
import { normalizeUsdAmount } from "../../money.js";

export const componentKinds = ["PERSON", "VEHICLE", "GUEST_RANGE", "FLAT"] as const;
export type ComponentKind = (typeof componentKinds)[number];

export type PriceComponent = Readonly<{
  id: string;
  productId: string;
  code: string;
  label: string;
  kind: ComponentKind;
  minGuests: number | null;
  maxGuests: number | null;
  isActive: boolean;
  sortOrder: number;
  currentBasePrice: string | null;
  currentPartnerPrice: string | null;
}>;

export type PriceVersion = Readonly<{
  id: string;
  amount: string;
  currencyCode: "USD";
  effectiveFrom: Date;
  effectiveTo: Date | null;
  createdByUserId: string;
}>;

export interface ProductPriceComponentRepository {
  findProductStatus(productId: string): Promise<ProductStatus | null>;
  findPartnerStatus(partnerCompanyId: string): Promise<string | null>;
  findComponent(componentId: string): Promise<PriceComponent | null>;
  findComponentByCode(productId: string, code: string): Promise<PriceComponent | null>;
  list(productId: string, partnerCompanyId?: string): Promise<readonly PriceComponent[]>;
  create(productId: string, input: Readonly<{
    code: string;
    label: string;
    kind: ComponentKind;
    minGuests: number | null;
    maxGuests: number | null;
    sortOrder: number;
  }>): Promise<PriceComponent>;
  update(componentId: string, input: Readonly<{
    label?: string;
    minGuests?: number | null;
    maxGuests?: number | null;
    isActive?: boolean;
    sortOrder?: number;
  }>): Promise<PriceComponent>;
  setBasePrice(componentId: string, amount: string, actorId: string): Promise<PriceVersion>;
  setPartnerPrice(componentId: string, partnerCompanyId: string, amount: string, actorId: string): Promise<PriceVersion>;
  clearPartnerPrice(componentId: string, partnerCompanyId: string): Promise<boolean>;
  history(componentId: string, partnerCompanyId?: string): Promise<Readonly<{
    basePrices: readonly PriceVersion[];
    partnerPrices: readonly PriceVersion[];
  }>>;
}

export class PriceComponentNotFoundError extends Error {
  constructor() {
    super("The product, price component, or partner company was not found.");
    this.name = "PriceComponentNotFoundError";
  }
}

export class PriceComponentConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PriceComponentConflictError";
  }
}

export class ProductPriceComponentService {
  constructor(private readonly repository: ProductPriceComponentRepository) {}

  private async requireProduct(
    productId: string,
    mode: "read" | "price" | "structure" = "read",
  ): Promise<ProductStatus> {
    const status = await this.repository.findProductStatus(productId);
    if (!status) throw new PriceComponentNotFoundError();
    // Archived products can manage price components
    return status;
  }

  private async requireComponent(productId: string, componentId: string): Promise<PriceComponent> {
    const component = await this.repository.findComponent(componentId);
    if (!component || component.productId !== productId) {
      throw new PriceComponentNotFoundError();
    }
    return component;
  }

  private async requirePartner(partnerCompanyId: string): Promise<void> {
    const status = await this.repository.findPartnerStatus(partnerCompanyId);
    if (!status) throw new PriceComponentNotFoundError();
    if (status === "REJECTED" || status === "ARCHIVED") {
      throw new PriceComponentConflictError(`Partner pricing is unavailable while the company is ${status}.`);
    }
  }

  private async assertGuestRangeAvailable(
    productId: string,
    minGuests: number | null,
    maxGuests: number | null,
    exceptComponentId?: string,
  ): Promise<void> {
    if (minGuests === null || maxGuests === null || minGuests < 1 || maxGuests < minGuests) {
      throw new PriceComponentConflictError("Guest range components require a valid minimum and maximum guest count.");
    }

    const existing = await this.repository.list(productId);
    if (existing.some((component) =>
      component.id !== exceptComponentId &&
      component.isActive &&
      component.kind === "GUEST_RANGE" &&
      component.minGuests !== null &&
      component.maxGuests !== null &&
      minGuests <= component.maxGuests &&
      maxGuests >= component.minGuests
    )) {
      throw new PriceComponentConflictError("Guest range components cannot overlap.");
    }
  }

  async list(productId: string, partnerCompanyId?: string) {
    await this.requireProduct(productId);
    if (partnerCompanyId) await this.requirePartner(partnerCompanyId);
    return this.repository.list(productId, partnerCompanyId);
  }

  async create(productId: string, input: Readonly<{
    code: string;
    label: string;
    kind: ComponentKind;
    minGuests: number | null;
    maxGuests: number | null;
    sortOrder: number;
  }>) {
    await this.requireProduct(productId, "structure");
    const code = input.code.trim().toUpperCase();
    if (await this.repository.findComponentByCode(productId, code)) {
      throw new PriceComponentConflictError("A price component with this code already exists for the product.");
    }
    if (input.kind === "GUEST_RANGE") {
      await this.assertGuestRangeAvailable(productId, input.minGuests, input.maxGuests);
    } else if (input.minGuests !== null || input.maxGuests !== null) {
      throw new PriceComponentConflictError("Only guest range components can have a guest count range.");
    }
    return this.repository.create(productId, { ...input, code, label: input.label.trim() });
  }

  async update(productId: string, componentId: string, input: Readonly<{
    label?: string;
    minGuests?: number | null;
    maxGuests?: number | null;
    isActive?: boolean;
    sortOrder?: number;
  }>) {
    await this.requireProduct(productId, "structure");
    const existing = await this.requireComponent(productId, componentId);
    const minGuests = input.minGuests === undefined ? existing.minGuests : input.minGuests;
    const maxGuests = input.maxGuests === undefined ? existing.maxGuests : input.maxGuests;
    if (existing.kind === "GUEST_RANGE" && (minGuests === null || maxGuests === null || minGuests < 1 || maxGuests < minGuests)) {
      throw new PriceComponentConflictError("Guest range components require a valid minimum and maximum guest count.");
    }
    if (existing.kind !== "GUEST_RANGE" && (minGuests !== null || maxGuests !== null)) {
      throw new PriceComponentConflictError("Only guest range components can have a guest count range.");
    }
    if (existing.kind === "GUEST_RANGE" && (input.isActive ?? existing.isActive)) {
      await this.assertGuestRangeAvailable(productId, minGuests, maxGuests, componentId);
    }
    return this.repository.update(componentId, {
      ...input,
      ...(input.label !== undefined ? { label: input.label.trim() } : {}),
    });
  }

  async setBasePrice(productId: string, componentId: string, amount: string, actorId: string) {
    await this.requireProduct(productId, "price");
    const component = await this.requireComponent(productId, componentId);
    if (!component.isActive) throw new PriceComponentConflictError("Activate the component before setting its price.");
    return this.repository.setBasePrice(componentId, normalizeUsdAmount(amount), actorId);
  }

  async setPartnerPrice(
    productId: string,
    componentId: string,
    partnerCompanyId: string,
    amount: string,
    actorId: string,
  ) {
    await this.requireProduct(productId, "price");
    const component = await this.requireComponent(productId, componentId);
    await this.requirePartner(partnerCompanyId);
    if (!component.isActive) throw new PriceComponentConflictError("Activate the component before setting its price.");
    if (component.currentBasePrice === null) {
      throw new PriceComponentConflictError("Set the global default price before a Partner price.");
    }
    return this.repository.setPartnerPrice(componentId, partnerCompanyId, normalizeUsdAmount(amount), actorId);
  }

  async clearPartnerPrice(productId: string, componentId: string, partnerCompanyId: string) {
    await this.requireProduct(productId, "price");
    await this.requireComponent(productId, componentId);
    await this.requirePartner(partnerCompanyId);
    if (!await this.repository.clearPartnerPrice(componentId, partnerCompanyId)) {
      throw new PriceComponentNotFoundError();
    }
  }

  async history(productId: string, componentId: string, partnerCompanyId?: string) {
    await this.requireProduct(productId);
    await this.requireComponent(productId, componentId);
    if (partnerCompanyId) await this.requirePartner(partnerCompanyId);
    const history = await this.repository.history(componentId, partnerCompanyId);
    const mapVersion = (version: PriceVersion) => ({
      ...version,
      effectiveFrom: version.effectiveFrom.toISOString(),
      effectiveTo: version.effectiveTo?.toISOString() ?? null,
    });
    return {
      basePrices: history.basePrices.map(mapVersion),
      partnerPrices: history.partnerPrices.map(mapVersion),
    };
  }
}
