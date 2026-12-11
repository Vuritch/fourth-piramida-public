import { randomUUID, createHash } from "node:crypto";
import { mkdir, open, readFile, unlink, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import sharp from "sharp";
import { database } from "../../database.js";
import { env } from "../../env.js";
import { accountStorage, withStorageDeletion } from "../../storage/storage-accounting.js";
import { cleanupBudget } from "../../storage/cleanup-budget.js";

// This upload feature accepts raster photos only. Block SVG decoding before
// metadata inspection, rather than relying on a format check after parsing.
sharp.block({ operation: ["VipsForeignLoadSvg"] });

export const PRODUCT_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
const filenamePattern = /^fp_[0-9a-f-]{36}\.webp$/;
const directory = () => resolve(env.PRODUCT_IMAGE_DIRECTORY ?? ".local/product-images");
export class ProductImageError extends Error {}

export async function normalizeProductImage(bytes: Buffer): Promise<Buffer> {
  if (!bytes.length || bytes.length > PRODUCT_IMAGE_MAX_BYTES) throw new ProductImageError("Image exceeds 10 MB size limit.");
  try {
    const image = sharp(bytes, { limitInputPixels: 40_000_000, failOn: "warning" });
    const metadata = await image.metadata();
    if (!metadata.format || !["jpeg", "png", "webp", "avif", "heif"].includes(metadata.format) ||
      !metadata.width || !metadata.height || (metadata.pages ?? 1) > 1) throw new ProductImageError("Upload a still JPEG, PNG, WebP, or AVIF image.");
    const encoded = await image.rotate().resize({ width: 2400, height: 2400, fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
    if (encoded.length > PRODUCT_IMAGE_MAX_BYTES) throw new ProductImageError("Image exceeds 10 MB size limit.");
    return encoded;
  } catch (error) {
    if (error instanceof ProductImageError) throw error;
    throw new ProductImageError("The image is invalid or cannot be decoded. Choose a different image.");
  }
}
export async function saveProductImage(bytes: Buffer, actorId: string) {
  const normalized = await normalizeProductImage(bytes), checksum = createHash("sha256").update(normalized).digest("hex");
  const { width, height } = await sharp(normalized).metadata();
  const existing = await database.productImageUpload.findUnique({ where: { checksum } });
  const view = (fileName: string, size: number) => ({ url: `/uploads/products/${fileName}`, fileName, mimeType: "image/webp", size, width, height });
  if (existing) {
    return database.$transaction(async tx => {
      const row = await tx.productImageUpload.update({ where: { fileName: existing.fileName }, data: { lastReferencedAt: new Date() } });
      if (!await readProductImage(row.fileName)) throw new ProductImageError("This stored image is unavailable. Contact Admin to restore the file.");
      return view(row.fileName, row.byteSize);
    });
  }
  const fileName = `fp_${randomUUID()}.webp`, storage = productPhotoStorage();
  await storage.put(fileName, normalized);
  try { await database.productImageUpload.create({ data: { fileName, byteSize: normalized.length, checksum, createdByUserId: actorId } }); }
  catch (error) {
    await storage.purge!(fileName).catch(() => {});
    if ((error as { code?: string }).code === "P2002") {
      const duplicate = await database.productImageUpload.findUnique({ where: { checksum } });
      if (duplicate) { await database.productImageUpload.update({ where: { fileName: duplicate.fileName }, data: { lastReferencedAt: new Date() } }); return view(duplicate.fileName, duplicate.byteSize); }
    }
    throw error;
  }
  return view(fileName, normalized.length);
}
function rawPhotoStorage() {
  const valid = (key: string) => { if (!filenamePattern.test(key)) throw new ProductImageError("Invalid image name."); return resolve(directory(), key); };
  return {
    async put(key: string, bytes: Buffer) { await mkdir(directory(), { recursive: true }); await writeFile(valid(key), bytes, { flag: "wx", mode: 0o644 }); },
    get: (key: string) => readFile(valid(key)),
    async remove(key: string) { await unlink(valid(key)).catch((error: NodeJS.ErrnoException) => { if (error.code !== "ENOENT") throw error; }); },
  };
}
export function productPhotoStorage() { return accountStorage(rawPhotoStorage(), "product-images", directory()); }
export async function readProductImage(fileName: string) {
  if (!filenamePattern.test(fileName)) return null;
  try { return await readFile(resolve(directory(), fileName)); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
}
export async function openProductImage(fileName: string) {
  if (!filenamePattern.test(fileName)) return null;
  const file = await open(resolve(directory(), fileName), "r").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (!file) return null;
  try {
    const details = await file.stat();
    if (details.isFile()) return { stream: file.createReadStream(), size: details.size };
  } catch (error) {
    await file.close();
    throw error;
  }
  await file.close();
  return null;
}
export async function attachProductImage(tx: Pick<typeof database, "productImageUpload">, sourceUrl: string) {
  const fileName = sourceUrl.startsWith("/uploads/products/") ? sourceUrl.slice("/uploads/products/".length) : "";
  if (!filenamePattern.test(fileName)) return;
  const updated = await tx.productImageUpload.updateMany({ where: { fileName }, data: { attachedAt: new Date(), lastReferencedAt: new Date() } });
  if (!updated.count) throw new ProductImageError("This uploaded photo has expired. Upload it again before saving.");
}
export async function detachProductImage(tx: Pick<typeof database, "productImageUpload">, sourceUrl: string) {
  const fileName = sourceUrl.startsWith("/uploads/products/") ? sourceUrl.slice("/uploads/products/".length) : "";
  if (filenamePattern.test(fileName)) await tx.productImageUpload.updateMany({ where: { fileName }, data: { lastReferencedAt: new Date() } });
}
export async function cleanupProductImages(at = new Date()) {
  const before = new Date(at.getTime() - 7 * 86400000);
  const budget = cleanupBudget();
  let removed = 0, checked = 0;
  batches: for (let batch = 0; batch < budget.maxBatches && budget.available(); batch++) {
  const stale = await database.productImageUpload.findMany({ where: { lastReferencedAt: { lt: before } }, take: budget.batchSize, orderBy: [{ lastReferencedAt: "asc" }, { fileName: "asc" }] });
  if (!stale.length) break;
  for (const upload of stale) {
    if (!budget.available()) break batches;
    checked++;
    if (!filenamePattern.test(upload.fileName)) {
      await database.productImageUpload.updateMany({ where: { fileName: upload.fileName }, data: { lastReferencedAt: at } });
      continue;
    }
    const cleaned = await withStorageDeletion(async (tx) => {
      // Attach/update takes the same row lock, so an in-use file cannot be reclaimed.
      const current = await tx.productImageUpload.updateMany({ where: { fileName: upload.fileName, lastReferencedAt: { lt: before } }, data: { lastReferencedAt: at } });
      if (!current.count) return false;
      if (await tx.productMedia.count({ where: { sourceUrl: `/uploads/products/${upload.fileName}` } })) return false;
      await rawPhotoStorage().remove(upload.fileName);
      await tx.storedUpload.deleteMany({ where: { namespace: "product-images", storageKey: upload.fileName } });
      await tx.productImageUpload.delete({ where: { fileName: upload.fileName } });
      return true;
    });
    if (cleaned) removed++;
  }
  }
  const remaining = await database.productImageUpload.aggregate({ where: { lastReferencedAt: { lt: before } }, _count: { _all: true }, _min: { lastReferencedAt: true } });
  return { removed, checked, pendingChecks: remaining._count._all, oldestPendingAt: remaining._min.lastReferencedAt };
}
