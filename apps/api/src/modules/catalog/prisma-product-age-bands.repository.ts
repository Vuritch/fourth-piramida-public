import { database } from "../../database.js";
import { recordAudit } from "../audit/audit-recording.js";

import type { ProductStatus } from "./product-catalog.repository.js";
import type {
  AgeBandInput,
  AgeBandRecord,
  ProductAgeBandRepository,
} from "./product-age-bands.service.js";

export class PrismaProductAgeBandRepository implements ProductAgeBandRepository {
  async findProductStatus(productId: string): Promise<ProductStatus | null> {
    const product = await database.product.findUnique({
      where: { id: productId }, select: { status: true },
    });
    return product?.status ?? null;
  }

  async list(productId: string): Promise<readonly AgeBandRecord[]> {
    return database.productAgeBand.findMany({
      where: { productId },
      select: { id: true, productId: true, code: true, minAgeYears: true, maxAgeYears: true },
    });
  }

  async replace(productId: string, bands: readonly AgeBandInput[]): Promise<readonly AgeBandRecord[]> {
    return database.$transaction(async (transaction) => {
      const before=await transaction.productAgeBand.findMany({where:{productId},select:{code:true,minAgeYears:true,maxAgeYears:true}});
      await transaction.productAgeBand.deleteMany({ where: { productId } });
      await transaction.productAgeBand.createMany({
        data: bands.map((band) => ({ productId, ...band })),
      });
      const after=await transaction.productAgeBand.findMany({
        where: { productId },
        select: { id: true, productId: true, code: true, minAgeYears: true, maxAgeYears: true },
      });
      await recordAudit(transaction,{category:"CATALOG",entityType:"PRODUCT",entityId:productId,action:"AGE_BANDS_UPDATED",before:{ageBands:before},after:{ageBands:after.map(({code,minAgeYears,maxAgeYears})=>({code,minAgeYears,maxAgeYears}))}});return after;
    }, { isolationLevel: "Serializable" });
  }
}
