import type {
  ProductContentRepository,
  ProductTranslationInput,
} from "./product-content.repository.js";

export class ProductContentNotFoundError extends Error {
  constructor() {
    super("The product or category was not found.");
    this.name = "ProductContentNotFoundError";
  }
}

export class ProductContentNotEditableError extends Error {
  constructor() {
    super("Product content can only be edited while Draft or Unpublished.");
    this.name = "ProductContentNotEditableError";
  }
}

export class ProductContentService {
  constructor(private readonly repository: ProductContentRepository) {}

  async listProductTranslations(productId: string) {
    if (await this.repository.findProductStatus(productId) === null) {
      throw new ProductContentNotFoundError();
    }
    const rows = await this.repository.listProductTranslations(productId);
    return rows.map((row) => ({ ...row, updatedAt: row.updatedAt.toISOString() }));
  }

  async putProductTranslation(
    productId: string,
    locale: string,
    input: ProductTranslationInput,
  ) {
    const status = await this.repository.findProductStatus(productId);

    if (status === null) {
      throw new ProductContentNotFoundError();
    }

    const row = await this.repository.upsertProductTranslation(productId, locale, input);
    return { ...row, updatedAt: row.updatedAt.toISOString() };
  }

  async listCategoryTranslations(categoryId: string) {
    if (!await this.repository.findCategory(categoryId)) {
      throw new ProductContentNotFoundError();
    }
    const rows = await this.repository.listCategoryTranslations(categoryId);
    return rows.map((row) => ({ ...row, updatedAt: row.updatedAt.toISOString() }));
  }

  async putCategoryTranslation(categoryId: string, locale: string, name: string) {
    if (!await this.repository.findCategory(categoryId)) {
      throw new ProductContentNotFoundError();
    }
    const row = await this.repository.upsertCategoryTranslation(categoryId, locale, name.trim());
    return { ...row, updatedAt: row.updatedAt.toISOString() };
  }
}
