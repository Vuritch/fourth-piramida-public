import { database } from "../../database.js";
import { recordAudit } from "../audit/audit-recording.js";

export const documentMimeTypes = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;
export type DocumentMimeType = (typeof documentMimeTypes)[number];
export type DocumentRequirementLevel = "REQUIRED" | "OPTIONAL" | "NOT_REQUIRED";
export type DocumentRequirementInput = Readonly<{
  code: string; title: string; scope: "BOOKING" | "PASSENGER";
  isRequired: boolean;
  adultRequirement?: DocumentRequirementLevel | undefined;
  childRequirement?: DocumentRequirementLevel | undefined;
  infantRequirement?: DocumentRequirementLevel | undefined;
  allowMultiple: boolean; allowedMimeTypes: readonly DocumentMimeType[];
  maxSizeBytes: number; visibility: "PARTNER_AND_PLATFORM" | "PLATFORM_ONLY";
  isActive: boolean; sortOrder: number;
}>;

export class DocumentRequirementNotFoundError extends Error {
  constructor() { super("The product was not found."); this.name = "DocumentRequirementNotFoundError"; }
}
export class DocumentRequirementConflictError extends Error {
  constructor(message: string) { super(message); this.name = "DocumentRequirementConflictError"; }
}

export class ProductDocumentRequirementService {
  async list(productId: string) {
    const product = await database.product.findUnique({ where: { id: productId }, select: { id: true } });
    if (!product) throw new DocumentRequirementNotFoundError();
    return database.productDocumentRequirement.findMany({
      where: { productId }, orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
    });
  }

  async replace(productId: string, input: readonly DocumentRequirementInput[]) {
    if (new Set(input.map((item) => item.code)).size !== input.length) {
      throw new DocumentRequirementConflictError("Each document code may appear only once.");
    }
    if (input.some((item) => new Set(item.allowedMimeTypes).size !== item.allowedMimeTypes.length)) {
      throw new DocumentRequirementConflictError("Document file types cannot repeat.");
    }
    if (input.some((item) => item.isRequired && item.visibility === "PLATFORM_ONLY")) {
      throw new DocumentRequirementConflictError("Required documents must be visible to the Partner before submission.");
    }
    await database.$transaction(async (transaction) => {
      const updated = await transaction.product.updateMany({
        where: { id: productId },
        data: { updatedAt: new Date() },
      });
      if (updated.count !== 1) {
        const product = await transaction.product.findUnique({ where: { id: productId }, select: { status: true } });
        if (!product) throw new DocumentRequirementNotFoundError();
        throw new DocumentRequirementNotFoundError();
      }
      // Frozen booking requirements can reference a rule before any upload.
      const before=await transaction.productDocumentRequirement.findMany({where:{productId},orderBy:{code:"asc"}});
      // Keep its ID available for those bookings even when future tours retire it.
      await transaction.productDocumentRequirement.updateMany({
        where: { productId, isActive: true, code: { notIn: input.map((item) => item.code) } },
        data: { isActive: false },
      });
      for (const item of input) {
        let adultReq: DocumentRequirementLevel = item.adultRequirement ?? (item.isRequired ? "REQUIRED" : "NOT_REQUIRED");
        let childReq: DocumentRequirementLevel = item.childRequirement ?? (item.isRequired ? "REQUIRED" : "NOT_REQUIRED");
        let infantReq: DocumentRequirementLevel = item.infantRequirement ?? (item.isRequired ? "REQUIRED" : "NOT_REQUIRED");
        let isRequired = item.isRequired;
        if (item.scope === "PASSENGER") {
          isRequired = adultReq === "REQUIRED" || childReq === "REQUIRED" || infantReq === "REQUIRED";
        } else {
          adultReq = "NOT_REQUIRED";
          childReq = "NOT_REQUIRED";
          infantReq = "NOT_REQUIRED";
        }
        const data = {
          code: item.code,
          title: item.title,
          scope: item.scope,
          isRequired,
          adultRequirement: adultReq,
          childRequirement: childReq,
          infantRequirement: infantReq,
          allowMultiple: item.allowMultiple,
          allowedMimeTypes: [...item.allowedMimeTypes],
          maxSizeBytes: item.maxSizeBytes,
          visibility: item.visibility,
          isActive: item.isActive,
          sortOrder: item.sortOrder,
        };
        await transaction.productDocumentRequirement.upsert({
          where: { productId_code: { productId, code: item.code } },
          create: { productId, ...data }, update: data,
        });
      }
      const after=await transaction.productDocumentRequirement.findMany({where:{productId},orderBy:{code:"asc"}});
      await recordAudit(transaction,{category:"CATALOG",entityType:"PRODUCT",entityId:productId,action:"DOCUMENT_REQUIREMENTS_UPDATED",before:{documentRequirements:before},after:{documentRequirements:after}});
    });
    return this.list(productId);
  }
}
