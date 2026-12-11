import { type NextRequest } from "next/server";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { getInternalApiUrl } from "@/lib/internal-api-proxy";

const MIME_MAP: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".avif": "image/avif",
};

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ filename: string }> },
) {
  const { filename } = await context.params;
  if (/^fp_[0-9a-f-]{36}\.webp$/.test(filename)) {
    try { return await fetch(`${getInternalApiUrl()}/public/product-images/${encodeURIComponent(filename)}`, { signal: AbortSignal.timeout(10000) }); }
    catch { return new Response("Image temporarily unavailable", { status: 503 }); }
  }
  if (!filename || filename.includes("..") || filename.includes("/") || filename.includes("\\")) {
    return new Response("Not found", { status: 404 });
  }

  const baseDir =
    process.cwd().endsWith("apps/web") || process.cwd().endsWith("apps\\web")
      ? resolve(process.cwd(), "public/uploads/products")
      : resolve(process.cwd(), "apps/web/public/uploads/products");

  const filePath = resolve(baseDir, filename);

  try {
    const bytes = await readFile(filePath);
    const ext = filename.slice(filename.lastIndexOf(".")).toLowerCase();
    const contentType = MIME_MAP[ext] || "application/octet-stream";

    return new Response(bytes, {
      headers: {
        "content-type": contentType,
        "cache-control": "public, max-age=86400, stale-while-revalidate=604800",
      },
    });
  } catch {
    return new Response("Image not found", { status: 404 });
  }
}
