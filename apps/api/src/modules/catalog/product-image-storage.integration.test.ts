import { cleanupOwnedUsers } from "../../test-support/owned-user-cleanup.js";
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rmdir, unlink } from "node:fs/promises";
import { resolve, join } from "node:path";
import sharp from "sharp";

const url = process.env["TEST_DATABASE_URL"];
const isolated = Boolean(url && /^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema") ?? ""));
test("saved covers survive abandoned-upload cleanup and expired images cannot be attached", { skip: !isolated }, async () => {
  const local = resolve(".local"); await mkdir(local, { recursive: true });
  const directory = await mkdtemp(join(local, "test-product-images-"));
  process.env["PRODUCT_IMAGE_DIRECTORY"] = directory;
  process.env["DATABASE_URL"] = url!;
  const { database } = await import("../../database.js");
  const { saveProductImage, readProductImage, cleanupProductImages, ProductImageError } = await import("./product-image-storage.js");
  const { PrismaProductMediaRepository } = await import("./prisma-product-media.repository.js");
  const tag = `IMG_${randomUUID().replaceAll("-", "").toUpperCase()}`;
  const actor = await database.user.create({ data: { name: "Image fixture", email: `${tag}@example.invalid`, role: "PLATFORM_ADMIN" } });
  const category = await database.productCategory.create({ data: { code: tag, name: "Image fixture" } });
  const product = await database.product.create({ data: { code: tag, name: "Image fixture", categoryId: category.id, serviceLocation: "Cairo", bookingUnit: "PER_PERSON" } });
  const names: string[] = [];
  try {
    const input = await sharp({ create: { width: 12, height: 8, channels: 3, background: "red" } }).png().toBuffer();
    const cover = await saveProductImage(input, actor.id); names.push(cover.fileName);
    assert.equal(cover.width, 12); assert.equal(cover.height, 8);
    const duplicate = await saveProductImage(input, actor.id); assert.equal(duplicate.fileName, cover.fileName);
    const orphan = await saveProductImage(await sharp({ create: { width: 12, height: 8, channels: 3, background: "blue" } }).png().toBuffer(), actor.id); names.push(orphan.fileName);
    const repository = new PrismaProductMediaRepository();
    await repository.setCover(product.id, { sourceUrl: cover.url, mimeType: "image/webp", altText: "Saved cover", width: null, height: null, sortOrder: 0 });
    assert.ok((await database.productImageUpload.findUniqueOrThrow({ where: { fileName: cover.fileName } })).attachedAt);
    assert.ok(await readProductImage(cover.fileName));
    assert.equal(await readProductImage("../secret.env"), null);
    assert.equal((await cleanupProductImages(new Date(Date.now() + 8 * 86400000))).removed, 1);
    assert.equal(await readProductImage(orphan.fileName), null);
    assert.ok(await readProductImage(cover.fileName));
    await assert.rejects(repository.addGallery(product.id, { sourceUrl: orphan.url, mimeType: "image/webp", altText: "Expired gallery", width: null, height: null, sortOrder: 0 }), ProductImageError);
    assert.equal(await database.productMedia.count({ where: { productId: product.id } }), 1);
    const { catalogTourGallery } = await import("./tour-gallery.js");
    const saved = await database.productMedia.findFirstOrThrow({ where: { productId: product.id, role: "COVER" } });
    for (const sortOrder of [2, 1]) {
      await repository.addGallery(product.id, { sourceUrl: "https://example.invalid/" + sortOrder + ".webp", mimeType: "image/webp",
        altText: "Gallery image " + sortOrder, width: 640, height: 480, sortOrder });
    }
    assert.deepEqual((await catalogTourGallery({ id: product.id }, "en")).map(photo => photo.altText), ["Gallery image 1", "Gallery image 2"]);
    assert.deepEqual(await catalogTourGallery({ id: product.id, status: "PUBLISHED" }, "en"), []);
    await repository.delete(product.id, saved.id);
    await cleanupProductImages(new Date(Date.now() + 16 * 86400000));
    assert.equal(await readProductImage(cover.fileName), null);
  } finally {
    await database.productMedia.deleteMany({ where: { productId: product.id } });
    await database.product.delete({ where: { id: product.id } });
    await database.productCategory.delete({ where: { id: category.id } });
    await database.productImageUpload.deleteMany({ where: { fileName: { in: names } } });
    await database.storedUpload.deleteMany({ where: { namespace: "product-images", storageKey: { in: names } } });
    await cleanupOwnedUsers(database, "delete", { where: { id: actor.id } });
    for (const name of names) await unlink(join(directory, name)).catch((error: NodeJS.ErrnoException) => { if (error.code !== "ENOENT") throw error; });
    await rmdir(directory); await database.$disconnect();
  }
});
