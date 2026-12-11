import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readdir, unlink, rmdir } from "node:fs/promises";
import { resolve, join } from "node:path";

const url = process.env["TEST_DATABASE_URL"];
test("Local demo photo seeding adds licensed covers concurrently and preserves existing covers on rerun", {
  skip: !url || !/^fp_test_[a-z0-9_]+$/.test(new URL(url).searchParams.get("schema") ?? ""),
}, async () => {
  const local = resolve(".local"); await mkdir(local, { recursive: true });
  const directory = await mkdtemp(join(local, "test-tour-photos-"));
  process.env["PRODUCT_IMAGE_DIRECTORY"] = directory;
  process.env["ALLOW_LOCAL_SAMPLE_SEED"] = "true";
  process.env["DATABASE_URL"] = url!;
  const { database: db } = await import("../database.js");
  const { seedTourPhotos } = await import("./seed-tour-photos.js");
  const { listReferencedTourPhotoCredits } = await import("../modules/catalog/tour-photo-credits.js");
  try {
    const tag = randomUUID().replaceAll("-", "").toUpperCase();
    const actor = await db.user.create({ data: { name: "Photo fixture", email: `${tag}@example.invalid`, role: "PLATFORM_ADMIN" } });
    const category = await db.productCategory.create({ data: { code: `PHOTO_${tag}`, name: "Photo fixture" } });
    const product = (suffix: string, name: string) => db.product.create({ data: { code: `DEMO_PHOTO_${tag}_${suffix}`, name,
      categoryId: category.id, bookingUnit: "PER_PERSON", serviceLocation: "Giza" } });
    const one = await product("1", "Giza Pyramids and Sphinx"), two = await product("2", "Grand Egyptian Museum Tour"), original = await product("3", "Existing cover");
    const old = await db.productMedia.create({ data: { productId: original.id, role: "COVER", sourceUrl: "https://example.invalid/preserved-cover.webp", mimeType: "image/webp", altText: "Preserved original cover" } });
    const concurrent = await Promise.all([seedTourPhotos(actor.id), seedTourPhotos(actor.id)]);
    assert.equal(concurrent.reduce((count, row) => count + row.added, 0), 2);
    const covers = await db.productMedia.findMany({ where: { productId: { in: [one.id, two.id] }, role: "COVER" } });
    assert.equal(covers.length, 2); assert.equal(new Set(covers.map(row => row.productId)).size, 2);
    assert.ok(covers.every(row => row.sourceUrl.startsWith("/uploads/products/fp_") && row.altText && row.width));
    const attributed = await listReferencedTourPhotoCredits();
    assert.ok(attributed.some(photo => photo.key === "pyramids" && photo.licenseUrl));
    assert.ok(attributed.some(photo => photo.key === "museum" && photo.artist));
    assert.deepEqual(await db.productMedia.findUniqueOrThrow({ where: { id: old.id } }), old);
    const uploads = await db.productImageUpload.count(), rerun = await seedTourPhotos(actor.id);
    assert.equal(rerun.added, 0); assert.equal(rerun.preserved, 3); assert.equal(rerun.uploadedPhotos, 0);
    assert.equal(await db.productImageUpload.count(), uploads);
    assert.equal(await db.booking.count(), 0); assert.equal(await db.ledgerEntry.count(), 0);
  } finally {
    await db.$disconnect();
    assert.ok(directory.startsWith(join(local, "test-tour-photos-")));
    for (const name of await readdir(directory)) await unlink(join(directory, name));
    await rmdir(directory);
  }
});
