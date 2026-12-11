import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import type { Request, Response } from "express";
import { isReadableUpload, privatePreview, sendPrivateFile } from "./private-preview.js";

test("private previews shrink and strip metadata while originals/PDF bytes remain intact", async () => {
  const original = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: "gold" } }).jpeg().withExif({ IFD0: { Artist: "private" } }).toBuffer();
  const copy = Buffer.from(original), preview = await privatePreview(original, "image/jpeg");
  const metadata = await sharp(preview.bytes).metadata();
  assert.equal(preview.mimeType, "image/webp"); assert.equal(metadata.width, 960); assert.equal(metadata.height, 640); assert.equal(metadata.exif, undefined);
  for (const [edge, height] of [[480, 320], [1600, 1067]] as const) {
    const sized = await sharp((await privatePreview(original, "image/jpeg", edge)).bytes).metadata();
    assert.equal(sized.width, edge); assert.equal(sized.height, height);
  }
  assert.ok(preview.bytes.length < original.length); assert.deepEqual(original, copy);
  const pdf = Buffer.from("%PDF-original-evidence");
  assert.equal((await privatePreview(pdf, "application/pdf")).bytes, pdf);
  await assert.rejects(privatePreview(Buffer.from("broken"), "image/jpeg"));
  const huge = await sharp({ create: { width: 8100, height: 5000, channels: 3, background: "white" } }).png().toBuffer();
  await assert.rejects(privatePreview(huge, "image/png"), /pixel limit/i);
});

test("image uploads decode before storage and a private PDF is served only as a download", async () => {
  const jpeg = await sharp({ create: { width: 120, height: 60, channels: 3, background: "gold" } }).jpeg().toBuffer();
  assert.equal(await isReadableUpload(jpeg, "image/jpeg"), true);
  assert.equal(await isReadableUpload(jpeg.subarray(0, -20), "image/jpeg"), false);

  const pdf = Buffer.from("%PDF-1.7");
  let headers: Record<string, string> = {};
  let body: Buffer | undefined;
  const res = {
    set(value: Record<string, string>) { headers = value; return this; },
    status(value: number) { assert.equal(value, 200); return this; },
    end(value: Buffer) { body = value; },
  } as unknown as Response;
  await sendPrivateFile({ query: { inline: "1" } } as unknown as Request, res, pdf, "application/pdf", "receipt.pdf");
  assert.equal(headers["content-type"], "application/pdf");
  assert.match(headers["content-disposition"]!, /^attachment/);
  assert.equal(headers["cache-control"], "private, no-store");
  assert.equal(headers["content-security-policy"], "sandbox");
  assert.deepEqual(body, pdf);
});
