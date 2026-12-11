import type { Prisma } from "@fourth-piramida/database";
import { database } from "../../database.js";
import { businessLabels } from "../localization/business-labels.js";

export async function catalogTourGallery(product: Prisma.ProductWhereInput, locale: string) {
  const rows = await database.productMedia.findMany({ where: { role: "GALLERY", product },
    select: { id: true, sourceUrl: true, altText: true }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }], take: 30 });
  if (!rows.length) return [];
  const label = await businessLabels(locale, { "image-alt": rows.map(row => row.altText) }, undefined, false);
  return rows.map(row => ({ id: row.id, url: row.sourceUrl, altText: label("image-alt", row.altText) }));
}
