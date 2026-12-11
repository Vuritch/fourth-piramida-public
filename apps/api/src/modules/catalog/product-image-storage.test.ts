import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { normalizeProductImage, ProductImageError, PRODUCT_IMAGE_MAX_BYTES } from "./product-image-storage.js";
test("product uploads decode, normalize to WebP and strip metadata", async () => {
  const input = await sharp({ create: { width: 12, height: 8, channels: 3, background: "red" } }).jpeg().withExif({ IFD0: { Artist: "private-name" } }).toBuffer();
  const output = await normalizeProductImage(input);
  const metadata = await sharp(output).metadata();
  assert.equal(metadata.format, "webp"); assert.equal(metadata.width, 12); assert.equal(metadata.height, 8);
  assert.equal(metadata.exif, undefined);
});
test("SVG, malformed data and oversized product uploads are rejected", async () => {
  for (const input of [Buffer.from('<svg width="1" height="1"></svg>'), Buffer.from("not an image"), Buffer.alloc(PRODUCT_IMAGE_MAX_BYTES + 1)]) {
    await assert.rejects(normalizeProductImage(input), ProductImageError);
  }
});
test("large public photos resize to 2400 pixels without enlarging smaller photos", async () => {
  const input = await sharp({ create: { width: 4000, height: 3000, channels: 3, background: "gold" } }).jpeg().toBuffer();
  const output = await normalizeProductImage(input), metadata = await sharp(output).metadata();
  assert.equal(metadata.width, 2400); assert.equal(metadata.height, 1800);
  assert.ok(output.length < input.length);
});
test("SVG decoding is blocked before metadata inspection while raster formats remain supported", async () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="12" height="8"><rect width="12" height="8" fill="red"/></svg>');
  await assert.rejects(sharp(svg).metadata(), /blocked|disabled|not allowed|unsupported image format/i);
  for (const format of ["png", "webp", "avif"] as const) {
    const input = await sharp({ create: { width: 12, height: 8, channels: 3, background: "red" } }).toFormat(format).toBuffer();
    const output = await normalizeProductImage(input);
    assert.equal((await sharp(output).metadata()).format, "webp");
  }
});
