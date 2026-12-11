import { bufferedDocumentTransfer } from "../../buffered-document-transfer.js";
import { catalogValidation } from "./catalog-validation.js";
import { Router, raw, type Response } from "express";
import { consumeAuthRateLimit } from "../../auth-rate-limit.js";
import { PRODUCT_IMAGE_MAX_BYTES, ProductImageError, saveProductImage } from "./product-image-storage.js";
import * as z from "zod";

import { requireRole } from "../../authorization.js";

import { PrismaProductMediaRepository } from "./prisma-product-media.repository.js";
import { productMediaInputSchema } from "./product-media.schemas.js";
import {
  ProductMediaNotEditableError,
  ProductMediaNotFoundError,
  ProductMediaService,
} from "./product-media.service.js";

const service = new ProductMediaService(new PrismaProductMediaRepository());
export const productMediaRoutes = Router();
productMediaRoutes.use(requireRole("PLATFORM_ADMIN"));

productMediaRoutes.post("/media/upload", async (_request, response, next) => {
  try {
    const allowed = await consumeAuthRateLimit(`product-image:${response.locals["authSession"].user.id}`, { window: 3600, max: 60 });
    if (!allowed.allowed) {
      response.setHeader("retry-after", String(allowed.retryAfter ?? 3600));
      response.status(429).json({ message: "Too many photo uploads. Try again later." }); return;
    }
    next();
  } catch (error) { next(error); }
}, bufferedDocumentTransfer(async (request, response, next) => {
  if (!Buffer.isBuffer(request.body)) { response.status(400).json({ message: "Upload a JPEG, PNG, WebP, or AVIF image." }); return; }
  try { response.status(201).json({ data: await saveProductImage(request.body, response.locals["authSession"].user.id) }); }
  catch (error) { if (error instanceof ProductImageError) response.status(400).json({ message: error.message }); else next(error); }
}, raw({ type: ["image/jpeg", "image/jpg", "image/pjpeg", "image/jfif", "image/png", "image/x-png", "image/webp", "image/avif", "application/octet-stream"], limit: PRODUCT_IMAGE_MAX_BYTES })));

function readId(params: Record<string, unknown>, key: string): string | null {
  const parsed = z.uuid().safeParse(params[key]);
  return parsed.success ? parsed.data : null;
}

function sendDomainError(error: unknown, response: Response): boolean {
  if (error instanceof ProductImageError) { response.status(409).json({ message: error.message }); return true; }
  if (error instanceof ProductMediaNotFoundError) {
    response.status(404).json({ error: "CATALOG_NOT_FOUND", message: error.message });
    return true;
  }
  if (error instanceof ProductMediaNotEditableError) {
    response.status(409).json({ error: "CATALOG_CONFLICT", message: error.message });
    return true;
  }
  return false;
}

productMediaRoutes.get("/products/:productId/media", async (request, response, next) => {
  const productId = readId(request.params, "productId");
  if (!productId) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: "The product id is invalid." });
    return;
  }
  try {
    response.status(200).json({ data: await service.list(productId) });
  } catch (error) {
    if (!sendDomainError(error, response)) next(error);
  }
});

productMediaRoutes.put("/products/:productId/media/cover", async (request, response, next) => {
  const productId = readId(request.params, "productId");
  const body = productMediaInputSchema.safeParse(request.body);
  if (!productId || !body.success) {
    response.status(400).json(catalogValidation(body.success ? undefined : body.error));
    return;
  }
  try {
    response.status(200).json({ data: await service.setCover(productId, body.data) });
  } catch (error) {
    if (!sendDomainError(error, response)) next(error);
  }
});

productMediaRoutes.post("/products/:productId/media/gallery", async (request, response, next) => {
  const productId = readId(request.params, "productId");
  const body = productMediaInputSchema.safeParse(request.body);
  if (!productId || !body.success) {
    response.status(400).json(catalogValidation(body.success ? undefined : body.error));
    return;
  }
  try {
    response.status(201).json({ data: await service.addGallery(productId, body.data) });
  } catch (error) {
    if (!sendDomainError(error, response)) next(error);
  }
});

productMediaRoutes.delete("/products/:productId/media/:mediaId", async (request, response, next) => {
  const productId = readId(request.params, "productId");
  const mediaId = readId(request.params, "mediaId");
  if (!productId || !mediaId) {
    response.status(400).json({ error: "VALIDATION_ERROR", message: "The product or image id is invalid." });
    return;
  }
  try {
    await service.delete(productId, mediaId);
    response.status(204).end();
  } catch (error) {
    if (!sendDomainError(error, response)) next(error);
  }
});
