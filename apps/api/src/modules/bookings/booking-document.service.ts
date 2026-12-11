import { isReadableUpload } from "../../storage/private-preview.js";
import { randomUUID } from "node:crypto";
import { basename } from "node:path";

import { database, databaseSchemaSql } from "../../database.js";
import { StorageCapacityError, StorageObjectExistsError } from "../../storage/storage-accounting.js";
import { type BookingDocumentStorage, identifyDocumentMimeType } from "./booking-document-storage.js";
import { bookingDeparture, bookingEditWindowSelect } from "./booking-edit-window.js";
import { queueOperationalNotification, deliverOperationalNotification } from "./booking-operational-notifications.js";
import { effectiveCommercialSnapshot, latestCommercialRevision } from "./booking-commercial-snapshot.js";
import { z } from "zod";
import { BookingRequirementsService } from "./booking-requirements.service.js";
import { ReadinessInvalidInputError } from "./booking-readiness-work.js";
import { getAllPassengerSlots } from "./booking-passengers.js";
const snapshotSelect = { commercialSnapshot: true, commercialRevisions: latestCommercialRevision } as const;
const bookingSelect = {
  id: true, productId: true, approvalStatus: true, exceptionStatus: true,
  completionStatus: true, partnerCompanyId: true, officialReference: true, ...bookingEditWindowSelect,
  documentCleanupDueAt: true,
  adultCount: true, childCount: true, infantCount: true, passengers: true, ...snapshotSelect,
  exceptionCases: { where: { status: "PENDING" }, select: { id: true }, take: 1 },
} as const;
const levelSchema = z.enum(["REQUIRED", "OPTIONAL", "NOT_REQUIRED"]).optional();
const frozenDocuments = z.object({ requirements: z.object({ documents: z.array(z.object({
  id: z.uuid(), code: z.string(), title: z.string(), scope: z.enum(["BOOKING", "PASSENGER"]),
  isRequired: z.boolean().optional(), allowMultiple: z.boolean().optional(), allowedMimeTypes: z.array(z.string()).optional(), maxSizeBytes: z.number().int().positive().optional(),
  adultRequirement: levelSchema, childRequirement: levelSchema, infantRequirement: levelSchema,
})) }) });

export class BookingDocumentNotFoundError extends Error {
  constructor() { super("The booking document was not found."); this.name = "BookingDocumentNotFoundError"; }
}
export class BookingDocumentConflictError extends Error {
  constructor(message: string) { super(message); this.name = "BookingDocumentConflictError"; }
}

function cleanName(value: string): string {
  const name = basename(value.replaceAll("\\", "/")).replace(/[\x00-\x1f\x7f]/g, "").trim();
  if (!name || name.length > 255) throw new BookingDocumentConflictError("Provide a valid file name (up to 255 characters).");
  return name;
}

export class BookingDocumentService {
  constructor(private readonly storage: BookingDocumentStorage) {}

  private async booking(bookingId: string, scopePartnerCompanyId: string | null) {
    const booking = await database.booking.findFirst({
      where: { id: bookingId, ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } : {}) },
      select: bookingSelect,
    });
    if (!booking) throw new BookingDocumentNotFoundError();
    return booking;
  }

  private frozen(booking: { approvalStatus: string; commercialSnapshot: unknown; commercialRevisions: readonly unknown[] }) {
    const details = (effectiveCommercialSnapshot(booking as any) as { details?: unknown } | null)?.details;
    const parsed = frozenDocuments.safeParse(details);
    if (booking.approvalStatus === "CONFIRMED" && details && typeof details === "object" &&
      Object.hasOwn(details, "requirements") && !parsed.success) {
      throw new ReadinessInvalidInputError("FROZEN_REQUIREMENTS_INVALID", "The frozen requirement policy needs Admin review.");
    }
    return booking.approvalStatus === "CONFIRMED" && parsed.success ? parsed.data.requirements.documents : [];
  }
  private async requirements(booking: Awaited<ReturnType<BookingDocumentService["booking"]>>, scope: string | null) {
    const frozen = this.frozen(booking);
    const rows = await database.productDocumentRequirement.findMany({ where: { OR: [
      ...(booking.approvalStatus === "CONFIRMED" && frozenDocuments.safeParse((effectiveCommercialSnapshot(booking as any) as { details?: unknown } | null)?.details).success ? (frozen.some(item => item.isRequired === undefined) ? [{ productId: booking.productId!, scope: "BOOKING" as const, isRequired: false, isActive: true, createdAt: { lte: (booking.commercialSnapshot as { confirmedAt: Date } | null)?.confirmedAt ?? new Date(0) }, visibility: "PARTNER_AND_PLATFORM" as const }] : []) : [{ productId: booking.productId ?? "00000000-0000-0000-0000-000000000000", isActive: true, ...(scope ? { visibility: "PARTNER_AND_PLATFORM" as const } : {}) }]),
      { id: { in: frozen.map((item) => item.id) } },
    ] }, orderBy: { sortOrder: "asc" } });
    return rows.map((row) => { const saved = frozen.find((item) => item.id === row.id); return saved ? { ...row, ...saved,
      allowMultiple: saved.allowMultiple ?? row.allowMultiple, allowedMimeTypes: saved.allowedMimeTypes ?? row.allowedMimeTypes, maxSizeBytes: saved.maxSizeBytes ?? row.maxSizeBytes,
      adultRequirement: saved.adultRequirement ?? "REQUIRED", childRequirement: saved.childRequirement ?? "REQUIRED", infantRequirement: saved.infantRequirement ?? "REQUIRED",
      isRequired: saved.isRequired ?? (saved.scope === "BOOKING" || [saved.adultRequirement ?? "REQUIRED", saved.childRequirement ?? "REQUIRED", saved.infantRequirement ?? "REQUIRED"].includes("REQUIRED")), visibility: "PARTNER_AND_PLATFORM" as const } : row; });
  }

  private assertEditable(booking: { approvalStatus: string; exceptionStatus: string; completionStatus: string; serviceStartsAt?: Date | null; serviceDate?: Date | null; exceptionCases: readonly { id: string }[] }) {
    if (booking.exceptionCases.length) throw new BookingDocumentConflictError("Booking details are read-only while cancellation is pending. Withdraw or resolve the cancellation request first.");
    if (!["DRAFT", "CHANGES_REQUESTED", "SUBMITTED", "UNDER_REVIEW", "RESUBMITTED", "CONFIRMED"].includes(booking.approvalStatus) ||
      booking.exceptionStatus !== "NONE" || booking.completionStatus === "COMPLETED") {
      throw new BookingDocumentConflictError("Documents can be changed only on an editable booking before the tour time slot.");
    }
    const start = bookingDeparture(booking as any);
    if (start && start.getTime() <= Date.now()) throw new BookingDocumentConflictError("All document edits stop when the tour time slot starts.");
    if (booking.approvalStatus === "CONFIRMED" && !start) {
      throw new BookingDocumentConflictError("Set the service start time before editing confirmed documents.");
    }
  }

  async list(bookingId: string, scopePartnerCompanyId: string | null) {
    const booking = await this.booking(bookingId, scopePartnerCompanyId);
    const rows = await database.bookingDocument.findMany({
      where: { bookingId, deletedAt: null,
        ...(scopePartnerCompanyId ? { OR: [{ requirement: { visibility: "PARTNER_AND_PLATFORM" } }, { requirementId: { in: this.frozen(booking).map((item) => item.id) } }] } : {}) },
      select: { id: true, requirementId: true, passengerOrdinal: true, originalFileName: true, purgeClaimedAt: true, purgedAt: true,
        mimeType: true, byteSize: true, createdAt: true,
        reviewStatus: true, reviewReason: true, removalRequestedAt: true, reviewVersion: true, reviewedAt: true,
        reviewedBy: { select: { name: true } },
        requirement: { select: { code: true, title: true } } },
      orderBy: { createdAt: "asc" },
    });
    const expired = Boolean(booking.documentCleanupDueAt && booking.documentCleanupDueAt <= new Date());
    return rows.map(row => ({ ...row, unavailable: Boolean(expired || row.purgeClaimedAt || row.purgedAt) }));
  }

  async context(bookingId: string, scopePartnerCompanyId: string | null) {
    const booking = await this.booking(bookingId, scopePartnerCompanyId);
    const requirements = (await this.requirements(booking, scopePartnerCompanyId)).map(
      ({ code, title, scope, isRequired, adultRequirement, childRequirement, infantRequirement, allowMultiple, allowedMimeTypes, maxSizeBytes }) => ({
        code, title, scope, isRequired, adultRequirement, childRequirement, infantRequirement, allowMultiple, allowedMimeTypes, maxSizeBytes,
      })
    );
    let canEdit = true;
    try { this.assertEditable(booking); } catch { canEdit = false; }
    const passengerSlots = getAllPassengerSlots(
      booking.adultCount,
      booking.childCount,
      booking.infantCount,
      Array.isArray(booking.passengers) ? (booking.passengers as unknown as readonly { ordinal: number; name?: string | null }[]) : []
    );
    return {
      requirements,
      passengerCount: booking.adultCount + booking.childCount + booking.infantCount,
      passengerSlots,
      confirmed: booking.approvalStatus === "CONFIRMED",
      canEdit,
    };
  }

  async missingRequired(bookingId: string, scopePartnerCompanyId: string | null) {
    const booking = await this.booking(bookingId, scopePartnerCompanyId);
    if (booking.approvalStatus === "CONFIRMED") {
      const context = await new BookingRequirementsService().context(bookingId, scopePartnerCompanyId);
      return context.missing.filter((item) => item.kind === "DOCUMENT").map((item) => ({
        code: item.code!,
        title: item.title,
        passengerOrdinal: item.passengerOrdinal,
        passengerSlotLabel: item.passengerSlotLabel ?? null,
      }));
    }
    if (!booking.productId) return [];
    const requirements = await database.productDocumentRequirement.findMany({
      where: { productId: booking.productId, isActive: true, isRequired: true,
        visibility: "PARTNER_AND_PLATFORM" },
      select: { id: true, code: true, title: true, scope: true, adultRequirement: true, childRequirement: true, infantRequirement: true },
    });
    const uploaded = await database.bookingDocument.findMany({
      where: { bookingId, deletedAt: null, purgeClaimedAt: null, purgedAt: null, reviewStatus: "APPROVED", requirementId: { in: requirements.map((item) => item.id) } },
      select: { requirementId: true, passengerOrdinal: true },
    });
    const slots = getAllPassengerSlots(
      booking.adultCount,
      booking.childCount,
      booking.infantCount,
      Array.isArray(booking.passengers) ? (booking.passengers as unknown as readonly { ordinal: number; name?: string | null }[]) : []
    );
    const result: { code: string; title: string; passengerOrdinal: number | null; passengerSlotLabel: string | null }[] = [];
    for (const req of requirements) {
      if (req.scope === "BOOKING") {
        if (!uploaded.some((item) => item.requirementId === req.id)) {
          result.push({ code: req.code, title: req.title, passengerOrdinal: null, passengerSlotLabel: null });
        }
      } else {
        for (const slot of slots) {
          const reqLevel = slot.type === "ADULT" ? req.adultRequirement : slot.type === "CHILD" ? req.childRequirement : req.infantRequirement;
          if (reqLevel === "REQUIRED" && !uploaded.some((item) => item.requirementId === req.id && item.passengerOrdinal === slot.ordinal)) {
            result.push({ code: req.code, title: req.title, passengerOrdinal: slot.ordinal, passengerSlotLabel: slot.label });
          }
        }
      }
    }
    return result;
  }

  async upload(input: Readonly<{ bookingId: string; scopePartnerCompanyId: string | null;
    code: string; passengerOrdinal: number | null; fileName: string;
    declaredMimeType: string; bytes: Buffer; actorId: string }>) {
    const booking = await this.booking(input.bookingId, input.scopePartnerCompanyId);
    this.assertEditable(booking);
    if (!booking.productId) {
      throw new BookingDocumentConflictError("Documents can be uploaded only while the booking is editable.");
    }
    const requirement = (await this.requirements(booking, input.scopePartnerCompanyId)).find((item) => item.code === input.code);
    if (!requirement) {
      throw new BookingDocumentConflictError("This document is not available for this booking.");
    }
    const passengerCount = booking.adultCount + booking.childCount + booking.infantCount;
    if (requirement.scope === "BOOKING" && input.passengerOrdinal !== null ||
      requirement.scope === "PASSENGER" &&
      (input.passengerOrdinal === null || !Number.isInteger(input.passengerOrdinal) ||
        input.passengerOrdinal < 0 || input.passengerOrdinal >= passengerCount)) {
      throw new BookingDocumentConflictError("Choose a valid passenger for this document rule.");
    }
    if (requirement.scope === "PASSENGER") {
      const level = input.passengerOrdinal! < booking.adultCount ? requirement.adultRequirement :
        input.passengerOrdinal! < booking.adultCount + booking.childCount ? requirement.childRequirement : requirement.infantRequirement;
      if (level === "NOT_REQUIRED") throw new BookingDocumentConflictError("This document rule does not apply to this traveler category.");
    }
    const actualMimeType = identifyDocumentMimeType(input.bytes);
    if (!actualMimeType ||
      !requirement.allowedMimeTypes.includes(actualMimeType) ||
      input.bytes.length < 1 || input.bytes.length > requirement.maxSizeBytes) {
      throw new BookingDocumentConflictError("The file type or size does not meet this document rule.");
    }
    if (!await isReadableUpload(input.bytes, actualMimeType)) throw new BookingDocumentConflictError("The image is damaged or exceeds the supported image dimensions. Choose a different file.");
    const fileName = cleanName(input.fileName);
    const storageKey = `${randomUUID()}.blob`;
    // Persist recovery information before writing storage. A process crash
    // cannot remove this intent; the document-cleanup worker can finish it.
    await database.bookingDocumentUploadIntent.create({ data: { storageKey, expiresAt: new Date(Date.now() + 3600000) } });
    let saved, written = false;
    try {
      await this.storage.put(storageKey, input.bytes, { partnerCompanyId: booking.partnerCompanyId });
      written = true;
      saved = await database.$transaction(async (transaction) => {
        const intents = await transaction.$queryRawUnsafe<{ storage_key: string; cleanup_claimed_at: Date | null }[]>(
          `SELECT storage_key, cleanup_claimed_at FROM ${databaseSchemaSql}.booking_document_upload_intents WHERE storage_key = $1 FOR UPDATE`, storageKey);
        if (!intents[0] || intents[0].cleanup_claimed_at) throw new BookingDocumentConflictError("This upload expired. Please upload the file again.");
        const locked = await transaction.booking.updateMany({
          where: { id: input.bookingId, approvalStatus: booking.approvalStatus, exceptionStatus: "NONE",
            completionStatus: { not: "COMPLETED" }, productId: booking.productId,
            ...(input.scopePartnerCompanyId ? { partnerCompanyId: input.scopePartnerCompanyId } : {}) },
          data: { updatedAt: new Date() },
        });
        if (locked.count !== 1) throw new BookingDocumentConflictError("The draft changed; reload it before uploading.");
        const current = await transaction.booking.findUniqueOrThrow({ where: { id: input.bookingId },
          select: bookingSelect });
        this.assertEditable(current);
        if (JSON.stringify(this.frozen(current)) !== JSON.stringify(this.frozen(booking))) throw new BookingDocumentConflictError("Document requirements changed; reload before uploading.");
        if (requirement.scope === "PASSENGER" && input.passengerOrdinal! >=
          current.adultCount + current.childCount + current.infantCount) {
          throw new BookingDocumentConflictError("The passenger count changed; choose a valid passenger.");
        }
        if (requirement.scope === "PASSENGER") {
          const level = input.passengerOrdinal! < current.adultCount ? requirement.adultRequirement :
            input.passengerOrdinal! < current.adultCount + current.childCount ? requirement.childRequirement : requirement.infantRequirement;
          if (level === "NOT_REQUIRED") throw new BookingDocumentConflictError("This document rule does not apply to this traveler category.");
        }
        if (!requirement.allowMultiple) {
          const existing = await transaction.bookingDocument.count({
            where: { bookingId: input.bookingId, requirementId: requirement.id,
              passengerOrdinal: input.passengerOrdinal, deletedAt: null, purgeClaimedAt: null, purgedAt: null, reviewStatus: { not: "REJECTED" } },
          });
          if (existing) throw new BookingDocumentConflictError("This document has already been uploaded. Remove it before replacing it.");
        }
        const document = await transaction.bookingDocument.create({ data: {
          bookingId: input.bookingId, requirementId: requirement.id,
          passengerOrdinal: input.passengerOrdinal, originalFileName: fileName,
          mimeType: actualMimeType, byteSize: input.bytes.length, storageKey,
          uploadedByUserId: input.actorId,
          reviewStatus: "APPROVED",
        } });
        const event = await transaction.administrativeAuditEvent.create({ data: {
          actorId: input.actorId, partnerCompanyId: current.partnerCompanyId, category: "BOOKING",
          entityType: "booking_document", entityId: document.id,
          action: "DOCUMENT_UPLOADED",
          detail: `Booking ${current.id}; requirement ${requirement.code}; traveler ${input.passengerOrdinal ?? "booking"}`,
        } });
        const notifyAdmin = !["DRAFT", "CHANGES_REQUESTED"].includes(current.approvalStatus);
        if (notifyAdmin) await queueOperationalNotification(transaction, current.id, event.id,
          "New document uploaded", "BOTH", `A new document was uploaded for booking ${current.officialReference ?? current.id}.`);
        await transaction.bookingDocumentUploadIntent.delete({ where: { storageKey } });
        return { document, eventId: notifyAdmin ? event.id : null };
      });
    } catch (error) {
      if (!written) {
        // Recovery retains ambiguous writes, but a rejected reservation/collision
        // must never cause removal of an already existing immutable object.
        if (error instanceof StorageCapacityError || error instanceof StorageObjectExistsError || (error as NodeJS.ErrnoException).code === "EEXIST")
          await database.bookingDocumentUploadIntent.deleteMany({ where: { storageKey } });
        throw error;
      }
      try {
        if (this.storage.purge) await this.storage.purge(storageKey);
        else await this.storage.remove(storageKey);
        await database.bookingDocumentUploadIntent.deleteMany({ where: { storageKey } });
      } catch {
        // Preserve the original user-facing error. Durable recovery retains
        // the key when storage is unavailable, including versioned S3 cleanup.
        await database.bookingDocumentUploadIntent.updateMany({ where: { storageKey }, data: { expiresAt: new Date(Date.now() + 60000) } }).catch(() => {});
      }
      throw error;
    }
    if (saved.eventId) await deliverOperationalNotification(saved.eventId);
    await new BookingRequirementsService().processSafely(input.bookingId);
    return saved.document;
  }

  private async downloadableDocument(bookingId: string, documentId: string, scopePartnerCompanyId: string | null) {
    const booking = await this.booking(bookingId, scopePartnerCompanyId);
    const document = await database.bookingDocument.findFirst({
      where: { id: documentId, bookingId, deletedAt: null,
        ...(scopePartnerCompanyId ? { OR: [{ requirement: { visibility: "PARTNER_AND_PLATFORM" } }, { requirementId: { in: this.frozen(booking).map((item) => item.id) } }] } : {}) },
    });
    if (!document) throw new BookingDocumentNotFoundError();
    if (document.purgeClaimedAt || document.purgedAt || booking.documentCleanupDueAt && booking.documentCleanupDueAt <= new Date())
      throw new BookingDocumentConflictError("This document is no longer available under the retention policy.");
    return document;
  }

  async checkDownload(bookingId: string, documentId: string, scopePartnerCompanyId: string | null) {
    const document = await this.downloadableDocument(bookingId, documentId, scopePartnerCompanyId);
    if (this.storage.assertAvailable) await this.storage.assertAvailable(document.storageKey);
    else await this.storage.get(document.storageKey);
  }

  async download(bookingId: string, documentId: string, scopePartnerCompanyId: string | null) {
    const document = await this.downloadableDocument(bookingId, documentId, scopePartnerCompanyId);
    return { document, bytes: await this.storage.get(document.storageKey) };
  }

  async remove(bookingId: string, documentId: string, scopePartnerCompanyId: string | null, actorId: string) {
    const booking = await this.booking(bookingId, scopePartnerCompanyId);
    this.assertEditable(booking);
    const changed = await database.$transaction(async (transaction) => {
      const draft = await transaction.booking.updateMany({
        where: { id: bookingId, approvalStatus: booking.approvalStatus, exceptionStatus: "NONE",
          completionStatus: { not: "COMPLETED" },
          ...(scopePartnerCompanyId ? { partnerCompanyId: scopePartnerCompanyId } : {}) },
        data: { updatedAt: new Date() },
      });
      if (draft.count !== 1) throw new BookingDocumentConflictError("Documents can be removed only while the booking is editable.");
      const current = await transaction.booking.findUniqueOrThrow({ where: { id: bookingId }, select: bookingSelect });
      this.assertEditable(current);
      const updated = await transaction.bookingDocument.updateMany({
        where: { id: documentId, bookingId, deletedAt: null,
          ...(scopePartnerCompanyId ? { OR: [{ requirement: { visibility: "PARTNER_AND_PLATFORM" } }, { requirementId: { in: this.frozen(current).map((item) => item.id) } }] } : {}) },
        data: { deletedAt: new Date(), deletedByUserId: actorId },
      });
      if (updated.count !== 1) throw new BookingDocumentNotFoundError();
      const event = await transaction.administrativeAuditEvent.create({ data: {
        actorId, partnerCompanyId: current.partnerCompanyId, category: "BOOKING", entityType: "booking_document",
        entityId: documentId, action: "DOCUMENT_REMOVED", detail: `Booking ${bookingId}`,
      } });
      if (current.approvalStatus === "CONFIRMED") await queueOperationalNotification(transaction, current.id, event.id,
        "Booking document updated", "BOTH");
      return { ...updated, eventId: current.approvalStatus === "CONFIRMED" ? event.id : null };
    });
    if (changed.count !== 1) throw new BookingDocumentNotFoundError();
    if (changed.eventId) await deliverOperationalNotification(changed.eventId);
    await new BookingRequirementsService().processSafely(bookingId);
  }

  async review(bookingId: string, documentId: string, actorId: string,
    action: "APPROVE_UPLOAD" | "REJECT_UPLOAD" | "APPROVE_REMOVAL" | "REJECT_REMOVAL", reason: string, expectedReviewVersion?: number) {
    if (reason.trim().length < 10 || reason.length > 1000) throw new BookingDocumentConflictError("Give a clear document review reason.");
    const observed = await database.bookingDocument.findFirst({ where: { id: documentId, bookingId, deletedAt: null }, select: { reviewVersion: true } });
    if (!observed) throw new BookingDocumentNotFoundError();
    const version = expectedReviewVersion ?? observed.reviewVersion;
    if (!Number.isInteger(version) || version < 0) throw new BookingDocumentConflictError("Provide a valid document review version.");
    const result = await database.$transaction(async (tx) => {
      if (!await tx.user.findFirst({ where: { id: actorId, role: { in: ["PLATFORM_ADMIN", "PLATFORM_STAFF"] } } })) throw new BookingDocumentConflictError("Only Platform Admin can review documents.");
      // Serialize upload/removal/review and the departure check on the booking row.
      const locked = await tx.booking.updateMany({ where: { id: bookingId, approvalStatus: "CONFIRMED",
        exceptionStatus: "NONE", completionStatus: { not: "COMPLETED" } }, data: { updatedAt: new Date() } });
      if (!locked.count) throw new BookingDocumentConflictError("Only an active confirmed booking can receive document approval.");
      const booking = await tx.booking.findUniqueOrThrow({ where: { id: bookingId }, select: bookingSelect });
      this.assertEditable(booking);
      const document = await tx.bookingDocument.findFirst({ where: { id: documentId, bookingId, deletedAt: null } });
      if (!document) throw new BookingDocumentNotFoundError();
      if (document.reviewVersion !== version) throw new BookingDocumentConflictError("This document changed; reload before reviewing it.");
      const removal = action.endsWith("REMOVAL");
      if (
        removal
          ? !document.removalRequestedAt
          : action === "REJECT_UPLOAD"
          ? !["PENDING", "APPROVED"].includes(document.reviewStatus)
          : !(document.reviewStatus === "PENDING" || (document.reviewStatus === "APPROVED" && document.reviewedByUserId === null))
      ) {
        throw new BookingDocumentConflictError("This document request has already been reviewed.");
      }
      const approved = action.startsWith("APPROVE");
      const result = await tx.bookingDocument.update({ where: { id: documentId }, data: {
        reviewedAt: new Date(), reviewedByUserId: actorId, reviewReason: reason.trim(),
        ...(removal ? { removalRequestedAt: null, removalRequestedByUserId: null,
          ...(approved ? { deletedAt: new Date(), deletedByUserId: actorId } : {}) } :
          { reviewStatus: approved ? "APPROVED" : "REJECTED" }),
      } });
      const event = await tx.administrativeAuditEvent.create({ data: {
        actorId, partnerCompanyId: booking.partnerCompanyId, category: "BOOKING", entityType: "booking_document",
        entityId: documentId, action: `DOCUMENT_${action}`, detail: JSON.stringify({ reason: reason.trim(), before: document.reviewStatus, after: result.reviewStatus, reviewVersion: result.reviewVersion }),
      } });
      const reviewTitle = approved ? (document.reviewStatus === "APPROVED" ? "Document content verified" : "Document approved") : "Document rejected";
      const reviewBody = approved
        ? `Uploaded document for booking ${booking.officialReference ?? booking.id} was verified by platform operations.`
        : `Uploaded document for booking ${booking.officialReference ?? booking.id} was rejected. Reason: ${reason.trim()}`;
      await queueOperationalNotification(tx, bookingId, event.id, reviewTitle, "BOTH", reviewBody);
      return { id: result.id, reviewStatus: result.reviewStatus, removalRequestedAt: result.removalRequestedAt, reviewVersion: result.reviewVersion, eventId: event.id };
    });
    await deliverOperationalNotification(result.eventId);
    await new BookingRequirementsService().processSafely(bookingId);
    const { eventId: _event, ...data } = result; return data;
  }
}
