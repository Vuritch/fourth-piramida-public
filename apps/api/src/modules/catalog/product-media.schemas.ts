import * as z from "zod";

export const productMediaInputSchema = z.object({
  sourceUrl: z.string().trim().min(1).max(2048).refine((value) => {
    if (value.startsWith("/") && !value.startsWith("//") && !value.includes("\\") && !value.includes(" ") && !value.includes("..")) return true;
    try {
      const url = new URL(value);
      const isHttpLocal = url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname.endsWith(".local"));
      const isHttps = url.protocol === "https:";
      return (isHttps || isHttpLocal) && !url.username && !url.password;
    } catch {
      return false;
    }
  }, "Use a valid image URL or uploaded image path."),
  mimeType: z.enum(["image/jpeg", "image/png", "image/webp", "image/avif"]),
  altText: z.string().trim().min(2).max(250),
  width: z.number().int().min(1).max(50000).nullable().default(null),
  height: z.number().int().min(1).max(50000).nullable().default(null),
  sortOrder: z.number().int().min(0).max(100000).default(0),
}).strict();
