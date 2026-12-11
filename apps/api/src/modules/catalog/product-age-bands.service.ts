import type { ProductStatus } from "./product-catalog.repository.js";

export const ageBandCodes = ["INFANT", "CHILD", "ADULT"] as const;
export type AgeBandCode = (typeof ageBandCodes)[number];

export type AgeBandInput = Readonly<{
  code: AgeBandCode;
  minAgeYears: number;
  maxAgeYears: number | null;
}>;

export type AgeBandRecord = AgeBandInput & Readonly<{
  id: string;
  productId: string;
}>;

export interface ProductAgeBandRepository {
  findProductStatus(productId: string): Promise<ProductStatus | null>;
  list(productId: string): Promise<readonly AgeBandRecord[]>;
  replace(productId: string, bands: readonly AgeBandInput[]): Promise<readonly AgeBandRecord[]>;
}

export class ProductAgeBandNotFoundError extends Error {
  constructor() {
    super("The requested product was not found.");
    this.name = "ProductAgeBandNotFoundError";
  }
}

export class ProductAgeBandConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProductAgeBandConflictError";
  }
}

export function hasCompleteAgeBands(bands: readonly AgeBandInput[]): boolean {
  const byCode = new Map(bands.map((band) => [band.code, band]));
  if (bands.length !== 3 || byCode.size !== 3) return false;
  const infant = byCode.get("INFANT");
  const child = byCode.get("CHILD");
  const adult = byCode.get("ADULT");
  if (!infant || !child || !adult) return false;
  return infant.minAgeYears === 0 &&
    infant.maxAgeYears !== null &&
    infant.maxAgeYears >= 0 &&
    child.minAgeYears === infant.maxAgeYears + 1 &&
    child.maxAgeYears !== null &&
    child.maxAgeYears >= child.minAgeYears &&
    adult.minAgeYears === child.maxAgeYears + 1 &&
    adult.maxAgeYears === null;
}

export class ProductAgeBandService {
  constructor(private readonly repository: ProductAgeBandRepository) {}

  async list(productId: string): Promise<readonly AgeBandRecord[]> {
    if (!await this.repository.findProductStatus(productId)) {
      throw new ProductAgeBandNotFoundError();
    }
    return this.repository.list(productId);
  }

  async replace(productId: string, bands: readonly AgeBandInput[]): Promise<readonly AgeBandRecord[]> {
    const status = await this.repository.findProductStatus(productId);
    if (!status) throw new ProductAgeBandNotFoundError();
    // Archived products can manage age rules
    if (!hasCompleteAgeBands(bands)) {
      throw new ProductAgeBandConflictError(
        "Define Infant, Child, and Adult as contiguous age ranges starting at 0, with Adult open-ended.",
      );
    }
    return this.repository.replace(productId, bands);
  }
}
