import { database, databaseSchemaSql } from "../../database.js";
import { recordAudit } from "../audit/audit-recording.js";
import { attachProductImage, detachProductImage, ProductImageError } from "./product-image-storage.js";

import type { ProductStatus } from "./product-catalog.repository.js";
import type {
  ProductMediaInput,
  ProductMediaRecord,
  ProductMediaRepository,
} from "./product-media.service.js";

function mapMedia(row: Readonly<{
  id: string;
  productId: string;
  role: string;
  sourceUrl: string;
  mimeType: string;
  altText: string;
  width: number | null;
  height: number | null;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
}>): ProductMediaRecord {
  return {
    ...row,
    role: row.role as ProductMediaRecord["role"],
    mimeType: row.mimeType as ProductMediaInput["mimeType"],
  };
}

export class PrismaProductMediaRepository implements ProductMediaRepository {
  async findProductStatus(productId: string): Promise<ProductStatus | null> {
    const product = await database.product.findUnique({
      where: { id: productId },
      select: { status: true },
    });
    return product?.status ?? null;
  }

  async list(productId: string): Promise<readonly ProductMediaRecord[]> {
    const rows = await database.productMedia.findMany({
      where: { productId },
      orderBy: [{ role: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
    });
    return rows.map(mapMedia);
  }

  async setCover(productId: string, input: ProductMediaInput): Promise<ProductMediaRecord> {
    const row = await database.$transaction(async (transaction) => {
      await transaction.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.products WHERE id=$1::uuid FOR UPDATE`,productId);
      await attachProductImage(transaction, input.sourceUrl);
      const cover = await transaction.productMedia.findFirst({
        where: { productId, role: "COVER" },
      });

      if (cover) {
        const after=await transaction.productMedia.update({
          where: { id: cover.id },
          data: { ...input, sortOrder: 0 },
        });
        if (cover.sourceUrl !== input.sourceUrl) await detachProductImage(transaction, cover.sourceUrl);
        await recordAudit(transaction,{category:"CATALOG",entityType:"PRODUCT",entityId:productId,action:"TOUR_IMAGE_UPDATED",before:{cover},after:{cover:after}});
        return after;
      }

      const after=await transaction.productMedia.create({
        data: { productId, role: "COVER", ...input, sortOrder: 0 },
      });
      await recordAudit(transaction,{category:"CATALOG",entityType:"PRODUCT",entityId:productId,action:"TOUR_IMAGE_ADDED",after:{cover:after}});
      return after;
    });
    return mapMedia(row);
  }

  async addGallery(productId: string, input: ProductMediaInput): Promise<ProductMediaRecord> {
    const row = await database.$transaction(async (tx) => {
      await tx.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.products WHERE id=$1::uuid FOR UPDATE`, productId);
      if (await tx.productMedia.count({ where: { productId, role: "GALLERY" } }) >= 30) throw new ProductImageError("A tour can have up to 30 gallery images. Remove an image before adding another.");
      await attachProductImage(tx, input.sourceUrl);
      const after=await tx.productMedia.create({ data: { productId, role: "GALLERY", ...input } });
      await recordAudit(tx,{category:"CATALOG",entityType:"PRODUCT",entityId:productId,action:"TOUR_IMAGE_ADDED",after:{galleryImage:after}});return after;
    });
    return mapMedia(row);
  }

  async delete(productId: string, mediaId: string): Promise<boolean> {
    const result = await database.$transaction(async tx=>{
      await tx.$queryRawUnsafe(`SELECT id FROM ${databaseSchemaSql}.products WHERE id=$1::uuid FOR UPDATE`,productId);
      const before=await tx.productMedia.findFirst({where:{id:mediaId,productId}});
      const result=await tx.productMedia.deleteMany({where:{id:mediaId,productId}});
      if (result.count && before) await detachProductImage(tx, before.sourceUrl);
      if(result.count)await recordAudit(tx,{category:"CATALOG",entityType:"PRODUCT",entityId:productId,action:"TOUR_IMAGE_REMOVED",before:{image:before},after:{image:null}});return result;
    });
    return result.count === 1;
  }
}
