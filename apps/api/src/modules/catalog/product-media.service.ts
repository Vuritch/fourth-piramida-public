import type { ProductStatus } from "./product-catalog.repository.js";

export type ProductMediaInput = Readonly<{
  sourceUrl: string;
  mimeType: "image/jpeg" | "image/png" | "image/webp" | "image/avif";
  altText: string;
  width: number | null;
  height: number | null;
  sortOrder: number;
}>;

export type ProductMediaRecord = ProductMediaInput & Readonly<{
  id: string;
  productId: string;
  role: "COVER" | "GALLERY";
  createdAt: Date;
  updatedAt: Date;
}>;

export interface ProductMediaRepository {
  findProductStatus(productId: string): Promise<ProductStatus | null>;
  list(productId: string): Promise<readonly ProductMediaRecord[]>;
  setCover(productId: string, input: ProductMediaInput): Promise<ProductMediaRecord>;
  addGallery(productId: string, input: ProductMediaInput): Promise<ProductMediaRecord>;
  delete(productId: string, mediaId: string): Promise<boolean>;
}

export class ProductMediaNotFoundError extends Error {
  constructor() {
    super("The product or image was not found.");
    this.name = "ProductMediaNotFoundError";
  }
}

export class ProductMediaNotEditableError extends Error {
  constructor() {
    super("Product images can only be edited while Draft or Unpublished.");
    this.name = "ProductMediaNotEditableError";
  }
}

function toView(record: ProductMediaRecord) {
  return {
    ...record,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export class ProductMediaService {
  constructor(private readonly repository: ProductMediaRepository) {}

  private async assertProduct(productId: string, edit: boolean): Promise<void> {
    const status = await this.repository.findProductStatus(productId);
    if (status === null) throw new ProductMediaNotFoundError();
    // Archived products can manage media
  }

  async list(productId: string) {
    await this.assertProduct(productId, false);
    return (await this.repository.list(productId)).map(toView);
  }

  async setCover(productId: string, input: ProductMediaInput) {
    await this.assertProduct(productId, true);
    return toView(await this.repository.setCover(productId, input));
  }

  async addGallery(productId: string, input: ProductMediaInput) {
    await this.assertProduct(productId, true);
    return toView(await this.repository.addGallery(productId, input));
  }

  async delete(productId: string, mediaId: string): Promise<void> {
    await this.assertProduct(productId, true);
    if (!await this.repository.delete(productId, mediaId)) {
      throw new ProductMediaNotFoundError();
    }
  }
}
