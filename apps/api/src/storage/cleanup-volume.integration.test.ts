import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import test from "node:test";
const url = process.env["TEST_DATABASE_URL"];
test("photo cleanup drains several bounded batches while preserving references, grace periods and unsafe paths", { skip: !url || !/^fp_test_/.test(new URL(url).searchParams.get("schema") ?? "") }, async () => {
  const directory = await mkdtemp(join(tmpdir(), "fp-cleanup-volume-"));
  process.env["DATABASE_URL"] = url!; process.env["PRODUCT_IMAGE_DIRECTORY"] = directory;
  process.env["STORAGE_CLEANUP_BATCH_SIZE"] = "2"; process.env["STORAGE_CLEANUP_MAX_BATCHES"] = "3"; process.env["STORAGE_CLEANUP_BUDGET_MS"] = "15000";
  const { database: db } = await import("../database.js");
  const { cleanupProductImages } = await import("../modules/catalog/product-image-storage.js");
  try {
    const actor = await db.user.create({ data: { name: "Cleanup fixture", email: `${randomUUID()}@example.invalid`, role: "PLATFORM_ADMIN" } });
    const category = await db.productCategory.create({ data: { name: "Cleanup", code: "CLEAN_" + randomUUID().replaceAll("-", "").toUpperCase() } });
    const product = await db.product.create({ data: { code: "CLEAN_" + randomUUID().replaceAll("-", "").toUpperCase(), name: "Live cover", categoryId: category.id, bookingUnit: "PER_PERSON", serviceLocation: "Cairo" } });
    const now = new Date(), stale = new Date(now.getTime() - 8 * 86400000), grace = new Date(now.getTime() - 6 * 86400000);
    const retained = `fp_${randomUUID()}.webp`, young = `fp_${randomUUID()}.webp`;
    const abandoned = Array.from({ length: 8 }, () => `fp_${randomUUID()}.webp`);
    for (const [fileName, at] of [[retained, stale], [young, grace], ...abandoned.map(name => [name, stale])] as [string, Date][]) {
      await db.productImageUpload.create({ data: { fileName, byteSize: 8, checksum: randomBytes(32).toString("hex"), createdByUserId: actor.id, lastReferencedAt: at } });
      if (fileName.startsWith("fp_")) await writeFile(join(directory, fileName), "evidence");
    }
    await db.productMedia.create({ data: { productId: product.id, role: "COVER", sourceUrl: `/uploads/products/${retained}`, mimeType: "image/webp", altText: "Keep this cover" } });
    await assert.rejects(db.productImageUpload.create({ data: { fileName: "../unsafe", byteSize: 8, checksum: randomBytes(32).toString("hex"), createdByUserId: actor.id, lastReferencedAt: stale } }), /file_name_check/);
    const first = await cleanupProductImages(now);
    assert.equal(first.checked, 6); assert.ok(first.pendingChecks > 0); assert.ok(first.removed <= 6);
    const second = await cleanupProductImages(now);
    assert.equal(second.pendingChecks, 0); assert.equal(first.removed + second.removed, 8);
    assert.equal((await readFile(join(directory, retained))).toString(), "evidence");
    assert.equal((await readFile(join(directory, young))).toString(), "evidence");
    assert.equal(await db.productImageUpload.findUnique({ where: { fileName: "../unsafe" } }), null);
    console.log(JSON.stringify({ finding: "F11", batchSize: 2, maxBatches: 3, firstChecked: first.checked, firstBacklog: first.pendingChecks, finalBacklog: second.pendingChecks, retainedReferencedAndYoung: true }));
  } finally { await db.$disconnect(); if (dirname(directory) === tmpdir()) await rm(directory, { recursive: true }); }
});
