import sharp from "sharp";
import type { Request, Response } from "express";

const maximumImagePixels = 40_000_000;

export async function isReadableUpload(bytes: Buffer, mimeType: string) {
  if (!mimeType.startsWith("image/")) return true;
  try {
    const image = sharp(bytes, { limitInputPixels: maximumImagePixels, failOn: "warning" });
    const metadata = await image.metadata();
    if ((metadata.pages ?? 1) > 1) return false;
    await image.resize(1, 1, { fastShrinkOnLoad: false }).png().toBuffer();
    return true;
  } catch { return false; }
}

// Called after the route authorizes and retrieves the stored original.
// Previews are ephemeral: no extra stored files, public URLs or shared cache.
export async function privatePreview(bytes: Buffer, mimeType: string, edge: 480 | 960 | 1600 = 960) {
  if (!mimeType.startsWith("image/")) return { bytes, mimeType };
  const preview = await sharp(bytes, { limitInputPixels: maximumImagePixels, animated: false })
    .rotate().resize({ width: edge, height: edge, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 78 }).toBuffer();
  return { bytes: preview, mimeType: "image/webp" };
}

export async function sendPrivateFile(request: Request, response: Response, bytes: Buffer, mimeType: string, fileName: string, allowPreview = true) {
  const inline = allowPreview && mimeType.startsWith("image/") && (request.query["preview"] === "1" || request.query["inline"] === "1");
  if (inline) {
    const edge = request.query["edge"] === "480" ? 480 : request.query["edge"] === "1600" ? 1600 : 960;
    try { ({ bytes, mimeType } = await privatePreview(bytes, mimeType, edge)); }
    catch {
      response.status(422).set("cache-control", "private, no-store").json({ error: "PREVIEW_UNAVAILABLE", message: "Unable to preview this image. Download the original file to view it." });
      return;
    }
    fileName = fileName.replace(/\.[^.]+$/, "") + ".webp";
  }
  response.set({ "content-type": mimeType, "content-length": String(bytes.length), "x-content-type-options": "nosniff", "cache-control": "private, no-store", "content-security-policy": "sandbox",
    "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(fileName)}` }).status(200).end(bytes);
}
